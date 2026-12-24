// event_trigger.c
//   PostgreSQL EVENT TRIGGER support code.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/commands/event_trigger.c
import { heap_form_tuple, heap_freetuple } from '../access/common/heaptuple.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext, systable_inplace_update_begin, systable_inplace_update_cancel, systable_inplace_update_finish } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CommandCounterIncrement, CommitTransactionCommand, StartTransactionCommand } from '../access/transam/xact.ts';
import { RecoveryInProgress } from '../access/transam/xlog.ts';
import { aclcheck_error, object_ownercheck } from '../catalog/aclchk.ts';
import { GetNewOidWithIndex } from '../catalog/catalog.ts';
import { CatalogTupleInsert, CatalogTupleUpdate } from '../catalog/indexing.ts';
import { NameListToString, isAnyTempNamespace, isTempNamespace } from '../catalog/namespace.ts';
import { RunObjectPostAlterHook, RunObjectPostCreateHook, object_access_hook } from '../catalog/objectaccess.ts';
import { getObjectIdentity, getObjectIdentityParts, getObjectTypeDescription, get_catalog_object_by_oid, get_object_attnum_name, get_object_attnum_namespace, get_object_attnum_oid, get_object_namensp_unique, is_objectclass_supported, strlist_to_textarray } from '../catalog/objectaddress.ts';
import { GetAttrDefaultColumnAddress } from '../catalog/pg_attrdef.ts';
import { recordDependencyOn, recordDependencyOnCurrentExtension } from '../catalog/pg_depend.ts';
import { changeDependencyOnOwner, recordDependencyOnOwner } from '../catalog/pg_shdepend.ts';
import { creating_extension } from './extension.ts';
import { SessionReplicationRole } from './trigger.ts';
import { bms_is_member } from '../nodes/bitmapset.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { lappend, lappend_oid, list_copy, list_free } from '../nodes/list.ts';
import { LookupFuncName } from '../parser/parse_func.ts';
import { ConditionalLockSharedObject, LockSharedObject, UnlockTuple } from '../storage/lmgr/lmgr.ts';
import { GetCommandTagEnum, command_tag_event_trigger_ok, command_tag_table_rewrite_ok } from '../tcop/cmdtag.ts';
import { CreateCommandTag } from '../tcop/utility.ts';
import { pgstat_end_function_usage, pgstat_init_function_usage } from '../utils/activity/pgstat_function.ts';
import { construct_array_builtin, construct_empty_array } from '../utils/adt/arrayfuncs.ts';
import { namestrcmp, namestrcpy } from '../utils/adt/name.ts';
import { cstring_to_text } from '../utils/adt/varlena.ts';
import { EventCacheLookup } from '../utils/cache/evtcache.ts';
import { get_func_rettype, get_namespace_name, get_namespace_name_or_temp } from '../utils/cache/lsyscache.ts';
import { GetSysCacheOid, SearchSysCache1, SearchSysCacheCopy, SearchSysCacheLockedCopy1 } from '../utils/cache/syscache.ts';
import { errcode, errhint, errmsg } from '../utils/error/elog.ts';
import { fmgr_info } from '../utils/fmgr/fmgr.ts';
import { InitMaterializedSRF } from '../utils/fmgr/funcapi.ts';
import { IsUnderPostmaster, MyDatabaseHasLoginEventTriggers, MyDatabaseId } from '../utils/init/globals.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { superuser, superuser_arg } from '../utils/misc/superuser.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset, TopMemoryContext, pstrdup } from '../utils/mmgr/mcxt.ts';
import { tuplestore_putvalues } from '../utils/sort/tuplestore.ts';
import { GetTransactionSnapshot, PopActiveSnapshot, PushActiveSnapshot } from '../utils/time/snapmgr.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { GETSTRUCT, heap_getattr } from '../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { NameData } from '../../include/c.ts';
import { DEPENDENCY_NORMAL } from '../../include/catalog/dependency.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { AttrDefaultRelationId } from '../../include/catalog/pg_attrdef_d.ts';
import { AuthMemRelationId } from '../../include/catalog/pg_auth_members_d.ts';
import { AuthIdRelationId } from '../../include/catalog/pg_authid_d.ts';
import { RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { FormData_pg_database } from '../../include/catalog/pg_database.ts';
import { Anum_pg_database_oid, DatabaseOidIndexId, DatabaseRelationId } from '../../include/catalog/pg_database_d.ts';
import { FormData_pg_event_trigger } from '../../include/catalog/pg_event_trigger.ts';
import { Anum_pg_event_trigger_evtenabled, Anum_pg_event_trigger_evtevent, Anum_pg_event_trigger_evtfoid, Anum_pg_event_trigger_evtname, Anum_pg_event_trigger_evtowner, Anum_pg_event_trigger_evttags, Anum_pg_event_trigger_oid, EventTriggerOidIndexId, EventTriggerRelationId } from '../../include/catalog/pg_event_trigger_d.ts';
import { NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { ParameterAclRelationId } from '../../include/catalog/pg_parameter_acl_d.ts';
import { FormData_pg_policy } from '../../include/catalog/pg_policy.ts';
import { Anum_pg_policy_oid, PolicyOidIndexId, PolicyRelationId } from '../../include/catalog/pg_policy_d.ts';
import { ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { TableSpaceRelationId } from '../../include/catalog/pg_tablespace_d.ts';
import { FormData_pg_trigger } from '../../include/catalog/pg_trigger.ts';
import { Anum_pg_trigger_oid, TriggerOidIndexId, TriggerRelationId } from '../../include/catalog/pg_trigger_d.ts';
import { EVENT_TRIGGEROID } from '../../include/catalog/pg_type_d.ts';
import { DATABASEOID, EVENTTRIGGERNAME, EVENTTRIGGEROID } from '../../include/catalog/syscache_ids.ts';
import { EventTriggerData } from '../../include/commands/event_trigger.ts';
import { SESSION_REPLICATION_ROLE_REPLICA, TRIGGER_DISABLED, TRIGGER_FIRES_ON_ORIGIN, TRIGGER_FIRES_ON_REPLICA } from '../../include/commands/trigger.ts';
import { FmgrInfo, FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import { slist_head, slist_iter, slist_node } from '../../include/lib/ilist.ts';
import { slist_init, slist_is_empty, slist_push_head } from '../../include/lib/ilist.inline.ts';
import { T_EventTriggerData } from '../../include/nodes/nodes.ts';
import { OBJECT_ACCESS_METHOD, OBJECT_AGGREGATE, OBJECT_AMOP, OBJECT_AMPROC, OBJECT_ATTRIBUTE, OBJECT_CAST, OBJECT_COLLATION, OBJECT_COLUMN, OBJECT_CONVERSION, OBJECT_DATABASE, OBJECT_DEFACL, OBJECT_DEFAULT, OBJECT_DOMAIN, OBJECT_DOMCONSTRAINT, OBJECT_EVENT_TRIGGER, OBJECT_EXTENSION, OBJECT_FDW, OBJECT_FOREIGN_SERVER, OBJECT_FOREIGN_TABLE, OBJECT_FUNCTION, OBJECT_INDEX, OBJECT_LANGUAGE, OBJECT_LARGEOBJECT, OBJECT_MATVIEW, OBJECT_OPCLASS, OBJECT_OPERATOR, OBJECT_OPFAMILY, OBJECT_PARAMETER_ACL, OBJECT_POLICY, OBJECT_PROCEDURE, OBJECT_PUBLICATION, OBJECT_PUBLICATION_EXCLUDED_REL, OBJECT_PUBLICATION_NAMESPACE, OBJECT_PUBLICATION_REL, OBJECT_ROLE, OBJECT_ROUTINE, OBJECT_RULE, OBJECT_SCHEMA, OBJECT_SEQUENCE, OBJECT_STATISTIC_EXT, OBJECT_SUBSCRIPTION, OBJECT_TABCONSTRAINT, OBJECT_TABLE, OBJECT_TABLESPACE, OBJECT_TRANSFORM, OBJECT_TRIGGER, OBJECT_TSCONFIGURATION, OBJECT_TSDICTIONARY, OBJECT_TSPARSER, OBJECT_TSTEMPLATE, OBJECT_TYPE, OBJECT_USER_MAPPING, OBJECT_VIEW } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { PgStat_FunctionCallUsage } from '../../include/pgstat.ts';
import { pg_ascii_toupper } from '../../include/port.inline.ts';
import { NullableDatum } from '../../include/postgres.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { AccessExclusiveLock, AccessShareLock, InplaceUpdateTupleLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { CMDTAG_LOGIN, CMDTAG_UNKNOWN } from '../../include/tcop/cmdtag.ts';
import { CollectedATSubcmd, CollectedCommand, SCT_AlterDefaultPrivileges, SCT_AlterOpFamily, SCT_AlterTSConfig, SCT_AlterTable, SCT_CreateOpClass, SCT_Grant, SCT_Simple } from '../../include/tcop/deparse_utility.ts';
import { CreateCommandName } from '../../include/tcop/utility.inline.ts';
import { ACLCHECK_NOT_OWNER } from '../../include/utils/acl.ts';
import { InternalGrant } from '../../include/utils/aclchk_internal.ts';
import { EVT_DDLCommandEnd, EVT_DDLCommandStart, EVT_Login, EVT_SQLDrop, EVT_TableRewrite } from '../../include/utils/evtcache.ts';
import { F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, allocArray, assignAs, bare, containerOf, copyNumbers, elemAt, fieldBox, fillAs, firstOf, memOf, newArray, numbers, offOf, owned, padArray, ptrTo, setPlain, sizeof, toInt8 } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, CharGetDatum, DatumGetName, DatumGetObjectId, Int32GetDatum, NameGetDatum, ObjectIdGetDatum, callInfo } from '../../runtime/datum.ts';
import { elog, ereport, finallyError, tryStart } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../runtime/memory.ts';
import { check_stack_depth } from '../../runtime/sys.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { AlterDefaultPrivilegesStmt, AlterEventTrigStmt, AlterOpFamilyStmt, AlterTSConfigurationStmt, CreateEventTrigStmt, CreateOpClassStmt, DefElem, ObjectType } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { CommandTag } from '../../include/tcop/cmdtag.ts';
import type { EventTriggerCacheItem, EventTriggerEvent } from '../../include/utils/evtcache.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export class EventTriggerQueryState extends Struct {
  cxt: MemoryContextData = null;
  SQLDropList: slist_head = new slist_head();
  in_sql_drop: boolean = false;
  table_rewrite_oid: Oid = 0;
  /** AT_REWRITE reason */
  table_rewrite_reason: number = 0;
  commandCollectionInhibited: boolean = false;
  currentCommand: CollectedCommand = null;
  commandList: List = null;
  previous: EventTriggerQueryState = null;
  $copy(s: any): void { this.cxt = s.cxt; this.SQLDropList.$set(s.SQLDropList); this.in_sql_drop = s.in_sql_drop; this.table_rewrite_oid = s.table_rewrite_oid; this.table_rewrite_reason = s.table_rewrite_reason; this.commandCollectionInhibited = s.commandCollectionInhibited; this.currentCommand = s.currentCommand; this.commandList = s.commandList; this.previous = s.previous; }
  $clear(): void { this.cxt = null; this.SQLDropList.$zero(); this.in_sql_drop = false; this.table_rewrite_oid = 0; this.table_rewrite_reason = 0; this.commandCollectionInhibited = false; this.currentCommand = null; this.commandList = null; this.previous = null; }
  static at(p: EventTriggerQueryState, i: number): EventTriggerQueryState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["cxt", 0, "ptr", 0], ["SQLDropList", 8, "obj", 0, () => slist_head], ["in_sql_drop", 16, "bool", 0], ["table_rewrite_oid", 20, "u32", 0], ["table_rewrite_reason", 24, "i32", 0], ["commandCollectionInhibited", 28, "bool", 0], ["currentCommand", 32, "ptr", 0], ["commandList", 40, "ptr", 0], ["previous", 48, "ptr", 0]];
}

/** Support for dropped objects */
export class SQLDropObject extends bare(ObjectAddress) {
  schemaname: Ptr = null;
  objname: Ptr = null;
  objidentity: Ptr = null;
  objecttype: Ptr = null;
  addrnames$v: List = null;
  addrnames$p: Arr<List> = null;
  get addrnames(): List { const p = this.addrnames$p; return p === null ? this.addrnames$v : p[0]; }
  set addrnames(v: List) { const p = this.addrnames$p; if (p === null) this.addrnames$v = v; else p[0] = v; }
  get addrnames$(): Arr<List> { return (this.addrnames$p ??= fieldBox(this.addrnames$v, "ptr")); }
  addrargs$v: List = null;
  addrargs$p: Arr<List> = null;
  get addrargs(): List { const p = this.addrargs$p; return p === null ? this.addrargs$v : p[0]; }
  set addrargs(v: List) { const p = this.addrargs$p; if (p === null) this.addrargs$v = v; else p[0] = v; }
  get addrargs$(): Arr<List> { return (this.addrargs$p ??= fieldBox(this.addrargs$v, "ptr")); }
  original: boolean = false;
  normal: boolean = false;
  istemp: boolean = false;
  next: slist_node = owned(new slist_node(), this);
  constructor() { super(); this.classId = 0; this.objectId = 0; this.objectSubId = 0; }
  $copy(s: any): void { super.$copy(s); this.schemaname = s.schemaname; this.objname = s.objname; this.objidentity = s.objidentity; this.objecttype = s.objecttype; this.addrnames = s.addrnames; this.addrargs = s.addrargs; this.original = s.original; this.normal = s.normal; this.istemp = s.istemp; this.next.$set(s.next); }
  $clear(): void { super.$clear(); this.schemaname = null; this.objname = null; this.objidentity = null; this.objecttype = null; this.addrnames = null; this.addrargs = null; this.original = false; this.normal = false; this.istemp = false; this.next.$zero(); }
  static at(p: SQLDropObject, i: number): SQLDropObject { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["schemaname", 16, "ptr", 0], ["objname", 24, "ptr", 0], ["objidentity", 32, "ptr", 0], ["objecttype", 40, "ptr", 0], ["addrnames", 48, "ptr", 0], ["addrargs", 56, "ptr", 0], ["original", 64, "bool", 0], ["normal", 65, "bool", 0], ["istemp", 66, "bool", 0], ["next", 72, "obj", 0, () => slist_node]];
}

/** For error reports. */
const $c = 'event_trigger.c';

// memory context for this state's objects
// sql_drop
// table_rewrite
// InvalidOid, or set for table_rewrite
// event
// AT_REWRITE reason
// Support for command collection
// list of CollectedCommand; see
// deparse_utility.h
export let currentEventTriggerState: EventTriggerQueryState = null;
export function set_currentEventTriggerState(v: EventTriggerQueryState): EventTriggerQueryState { return (currentEventTriggerState = v); }

// GUC parameter
export let event_triggers: boolean = true;
export function set_event_triggers(v: boolean): boolean { return (event_triggers = v); }

// Support for dropped objects

/** Create an event trigger. */
export function CreateEventTrigger(stmt: CreateEventTrigStmt): Oid {
  let tuple: HeapTupleData = null;
  let funcoid: Oid = 0;
  let funcrettype: Oid = 0;
  const evtowner: Oid = GetUserId();
  let lc: ListCell = null;
  let tags: List = null;
  // It would be nice to allow database owners or even regular users to do
  // this, but there are obvious privilege escalation risks which would have
  // to somehow be plugged first.
  if (!superuser()) {
    throw ereport(21, $c, 141, 'CreateEventTrigger')(errcode(16797828), errmsg("permission denied to create event trigger \"%s\"", stmt.trigname), errhint("Must be superuser to create an event trigger."));
  }
  // Validate event name.
  if (strcmp(stmt.eventname, $("ddl_command_start")) !== 0 && strcmp(stmt.eventname, $("ddl_command_end")) !== 0 && strcmp(stmt.eventname, $("sql_drop")) !== 0 && strcmp(stmt.eventname, $("login")) !== 0 && strcmp(stmt.eventname, $("table_rewrite")) !== 0) {
    throw ereport(21, $c, 153, 'CreateEventTrigger')(errcode(16801924), errmsg("unrecognized event name \"%s\"", stmt.eventname));
  }
  // Validate filter conditions.
  for (let lc__state = { l: stmt.whenclause, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const def: DefElem = lc.ptr_value;
    if (strcmp(def.defname, $("tag")) === 0) {
      if (tags !== null) {
        error_duplicate_filter_variable(def.defname);
      }
      tags = def.arg as any as List;
    } else {
      throw ereport(21, $c, 170, 'CreateEventTrigger')(errcode(16801924), errmsg("unrecognized filter variable \"%s\"", def.defname));
    }
  }
  // Validate tag list, if any.
  if ((strcmp(stmt.eventname, $("ddl_command_start")) === 0 || strcmp(stmt.eventname, $("ddl_command_end")) === 0 || strcmp(stmt.eventname, $("sql_drop")) === 0) && tags !== null) {
    validate_ddl_tags($("tag"), tags);
  } else if (strcmp(stmt.eventname, $("table_rewrite")) === 0 && tags !== null) {
    validate_table_rewrite_tags($("tag"), tags);
  } else if (strcmp(stmt.eventname, $("login")) === 0 && tags !== null) {
    throw ereport(21, $c, 185, 'CreateEventTrigger')(errcode(1088), errmsg("tag filtering is not supported for login event triggers"));
  }
  // Give user a nice error message if an event trigger of the same name
  // already exists.
  tuple = SearchSysCache1(EVENTTRIGGERNAME, CStringGetDatum(stmt.trigname));
  if (tuple !== null) {
    throw ereport(21, $c, 195, 'CreateEventTrigger')(errcode(290948), errmsg("event trigger \"%s\" already exists", stmt.trigname));
  }
  // Find and validate the trigger function.
  funcoid = LookupFuncName(stmt.funcname, 0, null, false);
  funcrettype = get_func_rettype(funcoid);
  if (funcrettype !== EVENT_TRIGGEROID) {
    throw ereport(21, $c, 204, 'CreateEventTrigger')(errcode(117833860), errmsg("function %s must return type %s", NameListToString(stmt.funcname), "event_trigger"));
  }
  // Insert catalog entries.
  return insert_event_trigger_tuple(stmt.trigname, stmt.eventname, evtowner, funcoid, tags);
}

/** Validate DDL command tags. */
export function validate_ddl_tags(filtervar: Ptr, taglist: List): void {
  let lc: ListCell = null;
  for (let lc__state = { l: taglist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const tagstr: Ptr = lc.ptr_value.sval;
    const commandTag: CommandTag = GetCommandTagEnum(tagstr);
    if (commandTag === CMDTAG_UNKNOWN) {
      throw ereport(21, $c, 228, 'validate_ddl_tags')(errcode(16801924), errmsg("filter value \"%s\" not recognized for filter variable \"%s\"", tagstr, filtervar));
    }
    if (!command_tag_event_trigger_ok(commandTag)) {
      throw ereport(21, $c, 233, 'validate_ddl_tags')(errcode(1088), errmsg("event triggers are not supported for %s", tagstr));
    }
    // translator: %s represents an SQL statement name
  }
}

/** Validate DDL command tags for event table_rewrite. */
export function validate_table_rewrite_tags(filtervar: Ptr, taglist: List): void {
  let lc: ListCell = null;
  for (let lc__state = { l: taglist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const tagstr: Ptr = lc.ptr_value.sval;
    const commandTag: CommandTag = GetCommandTagEnum(tagstr);
    if (!command_tag_table_rewrite_ok(commandTag)) {
      throw ereport(21, $c, 255, 'validate_table_rewrite_tags')(errcode(1088), errmsg("event triggers are not supported for %s", tagstr));
    }
    // translator: %s represents an SQL statement name
  }
}

/** Complain about a duplicate filter variable. */
export function error_duplicate_filter_variable(defname: Ptr): void {
  throw ereport(21, $c, 269, 'error_duplicate_filter_variable')(errcode(16801924), errmsg("filter variable \"%s\" specified more than once", defname));
}

/** Insert the new pg_event_trigger row and record dependencies. */
export function insert_event_trigger_tuple(trigname: Ptr, eventname: Ptr, evtOwner: Oid, funcoid: Oid, taglist: List): Oid {
  let tgrel: RelationData = null;
  let trigoid: Oid = 0;
  let tuple: HeapTupleData = null;
  // Open pg_event_trigger.
  tgrel = table_open(EventTriggerRelationId, RowExclusiveLock);
  // Build the new pg_trigger tuple.
  trigoid = GetNewOidWithIndex(tgrel, EventTriggerOidIndexId, Anum_pg_event_trigger_oid);
  const values = newArray<Datum>(7, 0);
  values[Anum_pg_event_trigger_oid - 1] = ObjectIdGetDatum(trigoid);
  const nulls = newArray(7, false);
  fillAs(nulls, "bool", 0, 7);
  const evtnamedata = NameData.alloc();
  namestrcpy(evtnamedata, trigname);
  values[Anum_pg_event_trigger_evtname - 1] = NameGetDatum(evtnamedata);
  const evteventdata = NameData.alloc();
  namestrcpy(evteventdata, eventname);
  values[Anum_pg_event_trigger_evtevent - 1] = NameGetDatum(evteventdata);
  values[Anum_pg_event_trigger_evtowner - 1] = ObjectIdGetDatum(evtOwner);
  values[Anum_pg_event_trigger_evtfoid - 1] = ObjectIdGetDatum(funcoid);
  values[Anum_pg_event_trigger_evtenabled - 1] = CharGetDatum(TRIGGER_FIRES_ON_ORIGIN);
  if (taglist === null) {
    nulls[Anum_pg_event_trigger_evttags - 1] = true;
  } else {
    values[Anum_pg_event_trigger_evttags - 1] = filter_list_to_array(taglist);
  }
  // Insert heap tuple.
  tuple = heap_form_tuple(tgrel.rd_att, values, nulls);
  CatalogTupleInsert(tgrel, tuple);
  heap_freetuple(tuple);
  // Login event triggers have an additional flag in pg_database to enable
  // faster lookups in hot codepaths. Set the flag unless already True.
  if (strcmp(eventname, $("login")) === 0) {
    SetDatabaseHasLoginEventTriggers();
  }
  // Depend on owner.
  recordDependencyOnOwner(EventTriggerRelationId, trigoid, evtOwner);
  const myself = new ObjectAddress();
  // Depend on event trigger function.
  myself.classId = EventTriggerRelationId;
  myself.objectId = trigoid;
  myself.objectSubId = 0;
  const referenced = new ObjectAddress();
  referenced.classId = ProcedureRelationId;
  referenced.objectId = funcoid;
  referenced.objectSubId = 0;
  recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
  // Depend on extension, if any.
  recordDependencyOnCurrentExtension(myself, false);
  // Post creation hook for new event trigger
  if (object_access_hook) {
    RunObjectPostCreateHook(3466, trigoid, 0, false);
  }
  // Close pg_event_trigger.
  table_close(tgrel, RowExclusiveLock);
  return trigoid;
}

/**
 * In the parser, a clause like WHEN tag IN ('cmd1', 'cmd2') is represented
 * by a DefElem whose value is a List of String nodes; in the catalog, we
 * store the list of strings as a text array.  This function transforms the
 * former representation into the latter one.
 *
 * For cleanliness, we store command tags in the catalog as text.  It's
 * possible (although not currently anticipated) that we might have
 * a case-sensitive filter variable in the future, in which case this would
 * need some further adjustment.
 */
export function filter_list_to_array(filterlist: List): Datum {
  let lc: ListCell = null;
  let data: Arr<Datum> = null;
  let i: number = 0;
  const l: number = list_length(filterlist);
  data = newArray<Datum>(l, 0);
  for (let lc__state = { l: filterlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const value: Ptr = lc.ptr_value.sval;
    let result: Ptr = null;
    let p$: Mem = null, p = 0;
    result = pstrdup(value);
    for (p$ = memOf(result), p = offOf(result); p$.i8[p]; ptrTo(p$, p++)) {
      p$.i8[p] = toInt8(pg_ascii_toupper(p$.i8[p] & 0xff));
    }
    data[i++] = cstring_to_text(result) ?? 0;
    pfree(result);
  }
  return construct_array_builtin(data, l, 25) ?? 0;
}

/**
 * Set pg_database.dathasloginevt flag for current database indicating that
 * current database has on login event triggers.
 */
export function SetDatabaseHasLoginEventTriggers(): void {
  // Set dathasloginevt flag in pg_database
  let db: FormData_pg_database = null;
  const pg_db: RelationData = table_open(DatabaseRelationId, RowExclusiveLock);
  let tuple: HeapTupleData = null;
  // Use shared lock to prevent a conflict with EventTriggerOnLogin() trying
  // to reset pg_database.dathasloginevt flag.  Note, this lock doesn't
  // effectively blocks database or other objection.  It's just custom lock
  // tag used to prevent multiple backends changing
  // pg_database.dathasloginevt flag.
  LockSharedObject(DatabaseRelationId, MyDatabaseId, 0, AccessExclusiveLock);
  tuple = SearchSysCacheLockedCopy1(DATABASEOID, ObjectIdGetDatum(MyDatabaseId));
  if (tuple === null) {
    throw elog(21, $c, 411, 'SetDatabaseHasLoginEventTriggers')("cache lookup failed for database %u", MyDatabaseId);
  }
  let otid = ItemPointerData.alloc();
  setPlain(otid, tuple.t_self, 6);
  db = FormData_pg_database.of(GETSTRUCT(tuple));
  if (!db.dathasloginevt) {
    db.dathasloginevt = true;
    CatalogTupleUpdate(pg_db, otid, tuple);
    CommandCounterIncrement();
  }
  UnlockTuple(pg_db, otid, InplaceUpdateTupleLock);
  table_close(pg_db, RowExclusiveLock);
  heap_freetuple(tuple);
}

/** ALTER EVENT TRIGGER foo ENABLE|DISABLE|ENABLE ALWAYS|REPLICA */
export function AlterEventTrigger(stmt: AlterEventTrigStmt): Oid {
  let tgrel: RelationData = null;
  let tup: HeapTupleData = null;
  let trigoid: Oid = 0;
  let evtForm: FormData_pg_event_trigger = null;
  const tgenabled: number = stmt.tgenabled;
  tgrel = table_open(EventTriggerRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(EVENTTRIGGERNAME, CStringGetDatum(stmt.trigname), 0, 0, 0);
  if (tup === null) {
    throw ereport(21, $c, 442, 'AlterEventTrigger')(errcode(67137668), errmsg("event trigger \"%s\" does not exist", stmt.trigname));
  }
  evtForm = FormData_pg_event_trigger.of(GETSTRUCT(tup));
  trigoid = evtForm.oid;
  if (!object_ownercheck(EventTriggerRelationId, trigoid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_EVENT_TRIGGER, stmt.trigname);
  }
  // tuple is a copy, so we can modify it below
  evtForm.evtenabled = tgenabled;
  CatalogTupleUpdate(tgrel, tup.t_self, tup);
  // Login event triggers have an additional flag in pg_database to enable
  // faster lookups in hot codepaths. Set the flag unless already True.
  if (namestrcmp(evtForm.evtevent, $("login")) === 0 && tgenabled !== TRIGGER_DISABLED) {
    SetDatabaseHasLoginEventTriggers();
  }
  if (object_access_hook) {
    RunObjectPostAlterHook(3466, trigoid, 0, 0, false);
  }
  // clean up
  heap_freetuple(tup);
  table_close(tgrel, RowExclusiveLock);
  return trigoid;
}

/** Change event trigger's owner -- by name */
export function AlterEventTriggerOwner(name: Ptr, newOwnerId: Oid): ObjectAddress {
  let evtOid: Oid = 0;
  let tup: HeapTupleData = null;
  let evtForm: FormData_pg_event_trigger = null;
  let rel: RelationData = null;
  rel = table_open(EventTriggerRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(EVENTTRIGGERNAME, CStringGetDatum(name), 0, 0, 0);
  if (tup === null) {
    throw ereport(21, $c, 494, 'AlterEventTriggerOwner')(errcode(67137668), errmsg("event trigger \"%s\" does not exist", name));
  }
  evtForm = FormData_pg_event_trigger.of(GETSTRUCT(tup));
  evtOid = evtForm.oid;
  AlterEventTriggerOwner_internal(rel, tup, newOwnerId);
  const address = new ObjectAddress();
  address.classId = 3466;
  address.objectId = evtOid;
  address.objectSubId = 0;
  heap_freetuple(tup);
  table_close(rel, RowExclusiveLock);
  return address;
}

/** Change event trigger owner, by OID */
export function AlterEventTriggerOwner_oid(trigOid: Oid, newOwnerId: Oid): void {
  let tup: HeapTupleData = null;
  let rel: RelationData = null;
  rel = table_open(EventTriggerRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(EVENTTRIGGEROID, ObjectIdGetDatum(trigOid), 0, 0, 0);
  if (tup === null) {
    throw ereport(21, $c, 526, 'AlterEventTriggerOwner_oid')(errcode(67137668), errmsg("event trigger with OID %u does not exist", trigOid));
  }
  AlterEventTriggerOwner_internal(rel, tup, newOwnerId);
  heap_freetuple(tup);
  table_close(rel, RowExclusiveLock);
}

/** Internal workhorse for changing an event trigger's owner */
export function AlterEventTriggerOwner_internal(rel: RelationData, tup: HeapTupleData, newOwnerId: Oid): void {
  let form: FormData_pg_event_trigger = null;
  form = FormData_pg_event_trigger.of(GETSTRUCT(tup));
  if (form.evtowner === newOwnerId) {
    return;
  }
  if (!object_ownercheck(EventTriggerRelationId, form.oid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_EVENT_TRIGGER, form.evtname.data);
  }
  // New owner must be a superuser
  if (!superuser_arg(newOwnerId)) {
    throw ereport(21, $c, 556, 'AlterEventTriggerOwner_internal')(errcode(16797828), errmsg("permission denied to change owner of event trigger \"%s\"", form.evtname.data), errhint("The owner of an event trigger must be a superuser."));
  }
  form.evtowner = newOwnerId;
  CatalogTupleUpdate(rel, tup.t_self, tup);
  // Update owner dependency reference
  changeDependencyOnOwner(EventTriggerRelationId, form.oid, newOwnerId);
  if (object_access_hook) {
    RunObjectPostAlterHook(3466, form.oid, 0, 0, false);
  }
}

/**
 * get_event_trigger_oid - Look up an event trigger by name to find its OID.
 *
 * If missing_ok is false, throw an error if trigger not found.  If
 * true, just return InvalidOid.
 */
export function get_event_trigger_oid(trigname: Ptr, missing_ok: boolean): Oid {
  let oid: Oid = 0;
  oid = GetSysCacheOid(EVENTTRIGGERNAME, 1, CStringGetDatum(trigname), 0, 0, 0);
  if (oid === 0 && !missing_ok) {
    throw ereport(21, $c, 588, 'get_event_trigger_oid')(errcode(67137668), errmsg("event trigger \"%s\" does not exist", trigname));
  }
  return oid;
}

/**
 * Return true when we want to fire given Event Trigger and false otherwise,
 * filtering on the session replication role and the event trigger registered
 * tags matching.
 */
export function filter_event_trigger(tag: CommandTag, item: EventTriggerCacheItem): boolean {
  // Filter by session replication role, knowing that we never see disabled
  // items down here.
  if (SessionReplicationRole === SESSION_REPLICATION_ROLE_REPLICA) {
    if (item.enabled === TRIGGER_FIRES_ON_ORIGIN) {
      return false;
    }
  } else {
    if (item.enabled === TRIGGER_FIRES_ON_REPLICA) {
      return false;
    }
  }
  // Filter by tags, if any were specified.
  if (item.tagset !== null && !bms_is_member(tag | 0, item.tagset)) {
    return false;
  }
  // if we reach that point, we're not filtering out this item
  return true;
}

export function EventTriggerGetTag(parsetree: Node, event: EventTriggerEvent): CommandTag {
  if (event === EVT_Login) {
    return CMDTAG_LOGIN;
  } else {
    return CreateCommandTag(parsetree);
  }
}

/**
 * Setup for running triggers for the given event.  Return value is an OID list
 * of functions to run; if there are any, trigdata is filled with an
 * appropriate EventTriggerData for them to receive.
 */
export function EventTriggerCommonSetup(parsetree: Node, event: EventTriggerEvent, eventstr: Ptr, trigdata: EventTriggerData, unfiltered: boolean): List {
  let tag: CommandTag = 0;
  let cachelist: List = null;
  let lc: ListCell = null;
  let runlist: List = null;
  // We want the list of command tags for which this procedure is actually
  // invoked to match up exactly with the list that CREATE EVENT TRIGGER
  // accepts.  This debugging cross-check will throw an error if this
  // function is invoked for a command tag that CREATE EVENT TRIGGER won't
  // accept.  (Unfortunately, there doesn't seem to be any simple, automated
  // way to verify that CREATE EVENT TRIGGER doesn't accept extra stuff that
  // never reaches this control point.)
  //
  // If this cross-check fails for you, you probably need to either adjust
  // standard_ProcessUtility() not to invoke event triggers for the command
  // type in question, or you need to adjust event_trigger_ok to accept the
  // relevant command tag.
  // Use cache to find triggers for this event; fast exit if none.
  cachelist = EventCacheLookup(event);
  if (cachelist === null) {
    return null;
  }
  // Get the command tag.
  tag = EventTriggerGetTag(parsetree, event);
  // Filter list of event triggers by command tag, and copy them into our
  // memory context.  Once we start running the command triggers, or indeed
  // once we do anything at all that touches the catalogs, an invalidation
  // might leave cachelist pointing at garbage, so we must do this before we
  // can do much else.
  for (let lc__state = { l: cachelist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const item: EventTriggerCacheItem = lc.ptr_value;
    if (unfiltered || filter_event_trigger(tag, item)) {
      // We must plan to fire this trigger.
      runlist = lappend_oid(runlist, item.fnoid);
    }
  }
  // Don't spend any more time on this if no functions to run
  if (runlist === null) {
    return null;
  }
  trigdata.type = T_EventTriggerData;
  trigdata.event = eventstr;
  trigdata.parsetree = parsetree;
  trigdata.tag = tag;
  return runlist;
}

/** Fire ddl_command_start triggers. */
export function EventTriggerDDLCommandStart(parsetree: Node): void {
  let runlist: List = null;
  // Event Triggers are completely disabled in standalone mode.  There are
  // (at least) two reasons for this:
  //
  // 1. A sufficiently broken event trigger might not only render the
  // database unusable, but prevent disabling itself to fix the situation.
  // In this scenario, restarting in standalone mode provides an escape
  // hatch.
  //
  // 2. BuildEventTriggerCache relies on systable_beginscan_ordered, and
  // therefore will malfunction if pg_event_trigger's indexes are damaged.
  // To allow recovery from a damaged index, we need some operating mode
  // wherein event triggers are disabled.  (Or we could implement
  // heapscan-and-sort logic for that case, but having disaster recovery
  // scenarios depend on code that's otherwise untested isn't appetizing.)
  //
  // Additionally, event triggers can be disabled with a superuser-only GUC
  // to make fixing database easier as per 1 above.
  if (!IsUnderPostmaster || !event_triggers) {
    return;
  }
  const trigdata = new EventTriggerData();
  runlist = EventTriggerCommonSetup(parsetree, EVT_DDLCommandStart, $("ddl_command_start"), trigdata, false);
  if (runlist === null) {
    return;
  }
  // Run the triggers.
  EventTriggerInvoke(runlist, trigdata);
  // Cleanup.
  list_free(runlist);
  // Make sure anything the event triggers did will be visible to the main
  // command.
  CommandCounterIncrement();
}

/** Fire ddl_command_end triggers. */
export function EventTriggerDDLCommandEnd(parsetree: Node): void {
  let runlist: List = null;
  // See EventTriggerDDLCommandStart for a discussion about why event
  // triggers are disabled in single user mode or via GUC.
  if (!IsUnderPostmaster || !event_triggers) {
    return;
  }
  // Also do nothing if our state isn't set up, which it won't be if there
  // weren't any relevant event triggers at the start of the current DDL
  // command.  This test might therefore seem optional, but it's important
  // because EventTriggerCommonSetup might find triggers that didn't exist
  // at the time the command started.  Although this function itself
  // wouldn't crash, the event trigger functions would presumably call
  // pg_event_trigger_ddl_commands which would fail.  Better to do nothing
  // until the next command.
  if (currentEventTriggerState === null) {
    return;
  }
  const trigdata = new EventTriggerData();
  runlist = EventTriggerCommonSetup(parsetree, EVT_DDLCommandEnd, $("ddl_command_end"), trigdata, false);
  if (runlist === null) {
    return;
  }
  // Make sure anything the main command did will be visible to the event
  // triggers.
  CommandCounterIncrement();
  // Run the triggers.
  EventTriggerInvoke(runlist, trigdata);
  // Cleanup.
  list_free(runlist);
}

/** Fire sql_drop triggers. */
export function EventTriggerSQLDrop(parsetree: Node): void {
  let runlist: List = null;
  // See EventTriggerDDLCommandStart for a discussion about why event
  // triggers are disabled in single user mode or via a GUC.
  if (!IsUnderPostmaster || !event_triggers) {
    return;
  }
  // Use current state to determine whether this event fires at all.  If
  // there are no triggers for the sql_drop event, then we don't have
  // anything to do here.  Note that dropped object collection is disabled
  // if this is the case, so even if we were to try to run, the list would
  // be empty.
  if (currentEventTriggerState === null || slist_is_empty(currentEventTriggerState.SQLDropList)) {
    return;
  }
  const trigdata = new EventTriggerData();
  runlist = EventTriggerCommonSetup(parsetree, EVT_SQLDrop, $("sql_drop"), trigdata, false);
  // Nothing to do if run list is empty.  Note this typically can't happen,
  // because if there are no sql_drop events, then objects-to-drop wouldn't
  // have been collected in the first place and we would have quit above.
  // But it could occur if event triggers were dropped partway through.
  if (runlist === null) {
    return;
  }
  // Make sure anything the main command did will be visible to the event
  // triggers.
  CommandCounterIncrement();
  // Make sure pg_event_trigger_dropped_objects only works when running
  // these triggers.  Use PG_TRY to ensure in_sql_drop is reset even when
  // one trigger fails.  (This is perhaps not necessary, as the currentState
  // variable will be removed shortly by our caller, but it seems better to
  // play safe.)
  currentEventTriggerState.in_sql_drop = true;
  // Run the triggers.
  const $ctx1 = tryStart();
  try {
    {
      EventTriggerInvoke(runlist, trigdata);
    }
  } finally {
    finallyError($ctx1);
    {
      currentEventTriggerState.in_sql_drop = false;
    }
  }
  // Cleanup.
  list_free(runlist);
}

/**
 * Fire login event triggers if any are present.  The dathasloginevt
 * pg_database flag is left unchanged when an event trigger is dropped to avoid
 * complicating the codepath in the case of multiple event triggers.  This
 * function will instead unset the flag if no trigger is defined.
 */
export function EventTriggerOnLogin(): void {
  let runlist: List = null;
  // See EventTriggerDDLCommandStart for a discussion about why event
  // triggers are disabled in single user mode or via a GUC.  We also need a
  // database connection (some background workers don't have it).
  if (!IsUnderPostmaster || !event_triggers || MyDatabaseId === 0 || !MyDatabaseHasLoginEventTriggers) {
    return;
  }
  StartTransactionCommand();
  const trigdata = new EventTriggerData();
  runlist = EventTriggerCommonSetup(null, EVT_Login, $("login"), trigdata, false);
  if (runlist !== null) {
    // Event trigger execution may require an active snapshot.
    PushActiveSnapshot(GetTransactionSnapshot());
    // Run the triggers.
    EventTriggerInvoke(runlist, trigdata);
    // Cleanup.
    list_free(runlist);
    PopActiveSnapshot();
  // There is no active login event trigger, but our
  // pg_database.dathasloginevt is set. Try to unset this flag.  We use the
  // lock to prevent concurrent SetDatabaseHasLoginEventTriggers(), but we
  // don't want to hang the connection waiting on the lock.  Thus, we are
  // just trying to acquire the lock conditionally.
  //
  // Skip this on a hot standby: the conditional AccessExclusiveLock on the
  // database object would fail with "cannot acquire lock mode ... while
  // recovery is in progress", which the caller would surface as a FATAL
  // connection error.  On a standby, we cannot (and must not) clear the
  // pg_database flag ourselves; it will be cleared via WAL replay once the
  // primary's next login event trigger run clears it on the primary.
  } else if (!RecoveryInProgress() && ConditionalLockSharedObject(DatabaseRelationId, MyDatabaseId, 0, AccessExclusiveLock)) {
    // The lock is held.  Now we need to recheck that login event triggers
    // list is still empty.  Once the list is empty, we know that even if
    // there is a backend which concurrently inserts/enables a login event
    // trigger, it will update pg_database.dathasloginevt *afterwards*.
    runlist = EventTriggerCommonSetup(null, EVT_Login, $("login"), trigdata, true);
    if (runlist === null) {
      const pg_db: RelationData = table_open(DatabaseRelationId, RowExclusiveLock);
      const tuple = [null] as Arr<HeapTupleData>;
      const state_ = [null] as Arr<any>;
      let db: FormData_pg_database = null;
      const key = allocArray(ScanKeyData, 1);
      // Fetch a copy of the tuple to scribble on
      ScanKeyInit(key[0], Anum_pg_database_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(MyDatabaseId));
      systable_inplace_update_begin(pg_db, DatabaseOidIndexId, true, null, 1, firstOf(key), tuple, state_);
      if (tuple[0] === null) {
        throw elog(21, $c, 980, 'EventTriggerOnLogin')("could not find tuple for database %u", MyDatabaseId);
      }
      db = FormData_pg_database.of(GETSTRUCT(tuple[0]));
      if (db.dathasloginevt) {
        db.dathasloginevt = false;
        // Do an "in place" update of the pg_database tuple.  Doing
        // this instead of regular updates serves two purposes. First,
        // that avoids possible waiting on the row-level lock. Second,
        // that avoids dealing with TOAST.
        systable_inplace_update_finish(state_[0], tuple[0]);
      } else {
        systable_inplace_update_cancel(state_[0]);
      }
      table_close(pg_db, RowExclusiveLock);
      heap_freetuple(tuple[0]);
    } else {
      list_free(runlist);
    }
  }
  CommitTransactionCommand();
}

/** Fire table_rewrite triggers. */
export function EventTriggerTableRewrite(parsetree: Node, tableOid: Oid, reason: number): void {
  let runlist: List = null;
  // See EventTriggerDDLCommandStart for a discussion about why event
  // triggers are disabled in single user mode or via a GUC.
  if (!IsUnderPostmaster || !event_triggers) {
    return;
  }
  // Also do nothing if our state isn't set up, which it won't be if there
  // weren't any relevant event triggers at the start of the current DDL
  // command.  This test might therefore seem optional, but it's
  // *necessary*, because EventTriggerCommonSetup might find triggers that
  // didn't exist at the time the command started.
  if (currentEventTriggerState === null) {
    return;
  }
  const trigdata = new EventTriggerData();
  runlist = EventTriggerCommonSetup(parsetree, EVT_TableRewrite, $("table_rewrite"), trigdata, false);
  if (runlist === null) {
    return;
  }
  // Make sure pg_event_trigger_table_rewrite_oid only works when running
  // these triggers. Use PG_TRY to ensure table_rewrite_oid is reset even
  // when one trigger fails. (This is perhaps not necessary, as the
  // currentState variable will be removed shortly by our caller, but it
  // seems better to play safe.)
  currentEventTriggerState.table_rewrite_oid = tableOid;
  currentEventTriggerState.table_rewrite_reason = reason;
  // Run the triggers.
  const $ctx1 = tryStart();
  try {
    {
      EventTriggerInvoke(runlist, trigdata);
    }
  } finally {
    finallyError($ctx1);
    {
      currentEventTriggerState.table_rewrite_oid = InvalidOid;
      currentEventTriggerState.table_rewrite_reason = 0;
    }
  }
  // Cleanup.
  list_free(runlist);
  // Make sure anything the event triggers did will be visible to the main
  // command.
  CommandCounterIncrement();
}

/** Invoke each event trigger in a list of event triggers. */
export function EventTriggerInvoke(fn_oid_list: List, trigdata: EventTriggerData): void {
  let context: MemoryContextData = null;
  let oldcontext: MemoryContextData = null;
  let lc: ListCell = null;
  let first: boolean = true;
  // Guard against stack overflow due to recursive event trigger
  check_stack_depth();
  // Let's evaluate event triggers in their own memory context, so that any
  // leaks get cleaned up promptly.
  context = AllocSetContextCreateInternal(CurrentMemoryContext, $("event trigger context"), 0, 8192, 8388608);
  oldcontext = MemoryContextSwitchTo(context);
  // Call each event trigger.
  for (let lc__state = { l: fn_oid_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const fcinfo: FunctionCallInfoBaseData = callInfo(0);
    const fnoid: Oid = lc.oid_value;
    elog(14, $c, 1105, 'EventTriggerInvoke')?.("EventTriggerInvoke %u", fnoid);
    // We want each event trigger to be able to see the results of the
    // previous event trigger's action.  Caller is responsible for any
    // command-counter increment that is needed between the event trigger
    // and anything else in the transaction.
    if (first) {
      first = false;
    } else {
      CommandCounterIncrement();
    }
    const flinfo = new FmgrInfo();
    // Look up the function
    fmgr_info(fnoid, flinfo);
    // Call the function, passing no arguments but setting a context.
    fcinfo.flinfo = flinfo;
    fcinfo.context = trigdata as any as Node;
    fcinfo.resultinfo = null;
    fcinfo.fncollation = 0;
    fcinfo.isnull = false;
    fcinfo.nargs = 0;
    const fcusage = new PgStat_FunctionCallUsage();
    pgstat_init_function_usage(fcinfo, fcusage);
    fcinfo.flinfo.fn_addr(fcinfo);
    pgstat_end_function_usage(fcusage, true);
    // Reclaim memory.
    MemoryContextReset(context);
  }
  // Restore old memory context and delete the temporary one.
  MemoryContextSwitchTo(oldcontext);
  MemoryContextDelete(context);
}

/**
 * Do event triggers support this object type?
 *
 * See also event trigger documentation in event-trigger.sgml.
 */
export function EventTriggerSupportsObjectType(obtype: ObjectType): boolean {
  switch (obtype) {
    case OBJECT_DATABASE:
    case OBJECT_TABLESPACE:
    case OBJECT_ROLE:
    case OBJECT_PARAMETER_ACL:
      // no support for global objects (except subscriptions)
      return false;
    case OBJECT_EVENT_TRIGGER:
      // no support for event triggers on event triggers
      return false;
    default:
      return true;
  }
}

/**
 * Do event triggers support this object class?
 *
 * See also event trigger documentation in event-trigger.sgml.
 */
export function EventTriggerSupportsObject(object: ObjectAddress): boolean {
  switch (object.classId) {
    case DatabaseRelationId:
    case TableSpaceRelationId:
    case AuthIdRelationId:
    case AuthMemRelationId:
    case ParameterAclRelationId:
      // no support for global objects (except subscriptions)
      return false;
    case EventTriggerRelationId:
      // no support for event triggers on event triggers
      return false;
    default:
      return true;
  }
}

/**
 * Prepare event trigger state for a new complete query to run, if necessary;
 * returns whether this was done.  If it was, EventTriggerEndCompleteQuery must
 * be called when the query is done, regardless of whether it succeeds or fails
 * -- so use of a PG_TRY block is mandatory.
 */
export function EventTriggerBeginCompleteQuery(): boolean {
  let state_: EventTriggerQueryState = null;
  let cxt: MemoryContextData = null;
  // Currently, sql_drop, table_rewrite, ddl_command_end events are the only
  // reason to have event trigger state at all; so if there are none, don't
  // install one.
  if (!trackDroppedObjectsNeeded()) {
    return false;
  }
  cxt = AllocSetContextCreateInternal(TopMemoryContext, $("event trigger state"), 0, 8192, 8388608);
  state_ = new EventTriggerQueryState();
  state_.cxt = cxt;
  slist_init(state_.SQLDropList);
  state_.in_sql_drop = false;
  state_.table_rewrite_oid = InvalidOid;
  state_.commandCollectionInhibited = currentEventTriggerState ? currentEventTriggerState.commandCollectionInhibited : false;
  state_.currentCommand = null;
  state_.commandList = null;
  state_.previous = currentEventTriggerState;
  currentEventTriggerState = state_;
  return true;
}

/**
 * Query completed (or errored out) -- clean up local state, return to previous
 * one.
 *
 * Note: it's an error to call this routine if EventTriggerBeginCompleteQuery
 * returned false previously.
 *
 * Note: this might be called in the PG_CATCH block of a failing transaction,
 * so be wary of running anything unnecessary.  (In particular, it's probably
 * unwise to try to allocate memory.)
 */
export function EventTriggerEndCompleteQuery(): void {
  let prevstate: EventTriggerQueryState = null;
  prevstate = currentEventTriggerState.previous;
  // this avoids the need for retail pfree of SQLDropList items:
  MemoryContextDelete(currentEventTriggerState.cxt);
  currentEventTriggerState = prevstate;
}

/**
 * Do we need to keep close track of objects being dropped?
 *
 * This is useful because there is a cost to running with them enabled.
 */
export function trackDroppedObjectsNeeded(): boolean {
  // true if any sql_drop, table_rewrite, ddl_command_end event trigger
  // exists
  return EventCacheLookup(EVT_SQLDrop) !== null || EventCacheLookup(EVT_TableRewrite) !== null || EventCacheLookup(EVT_DDLCommandEnd) !== null;
}

// Support for dropped objects information on event trigger functions.
//
// We keep the list of objects dropped by the current command in current
// state's SQLDropList (comprising SQLDropObject items).  Each time a new
// command is to start, a clean EventTriggerQueryState is created; commands
// that drop objects do the dependency.c dance to drop objects, which
// populates the current state's SQLDropList; when the event triggers are
// invoked they can consume the list via pg_event_trigger_dropped_objects().
// When the command finishes, the EventTriggerQueryState is cleared, and
// the one from the previous command is restored (when no command is in
// execution, the current state is NULL).
//
// All this lets us support the case that an event trigger function drops
// objects "reentrantly".

/** Register one object as being dropped by the current command. */
export function EventTriggerSQLDropAddObject(object: ObjectAddress, original: boolean, normal: boolean): void {
  let obj: SQLDropObject = null;
  let oldcxt: MemoryContextData = null;
  if (currentEventTriggerState === null) {
    return;
  }
  oldcxt = MemoryContextSwitchTo(currentEventTriggerState.cxt);
  obj = new SQLDropObject();
  assignAs(ObjectAddress, obj, object);
  obj.original = original;
  obj.normal = normal;
  if (object.classId === NamespaceRelationId) {
    // Special handling is needed for temp namespaces
    if (isTempNamespace(object.objectId)) {
      obj.istemp = true;
    } else if (isAnyTempNamespace(object.objectId)) {
      // don't report temp schemas except my own
      pfree(obj);
      MemoryContextSwitchTo(oldcxt);
      return;
    }
    obj.objname = get_namespace_name(object.objectId);
  } else if (object.classId === AttrDefaultRelationId) {
    // We treat a column default as temp if its table is temp
    let colobject = new ObjectAddress();
    assignAs(ObjectAddress, colobject, GetAttrDefaultColumnAddress(object.objectId));
    if (colobject.objectId !== 0) {
      if (!obtain_object_name_namespace(colobject, obj)) {
        pfree(obj);
        MemoryContextSwitchTo(oldcxt);
        return;
      }
    }
  } else if (object.classId === TriggerRelationId) {
    // Similarly, a trigger is temp if its table is temp
    // Sadly, there's no lsyscache.c support for trigger objects
    let pg_trigger_rel: RelationData = null;
    let sscan: SysScanDescData = null;
    let tuple: HeapTupleData = null;
    let relid: Oid = 0;
    // Fetch the trigger's table OID the hard way
    pg_trigger_rel = table_open(TriggerRelationId, AccessShareLock);
    const skey = allocArray(ScanKeyData, 1);
    ScanKeyInit(skey[0], Anum_pg_trigger_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
    sscan = systable_beginscan(pg_trigger_rel, TriggerOidIndexId, true, null, 1, firstOf(skey));
    tuple = systable_getnext(sscan);
    if (tuple !== null) {
      relid = FormData_pg_trigger.of(GETSTRUCT(tuple)).tgrelid;
    } else {
      relid = InvalidOid; // shouldn't happen
    }
    systable_endscan(sscan);
    table_close(pg_trigger_rel, AccessShareLock);
    // Do nothing if we didn't find the trigger
    if (relid !== 0) {
      const relobject = new ObjectAddress();
      relobject.classId = RelationRelationId;
      relobject.objectId = relid;
      // Arbitrarily set objectSubId nonzero so as not to fill objname
      relobject.objectSubId = 1;
      if (!obtain_object_name_namespace(relobject, obj)) {
        pfree(obj);
        MemoryContextSwitchTo(oldcxt);
        return;
      }
    }
  } else if (object.classId === PolicyRelationId) {
    // Similarly, a policy is temp if its table is temp
    // Sadly, there's no lsyscache.c support for policy objects
    let pg_policy_rel: RelationData = null;
    let sscan: SysScanDescData = null;
    let tuple: HeapTupleData = null;
    let relid: Oid = 0;
    // Fetch the policy's table OID the hard way
    pg_policy_rel = table_open(PolicyRelationId, AccessShareLock);
    const skey = allocArray(ScanKeyData, 1);
    ScanKeyInit(skey[0], Anum_pg_policy_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
    sscan = systable_beginscan(pg_policy_rel, PolicyOidIndexId, true, null, 1, firstOf(skey));
    tuple = systable_getnext(sscan);
    if (tuple !== null) {
      relid = FormData_pg_policy.of(GETSTRUCT(tuple)).polrelid;
    } else {
      relid = InvalidOid; // shouldn't happen
    }
    systable_endscan(sscan);
    table_close(pg_policy_rel, AccessShareLock);
    // Do nothing if we didn't find the policy
    if (relid !== 0) {
      const relobject = new ObjectAddress();
      relobject.classId = RelationRelationId;
      relobject.objectId = relid;
      // Arbitrarily set objectSubId nonzero so as not to fill objname
      relobject.objectSubId = 1;
      if (!obtain_object_name_namespace(relobject, obj)) {
        pfree(obj);
        MemoryContextSwitchTo(oldcxt);
        return;
      }
    }
  } else {
    // Generic handling for all other object classes
    if (!obtain_object_name_namespace(object, obj)) {
      // don't report temp objects except my own
      pfree(obj);
      MemoryContextSwitchTo(oldcxt);
      return;
    }
  }
  // object identity, objname and objargs
  obj.objidentity = getObjectIdentityParts(obj, obj.addrnames$, obj.addrargs$, false);
  // object type
  obj.objecttype = getObjectTypeDescription(obj, false);
  slist_push_head(currentEventTriggerState.SQLDropList, obj.next);
  MemoryContextSwitchTo(oldcxt);
}

/**
 * Fill obj->objname, obj->schemaname, and obj->istemp based on object.
 *
 * Returns true if this object should be reported, false if it should
 * be ignored because it is a temporary object of another session.
 */
export function obtain_object_name_namespace(object: ObjectAddress, obj: SQLDropObject): boolean {
  // Obtain schema names from the object's catalog tuple, if one exists;
  // this lets us skip objects in temp schemas.  We trust that
  // ObjectProperty contains all object classes that can be
  // schema-qualified.
  //
  // Currently, this function does nothing for object classes that are not
  // in ObjectProperty, but we might sometime add special cases for that.
  if (is_objectclass_supported(object.classId)) {
    let catalog: RelationData = null;
    let tuple: HeapTupleData = null;
    catalog = table_open(object.classId, AccessShareLock);
    tuple = get_catalog_object_by_oid(catalog, get_object_attnum_oid(object.classId), object.objectId);
    if (tuple) {
      let attnum: AttrNumber = 0;
      let datum: Datum = 0;
      const isnull = [false];
      attnum = get_object_attnum_namespace(object.classId);
      if (attnum !== InvalidAttrNumber) {
        datum = heap_getattr(tuple, attnum, catalog.rd_att, isnull);
        if (!isnull[0]) {
          let namespaceId: Oid = 0;
          namespaceId = DatumGetObjectId(datum);
          // temp objects are only reported if they are my own
          if (isTempNamespace(namespaceId)) {
            obj.schemaname = $("pg_temp");
            obj.istemp = true;
          } else if (isAnyTempNamespace(namespaceId)) {
            // no need to fill any fields of *obj
            table_close(catalog, AccessShareLock);
            return false;
          } else {
            obj.schemaname = get_namespace_name(namespaceId);
            obj.istemp = false;
          }
        }
      }
      if (get_object_namensp_unique(object.classId) && object.objectSubId === 0) {
        attnum = get_object_attnum_name(object.classId);
        if (attnum !== InvalidAttrNumber) {
          datum = heap_getattr(tuple, attnum, catalog.rd_att, isnull);
          if (!isnull[0]) {
            obj.objname = pstrdup(DatumGetName(datum).data);
          }
        }
      }
    }
    table_close(catalog, AccessShareLock);
  }
  return true;
}

/**
 * pg_event_trigger_dropped_objects
 *
 * Make the list of dropped objects available to the user function run by the
 * Event Trigger.
 */
export function pg_event_trigger_dropped_objects(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  // Protect this function from being called out of context
  if (currentEventTriggerState === null || !currentEventTriggerState.in_sql_drop) {
    throw ereport(21, $c, 1544, 'pg_event_trigger_dropped_objects')(errcode(50463299), errmsg("%s can only be called in a sql_drop event trigger function", "pg_event_trigger_dropped_objects()"));
  }
  // Build tuplestore to hold the result rows
  InitMaterializedSRF(fcinfo, 0);
  const iter = new slist_iter();
  for (iter.cur = currentEventTriggerState.SQLDropList.next; iter.cur !== null; iter.cur = iter.cur.next) {
    let obj: SQLDropObject = null;
    let i: number = 0;
    obj = containerOf(iter.cur, SQLDropObject, 72);
    const values = padArray(newArray<Datum>(12, 0), [0]);
    // classid
    values[i++] = ObjectIdGetDatum(obj.classId);
    // objid
    values[i++] = ObjectIdGetDatum(obj.objectId);
    // objsubid
    values[i++] = Int32GetDatum(obj.objectSubId);
    // original
    values[i++] = BoolGetDatum(obj.original);
    // normal
    values[i++] = BoolGetDatum(obj.normal);
    // is_temporary
    values[i++] = BoolGetDatum(obj.istemp);
    // object_type
    values[i++] = cstring_to_text(obj.objecttype) ?? 0;
    const nulls = padArray(newArray(12, false), [false]);
    // schema_name
    if (obj.schemaname) {
      values[i++] = cstring_to_text(obj.schemaname) ?? 0;
    } else {
      nulls[i++] = true;
    }
    // object_name
    if (obj.objname) {
      values[i++] = cstring_to_text(obj.objname) ?? 0;
    } else {
      nulls[i++] = true;
    }
    // object_identity
    if (obj.objidentity) {
      values[i++] = cstring_to_text(obj.objidentity) ?? 0;
    } else {
      nulls[i++] = true;
    }
    // address_names and address_args
    if (obj.addrnames) {
      values[i++] = strlist_to_textarray(obj.addrnames) ?? 0;
      if (obj.addrargs) {
        values[i++] = strlist_to_textarray(obj.addrargs) ?? 0;
      } else {
        values[i++] = construct_empty_array(25) ?? 0;
      }
    } else {
      nulls[i++] = true;
      nulls[i++] = true;
    }
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  return 0;
}

/**
 * pg_event_trigger_table_rewrite_oid
 *
 * Make the Oid of the table going to be rewritten available to the user
 * function run by the Event Trigger.
 */
export function pg_event_trigger_table_rewrite_oid(fcinfo: FunctionCallInfoBaseData): Datum {
  // Protect this function from being called out of context
  if (currentEventTriggerState === null || currentEventTriggerState.table_rewrite_oid === InvalidOid) {
    throw ereport(21, $c, 1637, 'pg_event_trigger_table_rewrite_oid')(errcode(50463299), errmsg("%s can only be called in a table_rewrite event trigger function", "pg_event_trigger_table_rewrite_oid()"));
  }
  return ObjectIdGetDatum(currentEventTriggerState.table_rewrite_oid);
}

/**
 * pg_event_trigger_table_rewrite_reason
 *
 * Make the rewrite reason available to the user.
 */
export function pg_event_trigger_table_rewrite_reason(fcinfo: FunctionCallInfoBaseData): Datum {
  // Protect this function from being called out of context
  if (currentEventTriggerState === null || currentEventTriggerState.table_rewrite_reason === 0) {
    throw ereport(21, $c, 1658, 'pg_event_trigger_table_rewrite_reason')(errcode(50463299), errmsg("%s can only be called in a table_rewrite event trigger function", "pg_event_trigger_table_rewrite_reason()"));
  }
  return Int32GetDatum(currentEventTriggerState.table_rewrite_reason);
}

// Support for DDL command deparsing
//
// The routines below enable an event trigger function to obtain a list of
// DDL commands as they are executed.  There are three main pieces to this
// feature:
//
// 1) Within ProcessUtilitySlow, or some sub-routine thereof, each DDL command
// adds a struct CollectedCommand representation of itself to the command list,
// using the routines below.
//
// 2) Some time after that, ddl_command_end fires and the command list is made
// available to the event trigger function via pg_event_trigger_ddl_commands();
// the complete command details are exposed as a column of type pg_ddl_command.
//
// 3) An extension can install a function capable of taking a value of type
// pg_ddl_command and transform it into some external, user-visible and/or
// -modifiable representation.

/** Inhibit DDL command collection. */
export function EventTriggerInhibitCommandCollection(): void {
  if (currentEventTriggerState === null) {
    return;
  }
  currentEventTriggerState.commandCollectionInhibited = true;
}

/** Re-establish DDL command collection. */
export function EventTriggerUndoInhibitCommandCollection(): void {
  if (currentEventTriggerState === null) {
    return;
  }
  currentEventTriggerState.commandCollectionInhibited = false;
}

/**
 * EventTriggerCollectSimpleCommand
 *   Save data about a simple DDL command that was just executed
 *
 * address identifies the object being operated on.  secondaryObject is an
 * object address that was related in some way to the executed command; its
 * meaning is command-specific.
 *
 * For instance, for an ALTER obj SET SCHEMA command, objtype is the type of
 * object being moved, objectId is its OID, and secondaryOid is the OID of the
 * old schema.  (The destination schema OID can be obtained by catalog lookup
 * of the object.)
 */
export function EventTriggerCollectSimpleCommand(address: ObjectAddress, secondaryObject: ObjectAddress, parsetree: Node): void {
  let oldcxt: MemoryContextData = null;
  let command: CollectedCommand = null;
  // ignore if event trigger context not set, or collection disabled
  if (currentEventTriggerState === null || currentEventTriggerState.commandCollectionInhibited) {
    return;
  }
  oldcxt = MemoryContextSwitchTo(currentEventTriggerState.cxt);
  command = new CollectedCommand();
  command.type = SCT_Simple;
  command.in_extension = creating_extension;
  assignAs(ObjectAddress, command.d.simple, address);
  assignAs(ObjectAddress, command.d.simple.secondaryObject, secondaryObject);
  command.parsetree = copyObjectImpl(parsetree);
  currentEventTriggerState.commandList = lappend(currentEventTriggerState.commandList, command);
  MemoryContextSwitchTo(oldcxt);
}

/**
 * EventTriggerAlterTableStart
 *   Prepare to receive data on an ALTER TABLE command about to be executed
 *
 * Note we don't collect the command immediately; instead we keep it in
 * currentCommand, and only when we're done processing the subcommands we will
 * add it to the command list.
 */
export function EventTriggerAlterTableStart(parsetree: Node): void {
  let oldcxt: MemoryContextData = null;
  let command: CollectedCommand = null;
  // ignore if event trigger context not set, or collection disabled
  if (currentEventTriggerState === null || currentEventTriggerState.commandCollectionInhibited) {
    return;
  }
  oldcxt = MemoryContextSwitchTo(currentEventTriggerState.cxt);
  command = new CollectedCommand();
  command.type = SCT_AlterTable;
  command.in_extension = creating_extension;
  command.d.alterTable.classId = RelationRelationId;
  command.d.alterTable.objectId = InvalidOid;
  command.d.alterTable.subcmds = null;
  command.parsetree = copyObjectImpl(parsetree);
  command.parent = currentEventTriggerState.currentCommand;
  currentEventTriggerState.currentCommand = command;
  MemoryContextSwitchTo(oldcxt);
}

/**
 * Remember the OID of the object being affected by an ALTER TABLE.
 *
 * This is needed because in some cases we don't know the OID until later.
 */
export function EventTriggerAlterTableRelid(objectId: Oid): void {
  if (currentEventTriggerState === null || currentEventTriggerState.commandCollectionInhibited) {
    return;
  }
  // TimescaleDB unfortunately calls AlterTableInternal() while some other
  // DDL command is being collected, i.e. without
  // EventTriggerAlterTableStart() having been called. Ignore such calls
  // instead of dereferencing a NULL pointer.
  if (currentEventTriggerState.currentCommand === null) {
    return;
  }
  currentEventTriggerState.currentCommand.d.alterTable.objectId = objectId;
}

/**
 * EventTriggerCollectAlterTableSubcmd
 *   Save data about a single part of an ALTER TABLE.
 *
 * Several different commands go through this path, but apart from ALTER TABLE
 * itself, they are all concerned with AlterTableCmd nodes that are generated
 * internally, so that's all that this code needs to handle at the moment.
 */
export function EventTriggerCollectAlterTableSubcmd(subcmd: Node, address: ObjectAddress): void {
  let oldcxt: MemoryContextData = null;
  let newsub: CollectedATSubcmd = null;
  // ignore if event trigger context not set, or collection disabled
  if (currentEventTriggerState === null || currentEventTriggerState.commandCollectionInhibited) {
    return;
  }
  // see EventTriggerAlterTableRelid()
  if (currentEventTriggerState.currentCommand === null) {
    return;
  }
  oldcxt = MemoryContextSwitchTo(currentEventTriggerState.cxt);
  newsub = new CollectedATSubcmd();
  assignAs(ObjectAddress, newsub, address);
  newsub.parsetree = copyObjectImpl(subcmd);
  currentEventTriggerState.currentCommand.d.alterTable.subcmds = lappend(currentEventTriggerState.currentCommand.d.alterTable.subcmds, newsub);
  MemoryContextSwitchTo(oldcxt);
}

/**
 * EventTriggerAlterTableEnd
 *   Finish up saving an ALTER TABLE command, and add it to command list.
 *
 * FIXME this API isn't considering the possibility that an xact/subxact is
 * aborted partway through.  Probably it's best to add an
 * AtEOSubXact_EventTriggers() to fix this.
 */
export function EventTriggerAlterTableEnd(): void {
  let parent: CollectedCommand = null;
  // ignore if event trigger context not set, or collection disabled
  if (currentEventTriggerState === null || currentEventTriggerState.commandCollectionInhibited) {
    return;
  }
  parent = currentEventTriggerState.currentCommand.parent;
  // If no subcommands, don't collect
  if (currentEventTriggerState.currentCommand.d.alterTable.subcmds !== null) {
    let oldcxt: MemoryContextData = null;
    oldcxt = MemoryContextSwitchTo(currentEventTriggerState.cxt);
    currentEventTriggerState.commandList = lappend(currentEventTriggerState.commandList, currentEventTriggerState.currentCommand);
    MemoryContextSwitchTo(oldcxt);
  } else {
    pfree(currentEventTriggerState.currentCommand);
  }
  currentEventTriggerState.currentCommand = parent;
}

/**
 * EventTriggerCollectGrant
 *   Save data about a GRANT/REVOKE command being executed
 *
 * This function creates a copy of the InternalGrant, as the original might
 * not have the right lifetime.
 */
export function EventTriggerCollectGrant(istmt: InternalGrant): void {
  let oldcxt: MemoryContextData = null;
  let command: CollectedCommand = null;
  let icopy: InternalGrant = null;
  let cell: ListCell = null;
  // ignore if event trigger context not set, or collection disabled
  if (currentEventTriggerState === null || currentEventTriggerState.commandCollectionInhibited) {
    return;
  }
  oldcxt = MemoryContextSwitchTo(currentEventTriggerState.cxt);
  // This is tedious, but necessary.
  icopy = new InternalGrant();
  icopy.$set(istmt);
  icopy.objects = list_copy(istmt.objects);
  icopy.grantees = list_copy(istmt.grantees);
  icopy.col_privs = null;
  for (let cell__state = { l: istmt.col_privs, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    icopy.col_privs = lappend(icopy.col_privs, copyObjectImpl(cell.ptr_value));
  }
  // Now collect it, using the copied InternalGrant
  command = new CollectedCommand();
  command.type = SCT_Grant;
  command.in_extension = creating_extension;
  command.d.grant.istmt = icopy;
  command.parsetree = null;
  currentEventTriggerState.commandList = lappend(currentEventTriggerState.commandList, command);
  MemoryContextSwitchTo(oldcxt);
}

/**
 * EventTriggerCollectAlterOpFam
 *   Save data about an ALTER OPERATOR FAMILY ADD/DROP command being
 *   executed
 */
export function EventTriggerCollectAlterOpFam(stmt: AlterOpFamilyStmt, opfamoid: Oid, operators: List, procedures: List): void {
  let oldcxt: MemoryContextData = null;
  let command: CollectedCommand = null;
  // ignore if event trigger context not set, or collection disabled
  if (currentEventTriggerState === null || currentEventTriggerState.commandCollectionInhibited) {
    return;
  }
  oldcxt = MemoryContextSwitchTo(currentEventTriggerState.cxt);
  command = new CollectedCommand();
  command.type = SCT_AlterOpFamily;
  command.in_extension = creating_extension;
  command.d.opfam.classId = 2753;
  command.d.opfam.objectId = opfamoid;
  command.d.opfam.objectSubId = 0;
  command.d.opfam.operators = operators;
  command.d.opfam.procedures = procedures;
  command.parsetree = copyObjectImpl(stmt);
  currentEventTriggerState.commandList = lappend(currentEventTriggerState.commandList, command);
  MemoryContextSwitchTo(oldcxt);
}

/**
 * EventTriggerCollectCreateOpClass
 *   Save data about a CREATE OPERATOR CLASS command being executed
 */
export function EventTriggerCollectCreateOpClass(stmt: CreateOpClassStmt, opcoid: Oid, operators: List, procedures: List): void {
  let oldcxt: MemoryContextData = null;
  let command: CollectedCommand = null;
  // ignore if event trigger context not set, or collection disabled
  if (currentEventTriggerState === null || currentEventTriggerState.commandCollectionInhibited) {
    return;
  }
  oldcxt = MemoryContextSwitchTo(currentEventTriggerState.cxt);
  command = new CollectedCommand();
  command.type = SCT_CreateOpClass;
  command.in_extension = creating_extension;
  command.d.createopc.classId = 2616;
  command.d.createopc.objectId = opcoid;
  command.d.createopc.objectSubId = 0;
  command.d.createopc.operators = operators;
  command.d.createopc.procedures = procedures;
  command.parsetree = copyObjectImpl(stmt);
  currentEventTriggerState.commandList = lappend(currentEventTriggerState.commandList, command);
  MemoryContextSwitchTo(oldcxt);
}

/**
 * EventTriggerCollectAlterTSConfig
 *   Save data about an ALTER TEXT SEARCH CONFIGURATION command being
 *   executed
 */
export function EventTriggerCollectAlterTSConfig(stmt: AlterTSConfigurationStmt, cfgId: Oid, dictIds: Arr<Oid>, ndicts: number): void {
  let oldcxt: MemoryContextData = null;
  let command: CollectedCommand = null;
  // ignore if event trigger context not set, or collection disabled
  if (currentEventTriggerState === null || currentEventTriggerState.commandCollectionInhibited) {
    return;
  }
  oldcxt = MemoryContextSwitchTo(currentEventTriggerState.cxt);
  command = new CollectedCommand();
  command.type = SCT_AlterTSConfig;
  command.in_extension = creating_extension;
  command.d.atscfg.classId = 3602;
  command.d.atscfg.objectId = cfgId;
  command.d.atscfg.objectSubId = 0;
  if (ndicts > 0) {
    command.d.atscfg.dictIds = numbers(Uint32Array, ndicts);
    copyNumbers(command.d.atscfg.dictIds, 0, dictIds, 0, "u32", 4 * ndicts);
  }
  command.d.atscfg.ndicts = ndicts;
  command.parsetree = copyObjectImpl(stmt);
  currentEventTriggerState.commandList = lappend(currentEventTriggerState.commandList, command);
  MemoryContextSwitchTo(oldcxt);
}

/**
 * EventTriggerCollectAlterDefPrivs
 *   Save data about an ALTER DEFAULT PRIVILEGES command being
 *   executed
 */
export function EventTriggerCollectAlterDefPrivs(stmt: AlterDefaultPrivilegesStmt): void {
  let oldcxt: MemoryContextData = null;
  let command: CollectedCommand = null;
  // ignore if event trigger context not set, or collection disabled
  if (currentEventTriggerState === null || currentEventTriggerState.commandCollectionInhibited) {
    return;
  }
  oldcxt = MemoryContextSwitchTo(currentEventTriggerState.cxt);
  command = new CollectedCommand();
  command.type = SCT_AlterDefaultPrivileges;
  command.d.defprivs.objtype = stmt.action.objtype;
  command.in_extension = creating_extension;
  command.parsetree = copyObjectImpl(stmt);
  currentEventTriggerState.commandList = lappend(currentEventTriggerState.commandList, command);
  MemoryContextSwitchTo(oldcxt);
}

/**
 * In a ddl_command_end event trigger, this function reports the DDL commands
 * being run.
 */
export function pg_event_trigger_ddl_commands(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let lc: ListCell = null;
  // Protect this function from being called out of context
  if (currentEventTriggerState === null) {
    throw ereport(21, $c, 2086, 'pg_event_trigger_ddl_commands')(errcode(50463299), errmsg("%s can only be called in an event trigger function", "pg_event_trigger_ddl_commands()"));
  }
  // Build tuplestore to hold the result rows
  InitMaterializedSRF(fcinfo, 0);
  for (let lc__state = { l: currentEventTriggerState.commandList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const cmd: CollectedCommand = lc.ptr_value;
    let i: number = 0;
    // For IF NOT EXISTS commands that attempt to create an existing
    // object, the returned OID is Invalid.  Don't return anything.
    //
    // One might think that a viable alternative would be to look up the
    // Oid of the existing object and run the deparse with that.  But
    // since the parse tree might be different from the one that created
    // the object in the first place, we might not end up in a consistent
    // state anyway.
    if (cmd.type === SCT_Simple && cmd.d.simple.objectId === 0) {
      continue;
    }
    let addr = new ObjectAddress();
    const nulls = padArray(newArray(9, false), [false]);
    const values = newArray<Datum>(9, 0);
    switch (cmd.type) {
      case SCT_Simple:
      case SCT_AlterTable:
      case SCT_AlterOpFamily:
      case SCT_CreateOpClass:
      case SCT_AlterTSConfig:
        {
          let identity: Ptr = null;
          let type: Ptr = null;
          let schema: Ptr = null;
          if (cmd.type === SCT_Simple) {
            assignAs(ObjectAddress, addr, cmd.d.simple);
          } else if (cmd.type === SCT_AlterTable) {
            addr.classId = cmd.d.alterTable.classId;
            addr.objectId = cmd.d.alterTable.objectId;
            addr.objectSubId = 0;
          } else if (cmd.type === SCT_AlterOpFamily) {
            assignAs(ObjectAddress, addr, cmd.d.opfam);
          } else if (cmd.type === SCT_CreateOpClass) {
            assignAs(ObjectAddress, addr, cmd.d.createopc);
          } else if (cmd.type === SCT_AlterTSConfig) {
            assignAs(ObjectAddress, addr, cmd.d.atscfg);
          }
          // If an object was dropped in the same command we may end
          // up in a situation where we generated a message but can
          // no longer look for the object information, so skip it
          // rather than failing.  This can happen for example with
          // some subcommand combinations of ALTER TABLE.
          identity = getObjectIdentity(addr, true);
          if (identity === null) {
            continue;
          }
          // The type can never be NULL.
          type = getObjectTypeDescription(addr, true);
          // Obtain schema name, if any ("pg_temp" if a temp
          // object). If the object class is not in the supported
          // list here, we assume it's a schema-less object type,
          // and thus "schema" remains set to NULL.
          if (is_objectclass_supported(addr.classId)) {
            let nspAttnum: AttrNumber = 0;
            nspAttnum = get_object_attnum_namespace(addr.classId);
            if (nspAttnum !== InvalidAttrNumber) {
              let catalog: RelationData = null;
              let objtup: HeapTupleData = null;
              let schema_oid: Oid = 0;
              const isnull = [false];
              catalog = table_open(addr.classId, AccessShareLock);
              objtup = get_catalog_object_by_oid(catalog, get_object_attnum_oid(addr.classId), addr.objectId);
              if (objtup === null) {
                throw elog(21, $c, 2178, 'pg_event_trigger_ddl_commands')("cache lookup failed for object %u/%u", addr.classId, addr.objectId);
              }
              schema_oid = DatumGetObjectId(heap_getattr(objtup, nspAttnum, catalog.rd_att, isnull));
              if (isnull[0]) {
                throw elog(21, $c, 2184, 'pg_event_trigger_ddl_commands')("invalid null namespace in object %u/%u/%d", addr.classId, addr.objectId, addr.objectSubId);
              }
              schema = get_namespace_name_or_temp(schema_oid);
              table_close(catalog, AccessShareLock);
            }
          }
          // classid
          values[i++] = ObjectIdGetDatum(addr.classId);
          // objid
          values[i++] = ObjectIdGetDatum(addr.objectId);
          // objsubid
          values[i++] = Int32GetDatum(addr.objectSubId);
          // command tag
          values[i++] = cstring_to_text(CreateCommandName(cmd.parsetree)) ?? 0;
          // object_type
          values[i++] = cstring_to_text(type) ?? 0;
          // schema
          if (schema === null) {
            nulls[i++] = true;
          } else {
            values[i++] = cstring_to_text(schema) ?? 0;
          }
          // identity
          values[i++] = cstring_to_text(identity) ?? 0;
          // in_extension
          values[i++] = BoolGetDatum(cmd.in_extension);
          // command
          values[i++] = BigInt(lc__state.i + 1);
        }
        break;
      case SCT_AlterDefaultPrivileges:
        // classid
        nulls[i++] = true;
        // objid
        nulls[i++] = true;
        // objsubid
        nulls[i++] = true;
        // command tag
        values[i++] = cstring_to_text(CreateCommandName(cmd.parsetree)) ?? 0;
        // object_type
        values[i++] = cstring_to_text(stringify_adefprivs_objtype(cmd.d.defprivs.objtype)) ?? 0;
        // schema
        nulls[i++] = true;
        // identity
        nulls[i++] = true;
        // in_extension
        values[i++] = BoolGetDatum(cmd.in_extension);
        // command
        values[i++] = BigInt(lc__state.i + 1);
        break;
      case SCT_Grant:
        // classid
        nulls[i++] = true;
        // objid
        nulls[i++] = true;
        // objsubid
        nulls[i++] = true;
        // command tag
        values[i++] = cstring_to_text(cmd.d.grant.istmt.is_grant ? $("GRANT") : $("REVOKE")) ?? 0;
        // object_type
        values[i++] = cstring_to_text(stringify_grant_objtype(cmd.d.grant.istmt.objtype)) ?? 0;
        // schema
        nulls[i++] = true;
        // identity
        nulls[i++] = true;
        // in_extension
        values[i++] = BoolGetDatum(cmd.in_extension);
        // command
        values[i++] = BigInt(lc__state.i + 1);
        break;
    }
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  return 0;
}

/**
 * Return the ObjectType as a string, as it would appear in GRANT and
 * REVOKE commands.
 */
export function stringify_grant_objtype(objtype: ObjectType): Ptr {
  switch (objtype) {
    case OBJECT_COLUMN:
      return $("COLUMN");
    case OBJECT_TABLE:
      return $("TABLE");
    case OBJECT_SEQUENCE:
      return $("SEQUENCE");
    case OBJECT_DATABASE:
      return $("DATABASE");
    case OBJECT_DOMAIN:
      return $("DOMAIN");
    case OBJECT_FDW:
      return $("FOREIGN DATA WRAPPER");
    case OBJECT_FOREIGN_SERVER:
      return $("FOREIGN SERVER");
    case OBJECT_FUNCTION:
      return $("FUNCTION");
    case OBJECT_LANGUAGE:
      return $("LANGUAGE");
    case OBJECT_LARGEOBJECT:
      return $("LARGE OBJECT");
    case OBJECT_SCHEMA:
      return $("SCHEMA");
    case OBJECT_PARAMETER_ACL:
      return $("PARAMETER");
    case OBJECT_PROCEDURE:
      return $("PROCEDURE");
    case OBJECT_ROUTINE:
      return $("ROUTINE");
    case OBJECT_TABLESPACE:
      return $("TABLESPACE");
    case OBJECT_TYPE:
      return $("TYPE");
    // these currently aren't used
    case OBJECT_ACCESS_METHOD:
    case OBJECT_AGGREGATE:
    case OBJECT_AMOP:
    case OBJECT_AMPROC:
    case OBJECT_ATTRIBUTE:
    case OBJECT_CAST:
    case OBJECT_COLLATION:
    case OBJECT_CONVERSION:
    case OBJECT_DEFAULT:
    case OBJECT_DEFACL:
    case OBJECT_DOMCONSTRAINT:
    case OBJECT_EVENT_TRIGGER:
    case OBJECT_EXTENSION:
    case OBJECT_FOREIGN_TABLE:
    case OBJECT_INDEX:
    case OBJECT_MATVIEW:
    case OBJECT_OPCLASS:
    case OBJECT_OPERATOR:
    case OBJECT_OPFAMILY:
    case OBJECT_POLICY:
    case OBJECT_PUBLICATION:
    case OBJECT_PUBLICATION_EXCLUDED_REL:
    case OBJECT_PUBLICATION_NAMESPACE:
    case OBJECT_PUBLICATION_REL:
    case OBJECT_ROLE:
    case OBJECT_RULE:
    case OBJECT_STATISTIC_EXT:
    case OBJECT_SUBSCRIPTION:
    case OBJECT_TABCONSTRAINT:
    case OBJECT_TRANSFORM:
    case OBJECT_TRIGGER:
    case OBJECT_TSCONFIGURATION:
    case OBJECT_TSDICTIONARY:
    case OBJECT_TSPARSER:
    case OBJECT_TSTEMPLATE:
    case OBJECT_USER_MAPPING:
    case OBJECT_VIEW:
      throw elog(21, $c, 2347, 'stringify_grant_objtype')("unsupported object type: %d", objtype | 0);
  }
  return $("???"); // keep compiler quiet
}

/**
 * Return the ObjectType as a string; as above, but use the spelling
 * in ALTER DEFAULT PRIVILEGES commands instead.  Generally this is just
 * the plural.
 */
export function stringify_adefprivs_objtype(objtype: ObjectType): Ptr {
  switch (objtype) {
    case OBJECT_COLUMN:
      return $("COLUMNS");
    case OBJECT_TABLE:
      return $("TABLES");
    case OBJECT_SEQUENCE:
      return $("SEQUENCES");
    case OBJECT_DATABASE:
      return $("DATABASES");
    case OBJECT_DOMAIN:
      return $("DOMAINS");
    case OBJECT_FDW:
      return $("FOREIGN DATA WRAPPERS");
    case OBJECT_FOREIGN_SERVER:
      return $("FOREIGN SERVERS");
    case OBJECT_FUNCTION:
      return $("FUNCTIONS");
    case OBJECT_LANGUAGE:
      return $("LANGUAGES");
    case OBJECT_LARGEOBJECT:
      return $("LARGE OBJECTS");
    case OBJECT_SCHEMA:
      return $("SCHEMAS");
    case OBJECT_PROCEDURE:
      return $("PROCEDURES");
    case OBJECT_ROUTINE:
      return $("ROUTINES");
    case OBJECT_TABLESPACE:
      return $("TABLESPACES");
    case OBJECT_TYPE:
      return $("TYPES");
    // these currently aren't used
    case OBJECT_ACCESS_METHOD:
    case OBJECT_AGGREGATE:
    case OBJECT_AMOP:
    case OBJECT_AMPROC:
    case OBJECT_ATTRIBUTE:
    case OBJECT_CAST:
    case OBJECT_COLLATION:
    case OBJECT_CONVERSION:
    case OBJECT_DEFAULT:
    case OBJECT_DEFACL:
    case OBJECT_DOMCONSTRAINT:
    case OBJECT_EVENT_TRIGGER:
    case OBJECT_EXTENSION:
    case OBJECT_FOREIGN_TABLE:
    case OBJECT_INDEX:
    case OBJECT_MATVIEW:
    case OBJECT_OPCLASS:
    case OBJECT_OPERATOR:
    case OBJECT_OPFAMILY:
    case OBJECT_PARAMETER_ACL:
    case OBJECT_POLICY:
    case OBJECT_PUBLICATION:
    case OBJECT_PUBLICATION_EXCLUDED_REL:
    case OBJECT_PUBLICATION_NAMESPACE:
    case OBJECT_PUBLICATION_REL:
    case OBJECT_ROLE:
    case OBJECT_RULE:
    case OBJECT_STATISTIC_EXT:
    case OBJECT_SUBSCRIPTION:
    case OBJECT_TABCONSTRAINT:
    case OBJECT_TRANSFORM:
    case OBJECT_TRIGGER:
    case OBJECT_TSCONFIGURATION:
    case OBJECT_TSDICTIONARY:
    case OBJECT_TSPARSER:
    case OBJECT_TSTEMPLATE:
    case OBJECT_USER_MAPPING:
    case OBJECT_VIEW:
      throw elog(21, $c, 2432, 'stringify_adefprivs_objtype')("unsupported object type: %d", objtype | 0);
  }
  return $("???"); // keep compiler quiet
}
