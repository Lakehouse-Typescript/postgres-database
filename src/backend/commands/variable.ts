// variable.c
//   Routines for handling specialized SET variables.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/variable.c
import { InitializingParallelWorker, ParallelWorkerNumber } from '../access/transam/parallel.ts';
import { IsSubTransaction, IsTransactionState, XactIsoLevel, XactReadOnly } from '../access/transam/xact.ts';
import { RecoveryInProgress } from '../access/transam/xlog.ts';
import { XLogPrefetchReconfigure } from '../access/transam/xlogprefetcher.ts';
import { Unix_socket_permissions } from '../libpq/pqcomm.ts';
import { list_free } from '../nodes/list.ts';
import { Log_file_mode } from '../postmaster/syslogger.ts';
import { io_combine_limit_guc, io_max_combine_limit, set_io_combine_limit, set_maintenance_io_concurrency } from '../storage/buffer/bufmgr.ts';
import { pgstat_report_appname } from '../utils/activity/backend_status.ts';
import { member_can_set_role } from '../utils/adt/acl.ts';
import { ClearTimeZoneAbbrevCache, InstallTimeZoneAbbrevs } from '../utils/adt/datetime.ts';
import { setseed } from '../utils/adt/pseudorandomfuncs.ts';
import { interval_in } from '../utils/adt/timestamp.ts';
import { SplitIdentifierString } from '../utils/adt/varlena.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../utils/cache/syscache.ts';
import { errcode, errmsg, format_elog_string, pre_format_elog_string } from '../utils/error/elog.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall3Coll } from '../utils/fmgr/fmgr.ts';
import { DateOrder, DateStyle, data_directory_mode, set_DateOrder, set_DateStyle } from '../utils/init/globals.ts';
import { GetAuthenticatedUserId, GetCurrentRoleId, GetSessionUserId, GetSessionUserIsSuperuser, MyBackendType, SetCurrentRoleId, SetSessionAuthorization } from '../utils/init/miscinit.ts';
import { GetDatabaseEncodingName, PrepareClientEncoding, SetClientEncoding } from '../utils/mb/mbutils.ts';
import { GUC_check_errcode, GetConfigOptionResetString, guc_free, guc_malloc, guc_strdup, set_GUC_check_errdetail_string, set_GUC_check_errhint_string, set_GUC_check_errmsg_string } from '../utils/misc/guc.ts';
import { current_role_is_superuser, role_string } from '../utils/misc/guc_tables.ts';
import { superuser_arg } from '../utils/misc/superuser.ts';
import { load_tzoffsets } from '../utils/misc/tzparser.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { FirstSnapshotSet } from '../utils/time/snapmgr.ts';
import { pg_encoding_to_char_private, pg_valid_client_encoding } from '../../common/encnames.ts';
import { pg_clean_ascii } from '../../common/string.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { XACT_SERIALIZABLE } from '../../include/access/xact.ts';
import { FormData_pg_authid } from '../../include/catalog/pg_authid.ts';
import { AUTHNAME } from '../../include/catalog/syscache_ids.ts';
import { SECS_PER_HOUR, USECS_PER_SEC } from '../../include/datatype/timestamp.ts';
import { B_STARTUP, DATEORDER_DMY, DATEORDER_MDY, DATEORDER_YMD, USE_GERMAN_DATES, USE_ISO_DATES, USE_POSTGRES_DATES, USE_SQL_DATES } from '../../include/miscadmin.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { _ISspace } from '../../include/system.ts';
import { TimeZoneAbbrevTable } from '../../include/utils/datetime.ts';
import { LOG } from '../../include/utils/elog.ts';
import { ERRCODE_ACTIVE_SQL_TRANSACTION, ERRCODE_FEATURE_NOT_SUPPORTED, ERRCODE_INSUFFICIENT_PRIVILEGE, ERRCODE_INVALID_TRANSACTION_STATE } from '../../include/utils/errcodes.ts';
import { PGC_S_INTERACTIVE, PGC_S_TEST } from '../../include/utils/guc.ts';
import { MCXT_ALLOC_NO_OOM } from '../../include/utils/palloc.ts';
import { DatumGetIntervalP } from '../../include/utils/timestamp.inline.ts';
import { canonicalize_path } from '../../port/path.ts';
import { pg_strcasecmp, pg_strncasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, asArr, elemAt, memOf, newBytes, numbers, offOf, ptrTo, samePtr, typed } from '../../runtime/c.ts';
import { CStringGetDatum, Float8GetDatum, Int32GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { __ctype_b_loc, errno, strcat, strchr, strcmp, strcpy, strtod } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { pg_get_timezone_name, pg_tz_acceptable } from '../../timezone/localtime.ts';
import { log_timezone, pg_tzset, pg_tzset_offset, session_timezone, set_log_timezone, set_session_timezone } from '../../timezone/pgtz.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { Interval } from '../../include/datatype/timestamp.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { pg_tz } from '../../include/pgtz.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { GucSource } from '../../include/utils/guc.ts';

export class role_auth_extra extends Struct {
  roleid: Oid = 0;
  is_superuser: boolean = false;
  $copy(s: any): void { this.roleid = s.roleid; this.is_superuser = s.is_superuser; }
  $clear(): void { this.roleid = 0; this.is_superuser = false; }
  static at(p: role_auth_extra, i: number): role_auth_extra { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["roleid", 0, "u32", 0], ["is_superuser", 4, "bool", 0]];
}

/** For error reports. */
const $c = 'variable.c';

// DATESTYLE

/** check_datestyle: GUC check_hook for datestyle */
export function check_datestyle(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  let newDateStyle: number = DateStyle;
  let newDateOrder: number = DateOrder;
  let have_style: boolean = false;
  let have_order: boolean = false;
  let ok: boolean = true;
  let rawstring: Ptr = null;
  let myextra: Arr<number> = null;
  let result: Ptr = null;
  const elemlist = [null] as Arr<List>;
  let l: ListCell = null;
  // Need a modifiable copy of string
  rawstring = pstrdup(newval[0]);
  // Parse string into list of identifiers
  if (!SplitIdentifierString(rawstring, 44 /* ',' */, elemlist)) {
    // syntax error in list
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("List syntax is invalid."));
    pfree(rawstring);
    list_free(elemlist[0]);
    return false;
  }
  for (let l__state = { l: elemlist[0], i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tok: Ptr = l.ptr_value;
    // Ugh. Somebody ought to write a table driven version -- mjl
    if (pg_strcasecmp(tok, $("ISO")) === 0) {
      if (have_style && newDateStyle !== USE_ISO_DATES) {
        ok = false; // conflicting styles
      }
      newDateStyle = USE_ISO_DATES;
      have_style = true;
    } else if (pg_strcasecmp(tok, $("SQL")) === 0) {
      if (have_style && newDateStyle !== USE_SQL_DATES) {
        ok = false; // conflicting styles
      }
      newDateStyle = USE_SQL_DATES;
      have_style = true;
    } else if (pg_strncasecmp(tok, $("POSTGRES"), 8) === 0) {
      if (have_style && newDateStyle !== USE_POSTGRES_DATES) {
        ok = false; // conflicting styles
      }
      newDateStyle = USE_POSTGRES_DATES;
      have_style = true;
    } else if (pg_strcasecmp(tok, $("GERMAN")) === 0) {
      if (have_style && newDateStyle !== USE_GERMAN_DATES) {
        ok = false; // conflicting styles
      }
      newDateStyle = USE_GERMAN_DATES;
      have_style = true;
      // GERMAN also sets DMY, unless explicitly overridden
      if (!have_order) {
        newDateOrder = DATEORDER_DMY;
      }
    } else if (pg_strcasecmp(tok, $("YMD")) === 0) {
      if (have_order && newDateOrder !== DATEORDER_YMD) {
        ok = false; // conflicting orders
      }
      newDateOrder = DATEORDER_YMD;
      have_order = true;
    } else if (pg_strcasecmp(tok, $("DMY")) === 0 || pg_strncasecmp(tok, $("EURO"), 4) === 0) {
      if (have_order && newDateOrder !== DATEORDER_DMY) {
        ok = false; // conflicting orders
      }
      newDateOrder = DATEORDER_DMY;
      have_order = true;
    } else if (pg_strcasecmp(tok, $("MDY")) === 0 || pg_strcasecmp(tok, $("US")) === 0 || pg_strncasecmp(tok, $("NONEURO"), 7) === 0) {
      if (have_order && newDateOrder !== DATEORDER_MDY) {
        ok = false; // conflicting orders
      }
      newDateOrder = DATEORDER_MDY;
      have_order = true;
    } else if (pg_strcasecmp(tok, $("DEFAULT")) === 0) {
      // Easiest way to get the current DEFAULT state is to fetch the
      // DEFAULT string from guc.c and recursively parse it.
      //
      // We can't simply "return check_datestyle(...)" because we need
      // to handle constructs like "DEFAULT, ISO".
      const subval = [null] as Arr<Ptr>;
      const subextra = [null] as Arr<any>;
      subval[0] = guc_strdup(LOG, GetConfigOptionResetString($("datestyle")));
      if (subval[0] === null) {
        ok = false;
        break;
      }
      if (!check_datestyle(subval, subextra, source)) {
        guc_free(subval[0]);
        ok = false;
        break;
      }
      myextra = asArr(subextra[0], "i32");
      if (!have_style) {
        newDateStyle = myextra[0];
      }
      if (!have_order) {
        newDateOrder = myextra[1];
      }
      guc_free(subval[0]);
      guc_free(subextra[0]);
    } else {
      pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Unrecognized key word: \"%s\".", tok));
      pfree(rawstring);
      list_free(elemlist[0]);
      return false;
    }
  }
  pfree(rawstring);
  list_free(elemlist[0]);
  if (!ok) {
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Conflicting \"DateStyle\" specifications."));
    return false;
  }
  // Prepare the canonical string to return.  GUC wants it guc_malloc'd.
  result = guc_malloc(LOG, 32);
  if (result === null) {
    return false;
  }
  switch (newDateStyle) {
    case USE_ISO_DATES:
      strcpy(result, $("ISO"));
      break;
    case USE_SQL_DATES:
      strcpy(result, $("SQL"));
      break;
    case USE_GERMAN_DATES:
      strcpy(result, $("German"));
      break;
    default:
      strcpy(result, $("Postgres"));
      break;
  }
  switch (newDateOrder) {
    case DATEORDER_YMD:
      strcat(result, $(", YMD"));
      break;
    case DATEORDER_DMY:
      strcat(result, $(", DMY"));
      break;
    default:
      strcat(result, $(", MDY"));
      break;
  }
  guc_free(newval[0]);
  newval[0] = result;
  // Set up the "extra" struct actually used by assign_datestyle.
  myextra = numbers(Int32Array, 2);
  if (myextra === null) {
    return false;
  }
  myextra[0] = newDateStyle;
  myextra[1] = newDateOrder;
  extra[0] = typed(myextra, "i32");
  return true;
}

/** assign_datestyle: GUC assign_hook for datestyle */
export function assign_datestyle(newval: Ptr, extra: any): void {
  const myextra: Arr<number> = asArr(extra, "i32");
  set_DateStyle(myextra[0]);
  set_DateOrder(myextra[1]);
}

// TIMEZONE

/** check_timezone: GUC check_hook for timezone */
export function check_timezone(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  let $tmp: Ptr;
  let new_tz: pg_tz = null;
  let gmtoffset: number = 0;
  const endptr = [null] as Arr<Ptr>;
  let hours: number = 0;
  if (pg_strncasecmp(newval[0], $("interval"), 8) === 0) {
    // Support INTERVAL 'foo'.  This is for SQL spec compliance, not
    // because it has any actual real-world usefulness.
    let valueptr$: Mem = memOf($tmp = newval[0]), valueptr = offOf($tmp);
    let val: Ptr = null;
    let interval: Interval = null;
    valueptr += 8;
    while (__ctype_b_loc()[0][valueptr$.i8[valueptr] & 0xff] & _ISspace) {
      valueptr++;
    }
    if (valueptr$.i8[valueptr++] !== 39 /* ''' */) {
      return false;
    }
    val = pstrdup(ptrTo(valueptr$, valueptr));
    // Check and remove trailing quote
    endptr[0] = strchr(val, 39 /* ''' */);
    if (endptr[0] === null || endptr[0].$i8(1) !== 0 /* \x0 */) {
      pfree(val);
      return false;
    }
    endptr[0].$put(0, 0 /* \x0 */);
    // Try to parse it.  XXX an invalid interval format will result in
    // ereport(ERROR), which is not desirable for GUC.  We did what we
    // could to guard against this in flatten_set_variable_args, but a
    // string coming in from postgresql.conf might contain anything.
    interval = DatumGetIntervalP(DirectFunctionCall3Coll(interval_in, 0, CStringGetDatum(val), ObjectIdGetDatum(0), Int32GetDatum(-1)));
    pfree(val);
    if (interval.month !== 0) {
      pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Cannot specify months in time zone interval."));
      pfree(interval);
      return false;
    }
    if (interval.day !== 0) {
      pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Cannot specify days in time zone interval."));
      pfree(interval);
      return false;
    }
    // Here we change from SQL to Unix sign convention
    gmtoffset = Number(BigInt.asIntN(64, -(interval.time / 1000000n)));
    new_tz = pg_tzset_offset(gmtoffset);
    pfree(interval);
  } else {
    // Try it as a numeric number of hours (possibly fractional).
    hours = strtod(newval[0], endptr);
    if (!samePtr(endptr[0], newval[0]) && endptr[0].$i8(0) === 0 /* \x0 */) {
      // Here we change from SQL to Unix sign convention
      gmtoffset = Math.trunc(-hours * SECS_PER_HOUR);
      new_tz = pg_tzset_offset(gmtoffset);
    } else {
      // Otherwise assume it is a timezone name, and try to load it.
      new_tz = pg_tzset(newval[0]);
      if (new_tz === null) {
        // Doesn't seem to be any great value in errdetail here
        return false;
      }
      if (!pg_tz_acceptable(new_tz)) {
        pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("time zone \"%s\" appears to use leap seconds", newval[0]));
        pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("PostgreSQL does not support leap seconds."));
        return false;
      }
    }
  }
  // Test for failure in pg_tzset_offset, which we assume is out-of-range
  if (new_tz === null) {
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("UTC timezone offset is out of range."));
    return false;
  }
  // Pass back data for assign_timezone to use
  extra[0] = guc_malloc(LOG, 8);
  if (extra[0] === null) {
    return false;
  }
  extra[0][0] = new_tz;
  return true;
}

/** assign_timezone: GUC assign_hook for timezone */
export function assign_timezone(newval: Ptr, extra: any): void {
  set_session_timezone(extra[0]);
  // datetime.c's cache of timezone abbrevs may now be obsolete
  ClearTimeZoneAbbrevCache();
}

/** show_timezone: GUC show_hook for timezone */
export function show_timezone(): Ptr {
  let tzn: Ptr = null;
  // Always show the zone's canonical name
  tzn = pg_get_timezone_name(session_timezone);
  if (tzn !== null) {
    return tzn;
  }
  return $("unknown");
}

// LOG_TIMEZONE
//
// For log_timezone, we don't support the interval-based methods of setting a
// zone, which are only there for SQL spec compliance not because they're
// actually useful.

/** check_log_timezone: GUC check_hook for log_timezone */
export function check_log_timezone(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  let new_tz: pg_tz = null;
  // Assume it is a timezone name, and try to load it.
  new_tz = pg_tzset(newval[0]);
  if (new_tz === null) {
    // Doesn't seem to be any great value in errdetail here
    return false;
  }
  if (!pg_tz_acceptable(new_tz)) {
    pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("time zone \"%s\" appears to use leap seconds", newval[0]));
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("PostgreSQL does not support leap seconds."));
    return false;
  }
  // Pass back data for assign_log_timezone to use
  extra[0] = guc_malloc(LOG, 8);
  if (extra[0] === null) {
    return false;
  }
  extra[0][0] = new_tz;
  return true;
}

/** assign_log_timezone: GUC assign_hook for log_timezone */
export function assign_log_timezone(newval: Ptr, extra: any): void {
  set_log_timezone(extra[0]);
}

/** show_log_timezone: GUC show_hook for log_timezone */
export function show_log_timezone(): Ptr {
  let tzn: Ptr = null;
  // Always show the zone's canonical name
  tzn = pg_get_timezone_name(log_timezone);
  if (tzn !== null) {
    return tzn;
  }
  return $("unknown");
}

// TIMEZONE_ABBREVIATIONS

/** GUC check_hook for timezone_abbreviations */
export function check_timezone_abbreviations(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  // The boot_val for timezone_abbreviations is NULL.  When we see that we
  // just do nothing.  If the value isn't overridden from the config file
  // then pg_timezone_abbrev_initialize() will eventually replace it with
  // "Default".  This hack has two purposes: to avoid wasting cycles loading
  // values that might soon be overridden from the config file, and to avoid
  // trying to read the timezone abbrev files during InitializeGUCOptions().
  // The latter doesn't work in an EXEC_BACKEND subprocess because
  // my_exec_path hasn't been set yet and so we can't locate PGSHAREDIR.
  if (newval[0] === null) {
    return true;
  }
  // OK, load the file and produce a guc_malloc'd TimeZoneAbbrevTable
  extra[0] = load_tzoffsets(newval[0]);
  // tzparser.c returns NULL on failure, reporting via GUC_check_errmsg
  if (extra[0] === null) {
    return false;
  }
  return true;
}

/** GUC assign_hook for timezone_abbreviations */
export function assign_timezone_abbreviations(newval: Ptr, extra: any): void {
  // Do nothing for the boot_val default of NULL
  if (extra === null) {
    return;
  }
  InstallTimeZoneAbbrevs(TimeZoneAbbrevTable.of(extra));
}

/**
 * SET TRANSACTION READ ONLY and SET TRANSACTION READ WRITE
 *
 * We allow idempotent changes (r/w -> r/w and r/o -> r/o) at any time, and
 * we also always allow changes from read-write to read-only.  However,
 * read-only may be changed to read-write only when in a top-level transaction
 * that has not yet taken an initial snapshot.  Can't do it in a hot standby,
 * either.
 *
 * If we are not in a transaction at all, just allow the change; it means
 * nothing since XactReadOnly will be reset by the next StartTransaction().
 * The IsTransactionState() test protects us against trying to check
 * RecoveryInProgress() in contexts where shared memory is not accessible.
 * (Similarly, if we're restoring state in a parallel worker, just allow
 * the change.)
 */
export function check_transaction_read_only(newval: Arr<boolean>, extra: Arr<any>, source: GucSource): boolean {
  if (newval[0] === false && XactReadOnly && IsTransactionState() && !InitializingParallelWorker) {
    // Can't go to r/w mode inside a r/o transaction
    if (IsSubTransaction()) {
      GUC_check_errcode(ERRCODE_ACTIVE_SQL_TRANSACTION);
      pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("cannot set transaction read-write mode inside a read-only transaction"));
      return false;
    }
    // Top level transaction can't change to r/w after first snapshot.
    if (FirstSnapshotSet) {
      GUC_check_errcode(ERRCODE_ACTIVE_SQL_TRANSACTION);
      pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("transaction read-write mode must be set before any query"));
      return false;
    }
    // Can't go to r/w mode while recovery is still active
    if (RecoveryInProgress()) {
      GUC_check_errcode(ERRCODE_FEATURE_NOT_SUPPORTED);
      pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("cannot set transaction read-write mode during recovery"));
      return false;
    }
  }
  return true;
}

/**
 * SET TRANSACTION ISOLATION LEVEL
 *
 * We allow idempotent changes at any time, but otherwise this can only be
 * changed in a toplevel transaction that has not yet taken a snapshot.
 *
 * As in check_transaction_read_only, allow it if not inside a transaction,
 * or if restoring state in a parallel worker.
 */
export function check_transaction_isolation(newval: Arr<number>, extra: Arr<any>, source: GucSource): boolean {
  const newXactIsoLevel: number = newval[0];
  if (newXactIsoLevel !== XactIsoLevel && IsTransactionState() && !InitializingParallelWorker) {
    if (FirstSnapshotSet) {
      GUC_check_errcode(ERRCODE_ACTIVE_SQL_TRANSACTION);
      pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("SET TRANSACTION ISOLATION LEVEL must be called before any query"));
      return false;
    }
    // We ignore a subtransaction setting it to the existing value.
    if (IsSubTransaction()) {
      GUC_check_errcode(ERRCODE_ACTIVE_SQL_TRANSACTION);
      pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("SET TRANSACTION ISOLATION LEVEL must not be called in a subtransaction"));
      return false;
    }
    // Can't go to serializable mode while recovery is still active
    if (newXactIsoLevel === XACT_SERIALIZABLE && RecoveryInProgress()) {
      GUC_check_errcode(ERRCODE_FEATURE_NOT_SUPPORTED);
      pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("cannot use serializable mode in a hot standby"));
      pre_format_elog_string(errno, null), set_GUC_check_errhint_string(format_elog_string("You can use REPEATABLE READ instead."));
      return false;
    }
  }
  return true;
}

/** SET TRANSACTION [NOT] DEFERRABLE */
export function check_transaction_deferrable(newval: Arr<boolean>, extra: Arr<any>, source: GucSource): boolean {
  // Just accept the value when restoring state in a parallel worker
  if (InitializingParallelWorker) {
    return true;
  }
  if (IsSubTransaction()) {
    GUC_check_errcode(ERRCODE_ACTIVE_SQL_TRANSACTION);
    pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("SET TRANSACTION [NOT] DEFERRABLE cannot be called within a subtransaction"));
    return false;
  }
  if (FirstSnapshotSet) {
    GUC_check_errcode(ERRCODE_ACTIVE_SQL_TRANSACTION);
    pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("SET TRANSACTION [NOT] DEFERRABLE must be called before any query"));
    return false;
  }
  return true;
}

/**
 * Random number seed
 *
 * We can't roll back the random sequence on error, and we don't want
 * config file reloads to affect it, so we only want interactive SET SEED
 * commands to set it.  We use the "extra" storage to ensure that rollbacks
 * don't try to do the operation again.
 */
export function check_random_seed(newval: Arr<number>, extra: Arr<any>, source: GucSource): boolean {
  extra[0] = guc_malloc(LOG, 4);
  if (extra[0] === null) {
    return false;
  }
  // Arm the assign only if source of value is an interactive SET
  asArr(extra[0], "i32")[0] = +(source >= PGC_S_INTERACTIVE);
  return true;
}

export function assign_random_seed(newval: number, extra: any): void {
  // We'll do this at most once for any setting of the GUC variable
  if (asArr(extra, "i32")[0]) {
    DirectFunctionCall1Coll(setseed, 0, Float8GetDatum(newval));
  }
  asArr(extra, "i32")[0] = 0;
}

export function show_random_seed(): Ptr {
  return $("unavailable");
}

/** SET CLIENT_ENCODING */
export function check_client_encoding(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  let encoding: number = 0;
  let canonical_name: Ptr = null;
  // Look up the encoding by name
  encoding = pg_valid_client_encoding(newval[0]);
  if (encoding < 0) {
    return false;
  }
  // Get the canonical name (no aliases, uniform case)
  canonical_name = pg_encoding_to_char_private(encoding);
  // Parallel workers send data to the leader, not the client.  They always
  // send data using the database encoding; therefore, we should never
  // actually change the client encoding in a parallel worker.  However,
  // during parallel worker startup, we want to accept the leader's
  // client_encoding setting so that anyone who looks at the value in the
  // worker sees the same value that they would see in the leader.  A change
  // other than during startup, for example due to a SET clause attached to
  // a function definition, should be rejected, as there is nothing we can
  // do inside the worker to make it take effect.
  if (ParallelWorkerNumber >= 0 && !InitializingParallelWorker) {
    GUC_check_errcode(ERRCODE_INVALID_TRANSACTION_STATE);
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Cannot change \"client_encoding\" during a parallel operation."));
    return false;
  }
  // If we are not within a transaction then PrepareClientEncoding will not
  // be able to look up the necessary conversion procs.  If we are still
  // starting up, it will return "OK" anyway, and InitializeClientEncoding
  // will fix things once initialization is far enough along.  After
  // startup, we'll fail.  This would only happen if someone tries to change
  // client_encoding in postgresql.conf and then SIGHUP existing sessions.
  // It seems like a bad idea for client_encoding to change that way anyhow,
  // so we don't go out of our way to support it.
  //
  // In a parallel worker, we might as well skip PrepareClientEncoding since
  // we're not going to use its results.
  //
  // Note: in the postmaster, or any other process that never calls
  // InitializeClientEncoding, PrepareClientEncoding will always succeed,
  // and so will SetClientEncoding; but they won't do anything, which is OK.
  if (!(ParallelWorkerNumber >= 0) && PrepareClientEncoding(encoding) < 0) {
    if (IsTransactionState()) {
      // Must be a genuine no-such-conversion problem
      GUC_check_errcode(ERRCODE_FEATURE_NOT_SUPPORTED);
      pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Conversion between %s and %s is not supported.", canonical_name, GetDatabaseEncodingName()));
    } else {
      // Provide a useful complaint
      pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Cannot change \"client_encoding\" now."));
    }
    return false;
  }
  // Replace the user-supplied string with the encoding's canonical name.
  // This gets rid of aliases and case-folding variations.
  //
  // XXX Although canonicalizing seems like a good idea in the abstract, it
  // breaks pre-9.1 JDBC drivers, which expect that if they send "UNICODE"
  // as the client_encoding setting then it will read back the same way. As
  // a workaround, don't replace the string if it's "UNICODE".  Remove that
  // hack when pre-9.1 JDBC drivers are no longer in use.
  if (strcmp(newval[0], canonical_name) !== 0 && strcmp(newval[0], $("UNICODE")) !== 0) {
    guc_free(newval[0]);
    newval[0] = guc_strdup(LOG, canonical_name);
    if (newval[0] === null) {
      return false;
    }
  }
  // Save the encoding's ID in *extra, for use by assign_client_encoding.
  extra[0] = guc_malloc(LOG, 4);
  if (extra[0] === null) {
    return false;
  }
  asArr(extra[0], "i32")[0] = encoding;
  return true;
}

export function assign_client_encoding(newval: Ptr, extra: any): void {
  const encoding: number = asArr(extra, "i32")[0];
  // In a parallel worker, we never override the client encoding that was
  // set by ParallelWorkerMain().
  if (ParallelWorkerNumber >= 0) {
    return;
  }
  // We do not expect an error if PrepareClientEncoding succeeded
  if (SetClientEncoding(encoding) < 0) {
    elog(15, $c, 799, 'assign_client_encoding')?.("SetClientEncoding(%d) failed", encoding);
  }
}

// SET SESSION AUTHORIZATION

/** This is the "extra" state for both SESSION AUTHORIZATION and ROLE */
export function check_session_authorization(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  let roleTup: HeapTupleData = null;
  let roleform: FormData_pg_authid = null;
  let roleid: Oid = 0;
  let is_superuser: boolean = false;
  let myextra: role_auth_extra = null;
  // Do nothing for the boot_val default of NULL
  if (newval[0] === null) {
    return true;
  }
  if (InitializingParallelWorker) {
    // In parallel worker initialization, we want to copy the leader's
    // state even if it no longer matches the catalogs. ParallelWorkerMain
    // already installed the correct role OID and superuser state.
    roleid = GetSessionUserId();
    is_superuser = GetSessionUserIsSuperuser();
  } else {
    if (!IsTransactionState()) {
      // Can't do catalog lookups, so fail.  The result of this is that
      // session_authorization cannot be set in postgresql.conf, which
      // seems like a good thing anyway, so we don't work hard to avoid
      // it.
      return false;
    }
    // When source == PGC_S_TEST, we don't throw a hard error for a
    // nonexistent user name or insufficient privileges, only a NOTICE.
    // See comments in guc.h.
    // Look up the username
    roleTup = SearchSysCache1(AUTHNAME, newval[0] ?? 0);
    if (roleTup === null) {
      if (source === PGC_S_TEST) {
        ereport(18, $c, 862, 'check_session_authorization')?.(errcode(67137668), errmsg("role \"%s\" does not exist", newval[0]));
        return true;
      }
      pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("role \"%s\" does not exist", newval[0]));
      return false;
    }
    roleform = FormData_pg_authid.of(GETSTRUCT(roleTup));
    roleid = roleform.oid;
    is_superuser = roleform.rolsuper;
    ReleaseSysCache(roleTup);
    // Only superusers may SET SESSION AUTHORIZATION a role other than
    // itself. Note that in case of multiple SETs in a single session, the
    // original authenticated user's superuserness is what matters.
    if (roleid !== GetAuthenticatedUserId() && !superuser_arg(GetAuthenticatedUserId())) {
      if (source === PGC_S_TEST) {
        ereport(18, $c, 887, 'check_session_authorization')?.(errcode(16797828), errmsg("permission will be denied to set session authorization \"%s\"", newval[0]));
        return true;
      }
      GUC_check_errcode(ERRCODE_INSUFFICIENT_PRIVILEGE);
      pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("permission denied to set session authorization \"%s\"", newval[0]));
      return false;
    }
  }
  // Set up "extra" struct for assign_session_authorization to use
  myextra = new role_auth_extra();
  if (myextra === null) {
    return false;
  }
  myextra.roleid = roleid;
  myextra.is_superuser = is_superuser;
  extra[0] = myextra;
  return true;
}

export function assign_session_authorization(newval: Ptr, extra: any): void {
  const myextra: role_auth_extra = extra;
  // Do nothing for the boot_val default of NULL
  if (myextra === null) {
    return;
  }
  SetSessionAuthorization(myextra.roleid, myextra.is_superuser);
}

/**
 * SET ROLE
 *
 * The SQL spec requires "SET ROLE NONE" to unset the role, so we hardwire
 * a translation of "none" to InvalidOid.  Otherwise this is much like
 * SET SESSION AUTHORIZATION.
 */
export function check_role(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  let roleTup: HeapTupleData = null;
  let roleid: Oid = 0;
  let is_superuser: boolean = false;
  let myextra: role_auth_extra = null;
  let roleform: FormData_pg_authid = null;
  if (strcmp(newval[0], $("none")) === 0) {
    // hardwired translation
    roleid = InvalidOid;
    is_superuser = false;
  } else if (InitializingParallelWorker) {
    // In parallel worker initialization, we want to copy the leader's
    // state even if it no longer matches the catalogs. ParallelWorkerMain
    // already installed the correct role OID and superuser state.
    roleid = GetCurrentRoleId();
    is_superuser = current_role_is_superuser;
  } else {
    if (!IsTransactionState()) {
      // Can't do catalog lookups, so fail.  The result of this is that
      // role cannot be set in postgresql.conf, which seems like a good
      // thing anyway, so we don't work hard to avoid it.
      return false;
    }
    // When source == PGC_S_TEST, we don't throw a hard error for a
    // nonexistent user name or insufficient privileges, only a NOTICE.
    // See comments in guc.h.
    // Look up the username
    roleTup = SearchSysCache1(AUTHNAME, newval[0] ?? 0);
    if (roleTup === null) {
      if (source === PGC_S_TEST) {
        ereport(18, $c, 981, 'check_role')?.(errcode(67137668), errmsg("role \"%s\" does not exist", newval[0]));
        return true;
      }
      pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("role \"%s\" does not exist", newval[0]));
      return false;
    }
    roleform = FormData_pg_authid.of(GETSTRUCT(roleTup));
    roleid = roleform.oid;
    is_superuser = roleform.rolsuper;
    ReleaseSysCache(roleTup);
    // Verify that session user is allowed to become this role
    if (!member_can_set_role(GetSessionUserId(), roleid)) {
      if (source === PGC_S_TEST) {
        ereport(18, $c, 1001, 'check_role')?.(errcode(16797828), errmsg("permission will be denied to set role \"%s\"", newval[0]));
        return true;
      }
      GUC_check_errcode(ERRCODE_INSUFFICIENT_PRIVILEGE);
      pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("permission denied to set role \"%s\"", newval[0]));
      return false;
    }
  }
  // Set up "extra" struct for assign_role to use
  myextra = new role_auth_extra();
  if (myextra === null) {
    return false;
  }
  myextra.roleid = roleid;
  myextra.is_superuser = is_superuser;
  extra[0] = myextra;
  return true;
}

export function assign_role(newval: Ptr, extra: any): void {
  const myextra: role_auth_extra = extra;
  SetCurrentRoleId(myextra.roleid, myextra.is_superuser);
}

export function show_role(): Ptr {
  // Check whether SET ROLE is active; if not return "none".  This is a
  // kluge to deal with the fact that SET SESSION AUTHORIZATION logically
  // resets SET ROLE to NONE, but we cannot set the GUC role variable from
  // assign_session_authorization (because we haven't got enough info to
  // call set_config_option).
  if (GetCurrentRoleId() === 0) {
    return $("none");
  }
  // Otherwise we can just use the GUC string
  return role_string ? role_string : $("none");
}

/**
 * PATH VARIABLES
 *
 * check_canonical_path is used for log_directory and some other GUCs where
 * all we want to do is canonicalize the represented path name.
 */
export function check_canonical_path(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  // Since canonicalize_path never enlarges the string, we can just modify
  // newval in-place.  But watch out for NULL, which is the default value
  // for external_pid_file.
  if (newval[0]) {
    canonicalize_path(newval[0]);
  }
  return true;
}

// MISCELLANEOUS

/** GUC check_hook for application_name */
export function check_application_name(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  let clean: Ptr = null;
  let ret: Ptr = null;
  // Only allow clean ASCII chars in the application name
  clean = pg_clean_ascii(newval[0], MCXT_ALLOC_NO_OOM);
  if (clean === null) {
    return false;
  }
  ret = guc_strdup(LOG, clean);
  if (ret === null) {
    pfree(clean);
    return false;
  }
  guc_free(newval[0]);
  pfree(clean);
  newval[0] = ret;
  return true;
}

/** GUC assign_hook for application_name */
export function assign_application_name(newval: Ptr, extra: any): void {
  // Update the pg_stat_activity view
  pgstat_report_appname(newval);
}

/** GUC check_hook for cluster_name */
export function check_cluster_name(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  let clean: Ptr = null;
  let ret: Ptr = null;
  // Only allow clean ASCII chars in the cluster name
  clean = pg_clean_ascii(newval[0], MCXT_ALLOC_NO_OOM);
  if (clean === null) {
    return false;
  }
  ret = guc_strdup(LOG, clean);
  if (ret === null) {
    pfree(clean);
    return false;
  }
  guc_free(newval[0]);
  pfree(clean);
  newval[0] = ret;
  return true;
}

/** GUC assign_hook for maintenance_io_concurrency */
export function assign_maintenance_io_concurrency(newval: number, extra: any): void {
  // Reconfigure recovery prefetching, because a setting it depends on
  // changed.
  set_maintenance_io_concurrency(newval);
  if (MyBackendType === B_STARTUP) {
    XLogPrefetchReconfigure();
  }
}

/**
 * GUC assign hooks that recompute io_combine_limit whenever
 * io_combine_limit_guc and io_max_combine_limit are changed.  These are needed
 * because the GUC subsystem doesn't support dependencies between GUCs, and
 * they may be assigned in either order.
 */
export function assign_io_max_combine_limit(newval: number, extra: any): void {
  set_io_combine_limit(newval < io_combine_limit_guc ? newval : io_combine_limit_guc);
}

export function assign_io_combine_limit(newval: number, extra: any): void {
  set_io_combine_limit(io_max_combine_limit < newval ? io_max_combine_limit : newval);
}

// These show hooks just exist because we want to show the values in octal.

/** GUC show_hook for data_directory_mode */
let show_data_directory_mode$buf: Ptr = newBytes(12);

export function show_data_directory_mode(): Ptr {
  pg_snprintf(show_data_directory_mode$buf, 12, "%04o", data_directory_mode);
  return show_data_directory_mode$buf;
}

/** GUC show_hook for log_file_mode */
let show_log_file_mode$buf: Ptr = newBytes(12);

export function show_log_file_mode(): Ptr {
  pg_snprintf(show_log_file_mode$buf, 12, "%04o", Log_file_mode);
  return show_log_file_mode$buf;
}

/** GUC show_hook for unix_socket_permissions */
let show_unix_socket_permissions$buf: Ptr = newBytes(12);

export function show_unix_socket_permissions(): Ptr {
  pg_snprintf(show_unix_socket_permissions$buf, 12, "%04o", Unix_socket_permissions);
  return show_unix_socket_permissions$buf;
}

/**
 * These check hooks do nothing more than reject non-default settings
 * in builds that don't support them.
 */
export function check_bonjour(newval: Arr<boolean>, extra: Arr<any>, source: GucSource): boolean {
  if (newval[0]) {
    pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("Bonjour is not supported by this build"));
    return false;
  }
  return true;
}

export function check_default_with_oids(newval: Arr<boolean>, extra: Arr<any>, source: GucSource): boolean {
  if (newval[0]) {
    // check the GUC's definition for an explanation
    GUC_check_errcode(ERRCODE_FEATURE_NOT_SUPPORTED);
    pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("tables declared WITH OIDS are not supported"));
    return false;
  }
  return true;
}

export function check_ssl(newval: Arr<boolean>, extra: Arr<any>, source: GucSource): boolean {
  return true;
}

export function check_ssl_sni(newval: Arr<boolean>, extra: Arr<any>, source: GucSource): boolean {
  return true;
}

export function check_standard_conforming_strings(newval: Arr<boolean>, extra: Arr<any>, source: GucSource): boolean {
  if (!newval[0]) {
    // check the GUC's definition for an explanation
    GUC_check_errcode(ERRCODE_FEATURE_NOT_SUPPORTED);
    pre_format_elog_string(errno, null), set_GUC_check_errmsg_string(format_elog_string("non-standard string literals are not supported"));
    return false;
  }
  return true;
}
