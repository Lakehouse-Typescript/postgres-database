// extension.c
//   Commands to manipulate extensions
//
// Extensions in PostgreSQL allow management of collections of SQL objects.
//
// All we need internally to manage an extension is an OID so that the
// dependent objects can be associated with it.  An extension is created by
// populating the pg_extension catalog from a "control" file.
// The extension control file is parsed with the same parser we use for
// postgresql.conf.  An extension also has an installation script file,
// containing SQL commands to create the extension's objects.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/extension.c
import { heap_copytuple, heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { relation_close } from '../access/common/relation.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { aclcheck_error, object_aclcheck, object_ownercheck, recordExtObjInitPriv, removeExtObjInitPriv } from '../catalog/aclchk.ts';
import { GetNewOidWithIndex } from '../catalog/catalog.ts';
import { add_exact_object_address, free_object_addresses, new_object_addresses, record_object_address_dependencies } from '../catalog/dependency.ts';
import { CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate } from '../catalog/indexing.ts';
import { LookupCreationNamespace, fetch_search_path } from '../catalog/namespace.ts';
import { RunObjectPostAlterHook, RunObjectPostCreateHook, object_access_hook } from '../catalog/objectaccess.ts';
import { InvalidObjectAddress, check_object_ownership, getObjectDescription, get_object_address } from '../catalog/objectaddress.ts';
import { changeDependencyFor, deleteDependencyRecordsForClass, getExtensionOfObject, getExtensionType, recordDependencyOn } from '../catalog/pg_depend.ts';
import { recordDependencyOnOwner } from '../catalog/pg_shdepend.ts';
import { AlterObjectNamespace_oid } from './alter.ts';
import { CreateComments } from './comment.ts';
import { defGetBoolean, defGetString, errorConflictingDefElem } from './define.ts';
import { CreateSchemaCommand } from './schemacmds.ts';
import { ExecutorEnd, ExecutorFinish, ExecutorRun, ExecutorStart } from '../executor/execMain.ts';
import { lappend, lappend_oid, lcons, list_copy, list_free, list_member } from '../nodes/list.ts';
import { CleanQuerytext } from '../nodes/queryjumblefuncs.ts';
import { makeString } from '../nodes/value.ts';
import { make_parsestate } from '../parser/parse_node.ts';
import { AllocateDir, AllocateFile, FreeDir, FreeFile, ReadDir, pg_file_exists } from '../storage/file/fd.ts';
import { LockDatabaseObject } from '../storage/lmgr/lmgr.ts';
import { CreateDestReceiver } from '../tcop/dest.ts';
import { pg_analyze_and_rewrite_fixedparams, pg_parse_query, pg_plan_queries } from '../tcop/postgres.ts';
import { CreateQueryDesc, FreeQueryDesc } from '../tcop/pquery.ts';
import { ProcessUtility } from '../tcop/utility.ts';
import { array_set, construct_array_builtin, deconstruct_array_builtin } from '../utils/adt/arrayfuncs.ts';
import { parse_bool } from '../utils/adt/bool.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { namein } from '../utils/adt/name.ts';
import { textregexreplace } from '../utils/adt/regexp.ts';
import { quote_identifier } from '../utils/adt/ruleutils.ts';
import { SplitIdentifierString, cstring_to_text, replace_text, text_to_cstring } from '../utils/adt/varlena.ts';
import { CacheRegisterSyscacheCallback } from '../utils/cache/inval.ts';
import { get_array_type, get_namespace_name, get_range_multirange, get_rel_name, get_rel_type_id, type_is_range } from '../utils/cache/lsyscache.ts';
import { GetSysCacheHashValue, GetSysCacheOid, ReleaseSysCache, SearchSysCache1 } from '../utils/cache/syscache.ts';
import { errcode, errcode_for_file_access, errcontext_msg, errdetail, errhint, errmsg, error_context_stack, errposition, geterrposition, internalerrposition, internalerrquery, set_error_context_stack } from '../utils/error/elog.ts';
import { get_first_loaded_module, get_loaded_module_details, get_next_loaded_module, substitute_path_macro } from '../utils/fmgr/dfmgr.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall3Coll, DirectFunctionCall4Coll, pg_detoast_datum, pg_detoast_datum_packed } from '../utils/fmgr/fmgr.ts';
import { InitMaterializedSRF } from '../utils/fmgr/funcapi.ts';
import { MyDatabaseId, my_exec_path } from '../utils/init/globals.ts';
import { GetUserId, GetUserIdAndSecContext, GetUserNameFromId, MyBackendType, SetUserIdAndSecContext } from '../utils/init/miscinit.ts';
import { GetDatabaseEncoding, pg_any_to_server, pg_verify_mbstr } from '../utils/mb/mbutils.ts';
import { AtEOXact_GUC, NewGUCNestLevel, set_config_option, set_config_option_ext } from '../utils/misc/guc.ts';
import { FreeConfigVariables, ParseConfigFp } from '../utils/misc/guc-file.ts';
import { check_function_bodies, client_min_messages, log_min_messages } from '../utils/misc/guc_tables.ts';
import { superuser } from '../utils/misc/superuser.ts';
import { CacheMemoryContext, CurrentMemoryContext, MemoryContextDelete, pnstrdup, pstrdup } from '../utils/mmgr/mcxt.ts';
import { tuplestore_putvalues } from '../utils/sort/tuplestore.ts';
import { GetActiveSnapshot, GetTransactionSnapshot, PopActiveSnapshot, PushActiveSnapshot } from '../utils/time/snapmgr.ts';
import { pg_valid_server_encoding_private } from '../../common/encnames.ts';
import { psprintf } from '../../common/psprintf.ts';
import { appendStringInfo, appendStringInfoString, initStringInfo } from '../../common/stringinfo.ts';
import { GETSTRUCT, heap_getattr } from '../../include/access/htup_details.inline.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { DEPENDENCY_EXTENSION, DEPENDENCY_NORMAL } from '../../include/catalog/dependency.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { BOOTSTRAP_SUPERUSERID } from '../../include/catalog/pg_authid_d.ts';
import { RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { C_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { DatabaseRelationId } from '../../include/catalog/pg_database_d.ts';
import { FormData_pg_depend } from '../../include/catalog/pg_depend.ts';
import { Anum_pg_depend_refclassid, Anum_pg_depend_refobjid, DependReferenceIndexId, DependRelationId } from '../../include/catalog/pg_depend_d.ts';
import { FormData_pg_extension } from '../../include/catalog/pg_extension.ts';
import { Anum_pg_extension_extcondition, Anum_pg_extension_extconfig, Anum_pg_extension_extname, Anum_pg_extension_extnamespace, Anum_pg_extension_extowner, Anum_pg_extension_extrelocatable, Anum_pg_extension_extversion, Anum_pg_extension_oid, ExtensionOidIndexId, ExtensionRelationId } from '../../include/catalog/pg_extension_d.ts';
import { NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { NAMEOID, OIDOID, TEXTOID, TYPALIGN_INT, TypeRelationId } from '../../include/catalog/pg_type_d.ts';
import { EXTENSIONNAME, EXTENSIONOID } from '../../include/catalog/syscache_ids.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { SECURITY_LOCAL_USERID_CHANGE } from '../../include/miscadmin.ts';
import { T_CreateSchemaStmt, T_TransactionStmt } from '../../include/nodes/nodes.ts';
import { ACL_CREATE, CURSOR_OPT_PARALLEL_OK, CreateSchemaStmt, OBJECT_DATABASE, OBJECT_EXTENSION, OBJECT_INDEX, OBJECT_PUBLICATION, OBJECT_ROLE, OBJECT_SCHEMA, OBJECT_STATISTIC_EXT, OBJECT_SUBSCRIPTION, OBJECT_TABLESPACE } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { MAXPGPATH } from '../../include/pg_config_manual.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessShareLock, NoLock, RowExclusiveLock, ShareUpdateExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ENOENT, INT_MAX, stat_ } from '../../include/system.ts';
import { DestNone } from '../../include/tcop/dest.ts';
import { PROCESS_UTILITY_QUERY } from '../../include/tcop/utility.ts';
import { ACLCHECK_NOT_OWNER, ACLCHECK_OK } from '../../include/utils/acl.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { CONF_FILE_START_DEPTH } from '../../include/utils/conffiles.ts';
import { ERROR, ErrorContextCallback, WARNING } from '../../include/utils/elog.ts';
import { F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { GUC_ACTION_SAVE, PGC_SUSET, PGC_S_SESSION, PGC_USERSET } from '../../include/utils/guc.ts';
import { MaxAllocSize } from '../../include/utils/memutils.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { canonicalize_path, first_dir_separator, first_path_var_separator, get_share_path, last_dir_separator } from '../../port/path.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, alignDown, allocArray, arrAt, assignAs, cloneAs, elemAt, fieldBox, fillAs, firstOf, intPtr, makeNode, memOf, newArray, newBytes, offOf, padArray, ptrTo, readI32 } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetName, DatumGetObjectId, DatumGetPointer, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport, finallyError, tryStart } from '../../runtime/error.ts';
import { stat } from '../../runtime/io.ts';
import { errno, strcmp, strlcpy, strlen, strncmp, strpbrk, strrchr, strstr } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, palloc, pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { ferror, fread } from '../../runtime/stdio.ts';
import type { ObjectAddresses } from '../catalog/dependency.ts';
import type { DynamicFileList } from '../utils/fmgr/dfmgr.ts';
import type { Tuplestorestate } from '../utils/sort/tuplestore.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { NameData } from '../../include/c.ts';
import type { SysCacheIdentifier } from '../../include/catalog/syscache_ids.ts';
import type { QueryDesc } from '../../include/executor/execdesc.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node, ParseLoc } from '../../include/nodes/nodes.ts';
import type { AlterExtensionContentsStmt, AlterExtensionStmt, CreateExtensionStmt, DefElem, RawStmt } from '../../include/nodes/parsenodes.ts';
import type { ForBothState, ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { PlannedStmt } from '../../include/nodes/plannodes.ts';
import type { String } from '../../include/nodes/value.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { DIR, dirent } from '../../include/system.ts';
import type { DestReceiver } from '../../include/tcop/dest.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { ConfigVariable } from '../../include/utils/guc.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { FILE } from '../../runtime/stdio.ts';

/** Internal data structure to hold the results of parsing a control file */
export class ExtensionControlFile extends Struct {
  /** name of the extension */
  name: Ptr = null;
  basedir: Ptr = null;
  /** directory where control file was found */
  control_dir: Ptr = null;
  /** directory for script files */
  directory: Ptr = null;
  /** default install target version, if any */
  default_version: Ptr = null;
  module_pathname: Ptr = null;
  /** comment, if any */
  comment: Ptr = null;
  /** target schema (allowed if !relocatable) */
  schema: Ptr = null;
  /** is ALTER EXTENSION SET SCHEMA supported? */
  relocatable$v: boolean = false;
  relocatable$p: Arr<boolean> = null;
  get relocatable(): boolean { const p = this.relocatable$p; return p === null ? this.relocatable$v : p[0]; }
  set relocatable(v: boolean) { const p = this.relocatable$p; if (p === null) this.relocatable$v = v; else p[0] = v; }
  get relocatable$(): Arr<boolean> { return (this.relocatable$p ??= fieldBox(this.relocatable$v, "bool")); }
  /** must be superuser to install? */
  superuser$v: boolean = false;
  superuser$p: Arr<boolean> = null;
  get superuser(): boolean { const p = this.superuser$p; return p === null ? this.superuser$v : p[0]; }
  set superuser(v: boolean) { const p = this.superuser$p; if (p === null) this.superuser$v = v; else p[0] = v; }
  get superuser$(): Arr<boolean> { return (this.superuser$p ??= fieldBox(this.superuser$v, "bool")); }
  /** allow becoming superuser on the fly? */
  trusted$v: boolean = false;
  trusted$p: Arr<boolean> = null;
  get trusted(): boolean { const p = this.trusted$p; return p === null ? this.trusted$v : p[0]; }
  set trusted(v: boolean) { const p = this.trusted$p; if (p === null) this.trusted$v = v; else p[0] = v; }
  get trusted$(): Arr<boolean> { return (this.trusted$p ??= fieldBox(this.trusted$v, "bool")); }
  /** encoding of the script file, or -1 */
  encoding: number = 0;
  /** names of prerequisite extensions */
  requires$v: List = null;
  requires$p: Arr<List> = null;
  get requires(): List { const p = this.requires$p; return p === null ? this.requires$v : p[0]; }
  set requires(v: List) { const p = this.requires$p; if (p === null) this.requires$v = v; else p[0] = v; }
  get requires$(): Arr<List> { return (this.requires$p ??= fieldBox(this.requires$v, "ptr")); }
  no_relocate$v: List = null;
  no_relocate$p: Arr<List> = null;
  get no_relocate(): List { const p = this.no_relocate$p; return p === null ? this.no_relocate$v : p[0]; }
  set no_relocate(v: List) { const p = this.no_relocate$p; if (p === null) this.no_relocate$v = v; else p[0] = v; }
  get no_relocate$(): Arr<List> { return (this.no_relocate$p ??= fieldBox(this.no_relocate$v, "ptr")); }
  $copy(s: any): void { this.name = s.name; this.basedir = s.basedir; this.control_dir = s.control_dir; this.directory = s.directory; this.default_version = s.default_version; this.module_pathname = s.module_pathname; this.comment = s.comment; this.schema = s.schema; this.relocatable = s.relocatable; this.superuser = s.superuser; this.trusted = s.trusted; this.encoding = s.encoding; this.requires = s.requires; this.no_relocate = s.no_relocate; }
  $clear(): void { this.name = null; this.basedir = null; this.control_dir = null; this.directory = null; this.default_version = null; this.module_pathname = null; this.comment = null; this.schema = null; this.relocatable = false; this.superuser = false; this.trusted = false; this.encoding = 0; this.requires = null; this.no_relocate = null; }
  static at(p: ExtensionControlFile, i: number): ExtensionControlFile { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["name", 0, "ptr", 0], ["basedir", 8, "ptr", 0], ["control_dir", 16, "ptr", 0], ["directory", 24, "ptr", 0], ["default_version", 32, "ptr", 0], ["module_pathname", 40, "ptr", 0], ["comment", 48, "ptr", 0], ["schema", 56, "ptr", 0], ["relocatable", 64, "bool", 0], ["superuser", 65, "bool", 0], ["trusted", 66, "bool", 0], ["encoding", 68, "i32", 0], ["requires", 72, "ptr", 0], ["no_relocate", 80, "ptr", 0]];
}

/** Internal data structure for update path information */
export class ExtensionVersionInfo extends Struct {
  /** name of the starting version */
  name: Ptr = null;
  /** List of ExtensionVersionInfo's */
  reachable: List = null;
  /** does this version have an install script? */
  installable: boolean = false;
  /** is distance from start known yet? */
  distance_known: boolean = false;
  /** current worst-case distance estimate */
  distance: number = 0;
  /** current best predecessor */
  previous: ExtensionVersionInfo = null;
  $copy(s: any): void { this.name = s.name; this.reachable = s.reachable; this.installable = s.installable; this.distance_known = s.distance_known; this.distance = s.distance; this.previous = s.previous; }
  $clear(): void { this.name = null; this.reachable = null; this.installable = false; this.distance_known = false; this.distance = 0; this.previous = null; }
  static at(p: ExtensionVersionInfo, i: number): ExtensionVersionInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["name", 0, "ptr", 0], ["reachable", 8, "ptr", 0], ["installable", 16, "bool", 0], ["distance_known", 17, "bool", 0], ["distance", 20, "i32", 0], ["previous", 24, "ptr", 0]];
}

/** Information for script_error_callback() */
export class script_error_callback_arg extends Struct {
  /** entire script file contents */
  sql: Ptr = null;
  /** script file pathname */
  filename: Ptr = null;
  /** current stmt start loc, or -1 if unknown */
  stmt_location: ParseLoc = 0;
  /** length in bytes; 0 means "rest of string" */
  stmt_len: ParseLoc = 0;
  $copy(s: any): void { this.sql = s.sql; this.filename = s.filename; this.stmt_location = s.stmt_location; this.stmt_len = s.stmt_len; }
  $clear(): void { this.sql = null; this.filename = null; this.stmt_location = 0; this.stmt_len = 0; }
  static at(p: script_error_callback_arg, i: number): script_error_callback_arg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["sql", 0, "ptr", 0], ["filename", 8, "ptr", 0], ["stmt_location", 16, "i32", 0], ["stmt_len", 20, "i32", 0]];
}

/**
 * A location based on the extension_control_path GUC.
 *
 * The macro field stores the name of a macro (for example “$system”) that
 * the extension_control_path processing supports, and which can be replaced
 * by a system value stored in loc.
 *
 * For non-system paths the macro field is NULL.
 */
export class ExtensionLocation extends Struct {
  macro: Ptr = null;
  loc: Ptr = null;
  $copy(s: any): void { this.macro = s.macro; this.loc = s.loc; }
  $clear(): void { this.macro = null; this.loc = null; }
  static at(p: ExtensionLocation, i: number): ExtensionLocation { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["macro", 0, "ptr", 0], ["loc", 8, "ptr", 0]];
}

/**
 * Cache structure for get_function_sibling_type (and maybe later,
 * allied lookup functions).
 */
export class ExtensionSiblingCache extends Struct {
  /** list link */
  next: ExtensionSiblingCache = null;
  reqfuncoid: Oid = 0;
  typname: Ptr = null;
  /** is entry currently valid? */
  valid: boolean = false;
  /** cache hash of owning extension's OID */
  exthash: number = 0;
  /** OID associated with typname */
  typeoid: Oid = 0;
  $copy(s: any): void { this.next = s.next; this.reqfuncoid = s.reqfuncoid; this.typname = s.typname; this.valid = s.valid; this.exthash = s.exthash; this.typeoid = s.typeoid; }
  $clear(): void { this.next = null; this.reqfuncoid = 0; this.typname = null; this.valid = false; this.exthash = 0; this.typeoid = 0; }
  static at(p: ExtensionSiblingCache, i: number): ExtensionSiblingCache { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["next", 0, "ptr", 0], ["reqfuncoid", 8, "u32", 0], ["typname", 16, "ptr", 0], ["valid", 24, "bool", 0], ["exthash", 28, "u32", 0], ["typeoid", 32, "u32", 0]];
}

/** For error reports. */
const $c = 'extension.c';

// GUC
export let Extension_control_path: Ptr = null;
export function set_Extension_control_path(v: Ptr): Ptr { return (Extension_control_path = v); }

// Globally visible state variables
export let creating_extension: boolean = false;
export function set_creating_extension(v: boolean): boolean { return (creating_extension = v); }

export let CurrentExtensionObject: Oid = InvalidOid;
export function set_CurrentExtensionObject(v: Oid): Oid { return (CurrentExtensionObject = v); }

// Internal data structure to hold the results of parsing a control file
// name of the extension
// base directory where control and script
// files are located
// directory where control file was found
// directory for script files
// default install target version, if any
// string to substitute for
// MODULE_PATHNAME
// comment, if any
// target schema (allowed if !relocatable)
// is ALTER EXTENSION SET SCHEMA supported?
// must be superuser to install?
// allow becoming superuser on the fly?
// encoding of the script file, or -1
// names of prerequisite extensions
// names of prerequisite extensions that
// should not be relocated
// Internal data structure for update path information
// name of the starting version
// List of ExtensionVersionInfo's
// does this version have an install script?
// working state for Dijkstra's algorithm:
// is distance from start known yet?
// current worst-case distance estimate
// current best predecessor
// Information for script_error_callback()
// entire script file contents
// script file pathname
// current stmt start loc, or -1 if unknown
// length in bytes; 0 means "rest of string"
// A location based on the extension_control_path GUC.
//
// The macro field stores the name of a macro (for example “$system”) that
// the extension_control_path processing supports, and which can be replaced
// by a system value stored in loc.
//
// For non-system paths the macro field is NULL.
// Cache structure for get_function_sibling_type (and maybe later,
// allied lookup functions).
// list link
// lookup key: requesting function's OID and type name
// is entry currently valid?
// cache hash of owning extension's OID
// OID associated with typname
// Head of linked list of ExtensionSiblingCache structs
export let ext_sibling_list: ExtensionSiblingCache = null;
export function set_ext_sibling_list(v: ExtensionSiblingCache): ExtensionSiblingCache { return (ext_sibling_list = v); }

// Local functions

/**
 *  Return the extension location. If the current user doesn't have sufficient
 *  privilege, don't show the location.
 */
export function get_extension_location(loc: ExtensionLocation): Ptr {
  // We only want to show extension paths for superusers.
  if (superuser()) {
    // Return the macro value if present to avoid showing system paths.
    if (loc.macro !== null) {
      return loc.macro;
    } else {
      return loc.loc;
    }
  } else {
    // Similar to pg_stat_activity for unprivileged users
    return $("<insufficient privilege>");
  }
}

/**
 * get_extension_oid - given an extension name, look up the OID
 *
 * If missing_ok is false, throw an error if extension name not found.  If
 * true, just return InvalidOid.
 */
export function get_extension_oid(extname: Ptr, missing_ok: boolean): Oid {
  let result: Oid = 0;
  result = GetSysCacheOid(EXTENSIONNAME, 1, CStringGetDatum(extname), 0, 0, 0);
  if (result === 0 && !missing_ok) {
    throw ereport(21, $c, 239, 'get_extension_oid')(errcode(67137668), errmsg("extension \"%s\" does not exist", extname));
  }
  return result;
}

/**
 * get_extension_name - given an extension OID, look up the name
 *
 * Returns a palloc'd string, or NULL if no such extension.
 */
export function get_extension_name(ext_oid: Oid): Ptr {
  let result: Ptr = null;
  let tuple: HeapTupleData = null;
  tuple = SearchSysCache1(EXTENSIONOID, ObjectIdGetDatum(ext_oid));
  if (tuple === null) {
    return null;
  }
  result = pstrdup(FormData_pg_extension.of(GETSTRUCT(tuple)).extname.data);
  ReleaseSysCache(tuple);
  return result;
}

/**
 * get_extension_schema - given an extension OID, fetch its extnamespace
 *
 * Returns InvalidOid if no such extension.
 */
export function get_extension_schema(ext_oid: Oid): Oid {
  let result: Oid = 0;
  let tuple: HeapTupleData = null;
  tuple = SearchSysCache1(EXTENSIONOID, ObjectIdGetDatum(ext_oid));
  if (tuple === null) {
    return InvalidOid;
  }
  result = FormData_pg_extension.of(GETSTRUCT(tuple)).extnamespace;
  ReleaseSysCache(tuple);
  return result;
}

/**
 * get_function_sibling_type - find a type belonging to same extension as func
 *
 * Returns the type's OID, or InvalidOid if not found.
 *
 * This is useful in extensions, which won't have fixed object OIDs.
 * We work from the calling function's own OID, which it can get from its
 * FunctionCallInfo parameter, and look up the owning extension and thence
 * a type belonging to the same extension.
 *
 * Notice that the type is specified by name only, without a schema.
 * That's because this will typically be used by relocatable extensions
 * which can't make a-priori assumptions about which schema their objects
 * are in.  As long as the extension only defines one type of this name,
 * the answer is unique anyway.
 *
 * We might later add the ability to look up functions, operators, etc.
 *
 * This code is simply a frontend for some pg_depend lookups.  Those lookups
 * are fairly expensive, so we provide a simple cache facility.  We assume
 * that the passed typname is actually a C constant, or at least permanently
 * allocated, so that we need not copy that string.
 */
export function get_function_sibling_type(funcoid: Oid, typname: Ptr): Oid {
  let cache_entry: ExtensionSiblingCache = null;
  let extoid: Oid = 0;
  let typeoid: Oid = 0;
  // See if we have the answer cached.  Someday there may be enough callers
  // to justify a hash table, but for now, a simple linked list is fine.
  for (cache_entry = ext_sibling_list; cache_entry !== null; cache_entry = cache_entry.next) {
    if (funcoid === cache_entry.reqfuncoid && strcmp(typname, cache_entry.typname) === 0) {
      break;
    }
  }
  if (cache_entry !== null && cache_entry.valid) {
    return cache_entry.typeoid;
  }
  // Nope, so do the expensive lookups.  We do not expect failures, so we do
  // not cache negative results.
  extoid = getExtensionOfObject(ProcedureRelationId, funcoid);
  if (extoid === 0) {
    return InvalidOid;
  }
  typeoid = getExtensionType(extoid, typname);
  if (typeoid === 0) {
    return InvalidOid;
  }
  // Build, or revalidate, cache entry.
  if (cache_entry === null) {
    // Register invalidation hook if this is first entry
    if (ext_sibling_list === null) {
      CacheRegisterSyscacheCallback(EXTENSIONOID, ext_sibling_callback, 0);
    }
    // Momentarily zero the space to ensure valid flag is false
    cache_entry = new ExtensionSiblingCache();
    cache_entry.next = ext_sibling_list;
    ext_sibling_list = cache_entry;
  }
  cache_entry.reqfuncoid = funcoid;
  cache_entry.typname = typname;
  cache_entry.exthash = GetSysCacheHashValue(EXTENSIONOID, ObjectIdGetDatum(extoid), 0, 0, 0);
  cache_entry.typeoid = typeoid;
  // Mark it valid only once it's fully populated
  cache_entry.valid = true;
  return typeoid;
}

/**
 * ext_sibling_callback
 *   Syscache inval callback function for EXTENSIONOID cache
 *
 * It seems sufficient to invalidate ExtensionSiblingCache entries when
 * the owning extension's pg_extension entry is modified or deleted.
 * Neither a requesting function's OID, nor the OID of the object it's
 * looking for, could change without an extension update or drop/recreate.
 */
export function ext_sibling_callback(arg: Datum, cacheid: SysCacheIdentifier, hashvalue: number): void {
  let cache_entry: ExtensionSiblingCache = null;
  for (cache_entry = ext_sibling_list; cache_entry !== null; cache_entry = cache_entry.next) {
    if (hashvalue === 0 || cache_entry.exthash === hashvalue) {
      cache_entry.valid = false;
    }
  }
}

/** Utility functions to check validity of extension and version names */
export function check_valid_extension_name(extensionname: Ptr): void {
  const namelen: number = strlen(extensionname) | 0;
  // Disallow empty names (the parser rejects empty identifiers anyway, but
  // let's check).
  if (namelen === 0) {
    throw ereport(21, $c, 412, 'check_valid_extension_name')(errcode(50856066), errmsg("invalid extension name: \"%s\"", extensionname), errdetail("Extension names must not be empty."));
  }
  // No double dashes, since that would make script filenames ambiguous.
  if (strstr(extensionname, $("--"))) {
    throw ereport(21, $c, 421, 'check_valid_extension_name')(errcode(50856066), errmsg("invalid extension name: \"%s\"", extensionname), errdetail("Extension names must not contain \"--\"."));
  }
  // No leading or trailing dash either.  (We could probably allow this, but
  // it would require much care in filename parsing and would make filenames
  // visually if not formally ambiguous.  Since there's no real-world use
  // case, let's just forbid it.)
  if (extensionname.$m.i8[extensionname.$o] === 45 /* '-' */ || extensionname.$m.i8[extensionname.$o + (namelen - 1)] === 45 /* '-' */) {
    throw ereport(21, $c, 433, 'check_valid_extension_name')(errcode(50856066), errmsg("invalid extension name: \"%s\"", extensionname), errdetail("Extension names must not begin or end with \"-\"."));
  }
  // No directory separators either (this is sufficient to prevent ".."
  // style attacks).
  if (first_dir_separator(extensionname) !== null) {
    throw ereport(21, $c, 443, 'check_valid_extension_name')(errcode(50856066), errmsg("invalid extension name: \"%s\"", extensionname), errdetail("Extension names must not contain directory separator characters."));
  }
}

export function check_valid_version_name(versionname: Ptr): void {
  const namelen: number = strlen(versionname) | 0;
  // Disallow empty names (we could possibly allow this, but there seems
  // little point).
  if (namelen === 0) {
    throw ereport(21, $c, 459, 'check_valid_version_name')(errcode(50856066), errmsg("invalid extension version name: \"%s\"", versionname), errdetail("Version names must not be empty."));
  }
  // No double dashes, since that would make script filenames ambiguous.
  if (strstr(versionname, $("--"))) {
    throw ereport(21, $c, 468, 'check_valid_version_name')(errcode(50856066), errmsg("invalid extension version name: \"%s\"", versionname), errdetail("Version names must not contain \"--\"."));
  }
  // No leading or trailing dash either.
  if (versionname.$m.i8[versionname.$o] === 45 /* '-' */ || versionname.$m.i8[versionname.$o + (namelen - 1)] === 45 /* '-' */) {
    throw ereport(21, $c, 477, 'check_valid_version_name')(errcode(50856066), errmsg("invalid extension version name: \"%s\"", versionname), errdetail("Version names must not begin or end with \"-\"."));
  }
  // No directory separators either (this is sufficient to prevent ".."
  // style attacks).
  if (first_dir_separator(versionname) !== null) {
    throw ereport(21, $c, 487, 'check_valid_version_name')(errcode(50856066), errmsg("invalid extension version name: \"%s\"", versionname), errdetail("Version names must not contain directory separator characters."));
  }
}

/** Utility functions to handle extension-related path names */
export function is_extension_control_filename(filename: Ptr): boolean {
  const extension: Ptr = strrchr(filename, 46 /* '.' */);
  return extension !== null && strcmp(extension, $(".control")) === 0;
}

export function is_extension_script_filename(filename: Ptr): boolean {
  const extension: Ptr = strrchr(filename, 46 /* '.' */);
  return extension !== null && strcmp(extension, $(".sql")) === 0;
}

/** Return a list of directories declared in the extension_control_path GUC. */
export function get_extension_control_directories(): List {
  let $tmp: Ptr;
  let system_dir: Ptr = null;
  let ecp$: Mem = null, ecp = 0;
  let paths: List = null;
  const sharepath = newBytes(1024);
  get_share_path(my_exec_path, sharepath);
  system_dir = psprintf("%s/extension", sharepath);
  if (strlen(Extension_control_path) === 0) {
    const location: ExtensionLocation = new ExtensionLocation();
    location.macro = pstrdup($("$system"));
    location.loc = system_dir;
    paths = lappend(paths, location);
  } else {
    // Duplicate the string so we can modify it
    ecp$ = memOf($tmp = pstrdup(Extension_control_path)), ecp = offOf($tmp);
    for (;;) {
      let len: number = 0;
      let mangled: Ptr = null;
      let piece: Ptr = first_path_var_separator(ptrTo(ecp$, ecp));
      const location: ExtensionLocation = new ExtensionLocation();
      // Get the length of the next path on ecp
      if (piece === null) {
        len = strlen(ptrTo(ecp$, ecp)) | 0;
      } else {
        len = piece.$o - ecp | 0;
      }
      // Copy the next path found on ecp
      piece = palloc(len + 1);
      strlcpy(piece, ptrTo(ecp$, ecp), len + 1);
      // Substitute the path macro if needed or append "extension"
      // suffix if it is a custom extension control path.
      if (strcmp(piece, $("$system")) === 0) {
        location.macro = pstrdup(piece);
        mangled = substitute_path_macro(piece, $("$system"), system_dir);
      } else {
        location.macro = null;
        mangled = psprintf("%s/extension", piece);
      }
      pfree(piece);
      // Canonicalize the path based on the OS and add to the list
      canonicalize_path(mangled);
      location.loc = mangled;
      paths = lappend(paths, location);
      // Break if ecp is empty or move to the next path on ecp
      if (ecp$.i8[ecp + len] === 0 /* \x0 */) {
        break;
      } else {
        ecp += len + 1;
      }
    }
  }
  return paths;
}

/**
 * Find control file for extension with name in control->name, looking in
 * available paths.  Return the full file name, or NULL if not found.
 * If found, the directory is recorded in control->control_dir.
 */
export function find_extension_control_filename(control: ExtensionControlFile): Ptr {
  let basename: Ptr = null;
  let result: Ptr = null;
  let paths: List = null;
  basename = psprintf("%s.control", control.name);
  paths = get_extension_control_directories();
  result = find_in_paths(basename, paths);
  if (result) {
    let p: Ptr = null;
    p = strrchr(result, 47 /* \x2f */);
    control.control_dir = pnstrdup(result, p.$o - result.$o);
  }
  return result;
}

export function get_extension_script_directory(control: ExtensionControlFile): Ptr {
  // The directory parameter can be omitted, absolute, or relative to the
  // installation's base directory, which can be the sharedir or a custom
  // path that was set via extension_control_path. It depends on where the
  // .control file was found.
  if (control.directory === null) {
    return pstrdup(control.control_dir);
  }
  if (control.directory.$i8(0) === 47 /* \x2f */) {
    return pstrdup(control.directory);
  }
  return psprintf("%s/%s", control.basedir, control.directory);
}

export function get_extension_aux_control_filename(control: ExtensionControlFile, version: Ptr): Ptr {
  let result: Ptr = null;
  let scriptdir: Ptr = null;
  scriptdir = get_extension_script_directory(control);
  result = palloc(MAXPGPATH);
  pg_snprintf(result, MAXPGPATH, "%s/%s--%s.control", scriptdir, control.name, version);
  pfree(scriptdir);
  return result;
}

export function get_extension_script_filename(control: ExtensionControlFile, from_version: Ptr, version: Ptr): Ptr {
  let result: Ptr = null;
  let scriptdir: Ptr = null;
  scriptdir = get_extension_script_directory(control);
  result = palloc(MAXPGPATH);
  if (from_version) {
    pg_snprintf(result, MAXPGPATH, "%s/%s--%s--%s.sql", scriptdir, control.name, from_version, version);
  } else {
    pg_snprintf(result, MAXPGPATH, "%s/%s--%s.sql", scriptdir, control.name, version);
  }
  pfree(scriptdir);
  return result;
}

/**
 * Parse contents of primary or auxiliary control file, and fill in
 * fields of *control.  We parse primary file if version == NULL,
 * else the optional auxiliary file for that version.
 *
 * If control->control_dir is not NULL, use that to read and parse the
 * control file, otherwise search for the file in extension_control_path.
 *
 * Control files are supposed to be very short, half a dozen lines,
 * so we don't worry about memory allocation risks here.  Also we don't
 * worry about what encoding it's in; all values are expected to be ASCII.
 */
export function parse_extension_control_file(control: ExtensionControlFile, version: Ptr): void {
  let filename: Ptr = null;
  let file: FILE = null;
  let item: ConfigVariable = null;
  const head = [null] as Arr<ConfigVariable>;
  const tail = [null] as Arr<ConfigVariable>;
  // Locate the file to read.  Auxiliary files are optional.
  if (version) {
    filename = get_extension_aux_control_filename(control, version);
  } else {
    // If control_dir is already set, use it, else do a path search.
    if (control.control_dir) {
      filename = psprintf("%s/%s.control", control.control_dir, control.name);
    } else {
      filename = find_extension_control_filename(control);
    }
  }
  if (filename === null) {
    throw ereport(21, $c, 724, 'parse_extension_control_file')(errcode(1088), errmsg("extension \"%s\" is not available", control.name), errhint("The extension must first be installed on the system where PostgreSQL is running."));
  }
  // Assert that the control_dir ends with /extension
  control.basedir = pnstrdup(control.control_dir, strlen(control.control_dir) - strlen($("/extension")));
  if ((file = AllocateFile(filename, $("r"))) === null) {
    // no complaint for missing auxiliary file
    if (errno === ENOENT && version !== null) {
      pfree(filename);
      return;
    }
    throw ereport(21, $c, 747, 'parse_extension_control_file')(errcode_for_file_access(), errmsg("could not open extension control file \"%s\": %m", filename));
  }
  // Parse the file content, using GUC's file parsing code.  We need not
  // check the return value since any errors will be thrown at ERROR level.
  ParseConfigFp(file, filename, CONF_FILE_START_DEPTH, ERROR, head, tail);
  FreeFile(file);
  // Convert the ConfigVariable list into ExtensionControlFile entries.
  for (item = head[0]; item !== null; item = item.next) {
    if (strcmp(item.name, $("directory")) === 0) {
      if (version) {
        throw ereport(21, $c, 770, 'parse_extension_control_file')(errcode(16801924), errmsg("parameter \"%s\" cannot be set in a secondary extension control file", item.name));
      }
      control.directory = pstrdup(item.value);
    } else if (strcmp(item.name, $("default_version")) === 0) {
      if (version) {
        throw ereport(21, $c, 780, 'parse_extension_control_file')(errcode(16801924), errmsg("parameter \"%s\" cannot be set in a secondary extension control file", item.name));
      }
      control.default_version = pstrdup(item.value);
    } else if (strcmp(item.name, $("module_pathname")) === 0) {
      control.module_pathname = pstrdup(item.value);
    } else if (strcmp(item.name, $("comment")) === 0) {
      control.comment = pstrdup(item.value);
    } else if (strcmp(item.name, $("schema")) === 0) {
      control.schema = pstrdup(item.value);
    } else if (strcmp(item.name, $("relocatable")) === 0) {
      if (!parse_bool(item.value, control.relocatable$)) {
        throw ereport(21, $c, 802, 'parse_extension_control_file')(errcode(50856066), errmsg("parameter \"%s\" requires a Boolean value", item.name));
      }
    } else if (strcmp(item.name, $("superuser")) === 0) {
      if (!parse_bool(item.value, control.superuser$)) {
        throw ereport(21, $c, 810, 'parse_extension_control_file')(errcode(50856066), errmsg("parameter \"%s\" requires a Boolean value", item.name));
      }
    } else if (strcmp(item.name, $("trusted")) === 0) {
      if (!parse_bool(item.value, control.trusted$)) {
        throw ereport(21, $c, 818, 'parse_extension_control_file')(errcode(50856066), errmsg("parameter \"%s\" requires a Boolean value", item.name));
      }
    } else if (strcmp(item.name, $("encoding")) === 0) {
      control.encoding = pg_valid_server_encoding_private(item.value);
      if (control.encoding < 0) {
        throw ereport(21, $c, 827, 'parse_extension_control_file')(errcode(67137668), errmsg("\"%s\" is not a valid encoding name", item.value));
      }
    } else if (strcmp(item.name, $("requires")) === 0) {
      // Need a modifiable copy of string
      const rawnames: Ptr = pstrdup(item.value);
      // Parse string into list of identifiers
      if (!SplitIdentifierString(rawnames, 44 /* ',' */, control.requires$)) {
        // syntax error in name list
        throw ereport(21, $c, 841, 'parse_extension_control_file')(errcode(50856066), errmsg("parameter \"%s\" must be a list of extension names", item.name));
      }
    } else if (strcmp(item.name, $("no_relocate")) === 0) {
      // Need a modifiable copy of string
      const rawnames: Ptr = pstrdup(item.value);
      // Parse string into list of identifiers
      if (!SplitIdentifierString(rawnames, 44 /* ',' */, control.no_relocate$)) {
        // syntax error in name list
        throw ereport(21, $c, 856, 'parse_extension_control_file')(errcode(50856066), errmsg("parameter \"%s\" must be a list of extension names", item.name));
      }
    } else {
      throw ereport(21, $c, 863, 'parse_extension_control_file')(errcode(16801924), errmsg("unrecognized parameter \"%s\" in file \"%s\"", item.name, filename));
    }
  }
  FreeConfigVariables(head[0]);
  if (control.relocatable && control.schema !== null) {
    throw ereport(21, $c, 872, 'parse_extension_control_file')(errcode(16801924), errmsg("parameter \"schema\" cannot be specified when \"relocatable\" is true"));
  }
  pfree(filename);
}

/** Read the primary control file for the specified extension. */
export function read_extension_control_file(extname: Ptr): ExtensionControlFile {
  const control: ExtensionControlFile = new_ExtensionControlFile(extname);
  // Parse the primary control file.
  parse_extension_control_file(control, null);
  return control;
}

/**
 * Read the auxiliary control file for the specified extension and version.
 *
 * Returns a new modified ExtensionControlFile struct; the original struct
 * (reflecting just the primary control file) is not modified.
 */
export function read_extension_aux_control_file(pcontrol: ExtensionControlFile, version: Ptr): ExtensionControlFile {
  let acontrol: ExtensionControlFile = null;
  // Flat-copy the struct.  Pointer fields share values with original.
  acontrol = new ExtensionControlFile();
  acontrol.$set(pcontrol);
  // Parse the auxiliary control file, overwriting struct fields
  parse_extension_control_file(acontrol, version);
  return acontrol;
}

/** Read an SQL script file into a string, and convert to database encoding */
export function read_extension_script_file(control: ExtensionControlFile, filename: Ptr): Ptr {
  let src_encoding: number = 0;
  let src_str: Ptr = null;
  let dest_str: Ptr = null;
  const len = [0];
  src_str = read_whole_file(filename, len);
  // use database encoding if not given
  if (control.encoding < 0) {
    src_encoding = GetDatabaseEncoding();
  } else {
    src_encoding = control.encoding;
  }
  // make sure that source string is valid in the expected encoding
  pg_verify_mbstr(src_encoding, src_str, len[0], false);
  // Convert the encoding to the database encoding. read_whole_file
  // null-terminated the string, so if no conversion happens the string is
  // valid as is.
  dest_str = pg_any_to_server(src_str, len[0], src_encoding);
  return dest_str;
}

/** error context callback for failures in script-file execution */
export function script_error_callback(arg: any): void {
  let $tmp: Ptr;
  const callback_arg: script_error_callback_arg = arg;
  let query$: Mem = memOf($tmp = callback_arg.sql), query = offOf($tmp);
  const location = [callback_arg.stmt_location];
  const len = [callback_arg.stmt_len];
  let syntaxerrposition: number = 0;
  let lastslash$: Mem = null, lastslash = 0;
  // If there is a syntax error position, convert to internal syntax error;
  // otherwise report the current query as an item of context stack.
  //
  // Note: we'll provide no context except the filename if there's neither
  // an error position nor any known current query.  That shouldn't happen
  // though: all errors reported during raw parsing should come with an
  // error position.
  syntaxerrposition = geterrposition();
  if (syntaxerrposition > 0) {
    // If we do not know the bounds of the current statement (as would
    // happen for an error occurring during initial raw parsing), we have
    // to use a heuristic to decide how much of the script to show.  We'll
    // also use the heuristic in the unlikely case that syntaxerrposition
    // is outside what we think the statement bounds are.
    if (location[0] < 0 || syntaxerrposition < location[0] || len[0] > 0 && syntaxerrposition > location[0] + len[0]) {
      // Our heuristic is pretty simple: look for semicolon-newline
      // sequences, and break at the last one strictly before
      // syntaxerrposition and the first one strictly after.  It's
      // certainly possible to fool this with semicolon-newline embedded
      // in a string literal, but it seems better to do this than to
      // show the entire extension script.
      //
      // Notice we cope with Windows-style newlines (\r\n) regardless of
      // platform.  This is because there might be such newlines in
      // script files on other platforms.
      const slen: number = strlen(ptrTo(query$, query)) | 0;
      location[0] = len[0] = 0;
      for (let loc: number = 0; loc < slen; loc++) {
        if (query$.i8[query + loc] !== 59 /* ';' */) {
          continue;
        }
        if (query$.i8[query + (loc + 1)] === 13 /* \xd */) {
          loc++;
        }
        if (query$.i8[query + (loc + 1)] === 10 /* \xa */) {
          const bkpt: number = loc + 2;
          if (bkpt < syntaxerrposition) {
            location[0] = bkpt;
          } else if (bkpt > syntaxerrposition) {
            len[0] = bkpt - location[0];
            break;
            // no need to keep searching
          }
        }
      }
    }
    // Trim leading/trailing whitespace, for consistency
    query$ = memOf($tmp = CleanQuerytext(ptrTo(query$, query), location, len)), query = offOf($tmp);
    // Adjust syntaxerrposition.  It shouldn't be pointing into the
    // whitespace we just trimmed, but cope if it is.
    syntaxerrposition -= location[0];
    if (syntaxerrposition < 0) {
      syntaxerrposition = 0;
    } else if (syntaxerrposition > len[0]) {
      syntaxerrposition = len[0];
    }
    // And report.
    errposition(0);
    internalerrposition(syntaxerrposition);
    internalerrquery(pnstrdup(ptrTo(query$, query), len[0]));
  } else if (location[0] >= 0) {
    // Since no syntax cursor will be shown, it's okay and helpful to trim
    // the reported query string to just the current statement.
    query$ = memOf($tmp = CleanQuerytext(ptrTo(query$, query), location, len)), query = offOf($tmp);
    errcontext_msg("SQL statement \"%.*s\"", len[0], ptrTo(query$, query));
  }
  // Trim the reported file name to remove the path.  We know that
  // get_extension_script_filename() inserted a '/', regardless of whether
  // we're on Windows.
  lastslash$ = memOf($tmp = strrchr(callback_arg.filename, 47 /* \x2f */)), lastslash = offOf($tmp);
  if (lastslash$ !== null) {
    lastslash++;
  } else {
    lastslash$ = memOf($tmp = callback_arg.filename), lastslash = offOf($tmp); // shouldn't happen, but cope
  }
  // If we have a location (which, as said above, we really always should)
  // then report a line number to aid in localizing problems in big scripts.
  if (location[0] >= 0) {
    let linenumber: number = 1;
    for (query$ = memOf($tmp = callback_arg.sql), query = offOf($tmp); query$.i8[query]; ptrTo(query$, query++)) {
      if (--location[0] < 0) {
        break;
      }
      if (query$.i8[query] === 10 /* \xa */) {
        linenumber++;
      }
    }
    errcontext_msg("extension script file \"%s\", near line %d", ptrTo(lastslash$, lastslash), linenumber);
  } else {
    errcontext_msg("extension script file \"%s\"", ptrTo(lastslash$, lastslash));
  }
}

/**
 * Execute given SQL string.
 *
 * The filename the string came from is also provided, for error reporting.
 *
 * Note: it's tempting to just use SPI to execute the string, but that does
 * not work very well.  The really serious problem is that SPI will parse,
 * analyze, and plan the whole string before executing any of it; of course
 * this fails if there are any plannable statements referring to objects
 * created earlier in the script.  A lesser annoyance is that SPI insists
 * on printing the whole string as errcontext in case of any error, and that
 * could be very long.
 */
export function execute_sql_string(sql: Ptr, filename: Ptr): void {
  let raw_parsetree_list: List = null;
  let dest: DestReceiver = null;
  let lc1: ListCell = null;
  const callback_arg = new script_error_callback_arg();
  // Setup error traceback support for ereport().
  callback_arg.sql = sql;
  callback_arg.filename = filename;
  callback_arg.stmt_location = -1;
  callback_arg.stmt_len = -1;
  const scripterrcontext = new ErrorContextCallback();
  scripterrcontext.callback = script_error_callback;
  scripterrcontext.arg = callback_arg;
  scripterrcontext.previous = error_context_stack;
  set_error_context_stack(scripterrcontext);
  // Parse the SQL string into a list of raw parse trees.
  raw_parsetree_list = pg_parse_query(sql);
  // All output from SELECTs goes to the bit bucket
  dest = CreateDestReceiver(DestNone);
  // Do parse analysis, rule rewrite, planning, and execution for each raw
  // parsetree.  We must fully execute each query before beginning parse
  // analysis on the next one, since there may be interdependencies.
  for (let lc1__state = { l: raw_parsetree_list, i: 0 } as ForEachState; lc1__state.l !== null && lc1__state.i < lc1__state.l.length ? (lc1 = ListCell.at(lc1__state.l.elements, lc1__state.i), 1) : (lc1 = null, 0); lc1__state.i++) {
    const parsetree: RawStmt = lc1.ptr_value;
    let per_parsetree_context: MemoryContextData = null;
    let oldcontext: MemoryContextData = null;
    let stmt_list: List = null;
    let lc2: ListCell = null;
    // Report location of this query for error context callback
    callback_arg.stmt_location = parsetree.stmt_location;
    callback_arg.stmt_len = parsetree.stmt_len;
    // We do the work for each parsetree in a short-lived context, to
    // limit the memory used when there are many commands in the string.
    per_parsetree_context = AllocSetContextCreateInternal(CurrentMemoryContext, $("execute_sql_string per-statement context"), 0, 8192, 8388608);
    oldcontext = MemoryContextSwitchTo(per_parsetree_context);
    // Be sure parser can see any DDL done so far
    CommandCounterIncrement();
    stmt_list = pg_analyze_and_rewrite_fixedparams(parsetree, sql, null, 0, null);
    stmt_list = pg_plan_queries(stmt_list, sql, CURSOR_OPT_PARALLEL_OK, null);
    for (let lc2__state = { l: stmt_list, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const stmt: PlannedStmt = lc2.ptr_value;
      CommandCounterIncrement();
      PushActiveSnapshot(GetTransactionSnapshot());
      if (stmt.utilityStmt === null) {
        let qdesc: QueryDesc = null;
        qdesc = CreateQueryDesc(stmt, sql, GetActiveSnapshot(), null, dest, null, null, 0);
        ExecutorStart(qdesc, 0);
        ExecutorRun(qdesc, ForwardScanDirection, 0n);
        ExecutorFinish(qdesc);
        ExecutorEnd(qdesc);
        FreeQueryDesc(qdesc);
      } else {
        if (stmt.utilityStmt.type === T_TransactionStmt) {
          throw ereport(21, $c, 1193, 'execute_sql_string')(errcode(1088), errmsg("transaction control statements are not allowed within an extension script"));
        }
        ProcessUtility(stmt, sql, false, PROCESS_UTILITY_QUERY, null, null, dest, null);
      }
      PopActiveSnapshot();
    }
    // Clean up per-parsetree context.
    MemoryContextSwitchTo(oldcontext);
    MemoryContextDelete(per_parsetree_context);
  }
  set_error_context_stack(scripterrcontext.previous);
  // Be sure to advance the command counter after the last script command
  CommandCounterIncrement();
}

/**
 * Policy function: is the given extension trusted for installation by a
 * non-superuser?
 *
 * (Update the errhint logic below if you change this.)
 */
export function extension_is_trusted(control: ExtensionControlFile): boolean {
  let aclresult: AclResult = 0;
  // Never trust unless extension's control file says it's okay
  if (!control.trusted) {
    return false;
  }
  // Allow if user has CREATE privilege on current database
  aclresult = object_aclcheck(DatabaseRelationId, MyDatabaseId, GetUserId(), 512n);
  if (aclresult === ACLCHECK_OK) {
    return true;
  }
  return false;
}

/**
 * Block operations that would put a temporary-table namespace (defined per
 * isAnyTempNamespace()) in search_path.  Extension scripts assume they can
 * create a function and find it via search_path, but creating in a temp
 * namespace stifles that.
 *
 * Block operations that would otherwise put "$user" in search_path as though
 * that resolved to the schema having nspname='$user'.  More generally, block
 * any name that is special to the search_path interpreter.  Checking
 * "pg_"-prefixed special names is not obligatory, because such schemas won't
 * exist without allow_system_table_mods intervention.
 */
export function extension_search_path_element_check(name: Ptr): void {
  if (strncmp(name, $("pg_temp_"), 8) === 0 || strncmp(name, $("pg_toast_temp_"), 14) === 0 || strcmp(name, $("pg_temp")) === 0 || strcmp(name, $("$user")) === 0) {
    throw ereport(21, $c, 1274, 'extension_search_path_element_check')(errcode(151818372), errmsg("unacceptable extension schema name \"%s\"", name));
  }
}

/**
 * Check that a name is safe to substitute into an extension script.
 *
 * We filter each substitution through quote_identifier(), but names
 * containing quote characters, comment delimiters, or substitution tokens
 * could still achieve SQL injection.  To avoid a security snare for
 * extension authors, error on substitution for names containing these.
 * extname is the extension whose schema name is being substituted, or NULL
 * when substituting the owner name.
 */
export function check_substitution_name(name: Ptr, extname: Ptr): void {
  const quoting_relevant_chars: Ptr = $("\"$'\\");
  if (strpbrk(name, quoting_relevant_chars) !== null) {
    if (extname !== null) {
      throw ereport(21, $c, 1298, 'check_substitution_name')(errcode(33685634), errmsg("invalid character in extension \"%s\" schema: must not contain any of \"%s\"", extname, quoting_relevant_chars));
    } else {
      throw ereport(21, $c, 1303, 'check_substitution_name')(errcode(33685634), errmsg("invalid character in extension owner: must not contain any of \"%s\"", quoting_relevant_chars));
    }
  }
  if (strpbrk(name, $("\n\r")) !== null || strstr(name, $("--")) !== null || strstr(name, $("/*")) !== null || strstr(name, $("*/")) !== null) {
    if (extname !== null) {
      throw ereport(21, $c, 1315, 'check_substitution_name')(errcode(33685634), errmsg("invalid string in extension \"%s\" schema: must not contain newline, carriage return, \"--\", \"/*\", or \"*/\"", extname));
    } else {
      throw ereport(21, $c, 1320, 'check_substitution_name')(errcode(33685634), errmsg("invalid string in extension owner: must not contain newline, carriage return, \"--\", \"/*\", or \"*/\""));
    }
  }
  if (strstr(name, $("@extowner@")) !== null || strstr(name, $("@extschema")) !== null || strstr(name, $("MODULE_PATHNAME")) !== null) {
    if (extname !== null) {
      throw ereport(21, $c, 1330, 'check_substitution_name')(errcode(33685634), errmsg("invalid string in extension \"%s\" schema: must not contain \"@extowner@\", \"@extschema\", or \"MODULE_PATHNAME\"", extname));
    } else {
      throw ereport(21, $c, 1335, 'check_substitution_name')(errcode(33685634), errmsg("invalid string in extension owner: must not contain \"@extowner@\", \"@extschema\", or \"MODULE_PATHNAME\""));
    }
  }
}

/**
 * Execute the appropriate script file for installing or updating the extension
 *
 * If from_version isn't NULL, it's an update
 *
 * Note: requiredSchemas must be one-for-one with the control->requires list
 */
export function execute_extension_script(extensionOid: Oid, control: ExtensionControlFile, from_version: Ptr, version: Ptr, requiredSchemas: List, schemaOid: Oid, schemaName: Ptr): void {
  let switch_to_superuser: boolean = false;
  let filename: Ptr = null;
  const save_userid = [0];
  const save_sec_context = [0];
  let save_nestlevel: number = 0;
  let lc: ListCell = null;
  let lc2: ListCell = null;
  // Enforce superuser-ness if appropriate.  We postpone these checks until
  // here so that the control flags are correctly associated with the right
  // script(s) if they happen to be set in secondary control files.
  if (control.superuser && !superuser()) {
    if (extension_is_trusted(control)) {
      switch_to_superuser = true;
    } else if (from_version === null) {
      throw ereport(21, $c, 1375, 'execute_extension_script')(errcode(16797828), errmsg("permission denied to create extension \"%s\"", control.name), control.trusted ? errhint("Must have CREATE privilege on current database to create this extension.") : errhint("Must be superuser to create this extension."));
    } else {
      throw ereport(21, $c, 1383, 'execute_extension_script')(errcode(16797828), errmsg("permission denied to update extension \"%s\"", control.name), control.trusted ? errhint("Must have CREATE privilege on current database to update this extension.") : errhint("Must be superuser to update this extension."));
    }
  }
  filename = get_extension_script_filename(control, from_version, version);
  if (from_version === null) {
    elog(14, $c, 1395, 'execute_extension_script')?.("executing extension script for \"%s\" version '%s'", control.name, version);
  } else {
    elog(14, $c, 1397, 'execute_extension_script')?.("executing extension script for \"%s\" update from version '%s' to '%s'", control.name, from_version, version);
  }
  // If installing a trusted extension on behalf of a non-superuser, become
  // the bootstrap superuser.  (This switch will be cleaned up automatically
  // if the transaction aborts, as will the GUC changes below.)
  if (switch_to_superuser) {
    GetUserIdAndSecContext(save_userid, save_sec_context);
    SetUserIdAndSecContext(BOOTSTRAP_SUPERUSERID, save_sec_context[0] | SECURITY_LOCAL_USERID_CHANGE);
  }
  // Force client_min_messages and log_min_messages to be at least WARNING,
  // so that we won't spam the user with useless NOTICE messages from common
  // script actions like creating shell types.
  //
  // We use the equivalent of a function SET option to allow the setting to
  // persist for exactly the duration of the script execution.  guc.c also
  // takes care of undoing the setting on error.
  //
  // log_min_messages can't be set by ordinary users, so for that one we
  // pretend to be superuser.
  save_nestlevel = NewGUCNestLevel();
  if (client_min_messages < WARNING) {
    set_config_option($("client_min_messages"), $("warning"), PGC_USERSET, PGC_S_SESSION, GUC_ACTION_SAVE, true, 0, false);
  }
  if (log_min_messages[MyBackendType] < WARNING) {
    set_config_option_ext($("log_min_messages"), $("warning"), PGC_SUSET, PGC_S_SESSION, BOOTSTRAP_SUPERUSERID, GUC_ACTION_SAVE, true, 0, false);
  }
  // Similarly disable check_function_bodies, to ensure that SQL functions
  // won't be parsed during creation.
  if (check_function_bodies) {
    set_config_option($("check_function_bodies"), $("off"), PGC_USERSET, PGC_S_SESSION, GUC_ACTION_SAVE, true, 0, false);
  }
  // Set up the search path to have the target schema first, making it be
  // the default creation target namespace.  Then add the schemas of any
  // prerequisite extensions, unless they are in pg_catalog which would be
  // searched anyway.  (Listing pg_catalog explicitly in a non-first
  // position would be bad for security.)  Finally add pg_temp to ensure
  // that temp objects can't take precedence over others.
  //
  // For trusted extensions, this relies crucially on running inside the
  // userid switch to superuser.  Otherwise, a schema permission check could
  // cause a schema to silently drop out of the search_path.  For an object
  // the script intended to find in that schema, the script could then find
  // attacker-controlled substitutes later in this search_path.
  //
  // This is an exception to the usual <sect1 id="perm-functions"> standard,
  // "Remove from search_path any schemas that permit untrusted users to
  // create objects."  These schemas may have any owner and any ACL.  To
  // make that safe, assure a lock on each schema, and expect scripts to
  // follow <sect2 id="extend-extensions-security">.  Without the lock,
  // concurrent ALTER SCHEMA extschema RENAME could cause commands in the
  // script to reach the wrong objects.
  const pathbuf = new StringInfoData();
  initStringInfo(pathbuf);
  extension_search_path_element_check(schemaName);
  appendStringInfoString(pathbuf, quote_identifier(schemaName));
  for (let lc__state = { l: requiredSchemas, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const reqschema: Oid = lc.oid_value;
    let reqname: Ptr = null;
    reqname = get_namespace_name(reqschema);
    // While it can't happen apart from catalog corruption, schema lookup
    // failure must be a hard failure.  Suppose we just ignored missing
    // schemas.  For an object the script intended to find in the schema,
    // the script could then find attacker-controlled substitutes later in
    // this search_path.
    if (reqname === null) {
      throw elog(21, $c, 1486, 'execute_extension_script')("cache lookup failed for schema %u", reqschema);
    }
    extension_search_path_element_check(reqname);
    if (strcmp(reqname, $("pg_catalog")) !== 0) {
      appendStringInfo(pathbuf, ", %s", quote_identifier(reqname));
    }
  }
  appendStringInfoString(pathbuf, $(", pg_temp"));
  set_config_option($("search_path"), pathbuf.data, PGC_USERSET, PGC_S_SESSION, GUC_ACTION_SAVE, true, 0, false);
  // Set creating_extension and related variables so that
  // recordDependencyOnCurrentExtension and other functions do the right
  // things.  On failure, ensure we reset these variables.
  creating_extension = true;
  CurrentExtensionObject = extensionOid;
  const $ctx1 = tryStart();
  try {
    {
      let c_sql: Ptr = read_extension_script_file(control, filename);
      let t_sql: Datum = 0;
      // We use various functions that want to operate on text datums
      t_sql = cstring_to_text(c_sql) ?? 0;
      // Reduce any lines beginning with "\echo" to empty.  This allows
      // scripts to contain messages telling people not to run them via
      // psql, which has been found to be necessary due to old habits.
      t_sql = DirectFunctionCall4Coll(textregexreplace, C_COLLATION_OID, t_sql, cstring_to_text($("^\\\\echo.*$")) ?? 0, cstring_to_text($("")) ?? 0, cstring_to_text($("ng")) ?? 0);
      // If the script uses @extowner@, substitute the calling username.
      if (strstr(c_sql, $("@extowner@"))) {
        const uid: Oid = switch_to_superuser ? save_userid[0] : GetUserId();
        const userName: Ptr = GetUserNameFromId(uid, false);
        const qUserName: Ptr = quote_identifier(userName);
        t_sql = DirectFunctionCall3Coll(replace_text, C_COLLATION_OID, t_sql, cstring_to_text($("@extowner@")) ?? 0, cstring_to_text(qUserName) ?? 0);
        check_substitution_name(userName, null);
      }
      // If it's not relocatable, substitute the target schema name for
      // occurrences of @extschema@.
      //
      // For a relocatable extension, we needn't do this.  There cannot be
      // any need for @extschema@, else it wouldn't be relocatable.
      if (!control.relocatable) {
        const old: Datum = t_sql;
        const qSchemaName: Ptr = quote_identifier(schemaName);
        t_sql = DirectFunctionCall3Coll(replace_text, C_COLLATION_OID, t_sql, cstring_to_text($("@extschema@")) ?? 0, cstring_to_text(qSchemaName) ?? 0);
        if (t_sql !== old) {
          check_substitution_name(schemaName, control.name);
        }
      }
      // Likewise, substitute required extensions' schema names for
      // occurrences of @extschema:extension_name@.
      for (let lc__state = { l1: control.requires, l2: requiredSchemas, i: 0 } as ForBothState; (lc = lc__state.l1 !== null && lc__state.i < lc__state.l1.length ? ListCell.at(lc__state.l1.elements, lc__state.i) : null, lc2 = lc__state.l2 !== null && lc__state.i < lc__state.l2.length ? ListCell.at(lc__state.l2.elements, lc__state.i) : null, lc !== null && lc2 !== null); lc__state.i++) {
        const old: Datum = t_sql;
        const reqextname: Ptr = lc.ptr_value;
        const reqschema: Oid = lc2.oid_value;
        const schemaName: Ptr = get_namespace_name(reqschema);
        const qSchemaName: Ptr = quote_identifier(schemaName);
        let repltoken: Ptr = null;
        repltoken = psprintf("@extschema:%s@", reqextname);
        t_sql = DirectFunctionCall3Coll(replace_text, C_COLLATION_OID, t_sql, cstring_to_text(repltoken) ?? 0, cstring_to_text(qSchemaName) ?? 0);
        if (t_sql !== old) {
          check_substitution_name(schemaName, reqextname);
        }
      }
      // If module_pathname was set in the control file, substitute its
      // value for occurrences of MODULE_PATHNAME.
      if (control.module_pathname) {
        t_sql = DirectFunctionCall3Coll(replace_text, C_COLLATION_OID, t_sql, cstring_to_text($("MODULE_PATHNAME")) ?? 0, cstring_to_text(control.module_pathname) ?? 0);
      }
      // And now back to C string
      c_sql = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(t_sql)));
      execute_sql_string(c_sql, filename);
    }
  } finally {
    finallyError($ctx1);
    {
      creating_extension = false;
      CurrentExtensionObject = InvalidOid;
    }
  }
  // Restore the GUC variables we set above.
  AtEOXact_GUC(true, save_nestlevel);
  // Restore authentication state if needed.
  if (switch_to_superuser) {
    SetUserIdAndSecContext(save_userid[0], save_sec_context[0]);
  }
}

/**
 * Find or create an ExtensionVersionInfo for the specified version name
 *
 * Currently, we just use a List of the ExtensionVersionInfo's.  Searching
 * for them therefore uses about O(N^2) time when there are N versions of
 * the extension.  We could change the data structure to a hash table if
 * this ever becomes a bottleneck.
 */
export function get_ext_ver_info(versionname: Ptr, evi_list: Arr<List>): ExtensionVersionInfo {
  let evi: ExtensionVersionInfo = null;
  let lc: ListCell = null;
  for (let lc__state = { l: evi_list[0], i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    evi = lc.ptr_value;
    if (strcmp(evi.name, versionname) === 0) {
      return evi;
    }
  }
  evi = new ExtensionVersionInfo();
  evi.name = pstrdup(versionname);
  evi.reachable = null;
  evi.installable = false;
  // initialize for later application of Dijkstra's algorithm
  evi.distance_known = false;
  evi.distance = INT_MAX;
  evi.previous = null;
  evi_list[0] = lappend(evi_list[0], evi);
  return evi;
}

/**
 * Locate the nearest unprocessed ExtensionVersionInfo
 *
 * This part of the algorithm is also about O(N^2).  A priority queue would
 * make it much faster, but for now there's no need.
 */
export function get_nearest_unprocessed_vertex(evi_list: List): ExtensionVersionInfo {
  let evi: ExtensionVersionInfo = null;
  let lc: ListCell = null;
  for (let lc__state = { l: evi_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const evi2: ExtensionVersionInfo = lc.ptr_value;
    // only vertices whose distance is still uncertain are candidates
    if (evi2.distance_known) {
      continue;
    }
    // remember the closest such vertex
    if (evi === null || evi.distance > evi2.distance) {
      evi = evi2;
    }
  }
  return evi;
}

/**
 * Obtain information about the set of update scripts available for the
 * specified extension.  The result is a List of ExtensionVersionInfo
 * structs, each with a subsidiary list of the ExtensionVersionInfos for
 * the versions that can be reached in one step from that version.
 */
export function get_ext_ver_list(control: ExtensionControlFile): List {
  let $tmp: Ptr;
  const evi_list = [null] as Arr<List>;
  const extnamelen: number = strlen(control.name) | 0;
  let location: Ptr = null;
  let dir: DIR = null;
  let de: dirent = null;
  location = get_extension_script_directory(control);
  dir = AllocateDir(location);
  while ((de = ReadDir(dir, location)) !== null) {
    let vername: Ptr = null;
    let vername2$: Mem = null, vername2 = 0;
    let evi: ExtensionVersionInfo = null;
    let evi2: ExtensionVersionInfo = null;
    // must be a .sql file ...
    if (!is_extension_script_filename(de.d_name)) {
      continue;
    }
    // ... matching extension name followed by separator
    if (strncmp(de.d_name, control.name, extnamelen) !== 0 || de.d_name.$i8(extnamelen) !== 45 /* '-' */ || de.d_name.$i8(extnamelen + 1) !== 45 /* '-' */) {
      continue;
    }
    // extract version name(s) from 'extname--something.sql' filename
    vername = pstrdup(de.d_name.$add(extnamelen + 2));
    strrchr(vername, 46 /* '.' */).$put(0, 0 /* \x0 */);
    vername2$ = memOf($tmp = strstr(vername, $("--"))), vername2 = offOf($tmp);
    if (vername2$ === null) {
      // It's an install, not update, script; record its version name
      evi = get_ext_ver_info(vername, evi_list);
      evi.installable = true;
      continue;
    }
    vername2$.i8[vername2] = 0 /* \x0 */; // terminate first version
    vername2 += 2; // and point to second
    // if there's a third --, it's bogus, ignore it
    if (strstr(ptrTo(vername2$, vername2), $("--"))) {
      continue;
    }
    // Create ExtensionVersionInfos and link them together
    evi = get_ext_ver_info(vername, evi_list);
    evi2 = get_ext_ver_info(ptrTo(vername2$, vername2), evi_list);
    evi.reachable = lappend(evi.reachable, evi2);
  }
  FreeDir(dir);
  return evi_list[0];
}

/**
 * Given an initial and final version name, identify the sequence of update
 * scripts that have to be applied to perform that update.
 *
 * Result is a List of names of versions to transition through (the initial
 * version is *not* included).
 */
export function identify_update_path(control: ExtensionControlFile, oldVersion: Ptr, newVersion: Ptr): List {
  let result: List = null;
  const evi_list = [null] as Arr<List>;
  let evi_start: ExtensionVersionInfo = null;
  let evi_target: ExtensionVersionInfo = null;
  // Extract the version update graph from the script directory
  evi_list[0] = get_ext_ver_list(control);
  // Initialize start and end vertices
  evi_start = get_ext_ver_info(oldVersion, evi_list);
  evi_target = get_ext_ver_info(newVersion, evi_list);
  // Find shortest path
  result = find_update_path(evi_list[0], evi_start, evi_target, false, false);
  if (result === null) {
    throw ereport(21, $c, 1776, 'identify_update_path')(errcode(50856066), errmsg("extension \"%s\" has no update path from version \"%s\" to version \"%s\"", control.name, oldVersion, newVersion));
  }
  return result;
}

/**
 * Apply Dijkstra's algorithm to find the shortest path from evi_start to
 * evi_target.
 *
 * If reject_indirect is true, ignore paths that go through installable
 * versions.  This saves work when the caller will consider starting from
 * all installable versions anyway.
 *
 * If reinitialize is false, assume the ExtensionVersionInfo list has not
 * been used for this before, and the initialization done by get_ext_ver_info
 * is still good.  Otherwise, reinitialize all transient fields used here.
 *
 * Result is a List of names of versions to transition through (the initial
 * version is *not* included).  Returns NIL if no such path.
 */
export function find_update_path(evi_list: List, evi_start: ExtensionVersionInfo, evi_target: ExtensionVersionInfo, reject_indirect: boolean, reinitialize: boolean): List {
  let result: List = null;
  let evi: ExtensionVersionInfo = null;
  let lc: ListCell = null;
  // Caller error if start == target
  // Caller error if reject_indirect and target is installable
  if (reinitialize) {
    for (let lc__state = { l: evi_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      evi = lc.ptr_value;
      evi.distance_known = false;
      evi.distance = INT_MAX;
      evi.previous = null;
    }
  }
  evi_start.distance = 0;
  while ((evi = get_nearest_unprocessed_vertex(evi_list)) !== null) {
    if (evi.distance === INT_MAX) {
      break;
    }
    // all remaining vertices are unreachable
    evi.distance_known = true;
    if (evi === evi_target) {
      break;
    }
    // found shortest path to target
    for (let lc__state = { l: evi.reachable, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const evi2: ExtensionVersionInfo = lc.ptr_value;
      let newdist: number = 0;
      // if reject_indirect, treat installable versions as unreachable
      if (reject_indirect && evi2.installable) {
        continue;
      }
      newdist = evi.distance + 1;
      if (newdist < evi2.distance) {
        evi2.distance = newdist;
        evi2.previous = evi;
      } else if (newdist === evi2.distance && evi2.previous !== null && strcmp(evi.name, evi2.previous.name) < 0) {
        // Break ties in favor of the version name that comes first
        // according to strcmp().  This behavior is undocumented and
        // users shouldn't rely on it.  We do it just to ensure that
        // if there is a tie, the update path that is chosen does not
        // depend on random factors like the order in which directory
        // entries get visited.
        evi2.previous = evi;
      }
    }
  }
  // Return NIL if target is not reachable from start
  if (!evi_target.distance_known) {
    return null;
  }
  // Build and return list of version names representing the update path
  result = null;
  for (evi = evi_target; evi !== evi_start; evi = evi.previous) {
    result = lcons(evi.name, result);
  }
  return result;
}

/**
 * Given a target version that is not directly installable, find the
 * best installation sequence starting from a directly-installable version.
 *
 * evi_list: previously-collected version update graph
 * evi_target: member of that list that we want to reach
 *
 * Returns the best starting-point version, or NULL if there is none.
 * On success, *best_path is set to the path from the start point.
 *
 * If there's more than one possible start point, prefer shorter update paths,
 * and break any ties arbitrarily on the basis of strcmp'ing the starting
 * versions' names.
 */
export function find_install_path(evi_list: List, evi_target: ExtensionVersionInfo, best_path: Arr<List>): ExtensionVersionInfo {
  let evi_start: ExtensionVersionInfo = null;
  let lc: ListCell = null;
  best_path[0] = null;
  // We don't expect to be called for an installable target, but if we are,
  // the answer is easy: just start from there, with an empty update path.
  if (evi_target.installable) {
    return evi_target;
  }
  // Consider all installable versions as start points
  for (let lc__state = { l: evi_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const evi1: ExtensionVersionInfo = lc.ptr_value;
    let path: List = null;
    if (!evi1.installable) {
      continue;
    }
    // Find shortest path from evi1 to evi_target; but no need to consider
    // paths going through other installable versions.
    path = find_update_path(evi_list, evi1, evi_target, true, true);
    if (path === null) {
      continue;
    }
    // Remember best path
    if (evi_start === null || list_length(path) < list_length(best_path[0]) || list_length(path) === list_length(best_path[0]) && strcmp(evi_start.name, evi1.name) < 0) {
      evi_start = evi1;
      best_path[0] = path;
    }
  }
  return evi_start;
}

/**
 * CREATE EXTENSION worker
 *
 * When CASCADE is specified, CreateExtensionInternal() recurses if required
 * extensions need to be installed.  To sanely handle cyclic dependencies,
 * the "parents" list contains a list of names of extensions already being
 * installed, allowing us to error out if we recurse to one of those.
 */
export function CreateExtensionInternal(extensionName: Ptr, schemaName: Ptr, versionName: Ptr, cascade: boolean, parents: List, is_create: boolean): ObjectAddress {
  const origSchemaName: Ptr = schemaName;
  let schemaOid: Oid = InvalidOid;
  const extowner: Oid = GetUserId();
  let pcontrol: ExtensionControlFile = null;
  let control: ExtensionControlFile = null;
  let filename: Ptr = null;
  const updateVersions = [null] as Arr<List>;
  let requiredExtensions: List = null;
  let requiredSchemas: List = null;
  let extensionOid: Oid = 0;
  let lc: ListCell = null;
  // Read the primary control file.  Note we assume that it does not contain
  // any non-ASCII data, so there is no need to worry about encoding at this
  // point.
  pcontrol = read_extension_control_file(extensionName);
  // Determine the version to install
  if (versionName === null) {
    if (pcontrol.default_version) {
      versionName = pcontrol.default_version;
    } else {
      throw ereport(21, $c, 1984, 'CreateExtensionInternal')(errcode(50856066), errmsg("version to install must be specified"));
    }
  }
  check_valid_version_name(versionName);
  // Figure out which script(s) we need to run to install the desired
  // version of the extension.  If we do not have a script that directly
  // does what is needed, we try to find a sequence of update scripts that
  // will get us there.
  filename = get_extension_script_filename(pcontrol, null, versionName);
  const fst = new stat_();
  if (stat(filename, fst) === 0) {
    // Easy, no extra scripts
    updateVersions[0] = null;
  } else {
    // Look for best way to install this version
    const evi_list = [null] as Arr<List>;
    let evi_start: ExtensionVersionInfo = null;
    let evi_target: ExtensionVersionInfo = null;
    // Extract the version update graph from the script directory
    evi_list[0] = get_ext_ver_list(pcontrol);
    // Identify the target version
    evi_target = get_ext_ver_info(versionName, evi_list);
    // Identify best path to reach target
    evi_start = find_install_path(evi_list[0], evi_target, updateVersions);
    // Fail if no path ...
    if (evi_start === null) {
      throw ereport(21, $c, 2021, 'CreateExtensionInternal')(errcode(50856066), errmsg("extension \"%s\" has no installation script nor update path for version \"%s\"", pcontrol.name, versionName));
    }
    // Otherwise, install best starting point and then upgrade
    versionName = evi_start.name;
  }
  // Fetch control parameters for installation target version
  control = read_extension_aux_control_file(pcontrol, versionName);
  // Determine the target schema to install the extension into
  if (schemaName) {
    let schemaAddress = new ObjectAddress();
    // If the user is giving us the schema name, it must exist already.
    assignAs(ObjectAddress, schemaAddress, get_object_address(OBJECT_SCHEMA, makeString(schemaName) as any as Node, null, AccessShareLock, false));
    schemaOid = schemaAddress.objectId;
  }
  if (control.schema !== null) {
    // The extension is not relocatable and the author gave us a schema
    // for it.
    //
    // Unless CASCADE parameter was given, it's an error to give a schema
    // different from control->schema if control->schema is specified.
    if (schemaName !== null && strcmp(control.schema, schemaName) !== 0 && !cascade) {
      throw ereport(21, $c, 2062, 'CreateExtensionInternal')(errcode(1088), errmsg("extension \"%s\" must be installed in schema \"%s\"", control.name, control.schema));
    }
    // Always use the schema from control file for current extension.
    schemaName = control.schema;
    let schemaAddress = new ObjectAddress();
    // Find or create the schema in case it does not exist.
    assignAs(ObjectAddress, schemaAddress, get_object_address(OBJECT_SCHEMA, makeString(schemaName) as any as Node, null, AccessShareLock, true));
    schemaOid = schemaAddress.objectId;
    if (schemaOid === 0) {
      const pstate: ParseState = make_parsestate(null);
      const csstmt: CreateSchemaStmt = makeNode(CreateSchemaStmt, T_CreateSchemaStmt);
      pstate.p_sourcetext = $("(generated CREATE SCHEMA command)");
      csstmt.schemaname = schemaName;
      csstmt.authrole = null; // will be created by current user
      csstmt.schemaElts = null;
      csstmt.if_not_exists = false;
      CreateSchemaCommand(pstate, csstmt, -1, -1);
      // CreateSchemaCommand includes CommandCounterIncrement, so new
      // schema is now visible.
      assignAs(ObjectAddress, schemaAddress, get_object_address(OBJECT_SCHEMA, makeString(schemaName) as any as Node, null, AccessShareLock, false));
      schemaOid = schemaAddress.objectId;
    }
  } else if (schemaOid === 0) {
    // Neither user nor author of the extension specified schema; use the
    // current default creation namespace, which is the first explicit
    // entry in the search_path.
    const search_path: List = fetch_search_path(false);
    if (search_path === null) {
      // nothing valid in search_path?
      throw ereport(21, $c, 2112, 'CreateExtensionInternal')(errcode(1411), errmsg("no schema has been selected to create in"));
    }
    schemaOid = list_nth_cell(search_path, 0).oid_value;
    LockDatabaseObject(NamespaceRelationId, schemaOid, 0, AccessShareLock);
    schemaName = get_namespace_name(schemaOid);
    if (schemaName === null) {
      // recently-deleted namespace?
      throw ereport(21, $c, 2120, 'CreateExtensionInternal')(errcode(1411), errmsg("no schema has been selected to create in"));
    }
    list_free(search_path);
  }
  // We don't check creation rights on the target namespace here.  If the
  // extension script actually creates any objects there, it will fail if
  // the user doesn't have such permissions.  But there are cases such as
  // procedural languages where it's convenient to set schema = pg_catalog
  // yet we don't want to restrict the command to users with ACL_CREATE for
  // pg_catalog.
  // Look up the prerequisite extensions, install them if necessary, and
  // build lists of their OIDs and the OIDs of their target schemas.
  requiredExtensions = null;
  requiredSchemas = null;
  for (let lc__state = { l: control.requires, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const curreq: Ptr = lc.ptr_value;
    let reqext: Oid = 0;
    let reqschema: Oid = 0;
    reqext = get_required_extension(curreq, extensionName, origSchemaName, cascade, parents, is_create);
    reqschema = get_extension_schema(reqext);
    LockDatabaseObject(NamespaceRelationId, reqschema, 0, AccessShareLock);
    requiredExtensions = lappend_oid(requiredExtensions, reqext);
    requiredSchemas = lappend_oid(requiredSchemas, reqschema);
  }
  let address = new ObjectAddress();
  // Insert new tuple into pg_extension, and create dependency entries.
  assignAs(ObjectAddress, address, InsertExtensionTuple(control.name, extowner, schemaOid, control.relocatable, versionName, 0, 0, requiredExtensions));
  extensionOid = address.objectId;
  // Apply any control-file comment on extension
  if (control.comment !== null) {
    CreateComments(extensionOid, ExtensionRelationId, 0, control.comment);
  }
  // Execute the installation script file
  execute_extension_script(extensionOid, control, null, versionName, requiredSchemas, schemaOid, schemaName);
  // If additional update scripts have to be executed, apply the updates as
  // though a series of ALTER EXTENSION UPDATE commands were given
  ApplyExtensionUpdates(extensionOid, pcontrol, versionName, updateVersions[0], origSchemaName, cascade, is_create); // expect earlier failure
  return address;
}

/** Get the OID of an extension listed in "requires", possibly creating it. */
export function get_required_extension(reqExtensionName: Ptr, extensionName: Ptr, origSchemaName: Ptr, cascade: boolean, parents: List, is_create: boolean): Oid {
  let reqExtensionOid: Oid = 0;
  let address = new ObjectAddress();
  // Block concurrent ALTER EXTENSION UPDATE
  assignAs(ObjectAddress, address, get_object_address(OBJECT_EXTENSION, makeString(reqExtensionName) as any as Node, null, ShareUpdateExclusiveLock, true));
  reqExtensionOid = address.objectId;
  if (reqExtensionOid === 0) {
    if (cascade) {
      // Must install it.
      let cascade_parents: List = null;
      let lc: ListCell = null;
      // Check extension name validity before trying to cascade.
      check_valid_extension_name(reqExtensionName);
      // Check for cyclic dependency between extensions.
      for (let lc__state = { l: parents, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const pname: Ptr = lc.ptr_value;
        if (strcmp(pname, reqExtensionName) === 0) {
          throw ereport(21, $c, 2236, 'get_required_extension')(errcode(151388292), errmsg("cyclic dependency detected between extensions \"%s\" and \"%s\"", reqExtensionName, extensionName));
        }
      }
      ereport(18, $c, 2242, 'get_required_extension')?.(errmsg("installing required extension \"%s\"", reqExtensionName));
      // Add current extension to list of parents to pass down.
      cascade_parents = lappend(list_copy(parents), extensionName);
      let addr = new ObjectAddress();
      // Create the required extension.  We propagate the SCHEMA option
      // if any, and CASCADE, but no other options.
      assignAs(ObjectAddress, addr, CreateExtensionInternal(reqExtensionName, origSchemaName, null, cascade, cascade_parents, is_create));
      // Get its newly-assigned OID.
      reqExtensionOid = addr.objectId;
    } else {
      throw ereport(21, $c, 2264, 'get_required_extension')(errcode(67137668), errmsg("required extension \"%s\" is not installed", reqExtensionName), is_create ? errhint("Use CREATE EXTENSION ... CASCADE to install required extensions too.") : 0);
    }
  }
  return reqExtensionOid;
}

/** CREATE EXTENSION */
export function CreateExtension(pstate: ParseState, stmt: CreateExtensionStmt): ObjectAddress {
  let d_schema: DefElem = null;
  let d_new_version: DefElem = null;
  let d_cascade: DefElem = null;
  let schemaName: Ptr = null;
  let versionName: Ptr = null;
  let cascade: boolean = false;
  let lc: ListCell = null;
  // Check extension name validity before any filesystem access
  check_valid_extension_name(stmt.extname);
  // Check for duplicate extension name.  The unique index on
  // pg_extension.extname would catch this anyway, and serves as a backstop
  // in case of race conditions; but this is a friendlier error message, and
  // besides we need a check to support IF NOT EXISTS.
  if (get_extension_oid(stmt.extname, true) !== InvalidOid) {
    if (stmt.if_not_exists) {
      ereport(18, $c, 2302, 'CreateExtension')?.(errcode(290948), errmsg("extension \"%s\" already exists, skipping", stmt.extname));
      return cloneAs(ObjectAddress, InvalidObjectAddress);
    } else {
      throw ereport(21, $c, 2309, 'CreateExtension')(errcode(290948), errmsg("extension \"%s\" already exists", stmt.extname));
    }
  }
  // We use global variables to track the extension being created, so we can
  // create only one extension at the same time.
  if (creating_extension) {
    throw ereport(21, $c, 2320, 'CreateExtension')(errcode(1088), errmsg("nested CREATE EXTENSION is not supported"));
  }
  // Deconstruct the statement option list
  for (let lc__state = { l: stmt.options, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const defel: DefElem = lc.ptr_value;
    if (strcmp(defel.defname, $("schema")) === 0) {
      if (d_schema) {
        errorConflictingDefElem(defel, pstate);
      }
      d_schema = defel;
      schemaName = defGetString(d_schema);
    } else if (strcmp(defel.defname, $("new_version")) === 0) {
      if (d_new_version) {
        errorConflictingDefElem(defel, pstate);
      }
      d_new_version = defel;
      versionName = defGetString(d_new_version);
    } else if (strcmp(defel.defname, $("cascade")) === 0) {
      if (d_cascade) {
        errorConflictingDefElem(defel, pstate);
      }
      d_cascade = defel;
      cascade = defGetBoolean(d_cascade);
    } else {
      throw elog(21, $c, 2351, 'CreateExtension')("unrecognized option: %s", defel.defname);
    }
  }
  // Call CreateExtensionInternal to do the real work.
  return CreateExtensionInternal(stmt.extname, schemaName, versionName, cascade, null, true);
}

/**
 * InsertExtensionTuple
 *
 * Insert the new pg_extension row, and create extension's dependency entries.
 * Return the OID assigned to the new row.
 *
 * This is exported for the benefit of pg_upgrade, which has to create a
 * pg_extension entry (and the extension-level dependencies) without
 * actually running the extension's script.
 *
 * extConfig and extCondition should be arrays or PointerGetDatum(NULL).
 * We declare them as plain Datum to avoid needing array.h in extension.h.
 */
export function InsertExtensionTuple(extName: Ptr, extOwner: Oid, schemaOid: Oid, relocatable: boolean, extVersion: Ptr, extConfig: Datum, extCondition: Datum, requiredExtensions: List): ObjectAddress {
  let extensionOid: Oid = 0;
  let rel: RelationData = null;
  let tuple: HeapTupleData = null;
  let refobjs: ObjectAddresses = null;
  let lc: ListCell = null;
  // Build and insert the pg_extension tuple
  rel = table_open(ExtensionRelationId, RowExclusiveLock);
  const values = newArray<Datum>(8, 0);
  fillAs(values, "datum", 0, 64);
  const nulls = newArray(8, false);
  fillAs(nulls, "bool", 0, 8);
  extensionOid = GetNewOidWithIndex(rel, ExtensionOidIndexId, Anum_pg_extension_oid);
  values[Anum_pg_extension_oid - 1] = ObjectIdGetDatum(extensionOid);
  values[Anum_pg_extension_extname - 1] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(extName));
  values[Anum_pg_extension_extowner - 1] = ObjectIdGetDatum(extOwner);
  values[Anum_pg_extension_extnamespace - 1] = ObjectIdGetDatum(schemaOid);
  values[Anum_pg_extension_extrelocatable - 1] = BoolGetDatum(relocatable);
  values[Anum_pg_extension_extversion - 1] = cstring_to_text(extVersion) ?? 0;
  if (extConfig === 0) {
    nulls[Anum_pg_extension_extconfig - 1] = true;
  } else {
    values[Anum_pg_extension_extconfig - 1] = extConfig;
  }
  if (extCondition === 0) {
    nulls[Anum_pg_extension_extcondition - 1] = true;
  } else {
    values[Anum_pg_extension_extcondition - 1] = extCondition;
  }
  tuple = heap_form_tuple(rel.rd_att, values, nulls);
  CatalogTupleInsert(rel, tuple);
  heap_freetuple(tuple);
  table_close(rel, RowExclusiveLock);
  // Record dependencies on owner, schema, and prerequisite extensions
  recordDependencyOnOwner(ExtensionRelationId, extensionOid, extOwner);
  refobjs = new_object_addresses();
  const myself = new ObjectAddress();
  myself.classId = 3079;
  myself.objectId = extensionOid;
  myself.objectSubId = 0;
  const nsp = new ObjectAddress();
  nsp.classId = 2615;
  nsp.objectId = schemaOid;
  nsp.objectSubId = 0;
  add_exact_object_address(nsp, refobjs);
  for (let lc__state = { l: requiredExtensions, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const reqext: Oid = lc.oid_value;
    const otherext = new ObjectAddress();
    otherext.classId = 3079;
    otherext.objectId = reqext;
    otherext.objectSubId = 0;
    add_exact_object_address(otherext, refobjs);
  }
  // Record all of them (this includes duplicate elimination)
  record_object_address_dependencies(myself, refobjs, DEPENDENCY_NORMAL);
  free_object_addresses(refobjs);
  // Post creation hook for new extension
  if (object_access_hook) {
    RunObjectPostCreateHook(3079, extensionOid, 0, false);
  }
  return myself;
}

/**
 * Guts of extension deletion.
 *
 * All we need do here is remove the pg_extension tuple itself.  Everything
 * else is taken care of by the dependency infrastructure.
 */
export function RemoveExtensionById(extId: Oid): void {
  let rel: RelationData = null;
  let scandesc: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  // Disallow deletion of any extension that's currently open for insertion;
  // else subsequent executions of recordDependencyOnCurrentExtension()
  // could create dangling pg_depend records that refer to a no-longer-valid
  // pg_extension OID.  This is needed not so much because we think people
  // might write "DROP EXTENSION foo" in foo's own script files, as because
  // errors in dependency management in extension script files could give
  // rise to cases where an extension is dropped as a result of recursing
  // from some contained object.  Because of that, we must test for the case
  // here, not at some higher level of the DROP EXTENSION command.
  if (extId === CurrentExtensionObject) {
    throw ereport(21, $c, 2484, 'RemoveExtensionById')(errcode(325), errmsg("cannot drop extension \"%s\" because it is being modified", get_extension_name(extId)));
  }
  rel = table_open(ExtensionRelationId, RowExclusiveLock);
  const entry = allocArray(ScanKeyData, 1);
  ScanKeyInit(entry[0], Anum_pg_extension_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(extId));
  scandesc = systable_beginscan(rel, ExtensionOidIndexId, true, null, 1, firstOf(entry));
  tuple = systable_getnext(scandesc);
  // We assume that there can be at most one matching tuple
  if (tuple !== null) {
    CatalogTupleDelete(rel, tuple.t_self);
  }
  systable_endscan(scandesc);
  table_close(rel, RowExclusiveLock);
}

/**
 * This function lists the available extensions (one row per primary control
 * file in the control directory).  We parse each control file and report the
 * interesting fields.
 *
 * The system view pg_available_extensions provides a user interface to this
 * SRF, adding information about whether the extensions are installed in the
 * current DB.
 */
export function pg_available_extensions(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let locations: List = null;
  let dir: DIR = null;
  let de: dirent = null;
  let found_ext: List = null;
  // Build tuplestore to hold the result rows
  InitMaterializedSRF(fcinfo, 0);
  locations = get_extension_control_directories();
  {
    let location: ExtensionLocation = null;
    let location__outerloop: ExtensionLocation = intPtr(1);
    for (; location__outerloop; location__outerloop = null) {
      for (let location__state = { l: locations, i: 0 } as ForEachState; location__state.l !== null && location__state.i < location__state.l.length && (location = ListCell.at(location__state.l.elements, location__state.i).ptr_value, true); location__state.i++) {
        dir = AllocateDir(location.loc);
        // If the control directory doesn't exist, we want to silently return
        // an empty set.  Any other error will be reported by ReadDir.
        if (dir === null && errno === ENOENT) {
          // do nothing
        } else {
          while ((de = ReadDir(dir, location.loc)) !== null) {
            let control: ExtensionControlFile = null;
            let extname: Ptr = null;
            let extname_str: String = null;
            if (!is_extension_control_filename(de.d_name)) {
              continue;
            }
            // extract extension name from 'name.control' filename
            extname = pstrdup(de.d_name);
            strrchr(extname, 46 /* '.' */).$put(0, 0 /* \x0 */);
            // ignore it if it's an auxiliary control file
            if (strstr(extname, $("--"))) {
              continue;
            }
            // Ignore already-found names.  They are not reachable by the
            // path search, so don't show them.
            extname_str = makeString(extname);
            if (list_member(found_ext, extname_str)) {
              continue;
            } else {
              found_ext = lappend(found_ext, extname_str);
            }
            control = new_ExtensionControlFile(extname);
            control.control_dir = pstrdup(location.loc);
            parse_extension_control_file(control, null);
            const values = newArray<Datum>(4, 0);
            fillAs(values, "datum", 0, 32);
            const nulls = newArray(4, false);
            fillAs(nulls, "bool", 0, 4);
            // name
            values[0] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(control.name));
            // default_version
            if (control.default_version === null) {
              nulls[1] = true;
            } else {
              values[1] = cstring_to_text(control.default_version) ?? 0;
            }
            // location
            values[2] = cstring_to_text(get_extension_location(location)) ?? 0;
            // comment
            if (control.comment === null) {
              nulls[3] = true;
            } else {
              values[3] = cstring_to_text(control.comment) ?? 0;
            }
            tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
          }
          FreeDir(dir);
        }
      }
    }
  }
  return 0;
}

/**
 * This function lists the available extension versions (one row per
 * extension installation script).  For each version, we parse the related
 * control file(s) and report the interesting fields.
 *
 * The system view pg_available_extension_versions provides a user interface
 * to this SRF, adding information about which versions are installed in the
 * current DB.
 */
export function pg_available_extension_versions(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let locations: List = null;
  let dir: DIR = null;
  let de: dirent = null;
  let found_ext: List = null;
  // Build tuplestore to hold the result rows
  InitMaterializedSRF(fcinfo, 0);
  locations = get_extension_control_directories();
  {
    let location: ExtensionLocation = null;
    let location__outerloop: ExtensionLocation = intPtr(1);
    for (; location__outerloop; location__outerloop = null) {
      for (let location__state = { l: locations, i: 0 } as ForEachState; location__state.l !== null && location__state.i < location__state.l.length && (location = ListCell.at(location__state.l.elements, location__state.i).ptr_value, true); location__state.i++) {
        dir = AllocateDir(location.loc);
        // If the control directory doesn't exist, we want to silently return
        // an empty set.  Any other error will be reported by ReadDir.
        if (dir === null && errno === ENOENT) {
          // do nothing
        } else {
          while ((de = ReadDir(dir, location.loc)) !== null) {
            let control: ExtensionControlFile = null;
            let extname: Ptr = null;
            let extname_str: String = null;
            if (!is_extension_control_filename(de.d_name)) {
              continue;
            }
            // extract extension name from 'name.control' filename
            extname = pstrdup(de.d_name);
            strrchr(extname, 46 /* '.' */).$put(0, 0 /* \x0 */);
            // ignore it if it's an auxiliary control file
            if (strstr(extname, $("--"))) {
              continue;
            }
            // Ignore already-found names.  They are not reachable by the
            // path search, so don't show them.
            extname_str = makeString(extname);
            if (list_member(found_ext, extname_str)) {
              continue;
            } else {
              found_ext = lappend(found_ext, extname_str);
            }
            // read the control file
            control = new_ExtensionControlFile(extname);
            control.control_dir = pstrdup(location.loc);
            parse_extension_control_file(control, null);
            // scan extension's script directory for install scripts
            get_available_versions_for_extension(control, rsinfo.setResult, rsinfo.setDesc, location);
          }
          FreeDir(dir);
        }
      }
    }
  }
  return 0;
}

/**
 * Inner loop for pg_available_extension_versions:
 *   read versions of one extension, add rows to tupstore
 */
export function get_available_versions_for_extension(pcontrol: ExtensionControlFile, tupstore: Tuplestorestate, tupdesc: TupleDescData, location: ExtensionLocation): void {
  let evi_list: List = null;
  let lc: ListCell = null;
  // Extract the version update graph from the script directory
  evi_list = get_ext_ver_list(pcontrol);
  // For each installable version ...
  for (let lc__state = { l: evi_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const evi: ExtensionVersionInfo = lc.ptr_value;
    let control: ExtensionControlFile = null;
    let lc2: ListCell = null;
    if (!evi.installable) {
      continue;
    }
    // Fetch parameters for specific version (pcontrol is not changed)
    control = read_extension_aux_control_file(pcontrol, evi.name);
    const values = newArray<Datum>(9, 0);
    fillAs(values, "datum", 0, 72);
    const nulls = newArray(9, false);
    fillAs(nulls, "bool", 0, 9);
    // name
    values[0] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(control.name));
    // version
    values[1] = cstring_to_text(evi.name) ?? 0;
    // superuser
    values[2] = BoolGetDatum(control.superuser);
    // trusted
    values[3] = BoolGetDatum(control.trusted);
    // relocatable
    values[4] = BoolGetDatum(control.relocatable);
    // schema
    if (control.schema === null) {
      nulls[5] = true;
    } else {
      values[5] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(control.schema));
    }
    // requires
    if (control.requires === null) {
      nulls[6] = true;
    } else {
      values[6] = convert_requires_to_datum(control.requires);
    }
    // location
    values[7] = cstring_to_text(get_extension_location(location)) ?? 0;
    // comment
    if (control.comment === null) {
      nulls[8] = true;
    } else {
      values[8] = cstring_to_text(control.comment) ?? 0;
    }
    tuplestore_putvalues(tupstore, tupdesc, values, nulls);
    // Find all non-directly-installable versions that would be installed
    // starting from this version, and report them, inheriting the
    // parameters that aren't changed in updates from this version.
    for (let lc2__state = { l: evi_list, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const evi2: ExtensionVersionInfo = lc2.ptr_value;
      const best_path = [null] as Arr<List>;
      if (evi2.installable) {
        continue;
      }
      if (find_install_path(evi_list, evi2, best_path) === evi) {
        // Fetch parameters for this version (pcontrol is not changed)
        control = read_extension_aux_control_file(pcontrol, evi2.name);
        // name stays the same
        // version
        values[1] = cstring_to_text(evi2.name) ?? 0;
        // superuser
        values[2] = BoolGetDatum(control.superuser);
        // trusted
        values[3] = BoolGetDatum(control.trusted);
        // relocatable
        values[4] = BoolGetDatum(control.relocatable);
        // schema stays the same
        // requires
        if (control.requires === null) {
          nulls[6] = true;
        } else {
          values[6] = convert_requires_to_datum(control.requires);
          nulls[6] = false;
        }
        // comment and location stay the same
        tuplestore_putvalues(tupstore, tupdesc, values, nulls);
      }
    }
  }
}

/**
 * Test whether the given extension exists (not whether it's installed)
 *
 * This checks for the existence of a matching control file in the extension
 * directory.  That's not a bulletproof check, since the file might be
 * invalid, but this is only used for hints so it doesn't have to be 100%
 * right.
 */
export function extension_file_exists(extensionName: Ptr): boolean {
  let result: boolean = false;
  let locations: List = null;
  let dir: DIR = null;
  let de: dirent = null;
  locations = get_extension_control_directories();
  {
    let location: ExtensionLocation = null;
    let location__outerloop: ExtensionLocation = intPtr(1);
    for (; location__outerloop; location__outerloop = null) {
      for (let location__state = { l: locations, i: 0 } as ForEachState; location__state.l !== null && location__state.i < location__state.l.length && (location = ListCell.at(location__state.l.elements, location__state.i).ptr_value, true); location__state.i++) {
        dir = AllocateDir(location.loc);
        // If the control directory doesn't exist, we want to silently return
        // false.  Any other error will be reported by ReadDir.
        if (dir === null && errno === ENOENT) {
          // do nothing
        } else {
          while ((de = ReadDir(dir, location.loc)) !== null) {
            let extname: Ptr = null;
            if (!is_extension_control_filename(de.d_name)) {
              continue;
            }
            // extract extension name from 'name.control' filename
            extname = pstrdup(de.d_name);
            strrchr(extname, 46 /* '.' */).$put(0, 0 /* \x0 */);
            // ignore it if it's an auxiliary control file
            if (strstr(extname, $("--"))) {
              continue;
            }
            // done if it matches request
            if (strcmp(extname, extensionName) === 0) {
              result = true;
              break;
            }
          }
          FreeDir(dir);
        }
        if (result) {
          break;
        }
      }
    }
  }
  return result;
}

/** Convert a list of extension names to a name[] Datum */
export function convert_requires_to_datum(requires: List): Datum {
  let datums: Arr<Datum> = null;
  let ndatums: number = 0;
  let a: ArrayType = null;
  let lc: ListCell = null;
  ndatums = list_length(requires);
  datums = newArray<Datum>(ndatums, 0);
  ndatums = 0;
  for (let lc__state = { l: requires, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const curreq: Ptr = lc.ptr_value;
    datums[ndatums++] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(curreq));
  }
  a = construct_array_builtin(datums, ndatums, NAMEOID);
  return a ?? 0;
}

/**
 * This function reports the version update paths that exist for the
 * specified extension.
 */
export function pg_extension_update_paths(fcinfo: FunctionCallInfoBaseData): Datum {
  const extname: NameData = DatumGetName(fcinfo.args[0].value);
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let evi_list: List = null;
  let control: ExtensionControlFile = null;
  let lc1: ListCell = null;
  // Check extension name validity before any filesystem access
  check_valid_extension_name(extname.data);
  // Build tuplestore to hold the result rows
  InitMaterializedSRF(fcinfo, 0);
  // Read the extension's control file
  control = read_extension_control_file(extname.data);
  // Extract the version update graph from the script directory
  evi_list = get_ext_ver_list(control);
  // Iterate over all pairs of versions
  for (let lc1__state = { l: evi_list, i: 0 } as ForEachState; lc1__state.l !== null && lc1__state.i < lc1__state.l.length ? (lc1 = ListCell.at(lc1__state.l.elements, lc1__state.i), 1) : (lc1 = null, 0); lc1__state.i++) {
    const evi1: ExtensionVersionInfo = lc1.ptr_value;
    let lc2: ListCell = null;
    for (let lc2__state = { l: evi_list, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const evi2: ExtensionVersionInfo = lc2.ptr_value;
      let path: List = null;
      if (evi1 === evi2) {
        continue;
      }
      // Find shortest path from evi1 to evi2
      path = find_update_path(evi_list, evi1, evi2, false, true);
      const values = newArray<Datum>(3, 0);
      // Emit result row
      fillAs(values, "datum", 0, 24);
      const nulls = newArray(3, false);
      fillAs(nulls, "bool", 0, 3);
      // source
      values[0] = cstring_to_text(evi1.name) ?? 0;
      // target
      values[1] = cstring_to_text(evi2.name) ?? 0;
      // path
      if (path === null) {
        nulls[2] = true;
      } else {
        let lcv: ListCell = null;
        const pathbuf = new StringInfoData();
        initStringInfo(pathbuf);
        // The path doesn't include start vertex, but show it
        appendStringInfoString(pathbuf, evi1.name);
        for (let lcv__state = { l: path, i: 0 } as ForEachState; lcv__state.l !== null && lcv__state.i < lcv__state.l.length ? (lcv = ListCell.at(lcv__state.l.elements, lcv__state.i), 1) : (lcv = null, 0); lcv__state.i++) {
          const versionName: Ptr = lcv.ptr_value;
          appendStringInfoString(pathbuf, $("--"));
          appendStringInfoString(pathbuf, versionName);
        }
        values[2] = cstring_to_text(pathbuf.data) ?? 0;
        pfree(pathbuf.data);
      }
      tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
    }
  }
  return 0;
}

/**
 * pg_extension_config_dump
 *
 * Record information about a configuration table that belongs to an
 * extension being created, but whose contents should be dumped in whole
 * or in part during pg_dump.
 */
export function pg_extension_config_dump(fcinfo: FunctionCallInfoBaseData): Datum {
  const tableoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const wherecond: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let tablename: Ptr = null;
  let extRel: RelationData = null;
  let extScan: SysScanDescData = null;
  let extTup: HeapTupleData = null;
  let arrayDatum: Datum = 0;
  const elementDatum: Datum[] = [0];
  let arrayLength: number = 0;
  const arrayIndex = [0];
  const isnull = [false];
  let a: ArrayType = null;
  // We only allow this to be called from an extension's SQL script. We
  // shouldn't need any permissions check beyond that.  No concurrent
  // session can mutate the extension: ALTER EXTENSION UPDATE locks the
  // extension; during CREATE EXTENSION, it is not yet committed.
  if (!creating_extension) {
    throw ereport(21, $c, 3013, 'pg_extension_config_dump')(errcode(1088), errmsg("%s can only be called from an SQL script executed by CREATE EXTENSION", "pg_extension_config_dump()"));
  }
  // Check that the table exists and is a member of the extension being
  // created.  This ensures that we don't need to register an additional
  // dependency to protect the extconfig entry.
  tablename = get_rel_name(tableoid);
  if (tablename === null) {
    throw ereport(21, $c, 3025, 'pg_extension_config_dump')(errcode(16908420), errmsg("OID %u does not refer to a table", tableoid));
  }
  if (getExtensionOfObject(RelationRelationId, tableoid) !== CurrentExtensionObject) {
    throw ereport(21, $c, 3030, 'pg_extension_config_dump')(errcode(325), errmsg("table \"%s\" is not a member of the extension being created", tablename));
  }
  // Add the table OID and WHERE condition to the extension's extconfig and
  // extcondition arrays.
  //
  // If the table is already in extconfig, treat this as an update of the
  // WHERE condition.
  // Find the pg_extension tuple
  extRel = table_open(ExtensionRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 1);
  ScanKeyInit(key[0], Anum_pg_extension_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(CurrentExtensionObject));
  extScan = systable_beginscan(extRel, ExtensionOidIndexId, true, null, 1, firstOf(key));
  extTup = systable_getnext(extScan);
  if (extTup === null) { // should not happen
    throw elog(21, $c, 3057, 'pg_extension_config_dump')("could not find tuple for extension %u", CurrentExtensionObject);
  }
  const repl_val = newArray<Datum>(8, 0);
  fillAs(repl_val, "datum", 0, 64);
  const repl_null = newArray(8, false);
  fillAs(repl_null, "bool", 0, 8);
  const repl_repl = newArray(8, false);
  fillAs(repl_repl, "bool", 0, 8);
  // Build or modify the extconfig value
  elementDatum[0] = ObjectIdGetDatum(tableoid);
  arrayDatum = heap_getattr(extTup, Anum_pg_extension_extconfig, extRel.rd_att, isnull);
  if (isnull[0]) {
    // Previously empty extconfig, so build 1-element array
    arrayLength = 0;
    arrayIndex[0] = 1;
    a = construct_array_builtin(elementDatum, 1, OIDOID);
  } else {
    // Modify or extend existing extconfig array
    let arrayData: Arr<Oid> = null;
    let i: number = 0;
    a = ArrayType.of(pg_detoast_datum(DatumGetPointer(arrayDatum)));
    arrayLength = readI32(a.$add(ArrayType.$size));
    if (a.ndim !== 1 || readI32(a.$add(ArrayType.$size + (4 * a.ndim))) !== 1 || arrayLength < 0 || a.dataoffset !== 0 || a.elemtype !== OIDOID) {
      throw elog(21, $c, 3091, 'pg_extension_config_dump')("extconfig is not a 1-D Oid array");
    }
    arrayData = arrAt(a.$add(a.dataoffset !== 0 ? a.dataoffset : alignDown(ArrayType.$size + 8 * a.ndim + 7, 8)), "u32");
    arrayIndex[0] = arrayLength + 1; // set up to add after end
    for (i = 0; i < arrayLength; i++) {
      if (arrayData[i] === tableoid) {
        arrayIndex[0] = i + 1; // replace this element instead
        break;
      }
    }
    a = array_set(a, 1, arrayIndex, elementDatum[0], false, -1, 4, true, TYPALIGN_INT);
    // varlena array
    // OID's typlen
    // OID's typbyval
    // OID's typalign
  }
  repl_val[Anum_pg_extension_extconfig - 1] = a ?? 0;
  repl_repl[Anum_pg_extension_extconfig - 1] = true;
  // Build or modify the extcondition value
  elementDatum[0] = wherecond ?? 0;
  arrayDatum = heap_getattr(extTup, Anum_pg_extension_extcondition, extRel.rd_att, isnull);
  if (isnull[0]) {
    if (arrayLength !== 0) {
      throw elog(21, $c, 3124, 'pg_extension_config_dump')("extconfig and extcondition arrays do not match");
    }
    a = construct_array_builtin(elementDatum, 1, TEXTOID);
  } else {
    a = ArrayType.of(pg_detoast_datum(DatumGetPointer(arrayDatum)));
    if (a.ndim !== 1 || readI32(a.$add(ArrayType.$size + (4 * a.ndim))) !== 1 || a.dataoffset !== 0 || a.elemtype !== TEXTOID) {
      throw elog(21, $c, 3136, 'pg_extension_config_dump')("extcondition is not a 1-D text array");
    }
    if (readI32(a.$add(ArrayType.$size)) !== arrayLength) {
      throw elog(21, $c, 3138, 'pg_extension_config_dump')("extconfig and extcondition arrays do not match");
    }
    // Add or replace at same index as in extconfig
    a = array_set(a, 1, arrayIndex, elementDatum[0], false, -1, -1, false, TYPALIGN_INT);
    // varlena array
    // TEXT's typlen
    // TEXT's typbyval
    // TEXT's typalign
  }
  repl_val[Anum_pg_extension_extcondition - 1] = a ?? 0;
  repl_repl[Anum_pg_extension_extcondition - 1] = true;
  extTup = heap_modify_tuple(extTup, extRel.rd_att, repl_val, repl_null, repl_repl);
  CatalogTupleUpdate(extRel, extTup.t_self, extTup);
  systable_endscan(extScan);
  table_close(extRel, RowExclusiveLock);
  return 0;
}

/**
 * pg_get_loaded_modules
 *
 * SQL-callable function to get per-loaded-module information.  Modules
 * (shared libraries) aren't necessarily one-to-one with extensions, but
 * they're sufficiently closely related to make this file a good home.
 */
export function pg_get_loaded_modules(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let file_scanner: DynamicFileList = null;
  // Build tuplestore to hold the result rows
  InitMaterializedSRF(fcinfo, 0);
  for (file_scanner = get_first_loaded_module(); file_scanner !== null; file_scanner = get_next_loaded_module(file_scanner)) {
    const library_path = [null] as Arr<Ptr>;
    const module_name = [null] as Arr<Ptr>;
    const module_version = [null] as Arr<Ptr>;
    let sep: Ptr = null;
    get_loaded_module_details(file_scanner, library_path, module_name, module_version);
    const nulls = padArray(newArray(3, false), [false]);
    const values = padArray(newArray<Datum>(3, 0), [0]);
    if (module_name[0] === null) {
      nulls[0] = true;
    } else {
      values[0] = cstring_to_text(module_name[0]) ?? 0;
    }
    if (module_version[0] === null) {
      nulls[1] = true;
    } else {
      values[1] = cstring_to_text(module_version[0]) ?? 0;
    }
    // For security reasons, we don't show the directory path
    sep = last_dir_separator(library_path[0]);
    if (sep) {
      library_path[0] = sep.$add(1);
    }
    values[2] = cstring_to_text(library_path[0]) ?? 0;
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  return 0;
}

/**
 * extension_config_remove
 *
 * Remove the specified table OID from extension's extconfig, if present.
 * This is not currently exposed as a function, but it could be;
 * for now, we just invoke it from ALTER EXTENSION DROP.
 */
export function extension_config_remove(extensionoid: Oid, tableoid: Oid): void {
  let extRel: RelationData = null;
  let extScan: SysScanDescData = null;
  let extTup: HeapTupleData = null;
  let arrayDatum: Datum = 0;
  let arrayLength: number = 0;
  let arrayIndex: number = 0;
  const isnull = [false];
  let a: ArrayType = null;
  // Find the pg_extension tuple
  extRel = table_open(ExtensionRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 1);
  ScanKeyInit(key[0], Anum_pg_extension_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(extensionoid));
  extScan = systable_beginscan(extRel, ExtensionOidIndexId, true, null, 1, firstOf(key));
  extTup = systable_getnext(extScan);
  if (extTup === null) { // should not happen
    throw elog(21, $c, 3254, 'extension_config_remove')("could not find tuple for extension %u", extensionoid);
  }
  // Search extconfig for the tableoid
  arrayDatum = heap_getattr(extTup, Anum_pg_extension_extconfig, extRel.rd_att, isnull);
  if (isnull[0]) {
    // nothing to do
    a = null;
    arrayLength = 0;
    arrayIndex = -1;
  } else {
    let arrayData: Arr<Oid> = null;
    let i: number = 0;
    a = ArrayType.of(pg_detoast_datum(DatumGetPointer(arrayDatum)));
    arrayLength = readI32(a.$add(ArrayType.$size));
    if (a.ndim !== 1 || readI32(a.$add(ArrayType.$size + (4 * a.ndim))) !== 1 || arrayLength < 0 || a.dataoffset !== 0 || a.elemtype !== OIDOID) {
      throw elog(21, $c, 3280, 'extension_config_remove')("extconfig is not a 1-D Oid array");
    }
    arrayData = arrAt(a.$add(a.dataoffset !== 0 ? a.dataoffset : alignDown(ArrayType.$size + 8 * a.ndim + 7, 8)), "u32");
    arrayIndex = -1; // flag for no deletion needed
    for (i = 0; i < arrayLength; i++) {
      if (arrayData[i] === tableoid) {
        arrayIndex = i; // index to remove
        break;
      }
    }
  }
  // If tableoid is not in extconfig, nothing to do
  if (arrayIndex < 0) {
    systable_endscan(extScan);
    table_close(extRel, RowExclusiveLock);
    return;
  }
  const repl_val = newArray<Datum>(8, 0);
  // Modify or delete the extconfig value
  fillAs(repl_val, "datum", 0, 64);
  const repl_null = newArray(8, false);
  fillAs(repl_null, "bool", 0, 8);
  const repl_repl = newArray(8, false);
  fillAs(repl_repl, "bool", 0, 8);
  if (arrayLength <= 1) {
    // removing only element, just set array to null
    repl_null[Anum_pg_extension_extconfig - 1] = true;
  } else {
    // squeeze out the target element
    const dvalues = [null] as Arr<Arr<Datum>>;
    const nelems = [0];
    let i: number = 0;
    // We already checked there are no nulls
    deconstruct_array_builtin(a, OIDOID, dvalues, null, nelems);
    for (i = arrayIndex; i < arrayLength - 1; i++) {
      dvalues[0][i] = dvalues[0][i + 1];
    }
    a = construct_array_builtin(dvalues[0], arrayLength - 1, OIDOID);
    repl_val[Anum_pg_extension_extconfig - 1] = a ?? 0;
  }
  repl_repl[Anum_pg_extension_extconfig - 1] = true;
  // Modify or delete the extcondition value
  arrayDatum = heap_getattr(extTup, Anum_pg_extension_extcondition, extRel.rd_att, isnull);
  if (isnull[0]) {
    throw elog(21, $c, 3337, 'extension_config_remove')("extconfig and extcondition arrays do not match");
  } else {
    a = ArrayType.of(pg_detoast_datum(DatumGetPointer(arrayDatum)));
    if (a.ndim !== 1 || readI32(a.$add(ArrayType.$size + (4 * a.ndim))) !== 1 || a.dataoffset !== 0 || a.elemtype !== TEXTOID) {
      throw elog(21, $c, 3347, 'extension_config_remove')("extcondition is not a 1-D text array");
    }
    if (readI32(a.$add(ArrayType.$size)) !== arrayLength) {
      throw elog(21, $c, 3349, 'extension_config_remove')("extconfig and extcondition arrays do not match");
    }
  }
  if (arrayLength <= 1) {
    // removing only element, just set array to null
    repl_null[Anum_pg_extension_extcondition - 1] = true;
  } else {
    // squeeze out the target element
    const dvalues = [null] as Arr<Arr<Datum>>;
    const nelems = [0];
    let i: number = 0;
    // We already checked there are no nulls
    deconstruct_array_builtin(a, TEXTOID, dvalues, null, nelems);
    for (i = arrayIndex; i < arrayLength - 1; i++) {
      dvalues[0][i] = dvalues[0][i + 1];
    }
    a = construct_array_builtin(dvalues[0], arrayLength - 1, TEXTOID);
    repl_val[Anum_pg_extension_extcondition - 1] = a ?? 0;
  }
  repl_repl[Anum_pg_extension_extcondition - 1] = true;
  extTup = heap_modify_tuple(extTup, extRel.rd_att, repl_val, repl_null, repl_repl);
  CatalogTupleUpdate(extRel, extTup.t_self, extTup);
  systable_endscan(extScan);
  table_close(extRel, RowExclusiveLock);
}

/** Execute ALTER EXTENSION SET SCHEMA */
export function AlterExtensionNamespace(extensionName: Ptr, newschema: Ptr, oldschema: Arr<Oid>): ObjectAddress {
  let extensionOid: Oid = 0;
  let nspOid: Oid = 0;
  let oldNspOid: Oid = 0;
  let aclresult: AclResult = 0;
  let extRel: RelationData = null;
  let extScan: SysScanDescData = null;
  let extTup: HeapTupleData = null;
  let extForm: FormData_pg_extension = null;
  let depRel: RelationData = null;
  let depScan: SysScanDescData = null;
  let depTup: HeapTupleData = null;
  let objsMoved: ObjectAddresses = null;
  let extAddr = new ObjectAddress();
  assignAs(ObjectAddress, extAddr, get_object_address(OBJECT_EXTENSION, makeString(pstrdup(extensionName)) as any as Node, null, ShareUpdateExclusiveLock, false));
  extensionOid = extAddr.objectId;
  nspOid = LookupCreationNamespace(newschema);
  // Permission check: must own extension.  Note that we don't bother to
  // check ownership of the individual member objects ...
  if (!object_ownercheck(ExtensionRelationId, extensionOid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_EXTENSION, extensionName);
  }
  // Permission check: must have creation rights in target namespace
  aclresult = object_aclcheck(NamespaceRelationId, nspOid, GetUserId(), 512n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_SCHEMA, newschema);
  }
  // If the schema is currently a member of the extension, disallow moving
  // the extension into the schema.  That would create a dependency loop.
  if (getExtensionOfObject(NamespaceRelationId, nspOid) === extensionOid) {
    throw ereport(21, $c, 3432, 'AlterExtensionNamespace')(errcode(325), errmsg("cannot move extension \"%s\" into schema \"%s\" because the extension contains the schema", extensionName, newschema));
  }
  // Locate the pg_extension tuple
  extRel = table_open(ExtensionRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 2);
  ScanKeyInit(key[0], Anum_pg_extension_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(extensionOid));
  extScan = systable_beginscan(extRel, ExtensionOidIndexId, true, null, 1, firstOf(key));
  extTup = systable_getnext(extScan);
  if (extTup === null) { // should not happen
    throw elog(21, $c, 3452, 'AlterExtensionNamespace')("could not find tuple for extension %u", extensionOid);
  }
  // Copy tuple so we can modify it below
  extTup = heap_copytuple(extTup);
  extForm = FormData_pg_extension.of(GETSTRUCT(extTup));
  systable_endscan(extScan);
  // If the extension is already in the target schema, just silently do
  // nothing.
  if (extForm.extnamespace === nspOid) {
    table_close(extRel, RowExclusiveLock);
    return cloneAs(ObjectAddress, InvalidObjectAddress);
  }
  // Check extension is supposed to be relocatable
  if (!extForm.extrelocatable) {
    throw ereport(21, $c, 3473, 'AlterExtensionNamespace')(errcode(1088), errmsg("extension \"%s\" does not support SET SCHEMA", extForm.extname.data));
  }
  objsMoved = new_object_addresses();
  // store the OID of the namespace to-be-changed
  oldNspOid = extForm.extnamespace;
  // Scan pg_depend to find objects that depend directly on the extension,
  // and alter each one's schema.
  depRel = table_open(DependRelationId, AccessShareLock);
  ScanKeyInit(key[0], Anum_pg_depend_refclassid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(ExtensionRelationId));
  ScanKeyInit(key[1], Anum_pg_depend_refobjid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(extensionOid));
  depScan = systable_beginscan(depRel, DependReferenceIndexId, true, null, 2, firstOf(key));
  while ((depTup = systable_getnext(depScan)) !== null) {
    const pg_depend: FormData_pg_depend = FormData_pg_depend.of(GETSTRUCT(depTup));
    let dep_oldNspOid: Oid = 0;
    // If a dependent extension has a no_relocate request for this
    // extension, disallow SET SCHEMA.  (XXX it's a bit ugly to do this in
    // the same loop that's actually executing the renames: we may detect
    // the error condition only after having expended a fair amount of
    // work.  However, the alternative is to do two scans of pg_depend,
    // which seems like optimizing for failure cases.  The rename work
    // will all roll back cleanly enough if we do fail here.)
    if (pg_depend.deptype === DEPENDENCY_NORMAL && pg_depend.classid === ExtensionRelationId) {
      const depextname: Ptr = get_extension_name(pg_depend.objid);
      let dcontrol: ExtensionControlFile = null;
      let lc: ListCell = null;
      dcontrol = read_extension_control_file(depextname);
      for (let lc__state = { l: dcontrol.no_relocate, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const nrextname: Ptr = lc.ptr_value;
        if (strcmp(nrextname, extForm.extname.data) === 0) {
          throw ereport(21, $c, 3530, 'AlterExtensionNamespace')(errcode(1088), errmsg("cannot SET SCHEMA of extension \"%s\" because other extensions prevent it", extForm.extname.data), errdetail("Extension \"%s\" requests no relocation of extension \"%s\".", depextname, extForm.extname.data));
        }
      }
    }
    // Otherwise, ignore non-membership dependencies.  (Currently, the
    // only other case we could see here is a normal dependency from
    // another extension.)
    if (pg_depend.deptype !== DEPENDENCY_EXTENSION) {
      continue;
    }
    const dep = new ObjectAddress();
    dep.classId = pg_depend.classid;
    dep.objectId = pg_depend.objid;
    dep.objectSubId = pg_depend.objsubid;
    if (dep.objectSubId !== 0) {
      // should not happen
      throw elog(21, $c, 3554, 'AlterExtensionNamespace')("extension should not have a sub-object dependency");
    }
    // Relocate the object
    dep_oldNspOid = AlterObjectNamespace_oid(dep.classId, dep.objectId, nspOid, objsMoved);
    // If not all the objects had the same old namespace (ignoring any
    // that are not in namespaces or are dependent types), complain.
    if (dep_oldNspOid !== InvalidOid && dep_oldNspOid !== oldNspOid) {
      throw ereport(21, $c, 3567, 'AlterExtensionNamespace')(errcode(1088), errmsg("extension \"%s\" does not support SET SCHEMA", extForm.extname.data), errdetail("%s is not in the extension's schema \"%s\".", getObjectDescription(dep, false), get_namespace_name(oldNspOid)));
    }
  }
  // report old schema, if caller wants it
  if (oldschema) {
    oldschema[0] = oldNspOid;
  }
  systable_endscan(depScan);
  relation_close(depRel, AccessShareLock);
  // Now adjust pg_extension.extnamespace
  extForm.extnamespace = nspOid;
  CatalogTupleUpdate(extRel, extTup.t_self, extTup);
  table_close(extRel, RowExclusiveLock);
  // update dependency to point to the new schema
  if (changeDependencyFor(ExtensionRelationId, extensionOid, NamespaceRelationId, oldNspOid, nspOid) !== 1) {
    throw elog(21, $c, 3594, 'AlterExtensionNamespace')("could not change schema dependency for extension %s", extForm.extname.data);
  }
  if (object_access_hook) {
    RunObjectPostAlterHook(3079, extensionOid, 0, 0, false);
  }
  return extAddr;
}

/** Execute ALTER EXTENSION UPDATE */
export function ExecAlterExtensionStmt(pstate: ParseState, stmt: AlterExtensionStmt): ObjectAddress {
  let d_new_version: DefElem = null;
  let versionName: Ptr = null;
  let oldVersionName: Ptr = null;
  let control: ExtensionControlFile = null;
  let extensionOid: Oid = 0;
  let extRel: RelationData = null;
  let extScan: SysScanDescData = null;
  let extTup: HeapTupleData = null;
  let updateVersions: List = null;
  let datum: Datum = 0;
  const isnull = [false];
  let lc: ListCell = null;
  // We use global variables to track the extension being created, so we can
  // create/update only one extension at the same time.
  if (creating_extension) {
    throw ereport(21, $c, 3628, 'ExecAlterExtensionStmt')(errcode(1088), errmsg("nested ALTER EXTENSION is not supported"));
  }
  let address = new ObjectAddress();
  // Lock the extension --- it must already exist in pg_extension.  Exclude
  // other ALTER EXTENSION UPDATE backends; the alternative is not useful
  // beyond constructing attacks and would allow this sequence of events:
  //
  // - I choose script files based on the latest committed extversion.
  // - Concurrent ALTER EXTENSION UPDATE commits.
  // - I enter ApplyExtensionUpdates() and run script files not appropriate
  //   for the latest committed extversion.
  assignAs(ObjectAddress, address, get_object_address(OBJECT_EXTENSION, makeString(stmt.extname) as any as Node, null, ShareUpdateExclusiveLock, false));
  extensionOid = address.objectId;
  extRel = table_open(ExtensionRelationId, AccessShareLock);
  const key = allocArray(ScanKeyData, 1);
  ScanKeyInit(key[0], Anum_pg_extension_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(extensionOid));
  extScan = systable_beginscan(extRel, ExtensionOidIndexId, true, null, 1, firstOf(key));
  extTup = systable_getnext(extScan);
  if (extTup === null) { // should not happen
    throw elog(21, $c, 3660, 'ExecAlterExtensionStmt')("could not find tuple for extension %u", extensionOid);
  }
  // Determine the existing version we are updating from
  datum = heap_getattr(extTup, Anum_pg_extension_extversion, extRel.rd_att, isnull);
  if (isnull[0]) {
    throw elog(21, $c, 3668, 'ExecAlterExtensionStmt')("extversion is null");
  }
  oldVersionName = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(datum)));
  systable_endscan(extScan);
  table_close(extRel, AccessShareLock);
  // Permission check: must own extension
  if (!object_ownercheck(ExtensionRelationId, extensionOid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_EXTENSION, stmt.extname);
  }
  // Read the primary control file.  Note we assume that it does not contain
  // any non-ASCII data, so there is no need to worry about encoding at this
  // point.
  control = read_extension_control_file(stmt.extname);
  // Read the statement option list
  for (let lc__state = { l: stmt.options, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const defel: DefElem = lc.ptr_value;
    if (strcmp(defel.defname, $("new_version")) === 0) {
      if (d_new_version) {
        errorConflictingDefElem(defel, pstate);
      }
      d_new_version = defel;
    } else {
      throw elog(21, $c, 3701, 'ExecAlterExtensionStmt')("unrecognized option: %s", defel.defname);
    }
  }
  // Determine the version to update to
  if (d_new_version !== null && d_new_version.arg !== null) {
    versionName = (d_new_version.arg as any as String).sval;
  } else if (control.default_version) {
    versionName = control.default_version;
  } else {
    throw ereport(21, $c, 3713, 'ExecAlterExtensionStmt')(errcode(50856066), errmsg("version to install must be specified"));
    versionName = null; // keep compiler quiet
  }
  check_valid_version_name(versionName);
  // If we're already at that version, just say so
  if (strcmp(oldVersionName, versionName) === 0) {
    ereport(18, $c, 3725, 'ExecAlterExtensionStmt')?.(errmsg("version \"%s\" of extension \"%s\" is already installed", versionName, stmt.extname));
    return cloneAs(ObjectAddress, InvalidObjectAddress);
  }
  // Identify the series of update script files we need to execute
  updateVersions = identify_update_path(control, oldVersionName, versionName);
  // Update the pg_extension row and execute the update scripts, one at a
  // time
  ApplyExtensionUpdates(extensionOid, control, oldVersionName, updateVersions, null, false, false);
  return address;
}

/**
 * Apply a series of update scripts as though individual ALTER EXTENSION
 * UPDATE commands had been given, including altering the pg_extension row
 * and dependencies each time.
 *
 * This might be more work than necessary, but it ensures that old update
 * scripts don't break if newer versions have different control parameters.
 */
export function ApplyExtensionUpdates(extensionOid: Oid, pcontrol: ExtensionControlFile, initialVersion: Ptr, updateVersions: List, origSchemaName: Ptr, cascade: boolean, is_create: boolean): void {
  let oldVersionName: Ptr = initialVersion;
  let lcv: ListCell = null;
  for (let lcv__state = { l: updateVersions, i: 0 } as ForEachState; lcv__state.l !== null && lcv__state.i < lcv__state.l.length ? (lcv = ListCell.at(lcv__state.l.elements, lcv__state.i), 1) : (lcv = null, 0); lcv__state.i++) {
    const versionName: Ptr = lcv.ptr_value;
    let control: ExtensionControlFile = null;
    let schemaName: Ptr = null;
    let schemaOid: Oid = 0;
    let requiredExtensions: List = null;
    let requiredSchemas: List = null;
    let extRel: RelationData = null;
    let extScan: SysScanDescData = null;
    let extTup: HeapTupleData = null;
    let extForm: FormData_pg_extension = null;
    let lc: ListCell = null;
    // Fetch parameters for specific version (pcontrol is not changed)
    control = read_extension_aux_control_file(pcontrol, versionName);
    // Find the pg_extension tuple
    extRel = table_open(ExtensionRelationId, RowExclusiveLock);
    const key = allocArray(ScanKeyData, 1);
    ScanKeyInit(key[0], Anum_pg_extension_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(extensionOid));
    extScan = systable_beginscan(extRel, ExtensionOidIndexId, true, null, 1, firstOf(key));
    extTup = systable_getnext(extScan);
    if (extTup === null) { // should not happen
      throw elog(21, $c, 3807, 'ApplyExtensionUpdates')("could not find tuple for extension %u", extensionOid);
    }
    extForm = FormData_pg_extension.of(GETSTRUCT(extTup));
    // Determine the target schema (set by original install)
    schemaOid = extForm.extnamespace;
    LockDatabaseObject(NamespaceRelationId, schemaOid, 0, AccessShareLock);
    schemaName = get_namespace_name(schemaOid);
    if (schemaName === null) {
      throw elog(21, $c, 3820, 'ApplyExtensionUpdates')("cache lookup failed for schema %u", schemaOid);
    }
    const values = newArray<Datum>(8, 0);
    // Modify extrelocatable and extversion in the pg_extension tuple
    fillAs(values, "datum", 0, 64);
    const nulls = newArray(8, false);
    fillAs(nulls, "bool", 0, 8);
    const repl = newArray(8, false);
    fillAs(repl, "bool", 0, 8);
    values[Anum_pg_extension_extrelocatable - 1] = BoolGetDatum(control.relocatable);
    repl[Anum_pg_extension_extrelocatable - 1] = true;
    values[Anum_pg_extension_extversion - 1] = cstring_to_text(versionName) ?? 0;
    repl[Anum_pg_extension_extversion - 1] = true;
    extTup = heap_modify_tuple(extTup, extRel.rd_att, values, nulls, repl);
    CatalogTupleUpdate(extRel, extTup.t_self, extTup);
    systable_endscan(extScan);
    table_close(extRel, RowExclusiveLock);
    // Look up the prerequisite extensions for this version, install them
    // if necessary, and build lists of their OIDs and the OIDs of their
    // target schemas.
    requiredExtensions = null;
    requiredSchemas = null;
    for (let lc__state = { l: control.requires, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const curreq: Ptr = lc.ptr_value;
      let reqext: Oid = 0;
      let reqschema: Oid = 0;
      reqext = get_required_extension(curreq, control.name, origSchemaName, cascade, null, is_create);
      reqschema = get_extension_schema(reqext);
      LockDatabaseObject(NamespaceRelationId, reqschema, 0, AccessShareLock);
      requiredExtensions = lappend_oid(requiredExtensions, reqext);
      requiredSchemas = lappend_oid(requiredSchemas, reqschema);
    }
    // Remove and recreate dependencies on prerequisite extensions
    deleteDependencyRecordsForClass(ExtensionRelationId, extensionOid, ExtensionRelationId, DEPENDENCY_NORMAL);
    const myself = new ObjectAddress();
    myself.classId = ExtensionRelationId;
    myself.objectId = extensionOid;
    myself.objectSubId = 0;
    for (let lc__state = { l: requiredExtensions, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const reqext: Oid = lc.oid_value;
      const otherext = new ObjectAddress();
      otherext.classId = ExtensionRelationId;
      otherext.objectId = reqext;
      otherext.objectSubId = 0;
      recordDependencyOn(myself, otherext, DEPENDENCY_NORMAL);
    }
    if (object_access_hook) {
      RunObjectPostAlterHook(3079, extensionOid, 0, 0, false);
    }
    // Finally, execute the update script file
    execute_extension_script(extensionOid, control, oldVersionName, versionName, requiredSchemas, schemaOid, schemaName);
    // Update prior-version name and loop around.  Since
    // execute_sql_string did a final CommandCounterIncrement, we can
    // update the pg_extension row again.
    oldVersionName = versionName;
  }
}

/**
 * Execute ALTER EXTENSION ADD/DROP
 *
 * Return value is the address of the altered extension.
 *
 * objAddr is an output argument which, if not NULL, is set to the address of
 * the added/dropped object.
 */
export function ExecAlterExtensionContentsStmt(stmt: AlterExtensionContentsStmt, objAddr: ObjectAddress): ObjectAddress {
  const relation = [null] as Arr<RelationData>;
  switch (stmt.objtype) {
    case OBJECT_DATABASE:
    case OBJECT_EXTENSION:
    case OBJECT_INDEX:
    case OBJECT_PUBLICATION:
    case OBJECT_ROLE:
    case OBJECT_STATISTIC_EXT:
    case OBJECT_SUBSCRIPTION:
    case OBJECT_TABLESPACE:
      throw ereport(21, $c, 3939, 'ExecAlterExtensionContentsStmt')(errcode(117833860), errmsg("cannot add an object of this type to an extension"));
      break;
    default:
      // OK
      break;
  }
  let extension = new ObjectAddress();
  // Exclude other mutations of the same extension.  The dependency loop
  // check below assumes no concurrent ALTER EXTENSION SET SCHEMA.
  assignAs(ObjectAddress, extension, get_object_address(OBJECT_EXTENSION, makeString(stmt.extname) as any as Node, relation, ShareUpdateExclusiveLock, false));
  // Permission check: must own extension
  if (!object_ownercheck(ExtensionRelationId, extension.objectId, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_EXTENSION, stmt.extname);
  }
  let object = new ObjectAddress();
  // Translate the parser representation that identifies the object into an
  // ObjectAddress.  get_object_address() will throw an error if the object
  // does not exist, and will also acquire a lock on the object to guard
  // against concurrent DROP and ALTER EXTENSION ADD/DROP operations.
  assignAs(ObjectAddress, object, get_object_address(stmt.objtype, stmt.object, relation, ShareUpdateExclusiveLock, false));
  if (objAddr) {
    assignAs(ObjectAddress, objAddr, object);
  }
  // Permission check: must own target object, too
  check_object_ownership(GetUserId(), stmt.objtype, cloneAs(ObjectAddress, object), stmt.object, relation[0]);
  // Do the update, recursing to any dependent objects
  ExecAlterExtensionContentsRecurse(stmt, cloneAs(ObjectAddress, extension), cloneAs(ObjectAddress, object));
  // Finish up
  if (object_access_hook) {
    RunObjectPostAlterHook(3079, extension.objectId, 0, 0, false);
  }
  // If get_object_address() opened the relation for us, we close it to keep
  // the reference count correct - but we retain any locks acquired by
  // get_object_address() until commit time, to guard against concurrent
  // activity.
  if (relation[0] !== null) {
    relation_close(relation[0], NoLock);
  }
  return extension;
}

/**
 * ExecAlterExtensionContentsRecurse
 *   Subroutine for ExecAlterExtensionContentsStmt
 *
 * Do the bare alteration of object's membership in extension,
 * without permission checks.  Recurse to dependent objects, if any.
 */
export function ExecAlterExtensionContentsRecurse(stmt: AlterExtensionContentsStmt, extension: ObjectAddress, object: ObjectAddress): void {
  let oldExtension: Oid = 0;
  // Check existing extension membership.
  oldExtension = getExtensionOfObject(object.classId, object.objectId);
  if (stmt.action > 0) {
    // ADD, so complain if object is already attached to some extension.
    if (oldExtension !== 0) {
      throw ereport(21, $c, 4021, 'ExecAlterExtensionContentsRecurse')(errcode(325), errmsg("%s is already a member of extension \"%s\"", getObjectDescription(object, false), get_extension_name(oldExtension)));
    }
    // Prevent a schema from being added to an extension if the schema
    // contains the extension.  That would create a dependency loop.
    if (object.classId === NamespaceRelationId && object.objectId === get_extension_schema(extension.objectId)) {
      throw ereport(21, $c, 4033, 'ExecAlterExtensionContentsRecurse')(errcode(325), errmsg("cannot add schema \"%s\" to extension \"%s\" because the schema contains the extension", get_namespace_name(object.objectId), stmt.extname));
    }
    // OK, add the dependency.
    recordDependencyOn(object, extension, DEPENDENCY_EXTENSION);
    // Also record the initial ACL on the object, if any.
    //
    // Note that this will handle the object's ACLs, as well as any ACLs
    // on object subIds.  (In other words, when the object is a table,
    // this will record the table's ACL and the ACLs for the columns on
    // the table, if any).
    recordExtObjInitPriv(object.objectId, object.classId);
  } else {
    // DROP, so complain if it's not a member.
    if (oldExtension !== extension.objectId) {
      throw ereport(21, $c, 4061, 'ExecAlterExtensionContentsRecurse')(errcode(325), errmsg("%s is not a member of extension \"%s\"", getObjectDescription(object, false), stmt.extname));
    }
    // OK, drop the dependency.
    if (deleteDependencyRecordsForClass(object.classId, object.objectId, ExtensionRelationId, DEPENDENCY_EXTENSION) !== 1) {
      throw elog(21, $c, 4073, 'ExecAlterExtensionContentsRecurse')("unexpected number of extension dependency records");
    }
    // If it's a relation, it might have an entry in the extension's
    // extconfig array, which we must remove.
    if (object.classId === RelationRelationId) {
      extension_config_remove(extension.objectId, object.objectId);
    }
    // Remove all the initial ACLs, if any.
    //
    // Note that this will remove the object's ACLs, as well as any ACLs
    // on object subIds.  (In other words, when the object is a table,
    // this will remove the table's ACL and the ACLs for the columns on
    // the table, if any).
    removeExtObjInitPriv(object.objectId, object.classId);
  }
  // Recurse to any dependent objects; currently, this includes the array
  // type of a base type, the multirange type associated with a range type,
  // and the rowtype of a table.
  if (object.classId === TypeRelationId) {
    const depobject = new ObjectAddress();
    depobject.classId = TypeRelationId;
    depobject.objectSubId = 0;
    // If it has an array type, update that too
    depobject.objectId = get_array_type(object.objectId);
    if (depobject.objectId !== 0) {
      ExecAlterExtensionContentsRecurse(stmt, cloneAs(ObjectAddress, extension), cloneAs(ObjectAddress, depobject));
    }
    // If it is a range type, update the associated multirange too
    if (type_is_range(object.objectId)) {
      depobject.objectId = get_range_multirange(object.objectId);
      if (depobject.objectId === 0) {
        throw ereport(21, $c, 4115, 'ExecAlterExtensionContentsRecurse')(errcode(67137668), errmsg("could not find multirange type for data type %s", format_type_be(object.objectId)));
      }
      ExecAlterExtensionContentsRecurse(stmt, cloneAs(ObjectAddress, extension), cloneAs(ObjectAddress, depobject));
    }
  }
  if (object.classId === RelationRelationId) {
    const depobject = new ObjectAddress();
    depobject.classId = TypeRelationId;
    depobject.objectSubId = 0;
    // It might not have a rowtype, but if it does, update that
    depobject.objectId = get_rel_type_id(object.objectId);
    if (depobject.objectId !== 0) {
      ExecAlterExtensionContentsRecurse(stmt, cloneAs(ObjectAddress, extension), cloneAs(ObjectAddress, depobject));
    }
  }
}

/**
 * Read the whole of file into memory.
 *
 * The file contents are returned as a single palloc'd chunk. For convenience
 * of the callers, an extra \0 byte is added to the end.  That is not counted
 * in the length returned into *length.
 */
export function read_whole_file(filename: Ptr, length: Arr<number>): Ptr {
  let buf: Ptr = null;
  let file: FILE = null;
  let bytes_to_read: number = 0;
  const fst = new stat_();
  if (stat(filename, fst) < 0) {
    throw ereport(21, $c, 4152, 'read_whole_file')(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", filename));
  }
  if (fst.st_size > MaxAllocSize - 1) {
    throw ereport(21, $c, 4157, 'read_whole_file')(errcode(261), errmsg("file \"%s\" is too large", filename));
  }
  bytes_to_read = fst.st_size;
  if ((file = AllocateFile(filename, $("r"))) === null) {
    throw ereport(21, $c, 4163, 'read_whole_file')(errcode_for_file_access(), errmsg("could not open file \"%s\" for reading: %m", filename));
  }
  buf = palloc(bytes_to_read + 1);
  bytes_to_read = fread(buf, 1, bytes_to_read, file);
  if (ferror(file)) {
    throw ereport(21, $c, 4173, 'read_whole_file')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", filename));
  }
  FreeFile(file);
  buf.$m.i8[buf.$o + bytes_to_read] = 0 /* \x0 */;
  // On Windows, manually convert Windows-style newlines (\r\n) to the Unix
  // convention of \n only.  This avoids gotchas due to script files
  // possibly getting converted when being transferred between platforms.
  // Ideally we'd do this by using text mode to read the file, but that also
  // causes control-Z to be treated as end-of-file.  Historically we've
  // allowed control-Z in script files, so breaking that seems unwise.
  length[0] = bytes_to_read | 0;
  return buf;
}

export function new_ExtensionControlFile(extname: Ptr): ExtensionControlFile {
  // Set up default values.  Pointer fields are initially null.
  const control: ExtensionControlFile = new ExtensionControlFile();
  control.name = pstrdup(extname);
  control.relocatable = false;
  control.superuser = true;
  control.trusted = false;
  control.encoding = -1;
  return control;
}

/**
 * Search for the basename in the list of paths.
 *
 * Similar to find_in_path but for simplicity does not support custom error
 * messages and expects that paths already have all macros replaced.
 */
export function find_in_paths(basename: Ptr, paths: List): Ptr {
  let cell: ListCell = null;
  for (let cell__state = { l: paths, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const location: ExtensionLocation = cell.ptr_value;
    let path: Ptr = location.loc;
    let full: Ptr = null;
    path = pstrdup(path);
    canonicalize_path(path);
    // only absolute paths
    if (path.$m.i8[path.$o] !== 47 /* \x2f */) {
      throw ereport(21, $c, 4249, 'find_in_paths')(errcode(33579140), errmsg("component in parameter \"%s\" is not an absolute path", "extension_control_path"));
    }
    full = psprintf("%s/%s", path, basename);
    if (pg_file_exists(full)) {
      return full;
    }
    pfree(path);
    pfree(full);
  }
  return null;
}
