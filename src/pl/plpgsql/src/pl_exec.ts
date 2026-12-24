// pl_exec.c    - Executor for the PL/pgSQL
//       procedural language
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/pl/plpgsql/src/pl_exec.c
import { detoast_external_attr } from '../../../backend/access/common/detoast.ts';
import { DatumGetHeapTupleHeader, heap_datum_check, heap_datum_update_type, heap_deform_tuple, heap_form_tuple } from '../../../backend/access/common/heaptuple.ts';
import { convert_tuples_by_position, execute_attr_map_tuple } from '../../../backend/access/common/tupconvert.ts';
import { CreateTupleDescCopy, DecrTupleDescRefCount } from '../../../backend/access/common/tupdesc.ts';
import { BeginInternalSubTransaction, CommandCounterIncrement, GetCurrentSubTransactionId, ReleaseCurrentSubTransaction, RollbackAndReleaseCurrentSubTransaction } from '../../../backend/access/transam/xact.ts';
import { ExecInitExpr, ExecInitExprWithParams, ExprEvalPushStep } from '../../../backend/executor/execExpr.ts';
import { BlessTupleDesc } from '../../../backend/executor/execTuples.ts';
import { CreateExecutorState, CreateExprContext, FreeExecutorState, FreeExprContext } from '../../../backend/executor/execUtils.ts';
import { SPI_commit, SPI_commit_and_chain, SPI_copytuple, SPI_cursor_close, SPI_cursor_fetch, SPI_cursor_find, SPI_cursor_open_with_paramlist, SPI_cursor_parse_open, SPI_datumTransfer, SPI_execute_extended, SPI_execute_plan_extended, SPI_execute_plan_with_paramlist, SPI_freetuptable, SPI_getbinval, SPI_keepplan, SPI_palloc, SPI_plan_get_cached_plan, SPI_plan_get_plan_sources, SPI_prepare_extended, SPI_processed, SPI_register_trigger_data, SPI_result, SPI_result_code_string, SPI_returntuple, SPI_rollback, SPI_rollback_and_chain, SPI_scroll_cursor_fetch, SPI_scroll_cursor_move, SPI_tuptable } from '../../../backend/executor/spi.ts';
import { SetTuplestoreDestReceiverParams } from '../../../backend/executor/tstoreReceiver.ts';
import { bms_is_member, bms_next_member } from '../../../backend/nodes/bitmapset.ts';
import { list_make2_impl } from '../../../backend/nodes/list.ts';
import { exprType, exprTypmod, expression_tree_walker_impl } from '../../../backend/nodes/nodeFuncs.ts';
import { makeParamList } from '../../../backend/nodes/params.ts';
import { contain_mutable_functions } from '../../../backend/optimizer/util/clauses.ts';
import { coerce_to_target_type } from '../../../backend/parser/parse_coerce.ts';
import { typenameTypeIdAndMod } from '../../../backend/parser/parse_type.ts';
import { MyProc } from '../../../backend/storage/lmgr/proc.ts';
import { GetCommandTagName } from '../../../backend/tcop/cmdtag.ts';
import { CreateDestReceiver } from '../../../backend/tcop/dest.ts';
import { EnsurePortalSnapshotExists } from '../../../backend/tcop/pquery.ts';
import { expand_array } from '../../../backend/utils/adt/array_expanded.ts';
import { array_create_iterator, array_iterate, construct_md_array } from '../../../backend/utils/adt/arrayfuncs.ts';
import { datumCopy, datumTransfer } from '../../../backend/utils/adt/datum.ts';
import { domain_check } from '../../../backend/utils/adt/domains.ts';
import { DatumGetEOHP, DeleteExpandedObject, EOH_flatten_into, EOH_get_flat_size, MakeExpandedObjectReadOnlyInternal, TransferExpandedObject } from '../../../backend/utils/adt/expandeddatum.ts';
import { deconstruct_expanded_record, expanded_record_get_tuple, expanded_record_lookup_field, expanded_record_set_field_internal, expanded_record_set_fields, expanded_record_set_tuple, make_expanded_record_from_exprecord, make_expanded_record_from_tupdesc, make_expanded_record_from_typeid } from '../../../backend/utils/adt/expandedrecord.ts';
import { format_type_be } from '../../../backend/utils/adt/format_type.ts';
import { namein } from '../../../backend/utils/adt/name.ts';
import { cstring_to_text, text_to_cstring } from '../../../backend/utils/adt/varlena.ts';
import { getTypeOutputInfo, get_element_type, get_func_support, get_namespace_name, get_typcollation, get_typlenbyval, get_typsubscript, type_is_rowtype } from '../../../backend/utils/cache/lsyscache.ts';
import { CachedPlanAllowsSimpleValidityCheck, CachedPlanIsSimplyValid, FreeCachedExpression, GetCachedExpression, ReleaseAllPlanCacheRefsInOwner, ReleaseCachedPlan } from '../../../backend/utils/cache/plancache.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../../../backend/utils/cache/syscache.ts';
import { lookup_rowtype_tupdesc, lookup_type_cache } from '../../../backend/utils/cache/typcache.ts';
import { CopyErrorData, FlushErrorState, GetErrorContextStack, ReThrowError, err_generic_string, errcode, errcontext_msg, errdetail, errdetail_internal, errhint, errmsg, errmsg_internal, errmsg_plural, error_context_stack, errposition, geterrposition, internalerrposition, internalerrquery, set_error_context_stack, unpack_sql_state } from '../../../backend/utils/error/elog.ts';
import { DirectFunctionCall1Coll, OidFunctionCall1Coll, OidOutputFunctionCall, pg_detoast_datum_copy } from '../../../backend/utils/fmgr/fmgr.ts';
import { get_call_result_type, get_func_arg_info } from '../../../backend/utils/fmgr/funcapi.ts';
import { work_mem } from '../../../backend/utils/init/globals.ts';
import { appendStringInfoStringQuoted } from '../../../backend/utils/mb/stringinfo_mb.ts';
import { CurrentMemoryContext, MemoryContextDeleteChildren, MemoryContextGetParent, MemoryContextReset, MemoryContextSetParent, MemoryContextStrdup, TopTransactionContext } from '../../../backend/utils/mmgr/mcxt.ts';
import { PinPortal, UnpinPortal } from '../../../backend/utils/mmgr/portalmem.ts';
import { CurrentResourceOwner, ResourceOwnerCreate, TopTransactionResourceOwner, set_CurrentResourceOwner } from '../../../backend/utils/resowner/resowner.ts';
import { tuplestore_begin_heap, tuplestore_puttuple, tuplestore_putvalues, tuplestore_tuple_count } from '../../../backend/utils/sort/tuplestore.ts';
import { GetTransactionSnapshot, PopActiveSnapshot, PushActiveSnapshot } from '../../../backend/utils/time/snapmgr.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../../common/stringinfo.ts';
import { HeapTupleData } from '../../../include/access/htup.ts';
import { HeapTupleHeaderData } from '../../../include/access/htup_details.ts';
import { HeapTupleHeaderGetDatumLength, HeapTupleHeaderGetTypMod, HeapTupleHeaderGetTypeId, HeapTupleHeaderIsVersionedDatum } from '../../../include/access/htup_details.inline.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { SUBXACT_EVENT_ABORT_SUB, SUBXACT_EVENT_COMMIT_SUB, XACT_EVENT_ABORT, XACT_EVENT_COMMIT, XACT_EVENT_PARALLEL_ABORT, XACT_EVENT_PARALLEL_COMMIT, XACT_EVENT_PREPARE } from '../../../include/access/xact.ts';
import { PG_INT32_MAX, PG_INT32_MIN } from '../../../include/c.ts';
import { ATTRIBUTE_GENERATED_STORED } from '../../../include/catalog/pg_attribute_d.ts';
import { PROARGMODE_INOUT, PROARGMODE_OUT, PROKIND_PROCEDURE } from '../../../include/catalog/pg_proc_d.ts';
import { BOOLOID, INT4OID, INT8OID, INTERNALOID, OIDOID, RECORDOID, TEXTOID, TYPTYPE_DOMAIN, UNKNOWNOID, VOIDOID } from '../../../include/catalog/pg_type_d.ts';
import { PROCOID } from '../../../include/catalog/syscache_ids.ts';
import { EEOP_PARAM_CALLBACK, ExprEvalStep } from '../../../include/executor/execExpr.ts';
import { ExecEvalExpr } from '../../../include/executor/executor.inline.ts';
import { SPIExecuteOptions, SPIParseOpenOptions, SPIPrepareOptions, SPI_ERROR_COPY, SPI_ERROR_TRANSACTION, SPI_OK_CURSOR, SPI_OK_DELETE, SPI_OK_DELETE_RETURNING, SPI_OK_INSERT, SPI_OK_INSERT_RETURNING, SPI_OK_MERGE, SPI_OK_MERGE_RETURNING, SPI_OK_REWRITTEN, SPI_OK_SELECT, SPI_OK_SELINTO, SPI_OK_UPDATE, SPI_OK_UPDATE_RETURNING, SPI_OK_UTILITY } from '../../../include/executor/spi.ts';
import { TYPEFUNC_COMPOSITE, TYPEFUNC_COMPOSITE_DOMAIN, TYPEFUNC_RECORD } from '../../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../../include/funcapi.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { SFRM_Materialize, SFRM_Materialize_Random } from '../../../include/nodes/execnodes.ts';
import { CMD_SELECT, T_CallStmt, T_CaseTestExpr, T_CoerceViaIO, T_Const, T_FuncExpr, T_Gather, T_List, T_Material, T_OpExpr, T_Param, T_Query, T_RelabelType, T_Result, T_ReturnSetInfo, T_SubscriptingRef, T_SupportRequestModifyInPlace } from '../../../include/nodes/nodes.ts';
import { PARAM_FLAG_CONST } from '../../../include/nodes/params.ts';
import { CURSOR_OPT_NO_SCROLL, CURSOR_OPT_PARALLEL_OK } from '../../../include/nodes/parsenodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_head, list_length, list_make_ptr_cell, list_nth, list_nth_cell, lnext } from '../../../include/nodes/pg_list.inline.ts';
import { COERCE_IMPLICIT_CAST, COERCION_ASSIGNMENT, COERCION_PLPGSQL, CaseTestExpr, CoerceViaIO, PARAM_EXTERN } from '../../../include/nodes/primnodes.ts';
import { SupportRequestModifyInPlace } from '../../../include/nodes/supportnodes.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ItemPointerSetInvalid } from '../../../include/storage/itemptr.inline.ts';
import { InvalidLocalTransactionId } from '../../../include/storage/lock.ts';
import { CMDTAG_DELETE, CMDTAG_INSERT, CMDTAG_MERGE, CMDTAG_UPDATE } from '../../../include/tcop/cmdtag.ts';
import { DestTuplestore } from '../../../include/tcop/dest.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { ERROR, ErrorContextCallback, WARNING } from '../../../include/utils/elog.ts';
import { ERRCODE_ASSERT_FAILURE, ERRCODE_QUERY_CANCELED, ERRCODE_RAISE_EXCEPTION } from '../../../include/utils/errcodes.ts';
import { ER_FLAG_FVALUE_VALID } from '../../../include/utils/expandedrecord.ts';
import { ExpandedRecordGetDatum, expanded_record_get_field, expanded_record_get_tupdesc } from '../../../include/utils/expandedrecord.inline.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER } from '../../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { INVALID_TUPLEDESC_IDENTIFIER, TYPECACHE_DOMAIN_BASE_INFO, TYPECACHE_TUPDESC } from '../../../include/utils/typcache.ts';
import { plpgsql_build_datatype, plpgsql_parser_setup, plpgsql_recognize_err_condition } from './pl_comp.ts';
import { plpgsql_stmt_typename } from './pl_funcs.ts';
import { plpgsql_check_asserts, plpgsql_extra_errors, plpgsql_extra_warnings, plpgsql_plugin_ptr } from './pl_handler.ts';
import { PLPGSQL_DTYPE_PROMISE, PLPGSQL_DTYPE_REC, PLPGSQL_DTYPE_RECFIELD, PLPGSQL_DTYPE_ROW, PLPGSQL_DTYPE_VAR, PLPGSQL_GETDIAG_COLUMN_NAME, PLPGSQL_GETDIAG_CONSTRAINT_NAME, PLPGSQL_GETDIAG_CONTEXT, PLPGSQL_GETDIAG_DATATYPE_NAME, PLPGSQL_GETDIAG_ERROR_CONTEXT, PLPGSQL_GETDIAG_ERROR_DETAIL, PLPGSQL_GETDIAG_ERROR_HINT, PLPGSQL_GETDIAG_MESSAGE_TEXT, PLPGSQL_GETDIAG_RETURNED_SQLSTATE, PLPGSQL_GETDIAG_ROUTINE_OID, PLPGSQL_GETDIAG_ROW_COUNT, PLPGSQL_GETDIAG_SCHEMA_NAME, PLPGSQL_GETDIAG_TABLE_NAME, PLPGSQL_OTHERS, PLPGSQL_PROMISE_NONE, PLPGSQL_PROMISE_TG_ARGV, PLPGSQL_PROMISE_TG_EVENT, PLPGSQL_PROMISE_TG_LEVEL, PLPGSQL_PROMISE_TG_NAME, PLPGSQL_PROMISE_TG_NARGS, PLPGSQL_PROMISE_TG_OP, PLPGSQL_PROMISE_TG_RELID, PLPGSQL_PROMISE_TG_TABLE_NAME, PLPGSQL_PROMISE_TG_TABLE_SCHEMA, PLPGSQL_PROMISE_TG_TAG, PLPGSQL_PROMISE_TG_WHEN, PLPGSQL_RAISEOPTION_COLUMN, PLPGSQL_RAISEOPTION_CONSTRAINT, PLPGSQL_RAISEOPTION_DATATYPE, PLPGSQL_RAISEOPTION_DETAIL, PLPGSQL_RAISEOPTION_ERRCODE, PLPGSQL_RAISEOPTION_HINT, PLPGSQL_RAISEOPTION_MESSAGE, PLPGSQL_RAISEOPTION_SCHEMA, PLPGSQL_RAISEOPTION_TABLE, PLPGSQL_RC_CONTINUE, PLPGSQL_RC_EXIT, PLPGSQL_RC_OK, PLPGSQL_RC_RETURN, PLPGSQL_RWOPT_INPLACE, PLPGSQL_RWOPT_NOPE, PLPGSQL_RWOPT_TRANSFER, PLPGSQL_RWOPT_UNKNOWN, PLPGSQL_STMT_ASSERT, PLPGSQL_STMT_ASSIGN, PLPGSQL_STMT_BLOCK, PLPGSQL_STMT_CALL, PLPGSQL_STMT_CASE, PLPGSQL_STMT_CLOSE, PLPGSQL_STMT_COMMIT, PLPGSQL_STMT_DYNEXECUTE, PLPGSQL_STMT_DYNFORS, PLPGSQL_STMT_EXECSQL, PLPGSQL_STMT_EXIT, PLPGSQL_STMT_FETCH, PLPGSQL_STMT_FORC, PLPGSQL_STMT_FOREACH_A, PLPGSQL_STMT_FORI, PLPGSQL_STMT_FORS, PLPGSQL_STMT_GETDIAG, PLPGSQL_STMT_IF, PLPGSQL_STMT_LOOP, PLPGSQL_STMT_OPEN, PLPGSQL_STMT_PERFORM, PLPGSQL_STMT_RAISE, PLPGSQL_STMT_RETURN, PLPGSQL_STMT_RETURN_NEXT, PLPGSQL_STMT_RETURN_QUERY, PLPGSQL_STMT_ROLLBACK, PLPGSQL_STMT_WHILE, PLPGSQL_XCHECK_STRICTMULTIASSIGNMENT, PLPGSQL_XCHECK_TOOMANYROWS, PLpgSQL_datum, PLpgSQL_execstate, PLpgSQL_rec, PLpgSQL_row, PLpgSQL_stmt_execsql, PLpgSQL_var } from './plpgsql.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, arrAt, asObj, bare, copyAs, elemAt, fillAs, makeNode, memOf, newArray, numbers, offOf, ptrTo, sizeof, subArr } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetInt32, DatumGetPointer, Int16GetDatum, Int32GetDatum, ObjectIdGetDatum, UInt64GetDatum, VARATT_IS_EXTERNAL_EXPANDED, VARATT_IS_EXTERNAL_EXPANDED_RO, VARATT_IS_EXTERNAL_EXPANDED_RW, VARATT_IS_EXTERNAL_NON_EXPANDED } from '../../../runtime/datum.ts';
import { catchError, elog, ereport, tryEnd, tryStart } from '../../../runtime/error.ts';
import { hash_create, hash_search } from '../../../runtime/hash.ts';
import { strcmp } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, MemoryContextAlloc, palloc, pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { ArrayIteratorData } from '../../../backend/utils/adt/arrayfuncs.ts';
import type { TupleConversionMap } from '../../../include/access/tupconvert.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { SubXactEvent, XactEvent } from '../../../include/access/xact.ts';
import type { LocalTransactionId, SubTransactionId } from '../../../include/c.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { EventTriggerData } from '../../../include/commands/event_trigger.ts';
import type { TriggerData } from '../../../include/commands/trigger.ts';
import type { SPITupleTable } from '../../../include/executor/spi.ts';
import type { _SPI_plan } from '../../../include/executor/spi_priv.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { EState, ExprContext, ExprState, ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { ParamExternData, ParamListInfoData } from '../../../include/nodes/params.ts';
import type { CallStmt, Query } from '../../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Plan, PlannedStmt } from '../../../include/nodes/plannodes.ts';
import type { Expr, FuncExpr, OpExpr, Param, RelabelType, SubscriptingRef } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { DestReceiver } from '../../../include/tcop/dest.ts';
import type { ErrorData } from '../../../include/utils/elog.ts';
import type { ExpandedRecordFieldInfo, ExpandedRecordHeader } from '../../../include/utils/expandedrecord.ts';
import type { CachedExpression, CachedPlan, CachedPlanSource } from '../../../include/utils/plancache.ts';
import type { PortalData } from '../../../include/utils/portal.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';
import type { PLpgSQL_case_when, PLpgSQL_condition, PLpgSQL_diag_item, PLpgSQL_exception, PLpgSQL_expr, PLpgSQL_function, PLpgSQL_if_elsif, PLpgSQL_raise_option, PLpgSQL_recfield, PLpgSQL_stmt, PLpgSQL_stmt_assert, PLpgSQL_stmt_assign, PLpgSQL_stmt_block, PLpgSQL_stmt_call, PLpgSQL_stmt_case, PLpgSQL_stmt_close, PLpgSQL_stmt_commit, PLpgSQL_stmt_dynexecute, PLpgSQL_stmt_dynfors, PLpgSQL_stmt_exit, PLpgSQL_stmt_fetch, PLpgSQL_stmt_forc, PLpgSQL_stmt_foreach_a, PLpgSQL_stmt_fori, PLpgSQL_stmt_forq, PLpgSQL_stmt_fors, PLpgSQL_stmt_getdiag, PLpgSQL_stmt_if, PLpgSQL_stmt_loop, PLpgSQL_stmt_open, PLpgSQL_stmt_perform, PLpgSQL_stmt_raise, PLpgSQL_stmt_return, PLpgSQL_stmt_return_next, PLpgSQL_stmt_return_query, PLpgSQL_stmt_rollback, PLpgSQL_stmt_while, PLpgSQL_type, PLpgSQL_variable } from './plpgsql.ts';
import type { HTAB } from '../../../runtime/hash.ts';

/**
 * All plpgsql function executions within a single transaction share the same
 * executor EState for evaluating "simple" expressions.  Each function call
 * creates its own "eval_econtext" ExprContext within this estate for
 * per-evaluation workspace.  eval_econtext is freed at normal function exit,
 * and the EState is freed at transaction end (in case of error, we assume
 * that the abort mechanisms clean it all up).  Furthermore, any exception
 * block within a function has to have its own eval_econtext separate from
 * the containing function's, so that we can clean up ExprContext callbacks
 * properly at subtransaction exit.  We maintain a stack that tracks the
 * individual econtexts so that we can clean up correctly at subxact exit.
 *
 * This arrangement is a bit tedious to maintain, but it's worth the trouble
 * so that we don't have to re-prepare simple expressions on each trip through
 * a function.  (We assume the case to optimize is many repetitions of a
 * function within a transaction.)
 *
 * However, there's no value in trying to amortize simple expression setup
 * across multiple executions of a DO block (inline code block), since there
 * can never be any.  If we use the shared EState for a DO block, the expr
 * state trees are effectively leaked till end of transaction, and that can
 * add up if the user keeps on submitting DO blocks.  Therefore, each DO block
 * has its own simple-expression EState, which is cleaned up at exit from
 * plpgsql_inline_handler().  DO blocks still use the simple_econtext_stack,
 * though, so that subxact abort cleanup does the right thing.
 *
 * (However, if a DO block executes COMMIT or ROLLBACK, then exec_stmt_commit
 * or exec_stmt_rollback will unlink it from the DO's simple-expression EState
 * and create a new shared EState that will be used thenceforth.  The original
 * EState will be cleaned up when we get back to plpgsql_inline_handler.  This
 * is a bit ugly, but it isn't worth doing better, since scenarios like this
 * can't result in indefinite accumulation of state trees.)
 */
export class SimpleEcontextStackEntry extends Struct {
  /** a stacked econtext */
  stack_econtext: ExprContext = null;
  /** ID for current subxact */
  xact_subxid: SubTransactionId = 0;
  /** next stack entry up */
  next: SimpleEcontextStackEntry = null;
  $copy(s: any): void { this.stack_econtext = s.stack_econtext; this.xact_subxid = s.xact_subxid; this.next = s.next; }
  $clear(): void { this.stack_econtext = null; this.xact_subxid = 0; this.next = null; }
  static at(p: SimpleEcontextStackEntry, i: number): SimpleEcontextStackEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["stack_econtext", 0, "ptr", 0], ["xact_subxid", 8, "u32", 0], ["next", 16, "ptr", 0]];
}

/**
 * We use two session-wide hash tables for caching cast information.
 *
 * cast_expr_hash entries (of type plpgsql_CastExprHashEntry) hold compiled
 * expression trees for casts.  These survive for the life of the session and
 * are shared across all PL/pgSQL functions and DO blocks.  At some point it
 * might be worth invalidating them after pg_cast changes, but for the moment
 * we don't bother.
 *
 * There is a separate hash table shared_cast_hash (with entries of type
 * plpgsql_CastHashEntry) containing evaluation state trees for these
 * expressions, which are managed in the same way as simple expressions
 * (i.e., we assume cast expressions are always simple).
 *
 * As with simple expressions, DO blocks don't use the shared_cast_hash table
 * but must have their own evaluation state trees.  This isn't ideal, but we
 * don't want to deal with multiple simple_eval_estates within a DO block.
 */
export class plpgsql_CastHashKey extends Struct {
  /** source type for cast */
  srctype: Oid = 0;
  /** destination type for cast */
  dsttype: Oid = 0;
  /** source typmod for cast */
  srctypmod: number = 0;
  /** destination typmod for cast */
  dsttypmod: number = 0;
  $copy(s: any): void { this.srctype = s.srctype; this.dsttype = s.dsttype; this.srctypmod = s.srctypmod; this.dsttypmod = s.dsttypmod; }
  $clear(): void { this.srctype = 0; this.dsttype = 0; this.srctypmod = 0; this.dsttypmod = 0; }
  static at(p: plpgsql_CastHashKey, i: number): plpgsql_CastHashKey { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["srctype", 0, "u32", 0], ["dsttype", 4, "u32", 0], ["srctypmod", 8, "i32", 0], ["dsttypmod", 12, "i32", 0]];
}

export class plpgsql_CastExprHashEntry extends bare(plpgsql_CastHashKey) {
  /** cast expression, or NULL if no-op cast */
  cast_expr: Expr = null;
  /** cached expression backing the above */
  cast_cexpr: CachedExpression = null;
  constructor() { super(); this.srctype = 0; this.dsttype = 0; this.srctypmod = 0; this.dsttypmod = 0; }
  $copy(s: any): void { super.$copy(s); this.cast_expr = s.cast_expr; this.cast_cexpr = s.cast_cexpr; }
  $clear(): void { super.$clear(); this.cast_expr = null; this.cast_cexpr = null; }
  static at(p: plpgsql_CastExprHashEntry, i: number): plpgsql_CastExprHashEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["cast_expr", 16, "ptr", 0], ["cast_cexpr", 24, "ptr", 0]];
}

export class plpgsql_CastHashEntry extends bare(plpgsql_CastHashKey) {
  /** link to matching expr entry */
  cast_centry: plpgsql_CastExprHashEntry = null;
  /** expression's eval tree */
  cast_exprstate: ExprState = null;
  /** true while we're executing eval tree */
  cast_in_use: boolean = false;
  cast_lxid: LocalTransactionId = 0;
  constructor() { super(); this.srctype = 0; this.dsttype = 0; this.srctypmod = 0; this.dsttypmod = 0; }
  $copy(s: any): void { super.$copy(s); this.cast_centry = s.cast_centry; this.cast_exprstate = s.cast_exprstate; this.cast_in_use = s.cast_in_use; this.cast_lxid = s.cast_lxid; }
  $clear(): void { super.$clear(); this.cast_centry = null; this.cast_exprstate = null; this.cast_in_use = false; this.cast_lxid = 0; }
  static at(p: plpgsql_CastHashEntry, i: number): plpgsql_CastHashEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["cast_centry", 16, "ptr", 0], ["cast_exprstate", 24, "ptr", 0], ["cast_in_use", 32, "bool", 0], ["cast_lxid", 36, "u32", 0]];
}

/** State struct for count_param_references */
export class count_param_references_context extends Struct {
  paramid: number = 0;
  count: number = 0;
  last_param: Param = null;
  $copy(s: any): void { this.paramid = s.paramid; this.count = s.count; this.last_param = s.last_param; }
  $clear(): void { this.paramid = 0; this.count = 0; this.last_param = null; }
  static at(p: count_param_references_context, i: number): count_param_references_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["paramid", 0, "i32", 0], ["count", 4, "i32", 0], ["last_param", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'pl_exec.c';

// All plpgsql function executions within a single transaction share the same
// executor EState for evaluating "simple" expressions.  Each function call
// creates its own "eval_econtext" ExprContext within this estate for
// per-evaluation workspace.  eval_econtext is freed at normal function exit,
// and the EState is freed at transaction end (in case of error, we assume
// that the abort mechanisms clean it all up).  Furthermore, any exception
// block within a function has to have its own eval_econtext separate from
// the containing function's, so that we can clean up ExprContext callbacks
// properly at subtransaction exit.  We maintain a stack that tracks the
// individual econtexts so that we can clean up correctly at subxact exit.
//
// This arrangement is a bit tedious to maintain, but it's worth the trouble
// so that we don't have to re-prepare simple expressions on each trip through
// a function.  (We assume the case to optimize is many repetitions of a
// function within a transaction.)
//
// However, there's no value in trying to amortize simple expression setup
// across multiple executions of a DO block (inline code block), since there
// can never be any.  If we use the shared EState for a DO block, the expr
// state trees are effectively leaked till end of transaction, and that can
// add up if the user keeps on submitting DO blocks.  Therefore, each DO block
// has its own simple-expression EState, which is cleaned up at exit from
// plpgsql_inline_handler().  DO blocks still use the simple_econtext_stack,
// though, so that subxact abort cleanup does the right thing.
//
// (However, if a DO block executes COMMIT or ROLLBACK, then exec_stmt_commit
// or exec_stmt_rollback will unlink it from the DO's simple-expression EState
// and create a new shared EState that will be used thenceforth.  The original
// EState will be cleaned up when we get back to plpgsql_inline_handler.  This
// is a bit ugly, but it isn't worth doing better, since scenarios like this
// can't result in indefinite accumulation of state trees.)
// a stacked econtext
// ID for current subxact
// next stack entry up
export let shared_simple_eval_estate: EState = null;
export function set_shared_simple_eval_estate(v: EState): EState { return (shared_simple_eval_estate = v); }

export let simple_econtext_stack: SimpleEcontextStackEntry = null;
export function set_simple_econtext_stack(v: SimpleEcontextStackEntry): SimpleEcontextStackEntry { return (simple_econtext_stack = v); }

// In addition to the shared simple-eval EState, we have a shared resource
// owner that holds refcounts on the CachedPlans for any "simple" expressions
// we have evaluated in the current transaction.  This allows us to avoid
// continually grabbing and releasing a plan refcount when a simple expression
// is used over and over.  (DO blocks use their own resowner, in exactly the
// same way described above for shared_simple_eval_estate.)
export let shared_simple_eval_resowner: ResourceOwnerData = null;
export function set_shared_simple_eval_resowner(v: ResourceOwnerData): ResourceOwnerData { return (shared_simple_eval_resowner = v); }

// Memory management within a plpgsql function generally works with three
// contexts:
//
// 1. Function-call-lifespan data, such as variable values, is kept in the
// "main" context, a/k/a the "SPI Proc" context established by SPI_connect().
// This is usually the CurrentMemoryContext while running code in this module
// (which is not good, because careless coding can easily cause
// function-lifespan memory leaks, but we live with it for now).
//
// 2. Some statement-execution routines need statement-lifespan workspace.
// A suitable context is created on-demand by get_stmt_mcontext(), and must
// be reset at the end of the requesting routine.  Error recovery will clean
// it up automatically.  Nested statements requiring statement-lifespan
// workspace will result in a stack of such contexts, see push_stmt_mcontext().
//
// 3. We use the eval_econtext's per-tuple memory context for expression
// evaluation, and as a general-purpose workspace for short-lived allocations.
// Such allocations usually aren't explicitly freed, but are left to be
// cleaned up by a context reset, typically done by exec_eval_cleanup().
//
// These macros are for use in making short-lived allocations:
// We use two session-wide hash tables for caching cast information.
//
// cast_expr_hash entries (of type plpgsql_CastExprHashEntry) hold compiled
// expression trees for casts.  These survive for the life of the session and
// are shared across all PL/pgSQL functions and DO blocks.  At some point it
// might be worth invalidating them after pg_cast changes, but for the moment
// we don't bother.
//
// There is a separate hash table shared_cast_hash (with entries of type
// plpgsql_CastHashEntry) containing evaluation state trees for these
// expressions, which are managed in the same way as simple expressions
// (i.e., we assume cast expressions are always simple).
//
// As with simple expressions, DO blocks don't use the shared_cast_hash table
// but must have their own evaluation state trees.  This isn't ideal, but we
// don't want to deal with multiple simple_eval_estates within a DO block.
// lookup key for cast info
// NB: we assume this struct contains no padding bytes
// source type for cast
// destination type for cast
// source typmod for cast
// destination typmod for cast
// cast_expr_hash table entry
// hash key --- MUST BE FIRST
// cast expression, or NULL if no-op cast
// cached expression backing the above
// cast_hash table entry
// hash key --- MUST BE FIRST
// link to matching expr entry
// ExprState is valid only when cast_lxid matches current LXID
// expression's eval tree
// true while we're executing eval tree
export let cast_expr_hash: HTAB = null;
export function set_cast_expr_hash(v: HTAB): HTAB { return (cast_expr_hash = v); }

export let shared_cast_hash: HTAB = null;
export function set_shared_cast_hash(v: HTAB): HTAB { return (shared_cast_hash = v); }

// LOOP_RC_PROCESSING encapsulates common logic for looping statements to
// handle return/exit/continue result codes from the loop body statement(s).
// It's meant to be used like this:
//
//   int rc = PLPGSQL_RC_OK;
//   for (...)
//   {
//     ...
//     rc = exec_stmts(estate, stmt->body);
//     LOOP_RC_PROCESSING(stmt->label, break);
//     ...
//   }
//   return rc;
//
// If execution of the loop should terminate, LOOP_RC_PROCESSING will execute
// "exit_action" (typically a "break" or "goto"), after updating "rc" to the
// value the current statement should return.  If execution should continue,
// LOOP_RC_PROCESSING will do nothing except reset "rc" to PLPGSQL_RC_OK.
//
// estate and rc are implicit arguments to the macro.
// estate->exitlabel is examined and possibly updated.

// RETURN, so propagate RC_RETURN out

// unlabeled EXIT terminates this loop

// labeled EXIT matching this loop, so terminate loop

// non-matching labeled EXIT, propagate RC_EXIT out

// unlabeled CONTINUE matches this loop, so continue in loop

// labeled CONTINUE matching this loop, so continue in loop

// non-matching labeled CONTINUE, propagate RC_CONTINUE out

// State struct for count_param_references

// Local function forward declarations

/**
 * plpgsql_exec_function  Called by the call handler for
 *       function execution.
 *
 * This is also used to execute inline code blocks (DO blocks).  The only
 * difference that this code is aware of is that for a DO block, we want
 * to use a private simple_eval_estate and a private simple_eval_resowner,
 * which are created and passed in by the caller.  For regular functions,
 * pass NULL, which implies using shared_simple_eval_estate and
 * shared_simple_eval_resowner.  (When using a private simple_eval_estate,
 * we must also use a private cast hashtable, but that's taken care of
 * within plpgsql_estate_setup.)
 * procedure_resowner is a resowner that will survive for the duration
 * of execution of this function/procedure.  It is needed only if we
 * are doing non-atomic execution and there are CALL or DO statements
 * in the function; otherwise it can be NULL.  We use it to hold refcounts
 * on the CALL/DO statements' plans.
 */
export function plpgsql_exec_function(func: PLpgSQL_function, fcinfo: FunctionCallInfoBaseData, simple_eval_estate: EState, simple_eval_resowner: ResourceOwnerData, procedure_resowner: ResourceOwnerData, atomic: boolean): Datum {
  let i: number = 0;
  let rc: number = 0;
  const estate = new PLpgSQL_execstate();
  // Setup the execution state
  plpgsql_estate_setup(estate, func, fcinfo.resultinfo as any as ReturnSetInfo, simple_eval_estate, simple_eval_resowner);
  estate.procedure_resowner = procedure_resowner;
  estate.atomic = atomic;
  const plerrcontext = new ErrorContextCallback();
  // Setup error traceback support for ereport()
  plerrcontext.callback = plpgsql_exec_error_callback;
  plerrcontext.arg = estate;
  plerrcontext.previous = error_context_stack;
  set_error_context_stack(plerrcontext);
  // Make local execution copies of all the datums
  estate.err_text = $("during initialization of execution state");
  copy_plpgsql_datums(estate, func);
  // Store the actual call argument values into the appropriate variables
  estate.err_text = $("while storing call arguments into local variables");
  for (i = 0; i < func.fn_nargs; i++) {
    const n: number = func.fn_argvarnos[i];
    switch (estate.datums[n].dtype) {
      case PLPGSQL_DTYPE_VAR:
        {
          const var_: PLpgSQL_var = estate.datums[n] as any as PLpgSQL_var;
          assign_simple_var(estate, var_, fcinfo.args[i].value, fcinfo.args[i].isnull, false);
          // If it's a varlena type, check to see if we received a
          // R/W expanded-object pointer.  If so, we can commandeer
          // the object rather than having to copy it.  If passed a
          // R/O expanded pointer, just keep it as the value of the
          // variable for the moment.  (We can change it to R/W if
          // the variable gets modified, but that may very well
          // never happen.)
          //
          // Also, force any flat array value to be stored in
          // expanded form in our local variable, in hopes of
          // improving efficiency of uses of the variable.  (This is
          // a hack, really: why only arrays? Need more thought
          // about which cases are likely to win.  See also
          // typisarray-specific heuristic in exec_assign_value.)
          if (!var_.isnull && var_.datatype.typlen === -1) {
            if (VARATT_IS_EXTERNAL_EXPANDED_RW(DatumGetPointer(var_.value))) {
              // take ownership of R/W object
              assign_simple_var(estate, var_, TransferExpandedObject(var_.value, estate.datum_context), false, true);
            } else if (VARATT_IS_EXTERNAL_EXPANDED_RO(DatumGetPointer(var_.value))) {
              // R/O pointer, keep it as-is until assigned to
            } else if (var_.datatype.typisarray) {
              // flat array, so force to expanded form
              assign_simple_var(estate, var_, expand_array(var_.value, estate.datum_context, null), false, true);
            }
          }
        }
        break;
      case PLPGSQL_DTYPE_REC:
        {
          const rec: PLpgSQL_rec = estate.datums[n] as any as PLpgSQL_rec;
          if (!fcinfo.args[i].isnull) {
            // Assign row value from composite datum
            exec_move_row_from_datum(estate, rec as any as PLpgSQL_variable, fcinfo.args[i].value);
          } else {
            // If arg is null, set variable to null
            exec_move_row(estate, rec as any as PLpgSQL_variable, null, null);
          }
          // clean up after exec_move_row()
          exec_eval_cleanup(estate);
        }
        break;
      default:
        // Anything else should not be an argument variable
        throw elog(21, $c, 617, 'plpgsql_exec_function')("unrecognized dtype: %d", func.datums[i].dtype);
    }
  }
  estate.err_text = $("during function entry");
  // Set the magic variable FOUND to false
  exec_set_found(estate, false);
  // Let the instrumentation plugin peek at this function
  if (plpgsql_plugin_ptr[0] !== null && plpgsql_plugin_ptr[0].func_beg !== null) {
    plpgsql_plugin_ptr[0].func_beg(estate, func);
  }
  // Now call the toplevel block of statements
  estate.err_text = null;
  rc = exec_toplevel_block(estate, func.action);
  if (rc !== PLPGSQL_RC_RETURN) {
    estate.err_text = null;
    throw ereport(21, $c, 642, 'plpgsql_exec_function')(errcode(83887490), errmsg("control reached end of function without RETURN"));
  }
  // We got a return value - process it
  estate.err_text = $("while casting return value to function's return type");
  fcinfo.isnull = estate.retisnull;
  if (estate.retisset) {
    const rsi: ReturnSetInfo = estate.rsi;
    // Check caller can handle a set result
    if (rsi === null || (rsi as any as Node).type !== T_ReturnSetInfo) {
      throw ereport(21, $c, 660, 'plpgsql_exec_function')(errcode(1088), errmsg("set-valued function called in context that cannot accept a set"));
    }
    if ((rsi.allowedModes & SFRM_Materialize) === 0) {
      throw ereport(21, $c, 665, 'plpgsql_exec_function')(errcode(1088), errmsg("materialize mode required, but it is not allowed in this context"));
    }
    rsi.returnMode = SFRM_Materialize;
    // If we produced any tuples, send back the result
    if (estate.tuple_store) {
      let oldcxt: MemoryContextData = null;
      rsi.setResult = estate.tuple_store;
      oldcxt = MemoryContextSwitchTo(estate.tuple_store_cxt);
      rsi.setDesc = CreateTupleDescCopy(estate.tuple_store_desc);
      MemoryContextSwitchTo(oldcxt);
    }
    estate.retval = 0;
    fcinfo.isnull = true;
  } else if (!estate.retisnull) {
    // Cast result value to function's declared result type, and copy it
    // out to the upper executor memory context.  We must treat tuple
    // results specially in order to deal with cases like rowtypes
    // involving dropped columns.
    if (estate.retistuple) {
      // Don't need coercion if rowtype is known to match
      if (func.fn_rettype === estate.rettype && func.fn_rettype !== RECORDOID) {
        // Copy the tuple result into upper executor memory context.
        // However, if we have a R/W expanded datum, we can just
        // transfer its ownership out to the upper context.
        estate.retval = SPI_datumTransfer(estate.retval, false, -1);
      } else {
        // Need to look up the expected result type.  XXX would be
        // better to cache the tupdesc instead of repeating
        // get_call_result_type(), but the only easy place to save it
        // is in the PLpgSQL_function struct, and that's too
        // long-lived: composite types could change during the
        // existence of a PLpgSQL_function.
        const resultTypeId = [0];
        const tupdesc = [null] as Arr<TupleDescData>;
        switch (get_call_result_type(fcinfo, resultTypeId, tupdesc)) {
          case TYPEFUNC_COMPOSITE:
            // got the expected result rowtype, now coerce it
            coerce_function_result_tuple(estate, tupdesc[0]);
            break;
          case TYPEFUNC_COMPOSITE_DOMAIN:
            // got the expected result rowtype, now coerce it
            coerce_function_result_tuple(estate, tupdesc[0]);
            // and check domain constraints
            // XXX allowing caching here would be good, too
            domain_check(estate.retval, false, resultTypeId[0], null, null);
            break;
          case TYPEFUNC_RECORD:
            // Failed to determine actual type of RECORD.  We
            // could raise an error here, but what this means in
            // practice is that the caller is expecting any old
            // generic rowtype, so we don't really need to be
            // restrictive.  Pass back the generated result as-is.
            estate.retval = SPI_datumTransfer(estate.retval, false, -1);
            break;
          default:
            // shouldn't get here if retistuple is true ...
            throw elog(21, $c, 749, 'plpgsql_exec_function')("return type must be a row type");
            break;
        }
      }
    } else {
      // Scalar case: use exec_cast_value
      estate.retval = exec_cast_value(estate, estate.retval, fcinfo.isnull$, estate.rettype, -1, func.fn_rettype, -1);
      // If the function's return type isn't by value, copy the value
      // into upper executor memory context.  However, if we have a R/W
      // expanded datum, we can just transfer its ownership out to the
      // upper executor context.
      if (!fcinfo.isnull && !func.fn_retbyval) {
        estate.retval = SPI_datumTransfer(estate.retval, false, func.fn_rettyplen);
      }
    }
  } else {
    // We're returning a NULL, which normally requires no conversion work
    // regardless of datatypes.  But, if we are casting it to a domain
    // return type, we'd better check that the domain's constraints pass.
    if (func.fn_retisdomain) {
      estate.retval = exec_cast_value(estate, estate.retval, fcinfo.isnull$, estate.rettype, -1, func.fn_rettype, -1);
    }
  }
  estate.err_text = $("during function exit");
  // Let the instrumentation plugin peek at this function
  if (plpgsql_plugin_ptr[0] !== null && plpgsql_plugin_ptr[0].func_end !== null) {
    plpgsql_plugin_ptr[0].func_end(estate, func);
  }
  // Clean up any leftover temporary memory
  plpgsql_destroy_econtext(estate);
  exec_eval_cleanup(estate);
  // stmt_mcontext will be destroyed when function's main context is
  // Pop the error context stack
  set_error_context_stack(plerrcontext.previous);
  // Return the function's result
  return estate.retval;
}

/**
 * Helper for plpgsql_exec_function: coerce composite result to the specified
 * tuple descriptor, and copy it out to upper executor memory.  This is split
 * out mostly for cosmetic reasons --- the logic would be very deeply nested
 * otherwise.
 *
 * estate->retval is updated in-place.
 */
export function coerce_function_result_tuple(estate: PLpgSQL_execstate, tupdesc: TupleDescData): void {
  let rettup: HeapTupleData = null;
  let retdesc: TupleDescData = null;
  let tupmap: TupleConversionMap = null;
  // We assume exec_stmt_return verified that result is composite
  // We can special-case expanded records for speed
  if (VARATT_IS_EXTERNAL_EXPANDED(DatumGetPointer(estate.retval))) {
    const erh: ExpandedRecordHeader = DatumGetEOHP(estate.retval) as any as ExpandedRecordHeader;
    // Extract record's TupleDesc
    retdesc = expanded_record_get_tupdesc(erh);
    // check rowtype compatibility
    tupmap = convert_tuples_by_position(retdesc, tupdesc, $("returned record type does not match expected record type"));
    // it might need conversion
    if (tupmap) {
      rettup = expanded_record_get_tuple(erh);
      rettup = execute_attr_map_tuple(rettup, tupmap);
      // Copy tuple to upper executor memory, as a tuple Datum.  Make
      // sure it is labeled with the caller-supplied tuple type.
      estate.retval = SPI_returntuple(rettup, tupdesc) ?? 0;
      // no need to free map, we're about to return anyway
    } else if (!(tupdesc.tdtypeid === erh.er_decltypeid || tupdesc.tdtypeid === RECORDOID && !((erh.flags & 0x40) !== 0))) {
      // The expanded record has the right physical tupdesc, but the
      // wrong type ID.  (Typically, the expanded record is RECORDOID
      // but the function is declared to return a named composite type.
      // As in exec_move_row_from_datum, we don't allow returning a
      // composite-domain record from a function declared to return
      // RECORD.)  So we must flatten the record to a tuple datum and
      // overwrite its type fields with the right thing.  spi.c doesn't
      // provide any easy way to deal with this case, so we end up
      // duplicating the guts of datumCopy() :-(
      let resultsize: number = 0;
      let tuphdr: HeapTupleHeaderData = null;
      resultsize = EOH_get_flat_size(erh);
      tuphdr = HeapTupleHeaderData.of(SPI_palloc(resultsize));
      EOH_flatten_into(erh, tuphdr, resultsize);
      heap_datum_update_type(tuphdr, tupdesc);
      estate.retval = tuphdr ?? 0;
    } else {
      // We need only copy result into upper executor memory context.
      // However, if we have a R/W expanded datum, we can just transfer
      // its ownership out to the upper executor context.
      estate.retval = SPI_datumTransfer(estate.retval, false, -1);
    }
  } else {
    // Convert composite datum to a HeapTuple and TupleDesc
    const tmptup = new HeapTupleData();
    retdesc = deconstruct_composite_datum(estate.retval, tmptup);
    rettup = tmptup;
    // check rowtype compatibility
    tupmap = convert_tuples_by_position(retdesc, tupdesc, $("returned record type does not match expected record type"));
    // it might need conversion
    if (tupmap) {
      rettup = execute_attr_map_tuple(rettup, tupmap);
    }
    // Copy tuple to upper executor memory, as a tuple Datum.  Make sure
    // it is labeled with the caller-supplied tuple type.
    estate.retval = SPI_returntuple(rettup, tupdesc) ?? 0;
    // no need to free map, we're about to return anyway
    if (retdesc.tdrefcount >= 0) {
      DecrTupleDescRefCount(retdesc);
    }
  }
}

/**
 * plpgsql_exec_trigger    Called by the call handler for
 *       trigger execution.
 */
export function plpgsql_exec_trigger(func: PLpgSQL_function, trigdata: TriggerData): HeapTupleData {
  let rc: number = 0;
  let tupdesc: TupleDescData = null;
  let rec_new: PLpgSQL_rec = null;
  let rec_old: PLpgSQL_rec = null;
  let rettup: HeapTupleData = null;
  const estate = new PLpgSQL_execstate();
  // Setup the execution state
  plpgsql_estate_setup(estate, func, null, null, null);
  estate.trigdata = trigdata;
  const plerrcontext = new ErrorContextCallback();
  // Setup error traceback support for ereport()
  plerrcontext.callback = plpgsql_exec_error_callback;
  plerrcontext.arg = estate;
  plerrcontext.previous = error_context_stack;
  set_error_context_stack(plerrcontext);
  // Make local execution copies of all the datums
  estate.err_text = $("during initialization of execution state");
  copy_plpgsql_datums(estate, func);
  // Put the OLD and NEW tuples into record variables
  //
  // We set up expanded records for both variables even though only one may
  // have a value.  This allows record references to succeed in functions
  // that are used for multiple trigger types.  For example, we might have a
  // test like "if (TG_OP = 'INSERT' and NEW.foo = 'xyz')", which should
  // work regardless of the current trigger type.  If a value is actually
  // fetched from an unsupplied tuple, it will read as NULL.
  tupdesc = trigdata.tg_relation.rd_att;
  rec_new = estate.datums[func.new_varno] as any as PLpgSQL_rec;
  rec_old = estate.datums[func.old_varno] as any as PLpgSQL_rec;
  rec_new.erh = make_expanded_record_from_tupdesc(tupdesc, estate.datum_context);
  rec_old.erh = make_expanded_record_from_exprecord(rec_new.erh, estate.datum_context);
  if ((trigdata.tg_event & 0x4) === 0) {
    // Per-statement triggers don't use OLD/NEW variables
  } else if ((trigdata.tg_event & 0x3) === 0x0) {
    expanded_record_set_tuple(rec_new.erh, trigdata.tg_trigtuple, false, false);
  } else if ((trigdata.tg_event & 0x3) === 0x2) {
    expanded_record_set_tuple(rec_new.erh, trigdata.tg_newtuple, false, false);
    expanded_record_set_tuple(rec_old.erh, trigdata.tg_trigtuple, false, false);
    // In BEFORE trigger, stored generated columns are not computed yet,
    // so make them null in the NEW row.  (Only needed in UPDATE branch;
    // in the INSERT case, they are already null, but in UPDATE, the field
    // still contains the old value.)  Alternatively, we could construct a
    // whole new row structure without the generated columns, but this way
    // seems more efficient and potentially less confusing.
    if (tupdesc.constr !== null && tupdesc.constr.has_generated_stored && (trigdata.tg_event & 0x18) === 0x8) {
      for (let i: number = 0; i < tupdesc.natts; i++) {
        if (TupleDescAttr(tupdesc, i).attgenerated === ATTRIBUTE_GENERATED_STORED) {
          expanded_record_set_field_internal(rec_new.erh, i + 1, 0, true, false, false);
        }
      }
      // isnull
    }
  } else if ((trigdata.tg_event & 0x3) === 0x1) {
    expanded_record_set_tuple(rec_old.erh, trigdata.tg_trigtuple, false, false);
  } else {
    throw elog(21, $c, 1032, 'plpgsql_exec_trigger')("unrecognized trigger action: not INSERT, DELETE, or UPDATE");
  }
  // Make transition tables visible to this SPI connection
  rc = SPI_register_trigger_data(trigdata);
  estate.err_text = $("during function entry");
  // Set the magic variable FOUND to false
  exec_set_found(estate, false);
  // Let the instrumentation plugin peek at this function
  if (plpgsql_plugin_ptr[0] !== null && plpgsql_plugin_ptr[0].func_beg !== null) {
    plpgsql_plugin_ptr[0].func_beg(estate, func);
  }
  // Now call the toplevel block of statements
  estate.err_text = null;
  rc = exec_toplevel_block(estate, func.action);
  if (rc !== PLPGSQL_RC_RETURN) {
    estate.err_text = null;
    throw ereport(21, $c, 1059, 'plpgsql_exec_trigger')(errcode(83887490), errmsg("control reached end of trigger procedure without RETURN"));
  }
  estate.err_text = $("during function exit");
  if (estate.retisset) {
    throw ereport(21, $c, 1067, 'plpgsql_exec_trigger')(errcode(67141764), errmsg("trigger procedure cannot return a set"));
  }
  // Check that the returned tuple structure has the same attributes, the
  // relation that fired the trigger has. A per-statement trigger always
  // needs to return NULL, so we ignore any return value the function itself
  // produces (XXX: is this a good idea?)
  //
  // XXX This way it is possible, that the trigger returns a tuple where
  // attributes don't have the correct atttypmod's length. It's up to the
  // trigger's programmer to ensure that this doesn't happen. Jan
  if (estate.retisnull || (trigdata.tg_event & 0x4) === 0) {
    rettup = null;
  } else {
    let retdesc: TupleDescData = null;
    let tupmap: TupleConversionMap = null;
    // We assume exec_stmt_return verified that result is composite
    // We can special-case expanded records for speed
    if (VARATT_IS_EXTERNAL_EXPANDED(DatumGetPointer(estate.retval))) {
      const erh: ExpandedRecordHeader = DatumGetEOHP(estate.retval) as any as ExpandedRecordHeader;
      // Extract HeapTuple and TupleDesc
      rettup = expanded_record_get_tuple(erh);
      retdesc = expanded_record_get_tupdesc(erh);
      if (retdesc !== trigdata.tg_relation.rd_att) {
        // check rowtype compatibility
        tupmap = convert_tuples_by_position(retdesc, trigdata.tg_relation.rd_att, $("returned row structure does not match the structure of the triggering table"));
        // it might need conversion
        if (tupmap) {
          rettup = execute_attr_map_tuple(rettup, tupmap);
        }
        // no need to free map, we're about to return anyway
      }
      // Copy tuple to upper executor memory.  But if user just did
      // "return new" or "return old" without changing anything, there's
      // no need to copy; we can return the original tuple (which will
      // save a few cycles in trigger.c as well as here).
      if (rettup !== trigdata.tg_newtuple && rettup !== trigdata.tg_trigtuple) {
        rettup = SPI_copytuple(rettup);
      }
    } else {
      // Convert composite datum to a HeapTuple and TupleDesc
      const tmptup = new HeapTupleData();
      retdesc = deconstruct_composite_datum(estate.retval, tmptup);
      rettup = tmptup;
      // check rowtype compatibility
      tupmap = convert_tuples_by_position(retdesc, trigdata.tg_relation.rd_att, $("returned row structure does not match the structure of the triggering table"));
      // it might need conversion
      if (tupmap) {
        rettup = execute_attr_map_tuple(rettup, tupmap);
      }
      if (retdesc.tdrefcount >= 0) {
        DecrTupleDescRefCount(retdesc);
      }
      // no need to free map, we're about to return anyway
      // Copy tuple to upper executor memory
      rettup = SPI_copytuple(rettup);
    }
  }
  // Let the instrumentation plugin peek at this function
  if (plpgsql_plugin_ptr[0] !== null && plpgsql_plugin_ptr[0].func_end !== null) {
    plpgsql_plugin_ptr[0].func_end(estate, func);
  }
  // Clean up any leftover temporary memory
  plpgsql_destroy_econtext(estate);
  exec_eval_cleanup(estate);
  // stmt_mcontext will be destroyed when function's main context is
  // Pop the error context stack
  set_error_context_stack(plerrcontext.previous);
  // Return the trigger's result
  return rettup;
}

/**
 * plpgsql_exec_event_trigger    Called by the call handler for
 *       event trigger execution.
 */
export function plpgsql_exec_event_trigger(func: PLpgSQL_function, trigdata: EventTriggerData): void {
  let rc: number = 0;
  const estate = new PLpgSQL_execstate();
  // Setup the execution state
  plpgsql_estate_setup(estate, func, null, null, null);
  estate.evtrigdata = trigdata;
  const plerrcontext = new ErrorContextCallback();
  // Setup error traceback support for ereport()
  plerrcontext.callback = plpgsql_exec_error_callback;
  plerrcontext.arg = estate;
  plerrcontext.previous = error_context_stack;
  set_error_context_stack(plerrcontext);
  // Make local execution copies of all the datums
  estate.err_text = $("during initialization of execution state");
  copy_plpgsql_datums(estate, func);
  estate.err_text = $("during function entry");
  // Set the magic variable FOUND to false
  exec_set_found(estate, false);
  // Let the instrumentation plugin peek at this function
  if (plpgsql_plugin_ptr[0] !== null && plpgsql_plugin_ptr[0].func_beg !== null) {
    plpgsql_plugin_ptr[0].func_beg(estate, func);
  }
  // Now call the toplevel block of statements
  estate.err_text = null;
  rc = exec_toplevel_block(estate, func.action);
  if (rc !== PLPGSQL_RC_RETURN) {
    estate.err_text = null;
    throw ereport(21, $c, 1224, 'plpgsql_exec_event_trigger')(errcode(83887490), errmsg("control reached end of trigger procedure without RETURN"));
  }
  estate.err_text = $("during function exit");
  // Let the instrumentation plugin peek at this function
  if (plpgsql_plugin_ptr[0] !== null && plpgsql_plugin_ptr[0].func_end !== null) {
    plpgsql_plugin_ptr[0].func_end(estate, func);
  }
  // Clean up any leftover temporary memory
  plpgsql_destroy_econtext(estate);
  exec_eval_cleanup(estate);
  // stmt_mcontext will be destroyed when function's main context is
  // Pop the error context stack
  set_error_context_stack(plerrcontext.previous);
}

/** error context callback to let us supply a call-stack traceback */
export function plpgsql_exec_error_callback(arg: any): void {
  const estate: PLpgSQL_execstate = arg;
  let err_lineno: number = 0;
  // If err_var is set, report the variable's declaration line number.
  // Otherwise, if err_stmt is set, report the err_stmt's line number.  When
  // err_stmt is not set, we're in function entry/exit, or some such place
  // not attached to a specific line number.
  if (estate.err_var !== null) {
    err_lineno = estate.err_var.lineno;
  } else if (estate.err_stmt !== null) {
    err_lineno = estate.err_stmt.lineno;
  } else {
    err_lineno = 0;
  }
  if (estate.err_text !== null) {
    // We don't expend the cycles to run gettext() on err_text unless we
    // actually need it.  Therefore, places that set up err_text should
    // use gettext_noop() to ensure the strings get recorded in the
    // message dictionary.
    if (err_lineno > 0) {
      // translator: last %s is a phrase such as "during statement block
      // local variable initialization"
      errcontext_msg("PL/pgSQL function %s line %d %s", estate.func.fn_signature, err_lineno, estate.err_text);
    } else {
      // translator: last %s is a phrase such as "while storing call
      // arguments into local variables"
      errcontext_msg("PL/pgSQL function %s %s", estate.func.fn_signature, estate.err_text);
    }
  } else if (estate.err_stmt !== null && err_lineno > 0) {
    // translator: last %s is a plpgsql statement type name
    errcontext_msg("PL/pgSQL function %s line %d at %s", estate.func.fn_signature, err_lineno, plpgsql_stmt_typename(estate.err_stmt));
  } else {
    errcontext_msg("PL/pgSQL function %s", estate.func.fn_signature);
  }
}

/**
 * error context callback used for "SELECT simple-expr INTO var"
 *
 * This should match the behavior of spi.c's _SPI_error_callback(),
 * so that the construct still reports errors the same as it did
 * before we optimized it with the simple-expression code path.
 */
export function plpgsql_execsql_error_callback(arg: any): void {
  const expr: PLpgSQL_expr = arg;
  const query: Ptr = expr.query;
  let syntaxerrposition: number = 0;
  // If there is a syntax error position, convert to internal syntax error;
  // otherwise treat the query as an item of context stack
  syntaxerrposition = geterrposition();
  if (syntaxerrposition > 0) {
    errposition(0);
    internalerrposition(syntaxerrposition);
    internalerrquery(query);
  } else {
    errcontext_msg("SQL statement \"%s\"", query);
  }
}

/** Support function for initializing local execution variables */
export function copy_plpgsql_datums(estate: PLpgSQL_execstate, func: PLpgSQL_function): void {
  const ndatums: number = estate.ndatums;
  let indatums: Arr<PLpgSQL_datum> = null;
  let outdatums: Arr<PLpgSQL_datum> = null;
  let i: number = 0;
  // Allocate local datum-pointer array
  estate.datums = newArray(ndatums, null);
  // To reduce palloc overhead, we make a single palloc request for all the
  // space needed for locally-instantiated datums.
  // Fill datum-pointer array, copying datums into workspace as needed
  indatums = func.datums;
  outdatums = estate.datums;
  for (i = 0; i < ndatums; i++) {
    const indatum: PLpgSQL_datum = indatums[i];
    let outdatum: PLpgSQL_datum = null;
    // This must agree with plpgsql_finish_datums on what is copiable
    switch (indatum.dtype) {
      case PLPGSQL_DTYPE_VAR:
      case PLPGSQL_DTYPE_PROMISE:
        outdatum = indatum.$clone();
        break;
      case PLPGSQL_DTYPE_REC:
        outdatum = indatum.$clone();
        break;
      case PLPGSQL_DTYPE_ROW:
      case PLPGSQL_DTYPE_RECFIELD:
        // These datum records are read-only at runtime, so no need to
        // copy them (well, RECFIELD contains cached data, but we'd
        // just as soon centralize the caching anyway).
        outdatum = indatum;
        break;
      default:
        throw elog(21, $c, 1406, 'copy_plpgsql_datums')("unrecognized dtype: %d", indatum.dtype);
        outdatum = null; // keep compiler quiet
        break;
    }
    outdatums[i] = outdatum;
  }
}

/**
 * If the variable has an armed "promise", compute the promised value
 * and assign it to the variable.
 * The assignment automatically disarms the promise.
 */
export function plpgsql_fulfill_promise(estate: PLpgSQL_execstate, var_: PLpgSQL_var): void {
  let oldcontext: MemoryContextData = null;
  if (var_.promise === PLPGSQL_PROMISE_NONE) {
    return; // nothing to do
  }
  // This will typically be invoked in a short-lived context such as the
  // mcontext.  We must create variable values in the estate's datum
  // context.  This quick-and-dirty solution risks leaking some additional
  // cruft there, but since any one promise is honored at most once per
  // function call, it's probably not worth being more careful.
  oldcontext = MemoryContextSwitchTo(estate.datum_context);
  switch (var_.promise) {
    case PLPGSQL_PROMISE_TG_NAME:
      if (estate.trigdata === null) {
        throw elog(21, $c, 1444, 'plpgsql_fulfill_promise')("trigger promise is not in a trigger function");
      }
      assign_simple_var(estate, var_, DirectFunctionCall1Coll(namein, 0, CStringGetDatum(estate.trigdata.tg_trigger.tgname)), false, true);
      break;
    case PLPGSQL_PROMISE_TG_WHEN:
      if (estate.trigdata === null) {
        throw elog(21, $c, 1453, 'plpgsql_fulfill_promise')("trigger promise is not in a trigger function");
      }
      if ((estate.trigdata.tg_event & 0x18) === 0x8) {
        assign_text_var(estate, var_, $("BEFORE"));
      } else if ((estate.trigdata.tg_event & 0x18) === 0x0) {
        assign_text_var(estate, var_, $("AFTER"));
      } else if ((estate.trigdata.tg_event & 0x18) === 0x10) {
        assign_text_var(estate, var_, $("INSTEAD OF"));
      } else {
        throw elog(21, $c, 1461, 'plpgsql_fulfill_promise')("unrecognized trigger execution time: not BEFORE, AFTER, or INSTEAD OF");
      }
      break;
    case PLPGSQL_PROMISE_TG_LEVEL:
      if (estate.trigdata === null) {
        throw elog(21, $c, 1466, 'plpgsql_fulfill_promise')("trigger promise is not in a trigger function");
      }
      if (estate.trigdata.tg_event & 0x4) {
        assign_text_var(estate, var_, $("ROW"));
      } else if ((estate.trigdata.tg_event & 0x4) === 0) {
        assign_text_var(estate, var_, $("STATEMENT"));
      } else {
        throw elog(21, $c, 1472, 'plpgsql_fulfill_promise')("unrecognized trigger event type: not ROW or STATEMENT");
      }
      break;
    case PLPGSQL_PROMISE_TG_OP:
      if (estate.trigdata === null) {
        throw elog(21, $c, 1477, 'plpgsql_fulfill_promise')("trigger promise is not in a trigger function");
      }
      if ((estate.trigdata.tg_event & 0x3) === 0x0) {
        assign_text_var(estate, var_, $("INSERT"));
      } else if ((estate.trigdata.tg_event & 0x3) === 0x2) {
        assign_text_var(estate, var_, $("UPDATE"));
      } else if ((estate.trigdata.tg_event & 0x3) === 0x1) {
        assign_text_var(estate, var_, $("DELETE"));
      } else if ((estate.trigdata.tg_event & 0x3) === 0x3) {
        assign_text_var(estate, var_, $("TRUNCATE"));
      } else {
        throw elog(21, $c, 1487, 'plpgsql_fulfill_promise')("unrecognized trigger action: not INSERT, DELETE, UPDATE, or TRUNCATE");
      }
      break;
    case PLPGSQL_PROMISE_TG_RELID:
      if (estate.trigdata === null) {
        throw elog(21, $c, 1492, 'plpgsql_fulfill_promise')("trigger promise is not in a trigger function");
      }
      assign_simple_var(estate, var_, ObjectIdGetDatum(estate.trigdata.tg_relation.rd_id), false, false);
      break;
    case PLPGSQL_PROMISE_TG_TABLE_NAME:
      if (estate.trigdata === null) {
        throw elog(21, $c, 1500, 'plpgsql_fulfill_promise')("trigger promise is not in a trigger function");
      }
      assign_simple_var(estate, var_, DirectFunctionCall1Coll(namein, 0, CStringGetDatum(estate.trigdata.tg_relation.rd_rel.relname.data)), false, true);
      break;
    case PLPGSQL_PROMISE_TG_TABLE_SCHEMA:
      if (estate.trigdata === null) {
        throw elog(21, $c, 1509, 'plpgsql_fulfill_promise')("trigger promise is not in a trigger function");
      }
      assign_simple_var(estate, var_, DirectFunctionCall1Coll(namein, 0, CStringGetDatum(get_namespace_name(estate.trigdata.tg_relation.rd_rel.relnamespace))), false, true);
      break;
    case PLPGSQL_PROMISE_TG_NARGS:
      if (estate.trigdata === null) {
        throw elog(21, $c, 1518, 'plpgsql_fulfill_promise')("trigger promise is not in a trigger function");
      }
      assign_simple_var(estate, var_, Int16GetDatum(estate.trigdata.tg_trigger.tgnargs), false, false);
      break;
    case PLPGSQL_PROMISE_TG_ARGV:
      if (estate.trigdata === null) {
        throw elog(21, $c, 1526, 'plpgsql_fulfill_promise')("trigger promise is not in a trigger function");
      }
      if (estate.trigdata.tg_trigger.tgnargs > 0) {
        // For historical reasons, tg_argv[] subscripts start at zero
        // not one.  So we can't use construct_array().
        const nelems: number = estate.trigdata.tg_trigger.tgnargs;
        let elems: Arr<Datum> = null;
        let i: number = 0;
        elems = newArray<Datum>(nelems, 0);
        for (i = 0; i < nelems; i++) {
          elems[i] = cstring_to_text(estate.trigdata.tg_trigger.tgargs[i]) ?? 0;
        }
        const dims = new Int32Array(1);
        dims[0] = nelems;
        const lbs = new Int32Array(1);
        lbs[0] = 0;
        assign_simple_var(estate, var_, construct_md_array(elems, null, 1, dims, lbs, 25, -1, false, 105 /* 'i' */) ?? 0, false, true);
      } else {
        assign_simple_var(estate, var_, 0, true, false);
      }
      break;
    case PLPGSQL_PROMISE_TG_EVENT:
      if (estate.evtrigdata === null) {
        throw elog(21, $c, 1560, 'plpgsql_fulfill_promise')("event trigger promise is not in an event trigger function");
      }
      assign_text_var(estate, var_, estate.evtrigdata.event);
      break;
    case PLPGSQL_PROMISE_TG_TAG:
      if (estate.evtrigdata === null) {
        throw elog(21, $c, 1566, 'plpgsql_fulfill_promise')("event trigger promise is not in an event trigger function");
      }
      assign_text_var(estate, var_, GetCommandTagName(estate.evtrigdata.tag));
      break;
    default:
      throw elog(21, $c, 1571, 'plpgsql_fulfill_promise')("unrecognized promise type: %d", var_.promise);
  }
  MemoryContextSwitchTo(oldcontext);
}

/**
 * Create a memory context for statement-lifespan variables, if we don't
 * have one already.  It will be a child of stmt_mcontext_parent, which is
 * either the function's main context or a pushed-down outer stmt_mcontext.
 */
export function get_stmt_mcontext(estate: PLpgSQL_execstate): MemoryContextData {
  if (estate.stmt_mcontext === null) {
    estate.stmt_mcontext = AllocSetContextCreateInternal(estate.stmt_mcontext_parent, $("PLpgSQL per-statement data"), 0, 8192, 8388608);
  }
  return estate.stmt_mcontext;
}

/**
 * Push down the current stmt_mcontext so that called statements won't use it.
 * This is needed by statements that have statement-lifespan data and need to
 * preserve it across some inner statements.  The caller should eventually do
 * pop_stmt_mcontext().
 */
export function push_stmt_mcontext(estate: PLpgSQL_execstate): void {
  // Should have done get_stmt_mcontext() first
  // Assert we've not messed up the stack linkage
  // Push it down to become the parent of any nested stmt mcontext
  estate.stmt_mcontext_parent = estate.stmt_mcontext;
  // And make it not available for use directly
  estate.stmt_mcontext = null;
}

/**
 * Undo push_stmt_mcontext().  We assume this is done just before or after
 * resetting the caller's stmt_mcontext; since that action will also delete
 * any child contexts, there's no need to explicitly delete whatever context
 * might currently be estate->stmt_mcontext.
 */
export function pop_stmt_mcontext(estate: PLpgSQL_execstate): void {
  // We need only pop the stack
  estate.stmt_mcontext = estate.stmt_mcontext_parent;
  estate.stmt_mcontext_parent = MemoryContextGetParent(estate.stmt_mcontext);
}

/**
 * Subroutine for exec_stmt_block: does any condition in the condition list
 * match the current exception?
 */
export function exception_matches_conditions(edata: ErrorData, cond: PLpgSQL_condition): boolean {
  for (; cond !== null; cond = cond.next) {
    const sqlerrstate: number = cond.sqlerrstate;
    // OTHERS matches everything *except* query-canceled and
    // assert-failure.  If you're foolish enough, you can match those
    // explicitly.
    if (sqlerrstate === PLPGSQL_OTHERS) {
      if (edata.sqlerrcode !== ERRCODE_QUERY_CANCELED && edata.sqlerrcode !== ERRCODE_ASSERT_FAILURE) {
        return true;
      }
    // Exact match?
    } else if (edata.sqlerrcode === sqlerrstate) {
      return true;
    // Category match?
    } else if ((sqlerrstate & -4096) === 0 && (edata.sqlerrcode & 4095) === sqlerrstate) {
      return true;
    }
  }
  return false;
}

/**
 * exec_toplevel_block      Execute the toplevel block
 *
 * This is intentionally equivalent to executing exec_stmts() with a
 * list consisting of the one statement.  One tiny difference is that
 * we do not bother to save the entry value of estate->err_stmt;
 * that's assumed to be NULL.
 */
export function exec_toplevel_block(estate: PLpgSQL_execstate, block: PLpgSQL_stmt_block): number {
  let rc: number = 0;
  estate.err_stmt = block as any as PLpgSQL_stmt;
  // Let the plugin know that we are about to execute this statement
  if (plpgsql_plugin_ptr[0] !== null && plpgsql_plugin_ptr[0].stmt_beg !== null) {
    plpgsql_plugin_ptr[0].stmt_beg(estate, block as any as PLpgSQL_stmt);
  }
  CHECK_FOR_INTERRUPTS();
  rc = exec_stmt_block(estate, block);
  // Let the plugin know that we have finished executing this statement
  if (plpgsql_plugin_ptr[0] !== null && plpgsql_plugin_ptr[0].stmt_end !== null) {
    plpgsql_plugin_ptr[0].stmt_end(estate, block as any as PLpgSQL_stmt);
  }
  estate.err_stmt = null;
  return rc;
}

/** exec_stmt_block      Execute a block of statements */
export function exec_stmt_block(estate: PLpgSQL_execstate, block: PLpgSQL_stmt_block): number {
  let rc: number = -1;
  let i: number = 0;
  // First initialize all variables declared in this block
  estate.err_text = $("during statement block local variable initialization");
  for (i = 0; i < block.n_initvars; i++) {
    const n: number = block.initvarnos[i];
    const datum: PLpgSQL_datum = estate.datums[n];
    // The set of dtypes handled here must match plpgsql_add_initdatums().
    //
    // Note that we currently don't support promise datums within blocks,
    // only at a function's outermost scope, so we needn't handle those
    // here.
    //
    // Since RECFIELD isn't a supported case either, it's okay to cast the
    // PLpgSQL_datum to PLpgSQL_variable.
    estate.err_var = datum as any as PLpgSQL_variable;
    switch (datum.dtype) {
      case PLPGSQL_DTYPE_VAR:
        {
          const var_: PLpgSQL_var = datum as any as PLpgSQL_var;
          // Free any old value, in case re-entering block, and
          // initialize to NULL
          assign_simple_var(estate, var_, 0, true, false);
          if (var_.default_val === null) {
            // If needed, give the datatype a chance to reject
            // NULLs, by assigning a NULL to the variable.  We
            // claim the value is of type UNKNOWN, not the var's
            // datatype, else coercion will be skipped.
            if (var_.datatype.typtype === TYPTYPE_DOMAIN) {
              exec_assign_value(estate, var_ as any as PLpgSQL_datum, 0, true, UNKNOWNOID, -1);
            }
            // parser should have rejected NOT NULL
          } else {
            exec_assign_expr(estate, var_ as any as PLpgSQL_datum, var_.default_val);
          }
        }
        break;
      case PLPGSQL_DTYPE_REC:
        {
          const rec: PLpgSQL_rec = datum as any as PLpgSQL_rec;
          // Deletion of any existing object will be handled during
          // the assignments below, and in some cases it's more
          // efficient for us not to get rid of it beforehand.
          if (rec.default_val === null) {
            // If needed, give the datatype a chance to reject
            // NULLs, by assigning a NULL to the variable.
            exec_move_row(estate, rec as any as PLpgSQL_variable, null, null);
            // parser should have rejected NOT NULL
          } else {
            exec_assign_expr(estate, rec as any as PLpgSQL_datum, rec.default_val);
          }
        }
        break;
      default:
        throw elog(21, $c, 1798, 'exec_stmt_block')("unrecognized dtype: %d", datum.dtype);
    }
  }
  estate.err_var = null;
  if (block.exceptions) {
    // Execute the statements in the block's body inside a sub-transaction
    const oldcontext: MemoryContextData = CurrentMemoryContext;
    const oldowner: ResourceOwnerData = CurrentResourceOwner;
    const old_eval_econtext: ExprContext = estate.eval_econtext;
    const save_cur_error: ErrorData = estate.cur_error;
    let stmt_mcontext: MemoryContextData = null;
    estate.err_text = $("during statement block entry");
    // We will need a stmt_mcontext to hold the error data if an error
    // occurs.  It seems best to force it to exist before entering the
    // subtransaction, so that we reduce the risk of out-of-memory during
    // error recovery, and because this greatly simplifies restoring the
    // stmt_mcontext stack to the correct state after an error.  We can
    // ameliorate the cost of this by allowing the called statements to
    // use this mcontext too; so we don't push it down here.
    stmt_mcontext = get_stmt_mcontext(estate);
    BeginInternalSubTransaction(null);
    // Want to run statements inside function's memory context
    MemoryContextSwitchTo(oldcontext);
    const $ctx1 = tryStart();
    try {
      {
        // We need to run the block's statements with a new eval_econtext
        // that belongs to the current subtransaction; if we try to use
        // the outer econtext then ExprContext shutdown callbacks will be
        // called at the wrong times.
        plpgsql_create_econtext(estate);
        estate.err_text = null;
        // Run the block's statements
        rc = exec_stmts(estate, block.body);
        estate.err_text = $("during statement block exit");
        // If the block ended with RETURN, we may need to copy the return
        // value out of the subtransaction eval_context.  We can avoid a
        // physical copy if the value happens to be a R/W expanded object.
        if (rc === PLPGSQL_RC_RETURN && !estate.retisset && !estate.retisnull) {
          const resTypLen = [0];
          const resTypByVal = [false];
          get_typlenbyval(estate.rettype, resTypLen, resTypByVal);
          estate.retval = datumTransfer(estate.retval, resTypByVal[0], resTypLen[0]);
        }
        // Commit the inner transaction, return to outer xact context
        ReleaseCurrentSubTransaction();
        MemoryContextSwitchTo(oldcontext);
        set_CurrentResourceOwner(oldowner);
        // Assert that the stmt_mcontext stack is unchanged
        // Revert to outer eval_econtext.  (The inner one was
        // automatically cleaned up during subxact exit.)
        estate.eval_econtext = old_eval_econtext;
      }
    } catch ($e) {
      catchError($e, $ctx1);
      {
        let edata: ErrorData = null;
        let e: ListCell = null;
        estate.err_text = $("during exception cleanup");
        // Save error info in our stmt_mcontext
        MemoryContextSwitchTo(stmt_mcontext);
        edata = CopyErrorData();
        FlushErrorState();
        // Abort the inner transaction
        RollbackAndReleaseCurrentSubTransaction();
        MemoryContextSwitchTo(oldcontext);
        set_CurrentResourceOwner(oldowner);
        // Set up the stmt_mcontext stack as though we had restored our
        // previous state and then done push_stmt_mcontext().  The push is
        // needed so that statements in the exception handler won't
        // clobber the error data that's in our stmt_mcontext.
        estate.stmt_mcontext_parent = stmt_mcontext;
        estate.stmt_mcontext = null;
        // Now we can delete any nested stmt_mcontexts that might have
        // been created as children of ours.  (Note: we do not immediately
        // release any statement-lifespan data that might have been left
        // behind in stmt_mcontext itself.  We could attempt that by doing
        // a MemoryContextReset on it before collecting the error data
        // above, but it seems too risky to do any significant amount of
        // work before collecting the error.)
        MemoryContextDeleteChildren(stmt_mcontext);
        // Revert to outer eval_econtext
        estate.eval_econtext = old_eval_econtext;
        // Must clean up the econtext too.  However, any tuple table made
        // in the subxact will have been thrown away by SPI during subxact
        // abort, so we don't need to (and mustn't try to) free the
        // eval_tuptable.
        estate.eval_tuptable = null;
        exec_eval_cleanup(estate);
        // Look for a matching exception handler
        for (let e__state = { l: block.exceptions.exc_list, i: 0 } as ForEachState; e__state.l !== null && e__state.i < e__state.l.length ? (e = ListCell.at(e__state.l.elements, e__state.i), 1) : (e = null, 0); e__state.i++) {
          const exception: PLpgSQL_exception = e.ptr_value;
          if (exception_matches_conditions(edata, exception.conditions)) {
            // Initialize the magic SQLSTATE and SQLERRM variables for
            // the exception block; this also frees values from any
            // prior use of the same exception. We needn't do this
            // until we have found a matching exception.
            let state_var: PLpgSQL_var = null;
            let errm_var: PLpgSQL_var = null;
            state_var = estate.datums[block.exceptions.sqlstate_varno] as any as PLpgSQL_var;
            errm_var = estate.datums[block.exceptions.sqlerrm_varno] as any as PLpgSQL_var;
            assign_text_var(estate, state_var, unpack_sql_state(edata.sqlerrcode));
            assign_text_var(estate, errm_var, edata.message);
            // Also set up cur_error so the error data is accessible
            // inside the handler.
            estate.cur_error = edata;
            estate.err_text = null;
            rc = exec_stmts(estate, exception.action);
            break;
          }
        }
        // Restore previous state of cur_error, whether or not we executed
        // a handler.  This is needed in case an error got thrown from
        // some inner block's exception handler.
        estate.cur_error = save_cur_error;
        // If no match found, re-throw the error
        if (e === null) {
          ReThrowError(edata);
        }
        // Restore stmt_mcontext stack and release the error data
        pop_stmt_mcontext(estate);
        MemoryContextReset(stmt_mcontext);
      }
    }
    tryEnd($ctx1);
  } else {
    // Just execute the statements in the block's body
    estate.err_text = null;
    rc = exec_stmts(estate, block.body);
  }
  estate.err_text = null;
  // Handle the return code.  This is intentionally different from
  // LOOP_RC_PROCESSING(): CONTINUE never matches a block, and EXIT matches
  // a block only if there is a label match.
  switch (rc) {
    case PLPGSQL_RC_OK:
    case PLPGSQL_RC_RETURN:
    case PLPGSQL_RC_CONTINUE:
      return rc;
    case PLPGSQL_RC_EXIT:
      if (estate.exitlabel === null) {
        return PLPGSQL_RC_EXIT;
      }
      if (block.label === null) {
        return PLPGSQL_RC_EXIT;
      }
      if (strcmp(block.label, estate.exitlabel) !== 0) {
        return PLPGSQL_RC_EXIT;
      }
      estate.exitlabel = null;
      return PLPGSQL_RC_OK;
    default:
      throw elog(21, $c, 2022, 'exec_stmt_block')("unrecognized rc: %d", rc);
  }
  return PLPGSQL_RC_OK;
}

/**
 * exec_stmts      Iterate over a list of statements
 *       as long as their return code is OK
 */
export function exec_stmts(estate: PLpgSQL_execstate, stmts: List): number {
  const save_estmt: PLpgSQL_stmt = estate.err_stmt;
  let s: ListCell = null;
  if (stmts === null) {
    // Ensure we do a CHECK_FOR_INTERRUPTS() even though there is no
    // statement.  This prevents hangup in a tight loop if, for instance,
    // there is a LOOP construct with an empty body.
    CHECK_FOR_INTERRUPTS();
    return PLPGSQL_RC_OK;
  }
  for (let s__state = { l: stmts, i: 0 } as ForEachState; s__state.l !== null && s__state.i < s__state.l.length ? (s = ListCell.at(s__state.l.elements, s__state.i), 1) : (s = null, 0); s__state.i++) {
    const stmt: PLpgSQL_stmt = s.ptr_value;
    let rc: number = 0;
    estate.err_stmt = stmt;
    // Let the plugin know that we are about to execute this statement
    if (plpgsql_plugin_ptr[0] !== null && plpgsql_plugin_ptr[0].stmt_beg !== null) {
      plpgsql_plugin_ptr[0].stmt_beg(estate, stmt);
    }
    CHECK_FOR_INTERRUPTS();
    switch (stmt.cmd_type) {
      case PLPGSQL_STMT_BLOCK:
        rc = exec_stmt_block(estate, stmt as any as PLpgSQL_stmt_block);
        break;
      case PLPGSQL_STMT_ASSIGN:
        rc = exec_stmt_assign(estate, stmt as any as PLpgSQL_stmt_assign);
        break;
      case PLPGSQL_STMT_PERFORM:
        rc = exec_stmt_perform(estate, stmt as any as PLpgSQL_stmt_perform);
        break;
      case PLPGSQL_STMT_CALL:
        rc = exec_stmt_call(estate, stmt as any as PLpgSQL_stmt_call);
        break;
      case PLPGSQL_STMT_GETDIAG:
        rc = exec_stmt_getdiag(estate, stmt as any as PLpgSQL_stmt_getdiag);
        break;
      case PLPGSQL_STMT_IF:
        rc = exec_stmt_if(estate, stmt as any as PLpgSQL_stmt_if);
        break;
      case PLPGSQL_STMT_CASE:
        rc = exec_stmt_case(estate, stmt as any as PLpgSQL_stmt_case);
        break;
      case PLPGSQL_STMT_LOOP:
        rc = exec_stmt_loop(estate, stmt as any as PLpgSQL_stmt_loop);
        break;
      case PLPGSQL_STMT_WHILE:
        rc = exec_stmt_while(estate, stmt as any as PLpgSQL_stmt_while);
        break;
      case PLPGSQL_STMT_FORI:
        rc = exec_stmt_fori(estate, stmt as any as PLpgSQL_stmt_fori);
        break;
      case PLPGSQL_STMT_FORS:
        rc = exec_stmt_fors(estate, stmt as any as PLpgSQL_stmt_fors);
        break;
      case PLPGSQL_STMT_FORC:
        rc = exec_stmt_forc(estate, stmt as any as PLpgSQL_stmt_forc);
        break;
      case PLPGSQL_STMT_FOREACH_A:
        rc = exec_stmt_foreach_a(estate, stmt as any as PLpgSQL_stmt_foreach_a);
        break;
      case PLPGSQL_STMT_EXIT:
        rc = exec_stmt_exit(estate, stmt as any as PLpgSQL_stmt_exit);
        break;
      case PLPGSQL_STMT_RETURN:
        rc = exec_stmt_return(estate, stmt as any as PLpgSQL_stmt_return);
        break;
      case PLPGSQL_STMT_RETURN_NEXT:
        rc = exec_stmt_return_next(estate, stmt as any as PLpgSQL_stmt_return_next);
        break;
      case PLPGSQL_STMT_RETURN_QUERY:
        rc = exec_stmt_return_query(estate, stmt as any as PLpgSQL_stmt_return_query);
        break;
      case PLPGSQL_STMT_RAISE:
        rc = exec_stmt_raise(estate, stmt as any as PLpgSQL_stmt_raise);
        break;
      case PLPGSQL_STMT_ASSERT:
        rc = exec_stmt_assert(estate, stmt as any as PLpgSQL_stmt_assert);
        break;
      case PLPGSQL_STMT_EXECSQL:
        rc = exec_stmt_execsql(estate, stmt as any as PLpgSQL_stmt_execsql);
        break;
      case PLPGSQL_STMT_DYNEXECUTE:
        rc = exec_stmt_dynexecute(estate, stmt as any as PLpgSQL_stmt_dynexecute);
        break;
      case PLPGSQL_STMT_DYNFORS:
        rc = exec_stmt_dynfors(estate, stmt as any as PLpgSQL_stmt_dynfors);
        break;
      case PLPGSQL_STMT_OPEN:
        rc = exec_stmt_open(estate, stmt as any as PLpgSQL_stmt_open);
        break;
      case PLPGSQL_STMT_FETCH:
        rc = exec_stmt_fetch(estate, stmt as any as PLpgSQL_stmt_fetch);
        break;
      case PLPGSQL_STMT_CLOSE:
        rc = exec_stmt_close(estate, stmt as any as PLpgSQL_stmt_close);
        break;
      case PLPGSQL_STMT_COMMIT:
        rc = exec_stmt_commit(estate, stmt as any as PLpgSQL_stmt_commit);
        break;
      case PLPGSQL_STMT_ROLLBACK:
        rc = exec_stmt_rollback(estate, stmt as any as PLpgSQL_stmt_rollback);
        break;
      default:
        // point err_stmt to parent, since this one seems corrupt
        estate.err_stmt = save_estmt;
        throw elog(21, $c, 2177, 'exec_stmts')("unrecognized cmd_type: %d", stmt.cmd_type);
        rc = -1; // keep compiler quiet
    }
    // Let the plugin know that we have finished executing this statement
    if (plpgsql_plugin_ptr[0] !== null && plpgsql_plugin_ptr[0].stmt_end !== null) {
      plpgsql_plugin_ptr[0].stmt_end(estate, stmt);
    }
    if (rc !== PLPGSQL_RC_OK) {
      estate.err_stmt = save_estmt;
      return rc;
    }
  }
  // end of loop over statements
  estate.err_stmt = save_estmt;
  return PLPGSQL_RC_OK;
}

/**
 * exec_stmt_assign      Evaluate an expression and
 *         put the result into a variable.
 */
export function exec_stmt_assign(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_assign): number {
  exec_assign_expr(estate, estate.datums[stmt.varno], stmt.expr);
  return PLPGSQL_RC_OK;
}

/**
 * exec_stmt_perform    Evaluate query and discard result (but set
 *             FOUND depending on whether at least one row
 *             was returned).
 */
export function exec_stmt_perform(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_perform): number {
  const expr: PLpgSQL_expr = stmt.expr;
  exec_run_select(estate, expr, 0, null);
  exec_set_found(estate, estate.eval_processed !== 0n);
  exec_eval_cleanup(estate);
  return PLPGSQL_RC_OK;
}

/**
 * exec_stmt_call
 *
 * NOTE: this is used for both CALL and DO statements.
 */
export function exec_stmt_call(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_call): number {
  const expr: PLpgSQL_expr = stmt.expr;
  let before_lxid: LocalTransactionId = 0;
  let after_lxid: LocalTransactionId = 0;
  let paramLI: ParamListInfoData = null;
  let rc: number = 0;
  // Make a plan if we don't have one already.
  if (expr.plan === null) {
    exec_prepare_plan(estate, expr, 0);
  }
  // A CALL or DO can never be a simple expression.
  // Also construct a DTYPE_ROW datum representing the plpgsql variables
  // associated with the procedure's output arguments.  Then we can use
  // exec_move_row() to do the assignments.
  if (stmt.is_call && stmt.target === null) {
    stmt.target = make_callstmt_target(estate, expr);
  }
  paramLI = setup_param_list(estate, expr);
  before_lxid = MyProc.$m.getU32(MyProc.$o + 56 /* vxid.lxid */);
  const options = new SPIExecuteOptions();
  // If we have a procedure-lifespan resowner, use that to hold the refcount
  // for the plan.  This avoids refcount leakage complaints if the called
  // procedure ends the current transaction.
  //
  // Also, tell SPI to allow non-atomic execution.
  options.params = paramLI;
  options.read_only = estate.readonly_func;
  options.allow_nonatomic = true;
  options.owner = estate.procedure_resowner;
  rc = SPI_execute_plan_extended(expr.plan, options);
  if (rc < 0) {
    throw elog(21, $c, 2284, 'exec_stmt_call')("SPI_execute_plan_extended failed executing query \"%s\": %s", expr.query, SPI_result_code_string(rc));
  }
  after_lxid = MyProc.$m.getU32(MyProc.$o + 56 /* vxid.lxid */);
  if (before_lxid !== after_lxid) {
    // If we are in a new transaction after the call, we need to build new
    // simple-expression infrastructure.
    estate.simple_eval_estate = null;
    estate.simple_eval_resowner = null;
    plpgsql_create_econtext(estate);
  }
  // Check result rowcount; if there's one row, assign procedure's output
  // values back to the appropriate variables.
  if (SPI_processed === 1n) {
    const tuptab: SPITupleTable = SPI_tuptable;
    if (!stmt.is_call) {
      throw elog(21, $c, 2309, 'exec_stmt_call')("DO statement returned a row");
    }
    exec_move_row(estate, stmt.target, tuptab.vals[0], tuptab.tupdesc);
  } else if (SPI_processed > 1n) {
    throw elog(21, $c, 2314, 'exec_stmt_call')("procedure call returned more than one row");
  }
  exec_eval_cleanup(estate);
  SPI_freetuptable(SPI_tuptable);
  return PLPGSQL_RC_OK;
}

/**
 * We construct a DTYPE_ROW datum representing the plpgsql variables
 * associated with the procedure's output arguments.  Then we can use
 * exec_move_row() to do the assignments.
 */
export function make_callstmt_target(estate: PLpgSQL_execstate, expr: PLpgSQL_expr): PLpgSQL_variable {
  let cplan: CachedPlan = null;
  let pstmt: PlannedStmt = null;
  let stmt: CallStmt = null;
  let funcexpr: FuncExpr = null;
  let func_tuple: HeapTupleData = null;
  const argtypes = [null] as Arr<Arr<Oid>>;
  const argnames = [null] as Arr<Arr<Ptr>>;
  const argmodes = [null] as Arr<Ptr>;
  let numargs: number = 0;
  let oldcontext: MemoryContextData = null;
  let row: PLpgSQL_row = null;
  let nfields: number = 0;
  let i: number = 0;
  // Use eval_mcontext for any cruft accumulated here
  oldcontext = MemoryContextSwitchTo(estate.eval_econtext.ecxt_per_tuple_memory);
  // Get the parsed CallStmt, and look up the called procedure.  We use
  // SPI_plan_get_cached_plan to cover the edge case where expr->plan is
  // already stale and needs to be updated.
  cplan = SPI_plan_get_cached_plan(expr.plan);
  if (cplan === null || list_length(cplan.stmt_list) !== 1) {
    throw elog(21, $c, 2354, 'make_callstmt_target')("query for CALL statement is not a CallStmt");
  }
  pstmt = list_nth_cell(cplan.stmt_list, 0).ptr_value;
  stmt = pstmt.utilityStmt as any as CallStmt;
  if (stmt === null || (stmt as any as Node).type !== T_CallStmt) {
    throw elog(21, $c, 2358, 'make_callstmt_target')("query for CALL statement is not a CallStmt");
  }
  funcexpr = stmt.funcexpr;
  func_tuple = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcexpr.funcid));
  if (func_tuple === null) {
    throw elog(21, $c, 2365, 'make_callstmt_target')("cache lookup failed for function %u", funcexpr.funcid);
  }
  // Get the argument names and modes, so that we can deliver on-point error
  // messages when something is wrong.
  numargs = get_func_arg_info(func_tuple, argtypes, argnames, argmodes);
  ReleaseSysCache(func_tuple);
  // Begin constructing row Datum; keep it in fn_cxt so it's adequately
  // long-lived.
  MemoryContextSwitchTo(estate.func.fn_cxt);
  row = new PLpgSQL_row();
  row.dtype = PLPGSQL_DTYPE_ROW;
  row.refname = $("(unnamed row)");
  row.lineno = -1;
  row.varnos = numbers(Int32Array, numargs);
  MemoryContextSwitchTo(estate.eval_econtext.ecxt_per_tuple_memory);
  // Examine procedure's argument list.  Each output arg position should be
  // an unadorned plpgsql variable (Datum), which we can insert into the row
  // Datum.
  nfields = 0;
  for (i = 0; i < numargs; i++) {
    if (argmodes[0] !== null && (argmodes[0].$i8(i) === PROARGMODE_INOUT || argmodes[0].$i8(i) === PROARGMODE_OUT)) {
      const n: Node = list_nth(stmt.outargs, nfields);
      if (n.type === T_Param) {
        const param: Param = n as any as Param;
        let dno: number = 0;
        // paramid is offset by 1 (see make_datum_param())
        dno = param.paramid - 1;
        // must check assignability now, because grammar can't
        exec_check_assignable(estate, dno);
        row.varnos[nfields++] = dno;
      } else {
        // report error using parameter name, if available
        if (argnames[0] !== null && argnames[0][i] !== null && argnames[0][i].$i8(0) !== 0) {
          throw ereport(21, $c, 2419, 'make_callstmt_target')(errcode(16801924), errmsg("procedure parameter \"%s\" is an output parameter but corresponding argument is not writable", argnames[0][i]));
        } else {
          throw ereport(21, $c, 2424, 'make_callstmt_target')(errcode(16801924), errmsg("procedure parameter %d is an output parameter but corresponding argument is not writable", i + 1));
        }
      }
    }
  }
  row.nfields = nfields;
  ReleaseCachedPlan(cplan, CurrentResourceOwner);
  MemoryContextSwitchTo(oldcontext);
  return row as any as PLpgSQL_variable;
}

/**
 * exec_stmt_getdiag          Put internal PG information into
 *                   specified variables.
 */
export function exec_stmt_getdiag(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_getdiag): number {
  let lc: ListCell = null;
  // GET STACKED DIAGNOSTICS is only valid inside an exception handler.
  //
  // Note: we trust the grammar to have disallowed the relevant item kinds
  // if not is_stacked, otherwise we'd dump core below.
  if (stmt.is_stacked && estate.cur_error === null) {
    throw ereport(21, $c, 2460, 'exec_stmt_getdiag')(errcode(33557120), errmsg("GET STACKED DIAGNOSTICS cannot be used outside an exception handler"));
  }
  for (let lc__state = { l: stmt.diag_items, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const diag_item: PLpgSQL_diag_item = lc.ptr_value;
    const var_: PLpgSQL_datum = estate.datums[diag_item.target];
    switch (diag_item.kind) {
      case PLPGSQL_GETDIAG_ROW_COUNT:
        exec_assign_value(estate, var_, UInt64GetDatum(estate.eval_processed), false, INT8OID, -1);
        break;
      case PLPGSQL_GETDIAG_ROUTINE_OID:
        exec_assign_value(estate, var_, ObjectIdGetDatum(estate.func.fn_oid), false, OIDOID, -1);
        break;
      case PLPGSQL_GETDIAG_ERROR_CONTEXT:
        exec_assign_c_string(estate, var_, estate.cur_error.context);
        break;
      case PLPGSQL_GETDIAG_ERROR_DETAIL:
        exec_assign_c_string(estate, var_, estate.cur_error.detail);
        break;
      case PLPGSQL_GETDIAG_ERROR_HINT:
        exec_assign_c_string(estate, var_, estate.cur_error.hint);
        break;
      case PLPGSQL_GETDIAG_RETURNED_SQLSTATE:
        exec_assign_c_string(estate, var_, unpack_sql_state(estate.cur_error.sqlerrcode));
        break;
      case PLPGSQL_GETDIAG_COLUMN_NAME:
        exec_assign_c_string(estate, var_, estate.cur_error.column_name);
        break;
      case PLPGSQL_GETDIAG_CONSTRAINT_NAME:
        exec_assign_c_string(estate, var_, estate.cur_error.constraint_name);
        break;
      case PLPGSQL_GETDIAG_DATATYPE_NAME:
        exec_assign_c_string(estate, var_, estate.cur_error.datatype_name);
        break;
      case PLPGSQL_GETDIAG_MESSAGE_TEXT:
        exec_assign_c_string(estate, var_, estate.cur_error.message);
        break;
      case PLPGSQL_GETDIAG_TABLE_NAME:
        exec_assign_c_string(estate, var_, estate.cur_error.table_name);
        break;
      case PLPGSQL_GETDIAG_SCHEMA_NAME:
        exec_assign_c_string(estate, var_, estate.cur_error.schema_name);
        break;
      case PLPGSQL_GETDIAG_CONTEXT:
        {
          let contextstackstr: Ptr = null;
          let oldcontext: MemoryContextData = null;
          // Use eval_mcontext for short-lived string
          oldcontext = MemoryContextSwitchTo(estate.eval_econtext.ecxt_per_tuple_memory);
          contextstackstr = GetErrorContextStack();
          MemoryContextSwitchTo(oldcontext);
          exec_assign_c_string(estate, var_, contextstackstr);
        }
        break;
      default:
        throw elog(21, $c, 2548, 'exec_stmt_getdiag')("unrecognized diagnostic item kind: %d", diag_item.kind);
    }
  }
  exec_eval_cleanup(estate);
  return PLPGSQL_RC_OK;
}

/**
 * exec_stmt_if        Evaluate a bool expression and
 *         execute the true or false body
 *         conditionally.
 */
export function exec_stmt_if(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_if): number {
  let value: boolean = false;
  const isnull = [false];
  let lc: ListCell = null;
  value = exec_eval_boolean(estate, stmt.cond, isnull);
  exec_eval_cleanup(estate);
  if (!isnull[0] && value) {
    return exec_stmts(estate, stmt.then_body);
  }
  for (let lc__state = { l: stmt.elsif_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const elif: PLpgSQL_if_elsif = lc.ptr_value;
    value = exec_eval_boolean(estate, elif.cond, isnull);
    exec_eval_cleanup(estate);
    if (!isnull[0] && value) {
      return exec_stmts(estate, elif.stmts);
    }
  }
  return exec_stmts(estate, stmt.else_body);
}

/** exec_stmt_case */
export function exec_stmt_case(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_case): number {
  let t_var: PLpgSQL_var = null;
  const isnull = [false];
  let l: ListCell = null;
  if (stmt.t_expr !== null) {
    // simple case
    let t_val: Datum = 0;
    const t_typoid = [0];
    const t_typmod = [0];
    t_val = exec_eval_expr(estate, stmt.t_expr, isnull, t_typoid, t_typmod);
    t_var = estate.datums[stmt.t_varno] as any as PLpgSQL_var;
    // When expected datatype is different from real, change it. Note that
    // what we're modifying here is an execution copy of the datum, so
    // this doesn't affect the originally stored function parse tree. (In
    // theory, if the expression datatype keeps changing during execution,
    // this could cause a function-lifespan memory leak.  Doesn't seem
    // worth worrying about though.)
    if (t_var.datatype.typoid !== t_typoid[0] || t_var.datatype.atttypmod !== t_typmod[0]) {
      t_var.datatype = plpgsql_build_datatype(t_typoid[0], t_typmod[0], estate.func.fn_input_collation, null);
    }
    // now we can assign to the variable
    exec_assign_value(estate, t_var as any as PLpgSQL_datum, t_val, isnull[0], t_typoid[0], t_typmod[0]);
    exec_eval_cleanup(estate);
  }
  // Now search for a successful WHEN clause
  for (let l__state = { l: stmt.case_when_list, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const cwt: PLpgSQL_case_when = l.ptr_value;
    let value: boolean = false;
    value = exec_eval_boolean(estate, cwt.expr, isnull);
    exec_eval_cleanup(estate);
    if (!isnull[0] && value) {
      // Found it
      // We can now discard any value we had for the temp variable
      if (t_var !== null) {
        assign_simple_var(estate, t_var, 0, true, false);
      }
      // Evaluate the statement(s), and we're done
      return exec_stmts(estate, cwt.stmts);
    }
  }
  // We can now discard any value we had for the temp variable
  if (t_var !== null) {
    assign_simple_var(estate, t_var, 0, true, false);
  }
  // SQL2003 mandates this error if there was no ELSE clause
  if (!stmt.have_else) {
    throw ereport(21, $c, 2666, 'exec_stmt_case')(errcode(2), errmsg("case not found"), errhint("CASE statement is missing ELSE part."));
  }
  // Evaluate the ELSE statements, and we're done
  return exec_stmts(estate, stmt.else_stmts);
}

/**
 * exec_stmt_loop      Loop over statements until
 *         an exit occurs.
 */
export function exec_stmt_loop(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_loop): number {
  let rc: number = PLPGSQL_RC_OK;
  for (;;) {
    rc = exec_stmts(estate, stmt.body);
    if (rc === PLPGSQL_RC_RETURN) {
      break;
    } else if (rc === PLPGSQL_RC_EXIT) {
      if (estate.exitlabel === null) {
        rc = PLPGSQL_RC_OK;
        break;
      } else if (stmt.label !== null && strcmp(stmt.label, estate.exitlabel) === 0) {
        estate.exitlabel = null;
        rc = PLPGSQL_RC_OK;
        break;
      } else {
        break;
      }
    } else if (rc === PLPGSQL_RC_CONTINUE) {
      if (estate.exitlabel === null) {
        rc = PLPGSQL_RC_OK;
      } else if (stmt.label !== null && strcmp(stmt.label, estate.exitlabel) === 0) {
        estate.exitlabel = null;
        rc = PLPGSQL_RC_OK;
      } else {
        break;
      }
    } else {
    }
  }
  return rc;
}

/**
 * exec_stmt_while      Loop over statements as long
 *         as an expression evaluates to
 *         true or an exit occurs.
 */
export function exec_stmt_while(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_while): number {
  let rc: number = PLPGSQL_RC_OK;
  for (;;) {
    let value: boolean = false;
    const isnull = [false];
    value = exec_eval_boolean(estate, stmt.cond, isnull);
    exec_eval_cleanup(estate);
    if (isnull[0] || !value) {
      break;
    }
    rc = exec_stmts(estate, stmt.body);
    if (rc === PLPGSQL_RC_RETURN) {
      break;
    } else if (rc === PLPGSQL_RC_EXIT) {
      if (estate.exitlabel === null) {
        rc = PLPGSQL_RC_OK;
        break;
      } else if (stmt.label !== null && strcmp(stmt.label, estate.exitlabel) === 0) {
        estate.exitlabel = null;
        rc = PLPGSQL_RC_OK;
        break;
      } else {
        break;
      }
    } else if (rc === PLPGSQL_RC_CONTINUE) {
      if (estate.exitlabel === null) {
        rc = PLPGSQL_RC_OK;
      } else if (stmt.label !== null && strcmp(stmt.label, estate.exitlabel) === 0) {
        estate.exitlabel = null;
        rc = PLPGSQL_RC_OK;
      } else {
        break;
      }
    } else {
    }
  }
  return rc;
}

/**
 * exec_stmt_fori      Iterate an integer variable
 *         from a lower to an upper value
 *         incrementing or decrementing by the BY value
 */
export function exec_stmt_fori(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_fori): number {
  let var_: PLpgSQL_var = null;
  let value: Datum = 0;
  const isnull = [false];
  const valtype = [0];
  const valtypmod = [0];
  let loop_value: number = 0;
  let end_value: number = 0;
  let step_value: number = 0;
  let found: boolean = false;
  let rc: number = PLPGSQL_RC_OK;
  var_ = estate.datums[stmt.var.dno] as any as PLpgSQL_var;
  // Get the value of the lower bound
  value = exec_eval_expr(estate, stmt.lower, isnull, valtype, valtypmod);
  value = exec_cast_value(estate, value, isnull, valtype[0], valtypmod[0], var_.datatype.typoid, var_.datatype.atttypmod);
  if (isnull[0]) {
    throw ereport(21, $c, 2760, 'exec_stmt_fori')(errcode(67108994), errmsg("lower bound of FOR loop cannot be null"));
  }
  loop_value = DatumGetInt32(value);
  exec_eval_cleanup(estate);
  // Get the value of the upper bound
  value = exec_eval_expr(estate, stmt.upper, isnull, valtype, valtypmod);
  value = exec_cast_value(estate, value, isnull, valtype[0], valtypmod[0], var_.datatype.typoid, var_.datatype.atttypmod);
  if (isnull[0]) {
    throw ereport(21, $c, 2776, 'exec_stmt_fori')(errcode(67108994), errmsg("upper bound of FOR loop cannot be null"));
  }
  end_value = DatumGetInt32(value);
  exec_eval_cleanup(estate);
  // Get the step value
  if (stmt.step) {
    value = exec_eval_expr(estate, stmt.step, isnull, valtype, valtypmod);
    value = exec_cast_value(estate, value, isnull, valtype[0], valtypmod[0], var_.datatype.typoid, var_.datatype.atttypmod);
    if (isnull[0]) {
      throw ereport(21, $c, 2794, 'exec_stmt_fori')(errcode(67108994), errmsg("BY value of FOR loop cannot be null"));
    }
    step_value = DatumGetInt32(value);
    exec_eval_cleanup(estate);
    if (step_value <= 0) {
      throw ereport(21, $c, 2800, 'exec_stmt_fori')(errcode(50856066), errmsg("BY value of FOR loop must be greater than zero"));
    }
  } else {
    step_value = 1;
  }
  // Now do the loop
  for (;;) {
    // Check against upper bound
    if (stmt.reverse) {
      if (loop_value < end_value) {
        break;
      }
    } else {
      if (loop_value > end_value) {
        break;
      }
    }
    found = true; // looped at least once
    // Assign current value to loop var
    assign_simple_var(estate, var_, Int32GetDatum(loop_value), false, false);
    // Execute the statements
    rc = exec_stmts(estate, stmt.body);
    if (rc === PLPGSQL_RC_RETURN) {
      break;
    } else if (rc === PLPGSQL_RC_EXIT) {
      if (estate.exitlabel === null) {
        rc = PLPGSQL_RC_OK;
        break;
      } else if (stmt.label !== null && strcmp(stmt.label, estate.exitlabel) === 0) {
        estate.exitlabel = null;
        rc = PLPGSQL_RC_OK;
        break;
      } else {
        break;
      }
    } else if (rc === PLPGSQL_RC_CONTINUE) {
      if (estate.exitlabel === null) {
        rc = PLPGSQL_RC_OK;
      } else if (stmt.label !== null && strcmp(stmt.label, estate.exitlabel) === 0) {
        estate.exitlabel = null;
        rc = PLPGSQL_RC_OK;
      } else {
        break;
      }
    } else {
    }
    // Increase/decrease loop value, unless it would overflow, in which
    // case exit the loop.
    if (stmt.reverse) {
      if (loop_value < PG_INT32_MIN + step_value) {
        break;
      }
      loop_value -= step_value;
    } else {
      if (loop_value > PG_INT32_MAX - step_value) {
        break;
      }
      loop_value += step_value;
    }
  }
  // Set the FOUND variable to indicate the result of executing the loop
  // (namely, whether we looped one or more times). This must be set here so
  // that it does not interfere with the value of the FOUND variable inside
  // the loop processing itself.
  exec_set_found(estate, found);
  return rc;
}

/**
 * exec_stmt_fors      Execute a query, assign each
 *         tuple to a record or row and
 *         execute a group of statements
 *         for it.
 */
export function exec_stmt_fors(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_fors): number {
  const portal = [null] as Arr<PortalData>;
  let rc: number = 0;
  // Open the implicit cursor for the statement using exec_run_select
  exec_run_select(estate, stmt.query, 0, portal);
  // Execute the loop
  rc = exec_for_query(estate, stmt as any as PLpgSQL_stmt_forq, portal[0], true);
  // Close the implicit cursor
  SPI_cursor_close(portal[0]);
  return rc;
}

/** exec_stmt_forc      Execute a loop for each row from a cursor. */
export function exec_stmt_forc(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_forc): number {
  let curvar: PLpgSQL_var = null;
  let stmt_mcontext: MemoryContextData = null;
  let curname: Ptr = null;
  let query: PLpgSQL_expr = null;
  let paramLI: ParamListInfoData = null;
  let portal: PortalData = null;
  let rc: number = 0;
  // Get the cursor variable and if it has an assigned name, check
  // that it's not in use currently.
  curvar = estate.datums[stmt.curvar] as any as PLpgSQL_var;
  if (!curvar.isnull) {
    let oldcontext: MemoryContextData = null;
    // We only need stmt_mcontext to hold the cursor name string
    stmt_mcontext = get_stmt_mcontext(estate);
    oldcontext = MemoryContextSwitchTo(stmt_mcontext);
    curname = text_to_cstring(DatumGetPointer(curvar.value));
    MemoryContextSwitchTo(oldcontext);
    if (SPI_cursor_find(curname) !== null) {
      throw ereport(21, $c, 2934, 'exec_stmt_forc')(errcode(50462852), errmsg("cursor \"%s\" already in use", curname));
    }
  }
  // Open the cursor just like an OPEN command
  //
  // Note: parser should already have checked that statement supplies
  // args iff cursor needs them, but we check again to be safe.
  if (stmt.argquery !== null) {
    // OPEN CURSOR with args.  We fake a SELECT ... INTO ...
    // statement to evaluate the args and put 'em into the
    // internal row.
    if (curvar.cursor_explicit_argrow < 0) {
      throw ereport(21, $c, 2957, 'exec_stmt_forc')(errcode(16801924), errmsg("arguments given for cursor without arguments"));
    }
    const set_args = new PLpgSQL_stmt_execsql();
    set_args.cmd_type = PLPGSQL_STMT_EXECSQL;
    set_args.lineno = stmt.lineno;
    set_args.sqlstmt = stmt.argquery;
    set_args.into = true;
    // XXX historically this has not been STRICT
    set_args.target = estate.datums[curvar.cursor_explicit_argrow] as any as PLpgSQL_variable;
    if (exec_stmt_execsql(estate, set_args) !== PLPGSQL_RC_OK) {
      throw elog(21, $c, 2971, 'exec_stmt_forc')("open cursor failed during argument processing");
    }
  } else {
    if (curvar.cursor_explicit_argrow >= 0) {
      throw ereport(21, $c, 2976, 'exec_stmt_forc')(errcode(16801924), errmsg("arguments required for cursor"));
    }
  }
  query = curvar.cursor_explicit_expr;
  if (query.plan === null) {
    exec_prepare_plan(estate, query, curvar.cursor_options);
  }
  // Set up ParamListInfo for this query
  paramLI = setup_param_list(estate, query);
  // Open the cursor (the paramlist will get copied into the portal)
  portal = SPI_cursor_open_with_paramlist(curname, query.plan, paramLI, estate.readonly_func);
  if (portal === null) {
    throw elog(21, $c, 2999, 'exec_stmt_forc')("could not open cursor: %s", SPI_result_code_string(SPI_result));
  }
  // If cursor variable was NULL, store the generated portal name in it,
  // after verifying it's okay to assign to.
  if (curname === null) {
    exec_check_assignable(estate, stmt.curvar);
    assign_text_var(estate, curvar, portal.name);
  }
  // Clean up before entering exec_for_query
  exec_eval_cleanup(estate);
  if (stmt_mcontext) {
    MemoryContextReset(stmt_mcontext);
  }
  // Execute the loop.  We can't prefetch because the cursor is accessible
  // to the user, for instance via UPDATE WHERE CURRENT OF within the loop.
  rc = exec_for_query(estate, stmt as any as PLpgSQL_stmt_forq, portal, false);
  // Close portal, and restore cursor variable if it was initially NULL.
  SPI_cursor_close(portal);
  if (curname === null) {
    assign_simple_var(estate, curvar, 0, true, false);
  }
  return rc;
}

/**
 * exec_stmt_foreach_a      Loop over elements or slices of an array
 *
 * When looping over elements, the loop variable is the same type that the
 * array stores (eg: integer), when looping through slices, the loop variable
 * is an array of size and dimensions to match the size of the slice.
 */
export function exec_stmt_foreach_a(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_foreach_a): number {
  let arr: ArrayType = null;
  const arrtype = [0];
  const arrtypmod = [0];
  let loop_var: PLpgSQL_datum = null;
  let loop_var_elem_type: Oid = 0;
  let found: boolean = false;
  let rc: number = PLPGSQL_RC_OK;
  let stmt_mcontext: MemoryContextData = null;
  let oldcontext: MemoryContextData = null;
  let array_iterator: ArrayIteratorData = null;
  let iterator_result_type: Oid = 0;
  let iterator_result_typmod: number = 0;
  const value: Datum[] = [0];
  const isnull = [false];
  // get the value of the array expression
  value[0] = exec_eval_expr(estate, stmt.expr, isnull, arrtype, arrtypmod);
  if (isnull[0]) {
    throw ereport(21, $c, 3067, 'exec_stmt_foreach_a')(errcode(67108994), errmsg("FOREACH expression must not be null"));
  }
  // Do as much as possible of the code below in stmt_mcontext, to avoid any
  // leaks from called subroutines.  We need a private stmt_mcontext since
  // we'll be calling arbitrary statement code.
  stmt_mcontext = get_stmt_mcontext(estate);
  push_stmt_mcontext(estate);
  oldcontext = MemoryContextSwitchTo(stmt_mcontext);
  // check the type of the expression - must be an array
  if (get_element_type(arrtype[0]) === 0) {
    throw ereport(21, $c, 3082, 'exec_stmt_foreach_a')(errcode(67141764), errmsg("FOREACH expression must yield an array, not type %s", format_type_be(arrtype[0])));
  }
  // We must copy the array into stmt_mcontext, else it will disappear in
  // exec_eval_cleanup.  This is annoying, but cleanup will certainly happen
  // while running the loop body, so we have little choice.
  arr = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(value[0])));
  // Clean up any leftover temporary memory
  exec_eval_cleanup(estate);
  // Slice dimension must be less than or equal to array dimension
  if (stmt.slice < 0 || stmt.slice > arr.ndim) {
    throw ereport(21, $c, 3099, 'exec_stmt_foreach_a')(errcode(352845954), errmsg("slice dimension (%d) is out of the valid range 0..%d", stmt.slice, arr.ndim));
  }
  // Set up the loop variable and see if it is of an array type
  loop_var = estate.datums[stmt.varno];
  if (loop_var.dtype === PLPGSQL_DTYPE_REC || loop_var.dtype === PLPGSQL_DTYPE_ROW) {
    // Record/row variable is certainly not of array type, and might not
    // be initialized at all yet, so don't try to get its type
    loop_var_elem_type = InvalidOid;
  } else {
    loop_var_elem_type = get_element_type(plpgsql_exec_get_datum_type(estate, loop_var));
  }
  // Sanity-check the loop variable type.  We don't try very hard here, and
  // should not be too picky since it's possible that exec_assign_value can
  // coerce values of different types.  But it seems worthwhile to complain
  // if the array-ness of the loop variable is not right.
  if (stmt.slice > 0 && loop_var_elem_type === InvalidOid) {
    throw ereport(21, $c, 3126, 'exec_stmt_foreach_a')(errcode(67141764), errmsg("FOREACH ... SLICE loop variable must be of an array type"));
  }
  if (stmt.slice === 0 && loop_var_elem_type !== InvalidOid) {
    throw ereport(21, $c, 3130, 'exec_stmt_foreach_a')(errcode(67141764), errmsg("FOREACH loop variable must not be of an array type"));
  }
  // Create an iterator to step through the array
  array_iterator = array_create_iterator(arr, stmt.slice, null);
  // Identify iterator result type
  if (stmt.slice > 0) {
    // When slicing, nominal type of result is same as array type
    iterator_result_type = arrtype[0];
    iterator_result_typmod = arrtypmod[0];
  } else {
    // Without slicing, results are individual array elements
    iterator_result_type = arr.elemtype;
    iterator_result_typmod = arrtypmod[0];
  }
  // Iterate over the array elements or slices
  while (array_iterate(array_iterator, value, isnull)) {
    found = true; // looped at least once
    // exec_assign_value and exec_stmts must run in the main context
    MemoryContextSwitchTo(oldcontext);
    // Assign current element/slice to the loop variable
    exec_assign_value(estate, loop_var, value[0], isnull[0], iterator_result_type, iterator_result_typmod);
    // In slice case, value is temporary; must free it to avoid leakage
    if (stmt.slice > 0) {
      pfree(DatumGetPointer(value[0]));
    }
    // Execute the statements
    rc = exec_stmts(estate, stmt.body);
    if (rc === PLPGSQL_RC_RETURN) {
      break;
    } else if (rc === PLPGSQL_RC_EXIT) {
      if (estate.exitlabel === null) {
        rc = PLPGSQL_RC_OK;
        break;
      } else if (stmt.label !== null && strcmp(stmt.label, estate.exitlabel) === 0) {
        estate.exitlabel = null;
        rc = PLPGSQL_RC_OK;
        break;
      } else {
        break;
      }
    } else if (rc === PLPGSQL_RC_CONTINUE) {
      if (estate.exitlabel === null) {
        rc = PLPGSQL_RC_OK;
      } else if (stmt.label !== null && strcmp(stmt.label, estate.exitlabel) === 0) {
        estate.exitlabel = null;
        rc = PLPGSQL_RC_OK;
      } else {
        break;
      }
    } else {
    }
    MemoryContextSwitchTo(stmt_mcontext);
  }
  // Restore memory context state
  MemoryContextSwitchTo(oldcontext);
  pop_stmt_mcontext(estate);
  // Release temporary memory, including the array value
  MemoryContextReset(stmt_mcontext);
  // Set the FOUND variable to indicate the result of executing the loop
  // (namely, whether we looped one or more times). This must be set here so
  // that it does not interfere with the value of the FOUND variable inside
  // the loop processing itself.
  exec_set_found(estate, found);
  return rc;
}

/**
 * exec_stmt_exit      Implements EXIT and CONTINUE
 *
 * This begins the process of exiting / restarting a loop.
 */
export function exec_stmt_exit(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_exit): number {
  // If the exit / continue has a condition, evaluate it
  if (stmt.cond !== null) {
    let value: boolean = false;
    const isnull = [false];
    value = exec_eval_boolean(estate, stmt.cond, isnull);
    exec_eval_cleanup(estate);
    if (isnull[0] || value === false) {
      return PLPGSQL_RC_OK;
    }
  }
  estate.exitlabel = stmt.label;
  if (stmt.is_exit) {
    return PLPGSQL_RC_EXIT;
  } else {
    return PLPGSQL_RC_CONTINUE;
  }
}

/**
 * exec_stmt_return      Evaluate an expression and start
 *         returning from the function.
 *
 * Note: The result may be in the eval_mcontext.  Therefore, we must not
 * do exec_eval_cleanup while unwinding the control stack.
 */
export function exec_stmt_return(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_return): number {
  // If processing a set-returning PL/pgSQL function, the final RETURN
  // indicates that the function is finished producing tuples.  The rest of
  // the work will be done at the top level.
  if (estate.retisset) {
    return PLPGSQL_RC_RETURN;
  }
  // initialize for null result
  estate.retval = 0;
  estate.retisnull = true;
  estate.rettype = InvalidOid;
  // Special case path when the RETURN expression is a simple variable
  // reference; in particular, this path is always taken in functions with
  // one or more OUT parameters.
  //
  // This special case is especially efficient for returning variables that
  // have R/W expanded values: we can put the R/W pointer directly into
  // estate->retval, leading to transferring the value to the caller's
  // context cheaply.  If we went through exec_eval_expr we'd end up with a
  // R/O pointer.  It's okay to skip MakeExpandedObjectReadOnly here since
  // we know we won't need the variable's value within the function anymore.
  if (stmt.retvarno >= 0) {
    const retvar: PLpgSQL_datum = estate.datums[stmt.retvarno];
    switch (retvar.dtype) {
      case PLPGSQL_DTYPE_PROMISE:
        // fulfill promise if needed, then handle like regular var
        plpgsql_fulfill_promise(estate, retvar as any as PLpgSQL_var);
      case PLPGSQL_DTYPE_VAR:
        {
          const var_: PLpgSQL_var = retvar as any as PLpgSQL_var;
          estate.retval = var_.value;
          estate.retisnull = var_.isnull;
          estate.rettype = var_.datatype.typoid;
          // A PLpgSQL_var could not be of composite type, so
          // conversion must fail if retistuple.  We throw a custom
          // error mainly for consistency with historical behavior.
          // For the same reason, we don't throw error if the result
          // is NULL.  (Note that plpgsql_exec_trigger assumes that
          // any non-null result has been verified to be composite.)
          if (estate.retistuple && !estate.retisnull) {
            throw ereport(21, $c, 3292, 'exec_stmt_return')(errcode(67141764), errmsg("cannot return non-composite value from function returning composite type"));
          }
        }
        break;
      case PLPGSQL_DTYPE_ROW:
      case PLPGSQL_DTYPE_REC:
        {
          // exec_eval_datum can handle these cases
          const rettypmod = [0];
          exec_eval_datum(estate, retvar, estate.rettype$, rettypmod, estate.retval$, estate.retisnull$);
        }
        break;
      default:
        throw elog(21, $c, 3314, 'exec_stmt_return')("unrecognized dtype: %d", retvar.dtype);
    }
    return PLPGSQL_RC_RETURN;
  }
  if (stmt.expr !== null) {
    const rettypmod = [0];
    estate.retval = exec_eval_expr(estate, stmt.expr, estate.retisnull$, estate.rettype$, rettypmod);
    // As in the DTYPE_VAR case above, throw a custom error if a non-null,
    // non-composite value is returned in a function returning tuple.
    if (estate.retistuple && !estate.retisnull && !type_is_rowtype(estate.rettype)) {
      throw ereport(21, $c, 3335, 'exec_stmt_return')(errcode(67141764), errmsg("cannot return non-composite value from function returning composite type"));
    }
    return PLPGSQL_RC_RETURN;
  }
  // Special hack for function returning VOID: instead of NULL, return a
  // non-null VOID value.  This is of dubious importance but is kept for
  // backwards compatibility.  We don't do it for procedures, though.
  if (estate.fn_rettype === VOIDOID && estate.func.fn_prokind !== PROKIND_PROCEDURE) {
    estate.retval = 0;
    estate.retisnull = false;
    estate.rettype = VOIDOID;
  }
  return PLPGSQL_RC_RETURN;
}

/**
 * exec_stmt_return_next    Evaluate an expression and add it to the
 *               list of tuples returned by the current
 *               SRF.
 */
export function exec_stmt_return_next(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_return_next): number {
  let tupdesc: TupleDescData = null;
  let natts: number = 0;
  let tuple: HeapTupleData = null;
  let oldcontext: MemoryContextData = null;
  if (!estate.retisset) {
    throw ereport(21, $c, 3374, 'exec_stmt_return_next')(errcode(16801924), errmsg("cannot use RETURN NEXT in a non-SETOF function"));
  }
  if (estate.tuple_store === null) {
    exec_init_tuple_store(estate);
  }
  // tuple_store_desc will be filled by exec_init_tuple_store
  tupdesc = estate.tuple_store_desc;
  natts = tupdesc.natts;
  // Special case path when the RETURN NEXT expression is a simple variable
  // reference; in particular, this path is always taken in functions with
  // one or more OUT parameters.
  //
  // Unlike exec_stmt_return, there's no special win here for R/W expanded
  // values, since they'll have to get flattened to go into the tuplestore.
  // Indeed, we'd better make them R/O to avoid any risk of the casting step
  // changing them in-place.
  if (stmt.retvarno >= 0) {
    const retvar: PLpgSQL_datum = estate.datums[stmt.retvarno];
    switch (retvar.dtype) {
      case PLPGSQL_DTYPE_PROMISE:
        // fulfill promise if needed, then handle like regular var
        plpgsql_fulfill_promise(estate, retvar as any as PLpgSQL_var);
      case PLPGSQL_DTYPE_VAR:
        {
          const var_: PLpgSQL_var = retvar as any as PLpgSQL_var;
          const retval: Datum[] = [var_.value];
          const isNull = [var_.isnull];
          let attr: FormData_pg_attribute = null;
          if (natts !== 1) {
            throw ereport(21, $c, 3415, 'exec_stmt_return_next')(errcode(67141764), errmsg("wrong result type supplied in RETURN NEXT"));
          }
          // let's be very paranoid about the cast step
          retval[0] = isNull[0] || var_.datatype.typlen !== -1 ? retval[0] : MakeExpandedObjectReadOnlyInternal(retval[0]);
          // coerce type if needed
          attr = TupleDescAttr(tupdesc, 0);
          retval[0] = exec_cast_value(estate, retval[0], isNull, var_.datatype.typoid, var_.datatype.atttypmod, attr.atttypid, attr.atttypmod);
          tuplestore_putvalues(estate.tuple_store, tupdesc, retval, isNull);
        }
        break;
      case PLPGSQL_DTYPE_REC:
        {
          const rec: PLpgSQL_rec = retvar as any as PLpgSQL_rec;
          let rec_tupdesc: TupleDescData = null;
          let tupmap: TupleConversionMap = null;
          // If rec is null, try to convert it to a row of nulls
          if (rec.erh === null) {
            instantiate_empty_record_variable(estate, rec);
          }
          if ((rec.erh.flags & 5) === 0) {
            deconstruct_expanded_record(rec.erh);
          }
          // Use eval_mcontext for tuple conversion work
          oldcontext = MemoryContextSwitchTo(estate.eval_econtext.ecxt_per_tuple_memory);
          rec_tupdesc = expanded_record_get_tupdesc(rec.erh);
          tupmap = convert_tuples_by_position(rec_tupdesc, tupdesc, $("wrong record type supplied in RETURN NEXT"));
          tuple = expanded_record_get_tuple(rec.erh);
          if (tupmap) {
            tuple = execute_attr_map_tuple(tuple, tupmap);
          }
          // Expanded records should always have valid contents,
          // so we don't need a version check here.
          tuplestore_puttuple(estate.tuple_store, tuple);
          MemoryContextSwitchTo(oldcontext);
        }
        break;
      case PLPGSQL_DTYPE_ROW:
        {
          const row: PLpgSQL_row = retvar as any as PLpgSQL_row;
          // We get here if there are multiple OUT parameters
          // Use eval_mcontext for tuple conversion work
          oldcontext = MemoryContextSwitchTo(estate.eval_econtext.ecxt_per_tuple_memory);
          tuple = make_tuple_from_row(estate, row, tupdesc);
          if (tuple === null) {
            // should not happen
            throw ereport(21, $c, 3482, 'exec_stmt_return_next')(errcode(67141764), errmsg("wrong record type supplied in RETURN NEXT"));
          }
          tuplestore_puttuple(estate.tuple_store, tuple);
          MemoryContextSwitchTo(oldcontext);
        }
        break;
      default:
        throw elog(21, $c, 3491, 'exec_stmt_return_next')("unrecognized dtype: %d", retvar.dtype);
        break;
    }
  } else if (stmt.expr) {
    const retval: Datum[] = [0];
    const isNull = [false];
    const rettype = [0];
    const rettypmod = [0];
    retval[0] = exec_eval_expr(estate, stmt.expr, isNull, rettype, rettypmod);
    if (estate.retistuple) {
      // Expression should be of RECORD or composite type
      if (!isNull[0]) {
        let retvaldesc: TupleDescData = null;
        let tupmap: TupleConversionMap = null;
        if (!type_is_rowtype(rettype[0])) {
          throw ereport(21, $c, 3518, 'exec_stmt_return_next')(errcode(67141764), errmsg("cannot return non-composite value from function returning composite type"));
        }
        // Use eval_mcontext for tuple conversion work
        oldcontext = MemoryContextSwitchTo(estate.eval_econtext.ecxt_per_tuple_memory);
        const tmptup = new HeapTupleData();
        retvaldesc = deconstruct_composite_datum(retval[0], tmptup);
        tuple = tmptup;
        tupmap = convert_tuples_by_position(retvaldesc, tupdesc, $("returned record type does not match expected record type"));
        if (tupmap) {
          tuple = execute_attr_map_tuple(tuple, tupmap);
        }
        // No need to check the version here, due to
        // deconstruct_composite_datum() already having checked.
        tuplestore_puttuple(estate.tuple_store, tuple);
        if (retvaldesc.tdrefcount >= 0) {
          DecrTupleDescRefCount(retvaldesc);
        }
        MemoryContextSwitchTo(oldcontext);
      } else {
        // Composite NULL --- store a row of nulls
        let nulldatums: Arr<Datum> = null;
        let nullflags: Arr<boolean> = null;
        nulldatums = newArray<Datum>(natts, 0);
        nullflags = newArray(natts, false);
        fillAs(nullflags, "bool", 1, natts * 1);
        tuplestore_putvalues(estate.tuple_store, tupdesc, nulldatums, nullflags);
      }
    } else {
      let attr: FormData_pg_attribute = null;
      // Simple scalar result
      if (natts !== 1) {
        throw ereport(21, $c, 3563, 'exec_stmt_return_next')(errcode(67141764), errmsg("wrong result type supplied in RETURN NEXT"));
      }
      // coerce type if needed
      attr = TupleDescAttr(tupdesc, 0);
      retval[0] = exec_cast_value(estate, retval[0], isNull, rettype[0], rettypmod[0], attr.atttypid, attr.atttypmod);
      tuplestore_putvalues(estate.tuple_store, tupdesc, retval, isNull);
    }
  } else {
    throw ereport(21, $c, 3583, 'exec_stmt_return_next')(errcode(16801924), errmsg("RETURN NEXT must have a parameter"));
  }
  exec_eval_cleanup(estate);
  return PLPGSQL_RC_OK;
}

/**
 * exec_stmt_return_query    Evaluate a query and add it to the
 *               list of tuples returned by the current
 *               SRF.
 */
export function exec_stmt_return_query(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_return_query): number {
  let tcount: bigint = 0n;
  let treceiver: DestReceiver = null;
  let rc: number = 0;
  let processed: bigint = 0n;
  const stmt_mcontext: MemoryContextData = get_stmt_mcontext(estate);
  let oldcontext: MemoryContextData = null;
  if (!estate.retisset) {
    throw ereport(21, $c, 3611, 'exec_stmt_return_query')(errcode(16801924), errmsg("cannot use RETURN QUERY in a non-SETOF function"));
  }
  if (estate.tuple_store === null) {
    exec_init_tuple_store(estate);
  }
  // There might be some tuples in the tuplestore already
  tcount = tuplestore_tuple_count(estate.tuple_store);
  // Set up DestReceiver to transfer results directly to tuplestore,
  // converting rowtype if necessary.  DestReceiver lives in mcontext.
  oldcontext = MemoryContextSwitchTo(stmt_mcontext);
  treceiver = CreateDestReceiver(DestTuplestore);
  SetTuplestoreDestReceiverParams(treceiver, estate.tuple_store, estate.tuple_store_cxt, false, estate.tuple_store_desc, $("structure of query does not match function result type"));
  MemoryContextSwitchTo(oldcontext);
  if (stmt.query !== null) {
    // static query
    const expr: PLpgSQL_expr = stmt.query;
    let paramLI: ParamListInfoData = null;
    // On the first call for this expression generate the plan.
    if (expr.plan === null) {
      exec_prepare_plan(estate, expr, CURSOR_OPT_PARALLEL_OK);
    }
    // Set up ParamListInfo to pass to executor
    paramLI = setup_param_list(estate, expr);
    const options = new SPIExecuteOptions();
    // Execute the query
    options.params = paramLI;
    options.read_only = estate.readonly_func;
    options.must_return_tuples = true;
    options.dest = treceiver;
    rc = SPI_execute_plan_extended(expr.plan, options);
    if (rc < 0) {
      throw elog(21, $c, 3663, 'exec_stmt_return_query')("SPI_execute_plan_extended failed executing query \"%s\": %s", expr.query, SPI_result_code_string(rc));
    }
  } else {
    // RETURN QUERY EXECUTE
    let query: Datum = 0;
    const isnull = [false];
    const restype = [0];
    const restypmod = [0];
    let querystr: Ptr = null;
    // Evaluate the string expression after the EXECUTE keyword. Its
    // result is the querystring we have to execute.
    query = exec_eval_expr(estate, stmt.dynquery, isnull, restype, restypmod);
    if (isnull[0]) {
      throw ereport(21, $c, 3684, 'exec_stmt_return_query')(errcode(67108994), errmsg("query string argument of EXECUTE is null"));
    }
    // Get the C-String representation
    querystr = convert_value_to_string(estate, query, restype[0]);
    // copy it into the stmt_mcontext before we clean up
    querystr = MemoryContextStrdup(stmt_mcontext, querystr);
    exec_eval_cleanup(estate);
    const options = new SPIExecuteOptions();
    // Execute query, passing params if necessary
    options.params = exec_eval_using_params(estate, stmt.params);
    options.read_only = estate.readonly_func;
    options.must_return_tuples = true;
    options.dest = treceiver;
    rc = SPI_execute_extended(querystr, options);
    if (rc < 0) {
      throw elog(21, $c, 3706, 'exec_stmt_return_query')("SPI_execute_extended failed executing query \"%s\": %s", querystr, SPI_result_code_string(rc));
    }
  }
  // Clean up
  treceiver.rDestroy(treceiver);
  exec_eval_cleanup(estate);
  MemoryContextReset(stmt_mcontext);
  // Count how many tuples we got
  processed = BigInt.asUintN(64, BigInt.asIntN(64, tuplestore_tuple_count(estate.tuple_store) - tcount));
  estate.eval_processed = processed;
  exec_set_found(estate, processed !== 0n);
  return PLPGSQL_RC_OK;
}

export function exec_init_tuple_store(estate: PLpgSQL_execstate): void {
  const rsi: ReturnSetInfo = estate.rsi;
  let oldcxt: MemoryContextData = null;
  let oldowner: ResourceOwnerData = null;
  // Check caller can handle a set result in the way we want
  if (rsi === null || (rsi as any as Node).type !== T_ReturnSetInfo) {
    throw ereport(21, $c, 3735, 'exec_init_tuple_store')(errcode(1088), errmsg("set-valued function called in context that cannot accept a set"));
  }
  if ((rsi.allowedModes & SFRM_Materialize) === 0 || rsi.expectedDesc === null) {
    throw ereport(21, $c, 3741, 'exec_init_tuple_store')(errcode(1088), errmsg("materialize mode required, but it is not allowed in this context"));
  }
  // Switch to the right memory context and resource owner for storing the
  // tuplestore for return set. If we're within a subtransaction opened for
  // an exception-block, for example, we must still create the tuplestore in
  // the resource owner that was active when this function was entered, and
  // not in the subtransaction resource owner.
  oldcxt = MemoryContextSwitchTo(estate.tuple_store_cxt);
  oldowner = CurrentResourceOwner;
  set_CurrentResourceOwner(estate.tuple_store_owner);
  estate.tuple_store = tuplestore_begin_heap((rsi.allowedModes & SFRM_Materialize_Random) !== 0, false, work_mem);
  set_CurrentResourceOwner(oldowner);
  MemoryContextSwitchTo(oldcxt);
  estate.tuple_store_desc = rsi.expectedDesc;
}

/** exec_stmt_raise      Build a message and throw it with elog() */
export function exec_stmt_raise(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_raise): number {
  let $tmp: Ptr;
  let err_code: number = 0;
  let condname: Ptr = null;
  let err_message: Ptr = null;
  let err_detail: Ptr = null;
  let err_hint: Ptr = null;
  let err_column: Ptr = null;
  let err_constraint: Ptr = null;
  let err_datatype: Ptr = null;
  let err_table: Ptr = null;
  let err_schema: Ptr = null;
  let stmt_mcontext: MemoryContextData = null;
  let lc: ListCell = null;
  // RAISE with no parameters: re-throw current exception
  if (stmt.condname === null && stmt.message === null && stmt.options === null) {
    if (estate.cur_error !== null) {
      ReThrowError(estate.cur_error);
    }
    // oops, we're not inside a handler
    throw ereport(21, $c, 3803, 'exec_stmt_raise')(errcode(33557120), errmsg("RAISE without parameters cannot be used outside an exception handler"));
  }
  // We'll need to accumulate the various strings in stmt_mcontext
  stmt_mcontext = get_stmt_mcontext(estate);
  if (stmt.condname) {
    err_code = plpgsql_recognize_err_condition(stmt.condname, true);
    condname = MemoryContextStrdup(stmt_mcontext, stmt.condname);
  }
  if (stmt.message) {
    let current_param: ListCell = null;
    let cp$: Mem = null, cp = 0;
    let oldcontext: MemoryContextData = null;
    // build string in stmt_mcontext
    oldcontext = MemoryContextSwitchTo(stmt_mcontext);
    const ds = new StringInfoData();
    initStringInfo(ds);
    MemoryContextSwitchTo(oldcontext);
    current_param = list_head(stmt.params);
    for (cp$ = memOf($tmp = stmt.message), cp = offOf($tmp); cp$.i8[cp]; ptrTo(cp$, cp++)) {
      // Occurrences of a single % are replaced by the next parameter's
      // external representation. Double %'s are converted to one %.
      if (cp$.i8[cp] === 37 /* '%' */) {
        const paramtypeid = [0];
        const paramtypmod = [0];
        let paramvalue: Datum = 0;
        const paramisnull = [false];
        let extval: Ptr = null;
        if (cp$.i8[cp + 1] === 37 /* '%' */) {
          appendStringInfoChar(ds, 37 /* '%' */);
          cp++;
          continue;
        }
        // should have been checked at compile time
        if (current_param === null) {
          throw elog(21, $c, 3854, 'exec_stmt_raise')("unexpected RAISE parameter list length");
        }
        paramvalue = exec_eval_expr(estate, current_param.ptr_value, paramisnull, paramtypeid, paramtypmod);
        if (paramisnull[0]) {
          extval = $("<NULL>");
        } else {
          extval = convert_value_to_string(estate, paramvalue, paramtypeid[0]);
        }
        appendStringInfoString(ds, extval);
        current_param = lnext(stmt.params, current_param);
        exec_eval_cleanup(estate);
      } else {
        appendStringInfoChar(ds, cp$.i8[cp]);
      }
    }
    // should have been checked at compile time
    if (current_param !== null) {
      throw elog(21, $c, 3878, 'exec_stmt_raise')("unexpected RAISE parameter list length");
    }
    err_message = ds.data;
  }
  for (let lc__state = { l: stmt.options, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const opt: PLpgSQL_raise_option = lc.ptr_value;
    let optionvalue: Datum = 0;
    const optionisnull = [false];
    const optiontypeid = [0];
    const optiontypmod = [0];
    let extval: Ptr = null;
    optionvalue = exec_eval_expr(estate, opt.expr, optionisnull, optiontypeid, optiontypmod);
    if (optionisnull[0]) {
      throw ereport(21, $c, 3897, 'exec_stmt_raise')(errcode(67108994), errmsg("RAISE statement option cannot be null"));
    }
    extval = convert_value_to_string(estate, optionvalue, optiontypeid[0]);
    switch (opt.opt_type) {
      case PLPGSQL_RAISEOPTION_ERRCODE:
        if (err_code) {
          throw ereport(21, $c, 3907, 'exec_stmt_raise')(errcode(16801924), errmsg("RAISE option already specified: %s", "ERRCODE"));
        }
        err_code = plpgsql_recognize_err_condition(extval, true);
        condname = MemoryContextStrdup(stmt_mcontext, extval);
        break;
      case PLPGSQL_RAISEOPTION_MESSAGE:
        if (err_message) {
          throw ereport(21, $c, 3915, 'exec_stmt_raise')(errcode(16801924), errmsg("RAISE option already specified: %s", "MESSAGE"));
        }
        err_message = MemoryContextStrdup(stmt_mcontext, extval);
        break;
      case PLPGSQL_RAISEOPTION_DETAIL:
        if (err_detail) {
          throw ereport(21, $c, 3918, 'exec_stmt_raise')(errcode(16801924), errmsg("RAISE option already specified: %s", "DETAIL"));
        }
        err_detail = MemoryContextStrdup(stmt_mcontext, extval);
        break;
      case PLPGSQL_RAISEOPTION_HINT:
        if (err_hint) {
          throw ereport(21, $c, 3921, 'exec_stmt_raise')(errcode(16801924), errmsg("RAISE option already specified: %s", "HINT"));
        }
        err_hint = MemoryContextStrdup(stmt_mcontext, extval);
        break;
      case PLPGSQL_RAISEOPTION_COLUMN:
        if (err_column) {
          throw ereport(21, $c, 3924, 'exec_stmt_raise')(errcode(16801924), errmsg("RAISE option already specified: %s", "COLUMN"));
        }
        err_column = MemoryContextStrdup(stmt_mcontext, extval);
        break;
      case PLPGSQL_RAISEOPTION_CONSTRAINT:
        if (err_constraint) {
          throw ereport(21, $c, 3927, 'exec_stmt_raise')(errcode(16801924), errmsg("RAISE option already specified: %s", "CONSTRAINT"));
        }
        err_constraint = MemoryContextStrdup(stmt_mcontext, extval);
        break;
      case PLPGSQL_RAISEOPTION_DATATYPE:
        if (err_datatype) {
          throw ereport(21, $c, 3930, 'exec_stmt_raise')(errcode(16801924), errmsg("RAISE option already specified: %s", "DATATYPE"));
        }
        err_datatype = MemoryContextStrdup(stmt_mcontext, extval);
        break;
      case PLPGSQL_RAISEOPTION_TABLE:
        if (err_table) {
          throw ereport(21, $c, 3933, 'exec_stmt_raise')(errcode(16801924), errmsg("RAISE option already specified: %s", "TABLE"));
        }
        err_table = MemoryContextStrdup(stmt_mcontext, extval);
        break;
      case PLPGSQL_RAISEOPTION_SCHEMA:
        if (err_schema) {
          throw ereport(21, $c, 3936, 'exec_stmt_raise')(errcode(16801924), errmsg("RAISE option already specified: %s", "SCHEMA"));
        }
        err_schema = MemoryContextStrdup(stmt_mcontext, extval);
        break;
      default:
        throw elog(21, $c, 3939, 'exec_stmt_raise')("unrecognized raise option: %d", opt.opt_type);
    }
    exec_eval_cleanup(estate);
  }
  // Default code if nothing specified
  if (err_code === 0 && stmt.elog_level >= ERROR) {
    err_code = ERRCODE_RAISE_EXCEPTION;
  }
  // Default error message if nothing specified
  if (err_message === null) {
    if (condname) {
      err_message = condname;
      condname = null;
    } else {
      err_message = MemoryContextStrdup(stmt_mcontext, unpack_sql_state(err_code));
    }
  }
  // Throw the error (may or may not come back)
  ereport(stmt.elog_level, $c, 3965, 'exec_stmt_raise')?.(err_code ? errcode(err_code) : 0, errmsg_internal("%s", err_message), err_detail !== null ? errdetail_internal("%s", err_detail) : 0, err_hint !== null ? errhint("%s", err_hint) : 0, err_column !== null ? err_generic_string(99 /* 'c' */, err_column) : 0, err_constraint !== null ? err_generic_string(110 /* 'n' */, err_constraint) : 0, err_datatype !== null ? err_generic_string(100 /* 'd' */, err_datatype) : 0, err_table !== null ? err_generic_string(116 /* 't' */, err_table) : 0, err_schema !== null ? err_generic_string(115 /* 's' */, err_schema) : 0);
  // Clean up transient strings
  MemoryContextReset(stmt_mcontext);
  return PLPGSQL_RC_OK;
}

/** exec_stmt_assert      Assert statement */
export function exec_stmt_assert(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_assert): number {
  let value: boolean = false;
  const isnull = [false];
  // do nothing when asserts are not enabled
  if (!plpgsql_check_asserts) {
    return PLPGSQL_RC_OK;
  }
  value = exec_eval_boolean(estate, stmt.cond, isnull);
  exec_eval_cleanup(estate);
  if (isnull[0] || !value) {
    let message: Ptr = null;
    if (stmt.message !== null) {
      let val: Datum = 0;
      const typeid = [0];
      const typmod = [0];
      val = exec_eval_expr(estate, stmt.message, isnull, typeid, typmod);
      if (!isnull[0]) {
        message = convert_value_to_string(estate, val, typeid[0]);
      }
      // we mustn't do exec_eval_cleanup here
    }
    throw ereport(21, $c, 4021, 'exec_stmt_assert')(errcode(67108896), message ? errmsg_internal("%s", message) : errmsg("assertion failed"));
  }
  return PLPGSQL_RC_OK;
}

/** Initialize a mostly empty execution state */
export function plpgsql_estate_setup(estate: PLpgSQL_execstate, func: PLpgSQL_function, rsi: ReturnSetInfo, simple_eval_estate: EState, simple_eval_resowner: ResourceOwnerData): void {
  // this link will be restored at exit from plpgsql_call_handler
  func.cur_estate = estate;
  estate.func = func;
  estate.trigdata = null;
  estate.evtrigdata = null;
  estate.retval = 0;
  estate.retisnull = true;
  estate.rettype = InvalidOid;
  estate.fn_rettype = func.fn_rettype;
  estate.retistuple = func.fn_retistuple;
  estate.retisset = func.fn_retset;
  estate.readonly_func = func.fn_readonly;
  estate.atomic = true;
  estate.exitlabel = null;
  estate.cur_error = null;
  estate.tuple_store = null;
  estate.tuple_store_desc = null;
  if (rsi) {
    estate.tuple_store_cxt = rsi.econtext.ecxt_per_query_memory;
    estate.tuple_store_owner = CurrentResourceOwner;
  } else {
    estate.tuple_store_cxt = null;
    estate.tuple_store_owner = null;
  }
  estate.rsi = rsi;
  estate.found_varno = func.found_varno;
  estate.ndatums = func.ndatums;
  estate.datums = null;
  // the datums array will be filled by copy_plpgsql_datums()
  estate.datum_context = CurrentMemoryContext;
  // initialize our ParamListInfo with appropriate hook functions
  estate.paramLI = makeParamList(0);
  estate.paramLI.paramFetch = plpgsql_param_fetch;
  estate.paramLI.paramFetchArg = estate;
  estate.paramLI.paramCompile = plpgsql_param_compile;
  estate.paramLI.paramCompileArg = null; // not needed
  estate.paramLI.parserSetup = plpgsql_parser_setup as any;
  estate.paramLI.parserSetupArg = null; // filled during use
  estate.paramLI.numParams = estate.ndatums;
  const ctl = new HASHCTL();
  // Create the session-wide cast-expression hash if we didn't already
  if (cast_expr_hash === null) {
    ctl.keysize = plpgsql_CastHashKey.$size;
    ctl.entrysize = sizeof(plpgsql_CastExprHashEntry), ctl.$entry = plpgsql_CastExprHashEntry;
    cast_expr_hash = hash_create($("PLpgSQL cast expressions"), 16n, ctl, HASH_ELEM | HASH_BLOBS);
    // start small and extend
  }
  // set up for use of appropriate simple-expression EState and cast hash
  if (simple_eval_estate) {
    estate.simple_eval_estate = simple_eval_estate;
    // Private cast hash just lives in function's main context
    ctl.keysize = plpgsql_CastHashKey.$size;
    ctl.entrysize = sizeof(plpgsql_CastHashEntry), ctl.$entry = plpgsql_CastHashEntry;
    ctl.hcxt = CurrentMemoryContext;
    estate.cast_hash = hash_create($("PLpgSQL private cast cache"), 16n, ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
    // start small and extend
  } else {
    estate.simple_eval_estate = shared_simple_eval_estate;
    // Create the session-wide cast-info hash table if we didn't already
    if (shared_cast_hash === null) {
      ctl.keysize = plpgsql_CastHashKey.$size;
      ctl.entrysize = sizeof(plpgsql_CastHashEntry), ctl.$entry = plpgsql_CastHashEntry;
      shared_cast_hash = hash_create($("PLpgSQL cast cache"), 16n, ctl, HASH_ELEM | HASH_BLOBS);
      // start small and extend
    }
    estate.cast_hash = shared_cast_hash;
  }
  // likewise for the simple-expression resource owner
  if (simple_eval_resowner) {
    estate.simple_eval_resowner = simple_eval_resowner;
  } else {
    estate.simple_eval_resowner = shared_simple_eval_resowner;
  }
  // if there's a procedure resowner, it'll be filled in later
  estate.procedure_resowner = null;
  // We start with no stmt_mcontext; one will be created only if needed.
  // That context will be a direct child of the function's main execution
  // context.  Additional stmt_mcontexts might be created as children of it.
  estate.stmt_mcontext = null;
  estate.stmt_mcontext_parent = CurrentMemoryContext;
  estate.eval_tuptable = null;
  estate.eval_processed = 0n;
  estate.eval_econtext = null;
  estate.err_stmt = null;
  estate.err_var = null;
  estate.err_text = null;
  estate.plugin_info = null;
  // Create an EState and ExprContext for evaluation of simple expressions.
  plpgsql_create_econtext(estate);
  // Let the plugin, if any, see this function before we initialize local
  // PL/pgSQL variables.  Note that we also give the plugin a few function
  // pointers, so it can call back into PL/pgSQL for doing things like
  // variable assignments and stack traces.
  if (plpgsql_plugin_ptr[0]) {
    plpgsql_plugin_ptr[0].error_callback = plpgsql_exec_error_callback;
    plpgsql_plugin_ptr[0].assign_expr = exec_assign_expr;
    plpgsql_plugin_ptr[0].assign_value = exec_assign_value;
    plpgsql_plugin_ptr[0].eval_datum = exec_eval_datum;
    plpgsql_plugin_ptr[0].cast_value = exec_cast_value;
    if (plpgsql_plugin_ptr[0].func_setup) {
      plpgsql_plugin_ptr[0].func_setup(estate, func);
    }
  }
}

/**
 * Release temporary memory used by expression/subselect evaluation
 *
 * NB: the result of the evaluation is no longer valid after this is done,
 * unless it is a pass-by-value datatype.
 */
export function exec_eval_cleanup(estate: PLpgSQL_execstate): void {
  // Clear result of a full SPI_execute
  if (estate.eval_tuptable !== null) {
    SPI_freetuptable(estate.eval_tuptable);
  }
  estate.eval_tuptable = null;
  // Clear result of exec_eval_simple_expr (but keep the econtext).  This
  // also clears any short-lived allocations done via get_eval_mcontext.
  if (estate.eval_econtext !== null) {
    MemoryContextReset(estate.eval_econtext.ecxt_per_tuple_memory);
  }
}

/**
 * Generate a prepared plan
 *
 * CAUTION: it is possible for this function to throw an error after it has
 * built a SPIPlan and saved it in expr->plan.  Therefore, be wary of doing
 * additional things contingent on expr->plan being NULL.  That is, given
 * code like
 *
 * if (query->plan == NULL)
 * {
 *   // okay to put setup code here
 *   exec_prepare_plan(estate, query, ...);
 *   // NOT okay to put more logic here
 * }
 *
 * extra steps at the end are unsafe because they will not be executed when
 * re-executing the calling statement, if exec_prepare_plan failed the first
 * time.  This is annoyingly error-prone, but the alternatives are worse.
 */
export function exec_prepare_plan(estate: PLpgSQL_execstate, expr: PLpgSQL_expr, cursorOptions: number): void {
  let plan: _SPI_plan = null;
  const options = new SPIPrepareOptions();
  // Generate and save the plan
  options.parserSetup = plpgsql_parser_setup as any;
  options.parserSetupArg = expr;
  options.parseMode = expr.parseMode;
  options.cursorOptions = cursorOptions;
  plan = SPI_prepare_extended(expr.query, options);
  if (plan === null) {
    throw elog(21, $c, 4245, 'exec_prepare_plan')("SPI_prepare_extended failed for \"%s\": %s", expr.query, SPI_result_code_string(SPI_result));
  }
  SPI_keepplan(plan);
  expr.plan = plan;
  // Check to see if it's a simple expression
  exec_simple_check_plan(estate, expr);
}

/**
 * exec_stmt_execsql      Execute an SQL statement (possibly with INTO).
 *
 * Note: some callers rely on this not touching stmt_mcontext.  If it ever
 * needs to use that, fix those callers to push/pop stmt_mcontext.
 */
export function exec_stmt_execsql(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_execsql): number {
  let paramLI: ParamListInfoData = null;
  let tcount: number = 0;
  let rc: number = 0;
  const expr: PLpgSQL_expr = stmt.sqlstmt;
  let too_many_rows_level: number = 0;
  if (plpgsql_extra_errors & PLPGSQL_XCHECK_TOOMANYROWS) {
    too_many_rows_level = ERROR;
  } else if (plpgsql_extra_warnings & PLPGSQL_XCHECK_TOOMANYROWS) {
    too_many_rows_level = WARNING;
  }
  // On the first call for this statement generate the plan, and detect
  // whether the statement is INSERT/UPDATE/DELETE/MERGE
  if (expr.plan === null) {
    exec_prepare_plan(estate, expr, CURSOR_OPT_PARALLEL_OK);
  }
  if (!stmt.mod_stmt_set) {
    let l: ListCell = null;
    stmt.mod_stmt = false;
    for (let l__state = { l: SPI_plan_get_plan_sources(expr.plan), i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const plansource: CachedPlanSource = l.ptr_value;
      // We could look at the raw_parse_tree, but it seems simpler to
      // check the command tag.  Note we should *not* look at the Query
      // tree(s), since those are the result of rewriting and could be
      // stale, or could have been transmogrified into something else
      // entirely.
      if (plansource.commandTag === CMDTAG_INSERT || plansource.commandTag === CMDTAG_UPDATE || plansource.commandTag === CMDTAG_DELETE || plansource.commandTag === CMDTAG_MERGE) {
        stmt.mod_stmt = true;
        break;
      }
    }
    stmt.mod_stmt_set = true;
  }
  // Some users write "SELECT expr INTO var" instead of "var := expr".  If
  // the expression is simple and the INTO target is a single variable, we
  // can bypass SPI and call ExecEvalExpr() directly.  (exec_eval_expr would
  // actually work for non-simple expressions too, but such an expression
  // might return more or less than one row, complicating matters greatly.
  // The potential performance win is small if it's non-simple, and any
  // errors we might issue would likely look different, so avoid using this
  // code path for non-simple cases.)
  if (expr.expr_simple_expr !== null && stmt.into) {
    const target: PLpgSQL_datum = estate.datums[stmt.target.dno];
    if (target.dtype === PLPGSQL_DTYPE_ROW) {
      const row: PLpgSQL_row = target as any as PLpgSQL_row;
      if (row.nfields === 1) {
        // OK, there is a single target variable
        const value: Datum[] = [0];
        const isnull = [false];
        const valtype = [0];
        const valtypmod = [0];
        let simple: boolean = false;
        const plerrcontext = new ErrorContextCallback();
        // Setup error traceback support for ereport().  This is so
        // that error reports for the expression will look similar
        // whether or not we take this code path.
        plerrcontext.callback = plpgsql_execsql_error_callback;
        plerrcontext.arg = expr;
        plerrcontext.previous = error_context_stack;
        set_error_context_stack(plerrcontext);
        // Evaluate the already-planned expression.  This fails if the
        // expression is busy, or if replanning occurs and we find it
        // is no longer simple.  In such cases, fall through to the
        // SPI code below.
        simple = exec_eval_simple_expr(estate, expr, value, isnull, valtype, valtypmod);
        // Pop the error context stack: the code below would not use
        // SPI's error handling during the assignment step.
        set_error_context_stack(plerrcontext.previous);
        if (simple) {
          // Success; assign the result to the INTO target
          exec_assign_value(estate, estate.datums[row.varnos[0]], value[0], isnull[0], valtype[0], valtypmod[0]);
          exec_eval_cleanup(estate);
          // We must duplicate the other effects of the code below,
          // as well.  We know that exactly one row was returned, so
          // it doesn't matter whether the INTO was STRICT or not.
          exec_set_found(estate, true);
          estate.eval_processed = 1n;
          return PLPGSQL_RC_OK;
        }
      }
    }
  }
  // Set up ParamListInfo to pass to executor
  paramLI = setup_param_list(estate, expr);
  // If we have INTO, then we only need one row back ... but if we have INTO
  // STRICT or extra check too_many_rows, ask for two rows, so that we can
  // verify the statement returns only one.  INSERT/UPDATE/DELETE/MERGE are
  // always treated strictly. Without INTO, just run the statement to
  // completion (tcount = 0).
  //
  // We could just ask for two rows always when using INTO, but there are
  // some cases where demanding the extra row costs significant time, eg by
  // forcing completion of a sequential scan.  So don't do it unless we need
  // to enforce strictness.
  if (stmt.into) {
    if (stmt.strict || stmt.mod_stmt || too_many_rows_level !== 0) {
      tcount = 2;
    } else {
      tcount = 1;
    }
  } else {
    tcount = 0;
  }
  // Execute the plan
  rc = SPI_execute_plan_with_paramlist(expr.plan, paramLI, estate.readonly_func, tcount);
  // Check for error, and set FOUND if appropriate (for historical reasons
  // we set FOUND only for certain query types).  Also Assert that we
  // identified the statement type the same as SPI did.
  switch (rc) {
    case SPI_OK_SELECT:
      exec_set_found(estate, SPI_processed !== 0n);
      break;
    case SPI_OK_INSERT:
    case SPI_OK_UPDATE:
    case SPI_OK_DELETE:
    case SPI_OK_MERGE:
    case SPI_OK_INSERT_RETURNING:
    case SPI_OK_UPDATE_RETURNING:
    case SPI_OK_DELETE_RETURNING:
    case SPI_OK_MERGE_RETURNING:
      exec_set_found(estate, SPI_processed !== 0n);
      break;
    case SPI_OK_SELINTO:
    case SPI_OK_UTILITY:
      break;
    case SPI_OK_REWRITTEN:
      // The command was rewritten into another kind of command. It's
      // not clear what FOUND would mean in that case (and SPI doesn't
      // return the row count either), so just set it to false.  Note
      // that we can't assert anything about mod_stmt here.
      exec_set_found(estate, false);
      break;
    // Some SPI errors deserve specific error messages
    case SPI_ERROR_COPY:
      throw ereport(21, $c, 4463, 'exec_stmt_execsql')(errcode(1088), errmsg("cannot COPY to/from client in PL/pgSQL"));
      break;
    case SPI_ERROR_TRANSACTION:
      throw ereport(21, $c, 4469, 'exec_stmt_execsql')(errcode(1088), errmsg("unsupported transaction command in PL/pgSQL"));
      break;
    default:
      throw elog(21, $c, 4475, 'exec_stmt_execsql')("SPI_execute_plan_with_paramlist failed executing query \"%s\": %s", expr.query, SPI_result_code_string(rc));
      break;
  }
  // All variants should save result info for GET DIAGNOSTICS
  estate.eval_processed = SPI_processed;
  // Process INTO if present
  if (stmt.into) {
    const tuptab: SPITupleTable = SPI_tuptable;
    const n: bigint = SPI_processed;
    let target: PLpgSQL_variable = null;
    // If the statement did not return a tuple table, complain
    if (tuptab === null) {
      throw ereport(21, $c, 4492, 'exec_stmt_execsql')(errcode(16801924), errmsg("INTO used with a command that cannot return data"));
    }
    // Fetch target's datum entry
    target = estate.datums[stmt.target.dno] as any as PLpgSQL_variable;
    // If SELECT ... INTO specified STRICT, and the query didn't find
    // exactly one row, throw an error.  If STRICT was not specified, then
    // allow the query to find any number of rows.
    if (n === 0n) {
      if (stmt.strict) {
        let errdetail: Ptr = null;
        if (estate.func.print_strict_params) {
          errdetail = format_expr_params(estate, expr);
        } else {
          errdetail = null;
        }
        throw ereport(21, $c, 4515, 'exec_stmt_execsql')(errcode(33554464), errmsg("query returned no rows"), errdetail ? errdetail_internal("parameters: %s", errdetail) : 0);
      }
      // set the target to NULL(s)
      exec_move_row(estate, target, null, tuptab.tupdesc);
    } else {
      if (n > 1n && (stmt.strict || stmt.mod_stmt || too_many_rows_level !== 0)) {
        let errdetail: Ptr = null;
        let errlevel: number = 0;
        if (estate.func.print_strict_params) {
          errdetail = format_expr_params(estate, expr);
        } else {
          errdetail = null;
        }
        errlevel = stmt.strict || stmt.mod_stmt ? ERROR : too_many_rows_level;
        ereport(errlevel, $c, 4537, 'exec_stmt_execsql')?.(errcode(50331680), errmsg("query returned more than one row"), errdetail ? errdetail_internal("parameters: %s", errdetail) : 0, errhint("Make sure the query returns a single row, or use LIMIT 1."));
      }
      // Put the first result row into the target
      exec_move_row(estate, target, tuptab.vals[0], tuptab.tupdesc);
    }
    // Clean up
    exec_eval_cleanup(estate);
    SPI_freetuptable(SPI_tuptable);
  } else {
    // If the statement returned a tuple table, complain
    if (SPI_tuptable !== null) {
      throw ereport(21, $c, 4555, 'exec_stmt_execsql')(errcode(16801924), errmsg("query has no destination for result data"), rc === 5 ? errhint("If you want to discard the results of a SELECT, use PERFORM instead.") : 0);
    }
  }
  return PLPGSQL_RC_OK;
}

/**
 * exec_stmt_dynexecute      Execute a dynamic SQL query
 *         (possibly with INTO).
 */
export function exec_stmt_dynexecute(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_dynexecute): number {
  let query: Datum = 0;
  const isnull = [false];
  const restype = [0];
  const restypmod = [0];
  let querystr: Ptr = null;
  let exec_res: number = 0;
  let paramLI: ParamListInfoData = null;
  const stmt_mcontext: MemoryContextData = get_stmt_mcontext(estate);
  // First we evaluate the string expression after the EXECUTE keyword. Its
  // result is the querystring we have to execute.
  query = exec_eval_expr(estate, stmt.query, isnull, restype, restypmod);
  if (isnull[0]) {
    throw ereport(21, $c, 4590, 'exec_stmt_dynexecute')(errcode(67108994), errmsg("query string argument of EXECUTE is null"));
  }
  // Get the C-String representation
  querystr = convert_value_to_string(estate, query, restype[0]);
  // copy it into the stmt_mcontext before we clean up
  querystr = MemoryContextStrdup(stmt_mcontext, querystr);
  exec_eval_cleanup(estate);
  // Execute the query without preparing a saved plan.
  paramLI = exec_eval_using_params(estate, stmt.params);
  const options = new SPIExecuteOptions();
  options.params = paramLI;
  options.read_only = estate.readonly_func;
  exec_res = SPI_execute_extended(querystr, options);
  switch (exec_res) {
    case SPI_OK_SELECT:
    case SPI_OK_INSERT:
    case SPI_OK_UPDATE:
    case SPI_OK_DELETE:
    case SPI_OK_MERGE:
    case SPI_OK_INSERT_RETURNING:
    case SPI_OK_UPDATE_RETURNING:
    case SPI_OK_DELETE_RETURNING:
    case SPI_OK_MERGE_RETURNING:
    case SPI_OK_UTILITY:
    case SPI_OK_REWRITTEN:
      break;
    case 0:
      // Also allow a zero return, which implies the querystring
      // contained no commands.
      break;
    case SPI_OK_SELINTO:
      // We want to disallow SELECT INTO for now, because its behavior
      // is not consistent with SELECT INTO in a normal plpgsql context.
      // (We need to reimplement EXECUTE to parse the string as a
      // plpgsql command, not just feed it to SPI_execute.)  This is not
      // a functional limitation because CREATE TABLE AS is allowed.
      throw ereport(21, $c, 4645, 'exec_stmt_dynexecute')(errcode(1088), errmsg("EXECUTE of SELECT ... INTO is not implemented"), errhint("You might want to use EXECUTE ... INTO or EXECUTE CREATE TABLE ... AS instead."));
      break;
    // Some SPI errors deserve specific error messages
    case SPI_ERROR_COPY:
      throw ereport(21, $c, 4653, 'exec_stmt_dynexecute')(errcode(1088), errmsg("cannot COPY to/from client in PL/pgSQL"));
      break;
    case SPI_ERROR_TRANSACTION:
      throw ereport(21, $c, 4659, 'exec_stmt_dynexecute')(errcode(1088), errmsg("EXECUTE of transaction commands is not implemented"));
      break;
    default:
      throw elog(21, $c, 4665, 'exec_stmt_dynexecute')("SPI_execute_extended failed executing query \"%s\": %s", querystr, SPI_result_code_string(exec_res));
      break;
  }
  // Save result info for GET DIAGNOSTICS
  estate.eval_processed = SPI_processed;
  // Process INTO if present
  if (stmt.into) {
    const tuptab: SPITupleTable = SPI_tuptable;
    const n: bigint = SPI_processed;
    let target: PLpgSQL_variable = null;
    // If the statement did not return a tuple table, complain
    if (tuptab === null) {
      throw ereport(21, $c, 4682, 'exec_stmt_dynexecute')(errcode(16801924), errmsg("INTO used with a command that cannot return data"));
    }
    // Fetch target's datum entry
    target = estate.datums[stmt.target.dno] as any as PLpgSQL_variable;
    // If SELECT ... INTO specified STRICT, and the query didn't find
    // exactly one row, throw an error.  If STRICT was not specified, then
    // allow the query to find any number of rows.
    if (n === 0n) {
      if (stmt.strict) {
        let errdetail: Ptr = null;
        if (estate.func.print_strict_params) {
          errdetail = format_preparedparamsdata(estate, paramLI);
        } else {
          errdetail = null;
        }
        throw ereport(21, $c, 4705, 'exec_stmt_dynexecute')(errcode(33554464), errmsg("query returned no rows"), errdetail ? errdetail_internal("parameters: %s", errdetail) : 0);
      }
      // set the target to NULL(s)
      exec_move_row(estate, target, null, tuptab.tupdesc);
    } else {
      if (n > 1n && stmt.strict) {
        let errdetail: Ptr = null;
        if (estate.func.print_strict_params) {
          errdetail = format_preparedparamsdata(estate, paramLI);
        } else {
          errdetail = null;
        }
        throw ereport(21, $c, 4724, 'exec_stmt_dynexecute')(errcode(50331680), errmsg("query returned more than one row"), errdetail ? errdetail_internal("parameters: %s", errdetail) : 0);
      }
      // Put the first result row into the target
      exec_move_row(estate, target, tuptab.vals[0], tuptab.tupdesc);
    }
    // clean up after exec_move_row()
    exec_eval_cleanup(estate);
  }
  // It might be a good idea to raise an error if the query returned
  // tuples that are being ignored, but historically we have not done
  // that.
  // Release any result from SPI_execute, as well as transient data
  SPI_freetuptable(SPI_tuptable);
  MemoryContextReset(stmt_mcontext);
  return PLPGSQL_RC_OK;
}

/**
 * exec_stmt_dynfors      Execute a dynamic query, assign each
 *         tuple to a record or row and
 *         execute a group of statements
 *         for it.
 */
export function exec_stmt_dynfors(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_dynfors): number {
  let portal: PortalData = null;
  let rc: number = 0;
  portal = exec_dynquery_with_params(estate, stmt.query, stmt.params, null, CURSOR_OPT_NO_SCROLL);
  // Execute the loop
  rc = exec_for_query(estate, stmt as any as PLpgSQL_stmt_forq, portal, true);
  // Close the implicit cursor
  SPI_cursor_close(portal);
  return rc;
}

/** exec_stmt_open      Execute an OPEN cursor statement */
export function exec_stmt_open(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_open): number {
  let curvar: PLpgSQL_var = null;
  let stmt_mcontext: MemoryContextData = null;
  let curname: Ptr = null;
  let query: PLpgSQL_expr = null;
  let portal: PortalData = null;
  let paramLI: ParamListInfoData = null;
  // Get the cursor variable and if it has an assigned name, check
  // that it's not in use currently.
  curvar = estate.datums[stmt.curvar] as any as PLpgSQL_var;
  if (!curvar.isnull) {
    let oldcontext: MemoryContextData = null;
    // We only need stmt_mcontext to hold the cursor name string
    stmt_mcontext = get_stmt_mcontext(estate);
    oldcontext = MemoryContextSwitchTo(stmt_mcontext);
    curname = text_to_cstring(DatumGetPointer(curvar.value));
    MemoryContextSwitchTo(oldcontext);
    if (SPI_cursor_find(curname) !== null) {
      throw ereport(21, $c, 4814, 'exec_stmt_open')(errcode(50462852), errmsg("cursor \"%s\" already in use", curname));
    }
  }
  // Process the OPEN according to its type.
  if (stmt.query !== null) {
    // This is an OPEN refcursor FOR SELECT ...
    //
    // We just make sure the query is planned. The real work is
    // done downstairs.
    query = stmt.query;
    if (query.plan === null) {
      exec_prepare_plan(estate, query, stmt.cursor_options);
    }
  } else if (stmt.dynquery !== null) {
    // This is an OPEN refcursor FOR EXECUTE ...
    portal = exec_dynquery_with_params(estate, stmt.dynquery, stmt.params, curname, stmt.cursor_options);
    // If cursor variable was NULL, store the generated portal name in it,
    // after verifying it's okay to assign to.
    //
    // Note: exec_dynquery_with_params already reset the stmt_mcontext, so
    // curname is a dangling pointer here; but testing it for nullness is
    // OK.
    if (curname === null) {
      exec_check_assignable(estate, stmt.curvar);
      assign_text_var(estate, curvar, portal.name);
    }
    return PLPGSQL_RC_OK;
  } else {
    // This is an OPEN cursor
    //
    // Note: parser should already have checked that statement supplies
    // args iff cursor needs them, but we check again to be safe.
    if (stmt.argquery !== null) {
      // OPEN CURSOR with args.  We fake a SELECT ... INTO ...
      // statement to evaluate the args and put 'em into the
      // internal row.
      if (curvar.cursor_explicit_argrow < 0) {
        throw ereport(21, $c, 4884, 'exec_stmt_open')(errcode(16801924), errmsg("arguments given for cursor without arguments"));
      }
      const set_args = new PLpgSQL_stmt_execsql();
      set_args.cmd_type = PLPGSQL_STMT_EXECSQL;
      set_args.lineno = stmt.lineno;
      set_args.sqlstmt = stmt.argquery;
      set_args.into = true;
      // XXX historically this has not been STRICT
      set_args.target = estate.datums[curvar.cursor_explicit_argrow] as any as PLpgSQL_variable;
      if (exec_stmt_execsql(estate, set_args) !== PLPGSQL_RC_OK) {
        throw elog(21, $c, 4898, 'exec_stmt_open')("open cursor failed during argument processing");
      }
    } else {
      if (curvar.cursor_explicit_argrow >= 0) {
        throw ereport(21, $c, 4903, 'exec_stmt_open')(errcode(16801924), errmsg("arguments required for cursor"));
      }
    }
    query = curvar.cursor_explicit_expr;
    if (query.plan === null) {
      exec_prepare_plan(estate, query, curvar.cursor_options);
    }
  }
  // Set up ParamListInfo for this query
  paramLI = setup_param_list(estate, query);
  // Open the cursor (the paramlist will get copied into the portal)
  portal = SPI_cursor_open_with_paramlist(curname, query.plan, paramLI, estate.readonly_func);
  if (portal === null) {
    throw elog(21, $c, 4925, 'exec_stmt_open')("could not open cursor: %s", SPI_result_code_string(SPI_result));
  }
  // If cursor variable was NULL, store the generated portal name in it,
  // after verifying it's okay to assign to.
  if (curname === null) {
    exec_check_assignable(estate, stmt.curvar);
    assign_text_var(estate, curvar, portal.name);
  }
  // If we had any transient data, clean it up
  exec_eval_cleanup(estate);
  if (stmt_mcontext) {
    MemoryContextReset(stmt_mcontext);
  }
  return PLPGSQL_RC_OK;
}

/**
 * exec_stmt_fetch      Fetch from a cursor into a target, or just
 *             move the current position of the cursor
 */
export function exec_stmt_fetch(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_fetch): number {
  let curvar: PLpgSQL_var = null;
  let how_many: number = stmt.how_many;
  let tuptab: SPITupleTable = null;
  let portal: PortalData = null;
  let curname: Ptr = null;
  let n: bigint = 0n;
  let oldcontext: MemoryContextData = null;
  // Get the portal of the cursor by name
  curvar = estate.datums[stmt.curvar] as any as PLpgSQL_var;
  if (curvar.isnull) {
    throw ereport(21, $c, 4969, 'exec_stmt_fetch')(errcode(67108994), errmsg("cursor variable \"%s\" is null", curvar.refname));
  }
  // Use eval_mcontext for short-lived string
  oldcontext = MemoryContextSwitchTo(estate.eval_econtext.ecxt_per_tuple_memory);
  curname = text_to_cstring(DatumGetPointer(curvar.value));
  MemoryContextSwitchTo(oldcontext);
  portal = SPI_cursor_find(curname);
  if (portal === null) {
    throw ereport(21, $c, 4980, 'exec_stmt_fetch')(errcode(259), errmsg("cursor \"%s\" does not exist", curname));
  }
  // Calculate position for FETCH_RELATIVE or FETCH_ABSOLUTE
  if (stmt.expr) {
    const isnull = [false];
    // XXX should be doing this in LONG not INT width
    how_many = exec_eval_integer(estate, stmt.expr, isnull);
    if (isnull[0]) {
      throw ereport(21, $c, 4993, 'exec_stmt_fetch')(errcode(67108994), errmsg("relative or absolute cursor position is null"));
    }
    exec_eval_cleanup(estate);
  }
  if (!stmt.is_move) {
    let target: PLpgSQL_variable = null;
    // Fetch 1 tuple from the cursor
    SPI_scroll_cursor_fetch(portal, stmt.direction, how_many);
    tuptab = SPI_tuptable;
    n = SPI_processed;
    // Set the target appropriately.
    target = estate.datums[stmt.target.dno] as any as PLpgSQL_variable;
    if (n === 0n) {
      exec_move_row(estate, target, null, tuptab.tupdesc);
    } else {
      exec_move_row(estate, target, tuptab.vals[0], tuptab.tupdesc);
    }
    exec_eval_cleanup(estate);
    SPI_freetuptable(tuptab);
  } else {
    // Move the cursor
    SPI_scroll_cursor_move(portal, stmt.direction, how_many);
    n = SPI_processed;
  }
  // Set the ROW_COUNT and the global FOUND variable appropriately.
  estate.eval_processed = n;
  exec_set_found(estate, n !== 0n);
  return PLPGSQL_RC_OK;
}

/** exec_stmt_close      Close a cursor */
export function exec_stmt_close(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_close): number {
  let curvar: PLpgSQL_var = null;
  let portal: PortalData = null;
  let curname: Ptr = null;
  let oldcontext: MemoryContextData = null;
  // Get the portal of the cursor by name
  curvar = estate.datums[stmt.curvar] as any as PLpgSQL_var;
  if (curvar.isnull) {
    throw ereport(21, $c, 5057, 'exec_stmt_close')(errcode(67108994), errmsg("cursor variable \"%s\" is null", curvar.refname));
  }
  // Use eval_mcontext for short-lived string
  oldcontext = MemoryContextSwitchTo(estate.eval_econtext.ecxt_per_tuple_memory);
  curname = text_to_cstring(DatumGetPointer(curvar.value));
  MemoryContextSwitchTo(oldcontext);
  portal = SPI_cursor_find(curname);
  if (portal === null) {
    throw ereport(21, $c, 5068, 'exec_stmt_close')(errcode(259), errmsg("cursor \"%s\" does not exist", curname));
  }
  // And close it.
  SPI_cursor_close(portal);
  return PLPGSQL_RC_OK;
}

/**
 * exec_stmt_commit
 *
 * Commit the transaction.
 */
export function exec_stmt_commit(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_commit): number {
  if (stmt.chain) {
    SPI_commit_and_chain();
  } else {
    SPI_commit();
  }
  // We need to build new simple-expression infrastructure, since the old
  // data structures are gone.
  estate.simple_eval_estate = null;
  estate.simple_eval_resowner = null;
  plpgsql_create_econtext(estate);
  return PLPGSQL_RC_OK;
}

/**
 * exec_stmt_rollback
 *
 * Abort the transaction.
 */
export function exec_stmt_rollback(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_rollback): number {
  if (stmt.chain) {
    SPI_rollback_and_chain();
  } else {
    SPI_rollback();
  }
  // We need to build new simple-expression infrastructure, since the old
  // data structures are gone.
  estate.simple_eval_estate = null;
  estate.simple_eval_resowner = null;
  plpgsql_create_econtext(estate);
  return PLPGSQL_RC_OK;
}

/** exec_assign_expr      Put an expression's result into a variable. */
export function exec_assign_expr(estate: PLpgSQL_execstate, target: PLpgSQL_datum, expr: PLpgSQL_expr): void {
  let value: Datum = 0;
  const isnull = [false];
  const valtype = [0];
  const valtypmod = [0];
  // If first time through, create a plan for this expression.
  if (expr.plan === null) {
    exec_prepare_plan(estate, expr, 0);
  }
  value = exec_eval_expr(estate, expr, isnull, valtype, valtypmod);
  exec_assign_value(estate, target, value, isnull[0], valtype[0], valtypmod[0]);
  exec_eval_cleanup(estate);
}

/**
 * exec_assign_c_string    Put a C string into a text variable.
 *
 * We take a NULL pointer as signifying empty string, not SQL null.
 *
 * As with the underlying exec_assign_value, caller is expected to do
 * exec_eval_cleanup later.
 */
export function exec_assign_c_string(estate: PLpgSQL_execstate, target: PLpgSQL_datum, str: Ptr): void {
  let value: Ptr = null;
  let oldcontext: MemoryContextData = null;
  // Use eval_mcontext for short-lived text value
  oldcontext = MemoryContextSwitchTo(estate.eval_econtext.ecxt_per_tuple_memory);
  if (str !== null) {
    value = cstring_to_text(str);
  } else {
    value = cstring_to_text($(""));
  }
  MemoryContextSwitchTo(oldcontext);
  exec_assign_value(estate, target, value ?? 0, false, TEXTOID, -1);
}

/**
 * exec_assign_value      Put a value into a target datum
 *
 * Note: in some code paths, this will leak memory in the eval_mcontext;
 * we assume that will be cleaned up later by exec_eval_cleanup.  We cannot
 * call exec_eval_cleanup here for fear of destroying the input Datum value.
 */
export function exec_assign_value(estate: PLpgSQL_execstate, target: PLpgSQL_datum, value: Datum, isNull_in: boolean, valtype: Oid, valtypmod: number): void {
  const isNull = [isNull_in];
  switch (target.dtype) {
    case PLPGSQL_DTYPE_VAR:
    case PLPGSQL_DTYPE_PROMISE:
      {
        // Target is a variable
        const var_: PLpgSQL_var = target as any as PLpgSQL_var;
        let newvalue: Datum = 0;
        newvalue = exec_cast_value(estate, value, isNull, valtype, valtypmod, var_.datatype.typoid, var_.datatype.atttypmod);
        if (isNull[0] && var_.notnull) {
          throw ereport(21, $c, 5217, 'exec_assign_value')(errcode(67108994), errmsg("null value cannot be assigned to variable \"%s\" declared NOT NULL", var_.refname));
        }
        // If type is by-reference, copy the new value (which is
        // probably in the eval_mcontext) into the procedure's main
        // memory context.  But if it's a read/write reference to an
        // expanded object, no physical copy needs to happen; at most
        // we need to reparent the object's memory context.
        //
        // If it's an array, we force the value to be stored in R/W
        // expanded form.  This wins if the function later does, say,
        // a lot of array subscripting operations on the variable, and
        // otherwise might lose.  We might need to use a different
        // heuristic, but it's too soon to tell.  Also, are there
        // cases where it'd be useful to force non-array values into
        // expanded form?
        if (!var_.datatype.typbyval && !isNull[0]) {
          if (var_.datatype.typisarray && !VARATT_IS_EXTERNAL_EXPANDED_RW(DatumGetPointer(newvalue))) {
            // array and not already R/W, so apply expand_array
            newvalue = expand_array(newvalue, estate.datum_context, null);
          } else {
            // else transfer value if R/W, else just datumCopy
            newvalue = datumTransfer(newvalue, false, var_.datatype.typlen);
          }
        }
        // Now free the old value, if any, and assign the new one. But
        // skip the assignment if old and new values are the same.
        // Note that for expanded objects, this test is necessary and
        // cannot reliably be made any earlier; we have to be looking
        // at the object's standard R/W pointer to be sure pointer
        // equality is meaningful.
        //
        // Also, if it's a promise variable, we should disarm the
        // promise in any case --- otherwise, assigning null to an
        // armed promise variable would fail to disarm the promise.
        if (var_.value !== newvalue || var_.isnull || isNull[0]) {
          assign_simple_var(estate, var_, newvalue, isNull[0], !var_.datatype.typbyval && !isNull[0]);
        } else {
          var_.promise = PLPGSQL_PROMISE_NONE;
        }
        break;
      }
    case PLPGSQL_DTYPE_ROW:
      {
        // Target is a row variable
        const row: PLpgSQL_row = target as any as PLpgSQL_row;
        if (isNull[0]) {
          // If source is null, just assign nulls to the row
          exec_move_row(estate, row as any as PLpgSQL_variable, null, null);
        } else {
          // Source must be of RECORD or composite type
          if (!type_is_rowtype(valtype)) {
            throw ereport(21, $c, 5293, 'exec_assign_value')(errcode(67141764), errmsg("cannot assign non-composite value to a row variable"));
          }
          exec_move_row_from_datum(estate, row as any as PLpgSQL_variable, value);
        }
        break;
      }
    case PLPGSQL_DTYPE_REC:
      {
        // Target is a record variable
        const rec: PLpgSQL_rec = target as any as PLpgSQL_rec;
        if (isNull[0]) {
          if (rec.notnull) {
            throw ereport(21, $c, 5312, 'exec_assign_value')(errcode(67108994), errmsg("null value cannot be assigned to variable \"%s\" declared NOT NULL", rec.refname));
          }
          // Set variable to a simple NULL
          exec_move_row(estate, rec as any as PLpgSQL_variable, null, null);
        } else {
          // Source must be of RECORD or composite type
          if (!type_is_rowtype(valtype)) {
            throw ereport(21, $c, 5325, 'exec_assign_value')(errcode(67141764), errmsg("cannot assign non-composite value to a record variable"));
          }
          exec_move_row_from_datum(estate, rec as any as PLpgSQL_variable, value);
        }
        break;
      }
    case PLPGSQL_DTYPE_RECFIELD:
      {
        // Target is a field of a record
        const recfield: PLpgSQL_recfield = target as any as PLpgSQL_recfield;
        let rec: PLpgSQL_rec = null;
        let erh: ExpandedRecordHeader = null;
        rec = estate.datums[recfield.recparentno] as any as PLpgSQL_rec;
        erh = rec.erh;
        // If record variable is NULL, instantiate it if it has a
        // named composite type, else complain.  (This won't change
        // the logical state of the record, but if we successfully
        // assign below, the unassigned fields will all become NULLs.)
        if (erh === null) {
          instantiate_empty_record_variable(estate, rec);
          erh = rec.erh;
        }
        // Look up the field's properties if we have not already, or
        // if the tuple descriptor ID changed since last time.
        if (recfield.rectupledescid !== erh.er_tupdesc_id) {
          if (!expanded_record_lookup_field(erh, recfield.fieldname, recfield.finfo)) {
            throw ereport(21, $c, 5367, 'exec_assign_value')(errcode(50360452), errmsg("record \"%s\" has no field \"%s\"", rec.refname, recfield.fieldname));
          }
          recfield.rectupledescid = erh.er_tupdesc_id;
        }
        // Cast the new value to the right type, if needed.
        value = exec_cast_value(estate, value, isNull, valtype, valtypmod, recfield.finfo.ftypeid, recfield.finfo.ftypmod);
        // Edge case: the cast step can run user-defined code, which
        // could call the current plpgsql function recursively, and
        // potentially change the recfield datum underneath us.  If we
        // see the tupdesc ID change, repeat the lookup, and allow it
        // so long as the field datatype didn't change.
        if (recfield.rectupledescid !== erh.er_tupdesc_id) {
          const save_finfo = recfield.finfo.$clone();
          if (!expanded_record_lookup_field(erh, recfield.fieldname, recfield.finfo)) {
            throw ereport(21, $c, 5397, 'exec_assign_value')(errcode(50360452), errmsg("record \"%s\" has no field \"%s\"", rec.refname, recfield.fieldname));
          }
          recfield.rectupledescid = erh.er_tupdesc_id;
          if (save_finfo.ftypeid !== recfield.finfo.ftypeid || save_finfo.ftypmod !== recfield.finfo.ftypmod) {
            throw ereport(21, $c, 5404, 'exec_assign_value')(errcode(1088), errmsg("record \"%s\" field \"%s\" changed type during assignment", rec.refname, recfield.fieldname));
          }
        }
        // We don't support assignments to system columns.
        if (recfield.finfo.fnumber <= 0) {
          throw ereport(21, $c, 5412, 'exec_assign_value')(errcode(1088), errmsg("cannot assign to system column \"%s\"", recfield.fieldname));
        }
        // All OK, assign it.
        expanded_record_set_field_internal(erh, recfield.finfo.fnumber, value, isNull[0], !estate.atomic, true);
        break;
      }
    default:
      throw elog(21, $c, 5424, 'exec_assign_value')("unrecognized dtype: %d", target.dtype);
  }
}

/**
 * exec_eval_datum        Get current value of a PLpgSQL_datum
 *
 * The type oid, typmod, value in Datum format, and null flag are returned.
 *
 * At present this doesn't handle PLpgSQL_expr datums; that's not needed
 * because we never pass references to such datums to SPI.
 *
 * NOTE: the returned Datum points right at the stored value in the case of
 * pass-by-reference datatypes.  Generally callers should take care not to
 * modify the stored value.  Some callers intentionally manipulate variables
 * referenced by R/W expanded pointers, though; it is those callers'
 * responsibility that the results are semantically OK.
 *
 * In some cases we have to palloc a return value, and in such cases we put
 * it into the estate's eval_mcontext.
 */
export function exec_eval_datum(estate: PLpgSQL_execstate, datum: PLpgSQL_datum, typeid: Arr<Oid>, typetypmod: Arr<number>, value: Arr<Datum>, isnull: Arr<boolean>): void {
  let oldcontext: MemoryContextData = null;
  switch (datum.dtype) {
    case PLPGSQL_DTYPE_PROMISE:
      // fulfill promise if needed, then handle like regular var
      plpgsql_fulfill_promise(estate, datum as any as PLpgSQL_var);
    case PLPGSQL_DTYPE_VAR:
      {
        const var_: PLpgSQL_var = datum as any as PLpgSQL_var;
        typeid[0] = var_.datatype.typoid;
        typetypmod[0] = var_.datatype.atttypmod;
        value[0] = var_.value;
        isnull[0] = var_.isnull;
        break;
      }
    case PLPGSQL_DTYPE_ROW:
      {
        const row: PLpgSQL_row = datum as any as PLpgSQL_row;
        let tup: HeapTupleData = null;
        // We get here if there are multiple OUT parameters
        if (row.rowtupdesc === null) { // should not happen
          throw elog(21, $c, 5481, 'exec_eval_datum')("row variable has no tupdesc");
        }
        // Make sure we have a valid type/typmod setting
        BlessTupleDesc(row.rowtupdesc);
        oldcontext = MemoryContextSwitchTo(estate.eval_econtext.ecxt_per_tuple_memory);
        tup = make_tuple_from_row(estate, row, row.rowtupdesc);
        if (tup === null) {
          // should not happen
          throw elog(21, $c, 5487, 'exec_eval_datum')("row not compatible with its own tupdesc");
        }
        typeid[0] = row.rowtupdesc.tdtypeid;
        typetypmod[0] = row.rowtupdesc.tdtypmod;
        value[0] = HeapTupleGetDatum(tup);
        isnull[0] = false;
        MemoryContextSwitchTo(oldcontext);
        break;
      }
    case PLPGSQL_DTYPE_REC:
      {
        const rec: PLpgSQL_rec = datum as any as PLpgSQL_rec;
        if (rec.erh === null) {
          // Treat uninstantiated record as a simple NULL
          value[0] = 0;
          isnull[0] = true;
          // Report variable's declared type
          typeid[0] = rec.rectypeid;
          typetypmod[0] = -1;
        } else {
          if ((rec.erh.flags & 5) === 0) {
            // Empty record is also a NULL
            value[0] = 0;
            isnull[0] = true;
          } else {
            value[0] = ExpandedRecordGetDatum(rec.erh);
            isnull[0] = false;
          }
          if (rec.rectypeid !== RECORDOID) {
            // Report variable's declared type, if not RECORD
            typeid[0] = rec.rectypeid;
            typetypmod[0] = -1;
          } else {
            // Report record's actual type if declared RECORD
            typeid[0] = rec.erh.er_typeid;
            typetypmod[0] = rec.erh.er_typmod;
          }
        }
        break;
      }
    case PLPGSQL_DTYPE_RECFIELD:
      {
        const recfield: PLpgSQL_recfield = datum as any as PLpgSQL_recfield;
        let rec: PLpgSQL_rec = null;
        let erh: ExpandedRecordHeader = null;
        rec = estate.datums[recfield.recparentno] as any as PLpgSQL_rec;
        erh = rec.erh;
        // If record variable is NULL, instantiate it if it has a
        // named composite type, else complain.  (This won't change
        // the logical state of the record: it's still NULL.)
        if (erh === null) {
          instantiate_empty_record_variable(estate, rec);
          erh = rec.erh;
        }
        // Look up the field's properties if we have not already, or
        // if the tuple descriptor ID changed since last time.
        if (recfield.rectupledescid !== erh.er_tupdesc_id) {
          if (!expanded_record_lookup_field(erh, recfield.fieldname, recfield.finfo)) {
            throw ereport(21, $c, 5567, 'exec_eval_datum')(errcode(50360452), errmsg("record \"%s\" has no field \"%s\"", rec.refname, recfield.fieldname));
          }
          recfield.rectupledescid = erh.er_tupdesc_id;
        }
        // Report type data.
        typeid[0] = recfield.finfo.ftypeid;
        typetypmod[0] = recfield.finfo.ftypmod;
        // And fetch the field value.
        value[0] = expanded_record_get_field(erh, recfield.finfo.fnumber, isnull);
        break;
      }
    default:
      throw elog(21, $c, 5586, 'exec_eval_datum')("unrecognized dtype: %d", datum.dtype);
  }
}

/**
 * plpgsql_exec_get_datum_type        Get datatype of a PLpgSQL_datum
 *
 * This is the same logic as in exec_eval_datum, but we skip acquiring
 * the actual value of the variable.  Also, needn't support DTYPE_ROW.
 */
export function plpgsql_exec_get_datum_type(estate: PLpgSQL_execstate, datum: PLpgSQL_datum): Oid {
  let typeid: Oid = 0;
  switch (datum.dtype) {
    case PLPGSQL_DTYPE_VAR:
    case PLPGSQL_DTYPE_PROMISE:
      {
        const var_: PLpgSQL_var = datum as any as PLpgSQL_var;
        typeid = var_.datatype.typoid;
        break;
      }
    case PLPGSQL_DTYPE_REC:
      {
        const rec: PLpgSQL_rec = datum as any as PLpgSQL_rec;
        if (rec.erh === null || rec.rectypeid !== RECORDOID) {
          // Report variable's declared type
          typeid = rec.rectypeid;
        } else {
          // Report record's actual type if declared RECORD
          typeid = rec.erh.er_typeid;
        }
        break;
      }
    case PLPGSQL_DTYPE_RECFIELD:
      {
        const recfield: PLpgSQL_recfield = datum as any as PLpgSQL_recfield;
        let rec: PLpgSQL_rec = null;
        rec = estate.datums[recfield.recparentno] as any as PLpgSQL_rec;
        // If record variable is NULL, instantiate it if it has a
        // named composite type, else complain.  (This won't change
        // the logical state of the record: it's still NULL.)
        if (rec.erh === null) {
          instantiate_empty_record_variable(estate, rec);
        }
        // Look up the field's properties if we have not already, or
        // if the tuple descriptor ID changed since last time.
        if (recfield.rectupledescid !== rec.erh.er_tupdesc_id) {
          if (!expanded_record_lookup_field(rec.erh, recfield.fieldname, recfield.finfo)) {
            throw ereport(21, $c, 5654, 'plpgsql_exec_get_datum_type')(errcode(50360452), errmsg("record \"%s\" has no field \"%s\"", rec.refname, recfield.fieldname));
          }
          recfield.rectupledescid = rec.erh.er_tupdesc_id;
        }
        typeid = recfield.finfo.ftypeid;
        break;
      }
    default:
      throw elog(21, $c, 5666, 'plpgsql_exec_get_datum_type')("unrecognized dtype: %d", datum.dtype);
      typeid = InvalidOid; // keep compiler quiet
      break;
  }
  return typeid;
}

/**
 * plpgsql_exec_get_datum_type_info      Get datatype etc of a PLpgSQL_datum
 *
 * An extended version of plpgsql_exec_get_datum_type, which also retrieves the
 * typmod and collation of the datum.  Note however that we don't report the
 * possibly-mutable typmod of RECORD values, but say -1 always.
 */
export function plpgsql_exec_get_datum_type_info(estate: PLpgSQL_execstate, datum: PLpgSQL_datum, typeId: Arr<Oid>, typMod: Arr<number>, collation: Arr<Oid>): void {
  switch (datum.dtype) {
    case PLPGSQL_DTYPE_VAR:
    case PLPGSQL_DTYPE_PROMISE:
      {
        const var_: PLpgSQL_var = datum as any as PLpgSQL_var;
        typeId[0] = var_.datatype.typoid;
        typMod[0] = var_.datatype.atttypmod;
        collation[0] = var_.datatype.collation;
        break;
      }
    case PLPGSQL_DTYPE_REC:
      {
        const rec: PLpgSQL_rec = datum as any as PLpgSQL_rec;
        if (rec.erh === null || rec.rectypeid !== RECORDOID) {
          // Report variable's declared type
          typeId[0] = rec.rectypeid;
          typMod[0] = -1;
        } else {
          // Report record's actual type if declared RECORD
          typeId[0] = rec.erh.er_typeid;
          // do NOT return the mutable typmod of a RECORD variable
          typMod[0] = -1;
        }
        // composite types are never collatable
        collation[0] = InvalidOid;
        break;
      }
    case PLPGSQL_DTYPE_RECFIELD:
      {
        const recfield: PLpgSQL_recfield = datum as any as PLpgSQL_recfield;
        let rec: PLpgSQL_rec = null;
        rec = estate.datums[recfield.recparentno] as any as PLpgSQL_rec;
        // If record variable is NULL, instantiate it if it has a
        // named composite type, else complain.  (This won't change
        // the logical state of the record: it's still NULL.)
        if (rec.erh === null) {
          instantiate_empty_record_variable(estate, rec);
        }
        // Look up the field's properties if we have not already, or
        // if the tuple descriptor ID changed since last time.
        if (recfield.rectupledescid !== rec.erh.er_tupdesc_id) {
          if (!expanded_record_lookup_field(rec.erh, recfield.fieldname, recfield.finfo)) {
            throw ereport(21, $c, 5745, 'plpgsql_exec_get_datum_type_info')(errcode(50360452), errmsg("record \"%s\" has no field \"%s\"", rec.refname, recfield.fieldname));
          }
          recfield.rectupledescid = rec.erh.er_tupdesc_id;
        }
        typeId[0] = recfield.finfo.ftypeid;
        typMod[0] = recfield.finfo.ftypmod;
        collation[0] = recfield.finfo.fcollation;
        break;
      }
    default:
      throw elog(21, $c, 5759, 'plpgsql_exec_get_datum_type_info')("unrecognized dtype: %d", datum.dtype);
      typeId[0] = InvalidOid; // keep compiler quiet
      typMod[0] = -1;
      collation[0] = InvalidOid;
      break;
  }
}

/**
 * exec_eval_integer    Evaluate an expression, coerce result to int4
 *
 * Note we do not do exec_eval_cleanup here; the caller must do it at
 * some later point.  (We do this because the caller may be holding the
 * results of other, pass-by-reference, expression evaluations, such as
 * an array value to be subscripted.)
 */
export function exec_eval_integer(estate: PLpgSQL_execstate, expr: PLpgSQL_expr, isNull: Arr<boolean>): number {
  let exprdatum: Datum = 0;
  const exprtypeid = [0];
  const exprtypmod = [0];
  exprdatum = exec_eval_expr(estate, expr, isNull, exprtypeid, exprtypmod);
  exprdatum = exec_cast_value(estate, exprdatum, isNull, exprtypeid[0], exprtypmod[0], INT4OID, -1);
  return DatumGetInt32(exprdatum);
}

/**
 * exec_eval_boolean    Evaluate an expression, coerce result to bool
 *
 * Note we do not do exec_eval_cleanup here; the caller must do it at
 * some later point.
 */
export function exec_eval_boolean(estate: PLpgSQL_execstate, expr: PLpgSQL_expr, isNull: Arr<boolean>): boolean {
  let exprdatum: Datum = 0;
  const exprtypeid = [0];
  const exprtypmod = [0];
  exprdatum = exec_eval_expr(estate, expr, isNull, exprtypeid, exprtypmod);
  exprdatum = exec_cast_value(estate, exprdatum, isNull, exprtypeid[0], exprtypmod[0], BOOLOID, -1);
  return DatumGetBool(exprdatum);
}

/**
 * exec_eval_expr      Evaluate an expression and return
 *         the result Datum, along with data type/typmod.
 *
 * NOTE: caller must do exec_eval_cleanup when done with the Datum.
 */
export function exec_eval_expr(estate: PLpgSQL_execstate, expr: PLpgSQL_expr, isNull: Arr<boolean>, rettype: Arr<Oid>, rettypmod: Arr<number>): Datum {
  const result: Datum[] = [0];
  let rc: number = 0;
  let attr: FormData_pg_attribute = null;
  // If first time through, create a plan for this expression.
  if (expr.plan === null) {
    exec_prepare_plan(estate, expr, CURSOR_OPT_PARALLEL_OK);
  }
  // If this is a simple expression, bypass SPI and use the executor
  // directly
  if (exec_eval_simple_expr(estate, expr, result, isNull, rettype, rettypmod)) {
    return result[0];
  }
  // Else do it the hard way via exec_run_select
  rc = exec_run_select(estate, expr, 0, null);
  if (rc !== SPI_OK_SELECT) {
    throw ereport(21, $c, 5852, 'exec_eval_expr')(errcode(151027844), errmsg("query did not return data"), errcontext_msg("query: %s", expr.query));
  }
  // Check that the expression returns exactly one column...
  if (estate.eval_tuptable.tupdesc.natts !== 1) {
    throw ereport(21, $c, 5861, 'exec_eval_expr')(errcode(16801924), errmsg_plural($("query returned %d column"), $("query returned %d columns"), estate.eval_tuptable.tupdesc.natts, estate.eval_tuptable.tupdesc.natts), errcontext_msg("query: %s", expr.query));
  }
  // ... and get the column's datatype.
  attr = TupleDescAttr(estate.eval_tuptable.tupdesc, 0);
  rettype[0] = attr.atttypid;
  rettypmod[0] = attr.atttypmod;
  // If there are no rows selected, the result is a NULL of that type.
  if (estate.eval_processed === 0n) {
    isNull[0] = true;
    return 0;
  }
  // Check that the expression returned no more than one row.
  if (estate.eval_processed !== 1n) {
    throw ereport(21, $c, 5889, 'exec_eval_expr')(errcode(66), errmsg("query returned more than one row"), errcontext_msg("query: %s", expr.query));
  }
  // Return the single result Datum.
  return SPI_getbinval(estate.eval_tuptable.vals[0], estate.eval_tuptable.tupdesc, 1, isNull);
}

/**
 * exec_run_select      Execute a select query
 *
 * Note: passing maxtuples different from 0 ("return all tuples") is
 * deprecated because it will prevent parallel execution of the query.
 * However, we retain the parameter in case we need it someday.
 */
export function exec_run_select(estate: PLpgSQL_execstate, expr: PLpgSQL_expr, maxtuples: number, portalP: Arr<PortalData>): number {
  let paramLI: ParamListInfoData = null;
  let rc: number = 0;
  // On the first call for this expression generate the plan.
  //
  // If we don't need to return a portal, then we're just going to execute
  // the query immediately, which means it's OK to use a parallel plan, even
  // if the number of rows being fetched is limited.  If we do need to
  // return a portal (i.e., this is for a FOR loop), the user's code might
  // invoke additional operations inside the FOR loop, making parallel query
  // unsafe.  In any case, we don't expect any cursor operations to be done,
  // so specify NO_SCROLL for efficiency and semantic safety.
  if (expr.plan === null) {
    let cursorOptions: number = CURSOR_OPT_NO_SCROLL;
    if (portalP === null) {
      cursorOptions |= CURSOR_OPT_PARALLEL_OK;
    }
    exec_prepare_plan(estate, expr, cursorOptions);
  }
  // Set up ParamListInfo to pass to executor
  paramLI = setup_param_list(estate, expr);
  // If a portal was requested, put the query and paramlist into the portal
  if (portalP !== null) {
    portalP[0] = SPI_cursor_open_with_paramlist(null, expr.plan, paramLI, estate.readonly_func);
    if (portalP[0] === null) {
      throw elog(21, $c, 5951, 'exec_run_select')("could not open implicit cursor for query \"%s\": %s", expr.query, SPI_result_code_string(SPI_result));
    }
    exec_eval_cleanup(estate);
    return SPI_OK_CURSOR;
  }
  // Execute the query
  rc = SPI_execute_plan_with_paramlist(expr.plan, paramLI, estate.readonly_func, maxtuples);
  if (rc !== SPI_OK_SELECT) {
    // SELECT INTO deserves a special error message, because "query is not
    // a SELECT" is not very helpful in that case.
    if (rc === SPI_OK_SELINTO) {
      throw ereport(21, $c, 5969, 'exec_run_select')(errcode(16801924), errmsg("query is SELECT INTO, but it should be plain SELECT"), errcontext_msg("query: %s", expr.query));
    } else {
      throw ereport(21, $c, 5974, 'exec_run_select')(errcode(16801924), errmsg("query is not a SELECT"), errcontext_msg("query: %s", expr.query));
    }
  }
  // Save query results for eventual cleanup
  estate.eval_tuptable = SPI_tuptable;
  estate.eval_processed = SPI_processed;
  return rc;
}

/**
 * exec_for_query --- execute body of FOR loop for each row from a portal
 *
 * Used by exec_stmt_fors, exec_stmt_forc and exec_stmt_dynfors
 */
export function exec_for_query(estate: PLpgSQL_execstate, stmt: PLpgSQL_stmt_forq, portal: PortalData, prefetch_ok: boolean): number {
  let var_: PLpgSQL_variable = null;
  let tuptab: SPITupleTable = null;
  let found: boolean = false;
  let rc: number = 0;
  let previous_id: bigint = 0n;
  let tupdescs_match: boolean = false;
  let n: bigint = 0n;
  loop_exit: {
    found = false;
    rc = PLPGSQL_RC_OK;
    previous_id = 1n;
    tupdescs_match = true;
    // Fetch loop variable's datum entry
    var_ = estate.datums[stmt.var.dno] as any as PLpgSQL_variable;
    // Make sure the portal doesn't get closed by the user statements we
    // execute.
    PinPortal(portal);
    // In a non-atomic context, we dare not prefetch, even if it would
    // otherwise be safe.  Aside from any semantic hazards that that might
    // create, if we prefetch toasted data and then the user commits the
    // transaction, the toast references could turn into dangling pointers.
    // (Rows we haven't yet fetched from the cursor are safe, because the
    // PersistHoldablePortal mechanism handles this scenario.)
    if (!estate.atomic) {
      prefetch_ok = false;
    }
    // Fetch the initial tuple(s).  If prefetching is allowed then we grab a
    // few more rows to avoid multiple trips through executor startup
    // overhead.
    SPI_cursor_fetch(portal, true, prefetch_ok ? 10 : 1);
    tuptab = SPI_tuptable;
    n = SPI_processed;
    // If the query didn't return any rows, set the target to NULL and fall
    // through with found = false.
    if (n === 0n) {
      exec_move_row(estate, var_, null, tuptab.tupdesc);
      exec_eval_cleanup(estate);
    } else {
      found = true; // processed at least one tuple
    }
    // Now do the loop
    while (n > 0n) {
      let i: bigint = 0n;
      for (i = 0n; i < n; i++) {
        // Assign the tuple to the target.  Here, because we know that all
        // loop iterations should be assigning the same tupdesc, we can
        // optimize away repeated creations of expanded records with
        // identical tupdescs.  Testing for changes of er_tupdesc_id is
        // reliable even if the loop body contains assignments that
        // replace the target's value entirely, because it's assigned from
        // a process-global counter.  The case where the tupdescs don't
        // match could possibly be handled more efficiently than this
        // coding does, but it's not clear extra effort is worthwhile.
        if (var_.dtype === PLPGSQL_DTYPE_REC) {
          const rec: PLpgSQL_rec = var_ as any as PLpgSQL_rec;
          if (rec.erh !== null && rec.erh.er_tupdesc_id === previous_id && tupdescs_match) {
            // Only need to assign a new tuple value
            expanded_record_set_tuple(rec.erh, tuptab.vals[Number(i)], true, !estate.atomic);
          } else {
            // First time through, or var's tupdesc changed in loop,
            // or we have to do it the hard way because type coercion
            // is needed.
            exec_move_row(estate, var_, tuptab.vals[Number(i)], tuptab.tupdesc);
            // Check to see if physical assignment is OK next time.
            // Once the tupdesc comparison has failed once, we don't
            // bother rechecking in subsequent loop iterations.
            if (tupdescs_match) {
              tupdescs_match = rec.rectypeid === RECORDOID || rec.rectypeid === tuptab.tupdesc.tdtypeid || compatible_tupdescs(tuptab.tupdesc, expanded_record_get_tupdesc(rec.erh));
            }
            previous_id = rec.erh.er_tupdesc_id;
          }
        } else {
          exec_move_row(estate, var_, tuptab.vals[Number(i)], tuptab.tupdesc);
        }
        exec_eval_cleanup(estate);
        // Execute the statements
        rc = exec_stmts(estate, stmt.body);
        if (rc === PLPGSQL_RC_RETURN) {
          break loop_exit;
        } else if (rc === PLPGSQL_RC_EXIT) {
          if (estate.exitlabel === null) {
            rc = PLPGSQL_RC_OK;
            break loop_exit;
          } else if (stmt.label !== null && strcmp(stmt.label, estate.exitlabel) === 0) {
            estate.exitlabel = null;
            rc = PLPGSQL_RC_OK;
            break loop_exit;
          } else {
            break loop_exit;
          }
        } else if (rc === PLPGSQL_RC_CONTINUE) {
          if (estate.exitlabel === null) {
            rc = PLPGSQL_RC_OK;
          } else if (stmt.label !== null && strcmp(stmt.label, estate.exitlabel) === 0) {
            estate.exitlabel = null;
            rc = PLPGSQL_RC_OK;
          } else {
            break loop_exit;
          }
        } else {
        }
      }
      SPI_freetuptable(tuptab);
      // Fetch more tuples.  If prefetching is allowed, grab 50 at a time.
      SPI_cursor_fetch(portal, true, prefetch_ok ? 50 : 1);
      tuptab = SPI_tuptable;
      n = SPI_processed;
    }
  }
  // Release last group of tuples (if any)
  SPI_freetuptable(tuptab);
  UnpinPortal(portal);
  // Set the FOUND variable to indicate the result of executing the loop
  // (namely, whether we looped one or more times). This must be set last so
  // that it does not interfere with the value of the FOUND variable inside
  // the loop processing itself.
  exec_set_found(estate, found);
  return rc;
}

/**
 * exec_eval_simple_expr -    Evaluate a simple expression returning
 *               a Datum by directly calling ExecEvalExpr().
 *
 * If successful, store results into *result, *isNull, *rettype, *rettypmod
 * and return true.  If the expression cannot be handled by simple evaluation,
 * return false.
 *
 * Because we only store one execution tree for a simple expression, we
 * can't handle recursion cases.  So, if we see the tree is already busy
 * with an evaluation in the current xact, we just return false and let the
 * caller run the expression the hard way.  (Other alternatives such as
 * creating a new tree for a recursive call either introduce memory leaks,
 * or add enough bookkeeping to be doubtful wins anyway.)  Another case that
 * is covered by the expr_simple_in_use test is where a previous execution
 * of the tree was aborted by an error: the tree may contain bogus state
 * so we dare not re-use it.
 *
 * It is possible that we'd need to replan a simple expression; for example,
 * someone might redefine a SQL function that had been inlined into the simple
 * expression.  That cannot cause a simple expression to become non-simple (or
 * vice versa), but we do have to handle replacing the expression tree.
 *
 * Note: if pass-by-reference, the result is in the eval_mcontext.
 * It will be freed when exec_eval_cleanup is done.
 */
export function exec_eval_simple_expr(estate: PLpgSQL_execstate, expr: PLpgSQL_expr, result: Arr<Datum>, isNull: Arr<boolean>, rettype: Arr<Oid>, rettypmod: Arr<number>): boolean {
  const econtext: ExprContext = estate.eval_econtext;
  const curlxid: LocalTransactionId = MyProc.$m.getU32(MyProc.$o + 56 /* vxid.lxid */);
  let paramLI: ParamListInfoData = null;
  let save_setup_arg: any = null;
  let need_snapshot: boolean = false;
  let oldcontext: MemoryContextData = null;
  // Forget it if expression wasn't simple before.
  if (expr.expr_simple_expr === null) {
    return false;
  }
  // If expression is in use in current xact, don't touch it.
  if (expr.expr_simple_in_use && expr.expr_simple_lxid === curlxid) {
    return false;
  }
  // Ensure that there's a portal-level snapshot, in case this simple
  // expression is the first thing evaluated after a COMMIT or ROLLBACK.
  // We'd have to do this anyway before executing the expression, so we
  // might as well do it now to ensure that any possible replanning doesn't
  // need to take a new snapshot.
  EnsurePortalSnapshotExists();
  // Check to see if the cached plan has been invalidated.  If not, and this
  // is the first use in the current transaction, save a plan refcount in
  // the simple-expression resowner.
  if (CachedPlanIsSimplyValid(expr.expr_simple_plansource, expr.expr_simple_plan, expr.expr_simple_plan_lxid !== curlxid ? estate.simple_eval_resowner : null)) {
    // It's still good, so just remember that we have a refcount on the
    // plan in the current transaction.  (If we already had one, this
    // assignment is a no-op.)
    expr.expr_simple_plan_lxid = curlxid;
  } else {
    // Need to replan
    let cplan: CachedPlan = null;
    // If we have a valid refcount on some previous version of the plan,
    // release it, so we don't leak plans intra-transaction.
    if (expr.expr_simple_plan_lxid === curlxid) {
      ReleaseCachedPlan(expr.expr_simple_plan, estate.simple_eval_resowner);
    }
    // Reset to "not simple" to leave sane state (with no dangling
    // pointers) in case we fail while replanning.  We'll need to
    // re-determine simplicity and R/W optimizability anyway, since those
    // could change with the new plan.  expr_simple_plansource can be left
    // alone however, as that cannot move.
    expr.expr_simple_expr = null;
    expr.expr_rwopt = PLPGSQL_RWOPT_UNKNOWN;
    expr.expr_rw_param = null;
    expr.expr_simple_plan = null;
    expr.expr_simple_plan_lxid = InvalidLocalTransactionId;
    // Do the replanning work in the eval_mcontext
    oldcontext = MemoryContextSwitchTo(estate.eval_econtext.ecxt_per_tuple_memory);
    cplan = SPI_plan_get_cached_plan(expr.plan);
    MemoryContextSwitchTo(oldcontext);
    // We can't get a failure here, because the number of
    // CachedPlanSources in the SPI plan can't change from what
    // exec_simple_check_plan saw; it's a property of the raw parsetree
    // generated from the query text.
    // Recheck exec_is_simple_query, which could now report false in
    // edge-case scenarios such as a non-SRF having been replaced with a
    // SRF.  Also recheck CachedPlanAllowsSimpleValidityCheck, just to be
    // sure.  If either test fails, cope by declaring the plan to be
    // non-simple.  On success, we'll acquire a refcount on the new plan,
    // stored in simple_eval_resowner.
    if (exec_is_simple_query(expr) && CachedPlanAllowsSimpleValidityCheck(expr.expr_simple_plansource, cplan, estate.simple_eval_resowner)) {
      // Remember that we have the refcount
      expr.expr_simple_plan = cplan;
      expr.expr_simple_plan_lxid = curlxid;
    } else {
      // Release SPI_plan_get_cached_plan's refcount
      ReleaseCachedPlan(cplan, CurrentResourceOwner);
      return false;
    }
    // SPI_plan_get_cached_plan acquired a plan refcount stored in the
    // active resowner.  We don't need that anymore, so release it.
    ReleaseCachedPlan(cplan, CurrentResourceOwner);
    // Extract desired scalar expression from cached plan
    exec_save_simple_expr(expr, cplan);
  }
  // Pass back previously-determined result type.
  rettype[0] = expr.expr_simple_type;
  rettypmod[0] = expr.expr_simple_typmod;
  // Set up ParamListInfo to pass to executor.  For safety, save and restore
  // estate->paramLI->parserSetupArg around our use of the param list.
  paramLI = estate.paramLI;
  save_setup_arg = paramLI.parserSetupArg;
  // We can skip using setup_param_list() in favor of just doing this
  // unconditionally, because there's no need for the optimization of
  // possibly setting ecxt_param_list_info to NULL; we've already forced use
  // of a generic plan.
  paramLI.parserSetupArg = expr;
  econtext.ecxt_param_list_info = paramLI;
  // Prepare the expression for execution, if it's not been done already in
  // the current transaction.  (This will be forced to happen if we called
  // exec_save_simple_expr above.)
  if (expr.expr_simple_lxid !== curlxid) {
    oldcontext = MemoryContextSwitchTo(estate.simple_eval_estate.es_query_cxt);
    expr.expr_simple_state = ExecInitExprWithParams(expr.expr_simple_expr, econtext.ecxt_param_list_info);
    expr.expr_simple_in_use = false;
    expr.expr_simple_lxid = curlxid;
    MemoryContextSwitchTo(oldcontext);
  }
  // We have to do some of the things SPI_execute_plan would do, in
  // particular push a new snapshot so that stable functions within the
  // expression can see updates made so far by our own function.  However,
  // we can skip doing that (and just invoke the expression with the same
  // snapshot passed to our function) in some cases, which is useful because
  // it's quite expensive relative to the cost of a simple expression.  We
  // can skip it if the expression contains no stable or volatile functions;
  // immutable functions shouldn't need to see our updates.  Also, if this
  // is a read-only function, we haven't made any updates so again it's okay
  // to skip.
  oldcontext = MemoryContextSwitchTo(estate.eval_econtext.ecxt_per_tuple_memory);
  need_snapshot = expr.expr_simple_mutable && !estate.readonly_func;
  if (need_snapshot) {
    CommandCounterIncrement();
    PushActiveSnapshot(GetTransactionSnapshot());
  }
  // Mark expression as busy for the duration of the ExecEvalExpr call.
  expr.expr_simple_in_use = true;
  // Finally we can call the executor to evaluate the expression
  result[0] = ExecEvalExpr(expr.expr_simple_state, econtext, isNull);
  // Assorted cleanup
  expr.expr_simple_in_use = false;
  econtext.ecxt_param_list_info = null;
  paramLI.parserSetupArg = save_setup_arg;
  if (need_snapshot) {
    PopActiveSnapshot();
  }
  MemoryContextSwitchTo(oldcontext);
  // That's it.
  return true;
}

/**
 * Create a ParamListInfo to pass to SPI
 *
 * We use a single ParamListInfo struct for all SPI calls made to evaluate
 * PLpgSQL_exprs in this estate.  It contains no per-param data, just hook
 * functions, so it's effectively read-only for SPI.
 *
 * An exception from pure read-only-ness is that the parserSetupArg points
 * to the specific PLpgSQL_expr being evaluated.  This is not an issue for
 * statement-level callers, but lower-level callers must save and restore
 * estate->paramLI->parserSetupArg just in case there's an active evaluation
 * at an outer call level.  (A plausible alternative design would be to
 * create a ParamListInfo struct for each PLpgSQL_expr, but for the moment
 * that seems like a waste of memory.)
 */
export function setup_param_list(estate: PLpgSQL_execstate, expr: PLpgSQL_expr): ParamListInfoData {
  let paramLI: ParamListInfoData = null;
  // We must have created the SPIPlan already (hence, query text has been
  // parsed/analyzed at least once); else we cannot rely on expr->paramnos.
  // We only need a ParamListInfo if the expression has parameters.
  if (expr.paramnos !== null) {
    // Use the common ParamListInfo
    paramLI = estate.paramLI;
    // Set up link to active expr where the hook functions can find it.
    // Callers must save and restore parserSetupArg if there is any chance
    // that they are interrupting an active use of parameters.
    paramLI.parserSetupArg = expr;
  } else {
    // Expression requires no parameters.  Be sure we represent this case
    // as a NULL ParamListInfo, so that plancache.c knows there is no
    // point in a custom plan.
    paramLI = null;
  }
  return paramLI;
}

/**
 * plpgsql_param_fetch    paramFetch callback for dynamic parameter fetch
 *
 * We always use the caller's workspace to construct the returned struct.
 *
 * Note: this is no longer used during query execution.  It is used during
 * planning (with speculative == true) and when the ParamListInfo we supply
 * to the executor is copied into a cursor portal or transferred to a
 * parallel child process.
 */
export function plpgsql_param_fetch(params: ParamListInfoData, paramid: number, speculative: boolean, prm: ParamExternData): ParamExternData {
  let dno: number = 0;
  let estate: PLpgSQL_execstate = null;
  let expr: PLpgSQL_expr = null;
  let datum: PLpgSQL_datum = null;
  let ok: boolean = true;
  const prmtypmod = [0];
  // paramid's are 1-based, but dnos are 0-based
  dno = paramid - 1;
  // fetch back the hook data
  estate = params.paramFetchArg;
  expr = params.parserSetupArg;
  // now we can access the target datum
  datum = estate.datums[dno];
  // Since copyParamList() or SerializeParamList() will try to materialize
  // every single parameter slot, it's important to return a dummy param
  // when asked for a datum that's not supposed to be used by this SQL
  // expression.  Otherwise we risk failures in exec_eval_datum(), or
  // copying a lot more data than necessary.
  if (!bms_is_member(dno, expr.paramnos)) {
    ok = false;
  // If the access is speculative, we prefer to return no data rather than
  // to fail in exec_eval_datum().  Check the likely failure cases.
  } else if (speculative) {
    switch (datum.dtype) {
      case PLPGSQL_DTYPE_VAR:
      case PLPGSQL_DTYPE_PROMISE:
        // always safe
        break;
      case PLPGSQL_DTYPE_ROW:
        // should be safe in all interesting cases
        break;
      case PLPGSQL_DTYPE_REC:
        // always safe (might return NULL, that's fine)
        break;
      case PLPGSQL_DTYPE_RECFIELD:
        {
          const recfield: PLpgSQL_recfield = datum as any as PLpgSQL_recfield;
          let rec: PLpgSQL_rec = null;
          rec = estate.datums[recfield.recparentno] as any as PLpgSQL_rec;
          // If record variable is NULL, don't risk anything.
          if (rec.erh === null) {
            ok = false;
          // Look up the field's properties if we have not already,
          // or if the tuple descriptor ID changed since last time.
          } else if (recfield.rectupledescid !== rec.erh.er_tupdesc_id) {
            if (expanded_record_lookup_field(rec.erh, recfield.fieldname, recfield.finfo)) {
              recfield.rectupledescid = rec.erh.er_tupdesc_id;
            } else {
              ok = false;
            }
          }
          break;
        }
      default:
        ok = false;
        break;
    }
  }
  // Return "no such parameter" if not ok
  if (!ok) {
    prm.value = 0;
    prm.isnull = true;
    prm.pflags = 0;
    prm.ptype = InvalidOid;
    return prm;
  }
  // OK, evaluate the value and store into the return struct
  exec_eval_datum(estate, datum, prm.ptype$, prmtypmod, prm.value$, prm.isnull$);
  // We can always mark params as "const" for executor's purposes
  prm.pflags = PARAM_FLAG_CONST;
  // If it's a read/write expanded datum, convert reference to read-only.
  // (There's little point in trying to optimize read/write parameters,
  // given the cases in which this function is used.)
  if (datum.dtype === PLPGSQL_DTYPE_VAR) {
    prm.value = prm.isnull || (datum as any as PLpgSQL_var).datatype.typlen !== -1 ? prm.value : MakeExpandedObjectReadOnlyInternal(prm.value);
  } else if (datum.dtype === PLPGSQL_DTYPE_REC) {
    prm.value = prm.isnull || false ? prm.value : MakeExpandedObjectReadOnlyInternal(prm.value);
  }
  return prm;
}

/** plpgsql_param_compile    paramCompile callback for plpgsql parameters */
export function plpgsql_param_compile(params: ParamListInfoData, param: Param, state_: ExprState, resv: Arr<Datum>, resnull: Arr<boolean>): void {
  let estate: PLpgSQL_execstate = null;
  let expr: PLpgSQL_expr = null;
  let dno: number = 0;
  let datum: PLpgSQL_datum = null;
  // fetch back the hook data
  estate = params.paramFetchArg;
  expr = params.parserSetupArg;
  // paramid's are 1-based, but dnos are 0-based
  dno = param.paramid - 1;
  // now we can access the target datum
  datum = estate.datums[dno];
  const scratch = new ExprEvalStep();
  scratch.opcode = EEOP_PARAM_CALLBACK;
  scratch.resvalue = resv;
  scratch.resnull = resnull;
  // Select appropriate eval function.
  //
  // First, if this Param references the same varlena-type DTYPE_VAR datum
  // that is the target of the assignment containing this simple expression,
  // then it's possible we will be able to optimize handling of R/W expanded
  // datums.  We don't want to do the work needed to determine that unless
  // we actually see a R/W expanded datum at runtime, so install a checking
  // function that will figure that out when needed.
  //
  // Otherwise, it seems worth special-casing DTYPE_VAR and DTYPE_RECFIELD
  // for performance.  Also, we can determine in advance whether
  // MakeExpandedObjectReadOnly() will be required.  Currently, only
  // VAR/PROMISE and REC datums could contain read/write expanded objects.
  if (datum.dtype === PLPGSQL_DTYPE_VAR) {
    const isvarlena: boolean = (datum as any as PLpgSQL_var).datatype.typlen === -1;
    if (isvarlena && dno === expr.target_param && expr.expr_simple_expr !== null) {
      scratch.d.cparam.paramfunc = plpgsql_param_eval_var_check;
    } else if (isvarlena) {
      scratch.d.cparam.paramfunc = plpgsql_param_eval_var_ro;
    } else {
      scratch.d.cparam.paramfunc = plpgsql_param_eval_var;
    }
  } else if (datum.dtype === PLPGSQL_DTYPE_RECFIELD) {
    scratch.d.cparam.paramfunc = plpgsql_param_eval_recfield;
  } else if (datum.dtype === PLPGSQL_DTYPE_PROMISE) {
    if ((datum as any as PLpgSQL_var).datatype.typlen === -1) {
      scratch.d.cparam.paramfunc = plpgsql_param_eval_generic_ro;
    } else {
      scratch.d.cparam.paramfunc = plpgsql_param_eval_generic;
    }
  } else if (datum.dtype === PLPGSQL_DTYPE_REC) {
    scratch.d.cparam.paramfunc = plpgsql_param_eval_generic_ro;
  } else {
    scratch.d.cparam.paramfunc = plpgsql_param_eval_generic;
  }
  // Note: it's tempting to use paramarg to store the estate pointer and
  // thereby save an indirection or two in the eval functions.  But that
  // doesn't work because the compiled expression might be used with
  // different estates for the same PL/pgSQL function.  Instead, store
  // pointers to the PLpgSQL_expr as well as this specific Param, to support
  // plpgsql_param_eval_var_check().
  scratch.d.cparam.paramarg = expr;
  scratch.d.cparam.paramarg2 = param;
  scratch.d.cparam.paramid = param.paramid;
  scratch.d.cparam.paramtype = param.paramtype;
  ExprEvalPushStep(state_, scratch);
}

/**
 * plpgsql_param_eval_var_check    evaluation of EEOP_PARAM_CALLBACK step
 *
 * This is specialized to the case of DTYPE_VAR variables for which
 * we may need to determine the applicability of a read/write optimization,
 * but we've not done that yet.  The work to determine applicability will
 * be done at most once (per construction of the PL/pgSQL function's cache
 * entry) when we first see that the target variable's old value is a R/W
 * expanded object.  If we never do see that, nothing is lost: the amount
 * of work done by this function in that case is just about the same as
 * what would be done by plpgsql_param_eval_var_ro, which is what we'd
 * have used otherwise.
 */
export function plpgsql_param_eval_var_check(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  let params: ParamListInfoData = null;
  let estate: PLpgSQL_execstate = null;
  const dno: number = op.d.cparam.paramid - 1;
  let var_: PLpgSQL_var = null;
  // fetch back the hook data
  params = econtext.ecxt_param_list_info;
  estate = params.paramFetchArg;
  // now we can access the target datum
  var_ = estate.datums[dno] as any as PLpgSQL_var;
  // If the variable's current value is a R/W expanded object, it's time to
  // decide whether/how to optimize the assignment.
  if (!var_.isnull && VARATT_IS_EXTERNAL_EXPANDED_RW(DatumGetPointer(var_.value))) {
    const expr: PLpgSQL_expr = op.d.cparam.paramarg;
    const param: Param = op.d.cparam.paramarg2;
    // We might have already figured this out while evaluating some other
    // Param referencing the same variable, so check expr_rwopt first.
    if (expr.expr_rwopt === PLPGSQL_RWOPT_UNKNOWN) {
      exec_check_rw_parameter(expr, op.d.cparam.paramid);
    }
    // Update the callback pointer to match what we decided to do, so that
    // this function will not be called again.  Then pass off this
    // execution to the newly-selected function.
    switch (expr.expr_rwopt) {
      case PLPGSQL_RWOPT_UNKNOWN:
        break;
      case PLPGSQL_RWOPT_NOPE:
        // Force the value to read-only in all future executions
        op.d.cparam.paramfunc = plpgsql_param_eval_var_ro;
        plpgsql_param_eval_var_ro(state_, op, econtext);
        break;
      case PLPGSQL_RWOPT_TRANSFER:
        // There can be only one matching Param in this case
        // When the value is read/write, transfer to exec context
        op.d.cparam.paramfunc = plpgsql_param_eval_var_transfer;
        plpgsql_param_eval_var_transfer(state_, op, econtext);
        break;
      case PLPGSQL_RWOPT_INPLACE:
        if (param === expr.expr_rw_param) {
          // When the value is read/write, deliver it as-is
          op.d.cparam.paramfunc = plpgsql_param_eval_var;
          plpgsql_param_eval_var(state_, op, econtext);
        } else {
          // Not the optimizable reference, so force to read-only
          op.d.cparam.paramfunc = plpgsql_param_eval_var_ro;
          plpgsql_param_eval_var_ro(state_, op, econtext);
        }
        break;
    }
    return;
  }
  // Otherwise, continue to postpone that decision, and execute an inlined
  // version of exec_eval_datum().  Although this value could potentially
  // need MakeExpandedObjectReadOnly, we know it doesn't right now.
  op.resvalue[0] = var_.value;
  op.resnull[0] = var_.isnull;
  // safety check -- an assertion should be sufficient
}

/**
 * plpgsql_param_eval_var_transfer    evaluation of EEOP_PARAM_CALLBACK step
 *
 * This is specialized to the case of DTYPE_VAR variables for which
 * we have determined that a read/write expanded value can be handed off
 * into execution of the expression (and then possibly returned to our
 * function's ownership afterwards).  We have to test though, because the
 * variable might not contain a read/write expanded value during this
 * execution.
 */
export function plpgsql_param_eval_var_transfer(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  let params: ParamListInfoData = null;
  let estate: PLpgSQL_execstate = null;
  const dno: number = op.d.cparam.paramid - 1;
  let var_: PLpgSQL_var = null;
  // fetch back the hook data
  params = econtext.ecxt_param_list_info;
  estate = params.paramFetchArg;
  // now we can access the target datum
  var_ = estate.datums[dno] as any as PLpgSQL_var;
  // If the variable's current value is a R/W expanded object, transfer its
  // ownership into the expression execution context, then drop our own
  // reference to the value by setting the variable to NULL.  That'll be
  // overwritten (perhaps with this same object) when control comes back
  // from the expression.
  if (!var_.isnull && VARATT_IS_EXTERNAL_EXPANDED_RW(DatumGetPointer(var_.value))) {
    op.resvalue[0] = TransferExpandedObject(var_.value, estate.eval_econtext.ecxt_per_tuple_memory);
    op.resnull[0] = false;
    var_.value = 0;
    var_.isnull = true;
    var_.freeval = false;
  } else {
    // Otherwise we can pass the variable's value directly; we now know
    // that MakeExpandedObjectReadOnly isn't needed.
    op.resvalue[0] = var_.value;
    op.resnull[0] = var_.isnull;
  }
  // safety check -- an assertion should be sufficient
}

/**
 * plpgsql_param_eval_var    evaluation of EEOP_PARAM_CALLBACK step
 *
 * This is specialized to the case of DTYPE_VAR variables for which
 * we do not need to invoke MakeExpandedObjectReadOnly.
 */
export function plpgsql_param_eval_var(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  let params: ParamListInfoData = null;
  let estate: PLpgSQL_execstate = null;
  const dno: number = op.d.cparam.paramid - 1;
  let var_: PLpgSQL_var = null;
  // fetch back the hook data
  params = econtext.ecxt_param_list_info;
  estate = params.paramFetchArg;
  // now we can access the target datum
  var_ = estate.datums[dno] as any as PLpgSQL_var;
  // inlined version of exec_eval_datum()
  op.resvalue[0] = var_.value;
  op.resnull[0] = var_.isnull;
  // safety check -- an assertion should be sufficient
}

/**
 * plpgsql_param_eval_var_ro    evaluation of EEOP_PARAM_CALLBACK step
 *
 * This is specialized to the case of DTYPE_VAR variables for which
 * we need to invoke MakeExpandedObjectReadOnly.
 */
export function plpgsql_param_eval_var_ro(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  let params: ParamListInfoData = null;
  let estate: PLpgSQL_execstate = null;
  const dno: number = op.d.cparam.paramid - 1;
  let var_: PLpgSQL_var = null;
  // fetch back the hook data
  params = econtext.ecxt_param_list_info;
  estate = params.paramFetchArg;
  // now we can access the target datum
  var_ = estate.datums[dno] as any as PLpgSQL_var;
  // Inlined version of exec_eval_datum() ... and while we're at it, force
  // expanded datums to read-only.
  op.resvalue[0] = var_.isnull || false ? var_.value : MakeExpandedObjectReadOnlyInternal(var_.value);
  op.resnull[0] = var_.isnull;
  // safety check -- an assertion should be sufficient
}

/**
 * plpgsql_param_eval_recfield    evaluation of EEOP_PARAM_CALLBACK step
 *
 * This is specialized to the case of DTYPE_RECFIELD variables, for which
 * we never need to invoke MakeExpandedObjectReadOnly.
 */
export function plpgsql_param_eval_recfield(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  let params: ParamListInfoData = null;
  let estate: PLpgSQL_execstate = null;
  const dno: number = op.d.cparam.paramid - 1;
  let recfield: PLpgSQL_recfield = null;
  let rec: PLpgSQL_rec = null;
  let erh: ExpandedRecordHeader = null;
  // fetch back the hook data
  params = econtext.ecxt_param_list_info;
  estate = params.paramFetchArg;
  // now we can access the target datum
  recfield = estate.datums[dno] as any as PLpgSQL_recfield;
  // inline the relevant part of exec_eval_datum
  rec = estate.datums[recfield.recparentno] as any as PLpgSQL_rec;
  erh = rec.erh;
  // If record variable is NULL, instantiate it if it has a named composite
  // type, else complain.  (This won't change the logical state of the
  // record: it's still NULL.)
  if (erh === null) {
    instantiate_empty_record_variable(estate, rec);
    erh = rec.erh;
  }
  // Look up the field's properties if we have not already, or if the tuple
  // descriptor ID changed since last time.
  if (recfield.rectupledescid !== erh.er_tupdesc_id) {
    if (!expanded_record_lookup_field(erh, recfield.fieldname, recfield.finfo)) {
      throw ereport(21, $c, 6942, 'plpgsql_param_eval_recfield')(errcode(50360452), errmsg("record \"%s\" has no field \"%s\"", rec.refname, recfield.fieldname));
    }
    recfield.rectupledescid = erh.er_tupdesc_id;
  }
  // OK to fetch the field value.
  op.resvalue[0] = expanded_record_get_field(erh, recfield.finfo.fnumber, op.resnull);
  // safety check -- needed for, eg, record fields
  if (recfield.finfo.ftypeid !== op.d.cparam.paramtype) {
    throw ereport(21, $c, 6956, 'plpgsql_param_eval_recfield')(errcode(67141764), errmsg("type of parameter %d (%s) does not match that when preparing the plan (%s)", op.d.cparam.paramid, format_type_be(recfield.finfo.ftypeid), format_type_be(op.d.cparam.paramtype)));
  }
}

/**
 * plpgsql_param_eval_generic    evaluation of EEOP_PARAM_CALLBACK step
 *
 * This handles all variable types, but assumes we do not need to invoke
 * MakeExpandedObjectReadOnly.
 */
export function plpgsql_param_eval_generic(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  let params: ParamListInfoData = null;
  let estate: PLpgSQL_execstate = null;
  const dno: number = op.d.cparam.paramid - 1;
  let datum: PLpgSQL_datum = null;
  const datumtype = [0];
  const datumtypmod = [0];
  // fetch back the hook data
  params = econtext.ecxt_param_list_info;
  estate = params.paramFetchArg;
  // now we can access the target datum
  datum = estate.datums[dno];
  // fetch datum's value
  exec_eval_datum(estate, datum, datumtype, datumtypmod, op.resvalue, op.resnull);
  // safety check -- needed for, eg, record fields
  if (datumtype[0] !== op.d.cparam.paramtype) {
    throw ereport(21, $c, 6996, 'plpgsql_param_eval_generic')(errcode(67141764), errmsg("type of parameter %d (%s) does not match that when preparing the plan (%s)", op.d.cparam.paramid, format_type_be(datumtype[0]), format_type_be(op.d.cparam.paramtype)));
  }
}

/**
 * plpgsql_param_eval_generic_ro  evaluation of EEOP_PARAM_CALLBACK step
 *
 * This handles all variable types, but assumes we need to invoke
 * MakeExpandedObjectReadOnly (hence, variable must be of a varlena type).
 */
export function plpgsql_param_eval_generic_ro(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  let params: ParamListInfoData = null;
  let estate: PLpgSQL_execstate = null;
  const dno: number = op.d.cparam.paramid - 1;
  let datum: PLpgSQL_datum = null;
  const datumtype = [0];
  const datumtypmod = [0];
  // fetch back the hook data
  params = econtext.ecxt_param_list_info;
  estate = params.paramFetchArg;
  // now we can access the target datum
  datum = estate.datums[dno];
  // fetch datum's value
  exec_eval_datum(estate, datum, datumtype, datumtypmod, op.resvalue, op.resnull);
  // safety check -- needed for, eg, record fields
  if (datumtype[0] !== op.d.cparam.paramtype) {
    throw ereport(21, $c, 7036, 'plpgsql_param_eval_generic_ro')(errcode(67141764), errmsg("type of parameter %d (%s) does not match that when preparing the plan (%s)", op.d.cparam.paramid, format_type_be(datumtype[0]), format_type_be(op.d.cparam.paramtype)));
  }
  // force the value to read-only
  op.resvalue[0] = op.resnull[0] || false ? op.resvalue[0] : MakeExpandedObjectReadOnlyInternal(op.resvalue[0]);
}

/**
 * exec_move_row      Move one tuple's values into a record or row
 *
 * tup and tupdesc may both be NULL if we're just assigning an indeterminate
 * composite NULL to the target.  Alternatively, can have tup be NULL and
 * tupdesc not NULL, in which case we assign a row of NULLs to the target.
 *
 * Since this uses the mcontext for workspace, caller should eventually call
 * exec_eval_cleanup to prevent long-term memory leaks.
 */
export function exec_move_row(estate: PLpgSQL_execstate, target: PLpgSQL_variable, tup: HeapTupleData, tupdesc: TupleDescData): void {
  let newerh: ExpandedRecordHeader = null;
  // If target is RECORD, we may be able to avoid field-by-field processing.
  if (target.dtype === PLPGSQL_DTYPE_REC) {
    const rec: PLpgSQL_rec = target as any as PLpgSQL_rec;
    // If we have no source tupdesc, just set the record variable to NULL.
    // (If we have a source tupdesc but not a tuple, we'll set the
    // variable to a row of nulls, instead.  This is odd perhaps, but
    // backwards compatible.)
    if (tupdesc === null) {
      if (rec.datatype !== null && rec.datatype.typtype === TYPTYPE_DOMAIN) {
        // If it's a composite domain, NULL might not be a legal
        // value, so we instead need to make an empty expanded record
        // and ensure that domain type checking gets done.  If there
        // is already an expanded record, piggyback on its lookups.
        newerh = make_expanded_record_for_rec(estate, rec, null, rec.erh);
        expanded_record_set_tuple(newerh, null, false, false);
        assign_record_var(estate, rec, newerh);
      } else {
        // Just clear it to NULL
        if (rec.erh) {
          DeleteExpandedObject(ExpandedRecordGetDatum(rec.erh));
        }
        rec.erh = null;
      }
      return;
    }
    // Build a new expanded record with appropriate tupdesc.
    newerh = make_expanded_record_for_rec(estate, rec, tupdesc, null);
    // If the rowtypes match, or if we have no tuple anyway, we can
    // complete the assignment without field-by-field processing.
    //
    // The tests here are ordered more or less in order of cheapness.  We
    // can easily detect it will work if the target is declared RECORD or
    // has the same typeid as the source.  But when assigning from a query
    // result, it's common to have a source tupdesc that's labeled RECORD
    // but is actually physically compatible with a named-composite-type
    // target, so it's worth spending extra cycles to check for that.
    if (rec.rectypeid === RECORDOID || rec.rectypeid === tupdesc.tdtypeid || tup === null || compatible_tupdescs(tupdesc, expanded_record_get_tupdesc(newerh))) {
      if (tup === null) {
        // No data, so force the record into all-nulls state
        deconstruct_expanded_record(newerh);
      } else {
        // No coercion is needed, so just assign the row value
        expanded_record_set_tuple(newerh, tup, true, !estate.atomic);
      }
      // Complete the assignment
      assign_record_var(estate, rec, newerh);
      return;
    }
  }
  // Otherwise, deconstruct the tuple and do field-by-field assignment,
  // using exec_move_row_from_fields.
  if (tupdesc !== null && tup !== null) {
    const td_natts: number = tupdesc.natts;
    let values: Arr<Datum> = null;
    let nulls: Arr<boolean> = null;
    // Need workspace arrays.  If td_natts is small enough, use local
    // arrays to save doing a palloc.  Even if it's not small, we can
    // allocate both the Datum and isnull arrays in one palloc chunk.
    if (td_natts <= 64) {
      const values_local = newArray<Datum>(td_natts, 0);
      values = values_local;
      const nulls_local = newArray(td_natts, false);
      nulls = nulls_local;
    } else {
      let chunk: Ptr = null;
      chunk = MemoryContextAlloc(estate.eval_econtext.ecxt_per_tuple_memory, td_natts * 9);
      values = arrAt(chunk, "datum");
      nulls = arrAt(chunk.$add(td_natts * 8), "bool");
    }
    heap_deform_tuple(tup, tupdesc, values, nulls);
    exec_move_row_from_fields(estate, target, newerh, values, nulls, tupdesc);
  } else {
    // Assign all-nulls.
    exec_move_row_from_fields(estate, target, newerh, null, null, null);
  }
}

/** Verify that a PLpgSQL_rec's rectypeid is up-to-date. */
export function revalidate_rectypeid(rec: PLpgSQL_rec): void {
  const typ: PLpgSQL_type = rec.datatype;
  let typentry: TypeCacheEntry = null;
  if (rec.rectypeid === RECORDOID) {
    return; // it's RECORD, so nothing to do
  }
  if (typ.tcache !== null && typ.tcache.tupDesc_identifier === typ.tupdesc_id) {
    // Although *typ is known up-to-date, it's possible that rectypeid
    // isn't, because *rec is cloned during each function startup from a
    // copy that we don't have a good way to update.  Hence, forcibly fix
    // rectypeid before returning.
    rec.rectypeid = typ.typoid;
    return;
  }
  // typcache entry has suffered invalidation, so re-look-up the type name
  // if possible, and then recheck the type OID.  If we don't have a
  // TypeName, then we just have to soldier on with the OID we've got.
  if (typ.origtypname !== null) {
    // this bit should match parse_datatype() in pl_gram.y
    typenameTypeIdAndMod(null, typ.origtypname, typ.typoid$, typ.atttypmod$);
  }
  // this bit should match build_datatype() in pl_comp.c
  typentry = lookup_type_cache(typ.typoid, TYPECACHE_TUPDESC | TYPECACHE_DOMAIN_BASE_INFO);
  if (typentry.typtype === TYPTYPE_DOMAIN) {
    typentry = lookup_type_cache(typentry.domainBaseType, TYPECACHE_TUPDESC);
  }
  if (typentry.tupDesc === null) {
    // If we get here, user tried to replace a composite type with a
    // non-composite one.  We're not gonna support that.
    throw ereport(21, $c, 7243, 'revalidate_rectypeid')(errcode(151027844), errmsg("type %s is not composite", format_type_be(typ.typoid)));
  }
  // Update tcache and tupdesc_id.  Since we don't support changing to a
  // non-composite type, none of the rest of *typ needs to change.
  typ.tcache = typentry;
  typ.tupdesc_id = typentry.tupDesc_identifier;
  // Update *rec, too.  (We'll deal with subsidiary RECFIELDs as needed.)
  rec.rectypeid = typ.typoid;
}

/**
 * Build an expanded record object suitable for assignment to "rec".
 *
 * Caller must supply either a source tuple descriptor or a source expanded
 * record (not both).  If the record variable has declared type RECORD,
 * it'll adopt the source's rowtype.  Even if it doesn't, we may be able to
 * piggyback on a source expanded record to save a typcache lookup.
 *
 * Caller must fill the object with data, then do assign_record_var().
 *
 * The new record is initially put into the mcontext, so it will be cleaned up
 * if we fail before reaching assign_record_var().
 */
export function make_expanded_record_for_rec(estate: PLpgSQL_execstate, rec: PLpgSQL_rec, srctupdesc: TupleDescData, srcerh: ExpandedRecordHeader): ExpandedRecordHeader {
  let newerh: ExpandedRecordHeader = null;
  const mcontext: MemoryContextData = estate.eval_econtext.ecxt_per_tuple_memory;
  if (rec.rectypeid !== RECORDOID) {
    // Make sure rec->rectypeid is up-to-date before using it.
    revalidate_rectypeid(rec);
    // New record must be of desired type, but maybe srcerh has already
    // done all the same lookups.
    if (srcerh !== null && rec.rectypeid === srcerh.er_decltypeid) {
      newerh = make_expanded_record_from_exprecord(srcerh, mcontext);
    } else {
      newerh = make_expanded_record_from_typeid(rec.rectypeid, -1, mcontext);
    }
  } else {
    // We'll adopt the input tupdesc.  We can still use
    // make_expanded_record_from_exprecord, if srcerh isn't a composite
    // domain.  (If it is, we effectively adopt its base type.)
    if (srcerh !== null && !((srcerh.flags & 0x40) !== 0)) {
      newerh = make_expanded_record_from_exprecord(srcerh, mcontext);
    } else {
      if (srctupdesc === null) {
        srctupdesc = expanded_record_get_tupdesc(srcerh);
      }
      newerh = make_expanded_record_from_tupdesc(srctupdesc, mcontext);
    }
  }
  return newerh;
}

/**
 * exec_move_row_from_fields  Move arrays of field values into a record or row
 *
 * When assigning to a record, the caller must have already created a suitable
 * new expanded record object, newerh.  Pass NULL when assigning to a row.
 *
 * tupdesc describes the input row, which might have different column
 * types and/or different dropped-column positions than the target.
 * values/nulls/tupdesc can all be NULL if we just want to assign nulls to
 * all fields of the record or row.
 *
 * Since this uses the mcontext for workspace, caller should eventually call
 * exec_eval_cleanup to prevent long-term memory leaks.
 */
export function exec_move_row_from_fields(estate: PLpgSQL_execstate, target: PLpgSQL_variable, newerh: ExpandedRecordHeader, values: Arr<Datum>, nulls: Arr<boolean>, tupdesc: TupleDescData): void {
  const td_natts: number = tupdesc ? tupdesc.natts : 0;
  let fnum: number = 0;
  let anum: number = 0;
  let strict_multiassignment_level: number = 0;
  // The extra check strict strict_multi_assignment can be active, only when
  // input tupdesc is specified.
  if (tupdesc !== null) {
    if (plpgsql_extra_errors & PLPGSQL_XCHECK_STRICTMULTIASSIGNMENT) {
      strict_multiassignment_level = ERROR;
    } else if (plpgsql_extra_warnings & PLPGSQL_XCHECK_STRICTMULTIASSIGNMENT) {
      strict_multiassignment_level = WARNING;
    }
  }
  // Handle RECORD-target case
  if (target.dtype === PLPGSQL_DTYPE_REC) {
    const rec: PLpgSQL_rec = target as any as PLpgSQL_rec;
    let var_tupdesc: TupleDescData = null; // caller must have built new object
    var_tupdesc = expanded_record_get_tupdesc(newerh);
    // Coerce field values if needed.  This might involve dealing with
    // different sets of dropped columns and/or coercing individual column
    // types.  That's sort of a pain, but historically plpgsql has allowed
    // it, so we preserve the behavior.  However, it's worth a quick check
    // to see if the tupdescs are identical.  (Since expandedrecord.c
    // prefers to use refcounted tupdescs from the typcache, expanded
    // records with the same rowtype will have pointer-equal tupdescs.)
    if (var_tupdesc !== tupdesc) {
      const vtd_natts: number = var_tupdesc.natts;
      let newvalues: Arr<Datum> = null;
      let newnulls: Arr<boolean> = null;
      // Need workspace arrays.  If vtd_natts is small enough, use local
      // arrays to save doing a palloc.  Even if it's not small, we can
      // allocate both the Datum and isnull arrays in one palloc chunk.
      if (vtd_natts <= 64) {
        const newvalues_local = newArray<Datum>(vtd_natts, 0);
        newvalues = newvalues_local;
        const newnulls_local = newArray(vtd_natts, false);
        newnulls = newnulls_local;
      } else {
        let chunk: Ptr = null;
        chunk = MemoryContextAlloc(estate.eval_econtext.ecxt_per_tuple_memory, vtd_natts * 9);
        newvalues = arrAt(chunk, "datum");
        newnulls = arrAt(chunk.$add(vtd_natts * 8), "bool");
      }
      // Walk over destination columns
      anum = 0;
      for (fnum = 0; fnum < vtd_natts; fnum++) {
        const attr: FormData_pg_attribute = TupleDescAttr(var_tupdesc, fnum);
        let value: Datum = 0;
        const isnull = [false];
        let valtype: Oid = 0;
        let valtypmod: number = 0;
        if (attr.attisdropped) {
          // expanded_record_set_fields should ignore this column
          continue;
          // skip dropped column in record
        }
        while (anum < td_natts && TupleDescAttr(tupdesc, anum).attisdropped) {
          anum++; // skip dropped column in tuple
        }
        if (anum < td_natts) {
          value = values[anum];
          isnull[0] = nulls[anum];
          valtype = TupleDescAttr(tupdesc, anum).atttypid;
          valtypmod = TupleDescAttr(tupdesc, anum).atttypmod;
          anum++;
        } else {
          // no source for destination column
          value = 0;
          isnull[0] = true;
          valtype = UNKNOWNOID;
          valtypmod = -1;
          // When source value is missing
          if (strict_multiassignment_level) {
            ereport(strict_multiassignment_level, $c, 7447, 'exec_move_row_from_fields')?.(errcode(67141764), errmsg("number of source and target fields in assignment does not match"), errdetail("%s check of %s is active.", "strict_multi_assignment", strict_multiassignment_level === 21 ? $("extra_errors") : $("extra_warnings")), errhint("Make sure the query returns the exact list of columns."));
          }
          // translator: %s represents a name of an extra check
        }
        // Cast the new value to the right type, if needed.
        newvalues[fnum] = exec_cast_value(estate, value, isnull, valtype, valtypmod, attr.atttypid, attr.atttypmod);
        newnulls[fnum] = isnull[0];
      }
      // When strict_multiassignment extra check is active, then ensure
      // there are no unassigned source attributes.
      if (strict_multiassignment_level !== 0 && anum < td_natts) {
        // skip dropped columns in the source descriptor
        while (anum < td_natts && TupleDescAttr(tupdesc, anum).attisdropped) {
          anum++;
        }
        if (anum < td_natts) {
          ereport(strict_multiassignment_level, $c, 7481, 'exec_move_row_from_fields')?.(errcode(67141764), errmsg("number of source and target fields in assignment does not match"), errdetail("%s check of %s is active.", "strict_multi_assignment", strict_multiassignment_level === 21 ? $("extra_errors") : $("extra_warnings")), errhint("Make sure the query returns the exact list of columns."));
        }
        // translator: %s represents a name of an extra check
      }
      values = newvalues;
      nulls = newnulls;
    }
    // Insert the coerced field values into the new expanded record
    expanded_record_set_fields(newerh, values, nulls, !estate.atomic);
    // Complete the assignment
    assign_record_var(estate, rec, newerh);
    return;
  }
  // newerh should not have been passed in non-RECORD cases
  // For a row, we assign the individual field values to the variables the
  // row points to.
  //
  // NOTE: both this code and the record code above silently ignore extra
  // columns in the source and assume NULL for missing columns.  This is
  // pretty dubious but it's the historical behavior.
  //
  // If we have no input data at all, we'll assign NULL to all columns of
  // the row variable.
  if (target.dtype === PLPGSQL_DTYPE_ROW) {
    const row: PLpgSQL_row = target as any as PLpgSQL_row;
    anum = 0;
    for (fnum = 0; fnum < row.nfields; fnum++) {
      let var_: PLpgSQL_var = null;
      let value: Datum = 0;
      let isnull: boolean = false;
      let valtype: Oid = 0;
      let valtypmod: number = 0;
      var_ = estate.datums[row.varnos[fnum]] as any as PLpgSQL_var;
      while (anum < td_natts && TupleDescAttr(tupdesc, anum).attisdropped) {
        anum++; // skip dropped column in tuple
      }
      if (anum < td_natts) {
        value = values[anum];
        isnull = nulls[anum];
        valtype = TupleDescAttr(tupdesc, anum).atttypid;
        valtypmod = TupleDescAttr(tupdesc, anum).atttypmod;
        anum++;
      } else {
        // no source for destination column
        value = 0;
        isnull = true;
        valtype = UNKNOWNOID;
        valtypmod = -1;
        if (strict_multiassignment_level) {
          ereport(strict_multiassignment_level, $c, 7555, 'exec_move_row_from_fields')?.(errcode(67141764), errmsg("number of source and target fields in assignment does not match"), errdetail("%s check of %s is active.", "strict_multi_assignment", strict_multiassignment_level === 21 ? $("extra_errors") : $("extra_warnings")), errhint("Make sure the query returns the exact list of columns."));
        }
        // translator: %s represents a name of an extra check
      }
      exec_assign_value(estate, var_ as any as PLpgSQL_datum, value, isnull, valtype, valtypmod);
    }
    // When strict_multiassignment extra check is active, ensure there are
    // no unassigned source attributes.
    if (strict_multiassignment_level !== 0 && anum < td_natts) {
      while (anum < td_natts && TupleDescAttr(tupdesc, anum).attisdropped) {
        anum++; // skip dropped column in tuple
      }
      if (anum < td_natts) {
        ereport(strict_multiassignment_level, $c, 7581, 'exec_move_row_from_fields')?.(errcode(67141764), errmsg("number of source and target fields in assignment does not match"), errdetail("%s check of %s is active.", "strict_multi_assignment", strict_multiassignment_level === 21 ? $("extra_errors") : $("extra_warnings")), errhint("Make sure the query returns the exact list of columns."));
      }
      // translator: %s represents a name of an extra check
    }
    return;
  }
  throw elog(21, $c, 7595, 'exec_move_row_from_fields')("unsupported target type: %d", target.dtype);
}

/**
 * compatible_tupdescs: detect whether two tupdescs are physically compatible
 *
 * TRUE indicates that a tuple satisfying src_tupdesc can be used directly as
 * a value for a composite variable using dst_tupdesc.
 */
export function compatible_tupdescs(src_tupdesc: TupleDescData, dst_tupdesc: TupleDescData): boolean {
  let i: number = 0;
  // Possibly we could allow src_tupdesc to have extra columns?
  if (dst_tupdesc.natts !== src_tupdesc.natts) {
    return false;
  }
  for (i = 0; i < dst_tupdesc.natts; i++) {
    const dattr: FormData_pg_attribute = TupleDescAttr(dst_tupdesc, i);
    const sattr: FormData_pg_attribute = TupleDescAttr(src_tupdesc, i);
    if (dattr.attisdropped !== sattr.attisdropped) {
      return false;
    }
    if (!dattr.attisdropped) {
      // Normal columns must match by type and typmod
      if (dattr.atttypid !== sattr.atttypid || dattr.atttypmod >= 0 && dattr.atttypmod !== sattr.atttypmod) {
        return false;
      }
    } else {
      // Dropped columns are OK as long as length/alignment match
      if (dattr.attlen !== sattr.attlen || dattr.attalign !== sattr.attalign) {
        return false;
      }
    }
  }
  return true;
}

/**
 * make_tuple_from_row    Make a tuple from the values of a row object
 *
 * A NULL return indicates rowtype mismatch; caller must raise suitable error
 *
 * The result tuple is freshly palloc'd in caller's context.  Some junk
 * may be left behind in eval_mcontext, too.
 */
export function make_tuple_from_row(estate: PLpgSQL_execstate, row: PLpgSQL_row, tupdesc: TupleDescData): HeapTupleData {
  const natts: number = tupdesc.natts;
  let tuple: HeapTupleData = null;
  let dvalues: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  let i: number = 0;
  if (natts !== row.nfields) {
    return null;
  }
  dvalues = newArray<Datum>(natts, 0);
  nulls = newArray(natts, false);
  for (i = 0; i < natts; i++) {
    const fieldtypeid = [0];
    const fieldtypmod = [0];
    if (TupleDescAttr(tupdesc, i).attisdropped) {
      nulls[i] = true; // leave the column as null
      continue;
    }
    exec_eval_datum(estate, estate.datums[row.varnos[i]], fieldtypeid, fieldtypmod, subArr(dvalues, i), subArr(nulls, i));
    if (fieldtypeid[0] !== TupleDescAttr(tupdesc, i).atttypid) {
      return null;
    }
    // XXX should we insist on typmod match, too?
  }
  tuple = heap_form_tuple(tupdesc, dvalues, nulls);
  return tuple;
}

/**
 * deconstruct_composite_datum    extract tuple+tupdesc from composite Datum
 *
 * The caller must supply a HeapTupleData variable, in which we set up a
 * tuple header pointing to the composite datum's body.  To make the tuple
 * value outlive that variable, caller would need to apply heap_copytuple...
 * but current callers only need a short-lived tuple value anyway.
 *
 * Returns a pointer to the TupleDesc of the datum's rowtype.
 * Caller is responsible for calling ReleaseTupleDesc when done with it.
 *
 * Note: it's caller's responsibility to be sure value is of composite type.
 * Also, best to call this in a short-lived context, as it might leak memory.
 */
export function deconstruct_composite_datum(value: Datum, tmptup: HeapTupleData): TupleDescData {
  let td: HeapTupleHeaderData = null;
  let tupdesc: TupleDescData = null;
  let tupType: Oid = 0;
  let tupTypmod: number = 0;
  // Get tuple body (note this could involve detoasting)
  td = DatumGetHeapTupleHeader(value);
  // Build a temporary HeapTuple control structure
  tmptup.t_len = HeapTupleHeaderGetDatumLength(td);
  ItemPointerSetInvalid(tmptup.t_self);
  tmptup.t_tableOid = InvalidOid;
  tmptup.t_data = td;
  // Extract rowtype info and find a tupdesc
  tupType = HeapTupleHeaderGetTypeId(td);
  tupTypmod = HeapTupleHeaderGetTypMod(td);
  tupdesc = lookup_rowtype_tupdesc(tupType, tupTypmod);
  // The tuple might have a different version than the tupledesc. We could
  // check this in all callers instead, but duplicating the check doesn't
  // make a whole lot of sense.
  //
  // XXX: It'd be much better if we had a core API that wrapped all this,
  // there are many copies of this around our tree and extensions.
  if (HeapTupleHeaderIsVersionedDatum(td)) {
    heap_datum_check(td, tupdesc);
  }
  return tupdesc;
}

/**
 * Verify that the tuple held by srcerh may be copied directly into dsterh.
 *
 * It's possible that the tupledescs for the source and target have been built
 * at different times. If so, check if they're incompatible - in that case we
 * have no choice but to error out.
 *
 * XXX: It'd be nicer to do this in the ERH layer, but that'd require a few
 * more changes and would make it harder to emit a somewhat understandable
 * error message.
 */
export function check_record_tupdescs_match(srcerh: ExpandedRecordHeader, dsterh: ExpandedRecordHeader): void {
  // very common fastpath
  if (srcerh.er_tupdesc_id === dsterh.er_tupdesc_id) {
    return;
  }
  // Note that we intentionally don't use equalTupleDescs() here, since that
  // flags even harmless differences between the descriptors.
  if (!compatible_tupdescs(expanded_record_get_tupdesc(srcerh), expanded_record_get_tupdesc(dsterh))) {
    throw ereport(21, $c, 7765, 'check_record_tupdescs_match')(errcode(325), errmsg("assigned value is incompatible with the variable's type"), errdetail("A variable can retain the type definition established when it was first used."));
  }
}

/**
 * exec_move_row_from_datum    Move a composite Datum into a record or row
 *
 * This is equivalent to deconstruct_composite_datum() followed by
 * exec_move_row(), but we can optimize things if the Datum is an
 * expanded-record reference.
 *
 * Note: it's caller's responsibility to be sure value is of composite type.
 */
export function exec_move_row_from_datum(estate: PLpgSQL_execstate, target: PLpgSQL_variable, value: Datum): void {
  // Check to see if source is an expanded record
  if (VARATT_IS_EXTERNAL_EXPANDED(DatumGetPointer(value))) {
    const erh: ExpandedRecordHeader = DatumGetEOHP(value) as any as ExpandedRecordHeader;
    let newerh: ExpandedRecordHeader = null;
    // These cases apply if the target is record not row...
    if (target.dtype === PLPGSQL_DTYPE_REC) {
      const rec: PLpgSQL_rec = target as any as PLpgSQL_rec;
      // If it's the same record already stored in the variable, do
      // nothing.  This would happen only in silly cases like "r := r",
      // but we need some check to avoid possibly freeing the variable's
      // live value below.  Note that this applies even if what we have
      // is a R/O pointer.
      if (erh === rec.erh) {
        return;
      }
      // Make sure rec->rectypeid is up-to-date before using it.
      revalidate_rectypeid(rec);
      // If we have a R/W pointer, we're allowed to just commandeer
      // ownership of the expanded record.  If it's of the right type to
      // put into the record variable, do that.  (Note we don't accept
      // an expanded record of a composite-domain type as a RECORD
      // value.  We'll treat it as the base composite type instead;
      // compare logic in make_expanded_record_for_rec.)
      if (VARATT_IS_EXTERNAL_EXPANDED_RW(DatumGetPointer(value)) && (rec.rectypeid === erh.er_decltypeid || rec.rectypeid === RECORDOID && !((erh.flags & 0x40) !== 0))) {
        assign_record_var(estate, rec, erh);
        return;
      }
      // If we already have an expanded record object in the target
      // variable, and the source record contains a valid tuple
      // representation with the right rowtype, then we can skip making
      // a new expanded record and just assign the tuple with
      // expanded_record_set_tuple.  (We can't do the equivalent if we
      // have to do field-by-field assignment, since that wouldn't be
      // atomic if there's an error.)  We consider that there's a
      // rowtype match only if it's the same named composite type or
      // same registered rowtype; checking for matches of anonymous
      // rowtypes would be more expensive than this is worth.
      if (rec.erh !== null && (erh.flags & ER_FLAG_FVALUE_VALID) !== 0 && erh.er_typeid === rec.erh.er_typeid && (erh.er_typeid !== RECORDOID || erh.er_typmod === rec.erh.er_typmod && erh.er_typmod >= 0)) {
        // Check if the tuple descriptors are compatible. It may seem
        // tempting to just not enter the surrounding "if" if the
        // er_tupdesc_id doesn't match, but the fieldwise-assignment
        // path differs behaviorally, due to not copying the ctid
        // along. As the er_tupdesc_id can increment due to
        // invalidation processing, that would lead to unpredictable
        // behavior.
        check_record_tupdescs_match(erh, rec.erh);
        expanded_record_set_tuple(rec.erh, erh.fvalue, true, !estate.atomic);
        return;
      }
      // Otherwise we're gonna need a new expanded record object.  Make
      // it here in hopes of piggybacking on the source object's
      // previous typcache lookup.
      newerh = make_expanded_record_for_rec(estate, rec, null, erh);
      // If the expanded record contains a valid tuple representation,
      // and we don't need rowtype conversion, then just copying the
      // tuple is probably faster than field-by-field processing.  (This
      // isn't duplicative of the previous check, since here we will
      // catch the case where the record variable was previously empty.)
      if ((erh.flags & ER_FLAG_FVALUE_VALID) !== 0 && (rec.rectypeid === RECORDOID || rec.rectypeid === erh.er_typeid)) {
        // check comment above previous call
        check_record_tupdescs_match(erh, newerh);
        expanded_record_set_tuple(newerh, erh.fvalue, true, !estate.atomic);
        assign_record_var(estate, rec, newerh);
        return;
      }
      // Need to special-case empty source record, else code below would
      // leak newerh.
      if ((erh.flags & 5) === 0) {
        // Set newerh to a row of NULLs
        deconstruct_expanded_record(newerh);
        assign_record_var(estate, rec, newerh);
        return;
      }
    }
    // end of record-target-only cases
    // If the source expanded record is empty, we should treat that like a
    // NULL tuple value.  (We're unlikely to see such a case, but we must
    // check this; deconstruct_expanded_record would cause a change of
    // logical state, which is not OK.)
    if ((erh.flags & 5) === 0) {
      exec_move_row(estate, target, null, expanded_record_get_tupdesc(erh));
      return;
    }
    // Otherwise, ensure that the source record is deconstructed, and
    // assign from its field values.
    deconstruct_expanded_record(erh);
    exec_move_row_from_fields(estate, target, newerh, erh.dvalues, erh.dnulls, expanded_record_get_tupdesc(erh));
  } else {
    // Nope, we've got a plain composite Datum.  Deconstruct it; but we
    // don't use deconstruct_composite_datum(), because we may be able to
    // skip calling lookup_rowtype_tupdesc().
    let td: HeapTupleHeaderData = null;
    let tupType: Oid = 0;
    let tupTypmod: number = 0;
    let tupdesc: TupleDescData = null;
    let oldcontext: MemoryContextData = null;
    // Ensure that any detoasted data winds up in the eval_mcontext
    oldcontext = MemoryContextSwitchTo(estate.eval_econtext.ecxt_per_tuple_memory);
    // Get tuple body (note this could involve detoasting)
    td = DatumGetHeapTupleHeader(value);
    MemoryContextSwitchTo(oldcontext);
    const tmptup = new HeapTupleData();
    // Build a temporary HeapTuple control structure
    tmptup.t_len = HeapTupleHeaderGetDatumLength(td);
    ItemPointerSetInvalid(tmptup.t_self);
    tmptup.t_tableOid = InvalidOid;
    tmptup.t_data = td;
    // Extract rowtype info
    tupType = HeapTupleHeaderGetTypeId(td);
    tupTypmod = HeapTupleHeaderGetTypMod(td);
    // Now, if the target is record not row, maybe we can optimize ...
    if (target.dtype === PLPGSQL_DTYPE_REC) {
      const rec: PLpgSQL_rec = target as any as PLpgSQL_rec;
      // If we already have an expanded record object in the target
      // variable, and the source datum has a matching rowtype, then we
      // can skip making a new expanded record and just assign the tuple
      // with expanded_record_set_tuple.  We consider that there's a
      // rowtype match only if it's the same named composite type or
      // same registered rowtype.  (Checking to reject an anonymous
      // rowtype here should be redundant, but let's be safe.)
      if (rec.erh !== null && tupType === rec.erh.er_typeid && (tupType !== RECORDOID || tupTypmod === rec.erh.er_typmod && tupTypmod >= 0)) {
        expanded_record_set_tuple(rec.erh, tmptup, true, !estate.atomic);
        return;
      }
      // If the source datum has a rowtype compatible with the target
      // variable, just build a new expanded record and assign the tuple
      // into it.  Using make_expanded_record_from_typeid() here saves
      // one typcache lookup compared to the code below.
      if (rec.rectypeid === RECORDOID || rec.rectypeid === tupType) {
        let newerh: ExpandedRecordHeader = null;
        const mcontext: MemoryContextData = estate.eval_econtext.ecxt_per_tuple_memory;
        newerh = make_expanded_record_from_typeid(tupType, tupTypmod, mcontext);
        expanded_record_set_tuple(newerh, tmptup, true, !estate.atomic);
        assign_record_var(estate, rec, newerh);
        return;
      }
      // Otherwise, we're going to need conversion, so fall through to
      // do it the hard way.
    }
    // ROW target, or unoptimizable RECORD target, so we have to expend a
    // lookup to obtain the source datum's tupdesc.
    tupdesc = lookup_rowtype_tupdesc(tupType, tupTypmod);
    // Do the move
    exec_move_row(estate, target, tmptup, tupdesc);
    // Release tupdesc usage count
    if (tupdesc.tdrefcount >= 0) {
      DecrTupleDescRefCount(tupdesc);
    }
  }
}

/**
 * If we have not created an expanded record to hold the record variable's
 * value, do so.  The expanded record will be "empty", so this does not
 * change the logical state of the record variable: it's still NULL.
 * However, now we'll have a tupdesc with which we can e.g. look up fields.
 */
export function instantiate_empty_record_variable(estate: PLpgSQL_execstate, rec: PLpgSQL_rec): void {
  // else caller error
  // If declared type is RECORD, we can't instantiate
  if (rec.rectypeid === RECORDOID) {
    throw ereport(21, $c, 8032, 'instantiate_empty_record_variable')(errcode(325), errmsg("record \"%s\" is not assigned yet", rec.refname), errdetail("The tuple structure of a not-yet-assigned record is indeterminate."));
  }
  // Make sure rec->rectypeid is up-to-date before using it
  revalidate_rectypeid(rec);
  // OK, do it
  rec.erh = make_expanded_record_from_typeid(rec.rectypeid, -1, estate.datum_context);
}

/**
 * convert_value_to_string      Convert a non-null Datum to C string
 *
 * Note: the result is in the estate's eval_mcontext, and will be cleared
 * by the next exec_eval_cleanup() call.  The invoked output function might
 * leave additional cruft there as well, so just pfree'ing the result string
 * would not be enough to avoid memory leaks if we did not do it like this.
 * In most usages the Datum being passed in is also in that context (if
 * pass-by-reference) and so an exec_eval_cleanup() call is needed anyway.
 *
 * Note: not caching the conversion function lookup is bad for performance.
 * However, this function isn't currently used in any places where an extra
 * catalog lookup or two seems like a big deal.
 */
export function convert_value_to_string(estate: PLpgSQL_execstate, value: Datum, valtype: Oid): Ptr {
  let result: Ptr = null;
  let oldcontext: MemoryContextData = null;
  const typoutput = [0];
  const typIsVarlena = [false];
  oldcontext = MemoryContextSwitchTo(estate.eval_econtext.ecxt_per_tuple_memory);
  getTypeOutputInfo(valtype, typoutput, typIsVarlena);
  result = OidOutputFunctionCall(typoutput[0], value);
  MemoryContextSwitchTo(oldcontext);
  return result;
}

/**
 * exec_cast_value      Cast a value if required
 *
 * Note that *isnull is an input and also an output parameter.  While it's
 * unlikely that a cast operation would produce null from non-null or vice
 * versa, that could happen in principle.
 *
 * Note: the estate's eval_mcontext is used for temporary storage, and may
 * also contain the result Datum if we have to do a conversion to a pass-
 * by-reference data type.  Be sure to do an exec_eval_cleanup() call when
 * done with the result.
 */
export function exec_cast_value(estate: PLpgSQL_execstate, value: Datum, isnull: Arr<boolean>, valtype: Oid, valtypmod: number, reqtype: Oid, reqtypmod: number): Datum {
  // If the type of the given value isn't what's requested, convert it.
  if (valtype !== reqtype || valtypmod !== reqtypmod && reqtypmod !== -1) {
    // We keep the slow path out-of-line.
    value = do_cast_value(estate, value, isnull, valtype, valtypmod, reqtype, reqtypmod);
  }
  return value;
}

/** do_cast_value      Slow path for exec_cast_value. */
export function do_cast_value(estate: PLpgSQL_execstate, value: Datum, isnull: Arr<boolean>, valtype: Oid, valtypmod: number, reqtype: Oid, reqtypmod: number): Datum {
  let cast_entry: plpgsql_CastHashEntry = null;
  cast_entry = get_cast_hashentry(estate, valtype, valtypmod, reqtype, reqtypmod);
  if (cast_entry) {
    const econtext: ExprContext = estate.eval_econtext;
    let oldcontext: MemoryContextData = null;
    oldcontext = MemoryContextSwitchTo(estate.eval_econtext.ecxt_per_tuple_memory);
    econtext.caseValue_datum = value;
    econtext.caseValue_isNull = isnull[0];
    cast_entry.cast_in_use = true;
    value = ExecEvalExpr(cast_entry.cast_exprstate, econtext, isnull);
    cast_entry.cast_in_use = false;
    MemoryContextSwitchTo(oldcontext);
  }
  return value;
}

/**
 * get_cast_hashentry      Look up how to perform a type cast
 *
 * Returns a plpgsql_CastHashEntry if an expression has to be evaluated,
 * or NULL if the cast is a mere no-op relabeling.  If there's work to be
 * done, the cast_exprstate field contains an expression evaluation tree
 * based on a CaseTestExpr input, and the cast_in_use field should be set
 * true while executing it.
 */
export function get_cast_hashentry(estate: PLpgSQL_execstate, srctype: Oid, srctypmod: number, dsttype: Oid, dsttypmod: number): plpgsql_CastHashEntry {
  let cast_entry: plpgsql_CastHashEntry = null;
  let expr_entry: plpgsql_CastExprHashEntry = null;
  const found = [false];
  let curlxid: LocalTransactionId = 0;
  let oldcontext: MemoryContextData = null;
  const cast_key = new plpgsql_CastHashKey();
  // Look for existing entry
  cast_key.srctype = srctype;
  cast_key.dsttype = dsttype;
  cast_key.srctypmod = srctypmod;
  cast_key.dsttypmod = dsttypmod;
  cast_entry = hash_search(estate.cast_hash, cast_key, HASH_ENTER, found);
  if (!found[0]) { // initialize if new entry
    // We need a second lookup to see if a cast_expr_hash entry exists
    expr_entry = hash_search(cast_expr_hash, cast_key, HASH_ENTER, found);
    if (!found[0]) { // initialize if new expr entry
      expr_entry.cast_cexpr = null;
    }
    cast_entry.cast_centry = expr_entry;
    cast_entry.cast_exprstate = null;
    cast_entry.cast_in_use = false;
    cast_entry.cast_lxid = InvalidLocalTransactionId;
  } else {
    // Use always-valid link to avoid a second hash lookup
    expr_entry = cast_entry.cast_centry;
  }
  if (expr_entry.cast_cexpr === null || !expr_entry.cast_cexpr.is_valid) {
    // We've not looked up this coercion before, or we have but the cached
    // expression has been invalidated.
    let cast_expr: Node = null;
    let cast_cexpr: CachedExpression = null;
    let placeholder: CaseTestExpr = null;
    // Drop old cached expression if there is one.
    if (expr_entry.cast_cexpr) {
      FreeCachedExpression(expr_entry.cast_cexpr);
      expr_entry.cast_cexpr = null;
    }
    // Since we could easily fail (no such coercion), construct a
    // temporary coercion expression tree in the short-lived
    // eval_mcontext, then if successful save it as a CachedExpression.
    oldcontext = MemoryContextSwitchTo(estate.eval_econtext.ecxt_per_tuple_memory);
    // We use a CaseTestExpr as the base of the coercion tree, since it's
    // very cheap to insert the source value for that.
    placeholder = makeNode(CaseTestExpr, T_CaseTestExpr);
    placeholder.typeId = srctype;
    placeholder.typeMod = srctypmod;
    placeholder.collation = get_typcollation(srctype);
    // Apply coercion.  We use the special coercion context
    // COERCION_PLPGSQL to match plpgsql's historical behavior, namely
    // that any cast not available at ASSIGNMENT level will be implemented
    // as an I/O coercion.  (It's somewhat dubious that we prefer I/O
    // coercion over cast pathways that exist at EXPLICIT level.  Changing
    // that would cause assorted minor behavioral differences though, and
    // a user who wants the explicit-cast behavior can always write an
    // explicit cast.)
    //
    // If source type is UNKNOWN, coerce_to_target_type will fail (it only
    // expects to see that for Const input nodes), so don't call it; we'll
    // apply CoerceViaIO instead.  Likewise, it doesn't currently work for
    // coercing RECORD to some other type, so skip for that too.
    if (srctype === UNKNOWNOID || srctype === RECORDOID) {
      cast_expr = null;
    } else {
      cast_expr = coerce_to_target_type(null, placeholder as any as Node, srctype, dsttype, dsttypmod, COERCION_PLPGSQL, COERCE_IMPLICIT_CAST, -1);
    }
    // If there's no cast path according to the parser, fall back to using
    // an I/O coercion; this is semantically dubious but matches plpgsql's
    // historical behavior.  We would need something of the sort for
    // UNKNOWN literals in any case.  The only case we reject is casting
    // to/from INTERNAL.  (Other than that case, this is probably now only
    // reachable in the case where srctype is UNKNOWN/RECORD.)
    if (cast_expr === null) {
      const iocoerce: CoerceViaIO = makeNode(CoerceViaIO, T_CoerceViaIO);
      if (srctype === INTERNALOID || dsttype === INTERNALOID) {
        throw ereport(21, $c, 8272, 'get_cast_hashentry')(errcode(101744772), errmsg("cannot cast type %s to %s", format_type_be(srctype), format_type_be(dsttype)));
      }
      iocoerce.arg = placeholder;
      iocoerce.resulttype = dsttype;
      iocoerce.resultcollid = InvalidOid;
      iocoerce.coerceformat = COERCE_IMPLICIT_CAST;
      iocoerce.location = -1;
      cast_expr = iocoerce as any as Node;
      if (dsttypmod !== -1) {
        cast_expr = coerce_to_target_type(null, cast_expr, dsttype, dsttype, dsttypmod, COERCION_ASSIGNMENT, COERCE_IMPLICIT_CAST, -1);
      }
    }
    // Note: we don't bother labeling the expression tree with collation
    // Plan the expression and build a CachedExpression
    cast_cexpr = GetCachedExpression(cast_expr);
    cast_expr = cast_cexpr.expr;
    // Detect whether we have a no-op (RelabelType) coercion
    if (cast_expr.type === T_RelabelType && (cast_expr as any as RelabelType).arg === placeholder) {
      cast_expr = null;
    }
    // Now we can fill in the expression hashtable entry.
    expr_entry.cast_cexpr = cast_cexpr;
    expr_entry.cast_expr = cast_expr as any as Expr;
    // Be sure to reset the exprstate hashtable entry, too.
    cast_entry.cast_exprstate = null;
    cast_entry.cast_in_use = false;
    cast_entry.cast_lxid = InvalidLocalTransactionId;
    MemoryContextSwitchTo(oldcontext);
  }
  // Done if we have determined that this is a no-op cast.
  if (expr_entry.cast_expr === null) {
    return null;
  }
  // Prepare the expression for execution, if it's not been done already in
  // the current transaction; also, if it's marked busy in the current
  // transaction, abandon that expression tree and build a new one, so as to
  // avoid potential problems with recursive cast expressions and failed
  // executions.  (We will leak some memory intra-transaction if that
  // happens a lot, but we don't expect it to.)  It's okay to update the
  // hash table with the new tree because all plpgsql functions within a
  // given transaction share the same simple_eval_estate.  (Well, regular
  // functions do; DO blocks have private simple_eval_estates, and private
  // cast hash tables to go with them.)
  curlxid = MyProc.$m.getU32(MyProc.$o + 56 /* vxid.lxid */);
  if (cast_entry.cast_lxid !== curlxid || cast_entry.cast_in_use) {
    oldcontext = MemoryContextSwitchTo(estate.simple_eval_estate.es_query_cxt);
    cast_entry.cast_exprstate = ExecInitExpr(expr_entry.cast_expr, null);
    cast_entry.cast_in_use = false;
    cast_entry.cast_lxid = curlxid;
    MemoryContextSwitchTo(oldcontext);
  }
  return cast_entry;
}

/**
 * exec_simple_check_plan -    Check if a plan is simple enough to
 *               be evaluated by ExecEvalExpr() instead
 *               of SPI.
 *
 * Note: the refcount manipulations in this function assume that expr->plan
 * is a "saved" SPI plan.  That's a bit annoying from the caller's standpoint,
 * but it's otherwise difficult to avoid leaking the plan on failure.
 */
export function exec_simple_check_plan(estate: PLpgSQL_execstate, expr: PLpgSQL_expr): void {
  let plansources: List = null;
  let plansource: CachedPlanSource = null;
  let cplan: CachedPlan = null;
  let oldcontext: MemoryContextData = null;
  // Initialize to "not simple", and reset R/W optimizability.
  expr.expr_simple_expr = null;
  expr.expr_rwopt = PLPGSQL_RWOPT_UNKNOWN;
  expr.expr_rw_param = null;
  // Check the analyzed-and-rewritten form of the query to see if we will be
  // able to treat it as a simple expression.  Since this function is only
  // called immediately after creating the CachedPlanSource, we need not
  // worry about the query being stale.
  if (!exec_is_simple_query(expr)) {
    return;
  }
  // exec_is_simple_query verified that there's just one CachedPlanSource
  plansources = SPI_plan_get_plan_sources(expr.plan);
  plansource = list_nth_cell(plansources, 0).ptr_value;
  // Get the generic plan for the query.  If replanning is needed, do that
  // work in the eval_mcontext.  (Note that replanning could throw an error,
  // in which case the expr is left marked "not simple", which is fine.)
  oldcontext = MemoryContextSwitchTo(estate.eval_econtext.ecxt_per_tuple_memory);
  cplan = SPI_plan_get_cached_plan(expr.plan);
  MemoryContextSwitchTo(oldcontext);
  // Can't fail, because we checked for a single CachedPlanSource above
  // Verify that plancache.c thinks the plan is simple enough to use
  // CachedPlanIsSimplyValid.  Given the restrictions above, it's unlikely
  // that this could fail, but if it does, just treat plan as not simple. On
  // success, save a refcount on the plan in the simple-expression resowner.
  if (CachedPlanAllowsSimpleValidityCheck(plansource, cplan, estate.simple_eval_resowner)) {
    // Remember that we have the refcount
    expr.expr_simple_plansource = plansource;
    expr.expr_simple_plan = cplan;
    expr.expr_simple_plan_lxid = MyProc.$m.getU32(MyProc.$o + 56 /* vxid.lxid */);
    // Share the remaining work with the replan code path
    exec_save_simple_expr(expr, cplan);
  }
  // Release the plan refcount obtained by SPI_plan_get_cached_plan.  (This
  // refcount is held by the wrong resowner, so we can't just repurpose it.)
  ReleaseCachedPlan(cplan, CurrentResourceOwner);
}

/**
 * exec_is_simple_query - precheck a query tree to see if it might be simple
 *
 * Check the analyzed-and-rewritten form of a query to see if we will be
 * able to treat it as a simple expression.  It is caller's responsibility
 * that the CachedPlanSource be up-to-date.
 */
export function exec_is_simple_query(expr: PLpgSQL_expr): boolean {
  let plansources: List = null;
  let plansource: CachedPlanSource = null;
  let query: Query = null;
  // We can only test queries that resulted in exactly one CachedPlanSource.
  plansources = SPI_plan_get_plan_sources(expr.plan);
  if (list_length(plansources) !== 1) {
    return false;
  }
  plansource = list_nth_cell(plansources, 0).ptr_value;
  // 1. There must be one single querytree.
  if (list_length(plansource.query_list) !== 1) {
    return false;
  }
  query = list_nth_cell(plansource.query_list, 0).ptr_value;
  // 2. It must be a plain SELECT query without any input tables.
  if ((query as any as Node).type !== T_Query) {
    return false;
  }
  if (query.commandType !== CMD_SELECT) {
    return false;
  }
  if (query.rtable !== null) {
    return false;
  }
  // 3. Can't have any subplans, aggregates, qual clauses either.  (These
  // tests should generally match what inline_function() checks before
  // inlining a SQL function; otherwise, inlining could change our
  // conclusion about whether an expression is simple, which we don't want.)
  if (query.hasAggs || query.hasWindowFuncs || query.hasTargetSRFs || query.hasSubLinks || query.cteList !== null || query.jointree.fromlist !== null || query.jointree.quals !== null || query.groupClause !== null || query.groupingSets !== null || query.havingQual !== null || query.windowClause !== null || query.distinctClause !== null || query.sortClause !== null || query.limitOffset !== null || query.limitCount !== null || query.setOperations !== null) {
    return false;
  }
  // 4. The query must have a single attribute as result.
  if (list_length(query.targetList) !== 1) {
    return false;
  }
  // OK, we can treat it as a simple plan.
  return true;
}

/** exec_save_simple_expr --- extract simple expression from CachedPlan */
export function exec_save_simple_expr(expr: PLpgSQL_expr, cplan: CachedPlan): void {
  let stmt: PlannedStmt = null;
  let plan: Plan = null;
  let tle_expr: Expr = null;
  // Given the checks that exec_simple_check_plan did, none of the Asserts
  // here should ever fail.
  // Extract the single PlannedStmt
  stmt = list_nth_cell(cplan.stmt_list, 0).ptr_value;
  // Ordinarily, the plan node should be a simple Result.  However, if
  // debug_parallel_query is on, the planner might've stuck a Gather node
  // atop that; and/or if this plan is for a scrollable cursor, the planner
  // might've stuck a Material node atop it.  The simplest way to deal with
  // this is to look through the Gather and/or Material nodes.  The upper
  // node's tlist would normally contain a Var referencing the child node's
  // output ... but setrefs.c might also have copied a Const as-is.
  plan = stmt.planTree;
  for (;;) {
    // Extract the single tlist expression
    tle_expr = list_nth_cell(plan.targetlist, 0).ptr_value.expr;
    if ((plan as any as Node).type === T_Result) {
      break;
    } else if ((plan as any as Node).type === T_Gather || (plan as any as Node).type === T_Material) {
      // If setrefs.c copied up a Const, no need to look further
      if ((tle_expr as any as Node).type === T_Const) {
        break;
      }
      // Otherwise, it better be an outer Var
      // Descend to the child node
      plan = plan.lefttree;
    } else {
      throw elog(21, $c, 8557, 'exec_save_simple_expr')("unexpected plan node type: %d", (plan as any as Node).type | 0);
    }
  }
  // Save the simple expression, and initialize state to "not valid in
  // current transaction".
  expr.expr_simple_expr = tle_expr;
  expr.expr_simple_state = null;
  expr.expr_simple_in_use = false;
  expr.expr_simple_lxid = InvalidLocalTransactionId;
  // Also stash away the expression result type
  expr.expr_simple_type = exprType(tle_expr as any as Node);
  expr.expr_simple_typmod = exprTypmod(tle_expr as any as Node);
  // We also want to remember if it is immutable or not
  expr.expr_simple_mutable = contain_mutable_functions(tle_expr as any as Node);
}

/**
 * exec_check_rw_parameter --- can we pass expanded object as read/write param?
 *
 * There are two separate cases in which we can optimize an update to a
 * variable that has a read/write expanded value by letting the called
 * expression operate directly on the expanded value.  In both cases we
 * are considering assignments like "var := array_append(var, foo)" where
 * the assignment target is also an input to the RHS expression.
 *
 * Case 1 (RWOPT_TRANSFER rule): if the variable is "local" in the sense that
 * its declaration is not outside any BEGIN...EXCEPTION block surrounding the
 * assignment, then we do not need to worry about preserving its value if the
 * RHS expression throws an error.  If in addition the variable is referenced
 * exactly once in the RHS expression, then we can optimize by converting the
 * read/write expanded value into a transient value within the expression
 * evaluation context, and then setting the variable's recorded value to NULL
 * to prevent double-free attempts.  This works regardless of any other
 * details of the RHS expression.  If the expression eventually returns that
 * same expanded object (possibly modified) then the variable will re-acquire
 * ownership; while if it returns something else or throws an error, the
 * expanded object will be discarded as part of cleanup of the evaluation
 * context.
 *
 * Case 2 (RWOPT_INPLACE rule): if we have a non-local assignment or if
 * it looks like "var := array_append(var, var[1])" with multiple references
 * to the target variable, then we can't use case 1.  Nonetheless, if the
 * top-level function is trusted not to corrupt its argument in case of an
 * error, then when the var has an expanded object as value, it is safe to
 * pass the value as a read/write pointer to the top-level function and let
 * the function modify the value in-place.  (Any other references have to be
 * passed as read-only pointers as usual.)  Only the top-level function has to
 * be trusted, since if anything further down fails, the object hasn't been
 * modified yet.
 *
 * This function checks to see if the assignment is optimizable according
 * to either rule, and updates expr->expr_rwopt accordingly.  In addition,
 * it sets expr->expr_rw_param to the address of the Param within the
 * expression that can be passed as read/write (there can be only one);
 * or to NULL when there is no safe Param.
 *
 * Note that this mechanism intentionally allows just one Param to emit a
 * read/write pointer; in case 2, the expression could contain other Params
 * referencing the target variable, but those must be treated as read-only.
 *
 * Also note that we only apply this optimization within simple expressions.
 * There's no point in it for non-simple expressions, because the
 * exec_run_select code path will flatten any expanded result anyway.
 */
export function exec_check_rw_parameter(expr: PLpgSQL_expr, paramid: number): void {
  let sexpr: Expr = expr.expr_simple_expr;
  let funcid: Oid = 0;
  let fargs: List = null;
  let prosupport: Oid = 0;
  // Assume unsafe
  expr.expr_rwopt = PLPGSQL_RWOPT_NOPE;
  expr.expr_rw_param = null;
  // Shouldn't be here for non-simple expression
  // Param should match the expression's assignment target, too
  // If the assignment is to a "local" variable (one whose value won't
  // matter anymore if expression evaluation fails), and this Param is the
  // only reference to that variable in the expression, then we can
  // unconditionally optimize using the "transfer" method.
  if (expr.target_is_local) {
    const context = new count_param_references_context();
    // See how many references there are, and find one of them
    context.paramid = paramid;
    context.count = 0;
    context.last_param = null;
    count_param_references(sexpr as any as Node, context);
    // If we're here, the expr must contain some reference to the var
    // If exactly one reference, success!
    if (context.count === 1) {
      expr.expr_rwopt = PLPGSQL_RWOPT_TRANSFER;
      expr.expr_rw_param = context.last_param;
      return;
    }
  }
  // Otherwise, see if we can trust the expression's top-level function to
  // apply the "inplace" method.
  //
  // Top level of expression must be a simple FuncExpr, OpExpr, or
  // SubscriptingRef, else we can't identify which function is relevant. But
  // it's okay to look through any RelabelType above that, since that can't
  // fail.
  if ((sexpr as any as Node).type === T_RelabelType) {
    sexpr = (sexpr as any as RelabelType).arg;
  }
  if ((sexpr as any as Node).type === T_FuncExpr) {
    const fexpr: FuncExpr = sexpr as any as FuncExpr;
    funcid = fexpr.funcid;
    fargs = fexpr.args;
  } else if ((sexpr as any as Node).type === T_OpExpr) {
    const opexpr: OpExpr = sexpr as any as OpExpr;
    funcid = opexpr.opfuncid;
    fargs = opexpr.args;
  } else if ((sexpr as any as Node).type === T_SubscriptingRef) {
    const sbsref: SubscriptingRef = sexpr as any as SubscriptingRef;
    funcid = get_typsubscript(sbsref.refcontainertype, null);
    // We assume that only the refexpr and refassgnexpr (if any) are
    // relevant to the support function's decision.  If that turns out to
    // be a bad idea, we could incorporate the subscript expressions into
    // the fargs list somehow.
    fargs = list_make2_impl(T_List, list_make_ptr_cell(sbsref.refexpr), list_make_ptr_cell(sbsref.refassgnexpr));
  } else {
    return;
  }
  // The top-level function must be one that can handle in-place update
  // safely.  We allow functions to declare their ability to do that via a
  // support function request.
  prosupport = get_func_support(funcid);
  if (prosupport !== 0) {
    let param: Param = null;
    const req = new SupportRequestModifyInPlace();
    req.type = T_SupportRequestModifyInPlace;
    req.funcid = funcid;
    req.args = fargs;
    req.paramid = paramid;
    param = DatumGetPointer(OidFunctionCall1Coll(prosupport, 0, req ?? 0));
    if (param === null) {
      return; // support function fails
    }
    // Verify support function followed the API
    // Found the Param we want to pass as read/write
    expr.expr_rwopt = PLPGSQL_RWOPT_INPLACE;
    expr.expr_rw_param = param;
    return;
  }
}

/**
 * Count Params referencing the specified paramid, and return one of them
 * if there are any.
 *
 * We actually only need to distinguish 0, 1, and N references; so we can
 * abort the tree traversal as soon as we've found two.
 */
export function count_param_references(node: Node, context: count_param_references_context): boolean {
  if (node === null) {
    return false;
  } else if (node.type === T_Param) {
    const param: Param = node as any as Param;
    if (param.paramkind === PARAM_EXTERN && param.paramid === context.paramid) {
      context.last_param = param;
      if (++context.count > 1) {
        return true; // abort tree traversal
      }
    }
    return false;
  } else {
    return expression_tree_walker_impl(node, count_param_references as any, context);
  }
}

/**
 * exec_check_assignable --- is it OK to assign to the indicated datum?
 *
 * This should match pl_gram.y's check_assignable().
 */
export function exec_check_assignable(estate: PLpgSQL_execstate, dno: number): void {
  let datum: PLpgSQL_datum = null;
  datum = estate.datums[dno];
  switch (datum.dtype) {
    case PLPGSQL_DTYPE_VAR:
    case PLPGSQL_DTYPE_PROMISE:
    case PLPGSQL_DTYPE_REC:
      if ((datum as any as PLpgSQL_variable).isconst) {
        throw ereport(21, $c, 8794, 'exec_check_assignable')(errcode(83886210), errmsg("variable \"%s\" is declared CONSTANT", (datum as any as PLpgSQL_variable).refname));
      }
      break;
    case PLPGSQL_DTYPE_ROW:
      // always assignable; member vars were checked at compile time
      break;
    case PLPGSQL_DTYPE_RECFIELD:
      // assignable if parent record is
      exec_check_assignable(estate, (datum as any as PLpgSQL_recfield).recparentno);
      break;
    default:
      throw elog(21, $c, 8808, 'exec_check_assignable')("unrecognized dtype: %d", datum.dtype);
      break;
  }
}

/** exec_set_found      Set the global found variable to true/false */
export function exec_set_found(estate: PLpgSQL_execstate, state_: boolean): void {
  let var_: PLpgSQL_var = null;
  var_ = estate.datums[estate.found_varno] as any as PLpgSQL_var;
  // Use pg_assume() to avoid a spurious warning with some compilers, by
  // telling the compiler that the VARATT_IS_EXTERNAL_NON_EXPANDED() branch
  // in assign_simple_var() will never be reached when called from here, due
  // to "found" being a boolean (i.e. a byvalue type), not a varlena.
  assign_simple_var(estate, var_, BoolGetDatum(state_), false, false);
}

/**
 * plpgsql_create_econtext --- create an eval_econtext for the current function
 *
 * We may need to create a new shared_simple_eval_estate too, if there's not
 * one already for the current transaction.  The EState will be cleaned up at
 * transaction end.  Ditto for shared_simple_eval_resowner.
 */
export function plpgsql_create_econtext(estate: PLpgSQL_execstate): void {
  let entry: SimpleEcontextStackEntry = null;
  // Create an EState for evaluation of simple expressions, if there's not
  // one already in the current transaction.  The EState is made a child of
  // TopTransactionContext so it will have the right lifespan.
  //
  // Note that this path is never taken when beginning a DO block; the
  // required EState was already made by plpgsql_inline_handler.  However,
  // if the DO block executes COMMIT or ROLLBACK, then we'll come here and
  // make a shared EState to use for the rest of the DO block.  That's OK;
  // see the comments for shared_simple_eval_estate.  (Note also that a DO
  // block will continue to use its private cast hash table for the rest of
  // the block.  That's okay for now, but it might cause problems someday.)
  if (estate.simple_eval_estate === null) {
    let oldcontext: MemoryContextData = null;
    if (shared_simple_eval_estate === null) {
      oldcontext = MemoryContextSwitchTo(TopTransactionContext);
      shared_simple_eval_estate = CreateExecutorState();
      MemoryContextSwitchTo(oldcontext);
    }
    estate.simple_eval_estate = shared_simple_eval_estate;
  }
  // Likewise for the simple-expression resource owner.
  if (estate.simple_eval_resowner === null) {
    if (shared_simple_eval_resowner === null) {
      shared_simple_eval_resowner = ResourceOwnerCreate(TopTransactionResourceOwner, $("PL/pgSQL simple expressions"));
    }
    estate.simple_eval_resowner = shared_simple_eval_resowner;
  }
  // Create a child econtext for the current function.
  estate.eval_econtext = CreateExprContext(estate.simple_eval_estate);
  // Make a stack entry so we can clean up the econtext at subxact end.
  // Stack entries are kept in TopTransactionContext for simplicity.
  entry = new SimpleEcontextStackEntry();
  entry.stack_econtext = estate.eval_econtext;
  entry.xact_subxid = GetCurrentSubTransactionId();
  entry.next = simple_econtext_stack;
  simple_econtext_stack = entry;
}

/**
 * plpgsql_destroy_econtext --- destroy function's econtext
 *
 * We check that it matches the top stack entry, and destroy the stack
 * entry along with the context.
 */
export function plpgsql_destroy_econtext(estate: PLpgSQL_execstate): void {
  let next: SimpleEcontextStackEntry = null;
  next = simple_econtext_stack.next;
  pfree(simple_econtext_stack);
  simple_econtext_stack = next;
  FreeExprContext(estate.eval_econtext, true);
  estate.eval_econtext = null;
}

/**
 * plpgsql_xact_cb --- post-transaction-commit-or-abort cleanup
 *
 * If a simple-expression EState was created in the current transaction,
 * it has to be cleaned up.  The same for the simple-expression resowner.
 */
export function plpgsql_xact_cb(event: XactEvent, arg: any): void {
  // If we are doing a clean transaction shutdown, free the EState and tell
  // the resowner to release whatever plancache references it has, so that
  // all remaining resources will be released correctly.  (We don't need to
  // actually delete the resowner here; deletion of the
  // TopTransactionResourceOwner will take care of that.)
  //
  // In an abort, we expect the regular abort recovery procedures to release
  // everything of interest, so just clear our pointers.
  if (event === XACT_EVENT_COMMIT || event === XACT_EVENT_PARALLEL_COMMIT || event === XACT_EVENT_PREPARE) {
    simple_econtext_stack = null;
    if (shared_simple_eval_estate) {
      FreeExecutorState(shared_simple_eval_estate);
    }
    shared_simple_eval_estate = null;
    if (shared_simple_eval_resowner) {
      ReleaseAllPlanCacheRefsInOwner(shared_simple_eval_resowner);
    }
    shared_simple_eval_resowner = null;
  } else if (event === XACT_EVENT_ABORT || event === XACT_EVENT_PARALLEL_ABORT) {
    simple_econtext_stack = null;
    shared_simple_eval_estate = null;
    shared_simple_eval_resowner = null;
  }
}

/**
 * plpgsql_subxact_cb --- post-subtransaction-commit-or-abort cleanup
 *
 * Make sure any simple-expression econtexts created in the current
 * subtransaction get cleaned up.  We have to do this explicitly because
 * no other code knows which econtexts belong to which level of subxact.
 */
export function plpgsql_subxact_cb(event: SubXactEvent, mySubid: SubTransactionId, parentSubid: SubTransactionId, arg: any): void {
  if (event === SUBXACT_EVENT_COMMIT_SUB || event === SUBXACT_EVENT_ABORT_SUB) {
    while (simple_econtext_stack !== null && simple_econtext_stack.xact_subxid === mySubid) {
      let next: SimpleEcontextStackEntry = null;
      FreeExprContext(simple_econtext_stack.stack_econtext, event === SUBXACT_EVENT_COMMIT_SUB);
      next = simple_econtext_stack.next;
      pfree(simple_econtext_stack);
      simple_econtext_stack = next;
    }
  }
}

/**
 * assign_simple_var --- assign a new value to any VAR datum.
 *
 * This should be the only mechanism for assignment to simple variables,
 * lest we do the release of the old value incorrectly (not to mention
 * the detoasting business).
 */
export function assign_simple_var(estate: PLpgSQL_execstate, var_: PLpgSQL_var, newvalue: Datum, isnull: boolean, freeable: boolean): void {
  // In non-atomic contexts, we do not want to store TOAST pointers in
  // variables, because such pointers might become stale after a commit.
  // Forcibly detoast in such cases.  We don't want to detoast (flatten)
  // expanded objects, however; those should be OK across a transaction
  // boundary since they're just memory-resident objects.  (Elsewhere in
  // this module, operations on expanded records likewise need to request
  // detoasting of record fields when !estate->atomic.  Expanded arrays are
  // not a problem since all array entries are always detoasted.)
  if (!estate.atomic && !isnull && var_.datatype.typlen === -1 && VARATT_IS_EXTERNAL_NON_EXPANDED(DatumGetPointer(newvalue))) {
    let oldcxt: MemoryContextData = null;
    let detoasted: Datum = 0;
    // Do the detoasting in the eval_mcontext to avoid long-term leakage
    // of whatever memory toast fetching might leak.  Then we have to copy
    // the detoasted datum to the function's main context, which is a
    // pain, but there's little choice.
    oldcxt = MemoryContextSwitchTo(estate.eval_econtext.ecxt_per_tuple_memory);
    detoasted = detoast_external_attr(DatumGetPointer(newvalue)) ?? 0;
    MemoryContextSwitchTo(oldcxt);
    // Now's a good time to not leak the input value if it's freeable
    if (freeable) {
      pfree(DatumGetPointer(newvalue));
    }
    // Once we copy the value, it's definitely freeable
    newvalue = datumCopy(detoasted, false, -1);
    freeable = true;
    // Can't clean up eval_mcontext here, but it'll happen before long
  }
  // Free the old value if needed
  if (var_.freeval) {
    if (var_.isnull || var_.datatype.typlen !== -1 ? 0 : +VARATT_IS_EXTERNAL_EXPANDED_RW(DatumGetPointer(var_.value))) {
      DeleteExpandedObject(var_.value);
    } else {
      pfree(DatumGetPointer(var_.value));
    }
  }
  // Assign new value to datum
  var_.value = newvalue;
  var_.isnull = isnull;
  var_.freeval = freeable;
  // If it's a promise variable, then either we just assigned the promised
  // value, or the user explicitly assigned an overriding value.  Either
  // way, cancel the promise.
  var_.promise = PLPGSQL_PROMISE_NONE;
}

/** free old value of a text variable and assign new value from C string */
export function assign_text_var(estate: PLpgSQL_execstate, var_: PLpgSQL_var, str: Ptr): void {
  assign_simple_var(estate, var_, cstring_to_text(str) ?? 0, false, true);
}

/** assign_record_var --- assign a new value to any REC datum. */
export function assign_record_var(estate: PLpgSQL_execstate, rec: PLpgSQL_rec, erh: ExpandedRecordHeader): void {
  // Transfer new record object into datum_context
  MemoryContextSetParent(erh.eoh_context, estate.datum_context);
  // Free the old value ...
  if (rec.erh) {
    DeleteExpandedObject(ExpandedRecordGetDatum(rec.erh));
  }
  // ... and install the new
  rec.erh = erh;
}

/**
 * exec_eval_using_params --- evaluate params of USING clause
 *
 * The result data structure is created in the stmt_mcontext, and should
 * be freed by resetting that context.
 */
export function exec_eval_using_params(estate: PLpgSQL_execstate, params: List): ParamListInfoData {
  let paramLI: ParamListInfoData = null;
  let nargs: number = 0;
  let stmt_mcontext: MemoryContextData = null;
  let oldcontext: MemoryContextData = null;
  let i: number = 0;
  let lc: ListCell = null;
  // Fast path for no parameters: we can just return NULL
  if (params === null) {
    return null;
  }
  nargs = list_length(params);
  stmt_mcontext = get_stmt_mcontext(estate);
  oldcontext = MemoryContextSwitchTo(stmt_mcontext);
  paramLI = makeParamList(nargs);
  MemoryContextSwitchTo(oldcontext);
  i = 0;
  for (let lc__state = { l: params, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const param: PLpgSQL_expr = lc.ptr_value;
    const prm: ParamExternData = paramLI.params[i];
    const ppdtypmod = [0];
    // Always mark params as const, since we only use the result with
    // one-shot plans.
    prm.pflags = PARAM_FLAG_CONST;
    prm.value = exec_eval_expr(estate, param, prm.isnull$, prm.ptype$, ppdtypmod);
    oldcontext = MemoryContextSwitchTo(stmt_mcontext);
    if (prm.ptype === UNKNOWNOID) {
      // Treat 'unknown' parameters as text, since that's what most
      // people would expect.  The SPI functions can coerce unknown
      // constants in a more intelligent way, but not unknown Params.
      // This code also takes care of copying into the right context.
      // Note we assume 'unknown' has the representation of C-string.
      prm.ptype = TEXTOID;
      if (!prm.isnull) {
        prm.value = cstring_to_text(DatumGetCString(prm.value)) ?? 0;
      }
    // pass-by-ref non null values must be copied into stmt_mcontext
    } else if (!prm.isnull) {
      const typLen = [0];
      const typByVal = [false];
      get_typlenbyval(prm.ptype, typLen, typByVal);
      if (!typByVal[0]) {
        prm.value = datumCopy(prm.value, typByVal[0], typLen[0]);
      }
    }
    MemoryContextSwitchTo(oldcontext);
    exec_eval_cleanup(estate);
    i++;
  }
  return paramLI;
}

/**
 * Open portal for dynamic query
 *
 * Caution: this resets the stmt_mcontext at exit.  We might eventually need
 * to move that responsibility to the callers, but currently no caller needs
 * to have statement-lifetime temp data that survives past this, so it's
 * simpler to do it here.
 */
export function exec_dynquery_with_params(estate: PLpgSQL_execstate, dynquery: PLpgSQL_expr, params: List, portalname: Ptr, cursorOptions: number): PortalData {
  let portal: PortalData = null;
  let query: Datum = 0;
  const isnull = [false];
  const restype = [0];
  const restypmod = [0];
  let querystr: Ptr = null;
  const stmt_mcontext: MemoryContextData = get_stmt_mcontext(estate);
  // Evaluate the string expression after the EXECUTE keyword. Its result is
  // the querystring we have to execute.
  query = exec_eval_expr(estate, dynquery, isnull, restype, restypmod);
  if (isnull[0]) {
    throw ereport(21, $c, 9205, 'exec_dynquery_with_params')(errcode(67108994), errmsg("query string argument of EXECUTE is null"));
  }
  // Get the C-String representation
  querystr = convert_value_to_string(estate, query, restype[0]);
  // copy it into the stmt_mcontext before we clean up
  querystr = MemoryContextStrdup(stmt_mcontext, querystr);
  exec_eval_cleanup(estate);
  const options = new SPIParseOpenOptions();
  // Open an implicit cursor for the query.  We use SPI_cursor_parse_open
  // even when there are no params, because this avoids making and freeing
  // one copy of the plan.
  options.params = exec_eval_using_params(estate, params);
  options.cursorOptions = cursorOptions;
  options.read_only = estate.readonly_func;
  portal = SPI_cursor_parse_open(portalname, querystr, options);
  if (portal === null) {
    throw elog(21, $c, 9230, 'exec_dynquery_with_params')("could not open implicit cursor for query \"%s\": %s", querystr, SPI_result_code_string(SPI_result));
  }
  // Release transient data
  MemoryContextReset(stmt_mcontext);
  return portal;
}

/**
 * Return a formatted string with information about an expression's parameters,
 * or NULL if the expression does not take any parameters.
 * The result is in the eval_mcontext.
 */
export function format_expr_params(estate: PLpgSQL_execstate, expr: PLpgSQL_expr): Ptr {
  let paramno: number = 0;
  let dno: number = 0;
  let oldcontext: MemoryContextData = null;
  if (expr.paramnos === null) {
    return null;
  }
  oldcontext = MemoryContextSwitchTo(estate.eval_econtext.ecxt_per_tuple_memory);
  const paramstr = new StringInfoData();
  initStringInfo(paramstr);
  paramno = 0;
  dno = -1;
  while ((dno = bms_next_member(expr.paramnos, dno)) >= 0) {
    const paramdatum: Datum[] = [0];
    const paramtypeid = [0];
    const paramisnull = [false];
    const paramtypmod = [0];
    let curvar: PLpgSQL_var = null;
    curvar = estate.datums[dno] as any as PLpgSQL_var;
    exec_eval_datum(estate, curvar as any as PLpgSQL_datum, paramtypeid, paramtypmod, paramdatum, paramisnull);
    appendStringInfo(paramstr, "%s%s = ", paramno > 0 ? $(", ") : $(""), curvar.refname);
    if (paramisnull[0]) {
      appendStringInfoString(paramstr, $("NULL"));
    } else {
      appendStringInfoStringQuoted(paramstr, convert_value_to_string(estate, paramdatum[0], paramtypeid[0]), -1);
    }
    paramno++;
  }
  MemoryContextSwitchTo(oldcontext);
  return paramstr.data;
}

/**
 * Return a formatted string with information about the parameter values,
 * or NULL if there are no parameters.
 * The result is in the eval_mcontext.
 */
export function format_preparedparamsdata(estate: PLpgSQL_execstate, paramLI: ParamListInfoData): Ptr {
  let paramno: number = 0;
  let oldcontext: MemoryContextData = null;
  if (paramLI === null) {
    return null;
  }
  oldcontext = MemoryContextSwitchTo(estate.eval_econtext.ecxt_per_tuple_memory);
  const paramstr = new StringInfoData();
  initStringInfo(paramstr);
  for (paramno = 0; paramno < paramLI.numParams; paramno++) {
    const prm: ParamExternData = paramLI.params[paramno];
    // Note: for now, this is only used on ParamListInfos produced by
    // exec_eval_using_params(), so we don't worry about invoking the
    // paramFetch hook or skipping unused parameters.
    appendStringInfo(paramstr, "%s$%d = ", paramno > 0 ? $(", ") : $(""), paramno + 1);
    if (prm.isnull) {
      appendStringInfoString(paramstr, $("NULL"));
    } else {
      appendStringInfoStringQuoted(paramstr, convert_value_to_string(estate, prm.value, prm.ptype), -1);
    }
  }
  MemoryContextSwitchTo(oldcontext);
  return paramstr.data;
}
