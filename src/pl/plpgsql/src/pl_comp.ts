// pl_comp.c    - Compiler part of the PL/pgSQL
//       procedural language
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/pl/plpgsql/src/pl_comp.c
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitEntry, TupleDescInitEntryCollation } from '../../../backend/access/common/tupdesc.ts';
import { NameListToString, RangeVarGetRelidExtended, RelnameGetRelid, makeRangeVarFromNameList } from '../../../backend/catalog/namespace.ts';
import { function_parse_error_transpose } from '../../../backend/catalog/pg_proc.ts';
import { bms_add_member } from '../../../backend/nodes/bitmapset.ts';
import { copyObjectImpl } from '../../../backend/nodes/copyfuncs.ts';
import { lappend, list_copy, list_delete_last, list_make1_impl, list_make2_impl, list_make3_impl } from '../../../backend/nodes/list.ts';
import { makeRangeVar, makeTypeName, makeTypeNameFromNameList } from '../../../backend/nodes/makefuncs.ts';
import { makeString } from '../../../backend/nodes/value.ts';
import { parser_errposition } from '../../../backend/parser/parse_node.ts';
import { format_type_be } from '../../../backend/utils/adt/format_type.ts';
import { format_procedure } from '../../../backend/utils/adt/regproc.ts';
import { text_to_cstring } from '../../../backend/utils/adt/varlena.ts';
import { cached_function_compile, cfunc_resolve_polymorphic_argtypes } from '../../../backend/utils/cache/funccache.ts';
import { get_array_type, get_base_element_type, get_rel_type_id, type_is_rowtype } from '../../../backend/utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheAttName, SysCacheGetAttrNotNull } from '../../../backend/utils/cache/syscache.ts';
import { lookup_type_cache } from '../../../backend/utils/cache/typcache.ts';
import { errcode, errcontext_msg, errdetail, errhint, errmsg, error_context_stack, set_error_context_stack } from '../../../backend/utils/error/elog.ts';
import { get_fn_expr_rettype } from '../../../backend/utils/fmgr/fmgr.ts';
import { get_func_arg_info } from '../../../backend/utils/fmgr/funcapi.ts';
import { check_function_bodies } from '../../../backend/utils/misc/guc_tables.ts';
import { CacheMemoryContext, CurrentMemoryContext, MemoryContextSetIdentifier, MemoryContextSetParent, pstrdup } from '../../../backend/utils/mmgr/mcxt.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { RVR_MISSING_OK } from '../../../include/catalog/namespace.ts';
import { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import { FormData_pg_proc } from '../../../include/catalog/pg_proc.ts';
import { Anum_pg_proc_prosrc, PROARGMODE_IN, PROARGMODE_INOUT, PROARGMODE_OUT, PROARGMODE_TABLE, PROARGMODE_VARIADIC, PROKIND_FUNCTION, PROKIND_PROCEDURE, PROVOLATILE_VOLATILE } from '../../../include/catalog/pg_proc_d.ts';
import { FormData_pg_type } from '../../../include/catalog/pg_type.ts';
import { ANYARRAYOID, ANYCOMPATIBLEARRAYOID, ANYCOMPATIBLEMULTIRANGEOID, ANYCOMPATIBLERANGEOID, ANYMULTIRANGEOID, ANYRANGEOID, BOOLOID, EVENT_TRIGGEROID, INT4ARRAYOID, INT4MULTIRANGEOID, INT4OID, INT4RANGEOID, NAMEOID, OIDOID, RECORDOID, TEXTARRAYOID, TEXTOID, TRIGGEROID, TYPSTORAGE_PLAIN, TYPTYPE_BASE, TYPTYPE_COMPOSITE, TYPTYPE_DOMAIN, TYPTYPE_ENUM, TYPTYPE_MULTIRANGE, TYPTYPE_PSEUDO, TYPTYPE_RANGE, VOIDOID } from '../../../include/catalog/pg_type_d.ts';
import { PROCOID, TYPEOID } from '../../../include/catalog/syscache_ids.ts';
import { T_A_Star, T_EventTriggerData, T_List, T_Param, T_TriggerData } from '../../../include/nodes/nodes.ts';
import { list_last_cell, list_length, list_make_ptr_cell, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { PARAM_EXTERN, Param } from '../../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ErrorContextCallback } from '../../../include/utils/elog.ts';
import { ERRCODE_ACTIVE_SQL_TRANSACTION, ERRCODE_ADMIN_SHUTDOWN, ERRCODE_AMBIGUOUS_ALIAS, ERRCODE_AMBIGUOUS_COLUMN, ERRCODE_AMBIGUOUS_FUNCTION, ERRCODE_AMBIGUOUS_PARAMETER, ERRCODE_ARRAY_SUBSCRIPT_ERROR, ERRCODE_ASSERT_FAILURE, ERRCODE_BAD_COPY_FILE_FORMAT, ERRCODE_BRANCH_TRANSACTION_ALREADY_ACTIVE, ERRCODE_CANNOT_COERCE, ERRCODE_CANNOT_CONNECT_NOW, ERRCODE_CANT_CHANGE_RUNTIME_PARAM, ERRCODE_CARDINALITY_VIOLATION, ERRCODE_CASE_NOT_FOUND, ERRCODE_CHARACTER_NOT_IN_REPERTOIRE, ERRCODE_CHECK_VIOLATION, ERRCODE_COLLATION_MISMATCH, ERRCODE_CONFIGURATION_LIMIT_EXCEEDED, ERRCODE_CONFIG_FILE_ERROR, ERRCODE_CONNECTION_DOES_NOT_EXIST, ERRCODE_CONNECTION_EXCEPTION, ERRCODE_CONNECTION_FAILURE, ERRCODE_CRASH_SHUTDOWN, ERRCODE_DATABASE_DROPPED, ERRCODE_DATATYPE_MISMATCH, ERRCODE_DATA_CORRUPTED, ERRCODE_DATA_EXCEPTION, ERRCODE_DATETIME_FIELD_OVERFLOW, ERRCODE_DATUM_VERSION_MISMATCH, ERRCODE_DEPENDENT_OBJECTS_STILL_EXIST, ERRCODE_DEPENDENT_PRIVILEGE_DESCRIPTORS_STILL_EXIST, ERRCODE_DIAGNOSTICS_EXCEPTION, ERRCODE_DISK_FULL, ERRCODE_DIVISION_BY_ZERO, ERRCODE_DUPLICATE_ALIAS, ERRCODE_DUPLICATE_COLUMN, ERRCODE_DUPLICATE_CURSOR, ERRCODE_DUPLICATE_DATABASE, ERRCODE_DUPLICATE_FILE, ERRCODE_DUPLICATE_FUNCTION, ERRCODE_DUPLICATE_JSON_OBJECT_KEY_VALUE, ERRCODE_DUPLICATE_OBJECT, ERRCODE_DUPLICATE_PSTATEMENT, ERRCODE_DUPLICATE_SCHEMA, ERRCODE_DUPLICATE_TABLE, ERRCODE_ERROR_IN_ASSIGNMENT, ERRCODE_ESCAPE_CHARACTER_CONFLICT, ERRCODE_EXCLUSION_VIOLATION, ERRCODE_EXTERNAL_ROUTINE_EXCEPTION, ERRCODE_EXTERNAL_ROUTINE_INVOCATION_EXCEPTION, ERRCODE_E_R_E_CONTAINING_SQL_NOT_PERMITTED, ERRCODE_E_R_E_MODIFYING_SQL_DATA_NOT_PERMITTED, ERRCODE_E_R_E_PROHIBITED_SQL_STATEMENT_ATTEMPTED, ERRCODE_E_R_E_READING_SQL_DATA_NOT_PERMITTED, ERRCODE_E_R_I_E_EVENT_TRIGGER_PROTOCOL_VIOLATED, ERRCODE_E_R_I_E_INVALID_SQLSTATE_RETURNED, ERRCODE_E_R_I_E_NULL_VALUE_NOT_ALLOWED, ERRCODE_E_R_I_E_SRF_PROTOCOL_VIOLATED, ERRCODE_E_R_I_E_TRIGGER_PROTOCOL_VIOLATED, ERRCODE_FDW_COLUMN_NAME_NOT_FOUND, ERRCODE_FDW_DYNAMIC_PARAMETER_VALUE_NEEDED, ERRCODE_FDW_ERROR, ERRCODE_FDW_FUNCTION_SEQUENCE_ERROR, ERRCODE_FDW_INCONSISTENT_DESCRIPTOR_INFORMATION, ERRCODE_FDW_INVALID_ATTRIBUTE_VALUE, ERRCODE_FDW_INVALID_COLUMN_NAME, ERRCODE_FDW_INVALID_COLUMN_NUMBER, ERRCODE_FDW_INVALID_DATA_TYPE, ERRCODE_FDW_INVALID_DATA_TYPE_DESCRIPTORS, ERRCODE_FDW_INVALID_DESCRIPTOR_FIELD_IDENTIFIER, ERRCODE_FDW_INVALID_HANDLE, ERRCODE_FDW_INVALID_OPTION_INDEX, ERRCODE_FDW_INVALID_OPTION_NAME, ERRCODE_FDW_INVALID_STRING_FORMAT, ERRCODE_FDW_INVALID_STRING_LENGTH_OR_BUFFER_LENGTH, ERRCODE_FDW_INVALID_USE_OF_NULL_POINTER, ERRCODE_FDW_NO_SCHEMAS, ERRCODE_FDW_OPTION_NAME_NOT_FOUND, ERRCODE_FDW_OUT_OF_MEMORY, ERRCODE_FDW_REPLY_HANDLE, ERRCODE_FDW_SCHEMA_NOT_FOUND, ERRCODE_FDW_TABLE_NOT_FOUND, ERRCODE_FDW_TOO_MANY_HANDLES, ERRCODE_FDW_UNABLE_TO_CREATE_EXECUTION, ERRCODE_FDW_UNABLE_TO_CREATE_REPLY, ERRCODE_FDW_UNABLE_TO_ESTABLISH_CONNECTION, ERRCODE_FEATURE_NOT_SUPPORTED, ERRCODE_FILE_NAME_TOO_LONG, ERRCODE_FLOATING_POINT_EXCEPTION, ERRCODE_FOREIGN_KEY_VIOLATION, ERRCODE_GENERATED_ALWAYS, ERRCODE_GROUPING_ERROR, ERRCODE_HELD_CURSOR_REQUIRES_SAME_ISOLATION_LEVEL, ERRCODE_IDLE_IN_TRANSACTION_SESSION_TIMEOUT, ERRCODE_IDLE_SESSION_TIMEOUT, ERRCODE_INAPPROPRIATE_ACCESS_MODE_FOR_BRANCH_TRANSACTION, ERRCODE_INAPPROPRIATE_ISOLATION_LEVEL_FOR_BRANCH_TRANSACTION, ERRCODE_INDETERMINATE_COLLATION, ERRCODE_INDETERMINATE_DATATYPE, ERRCODE_INDEX_CORRUPTED, ERRCODE_INDICATOR_OVERFLOW, ERRCODE_INSUFFICIENT_PRIVILEGE, ERRCODE_INSUFFICIENT_RESOURCES, ERRCODE_INTEGRITY_CONSTRAINT_VIOLATION, ERRCODE_INTERNAL_ERROR, ERRCODE_INTERVAL_FIELD_OVERFLOW, ERRCODE_INVALID_ARGUMENT_FOR_LOG, ERRCODE_INVALID_ARGUMENT_FOR_NTH_VALUE, ERRCODE_INVALID_ARGUMENT_FOR_NTILE, ERRCODE_INVALID_ARGUMENT_FOR_POWER_FUNCTION, ERRCODE_INVALID_ARGUMENT_FOR_SQL_JSON_DATETIME_FUNCTION, ERRCODE_INVALID_ARGUMENT_FOR_WIDTH_BUCKET_FUNCTION, ERRCODE_INVALID_ARGUMENT_FOR_XQUERY, ERRCODE_INVALID_AUTHORIZATION_SPECIFICATION, ERRCODE_INVALID_BINARY_REPRESENTATION, ERRCODE_INVALID_CATALOG_NAME, ERRCODE_INVALID_CHARACTER_VALUE_FOR_CAST, ERRCODE_INVALID_COLUMN_DEFINITION, ERRCODE_INVALID_COLUMN_REFERENCE, ERRCODE_INVALID_CURSOR_DEFINITION, ERRCODE_INVALID_CURSOR_NAME, ERRCODE_INVALID_CURSOR_STATE, ERRCODE_INVALID_DATABASE_DEFINITION, ERRCODE_INVALID_DATETIME_FORMAT, ERRCODE_INVALID_ESCAPE_CHARACTER, ERRCODE_INVALID_ESCAPE_OCTET, ERRCODE_INVALID_ESCAPE_SEQUENCE, ERRCODE_INVALID_FOREIGN_KEY, ERRCODE_INVALID_FUNCTION_DEFINITION, ERRCODE_INVALID_GRANTOR, ERRCODE_INVALID_GRANT_OPERATION, ERRCODE_INVALID_INDICATOR_PARAMETER_VALUE, ERRCODE_INVALID_JSON_TEXT, ERRCODE_INVALID_NAME, ERRCODE_INVALID_OBJECT_DEFINITION, ERRCODE_INVALID_PARAMETER_VALUE, ERRCODE_INVALID_PASSWORD, ERRCODE_INVALID_PRECEDING_OR_FOLLOWING_SIZE, ERRCODE_INVALID_PSTATEMENT_DEFINITION, ERRCODE_INVALID_RECURSION, ERRCODE_INVALID_REGULAR_EXPRESSION, ERRCODE_INVALID_ROLE_SPECIFICATION, ERRCODE_INVALID_ROW_COUNT_IN_LIMIT_CLAUSE, ERRCODE_INVALID_ROW_COUNT_IN_RESULT_OFFSET_CLAUSE, ERRCODE_INVALID_SCHEMA_DEFINITION, ERRCODE_INVALID_SCHEMA_NAME, ERRCODE_INVALID_SQL_JSON_SUBSCRIPT, ERRCODE_INVALID_SQL_STATEMENT_NAME, ERRCODE_INVALID_TABLESAMPLE_ARGUMENT, ERRCODE_INVALID_TABLESAMPLE_REPEAT, ERRCODE_INVALID_TABLE_DEFINITION, ERRCODE_INVALID_TEXT_REPRESENTATION, ERRCODE_INVALID_TIME_ZONE_DISPLACEMENT_VALUE, ERRCODE_INVALID_TRANSACTION_INITIATION, ERRCODE_INVALID_TRANSACTION_STATE, ERRCODE_INVALID_TRANSACTION_TERMINATION, ERRCODE_INVALID_USE_OF_ESCAPE_CHARACTER, ERRCODE_INVALID_XML_COMMENT, ERRCODE_INVALID_XML_CONTENT, ERRCODE_INVALID_XML_DOCUMENT, ERRCODE_INVALID_XML_PROCESSING_INSTRUCTION, ERRCODE_IN_FAILED_SQL_TRANSACTION, ERRCODE_IO_ERROR, ERRCODE_LOCATOR_EXCEPTION, ERRCODE_LOCK_FILE_EXISTS, ERRCODE_LOCK_NOT_AVAILABLE, ERRCODE_L_E_INVALID_SPECIFICATION, ERRCODE_MORE_THAN_ONE_SQL_JSON_ITEM, ERRCODE_MOST_SPECIFIC_TYPE_MISMATCH, ERRCODE_NAME_TOO_LONG, ERRCODE_NONSTANDARD_USE_OF_ESCAPE_CHARACTER, ERRCODE_NON_NUMERIC_SQL_JSON_ITEM, ERRCODE_NON_UNIQUE_KEYS_IN_A_JSON_OBJECT, ERRCODE_NOT_AN_XML_DOCUMENT, ERRCODE_NOT_NULL_VIOLATION, ERRCODE_NO_ACTIVE_SQL_TRANSACTION, ERRCODE_NO_ACTIVE_SQL_TRANSACTION_FOR_BRANCH_TRANSACTION, ERRCODE_NO_DATA_FOUND, ERRCODE_NO_SQL_JSON_ITEM, ERRCODE_NULL_VALUE_NOT_ALLOWED, ERRCODE_NULL_VALUE_NO_INDICATOR_PARAMETER, ERRCODE_NUMERIC_VALUE_OUT_OF_RANGE, ERRCODE_OBJECT_IN_USE, ERRCODE_OBJECT_NOT_IN_PREREQUISITE_STATE, ERRCODE_OPERATOR_INTERVENTION, ERRCODE_OUT_OF_MEMORY, ERRCODE_PLPGSQL_ERROR, ERRCODE_PROGRAM_LIMIT_EXCEEDED, ERRCODE_PROTOCOL_VIOLATION, ERRCODE_QUERY_CANCELED, ERRCODE_RAISE_EXCEPTION, ERRCODE_READ_ONLY_SQL_TRANSACTION, ERRCODE_RESERVED_NAME, ERRCODE_RESTRICT_VIOLATION, ERRCODE_SAVEPOINT_EXCEPTION, ERRCODE_SCHEMA_AND_DATA_STATEMENT_MIXING_NOT_SUPPORTED, ERRCODE_SEQUENCE_GENERATOR_LIMIT_EXCEEDED, ERRCODE_SINGLETON_SQL_JSON_ITEM_REQUIRED, ERRCODE_SQLCLIENT_UNABLE_TO_ESTABLISH_SQLCONNECTION, ERRCODE_SQLSERVER_REJECTED_ESTABLISHMENT_OF_SQLCONNECTION, ERRCODE_SQL_JSON_ARRAY_NOT_FOUND, ERRCODE_SQL_JSON_ITEM_CANNOT_BE_CAST_TO_TARGET_TYPE, ERRCODE_SQL_JSON_MEMBER_NOT_FOUND, ERRCODE_SQL_JSON_NUMBER_NOT_FOUND, ERRCODE_SQL_JSON_OBJECT_NOT_FOUND, ERRCODE_SQL_JSON_SCALAR_REQUIRED, ERRCODE_SQL_ROUTINE_EXCEPTION, ERRCODE_SQL_STATEMENT_NOT_YET_COMPLETE, ERRCODE_STACKED_DIAGNOSTICS_ACCESSED_WITHOUT_ACTIVE_HANDLER, ERRCODE_STATEMENT_TOO_COMPLEX, ERRCODE_STRING_DATA_LENGTH_MISMATCH, ERRCODE_STRING_DATA_RIGHT_TRUNCATION, ERRCODE_SUBSTRING_ERROR, ERRCODE_SYNTAX_ERROR, ERRCODE_SYNTAX_ERROR_OR_ACCESS_RULE_VIOLATION, ERRCODE_SYSTEM_ERROR, ERRCODE_S_E_INVALID_SPECIFICATION, ERRCODE_S_R_E_FUNCTION_EXECUTED_NO_RETURN_STATEMENT, ERRCODE_S_R_E_MODIFYING_SQL_DATA_NOT_PERMITTED, ERRCODE_S_R_E_PROHIBITED_SQL_STATEMENT_ATTEMPTED, ERRCODE_S_R_E_READING_SQL_DATA_NOT_PERMITTED, ERRCODE_TOO_MANY_ARGUMENTS, ERRCODE_TOO_MANY_COLUMNS, ERRCODE_TOO_MANY_CONNECTIONS, ERRCODE_TOO_MANY_JSON_ARRAY_ELEMENTS, ERRCODE_TOO_MANY_JSON_OBJECT_MEMBERS, ERRCODE_TOO_MANY_ROWS, ERRCODE_TRANSACTION_RESOLUTION_UNKNOWN, ERRCODE_TRANSACTION_ROLLBACK, ERRCODE_TRANSACTION_TIMEOUT, ERRCODE_TRIGGERED_ACTION_EXCEPTION, ERRCODE_TRIGGERED_DATA_CHANGE_VIOLATION, ERRCODE_TRIM_ERROR, ERRCODE_T_R_DEADLOCK_DETECTED, ERRCODE_T_R_INTEGRITY_CONSTRAINT_VIOLATION, ERRCODE_T_R_SERIALIZATION_FAILURE, ERRCODE_T_R_STATEMENT_COMPLETION_UNKNOWN, ERRCODE_UNDEFINED_COLUMN, ERRCODE_UNDEFINED_FILE, ERRCODE_UNDEFINED_FUNCTION, ERRCODE_UNDEFINED_OBJECT, ERRCODE_UNDEFINED_PARAMETER, ERRCODE_UNDEFINED_TABLE, ERRCODE_UNIQUE_VIOLATION, ERRCODE_UNSAFE_NEW_ENUM_VALUE_USAGE, ERRCODE_UNTERMINATED_C_STRING, ERRCODE_UNTRANSLATABLE_CHARACTER, ERRCODE_WINDOWING_ERROR, ERRCODE_WITH_CHECK_OPTION_VIOLATION, ERRCODE_WRONG_OBJECT_TYPE, ERRCODE_ZERO_LENGTH_CHARACTER_STRING } from '../../../include/utils/errcodes.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { INVALID_TUPLEDESC_IDENTIFIER, TYPECACHE_DOMAIN_BASE_INFO, TYPECACHE_TUPDESC } from '../../../include/utils/typcache.ts';
import { plpgsql_exec_get_datum_type_info } from './pl_exec.ts';
import { plpgsql_delete_callback, plpgsql_dumptree, plpgsql_mark_local_assignment_targets, plpgsql_ns_additem, plpgsql_ns_init, plpgsql_ns_lookup, plpgsql_ns_push, plpgsql_ns_top } from './pl_funcs.ts';
import { plpgsql_yyparse } from './pl_gram.ts';
import { plpgsql_extra_errors, plpgsql_extra_warnings, plpgsql_print_strict_params, plpgsql_variable_conflict } from './pl_handler.ts';
import { plpgsql_IdentifierLookup, plpgsql_latest_lineno, plpgsql_scanner_finish, plpgsql_scanner_init } from './pl_scanner.ts';
import { IDENTIFIER_LOOKUP_DECLARE, IDENTIFIER_LOOKUP_NORMAL, PLPGSQL_DML_TRIGGER, PLPGSQL_DTYPE_PROMISE, PLPGSQL_DTYPE_REC, PLPGSQL_DTYPE_RECFIELD, PLPGSQL_DTYPE_ROW, PLPGSQL_DTYPE_VAR, PLPGSQL_EVENT_TRIGGER, PLPGSQL_LABEL_BLOCK, PLPGSQL_NOT_TRIGGER, PLPGSQL_NSTYPE_REC, PLPGSQL_NSTYPE_VAR, PLPGSQL_OTHERS, PLPGSQL_PROMISE_TG_ARGV, PLPGSQL_PROMISE_TG_EVENT, PLPGSQL_PROMISE_TG_LEVEL, PLPGSQL_PROMISE_TG_NAME, PLPGSQL_PROMISE_TG_NARGS, PLPGSQL_PROMISE_TG_OP, PLPGSQL_PROMISE_TG_RELID, PLPGSQL_PROMISE_TG_TABLE_NAME, PLPGSQL_PROMISE_TG_TABLE_SCHEMA, PLPGSQL_PROMISE_TG_TAG, PLPGSQL_PROMISE_TG_WHEN, PLPGSQL_RESOLVE_COLUMN, PLPGSQL_RESOLVE_VARIABLE, PLPGSQL_STMT_BLOCK, PLPGSQL_STMT_RETURN, PLPGSQL_TTYPE_PSEUDO, PLPGSQL_TTYPE_REC, PLPGSQL_TTYPE_SCALAR, PLpgSQL_condition, PLpgSQL_function, PLpgSQL_rec, PLpgSQL_recfield, PLpgSQL_row, PLpgSQL_stmt_block, PLpgSQL_stmt_return, PLpgSQL_type, PLpgSQL_var } from './plpgsql.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, elemAt, makeNode, newArray, newBytes, numbers, reallocArr, sizeof, structArray, toInt16, toInt8 } from '../../../runtime/c.ts';
import { DatumGetPointer, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { strcmp, strlen, strspn } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { ColumnRef, ParamRef, TypeName } from '../../../include/nodes/parsenodes.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { RangeVar } from '../../../include/nodes/primnodes.ts';
import type { String } from '../../../include/nodes/value.ts';
import type { ParseState } from '../../../include/parser/parse_node.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { CachedFunction, CachedFunctionHashKey } from '../../../include/utils/funccache.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';
import type { PLcword, PLpgSQL_datum, PLpgSQL_execstate, PLpgSQL_expr, PLpgSQL_nsitem, PLpgSQL_nsitem_type, PLpgSQL_variable, PLwdatum, PLword } from './plpgsql.ts';

/** Lookup table for EXCEPTION condition names */
export class ExceptionLabelMap extends Struct {
  label: Ptr = null;
  sqlerrstate: number = 0;
  $copy(s: any): void { this.label = s.label; this.sqlerrstate = s.sqlerrstate; }
  $clear(): void { this.label = null; this.sqlerrstate = 0; }
  static at(p: ExceptionLabelMap, i: number): ExceptionLabelMap { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["label", 0, "ptr", 0], ["sqlerrstate", 8, "i32", 0]];
}

export class compile_error_callback_arg extends Struct {
  proc_source: Ptr = null;
  yyscanner: any = null;
  $copy(s: any): void { this.proc_source = s.proc_source; this.yyscanner = s.yyscanner; }
  $clear(): void { this.proc_source = null; this.yyscanner = null; }
  static at(p: compile_error_callback_arg, i: number): compile_error_callback_arg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["proc_source", 0, "ptr", 0], ["yyscanner", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'pl_comp.c';

// Our own local and global variables
export let datums_alloc: number = 0;
export function set_datums_alloc(v: number): number { return (datums_alloc = v); }

export let plpgsql_nDatums: number = 0;
export function set_plpgsql_nDatums(v: number): number { return (plpgsql_nDatums = v); }

export let plpgsql_Datums: Arr<PLpgSQL_datum> = null;
export function set_plpgsql_Datums(v: Arr<PLpgSQL_datum>): Arr<PLpgSQL_datum> { return (plpgsql_Datums = v); }

export let datums_last: number = 0;
export function set_datums_last(v: number): number { return (datums_last = v); }

export let plpgsql_error_funcname: Ptr = null;
export function set_plpgsql_error_funcname(v: Ptr): Ptr { return (plpgsql_error_funcname = v); }

export let plpgsql_DumpExecTree: boolean = false;
export function set_plpgsql_DumpExecTree(v: boolean): boolean { return (plpgsql_DumpExecTree = v); }

export let plpgsql_check_syntax: boolean = false;
export function set_plpgsql_check_syntax(v: boolean): boolean { return (plpgsql_check_syntax = v); }

export let plpgsql_curr_compile: PLpgSQL_function = null;
export function set_plpgsql_curr_compile(v: PLpgSQL_function): PLpgSQL_function { return (plpgsql_curr_compile = v); }

// A context appropriate for short-term allocs during compilation
export let plpgsql_compile_tmp_cxt: MemoryContextData = null;
export function set_plpgsql_compile_tmp_cxt(v: MemoryContextData): MemoryContextData { return (plpgsql_compile_tmp_cxt = v); }

// Lookup table for EXCEPTION condition names
export const exception_label_map: ExceptionLabelMap[] = structArray(ExceptionLabelMap, 253, [{ label: $("sql_statement_not_yet_complete"), sqlerrstate: ERRCODE_SQL_STATEMENT_NOT_YET_COMPLETE }, { label: $("connection_exception"), sqlerrstate: ERRCODE_CONNECTION_EXCEPTION }, { label: $("connection_does_not_exist"), sqlerrstate: ERRCODE_CONNECTION_DOES_NOT_EXIST }, { label: $("connection_failure"), sqlerrstate: ERRCODE_CONNECTION_FAILURE }, { label: $("sqlclient_unable_to_establish_sqlconnection"), sqlerrstate: ERRCODE_SQLCLIENT_UNABLE_TO_ESTABLISH_SQLCONNECTION }, { label: $("sqlserver_rejected_establishment_of_sqlconnection"), sqlerrstate: ERRCODE_SQLSERVER_REJECTED_ESTABLISHMENT_OF_SQLCONNECTION }, { label: $("transaction_resolution_unknown"), sqlerrstate: ERRCODE_TRANSACTION_RESOLUTION_UNKNOWN }, { label: $("protocol_violation"), sqlerrstate: ERRCODE_PROTOCOL_VIOLATION }, { label: $("triggered_action_exception"), sqlerrstate: ERRCODE_TRIGGERED_ACTION_EXCEPTION }, { label: $("feature_not_supported"), sqlerrstate: ERRCODE_FEATURE_NOT_SUPPORTED }, { label: $("invalid_transaction_initiation"), sqlerrstate: ERRCODE_INVALID_TRANSACTION_INITIATION }, { label: $("locator_exception"), sqlerrstate: ERRCODE_LOCATOR_EXCEPTION }, { label: $("invalid_locator_specification"), sqlerrstate: ERRCODE_L_E_INVALID_SPECIFICATION }, { label: $("invalid_grantor"), sqlerrstate: ERRCODE_INVALID_GRANTOR }, { label: $("invalid_grant_operation"), sqlerrstate: ERRCODE_INVALID_GRANT_OPERATION }, { label: $("invalid_role_specification"), sqlerrstate: ERRCODE_INVALID_ROLE_SPECIFICATION }, { label: $("diagnostics_exception"), sqlerrstate: ERRCODE_DIAGNOSTICS_EXCEPTION }, { label: $("stacked_diagnostics_accessed_without_active_handler"), sqlerrstate: ERRCODE_STACKED_DIAGNOSTICS_ACCESSED_WITHOUT_ACTIVE_HANDLER }, { label: $("invalid_argument_for_xquery"), sqlerrstate: ERRCODE_INVALID_ARGUMENT_FOR_XQUERY }, { label: $("case_not_found"), sqlerrstate: ERRCODE_CASE_NOT_FOUND }, { label: $("cardinality_violation"), sqlerrstate: ERRCODE_CARDINALITY_VIOLATION }, { label: $("data_exception"), sqlerrstate: ERRCODE_DATA_EXCEPTION }, { label: $("array_subscript_error"), sqlerrstate: ERRCODE_ARRAY_SUBSCRIPT_ERROR }, { label: $("character_not_in_repertoire"), sqlerrstate: ERRCODE_CHARACTER_NOT_IN_REPERTOIRE }, { label: $("datetime_field_overflow"), sqlerrstate: ERRCODE_DATETIME_FIELD_OVERFLOW }, { label: $("division_by_zero"), sqlerrstate: ERRCODE_DIVISION_BY_ZERO }, { label: $("error_in_assignment"), sqlerrstate: ERRCODE_ERROR_IN_ASSIGNMENT }, { label: $("escape_character_conflict"), sqlerrstate: ERRCODE_ESCAPE_CHARACTER_CONFLICT }, { label: $("indicator_overflow"), sqlerrstate: ERRCODE_INDICATOR_OVERFLOW }, { label: $("interval_field_overflow"), sqlerrstate: ERRCODE_INTERVAL_FIELD_OVERFLOW }, { label: $("invalid_argument_for_logarithm"), sqlerrstate: ERRCODE_INVALID_ARGUMENT_FOR_LOG }, { label: $("invalid_argument_for_ntile_function"), sqlerrstate: ERRCODE_INVALID_ARGUMENT_FOR_NTILE }, { label: $("invalid_argument_for_nth_value_function"), sqlerrstate: ERRCODE_INVALID_ARGUMENT_FOR_NTH_VALUE }, { label: $("invalid_argument_for_power_function"), sqlerrstate: ERRCODE_INVALID_ARGUMENT_FOR_POWER_FUNCTION }, { label: $("invalid_argument_for_width_bucket_function"), sqlerrstate: ERRCODE_INVALID_ARGUMENT_FOR_WIDTH_BUCKET_FUNCTION }, { label: $("invalid_character_value_for_cast"), sqlerrstate: ERRCODE_INVALID_CHARACTER_VALUE_FOR_CAST }, { label: $("invalid_datetime_format"), sqlerrstate: ERRCODE_INVALID_DATETIME_FORMAT }, { label: $("invalid_escape_character"), sqlerrstate: ERRCODE_INVALID_ESCAPE_CHARACTER }, { label: $("invalid_escape_octet"), sqlerrstate: ERRCODE_INVALID_ESCAPE_OCTET }, { label: $("invalid_escape_sequence"), sqlerrstate: ERRCODE_INVALID_ESCAPE_SEQUENCE }, { label: $("nonstandard_use_of_escape_character"), sqlerrstate: ERRCODE_NONSTANDARD_USE_OF_ESCAPE_CHARACTER }, { label: $("invalid_indicator_parameter_value"), sqlerrstate: ERRCODE_INVALID_INDICATOR_PARAMETER_VALUE }, { label: $("invalid_parameter_value"), sqlerrstate: ERRCODE_INVALID_PARAMETER_VALUE }, { label: $("invalid_preceding_or_following_size"), sqlerrstate: ERRCODE_INVALID_PRECEDING_OR_FOLLOWING_SIZE }, { label: $("invalid_regular_expression"), sqlerrstate: ERRCODE_INVALID_REGULAR_EXPRESSION }, { label: $("invalid_row_count_in_limit_clause"), sqlerrstate: ERRCODE_INVALID_ROW_COUNT_IN_LIMIT_CLAUSE }, { label: $("invalid_row_count_in_result_offset_clause"), sqlerrstate: ERRCODE_INVALID_ROW_COUNT_IN_RESULT_OFFSET_CLAUSE }, { label: $("invalid_tablesample_argument"), sqlerrstate: ERRCODE_INVALID_TABLESAMPLE_ARGUMENT }, { label: $("invalid_tablesample_repeat"), sqlerrstate: ERRCODE_INVALID_TABLESAMPLE_REPEAT }, { label: $("invalid_time_zone_displacement_value"), sqlerrstate: ERRCODE_INVALID_TIME_ZONE_DISPLACEMENT_VALUE }, { label: $("invalid_use_of_escape_character"), sqlerrstate: ERRCODE_INVALID_USE_OF_ESCAPE_CHARACTER }, { label: $("most_specific_type_mismatch"), sqlerrstate: ERRCODE_MOST_SPECIFIC_TYPE_MISMATCH }, { label: $("null_value_not_allowed"), sqlerrstate: ERRCODE_NULL_VALUE_NOT_ALLOWED }, { label: $("null_value_no_indicator_parameter"), sqlerrstate: ERRCODE_NULL_VALUE_NO_INDICATOR_PARAMETER }, { label: $("numeric_value_out_of_range"), sqlerrstate: ERRCODE_NUMERIC_VALUE_OUT_OF_RANGE }, { label: $("sequence_generator_limit_exceeded"), sqlerrstate: ERRCODE_SEQUENCE_GENERATOR_LIMIT_EXCEEDED }, { label: $("string_data_length_mismatch"), sqlerrstate: ERRCODE_STRING_DATA_LENGTH_MISMATCH }, { label: $("string_data_right_truncation"), sqlerrstate: ERRCODE_STRING_DATA_RIGHT_TRUNCATION }, { label: $("substring_error"), sqlerrstate: ERRCODE_SUBSTRING_ERROR }, { label: $("trim_error"), sqlerrstate: ERRCODE_TRIM_ERROR }, { label: $("unterminated_c_string"), sqlerrstate: ERRCODE_UNTERMINATED_C_STRING }, { label: $("zero_length_character_string"), sqlerrstate: ERRCODE_ZERO_LENGTH_CHARACTER_STRING }, { label: $("floating_point_exception"), sqlerrstate: ERRCODE_FLOATING_POINT_EXCEPTION }, { label: $("invalid_text_representation"), sqlerrstate: ERRCODE_INVALID_TEXT_REPRESENTATION }, { label: $("invalid_binary_representation"), sqlerrstate: ERRCODE_INVALID_BINARY_REPRESENTATION }, { label: $("bad_copy_file_format"), sqlerrstate: ERRCODE_BAD_COPY_FILE_FORMAT }, { label: $("untranslatable_character"), sqlerrstate: ERRCODE_UNTRANSLATABLE_CHARACTER }, { label: $("datum_version_mismatch"), sqlerrstate: ERRCODE_DATUM_VERSION_MISMATCH }, { label: $("not_an_xml_document"), sqlerrstate: ERRCODE_NOT_AN_XML_DOCUMENT }, { label: $("invalid_xml_document"), sqlerrstate: ERRCODE_INVALID_XML_DOCUMENT }, { label: $("invalid_xml_content"), sqlerrstate: ERRCODE_INVALID_XML_CONTENT }, { label: $("invalid_xml_comment"), sqlerrstate: ERRCODE_INVALID_XML_COMMENT }, { label: $("invalid_xml_processing_instruction"), sqlerrstate: ERRCODE_INVALID_XML_PROCESSING_INSTRUCTION }, { label: $("duplicate_json_object_key_value"), sqlerrstate: ERRCODE_DUPLICATE_JSON_OBJECT_KEY_VALUE }, { label: $("invalid_argument_for_sql_json_datetime_function"), sqlerrstate: ERRCODE_INVALID_ARGUMENT_FOR_SQL_JSON_DATETIME_FUNCTION }, { label: $("invalid_json_text"), sqlerrstate: ERRCODE_INVALID_JSON_TEXT }, { label: $("invalid_sql_json_subscript"), sqlerrstate: ERRCODE_INVALID_SQL_JSON_SUBSCRIPT }, { label: $("more_than_one_sql_json_item"), sqlerrstate: ERRCODE_MORE_THAN_ONE_SQL_JSON_ITEM }, { label: $("no_sql_json_item"), sqlerrstate: ERRCODE_NO_SQL_JSON_ITEM }, { label: $("non_numeric_sql_json_item"), sqlerrstate: ERRCODE_NON_NUMERIC_SQL_JSON_ITEM }, { label: $("non_unique_keys_in_a_json_object"), sqlerrstate: ERRCODE_NON_UNIQUE_KEYS_IN_A_JSON_OBJECT }, { label: $("singleton_sql_json_item_required"), sqlerrstate: ERRCODE_SINGLETON_SQL_JSON_ITEM_REQUIRED }, { label: $("sql_json_array_not_found"), sqlerrstate: ERRCODE_SQL_JSON_ARRAY_NOT_FOUND }, { label: $("sql_json_member_not_found"), sqlerrstate: ERRCODE_SQL_JSON_MEMBER_NOT_FOUND }, { label: $("sql_json_number_not_found"), sqlerrstate: ERRCODE_SQL_JSON_NUMBER_NOT_FOUND }, { label: $("sql_json_object_not_found"), sqlerrstate: ERRCODE_SQL_JSON_OBJECT_NOT_FOUND }, { label: $("too_many_json_array_elements"), sqlerrstate: ERRCODE_TOO_MANY_JSON_ARRAY_ELEMENTS }, { label: $("too_many_json_object_members"), sqlerrstate: ERRCODE_TOO_MANY_JSON_OBJECT_MEMBERS }, { label: $("sql_json_scalar_required"), sqlerrstate: ERRCODE_SQL_JSON_SCALAR_REQUIRED }, { label: $("sql_json_item_cannot_be_cast_to_target_type"), sqlerrstate: ERRCODE_SQL_JSON_ITEM_CANNOT_BE_CAST_TO_TARGET_TYPE }, { label: $("integrity_constraint_violation"), sqlerrstate: ERRCODE_INTEGRITY_CONSTRAINT_VIOLATION }, { label: $("restrict_violation"), sqlerrstate: ERRCODE_RESTRICT_VIOLATION }, { label: $("not_null_violation"), sqlerrstate: ERRCODE_NOT_NULL_VIOLATION }, { label: $("foreign_key_violation"), sqlerrstate: ERRCODE_FOREIGN_KEY_VIOLATION }, { label: $("unique_violation"), sqlerrstate: ERRCODE_UNIQUE_VIOLATION }, { label: $("check_violation"), sqlerrstate: ERRCODE_CHECK_VIOLATION }, { label: $("exclusion_violation"), sqlerrstate: ERRCODE_EXCLUSION_VIOLATION }, { label: $("invalid_cursor_state"), sqlerrstate: ERRCODE_INVALID_CURSOR_STATE }, { label: $("invalid_transaction_state"), sqlerrstate: ERRCODE_INVALID_TRANSACTION_STATE }, { label: $("active_sql_transaction"), sqlerrstate: ERRCODE_ACTIVE_SQL_TRANSACTION }, { label: $("branch_transaction_already_active"), sqlerrstate: ERRCODE_BRANCH_TRANSACTION_ALREADY_ACTIVE }, { label: $("held_cursor_requires_same_isolation_level"), sqlerrstate: ERRCODE_HELD_CURSOR_REQUIRES_SAME_ISOLATION_LEVEL }, { label: $("inappropriate_access_mode_for_branch_transaction"), sqlerrstate: ERRCODE_INAPPROPRIATE_ACCESS_MODE_FOR_BRANCH_TRANSACTION }, { label: $("inappropriate_isolation_level_for_branch_transaction"), sqlerrstate: ERRCODE_INAPPROPRIATE_ISOLATION_LEVEL_FOR_BRANCH_TRANSACTION }, { label: $("no_active_sql_transaction_for_branch_transaction"), sqlerrstate: ERRCODE_NO_ACTIVE_SQL_TRANSACTION_FOR_BRANCH_TRANSACTION }, { label: $("read_only_sql_transaction"), sqlerrstate: ERRCODE_READ_ONLY_SQL_TRANSACTION }, { label: $("schema_and_data_statement_mixing_not_supported"), sqlerrstate: ERRCODE_SCHEMA_AND_DATA_STATEMENT_MIXING_NOT_SUPPORTED }, { label: $("no_active_sql_transaction"), sqlerrstate: ERRCODE_NO_ACTIVE_SQL_TRANSACTION }, { label: $("in_failed_sql_transaction"), sqlerrstate: ERRCODE_IN_FAILED_SQL_TRANSACTION }, { label: $("idle_in_transaction_session_timeout"), sqlerrstate: ERRCODE_IDLE_IN_TRANSACTION_SESSION_TIMEOUT }, { label: $("transaction_timeout"), sqlerrstate: ERRCODE_TRANSACTION_TIMEOUT }, { label: $("invalid_sql_statement_name"), sqlerrstate: ERRCODE_INVALID_SQL_STATEMENT_NAME }, { label: $("triggered_data_change_violation"), sqlerrstate: ERRCODE_TRIGGERED_DATA_CHANGE_VIOLATION }, { label: $("invalid_authorization_specification"), sqlerrstate: ERRCODE_INVALID_AUTHORIZATION_SPECIFICATION }, { label: $("invalid_password"), sqlerrstate: ERRCODE_INVALID_PASSWORD }, { label: $("dependent_privilege_descriptors_still_exist"), sqlerrstate: ERRCODE_DEPENDENT_PRIVILEGE_DESCRIPTORS_STILL_EXIST }, { label: $("dependent_objects_still_exist"), sqlerrstate: ERRCODE_DEPENDENT_OBJECTS_STILL_EXIST }, { label: $("invalid_transaction_termination"), sqlerrstate: ERRCODE_INVALID_TRANSACTION_TERMINATION }, { label: $("sql_routine_exception"), sqlerrstate: ERRCODE_SQL_ROUTINE_EXCEPTION }, { label: $("function_executed_no_return_statement"), sqlerrstate: ERRCODE_S_R_E_FUNCTION_EXECUTED_NO_RETURN_STATEMENT }, { label: $("modifying_sql_data_not_permitted"), sqlerrstate: ERRCODE_S_R_E_MODIFYING_SQL_DATA_NOT_PERMITTED }, { label: $("prohibited_sql_statement_attempted"), sqlerrstate: ERRCODE_S_R_E_PROHIBITED_SQL_STATEMENT_ATTEMPTED }, { label: $("reading_sql_data_not_permitted"), sqlerrstate: ERRCODE_S_R_E_READING_SQL_DATA_NOT_PERMITTED }, { label: $("invalid_cursor_name"), sqlerrstate: ERRCODE_INVALID_CURSOR_NAME }, { label: $("external_routine_exception"), sqlerrstate: ERRCODE_EXTERNAL_ROUTINE_EXCEPTION }, { label: $("containing_sql_not_permitted"), sqlerrstate: ERRCODE_E_R_E_CONTAINING_SQL_NOT_PERMITTED }, { label: $("modifying_sql_data_not_permitted"), sqlerrstate: ERRCODE_E_R_E_MODIFYING_SQL_DATA_NOT_PERMITTED }, { label: $("prohibited_sql_statement_attempted"), sqlerrstate: ERRCODE_E_R_E_PROHIBITED_SQL_STATEMENT_ATTEMPTED }, { label: $("reading_sql_data_not_permitted"), sqlerrstate: ERRCODE_E_R_E_READING_SQL_DATA_NOT_PERMITTED }, { label: $("external_routine_invocation_exception"), sqlerrstate: ERRCODE_EXTERNAL_ROUTINE_INVOCATION_EXCEPTION }, { label: $("invalid_sqlstate_returned"), sqlerrstate: ERRCODE_E_R_I_E_INVALID_SQLSTATE_RETURNED }, { label: $("null_value_not_allowed"), sqlerrstate: ERRCODE_E_R_I_E_NULL_VALUE_NOT_ALLOWED }, { label: $("trigger_protocol_violated"), sqlerrstate: ERRCODE_E_R_I_E_TRIGGER_PROTOCOL_VIOLATED }, { label: $("srf_protocol_violated"), sqlerrstate: ERRCODE_E_R_I_E_SRF_PROTOCOL_VIOLATED }, { label: $("event_trigger_protocol_violated"), sqlerrstate: ERRCODE_E_R_I_E_EVENT_TRIGGER_PROTOCOL_VIOLATED }, { label: $("savepoint_exception"), sqlerrstate: ERRCODE_SAVEPOINT_EXCEPTION }, { label: $("invalid_savepoint_specification"), sqlerrstate: ERRCODE_S_E_INVALID_SPECIFICATION }, { label: $("invalid_catalog_name"), sqlerrstate: ERRCODE_INVALID_CATALOG_NAME }, { label: $("invalid_schema_name"), sqlerrstate: ERRCODE_INVALID_SCHEMA_NAME }, { label: $("transaction_rollback"), sqlerrstate: ERRCODE_TRANSACTION_ROLLBACK }, { label: $("transaction_integrity_constraint_violation"), sqlerrstate: ERRCODE_T_R_INTEGRITY_CONSTRAINT_VIOLATION }, { label: $("serialization_failure"), sqlerrstate: ERRCODE_T_R_SERIALIZATION_FAILURE }, { label: $("statement_completion_unknown"), sqlerrstate: ERRCODE_T_R_STATEMENT_COMPLETION_UNKNOWN }, { label: $("deadlock_detected"), sqlerrstate: ERRCODE_T_R_DEADLOCK_DETECTED }, { label: $("syntax_error_or_access_rule_violation"), sqlerrstate: ERRCODE_SYNTAX_ERROR_OR_ACCESS_RULE_VIOLATION }, { label: $("syntax_error"), sqlerrstate: ERRCODE_SYNTAX_ERROR }, { label: $("insufficient_privilege"), sqlerrstate: ERRCODE_INSUFFICIENT_PRIVILEGE }, { label: $("cannot_coerce"), sqlerrstate: ERRCODE_CANNOT_COERCE }, { label: $("grouping_error"), sqlerrstate: ERRCODE_GROUPING_ERROR }, { label: $("windowing_error"), sqlerrstate: ERRCODE_WINDOWING_ERROR }, { label: $("invalid_recursion"), sqlerrstate: ERRCODE_INVALID_RECURSION }, { label: $("invalid_foreign_key"), sqlerrstate: ERRCODE_INVALID_FOREIGN_KEY }, { label: $("invalid_name"), sqlerrstate: ERRCODE_INVALID_NAME }, { label: $("name_too_long"), sqlerrstate: ERRCODE_NAME_TOO_LONG }, { label: $("reserved_name"), sqlerrstate: ERRCODE_RESERVED_NAME }, { label: $("datatype_mismatch"), sqlerrstate: ERRCODE_DATATYPE_MISMATCH }, { label: $("indeterminate_datatype"), sqlerrstate: ERRCODE_INDETERMINATE_DATATYPE }, { label: $("collation_mismatch"), sqlerrstate: ERRCODE_COLLATION_MISMATCH }, { label: $("indeterminate_collation"), sqlerrstate: ERRCODE_INDETERMINATE_COLLATION }, { label: $("wrong_object_type"), sqlerrstate: ERRCODE_WRONG_OBJECT_TYPE }, { label: $("generated_always"), sqlerrstate: ERRCODE_GENERATED_ALWAYS }, { label: $("undefined_column"), sqlerrstate: ERRCODE_UNDEFINED_COLUMN }, { label: $("undefined_function"), sqlerrstate: ERRCODE_UNDEFINED_FUNCTION }, { label: $("undefined_table"), sqlerrstate: ERRCODE_UNDEFINED_TABLE }, { label: $("undefined_parameter"), sqlerrstate: ERRCODE_UNDEFINED_PARAMETER }, { label: $("undefined_object"), sqlerrstate: ERRCODE_UNDEFINED_OBJECT }, { label: $("duplicate_column"), sqlerrstate: ERRCODE_DUPLICATE_COLUMN }, { label: $("duplicate_cursor"), sqlerrstate: ERRCODE_DUPLICATE_CURSOR }, { label: $("duplicate_database"), sqlerrstate: ERRCODE_DUPLICATE_DATABASE }, { label: $("duplicate_function"), sqlerrstate: ERRCODE_DUPLICATE_FUNCTION }, { label: $("duplicate_prepared_statement"), sqlerrstate: ERRCODE_DUPLICATE_PSTATEMENT }, { label: $("duplicate_schema"), sqlerrstate: ERRCODE_DUPLICATE_SCHEMA }, { label: $("duplicate_table"), sqlerrstate: ERRCODE_DUPLICATE_TABLE }, { label: $("duplicate_alias"), sqlerrstate: ERRCODE_DUPLICATE_ALIAS }, { label: $("duplicate_object"), sqlerrstate: ERRCODE_DUPLICATE_OBJECT }, { label: $("ambiguous_column"), sqlerrstate: ERRCODE_AMBIGUOUS_COLUMN }, { label: $("ambiguous_function"), sqlerrstate: ERRCODE_AMBIGUOUS_FUNCTION }, { label: $("ambiguous_parameter"), sqlerrstate: ERRCODE_AMBIGUOUS_PARAMETER }, { label: $("ambiguous_alias"), sqlerrstate: ERRCODE_AMBIGUOUS_ALIAS }, { label: $("invalid_column_reference"), sqlerrstate: ERRCODE_INVALID_COLUMN_REFERENCE }, { label: $("invalid_column_definition"), sqlerrstate: ERRCODE_INVALID_COLUMN_DEFINITION }, { label: $("invalid_cursor_definition"), sqlerrstate: ERRCODE_INVALID_CURSOR_DEFINITION }, { label: $("invalid_database_definition"), sqlerrstate: ERRCODE_INVALID_DATABASE_DEFINITION }, { label: $("invalid_function_definition"), sqlerrstate: ERRCODE_INVALID_FUNCTION_DEFINITION }, { label: $("invalid_prepared_statement_definition"), sqlerrstate: ERRCODE_INVALID_PSTATEMENT_DEFINITION }, { label: $("invalid_schema_definition"), sqlerrstate: ERRCODE_INVALID_SCHEMA_DEFINITION }, { label: $("invalid_table_definition"), sqlerrstate: ERRCODE_INVALID_TABLE_DEFINITION }, { label: $("invalid_object_definition"), sqlerrstate: ERRCODE_INVALID_OBJECT_DEFINITION }, { label: $("with_check_option_violation"), sqlerrstate: ERRCODE_WITH_CHECK_OPTION_VIOLATION }, { label: $("insufficient_resources"), sqlerrstate: ERRCODE_INSUFFICIENT_RESOURCES }, { label: $("disk_full"), sqlerrstate: ERRCODE_DISK_FULL }, { label: $("out_of_memory"), sqlerrstate: ERRCODE_OUT_OF_MEMORY }, { label: $("too_many_connections"), sqlerrstate: ERRCODE_TOO_MANY_CONNECTIONS }, { label: $("configuration_limit_exceeded"), sqlerrstate: ERRCODE_CONFIGURATION_LIMIT_EXCEEDED }, { label: $("program_limit_exceeded"), sqlerrstate: ERRCODE_PROGRAM_LIMIT_EXCEEDED }, { label: $("statement_too_complex"), sqlerrstate: ERRCODE_STATEMENT_TOO_COMPLEX }, { label: $("too_many_columns"), sqlerrstate: ERRCODE_TOO_MANY_COLUMNS }, { label: $("too_many_arguments"), sqlerrstate: ERRCODE_TOO_MANY_ARGUMENTS }, { label: $("object_not_in_prerequisite_state"), sqlerrstate: ERRCODE_OBJECT_NOT_IN_PREREQUISITE_STATE }, { label: $("object_in_use"), sqlerrstate: ERRCODE_OBJECT_IN_USE }, { label: $("cant_change_runtime_param"), sqlerrstate: ERRCODE_CANT_CHANGE_RUNTIME_PARAM }, { label: $("lock_not_available"), sqlerrstate: ERRCODE_LOCK_NOT_AVAILABLE }, { label: $("unsafe_new_enum_value_usage"), sqlerrstate: ERRCODE_UNSAFE_NEW_ENUM_VALUE_USAGE }, { label: $("operator_intervention"), sqlerrstate: ERRCODE_OPERATOR_INTERVENTION }, { label: $("query_canceled"), sqlerrstate: ERRCODE_QUERY_CANCELED }, { label: $("admin_shutdown"), sqlerrstate: ERRCODE_ADMIN_SHUTDOWN }, { label: $("crash_shutdown"), sqlerrstate: ERRCODE_CRASH_SHUTDOWN }, { label: $("cannot_connect_now"), sqlerrstate: ERRCODE_CANNOT_CONNECT_NOW }, { label: $("database_dropped"), sqlerrstate: ERRCODE_DATABASE_DROPPED }, { label: $("idle_session_timeout"), sqlerrstate: ERRCODE_IDLE_SESSION_TIMEOUT }, { label: $("system_error"), sqlerrstate: ERRCODE_SYSTEM_ERROR }, { label: $("io_error"), sqlerrstate: ERRCODE_IO_ERROR }, { label: $("undefined_file"), sqlerrstate: ERRCODE_UNDEFINED_FILE }, { label: $("duplicate_file"), sqlerrstate: ERRCODE_DUPLICATE_FILE }, { label: $("file_name_too_long"), sqlerrstate: ERRCODE_FILE_NAME_TOO_LONG }, { label: $("config_file_error"), sqlerrstate: ERRCODE_CONFIG_FILE_ERROR }, { label: $("lock_file_exists"), sqlerrstate: ERRCODE_LOCK_FILE_EXISTS }, { label: $("fdw_error"), sqlerrstate: ERRCODE_FDW_ERROR }, { label: $("fdw_column_name_not_found"), sqlerrstate: ERRCODE_FDW_COLUMN_NAME_NOT_FOUND }, { label: $("fdw_dynamic_parameter_value_needed"), sqlerrstate: ERRCODE_FDW_DYNAMIC_PARAMETER_VALUE_NEEDED }, { label: $("fdw_function_sequence_error"), sqlerrstate: ERRCODE_FDW_FUNCTION_SEQUENCE_ERROR }, { label: $("fdw_inconsistent_descriptor_information"), sqlerrstate: ERRCODE_FDW_INCONSISTENT_DESCRIPTOR_INFORMATION }, { label: $("fdw_invalid_attribute_value"), sqlerrstate: ERRCODE_FDW_INVALID_ATTRIBUTE_VALUE }, { label: $("fdw_invalid_column_name"), sqlerrstate: ERRCODE_FDW_INVALID_COLUMN_NAME }, { label: $("fdw_invalid_column_number"), sqlerrstate: ERRCODE_FDW_INVALID_COLUMN_NUMBER }, { label: $("fdw_invalid_data_type"), sqlerrstate: ERRCODE_FDW_INVALID_DATA_TYPE }, { label: $("fdw_invalid_data_type_descriptors"), sqlerrstate: ERRCODE_FDW_INVALID_DATA_TYPE_DESCRIPTORS }, { label: $("fdw_invalid_descriptor_field_identifier"), sqlerrstate: ERRCODE_FDW_INVALID_DESCRIPTOR_FIELD_IDENTIFIER }, { label: $("fdw_invalid_handle"), sqlerrstate: ERRCODE_FDW_INVALID_HANDLE }, { label: $("fdw_invalid_option_index"), sqlerrstate: ERRCODE_FDW_INVALID_OPTION_INDEX }, { label: $("fdw_invalid_option_name"), sqlerrstate: ERRCODE_FDW_INVALID_OPTION_NAME }, { label: $("fdw_invalid_string_length_or_buffer_length"), sqlerrstate: ERRCODE_FDW_INVALID_STRING_LENGTH_OR_BUFFER_LENGTH }, { label: $("fdw_invalid_string_format"), sqlerrstate: ERRCODE_FDW_INVALID_STRING_FORMAT }, { label: $("fdw_invalid_use_of_null_pointer"), sqlerrstate: ERRCODE_FDW_INVALID_USE_OF_NULL_POINTER }, { label: $("fdw_too_many_handles"), sqlerrstate: ERRCODE_FDW_TOO_MANY_HANDLES }, { label: $("fdw_out_of_memory"), sqlerrstate: ERRCODE_FDW_OUT_OF_MEMORY }, { label: $("fdw_no_schemas"), sqlerrstate: ERRCODE_FDW_NO_SCHEMAS }, { label: $("fdw_option_name_not_found"), sqlerrstate: ERRCODE_FDW_OPTION_NAME_NOT_FOUND }, { label: $("fdw_reply_handle"), sqlerrstate: ERRCODE_FDW_REPLY_HANDLE }, { label: $("fdw_schema_not_found"), sqlerrstate: ERRCODE_FDW_SCHEMA_NOT_FOUND }, { label: $("fdw_table_not_found"), sqlerrstate: ERRCODE_FDW_TABLE_NOT_FOUND }, { label: $("fdw_unable_to_create_execution"), sqlerrstate: ERRCODE_FDW_UNABLE_TO_CREATE_EXECUTION }, { label: $("fdw_unable_to_create_reply"), sqlerrstate: ERRCODE_FDW_UNABLE_TO_CREATE_REPLY }, { label: $("fdw_unable_to_establish_connection"), sqlerrstate: ERRCODE_FDW_UNABLE_TO_ESTABLISH_CONNECTION }, { label: $("plpgsql_error"), sqlerrstate: ERRCODE_PLPGSQL_ERROR }, { label: $("raise_exception"), sqlerrstate: ERRCODE_RAISE_EXCEPTION }, { label: $("no_data_found"), sqlerrstate: ERRCODE_NO_DATA_FOUND }, { label: $("too_many_rows"), sqlerrstate: ERRCODE_TOO_MANY_ROWS }, { label: $("assert_failure"), sqlerrstate: ERRCODE_ASSERT_FAILURE }, { label: $("internal_error"), sqlerrstate: ERRCODE_INTERNAL_ERROR }, { label: $("data_corrupted"), sqlerrstate: ERRCODE_DATA_CORRUPTED }, { label: $("index_corrupted"), sqlerrstate: ERRCODE_INDEX_CORRUPTED }, { label: null, sqlerrstate: 0 }]);

// static prototypes

/**
 * plpgsql_compile    Make an execution tree for a PL/pgSQL function.
 *
 * If forValidator is true, we're only compiling for validation purposes,
 * and so some checks are skipped.
 *
 * Note: it's important for this to fall through quickly if the function
 * has already been compiled.
 */
export function plpgsql_compile(fcinfo: FunctionCallInfoBaseData, forValidator: boolean): PLpgSQL_function {
  let function_: PLpgSQL_function = null;
  // funccache.c manages re-use of existing PLpgSQL_function caches.
  //
  // In PL/pgSQL we use fn_extra directly as the pointer to the long-lived
  // function cache entry; we have no need for any query-lifespan cache.
  // Also, we don't need to make the cache key depend on composite result
  // type (at least for now).
  function_ = cached_function_compile(fcinfo, fcinfo.flinfo.fn_extra, plpgsql_compile_callback, plpgsql_delete_callback, sizeof(PLpgSQL_function), false, forValidator) as any as PLpgSQL_function;
  // Save pointer in FmgrInfo to avoid search on subsequent calls
  fcinfo.flinfo.fn_extra = function_;
  // Finally return the compiled function
  return function_;
}

/**
 * This is the slow part of plpgsql_compile().
 *
 * The passed-in "cfunc" struct is expected to be zeroes, except
 * for the CachedFunction fields, which we don't touch here.
 *
 * While compiling a function, the CurrentMemoryContext is the
 * per-function memory context of the function we are compiling. That
 * means a palloc() will allocate storage with the same lifetime as
 * the function itself.
 *
 * Because palloc()'d storage will not be immediately freed, temporary
 * allocations should either be performed in a short-lived memory
 * context or explicitly pfree'd. Since not all backend functions are
 * careful about pfree'ing their allocations, it is also wise to
 * switch into a short-term context before calling into the
 * backend. An appropriate context for performing short-term
 * allocations is the plpgsql_compile_tmp_cxt.
 *
 * NB: this code is not re-entrant.  We assume that nothing we do here could
 * result in the invocation of another plpgsql function.
 */
export function plpgsql_compile_callback(fcinfo: FunctionCallInfoBaseData, procTup: HeapTupleData, hashkey: CachedFunctionHashKey, cfunc: CachedFunction, forValidator: boolean): void {
  const function_: PLpgSQL_function = cfunc as any as PLpgSQL_function;
  const procStruct: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(procTup));
  const is_dml_trigger: boolean = fcinfo.context !== null && fcinfo.context.type === T_TriggerData;
  const is_event_trigger: boolean = fcinfo.context !== null && fcinfo.context.type === T_EventTriggerData;
  let scanner: any = null;
  let prosrcdatum: Datum = 0;
  let proc_source: Ptr = null;
  let proc_signature: Ptr = null;
  let typeTup: HeapTupleData = null;
  let typeStruct: FormData_pg_type = null;
  let var_: PLpgSQL_variable = null;
  let rec: PLpgSQL_rec = null;
  let i: number = 0;
  let parse_rc: number = 0;
  let rettypeid: Oid = 0;
  let numargs: number = 0;
  let num_in_args: number = 0;
  let num_out_args: number = 0;
  const argtypes = [null] as Arr<Arr<Oid>>;
  const argnames = [null] as Arr<Arr<Ptr>>;
  const argmodes = [null] as Arr<Ptr>;
  let in_arg_varnos: Arr<number> = null;
  let out_arg_variables: Arr<PLpgSQL_variable> = null;
  let func_cxt: MemoryContextData = null;
  // Setup the scanner input and error info.
  prosrcdatum = SysCacheGetAttrNotNull(PROCOID, procTup, Anum_pg_proc_prosrc);
  proc_source = text_to_cstring(DatumGetPointer(prosrcdatum));
  scanner = plpgsql_scanner_init(proc_source);
  plpgsql_error_funcname = pstrdup(procStruct.proname.data);
  const cbarg = new compile_error_callback_arg();
  // Setup error traceback support for ereport()
  cbarg.proc_source = forValidator ? proc_source : null;
  cbarg.yyscanner = scanner;
  const plerrcontext = new ErrorContextCallback();
  plerrcontext.callback = plpgsql_compile_error_callback;
  plerrcontext.arg = cbarg;
  plerrcontext.previous = error_context_stack;
  set_error_context_stack(plerrcontext);
  // Do extra syntax checks when validating the function definition. We skip
  // this when actually compiling functions for execution, for performance
  // reasons.
  plpgsql_check_syntax = forValidator;
  plpgsql_curr_compile = function_;
  // format_procedure leaks memory, so run it in temp context
  proc_signature = format_procedure(fcinfo.flinfo.fn_oid);
  // All the permanent output of compilation (e.g. parse tree) is kept in a
  // per-function memory context, so it can be reclaimed easily.
  //
  // While the func_cxt needs to be long-lived, we initially make it a child
  // of the assumed-short-lived caller's context, and reparent it under
  // CacheMemoryContext only upon success.  This arrangement avoids memory
  // leakage during compilation of a faulty function.
  func_cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("PL/pgSQL function"), 0, 8192, 8388608);
  plpgsql_compile_tmp_cxt = MemoryContextSwitchTo(func_cxt);
  function_.fn_signature = pstrdup(proc_signature);
  MemoryContextSetIdentifier(func_cxt, function_.fn_signature);
  function_.fn_oid = fcinfo.flinfo.fn_oid;
  function_.fn_input_collation = fcinfo.fncollation;
  function_.fn_cxt = func_cxt;
  function_.out_param_varno = -1; // set up for no OUT param
  function_.resolve_option = plpgsql_variable_conflict >>> 0;
  function_.print_strict_params = plpgsql_print_strict_params;
  // only promote extra warnings and errors at CREATE FUNCTION time
  function_.extra_warnings = forValidator ? plpgsql_extra_warnings : 0;
  function_.extra_errors = forValidator ? plpgsql_extra_errors : 0;
  if (is_dml_trigger) {
    function_.fn_is_trigger = PLPGSQL_DML_TRIGGER;
  } else if (is_event_trigger) {
    function_.fn_is_trigger = PLPGSQL_EVENT_TRIGGER;
  } else {
    function_.fn_is_trigger = PLPGSQL_NOT_TRIGGER;
  }
  function_.fn_prokind = procStruct.prokind;
  function_.nstatements = 0;
  function_.requires_procedure_resowner = false;
  function_.has_exception_block = false;
  // Initialize the compiler, particularly the namespace stack.  The
  // outermost namespace contains function parameters and other special
  // variables (such as FOUND), and is named after the function itself.
  plpgsql_ns_init();
  plpgsql_ns_push(procStruct.proname.data, PLPGSQL_LABEL_BLOCK);
  plpgsql_DumpExecTree = false;
  plpgsql_start_datums();
  switch (function_.fn_is_trigger) {
    case PLPGSQL_NOT_TRIGGER:
      // Fetch info about the procedure's parameters. Allocations aren't
      // needed permanently, so make them in tmp cxt.
      //
      // We also need to resolve any polymorphic input or output
      // argument types.  In validation mode we won't be able to, so we
      // arbitrarily assume we are dealing with integers.
      MemoryContextSwitchTo(plpgsql_compile_tmp_cxt);
      numargs = get_func_arg_info(procTup, argtypes, argnames, argmodes);
      cfunc_resolve_polymorphic_argtypes(numargs, argtypes[0], argmodes[0], fcinfo.flinfo.fn_expr, forValidator, plpgsql_error_funcname);
      in_arg_varnos = numbers(Int32Array, numargs);
      out_arg_variables = newArray(numargs, null);
      MemoryContextSwitchTo(func_cxt);
      // Create the variables for the procedure's parameters.
      for (i = 0; i < numargs; i++) {
        const argtypeid: Oid = argtypes[0][i];
        const argmode: number = toInt8(argmodes[0] ? argmodes[0].$i8(i) : PROARGMODE_IN);
        let argdtype: PLpgSQL_type = null;
        let argvariable: PLpgSQL_variable = null;
        let argitemtype: PLpgSQL_nsitem_type = 0;
        const buf = newBytes(32);
        // Create $n name for variable
        pg_snprintf(buf, 32, "$%d", i + 1);
        // Create datatype info
        argdtype = plpgsql_build_datatype(argtypeid, -1, function_.fn_input_collation, null);
        // Disallow pseudotype argument
        // (note we already replaced polymorphic types)
        // (build_variable would do this, but wrong message)
        if (argdtype.ttype === PLPGSQL_TTYPE_PSEUDO) {
          throw ereport(21, $c, 331, 'plpgsql_compile_callback')(errcode(1088), errmsg("PL/pgSQL functions cannot accept type %s", format_type_be(argtypeid)));
        }
        // Build variable and add to datum list.  If there's a name
        // for the argument, use that as refname, else use $n name.
        argvariable = plpgsql_build_variable(argnames[0] !== null && argnames[0][i].$i8(0) !== 0 /* \x0 */ ? argnames[0][i] : buf, 0, argdtype, false);
        if (argvariable.dtype === PLPGSQL_DTYPE_VAR) {
          argitemtype = PLPGSQL_NSTYPE_VAR;
        } else {
          argitemtype = PLPGSQL_NSTYPE_REC;
        }
        // Remember arguments in appropriate arrays
        if (argmode === PROARGMODE_IN || argmode === PROARGMODE_INOUT || argmode === PROARGMODE_VARIADIC) {
          in_arg_varnos[num_in_args++] = argvariable.dno;
        }
        if (argmode === PROARGMODE_OUT || argmode === PROARGMODE_INOUT || argmode === PROARGMODE_TABLE) {
          out_arg_variables[num_out_args++] = argvariable;
        }
        // Add to namespace under the $n name
        add_parameter_name(argitemtype, argvariable.dno, buf);
        // If there's a name for the argument, make an alias
        if (argnames[0] !== null && argnames[0][i].$i8(0) !== 0 /* \x0 */) {
          add_parameter_name(argitemtype, argvariable.dno, argnames[0][i]);
        }
      }
      // If there's just one OUT parameter, out_param_varno points
      // directly to it.  If there's more than one, build a row that
      // holds all of them.  Procedures return a row even for one OUT
      // parameter.
      if (num_out_args > 1 || num_out_args === 1 && function_.fn_prokind === PROKIND_PROCEDURE) {
        const row: PLpgSQL_row = build_row_from_vars(out_arg_variables, num_out_args);
        plpgsql_adddatum(row as any as PLpgSQL_datum);
        function_.out_param_varno = row.dno;
      } else if (num_out_args === 1) {
        function_.out_param_varno = out_arg_variables[0].dno;
      }
      // Check for a polymorphic returntype. If found, use the actual
      // returntype type from the caller's FuncExpr node, if we have
      // one.  (In validation mode we arbitrarily assume we are dealing
      // with integers.)
      //
      // Note: errcode is FEATURE_NOT_SUPPORTED because it should always
      // work; if it doesn't we're in some context that fails to make
      // the info available.
      rettypeid = procStruct.prorettype;
      if (rettypeid === 2283 || rettypeid === 2277 || rettypeid === 2776 || rettypeid === 3500 || rettypeid === 3831 || rettypeid === 4537 || (rettypeid === 5077 || rettypeid === 5078 || rettypeid === 5079 || rettypeid === 5080 || rettypeid === 4538)) {
        if (forValidator) {
          if (rettypeid === ANYARRAYOID || rettypeid === ANYCOMPATIBLEARRAYOID) {
            rettypeid = INT4ARRAYOID;
          } else if (rettypeid === ANYRANGEOID || rettypeid === ANYCOMPATIBLERANGEOID) {
            rettypeid = INT4RANGEOID;
          } else if (rettypeid === ANYMULTIRANGEOID || rettypeid === ANYCOMPATIBLEMULTIRANGEOID) {
            rettypeid = INT4MULTIRANGEOID;
          } else {
            // ANYELEMENT or ANYNONARRAY or ANYCOMPATIBLE
            rettypeid = INT4OID;
          }
          // XXX what could we use for ANYENUM?
        } else {
          rettypeid = get_fn_expr_rettype(fcinfo.flinfo);
          if (rettypeid === 0) {
            throw ereport(21, $c, 424, 'plpgsql_compile_callback')(errcode(1088), errmsg("could not determine actual return type for polymorphic function \"%s\"", plpgsql_error_funcname));
          }
        }
      }
      // Normal function has a defined returntype
      function_.fn_rettype = rettypeid;
      function_.fn_retset = procStruct.proretset;
      // Lookup the function's return type
      typeTup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(rettypeid));
      if (typeTup === null) {
        throw elog(21, $c, 443, 'plpgsql_compile_callback')("cache lookup failed for type %u", rettypeid);
      }
      typeStruct = FormData_pg_type.of(GETSTRUCT(typeTup));
      // Disallow pseudotype result, except VOID or RECORD
      // (note we already replaced polymorphic types)
      if (typeStruct.typtype === TYPTYPE_PSEUDO) {
        if (rettypeid === VOIDOID || rettypeid === RECORDOID) {
        // okay
        } else if (rettypeid === TRIGGEROID || rettypeid === EVENT_TRIGGEROID) {
          throw ereport(21, $c, 454, 'plpgsql_compile_callback')(errcode(1088), errmsg("trigger functions can only be called as triggers"));
        } else {
          throw ereport(21, $c, 458, 'plpgsql_compile_callback')(errcode(1088), errmsg("PL/pgSQL functions cannot return type %s", format_type_be(rettypeid)));
        }
      }
      function_.fn_retistuple = type_is_rowtype(rettypeid);
      function_.fn_retisdomain = typeStruct.typtype === TYPTYPE_DOMAIN;
      function_.fn_retbyval = typeStruct.typbyval;
      function_.fn_rettyplen = typeStruct.typlen;
      // install $0 reference, but only for polymorphic return types,
      // and not when the return is specified through an output
      // parameter.
      if ((procStruct.prorettype === 2283 || procStruct.prorettype === 2277 || procStruct.prorettype === 2776 || procStruct.prorettype === 3500 || procStruct.prorettype === 3831 || procStruct.prorettype === 4537 || (procStruct.prorettype === 5077 || procStruct.prorettype === 5078 || procStruct.prorettype === 5079 || procStruct.prorettype === 5080 || procStruct.prorettype === 4538)) && num_out_args === 0) {
        plpgsql_build_variable($("$0"), 0, build_datatype(typeTup, -1, function_.fn_input_collation, null), true);
      }
      ReleaseSysCache(typeTup);
      break;
    case PLPGSQL_DML_TRIGGER:
      // Trigger procedure's return type is unknown yet
      function_.fn_rettype = InvalidOid;
      function_.fn_retbyval = false;
      function_.fn_retistuple = true;
      function_.fn_retisdomain = false;
      function_.fn_retset = false;
      // shouldn't be any declared arguments
      if (procStruct.pronargs !== 0) {
        throw ereport(21, $c, 498, 'plpgsql_compile_callback')(errcode(50724996), errmsg("trigger functions cannot have declared arguments"), errhint("The arguments of the trigger can be accessed through TG_NARGS and TG_ARGV instead."));
      }
      // Add the record for referencing NEW ROW
      rec = plpgsql_build_record($("new"), 0, null, RECORDOID, true);
      function_.new_varno = rec.dno;
      // Add the record for referencing OLD ROW
      rec = plpgsql_build_record($("old"), 0, null, RECORDOID, true);
      function_.old_varno = rec.dno;
      // Add the variable tg_name
      var_ = plpgsql_build_variable($("tg_name"), 0, plpgsql_build_datatype(NAMEOID, -1, function_.fn_input_collation, null), true);
      var_.dtype = PLPGSQL_DTYPE_PROMISE;
      (var_ as any as PLpgSQL_var).promise = PLPGSQL_PROMISE_TG_NAME;
      // Add the variable tg_when
      var_ = plpgsql_build_variable($("tg_when"), 0, plpgsql_build_datatype(TEXTOID, -1, function_.fn_input_collation, null), true);
      var_.dtype = PLPGSQL_DTYPE_PROMISE;
      (var_ as any as PLpgSQL_var).promise = PLPGSQL_PROMISE_TG_WHEN;
      // Add the variable tg_level
      var_ = plpgsql_build_variable($("tg_level"), 0, plpgsql_build_datatype(TEXTOID, -1, function_.fn_input_collation, null), true);
      var_.dtype = PLPGSQL_DTYPE_PROMISE;
      (var_ as any as PLpgSQL_var).promise = PLPGSQL_PROMISE_TG_LEVEL;
      // Add the variable tg_op
      var_ = plpgsql_build_variable($("tg_op"), 0, plpgsql_build_datatype(TEXTOID, -1, function_.fn_input_collation, null), true);
      var_.dtype = PLPGSQL_DTYPE_PROMISE;
      (var_ as any as PLpgSQL_var).promise = PLPGSQL_PROMISE_TG_OP;
      // Add the variable tg_relid
      var_ = plpgsql_build_variable($("tg_relid"), 0, plpgsql_build_datatype(OIDOID, -1, InvalidOid, null), true);
      var_.dtype = PLPGSQL_DTYPE_PROMISE;
      (var_ as any as PLpgSQL_var).promise = PLPGSQL_PROMISE_TG_RELID;
      // Add the variable tg_relname
      var_ = plpgsql_build_variable($("tg_relname"), 0, plpgsql_build_datatype(NAMEOID, -1, function_.fn_input_collation, null), true);
      var_.dtype = PLPGSQL_DTYPE_PROMISE;
      (var_ as any as PLpgSQL_var).promise = PLPGSQL_PROMISE_TG_TABLE_NAME;
      // tg_table_name is now preferred to tg_relname
      var_ = plpgsql_build_variable($("tg_table_name"), 0, plpgsql_build_datatype(NAMEOID, -1, function_.fn_input_collation, null), true);
      var_.dtype = PLPGSQL_DTYPE_PROMISE;
      (var_ as any as PLpgSQL_var).promise = PLPGSQL_PROMISE_TG_TABLE_NAME;
      // add the variable tg_table_schema
      var_ = plpgsql_build_variable($("tg_table_schema"), 0, plpgsql_build_datatype(NAMEOID, -1, function_.fn_input_collation, null), true);
      var_.dtype = PLPGSQL_DTYPE_PROMISE;
      (var_ as any as PLpgSQL_var).promise = PLPGSQL_PROMISE_TG_TABLE_SCHEMA;
      // Add the variable tg_nargs
      var_ = plpgsql_build_variable($("tg_nargs"), 0, plpgsql_build_datatype(INT4OID, -1, InvalidOid, null), true);
      var_.dtype = PLPGSQL_DTYPE_PROMISE;
      (var_ as any as PLpgSQL_var).promise = PLPGSQL_PROMISE_TG_NARGS;
      // Add the variable tg_argv
      var_ = plpgsql_build_variable($("tg_argv"), 0, plpgsql_build_datatype(TEXTARRAYOID, -1, function_.fn_input_collation, null), true);
      var_.dtype = PLPGSQL_DTYPE_PROMISE;
      (var_ as any as PLpgSQL_var).promise = PLPGSQL_PROMISE_TG_ARGV;
      break;
    case PLPGSQL_EVENT_TRIGGER:
      function_.fn_rettype = VOIDOID;
      function_.fn_retbyval = false;
      function_.fn_retistuple = true;
      function_.fn_retisdomain = false;
      function_.fn_retset = false;
      // shouldn't be any declared arguments
      if (procStruct.pronargs !== 0) {
        throw ereport(21, $c, 632, 'plpgsql_compile_callback')(errcode(50724996), errmsg("event trigger functions cannot have declared arguments"));
      }
      // Add the variable tg_event
      var_ = plpgsql_build_variable($("tg_event"), 0, plpgsql_build_datatype(TEXTOID, -1, function_.fn_input_collation, null), true);
      var_.dtype = PLPGSQL_DTYPE_PROMISE;
      (var_ as any as PLpgSQL_var).promise = PLPGSQL_PROMISE_TG_EVENT;
      // Add the variable tg_tag
      var_ = plpgsql_build_variable($("tg_tag"), 0, plpgsql_build_datatype(TEXTOID, -1, function_.fn_input_collation, null), true);
      var_.dtype = PLPGSQL_DTYPE_PROMISE;
      (var_ as any as PLpgSQL_var).promise = PLPGSQL_PROMISE_TG_TAG;
      break;
    default:
      throw elog(21, $c, 661, 'plpgsql_compile_callback')("unrecognized function typecode: %d", function_.fn_is_trigger | 0);
      break;
  }
  // Remember if function is STABLE/IMMUTABLE
  function_.fn_readonly = procStruct.provolatile !== PROVOLATILE_VOLATILE;
  // Create the magic FOUND variable.
  var_ = plpgsql_build_variable($("found"), 0, plpgsql_build_datatype(BOOLOID, -1, InvalidOid, null), true);
  function_.found_varno = var_.dno;
  // Now parse the function's text
  parse_rc = plpgsql_yyparse(function_.action$, scanner);
  if (parse_rc !== 0) {
    throw elog(21, $c, 685, 'plpgsql_compile_callback')("plpgsql parser returned %d", parse_rc);
  }
  plpgsql_scanner_finish(scanner);
  pfree(proc_source);
  // If it has OUT parameters or returns VOID or returns a set, we allow
  // control to fall off the end without an explicit RETURN statement. The
  // easiest way to implement this is to add a RETURN statement to the end
  // of the statement list during parsing.
  if (num_out_args > 0 || function_.fn_rettype === VOIDOID || function_.fn_retset) {
    add_dummy_return(function_);
  }
  // Complete the function's info
  function_.fn_nargs = procStruct.pronargs;
  for (i = 0; i < function_.fn_nargs; i++) {
    function_.fn_argvarnos[i] = in_arg_varnos[i];
  }
  plpgsql_finish_datums(function_);
  if (function_.has_exception_block) {
    plpgsql_mark_local_assignment_targets(function_);
  }
  // Debug dump for completed functions
  if (plpgsql_DumpExecTree) {
    plpgsql_dumptree(function_);
  }
  // All is well, so make the func_cxt long-lived
  MemoryContextSetParent(func_cxt, CacheMemoryContext);
  // Pop the error context stack
  set_error_context_stack(plerrcontext.previous);
  plpgsql_error_funcname = null;
  plpgsql_check_syntax = false;
  MemoryContextSwitchTo(plpgsql_compile_tmp_cxt);
  plpgsql_compile_tmp_cxt = null;
}

/**
 * plpgsql_compile_inline  Make an execution tree for an anonymous code block.
 *
 * Note: this is generally parallel to plpgsql_compile_callback(); is it worth
 * trying to merge the two?
 *
 * Note: we assume the block will be thrown away so there is no need to build
 * persistent data structures.
 */
export function plpgsql_compile_inline(proc_source: Ptr): PLpgSQL_function {
  let scanner: any = null;
  const func_name: Ptr = $("inline_code_block");
  let function_: PLpgSQL_function = null;
  let var_: PLpgSQL_variable = null;
  let parse_rc: number = 0;
  let func_cxt: MemoryContextData = null;
  // Setup the scanner input and error info.
  scanner = plpgsql_scanner_init(proc_source);
  plpgsql_error_funcname = func_name;
  const cbarg = new compile_error_callback_arg();
  // Setup error traceback support for ereport()
  cbarg.proc_source = proc_source;
  cbarg.yyscanner = scanner;
  const plerrcontext = new ErrorContextCallback();
  plerrcontext.callback = plpgsql_compile_error_callback;
  plerrcontext.arg = cbarg;
  plerrcontext.previous = error_context_stack;
  set_error_context_stack(plerrcontext);
  // Do extra syntax checking if check_function_bodies is on
  plpgsql_check_syntax = check_function_bodies;
  // Function struct does not live past current statement
  function_ = new PLpgSQL_function();
  plpgsql_curr_compile = function_;
  // All the rest of the compile-time storage (e.g. parse tree) is kept in
  // its own memory context, so it can be reclaimed easily.
  func_cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("PL/pgSQL inline code context"), 0, 8192, 8388608);
  plpgsql_compile_tmp_cxt = MemoryContextSwitchTo(func_cxt);
  function_.fn_signature = pstrdup(func_name);
  function_.fn_is_trigger = PLPGSQL_NOT_TRIGGER;
  function_.fn_input_collation = InvalidOid;
  function_.fn_cxt = func_cxt;
  function_.out_param_varno = -1; // set up for no OUT param
  function_.resolve_option = plpgsql_variable_conflict >>> 0;
  function_.print_strict_params = plpgsql_print_strict_params;
  // don't do extra validation for inline code as we don't want to add spam
  // at runtime
  function_.extra_warnings = 0;
  function_.extra_errors = 0;
  function_.nstatements = 0;
  function_.requires_procedure_resowner = false;
  function_.has_exception_block = false;
  plpgsql_ns_init();
  plpgsql_ns_push(func_name, PLPGSQL_LABEL_BLOCK);
  plpgsql_DumpExecTree = false;
  plpgsql_start_datums();
  // Set up as though in a function returning VOID
  function_.fn_rettype = VOIDOID;
  function_.fn_retset = false;
  function_.fn_retistuple = false;
  function_.fn_retisdomain = false;
  function_.fn_prokind = PROKIND_FUNCTION;
  // a bit of hardwired knowledge about type VOID here
  function_.fn_retbyval = true;
  function_.fn_rettyplen = 4;
  // Remember if function is STABLE/IMMUTABLE.  XXX would it be better to
  // set this true inside a read-only transaction?  Not clear.
  function_.fn_readonly = false;
  // Create the magic FOUND variable.
  var_ = plpgsql_build_variable($("found"), 0, plpgsql_build_datatype(BOOLOID, -1, InvalidOid, null), true);
  function_.found_varno = var_.dno;
  // Now parse the function's text
  parse_rc = plpgsql_yyparse(function_.action$, scanner);
  if (parse_rc !== 0) {
    throw elog(21, $c, 845, 'plpgsql_compile_inline')("plpgsql parser returned %d", parse_rc);
  }
  plpgsql_scanner_finish(scanner);
  // If it returns VOID (always true at the moment), we allow control to
  // fall off the end without an explicit RETURN statement.
  if (function_.fn_rettype === VOIDOID) {
    add_dummy_return(function_);
  }
  // Complete the function's info
  function_.fn_nargs = 0;
  plpgsql_finish_datums(function_);
  if (function_.has_exception_block) {
    plpgsql_mark_local_assignment_targets(function_);
  }
  // Debug dump for completed functions
  if (plpgsql_DumpExecTree) {
    plpgsql_dumptree(function_);
  }
  // Pop the error context stack
  set_error_context_stack(plerrcontext.previous);
  plpgsql_error_funcname = null;
  plpgsql_check_syntax = false;
  MemoryContextSwitchTo(plpgsql_compile_tmp_cxt);
  plpgsql_compile_tmp_cxt = null;
  return function_;
}

/**
 * error context callback to let us supply a call-stack traceback.
 * If we are validating or executing an anonymous code block, the function
 * source text is passed as an argument.
 */
export function plpgsql_compile_error_callback(arg: any): void {
  const cbarg: compile_error_callback_arg = arg;
  const yyscanner: any = cbarg.yyscanner;
  if (cbarg.proc_source) {
    // Try to convert syntax error position to reference text of original
    // CREATE FUNCTION or DO command.
    if (function_parse_error_transpose(cbarg.proc_source)) {
      return;
    }
    // Done if a syntax error position was reported; otherwise we have to
    // fall back to a "near line N" report.
  }
  if (plpgsql_error_funcname) {
    errcontext_msg("compilation of PL/pgSQL function \"%s\" near line %d", plpgsql_error_funcname, plpgsql_latest_lineno(yyscanner));
  }
}

/** Add a name for a function parameter to the function's namespace */
export function add_parameter_name(itemtype: PLpgSQL_nsitem_type, itemno: number, name: Ptr): void {
  // Before adding the name, check for duplicates.  We need this even though
  // functioncmds.c has a similar check, because that code explicitly
  // doesn't complain about conflicting IN and OUT parameter names.  In
  // plpgsql, such names are in the same namespace, so there is no way to
  // disambiguate.
  if (plpgsql_ns_lookup(plpgsql_ns_top(), true, name, null, null, null) !== null) {
    throw ereport(21, $c, 932, 'add_parameter_name')(errcode(50724996), errmsg("parameter name \"%s\" used more than once", name));
  }
  // OK, add the name
  plpgsql_ns_additem(itemtype, itemno, name);
}

/** Add a dummy RETURN statement to the given function's body */
export function add_dummy_return(function_: PLpgSQL_function): void {
  // If the outer block has an EXCEPTION clause, we need to make a new outer
  // block, since the added RETURN shouldn't act like it is inside the
  // EXCEPTION clause.  Likewise, if it has a label, wrap it in a new outer
  // block so that EXIT doesn't skip the RETURN.
  if (function_.action.exceptions !== null || function_.action.label !== null) {
    let new_: PLpgSQL_stmt_block = null;
    new_ = new PLpgSQL_stmt_block();
    new_.cmd_type = PLPGSQL_STMT_BLOCK;
    new_.stmtid = ++function_.nstatements;
    new_.body = list_make1_impl(T_List, list_make_ptr_cell(function_.action));
    function_.action = new_;
  }
  if (function_.action.body === null || list_last_cell(function_.action.body).ptr_value.cmd_type !== PLPGSQL_STMT_RETURN) {
    let new_: PLpgSQL_stmt_return = null;
    new_ = new PLpgSQL_stmt_return();
    new_.cmd_type = PLPGSQL_STMT_RETURN;
    new_.stmtid = ++function_.nstatements;
    new_.expr = null;
    new_.retvarno = function_.out_param_varno;
    function_.action.body = lappend(function_.action.body, new_);
  }
}

/**
 * plpgsql_parser_setup    set up parser hooks for dynamic parameters
 *
 * Note: this routine, and the hook functions it prepares for, are logically
 * part of plpgsql parsing.  But they actually run during function execution,
 * when we are ready to evaluate a SQL query or expression that has not
 * previously been parsed and planned.
 */
export function plpgsql_parser_setup(pstate: ParseState, expr: PLpgSQL_expr): void {
  pstate.p_pre_columnref_hook = plpgsql_pre_column_ref;
  pstate.p_post_columnref_hook = plpgsql_post_column_ref;
  pstate.p_paramref_hook = plpgsql_param_ref;
  // no need to use p_coerce_param_hook
  pstate.p_ref_hook_state = expr;
}

/** plpgsql_pre_column_ref    parser callback before parsing a ColumnRef */
export function plpgsql_pre_column_ref(pstate: ParseState, cref: ColumnRef): Node {
  const expr: PLpgSQL_expr = pstate.p_ref_hook_state;
  if (expr.func.resolve_option === PLPGSQL_RESOLVE_VARIABLE) {
    return resolve_column_ref(pstate, expr, cref, false);
  } else {
    return null;
  }
}

/** plpgsql_post_column_ref    parser callback after parsing a ColumnRef */
export function plpgsql_post_column_ref(pstate: ParseState, cref: ColumnRef, var_: Node): Node {
  const expr: PLpgSQL_expr = pstate.p_ref_hook_state;
  let myvar: Node = null;
  if (expr.func.resolve_option === PLPGSQL_RESOLVE_VARIABLE) {
    return null; // we already found there's no match
  }
  if (expr.func.resolve_option === PLPGSQL_RESOLVE_COLUMN && var_ !== null) {
    return null; // there's a table column, prefer that
  }
  // If we find a record/row variable but can't match a field name, throw
  // error if there was no core resolution for the ColumnRef either.  In
  // that situation, the reference is inevitably going to fail, and
  // complaining about the record/row variable is likely to be more on-point
  // than the core parser's error message.  (It's too bad we don't have
  // access to transformColumnRef's internal crerr state here, as in case of
  // a conflict with a table name this could still be less than the most
  // helpful error message possible.)
  myvar = resolve_column_ref(pstate, expr, cref, var_ === null);
  if (myvar !== null && var_ !== null) {
    // We could leave it to the core parser to throw this error, but we
    // can add a more useful detail message than the core could.
    throw ereport(21, $c, 1046, 'plpgsql_post_column_ref')(errcode(33583236), errmsg("column reference \"%s\" is ambiguous", NameListToString(cref.fields)), errdetail("It could refer to either a PL/pgSQL variable or a table column."), parser_errposition(pstate, cref.location));
  }
  return myvar;
}

/** plpgsql_param_ref    parser callback for ParamRefs ($n symbols) */
export function plpgsql_param_ref(pstate: ParseState, pref: ParamRef): Node {
  const expr: PLpgSQL_expr = pstate.p_ref_hook_state;
  let nse: PLpgSQL_nsitem = null;
  const pname = newBytes(32);
  pg_snprintf(pname, 32, "$%d", pref.number);
  nse = plpgsql_ns_lookup(expr.ns, false, pname, null, null, null);
  if (nse === null) {
    return null; // name not known to plpgsql
  }
  return make_datum_param(expr, nse.itemno, pref.location);
}

/**
 * resolve_column_ref    attempt to resolve a ColumnRef as a plpgsql var
 *
 * Returns the translated node structure, or NULL if name not found
 *
 * error_if_no_field tells whether to throw error or quietly return NULL if
 * we are able to match a record/row name but don't find a field name match.
 */
export function resolve_column_ref(pstate: ParseState, expr: PLpgSQL_expr, cref: ColumnRef, error_if_no_field: boolean): Node {
  let estate: PLpgSQL_execstate = null;
  let nse: PLpgSQL_nsitem = null;
  let name1: Ptr = null;
  let name2: Ptr = null;
  let name3: Ptr = null;
  let colname: Ptr = null;
  const nnames = [0];
  let nnames_scalar: number = 0;
  let nnames_wholerow: number = 0;
  let nnames_field: number = 0;
  // We use the function's current estate to resolve parameter data types.
  // This is really pretty bogus because there is no provision for updating
  // plans when those types change ...
  estate = expr.func.cur_estate;
  // The allowed syntaxes are:
  //
  // A    Scalar variable reference, or whole-row record reference.
  // A.B    Qualified scalar or whole-row reference, or field reference.
  // A.B.C  Qualified record field reference.
  // A.*    Whole-row record reference.
  // A.B.*  Qualified whole-row record reference.
  switch (list_length(cref.fields)) {
    case 1:
      {
        const field1: Node = list_nth_cell(cref.fields, 0).ptr_value;
        name1 = (field1 as any as String).sval;
        nnames_scalar = 1;
        nnames_wholerow = 1;
        break;
      }
    case 2:
      {
        const field1: Node = list_nth_cell(cref.fields, 0).ptr_value;
        const field2: Node = list_nth_cell(cref.fields, 1).ptr_value;
        name1 = (field1 as any as String).sval;
        // Whole-row reference?
        if (field2.type === T_A_Star) {
          // Set name2 to prevent matches to scalar variables
          name2 = $("*");
          nnames_wholerow = 1;
          break;
        }
        name2 = (field2 as any as String).sval;
        colname = name2;
        nnames_scalar = 2;
        nnames_wholerow = 2;
        nnames_field = 1;
        break;
      }
    case 3:
      {
        const field1: Node = list_nth_cell(cref.fields, 0).ptr_value;
        const field2: Node = list_nth_cell(cref.fields, 1).ptr_value;
        const field3: Node = list_nth_cell(cref.fields, 2).ptr_value;
        name1 = (field1 as any as String).sval;
        name2 = (field2 as any as String).sval;
        // Whole-row reference?
        if (field3.type === T_A_Star) {
          // Set name3 to prevent matches to scalar variables
          name3 = $("*");
          nnames_wholerow = 2;
          break;
        }
        name3 = (field3 as any as String).sval;
        colname = name3;
        nnames_field = 2;
        break;
      }
    default:
      // too many names, ignore
      return null;
  }
  nse = plpgsql_ns_lookup(expr.ns, false, name1, name2, name3, nnames);
  if (nse === null) {
    return null; // name not known to plpgsql
  }
  switch (nse.itemtype) {
    case PLPGSQL_NSTYPE_VAR:
      if (nnames[0] === nnames_scalar) {
        return make_datum_param(expr, nse.itemno, cref.location);
      }
      break;
    case PLPGSQL_NSTYPE_REC:
      if (nnames[0] === nnames_wholerow) {
        return make_datum_param(expr, nse.itemno, cref.location);
      }
      if (nnames[0] === nnames_field) {
        // colname could be a field in this record
        const rec: PLpgSQL_rec = estate.datums[nse.itemno] as any as PLpgSQL_rec;
        let i: number = 0;
        // search for a datum referencing this field
        i = rec.firstfield;
        while (i >= 0) {
          const fld: PLpgSQL_recfield = estate.datums[i] as any as PLpgSQL_recfield;
          if (strcmp(fld.fieldname, colname) === 0) {
            return make_datum_param(expr, i, cref.location);
          }
          i = fld.nextfield;
        }
        // Ideally we'd never get here, because a RECFIELD datum
        // should have been built at parse time for every qualified
        // reference to a field of this record that appears in the
        // source text.  However, plpgsql_yylex will not build such a
        // datum unless the field name lexes as token type IDENT.
        // Hence, if the would-be field name is a PL/pgSQL reserved
        // word, we lose.  Assume that that's what happened and tell
        // the user to quote it, unless the caller prefers we just
        // return NULL.
        if (error_if_no_field) {
          throw ereport(21, $c, 1230, 'resolve_column_ref')(errcode(16801924), errmsg("field name \"%s\" is a reserved key word", colname), errhint("Use double quotes to quote it."), parser_errposition(pstate, cref.location));
        }
      }
      break;
    default:
      throw elog(21, $c, 1239, 'resolve_column_ref')("unrecognized plpgsql itemtype: %d", nse.itemtype);
  }
  // Name format doesn't match the plpgsql variable type
  return null;
}

/**
 * Helper for columnref parsing: build a Param referencing a plpgsql datum,
 * and make sure that that datum is listed in the expression's paramnos.
 */
export function make_datum_param(expr: PLpgSQL_expr, dno: number, location: number): Node {
  let estate: PLpgSQL_execstate = null;
  let datum: PLpgSQL_datum = null;
  let param: Param = null;
  let oldcontext: MemoryContextData = null;
  // see comment in resolve_column_ref
  estate = expr.func.cur_estate;
  datum = estate.datums[dno];
  // Bitmapset must be allocated in function's permanent memory context
  oldcontext = MemoryContextSwitchTo(expr.func.fn_cxt);
  expr.paramnos = bms_add_member(expr.paramnos, dno);
  MemoryContextSwitchTo(oldcontext);
  param = makeNode(Param, T_Param);
  param.paramkind = PARAM_EXTERN;
  param.paramid = dno + 1;
  plpgsql_exec_get_datum_type_info(estate, datum, param.paramtype$, param.paramtypmod$, param.paramcollid$);
  param.location = location;
  return param as any as Node;
}

/**
 * plpgsql_parse_word    The scanner calls this to postparse
 *       any single word that is not a reserved keyword.
 *
 * word1 is the downcased/dequoted identifier; it must be palloc'd in the
 * function's long-term memory context.
 *
 * yytxt is the original token text; we need this to check for quoting,
 * so that later checks for unreserved keywords work properly.
 *
 * We attempt to recognize the token as a variable only if lookup is true
 * and the plpgsql_IdentifierLookup context permits it.
 *
 * If recognized as a variable, fill in *wdatum and return true;
 * if not recognized, fill in *word and return false.
 * (Note: those two pointers actually point to members of the same union,
 * but for notational reasons we pass them separately.)
 */
export function plpgsql_parse_word(word1: Ptr, yytxt: Ptr, lookup: boolean, wdatum: PLwdatum, word_: PLword): boolean {
  let ns: PLpgSQL_nsitem = null;
  // We should not lookup variables in DECLARE sections.  In SQL
  // expressions, there's no need to do so either --- lookup will happen
  // when the expression is compiled.
  if (lookup && plpgsql_IdentifierLookup === IDENTIFIER_LOOKUP_NORMAL) {
    // Do a lookup in the current namespace stack
    ns = plpgsql_ns_lookup(plpgsql_ns_top(), false, word1, null, null, null);
    if (ns !== null) {
      switch (ns.itemtype) {
        case PLPGSQL_NSTYPE_VAR:
        case PLPGSQL_NSTYPE_REC:
          wdatum.datum = plpgsql_Datums[ns.itemno];
          wdatum.ident = word1;
          wdatum.quoted = yytxt.$m.i8[yytxt.$o] === 34 /* '"' */;
          wdatum.idents = null;
          return true;
        default:
          // plpgsql_ns_lookup should never return anything else
          throw elog(21, $c, 1337, 'plpgsql_parse_word')("unrecognized plpgsql itemtype: %d", ns.itemtype);
      }
    }
  }
  // Nothing found - up to now it's a word without any special meaning for
  // us.
  word_.ident = word1;
  word_.quoted = yytxt.$m.i8[yytxt.$o] === 34 /* '"' */;
  return false;
}

/**
 * plpgsql_parse_dblword    Same lookup for two words
 *         separated by a dot.
 */
export function plpgsql_parse_dblword(word1: Ptr, word2: Ptr, wdatum: PLwdatum, cword: PLcword): boolean {
  let ns: PLpgSQL_nsitem = null;
  let idents: List = null;
  const nnames = [0];
  idents = list_make2_impl(T_List, list_make_ptr_cell(makeString(word1)), list_make_ptr_cell(makeString(word2)));
  // We should do nothing in DECLARE sections.  In SQL expressions, we
  // really only need to make sure that RECFIELD datums are created when
  // needed.  In all the cases handled by this function, returning a T_DATUM
  // with a two-word idents string is the right thing.
  if (plpgsql_IdentifierLookup !== IDENTIFIER_LOOKUP_DECLARE) {
    // Do a lookup in the current namespace stack
    ns = plpgsql_ns_lookup(plpgsql_ns_top(), false, word1, word2, null, nnames);
    if (ns !== null) {
      switch (ns.itemtype) {
        case PLPGSQL_NSTYPE_VAR:
          // Block-qualified reference to scalar variable.
          wdatum.datum = plpgsql_Datums[ns.itemno];
          wdatum.ident = null;
          wdatum.quoted = false; // not used
          wdatum.idents = idents;
          return true;
        case PLPGSQL_NSTYPE_REC:
          if (nnames[0] === 1) {
            // First word is a record name, so second word could
            // be a field in this record.  We build a RECFIELD
            // datum whether it is or not --- any error will be
            // detected later.
            let rec: PLpgSQL_rec = null;
            let new_: PLpgSQL_recfield = null;
            rec = plpgsql_Datums[ns.itemno] as any as PLpgSQL_rec;
            new_ = plpgsql_build_recfield(rec, word2);
            wdatum.datum = new_ as any as PLpgSQL_datum;
          } else {
            // Block-qualified reference to record variable.
            wdatum.datum = plpgsql_Datums[ns.itemno];
          }
          wdatum.ident = null;
          wdatum.quoted = false; // not used
          wdatum.idents = idents;
          return true;
        default:
          break;
      }
    }
  }
  // Nothing found
  cword.idents = idents;
  return false;
}

/**
 * plpgsql_parse_tripword    Same lookup for three words
 *         separated by dots.
 */
export function plpgsql_parse_tripword(word1: Ptr, word2: Ptr, word3: Ptr, wdatum: PLwdatum, cword: PLcword): boolean {
  let ns: PLpgSQL_nsitem = null;
  let idents: List = null;
  const nnames = [0];
  // We should do nothing in DECLARE sections.  In SQL expressions, we need
  // to make sure that RECFIELD datums are created when needed, and we need
  // to be careful about how many names are reported as belonging to the
  // T_DATUM: the third word could be a sub-field reference, which we don't
  // care about here.
  if (plpgsql_IdentifierLookup !== IDENTIFIER_LOOKUP_DECLARE) {
    // Do a lookup in the current namespace stack.  Must find a record
    // reference, else ignore.
    ns = plpgsql_ns_lookup(plpgsql_ns_top(), false, word1, word2, word3, nnames);
    if (ns !== null) {
      switch (ns.itemtype) {
        case PLPGSQL_NSTYPE_REC:
          {
            let rec: PLpgSQL_rec = null;
            let new_: PLpgSQL_recfield = null;
            rec = plpgsql_Datums[ns.itemno] as any as PLpgSQL_rec;
            if (nnames[0] === 1) {
              // First word is a record name, so second word
              // could be a field in this record (and the third,
              // a sub-field).  We build a RECFIELD datum
              // whether it is or not --- any error will be
              // detected later.
              new_ = plpgsql_build_recfield(rec, word2);
              idents = list_make2_impl(T_List, list_make_ptr_cell(makeString(word1)), list_make_ptr_cell(makeString(word2)));
            } else {
              // Block-qualified reference to record variable.
              new_ = plpgsql_build_recfield(rec, word3);
              idents = list_make3_impl(T_List, list_make_ptr_cell(makeString(word1)), list_make_ptr_cell(makeString(word2)), list_make_ptr_cell(makeString(word3)));
            }
            wdatum.datum = new_ as any as PLpgSQL_datum;
            wdatum.ident = null;
            wdatum.quoted = false; // not used
            wdatum.idents = idents;
            return true;
          }
        default:
          break;
      }
    }
  }
  // Nothing found
  idents = list_make3_impl(T_List, list_make_ptr_cell(makeString(word1)), list_make_ptr_cell(makeString(word2)), list_make_ptr_cell(makeString(word3)));
  cword.idents = idents;
  return false;
}

/**
 * plpgsql_parse_wordtype  The scanner found word%TYPE. word should be
 *       a pre-existing variable name.
 *
 * Returns datatype struct.  Throws error if no match found for word.
 */
export function plpgsql_parse_wordtype(ident: Ptr): PLpgSQL_type {
  let nse: PLpgSQL_nsitem = null;
  // Do a lookup in the current namespace stack
  nse = plpgsql_ns_lookup(plpgsql_ns_top(), false, ident, null, null, null);
  if (nse !== null) {
    switch (nse.itemtype) {
      case PLPGSQL_NSTYPE_VAR:
        return (plpgsql_Datums[nse.itemno] as any as PLpgSQL_var).datatype;
      case PLPGSQL_NSTYPE_REC:
        return (plpgsql_Datums[nse.itemno] as any as PLpgSQL_rec).datatype;
      default:
        break;
    }
  }
  // No match, complain
  throw ereport(21, $c, 1549, 'plpgsql_parse_wordtype')(errcode(67137668), errmsg("variable \"%s\" does not exist", ident));
  return null; // keep compiler quiet
}

/**
 * plpgsql_parse_cwordtype    Same lookup for compositeword%TYPE
 *
 * Here, we allow either a block-qualified variable name, or a reference
 * to a column of some table.  (If we must throw error, we assume that the
 * latter case was intended.)
 */
export function plpgsql_parse_cwordtype(idents: List): PLpgSQL_type {
  let dtype: PLpgSQL_type = null;
  let nse: PLpgSQL_nsitem = null;
  let nnames = [0];
  let relvar: RangeVar = null;
  let fldname: Ptr = null;
  let classOid: Oid = 0;
  let attrtup: HeapTupleData = null;
  let typetup: HeapTupleData = null;
  let attrStruct: FormData_pg_attribute = null;
  let oldCxt: MemoryContextData = null;
  done: {
    dtype = null;
    relvar = null;
    fldname = null;
    attrtup = null;
    typetup = null;
    // Avoid memory leaks in the long-term function context
    oldCxt = MemoryContextSwitchTo(plpgsql_compile_tmp_cxt);
    if (list_length(idents) === 2) {
      // Do a lookup in the current namespace stack
      nse = plpgsql_ns_lookup(plpgsql_ns_top(), false, list_nth_cell(idents, 0).ptr_value.sval, list_nth_cell(idents, 1).ptr_value.sval, null, nnames);
      if (nse !== null && nse.itemtype === PLPGSQL_NSTYPE_VAR) {
        // Block-qualified reference to scalar variable.
        dtype = (plpgsql_Datums[nse.itemno] as any as PLpgSQL_var).datatype;
        break done;
      } else if (nse !== null && nse.itemtype === PLPGSQL_NSTYPE_REC && nnames[0] === 2) {
        // Block-qualified reference to record variable.
        dtype = (plpgsql_Datums[nse.itemno] as any as PLpgSQL_rec).datatype;
        break done;
      }
      // First word could also be a table name
      relvar = makeRangeVar(null, list_nth_cell(idents, 0).ptr_value.sval, -1);
      fldname = list_nth_cell(idents, 1).ptr_value.sval;
    } else {
      // We could check for a block-qualified reference to a field of a
      // record variable, but %TYPE is documented as applying to variables,
      // not fields of variables.  Things would get rather ambiguous if we
      // allowed either interpretation.
      let rvnames: List = null;
      rvnames = list_delete_last(list_copy(idents));
      relvar = makeRangeVarFromNameList(rvnames);
      fldname = list_last_cell(idents).ptr_value.sval;
    }
    // Look up relation name.  Can't lock it - we might not have privileges.
    classOid = RangeVarGetRelidExtended(relvar, 0, 0, null, null);
    // Fetch the named table field and its type
    attrtup = SearchSysCacheAttName(classOid, fldname);
    if (attrtup === null) {
      throw ereport(21, $c, 1638, 'plpgsql_parse_cwordtype')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", fldname, relvar.relname));
    }
    attrStruct = FormData_pg_attribute.of(GETSTRUCT(attrtup));
    typetup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(attrStruct.atttypid));
    if (typetup === null) {
      throw elog(21, $c, 1647, 'plpgsql_parse_cwordtype')("cache lookup failed for type %u", attrStruct.atttypid);
    }
    // Found that - build a compiler type struct in the caller's cxt and
    // return it.  Note that we treat the type as being found-by-OID; no
    // attempt to re-look-up the type name will happen during invalidations.
    MemoryContextSwitchTo(oldCxt);
    dtype = build_datatype(typetup, attrStruct.atttypmod, attrStruct.attcollation, null);
    MemoryContextSwitchTo(plpgsql_compile_tmp_cxt);
  }
  if (attrtup !== null) {
    ReleaseSysCache(attrtup);
  }
  if (typetup !== null) {
    ReleaseSysCache(typetup);
  }
  MemoryContextSwitchTo(oldCxt);
  return dtype;
}

/**
 * plpgsql_parse_wordrowtype    Scanner found word%ROWTYPE.
 *         So word must be a table name.
 */
export function plpgsql_parse_wordrowtype(ident: Ptr): PLpgSQL_type {
  let classOid: Oid = 0;
  let typOid: Oid = 0;
  let typName: TypeName = null;
  let oldCxt: MemoryContextData = null;
  // Avoid memory leaks in long-term function context
  oldCxt = MemoryContextSwitchTo(plpgsql_compile_tmp_cxt);
  // Look up the relation.  Note that because relation rowtypes have the
  // same names as their relations, this could be handled as a type lookup
  // equally well; we use the relation lookup code path only because the
  // errors thrown here have traditionally referred to relations not types.
  // But we'll make a TypeName in case we have to do re-look-up of the type.
  classOid = RelnameGetRelid(ident);
  if (classOid === 0) {
    throw ereport(21, $c, 1696, 'plpgsql_parse_wordrowtype')(errcode(16908420), errmsg("relation \"%s\" does not exist", ident));
  }
  // Some relkinds lack type OIDs
  typOid = get_rel_type_id(classOid);
  if (typOid === 0) {
    throw ereport(21, $c, 1703, 'plpgsql_parse_wordrowtype')(errcode(151027844), errmsg("relation \"%s\" does not have a composite type", ident));
  }
  typName = makeTypeName(ident);
  MemoryContextSwitchTo(oldCxt);
  // Build and return the row type struct
  return plpgsql_build_datatype(typOid, -1, InvalidOid, typName);
}

/**
 * plpgsql_parse_cwordrowtype    Scanner found compositeword%ROWTYPE.
 *     So word must be a namespace qualified table name.
 */
export function plpgsql_parse_cwordrowtype(idents: List): PLpgSQL_type {
  let classOid: Oid = 0;
  let typOid: Oid = 0;
  let relvar: RangeVar = null;
  let typName: TypeName = null;
  let oldCxt: MemoryContextData = null;
  // As above, this is a relation lookup but could be a type lookup if we
  // weren't being backwards-compatible about error wording.
  // Avoid memory leaks in long-term function context
  oldCxt = MemoryContextSwitchTo(plpgsql_compile_tmp_cxt);
  // Look up relation name.  Can't lock it - we might not have privileges.
  relvar = makeRangeVarFromNameList(idents);
  classOid = RangeVarGetRelidExtended(relvar, 0, 0, null, null);
  // Some relkinds lack type OIDs
  typOid = get_rel_type_id(classOid);
  if (typOid === 0) {
    throw ereport(21, $c, 1745, 'plpgsql_parse_cwordrowtype')(errcode(151027844), errmsg("relation \"%s\" does not have a composite type", relvar.relname));
  }
  typName = makeTypeNameFromNameList(idents);
  MemoryContextSwitchTo(oldCxt);
  // Build and return the row type struct
  return plpgsql_build_datatype(typOid, -1, InvalidOid, typName);
}

/**
 * plpgsql_build_variable - build a datum-array entry of a given
 * datatype
 *
 * The returned struct may be a PLpgSQL_var or PLpgSQL_rec
 * depending on the given datatype, and is allocated via
 * palloc.  The struct is automatically added to the current datum
 * array, and optionally to the current namespace.
 */
export function plpgsql_build_variable(refname: Ptr, lineno: number, dtype: PLpgSQL_type, add2namespace: boolean): PLpgSQL_variable {
  let result: PLpgSQL_variable = null;
  switch (dtype.ttype) {
    case PLPGSQL_TTYPE_SCALAR:
      {
        // Ordinary scalar datatype
        let var_: PLpgSQL_var = null;
        var_ = new PLpgSQL_var();
        var_.dtype = PLPGSQL_DTYPE_VAR;
        var_.refname = pstrdup(refname);
        var_.lineno = lineno;
        var_.datatype = dtype;
        // other fields are left as 0, might be changed by caller
        // preset to NULL
        var_.value = 0;
        var_.isnull = true;
        var_.freeval = false;
        plpgsql_adddatum(var_ as any as PLpgSQL_datum);
        if (add2namespace) {
          plpgsql_ns_additem(PLPGSQL_NSTYPE_VAR, var_.dno, refname);
        }
        result = var_ as any as PLpgSQL_variable;
        break;
      }
    case PLPGSQL_TTYPE_REC:
      {
        // Composite type -- build a record variable
        let rec: PLpgSQL_rec = null;
        rec = plpgsql_build_record(refname, lineno, dtype, dtype.typoid, add2namespace);
        result = rec as any as PLpgSQL_variable;
        break;
      }
    case PLPGSQL_TTYPE_PSEUDO:
      throw ereport(21, $c, 1812, 'plpgsql_build_variable')(errcode(1088), errmsg("variable \"%s\" has pseudo-type %s", refname, format_type_be(dtype.typoid)));
      result = null; // keep compiler quiet
      break;
    default:
      throw elog(21, $c, 1819, 'plpgsql_build_variable')("unrecognized ttype: %d", dtype.ttype);
      result = null; // keep compiler quiet
      break;
  }
  return result;
}

/** Build empty named record variable, and optionally add it to namespace */
export function plpgsql_build_record(refname: Ptr, lineno: number, dtype: PLpgSQL_type, rectypeid: Oid, add2namespace: boolean): PLpgSQL_rec {
  let rec: PLpgSQL_rec = null;
  rec = new PLpgSQL_rec();
  rec.dtype = PLPGSQL_DTYPE_REC;
  rec.refname = pstrdup(refname);
  rec.lineno = lineno;
  // other fields are left as 0, might be changed by caller
  rec.datatype = dtype;
  rec.rectypeid = rectypeid;
  rec.firstfield = -1;
  rec.erh = null;
  plpgsql_adddatum(rec as any as PLpgSQL_datum);
  if (add2namespace) {
    plpgsql_ns_additem(PLPGSQL_NSTYPE_REC, rec.dno, rec.refname);
  }
  return rec;
}

/**
 * Build a row-variable data structure given the component variables.
 * Include a rowtupdesc, since we will need to materialize the row result.
 */
export function build_row_from_vars(vars_: Arr<PLpgSQL_variable>, numvars: number): PLpgSQL_row {
  let row: PLpgSQL_row = null;
  let i: number = 0;
  row = new PLpgSQL_row();
  row.dtype = PLPGSQL_DTYPE_ROW;
  row.refname = $("(unnamed row)");
  row.lineno = -1;
  row.rowtupdesc = CreateTemplateTupleDesc(numvars);
  row.nfields = numvars;
  row.fieldnames = newArray(numvars, null);
  row.varnos = numbers(Int32Array, numvars);
  for (i = 0; i < numvars; i++) {
    const var_: PLpgSQL_variable = vars_[i];
    let typoid: Oid = 0;
    let typmod: number = 0;
    let typcoll: Oid = 0;
    // Member vars of a row should never be const
    switch (var_.dtype) {
      case PLPGSQL_DTYPE_VAR:
      case PLPGSQL_DTYPE_PROMISE:
        typoid = (var_ as any as PLpgSQL_var).datatype.typoid;
        typmod = (var_ as any as PLpgSQL_var).datatype.atttypmod;
        typcoll = (var_ as any as PLpgSQL_var).datatype.collation;
        break;
      case PLPGSQL_DTYPE_REC:
        // shouldn't need to revalidate rectypeid already...
        typoid = (var_ as any as PLpgSQL_rec).rectypeid;
        typmod = -1; // don't know typmod, if it's used at all
        typcoll = InvalidOid; // composite types have no collation
        break;
      default:
        throw elog(21, $c, 1899, 'build_row_from_vars')("unrecognized dtype: %d", var_.dtype);
        typoid = InvalidOid; // keep compiler quiet
        typmod = 0;
        typcoll = InvalidOid;
        break;
    }
    row.fieldnames[i] = var_.refname;
    row.varnos[i] = var_.dno;
    TupleDescInitEntry(row.rowtupdesc, toInt16(i + 1), var_.refname, typoid, typmod, 0);
    TupleDescInitEntryCollation(row.rowtupdesc, toInt16(i + 1), typcoll);
  }
  TupleDescFinalize(row.rowtupdesc);
  return row;
}

/**
 * Build a RECFIELD datum for the named field of the specified record variable
 *
 * If there's already such a datum, just return it; we don't need duplicates.
 */
export function plpgsql_build_recfield(rec: PLpgSQL_rec, fldname: Ptr): PLpgSQL_recfield {
  let recfield: PLpgSQL_recfield = null;
  let i: number = 0;
  // search for an existing datum referencing this field
  i = rec.firstfield;
  while (i >= 0) {
    const fld: PLpgSQL_recfield = plpgsql_Datums[i] as any as PLpgSQL_recfield;
    if (strcmp(fld.fieldname, fldname) === 0) {
      return fld;
    }
    i = fld.nextfield;
  }
  // nope, so make a new one
  recfield = new PLpgSQL_recfield();
  recfield.dtype = PLPGSQL_DTYPE_RECFIELD;
  recfield.fieldname = pstrdup(fldname);
  recfield.recparentno = rec.dno;
  recfield.rectupledescid = 1n;
  plpgsql_adddatum(recfield as any as PLpgSQL_datum);
  // now we can link it into the parent's chain
  recfield.nextfield = rec.firstfield;
  rec.firstfield = recfield.dno;
  return recfield;
}

/**
 * plpgsql_build_datatype
 *   Build PLpgSQL_type struct given type OID, typmod, collation,
 *   and type's parsed name.
 *
 * If collation is not InvalidOid then it overrides the type's default
 * collation.  But collation is ignored if the datatype is non-collatable.
 *
 * origtypname is the parsed form of what the user wrote as the type name.
 * It can be NULL if the type could not be a composite type, or if it was
 * identified by OID to begin with (e.g., it's a function argument type).
 * origtypname is in short-lived storage and must be copied if we choose
 * to incorporate it into the function's parse tree.
 */
export function plpgsql_build_datatype(typeOid: Oid, typmod: number, collation: Oid, origtypname: TypeName): PLpgSQL_type {
  let typeTup: HeapTupleData = null;
  let typ: PLpgSQL_type = null;
  typeTup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typeOid));
  if (typeTup === null) {
    throw elog(21, $c, 1984, 'plpgsql_build_datatype')("cache lookup failed for type %u", typeOid);
  }
  typ = build_datatype(typeTup, typmod, collation, origtypname);
  ReleaseSysCache(typeTup);
  return typ;
}

/**
 * Utility subroutine to make a PLpgSQL_type struct given a pg_type entry
 * and additional details (see comments for plpgsql_build_datatype).
 */
export function build_datatype(typeTup: HeapTupleData, typmod: number, collation: Oid, origtypname: TypeName): PLpgSQL_type {
  const typeStruct: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(typeTup));
  let typ: PLpgSQL_type = null;
  if (!typeStruct.typisdefined) {
    throw ereport(21, $c, 2005, 'build_datatype')(errcode(67137668), errmsg("type \"%s\" is only a shell", typeStruct.typname.data));
  }
  typ = new PLpgSQL_type();
  typ.typname = pstrdup(typeStruct.typname.data);
  typ.typoid = typeStruct.oid;
  switch (typeStruct.typtype) {
    case TYPTYPE_BASE:
    case TYPTYPE_ENUM:
    case TYPTYPE_RANGE:
    case TYPTYPE_MULTIRANGE:
      typ.ttype = PLPGSQL_TTYPE_SCALAR;
      break;
    case TYPTYPE_COMPOSITE:
      typ.ttype = PLPGSQL_TTYPE_REC;
      break;
    case TYPTYPE_DOMAIN:
      if (type_is_rowtype(typeStruct.typbasetype)) {
        typ.ttype = PLPGSQL_TTYPE_REC;
      } else {
        typ.ttype = PLPGSQL_TTYPE_SCALAR;
      }
      break;
    case TYPTYPE_PSEUDO:
      if (typ.typoid === RECORDOID) {
        typ.ttype = PLPGSQL_TTYPE_REC;
      } else {
        typ.ttype = PLPGSQL_TTYPE_PSEUDO;
      }
      break;
    default:
      throw elog(21, $c, 2038, 'build_datatype')("unrecognized typtype: %d", typeStruct.typtype);
      break;
  }
  typ.typlen = typeStruct.typlen;
  typ.typbyval = typeStruct.typbyval;
  typ.typtype = typeStruct.typtype;
  typ.collation = typeStruct.typcollation;
  if (collation !== 0 && typ.collation !== 0) {
    typ.collation = collation;
  }
  // Detect if type is true array, or domain thereof
  // NB: this is only used to decide whether to apply expand_array
  if (typeStruct.typtype === TYPTYPE_BASE) {
    // This test should include what get_element_type() checks.  We also
    // disallow non-toastable array types (i.e. oidvector and int2vector).
    typ.typisarray = typeStruct.typelem !== 0 && typeStruct.typsubscript === 6179 && typeStruct.typstorage !== TYPSTORAGE_PLAIN;
  } else if (typeStruct.typtype === TYPTYPE_DOMAIN) {
    // we can short-circuit looking up base types if it's not varlena
    typ.typisarray = typeStruct.typlen === -1 && typeStruct.typstorage !== TYPSTORAGE_PLAIN && get_base_element_type(typeStruct.typbasetype) !== 0;
  } else {
    typ.typisarray = false;
  }
  typ.atttypmod = typmod;
  // If it's a named composite type (or domain over one), find the typcache
  // entry and record the current tupdesc ID, so we can detect changes
  // (including drops).  We don't currently support on-the-fly replacement
  // of non-composite types, else we might want to do this for them too.
  if (typ.ttype === PLPGSQL_TTYPE_REC && typ.typoid !== RECORDOID) {
    let typentry: TypeCacheEntry = null;
    typentry = lookup_type_cache(typ.typoid, TYPECACHE_TUPDESC | TYPECACHE_DOMAIN_BASE_INFO);
    if (typentry.typtype === TYPTYPE_DOMAIN) {
      typentry = lookup_type_cache(typentry.domainBaseType, TYPECACHE_TUPDESC);
    }
    if (typentry.tupDesc === null) {
      throw ereport(21, $c, 2087, 'build_datatype')(errcode(151027844), errmsg("type %s is not composite", format_type_be(typ.typoid)));
    }
    typ.origtypname = copyObjectImpl(origtypname);
    typ.tcache = typentry;
    typ.tupdesc_id = typentry.tupDesc_identifier;
  } else {
    typ.origtypname = null;
    typ.tcache = null;
    typ.tupdesc_id = 0n;
  }
  return typ;
}

/** Build an array type for the element type specified as argument. */
export function plpgsql_build_datatype_arrayof(dtype: PLpgSQL_type): PLpgSQL_type {
  let array_typeid: Oid = 0;
  // If it's already an array type, use it as-is: Postgres doesn't do nested
  // arrays.
  if (dtype.typisarray) {
    return dtype;
  }
  array_typeid = get_array_type(dtype.typoid);
  if (array_typeid === 0) {
    throw ereport(21, $c, 2123, 'plpgsql_build_datatype_arrayof')(errcode(67137668), errmsg("could not find array type for data type %s", format_type_be(dtype.typoid)));
  }
  // Note we inherit typmod and collation, if any, from the element type
  return plpgsql_build_datatype(array_typeid, dtype.atttypmod, dtype.collation, null);
}

/**
 * plpgsql_recognize_err_condition
 *   Check condition name and translate it to SQLSTATE.
 *
 * Note: there are some cases where the same condition name has multiple
 * entries in the table.  We arbitrarily return the first match.
 */
export function plpgsql_recognize_err_condition(condname: Ptr, allow_sqlstate: boolean): number {
  let i: number = 0;
  if (allow_sqlstate) {
    if (strlen(condname) === 5 && strspn(condname, $("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ")) === 5) {
      return (condname.$m.i8[condname.$o] - 48 /* '0' */ & 0x3f) + ((condname.$m.i8[condname.$o + 1] - 48 /* '0' */ & 0x3f) << 6) + ((condname.$m.i8[condname.$o + 2] - 48 /* '0' */ & 0x3f) << 12) + ((condname.$m.i8[condname.$o + 3] - 48 /* '0' */ & 0x3f) << 18) + ((condname.$m.i8[condname.$o + 4] - 48 /* '0' */ & 0x3f) << 24);
    }
  }
  for (i = 0; exception_label_map[i].label !== null; i++) {
    if (strcmp(condname, exception_label_map[i].label) === 0) {
      return exception_label_map[i].sqlerrstate;
    }
  }
  throw ereport(21, $c, 2162, 'plpgsql_recognize_err_condition')(errcode(67137668), errmsg("unrecognized exception condition \"%s\"", condname));
  return 0; // keep compiler quiet
}

/**
 * plpgsql_parse_err_condition
 *   Generate PLpgSQL_condition entry(s) for an exception condition name
 *
 * This has to be able to return a list because there are some duplicate
 * names in the table of error code names.
 */
export function plpgsql_parse_err_condition(condname: Ptr): PLpgSQL_condition {
  let i: number = 0;
  let new_: PLpgSQL_condition = null;
  let prev: PLpgSQL_condition = null;
  // XXX Eventually we will want to look for user-defined exception names
  // here.
  if (strcmp(condname, $("others")) === 0) {
    new_ = new PLpgSQL_condition();
    new_.sqlerrstate = PLPGSQL_OTHERS;
    new_.condname = condname;
    new_.next = null;
    return new_;
  }
  prev = null;
  for (i = 0; exception_label_map[i].label !== null; i++) {
    if (strcmp(condname, exception_label_map[i].label) === 0) {
      new_ = new PLpgSQL_condition();
      new_.sqlerrstate = exception_label_map[i].sqlerrstate;
      new_.condname = condname;
      new_.next = prev;
      prev = new_;
    }
  }
  if (prev === null) {
    throw ereport(21, $c, 2211, 'plpgsql_parse_err_condition')(errcode(67137668), errmsg("unrecognized exception condition \"%s\"", condname));
  }
  return prev;
}

/** plpgsql_start_datums      Initialize datum list at compile startup. */
export function plpgsql_start_datums(): void {
  datums_alloc = 128;
  plpgsql_nDatums = 0;
  // This is short-lived, so needn't allocate in function's cxt
  plpgsql_Datums = newArray(datums_alloc, null);
  // datums_last tracks what's been seen by plpgsql_add_initdatums()
  datums_last = 0;
}

/**
 * plpgsql_adddatum      Add a variable, record or row
 *         to the compiler's datum list.
 */
export function plpgsql_adddatum(newdatum: PLpgSQL_datum): void {
  if (plpgsql_nDatums === datums_alloc) {
    datums_alloc = datums_alloc * 2;
    plpgsql_Datums = reallocArr(plpgsql_Datums, "ptr", 8 * datums_alloc);
  }
  newdatum.dno = plpgsql_nDatums;
  plpgsql_Datums[plpgsql_nDatums++] = newdatum;
}

/** plpgsql_finish_datums  Copy completed datum info into function struct. */
export function plpgsql_finish_datums(function_: PLpgSQL_function): void {
  let copiable_size: number = 0;
  let i: number = 0;
  function_.ndatums = plpgsql_nDatums;
  function_.datums = newArray(plpgsql_nDatums, null);
  for (i = 0; i < plpgsql_nDatums; i++) {
    function_.datums[i] = plpgsql_Datums[i];
    // This must agree with copy_plpgsql_datums on what is copiable
    switch (function_.datums[i].dtype) {
      case PLPGSQL_DTYPE_VAR:
      case PLPGSQL_DTYPE_PROMISE:
        copiable_size += 72;
        break;
      case PLPGSQL_DTYPE_REC:
        copiable_size += 56;
        break;
      default:
        break;
    }
  }
  function_.copiable_size = copiable_size;
}

/**
 * plpgsql_add_initdatums    Make an array of the datum numbers of
 *         all the initializable datums created since the last call
 *         to this function.
 *
 * If varnos is NULL, we just forget any datum entries created since the
 * last call.
 *
 * This is used around a DECLARE section to create a list of the datums
 * that have to be initialized at block entry.  Note that datums can also
 * be created elsewhere than DECLARE, eg by a FOR-loop, but it is then
 * the responsibility of special-purpose code to initialize them.
 */
export function plpgsql_add_initdatums(varnos: Arr<Arr<number>>): number {
  let i: number = 0;
  let n: number = 0;
  // The set of dtypes recognized here must match what exec_stmt_block()
  // cares about (re)initializing at block entry.
  for (i = datums_last; i < plpgsql_nDatums; i++) {
    switch (plpgsql_Datums[i].dtype) {
      case PLPGSQL_DTYPE_VAR:
      case PLPGSQL_DTYPE_REC:
        n++;
        break;
      default:
        break;
    }
  }
  if (varnos !== null) {
    if (n > 0) {
      varnos[0] = numbers(Int32Array, n);
      n = 0;
      for (i = datums_last; i < plpgsql_nDatums; i++) {
        switch (plpgsql_Datums[i].dtype) {
          case PLPGSQL_DTYPE_VAR:
          case PLPGSQL_DTYPE_REC:
            varnos[0][n++] = plpgsql_Datums[i].dno;
            break;
          default:
            break;
        }
      }
    } else {
      varnos[0] = null;
    }
  }
  datums_last = plpgsql_nDatums;
  return n;
}
