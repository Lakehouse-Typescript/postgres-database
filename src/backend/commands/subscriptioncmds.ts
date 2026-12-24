// subscriptioncmds.c
//   subscription catalog manipulation functions
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/commands/subscriptioncmds.c
import { heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { track_commit_timestamp } from '../access/transam/commit_ts.ts';
import { LookupGXactBySubid } from '../access/transam/twophase.ts';
import { PreventInTransactionBlock } from '../access/transam/xact.ts';
import { wal_level } from '../access/transam/xlog.ts';
import { aclcheck_error, object_aclcheck, object_ownercheck } from '../catalog/aclchk.ts';
import { GetNewOidWithIndex } from '../catalog/catalog.ts';
import { CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate } from '../catalog/indexing.ts';
import { RangeVarGetRelidExtended } from '../catalog/namespace.ts';
import { RunObjectDropHook, RunObjectPostAlterHook, RunObjectPostCreateHook, object_access_hook } from '../catalog/objectaccess.ts';
import { deleteDependencyRecordsFor, deleteDependencyRecordsForSpecific, recordDependencyOn } from '../catalog/pg_depend.ts';
import { changeDependencyOnOwner, deleteSharedDependencyRecordsFor, recordDependencyOnOwner } from '../catalog/pg_shdepend.ts';
import { AddSubscriptionRelState, GetPublicationsStr, GetSubscription, GetSubscriptionRelState, GetSubscriptionRelations, RemoveSubscriptionRel, SubscriptionConninfo, UpdateSubscriptionRelState } from '../catalog/pg_subscription.ts';
import { defGetBoolean, defGetInt32, defGetString, errorConflictingDefElem } from './define.ts';
import { EventTriggerSQLDropAddObject } from './event_trigger.ts';
import { CheckSubscriptionTargetRel } from '../executor/execReplication.ts';
import { ExecDropSingleTupleTableSlot, MakeSingleTupleTableSlot, TTSOpsMinimalTuple } from '../executor/execTuples.ts';
import { ForeignServerConnectionString, GetForeignDataWrapper, GetForeignServer, GetForeignServerByName, GetUserMappingExtended } from '../foreign/foreign.ts';
import { equal } from '../nodes/equalfuncs.ts';
import { lappend, list_append_unique, list_copy, list_delete, list_delete_nth_cell, list_free } from '../nodes/list.ts';
import { makeRangeVar } from '../nodes/makefuncs.ts';
import { makeString } from '../nodes/value.ts';
import { ApplyLauncherForgetWorkerStartTime, ApplyLauncherWakeupAtCommit, logicalrep_worker_stop, logicalrep_workers_find } from '../replication/logical/launcher.ts';
import { replorigin_by_name, replorigin_create, replorigin_drop_by_name, replorigin_get_progress } from '../replication/logical/origin.ts';
import { ReplicationSlotNameForTablesync, UpdateTwoPhaseState } from '../replication/logical/tablesync.ts';
import { LogicalRepWorkersWakeupAtCommit, ReplicationOriginNameForLogicalRep } from '../replication/logical/worker.ts';
import { ReplicationSlotValidateName } from '../replication/slot.ts';
import { WalReceiverFunctions } from '../replication/walreceiver.ts';
import { LockSharedObject } from '../storage/lmgr/lmgr.ts';
import { pgstat_create_subscription, pgstat_drop_subscription } from '../utils/activity/pgstat_subscription.ts';
import { check_can_set_role, has_privs_of_role } from '../utils/adt/acl.ts';
import { construct_array_builtin } from '../utils/adt/arrayfuncs.ts';
import { namein } from '../utils/adt/name.ts';
import { oid_cmp } from '../utils/adt/oid.ts';
import { pg_lsn_in } from '../utils/adt/pg_lsn.ts';
import { quote_literal_cstr } from '../utils/adt/quote.ts';
import { cstring_to_text, text_to_cstring } from '../utils/adt/varlena.ts';
import { get_database_name, get_namespace_name, get_rel_name, get_rel_namespace, get_rel_relkind } from '../utils/cache/lsyscache.ts';
import { GetSysCacheOid, ReleaseSysCache, SearchSysCache2, SearchSysCacheCopy, SysCacheGetAttr, SysCacheGetAttrNotNull } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errdetail_plural, errhint, errmsg, errmsg_internal, errmsg_plural } from '../utils/error/elog.ts';
import { load_file } from '../utils/fmgr/dfmgr.ts';
import { DirectFunctionCall1Coll } from '../utils/fmgr/fmgr.ts';
import { MyDatabaseId } from '../utils/init/globals.ts';
import { GetUserId, GetUserNameFromId } from '../utils/init/miscinit.ts';
import { parse_int, set_config_option } from '../utils/misc/guc.ts';
import { InjectionPointRun } from '../utils/misc/injection_point.ts';
import { superuser, superuser_arg } from '../utils/misc/superuser.ts';
import { CurrentMemoryContext, MemoryContextDelete, pstrdup } from '../utils/mmgr/mcxt.ts';
import { tuplestore_gettupleslot } from '../utils/sort/tuplestore.ts';
import { psprintf } from '../../common/psprintf.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../common/stringinfo.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { WAL_LEVEL_REPLICA } from '../../include/access/xlog.ts';
import { InvalidXLogRecPtr } from '../../include/access/xlogdefs.ts';
import { DEPENDENCY_NORMAL } from '../../include/catalog/dependency.ts';
import { RVR_MISSING_OK } from '../../include/catalog/namespace.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { ROLE_PG_CREATE_SUBSCRIPTION } from '../../include/catalog/pg_authid_d.ts';
import { RELKIND_SEQUENCE } from '../../include/catalog/pg_class_d.ts';
import { DatabaseRelationId } from '../../include/catalog/pg_database_d.ts';
import { ForeignServerRelationId } from '../../include/catalog/pg_foreign_server_d.ts';
import { FormData_pg_subscription } from '../../include/catalog/pg_subscription.ts';
import { Anum_pg_subscription_oid, Anum_pg_subscription_subbinary, Anum_pg_subscription_subconninfo, Anum_pg_subscription_subdbid, Anum_pg_subscription_subdisableonerr, Anum_pg_subscription_subenabled, Anum_pg_subscription_subfailover, Anum_pg_subscription_submaxretention, Anum_pg_subscription_subname, Anum_pg_subscription_suborigin, Anum_pg_subscription_subowner, Anum_pg_subscription_subpasswordrequired, Anum_pg_subscription_subpublications, Anum_pg_subscription_subretaindeadtuples, Anum_pg_subscription_subretentionactive, Anum_pg_subscription_subrunasowner, Anum_pg_subscription_subserver, Anum_pg_subscription_subskiplsn, Anum_pg_subscription_subslotname, Anum_pg_subscription_substream, Anum_pg_subscription_subsynccommit, Anum_pg_subscription_subtwophasestate, Anum_pg_subscription_subwalrcvtimeout, LOGICALREP_STREAM_OFF, LOGICALREP_STREAM_ON, LOGICALREP_STREAM_PARALLEL, LOGICALREP_TWOPHASE_STATE_DISABLED, LOGICALREP_TWOPHASE_STATE_ENABLED, LOGICALREP_TWOPHASE_STATE_PENDING, SubscriptionObjectIndexId, SubscriptionRelationId } from '../../include/catalog/pg_subscription_d.ts';
import { SUBREL_STATE_INIT, SUBREL_STATE_READY, SUBREL_STATE_SYNCDONE, SubscriptionRelRelationId } from '../../include/catalog/pg_subscription_rel_d.ts';
import { BOOLOID, CHAROID, INT2VECTOROID, NAMEARRAYOID, TEXTOID } from '../../include/catalog/pg_type_d.ts';
import { SUBSCRIPTIONNAME, SUBSCRIPTIONOID } from '../../include/catalog/syscache_ids.ts';
import { ExecClearTuple, slot_getattr } from '../../include/executor/tuptable.inline.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { T_Integer } from '../../include/nodes/nodes.ts';
import { ACL_CREATE, ACL_USAGE, ALTER_SUBSCRIPTION_ADD_PUBLICATION, ALTER_SUBSCRIPTION_CONNECTION, ALTER_SUBSCRIPTION_DROP_PUBLICATION, ALTER_SUBSCRIPTION_ENABLED, ALTER_SUBSCRIPTION_OPTIONS, ALTER_SUBSCRIPTION_REFRESH_PUBLICATION, ALTER_SUBSCRIPTION_REFRESH_SEQUENCES, ALTER_SUBSCRIPTION_SERVER, ALTER_SUBSCRIPTION_SET_PUBLICATION, ALTER_SUBSCRIPTION_SKIP, OBJECT_DATABASE, OBJECT_FOREIGN_SERVER, OBJECT_SUBSCRIPTION } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { WALRCV_ERROR, WALRCV_OK_COMMAND, WALRCV_OK_TUPLES } from '../../include/replication/walreceiver.ts';
import { walrcv_clear_result } from '../../include/replication/walreceiver.inline.ts';
import { CRS_NOEXPORT_SNAPSHOT } from '../../include/replication/walsender.ts';
import { LogicalRepWorker, WORKERTYPE_SEQUENCESYNC, WORKERTYPE_TABLESYNC } from '../../include/replication/worker_internal.ts';
import { AccessExclusiveLock, NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_NOT_OWNER, ACLCHECK_OK } from '../../include/utils/acl.ts';
import { ERROR, NOTICE, WARNING } from '../../include/utils/elog.ts';
import { ERRCODE_UNDEFINED_OBJECT } from '../../include/utils/errcodes.ts';
import { GUC_ACTION_SET, PGC_BACKEND, PGC_S_TEST } from '../../include/utils/guc.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { DatumGetLSN, LSNGetDatum } from '../../include/utils/pg_lsn.inline.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, byteArray, elemAt, fieldBox, fillAs, intPtr, memOf, newArray, newBytes, numbers, offOf, scalarBox, shr64, toInt8, typed } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, CharGetDatum, DatumGetBool, DatumGetChar, DatumGetName, DatumGetPointer, Int32GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport, finallyError, tryStart } from '../../runtime/error.ts';
import { bsearch, strcmp } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../runtime/memory.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import { testing } from '../../runtime/testing.ts';
import type { WalReceiverConn } from '../replication/libpqwalreceiver/libpqwalreceiver.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { ReplOriginId, XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { Subscription } from '../../include/catalog/pg_subscription.ts';
import type { SubscriptionRelState } from '../../include/catalog/pg_subscription_rel.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { ForeignDataWrapper, ForeignServer } from '../../include/foreign/foreign.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { AlterSubscriptionStmt, CreateSubscriptionStmt, DefElem, DropSubscriptionStmt } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { RangeVar } from '../../include/nodes/primnodes.ts';
import type { Integer } from '../../include/nodes/value.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { WalRcvExecResult } from '../../include/replication/walreceiver.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { ArrayType } from '../../include/utils/array.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export const SUBOPT_CONNECT = 1;
export const SUBOPT_ENABLED = 2;
export const SUBOPT_CREATE_SLOT = 4;
export const SUBOPT_SLOT_NAME = 8;
export const SUBOPT_COPY_DATA = 16;
export const SUBOPT_SYNCHRONOUS_COMMIT = 32;
export const SUBOPT_REFRESH = 64;
export const SUBOPT_BINARY = 128;
export const SUBOPT_STREAMING = 256;
export const SUBOPT_TWOPHASE_COMMIT = 512;
export const SUBOPT_DISABLE_ON_ERR = 1024;
export const SUBOPT_PASSWORD_REQUIRED = 2048;
export const SUBOPT_RUN_AS_OWNER = 4096;
export const SUBOPT_FAILOVER = 8192;
export const SUBOPT_RETAIN_DEAD_TUPLES = 16384;
export const SUBOPT_MAX_RETENTION_DURATION = 32768;
export const SUBOPT_ORIGIN = 262144;
export const SUBOPT_LSN = 131072;
export const SUBOPT_WAL_RECEIVER_TIMEOUT = 65536;

/**
 * Structure to hold a bitmap representing the user-provided CREATE/ALTER
 * SUBSCRIPTION command options and the parsed/default values of each of them.
 */
export class SubOpts extends Struct {
  specified_opts: number = 0;
  slot_name: Ptr = null;
  synchronous_commit: Ptr = null;
  connect: boolean = false;
  enabled: boolean = false;
  create_slot: boolean = false;
  copy_data: boolean = false;
  refresh: boolean = false;
  binary: boolean = false;
  streaming: number = 0;
  twophase$v: boolean = false;
  twophase$p: Arr<boolean> = null;
  get twophase(): boolean { const p = this.twophase$p; return p === null ? this.twophase$v : p[0]; }
  set twophase(v: boolean) { const p = this.twophase$p; if (p === null) this.twophase$v = v; else p[0] = v; }
  get twophase$(): Arr<boolean> { return (this.twophase$p ??= fieldBox(this.twophase$v, "bool")); }
  disableonerr: boolean = false;
  passwordrequired: boolean = false;
  runasowner: boolean = false;
  failover$v: boolean = false;
  failover$p: Arr<boolean> = null;
  get failover(): boolean { const p = this.failover$p; return p === null ? this.failover$v : p[0]; }
  set failover(v: boolean) { const p = this.failover$p; if (p === null) this.failover$v = v; else p[0] = v; }
  get failover$(): Arr<boolean> { return (this.failover$p ??= fieldBox(this.failover$v, "bool")); }
  retaindeadtuples: boolean = false;
  maxretention: number = 0;
  origin: Ptr = null;
  lsn: XLogRecPtr = 0;
  wal_receiver_timeout: Ptr = null;
  $copy(s: any): void { this.specified_opts = s.specified_opts; this.slot_name = s.slot_name; this.synchronous_commit = s.synchronous_commit; this.connect = s.connect; this.enabled = s.enabled; this.create_slot = s.create_slot; this.copy_data = s.copy_data; this.refresh = s.refresh; this.binary = s.binary; this.streaming = s.streaming; this.twophase = s.twophase; this.disableonerr = s.disableonerr; this.passwordrequired = s.passwordrequired; this.runasowner = s.runasowner; this.failover = s.failover; this.retaindeadtuples = s.retaindeadtuples; this.maxretention = s.maxretention; this.origin = s.origin; this.lsn = s.lsn; this.wal_receiver_timeout = s.wal_receiver_timeout; }
  $clear(): void { this.specified_opts = 0; this.slot_name = null; this.synchronous_commit = null; this.connect = false; this.enabled = false; this.create_slot = false; this.copy_data = false; this.refresh = false; this.binary = false; this.streaming = 0; this.twophase = false; this.disableonerr = false; this.passwordrequired = false; this.runasowner = false; this.failover = false; this.retaindeadtuples = false; this.maxretention = 0; this.origin = null; this.lsn = 0; this.wal_receiver_timeout = null; }
  static at(p: SubOpts, i: number): SubOpts { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["specified_opts", 0, "u32", 0], ["slot_name", 8, "ptr", 0], ["synchronous_commit", 16, "ptr", 0], ["connect", 24, "bool", 0], ["enabled", 25, "bool", 0], ["create_slot", 26, "bool", 0], ["copy_data", 27, "bool", 0], ["refresh", 28, "bool", 0], ["binary", 29, "bool", 0], ["streaming", 30, "i8", 0], ["twophase", 31, "bool", 0], ["disableonerr", 32, "bool", 0], ["passwordrequired", 33, "bool", 0], ["runasowner", 34, "bool", 0], ["failover", 35, "bool", 0], ["retaindeadtuples", 36, "bool", 0], ["maxretention", 40, "i32", 0], ["origin", 48, "ptr", 0], ["lsn", 56, "un64", 0], ["wal_receiver_timeout", 64, "ptr", 0]];
}

/**
 * PublicationRelKind represents a relation included in a publication.
 * It stores the schema-qualified relation name (rv) and its kind (relkind).
 */
export class PublicationRelKind extends Struct {
  rv: RangeVar = null;
  relkind: number = 0;
  $copy(s: any): void { this.rv = s.rv; this.relkind = s.relkind; }
  $clear(): void { this.rv = null; this.relkind = 0; }
  static at(p: PublicationRelKind, i: number): PublicationRelKind { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["rv", 0, "ptr", 0], ["relkind", 8, "i8", 0]];
}

export class SubRemoveRels extends Struct {
  relid: Oid = 0;
  state: number = 0;
  $copy(s: any): void { this.relid = s.relid; this.state = s.state; }
  $clear(): void { this.relid = 0; this.state = 0; }
  static at(p: SubRemoveRels, i: number): SubRemoveRels { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["relid", 0, "u32", 0], ["state", 4, "i8", 0]];
}

/** For error reports. */
const $c = 'subscriptioncmds.c';

// Options that can be specified by the user in CREATE/ALTER SUBSCRIPTION
// command.

// check if the 'val' has 'bits' set

// Structure to hold a bitmap representing the user-provided CREATE/ALTER
// SUBSCRIPTION command options and the parsed/default values of each of them.

// PublicationRelKind represents a relation included in a publication.
// It stores the schema-qualified relation name (rv) and its kind (relkind).

/**
 * Common option parsing function for CREATE and ALTER SUBSCRIPTION commands.
 *
 * Since not all options can be specified in both commands, this function
 * will report an error if mutually exclusive options are specified.
 */
export function parse_subscription_options(pstate: ParseState, stmt_options: List, supported_opts: number, opts: SubOpts): void {
  let lc: ListCell = null;
  // Start out with cleared opts.
  opts.$zero();
  // caller must expect some option
  // If connect option is supported, these others also need to be.
  // Set default values for the supported options.
  if ((supported_opts & 0x1) === 0x1) {
    opts.connect = true;
  }
  if ((supported_opts & 0x2) === 0x2) {
    opts.enabled = true;
  }
  if ((supported_opts & 0x4) === 0x4) {
    opts.create_slot = true;
  }
  if ((supported_opts & 0x10) === 0x10) {
    opts.copy_data = true;
  }
  if ((supported_opts & 0x40) === 0x40) {
    opts.refresh = true;
  }
  if ((supported_opts & 0x80) === 0x80) {
    opts.binary = false;
  }
  if ((supported_opts & 0x100) === 0x100) {
    opts.streaming = LOGICALREP_STREAM_PARALLEL;
  }
  if ((supported_opts & 0x200) === 0x200) {
    opts.twophase = false;
  }
  if ((supported_opts & 0x400) === 0x400) {
    opts.disableonerr = false;
  }
  if ((supported_opts & 0x800) === 0x800) {
    opts.passwordrequired = true;
  }
  if ((supported_opts & 0x1000) === 0x1000) {
    opts.runasowner = false;
  }
  if ((supported_opts & 0x2000) === 0x2000) {
    opts.failover = false;
  }
  if ((supported_opts & 0x4000) === 0x4000) {
    opts.retaindeadtuples = false;
  }
  if ((supported_opts & 0x8000) === 0x8000) {
    opts.maxretention = 0;
  }
  if ((supported_opts & 0x40000) === 0x40000) {
    opts.origin = pstrdup($("any"));
  }
  // Parse options
  for (let lc__state = { l: stmt_options, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const defel: DefElem = lc.ptr_value;
    if ((supported_opts & 0x1) === 0x1 && strcmp(defel.defname, $("connect")) === 0) {
      if ((opts.specified_opts & 0x1) === 0x1) {
        errorConflictingDefElem(defel, pstate);
      }
      opts.specified_opts = (opts.specified_opts | SUBOPT_CONNECT) >>> 0;
      opts.connect = defGetBoolean(defel);
    } else if ((supported_opts & 0x2) === 0x2 && strcmp(defel.defname, $("enabled")) === 0) {
      if ((opts.specified_opts & 0x2) === 0x2) {
        errorConflictingDefElem(defel, pstate);
      }
      opts.specified_opts = (opts.specified_opts | SUBOPT_ENABLED) >>> 0;
      opts.enabled = defGetBoolean(defel);
    } else if ((supported_opts & 0x4) === 0x4 && strcmp(defel.defname, $("create_slot")) === 0) {
      if ((opts.specified_opts & 0x4) === 0x4) {
        errorConflictingDefElem(defel, pstate);
      }
      opts.specified_opts = (opts.specified_opts | SUBOPT_CREATE_SLOT) >>> 0;
      opts.create_slot = defGetBoolean(defel);
    } else if ((supported_opts & 0x8) === 0x8 && strcmp(defel.defname, $("slot_name")) === 0) {
      if ((opts.specified_opts & 0x8) === 0x8) {
        errorConflictingDefElem(defel, pstate);
      }
      opts.specified_opts = (opts.specified_opts | SUBOPT_SLOT_NAME) >>> 0;
      opts.slot_name = defGetString(defel);
      // Setting slot_name = NONE is treated as no slot name.
      if (strcmp(opts.slot_name, $("none")) === 0) {
        opts.slot_name = null;
      } else {
        ReplicationSlotValidateName(opts.slot_name, false, ERROR);
      }
    } else if ((supported_opts & 0x10) === 0x10 && strcmp(defel.defname, $("copy_data")) === 0) {
      if ((opts.specified_opts & 0x10) === 0x10) {
        errorConflictingDefElem(defel, pstate);
      }
      opts.specified_opts = (opts.specified_opts | SUBOPT_COPY_DATA) >>> 0;
      opts.copy_data = defGetBoolean(defel);
    } else if ((supported_opts & 0x20) === 0x20 && strcmp(defel.defname, $("synchronous_commit")) === 0) {
      if ((opts.specified_opts & 0x20) === 0x20) {
        errorConflictingDefElem(defel, pstate);
      }
      opts.specified_opts = (opts.specified_opts | SUBOPT_SYNCHRONOUS_COMMIT) >>> 0;
      opts.synchronous_commit = defGetString(defel);
      // Test if the given value is valid for synchronous_commit GUC.
      set_config_option($("synchronous_commit"), opts.synchronous_commit, PGC_BACKEND, PGC_S_TEST, GUC_ACTION_SET, false, 0, false);
    } else if ((supported_opts & 0x40) === 0x40 && strcmp(defel.defname, $("refresh")) === 0) {
      if ((opts.specified_opts & 0x40) === 0x40) {
        errorConflictingDefElem(defel, pstate);
      }
      opts.specified_opts = (opts.specified_opts | SUBOPT_REFRESH) >>> 0;
      opts.refresh = defGetBoolean(defel);
    } else if ((supported_opts & 0x80) === 0x80 && strcmp(defel.defname, $("binary")) === 0) {
      if ((opts.specified_opts & 0x80) === 0x80) {
        errorConflictingDefElem(defel, pstate);
      }
      opts.specified_opts = (opts.specified_opts | SUBOPT_BINARY) >>> 0;
      opts.binary = defGetBoolean(defel);
    } else if ((supported_opts & 0x100) === 0x100 && strcmp(defel.defname, $("streaming")) === 0) {
      if ((opts.specified_opts & 0x100) === 0x100) {
        errorConflictingDefElem(defel, pstate);
      }
      opts.specified_opts = (opts.specified_opts | SUBOPT_STREAMING) >>> 0;
      opts.streaming = defGetStreamingMode(defel);
    } else if ((supported_opts & 0x200) === 0x200 && strcmp(defel.defname, $("two_phase")) === 0) {
      if ((opts.specified_opts & 0x200) === 0x200) {
        errorConflictingDefElem(defel, pstate);
      }
      opts.specified_opts = (opts.specified_opts | SUBOPT_TWOPHASE_COMMIT) >>> 0;
      opts.twophase = defGetBoolean(defel);
    } else if ((supported_opts & 0x400) === 0x400 && strcmp(defel.defname, $("disable_on_error")) === 0) {
      if ((opts.specified_opts & 0x400) === 0x400) {
        errorConflictingDefElem(defel, pstate);
      }
      opts.specified_opts = (opts.specified_opts | SUBOPT_DISABLE_ON_ERR) >>> 0;
      opts.disableonerr = defGetBoolean(defel);
    } else if ((supported_opts & 0x800) === 0x800 && strcmp(defel.defname, $("password_required")) === 0) {
      if ((opts.specified_opts & 0x800) === 0x800) {
        errorConflictingDefElem(defel, pstate);
      }
      opts.specified_opts = (opts.specified_opts | SUBOPT_PASSWORD_REQUIRED) >>> 0;
      opts.passwordrequired = defGetBoolean(defel);
    } else if ((supported_opts & 0x1000) === 0x1000 && strcmp(defel.defname, $("run_as_owner")) === 0) {
      if ((opts.specified_opts & 0x1000) === 0x1000) {
        errorConflictingDefElem(defel, pstate);
      }
      opts.specified_opts = (opts.specified_opts | SUBOPT_RUN_AS_OWNER) >>> 0;
      opts.runasowner = defGetBoolean(defel);
    } else if ((supported_opts & 0x2000) === 0x2000 && strcmp(defel.defname, $("failover")) === 0) {
      if ((opts.specified_opts & 0x2000) === 0x2000) {
        errorConflictingDefElem(defel, pstate);
      }
      opts.specified_opts = (opts.specified_opts | SUBOPT_FAILOVER) >>> 0;
      opts.failover = defGetBoolean(defel);
    } else if ((supported_opts & 0x4000) === 0x4000 && strcmp(defel.defname, $("retain_dead_tuples")) === 0) {
      if ((opts.specified_opts & 0x4000) === 0x4000) {
        errorConflictingDefElem(defel, pstate);
      }
      opts.specified_opts = (opts.specified_opts | SUBOPT_RETAIN_DEAD_TUPLES) >>> 0;
      opts.retaindeadtuples = defGetBoolean(defel);
    } else if ((supported_opts & 0x8000) === 0x8000 && strcmp(defel.defname, $("max_retention_duration")) === 0) {
      if ((opts.specified_opts & 0x8000) === 0x8000) {
        errorConflictingDefElem(defel, pstate);
      }
      opts.specified_opts = (opts.specified_opts | SUBOPT_MAX_RETENTION_DURATION) >>> 0;
      opts.maxretention = defGetInt32(defel);
      if (opts.maxretention < 0) {
        throw ereport(21, $c, 362, 'parse_subscription_options')(errcode(50856066), errmsg("option \"%s\" cannot be negative", "max_retention_duration"));
      }
    } else if ((supported_opts & 0x40000) === 0x40000 && strcmp(defel.defname, $("origin")) === 0) {
      if ((opts.specified_opts & 0x40000) === 0x40000) {
        errorConflictingDefElem(defel, pstate);
      }
      opts.specified_opts = (opts.specified_opts | SUBOPT_ORIGIN) >>> 0;
      pfree(opts.origin);
      // Even though the "origin" parameter allows only "none" and "any"
      // values, it is implemented as a string type so that the
      // parameter can be extended in future versions to support
      // filtering using origin names specified by the user.
      opts.origin = defGetString(defel);
      if (pg_strcasecmp(opts.origin, $("none")) !== 0 && pg_strcasecmp(opts.origin, $("any")) !== 0) {
        throw ereport(21, $c, 385, 'parse_subscription_options')(errcode(50856066), errmsg("unrecognized origin value: \"%s\"", opts.origin));
      }
    } else if ((supported_opts & 0x20000) === 0x20000 && strcmp(defel.defname, $("lsn")) === 0) {
      const lsn_str: Ptr = defGetString(defel);
      let lsn: XLogRecPtr = 0;
      if ((opts.specified_opts & 0x20000) === 0x20000) {
        errorConflictingDefElem(defel, pstate);
      }
      // Setting lsn = NONE is treated as resetting LSN
      if (strcmp(lsn_str, $("none")) === 0) {
        lsn = InvalidXLogRecPtr;
      } else {
        // Parse the argument as LSN
        lsn = DatumGetLSN(DirectFunctionCall1Coll(pg_lsn_in, 0, CStringGetDatum(lsn_str)));
        if (lsn === 0) {
          throw ereport(21, $c, 408, 'parse_subscription_options')(errcode(50856066), errmsg("invalid WAL location (LSN): %s", lsn_str));
        }
      }
      opts.specified_opts = (opts.specified_opts | SUBOPT_LSN) >>> 0;
      opts.lsn = lsn;
    } else if ((supported_opts & 0x10000) === 0x10000 && strcmp(defel.defname, $("wal_receiver_timeout")) === 0) {
      let parsed: boolean = false;
      const val = [0];
      if ((opts.specified_opts & 0x10000) === 0x10000) {
        errorConflictingDefElem(defel, pstate);
      }
      opts.specified_opts = (opts.specified_opts | SUBOPT_WAL_RECEIVER_TIMEOUT) >>> 0;
      opts.wal_receiver_timeout = defGetString(defel);
      // Test if the given value is valid for wal_receiver_timeout GUC.
      // Skip this test if the value is -1, since -1 is allowed for the
      // wal_receiver_timeout subscription option, but not for the GUC
      // itself.
      parsed = parse_int(opts.wal_receiver_timeout, val, 0, null);
      if (!parsed || val[0] !== -1) {
        set_config_option($("wal_receiver_timeout"), opts.wal_receiver_timeout, PGC_BACKEND, PGC_S_TEST, GUC_ACTION_SET, false, 0, false);
      }
    } else {
      throw ereport(21, $c, 441, 'parse_subscription_options')(errcode(16801924), errmsg("unrecognized subscription parameter: \"%s\"", defel.defname));
    }
  }
  // We've been explicitly asked to not connect, that requires some
  // additional processing.
  if (!opts.connect && (supported_opts & 0x1) === 0x1) {
    // Check for incompatible options from the user.
    if (opts.enabled && (opts.specified_opts & 0x2) === 0x2) {
      throw ereport(21, $c, 455, 'parse_subscription_options')(errcode(16801924), errmsg("%s and %s are mutually exclusive options", "connect = false", "enabled = true"));
    }
    // - translator: both %s are strings of the form "option = value"
    if (opts.create_slot && (opts.specified_opts & 0x4) === 0x4) {
      throw ereport(21, $c, 463, 'parse_subscription_options')(errcode(16801924), errmsg("%s and %s are mutually exclusive options", "connect = false", "create_slot = true"));
    }
    if (opts.copy_data && (opts.specified_opts & 0x10) === 0x10) {
      throw ereport(21, $c, 470, 'parse_subscription_options')(errcode(16801924), errmsg("%s and %s are mutually exclusive options", "connect = false", "copy_data = true"));
    }
    // Change the defaults of other options.
    opts.enabled = false;
    opts.create_slot = false;
    opts.copy_data = false;
  }
  // Do additional checking for disallowed combination when slot_name = NONE
  // was used.
  if (opts.slot_name === null && (opts.specified_opts & 0x8) === 0x8) {
    if (opts.enabled) {
      if ((opts.specified_opts & 0x2) === 0x2) {
        throw ereport(21, $c, 491, 'parse_subscription_options')(errcode(16801924), errmsg("%s and %s are mutually exclusive options", "slot_name = NONE", "enabled = true"));
      } else {
        // - translator: both %s are strings of the form "option = value"
        throw ereport(21, $c, 497, 'parse_subscription_options')(errcode(16801924), errmsg("subscription with %s must also set %s", "slot_name = NONE", "enabled = false"));
      }
      // - translator: both %s are strings of the form "option = value"
    }
    if (opts.create_slot) {
      if ((opts.specified_opts & 0x4) === 0x4) {
        throw ereport(21, $c, 507, 'parse_subscription_options')(errcode(16801924), errmsg("%s and %s are mutually exclusive options", "slot_name = NONE", "create_slot = true"));
      } else {
        // - translator: both %s are strings of the form "option = value"
        throw ereport(21, $c, 513, 'parse_subscription_options')(errcode(16801924), errmsg("subscription with %s must also set %s", "slot_name = NONE", "create_slot = false"));
      }
      // - translator: both %s are strings of the form "option = value"
    }
  }
}

/**
 * Append a suitably-quoted identifier or string literal to buf.
 * "quote" should be either a double-quote or single-quote character.
 *
 * Caution: this quoting logic is sufficient for identifiers and literals
 * in the replication grammar, but not always in regular SQL.  Specifically,
 * it'd fail for a string literal if standard_conforming_strings is off.
 */
export function appendQuotedString(buf: StringInfoData, str_in: Ptr, quote: number): void {
  let str$ = memOf(str_in), str = offOf(str_in);
  appendStringInfoChar(buf, quote);
  while (str$.i8[str]) {
    const c: number = str$.i8[str++];
    if (c === quote) {
      appendStringInfoChar(buf, c);
    }
    appendStringInfoChar(buf, c);
  }
  appendStringInfoChar(buf, quote);
}

/** Check that the specified publications are present on the publisher. */
export function check_publications(wrconn: WalReceiverConn, publications: List): void {
  let res: WalRcvExecResult = null;
  let slot: TupleTableSlot = null;
  let publicationsCopy: List = null;
  const cmd = new StringInfoData();
  initStringInfo(cmd);
  appendStringInfoString(cmd, $("SELECT t.pubname FROM\n pg_catalog.pg_publication t WHERE\n t.pubname IN ("));
  GetPublicationsStr(publications, cmd, true);
  appendStringInfoChar(cmd, 41 /* ')' */);
  const tableRow = new Uint32Array([TEXTOID]);
  res = WalReceiverFunctions.walrcv_exec(wrconn, cmd.data, 1, tableRow);
  pfree(cmd.data);
  if (res.status !== WALRCV_OK_TUPLES) {
    throw ereport(21, $c, 571, 'check_publications')(errmsg("could not receive list of publications from the publisher: %s", res.err));
  }
  publicationsCopy = list_copy(publications);
  // Process publication(s).
  slot = MakeSingleTupleTableSlot(res.tupledesc, TTSOpsMinimalTuple);
  while (tuplestore_gettupleslot(res.tuplestore, true, false, slot)) {
    let pubname: Ptr = null;
    const isnull = [false];
    pubname = text_to_cstring(DatumGetPointer(slot_getattr(slot, 1, isnull)));
    // Delete the publication present in publisher from the list.
    publicationsCopy = list_delete(publicationsCopy, makeString(pubname));
    ExecClearTuple(slot);
  }
  ExecDropSingleTupleTableSlot(slot);
  walrcv_clear_result(res);
  if (list_length(publicationsCopy)) {
    // Prepare the list of non-existent publication(s) for error message.
    const pubnames = new StringInfoData();
    initStringInfo(pubnames);
    GetPublicationsStr(publicationsCopy, pubnames, false);
    ereport(19, $c, 604, 'check_publications')?.(errcode(67137668), errmsg_plural($("publication %s does not exist on the publisher"), $("publications %s do not exist on the publisher"), list_length(publicationsCopy), pubnames.data));
  }
}

/** Auxiliary function to build a text array out of a list of String nodes. */
export function publicationListToArray(publist: List): Datum {
  let arr: ArrayType = null;
  let datums: Arr<Datum> = null;
  let memcxt: MemoryContextData = null;
  let oldcxt: MemoryContextData = null;
  // Create memory context for temporary allocations.
  memcxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("publicationListToArray to array"), 0, 8192, 8388608);
  oldcxt = MemoryContextSwitchTo(memcxt);
  datums = newArray<Datum>(list_length(publist), 0);
  check_duplicates_in_publist(publist, datums);
  MemoryContextSwitchTo(oldcxt);
  arr = construct_array_builtin(datums, list_length(publist), TEXTOID);
  MemoryContextDelete(memcxt);
  return arr ?? 0;
}

/** Create new subscription. */
export function CreateSubscription(pstate: ParseState, stmt: CreateSubscriptionStmt, isTopLevel: boolean): ObjectAddress {
  let rel: RelationData = null;
  let subid: Oid = 0;
  const owner: Oid = GetUserId();
  let tup: HeapTupleData = null;
  let serverid: Oid = InvalidOid;
  let conninfo: Ptr = null;
  let publications: List = null;
  let supported_opts: number = 0;
  let aclresult: AclResult = 0;
  // Parse and check options.
  //
  // Connection and publication should not be specified here.
  supported_opts = SUBOPT_CONNECT | SUBOPT_ENABLED | SUBOPT_CREATE_SLOT | SUBOPT_SLOT_NAME | SUBOPT_COPY_DATA | SUBOPT_SYNCHRONOUS_COMMIT | SUBOPT_BINARY | SUBOPT_STREAMING | SUBOPT_TWOPHASE_COMMIT | SUBOPT_DISABLE_ON_ERR | SUBOPT_PASSWORD_REQUIRED | SUBOPT_RUN_AS_OWNER | SUBOPT_FAILOVER | SUBOPT_RETAIN_DEAD_TUPLES | SUBOPT_MAX_RETENTION_DURATION | SUBOPT_WAL_RECEIVER_TIMEOUT | SUBOPT_ORIGIN;
  const opts = new SubOpts();
  parse_subscription_options(pstate, stmt.options, supported_opts, opts);
  // Since creating a replication slot is not transactional, rolling back
  // the transaction leaves the created replication slot.  So we cannot run
  // CREATE SUBSCRIPTION inside a transaction block if creating a
  // replication slot.
  if (opts.create_slot) {
    PreventInTransactionBlock(isTopLevel, $("CREATE SUBSCRIPTION ... WITH (create_slot = true)"));
  }
  // We don't want to allow unprivileged users to be able to trigger
  // attempts to access arbitrary network destinations, so require the user
  // to have been specifically authorized to create subscriptions.
  if (!has_privs_of_role(owner, ROLE_PG_CREATE_SUBSCRIPTION)) {
    throw ereport(21, $c, 696, 'CreateSubscription')(errcode(16797828), errmsg("permission denied to create subscription"), errdetail("Only roles with privileges of the \"%s\" role may create subscriptions.", "pg_create_subscription"));
  }
  // Since a subscription is a database object, we also check for CREATE
  // permission on the database.
  aclresult = object_aclcheck(DatabaseRelationId, MyDatabaseId, owner, 512n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_DATABASE, get_database_name(MyDatabaseId));
  }
  // Non-superusers are required to set a password for authentication, and
  // that password must be used by the target server, but the superuser can
  // exempt a subscription from this requirement.
  if (!opts.passwordrequired && !superuser_arg(owner)) {
    throw ereport(21, $c, 718, 'CreateSubscription')(errcode(16797828), errmsg("password_required=false is superuser-only"), errhint("Subscriptions with the password_required option set to false may only be created or modified by the superuser."));
  }
  // If built with appropriate switch, whine when regression-testing
  // conventions for subscription names are violated.
  rel = table_open(SubscriptionRelationId, RowExclusiveLock);
  // Check if name is used
  subid = GetSysCacheOid(SUBSCRIPTIONNAME, 1, ObjectIdGetDatum(MyDatabaseId), CStringGetDatum(stmt.subname), 0, 0);
  if (subid !== 0) {
    throw ereport(21, $c, 739, 'CreateSubscription')(errcode(290948), errmsg("subscription \"%s\" already exists", stmt.subname));
  }
  // Ensure that system configuration parameters are set appropriately to
  // support retain_dead_tuples and max_retention_duration.
  CheckSubDeadTupleRetention(true, !opts.enabled, WARNING, opts.retaindeadtuples, opts.retaindeadtuples, opts.maxretention > 0);
  if (!((opts.specified_opts & 0x8) === 0x8) && opts.slot_name === null) {
    opts.slot_name = stmt.subname;
  }
  // The default for synchronous_commit of subscriptions is off.
  if (opts.synchronous_commit === null) {
    opts.synchronous_commit = $("off");
  }
  // The default for wal_receiver_timeout of subscriptions is -1, which
  // means the value is inherited from the server configuration, command
  // line, or role/database settings.
  if (opts.wal_receiver_timeout === null) {
    opts.wal_receiver_timeout = $("-1");
  }
  // Load the library providing us libpq calls.
  load_file($("libpqwalreceiver"), false);
  if (stmt.servername) {
    let server: ForeignServer = null;
    server = GetForeignServerByName(stmt.servername, false);
    serverid = server.serverid;
    // check USAGE privileges on server
    aclresult = object_aclcheck(ForeignServerRelationId, serverid, owner, 256n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_FOREIGN_SERVER, server.servername);
    }
    // check user mapping
    GetUserMappingExtended(owner, server.serverid, WARNING);
    // Check conninfo if connecting; otherwise only check that the
    // server's FDW supports connections.
    if (opts.connect) {
      conninfo = ForeignServerConnectionString(owner, server);
      WalReceiverFunctions.walrcv_check_conninfo(conninfo, opts.passwordrequired && !superuser());
    } else {
      const fdw: ForeignDataWrapper = GetForeignDataWrapper(server.fdwid);
      if (fdw.fdwconnection === 0) {
        throw ereport(21, $c, 803, 'CreateSubscription')(errcode(1088), errmsg("foreign-data wrapper \"%s\" does not support subscription connections", fdw.fdwname), errdetail("Foreign-data wrapper must be defined with CONNECTION specified."));
      }
    }
  } else {
    conninfo = stmt.conninfo;
    WalReceiverFunctions.walrcv_check_conninfo(conninfo, opts.passwordrequired && !superuser());
  }
  publications = stmt.publication;
  const values = newArray<Datum>(23, 0);
  // Everything ok, form a new tuple.
  fillAs(values, "datum", 0, 184);
  const nulls = newArray(23, false);
  fillAs(nulls, "bool", 0, 23);
  subid = GetNewOidWithIndex(rel, SubscriptionObjectIndexId, Anum_pg_subscription_oid);
  values[Anum_pg_subscription_oid - 1] = ObjectIdGetDatum(subid);
  values[Anum_pg_subscription_subdbid - 1] = ObjectIdGetDatum(MyDatabaseId);
  values[Anum_pg_subscription_subskiplsn - 1] = LSNGetDatum(InvalidXLogRecPtr);
  values[Anum_pg_subscription_subname - 1] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(stmt.subname));
  values[Anum_pg_subscription_subowner - 1] = ObjectIdGetDatum(owner);
  values[Anum_pg_subscription_subenabled - 1] = BoolGetDatum(opts.enabled);
  values[Anum_pg_subscription_subbinary - 1] = BoolGetDatum(opts.binary);
  values[Anum_pg_subscription_substream - 1] = CharGetDatum(opts.streaming);
  values[Anum_pg_subscription_subtwophasestate - 1] = CharGetDatum(toInt8(opts.twophase ? LOGICALREP_TWOPHASE_STATE_PENDING : LOGICALREP_TWOPHASE_STATE_DISABLED));
  values[Anum_pg_subscription_subdisableonerr - 1] = BoolGetDatum(opts.disableonerr);
  values[Anum_pg_subscription_subpasswordrequired - 1] = BoolGetDatum(opts.passwordrequired);
  values[Anum_pg_subscription_subrunasowner - 1] = BoolGetDatum(opts.runasowner);
  values[Anum_pg_subscription_subfailover - 1] = BoolGetDatum(opts.failover);
  values[Anum_pg_subscription_subretaindeadtuples - 1] = BoolGetDatum(opts.retaindeadtuples);
  values[Anum_pg_subscription_submaxretention - 1] = Int32GetDatum(opts.maxretention);
  values[Anum_pg_subscription_subretentionactive - 1] = BoolGetDatum(opts.retaindeadtuples);
  values[Anum_pg_subscription_subserver - 1] = ObjectIdGetDatum(serverid);
  if (stmt.conninfo) {
    values[Anum_pg_subscription_subconninfo - 1] = cstring_to_text(stmt.conninfo) ?? 0;
  } else {
    nulls[Anum_pg_subscription_subconninfo - 1] = true;
  }
  if (opts.slot_name) {
    values[Anum_pg_subscription_subslotname - 1] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(opts.slot_name));
  } else {
    nulls[Anum_pg_subscription_subslotname - 1] = true;
  }
  values[Anum_pg_subscription_subsynccommit - 1] = cstring_to_text(opts.synchronous_commit) ?? 0;
  values[Anum_pg_subscription_subwalrcvtimeout - 1] = cstring_to_text(opts.wal_receiver_timeout) ?? 0;
  values[Anum_pg_subscription_subpublications - 1] = publicationListToArray(publications);
  values[Anum_pg_subscription_suborigin - 1] = cstring_to_text(opts.origin) ?? 0;
  tup = heap_form_tuple(rel.rd_att, values, nulls);
  // Insert tuple into catalog.
  CatalogTupleInsert(rel, tup);
  heap_freetuple(tup);
  recordDependencyOnOwner(SubscriptionRelationId, subid, owner);
  const myself = new ObjectAddress();
  myself.classId = 6100;
  myself.objectId = subid;
  myself.objectSubId = 0;
  if (stmt.servername) {
    const referenced = new ObjectAddress();
    referenced.classId = 1417;
    referenced.objectId = serverid;
    referenced.objectSubId = 0;
    recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
  }
  const originname = newBytes(64);
  // A replication origin is currently created for all subscriptions,
  // including those that only contain sequences or are otherwise empty.
  //
  // XXX: While this is technically unnecessary, optimizing it would require
  // additional logic to skip origin creation during DDL operations and
  // apply workers initialization, and to handle origin creation dynamically
  // when tables are added to the subscription. It is not clear whether
  // preventing creation of origins is worth additional complexity.
  ReplicationOriginNameForLogicalRep(subid, InvalidOid, originname, 64);
  replorigin_create(originname);
  // Connect to remote side to execute requested commands and fetch table
  // and sequence info.
  if (opts.connect) {
    const err = [null] as Arr<Ptr>;
    let wrconn: WalReceiverConn = null;
    let must_use_password: boolean = false;
    // Try to connect to the publisher.
    must_use_password = !superuser_arg(owner) && opts.passwordrequired;
    wrconn = WalReceiverFunctions.walrcv_connect(conninfo, true, true, must_use_password, stmt.subname, err);
    if (wrconn === null) {
      throw ereport(21, $c, 923, 'CreateSubscription')(errcode(100663808), errmsg("subscription \"%s\" could not connect to the publisher: %s", stmt.subname, err[0]));
    }
    const $ctx1 = tryStart();
    try {
      {
        let has_tables: boolean = false;
        let pubrels: List = null;
        let relation_state: number = 0;
        check_publications(wrconn, publications);
        check_publications_origin_tables(wrconn, publications, opts.copy_data, opts.retaindeadtuples, opts.origin, null, 0, stmt.subname);
        check_publications_origin_sequences(wrconn, publications, opts.copy_data, opts.origin, null, 0, stmt.subname);
        if (opts.retaindeadtuples) {
          CheckPubDeadTupleRetention(wrconn);
        }
        // Set sync state based on if we were asked to do data copy or
        // not.
        relation_state = toInt8(opts.copy_data ? SUBREL_STATE_INIT : SUBREL_STATE_READY);
        // Build local relation status info. Relations are for both tables
        // and sequences from the publisher.
        pubrels = fetch_relation_list(wrconn, publications);
        {
          let pubrelinfo: PublicationRelKind = null;
          let pubrelinfo__outerloop: PublicationRelKind = intPtr(1);
          for (; pubrelinfo__outerloop; pubrelinfo__outerloop = null) {
            for (let pubrelinfo__state = { l: pubrels, i: 0 } as ForEachState; pubrelinfo__state.l !== null && pubrelinfo__state.i < pubrelinfo__state.l.length && (pubrelinfo = ListCell.at(pubrelinfo__state.l.elements, pubrelinfo__state.i).ptr_value, true); pubrelinfo__state.i++) {
              let relid: Oid = 0;
              let relkind: number = 0;
              const rv: RangeVar = pubrelinfo.rv;
              relid = RangeVarGetRelidExtended(rv, 1, 0, null, null);
              relkind = get_rel_relkind(relid);
              // Check that the relation can be replicated into.
              CheckSubscriptionTargetRel(relid, pubrelinfo.relkind, rv.schemaname, rv.relname);
              has_tables = (+has_tables | +(relkind !== RELKIND_SEQUENCE)) !== 0;
              AddSubscriptionRelState(subid, relid, relation_state, InvalidXLogRecPtr, true);
            }
          }
        }
        // If requested, create permanent slot for the subscription. We
        // won't use the initial snapshot for anything, so no need to
        // export it.
        //
        // XXX: Similar to origins, it is not clear whether preventing the
        // slot creation for empty and sequence-only subscriptions is
        // worth additional complexity.
        if (opts.create_slot) {
          let twophase_enabled: boolean = false;
          // Even if two_phase is set, don't create the slot with
          // two-phase enabled. Will enable it once all the tables are
          // synced and ready. This avoids race-conditions like prepared
          // transactions being skipped due to changes not being applied
          // due to checks in should_apply_changes_for_rel() when
          // tablesync for the corresponding tables are in progress. See
          // comments atop worker.c.
          //
          // Note that if tables were specified but copy_data is false
          // then it is safe to enable two_phase up-front because those
          // tables are already initially in READY state. When the
          // subscription has no tables, we leave the twophase state as
          // PENDING, to allow ALTER SUBSCRIPTION ... REFRESH
          // PUBLICATION to work.
          if (opts.twophase && !opts.copy_data && has_tables) {
            twophase_enabled = true;
          }
          WalReceiverFunctions.walrcv_create_slot(wrconn, opts.slot_name, false, twophase_enabled, opts.failover, CRS_NOEXPORT_SNAPSHOT, null);
          if (twophase_enabled) {
            UpdateTwoPhaseState(subid, LOGICALREP_TWOPHASE_STATE_ENABLED);
          }
          ereport(18, $c, 1015, 'CreateSubscription')?.(errmsg("created replication slot \"%s\" on publisher", opts.slot_name));
        }
      }
    } finally {
      finallyError($ctx1);
      {
        WalReceiverFunctions.walrcv_disconnect(wrconn);
      }
    }
  } else {
    ereport(19, $c, 1027, 'CreateSubscription')?.(errmsg("subscription was created, but is not connected"), errhint("To initiate replication, you must manually create the replication slot, enable the subscription, and alter the subscription to refresh publications."));
  }
  table_close(rel, RowExclusiveLock);
  pgstat_create_subscription(subid);
  // Notify the launcher to start the apply worker if the subscription is
  // enabled, or to create the conflict detection slot if retain_dead_tuples
  // is enabled.
  //
  // Creating the conflict detection slot is essential even when the
  // subscription is not enabled. This ensures that dead tuples are
  // retained, which is necessary for accurately identifying the type of
  // conflict during replication.
  if (opts.enabled || opts.retaindeadtuples) {
    ApplyLauncherWakeupAtCommit();
  }
  if (object_access_hook) {
    RunObjectPostCreateHook(6100, subid, 0, false);
  }
  return myself;
}

export function AlterSubscription_refresh(sub: Subscription, copy_data: boolean, validate_publications: List, conninfo: Ptr): void {
  const err = [null] as Arr<Ptr>;
  let pubrels: List = null;
  let pubrel_local_oids: Arr<Oid> = null;
  let subrel_states: List = null;
  let sub_remove_rels: List = null;
  let subrel_local_oids: Arr<Oid> = null;
  let subseq_local_oids: Arr<Oid> = null;
  let subrel_count: number = 0;
  let lc: ListCell = null;
  let off: number = 0;
  let tbl_count: number = 0;
  let seq_count: number = 0;
  let rel: RelationData = null;
  let wrconn: WalReceiverConn = null;
  let must_use_password: boolean = false;
  // Should not happen: CREATE/ALTER/DROP SUBSCRIPTION did not call
  // SubscriptionConninfo() in a path where it's required.
  if (conninfo === null) {
    throw elog(21, $c, 1084, 'AlterSubscription_refresh')("no connection string provided for subscription");
  }
  // Load the library providing us libpq calls.
  load_file($("libpqwalreceiver"), false);
  // Try to connect to the publisher.
  must_use_password = sub.passwordrequired && !sub.ownersuperuser;
  wrconn = WalReceiverFunctions.walrcv_connect(conninfo, true, true, must_use_password, sub.name, err);
  if (wrconn === null) {
    throw ereport(21, $c, 1094, 'AlterSubscription_refresh')(errcode(100663808), errmsg("subscription \"%s\" could not connect to the publisher: %s", sub.name, err[0]));
  }
  const $ctx1 = tryStart();
  try {
    {
      if (validate_publications) {
        check_publications(wrconn, validate_publications);
      }
      // Get the relation list from publisher.
      pubrels = fetch_relation_list(wrconn, sub.publications);
      // Get local relation list.
      subrel_states = GetSubscriptionRelations(sub.oid, true, true, false);
      subrel_count = list_length(subrel_states);
      // Allow a test to drop a subscribed relation before the origin check.
      if (testing) {
        InjectionPointRun($("subscription-refresh-before-origin-check"), null);
      }
      // Build qsorted arrays of local table oids and sequence oids for
      // faster lookup. This can potentially contain all tables and
      // sequences in the database so speed of lookup is important.
      //
      // We do not yet know the exact count of tables and sequences, so we
      // allocate separate arrays for table OIDs and sequence OIDs based on
      // the total number of relations (subrel_count).
      subrel_local_oids = numbers(Uint32Array, subrel_count);
      subseq_local_oids = numbers(Uint32Array, subrel_count);
      for (let lc__state = { l: subrel_states, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const relstate: SubscriptionRelState = lc.ptr_value;
        if (get_rel_relkind(relstate.relid) === RELKIND_SEQUENCE) {
          subseq_local_oids[seq_count++] = relstate.relid;
        } else {
          subrel_local_oids[tbl_count++] = relstate.relid;
        }
      }
      pg_qsort(typed(subrel_local_oids, "u32"), tbl_count, 4, oid_cmp);
      check_publications_origin_tables(wrconn, sub.publications, copy_data, sub.retaindeadtuples, sub.origin, subrel_local_oids, tbl_count, sub.name);
      pg_qsort(typed(subseq_local_oids, "u32"), seq_count, 4, oid_cmp);
      check_publications_origin_sequences(wrconn, sub.publications, copy_data, sub.origin, subseq_local_oids, seq_count, sub.name);
      // Walk over the remote relations and try to match them to locally
      // known relations. If the relation is not known locally create a new
      // state for it.
      //
      // Also builds array of local oids of remote relations for the next
      // step.
      off = 0;
      pubrel_local_oids = numbers(Uint32Array, list_length(pubrels));
      {
        let pubrelinfo: PublicationRelKind = null;
        let pubrelinfo__outerloop: PublicationRelKind = intPtr(1);
        for (; pubrelinfo__outerloop; pubrelinfo__outerloop = null) {
          for (let pubrelinfo__state = { l: pubrels, i: 0 } as ForEachState; pubrelinfo__state.l !== null && pubrelinfo__state.i < pubrelinfo__state.l.length && (pubrelinfo = ListCell.at(pubrelinfo__state.l.elements, pubrelinfo__state.i).ptr_value, true); pubrelinfo__state.i++) {
            const rv: RangeVar = pubrelinfo.rv;
            const relid = scalarBox("u32", 0);
            let relkind: number = 0;
            relid[0] = RangeVarGetRelidExtended(rv, 1, 0, null, null);
            relkind = get_rel_relkind(relid[0]);
            // Check that the relation can be replicated into.
            CheckSubscriptionTargetRel(relid[0], pubrelinfo.relkind, rv.schemaname, rv.relname);
            pubrel_local_oids[off++] = relid[0];
            if (bsearch(typed(relid, "u32"), typed(subrel_local_oids, "u32"), tbl_count, 4, oid_cmp) === null && bsearch(typed(relid, "u32"), typed(subseq_local_oids, "u32"), seq_count, 4, oid_cmp) === null) {
              AddSubscriptionRelState(sub.oid, relid[0], toInt8(copy_data ? SUBREL_STATE_INIT : SUBREL_STATE_READY), InvalidXLogRecPtr, true);
              ereport(14, $c, 1181, 'AlterSubscription_refresh')?.(errmsg_internal("%s \"%s.%s\" added to subscription \"%s\"", relkind === 83 /* 'S' */ ? $("sequence") : $("table"), rv.schemaname, rv.relname, sub.name));
            }
          }
        }
      }
      // Next remove state for tables we should not care about anymore using
      // the data we collected above
      pg_qsort(typed(pubrel_local_oids, "u32"), list_length(pubrels), 4, oid_cmp);
      for (off = 0; off < tbl_count; off++) {
        const relid = scalarBox("u32", subrel_local_oids[off]);
        if (bsearch(typed(relid, "u32"), typed(pubrel_local_oids, "u32"), list_length(pubrels), 4, oid_cmp) === null) {
          let state_: number = 0;
          const statelsn = [0];
          const remove_rel: SubRemoveRels = new SubRemoveRels();
          // Lock pg_subscription_rel with AccessExclusiveLock to
          // prevent any race conditions with the apply worker
          // re-launching workers at the same time this code is trying
          // to remove those tables.
          //
          // Even if new worker for this particular rel is restarted it
          // won't be able to make any progress as we hold exclusive
          // lock on pg_subscription_rel till the transaction end. It
          // will simply exit as there is no corresponding rel entry.
          //
          // This locking also ensures that the state of rels won't
          // change till we are done with this refresh operation.
          if (rel === null) {
            rel = table_open(SubscriptionRelRelationId, AccessExclusiveLock);
          }
          // Last known rel state.
          state_ = GetSubscriptionRelState(sub.oid, relid[0], statelsn);
          RemoveSubscriptionRel(sub.oid, relid[0]);
          remove_rel.relid = relid[0];
          remove_rel.state = state_;
          sub_remove_rels = lappend(sub_remove_rels, remove_rel);
          logicalrep_worker_stop(WORKERTYPE_TABLESYNC, sub.oid, relid[0]);
          // For READY state, we would have already dropped the
          // tablesync origin.
          if (state_ !== SUBREL_STATE_READY) {
            const originname = newBytes(64);
            // Drop the tablesync's origin tracking if exists.
            //
            // It is possible that the origin is not yet created for
            // tablesync worker, this can happen for the states before
            // SUBREL_STATE_DATASYNC. The tablesync worker or apply
            // worker can also concurrently try to drop the origin and
            // by this time the origin might be already removed. For
            // these reasons, passing missing_ok = true.
            ReplicationOriginNameForLogicalRep(sub.oid, relid[0], originname, 64);
            replorigin_drop_by_name(originname, true, false);
          }
          ereport(14, $c, 1257, 'AlterSubscription_refresh')?.(errmsg_internal("table \"%s.%s\" removed from subscription \"%s\"", get_namespace_name(get_rel_namespace(relid[0])), get_rel_name(relid[0]), sub.name));
        }
      }
      // Next remove state for sequences we should not care about anymore
      // using the data we collected above
      for (off = 0; off < seq_count; off++) {
        const relid = scalarBox("u32", subseq_local_oids[off]);
        if (bsearch(typed(relid, "u32"), typed(pubrel_local_oids, "u32"), list_length(pubrels), 4, oid_cmp) === null) {
          // This locking ensures that the state of rels won't change
          // till we are done with this refresh operation.
          if (rel === null) {
            rel = table_open(SubscriptionRelRelationId, AccessExclusiveLock);
          }
          RemoveSubscriptionRel(sub.oid, relid[0]);
          // A sequence sync worker may already be running with this
          // sequence in its to-do list. It does not have to be stopped.
          // It notices that the sequence is no longer part of the
          // subscription and skips it, see copy_sequence().
          ereport(14, $c, 1291, 'AlterSubscription_refresh')?.(errmsg_internal("sequence \"%s.%s\" removed from subscription \"%s\"", get_namespace_name(get_rel_namespace(relid[0])), get_rel_name(relid[0]), sub.name));
        }
      }
      // Drop the tablesync slots associated with removed tables. This has
      // to be at the end because otherwise if there is an error while doing
      // the database operations we won't be able to rollback dropped slots.
      {
        let sub_remove_rel: SubRemoveRels = null;
        let sub_remove_rel__outerloop: SubRemoveRels = intPtr(1);
        for (; sub_remove_rel__outerloop; sub_remove_rel__outerloop = null) {
          for (let sub_remove_rel__state = { l: sub_remove_rels, i: 0 } as ForEachState; sub_remove_rel__state.l !== null && sub_remove_rel__state.i < sub_remove_rel__state.l.length && (sub_remove_rel = ListCell.at(sub_remove_rel__state.l.elements, sub_remove_rel__state.i).ptr_value, true); sub_remove_rel__state.i++) {
            if (sub_remove_rel.state !== SUBREL_STATE_READY && sub_remove_rel.state !== SUBREL_STATE_SYNCDONE) {
              const syncslotname = byteArray([0], 64);
              // For READY/SYNCDONE states we know the tablesync slot has
              // already been dropped by the tablesync worker.
              //
              // For other states, there is no certainty, maybe the slot
              // does not exist yet. Also, if we fail after removing some of
              // the slots, next time, it will again try to drop already
              // dropped slots and fail. For these reasons, we allow
              // missing_ok = true for the drop.
              ReplicationSlotNameForTablesync(sub.oid, sub_remove_rel.relid, syncslotname, 64);
              ReplicationSlotDropAtPubNode(wrconn, syncslotname, true);
            }
          }
        }
      }
    }
  } finally {
    finallyError($ctx1);
    {
      WalReceiverFunctions.walrcv_disconnect(wrconn);
    }
  }
  if (rel) {
    table_close(rel, NoLock);
  }
}

/** Marks all sequences with INIT state. */
export function AlterSubscription_refresh_seq(sub: Subscription, conninfo: Ptr): void {
  const err = [null] as Arr<Ptr>;
  let wrconn: WalReceiverConn = null;
  let must_use_password: boolean = false;
  let subrel_states: List = null;
  // Should not happen: CREATE/ALTER/DROP SUBSCRIPTION did not call
  // SubscriptionConninfo() in a path where it's required.
  if (conninfo === null) {
    throw elog(21, $c, 1353, 'AlterSubscription_refresh_seq')("no connection string provided for subscription");
  }
  // Load the library providing us libpq calls.
  load_file($("libpqwalreceiver"), false);
  // Try to connect to the publisher.
  must_use_password = sub.passwordrequired && !sub.ownersuperuser;
  wrconn = WalReceiverFunctions.walrcv_connect(conninfo, true, true, must_use_password, sub.name, err);
  if (wrconn === null) {
    throw ereport(21, $c, 1363, 'AlterSubscription_refresh_seq')(errcode(100663808), errmsg("subscription \"%s\" could not connect to the publisher: %s", sub.name, err[0]));
  }
  // The publisher connection is only needed for the origin check.
  const $ctx1 = tryStart();
  try {
    {
      // Sequence synchronization depends on publisher-side functionality
      // introduced in PostgreSQL 19, so it cannot work against an older
      // publisher.
      if (WalReceiverFunctions.walrcv_server_version(wrconn) < 190000) {
        throw ereport(21, $c, 1377, 'AlterSubscription_refresh_seq')(errcode(325), errmsg("cannot synchronize sequences if the publisher is running a version earlier than PostgreSQL 19"));
      }
      check_publications_origin_sequences(wrconn, sub.publications, true, sub.origin, null, 0, sub.name);
    }
  } finally {
    finallyError($ctx1);
    {
      WalReceiverFunctions.walrcv_disconnect(wrconn);
    }
  }
  // Reset the sequences to INIT so they get re-synchronized with the latest
  // publisher values.
  //
  // A sequence sync worker may already be running. If it has fetched a
  // sequence's value from the publisher but not yet marked it READY, it
  // must not be allowed to complete that update, as it would overwrite the
  // reset below with a stale value and silently lose this refresh request.
  // So we stop any running sequence sync worker before resetting the
  // states.
  //
  // This is race-free because AlterSubscription() already holds
  // AccessExclusiveLock on the subscription object. That lock blocks a
  // running worker's update of sequence state to READY, see
  // UpdateSubscriptionRelState() which takes AccessShareLock on the object.
  // It also blocks any worker the apply worker re-launches, because a new
  // worker takes AccessShareLock on the object before it reads
  // pg_subscription_rel, see InitializeLogRepWorker(). Such a worker cannot
  // act on the states until we commit, by which time they are reset to INIT
  // and it will sync the latest values.
  logicalrep_worker_stop(WORKERTYPE_SEQUENCESYNC, sub.oid, InvalidOid);
  // Reset every local sequence of this subscription to INIT.
  subrel_states = GetSubscriptionRelations(sub.oid, false, true, false);
  {
    let subrel: SubscriptionRelState = null;
    let subrel__outerloop: SubscriptionRelState = intPtr(1);
    for (; subrel__outerloop; subrel__outerloop = null) {
      for (let subrel__state = { l: subrel_states, i: 0 } as ForEachState; subrel__state.l !== null && subrel__state.i < subrel__state.l.length && (subrel = ListCell.at(subrel__state.l.elements, subrel__state.i).ptr_value, true); subrel__state.i++) {
        const relid: Oid = subrel.relid;
        UpdateSubscriptionRelState(sub.oid, relid, SUBREL_STATE_INIT, InvalidXLogRecPtr, false);
        ereport(14, $c, 1430, 'AlterSubscription_refresh_seq')?.(errmsg_internal("sequence \"%s.%s\" of subscription \"%s\" set to INIT state", get_namespace_name(get_rel_namespace(relid)), get_rel_name(relid), sub.name));
      }
    }
  }
}

/**
 * Common checks for altering failover, two_phase, and retain_dead_tuples
 * options.
 */
export function CheckAlterSubOption(sub: Subscription, option: Ptr, slot_needs_update: boolean, isTopLevel: boolean): void {
  // Altering the retain_dead_tuples option does not update the slot on the
  // publisher.
  // Do not allow changing the option if the subscription is enabled. This
  // is because both failover and two_phase options of the slot on the
  // publisher cannot be modified if the slot is currently acquired by the
  // existing walsender.
  //
  // Note that two_phase is enabled (aka changed from 'false' to 'true') on
  // the publisher by the existing walsender, so we could have allowed that
  // even when the subscription is enabled. But we kept this restriction for
  // the sake of consistency and simplicity.
  //
  // Additionally, do not allow changing the retain_dead_tuples option when
  // the subscription is enabled to prevent race conditions arising from the
  // new option value being acknowledged asynchronously by the launcher and
  // apply workers.
  //
  // Without the restriction, a race condition may arise when a user
  // disables and immediately re-enables the retain_dead_tuples option. In
  // this case, the launcher might drop the slot upon noticing the disabled
  // action, while the apply worker may keep maintaining
  // oldest_nonremovable_xid without noticing the option change. During this
  // period, a transaction ID wraparound could falsely make this ID appear
  // as if it originates from the future w.r.t the transaction ID stored in
  // the slot maintained by launcher.
  //
  // Similarly, if the user enables retain_dead_tuples concurrently with the
  // launcher starting the worker, the apply worker may start calculating
  // oldest_nonremovable_xid before the launcher notices the enable action.
  // Consequently, the launcher may update slot.xmin to a newer value than
  // that maintained by the worker. In subsequent cycles, upon integrating
  // the worker's oldest_nonremovable_xid, the launcher might detect a
  // retreat in the calculated xmin, necessitating additional handling.
  //
  // XXX To address the above race conditions, we can define
  // oldest_nonremovable_xid as FullTransactionId and adds the check to
  // disallow retreating the conflict slot's xmin. For now, we kept the
  // implementation simple by disallowing change to the retain_dead_tuples,
  // but in the future we can change this after some more analysis.
  //
  // Note that we could restrict only the enabling of retain_dead_tuples to
  // avoid the race conditions described above, but we maintain the
  // restriction for both enable and disable operations for the sake of
  // consistency.
  if (sub.enabled) {
    throw ereport(21, $c, 1501, 'CheckAlterSubOption')(errcode(325), errmsg("cannot set option \"%s\" for enabled subscription", option));
  }
  if (slot_needs_update) {
    // A valid slot must be associated with the subscription for us to
    // modify any of the slot's properties.
    if (sub.slotname === null) {
      throw ereport(21, $c, 1515, 'CheckAlterSubOption')(errcode(325), errmsg("cannot set option \"%s\" for a subscription that does not have a slot name", option));
    }
    const cmd = new StringInfoData();
    // The changed option of the slot can't be rolled back.
    initStringInfo(cmd);
    appendStringInfo(cmd, "ALTER SUBSCRIPTION ... SET (%s)", option);
    PreventInTransactionBlock(isTopLevel, cmd.data);
    pfree(cmd.data);
  }
}

/** Alter the existing subscription. */
export function AlterSubscription(pstate: ParseState, stmt: AlterSubscriptionStmt, isTopLevel: boolean): ObjectAddress {
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  let subid: Oid = 0;
  let orig_conninfo_needed: boolean = false;
  let update_tuple: boolean = false;
  let update_failover: boolean = false;
  let update_two_phase: boolean = false;
  let check_pub_rdt: boolean = false;
  let retain_dead_tuples: boolean = false;
  let max_retention: number = 0;
  let retention_active: boolean = false;
  let new_conninfo: Ptr = null;
  let orig_conninfo: Ptr = null;
  let origin: Ptr = null;
  let sub: Subscription = null;
  let form: FormData_pg_subscription = null;
  let supported_opts: number = 0;
  rel = table_open(SubscriptionRelationId, RowExclusiveLock);
  // Fetch the existing tuple.
  tup = SearchSysCacheCopy(SUBSCRIPTIONNAME, ObjectIdGetDatum(MyDatabaseId), CStringGetDatum(stmt.subname), 0, 0);
  if (tup === null) {
    throw ereport(21, $c, 1566, 'AlterSubscription')(errcode(67137668), errmsg("subscription \"%s\" does not exist", stmt.subname));
  }
  form = FormData_pg_subscription.of(GETSTRUCT(tup));
  subid = form.oid;
  // must be owner
  if (!object_ownercheck(SubscriptionRelationId, subid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_SUBSCRIPTION, stmt.subname);
  }
  // parse and check options
  switch (stmt.kind) {
    case ALTER_SUBSCRIPTION_OPTIONS:
      supported_opts = SUBOPT_SLOT_NAME | SUBOPT_SYNCHRONOUS_COMMIT | SUBOPT_BINARY | SUBOPT_STREAMING | SUBOPT_TWOPHASE_COMMIT | SUBOPT_DISABLE_ON_ERR | SUBOPT_PASSWORD_REQUIRED | SUBOPT_RUN_AS_OWNER | SUBOPT_FAILOVER | SUBOPT_RETAIN_DEAD_TUPLES | SUBOPT_MAX_RETENTION_DURATION | SUBOPT_WAL_RECEIVER_TIMEOUT | SUBOPT_ORIGIN;
      break;
    case ALTER_SUBSCRIPTION_ENABLED:
      supported_opts = SUBOPT_ENABLED;
      break;
    case ALTER_SUBSCRIPTION_SET_PUBLICATION:
      supported_opts = SUBOPT_COPY_DATA | SUBOPT_REFRESH;
      break;
    case ALTER_SUBSCRIPTION_ADD_PUBLICATION:
    case ALTER_SUBSCRIPTION_DROP_PUBLICATION:
      supported_opts = SUBOPT_REFRESH | SUBOPT_COPY_DATA;
      break;
    case ALTER_SUBSCRIPTION_REFRESH_PUBLICATION:
      supported_opts = SUBOPT_COPY_DATA;
      break;
    case ALTER_SUBSCRIPTION_SKIP:
      supported_opts = SUBOPT_LSN;
      break;
    default:
      supported_opts = 0;
      break;
  }
  const opts = new SubOpts();
  if (supported_opts > 0) {
    parse_subscription_options(pstate, stmt.options, supported_opts, opts);
  }
  sub = GetSubscription(subid, false);
  // Determine in advance whether we need the original conninfo or not, so
  // that errors are generated consistently in cases where we do need it;
  // and not generated at all if we don't.
  // conninfo needed when refreshing
  switch (stmt.kind) {
    case ALTER_SUBSCRIPTION_REFRESH_PUBLICATION:
    case ALTER_SUBSCRIPTION_REFRESH_SEQUENCES:
      orig_conninfo_needed = true;
      break;
    case ALTER_SUBSCRIPTION_SET_PUBLICATION:
    case ALTER_SUBSCRIPTION_ADD_PUBLICATION:
    case ALTER_SUBSCRIPTION_DROP_PUBLICATION:
      // opts.refresh defaults to true when the option is supported
      orig_conninfo_needed = opts.refresh;
      break;
    case ALTER_SUBSCRIPTION_OPTIONS:
      {
        if (sub.slotname) {
          if ((opts.specified_opts & 0x2000) === 0x2000) {
            orig_conninfo_needed = true;
          }
          if ((opts.specified_opts & 0x200) === 0x200 && !opts.twophase) {
            orig_conninfo_needed = true;
          }
        }
        if ((opts.specified_opts & 0x4000) === 0x4000 && opts.retaindeadtuples) {
          orig_conninfo_needed = true;
        }
        if ((opts.specified_opts & 0x40000) === 0x40000) {
          let rdt: boolean = false;
          rdt = (opts.specified_opts & 0x4000) === 0x4000 ? opts.retaindeadtuples : sub.retaindeadtuples;
          if (rdt && pg_strcasecmp(opts.origin, $("any")) === 0) {
            orig_conninfo_needed = true;
          }
        }
      }
      break;
    default:
      break;
  }
  if (orig_conninfo_needed) {
    orig_conninfo = SubscriptionConninfo(sub);
  }
  retain_dead_tuples = sub.retaindeadtuples;
  origin = sub.origin;
  max_retention = sub.maxretention;
  retention_active = sub.retentionactive;
  // Don't allow non-superuser modification of a subscription with
  // password_required=false.
  if (!sub.passwordrequired && !superuser()) {
    throw ereport(21, $c, 1692, 'AlterSubscription')(errcode(16797828), errmsg("password_required=false is superuser-only"), errhint("Subscriptions with the password_required option set to false may only be created or modified by the superuser."));
  }
  // Lock the subscription so nobody else can do anything with it.
  LockSharedObject(SubscriptionRelationId, subid, 0, AccessExclusiveLock);
  const values = newArray<Datum>(23, 0);
  // Form a new tuple.
  fillAs(values, "datum", 0, 184);
  const nulls = newArray(23, false);
  fillAs(nulls, "bool", 0, 23);
  const replaces = newArray(23, false);
  fillAs(replaces, "bool", 0, 23);
  const myself = new ObjectAddress();
  myself.classId = 6100;
  myself.objectId = subid;
  myself.objectSubId = 0;
  switch (stmt.kind) {
    case ALTER_SUBSCRIPTION_OPTIONS:
      {
        if ((opts.specified_opts & 0x8) === 0x8) {
          // The subscription must be disabled to allow slot_name as
          // 'none', otherwise, the apply worker will repeatedly try
          // to stream the data using that slot_name which neither
          // exists on the publisher nor the user will be allowed to
          // create it.
          if (sub.enabled && opts.slot_name === null) {
            throw ereport(21, $c, 1721, 'AlterSubscription')(errcode(325), errmsg("cannot set %s for enabled subscription", "slot_name = NONE"));
          }
          if (opts.slot_name) {
            values[Anum_pg_subscription_subslotname - 1] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(opts.slot_name));
          } else {
            nulls[Anum_pg_subscription_subslotname - 1] = true;
          }
          replaces[Anum_pg_subscription_subslotname - 1] = true;
        }
        if (opts.synchronous_commit) {
          values[Anum_pg_subscription_subsynccommit - 1] = cstring_to_text(opts.synchronous_commit) ?? 0;
          replaces[Anum_pg_subscription_subsynccommit - 1] = true;
        }
        if ((opts.specified_opts & 0x80) === 0x80) {
          values[Anum_pg_subscription_subbinary - 1] = BoolGetDatum(opts.binary);
          replaces[Anum_pg_subscription_subbinary - 1] = true;
        }
        if ((opts.specified_opts & 0x100) === 0x100) {
          values[Anum_pg_subscription_substream - 1] = CharGetDatum(opts.streaming);
          replaces[Anum_pg_subscription_substream - 1] = true;
        }
        if ((opts.specified_opts & 0x400) === 0x400) {
          values[Anum_pg_subscription_subdisableonerr - 1] = BoolGetDatum(opts.disableonerr);
          replaces[Anum_pg_subscription_subdisableonerr - 1] = true;
        }
        if ((opts.specified_opts & 0x800) === 0x800) {
          // Non-superuser may not disable password_required.
          if (!opts.passwordrequired && !superuser()) {
            throw ereport(21, $c, 1767, 'AlterSubscription')(errcode(16797828), errmsg("password_required=false is superuser-only"), errhint("Subscriptions with the password_required option set to false may only be created or modified by the superuser."));
          }
          values[Anum_pg_subscription_subpasswordrequired - 1] = BoolGetDatum(opts.passwordrequired);
          replaces[Anum_pg_subscription_subpasswordrequired - 1] = true;
        }
        if ((opts.specified_opts & 0x1000) === 0x1000) {
          values[Anum_pg_subscription_subrunasowner - 1] = BoolGetDatum(opts.runasowner);
          replaces[Anum_pg_subscription_subrunasowner - 1] = true;
        }
        if ((opts.specified_opts & 0x200) === 0x200) {
          // We need to update both the slot and the subscription
          // for the two_phase option. We can enable the two_phase
          // option for a slot only once the initial data
          // synchronization is done. This is to avoid missing some
          // data as explained in comments atop worker.c.
          update_two_phase = !opts.twophase;
          CheckAlterSubOption(sub, $("two_phase"), update_two_phase, isTopLevel);
          // Modifying the two_phase slot option requires a slot
          // lookup by slot name, so changing the slot name at the
          // same time is not allowed.
          if (update_two_phase && (opts.specified_opts & 0x8) === 0x8) {
            throw ereport(21, $c, 1806, 'AlterSubscription')(errcode(16801924), errmsg("\"slot_name\" and \"two_phase\" cannot be altered at the same time"));
          }
          // Note that workers may still survive even if the
          // subscription has been disabled.
          //
          // Ensure workers have already been exited to avoid
          // getting prepared transactions while we are disabling
          // the two_phase option. Otherwise, the changes of an
          // already prepared transaction can be replicated again
          // along with its corresponding commit, leading to
          // duplicate data or errors.
          if (logicalrep_workers_find(subid, true, true)) {
            throw ereport(21, $c, 1822, 'AlterSubscription')(errcode(325), errmsg("cannot alter \"two_phase\" when logical replication worker is still running"), errhint("Try again after some time."));
          }
          // two_phase cannot be disabled if there are any
          // uncommitted prepared transactions present otherwise it
          // can lead to duplicate data or errors as explained in
          // the comment above.
          if (update_two_phase && sub.twophasestate === LOGICALREP_TWOPHASE_STATE_ENABLED && LookupGXactBySubid(subid)) {
            throw ereport(21, $c, 1836, 'AlterSubscription')(errcode(325), errmsg("cannot disable \"two_phase\" when prepared transactions exist"), errhint("Resolve these transactions and try again."));
          }
          // Change system catalog accordingly, but do not reset the
          // state to PENDING if two_phase is already enabled.
          if (!(opts.twophase && sub.twophasestate === LOGICALREP_TWOPHASE_STATE_ENABLED)) {
            values[Anum_pg_subscription_subtwophasestate - 1] = CharGetDatum(toInt8(opts.twophase ? LOGICALREP_TWOPHASE_STATE_PENDING : LOGICALREP_TWOPHASE_STATE_DISABLED));
            replaces[Anum_pg_subscription_subtwophasestate - 1] = true;
          }
        }
        if ((opts.specified_opts & 0x2000) === 0x2000) {
          // Similar to the two_phase case above, we need to update
          // the failover option for both the slot and the
          // subscription.
          update_failover = true;
          CheckAlterSubOption(sub, $("failover"), update_failover, isTopLevel);
          values[Anum_pg_subscription_subfailover - 1] = BoolGetDatum(opts.failover);
          replaces[Anum_pg_subscription_subfailover - 1] = true;
        }
        if ((opts.specified_opts & 0x4000) === 0x4000) {
          values[Anum_pg_subscription_subretaindeadtuples - 1] = BoolGetDatum(opts.retaindeadtuples);
          replaces[Anum_pg_subscription_subretaindeadtuples - 1] = true;
          // Update the retention status only if there's a change in
          // the retain_dead_tuples option value.
          //
          // Automatically marking retention as active when
          // retain_dead_tuples is enabled may not always be ideal,
          // especially if retention was previously stopped and the
          // user toggles retain_dead_tuples without adjusting the
          // publisher workload. However, this behavior provides a
          // convenient way for users to manually refresh the
          // retention status. Since retention will be stopped again
          // unless the publisher workload is reduced, this approach
          // is acceptable for now.
          if (opts.retaindeadtuples !== sub.retaindeadtuples) {
            values[Anum_pg_subscription_subretentionactive - 1] = BoolGetDatum(opts.retaindeadtuples);
            replaces[Anum_pg_subscription_subretentionactive - 1] = true;
            retention_active = opts.retaindeadtuples;
          }
          CheckAlterSubOption(sub, $("retain_dead_tuples"), false, isTopLevel);
          // Workers may continue running even after the
          // subscription has been disabled.
          //
          // To prevent race conditions (as described in
          // CheckAlterSubOption()), ensure that all worker
          // processes have already exited before proceeding.
          if (logicalrep_workers_find(subid, true, true)) {
            throw ereport(21, $c, 1913, 'AlterSubscription')(errcode(325), errmsg("cannot alter option \"%s\" when logical replication worker is still running", "retain_dead_tuples"), errhint("Try again after some time."));
          }
          // Notify the launcher to manage the replication slot for
          // conflict detection. This ensures that replication slot
          // is efficiently handled (created, updated, or dropped)
          // in response to any configuration changes.
          ApplyLauncherWakeupAtCommit();
          check_pub_rdt = opts.retaindeadtuples;
          retain_dead_tuples = opts.retaindeadtuples;
        }
        if ((opts.specified_opts & 0x8000) === 0x8000) {
          values[Anum_pg_subscription_submaxretention - 1] = Int32GetDatum(opts.maxretention);
          replaces[Anum_pg_subscription_submaxretention - 1] = true;
          max_retention = opts.maxretention;
        }
        // Ensure that system configuration parameters are set
        // appropriately to support retain_dead_tuples and
        // max_retention_duration.
        if ((opts.specified_opts & 0x4000) === 0x4000 || (opts.specified_opts & 0x8000) === 0x8000) {
          CheckSubDeadTupleRetention(true, !sub.enabled, NOTICE, retain_dead_tuples, retention_active, max_retention > 0);
        }
        if ((opts.specified_opts & 0x40000) === 0x40000) {
          values[Anum_pg_subscription_suborigin - 1] = cstring_to_text(opts.origin) ?? 0;
          replaces[Anum_pg_subscription_suborigin - 1] = true;
          // Check if changes from different origins may be received
          // from the publisher when the origin is changed to ANY
          // and retain_dead_tuples is enabled. Use |= so that we
          // don't clear the flag already set when
          // retain_dead_tuples was changed in the same command.
          check_pub_rdt = (+check_pub_rdt | +(retain_dead_tuples && pg_strcasecmp(opts.origin, $("any")) === 0)) !== 0;
          origin = opts.origin;
        }
        if ((opts.specified_opts & 0x10000) === 0x10000) {
          values[Anum_pg_subscription_subwalrcvtimeout - 1] = cstring_to_text(opts.wal_receiver_timeout) ?? 0;
          replaces[Anum_pg_subscription_subwalrcvtimeout - 1] = true;
        }
        update_tuple = true;
        break;
      }
    case ALTER_SUBSCRIPTION_ENABLED:
      {
        if (sub.slotname === null && opts.enabled) {
          throw ereport(21, $c, 1987, 'AlterSubscription')(errcode(325), errmsg("cannot enable subscription that does not have a slot name"));
        }
        // Check track_commit_timestamp only when enabling the
        // subscription in case it was disabled after creation. See
        // comments atop CheckSubDeadTupleRetention() for details.
        CheckSubDeadTupleRetention(opts.enabled, !opts.enabled, WARNING, sub.retaindeadtuples, sub.retentionactive, false);
        values[Anum_pg_subscription_subenabled - 1] = BoolGetDatum(opts.enabled);
        replaces[Anum_pg_subscription_subenabled - 1] = true;
        if (opts.enabled) {
          ApplyLauncherWakeupAtCommit();
        }
        update_tuple = true;
        break;
      }
    case ALTER_SUBSCRIPTION_SERVER:
      {
        let new_server: ForeignServer = null;
        let aclresult: AclResult = 0;
        // Remove what was there before, either another foreign server
        // or a connection string.
        if (form.subserver) {
          deleteDependencyRecordsForSpecific(SubscriptionRelationId, form.oid, DEPENDENCY_NORMAL, ForeignServerRelationId, form.subserver);
        } else {
          nulls[Anum_pg_subscription_subconninfo - 1] = true;
          replaces[Anum_pg_subscription_subconninfo - 1] = true;
        }
        // Check that the subscription owner has USAGE privileges on
        // the server.
        new_server = GetForeignServerByName(stmt.servername, false);
        aclresult = object_aclcheck(ForeignServerRelationId, new_server.serverid, form.subowner, 256n);
        if (aclresult !== ACLCHECK_OK) {
          throw ereport(21, $c, 2042, 'AlterSubscription')(errcode(16797828), errmsg("subscription owner \"%s\" does not have permission on foreign server \"%s\"", GetUserNameFromId(form.subowner, false), new_server.servername));
        }
        // check user mapping
        GetUserMappingExtended(form.subowner, new_server.serverid, WARNING);
        new_conninfo = ForeignServerConnectionString(form.subowner, new_server);
        // Load the library providing us libpq calls.
        load_file($("libpqwalreceiver"), false);
        // Check the connection info string.
        WalReceiverFunctions.walrcv_check_conninfo(new_conninfo, sub.passwordrequired && !sub.ownersuperuser);
        values[Anum_pg_subscription_subserver - 1] = ObjectIdGetDatum(new_server.serverid);
        replaces[Anum_pg_subscription_subserver - 1] = true;
        const referenced = new ObjectAddress();
        referenced.classId = 1417;
        referenced.objectId = new_server.serverid;
        referenced.objectSubId = 0;
        recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
        update_tuple = true;
      }
      // Since the remote server configuration might have changed,
      // perform a check to ensure it permits enabling
      // retain_dead_tuples.
      check_pub_rdt = sub.retaindeadtuples;
      break;
    case ALTER_SUBSCRIPTION_CONNECTION:
      // remove reference to foreign server and dependencies, if present
      if (form.subserver) {
        deleteDependencyRecordsForSpecific(SubscriptionRelationId, form.oid, DEPENDENCY_NORMAL, ForeignServerRelationId, form.subserver);
        values[Anum_pg_subscription_subserver - 1] = ObjectIdGetDatum(InvalidOid);
        replaces[Anum_pg_subscription_subserver - 1] = true;
      }
      new_conninfo = stmt.conninfo;
      // Load the library providing us libpq calls.
      load_file($("libpqwalreceiver"), false);
      // Check the connection info string.
      WalReceiverFunctions.walrcv_check_conninfo(new_conninfo, sub.passwordrequired && !sub.ownersuperuser);
      values[Anum_pg_subscription_subconninfo - 1] = cstring_to_text(stmt.conninfo) ?? 0;
      replaces[Anum_pg_subscription_subconninfo - 1] = true;
      update_tuple = true;
      // Since the remote server configuration might have changed,
      // perform a check to ensure it permits enabling
      // retain_dead_tuples.
      check_pub_rdt = sub.retaindeadtuples;
      break;
    case ALTER_SUBSCRIPTION_SET_PUBLICATION:
      {
        values[Anum_pg_subscription_subpublications - 1] = publicationListToArray(stmt.publication);
        replaces[Anum_pg_subscription_subpublications - 1] = true;
        update_tuple = true;
        // Refresh if user asked us to.
        if (opts.refresh) {
          if (!sub.enabled) {
            throw ereport(21, $c, 2122, 'AlterSubscription')(errcode(325), errmsg("ALTER SUBSCRIPTION with refresh is not allowed for disabled subscriptions"), errhint("Use ALTER SUBSCRIPTION ... SET PUBLICATION ... WITH (refresh = false)."));
          }
          // See ALTER_SUBSCRIPTION_REFRESH_PUBLICATION for details
          // why this is not allowed.
          if (sub.twophasestate === LOGICALREP_TWOPHASE_STATE_ENABLED && opts.copy_data) {
            throw ereport(21, $c, 2132, 'AlterSubscription')(errcode(325), errmsg("ALTER SUBSCRIPTION with refresh and copy_data is not allowed when two_phase is enabled"), errhint("Use ALTER SUBSCRIPTION ... SET PUBLICATION with refresh = false, or with copy_data = false, or use DROP/CREATE SUBSCRIPTION."));
          }
          PreventInTransactionBlock(isTopLevel, $("ALTER SUBSCRIPTION with refresh"));
          // Make sure refresh sees the new list of publications.
          sub.publications = stmt.publication;
          AlterSubscription_refresh(sub, opts.copy_data, stmt.publication, orig_conninfo);
        }
        break;
      }
    case ALTER_SUBSCRIPTION_ADD_PUBLICATION:
    case ALTER_SUBSCRIPTION_DROP_PUBLICATION:
      {
        let publist: List = null;
        const isadd: boolean = stmt.kind === ALTER_SUBSCRIPTION_ADD_PUBLICATION;
        publist = merge_publications(sub.publications, stmt.publication, isadd, stmt.subname);
        values[Anum_pg_subscription_subpublications - 1] = publicationListToArray(publist);
        replaces[Anum_pg_subscription_subpublications - 1] = true;
        update_tuple = true;
        // Refresh if user asked us to.
        if (opts.refresh) {
          // We only need to validate user specified publications.
          const validate_publications: List = isadd ? stmt.publication : null;
          if (!sub.enabled) {
            throw ereport(21, $c, 2170, 'AlterSubscription')(errcode(325), errmsg("ALTER SUBSCRIPTION with refresh is not allowed for disabled subscriptions"), errhint("Use %s instead.", isadd ? $("ALTER SUBSCRIPTION ... ADD PUBLICATION ... WITH (refresh = false)") : $("ALTER SUBSCRIPTION ... DROP PUBLICATION ... WITH (refresh = false)")));
          }
          // translator: %s is an SQL ALTER command
          // See ALTER_SUBSCRIPTION_REFRESH_PUBLICATION for details
          // why this is not allowed.
          if (sub.twophasestate === LOGICALREP_TWOPHASE_STATE_ENABLED && opts.copy_data) {
            throw ereport(21, $c, 2184, 'AlterSubscription')(errcode(325), errmsg("ALTER SUBSCRIPTION with refresh and copy_data is not allowed when two_phase is enabled"), errhint("Use %s with refresh = false, or with copy_data = false, or use DROP/CREATE SUBSCRIPTION.", isadd ? $("ALTER SUBSCRIPTION ... ADD PUBLICATION") : $("ALTER SUBSCRIPTION ... DROP PUBLICATION")));
          }
          // translator: %s is an SQL ALTER command
          PreventInTransactionBlock(isTopLevel, $("ALTER SUBSCRIPTION with refresh"));
          // Refresh the new list of publications.
          sub.publications = publist;
          AlterSubscription_refresh(sub, opts.copy_data, validate_publications, orig_conninfo);
        }
        break;
      }
    case ALTER_SUBSCRIPTION_REFRESH_PUBLICATION:
      {
        if (!sub.enabled) {
          throw ereport(21, $c, 2209, 'AlterSubscription')(errcode(325), errmsg("%s is not allowed for disabled subscriptions", "ALTER SUBSCRIPTION ... REFRESH PUBLICATION"));
        }
        // The subscription option "two_phase" requires that
        // replication has passed the initial table synchronization
        // phase before the two_phase becomes properly enabled.
        //
        // But, having reached this two-phase commit "enabled" state
        // we must not allow any subsequent table initialization to
        // occur. So the ALTER SUBSCRIPTION ... REFRESH PUBLICATION is
        // disallowed when the user had requested two_phase = on mode.
        //
        // The exception to this restriction is when copy_data =
        // false, because when copy_data is false the tablesync will
        // start already in READY state and will exit directly without
        // doing anything.
        //
        // For more details see comments atop worker.c.
        if (sub.twophasestate === LOGICALREP_TWOPHASE_STATE_ENABLED && opts.copy_data) {
          throw ereport(21, $c, 2232, 'AlterSubscription')(errcode(16801924), errmsg("ALTER SUBSCRIPTION ... REFRESH PUBLICATION with copy_data is not allowed when two_phase is enabled"), errhint("Use ALTER SUBSCRIPTION ... REFRESH PUBLICATION with copy_data = false, or use DROP/CREATE SUBSCRIPTION."));
        }
        PreventInTransactionBlock(isTopLevel, $("ALTER SUBSCRIPTION ... REFRESH PUBLICATION"));
        AlterSubscription_refresh(sub, opts.copy_data, null, orig_conninfo);
        break;
      }
    case ALTER_SUBSCRIPTION_REFRESH_SEQUENCES:
      {
        if (!sub.enabled) {
          throw ereport(21, $c, 2248, 'AlterSubscription')(errcode(325), errmsg("%s is not allowed for disabled subscriptions", "ALTER SUBSCRIPTION ... REFRESH SEQUENCES"));
        }
        AlterSubscription_refresh_seq(sub, orig_conninfo);
        break;
      }
    case ALTER_SUBSCRIPTION_SKIP:
      {
        // ALTER SUBSCRIPTION ... SKIP supports only LSN option
        // If the user sets subskiplsn, we do a sanity check to make
        // sure that the specified LSN is a probable value.
        if (opts.lsn !== 0) {
          let originid: ReplOriginId = 0;
          let remote_lsn: XLogRecPtr = 0;
          const originname = newBytes(64);
          ReplicationOriginNameForLogicalRep(subid, InvalidOid, originname, 64);
          originid = replorigin_by_name(originname, false);
          remote_lsn = replorigin_get_progress(originid, false);
          // Check the given LSN is at least a future LSN
          if (remote_lsn !== 0 && opts.lsn < remote_lsn) {
            throw ereport(21, $c, 2280, 'AlterSubscription')(errcode(50856066), errmsg("skip WAL location (LSN %X/%08X) must be greater than origin LSN %X/%08X", shr64(opts.lsn, 32) >>> 0, opts.lsn >>> 0, shr64(remote_lsn, 32) >>> 0, remote_lsn >>> 0));
          }
        }
        values[Anum_pg_subscription_subskiplsn - 1] = LSNGetDatum(opts.lsn);
        replaces[Anum_pg_subscription_subskiplsn - 1] = true;
        update_tuple = true;
        break;
      }
    default:
      throw elog(21, $c, 2295, 'AlterSubscription')("unrecognized ALTER SUBSCRIPTION kind %d", stmt.kind);
  }
  // Update the catalog if needed.
  if (update_tuple) {
    tup = heap_modify_tuple(tup, rel.rd_att, values, nulls, replaces);
    CatalogTupleUpdate(rel, tup.t_self, tup);
    heap_freetuple(tup);
  }
  // Try to acquire the connection necessary either for modifying the slot
  // or for checking if the remote server permits enabling
  // retain_dead_tuples.
  //
  // This has to be at the end because otherwise if there is an error while
  // doing the database operations we won't be able to rollback altered
  // slot.
  if (update_failover || update_two_phase || check_pub_rdt) {
    let must_use_password: boolean = false;
    const err = [null] as Arr<Ptr>;
    let wrconn: WalReceiverConn = null;
    // Load the library providing us libpq calls.
    load_file($("libpqwalreceiver"), false);
    // Try to connect to the publisher, using the new connection string if
    // available.
    must_use_password = sub.passwordrequired && !sub.ownersuperuser;
    wrconn = WalReceiverFunctions.walrcv_connect(new_conninfo ? new_conninfo : orig_conninfo, true, true, must_use_password, sub.name, err);
    if (wrconn === null) {
      throw ereport(21, $c, 2339, 'AlterSubscription')(errcode(100663808), errmsg("subscription \"%s\" could not connect to the publisher: %s", sub.name, err[0]));
    }
    const $ctx1 = tryStart();
    try {
      {
        if (retain_dead_tuples) {
          CheckPubDeadTupleRetention(wrconn);
        }
        check_publications_origin_tables(wrconn, sub.publications, false, retain_dead_tuples, origin, null, 0, sub.name);
        if (update_failover || update_two_phase) {
          WalReceiverFunctions.walrcv_alter_slot(wrconn, sub.slotname, update_failover ? opts.failover$ : null, update_two_phase ? opts.twophase$ : null);
        }
      }
    } finally {
      finallyError($ctx1);
      {
        WalReceiverFunctions.walrcv_disconnect(wrconn);
      }
    }
  }
  table_close(rel, RowExclusiveLock);
  if (object_access_hook) {
    RunObjectPostAlterHook(6100, subid, 0, 0, false);
  }
  // Wake up related replication workers to handle this change quickly.
  LogicalRepWorkersWakeupAtCommit(subid);
  return myself;
}

/**
 * Construct conninfo from a subscription's server. Like libpqrcv_connect(),
 * if an error occurs, set *err to the error message and return NULL.
 *
 * However, failures in ForeignServerConnectionString() may ereport(ERROR),
 * and (also like libpqrcv_connect) it's not worth adding the machinery to
 * pass all of those back to the caller just to cover this one case.
 */
export function construct_subserver_conninfo(subserver: Oid, subowner: Oid, err: Arr<Ptr>): Ptr {
  let aclresult: AclResult = 0;
  let server: ForeignServer = null;
  err[0] = null;
  server = GetForeignServer(subserver);
  aclresult = object_aclcheck(ForeignServerRelationId, subserver, subowner, 256n);
  if (aclresult !== ACLCHECK_OK) {
    // Unable to generate connection string because permissions on the
    // foreign server have been removed. Follow the same logic as an
    // unusable subconninfo (which will result in an ERROR later unless
    // slot_name = NONE).
    err[0] = psprintf("subscription owner \"%s\" does not have permission on foreign server \"%s\"", GetUserNameFromId(subowner, false), server.servername);
    return null;
  }
  return ForeignServerConnectionString(subowner, server);
}

/** Drop a subscription */
export function DropSubscription(stmt: DropSubscriptionStmt, isTopLevel: boolean): void {
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  let subid: Oid = 0;
  let subowner: Oid = 0;
  let subserver: Oid = 0;
  let subconninfo: Ptr = null;
  let datum: Datum = 0;
  const isnull = [false];
  let subname: Ptr = null;
  let conninfo: Ptr = null;
  let slotname: Ptr = null;
  let subworkers: List = null;
  let lc: ListCell = null;
  const err = [null] as Arr<Ptr>;
  let wrconn: WalReceiverConn = null;
  let form: FormData_pg_subscription = null;
  let rstates: List = null;
  let must_use_password: boolean = false;
  // The launcher may concurrently start a new worker for this subscription.
  // During initialization, the worker checks for subscription validity and
  // exits if the subscription has already been dropped. See
  // InitializeLogRepWorker.
  rel = table_open(SubscriptionRelationId, RowExclusiveLock);
  tup = SearchSysCache2(SUBSCRIPTIONNAME, ObjectIdGetDatum(MyDatabaseId), CStringGetDatum(stmt.subname));
  if (tup === null) {
    table_close(rel, NoLock);
    if (!stmt.missing_ok) {
      throw ereport(21, $c, 2455, 'DropSubscription')(errcode(67137668), errmsg("subscription \"%s\" does not exist", stmt.subname));
    } else {
      ereport(18, $c, 2460, 'DropSubscription')?.(errmsg("subscription \"%s\" does not exist, skipping", stmt.subname));
    }
    return;
  }
  datum = SysCacheGetAttr(SUBSCRIPTIONOID, tup, Anum_pg_subscription_subconninfo, isnull);
  if (!isnull[0]) {
    subconninfo = text_to_cstring(DatumGetPointer(datum));
  }
  form = FormData_pg_subscription.of(GETSTRUCT(tup));
  subid = form.oid;
  subowner = form.subowner;
  subserver = form.subserver;
  must_use_password = !superuser_arg(subowner) && form.subpasswordrequired;
  // must be owner
  if (!object_ownercheck(SubscriptionRelationId, subid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_SUBSCRIPTION, stmt.subname);
  }
  // DROP hook for the subscription being removed
  if (object_access_hook) {
    RunObjectDropHook(6100, subid, 0, 0);
  }
  // Lock the subscription so nobody else can do anything with it (including
  // the replication workers).
  LockSharedObject(SubscriptionRelationId, subid, 0, AccessExclusiveLock);
  // Get subname
  datum = SysCacheGetAttrNotNull(SUBSCRIPTIONOID, tup, Anum_pg_subscription_subname);
  subname = pstrdup(DatumGetName(datum).data);
  // Get slotname
  datum = SysCacheGetAttr(SUBSCRIPTIONOID, tup, Anum_pg_subscription_subslotname, isnull);
  if (!isnull[0]) {
    slotname = pstrdup(DatumGetName(datum).data);
  } else {
    slotname = null;
  }
  // Since dropping a replication slot is not transactional, the replication
  // slot stays dropped even if the transaction rolls back.  So we cannot
  // run DROP SUBSCRIPTION inside a transaction block if dropping the
  // replication slot.  Also, in this case, we report a message for dropping
  // the subscription to the cumulative stats system.
  //
  // XXX The command name should really be something like "DROP SUBSCRIPTION
  // of a subscription that is associated with a replication slot", but we
  // don't have the proper facilities for that.
  if (slotname) {
    PreventInTransactionBlock(isTopLevel, $("DROP SUBSCRIPTION"));
  }
  const myself = new ObjectAddress();
  myself.classId = 6100;
  myself.objectId = subid;
  myself.objectSubId = 0;
  EventTriggerSQLDropAddObject(myself, true, true);
  // Remove the tuple from catalog.
  CatalogTupleDelete(rel, tup.t_self);
  ReleaseSysCache(tup);
  // Stop all the subscription workers immediately.
  //
  // This is necessary if we are dropping the replication slot, so that the
  // slot becomes accessible.
  //
  // It is also necessary if the subscription is disabled and was disabled
  // in the same transaction.  Then the workers haven't seen the disabling
  // yet and will still be running, leading to hangs later when we want to
  // drop the replication origin.  If the subscription was disabled before
  // this transaction, then there shouldn't be any workers left, so this
  // won't make a difference.
  //
  // New workers won't be started because we hold an exclusive lock on the
  // subscription till the end of the transaction.
  subworkers = logicalrep_workers_find(subid, false, true);
  for (let lc__state = { l: subworkers, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const w: LogicalRepWorker = LogicalRepWorker.of(lc.ptr_value);
    logicalrep_worker_stop(w.type, w.subid, w.relid);
  }
  list_free(subworkers);
  // Remove the no-longer-useful entry in the launcher's table of apply
  // worker start times.
  //
  // If this transaction rolls back, the launcher might restart a failed
  // apply worker before wal_retrieve_retry_interval milliseconds have
  // elapsed, but that's pretty harmless.
  ApplyLauncherForgetWorkerStartTime(subid);
  // Cleanup of tablesync replication origins.
  //
  // Any READY-state relations would already have dealt with clean-ups.
  //
  // Note that the state can't change because we have already stopped both
  // the apply and tablesync workers and they can't restart because of
  // exclusive lock on the subscription.
  rstates = GetSubscriptionRelations(subid, true, false, true);
  const originname = newBytes(64);
  for (let lc__state = { l: rstates, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rstate: SubscriptionRelState = lc.ptr_value;
    const relid: Oid = rstate.relid;
    // Only cleanup resources of tablesync workers
    if (relid === 0) {
      continue;
    }
    // Drop the tablesync's origin tracking if exists.
    //
    // It is possible that the origin is not yet created for tablesync
    // worker so passing missing_ok = true. This can happen for the states
    // before SUBREL_STATE_DATASYNC.
    ReplicationOriginNameForLogicalRep(subid, relid, originname, 64);
    replorigin_drop_by_name(originname, true, false);
  }
  // Clean up dependencies
  deleteDependencyRecordsFor(SubscriptionRelationId, subid, false);
  deleteSharedDependencyRecordsFor(SubscriptionRelationId, subid, 0);
  // Remove any associated relation synchronization states.
  RemoveSubscriptionRel(subid, InvalidOid);
  // Remove the origin tracking if exists.
  ReplicationOriginNameForLogicalRep(subid, InvalidOid, originname, 64);
  replorigin_drop_by_name(originname, true, false);
  // Tell the cumulative stats system that the subscription is getting
  // dropped.
  pgstat_drop_subscription(subid);
  // If there is no slot associated with the subscription, we can finish
  // here.
  if (slotname === null && rstates === null) {
    table_close(rel, NoLock);
    return;
  }
  // Try to acquire the connection necessary for dropping slots.
  //
  // Note: If the slotname is NONE/NULL then we allow the command to finish
  // and users need to manually cleanup the apply and tablesync worker slots
  // later.
  //
  // This has to be at the end because otherwise if there is an error while
  // doing the database operations we won't be able to rollback dropped
  // slot.
  load_file($("libpqwalreceiver"), false);
  if (subserver !== 0) {
    conninfo = construct_subserver_conninfo(subserver, subowner, err);
  } else {
    conninfo = subconninfo;
  }
  if (conninfo) {
    wrconn = WalReceiverFunctions.walrcv_connect(conninfo, true, true, must_use_password, subname, err);
  }
  if (wrconn === null) {
    if (slotname === null) {
      // be tidy
      list_free(rstates);
      table_close(rel, NoLock);
      return;
    } else {
      ReportSlotConnectionError(rstates, subid, slotname, err[0]);
    }
  }
  const $ctx1 = tryStart();
  try {
    {
      for (let lc__state = { l: rstates, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const rstate: SubscriptionRelState = lc.ptr_value;
        const relid: Oid = rstate.relid;
        // Only cleanup resources of tablesync workers
        if (relid === 0) {
          continue;
        }
        // Drop the tablesync slots associated with removed tables.
        //
        // For SYNCDONE/READY states, the tablesync slot is known to have
        // already been dropped by the tablesync worker.
        //
        // For other states, there is no certainty, maybe the slot does
        // not exist yet. Also, if we fail after removing some of the
        // slots, next time, it will again try to drop already dropped
        // slots and fail. For these reasons, we allow missing_ok = true
        // for the drop.
        if (rstate.state !== SUBREL_STATE_SYNCDONE) {
          const syncslotname = byteArray([0], 64);
          ReplicationSlotNameForTablesync(subid, relid, syncslotname, 64);
          ReplicationSlotDropAtPubNode(wrconn, syncslotname, true);
        }
      }
      list_free(rstates);
      // If there is a slot associated with the subscription, then drop the
      // replication slot at the publisher.
      if (slotname) {
        ReplicationSlotDropAtPubNode(wrconn, slotname, false);
      }
    }
  } finally {
    finallyError($ctx1);
    {
      WalReceiverFunctions.walrcv_disconnect(wrconn);
    }
  }
  table_close(rel, NoLock);
}

/**
 * Drop the replication slot at the publisher node using the replication
 * connection.
 *
 * missing_ok - if true then only issue a LOG message if the slot doesn't
 * exist.
 */
export function ReplicationSlotDropAtPubNode(wrconn: WalReceiverConn, slotname: Ptr, missing_ok: boolean): void {
  load_file($("libpqwalreceiver"), false);
  const cmd = new StringInfoData();
  initStringInfo(cmd);
  appendStringInfoString(cmd, $("DROP_REPLICATION_SLOT "));
  appendQuotedString(cmd, slotname, 34 /* '"' */);
  appendStringInfoString(cmd, $(" WAIT"));
  const $ctx1 = tryStart();
  try {
    {
      let res: WalRcvExecResult = null;
      res = WalReceiverFunctions.walrcv_exec(wrconn, cmd.data, 0, null);
      if (res.status === WALRCV_OK_COMMAND) {
        // NOTICE. Success.
        ereport(18, $c, 2738, 'ReplicationSlotDropAtPubNode')?.(errmsg("dropped replication slot \"%s\" on publisher", slotname));
      } else if (res.status === WALRCV_ERROR && missing_ok && res.sqlstate === ERRCODE_UNDEFINED_OBJECT) {
        // LOG. Error, but missing_ok = true.
        ereport(15, $c, 2747, 'ReplicationSlotDropAtPubNode')?.(errmsg("could not drop replication slot \"%s\" on publisher: %s", slotname, res.err));
      } else {
        // ERROR.
        throw ereport(21, $c, 2754, 'ReplicationSlotDropAtPubNode')(errcode(100663808), errmsg("could not drop replication slot \"%s\" on publisher: %s", slotname, res.err));
      }
      walrcv_clear_result(res);
    }
  } finally {
    finallyError($ctx1);
    {
      pfree(cmd.data);
    }
  }
}

/** Internal workhorse for changing a subscription owner */
export function AlterSubscriptionOwner_internal(rel: RelationData, tup: HeapTupleData, newOwnerId: Oid): void {
  let form: FormData_pg_subscription = null;
  let aclresult: AclResult = 0;
  form = FormData_pg_subscription.of(GETSTRUCT(tup));
  // Must only alter subscriptions belonging to the current database.
  if (form.subowner === newOwnerId) {
    return;
  }
  if (!object_ownercheck(SubscriptionRelationId, form.oid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_SUBSCRIPTION, form.subname.data);
  }
  // Don't allow non-superuser modification of a subscription with
  // password_required=false.
  if (!form.subpasswordrequired && !superuser()) {
    throw ereport(21, $c, 2795, 'AlterSubscriptionOwner_internal')(errcode(16797828), errmsg("password_required=false is superuser-only"), errhint("Subscriptions with the password_required option set to false may only be created or modified by the superuser."));
  }
  // Must be able to become new owner
  check_can_set_role(GetUserId(), newOwnerId);
  // current owner must have CREATE on database
  //
  // This is consistent with how ALTER SCHEMA ... OWNER TO works, but some
  // other object types behave differently (e.g. you can't give a table to a
  // user who lacks CREATE privileges on a schema).
  aclresult = object_aclcheck(DatabaseRelationId, MyDatabaseId, GetUserId(), 512n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_DATABASE, get_database_name(MyDatabaseId));
  }
  // The privileges will be checked before the connection is actually used,
  // so it does not need to be done here. Avoid unnecessary risk of errors
  // here, which could interfere with restore.
  //
  // However, it is convenient to check if a user mapping exists, and raise
  // a WARNING if not.
  if (form.subserver !== 0) {
    GetUserMappingExtended(newOwnerId, form.subserver, WARNING);
  }
  form.subowner = newOwnerId;
  CatalogTupleUpdate(rel, tup.t_self, tup);
  // Update owner dependency reference
  changeDependencyOnOwner(SubscriptionRelationId, form.oid, newOwnerId);
  if (object_access_hook) {
    RunObjectPostAlterHook(6100, form.oid, 0, 0, false);
  }
  // Wake up related background processes to handle this change quickly.
  ApplyLauncherWakeupAtCommit();
  LogicalRepWorkersWakeupAtCommit(form.oid);
}

/** Change subscription owner -- by name */
export function AlterSubscriptionOwner(name: Ptr, newOwnerId: Oid): ObjectAddress {
  let subid: Oid = 0;
  let tup: HeapTupleData = null;
  let rel: RelationData = null;
  let form: FormData_pg_subscription = null;
  rel = table_open(SubscriptionRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(SUBSCRIPTIONNAME, ObjectIdGetDatum(MyDatabaseId), CStringGetDatum(name), 0, 0);
  if (tup === null) {
    throw ereport(21, $c, 2861, 'AlterSubscriptionOwner')(errcode(67137668), errmsg("subscription \"%s\" does not exist", name));
  }
  form = FormData_pg_subscription.of(GETSTRUCT(tup));
  subid = form.oid;
  AlterSubscriptionOwner_internal(rel, tup, newOwnerId);
  const address = new ObjectAddress();
  address.classId = 6100;
  address.objectId = subid;
  address.objectSubId = 0;
  heap_freetuple(tup);
  table_close(rel, RowExclusiveLock);
  return address;
}

/** Change subscription owner -- by OID */
export function AlterSubscriptionOwner_oid(subid: Oid, newOwnerId: Oid): void {
  let tup: HeapTupleData = null;
  let rel: RelationData = null;
  let form: FormData_pg_subscription = null;
  rel = table_open(SubscriptionRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(SUBSCRIPTIONOID, ObjectIdGetDatum(subid), 0, 0, 0);
  if (tup === null) {
    throw ereport(21, $c, 2894, 'AlterSubscriptionOwner_oid')(errcode(67137668), errmsg("subscription with OID %u does not exist", subid));
  }
  form = FormData_pg_subscription.of(GETSTRUCT(tup));
  // Don't process subscriptions belonging to other databases. While
  // pg_subscription is a shared catalog, subscriptions refer to db-local
  // objects which exist only in the database identified by subdbid.
  if (form.subdbid === MyDatabaseId) {
    AlterSubscriptionOwner_internal(rel, tup, newOwnerId);
  }
  heap_freetuple(tup);
  table_close(rel, RowExclusiveLock);
}

/**
 * Check and log a warning if the publisher has subscribed to the same table,
 * its partition ancestors (if it's a partition), or its partition children (if
 * it's a partitioned table), from some other publishers. This check is
 * required in the following scenarios:
 *
 * 1) For CREATE SUBSCRIPTION and ALTER SUBSCRIPTION ... REFRESH PUBLICATION
 *    statements with "copy_data = true" and "origin = none":
 *    - Warn the user that data with an origin might have been copied.
 *    - This check is skipped for tables already added, as incremental sync via
 *      WAL allows origin tracking. The list of such tables is in
 *      subrel_local_oids.
 *
 * 2) For CREATE SUBSCRIPTION and ALTER SUBSCRIPTION ... REFRESH PUBLICATION
 *    statements with "retain_dead_tuples = true" and "origin = any", and for
 *    ALTER SUBSCRIPTION statements that modify retain_dead_tuples or origin,
 *    or when the publisher's status changes (e.g., due to a connection string
 *    update):
 *    - Warn the user that only conflict detection info for local changes on
 *      the publisher is retained. Data from other origins may lack sufficient
 *      details for reliable conflict detection.
 *    - See comments atop worker.c for more details.
 */
export function check_publications_origin_tables(wrconn: WalReceiverConn, publications: List, copydata: boolean, retain_dead_tuples: boolean, origin: Ptr, subrel_local_oids: Arr<Oid>, subrel_count: number, subname: Ptr): void {
  let res: WalRcvExecResult = null;
  let slot: TupleTableSlot = null;
  let publist: List = null;
  let i: number = 0;
  let check_rdt: boolean = false;
  let check_table_sync: boolean = false;
  const origin_none: boolean = origin !== null && pg_strcasecmp(origin, $("none")) === 0;
  // Enable retain_dead_tuples checks only when origin is set to 'any',
  // since with origin='none' only local changes are replicated to the
  // subscriber.
  check_rdt = retain_dead_tuples && !origin_none;
  // Enable table synchronization checks only when origin is 'none', to
  // ensure that data from other origins is not inadvertently copied.
  check_table_sync = copydata && origin_none;
  // retain_dead_tuples and table sync checks occur separately
  // Return if no checks are required
  if (!check_rdt && !check_table_sync) {
    return;
  }
  const cmd = new StringInfoData();
  initStringInfo(cmd);
  appendStringInfoString(cmd, $("SELECT DISTINCT P.pubname AS pubname\nFROM pg_publication P,\n     LATERAL pg_get_publication_tables(P.pubname) GPT\n     JOIN pg_subscription_rel PS ON (GPT.relid = PS.srrelid OR     GPT.relid IN (SELECT relid FROM pg_partition_ancestors(PS.srrelid) UNION                   SELECT relid FROM pg_partition_tree(PS.srrelid))),\n     pg_class C JOIN pg_namespace N ON (N.oid = C.relnamespace)\nWHERE C.oid = GPT.relid AND P.pubname IN ("));
  GetPublicationsStr(publications, cmd, true);
  appendStringInfoString(cmd, $(")\n"));
  // In case of ALTER SUBSCRIPTION ... REFRESH PUBLICATION,
  // subrel_local_oids contains the list of relation oids that are already
  // present on the subscriber. This check should be skipped for these
  // tables if checking for table sync scenario. However, when handling the
  // retain_dead_tuples scenario, ensure all tables are checked, as some
  // existing tables may now include changes from other origins due to newly
  // created subscriptions on the publisher.
  if (check_table_sync) {
    for (i = 0; i < subrel_count; i++) {
      const relid: Oid = subrel_local_oids[i];
      let schemaname: Ptr = null;
      let tablename: Ptr = null;
      let schemaname_lit: Ptr = null;
      let tablename_lit: Ptr = null;
      // The table may have been dropped concurrently; skip if gone.
      tablename = get_rel_name(relid);
      if (tablename === null) {
        continue;
      }
      schemaname = get_namespace_name(get_rel_namespace(relid));
      if (schemaname === null) {
        continue;
      }
      schemaname_lit = quote_literal_cstr(schemaname);
      tablename_lit = quote_literal_cstr(tablename);
      appendStringInfo(cmd, "AND NOT (N.nspname = %s AND C.relname = %s)\n", schemaname_lit, tablename_lit);
      pfree(schemaname_lit);
      pfree(tablename_lit);
    }
  }
  const tableRow = new Uint32Array([TEXTOID]);
  res = WalReceiverFunctions.walrcv_exec(wrconn, cmd.data, 1, tableRow);
  pfree(cmd.data);
  if (res.status !== WALRCV_OK_TUPLES) {
    throw ereport(21, $c, 3029, 'check_publications_origin_tables')(errcode(100663808), errmsg("could not receive list of replicated tables from the publisher: %s", res.err));
  }
  // Process publications.
  slot = MakeSingleTupleTableSlot(res.tupledesc, TTSOpsMinimalTuple);
  while (tuplestore_gettupleslot(res.tuplestore, true, false, slot)) {
    let pubname: Ptr = null;
    const isnull = [false];
    pubname = text_to_cstring(DatumGetPointer(slot_getattr(slot, 1, isnull)));
    ExecClearTuple(slot);
    publist = list_append_unique(publist, makeString(pubname));
  }
  // Log a warning if the publisher has subscribed to the same table from
  // some other publisher. We cannot know the origin of data during the
  // initial sync. Data origins can be found only from the WAL by looking at
  // the origin id.
  //
  // XXX: For simplicity, we don't check whether the table has any data or
  // not. If the table doesn't have any data then we don't need to
  // distinguish between data having origin and data not having origin so we
  // can avoid logging a warning for table sync scenario.
  if (publist) {
    const pubnames = new StringInfoData();
    // Prepare the list of publication(s) for warning message.
    initStringInfo(pubnames);
    GetPublicationsStr(publist, pubnames, false);
    if (check_table_sync) {
      ereport(19, $c, 3068, 'check_publications_origin_tables')?.(errcode(325), errmsg("subscription \"%s\" requested copy_data with origin = NONE but might copy data that had a different origin", subname), errdetail_plural($("The subscription subscribes to a publication (%s) that contains tables that are written to by other subscriptions."), $("The subscription subscribes to publications (%s) that contain tables that are written to by other subscriptions."), list_length(publist), pubnames.data), errhint("Verify that initial data copied from the publisher tables did not come from other origins."));
    } else {
      ereport(19, $c, 3077, 'check_publications_origin_tables')?.(errcode(325), errmsg("subscription \"%s\" enabled retain_dead_tuples but might not reliably detect conflicts for changes from different origins", subname), errdetail_plural($("The subscription subscribes to a publication (%s) that contains tables that are written to by other subscriptions."), $("The subscription subscribes to publications (%s) that contain tables that are written to by other subscriptions."), list_length(publist), pubnames.data), errhint("Consider using origin = NONE or disabling retain_dead_tuples."));
    }
  }
  ExecDropSingleTupleTableSlot(slot);
  walrcv_clear_result(res);
}

/**
 * This function is similar to check_publications_origin_tables and serves
 * same purpose for sequences.
 */
export function check_publications_origin_sequences(wrconn: WalReceiverConn, publications: List, copydata: boolean, origin: Ptr, subrel_local_oids: Arr<Oid>, subrel_count: number, subname: Ptr): void {
  let res: WalRcvExecResult = null;
  let slot: TupleTableSlot = null;
  let publist: List = null;
  // Enable sequence synchronization checks only when origin is 'none' , to
  // ensure that sequence data from other origins is not inadvertently
  // copied. This check is necessary if the publisher is running PG19 or
  // later, where logical replication sequence synchronization is supported.
  if (!copydata || pg_strcasecmp(origin, $("none")) !== 0 || WalReceiverFunctions.walrcv_server_version(wrconn) < 190000) {
    return;
  }
  const cmd = new StringInfoData();
  initStringInfo(cmd);
  appendStringInfoString(cmd, $("SELECT DISTINCT P.pubname AS pubname\nFROM pg_publication P,\n     LATERAL pg_get_publication_sequences(P.pubname) GPS\n     JOIN pg_subscription_rel PS ON (GPS.relid = PS.srrelid),\n     pg_class C JOIN pg_namespace N ON (N.oid = C.relnamespace)\nWHERE C.oid = GPS.relid AND P.pubname IN ("));
  GetPublicationsStr(publications, cmd, true);
  appendStringInfoString(cmd, $(")\n"));
  // In case of ALTER SUBSCRIPTION ... REFRESH PUBLICATION,
  // subrel_local_oids contains the list of relations that are already
  // present on the subscriber. This check should be skipped as these will
  // not be re-synced.
  for (let i: number = 0; i < subrel_count; i++) {
    const relid: Oid = subrel_local_oids[i];
    let schemaname: Ptr = null;
    let seqname: Ptr = null;
    let schemaname_lit: Ptr = null;
    let seqname_lit: Ptr = null;
    // The sequence may have been dropped concurrently; skip if gone.
    seqname = get_rel_name(relid);
    if (seqname === null) {
      continue;
    }
    schemaname = get_namespace_name(get_rel_namespace(relid));
    if (schemaname === null) {
      continue;
    }
    schemaname_lit = quote_literal_cstr(schemaname);
    seqname_lit = quote_literal_cstr(seqname);
    appendStringInfo(cmd, "AND NOT (N.nspname = %s AND C.relname = %s)\n", schemaname_lit, seqname_lit);
    pfree(schemaname_lit);
    pfree(seqname_lit);
  }
  const tableRow = new Uint32Array([TEXTOID]);
  res = WalReceiverFunctions.walrcv_exec(wrconn, cmd.data, 1, tableRow);
  pfree(cmd.data);
  if (res.status !== WALRCV_OK_TUPLES) {
    throw ereport(21, $c, 3168, 'check_publications_origin_sequences')(errcode(100663808), errmsg("could not receive list of replicated sequences from the publisher: %s", res.err));
  }
  // Process publications.
  slot = MakeSingleTupleTableSlot(res.tupledesc, TTSOpsMinimalTuple);
  while (tuplestore_gettupleslot(res.tuplestore, true, false, slot)) {
    let pubname: Ptr = null;
    const isnull = [false];
    pubname = text_to_cstring(DatumGetPointer(slot_getattr(slot, 1, isnull)));
    ExecClearTuple(slot);
    publist = list_append_unique(publist, makeString(pubname));
  }
  // Log a warning if the publisher has subscribed to the same sequence from
  // some other publisher. We cannot know the origin of sequences data
  // during the initial sync.
  if (publist) {
    const pubnames = new StringInfoData();
    // Prepare the list of publication(s) for warning message.
    initStringInfo(pubnames);
    GetPublicationsStr(publist, pubnames, false);
    ereport(19, $c, 3200, 'check_publications_origin_sequences')?.(errcode(325), errmsg("subscription \"%s\" requested origin = NONE but might synchronize sequence values that had a different origin", subname), errdetail_plural($("The subscription subscribes to a publication (%s) that contains sequences that are synchronized from other subscriptions."), $("The subscription subscribes to publications (%s) that contain sequences that are synchronized from other subscriptions."), list_length(publist), pubnames.data), errhint("Verify that the initial values copied from the publisher sequences did not come from other origins."));
  }
  ExecDropSingleTupleTableSlot(slot);
  walrcv_clear_result(res);
}

/**
 * Determine whether the retain_dead_tuples can be enabled based on the
 * publisher's status.
 *
 * This option is disallowed if the publisher is running a version earlier
 * than the PG19, or if the publisher is in recovery (i.e., it is a standby
 * server).
 *
 * This is used both at DDL time (as a convenience, when a connection to the
 * publisher is already being made) and by the apply worker when it connects,
 * which is the authoritative check because the publisher's version and
 * recovery status can change after the DDL command.
 *
 * See comments atop worker.c for a detailed explanation.
 */
export function CheckPubDeadTupleRetention(wrconn: WalReceiverConn): void {
  let res: WalRcvExecResult = null;
  let slot: TupleTableSlot = null;
  const isnull = [false];
  let remote_in_recovery: boolean = false;
  if (WalReceiverFunctions.walrcv_server_version(wrconn) < 190000) {
    throw ereport(21, $c, 3240, 'CheckPubDeadTupleRetention')(errcode(325), errmsg("cannot enable retain_dead_tuples if the publisher is running a version earlier than PostgreSQL 19"));
  }
  const RecoveryRow = new Uint32Array([BOOLOID]);
  res = WalReceiverFunctions.walrcv_exec(wrconn, $("SELECT pg_is_in_recovery()"), 1, RecoveryRow);
  if (res.status !== WALRCV_OK_TUPLES) {
    throw ereport(21, $c, 3247, 'CheckPubDeadTupleRetention')(errcode(100663808), errmsg("could not obtain recovery progress from the publisher: %s", res.err));
  }
  slot = MakeSingleTupleTableSlot(res.tupledesc, TTSOpsMinimalTuple);
  if (!tuplestore_gettupleslot(res.tuplestore, true, false, slot)) {
    throw elog(21, $c, 3254, 'CheckPubDeadTupleRetention')("failed to fetch tuple for the recovery progress");
  }
  remote_in_recovery = DatumGetBool(slot_getattr(slot, 1, isnull));
  if (remote_in_recovery) {
    throw ereport(21, $c, 3259, 'CheckPubDeadTupleRetention')(errcode(1088), errmsg("cannot enable retain_dead_tuples if the publisher is in recovery"));
  }
  ExecDropSingleTupleTableSlot(slot);
  walrcv_clear_result(res);
}

/**
 * Check if the subscriber's configuration is adequate to enable the
 * retain_dead_tuples option.
 *
 * Issue an ERROR if the wal_level does not support the use of replication
 * slots when check_guc is set to true.
 *
 * Issue a WARNING if track_commit_timestamp is not enabled when check_guc is
 * set to true. This is only to highlight the importance of enabling
 * track_commit_timestamp instead of catching all the misconfigurations, as
 * this setting can be adjusted after subscription creation. Without it, the
 * apply worker will simply skip conflict detection.
 *
 * Issue a WARNING or NOTICE if the subscription is disabled and the retention
 * is active. Do not raise an ERROR since users can only modify
 * retain_dead_tuples for disabled subscriptions. And as long as the
 * subscription is enabled promptly, it will not pose issues.
 *
 * Issue a NOTICE to inform users that max_retention_duration is
 * ineffective when retain_dead_tuples is disabled for a subscription. An ERROR
 * is not issued because setting max_retention_duration causes no harm,
 * even when it is ineffective.
 */
export function CheckSubDeadTupleRetention(check_guc: boolean, sub_disabled: boolean, elevel_for_sub_disabled: number, retain_dead_tuples: boolean, retention_active: boolean, max_retention_set: boolean): void {
  if (retain_dead_tuples) {
    if (check_guc && wal_level < WAL_LEVEL_REPLICA) {
      throw ereport(21, $c, 3303, 'CheckSubDeadTupleRetention')(errcode(325), errmsg("\"wal_level\" is insufficient to create the replication slot required by retain_dead_tuples"), errhint("\"wal_level\" must be set to \"replica\" or \"logical\" at server start."));
    }
    if (check_guc && !track_commit_timestamp) {
      ereport(19, $c, 3309, 'CheckSubDeadTupleRetention')?.(errcode(50856066), errmsg("commit timestamp and origin data required for detecting conflicts won't be retained"), errhint("Consider setting \"%s\" to true.", "track_commit_timestamp"));
    }
    if (sub_disabled && retention_active) {
      ereport(elevel_for_sub_disabled, $c, 3316, 'CheckSubDeadTupleRetention')?.(errcode(50856066), errmsg("deleted rows to detect conflicts would not be removed until the subscription is enabled"), elevel_for_sub_disabled > 18 ? errhint("Consider setting %s to false.", "retain_dead_tuples") : 0);
    }
  } else if (max_retention_set) {
    ereport(18, $c, 3325, 'CheckSubDeadTupleRetention')?.(errcode(50856066), errmsg("max_retention_duration is ineffective when retain_dead_tuples is disabled"));
  }
}

/** Return true iff 'rv' is a member of the list. */
export function list_member_rangevar(list: List, rv: RangeVar): boolean {
  {
    let relinfo: PublicationRelKind = null;
    let relinfo__outerloop: PublicationRelKind = intPtr(1);
    for (; relinfo__outerloop; relinfo__outerloop = null) {
      for (let relinfo__state = { l: list, i: 0 } as ForEachState; relinfo__state.l !== null && relinfo__state.i < relinfo__state.l.length && (relinfo = ListCell.at(relinfo__state.l.elements, relinfo__state.i).ptr_value, true); relinfo__state.i++) {
        if (equal(relinfo.rv, rv)) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Get the list of tables and sequences which belong to specified publications
 * on the publisher connection.
 *
 * Note that we don't support the case where the column list is different for
 * the same table in different publications to avoid sending unwanted column
 * information for some of the rows. This can happen when both the column
 * list and row filter are specified for different publications.
 */
export function fetch_relation_list(wrconn: WalReceiverConn, publications: List): List {
  let res: WalRcvExecResult = null;
  let slot: TupleTableSlot = null;
  let relationlist: List = null;
  const server_version: number = WalReceiverFunctions.walrcv_server_version(wrconn);
  const check_columnlist: boolean = server_version >= 150000;
  const column_count: number = check_columnlist ? 4 : 3;
  const cmd = new StringInfoData();
  initStringInfo(cmd);
  const pub_names = new StringInfoData();
  initStringInfo(pub_names);
  // Build the pub_names comma-separated string.
  GetPublicationsStr(publications, pub_names, true);
  const tableRow = new Uint32Array([TEXTOID, TEXTOID, CHAROID, InvalidOid]);
  // Get the list of relations from the publisher
  if (server_version >= 160000) {
    tableRow[3] = INT2VECTOROID;
    // From version 16, we allowed passing multiple publications to the
    // function pg_get_publication_tables. This helped to filter out the
    // partition table whose ancestor is also published in this
    // publication array.
    //
    // Join pg_get_publication_tables with pg_publication to exclude
    // non-existing publications.
    //
    // Note that attrs are always stored in sorted order so we don't need
    // to worry if different publications have specified them in a
    // different order. See pub_collist_validate.
    appendStringInfo(cmd, "SELECT DISTINCT n.nspname, c.relname, c.relkind, gpt.attrs\n   FROM pg_class c\n         JOIN pg_namespace n ON n.oid = c.relnamespace\n         JOIN ( SELECT (pg_get_publication_tables(VARIADIC array_agg(pubname::text))).*\n                FROM pg_publication\n                WHERE pubname IN ( %s )) AS gpt\n             ON gpt.relid = c.oid\n", pub_names.data);
    // From version 19, inclusion of sequences in the target is supported
    if (server_version >= 190000) {
      appendStringInfo(cmd, "UNION ALL\n  SELECT DISTINCT s.schemaname, s.sequencename, 'S'::\"char\" AS relkind, NULL::int2vector AS attrs\n  FROM pg_catalog.pg_publication_sequences s\n  WHERE s.pubname IN ( %s )", pub_names.data);
    }
  } else {
    tableRow[3] = NAMEARRAYOID;
    appendStringInfoString(cmd, $("SELECT DISTINCT t.schemaname, t.tablename, 'r'::\"char\" AS relkind \n"));
    // Get column lists for each relation if the publisher supports it
    if (check_columnlist) {
      appendStringInfoString(cmd, $(", t.attnames\n"));
    }
    appendStringInfo(cmd, "FROM pg_catalog.pg_publication_tables t\n WHERE t.pubname IN ( %s )", pub_names.data);
  }
  pfree(pub_names.data);
  res = WalReceiverFunctions.walrcv_exec(wrconn, cmd.data, column_count, tableRow);
  pfree(cmd.data);
  if (res.status !== WALRCV_OK_TUPLES) {
    throw ereport(21, $c, 3430, 'fetch_relation_list')(errcode(100663808), errmsg("could not receive list of replicated tables from the publisher: %s", res.err));
  }
  // Process tables.
  slot = MakeSingleTupleTableSlot(res.tupledesc, TTSOpsMinimalTuple);
  while (tuplestore_gettupleslot(res.tuplestore, true, false, slot)) {
    let nspname: Ptr = null;
    let relname: Ptr = null;
    const isnull = [false];
    let relkind: number = 0;
    const relinfo: PublicationRelKind = new PublicationRelKind();
    nspname = text_to_cstring(DatumGetPointer(slot_getattr(slot, 1, isnull)));
    relname = text_to_cstring(DatumGetPointer(slot_getattr(slot, 2, isnull)));
    relkind = DatumGetChar(slot_getattr(slot, 3, isnull));
    relinfo.rv = makeRangeVar(nspname, relname, -1);
    relinfo.relkind = relkind;
    if (relkind !== RELKIND_SEQUENCE && check_columnlist && list_member_rangevar(relationlist, relinfo.rv)) {
      throw ereport(21, $c, 3458, 'fetch_relation_list')(errcode(1088), errmsg("cannot use different column lists for table \"%s.%s\" in different publications", nspname, relname));
    } else {
      relationlist = lappend(relationlist, relinfo);
    }
    ExecClearTuple(slot);
  }
  ExecDropSingleTupleTableSlot(slot);
  walrcv_clear_result(res);
  return relationlist;
}

/**
 * This is to report the connection failure while dropping replication slots.
 * Here, we report the WARNING for all tablesync slots so that user can drop
 * them manually, if required.
 */
export function ReportSlotConnectionError(rstates: List, subid: Oid, slotname: Ptr, err: Ptr): void {
  let lc: ListCell = null;
  for (let lc__state = { l: rstates, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rstate: SubscriptionRelState = lc.ptr_value;
    const relid: Oid = rstate.relid;
    // Only cleanup resources of tablesync workers
    if (relid === 0) {
      continue;
    }
    // Caller needs to ensure that relstate doesn't change underneath us.
    // See DropSubscription where we get the relstates.
    if (rstate.state !== SUBREL_STATE_SYNCDONE) {
      const syncslotname = byteArray([0], 64);
      ReplicationSlotNameForTablesync(subid, relid, syncslotname, 64);
      elog(19, $c, 3503, 'ReportSlotConnectionError')?.("could not drop tablesync replication slot \"%s\"", syncslotname);
    }
  }
  throw ereport(21, $c, 3508, 'ReportSlotConnectionError')(errcode(100663808), errmsg("could not connect to publisher when attempting to drop replication slot \"%s\": %s", slotname, err), errhint("Use %s to disable the subscription, and then use %s to disassociate it from the slot.", "ALTER SUBSCRIPTION ... DISABLE", "ALTER SUBSCRIPTION ... SET (slot_name = NONE)"));
  // translator: %s is an SQL ALTER command
}

/**
 * Check for duplicates in the given list of publications and error out if
 * found one.  Add publications to datums as text datums, if datums is not
 * NULL.
 */
export function check_duplicates_in_publist(publist: List, datums: Arr<Datum>): void {
  let cell: ListCell = null;
  let j: number = 0;
  for (let cell__state = { l: publist, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const name: Ptr = cell.ptr_value.sval;
    let pcell: ListCell = null;
    for (let pcell__state = { l: publist, i: 0 } as ForEachState; pcell__state.l !== null && pcell__state.i < pcell__state.l.length ? (pcell = ListCell.at(pcell__state.l.elements, pcell__state.i), 1) : (pcell = null, 0); pcell__state.i++) {
      const pname: Ptr = pcell.ptr_value.sval;
      if (pcell === cell) {
        break;
      }
      if (strcmp(name, pname) === 0) {
        throw ereport(21, $c, 3542, 'check_duplicates_in_publist')(errcode(290948), errmsg("publication name \"%s\" used more than once", pname));
      }
    }
    if (datums) {
      datums[j++] = cstring_to_text(name) ?? 0;
    }
  }
}

/**
 * Merge current subscription's publications and user-specified publications
 * from ADD/DROP PUBLICATIONS.
 *
 * If addpub is true, we will add the list of publications into oldpublist.
 * Otherwise, we will delete the list of publications from oldpublist.  The
 * returned list is a copy, oldpublist itself is not changed.
 *
 * subname is the subscription name, for error messages.
 */
export function merge_publications(oldpublist: List, newpublist: List, addpub: boolean, subname: Ptr): List {
  let lc: ListCell = null;
  oldpublist = list_copy(oldpublist);
  check_duplicates_in_publist(newpublist, null);
  for (let lc__state = { l: newpublist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const name: Ptr = lc.ptr_value.sval;
    let lc2: ListCell = null;
    let found: boolean = false;
    for (let lc2__state = { l: oldpublist, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const pubname: Ptr = lc2.ptr_value.sval;
      if (strcmp(name, pubname) === 0) {
        found = true;
        if (addpub) {
          throw ereport(21, $c, 3586, 'merge_publications')(errcode(290948), errmsg("publication \"%s\" is already in subscription \"%s\"", name, subname));
        } else {
          oldpublist = lc2__state.l = list_delete_nth_cell(oldpublist, lc2__state.i--);
        }
        break;
      }
    }
    if (addpub && !found) {
      oldpublist = lappend(oldpublist, makeString(name));
    } else if (!addpub && !found) {
      throw ereport(21, $c, 3600, 'merge_publications')(errcode(117833860), errmsg("publication \"%s\" is not in subscription \"%s\"", name, subname));
    }
  }
  // XXX Probably no strong reason for this, but for now it's to make ALTER
  // SUBSCRIPTION ... DROP PUBLICATION consistent with SET PUBLICATION.
  if (oldpublist === null) {
    throw ereport(21, $c, 3611, 'merge_publications')(errcode(117833860), errmsg("cannot drop all the publications from a subscription"));
  }
  return oldpublist;
}

/**
 * Extract the streaming mode value from a DefElem.  This is like
 * defGetBoolean() but also accepts the special value of "parallel".
 */
export function defGetStreamingMode(def: DefElem): number {
  // If no parameter value given, assume "true" is meant.
  if (def.arg === null) {
    return LOGICALREP_STREAM_ON;
  }
  // Allow 0, 1, "false", "true", "off", "on" or "parallel".
  switch (def.arg.type) {
    case T_Integer:
      switch ((def.arg as any as Integer).ival) {
        case 0:
          return LOGICALREP_STREAM_OFF;
        case 1:
          return LOGICALREP_STREAM_ON;
        default:
          // otherwise, error out below
          break;
      }
      break;
    default:
      {
        const sval: Ptr = defGetString(def);
        // The set of strings accepted here should match up with the
        // grammar's opt_boolean_or_string production.
        if (pg_strcasecmp(sval, $("false")) === 0 || pg_strcasecmp(sval, $("off")) === 0) {
          return LOGICALREP_STREAM_OFF;
        }
        if (pg_strcasecmp(sval, $("true")) === 0 || pg_strcasecmp(sval, $("on")) === 0) {
          return LOGICALREP_STREAM_ON;
        }
        if (pg_strcasecmp(sval, $("parallel")) === 0) {
          return LOGICALREP_STREAM_PARALLEL;
        }
      }
      break;
  }
  throw ereport(21, $c, 3668, 'defGetStreamingMode')(errcode(16801924), errmsg("%s requires a Boolean value or \"parallel\"", def.defname));
  return LOGICALREP_STREAM_OFF; // keep compiler quiet
}
