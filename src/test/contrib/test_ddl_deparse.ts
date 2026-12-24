// test_ddl_deparse.c
//   Support functions for the test_ddl_deparse module
//
// Copyright (c) 2014-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_ddl_deparse/test_ddl_deparse.c
import { getObjectDescription } from '../../backend/catalog/objectaddress.ts';
import { currentEventTriggerState } from '../../backend/commands/event_trigger.ts';
import { cstring_to_text } from '../../backend/utils/adt/varlena.ts';
import { InitMaterializedSRF } from '../../backend/utils/fmgr/funcapi.ts';
import { tuplestore_putvalues } from '../../backend/utils/sort/tuplestore.ts';
import { psprintf } from '../../common/psprintf.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { AT_AddColumn, AT_AddColumnToView, AT_AddConstraint, AT_AddIdentity, AT_AddIndex, AT_AddIndexConstraint, AT_AddInherit, AT_AddOf, AT_AlterColumnGenericOptions, AT_AlterColumnType, AT_AlterConstraint, AT_AttachPartition, AT_ChangeOwner, AT_ClusterOn, AT_ColumnDefault, AT_CookedColumnDefault, AT_DetachPartition, AT_DetachPartitionFinalize, AT_DisableRowSecurity, AT_DisableRule, AT_DisableTrig, AT_DisableTrigAll, AT_DisableTrigUser, AT_DropCluster, AT_DropColumn, AT_DropConstraint, AT_DropExpression, AT_DropIdentity, AT_DropInherit, AT_DropNotNull, AT_DropOf, AT_DropOids, AT_EnableAlwaysRule, AT_EnableAlwaysTrig, AT_EnableReplicaRule, AT_EnableReplicaTrig, AT_EnableRowSecurity, AT_EnableRule, AT_EnableTrig, AT_EnableTrigAll, AT_EnableTrigUser, AT_ForceRowSecurity, AT_GenericOptions, AT_NoForceRowSecurity, AT_ReAddComment, AT_ReAddConstraint, AT_ReAddDomainConstraint, AT_ReAddIndex, AT_ReAddStatistics, AT_ReplaceRelOptions, AT_ReplicaIdentity, AT_ResetOptions, AT_ResetRelOptions, AT_SetAccessMethod, AT_SetCompression, AT_SetExpression, AT_SetIdentity, AT_SetLogged, AT_SetNotNull, AT_SetOptions, AT_SetRelOptions, AT_SetStatistics, AT_SetStorage, AT_SetTableSpace, AT_SetUnLogged, AT_ValidateConstraint } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { SCT_AlterDefaultPrivileges, SCT_AlterOpFamily, SCT_AlterTSConfig, SCT_AlterTable, SCT_CreateOpClass, SCT_Grant, SCT_Simple } from '../../include/tcop/deparse_utility.ts';
import { CreateCommandName } from '../../include/tcop/utility.inline.ts';
import { $, Arr, Datum, Ptr, charArray, fillAs, newArray, struct } from '../../runtime/c.ts';
import { DatumGetPointer } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { AlterTableCmd } from '../../include/nodes/parsenodes.ts';
import type { ForEachState } from '../../include/nodes/pg_list.ts';
import type { CollectedATSubcmd, CollectedCommand } from '../../include/tcop/deparse_utility.ts';

/** For error reports. */
const $c = 'test_ddl_deparse.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_get_command_type$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_get_command_type(): Pg_finfo_record {
  return pg_finfo_get_command_type$my_finfo;
}

let pg_finfo_get_command_tag$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_get_command_tag(): Pg_finfo_record {
  return pg_finfo_get_command_tag$my_finfo;
}

let pg_finfo_get_altertable_subcmdinfo$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_get_altertable_subcmdinfo(): Pg_finfo_record {
  return pg_finfo_get_altertable_subcmdinfo$my_finfo;
}

/**
 * Return the textual representation of the struct type used to represent a
 * command in struct CollectedCommand format.
 */
export function get_command_type(fcinfo: FunctionCallInfoBaseData): Datum {
  const cmd: CollectedCommand = ListCell.at(currentEventTriggerState.commandList.elements, Number(fcinfo.args[0].value) - 1).ptr_value;
  let type: Ptr = null;
  switch (cmd.type) {
    case SCT_Simple:
      type = $("simple");
      break;
    case SCT_AlterTable:
      type = $("alter table");
      break;
    case SCT_Grant:
      type = $("grant");
      break;
    case SCT_AlterOpFamily:
      type = $("alter operator family");
      break;
    case SCT_AlterDefaultPrivileges:
      type = $("alter default privileges");
      break;
    case SCT_CreateOpClass:
      type = $("create operator class");
      break;
    case SCT_AlterTSConfig:
      type = $("alter text search configuration");
      break;
    default:
      type = $("unknown command type");
      break;
  }
  return cstring_to_text(type) ?? 0;
}

/**
 * Return the command tag corresponding to a parse node contained in a
 * CollectedCommand struct.
 */
export function get_command_tag(fcinfo: FunctionCallInfoBaseData): Datum {
  const cmd: CollectedCommand = ListCell.at(currentEventTriggerState.commandList.elements, Number(fcinfo.args[0].value) - 1).ptr_value;
  if (cmd.parsetree === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return cstring_to_text(CreateCommandName(cmd.parsetree)) ?? 0;
}

/**
 * Return a text array representation of the subcommands of an ALTER TABLE
 * command.
 */
export function get_altertable_subcmdinfo(fcinfo: FunctionCallInfoBaseData): Datum {
  const cmd: CollectedCommand = ListCell.at(currentEventTriggerState.commandList.elements, Number(fcinfo.args[0].value) - 1).ptr_value;
  let cell: ListCell = null;
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  if (cmd.type !== SCT_AlterTable) {
    throw elog(21, $c, 94, 'get_altertable_subcmdinfo')("command is not ALTER TABLE");
  }
  InitMaterializedSRF(fcinfo, 0);
  if (cmd.d.alterTable.subcmds === null) {
    throw elog(21, $c, 99, 'get_altertable_subcmdinfo')("empty alter table subcommand list");
  }
  for (let cell__state = { l: cmd.d.alterTable.subcmds, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const sub: CollectedATSubcmd = cell.ptr_value;
    const subcmd: AlterTableCmd = sub.parsetree as any as AlterTableCmd;
    let strtype: Ptr = $("unrecognized");
    const values = newArray<Datum>(2, 0);
    fillAs(values, "datum", 0, 16);
    const nulls = newArray(2, false);
    fillAs(nulls, "bool", 0, 2);
    switch (subcmd.subtype) {
      case AT_AddColumn:
        strtype = $("ADD COLUMN");
        break;
      case AT_AddColumnToView:
        strtype = $("ADD COLUMN TO VIEW");
        break;
      case AT_ColumnDefault:
        strtype = $("ALTER COLUMN SET DEFAULT");
        break;
      case AT_CookedColumnDefault:
        strtype = $("ALTER COLUMN SET DEFAULT (precooked)");
        break;
      case AT_DropNotNull:
        strtype = $("DROP NOT NULL");
        break;
      case AT_SetNotNull:
        strtype = $("SET NOT NULL");
        break;
      case AT_SetExpression:
        strtype = $("SET EXPRESSION");
        break;
      case AT_DropExpression:
        strtype = $("DROP EXPRESSION");
        break;
      case AT_SetStatistics:
        strtype = $("SET STATS");
        break;
      case AT_SetOptions:
        strtype = $("SET OPTIONS");
        break;
      case AT_ResetOptions:
        strtype = $("RESET OPTIONS");
        break;
      case AT_SetStorage:
        strtype = $("SET STORAGE");
        break;
      case AT_SetCompression:
        strtype = $("SET COMPRESSION");
        break;
      case AT_DropColumn:
        strtype = $("DROP COLUMN");
        break;
      case AT_AddIndex:
        strtype = $("ADD INDEX");
        break;
      case AT_ReAddIndex:
        strtype = $("(re) ADD INDEX");
        break;
      case AT_AddConstraint:
        strtype = $("ADD CONSTRAINT");
        break;
      case AT_ReAddConstraint:
        strtype = $("(re) ADD CONSTRAINT");
        break;
      case AT_ReAddDomainConstraint:
        strtype = $("(re) ADD DOMAIN CONSTRAINT");
        break;
      case AT_AlterConstraint:
        strtype = $("ALTER CONSTRAINT");
        break;
      case AT_ValidateConstraint:
        strtype = $("VALIDATE CONSTRAINT");
        break;
      case AT_AddIndexConstraint:
        strtype = $("ADD CONSTRAINT (using index)");
        break;
      case AT_DropConstraint:
        strtype = $("DROP CONSTRAINT");
        break;
      case AT_ReAddComment:
        strtype = $("(re) ADD COMMENT");
        break;
      case AT_AlterColumnType:
        strtype = $("ALTER COLUMN SET TYPE");
        break;
      case AT_AlterColumnGenericOptions:
        strtype = $("ALTER COLUMN SET OPTIONS");
        break;
      case AT_ChangeOwner:
        strtype = $("CHANGE OWNER");
        break;
      case AT_ClusterOn:
        strtype = $("CLUSTER");
        break;
      case AT_DropCluster:
        strtype = $("DROP CLUSTER");
        break;
      case AT_SetLogged:
        strtype = $("SET LOGGED");
        break;
      case AT_SetUnLogged:
        strtype = $("SET UNLOGGED");
        break;
      case AT_DropOids:
        strtype = $("DROP OIDS");
        break;
      case AT_SetAccessMethod:
        strtype = $("SET ACCESS METHOD");
        break;
      case AT_SetTableSpace:
        strtype = $("SET TABLESPACE");
        break;
      case AT_SetRelOptions:
        strtype = $("SET RELOPTIONS");
        break;
      case AT_ResetRelOptions:
        strtype = $("RESET RELOPTIONS");
        break;
      case AT_ReplaceRelOptions:
        strtype = $("REPLACE RELOPTIONS");
        break;
      case AT_EnableTrig:
        strtype = $("ENABLE TRIGGER");
        break;
      case AT_EnableAlwaysTrig:
        strtype = $("ENABLE TRIGGER (always)");
        break;
      case AT_EnableReplicaTrig:
        strtype = $("ENABLE TRIGGER (replica)");
        break;
      case AT_DisableTrig:
        strtype = $("DISABLE TRIGGER");
        break;
      case AT_EnableTrigAll:
        strtype = $("ENABLE TRIGGER (all)");
        break;
      case AT_DisableTrigAll:
        strtype = $("DISABLE TRIGGER (all)");
        break;
      case AT_EnableTrigUser:
        strtype = $("ENABLE TRIGGER (user)");
        break;
      case AT_DisableTrigUser:
        strtype = $("DISABLE TRIGGER (user)");
        break;
      case AT_EnableRule:
        strtype = $("ENABLE RULE");
        break;
      case AT_EnableAlwaysRule:
        strtype = $("ENABLE RULE (always)");
        break;
      case AT_EnableReplicaRule:
        strtype = $("ENABLE RULE (replica)");
        break;
      case AT_DisableRule:
        strtype = $("DISABLE RULE");
        break;
      case AT_AddInherit:
        strtype = $("ADD INHERIT");
        break;
      case AT_DropInherit:
        strtype = $("DROP INHERIT");
        break;
      case AT_AddOf:
        strtype = $("OF");
        break;
      case AT_DropOf:
        strtype = $("NOT OF");
        break;
      case AT_ReplicaIdentity:
        strtype = $("REPLICA IDENTITY");
        break;
      case AT_EnableRowSecurity:
        strtype = $("ENABLE ROW SECURITY");
        break;
      case AT_DisableRowSecurity:
        strtype = $("DISABLE ROW SECURITY");
        break;
      case AT_ForceRowSecurity:
        strtype = $("FORCE ROW SECURITY");
        break;
      case AT_NoForceRowSecurity:
        strtype = $("NO FORCE ROW SECURITY");
        break;
      case AT_GenericOptions:
        strtype = $("SET OPTIONS");
        break;
      case AT_DetachPartition:
        strtype = $("DETACH PARTITION");
        break;
      case AT_AttachPartition:
        strtype = $("ATTACH PARTITION");
        break;
      case AT_DetachPartitionFinalize:
        strtype = $("DETACH PARTITION ... FINALIZE");
        break;
      case AT_AddIdentity:
        strtype = $("ADD IDENTITY");
        break;
      case AT_SetIdentity:
        strtype = $("SET IDENTITY");
        break;
      case AT_DropIdentity:
        strtype = $("DROP IDENTITY");
        break;
      case AT_ReAddStatistics:
        strtype = $("(re) ADD STATS");
        break;
    }
    if (subcmd.recurse) {
      values[0] = cstring_to_text(psprintf("%s (and recurse)", strtype)) ?? 0;
    } else {
      values[0] = cstring_to_text(strtype) ?? 0;
    }
    if (sub.objectId !== 0) {
      let objdesc: Ptr = null;
      objdesc = getObjectDescription(sub, false);
      values[1] = cstring_to_text(objdesc) ?? 0;
    } else {
      nulls[1] = true;
    }
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  return 0;
}
