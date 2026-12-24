// guc.c
//
// Support for grand unified configuration scheme, including SET
// command, configuration file, and command line options.
//
// This file contains the generic option processing infrastructure.
// guc_funcs.c contains SQL-level functionality, including SET/SHOW
// commands and various system-administration SQL functions.
// guc_tables.c contains the arrays that define all the built-in
// GUC variables.  Code that implements variable-specific behavior
// is scattered around the system in check, assign, and show hooks.
//
// See src/backend/utils/misc/README for more information.
//
//
// Copyright (c) 2000-2026, PostgreSQL Global Development Group
// Written by Peter Eisentraut <peter_e@gmx.net>.
//
// IDENTIFICATION
//   src/backend/utils/misc/guc.c
import { IsInParallelMode } from '../../access/transam/xact.ts';
import { RecoveryInProgress } from '../../access/transam/xlog.ts';
import { pg_parameter_aclcheck } from '../../catalog/aclchk.ts';
import { RunObjectPostAlterHookStr, object_access_hook_str } from '../../catalog/objectaccess.ts';
import { slist_delete } from '../../lib/ilist.ts';
import { pq_beginmessage, pq_endmessage, pq_sendstring } from '../../libpq/pqformat.ts';
import { lappend, list_free } from '../../nodes/list.ts';
import { truncate_identifier } from '../../parser/scansup.ts';
import { AllocateFile, BasicOpenFile, FreeFile, durable_rename, pg_fsync } from '../../storage/file/fd.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { whereToSendOutput } from '../../tcop/postgres.ts';
import { array_ref, array_set, construct_array_builtin } from '../adt/arrayfuncs.ts';
import { parse_bool } from '../adt/bool.ts';
import { GetCurrentTimestamp, set_PgReloadTime } from '../adt/timestamp.ts';
import { cstring_to_text, text_to_cstring } from '../adt/varlena.ts';
import { FlushErrorState, errcode, errcode_for_file_access, errcontext_msg, errdetail, errdetail_internal, errhint, errmsg, errmsg_internal, error_context_stack, set_error_context_stack, write_stderr } from '../error/elog.ts';
import { DataDir, IsUnderPostmaster } from '../init/globals.ts';
import { GetUserId, InLocalUserIdChange, InSecurityRestrictedOperation, Mode, MyBackendType, SetDataDir, process_shared_preload_libraries_in_progress } from '../init/miscinit.ts';
import { GetDatabaseEncodingName } from '../mb/mbutils.ts';
import { FreeConfigVariables, ParseConfigFile, ParseConfigFp, ProcessConfigFile, record_config_file_error } from './guc-file.ts';
import { ConfigOptionIsVisible, ExtractSetVariableArgs } from './guc_funcs.ts';
import { AllowAlterSystem, ConfigFileName, ConfigureNames, HbaFileName, HostsFileName, IdentFileName, in_hot_standby_guc } from './guc_tables.ts';
import { get_stack_depth_rlimit } from './stack_depth.ts';
import { superuser } from './superuser.ts';
import { TopMemoryContext, TopTransactionContext, add_size, pstrdup } from '../mmgr/mcxt.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { appendBinaryStringInfo, appendStringInfoString, initStringInfo, resetStringInfo } from '../../../common/stringinfo.ts';
import { BOOTSTRAP_SUPERUSERID } from '../../../include/catalog/pg_authid_d.ts';
import { TEXTOID, TYPALIGN_INT } from '../../../include/catalog/pg_type_d.ts';
import { dlist_head, dlist_iter, dlist_mutable_iter, slist_head, slist_mutable_iter } from '../../../include/lib/ilist.ts';
import { dlist_delete, dlist_push_tail, slist_delete_current, slist_push_head } from '../../../include/lib/ilist.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { PqMsg_ParameterStatus } from '../../../include/libpq/protocol.ts';
import { B_AUTOVAC_WORKER, BootstrapProcessing, STACK_DEPTH_SLOP } from '../../../include/miscadmin.ts';
import { ACL_ALTER_SYSTEM, ACL_SET, VAR_RESET, VAR_RESET_ALL, VAR_SET_DEFAULT, VAR_SET_VALUE } from '../../../include/nodes/parsenodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { BLCKSZ, XLOG_BLCKSZ } from '../../../include/pg_config.ts';
import { pg_rotate_left32 } from '../../../include/port/pg_bitutils.inline.ts';
import { LWLockPadded, LW_EXCLUSIVE } from '../../../include/storage/lwlock.ts';
import { ENOENT, ENOSPC, ERANGE, INT_MAX, INT_MIN, O_CREAT, O_RDWR, O_TRUNC, _ISspace, stat_ } from '../../../include/system.ts';
import { DestRemote } from '../../../include/tcop/dest.ts';
import { ACLCHECK_OK } from '../../../include/utils/acl.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { CONF_FILE_START_DEPTH } from '../../../include/utils/conffiles.ts';
import { DEBUG3, DEBUG5, ERROR, ErrorContextCallback, FATAL, LOG, PANIC, WARNING } from '../../../include/utils/elog.ts';
import { ERRCODE_INVALID_PARAMETER_VALUE } from '../../../include/utils/errcodes.ts';
import { ConfigVariable, GUC_ACTION_LOCAL, GUC_ACTION_SAVE, GUC_ACTION_SET, GUC_ALLOW_IN_PARALLEL, GUC_CUSTOM_PLACEHOLDER, GUC_DISALLOW_IN_AUTO_FILE, GUC_DISALLOW_IN_FILE, GUC_EXPLAIN, GUC_IS_NAME, GUC_LIST_QUOTE, GUC_NOT_IN_SAMPLE, GUC_NOT_WHILE_SEC_REST, GUC_NO_RESET, GUC_NO_RESET_ALL, GUC_NO_SHOW_ALL, GUC_QUALIFIER_SEPARATOR, GUC_REPORT, GUC_UNIT, GUC_UNIT_BLOCKS, GUC_UNIT_BYTE, GUC_UNIT_KB, GUC_UNIT_MB, GUC_UNIT_MEMORY, GUC_UNIT_MIN, GUC_UNIT_MS, GUC_UNIT_S, GUC_UNIT_XBLOCKS, PGC_BACKEND, PGC_INTERNAL, PGC_POSTMASTER, PGC_SIGHUP, PGC_SUSET, PGC_SU_BACKEND, PGC_S_CLIENT, PGC_S_DATABASE, PGC_S_DATABASE_USER, PGC_S_DEFAULT, PGC_S_DYNAMIC_DEFAULT, PGC_S_ENV_VAR, PGC_S_FILE, PGC_S_GLOBAL, PGC_S_INTERACTIVE, PGC_S_OVERRIDE, PGC_S_SESSION, PGC_S_TEST, PGC_S_USER, PGC_USERSET, config_enum_entry } from '../../../include/utils/guc.ts';
import { CUSTOM_OPTIONS, GUC_IS_IN_FILE, GUC_LOCAL, GUC_NEEDS_REPORT, GUC_PENDING_RESTART, GUC_SAVE, GUC_SET, GUC_SET_LOCAL, GucStack, PGC_BOOL, PGC_ENUM, PGC_INT, PGC_REAL, PGC_STRING, config_handle, config_var_val, config_var_value } from '../../../include/utils/guc_tables.ts';
import { HASHCTL, HASH_COMPARE, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_ENTER_NULL, HASH_FIND, HASH_FUNCTION, HASH_REMOVE, HASH_SEQ_STATUS } from '../../../include/utils/hsearch.ts';
import { MCXT_ALLOC_NO_OOM } from '../../../include/utils/palloc.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { make_absolute_path } from '../../../port/path.ts';
import { pg_strcasecmp } from '../../../port/pgstrcasecmp.ts';
import { escape_single_quotes_ascii } from '../../../port/quotes.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, VaList, allocSome, arrAt, charArray, containerOf, copyAs, elemAt, fillAs, firstOf, memOf, memcpy, newArray, newBytes, offOf, poke, ptrTo, rawAt, readI32, samePtr, scalarBox, setArr, structArray, toBytes, toInt8, typed, zeroArr } from '../../../runtime/c.ts';
import { DatumGetPointer } from '../../../runtime/datum.ts';
import { catchError, elog, ereport, rethrow, tryEnd, tryStart } from '../../../runtime/error.ts';
import { hash_create, hash_get_num_entries, hash_search, hash_seq_init, hash_seq_search } from '../../../runtime/hash.ts';
import { close, rename, stat, unlink, write } from '../../../runtime/io.ts';
import { __ctype_b_loc, abs, errno, fabs, free, rint, set_errno, strchr, strcmp, strcspn, strlcpy, strlen, strncmp, strtod, strtol } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, MemoryContextAllocExtended, palloc, pfree, repalloc_extended } from '../../../runtime/memory.ts';
import { pg_snprintf, pg_sprintf, pg_vsnprintf } from '../../../runtime/printf.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import { fgetc, fputc, fread, fwrite, pg_fprintf } from '../../../runtime/stdio.ts';
import { getenv } from '../../../runtime/sys.ts';
import { pg_timezone_initialize } from '../../../timezone/pgtz.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { AlterSystemStmt } from '../../../include/nodes/parsenodes.ts';
import type { ForBothState, ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { AclResult } from '../../../include/utils/acl.ts';
import type { GucAction, GucBoolAssignHook, GucBoolCheckHook, GucContext, GucEnumAssignHook, GucEnumCheckHook, GucIntAssignHook, GucIntCheckHook, GucRealAssignHook, GucRealCheckHook, GucShowHook, GucSource, GucStringAssignHook, GucStringCheckHook } from '../../../include/utils/guc.ts';
import type { config_bool, config_enum, config_int, config_real, config_string } from '../../../include/utils/guc_tables.ts';
import type { HTAB } from '../../../runtime/hash.ts';
import type { FILE } from '../../../runtime/stdio.ts';

export const MAX_UNIT_LEN = 3;
export const REALTYPE_PRECISION = 17;

export class unit_conversion extends Struct {
  unit: Ptr = newBytes(4);
  /** GUC_UNIT_XXX */
  base_unit: number = 0;
  /** Factor for converting unit -> base_unit */
  multiplier: number = 0;
  $copy(s: any): void { setArr(this.unit, s.unit, 4); this.base_unit = s.base_unit; this.multiplier = s.multiplier; }
  $clear(): void { zeroArr(this.unit, "mem", 4, null); this.base_unit = 0; this.multiplier = 0; }
  static at(p: unit_conversion, i: number): unit_conversion { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["unit", 0, "mem[]", 4], ["base_unit", 4, "i32", 0], ["multiplier", 8, "f64", 0]];
}

/**
 * We use a dynahash table to look up GUCs by name, or to iterate through
 * all the GUCs.  The gucname field is redundant with gucvar->name, but
 * dynahash makes it too painful to not store the hash key separately.
 */
export class GUCHashEntry extends Struct {
  /** hash key */
  gucname: Ptr = null;
  /** -> GUC's defining structure */
  gucvar: config_handle = null;
  $copy(s: any): void { this.gucname = s.gucname; this.gucvar = s.gucvar; }
  $clear(): void { this.gucname = null; this.gucvar = null; }
  static at(p: GUCHashEntry, i: number): GUCHashEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["gucname", 0, "ptr", 0], ["gucvar", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'guc.c';

// Precision with which REAL type guc values are to be printed for GUC
// serialization.
// Safe search path when executing code as the table owner, such as during
// maintenance operations.
export let GUC_check_errcode_value: number = 0;
export function set_GUC_check_errcode_value(v: number): number { return (GUC_check_errcode_value = v); }

export let reserved_class_prefix: List = null;
export function set_reserved_class_prefix(v: List): List { return (reserved_class_prefix = v); }

// global variables for check hook support
export let GUC_check_errmsg_string: Ptr = null;
export function set_GUC_check_errmsg_string(v: Ptr): Ptr { return (GUC_check_errmsg_string = v); }

export let GUC_check_errdetail_string: Ptr = null;
export function set_GUC_check_errdetail_string(v: Ptr): Ptr { return (GUC_check_errdetail_string = v); }

export let GUC_check_errhint_string: Ptr = null;
export function set_GUC_check_errhint_string(v: Ptr): Ptr { return (GUC_check_errhint_string = v); }

// Unit conversion tables.
//
// There are two tables, one for memory units, and another for time units.
// For each supported conversion from one unit to another, we have an entry
// in the table.
//
// To keep things simple, and to avoid possible roundoff error,
// conversions are never chained.  There needs to be a direct conversion
// between all units (of the same type).
//
// The conversions for each base unit must be kept in order from greatest to
// smallest human-friendly unit; convert_xxx_from_base_unit() rely on that.
// (The order of the base-unit groups does not matter.)
// length of longest recognized unit string
// unit, as a string, like "kB" or
// "min"
// GUC_UNIT_XXX
// Factor for converting unit -> base_unit
// Ensure that the constants in the tables don't overflow or underflow
export let memory_units_hint: Ptr = $("Valid units for this parameter are \"B\", \"kB\", \"MB\", \"GB\", and \"TB\".");
export function set_memory_units_hint(v: Ptr): Ptr { return (memory_units_hint = v); }

export const memory_unit_conversion_table: unit_conversion[] = structArray(unit_conversion, 26, [{ unit: charArray("TB", 4), base_unit: GUC_UNIT_BYTE, multiplier: 1024 * 1024 * 1024 * 1024 }, { unit: charArray("GB", 4), base_unit: GUC_UNIT_BYTE, multiplier: 1024 * 1024 * 1024 }, { unit: charArray("MB", 4), base_unit: GUC_UNIT_BYTE, multiplier: 1024 * 1024 }, { unit: charArray("kB", 4), base_unit: GUC_UNIT_BYTE, multiplier: 1024 }, { unit: charArray("B", 4), base_unit: GUC_UNIT_BYTE, multiplier: 1 }, { unit: charArray("TB", 4), base_unit: GUC_UNIT_KB, multiplier: 1024 * 1024 * 1024 }, { unit: charArray("GB", 4), base_unit: GUC_UNIT_KB, multiplier: 1024 * 1024 }, { unit: charArray("MB", 4), base_unit: GUC_UNIT_KB, multiplier: 1024 }, { unit: charArray("kB", 4), base_unit: GUC_UNIT_KB, multiplier: 1 }, { unit: charArray("B", 4), base_unit: GUC_UNIT_KB, multiplier: 1 / 1024 }, { unit: charArray("TB", 4), base_unit: GUC_UNIT_MB, multiplier: 1024 * 1024 }, { unit: charArray("GB", 4), base_unit: GUC_UNIT_MB, multiplier: 1024 }, { unit: charArray("MB", 4), base_unit: GUC_UNIT_MB, multiplier: 1 }, { unit: charArray("kB", 4), base_unit: GUC_UNIT_MB, multiplier: 1 / 1024 }, { unit: charArray("B", 4), base_unit: GUC_UNIT_MB, multiplier: 1 / (1024 * 1024) }, { unit: charArray("TB", 4), base_unit: GUC_UNIT_BLOCKS, multiplier: 1024 * 1024 * 1024 / Math.trunc(BLCKSZ / 1024) }, { unit: charArray("GB", 4), base_unit: GUC_UNIT_BLOCKS, multiplier: 1024 * 1024 / Math.trunc(BLCKSZ / 1024) }, { unit: charArray("MB", 4), base_unit: GUC_UNIT_BLOCKS, multiplier: 1024 / Math.trunc(BLCKSZ / 1024) }, { unit: charArray("kB", 4), base_unit: GUC_UNIT_BLOCKS, multiplier: 1 / Math.trunc(BLCKSZ / 1024) }, { unit: charArray("B", 4), base_unit: GUC_UNIT_BLOCKS, multiplier: 1 / BLCKSZ }, { unit: charArray("TB", 4), base_unit: GUC_UNIT_XBLOCKS, multiplier: 1024 * 1024 * 1024 / Math.trunc(XLOG_BLCKSZ / 1024) }, { unit: charArray("GB", 4), base_unit: GUC_UNIT_XBLOCKS, multiplier: 1024 * 1024 / Math.trunc(XLOG_BLCKSZ / 1024) }, { unit: charArray("MB", 4), base_unit: GUC_UNIT_XBLOCKS, multiplier: 1024 / Math.trunc(XLOG_BLCKSZ / 1024) }, { unit: charArray("kB", 4), base_unit: GUC_UNIT_XBLOCKS, multiplier: 1 / Math.trunc(XLOG_BLCKSZ / 1024) }, { unit: charArray("B", 4), base_unit: GUC_UNIT_XBLOCKS, multiplier: 1 / XLOG_BLCKSZ }, { unit: charArray("", 4) }]);

// end of table marker
export let time_units_hint: Ptr = $("Valid units for this parameter are \"us\", \"ms\", \"s\", \"min\", \"h\", and \"d\".");
export function set_time_units_hint(v: Ptr): Ptr { return (time_units_hint = v); }

export const time_unit_conversion_table: unit_conversion[] = structArray(unit_conversion, 19, [{ unit: charArray("d", 4), base_unit: GUC_UNIT_MS, multiplier: 86400000 }, { unit: charArray("h", 4), base_unit: GUC_UNIT_MS, multiplier: 3600000 }, { unit: charArray("min", 4), base_unit: GUC_UNIT_MS, multiplier: 60000 }, { unit: charArray("s", 4), base_unit: GUC_UNIT_MS, multiplier: 1000 }, { unit: charArray("ms", 4), base_unit: GUC_UNIT_MS, multiplier: 1 }, { unit: charArray("us", 4), base_unit: GUC_UNIT_MS, multiplier: 1 / 1000 }, { unit: charArray("d", 4), base_unit: GUC_UNIT_S, multiplier: 86400 }, { unit: charArray("h", 4), base_unit: GUC_UNIT_S, multiplier: 3600 }, { unit: charArray("min", 4), base_unit: GUC_UNIT_S, multiplier: 60 }, { unit: charArray("s", 4), base_unit: GUC_UNIT_S, multiplier: 1 }, { unit: charArray("ms", 4), base_unit: GUC_UNIT_S, multiplier: 1 / 1000 }, { unit: charArray("us", 4), base_unit: GUC_UNIT_S, multiplier: 1 / 1000000 }, { unit: charArray("d", 4), base_unit: GUC_UNIT_MIN, multiplier: 1440 }, { unit: charArray("h", 4), base_unit: GUC_UNIT_MIN, multiplier: 60 }, { unit: charArray("min", 4), base_unit: GUC_UNIT_MIN, multiplier: 1 }, { unit: charArray("s", 4), base_unit: GUC_UNIT_MIN, multiplier: 1 / 60 }, { unit: charArray("ms", 4), base_unit: GUC_UNIT_MIN, multiplier: 1 / 60000 }, { unit: charArray("us", 4), base_unit: GUC_UNIT_MIN, multiplier: 1 / 60000000 }, { unit: charArray("", 4) }]);

// end of table marker
// To allow continued support of obsolete names for GUC variables, we apply
// the following mappings to any unrecognized name.  Note that an old name
// should be mapped to a new one only if the new variable has very similar
// semantics to the old.
export const map_old_guc_names: Arr<Ptr> = [$("sort_mem"), $("work_mem"), $("vacuum_mem"), $("maintenance_work_mem"), $("ssl_ecdh_curve"), $("ssl_groups"), null];

// Memory context holding all GUC-related data
export let GUCMemoryContext: MemoryContextData = null;
export function set_GUCMemoryContext(v: MemoryContextData): MemoryContextData { return (GUCMemoryContext = v); }

// We use a dynahash table to look up GUCs by name, or to iterate through
// all the GUCs.  The gucname field is redundant with gucvar->name, but
// dynahash makes it too painful to not store the hash key separately.
// hash key
// -> GUC's defining structure
export let guc_hashtab: HTAB = null; // entries are GUCHashEntrys
export function set_guc_hashtab(v: HTAB): HTAB { return (guc_hashtab = v); }

// In addition to the hash table, variables having certain properties are
// linked into these lists, so that we can find them without scanning the
// whole hash table.  In most applications, only a small fraction of the
// GUCs appear in these lists at any given time.  The usage of the stack
// and report lists is stylized enough that they can be slists, but the
// nondef list has to be a dlist to avoid O(N) deletes in common cases.
export const guc_nondef_list: dlist_head = new dlist_head();

// list of variables that have source
// different from PGC_S_DEFAULT
export const guc_stack_list: slist_head = new slist_head();

// list of variables that have non-NULL
// stack
export const guc_report_list: slist_head = new slist_head();

// list of variables that have the
// GUC_NEEDS_REPORT bit set in status
export let reporting_enabled: boolean = false; // true to enable GUC_REPORT
export function set_reporting_enabled(v: boolean): boolean { return (reporting_enabled = v); }

export let GUCNestLevel: number = 0; // 1 when in main transaction
export function set_GUCNestLevel(v: number): number { return (GUCNestLevel = v); }

/**
 * This function handles both actual config file (re)loads and execution of
 * show_all_file_settings() (i.e., the pg_file_settings view).  In the latter
 * case we don't apply any of the settings, but we make all the usual validity
 * checks, and we return the ConfigVariable list so that it can be printed out
 * by show_all_file_settings().
 */
export function ProcessConfigFileInternal(context: GucContext, applySettings: boolean, elevel: number): ConfigVariable {
  let error: boolean = false;
  let applying: boolean = false;
  let ConfFileWithError: Ptr = null;
  let head = [null] as Arr<ConfigVariable>;
  let tail = [null] as Arr<ConfigVariable>;
  let status: HASH_SEQ_STATUS;
  let hentry: GUCHashEntry = null;
  bail_out: {
    error = false;
    applying = false;
    status = new HASH_SEQ_STATUS();
    // Parse the main config file into a list of option names and values
    ConfFileWithError = ConfigFileName;
    head[0] = tail[0] = null;
    if (!ParseConfigFile(ConfigFileName, true, null, 0, CONF_FILE_START_DEPTH, elevel, head, tail)) {
      // Syntax error(s) detected in the file, so bail out
      error = true;
      break bail_out;
    }
    // Parse the PG_AUTOCONF_FILENAME file, if present, after the main file to
    // replace any parameters set by ALTER SYSTEM command.  Because this file
    // is in the data directory, we can't read it until the DataDir has been
    // set.
    if (DataDir) {
      if (!ParseConfigFile($("postgresql.auto.conf"), false, null, 0, CONF_FILE_START_DEPTH, elevel, head, tail)) {
        // Syntax error(s) detected in the file, so bail out
        error = true;
        ConfFileWithError = $("postgresql.auto.conf");
        break bail_out;
      }
    } else {
      // If DataDir is not set, the PG_AUTOCONF_FILENAME file cannot be
      // read.  In this case, we don't want to accept any settings but
      // data_directory from postgresql.conf, because they might be
      // overwritten with settings in the PG_AUTOCONF_FILENAME file which
      // will be read later. OTOH, since data_directory isn't allowed in the
      // PG_AUTOCONF_FILENAME file, it will never be overwritten later.
      let newlist: ConfigVariable = null;
      // Prune all items except the last "data_directory" from the list.
      for (let item: ConfigVariable = head[0]; item; item = item.next) {
        if (!item.ignore && strcmp(item.name, $("data_directory")) === 0) {
          newlist = item;
        }
      }
      if (newlist) {
        newlist.next = null;
      }
      head[0] = tail[0] = newlist;
      // Quick exit if data_directory is not present in file.
      //
      // We need not do any further processing, in particular we don't set
      // PgReloadTime; that will be set soon by subsequent full loading of
      // the config file.
      if (head[0] === null) {
        break bail_out;
      }
    }
    // Mark all extant GUC variables as not present in the config file. We
    // need this so that we can tell below which ones have been removed from
    // the file since we last processed it.
    hash_seq_init(status, guc_hashtab);
    while ((hentry = hash_seq_search(status)) !== null) {
      const gconf: config_handle = hentry.gucvar;
      gconf.status &= ~GUC_IS_IN_FILE;
    }
    // Check if all the supplied option names are valid, as an additional
    // quasi-syntactic check on the validity of the config file.  It is
    // important that the postmaster and all backends agree on the results of
    // this phase, else we will have strange inconsistencies about which
    // processes accept a config file update and which don't.  Hence, unknown
    // custom variable names have to be accepted without complaint.  For the
    // same reason, we don't attempt to validate the options' values here.
    //
    // In addition, the GUC_IS_IN_FILE flag is set on each existing GUC
    // variable mentioned in the file; and we detect duplicate entries in the
    // file and mark the earlier occurrences as ignorable.
    for (let item: ConfigVariable = head[0]; item; item = item.next) {
      let record: config_handle = null;
      // Ignore anything already marked as ignorable
      if (item.ignore) {
        continue;
      }
      // Try to find the variable; but do not create a custom placeholder if
      // it's not there already.
      record = find_option(item.name, false, true, elevel);
      if (record) {
        // If it's already marked, then this is a duplicate entry
        if (record.status & GUC_IS_IN_FILE) {
          // Mark the earlier occurrence(s) as dead/ignorable.  We could
          // avoid the O(N^2) behavior here with some additional state,
          // but it seems unlikely to be worth the trouble.
          for (let pitem: ConfigVariable = head[0]; pitem !== item; pitem = pitem.next) {
            if (!pitem.ignore && strcmp(pitem.name, item.name) === 0) {
              pitem.ignore = true;
            }
          }
        }
        // Now mark it as present in file
        record.status |= GUC_IS_IN_FILE;
      } else if (!valid_custom_variable_name(item.name)) {
        // Invalid non-custom variable, so complain
        ereport(elevel, $c, 426, 'ProcessConfigFileInternal')?.(errcode(67137668), errmsg("unrecognized configuration parameter \"%s\" in file \"%s\" line %d", item.name, item.filename, item.sourceline));
        item.errmsg = pstrdup($("unrecognized configuration parameter"));
        error = true;
        ConfFileWithError = item.filename;
      }
    }
    // If we've detected any errors so far, we don't want to risk applying any
    // changes.
    if (error) {
      break bail_out;
    }
    // Otherwise, set flag that we're beginning to apply changes
    applying = true;
    // Check for variables having been removed from the config file, and
    // revert their reset values (and perhaps also effective values) to the
    // boot-time defaults.  If such a variable can't be changed after startup,
    // report that and continue.
    hash_seq_init(status, guc_hashtab);
    while ((hentry = hash_seq_search(status)) !== null) {
      const gconf: config_handle = hentry.gucvar;
      if (gconf.reset_source !== PGC_S_FILE || (gconf.status & GUC_IS_IN_FILE) !== 0) {
        continue;
      }
      if (gconf.context < PGC_SIGHUP) {
        // The removal can't be effective without a restart
        gconf.status |= GUC_PENDING_RESTART;
        ereport(elevel, $c, 465, 'ProcessConfigFileInternal')?.(errcode(33685829), errmsg("parameter \"%s\" cannot be changed without restarting the server", gconf.name));
        record_config_file_error(psprintf("parameter \"%s\" cannot be changed without restarting the server", gconf.name), null, 0, head, tail);
        error = true;
        continue;
      }
      // No more to do if we're just doing show_all_file_settings()
      if (!applySettings) {
        continue;
      }
      // Reset any "file" sources to "default", else set_config_option will
      // not override those settings.
      if (gconf.reset_source === PGC_S_FILE) {
        gconf.reset_source = PGC_S_DEFAULT;
      }
      if (gconf.source === PGC_S_FILE) {
        set_guc_source(gconf, PGC_S_DEFAULT);
      }
      for (let stack: GucStack = gconf.stack; stack; stack = stack.prev) {
        if (stack.source === PGC_S_FILE) {
          stack.source = PGC_S_DEFAULT;
        }
      }
      // Now we can re-apply the wired-in default (i.e., the boot_val)
      if (set_config_option(gconf.name, null, context, PGC_S_DEFAULT, GUC_ACTION_SET, true, 0, false) > 0) {
        // Log the change if appropriate
        if (context === PGC_SIGHUP) {
          ereport(elevel, $c, 502, 'ProcessConfigFileInternal')?.(errmsg("parameter \"%s\" removed from configuration file, reset to default", gconf.name));
        }
      }
    }
    // Restore any variables determined by environment variables or
    // dynamically-computed defaults.  This is a no-op except in the case
    // where one of these had been in the config file and is now removed.
    //
    // In particular, we *must not* do this during the postmaster's initial
    // loading of the file, since the timezone functions in particular should
    // be run only after initialization is complete.
    //
    // XXX this is an unmaintainable crock, because we have to know how to set
    // (or at least what to call to set) every non-PGC_INTERNAL variable that
    // could potentially have PGC_S_DYNAMIC_DEFAULT or PGC_S_ENV_VAR source.
    if (context === PGC_SIGHUP && applySettings) {
      InitializeGUCOptionsFromEnvironment();
      pg_timezone_abbrev_initialize();
      // this selects SQL_ASCII in processes not connected to a database
      SetConfigOption($("client_encoding"), GetDatabaseEncodingName(), PGC_BACKEND, PGC_S_DYNAMIC_DEFAULT);
    }
    // Now apply the values from the config file.
    for (let item: ConfigVariable = head[0]; item; item = item.next) {
      let pre_value: Ptr = null;
      let scres: number = 0;
      // Ignore anything marked as ignorable
      if (item.ignore) {
        continue;
      }
      // In SIGHUP cases in the postmaster, we want to report changes
      if (context === PGC_SIGHUP && applySettings && !IsUnderPostmaster) {
        let preval: Ptr = GetConfigOption(item.name, true, false);
        // If option doesn't exist yet or is NULL, treat as empty string
        if (preval === null) {
          preval = $("");
        }
        // must dup, else might have dangling pointer below
        pre_value = pstrdup(preval);
      }
      scres = set_config_option(item.name, item.value, context, PGC_S_FILE, GUC_ACTION_SET, applySettings, 0, false);
      if (scres > 0) {
        // variable was updated, so log the change if appropriate
        if (pre_value) {
          let post_value: Ptr = GetConfigOption(item.name, true, false);
          if (post_value === null) {
            post_value = $("");
          }
          if (strcmp(pre_value, post_value) !== 0) {
            ereport(elevel, $c, 567, 'ProcessConfigFileInternal')?.(errmsg("parameter \"%s\" changed to \"%s\"", item.name, item.value));
          }
        }
        item.applied = true;
      } else if (scres === 0) {
        error = true;
        item.errmsg = pstrdup($("setting could not be applied"));
        ConfFileWithError = item.filename;
      } else {
        // no error, but variable's active value was not changed
        item.applied = true;
      }
      // We should update source location unless there was an error, since
      // even if the active value didn't change, the reset value might have.
      // (In the postmaster, there won't be a difference, but it does matter
      // in backends.)
      if (scres !== 0 && applySettings) {
        set_config_sourcefile(item.name, item.filename, item.sourceline);
      }
      if (pre_value) {
        pfree(pre_value);
      }
    }
    // Remember when we last successfully loaded the config file.
    if (applySettings) {
      set_PgReloadTime(GetCurrentTimestamp());
    }
  }
  if (error && applySettings) {
    // During postmaster startup, any error is fatal
    if (context === PGC_POSTMASTER) {
      throw ereport(21, $c, 608, 'ProcessConfigFileInternal')(errcode(22), errmsg("configuration file \"%s\" contains errors", ConfFileWithError));
    } else if (applying) {
      ereport(elevel, $c, 613, 'ProcessConfigFileInternal')?.(errcode(22), errmsg("configuration file \"%s\" contains errors; unaffected changes were applied", ConfFileWithError));
    } else {
      ereport(elevel, $c, 618, 'ProcessConfigFileInternal')?.(errcode(22), errmsg("configuration file \"%s\" contains errors; no changes were applied", ConfFileWithError));
    }
  }
  // Successful or otherwise, return the collected data list
  return head[0];
}

/**
 * Some infrastructure for GUC-related memory allocation
 *
 * These functions are generally modeled on libc's malloc/realloc/etc,
 * but any OOM issue is reported at the specified elevel.
 * (Thus, control returns only if that's less than ERROR.)
 */
export function guc_malloc(elevel: number, size: number): any {
  let data: any = null;
  data = MemoryContextAllocExtended(GUCMemoryContext, size, MCXT_ALLOC_NO_OOM);
  if (data === null) {
    ereport(elevel, $c, 644, 'guc_malloc')?.(errcode(8389), errmsg("out of memory"));
  }
  return data;
}

export function guc_realloc(elevel: number, old: any, size: number): any {
  let data: any = null;
  if (old !== null) {
    // This is to help catch old code that malloc's GUC data.
    data = repalloc_extended(old, size, MCXT_ALLOC_NO_OOM);
  } else {
    // Like realloc(3), but not like repalloc(), we allow old == NULL.
    data = MemoryContextAllocExtended(GUCMemoryContext, size, MCXT_ALLOC_NO_OOM);
  }
  if (data === null) {
    ereport(elevel, $c, 669, 'guc_realloc')?.(errcode(8389), errmsg("out of memory"));
  }
  return data;
}

export function guc_strdup(elevel: number, src: Ptr): Ptr {
  let data: Ptr = null;
  const len: number = strlen(src) + 1;
  data = guc_malloc(elevel, len);
  if (data !== null) {
    memcpy(data, src, len);
  }
  return data;
}

export function guc_free(ptr: any): void {
  // Historically, GUC-related code has relied heavily on the ability to do
  // free(NULL), so we allow that here even though pfree() doesn't.
  if (ptr !== null) {
    // This is to help catch old code that malloc's GUC data.
    pfree(ptr);
  }
}

/** Detect whether strval is referenced anywhere in a GUC string item */
export function string_field_used(conf: config_handle, strval: Ptr): boolean {
  if (samePtr(strval, conf._string.variable[0]) || samePtr(strval, conf._string.reset_val) || samePtr(strval, conf._string.boot_val)) {
    return true;
  }
  for (let stack: GucStack = conf.stack; stack; stack = stack.prev) {
    if (samePtr(strval, stack.prior.val.stringval) || samePtr(strval, stack.masked.val.stringval)) {
      return true;
    }
  }
  return false;
}

/**
 * Support for assigning to a field of a string GUC item.  Free the prior
 * value if it's not referenced anywhere else in the item (including stacked
 * states).
 */
export function set_string_field(conf: config_handle, field: Arr<Ptr>, newval: Ptr): void {
  const oldval: Ptr = field[0];
  // Do the assignment
  field[0] = newval;
  // Free old value if it's not NULL and isn't referenced anymore
  if (oldval !== null && !string_field_used(conf, oldval)) {
    guc_free(oldval);
  }
}

/** Detect whether an "extra" struct is referenced anywhere in a GUC item */
export function extra_field_used(gconf: config_handle, extra: any): boolean {
  if (samePtr(extra, gconf.extra)) {
    return true;
  }
  if (samePtr(extra, gconf.reset_extra)) {
    return true;
  }
  for (let stack: GucStack = gconf.stack; stack; stack = stack.prev) {
    if (samePtr(extra, stack.prior.extra) || samePtr(extra, stack.masked.extra)) {
      return true;
    }
  }
  return false;
}

/**
 * Support for assigning to an "extra" field of a GUC item.  Free the prior
 * value if it's not referenced anywhere else in the item (including stacked
 * states).
 */
export function set_extra_field(gconf: config_handle, field: Arr<any>, newval: any): void {
  const oldval: any = field[0];
  // Do the assignment
  field[0] = newval;
  // Free old value if it's not NULL and isn't referenced anymore
  if (oldval !== null && !extra_field_used(gconf, oldval)) {
    guc_free(oldval);
  }
}

/**
 * Support for copying a variable's active value into a stack entry.
 * The "extra" field associated with the active value is copied, too.
 *
 * NB: be sure stringval and extra fields of a new stack entry are
 * initialized to NULL before this is used, else we'll try to guc_free() them.
 */
export function set_stack_value(gconf: config_handle, val: config_var_value): void {
  switch (gconf.vartype) {
    case PGC_BOOL:
      val.val.boolval = gconf._bool.variable[0];
      break;
    case PGC_INT:
      val.val.intval = gconf._int.variable[0];
      break;
    case PGC_REAL:
      val.val.realval = gconf._real.variable[0];
      break;
    case PGC_STRING:
      set_string_field(gconf, val.val.stringval$, gconf._string.variable[0]);
      break;
    case PGC_ENUM:
      val.val.enumval = gconf._enum.variable[0];
      break;
  }
  set_extra_field(gconf, val.extra$, gconf.extra);
}

/**
 * Support for discarding a no-longer-needed value in a stack entry.
 * The "extra" field associated with the stack entry is cleared, too.
 */
export function discard_stack_value(gconf: config_handle, val: config_var_value): void {
  switch (gconf.vartype) {
    case PGC_BOOL:
    case PGC_INT:
    case PGC_REAL:
    case PGC_ENUM:
      // no need to do anything
      break;
    case PGC_STRING:
      set_string_field(gconf, val.val.stringval$, null);
      break;
  }
  set_extra_field(gconf, val.extra$, null);
}

/**
 * Fetch a palloc'd, sorted array of GUC struct pointers
 *
 * The array length is returned into *num_vars.
 */
export function get_guc_variables(num_vars: Arr<number>): Arr<config_handle> {
  let result: Arr<config_handle> = null;
  let hentry: GUCHashEntry = null;
  let i: number = 0;
  num_vars[0] = Number(BigInt.asIntN(32, hash_get_num_entries(guc_hashtab)));
  result = newArray(num_vars[0], null);
  // Extract pointers from the hash table
  i = 0;
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, guc_hashtab);
  while ((hentry = hash_seq_search(status)) !== null) {
    result[i++] = hentry.gucvar;
  }
  // Sort by name
  pg_qsort(result, num_vars[0], 8, guc_var_compare);
  return result;
}

/**
 * Build the GUC hash table.  This is split out so that help_config.c can
 * extract all the variables without running all of InitializeGUCOptions.
 * It's not meant for use anyplace else.
 */
export function build_guc_variables(): void {
  let size_vars: number = 0;
  let num_vars: number = 0;
  let hentry: GUCHashEntry = null;
  const found = [false];
  // Create the memory context that will hold all GUC-related data.
  GUCMemoryContext = AllocSetContextCreateInternal(TopMemoryContext, $("GUCMemoryContext"), 0, 8192, 8388608);
  // Count all the built-in variables.
  for (let i: number = 0; ConfigureNames[i].name; i++) {
    num_vars++;
  }
  // Create hash table with 20% slack
  size_vars = num_vars + Math.trunc(num_vars / 4);
  const hash_ctl = new HASHCTL();
  hash_ctl.keysize = 8;
  hash_ctl.entrysize = GUCHashEntry.$size, hash_ctl.$entry = GUCHashEntry;
  hash_ctl.hash = guc_name_hash;
  hash_ctl.match = guc_name_match;
  hash_ctl.hcxt = GUCMemoryContext;
  guc_hashtab = hash_create($("GUC hash table"), BigInt(size_vars), hash_ctl, HASH_ELEM | HASH_FUNCTION | HASH_COMPARE | HASH_CONTEXT);
  for (let i: number = 0; ConfigureNames[i].name; i++) {
    const gucvar: config_handle = ConfigureNames[i];
    hentry = hash_search(guc_hashtab, gucvar.name$, HASH_ENTER, found);
    hentry.gucvar = gucvar;
  }
}

/**
 * Add a new GUC variable to the hash of known variables. The
 * hash is expanded if needed.
 */
export function add_guc_variable(var_: config_handle, elevel: number): boolean {
  let hentry: GUCHashEntry = null;
  const found = [false];
  hentry = hash_search(guc_hashtab, var_.name$, HASH_ENTER_NULL, found);
  if (hentry === null) {
    ereport(elevel, $c, 939, 'add_guc_variable')?.(errcode(8389), errmsg("out of memory"));
    return false; // out of memory
  }
  hentry.gucvar = var_;
  return true;
}

/**
 * Decide whether a proposed custom variable name is allowed.
 *
 * It must be two or more identifiers separated by dots, where the rules
 * for what is an identifier agree with scan.l.  (If you change this rule,
 * adjust the errdetail in assignable_custom_variable_name().)
 */
export function valid_custom_variable_name(name: Ptr): boolean {
  let saw_sep: boolean = false;
  let name_start: boolean = true;
  for (let p$: Mem = memOf(name), p = offOf(name); p$.i8[p]; ptrTo(p$, p++)) {
    if (p$.i8[p] === GUC_QUALIFIER_SEPARATOR) {
      if (name_start) {
        return false; // empty name component
      }
      saw_sep = true;
      name_start = true;
    } else if (strchr($("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_"), p$.i8[p]) !== null || (p$.i8[p] & 0xff & 0x80) !== 0) {
      // okay as first or non-first character
      name_start = false;
    } else if (!name_start && strchr($("0123456789$"), p$.i8[p]) !== null) {
    } else {
      // okay as non-first character
      return false;
    }
  }
  if (name_start) {
    return false; // empty name component
  }
  // OK if we found at least one separator
  return saw_sep;
}

/**
 * Decide whether an unrecognized variable name is allowed to be SET.
 *
 * It must pass the syntactic rules of valid_custom_variable_name(),
 * and it must not be in any namespace already reserved by an extension.
 * (We make this separate from valid_custom_variable_name() because we don't
 * apply the reserved-namespace test when reading configuration files.)
 *
 * If valid, return true.  Otherwise, return false if skip_errors is true,
 * else throw a suitable error at the specified elevel (and return false
 * if that's less than ERROR).
 */
export function assignable_custom_variable_name(name: Ptr, skip_errors: boolean, elevel: number): boolean {
  // If there's no separator, it can't be a custom variable
  const sep: Ptr = strchr(name, GUC_QUALIFIER_SEPARATOR);
  if (sep !== null) {
    const classLen: number = sep.$o - name.$o;
    let lc: ListCell = null;
    // The name must be syntactically acceptable ...
    if (!valid_custom_variable_name(name)) {
      if (!skip_errors) {
        ereport(elevel, $c, 1016, 'assignable_custom_variable_name')?.(errcode(33579140), errmsg("invalid configuration parameter name \"%s\"", name), errdetail("Custom parameter names must be two or more simple identifiers separated by dots."));
      }
      return false;
    }
    // ... and it must not match any previously-reserved prefix
    for (let lc__state = { l: reserved_class_prefix, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const rcprefix: Ptr = lc.ptr_value;
      if (strlen(rcprefix) === classLen && strncmp(name, rcprefix, classLen) === 0) {
        if (!skip_errors) {
          ereport(elevel, $c, 1032, 'assignable_custom_variable_name')?.(errcode(33579140), errmsg("invalid configuration parameter name \"%s\"", name), errdetail("\"%s\" is a reserved prefix.", rcprefix));
        }
        return false;
      }
    }
    // OK to create it
    return true;
  }
  // Unrecognized single-part name
  if (!skip_errors) {
    ereport(elevel, $c, 1047, 'assignable_custom_variable_name')?.(errcode(67137668), errmsg("unrecognized configuration parameter \"%s\"", name));
  }
  return false;
}

/** Create and add a placeholder variable for a custom variable name. */
export function add_placeholder_variable(name: Ptr, elevel: number): config_handle {
  const sz: number = 224;
  let var_: config_handle = null;
  var_ = allocSome(config_handle, sz);
  if (var_ === null) {
    return null;
  }
  fillAs(var_, "obj", 0, sz);
  var_.name = guc_strdup(elevel, name);
  if (var_.name === null) {
    guc_free(var_);
    return null;
  }
  var_.context = PGC_USERSET;
  var_.group = CUSTOM_OPTIONS;
  var_.short_desc = $("GUC placeholder variable");
  var_.flags = GUC_NO_SHOW_ALL | GUC_NOT_IN_SAMPLE | GUC_CUSTOM_PLACEHOLDER;
  var_.vartype = PGC_STRING;
  // The char* is allocated at the end of the struct since we have no
  // 'static' place to point to.  Note that the current value, as well as
  // the boot and reset values, start out NULL.
  var_._string.variable = arrAt(rawAt(var_, 1), "ptr");
  if (!add_guc_variable(var_, elevel)) {
    guc_free(var_.name);
    guc_free(var_);
    return null;
  }
  return var_;
}

/**
 * Look up option "name".  If it exists, return a pointer to its record.
 * Otherwise, if create_placeholders is true and name is a valid-looking
 * custom variable name, we'll create and return a placeholder record.
 * Otherwise, if skip_errors is true, then we silently return NULL for
 * an unrecognized or invalid name.  Otherwise, the error is reported at
 * error level elevel (and we return NULL if that's less than ERROR).
 *
 * Note: internal errors, primarily out-of-memory, draw an elevel-level
 * report and NULL return regardless of skip_errors.  Hence, callers must
 * handle a NULL return whenever elevel < ERROR, but they should not need
 * to emit any additional error message.  (In practice, internal errors
 * can only happen when create_placeholders is true, so callers passing
 * false need not think terribly hard about this.)
 */
export function find_option(name_in: Ptr, create_placeholders: boolean, skip_errors: boolean, elevel: number): config_handle {
  const name = [name_in];
  let hentry: GUCHashEntry = null;
  // Look it up using the hash table.
  hentry = hash_search(guc_hashtab, name, HASH_FIND, null);
  if (hentry) {
    return hentry.gucvar;
  }
  // See if the name is an obsolete name for a variable.  We assume that the
  // set of supported old names is short enough that a brute-force search is
  // the best way.
  for (let i: number = 0; map_old_guc_names[i] !== null; i += 2) {
    if (guc_name_compare(name[0], map_old_guc_names[i]) === 0) {
      return find_option(map_old_guc_names[i + 1], false, skip_errors, elevel);
    }
  }
  if (create_placeholders) {
    // Check if the name is valid, and if so, add a placeholder.
    if (assignable_custom_variable_name(name[0], skip_errors, elevel)) {
      return add_placeholder_variable(name[0], elevel);
    } else {
      return null; // error message, if any, already emitted
    }
  }
  // Unknown name and we're not supposed to make a placeholder
  if (!skip_errors) {
    ereport(elevel, $c, 1154, 'find_option')?.(errcode(67137668), errmsg("unrecognized configuration parameter \"%s\"", name[0]));
  }
  return null;
}

/** comparator for qsorting an array of GUC pointers */
export function guc_var_compare(a: any, b: any): number {
  const ca: config_handle = a[0];
  const cb: config_handle = b[0];
  return guc_name_compare(ca.name, cb.name);
}

/** the bare comparison function for GUC names */
export function guc_name_compare(namea_in: Ptr, nameb_in: Ptr): number {
  let namea$ = memOf(namea_in), namea = offOf(namea_in);
  let nameb$ = memOf(nameb_in), nameb = offOf(nameb_in);
  // The temptation to use strcasecmp() here must be resisted, because the
  // hash mapping has to remain stable across setlocale() calls. So, build
  // our own with a simple ASCII-only downcasing.
  while (namea$.i8[namea] !== 0 && nameb$.i8[nameb] !== 0) {
    let cha: number = namea$.i8[namea++];
    let chb: number = nameb$.i8[nameb++];
    if (cha >= 65 /* 'A' */ && cha <= 90 /* 'Z' */) {
      cha = toInt8(cha + 32);
    }
    if (chb >= 65 /* 'A' */ && chb <= 90 /* 'Z' */) {
      chb = toInt8(chb + 32);
    }
    if (cha !== chb) {
      return cha - chb;
    }
  }
  if (namea$.i8[namea]) {
    return 1; // a is longer
  }
  if (nameb$.i8[nameb]) {
    return -1; // b is longer
  }
  return 0;
}

/** Hash function that's compatible with guc_name_compare */
export function guc_name_hash(key: any, keysize: number): number {
  let $tmp: Ptr;
  let result: number = 0;
  let name$: Mem = memOf($tmp = key[0]), name = offOf($tmp);
  while (name$.i8[name]) {
    let ch: number = name$.i8[name++];
    // Case-fold in the same way as guc_name_compare
    if (ch >= 65 /* 'A' */ && ch <= 90 /* 'Z' */) {
      ch = toInt8(ch + 32);
    }
    // Merge into hash ... not very bright, but it needn't be
    result = pg_rotate_left32(result, 5);
    result = (result ^ ch >>> 0) >>> 0;
  }
  return result;
}

/** Dynahash match function to use in guc_hashtab */
export function guc_name_match(key1: any, key2: any, keysize: number): number {
  const name1: Ptr = key1[0];
  const name2: Ptr = key2[0];
  return guc_name_compare(name1, name2);
}

/**
 * Convert a GUC name to the form that should be used in pg_parameter_acl.
 *
 * We need to canonicalize entries since, for example, case should not be
 * significant.  In addition, we apply the map_old_guc_names[] mapping so that
 * any obsolete names will be converted when stored in a new PG version.
 * Note however that this function does not verify legality of the name.
 *
 * The result is a palloc'd string.
 */
export function convert_GUC_name_for_parameter_acl(name: Ptr): Ptr {
  let result: Ptr = null;
  // Apply old-GUC-name mapping.
  for (let i: number = 0; map_old_guc_names[i] !== null; i += 2) {
    if (guc_name_compare(name, map_old_guc_names[i]) === 0) {
      name = map_old_guc_names[i + 1];
      break;
    }
  }
  // Apply case-folding that matches guc_name_compare().
  result = pstrdup(name);
  for (let ptr$: Mem = memOf(result), ptr = offOf(result); ptr$.i8[ptr] !== 0 /* \x0 */; ptrTo(ptr$, ptr++)) {
    let ch: number = ptr$.i8[ptr];
    if (ch >= 65 /* 'A' */ && ch <= 90 /* 'Z' */) {
      ch = toInt8(ch + 32);
      ptr$.i8[ptr] = ch;
    }
  }
  return result;
}

/**
 * Check whether we should allow creation of a pg_parameter_acl entry
 * for the given name.  (This can be applied either before or after
 * canonicalizing it.)  Throws error if not.
 */
export function check_GUC_name_for_parameter_acl(name: Ptr): void {
  // OK if the GUC exists.
  if (find_option(name, false, true, DEBUG5) !== null) {
    return;
  }
  // Otherwise, it'd better be a valid custom GUC name.
  assignable_custom_variable_name(name, false, ERROR);
}

// Routine in charge of checking various states of a GUC.
//
// This performs two sanity checks.  First, it checks that the initial
// value of a GUC is the same when declared and when loaded to prevent
// anybody looking at the C declarations of these GUCs from being fooled by
// mismatched values.  Second, it checks for incorrect flag combinations.
//
// The following validation rules apply for the values:
// bool - can be false, otherwise must be same as the boot_val
// int  - can be 0, otherwise must be same as the boot_val
// real - can be 0.0, otherwise must be same as the boot_val
// string - can be NULL, otherwise must be strcmp equal to the boot_val
// enum - must be same as the boot_val

/**
 * Initialize GUC options during program startup.
 *
 * Note that we cannot read the config file yet, since we have not yet
 * processed command-line switches.
 */
export function InitializeGUCOptions(): void {
  let hentry: GUCHashEntry = null;
  // Before log_line_prefix could possibly receive a nonempty setting, make
  // sure that timezone processing is minimally alive (see elog.c).
  pg_timezone_initialize();
  // Create GUCMemoryContext and build hash table of all GUC variables.
  build_guc_variables();
  const status = new HASH_SEQ_STATUS();
  // Load all variables with their compiled-in defaults, and initialize
  // status fields as needed.
  hash_seq_init(status, guc_hashtab);
  while ((hentry = hash_seq_search(status)) !== null) {
    // Check mapping between initial and default value
    InitializeOneGUCOption(hentry.gucvar);
  }
  reporting_enabled = false;
  // Prevent any attempt to override the transaction modes from
  // non-interactive sources.
  SetConfigOption($("transaction_isolation"), $("read committed"), PGC_POSTMASTER, PGC_S_OVERRIDE);
  SetConfigOption($("transaction_read_only"), $("no"), PGC_POSTMASTER, PGC_S_OVERRIDE);
  SetConfigOption($("transaction_deferrable"), $("no"), PGC_POSTMASTER, PGC_S_OVERRIDE);
  // For historical reasons, some GUC parameters can receive defaults from
  // environment variables.  Process those settings.
  InitializeGUCOptionsFromEnvironment();
}

/**
 * Assign any GUC values that can come from the server's environment.
 *
 * This is called from InitializeGUCOptions, and also from ProcessConfigFile
 * to deal with the possibility that a setting has been removed from
 * postgresql.conf and should now get a value from the environment.
 * (The latter is a kludge that should probably go away someday; if so,
 * fold this back into InitializeGUCOptions.)
 */
export function InitializeGUCOptionsFromEnvironment(): void {
  let env: Ptr = null;
  let stack_rlimit: number = 0;
  env = getenv($("PGPORT"));
  if (env !== null) {
    SetConfigOption($("port"), env, PGC_POSTMASTER, PGC_S_ENV_VAR);
  }
  env = getenv($("PGDATESTYLE"));
  if (env !== null) {
    SetConfigOption($("datestyle"), env, PGC_POSTMASTER, PGC_S_ENV_VAR);
  }
  env = getenv($("PGCLIENTENCODING"));
  if (env !== null) {
    SetConfigOption($("client_encoding"), env, PGC_POSTMASTER, PGC_S_ENV_VAR);
  }
  // rlimit isn't exactly an "environment variable", but it behaves about
  // the same.  If we can identify the platform stack depth rlimit, increase
  // default stack depth setting up to whatever is safe (but at most 2MB).
  // Report the value's source as PGC_S_DYNAMIC_DEFAULT if it's 2MB, or as
  // PGC_S_ENV_VAR if it's reflecting the rlimit limit.
  stack_rlimit = get_stack_depth_rlimit();
  if (stack_rlimit > 0) {
    let new_limit: number = Math.trunc((stack_rlimit - STACK_DEPTH_SLOP) / 1024);
    if (new_limit > 100) {
      let source: GucSource = 0;
      if (new_limit < 2048) {
        source = PGC_S_ENV_VAR;
      } else {
        new_limit = 2048;
        source = PGC_S_DYNAMIC_DEFAULT;
      }
      const limbuf = newBytes(16);
      pg_snprintf(limbuf, 16, "%zd", new_limit);
      SetConfigOption($("max_stack_depth"), limbuf, PGC_POSTMASTER, source);
    }
  }
}

/**
 * Initialize one GUC option variable to its compiled-in default.
 *
 * Note: the reason for calling check_hooks is not that we think the boot_val
 * might fail, but that the hooks might wish to compute an "extra" struct.
 */
export function InitializeOneGUCOption(gconf: config_handle): void {
  const extra = [null] as Arr<any>;
  gconf.status = 0;
  gconf.source = PGC_S_DEFAULT;
  gconf.reset_source = PGC_S_DEFAULT;
  gconf.scontext = PGC_INTERNAL;
  gconf.reset_scontext = PGC_INTERNAL;
  gconf.srole = BOOTSTRAP_SUPERUSERID;
  gconf.reset_srole = BOOTSTRAP_SUPERUSERID;
  gconf.stack = null;
  gconf.extra = null;
  gconf.last_reported = null;
  gconf.sourcefile = null;
  gconf.sourceline = 0;
  switch (gconf.vartype) {
    case PGC_BOOL:
      {
        const conf: config_bool = gconf._bool;
        const newval = [conf.boot_val];
        if (!call_bool_check_hook(gconf, newval, extra, PGC_S_DEFAULT, LOG)) {
          throw elog(22, $c, 1548, 'InitializeOneGUCOption')("failed to initialize %s to %d", gconf.name, newval[0]);
        }
        if (conf.assign_hook) {
          conf.assign_hook(newval[0], extra[0]);
        }
        conf.variable[0] = conf.reset_val = newval[0];
        break;
      }
    case PGC_INT:
      {
        const conf: config_int = gconf._int;
        const newval = [conf.boot_val];
        if (!call_int_check_hook(gconf, newval, extra, PGC_S_DEFAULT, LOG)) {
          throw elog(22, $c, 1564, 'InitializeOneGUCOption')("failed to initialize %s to %d", gconf.name, newval[0]);
        }
        if (conf.assign_hook) {
          conf.assign_hook(newval[0], extra[0]);
        }
        conf.variable[0] = conf.reset_val = newval[0];
        break;
      }
    case PGC_REAL:
      {
        const conf: config_real = gconf._real;
        const newval = [conf.boot_val];
        if (!call_real_check_hook(gconf, newval, extra, PGC_S_DEFAULT, LOG)) {
          throw elog(22, $c, 1580, 'InitializeOneGUCOption')("failed to initialize %s to %g", gconf.name, newval[0]);
        }
        if (conf.assign_hook) {
          conf.assign_hook(newval[0], extra[0]);
        }
        conf.variable[0] = conf.reset_val = newval[0];
        break;
      }
    case PGC_STRING:
      {
        const conf: config_string = gconf._string;
        const newval = [null] as Arr<Ptr>;
        // non-NULL boot_val must always get strdup'd
        if (conf.boot_val !== null) {
          newval[0] = guc_strdup(FATAL, conf.boot_val);
        } else {
          newval[0] = null;
        }
        if (!call_string_check_hook(gconf, newval, extra, PGC_S_DEFAULT, LOG)) {
          throw elog(22, $c, 1600, 'InitializeOneGUCOption')("failed to initialize %s to \"%s\"", gconf.name, newval[0] ? newval[0] : $(""));
        }
        if (conf.assign_hook) {
          conf.assign_hook(newval[0], extra[0]);
        }
        conf.variable[0] = conf.reset_val = newval[0];
        break;
      }
    case PGC_ENUM:
      {
        const conf: config_enum = gconf._enum;
        const newval = [conf.boot_val];
        if (!call_enum_check_hook(gconf, newval, extra, PGC_S_DEFAULT, LOG)) {
          throw elog(22, $c, 1614, 'InitializeOneGUCOption')("failed to initialize %s to %d", gconf.name, newval[0]);
        }
        if (conf.assign_hook) {
          conf.assign_hook(newval[0], extra[0]);
        }
        conf.variable[0] = conf.reset_val = newval[0];
        break;
      }
  }
  gconf.extra = gconf.reset_extra = extra[0];
}

/**
 * Summarily remove a GUC variable from any linked lists it's in.
 *
 * We use this in cases where the variable is about to be deleted or reset.
 * These aren't common operations, so it's okay if this is a bit slow.
 */
export function RemoveGUCFromLists(gconf: config_handle): void {
  if (gconf.source !== PGC_S_DEFAULT) {
    dlist_delete(gconf.nondef_link);
  }
  if (gconf.stack !== null) {
    slist_delete(guc_stack_list, gconf.stack_link);
  }
  if (gconf.status & GUC_NEEDS_REPORT) {
    slist_delete(guc_report_list, gconf.report_link);
  }
}

/**
 * Select the configuration files and data directory to be used, and
 * do the initial read of postgresql.conf.
 *
 * This is called after processing command-line switches.
 *   userDoption is the -D switch value if any (NULL if unspecified).
 *   progname is just for use in error messages.
 *
 * Returns true on success; on failure, prints a suitable error message
 * to stderr and returns false.
 */
export function SelectConfigFiles(userDoption: Ptr, progname: Ptr): boolean {
  let configdir: Ptr = null;
  let fname: Ptr = null;
  let fname_is_malloced: boolean = false;
  let stat_buf: stat_;
  let data_directory_rec: config_handle = null;
  fail: {
    stat_buf = new stat_();
    // configdir is -D option, or $PGDATA if no -D
    if (userDoption) {
      configdir = make_absolute_path(userDoption);
    } else {
      configdir = make_absolute_path(getenv($("PGDATA")));
    }
    if (configdir !== null && stat(configdir, stat_buf) !== 0) {
      write_stderr("%s: could not access directory \"%s\": %m\n", progname, configdir);
      if (errno === ENOENT) {
        write_stderr("Run initdb or pg_basebackup to initialize a PostgreSQL data directory.\n");
      }
      break fail;
    }
    // Find the configuration file: if config_file was specified on the
    // command line, use it, else use configdir/postgresql.conf.  In any case
    // ensure the result is an absolute path, so that it will be interpreted
    // the same way by future backends.
    if (ConfigFileName) {
      fname = make_absolute_path(ConfigFileName);
      fname_is_malloced = true;
    } else if (configdir) {
      fname = guc_malloc(FATAL, strlen(configdir) + strlen($("postgresql.conf")) + 2);
      pg_sprintf(fname, "%s/%s", configdir, "postgresql.conf");
      fname_is_malloced = false;
    } else {
      write_stderr("%s does not know where to find the server configuration file.\nYou must specify the --config-file or -D invocation option or set the PGDATA environment variable.\n", progname);
      break fail;
    }
    // Set the ConfigFileName GUC variable to its final value, ensuring that
    // it can't be overridden later.
    SetConfigOption($("config_file"), fname, PGC_POSTMASTER, PGC_S_OVERRIDE);
    if (fname_is_malloced) {
      free(fname);
    } else {
      guc_free(fname);
    }
    // Now read the config file for the first time.
    if (stat(ConfigFileName, stat_buf) !== 0) {
      write_stderr("%s: could not access the server configuration file \"%s\": %m\n", progname, ConfigFileName);
      break fail;
    }
    // Read the configuration file for the first time.  This time only the
    // data_directory parameter is picked up to determine the data directory,
    // so that we can read the PG_AUTOCONF_FILENAME file next time.
    ProcessConfigFile(PGC_POSTMASTER);
    // If the data_directory GUC variable has been set, use that as DataDir;
    // otherwise use configdir if set; else punt.
    //
    // Note: SetDataDir will copy and absolute-ize its argument, so we don't
    // have to.
    data_directory_rec = find_option($("data_directory"), false, false, PANIC);
    if (data_directory_rec._string.variable[0]) {
      SetDataDir(data_directory_rec._string.variable[0]);
    } else if (configdir) {
      SetDataDir(configdir);
    } else {
      write_stderr("%s does not know where to find the database system data.\nThis can be specified as \"data_directory\" in \"%s\", or by the -D invocation option, or by the PGDATA environment variable.\n", progname, ConfigFileName);
      break fail;
    }
    // Reflect the final DataDir value back into the data_directory GUC var.
    // (If you are wondering why we don't just make them a single variable,
    // it's because the EXEC_BACKEND case needs DataDir to be transmitted to
    // child backends specially.  XXX is that still true?  Given that we now
    // chdir to DataDir, EXEC_BACKEND can read the config file without knowing
    // DataDir in advance.)
    SetConfigOption($("data_directory"), DataDir, PGC_POSTMASTER, PGC_S_OVERRIDE);
    // Now read the config file a second time, allowing any settings in the
    // PG_AUTOCONF_FILENAME file to take effect.  (This is pretty ugly, but
    // since we have to determine the DataDir before we can find the autoconf
    // file, the alternatives seem worse.)
    ProcessConfigFile(PGC_POSTMASTER);
    // If timezone_abbreviations wasn't set in the configuration file, install
    // the default value.  We do it this way because we can't safely install a
    // "real" value until my_exec_path is set, which may not have happened
    // when InitializeGUCOptions runs, so the bootstrap default value cannot
    // be the real desired default.
    pg_timezone_abbrev_initialize();
    // Figure out where pg_hba.conf is, and make sure the path is absolute.
    if (HbaFileName) {
      fname = make_absolute_path(HbaFileName);
      fname_is_malloced = true;
    } else if (configdir) {
      fname = guc_malloc(FATAL, strlen(configdir) + strlen($("pg_hba.conf")) + 2);
      pg_sprintf(fname, "%s/%s", configdir, "pg_hba.conf");
      fname_is_malloced = false;
    } else {
      write_stderr("%s does not know where to find the \"hba\" configuration file.\nThis can be specified as \"hba_file\" in \"%s\", or by the -D invocation option, or by the PGDATA environment variable.\n", progname, ConfigFileName);
      break fail;
    }
    SetConfigOption($("hba_file"), fname, PGC_POSTMASTER, PGC_S_OVERRIDE);
    if (fname_is_malloced) {
      free(fname);
    } else {
      guc_free(fname);
    }
    // Likewise for pg_ident.conf.
    if (IdentFileName) {
      fname = make_absolute_path(IdentFileName);
      fname_is_malloced = true;
    } else if (configdir) {
      fname = guc_malloc(FATAL, strlen(configdir) + strlen($("pg_ident.conf")) + 2);
      pg_sprintf(fname, "%s/%s", configdir, "pg_ident.conf");
      fname_is_malloced = false;
    } else {
      write_stderr("%s does not know where to find the \"ident\" configuration file.\nThis can be specified as \"ident_file\" in \"%s\", or by the -D invocation option, or by the PGDATA environment variable.\n", progname, ConfigFileName);
      break fail;
    }
    SetConfigOption($("ident_file"), fname, PGC_POSTMASTER, PGC_S_OVERRIDE);
    if (fname_is_malloced) {
      free(fname);
    } else {
      guc_free(fname);
    }
    // Likewise for pg_hosts.conf.
    if (HostsFileName) {
      fname = make_absolute_path(HostsFileName);
      fname_is_malloced = true;
    } else if (configdir) {
      fname = guc_malloc(FATAL, strlen(configdir) + strlen($("pg_hosts.conf")) + 2);
      pg_sprintf(fname, "%s/%s", configdir, "pg_hosts.conf");
      fname_is_malloced = false;
    } else {
      write_stderr("%s does not know where to find the \"hosts\" configuration file.\nThis can be specified as \"hosts_file\" in \"%s\", or by the -D invocation option, or by the PGDATA environment variable.\n", progname, ConfigFileName);
      break fail;
    }
    SetConfigOption($("hosts_file"), fname, PGC_POSTMASTER, PGC_S_OVERRIDE);
    if (fname_is_malloced) {
      free(fname);
    } else {
      guc_free(fname);
    }
    free(configdir);
    return true;
  }
  free(configdir);
  return false;
}

/**
 * pg_timezone_abbrev_initialize --- set default value if not done already
 *
 * This is called after initial loading of postgresql.conf.  If no
 * timezone_abbreviations setting was found therein, select default.
 * If a non-default value is already installed, nothing will happen.
 *
 * This can also be called from ProcessConfigFile to establish the default
 * value after a postgresql.conf entry for it is removed.
 */
export function pg_timezone_abbrev_initialize(): void {
  SetConfigOption($("timezone_abbreviations"), $("Default"), PGC_POSTMASTER, PGC_S_DYNAMIC_DEFAULT);
}

/** Reset all options to their saved default values (implements RESET ALL) */
export function ResetAllOptions(): void {
  const iter = new dlist_mutable_iter();
  // We need only consider GUCs not already at PGC_S_DEFAULT
  for (iter.end = guc_nondef_list, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    const gconf: config_handle = containerOf(iter.cur, config_handle, 96);
    // Don't reset non-SET-able values
    if (gconf.context !== PGC_SUSET && gconf.context !== PGC_USERSET) {
      continue;
    }
    // Don't reset if special exclusion from RESET ALL
    if (gconf.flags & GUC_NO_RESET_ALL) {
      continue;
    }
    // No need to reset if wasn't SET
    if (gconf.source <= PGC_S_OVERRIDE) {
      continue;
    }
    // Save old value to support transaction abort
    push_old_value(gconf, GUC_ACTION_SET);
    switch (gconf.vartype) {
      case PGC_BOOL:
        {
          const conf: config_bool = gconf._bool;
          if (conf.assign_hook) {
            conf.assign_hook(conf.reset_val, gconf.reset_extra);
          }
          conf.variable[0] = conf.reset_val;
          set_extra_field(gconf, gconf.extra$, gconf.reset_extra);
          break;
        }
      case PGC_INT:
        {
          const conf: config_int = gconf._int;
          if (conf.assign_hook) {
            conf.assign_hook(conf.reset_val, gconf.reset_extra);
          }
          conf.variable[0] = conf.reset_val;
          set_extra_field(gconf, gconf.extra$, gconf.reset_extra);
          break;
        }
      case PGC_REAL:
        {
          const conf: config_real = gconf._real;
          if (conf.assign_hook) {
            conf.assign_hook(conf.reset_val, gconf.reset_extra);
          }
          conf.variable[0] = conf.reset_val;
          set_extra_field(gconf, gconf.extra$, gconf.reset_extra);
          break;
        }
      case PGC_STRING:
        {
          const conf: config_string = gconf._string;
          if (conf.assign_hook) {
            conf.assign_hook(conf.reset_val, gconf.reset_extra);
          }
          set_string_field(gconf, conf.variable, conf.reset_val);
          set_extra_field(gconf, gconf.extra$, gconf.reset_extra);
          break;
        }
      case PGC_ENUM:
        {
          const conf: config_enum = gconf._enum;
          if (conf.assign_hook) {
            conf.assign_hook(conf.reset_val, gconf.reset_extra);
          }
          conf.variable[0] = conf.reset_val;
          set_extra_field(gconf, gconf.extra$, gconf.reset_extra);
          break;
        }
    }
    set_guc_source(gconf, gconf.reset_source);
    gconf.scontext = gconf.reset_scontext;
    gconf.srole = gconf.reset_srole;
    if ((gconf.flags & GUC_REPORT) !== 0 && (gconf.status & GUC_NEEDS_REPORT) === 0) {
      gconf.status |= GUC_NEEDS_REPORT;
      slist_push_head(guc_report_list, gconf.report_link);
    }
  }
}

/**
 * Apply a change to a GUC variable's "source" field.
 *
 * Use this rather than just assigning, to ensure that the variable's
 * membership in guc_nondef_list is updated correctly.
 */
export function set_guc_source(gconf: config_handle, newsource: GucSource): void {
  // Adjust nondef list membership if appropriate for change
  if (gconf.source === PGC_S_DEFAULT) {
    if (newsource !== PGC_S_DEFAULT) {
      dlist_push_tail(guc_nondef_list, gconf.nondef_link);
    }
  } else {
    if (newsource === PGC_S_DEFAULT) {
      dlist_delete(gconf.nondef_link);
    }
  }
  // Now update the source field
  gconf.source = newsource;
}

/**
 * push_old_value
 *   Push previous state during transactional assignment to a GUC variable.
 */
export function push_old_value(gconf: config_handle, action: GucAction): void {
  let stack: GucStack = null;
  // If we're not inside a nest level, do nothing
  if (GUCNestLevel === 0) {
    return;
  }
  // Do we already have a stack entry of the current nest level?
  stack = gconf.stack;
  if (stack !== null && stack.nest_level >= GUCNestLevel) {
    // Yes, so adjust its state if necessary
    switch (action) {
      case GUC_ACTION_SET:
        // SET overrides any prior action at same nest level
        if (stack.state === GUC_SET_LOCAL) {
          // must discard old masked value
          discard_stack_value(gconf, stack.masked);
        }
        stack.state = GUC_SET;
        break;
      case GUC_ACTION_LOCAL:
        if (stack.state === GUC_SET) {
          // SET followed by SET LOCAL, remember SET's value
          stack.masked_scontext = gconf.scontext;
          stack.masked_srole = gconf.srole;
          set_stack_value(gconf, stack.masked);
          stack.state = GUC_SET_LOCAL;
        }
        // in all other cases, no change to stack entry
        break;
      case GUC_ACTION_SAVE:
        // Could only have a prior SAVE of same variable
        break;
    }
    return;
  }
  // Push a new stack entry
  //
  // We keep all the stack entries in TopTransactionContext for simplicity.
  stack = new GucStack();
  stack.prev = gconf.stack;
  stack.nest_level = GUCNestLevel;
  switch (action) {
    case GUC_ACTION_SET:
      stack.state = GUC_SET;
      break;
    case GUC_ACTION_LOCAL:
      stack.state = GUC_LOCAL;
      break;
    case GUC_ACTION_SAVE:
      stack.state = GUC_SAVE;
      break;
  }
  stack.source = gconf.source;
  stack.scontext = gconf.scontext;
  stack.srole = gconf.srole;
  set_stack_value(gconf, stack.prior);
  if (gconf.stack === null) {
    slist_push_head(guc_stack_list, gconf.stack_link);
  }
  gconf.stack = stack;
}

/** Do GUC processing at main transaction start. */
export function AtStart_GUC(): void {
  // The nest level should be 0 between transactions; if it isn't, somebody
  // didn't call AtEOXact_GUC, or called it with the wrong nestLevel.  We
  // throw a warning but make no other effort to clean up.
  if (GUCNestLevel !== 0) {
    elog(19, $c, 2130, 'AtStart_GUC')?.("GUC nest level = %d at transaction start", GUCNestLevel);
  }
  GUCNestLevel = 1;
}

/**
 * Enter a new nesting level for GUC values.  This is called at subtransaction
 * start, and when entering a function that has proconfig settings, and in
 * some other places where we want to set GUC variables transiently.
 * NOTE we must not risk error here, else subtransaction start will be unhappy.
 */
export function NewGUCNestLevel(): number {
  return ++GUCNestLevel;
}

/**
 * Set search_path to a fixed value for maintenance operations. No effect
 * during bootstrap, when the search_path is already set to a fixed value and
 * cannot be changed.
 */
export function RestrictSearchPath(): void {
  if (Mode !== BootstrapProcessing) {
    set_config_option($("search_path"), $("pg_catalog, pg_temp"), PGC_USERSET, PGC_S_SESSION, GUC_ACTION_SAVE, true, 0, false);
  }
}

/**
 * Do GUC processing at transaction or subtransaction commit or abort, or
 * when exiting a function that has proconfig settings, or when undoing a
 * transient assignment to some GUC variables.  (The name is thus a bit of
 * a misnomer; perhaps it should be ExitGUCNestLevel or some such.)
 * During abort, we discard all GUC settings that were applied at nesting
 * levels >= nestLevel.  nestLevel == 1 corresponds to the main transaction.
 */
export function AtEOXact_GUC(isCommit: boolean, nestLevel: number): void {
  // Note: it's possible to get here with GUCNestLevel == nestLevel-1 during
  // abort, if there is a failure during transaction start before
  // AtStart_GUC is called.
  const iter = new slist_mutable_iter();
  // We need only process GUCs having nonempty stacks
  for (iter.prev = guc_stack_list, iter.cur = iter.prev.next, iter.next = iter.cur ? iter.cur.next : null; iter.cur !== null; iter.prev = iter.cur, iter.cur = iter.next, iter.next = iter.next ? iter.next.next : null) {
    const gconf: config_handle = containerOf(iter.cur, config_handle, 112);
    let stack: GucStack = null;
    // Process and pop each stack entry within the nest level. To simplify
    // fmgr_security_definer() and other places that use GUC_ACTION_SAVE,
    // we allow failure exit from code that uses a local nest level to be
    // recovered at the surrounding transaction or subtransaction abort;
    // so there could be more than one stack entry to pop.
    while ((stack = gconf.stack) !== null && stack.nest_level >= nestLevel) {
      const prev: GucStack = stack.prev;
      let restorePrior: boolean = false;
      let restoreMasked: boolean = false;
      let changed: boolean = false;
      // In this next bit, if we don't set either restorePrior or
      // restoreMasked, we must "discard" any unwanted fields of the
      // stack entries to avoid leaking memory.  If we do set one of
      // those flags, unused fields will be cleaned up after restoring.
      if (!isCommit) { // if abort, always restore prior value
        restorePrior = true;
      } else if (stack.state === GUC_SAVE) {
        restorePrior = true;
      } else if (stack.nest_level === 1) {
        // transaction commit
        if (stack.state === GUC_SET_LOCAL) {
          restoreMasked = true;
        } else if (stack.state === GUC_SET) {
          // we keep the current active value
          discard_stack_value(gconf, stack.prior);
        } else {
          // must be GUC_LOCAL
          restorePrior = true;
        }
      } else if (prev === null || prev.nest_level < stack.nest_level - 1) {
        // decrement entry's level and do not pop it
        stack.nest_level--;
        continue;
      } else {
        // We have to merge this stack entry into prev. See README for
        // discussion of this bit.
        switch (stack.state) {
          case GUC_SAVE: // can't get here
            break;
          case GUC_SET:
            // next level always becomes SET
            discard_stack_value(gconf, stack.prior);
            if (prev.state === GUC_SET_LOCAL) {
              discard_stack_value(gconf, prev.masked);
            }
            prev.state = GUC_SET;
            break;
          case GUC_LOCAL:
            if (prev.state === GUC_SET) {
              // LOCAL migrates down
              prev.masked_scontext = stack.scontext;
              prev.masked_srole = stack.srole;
              prev.masked.$set(stack.prior);
              prev.state = GUC_SET_LOCAL;
            } else {
              // else just forget this stack level
              discard_stack_value(gconf, stack.prior);
            }
            break;
          case GUC_SET_LOCAL:
            // prior state at this level no longer wanted
            discard_stack_value(gconf, stack.prior);
            // copy down the masked state
            prev.masked_scontext = stack.masked_scontext;
            prev.masked_srole = stack.masked_srole;
            if (prev.state === GUC_SET_LOCAL) {
              discard_stack_value(gconf, prev.masked);
            }
            prev.masked.$set(stack.masked);
            prev.state = GUC_SET_LOCAL;
            break;
        }
      }
      changed = false;
      if (restorePrior || restoreMasked) {
        // Perform appropriate restoration of the stacked value
        let newsource: GucSource = 0;
        let newscontext: GucContext = 0;
        let newsrole: Oid = 0;
        let newvalue = new config_var_value();
        if (restoreMasked) {
          newvalue.$set(stack.masked);
          newsource = PGC_S_SESSION;
          newscontext = stack.masked_scontext;
          newsrole = stack.masked_srole;
        } else {
          newvalue.$set(stack.prior);
          newsource = stack.source;
          newscontext = stack.scontext;
          newsrole = stack.srole;
        }
        switch (gconf.vartype) {
          case PGC_BOOL:
            {
              const conf: config_bool = gconf._bool;
              const newval: boolean = newvalue.val.boolval;
              const newextra: any = newvalue.extra;
              if (conf.variable[0] !== newval || !samePtr(gconf.extra, newextra)) {
                if (conf.assign_hook) {
                  conf.assign_hook(newval, newextra);
                }
                conf.variable[0] = newval;
                set_extra_field(gconf, gconf.extra$, newextra);
                changed = true;
              }
              break;
            }
          case PGC_INT:
            {
              const conf: config_int = gconf._int;
              const newval: number = newvalue.val.intval;
              const newextra: any = newvalue.extra;
              if (conf.variable[0] !== newval || !samePtr(gconf.extra, newextra)) {
                if (conf.assign_hook) {
                  conf.assign_hook(newval, newextra);
                }
                conf.variable[0] = newval;
                set_extra_field(gconf, gconf.extra$, newextra);
                changed = true;
              }
              break;
            }
          case PGC_REAL:
            {
              const conf: config_real = gconf._real;
              const newval: number = newvalue.val.realval;
              const newextra: any = newvalue.extra;
              if (conf.variable[0] !== newval || !samePtr(gconf.extra, newextra)) {
                if (conf.assign_hook) {
                  conf.assign_hook(newval, newextra);
                }
                conf.variable[0] = newval;
                set_extra_field(gconf, gconf.extra$, newextra);
                changed = true;
              }
              break;
            }
          case PGC_STRING:
            {
              const conf: config_string = gconf._string;
              const newval: Ptr = newvalue.val.stringval;
              const newextra: any = newvalue.extra;
              if (!samePtr(conf.variable[0], newval) || !samePtr(gconf.extra, newextra)) {
                if (conf.assign_hook) {
                  conf.assign_hook(newval, newextra);
                }
                set_string_field(gconf, conf.variable, newval);
                set_extra_field(gconf, gconf.extra$, newextra);
                changed = true;
              }
              // Release stacked values if not used anymore. We
              // could use discard_stack_value() here, but since
              // we have type-specific code anyway, might as
              // well inline it.
              set_string_field(gconf, stack.prior.val.stringval$, null);
              set_string_field(gconf, stack.masked.val.stringval$, null);
              break;
            }
          case PGC_ENUM:
            {
              const conf: config_enum = gconf._enum;
              const newval: number = newvalue.val.enumval;
              const newextra: any = newvalue.extra;
              if (conf.variable[0] !== newval || !samePtr(gconf.extra, newextra)) {
                if (conf.assign_hook) {
                  conf.assign_hook(newval, newextra);
                }
                conf.variable[0] = newval;
                set_extra_field(gconf, gconf.extra$, newextra);
                changed = true;
              }
              break;
            }
        }
        // Release stacked extra values if not used anymore.
        set_extra_field(gconf, stack.prior.extra$, null);
        set_extra_field(gconf, stack.masked.extra$, null);
        // And restore source information
        set_guc_source(gconf, newsource);
        gconf.scontext = newscontext;
        gconf.srole = newsrole;
      }
      // Pop the GUC's state stack; if it's now empty, remove the GUC
      // from guc_stack_list.
      gconf.stack = prev;
      if (prev === null) {
        slist_delete_current(iter);
      }
      pfree(stack);
      // Report new value if we changed it
      if (changed && (gconf.flags & GUC_REPORT) !== 0 && (gconf.status & GUC_NEEDS_REPORT) === 0) {
        gconf.status |= GUC_NEEDS_REPORT;
        slist_push_head(guc_report_list, gconf.report_link);
      }
    }
    // end of stack-popping loop
  }
  // Update nesting level
  GUCNestLevel = nestLevel - 1;
}

/**
 * Start up automatic reporting of changes to variables marked GUC_REPORT.
 * This is executed at completion of backend startup.
 */
export function BeginReportingGUCOptions(): void {
  let hentry: GUCHashEntry = null;
  // Don't do anything unless talking to an interactive frontend.
  if (whereToSendOutput !== DestRemote) {
    return;
  }
  reporting_enabled = true;
  // Hack for in_hot_standby: set the GUC value true if appropriate.  This
  // is kind of an ugly place to do it, but there's few better options.
  //
  // (This could be out of date by the time we actually send it, in which
  // case the next ReportChangedGUCOptions call will send a duplicate
  // report.)
  if (RecoveryInProgress()) {
    SetConfigOption($("in_hot_standby"), $("true"), PGC_INTERNAL, PGC_S_OVERRIDE);
  }
  const status = new HASH_SEQ_STATUS();
  // Transmit initial values of interesting variables
  hash_seq_init(status, guc_hashtab);
  while ((hentry = hash_seq_search(status)) !== null) {
    const conf: config_handle = hentry.gucvar;
    if (conf.flags & GUC_REPORT) {
      ReportGUCOption(conf);
    }
  }
}

/**
 * ReportChangedGUCOptions: report recently-changed GUC_REPORT variables
 *
 * This is called just before we wait for a new client query.
 *
 * By handling things this way, we ensure that a ParameterStatus message
 * is sent at most once per variable per query, even if the variable
 * changed multiple times within the query.  That's quite possible when
 * using features such as function SET clauses.  Function SET clauses
 * also tend to cause values to change intraquery but eventually revert
 * to their prevailing values; ReportGUCOption is responsible for avoiding
 * redundant reports in such cases.
 */
export function ReportChangedGUCOptions(): void {
  // Quick exit if not (yet) enabled
  if (!reporting_enabled) {
    return;
  }
  // Since in_hot_standby isn't actually changed by normal GUC actions, we
  // need a hack to check whether a new value needs to be reported to the
  // client.  For speed, we rely on the assumption that it can never
  // transition from false to true.
  if (in_hot_standby_guc && !RecoveryInProgress()) {
    SetConfigOption($("in_hot_standby"), $("false"), PGC_INTERNAL, PGC_S_OVERRIDE);
  }
  const iter = new slist_mutable_iter();
  // Transmit new values of interesting variables
  for (iter.prev = guc_report_list, iter.cur = iter.prev.next, iter.next = iter.cur ? iter.cur.next : null; iter.cur !== null; iter.prev = iter.cur, iter.cur = iter.next, iter.next = iter.next ? iter.next.next : null) {
    const conf: config_handle = containerOf(iter.cur, config_handle, 120);
    ReportGUCOption(conf);
    conf.status &= ~GUC_NEEDS_REPORT;
    slist_delete_current(iter);
  }
}

/**
 * ReportGUCOption: if appropriate, transmit option value to frontend
 *
 * We need not transmit the value if it's the same as what we last
 * transmitted.
 */
export function ReportGUCOption(record: config_handle): void {
  const val: Ptr = ShowGUCOption(record, false);
  if (record.last_reported === null || strcmp(val, record.last_reported) !== 0) {
    const msgbuf = new StringInfoData();
    pq_beginmessage(msgbuf, PqMsg_ParameterStatus);
    pq_sendstring(msgbuf, record.name);
    pq_sendstring(msgbuf, val);
    pq_endmessage(msgbuf);
    // We need a long-lifespan copy.  If guc_strdup() fails due to OOM,
    // we'll set last_reported to NULL and thereby possibly make a
    // duplicate report later.
    guc_free(record.last_reported);
    record.last_reported = guc_strdup(LOG, val);
  }
  pfree(val);
}

/**
 * Convert a value from one of the human-friendly units ("kB", "min" etc.)
 * to the given base unit.  'value' and 'unit' are the input value and unit
 * to convert from (there can be trailing spaces in the unit string).
 * The converted value is stored in *base_value.
 * It's caller's responsibility to round off the converted value as necessary
 * and check for out-of-range.
 *
 * Returns true on success, false if the input unit is not recognized.
 */
export function convert_to_base_unit(value: number, unit_in: Ptr, base_unit: number, base_value: Arr<number>): boolean {
  let unit$ = memOf(unit_in), unit = offOf(unit_in);
  let unitlen: number = 0;
  let table: unit_conversion = null;
  // extract unit string to compare to table entries
  unitlen = 0;
  const unitstr = newBytes(4);
  while (unit$.i8[unit] !== 0 /* \x0 */ && (__ctype_b_loc()[0][unit$.i8[unit] & 0xff] & _ISspace) === 0 && unitlen < MAX_UNIT_LEN) {
    unitstr.$m.i8[unitstr.$o + unitlen++] = unit$.i8[unit++];
  }
  unitstr.$m.i8[unitstr.$o + unitlen] = 0 /* \x0 */;
  // allow whitespace after unit
  while (__ctype_b_loc()[0][unit$.i8[unit] & 0xff] & _ISspace) {
    unit++;
  }
  if (unit$.i8[unit] !== 0 /* \x0 */) {
    return false; // unit too long, or garbage after it
  }
  // now search the appropriate table
  if (base_unit & GUC_UNIT_MEMORY) {
    table = firstOf(memory_unit_conversion_table);
  } else {
    table = firstOf(time_unit_conversion_table);
  }
  for (let i: number = 0; unit_conversion.at(table, i).unit.$i8(0); i++) {
    if (base_unit === unit_conversion.at(table, i).base_unit && strcmp(unitstr, unit_conversion.at(table, i).unit) === 0) {
      let cvalue: number = value * unit_conversion.at(table, i).multiplier;
      // If the user gave a fractional value such as "30.1GB", round it
      // off to the nearest multiple of the next smaller unit, if there
      // is one.
      if (unit_conversion.at(table, i + 1).unit.$i8(0) !== 0 && base_unit === unit_conversion.at(table, i + 1).base_unit) {
        cvalue = rint(cvalue / unit_conversion.at(table, i + 1).multiplier) * unit_conversion.at(table, i + 1).multiplier;
      }
      base_value[0] = cvalue;
      return true;
    }
  }
  return false;
}

/**
 * Convert an integer value in some base unit to a human-friendly unit.
 *
 * The output unit is chosen so that it's the greatest unit that can represent
 * the value without loss.  For example, if the base unit is GUC_UNIT_KB, 1024
 * is converted to 1 MB, but 1025 is represented as 1025 kB.
 */
export function convert_int_from_base_unit(base_value: bigint, base_unit: number, value: Arr<bigint>, unit: Arr<Ptr>): void {
  let table: unit_conversion = null;
  unit[0] = null;
  if (base_unit & GUC_UNIT_MEMORY) {
    table = firstOf(memory_unit_conversion_table);
  } else {
    table = firstOf(time_unit_conversion_table);
  }
  for (let i: number = 0; unit_conversion.at(table, i).unit.$i8(0); i++) {
    if (base_unit === unit_conversion.at(table, i).base_unit) {
      // Accept the first conversion that divides the value evenly.  We
      // assume that the conversions for each base unit are ordered from
      // greatest unit to the smallest!
      if (unit_conversion.at(table, i).multiplier <= 1 || base_value % BigInt(Math.trunc(unit_conversion.at(table, i).multiplier)) === 0n) {
        value[0] = BigInt(Math.trunc(rint(Number(base_value) / unit_conversion.at(table, i).multiplier)));
        unit[0] = unit_conversion.at(table, i).unit;
        break;
      }
    }
  }
}

/**
 * Convert a floating-point value in some base unit to a human-friendly unit.
 *
 * Same as above, except we have to do the math a bit differently, and
 * there's a possibility that we don't find any exact divisor.
 */
export function convert_real_from_base_unit(base_value: number, base_unit: number, value: Arr<number>, unit: Arr<Ptr>): void {
  let table: unit_conversion = null;
  unit[0] = null;
  if (base_unit & GUC_UNIT_MEMORY) {
    table = firstOf(memory_unit_conversion_table);
  } else {
    table = firstOf(time_unit_conversion_table);
  }
  for (let i: number = 0; unit_conversion.at(table, i).unit.$i8(0); i++) {
    if (base_unit === unit_conversion.at(table, i).base_unit) {
      // Accept the first conversion that divides the value evenly; or
      // if there is none, use the smallest (last) target unit.
      //
      // What we actually care about here is whether snprintf with "%g"
      // will print the value as an integer, so the obvious test of
      // "*value == rint(*value)" is too strict; roundoff error might
      // make us choose an unreasonably small unit.  As a compromise,
      // accept a divisor that is within 1e-8 of producing an integer.
      value[0] = base_value / unit_conversion.at(table, i).multiplier;
      unit[0] = unit_conversion.at(table, i).unit;
      if (value[0] > 0 && fabs(rint(value[0]) / value[0] - 1) <= 1e-8) {
        break;
      }
    }
  }
}

/**
 * Return the name of a GUC's base unit (e.g. "ms") given its flags.
 * Return NULL if the GUC is unitless.
 */
let get_config_unit_name$bbuf: Ptr = newBytes(8);
let get_config_unit_name$xbuf: Ptr = newBytes(8);

export function get_config_unit_name(flags: number): Ptr {
  switch (flags & GUC_UNIT) {
    case 0:
      return null; // GUC has no units
    case GUC_UNIT_BYTE:
      return $("B");
    case GUC_UNIT_KB:
      return $("kB");
    case GUC_UNIT_MB:
      return $("MB");
    case GUC_UNIT_BLOCKS:
      {
        // initialize if first time through
        if (get_config_unit_name$bbuf.$m.i8[get_config_unit_name$bbuf.$o] === 0 /* \x0 */) {
          pg_snprintf(get_config_unit_name$bbuf, 8, "%dkB", Math.trunc(BLCKSZ / 1024));
        }
        return get_config_unit_name$bbuf;
      }
    case GUC_UNIT_XBLOCKS:
      {
        // initialize if first time through
        if (get_config_unit_name$xbuf.$m.i8[get_config_unit_name$xbuf.$o] === 0 /* \x0 */) {
          pg_snprintf(get_config_unit_name$xbuf, 8, "%dkB", Math.trunc(XLOG_BLCKSZ / 1024));
        }
        return get_config_unit_name$xbuf;
      }
    case GUC_UNIT_MS:
      return $("ms");
    case GUC_UNIT_S:
      return $("s");
    case GUC_UNIT_MIN:
      return $("min");
    default:
      throw elog(21, $c, 2755, 'get_config_unit_name')("unrecognized GUC units value: %d", flags & 2130706432);
      return null;
  }
}

/**
 * Try to parse value as an integer.  The accepted formats are the
 * usual decimal, octal, or hexadecimal formats, as well as floating-point
 * formats (which will be rounded to integer after any units conversion).
 * Optionally, the value can be followed by a unit name if "flags" indicates
 * a unit is allowed.
 *
 * If the string parses okay, return true, else false.
 * If okay and result is not NULL, return the value in *result.
 * If not okay and hintmsg is not NULL, *hintmsg is set to a suitable
 * HINT message, or NULL if no hint provided.
 */
export function parse_int(value: Ptr, result: Arr<number>, flags: number, hintmsg: Arr<Ptr>): boolean {
  // We assume here that double is wide enough to represent any integer
  // value with adequate precision.
  const val = [0];
  const endptr = [null] as Arr<Ptr>;
  // To suppress compiler warnings, always set output params
  if (result) {
    result[0] = 0;
  }
  if (hintmsg) {
    hintmsg[0] = null;
  }
  // Try to parse as an integer (allowing octal or hex input).  If the
  // conversion stops at a decimal point or 'e', or overflows, re-parse as
  // float.  This should work fine as long as we have no unit names starting
  // with 'e'.  If we ever do, the test could be extended to check for a
  // sign or digit after 'e', but for now that's unnecessary.
  set_errno(0);
  val[0] = strtol(value, endptr, 0);
  if (endptr[0].$i8(0) === 46 /* '.' */ || endptr[0].$i8(0) === 101 /* 'e' */ || endptr[0].$i8(0) === 69 /* 'E' */ || errno === ERANGE) {
    set_errno(0);
    val[0] = strtod(value, endptr);
  }
  if (samePtr(endptr[0], value) || errno === ERANGE) {
    return false; // no HINT for these cases
  }
  // reject NaN (infinities will fail range check below)
  if (Number.isNaN(val[0])) {
    return false; // treat same as syntax error; no HINT
  }
  // allow whitespace between number and unit
  while (__ctype_b_loc()[0][endptr[0].$i8(0) & 0xff] & _ISspace) {
    endptr[0] = endptr[0].$add(1);
  }
  // Handle possible unit
  if (endptr[0].$i8(0) !== 0 /* \x0 */) {
    if ((flags & GUC_UNIT) === 0) {
      return false; // this setting does not accept a unit
    }
    if (!convert_to_base_unit(val[0], endptr[0], flags & GUC_UNIT, val)) {
      // invalid unit, or garbage after the unit; set hint and fail.
      if (hintmsg) {
        if (flags & GUC_UNIT_MEMORY) {
          hintmsg[0] = memory_units_hint;
        } else {
          hintmsg[0] = time_units_hint;
        }
      }
      return false;
    }
  }
  // Round to int, then check for overflow
  val[0] = rint(val[0]);
  if (val[0] > INT_MAX || val[0] < INT_MIN) {
    if (hintmsg) {
      hintmsg[0] = $("Value exceeds integer range.");
    }
    return false;
  }
  if (result) {
    result[0] = Math.trunc(val[0]);
  }
  return true;
}

/**
 * Try to parse value as a floating point number in the usual format.
 * Optionally, the value can be followed by a unit name if "flags" indicates
 * a unit is allowed.
 *
 * If the string parses okay, return true, else false.
 * If okay and result is not NULL, return the value in *result.
 * If not okay and hintmsg is not NULL, *hintmsg is set to a suitable
 * HINT message, or NULL if no hint provided.
 */
export function parse_real(value: Ptr, result: Arr<number>, flags: number, hintmsg: Arr<Ptr>): boolean {
  const val = [0];
  const endptr = [null] as Arr<Ptr>;
  // To suppress compiler warnings, always set output params
  if (result) {
    result[0] = 0;
  }
  if (hintmsg) {
    hintmsg[0] = null;
  }
  set_errno(0);
  val[0] = strtod(value, endptr);
  if (samePtr(endptr[0], value) || errno === ERANGE) {
    return false; // no HINT for these cases
  }
  // reject NaN (infinities will fail range checks later)
  if (Number.isNaN(val[0])) {
    return false; // treat same as syntax error; no HINT
  }
  // allow whitespace between number and unit
  while (__ctype_b_loc()[0][endptr[0].$i8(0) & 0xff] & _ISspace) {
    endptr[0] = endptr[0].$add(1);
  }
  // Handle possible unit
  if (endptr[0].$i8(0) !== 0 /* \x0 */) {
    if ((flags & GUC_UNIT) === 0) {
      return false; // this setting does not accept a unit
    }
    if (!convert_to_base_unit(val[0], endptr[0], flags & GUC_UNIT, val)) {
      // invalid unit, or garbage after the unit; set hint and fail.
      if (hintmsg) {
        if (flags & GUC_UNIT_MEMORY) {
          hintmsg[0] = memory_units_hint;
        } else {
          hintmsg[0] = time_units_hint;
        }
      }
      return false;
    }
  }
  if (result) {
    result[0] = val[0];
  }
  return true;
}

/**
 * Lookup the name for an enum option with the selected value.
 * Should only ever be called with known-valid values, so throws
 * an elog(ERROR) if the enum option is not found.
 *
 * The returned string is a pointer to static data and not
 * allocated for modification.
 */
export function config_enum_lookup_by_value(record: config_handle, val: number): Ptr {
  for (let entry: config_enum_entry = record._enum.options; entry !== null && entry.name !== null; entry = config_enum_entry.at(entry, 1)) {
    if (entry.val === val) {
      return entry.name;
    }
  }
  throw elog(21, $c, 2935, 'config_enum_lookup_by_value')("could not find enum option %d for %s", val, record.name);
  return null; // silence compiler
}

/**
 * Lookup the value for an enum option with the selected name
 * (case-insensitive).
 * If the enum option is found, sets the retval value and returns
 * true. If it's not found, return false and retval is set to 0.
 */
export function config_enum_lookup_by_name(record: config_enum, value: Ptr, retval: Arr<number>): boolean {
  for (let entry: config_enum_entry = record.options; entry !== null && entry.name !== null; entry = config_enum_entry.at(entry, 1)) {
    if (pg_strcasecmp(value, entry.name) === 0) {
      retval[0] = entry.val;
      return true;
    }
  }
  retval[0] = 0;
  return false;
}

/**
 * Return a palloc'd string listing all the available options for an enum GUC
 * (excluding hidden ones), separated by the given separator.
 * If prefix is non-NULL, it is added before the first enum value.
 * If suffix is non-NULL, it is added to the end of the string.
 */
export function config_enum_get_options(record: config_enum, prefix: Ptr, suffix: Ptr, separator: Ptr): Ptr {
  let seplen: number = 0;
  const retstr = new StringInfoData();
  initStringInfo(retstr);
  appendStringInfoString(retstr, prefix);
  seplen = strlen(separator) | 0;
  for (let entry: config_enum_entry = record.options; entry !== null && entry.name !== null; entry = config_enum_entry.at(entry, 1)) {
    if (!entry.hidden) {
      appendStringInfoString(retstr, entry.name);
      appendBinaryStringInfo(retstr, separator, seplen);
    }
  }
  // All the entries may have been hidden, leaving the string empty if no
  // prefix was given. This indicates a broken GUC setup, since there is no
  // use for an enum without any values, so we just check to make sure we
  // don't write to invalid memory instead of actually trying to do
  // something smart with it.
  if (retstr.len >= seplen) {
    // Replace final separator
    retstr.data.$put(retstr.len - seplen, 0 /* \x0 */);
    retstr.len -= seplen;
  }
  appendStringInfoString(retstr, suffix);
  return retstr.data;
}

/**
 * Parse and validate a proposed value for the specified configuration
 * parameter.
 *
 * This does built-in checks (such as range limits for an integer parameter)
 * and also calls any check hook the parameter may have.
 *
 * record: GUC variable's info record
 * value: proposed value, as a string
 * source: identifies source of value (check hooks may need this)
 * elevel: level to log any error reports at
 * newval: on success, converted parameter value is returned here
 * newextra: on success, receives any "extra" data returned by check hook
 * (caller must initialize *newextra to NULL)
 *
 * Returns true if OK, false if not (or throws error, if elevel >= ERROR)
 */
export function parse_and_validate_value(record: config_handle, value: Ptr, source: GucSource, elevel: number, newval: config_var_val, newextra: Arr<any>): boolean {
  switch (record.vartype) {
    case PGC_BOOL:
      {
        if (!parse_bool(value, newval.boolval$)) {
          ereport(elevel, $c, 3039, 'parse_and_validate_value')?.(errcode(50856066), errmsg("parameter \"%s\" requires a Boolean value", record.name));
          return false;
        }
        if (!call_bool_check_hook(record, newval.boolval$, newextra, source, elevel)) {
          return false;
        }
      }
      break;
    case PGC_INT:
      {
        const conf: config_int = record._int;
        const hintmsg = [null] as Arr<Ptr>;
        if (!parse_int(value, newval.intval$, record.flags, hintmsg)) {
          ereport(elevel, $c, 3059, 'parse_and_validate_value')?.(errcode(50856066), errmsg("invalid value for parameter \"%s\": \"%s\"", record.name, value), hintmsg[0] ? errhint("%s", hintmsg[0]) : 0);
          return false;
        }
        if (newval.intval < conf.min || newval.intval > conf.max) {
          let unit: Ptr = get_config_unit_name(record.flags);
          let unitspace: Ptr = null;
          if (unit) {
            unitspace = $(" ");
          } else {
            unit = unitspace = $("");
          }
          ereport(elevel, $c, 3077, 'parse_and_validate_value')?.(errcode(50856066), errmsg("%d%s%s is outside the valid range for parameter \"%s\" (%d%s%s .. %d%s%s)", newval.intval, unitspace, unit, record.name, conf.min, unitspace, unit, conf.max, unitspace, unit));
          return false;
        }
        if (!call_int_check_hook(record, newval.intval$, newextra, source, elevel)) {
          return false;
        }
      }
      break;
    case PGC_REAL:
      {
        const conf: config_real = record._real;
        const hintmsg = [null] as Arr<Ptr>;
        if (!parse_real(value, newval.realval$, record.flags, hintmsg)) {
          ereport(elevel, $c, 3100, 'parse_and_validate_value')?.(errcode(50856066), errmsg("invalid value for parameter \"%s\": \"%s\"", record.name, value), hintmsg[0] ? errhint("%s", hintmsg[0]) : 0);
          return false;
        }
        if (newval.realval < conf.min || newval.realval > conf.max) {
          let unit: Ptr = get_config_unit_name(record.flags);
          let unitspace: Ptr = null;
          if (unit) {
            unitspace = $(" ");
          } else {
            unit = unitspace = $("");
          }
          ereport(elevel, $c, 3118, 'parse_and_validate_value')?.(errcode(50856066), errmsg("%g%s%s is outside the valid range for parameter \"%s\" (%g%s%s .. %g%s%s)", newval.realval, unitspace, unit, record.name, conf.min, unitspace, unit, conf.max, unitspace, unit));
          return false;
        }
        if (!call_real_check_hook(record, newval.realval$, newextra, source, elevel)) {
          return false;
        }
      }
      break;
    case PGC_STRING:
      {
        // The value passed by the caller could be transient, so we
        // always strdup it.
        newval.stringval = guc_strdup(elevel, value);
        if (newval.stringval === null) {
          return false;
        }
        // The only built-in "parsing" check we have is to apply
        // truncation if GUC_IS_NAME.
        if (record.flags & GUC_IS_NAME) {
          truncate_identifier(newval.stringval, strlen(newval.stringval) | 0, true);
        }
        if (!call_string_check_hook(record, newval.stringval$, newextra, source, elevel)) {
          guc_free(newval.stringval);
          newval.stringval = null;
          return false;
        }
      }
      break;
    case PGC_ENUM:
      {
        const conf: config_enum = record._enum;
        if (!config_enum_lookup_by_name(conf, value, newval.enumval$)) {
          let hintmsg: Ptr = null;
          hintmsg = config_enum_get_options(conf, $("Available values: "), $("."), $(", "));
          // translator: This is the terminator of a list of entity
          // names.
          // translator: This is a separator in a list of entity
          // names.
          ereport(elevel, $c, 3184, 'parse_and_validate_value')?.(errcode(50856066), errmsg("invalid value for parameter \"%s\": \"%s\"", record.name, value), hintmsg ? errhint("%s", hintmsg) : 0);
          if (hintmsg) {
            pfree(hintmsg);
          }
          return false;
        }
        if (!call_enum_check_hook(record, newval.enumval$, newextra, source, elevel)) {
          return false;
        }
      }
      break;
  }
  return true;
}

/**
 * set_config_option: sets option `name' to given value.
 *
 * The value should be a string, which will be parsed and converted to
 * the appropriate data type.  The context and source parameters indicate
 * in which context this function is being called, so that it can apply the
 * access restrictions properly.
 *
 * If value is NULL, set the option to its default value (normally the
 * reset_val, but if source == PGC_S_DEFAULT we instead use the boot_val).
 *
 * action indicates whether to set the value globally in the session, locally
 * to the current top transaction, or just for the duration of a function call.
 *
 * If changeVal is false then don't really set the option but do all
 * the checks to see if it would work.
 *
 * elevel should normally be passed as zero, allowing this function to make
 * its standard choice of ereport level.  However some callers need to be
 * able to override that choice; they should pass the ereport level to use.
 *
 * is_reload should be true only when called from read_nondefault_variables()
 * or RestoreGUCState(), where we are trying to load some other process's
 * GUC settings into a new process.
 *
 * Return value:
 * +1: the value is valid and was successfully applied.
 * 0:  the name or value is invalid, or it's invalid to try to set
 *   this GUC now; but elevel was less than ERROR (see below).
 * -1: no error detected, but the value was not applied, either
 *   because changeVal is false or there is some overriding setting.
 *
 * If there is an error (non-existing option, invalid value, etc) then an
 * ereport(ERROR) is thrown *unless* this is called for a source for which
 * we don't want an ERROR (currently, those are defaults, the config file,
 * and per-database or per-user settings, as well as callers who specify
 * a less-than-ERROR elevel).  In those cases we write a suitable error
 * message via ereport() and return 0.
 *
 * See also SetConfigOption for an external interface.
 */
export function set_config_option(name: Ptr, value: Ptr, context: GucContext, source: GucSource, action: GucAction, changeVal: boolean, elevel: number, is_reload: boolean): number {
  let srole: Oid = 0;
  // Non-interactive sources should be treated as having all privileges,
  // except for PGC_S_CLIENT.  Note in particular that this is true for
  // pg_db_role_setting sources (PGC_S_GLOBAL etc): we assume a suitable
  // privilege check was done when the pg_db_role_setting entry was made.
  if (source >= PGC_S_INTERACTIVE || source === PGC_S_CLIENT) {
    srole = GetUserId();
  } else {
    srole = BOOTSTRAP_SUPERUSERID;
  }
  return set_config_with_handle(name, null, value, context, source, srole, action, changeVal, elevel, is_reload);
}

/**
 * set_config_option_ext: sets option `name' to given value.
 *
 * This API adds the ability to explicitly specify which role OID
 * is considered to be setting the value.  Most external callers can use
 * set_config_option() and let it determine that based on the GucSource,
 * but there are a few that are supplying a value that was determined
 * in some special way and need to override the decision.  Also, when
 * restoring a previously-assigned value, it's important to supply the
 * same role OID that set the value originally; so all guc.c callers
 * that are doing that type of thing need to call this directly.
 *
 * Generally, srole should be GetUserId() when the source is a SQL operation,
 * or BOOTSTRAP_SUPERUSERID if the source is a config file or similar.
 */
export function set_config_option_ext(name: Ptr, value: Ptr, context: GucContext, source: GucSource, srole: Oid, action: GucAction, changeVal: boolean, elevel: number, is_reload: boolean): number {
  return set_config_with_handle(name, null, value, context, source, srole, action, changeVal, elevel, is_reload);
}

/**
 * set_config_with_handle: sets option `name' to given value.
 *
 * This API adds the ability to pass a 'handle' argument, which can be
 * obtained by the caller from get_config_handle().  NULL has no effect,
 * but a non-null value avoids the need to search the GUC tables.
 *
 * This should be used by callers which repeatedly set the same config
 * option(s), and want to avoid the overhead of a hash lookup each time.
 */
export function set_config_with_handle(name: Ptr, handle: config_handle, value: Ptr, context: GucContext, source: GucSource, srole: Oid, action: GucAction, changeVal: boolean, elevel: number, is_reload: boolean): number {
  let record: config_handle = null;
  const newextra = [null] as Arr<any>;
  let prohibitValueChange: boolean = false;
  let makeDefault: boolean = false;
  if (elevel === 0) {
    if (source === PGC_S_DEFAULT || source === PGC_S_FILE) {
      // To avoid cluttering the log, only the postmaster bleats loudly
      // about problems with the config file.
      elevel = IsUnderPostmaster ? DEBUG3 : LOG;
    } else if (source === PGC_S_GLOBAL || source === PGC_S_DATABASE || source === PGC_S_USER || source === PGC_S_DATABASE_USER) {
      elevel = WARNING;
    } else {
      elevel = ERROR;
    }
  }
  // if handle is specified, no need to look up option
  if (handle === null) {
    record = find_option(name, true, false, elevel);
    if (record === null) {
      return 0;
    }
  } else {
    record = handle;
  }
  // GUC_ACTION_SAVE changes are acceptable during a parallel operation,
  // because the current worker will also pop the change.  We're probably
  // dealing with a function having a proconfig entry.  Only the function's
  // body should observe the change, and peer workers do not share in the
  // execution of a function call started by this worker.
  //
  // Also allow normal setting if the GUC is marked GUC_ALLOW_IN_PARALLEL.
  //
  // Other changes might need to affect other workers, so forbid them. Note,
  // that parallel autovacuum leader is an exception because cost-based
  // delays need to be affected to parallel autovacuum workers. These
  // parameters are propagated to its workers during parallel vacuum (see
  // vacuumparallel.c for details). All other changes will affect only the
  // parallel autovacuum leader.
  if (IsInParallelMode() && MyBackendType !== B_AUTOVAC_WORKER && changeVal && action !== GUC_ACTION_SAVE && (record.flags & GUC_ALLOW_IN_PARALLEL) === 0) {
    ereport(elevel, $c, 3372, 'set_config_with_handle')?.(errcode(322), errmsg("parameter \"%s\" cannot be set during a parallel operation", record.name));
    return 0;
  }
  // Check if the option can be set at this time. See guc.h for the precise
  // rules.
  switch (record.context) {
    case PGC_INTERNAL:
      if (context !== PGC_INTERNAL) {
        ereport(elevel, $c, 3388, 'set_config_with_handle')?.(errcode(33685829), errmsg("parameter \"%s\" cannot be changed", record.name));
        return 0;
      }
      break;
    case PGC_POSTMASTER:
      if (context === PGC_SIGHUP) {
        // We are re-reading a PGC_POSTMASTER variable from
        // postgresql.conf.  We can't change the setting, so we should
        // give a warning if the DBA tries to change it.  However,
        // because of variant formats, canonicalization by check
        // hooks, etc, we can't just compare the given string directly
        // to what's stored.  Set a flag to check below after we have
        // the final storable value.
        prohibitValueChange = true;
      } else if (context !== PGC_POSTMASTER) {
        ereport(elevel, $c, 3411, 'set_config_with_handle')?.(errcode(33685829), errmsg("parameter \"%s\" cannot be changed without restarting the server", record.name));
        return 0;
      }
      break;
    case PGC_SIGHUP:
      if (context !== PGC_SIGHUP && context !== PGC_POSTMASTER) {
        ereport(elevel, $c, 3421, 'set_config_with_handle')?.(errcode(33685829), errmsg("parameter \"%s\" cannot be changed now", record.name));
        return 0;
      }
      // Hmm, the idea of the SIGHUP context is "ought to be global, but
      // can be changed after postmaster start". But there's nothing
      // that prevents a crafty administrator from sending SIGHUP
      // signals to individual backends only.
      break;
    case PGC_SU_BACKEND:
      if (context === PGC_BACKEND) {
        // Check whether the requesting user has been granted
        // privilege to set this GUC.
        let aclresult: AclResult = 0;
        aclresult = pg_parameter_aclcheck(record.name, srole, 4096n);
        if (aclresult !== ACLCHECK_OK) {
          // No granted privilege
          ereport(elevel, $c, 3448, 'set_config_with_handle')?.(errcode(16797828), errmsg("permission denied to set parameter \"%s\"", record.name));
          return 0;
        }
      }
      // fall through to process the same as PGC_BACKEND
    case PGC_BACKEND:
      if (context === PGC_SIGHUP) {
        // If a PGC_BACKEND or PGC_SU_BACKEND parameter is changed in
        // the config file, we want to accept the new value in the
        // postmaster (whence it will propagate to
        // subsequently-started backends), but ignore it in existing
        // backends.  This is a tad klugy, but necessary because we
        // don't re-read the config file during backend start.
        //
        // However, if changeVal is false then plow ahead anyway since
        // we are trying to find out if the value is potentially good,
        // not actually use it.
        //
        // In EXEC_BACKEND builds, this works differently: we load all
        // non-default settings from the CONFIG_EXEC_PARAMS file
        // during backend start.  In that case we must accept
        // PGC_SIGHUP settings, so as to have the same value as if
        // we'd forked from the postmaster.  This can also happen when
        // using RestoreGUCState() within a background worker that
        // needs to have the same settings as the user backend that
        // started it. is_reload will be true when either situation
        // applies.
        if (IsUnderPostmaster && changeVal && !is_reload) {
          return -1;
        }
      } else if (context !== PGC_POSTMASTER && context !== PGC_BACKEND && context !== PGC_SU_BACKEND && source !== PGC_S_CLIENT) {
        ereport(elevel, $c, 3490, 'set_config_with_handle')?.(errcode(33685829), errmsg("parameter \"%s\" cannot be set after connection start", record.name));
        return 0;
      }
      break;
    case PGC_SUSET:
      if (context === PGC_USERSET || context === PGC_BACKEND) {
        // Check whether the requesting user has been granted
        // privilege to set this GUC.
        let aclresult: AclResult = 0;
        aclresult = pg_parameter_aclcheck(record.name, srole, 4096n);
        if (aclresult !== ACLCHECK_OK) {
          // No granted privilege
          ereport(elevel, $c, 3510, 'set_config_with_handle')?.(errcode(16797828), errmsg("permission denied to set parameter \"%s\"", record.name));
          return 0;
        }
      }
      break;
    case PGC_USERSET:
      // always okay
      break;
  }
  // Disallow changing GUC_NOT_WHILE_SEC_REST values if we are inside a
  // security restriction context.  We can reject this regardless of the GUC
  // context or source, mainly because sources that it might be reasonable
  // to override for won't be seen while inside a function.
  //
  // Note: variables marked GUC_NOT_WHILE_SEC_REST should usually be marked
  // GUC_NO_RESET_ALL as well, because ResetAllOptions() doesn't check this.
  // An exception might be made if the reset value is assumed to be "safe".
  //
  // Note: this flag is currently used for "session_authorization" and
  // "role".  We need to prohibit changing these inside a local userid
  // context because when we exit it, GUC won't be notified, leaving things
  // out of sync.  (This could be fixed by forcing a new GUC nesting level,
  // but that would change behavior in possibly-undesirable ways.)  Also, we
  // prohibit changing these in a security-restricted operation because
  // otherwise RESET could be used to regain the session user's privileges.
  if (record.flags & GUC_NOT_WHILE_SEC_REST) {
    if (InLocalUserIdChange()) {
      // Phrasing of this error message is historical, but it's the most
      // common case.
      ereport(elevel, $c, 3549, 'set_config_with_handle')?.(errcode(16797828), errmsg("cannot set parameter \"%s\" within security-definer function", record.name));
      return 0;
    }
    if (InSecurityRestrictedOperation()) {
      ereport(elevel, $c, 3557, 'set_config_with_handle')?.(errcode(16797828), errmsg("cannot set parameter \"%s\" within security-restricted operation", record.name));
      return 0;
    }
  }
  // Disallow resetting and saving GUC_NO_RESET values
  if (record.flags & GUC_NO_RESET) {
    if (value === null) {
      ereport(elevel, $c, 3570, 'set_config_with_handle')?.(errcode(1088), errmsg("parameter \"%s\" cannot be reset", record.name));
      return 0;
    }
    if (action === GUC_ACTION_SAVE) {
      ereport(elevel, $c, 3577, 'set_config_with_handle')?.(errcode(1088), errmsg("parameter \"%s\" cannot be set locally in functions", record.name));
      return 0;
    }
  }
  // Should we set reset/stacked values?  (If so, the behavior is not
  // transactional.)  This is done either when we get a default value from
  // the database's/user's/client's default settings or when we reset a
  // value to its default.
  makeDefault = changeVal && source <= PGC_S_OVERRIDE && (value !== null || source === PGC_S_DEFAULT);
  // Ignore attempted set if overridden by previously processed setting.
  // However, if changeVal is false then plow ahead anyway since we are
  // trying to find out if the value is potentially good, not actually use
  // it. Also keep going if makeDefault is true, since we may want to set
  // the reset/stacked values even if we can't set the variable itself.
  if (record.source > source) {
    if (changeVal && !makeDefault) {
      elog(12, $c, 3605, 'set_config_with_handle')?.("\"%s\": setting ignored because previous source is higher priority", record.name);
      return -1;
    }
    changeVal = false;
  }
  const newval_union = new config_var_val();
  // Evaluate value and set variable.
  switch (record.vartype) {
    case PGC_BOOL:
      {
        const conf: config_bool = record._bool;
        if (value) {
          if (!parse_and_validate_value(record, value, source, elevel, newval_union, newextra)) {
            return 0;
          }
        } else if (source === PGC_S_DEFAULT) {
          newval_union.boolval = conf.boot_val;
          if (!call_bool_check_hook(record, newval_union.boolval$, newextra, source, elevel)) {
            return 0;
          }
        } else {
          newval_union.boolval = conf.reset_val;
          newextra[0] = record.reset_extra;
          source = record.reset_source;
          context = record.reset_scontext;
          srole = record.reset_srole;
        }
        if (prohibitValueChange) {
          // Release newextra, unless it's reset_extra
          if (newextra[0] !== null && !extra_field_used(record, newextra[0])) {
            guc_free(newextra[0]);
          }
          if (conf.variable[0] !== newval_union.boolval) {
            record.status |= GUC_PENDING_RESTART;
            ereport(elevel, $c, 3655, 'set_config_with_handle')?.(errcode(33685829), errmsg("parameter \"%s\" cannot be changed without restarting the server", record.name));
            return 0;
          }
          record.status &= ~GUC_PENDING_RESTART;
          return -1;
        }
        if (changeVal) {
          // Save old value to support transaction abort
          if (!makeDefault) {
            push_old_value(record, action);
          }
          if (conf.assign_hook) {
            conf.assign_hook(newval_union.boolval, newextra[0]);
          }
          conf.variable[0] = newval_union.boolval;
          set_extra_field(record, record.extra$, newextra[0]);
          set_guc_source(record, source);
          record.scontext = context;
          record.srole = srole;
        }
        if (makeDefault) {
          if (record.reset_source <= source) {
            conf.reset_val = newval_union.boolval;
            set_extra_field(record, record.reset_extra$, newextra[0]);
            record.reset_source = source;
            record.reset_scontext = context;
            record.reset_srole = srole;
          }
          for (let stack: GucStack = record.stack; stack; stack = stack.prev) {
            if (stack.source <= source) {
              stack.prior.val.boolval = newval_union.boolval;
              set_extra_field(record, stack.prior.extra$, newextra[0]);
              stack.source = source;
              stack.scontext = context;
              stack.srole = srole;
            }
          }
        }
        // Perhaps we didn't install newextra anywhere
        if (newextra[0] !== null && !extra_field_used(record, newextra[0])) {
          guc_free(newextra[0]);
        }
        break;
      }
    case PGC_INT:
      {
        const conf: config_int = record._int;
        if (value) {
          if (!parse_and_validate_value(record, value, source, elevel, newval_union, newextra)) {
            return 0;
          }
        } else if (source === PGC_S_DEFAULT) {
          newval_union.intval = conf.boot_val;
          if (!call_int_check_hook(record, newval_union.intval$, newextra, source, elevel)) {
            return 0;
          }
        } else {
          newval_union.intval = conf.reset_val;
          newextra[0] = record.reset_extra;
          source = record.reset_source;
          context = record.reset_scontext;
          srole = record.reset_srole;
        }
        if (prohibitValueChange) {
          // Release newextra, unless it's reset_extra
          if (newextra[0] !== null && !extra_field_used(record, newextra[0])) {
            guc_free(newextra[0]);
          }
          if (conf.variable[0] !== newval_union.intval) {
            record.status |= GUC_PENDING_RESTART;
            ereport(elevel, $c, 3751, 'set_config_with_handle')?.(errcode(33685829), errmsg("parameter \"%s\" cannot be changed without restarting the server", record.name));
            return 0;
          }
          record.status &= ~GUC_PENDING_RESTART;
          return -1;
        }
        if (changeVal) {
          // Save old value to support transaction abort
          if (!makeDefault) {
            push_old_value(record, action);
          }
          if (conf.assign_hook) {
            conf.assign_hook(newval_union.intval, newextra[0]);
          }
          conf.variable[0] = newval_union.intval;
          set_extra_field(record, record.extra$, newextra[0]);
          set_guc_source(record, source);
          record.scontext = context;
          record.srole = srole;
        }
        if (makeDefault) {
          if (record.reset_source <= source) {
            conf.reset_val = newval_union.intval;
            set_extra_field(record, record.reset_extra$, newextra[0]);
            record.reset_source = source;
            record.reset_scontext = context;
            record.reset_srole = srole;
          }
          for (let stack: GucStack = record.stack; stack; stack = stack.prev) {
            if (stack.source <= source) {
              stack.prior.val.intval = newval_union.intval;
              set_extra_field(record, stack.prior.extra$, newextra[0]);
              stack.source = source;
              stack.scontext = context;
              stack.srole = srole;
            }
          }
        }
        // Perhaps we didn't install newextra anywhere
        if (newextra[0] !== null && !extra_field_used(record, newextra[0])) {
          guc_free(newextra[0]);
        }
        break;
      }
    case PGC_REAL:
      {
        const conf: config_real = record._real;
        if (value) {
          if (!parse_and_validate_value(record, value, source, elevel, newval_union, newextra)) {
            return 0;
          }
        } else if (source === PGC_S_DEFAULT) {
          newval_union.realval = conf.boot_val;
          if (!call_real_check_hook(record, newval_union.realval$, newextra, source, elevel)) {
            return 0;
          }
        } else {
          newval_union.realval = conf.reset_val;
          newextra[0] = record.reset_extra;
          source = record.reset_source;
          context = record.reset_scontext;
          srole = record.reset_srole;
        }
        if (prohibitValueChange) {
          // Release newextra, unless it's reset_extra
          if (newextra[0] !== null && !extra_field_used(record, newextra[0])) {
            guc_free(newextra[0]);
          }
          if (conf.variable[0] !== newval_union.realval) {
            record.status |= GUC_PENDING_RESTART;
            ereport(elevel, $c, 3847, 'set_config_with_handle')?.(errcode(33685829), errmsg("parameter \"%s\" cannot be changed without restarting the server", record.name));
            return 0;
          }
          record.status &= ~GUC_PENDING_RESTART;
          return -1;
        }
        if (changeVal) {
          // Save old value to support transaction abort
          if (!makeDefault) {
            push_old_value(record, action);
          }
          if (conf.assign_hook) {
            conf.assign_hook(newval_union.realval, newextra[0]);
          }
          conf.variable[0] = newval_union.realval;
          set_extra_field(record, record.extra$, newextra[0]);
          set_guc_source(record, source);
          record.scontext = context;
          record.srole = srole;
        }
        if (makeDefault) {
          if (record.reset_source <= source) {
            conf.reset_val = newval_union.realval;
            set_extra_field(record, record.reset_extra$, newextra[0]);
            record.reset_source = source;
            record.reset_scontext = context;
            record.reset_srole = srole;
          }
          for (let stack: GucStack = record.stack; stack; stack = stack.prev) {
            if (stack.source <= source) {
              stack.prior.val.realval = newval_union.realval;
              set_extra_field(record, stack.prior.extra$, newextra[0]);
              stack.source = source;
              stack.scontext = context;
              stack.srole = srole;
            }
          }
        }
        // Perhaps we didn't install newextra anywhere
        if (newextra[0] !== null && !extra_field_used(record, newextra[0])) {
          guc_free(newextra[0]);
        }
        break;
      }
    case PGC_STRING:
      {
        const conf: config_string = record._string;
        const orig_context: GucContext = context;
        const orig_source: GucSource = source;
        const orig_srole: Oid = srole;
        if (value) {
          if (!parse_and_validate_value(record, value, source, elevel, newval_union, newextra)) {
            return 0;
          }
        } else if (source === PGC_S_DEFAULT) {
          // non-NULL boot_val must always get strdup'd
          if (conf.boot_val !== null) {
            newval_union.stringval = guc_strdup(elevel, conf.boot_val);
            if (newval_union.stringval === null) {
              return 0;
            }
          } else {
            newval_union.stringval = null;
          }
          if (!call_string_check_hook(record, newval_union.stringval$, newextra, source, elevel)) {
            guc_free(newval_union.stringval);
            return 0;
          }
        } else {
          // strdup not needed, since reset_val is already under
          // guc.c's control
          newval_union.stringval = conf.reset_val;
          newextra[0] = record.reset_extra;
          source = record.reset_source;
          context = record.reset_scontext;
          srole = record.reset_srole;
        }
        if (prohibitValueChange) {
          let newval_different: boolean = false;
          // newval shouldn't be NULL, so we're a bit sloppy here
          newval_different = conf.variable[0] === null || newval_union.stringval === null || strcmp(conf.variable[0], newval_union.stringval) !== 0;
          // Release newval, unless it's reset_val
          if (newval_union.stringval !== null && !string_field_used(record, newval_union.stringval)) {
            guc_free(newval_union.stringval);
          }
          // Release newextra, unless it's reset_extra
          if (newextra[0] !== null && !extra_field_used(record, newextra[0])) {
            guc_free(newextra[0]);
          }
          if (newval_different) {
            record.status |= GUC_PENDING_RESTART;
            ereport(elevel, $c, 3972, 'set_config_with_handle')?.(errcode(33685829), errmsg("parameter \"%s\" cannot be changed without restarting the server", record.name));
            return 0;
          }
          record.status &= ~GUC_PENDING_RESTART;
          return -1;
        }
        if (changeVal) {
          // Save old value to support transaction abort
          if (!makeDefault) {
            push_old_value(record, action);
          }
          if (conf.assign_hook) {
            conf.assign_hook(newval_union.stringval, newextra[0]);
          }
          set_string_field(record, conf.variable, newval_union.stringval);
          set_extra_field(record, record.extra$, newextra[0]);
          set_guc_source(record, source);
          record.scontext = context;
          record.srole = srole;
          // Ugly hack: during SET session_authorization, forcibly
          // do SET ROLE NONE with the same context/source/etc, so
          // that the effects will have identical lifespan.  This is
          // required by the SQL spec, and it's not possible to do
          // it within the variable's check hook or assign hook
          // because our APIs for those don't pass enough info.
          // However, don't do it if is_reload: in that case we
          // expect that if "role" isn't supposed to be default, it
          // has been or will be set by a separate reload action.
          //
          // Also, for the call from InitializeSessionUserId with
          // source == PGC_S_OVERRIDE, use PGC_S_DYNAMIC_DEFAULT for
          // "role"'s source, so that it's still possible to set
          // "role" from pg_db_role_setting entries.  (See notes in
          // InitializeSessionUserId before changing this.)
          //
          // A fine point: for RESET session_authorization, we do
          // "RESET role" not "SET ROLE NONE" (by passing down NULL
          // rather than "none" for the value).  This would have the
          // same effects in typical cases, but if the reset value
          // of "role" is not "none" it seems better to revert to
          // that.
          if (!is_reload && strcmp(record.name, $("session_authorization")) === 0) {
            set_config_with_handle($("role"), null, value ? $("none") : null, orig_context, orig_source === PGC_S_OVERRIDE ? PGC_S_DYNAMIC_DEFAULT : orig_source, orig_srole, action, true, elevel, false);
          }
        }
        if (makeDefault) {
          if (record.reset_source <= source) {
            set_string_field(record, conf.reset_val$, newval_union.stringval);
            set_extra_field(record, record.reset_extra$, newextra[0]);
            record.reset_source = source;
            record.reset_scontext = context;
            record.reset_srole = srole;
          }
          for (let stack: GucStack = record.stack; stack; stack = stack.prev) {
            if (stack.source <= source) {
              set_string_field(record, stack.prior.val.stringval$, newval_union.stringval);
              set_extra_field(record, stack.prior.extra$, newextra[0]);
              stack.source = source;
              stack.scontext = context;
              stack.srole = srole;
            }
          }
        }
        // Perhaps we didn't install newval anywhere
        if (newval_union.stringval !== null && !string_field_used(record, newval_union.stringval)) {
          guc_free(newval_union.stringval);
        }
        // Perhaps we didn't install newextra anywhere
        if (newextra[0] !== null && !extra_field_used(record, newextra[0])) {
          guc_free(newextra[0]);
        }
        break;
      }
    case PGC_ENUM:
      {
        const conf: config_enum = record._enum;
        if (value) {
          if (!parse_and_validate_value(record, value, source, elevel, newval_union, newextra)) {
            return 0;
          }
        } else if (source === PGC_S_DEFAULT) {
          newval_union.enumval = conf.boot_val;
          if (!call_enum_check_hook(record, newval_union.enumval$, newextra, source, elevel)) {
            return 0;
          }
        } else {
          newval_union.enumval = conf.reset_val;
          newextra[0] = record.reset_extra;
          source = record.reset_source;
          context = record.reset_scontext;
          srole = record.reset_srole;
        }
        if (prohibitValueChange) {
          // Release newextra, unless it's reset_extra
          if (newextra[0] !== null && !extra_field_used(record, newextra[0])) {
            guc_free(newextra[0]);
          }
          if (conf.variable[0] !== newval_union.enumval) {
            record.status |= GUC_PENDING_RESTART;
            ereport(elevel, $c, 4111, 'set_config_with_handle')?.(errcode(33685829), errmsg("parameter \"%s\" cannot be changed without restarting the server", record.name));
            return 0;
          }
          record.status &= ~GUC_PENDING_RESTART;
          return -1;
        }
        if (changeVal) {
          // Save old value to support transaction abort
          if (!makeDefault) {
            push_old_value(record, action);
          }
          if (conf.assign_hook) {
            conf.assign_hook(newval_union.enumval, newextra[0]);
          }
          conf.variable[0] = newval_union.enumval;
          set_extra_field(record, record.extra$, newextra[0]);
          set_guc_source(record, source);
          record.scontext = context;
          record.srole = srole;
        }
        if (makeDefault) {
          if (record.reset_source <= source) {
            conf.reset_val = newval_union.enumval;
            set_extra_field(record, record.reset_extra$, newextra[0]);
            record.reset_source = source;
            record.reset_scontext = context;
            record.reset_srole = srole;
          }
          for (let stack: GucStack = record.stack; stack; stack = stack.prev) {
            if (stack.source <= source) {
              stack.prior.val.enumval = newval_union.enumval;
              set_extra_field(record, stack.prior.extra$, newextra[0]);
              stack.source = source;
              stack.scontext = context;
              stack.srole = srole;
            }
          }
        }
        // Perhaps we didn't install newextra anywhere
        if (newextra[0] !== null && !extra_field_used(record, newextra[0])) {
          guc_free(newextra[0]);
        }
        break;
      }
  }
  if (changeVal && (record.flags & GUC_REPORT) !== 0 && (record.status & GUC_NEEDS_REPORT) === 0) {
    record.status |= GUC_NEEDS_REPORT;
    slist_push_head(guc_report_list, record.report_link);
  }
  return changeVal ? 1 : -1;
}

/**
 * Retrieve a config_handle for the given name, suitable for calling
 * set_config_with_handle(). Only return handle to permanent GUC.
 */
export function get_config_handle(name: Ptr): config_handle {
  const gen: config_handle = find_option(name, false, false, 0);
  if (gen !== null && (gen.flags & GUC_CUSTOM_PLACEHOLDER) === 0) {
    return gen;
  }
  return null;
}

/** Set the fields for source file and line number the setting came from. */
export function set_config_sourcefile(name: Ptr, sourcefile: Ptr, sourceline: number): void {
  let record: config_handle = null;
  let elevel: number = 0;
  // To avoid cluttering the log, only the postmaster bleats loudly about
  // problems with the config file.
  elevel = IsUnderPostmaster ? DEBUG3 : LOG;
  record = find_option(name, true, false, elevel);
  // should not happen
  if (record === null) {
    return;
  }
  sourcefile = guc_strdup(elevel, sourcefile);
  guc_free(record.sourcefile);
  record.sourcefile = sourcefile;
  record.sourceline = sourceline;
}

/**
 * Set a config option to the given value.
 *
 * See also set_config_option; this is just the wrapper to be called from
 * outside GUC.  (This function should be used when possible, because its API
 * is more stable than set_config_option's.)
 *
 * Note: there is no support here for setting source file/line, as it
 * is currently not needed.
 */
export function SetConfigOption(name: Ptr, value: Ptr, context: GucContext, source: GucSource): void {
  set_config_option(name, value, context, source, GUC_ACTION_SET, true, 0, false);
}

/**
 * Fetch the current value of the option `name', as a string.
 *
 * If the option doesn't exist, return NULL if missing_ok is true,
 * otherwise throw an ereport and don't return.
 *
 * If restrict_privileged is true, we also enforce that only superusers and
 * members of the pg_read_all_settings role can see GUC_SUPERUSER_ONLY
 * variables.  This should only be passed as true in user-driven calls.
 *
 * The string is *not* allocated for modification and is really only
 * valid until the next call to configuration related functions.
 */
let GetConfigOption$buffer: Ptr = newBytes(256);

export function GetConfigOption(name: Ptr, missing_ok: boolean, restrict_privileged: boolean): Ptr {
  let record: config_handle = null;
  record = find_option(name, false, missing_ok, ERROR);
  if (record === null) {
    return null;
  }
  if (restrict_privileged && !ConfigOptionIsVisible(record)) {
    throw ereport(21, $c, 4267, 'GetConfigOption')(errcode(16797828), errmsg("permission denied to examine \"%s\"", name), errdetail("Only roles with privileges of the \"%s\" role may examine this parameter.", "pg_read_all_settings"));
  }
  switch (record.vartype) {
    case PGC_BOOL:
      return record._bool.variable[0] ? $("on") : $("off");
    case PGC_INT:
      pg_snprintf(GetConfigOption$buffer, 256, "%d", record._int.variable[0]);
      return GetConfigOption$buffer;
    case PGC_REAL:
      pg_snprintf(GetConfigOption$buffer, 256, "%g", record._real.variable[0]);
      return GetConfigOption$buffer;
    case PGC_STRING:
      return record._string.variable[0] ? record._string.variable[0] : $("");
    case PGC_ENUM:
      return config_enum_lookup_by_value(record, record._enum.variable[0]);
  }
  return null;
}

/**
 * Get the RESET value associated with the given option.
 *
 * Note: this is not re-entrant, due to use of static result buffer;
 * not to mention that a string variable could have its reset_val changed.
 * Beware of assuming the result value is good for very long.
 */
let GetConfigOptionResetString$buffer: Ptr = newBytes(256);

export function GetConfigOptionResetString(name: Ptr): Ptr {
  let record: config_handle = null;
  record = find_option(name, false, false, ERROR);
  if (!ConfigOptionIsVisible(record)) {
    throw ereport(21, $c, 4315, 'GetConfigOptionResetString')(errcode(16797828), errmsg("permission denied to examine \"%s\"", name), errdetail("Only roles with privileges of the \"%s\" role may examine this parameter.", "pg_read_all_settings"));
  }
  switch (record.vartype) {
    case PGC_BOOL:
      return record._bool.reset_val ? $("on") : $("off");
    case PGC_INT:
      pg_snprintf(GetConfigOptionResetString$buffer, 256, "%d", record._int.reset_val);
      return GetConfigOptionResetString$buffer;
    case PGC_REAL:
      pg_snprintf(GetConfigOptionResetString$buffer, 256, "%g", record._real.reset_val);
      return GetConfigOptionResetString$buffer;
    case PGC_STRING:
      return record._string.reset_val ? record._string.reset_val : $("");
    case PGC_ENUM:
      return config_enum_lookup_by_value(record, record._enum.reset_val);
  }
  return null;
}

/**
 * Get the GUC flags associated with the given option.
 *
 * If the option doesn't exist, return 0 if missing_ok is true,
 * otherwise throw an ereport and don't return.
 */
export function GetConfigOptionFlags(name: Ptr, missing_ok: boolean): number {
  let record: config_handle = null;
  record = find_option(name, false, missing_ok, ERROR);
  if (record === null) {
    return 0;
  }
  return record.flags;
}

/**
 * Write updated configuration parameter values into a temporary file.
 * This function traverses the list of parameters and quotes the string
 * values before writing them.
 */
export function write_auto_conf_file(fd: number, filename: Ptr, head: ConfigVariable): void {
  const buf = new StringInfoData();
  initStringInfo(buf);
  // Emit file header containing warning comment
  appendStringInfoString(buf, $("# Do not edit this file manually!\n"));
  appendStringInfoString(buf, $("# It will be overwritten by the ALTER SYSTEM command.\n"));
  set_errno(0);
  if (write(fd, buf.data, buf.len) !== buf.len) {
    // if write didn't set errno, assume problem is no disk space
    if (errno === 0) {
      set_errno(ENOSPC);
    }
    throw ereport(21, $c, 4387, 'write_auto_conf_file')(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", filename));
  }
  // Emit each parameter, properly quoting the value
  for (let item: ConfigVariable = head; item !== null; item = item.next) {
    let escaped: Ptr = null;
    resetStringInfo(buf);
    appendStringInfoString(buf, item.name);
    appendStringInfoString(buf, $(" = '"));
    escaped = escape_single_quotes_ascii(item.value);
    if (escaped === null) {
      throw ereport(21, $c, 4404, 'write_auto_conf_file')(errcode(8389), errmsg("out of memory"));
    }
    appendStringInfoString(buf, escaped);
    free(escaped);
    appendStringInfoString(buf, $("'\n"));
    set_errno(0);
    if (write(fd, buf.data, buf.len) !== buf.len) {
      // if write didn't set errno, assume problem is no disk space
      if (errno === 0) {
        set_errno(ENOSPC);
      }
      throw ereport(21, $c, 4418, 'write_auto_conf_file')(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", filename));
    }
  }
  // fsync before considering the write to be successful
  if (pg_fsync(fd) !== 0) {
    throw ereport(21, $c, 4426, 'write_auto_conf_file')(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", filename));
  }
  pfree(buf.data);
}

/**
 * Update the given list of configuration parameters, adding, replacing
 * or deleting the entry for item "name" (delete if "value" == NULL).
 */
export function replace_auto_config_value(head_p: Arr<ConfigVariable>, tail_p: Arr<ConfigVariable>, name: Ptr, value: Ptr): void {
  let newitem: ConfigVariable = null;
  let next: ConfigVariable = null;
  let prev: ConfigVariable = null;
  // Remove any existing match(es) for "name".  Normally there'd be at most
  // one, but if external tools have modified the config file, there could
  // be more.
  for (let item: ConfigVariable = head_p[0]; item !== null; item = next) {
    next = item.next;
    if (guc_name_compare(item.name, name) === 0) {
      // found a match, delete it
      if (prev) {
        prev.next = next;
      } else {
        head_p[0] = next;
      }
      if (next === null) {
        tail_p[0] = prev;
      }
      pfree(item.name);
      pfree(item.value);
      pfree(item.filename);
      pfree(item);
    } else {
      prev = item;
    }
  }
  // Done if we're trying to delete it
  if (value === null) {
    return;
  }
  // OK, append a new entry
  newitem = new ConfigVariable();
  newitem.name = pstrdup(name);
  newitem.value = pstrdup(value);
  newitem.errmsg = null;
  newitem.filename = pstrdup($("")); // new item has no location
  newitem.sourceline = 0;
  newitem.ignore = false;
  newitem.applied = false;
  newitem.next = null;
  if (head_p[0] === null) {
    head_p[0] = newitem;
  } else {
    tail_p[0].next = newitem;
  }
  tail_p[0] = newitem;
}

/**
 * Execute ALTER SYSTEM statement.
 *
 * Read the old PG_AUTOCONF_FILENAME file, merge in the new variable value,
 * and write out an updated file.  If the command is ALTER SYSTEM RESET ALL,
 * we can skip reading the old file and just write an empty file.
 *
 * An LWLock is used to serialize updates of the configuration file.
 *
 * In case of an error, we leave the original automatic
 * configuration file (PG_AUTOCONF_FILENAME) intact.
 */
export function AlterSystemSetConfigFile(altersysstmt: AlterSystemStmt): void {
  let name: Ptr = null;
  let value: Ptr = null;
  let resetall: boolean = false;
  const head = [null] as Arr<ConfigVariable>;
  const tail = [null] as Arr<ConfigVariable>;
  let Tmpfd: number = 0;
  // Extract statement arguments
  name = altersysstmt.setstmt.name;
  if (!AllowAlterSystem) {
    throw ereport(21, $c, 4525, 'AlterSystemSetConfigFile')(errcode(1088), errmsg("ALTER SYSTEM is not allowed in this environment"));
  }
  switch (altersysstmt.setstmt.kind) {
    case VAR_SET_VALUE:
      value = ExtractSetVariableArgs(altersysstmt.setstmt);
      break;
    case VAR_SET_DEFAULT:
    case VAR_RESET:
      value = null;
      break;
    case VAR_RESET_ALL:
      value = null;
      resetall = true;
      break;
    default:
      throw elog(21, $c, 4546, 'AlterSystemSetConfigFile')("unrecognized alter system stmt type: %d", altersysstmt.setstmt.kind);
      break;
  }
  // Check permission to run ALTER SYSTEM on the target variable
  if (!superuser()) {
    if (resetall) {
      throw ereport(21, $c, 4557, 'AlterSystemSetConfigFile')(errcode(16797828), errmsg("permission denied to perform ALTER SYSTEM RESET ALL"));
    } else {
      let aclresult: AclResult = 0;
      aclresult = pg_parameter_aclcheck(name, GetUserId(), 8192n);
      if (aclresult !== ACLCHECK_OK) {
        throw ereport(21, $c, 4567, 'AlterSystemSetConfigFile')(errcode(16797828), errmsg("permission denied to set parameter \"%s\"", name));
      }
    }
  }
  // Unless it's RESET_ALL, validate the target variable and value
  if (!resetall) {
    let record: config_handle = null;
    // We don't want to create a placeholder if there's not one already
    record = find_option(name, false, true, DEBUG5);
    if (record !== null) {
      // Don't allow parameters that can't be set in configuration files
      // to be set in PG_AUTOCONF_FILENAME file.
      if (record.context === PGC_INTERNAL || (record.flags & GUC_DISALLOW_IN_FILE) !== 0 || (record.flags & GUC_DISALLOW_IN_AUTO_FILE) !== 0) {
        throw ereport(21, $c, 4592, 'AlterSystemSetConfigFile')(errcode(33685829), errmsg("parameter \"%s\" cannot be changed", name));
      }
      // If a value is specified, verify that it's sane.
      if (value) {
        const newextra = [null] as Arr<any>;
        const newval = new config_var_val();
        if (!parse_and_validate_value(record, value, PGC_S_FILE, ERROR, newval, newextra)) {
          throw ereport(21, $c, 4608, 'AlterSystemSetConfigFile')(errcode(50856066), errmsg("invalid value for parameter \"%s\": \"%s\"", name, value));
        }
        if (record.vartype === PGC_STRING && newval.stringval !== null) {
          guc_free(newval.stringval);
        }
        guc_free(newextra[0]);
      }
    } else {
      // Variable not known; check we'd be allowed to create it.  (We
      // cannot validate the value, but that's fine.  A non-core GUC in
      // the config file cannot cause postmaster start to fail, so we
      // don't have to be too tense about possibly installing a bad
      // value.)
      //
      // As an exception, we skip this check if this is a RESET command
      // for an unknown custom GUC, else there'd be no way for users to
      // remove such settings with reserved prefixes.
      if (value !== null || !valid_custom_variable_name(name)) {
        assignable_custom_variable_name(name, false, ERROR);
      }
    }
    // We must also reject values containing newlines, because the grammar
    // for config files doesn't support embedded newlines in string
    // literals.
    if (value !== null && strchr(value, 10 /* \xa */) !== null) {
      throw ereport(21, $c, 4641, 'AlterSystemSetConfigFile')(errcode(50856066), errmsg("parameter value for ALTER SYSTEM must not contain a newline"));
    }
  }
  const AutoConfFileName = newBytes(1024);
  // PG_AUTOCONF_FILENAME and its corresponding temporary file are always in
  // the data directory, so we can reference them by simple relative paths.
  pg_snprintf(AutoConfFileName, 1024, "%s", "postgresql.auto.conf");
  const AutoConfTmpFileName = newBytes(1024);
  pg_snprintf(AutoConfTmpFileName, 1024, "%s.%s", AutoConfFileName, "tmp");
  // Only one backend is allowed to operate on PG_AUTOCONF_FILENAME at a
  // time.  Use AutoFileLock to ensure that.  We must hold the lock while
  // reading the old file contents.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 35).lock, LW_EXCLUSIVE);
  // If we're going to reset everything, then no need to open or parse the
  // old file.  We'll just write out an empty list.
  if (!resetall) {
    const st = new stat_();
    if (stat(AutoConfFileName, st) === 0) {
      // open old file PG_AUTOCONF_FILENAME
      let infile: FILE = null;
      infile = AllocateFile(AutoConfFileName, $("r"));
      if (infile === null) {
        throw ereport(21, $c, 4678, 'AlterSystemSetConfigFile')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", AutoConfFileName));
      }
      // parse it
      if (!ParseConfigFp(infile, AutoConfFileName, CONF_FILE_START_DEPTH, LOG, head, tail)) {
        throw ereport(21, $c, 4686, 'AlterSystemSetConfigFile')(errcode(22), errmsg("could not parse contents of file \"%s\"", AutoConfFileName));
      }
      FreeFile(infile);
    }
    // Now, replace any existing entry with the new value, or add it if
    // not present.
    replace_auto_config_value(head, tail, name, value);
  }
  // Invoke the post-alter hook for setting this GUC variable.  GUCs
  // typically do not have corresponding entries in pg_parameter_acl, so we
  // call the hook using the name rather than a potentially-non-existent
  // OID.  Nonetheless, we pass ParameterAclRelationId so that this call
  // context can be distinguished from others.  (Note that "name" will be
  // NULL in the RESET ALL case.)
  //
  // We do this here rather than at the end, because ALTER SYSTEM is not
  // transactional.  If the hook aborts our transaction, it will be cleaner
  // to do so before we touch any files.
  if (object_access_hook_str) {
    RunObjectPostAlterHookStr(6243, name, 8192, altersysstmt.setstmt.kind, false);
  }
  // To ensure crash safety, first write the new file data to a temp file,
  // then atomically rename it into place.
  //
  // If there is a temp file left over due to a previous crash, it's okay to
  // truncate and reuse it.
  Tmpfd = BasicOpenFile(AutoConfTmpFileName, O_CREAT | O_RDWR | O_TRUNC);
  if (Tmpfd < 0) {
    throw ereport(21, $c, 4728, 'AlterSystemSetConfigFile')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", AutoConfTmpFileName));
  }
  // Use a TRY block to clean up the file if we fail.  Since we need a TRY
  // block anyway, OK to use BasicOpenFile rather than OpenTransientFile.
  const $ctx1 = tryStart();
  try {
    {
      // Write and sync the new contents to the temporary file
      write_auto_conf_file(Tmpfd, AutoConfTmpFileName, head[0]);
      // Close before renaming; may be required on some platforms
      close(Tmpfd);
      Tmpfd = -1;
      // As the rename is atomic operation, if any problem occurs after this
      // at worst it can lose the parameters set by last ALTER SYSTEM
      // command.
      durable_rename(AutoConfTmpFileName, AutoConfFileName, ERROR);
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      // Close file first, else unlink might fail on some platforms
      if (Tmpfd >= 0) {
        close(Tmpfd);
      }
      // Unlink, but ignore any error
      unlink(AutoConfTmpFileName);
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  FreeConfigVariables(head[0]);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 35).lock);
}

/**
 * Common code for DefineCustomXXXVariable subroutines: allocate the
 * new variable's config struct and fill in generic fields.
 */
export function init_custom_variable(name: Ptr, short_desc: Ptr, long_desc: Ptr, context: GucContext, flags: number, type: number): config_handle {
  let gen: config_handle = null;
  // Only allow custom PGC_POSTMASTER variables to be created during shared
  // library preload; any later than that, we can't ensure that the value
  // doesn't change after startup.  This is a fatal elog if it happens; just
  // erroring out isn't safe because we don't know what the calling loadable
  // module might already have hooked into.
  if (context === PGC_POSTMASTER && !process_shared_preload_libraries_in_progress) {
    throw elog(22, $c, 4795, 'init_custom_variable')("cannot create PGC_POSTMASTER variables after startup");
  }
  // We can't support custom GUC_LIST_QUOTE variables, because the wrong
  // things would happen if such a variable were set or pg_dump'd when the
  // defining extension isn't loaded.  Again, treat this as fatal because
  // the loadable module may be partly initialized already.
  if (flags & GUC_LIST_QUOTE) {
    throw elog(22, $c, 4804, 'init_custom_variable')("extensions cannot define GUC_LIST_QUOTE variables");
  }
  // Before pljava commit 398f3b876ed402bdaec8bc804f29e2be95c75139
  // (2015-12-15), two of that module's PGC_USERSET variables facilitated
  // trivial escalation to superuser privileges.  Restrict the variables to
  // protect sites that have yet to upgrade pljava.
  if (context === PGC_USERSET && (strcmp(name, $("pljava.classpath")) === 0 || strcmp(name, $("pljava.vmoptions")) === 0)) {
    context = PGC_SUSET;
  }
  // As above, an OOM here is FATAL
  gen = new config_handle();
  gen.name = guc_strdup(FATAL, name);
  gen.context = context;
  gen.group = CUSTOM_OPTIONS;
  gen.short_desc = short_desc;
  gen.long_desc = long_desc;
  gen.flags = flags;
  gen.vartype = type;
  return gen;
}

/**
 * Common code for DefineCustomXXXVariable subroutines: insert the new
 * variable into the GUC variable hash, replacing any placeholder.
 */
export function define_custom_variable(variable: config_handle): void {
  const name = [variable.name];
  let hentry: GUCHashEntry = null;
  let pHolder: config_handle = null;
  // Check mapping between initial and default value
  // See if there's a placeholder by the same name.
  hentry = hash_search(guc_hashtab, name, HASH_FIND, null);
  if (hentry === null) {
    // No placeholder to replace, so we can just add it ... but first,
    // make sure it's initialized to its default value.
    InitializeOneGUCOption(variable);
    add_guc_variable(variable, ERROR);
    return;
  }
  // This better be a placeholder
  if ((hentry.gucvar.flags & GUC_CUSTOM_PLACEHOLDER) === 0) {
    throw ereport(21, $c, 4868, 'define_custom_variable')(errcode(2600), errmsg("attempt to redefine parameter \"%s\"", name[0]));
  }
  pHolder = hentry.gucvar;
  // First, set the variable to its default value.  We must do this even
  // though we intend to immediately apply a new value, since it's possible
  // that the new value is invalid.
  InitializeOneGUCOption(variable);
  // Replace the placeholder in the hash table.  We aren't changing the name
  // (at least up to case-folding), so the hash value is unchanged.
  hentry.gucname = name[0];
  hentry.gucvar = variable;
  // Remove the placeholder from any lists it's in, too.
  RemoveGUCFromLists(pHolder);
  // Assign the string value(s) stored in the placeholder to the real
  // variable.  Essentially, we need to duplicate all the active and stacked
  // values, but with appropriate validation and datatype adjustment.
  //
  // If an assignment fails, we report a WARNING and keep going.  We don't
  // want to throw ERROR for bad values, because it'd bollix the add-on
  // module that's presumably halfway through getting loaded.  In such cases
  // the default or previous state will become active instead.
  // First, apply the reset value if any
  if (pHolder._string.reset_val) {
    set_config_option_ext(name[0], pHolder._string.reset_val, pHolder.reset_scontext, pHolder.reset_source, pHolder.reset_srole, GUC_ACTION_SET, true, WARNING, false);
  }
  // That should not have resulted in stacking anything
  // Now, apply current and stacked values, in the order they were stacked
  reapply_stacked_values(variable, pHolder, pHolder.stack, pHolder._string.variable[0], pHolder.scontext, pHolder.source, pHolder.srole);
  // Also copy over any saved source-location information
  if (pHolder.sourcefile) {
    set_config_sourcefile(name[0], pHolder.sourcefile, pHolder.sourceline);
  }
  // Now we can free the no-longer-referenced placeholder variable
  free_placeholder(pHolder);
}

/**
 * Recursive subroutine for define_custom_variable: reapply non-reset values
 *
 * We recurse so that the values are applied in the same order as originally.
 * At each recursion level, apply the upper-level value (passed in) in the
 * fashion implied by the stack entry.
 */
export function reapply_stacked_values(variable: config_handle, pHolder: config_handle, stack: GucStack, curvalue: Ptr, curscontext: GucContext, cursource: GucSource, cursrole: Oid): void {
  const name: Ptr = variable.name;
  const oldvarstack: GucStack = variable.stack;
  if (stack !== null) {
    // First, recurse, so that stack items are processed bottom to top
    reapply_stacked_values(variable, pHolder, stack.prev, stack.prior.val.stringval, stack.scontext, stack.source, stack.srole);
    // See how to apply the passed-in value
    switch (stack.state) {
      case GUC_SAVE:
        set_config_option_ext(name, curvalue, curscontext, cursource, cursrole, GUC_ACTION_SAVE, true, WARNING, false);
        break;
      case GUC_SET:
        set_config_option_ext(name, curvalue, curscontext, cursource, cursrole, GUC_ACTION_SET, true, WARNING, false);
        break;
      case GUC_LOCAL:
        set_config_option_ext(name, curvalue, curscontext, cursource, cursrole, GUC_ACTION_LOCAL, true, WARNING, false);
        break;
      case GUC_SET_LOCAL:
        // first, apply the masked value as SET
        set_config_option_ext(name, stack.masked.val.stringval, stack.masked_scontext, PGC_S_SESSION, stack.masked_srole, GUC_ACTION_SET, true, WARNING, false);
        // then apply the current value as LOCAL
        set_config_option_ext(name, curvalue, curscontext, cursource, cursrole, GUC_ACTION_LOCAL, true, WARNING, false);
        break;
    }
    // If we successfully made a stack entry, adjust its nest level
    if (variable.stack !== oldvarstack) {
      variable.stack.nest_level = stack.nest_level;
    }
  } else {
    // We are at the end of the stack.  If the active/previous value is
    // different from the reset value, it must represent a previously
    // committed session value.  Apply it, and then drop the stack entry
    // that set_config_option will have created under the impression that
    // this is to be just a transactional assignment.  (We leak the stack
    // entry.)
    if (!samePtr(curvalue, pHolder._string.reset_val) || curscontext !== pHolder.reset_scontext || cursource !== pHolder.reset_source || cursrole !== pHolder.reset_srole) {
      set_config_option_ext(name, curvalue, curscontext, cursource, cursrole, GUC_ACTION_SET, true, WARNING, false);
      if (variable.stack !== null) {
        slist_delete(guc_stack_list, variable.stack_link);
        variable.stack = null;
      }
    }
  }
}

/**
 * Free up a no-longer-referenced placeholder GUC variable.
 *
 * This neglects any stack items, so it's possible for some memory to be
 * leaked.  Since this can only happen once per session per variable, it
 * doesn't seem worth spending much code on.
 */
export function free_placeholder(pHolder: config_handle): void {
  // Placeholders are always STRING type, so free their values
  set_string_field(pHolder, pHolder._string.variable, null);
  set_string_field(pHolder, pHolder._string.reset_val$, null);
  guc_free(pHolder.name);
  guc_free(pHolder);
}

/** Functions for extensions to call to define their custom GUC variables. */
export function DefineCustomBoolVariable(name: Ptr, short_desc: Ptr, long_desc: Ptr, valueAddr: Arr<boolean>, bootValue: boolean, context: GucContext, flags: number, check_hook: GucBoolCheckHook, assign_hook: GucBoolAssignHook, show_hook: GucShowHook): void {
  let var_: config_handle = null;
  var_ = init_custom_variable(name, short_desc, long_desc, context, flags, PGC_BOOL);
  var_._bool.variable = valueAddr;
  var_._bool.boot_val = bootValue;
  var_._bool.reset_val = bootValue;
  var_._bool.check_hook = check_hook;
  var_._bool.assign_hook = assign_hook;
  var_._bool.show_hook = show_hook;
  define_custom_variable(var_);
}

export function DefineCustomIntVariable(name: Ptr, short_desc: Ptr, long_desc: Ptr, valueAddr: Arr<number>, bootValue: number, minValue: number, maxValue: number, context: GucContext, flags: number, check_hook: GucIntCheckHook, assign_hook: GucIntAssignHook, show_hook: GucShowHook): void {
  let var_: config_handle = null;
  var_ = init_custom_variable(name, short_desc, long_desc, context, flags, PGC_INT);
  var_._int.variable = valueAddr;
  var_._int.boot_val = bootValue;
  var_._int.reset_val = bootValue;
  var_._int.min = minValue;
  var_._int.max = maxValue;
  var_._int.check_hook = check_hook;
  var_._int.assign_hook = assign_hook;
  var_._int.show_hook = show_hook;
  define_custom_variable(var_);
}

export function DefineCustomRealVariable(name: Ptr, short_desc: Ptr, long_desc: Ptr, valueAddr: Arr<number>, bootValue: number, minValue: number, maxValue: number, context: GucContext, flags: number, check_hook: GucRealCheckHook, assign_hook: GucRealAssignHook, show_hook: GucShowHook): void {
  let var_: config_handle = null;
  var_ = init_custom_variable(name, short_desc, long_desc, context, flags, PGC_REAL);
  var_._real.variable = valueAddr;
  var_._real.boot_val = bootValue;
  var_._real.reset_val = bootValue;
  var_._real.min = minValue;
  var_._real.max = maxValue;
  var_._real.check_hook = check_hook;
  var_._real.assign_hook = assign_hook;
  var_._real.show_hook = show_hook;
  define_custom_variable(var_);
}

export function DefineCustomStringVariable(name: Ptr, short_desc: Ptr, long_desc: Ptr, valueAddr: Arr<Ptr>, bootValue: Ptr, context: GucContext, flags: number, check_hook: GucStringCheckHook, assign_hook: GucStringAssignHook, show_hook: GucShowHook): void {
  let var_: config_handle = null;
  var_ = init_custom_variable(name, short_desc, long_desc, context, flags, PGC_STRING);
  var_._string.variable = valueAddr;
  var_._string.boot_val = bootValue;
  var_._string.check_hook = check_hook;
  var_._string.assign_hook = assign_hook;
  var_._string.show_hook = show_hook;
  define_custom_variable(var_);
}

export function DefineCustomEnumVariable(name: Ptr, short_desc: Ptr, long_desc: Ptr, valueAddr: Arr<number>, bootValue: number, options: config_enum_entry, context: GucContext, flags: number, check_hook: GucEnumCheckHook, assign_hook: GucEnumAssignHook, show_hook: GucShowHook): void {
  let var_: config_handle = null;
  var_ = init_custom_variable(name, short_desc, long_desc, context, flags, PGC_ENUM);
  var_._enum.variable = valueAddr;
  var_._enum.boot_val = bootValue;
  var_._enum.reset_val = bootValue;
  var_._enum.options = options;
  var_._enum.check_hook = check_hook;
  var_._enum.assign_hook = assign_hook;
  var_._enum.show_hook = show_hook;
  define_custom_variable(var_);
}

/**
 * Mark the given GUC prefix as "reserved".
 *
 * This deletes any existing placeholders matching the prefix,
 * and then prevents new ones from being created.
 * Extensions should call this after they've defined all of their custom
 * GUCs, to help catch misspelled config-file entries.
 */
export function MarkGUCPrefixReserved(className: Ptr): void {
  const classLen: number = strlen(className) | 0;
  let hentry: GUCHashEntry = null;
  let oldcontext: MemoryContextData = null;
  const status = new HASH_SEQ_STATUS();
  // Check for existing placeholders.  We must actually remove invalid
  // placeholders, else future parallel worker startups will fail.
  hash_seq_init(status, guc_hashtab);
  while ((hentry = hash_seq_search(status)) !== null) {
    const var_: config_handle = hentry.gucvar;
    if ((var_.flags & GUC_CUSTOM_PLACEHOLDER) !== 0 && strncmp(className, var_.name, classLen) === 0 && var_.name.$i8(classLen) === GUC_QUALIFIER_SEPARATOR) {
      ereport(19, $c, 5206, 'MarkGUCPrefixReserved')?.(errcode(33579140), errmsg("invalid configuration parameter name \"%s\", removing it", var_.name), errdetail("\"%s\" is now a reserved prefix.", className));
      // Remove it from the hash table
      hash_search(guc_hashtab, var_.name$, HASH_REMOVE, null);
      // Remove it from any lists it's in, too
      RemoveGUCFromLists(var_);
      // And free it
      free_placeholder(var_);
    }
  }
  // And remember the name so we can prevent future mistakes.
  oldcontext = MemoryContextSwitchTo(GUCMemoryContext);
  reserved_class_prefix = lappend(reserved_class_prefix, pstrdup(className));
  MemoryContextSwitchTo(oldcontext);
}

/**
 * Return an array of modified GUC options to show in EXPLAIN.
 *
 * We only report options related to query planning (marked with GUC_EXPLAIN),
 * with values different from their built-in defaults.
 */
export function get_explain_guc_options(num: Arr<number>): Arr<config_handle> {
  let result: Arr<config_handle> = null;
  num[0] = 0;
  // While only a fraction of all the GUC variables are marked GUC_EXPLAIN,
  // it doesn't seem worth dynamically resizing this array.
  result = newArray(Number(hash_get_num_entries(guc_hashtab)), null);
  const iter = new dlist_iter();
  // We need only consider GUCs with source not PGC_S_DEFAULT
  for (iter.end = guc_nondef_list, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const conf: config_handle = containerOf(iter.cur, config_handle, 96);
    let modified: boolean = false;
    // return only parameters marked for inclusion in explain
    if ((conf.flags & GUC_EXPLAIN) === 0) {
      continue;
    }
    // return only options visible to the current user
    if (!ConfigOptionIsVisible(conf)) {
      continue;
    }
    // return only options that are different from their boot values
    modified = false;
    switch (conf.vartype) {
      case PGC_BOOL:
        {
          const lconf: config_bool = conf._bool;
          modified = lconf.boot_val !== lconf.variable[0];
        }
        break;
      case PGC_INT:
        {
          const lconf: config_int = conf._int;
          modified = lconf.boot_val !== lconf.variable[0];
        }
        break;
      case PGC_REAL:
        {
          const lconf: config_real = conf._real;
          modified = lconf.boot_val !== lconf.variable[0];
        }
        break;
      case PGC_STRING:
        {
          const lconf: config_string = conf._string;
          if (lconf.boot_val === null && lconf.variable[0] === null) {
            modified = false;
          } else if (lconf.boot_val === null || lconf.variable[0] === null) {
            modified = true;
          } else {
            modified = strcmp(lconf.boot_val, lconf.variable[0]) !== 0;
          }
        }
        break;
      case PGC_ENUM:
        {
          const lconf: config_enum = conf._enum;
          modified = lconf.boot_val !== lconf.variable[0];
        }
        break;
      default:
        throw elog(21, $c, 5319, 'get_explain_guc_options')("unexpected GUC type: %d", conf.vartype);
    }
    if (!modified) {
      continue;
    }
    // OK, report it
    result[num[0]] = conf;
    num[0] = num[0] + 1;
  }
  return result;
}

/**
 * Return GUC variable value by name; optionally return canonical form of
 * name.  If the GUC is unset, then throw an error unless missing_ok is true,
 * in which case return NULL.  Return value is palloc'd (but *varname isn't).
 */
export function GetConfigOptionByName(name: Ptr, varname: Arr<Ptr>, missing_ok: boolean): Ptr {
  let record: config_handle = null;
  record = find_option(name, false, missing_ok, ERROR);
  if (record === null) {
    if (varname) {
      varname[0] = null;
    }
    return null;
  }
  if (!ConfigOptionIsVisible(record)) {
    throw ereport(21, $c, 5352, 'GetConfigOptionByName')(errcode(16797828), errmsg("permission denied to examine \"%s\"", name), errdetail("Only roles with privileges of the \"%s\" role may examine this parameter.", "pg_read_all_settings"));
  }
  if (varname) {
    varname[0] = record.name;
  }
  return ShowGUCOption(record, true);
}

/**
 * ShowGUCOption: get string value of variable
 *
 * We express a numeric value in appropriate units if it has units and
 * use_units is true; else you just get the raw number.
 * The result string is palloc'd.
 */
export function ShowGUCOption(record: config_handle, use_units: boolean): Ptr {
  let val: Ptr = null;
  const buffer = newBytes(256);
  switch (record.vartype) {
    case PGC_BOOL:
      {
        const conf: config_bool = record._bool;
        if (conf.show_hook) {
          val = conf.show_hook();
        } else {
          val = conf.variable[0] ? $("on") : $("off");
        }
      }
      break;
    case PGC_INT:
      {
        const conf: config_int = record._int;
        if (conf.show_hook) {
          val = conf.show_hook();
        } else {
          // Use int64 arithmetic to avoid overflows in units
          // conversion.
          const result = [BigInt(conf.variable[0])];
          const unit = [null] as Arr<Ptr>;
          if (use_units && result[0] > 0n && (record.flags & GUC_UNIT) !== 0) {
            convert_int_from_base_unit(result[0], record.flags & GUC_UNIT, result, unit);
          } else {
            unit[0] = $("");
          }
          pg_snprintf(buffer, 256, "%ld%s", result[0], unit[0]);
          val = buffer;
        }
      }
      break;
    case PGC_REAL:
      {
        const conf: config_real = record._real;
        if (conf.show_hook) {
          val = conf.show_hook();
        } else {
          const result = [conf.variable[0]];
          const unit = [null] as Arr<Ptr>;
          if (use_units && result[0] > 0 && (record.flags & GUC_UNIT) !== 0) {
            convert_real_from_base_unit(result[0], record.flags & GUC_UNIT, result, unit);
          } else {
            unit[0] = $("");
          }
          pg_snprintf(buffer, 256, "%g%s", result[0], unit[0]);
          val = buffer;
        }
      }
      break;
    case PGC_STRING:
      {
        const conf: config_string = record._string;
        if (conf.show_hook) {
          val = conf.show_hook();
        } else if (conf.variable[0] !== null && conf.variable[0].$i8(0) !== 0) {
          val = conf.variable[0];
        } else {
          val = $("");
        }
      }
      break;
    case PGC_ENUM:
      {
        const conf: config_enum = record._enum;
        if (conf.show_hook) {
          val = conf.show_hook();
        } else {
          val = config_enum_lookup_by_value(record, conf.variable[0]);
        }
      }
      break;
    default:
      // just to keep compiler quiet
      val = $("???");
      break;
  }
  return pstrdup(val);
}

/**
 * These routines dump out all non-default GUC options into a binary
 * file that is read by all exec'ed backends.  The format is:
 *
 *   variable name, string, null terminated
 *   variable value, string, null terminated
 *   variable sourcefile, string, null terminated (empty if none)
 *   variable sourceline, integer
 *   variable source, integer
 *   variable scontext, integer
 *   variable srole, OID
 */
export function write_one_nondefault_variable(fp: FILE, gconf: config_handle): void {
  pg_fprintf(fp, "%s", gconf.name);
  fputc(0, fp);
  switch (gconf.vartype) {
    case PGC_BOOL:
      {
        const conf: config_bool = gconf._bool;
        if (conf.variable[0]) {
          pg_fprintf(fp, "true");
        } else {
          pg_fprintf(fp, "false");
        }
      }
      break;
    case PGC_INT:
      {
        const conf: config_int = gconf._int;
        pg_fprintf(fp, "%d", conf.variable[0]);
      }
      break;
    case PGC_REAL:
      {
        const conf: config_real = gconf._real;
        pg_fprintf(fp, "%.17g", conf.variable[0]);
      }
      break;
    case PGC_STRING:
      {
        const conf: config_string = gconf._string;
        if (conf.variable[0]) {
          pg_fprintf(fp, "%s", conf.variable[0]);
        }
      }
      break;
    case PGC_ENUM:
      {
        const conf: config_enum = gconf._enum;
        pg_fprintf(fp, "%s", config_enum_lookup_by_value(gconf, conf.variable[0]));
      }
      break;
  }
  fputc(0, fp);
  if (gconf.sourcefile) {
    pg_fprintf(fp, "%s", gconf.sourcefile);
  }
  fputc(0, fp);
  fwrite(typed(gconf.sourceline$, "i32"), 1, 4, fp);
  fwrite(typed(gconf.source$, "e32"), 1, 4, fp);
  fwrite(typed(gconf.scontext$, "e32"), 1, 4, fp);
  fwrite(typed(gconf.srole$, "u32"), 1, 4, fp);
}

export function write_nondefault_variables(context: GucContext): void {
  let elevel: number = 0;
  let fp: FILE = null;
  elevel = context === PGC_SIGHUP ? LOG : ERROR;
  // Open file
  fp = AllocateFile($("pg_stat_tmp/config_exec_params.new"), $("w"));
  if (fp === null) {
    ereport(elevel, $c, 5577, 'write_nondefault_variables')?.(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", "pg_stat_tmp/config_exec_params.new"));
    return;
  }
  const iter = new dlist_iter();
  // We need only consider GUCs with source not PGC_S_DEFAULT
  for (iter.end = guc_nondef_list, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const gconf: config_handle = containerOf(iter.cur, config_handle, 96);
    write_one_nondefault_variable(fp, gconf);
  }
  if (FreeFile(fp)) {
    ereport(elevel, $c, 5595, 'write_nondefault_variables')?.(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", "pg_stat_tmp/config_exec_params.new"));
    return;
  }
  // Put new file in place.  This could delay on Win32, but we don't hold
  // any exclusive locks.
  rename($("pg_stat_tmp/config_exec_params.new"), $("pg_stat_tmp/config_exec_params"));
}

/**
 * Read string, including null byte from file
 *
 * Return NULL on EOF and nothing read
 */
export function read_string_with_null(fp: FILE): Ptr {
  let i: number = 0;
  let ch: number = 0;
  let maxlen: number = 256;
  let str: Ptr = null;
  do {
    if ((ch = fgetc(fp)) === -1) {
      if (i === 0) {
        return null;
      } else {
        throw elog(22, $c, 5630, 'read_string_with_null')("invalid format of exec config params file");
      }
    }
    if (i === 0) {
      str = guc_malloc(FATAL, maxlen);
    } else if (i === maxlen) {
      str = guc_realloc(FATAL, str, maxlen = maxlen * 2);
    }
    str.$m.i8[str.$o + i++] = toInt8(ch);
  } while (ch !== 0);
  return str;
}

/**
 * This routine loads a previous postmaster dump of its non-default
 * settings.
 */
export function read_nondefault_variables(): void {
  let fp: FILE = null;
  let varname: Ptr = null;
  let varvalue: Ptr = null;
  let varsourcefile: Ptr = null;
  const varsourceline = scalarBox("i32", 0);
  const varsource = scalarBox("e32", 0);
  const varscontext = scalarBox("e32", 0);
  const varsrole = scalarBox("u32", 0);
  // Open file
  fp = AllocateFile($("pg_stat_tmp/config_exec_params"), $("r"));
  if (fp === null) {
    // File not found is fine
    if (errno !== ENOENT) {
      throw ereport(22, $c, 5667, 'read_nondefault_variables')(errcode_for_file_access(), errmsg("could not read from file \"%s\": %m", "pg_stat_tmp/config_exec_params"));
    }
    return;
  }
  for (;;) {
    if ((varname = read_string_with_null(fp)) === null) {
      break;
    }
    if (find_option(varname, true, false, FATAL) === null) {
      throw elog(22, $c, 5680, 'read_nondefault_variables')("failed to locate variable \"%s\" in exec config params file", varname);
    }
    if ((varvalue = read_string_with_null(fp)) === null) {
      throw elog(22, $c, 5683, 'read_nondefault_variables')("invalid format of exec config params file");
    }
    if ((varsourcefile = read_string_with_null(fp)) === null) {
      throw elog(22, $c, 5685, 'read_nondefault_variables')("invalid format of exec config params file");
    }
    if (fread(typed(varsourceline, "i32"), 1, 4, fp) !== 4) {
      throw elog(22, $c, 5687, 'read_nondefault_variables')("invalid format of exec config params file");
    }
    if (fread(typed(varsource, "e32"), 1, 4, fp) !== 4) {
      throw elog(22, $c, 5689, 'read_nondefault_variables')("invalid format of exec config params file");
    }
    if (fread(typed(varscontext, "e32"), 1, 4, fp) !== 4) {
      throw elog(22, $c, 5691, 'read_nondefault_variables')("invalid format of exec config params file");
    }
    if (fread(typed(varsrole, "u32"), 1, 4, fp) !== 4) {
      throw elog(22, $c, 5693, 'read_nondefault_variables')("invalid format of exec config params file");
    }
    set_config_option_ext(varname, varvalue, varscontext[0], varsource[0], varsrole[0], GUC_ACTION_SET, true, 0, true);
    if (varsourcefile.$m.i8[varsourcefile.$o]) {
      set_config_sourcefile(varname, varsourcefile, varsourceline[0]);
    }
    guc_free(varname);
    guc_free(varvalue);
    guc_free(varsourcefile);
  }
  FreeFile(fp);
}

// EXEC_BACKEND

/**
 * can_skip_gucvar:
 * Decide whether SerializeGUCState can skip sending this GUC variable,
 * or whether RestoreGUCState can skip resetting this GUC to default.
 *
 * It is somewhat magical and fragile that the same test works for both cases.
 * Realize in particular that we are very likely selecting different sets of
 * GUCs on the leader and worker sides!  Be sure you've understood the
 * comments here and in RestoreGUCState thoroughly before changing this.
 */
export function can_skip_gucvar(gconf: config_handle): boolean {
  // We can skip GUCs that are guaranteed to have the same values in leaders
  // and workers.  (Note it is critical that the leader and worker have the
  // same idea of which GUCs fall into this category.  It's okay to consider
  // context and name for this purpose, since those are unchanging
  // properties of a GUC.)
  //
  // PGC_POSTMASTER variables always have the same value in every child of a
  // particular postmaster, so the worker will certainly have the right
  // value already.  Likewise, PGC_INTERNAL variables are set by special
  // mechanisms (if indeed they aren't compile-time constants).  So we may
  // always skip these.
  //
  // For all other GUCs, we skip if the GUC has its compiled-in default
  // value (i.e., source == PGC_S_DEFAULT).  On the leader side, this means
  // we don't send GUCs that have their default values, which typically
  // saves lots of work.  On the worker side, this means we don't need to
  // reset the GUC to default because it already has that value.  See
  // comments in RestoreGUCState for more info.
  return gconf.context === PGC_POSTMASTER || gconf.context === PGC_INTERNAL || gconf.source === PGC_S_DEFAULT;
}

/**
 * estimate_variable_size:
 *   Compute space needed for dumping the given GUC variable.
 *
 * It's OK to overestimate, but not to underestimate.
 */
export function estimate_variable_size(gconf: config_handle): number {
  let size: number = 0;
  let valsize: number = 0;
  // Skippable GUCs consume zero space.
  if (can_skip_gucvar(gconf)) {
    return 0;
  }
  // Name, plus trailing zero byte.
  size = strlen(gconf.name) + 1;
  // Get the maximum display length of the GUC value.
  switch (gconf.vartype) {
    case PGC_BOOL:
      {
        valsize = 5; // max(strlen('true'), strlen('false'))
      }
      break;
    case PGC_INT:
      {
        const conf: config_int = gconf._int;
        // Instead of getting the exact display length, use max
        // length.  Also reduce the max length for typical ranges of
        // small values.  Maximum value is 2147483647, i.e. 10 chars.
        // Include one byte for sign.
        if (abs(conf.variable[0]) < 1000) {
          valsize = 4;
        } else {
          valsize = 11;
        }
      }
      break;
    case PGC_REAL:
      {
        // We are going to print it with %e with REALTYPE_PRECISION
        // fractional digits.  Account for sign, leading digit,
        // decimal point, and exponent with up to 3 digits.  E.g.
        // -3.99329042340000021e+110
        valsize = 25;
      }
      break;
    case PGC_STRING:
      {
        const conf: config_string = gconf._string;
        // If the value is NULL, we transmit it as an empty string.
        // Although this is not physically the same value, GUC
        // generally treats a NULL the same as empty string.
        if (conf.variable[0]) {
          valsize = strlen(conf.variable[0]);
        } else {
          valsize = 0;
        }
      }
      break;
    case PGC_ENUM:
      {
        const conf: config_enum = gconf._enum;
        valsize = strlen(config_enum_lookup_by_value(gconf, conf.variable[0]));
      }
      break;
  }
  // Allow space for terminating zero-byte for value
  size = add_size(size, valsize + 1);
  if (gconf.sourcefile) {
    size = add_size(size, strlen(gconf.sourcefile));
  }
  // Allow space for terminating zero-byte for sourcefile
  size = add_size(size, 1);
  // Include line whenever file is nonempty.
  if (gconf.sourcefile !== null && gconf.sourcefile.$i8(0) !== 0) {
    size = add_size(size, 4);
  }
  size = add_size(size, 4);
  size = add_size(size, 4);
  size = add_size(size, 4);
  return size;
}

/**
 * EstimateGUCStateSpace:
 * Returns the size needed to store the GUC state for the current process
 */
export function EstimateGUCStateSpace(): number {
  let size: number = 0;
  // Add space reqd for saving the data size of the guc state
  size = 8;
  const iter = new dlist_iter();
  // Add up the space needed for each GUC variable.
  //
  // We need only process non-default GUCs.
  for (iter.end = guc_nondef_list, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const gconf: config_handle = containerOf(iter.cur, config_handle, 96);
    size = add_size(size, estimate_variable_size(gconf));
  }
  return size;
}

/**
 * do_serialize:
 * Copies the formatted string into the destination.  Moves ahead the
 * destination pointer, and decrements the maxbytes by that many bytes. If
 * maxbytes is not sufficient to copy the string, error out.
 */
export function do_serialize(destptr: Arr<Ptr>, maxbytes: Arr<number>, fmt: Ptr | string, ...$args: any[]): void {
  let vargs: VaList = null;
  let n: number = 0;
  if (maxbytes[0] <= 0) {
    throw elog(21, $c, 5892, 'do_serialize')("not enough space to serialize GUC state");
  }
  vargs = new VaList($args);
  n = pg_vsnprintf(destptr[0], maxbytes[0], fmt, vargs);
  void 0;
  if (n < 0) {
    // Shouldn't happen. Better show errno description.
    throw elog(21, $c, 5901, 'do_serialize')("vsnprintf failed: %m with format string \"%s\"", fmt);
  }
  if (n >= maxbytes[0]) {
    // This shouldn't happen either, really.
    throw elog(21, $c, 5906, 'do_serialize')("not enough space to serialize GUC state");
  }
  // Shift the destptr ahead of the null terminator
  destptr[0] = destptr[0].$add(n + 1);
  maxbytes[0] -= n + 1;
}

/** Binary copy version of do_serialize() */
export function do_serialize_binary(destptr: Arr<Ptr>, maxbytes: Arr<number>, val: any, valsize: number): void {
  if (valsize > maxbytes[0]) {
    throw elog(21, $c, 5919, 'do_serialize_binary')("not enough space to serialize GUC state");
  }
  copyAs(destptr[0], "mem", val, "any", valsize);
  destptr[0] = destptr[0].$add(valsize);
  maxbytes[0] -= valsize;
}

/**
 * serialize_variable:
 * Dumps name, value and other information of a GUC variable into destptr.
 */
export function serialize_variable(destptr: Arr<Ptr>, maxbytes: Arr<number>, gconf: config_handle): void {
  // Ignore skippable GUCs.
  if (can_skip_gucvar(gconf)) {
    return;
  }
  do_serialize(destptr, maxbytes, "%s", gconf.name);
  switch (gconf.vartype) {
    case PGC_BOOL:
      {
        const conf: config_bool = gconf._bool;
        do_serialize(destptr, maxbytes, conf.variable[0] ? "true" : "false");
      }
      break;
    case PGC_INT:
      {
        const conf: config_int = gconf._int;
        do_serialize(destptr, maxbytes, "%d", conf.variable[0]);
      }
      break;
    case PGC_REAL:
      {
        const conf: config_real = gconf._real;
        do_serialize(destptr, maxbytes, "%.*e", REALTYPE_PRECISION, conf.variable[0]);
      }
      break;
    case PGC_STRING:
      {
        const conf: config_string = gconf._string;
        // NULL becomes empty string, see estimate_variable_size()
        do_serialize(destptr, maxbytes, "%s", conf.variable[0] ? conf.variable[0] : $(""));
      }
      break;
    case PGC_ENUM:
      {
        const conf: config_enum = gconf._enum;
        do_serialize(destptr, maxbytes, "%s", config_enum_lookup_by_value(gconf, conf.variable[0]));
      }
      break;
  }
  do_serialize(destptr, maxbytes, "%s", gconf.sourcefile ? gconf.sourcefile : $(""));
  if (gconf.sourcefile !== null && gconf.sourcefile.$i8(0) !== 0) {
    do_serialize_binary(destptr, maxbytes, typed(gconf.sourceline$, "i32"), 4);
  }
  do_serialize_binary(destptr, maxbytes, typed(gconf.source$, "e32"), 4);
  do_serialize_binary(destptr, maxbytes, typed(gconf.scontext$, "e32"), 4);
  do_serialize_binary(destptr, maxbytes, typed(gconf.srole$, "u32"), 4);
}

/**
 * SerializeGUCState:
 * Dumps the complete GUC state onto the memory location at start_address.
 */
export function SerializeGUCState(maxsize: number, start_address: Ptr): void {
  const curptr = [null] as Arr<Ptr>;
  const actual_size = [0];
  const bytes_left = [0];
  // Reserve space for saving the actual size of the guc state
  curptr[0] = start_address.$add(8);
  bytes_left[0] = maxsize - 8;
  const iter = new dlist_iter();
  // We need only consider GUCs with source not PGC_S_DEFAULT
  for (iter.end = guc_nondef_list, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const gconf: config_handle = containerOf(iter.cur, config_handle, 96);
    serialize_variable(curptr, bytes_left, gconf);
  }
  // Store actual size without assuming alignment of start_address.
  actual_size[0] = maxsize - bytes_left[0] - 8;
  poke(start_address, "un64", actual_size[0]);
}

/**
 * read_gucstate:
 * Actually it does not read anything, just returns the srcptr. But it does
 * move the srcptr past the terminating zero byte, so that the caller is ready
 * to read the next string.
 */
export function read_gucstate(srcptr: Arr<Ptr>, srcend: Ptr): Ptr {
  let $tmp: Ptr;
  const retptr: Ptr = srcptr[0];
  let ptr$: Mem = null, ptr = 0;
  if (srcptr[0].$o >= srcend.$o) {
    throw elog(21, $c, 6047, 'read_gucstate')("incomplete GUC state");
  }
  // The string variables are all null terminated
  for (ptr$ = memOf($tmp = srcptr[0]), ptr = offOf($tmp); ptr < srcend.$o && ptr$.i8[ptr] !== 0 /* \x0 */; ptrTo(ptr$, ptr++)) {
  }
  if (ptr >= srcend.$o) {
    throw elog(21, $c, 6054, 'read_gucstate')("could not find null terminator in GUC state");
  }
  // Set the new position to the byte following the terminating NUL
  srcptr[0] = ptrTo(ptr$, ptr + 1);
  return retptr;
}

/** Binary read version of read_gucstate(). Copies into dest */
export function read_gucstate_binary(srcptr: Arr<Ptr>, srcend: Ptr, dest: any, size: number): void {
  if (srcptr[0].$add(size).$o > srcend.$o) {
    throw elog(21, $c, 6067, 'read_gucstate_binary')("incomplete GUC state");
  }
  copyAs(dest, "any", srcptr[0], "mem", size);
  srcptr[0] = srcptr[0].$add(size);
}

/**
 * Callback used to add a context message when reporting errors that occur
 * while trying to restore GUCs in parallel workers.
 */
export function guc_restore_error_context_callback(arg: any): void {
  const error_context_name_and_value: Arr<Ptr> = arg;
  if (error_context_name_and_value) {
    errcontext_msg("while setting parameter \"%s\" to \"%s\"", error_context_name_and_value[0], error_context_name_and_value[1]);
  }
}

/**
 * RestoreGUCState:
 * Reads the GUC state at the specified address and sets this process's
 * GUCs to match.
 *
 * Note that this provides the worker with only a very shallow view of the
 * leader's GUC state: we'll know about the currently active values, but not
 * about stacked or reset values.  That's fine since the worker is just
 * executing one part of a query, within which the active values won't change
 * and the stacked values are invisible.
 */
export function RestoreGUCState(gucstate: any): void {
  let varname: Ptr = null;
  let varvalue: Ptr = null;
  let varsourcefile: Ptr = null;
  const varsourceline = scalarBox("i32", 0);
  const varsource = scalarBox("e32", 0);
  const varscontext = scalarBox("e32", 0);
  const varsrole = scalarBox("u32", 0);
  const srcptr = [toBytes(gucstate)];
  let srcend: Ptr = null;
  const len = [0];
  const iter = new dlist_mutable_iter();
  // First, ensure that all potentially-shippable GUCs are reset to their
  // default values.  We must not touch those GUCs that the leader will
  // never ship, while there is no need to touch those that are shippable
  // but already have their default values.  Thus, this ends up being the
  // same test that SerializeGUCState uses, even though the sets of
  // variables involved may well be different since the leader's set of
  // variables-not-at-default-values can differ from the set that are
  // not-default in this freshly started worker.
  //
  // Once we have set all the potentially-shippable GUCs to default values,
  // restoring the GUCs that the leader sent (because they had non-default
  // values over there) leads us to exactly the set of GUC values that the
  // leader has.  This is true even though the worker may have initially
  // absorbed postgresql.conf settings that the leader hasn't yet seen, or
  // ALTER USER/DATABASE SET settings that were established after the leader
  // started.
  //
  // Note that ensuring all the potential target GUCs are at PGC_S_DEFAULT
  // also ensures that set_config_option won't refuse to set them because of
  // source-priority comparisons.
  for (iter.end = guc_nondef_list, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    const gconf: config_handle = containerOf(iter.cur, config_handle, 96);
    // Do nothing if non-shippable or if already at PGC_S_DEFAULT.
    if (can_skip_gucvar(gconf)) {
      continue;
    }
    // We can use InitializeOneGUCOption to reset the GUC to default, but
    // first we must free any existing subsidiary data to avoid leaking
    // memory.  The stack must be empty, but we have to clean up all other
    // fields.  Beware that there might be duplicate value or "extra"
    // pointers.  We also have to be sure to take it out of any lists it's
    // in.
    guc_free(gconf.extra);
    guc_free(gconf.last_reported);
    guc_free(gconf.sourcefile);
    switch (gconf.vartype) {
      case PGC_BOOL:
      case PGC_INT:
      case PGC_REAL:
      case PGC_ENUM:
        // no need to do anything
        break;
      case PGC_STRING:
        {
          const conf: config_string = gconf._string;
          guc_free(conf.variable[0]);
          if (conf.reset_val !== null && !samePtr(conf.reset_val, conf.variable[0])) {
            guc_free(conf.reset_val);
          }
          break;
        }
    }
    if (gconf.reset_extra !== null && !samePtr(gconf.reset_extra, gconf.extra)) {
      guc_free(gconf.reset_extra);
    }
    // Remove it from any lists it's in.
    RemoveGUCFromLists(gconf);
    // Now we can reset the struct to PGS_S_DEFAULT state.
    InitializeOneGUCOption(gconf);
  }
  // First item is the length of the subsequent data
  copyAs(len, "un64", gucstate, "any", 8);
  srcptr[0] = srcptr[0].$add(8);
  srcend = srcptr[0].$add(len[0]);
  const error_context_callback = new ErrorContextCallback();
  // If the GUC value check fails, we want errors to show useful context.
  error_context_callback.callback = guc_restore_error_context_callback;
  error_context_callback.previous = error_context_stack;
  error_context_callback.arg = null;
  set_error_context_stack(error_context_callback);
  // Restore all the listed GUCs.
  while (srcptr[0].$o < srcend.$o) {
    let result: number = 0;
    varname = read_gucstate(srcptr, srcend);
    varvalue = read_gucstate(srcptr, srcend);
    varsourcefile = read_gucstate(srcptr, srcend);
    if (varsourcefile.$m.i8[varsourcefile.$o]) {
      read_gucstate_binary(srcptr, srcend, typed(varsourceline, "i32"), 4);
    } else {
      varsourceline[0] = 0;
    }
    read_gucstate_binary(srcptr, srcend, typed(varsource, "e32"), 4);
    read_gucstate_binary(srcptr, srcend, typed(varscontext, "e32"), 4);
    read_gucstate_binary(srcptr, srcend, typed(varsrole, "u32"), 4);
    const error_context_name_and_value: Arr<Ptr> = newArray(2, null);
    error_context_name_and_value[0] = varname;
    error_context_name_and_value[1] = varvalue;
    error_context_callback.arg = error_context_name_and_value;
    result = set_config_option_ext(varname, varvalue, varscontext[0], varsource[0], varsrole[0], GUC_ACTION_SET, true, ERROR, true);
    if (result <= 0) {
      throw ereport(21, $c, 6224, 'RestoreGUCState')(errcode(2600), errmsg("parameter \"%s\" could not be set", varname));
    }
    if (varsourcefile.$m.i8[varsourcefile.$o]) {
      set_config_sourcefile(varname, varsourcefile, varsourceline[0]);
    }
    error_context_callback.arg = null;
  }
  set_error_context_stack(error_context_callback.previous);
}

/**
 * A little "long argument" simulation, although not quite GNU
 * compliant. Takes a string of the form "some-option=some value" and
 * returns name = "some_option" and value = "some value" in palloc'ed
 * storage. Note that '-' is converted to '_' in the option name. If
 * there is no '=' in the input string then value will be NULL.
 */
export function ParseLongOption(string: Ptr, name: Arr<Ptr>, value: Arr<Ptr>): void {
  let $tmp: Ptr;
  let equal_pos: number = 0;
  equal_pos = strcspn(string, $("="));
  if (string.$m.i8[string.$o + equal_pos] === 61 /* '=' */) {
    name[0] = palloc(equal_pos + 1);
    strlcpy(name[0], string, equal_pos + 1);
    value[0] = pstrdup(string.$add(equal_pos + 1));
  } else {
    // no equal sign in string
    name[0] = pstrdup(string);
    value[0] = null;
  }
  for (let cp$: Mem = memOf($tmp = name[0]), cp = offOf($tmp); cp$.i8[cp]; ptrTo(cp$, cp++)) {
    if (cp$.i8[cp] === 45 /* '-' */) {
      cp$.i8[cp] = 95 /* '_' */;
    }
  }
}

/**
 * Transform array of GUC settings into lists of names and values. The lists
 * are faster to process in cases where the settings must be applied
 * repeatedly (e.g. for each function invocation).
 */
export function TransformGUCArray(array: ArrayType, names: Arr<List>, values: Arr<List>): void {
  names[0] = null;
  values[0] = null;
  for (let i = [1]; i[0] <= readI32(array.$add(ArrayType.$size)); i[0]++) {
    let d: Datum = 0;
    const isnull = [false];
    let s: Ptr = null;
    const name = [null] as Arr<Ptr>;
    const value = [null] as Arr<Ptr>;
    d = array_ref(array, 1, i, -1, -1, false, TYPALIGN_INT, isnull);
    // varlenarray
    // TEXT's typlen
    // TEXT's typbyval
    // TEXT's typalign
    if (isnull[0]) {
      continue;
    }
    s = text_to_cstring(DatumGetPointer(d));
    ParseLongOption(s, name, value);
    if (value[0] === null) {
      ereport(19, $c, 6311, 'TransformGUCArray')?.(errcode(16801924), errmsg("could not parse setting for parameter \"%s\"", name[0]));
      pfree(name[0]);
      continue;
    }
    names[0] = lappend(names[0], name[0]);
    values[0] = lappend(values[0], value[0]);
    pfree(s);
  }
}

/**
 * Handle options fetched from pg_db_role_setting.setconfig,
 * pg_proc.proconfig, etc.  Caller must specify proper context/source/action.
 *
 * The array parameter must be an array of TEXT (it must not be NULL).
 */
export function ProcessGUCArray(array: ArrayType, context: GucContext, source: GucSource, action: GucAction): void {
  const gucNames = [null] as Arr<List>;
  const gucValues = [null] as Arr<List>;
  let lc1: ListCell = null;
  let lc2: ListCell = null;
  TransformGUCArray(array, gucNames, gucValues);
  for (let lc1__state = { l1: gucNames[0], l2: gucValues[0], i: 0 } as ForBothState; (lc1 = lc1__state.l1 !== null && lc1__state.i < lc1__state.l1.length ? ListCell.at(lc1__state.l1.elements, lc1__state.i) : null, lc2 = lc1__state.l2 !== null && lc1__state.i < lc1__state.l2.length ? ListCell.at(lc1__state.l2.elements, lc1__state.i) : null, lc1 !== null && lc2 !== null); lc1__state.i++) {
    const name: Ptr = lc1.ptr_value;
    const value: Ptr = lc2.ptr_value;
    set_config_option(name, value, context, source, action, true, 0, false);
    pfree(name);
    pfree(value);
  }
  list_free(gucNames[0]);
  list_free(gucValues[0]);
}

/**
 * Add an entry to an option array.  The array parameter may be NULL
 * to indicate the current table entry is NULL.
 */
export function GUCArrayAdd(array: ArrayType, name: Ptr, value: Ptr): ArrayType {
  let record: config_handle = null;
  const datum: Datum[] = [0];
  let newval: Ptr = null;
  let a: ArrayType = null;
  // test if the option is valid and we're allowed to set it
  validate_option_array_item(name, value, false);
  // normalize name (converts obsolete GUC names to modern spellings)
  record = find_option(name, false, true, WARNING);
  if (record) {
    name = record.name;
  }
  // build new item for array
  newval = psprintf("%s=%s", name, value);
  datum[0] = cstring_to_text(newval) ?? 0;
  if (array) {
    const index = [0];
    const isnull = [false];
    index[0] = readI32(array.$add(ArrayType.$size)) + 1; // add after end
    for (let i = [1]; i[0] <= readI32(array.$add(ArrayType.$size)); i[0]++) {
      let d: Datum = 0;
      let current: Ptr = null;
      d = array_ref(array, 1, i, -1, -1, false, TYPALIGN_INT, isnull);
      // varlenarray
      // TEXT's typlen
      // TEXT's typbyval
      // TEXT's typalign
      if (isnull[0]) {
        continue;
      }
      current = text_to_cstring(DatumGetPointer(d));
      // check for match up through and including '='
      if (strncmp(current, newval, strlen(name) + 1) === 0) {
        index[0] = i[0];
        break;
      }
    }
    a = array_set(array, 1, index, datum[0], false, -1, -1, false, TYPALIGN_INT);
    // varlena array
    // TEXT's typlen
    // TEXT's typbyval
    // TEXT's typalign
  } else {
    a = construct_array_builtin(datum, 1, TEXTOID);
  }
  return a;
}

/**
 * Delete an entry from an option array.  The array parameter may be NULL
 * to indicate the current table entry is NULL.  Also, if the return value
 * is NULL then a null should be stored.
 */
export function GUCArrayDelete(array: ArrayType, name: Ptr): ArrayType {
  let record: config_handle = null;
  let newarray: ArrayType = null;
  const index = [0];
  // test if the option is valid and we're allowed to set it
  validate_option_array_item(name, null, false);
  // normalize name (converts obsolete GUC names to modern spellings)
  record = find_option(name, false, true, WARNING);
  if (record) {
    name = record.name;
  }
  // if array is currently null, then surely nothing to delete
  if (array === null) {
    return null;
  }
  newarray = null;
  index[0] = 1;
  for (let i = [1]; i[0] <= readI32(array.$add(ArrayType.$size)); i[0]++) {
    const d: Datum[] = [0];
    let val: Ptr = null;
    const isnull = [false];
    d[0] = array_ref(array, 1, i, -1, -1, false, TYPALIGN_INT, isnull);
    // varlenarray
    // TEXT's typlen
    // TEXT's typbyval
    // TEXT's typalign
    if (isnull[0]) {
      continue;
    }
    val = text_to_cstring(DatumGetPointer(d[0]));
    // ignore entry if it's what we want to delete
    if (strncmp(val, name, strlen(name)) === 0 && val.$m.i8[val.$o + strlen(name)] === 61 /* '=' */) {
      continue;
    }
    // else add it to the output array
    if (newarray) {
      newarray = array_set(newarray, 1, index, d[0], false, -1, -1, false, TYPALIGN_INT);
    } else {
      // varlenarray
      // TEXT's typlen
      // TEXT's typbyval
      // TEXT's typalign
      newarray = construct_array_builtin(d, 1, TEXTOID);
    }
    index[0]++;
  }
  return newarray;
}

/**
 * Given a GUC array, delete all settings from it that our permission
 * level allows: if superuser, delete them all; if regular user, only
 * those that are PGC_USERSET or we have permission to set
 */
export function GUCArrayReset(array: ArrayType): ArrayType {
  let newarray: ArrayType = null;
  const index = [0];
  // if array is currently null, nothing to do
  if (array === null) {
    return null;
  }
  // if we're superuser, we can delete everything, so just do it
  if (superuser()) {
    return null;
  }
  newarray = null;
  index[0] = 1;
  for (let i = [1]; i[0] <= readI32(array.$add(ArrayType.$size)); i[0]++) {
    const d: Datum[] = [0];
    let val: Ptr = null;
    let eqsgn: Ptr = null;
    const isnull = [false];
    d[0] = array_ref(array, 1, i, -1, -1, false, TYPALIGN_INT, isnull);
    // varlenarray
    // TEXT's typlen
    // TEXT's typbyval
    // TEXT's typalign
    if (isnull[0]) {
      continue;
    }
    val = text_to_cstring(DatumGetPointer(d[0]));
    eqsgn = strchr(val, 61 /* '=' */);
    eqsgn.$m.i8[eqsgn.$o] = 0 /* \x0 */;
    // skip if we have permission to delete it
    if (validate_option_array_item(val, null, true)) {
      continue;
    }
    // else add it to the output array
    if (newarray) {
      newarray = array_set(newarray, 1, index, d[0], false, -1, -1, false, TYPALIGN_INT);
    } else {
      // varlenarray
      // TEXT's typlen
      // TEXT's typbyval
      // TEXT's typalign
      newarray = construct_array_builtin(d, 1, TEXTOID);
    }
    index[0]++;
    pfree(val);
  }
  return newarray;
}

/**
 * Validate a proposed option setting for GUCArrayAdd/Delete/Reset.
 *
 * name is the option name.  value is the proposed value for the Add case,
 * or NULL for the Delete/Reset cases.  If skipIfNoPermissions is true, it's
 * not an error to have no permissions to set the option.
 *
 * Returns true if OK, false if skipIfNoPermissions is true and user does not
 * have permission to change this option (all other error cases result in an
 * error being thrown).
 */
export function validate_option_array_item(name: Ptr, value: Ptr, skipIfNoPermissions: boolean): boolean {
  let gconf: config_handle = null;
  let reset_custom: boolean = false;
  // There are three cases to consider:
  //
  // name is a known GUC variable.  Check the value normally, check
  // permissions normally (i.e., allow if variable is USERSET, or if it's
  // SUSET and user is superuser or holds ACL_SET permissions).
  //
  // name is not known, but exists or can be created as a placeholder (i.e.,
  // it has a valid custom name).  We allow this case if you're a superuser,
  // otherwise not.  Superusers are assumed to know what they're doing. We
  // can't allow it for other users, because when the placeholder is
  // resolved it might turn out to be a SUSET variable.  (With currently
  // available infrastructure, we can actually handle such cases within the
  // current session --- but once an entry is made in pg_db_role_setting,
  // it's assumed to be fully validated.)
  //
  // name is not known and can't be created as a placeholder.  Throw error,
  // unless skipIfNoPermissions or reset_custom is true.  If reset_custom is
  // true, this is a RESET or RESET ALL operation for an unknown custom GUC
  // with a reserved prefix, in which case we want to fall through to the
  // placeholder case described in the preceding paragraph (else there'd be
  // no way for users to remove them).  Otherwise, return false.
  reset_custom = value === null && valid_custom_variable_name(name);
  gconf = find_option(name, true, skipIfNoPermissions || reset_custom, ERROR);
  if (gconf === null && !reset_custom) {
    // not known, failed to make a placeholder
    return false;
  }
  if (gconf === null || (gconf.flags & GUC_CUSTOM_PLACEHOLDER) !== 0) {
    // We cannot do any meaningful check on the value, so only permissions
    // are useful to check.
    if (superuser() || pg_parameter_aclcheck(name, GetUserId(), 4096n) === ACLCHECK_OK) {
      return true;
    }
    if (skipIfNoPermissions) {
      return false;
    }
    throw ereport(21, $c, 6632, 'validate_option_array_item')(errcode(16797828), errmsg("permission denied to set parameter \"%s\"", name));
  }
  // manual permissions check so we can avoid an error being thrown
  if (gconf.context === PGC_USERSET) {
  // ok
  } else if (gconf.context === PGC_SUSET && (superuser() || pg_parameter_aclcheck(name, GetUserId(), 4096n) === ACLCHECK_OK)) {
  // ok
  } else if (skipIfNoPermissions) {
    return false;
  }
  // if a permissions error should be thrown, let set_config_option do it
  // test for permissions and valid option value
  set_config_option(name, value, (superuser() ? PGC_SUSET : PGC_USERSET) >>> 0, PGC_S_TEST, GUC_ACTION_SET, false, 0, false);
  return true;
}

/**
 * Called by check_hooks that want to override the normal
 * ERRCODE_INVALID_PARAMETER_VALUE SQLSTATE for check hook failures.
 *
 * Note that GUC_check_errmsg() etc are just macros that result in a direct
 * assignment to the associated variables.  That is ugly, but forced by the
 * limitations of C's macro mechanisms.
 */
export function GUC_check_errcode(sqlerrcode: number): void {
  GUC_check_errcode_value = sqlerrcode;
}

/**
 * Convenience functions to manage calling a variable's check_hook.
 * These mostly take care of the protocol for letting check hooks supply
 * portions of the error report on failure.
 */
export function call_bool_check_hook(conf: config_handle, newval: Arr<boolean>, extra: Arr<any>, source: GucSource, elevel: number): boolean {
  // Quick success if no hook
  if (conf._bool.check_hook === null) {
    return true;
  }
  // Reset variables that might be set by hook
  GUC_check_errcode_value = ERRCODE_INVALID_PARAMETER_VALUE;
  GUC_check_errmsg_string = null;
  GUC_check_errdetail_string = null;
  GUC_check_errhint_string = null;
  if (!conf._bool.check_hook(newval, extra, source)) {
    ereport(elevel, $c, 6694, 'call_bool_check_hook')?.(errcode(GUC_check_errcode_value), GUC_check_errmsg_string ? errmsg_internal("%s", GUC_check_errmsg_string) : errmsg("invalid value for parameter \"%s\": %d", conf.name, newval[0]), GUC_check_errdetail_string ? errdetail_internal("%s", GUC_check_errdetail_string) : 0, GUC_check_errhint_string ? errhint("%s", GUC_check_errhint_string) : 0);
    // Flush strings created in ErrorContext (ereport might not have)
    FlushErrorState();
    return false;
  }
  return true;
}

export function call_int_check_hook(conf: config_handle, newval: Arr<number>, extra: Arr<any>, source: GucSource, elevel: number): boolean {
  // Quick success if no hook
  if (conf._int.check_hook === null) {
    return true;
  }
  // Reset variables that might be set by hook
  GUC_check_errcode_value = ERRCODE_INVALID_PARAMETER_VALUE;
  GUC_check_errmsg_string = null;
  GUC_check_errdetail_string = null;
  GUC_check_errhint_string = null;
  if (!conf._int.check_hook(newval, extra, source)) {
    ereport(elevel, $c, 6728, 'call_int_check_hook')?.(errcode(GUC_check_errcode_value), GUC_check_errmsg_string ? errmsg_internal("%s", GUC_check_errmsg_string) : errmsg("invalid value for parameter \"%s\": %d", conf.name, newval[0]), GUC_check_errdetail_string ? errdetail_internal("%s", GUC_check_errdetail_string) : 0, GUC_check_errhint_string ? errhint("%s", GUC_check_errhint_string) : 0);
    // Flush strings created in ErrorContext (ereport might not have)
    FlushErrorState();
    return false;
  }
  return true;
}

export function call_real_check_hook(conf: config_handle, newval: Arr<number>, extra: Arr<any>, source: GucSource, elevel: number): boolean {
  // Quick success if no hook
  if (conf._real.check_hook === null) {
    return true;
  }
  // Reset variables that might be set by hook
  GUC_check_errcode_value = ERRCODE_INVALID_PARAMETER_VALUE;
  GUC_check_errmsg_string = null;
  GUC_check_errdetail_string = null;
  GUC_check_errhint_string = null;
  if (!conf._real.check_hook(newval, extra, source)) {
    ereport(elevel, $c, 6762, 'call_real_check_hook')?.(errcode(GUC_check_errcode_value), GUC_check_errmsg_string ? errmsg_internal("%s", GUC_check_errmsg_string) : errmsg("invalid value for parameter \"%s\": %g", conf.name, newval[0]), GUC_check_errdetail_string ? errdetail_internal("%s", GUC_check_errdetail_string) : 0, GUC_check_errhint_string ? errhint("%s", GUC_check_errhint_string) : 0);
    // Flush strings created in ErrorContext (ereport might not have)
    FlushErrorState();
    return false;
  }
  return true;
}

export function call_string_check_hook(conf: config_handle, newval: Arr<Ptr>, extra: Arr<any>, source: GucSource, elevel: number): boolean {
  let result: boolean = true;
  // Quick success if no hook
  if (conf._string.check_hook === null) {
    return true;
  }
  // If elevel is ERROR, or if the check_hook itself throws an elog
  // (undesirable, but not always avoidable), make sure we don't leak the
  // already-malloc'd newval string.
  const $ctx1 = tryStart();
  try {
    {
      // Reset variables that might be set by hook
      GUC_check_errcode_value = ERRCODE_INVALID_PARAMETER_VALUE;
      GUC_check_errmsg_string = null;
      GUC_check_errdetail_string = null;
      GUC_check_errhint_string = null;
      if (!conf._string.check_hook(newval, extra, source)) {
        ereport(elevel, $c, 6805, 'call_string_check_hook')?.(errcode(GUC_check_errcode_value), GUC_check_errmsg_string ? errmsg_internal("%s", GUC_check_errmsg_string) : errmsg("invalid value for parameter \"%s\": \"%s\"", conf.name, newval[0] ? newval[0] : $("")), GUC_check_errdetail_string ? errdetail_internal("%s", GUC_check_errdetail_string) : 0, GUC_check_errhint_string ? errhint("%s", GUC_check_errhint_string) : 0);
        // Flush strings created in ErrorContext (ereport might not have)
        FlushErrorState();
        result = false;
      }
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      guc_free(newval[0]);
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  return result;
}

export function call_enum_check_hook(conf: config_handle, newval: Arr<number>, extra: Arr<any>, source: GucSource, elevel: number): boolean {
  // Quick success if no hook
  if (conf._enum.check_hook === null) {
    return true;
  }
  // Reset variables that might be set by hook
  GUC_check_errcode_value = ERRCODE_INVALID_PARAMETER_VALUE;
  GUC_check_errmsg_string = null;
  GUC_check_errdetail_string = null;
  GUC_check_errhint_string = null;
  if (!conf._enum.check_hook(newval, extra, source)) {
    ereport(elevel, $c, 6846, 'call_enum_check_hook')?.(errcode(GUC_check_errcode_value), GUC_check_errmsg_string ? errmsg_internal("%s", GUC_check_errmsg_string) : errmsg("invalid value for parameter \"%s\": \"%s\"", conf.name, config_enum_lookup_by_value(conf, newval[0])), GUC_check_errdetail_string ? errdetail_internal("%s", GUC_check_errdetail_string) : 0, GUC_check_errhint_string ? errhint("%s", GUC_check_errhint_string) : 0);
    // Flush strings created in ErrorContext (ereport might not have)
    FlushErrorState();
    return false;
  }
  return true;
}
