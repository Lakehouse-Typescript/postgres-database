// utility.c
//   Contains functions which control the execution of the POSTGRES utility
//   commands.  At one time acted as an interface between the Lisp and C
//   systems.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/tcop/utility.c
import { heap_reloptions, transformRelOptions } from '../access/common/reloptions.ts';
import { CreateTupleDescCopy } from '../access/common/tupdesc.ts';
import { FinishPreparedTransaction } from '../access/transam/twophase.ts';
import { BeginTransactionBlock, CommandCounterIncrement, DefineSavepoint, EndTransactionBlock, IsInParallelMode, IsTransactionBlock, PrepareTransactionBlock, PreventInTransactionBlock, ReleaseSavepoint, RequireTransactionBlock, RollbackToSavepoint, UserAbortTransactionBlock, WarnNoTransactionBlock, XactReadOnly } from '../access/transam/xact.ts';
import { RecoveryInProgress } from '../access/transam/xlog.ts';
import { ExecAlterDefaultPrivilegesStmt, ExecuteGrantStmt } from '../catalog/aclchk.ts';
import { RangeVarGetRelidExtended } from '../catalog/namespace.ts';
import { InvalidObjectAddress } from '../catalog/objectaddress.ts';
import { find_all_inheritors } from '../catalog/pg_inherits.ts';
import { NewRelationCreateToastTable } from '../catalog/toasting.ts';
import { DefineAggregate } from '../commands/aggregatecmds.ts';
import { ExecAlterObjectDependsStmt, ExecAlterObjectSchemaStmt, ExecAlterOwnerStmt, ExecRenameStmt } from '../commands/alter.ts';
import { CreateAccessMethod } from '../commands/amcmds.ts';
import { Async_Listen, Async_Notify, Async_Unlisten, Async_UnlistenAll } from '../commands/async.ts';
import { AlterCollation, DefineCollation } from '../commands/collationcmds.ts';
import { CommentObject } from '../commands/comment.ts';
import { CreateConversionCommand } from '../commands/conversioncmds.ts';
import { DoCopy } from '../commands/copy.ts';
import { ExecCreateTableAs } from '../commands/createas.ts';
import { AlterDatabase, AlterDatabaseRefreshColl, AlterDatabaseSet, DropDatabase, createdb } from '../commands/dbcommands.ts';
import { defGetBoolean } from '../commands/define.ts';
import { DiscardCommand } from '../commands/discard.ts';
import { RemoveObjects } from '../commands/dropcmds.ts';
import { AlterEventTrigger, CreateEventTrigger, EventTriggerAlterTableEnd, EventTriggerAlterTableRelid, EventTriggerAlterTableStart, EventTriggerBeginCompleteQuery, EventTriggerCollectAlterDefPrivs, EventTriggerCollectSimpleCommand, EventTriggerDDLCommandEnd, EventTriggerDDLCommandStart, EventTriggerEndCompleteQuery, EventTriggerInhibitCommandCollection, EventTriggerSQLDrop, EventTriggerSupportsObjectType, EventTriggerUndoInhibitCommandCollection } from '../commands/event_trigger.ts';
import { ExplainQuery, ExplainResultDesc } from '../commands/explain.ts';
import { CreateExtension, ExecAlterExtensionContentsStmt, ExecAlterExtensionStmt } from '../commands/extension.ts';
import { AlterForeignDataWrapper, AlterForeignServer, AlterUserMapping, CreateForeignDataWrapper, CreateForeignServer, CreateForeignTable, CreateUserMapping, ImportForeignSchema, RemoveUserMapping } from '../commands/foreigncmds.ts';
import { AlterFunction, CallStmtResultDesc, CreateCast, CreateFunction, CreateTransform, ExecuteCallStmt, ExecuteDoStmt } from '../commands/functioncmds.ts';
import { DefineIndex, ExecReindex } from '../commands/indexcmds.ts';
import { LockTableCommand } from '../commands/lockcmds.ts';
import { ExecRefreshMatView } from '../commands/matview.ts';
import { AlterOpFamily, DefineOpClass, DefineOpFamily } from '../commands/opclasscmds.ts';
import { AlterOperator, DefineOperator } from '../commands/operatorcmds.ts';
import { AlterPolicy, CreatePolicy } from '../commands/policy.ts';
import { PerformCursorOpen, PerformPortalClose, PerformPortalFetch } from '../commands/portalcmds.ts';
import { DeallocateQuery, ExecuteQuery, FetchPreparedStatement, FetchPreparedStatementResultDesc, PrepareQuery } from '../commands/prepare.ts';
import { CreateProceduralLanguage } from '../commands/proclang.ts';
import { AlterPublication, CreatePublication } from '../commands/publicationcmds.ts';
import { ExecRepack } from '../commands/repack.ts';
import { CreateSchemaCommand } from '../commands/schemacmds.ts';
import { ExecSecLabelStmt } from '../commands/seclabel.ts';
import { AlterSequence, DefineSequence } from '../commands/sequence.ts';
import { AlterStatistics, CreateStatistics } from '../commands/statscmds.ts';
import { AlterSubscription, CreateSubscription, DropSubscription } from '../commands/subscriptioncmds.ts';
import { AlterTable, AlterTableGetLockLevel, AlterTableLookupRelation, AlterTableMoveAll, DefineRelation, ExecuteTruncate, RangeVarCallbackOwnsRelation, RemoveRelations } from '../commands/tablecmds.ts';
import { AlterTableSpaceOptions, CreateTableSpace, DropTableSpace } from '../commands/tablespace.ts';
import { AfterTriggerSetState, CreateTrigger } from '../commands/trigger.ts';
import { AlterTSConfiguration, AlterTSDictionary, DefineTSConfiguration, DefineTSDictionary, DefineTSParser, DefineTSTemplate } from '../commands/tsearchcmds.ts';
import { AlterDomainAddConstraint, AlterDomainDefault, AlterDomainDropConstraint, AlterDomainNotNull, AlterDomainValidateConstraint, AlterEnum, AlterType, DefineCompositeType, DefineDomain, DefineEnum, DefineRange, DefineType } from '../commands/typecmds.ts';
import { AlterRole, AlterRoleSet, CreateRole, DropOwnedObjects, DropRole, GrantRole, ReassignOwnedObjects } from '../commands/user.ts';
import { ExecVacuum } from '../commands/vacuum.ts';
import { DefineView } from '../commands/view.ts';
import { ExecWaitStmt, WaitStmtResultDesc } from '../commands/wait.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { list_concat, list_delete_first, list_free, list_make1_impl } from '../nodes/list.ts';
import { free_parsestate, make_parsestate } from '../parser/parse_node.ts';
import { expandTableLikeClause, transformCreateStmt, transformIndexStmt, transformStatsStmt } from '../parser/parse_utilcmd.ts';
import { ExecCheckpoint } from '../postmaster/checkpointer.ts';
import { DefineRule } from '../rewrite/rewriteDefine.ts';
import { closeAllVfds } from '../storage/file/fd.ts';
import { GetCommandTagName } from './cmdtag.ts';
import { None_Receiver } from './dest.ts';
import { get_rel_relkind } from '../utils/cache/lsyscache.ts';
import { errcode, errdetail, errmsg } from '../utils/error/elog.ts';
import { load_file } from '../utils/fmgr/dfmgr.ts';
import { InSecurityRestrictedOperation, MyBackendType } from '../utils/init/miscinit.ts';
import { AlterSystemSetConfigFile } from '../utils/misc/guc.ts';
import { ExecSetVariableStmt, GetPGVariable, GetPGVariableResultDesc, SetPGVariable } from '../utils/misc/guc_funcs.ts';
import { superuser } from '../utils/misc/superuser.ts';
import { GetPortalByName } from '../utils/mmgr/portalmem.ts';
import { RVR_MISSING_OK } from '../../include/catalog/namespace.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { RELKIND_FOREIGN_TABLE, RELKIND_MATVIEW, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_TOASTVALUE } from '../../include/catalog/pg_class_d.ts';
import { RECORDOID } from '../../include/catalog/pg_type_d.ts';
import { B_BACKEND, B_STANDALONE_BACKEND } from '../../include/miscadmin.ts';
import { LCS_FORKEYSHARE, LCS_FORNOKEYUPDATE, LCS_FORSHARE, LCS_FORUPDATE } from '../../include/nodes/lockoptions.ts';
import { CMD_DELETE, CMD_INSERT, CMD_MERGE, CMD_SELECT, CMD_UPDATE, CMD_UTILITY, T_AlterCollationStmt, T_AlterDatabaseRefreshCollStmt, T_AlterDatabaseSetStmt, T_AlterDatabaseStmt, T_AlterDefaultPrivilegesStmt, T_AlterDomainStmt, T_AlterEnumStmt, T_AlterEventTrigStmt, T_AlterExtensionContentsStmt, T_AlterExtensionStmt, T_AlterFdwStmt, T_AlterForeignServerStmt, T_AlterFunctionStmt, T_AlterObjectDependsStmt, T_AlterObjectSchemaStmt, T_AlterOpFamilyStmt, T_AlterOperatorStmt, T_AlterOwnerStmt, T_AlterPolicyStmt, T_AlterPublicationStmt, T_AlterRoleSetStmt, T_AlterRoleStmt, T_AlterSeqStmt, T_AlterStatsStmt, T_AlterSubscriptionStmt, T_AlterSystemStmt, T_AlterTSConfigurationStmt, T_AlterTSDictionaryStmt, T_AlterTableMoveAllStmt, T_AlterTableSpaceOptionsStmt, T_AlterTableStmt, T_AlterTypeStmt, T_AlterUserMappingStmt, T_CallStmt, T_CheckPointStmt, T_ClosePortalStmt, T_CommentStmt, T_CompositeTypeStmt, T_ConstraintsSetStmt, T_CopyStmt, T_CreateAmStmt, T_CreateCastStmt, T_CreateConversionStmt, T_CreateDomainStmt, T_CreateEnumStmt, T_CreateEventTrigStmt, T_CreateExtensionStmt, T_CreateFdwStmt, T_CreateForeignServerStmt, T_CreateForeignTableStmt, T_CreateFunctionStmt, T_CreateOpClassStmt, T_CreateOpFamilyStmt, T_CreatePLangStmt, T_CreatePolicyStmt, T_CreatePublicationStmt, T_CreateRangeStmt, T_CreateRoleStmt, T_CreateSchemaStmt, T_CreateSeqStmt, T_CreateStatsStmt, T_CreateStmt, T_CreateSubscriptionStmt, T_CreateTableAsStmt, T_CreateTableSpaceStmt, T_CreateTransformStmt, T_CreateTrigStmt, T_CreateUserMappingStmt, T_CreatedbStmt, T_DeallocateStmt, T_DeclareCursorStmt, T_DefineStmt, T_DeleteStmt, T_DiscardStmt, T_DoStmt, T_DropOwnedStmt, T_DropRoleStmt, T_DropStmt, T_DropSubscriptionStmt, T_DropTableSpaceStmt, T_DropUserMappingStmt, T_DropdbStmt, T_ExecuteStmt, T_ExplainStmt, T_FetchStmt, T_GrantRoleStmt, T_GrantStmt, T_ImportForeignSchemaStmt, T_IndexStmt, T_InsertStmt, T_List, T_ListenStmt, T_LoadStmt, T_LockStmt, T_MergeStmt, T_NotifyStmt, T_OidList, T_PLAssignStmt, T_PlannedStmt, T_PrepareStmt, T_Query, T_RangeVar, T_RawStmt, T_ReassignOwnedStmt, T_RefreshMatViewStmt, T_ReindexStmt, T_RenameStmt, T_RepackStmt, T_RuleStmt, T_SecLabelStmt, T_SelectStmt, T_TableLikeClause, T_TransactionStmt, T_TruncateStmt, T_UnlistenStmt, T_UpdateStmt, T_VacuumStmt, T_VariableSetStmt, T_VariableShowStmt, T_ViewStmt, T_WaitStmt } from '../../include/nodes/nodes.ts';
import { AD_AddConstraint, AD_AlterDefault, AD_DropConstraint, AD_DropNotNull, AD_SetNotNull, AD_ValidateConstraint, AT_DetachPartition, DISCARD_ALL, DISCARD_PLANS, DISCARD_SEQUENCES, DISCARD_TEMP, OBJECT_ACCESS_METHOD, OBJECT_AGGREGATE, OBJECT_ATTRIBUTE, OBJECT_CAST, OBJECT_COLLATION, OBJECT_COLUMN, OBJECT_CONVERSION, OBJECT_DATABASE, OBJECT_DOMAIN, OBJECT_DOMCONSTRAINT, OBJECT_EVENT_TRIGGER, OBJECT_EXTENSION, OBJECT_FDW, OBJECT_FOREIGN_SERVER, OBJECT_FOREIGN_TABLE, OBJECT_FUNCTION, OBJECT_INDEX, OBJECT_LANGUAGE, OBJECT_LARGEOBJECT, OBJECT_MATVIEW, OBJECT_OPCLASS, OBJECT_OPERATOR, OBJECT_OPFAMILY, OBJECT_POLICY, OBJECT_PROCEDURE, OBJECT_PUBLICATION, OBJECT_ROLE, OBJECT_ROUTINE, OBJECT_RULE, OBJECT_SCHEMA, OBJECT_SEQUENCE, OBJECT_STATISTIC_EXT, OBJECT_SUBSCRIPTION, OBJECT_TABCONSTRAINT, OBJECT_TABLE, OBJECT_TABLESPACE, OBJECT_TRANSFORM, OBJECT_TRIGGER, OBJECT_TSCONFIGURATION, OBJECT_TSDICTIONARY, OBJECT_TSPARSER, OBJECT_TSTEMPLATE, OBJECT_TYPE, OBJECT_VIEW, REPACK_COMMAND_CLUSTER, TRANS_STMT_BEGIN, TRANS_STMT_COMMIT, TRANS_STMT_COMMIT_PREPARED, TRANS_STMT_PREPARE, TRANS_STMT_RELEASE, TRANS_STMT_ROLLBACK, TRANS_STMT_ROLLBACK_PREPARED, TRANS_STMT_ROLLBACK_TO, TRANS_STMT_SAVEPOINT, TRANS_STMT_START, VAR_RESET, VAR_RESET_ALL, VAR_SET_CURRENT, VAR_SET_DEFAULT, VAR_SET_MULTI, VAR_SET_VALUE } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_make_oid_cell, list_make_ptr_cell, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { PLAN_STMT_INTERNAL, PlannedStmt } from '../../include/nodes/plannodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { RowExclusiveLock, ShareLock, ShareUpdateExclusiveLock } from '../../include/storage/lockdefs.ts';
import { CMDTAG_ALTER_AGGREGATE, CMDTAG_ALTER_CAST, CMDTAG_ALTER_COLLATION, CMDTAG_ALTER_CONVERSION, CMDTAG_ALTER_DATABASE, CMDTAG_ALTER_DEFAULT_PRIVILEGES, CMDTAG_ALTER_DOMAIN, CMDTAG_ALTER_EVENT_TRIGGER, CMDTAG_ALTER_EXTENSION, CMDTAG_ALTER_FOREIGN_DATA_WRAPPER, CMDTAG_ALTER_FOREIGN_TABLE, CMDTAG_ALTER_FUNCTION, CMDTAG_ALTER_INDEX, CMDTAG_ALTER_LANGUAGE, CMDTAG_ALTER_LARGE_OBJECT, CMDTAG_ALTER_MATERIALIZED_VIEW, CMDTAG_ALTER_OPERATOR, CMDTAG_ALTER_OPERATOR_CLASS, CMDTAG_ALTER_OPERATOR_FAMILY, CMDTAG_ALTER_POLICY, CMDTAG_ALTER_PROCEDURE, CMDTAG_ALTER_PUBLICATION, CMDTAG_ALTER_ROLE, CMDTAG_ALTER_ROUTINE, CMDTAG_ALTER_RULE, CMDTAG_ALTER_SCHEMA, CMDTAG_ALTER_SEQUENCE, CMDTAG_ALTER_SERVER, CMDTAG_ALTER_STATISTICS, CMDTAG_ALTER_SUBSCRIPTION, CMDTAG_ALTER_SYSTEM, CMDTAG_ALTER_TABLE, CMDTAG_ALTER_TABLESPACE, CMDTAG_ALTER_TEXT_SEARCH_CONFIGURATION, CMDTAG_ALTER_TEXT_SEARCH_DICTIONARY, CMDTAG_ALTER_TEXT_SEARCH_PARSER, CMDTAG_ALTER_TEXT_SEARCH_TEMPLATE, CMDTAG_ALTER_TRIGGER, CMDTAG_ALTER_TYPE, CMDTAG_ALTER_USER_MAPPING, CMDTAG_ALTER_VIEW, CMDTAG_ANALYZE, CMDTAG_BEGIN, CMDTAG_CALL, CMDTAG_CHECKPOINT, CMDTAG_CLOSE_CURSOR, CMDTAG_CLOSE_CURSOR_ALL, CMDTAG_CLUSTER, CMDTAG_COMMENT, CMDTAG_COMMIT, CMDTAG_COMMIT_PREPARED, CMDTAG_COPY, CMDTAG_CREATE_ACCESS_METHOD, CMDTAG_CREATE_AGGREGATE, CMDTAG_CREATE_CAST, CMDTAG_CREATE_COLLATION, CMDTAG_CREATE_CONVERSION, CMDTAG_CREATE_DATABASE, CMDTAG_CREATE_DOMAIN, CMDTAG_CREATE_EVENT_TRIGGER, CMDTAG_CREATE_EXTENSION, CMDTAG_CREATE_FOREIGN_DATA_WRAPPER, CMDTAG_CREATE_FOREIGN_TABLE, CMDTAG_CREATE_FUNCTION, CMDTAG_CREATE_INDEX, CMDTAG_CREATE_LANGUAGE, CMDTAG_CREATE_MATERIALIZED_VIEW, CMDTAG_CREATE_OPERATOR, CMDTAG_CREATE_OPERATOR_CLASS, CMDTAG_CREATE_OPERATOR_FAMILY, CMDTAG_CREATE_POLICY, CMDTAG_CREATE_PROCEDURE, CMDTAG_CREATE_PUBLICATION, CMDTAG_CREATE_ROLE, CMDTAG_CREATE_RULE, CMDTAG_CREATE_SCHEMA, CMDTAG_CREATE_SEQUENCE, CMDTAG_CREATE_SERVER, CMDTAG_CREATE_STATISTICS, CMDTAG_CREATE_SUBSCRIPTION, CMDTAG_CREATE_TABLE, CMDTAG_CREATE_TABLESPACE, CMDTAG_CREATE_TABLE_AS, CMDTAG_CREATE_TEXT_SEARCH_CONFIGURATION, CMDTAG_CREATE_TEXT_SEARCH_DICTIONARY, CMDTAG_CREATE_TEXT_SEARCH_PARSER, CMDTAG_CREATE_TEXT_SEARCH_TEMPLATE, CMDTAG_CREATE_TRANSFORM, CMDTAG_CREATE_TRIGGER, CMDTAG_CREATE_TYPE, CMDTAG_CREATE_USER_MAPPING, CMDTAG_CREATE_VIEW, CMDTAG_DEALLOCATE, CMDTAG_DEALLOCATE_ALL, CMDTAG_DECLARE_CURSOR, CMDTAG_DELETE, CMDTAG_DISCARD_ALL, CMDTAG_DISCARD_PLANS, CMDTAG_DISCARD_SEQUENCES, CMDTAG_DISCARD_TEMP, CMDTAG_DO, CMDTAG_DROP_ACCESS_METHOD, CMDTAG_DROP_AGGREGATE, CMDTAG_DROP_CAST, CMDTAG_DROP_COLLATION, CMDTAG_DROP_CONVERSION, CMDTAG_DROP_DATABASE, CMDTAG_DROP_DOMAIN, CMDTAG_DROP_EVENT_TRIGGER, CMDTAG_DROP_EXTENSION, CMDTAG_DROP_FOREIGN_DATA_WRAPPER, CMDTAG_DROP_FOREIGN_TABLE, CMDTAG_DROP_FUNCTION, CMDTAG_DROP_INDEX, CMDTAG_DROP_LANGUAGE, CMDTAG_DROP_MATERIALIZED_VIEW, CMDTAG_DROP_OPERATOR, CMDTAG_DROP_OPERATOR_CLASS, CMDTAG_DROP_OPERATOR_FAMILY, CMDTAG_DROP_OWNED, CMDTAG_DROP_POLICY, CMDTAG_DROP_PROCEDURE, CMDTAG_DROP_PUBLICATION, CMDTAG_DROP_ROLE, CMDTAG_DROP_ROUTINE, CMDTAG_DROP_RULE, CMDTAG_DROP_SCHEMA, CMDTAG_DROP_SEQUENCE, CMDTAG_DROP_SERVER, CMDTAG_DROP_STATISTICS, CMDTAG_DROP_SUBSCRIPTION, CMDTAG_DROP_TABLE, CMDTAG_DROP_TABLESPACE, CMDTAG_DROP_TEXT_SEARCH_CONFIGURATION, CMDTAG_DROP_TEXT_SEARCH_DICTIONARY, CMDTAG_DROP_TEXT_SEARCH_PARSER, CMDTAG_DROP_TEXT_SEARCH_TEMPLATE, CMDTAG_DROP_TRANSFORM, CMDTAG_DROP_TRIGGER, CMDTAG_DROP_TYPE, CMDTAG_DROP_USER_MAPPING, CMDTAG_DROP_VIEW, CMDTAG_EXECUTE, CMDTAG_EXPLAIN, CMDTAG_FETCH, CMDTAG_GRANT, CMDTAG_GRANT_ROLE, CMDTAG_IMPORT_FOREIGN_SCHEMA, CMDTAG_INSERT, CMDTAG_LISTEN, CMDTAG_LOAD, CMDTAG_LOCK_TABLE, CMDTAG_MERGE, CMDTAG_MOVE, CMDTAG_NOTIFY, CMDTAG_PREPARE, CMDTAG_PREPARE_TRANSACTION, CMDTAG_REASSIGN_OWNED, CMDTAG_REFRESH_MATERIALIZED_VIEW, CMDTAG_REINDEX, CMDTAG_RELEASE, CMDTAG_REPACK, CMDTAG_RESET, CMDTAG_REVOKE, CMDTAG_REVOKE_ROLE, CMDTAG_ROLLBACK, CMDTAG_ROLLBACK_PREPARED, CMDTAG_SAVEPOINT, CMDTAG_SECURITY_LABEL, CMDTAG_SELECT, CMDTAG_SELECT_FOR_KEY_SHARE, CMDTAG_SELECT_FOR_NO_KEY_UPDATE, CMDTAG_SELECT_FOR_SHARE, CMDTAG_SELECT_FOR_UPDATE, CMDTAG_SELECT_INTO, CMDTAG_SET, CMDTAG_SET_CONSTRAINTS, CMDTAG_SHOW, CMDTAG_START_TRANSACTION, CMDTAG_TRUNCATE_TABLE, CMDTAG_UNKNOWN, CMDTAG_UNLISTEN, CMDTAG_UPDATE, CMDTAG_VACUUM, CMDTAG_WAIT } from '../../include/tcop/cmdtag.ts';
import { SetQueryCompletion } from '../../include/tcop/cmdtag.inline.ts';
import { LOGSTMT_ALL, LOGSTMT_DDL, LOGSTMT_MOD } from '../../include/tcop/tcopprot.ts';
import { AlterTableUtilityContext, COMMAND_IS_NOT_READ_ONLY, COMMAND_IS_STRICTLY_READ_ONLY, COMMAND_OK_IN_PARALLEL_MODE, COMMAND_OK_IN_READ_ONLY_TXN, COMMAND_OK_IN_RECOVERY, PROCESS_UTILITY_QUERY_NONATOMIC, PROCESS_UTILITY_SUBCOMMAND, PROCESS_UTILITY_TOPLEVEL } from '../../include/tcop/utility.ts';
import { $, Arr, Datum, Ptr, assignAs, cloneAs, makeNode } from '../../runtime/c.ts';
import { elog, ereport, finallyError, tryStart } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { check_stack_depth } from '../../runtime/sys.ts';
import type { QueryEnvironment } from '../utils/misc/queryenvironment.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { PreparedStatement } from '../../include/commands/prepare.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ParamListInfoData } from '../../include/nodes/params.ts';
import type { AlterCollationStmt, AlterDatabaseRefreshCollStmt, AlterDatabaseSetStmt, AlterDatabaseStmt, AlterDefaultPrivilegesStmt, AlterDomainStmt, AlterEnumStmt, AlterEventTrigStmt, AlterExtensionContentsStmt, AlterExtensionStmt, AlterFdwStmt, AlterForeignServerStmt, AlterFunctionStmt, AlterObjectDependsStmt, AlterObjectSchemaStmt, AlterOpFamilyStmt, AlterOperatorStmt, AlterOwnerStmt, AlterPolicyStmt, AlterPublicationStmt, AlterRoleSetStmt, AlterRoleStmt, AlterSeqStmt, AlterStatsStmt, AlterSubscriptionStmt, AlterSystemStmt, AlterTSConfigurationStmt, AlterTSDictionaryStmt, AlterTableCmd, AlterTableMoveAllStmt, AlterTableSpaceOptionsStmt, AlterTableStmt, AlterTypeStmt, AlterUserMappingStmt, CallStmt, CheckPointStmt, ClosePortalStmt, CommentStmt, CompositeTypeStmt, ConstraintsSetStmt, CopyStmt, CreateAmStmt, CreateCastStmt, CreateConversionStmt, CreateDomainStmt, CreateEnumStmt, CreateEventTrigStmt, CreateExtensionStmt, CreateFdwStmt, CreateForeignServerStmt, CreateForeignTableStmt, CreateFunctionStmt, CreateOpClassStmt, CreateOpFamilyStmt, CreatePLangStmt, CreatePolicyStmt, CreatePublicationStmt, CreateRangeStmt, CreateRoleStmt, CreateSchemaStmt, CreateSeqStmt, CreateStatsStmt, CreateStmt, CreateSubscriptionStmt, CreateTableAsStmt, CreateTableSpaceStmt, CreateTransformStmt, CreateTrigStmt, CreateUserMappingStmt, CreatedbStmt, DeallocateStmt, DeclareCursorStmt, DefElem, DefineStmt, DiscardStmt, DoStmt, DropOwnedStmt, DropRoleStmt, DropStmt, DropSubscriptionStmt, DropTableSpaceStmt, DropUserMappingStmt, DropdbStmt, ExecuteStmt, ExplainStmt, FetchStmt, GrantRoleStmt, GrantStmt, ImportForeignSchemaStmt, IndexStmt, ListenStmt, LoadStmt, LockStmt, NotifyStmt, ObjectType, PartitionCmd, PrepareStmt, Query, RawStmt, ReassignOwnedStmt, RefreshMatViewStmt, ReindexStmt, RenameStmt, RepackStmt, RuleStmt, SecLabelStmt, SelectStmt, TableLikeClause, TransactionStmt, TruncateStmt, UnlistenStmt, VacuumStmt, VariableSetStmt, VariableShowStmt, ViewStmt, WaitStmt } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { RangeVar } from '../../include/nodes/primnodes.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { LOCKMODE } from '../../include/storage/lockdefs.ts';
import type { CommandTag, QueryCompletion } from '../../include/tcop/cmdtag.ts';
import type { DestReceiver } from '../../include/tcop/dest.ts';
import type { LogStmtLevel } from '../../include/tcop/tcopprot.ts';
import type { ProcessUtilityContext, ProcessUtility_hook_type } from '../../include/tcop/utility.ts';
import type { PortalData } from '../../include/utils/portal.ts';

/** For error reports. */
const $c = 'utility.c';

// Hook for plugins to get control in ProcessUtility()
export let ProcessUtility_hook: ProcessUtility_hook_type = null;
export function set_ProcessUtility_hook(v: ProcessUtility_hook_type): ProcessUtility_hook_type { return (ProcessUtility_hook = v); }

// local function declarations

/**
 * CommandIsReadOnly: is an executable query read-only?
 *
 * This is a much stricter test than we apply for XactReadOnly mode;
 * the query must be *in truth* read-only, because the caller wishes
 * not to do CommandCounterIncrement for it.
 *
 * Note: currently no need to support raw or analyzed queries here
 */
export function CommandIsReadOnly(pstmt: PlannedStmt): boolean {
  switch (pstmt.commandType) {
    case CMD_SELECT:
      if (pstmt.rowMarks !== null) {
        return false; // SELECT FOR [KEY] UPDATE/SHARE
      } else if (pstmt.hasModifyingCTE) {
        return false; // data-modifying CTE
      } else {
        return true;
      }
    case CMD_UPDATE:
    case CMD_INSERT:
    case CMD_DELETE:
    case CMD_MERGE:
      return false;
    case CMD_UTILITY:
      // For now, treat all utility commands as read/write
      return false;
    default:
      elog(19, $c, 116, 'CommandIsReadOnly')?.("unrecognized commandType: %d", pstmt.commandType | 0);
      break;
  }
  return false;
}

/**
 * Determine the degree to which a utility command is read only.
 *
 * Note the definitions of the relevant flags in src/include/tcop/utility.h.
 */
export function ClassifyUtilityCommandAsReadOnly(parsetree: Node): number {
  switch (parsetree.type) {
    case T_AlterCollationStmt:
    case T_AlterDatabaseRefreshCollStmt:
    case T_AlterDatabaseSetStmt:
    case T_AlterDatabaseStmt:
    case T_AlterDefaultPrivilegesStmt:
    case T_AlterDomainStmt:
    case T_AlterEnumStmt:
    case T_AlterEventTrigStmt:
    case T_AlterExtensionContentsStmt:
    case T_AlterExtensionStmt:
    case T_AlterFdwStmt:
    case T_AlterForeignServerStmt:
    case T_AlterFunctionStmt:
    case T_AlterObjectDependsStmt:
    case T_AlterObjectSchemaStmt:
    case T_AlterOpFamilyStmt:
    case T_AlterOperatorStmt:
    case T_AlterOwnerStmt:
    case T_AlterPolicyStmt:
    case T_AlterPublicationStmt:
    case T_AlterRoleSetStmt:
    case T_AlterRoleStmt:
    case T_AlterSeqStmt:
    case T_AlterStatsStmt:
    case T_AlterSubscriptionStmt:
    case T_AlterTSConfigurationStmt:
    case T_AlterTSDictionaryStmt:
    case T_AlterTableMoveAllStmt:
    case T_AlterTableSpaceOptionsStmt:
    case T_AlterTableStmt:
    case T_AlterTypeStmt:
    case T_AlterUserMappingStmt:
    case T_CommentStmt:
    case T_CompositeTypeStmt:
    case T_CreateAmStmt:
    case T_CreateCastStmt:
    case T_CreateConversionStmt:
    case T_CreateDomainStmt:
    case T_CreateEnumStmt:
    case T_CreateEventTrigStmt:
    case T_CreateExtensionStmt:
    case T_CreateFdwStmt:
    case T_CreateForeignServerStmt:
    case T_CreateForeignTableStmt:
    case T_CreateFunctionStmt:
    case T_CreateOpClassStmt:
    case T_CreateOpFamilyStmt:
    case T_CreatePLangStmt:
    case T_CreatePolicyStmt:
    case T_CreatePublicationStmt:
    case T_CreateRangeStmt:
    case T_CreateRoleStmt:
    case T_CreateSchemaStmt:
    case T_CreateSeqStmt:
    case T_CreateStatsStmt:
    case T_CreateStmt:
    case T_CreateSubscriptionStmt:
    case T_CreateTableAsStmt:
    case T_CreateTableSpaceStmt:
    case T_CreateTransformStmt:
    case T_CreateTrigStmt:
    case T_CreateUserMappingStmt:
    case T_CreatedbStmt:
    case T_DefineStmt:
    case T_DropOwnedStmt:
    case T_DropRoleStmt:
    case T_DropStmt:
    case T_DropSubscriptionStmt:
    case T_DropTableSpaceStmt:
    case T_DropUserMappingStmt:
    case T_DropdbStmt:
    case T_GrantRoleStmt:
    case T_GrantStmt:
    case T_ImportForeignSchemaStmt:
    case T_IndexStmt:
    case T_ReassignOwnedStmt:
    case T_RefreshMatViewStmt:
    case T_RenameStmt:
    case T_RuleStmt:
    case T_SecLabelStmt:
    case T_TruncateStmt:
    case T_ViewStmt:
      {
        // DDL is not read-only, and neither is TRUNCATE.
        return COMMAND_IS_NOT_READ_ONLY;
      }
    case T_AlterSystemStmt:
      {
        // Surprisingly, ALTER SYSTEM meets all our definitions of
        // read-only: it changes nothing that affects the output of
        // pg_dump, it doesn't write WAL or imperil the application of
        // future WAL, and it doesn't depend on any state that needs
        // to be synchronized with parallel workers.
        //
        // So, despite the fact that it writes to a file, it's read
        // only!
        return COMMAND_IS_STRICTLY_READ_ONLY;
      }
    case T_CallStmt:
    case T_DoStmt:
      {
        // Commands inside the DO block or the called procedure might
        // not be read only, but they'll be checked separately when we
        // try to execute them.  Here we only need to worry about the
        // DO or CALL command itself.
        return COMMAND_IS_STRICTLY_READ_ONLY;
      }
    case T_CheckPointStmt:
      {
        // You might think that this should not be permitted in
        // recovery, but we interpret a CHECKPOINT command during
        // recovery as a request for a restartpoint instead. We allow
        // this since it can be a useful way of reducing switchover
        // time when using various forms of replication.
        return COMMAND_IS_STRICTLY_READ_ONLY;
      }
    case T_ClosePortalStmt:
    case T_ConstraintsSetStmt:
    case T_DeallocateStmt:
    case T_DeclareCursorStmt:
    case T_DiscardStmt:
    case T_ExecuteStmt:
    case T_FetchStmt:
    case T_LoadStmt:
    case T_PrepareStmt:
    case T_UnlistenStmt:
    case T_VariableSetStmt:
    case T_WaitStmt:
      {
        // These modify only backend-local state, so they're OK to run
        // in a read-only transaction or on a standby. However, they
        // are disallowed in parallel mode, because they either rely
        // upon or modify backend-local state that might not be
        // synchronized among cooperating backends.
        return COMMAND_OK_IN_RECOVERY | COMMAND_OK_IN_READ_ONLY_TXN;
      }
    case T_ReindexStmt:
    case T_VacuumStmt:
    case T_RepackStmt:
      {
        // These commands write WAL, so they're not strictly
        // read-only, and running them in parallel workers isn't
        // supported.
        //
        // However, they don't change the database state in a way that
        // would affect pg_dump output, so it's fine to run them in a
        // read-only transaction. (REPACK/CLUSTER might change the
        // order of rows on disk, which could affect the ordering of
        // pg_dump output, but that's not semantically significant.)
        return COMMAND_OK_IN_READ_ONLY_TXN;
      }
    case T_CopyStmt:
      {
        const stmt: CopyStmt = parsetree as any as CopyStmt;
        // You might think that COPY FROM is not at all read only, but
        // it's OK to copy into a temporary table, because that
        // wouldn't change the output of pg_dump.  If the target table
        // turns out to be non-temporary, DoCopy itself will call
        // PreventCommandIfReadOnly.
        if (stmt.is_from) {
          return COMMAND_OK_IN_READ_ONLY_TXN;
        } else {
          return COMMAND_IS_STRICTLY_READ_ONLY;
        }
      }
    case T_ExplainStmt:
    case T_VariableShowStmt:
      {
        // These commands don't modify any data and are safe to run in
        // a parallel worker.
        return COMMAND_IS_STRICTLY_READ_ONLY;
      }
    case T_ListenStmt:
    case T_NotifyStmt:
      {
        // NOTIFY requires an XID assignment, so it can't be permitted
        // on a standby. Perhaps LISTEN could, since without NOTIFY it
        // would be OK to just do nothing, at least until promotion,
        // but we currently prohibit it lest the user get the wrong
        // idea.
        //
        // (We do allow T_UnlistenStmt on a standby, though, because
        // it's a no-op.)
        return COMMAND_OK_IN_READ_ONLY_TXN;
      }
    case T_LockStmt:
      {
        const stmt: LockStmt = parsetree as any as LockStmt;
        // Only weaker locker modes are allowed during recovery. The
        // restrictions here must match those in
        // LockAcquireExtended().
        if (stmt.mode > RowExclusiveLock) {
          return COMMAND_OK_IN_READ_ONLY_TXN;
        } else {
          return COMMAND_IS_STRICTLY_READ_ONLY;
        }
      }
    case T_TransactionStmt:
      {
        const stmt: TransactionStmt = parsetree as any as TransactionStmt;
        // PREPARE, COMMIT PREPARED, and ROLLBACK PREPARED all write
        // WAL, so they're not read-only in the strict sense; but the
        // first and third do not change pg_dump output, so they're OK
        // in a read-only transactions.
        //
        // We also consider COMMIT PREPARED to be OK in a read-only
        // transaction environment, by way of exception.
        switch (stmt.kind) {
          case TRANS_STMT_BEGIN:
          case TRANS_STMT_START:
          case TRANS_STMT_COMMIT:
          case TRANS_STMT_ROLLBACK:
          case TRANS_STMT_SAVEPOINT:
          case TRANS_STMT_RELEASE:
          case TRANS_STMT_ROLLBACK_TO:
            return COMMAND_IS_STRICTLY_READ_ONLY;
          case TRANS_STMT_PREPARE:
          case TRANS_STMT_COMMIT_PREPARED:
          case TRANS_STMT_ROLLBACK_PREPARED:
            return COMMAND_OK_IN_READ_ONLY_TXN;
        }
        throw elog(21, $c, 387, 'ClassifyUtilityCommandAsReadOnly')("unrecognized TransactionStmtKind: %d", stmt.kind | 0);
        return 0; // silence stupider compilers
      }
    default:
      throw elog(21, $c, 393, 'ClassifyUtilityCommandAsReadOnly')("unrecognized node type: %d", parsetree.type | 0);
      return 0; // silence stupider compilers
  }
}

/**
 * PreventCommandIfReadOnly: throw error if XactReadOnly
 *
 * This is useful partly to ensure consistency of the error message wording;
 * some callers have checked XactReadOnly for themselves.
 */
export function PreventCommandIfReadOnly(cmdname: Ptr): void {
  if (XactReadOnly) {
    throw ereport(21, $c, 409, 'PreventCommandIfReadOnly')(errcode(100663618), errmsg("cannot execute %s in a read-only transaction", cmdname));
  }
  // translator: %s is name of a SQL command, eg CREATE
}

/**
 * PreventCommandIfParallelMode: throw error if current (sub)transaction is
 * in parallel mode.
 *
 * This is useful partly to ensure consistency of the error message wording;
 * some callers have checked IsInParallelMode() for themselves.
 */
export function PreventCommandIfParallelMode(cmdname: Ptr): void {
  if (IsInParallelMode()) {
    throw ereport(21, $c, 427, 'PreventCommandIfParallelMode')(errcode(322), errmsg("cannot execute %s during a parallel operation", cmdname));
  }
  // translator: %s is name of a SQL command, eg CREATE
}

/**
 * PreventCommandDuringRecovery: throw error if RecoveryInProgress
 *
 * The majority of operations that are unsafe in a Hot Standby
 * will be rejected by XactReadOnly tests.  However there are a few
 * commands that are allowed in "read-only" xacts but cannot be allowed
 * in Hot Standby mode.  Those commands should call this function.
 */
export function PreventCommandDuringRecovery(cmdname: Ptr): void {
  if (RecoveryInProgress()) {
    throw ereport(21, $c, 446, 'PreventCommandDuringRecovery')(errcode(100663618), errmsg("cannot execute %s during recovery", cmdname));
  }
  // translator: %s is name of a SQL command, eg CREATE
}

/**
 * CheckRestrictedOperation: throw error for hazardous command if we're
 * inside a security restriction context.
 *
 * This is needed to protect session-local state for which there is not any
 * better-defined protection mechanism, such as ownership.
 */
export function CheckRestrictedOperation(cmdname: Ptr): void {
  if (InSecurityRestrictedOperation()) {
    throw ereport(21, $c, 464, 'CheckRestrictedOperation')(errcode(16797828), errmsg("cannot execute %s within security-restricted operation", cmdname));
  }
  // translator: %s is name of a SQL command, eg PREPARE
}

/**
 * ProcessUtility
 *   general utility function invoker
 *
 * pstmt: PlannedStmt wrapper for the utility statement
 * queryString: original source text of command
 * readOnlyTree: if true, pstmt's node tree must not be modified
 * context: identifies source of statement (toplevel client command,
 *   non-toplevel client command, subcommand of a larger utility command)
 * params: parameters to use during execution
 * queryEnv: environment for parse through execution (e.g., ephemeral named
 *   tables like trigger transition tables).  May be NULL.
 * dest: where to send results
 * qc: where to store command completion status data.  May be NULL,
 *   but if not, then caller must have initialized it.
 *
 * Caller MUST supply a queryString; it is not allowed (anymore) to pass NULL.
 * If you really don't have source text, you can pass a constant string,
 * perhaps "(query not available)".
 *
 * Note for users of ProcessUtility_hook: the same queryString may be passed
 * to multiple invocations of ProcessUtility when processing a query string
 * containing multiple semicolon-separated statements.  One should use
 * pstmt->stmt_location and pstmt->stmt_len to identify the substring
 * containing the current statement.  Keep in mind also that some utility
 * statements (e.g., CREATE SCHEMA) will recurse to ProcessUtility to process
 * sub-statements, often passing down the same queryString, stmt_location,
 * and stmt_len that were given for the whole statement.
 */
export function ProcessUtility(pstmt: PlannedStmt, queryString: Ptr, readOnlyTree: boolean, context: ProcessUtilityContext, params: ParamListInfoData, queryEnv: QueryEnvironment, dest: DestReceiver, qc: QueryCompletion): void {
  // required as of 8.4
  // We provide a function hook variable that lets loadable plugins get
  // control when ProcessUtility is called.  Such a plugin would normally
  // call standard_ProcessUtility().
  if (ProcessUtility_hook) {
    ProcessUtility_hook(pstmt, queryString, readOnlyTree, context, params, queryEnv, dest, qc);
  } else {
    standard_ProcessUtility(pstmt, queryString, readOnlyTree, context, params, queryEnv, dest, qc);
  }
}

/**
 * standard_ProcessUtility itself deals only with utility commands for
 * which we do not provide event trigger support.  Commands that do have
 * such support are passed down to ProcessUtilitySlow, which contains the
 * necessary infrastructure for such triggers.
 *
 * This division is not just for performance: it's critical that the
 * event trigger code not be invoked when doing START TRANSACTION for
 * example, because we might need to refresh the event trigger cache,
 * which requires being in a valid transaction.
 *
 * When adding or moving utility commands, check that the documentation in
 * event-trigger.sgml is kept up to date.
 */
export function standard_ProcessUtility(pstmt: PlannedStmt, queryString: Ptr, readOnlyTree: boolean, context: ProcessUtilityContext, params: ParamListInfoData, queryEnv: QueryEnvironment, dest: DestReceiver, qc: QueryCompletion): void {
  let parsetree: Node = null;
  const isTopLevel: boolean = context === PROCESS_UTILITY_TOPLEVEL;
  const isAtomicContext: boolean = !(context === PROCESS_UTILITY_TOPLEVEL || context === PROCESS_UTILITY_QUERY_NONATOMIC) || IsTransactionBlock();
  let pstate: ParseState = null;
  let readonly_flags: number = 0;
  // This can recurse, so check for excessive recursion
  check_stack_depth();
  // If the given node tree is read-only, make a copy to ensure that parse
  // transformations don't damage the original tree.  This could be
  // refactored to avoid making unnecessary copies in more cases, but it's
  // not clear that it's worth a great deal of trouble over.  Statements
  // that are complex enough to be expensive to copy are exactly the ones
  // we'd need to copy, so that only marginal savings seem possible.
  if (readOnlyTree) {
    pstmt = copyObjectImpl(pstmt);
  }
  parsetree = pstmt.utilityStmt;
  // Prohibit read/write commands in read-only states.
  readonly_flags = ClassifyUtilityCommandAsReadOnly(parsetree);
  if (readonly_flags !== COMMAND_IS_STRICTLY_READ_ONLY && (XactReadOnly || IsInParallelMode())) {
    const commandtag: CommandTag = CreateCommandTag(parsetree);
    if ((readonly_flags & COMMAND_OK_IN_READ_ONLY_TXN) === 0) {
      PreventCommandIfReadOnly(GetCommandTagName(commandtag));
    }
    if ((readonly_flags & COMMAND_OK_IN_PARALLEL_MODE) === 0) {
      PreventCommandIfParallelMode(GetCommandTagName(commandtag));
    }
    if ((readonly_flags & COMMAND_OK_IN_RECOVERY) === 0) {
      PreventCommandDuringRecovery(GetCommandTagName(commandtag));
    }
  }
  pstate = make_parsestate(null);
  pstate.p_sourcetext = queryString;
  pstate.p_queryEnv = queryEnv;
  switch (parsetree.type) {
    // ******************** transactions ********************
    case T_TransactionStmt:
      {
        const stmt: TransactionStmt = parsetree as any as TransactionStmt;
        switch (stmt.kind) {
          // START TRANSACTION, as defined by SQL99: Identical
          // to BEGIN.  Same code for both.
          case TRANS_STMT_BEGIN:
          case TRANS_STMT_START:
            {
              let lc: ListCell = null;
              BeginTransactionBlock();
              for (let lc__state = { l: stmt.options, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
                const item: DefElem = lc.ptr_value;
                if (strcmp(item.defname, $("transaction_isolation")) === 0) {
                  SetPGVariable($("transaction_isolation"), list_make1_impl(T_List, list_make_ptr_cell(item.arg)), true);
                } else if (strcmp(item.defname, $("transaction_read_only")) === 0) {
                  SetPGVariable($("transaction_read_only"), list_make1_impl(T_List, list_make_ptr_cell(item.arg)), true);
                } else if (strcmp(item.defname, $("transaction_deferrable")) === 0) {
                  SetPGVariable($("transaction_deferrable"), list_make1_impl(T_List, list_make_ptr_cell(item.arg)), true);
                }
              }
            }
            break;
          case TRANS_STMT_COMMIT:
            if (!EndTransactionBlock(stmt.chain)) {
              // report unsuccessful commit in qc
              if (qc) {
                SetQueryCompletion(qc, CMDTAG_ROLLBACK, 0n);
              }
            }
            break;
          case TRANS_STMT_PREPARE:
            if (!PrepareTransactionBlock(stmt.gid)) {
              // report unsuccessful commit in qc
              if (qc) {
                SetQueryCompletion(qc, CMDTAG_ROLLBACK, 0n);
              }
            }
            break;
          case TRANS_STMT_COMMIT_PREPARED:
            PreventInTransactionBlock(isTopLevel, $("COMMIT PREPARED"));
            FinishPreparedTransaction(stmt.gid, true);
            break;
          case TRANS_STMT_ROLLBACK_PREPARED:
            PreventInTransactionBlock(isTopLevel, $("ROLLBACK PREPARED"));
            FinishPreparedTransaction(stmt.gid, false);
            break;
          case TRANS_STMT_ROLLBACK:
            UserAbortTransactionBlock(stmt.chain);
            break;
          case TRANS_STMT_SAVEPOINT:
            RequireTransactionBlock(isTopLevel, $("SAVEPOINT"));
            DefineSavepoint(stmt.savepoint_name);
            break;
          case TRANS_STMT_RELEASE:
            RequireTransactionBlock(isTopLevel, $("RELEASE SAVEPOINT"));
            ReleaseSavepoint(stmt.savepoint_name);
            break;
          case TRANS_STMT_ROLLBACK_TO:
            RequireTransactionBlock(isTopLevel, $("ROLLBACK TO SAVEPOINT"));
            RollbackToSavepoint(stmt.savepoint_name);
            // CommitTransactionCommand is in charge of
            // re-defining the savepoint again
            break;
        }
      }
      break;
    // Portal (cursor) manipulation
    case T_DeclareCursorStmt:
      PerformCursorOpen(pstate, parsetree as any as DeclareCursorStmt, params, isTopLevel);
      break;
    case T_ClosePortalStmt:
      {
        const stmt: ClosePortalStmt = parsetree as any as ClosePortalStmt;
        CheckRestrictedOperation($("CLOSE"));
        PerformPortalClose(stmt.portalname);
      }
      break;
    case T_FetchStmt:
      PerformPortalFetch(parsetree as any as FetchStmt, dest, qc);
      break;
    case T_DoStmt:
      ExecuteDoStmt(pstate, parsetree as any as DoStmt, isAtomicContext);
      break;
    case T_CreateTableSpaceStmt:
      // no event triggers for global objects
      PreventInTransactionBlock(isTopLevel, $("CREATE TABLESPACE"));
      CreateTableSpace(parsetree as any as CreateTableSpaceStmt);
      break;
    case T_DropTableSpaceStmt:
      // no event triggers for global objects
      PreventInTransactionBlock(isTopLevel, $("DROP TABLESPACE"));
      DropTableSpace(parsetree as any as DropTableSpaceStmt);
      break;
    case T_AlterTableSpaceOptionsStmt:
      // no event triggers for global objects
      AlterTableSpaceOptions(parsetree as any as AlterTableSpaceOptionsStmt);
      break;
    case T_TruncateStmt:
      ExecuteTruncate(parsetree as any as TruncateStmt);
      break;
    case T_CopyStmt:
      {
        const processed = [0n];
        DoCopy(pstate, parsetree as any as CopyStmt, pstmt.stmt_location, pstmt.stmt_len, processed);
        if (qc) {
          SetQueryCompletion(qc, CMDTAG_COPY, processed[0]);
        }
      }
      break;
    case T_PrepareStmt:
      CheckRestrictedOperation($("PREPARE"));
      PrepareQuery(pstate, parsetree as any as PrepareStmt, pstmt.stmt_location, pstmt.stmt_len);
      break;
    case T_ExecuteStmt:
      ExecuteQuery(pstate, parsetree as any as ExecuteStmt, null, params, dest, qc);
      break;
    case T_DeallocateStmt:
      CheckRestrictedOperation($("DEALLOCATE"));
      DeallocateQuery(parsetree as any as DeallocateStmt);
      break;
    case T_GrantRoleStmt:
      // no event triggers for global objects
      GrantRole(pstate, parsetree as any as GrantRoleStmt);
      break;
    case T_CreatedbStmt:
      // no event triggers for global objects
      PreventInTransactionBlock(isTopLevel, $("CREATE DATABASE"));
      createdb(pstate, parsetree as any as CreatedbStmt);
      break;
    case T_AlterDatabaseStmt:
      // no event triggers for global objects
      AlterDatabase(pstate, parsetree as any as AlterDatabaseStmt, isTopLevel);
      break;
    case T_AlterDatabaseRefreshCollStmt:
      // no event triggers for global objects
      AlterDatabaseRefreshColl(parsetree as any as AlterDatabaseRefreshCollStmt);
      break;
    case T_AlterDatabaseSetStmt:
      // no event triggers for global objects
      AlterDatabaseSet(parsetree as any as AlterDatabaseSetStmt);
      break;
    case T_DropdbStmt:
      // no event triggers for global objects
      PreventInTransactionBlock(isTopLevel, $("DROP DATABASE"));
      DropDatabase(pstate, parsetree as any as DropdbStmt);
      break;
    // Query-level asynchronous notification
    case T_NotifyStmt:
      {
        const stmt: NotifyStmt = parsetree as any as NotifyStmt;
        Async_Notify(stmt.conditionname, stmt.payload);
      }
      break;
    case T_ListenStmt:
      {
        const stmt: ListenStmt = parsetree as any as ListenStmt;
        CheckRestrictedOperation($("LISTEN"));
        // We don't allow LISTEN in background processes, as there is
        // no mechanism for them to collect NOTIFY messages, so they'd
        // just block cleanout of the async SLRU indefinitely.
        // (Authors of custom background workers could bypass this
        // restriction by calling Async_Listen directly, but then it's
        // on them to provide some mechanism to process the message
        // queue.)  Note there seems no reason to forbid UNLISTEN.
        if (MyBackendType !== B_BACKEND && MyBackendType !== B_STANDALONE_BACKEND) {
          throw ereport(21, $c, 823, 'standard_ProcessUtility')(errcode(1088), errmsg("cannot execute %s within a background process", "LISTEN"));
        }
        // translator: %s is name of a SQL command, eg LISTEN
        Async_Listen(stmt.conditionname);
      }
      break;
    case T_UnlistenStmt:
      {
        const stmt: UnlistenStmt = parsetree as any as UnlistenStmt;
        CheckRestrictedOperation($("UNLISTEN"));
        if (stmt.conditionname) {
          Async_Unlisten(stmt.conditionname);
        } else {
          Async_UnlistenAll();
        }
      }
      break;
    case T_LoadStmt:
      {
        const stmt: LoadStmt = parsetree as any as LoadStmt;
        closeAllVfds(); // probably not necessary...
        // Allowed names are restricted if you're not superuser
        load_file(stmt.filename, !superuser());
      }
      break;
    case T_CallStmt:
      ExecuteCallStmt(parsetree as any as CallStmt, params, isAtomicContext, dest);
      break;
    case T_VacuumStmt:
      ExecVacuum(pstate, parsetree as any as VacuumStmt, isTopLevel);
      break;
    case T_RepackStmt:
      ExecRepack(pstate, parsetree as any as RepackStmt, isTopLevel);
      break;
    case T_ExplainStmt:
      ExplainQuery(pstate, parsetree as any as ExplainStmt, params, dest);
      break;
    case T_AlterSystemStmt:
      PreventInTransactionBlock(isTopLevel, $("ALTER SYSTEM"));
      AlterSystemSetConfigFile(parsetree as any as AlterSystemStmt);
      break;
    case T_VariableSetStmt:
      ExecSetVariableStmt(parsetree as any as VariableSetStmt, isTopLevel);
      break;
    case T_VariableShowStmt:
      {
        const n: VariableShowStmt = parsetree as any as VariableShowStmt;
        GetPGVariable(n.name, dest);
      }
      break;
    case T_DiscardStmt:
      // should we allow DISCARD PLANS?
      CheckRestrictedOperation($("DISCARD"));
      DiscardCommand(parsetree as any as DiscardStmt, isTopLevel);
      break;
    case T_CreateEventTrigStmt:
      // no event triggers on event triggers
      CreateEventTrigger(parsetree as any as CreateEventTrigStmt);
      break;
    case T_AlterEventTrigStmt:
      // no event triggers on event triggers
      AlterEventTrigger(parsetree as any as AlterEventTrigStmt);
      break;
    // ******************************** ROLE statements ****
    case T_CreateRoleStmt:
      // no event triggers for global objects
      CreateRole(pstate, parsetree as any as CreateRoleStmt);
      break;
    case T_AlterRoleStmt:
      // no event triggers for global objects
      AlterRole(pstate, parsetree as any as AlterRoleStmt);
      break;
    case T_AlterRoleSetStmt:
      // no event triggers for global objects
      AlterRoleSet(parsetree as any as AlterRoleSetStmt);
      break;
    case T_DropRoleStmt:
      // no event triggers for global objects
      DropRole(parsetree as any as DropRoleStmt);
      break;
    case T_ReassignOwnedStmt:
      // no event triggers for global objects
      ReassignOwnedObjects(parsetree as any as ReassignOwnedStmt);
      break;
    case T_LockStmt:
      // Since the lock would just get dropped immediately, LOCK TABLE
      // outside a transaction block is presumed to be user error.
      RequireTransactionBlock(isTopLevel, $("LOCK TABLE"));
      LockTableCommand(parsetree as any as LockStmt);
      break;
    case T_ConstraintsSetStmt:
      WarnNoTransactionBlock(isTopLevel, $("SET CONSTRAINTS"));
      AfterTriggerSetState(parsetree as any as ConstraintsSetStmt);
      break;
    case T_CheckPointStmt:
      ExecCheckpoint(pstate, parsetree as any as CheckPointStmt);
      break;
    // The following statements are supported by Event Triggers only
    // in some cases, so we "fast path" them in the other cases.
    case T_GrantStmt:
      {
        const stmt: GrantStmt = parsetree as any as GrantStmt;
        if (EventTriggerSupportsObjectType(stmt.objtype)) {
          ProcessUtilitySlow(pstate, pstmt, queryString, context, params, queryEnv, dest, qc);
        } else {
          ExecuteGrantStmt(stmt);
        }
      }
      break;
    case T_DropStmt:
      {
        const stmt: DropStmt = parsetree as any as DropStmt;
        if (EventTriggerSupportsObjectType(stmt.removeType)) {
          ProcessUtilitySlow(pstate, pstmt, queryString, context, params, queryEnv, dest, qc);
        } else {
          ExecDropStmt(stmt, isTopLevel);
        }
      }
      break;
    case T_RenameStmt:
      {
        const stmt: RenameStmt = parsetree as any as RenameStmt;
        if (EventTriggerSupportsObjectType(stmt.renameType)) {
          ProcessUtilitySlow(pstate, pstmt, queryString, context, params, queryEnv, dest, qc);
        } else {
          ExecRenameStmt(stmt);
        }
      }
      break;
    case T_AlterObjectDependsStmt:
      {
        const stmt: AlterObjectDependsStmt = parsetree as any as AlterObjectDependsStmt;
        if (EventTriggerSupportsObjectType(stmt.objectType)) {
          ProcessUtilitySlow(pstate, pstmt, queryString, context, params, queryEnv, dest, qc);
        } else {
          ExecAlterObjectDependsStmt(stmt, null);
        }
      }
      break;
    case T_AlterObjectSchemaStmt:
      {
        const stmt: AlterObjectSchemaStmt = parsetree as any as AlterObjectSchemaStmt;
        if (EventTriggerSupportsObjectType(stmt.objectType)) {
          ProcessUtilitySlow(pstate, pstmt, queryString, context, params, queryEnv, dest, qc);
        } else {
          ExecAlterObjectSchemaStmt(stmt, null);
        }
      }
      break;
    case T_AlterOwnerStmt:
      {
        const stmt: AlterOwnerStmt = parsetree as any as AlterOwnerStmt;
        if (EventTriggerSupportsObjectType(stmt.objectType)) {
          ProcessUtilitySlow(pstate, pstmt, queryString, context, params, queryEnv, dest, qc);
        } else {
          ExecAlterOwnerStmt(stmt);
        }
      }
      break;
    case T_CommentStmt:
      {
        const stmt: CommentStmt = parsetree as any as CommentStmt;
        if (EventTriggerSupportsObjectType(stmt.objtype)) {
          ProcessUtilitySlow(pstate, pstmt, queryString, context, params, queryEnv, dest, qc);
        } else {
          CommentObject(stmt);
        }
        break;
      }
    case T_SecLabelStmt:
      {
        const stmt: SecLabelStmt = parsetree as any as SecLabelStmt;
        if (EventTriggerSupportsObjectType(stmt.objtype)) {
          ProcessUtilitySlow(pstate, pstmt, queryString, context, params, queryEnv, dest, qc);
        } else {
          ExecSecLabelStmt(stmt);
        }
        break;
      }
    case T_WaitStmt:
      {
        ExecWaitStmt(pstate, parsetree as any as WaitStmt, isTopLevel, dest);
      }
      break;
    default:
      // All other statement types have event trigger support
      ProcessUtilitySlow(pstate, pstmt, queryString, context, params, queryEnv, dest, qc);
      break;
  }
  free_parsestate(pstate);
  // Make effects of commands visible, for instance so that
  // PreCommit_on_commit_actions() can see them (see for example bug
  // #15631).
  CommandCounterIncrement();
}

/**
 * The "Slow" variant of ProcessUtility should only receive statements
 * supported by the event triggers facility.  Therefore, we always
 * perform the trigger support calls if the context allows it.
 */
export function ProcessUtilitySlow(pstate: ParseState, pstmt: PlannedStmt, queryString: Ptr, context: ProcessUtilityContext, params: ParamListInfoData, queryEnv: QueryEnvironment, dest: DestReceiver, qc: QueryCompletion): void {
  const parsetree: Node = pstmt.utilityStmt;
  const isTopLevel: boolean = context === PROCESS_UTILITY_TOPLEVEL;
  const isCompleteQuery: boolean = context !== PROCESS_UTILITY_SUBCOMMAND;
  let needCleanup: boolean = false;
  let commandCollected: boolean = false;
  const secondaryObject = cloneAs(ObjectAddress, InvalidObjectAddress);
  // All event trigger calls are done only when isCompleteQuery is true
  needCleanup = isCompleteQuery && EventTriggerBeginCompleteQuery();
  let address = new ObjectAddress();
  // PG_TRY block is to ensure we call EventTriggerEndCompleteQuery
  const $ctx1 = tryStart();
  try {
    {
      if (isCompleteQuery) {
        EventTriggerDDLCommandStart(parsetree);
      }
      switch (parsetree.type) {
        // relation and attribute manipulation
        case T_CreateSchemaStmt:
          CreateSchemaCommand(pstate, parsetree as any as CreateSchemaStmt, pstmt.stmt_location, pstmt.stmt_len);
          // EventTriggerCollectSimpleCommand called by
          // CreateSchemaCommand
          commandCollected = true;
          break;
        case T_CreateStmt:
        case T_CreateForeignTableStmt:
          {
            let stmts: List = null;
            let table_rv: RangeVar = null;
            // Run parse analysis ...
            stmts = transformCreateStmt(parsetree as any as CreateStmt, queryString);
            // ... and do it.  We can't use foreach() because we may
            // modify the list midway through, so pick off the
            // elements one at a time, the hard way.
            while (stmts !== null) {
              const stmt: Node = list_nth_cell(stmts, 0).ptr_value;
              stmts = list_delete_first(stmts);
              if (stmt.type === T_CreateStmt) {
                const cstmt: CreateStmt = stmt as any as CreateStmt;
                let toast_options: Datum = 0;
                // Remember transformed RangeVar for LIKE
                table_rv = cstmt.relation;
                // Create the table itself
                assignAs(ObjectAddress, address, DefineRelation(cstmt, RELKIND_RELATION, InvalidOid, null, queryString));
                EventTriggerCollectSimpleCommand(cloneAs(ObjectAddress, address), cloneAs(ObjectAddress, secondaryObject), stmt);
                // Let NewRelationCreateToastTable decide if this
                // one needs a secondary relation too.
                CommandCounterIncrement();
                const validnsps: Arr<Ptr> = [$("toast"), null];
                // parse and validate reloptions for the toast
                // table
                toast_options = transformRelOptions(0, cstmt.options, $("toast"), validnsps, true, false);
                heap_reloptions(RELKIND_TOASTVALUE, toast_options, true);
                NewRelationCreateToastTable(address.objectId, toast_options);
              } else if (stmt.type === T_CreateForeignTableStmt) {
                const cstmt: CreateForeignTableStmt = stmt as any as CreateForeignTableStmt;
                // Remember transformed RangeVar for LIKE
                table_rv = cstmt.relation;
                // Create the table itself
                assignAs(ObjectAddress, address, DefineRelation(cstmt, RELKIND_FOREIGN_TABLE, InvalidOid, null, queryString));
                CreateForeignTable(cstmt, address.objectId);
                EventTriggerCollectSimpleCommand(cloneAs(ObjectAddress, address), cloneAs(ObjectAddress, secondaryObject), stmt);
              } else if (stmt.type === T_TableLikeClause) {
                // Do delayed processing of LIKE options.  This
                // will result in additional sub-statements for us
                // to process.  Those should get done before any
                // remaining actions, so prepend them to "stmts".
                const like: TableLikeClause = stmt as any as TableLikeClause;
                let morestmts: List = null;
                morestmts = expandTableLikeClause(table_rv, like);
                stmts = list_concat(morestmts, stmts);
              } else {
                // Recurse for anything else.  Note the recursive
                // call will stash the objects so created into our
                // event trigger context.
                let wrapper: PlannedStmt = null;
                wrapper = makeNode(PlannedStmt, T_PlannedStmt);
                wrapper.commandType = CMD_UTILITY;
                wrapper.canSetTag = false;
                wrapper.utilityStmt = stmt;
                wrapper.stmt_location = pstmt.stmt_location;
                wrapper.stmt_len = pstmt.stmt_len;
                wrapper.planOrigin = PLAN_STMT_INTERNAL;
                ProcessUtility(wrapper, queryString, false, PROCESS_UTILITY_SUBCOMMAND, params, null, None_Receiver, null);
              }
              // Need CCI between commands
              if (stmts !== null) {
                CommandCounterIncrement();
              }
            }
            // The multiple commands generated here are stashed
            // individually, so disable collection below.
            commandCollected = true;
          }
          break;
        case T_AlterTableStmt:
          {
            const atstmt: AlterTableStmt = parsetree as any as AlterTableStmt;
            let relid: Oid = 0;
            let lockmode: LOCKMODE = 0;
            let cell: ListCell = null;
            // Disallow ALTER TABLE .. DETACH CONCURRENTLY in a
            // transaction block or function.  (Perhaps it could be
            // allowed in a procedure, but don't hold your breath.)
            for (let cell__state = { l: atstmt.cmds, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
              const cmd: AlterTableCmd = cell.ptr_value;
              // Disallow DETACH CONCURRENTLY in a transaction block
              if (cmd.subtype === AT_DetachPartition) {
                if ((cmd.def as any as PartitionCmd).concurrent) {
                  PreventInTransactionBlock(isTopLevel, $("ALTER TABLE ... DETACH CONCURRENTLY"));
                }
              }
            }
            // Figure out lock mode, and acquire lock.  This also does
            // basic permissions checks, so that we won't wait for a
            // lock on (for example) a relation on which we have no
            // permissions.
            lockmode = AlterTableGetLockLevel(atstmt.cmds);
            relid = AlterTableLookupRelation(atstmt, lockmode);
            if (relid !== 0) {
              const atcontext = new AlterTableUtilityContext();
              // Set up info needed for recursive callbacks ...
              atcontext.pstmt = pstmt;
              atcontext.queryString = queryString;
              atcontext.relid = relid;
              atcontext.params = params;
              atcontext.queryEnv = queryEnv;
              // ... ensure we have an event trigger context ...
              EventTriggerAlterTableStart(parsetree);
              EventTriggerAlterTableRelid(relid);
              // ... and do it
              AlterTable(atstmt, lockmode, atcontext);
              // done
              EventTriggerAlterTableEnd();
            } else {
              ereport(18, $c, 1327, 'ProcessUtilitySlow')?.(errmsg("relation \"%s\" does not exist, skipping", atstmt.relation.relname));
            }
          }
          // ALTER TABLE stashes commands internally
          commandCollected = true;
          break;
        case T_AlterDomainStmt:
          {
            const stmt: AlterDomainStmt = parsetree as any as AlterDomainStmt;
            // Some or all of these functions are recursive to cover
            // inherited things, so permission checks are done there.
            switch (stmt.subtype) {
              case AD_AlterDefault:
                // Recursively alter column default for table and,
                // if requested, for descendants
                assignAs(ObjectAddress, address, AlterDomainDefault(stmt.typeName, stmt.def));
                break;
              case AD_DropNotNull:
                assignAs(ObjectAddress, address, AlterDomainNotNull(stmt.typeName, false));
                break;
              case AD_SetNotNull:
                assignAs(ObjectAddress, address, AlterDomainNotNull(stmt.typeName, true));
                break;
              case AD_AddConstraint:
                assignAs(ObjectAddress, address, AlterDomainAddConstraint(stmt.typeName, stmt.def, secondaryObject, false));
                break;
              case AD_DropConstraint:
                assignAs(ObjectAddress, address, AlterDomainDropConstraint(stmt.typeName, stmt.name, stmt.behavior, stmt.missing_ok));
                break;
              case AD_ValidateConstraint:
                assignAs(ObjectAddress, address, AlterDomainValidateConstraint(stmt.typeName, stmt.name));
                break;
              default: // oops
                throw elog(21, $c, 1386, 'ProcessUtilitySlow')("unrecognized alter domain type: %d", stmt.subtype | 0);
                break;
            }
          }
          break;
        // ************* object creation / destruction **************
        case T_DefineStmt:
          {
            const stmt: DefineStmt = parsetree as any as DefineStmt;
            switch (stmt.kind) {
              case OBJECT_AGGREGATE:
                assignAs(ObjectAddress, address, DefineAggregate(pstate, stmt.defnames, stmt.args, stmt.oldstyle, stmt.definition, stmt.replace));
                break;
              case OBJECT_OPERATOR:
                assignAs(ObjectAddress, address, DefineOperator(stmt.defnames, stmt.definition));
                break;
              case OBJECT_TYPE:
                assignAs(ObjectAddress, address, DefineType(pstate, stmt.defnames, stmt.definition));
                break;
              case OBJECT_TSPARSER:
                assignAs(ObjectAddress, address, DefineTSParser(stmt.defnames, stmt.definition));
                break;
              case OBJECT_TSDICTIONARY:
                assignAs(ObjectAddress, address, DefineTSDictionary(stmt.defnames, stmt.definition));
                break;
              case OBJECT_TSTEMPLATE:
                assignAs(ObjectAddress, address, DefineTSTemplate(stmt.defnames, stmt.definition));
                break;
              case OBJECT_TSCONFIGURATION:
                assignAs(ObjectAddress, address, DefineTSConfiguration(stmt.defnames, stmt.definition, secondaryObject));
                break;
              case OBJECT_COLLATION:
                assignAs(ObjectAddress, address, DefineCollation(pstate, stmt.defnames, stmt.definition, stmt.if_not_exists));
                break;
              default:
                throw elog(21, $c, 1449, 'ProcessUtilitySlow')("unrecognized define stmt type: %d", stmt.kind | 0);
                break;
            }
          }
          break;
        case T_IndexStmt: // CREATE INDEX
          {
            let stmt: IndexStmt = parsetree as any as IndexStmt;
            let relid: Oid = 0;
            let lockmode: LOCKMODE = 0;
            let nparts: number = -1;
            let is_alter_table: boolean = false;
            if (stmt.concurrent) {
              PreventInTransactionBlock(isTopLevel, $("CREATE INDEX CONCURRENTLY"));
            }
            // Look up the relation OID just once, right here at the
            // beginning, so that we don't end up repeating the name
            // lookup later and latching onto a different relation
            // partway through.  To avoid lock upgrade hazards, it's
            // important that we take the strongest lock that will
            // eventually be needed here, so the lockmode calculation
            // needs to match what DefineIndex() does.
            lockmode = stmt.concurrent ? ShareUpdateExclusiveLock : ShareLock;
            relid = RangeVarGetRelidExtended(stmt.relation, lockmode, 0, RangeVarCallbackOwnsRelation, null);
            // CREATE INDEX on partitioned tables (but not regular
            // inherited tables) recurses to partitions, so we must
            // acquire locks early to avoid deadlocks.
            //
            // We also take the opportunity to verify that all
            // partitions are something we can put an index on, to
            // avoid building some indexes only to fail later.  While
            // at it, also count the partitions, so that DefineIndex
            // needn't do a duplicative find_all_inheritors search.
            if (stmt.relation.inh && get_rel_relkind(relid) === RELKIND_PARTITIONED_TABLE) {
              let lc: ListCell = null;
              let inheritors: List = null;
              inheritors = find_all_inheritors(relid, lockmode, null);
              for (let lc__state = { l: inheritors, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
                const partrelid: Oid = lc.oid_value;
                const relkind: number = get_rel_relkind(partrelid);
                if (relkind !== RELKIND_RELATION && relkind !== RELKIND_MATVIEW && relkind !== RELKIND_PARTITIONED_TABLE && relkind !== RELKIND_FOREIGN_TABLE) {
                  throw elog(21, $c, 1512, 'ProcessUtilitySlow')("unexpected relkind \"%c\" on partition \"%s\"", relkind, stmt.relation.relname);
                }
                if (relkind === RELKIND_FOREIGN_TABLE && (stmt.unique || stmt.primary)) {
                  throw ereport(21, $c, 1517, 'ProcessUtilitySlow')(errcode(151027844), errmsg("cannot create unique index on partitioned table \"%s\"", stmt.relation.relname), errdetail("Table \"%s\" contains partitions that are foreign tables.", stmt.relation.relname));
                }
              }
              // count direct and indirect children, but not rel
              nparts = list_length(inheritors) - 1;
              list_free(inheritors);
            }
            // If the IndexStmt is already transformed, it must have
            // come from generateClonedIndexStmt, which in current
            // usage means it came from expandTableLikeClause rather
            // than from original parse analysis.  And that means we
            // must treat it like ALTER TABLE ADD INDEX, not CREATE.
            // (This is a bit grotty, but currently it doesn't seem
            // worth adding a separate bool field for the purpose.)
            is_alter_table = stmt.transformed;
            // Run parse analysis ...
            stmt = transformIndexStmt(relid, stmt, queryString);
            // ... and do it
            EventTriggerAlterTableStart(parsetree);
            assignAs(ObjectAddress, address, DefineIndex(pstate, relid, stmt, InvalidOid, InvalidOid, InvalidOid, nparts, is_alter_table, true, true, false, false));
            // OID of heap relation
            // no predefined OID
            // no parent index
            // no parent constraint
            // # of partitions, or -1
            // check_rights
            // check_not_in_use
            // skip_build
            // quiet
            // Add the CREATE INDEX node itself to stash right away;
            // if there were any commands stashed in the ALTER TABLE
            // code, we need them to appear after this one.
            EventTriggerCollectSimpleCommand(cloneAs(ObjectAddress, address), cloneAs(ObjectAddress, secondaryObject), parsetree);
            commandCollected = true;
            EventTriggerAlterTableEnd();
          }
          break;
        case T_ReindexStmt:
          ExecReindex(pstate, parsetree as any as ReindexStmt, isTopLevel);
          // EventTriggerCollectSimpleCommand is called directly
          commandCollected = true;
          break;
        case T_CreateExtensionStmt:
          assignAs(ObjectAddress, address, CreateExtension(pstate, parsetree as any as CreateExtensionStmt));
          break;
        case T_AlterExtensionStmt:
          assignAs(ObjectAddress, address, ExecAlterExtensionStmt(pstate, parsetree as any as AlterExtensionStmt));
          break;
        case T_AlterExtensionContentsStmt:
          assignAs(ObjectAddress, address, ExecAlterExtensionContentsStmt(parsetree as any as AlterExtensionContentsStmt, secondaryObject));
          break;
        case T_CreateFdwStmt:
          assignAs(ObjectAddress, address, CreateForeignDataWrapper(pstate, parsetree as any as CreateFdwStmt));
          break;
        case T_AlterFdwStmt:
          assignAs(ObjectAddress, address, AlterForeignDataWrapper(pstate, parsetree as any as AlterFdwStmt));
          break;
        case T_CreateForeignServerStmt:
          assignAs(ObjectAddress, address, CreateForeignServer(parsetree as any as CreateForeignServerStmt));
          break;
        case T_AlterForeignServerStmt:
          assignAs(ObjectAddress, address, AlterForeignServer(parsetree as any as AlterForeignServerStmt));
          break;
        case T_CreateUserMappingStmt:
          assignAs(ObjectAddress, address, CreateUserMapping(parsetree as any as CreateUserMappingStmt));
          break;
        case T_AlterUserMappingStmt:
          assignAs(ObjectAddress, address, AlterUserMapping(parsetree as any as AlterUserMappingStmt));
          break;
        case T_DropUserMappingStmt:
          RemoveUserMapping(parsetree as any as DropUserMappingStmt);
          // no commands stashed for DROP
          commandCollected = true;
          break;
        case T_ImportForeignSchemaStmt:
          ImportForeignSchema(parsetree as any as ImportForeignSchemaStmt);
          // commands are stashed inside ImportForeignSchema
          commandCollected = true;
          break;
        case T_CompositeTypeStmt: // CREATE TYPE (composite)
          {
            const stmt: CompositeTypeStmt = parsetree as any as CompositeTypeStmt;
            assignAs(ObjectAddress, address, DefineCompositeType(stmt.typevar, stmt.coldeflist));
          }
          break;
        case T_CreateEnumStmt: // CREATE TYPE AS ENUM
          assignAs(ObjectAddress, address, DefineEnum(parsetree as any as CreateEnumStmt));
          break;
        case T_CreateRangeStmt: // CREATE TYPE AS RANGE
          assignAs(ObjectAddress, address, DefineRange(pstate, parsetree as any as CreateRangeStmt));
          break;
        case T_AlterEnumStmt: // ALTER TYPE (enum)
          assignAs(ObjectAddress, address, AlterEnum(parsetree as any as AlterEnumStmt));
          break;
        case T_ViewStmt: // CREATE VIEW
          EventTriggerAlterTableStart(parsetree);
          assignAs(ObjectAddress, address, DefineView(parsetree as any as ViewStmt, queryString, pstmt.stmt_location, pstmt.stmt_len));
          EventTriggerCollectSimpleCommand(cloneAs(ObjectAddress, address), cloneAs(ObjectAddress, secondaryObject), parsetree);
          // stashed internally
          commandCollected = true;
          EventTriggerAlterTableEnd();
          break;
        case T_CreateFunctionStmt: // CREATE FUNCTION
          assignAs(ObjectAddress, address, CreateFunction(pstate, parsetree as any as CreateFunctionStmt));
          break;
        case T_AlterFunctionStmt: // ALTER FUNCTION
          assignAs(ObjectAddress, address, AlterFunction(pstate, parsetree as any as AlterFunctionStmt));
          break;
        case T_RuleStmt: // CREATE RULE
          assignAs(ObjectAddress, address, DefineRule(parsetree as any as RuleStmt, queryString));
          break;
        case T_CreateSeqStmt:
          assignAs(ObjectAddress, address, DefineSequence(pstate, parsetree as any as CreateSeqStmt));
          break;
        case T_AlterSeqStmt:
          assignAs(ObjectAddress, address, AlterSequence(pstate, parsetree as any as AlterSeqStmt));
          break;
        case T_CreateTableAsStmt:
          assignAs(ObjectAddress, address, ExecCreateTableAs(pstate, parsetree as any as CreateTableAsStmt, params, queryEnv, qc));
          break;
        case T_RefreshMatViewStmt:
          // REFRESH CONCURRENTLY executes some DDL commands internally.
          // Inhibit DDL command collection here to avoid those commands
          // from showing up in the deparsed command queue.  The refresh
          // command itself is queued, which is enough.
          EventTriggerInhibitCommandCollection();
          const $ctx2 = tryStart();
          try {
            {
              assignAs(ObjectAddress, address, ExecRefreshMatView(parsetree as any as RefreshMatViewStmt, queryString, qc));
            }
          } finally {
            finallyError($ctx2);
            {
              EventTriggerUndoInhibitCommandCollection();
            }
          }
          break;
        case T_CreateTrigStmt:
          assignAs(ObjectAddress, address, CreateTrigger(parsetree as any as CreateTrigStmt, queryString, InvalidOid, InvalidOid, InvalidOid, InvalidOid, InvalidOid, InvalidOid, null, false, false));
          break;
        case T_CreatePLangStmt:
          assignAs(ObjectAddress, address, CreateProceduralLanguage(parsetree as any as CreatePLangStmt));
          break;
        case T_CreateDomainStmt:
          assignAs(ObjectAddress, address, DefineDomain(pstate, parsetree as any as CreateDomainStmt));
          break;
        case T_CreateConversionStmt:
          assignAs(ObjectAddress, address, CreateConversionCommand(parsetree as any as CreateConversionStmt));
          break;
        case T_CreateCastStmt:
          assignAs(ObjectAddress, address, CreateCast(parsetree as any as CreateCastStmt));
          break;
        case T_CreateOpClassStmt:
          DefineOpClass(parsetree as any as CreateOpClassStmt);
          // command is stashed in DefineOpClass
          commandCollected = true;
          break;
        case T_CreateOpFamilyStmt:
          assignAs(ObjectAddress, address, DefineOpFamily(parsetree as any as CreateOpFamilyStmt));
          // DefineOpFamily calls EventTriggerCollectSimpleCommand
          // directly.
          commandCollected = true;
          break;
        case T_CreateTransformStmt:
          assignAs(ObjectAddress, address, CreateTransform(parsetree as any as CreateTransformStmt));
          break;
        case T_AlterOpFamilyStmt:
          AlterOpFamily(parsetree as any as AlterOpFamilyStmt);
          // commands are stashed in AlterOpFamily
          commandCollected = true;
          break;
        case T_AlterTSDictionaryStmt:
          assignAs(ObjectAddress, address, AlterTSDictionary(parsetree as any as AlterTSDictionaryStmt));
          break;
        case T_AlterTSConfigurationStmt:
          AlterTSConfiguration(parsetree as any as AlterTSConfigurationStmt);
          // Commands are stashed in MakeConfigurationMapping and
          // DropConfigurationMapping, which are called from
          // AlterTSConfiguration
          commandCollected = true;
          break;
        case T_AlterTableMoveAllStmt:
          AlterTableMoveAll(parsetree as any as AlterTableMoveAllStmt);
          // commands are stashed in AlterTableMoveAll
          commandCollected = true;
          break;
        case T_DropStmt:
          ExecDropStmt(parsetree as any as DropStmt, isTopLevel);
          // no commands stashed for DROP
          commandCollected = true;
          break;
        case T_RenameStmt:
          assignAs(ObjectAddress, address, ExecRenameStmt(parsetree as any as RenameStmt));
          break;
        case T_AlterObjectDependsStmt:
          assignAs(ObjectAddress, address, ExecAlterObjectDependsStmt(parsetree as any as AlterObjectDependsStmt, secondaryObject));
          break;
        case T_AlterObjectSchemaStmt:
          assignAs(ObjectAddress, address, ExecAlterObjectSchemaStmt(parsetree as any as AlterObjectSchemaStmt, secondaryObject));
          break;
        case T_AlterOwnerStmt:
          assignAs(ObjectAddress, address, ExecAlterOwnerStmt(parsetree as any as AlterOwnerStmt));
          break;
        case T_AlterOperatorStmt:
          assignAs(ObjectAddress, address, AlterOperator(parsetree as any as AlterOperatorStmt));
          break;
        case T_AlterTypeStmt:
          assignAs(ObjectAddress, address, AlterType(parsetree as any as AlterTypeStmt));
          break;
        case T_CommentStmt:
          assignAs(ObjectAddress, address, CommentObject(parsetree as any as CommentStmt));
          break;
        case T_GrantStmt:
          ExecuteGrantStmt(parsetree as any as GrantStmt);
          // commands are stashed in ExecGrantStmt_oids
          commandCollected = true;
          break;
        case T_DropOwnedStmt:
          DropOwnedObjects(parsetree as any as DropOwnedStmt);
          // no commands stashed for DROP
          commandCollected = true;
          break;
        case T_AlterDefaultPrivilegesStmt:
          ExecAlterDefaultPrivilegesStmt(pstate, parsetree as any as AlterDefaultPrivilegesStmt);
          EventTriggerCollectAlterDefPrivs(parsetree as any as AlterDefaultPrivilegesStmt);
          commandCollected = true;
          break;
        case T_CreatePolicyStmt: // CREATE POLICY
          assignAs(ObjectAddress, address, CreatePolicy(parsetree as any as CreatePolicyStmt));
          break;
        case T_AlterPolicyStmt: // ALTER POLICY
          assignAs(ObjectAddress, address, AlterPolicy(parsetree as any as AlterPolicyStmt));
          break;
        case T_SecLabelStmt:
          assignAs(ObjectAddress, address, ExecSecLabelStmt(parsetree as any as SecLabelStmt));
          break;
        case T_CreateAmStmt:
          assignAs(ObjectAddress, address, CreateAccessMethod(parsetree as any as CreateAmStmt));
          break;
        case T_CreatePublicationStmt:
          assignAs(ObjectAddress, address, CreatePublication(pstate, parsetree as any as CreatePublicationStmt));
          break;
        case T_AlterPublicationStmt:
          AlterPublication(pstate, parsetree as any as AlterPublicationStmt);
          // AlterPublication calls EventTriggerCollectSimpleCommand
          // directly
          commandCollected = true;
          break;
        case T_CreateSubscriptionStmt:
          assignAs(ObjectAddress, address, CreateSubscription(pstate, parsetree as any as CreateSubscriptionStmt, isTopLevel));
          break;
        case T_AlterSubscriptionStmt:
          assignAs(ObjectAddress, address, AlterSubscription(pstate, parsetree as any as AlterSubscriptionStmt, isTopLevel));
          break;
        case T_DropSubscriptionStmt:
          DropSubscription(parsetree as any as DropSubscriptionStmt, isTopLevel);
          // no commands stashed for DROP
          commandCollected = true;
          break;
        case T_CreateStatsStmt:
          {
            let relid: Oid = 0;
            let stmt: CreateStatsStmt = parsetree as any as CreateStatsStmt;
            let rel: RangeVar = null;
            // Examine the FROM clause.  Currently, we only allow it
            // to be a single simple table, but later we'll probably
            // allow multiple tables and JOIN syntax.  The grammar is
            // already prepared for that, so we have to check here
            // that what we got is what we can support.
            if (list_length(stmt.relations) !== 1) {
              throw ereport(21, $c, 1893, 'ProcessUtilitySlow')(errcode(1088), errmsg("only a single relation is allowed in CREATE STATISTICS"));
            }
            rel = list_nth_cell(stmt.relations, 0).ptr_value;
            if ((rel as any as Node).type !== T_RangeVar) {
              throw ereport(21, $c, 1900, 'ProcessUtilitySlow')(errcode(1088), errmsg("CREATE STATISTICS only supports relation names in the FROM clause"));
            }
            // CREATE STATISTICS will influence future execution plans
            // but does not interfere with currently executing plans.
            // So it should be enough to take ShareUpdateExclusiveLock
            // on relation, conflicting with ANALYZE and other DDL
            // that sets statistical information, but not with normal
            // queries.
            //
            // XXX RangeVarCallbackOwnsRelation not needed here, to
            // keep the same behavior as before.
            relid = RangeVarGetRelidExtended(rel, 4, 0, null, null);
            // Run parse analysis ...
            stmt = transformStatsStmt(relid, stmt, queryString);
            assignAs(ObjectAddress, address, CreateStatistics(list_make1_impl(T_OidList, list_make_oid_cell(relid)), stmt, true));
          }
          break;
        case T_AlterStatsStmt:
          assignAs(ObjectAddress, address, AlterStatistics(parsetree as any as AlterStatsStmt));
          break;
        case T_AlterCollationStmt:
          assignAs(ObjectAddress, address, AlterCollation(parsetree as any as AlterCollationStmt));
          break;
        default:
          throw elog(21, $c, 1934, 'ProcessUtilitySlow')("unrecognized node type: %d", parsetree.type | 0);
          break;
      }
      // Remember the object so that ddl_command_end event triggers have
      // access to it.
      if (!commandCollected) {
        EventTriggerCollectSimpleCommand(cloneAs(ObjectAddress, address), cloneAs(ObjectAddress, secondaryObject), parsetree);
      }
      if (isCompleteQuery) {
        EventTriggerSQLDrop(parsetree);
        EventTriggerDDLCommandEnd(parsetree);
      }
    }
  } finally {
    finallyError($ctx1);
    {
      if (needCleanup) {
        EventTriggerEndCompleteQuery();
      }
    }
  }
}

/**
 * ProcessUtilityForAlterTable
 *   Recursive entry from ALTER TABLE
 *
 * ALTER TABLE sometimes generates subcommands such as CREATE INDEX.
 * It calls this, not the main entry point ProcessUtility, to execute
 * such subcommands.
 *
 * stmt: the utility command to execute
 * context: opaque passthrough struct with the info we need
 *
 * It's caller's responsibility to do CommandCounterIncrement after
 * calling this, if needed.
 */
export function ProcessUtilityForAlterTable(stmt: Node, context: AlterTableUtilityContext): void {
  let wrapper: PlannedStmt = null;
  // For event triggers, we must "close" the current complex-command set,
  // and start a new one afterwards; this is needed to ensure the ordering
  // of command events is consistent with the way they were executed.
  EventTriggerAlterTableEnd();
  // Create a suitable wrapper
  wrapper = makeNode(PlannedStmt, T_PlannedStmt);
  wrapper.commandType = CMD_UTILITY;
  wrapper.canSetTag = false;
  wrapper.utilityStmt = stmt;
  wrapper.stmt_location = context.pstmt.stmt_location;
  wrapper.stmt_len = context.pstmt.stmt_len;
  wrapper.planOrigin = PLAN_STMT_INTERNAL;
  ProcessUtility(wrapper, context.queryString, false, PROCESS_UTILITY_SUBCOMMAND, context.params, context.queryEnv, None_Receiver, null);
  EventTriggerAlterTableStart(context.pstmt.utilityStmt);
  EventTriggerAlterTableRelid(context.relid);
}

/** Dispatch function for DropStmt */
export function ExecDropStmt(stmt: DropStmt, isTopLevel: boolean): void {
  switch (stmt.removeType) {
    case OBJECT_INDEX:
      if (stmt.concurrent) {
        PreventInTransactionBlock(isTopLevel, $("DROP INDEX CONCURRENTLY"));
      }
    case OBJECT_TABLE:
    case OBJECT_SEQUENCE:
    case OBJECT_VIEW:
    case OBJECT_MATVIEW:
    case OBJECT_FOREIGN_TABLE:
      RemoveRelations(stmt);
      break;
    default:
      RemoveObjects(stmt);
      break;
  }
}

/**
 * UtilityReturnsTuples
 *   Return "true" if this utility statement will send output to the
 *   destination.
 *
 * Generally, there should be a case here for each case in ProcessUtility
 * where "dest" is passed on.
 */
export function UtilityReturnsTuples(parsetree: Node): boolean {
  switch (parsetree.type) {
    case T_CallStmt:
      {
        const stmt: CallStmt = parsetree as any as CallStmt;
        return stmt.funcexpr.funcresulttype === RECORDOID;
      }
    case T_FetchStmt:
      {
        const stmt: FetchStmt = parsetree as any as FetchStmt;
        let portal: PortalData = null;
        if (stmt.ismove) {
          return false;
        }
        portal = GetPortalByName(stmt.portalname);
        if (portal === null) {
          return false; // not our business to raise error
        }
        return portal.tupDesc ? true : false;
      }
    case T_ExecuteStmt:
      {
        const stmt: ExecuteStmt = parsetree as any as ExecuteStmt;
        let entry: PreparedStatement = null;
        entry = FetchPreparedStatement(stmt.name, false);
        if (entry === null) {
          return false; // not our business to raise error
        }
        if (entry.plansource.resultDesc) {
          return true;
        }
        return false;
      }
    case T_ExplainStmt:
      return true;
    case T_VariableShowStmt:
      return true;
    case T_WaitStmt:
      return true;
    default:
      return false;
  }
}

/**
 * UtilityTupleDescriptor
 *   Fetch the actual output tuple descriptor for a utility statement
 *   for which UtilityReturnsTuples() previously returned "true".
 *
 * The returned descriptor is created in (or copied into) the current memory
 * context.
 */
export function UtilityTupleDescriptor(parsetree: Node): TupleDescData {
  switch (parsetree.type) {
    case T_CallStmt:
      return CallStmtResultDesc(parsetree as any as CallStmt);
    case T_FetchStmt:
      {
        const stmt: FetchStmt = parsetree as any as FetchStmt;
        let portal: PortalData = null;
        if (stmt.ismove) {
          return null;
        }
        portal = GetPortalByName(stmt.portalname);
        if (portal === null) {
          return null; // not our business to raise error
        }
        return CreateTupleDescCopy(portal.tupDesc);
      }
    case T_ExecuteStmt:
      {
        const stmt: ExecuteStmt = parsetree as any as ExecuteStmt;
        let entry: PreparedStatement = null;
        entry = FetchPreparedStatement(stmt.name, false);
        if (entry === null) {
          return null; // not our business to raise error
        }
        return FetchPreparedStatementResultDesc(entry);
      }
    case T_ExplainStmt:
      return ExplainResultDesc(parsetree as any as ExplainStmt);
    case T_VariableShowStmt:
      {
        const n: VariableShowStmt = parsetree as any as VariableShowStmt;
        return GetPGVariableResultDesc(n.name);
      }
    case T_WaitStmt:
      return WaitStmtResultDesc(parsetree as any as WaitStmt);
    default:
      return null;
  }
}

// QueryReturnsTuples
//   Return "true" if this Query will send output to the destination.

/**
 * UtilityContainsQuery
 *   Return the contained Query, or NULL if there is none
 *
 * Certain utility statements, such as EXPLAIN, contain a plannable Query.
 * This function encapsulates knowledge of exactly which ones do.
 * We assume it is invoked only on already-parse-analyzed statements
 * (else the contained parsetree isn't a Query yet).
 *
 * In some cases (currently, only EXPLAIN of CREATE TABLE AS/SELECT INTO and
 * CREATE MATERIALIZED VIEW), potentially Query-containing utility statements
 * can be nested.  This function will drill down to a non-utility Query, or
 * return NULL if none.
 */
export function UtilityContainsQuery(parsetree: Node): Query {
  let qry: Query = null;
  switch (parsetree.type) {
    case T_DeclareCursorStmt:
      qry = (parsetree as any as DeclareCursorStmt).query as any as Query;
      if (qry.commandType === CMD_UTILITY) {
        return UtilityContainsQuery(qry.utilityStmt);
      }
      return qry;
    case T_ExplainStmt:
      qry = (parsetree as any as ExplainStmt).query as any as Query;
      if (qry.commandType === CMD_UTILITY) {
        return UtilityContainsQuery(qry.utilityStmt);
      }
      return qry;
    case T_CreateTableAsStmt:
      qry = (parsetree as any as CreateTableAsStmt).query as any as Query;
      if (qry.commandType === CMD_UTILITY) {
        return UtilityContainsQuery(qry.utilityStmt);
      }
      return qry;
    default:
      return null;
  }
}

/**
 * AlterObjectTypeCommandTag
 *   helper function for CreateCommandTag
 *
 * This covers most cases where ALTER is used with an ObjectType enum.
 */
export function AlterObjectTypeCommandTag(objtype: ObjectType): CommandTag {
  let tag: CommandTag = 0;
  switch (objtype) {
    case OBJECT_AGGREGATE:
      tag = CMDTAG_ALTER_AGGREGATE;
      break;
    case OBJECT_ATTRIBUTE:
      tag = CMDTAG_ALTER_TYPE;
      break;
    case OBJECT_CAST:
      tag = CMDTAG_ALTER_CAST;
      break;
    case OBJECT_COLLATION:
      tag = CMDTAG_ALTER_COLLATION;
      break;
    case OBJECT_COLUMN:
      tag = CMDTAG_ALTER_TABLE;
      break;
    case OBJECT_CONVERSION:
      tag = CMDTAG_ALTER_CONVERSION;
      break;
    case OBJECT_DATABASE:
      tag = CMDTAG_ALTER_DATABASE;
      break;
    case OBJECT_DOMAIN:
    case OBJECT_DOMCONSTRAINT:
      tag = CMDTAG_ALTER_DOMAIN;
      break;
    case OBJECT_EXTENSION:
      tag = CMDTAG_ALTER_EXTENSION;
      break;
    case OBJECT_FDW:
      tag = CMDTAG_ALTER_FOREIGN_DATA_WRAPPER;
      break;
    case OBJECT_FOREIGN_SERVER:
      tag = CMDTAG_ALTER_SERVER;
      break;
    case OBJECT_FOREIGN_TABLE:
      tag = CMDTAG_ALTER_FOREIGN_TABLE;
      break;
    case OBJECT_FUNCTION:
      tag = CMDTAG_ALTER_FUNCTION;
      break;
    case OBJECT_INDEX:
      tag = CMDTAG_ALTER_INDEX;
      break;
    case OBJECT_LANGUAGE:
      tag = CMDTAG_ALTER_LANGUAGE;
      break;
    case OBJECT_LARGEOBJECT:
      tag = CMDTAG_ALTER_LARGE_OBJECT;
      break;
    case OBJECT_OPCLASS:
      tag = CMDTAG_ALTER_OPERATOR_CLASS;
      break;
    case OBJECT_OPERATOR:
      tag = CMDTAG_ALTER_OPERATOR;
      break;
    case OBJECT_OPFAMILY:
      tag = CMDTAG_ALTER_OPERATOR_FAMILY;
      break;
    case OBJECT_POLICY:
      tag = CMDTAG_ALTER_POLICY;
      break;
    case OBJECT_PROCEDURE:
      tag = CMDTAG_ALTER_PROCEDURE;
      break;
    case OBJECT_ROLE:
      tag = CMDTAG_ALTER_ROLE;
      break;
    case OBJECT_ROUTINE:
      tag = CMDTAG_ALTER_ROUTINE;
      break;
    case OBJECT_RULE:
      tag = CMDTAG_ALTER_RULE;
      break;
    case OBJECT_SCHEMA:
      tag = CMDTAG_ALTER_SCHEMA;
      break;
    case OBJECT_SEQUENCE:
      tag = CMDTAG_ALTER_SEQUENCE;
      break;
    case OBJECT_TABLE:
    case OBJECT_TABCONSTRAINT:
      tag = CMDTAG_ALTER_TABLE;
      break;
    case OBJECT_TABLESPACE:
      tag = CMDTAG_ALTER_TABLESPACE;
      break;
    case OBJECT_TRIGGER:
      tag = CMDTAG_ALTER_TRIGGER;
      break;
    case OBJECT_EVENT_TRIGGER:
      tag = CMDTAG_ALTER_EVENT_TRIGGER;
      break;
    case OBJECT_TSCONFIGURATION:
      tag = CMDTAG_ALTER_TEXT_SEARCH_CONFIGURATION;
      break;
    case OBJECT_TSDICTIONARY:
      tag = CMDTAG_ALTER_TEXT_SEARCH_DICTIONARY;
      break;
    case OBJECT_TSPARSER:
      tag = CMDTAG_ALTER_TEXT_SEARCH_PARSER;
      break;
    case OBJECT_TSTEMPLATE:
      tag = CMDTAG_ALTER_TEXT_SEARCH_TEMPLATE;
      break;
    case OBJECT_TYPE:
      tag = CMDTAG_ALTER_TYPE;
      break;
    case OBJECT_VIEW:
      tag = CMDTAG_ALTER_VIEW;
      break;
    case OBJECT_MATVIEW:
      tag = CMDTAG_ALTER_MATERIALIZED_VIEW;
      break;
    case OBJECT_PUBLICATION:
      tag = CMDTAG_ALTER_PUBLICATION;
      break;
    case OBJECT_SUBSCRIPTION:
      tag = CMDTAG_ALTER_SUBSCRIPTION;
      break;
    case OBJECT_STATISTIC_EXT:
      tag = CMDTAG_ALTER_STATISTICS;
      break;
    default:
      tag = CMDTAG_UNKNOWN;
      break;
  }
  return tag;
}

/**
 * CreateCommandTag
 *   utility to get a CommandTag for the command operation,
 *   given either a raw (un-analyzed) parsetree, an analyzed Query,
 *   or a PlannedStmt.
 *
 * This must handle all command types, but since the vast majority
 * of 'em are utility commands, it seems sensible to keep it here.
 */
export function CreateCommandTag(parsetree: Node): CommandTag {
  let tag: CommandTag = 0;
  switch (parsetree.type) {
    // recurse if we're given a RawStmt
    case T_RawStmt:
      tag = CreateCommandTag((parsetree as any as RawStmt).stmt);
      break;
    // raw plannable queries
    case T_InsertStmt:
      tag = CMDTAG_INSERT;
      break;
    case T_DeleteStmt:
      tag = CMDTAG_DELETE;
      break;
    case T_UpdateStmt:
      tag = CMDTAG_UPDATE;
      break;
    case T_MergeStmt:
      tag = CMDTAG_MERGE;
      break;
    case T_SelectStmt:
      tag = CMDTAG_SELECT;
      break;
    case T_PLAssignStmt:
      tag = CMDTAG_SELECT;
      break;
    // utility statements --- same whether raw or cooked
    case T_TransactionStmt:
      {
        const stmt: TransactionStmt = parsetree as any as TransactionStmt;
        switch (stmt.kind) {
          case TRANS_STMT_BEGIN:
            tag = CMDTAG_BEGIN;
            break;
          case TRANS_STMT_START:
            tag = CMDTAG_START_TRANSACTION;
            break;
          case TRANS_STMT_COMMIT:
            tag = CMDTAG_COMMIT;
            break;
          case TRANS_STMT_ROLLBACK:
          case TRANS_STMT_ROLLBACK_TO:
            tag = CMDTAG_ROLLBACK;
            break;
          case TRANS_STMT_SAVEPOINT:
            tag = CMDTAG_SAVEPOINT;
            break;
          case TRANS_STMT_RELEASE:
            tag = CMDTAG_RELEASE;
            break;
          case TRANS_STMT_PREPARE:
            tag = CMDTAG_PREPARE_TRANSACTION;
            break;
          case TRANS_STMT_COMMIT_PREPARED:
            tag = CMDTAG_COMMIT_PREPARED;
            break;
          case TRANS_STMT_ROLLBACK_PREPARED:
            tag = CMDTAG_ROLLBACK_PREPARED;
            break;
          default:
            tag = CMDTAG_UNKNOWN;
            break;
        }
      }
      break;
    case T_DeclareCursorStmt:
      tag = CMDTAG_DECLARE_CURSOR;
      break;
    case T_ClosePortalStmt:
      {
        const stmt: ClosePortalStmt = parsetree as any as ClosePortalStmt;
        if (stmt.portalname === null) {
          tag = CMDTAG_CLOSE_CURSOR_ALL;
        } else {
          tag = CMDTAG_CLOSE_CURSOR;
        }
      }
      break;
    case T_FetchStmt:
      {
        const stmt: FetchStmt = parsetree as any as FetchStmt;
        tag = (stmt.ismove ? CMDTAG_MOVE : CMDTAG_FETCH) >>> 0;
      }
      break;
    case T_CreateDomainStmt:
      tag = CMDTAG_CREATE_DOMAIN;
      break;
    case T_CreateSchemaStmt:
      tag = CMDTAG_CREATE_SCHEMA;
      break;
    case T_CreateStmt:
      tag = CMDTAG_CREATE_TABLE;
      break;
    case T_CreateTableSpaceStmt:
      tag = CMDTAG_CREATE_TABLESPACE;
      break;
    case T_DropTableSpaceStmt:
      tag = CMDTAG_DROP_TABLESPACE;
      break;
    case T_AlterTableSpaceOptionsStmt:
      tag = CMDTAG_ALTER_TABLESPACE;
      break;
    case T_CreateExtensionStmt:
      tag = CMDTAG_CREATE_EXTENSION;
      break;
    case T_AlterExtensionStmt:
      tag = CMDTAG_ALTER_EXTENSION;
      break;
    case T_AlterExtensionContentsStmt:
      tag = CMDTAG_ALTER_EXTENSION;
      break;
    case T_CreateFdwStmt:
      tag = CMDTAG_CREATE_FOREIGN_DATA_WRAPPER;
      break;
    case T_AlterFdwStmt:
      tag = CMDTAG_ALTER_FOREIGN_DATA_WRAPPER;
      break;
    case T_CreateForeignServerStmt:
      tag = CMDTAG_CREATE_SERVER;
      break;
    case T_AlterForeignServerStmt:
      tag = CMDTAG_ALTER_SERVER;
      break;
    case T_CreateUserMappingStmt:
      tag = CMDTAG_CREATE_USER_MAPPING;
      break;
    case T_AlterUserMappingStmt:
      tag = CMDTAG_ALTER_USER_MAPPING;
      break;
    case T_DropUserMappingStmt:
      tag = CMDTAG_DROP_USER_MAPPING;
      break;
    case T_CreateForeignTableStmt:
      tag = CMDTAG_CREATE_FOREIGN_TABLE;
      break;
    case T_ImportForeignSchemaStmt:
      tag = CMDTAG_IMPORT_FOREIGN_SCHEMA;
      break;
    case T_DropStmt:
      switch ((parsetree as any as DropStmt).removeType) {
        case OBJECT_TABLE:
          tag = CMDTAG_DROP_TABLE;
          break;
        case OBJECT_SEQUENCE:
          tag = CMDTAG_DROP_SEQUENCE;
          break;
        case OBJECT_VIEW:
          tag = CMDTAG_DROP_VIEW;
          break;
        case OBJECT_MATVIEW:
          tag = CMDTAG_DROP_MATERIALIZED_VIEW;
          break;
        case OBJECT_INDEX:
          tag = CMDTAG_DROP_INDEX;
          break;
        case OBJECT_TYPE:
          tag = CMDTAG_DROP_TYPE;
          break;
        case OBJECT_DOMAIN:
          tag = CMDTAG_DROP_DOMAIN;
          break;
        case OBJECT_COLLATION:
          tag = CMDTAG_DROP_COLLATION;
          break;
        case OBJECT_CONVERSION:
          tag = CMDTAG_DROP_CONVERSION;
          break;
        case OBJECT_SCHEMA:
          tag = CMDTAG_DROP_SCHEMA;
          break;
        case OBJECT_TSPARSER:
          tag = CMDTAG_DROP_TEXT_SEARCH_PARSER;
          break;
        case OBJECT_TSDICTIONARY:
          tag = CMDTAG_DROP_TEXT_SEARCH_DICTIONARY;
          break;
        case OBJECT_TSTEMPLATE:
          tag = CMDTAG_DROP_TEXT_SEARCH_TEMPLATE;
          break;
        case OBJECT_TSCONFIGURATION:
          tag = CMDTAG_DROP_TEXT_SEARCH_CONFIGURATION;
          break;
        case OBJECT_FOREIGN_TABLE:
          tag = CMDTAG_DROP_FOREIGN_TABLE;
          break;
        case OBJECT_EXTENSION:
          tag = CMDTAG_DROP_EXTENSION;
          break;
        case OBJECT_FUNCTION:
          tag = CMDTAG_DROP_FUNCTION;
          break;
        case OBJECT_PROCEDURE:
          tag = CMDTAG_DROP_PROCEDURE;
          break;
        case OBJECT_ROUTINE:
          tag = CMDTAG_DROP_ROUTINE;
          break;
        case OBJECT_AGGREGATE:
          tag = CMDTAG_DROP_AGGREGATE;
          break;
        case OBJECT_OPERATOR:
          tag = CMDTAG_DROP_OPERATOR;
          break;
        case OBJECT_LANGUAGE:
          tag = CMDTAG_DROP_LANGUAGE;
          break;
        case OBJECT_CAST:
          tag = CMDTAG_DROP_CAST;
          break;
        case OBJECT_TRIGGER:
          tag = CMDTAG_DROP_TRIGGER;
          break;
        case OBJECT_EVENT_TRIGGER:
          tag = CMDTAG_DROP_EVENT_TRIGGER;
          break;
        case OBJECT_RULE:
          tag = CMDTAG_DROP_RULE;
          break;
        case OBJECT_FDW:
          tag = CMDTAG_DROP_FOREIGN_DATA_WRAPPER;
          break;
        case OBJECT_FOREIGN_SERVER:
          tag = CMDTAG_DROP_SERVER;
          break;
        case OBJECT_OPCLASS:
          tag = CMDTAG_DROP_OPERATOR_CLASS;
          break;
        case OBJECT_OPFAMILY:
          tag = CMDTAG_DROP_OPERATOR_FAMILY;
          break;
        case OBJECT_POLICY:
          tag = CMDTAG_DROP_POLICY;
          break;
        case OBJECT_TRANSFORM:
          tag = CMDTAG_DROP_TRANSFORM;
          break;
        case OBJECT_ACCESS_METHOD:
          tag = CMDTAG_DROP_ACCESS_METHOD;
          break;
        case OBJECT_PUBLICATION:
          tag = CMDTAG_DROP_PUBLICATION;
          break;
        case OBJECT_STATISTIC_EXT:
          tag = CMDTAG_DROP_STATISTICS;
          break;
        default:
          tag = CMDTAG_UNKNOWN;
      }
      break;
    case T_TruncateStmt:
      tag = CMDTAG_TRUNCATE_TABLE;
      break;
    case T_CommentStmt:
      tag = CMDTAG_COMMENT;
      break;
    case T_SecLabelStmt:
      tag = CMDTAG_SECURITY_LABEL;
      break;
    case T_CopyStmt:
      tag = CMDTAG_COPY;
      break;
    case T_RenameStmt:
      // When the column is renamed, the command tag is created from its
      // relation type
      tag = AlterObjectTypeCommandTag((parsetree as any as RenameStmt).renameType === OBJECT_COLUMN ? (parsetree as any as RenameStmt).relationType : (parsetree as any as RenameStmt).renameType);
      break;
    case T_AlterObjectDependsStmt:
      tag = AlterObjectTypeCommandTag((parsetree as any as AlterObjectDependsStmt).objectType);
      break;
    case T_AlterObjectSchemaStmt:
      tag = AlterObjectTypeCommandTag((parsetree as any as AlterObjectSchemaStmt).objectType);
      break;
    case T_AlterOwnerStmt:
      tag = AlterObjectTypeCommandTag((parsetree as any as AlterOwnerStmt).objectType);
      break;
    case T_AlterTableMoveAllStmt:
      tag = AlterObjectTypeCommandTag((parsetree as any as AlterTableMoveAllStmt).objtype);
      break;
    case T_AlterTableStmt:
      tag = AlterObjectTypeCommandTag((parsetree as any as AlterTableStmt).objtype);
      break;
    case T_AlterDomainStmt:
      tag = CMDTAG_ALTER_DOMAIN;
      break;
    case T_AlterFunctionStmt:
      switch ((parsetree as any as AlterFunctionStmt).objtype) {
        case OBJECT_FUNCTION:
          tag = CMDTAG_ALTER_FUNCTION;
          break;
        case OBJECT_PROCEDURE:
          tag = CMDTAG_ALTER_PROCEDURE;
          break;
        case OBJECT_ROUTINE:
          tag = CMDTAG_ALTER_ROUTINE;
          break;
        default:
          tag = CMDTAG_UNKNOWN;
      }
      break;
    case T_GrantStmt:
      {
        const stmt: GrantStmt = parsetree as any as GrantStmt;
        tag = (stmt.is_grant ? CMDTAG_GRANT : CMDTAG_REVOKE) >>> 0;
      }
      break;
    case T_GrantRoleStmt:
      {
        const stmt: GrantRoleStmt = parsetree as any as GrantRoleStmt;
        tag = (stmt.is_grant ? CMDTAG_GRANT_ROLE : CMDTAG_REVOKE_ROLE) >>> 0;
      }
      break;
    case T_AlterDefaultPrivilegesStmt:
      tag = CMDTAG_ALTER_DEFAULT_PRIVILEGES;
      break;
    case T_DefineStmt:
      switch ((parsetree as any as DefineStmt).kind) {
        case OBJECT_AGGREGATE:
          tag = CMDTAG_CREATE_AGGREGATE;
          break;
        case OBJECT_OPERATOR:
          tag = CMDTAG_CREATE_OPERATOR;
          break;
        case OBJECT_TYPE:
          tag = CMDTAG_CREATE_TYPE;
          break;
        case OBJECT_TSPARSER:
          tag = CMDTAG_CREATE_TEXT_SEARCH_PARSER;
          break;
        case OBJECT_TSDICTIONARY:
          tag = CMDTAG_CREATE_TEXT_SEARCH_DICTIONARY;
          break;
        case OBJECT_TSTEMPLATE:
          tag = CMDTAG_CREATE_TEXT_SEARCH_TEMPLATE;
          break;
        case OBJECT_TSCONFIGURATION:
          tag = CMDTAG_CREATE_TEXT_SEARCH_CONFIGURATION;
          break;
        case OBJECT_COLLATION:
          tag = CMDTAG_CREATE_COLLATION;
          break;
        case OBJECT_ACCESS_METHOD:
          tag = CMDTAG_CREATE_ACCESS_METHOD;
          break;
        default:
          tag = CMDTAG_UNKNOWN;
      }
      break;
    case T_CompositeTypeStmt:
      tag = CMDTAG_CREATE_TYPE;
      break;
    case T_CreateEnumStmt:
      tag = CMDTAG_CREATE_TYPE;
      break;
    case T_CreateRangeStmt:
      tag = CMDTAG_CREATE_TYPE;
      break;
    case T_AlterEnumStmt:
      tag = CMDTAG_ALTER_TYPE;
      break;
    case T_ViewStmt:
      tag = CMDTAG_CREATE_VIEW;
      break;
    case T_CreateFunctionStmt:
      if ((parsetree as any as CreateFunctionStmt).is_procedure) {
        tag = CMDTAG_CREATE_PROCEDURE;
      } else {
        tag = CMDTAG_CREATE_FUNCTION;
      }
      break;
    case T_IndexStmt:
      tag = CMDTAG_CREATE_INDEX;
      break;
    case T_RuleStmt:
      tag = CMDTAG_CREATE_RULE;
      break;
    case T_CreateSeqStmt:
      tag = CMDTAG_CREATE_SEQUENCE;
      break;
    case T_AlterSeqStmt:
      tag = CMDTAG_ALTER_SEQUENCE;
      break;
    case T_DoStmt:
      tag = CMDTAG_DO;
      break;
    case T_CreatedbStmt:
      tag = CMDTAG_CREATE_DATABASE;
      break;
    case T_AlterDatabaseStmt:
    case T_AlterDatabaseRefreshCollStmt:
    case T_AlterDatabaseSetStmt:
      tag = CMDTAG_ALTER_DATABASE;
      break;
    case T_DropdbStmt:
      tag = CMDTAG_DROP_DATABASE;
      break;
    case T_NotifyStmt:
      tag = CMDTAG_NOTIFY;
      break;
    case T_ListenStmt:
      tag = CMDTAG_LISTEN;
      break;
    case T_UnlistenStmt:
      tag = CMDTAG_UNLISTEN;
      break;
    case T_LoadStmt:
      tag = CMDTAG_LOAD;
      break;
    case T_CallStmt:
      tag = CMDTAG_CALL;
      break;
    case T_VacuumStmt:
      if ((parsetree as any as VacuumStmt).is_vacuumcmd) {
        tag = CMDTAG_VACUUM;
      } else {
        tag = CMDTAG_ANALYZE;
      }
      break;
    case T_RepackStmt:
      if ((parsetree as any as RepackStmt).command === REPACK_COMMAND_CLUSTER) {
        tag = CMDTAG_CLUSTER;
      } else {
        tag = CMDTAG_REPACK;
      }
      break;
    case T_ExplainStmt:
      tag = CMDTAG_EXPLAIN;
      break;
    case T_CreateTableAsStmt:
      switch ((parsetree as any as CreateTableAsStmt).objtype) {
        case OBJECT_TABLE:
          if ((parsetree as any as CreateTableAsStmt).is_select_into) {
            tag = CMDTAG_SELECT_INTO;
          } else {
            tag = CMDTAG_CREATE_TABLE_AS;
          }
          break;
        case OBJECT_MATVIEW:
          tag = CMDTAG_CREATE_MATERIALIZED_VIEW;
          break;
        default:
          tag = CMDTAG_UNKNOWN;
      }
      break;
    case T_RefreshMatViewStmt:
      tag = CMDTAG_REFRESH_MATERIALIZED_VIEW;
      break;
    case T_AlterSystemStmt:
      tag = CMDTAG_ALTER_SYSTEM;
      break;
    case T_VariableSetStmt:
      switch ((parsetree as any as VariableSetStmt).kind) {
        case VAR_SET_VALUE:
        case VAR_SET_CURRENT:
        case VAR_SET_DEFAULT:
        case VAR_SET_MULTI:
          tag = CMDTAG_SET;
          break;
        case VAR_RESET:
        case VAR_RESET_ALL:
          tag = CMDTAG_RESET;
          break;
        default:
          tag = CMDTAG_UNKNOWN;
      }
      break;
    case T_VariableShowStmt:
      tag = CMDTAG_SHOW;
      break;
    case T_DiscardStmt:
      switch ((parsetree as any as DiscardStmt).target) {
        case DISCARD_ALL:
          tag = CMDTAG_DISCARD_ALL;
          break;
        case DISCARD_PLANS:
          tag = CMDTAG_DISCARD_PLANS;
          break;
        case DISCARD_TEMP:
          tag = CMDTAG_DISCARD_TEMP;
          break;
        case DISCARD_SEQUENCES:
          tag = CMDTAG_DISCARD_SEQUENCES;
          break;
        default:
          tag = CMDTAG_UNKNOWN;
      }
      break;
    case T_CreateTransformStmt:
      tag = CMDTAG_CREATE_TRANSFORM;
      break;
    case T_CreateTrigStmt:
      tag = CMDTAG_CREATE_TRIGGER;
      break;
    case T_CreateEventTrigStmt:
      tag = CMDTAG_CREATE_EVENT_TRIGGER;
      break;
    case T_AlterEventTrigStmt:
      tag = CMDTAG_ALTER_EVENT_TRIGGER;
      break;
    case T_CreatePLangStmt:
      tag = CMDTAG_CREATE_LANGUAGE;
      break;
    case T_CreateRoleStmt:
      tag = CMDTAG_CREATE_ROLE;
      break;
    case T_AlterRoleStmt:
      tag = CMDTAG_ALTER_ROLE;
      break;
    case T_AlterRoleSetStmt:
      tag = CMDTAG_ALTER_ROLE;
      break;
    case T_DropRoleStmt:
      tag = CMDTAG_DROP_ROLE;
      break;
    case T_DropOwnedStmt:
      tag = CMDTAG_DROP_OWNED;
      break;
    case T_ReassignOwnedStmt:
      tag = CMDTAG_REASSIGN_OWNED;
      break;
    case T_LockStmt:
      tag = CMDTAG_LOCK_TABLE;
      break;
    case T_ConstraintsSetStmt:
      tag = CMDTAG_SET_CONSTRAINTS;
      break;
    case T_CheckPointStmt:
      tag = CMDTAG_CHECKPOINT;
      break;
    case T_ReindexStmt:
      tag = CMDTAG_REINDEX;
      break;
    case T_CreateConversionStmt:
      tag = CMDTAG_CREATE_CONVERSION;
      break;
    case T_CreateCastStmt:
      tag = CMDTAG_CREATE_CAST;
      break;
    case T_CreateOpClassStmt:
      tag = CMDTAG_CREATE_OPERATOR_CLASS;
      break;
    case T_CreateOpFamilyStmt:
      tag = CMDTAG_CREATE_OPERATOR_FAMILY;
      break;
    case T_AlterOpFamilyStmt:
      tag = CMDTAG_ALTER_OPERATOR_FAMILY;
      break;
    case T_AlterOperatorStmt:
      tag = CMDTAG_ALTER_OPERATOR;
      break;
    case T_AlterTypeStmt:
      tag = CMDTAG_ALTER_TYPE;
      break;
    case T_AlterTSDictionaryStmt:
      tag = CMDTAG_ALTER_TEXT_SEARCH_DICTIONARY;
      break;
    case T_AlterTSConfigurationStmt:
      tag = CMDTAG_ALTER_TEXT_SEARCH_CONFIGURATION;
      break;
    case T_CreatePolicyStmt:
      tag = CMDTAG_CREATE_POLICY;
      break;
    case T_AlterPolicyStmt:
      tag = CMDTAG_ALTER_POLICY;
      break;
    case T_CreateAmStmt:
      tag = CMDTAG_CREATE_ACCESS_METHOD;
      break;
    case T_CreatePublicationStmt:
      tag = CMDTAG_CREATE_PUBLICATION;
      break;
    case T_AlterPublicationStmt:
      tag = CMDTAG_ALTER_PUBLICATION;
      break;
    case T_CreateSubscriptionStmt:
      tag = CMDTAG_CREATE_SUBSCRIPTION;
      break;
    case T_AlterSubscriptionStmt:
      tag = CMDTAG_ALTER_SUBSCRIPTION;
      break;
    case T_DropSubscriptionStmt:
      tag = CMDTAG_DROP_SUBSCRIPTION;
      break;
    case T_AlterCollationStmt:
      tag = CMDTAG_ALTER_COLLATION;
      break;
    case T_PrepareStmt:
      tag = CMDTAG_PREPARE;
      break;
    case T_ExecuteStmt:
      tag = CMDTAG_EXECUTE;
      break;
    case T_CreateStatsStmt:
      tag = CMDTAG_CREATE_STATISTICS;
      break;
    case T_AlterStatsStmt:
      tag = CMDTAG_ALTER_STATISTICS;
      break;
    case T_DeallocateStmt:
      {
        const stmt: DeallocateStmt = parsetree as any as DeallocateStmt;
        if (stmt.name === null) {
          tag = CMDTAG_DEALLOCATE_ALL;
        } else {
          tag = CMDTAG_DEALLOCATE;
        }
      }
      break;
    case T_WaitStmt:
      tag = CMDTAG_WAIT;
      break;
    // already-planned queries
    case T_PlannedStmt:
      {
        const stmt: PlannedStmt = parsetree as any as PlannedStmt;
        switch (stmt.commandType) {
          case CMD_SELECT:
            // We take a little extra care here so that the result
            // will be useful for complaints about read-only
            // statements
            if (stmt.rowMarks !== null) {
              // not 100% but probably close enough
              switch (list_nth_cell(stmt.rowMarks, 0).ptr_value.strength) {
                case LCS_FORKEYSHARE:
                  tag = CMDTAG_SELECT_FOR_KEY_SHARE;
                  break;
                case LCS_FORSHARE:
                  tag = CMDTAG_SELECT_FOR_SHARE;
                  break;
                case LCS_FORNOKEYUPDATE:
                  tag = CMDTAG_SELECT_FOR_NO_KEY_UPDATE;
                  break;
                case LCS_FORUPDATE:
                  tag = CMDTAG_SELECT_FOR_UPDATE;
                  break;
                default:
                  tag = CMDTAG_SELECT;
                  break;
              }
            } else {
              tag = CMDTAG_SELECT;
            }
            break;
          case CMD_UPDATE:
            tag = CMDTAG_UPDATE;
            break;
          case CMD_INSERT:
            tag = CMDTAG_INSERT;
            break;
          case CMD_DELETE:
            tag = CMDTAG_DELETE;
            break;
          case CMD_MERGE:
            tag = CMDTAG_MERGE;
            break;
          case CMD_UTILITY:
            tag = CreateCommandTag(stmt.utilityStmt);
            break;
          default:
            elog(19, $c, 3188, 'CreateCommandTag')?.("unrecognized commandType: %d", stmt.commandType | 0);
            tag = CMDTAG_UNKNOWN;
            break;
        }
      }
      break;
    // parsed-and-rewritten-but-not-planned queries
    case T_Query:
      {
        const stmt: Query = parsetree as any as Query;
        switch (stmt.commandType) {
          case CMD_SELECT:
            // We take a little extra care here so that the result
            // will be useful for complaints about read-only
            // statements
            if (stmt.rowMarks !== null) {
              // not 100% but probably close enough
              switch (list_nth_cell(stmt.rowMarks, 0).ptr_value.strength) {
                case LCS_FORKEYSHARE:
                  tag = CMDTAG_SELECT_FOR_KEY_SHARE;
                  break;
                case LCS_FORSHARE:
                  tag = CMDTAG_SELECT_FOR_SHARE;
                  break;
                case LCS_FORNOKEYUPDATE:
                  tag = CMDTAG_SELECT_FOR_NO_KEY_UPDATE;
                  break;
                case LCS_FORUPDATE:
                  tag = CMDTAG_SELECT_FOR_UPDATE;
                  break;
                default:
                  tag = CMDTAG_UNKNOWN;
                  break;
              }
            } else {
              tag = CMDTAG_SELECT;
            }
            break;
          case CMD_UPDATE:
            tag = CMDTAG_UPDATE;
            break;
          case CMD_INSERT:
            tag = CMDTAG_INSERT;
            break;
          case CMD_DELETE:
            tag = CMDTAG_DELETE;
            break;
          case CMD_MERGE:
            tag = CMDTAG_MERGE;
            break;
          case CMD_UTILITY:
            tag = CreateCommandTag(stmt.utilityStmt);
            break;
          default:
            elog(19, $c, 3251, 'CreateCommandTag')?.("unrecognized commandType: %d", stmt.commandType | 0);
            tag = CMDTAG_UNKNOWN;
            break;
        }
      }
      break;
    default:
      elog(19, $c, 3260, 'CreateCommandTag')?.("unrecognized node type: %d", parsetree.type | 0);
      tag = CMDTAG_UNKNOWN;
      break;
  }
  return tag;
}

/**
 * GetCommandLogLevel
 *   utility to get the minimum log_statement level for a command,
 *   given either a raw (un-analyzed) parsetree, an analyzed Query,
 *   or a PlannedStmt.
 *
 * This must handle all command types, but since the vast majority
 * of 'em are utility commands, it seems sensible to keep it here.
 */
export function GetCommandLogLevel(parsetree: Node): LogStmtLevel {
  let lev: LogStmtLevel = 0;
  switch (parsetree.type) {
    // recurse if we're given a RawStmt
    case T_RawStmt:
      lev = GetCommandLogLevel((parsetree as any as RawStmt).stmt);
      break;
    // raw plannable queries
    case T_InsertStmt:
    case T_DeleteStmt:
    case T_UpdateStmt:
    case T_MergeStmt:
      lev = LOGSTMT_MOD;
      break;
    case T_SelectStmt:
      if ((parsetree as any as SelectStmt).intoClause) {
        lev = LOGSTMT_DDL; // SELECT INTO
      } else {
        lev = LOGSTMT_ALL;
      }
      break;
    case T_PLAssignStmt:
      lev = LOGSTMT_ALL;
      break;
    // utility statements --- same whether raw or cooked
    case T_TransactionStmt:
      lev = LOGSTMT_ALL;
      break;
    case T_DeclareCursorStmt:
      lev = LOGSTMT_ALL;
      break;
    case T_ClosePortalStmt:
      lev = LOGSTMT_ALL;
      break;
    case T_FetchStmt:
      lev = LOGSTMT_ALL;
      break;
    case T_CreateSchemaStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CreateStmt:
    case T_CreateForeignTableStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CreateTableSpaceStmt:
    case T_DropTableSpaceStmt:
    case T_AlterTableSpaceOptionsStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CreateExtensionStmt:
    case T_AlterExtensionStmt:
    case T_AlterExtensionContentsStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CreateFdwStmt:
    case T_AlterFdwStmt:
    case T_CreateForeignServerStmt:
    case T_AlterForeignServerStmt:
    case T_CreateUserMappingStmt:
    case T_AlterUserMappingStmt:
    case T_DropUserMappingStmt:
    case T_ImportForeignSchemaStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_DropStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_TruncateStmt:
      lev = LOGSTMT_MOD;
      break;
    case T_CommentStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_SecLabelStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CopyStmt:
      if ((parsetree as any as CopyStmt).is_from) {
        lev = LOGSTMT_MOD;
      } else {
        lev = LOGSTMT_ALL;
      }
      break;
    case T_PrepareStmt:
      {
        const stmt: PrepareStmt = parsetree as any as PrepareStmt;
        // Look through a PREPARE to the contained stmt
        lev = GetCommandLogLevel(stmt.query);
      }
      break;
    case T_ExecuteStmt:
      {
        const stmt: ExecuteStmt = parsetree as any as ExecuteStmt;
        let ps: PreparedStatement = null;
        // Look through an EXECUTE to the referenced stmt
        ps = FetchPreparedStatement(stmt.name, false);
        if (ps !== null && ps.plansource.raw_parse_tree !== null) {
          lev = GetCommandLogLevel(ps.plansource.raw_parse_tree.stmt);
        } else {
          lev = LOGSTMT_ALL;
        }
      }
      break;
    case T_DeallocateStmt:
      lev = LOGSTMT_ALL;
      break;
    case T_RenameStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterObjectDependsStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterObjectSchemaStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterOwnerStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterOperatorStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterTypeStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterTableMoveAllStmt:
    case T_AlterTableStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterDomainStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_GrantStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_GrantRoleStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterDefaultPrivilegesStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_DefineStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CompositeTypeStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CreateEnumStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CreateRangeStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterEnumStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_ViewStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CreateFunctionStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterFunctionStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_IndexStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_RuleStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CreateSeqStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterSeqStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_DoStmt:
      lev = LOGSTMT_ALL;
      break;
    case T_CreatedbStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterDatabaseStmt:
    case T_AlterDatabaseRefreshCollStmt:
    case T_AlterDatabaseSetStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_DropdbStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_NotifyStmt:
      lev = LOGSTMT_ALL;
      break;
    case T_ListenStmt:
      lev = LOGSTMT_ALL;
      break;
    case T_UnlistenStmt:
      lev = LOGSTMT_ALL;
      break;
    case T_LoadStmt:
      lev = LOGSTMT_ALL;
      break;
    case T_CallStmt:
      lev = LOGSTMT_ALL;
      break;
    case T_RepackStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_VacuumStmt:
      lev = LOGSTMT_ALL;
      break;
    case T_ExplainStmt:
      {
        const stmt: ExplainStmt = parsetree as any as ExplainStmt;
        let analyze: boolean = false;
        let lc: ListCell = null;
        // Look through an EXPLAIN ANALYZE to the contained stmt
        for (let lc__state = { l: stmt.options, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const opt: DefElem = lc.ptr_value;
          if (strcmp(opt.defname, $("analyze")) === 0) {
            analyze = defGetBoolean(opt);
          }
          // don't "break", as explain.c will use the last value
        }
        if (analyze) {
          return GetCommandLogLevel(stmt.query);
        }
        // Plain EXPLAIN isn't so interesting
        lev = LOGSTMT_ALL;
      }
      break;
    case T_CreateTableAsStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_RefreshMatViewStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterSystemStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_VariableSetStmt:
      lev = LOGSTMT_ALL;
      break;
    case T_VariableShowStmt:
      lev = LOGSTMT_ALL;
      break;
    case T_DiscardStmt:
      lev = LOGSTMT_ALL;
      break;
    case T_CreateTrigStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CreateEventTrigStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterEventTrigStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CreatePLangStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CreateDomainStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CreateRoleStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterRoleStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterRoleSetStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_DropRoleStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_DropOwnedStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_ReassignOwnedStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_LockStmt:
      lev = LOGSTMT_ALL;
      break;
    case T_ConstraintsSetStmt:
      lev = LOGSTMT_ALL;
      break;
    case T_CheckPointStmt:
      lev = LOGSTMT_ALL;
      break;
    case T_ReindexStmt:
      lev = LOGSTMT_ALL; // should this be DDL?
      break;
    case T_CreateConversionStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CreateCastStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CreateOpClassStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CreateOpFamilyStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CreateTransformStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterOpFamilyStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CreatePolicyStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterPolicyStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterTSDictionaryStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterTSConfigurationStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CreateAmStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CreatePublicationStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterPublicationStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CreateSubscriptionStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterSubscriptionStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_DropSubscriptionStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_CreateStatsStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterStatsStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_AlterCollationStmt:
      lev = LOGSTMT_DDL;
      break;
    case T_WaitStmt:
      lev = LOGSTMT_ALL;
      break;
    // already-planned queries
    case T_PlannedStmt:
      {
        const stmt: PlannedStmt = parsetree as any as PlannedStmt;
        switch (stmt.commandType) {
          case CMD_SELECT:
            lev = LOGSTMT_ALL;
            break;
          case CMD_UPDATE:
          case CMD_INSERT:
          case CMD_DELETE:
          case CMD_MERGE:
            lev = LOGSTMT_MOD;
            break;
          case CMD_UTILITY:
            lev = GetCommandLogLevel(stmt.utilityStmt);
            break;
          default:
            elog(19, $c, 3758, 'GetCommandLogLevel')?.("unrecognized commandType: %d", stmt.commandType | 0);
            lev = LOGSTMT_ALL;
            break;
        }
      }
      break;
    // parsed-and-rewritten-but-not-planned queries
    case T_Query:
      {
        const stmt: Query = parsetree as any as Query;
        switch (stmt.commandType) {
          case CMD_SELECT:
            lev = LOGSTMT_ALL;
            break;
          case CMD_UPDATE:
          case CMD_INSERT:
          case CMD_DELETE:
          case CMD_MERGE:
            lev = LOGSTMT_MOD;
            break;
          case CMD_UTILITY:
            lev = GetCommandLogLevel(stmt.utilityStmt);
            break;
          default:
            elog(19, $c, 3789, 'GetCommandLogLevel')?.("unrecognized commandType: %d", stmt.commandType | 0);
            lev = LOGSTMT_ALL;
            break;
        }
      }
      break;
    default:
      elog(19, $c, 3798, 'GetCommandLogLevel')?.("unrecognized node type: %d", parsetree.type | 0);
      lev = LOGSTMT_ALL;
      break;
  }
  return lev;
}
