// ruleutils.c
//   Functions to convert stored expressions/querytrees back to
//   source text
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/ruleutils.c
import { heap_attisnull } from '../../access/common/heaptuple.ts';
import { relation_close, relation_open, try_relation_open } from '../../access/common/relation.ts';
import { ScanKeyInit } from '../../access/common/scankey.ts';
import { DecrTupleDescRefCount } from '../../access/common/tupdesc.ts';
import { GetIndexAmRoutine } from '../../access/index/amapi.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../../access/index/genam.ts';
import { table_close, table_open } from '../../access/table/table.ts';
import { CollationIsVisible, OpclassIsVisible, RangeVarGetRelidExtended, RelationIsVisible, makeRangeVarFromNameList } from '../../catalog/namespace.ts';
import { extractNotNullColumn } from '../../catalog/pg_constraint.ts';
import { GetDefaultOpClass } from '../../commands/indexcmds.ts';
import { get_tablespace_name } from '../../commands/tablespace.ts';
import { SPI_connect, SPI_execute_plan, SPI_finish, SPI_fnumber, SPI_getbinval, SPI_getvalue, SPI_keepplan, SPI_prepare, SPI_processed, SPI_tuptable } from '../../executor/spi.ts';
import { bms_add_member, bms_is_member, bms_is_subset, bms_make_singleton, bms_union } from '../../nodes/bitmapset.ts';
import { equal } from '../../nodes/equalfuncs.ts';
import { lappend, lcons, list_concat, list_copy, list_copy_tail, list_delete_first, list_free, list_make1_impl, list_make2_impl } from '../../nodes/list.ts';
import { makeAlias } from '../../nodes/makefuncs.ts';
import { exprCollation, exprIsLengthCoercion, exprType, exprTypmod, strip_implicit_coercions } from '../../nodes/nodeFuncs.ts';
import { stringToNode } from '../../nodes/read.ts';
import { makeString } from '../../nodes/value.ts';
import { count_nonjunk_tlist_entries, get_sortgroupref_tle } from '../../optimizer/util/tlist.ts';
import { flatten_group_exprs, pull_varnos } from '../../optimizer/util/var.ts';
import { get_aggregate_argtypes } from '../../parser/parse_agg.ts';
import { func_get_detail } from '../../parser/parse_func.ts';
import { left_oper, oper, oprid } from '../../parser/parse_oper.ts';
import { expandRTE, get_rte_attribute_name, get_tle_by_resno } from '../../parser/parse_relation.ts';
import { AcquireRewriteLocks } from '../../rewrite/rewriteHandler.ts';
import { getInsertSelectQuery } from '../../rewrite/rewriteManip.ts';
import { accumArrayResult, array_ref, deconstruct_array_builtin, makeArrayResult } from './arrayfuncs.ts';
import { format_type_be, format_type_with_typemod } from './format_type.ts';
import { namein } from './name.ts';
import { SplitGUCList, cstring_to_text, cstring_to_text_with_len, textToQualifiedNameList, text_to_cstring } from './varlena.ts';
import { map_xml_name_to_sql_identifier } from './xml.ts';
import { getTypeOutputInfo, get_attname, get_attnum, get_attoptions, get_atttypetypmodcoll, get_base_element_type, get_constraint_name, get_language_name, get_namespace_name, get_namespace_name_or_temp, get_opclass_input_type, get_qualified_objname, get_rel_name, get_rel_relkind, get_rel_tablespace, get_typ_typrelid, get_typcollation, get_type_category_preferred, type_is_rowtype } from '../cache/lsyscache.ts';
import { get_partition_qual_relid } from '../cache/partcache.ts';
import { ReleaseSysCache, SearchSysCache1, SysCacheGetAttr, SysCacheGetAttrNotNull } from '../cache/syscache.ts';
import { lookup_rowtype_tupdesc, lookup_type_cache } from '../cache/typcache.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, OidOutputFunctionCall, pg_detoast_datum, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { get_expr_result_tupdesc, get_func_arg_info, get_func_input_arg_names, get_func_trftypes } from '../fmgr/funcapi.ts';
import { pg_mbcliplen } from '../mb/mbutils.ts';
import { GetConfigOptionFlags } from '../misc/guc.ts';
import { CurrentMemoryContext, mul_size, pstrdup } from '../mmgr/mcxt.ts';
import { GetTransactionSnapshot, RegisterSnapshot, UnregisterSnapshot } from '../time/snapmgr.ts';
import { ScanKeywordCategories } from '../../../common/keywords.ts';
import { ScanKeywords } from '../../../common/kwlist_d.inline.ts';
import { ScanKeywordLookup } from '../../../common/kwlookup.ts';
import { appendBinaryStringInfo, appendStringInfo, appendStringInfoChar, appendStringInfoSpaces, appendStringInfoString, initStringInfo, resetStringInfo } from '../../../common/stringinfo.ts';
import { InvalidAttrNumber } from '../../../include/access/attnum.ts';
import { GETSTRUCT, fastgetattr } from '../../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../../include/access/stratnum.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { NameData, int2vector, oidvector } from '../../../include/c.ts';
import { DEPENDENCY_AUTO, DEPENDENCY_INTERNAL } from '../../../include/catalog/dependency.ts';
import { RVR_MISSING_OK } from '../../../include/catalog/namespace.ts';
import { FormData_pg_aggregate } from '../../../include/catalog/pg_aggregate.ts';
import { FormData_pg_am } from '../../../include/catalog/pg_am.ts';
import { FormData_pg_authid } from '../../../include/catalog/pg_authid.ts';
import { FormData_pg_class } from '../../../include/catalog/pg_class.ts';
import { Anum_pg_class_reloptions, RELKIND_PARTITIONED_INDEX, RELKIND_RELATION, RELKIND_SEQUENCE, RelationRelationId } from '../../../include/catalog/pg_class_d.ts';
import { FormData_pg_collation } from '../../../include/catalog/pg_collation.ts';
import { FormData_pg_constraint } from '../../../include/catalog/pg_constraint.ts';
import { Anum_pg_constraint_conbin, Anum_pg_constraint_conexclop, Anum_pg_constraint_confdelsetcols, Anum_pg_constraint_confkey, Anum_pg_constraint_conkey, Anum_pg_constraint_oid, CONSTRAINT_CHECK, CONSTRAINT_EXCLUSION, CONSTRAINT_FOREIGN, CONSTRAINT_NOTNULL, CONSTRAINT_PRIMARY, CONSTRAINT_TRIGGER, CONSTRAINT_UNIQUE, ConstraintOidIndexId, ConstraintRelationId } from '../../../include/catalog/pg_constraint_d.ts';
import { FormData_pg_depend } from '../../../include/catalog/pg_depend.ts';
import { Anum_pg_depend_refclassid, Anum_pg_depend_refobjid, Anum_pg_depend_refobjsubid, DependReferenceIndexId, DependRelationId } from '../../../include/catalog/pg_depend_d.ts';
import { FormData_pg_index } from '../../../include/catalog/pg_index.ts';
import { Anum_pg_index_indclass, Anum_pg_index_indcollation, Anum_pg_index_indexprs, Anum_pg_index_indkey, Anum_pg_index_indnatts, Anum_pg_index_indoption, Anum_pg_index_indpred, INDOPTION_DESC, INDOPTION_NULLS_FIRST } from '../../../include/catalog/pg_index_d.ts';
import { ClanguageId, INTERNALlanguageId, SQLlanguageId } from '../../../include/catalog/pg_language_d.ts';
import { FormData_pg_opclass } from '../../../include/catalog/pg_opclass.ts';
import { FormData_pg_operator } from '../../../include/catalog/pg_operator.ts';
import { FormData_pg_partitioned_table } from '../../../include/catalog/pg_partitioned_table.ts';
import { Anum_pg_partitioned_table_partclass, Anum_pg_partitioned_table_partcollation, Anum_pg_partitioned_table_partexprs } from '../../../include/catalog/pg_partitioned_table_d.ts';
import { FormData_pg_proc } from '../../../include/catalog/pg_proc.ts';
import { Anum_pg_proc_proargdefaults, Anum_pg_proc_proargmodes, Anum_pg_proc_proargnames, Anum_pg_proc_probin, Anum_pg_proc_proconfig, Anum_pg_proc_prosqlbody, Anum_pg_proc_prosrc, PROARGMODE_IN, PROARGMODE_INOUT, PROARGMODE_OUT, PROARGMODE_TABLE, PROARGMODE_VARIADIC, PROKIND_AGGREGATE, PROKIND_PROCEDURE, PROKIND_WINDOW, PROPARALLEL_RESTRICTED, PROPARALLEL_SAFE, PROPARALLEL_UNSAFE, PROVOLATILE_IMMUTABLE, PROVOLATILE_STABLE, PROVOLATILE_VOLATILE } from '../../../include/catalog/pg_proc_d.ts';
import { FormData_pg_statistic_ext } from '../../../include/catalog/pg_statistic_ext.ts';
import { Anum_pg_statistic_ext_stxexprs, Anum_pg_statistic_ext_stxkind, STATS_EXT_DEPENDENCIES, STATS_EXT_MCV, STATS_EXT_NDISTINCT } from '../../../include/catalog/pg_statistic_ext_d.ts';
import { FormData_pg_trigger } from '../../../include/catalog/pg_trigger.ts';
import { Anum_pg_trigger_oid, Anum_pg_trigger_tgargs, Anum_pg_trigger_tgnewtable, Anum_pg_trigger_tgoldtable, Anum_pg_trigger_tgqual, TriggerOidIndexId, TriggerRelationId } from '../../../include/catalog/pg_trigger_d.ts';
import { FormData_pg_type } from '../../../include/catalog/pg_type.ts';
import { BOOLOID, CHAROID, INT2OID, INT4OID, INTERNALOID, JSONBOID, NAMEOID, NUMERICOID, OIDOID, RECORDOID, TEXTOID, TYPALIGN_INT, TYPCATEGORY_STRING, UNKNOWNOID } from '../../../include/catalog/pg_type_d.ts';
import { AGGFNOID, AMOID, AUTHOID, CLAOID, COLLOID, CONSTROID, INDEXRELID, OPEROID, PARTRELID, PROCOID, RELOID, STATEXTOID, TYPEOID } from '../../../include/catalog/syscache_ids.ts';
import { UNRESERVED_KEYWORD } from '../../../include/common/keywords.ts';
import { SPI_OK_FINISH, SPI_OK_SELECT } from '../../../include/executor/spi.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { LCS_FORKEYSHARE, LCS_FORNOKEYUPDATE, LCS_FORSHARE, LCS_FORUPDATE, LCS_NONE, LockWaitError, LockWaitSkip } from '../../../include/nodes/lockoptions.ts';
import { CMD_DELETE, CMD_INSERT, CMD_MERGE, CMD_NOTHING, CMD_SELECT, CMD_UPDATE, CMD_UTILITY, JOIN_FULL, JOIN_INNER, JOIN_LEFT, JOIN_RIGHT, LIMIT_OPTION_WITH_TIES, ONCONFLICT_NOTHING, ONCONFLICT_UPDATE, T_Aggref, T_AlternativeSubPlan, T_Append, T_ArrayCoerceExpr, T_ArrayExpr, T_BoolExpr, T_BooleanTest, T_CaseExpr, T_CaseTestExpr, T_CoalesceExpr, T_CoerceToDomain, T_CoerceToDomainValue, T_CoerceViaIO, T_CollateExpr, T_Const, T_ConvertRowtypeExpr, T_CteScan, T_CurrentOfExpr, T_CustomScan, T_DistinctExpr, T_FieldSelect, T_FieldStore, T_ForeignScan, T_FromExpr, T_FuncExpr, T_GroupingFunc, T_IndexOnlyScan, T_InferenceElem, T_JoinExpr, T_JsonConstructorExpr, T_JsonExpr, T_JsonIsPredicate, T_JsonTablePathScan, T_JsonTableSiblingJoin, T_JsonValueExpr, T_List, T_MergeAppend, T_MergeSupportFunc, T_MinMaxExpr, T_ModifyTable, T_NamedArgExpr, T_NestLoop, T_NextValueExpr, T_NotifyStmt, T_NullIfExpr, T_NullTest, T_OpExpr, T_Param, T_PartitionBoundSpec, T_Query, T_RangeTblEntry, T_RangeTblRef, T_RecursiveUnion, T_RelabelType, T_ReturningExpr, T_RowCompareExpr, T_RowExpr, T_SQLValueFunction, T_ScalarArrayOpExpr, T_SetOperationStmt, T_SetToDefault, T_SubLink, T_SubPlan, T_SubqueryScan, T_SubscriptingRef, T_TableFunc, T_Var, T_WindowAgg, T_WindowFunc, T_WorkTableScan, T_XmlExpr } from '../../../include/nodes/nodes.ts';
import { CTEMaterializeAlways, CTEMaterializeDefault, CTEMaterializeNever, FKCONSTR_ACTION_CASCADE, FKCONSTR_ACTION_NOACTION, FKCONSTR_ACTION_RESTRICT, FKCONSTR_ACTION_SETDEFAULT, FKCONSTR_ACTION_SETNULL, FKCONSTR_MATCH_FULL, FKCONSTR_MATCH_PARTIAL, FKCONSTR_MATCH_SIMPLE, FRAMEOPTION_BETWEEN, FRAMEOPTION_END_CURRENT_ROW, FRAMEOPTION_END_OFFSET, FRAMEOPTION_END_OFFSET_FOLLOWING, FRAMEOPTION_END_OFFSET_PRECEDING, FRAMEOPTION_END_UNBOUNDED_FOLLOWING, FRAMEOPTION_EXCLUDE_CURRENT_ROW, FRAMEOPTION_EXCLUDE_GROUP, FRAMEOPTION_EXCLUDE_TIES, FRAMEOPTION_GROUPS, FRAMEOPTION_NONDEFAULT, FRAMEOPTION_RANGE, FRAMEOPTION_ROWS, FRAMEOPTION_START_CURRENT_ROW, FRAMEOPTION_START_OFFSET, FRAMEOPTION_START_OFFSET_FOLLOWING, FRAMEOPTION_START_OFFSET_PRECEDING, FRAMEOPTION_START_UNBOUNDED_PRECEDING, GROUPING_SET_CUBE, GROUPING_SET_EMPTY, GROUPING_SET_ROLLUP, GROUPING_SET_SETS, GROUPING_SET_SIMPLE, PARTITION_RANGE_DATUM_MAXVALUE, PARTITION_RANGE_DATUM_MINVALUE, PARTITION_STRATEGY_HASH, PARTITION_STRATEGY_LIST, PARTITION_STRATEGY_RANGE, RTE_CTE, RTE_FUNCTION, RTE_GROUP, RTE_JOIN, RTE_NAMEDTUPLESTORE, RTE_RELATION, RTE_RESULT, RTE_SUBQUERY, RTE_TABLEFUNC, RTE_VALUES, RangeTblEntry, SETOP_EXCEPT, SETOP_INTERSECT, SETOP_UNION } from '../../../include/nodes/parsenodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { for_each_cell_setup, for_each_from_setup, list_cell_number, list_head, list_last_cell, list_length, list_make_ptr_cell, list_nth, list_nth_cell, lnext } from '../../../include/nodes/pg_list.inline.ts';
import { ALL_SUBLINK, AND_EXPR, ANY_SUBLINK, ARRAY_SUBLINK, COERCE_EXPLICIT_CALL, COERCE_EXPLICIT_CAST, COERCE_IMPLICIT_CAST, COERCE_SQL_SYNTAX, CTE_SUBLINK, EXISTS_SUBLINK, EXPR_SUBLINK, INDEX_VAR, INNER_VAR, IS_DOCUMENT, IS_FALSE, IS_GREATEST, IS_LEAST, IS_NOT_FALSE, IS_NOT_NULL, IS_NOT_TRUE, IS_NOT_UNKNOWN, IS_NULL, IS_TRUE, IS_UNKNOWN, IS_XMLCONCAT, IS_XMLELEMENT, IS_XMLFOREST, IS_XMLPARSE, IS_XMLPI, IS_XMLROOT, IS_XMLSERIALIZE, JSCTOR_JSON_ARRAY, JSCTOR_JSON_ARRAYAGG, JSCTOR_JSON_ARRAY_QUERY, JSCTOR_JSON_OBJECT, JSCTOR_JSON_OBJECTAGG, JSCTOR_JSON_PARSE, JSCTOR_JSON_SCALAR, JSCTOR_JSON_SERIALIZE, JSON_BEHAVIOR_DEFAULT, JSON_BEHAVIOR_EMPTY_ARRAY, JSON_BEHAVIOR_FALSE, JSON_BEHAVIOR_NULL, JSON_EXISTS_OP, JSON_QUERY_OP, JSON_VALUE_OP, JSW_CONDITIONAL, JSW_NONE, JSW_UNCONDITIONAL, JSW_UNSPEC, JS_ENC_DEFAULT, JS_ENC_UTF16, JS_ENC_UTF32, JS_FORMAT_DEFAULT, JS_FORMAT_JSON, JS_FORMAT_JSONB, JS_TYPE_ARRAY, JS_TYPE_OBJECT, JS_TYPE_SCALAR, JsonConstructorExpr, MERGE_WHEN_MATCHED, MERGE_WHEN_NOT_MATCHED_BY_SOURCE, MERGE_WHEN_NOT_MATCHED_BY_TARGET, MULTIEXPR_SUBLINK, NOT_EXPR, OR_EXPR, OUTER_VAR, OVERRIDING_SYSTEM_VALUE, OVERRIDING_USER_VALUE, PARAM_EXEC, PARAM_EXTERN, PARAM_MULTIEXPR, PARSER_IGNORE_NULLS, ROWCOMPARE_SUBLINK, SVFOP_CURRENT_CATALOG, SVFOP_CURRENT_DATE, SVFOP_CURRENT_ROLE, SVFOP_CURRENT_SCHEMA, SVFOP_CURRENT_TIME, SVFOP_CURRENT_TIMESTAMP, SVFOP_CURRENT_TIMESTAMP_N, SVFOP_CURRENT_TIME_N, SVFOP_CURRENT_USER, SVFOP_LOCALTIME, SVFOP_LOCALTIMESTAMP, SVFOP_LOCALTIMESTAMP_N, SVFOP_LOCALTIME_N, SVFOP_SESSION_USER, SVFOP_USER, TFT_JSON_TABLE, TFT_XMLTABLE, VAR_RETURNING_DEFAULT, VAR_RETURNING_NEW, VAR_RETURNING_OLD, XMLOPTION_DOCUMENT } from '../../../include/nodes/primnodes.ts';
import { FUNCDETAIL_AGGREGATE, FUNCDETAIL_NORMAL, FUNCDETAIL_NOTFOUND, FUNCDETAIL_WINDOWFUNC } from '../../../include/parser/parse_func.ts';
import { FUNC_MAX_ARGS, NAMEDATALEN } from '../../../include/pg_config_manual.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { AccessShareLock } from '../../../include/storage/lockdefs.ts';
import { _ISdigit } from '../../../include/system.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { F_BTRIM_BYTEA_BYTEA, F_BTRIM_TEXT, F_BTRIM_TEXT_TEXT, F_EXTRACT_TEXT_DATE, F_EXTRACT_TEXT_INTERVAL, F_EXTRACT_TEXT_TIME, F_EXTRACT_TEXT_TIMESTAMP, F_EXTRACT_TEXT_TIMESTAMPTZ, F_EXTRACT_TEXT_TIMETZ, F_INT4EQ, F_IS_NORMALIZED, F_LTRIM_BYTEA_BYTEA, F_LTRIM_TEXT, F_LTRIM_TEXT_TEXT, F_NORMALIZE, F_OIDEQ, F_OVERLAPS_TIMESTAMPTZ_INTERVAL_TIMESTAMPTZ_INTERVAL, F_OVERLAPS_TIMESTAMPTZ_INTERVAL_TIMESTAMPTZ_TIMESTAMPTZ, F_OVERLAPS_TIMESTAMPTZ_TIMESTAMPTZ_TIMESTAMPTZ_INTERVAL, F_OVERLAPS_TIMESTAMPTZ_TIMESTAMPTZ_TIMESTAMPTZ_TIMESTAMPTZ, F_OVERLAPS_TIMESTAMP_INTERVAL_TIMESTAMP_INTERVAL, F_OVERLAPS_TIMESTAMP_INTERVAL_TIMESTAMP_TIMESTAMP, F_OVERLAPS_TIMESTAMP_TIMESTAMP_TIMESTAMP_INTERVAL, F_OVERLAPS_TIMESTAMP_TIMESTAMP_TIMESTAMP_TIMESTAMP, F_OVERLAPS_TIMETZ_TIMETZ_TIMETZ_TIMETZ, F_OVERLAPS_TIME_INTERVAL_TIME_INTERVAL, F_OVERLAPS_TIME_INTERVAL_TIME_TIME, F_OVERLAPS_TIME_TIME_TIME_INTERVAL, F_OVERLAPS_TIME_TIME_TIME_TIME, F_OVERLAY_BIT_BIT_INT4, F_OVERLAY_BIT_BIT_INT4_INT4, F_OVERLAY_BYTEA_BYTEA_INT4, F_OVERLAY_BYTEA_BYTEA_INT4_INT4, F_OVERLAY_TEXT_TEXT_INT4, F_OVERLAY_TEXT_TEXT_INT4_INT4, F_PG_COLLATION_FOR, F_POSITION_BIT_BIT, F_POSITION_BYTEA_BYTEA, F_POSITION_TEXT_TEXT, F_RTRIM_BYTEA_BYTEA, F_RTRIM_TEXT, F_RTRIM_TEXT_TEXT, F_SUBSTRING_BIT_INT4, F_SUBSTRING_BIT_INT4_INT4, F_SUBSTRING_BYTEA_INT4, F_SUBSTRING_BYTEA_INT4_INT4, F_SUBSTRING_TEXT_INT4, F_SUBSTRING_TEXT_INT4_INT4, F_SUBSTRING_TEXT_TEXT_TEXT, F_SYSTEM_USER, F_TIMEZONE_INTERVAL_TIMESTAMP, F_TIMEZONE_INTERVAL_TIMESTAMPTZ, F_TIMEZONE_INTERVAL_TIMETZ, F_TIMEZONE_TEXT_TIMESTAMP, F_TIMEZONE_TEXT_TIMESTAMPTZ, F_TIMEZONE_TEXT_TIMETZ, F_TIMEZONE_TIMESTAMP, F_TIMEZONE_TIMESTAMPTZ, F_TIMEZONE_TIMETZ, F_UNNEST_ANYARRAY, F_XMLEXISTS } from '../../../include/utils/fmgroids.ts';
import { GUC_LIST_QUOTE } from '../../../include/utils/guc.ts';
import { HASHCTL, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_STRINGS } from '../../../include/utils/hsearch.ts';
import { RULE_INDEXDEF_KEYS_ONLY, RULE_INDEXDEF_PRETTY } from '../../../include/utils/ruleutils.ts';
import { TYPECACHE_GT_OPR, TYPECACHE_LT_OPR } from '../../../include/utils/typcache.ts';
import { XML_STANDALONE_NO, XML_STANDALONE_NO_VALUE, XML_STANDALONE_YES } from '../../../include/utils/xml.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, alignDown, allocArray, arrAt, byteBox, elemAt, fieldBox, firstOf, intPtr, makeNode, memOf, memcpy, memset, newArray, newBytes, numbers, offOf, ptrTo, readI32, reallocArr, samePtr, setArr, setPlain, toInt16, toInt8, zeroArr } from '../../../runtime/c.ts';
import { CStringGetDatum, DatumGetBool, DatumGetChar, DatumGetInt16, DatumGetInt32, DatumGetName, DatumGetObjectId, DatumGetPointer, Int32GetDatum, NameGetDatum, ObjectIdGetDatum, VARDATA_ANY } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { hash_create, hash_destroy, hash_search } from '../../../runtime/hash.ts';
import { __ctype_b_loc, strchr, strcmp, strcspn, strlen, strrchr, strstr } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf, pg_sprintf } from '../../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { IndexAmRoutine } from '../../../include/access/amapi.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { SysScanDescData } from '../../../include/access/relscan.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { Index } from '../../../include/c.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { _SPI_plan } from '../../../include/executor/spi_priv.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { LockClauseStrength } from '../../../include/nodes/lockoptions.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { CommonTableExpr, GroupingSet, NotifyStmt, PartitionBoundSpec, PartitionRangeDatum, Query, RangeTblFunction, RowMarkClause, SetOperationStmt, SortGroupClause, TableSampleClause, WindowClause } from '../../../include/nodes/parsenodes.ts';
import type { AppendRelInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForBothState, ForEachState, ForFiveState, ForFourState, List } from '../../../include/nodes/pg_list.ts';
import type { Append, CteScan, CustomScan, ForeignScan, IndexOnlyScan, MergeAppend, ModifyTable, NestLoop, NestLoopParam, Plan, PlannedStmt, RecursiveUnion, SubqueryScan, WindowAgg, WorkTableScan } from '../../../include/nodes/plannodes.ts';
import type { Aggref, AlternativeSubPlan, ArrayCoerceExpr, ArrayExpr, BoolExpr, BoolExprType, BooleanTest, CaseExpr, CaseWhen, CoalesceExpr, CoerceToDomain, CoerceViaIO, CoercionForm, CollateExpr, Const, ConvertRowtypeExpr, CurrentOfExpr, Expr, FieldSelect, FieldStore, FromExpr, FuncExpr, GroupingFunc, InferenceElem, JoinExpr, JsonBehavior, JsonBehaviorType, JsonExpr, JsonFormat, JsonIsPredicate, JsonReturning, JsonTablePathScan, JsonTablePlan, JsonTableSiblingJoin, JsonValueExpr, MergeAction, MinMaxExpr, NamedArgExpr, NextValueExpr, NullTest, OnConflictExpr, OpExpr, Param, RangeTblRef, RangeVar, RelabelType, ReturningExpr, RowCompareExpr, RowExpr, SQLValueFunction, ScalarArrayOpExpr, SubLink, SubPlan, SubscriptingRef, TableFunc, TargetEntry, Var, WindowFunc, XmlExpr } from '../../../include/nodes/primnodes.ts';
import type { String } from '../../../include/nodes/value.ts';
import type { FuncDetailCode } from '../../../include/parser/parse_func.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { ArrayBuildState } from '../../../include/utils/array.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { SnapshotData } from '../../../include/utils/snapshot.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const PRETTYFLAG_INDENT = 2;
export const WRAP_COLUMN_DEFAULT = 0;
export const PRETTYINDENT_STD = 8;
export const PRETTYFLAG_SCHEMA = 4;
export const PRETTYFLAG_PAREN = 1;
export const PRETTYINDENT_VAR = 4;
export const PRETTYINDENT_LIMIT = 40;
export const PRETTYINDENT_JOIN = 4;

export type rsv_callback = (a0: Node, a1: deparse_context, a2: any) => void;

/** Context info needed for invoking a recursive querytree display routine */
export class deparse_context extends Struct {
  /** output buffer to append to */
  buf: StringInfoData = null;
  /** List of deparse_namespace nodes */
  namespaces: List = null;
  /** if top level of a view, the view's tupdesc */
  resultDesc: TupleDescData = null;
  /** Current query level's SELECT targetlist */
  targetList: List = null;
  /** Current query level's WINDOW clause */
  windowClause: List = null;
  /** enabling of pretty-print functions */
  prettyFlags: number = 0;
  /** max line length, or -1 for no limit */
  wrapColumn: number = 0;
  /** current indent level for pretty-print */
  indentLevel: number = 0;
  /** true to print prefixes on Vars */
  varprefix: boolean = false;
  /** do we care about output column names? */
  colNamesVisible: boolean = false;
  /** deparsing GROUP BY clause? */
  inGroupBy: boolean = false;
  /** deparsing simple Var in ORDER BY? */
  varInOrderBy: boolean = false;
  appendparents: Bitmapset = null;
  $copy(s: any): void { this.buf = s.buf; this.namespaces = s.namespaces; this.resultDesc = s.resultDesc; this.targetList = s.targetList; this.windowClause = s.windowClause; this.prettyFlags = s.prettyFlags; this.wrapColumn = s.wrapColumn; this.indentLevel = s.indentLevel; this.varprefix = s.varprefix; this.colNamesVisible = s.colNamesVisible; this.inGroupBy = s.inGroupBy; this.varInOrderBy = s.varInOrderBy; this.appendparents = s.appendparents; }
  $clear(): void { this.buf = null; this.namespaces = null; this.resultDesc = null; this.targetList = null; this.windowClause = null; this.prettyFlags = 0; this.wrapColumn = 0; this.indentLevel = 0; this.varprefix = false; this.colNamesVisible = false; this.inGroupBy = false; this.varInOrderBy = false; this.appendparents = null; }
  static at(p: deparse_context, i: number): deparse_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["buf", 0, "ptr", 0], ["namespaces", 8, "ptr", 0], ["resultDesc", 16, "ptr", 0], ["targetList", 24, "ptr", 0], ["windowClause", 32, "ptr", 0], ["prettyFlags", 40, "i32", 0], ["wrapColumn", 44, "i32", 0], ["indentLevel", 48, "i32", 0], ["varprefix", 52, "bool", 0], ["colNamesVisible", 53, "bool", 0], ["inGroupBy", 54, "bool", 0], ["varInOrderBy", 55, "bool", 0], ["appendparents", 56, "ptr", 0]];
}

/**
 * Each level of query context around a subtree needs a level of Var namespace.
 * A Var having varlevelsup=N refers to the N'th item (counting from 0) in
 * the current context's namespaces list.
 *
 * rtable is the list of actual RTEs from the Query or PlannedStmt.
 * rtable_names holds the alias name to be used for each RTE (either a C
 * string, or NULL for nameless RTEs such as unnamed joins).
 * rtable_columns holds the column alias names to be used for each RTE.
 *
 * subplans is a list of Plan trees for SubPlans and CTEs (it's only used
 * in the PlannedStmt case).
 * ctes is a list of CommonTableExpr nodes (only used in the Query case).
 * appendrels, if not null (it's only used in the PlannedStmt case), is an
 * array of AppendRelInfo nodes, indexed by child relid.  We use that to map
 * child-table Vars to their inheritance parents.
 *
 * In some cases we need to make names of merged JOIN USING columns unique
 * across the whole query, not only per-RTE.  If so, unique_using is true
 * and using_names is a list of C strings representing names already assigned
 * to USING columns.
 *
 * When deparsing plan trees, there is always just a single item in the
 * deparse_namespace list (since a plan tree never contains Vars with
 * varlevelsup > 0).  We store the Plan node that is the immediate
 * parent of the expression to be deparsed, as well as a list of that
 * Plan's ancestors.  In addition, we store its outer and inner subplan nodes,
 * as well as their targetlists, and the index tlist if the current plan node
 * might contain INDEX_VAR Vars.  (These fields could be derived on-the-fly
 * from the current Plan node, but it seems notationally clearer to set them
 * up as separate fields.)
 */
export class deparse_namespace extends Struct {
  /** List of RangeTblEntry nodes */
  rtable: List = null;
  /** Parallel list of names for RTEs */
  rtable_names: List = null;
  /** Parallel list of deparse_columns structs */
  rtable_columns: List = null;
  /** List of Plan trees for SubPlans */
  subplans: List = null;
  /** List of CommonTableExpr nodes */
  ctes: List = null;
  /** Array of AppendRelInfo nodes, or NULL */
  appendrels: Arr<AppendRelInfo> = null;
  /** alias for OLD in RETURNING list */
  ret_old_alias: Ptr = null;
  /** alias for NEW in RETURNING list */
  ret_new_alias: Ptr = null;
  /** Are we making USING names globally unique */
  unique_using: boolean = false;
  /** List of assigned names for USING columns */
  using_names: List = null;
  /** immediate parent of current expression */
  plan: Plan = null;
  /** ancestors of plan */
  ancestors: List = null;
  /** outer subnode, or NULL if none */
  outer_plan: Plan = null;
  /** inner subnode, or NULL if none */
  inner_plan: Plan = null;
  /** referent for OUTER_VAR Vars */
  outer_tlist: List = null;
  /** referent for INNER_VAR Vars */
  inner_tlist: List = null;
  /** referent for INDEX_VAR Vars */
  index_tlist: List = null;
  funcname: Ptr = null;
  /** number of input arguments */
  numargs: number = 0;
  /** names of input args (NULL if unnamed) */
  argnames$v: Arr<Ptr> = null;
  argnames$p: Arr<Arr<Ptr>> = null;
  get argnames(): Arr<Ptr> { const p = this.argnames$p; return p === null ? this.argnames$v : p[0]; }
  set argnames(v: Arr<Ptr>) { const p = this.argnames$p; if (p === null) this.argnames$v = v; else p[0] = v; }
  get argnames$(): Arr<Arr<Ptr>> { return (this.argnames$p ??= fieldBox(this.argnames$v, "ptr")); }
  $copy(s: any): void { this.rtable = s.rtable; this.rtable_names = s.rtable_names; this.rtable_columns = s.rtable_columns; this.subplans = s.subplans; this.ctes = s.ctes; this.appendrels = s.appendrels; this.ret_old_alias = s.ret_old_alias; this.ret_new_alias = s.ret_new_alias; this.unique_using = s.unique_using; this.using_names = s.using_names; this.plan = s.plan; this.ancestors = s.ancestors; this.outer_plan = s.outer_plan; this.inner_plan = s.inner_plan; this.outer_tlist = s.outer_tlist; this.inner_tlist = s.inner_tlist; this.index_tlist = s.index_tlist; this.funcname = s.funcname; this.numargs = s.numargs; this.argnames = s.argnames; }
  $clear(): void { this.rtable = null; this.rtable_names = null; this.rtable_columns = null; this.subplans = null; this.ctes = null; this.appendrels = null; this.ret_old_alias = null; this.ret_new_alias = null; this.unique_using = false; this.using_names = null; this.plan = null; this.ancestors = null; this.outer_plan = null; this.inner_plan = null; this.outer_tlist = null; this.inner_tlist = null; this.index_tlist = null; this.funcname = null; this.numargs = 0; this.argnames = null; }
  static at(p: deparse_namespace, i: number): deparse_namespace { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 160;
  static $layout: Layout = [["rtable", 0, "ptr", 0], ["rtable_names", 8, "ptr", 0], ["rtable_columns", 16, "ptr", 0], ["subplans", 24, "ptr", 0], ["ctes", 32, "ptr", 0], ["appendrels", 40, "ptr", 0], ["ret_old_alias", 48, "ptr", 0], ["ret_new_alias", 56, "ptr", 0], ["unique_using", 64, "bool", 0], ["using_names", 72, "ptr", 0], ["plan", 80, "ptr", 0], ["ancestors", 88, "ptr", 0], ["outer_plan", 96, "ptr", 0], ["inner_plan", 104, "ptr", 0], ["outer_tlist", 112, "ptr", 0], ["inner_tlist", 120, "ptr", 0], ["index_tlist", 128, "ptr", 0], ["funcname", 136, "ptr", 0], ["numargs", 144, "i32", 0], ["argnames", 152, "ptr", 0]];
}

/**
 * Per-relation data about column alias names.
 *
 * Selecting aliases is unreasonably complicated because of the need to dump
 * rules/views whose underlying tables may have had columns added, deleted, or
 * renamed since the query was parsed.  We must nonetheless print the rule/view
 * in a form that can be reloaded and will produce the same results as before.
 *
 * For each RTE used in the query, we must assign column aliases that are
 * unique within that RTE.  SQL does not require this of the original query,
 * but due to factors such as *-expansion we need to be able to uniquely
 * reference every column in a decompiled query.  As long as we qualify all
 * column references, per-RTE uniqueness is sufficient for that.
 *
 * However, we can't ensure per-column name uniqueness for unnamed join RTEs,
 * since they just inherit column names from their input RTEs, and we can't
 * rename the columns at the join level.  Most of the time this isn't an issue
 * because we don't need to reference the join's output columns as such; we
 * can reference the input columns instead.  That approach can fail for merged
 * JOIN USING columns, however, so when we have one of those in an unnamed
 * join, we have to make that column's alias globally unique across the whole
 * query to ensure it can be referenced unambiguously.
 *
 * Another problem is that a JOIN USING clause requires the columns to be
 * merged to have the same aliases in both input RTEs, and that no other
 * columns in those RTEs or their children conflict with the USING names.
 * To handle that, we do USING-column alias assignment in a recursive
 * traversal of the query's jointree.  When descending through a JOIN with
 * USING, we preassign the USING column names to the child columns, overriding
 * other rules for column alias assignment.  We also mark each RTE with a list
 * of all USING column names selected for joins containing that RTE, so that
 * when we assign other columns' aliases later, we can avoid conflicts.
 *
 * Another problem is that if a JOIN's input tables have had columns added or
 * deleted since the query was parsed, we must generate a column alias list
 * for the join that matches the current set of input columns --- otherwise, a
 * change in the number of columns in the left input would throw off matching
 * of aliases to columns of the right input.  Thus, positions in the printable
 * column alias list are not necessarily one-for-one with varattnos of the
 * JOIN, so we need a separate new_colnames[] array for printing purposes.
 *
 * Finally, when dealing with wide tables we risk O(N^2) costs in assigning
 * non-duplicate column names.  We ameliorate that by using a hash table that
 * holds all the strings appearing in colnames, new_colnames, and parentUsing.
 */
export class deparse_columns extends Struct {
  /** length of colnames[] array */
  num_cols: number = 0;
  /** array of C strings and NULLs */
  colnames: Arr<Ptr> = null;
  /** length of new_colnames[] array */
  num_new_cols: number = 0;
  /** array of C strings */
  new_colnames: Arr<Ptr> = null;
  /** array of bool flags */
  is_new_col: Arr<boolean> = null;
  printaliases: boolean = false;
  /** names assigned to parent merged columns */
  parentUsing: List = null;
  /** rangetable index of left child */
  leftrti: number = 0;
  /** rangetable index of right child */
  rightrti: number = 0;
  /** left-child varattnos of join cols, or 0 */
  leftattnos: Arr<number> = null;
  /** right-child varattnos of join cols, or 0 */
  rightattnos: Arr<number> = null;
  /** names assigned to merged columns */
  usingNames: List = null;
  /** entries are just strings */
  names_hash: HTAB = null;
  $copy(s: any): void { this.num_cols = s.num_cols; this.colnames = s.colnames; this.num_new_cols = s.num_new_cols; this.new_colnames = s.new_colnames; this.is_new_col = s.is_new_col; this.printaliases = s.printaliases; this.parentUsing = s.parentUsing; this.leftrti = s.leftrti; this.rightrti = s.rightrti; this.leftattnos = s.leftattnos; this.rightattnos = s.rightattnos; this.usingNames = s.usingNames; this.names_hash = s.names_hash; }
  $clear(): void { this.num_cols = 0; this.colnames = null; this.num_new_cols = 0; this.new_colnames = null; this.is_new_col = null; this.printaliases = false; this.parentUsing = null; this.leftrti = 0; this.rightrti = 0; this.leftattnos = null; this.rightattnos = null; this.usingNames = null; this.names_hash = null; }
  static at(p: deparse_columns, i: number): deparse_columns { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["num_cols", 0, "i32", 0], ["colnames", 8, "ptr", 0], ["num_new_cols", 16, "i32", 0], ["new_colnames", 24, "ptr", 0], ["is_new_col", 32, "ptr", 0], ["printaliases", 40, "bool", 0], ["parentUsing", 48, "ptr", 0], ["leftrti", 56, "i32", 0], ["rightrti", 60, "i32", 0], ["leftattnos", 64, "ptr", 0], ["rightattnos", 72, "ptr", 0], ["usingNames", 80, "ptr", 0], ["names_hash", 88, "ptr", 0]];
}

/** Entry in set_rtable_names' hash table */
export class NameHashEntry extends Struct {
  /** Hash key --- must be first */
  name: Ptr = newBytes(64);
  /** Largest addition used so far for name */
  counter: number = 0;
  $copy(s: any): void { setArr(this.name, s.name, 64); this.counter = s.counter; }
  $clear(): void { zeroArr(this.name, "mem", 64, null); this.counter = 0; }
  static at(p: NameHashEntry, i: number): NameHashEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 68;
  static $layout: Layout = [["name", 0, "mem[]", 64], ["counter", 64, "i32", 0]];
}

/** For error reports. */
const $c = 'ruleutils.c';

// Pretty formatting constants
// Indent counts
// wrap limit
// Pretty flags
// Standard conversion of a "bool pretty" option to detailed flags
// Default line length for pretty-print wrapping: 0 means wrap always
// macros to test if pretty action needed
// Local data types
// Context info needed for invoking a recursive querytree display routine
// output buffer to append to
// List of deparse_namespace nodes
// if top level of a view, the view's tupdesc
// Current query level's SELECT targetlist
// Current query level's WINDOW clause
// enabling of pretty-print functions
// max line length, or -1 for no limit
// current indent level for pretty-print
// true to print prefixes on Vars
// do we care about output column names?
// deparsing GROUP BY clause?
// deparsing simple Var in ORDER BY?
// if not null, map child Vars of these relids
// back to the parent rel
// Each level of query context around a subtree needs a level of Var namespace.
// A Var having varlevelsup=N refers to the N'th item (counting from 0) in
// the current context's namespaces list.
//
// rtable is the list of actual RTEs from the Query or PlannedStmt.
// rtable_names holds the alias name to be used for each RTE (either a C
// string, or NULL for nameless RTEs such as unnamed joins).
// rtable_columns holds the column alias names to be used for each RTE.
//
// subplans is a list of Plan trees for SubPlans and CTEs (it's only used
// in the PlannedStmt case).
// ctes is a list of CommonTableExpr nodes (only used in the Query case).
// appendrels, if not null (it's only used in the PlannedStmt case), is an
// array of AppendRelInfo nodes, indexed by child relid.  We use that to map
// child-table Vars to their inheritance parents.
//
// In some cases we need to make names of merged JOIN USING columns unique
// across the whole query, not only per-RTE.  If so, unique_using is true
// and using_names is a list of C strings representing names already assigned
// to USING columns.
//
// When deparsing plan trees, there is always just a single item in the
// deparse_namespace list (since a plan tree never contains Vars with
// varlevelsup > 0).  We store the Plan node that is the immediate
// parent of the expression to be deparsed, as well as a list of that
// Plan's ancestors.  In addition, we store its outer and inner subplan nodes,
// as well as their targetlists, and the index tlist if the current plan node
// might contain INDEX_VAR Vars.  (These fields could be derived on-the-fly
// from the current Plan node, but it seems notationally clearer to set them
// up as separate fields.)
// List of RangeTblEntry nodes
// Parallel list of names for RTEs
// Parallel list of deparse_columns structs
// List of Plan trees for SubPlans
// List of CommonTableExpr nodes
// Array of AppendRelInfo nodes, or NULL
// alias for OLD in RETURNING list
// alias for NEW in RETURNING list
// Workspace for column alias assignment:
// Are we making USING names globally unique
// List of assigned names for USING columns
// Remaining fields are used only when deparsing a Plan tree:
// immediate parent of current expression
// ancestors of plan
// outer subnode, or NULL if none
// inner subnode, or NULL if none
// referent for OUTER_VAR Vars
// referent for INNER_VAR Vars
// referent for INDEX_VAR Vars
// Special namespace representing a function signature:
// number of input arguments
// names of input args (NULL if unnamed)
// Per-relation data about column alias names.
//
// Selecting aliases is unreasonably complicated because of the need to dump
// rules/views whose underlying tables may have had columns added, deleted, or
// renamed since the query was parsed.  We must nonetheless print the rule/view
// in a form that can be reloaded and will produce the same results as before.
//
// For each RTE used in the query, we must assign column aliases that are
// unique within that RTE.  SQL does not require this of the original query,
// but due to factors such as *-expansion we need to be able to uniquely
// reference every column in a decompiled query.  As long as we qualify all
// column references, per-RTE uniqueness is sufficient for that.
//
// However, we can't ensure per-column name uniqueness for unnamed join RTEs,
// since they just inherit column names from their input RTEs, and we can't
// rename the columns at the join level.  Most of the time this isn't an issue
// because we don't need to reference the join's output columns as such; we
// can reference the input columns instead.  That approach can fail for merged
// JOIN USING columns, however, so when we have one of those in an unnamed
// join, we have to make that column's alias globally unique across the whole
// query to ensure it can be referenced unambiguously.
//
// Another problem is that a JOIN USING clause requires the columns to be
// merged to have the same aliases in both input RTEs, and that no other
// columns in those RTEs or their children conflict with the USING names.
// To handle that, we do USING-column alias assignment in a recursive
// traversal of the query's jointree.  When descending through a JOIN with
// USING, we preassign the USING column names to the child columns, overriding
// other rules for column alias assignment.  We also mark each RTE with a list
// of all USING column names selected for joins containing that RTE, so that
// when we assign other columns' aliases later, we can avoid conflicts.
//
// Another problem is that if a JOIN's input tables have had columns added or
// deleted since the query was parsed, we must generate a column alias list
// for the join that matches the current set of input columns --- otherwise, a
// change in the number of columns in the left input would throw off matching
// of aliases to columns of the right input.  Thus, positions in the printable
// column alias list are not necessarily one-for-one with varattnos of the
// JOIN, so we need a separate new_colnames[] array for printing purposes.
//
// Finally, when dealing with wide tables we risk O(N^2) costs in assigning
// non-duplicate column names.  We ameliorate that by using a hash table that
// holds all the strings appearing in colnames, new_colnames, and parentUsing.
// colnames is an array containing column aliases to use for columns that
// existed when the query was parsed.  Dropped columns have NULL entries.
// This array can be directly indexed by varattno to get a Var's name.
//
// Non-NULL entries are guaranteed unique within the RTE, *except* when
// this is for an unnamed JOIN RTE.  In that case we merely copy up names
// from the two input RTEs.
//
// During the recursive descent in set_using_names(), forcible assignment
// of a child RTE's column name is represented by pre-setting that element
// of the child's colnames array.  So at that stage, NULL entries in this
// array just mean that no name has been preassigned, not necessarily that
// the column is dropped.
// length of colnames[] array
// array of C strings and NULLs
// new_colnames is an array containing column aliases to use for columns
// that would exist if the query was re-parsed against the current
// definitions of its base tables.  This is what to print as the column
// alias list for the RTE.  This array does not include dropped columns,
// but it will include columns added since original parsing.  Indexes in
// it therefore have little to do with current varattno values.  As above,
// entries are unique unless this is for an unnamed JOIN RTE.  (In such an
// RTE, we never actually print this array, but we must compute it anyway
// for possible use in computing column names of upper joins.) The
// parallel array is_new_col marks which of these columns are new since
// original parsing.  Entries with is_new_col false must match the
// non-NULL colnames entries one-for-one.
// length of new_colnames[] array
// array of C strings
// array of bool flags
// This flag tells whether we should actually print a column alias list
// This list has all names used as USING names in joins above this RTE
// names assigned to parent merged columns
// If this struct is for a JOIN RTE, we fill these fields during the
// set_using_names() pass to describe its relationship to its child RTEs.
//
// leftattnos and rightattnos are arrays with one entry per existing
// output column of the join (hence, indexable by join varattno).  For a
// simple reference to a column of the left child, leftattnos[i] is the
// child RTE's attno and rightattnos[i] is zero; and conversely for a
// column of the right child.  But for merged columns produced by JOIN
// USING/NATURAL JOIN, both leftattnos[i] and rightattnos[i] are nonzero.
// Note that a simple reference might be to a child RTE column that's been
// dropped; but that's OK since the column could not be used in the query.
//
// If it's a JOIN USING, usingNames holds the alias names selected for the
// merged columns (these might be different from the original USING list,
// if we had to modify names to achieve uniqueness).
// rangetable index of left child
// rangetable index of right child
// left-child varattnos of join cols, or 0
// right-child varattnos of join cols, or 0
// names assigned to merged columns
// Hash table holding copies of all the strings appearing in this struct's
// colnames, new_colnames, and parentUsing.  We use a hash table only for
// sufficiently wide relations, and only during the colname-assignment
// functions set_relation_column_names and set_join_column_names;
// otherwise, names_hash is NULL.
// entries are just strings
// This macro is analogous to rt_fetch(), but for deparse_columns structs
// Entry in set_rtable_names' hash table
// Hash key --- must be first
// Largest addition used so far for name
// Callback signature for resolve_special_varno()
// Global data
export let plan_getrulebyoid: _SPI_plan = null;
export function set_plan_getrulebyoid(v: _SPI_plan): _SPI_plan { return (plan_getrulebyoid = v); }

export let query_getrulebyoid: Ptr = $("SELECT * FROM pg_catalog.pg_rewrite WHERE oid = $1");
export function set_query_getrulebyoid(v: Ptr): Ptr { return (query_getrulebyoid = v); }

export let plan_getviewrule: _SPI_plan = null;
export function set_plan_getviewrule(v: _SPI_plan): _SPI_plan { return (plan_getviewrule = v); }

export let query_getviewrule: Ptr = $("SELECT * FROM pg_catalog.pg_rewrite WHERE ev_class = $1 AND rulename = $2");
export function set_query_getviewrule(v: Ptr): Ptr { return (query_getviewrule = v); }

// GUC parameters
export let quote_all_identifiers: boolean = false;
export function set_quote_all_identifiers(v: boolean): boolean { return (quote_all_identifiers = v); }

// Local functions
//
// Most of these functions used to use fixed-size buffers to build their
// results.  Now, they take an (already initialized) StringInfo object
// as a parameter, and append their text output to its contents.

/**
 * pg_get_ruledef    - Do it all and return a text
 *         that could be used as a statement
 *         to recreate the rule
 */
export function pg_get_ruledef(fcinfo: FunctionCallInfoBaseData): Datum {
  const ruleoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let prettyFlags: number = 0;
  let res: Ptr = null;
  prettyFlags = PRETTYFLAG_INDENT;
  res = pg_get_ruledef_worker(ruleoid, prettyFlags);
  if (res === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return string_to_text(res) ?? 0;
}

export function pg_get_ruledef_ext(fcinfo: FunctionCallInfoBaseData): Datum {
  const ruleoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const pretty: boolean = DatumGetBool(fcinfo.args[1].value);
  let prettyFlags: number = 0;
  let res: Ptr = null;
  prettyFlags = pretty ? 7 : 0x2;
  res = pg_get_ruledef_worker(ruleoid, prettyFlags);
  if (res === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return string_to_text(res) ?? 0;
}

export function pg_get_ruledef_worker(ruleoid: Oid, prettyFlags: number): Ptr {
  let spirc: number = 0;
  let ruletup: HeapTupleData = null;
  let rulettc: TupleDescData = null;
  const buf = new StringInfoData();
  // Do this first so that string is alloc'd in outer context not SPI's.
  initStringInfo(buf);
  // Connect to SPI manager
  SPI_connect();
  // On the first call prepare the plan to lookup pg_rewrite. We read
  // pg_rewrite over the SPI manager instead of using the syscache to be
  // checked for read access on pg_rewrite.
  if (plan_getrulebyoid === null) {
    let plan: _SPI_plan = null;
    const argtypes = new Uint32Array(1);
    argtypes[0] = OIDOID;
    plan = SPI_prepare(query_getrulebyoid, 1, argtypes);
    if (plan === null) {
      throw elog(21, $c, 632, 'pg_get_ruledef_worker')("SPI_prepare failed for \"%s\"", query_getrulebyoid);
    }
    SPI_keepplan(plan);
    plan_getrulebyoid = plan;
  }
  const args = newArray<Datum>(1, 0);
  // Get the pg_rewrite tuple for this rule
  args[0] = ObjectIdGetDatum(ruleoid);
  const nulls = newBytes(1);
  nulls.$m.i8[nulls.$o] = 32 /* ' ' */;
  spirc = SPI_execute_plan(plan_getrulebyoid, args, nulls, true, 0);
  if (spirc !== SPI_OK_SELECT) {
    throw elog(21, $c, 644, 'pg_get_ruledef_worker')("failed to get pg_rewrite tuple for rule %u", ruleoid);
  }
  if (SPI_processed !== 1n) {
    // There is no tuple data available here, just keep the output buffer
    // empty.
  } else {
    // Get the rule's definition and put it into executor's memory
    ruletup = SPI_tuptable.vals[0];
    rulettc = SPI_tuptable.tupdesc;
    make_ruledef(buf, ruletup, rulettc, prettyFlags);
  }
  // Disconnect from SPI manager
  if (SPI_finish() !== SPI_OK_FINISH) {
    throw elog(21, $c, 666, 'pg_get_ruledef_worker')("SPI_finish failed");
  }
  if (buf.len === 0) {
    return null;
  }
  return buf.data;
}

/**
 * pg_get_viewdef    - Mainly the same thing, but we
 *         only return the SELECT part of a view
 */
export function pg_get_viewdef(fcinfo: FunctionCallInfoBaseData): Datum {
  // By OID
  const viewoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let prettyFlags: number = 0;
  let res: Ptr = null;
  prettyFlags = PRETTYFLAG_INDENT;
  res = pg_get_viewdef_worker(viewoid, prettyFlags, WRAP_COLUMN_DEFAULT);
  if (res === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return string_to_text(res) ?? 0;
}

export function pg_get_viewdef_ext(fcinfo: FunctionCallInfoBaseData): Datum {
  // By OID
  const viewoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const pretty: boolean = DatumGetBool(fcinfo.args[1].value);
  let prettyFlags: number = 0;
  let res: Ptr = null;
  prettyFlags = pretty ? 7 : 0x2;
  res = pg_get_viewdef_worker(viewoid, prettyFlags, WRAP_COLUMN_DEFAULT);
  if (res === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return string_to_text(res) ?? 0;
}

export function pg_get_viewdef_wrap(fcinfo: FunctionCallInfoBaseData): Datum {
  // By OID
  const viewoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const wrap: number = DatumGetInt32(fcinfo.args[1].value);
  let prettyFlags: number = 0;
  let res: Ptr = null;
  // calling this implies we want pretty printing
  prettyFlags = 7;
  res = pg_get_viewdef_worker(viewoid, prettyFlags, wrap);
  if (res === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return string_to_text(res) ?? 0;
}

export function pg_get_viewdef_name(fcinfo: FunctionCallInfoBaseData): Datum {
  // By qualified name
  const viewname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let prettyFlags: number = 0;
  let viewrel: RangeVar = null;
  let viewoid: Oid = 0;
  let res: Ptr = null;
  prettyFlags = PRETTYFLAG_INDENT;
  // Look up view name.  Can't lock it - we might not have privileges.
  viewrel = makeRangeVarFromNameList(textToQualifiedNameList(viewname));
  viewoid = RangeVarGetRelidExtended(viewrel, 0, 0, null, null);
  res = pg_get_viewdef_worker(viewoid, prettyFlags, WRAP_COLUMN_DEFAULT);
  if (res === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return string_to_text(res) ?? 0;
}

export function pg_get_viewdef_name_ext(fcinfo: FunctionCallInfoBaseData): Datum {
  // By qualified name
  const viewname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const pretty: boolean = DatumGetBool(fcinfo.args[1].value);
  let prettyFlags: number = 0;
  let viewrel: RangeVar = null;
  let viewoid: Oid = 0;
  let res: Ptr = null;
  prettyFlags = pretty ? 7 : 0x2;
  // Look up view name.  Can't lock it - we might not have privileges.
  viewrel = makeRangeVarFromNameList(textToQualifiedNameList(viewname));
  viewoid = RangeVarGetRelidExtended(viewrel, 0, 0, null, null);
  res = pg_get_viewdef_worker(viewoid, prettyFlags, WRAP_COLUMN_DEFAULT);
  if (res === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return string_to_text(res) ?? 0;
}

/** Common code for by-OID and by-name variants of pg_get_viewdef */
export function pg_get_viewdef_worker(viewoid: Oid, prettyFlags: number, wrapColumn: number): Ptr {
  let spirc: number = 0;
  let ruletup: HeapTupleData = null;
  let rulettc: TupleDescData = null;
  const buf = new StringInfoData();
  // Do this first so that string is alloc'd in outer context not SPI's.
  initStringInfo(buf);
  // Connect to SPI manager
  SPI_connect();
  // On the first call prepare the plan to lookup pg_rewrite. We read
  // pg_rewrite over the SPI manager instead of using the syscache to be
  // checked for read access on pg_rewrite.
  if (plan_getviewrule === null) {
    let plan: _SPI_plan = null;
    const argtypes = new Uint32Array(2);
    argtypes[0] = OIDOID;
    argtypes[1] = NAMEOID;
    plan = SPI_prepare(query_getviewrule, 2, argtypes);
    if (plan === null) {
      throw elog(21, $c, 825, 'pg_get_viewdef_worker')("SPI_prepare failed for \"%s\"", query_getviewrule);
    }
    SPI_keepplan(plan);
    plan_getviewrule = plan;
  }
  const args = newArray<Datum>(2, 0);
  // Get the pg_rewrite tuple for the view's SELECT rule
  args[0] = ObjectIdGetDatum(viewoid);
  args[1] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum($("_RETURN")));
  const nulls = newBytes(2);
  nulls.$m.i8[nulls.$o] = 32 /* ' ' */;
  nulls.$m.i8[nulls.$o + 1] = 32 /* ' ' */;
  spirc = SPI_execute_plan(plan_getviewrule, args, nulls, true, 0);
  if (spirc !== SPI_OK_SELECT) {
    throw elog(21, $c, 839, 'pg_get_viewdef_worker')("failed to get pg_rewrite tuple for view %u", viewoid);
  }
  if (SPI_processed !== 1n) {
    // There is no tuple data available here, just keep the output buffer
    // empty.
  } else {
    // Get the rule's definition and put it into executor's memory
    ruletup = SPI_tuptable.vals[0];
    rulettc = SPI_tuptable.tupdesc;
    make_viewdef(buf, ruletup, rulettc, prettyFlags, wrapColumn);
  }
  // Disconnect from SPI manager
  if (SPI_finish() !== SPI_OK_FINISH) {
    throw elog(21, $c, 861, 'pg_get_viewdef_worker')("SPI_finish failed");
  }
  if (buf.len === 0) {
    return null;
  }
  return buf.data;
}

/** pg_get_triggerdef    - Get the definition of a trigger */
export function pg_get_triggerdef(fcinfo: FunctionCallInfoBaseData): Datum {
  const trigid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let res: Ptr = null;
  res = pg_get_triggerdef_worker(trigid, false);
  if (res === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return string_to_text(res) ?? 0;
}

export function pg_get_triggerdef_ext(fcinfo: FunctionCallInfoBaseData): Datum {
  const trigid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const pretty: boolean = DatumGetBool(fcinfo.args[1].value);
  let res: Ptr = null;
  res = pg_get_triggerdef_worker(trigid, pretty);
  if (res === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return string_to_text(res) ?? 0;
}

export function pg_get_triggerdef_worker(trigid: Oid, pretty: boolean): Ptr {
  let $tmp: Ptr;
  let ht_trig: HeapTupleData = null;
  let trigrec: FormData_pg_trigger = null;
  let tgrel: RelationData = null;
  let tgscan: SysScanDescData = null;
  let findx: number = 0;
  let tgname: Ptr = null;
  let tgoldtable: Ptr = null;
  let tgnewtable: Ptr = null;
  let value: Datum = 0;
  const isnull = [false];
  // Fetch the pg_trigger tuple by the Oid of the trigger
  tgrel = table_open(TriggerRelationId, AccessShareLock);
  const skey = allocArray(ScanKeyData, 1);
  ScanKeyInit(skey[0], Anum_pg_trigger_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(trigid));
  tgscan = systable_beginscan(tgrel, TriggerOidIndexId, true, null, 1, firstOf(skey));
  ht_trig = systable_getnext(tgscan);
  if (ht_trig === null) {
    systable_endscan(tgscan);
    table_close(tgrel, AccessShareLock);
    return null;
  }
  trigrec = FormData_pg_trigger.of(GETSTRUCT(ht_trig));
  const buf = new StringInfoData();
  // Start the trigger definition. Note that the trigger's name should never
  // be schema-qualified, but the trigger rel's name may be.
  initStringInfo(buf);
  tgname = trigrec.tgname.data;
  appendStringInfo(buf, "CREATE %sTRIGGER %s ", trigrec.tgconstraint !== 0 ? $("CONSTRAINT ") : $(""), quote_identifier(tgname));
  if ((trigrec.tgtype & 66) === 2) {
    appendStringInfoString(buf, $("BEFORE"));
  } else if ((trigrec.tgtype & 66) === 0) {
    appendStringInfoString(buf, $("AFTER"));
  } else if ((trigrec.tgtype & 66) === 64) {
    appendStringInfoString(buf, $("INSTEAD OF"));
  } else {
    throw elog(21, $c, 960, 'pg_get_triggerdef_worker')("unexpected tgtype value: %d", trigrec.tgtype);
  }
  if (trigrec.tgtype & 4) {
    appendStringInfoString(buf, $(" INSERT"));
    findx++;
  }
  if (trigrec.tgtype & 8) {
    if (findx > 0) {
      appendStringInfoString(buf, $(" OR DELETE"));
    } else {
      appendStringInfoString(buf, $(" DELETE"));
    }
    findx++;
  }
  if (trigrec.tgtype & 16) {
    if (findx > 0) {
      appendStringInfoString(buf, $(" OR UPDATE"));
    } else {
      appendStringInfoString(buf, $(" UPDATE"));
    }
    findx++;
    // tgattr is first var-width field, so OK to access directly
    if (trigrec.$m.getI32(trigrec.$o + 116 /* tgattr.dim1 */) > 0) {
      let i: number = 0;
      appendStringInfoString(buf, $(" OF "));
      for (i = 0; i < trigrec.$m.getI32(trigrec.$o + 116 /* tgattr.dim1 */); i++) {
        let attname: Ptr = null;
        if (i > 0) {
          appendStringInfoString(buf, $(", "));
        }
        attname = get_attname(trigrec.tgrelid, trigrec.tgattr.values$at(i), false);
        appendStringInfoString(buf, quote_identifier(attname));
      }
    }
  }
  if (trigrec.tgtype & 32) {
    if (findx > 0) {
      appendStringInfoString(buf, $(" OR TRUNCATE"));
    } else {
      appendStringInfoString(buf, $(" TRUNCATE"));
    }
    findx++;
  }
  // In non-pretty mode, always schema-qualify the target table name for
  // safety.  In pretty mode, schema-qualify only if not visible.
  appendStringInfo(buf, " ON %s ", pretty ? generate_relation_name(trigrec.tgrelid, null) : generate_qualified_relation_name(trigrec.tgrelid));
  if (trigrec.tgconstraint !== 0) {
    if (trigrec.tgconstrrelid !== 0) {
      appendStringInfo(buf, "FROM %s ", generate_relation_name(trigrec.tgconstrrelid, null));
    }
    if (!trigrec.tgdeferrable) {
      appendStringInfoString(buf, $("NOT "));
    }
    appendStringInfoString(buf, $("DEFERRABLE INITIALLY "));
    if (trigrec.tginitdeferred) {
      appendStringInfoString(buf, $("DEFERRED "));
    } else {
      appendStringInfoString(buf, $("IMMEDIATE "));
    }
  }
  value = fastgetattr(ht_trig, Anum_pg_trigger_tgoldtable, tgrel.rd_att, isnull);
  if (!isnull[0]) {
    tgoldtable = DatumGetName(value).data;
  } else {
    tgoldtable = null;
  }
  value = fastgetattr(ht_trig, Anum_pg_trigger_tgnewtable, tgrel.rd_att, isnull);
  if (!isnull[0]) {
    tgnewtable = DatumGetName(value).data;
  } else {
    tgnewtable = null;
  }
  if (tgoldtable !== null || tgnewtable !== null) {
    appendStringInfoString(buf, $("REFERENCING "));
    if (tgoldtable !== null) {
      appendStringInfo(buf, "OLD TABLE AS %s ", quote_identifier(tgoldtable));
    }
    if (tgnewtable !== null) {
      appendStringInfo(buf, "NEW TABLE AS %s ", quote_identifier(tgnewtable));
    }
  }
  if (trigrec.tgtype & 1) {
    appendStringInfoString(buf, $("FOR EACH ROW "));
  } else {
    appendStringInfoString(buf, $("FOR EACH STATEMENT "));
  }
  // If the trigger has a WHEN qualification, add that
  value = fastgetattr(ht_trig, Anum_pg_trigger_tgqual, tgrel.rd_att, isnull);
  if (!isnull[0]) {
    let qual: Node = null;
    let relkind: number = 0;
    let oldrte: RangeTblEntry = null;
    let newrte: RangeTblEntry = null;
    appendStringInfoString(buf, $("WHEN ("));
    qual = stringToNode(text_to_cstring(DatumGetPointer(value)));
    relkind = get_rel_relkind(trigrec.tgrelid);
    // Build minimal OLD and NEW RTEs for the rel
    oldrte = makeNode(RangeTblEntry, T_RangeTblEntry);
    oldrte.rtekind = RTE_RELATION;
    oldrte.relid = trigrec.tgrelid;
    oldrte.relkind = relkind;
    oldrte.rellockmode = AccessShareLock;
    oldrte.alias = makeAlias($("old"), null);
    oldrte.eref = oldrte.alias;
    oldrte.lateral = false;
    oldrte.inh = false;
    oldrte.inFromCl = true;
    newrte = makeNode(RangeTblEntry, T_RangeTblEntry);
    newrte.rtekind = RTE_RELATION;
    newrte.relid = trigrec.tgrelid;
    newrte.relkind = relkind;
    newrte.rellockmode = AccessShareLock;
    newrte.alias = makeAlias($("new"), null);
    newrte.eref = newrte.alias;
    newrte.lateral = false;
    newrte.inh = false;
    newrte.inFromCl = true;
    const dpns = new deparse_namespace();
    // Build two-element rtable
    dpns.rtable = list_make2_impl(T_List, list_make_ptr_cell(oldrte), list_make_ptr_cell(newrte));
    dpns.subplans = null;
    dpns.ctes = null;
    dpns.appendrels = null;
    set_rtable_names(dpns, null, null);
    set_simple_column_names(dpns);
    const context = new deparse_context();
    // Set up context with one-deep namespace stack
    context.buf = buf;
    context.namespaces = list_make1_impl(T_List, list_make_ptr_cell(dpns));
    context.resultDesc = null;
    context.targetList = null;
    context.windowClause = null;
    context.varprefix = true;
    context.prettyFlags = pretty ? 7 : 0x2;
    context.wrapColumn = WRAP_COLUMN_DEFAULT;
    context.indentLevel = PRETTYINDENT_STD;
    context.colNamesVisible = true;
    context.inGroupBy = false;
    context.varInOrderBy = false;
    context.appendparents = null;
    get_rule_expr(qual, context, false);
    appendStringInfoString(buf, $(") "));
  }
  appendStringInfo(buf, "EXECUTE FUNCTION %s(", generate_function_name(trigrec.tgfoid, 0, null, null, false, null, false));
  if (trigrec.tgnargs > 0) {
    let p$: Mem = null, p = 0;
    let i: number = 0;
    value = fastgetattr(ht_trig, Anum_pg_trigger_tgargs, tgrel.rd_att, isnull);
    if (isnull[0]) {
      throw elog(21, $c, 1143, 'pg_get_triggerdef_worker')("tgargs is null for trigger %u", trigid);
    }
    p$ = memOf($tmp = VARDATA_ANY(pg_detoast_datum_packed(DatumGetPointer(value)))), p = offOf($tmp);
    for (i = 0; i < trigrec.tgnargs; i++) {
      if (i > 0) {
        appendStringInfoString(buf, $(", "));
      }
      simple_quote_literal(buf, ptrTo(p$, p));
      // advance p to next string embedded in tgargs
      while (p$.i8[p]) {
        p++;
      }
      p++;
    }
  }
  // We deliberately do not put semi-colon at end
  appendStringInfoChar(buf, 41 /* ')' */);
  // Clean up
  systable_endscan(tgscan);
  table_close(tgrel, AccessShareLock);
  return buf.data;
}

/**
 * pg_get_indexdef      - Get the definition of an index
 *
 * In the extended version, there is a colno argument as well as pretty bool.
 * if colno == 0, we want a complete index definition.
 * if colno > 0, we only want the Nth index key's variable or expression.
 *
 * Note that the SQL-function versions of this omit any info about the
 * index tablespace; this is intentional because pg_dump wants it that way.
 * However pg_get_indexdef_string() includes the index tablespace.
 */
export function pg_get_indexdef(fcinfo: FunctionCallInfoBaseData): Datum {
  const indexrelid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let prettyFlags: number = 0;
  let res: Ptr = null;
  prettyFlags = PRETTYFLAG_INDENT;
  res = pg_get_indexdef_worker(indexrelid, 0, null, false, false, false, false, prettyFlags, true);
  if (res === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return string_to_text(res) ?? 0;
}

export function pg_get_indexdef_ext(fcinfo: FunctionCallInfoBaseData): Datum {
  const indexrelid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const colno: number = DatumGetInt32(fcinfo.args[1].value);
  const pretty: boolean = DatumGetBool(fcinfo.args[2].value);
  let prettyFlags: number = 0;
  let res: Ptr = null;
  prettyFlags = pretty ? 7 : 0x2;
  res = pg_get_indexdef_worker(indexrelid, colno, null, colno !== 0, false, false, false, prettyFlags, true);
  if (res === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return string_to_text(res) ?? 0;
}

/**
 * Internal version for use by ALTER TABLE.
 * Includes a tablespace clause in the result.
 * Returns a palloc'd C string; no pretty-printing.
 */
export function pg_get_indexdef_string(indexrelid: Oid): Ptr {
  return pg_get_indexdef_worker(indexrelid, 0, null, false, false, true, true, 0, false);
}

/** Internal version that just reports the key-column definitions */
export function pg_get_indexdef_columns(indexrelid: Oid, pretty: boolean): Ptr {
  let prettyFlags: number = 0;
  prettyFlags = pretty ? 7 : 0x2;
  return pg_get_indexdef_worker(indexrelid, 0, null, true, true, false, false, prettyFlags, false);
}

/** Internal version, extensible with flags to control its behavior */
export function pg_get_indexdef_columns_extended(indexrelid: Oid, flags: number): Ptr {
  const pretty: boolean = (flags & RULE_INDEXDEF_PRETTY) !== 0;
  const keys_only: boolean = (flags & RULE_INDEXDEF_KEYS_ONLY) !== 0;
  let prettyFlags: number = 0;
  prettyFlags = pretty ? 7 : 0x2;
  return pg_get_indexdef_worker(indexrelid, 0, null, true, keys_only, false, false, prettyFlags, false);
}

/**
 * Internal workhorse to decompile an index definition.
 *
 * This is now used for exclusion constraints as well: if excludeOps is not
 * NULL then it points to an array of exclusion operator OIDs.
 */
export function pg_get_indexdef_worker(indexrelid: Oid, colno: number, excludeOps: Arr<Oid>, attrsOnly: boolean, keysOnly: boolean, showTblSpc: boolean, inherits: boolean, prettyFlags: number, missing_ok: boolean): Ptr {
  // might want a separate isConstraint parameter later
  const isConstraint: boolean = excludeOps !== null;
  let ht_idx: HeapTupleData = null;
  let ht_idxrel: HeapTupleData = null;
  let ht_am: HeapTupleData = null;
  let idxrec: FormData_pg_index = null;
  let idxrelrec: FormData_pg_class = null;
  let amrec: FormData_pg_am = null;
  let amroutine: IndexAmRoutine = null;
  let indexprs: List = null;
  let indexpr_item: ListCell = null;
  let context: List = null;
  let indrelid: Oid = 0;
  let keyno: number = 0;
  let indcollDatum: Datum = 0;
  let indclassDatum: Datum = 0;
  let indoptionDatum: Datum = 0;
  let indcollation: oidvector = null;
  let indclass: oidvector = null;
  let indoption: int2vector = null;
  let str: Ptr = null;
  let sep: Ptr = null;
  // Fetch the pg_index tuple by the Oid of the index
  ht_idx = SearchSysCache1(INDEXRELID, ObjectIdGetDatum(indexrelid));
  if (ht_idx === null) {
    if (missing_ok) {
      return null;
    }
    throw elog(21, $c, 1311, 'pg_get_indexdef_worker')("cache lookup failed for index %u", indexrelid);
  }
  idxrec = FormData_pg_index.of(GETSTRUCT(ht_idx));
  indrelid = idxrec.indrelid;
  // Must get indcollation, indclass, and indoption the hard way
  indcollDatum = SysCacheGetAttrNotNull(INDEXRELID, ht_idx, Anum_pg_index_indcollation);
  indcollation = oidvector.of(DatumGetPointer(indcollDatum));
  indclassDatum = SysCacheGetAttrNotNull(INDEXRELID, ht_idx, Anum_pg_index_indclass);
  indclass = oidvector.of(DatumGetPointer(indclassDatum));
  indoptionDatum = SysCacheGetAttrNotNull(INDEXRELID, ht_idx, Anum_pg_index_indoption);
  indoption = int2vector.of(DatumGetPointer(indoptionDatum));
  // Fetch the pg_class tuple of the index relation
  ht_idxrel = SearchSysCache1(RELOID, ObjectIdGetDatum(indexrelid));
  if (ht_idxrel === null) {
    throw elog(21, $c, 1336, 'pg_get_indexdef_worker')("cache lookup failed for relation %u", indexrelid);
  }
  idxrelrec = FormData_pg_class.of(GETSTRUCT(ht_idxrel));
  // Fetch the pg_am tuple of the index' access method
  ht_am = SearchSysCache1(AMOID, ObjectIdGetDatum(idxrelrec.relam));
  if (ht_am === null) {
    throw elog(21, $c, 1344, 'pg_get_indexdef_worker')("cache lookup failed for access method %u", idxrelrec.relam);
  }
  amrec = FormData_pg_am.of(GETSTRUCT(ht_am));
  // Fetch the index AM's API struct
  amroutine = GetIndexAmRoutine(amrec.amhandler);
  // Get the index expressions, if any.  (NOTE: we do not use the relcache
  // versions of the expressions and predicate, because we want to display
  // non-const-folded expressions.)
  if (!heap_attisnull(ht_idx, Anum_pg_index_indexprs, null)) {
    let exprsDatum: Datum = 0;
    let exprsString: Ptr = null;
    exprsDatum = SysCacheGetAttrNotNull(INDEXRELID, ht_idx, Anum_pg_index_indexprs);
    exprsString = text_to_cstring(DatumGetPointer(exprsDatum));
    indexprs = stringToNode(exprsString);
    pfree(exprsString);
  } else {
    indexprs = null;
  }
  indexpr_item = list_head(indexprs);
  context = deparse_context_for(get_relation_name(indrelid), indrelid);
  const buf = new StringInfoData();
  // Start the index definition.  Note that the index's name should never be
  // schema-qualified, but the indexed rel's name may be.
  initStringInfo(buf);
  if (!attrsOnly) {
    if (!isConstraint) {
      appendStringInfo(buf, "CREATE %sINDEX %s ON %s%s USING %s (", idxrec.indisunique ? $("UNIQUE ") : $(""), quote_identifier(idxrelrec.relname.data), idxrelrec.relkind === RELKIND_PARTITIONED_INDEX && !inherits ? $("ONLY ") : $(""), prettyFlags & PRETTYFLAG_SCHEMA ? generate_relation_name(indrelid, null) : generate_qualified_relation_name(indrelid), quote_identifier(amrec.amname.data));
    } else {
      // currently, must be EXCLUDE constraint
      appendStringInfo(buf, "EXCLUDE USING %s (", quote_identifier(amrec.amname.data));
    }
  }
  // Report the indexed attributes
  sep = $("");
  for (keyno = 0; keyno < idxrec.indnatts; keyno++) {
    const attnum: AttrNumber = idxrec.indkey.values$at(keyno);
    const keycoltype = [0];
    const keycolcollation = [0];
    // Ignore non-key attributes if told to.
    if (keysOnly && keyno >= idxrec.indnkeyatts) {
      break;
    }
    // Otherwise, print INCLUDE to divide key and non-key attrs.
    if (colno === 0 && keyno === idxrec.indnkeyatts) {
      appendStringInfoString(buf, $(") INCLUDE ("));
      sep = $("");
    }
    if (colno === 0) {
      appendStringInfoString(buf, sep);
    }
    sep = $(", ");
    if (attnum !== 0) {
      // Simple index column
      let attname: Ptr = null;
      const keycoltypmod = [0];
      attname = get_attname(indrelid, attnum, false);
      if (colno === 0 || colno === keyno + 1) {
        appendStringInfoString(buf, quote_identifier(attname));
      }
      get_atttypetypmodcoll(indrelid, attnum, keycoltype, keycoltypmod, keycolcollation);
    } else {
      // expressional index
      let indexkey: Node = null;
      if (indexpr_item === null) {
        throw elog(21, $c, 1443, 'pg_get_indexdef_worker')("too few entries in indexprs list");
      }
      indexkey = indexpr_item.ptr_value;
      indexpr_item = lnext(indexprs, indexpr_item);
      // Deparse
      str = deparse_expression_pretty(indexkey, context, false, false, prettyFlags, 0);
      if (colno === 0 || colno === keyno + 1) {
        // Need parens if it's not a bare function call
        if (looks_like_function(indexkey)) {
          appendStringInfoString(buf, str);
        } else {
          appendStringInfo(buf, "(%s)", str);
        }
      }
      keycoltype[0] = exprType(indexkey);
      keycolcollation[0] = exprCollation(indexkey);
    }
    // Print additional decoration for (selected) key columns
    if (!attrsOnly && keyno < idxrec.indnkeyatts && (colno === 0 || colno === keyno + 1)) {
      const opt: number = indoption.values$at(keyno);
      const indcoll: Oid = indcollation.values$at(keyno);
      const attoptions: Datum = get_attoptions(indexrelid, toInt16(keyno + 1));
      const has_options: boolean = attoptions !== 0;
      // Add collation, if not default for column
      if (indcoll !== 0 && indcoll !== keycolcollation[0]) {
        appendStringInfo(buf, " COLLATE %s", generate_collation_name(indcoll));
      }
      // Add the operator class name, if not default
      get_opclass_name(indclass.values$at(keyno), has_options ? InvalidOid : keycoltype[0], buf);
      if (has_options) {
        appendStringInfoString(buf, $(" ("));
        get_reloptions(buf, attoptions);
        appendStringInfoChar(buf, 41 /* ')' */);
      }
      // Add options if relevant
      if (amroutine.amcanorder) {
        // if it supports sort ordering, report DESC and NULLS opts
        if (opt & INDOPTION_DESC) {
          appendStringInfoString(buf, $(" DESC"));
          // NULLS FIRST is the default in this case
          if ((opt & INDOPTION_NULLS_FIRST) === 0) {
            appendStringInfoString(buf, $(" NULLS LAST"));
          }
        } else {
          if (opt & INDOPTION_NULLS_FIRST) {
            appendStringInfoString(buf, $(" NULLS FIRST"));
          }
        }
      }
      // Add the exclusion operator if relevant
      if (excludeOps !== null) {
        appendStringInfo(buf, " WITH %s", generate_operator_name(excludeOps[keyno], keycoltype[0], keycoltype[0]));
      }
    }
  }
  if (!attrsOnly) {
    appendStringInfoChar(buf, 41 /* ')' */);
    if (idxrec.indnullsnotdistinct) {
      appendStringInfoString(buf, $(" NULLS NOT DISTINCT"));
    }
    // If it has options, append "WITH (options)"
    str = flatten_reloptions(indexrelid);
    if (str) {
      appendStringInfo(buf, " WITH (%s)", str);
      pfree(str);
    }
    // Print tablespace, but only if requested
    if (showTblSpc) {
      let tblspc: Oid = 0;
      tblspc = get_rel_tablespace(indexrelid);
      if (tblspc !== 0) {
        if (isConstraint) {
          appendStringInfoString(buf, $(" USING INDEX"));
        }
        appendStringInfo(buf, " TABLESPACE %s", quote_identifier(get_tablespace_name(tblspc)));
      }
    }
    // If it's a partial index, decompile and append the predicate
    if (!heap_attisnull(ht_idx, Anum_pg_index_indpred, null)) {
      let node: Node = null;
      let predDatum: Datum = 0;
      let predString: Ptr = null;
      // Convert text string to node tree
      predDatum = SysCacheGetAttrNotNull(INDEXRELID, ht_idx, Anum_pg_index_indpred);
      predString = text_to_cstring(DatumGetPointer(predDatum));
      node = stringToNode(predString);
      pfree(predString);
      // Deparse
      str = deparse_expression_pretty(node, context, false, false, prettyFlags, 0);
      if (isConstraint) {
        appendStringInfo(buf, " WHERE (%s)", str);
      } else {
        appendStringInfo(buf, " WHERE %s", str);
      }
    }
  }
  // Clean up
  ReleaseSysCache(ht_idx);
  ReleaseSysCache(ht_idxrel);
  ReleaseSysCache(ht_am);
  return buf.data;
}

/**
 * pg_get_querydef
 *
 * Public entry point to deparse one query parsetree.
 * The pretty flags are determined by GET_PRETTY_FLAGS(pretty).
 *
 * The result is a palloc'd C string.
 */
export function pg_get_querydef(query: Query, pretty: boolean): Ptr {
  let prettyFlags: number = 0;
  prettyFlags = pretty ? 7 : 0x2;
  const buf = new StringInfoData();
  initStringInfo(buf);
  get_query_def(query, buf, null, null, true, prettyFlags, WRAP_COLUMN_DEFAULT, 0);
  return buf.data;
}

/**
 * pg_get_statisticsobjdef
 *   Get the definition of an extended statistics object
 */
export function pg_get_statisticsobjdef(fcinfo: FunctionCallInfoBaseData): Datum {
  const statextid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let res: Ptr = null;
  res = pg_get_statisticsobj_worker(statextid, false, true);
  if (res === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return string_to_text(res) ?? 0;
}

/**
 * Internal version for use by ALTER TABLE.
 * Returns a palloc'd C string; no pretty-printing.
 */
export function pg_get_statisticsobjdef_string(statextid: Oid): Ptr {
  return pg_get_statisticsobj_worker(statextid, false, false);
}

/**
 * pg_get_statisticsobjdef_columns
 *   Get columns and expressions for an extended statistics object
 */
export function pg_get_statisticsobjdef_columns(fcinfo: FunctionCallInfoBaseData): Datum {
  const statextid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let res: Ptr = null;
  res = pg_get_statisticsobj_worker(statextid, true, true);
  if (res === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return string_to_text(res) ?? 0;
}

/** Internal workhorse to decompile an extended statistics object. */
export function pg_get_statisticsobj_worker(statextid: Oid, columns_only: boolean, missing_ok: boolean): Ptr {
  let statextrec: FormData_pg_statistic_ext = null;
  let statexttup: HeapTupleData = null;
  let colno: number = 0;
  let nsp: Ptr = null;
  let arr: ArrayType = null;
  let enabled: Ptr = null;
  let datum: Datum = 0;
  let ndistinct_enabled: boolean = false;
  let dependencies_enabled: boolean = false;
  let mcv_enabled: boolean = false;
  let i: number = 0;
  let context: List = null;
  let lc: ListCell = null;
  let exprs: List = null;
  let has_exprs: boolean = false;
  let ncolumns: number = 0;
  statexttup = SearchSysCache1(STATEXTOID, ObjectIdGetDatum(statextid));
  if (statexttup === null) {
    if (missing_ok) {
      return null;
    }
    throw elog(21, $c, 1682, 'pg_get_statisticsobj_worker')("cache lookup failed for statistics object %u", statextid);
  }
  // has the statistics expressions?
  has_exprs = !heap_attisnull(statexttup, Anum_pg_statistic_ext_stxexprs, null);
  statextrec = FormData_pg_statistic_ext.of(GETSTRUCT(statexttup));
  // Get the statistics expressions, if any.  (NOTE: we do not use the
  // relcache versions of the expressions, because we want to display
  // non-const-folded expressions.)
  if (has_exprs) {
    let exprsDatum: Datum = 0;
    let exprsString: Ptr = null;
    exprsDatum = SysCacheGetAttrNotNull(STATEXTOID, statexttup, Anum_pg_statistic_ext_stxexprs);
    exprsString = text_to_cstring(DatumGetPointer(exprsDatum));
    exprs = stringToNode(exprsString);
    pfree(exprsString);
  } else {
    exprs = null;
  }
  // count the number of columns (attributes and expressions)
  ncolumns = statextrec.$m.getI32(statextrec.$o + 96 /* stxkeys.dim1 */) + list_length(exprs);
  const buf = new StringInfoData();
  initStringInfo(buf);
  if (!columns_only) {
    nsp = get_namespace_name_or_temp(statextrec.stxnamespace);
    appendStringInfo(buf, "CREATE STATISTICS %s", quote_qualified_identifier(nsp, statextrec.stxname.data));
    // Decode the stxkind column so that we know which stats types to
    // print.
    datum = SysCacheGetAttrNotNull(STATEXTOID, statexttup, Anum_pg_statistic_ext_stxkind);
    arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(datum)));
    if (arr.ndim !== 1 || arr.dataoffset !== 0 || arr.elemtype !== CHAROID) {
      throw elog(21, $c, 1731, 'pg_get_statisticsobj_worker')("stxkind is not a 1-D char array");
    }
    enabled = arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8));
    ndistinct_enabled = false;
    dependencies_enabled = false;
    mcv_enabled = false;
    for (i = 0; i < readI32(arr.$add(ArrayType.$size)); i++) {
      if (enabled.$m.i8[enabled.$o + i] === STATS_EXT_NDISTINCT) {
        ndistinct_enabled = true;
      } else if (enabled.$m.i8[enabled.$o + i] === STATS_EXT_DEPENDENCIES) {
        dependencies_enabled = true;
      } else if (enabled.$m.i8[enabled.$o + i] === STATS_EXT_MCV) {
        mcv_enabled = true;
      }
      // ignore STATS_EXT_EXPRESSIONS (it's built automatically)
    }
    // If any option is disabled, then we'll need to append the types
    // clause to show which options are enabled.  We omit the types clause
    // on purpose when all options are enabled, so a pg_dump/pg_restore
    // will create all statistics types on a newer postgres version, if
    // the statistics had all options enabled on the original version.
    //
    // But if the statistics is defined on just a single column, it has to
    // be an expression statistics. In that case we don't need to specify
    // kinds.
    if ((!ndistinct_enabled || !dependencies_enabled || !mcv_enabled) && ncolumns > 1) {
      let gotone: boolean = false;
      appendStringInfoString(buf, $(" ("));
      if (ndistinct_enabled) {
        appendStringInfoString(buf, $("ndistinct"));
        gotone = true;
      }
      if (dependencies_enabled) {
        appendStringInfo(buf, "%sdependencies", gotone ? $(", ") : $(""));
        gotone = true;
      }
      if (mcv_enabled) {
        appendStringInfo(buf, "%smcv", gotone ? $(", ") : $(""));
      }
      appendStringInfoChar(buf, 41 /* ')' */);
    }
    appendStringInfoString(buf, $(" ON "));
  }
  // decode simple column references
  for (colno = 0; colno < statextrec.$m.getI32(statextrec.$o + 96 /* stxkeys.dim1 */); colno++) {
    const attnum: AttrNumber = statextrec.stxkeys.values$at(colno);
    let attname: Ptr = null;
    if (colno > 0) {
      appendStringInfoString(buf, $(", "));
    }
    attname = get_attname(statextrec.stxrelid, attnum, false);
    appendStringInfoString(buf, quote_identifier(attname));
  }
  context = deparse_context_for(get_relation_name(statextrec.stxrelid), statextrec.stxrelid);
  for (let lc__state = { l: exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: Node = lc.ptr_value;
    let str: Ptr = null;
    const prettyFlags: number = PRETTYFLAG_PAREN;
    str = deparse_expression_pretty(expr, context, false, false, prettyFlags, 0);
    if (colno > 0) {
      appendStringInfoString(buf, $(", "));
    }
    // Need parens if it's not a bare function call
    if (looks_like_function(expr)) {
      appendStringInfoString(buf, str);
    } else {
      appendStringInfo(buf, "(%s)", str);
    }
    colno++;
  }
  if (!columns_only) {
    appendStringInfo(buf, " FROM %s", generate_relation_name(statextrec.stxrelid, null));
  }
  ReleaseSysCache(statexttup);
  return buf.data;
}

/** Generate text array of expressions for statistics object. */
export function pg_get_statisticsobjdef_expressions(fcinfo: FunctionCallInfoBaseData): Datum {
  const statextid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let statextrec: FormData_pg_statistic_ext = null;
  let statexttup: HeapTupleData = null;
  let datum: Datum = 0;
  let context: List = null;
  let lc: ListCell = null;
  let exprs: List = null;
  let has_exprs: boolean = false;
  let tmp: Ptr = null;
  let astate: ArrayBuildState = null;
  statexttup = SearchSysCache1(STATEXTOID, ObjectIdGetDatum(statextid));
  if (statexttup === null) {
    fcinfo.isnull = true;
    return 0;
  }
  // Does the stats object have expressions?
  has_exprs = !heap_attisnull(statexttup, Anum_pg_statistic_ext_stxexprs, null);
  // no expressions? we're done
  if (!has_exprs) {
    ReleaseSysCache(statexttup);
    fcinfo.isnull = true;
    return 0;
  }
  statextrec = FormData_pg_statistic_ext.of(GETSTRUCT(statexttup));
  // Get the statistics expressions, and deparse them into text values.
  datum = SysCacheGetAttrNotNull(STATEXTOID, statexttup, Anum_pg_statistic_ext_stxexprs);
  tmp = text_to_cstring(DatumGetPointer(datum));
  exprs = stringToNode(tmp);
  pfree(tmp);
  context = deparse_context_for(get_relation_name(statextrec.stxrelid), statextrec.stxrelid);
  for (let lc__state = { l: exprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const expr: Node = lc.ptr_value;
    let str: Ptr = null;
    const prettyFlags: number = PRETTYFLAG_INDENT;
    str = deparse_expression_pretty(expr, context, false, false, prettyFlags, 0);
    astate = accumArrayResult(astate, cstring_to_text(str) ?? 0, false, TEXTOID, CurrentMemoryContext);
  }
  ReleaseSysCache(statexttup);
  return makeArrayResult(astate, CurrentMemoryContext);
}

/**
 * pg_get_partkeydef
 *
 * Returns the partition key specification, ie, the following:
 *
 * { RANGE | LIST | HASH } (column opt_collation opt_opclass [, ...])
 */
export function pg_get_partkeydef(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let res: Ptr = null;
  res = pg_get_partkeydef_worker(relid, PRETTYFLAG_INDENT, false, true);
  if (res === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return string_to_text(res) ?? 0;
}

/** Internal version that just reports the column definitions */
export function pg_get_partkeydef_columns(relid: Oid, pretty: boolean): Ptr {
  let prettyFlags: number = 0;
  prettyFlags = pretty ? 7 : 0x2;
  return pg_get_partkeydef_worker(relid, prettyFlags, true, false);
}

/** Internal workhorse to decompile a partition key definition. */
export function pg_get_partkeydef_worker(relid: Oid, prettyFlags: number, attrsOnly: boolean, missing_ok: boolean): Ptr {
  let form: FormData_pg_partitioned_table = null;
  let tuple: HeapTupleData = null;
  let partclass: oidvector = null;
  let partcollation: oidvector = null;
  let partexprs: List = null;
  let partexpr_item: ListCell = null;
  let context: List = null;
  let datum: Datum = 0;
  let keyno: number = 0;
  let str: Ptr = null;
  let sep: Ptr = null;
  tuple = SearchSysCache1(PARTRELID, ObjectIdGetDatum(relid));
  if (tuple === null) {
    if (missing_ok) {
      return null;
    }
    throw elog(21, $c, 1960, 'pg_get_partkeydef_worker')("cache lookup failed for partition key of %u", relid);
  }
  form = FormData_pg_partitioned_table.of(GETSTRUCT(tuple));
  // Must get partclass and partcollation the hard way
  datum = SysCacheGetAttrNotNull(PARTRELID, tuple, Anum_pg_partitioned_table_partclass);
  partclass = oidvector.of(DatumGetPointer(datum));
  datum = SysCacheGetAttrNotNull(PARTRELID, tuple, Anum_pg_partitioned_table_partcollation);
  partcollation = oidvector.of(DatumGetPointer(datum));
  // Get the expressions, if any.  (NOTE: we do not use the relcache
  // versions of the expressions, because we want to display
  // non-const-folded expressions.)
  if (!heap_attisnull(tuple, Anum_pg_partitioned_table_partexprs, null)) {
    let exprsDatum: Datum = 0;
    let exprsString: Ptr = null;
    exprsDatum = SysCacheGetAttrNotNull(PARTRELID, tuple, Anum_pg_partitioned_table_partexprs);
    exprsString = text_to_cstring(DatumGetPointer(exprsDatum));
    partexprs = stringToNode(exprsString);
    if ((partexprs as any as Node).type !== T_List) {
      throw elog(21, $c, 1993, 'pg_get_partkeydef_worker')("unexpected node type found in partexprs: %d", (partexprs as any as Node).type | 0);
    }
    pfree(exprsString);
  } else {
    partexprs = null;
  }
  partexpr_item = list_head(partexprs);
  context = deparse_context_for(get_relation_name(relid), relid);
  const buf = new StringInfoData();
  initStringInfo(buf);
  switch (form.partstrat) {
    case PARTITION_STRATEGY_HASH:
      if (!attrsOnly) {
        appendStringInfoString(buf, $("HASH"));
      }
      break;
    case PARTITION_STRATEGY_LIST:
      if (!attrsOnly) {
        appendStringInfoString(buf, $("LIST"));
      }
      break;
    case PARTITION_STRATEGY_RANGE:
      if (!attrsOnly) {
        appendStringInfoString(buf, $("RANGE"));
      }
      break;
    default:
      throw elog(21, $c, 2021, 'pg_get_partkeydef_worker')("unexpected partition strategy: %d", form.partstrat);
  }
  if (!attrsOnly) {
    appendStringInfoString(buf, $(" ("));
  }
  sep = $("");
  for (keyno = 0; keyno < form.partnatts; keyno++) {
    const attnum: AttrNumber = form.partattrs.values$at(keyno);
    const keycoltype = [0];
    const keycolcollation = [0];
    let partcoll: Oid = 0;
    appendStringInfoString(buf, sep);
    sep = $(", ");
    if (attnum !== 0) {
      // Simple attribute reference
      let attname: Ptr = null;
      const keycoltypmod = [0];
      attname = get_attname(relid, attnum, false);
      appendStringInfoString(buf, quote_identifier(attname));
      get_atttypetypmodcoll(relid, attnum, keycoltype, keycoltypmod, keycolcollation);
    } else {
      // Expression
      let partkey: Node = null;
      if (partexpr_item === null) {
        throw elog(21, $c, 2055, 'pg_get_partkeydef_worker')("too few entries in partexprs list");
      }
      partkey = partexpr_item.ptr_value;
      partexpr_item = lnext(partexprs, partexpr_item);
      // Deparse
      str = deparse_expression_pretty(partkey, context, false, false, prettyFlags, 0);
      // Need parens if it's not a bare function call
      if (looks_like_function(partkey)) {
        appendStringInfoString(buf, str);
      } else {
        appendStringInfo(buf, "(%s)", str);
      }
      keycoltype[0] = exprType(partkey);
      keycolcollation[0] = exprCollation(partkey);
    }
    // Add collation, if not default for column
    partcoll = partcollation.values$at(keyno);
    if (!attrsOnly && partcoll !== 0 && partcoll !== keycolcollation[0]) {
      appendStringInfo(buf, " COLLATE %s", generate_collation_name(partcoll));
    }
    // Add the operator class name, if not default
    if (!attrsOnly) {
      get_opclass_name(partclass.values$at(keyno), keycoltype[0], buf);
    }
  }
  if (!attrsOnly) {
    appendStringInfoChar(buf, 41 /* ')' */);
  }
  // Clean up
  ReleaseSysCache(tuple);
  return buf.data;
}

/**
 * pg_get_partition_constraintdef
 *
 * Returns partition constraint expression as a string for the input relation
 */
export function pg_get_partition_constraintdef(fcinfo: FunctionCallInfoBaseData): Datum {
  const relationId: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let constr_expr: Expr = null;
  let prettyFlags: number = 0;
  let context: List = null;
  let consrc: Ptr = null;
  constr_expr = get_partition_qual_relid(relationId);
  // Quick exit if no partition constraint
  if (constr_expr === null) {
    fcinfo.isnull = true;
    return 0;
  }
  // Deparse and return the constraint expression.
  prettyFlags = PRETTYFLAG_INDENT;
  context = deparse_context_for(get_relation_name(relationId), relationId);
  consrc = deparse_expression_pretty(constr_expr as any as Node, context, false, false, prettyFlags, 0);
  return string_to_text(consrc) ?? 0;
}

/**
 * pg_get_partconstrdef_string
 *
 * Returns the partition constraint as a C-string for the input relation, with
 * the given alias.  No pretty-printing.
 */
export function pg_get_partconstrdef_string(partitionId: Oid, aliasname: Ptr): Ptr {
  let constr_expr: Expr = null;
  let context: List = null;
  constr_expr = get_partition_qual_relid(partitionId);
  context = deparse_context_for(aliasname, partitionId);
  return deparse_expression(constr_expr as any as Node, context, true, false);
}

/**
 * pg_get_constraintdef
 *
 * Returns the definition for the constraint, ie, everything that needs to
 * appear after "ALTER TABLE ... ADD CONSTRAINT <constraintname>".
 */
export function pg_get_constraintdef(fcinfo: FunctionCallInfoBaseData): Datum {
  const constraintId: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let prettyFlags: number = 0;
  let res: Ptr = null;
  prettyFlags = PRETTYFLAG_INDENT;
  res = pg_get_constraintdef_worker(constraintId, false, prettyFlags, true);
  if (res === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return string_to_text(res) ?? 0;
}

export function pg_get_constraintdef_ext(fcinfo: FunctionCallInfoBaseData): Datum {
  const constraintId: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const pretty: boolean = DatumGetBool(fcinfo.args[1].value);
  let prettyFlags: number = 0;
  let res: Ptr = null;
  prettyFlags = pretty ? 7 : 0x2;
  res = pg_get_constraintdef_worker(constraintId, false, prettyFlags, true);
  if (res === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return string_to_text(res) ?? 0;
}

/** Internal version that returns a full ALTER TABLE ... ADD CONSTRAINT command */
export function pg_get_constraintdef_command(constraintId: Oid): Ptr {
  return pg_get_constraintdef_worker(constraintId, true, 0, false);
}

/** As of 9.4, we now use an MVCC snapshot for this. */
export function pg_get_constraintdef_worker(constraintId: Oid, fullCommand: boolean, prettyFlags: number, missing_ok: boolean): Ptr {
  let tup: HeapTupleData = null;
  let conForm: FormData_pg_constraint = null;
  let scandesc: SysScanDescData = null;
  const snapshot: SnapshotData = RegisterSnapshot(GetTransactionSnapshot());
  const relation: RelationData = table_open(ConstraintRelationId, AccessShareLock);
  const scankey = allocArray(ScanKeyData, 1);
  ScanKeyInit(scankey[0], Anum_pg_constraint_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(constraintId));
  scandesc = systable_beginscan(relation, ConstraintOidIndexId, true, snapshot, 1, firstOf(scankey));
  // We later use the tuple with SysCacheGetAttr() as if we had obtained it
  // via SearchSysCache, which works fine.
  tup = systable_getnext(scandesc);
  UnregisterSnapshot(snapshot);
  if (tup === null) {
    if (missing_ok) {
      systable_endscan(scandesc);
      table_close(relation, AccessShareLock);
      return null;
    }
    throw elog(21, $c, 2234, 'pg_get_constraintdef_worker')("could not find tuple for constraint %u", constraintId);
  }
  conForm = FormData_pg_constraint.of(GETSTRUCT(tup));
  const buf = new StringInfoData();
  initStringInfo(buf);
  if (fullCommand) {
    if (conForm.conrelid !== 0) {
      // Currently, callers want ALTER TABLE (without ONLY) for CHECK
      // constraints, and other types of constraints don't inherit
      // anyway so it doesn't matter whether we say ONLY or not. Someday
      // we might need to let callers specify whether to put ONLY in the
      // command.
      appendStringInfo(buf, "ALTER TABLE %s ADD CONSTRAINT %s ", generate_qualified_relation_name(conForm.conrelid), quote_identifier(conForm.conname.data));
    } else {
      // Must be a domain constraint
      appendStringInfo(buf, "ALTER DOMAIN %s ADD CONSTRAINT %s ", generate_qualified_type_name(conForm.contypid), quote_identifier(conForm.conname.data));
    }
  }
  switch (conForm.contype) {
    case CONSTRAINT_FOREIGN:
      {
        let val: Datum = 0;
        const isnull = [false];
        let string: Ptr = null;
        // Start off the constraint definition
        appendStringInfoString(buf, $("FOREIGN KEY ("));
        // Fetch and build referencing-column list
        val = SysCacheGetAttrNotNull(CONSTROID, tup, Anum_pg_constraint_conkey);
        // If it is a temporal foreign key then it uses PERIOD.
        decompile_column_index_array(val, conForm.conrelid, conForm.conperiod, buf);
        // add foreign relation name
        appendStringInfo(buf, ") REFERENCES %s(", generate_relation_name(conForm.confrelid, null));
        // Fetch and build referenced-column list
        val = SysCacheGetAttrNotNull(CONSTROID, tup, Anum_pg_constraint_confkey);
        decompile_column_index_array(val, conForm.confrelid, conForm.conperiod, buf);
        appendStringInfoChar(buf, 41 /* ')' */);
        // Add match type
        switch (conForm.confmatchtype) {
          case FKCONSTR_MATCH_FULL:
            string = $(" MATCH FULL");
            break;
          case FKCONSTR_MATCH_PARTIAL:
            string = $(" MATCH PARTIAL");
            break;
          case FKCONSTR_MATCH_SIMPLE:
            string = $("");
            break;
          default:
            throw elog(21, $c, 2310, 'pg_get_constraintdef_worker')("unrecognized confmatchtype: %d", conForm.confmatchtype);
            string = $(""); // keep compiler quiet
            break;
        }
        appendStringInfoString(buf, string);
        // Add ON UPDATE and ON DELETE clauses, if needed
        switch (conForm.confupdtype) {
          case FKCONSTR_ACTION_NOACTION:
            string = null; // suppress default
            break;
          case FKCONSTR_ACTION_RESTRICT:
            string = $("RESTRICT");
            break;
          case FKCONSTR_ACTION_CASCADE:
            string = $("CASCADE");
            break;
          case FKCONSTR_ACTION_SETNULL:
            string = $("SET NULL");
            break;
          case FKCONSTR_ACTION_SETDEFAULT:
            string = $("SET DEFAULT");
            break;
          default:
            throw elog(21, $c, 2336, 'pg_get_constraintdef_worker')("unrecognized confupdtype: %d", conForm.confupdtype);
            string = null; // keep compiler quiet
            break;
        }
        if (string) {
          appendStringInfo(buf, " ON UPDATE %s", string);
        }
        switch (conForm.confdeltype) {
          case FKCONSTR_ACTION_NOACTION:
            string = null; // suppress default
            break;
          case FKCONSTR_ACTION_RESTRICT:
            string = $("RESTRICT");
            break;
          case FKCONSTR_ACTION_CASCADE:
            string = $("CASCADE");
            break;
          case FKCONSTR_ACTION_SETNULL:
            string = $("SET NULL");
            break;
          case FKCONSTR_ACTION_SETDEFAULT:
            string = $("SET DEFAULT");
            break;
          default:
            throw elog(21, $c, 2362, 'pg_get_constraintdef_worker')("unrecognized confdeltype: %d", conForm.confdeltype);
            string = null; // keep compiler quiet
            break;
        }
        if (string) {
          appendStringInfo(buf, " ON DELETE %s", string);
        }
        // Add columns specified to SET NULL or SET DEFAULT if
        // provided.
        val = SysCacheGetAttr(CONSTROID, tup, Anum_pg_constraint_confdelsetcols, isnull);
        if (!isnull[0]) {
          appendStringInfoString(buf, $(" ("));
          decompile_column_index_array(val, conForm.conrelid, false, buf);
          appendStringInfoChar(buf, 41 /* ')' */);
        }
        break;
      }
    case CONSTRAINT_PRIMARY:
    case CONSTRAINT_UNIQUE:
      {
        let val: Datum = 0;
        let indexId: Oid = 0;
        let keyatts: number = 0;
        let indtup: HeapTupleData = null;
        // Start off the constraint definition
        if (conForm.contype === CONSTRAINT_PRIMARY) {
          appendStringInfoString(buf, $("PRIMARY KEY "));
        } else {
          appendStringInfoString(buf, $("UNIQUE "));
        }
        indexId = conForm.conindid;
        indtup = SearchSysCache1(INDEXRELID, ObjectIdGetDatum(indexId));
        if (indtup === null) {
          throw elog(21, $c, 2403, 'pg_get_constraintdef_worker')("cache lookup failed for index %u", indexId);
        }
        if (conForm.contype === CONSTRAINT_UNIQUE && FormData_pg_index.of(GETSTRUCT(indtup)).indnullsnotdistinct) {
          appendStringInfoString(buf, $("NULLS NOT DISTINCT "));
        }
        appendStringInfoChar(buf, 40 /* '(' */);
        // Fetch and build target column list
        val = SysCacheGetAttrNotNull(CONSTROID, tup, Anum_pg_constraint_conkey);
        keyatts = decompile_column_index_array(val, conForm.conrelid, false, buf);
        if (conForm.conperiod) {
          appendStringInfoString(buf, $(" WITHOUT OVERLAPS"));
        }
        appendStringInfoChar(buf, 41 /* ')' */);
        // Build including column list (from pg_index.indkeys)
        val = SysCacheGetAttrNotNull(INDEXRELID, indtup, Anum_pg_index_indnatts);
        if (DatumGetInt32(val) > keyatts) {
          let cols: Datum = 0;
          const keys = [null] as Arr<Arr<Datum>>;
          const nKeys = [0];
          let j: number = 0;
          appendStringInfoString(buf, $(" INCLUDE ("));
          cols = SysCacheGetAttrNotNull(INDEXRELID, indtup, Anum_pg_index_indkey);
          deconstruct_array_builtin(ArrayType.of(pg_detoast_datum(DatumGetPointer(cols))), INT2OID, keys, null, nKeys);
          for (j = keyatts; j < nKeys[0]; j++) {
            let colName: Ptr = null;
            colName = get_attname(conForm.conrelid, DatumGetInt16(keys[0][j]), false);
            if (j > keyatts) {
              appendStringInfoString(buf, $(", "));
            }
            appendStringInfoString(buf, quote_identifier(colName));
          }
          appendStringInfoChar(buf, 41 /* ')' */);
        }
        ReleaseSysCache(indtup);
        // XXX why do we only print these bits if fullCommand?
        if (fullCommand && indexId !== 0) {
          const options: Ptr = flatten_reloptions(indexId);
          let tblspc: Oid = 0;
          if (options) {
            appendStringInfo(buf, " WITH (%s)", options);
            pfree(options);
          }
          // Print the tablespace, unless it's the database default.
          // This is to help ALTER TABLE usage of this facility,
          // which needs this behavior to recreate exact catalog
          // state.
          tblspc = get_rel_tablespace(indexId);
          if (tblspc !== 0) {
            appendStringInfo(buf, " USING INDEX TABLESPACE %s", quote_identifier(get_tablespace_name(tblspc)));
          }
        }
        break;
      }
    case CONSTRAINT_CHECK:
      {
        let val: Datum = 0;
        let conbin: Ptr = null;
        let consrc: Ptr = null;
        let expr: Node = null;
        let context: List = null;
        // Fetch constraint expression in parsetree form
        val = SysCacheGetAttrNotNull(CONSTROID, tup, Anum_pg_constraint_conbin);
        conbin = text_to_cstring(DatumGetPointer(val));
        expr = stringToNode(conbin);
        // Set up deparsing context for Var nodes in constraint
        if (conForm.conrelid !== InvalidOid) {
          // relation constraint
          context = deparse_context_for(get_relation_name(conForm.conrelid), conForm.conrelid);
        } else {
          // domain constraint --- can't have Vars
          context = null;
        }
        consrc = deparse_expression_pretty(expr, context, false, false, prettyFlags, 0);
        // Now emit the constraint definition, adding NO INHERIT if
        // necessary.
        //
        // There are cases where the constraint expression will be
        // fully parenthesized and we don't need the outer parens ...
        // but there are other cases where we do need 'em.  Be
        // conservative for now.
        //
        // Note that simply checking for leading '(' and trailing ')'
        // would NOT be good enough, consider "(x > 0) AND (y > 0)".
        appendStringInfo(buf, "CHECK (%s)%s", consrc, conForm.connoinherit ? $(" NO INHERIT") : $(""));
        break;
      }
    case CONSTRAINT_NOTNULL:
      {
        if (conForm.conrelid) {
          let attnum: AttrNumber = 0;
          attnum = extractNotNullColumn(tup);
          appendStringInfo(buf, "NOT NULL %s", quote_identifier(get_attname(conForm.conrelid, attnum, false)));
          if (FormData_pg_constraint.of(GETSTRUCT(tup)).connoinherit) {
            appendStringInfoString(buf, $(" NO INHERIT"));
          }
        } else if (conForm.contypid) {
          // conkey is null for domain not-null constraints
          appendStringInfoString(buf, $("NOT NULL"));
        }
        break;
      }
    case CONSTRAINT_TRIGGER:
      // There isn't an ALTER TABLE syntax for creating a user-defined
      // constraint trigger, but it seems better to print something than
      // throw an error; if we throw error then this function couldn't
      // safely be applied to all rows of pg_constraint.
      appendStringInfoString(buf, $("TRIGGER"));
      break;
    case CONSTRAINT_EXCLUSION:
      {
        const indexOid: Oid = conForm.conindid;
        let val: Datum = 0;
        const elems = [null] as Arr<Arr<Datum>>;
        const nElems = [0];
        let i: number = 0;
        let operators: Arr<Oid> = null;
        // Extract operator OIDs from the pg_constraint tuple
        val = SysCacheGetAttrNotNull(CONSTROID, tup, Anum_pg_constraint_conexclop);
        deconstruct_array_builtin(ArrayType.of(pg_detoast_datum(DatumGetPointer(val))), OIDOID, elems, null, nElems);
        operators = numbers(Uint32Array, nElems[0]);
        for (i = 0; i < nElems[0]; i++) {
          operators[i] = DatumGetObjectId(elems[0][i]);
        }
        // pg_get_indexdef_worker does the rest
        // suppress tablespace because pg_dump wants it that way
        appendStringInfoString(buf, pg_get_indexdef_worker(indexOid, 0, operators, false, false, false, false, prettyFlags, false));
        break;
      }
    default:
      throw elog(21, $c, 2594, 'pg_get_constraintdef_worker')("invalid constraint type \"%c\"", conForm.contype);
      break;
  }
  if (conForm.condeferrable) {
    appendStringInfoString(buf, $(" DEFERRABLE"));
  }
  if (conForm.condeferred) {
    appendStringInfoString(buf, $(" INITIALLY DEFERRED"));
  }
  // Validated status is irrelevant when the constraint is NOT ENFORCED.
  if (!conForm.conenforced) {
    appendStringInfoString(buf, $(" NOT ENFORCED"));
  } else if (!conForm.convalidated) {
    appendStringInfoString(buf, $(" NOT VALID"));
  }
  // Cleanup
  systable_endscan(scandesc);
  table_close(relation, AccessShareLock);
  return buf.data;
}

/**
 * Convert an int16[] Datum into a comma-separated list of column names
 * for the indicated relation; append the list to buf.  Returns the number
 * of keys.
 */
export function decompile_column_index_array(column_index_array: Datum, relId: Oid, withPeriod: boolean, buf: StringInfoData): number {
  const keys = [null] as Arr<Arr<Datum>>;
  const nKeys = [0];
  let j: number = 0;
  // Extract data from array of int16
  deconstruct_array_builtin(ArrayType.of(pg_detoast_datum(DatumGetPointer(column_index_array))), INT2OID, keys, null, nKeys);
  for (j = 0; j < nKeys[0]; j++) {
    let colName: Ptr = null;
    colName = get_attname(relId, DatumGetInt16(keys[0][j]), false);
    if (j === 0) {
      appendStringInfoString(buf, quote_identifier(colName));
    } else {
      appendStringInfo(buf, ", %s%s", withPeriod && j === nKeys[0] - 1 ? $("PERIOD ") : $(""), quote_identifier(colName));
    }
  }
  return nKeys[0];
}

/**
 * pg_get_expr      - Decompile an expression tree
 *
 * Input: an expression tree in nodeToString form, and a relation OID
 *
 * Output: reverse-listed expression
 *
 * Currently, the expression can only refer to a single relation, namely
 * the one specified by the second parameter.  This is sufficient for
 * partial indexes, column default expressions, etc.  We also support
 * Var-free expressions, for which the OID can be InvalidOid.
 *
 * If the OID is nonzero but not actually valid, don't throw an error,
 * just return NULL.  This is a bit questionable, but it's what we've
 * done historically, and it can help avoid unwanted failures when
 * examining catalog entries for just-deleted relations.
 *
 * We expect this function to work, or throw a reasonably clean error,
 * for any node tree that can appear in a catalog pg_node_tree column.
 * Query trees, such as those appearing in pg_rewrite.ev_action, are
 * not supported.  Nor are expressions in more than one relation, which
 * can appear in places like pg_rewrite.ev_qual.
 */
export function pg_get_expr(fcinfo: FunctionCallInfoBaseData): Datum {
  const expr: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const relid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  let result: Ptr = null;
  let prettyFlags: number = 0;
  prettyFlags = PRETTYFLAG_INDENT;
  result = pg_get_expr_worker(expr, relid, prettyFlags);
  if (result) {
    return result ?? 0;
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

export function pg_get_expr_ext(fcinfo: FunctionCallInfoBaseData): Datum {
  const expr: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const relid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const pretty: boolean = DatumGetBool(fcinfo.args[2].value);
  let result: Ptr = null;
  let prettyFlags: number = 0;
  prettyFlags = pretty ? 7 : 0x2;
  result = pg_get_expr_worker(expr, relid, prettyFlags);
  if (result) {
    return result ?? 0;
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

export function pg_get_expr_worker(expr: Ptr, relid: Oid, prettyFlags: number): Ptr {
  let node: Node = null;
  let tst: Node = null;
  let relids: Bitmapset = null;
  let context: List = null;
  let exprstr: Ptr = null;
  let rel: RelationData = null;
  let str: Ptr = null;
  // Convert input pg_node_tree (really TEXT) object to C string
  exprstr = text_to_cstring(expr);
  // Convert expression to node tree
  node = stringToNode(exprstr);
  pfree(exprstr);
  // Throw error if the input is a querytree rather than an expression tree.
  // While we could support queries here, there seems no very good reason
  // to.  In most such catalog columns, we'll see a List of Query nodes, or
  // even nested Lists, so drill down to a non-List node before checking.
  tst = node;
  while (tst !== null && tst.type === T_List) {
    tst = list_nth_cell(tst as any as List, 0).ptr_value;
  }
  if (tst !== null && tst.type === T_Query) {
    throw ereport(21, $c, 2740, 'pg_get_expr_worker')(errcode(50856066), errmsg("input is a query, not an expression"));
  }
  // Throw error if the expression contains Vars we won't be able to
  // deparse.
  relids = pull_varnos(null, node);
  if (relid !== 0) {
    if (!bms_is_subset(relids, bms_make_singleton(1))) {
      throw ereport(21, $c, 2752, 'pg_get_expr_worker')(errcode(50856066), errmsg("expression contains variables of more than one relation"));
    }
  } else {
    if (relids !== null) {
      throw ereport(21, $c, 2759, 'pg_get_expr_worker')(errcode(50856066), errmsg("expression contains variables"));
    }
  }
  // Prepare deparse context if needed.  If we are deparsing with a relid,
  // we need to transiently open and lock the rel, to make sure it won't go
  // away underneath us.  (set_relation_column_names would lock it anyway,
  // so this isn't really introducing any new behavior.)
  if (relid !== 0) {
    rel = try_relation_open(relid, AccessShareLock);
    if (rel === null) {
      return null;
    }
    context = deparse_context_for(rel.rd_rel.relname.data, relid);
  } else {
    context = null;
  }
  // Deparse
  str = deparse_expression_pretty(node, context, false, false, prettyFlags, 0);
  if (rel !== null) {
    relation_close(rel, AccessShareLock);
  }
  return string_to_text(str);
}

/**
 * pg_get_userbyid    - Get a user name by roleid and
 *         fallback to 'unknown (OID=n)'
 */
export function pg_get_userbyid(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: NameData = null;
  let roletup: HeapTupleData = null;
  let role_rec: FormData_pg_authid = null;
  // Allocate space for the result
  result = NameData.palloc(NAMEDATALEN);
  memset(result.data, 0, NAMEDATALEN);
  // Get the pg_authid entry and print the result
  roletup = SearchSysCache1(AUTHOID, ObjectIdGetDatum(roleid));
  if (roletup !== null) {
    role_rec = FormData_pg_authid.of(GETSTRUCT(roletup));
    setPlain(result, role_rec.rolname, 64);
    ReleaseSysCache(roletup);
  } else {
    pg_sprintf(result.data, "unknown (OID=%u)", roleid);
  }
  return NameGetDatum(result);
}

/**
 * pg_get_serial_sequence
 *   Get the name of the sequence used by an identity or serial column,
 *   formatted suitably for passing to setval, nextval or currval.
 *   First parameter is not treated as double-quoted, second parameter
 *   is --- see documentation for reason.
 */
export function pg_get_serial_sequence(fcinfo: FunctionCallInfoBaseData): Datum {
  const tablename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const columnname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let tablerv: RangeVar = null;
  let tableOid: Oid = 0;
  let column: Ptr = null;
  let attnum: AttrNumber = 0;
  let sequenceId: Oid = InvalidOid;
  let depRel: RelationData = null;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  // Look up table name.  Can't lock it - we might not have privileges.
  tablerv = makeRangeVarFromNameList(textToQualifiedNameList(tablename));
  tableOid = RangeVarGetRelidExtended(tablerv, 0, 0, null, null);
  // Get the number of the column
  column = text_to_cstring(columnname);
  attnum = get_attnum(tableOid, column);
  if (attnum === InvalidAttrNumber) {
    throw ereport(21, $c, 2858, 'pg_get_serial_sequence')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", column, tablerv.relname));
  }
  // Search the dependency table for the dependent sequence
  depRel = table_open(DependRelationId, AccessShareLock);
  const key = allocArray(ScanKeyData, 3);
  ScanKeyInit(key[0], Anum_pg_depend_refclassid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(RelationRelationId));
  ScanKeyInit(key[1], Anum_pg_depend_refobjid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(tableOid));
  ScanKeyInit(key[2], Anum_pg_depend_refobjsubid, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(attnum));
  scan = systable_beginscan(depRel, DependReferenceIndexId, true, null, 3, firstOf(key));
  while ((tup = systable_getnext(scan)) !== null) {
    const deprec: FormData_pg_depend = FormData_pg_depend.of(GETSTRUCT(tup));
    // Look for an auto dependency (serial column) or internal dependency
    // (identity column) of a sequence on a column.  (We need the relkind
    // test because indexes can also have auto dependencies on columns.)
    if (deprec.classid === RelationRelationId && deprec.objsubid === 0 && (deprec.deptype === DEPENDENCY_AUTO || deprec.deptype === DEPENDENCY_INTERNAL) && get_rel_relkind(deprec.objid) === RELKIND_SEQUENCE) {
      sequenceId = deprec.objid;
      break;
    }
  }
  systable_endscan(scan);
  table_close(depRel, AccessShareLock);
  if (sequenceId !== 0) {
    let result: Ptr = null;
    result = generate_qualified_relation_name(sequenceId);
    return string_to_text(result) ?? 0;
  }
  fcinfo.isnull = true;
  return 0;
}

/**
 * pg_get_functiondef
 *   Returns the complete "CREATE OR REPLACE FUNCTION ..." statement for
 *   the specified function.
 *
 * Note: if you change the output format of this function, be careful not
 * to break psql's rules (in \ef and \sf) for identifying the start of the
 * function body.  To wit: the function body starts on a line that begins with
 * "AS ", "BEGIN ", or "RETURN ", and no preceding line will look like that.
 */
export function pg_get_functiondef(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const funcid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let proctup: HeapTupleData = null;
  let proc: FormData_pg_proc = null;
  let isfunction: boolean = false;
  let tmp: Datum = 0;
  const isnull = [false];
  let prosrc: Ptr = null;
  let name: Ptr = null;
  let nsp: Ptr = null;
  let procost: number = 0;
  let oldlen: number = 0;
  const buf = new StringInfoData();
  initStringInfo(buf);
  // Look up the function
  proctup = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (proctup === null) {
    fcinfo.isnull = true;
    return 0;
  }
  proc = FormData_pg_proc.of(GETSTRUCT(proctup));
  name = proc.proname.data;
  if (proc.prokind === PROKIND_AGGREGATE) {
    throw ereport(21, $c, 2956, 'pg_get_functiondef')(errcode(151027844), errmsg("\"%s\" is an aggregate function", name));
  }
  isfunction = proc.prokind !== PROKIND_PROCEDURE;
  // We always qualify the function name, to ensure the right function gets
  // replaced.
  nsp = get_namespace_name_or_temp(proc.pronamespace);
  appendStringInfo(buf, "CREATE OR REPLACE %s %s(", isfunction ? $("FUNCTION") : $("PROCEDURE"), quote_qualified_identifier(nsp, name));
  print_function_arguments(buf, proctup, false, true);
  appendStringInfoString(buf, $(")\n"));
  if (isfunction) {
    appendStringInfoString(buf, $(" RETURNS "));
    print_function_rettype(buf, proctup);
    appendStringInfoChar(buf, 10 /* \xa */);
  }
  print_function_trftypes(buf, proctup);
  appendStringInfo(buf, " LANGUAGE %s\n", quote_identifier(get_language_name(proc.prolang, false)));
  // Emit some miscellaneous options on one line
  oldlen = buf.len;
  if (proc.prokind === PROKIND_WINDOW) {
    appendStringInfoString(buf, $(" WINDOW"));
  }
  switch (proc.provolatile) {
    case PROVOLATILE_IMMUTABLE:
      appendStringInfoString(buf, $(" IMMUTABLE"));
      break;
    case PROVOLATILE_STABLE:
      appendStringInfoString(buf, $(" STABLE"));
      break;
    case PROVOLATILE_VOLATILE:
      break;
  }
  switch (proc.proparallel) {
    case PROPARALLEL_SAFE:
      appendStringInfoString(buf, $(" PARALLEL SAFE"));
      break;
    case PROPARALLEL_RESTRICTED:
      appendStringInfoString(buf, $(" PARALLEL RESTRICTED"));
      break;
    case PROPARALLEL_UNSAFE:
      break;
  }
  if (proc.proisstrict) {
    appendStringInfoString(buf, $(" STRICT"));
  }
  if (proc.prosecdef) {
    appendStringInfoString(buf, $(" SECURITY DEFINER"));
  }
  if (proc.proleakproof) {
    appendStringInfoString(buf, $(" LEAKPROOF"));
  }
  // This code for the default cost and rows should match functioncmds.c
  if (proc.prolang === INTERNALlanguageId || proc.prolang === ClanguageId) {
    procost = Math.fround(1);
  } else {
    procost = Math.fround(100);
  }
  if (proc.procost !== procost) {
    appendStringInfo(buf, " COST %g", proc.procost);
  }
  if (proc.prorows > Math.fround(0) && proc.prorows !== Math.fround(1000)) {
    appendStringInfo(buf, " ROWS %g", proc.prorows);
  }
  if (proc.prosupport) {
    const argtypes = new Uint32Array(1);
    // We should qualify the support function's name if it wouldn't be
    // resolved by lookup in the current search path.
    argtypes[0] = INTERNALOID;
    appendStringInfo(buf, " SUPPORT %s", generate_function_name(proc.prosupport, 1, null, argtypes, false, null, false));
  }
  if (oldlen !== buf.len) {
    appendStringInfoChar(buf, 10 /* \xa */);
  }
  // Emit any proconfig options, one per line
  tmp = SysCacheGetAttr(PROCOID, proctup, Anum_pg_proc_proconfig, isnull);
  if (!isnull[0]) {
    const a: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(tmp)));
    const i = [0];
    for (i[0] = 1; i[0] <= readI32(a.$add(ArrayType.$size)); i[0]++) {
      let d: Datum = 0;
      d = array_ref(a, 1, i, -1, -1, false, TYPALIGN_INT, isnull);
      // varlenarray
      // TEXT's typlen
      // TEXT's typbyval
      // TEXT's typalign
      if (!isnull[0]) {
        const configitem: Ptr = text_to_cstring(DatumGetPointer(d));
        let pos$: Mem = null, pos = 0;
        pos$ = memOf($tmp = strchr(configitem, 61 /* '=' */)), pos = offOf($tmp);
        if (pos$ === null) {
          continue;
        }
        pos$.i8[pos++] = 0 /* \x0 */;
        appendStringInfo(buf, " SET %s TO ", quote_identifier(configitem));
        // Variables that are marked GUC_LIST_QUOTE were already fully
        // quoted by flatten_set_variable_args() before they were put
        // into the proconfig array.  However, because the quoting
        // rules used there aren't exactly like SQL's, we have to
        // break the list value apart and then quote the elements as
        // string literals.  (The elements may be double-quoted as-is,
        // but we can't just feed them to the SQL parser; it would do
        // the wrong thing with elements that are zero-length or
        // longer than NAMEDATALEN.)  Also, we need a special case for
        // empty lists.
        //
        // Variables that are not so marked should just be emitted as
        // simple string literals.  If the variable is not known to
        // guc.c, we'll do that; this makes it unsafe to use
        // GUC_LIST_QUOTE for extension variables.
        if (GetConfigOptionFlags(configitem, true) & GUC_LIST_QUOTE) {
          const namelist = [null] as Arr<List>;
          let lc: ListCell = null;
          // Parse string into list of identifiers
          if (!SplitGUCList(ptrTo(pos$, pos), 44 /* ',' */, namelist)) {
            // this shouldn't fail really
            throw elog(21, $c, 3110, 'pg_get_functiondef')("invalid list syntax in proconfig item");
          }
          // Special case: represent an empty list as NULL
          if (namelist[0] === null) {
            appendStringInfoString(buf, $("NULL"));
          }
          for (let lc__state = { l: namelist[0], i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
            const curname: Ptr = lc.ptr_value;
            simple_quote_literal(buf, curname);
            if (lnext(namelist[0], lc)) {
              appendStringInfoString(buf, $(", "));
            }
          }
        } else {
          simple_quote_literal(buf, ptrTo(pos$, pos));
        }
        appendStringInfoChar(buf, 10 /* \xa */);
      }
    }
  }
  // And finally the function definition ...
  SysCacheGetAttr(PROCOID, proctup, Anum_pg_proc_prosqlbody, isnull);
  if (proc.prolang === SQLlanguageId && !isnull[0]) {
    print_function_sqlbody(buf, proctup);
  } else {
    appendStringInfoString(buf, $("AS "));
    tmp = SysCacheGetAttr(PROCOID, proctup, Anum_pg_proc_probin, isnull);
    if (!isnull[0]) {
      simple_quote_literal(buf, text_to_cstring(DatumGetPointer(tmp)));
      appendStringInfoString(buf, $(", ")); // assume prosrc isn't null
    }
    tmp = SysCacheGetAttrNotNull(PROCOID, proctup, Anum_pg_proc_prosrc);
    prosrc = text_to_cstring(DatumGetPointer(tmp));
    const dq = new StringInfoData();
    // We always use dollar quoting.  Figure out a suitable delimiter.
    //
    // Since the user is likely to be editing the function body string, we
    // shouldn't use a short delimiter that he might easily create a
    // conflict with.  Hence prefer "$function$"/"$procedure$", but extend
    // if needed.
    initStringInfo(dq);
    appendStringInfoChar(dq, 36 /* '$' */);
    appendStringInfoString(dq, isfunction ? $("function") : $("procedure"));
    while (strstr(prosrc, dq.data) !== null) {
      appendStringInfoChar(dq, 120 /* 'x' */);
    }
    appendStringInfoChar(dq, 36 /* '$' */);
    appendBinaryStringInfo(buf, dq.data, dq.len);
    appendStringInfoString(buf, prosrc);
    appendBinaryStringInfo(buf, dq.data, dq.len);
  }
  appendStringInfoChar(buf, 10 /* \xa */);
  ReleaseSysCache(proctup);
  return string_to_text(buf.data) ?? 0;
}

/**
 * pg_get_function_arguments
 *   Get a nicely-formatted list of arguments for a function.
 *   This is everything that would go between the parentheses in
 *   CREATE FUNCTION.
 */
export function pg_get_function_arguments(fcinfo: FunctionCallInfoBaseData): Datum {
  const funcid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let proctup: HeapTupleData = null;
  proctup = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (proctup === null) {
    fcinfo.isnull = true;
    return 0;
  }
  const buf = new StringInfoData();
  initStringInfo(buf);
  print_function_arguments(buf, proctup, false, true);
  ReleaseSysCache(proctup);
  return string_to_text(buf.data) ?? 0;
}

/**
 * pg_get_function_identity_arguments
 *   Get a formatted list of arguments for a function.
 *   This is everything that would go between the parentheses in
 *   ALTER FUNCTION, etc.  In particular, don't print defaults.
 */
export function pg_get_function_identity_arguments(fcinfo: FunctionCallInfoBaseData): Datum {
  const funcid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let proctup: HeapTupleData = null;
  proctup = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (proctup === null) {
    fcinfo.isnull = true;
    return 0;
  }
  const buf = new StringInfoData();
  initStringInfo(buf);
  print_function_arguments(buf, proctup, false, false);
  ReleaseSysCache(proctup);
  return string_to_text(buf.data) ?? 0;
}

/**
 * pg_get_function_result
 *   Get a nicely-formatted version of the result type of a function.
 *   This is what would appear after RETURNS in CREATE FUNCTION.
 */
export function pg_get_function_result(fcinfo: FunctionCallInfoBaseData): Datum {
  const funcid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let proctup: HeapTupleData = null;
  proctup = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (proctup === null) {
    fcinfo.isnull = true;
    return 0;
  }
  if (FormData_pg_proc.of(GETSTRUCT(proctup)).prokind === PROKIND_PROCEDURE) {
    ReleaseSysCache(proctup);
    fcinfo.isnull = true;
    return 0;
  }
  const buf = new StringInfoData();
  initStringInfo(buf);
  print_function_rettype(buf, proctup);
  ReleaseSysCache(proctup);
  return string_to_text(buf.data) ?? 0;
}

/**
 * Guts of pg_get_function_result: append the function's return type
 * to the specified buffer.
 */
export function print_function_rettype(buf: StringInfoData, proctup: HeapTupleData): void {
  const proc: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(proctup));
  let ntabargs: number = 0;
  const rbuf = new StringInfoData();
  initStringInfo(rbuf);
  if (proc.proretset) {
    // It might be a table function; try to print the arguments
    appendStringInfoString(rbuf, $("TABLE("));
    ntabargs = print_function_arguments(rbuf, proctup, true, false);
    if (ntabargs > 0) {
      appendStringInfoChar(rbuf, 41 /* ')' */);
    } else {
      resetStringInfo(rbuf);
    }
  }
  if (ntabargs === 0) {
    // Not a table function, so do the normal thing
    if (proc.proretset) {
      appendStringInfoString(rbuf, $("SETOF "));
    }
    appendStringInfoString(rbuf, format_type_be(proc.prorettype));
  }
  appendBinaryStringInfo(buf, rbuf.data, rbuf.len);
}

/**
 * Common code for pg_get_function_arguments and pg_get_function_result:
 * append the desired subset of arguments to buf.  We print only TABLE
 * arguments when print_table_args is true, and all the others when it's false.
 * We print argument defaults only if print_defaults is true.
 * Function return value is the number of arguments printed.
 */
export function print_function_arguments(buf: StringInfoData, proctup: HeapTupleData, print_table_args: boolean, print_defaults: boolean): number {
  const proc: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(proctup));
  let numargs: number = 0;
  const argtypes = [null] as Arr<Arr<Oid>>;
  const argnames = [null] as Arr<Arr<Ptr>>;
  const argmodes = [null] as Arr<Ptr>;
  let insertorderbyat: number = -1;
  let argsprinted: number = 0;
  let inputargno: number = 0;
  let nlackdefaults: number = 0;
  let argdefaults: List = null;
  let nextargdefault: ListCell = null;
  let i: number = 0;
  numargs = get_func_arg_info(proctup, argtypes, argnames, argmodes);
  nlackdefaults = numargs;
  if (print_defaults && proc.pronargdefaults > 0) {
    let proargdefaults: Datum = 0;
    const isnull = [false];
    proargdefaults = SysCacheGetAttr(PROCOID, proctup, Anum_pg_proc_proargdefaults, isnull);
    if (!isnull[0]) {
      let str: Ptr = null;
      str = text_to_cstring(DatumGetPointer(proargdefaults));
      argdefaults = stringToNode(str);
      pfree(str);
      nextargdefault = list_head(argdefaults);
      // nlackdefaults counts only *input* arguments lacking defaults
      nlackdefaults = proc.pronargs - list_length(argdefaults);
    }
  }
  // Check for special treatment of ordered-set aggregates
  if (proc.prokind === PROKIND_AGGREGATE) {
    let aggtup: HeapTupleData = null;
    let agg: FormData_pg_aggregate = null;
    aggtup = SearchSysCache1(AGGFNOID, ObjectIdGetDatum(proc.oid));
    if (aggtup === null) {
      throw elog(21, $c, 3353, 'print_function_arguments')("cache lookup failed for aggregate %u", proc.oid);
    }
    agg = FormData_pg_aggregate.of(GETSTRUCT(aggtup));
    if (agg.aggkind !== 110 /* 'n' */) {
      insertorderbyat = agg.aggnumdirectargs;
    }
    ReleaseSysCache(aggtup);
  }
  argsprinted = 0;
  inputargno = 0;
  for (i = 0; i < numargs; i++) {
    const argtype: Oid = argtypes[0][i];
    const argname: Ptr = argnames[0] ? argnames[0][i] : null;
    const argmode: number = toInt8(argmodes[0] ? argmodes[0].$i8(i) : PROARGMODE_IN);
    let modename: Ptr = null;
    let isinput: boolean = false;
    switch (argmode) {
      case PROARGMODE_IN:
        // For procedures, explicitly mark all argument modes, so as
        // to avoid ambiguity with the SQL syntax for DROP PROCEDURE.
        if (proc.prokind === PROKIND_PROCEDURE) {
          modename = $("IN ");
        } else {
          modename = $("");
        }
        isinput = true;
        break;
      case PROARGMODE_INOUT:
        modename = $("INOUT ");
        isinput = true;
        break;
      case PROARGMODE_OUT:
        modename = $("OUT ");
        isinput = false;
        break;
      case PROARGMODE_VARIADIC:
        modename = $("VARIADIC ");
        isinput = true;
        break;
      case PROARGMODE_TABLE:
        modename = $("");
        isinput = false;
        break;
      default:
        throw elog(21, $c, 3402, 'print_function_arguments')("invalid parameter mode '%c'", argmode);
        modename = null; // keep compiler quiet
        isinput = false;
        break;
    }
    if (isinput) {
      inputargno++; // this is a 1-based counter
    }
    if (print_table_args !== (argmode === PROARGMODE_TABLE)) {
      continue;
    }
    if (argsprinted === insertorderbyat) {
      if (argsprinted) {
        appendStringInfoChar(buf, 32 /* ' ' */);
      }
      appendStringInfoString(buf, $("ORDER BY "));
    } else if (argsprinted) {
      appendStringInfoString(buf, $(", "));
    }
    appendStringInfoString(buf, modename);
    if (argname !== null && argname.$m.i8[argname.$o] !== 0) {
      appendStringInfo(buf, "%s ", quote_identifier(argname));
    }
    appendStringInfoString(buf, format_type_be(argtype));
    if (print_defaults && isinput && inputargno > nlackdefaults) {
      let expr: Node = null;
      expr = nextargdefault.ptr_value;
      nextargdefault = lnext(argdefaults, nextargdefault);
      appendStringInfo(buf, " DEFAULT %s", deparse_expression(expr, null, false, false));
    }
    argsprinted++;
    // nasty hack: print the last arg twice for variadic ordered-set agg
    if (argsprinted === insertorderbyat && i === numargs - 1) {
      i--;
      // aggs shouldn't have defaults anyway, but just to be sure ...
      print_defaults = false;
    }
  }
  return argsprinted;
}

export function is_input_argument(nth: number, argmodes: Ptr): boolean {
  return argmodes === null || argmodes.$m.i8[argmodes.$o + nth] === PROARGMODE_IN || argmodes.$m.i8[argmodes.$o + nth] === PROARGMODE_INOUT || argmodes.$m.i8[argmodes.$o + nth] === PROARGMODE_VARIADIC;
}

/** Append used transformed types to specified buffer */
export function print_function_trftypes(buf: StringInfoData, proctup: HeapTupleData): void {
  const trftypes = [null] as Arr<Arr<Oid>>;
  let ntypes: number = 0;
  ntypes = get_func_trftypes(proctup, trftypes);
  if (ntypes > 0) {
    let i: number = 0;
    appendStringInfoString(buf, $(" TRANSFORM "));
    for (i = 0; i < ntypes; i++) {
      if (i !== 0) {
        appendStringInfoString(buf, $(", "));
      }
      appendStringInfo(buf, "FOR TYPE %s", format_type_be(trftypes[0][i]));
    }
    appendStringInfoChar(buf, 10 /* \xa */);
  }
}

/**
 * Get textual representation of a function argument's default value.  The
 * second argument of this function is the argument number among all arguments
 * (i.e. proallargtypes, *not* proargtypes), starting with 1, because that's
 * how information_schema.sql uses it.
 */
export function pg_get_function_arg_default(fcinfo: FunctionCallInfoBaseData): Datum {
  const funcid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const nth_arg: number = DatumGetInt32(fcinfo.args[1].value);
  let proctup: HeapTupleData = null;
  let proc: FormData_pg_proc = null;
  let numargs: number = 0;
  const argtypes = [null] as Arr<Arr<Oid>>;
  const argnames = [null] as Arr<Arr<Ptr>>;
  const argmodes = [null] as Arr<Ptr>;
  let i: number = 0;
  let argdefaults: List = null;
  let node: Node = null;
  let str: Ptr = null;
  let nth_inputarg: number = 0;
  let proargdefaults: Datum = 0;
  const isnull = [false];
  let nth_default: number = 0;
  proctup = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (proctup === null) {
    fcinfo.isnull = true;
    return 0;
  }
  numargs = get_func_arg_info(proctup, argtypes, argnames, argmodes);
  if (nth_arg < 1 || nth_arg > numargs || !is_input_argument(nth_arg - 1, argmodes[0])) {
    ReleaseSysCache(proctup);
    fcinfo.isnull = true;
    return 0;
  }
  nth_inputarg = 0;
  for (i = 0; i < nth_arg; i++) {
    if (is_input_argument(i, argmodes[0])) {
      nth_inputarg++;
    }
  }
  proargdefaults = SysCacheGetAttr(PROCOID, proctup, Anum_pg_proc_proargdefaults, isnull);
  if (isnull[0]) {
    ReleaseSysCache(proctup);
    fcinfo.isnull = true;
    return 0;
  }
  str = text_to_cstring(DatumGetPointer(proargdefaults));
  argdefaults = stringToNode(str);
  pfree(str);
  proc = FormData_pg_proc.of(GETSTRUCT(proctup));
  // Calculate index into proargdefaults: proargdefaults corresponds to the
  // last N input arguments, where N = pronargdefaults.
  nth_default = nth_inputarg - 1 - (proc.pronargs - proc.pronargdefaults);
  if (nth_default < 0 || nth_default >= list_length(argdefaults)) {
    ReleaseSysCache(proctup);
    fcinfo.isnull = true;
    return 0;
  }
  node = list_nth(argdefaults, nth_default);
  str = deparse_expression(node, null, false, false);
  ReleaseSysCache(proctup);
  return string_to_text(str) ?? 0;
}

export function print_function_sqlbody(buf: StringInfoData, proctup: HeapTupleData): void {
  let proargnames: Datum = 0;
  let proargmodes: Datum = 0;
  const isNull = [false];
  let tmp: Datum = 0;
  let n: Node = null;
  const dpns = new deparse_namespace();
  dpns.funcname = pstrdup(FormData_pg_proc.of(GETSTRUCT(proctup)).proname.data);
  proargnames = SysCacheGetAttr(PROCOID, proctup, Anum_pg_proc_proargnames, isNull);
  if (isNull[0]) {
    proargnames = 0; // just to be sure
  }
  proargmodes = SysCacheGetAttr(PROCOID, proctup, Anum_pg_proc_proargmodes, isNull);
  if (isNull[0]) {
    proargmodes = 0; // just to be sure
  }
  dpns.numargs = get_func_input_arg_names(proargnames, proargmodes, dpns.argnames$);
  tmp = SysCacheGetAttrNotNull(PROCOID, proctup, Anum_pg_proc_prosqlbody);
  n = stringToNode(text_to_cstring(DatumGetPointer(tmp)));
  if (n.type === T_List) {
    let stmts: List = null;
    let lc: ListCell = null;
    stmts = list_nth_cell(n as any as List, 0).ptr_value;
    appendStringInfoString(buf, $("BEGIN ATOMIC\n"));
    for (let lc__state = { l: stmts, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const query: Query = lc.ptr_value;
      // It seems advisable to get at least AccessShareLock on rels
      AcquireRewriteLocks(query, false, false);
      get_query_def(query, buf, list_make1_impl(T_List, list_make_ptr_cell(dpns)), null, false, PRETTYFLAG_INDENT, WRAP_COLUMN_DEFAULT, 1);
      appendStringInfoChar(buf, 59 /* ';' */);
      appendStringInfoChar(buf, 10 /* \xa */);
    }
    appendStringInfoString(buf, $("END"));
  } else {
    const query: Query = n as any as Query;
    // It seems advisable to get at least AccessShareLock on rels
    AcquireRewriteLocks(query, false, false);
    get_query_def(query, buf, list_make1_impl(T_List, list_make_ptr_cell(dpns)), null, false, 0, WRAP_COLUMN_DEFAULT, 0);
  }
}

export function pg_get_function_sqlbody(fcinfo: FunctionCallInfoBaseData): Datum {
  const funcid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let proctup: HeapTupleData = null;
  const isnull = [false];
  const buf = new StringInfoData();
  initStringInfo(buf);
  // Look up the function
  proctup = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (proctup === null) {
    fcinfo.isnull = true;
    return 0;
  }
  SysCacheGetAttr(PROCOID, proctup, Anum_pg_proc_prosqlbody, isnull);
  if (isnull[0]) {
    ReleaseSysCache(proctup);
    fcinfo.isnull = true;
    return 0;
  }
  print_function_sqlbody(buf, proctup);
  ReleaseSysCache(proctup);
  return cstring_to_text_with_len(buf.data, buf.len) ?? 0;
}

/**
 * deparse_expression      - General utility for deparsing expressions
 *
 * calls deparse_expression_pretty with all prettyPrinting disabled
 */
export function deparse_expression(expr: Node, dpcontext: List, forceprefix: boolean, showimplicit: boolean): Ptr {
  return deparse_expression_pretty(expr, dpcontext, forceprefix, showimplicit, 0, 0);
}

/**
 * deparse_expression_pretty  - General utility for deparsing expressions
 *
 * expr is the node tree to be deparsed.  It must be a transformed expression
 * tree (ie, not the raw output of gram.y).
 *
 * dpcontext is a list of deparse_namespace nodes representing the context
 * for interpreting Vars in the node tree.  It can be NIL if no Vars are
 * expected.
 *
 * forceprefix is true to force all Vars to be prefixed with their table names.
 *
 * showimplicit is true to force all implicit casts to be shown explicitly.
 *
 * Tries to pretty up the output according to prettyFlags and startIndent.
 *
 * The result is a palloc'd string.
 */
export function deparse_expression_pretty(expr: Node, dpcontext: List, forceprefix: boolean, showimplicit: boolean, prettyFlags: number, startIndent: number): Ptr {
  const buf = new StringInfoData();
  initStringInfo(buf);
  const context = new deparse_context();
  context.buf = buf;
  context.namespaces = dpcontext;
  context.resultDesc = null;
  context.targetList = null;
  context.windowClause = null;
  context.varprefix = forceprefix;
  context.prettyFlags = prettyFlags;
  context.wrapColumn = WRAP_COLUMN_DEFAULT;
  context.indentLevel = startIndent;
  context.colNamesVisible = true;
  context.inGroupBy = false;
  context.varInOrderBy = false;
  context.appendparents = null;
  get_rule_expr(expr, context, showimplicit);
  return buf.data;
}

/**
 * deparse_context_for      - Build deparse context for a single relation
 *
 * Given the reference name (alias) and OID of a relation, build deparsing
 * context for an expression referencing only that relation (as varno 1,
 * varlevelsup 0).  This is sufficient for many uses of deparse_expression.
 */
export function deparse_context_for(aliasname: Ptr, relid: Oid): List {
  let dpns: deparse_namespace = null;
  let rte: RangeTblEntry = null;
  dpns = new deparse_namespace();
  // Build a minimal RTE for the rel
  rte = makeNode(RangeTblEntry, T_RangeTblEntry);
  rte.rtekind = RTE_RELATION;
  rte.relid = relid;
  rte.relkind = RELKIND_RELATION; // no need for exactness here
  rte.rellockmode = AccessShareLock;
  rte.alias = makeAlias(aliasname, null);
  rte.eref = rte.alias;
  rte.lateral = false;
  rte.inh = false;
  rte.inFromCl = true;
  // Build one-element rtable
  dpns.rtable = list_make1_impl(T_List, list_make_ptr_cell(rte));
  dpns.subplans = null;
  dpns.ctes = null;
  dpns.appendrels = null;
  set_rtable_names(dpns, null, null);
  set_simple_column_names(dpns);
  // Return a one-deep namespace stack
  return list_make1_impl(T_List, list_make_ptr_cell(dpns));
}

/**
 * deparse_context_for_plan_tree - Build deparse context for a Plan tree
 *
 * When deparsing an expression in a Plan tree, we use the plan's rangetable
 * to resolve names of simple Vars.  The initialization of column names for
 * this is rather expensive if the rangetable is large, and it'll be the same
 * for every expression in the Plan tree; so we do it just once and re-use
 * the result of this function for each expression.  (Note that the result
 * is not usable until set_deparse_context_plan() is applied to it.)
 *
 * In addition to the PlannedStmt, pass the per-RTE alias names
 * assigned by a previous call to select_rtable_names_for_explain.
 */
export function deparse_context_for_plan_tree(pstmt: PlannedStmt, rtable_names: List): List {
  let dpns: deparse_namespace = null;
  dpns = new deparse_namespace();
  // Initialize fields that stay the same across the whole plan tree
  dpns.rtable = pstmt.rtable;
  dpns.rtable_names = rtable_names;
  dpns.subplans = pstmt.subplans;
  dpns.ctes = null;
  if (pstmt.appendRelations) {
    // Set up the array, indexed by child relid
    const ntables: number = list_length(dpns.rtable);
    let lc: ListCell = null;
    dpns.appendrels = newArray(ntables + 1, null);
    for (let lc__state = { l: pstmt.appendRelations, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const appinfo: AppendRelInfo = lc.ptr_value;
      const crelid: Index = appinfo.child_relid;
      dpns.appendrels[crelid] = appinfo;
    }
  } else {
    dpns.appendrels = null; // don't need it
  }
  // Set up column name aliases, ignoring any join RTEs; they don't matter
  // because plan trees don't contain any join alias Vars.
  set_simple_column_names(dpns);
  // Return a one-deep namespace stack
  return list_make1_impl(T_List, list_make_ptr_cell(dpns));
}

/**
 * set_deparse_context_plan - Specify Plan node containing expression
 *
 * When deparsing an expression in a Plan tree, we might have to resolve
 * OUTER_VAR, INNER_VAR, or INDEX_VAR references.  To do this, the caller must
 * provide the parent Plan node.  Then OUTER_VAR and INNER_VAR references
 * can be resolved by drilling down into the left and right child plans.
 * Similarly, INDEX_VAR references can be resolved by reference to the
 * indextlist given in a parent IndexOnlyScan node, or to the scan tlist in
 * ForeignScan and CustomScan nodes.  (Note that we don't currently support
 * deparsing of indexquals in regular IndexScan or BitmapIndexScan nodes;
 * for those, we can only deparse the indexqualorig fields, which won't
 * contain INDEX_VAR Vars.)
 *
 * The ancestors list is a list of the Plan's parent Plan and SubPlan nodes,
 * the most-closely-nested first.  This is needed to resolve PARAM_EXEC
 * Params.  Note we assume that all the Plan nodes share the same rtable.
 *
 * For a ModifyTable plan, we might also need to resolve references to OLD/NEW
 * variables in the RETURNING list, so we copy the alias names of the OLD and
 * NEW rows from the ModifyTable plan node.
 *
 * Once this function has been called, deparse_expression() can be called on
 * subsidiary expression(s) of the specified Plan node.  To deparse
 * expressions of a different Plan node in the same Plan tree, re-call this
 * function to identify the new parent Plan node.
 *
 * The result is the same List passed in; this is a notational convenience.
 */
export function set_deparse_context_plan(dpcontext: List, plan: Plan, ancestors: List): List {
  let dpns: deparse_namespace = null;
  // Should always have one-entry namespace list for Plan deparsing
  dpns = list_nth_cell(dpcontext, 0).ptr_value;
  // Set our attention on the specific plan node passed in
  dpns.ancestors = ancestors;
  set_deparse_plan(dpns, plan);
  return dpcontext;
}

/**
 * select_rtable_names_for_explain  - Select RTE aliases for EXPLAIN
 *
 * Determine the relation aliases we'll use during an EXPLAIN operation.
 * This is just a frontend to set_rtable_names.  We have to expose the aliases
 * to EXPLAIN because EXPLAIN needs to know the right alias names to print.
 */
export function select_rtable_names_for_explain(rtable: List, rels_used: Bitmapset): List {
  const dpns = new deparse_namespace();
  dpns.rtable = rtable;
  dpns.subplans = null;
  dpns.ctes = null;
  dpns.appendrels = null;
  set_rtable_names(dpns, null, rels_used);
  // We needn't bother computing column aliases yet
  return dpns.rtable_names;
}

/**
 * set_rtable_names: select RTE aliases to be used in printing a query
 *
 * We fill in dpns->rtable_names with a list of names that is one-for-one with
 * the already-filled dpns->rtable list.  Each RTE name is unique among those
 * in the new namespace plus any ancestor namespaces listed in
 * parent_namespaces.
 *
 * If rels_used isn't NULL, only RTE indexes listed in it are given aliases.
 *
 * Note that this function is only concerned with relation names, not column
 * names.
 */
export function set_rtable_names(dpns: deparse_namespace, parent_namespaces: List, rels_used: Bitmapset): void {
  let names_hash: HTAB = null;
  let hentry: NameHashEntry = null;
  const found = [false];
  let rtindex: number = 0;
  let lc: ListCell = null;
  dpns.rtable_names = null;
  // nothing more to do if empty rtable
  if (dpns.rtable === null) {
    return;
  }
  const hash_ctl = new HASHCTL();
  // We use a hash table to hold known names, so that this process is O(N)
  // not O(N^2) for N names.
  hash_ctl.keysize = NAMEDATALEN;
  hash_ctl.entrysize = NameHashEntry.$size, hash_ctl.$entry = NameHashEntry;
  hash_ctl.hcxt = CurrentMemoryContext;
  names_hash = hash_create($("set_rtable_names names"), BigInt(list_length(dpns.rtable)), hash_ctl, HASH_ELEM | HASH_STRINGS | HASH_CONTEXT);
  // Preload the hash table with names appearing in parent_namespaces
  for (let lc__state = { l: parent_namespaces, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const olddpns: deparse_namespace = lc.ptr_value;
    let lc2: ListCell = null;
    for (let lc2__state = { l: olddpns.rtable_names, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const oldname: Ptr = lc2.ptr_value;
      if (oldname === null) {
        continue;
      }
      hentry = hash_search(names_hash, oldname, HASH_ENTER, found);
      // we do not complain about duplicate names in parent namespaces
      hentry.counter = 0;
    }
  }
  // Now we can scan the rtable
  rtindex = 1;
  for (let lc__state = { l: dpns.rtable, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rte: RangeTblEntry = lc.ptr_value;
    let refname: Ptr = null;
    // Just in case this takes an unreasonable amount of time ...
    CHECK_FOR_INTERRUPTS();
    if (rels_used !== null && !bms_is_member(rtindex, rels_used)) {
      // Ignore unreferenced RTE
      refname = null;
    } else if (rte.alias) {
      // If RTE has a user-defined alias, prefer that
      refname = rte.alias.aliasname;
    } else if (rte.rtekind === RTE_RELATION) {
      // Use the current actual name of the relation
      refname = get_rel_name(rte.relid);
    } else if (rte.rtekind === RTE_JOIN) {
      // Unnamed join has no refname
      refname = null;
    } else {
      // Otherwise use whatever the parser assigned
      refname = rte.eref.aliasname;
    }
    // If the selected name isn't unique, append digits to make it so, and
    // make a new hash entry for it once we've got a unique name.  For a
    // very long input name, we might have to truncate to stay within
    // NAMEDATALEN.
    if (refname) {
      hentry = hash_search(names_hash, refname, HASH_ENTER, found);
      if (found[0]) {
        // Name already in use, must choose a new one
        let refnamelen: number = strlen(refname) | 0;
        const modname: Ptr = palloc(refnamelen + 16);
        let hentry2: NameHashEntry = null;
        do {
          hentry.counter++;
          for (;;) {
            memcpy(modname, refname, refnamelen);
            pg_sprintf(modname.$add(refnamelen), "_%d", hentry.counter);
            if (strlen(modname) < NAMEDATALEN) {
              break;
            }
            // drop chars from refname to keep all the digits
            refnamelen = pg_mbcliplen(refname, refnamelen, refnamelen - 1);
          }
          hentry2 = hash_search(names_hash, modname, HASH_ENTER, found);
        } while (found[0]);
        hentry2.counter = 0; // init new hash entry
        refname = modname;
      } else {
        // Name not previously used, need only initialize hentry
        hentry.counter = 0;
      }
    }
    dpns.rtable_names = lappend(dpns.rtable_names, refname);
    rtindex++;
  }
  hash_destroy(names_hash);
}

/**
 * set_deparse_for_query: set up deparse_namespace for deparsing a Query tree
 *
 * For convenience, this is defined to initialize the deparse_namespace struct
 * from scratch.
 */
export function set_deparse_for_query(dpns: deparse_namespace, query: Query, parent_namespaces: List): void {
  let lc: ListCell = null;
  let lc2: ListCell = null;
  // Initialize *dpns and fill rtable/ctes links
  dpns.$zero();
  dpns.rtable = query.rtable;
  dpns.subplans = null;
  dpns.ctes = query.cteList;
  dpns.appendrels = null;
  dpns.ret_old_alias = query.returningOldAlias;
  dpns.ret_new_alias = query.returningNewAlias;
  // Assign a unique relation alias to each RTE
  set_rtable_names(dpns, parent_namespaces, null);
  // Initialize dpns->rtable_columns to contain zeroed structs
  dpns.rtable_columns = null;
  while (list_length(dpns.rtable_columns) < list_length(dpns.rtable)) {
    dpns.rtable_columns = lappend(dpns.rtable_columns, new deparse_columns());
  }
  // If it's a utility query, it won't have a jointree
  if (query.jointree) {
    // Detect whether global uniqueness of USING names is needed
    dpns.unique_using = has_dangerous_join_using(dpns, query.jointree as any as Node);
    // Select names for columns merged by USING, via a recursive pass over
    // the query jointree.
    set_using_names(dpns, query.jointree as any as Node, null);
  }
  // Now assign remaining column aliases for each RTE.  We do this in a
  // linear scan of the rtable, so as to process RTEs whether or not they
  // are in the jointree (we mustn't miss NEW.*, INSERT target relations,
  // etc).  JOIN RTEs must be processed after their children, but this is
  // okay because they appear later in the rtable list than their children
  // (cf Asserts in identify_join_columns()).
  for (let lc__state = { l1: dpns.rtable, l2: dpns.rtable_columns, i: 0 } as ForBothState; (lc = lc__state.l1 !== null && lc__state.i < lc__state.l1.length ? ListCell.at(lc__state.l1.elements, lc__state.i) : null, lc2 = lc__state.l2 !== null && lc__state.i < lc__state.l2.length ? ListCell.at(lc__state.l2.elements, lc__state.i) : null, lc !== null && lc2 !== null); lc__state.i++) {
    const rte: RangeTblEntry = lc.ptr_value;
    const colinfo: deparse_columns = lc2.ptr_value;
    if (rte.rtekind === RTE_JOIN) {
      set_join_column_names(dpns, rte, colinfo);
    } else {
      set_relation_column_names(dpns, rte, colinfo);
    }
  }
}

/**
 * set_simple_column_names: fill in column aliases for non-query situations
 *
 * This handles EXPLAIN and cases where we only have relation RTEs.  Without
 * a join tree, we can't do anything smart about join RTEs, but we don't
 * need to, because EXPLAIN should never see join alias Vars anyway.
 * If we find a join RTE we'll just skip it, leaving its deparse_columns
 * struct all-zero.  If somehow we try to deparse a join alias Var, we'll
 * error out cleanly because the struct's num_cols will be zero.
 */
export function set_simple_column_names(dpns: deparse_namespace): void {
  let lc: ListCell = null;
  let lc2: ListCell = null;
  // Initialize dpns->rtable_columns to contain zeroed structs
  dpns.rtable_columns = null;
  while (list_length(dpns.rtable_columns) < list_length(dpns.rtable)) {
    dpns.rtable_columns = lappend(dpns.rtable_columns, new deparse_columns());
  }
  // Assign unique column aliases within each non-join RTE
  for (let lc__state = { l1: dpns.rtable, l2: dpns.rtable_columns, i: 0 } as ForBothState; (lc = lc__state.l1 !== null && lc__state.i < lc__state.l1.length ? ListCell.at(lc__state.l1.elements, lc__state.i) : null, lc2 = lc__state.l2 !== null && lc__state.i < lc__state.l2.length ? ListCell.at(lc__state.l2.elements, lc__state.i) : null, lc !== null && lc2 !== null); lc__state.i++) {
    const rte: RangeTblEntry = lc.ptr_value;
    const colinfo: deparse_columns = lc2.ptr_value;
    if (rte.rtekind !== RTE_JOIN) {
      set_relation_column_names(dpns, rte, colinfo);
    }
  }
}

/**
 * has_dangerous_join_using: search jointree for unnamed JOIN USING
 *
 * Merged columns of a JOIN USING may act differently from either of the input
 * columns, either because they are merged with COALESCE (in a FULL JOIN) or
 * because an implicit coercion of the underlying input column is required.
 * In such a case the column must be referenced as a column of the JOIN not as
 * a column of either input.  And this is problematic if the join is unnamed
 * (alias-less): we cannot qualify the column's name with an RTE name, since
 * there is none.  (Forcibly assigning an alias to the join is not a solution,
 * since that will prevent legal references to tables below the join.)
 * To ensure that every column in the query is unambiguously referenceable,
 * we must assign such merged columns names that are globally unique across
 * the whole query, aliasing other columns out of the way as necessary.
 *
 * Because the ensuing re-aliasing is fairly damaging to the readability of
 * the query, we don't do this unless we have to.  So, we must pre-scan
 * the join tree to see if we have to, before starting set_using_names().
 */
export function has_dangerous_join_using(dpns: deparse_namespace, jtnode: Node): boolean {
  if (jtnode.type === T_RangeTblRef) {
    // nothing to do here
  } else if (jtnode.type === T_FromExpr) {
    const f: FromExpr = jtnode as any as FromExpr;
    let lc: ListCell = null;
    for (let lc__state = { l: f.fromlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      if (has_dangerous_join_using(dpns, lc.ptr_value)) {
        return true;
      }
    }
  } else if (jtnode.type === T_JoinExpr) {
    const j: JoinExpr = jtnode as any as JoinExpr;
    // Is it an unnamed JOIN with USING?
    if (j.alias === null && j.usingClause !== null) {
      // Yes, so check each join alias var to see if any of them are not
      // simple references to underlying columns.  If so, we have a
      // dangerous situation and must pick unique aliases.
      const jrte: RangeTblEntry = list_nth(dpns.rtable, j.rtindex - 1);
      // We need only examine the merged columns
      for (let i: number = 0; i < jrte.joinmergedcols; i++) {
        const aliasvar: Node = list_nth(jrte.joinaliasvars, i);
        if (aliasvar.type !== T_Var) {
          return true;
        }
      }
    }
    // Nope, but inspect children
    if (has_dangerous_join_using(dpns, j.larg)) {
      return true;
    }
    if (has_dangerous_join_using(dpns, j.rarg)) {
      return true;
    }
  } else {
    throw elog(21, $c, 4197, 'has_dangerous_join_using')("unrecognized node type: %d", jtnode.type | 0);
  }
  return false;
}

/**
 * set_using_names: select column aliases to be used for merged USING columns
 *
 * We do this during a recursive descent of the query jointree.
 * dpns->unique_using must already be set to determine the global strategy.
 *
 * Column alias info is saved in the dpns->rtable_columns list, which is
 * assumed to be filled with pre-zeroed deparse_columns structs.
 *
 * parentUsing is a list of all USING aliases assigned in parent joins of
 * the current jointree node.  (The passed-in list must not be modified.)
 *
 * Note that we do not use per-deparse_columns hash tables in this function.
 * The number of names that need to be assigned should be small enough that
 * we don't need to trouble with that.
 */
export function set_using_names(dpns: deparse_namespace, jtnode: Node, parentUsing: List): void {
  if (jtnode.type === T_RangeTblRef) {
    // nothing to do now
  } else if (jtnode.type === T_FromExpr) {
    const f: FromExpr = jtnode as any as FromExpr;
    let lc: ListCell = null;
    for (let lc__state = { l: f.fromlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      set_using_names(dpns, lc.ptr_value, parentUsing);
    }
  } else if (jtnode.type === T_JoinExpr) {
    const j: JoinExpr = jtnode as any as JoinExpr;
    const rte: RangeTblEntry = list_nth(dpns.rtable, j.rtindex - 1);
    const colinfo: deparse_columns = list_nth(dpns.rtable_columns, j.rtindex - 1);
    let leftattnos: Arr<number> = null;
    let rightattnos: Arr<number> = null;
    let leftcolinfo: deparse_columns = null;
    let rightcolinfo: deparse_columns = null;
    let i: number = 0;
    let lc: ListCell = null;
    // Get info about the shape of the join
    identify_join_columns(j, rte, colinfo);
    leftattnos = colinfo.leftattnos;
    rightattnos = colinfo.rightattnos;
    // Look up the not-yet-filled-in child deparse_columns structs
    leftcolinfo = list_nth(dpns.rtable_columns, colinfo.leftrti - 1);
    rightcolinfo = list_nth(dpns.rtable_columns, colinfo.rightrti - 1);
    // If this join is unnamed, then we cannot substitute new aliases at
    // this level, so any name requirements pushed down to here must be
    // pushed down again to the children.
    if (rte.alias === null) {
      for (i = 0; i < colinfo.num_cols; i++) {
        const colname: Ptr = colinfo.colnames[i];
        if (colname === null) {
          continue;
        }
        // Push down to left column, unless it's a system column
        if (leftattnos[i] > 0) {
          expand_colnames_array_to(leftcolinfo, leftattnos[i]);
          leftcolinfo.colnames[leftattnos[i] - 1] = colname;
        }
        // Same on the righthand side
        if (rightattnos[i] > 0) {
          expand_colnames_array_to(rightcolinfo, rightattnos[i]);
          rightcolinfo.colnames[rightattnos[i] - 1] = colname;
        }
      }
    }
    // If there's a USING clause, select the USING column names and push
    // those names down to the children.  We have two strategies:
    //
    // If dpns->unique_using is true, we force all USING names to be
    // unique across the whole query level.  In principle we'd only need
    // the names of dangerous USING columns to be globally unique, but to
    // safely assign all USING names in a single pass, we have to enforce
    // the same uniqueness rule for all of them.  However, if a USING
    // column's name has been pushed down from the parent, we should use
    // it as-is rather than making a uniqueness adjustment.  This is
    // necessary when we're at an unnamed join, and it creates no risk of
    // ambiguity.  Also, if there's a user-written output alias for a
    // merged column, we prefer to use that rather than the input name;
    // this simplifies the logic and seems likely to lead to less aliasing
    // overall.
    //
    // If dpns->unique_using is false, we only need USING names to be
    // unique within their own join RTE.  We still need to honor
    // pushed-down names, though.
    //
    // Though significantly different in results, these two strategies are
    // implemented by the same code, with only the difference of whether
    // to put assigned names into dpns->using_names.
    if (j.usingClause) {
      // Copy the input parentUsing list so we don't modify it
      parentUsing = list_copy(parentUsing);
      // USING names must correspond to the first join output columns
      expand_colnames_array_to(colinfo, list_length(j.usingClause));
      i = 0;
      for (let lc__state = { l: j.usingClause, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        let colname: Ptr = lc.ptr_value.sval;
        // Assert it's a merged column
        // Adopt passed-down name if any, else select unique name
        if (colinfo.colnames[i] !== null) {
          colname = colinfo.colnames[i];
        } else {
          // Prefer user-written output alias if any
          if (rte.alias !== null && i < list_length(rte.alias.colnames)) {
            colname = list_nth(rte.alias.colnames, i).sval;
          }
          // Make it appropriately unique
          colname = make_colname_unique(colname, dpns, colinfo);
          if (dpns.unique_using) {
            dpns.using_names = lappend(dpns.using_names, colname);
          }
          // Save it as output column name, too
          colinfo.colnames[i] = colname;
        }
        // Remember selected names for use later
        colinfo.usingNames = lappend(colinfo.usingNames, colname);
        parentUsing = lappend(parentUsing, colname);
        // Push down to left column, unless it's a system column
        if (leftattnos[i] > 0) {
          expand_colnames_array_to(leftcolinfo, leftattnos[i]);
          leftcolinfo.colnames[leftattnos[i] - 1] = colname;
        }
        // Same on the righthand side
        if (rightattnos[i] > 0) {
          expand_colnames_array_to(rightcolinfo, rightattnos[i]);
          rightcolinfo.colnames[rightattnos[i] - 1] = colname;
        }
        i++;
      }
    }
    // Mark child deparse_columns structs with correct parentUsing info
    leftcolinfo.parentUsing = parentUsing;
    rightcolinfo.parentUsing = parentUsing;
    // Now recursively assign USING column names in children
    set_using_names(dpns, j.larg, parentUsing);
    set_using_names(dpns, j.rarg, parentUsing);
  } else {
    throw elog(21, $c, 4372, 'set_using_names')("unrecognized node type: %d", jtnode.type | 0);
  }
}

/**
 * set_relation_column_names: select column aliases for a non-join RTE
 *
 * Column alias info is saved in *colinfo, which is assumed to be pre-zeroed.
 * If any colnames entries are already filled in, those override local
 * choices.
 */
export function set_relation_column_names(dpns: deparse_namespace, rte: RangeTblEntry, colinfo: deparse_columns): void {
  let ncolumns: number = 0;
  let real_colnames: Arr<Ptr> = null;
  let changed_any: boolean = false;
  let noldcolumns: number = 0;
  let i: number = 0;
  let j: number = 0;
  // Construct an array of the current "real" column names of the RTE.
  // real_colnames[] will be indexed by physical column number, with NULL
  // entries for dropped columns.
  if (rte.rtekind === RTE_RELATION) {
    // Relation --- look to the system catalogs for up-to-date info
    let rel: RelationData = null;
    let tupdesc: TupleDescData = null;
    rel = relation_open(rte.relid, AccessShareLock);
    tupdesc = rel.rd_att;
    ncolumns = tupdesc.natts;
    real_colnames = newArray(ncolumns, null);
    for (i = 0; i < ncolumns; i++) {
      const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
      if (attr.attisdropped) {
        real_colnames[i] = null;
      } else {
        real_colnames[i] = pstrdup(attr.attname.data);
      }
    }
    relation_close(rel, AccessShareLock);
  } else {
    // Otherwise get the column names from eref or expandRTE()
    const colnames = [null] as Arr<List>;
    let lc: ListCell = null;
    // Functions returning composites have the annoying property that some
    // of the composite type's columns might have been dropped since the
    // query was parsed.  If possible, use expandRTE() to handle that
    // case, since it has the tedious logic needed to find out about
    // dropped columns.  However, if we're explaining a plan, then we
    // don't have rte->functions because the planner thinks that won't be
    // needed later, and that breaks expandRTE().  So in that case we have
    // to rely on rte->eref, which may lead us to report a dropped
    // column's old name; that seems close enough for EXPLAIN's purposes.
    //
    // For non-RELATION, non-FUNCTION RTEs, we can just look at rte->eref,
    // which should be sufficiently up-to-date: no other RTE types can
    // have columns get dropped from under them after parsing.
    if (rte.rtekind === RTE_FUNCTION && rte.functions !== null) {
      // Since we're not creating Vars, rtindex etc. don't matter
      expandRTE(rte, 1, 0, VAR_RETURNING_DEFAULT, -1, true, colnames, null); // include dropped
    } else {
      colnames[0] = rte.eref.colnames;
    }
    ncolumns = list_length(colnames[0]);
    real_colnames = newArray(ncolumns, null);
    i = 0;
    for (let lc__state = { l: colnames[0], i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      // If the column name we find here is an empty string, then it's a
      // dropped column, so change to NULL.
      let cname_: Ptr = lc.ptr_value.sval;
      if (cname_.$m.i8[cname_.$o] === 0 /* \x0 */) {
        cname_ = null;
      }
      real_colnames[i] = cname_;
      i++;
    }
  }
  // Ensure colinfo->colnames has a slot for each column.  (It could be long
  // enough already, if we pushed down a name for the last column.)  Note:
  // it's possible that there are now more columns than there were when the
  // query was parsed, ie colnames could be longer than rte->eref->colnames.
  // We must assign unique aliases to the new columns too, else there could
  // be unresolved conflicts when the view/rule is reloaded.
  expand_colnames_array_to(colinfo, ncolumns);
  // Make sufficiently large new_colnames and is_new_col arrays, too.
  //
  // Note: because we leave colinfo->num_new_cols zero until after the loop,
  // colname_is_unique will not consult that array, which is fine because it
  // would only be duplicate effort.
  colinfo.new_colnames = newArray(ncolumns, null);
  colinfo.is_new_col = newArray(ncolumns, false);
  // If the RTE is wide enough, use a hash table to avoid O(N^2) costs
  build_colinfo_names_hash(colinfo);
  // Scan the columns, select a unique alias for each one, and store it in
  // colinfo->colnames and colinfo->new_colnames.  The former array has NULL
  // entries for dropped columns, the latter omits them.  Also mark
  // new_colnames entries as to whether they are new since parse time; this
  // is the case for entries beyond the length of rte->eref->colnames.
  noldcolumns = list_length(rte.eref.colnames);
  changed_any = false;
  j = 0;
  for (i = 0; i < ncolumns; i++) {
    const real_colname: Ptr = real_colnames[i];
    let colname: Ptr = colinfo.colnames[i];
    // Skip dropped columns
    if (real_colname === null) { // colnames[i] is already NULL
      continue;
    }
    // If alias already assigned, that's what to use
    if (colname === null) {
      // If user wrote an alias, prefer that over real column name
      if (rte.alias !== null && i < list_length(rte.alias.colnames)) {
        colname = list_nth(rte.alias.colnames, i).sval;
      } else {
        colname = real_colname;
      }
      // Unique-ify and insert into colinfo
      colname = make_colname_unique(colname, dpns, colinfo);
      colinfo.colnames[i] = colname;
      add_to_names_hash(colinfo, colname);
    }
    // Put names of non-dropped columns in new_colnames[] too
    colinfo.new_colnames[j] = colname;
    // And mark them as new or not
    colinfo.is_new_col[j] = i >= noldcolumns;
    j++;
    // Remember if any assigned aliases differ from "real" name
    if (!changed_any && strcmp(colname, real_colname) !== 0) {
      changed_any = true;
    }
  }
  // We're now done needing the colinfo's names_hash
  destroy_colinfo_names_hash(colinfo);
  // Set correct length for new_colnames[] array.  (Note: if columns have
  // been added, colinfo->num_cols includes them, which is not really quite
  // right but is harmless, since any new columns must be at the end where
  // they won't affect varattnos of pre-existing columns.)
  colinfo.num_new_cols = j;
  // For a relation RTE, we need only print the alias column names if any
  // are different from the underlying "real" names.  For a function RTE,
  // always emit a complete column alias list; this is to protect against
  // possible instability of the default column names (eg, from altering
  // parameter names).  For tablefunc RTEs, we never print aliases, because
  // the column names are part of the clause itself.  For other RTE types,
  // print if we changed anything OR if there were user-written column
  // aliases (since the latter would be part of the underlying "reality").
  if (rte.rtekind === RTE_RELATION) {
    colinfo.printaliases = changed_any;
  } else if (rte.rtekind === RTE_FUNCTION) {
    colinfo.printaliases = true;
  } else if (rte.rtekind === RTE_TABLEFUNC) {
    colinfo.printaliases = false;
  } else if (rte.alias !== null && rte.alias.colnames !== null) {
    colinfo.printaliases = true;
  } else {
    colinfo.printaliases = changed_any;
  }
}

/**
 * set_join_column_names: select column aliases for a join RTE
 *
 * Column alias info is saved in *colinfo, which is assumed to be pre-zeroed.
 * If any colnames entries are already filled in, those override local
 * choices.  Also, names for USING columns were already chosen by
 * set_using_names().  We further expect that column alias selection has been
 * completed for both input RTEs.
 */
export function set_join_column_names(dpns: deparse_namespace, rte: RangeTblEntry, colinfo: deparse_columns): void {
  let leftcolinfo: deparse_columns = null;
  let rightcolinfo: deparse_columns = null;
  let changed_any: boolean = false;
  let noldcolumns: number = 0;
  let nnewcolumns: number = 0;
  let leftmerged: Bitmapset = null;
  let rightmerged: Bitmapset = null;
  let i: number = 0;
  let j: number = 0;
  let ic: number = 0;
  let jc: number = 0;
  // Look up the previously-filled-in child deparse_columns structs
  leftcolinfo = list_nth(dpns.rtable_columns, colinfo.leftrti - 1);
  rightcolinfo = list_nth(dpns.rtable_columns, colinfo.rightrti - 1);
  // Ensure colinfo->colnames has a slot for each column.  (It could be long
  // enough already, if we pushed down a name for the last column.)  Note:
  // it's possible that one or both inputs now have more columns than there
  // were when the query was parsed, but we'll deal with that below.  We
  // only need entries in colnames for pre-existing columns.
  noldcolumns = list_length(rte.eref.colnames);
  expand_colnames_array_to(colinfo, noldcolumns);
  // If the RTE is wide enough, use a hash table to avoid O(N^2) costs
  build_colinfo_names_hash(colinfo);
  // Scan the join output columns, select an alias for each one, and store
  // it in colinfo->colnames.  If there are USING columns, set_using_names()
  // already selected their names, so we can start the loop at the first
  // non-merged column.
  changed_any = false;
  for (i = list_length(colinfo.usingNames); i < noldcolumns; i++) {
    let colname: Ptr = colinfo.colnames[i];
    let real_colname: Ptr = null;
    // Join column must refer to at least one input column
    // Get the child column name
    if (colinfo.leftattnos[i] > 0) {
      real_colname = leftcolinfo.colnames[colinfo.leftattnos[i] - 1];
    } else if (colinfo.rightattnos[i] > 0) {
      real_colname = rightcolinfo.colnames[colinfo.rightattnos[i] - 1];
    } else {
      // We're joining system columns --- use eref name
      real_colname = list_nth(rte.eref.colnames, i).sval;
    }
    // If child col has been dropped, no need to assign a join colname
    if (real_colname === null) {
      colinfo.colnames[i] = null;
      continue;
    }
    // In an unnamed join, just report child column names as-is
    if (rte.alias === null) {
      colinfo.colnames[i] = real_colname;
      add_to_names_hash(colinfo, real_colname);
      continue;
    }
    // If alias already assigned, that's what to use
    if (colname === null) {
      // If user wrote an alias, prefer that over real column name
      if (rte.alias !== null && i < list_length(rte.alias.colnames)) {
        colname = list_nth(rte.alias.colnames, i).sval;
      } else {
        colname = real_colname;
      }
      // Unique-ify and insert into colinfo
      colname = make_colname_unique(colname, dpns, colinfo);
      colinfo.colnames[i] = colname;
      add_to_names_hash(colinfo, colname);
    }
    // Remember if any assigned aliases differ from "real" name
    if (!changed_any && strcmp(colname, real_colname) !== 0) {
      changed_any = true;
    }
  }
  // Calculate number of columns the join would have if it were re-parsed
  // now, and create storage for the new_colnames and is_new_col arrays.
  //
  // Note: colname_is_unique will be consulting new_colnames[] during the
  // loops below, so its not-yet-filled entries must be zeroes.
  nnewcolumns = leftcolinfo.num_new_cols + rightcolinfo.num_new_cols - list_length(colinfo.usingNames);
  colinfo.num_new_cols = nnewcolumns;
  colinfo.new_colnames = newArray(nnewcolumns, null);
  colinfo.is_new_col = newArray(nnewcolumns, false);
  // Generating the new_colnames array is a bit tricky since any new columns
  // added since parse time must be inserted in the right places.  This code
  // must match the parser, which will order a join's columns as merged
  // columns first (in USING-clause order), then non-merged columns from the
  // left input (in attnum order), then non-merged columns from the right
  // input (ditto).  If one of the inputs is itself a join, its columns will
  // be ordered according to the same rule, which means newly-added columns
  // might not be at the end.  We can figure out what's what by consulting
  // the leftattnos and rightattnos arrays plus the input is_new_col arrays.
  //
  // In these loops, i indexes leftattnos/rightattnos (so it's join varattno
  // less one), j indexes new_colnames/is_new_col, and ic/jc have similar
  // meanings for the current child RTE.
  // Handle merged columns; they are first and can't be new
  i = j = 0;
  while (i < noldcolumns && colinfo.leftattnos[i] !== 0 && colinfo.rightattnos[i] !== 0) {
    // column name is already determined and known unique
    colinfo.new_colnames[j] = colinfo.colnames[i];
    colinfo.is_new_col[j] = false;
    // build bitmapsets of child attnums of merged columns
    if (colinfo.leftattnos[i] > 0) {
      leftmerged = bms_add_member(leftmerged, colinfo.leftattnos[i]);
    }
    if (colinfo.rightattnos[i] > 0) {
      rightmerged = bms_add_member(rightmerged, colinfo.rightattnos[i]);
    }
    i++, j++;
  }
  // Handle non-merged left-child columns
  ic = 0;
  for (jc = 0; jc < leftcolinfo.num_new_cols; jc++) {
    const child_colname: Ptr = leftcolinfo.new_colnames[jc];
    if (!leftcolinfo.is_new_col[jc]) {
      // Advance ic to next non-dropped old column of left child
      while (ic < leftcolinfo.num_cols && leftcolinfo.colnames[ic] === null) {
        ic++;
      }
      ic++;
      // If it is a merged column, we already processed it
      if (bms_is_member(ic, leftmerged)) {
        continue;
      }
      // Else, advance i to the corresponding existing join column
      while (i < colinfo.num_cols && colinfo.colnames[i] === null) {
        i++;
      }
      // Use the already-assigned name of this column
      colinfo.new_colnames[j] = colinfo.colnames[i];
      i++;
    } else {
      // Unique-ify the new child column name and assign, unless we're
      // in an unnamed join, in which case just copy
      if (rte.alias !== null) {
        colinfo.new_colnames[j] = make_colname_unique(child_colname, dpns, colinfo);
        if (!changed_any && strcmp(colinfo.new_colnames[j], child_colname) !== 0) {
          changed_any = true;
        }
      } else {
        colinfo.new_colnames[j] = child_colname;
      }
      add_to_names_hash(colinfo, colinfo.new_colnames[j]);
    }
    colinfo.is_new_col[j] = leftcolinfo.is_new_col[jc];
    j++;
  }
  // Handle non-merged right-child columns in exactly the same way
  ic = 0;
  for (jc = 0; jc < rightcolinfo.num_new_cols; jc++) {
    const child_colname: Ptr = rightcolinfo.new_colnames[jc];
    if (!rightcolinfo.is_new_col[jc]) {
      // Advance ic to next non-dropped old column of right child
      while (ic < rightcolinfo.num_cols && rightcolinfo.colnames[ic] === null) {
        ic++;
      }
      ic++;
      // If it is a merged column, we already processed it
      if (bms_is_member(ic, rightmerged)) {
        continue;
      }
      // Else, advance i to the corresponding existing join column
      while (i < colinfo.num_cols && colinfo.colnames[i] === null) {
        i++;
      }
      // Use the already-assigned name of this column
      colinfo.new_colnames[j] = colinfo.colnames[i];
      i++;
    } else {
      // Unique-ify the new child column name and assign, unless we're
      // in an unnamed join, in which case just copy
      if (rte.alias !== null) {
        colinfo.new_colnames[j] = make_colname_unique(child_colname, dpns, colinfo);
        if (!changed_any && strcmp(colinfo.new_colnames[j], child_colname) !== 0) {
          changed_any = true;
        }
      } else {
        colinfo.new_colnames[j] = child_colname;
      }
      add_to_names_hash(colinfo, colinfo.new_colnames[j]);
    }
    colinfo.is_new_col[j] = rightcolinfo.is_new_col[jc];
    j++;
  }
  // Assert we processed the right number of columns
  // We're now done needing the colinfo's names_hash
  destroy_colinfo_names_hash(colinfo);
  // For a named join, print column aliases if we changed any from the child
  // names.  Unnamed joins cannot print aliases.
  if (rte.alias !== null) {
    colinfo.printaliases = changed_any;
  } else {
    colinfo.printaliases = false;
  }
}

/**
 * colname_is_unique: is colname distinct from already-chosen column names?
 *
 * dpns is query-wide info, colinfo is for the column's RTE
 */
export function colname_is_unique(colname: Ptr, dpns: deparse_namespace, colinfo: deparse_columns): boolean {
  let i: number = 0;
  let lc: ListCell = null;
  // If we have a hash table, consult that instead of linearly scanning the
  // colinfo's strings.
  if (colinfo.names_hash) {
    if (hash_search(colinfo.names_hash, colname, HASH_FIND, null) !== null) {
      return false;
    }
  } else {
    // Check against already-assigned column aliases within RTE
    for (i = 0; i < colinfo.num_cols; i++) {
      const oldname: Ptr = colinfo.colnames[i];
      if (oldname !== null && strcmp(oldname, colname) === 0) {
        return false;
      }
    }
    // If we're building a new_colnames array, check that too (this will
    // be partially but not completely redundant with the previous checks)
    for (i = 0; i < colinfo.num_new_cols; i++) {
      const oldname: Ptr = colinfo.new_colnames[i];
      if (oldname !== null && strcmp(oldname, colname) === 0) {
        return false;
      }
    }
    // Also check against names already assigned for parent-join USING
    // cols
    for (let lc__state = { l: colinfo.parentUsing, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const oldname: Ptr = lc.ptr_value;
      if (strcmp(oldname, colname) === 0) {
        return false;
      }
    }
  }
  // Also check against USING-column names that must be globally unique.
  // These are not hashed, but there should be few of them.
  for (let lc__state = { l: dpns.using_names, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const oldname: Ptr = lc.ptr_value;
    if (strcmp(oldname, colname) === 0) {
      return false;
    }
  }
  return true;
}

/**
 * make_colname_unique: modify colname if necessary to make it unique
 *
 * dpns is query-wide info, colinfo is for the column's RTE
 */
export function make_colname_unique(colname: Ptr, dpns: deparse_namespace, colinfo: deparse_columns): Ptr {
  // If the selected name isn't unique, append digits to make it so.  For a
  // very long input name, we might have to truncate to stay within
  // NAMEDATALEN.
  if (!colname_is_unique(colname, dpns, colinfo)) {
    let colnamelen: number = strlen(colname) | 0;
    const modname: Ptr = palloc(colnamelen + 16);
    let i: number = 0;
    do {
      i++;
      for (;;) {
        memcpy(modname, colname, colnamelen);
        pg_sprintf(modname.$add(colnamelen), "_%d", i);
        if (strlen(modname) < NAMEDATALEN) {
          break;
        }
        // drop chars from colname to keep all the digits
        colnamelen = pg_mbcliplen(colname, colnamelen, colnamelen - 1);
      }
    } while (!colname_is_unique(modname, dpns, colinfo));
    colname = modname;
  }
  return colname;
}

/**
 * expand_colnames_array_to: make colinfo->colnames at least n items long
 *
 * Any added array entries are initialized to zero.
 */
export function expand_colnames_array_to(colinfo: deparse_columns, n: number): void {
  if (n > colinfo.num_cols) {
    if (colinfo.colnames === null) {
      colinfo.colnames = newArray(n, null);
    } else {
      colinfo.colnames = reallocArr(colinfo.colnames, "ptr", mul_size(8, n));
    }
    colinfo.num_cols = n;
  }
}

/** build_colinfo_names_hash: optionally construct a hash table for colinfo */
export function build_colinfo_names_hash(colinfo: deparse_columns): void {
  let i: number = 0;
  let lc: ListCell = null;
  // Use a hash table only for RTEs with at least 32 columns.  (The cutoff
  // is somewhat arbitrary, but let's choose it so that this code does get
  // exercised in the regression tests.)
  if (colinfo.num_cols < 32) {
    return;
  }
  const hash_ctl = new HASHCTL();
  // Set up the hash table.  The entries are just strings with no other
  // payload.
  hash_ctl.keysize = NAMEDATALEN;
  hash_ctl.entrysize = NAMEDATALEN;
  hash_ctl.hcxt = CurrentMemoryContext;
  colinfo.names_hash = hash_create($("deparse_columns names"), BigInt(colinfo.num_cols + colinfo.num_new_cols), hash_ctl, HASH_ELEM | HASH_STRINGS | HASH_CONTEXT);
  // Preload the hash table with any names already present (these would have
  // come from set_using_names).
  for (i = 0; i < colinfo.num_cols; i++) {
    const oldname: Ptr = colinfo.colnames[i];
    if (oldname) {
      add_to_names_hash(colinfo, oldname);
    }
  }
  for (i = 0; i < colinfo.num_new_cols; i++) {
    const oldname: Ptr = colinfo.new_colnames[i];
    if (oldname) {
      add_to_names_hash(colinfo, oldname);
    }
  }
  for (let lc__state = { l: colinfo.parentUsing, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const oldname: Ptr = lc.ptr_value;
    add_to_names_hash(colinfo, oldname);
  }
}

/** add_to_names_hash: add a string to the names_hash, if we're using one */
export function add_to_names_hash(colinfo: deparse_columns, name: Ptr): void {
  if (colinfo.names_hash) {
    hash_search(colinfo.names_hash, name, HASH_ENTER, null);
  }
}

/** destroy_colinfo_names_hash: destroy hash table when done with it */
export function destroy_colinfo_names_hash(colinfo: deparse_columns): void {
  if (colinfo.names_hash) {
    hash_destroy(colinfo.names_hash);
    colinfo.names_hash = null;
  }
}

/**
 * identify_join_columns: figure out where columns of a join come from
 *
 * Fills the join-specific fields of the colinfo struct, except for
 * usingNames which is filled later.
 */
export function identify_join_columns(j: JoinExpr, jrte: RangeTblEntry, colinfo: deparse_columns): void {
  let numjoincols: number = 0;
  let jcolno: number = 0;
  let rcolno: number = 0;
  let lc: ListCell = null;
  // Extract left/right child RT indexes
  if (j.larg.type === T_RangeTblRef) {
    colinfo.leftrti = (j.larg as any as RangeTblRef).rtindex;
  } else if (j.larg.type === T_JoinExpr) {
    colinfo.leftrti = (j.larg as any as JoinExpr).rtindex;
  } else {
    throw elog(21, $c, 5088, 'identify_join_columns')("unrecognized node type in jointree: %d", j.larg.type | 0);
  }
  if (j.rarg.type === T_RangeTblRef) {
    colinfo.rightrti = (j.rarg as any as RangeTblRef).rtindex;
  } else if (j.rarg.type === T_JoinExpr) {
    colinfo.rightrti = (j.rarg as any as JoinExpr).rtindex;
  } else {
    throw elog(21, $c, 5095, 'identify_join_columns')("unrecognized node type in jointree: %d", j.rarg.type | 0);
  }
  // Assert children will be processed earlier than join in second pass
  // Initialize result arrays with zeroes
  numjoincols = list_length(jrte.joinaliasvars);
  colinfo.leftattnos = numbers(Int32Array, numjoincols);
  colinfo.rightattnos = numbers(Int32Array, numjoincols);
  // Deconstruct RTE's joinleftcols/joinrightcols into desired format.
  // Recall that the column(s) merged due to USING are the first column(s)
  // of the join output.  We need not do anything special while scanning
  // joinleftcols, but while scanning joinrightcols we must distinguish
  // merged from unmerged columns.
  jcolno = 0;
  for (let lc__state = { l: jrte.joinleftcols, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const leftattno: number = lc.int_value;
    colinfo.leftattnos[jcolno++] = leftattno;
  }
  rcolno = 0;
  for (let lc__state = { l: jrte.joinrightcols, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rightattno: number = lc.int_value;
    if (rcolno < jrte.joinmergedcols) {
      // merged column?
      colinfo.rightattnos[rcolno] = rightattno;
    } else {
      colinfo.rightattnos[jcolno++] = rightattno;
    }
    rcolno++;
  }
}

/**
 * get_rtable_name: convenience function to get a previously assigned RTE alias
 *
 * The RTE must belong to the topmost namespace level in "context".
 */
export function get_rtable_name(rtindex: number, context: deparse_context): Ptr {
  const dpns: deparse_namespace = list_nth_cell(context.namespaces, 0).ptr_value;
  return list_nth(dpns.rtable_names, rtindex - 1);
}

/**
 * set_deparse_plan: set up deparse_namespace to parse subexpressions
 * of a given Plan node
 *
 * This sets the plan, outer_plan, inner_plan, outer_tlist, inner_tlist,
 * index_tlist, ret_old_alias, and ret_new_alias fields as appropriate.
 * Caller must already have adjusted the ancestors list if necessary.
 * Note that the rtable, subplans, and ctes fields do not need to change
 * when shifting attention to different plan nodes in a single plan tree.
 */
export function set_deparse_plan(dpns: deparse_namespace, plan: Plan): void {
  dpns.plan = plan;
  // We special-case Append and MergeAppend to pretend that the first child
  // plan is the OUTER referent; we have to interpret OUTER Vars in their
  // tlists according to one of the children, and the first one is the most
  // natural choice.
  if ((plan as any as Node).type === T_Append) {
    dpns.outer_plan = list_nth_cell((plan as any as Append).appendplans, 0).ptr_value;
  } else if ((plan as any as Node).type === T_MergeAppend) {
    dpns.outer_plan = list_nth_cell((plan as any as MergeAppend).mergeplans, 0).ptr_value;
  } else {
    dpns.outer_plan = plan.lefttree;
  }
  if (dpns.outer_plan) {
    dpns.outer_tlist = dpns.outer_plan.targetlist;
  } else {
    dpns.outer_tlist = null;
  }
  // For a SubqueryScan, pretend the subplan is INNER referent.  (We don't
  // use OUTER because that could someday conflict with the normal meaning.)
  // Likewise, for a CteScan, pretend the subquery's plan is INNER referent.
  // For a WorkTableScan, locate the parent RecursiveUnion plan node and use
  // that as INNER referent.
  //
  // For MERGE, pretend the ModifyTable's source plan (its outer plan) is
  // INNER referent.  This is the join from the target relation to the data
  // source, and all INNER_VAR Vars in other parts of the query refer to its
  // targetlist.
  //
  // For ON CONFLICT DO SELECT/UPDATE we just need the inner tlist to point
  // to the excluded expression's tlist. (Similar to the SubqueryScan we
  // don't want to reuse OUTER, it's used for RETURNING in some modify table
  // cases, although not INSERT .. CONFLICT).
  if ((plan as any as Node).type === T_SubqueryScan) {
    dpns.inner_plan = (plan as any as SubqueryScan).subplan;
  } else if ((plan as any as Node).type === T_CteScan) {
    dpns.inner_plan = list_nth(dpns.subplans, (plan as any as CteScan).ctePlanId - 1);
  } else if ((plan as any as Node).type === T_WorkTableScan) {
    dpns.inner_plan = find_recursive_union(dpns, plan as any as WorkTableScan);
  } else if ((plan as any as Node).type === T_ModifyTable) {
    if ((plan as any as ModifyTable).operation === CMD_MERGE) {
      dpns.inner_plan = plan.lefttree;
    } else {
      dpns.inner_plan = plan;
    }
  } else {
    dpns.inner_plan = plan.righttree;
  }
  if ((plan as any as Node).type === T_ModifyTable && (plan as any as ModifyTable).operation === CMD_INSERT) {
    dpns.inner_tlist = (plan as any as ModifyTable).exclRelTlist;
  } else if (dpns.inner_plan) {
    dpns.inner_tlist = dpns.inner_plan.targetlist;
  } else {
    dpns.inner_tlist = null;
  }
  // Set up referent for INDEX_VAR Vars, if needed
  if ((plan as any as Node).type === T_IndexOnlyScan) {
    dpns.index_tlist = (plan as any as IndexOnlyScan).indextlist;
  } else if ((plan as any as Node).type === T_ForeignScan) {
    dpns.index_tlist = (plan as any as ForeignScan).fdw_scan_tlist;
  } else if ((plan as any as Node).type === T_CustomScan) {
    dpns.index_tlist = (plan as any as CustomScan).custom_scan_tlist;
  } else {
    dpns.index_tlist = null;
  }
  // Set up table aliases for OLD and NEW in RETURNING
  if ((plan as any as Node).type === T_ModifyTable) {
    dpns.ret_old_alias = (plan as any as ModifyTable).returningOldAlias;
    dpns.ret_new_alias = (plan as any as ModifyTable).returningNewAlias;
  } else {
    dpns.ret_old_alias = dpns.ret_new_alias = null;
  }
}

/**
 * Locate the ancestor plan node that is the RecursiveUnion generating
 * the WorkTableScan's work table.  We can match on wtParam, since that
 * should be unique within the plan tree.
 */
export function find_recursive_union(dpns: deparse_namespace, wtscan: WorkTableScan): Plan {
  let lc: ListCell = null;
  for (let lc__state = { l: dpns.ancestors, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const ancestor: Plan = lc.ptr_value;
    if ((ancestor as any as Node).type === T_RecursiveUnion && (ancestor as any as RecursiveUnion).wtParam === wtscan.wtParam) {
      return ancestor;
    }
  }
  throw elog(21, $c, 5263, 'find_recursive_union')("could not find RecursiveUnion for WorkTableScan with wtParam %d", wtscan.wtParam);
  return null;
}

/**
 * push_child_plan: temporarily transfer deparsing attention to a child plan
 *
 * When expanding an OUTER_VAR or INNER_VAR reference, we must adjust the
 * deparse context in case the referenced expression itself uses
 * OUTER_VAR/INNER_VAR.  We modify the top stack entry in-place to avoid
 * affecting levelsup issues (although in a Plan tree there really shouldn't
 * be any).
 *
 * Caller must provide a local deparse_namespace variable to save the
 * previous state for pop_child_plan.
 */
export function push_child_plan(dpns: deparse_namespace, plan: Plan, save_dpns: deparse_namespace): void {
  // Save state for restoration later
  save_dpns.$set(dpns);
  // Link current plan node into ancestors list
  dpns.ancestors = lcons(dpns.plan, dpns.ancestors);
  // Set attention on selected child
  set_deparse_plan(dpns, plan);
}

/** pop_child_plan: undo the effects of push_child_plan */
export function pop_child_plan(dpns: deparse_namespace, save_dpns: deparse_namespace): void {
  let ancestors: List = null;
  // Get rid of ancestors list cell added by push_child_plan
  ancestors = list_delete_first(dpns.ancestors);
  // Restore fields changed by push_child_plan
  dpns.$set(save_dpns);
  // Make sure dpns->ancestors is right (may be unnecessary)
  dpns.ancestors = ancestors;
}

/**
 * push_ancestor_plan: temporarily transfer deparsing attention to an
 * ancestor plan
 *
 * When expanding a Param reference, we must adjust the deparse context
 * to match the plan node that contains the expression being printed;
 * otherwise we'd fail if that expression itself contains a Param or
 * OUTER_VAR/INNER_VAR/INDEX_VAR variable.
 *
 * The target ancestor is conveniently identified by the ListCell holding it
 * in dpns->ancestors.
 *
 * Caller must provide a local deparse_namespace variable to save the
 * previous state for pop_ancestor_plan.
 */
export function push_ancestor_plan(dpns: deparse_namespace, ancestor_cell: ListCell, save_dpns: deparse_namespace): void {
  const plan: Plan = ancestor_cell.ptr_value;
  // Save state for restoration later
  save_dpns.$set(dpns);
  // Build a new ancestor list with just this node's ancestors
  dpns.ancestors = list_copy_tail(dpns.ancestors, list_cell_number(dpns.ancestors, ancestor_cell) + 1);
  // Set attention on selected ancestor
  set_deparse_plan(dpns, plan);
}

/** pop_ancestor_plan: undo the effects of push_ancestor_plan */
export function pop_ancestor_plan(dpns: deparse_namespace, save_dpns: deparse_namespace): void {
  // Free the ancestor list made in push_ancestor_plan
  list_free(dpns.ancestors);
  // Restore fields changed by push_ancestor_plan
  dpns.$set(save_dpns);
}

/**
 * make_ruledef      - reconstruct the CREATE RULE command
 *         for a given pg_rewrite tuple
 */
export function make_ruledef(buf: StringInfoData, ruletup: HeapTupleData, rulettc: TupleDescData, prettyFlags: number): void {
  let rulename: Ptr = null;
  let ev_type: number = 0;
  let ev_class: Oid = 0;
  let is_instead: boolean = false;
  let ev_qual: Ptr = null;
  let ev_action: Ptr = null;
  let actions: List = null;
  let ev_relation: RelationData = null;
  let viewResultDesc: TupleDescData = null;
  let fno: number = 0;
  let dat: Datum = 0;
  const isnull = [false];
  // Get the attribute values from the rules tuple
  fno = SPI_fnumber(rulettc, $("rulename"));
  dat = SPI_getbinval(ruletup, rulettc, fno, isnull);
  rulename = DatumGetName(dat).data;
  fno = SPI_fnumber(rulettc, $("ev_type"));
  dat = SPI_getbinval(ruletup, rulettc, fno, isnull);
  ev_type = DatumGetChar(dat);
  fno = SPI_fnumber(rulettc, $("ev_class"));
  dat = SPI_getbinval(ruletup, rulettc, fno, isnull);
  ev_class = DatumGetObjectId(dat);
  fno = SPI_fnumber(rulettc, $("is_instead"));
  dat = SPI_getbinval(ruletup, rulettc, fno, isnull);
  is_instead = DatumGetBool(dat);
  fno = SPI_fnumber(rulettc, $("ev_qual"));
  ev_qual = SPI_getvalue(ruletup, rulettc, fno);
  fno = SPI_fnumber(rulettc, $("ev_action"));
  ev_action = SPI_getvalue(ruletup, rulettc, fno);
  actions = stringToNode(ev_action);
  if (actions === null) {
    throw elog(21, $c, 5413, 'make_ruledef')("invalid empty ev_action list");
  }
  ev_relation = table_open(ev_class, AccessShareLock);
  // Build the rules definition text
  appendStringInfo(buf, "CREATE RULE %s AS", quote_identifier(rulename));
  if (prettyFlags & PRETTYFLAG_INDENT) {
    appendStringInfoString(buf, $("\n    ON "));
  } else {
    appendStringInfoString(buf, $(" ON "));
  }
  // The event the rule is fired for
  switch (ev_type) {
    case 49 /* '1' */:
      appendStringInfoString(buf, $("SELECT"));
      viewResultDesc = ev_relation.rd_att;
      break;
    case 50 /* '2' */:
      appendStringInfoString(buf, $("UPDATE"));
      break;
    case 51 /* '3' */:
      appendStringInfoString(buf, $("INSERT"));
      break;
    case 52 /* '4' */:
      appendStringInfoString(buf, $("DELETE"));
      break;
    default:
      throw ereport(21, $c, 5449, 'make_ruledef')(errcode(1088), errmsg("rule \"%s\" has unsupported event type %d", rulename, ev_type));
      break;
  }
  // The relation the rule is fired on
  appendStringInfo(buf, " TO %s", prettyFlags & PRETTYFLAG_SCHEMA ? generate_relation_name(ev_class, null) : generate_qualified_relation_name(ev_class));
  // If the rule has an event qualification, add it
  if (strcmp(ev_qual, $("<>")) !== 0) {
    let qual: Node = null;
    let query: Query = null;
    if (prettyFlags & PRETTYFLAG_INDENT) {
      appendStringInfoString(buf, $("\n  "));
    }
    appendStringInfoString(buf, $(" WHERE "));
    qual = stringToNode(ev_qual);
    // We need to make a context for recognizing any Vars in the qual
    // (which can only be references to OLD and NEW).  Use the rtable of
    // the first query in the action list for this purpose.
    query = list_nth_cell(actions, 0).ptr_value;
    // If the action is INSERT...SELECT, OLD/NEW have been pushed down
    // into the SELECT, and that's what we need to look at. (Ugly kluge
    // ... try to fix this when we redesign querytrees.)
    query = getInsertSelectQuery(query, null);
    // Must acquire locks right away; see notes in get_query_def()
    AcquireRewriteLocks(query, false, false);
    const context = new deparse_context();
    context.buf = buf;
    const dpns = new deparse_namespace();
    context.namespaces = list_make1_impl(T_List, list_make_ptr_cell(dpns));
    context.resultDesc = null;
    context.targetList = null;
    context.windowClause = null;
    context.varprefix = list_length(query.rtable) !== 1;
    context.prettyFlags = prettyFlags;
    context.wrapColumn = WRAP_COLUMN_DEFAULT;
    context.indentLevel = PRETTYINDENT_STD;
    context.colNamesVisible = true;
    context.inGroupBy = false;
    context.varInOrderBy = false;
    context.appendparents = null;
    set_deparse_for_query(dpns, query, null);
    get_rule_expr(qual, context, false);
  }
  appendStringInfoString(buf, $(" DO "));
  // The INSTEAD keyword (if so)
  if (is_instead) {
    appendStringInfoString(buf, $("INSTEAD "));
  }
  // Finally the rules actions
  if (list_length(actions) > 1) {
    let action: ListCell = null;
    let query: Query = null;
    appendStringInfoChar(buf, 40 /* '(' */);
    for (let action__state = { l: actions, i: 0 } as ForEachState; action__state.l !== null && action__state.i < action__state.l.length ? (action = ListCell.at(action__state.l.elements, action__state.i), 1) : (action = null, 0); action__state.i++) {
      query = action.ptr_value;
      get_query_def(query, buf, null, viewResultDesc, true, prettyFlags, WRAP_COLUMN_DEFAULT, 0);
      if (prettyFlags) {
        appendStringInfoString(buf, $(";\n"));
      } else {
        appendStringInfoString(buf, $("; "));
      }
    }
    appendStringInfoString(buf, $(");"));
  } else {
    let query: Query = null;
    query = list_nth_cell(actions, 0).ptr_value;
    get_query_def(query, buf, null, viewResultDesc, true, prettyFlags, WRAP_COLUMN_DEFAULT, 0);
    appendStringInfoChar(buf, 59 /* ';' */);
  }
  table_close(ev_relation, AccessShareLock);
}

/**
 * make_viewdef      - reconstruct the SELECT part of a
 *         view rewrite rule
 */
export function make_viewdef(buf: StringInfoData, ruletup: HeapTupleData, rulettc: TupleDescData, prettyFlags: number, wrapColumn: number): void {
  let query: Query = null;
  let ev_type: number = 0;
  let ev_class: Oid = 0;
  let is_instead: boolean = false;
  let ev_qual: Ptr = null;
  let ev_action: Ptr = null;
  let actions: List = null;
  let ev_relation: RelationData = null;
  let fno: number = 0;
  let dat: Datum = 0;
  const isnull = [false];
  // Get the attribute values from the rules tuple
  fno = SPI_fnumber(rulettc, $("ev_type"));
  dat = SPI_getbinval(ruletup, rulettc, fno, isnull);
  ev_type = DatumGetChar(dat);
  fno = SPI_fnumber(rulettc, $("ev_class"));
  dat = SPI_getbinval(ruletup, rulettc, fno, isnull);
  ev_class = DatumGetObjectId(dat);
  fno = SPI_fnumber(rulettc, $("is_instead"));
  dat = SPI_getbinval(ruletup, rulettc, fno, isnull);
  is_instead = DatumGetBool(dat);
  fno = SPI_fnumber(rulettc, $("ev_qual"));
  ev_qual = SPI_getvalue(ruletup, rulettc, fno);
  fno = SPI_fnumber(rulettc, $("ev_action"));
  ev_action = SPI_getvalue(ruletup, rulettc, fno);
  actions = stringToNode(ev_action);
  if (list_length(actions) !== 1) {
    // keep output buffer empty and leave
    return;
  }
  query = list_nth_cell(actions, 0).ptr_value;
  if (ev_type !== 49 /* '1' */ || !is_instead || strcmp(ev_qual, $("<>")) !== 0 || query.commandType !== CMD_SELECT) {
    // keep output buffer empty and leave
    return;
  }
  ev_relation = table_open(ev_class, AccessShareLock);
  get_query_def(query, buf, null, ev_relation.rd_att, true, prettyFlags, wrapColumn, 0);
  appendStringInfoChar(buf, 59 /* ';' */);
  table_close(ev_relation, AccessShareLock);
}

/**
 * get_query_def      - Parse back one query parsetree
 *
 * query: parsetree to be displayed
 * buf: output text is appended to buf
 * parentnamespace: list (initially empty) of outer-level deparse_namespace's
 * resultDesc: if not NULL, the output tuple descriptor for the view
 *   represented by a SELECT query.  We use the column names from it
 *   to label SELECT output columns, in preference to names in the query
 * colNamesVisible: true if the surrounding context cares about the output
 *   column names at all (as, for example, an EXISTS() context does not);
 *   when false, we can suppress dummy column labels such as "?column?"
 * prettyFlags: bitmask of PRETTYFLAG_XXX options
 * wrapColumn: maximum line length, or -1 to disable wrapping
 * startIndent: initial indentation amount
 */
export function get_query_def(query: Query, buf: StringInfoData, parentnamespace: List, resultDesc: TupleDescData, colNamesVisible: boolean, prettyFlags: number, wrapColumn: number, startIndent: number): void {
  let rtable_size: number = 0;
  // Guard against excessively long or deeply-nested queries
  CHECK_FOR_INTERRUPTS();
  check_stack_depth();
  rtable_size = query.hasGroupRTE ? list_length(query.rtable) - 1 : list_length(query.rtable);
  // Replace any Vars in the query's targetlist and havingQual that
  // reference GROUP outputs with the underlying grouping expressions.
  //
  // We can safely pass NULL for the root here.  Preserving varnullingrels
  // makes no difference to the deparsed source text.
  if (query.hasGroupRTE) {
    query.targetList = flatten_group_exprs(null, query, query.targetList as any as Node) as any as List;
    query.havingQual = flatten_group_exprs(null, query, query.havingQual);
  }
  // Before we begin to examine the query, acquire locks on referenced
  // relations, and fix up deleted columns in JOIN RTEs.  This ensures
  // consistent results.  Note we assume it's OK to scribble on the passed
  // querytree!
  //
  // We are only deparsing the query (we are not about to execute it), so we
  // only need AccessShareLock on the relations it mentions.
  AcquireRewriteLocks(query, false, false);
  const context = new deparse_context();
  context.buf = buf;
  const dpns = new deparse_namespace();
  context.namespaces = lcons(dpns, list_copy(parentnamespace));
  context.resultDesc = null;
  context.targetList = null;
  context.windowClause = null;
  context.varprefix = parentnamespace !== null || rtable_size !== 1;
  context.prettyFlags = prettyFlags;
  context.wrapColumn = wrapColumn;
  context.indentLevel = startIndent;
  context.colNamesVisible = colNamesVisible;
  context.inGroupBy = false;
  context.varInOrderBy = false;
  context.appendparents = null;
  set_deparse_for_query(dpns, query, parentnamespace);
  switch (query.commandType) {
    case CMD_SELECT:
      // We set context.resultDesc only if it's a SELECT
      context.resultDesc = resultDesc;
      get_select_query_def(query, context);
      break;
    case CMD_UPDATE:
      get_update_query_def(query, context);
      break;
    case CMD_INSERT:
      get_insert_query_def(query, context);
      break;
    case CMD_DELETE:
      get_delete_query_def(query, context);
      break;
    case CMD_MERGE:
      get_merge_query_def(query, context);
      break;
    case CMD_NOTHING:
      appendStringInfoString(buf, $("NOTHING"));
      break;
    case CMD_UTILITY:
      get_utility_query_def(query, context);
      break;
    default:
      throw elog(21, $c, 5734, 'get_query_def')("unrecognized query command type: %d", query.commandType);
      break;
  }
}

/** get_values_def      - Parse back a VALUES list */
export function get_values_def(values_lists: List, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  let first_list: boolean = true;
  let vtl: ListCell = null;
  appendStringInfoString(buf, $("VALUES "));
  for (let vtl__state = { l: values_lists, i: 0 } as ForEachState; vtl__state.l !== null && vtl__state.i < vtl__state.l.length ? (vtl = ListCell.at(vtl__state.l.elements, vtl__state.i), 1) : (vtl = null, 0); vtl__state.i++) {
    const sublist: List = vtl.ptr_value;
    let first_col: boolean = true;
    let lc: ListCell = null;
    if (first_list) {
      first_list = false;
    } else {
      appendStringInfoString(buf, $(", "));
    }
    appendStringInfoChar(buf, 40 /* '(' */);
    for (let lc__state = { l: sublist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const col: Node = lc.ptr_value;
      if (first_col) {
        first_col = false;
      } else {
        appendStringInfoChar(buf, 44 /* ',' */);
      }
      // Print the value.  Whole-row Vars need special treatment.
      get_rule_expr_toplevel(col, context, false);
    }
    appendStringInfoChar(buf, 41 /* ')' */);
  }
}

/** get_with_clause      - Parse back a WITH clause */
export function get_with_clause(query: Query, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  let sep: Ptr = null;
  let l: ListCell = null;
  if (query.cteList === null) {
    return;
  }
  if (context.prettyFlags & 0x2) {
    context.indentLevel += PRETTYINDENT_STD;
    appendStringInfoChar(buf, 32 /* ' ' */);
  }
  if (query.hasRecursive) {
    sep = $("WITH RECURSIVE ");
  } else {
    sep = $("WITH ");
  }
  for (let l__state = { l: query.cteList, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const cte: CommonTableExpr = l.ptr_value;
    appendStringInfoString(buf, sep);
    appendStringInfoString(buf, quote_identifier(cte.ctename));
    if (cte.aliascolnames) {
      let first: boolean = true;
      let col: ListCell = null;
      appendStringInfoChar(buf, 40 /* '(' */);
      for (let col__state = { l: cte.aliascolnames, i: 0 } as ForEachState; col__state.l !== null && col__state.i < col__state.l.length ? (col = ListCell.at(col__state.l.elements, col__state.i), 1) : (col = null, 0); col__state.i++) {
        if (first) {
          first = false;
        } else {
          appendStringInfoString(buf, $(", "));
        }
        appendStringInfoString(buf, quote_identifier(col.ptr_value.sval));
      }
      appendStringInfoChar(buf, 41 /* ')' */);
    }
    appendStringInfoString(buf, $(" AS "));
    switch (cte.ctematerialized) {
      case CTEMaterializeDefault:
        break;
      case CTEMaterializeAlways:
        appendStringInfoString(buf, $("MATERIALIZED "));
        break;
      case CTEMaterializeNever:
        appendStringInfoString(buf, $("NOT MATERIALIZED "));
        break;
    }
    appendStringInfoChar(buf, 40 /* '(' */);
    if (context.prettyFlags & 0x2) {
      appendContextKeyword(context, $(""), 0, 0, 0);
    }
    get_query_def(cte.ctequery as any as Query, buf, context.namespaces, null, true, context.prettyFlags, context.wrapColumn, context.indentLevel);
    if (context.prettyFlags & 0x2) {
      appendContextKeyword(context, $(""), 0, 0, 0);
    }
    appendStringInfoChar(buf, 41 /* ')' */);
    if (cte.search_clause) {
      let first: boolean = true;
      let lc: ListCell = null;
      appendStringInfo(buf, " SEARCH %s FIRST BY ", cte.search_clause.search_breadth_first ? $("BREADTH") : $("DEPTH"));
      for (let lc__state = { l: cte.search_clause.search_col_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        if (first) {
          first = false;
        } else {
          appendStringInfoString(buf, $(", "));
        }
        appendStringInfoString(buf, quote_identifier(lc.ptr_value.sval));
      }
      appendStringInfo(buf, " SET %s", quote_identifier(cte.search_clause.search_seq_column));
    }
    if (cte.cycle_clause) {
      let first: boolean = true;
      let lc: ListCell = null;
      appendStringInfoString(buf, $(" CYCLE "));
      for (let lc__state = { l: cte.cycle_clause.cycle_col_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        if (first) {
          first = false;
        } else {
          appendStringInfoString(buf, $(", "));
        }
        appendStringInfoString(buf, quote_identifier(lc.ptr_value.sval));
      }
      appendStringInfo(buf, " SET %s", quote_identifier(cte.cycle_clause.cycle_mark_column));
      {
        const cmv: Const = cte.cycle_clause.cycle_mark_value as any as Const;
        const cmd: Const = cte.cycle_clause.cycle_mark_default as any as Const;
        if (!(cmv.consttype === BOOLOID && !cmv.constisnull && DatumGetBool(cmv.constvalue) === true && cmd.consttype === BOOLOID && !cmd.constisnull && DatumGetBool(cmd.constvalue) === false)) {
          appendStringInfoString(buf, $(" TO "));
          get_rule_expr(cte.cycle_clause.cycle_mark_value, context, false);
          appendStringInfoString(buf, $(" DEFAULT "));
          get_rule_expr(cte.cycle_clause.cycle_mark_default, context, false);
        }
      }
      appendStringInfo(buf, " USING %s", quote_identifier(cte.cycle_clause.cycle_path_column));
    }
    sep = $(", ");
  }
  if (context.prettyFlags & 0x2) {
    context.indentLevel -= PRETTYINDENT_STD;
    appendContextKeyword(context, $(""), 0, 0, 0);
  } else {
    appendStringInfoChar(buf, 32 /* ' ' */);
  }
}

/** get_select_query_def      - Parse back a SELECT parsetree */
export function get_select_query_def(query: Query, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  let force_colno: boolean = false;
  let l: ListCell = null;
  // Insert the WITH clause if given
  get_with_clause(query, context);
  // Subroutines may need to consult the SELECT targetlist and windowClause
  context.targetList = query.targetList;
  context.windowClause = query.windowClause;
  // If the Query node has a setOperations tree, then it's the top level of
  // a UNION/INTERSECT/EXCEPT query; only the WITH, ORDER BY and LIMIT
  // fields are interesting in the top query itself.
  if (query.setOperations) {
    get_setop_query(query.setOperations, query, context);
    // ORDER BY clauses must be simple in this case
    force_colno = true;
  } else {
    get_basic_select_query(query, context);
    force_colno = false;
  }
  // Add the ORDER BY clause if given
  if (query.sortClause !== null) {
    appendContextKeyword(context, $(" ORDER BY "), -PRETTYINDENT_STD, PRETTYINDENT_STD, 1);
    get_rule_orderby(query.sortClause, query.targetList, force_colno, context);
  }
  // Add the LIMIT/OFFSET clauses if given. If non-default options, use the
  // standard spelling of LIMIT.
  if (query.limitOffset !== null) {
    appendContextKeyword(context, $(" OFFSET "), -PRETTYINDENT_STD, PRETTYINDENT_STD, 0);
    get_rule_expr(query.limitOffset, context, false);
  }
  if (query.limitCount !== null) {
    if (query.limitOption === LIMIT_OPTION_WITH_TIES) {
      // The limitCount arg is a c_expr, so it needs parens. Simple
      // literals and function expressions would not need parens, but
      // unfortunately it's hard to tell if the expression will be
      // printed as a simple literal like 123 or as a typecast
      // expression, like '-123'::int4. The grammar accepts the former
      // without quoting, but not the latter.
      appendContextKeyword(context, $(" FETCH FIRST "), -PRETTYINDENT_STD, PRETTYINDENT_STD, 0);
      appendStringInfoChar(buf, 40 /* '(' */);
      get_rule_expr(query.limitCount, context, false);
      appendStringInfoChar(buf, 41 /* ')' */);
      appendStringInfoString(buf, $(" ROWS WITH TIES"));
    } else {
      appendContextKeyword(context, $(" LIMIT "), -PRETTYINDENT_STD, PRETTYINDENT_STD, 0);
      if (query.limitCount.type === T_Const && (query.limitCount as any as Const).constisnull) {
        appendStringInfoString(buf, $("ALL"));
      } else {
        get_rule_expr(query.limitCount, context, false);
      }
    }
  }
  // Add FOR [KEY] UPDATE/SHARE clauses if present
  if (query.hasForUpdate) {
    for (let l__state = { l: query.rowMarks, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const rc: RowMarkClause = l.ptr_value;
      // don't print implicit clauses
      if (rc.pushedDown) {
        continue;
      }
      appendContextKeyword(context, get_lock_clause_strength(rc.strength), -PRETTYINDENT_STD, PRETTYINDENT_STD, 0);
      appendStringInfo(buf, " OF %s", quote_identifier(get_rtable_name(rc.rti | 0, context)));
      if (rc.waitPolicy === LockWaitError) {
        appendStringInfoString(buf, $(" NOWAIT"));
      } else if (rc.waitPolicy === LockWaitSkip) {
        appendStringInfoString(buf, $(" SKIP LOCKED"));
      }
    }
  }
}

export function get_lock_clause_strength(strength: LockClauseStrength): Ptr {
  switch (strength) {
    case LCS_NONE:
      // we intentionally throw an error for LCS_NONE
      throw elog(21, $c, 6040, 'get_lock_clause_strength')("unrecognized LockClauseStrength %d", strength | 0);
      break;
    case LCS_FORKEYSHARE:
      return $(" FOR KEY SHARE");
    case LCS_FORSHARE:
      return $(" FOR SHARE");
    case LCS_FORNOKEYUPDATE:
      return $(" FOR NO KEY UPDATE");
    case LCS_FORUPDATE:
      return $(" FOR UPDATE");
  }
  return null; // keep compiler quiet
}

/**
 * Detect whether query looks like SELECT ... FROM VALUES(),
 * with no need to rename the output columns of the VALUES RTE.
 * If so, return the VALUES RTE.  Otherwise return NULL.
 */
export function get_simple_values_rte(query: Query, resultDesc: TupleDescData): RangeTblEntry {
  let result: RangeTblEntry = null;
  let lc: ListCell = null;
  // We want to detect a match even if the Query also contains OLD or NEW
  // rule RTEs.  So the idea is to scan the rtable and see if there is only
  // one inFromCl RTE that is a VALUES RTE.
  for (let lc__state = { l: query.rtable, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rte: RangeTblEntry = lc.ptr_value;
    if (rte.rtekind === RTE_VALUES && rte.inFromCl) {
      if (result) {
        return null; // multiple VALUES (probably not possible)
      }
      result = rte;
    } else if (rte.rtekind === RTE_RELATION && !rte.inFromCl) {
      continue;
    } else {
      // ignore rule entries
      return null; // something else -> not simple VALUES
    }
  }
  // We don't need to check the targetlist in any great detail, because
  // parser/analyze.c will never generate a "bare" VALUES RTE --- they only
  // appear inside auto-generated sub-queries with very restricted
  // structure.  However, DefineView might have modified the tlist by
  // injecting new column aliases, or we might have some other column
  // aliases forced by a resultDesc.  We can only simplify if the RTE's
  // column names match the names that get_target_list() would select.
  if (result) {
    let lcn: ListCell = null;
    let colno: number = 0;
    if (list_length(query.targetList) !== list_length(result.eref.colnames)) {
      return null; // this probably cannot happen
    }
    colno = 0;
    for (let lc__state = { l1: query.targetList, l2: result.eref.colnames, i: 0 } as ForBothState; (lc = lc__state.l1 !== null && lc__state.i < lc__state.l1.length ? ListCell.at(lc__state.l1.elements, lc__state.i) : null, lcn = lc__state.l2 !== null && lc__state.i < lc__state.l2.length ? ListCell.at(lc__state.l2.elements, lc__state.i) : null, lc !== null && lcn !== null); lc__state.i++) {
      const tle: TargetEntry = lc.ptr_value;
      const cname_: Ptr = lcn.ptr_value.sval;
      let colname: Ptr = null;
      if (tle.resjunk) {
        return null; // this probably cannot happen
      }
      // compute name that get_target_list would use for column
      colno++;
      if (resultDesc !== null && colno <= resultDesc.natts) {
        colname = TupleDescAttr(resultDesc, colno - 1).attname.data;
      } else {
        colname = tle.resname;
      }
      // does it match the VALUES RTE?
      if (colname === null || strcmp(colname, cname_) !== 0) {
        return null; // column name has been changed
      }
    }
  }
  return result;
}

export function get_basic_select_query(query: Query, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  let values_rte: RangeTblEntry = null;
  let sep: Ptr = null;
  let l: ListCell = null;
  if (context.prettyFlags & 0x2) {
    context.indentLevel += PRETTYINDENT_STD;
    appendStringInfoChar(buf, 32 /* ' ' */);
  }
  // If the query looks like SELECT * FROM (VALUES ...), then print just the
  // VALUES part.  This reverses what transformValuesClause() did at parse
  // time.
  values_rte = get_simple_values_rte(query, context.resultDesc);
  if (values_rte) {
    get_values_def(values_rte.values_lists, context);
    return;
  }
  // Build up the query string - first we say SELECT
  if (query.isReturn) {
    appendStringInfoString(buf, $("RETURN"));
  } else {
    appendStringInfoString(buf, $("SELECT"));
  }
  // Add the DISTINCT clause if given
  if (query.distinctClause !== null) {
    if (query.hasDistinctOn) {
      appendStringInfoString(buf, $(" DISTINCT ON ("));
      sep = $("");
      for (let l__state = { l: query.distinctClause, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        const srt: SortGroupClause = l.ptr_value;
        appendStringInfoString(buf, sep);
        get_rule_sortgroupclause(srt.tleSortGroupRef, query.targetList, false, context);
        sep = $(", ");
      }
      appendStringInfoChar(buf, 41 /* ')' */);
    } else {
      appendStringInfoString(buf, $(" DISTINCT"));
    }
  }
  // Then we tell what to select (the targetlist)
  get_target_list(query.targetList, context);
  // Add the FROM clause if needed
  get_from_clause(query, $(" FROM "), context);
  // Add the WHERE clause if given
  if (query.jointree.quals !== null) {
    appendContextKeyword(context, $(" WHERE "), -PRETTYINDENT_STD, PRETTYINDENT_STD, 1);
    get_rule_expr(query.jointree.quals, context, false);
  }
  // Add the GROUP BY clause if given
  if (query.groupClause !== null || query.groupingSets !== null) {
    let save_ingroupby: boolean = false;
    appendContextKeyword(context, $(" GROUP BY "), -PRETTYINDENT_STD, PRETTYINDENT_STD, 1);
    if (query.groupDistinct) {
      appendStringInfoString(buf, $("DISTINCT "));
    }
    save_ingroupby = context.inGroupBy;
    context.inGroupBy = true;
    if (query.groupingSets === null) {
      sep = $("");
      for (let l__state = { l: query.groupClause, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        const grp: SortGroupClause = l.ptr_value;
        appendStringInfoString(buf, sep);
        get_rule_sortgroupclause(grp.tleSortGroupRef, query.targetList, false, context);
        sep = $(", ");
      }
    } else {
      sep = $("");
      for (let l__state = { l: query.groupingSets, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        const grp: GroupingSet = l.ptr_value;
        appendStringInfoString(buf, sep);
        get_rule_groupingset(grp, query.targetList, true, context);
        sep = $(", ");
      }
    }
    context.inGroupBy = save_ingroupby;
  }
  // Add the HAVING clause if given
  if (query.havingQual !== null) {
    appendContextKeyword(context, $(" HAVING "), -PRETTYINDENT_STD, PRETTYINDENT_STD, 0);
    get_rule_expr(query.havingQual, context, false);
  }
  // Add the WINDOW clause if needed
  if (query.windowClause !== null) {
    get_rule_windowclause(query, context);
  }
}

/**
 * get_target_list      - Parse back a SELECT target list
 *
 * This is also used for RETURNING lists in INSERT/UPDATE/DELETE/MERGE.
 */
export function get_target_list(targetList: List, context: deparse_context): void {
  let $tmp: Ptr;
  const buf: StringInfoData = context.buf;
  let last_was_multiline: boolean = false;
  let sep: Ptr = null;
  let colno: number = 0;
  let l: ListCell = null;
  const targetbuf = new StringInfoData();
  // we use targetbuf to hold each TLE's text temporarily
  initStringInfo(targetbuf);
  sep = $(" ");
  colno = 0;
  for (let l__state = { l: targetList, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tle: TargetEntry = l.ptr_value;
    let colname: Ptr = null;
    let attname: Ptr = null;
    if (tle.resjunk) {
      continue;
    }
    // ignore junk entries
    appendStringInfoString(buf, sep);
    sep = $(", ");
    colno++;
    // Put the new field text into targetbuf so we can decide after we've
    // got it whether or not it needs to go on a new line.
    resetStringInfo(targetbuf);
    context.buf = targetbuf;
    // We special-case Var nodes rather than using get_rule_expr. This is
    // needed because get_rule_expr will display a whole-row Var as
    // "foo.*", which is the preferred notation in most contexts, but at
    // the top level of a SELECT list it's not right (the parser will
    // expand that notation into multiple columns, yielding behavior
    // different from a whole-row Var).  We need to call get_variable
    // directly so that we can tell it to do the right thing, and so that
    // we can get the attribute name which is the default AS label.
    if (tle.expr !== null && (tle.expr as any as Node).type === T_Var) {
      attname = get_variable(tle.expr as any as Var, 0, true, context);
    } else {
      get_rule_expr(tle.expr as any as Node, context, true);
      // When colNamesVisible is true, we should always show the
      // assigned column name explicitly.  Otherwise, show it only if
      // it's not FigureColname's fallback.
      attname = context.colNamesVisible ? null : $("?column?");
    }
    // Figure out what the result column should be called.  In the context
    // of a view, use the view's tuple descriptor (so as to pick up the
    // effects of any column RENAME that's been done on the view).
    // Otherwise, just use what we can find in the TLE.
    if (context.resultDesc !== null && colno <= context.resultDesc.natts) {
      colname = TupleDescAttr(context.resultDesc, colno - 1).attname.data;
    } else {
      colname = tle.resname;
    }
    // Show AS unless the column's name is correct as-is
    if (colname) { // resname could be NULL
      if (attname === null || strcmp(attname, colname) !== 0) {
        appendStringInfo(targetbuf, " AS %s", quote_identifier(colname));
      }
    }
    // Restore context's output buffer
    context.buf = buf;
    // Consider line-wrapping if enabled
    if ((context.prettyFlags & 0x2) !== 0 && context.wrapColumn >= 0) {
      let leading_nl_pos: number = 0;
      // Does the new field start with a new line?
      if (targetbuf.len > 0 && targetbuf.data.$i8(0) === 10 /* \xa */) {
        leading_nl_pos = 0;
      } else {
        leading_nl_pos = -1;
      }
      // If so, we shouldn't add anything
      if (leading_nl_pos >= 0) {
        // instead, remove any trailing spaces currently in buf
        removeStringInfoSpaces(buf);
      } else {
        let trailing_nl$: Mem = null, trailing_nl = 0;
        // Locate the start of the current line in the output buffer
        trailing_nl$ = memOf($tmp = strrchr(buf.data, 10 /* \xa */)), trailing_nl = offOf($tmp);
        if (trailing_nl$ === null) {
          trailing_nl$ = memOf($tmp = buf.data), trailing_nl = offOf($tmp);
        } else {
          trailing_nl++;
        }
        // Add a newline, plus some indentation, if the new field is
        // not the first and either the new field would cause an
        // overflow or the last field used more than one line.
        if (colno > 1 && (strlen(ptrTo(trailing_nl$, trailing_nl)) + targetbuf.len > context.wrapColumn || last_was_multiline)) {
          appendContextKeyword(context, $(""), -PRETTYINDENT_STD, PRETTYINDENT_STD, PRETTYINDENT_VAR);
        }
      }
      // Remember this field's multiline status for next iteration
      last_was_multiline = strchr(targetbuf.data.$add(leading_nl_pos + 1), 10 /* \xa */) !== null;
    }
    // Add the new field
    appendBinaryStringInfo(buf, targetbuf.data, targetbuf.len);
  }
  // clean up
  pfree(targetbuf.data);
}

export function get_returning_clause(query: Query, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  if (query.returningList) {
    let have_with: boolean = false;
    appendContextKeyword(context, $(" RETURNING"), -PRETTYINDENT_STD, PRETTYINDENT_STD, 1);
    // Add WITH (OLD/NEW) options, if they're not the defaults
    if (query.returningOldAlias !== null && strcmp(query.returningOldAlias, $("old")) !== 0) {
      appendStringInfo(buf, " WITH (OLD AS %s", quote_identifier(query.returningOldAlias));
      have_with = true;
    }
    if (query.returningNewAlias !== null && strcmp(query.returningNewAlias, $("new")) !== 0) {
      if (have_with) {
        appendStringInfo(buf, ", NEW AS %s", quote_identifier(query.returningNewAlias));
      } else {
        appendStringInfo(buf, " WITH (NEW AS %s", quote_identifier(query.returningNewAlias));
        have_with = true;
      }
    }
    if (have_with) {
      appendStringInfoChar(buf, 41 /* ')' */);
    }
    // Add the returning expressions themselves
    get_target_list(query.returningList, context);
  }
}

export function get_setop_query(setOp: Node, query: Query, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  let need_paren: boolean = false;
  // Guard against excessively long or deeply-nested queries
  CHECK_FOR_INTERRUPTS();
  check_stack_depth();
  if (setOp.type === T_RangeTblRef) {
    const rtr: RangeTblRef = setOp as any as RangeTblRef;
    const rte: RangeTblEntry = list_nth(query.rtable, rtr.rtindex - 1);
    const subquery: Query = rte.subquery;
    // We need parens if WITH, ORDER BY, FOR UPDATE, or LIMIT; see gram.y.
    // Also add parens if the leaf query contains its own set operations.
    // (That shouldn't happen unless one of the other clauses is also
    // present, see transformSetOperationTree; but let's be safe.)
    need_paren = subquery.cteList !== null || subquery.sortClause !== null || subquery.rowMarks !== null || subquery.limitOffset !== null || subquery.limitCount !== null || subquery.setOperations !== null;
    if (need_paren) {
      appendStringInfoChar(buf, 40 /* '(' */);
    }
    get_query_def(subquery, buf, context.namespaces, context.resultDesc, context.colNamesVisible, context.prettyFlags, context.wrapColumn, context.indentLevel);
    if (need_paren) {
      appendStringInfoChar(buf, 41 /* ')' */);
    }
  } else if (setOp.type === T_SetOperationStmt) {
    const op: SetOperationStmt = setOp as any as SetOperationStmt;
    let subindent: number = 0;
    let save_colnamesvisible: boolean = false;
    // We force parens when nesting two SetOperationStmts, except when the
    // lefthand input is another setop of the same kind.  Syntactically,
    // we could omit parens in rather more cases, but it seems best to use
    // parens to flag cases where the setop operator changes.  If we use
    // parens, we also increase the indentation level for the child query.
    //
    // There are some cases in which parens are needed around a leaf query
    // too, but those are more easily handled at the next level down (see
    // code above).
    if (op.larg.type === T_SetOperationStmt) {
      const lop: SetOperationStmt = op.larg as any as SetOperationStmt;
      if (op.op === lop.op && op.all === lop.all) {
        need_paren = false;
      } else {
        need_paren = true;
      }
    } else {
      need_paren = false;
    }
    if (need_paren) {
      appendStringInfoChar(buf, 40 /* '(' */);
      subindent = PRETTYINDENT_STD;
      appendContextKeyword(context, $(""), subindent, 0, 0);
    } else {
      subindent = 0;
    }
    get_setop_query(op.larg, query, context);
    if (need_paren) {
      appendContextKeyword(context, $(") "), -subindent, 0, 0);
    } else if (context.prettyFlags & 0x2) {
      appendContextKeyword(context, $(""), -subindent, 0, 0);
    } else {
      appendStringInfoChar(buf, 32 /* ' ' */);
    }
    switch (op.op) {
      case SETOP_UNION:
        appendStringInfoString(buf, $("UNION "));
        break;
      case SETOP_INTERSECT:
        appendStringInfoString(buf, $("INTERSECT "));
        break;
      case SETOP_EXCEPT:
        appendStringInfoString(buf, $("EXCEPT "));
        break;
      default:
        throw elog(21, $c, 6533, 'get_setop_query')("unrecognized set op: %d", op.op | 0);
    }
    if (op.all) {
      appendStringInfoString(buf, $("ALL "));
    }
    // Always parenthesize if RHS is another setop
    need_paren = op.rarg.type === T_SetOperationStmt;
    // The indentation code here is deliberately a bit different from that
    // for the lefthand input, because we want the line breaks in
    // different places.
    if (need_paren) {
      appendStringInfoChar(buf, 40 /* '(' */);
      subindent = PRETTYINDENT_STD;
    } else {
      subindent = 0;
    }
    appendContextKeyword(context, $(""), subindent, 0, 0);
    // The output column names of the RHS sub-select don't matter.
    save_colnamesvisible = context.colNamesVisible;
    context.colNamesVisible = false;
    get_setop_query(op.rarg, query, context);
    context.colNamesVisible = save_colnamesvisible;
    if (context.prettyFlags & 0x2) {
      context.indentLevel -= subindent;
    }
    if (need_paren) {
      appendContextKeyword(context, $(")"), 0, 0, 0);
    }
  } else {
    throw elog(21, $c, 6573, 'get_setop_query')("unrecognized node type: %d", setOp.type | 0);
  }
}

/**
 * Display a sort/group clause.
 *
 * Also returns the expression tree, so caller need not find it again.
 */
export function get_rule_sortgroupclause(ref: Index, tlist: List, force_colno: boolean, context: deparse_context): Node {
  const buf: StringInfoData = context.buf;
  let tle: TargetEntry = null;
  let expr: Node = null;
  tle = get_sortgroupref_tle(ref, tlist);
  expr = tle.expr as any as Node;
  // Use column-number form if requested by caller.  Otherwise, if
  // expression is a constant, force it to be dumped with an explicit cast
  // as decoration --- this is because a simple integer constant is
  // ambiguous (and will be misinterpreted by findTargetlistEntrySQL92()) if
  // we dump it without any decoration.  Similarly, if it's just a Var,
  // there is risk of misinterpretation if the column name is reassigned in
  // the SELECT list, so we may need to force table qualification.  And, if
  // it's anything more complex than a simple Var, then force extra parens
  // around it, to ensure it can't be misinterpreted as a cube() or rollup()
  // construct.
  if (force_colno) {
    appendStringInfo(buf, "%d", tle.resno);
  } else if (expr === null) {
  // do nothing, probably can't happen
  } else if (expr.type === T_Const) {
    get_const_expr(expr as any as Const, context, 1);
  } else if (expr.type === T_Var) {
    // Tell get_variable to check for name conflict
    const save_varinorderby: boolean = context.varInOrderBy;
    context.varInOrderBy = true;
    get_variable(expr as any as Var, 0, false, context);
    context.varInOrderBy = save_varinorderby;
  } else {
    // We must force parens for function-like expressions even if
    // PRETTY_PAREN is off, since those are the ones in danger of
    // misparsing. For other expressions we need to force them only if
    // PRETTY_PAREN is on, since otherwise the expression will output them
    // itself. (We can't skip the parens.)
    const need_paren: boolean = (context.prettyFlags & 0x1) !== 0 || expr.type === T_FuncExpr || expr.type === T_Aggref || expr.type === T_WindowFunc || expr.type === T_JsonConstructorExpr;
    if (need_paren) {
      appendStringInfoChar(context.buf, 40 /* '(' */);
    }
    get_rule_expr(expr, context, true);
    if (need_paren) {
      appendStringInfoChar(context.buf, 41 /* ')' */);
    }
  }
  return expr;
}

/** Display a GroupingSet */
export function get_rule_groupingset(gset: GroupingSet, targetlist: List, omit_parens: boolean, context: deparse_context): void {
  let l: ListCell = null;
  const buf: StringInfoData = context.buf;
  let omit_child_parens: boolean = true;
  let sep: Ptr = $("");
  switch (gset.kind) {
    case GROUPING_SET_EMPTY:
      appendStringInfoString(buf, $("()"));
      return;
    case GROUPING_SET_SIMPLE:
      {
        if (!omit_parens || list_length(gset.content) !== 1) {
          appendStringInfoChar(buf, 40 /* '(' */);
        }
        for (let l__state = { l: gset.content, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          const ref: Index = l.int_value >>> 0;
          appendStringInfoString(buf, sep);
          get_rule_sortgroupclause(ref, targetlist, false, context);
          sep = $(", ");
        }
        if (!omit_parens || list_length(gset.content) !== 1) {
          appendStringInfoChar(buf, 41 /* ')' */);
        }
      }
      return;
    case GROUPING_SET_ROLLUP:
      appendStringInfoString(buf, $("ROLLUP("));
      break;
    case GROUPING_SET_CUBE:
      appendStringInfoString(buf, $("CUBE("));
      break;
    case GROUPING_SET_SETS:
      appendStringInfoString(buf, $("GROUPING SETS ("));
      omit_child_parens = false;
      break;
  }
  for (let l__state = { l: gset.content, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    appendStringInfoString(buf, sep);
    get_rule_groupingset(l.ptr_value, targetlist, omit_child_parens, context);
    sep = $(", ");
  }
  appendStringInfoChar(buf, 41 /* ')' */);
}

/** Display an ORDER BY list. */
export function get_rule_orderby(orderList: List, targetList: List, force_colno: boolean, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  let sep: Ptr = null;
  let l: ListCell = null;
  sep = $("");
  for (let l__state = { l: orderList, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const srt: SortGroupClause = l.ptr_value;
    let sortexpr: Node = null;
    let sortcoltype: Oid = 0;
    let typentry: TypeCacheEntry = null;
    appendStringInfoString(buf, sep);
    sortexpr = get_rule_sortgroupclause(srt.tleSortGroupRef, targetList, force_colno, context);
    sortcoltype = exprType(sortexpr);
    // See whether operator is default < or > for datatype
    typentry = lookup_type_cache(sortcoltype, TYPECACHE_LT_OPR | TYPECACHE_GT_OPR);
    if (srt.sortop === typentry.lt_opr) {
      // ASC is default, so emit nothing for it
      if (srt.nulls_first) {
        appendStringInfoString(buf, $(" NULLS FIRST"));
      }
    } else if (srt.sortop === typentry.gt_opr) {
      appendStringInfoString(buf, $(" DESC"));
      // DESC defaults to NULLS FIRST
      if (!srt.nulls_first) {
        appendStringInfoString(buf, $(" NULLS LAST"));
      }
    } else {
      appendStringInfo(buf, " USING %s", generate_operator_name(srt.sortop, sortcoltype, sortcoltype));
      // be specific to eliminate ambiguity
      if (srt.nulls_first) {
        appendStringInfoString(buf, $(" NULLS FIRST"));
      } else {
        appendStringInfoString(buf, $(" NULLS LAST"));
      }
    }
    sep = $(", ");
  }
}

/**
 * Display a WINDOW clause.
 *
 * Note that the windowClause list might contain only anonymous window
 * specifications, in which case we should print nothing here.
 */
export function get_rule_windowclause(query: Query, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  let sep: Ptr = null;
  let l: ListCell = null;
  sep = null;
  for (let l__state = { l: query.windowClause, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const wc: WindowClause = l.ptr_value;
    if (wc.name === null) {
      continue;
    }
    // ignore anonymous windows
    if (sep === null) {
      appendContextKeyword(context, $(" WINDOW "), -PRETTYINDENT_STD, PRETTYINDENT_STD, 1);
    } else {
      appendStringInfoString(buf, sep);
    }
    appendStringInfo(buf, "%s AS ", quote_identifier(wc.name));
    get_rule_windowspec(wc, query.targetList, context);
    sep = $(", ");
  }
}

/** Display a window definition */
export function get_rule_windowspec(wc: WindowClause, targetList: List, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  let needspace: boolean = false;
  let sep: Ptr = null;
  let l: ListCell = null;
  appendStringInfoChar(buf, 40 /* '(' */);
  if (wc.refname) {
    appendStringInfoString(buf, quote_identifier(wc.refname));
    needspace = true;
  }
  // partition clauses are always inherited, so only print if no refname
  if (wc.partitionClause !== null && wc.refname === null) {
    if (needspace) {
      appendStringInfoChar(buf, 32 /* ' ' */);
    }
    appendStringInfoString(buf, $("PARTITION BY "));
    sep = $("");
    for (let l__state = { l: wc.partitionClause, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const grp: SortGroupClause = l.ptr_value;
      appendStringInfoString(buf, sep);
      get_rule_sortgroupclause(grp.tleSortGroupRef, targetList, false, context);
      sep = $(", ");
    }
    needspace = true;
  }
  // print ordering clause only if not inherited
  if (wc.orderClause !== null && !wc.copiedOrder) {
    if (needspace) {
      appendStringInfoChar(buf, 32 /* ' ' */);
    }
    appendStringInfoString(buf, $("ORDER BY "));
    get_rule_orderby(wc.orderClause, targetList, false, context);
    needspace = true;
  }
  // framing clause is never inherited, so print unless it's default
  if (wc.frameOptions & FRAMEOPTION_NONDEFAULT) {
    if (needspace) {
      appendStringInfoChar(buf, 32 /* ' ' */);
    }
    get_window_frame_options(wc.frameOptions, wc.startOffset, wc.endOffset, context);
  }
  appendStringInfoChar(buf, 41 /* ')' */);
}

/** Append the description of a window's framing options to context->buf */
export function get_window_frame_options(frameOptions: number, startOffset: Node, endOffset: Node, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  if (frameOptions & FRAMEOPTION_NONDEFAULT) {
    if (frameOptions & FRAMEOPTION_RANGE) {
      appendStringInfoString(buf, $("RANGE "));
    } else if (frameOptions & FRAMEOPTION_ROWS) {
      appendStringInfoString(buf, $("ROWS "));
    } else if (frameOptions & FRAMEOPTION_GROUPS) {
      appendStringInfoString(buf, $("GROUPS "));
    } else {
    }
    if (frameOptions & FRAMEOPTION_BETWEEN) {
      appendStringInfoString(buf, $("BETWEEN "));
    }
    if (frameOptions & FRAMEOPTION_START_UNBOUNDED_PRECEDING) {
      appendStringInfoString(buf, $("UNBOUNDED PRECEDING "));
    } else if (frameOptions & FRAMEOPTION_START_CURRENT_ROW) {
      appendStringInfoString(buf, $("CURRENT ROW "));
    } else if (frameOptions & FRAMEOPTION_START_OFFSET) {
      get_rule_expr(startOffset, context, false);
      if (frameOptions & FRAMEOPTION_START_OFFSET_PRECEDING) {
        appendStringInfoString(buf, $(" PRECEDING "));
      } else if (frameOptions & FRAMEOPTION_START_OFFSET_FOLLOWING) {
        appendStringInfoString(buf, $(" FOLLOWING "));
      } else {
      }
    } else {
    }
    if (frameOptions & FRAMEOPTION_BETWEEN) {
      appendStringInfoString(buf, $("AND "));
      if (frameOptions & FRAMEOPTION_END_UNBOUNDED_FOLLOWING) {
        appendStringInfoString(buf, $("UNBOUNDED FOLLOWING "));
      } else if (frameOptions & FRAMEOPTION_END_CURRENT_ROW) {
        appendStringInfoString(buf, $("CURRENT ROW "));
      } else if (frameOptions & FRAMEOPTION_END_OFFSET) {
        get_rule_expr(endOffset, context, false);
        if (frameOptions & FRAMEOPTION_END_OFFSET_PRECEDING) {
          appendStringInfoString(buf, $(" PRECEDING "));
        } else if (frameOptions & FRAMEOPTION_END_OFFSET_FOLLOWING) {
          appendStringInfoString(buf, $(" FOLLOWING "));
        } else {
        }
      } else {
      }
    }
    if (frameOptions & FRAMEOPTION_EXCLUDE_CURRENT_ROW) {
      appendStringInfoString(buf, $("EXCLUDE CURRENT ROW "));
    } else if (frameOptions & FRAMEOPTION_EXCLUDE_GROUP) {
      appendStringInfoString(buf, $("EXCLUDE GROUP "));
    } else if (frameOptions & FRAMEOPTION_EXCLUDE_TIES) {
      appendStringInfoString(buf, $("EXCLUDE TIES "));
    }
    // we will now have a trailing space; remove it
    buf.data.$put(--buf.len, 0 /* \x0 */);
  }
}

/** Return the description of a window's framing options as a palloc'd string */
export function get_window_frame_options_for_explain(frameOptions: number, startOffset: Node, endOffset: Node, dpcontext: List, forceprefix: boolean): Ptr {
  const buf = new StringInfoData();
  initStringInfo(buf);
  const context = new deparse_context();
  context.buf = buf;
  context.namespaces = dpcontext;
  context.resultDesc = null;
  context.targetList = null;
  context.windowClause = null;
  context.varprefix = forceprefix;
  context.prettyFlags = 0;
  context.wrapColumn = WRAP_COLUMN_DEFAULT;
  context.indentLevel = 0;
  context.colNamesVisible = true;
  context.inGroupBy = false;
  context.varInOrderBy = false;
  context.appendparents = null;
  get_window_frame_options(frameOptions, startOffset, endOffset, context);
  return buf.data;
}

/** get_insert_query_def      - Parse back an INSERT parsetree */
export function get_insert_query_def(query: Query, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  let select_rte: RangeTblEntry = null;
  let values_rte: RangeTblEntry = null;
  let rte: RangeTblEntry = null;
  let sep: Ptr = null;
  let l: ListCell = null;
  let strippedexprs: List = null;
  // Insert the WITH clause if given
  get_with_clause(query, context);
  // If it's an INSERT ... SELECT or multi-row VALUES, there will be a
  // single RTE for the SELECT or VALUES.  Plain VALUES has neither.
  for (let l__state = { l: query.rtable, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    rte = l.ptr_value;
    if (rte.rtekind === RTE_SUBQUERY) {
      if (select_rte) {
        throw elog(21, $c, 6985, 'get_insert_query_def')("too many subquery RTEs in INSERT");
      }
      select_rte = rte;
    }
    if (rte.rtekind === RTE_VALUES) {
      if (values_rte) {
        throw elog(21, $c, 6992, 'get_insert_query_def')("too many values RTEs in INSERT");
      }
      values_rte = rte;
    }
  }
  if (select_rte !== null && values_rte !== null) {
    throw elog(21, $c, 6997, 'get_insert_query_def')("both subquery and values RTEs in INSERT");
  }
  // Start the query with INSERT INTO relname
  rte = list_nth(query.rtable, query.resultRelation - 1);
  if (context.prettyFlags & 0x2) {
    context.indentLevel += PRETTYINDENT_STD;
    appendStringInfoChar(buf, 32 /* ' ' */);
  }
  appendStringInfo(buf, "INSERT INTO %s", generate_relation_name(rte.relid, null));
  // Print the relation alias, if needed; INSERT requires explicit AS
  get_rte_alias(rte, query.resultRelation, true, context);
  // always want a space here
  appendStringInfoChar(buf, 32 /* ' ' */);
  // Add the insert-column-names list.  Any indirection decoration needed on
  // the column names can be inferred from the top targetlist.
  strippedexprs = null;
  sep = $("");
  if (query.targetList) {
    appendStringInfoChar(buf, 40 /* '(' */);
  }
  for (let l__state = { l: query.targetList, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tle: TargetEntry = l.ptr_value;
    if (tle.resjunk) {
      continue;
    }
    // ignore junk entries
    appendStringInfoString(buf, sep);
    sep = $(", ");
    // Put out name of target column; look in the catalogs, not at
    // tle->resname, since resname will fail to track RENAME.
    appendStringInfoString(buf, quote_identifier(get_attname(rte.relid, tle.resno, false)));
    // Print any indirection needed (subfields or subscripts), and strip
    // off the top-level nodes representing the indirection assignments.
    // Add the stripped expressions to strippedexprs.  (If it's a
    // single-VALUES statement, the stripped expressions are the VALUES to
    // print below.  Otherwise they're just Vars and not really
    // interesting.)
    strippedexprs = lappend(strippedexprs, processIndirection(tle.expr as any as Node, context));
  }
  if (query.targetList) {
    appendStringInfoString(buf, $(") "));
  }
  if (query.override) {
    if (query.override === OVERRIDING_SYSTEM_VALUE) {
      appendStringInfoString(buf, $("OVERRIDING SYSTEM VALUE "));
    } else if (query.override === OVERRIDING_USER_VALUE) {
      appendStringInfoString(buf, $("OVERRIDING USER VALUE "));
    }
  }
  if (select_rte) {
    // Add the SELECT
    get_query_def(select_rte.subquery, buf, context.namespaces, null, false, context.prettyFlags, context.wrapColumn, context.indentLevel);
  } else if (values_rte) {
    // Add the multi-VALUES expression lists
    get_values_def(values_rte.values_lists, context);
  } else if (strippedexprs) {
    // Add the single-VALUES expression list
    appendContextKeyword(context, $("VALUES ("), -PRETTYINDENT_STD, PRETTYINDENT_STD, 2);
    get_rule_list_toplevel(strippedexprs, context, false);
    appendStringInfoChar(buf, 41 /* ')' */);
  } else {
    // No expressions, so it must be DEFAULT VALUES
    appendStringInfoString(buf, $("DEFAULT VALUES"));
  }
  // Add ON CONFLICT if present
  if (query.onConflict) {
    const confl: OnConflictExpr = query.onConflict;
    appendStringInfoString(buf, $(" ON CONFLICT"));
    if (confl.arbiterElems) {
      // Add the single-VALUES expression list
      appendStringInfoChar(buf, 40 /* '(' */);
      get_rule_expr(confl.arbiterElems as any as Node, context, false);
      appendStringInfoChar(buf, 41 /* ')' */);
      // Add a WHERE clause (for partial indexes) if given
      if (confl.arbiterWhere !== null) {
        let save_varprefix: boolean = false;
        // Force non-prefixing of Vars, since parser assumes that they
        // belong to target relation.  WHERE clause does not use
        // InferenceElem, so this is separately required.
        save_varprefix = context.varprefix;
        context.varprefix = false;
        appendContextKeyword(context, $(" WHERE "), -PRETTYINDENT_STD, PRETTYINDENT_STD, 1);
        get_rule_expr(confl.arbiterWhere, context, false);
        context.varprefix = save_varprefix;
      }
    } else if (confl.constraint !== 0) {
      const constraint: Ptr = get_constraint_name(confl.constraint);
      if (constraint === null) {
        throw elog(21, $c, 7135, 'get_insert_query_def')("cache lookup failed for constraint %u", confl.constraint);
      }
      appendStringInfo(buf, " ON CONSTRAINT %s", quote_identifier(constraint));
    }
    if (confl.action === ONCONFLICT_NOTHING) {
      appendStringInfoString(buf, $(" DO NOTHING"));
    } else if (confl.action === ONCONFLICT_UPDATE) {
      appendStringInfoString(buf, $(" DO UPDATE SET "));
      // Deparse targetlist
      get_update_query_targetlist_def(query, confl.onConflictSet, context, rte);
      // Add a WHERE clause if given
      if (confl.onConflictWhere !== null) {
        appendContextKeyword(context, $(" WHERE "), -PRETTYINDENT_STD, PRETTYINDENT_STD, 1);
        get_rule_expr(confl.onConflictWhere, context, false);
      }
    } else {
      appendStringInfoString(buf, $(" DO SELECT"));
      // Add FOR [KEY] UPDATE/SHARE clause if present
      if (confl.lockStrength !== LCS_NONE) {
        appendStringInfoString(buf, get_lock_clause_strength(confl.lockStrength));
      }
      // Add a WHERE clause if given
      if (confl.onConflictWhere !== null) {
        appendContextKeyword(context, $(" WHERE "), -PRETTYINDENT_STD, PRETTYINDENT_STD, 1);
        get_rule_expr(confl.onConflictWhere, context, false);
      }
    }
  }
  // Add RETURNING if present
  if (query.returningList) {
    get_returning_clause(query, context);
  }
}

/** get_update_query_def      - Parse back an UPDATE parsetree */
export function get_update_query_def(query: Query, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  let rte: RangeTblEntry = null;
  // Insert the WITH clause if given
  get_with_clause(query, context);
  // Start the query with UPDATE relname SET
  rte = list_nth(query.rtable, query.resultRelation - 1);
  if (context.prettyFlags & 0x2) {
    appendStringInfoChar(buf, 32 /* ' ' */);
    context.indentLevel += PRETTYINDENT_STD;
  }
  appendStringInfo(buf, "UPDATE %s%s", rte.inh ? $("") : $("ONLY "), generate_relation_name(rte.relid, null));
  // Print the relation alias, if needed.  Always write AS, since a bare
  // alias named "set" would be read as the SET keyword.
  get_rte_alias(rte, query.resultRelation, true, context);
  appendStringInfoString(buf, $(" SET "));
  // Deparse targetlist
  get_update_query_targetlist_def(query, query.targetList, context, rte);
  // Add the FROM clause if needed
  get_from_clause(query, $(" FROM "), context);
  // Add a WHERE clause if given
  if (query.jointree.quals !== null) {
    appendContextKeyword(context, $(" WHERE "), -PRETTYINDENT_STD, PRETTYINDENT_STD, 1);
    get_rule_expr(query.jointree.quals, context, false);
  }
  // Add RETURNING if present
  if (query.returningList) {
    get_returning_clause(query, context);
  }
}

/** get_update_query_targetlist_def      - Parse back an UPDATE targetlist */
export function get_update_query_targetlist_def(query: Query, targetList: List, context: deparse_context, rte: RangeTblEntry): void {
  const buf: StringInfoData = context.buf;
  let l: ListCell = null;
  let next_ma_cell: ListCell = null;
  let remaining_ma_columns: number = 0;
  let sep: Ptr = null;
  let cur_ma_sublink: SubLink = null;
  let ma_sublinks: List = null;
  // Prepare to deal with MULTIEXPR assignments: collect the source SubLinks
  // into a list.  We expect them to appear, in ID order, in resjunk tlist
  // entries.
  ma_sublinks = null;
  if (query.hasSubLinks) { // else there can't be any
    for (let l__state = { l: targetList, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const tle: TargetEntry = l.ptr_value;
      if (tle.resjunk && (tle.expr as any as Node).type === T_SubLink) {
        const sl: SubLink = tle.expr as any as SubLink;
        if (sl.subLinkType === MULTIEXPR_SUBLINK) {
          ma_sublinks = lappend(ma_sublinks, sl);
        }
      }
    }
  }
  next_ma_cell = list_head(ma_sublinks);
  cur_ma_sublink = null;
  remaining_ma_columns = 0;
  // Add the comma separated list of 'attname = value'
  sep = $("");
  for (let l__state = { l: targetList, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tle: TargetEntry = l.ptr_value;
    let expr: Node = null;
    if (tle.resjunk) {
      continue;
    }
    // ignore junk entries
    // Emit separator (OK whether we're in multiassignment or not)
    appendStringInfoString(buf, sep);
    sep = $(", ");
    // Check to see if we're starting a multiassignment group: if so,
    // output a left paren.
    if (next_ma_cell !== null && cur_ma_sublink === null) {
      // We must dig down into the expr to see if it's a PARAM_MULTIEXPR
      // Param.  That could be buried under FieldStores and
      // SubscriptingRefs and CoerceToDomains (cf processIndirection()),
      // and underneath those there could be an implicit type coercion.
      // Because we would ignore implicit type coercions anyway, we
      // don't need to be as careful as processIndirection() is about
      // descending past implicit CoerceToDomains.
      expr = tle.expr as any as Node;
      while (expr) {
        if (expr.type === T_FieldStore) {
          const fstore: FieldStore = expr as any as FieldStore;
          expr = list_nth_cell(fstore.newvals, 0).ptr_value;
        } else if (expr.type === T_SubscriptingRef) {
          const sbsref: SubscriptingRef = expr as any as SubscriptingRef;
          if (sbsref.refassgnexpr === null) {
            break;
          }
          expr = sbsref.refassgnexpr as any as Node;
        } else if (expr.type === T_CoerceToDomain) {
          const cdomain: CoerceToDomain = expr as any as CoerceToDomain;
          if (cdomain.coercionformat !== COERCE_IMPLICIT_CAST) {
            break;
          }
          expr = cdomain.arg as any as Node;
        } else {
          break;
        }
      }
      expr = strip_implicit_coercions(expr);
      if (expr !== null && expr.type === T_Param && (expr as any as Param).paramkind === PARAM_MULTIEXPR) {
        cur_ma_sublink = next_ma_cell.ptr_value;
        next_ma_cell = lnext(ma_sublinks, next_ma_cell);
        remaining_ma_columns = count_nonjunk_tlist_entries((cur_ma_sublink.subselect as any as Query).targetList);
        appendStringInfoChar(buf, 40 /* '(' */);
      }
    }
    // Put out name of target column; look in the catalogs, not at
    // tle->resname, since resname will fail to track RENAME.
    appendStringInfoString(buf, quote_identifier(get_attname(rte.relid, tle.resno, false)));
    // Print any indirection needed (subfields or subscripts), and strip
    // off the top-level nodes representing the indirection assignments.
    expr = processIndirection(tle.expr as any as Node, context);
    // If we're in a multiassignment, skip printing anything more, unless
    // this is the last column; in which case, what we print should be the
    // sublink, not the Param.
    if (cur_ma_sublink !== null) {
      if (--remaining_ma_columns > 0) {
        continue;
      }
      // not the last column of multiassignment
      appendStringInfoChar(buf, 41 /* ')' */);
      expr = cur_ma_sublink as any as Node;
      cur_ma_sublink = null;
    }
    appendStringInfoString(buf, $(" = "));
    get_rule_expr(expr, context, false);
  }
}

/** get_delete_query_def      - Parse back a DELETE parsetree */
export function get_delete_query_def(query: Query, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  let rte: RangeTblEntry = null;
  // Insert the WITH clause if given
  get_with_clause(query, context);
  // Start the query with DELETE FROM relname
  rte = list_nth(query.rtable, query.resultRelation - 1);
  if (context.prettyFlags & 0x2) {
    appendStringInfoChar(buf, 32 /* ' ' */);
    context.indentLevel += PRETTYINDENT_STD;
  }
  appendStringInfo(buf, "DELETE FROM %s%s", rte.inh ? $("") : $("ONLY "), generate_relation_name(rte.relid, null));
  // Print the relation alias, if needed.  Always write AS, since a bare
  // alias named "set" would be read as the SET keyword.
  get_rte_alias(rte, query.resultRelation, true, context);
  // Add the USING clause if given
  get_from_clause(query, $(" USING "), context);
  // Add a WHERE clause if given
  if (query.jointree.quals !== null) {
    appendContextKeyword(context, $(" WHERE "), -PRETTYINDENT_STD, PRETTYINDENT_STD, 1);
    get_rule_expr(query.jointree.quals, context, false);
  }
  // Add RETURNING if present
  if (query.returningList) {
    get_returning_clause(query, context);
  }
}

/** get_merge_query_def        - Parse back a MERGE parsetree */
export function get_merge_query_def(query: Query, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  let rte: RangeTblEntry = null;
  let lc: ListCell = null;
  let haveNotMatchedBySource: boolean = false;
  // Insert the WITH clause if given
  get_with_clause(query, context);
  // Start the query with MERGE INTO relname
  rte = list_nth(query.rtable, query.resultRelation - 1);
  if (context.prettyFlags & 0x2) {
    appendStringInfoChar(buf, 32 /* ' ' */);
    context.indentLevel += PRETTYINDENT_STD;
  }
  appendStringInfo(buf, "MERGE INTO %s%s", rte.inh ? $("") : $("ONLY "), generate_relation_name(rte.relid, null));
  // Print the relation alias, if needed.  Always write AS, since a bare
  // alias named "set" would be read as the SET keyword.
  get_rte_alias(rte, query.resultRelation, true, context);
  // Print the source relation and join clause
  get_from_clause(query, $(" USING "), context);
  appendContextKeyword(context, $(" ON "), -PRETTYINDENT_STD, PRETTYINDENT_STD, 2);
  get_rule_expr(query.mergeJoinCondition, context, false);
  // Test for any NOT MATCHED BY SOURCE actions.  If there are none, then
  // any NOT MATCHED BY TARGET actions are output as "WHEN NOT MATCHED", per
  // SQL standard.  Otherwise, we have a non-SQL-standard query, so output
  // "BY SOURCE" / "BY TARGET" qualifiers for all NOT MATCHED actions, to be
  // more explicit.
  haveNotMatchedBySource = false;
  for (let lc__state = { l: query.mergeActionList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const action: MergeAction = lc.ptr_value;
    if (action.matchKind === MERGE_WHEN_NOT_MATCHED_BY_SOURCE) {
      haveNotMatchedBySource = true;
      break;
    }
  }
  // Print each merge action
  for (let lc__state = { l: query.mergeActionList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const action: MergeAction = lc.ptr_value;
    appendContextKeyword(context, $(" WHEN "), -PRETTYINDENT_STD, PRETTYINDENT_STD, 2);
    switch (action.matchKind) {
      case MERGE_WHEN_MATCHED:
        appendStringInfoString(buf, $("MATCHED"));
        break;
      case MERGE_WHEN_NOT_MATCHED_BY_SOURCE:
        appendStringInfoString(buf, $("NOT MATCHED BY SOURCE"));
        break;
      case MERGE_WHEN_NOT_MATCHED_BY_TARGET:
        if (haveNotMatchedBySource) {
          appendStringInfoString(buf, $("NOT MATCHED BY TARGET"));
        } else {
          appendStringInfoString(buf, $("NOT MATCHED"));
        }
        break;
      default:
        throw elog(21, $c, 7524, 'get_merge_query_def')("unrecognized matchKind: %d", action.matchKind | 0);
    }
    if (action.qual) {
      appendContextKeyword(context, $(" AND "), -PRETTYINDENT_STD, PRETTYINDENT_STD, 3);
      get_rule_expr(action.qual, context, false);
    }
    appendContextKeyword(context, $(" THEN "), -PRETTYINDENT_STD, PRETTYINDENT_STD, 3);
    if (action.commandType === CMD_INSERT) {
      // This generally matches get_insert_query_def()
      let strippedexprs: List = null;
      let sep: Ptr = $("");
      let lc2: ListCell = null;
      appendStringInfoString(buf, $("INSERT"));
      if (action.targetList) {
        appendStringInfoString(buf, $(" ("));
      }
      for (let lc2__state = { l: action.targetList, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
        const tle: TargetEntry = lc2.ptr_value;
        appendStringInfoString(buf, sep);
        sep = $(", ");
        appendStringInfoString(buf, quote_identifier(get_attname(rte.relid, tle.resno, false)));
        strippedexprs = lappend(strippedexprs, processIndirection(tle.expr as any as Node, context));
      }
      if (action.targetList) {
        appendStringInfoChar(buf, 41 /* ')' */);
      }
      if (action.override) {
        if (action.override === OVERRIDING_SYSTEM_VALUE) {
          appendStringInfoString(buf, $(" OVERRIDING SYSTEM VALUE"));
        } else if (action.override === OVERRIDING_USER_VALUE) {
          appendStringInfoString(buf, $(" OVERRIDING USER VALUE"));
        }
      }
      if (strippedexprs) {
        appendContextKeyword(context, $(" VALUES ("), -PRETTYINDENT_STD, PRETTYINDENT_STD, 4);
        get_rule_list_toplevel(strippedexprs, context, false);
        appendStringInfoChar(buf, 41 /* ')' */);
      } else {
        appendStringInfoString(buf, $(" DEFAULT VALUES"));
      }
    } else if (action.commandType === CMD_UPDATE) {
      appendStringInfoString(buf, $("UPDATE SET "));
      get_update_query_targetlist_def(query, action.targetList, context, rte);
    } else if (action.commandType === CMD_DELETE) {
      appendStringInfoString(buf, $("DELETE"));
    } else if (action.commandType === CMD_NOTHING) {
      appendStringInfoString(buf, $("DO NOTHING"));
    }
  }
  // Add RETURNING if present
  if (query.returningList) {
    get_returning_clause(query, context);
  }
}

/** get_utility_query_def      - Parse back a UTILITY parsetree */
export function get_utility_query_def(query: Query, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  if (query.utilityStmt !== null && query.utilityStmt.type === T_NotifyStmt) {
    const stmt: NotifyStmt = query.utilityStmt as any as NotifyStmt;
    appendContextKeyword(context, $(""), 0, PRETTYINDENT_STD, 1);
    appendStringInfo(buf, "NOTIFY %s", quote_identifier(stmt.conditionname));
    if (stmt.payload) {
      appendStringInfoString(buf, $(", "));
      simple_quote_literal(buf, stmt.payload);
    }
  } else {
    // Currently only NOTIFY utility commands can appear in rules
    throw elog(21, $c, 7630, 'get_utility_query_def')("unexpected utility statement type");
  }
}

/**
 * Display a Var appropriately.
 *
 * In some cases (currently only when recursing into an unnamed join)
 * the Var's varlevelsup has to be interpreted with respect to a context
 * above the current one; levelsup indicates the offset.
 *
 * If istoplevel is true, the Var is at the top level of a SELECT's
 * targetlist, which means we need special treatment of whole-row Vars.
 * Instead of the normal "tab.*", we'll print "tab.*::typename", which is a
 * dirty hack to prevent "tab.*" from being expanded into multiple columns.
 * (The parser will strip the useless coercion, so no inefficiency is added in
 * dump and reload.)  We used to print just "tab" in such cases, but that is
 * ambiguous and will yield the wrong result if "tab" is also a plain column
 * name in the query.
 *
 * Returns the attname of the Var, or NULL if the Var has no attname (because
 * it is a whole-row Var or a subplan output reference).
 */
export function get_variable(var_: Var, levelsup: number, istoplevel: boolean, context: deparse_context): Ptr {
  const buf: StringInfoData = context.buf;
  let rte: RangeTblEntry = null;
  let attnum: AttrNumber = 0;
  let netlevelsup: number = 0;
  let dpns: deparse_namespace = null;
  let varno: number = 0;
  let varattno: AttrNumber = 0;
  let colinfo: deparse_columns = null;
  let refname: Ptr = null;
  let attname: Ptr = null;
  let need_prefix: boolean = false;
  // Find appropriate nesting depth
  netlevelsup = (var_.varlevelsup + (levelsup >>> 0)) >>> 0 | 0;
  if (netlevelsup >= list_length(context.namespaces)) {
    throw elog(21, $c, 7671, 'get_variable')("bogus varlevelsup: %d offset %d", var_.varlevelsup, levelsup);
  }
  dpns = list_nth(context.namespaces, netlevelsup);
  // If we have a syntactic referent for the Var, and we're working from a
  // parse tree, prefer to use the syntactic referent.  Otherwise, fall back
  // on the semantic referent.  (Forcing use of the semantic referent when
  // printing plan trees is a design choice that's perhaps more motivated by
  // backwards compatibility than anything else.  But it does have the
  // advantage of making plans more explicit.)
  if (var_.varnosyn > 0 && dpns.plan === null) {
    varno = var_.varnosyn | 0;
    varattno = var_.varattnosyn;
  } else {
    varno = var_.varno;
    varattno = var_.varattno;
  }
  // Try to find the relevant RTE in this rtable.  In a plan tree, it's
  // likely that varno is OUTER_VAR or INNER_VAR, in which case we must dig
  // down into the subplans, or INDEX_VAR, which is resolved similarly. Also
  // find the aliases previously assigned for this RTE.
  if (varno >= 1 && varno <= list_length(dpns.rtable)) {
    // We might have been asked to map child Vars to some parent relation.
    if (context.appendparents !== null && dpns.appendrels !== null) {
      let pvarno: number = varno;
      let pvarattno: AttrNumber = varattno;
      let appinfo: AppendRelInfo = dpns.appendrels[pvarno];
      let found: boolean = false;
      // Only map up to inheritance parents, not UNION ALL appendrels
      while (appinfo !== null && list_nth(dpns.rtable, (appinfo.parent_relid - 1) >>> 0 | 0).rtekind === RTE_RELATION) {
        found = false;
        if (pvarattno > 0) {
          // system columns stay as-is
          if (pvarattno > appinfo.num_child_cols) {
            break;
          }
          // safety check
          pvarattno = appinfo.parent_colnos[pvarattno - 1];
          if (pvarattno === 0) {
            break;
          }
          // Var is local to child
        }
        pvarno = appinfo.parent_relid | 0;
        found = true;
        // If the parent is itself a child, continue up.
        appinfo = dpns.appendrels[pvarno];
      }
      // If we found an ancestral rel, and that rel is included in
      // appendparents, print that column not the original one.
      if (found && bms_is_member(pvarno, context.appendparents)) {
        varno = pvarno;
        varattno = pvarattno;
      }
    }
    rte = list_nth(dpns.rtable, varno - 1);
    // might be returning old/new column value
    if (var_.varreturningtype === VAR_RETURNING_OLD) {
      refname = dpns.ret_old_alias;
    } else if (var_.varreturningtype === VAR_RETURNING_NEW) {
      refname = dpns.ret_new_alias;
    } else {
      refname = list_nth(dpns.rtable_names, varno - 1);
    }
    colinfo = list_nth(dpns.rtable_columns, varno - 1);
    attnum = varattno;
  } else {
    resolve_special_varno(var_ as any as Node, context, get_special_variable, null);
    return null;
  }
  // The planner will sometimes emit Vars referencing resjunk elements of a
  // subquery's target list (this is currently only possible if it chooses
  // to generate a "physical tlist" for a SubqueryScan or CteScan node).
  // Although we prefer to print subquery-referencing Vars using the
  // subquery's alias, that's not possible for resjunk items since they have
  // no alias.  So in that case, drill down to the subplan and print the
  // contents of the referenced tlist item.  This works because in a plan
  // tree, such Vars can only occur in a SubqueryScan or CteScan node, and
  // we'll have set dpns->inner_plan to reference the child plan node.
  if ((rte.rtekind === RTE_SUBQUERY || rte.rtekind === RTE_CTE) && attnum > list_length(rte.eref.colnames) && dpns.inner_plan !== null) {
    let tle: TargetEntry = null;
    tle = get_tle_by_resno(dpns.inner_tlist, attnum);
    if (tle === null) {
      throw elog(21, $c, 7787, 'get_variable')("invalid attnum %d for relation \"%s\"", attnum, rte.eref.aliasname);
    }
    const save_dpns = new deparse_namespace();
    push_child_plan(dpns, dpns.inner_plan, save_dpns);
    // Force parentheses because our caller probably assumed a Var is a
    // simple expression.
    if ((tle.expr as any as Node).type !== T_Var) {
      appendStringInfoChar(buf, 40 /* '(' */);
    }
    get_rule_expr(tle.expr as any as Node, context, true);
    if ((tle.expr as any as Node).type !== T_Var) {
      appendStringInfoChar(buf, 41 /* ')' */);
    }
    pop_child_plan(dpns, save_dpns);
    return null;
  }
  // If it's an unnamed join, look at the expansion of the alias variable.
  // If it's a simple reference to one of the input vars, then recursively
  // print the name of that var instead.  When it's not a simple reference,
  // we have to just print the unqualified join column name.  (This can only
  // happen with "dangerous" merged columns in a JOIN USING; we took pains
  // previously to make the unqualified column name unique in such cases.)
  //
  // This wouldn't work in decompiling plan trees, because we don't store
  // joinaliasvars lists after planning; but a plan tree should never
  // contain a join alias variable.
  if (rte.rtekind === RTE_JOIN && rte.alias === null) {
    if (rte.joinaliasvars === null) {
      throw elog(21, $c, 7822, 'get_variable')("cannot decompile join alias var in plan tree");
    }
    if (attnum > 0) {
      let aliasvar: Var = null;
      aliasvar = list_nth(rte.joinaliasvars, attnum - 1);
      // we intentionally don't strip implicit coercions here
      if (aliasvar !== null && (aliasvar as any as Node).type === T_Var) {
        return get_variable(aliasvar, (var_.varlevelsup + (levelsup >>> 0)) >>> 0 | 0, istoplevel, context);
      }
    }
    // Unnamed join has no refname.  (Note: since it's unnamed, there is
    // no way the user could have referenced it to create a whole-row Var
    // for it.  So we don't have to cover that case below.)
  }
  if (attnum === InvalidAttrNumber) {
    attname = null;
  } else if (attnum > 0) {
    // Get column name to use from the colinfo struct
    if (attnum > colinfo.num_cols) {
      throw elog(21, $c, 7850, 'get_variable')("invalid attnum %d for relation \"%s\"", attnum, rte.eref.aliasname);
    }
    attname = colinfo.colnames[attnum - 1];
    // If we find a Var referencing a dropped column, it seems better to
    // print something (anything) than to fail.  In general this should
    // not happen, but it used to be possible for some cases involving
    // functions returning named composite types, and perhaps there are
    // still bugs out there.
    if (attname === null) {
      attname = $("?dropped?column?");
    }
  } else {
    // System column - name is fixed, get it from the catalog
    attname = get_rte_attribute_name(rte, attnum);
  }
  need_prefix = context.varprefix || attname === null || var_.varreturningtype !== VAR_RETURNING_DEFAULT;
  // If we're considering a plain Var in an ORDER BY (but not GROUP BY)
  // clause, we may need to add a table-name prefix to prevent
  // findTargetlistEntrySQL92 from misinterpreting the name as an
  // output-column name.  To avoid cluttering the output with unnecessary
  // prefixes, do so only if there is a name match to a SELECT tlist item
  // that is different from the Var.
  if (context.varInOrderBy && !context.inGroupBy && !need_prefix) {
    let colno: number = 0;
    {
      let tle: TargetEntry = null;
      let tle__outerloop: TargetEntry = intPtr(1);
      for (; tle__outerloop; tle__outerloop = null) {
        for (let tle__state = { l: context.targetList, i: 0 } as ForEachState; tle__state.l !== null && tle__state.i < tle__state.l.length && (tle = ListCell.at(tle__state.l.elements, tle__state.i).ptr_value, true); tle__state.i++) {
          let colname: Ptr = null;
          if (tle.resjunk) {
            continue;
          }
          // ignore junk entries
          colno++;
          // This must match colname-choosing logic in get_target_list()
          if (context.resultDesc !== null && colno <= context.resultDesc.natts) {
            colname = TupleDescAttr(context.resultDesc, colno - 1).attname.data;
          } else {
            colname = tle.resname;
          }
          if (colname !== null && strcmp(colname, attname) === 0 && !equal(var_, tle.expr)) {
            need_prefix = true;
            break;
          }
        }
      }
    }
  }
  if (refname !== null && need_prefix) {
    appendStringInfoString(buf, quote_identifier(refname));
    appendStringInfoChar(buf, 46 /* '.' */);
  }
  if (attname) {
    appendStringInfoString(buf, quote_identifier(attname));
  } else {
    appendStringInfoChar(buf, 42 /* \x2a */);
    if (istoplevel) {
      appendStringInfo(buf, "::%s", format_type_with_typemod(var_.vartype, var_.vartypmod));
    }
  }
  return attname;
}

/**
 * Deparse a Var which references OUTER_VAR, INNER_VAR, or INDEX_VAR.  This
 * routine is actually a callback for resolve_special_varno, which handles
 * finding the correct TargetEntry.  We get the expression contained in that
 * TargetEntry and just need to deparse it, a job we can throw back on
 * get_rule_expr.
 */
export function get_special_variable(node: Node, context: deparse_context, callback_arg: any): void {
  const buf: StringInfoData = context.buf;
  // For a non-Var referent, force parentheses because our caller probably
  // assumed a Var is a simple expression.
  if (node.type !== T_Var) {
    appendStringInfoChar(buf, 40 /* '(' */);
  }
  get_rule_expr(node, context, true);
  if (node.type !== T_Var) {
    appendStringInfoChar(buf, 41 /* ')' */);
  }
}

/**
 * Chase through plan references to special varnos (OUTER_VAR, INNER_VAR,
 * INDEX_VAR) until we find a real Var or some kind of non-Var node; then,
 * invoke the callback provided.
 */
export function resolve_special_varno(node: Node, context: deparse_context, callback: (a0: Node, a1: deparse_context, a2: any) => void, callback_arg: any): void {
  let var_: Var = null;
  let dpns: deparse_namespace = null;
  // This function is recursive, so let's be paranoid.
  check_stack_depth();
  // If it's not a Var, invoke the callback.
  if (node.type !== T_Var) {
    callback(node, context, callback_arg);
    return;
  }
  // Find appropriate nesting depth
  var_ = node as any as Var;
  dpns = list_nth(context.namespaces, var_.varlevelsup | 0);
  // If varno is special, recurse.  (Don't worry about varnosyn; if we're
  // here, we already decided not to use that.)
  if (var_.varno === OUTER_VAR && dpns.outer_tlist !== null) {
    let tle: TargetEntry = null;
    let save_appendparents: Bitmapset = null;
    tle = get_tle_by_resno(dpns.outer_tlist, var_.varattno);
    if (tle === null) {
      throw elog(21, $c, 7990, 'resolve_special_varno')("bogus varattno for OUTER_VAR var: %d", var_.varattno);
    }
    // If we're descending to the first child of an Append or MergeAppend,
    // update appendparents.  This will affect deparsing of all Vars
    // appearing within the eventually-resolved subexpression.
    save_appendparents = context.appendparents;
    if ((dpns.plan as any as Node).type === T_Append) {
      context.appendparents = bms_union(context.appendparents, (dpns.plan as any as Append).apprelids);
    } else if ((dpns.plan as any as Node).type === T_MergeAppend) {
      context.appendparents = bms_union(context.appendparents, (dpns.plan as any as MergeAppend).apprelids);
    }
    const save_dpns = new deparse_namespace();
    push_child_plan(dpns, dpns.outer_plan, save_dpns);
    resolve_special_varno(tle.expr as any as Node, context, callback, callback_arg);
    pop_child_plan(dpns, save_dpns);
    context.appendparents = save_appendparents;
    return;
  } else if (var_.varno === INNER_VAR && dpns.inner_tlist !== null) {
    let tle: TargetEntry = null;
    tle = get_tle_by_resno(dpns.inner_tlist, var_.varattno);
    if (tle === null) {
      throw elog(21, $c, 8020, 'resolve_special_varno')("bogus varattno for INNER_VAR var: %d", var_.varattno);
    }
    const save_dpns = new deparse_namespace();
    push_child_plan(dpns, dpns.inner_plan, save_dpns);
    resolve_special_varno(tle.expr as any as Node, context, callback, callback_arg);
    pop_child_plan(dpns, save_dpns);
    return;
  } else if (var_.varno === INDEX_VAR && dpns.index_tlist !== null) {
    let tle: TargetEntry = null;
    tle = get_tle_by_resno(dpns.index_tlist, var_.varattno);
    if (tle === null) {
      throw elog(21, $c, 8034, 'resolve_special_varno')("bogus varattno for INDEX_VAR var: %d", var_.varattno);
    }
    resolve_special_varno(tle.expr as any as Node, context, callback, callback_arg);
    return;
  } else if (var_.varno < 1 || var_.varno > list_length(dpns.rtable)) {
    throw elog(21, $c, 8041, 'resolve_special_varno')("bogus varno: %d", var_.varno);
  }
  // Not special.  Just invoke the callback.
  callback(node, context, callback_arg);
}

/**
 * Get the name of a field of an expression of composite type.  The
 * expression is usually a Var, but we handle other cases too.
 *
 * levelsup is an extra offset to interpret the Var's varlevelsup correctly.
 *
 * This is fairly straightforward when the expression has a named composite
 * type; we need only look up the type in the catalogs.  However, the type
 * could also be RECORD.  Since no actual table or view column is allowed to
 * have type RECORD, a Var of type RECORD must refer to a JOIN or FUNCTION RTE
 * or to a subquery output.  We drill down to find the ultimate defining
 * expression and attempt to infer the field name from it.  We ereport if we
 * can't determine the name.
 *
 * Similarly, a PARAM of type RECORD has to refer to some expression of
 * a determinable composite type.
 */
export function get_name_for_var_field(var_: Var, fieldno: number, levelsup: number, context: deparse_context): Ptr {
  let rte: RangeTblEntry = null;
  let attnum: AttrNumber = 0;
  let netlevelsup: number = 0;
  const dpns = [null] as Arr<deparse_namespace>;
  let varno: number = 0;
  let varattno: AttrNumber = 0;
  let tupleDesc: TupleDescData = null;
  let expr: Node = null;
  // If it's a RowExpr that was expanded from a whole-row Var, use the
  // column names attached to it.  (We could let get_expr_result_tupdesc()
  // handle this, but it's much cheaper to just pull out the name we need.)
  if ((var_ as any as Node).type === T_RowExpr) {
    const r: RowExpr = var_ as any as RowExpr;
    if (fieldno > 0 && fieldno <= list_length(r.colnames)) {
      return list_nth(r.colnames, fieldno - 1).sval;
    }
  }
  // If it's a Param of type RECORD, try to find what the Param refers to.
  if ((var_ as any as Node).type === T_Param) {
    const param: Param = var_ as any as Param;
    const ancestor_cell = [null] as Arr<ListCell>;
    expr = find_param_referent(param, context, dpns, ancestor_cell);
    if (expr) {
      // Found a match, so recurse to decipher the field name
      let result: Ptr = null;
      const save_dpns = new deparse_namespace();
      push_ancestor_plan(dpns[0], ancestor_cell[0], save_dpns);
      result = get_name_for_var_field(expr as any as Var, fieldno, 0, context);
      pop_ancestor_plan(dpns[0], save_dpns);
      return result;
    }
  }
  // If it's a Var of type RECORD, we have to find what the Var refers to;
  // if not, we can use get_expr_result_tupdesc().
  if ((var_ as any as Node).type !== T_Var || var_.vartype !== RECORDOID) {
    tupleDesc = get_expr_result_tupdesc(var_ as any as Node, false);
    // Got the tupdesc, so we can extract the field name
    return TupleDescAttr(tupleDesc, fieldno - 1).attname.data;
  }
  // Find appropriate nesting depth
  netlevelsup = (var_.varlevelsup + (levelsup >>> 0)) >>> 0 | 0;
  if (netlevelsup >= list_length(context.namespaces)) {
    throw elog(21, $c, 8129, 'get_name_for_var_field')("bogus varlevelsup: %d offset %d", var_.varlevelsup, levelsup);
  }
  dpns[0] = list_nth(context.namespaces, netlevelsup);
  // If we have a syntactic referent for the Var, and we're working from a
  // parse tree, prefer to use the syntactic referent.  Otherwise, fall back
  // on the semantic referent.  (See comments in get_variable().)
  if (var_.varnosyn > 0 && dpns[0].plan === null) {
    varno = var_.varnosyn | 0;
    varattno = var_.varattnosyn;
  } else {
    varno = var_.varno;
    varattno = var_.varattno;
  }
  // Try to find the relevant RTE in this rtable.  In a plan tree, it's
  // likely that varno is OUTER_VAR or INNER_VAR, in which case we must dig
  // down into the subplans, or INDEX_VAR, which is resolved similarly.
  //
  // Note: unlike get_variable and resolve_special_varno, we need not worry
  // about inheritance mapping: a child Var should have the same datatype as
  // its parent, and here we're really only interested in the Var's type.
  if (varno >= 1 && varno <= list_length(dpns[0].rtable)) {
    rte = list_nth(dpns[0].rtable, varno - 1);
    attnum = varattno;
  } else if (varno === OUTER_VAR && dpns[0].outer_tlist !== null) {
    let tle: TargetEntry = null;
    let result: Ptr = null;
    tle = get_tle_by_resno(dpns[0].outer_tlist, varattno);
    if (tle === null) {
      throw elog(21, $c, 8172, 'get_name_for_var_field')("bogus varattno for OUTER_VAR var: %d", varattno);
    }
    const save_dpns = new deparse_namespace();
    push_child_plan(dpns[0], dpns[0].outer_plan, save_dpns);
    result = get_name_for_var_field(tle.expr as any as Var, fieldno, levelsup, context);
    pop_child_plan(dpns[0], save_dpns);
    return result;
  } else if (varno === INNER_VAR && dpns[0].inner_tlist !== null) {
    let tle: TargetEntry = null;
    let result: Ptr = null;
    tle = get_tle_by_resno(dpns[0].inner_tlist, varattno);
    if (tle === null) {
      throw elog(21, $c, 8191, 'get_name_for_var_field')("bogus varattno for INNER_VAR var: %d", varattno);
    }
    const save_dpns = new deparse_namespace();
    push_child_plan(dpns[0], dpns[0].inner_plan, save_dpns);
    result = get_name_for_var_field(tle.expr as any as Var, fieldno, levelsup, context);
    pop_child_plan(dpns[0], save_dpns);
    return result;
  } else if (varno === INDEX_VAR && dpns[0].index_tlist !== null) {
    let tle: TargetEntry = null;
    let result: Ptr = null;
    tle = get_tle_by_resno(dpns[0].index_tlist, varattno);
    if (tle === null) {
      throw elog(21, $c, 8209, 'get_name_for_var_field')("bogus varattno for INDEX_VAR var: %d", varattno);
    }
    result = get_name_for_var_field(tle.expr as any as Var, fieldno, levelsup, context);
    return result;
  } else {
    throw elog(21, $c, 8220, 'get_name_for_var_field')("bogus varno: %d", varno);
    return null; // keep compiler quiet
  }
  if (attnum === InvalidAttrNumber) {
    // Var is whole-row reference to RTE, so select the right field
    return get_rte_attribute_name(rte, toInt16(fieldno));
  }
  // This part has essentially the same logic as the parser's
  // expandRecordVariable() function, but we are dealing with a different
  // representation of the input context, and we only need one field name
  // not a TupleDesc.  Also, we need special cases for finding subquery and
  // CTE subplans when deparsing Plan trees.
  expr = var_ as any as Node; // default if we can't drill down
  switch (rte.rtekind) {
    case RTE_RELATION:
    case RTE_VALUES:
    case RTE_NAMEDTUPLESTORE:
    case RTE_RESULT:
      // This case should not occur: a column of a table, values list,
      // or ENR shouldn't have type RECORD.  Fall through and fail (most
      // likely) at the bottom.
      break;
    case RTE_SUBQUERY:
      {
        // Subselect-in-FROM: examine sub-select's output expr
        if (rte.subquery) {
          const ste: TargetEntry = get_tle_by_resno(rte.subquery.targetList, attnum);
          if (ste === null || ste.resjunk) {
            throw elog(21, $c, 8261, 'get_name_for_var_field')("subquery %s does not have attribute %d", rte.eref.aliasname, attnum);
          }
          expr = ste.expr as any as Node;
          if (expr.type === T_Var) {
            // Recurse into the sub-select to see what its Var
            // refers to. We have to build an additional level of
            // namespace to keep in step with varlevelsup in the
            // subselect; furthermore, the subquery RTE might be
            // from an outer query level, in which case the
            // namespace for the subselect must have that outer
            // level as parent namespace.
            const save_nslist: List = context.namespaces;
            let parent_namespaces: List = null;
            let result: Ptr = null;
            parent_namespaces = list_copy_tail(context.namespaces, netlevelsup);
            const mydpns = new deparse_namespace();
            set_deparse_for_query(mydpns, rte.subquery, parent_namespaces);
            context.namespaces = lcons(mydpns, parent_namespaces);
            result = get_name_for_var_field(expr as any as Var, fieldno, 0, context);
            context.namespaces = save_nslist;
            return result;
          }
          // else fall through to inspect the expression
        } else {
          // We're deparsing a Plan tree so we don't have complete
          // RTE entries (in particular, rte->subquery is NULL). But
          // the only place we'd normally see a Var directly
          // referencing a SUBQUERY RTE is in a SubqueryScan plan
          // node, and we can look into the child plan's tlist
          // instead.  An exception occurs if the subquery was
          // proven empty and optimized away: then we'd find such a
          // Var in a childless Result node, and there's nothing in
          // the plan tree that would let us figure out what it had
          // originally referenced.  In that case, fall back on
          // printing "fN", analogously to the default column names
          // for RowExprs.
          let tle: TargetEntry = null;
          let result: Ptr = null;
          if (dpns[0].inner_plan === null) {
            const dummy_name: Ptr = palloc(32);
            pg_snprintf(dummy_name, 32, "f%d", fieldno);
            return dummy_name;
          }
          tle = get_tle_by_resno(dpns[0].inner_tlist, attnum);
          if (tle === null) {
            throw elog(21, $c, 8329, 'get_name_for_var_field')("bogus varattno for subquery var: %d", attnum);
          }
          const save_dpns = new deparse_namespace();
          push_child_plan(dpns[0], dpns[0].inner_plan, save_dpns);
          result = get_name_for_var_field(tle.expr as any as Var, fieldno, levelsup, context);
          pop_child_plan(dpns[0], save_dpns);
          return result;
        }
      }
      break;
    case RTE_JOIN:
      // Join RTE --- recursively inspect the alias variable
      if (rte.joinaliasvars === null) {
        throw elog(21, $c, 8345, 'get_name_for_var_field')("cannot decompile join alias var in plan tree");
      }
      expr = list_nth(rte.joinaliasvars, attnum - 1);
      // we intentionally don't strip implicit coercions here
      if (expr.type === T_Var) {
        return get_name_for_var_field(expr as any as Var, fieldno, (var_.varlevelsup + (levelsup >>> 0)) >>> 0 | 0, context);
      }
      // else fall through to inspect the expression
      break;
    case RTE_FUNCTION:
    case RTE_TABLEFUNC:
      // We couldn't get here unless a function is declared with one of
      // its result columns as RECORD, which is not allowed.
      break;
    case RTE_CTE:
      {
        // CTE reference: examine subquery's output expr
        let cte: CommonTableExpr = null;
        let ctelevelsup: Index = 0;
        let lc: ListCell = null;
        // Try to find the referenced CTE using the namespace stack.
        ctelevelsup = (rte.ctelevelsup + (netlevelsup >>> 0)) >>> 0;
        if (ctelevelsup >= list_length(context.namespaces) >>> 0) {
          lc = null;
        } else {
          let ctedpns: deparse_namespace = null;
          ctedpns = list_nth(context.namespaces, ctelevelsup | 0);
          for (let lc__state = { l: ctedpns.ctes, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
            cte = lc.ptr_value;
            if (strcmp(cte.ctename, rte.ctename) === 0) {
              break;
            }
          }
        }
        if (lc !== null) {
          const ctequery: Query = cte.ctequery as any as Query;
          const ste: TargetEntry = get_tle_by_resno((cte.ctequery as any as Query).commandType === CMD_SELECT ? (cte.ctequery as any as Query).targetList : (cte.ctequery as any as Query).returningList, attnum);
          if (ste === null || ste.resjunk) {
            throw elog(21, $c, 8397, 'get_name_for_var_field')("CTE %s does not have attribute %d", rte.eref.aliasname, attnum);
          }
          expr = ste.expr as any as Node;
          if (expr.type === T_Var) {
            // Recurse into the CTE to see what its Var refers to.
            // We have to build an additional level of namespace
            // to keep in step with varlevelsup in the CTE;
            // furthermore it could be an outer CTE (compare
            // SUBQUERY case above).
            const save_nslist: List = context.namespaces;
            let parent_namespaces: List = null;
            let result: Ptr = null;
            parent_namespaces = list_copy_tail(context.namespaces, ctelevelsup | 0);
            const mydpns = new deparse_namespace();
            set_deparse_for_query(mydpns, ctequery, parent_namespaces);
            context.namespaces = lcons(mydpns, parent_namespaces);
            result = get_name_for_var_field(expr as any as Var, fieldno, 0, context);
            context.namespaces = save_nslist;
            return result;
          }
          // else fall through to inspect the expression
        } else {
          // We're deparsing a Plan tree so we don't have a CTE
          // list.  But the only places we'd normally see a Var
          // directly referencing a CTE RTE are in CteScan or
          // WorkTableScan plan nodes.  For those cases,
          // set_deparse_plan arranged for dpns->inner_plan to be
          // the plan node that emits the CTE or RecursiveUnion
          // result, and we can look at its tlist instead.  As
          // above, this can fail if the CTE has been proven empty,
          // in which case fall back to "fN".
          let tle: TargetEntry = null;
          let result: Ptr = null;
          if (dpns[0].inner_plan === null) {
            const dummy_name: Ptr = palloc(32);
            pg_snprintf(dummy_name, 32, "f%d", fieldno);
            return dummy_name;
          }
          tle = get_tle_by_resno(dpns[0].inner_tlist, attnum);
          if (tle === null) {
            throw elog(21, $c, 8461, 'get_name_for_var_field')("bogus varattno for subquery var: %d", attnum);
          }
          const save_dpns = new deparse_namespace();
          push_child_plan(dpns[0], dpns[0].inner_plan, save_dpns);
          result = get_name_for_var_field(tle.expr as any as Var, fieldno, levelsup, context);
          pop_child_plan(dpns[0], save_dpns);
          return result;
        }
      }
      break;
    case RTE_GROUP:
      // We couldn't get here: any Vars that reference the RTE_GROUP RTE
      // should have been replaced with the underlying grouping
      // expressions.
      break;
  }
  // We now have an expression we can't expand any more, so see if
  // get_expr_result_tupdesc() can do anything with it.
  tupleDesc = get_expr_result_tupdesc(expr, false);
  // Got the tupdesc, so we can extract the field name
  return TupleDescAttr(tupleDesc, fieldno - 1).attname.data;
}

/**
 * Try to find the referenced expression for a PARAM_EXEC Param that might
 * reference a parameter supplied by an upper NestLoop or SubPlan plan node.
 *
 * If successful, return the expression and set *dpns_p and *ancestor_cell_p
 * appropriately for calling push_ancestor_plan().  If no referent can be
 * found, return NULL.
 */
export function find_param_referent(param: Param, context: deparse_context, dpns_p: Arr<deparse_namespace>, ancestor_cell_p: Arr<ListCell>): Node {
  // Initialize output parameters to prevent compiler warnings
  dpns_p[0] = null;
  ancestor_cell_p[0] = null;
  // If it's a PARAM_EXEC parameter, look for a matching NestLoopParam or
  // SubPlan argument.  This will necessarily be in some ancestor of the
  // current expression's Plan node.
  if (param.paramkind === PARAM_EXEC) {
    let dpns: deparse_namespace = null;
    let child_plan: Plan = null;
    let lc: ListCell = null;
    dpns = list_nth_cell(context.namespaces, 0).ptr_value;
    child_plan = dpns.plan;
    for (let lc__state = { l: dpns.ancestors, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const ancestor: Node = lc.ptr_value;
      let lc2: ListCell = null;
      // NestLoops transmit params to their inner child only.
      if (ancestor.type === T_NestLoop && child_plan === (ancestor as any as Plan).righttree) {
        const nl: NestLoop = ancestor as any as NestLoop;
        for (let lc2__state = { l: nl.nestParams, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
          const nlp: NestLoopParam = lc2.ptr_value;
          if (nlp.paramno === param.paramid) {
            // Found a match, so return it
            dpns_p[0] = dpns;
            ancestor_cell_p[0] = lc;
            return nlp.paramval as any as Node;
          }
        }
      }
      // If ancestor is a SubPlan, check the arguments it provides.
      if (ancestor.type === T_SubPlan) {
        const subplan: SubPlan = ancestor as any as SubPlan;
        let lc3: ListCell = null;
        let lc4: ListCell = null;
        for (let lc3__state = { l1: subplan.parParam, l2: subplan.args, i: 0 } as ForBothState; (lc3 = lc3__state.l1 !== null && lc3__state.i < lc3__state.l1.length ? ListCell.at(lc3__state.l1.elements, lc3__state.i) : null, lc4 = lc3__state.l2 !== null && lc3__state.i < lc3__state.l2.length ? ListCell.at(lc3__state.l2.elements, lc3__state.i) : null, lc3 !== null && lc4 !== null); lc3__state.i++) {
          const paramid: number = lc3.int_value;
          const arg: Node = lc4.ptr_value;
          if (paramid === param.paramid) {
            // Found a match, so return it.  But, since Vars in
            // the arg are to be evaluated in the surrounding
            // context, we have to point to the next ancestor item
            // that is *not* a SubPlan.
            let rest: ListCell = null;
            for (let rest__state = for_each_cell_setup(dpns.ancestors, lnext(dpns.ancestors, lc)); rest__state.l !== null && rest__state.i < rest__state.l.length ? (rest = ListCell.at(rest__state.l.elements, rest__state.i), 1) : (rest = null, 0); rest__state.i++) {
              const ancestor2: Node = rest.ptr_value;
              if (ancestor2.type !== T_SubPlan) {
                dpns_p[0] = dpns;
                ancestor_cell_p[0] = rest;
                return arg;
              }
            }
            throw elog(21, $c, 8587, 'find_param_referent')("SubPlan cannot be outermost ancestor");
          }
        }
        // SubPlan isn't a kind of Plan, so skip the rest
        continue;
      }
      // We need not consider the ancestor's initPlan list, since
      // initplans never have any parParams.
      // No luck, crawl up to next ancestor
      child_plan = ancestor as any as Plan;
    }
  }
  // No referent found
  return null;
}

/**
 * Try to find a subplan/initplan that emits the value for a PARAM_EXEC Param.
 *
 * If successful, return the generating subplan/initplan and set *column_p
 * to the subplan's 0-based output column number.
 * Otherwise, return NULL.
 */
export function find_param_generator(param: Param, context: deparse_context, column_p: Arr<number>): SubPlan {
  // Initialize output parameter to prevent compiler warnings
  column_p[0] = 0;
  // If it's a PARAM_EXEC parameter, search the current plan node as well as
  // ancestor nodes looking for a subplan or initplan that emits the value
  // for the Param.  It could appear in the setParams of an initplan or
  // MULTIEXPR_SUBLINK subplan, or in the paramIds of an ancestral SubPlan.
  if (param.paramkind === PARAM_EXEC) {
    let result: SubPlan = null;
    let dpns: deparse_namespace = null;
    let lc: ListCell = null;
    dpns = list_nth_cell(context.namespaces, 0).ptr_value;
    // First check the innermost plan node's initplans
    result = find_param_generator_initplan(param, dpns.plan, column_p);
    if (result) {
      return result;
    }
    // The plan's targetlist might contain MULTIEXPR_SUBLINK SubPlans,
    // which can be referenced by Params elsewhere in the targetlist.
    // (Such Params should always be in the same targetlist, so there's no
    // need to do this work at upper plan nodes.)
    {
      let tle: TargetEntry = null;
      let tle__outerloop: TargetEntry = intPtr(1);
      for (; tle__outerloop; tle__outerloop = null) {
        for (let tle__state = { l: dpns.plan.targetlist, i: 0 } as ForEachState; tle__state.l !== null && tle__state.i < tle__state.l.length && (tle = ListCell.at(tle__state.l.elements, tle__state.i).ptr_value, true); tle__state.i++) {
          if (tle.expr !== null && (tle.expr as any as Node).type === T_SubPlan) {
            const subplan: SubPlan = tle.expr as any as SubPlan;
            if (subplan.subLinkType === MULTIEXPR_SUBLINK) {
              {
                let paramid: number = 0;
                let paramid__outerloop: number = 1;
                for (; paramid__outerloop; paramid__outerloop = 0) {
                  for (let paramid__state = { l: subplan.setParam, i: 0 } as ForEachState; paramid__state.l !== null && paramid__state.i < paramid__state.l.length && (paramid = ListCell.at(paramid__state.l.elements, paramid__state.i).int_value, true); paramid__state.i++) {
                    if (paramid === param.paramid) {
                      // Found a match, so return it.
                      column_p[0] = paramid__state.i;
                      return subplan;
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
    // No luck, so check the ancestor nodes
    for (let lc__state = { l: dpns.ancestors, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const ancestor: Node = lc.ptr_value;
      // If ancestor is a SubPlan, check the paramIds it provides.
      if (ancestor.type === T_SubPlan) {
        const subplan: SubPlan = ancestor as any as SubPlan;
        {
          let paramid: number = 0;
          let paramid__outerloop: number = 1;
          for (; paramid__outerloop; paramid__outerloop = 0) {
            for (let paramid__state = { l: subplan.paramIds, i: 0 } as ForEachState; paramid__state.l !== null && paramid__state.i < paramid__state.l.length && (paramid = ListCell.at(paramid__state.l.elements, paramid__state.i).int_value, true); paramid__state.i++) {
              if (paramid === param.paramid) {
                // Found a match, so return it.
                column_p[0] = paramid__state.i;
                return subplan;
              }
            }
          }
        }
        // SubPlan isn't a kind of Plan, so skip the rest
        continue;
      }
      // Otherwise, it's some kind of Plan node, so check its initplans.
      result = find_param_generator_initplan(param, ancestor as any as Plan, column_p);
      if (result) {
        return result;
      }
      // No luck, crawl up to next ancestor
    }
  }
  // No generator found
  return null;
}

/** Subroutine for find_param_generator: search one Plan node's initplans */
export function find_param_generator_initplan(param: Param, plan: Plan, column_p: Arr<number>): SubPlan {
  {
    let subplan: SubPlan = null;
    let subplan__outerloop: SubPlan = intPtr(1);
    for (; subplan__outerloop; subplan__outerloop = null) {
      for (let subplan__state = { l: plan.initPlan, i: 0 } as ForEachState; subplan__state.l !== null && subplan__state.i < subplan__state.l.length && (subplan = ListCell.at(subplan__state.l.elements, subplan__state.i).ptr_value, true); subplan__state.i++) {
        {
          let paramid: number = 0;
          let paramid__outerloop: number = 1;
          for (; paramid__outerloop; paramid__outerloop = 0) {
            for (let paramid__state = { l: subplan.setParam, i: 0 } as ForEachState; paramid__state.l !== null && paramid__state.i < paramid__state.l.length && (paramid = ListCell.at(paramid__state.l.elements, paramid__state.i).int_value, true); paramid__state.i++) {
              if (paramid === param.paramid) {
                // Found a match, so return it.
                column_p[0] = paramid__state.i;
                return subplan;
              }
            }
          }
        }
      }
    }
  }
  return null;
}

/** Display a Param appropriately. */
export function get_parameter(param: Param, context: deparse_context): void {
  let expr: Node = null;
  const dpns = [null] as Arr<deparse_namespace>;
  const ancestor_cell = [null] as Arr<ListCell>;
  let subplan: SubPlan = null;
  const column = [0];
  // If it's a PARAM_EXEC parameter, try to locate the expression from which
  // the parameter was computed.  This stanza handles only cases in which
  // the Param represents an input to the subplan we are currently in.
  expr = find_param_referent(param, context, dpns, ancestor_cell);
  if (expr) {
    // Found a match, so print it
    let save_varprefix: boolean = false;
    let need_paren: boolean = false;
    const save_dpns = new deparse_namespace();
    // Switch attention to the ancestor plan node
    push_ancestor_plan(dpns[0], ancestor_cell[0], save_dpns);
    // Force prefixing of Vars, since they won't belong to the relation
    // being scanned in the original plan node.
    save_varprefix = context.varprefix;
    context.varprefix = true;
    // A Param's expansion is typically a Var, Aggref, GroupingFunc, or
    // upper-level Param, which wouldn't need extra parentheses.
    // Otherwise, insert parens to ensure the expression looks atomic.
    need_paren = !(expr.type === T_Var || expr.type === T_Aggref || expr.type === T_GroupingFunc || expr.type === T_Param);
    if (need_paren) {
      appendStringInfoChar(context.buf, 40 /* '(' */);
    }
    get_rule_expr(expr, context, false);
    if (need_paren) {
      appendStringInfoChar(context.buf, 41 /* ')' */);
    }
    context.varprefix = save_varprefix;
    pop_ancestor_plan(dpns[0], save_dpns);
    return;
  }
  // Alternatively, maybe it's a subplan output, which we print as a
  // reference to the subplan.  (We could drill down into the subplan and
  // print the relevant targetlist expression, but that has been deemed too
  // confusing since it would violate normal SQL scope rules.  Also, we're
  // relying on this reference to show that the testexpr containing the
  // Param has anything to do with that subplan at all.)
  subplan = find_param_generator(param, context, column);
  if (subplan) {
    let nameprefix: Ptr = null;
    if (subplan.isInitPlan) {
      nameprefix = $("InitPlan ");
    } else {
      nameprefix = $("SubPlan ");
    }
    appendStringInfo(context.buf, "(%s%s%s).col%d", subplan.useHashTable ? $("hashed ") : $(""), nameprefix, subplan.plan_name, column[0] + 1);
    return;
  }
  // If it's an external parameter, see if the outermost namespace provides
  // function argument names.
  if (param.paramkind === PARAM_EXTERN && context.namespaces !== null) {
    dpns[0] = list_last_cell(context.namespaces).ptr_value;
    if (dpns[0].argnames !== null && param.paramid > 0 && param.paramid <= dpns[0].numargs) {
      const argname: Ptr = dpns[0].argnames[param.paramid - 1];
      if (argname) {
        let should_qualify: boolean = false;
        let lc: ListCell = null;
        // Qualify the parameter name if there are any other deparse
        // namespaces with range tables.  This avoids qualifying in
        // trivial cases like "RETURN a + b", but makes it safe in all
        // other cases.
        for (let lc__state = { l: context.namespaces, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const depns: deparse_namespace = lc.ptr_value;
          if (depns.rtable_names !== null) {
            should_qualify = true;
            break;
          }
        }
        if (should_qualify) {
          appendStringInfoString(context.buf, quote_identifier(dpns[0].funcname));
          appendStringInfoChar(context.buf, 46 /* '.' */);
        }
        appendStringInfoString(context.buf, quote_identifier(argname));
        return;
      }
    }
  }
  // Not PARAM_EXEC, or couldn't find referent: just print $N.
  //
  // It's a bug if we get here for anything except PARAM_EXTERN Params, but
  // in production builds printing $N seems more useful than failing.
  appendStringInfo(context.buf, "$%d", param.paramid);
}

/**
 * get_simple_binary_op_name
 *
 * helper function for isSimpleNode
 * will return single char binary operator name, or NULL if it's not
 */
export function get_simple_binary_op_name(expr: OpExpr): Ptr {
  const args: List = expr.args;
  if (list_length(args) === 2) {
    // binary operator
    const arg1: Node = list_nth_cell(args, 0).ptr_value;
    const arg2: Node = list_nth_cell(args, 1).ptr_value;
    let op: Ptr = null;
    op = generate_operator_name(expr.opno, exprType(arg1), exprType(arg2));
    if (strlen(op) === 1) {
      return op;
    }
  }
  return null;
}

/**
 * isSimpleNode - check if given node is simple (doesn't need parenthesizing)
 *
 * true   : simple in the context of parent node's type
 * false  : not simple
 */
export function isSimpleNode(node: Node, parentNode: Node, prettyFlags: number): boolean {
  if (node === null) {
    return false;
  }
  switch (node.type) {
    case T_Var:
    case T_Const:
    case T_Param:
    case T_CoerceToDomainValue:
    case T_SetToDefault:
    case T_CurrentOfExpr:
      // single words: always simple
      return true;
    case T_SubscriptingRef:
    case T_ArrayExpr:
    case T_RowExpr:
    case T_CoalesceExpr:
    case T_MinMaxExpr:
    case T_SQLValueFunction:
    case T_NextValueExpr:
    case T_NullIfExpr:
    case T_Aggref:
    case T_GroupingFunc:
    case T_WindowFunc:
    case T_MergeSupportFunc:
    case T_FuncExpr:
    case T_JsonConstructorExpr:
    case T_JsonExpr:
      // function-like: name(..) or name[..]
      return true;
    // CASE keywords act as parentheses
    case T_CaseExpr:
      return true;
    case T_FieldSelect:
      // appears simple since . has top precedence, unless parent is
      // T_FieldSelect itself!
      return parentNode.type !== T_FieldSelect;
    case T_FieldStore:
      // treat like FieldSelect (probably doesn't matter)
      return parentNode.type !== T_FieldStore;
    case T_CoerceToDomain:
      // maybe simple, check args
      return isSimpleNode((node as any as CoerceToDomain).arg as any as Node, node, prettyFlags);
    case T_RelabelType:
      return isSimpleNode((node as any as RelabelType).arg as any as Node, node, prettyFlags);
    case T_CoerceViaIO:
      return isSimpleNode((node as any as CoerceViaIO).arg as any as Node, node, prettyFlags);
    case T_ArrayCoerceExpr:
      return isSimpleNode((node as any as ArrayCoerceExpr).arg as any as Node, node, prettyFlags);
    case T_ConvertRowtypeExpr:
      return isSimpleNode((node as any as ConvertRowtypeExpr).arg as any as Node, node, prettyFlags);
    case T_ReturningExpr:
      return isSimpleNode((node as any as ReturningExpr).retexpr as any as Node, node, prettyFlags);
    case T_OpExpr:
      {
        // depends on parent node type; needs further checking
        if ((prettyFlags & PRETTYFLAG_PAREN) !== 0 && parentNode.type === T_OpExpr) {
          let op: Ptr = null;
          let parentOp: Ptr = null;
          let is_lopriop: boolean = false;
          let is_hipriop: boolean = false;
          let is_lopriparent: boolean = false;
          let is_hipriparent: boolean = false;
          op = get_simple_binary_op_name(node as any as OpExpr);
          if (op === null) {
            return false;
          }
          // We know only the basic operators + - and * / %
          is_lopriop = strchr($("+-"), op.$m.i8[op.$o]) !== null;
          is_hipriop = strchr($("*/%"), op.$m.i8[op.$o]) !== null;
          if (!(is_lopriop || is_hipriop)) {
            return false;
          }
          parentOp = get_simple_binary_op_name(parentNode as any as OpExpr);
          if (parentOp === null) {
            return false;
          }
          is_lopriparent = strchr($("+-"), parentOp.$m.i8[parentOp.$o]) !== null;
          is_hipriparent = strchr($("*/%"), parentOp.$m.i8[parentOp.$o]) !== null;
          if (!(is_lopriparent || is_hipriparent)) {
            return false;
          }
          if (is_hipriop && is_lopriparent) {
            return true; // op binds tighter than parent
          }
          if (is_lopriop && is_hipriparent) {
            return false;
          }
          // Operators are same priority --- can skip parens only if
          // we have (a - b) - c, not a - (b - c).
          if (node === list_nth_cell((parentNode as any as OpExpr).args, 0).ptr_value) {
            return true;
          }
          return false;
        }
        // else do the same stuff as for T_SubLink et al.
      }
    case T_XmlExpr:
      // Function-like (name(..)), except "x IS DOCUMENT", which is a
      // postfix test like IS NULL.  (The IsA check is needed because
      // T_OpExpr falls through to here.)
      if (node.type === T_XmlExpr && (node as any as XmlExpr).op !== IS_DOCUMENT) {
        return true;
      }
    case T_SubLink:
    case T_NullTest:
    case T_BooleanTest:
    case T_DistinctExpr:
    case T_JsonIsPredicate:
      switch (parentNode.type) {
        case T_FuncExpr:
          {
            // special handling for casts and COERCE_SQL_SYNTAX
            const type: CoercionForm = (parentNode as any as FuncExpr).funcformat;
            if (type === COERCE_EXPLICIT_CAST || type === COERCE_IMPLICIT_CAST || type === COERCE_SQL_SYNTAX) {
              return false;
            }
            return true; // own parentheses
          }
        case T_BoolExpr: // lower precedence
        case T_SubscriptingRef: // other separators
        case T_ArrayExpr: // other separators
        case T_RowExpr: // other separators
        case T_CoalesceExpr: // own parentheses
        case T_MinMaxExpr: // own parentheses
        case T_NullIfExpr: // other separators
        case T_Aggref: // own parentheses
        case T_GroupingFunc: // own parentheses
        case T_WindowFunc: // own parentheses
        case T_CaseExpr: // other separators
          return true;
        case T_XmlExpr: // own parentheses, except IS DOCUMENT
          return (parentNode as any as XmlExpr).op !== IS_DOCUMENT;
        default:
          return false;
      }
    case T_BoolExpr:
      switch (parentNode.type) {
        case T_BoolExpr:
          if (prettyFlags & PRETTYFLAG_PAREN) {
            let type: BoolExprType = 0;
            let parentType: BoolExprType = 0;
            type = (node as any as BoolExpr).boolop;
            parentType = (parentNode as any as BoolExpr).boolop;
            switch (type) {
              case NOT_EXPR:
              case AND_EXPR:
                if (parentType === AND_EXPR || parentType === OR_EXPR) {
                  return true;
                }
                break;
              case OR_EXPR:
                if (parentType === OR_EXPR) {
                  return true;
                }
                break;
            }
          }
          return false;
        case T_FuncExpr:
          {
            // special handling for casts and COERCE_SQL_SYNTAX
            const type: CoercionForm = (parentNode as any as FuncExpr).funcformat;
            if (type === COERCE_EXPLICIT_CAST || type === COERCE_IMPLICIT_CAST || type === COERCE_SQL_SYNTAX) {
              return false;
            }
            return true; // own parentheses
          }
        case T_SubscriptingRef: // other separators
        case T_ArrayExpr: // other separators
        case T_RowExpr: // other separators
        case T_CoalesceExpr: // own parentheses
        case T_MinMaxExpr: // own parentheses
        case T_NullIfExpr: // other separators
        case T_Aggref: // own parentheses
        case T_GroupingFunc: // own parentheses
        case T_WindowFunc: // own parentheses
        case T_CaseExpr: // other separators
        case T_JsonExpr: // own parentheses
          return true;
        case T_XmlExpr: // own parentheses, except IS DOCUMENT
          return (parentNode as any as XmlExpr).op !== IS_DOCUMENT;
        default:
          return false;
      }
    case T_JsonValueExpr:
      // maybe simple, check args
      return isSimpleNode((node as any as JsonValueExpr).raw_expr as any as Node, node, prettyFlags);
    default:
      break;
  }
  // those we don't know: in dubio complexo
  return false;
}

/**
 * appendContextKeyword - append a keyword to buffer
 *
 * If prettyPrint is enabled, perform a line break, and adjust indentation.
 * Otherwise, just append the keyword.
 */
export function appendContextKeyword(context: deparse_context, str: Ptr, indentBefore: number, indentAfter: number, indentPlus: number): void {
  const buf: StringInfoData = context.buf;
  if (context.prettyFlags & 0x2) {
    let indentAmount: number = 0;
    context.indentLevel += indentBefore;
    // remove any trailing spaces currently in the buffer ...
    removeStringInfoSpaces(buf);
    // ... then add a newline and some spaces
    appendStringInfoChar(buf, 10 /* \xa */);
    if (context.indentLevel < PRETTYINDENT_LIMIT) {
      indentAmount = (context.indentLevel > 0 ? context.indentLevel : 0) + indentPlus;
    } else {
      // If we're indented more than PRETTYINDENT_LIMIT characters, try
      // to conserve horizontal space by reducing the per-level
      // indentation.  For best results the scale factor here should
      // divide all the indent amounts that get added to indentLevel
      // (PRETTYINDENT_STD, etc).  It's important that the indentation
      // not grow unboundedly, else deeply-nested trees use O(N^2)
      // whitespace; so we also wrap modulo PRETTYINDENT_LIMIT.
      indentAmount = PRETTYINDENT_LIMIT + Math.trunc((context.indentLevel - PRETTYINDENT_LIMIT) / Math.trunc(PRETTYINDENT_STD / 2));
      indentAmount = indentAmount % PRETTYINDENT_LIMIT;
      // scale/wrap logic affects indentLevel, but not indentPlus
      indentAmount += indentPlus;
    }
    appendStringInfoSpaces(buf, indentAmount);
    appendStringInfoString(buf, str);
    context.indentLevel += indentAfter;
    if (context.indentLevel < 0) {
      context.indentLevel = 0;
    }
  } else {
    appendStringInfoString(buf, str);
  }
}

/**
 * removeStringInfoSpaces - delete trailing spaces from a buffer.
 *
 * Possibly this should move to stringinfo.c at some point.
 */
export function removeStringInfoSpaces(str: StringInfoData): void {
  while (str.len > 0 && str.data.$i8(str.len - 1) === 32 /* ' ' */) {
    str.data.$put(--str.len, 0 /* \x0 */);
  }
}

/**
 * get_rule_expr_paren  - deparse expr using get_rule_expr,
 * embracing the string with parentheses if necessary for prettyPrint.
 *
 * Never embrace if prettyFlags=0, because it's done in the calling node.
 *
 * Any node that does *not* embrace its argument node by sql syntax (with
 * parentheses, non-operator keywords like CASE/WHEN/ON, or comma etc) should
 * use get_rule_expr_paren instead of get_rule_expr so parentheses can be
 * added.
 */
export function get_rule_expr_paren(node: Node, context: deparse_context, showimplicit: boolean, parentNode: Node): void {
  let need_paren: boolean = false;
  need_paren = (context.prettyFlags & 0x1) !== 0 && !isSimpleNode(node, parentNode, context.prettyFlags);
  if (need_paren) {
    appendStringInfoChar(context.buf, 40 /* '(' */);
  }
  get_rule_expr(node, context, showimplicit);
  if (need_paren) {
    appendStringInfoChar(context.buf, 41 /* ')' */);
  }
}

export function get_json_behavior(behavior: JsonBehavior, context: deparse_context, on: Ptr): void {
  // The order of array elements must correspond to the order of
  // JsonBehaviorType members.
  if ((behavior.btype | 0) < 0 || behavior.btype >= 9) {
    throw elog(21, $c, 9262, 'get_json_behavior')("invalid json behavior type: %d", behavior.btype);
  }
  const behavior_names: Arr<Ptr> = [$(" NULL"), $(" ERROR"), $(" EMPTY"), $(" TRUE"), $(" FALSE"), $(" UNKNOWN"), $(" EMPTY ARRAY"), $(" EMPTY OBJECT"), $(" DEFAULT ")];
  appendStringInfoString(context.buf, behavior_names[behavior.btype]);
  if (behavior.btype === JSON_BEHAVIOR_DEFAULT) {
    get_rule_expr(behavior.expr, context, false);
  }
  appendStringInfo(context.buf, " ON %s", on);
}

/**
 * get_json_expr_options
 *
 * Parse back common options for JSON_QUERY, JSON_VALUE, JSON_EXISTS and
 * JSON_TABLE columns.
 */
export function get_json_expr_options(jsexpr: JsonExpr, context: deparse_context, default_behavior: JsonBehaviorType): void {
  if (jsexpr.op === JSON_QUERY_OP) {
    if (jsexpr.wrapper === JSW_CONDITIONAL) {
      appendStringInfoString(context.buf, $(" WITH CONDITIONAL WRAPPER"));
    } else if (jsexpr.wrapper === JSW_UNCONDITIONAL) {
      appendStringInfoString(context.buf, $(" WITH UNCONDITIONAL WRAPPER"));
    // The default
    } else if (jsexpr.wrapper === JSW_NONE || jsexpr.wrapper === JSW_UNSPEC) {
      appendStringInfoString(context.buf, $(" WITHOUT WRAPPER"));
    }
    if (jsexpr.omit_quotes) {
      appendStringInfoString(context.buf, $(" OMIT QUOTES"));
    } else {
      // The default
      appendStringInfoString(context.buf, $(" KEEP QUOTES"));
    }
  }
  if (jsexpr.on_empty !== null && jsexpr.on_empty.btype !== default_behavior) {
    get_json_behavior(jsexpr.on_empty, context, $("EMPTY"));
  }
  if (jsexpr.on_error !== null && jsexpr.on_error.btype !== default_behavior) {
    get_json_behavior(jsexpr.on_error, context, $("ERROR"));
  }
}

/**
 * get_rule_expr      - Parse back an expression
 *
 * Note: showimplicit determines whether we display any implicit cast that
 * is present at the top of the expression tree.  It is a passed argument,
 * not a field of the context struct, because we change the value as we
 * recurse down into the expression.  In general we suppress implicit casts
 * when the result type is known with certainty (eg, the arguments of an
 * OR must be boolean).  We display implicit casts for arguments of functions
 * and operators, since this is needed to be certain that the same function
 * or operator will be chosen when the expression is re-parsed.
 */
export function get_rule_expr(node: Node, context: deparse_context, showimplicit: boolean): void {
  const buf: StringInfoData = context.buf;
  if (node === null) {
    return;
  }
  // Guard against excessively long or deeply-nested queries
  CHECK_FOR_INTERRUPTS();
  check_stack_depth();
  // Each level of get_rule_expr must emit an indivisible term
  // (parenthesized if necessary) to ensure result is reparsed into the same
  // expression tree.  The only exception is that when the input is a List,
  // we emit the component items comma-separated with no surrounding
  // decoration; this is convenient for most callers.
  switch (node.type) {
    case T_Var:
      get_variable(node as any as Var, 0, false, context);
      break;
    case T_Const:
      get_const_expr(node as any as Const, context, 0);
      break;
    case T_Param:
      get_parameter(node as any as Param, context);
      break;
    case T_Aggref:
      get_agg_expr(node as any as Aggref, context, node as any as Aggref);
      break;
    case T_GroupingFunc:
      {
        const gexpr: GroupingFunc = node as any as GroupingFunc;
        appendStringInfoString(buf, $("GROUPING("));
        get_rule_expr(gexpr.args as any as Node, context, true);
        appendStringInfoChar(buf, 41 /* ')' */);
      }
      break;
    case T_WindowFunc:
      get_windowfunc_expr(node as any as WindowFunc, context);
      break;
    case T_MergeSupportFunc:
      appendStringInfoString(buf, $("MERGE_ACTION()"));
      break;
    case T_SubscriptingRef:
      {
        const sbsref: SubscriptingRef = node as any as SubscriptingRef;
        let need_parens: boolean = false;
        // If the argument is a CaseTestExpr, we must be inside a
        // FieldStore, ie, we are assigning to an element of an array
        // within a composite column.  Since we already punted on
        // displaying the FieldStore's target information, just punt
        // here too, and display only the assignment source
        // expression.
        if ((sbsref.refexpr as any as Node).type === T_CaseTestExpr) {
          get_rule_expr(sbsref.refassgnexpr as any as Node, context, showimplicit);
          break;
        }
        // Parenthesize the argument unless it's a simple Var or a
        // FieldSelect.  (In particular, if it's another
        // SubscriptingRef, we *must* parenthesize to avoid
        // confusion.)
        need_parens = (sbsref.refexpr as any as Node).type !== T_Var && (sbsref.refexpr as any as Node).type !== T_FieldSelect;
        if (need_parens) {
          appendStringInfoChar(buf, 40 /* '(' */);
        }
        get_rule_expr(sbsref.refexpr as any as Node, context, showimplicit);
        if (need_parens) {
          appendStringInfoChar(buf, 41 /* ')' */);
        }
        // If there's a refassgnexpr, we want to print the node in the
        // format "container[subscripts] := refassgnexpr".  This is
        // not legal SQL, so decompilation of INSERT or UPDATE
        // statements should always use processIndirection as part of
        // the statement-level syntax.  We should only see this when
        // EXPLAIN tries to print the targetlist of a plan resulting
        // from such a statement.
        if (sbsref.refassgnexpr) {
          let refassgnexpr: Node = null;
          // Use processIndirection to print this node's subscripts
          // as well as any additional field selections or
          // subscripting in immediate descendants.  It returns the
          // RHS expr that is actually being "assigned".
          refassgnexpr = processIndirection(node, context);
          appendStringInfoString(buf, $(" := "));
          get_rule_expr(refassgnexpr, context, showimplicit);
        } else {
          // Just an ordinary container fetch, so print subscripts
          printSubscripts(sbsref, context);
        }
      }
      break;
    case T_FuncExpr:
      get_func_expr(node as any as FuncExpr, context, showimplicit);
      break;
    case T_NamedArgExpr:
      {
        const na: NamedArgExpr = node as any as NamedArgExpr;
        appendStringInfo(buf, "%s => ", quote_identifier(na.name));
        get_rule_expr(na.arg as any as Node, context, showimplicit);
      }
      break;
    case T_OpExpr:
      get_oper_expr(node as any as OpExpr, context);
      break;
    case T_DistinctExpr:
      {
        const expr: OpExpr = node as any as OpExpr;
        const args: List = expr.args;
        const arg1: Node = list_nth_cell(args, 0).ptr_value;
        const arg2: Node = list_nth_cell(args, 1).ptr_value;
        if ((context.prettyFlags & 0x1) === 0) {
          appendStringInfoChar(buf, 40 /* '(' */);
        }
        get_rule_expr_paren(arg1, context, true, node);
        appendStringInfoString(buf, $(" IS DISTINCT FROM "));
        get_rule_expr_paren(arg2, context, true, node);
        if ((context.prettyFlags & 0x1) === 0) {
          appendStringInfoChar(buf, 41 /* ')' */);
        }
      }
      break;
    case T_NullIfExpr:
      {
        const nullifexpr: OpExpr = node as any as OpExpr;
        appendStringInfoString(buf, $("NULLIF("));
        get_rule_expr(nullifexpr.args as any as Node, context, true);
        appendStringInfoChar(buf, 41 /* ')' */);
      }
      break;
    case T_ScalarArrayOpExpr:
      {
        const expr: ScalarArrayOpExpr = node as any as ScalarArrayOpExpr;
        const args: List = expr.args;
        const arg1: Node = list_nth_cell(args, 0).ptr_value;
        const arg2: Node = list_nth_cell(args, 1).ptr_value;
        if ((context.prettyFlags & 0x1) === 0) {
          appendStringInfoChar(buf, 40 /* '(' */);
        }
        get_rule_expr_paren(arg1, context, true, node);
        appendStringInfo(buf, " %s %s (", generate_operator_name(expr.opno, exprType(arg1), get_base_element_type(exprType(arg2))), expr.useOr ? $("ANY") : $("ALL"));
        get_rule_expr_paren(arg2, context, true, node);
        // There's inherent ambiguity in "x op ANY/ALL (y)" when y is
        // a bare sub-SELECT.  Since we're here, the sub-SELECT must
        // be meant as a scalar sub-SELECT yielding an array value to
        // be used in ScalarArrayOpExpr; but the grammar will
        // preferentially interpret such a construct as an ANY/ALL
        // SubLink.  To prevent misparsing the output that way, insert
        // a dummy coercion (which will be stripped by parse analysis,
        // so no inefficiency is added in dump and reload).  This is
        // indeed most likely what the user wrote to get the construct
        // accepted in the first place.
        if (arg2.type === T_SubLink && (arg2 as any as SubLink).subLinkType === EXPR_SUBLINK) {
          appendStringInfo(buf, "::%s", format_type_with_typemod(exprType(arg2), exprTypmod(arg2)));
        }
        appendStringInfoChar(buf, 41 /* ')' */);
        if ((context.prettyFlags & 0x1) === 0) {
          appendStringInfoChar(buf, 41 /* ')' */);
        }
      }
      break;
    case T_BoolExpr:
      {
        const expr: BoolExpr = node as any as BoolExpr;
        const first_arg: Node = list_nth_cell(expr.args, 0).ptr_value;
        let arg: ListCell = null;
        switch (expr.boolop) {
          case AND_EXPR:
            if ((context.prettyFlags & 0x1) === 0) {
              appendStringInfoChar(buf, 40 /* '(' */);
            }
            get_rule_expr_paren(first_arg, context, false, node);
            for (let arg__state = for_each_from_setup(expr.args, 1); arg__state.l !== null && arg__state.i < arg__state.l.length ? (arg = ListCell.at(arg__state.l.elements, arg__state.i), 1) : (arg = null, 0); arg__state.i++) {
              appendStringInfoString(buf, $(" AND "));
              get_rule_expr_paren(arg.ptr_value, context, false, node);
            }
            if ((context.prettyFlags & 0x1) === 0) {
              appendStringInfoChar(buf, 41 /* ')' */);
            }
            break;
          case OR_EXPR:
            if ((context.prettyFlags & 0x1) === 0) {
              appendStringInfoChar(buf, 40 /* '(' */);
            }
            get_rule_expr_paren(first_arg, context, false, node);
            for (let arg__state = for_each_from_setup(expr.args, 1); arg__state.l !== null && arg__state.i < arg__state.l.length ? (arg = ListCell.at(arg__state.l.elements, arg__state.i), 1) : (arg = null, 0); arg__state.i++) {
              appendStringInfoString(buf, $(" OR "));
              get_rule_expr_paren(arg.ptr_value, context, false, node);
            }
            if ((context.prettyFlags & 0x1) === 0) {
              appendStringInfoChar(buf, 41 /* ')' */);
            }
            break;
          case NOT_EXPR:
            if ((context.prettyFlags & 0x1) === 0) {
              appendStringInfoChar(buf, 40 /* '(' */);
            }
            appendStringInfoString(buf, $("NOT "));
            get_rule_expr_paren(first_arg, context, false, node);
            if ((context.prettyFlags & 0x1) === 0) {
              appendStringInfoChar(buf, 41 /* ')' */);
            }
            break;
          default:
            throw elog(21, $c, 9574, 'get_rule_expr')("unrecognized boolop: %d", expr.boolop | 0);
        }
      }
      break;
    case T_SubLink:
      get_sublink_expr(node as any as SubLink, context);
      break;
    case T_SubPlan:
      {
        const subplan: SubPlan = node as any as SubPlan;
        // We cannot see an already-planned subplan in rule deparsing,
        // only while EXPLAINing a query plan.  We don't try to
        // reconstruct the original SQL, just reference the subplan
        // that appears elsewhere in EXPLAIN's result.  It does seem
        // useful to show the subLinkType and testexpr (if any), and
        // we also note whether the subplan will be hashed.
        switch (subplan.subLinkType) {
          case EXISTS_SUBLINK:
            appendStringInfoString(buf, $("EXISTS("));
            break;
          case ALL_SUBLINK:
            appendStringInfoString(buf, $("(ALL "));
            break;
          case ANY_SUBLINK:
            appendStringInfoString(buf, $("(ANY "));
            break;
          case ROWCOMPARE_SUBLINK:
            // Parenthesizing the testexpr seems sufficient
            appendStringInfoChar(buf, 40 /* '(' */);
            break;
          case EXPR_SUBLINK:
            // No need to decorate these subplan references
            appendStringInfoChar(buf, 40 /* '(' */);
            break;
          case MULTIEXPR_SUBLINK:
            // MULTIEXPR isn't executed in the normal way
            appendStringInfoString(buf, $("(rescan "));
            break;
          case ARRAY_SUBLINK:
            appendStringInfoString(buf, $("ARRAY("));
            break;
          case CTE_SUBLINK:
            // This case is unreachable within expressions
            appendStringInfoString(buf, $("CTE("));
            break;
        }
        if (subplan.testexpr !== null) {
          let dpns: deparse_namespace = null;
          // Push SubPlan into ancestors list while deparsing
          // testexpr, so that we can handle PARAM_EXEC references
          // to the SubPlan's paramIds.  (This makes it look like
          // the SubPlan is an "ancestor" of the current plan node,
          // which is a little weird, but it does no harm.)  In this
          // path, we don't need to mention the SubPlan explicitly,
          // because the referencing Params will show its existence.
          dpns = list_nth_cell(context.namespaces, 0).ptr_value;
          dpns.ancestors = lcons(subplan, dpns.ancestors);
          get_rule_expr(subplan.testexpr, context, showimplicit);
          appendStringInfoChar(buf, 41 /* ')' */);
          dpns.ancestors = list_delete_first(dpns.ancestors);
        } else {
          let nameprefix: Ptr = null;
          // No referencing Params, so show the SubPlan's name
          if (subplan.isInitPlan) {
            nameprefix = $("InitPlan ");
          } else {
            nameprefix = $("SubPlan ");
          }
          if (subplan.useHashTable) {
            appendStringInfo(buf, "hashed %s%s)", nameprefix, subplan.plan_name);
          } else {
            appendStringInfo(buf, "%s%s)", nameprefix, subplan.plan_name);
          }
        }
      }
      break;
    case T_AlternativeSubPlan:
      {
        const asplan: AlternativeSubPlan = node as any as AlternativeSubPlan;
        let lc: ListCell = null;
        // This case cannot be reached in normal usage, since no
        // AlternativeSubPlan can appear either in parsetrees or
        // finished plan trees.  We keep it just in case somebody
        // wants to use this code to print planner data structures.
        appendStringInfoString(buf, $("(alternatives: "));
        for (let lc__state = { l: asplan.subplans, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const splan: SubPlan = lc.ptr_value;
          let nameprefix: Ptr = null;
          if (splan.isInitPlan) {
            nameprefix = $("InitPlan ");
          } else {
            nameprefix = $("SubPlan ");
          }
          if (splan.useHashTable) {
            appendStringInfo(buf, "hashed %s%s", nameprefix, splan.plan_name);
          } else {
            appendStringInfo(buf, "%s%s", nameprefix, splan.plan_name);
          }
          if (lnext(asplan.subplans, lc)) {
            appendStringInfoString(buf, $(" or "));
          }
        }
        appendStringInfoChar(buf, 41 /* ')' */);
      }
      break;
    case T_FieldSelect:
      {
        const fselect: FieldSelect = node as any as FieldSelect;
        const arg: Node = fselect.arg as any as Node;
        const fno: number = fselect.fieldnum;
        let fieldname: Ptr = null;
        let need_parens: boolean = false;
        // Parenthesize the argument unless it's a SubscriptingRef or
        // another FieldSelect.  Note in particular that it would be
        // WRONG to not parenthesize a Var argument; simplicity is not
        // the issue here, having the right number of names is.
        need_parens = arg.type !== T_SubscriptingRef && arg.type !== T_FieldSelect;
        if (need_parens) {
          appendStringInfoChar(buf, 40 /* '(' */);
        }
        get_rule_expr(arg, context, true);
        if (need_parens) {
          appendStringInfoChar(buf, 41 /* ')' */);
        }
        // Get and print the field name.
        fieldname = get_name_for_var_field(arg as any as Var, fno, 0, context);
        appendStringInfo(buf, ".%s", quote_identifier(fieldname));
      }
      break;
    case T_FieldStore:
      {
        const fstore: FieldStore = node as any as FieldStore;
        let need_parens: boolean = false;
        // There is no good way to represent a FieldStore as real SQL,
        // so decompilation of INSERT or UPDATE statements should
        // always use processIndirection as part of the
        // statement-level syntax.  We should only get here when
        // EXPLAIN tries to print the targetlist of a plan resulting
        // from such a statement.  The plan case is even harder than
        // ordinary rules would be, because the planner tries to
        // collapse multiple assignments to the same field or subfield
        // into one FieldStore; so we can see a list of target fields
        // not just one, and the arguments could be FieldStores
        // themselves.  We don't bother to try to print the target
        // field names; we just print the source arguments, with a
        // ROW() around them if there's more than one.  This isn't
        // terribly complete, but it's probably good enough for
        // EXPLAIN's purposes; especially since anything more would be
        // either hopelessly confusing or an even poorer
        // representation of what the plan is actually doing.
        need_parens = list_length(fstore.newvals) !== 1;
        if (need_parens) {
          appendStringInfoString(buf, $("ROW("));
        }
        get_rule_expr(fstore.newvals as any as Node, context, showimplicit);
        if (need_parens) {
          appendStringInfoChar(buf, 41 /* ')' */);
        }
      }
      break;
    case T_RelabelType:
      {
        const relabel: RelabelType = node as any as RelabelType;
        const arg: Node = relabel.arg as any as Node;
        if (relabel.relabelformat === COERCE_IMPLICIT_CAST && !showimplicit) {
          // don't show the implicit cast
          get_rule_expr_paren(arg, context, false, node);
        } else {
          get_coercion_expr(arg, context, relabel.resulttype, relabel.resulttypmod, node);
        }
      }
      break;
    case T_CoerceViaIO:
      {
        const iocoerce: CoerceViaIO = node as any as CoerceViaIO;
        const arg: Node = iocoerce.arg as any as Node;
        if (iocoerce.coerceformat === COERCE_IMPLICIT_CAST && !showimplicit) {
          // don't show the implicit cast
          get_rule_expr_paren(arg, context, false, node);
        } else {
          get_coercion_expr(arg, context, iocoerce.resulttype, -1, node);
        }
      }
      break;
    case T_ArrayCoerceExpr:
      {
        const acoerce: ArrayCoerceExpr = node as any as ArrayCoerceExpr;
        const arg: Node = acoerce.arg as any as Node;
        if (acoerce.coerceformat === COERCE_IMPLICIT_CAST && !showimplicit) {
          // don't show the implicit cast
          get_rule_expr_paren(arg, context, false, node);
        } else {
          get_coercion_expr(arg, context, acoerce.resulttype, acoerce.resulttypmod, node);
        }
      }
      break;
    case T_ConvertRowtypeExpr:
      {
        const convert: ConvertRowtypeExpr = node as any as ConvertRowtypeExpr;
        const arg: Node = convert.arg as any as Node;
        if (convert.convertformat === COERCE_IMPLICIT_CAST && !showimplicit) {
          // don't show the implicit cast
          get_rule_expr_paren(arg, context, false, node);
        } else {
          get_coercion_expr(arg, context, convert.resulttype, -1, node);
        }
      }
      break;
    case T_CollateExpr:
      {
        const collate: CollateExpr = node as any as CollateExpr;
        const arg: Node = collate.arg as any as Node;
        if ((context.prettyFlags & 0x1) === 0) {
          appendStringInfoChar(buf, 40 /* '(' */);
        }
        get_rule_expr_paren(arg, context, showimplicit, node);
        appendStringInfo(buf, " COLLATE %s", generate_collation_name(collate.collOid));
        if ((context.prettyFlags & 0x1) === 0) {
          appendStringInfoChar(buf, 41 /* ')' */);
        }
      }
      break;
    case T_CaseExpr:
      {
        const caseexpr: CaseExpr = node as any as CaseExpr;
        let temp: ListCell = null;
        appendContextKeyword(context, $("CASE"), 0, PRETTYINDENT_VAR, 0);
        if (caseexpr.arg) {
          appendStringInfoChar(buf, 32 /* ' ' */);
          get_rule_expr(caseexpr.arg as any as Node, context, true);
        }
        for (let temp__state = { l: caseexpr.args, i: 0 } as ForEachState; temp__state.l !== null && temp__state.i < temp__state.l.length ? (temp = ListCell.at(temp__state.l.elements, temp__state.i), 1) : (temp = null, 0); temp__state.i++) {
          const when: CaseWhen = temp.ptr_value;
          let w: Node = when.expr as any as Node;
          if (caseexpr.arg) {
            // The parser should have produced WHEN clauses of the
            // form "CaseTestExpr = RHS", possibly with an
            // implicit coercion inserted above the CaseTestExpr.
            // For accurate decompilation of rules it's essential
            // that we show just the RHS.  However in an
            // expression that's been through the optimizer, the
            // WHEN clause could be almost anything (since the
            // equality operator could have been expanded into an
            // inline function).  If we don't recognize the form
            // of the WHEN clause, just punt and display it as-is.
            if (w.type === T_OpExpr) {
              const args: List = (w as any as OpExpr).args;
              if (list_length(args) === 2 && strip_implicit_coercions(list_nth_cell(args, 0).ptr_value).type === T_CaseTestExpr) {
                w = list_nth_cell(args, 1).ptr_value;
              }
            }
          }
          if ((context.prettyFlags & 0x2) === 0) {
            appendStringInfoChar(buf, 32 /* ' ' */);
          }
          appendContextKeyword(context, $("WHEN "), 0, 0, 0);
          get_rule_expr(w, context, false);
          appendStringInfoString(buf, $(" THEN "));
          get_rule_expr(when.result as any as Node, context, true);
        }
        if ((context.prettyFlags & 0x2) === 0) {
          appendStringInfoChar(buf, 32 /* ' ' */);
        }
        appendContextKeyword(context, $("ELSE "), 0, 0, 0);
        get_rule_expr(caseexpr.defresult as any as Node, context, true);
        if ((context.prettyFlags & 0x2) === 0) {
          appendStringInfoChar(buf, 32 /* ' ' */);
        }
        appendContextKeyword(context, $("END"), -PRETTYINDENT_VAR, 0, 0);
      }
      break;
    case T_CaseTestExpr:
      {
        // Normally we should never get here, since for expressions
        // that can contain this node type we attempt to avoid
        // recursing to it.  But in an optimized expression we might
        // be unable to avoid that (see comments for CaseExpr).  If we
        // do see one, print it as CASE_TEST_EXPR.
        appendStringInfoString(buf, $("CASE_TEST_EXPR"));
      }
      break;
    case T_ArrayExpr:
      {
        const arrayexpr: ArrayExpr = node as any as ArrayExpr;
        appendStringInfoString(buf, $("ARRAY["));
        get_rule_expr(arrayexpr.elements as any as Node, context, true);
        appendStringInfoChar(buf, 93 /* ']' */);
        // If the array isn't empty, we assume its elements are
        // coerced to the desired type.  If it's empty, though, we
        // need an explicit coercion to the array type.
        if (arrayexpr.elements === null) {
          appendStringInfo(buf, "::%s", format_type_with_typemod(arrayexpr.array_typeid, -1));
        }
      }
      break;
    case T_RowExpr:
      {
        const rowexpr: RowExpr = node as any as RowExpr;
        let tupdesc: TupleDescData = null;
        let arg: ListCell = null;
        let i: number = 0;
        let sep: Ptr = null;
        // If it's a named type and not RECORD, we may have to skip
        // dropped columns and/or claim there are NULLs for added
        // columns.
        if (rowexpr.row_typeid !== RECORDOID) {
          tupdesc = lookup_rowtype_tupdesc(rowexpr.row_typeid, -1);
        }
        // SQL99 allows "ROW" to be omitted when there is more than
        // one column, but for simplicity we always print it.
        appendStringInfoString(buf, $("ROW("));
        sep = $("");
        i = 0;
        for (let arg__state = { l: rowexpr.args, i: 0 } as ForEachState; arg__state.l !== null && arg__state.i < arg__state.l.length ? (arg = ListCell.at(arg__state.l.elements, arg__state.i), 1) : (arg = null, 0); arg__state.i++) {
          const e: Node = arg.ptr_value;
          if (tupdesc === null || !TupleDescCompactAttr(tupdesc, i).attisdropped) {
            appendStringInfoString(buf, sep);
            // Whole-row Vars need special treatment here
            get_rule_expr_toplevel(e, context, true);
            sep = $(", ");
          }
          i++;
        }
        if (tupdesc !== null) {
          while (i < tupdesc.natts) {
            if (!TupleDescCompactAttr(tupdesc, i).attisdropped) {
              appendStringInfoString(buf, sep);
              appendStringInfoString(buf, $("NULL"));
              sep = $(", ");
            }
            i++;
          }
          if (tupdesc.tdrefcount >= 0) {
            DecrTupleDescRefCount(tupdesc);
          }
        }
        appendStringInfoChar(buf, 41 /* ')' */);
        if (rowexpr.row_format === COERCE_EXPLICIT_CAST) {
          appendStringInfo(buf, "::%s", format_type_with_typemod(rowexpr.row_typeid, -1));
        }
      }
      break;
    case T_RowCompareExpr:
      {
        const rcexpr: RowCompareExpr = node as any as RowCompareExpr;
        // SQL99 allows "ROW" to be omitted when there is more than
        // one column, but for simplicity we always print it.  Within
        // a ROW expression, whole-row Vars need special treatment, so
        // use get_rule_list_toplevel.
        appendStringInfoString(buf, $("(ROW("));
        get_rule_list_toplevel(rcexpr.largs, context, true);
        // We assume that the name of the first-column operator will
        // do for all the rest too.  This is definitely open to
        // failure, eg if some but not all operators were renamed
        // since the construct was parsed, but there seems no way to
        // be perfect.
        appendStringInfo(buf, ") %s ROW(", generate_operator_name(list_nth_cell(rcexpr.opnos, 0).oid_value, exprType(list_nth_cell(rcexpr.largs, 0).ptr_value), exprType(list_nth_cell(rcexpr.rargs, 0).ptr_value)));
        get_rule_list_toplevel(rcexpr.rargs, context, true);
        appendStringInfoString(buf, $("))"));
      }
      break;
    case T_CoalesceExpr:
      {
        const coalesceexpr: CoalesceExpr = node as any as CoalesceExpr;
        appendStringInfoString(buf, $("COALESCE("));
        get_rule_expr(coalesceexpr.args as any as Node, context, true);
        appendStringInfoChar(buf, 41 /* ')' */);
      }
      break;
    case T_MinMaxExpr:
      {
        const minmaxexpr: MinMaxExpr = node as any as MinMaxExpr;
        switch (minmaxexpr.op) {
          case IS_GREATEST:
            appendStringInfoString(buf, $("GREATEST("));
            break;
          case IS_LEAST:
            appendStringInfoString(buf, $("LEAST("));
            break;
        }
        get_rule_expr(minmaxexpr.args as any as Node, context, true);
        appendStringInfoChar(buf, 41 /* ')' */);
      }
      break;
    case T_SQLValueFunction:
      {
        const svf: SQLValueFunction = node as any as SQLValueFunction;
        // Note: this code knows that typmod for time, timestamp, and
        // timestamptz just prints as integer.
        switch (svf.op) {
          case SVFOP_CURRENT_DATE:
            appendStringInfoString(buf, $("CURRENT_DATE"));
            break;
          case SVFOP_CURRENT_TIME:
            appendStringInfoString(buf, $("CURRENT_TIME"));
            break;
          case SVFOP_CURRENT_TIME_N:
            appendStringInfo(buf, "CURRENT_TIME(%d)", svf.typmod);
            break;
          case SVFOP_CURRENT_TIMESTAMP:
            appendStringInfoString(buf, $("CURRENT_TIMESTAMP"));
            break;
          case SVFOP_CURRENT_TIMESTAMP_N:
            appendStringInfo(buf, "CURRENT_TIMESTAMP(%d)", svf.typmod);
            break;
          case SVFOP_LOCALTIME:
            appendStringInfoString(buf, $("LOCALTIME"));
            break;
          case SVFOP_LOCALTIME_N:
            appendStringInfo(buf, "LOCALTIME(%d)", svf.typmod);
            break;
          case SVFOP_LOCALTIMESTAMP:
            appendStringInfoString(buf, $("LOCALTIMESTAMP"));
            break;
          case SVFOP_LOCALTIMESTAMP_N:
            appendStringInfo(buf, "LOCALTIMESTAMP(%d)", svf.typmod);
            break;
          case SVFOP_CURRENT_ROLE:
            appendStringInfoString(buf, $("CURRENT_ROLE"));
            break;
          case SVFOP_CURRENT_USER:
            appendStringInfoString(buf, $("CURRENT_USER"));
            break;
          case SVFOP_USER:
            appendStringInfoString(buf, $("USER"));
            break;
          case SVFOP_SESSION_USER:
            appendStringInfoString(buf, $("SESSION_USER"));
            break;
          case SVFOP_CURRENT_CATALOG:
            appendStringInfoString(buf, $("CURRENT_CATALOG"));
            break;
          case SVFOP_CURRENT_SCHEMA:
            appendStringInfoString(buf, $("CURRENT_SCHEMA"));
            break;
        }
      }
      break;
    case T_XmlExpr:
      {
        const xexpr: XmlExpr = node as any as XmlExpr;
        let needcomma: boolean = false;
        let arg: ListCell = null;
        let narg: ListCell = null;
        let con: Const = null;
        switch (xexpr.op) {
          case IS_XMLCONCAT:
            appendStringInfoString(buf, $("XMLCONCAT("));
            break;
          case IS_XMLELEMENT:
            appendStringInfoString(buf, $("XMLELEMENT("));
            break;
          case IS_XMLFOREST:
            appendStringInfoString(buf, $("XMLFOREST("));
            break;
          case IS_XMLPARSE:
            appendStringInfoString(buf, $("XMLPARSE("));
            break;
          case IS_XMLPI:
            appendStringInfoString(buf, $("XMLPI("));
            break;
          case IS_XMLROOT:
            appendStringInfoString(buf, $("XMLROOT("));
            break;
          case IS_XMLSERIALIZE:
            appendStringInfoString(buf, $("XMLSERIALIZE("));
            break;
          case IS_DOCUMENT:
            // postfix test, like IS NULL: not self-delimiting
            if ((context.prettyFlags & 0x1) === 0) {
              appendStringInfoChar(buf, 40 /* '(' */);
            }
            break;
        }
        if (xexpr.op === IS_XMLPARSE || xexpr.op === IS_XMLSERIALIZE) {
          if (xexpr.xmloption === XMLOPTION_DOCUMENT) {
            appendStringInfoString(buf, $("DOCUMENT "));
          } else {
            appendStringInfoString(buf, $("CONTENT "));
          }
        }
        if (xexpr.name) {
          appendStringInfo(buf, "NAME %s", quote_identifier(map_xml_name_to_sql_identifier(xexpr.name)));
          needcomma = true;
        }
        if (xexpr.named_args) {
          if (xexpr.op !== IS_XMLFOREST) {
            if (needcomma) {
              appendStringInfoString(buf, $(", "));
            }
            appendStringInfoString(buf, $("XMLATTRIBUTES("));
            needcomma = false;
          }
          for (let arg__state = { l1: xexpr.named_args, l2: xexpr.arg_names, i: 0 } as ForBothState; (arg = arg__state.l1 !== null && arg__state.i < arg__state.l1.length ? ListCell.at(arg__state.l1.elements, arg__state.i) : null, narg = arg__state.l2 !== null && arg__state.i < arg__state.l2.length ? ListCell.at(arg__state.l2.elements, arg__state.i) : null, arg !== null && narg !== null); arg__state.i++) {
            const e: Node = arg.ptr_value;
            const argname: Ptr = narg.ptr_value.sval;
            if (needcomma) {
              appendStringInfoString(buf, $(", "));
            }
            get_rule_expr(e, context, true);
            appendStringInfo(buf, " AS %s", quote_identifier(map_xml_name_to_sql_identifier(argname)));
            needcomma = true;
          }
          if (xexpr.op !== IS_XMLFOREST) {
            appendStringInfoChar(buf, 41 /* ')' */);
          }
        }
        if (xexpr.args) {
          if (needcomma) {
            appendStringInfoString(buf, $(", "));
          }
          switch (xexpr.op) {
            case IS_XMLCONCAT:
            case IS_XMLELEMENT:
            case IS_XMLFOREST:
            case IS_XMLPI:
            case IS_XMLSERIALIZE:
              // no extra decoration needed
              get_rule_expr(xexpr.args as any as Node, context, true);
              break;
            case IS_XMLPARSE:
              get_rule_expr(list_nth_cell(xexpr.args, 0).ptr_value, context, true);
              con = list_nth_cell(xexpr.args, 1).ptr_value;
              if (DatumGetBool(con.constvalue)) {
                appendStringInfoString(buf, $(" PRESERVE WHITESPACE"));
              } else {
                appendStringInfoString(buf, $(" STRIP WHITESPACE"));
              }
              break;
            case IS_XMLROOT:
              get_rule_expr(list_nth_cell(xexpr.args, 0).ptr_value, context, true);
              appendStringInfoString(buf, $(", VERSION "));
              con = list_nth_cell(xexpr.args, 1).ptr_value;
              if ((con as any as Node).type === T_Const && con.constisnull) {
                appendStringInfoString(buf, $("NO VALUE"));
              } else {
                get_rule_expr(con as any as Node, context, false);
              }
              con = list_nth_cell(xexpr.args, 2).ptr_value;
              if (con.constisnull) {
              } else {
                // suppress STANDALONE NO VALUE
                switch (DatumGetInt32(con.constvalue)) {
                  case XML_STANDALONE_YES:
                    appendStringInfoString(buf, $(", STANDALONE YES"));
                    break;
                  case XML_STANDALONE_NO:
                    appendStringInfoString(buf, $(", STANDALONE NO"));
                    break;
                  case XML_STANDALONE_NO_VALUE:
                    appendStringInfoString(buf, $(", STANDALONE NO VALUE"));
                    break;
                  default:
                    break;
                }
              }
              break;
            case IS_DOCUMENT:
              get_rule_expr_paren(list_nth_cell(xexpr.args, 0).ptr_value, context, false, node);
              break;
          }
        }
        if (xexpr.op === IS_XMLSERIALIZE) {
          appendStringInfo(buf, " AS %s", format_type_with_typemod(xexpr.type_, xexpr.typmod));
          if (xexpr.indent) {
            appendStringInfoString(buf, $(" INDENT"));
          } else {
            appendStringInfoString(buf, $(" NO INDENT"));
          }
        }
        if (xexpr.op === IS_DOCUMENT) {
          appendStringInfoString(buf, $(" IS DOCUMENT"));
          if ((context.prettyFlags & 0x1) === 0) {
            appendStringInfoChar(buf, 41 /* ')' */);
          }
        } else {
          appendStringInfoChar(buf, 41 /* ')' */);
        }
      }
      break;
    case T_NullTest:
      {
        const ntest: NullTest = node as any as NullTest;
        if ((context.prettyFlags & 0x1) === 0) {
          appendStringInfoChar(buf, 40 /* '(' */);
        }
        get_rule_expr_paren(ntest.arg as any as Node, context, true, node);
        // For scalar inputs, we prefer to print as IS [NOT] NULL,
        // which is shorter and traditional.  If it's a rowtype input
        // but we're applying a scalar test, must print IS [NOT]
        // DISTINCT FROM NULL to be semantically correct.
        if (ntest.argisrow || !type_is_rowtype(exprType(ntest.arg as any as Node))) {
          switch (ntest.nulltesttype) {
            case IS_NULL:
              appendStringInfoString(buf, $(" IS NULL"));
              break;
            case IS_NOT_NULL:
              appendStringInfoString(buf, $(" IS NOT NULL"));
              break;
            default:
              throw elog(21, $c, 10342, 'get_rule_expr')("unrecognized nulltesttype: %d", ntest.nulltesttype | 0);
          }
        } else {
          switch (ntest.nulltesttype) {
            case IS_NULL:
              appendStringInfoString(buf, $(" IS NOT DISTINCT FROM NULL"));
              break;
            case IS_NOT_NULL:
              appendStringInfoString(buf, $(" IS DISTINCT FROM NULL"));
              break;
            default:
              throw elog(21, $c, 10357, 'get_rule_expr')("unrecognized nulltesttype: %d", ntest.nulltesttype | 0);
          }
        }
        if ((context.prettyFlags & 0x1) === 0) {
          appendStringInfoChar(buf, 41 /* ')' */);
        }
      }
      break;
    case T_BooleanTest:
      {
        const btest: BooleanTest = node as any as BooleanTest;
        if ((context.prettyFlags & 0x1) === 0) {
          appendStringInfoChar(buf, 40 /* '(' */);
        }
        get_rule_expr_paren(btest.arg as any as Node, context, false, node);
        switch (btest.booltesttype) {
          case IS_TRUE:
            appendStringInfoString(buf, $(" IS TRUE"));
            break;
          case IS_NOT_TRUE:
            appendStringInfoString(buf, $(" IS NOT TRUE"));
            break;
          case IS_FALSE:
            appendStringInfoString(buf, $(" IS FALSE"));
            break;
          case IS_NOT_FALSE:
            appendStringInfoString(buf, $(" IS NOT FALSE"));
            break;
          case IS_UNKNOWN:
            appendStringInfoString(buf, $(" IS UNKNOWN"));
            break;
          case IS_NOT_UNKNOWN:
            appendStringInfoString(buf, $(" IS NOT UNKNOWN"));
            break;
          default:
            throw elog(21, $c, 10394, 'get_rule_expr')("unrecognized booltesttype: %d", btest.booltesttype | 0);
        }
        if ((context.prettyFlags & 0x1) === 0) {
          appendStringInfoChar(buf, 41 /* ')' */);
        }
      }
      break;
    case T_CoerceToDomain:
      {
        const ctest: CoerceToDomain = node as any as CoerceToDomain;
        const arg: Node = ctest.arg as any as Node;
        if (ctest.coercionformat === COERCE_IMPLICIT_CAST && !showimplicit) {
          // don't show the implicit cast
          get_rule_expr(arg, context, false);
        } else {
          get_coercion_expr(arg, context, ctest.resulttype, ctest.resulttypmod, node);
        }
      }
      break;
    case T_CoerceToDomainValue:
      appendStringInfoString(buf, $("VALUE"));
      break;
    case T_SetToDefault:
      appendStringInfoString(buf, $("DEFAULT"));
      break;
    case T_CurrentOfExpr:
      {
        const cexpr: CurrentOfExpr = node as any as CurrentOfExpr;
        if (cexpr.cursor_name) {
          appendStringInfo(buf, "CURRENT OF %s", quote_identifier(cexpr.cursor_name));
        } else {
          appendStringInfo(buf, "CURRENT OF $%d", cexpr.cursor_param);
        }
      }
      break;
    case T_NextValueExpr:
      {
        const nvexpr: NextValueExpr = node as any as NextValueExpr;
        // This isn't exactly nextval(), but that seems close enough
        // for EXPLAIN's purposes.
        appendStringInfoString(buf, $("nextval("));
        simple_quote_literal(buf, generate_relation_name(nvexpr.seqid, null));
        appendStringInfoChar(buf, 41 /* ')' */);
      }
      break;
    case T_InferenceElem:
      {
        const iexpr: InferenceElem = node as any as InferenceElem;
        let save_varprefix: boolean = false;
        let need_parens: boolean = false;
        // InferenceElem can only refer to target relation, so a
        // prefix is not useful, and indeed would cause parse errors.
        save_varprefix = context.varprefix;
        context.varprefix = false;
        // Parenthesize the element unless it's a simple Var or a bare
        // function call.  Follows pg_get_indexdef_worker().
        need_parens = iexpr.expr.type !== T_Var;
        if (iexpr.expr.type === T_FuncExpr && (iexpr.expr as any as FuncExpr).funcformat === COERCE_EXPLICIT_CALL) {
          need_parens = false;
        }
        if (need_parens) {
          appendStringInfoChar(buf, 40 /* '(' */);
        }
        get_rule_expr(iexpr.expr, context, false);
        if (need_parens) {
          appendStringInfoChar(buf, 41 /* ')' */);
        }
        context.varprefix = save_varprefix;
        if (iexpr.infercollid) {
          appendStringInfo(buf, " COLLATE %s", generate_collation_name(iexpr.infercollid));
        }
        // Add the operator class name, if not default
        if (iexpr.inferopclass) {
          const inferopclass: Oid = iexpr.inferopclass;
          const inferopcinputtype: Oid = get_opclass_input_type(iexpr.inferopclass);
          get_opclass_name(inferopclass, inferopcinputtype, buf);
        }
      }
      break;
    case T_ReturningExpr:
      {
        const retExpr: ReturningExpr = node as any as ReturningExpr;
        // We cannot see a ReturningExpr in rule deparsing, only while
        // EXPLAINing a query plan (ReturningExpr nodes are only ever
        // adding during query rewriting). Just display the expression
        // returned (an expanded view column).
        get_rule_expr(retExpr.retexpr as any as Node, context, showimplicit);
      }
      break;
    case T_PartitionBoundSpec:
      {
        const spec: PartitionBoundSpec = node as any as PartitionBoundSpec;
        let cell: ListCell = null;
        let sep: Ptr = null;
        if (spec.is_default) {
          appendStringInfoString(buf, $("DEFAULT"));
          break;
        }
        switch (spec.strategy) {
          case PARTITION_STRATEGY_HASH:
            appendStringInfoString(buf, $("FOR VALUES"));
            appendStringInfo(buf, " WITH (modulus %d, remainder %d)", spec.modulus, spec.remainder);
            break;
          case PARTITION_STRATEGY_LIST:
            appendStringInfoString(buf, $("FOR VALUES IN ("));
            sep = $("");
            for (let cell__state = { l: spec.listdatums, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
              const val: Const = cell.ptr_value;
              appendStringInfoString(buf, sep);
              get_const_expr(val, context, -1);
              sep = $(", ");
            }
            appendStringInfoChar(buf, 41 /* ')' */);
            break;
          case PARTITION_STRATEGY_RANGE:
            appendStringInfo(buf, "FOR VALUES FROM %s TO %s", get_range_partbound_string(spec.lowerdatums), get_range_partbound_string(spec.upperdatums));
            break;
          default:
            throw elog(21, $c, 10573, 'get_rule_expr')("unrecognized partition strategy: %d", spec.strategy);
            break;
        }
      }
      break;
    case T_JsonValueExpr:
      {
        const jve: JsonValueExpr = node as any as JsonValueExpr;
        get_rule_expr(jve.raw_expr as any as Node, context, false);
        get_json_format(jve.format, context.buf);
      }
      break;
    case T_JsonConstructorExpr:
      get_json_constructor(node as any as JsonConstructorExpr, context, false);
      break;
    case T_JsonIsPredicate:
      {
        const pred: JsonIsPredicate = node as any as JsonIsPredicate;
        if ((context.prettyFlags & 0x1) === 0) {
          appendStringInfoChar(context.buf, 40 /* '(' */);
        }
        get_rule_expr_paren(pred.expr, context, true, node);
        appendStringInfoString(context.buf, $(" IS JSON"));
        // TODO: handle FORMAT clause
        switch (pred.item_type) {
          case JS_TYPE_SCALAR:
            appendStringInfoString(context.buf, $(" SCALAR"));
            break;
          case JS_TYPE_ARRAY:
            appendStringInfoString(context.buf, $(" ARRAY"));
            break;
          case JS_TYPE_OBJECT:
            appendStringInfoString(context.buf, $(" OBJECT"));
            break;
          default:
            break;
        }
        if (pred.unique_keys) {
          appendStringInfoString(context.buf, $(" WITH UNIQUE KEYS"));
        }
        if ((context.prettyFlags & 0x1) === 0) {
          appendStringInfoChar(context.buf, 41 /* ')' */);
        }
      }
      break;
    case T_JsonExpr:
      {
        const jexpr: JsonExpr = node as any as JsonExpr;
        switch (jexpr.op) {
          case JSON_EXISTS_OP:
            appendStringInfoString(buf, $("JSON_EXISTS("));
            break;
          case JSON_QUERY_OP:
            appendStringInfoString(buf, $("JSON_QUERY("));
            break;
          case JSON_VALUE_OP:
            appendStringInfoString(buf, $("JSON_VALUE("));
            break;
          default:
            throw elog(21, $c, 10645, 'get_rule_expr')("unrecognized JsonExpr op: %d", jexpr.op | 0);
        }
        get_rule_expr(jexpr.formatted_expr, context, showimplicit);
        appendStringInfoString(buf, $(", "));
        get_json_path_spec(jexpr.path_spec, context, showimplicit);
        if (jexpr.passing_values) {
          let lc1: ListCell = null;
          let lc2: ListCell = null;
          let needcomma: boolean = false;
          appendStringInfoString(buf, $(" PASSING "));
          for (let lc1__state = { l1: jexpr.passing_names, l2: jexpr.passing_values, i: 0 } as ForBothState; (lc1 = lc1__state.l1 !== null && lc1__state.i < lc1__state.l1.length ? ListCell.at(lc1__state.l1.elements, lc1__state.i) : null, lc2 = lc1__state.l2 !== null && lc1__state.i < lc1__state.l2.length ? ListCell.at(lc1__state.l2.elements, lc1__state.i) : null, lc1 !== null && lc2 !== null); lc1__state.i++) {
            if (needcomma) {
              appendStringInfoString(buf, $(", "));
            }
            needcomma = true;
            get_rule_expr(lc2.ptr_value, context, showimplicit);
            appendStringInfo(buf, " AS %s", quote_identifier(lc1.ptr_value.sval));
          }
        }
        if (jexpr.op !== JSON_EXISTS_OP || jexpr.returning.typid !== BOOLOID) {
          get_json_returning(jexpr.returning, context.buf, jexpr.op === JSON_QUERY_OP);
        }
        get_json_expr_options(jexpr, context, (jexpr.op !== JSON_EXISTS_OP ? JSON_BEHAVIOR_NULL : JSON_BEHAVIOR_FALSE) >>> 0);
        appendStringInfoChar(buf, 41 /* ')' */);
      }
      break;
    case T_List:
      {
        let sep: Ptr = null;
        let l: ListCell = null;
        sep = $("");
        for (let l__state = { l: node as any as List, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          appendStringInfoString(buf, sep);
          get_rule_expr(l.ptr_value, context, showimplicit);
          sep = $(", ");
        }
      }
      break;
    case T_TableFunc:
      get_tablefunc(node as any as TableFunc, context, showimplicit);
      break;
    default:
      throw elog(21, $c, 10710, 'get_rule_expr')("unrecognized node type: %d", node.type | 0);
      break;
  }
}

/**
 * get_rule_expr_toplevel    - Parse back a toplevel expression
 *
 * Same as get_rule_expr(), except that if the expr is just a Var, we pass
 * istoplevel = true not false to get_variable().  This causes whole-row Vars
 * to get printed with decoration that will prevent expansion of "*".
 * We need to use this in contexts such as ROW() and VALUES(), where the
 * parser would expand "foo.*" appearing at top level.  (In principle we'd
 * use this in get_target_list() too, but that has additional worries about
 * whether to print AS, so it needs to invoke get_variable() directly anyway.)
 */
export function get_rule_expr_toplevel(node: Node, context: deparse_context, showimplicit: boolean): void {
  if (node !== null && node.type === T_Var) {
    get_variable(node as any as Var, 0, true, context);
  } else {
    get_rule_expr(node, context, showimplicit);
  }
}

/**
 * get_rule_list_toplevel    - Parse back a list of toplevel expressions
 *
 * Apply get_rule_expr_toplevel() to each element of a List.
 *
 * This adds commas between the expressions, but caller is responsible
 * for printing surrounding decoration.
 */
export function get_rule_list_toplevel(lst: List, context: deparse_context, showimplicit: boolean): void {
  let sep: Ptr = null;
  let lc: ListCell = null;
  sep = $("");
  for (let lc__state = { l: lst, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const e: Node = lc.ptr_value;
    appendStringInfoString(context.buf, sep);
    get_rule_expr_toplevel(e, context, showimplicit);
    sep = $(", ");
  }
}

/**
 * get_rule_expr_funccall    - Parse back a function-call expression
 *
 * Same as get_rule_expr(), except that we guarantee that the output will
 * look like a function call, or like one of the things the grammar treats as
 * equivalent to a function call (see the func_expr_windowless production).
 * This is needed in places where the grammar uses func_expr_windowless and
 * you can't substitute a parenthesized a_expr.  If what we have isn't going
 * to look like a function call, wrap it in a dummy CAST() expression, which
 * will satisfy the grammar --- and, indeed, is likely what the user wrote to
 * produce such a thing.
 */
export function get_rule_expr_funccall(node: Node, context: deparse_context, showimplicit: boolean): void {
  if (looks_like_function(node)) {
    get_rule_expr(node, context, showimplicit);
  } else {
    const buf: StringInfoData = context.buf;
    appendStringInfoString(buf, $("CAST("));
    // no point in showing any top-level implicit cast
    get_rule_expr(node, context, false);
    appendStringInfo(buf, " AS %s)", format_type_with_typemod(exprType(node), exprTypmod(node)));
  }
}

/**
 * Helper function to identify node types that satisfy func_expr_windowless.
 * If in doubt, "false" is always a safe answer.
 */
export function looks_like_function(node: Node): boolean {
  if (node === null) {
    return false; // probably shouldn't happen
  }
  switch (node.type) {
    case T_FuncExpr:
      // OK if it will print as a normal function call
      if ((node as any as FuncExpr).funcformat === COERCE_EXPLICIT_CALL) {
        return true;
      }
      // SQL_SYNTAX needs case-by-case analysis; all else is unsafe
      if ((node as any as FuncExpr).funcformat !== COERCE_SQL_SYNTAX) {
        return false;
      }
      // Most SQL-syntax functions are accepted by func_expr_windowless,
      // but get_func_sql_syntax() prints AT TIME ZONE, AT LOCAL,
      // OVERLAPS and IS xxx NORMALIZED in forms that aren't accepted.
      // All of the associated functions must be listed here.
      switch ((node as any as FuncExpr).funcid) {
        // AT TIME ZONE:
        case F_TIMEZONE_INTERVAL_TIMESTAMP:
        case F_TIMEZONE_INTERVAL_TIMESTAMPTZ:
        case F_TIMEZONE_INTERVAL_TIMETZ:
        case F_TIMEZONE_TEXT_TIMESTAMP:
        case F_TIMEZONE_TEXT_TIMESTAMPTZ:
        case F_TIMEZONE_TEXT_TIMETZ:
        // AT LOCAL:
        case F_TIMEZONE_TIMESTAMP:
        case F_TIMEZONE_TIMESTAMPTZ:
        case F_TIMEZONE_TIMETZ:
        // OVERLAPS:
        case F_OVERLAPS_TIMESTAMPTZ_INTERVAL_TIMESTAMPTZ_INTERVAL:
        case F_OVERLAPS_TIMESTAMPTZ_INTERVAL_TIMESTAMPTZ_TIMESTAMPTZ:
        case F_OVERLAPS_TIMESTAMPTZ_TIMESTAMPTZ_TIMESTAMPTZ_INTERVAL:
        case F_OVERLAPS_TIMESTAMPTZ_TIMESTAMPTZ_TIMESTAMPTZ_TIMESTAMPTZ:
        case F_OVERLAPS_TIMESTAMP_INTERVAL_TIMESTAMP_INTERVAL:
        case F_OVERLAPS_TIMESTAMP_INTERVAL_TIMESTAMP_TIMESTAMP:
        case F_OVERLAPS_TIMESTAMP_TIMESTAMP_TIMESTAMP_INTERVAL:
        case F_OVERLAPS_TIMESTAMP_TIMESTAMP_TIMESTAMP_TIMESTAMP:
        case F_OVERLAPS_TIMETZ_TIMETZ_TIMETZ_TIMETZ:
        case F_OVERLAPS_TIME_INTERVAL_TIME_INTERVAL:
        case F_OVERLAPS_TIME_INTERVAL_TIME_TIME:
        case F_OVERLAPS_TIME_TIME_TIME_INTERVAL:
        case F_OVERLAPS_TIME_TIME_TIME_TIME:
        // IS xxx NORMALIZED:
        case F_IS_NORMALIZED:
          return false;
        default:
          break;
      }
      return true;
    case T_NullIfExpr:
    case T_CoalesceExpr:
    case T_MinMaxExpr:
    case T_SQLValueFunction:
    case T_JsonExpr:
      // these are all accepted by func_expr_common_subexpr
      return true;
    case T_XmlExpr:
      // all but IS DOCUMENT, which is a postfix test
      return (node as any as XmlExpr).op !== IS_DOCUMENT;
    default:
      break;
  }
  return false;
}

/** get_oper_expr      - Parse back an OpExpr node */
export function get_oper_expr(expr: OpExpr, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  const opno: Oid = expr.opno;
  const args: List = expr.args;
  if ((context.prettyFlags & 0x1) === 0) {
    appendStringInfoChar(buf, 40 /* '(' */);
  }
  if (list_length(args) === 2) {
    // binary operator
    const arg1: Node = list_nth_cell(args, 0).ptr_value;
    const arg2: Node = list_nth_cell(args, 1).ptr_value;
    get_rule_expr_paren(arg1, context, true, expr as any as Node);
    appendStringInfo(buf, " %s ", generate_operator_name(opno, exprType(arg1), exprType(arg2)));
    get_rule_expr_paren(arg2, context, true, expr as any as Node);
  } else {
    // prefix operator
    const arg: Node = list_nth_cell(args, 0).ptr_value;
    appendStringInfo(buf, "%s ", generate_operator_name(opno, InvalidOid, exprType(arg)));
    get_rule_expr_paren(arg, context, true, expr as any as Node);
  }
  if ((context.prettyFlags & 0x1) === 0) {
    appendStringInfoChar(buf, 41 /* ')' */);
  }
}

/** get_func_expr      - Parse back a FuncExpr node */
export function get_func_expr(expr: FuncExpr, context: deparse_context, showimplicit: boolean): void {
  const buf: StringInfoData = context.buf;
  const funcoid: Oid = expr.funcid;
  let nargs: number = 0;
  let argnames: List = null;
  const use_variadic = [false];
  let l: ListCell = null;
  // If the function call came from an implicit coercion, then just show the
  // first argument --- unless caller wants to see implicit coercions.
  if (expr.funcformat === COERCE_IMPLICIT_CAST && !showimplicit) {
    get_rule_expr_paren(list_nth_cell(expr.args, 0).ptr_value, context, false, expr as any as Node);
    return;
  }
  // If the function call came from a cast, then show the first argument
  // plus an explicit cast operation.
  if (expr.funcformat === COERCE_EXPLICIT_CAST || expr.funcformat === COERCE_IMPLICIT_CAST) {
    const arg: Node = list_nth_cell(expr.args, 0).ptr_value;
    const rettype: Oid = expr.funcresulttype;
    const coercedTypmod = [0];
    // Get the typmod if this is a length-coercion function
    exprIsLengthCoercion(expr as any as Node, coercedTypmod);
    get_coercion_expr(arg, context, rettype, coercedTypmod[0], expr as any as Node);
    return;
  }
  // If the function was called using one of the SQL spec's random special
  // syntaxes, try to reproduce that.  If we don't recognize the function,
  // fall through.
  if (expr.funcformat === COERCE_SQL_SYNTAX) {
    if (get_func_sql_syntax(expr, context)) {
      return;
    }
  }
  // Normal function: display as proname(args).  First we need to extract
  // the argument datatypes.
  if (list_length(expr.args) > FUNC_MAX_ARGS) {
    throw ereport(21, $c, 10972, 'get_func_expr')(errcode(50856197), errmsg("too many arguments"));
  }
  nargs = 0;
  argnames = null;
  const argtypes = numbers(Uint32Array, 100);
  for (let l__state = { l: expr.args, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const arg: Node = l.ptr_value;
    if (arg.type === T_NamedArgExpr) {
      argnames = lappend(argnames, (arg as any as NamedArgExpr).name);
    }
    argtypes[nargs] = exprType(arg);
    nargs++;
  }
  appendStringInfo(buf, "%s(", generate_function_name(funcoid, nargs, argnames, argtypes, expr.funcvariadic, use_variadic, context.inGroupBy));
  nargs = 0;
  for (let l__state = { l: expr.args, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    if (nargs++ > 0) {
      appendStringInfoString(buf, $(", "));
    }
    if (use_variadic[0] && lnext(expr.args, l) === null) {
      appendStringInfoString(buf, $("VARIADIC "));
    }
    get_rule_expr(l.ptr_value, context, true);
  }
  appendStringInfoChar(buf, 41 /* ')' */);
}

/** get_agg_expr      - Parse back an Aggref node */
export function get_agg_expr(aggref: Aggref, context: deparse_context, original_aggref: Aggref): void {
  get_agg_expr_helper(aggref, context, original_aggref, null, null, false);
}

/**
 * get_agg_expr_helper    - subroutine for get_agg_expr and
 *             get_json_agg_constructor
 */
export function get_agg_expr_helper(aggref: Aggref, context: deparse_context, original_aggref: Aggref, funcname: Ptr, options: Ptr, is_json_objectagg: boolean): void {
  const buf: StringInfoData = context.buf;
  let nargs: number = 0;
  const use_variadic = [false];
  // For a combining aggregate, we look up and deparse the corresponding
  // partial aggregate instead.  This is necessary because our input
  // argument list has been replaced; the new argument list always has just
  // one element, which will point to a partial Aggref that supplies us with
  // transition states to combine.
  if ((aggref.aggsplit & 0x1) !== 0) {
    let tle: TargetEntry = null;
    tle = list_nth_cell(aggref.args, 0).ptr_value;
    resolve_special_varno(tle.expr as any as Node, context, get_agg_combine_expr, original_aggref);
    return;
  }
  // Mark as PARTIAL, if appropriate.  We look to the original aggref so as
  // to avoid printing this when recursing from the code just above.
  if ((original_aggref.aggsplit & 0x2) !== 0) {
    appendStringInfoString(buf, $("PARTIAL "));
  }
  const argtypes = numbers(Uint32Array, 100);
  // Extract the argument types as seen by the parser
  nargs = get_aggregate_argtypes(aggref, argtypes);
  if (funcname === null) {
    funcname = generate_function_name(aggref.aggfnoid, nargs, null, argtypes, aggref.aggvariadic, use_variadic, context.inGroupBy);
  }
  // Print the aggregate name, schema-qualified if needed
  appendStringInfo(buf, "%s(%s", funcname, aggref.aggdistinct !== null ? $("DISTINCT ") : $(""));
  if (aggref.aggkind !== 110 /* 'n' */) {
    // Ordered-set aggregates do not use "*" syntax.  Also, we needn't
    // worry about inserting VARIADIC.  So we can just dump the direct
    // args as-is.
    get_rule_expr(aggref.aggdirectargs as any as Node, context, true);
    appendStringInfoString(buf, $(") WITHIN GROUP (ORDER BY "));
    get_rule_orderby(aggref.aggorder, aggref.args, false, context);
  } else {
    // aggstar can be set only in zero-argument aggregates
    if (aggref.aggstar) {
      appendStringInfoChar(buf, 42 /* \x2a */);
    } else {
      let l: ListCell = null;
      let i: number = 0;
      i = 0;
      for (let l__state = { l: aggref.args, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        const tle: TargetEntry = l.ptr_value;
        const arg: Node = tle.expr as any as Node;
        if (tle.resjunk) {
          continue;
        }
        if (i++ > 0) {
          if (is_json_objectagg) {
            // the ABSENT ON NULL and WITH UNIQUE args are printed
            // separately, so ignore them here
            if (i > 2) {
              break;
            }
            appendStringInfoString(buf, $(" : "));
          } else {
            appendStringInfoString(buf, $(", "));
          }
        }
        if (use_variadic[0] && i === nargs) {
          appendStringInfoString(buf, $("VARIADIC "));
        }
        get_rule_expr(arg, context, true);
      }
    }
    if (aggref.aggorder !== null) {
      appendStringInfoString(buf, $(" ORDER BY "));
      get_rule_orderby(aggref.aggorder, aggref.args, false, context);
    }
  }
  if (options) {
    appendStringInfoString(buf, options);
  }
  if (aggref.aggfilter !== null) {
    appendStringInfoString(buf, $(") FILTER (WHERE "));
    get_rule_expr(aggref.aggfilter as any as Node, context, false);
  }
  appendStringInfoChar(buf, 41 /* ')' */);
}

/**
 * This is a helper function for get_agg_expr().  It's used when we deparse
 * a combining Aggref; resolve_special_varno locates the corresponding partial
 * Aggref and then calls this.
 */
export function get_agg_combine_expr(node: Node, context: deparse_context, callback_arg: any): void {
  let aggref: Aggref = null;
  const original_aggref: Aggref = callback_arg;
  if (node.type !== T_Aggref) {
    throw elog(21, $c, 11153, 'get_agg_combine_expr')("combining Aggref does not point to an Aggref");
  }
  aggref = node as any as Aggref;
  get_agg_expr(aggref, context, original_aggref);
}

/** get_windowfunc_expr  - Parse back a WindowFunc node */
export function get_windowfunc_expr(wfunc: WindowFunc, context: deparse_context): void {
  get_windowfunc_expr_helper(wfunc, context, null, null, false);
}

/**
 * get_windowfunc_expr_helper  - subroutine for get_windowfunc_expr and
 *               get_json_agg_constructor
 */
export function get_windowfunc_expr_helper(wfunc: WindowFunc, context: deparse_context, funcname: Ptr, options: Ptr, is_json_objectagg: boolean): void {
  const buf: StringInfoData = context.buf;
  let nargs: number = 0;
  let argnames: List = null;
  let l: ListCell = null;
  if (list_length(wfunc.args) > FUNC_MAX_ARGS) {
    throw ereport(21, $c, 11185, 'get_windowfunc_expr_helper')(errcode(50856197), errmsg("too many arguments"));
  }
  nargs = 0;
  argnames = null;
  const argtypes = numbers(Uint32Array, 100);
  for (let l__state = { l: wfunc.args, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const arg: Node = l.ptr_value;
    if (arg.type === T_NamedArgExpr) {
      argnames = lappend(argnames, (arg as any as NamedArgExpr).name);
    }
    argtypes[nargs] = exprType(arg);
    nargs++;
  }
  if (funcname === null) {
    funcname = generate_function_name(wfunc.winfnoid, nargs, argnames, argtypes, false, null, context.inGroupBy);
  }
  appendStringInfo(buf, "%s(", funcname);
  // winstar can be set only in zero-argument aggregates
  if (wfunc.winstar) {
    appendStringInfoChar(buf, 42 /* \x2a */);
  } else {
    if (is_json_objectagg) {
      get_rule_expr(list_nth_cell(wfunc.args, 0).ptr_value, context, false);
      appendStringInfoString(buf, $(" : "));
      get_rule_expr(list_nth_cell(wfunc.args, 1).ptr_value, context, false);
    } else {
      get_rule_expr(wfunc.args as any as Node, context, true);
    }
  }
  if (options) {
    appendStringInfoString(buf, options);
  }
  if (wfunc.aggfilter !== null) {
    appendStringInfoString(buf, $(") FILTER (WHERE "));
    get_rule_expr(wfunc.aggfilter as any as Node, context, false);
  }
  appendStringInfoString(buf, $(") "));
  if (wfunc.ignore_nulls === PARSER_IGNORE_NULLS) {
    appendStringInfoString(buf, $("IGNORE NULLS "));
  }
  appendStringInfoString(buf, $("OVER "));
  if (context.windowClause) {
    // Query-decompilation case: search the windowClause list
    for (let l__state = { l: context.windowClause, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const wc: WindowClause = l.ptr_value;
      if (wc.winref === wfunc.winref) {
        if (wc.name) {
          appendStringInfoString(buf, quote_identifier(wc.name));
        } else {
          get_rule_windowspec(wc, context.targetList, context);
        }
        break;
      }
    }
    if (l === null) {
      throw elog(21, $c, 11255, 'get_windowfunc_expr_helper')("could not find window clause for winref %u", wfunc.winref);
    }
  } else {
    // In EXPLAIN, search the namespace stack for a matching WindowAgg
    // node (probably it's always the first entry), and print winname.
    for (let l__state = { l: context.namespaces, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const dpns: deparse_namespace = l.ptr_value;
      if (dpns.plan !== null && (dpns.plan as any as Node).type === T_WindowAgg) {
        const wagg: WindowAgg = dpns.plan as any as WindowAgg;
        if (wagg.winref === wfunc.winref) {
          appendStringInfoString(buf, quote_identifier(wagg.winname));
          break;
        }
      }
    }
    if (l === null) {
      throw elog(21, $c, 11280, 'get_windowfunc_expr_helper')("could not find window clause for winref %u", wfunc.winref);
    }
  }
}

/**
 * get_func_sql_syntax    - Parse back a SQL-syntax function call
 *
 * Returns true if we successfully deparsed, false if we did not
 * recognize the function.
 *
 * Most of these print as constructs that func_expr_windowless accepts.
 * But AT TIME ZONE, AT LOCAL, OVERLAPS and IS xxx NORMALIZED print as a
 * parenthesized a_expr instead, so a function added to them, or another
 * one printed that way, must also be listed in looks_like_function().
 */
export function get_func_sql_syntax(expr: FuncExpr, context: deparse_context): boolean {
  const buf: StringInfoData = context.buf;
  const funcoid: Oid = expr.funcid;
  switch (funcoid) {
    case F_TIMEZONE_INTERVAL_TIMESTAMP:
    case F_TIMEZONE_INTERVAL_TIMESTAMPTZ:
    case F_TIMEZONE_INTERVAL_TIMETZ:
    case F_TIMEZONE_TEXT_TIMESTAMP:
    case F_TIMEZONE_TEXT_TIMESTAMPTZ:
    case F_TIMEZONE_TEXT_TIMETZ:
      // AT TIME ZONE ... note reversed argument order
      appendStringInfoChar(buf, 40 /* '(' */);
      get_rule_expr_paren(list_nth_cell(expr.args, 1).ptr_value, context, false, expr as any as Node);
      appendStringInfoString(buf, $(" AT TIME ZONE "));
      get_rule_expr_paren(list_nth_cell(expr.args, 0).ptr_value, context, false, expr as any as Node);
      appendStringInfoChar(buf, 41 /* ')' */);
      return true;
    case F_TIMEZONE_TIMESTAMP:
    case F_TIMEZONE_TIMESTAMPTZ:
    case F_TIMEZONE_TIMETZ:
      // AT LOCAL
      appendStringInfoChar(buf, 40 /* '(' */);
      get_rule_expr_paren(list_nth_cell(expr.args, 0).ptr_value, context, false, expr as any as Node);
      appendStringInfoString(buf, $(" AT LOCAL)"));
      return true;
    case F_OVERLAPS_TIMESTAMPTZ_INTERVAL_TIMESTAMPTZ_INTERVAL:
    case F_OVERLAPS_TIMESTAMPTZ_INTERVAL_TIMESTAMPTZ_TIMESTAMPTZ:
    case F_OVERLAPS_TIMESTAMPTZ_TIMESTAMPTZ_TIMESTAMPTZ_INTERVAL:
    case F_OVERLAPS_TIMESTAMPTZ_TIMESTAMPTZ_TIMESTAMPTZ_TIMESTAMPTZ:
    case F_OVERLAPS_TIMESTAMP_INTERVAL_TIMESTAMP_INTERVAL:
    case F_OVERLAPS_TIMESTAMP_INTERVAL_TIMESTAMP_TIMESTAMP:
    case F_OVERLAPS_TIMESTAMP_TIMESTAMP_TIMESTAMP_INTERVAL:
    case F_OVERLAPS_TIMESTAMP_TIMESTAMP_TIMESTAMP_TIMESTAMP:
    case F_OVERLAPS_TIMETZ_TIMETZ_TIMETZ_TIMETZ:
    case F_OVERLAPS_TIME_INTERVAL_TIME_INTERVAL:
    case F_OVERLAPS_TIME_INTERVAL_TIME_TIME:
    case F_OVERLAPS_TIME_TIME_TIME_INTERVAL:
    case F_OVERLAPS_TIME_TIME_TIME_TIME:
      // (x1, x2) OVERLAPS (y1, y2)
      appendStringInfoString(buf, $("(("));
      get_rule_expr(list_nth_cell(expr.args, 0).ptr_value, context, false);
      appendStringInfoString(buf, $(", "));
      get_rule_expr(list_nth_cell(expr.args, 1).ptr_value, context, false);
      appendStringInfoString(buf, $(") OVERLAPS ("));
      get_rule_expr(list_nth_cell(expr.args, 2).ptr_value, context, false);
      appendStringInfoString(buf, $(", "));
      get_rule_expr(list_nth_cell(expr.args, 3).ptr_value, context, false);
      appendStringInfoString(buf, $("))"));
      return true;
    case F_EXTRACT_TEXT_DATE:
    case F_EXTRACT_TEXT_TIME:
    case F_EXTRACT_TEXT_TIMETZ:
    case F_EXTRACT_TEXT_TIMESTAMP:
    case F_EXTRACT_TEXT_TIMESTAMPTZ:
    case F_EXTRACT_TEXT_INTERVAL:
      // EXTRACT (x FROM y)
      appendStringInfoString(buf, $("EXTRACT("));
      {
        const con: Const = list_nth_cell(expr.args, 0).ptr_value;
        appendStringInfoString(buf, quote_identifier(text_to_cstring(DatumGetPointer(con.constvalue))));
      }
      appendStringInfoString(buf, $(" FROM "));
      get_rule_expr(list_nth_cell(expr.args, 1).ptr_value, context, false);
      appendStringInfoChar(buf, 41 /* ')' */);
      return true;
    case F_IS_NORMALIZED:
      // IS xxx NORMALIZED
      appendStringInfoChar(buf, 40 /* '(' */);
      get_rule_expr_paren(list_nth_cell(expr.args, 0).ptr_value, context, false, expr as any as Node);
      appendStringInfoString(buf, $(" IS"));
      if (list_length(expr.args) === 2) {
        const con: Const = list_nth_cell(expr.args, 1).ptr_value;
        // NB: safe because no allowed words need quoted/escaped
        appendStringInfo(buf, " %s", text_to_cstring(DatumGetPointer(con.constvalue)));
      }
      appendStringInfoString(buf, $(" NORMALIZED)"));
      return true;
    case F_PG_COLLATION_FOR:
      // COLLATION FOR
      appendStringInfoString(buf, $("COLLATION FOR ("));
      get_rule_expr(list_nth_cell(expr.args, 0).ptr_value, context, false);
      appendStringInfoChar(buf, 41 /* ')' */);
      return true;
    case F_NORMALIZE:
      // NORMALIZE()
      appendStringInfoString(buf, $("NORMALIZE("));
      get_rule_expr(list_nth_cell(expr.args, 0).ptr_value, context, false);
      if (list_length(expr.args) === 2) {
        const con: Const = list_nth_cell(expr.args, 1).ptr_value;
        appendStringInfo(buf, ", %s", text_to_cstring(DatumGetPointer(con.constvalue)));
      }
      appendStringInfoChar(buf, 41 /* ')' */);
      return true;
    case F_OVERLAY_BIT_BIT_INT4:
    case F_OVERLAY_BIT_BIT_INT4_INT4:
    case F_OVERLAY_BYTEA_BYTEA_INT4:
    case F_OVERLAY_BYTEA_BYTEA_INT4_INT4:
    case F_OVERLAY_TEXT_TEXT_INT4:
    case F_OVERLAY_TEXT_TEXT_INT4_INT4:
      // OVERLAY()
      appendStringInfoString(buf, $("OVERLAY("));
      get_rule_expr(list_nth_cell(expr.args, 0).ptr_value, context, false);
      appendStringInfoString(buf, $(" PLACING "));
      get_rule_expr(list_nth_cell(expr.args, 1).ptr_value, context, false);
      appendStringInfoString(buf, $(" FROM "));
      get_rule_expr(list_nth_cell(expr.args, 2).ptr_value, context, false);
      if (list_length(expr.args) === 4) {
        appendStringInfoString(buf, $(" FOR "));
        get_rule_expr(list_nth_cell(expr.args, 3).ptr_value, context, false);
      }
      appendStringInfoChar(buf, 41 /* ')' */);
      return true;
    case F_POSITION_BIT_BIT:
    case F_POSITION_BYTEA_BYTEA:
    case F_POSITION_TEXT_TEXT:
      // POSITION() ... extra parens since args are b_expr not a_expr
      appendStringInfoString(buf, $("POSITION(("));
      get_rule_expr(list_nth_cell(expr.args, 1).ptr_value, context, false);
      appendStringInfoString(buf, $(") IN ("));
      get_rule_expr(list_nth_cell(expr.args, 0).ptr_value, context, false);
      appendStringInfoString(buf, $("))"));
      return true;
    case F_SUBSTRING_BIT_INT4:
    case F_SUBSTRING_BIT_INT4_INT4:
    case F_SUBSTRING_BYTEA_INT4:
    case F_SUBSTRING_BYTEA_INT4_INT4:
    case F_SUBSTRING_TEXT_INT4:
    case F_SUBSTRING_TEXT_INT4_INT4:
      // SUBSTRING FROM/FOR (i.e., integer-position variants)
      appendStringInfoString(buf, $("SUBSTRING("));
      get_rule_expr(list_nth_cell(expr.args, 0).ptr_value, context, false);
      appendStringInfoString(buf, $(" FROM "));
      get_rule_expr(list_nth_cell(expr.args, 1).ptr_value, context, false);
      if (list_length(expr.args) === 3) {
        appendStringInfoString(buf, $(" FOR "));
        get_rule_expr(list_nth_cell(expr.args, 2).ptr_value, context, false);
      }
      appendStringInfoChar(buf, 41 /* ')' */);
      return true;
    case F_SUBSTRING_TEXT_TEXT_TEXT:
      // SUBSTRING SIMILAR/ESCAPE
      appendStringInfoString(buf, $("SUBSTRING("));
      get_rule_expr(list_nth_cell(expr.args, 0).ptr_value, context, false);
      appendStringInfoString(buf, $(" SIMILAR "));
      get_rule_expr(list_nth_cell(expr.args, 1).ptr_value, context, false);
      appendStringInfoString(buf, $(" ESCAPE "));
      get_rule_expr(list_nth_cell(expr.args, 2).ptr_value, context, false);
      appendStringInfoChar(buf, 41 /* ')' */);
      return true;
    case F_BTRIM_BYTEA_BYTEA:
    case F_BTRIM_TEXT:
    case F_BTRIM_TEXT_TEXT:
      // TRIM()
      appendStringInfoString(buf, $("TRIM(BOTH"));
      if (list_length(expr.args) === 2) {
        appendStringInfoChar(buf, 32 /* ' ' */);
        get_rule_expr(list_nth_cell(expr.args, 1).ptr_value, context, false);
      }
      appendStringInfoString(buf, $(" FROM "));
      get_rule_expr(list_nth_cell(expr.args, 0).ptr_value, context, false);
      appendStringInfoChar(buf, 41 /* ')' */);
      return true;
    case F_LTRIM_BYTEA_BYTEA:
    case F_LTRIM_TEXT:
    case F_LTRIM_TEXT_TEXT:
      // TRIM()
      appendStringInfoString(buf, $("TRIM(LEADING"));
      if (list_length(expr.args) === 2) {
        appendStringInfoChar(buf, 32 /* ' ' */);
        get_rule_expr(list_nth_cell(expr.args, 1).ptr_value, context, false);
      }
      appendStringInfoString(buf, $(" FROM "));
      get_rule_expr(list_nth_cell(expr.args, 0).ptr_value, context, false);
      appendStringInfoChar(buf, 41 /* ')' */);
      return true;
    case F_RTRIM_BYTEA_BYTEA:
    case F_RTRIM_TEXT:
    case F_RTRIM_TEXT_TEXT:
      // TRIM()
      appendStringInfoString(buf, $("TRIM(TRAILING"));
      if (list_length(expr.args) === 2) {
        appendStringInfoChar(buf, 32 /* ' ' */);
        get_rule_expr(list_nth_cell(expr.args, 1).ptr_value, context, false);
      }
      appendStringInfoString(buf, $(" FROM "));
      get_rule_expr(list_nth_cell(expr.args, 0).ptr_value, context, false);
      appendStringInfoChar(buf, 41 /* ')' */);
      return true;
    case F_SYSTEM_USER:
      appendStringInfoString(buf, $("SYSTEM_USER"));
      return true;
    case F_XMLEXISTS:
      // XMLEXISTS ... extra parens because args are c_expr
      appendStringInfoString(buf, $("XMLEXISTS(("));
      get_rule_expr(list_nth_cell(expr.args, 0).ptr_value, context, false);
      appendStringInfoString(buf, $(") PASSING ("));
      get_rule_expr(list_nth_cell(expr.args, 1).ptr_value, context, false);
      appendStringInfoString(buf, $("))"));
      return true;
  }
  return false;
}

/**
 * get_coercion_expr
 *
 * Make a string representation of a value coerced to a specific type
 */
export function get_coercion_expr(arg: Node, context: deparse_context, resulttype: Oid, resulttypmod: number, parentNode: Node): void {
  const buf: StringInfoData = context.buf;
  // Since parse_coerce.c doesn't immediately collapse application of
  // length-coercion functions to constants, what we'll typically see in
  // such cases is a Const with typmod -1 and a length-coercion function
  // right above it.  Avoid generating redundant output. However, beware of
  // suppressing casts when the user actually wrote something like
  // 'foo'::text::char(3).
  //
  // Note: it might seem that we are missing the possibility of needing to
  // print a COLLATE clause for such a Const.  However, a Const could only
  // have nondefault collation in a post-constant-folding tree, in which the
  // length coercion would have been folded too.  See also the special
  // handling of CollateExpr in coerce_to_target_type(): any collation
  // marking will be above the coercion node, not below it.
  if (arg !== null && arg.type === T_Const && (arg as any as Const).consttype === resulttype && (arg as any as Const).consttypmod === -1) {
    // Show the constant without normal ::typename decoration
    get_const_expr(arg as any as Const, context, -1);
  } else {
    if ((context.prettyFlags & 0x1) === 0) {
      appendStringInfoChar(buf, 40 /* '(' */);
    }
    get_rule_expr_paren(arg, context, false, parentNode);
    if ((context.prettyFlags & 0x1) === 0) {
      appendStringInfoChar(buf, 41 /* ')' */);
    }
  }
  // Never emit resulttype(arg) functional notation. A pg_proc entry could
  // take precedence, and a resulttype in pg_temp would require schema
  // qualification that format_type_with_typemod() would usually omit. We've
  // standardized on arg::resulttype, but CAST(arg AS resulttype) notation
  // would work fine.
  appendStringInfo(buf, "::%s", format_type_with_typemod(resulttype, resulttypmod));
}

/**
 * get_const_expr
 *
 * Make a string representation of a Const
 *
 * showtype can be -1 to never show "::typename" decoration, or +1 to always
 * show it, or 0 to show it only if the constant wouldn't be assumed to be
 * the right type by default.
 *
 * If the Const's collation isn't default for its type, show that too.
 * We mustn't do this when showtype is -1 (since that means the caller will
 * print "::typename", and we can't put a COLLATE clause in between).  It's
 * caller's responsibility that collation isn't missed in such cases.
 */
export function get_const_expr(constval: Const, context: deparse_context, showtype: number): void {
  const buf: StringInfoData = context.buf;
  const typoutput = [0];
  const typIsVarlena = [false];
  let extval: Ptr = null;
  let needlabel: boolean = false;
  if (constval.constisnull) {
    // Always label the type of a NULL constant to prevent misdecisions
    // about type when reparsing.
    appendStringInfoString(buf, $("NULL"));
    if (showtype >= 0) {
      appendStringInfo(buf, "::%s", format_type_with_typemod(constval.consttype, constval.consttypmod));
      get_const_collation(constval, context);
    }
    return;
  }
  getTypeOutputInfo(constval.consttype, typoutput, typIsVarlena);
  extval = OidOutputFunctionCall(typoutput[0], constval.constvalue);
  switch (constval.consttype) {
    case INT4OID:
      // INT4 can be printed without any decoration, unless it is
      // negative; in that case print it as '-nnn'::integer to ensure
      // that the output will re-parse as a constant, not as a constant
      // plus operator.  In most cases we could get away with printing
      // (-nnn) instead, because of the way that gram.y handles negative
      // literals; but that doesn't work for INT_MIN, and it doesn't
      // seem that much prettier anyway.
      if (extval.$m.i8[extval.$o] !== 45 /* '-' */) {
        appendStringInfoString(buf, extval);
      } else {
        appendStringInfo(buf, "'%s'", extval);
        needlabel = true; // we must attach a cast
      }
      break;
    case NUMERICOID:
      // NUMERIC can be printed without quotes if it looks like a float
      // constant (not an integer, and not Infinity or NaN) and doesn't
      // have a leading sign (for the same reason as for INT4).
      if ((__ctype_b_loc()[0][extval.$m.i8[extval.$o] & 0xff] & _ISdigit) !== 0 && strcspn(extval, $("eE.")) !== strlen(extval)) {
        appendStringInfoString(buf, extval);
      } else {
        appendStringInfo(buf, "'%s'", extval);
        needlabel = true; // we must attach a cast
      }
      break;
    case BOOLOID:
      if (strcmp(extval, $("t")) === 0) {
        appendStringInfoString(buf, $("true"));
      } else {
        appendStringInfoString(buf, $("false"));
      }
      break;
    default:
      simple_quote_literal(buf, extval);
      break;
  }
  pfree(extval);
  if (showtype < 0) {
    return;
  }
  // For showtype == 0, append ::typename unless the constant will be
  // implicitly typed as the right type when it is read in.
  //
  // XXX this code has to be kept in sync with the behavior of the parser,
  // especially make_const.
  switch (constval.consttype) {
    case BOOLOID:
    case UNKNOWNOID:
      // These types can be left unlabeled
      needlabel = false;
      break;
    case INT4OID:
      // We determined above whether a label is needed
      break;
    case NUMERICOID:
      // Float-looking constants will be typed as numeric, which we
      // checked above; but if there's a nondefault typmod we need to
      // show it.
      needlabel = (+needlabel | +(constval.consttypmod >= 0)) !== 0;
      break;
    default:
      needlabel = true;
      break;
  }
  if (needlabel || showtype > 0) {
    appendStringInfo(buf, "::%s", format_type_with_typemod(constval.consttype, constval.consttypmod));
  }
  get_const_collation(constval, context);
}

/** helper for get_const_expr: append COLLATE if needed */
export function get_const_collation(constval: Const, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  if (constval.constcollid !== 0) {
    const typcollation: Oid = get_typcollation(constval.consttype);
    if (constval.constcollid !== typcollation) {
      appendStringInfo(buf, " COLLATE %s", generate_collation_name(constval.constcollid));
    }
  }
}

/** get_json_path_spec    - Parse back a JSON path specification */
export function get_json_path_spec(path_spec: Node, context: deparse_context, showimplicit: boolean): void {
  if (path_spec.type === T_Const) {
    get_const_expr(path_spec as any as Const, context, -1);
  } else {
    get_rule_expr(path_spec, context, showimplicit);
  }
}

/** get_json_format      - Parse back a JsonFormat node */
export function get_json_format(format: JsonFormat, buf: StringInfoData): void {
  if (format.format_type === JS_FORMAT_DEFAULT) {
    return;
  }
  appendStringInfoString(buf, format.format_type === JS_FORMAT_JSONB ? $(" FORMAT JSONB") : $(" FORMAT JSON"));
  if (format.encoding !== JS_ENC_DEFAULT) {
    let encoding: Ptr = null;
    encoding = format.encoding === JS_ENC_UTF16 ? $("UTF16") : format.encoding === JS_ENC_UTF32 ? $("UTF32") : $("UTF8");
    appendStringInfo(buf, " ENCODING %s", encoding);
  }
}

/** get_json_returning    - Parse back a JsonReturning structure */
export function get_json_returning(returning: JsonReturning, buf: StringInfoData, json_format_by_default: boolean): void {
  if (returning.typid === 0) {
    return;
  }
  appendStringInfo(buf, " RETURNING %s", format_type_with_typemod(returning.typid, returning.typmod));
  if (!json_format_by_default || returning.format.format_type !== (returning.typid === JSONBOID ? JS_FORMAT_JSONB : JS_FORMAT_JSON) >>> 0) {
    get_json_format(returning.format, buf);
  }
}

/** get_json_constructor    - Parse back a JsonConstructorExpr node */
export function get_json_constructor(ctor: JsonConstructorExpr, context: deparse_context, showimplicit: boolean): void {
  const buf: StringInfoData = context.buf;
  let funcname: Ptr = null;
  let is_json_object: boolean = false;
  let curridx: number = 0;
  let lc: ListCell = null;
  if (ctor.type_ === JSCTOR_JSON_OBJECTAGG) {
    get_json_agg_constructor(ctor, context, $("JSON_OBJECTAGG"), true);
    return;
  } else if (ctor.type_ === JSCTOR_JSON_ARRAYAGG) {
    get_json_agg_constructor(ctor, context, $("JSON_ARRAYAGG"), false);
    return;
  } else if (ctor.type_ === JSCTOR_JSON_ARRAY_QUERY) {
    const query: Query = ctor.orig_query as any as Query;
    appendStringInfo(buf, "JSON_ARRAY(");
    get_query_def(query, buf, context.namespaces, null, false, context.prettyFlags, context.wrapColumn, context.indentLevel);
    get_json_format(ctor.format, buf);
    get_json_constructor_options(ctor, buf);
    appendStringInfoChar(buf, 41 /* ')' */);
    return;
  }
  switch (ctor.type_) {
    case JSCTOR_JSON_OBJECT:
      funcname = $("JSON_OBJECT");
      break;
    case JSCTOR_JSON_ARRAY:
      funcname = $("JSON_ARRAY");
      break;
    case JSCTOR_JSON_PARSE:
      funcname = $("JSON");
      break;
    case JSCTOR_JSON_SCALAR:
      funcname = $("JSON_SCALAR");
      break;
    case JSCTOR_JSON_SERIALIZE:
      funcname = $("JSON_SERIALIZE");
      break;
    default:
      throw elog(21, $c, 11875, 'get_json_constructor')("invalid JsonConstructorType %d", ctor.type_);
  }
  appendStringInfo(buf, "%s(", funcname);
  is_json_object = ctor.type_ === JSCTOR_JSON_OBJECT;
  for (let lc__state = { l: ctor.args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    curridx = lc__state.i;
    if (curridx > 0) {
      let sep: Ptr = null;
      sep = is_json_object && curridx % 2 !== 0 ? $(" : ") : $(", ");
      appendStringInfoString(buf, sep);
    }
    get_rule_expr(lc.ptr_value, context, true);
  }
  get_json_constructor_options(ctor, buf);
  appendStringInfoChar(buf, 41 /* ')' */);
}

/** Append options, if any, to the JSON constructor being deparsed */
export function get_json_constructor_options(ctor: JsonConstructorExpr, buf: StringInfoData): void {
  if (ctor.absent_on_null) {
    if (ctor.type_ === JSCTOR_JSON_OBJECT || ctor.type_ === JSCTOR_JSON_OBJECTAGG) {
      appendStringInfoString(buf, $(" ABSENT ON NULL"));
    }
  } else {
    if (ctor.type_ === JSCTOR_JSON_ARRAY || ctor.type_ === JSCTOR_JSON_ARRAYAGG) {
      appendStringInfoString(buf, $(" NULL ON NULL"));
    }
  }
  if (ctor.unique) {
    appendStringInfoString(buf, $(" WITH UNIQUE KEYS"));
  }
  // Append RETURNING clause if needed; JSON() and JSON_SCALAR() don't
  // support one.
  if (ctor.type_ !== JSCTOR_JSON_PARSE && ctor.type_ !== JSCTOR_JSON_SCALAR) {
    get_json_returning(ctor.returning, buf, true);
  }
}

/** get_json_agg_constructor - Parse back an aggregate JsonConstructorExpr node */
export function get_json_agg_constructor(ctor: JsonConstructorExpr, context: deparse_context, funcname: Ptr, is_json_objectagg: boolean): void {
  const options = new StringInfoData();
  initStringInfo(options);
  get_json_constructor_options(ctor, options);
  if ((ctor.func as any as Node).type === T_Aggref) {
    get_agg_expr_helper(ctor.func as any as Aggref, context, ctor.func as any as Aggref, funcname, options.data, is_json_objectagg);
  } else if ((ctor.func as any as Node).type === T_WindowFunc) {
    get_windowfunc_expr_helper(ctor.func as any as WindowFunc, context, funcname, options.data, is_json_objectagg);
  } else if ((ctor.func as any as Node).type === T_Var) {
    // If the aggregate is computed by a lower plan node, setrefs.c will
    // have replaced the Aggref or WindowFunc with a Var referencing that
    // node's output.  Chase the Var back to it so we can still print the
    // original JSON aggregate syntax.  This only happens in EXPLAIN.
    resolve_special_varno(ctor.func as any as Node, context, get_json_agg_constructor_expr, ctor);
  } else {
    throw elog(21, $c, 11961, 'get_json_agg_constructor')("invalid JsonConstructorExpr underlying node type: %d", (ctor.func as any as Node).type);
  }
}

/**
 * Deparse a JsonConstructorExpr whose aggregate is computed by a lower plan
 * node; resolve_special_varno has located the underlying Aggref/WindowFunc.
 */
export function get_json_agg_constructor_expr(node: Node, context: deparse_context, callback_arg: any): void {
  if (node.type !== T_Aggref && node.type !== T_WindowFunc) {
    throw elog(21, $c, 11976, 'get_json_agg_constructor_expr')("JSON aggregate constructor does not point to an Aggref or WindowFunc");
  }
  let ctor = new JsonConstructorExpr();
  // Flat copy suffices; we only replace func.
  ctor.$set(callback_arg);
  ctor.func = node as any as Expr;
  get_json_constructor(ctor, context, false);
}

/** simple_quote_literal - Format a string as a SQL literal, append to buf */
export function simple_quote_literal(buf: StringInfoData, val: Ptr): void {
  let valptr$: Mem = null, valptr = 0;
  // We always form the string literal according to standard SQL rules.
  appendStringInfoChar(buf, 39 /* ''' */);
  for (valptr$ = memOf(val), valptr = offOf(val); valptr$.i8[valptr]; ptrTo(valptr$, valptr++)) {
    const ch: number = valptr$.i8[valptr];
    if (ch === 39 /* ''' */ || ch === 92 /* '\' */ && false) {
      appendStringInfoChar(buf, ch);
    }
    appendStringInfoChar(buf, ch);
  }
  appendStringInfoChar(buf, 39 /* ''' */);
}

/** get_sublink_expr      - Parse back a sublink */
export function get_sublink_expr(sublink: SubLink, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  const query: Query = sublink.subselect as any as Query;
  let opname: Ptr = null;
  let need_paren: boolean = false;
  if (sublink.subLinkType === ARRAY_SUBLINK) {
    appendStringInfoString(buf, $("ARRAY("));
  } else {
    appendStringInfoChar(buf, 40 /* '(' */);
  }
  // Note that we print the name of only the first operator, when there are
  // multiple combining operators.  This is an approximation that could go
  // wrong in various scenarios (operators in different schemas, renamed
  // operators, etc) but there is not a whole lot we can do about it, since
  // the syntax allows only one operator to be shown.
  if (sublink.testexpr) {
    if (sublink.testexpr.type === T_OpExpr) {
      // single combining operator
      const opexpr: OpExpr = sublink.testexpr as any as OpExpr;
      // Use get_rule_expr_paren to add parens if needed
      get_rule_expr_paren(list_nth_cell(opexpr.args, 0).ptr_value, context, true, sublink as any as Node);
      opname = generate_operator_name(opexpr.opno, exprType(list_nth_cell(opexpr.args, 0).ptr_value), exprType(list_nth_cell(opexpr.args, 1).ptr_value));
    } else if (sublink.testexpr.type === T_BoolExpr) {
      // multiple combining operators, = or <> cases
      let sep: Ptr = null;
      let l: ListCell = null;
      appendStringInfoChar(buf, 40 /* '(' */);
      sep = $("");
      for (let l__state = { l: (sublink.testexpr as any as BoolExpr).args, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        const opexpr: OpExpr = l.ptr_value;
        appendStringInfoString(buf, sep);
        get_rule_expr(list_nth_cell(opexpr.args, 0).ptr_value, context, true);
        if (opname === null) {
          opname = generate_operator_name(opexpr.opno, exprType(list_nth_cell(opexpr.args, 0).ptr_value), exprType(list_nth_cell(opexpr.args, 1).ptr_value));
        }
        sep = $(", ");
      }
      appendStringInfoChar(buf, 41 /* ')' */);
    } else if (sublink.testexpr.type === T_RowCompareExpr) {
      // multiple combining operators, < <= > >= cases
      const rcexpr: RowCompareExpr = sublink.testexpr as any as RowCompareExpr;
      appendStringInfoChar(buf, 40 /* '(' */);
      get_rule_expr(rcexpr.largs as any as Node, context, true);
      opname = generate_operator_name(list_nth_cell(rcexpr.opnos, 0).oid_value, exprType(list_nth_cell(rcexpr.largs, 0).ptr_value), exprType(list_nth_cell(rcexpr.rargs, 0).ptr_value));
      appendStringInfoChar(buf, 41 /* ')' */);
    } else {
      throw elog(21, $c, 12081, 'get_sublink_expr')("unrecognized testexpr type: %d", sublink.testexpr.type | 0);
    }
  }
  need_paren = true;
  switch (sublink.subLinkType) {
    case EXISTS_SUBLINK:
      appendStringInfoString(buf, $("EXISTS "));
      break;
    case ANY_SUBLINK:
      if (strcmp(opname, $("=")) === 0) {
        // Represent = ANY as IN
        appendStringInfoString(buf, $(" IN "));
      } else {
        appendStringInfo(buf, " %s ANY ", opname);
      }
      break;
    case ALL_SUBLINK:
      appendStringInfo(buf, " %s ALL ", opname);
      break;
    case ROWCOMPARE_SUBLINK:
      appendStringInfo(buf, " %s ", opname);
      break;
    case EXPR_SUBLINK:
    case MULTIEXPR_SUBLINK:
    case ARRAY_SUBLINK:
      need_paren = false;
      break;
    case CTE_SUBLINK: // shouldn't occur in a SubLink
    default:
      throw elog(21, $c, 12116, 'get_sublink_expr')("unrecognized sublink type: %d", sublink.subLinkType | 0);
      break;
  }
  if (need_paren) {
    appendStringInfoChar(buf, 40 /* '(' */);
  }
  get_query_def(query, buf, context.namespaces, null, false, context.prettyFlags, context.wrapColumn, context.indentLevel);
  if (need_paren) {
    appendStringInfoString(buf, $("))"));
  } else {
    appendStringInfoChar(buf, 41 /* ')' */);
  }
}

/** get_xmltable      - Parse back a XMLTABLE function */
export function get_xmltable(tf: TableFunc, context: deparse_context, showimplicit: boolean): void {
  const buf: StringInfoData = context.buf;
  appendStringInfoString(buf, $("XMLTABLE("));
  if (tf.ns_uris !== null) {
    let lc1: ListCell = null;
    let lc2: ListCell = null;
    let first: boolean = true;
    appendStringInfoString(buf, $("XMLNAMESPACES ("));
    for (let lc1__state = { l1: tf.ns_uris, l2: tf.ns_names, i: 0 } as ForBothState; (lc1 = lc1__state.l1 !== null && lc1__state.i < lc1__state.l1.length ? ListCell.at(lc1__state.l1.elements, lc1__state.i) : null, lc2 = lc1__state.l2 !== null && lc1__state.i < lc1__state.l2.length ? ListCell.at(lc1__state.l2.elements, lc1__state.i) : null, lc1 !== null && lc2 !== null); lc1__state.i++) {
      const expr: Node = lc1.ptr_value;
      const ns_node: String = lc2.ptr_value;
      if (!first) {
        appendStringInfoString(buf, $(", "));
      } else {
        first = false;
      }
      if (ns_node !== null) {
        get_rule_expr(expr, context, showimplicit);
        appendStringInfo(buf, " AS %s", quote_identifier(ns_node.sval));
      } else {
        appendStringInfoString(buf, $("DEFAULT "));
        get_rule_expr(expr, context, showimplicit);
      }
    }
    appendStringInfoString(buf, $("), "));
  }
  appendStringInfoChar(buf, 40 /* '(' */);
  get_rule_expr(tf.rowexpr, context, showimplicit);
  appendStringInfoString(buf, $(") PASSING ("));
  get_rule_expr(tf.docexpr, context, showimplicit);
  appendStringInfoChar(buf, 41 /* ')' */);
  if (tf.colexprs !== null) {
    let l1: ListCell = null;
    let l2: ListCell = null;
    let l3: ListCell = null;
    let l4: ListCell = null;
    let l5: ListCell = null;
    let colnum: number = 0;
    appendStringInfoString(buf, $(" COLUMNS "));
    for (let l1__state = { l1: tf.colnames, l2: tf.coltypes, l3: tf.coltypmods, l4: tf.colexprs, l5: tf.coldefexprs, i: 0 } as ForFiveState; (l1 = l1__state.l1 !== null && l1__state.i < l1__state.l1.length ? ListCell.at(l1__state.l1.elements, l1__state.i) : null, l2 = l1__state.l2 !== null && l1__state.i < l1__state.l2.length ? ListCell.at(l1__state.l2.elements, l1__state.i) : null, l3 = l1__state.l3 !== null && l1__state.i < l1__state.l3.length ? ListCell.at(l1__state.l3.elements, l1__state.i) : null, l4 = l1__state.l4 !== null && l1__state.i < l1__state.l4.length ? ListCell.at(l1__state.l4.elements, l1__state.i) : null, l5 = l1__state.l5 !== null && l1__state.i < l1__state.l5.length ? ListCell.at(l1__state.l5.elements, l1__state.i) : null, l1 !== null && l2 !== null && l3 !== null && l4 !== null && l5 !== null); l1__state.i++) {
      const colname: Ptr = l1.ptr_value.sval;
      const typid: Oid = l2.oid_value;
      const typmod: number = l3.int_value;
      const colexpr: Node = l4.ptr_value;
      const coldefexpr: Node = l5.ptr_value;
      const ordinality: boolean = tf.ordinalitycol === colnum;
      const notnull: boolean = bms_is_member(colnum, tf.notnulls);
      if (colnum > 0) {
        appendStringInfoString(buf, $(", "));
      }
      colnum++;
      appendStringInfo(buf, "%s %s", quote_identifier(colname), ordinality ? $("FOR ORDINALITY") : format_type_with_typemod(typid, typmod));
      if (ordinality) {
        continue;
      }
      if (coldefexpr !== null) {
        appendStringInfoString(buf, $(" DEFAULT ("));
        get_rule_expr(coldefexpr, context, showimplicit);
        appendStringInfoChar(buf, 41 /* ')' */);
      }
      if (colexpr !== null) {
        appendStringInfoString(buf, $(" PATH ("));
        get_rule_expr(colexpr, context, showimplicit);
        appendStringInfoChar(buf, 41 /* ')' */);
      }
      if (notnull) {
        appendStringInfoString(buf, $(" NOT NULL"));
      }
    }
  }
  appendStringInfoChar(buf, 41 /* ')' */);
}

/** get_json_table_nested_columns - Parse back nested JSON_TABLE columns */
export function get_json_table_nested_columns(tf: TableFunc, plan: JsonTablePlan, context: deparse_context, showimplicit: boolean, needcomma: boolean): void {
  if ((plan as any as Node).type === T_JsonTablePathScan) {
    const scan: JsonTablePathScan = plan as any as JsonTablePathScan;
    if (needcomma) {
      appendStringInfoChar(context.buf, 44 /* ',' */);
    }
    appendStringInfoChar(context.buf, 32 /* ' ' */);
    appendContextKeyword(context, $("NESTED PATH "), 0, 0, 0);
    get_const_expr(scan.path.value, context, -1);
    appendStringInfo(context.buf, " AS %s", quote_identifier(scan.path.name));
    get_json_table_columns(tf, scan, context, showimplicit);
  } else if ((plan as any as Node).type === T_JsonTableSiblingJoin) {
    const join: JsonTableSiblingJoin = plan as any as JsonTableSiblingJoin;
    get_json_table_nested_columns(tf, join.lplan, context, showimplicit, needcomma);
    get_json_table_nested_columns(tf, join.rplan, context, showimplicit, true);
  }
}

/** get_json_table_columns - Parse back JSON_TABLE columns */
export function get_json_table_columns(tf: TableFunc, scan: JsonTablePathScan, context: deparse_context, showimplicit: boolean): void {
  const buf: StringInfoData = context.buf;
  let lc_colname: ListCell = null;
  let lc_coltype: ListCell = null;
  let lc_coltypmod: ListCell = null;
  let lc_colvalexpr: ListCell = null;
  let colnum: number = 0;
  appendStringInfoChar(buf, 32 /* ' ' */);
  appendContextKeyword(context, $("COLUMNS ("), 0, 0, 0);
  if (context.prettyFlags & 0x2) {
    context.indentLevel += PRETTYINDENT_VAR;
  }
  for (let lc_colname__state = { l1: tf.colnames, l2: tf.coltypes, l3: tf.coltypmods, l4: tf.colvalexprs, i: 0 } as ForFourState; (lc_colname = lc_colname__state.l1 !== null && lc_colname__state.i < lc_colname__state.l1.length ? ListCell.at(lc_colname__state.l1.elements, lc_colname__state.i) : null, lc_coltype = lc_colname__state.l2 !== null && lc_colname__state.i < lc_colname__state.l2.length ? ListCell.at(lc_colname__state.l2.elements, lc_colname__state.i) : null, lc_coltypmod = lc_colname__state.l3 !== null && lc_colname__state.i < lc_colname__state.l3.length ? ListCell.at(lc_colname__state.l3.elements, lc_colname__state.i) : null, lc_colvalexpr = lc_colname__state.l4 !== null && lc_colname__state.i < lc_colname__state.l4.length ? ListCell.at(lc_colname__state.l4.elements, lc_colname__state.i) : null, lc_colname !== null && lc_coltype !== null && lc_coltypmod !== null && lc_colvalexpr !== null); lc_colname__state.i++) {
    const colname: Ptr = lc_colname.ptr_value.sval;
    let colexpr: JsonExpr = null;
    let typid: Oid = 0;
    let typmod: number = 0;
    let ordinality: boolean = false;
    let default_behavior: JsonBehaviorType = 0;
    typid = lc_coltype.oid_value;
    typmod = lc_coltypmod.int_value;
    colexpr = lc_colvalexpr.ptr_value;
    // Skip columns that don't belong to this scan.
    if (scan.colMin < 0 || colnum < scan.colMin) {
      colnum++;
      continue;
    }
    if (colnum > scan.colMax) {
      break;
    }
    if (colnum > scan.colMin) {
      appendStringInfoString(buf, $(", "));
    }
    colnum++;
    ordinality = colexpr === null;
    appendContextKeyword(context, $(""), 0, 0, 0);
    appendStringInfo(buf, "%s %s", quote_identifier(colname), ordinality ? $("FOR ORDINALITY") : format_type_with_typemod(typid, typmod));
    if (ordinality) {
      continue;
    }
    // Set default_behavior to guide get_json_expr_options() on whether to
    // emit the ON ERROR / EMPTY clauses.
    if (colexpr.op === JSON_EXISTS_OP) {
      appendStringInfoString(buf, $(" EXISTS"));
      default_behavior = JSON_BEHAVIOR_FALSE;
    } else {
      if (colexpr.op === JSON_QUERY_OP) {
        const typcategory = byteBox(0);
        const typispreferred = [false];
        get_type_category_preferred(typid, typcategory, typispreferred);
        if (typcategory.$m.i8[typcategory.$o] === TYPCATEGORY_STRING) {
          appendStringInfoString(buf, colexpr.format.format_type === JS_FORMAT_JSONB ? $(" FORMAT JSONB") : $(" FORMAT JSON"));
        }
      }
      default_behavior = JSON_BEHAVIOR_NULL;
    }
    appendStringInfoString(buf, $(" PATH "));
    get_json_path_spec(colexpr.path_spec, context, showimplicit);
    get_json_expr_options(colexpr, context, default_behavior);
  }
  if (scan.child) {
    get_json_table_nested_columns(tf, scan.child, context, showimplicit, scan.colMin >= 0);
  }
  if (context.prettyFlags & 0x2) {
    context.indentLevel -= PRETTYINDENT_VAR;
  }
  appendContextKeyword(context, $(")"), 0, 0, 0);
}

/** get_json_table      - Parse back a JSON_TABLE function */
export function get_json_table(tf: TableFunc, context: deparse_context, showimplicit: boolean): void {
  const buf: StringInfoData = context.buf;
  const jexpr: JsonExpr = tf.docexpr as any as JsonExpr;
  const root: JsonTablePathScan = tf.plan as any as JsonTablePathScan;
  appendStringInfoString(buf, $("JSON_TABLE("));
  if (context.prettyFlags & 0x2) {
    context.indentLevel += PRETTYINDENT_VAR;
  }
  appendContextKeyword(context, $(""), 0, 0, 0);
  get_rule_expr(jexpr.formatted_expr, context, showimplicit);
  appendStringInfoString(buf, $(", "));
  get_const_expr(root.path.value, context, -1);
  appendStringInfo(buf, " AS %s", quote_identifier(root.path.name));
  if (jexpr.passing_values) {
    let lc1: ListCell = null;
    let lc2: ListCell = null;
    let needcomma: boolean = false;
    appendStringInfoChar(buf, 32 /* ' ' */);
    appendContextKeyword(context, $("PASSING "), 0, 0, 0);
    if (context.prettyFlags & 0x2) {
      context.indentLevel += PRETTYINDENT_VAR;
    }
    for (let lc1__state = { l1: jexpr.passing_names, l2: jexpr.passing_values, i: 0 } as ForBothState; (lc1 = lc1__state.l1 !== null && lc1__state.i < lc1__state.l1.length ? ListCell.at(lc1__state.l1.elements, lc1__state.i) : null, lc2 = lc1__state.l2 !== null && lc1__state.i < lc1__state.l2.length ? ListCell.at(lc1__state.l2.elements, lc1__state.i) : null, lc1 !== null && lc2 !== null); lc1__state.i++) {
      if (needcomma) {
        appendStringInfoString(buf, $(", "));
      }
      needcomma = true;
      appendContextKeyword(context, $(""), 0, 0, 0);
      get_rule_expr(lc2.ptr_value, context, false);
      appendStringInfo(buf, " AS %s", quote_identifier(lc1.ptr_value.sval));
    }
    if (context.prettyFlags & 0x2) {
      context.indentLevel -= PRETTYINDENT_VAR;
    }
  }
  get_json_table_columns(tf, tf.plan as any as JsonTablePathScan, context, showimplicit);
  if (jexpr.on_error.btype !== JSON_BEHAVIOR_EMPTY_ARRAY) {
    get_json_behavior(jexpr.on_error, context, $("ERROR"));
  }
  if (context.prettyFlags & 0x2) {
    context.indentLevel -= PRETTYINDENT_VAR;
  }
  appendContextKeyword(context, $(")"), 0, 0, 0);
}

/** get_tablefunc      - Parse back a table function */
export function get_tablefunc(tf: TableFunc, context: deparse_context, showimplicit: boolean): void {
  // XMLTABLE and JSON_TABLE are the only existing implementations.
  if (tf.functype === TFT_XMLTABLE) {
    get_xmltable(tf, context, showimplicit);
  } else if (tf.functype === TFT_JSON_TABLE) {
    get_json_table(tf, context, showimplicit);
  }
}

/**
 * get_from_clause      - Parse back a FROM clause
 *
 * "prefix" is the keyword that denotes the start of the list of FROM
 * elements. It is FROM when used to parse back SELECT and UPDATE, but
 * is USING when parsing back DELETE.
 */
export function get_from_clause(query: Query, prefix: Ptr, context: deparse_context): void {
  let $tmp: Ptr;
  const buf: StringInfoData = context.buf;
  let first: boolean = true;
  let l: ListCell = null;
  // We use the query's jointree as a guide to what to print.  However, we
  // must ignore auto-added RTEs that are marked not inFromCl. (These can
  // only appear at the top level of the jointree, so it's sufficient to
  // check here.)  This check also ensures we ignore the rule pseudo-RTEs
  // for NEW and OLD.
  for (let l__state = { l: query.jointree.fromlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const jtnode: Node = l.ptr_value;
    if (jtnode.type === T_RangeTblRef) {
      const varno: number = (jtnode as any as RangeTblRef).rtindex;
      const rte: RangeTblEntry = list_nth(query.rtable, varno - 1);
      if (!rte.inFromCl) {
        continue;
      }
    }
    if (first) {
      appendContextKeyword(context, prefix, -PRETTYINDENT_STD, PRETTYINDENT_STD, 2);
      first = false;
      get_from_clause_item(jtnode, query, context);
    } else {
      appendStringInfoString(buf, $(", "));
      const itembuf = new StringInfoData();
      // Put the new FROM item's text into itembuf so we can decide
      // after we've got it whether or not it needs to go on a new line.
      initStringInfo(itembuf);
      context.buf = itembuf;
      get_from_clause_item(jtnode, query, context);
      // Restore context's output buffer
      context.buf = buf;
      // Consider line-wrapping if enabled
      if ((context.prettyFlags & 0x2) !== 0 && context.wrapColumn >= 0) {
        // Does the new item start with a new line?
        if (itembuf.len > 0 && itembuf.data.$i8(0) === 10 /* \xa */) {
          // If so, we shouldn't add anything
          // instead, remove any trailing spaces currently in buf
          removeStringInfoSpaces(buf);
        } else {
          let trailing_nl$: Mem = null, trailing_nl = 0;
          // Locate the start of the current line in the buffer
          trailing_nl$ = memOf($tmp = strrchr(buf.data, 10 /* \xa */)), trailing_nl = offOf($tmp);
          if (trailing_nl$ === null) {
            trailing_nl$ = memOf($tmp = buf.data), trailing_nl = offOf($tmp);
          } else {
            trailing_nl++;
          }
          // Add a newline, plus some indentation, if the new item
          // would cause an overflow.
          if (strlen(ptrTo(trailing_nl$, trailing_nl)) + itembuf.len > context.wrapColumn) {
            appendContextKeyword(context, $(""), -PRETTYINDENT_STD, PRETTYINDENT_STD, PRETTYINDENT_VAR);
          }
        }
      }
      // Add the new item
      appendBinaryStringInfo(buf, itembuf.data, itembuf.len);
      // clean up
      pfree(itembuf.data);
    }
  }
}

export function get_from_clause_item(jtnode: Node, query: Query, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  const dpns: deparse_namespace = list_nth_cell(context.namespaces, 0).ptr_value;
  if (jtnode.type === T_RangeTblRef) {
    const varno: number = (jtnode as any as RangeTblRef).rtindex;
    const rte: RangeTblEntry = list_nth(query.rtable, varno - 1);
    const colinfo: deparse_columns = list_nth(dpns.rtable_columns, varno - 1);
    let rtfunc1: RangeTblFunction = null;
    if (rte.lateral) {
      appendStringInfoString(buf, $("LATERAL "));
    }
    // Print the FROM item proper
    switch (rte.rtekind) {
      case RTE_RELATION:
        // Normal relation RTE
        appendStringInfo(buf, "%s%s", rte.inh ? $("") : $("ONLY "), generate_relation_name(rte.relid, context.namespaces));
        break;
      case RTE_SUBQUERY:
        // Subquery RTE
        appendStringInfoChar(buf, 40 /* '(' */);
        get_query_def(rte.subquery, buf, context.namespaces, null, true, context.prettyFlags, context.wrapColumn, context.indentLevel);
        appendStringInfoChar(buf, 41 /* ')' */);
        break;
      case RTE_FUNCTION:
        // Function RTE
        rtfunc1 = list_nth_cell(rte.functions, 0).ptr_value;
        // Omit ROWS FROM() syntax for just one function, unless it
        // has both a coldeflist and WITH ORDINALITY. If it has both,
        // we must use ROWS FROM() syntax to avoid ambiguity about
        // whether the coldeflist includes the ordinality column.
        if (list_length(rte.functions) === 1 && (rtfunc1.funccolnames === null || !rte.funcordinality)) {
          get_rule_expr_funccall(rtfunc1.funcexpr, context, true);
          // we'll print the coldeflist below, if it has one
        } else {
          let all_unnest: boolean = false;
          let lc: ListCell = null;
          // If all the function calls in the list are to unnest,
          // and none need a coldeflist, then collapse the list back
          // down to UNNEST(args).  (If we had more than one
          // built-in unnest function, this would get more
          // difficult.)
          //
          // XXX This is pretty ugly, since it makes not-terribly-
          // future-proof assumptions about what the parser would do
          // with the output; but the alternative is to emit our
          // nonstandard ROWS FROM() notation for what might have
          // been a perfectly spec-compliant multi-argument
          // UNNEST().
          all_unnest = true;
          for (let lc__state = { l: rte.functions, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
            const rtfunc: RangeTblFunction = lc.ptr_value;
            if (rtfunc.funcexpr.type !== T_FuncExpr || (rtfunc.funcexpr as any as FuncExpr).funcid !== F_UNNEST_ANYARRAY || rtfunc.funccolnames !== null) {
              all_unnest = false;
              break;
            }
          }
          if (all_unnest) {
            let allargs: List = null;
            for (let lc__state = { l: rte.functions, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
              const rtfunc: RangeTblFunction = lc.ptr_value;
              const args: List = (rtfunc.funcexpr as any as FuncExpr).args;
              allargs = list_concat(allargs, args);
            }
            appendStringInfoString(buf, $("UNNEST("));
            get_rule_expr(allargs as any as Node, context, true);
            appendStringInfoChar(buf, 41 /* ')' */);
          } else {
            let funcno: number = 0;
            appendStringInfoString(buf, $("ROWS FROM("));
            for (let lc__state = { l: rte.functions, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
              const rtfunc: RangeTblFunction = lc.ptr_value;
              if (funcno > 0) {
                appendStringInfoString(buf, $(", "));
              }
              get_rule_expr_funccall(rtfunc.funcexpr, context, true);
              if (rtfunc.funccolnames !== null) {
                // Reconstruct the column definition list
                appendStringInfoString(buf, $(" AS "));
                get_from_clause_coldeflist(rtfunc, null, context);
              }
              funcno++;
            }
            appendStringInfoChar(buf, 41 /* ')' */);
          }
          // prevent printing duplicate coldeflist below
          rtfunc1 = null;
        }
        if (rte.funcordinality) {
          appendStringInfoString(buf, $(" WITH ORDINALITY"));
        }
        break;
      case RTE_TABLEFUNC:
        get_tablefunc(rte.tablefunc, context, true);
        break;
      case RTE_VALUES:
        // Values list RTE
        appendStringInfoChar(buf, 40 /* '(' */);
        get_values_def(rte.values_lists, context);
        appendStringInfoChar(buf, 41 /* ')' */);
        break;
      case RTE_CTE:
        appendStringInfoString(buf, quote_identifier(rte.ctename));
        break;
      default:
        throw elog(21, $c, 12701, 'get_from_clause_item')("unrecognized RTE kind: %d", rte.rtekind | 0);
        break;
    }
    // Print the relation alias, if needed
    get_rte_alias(rte, varno, false, context);
    // Print the column definitions or aliases, if needed
    if (rtfunc1 !== null && rtfunc1.funccolnames !== null) {
      // Reconstruct the columndef list, which is also the aliases
      get_from_clause_coldeflist(rtfunc1, colinfo, context);
    } else {
      // Else print column aliases as needed
      get_column_alias_list(colinfo, context);
    }
    // Tablesample clause must go after any alias
    if (rte.rtekind === RTE_RELATION && rte.tablesample !== null) {
      get_tablesample_def(rte.tablesample, context);
    }
  } else if (jtnode.type === T_JoinExpr) {
    const j: JoinExpr = jtnode as any as JoinExpr;
    const colinfo: deparse_columns = list_nth(dpns.rtable_columns, j.rtindex - 1);
    let need_paren_on_right: boolean = false;
    need_paren_on_right = (context.prettyFlags & 0x1) !== 0 && j.rarg.type !== T_RangeTblRef && !(j.rarg.type === T_JoinExpr && (j.rarg as any as JoinExpr).alias !== null);
    if ((context.prettyFlags & 0x1) === 0 || j.alias !== null) {
      appendStringInfoChar(buf, 40 /* '(' */);
    }
    get_from_clause_item(j.larg, query, context);
    switch (j.jointype) {
      case JOIN_INNER:
        if (j.quals) {
          appendContextKeyword(context, $(" JOIN "), -PRETTYINDENT_STD, PRETTYINDENT_STD, PRETTYINDENT_JOIN);
        } else {
          appendContextKeyword(context, $(" CROSS JOIN "), -PRETTYINDENT_STD, PRETTYINDENT_STD, PRETTYINDENT_JOIN);
        }
        break;
      case JOIN_LEFT:
        appendContextKeyword(context, $(" LEFT JOIN "), -PRETTYINDENT_STD, PRETTYINDENT_STD, PRETTYINDENT_JOIN);
        break;
      case JOIN_FULL:
        appendContextKeyword(context, $(" FULL JOIN "), -PRETTYINDENT_STD, PRETTYINDENT_STD, PRETTYINDENT_JOIN);
        break;
      case JOIN_RIGHT:
        appendContextKeyword(context, $(" RIGHT JOIN "), -PRETTYINDENT_STD, PRETTYINDENT_STD, PRETTYINDENT_JOIN);
        break;
      default:
        throw elog(21, $c, 12772, 'get_from_clause_item')("unrecognized join type: %d", j.jointype | 0);
    }
    if (need_paren_on_right) {
      appendStringInfoChar(buf, 40 /* '(' */);
    }
    get_from_clause_item(j.rarg, query, context);
    if (need_paren_on_right) {
      appendStringInfoChar(buf, 41 /* ')' */);
    }
    if (j.usingClause) {
      let lc: ListCell = null;
      let first: boolean = true;
      appendStringInfoString(buf, $(" USING ("));
      // Use the assigned names, not what's in usingClause
      for (let lc__state = { l: colinfo.usingNames, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const colname: Ptr = lc.ptr_value;
        if (first) {
          first = false;
        } else {
          appendStringInfoString(buf, $(", "));
        }
        appendStringInfoString(buf, quote_identifier(colname));
      }
      appendStringInfoChar(buf, 41 /* ')' */);
      if (j.join_using_alias) {
        appendStringInfo(buf, " AS %s", quote_identifier(j.join_using_alias.aliasname));
      }
    } else if (j.quals) {
      appendStringInfoString(buf, $(" ON "));
      if ((context.prettyFlags & 0x1) === 0) {
        appendStringInfoChar(buf, 40 /* '(' */);
      }
      get_rule_expr(j.quals, context, false);
      if ((context.prettyFlags & 0x1) === 0) {
        appendStringInfoChar(buf, 41 /* ')' */);
      }
    } else if (j.jointype !== JOIN_INNER) {
      // If we didn't say CROSS JOIN above, we must provide an ON
      appendStringInfoString(buf, $(" ON TRUE"));
    }
    if ((context.prettyFlags & 0x1) === 0 || j.alias !== null) {
      appendStringInfoChar(buf, 41 /* ')' */);
    }
    // Yes, it's correct to put alias after the right paren ...
    if (j.alias !== null) {
      // Note that it's correct to emit an alias clause if and only if
      // there was one originally.  Otherwise we'd be converting a named
      // join to unnamed or vice versa, which creates semantic
      // subtleties we don't want.  However, we might print a different
      // alias name than was there originally.
      appendStringInfo(buf, " %s", quote_identifier(get_rtable_name(j.rtindex, context)));
      get_column_alias_list(colinfo, context);
    }
  } else {
    throw elog(21, $c, 12840, 'get_from_clause_item')("unrecognized node type: %d", jtnode.type | 0);
  }
}

/**
 * get_rte_alias - print the relation's alias, if needed
 *
 * If printed, the alias is preceded by a space, or by " AS " if use_as is true.
 */
export function get_rte_alias(rte: RangeTblEntry, varno: number, use_as: boolean, context: deparse_context): void {
  const dpns: deparse_namespace = list_nth_cell(context.namespaces, 0).ptr_value;
  const refname: Ptr = get_rtable_name(varno, context);
  const colinfo: deparse_columns = list_nth(dpns.rtable_columns, varno - 1);
  let printalias: boolean = false;
  if (rte.alias !== null) {
    // Always print alias if user provided one
    printalias = true;
  } else if (colinfo.printaliases) {
    // Always print alias if we need to print column aliases
    printalias = true;
  } else if (rte.rtekind === RTE_RELATION) {
    // No need to print alias if it's same as relation name (this would
    // normally be the case, but not if set_rtable_names had to resolve a
    // conflict).
    if (strcmp(refname, get_relation_name(rte.relid)) !== 0) {
      printalias = true;
    }
  } else if (rte.rtekind === RTE_FUNCTION) {
    // For a function RTE, always print alias.  This covers possible
    // renaming of the function and/or instability of the FigureColname
    // rules for things that aren't simple functions.  Note we'd need to
    // force it anyway for the columndef list case.
    printalias = true;
  } else if (rte.rtekind === RTE_SUBQUERY || rte.rtekind === RTE_VALUES) {
    // For a subquery, always print alias.  This makes the output
    // SQL-spec-compliant, even though we allow such aliases to be omitted
    // on input.
    printalias = true;
  } else if (rte.rtekind === RTE_CTE) {
    // No need to print alias if it's same as CTE name (this would
    // normally be the case, but not if set_rtable_names had to resolve a
    // conflict).
    if (strcmp(refname, rte.ctename) !== 0) {
      printalias = true;
    }
  }
  if (printalias) {
    appendStringInfo(context.buf, "%s%s", use_as ? $(" AS ") : $(" "), quote_identifier(refname));
  }
}

/**
 * get_column_alias_list - print column alias list for an RTE
 *
 * Caller must already have printed the relation's alias name.
 */
export function get_column_alias_list(colinfo: deparse_columns, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  let i: number = 0;
  let first: boolean = true;
  // Don't print aliases if not needed
  if (!colinfo.printaliases) {
    return;
  }
  for (i = 0; i < colinfo.num_new_cols; i++) {
    const colname: Ptr = colinfo.new_colnames[i];
    if (first) {
      appendStringInfoChar(buf, 40 /* '(' */);
      first = false;
    } else {
      appendStringInfoString(buf, $(", "));
    }
    appendStringInfoString(buf, quote_identifier(colname));
  }
  if (!first) {
    appendStringInfoChar(buf, 41 /* ')' */);
  }
}

/**
 * get_from_clause_coldeflist - reproduce FROM clause coldeflist
 *
 * When printing a top-level coldeflist (which is syntactically also the
 * relation's column alias list), use column names from colinfo.  But when
 * printing a coldeflist embedded inside ROWS FROM(), we prefer to use the
 * original coldeflist's names, which are available in rtfunc->funccolnames.
 * Pass NULL for colinfo to select the latter behavior.
 *
 * The coldeflist is appended immediately (no space) to buf.  Caller is
 * responsible for ensuring that an alias or AS is present before it.
 */
export function get_from_clause_coldeflist(rtfunc: RangeTblFunction, colinfo: deparse_columns, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  let l1: ListCell = null;
  let l2: ListCell = null;
  let l3: ListCell = null;
  let l4: ListCell = null;
  let i: number = 0;
  appendStringInfoChar(buf, 40 /* '(' */);
  i = 0;
  for (let l1__state = { l1: rtfunc.funccoltypes, l2: rtfunc.funccoltypmods, l3: rtfunc.funccolcollations, l4: rtfunc.funccolnames, i: 0 } as ForFourState; (l1 = l1__state.l1 !== null && l1__state.i < l1__state.l1.length ? ListCell.at(l1__state.l1.elements, l1__state.i) : null, l2 = l1__state.l2 !== null && l1__state.i < l1__state.l2.length ? ListCell.at(l1__state.l2.elements, l1__state.i) : null, l3 = l1__state.l3 !== null && l1__state.i < l1__state.l3.length ? ListCell.at(l1__state.l3.elements, l1__state.i) : null, l4 = l1__state.l4 !== null && l1__state.i < l1__state.l4.length ? ListCell.at(l1__state.l4.elements, l1__state.i) : null, l1 !== null && l2 !== null && l3 !== null && l4 !== null); l1__state.i++) {
    const atttypid: Oid = l1.oid_value;
    const atttypmod: number = l2.int_value;
    const attcollation: Oid = l3.oid_value;
    let attname: Ptr = null;
    if (colinfo) {
      attname = colinfo.colnames[i];
    } else {
      attname = l4.ptr_value.sval;
    } // shouldn't be any dropped columns here
    if (i > 0) {
      appendStringInfoString(buf, $(", "));
    }
    appendStringInfo(buf, "%s %s", quote_identifier(attname), format_type_with_typemod(atttypid, atttypmod));
    if (attcollation !== 0 && attcollation !== get_typcollation(atttypid)) {
      appendStringInfo(buf, " COLLATE %s", generate_collation_name(attcollation));
    }
    i++;
  }
  appendStringInfoChar(buf, 41 /* ')' */);
}

/** get_tablesample_def      - print a TableSampleClause */
export function get_tablesample_def(tablesample: TableSampleClause, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  let nargs: number = 0;
  let l: ListCell = null;
  const argtypes = new Uint32Array(1);
  // We should qualify the handler's function name if it wouldn't be
  // resolved by lookup in the current search path.
  argtypes[0] = INTERNALOID;
  appendStringInfo(buf, " TABLESAMPLE %s (", generate_function_name(tablesample.tsmhandler, 1, null, argtypes, false, null, false));
  nargs = 0;
  for (let l__state = { l: tablesample.args, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    if (nargs++ > 0) {
      appendStringInfoString(buf, $(", "));
    }
    get_rule_expr(l.ptr_value, context, false);
  }
  appendStringInfoChar(buf, 41 /* ')' */);
  if (tablesample.repeatable !== null) {
    appendStringInfoString(buf, $(" REPEATABLE ("));
    get_rule_expr(tablesample.repeatable as any as Node, context, false);
    appendStringInfoChar(buf, 41 /* ')' */);
  }
}

/**
 * get_opclass_name      - fetch name of an index operator class
 *
 * The opclass name is appended (after a space) to buf.
 *
 * Output is suppressed if the opclass is the default for the given
 * actual_datatype.  (If you don't want this behavior, just pass
 * InvalidOid for actual_datatype.)
 */
export function get_opclass_name(opclass: Oid, actual_datatype: Oid, buf: StringInfoData): void {
  let ht_opc: HeapTupleData = null;
  let opcrec: FormData_pg_opclass = null;
  let opcname: Ptr = null;
  let nspname: Ptr = null;
  ht_opc = SearchSysCache1(CLAOID, ObjectIdGetDatum(opclass));
  if (ht_opc === null) {
    throw elog(21, $c, 13066, 'get_opclass_name')("cache lookup failed for opclass %u", opclass);
  }
  opcrec = FormData_pg_opclass.of(GETSTRUCT(ht_opc));
  if (actual_datatype === 0 || GetDefaultOpClass(actual_datatype, opcrec.opcmethod) !== opclass) {
    // Okay, we need the opclass name.  Do we need to qualify it?
    opcname = opcrec.opcname.data;
    if (OpclassIsVisible(opclass)) {
      appendStringInfo(buf, " %s", quote_identifier(opcname));
    } else {
      nspname = get_namespace_name_or_temp(opcrec.opcnamespace);
      appendStringInfo(buf, " %s.%s", quote_identifier(nspname), quote_identifier(opcname));
    }
  }
  ReleaseSysCache(ht_opc);
}

/**
 * generate_opclass_name
 *   Compute the name to display for an opclass specified by OID
 *
 * The result includes all necessary quoting and schema-prefixing.
 */
export function generate_opclass_name(opclass: Oid): Ptr {
  const buf = new StringInfoData();
  initStringInfo(buf);
  get_opclass_name(opclass, InvalidOid, buf);
  return buf.data.$add(1); // get_opclass_name() prepends space
}

/**
 * processIndirection - take care of array and subfield assignment
 *
 * We strip any top-level FieldStore or assignment SubscriptingRef nodes that
 * appear in the input, printing them as decoration for the base column
 * name (which we assume the caller just printed).  We might also need to
 * strip CoerceToDomain nodes, but only ones that appear above assignment
 * nodes.
 *
 * Returns the subexpression that's to be assigned.
 */
export function processIndirection(node: Node, context: deparse_context): Node {
  const buf: StringInfoData = context.buf;
  let cdomain: CoerceToDomain = null;
  for (;;) {
    if (node === null) {
      break;
    }
    if (node.type === T_FieldStore) {
      const fstore: FieldStore = node as any as FieldStore;
      let typrelid: Oid = 0;
      let fieldname: Ptr = null;
      // lookup tuple type
      typrelid = get_typ_typrelid(fstore.resulttype);
      if (typrelid === 0) {
        throw elog(21, $c, 13134, 'processIndirection')("argument type %s of FieldStore is not a tuple type", format_type_be(fstore.resulttype));
      }
      // Print the field name.  There should only be one target field in
      // stored rules.  There could be more than that in executable
      // target lists, but this function cannot be used for that case.
      fieldname = get_attname(typrelid, toInt16(list_nth_cell(fstore.fieldnums, 0).int_value), false);
      appendStringInfo(buf, ".%s", quote_identifier(fieldname));
      // We ignore arg since it should be an uninteresting reference to
      // the target column or subcolumn.
      node = list_nth_cell(fstore.newvals, 0).ptr_value;
    } else if (node.type === T_SubscriptingRef) {
      const sbsref: SubscriptingRef = node as any as SubscriptingRef;
      if (sbsref.refassgnexpr === null) {
        break;
      }
      printSubscripts(sbsref, context);
      // We ignore refexpr since it should be an uninteresting reference
      // to the target column or subcolumn.
      node = sbsref.refassgnexpr as any as Node;
    } else if (node.type === T_CoerceToDomain) {
      cdomain = node as any as CoerceToDomain;
      // If it's an explicit domain coercion, we're done
      if (cdomain.coercionformat !== COERCE_IMPLICIT_CAST) {
        break;
      }
      // Tentatively descend past the CoerceToDomain
      node = cdomain.arg as any as Node;
    } else {
      break;
    }
  }
  // If we descended past a CoerceToDomain whose argument turned out not to
  // be a FieldStore or array assignment, back up to the CoerceToDomain.
  // (This is not enough to be fully correct if there are nested implicit
  // CoerceToDomains, but such cases shouldn't ever occur.)
  if (cdomain !== null && node === cdomain.arg as any as Node) {
    node = cdomain as any as Node;
  }
  return node;
}

export function printSubscripts(sbsref: SubscriptingRef, context: deparse_context): void {
  const buf: StringInfoData = context.buf;
  let lowlist_item: ListCell = null;
  let uplist_item: ListCell = null;
  lowlist_item = list_head(sbsref.reflowerindexpr); // could be NULL
  for (let uplist_item__state = { l: sbsref.refupperindexpr, i: 0 } as ForEachState; uplist_item__state.l !== null && uplist_item__state.i < uplist_item__state.l.length ? (uplist_item = ListCell.at(uplist_item__state.l.elements, uplist_item__state.i), 1) : (uplist_item = null, 0); uplist_item__state.i++) {
    appendStringInfoChar(buf, 91 /* '[' */);
    if (lowlist_item) {
      // If subexpression is NULL, get_rule_expr prints nothing
      get_rule_expr(lowlist_item.ptr_value, context, false);
      appendStringInfoChar(buf, 58 /* ':' */);
      lowlist_item = lnext(sbsref.reflowerindexpr, lowlist_item);
    }
    // If subexpression is NULL, get_rule_expr prints nothing
    get_rule_expr(uplist_item.ptr_value, context, false);
    appendStringInfoChar(buf, 93 /* ']' */);
  }
}

/**
 * quote_identifier      - Quote an identifier only if needed
 *
 * When quotes are needed, we palloc the required space; slightly
 * space-wasteful but well worth it for notational simplicity.
 */
export function quote_identifier(ident: Ptr): Ptr {
  // Can avoid quoting if ident starts with a lowercase letter or underscore
  // and contains only lowercase letters, digits, and underscores, *and* is
  // not any SQL keyword.  Otherwise, supply quotes.
  let nquotes: number = 0;
  let safe: boolean = false;
  let ptr$: Mem = null, ptr = 0;
  let result: Ptr = null;
  let optr$: Mem = null, optr = 0;
  // would like to use <ctype.h> macros here, but they might yield unwanted
  // locale-specific results...
  safe = ident.$m.i8[ident.$o] >= 97 /* 'a' */ && ident.$m.i8[ident.$o] <= 122 /* 'z' */ || ident.$m.i8[ident.$o] === 95 /* '_' */;
  for (ptr$ = memOf(ident), ptr = offOf(ident); ptr$.i8[ptr]; ptrTo(ptr$, ptr++)) {
    const ch: number = ptr$.i8[ptr];
    if (ch >= 97 /* 'a' */ && ch <= 122 /* 'z' */ || ch >= 48 /* '0' */ && ch <= 57 /* '9' */ || ch === 95 /* '_' */) {
      // okay
    } else {
      safe = false;
      if (ch === 34 /* '"' */) {
        nquotes++;
      }
    }
  }
  if (quote_all_identifiers) {
    safe = false;
  }
  if (safe) {
    // Check for keyword.  We quote keywords except for unreserved ones.
    // (In some cases we could avoid quoting a col_name or type_func_name
    // keyword, but it seems much harder than it's worth to tell that.)
    //
    // Note: ScanKeywordLookup() does case-insensitive comparison, but
    // that's fine, since we already know we have all-lower-case.
    const kwnum: number = ScanKeywordLookup(ident, ScanKeywords);
    if (kwnum >= 0 && ScanKeywordCategories.$m.u8[ScanKeywordCategories.$o + kwnum] !== UNRESERVED_KEYWORD) {
      safe = false;
    }
  }
  if (safe) {
    return ident; // no change needed
  }
  result = palloc(strlen(ident) + nquotes + 2 + 1);
  optr$ = memOf(result), optr = offOf(result);
  optr$.i8[optr++] = 34 /* '"' */;
  for (ptr$ = memOf(ident), ptr = offOf(ident); ptr$.i8[ptr]; ptrTo(ptr$, ptr++)) {
    const ch: number = ptr$.i8[ptr];
    if (ch === 34 /* '"' */) {
      optr$.i8[optr++] = 34 /* '"' */;
    }
    optr$.i8[optr++] = ch;
  }
  optr$.i8[optr++] = 34 /* '"' */;
  optr$.i8[optr] = 0 /* \x0 */;
  return result;
}

/**
 * quote_qualified_identifier  - Quote a possibly-qualified identifier
 *
 * Return a name of the form qualifier.ident, or just ident if qualifier
 * is NULL, quoting each component if necessary.  The result is palloc'd.
 */
export function quote_qualified_identifier(qualifier: Ptr, ident: Ptr): Ptr {
  const buf = new StringInfoData();
  initStringInfo(buf);
  if (qualifier) {
    appendStringInfo(buf, "%s.", quote_identifier(qualifier));
  }
  appendStringInfoString(buf, quote_identifier(ident));
  return buf.data;
}

/**
 * get_relation_name
 *   Get the unqualified name of a relation specified by OID
 *
 * This differs from the underlying get_rel_name() function in that it will
 * throw error instead of silently returning NULL if the OID is bad.
 */
export function get_relation_name(relid: Oid): Ptr {
  const relname: Ptr = get_rel_name(relid);
  if (relname === null) {
    throw elog(21, $c, 13333, 'get_relation_name')("cache lookup failed for relation %u", relid);
  }
  return relname;
}

/**
 * generate_relation_name
 *   Compute the name to display for a relation specified by OID
 *
 * The result includes all necessary quoting and schema-prefixing.
 *
 * If namespaces isn't NIL, it must be a list of deparse_namespace nodes.
 * We will forcibly qualify the relation name if it equals any CTE name
 * visible in the namespace list.
 */
export function generate_relation_name(relid: Oid, namespaces: List): Ptr {
  let tp: HeapTupleData = null;
  let reltup: FormData_pg_class = null;
  let need_qual: boolean = false;
  let nslist: ListCell = null;
  let relname: Ptr = null;
  let nspname: Ptr = null;
  let result: Ptr = null;
  tp = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tp === null) {
    throw elog(21, $c, 13360, 'generate_relation_name')("cache lookup failed for relation %u", relid);
  }
  reltup = FormData_pg_class.of(GETSTRUCT(tp));
  relname = reltup.relname.data;
  // Check for conflicting CTE name
  need_qual = false;
  for (let nslist__state = { l: namespaces, i: 0 } as ForEachState; nslist__state.l !== null && nslist__state.i < nslist__state.l.length ? (nslist = ListCell.at(nslist__state.l.elements, nslist__state.i), 1) : (nslist = null, 0); nslist__state.i++) {
    const dpns: deparse_namespace = nslist.ptr_value;
    let ctlist: ListCell = null;
    for (let ctlist__state = { l: dpns.ctes, i: 0 } as ForEachState; ctlist__state.l !== null && ctlist__state.i < ctlist__state.l.length ? (ctlist = ListCell.at(ctlist__state.l.elements, ctlist__state.i), 1) : (ctlist = null, 0); ctlist__state.i++) {
      const cte: CommonTableExpr = ctlist.ptr_value;
      if (strcmp(cte.ctename, relname) === 0) {
        need_qual = true;
        break;
      }
    }
    if (need_qual) {
      break;
    }
  }
  // Otherwise, qualify the name if not visible in search path
  if (!need_qual) {
    need_qual = !RelationIsVisible(relid);
  }
  if (need_qual) {
    nspname = get_namespace_name_or_temp(reltup.relnamespace);
  } else {
    nspname = null;
  }
  result = quote_qualified_identifier(nspname, relname);
  ReleaseSysCache(tp);
  return result;
}

/**
 * generate_qualified_relation_name
 *   Compute the name to display for a relation specified by OID
 *
 * As above, but unconditionally schema-qualify the name.
 */
export function generate_qualified_relation_name(relid: Oid): Ptr {
  let tp: HeapTupleData = null;
  let reltup: FormData_pg_class = null;
  let result: Ptr = null;
  tp = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tp === null) {
    throw elog(21, $c, 13416, 'generate_qualified_relation_name')("cache lookup failed for relation %u", relid);
  }
  reltup = FormData_pg_class.of(GETSTRUCT(tp));
  result = get_qualified_objname(reltup.relnamespace, reltup.relname.data);
  ReleaseSysCache(tp);
  return result;
}

/**
 * generate_function_name
 *   Compute the name to display for a function specified by OID,
 *   given that it is being called with the specified actual arg names and
 *   types.  (Those matter because of ambiguous-function resolution rules.)
 *
 * If we're dealing with a potentially variadic function (in practice, this
 * means a FuncExpr or Aggref, not some other way of calling a function), then
 * has_variadic must specify whether variadic arguments have been merged,
 * and *use_variadic_p will be set to indicate whether to print VARIADIC in
 * the output.  For non-FuncExpr cases, has_variadic should be false and
 * use_variadic_p can be NULL.
 *
 * inGroupBy must be true if we're deparsing a GROUP BY clause.
 *
 * The result includes all necessary quoting and schema-prefixing.
 */
export function generate_function_name(funcid: Oid, nargs: number, argnames: List, argtypes: Arr<Oid>, has_variadic: boolean, use_variadic_p: Arr<boolean>, inGroupBy: boolean): Ptr {
  let result: Ptr = null;
  let proctup: HeapTupleData = null;
  let procform: FormData_pg_proc = null;
  let proname: Ptr = null;
  let use_variadic: boolean = false;
  let nspname: Ptr = null;
  let p_result: FuncDetailCode = 0;
  const fgc_flags = [0];
  const p_funcid = [0];
  const p_rettype = [0];
  const p_retset = [false];
  const p_nvargs = [0];
  const p_vatype = [0];
  const p_true_typeids = [null] as Arr<Arr<Oid>>;
  let force_qualify: boolean = false;
  proctup = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (proctup === null) {
    throw elog(21, $c, 13466, 'generate_function_name')("cache lookup failed for function %u", funcid);
  }
  procform = FormData_pg_proc.of(GETSTRUCT(proctup));
  proname = procform.proname.data;
  // Due to parser hacks to avoid needing to reserve CUBE, we need to force
  // qualification of some function names within GROUP BY.
  if (inGroupBy) {
    if (strcmp(proname, $("cube")) === 0 || strcmp(proname, $("rollup")) === 0) {
      force_qualify = true;
    }
  }
  // Determine whether VARIADIC should be printed.  We must do this first
  // since it affects the lookup rules in func_get_detail().
  //
  // We always print VARIADIC if the function has a merged variadic-array
  // argument.  Note that this is always the case for functions taking a
  // VARIADIC argument type other than VARIADIC ANY.  If we omitted VARIADIC
  // and printed the array elements as separate arguments, the call could
  // match a newer non-VARIADIC function.
  if (use_variadic_p) {
    // Parser should not have set funcvariadic unless fn is variadic
    use_variadic = has_variadic;
    use_variadic_p[0] = use_variadic;
  } else {
    use_variadic = false;
  }
  // The idea here is to schema-qualify only if the parser would fail to
  // resolve the correct function given the unqualified func name with the
  // specified argtypes and VARIADIC flag.  But if we already decided to
  // force qualification, then we can skip the lookup and pretend we didn't
  // find it.
  if (!force_qualify) {
    p_result = func_get_detail(list_make1_impl(T_List, list_make_ptr_cell(makeString(proname))), null, argnames, nargs, argtypes, !use_variadic, true, false, fgc_flags, p_funcid, p_rettype, p_retset, p_nvargs, p_vatype, p_true_typeids, null);
  } else {
    p_result = FUNCDETAIL_NOTFOUND;
    p_funcid[0] = InvalidOid;
  }
  if ((p_result === FUNCDETAIL_NORMAL || p_result === FUNCDETAIL_AGGREGATE || p_result === FUNCDETAIL_WINDOWFUNC) && p_funcid[0] === funcid) {
    nspname = null;
  } else {
    nspname = get_namespace_name_or_temp(procform.pronamespace);
  }
  result = quote_qualified_identifier(nspname, proname);
  ReleaseSysCache(proctup);
  return result;
}

/**
 * generate_operator_name
 *   Compute the name to display for an operator specified by OID,
 *   given that it is being called with the specified actual arg types.
 *   (Arg types matter because of ambiguous-operator resolution rules.
 *   Pass InvalidOid for unused arg of a unary operator.)
 *
 * The result includes all necessary quoting and schema-prefixing,
 * plus the OPERATOR() decoration needed to use a qualified operator name
 * in an expression.
 */
export function generate_operator_name(operid: Oid, arg1: Oid, arg2: Oid): Ptr {
  let opertup: HeapTupleData = null;
  let operform: FormData_pg_operator = null;
  let oprname: Ptr = null;
  let nspname: Ptr = null;
  let p_result: HeapTupleData = null;
  const buf = new StringInfoData();
  initStringInfo(buf);
  opertup = SearchSysCache1(OPEROID, ObjectIdGetDatum(operid));
  if (opertup === null) {
    throw elog(21, $c, 13564, 'generate_operator_name')("cache lookup failed for operator %u", operid);
  }
  operform = FormData_pg_operator.of(GETSTRUCT(opertup));
  oprname = operform.oprname.data;
  // The idea here is to schema-qualify only if the parser would fail to
  // resolve the correct operator given the unqualified op name with the
  // specified argtypes.
  switch (operform.oprkind) {
    case 98 /* 'b' */:
      p_result = oper(null, list_make1_impl(T_List, list_make_ptr_cell(makeString(oprname))), arg1, arg2, true, -1);
      break;
    case 108 /* 'l' */:
      p_result = left_oper(null, list_make1_impl(T_List, list_make_ptr_cell(makeString(oprname))), arg2, true, -1);
      break;
    default:
      throw elog(21, $c, 13584, 'generate_operator_name')("unrecognized oprkind: %d", operform.oprkind);
      p_result = null; // keep compiler quiet
      break;
  }
  if (p_result !== null && oprid(p_result) === operid) {
    nspname = null;
  } else {
    nspname = get_namespace_name_or_temp(operform.oprnamespace);
    appendStringInfo(buf, "OPERATOR(%s.", quote_identifier(nspname));
  }
  appendStringInfoString(buf, oprname);
  if (nspname) {
    appendStringInfoChar(buf, 41 /* ')' */);
  }
  if (p_result !== null) {
    ReleaseSysCache(p_result);
  }
  ReleaseSysCache(opertup);
  return buf.data;
}

/**
 * generate_operator_clause --- generate a binary-operator WHERE clause
 *
 * This is used for internally-generated-and-executed SQL queries, where
 * precision is essential and readability is secondary.  The basic
 * requirement is to append "leftop op rightop" to buf, where leftop and
 * rightop are given as strings and are assumed to yield types leftoptype
 * and rightoptype; the operator is identified by OID.  The complexity
 * comes from needing to be sure that the parser will select the desired
 * operator when the query is parsed.  We always name the operator using
 * OPERATOR(schema.op) syntax, so as to avoid search-path uncertainties.
 * We have to emit casts too, if either input isn't already the input type
 * of the operator; else we are at the mercy of the parser's heuristics for
 * ambiguous-operator resolution.  The caller must ensure that leftop and
 * rightop are suitable arguments for a cast operation; it's best to insert
 * parentheses if they aren't just variables or parameters.
 */
export function generate_operator_clause(buf: StringInfoData, leftop: Ptr, leftoptype: Oid, opoid: Oid, rightop: Ptr, rightoptype: Oid): void {
  let opertup: HeapTupleData = null;
  let operform: FormData_pg_operator = null;
  let oprname: Ptr = null;
  let nspname: Ptr = null;
  opertup = SearchSysCache1(OPEROID, ObjectIdGetDatum(opoid));
  if (opertup === null) {
    throw elog(21, $c, 13640, 'generate_operator_clause')("cache lookup failed for operator %u", opoid);
  }
  operform = FormData_pg_operator.of(GETSTRUCT(opertup));
  oprname = operform.oprname.data;
  nspname = get_namespace_name(operform.oprnamespace);
  appendStringInfoString(buf, leftop);
  if (leftoptype !== operform.oprleft) {
    add_cast_to(buf, operform.oprleft);
  }
  appendStringInfo(buf, " OPERATOR(%s.", quote_identifier(nspname));
  appendStringInfoString(buf, oprname);
  appendStringInfo(buf, ") %s", rightop);
  if (rightoptype !== operform.oprright) {
    add_cast_to(buf, operform.oprright);
  }
  ReleaseSysCache(opertup);
}

/**
 * Add a cast specification to buf.  We spell out the type name the hard way,
 * intentionally not using format_type_be().  This is to avoid corner cases
 * for CHARACTER, BIT, and perhaps other types, where specifying the type
 * using SQL-standard syntax results in undesirable data truncation.  By
 * doing it this way we can be certain that the cast will have default (-1)
 * target typmod.
 */
export function add_cast_to(buf: StringInfoData, typid: Oid): void {
  let typetup: HeapTupleData = null;
  let typform: FormData_pg_type = null;
  let typname: Ptr = null;
  let nspname: Ptr = null;
  typetup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
  if (typetup === null) {
    throw elog(21, $c, 13677, 'add_cast_to')("cache lookup failed for type %u", typid);
  }
  typform = FormData_pg_type.of(GETSTRUCT(typetup));
  typname = typform.typname.data;
  nspname = get_namespace_name_or_temp(typform.typnamespace);
  appendStringInfo(buf, "::%s.%s", quote_identifier(nspname), quote_identifier(typname));
  ReleaseSysCache(typetup);
}

/**
 * generate_qualified_type_name
 *   Compute the name to display for a type specified by OID
 *
 * This is different from format_type_be() in that we unconditionally
 * schema-qualify the name.  That also means no special syntax for
 * SQL-standard type names ... although in current usage, this should
 * only get used for domains, so such cases wouldn't occur anyway.
 */
export function generate_qualified_type_name(typid: Oid): Ptr {
  let tp: HeapTupleData = null;
  let typtup: FormData_pg_type = null;
  let typname: Ptr = null;
  let nspname: Ptr = null;
  let result: Ptr = null;
  tp = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
  if (tp === null) {
    throw elog(21, $c, 13709, 'generate_qualified_type_name')("cache lookup failed for type %u", typid);
  }
  typtup = FormData_pg_type.of(GETSTRUCT(tp));
  typname = typtup.typname.data;
  nspname = get_namespace_name_or_temp(typtup.typnamespace);
  if (nspname === null) {
    throw elog(21, $c, 13715, 'generate_qualified_type_name')("cache lookup failed for namespace %u", typtup.typnamespace);
  }
  result = quote_qualified_identifier(nspname, typname);
  ReleaseSysCache(tp);
  return result;
}

/**
 * generate_collation_name
 *   Compute the name to display for a collation specified by OID
 *
 * The result includes all necessary quoting and schema-prefixing.
 */
export function generate_collation_name(collid: Oid): Ptr {
  let tp: HeapTupleData = null;
  let colltup: FormData_pg_collation = null;
  let collname: Ptr = null;
  let nspname: Ptr = null;
  let result: Ptr = null;
  tp = SearchSysCache1(COLLOID, ObjectIdGetDatum(collid));
  if (tp === null) {
    throw elog(21, $c, 13742, 'generate_collation_name')("cache lookup failed for collation %u", collid);
  }
  colltup = FormData_pg_collation.of(GETSTRUCT(tp));
  collname = colltup.collname.data;
  if (!CollationIsVisible(collid)) {
    nspname = get_namespace_name_or_temp(colltup.collnamespace);
  } else {
    nspname = null;
  }
  result = quote_qualified_identifier(nspname, collname);
  ReleaseSysCache(tp);
  return result;
}

/**
 * Given a C string, produce a TEXT datum.
 *
 * We assume that the input was palloc'd and may be freed.
 */
export function string_to_text(str: Ptr): Ptr {
  let result: Ptr = null;
  result = cstring_to_text(str);
  pfree(str);
  return result;
}

/** Generate a C string representing a relation options from text[] datum. */
export function get_reloptions(buf: StringInfoData, reloptions: Datum): void {
  const options = [null] as Arr<Arr<Datum>>;
  const noptions = [0];
  let i: number = 0;
  deconstruct_array_builtin(ArrayType.of(pg_detoast_datum(DatumGetPointer(reloptions))), TEXTOID, options, null, noptions);
  for (i = 0; i < noptions[0]; i++) {
    const option: Ptr = text_to_cstring(DatumGetPointer(options[0][i]));
    let name: Ptr = null;
    let separator: Ptr = null;
    let value: Ptr = null;
    // Each array element should have the form name=value.  If the "=" is
    // missing for some reason, treat it like an empty value.
    name = option;
    separator = strchr(option, 61 /* '=' */);
    if (separator) {
      separator.$m.i8[separator.$o] = 0 /* \x0 */;
      value = separator.$add(1);
    } else {
      value = $("");
    }
    if (i > 0) {
      appendStringInfoString(buf, $(", "));
    }
    appendStringInfo(buf, "%s=", quote_identifier(name));
    // In general we need to quote the value; but to avoid unnecessary
    // clutter, do not quote if it is an identifier that would not need
    // quoting.  (We could also allow numbers, but that is a bit trickier
    // than it looks --- for example, are leading zeroes significant?  We
    // don't want to assume very much here about what custom reloptions
    // might mean.)
    if (samePtr(quote_identifier(value), value)) {
      appendStringInfoString(buf, value);
    } else {
      simple_quote_literal(buf, value);
    }
    pfree(option);
  }
}

/** Generate a C string representing a relation's reloptions, or NULL if none. */
export function flatten_reloptions(relid: Oid): Ptr {
  let result: Ptr = null;
  let tuple: HeapTupleData = null;
  let reloptions: Datum = 0;
  const isnull = [false];
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tuple === null) {
    throw elog(21, $c, 13841, 'flatten_reloptions')("cache lookup failed for relation %u", relid);
  }
  reloptions = SysCacheGetAttr(RELOID, tuple, Anum_pg_class_reloptions, isnull);
  if (!isnull[0]) {
    const buf = new StringInfoData();
    initStringInfo(buf);
    get_reloptions(buf, reloptions);
    result = buf.data;
  }
  ReleaseSysCache(tuple);
  return result;
}

/**
 * get_range_partbound_string
 *   A C string representation of one range partition bound
 */
export function get_range_partbound_string(bound_datums: List): Ptr {
  let cell: ListCell = null;
  let sep: Ptr = null;
  const buf = new StringInfoData();
  initStringInfo(buf);
  const context = new deparse_context();
  context.buf = buf;
  appendStringInfoChar(buf, 40 /* '(' */);
  sep = $("");
  for (let cell__state = { l: bound_datums, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const datum: PartitionRangeDatum = cell.ptr_value;
    appendStringInfoString(buf, sep);
    if ((datum.kind | 0) === PARTITION_RANGE_DATUM_MINVALUE) {
      appendStringInfoString(buf, $("MINVALUE"));
    } else if ((datum.kind | 0) === PARTITION_RANGE_DATUM_MAXVALUE) {
      appendStringInfoString(buf, $("MAXVALUE"));
    } else {
      const val: Const = datum.value as any as Const;
      get_const_expr(val, context, -1);
    }
    sep = $(", ");
  }
  appendStringInfoChar(buf, 41 /* ')' */);
  return buf.data;
}
