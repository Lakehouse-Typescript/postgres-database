// postinit.c
//   postgres initialization utilities
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/init/postinit.c
import { heap_copytuple } from '../../access/common/heaptuple.ts';
import { ScanKeyInit } from '../../access/common/scankey.ts';
import { InitializeSession } from '../../access/common/session.ts';
import { heap_getnext } from '../../access/heap/heapam.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../../access/index/genam.ts';
import { table_close, table_open } from '../../access/table/table.ts';
import { table_beginscan_catalog } from '../../access/table/tableam.ts';
import { AbortOutOfAnyTransaction, CommitTransactionCommand, SetCurrentStatementStartTimestamp, StartTransactionCommand, set_XactIsoLevel } from '../../access/transam/xact.ts';
import { ShutdownXLOG, StartupXLOG } from '../../access/transam/xlog.ts';
import { InitXLogInsert } from '../../access/transam/xloginsert.ts';
import { object_aclcheck } from '../../catalog/aclchk.ts';
import { InitializeSearchPath } from '../../catalog/namespace.ts';
import { ApplySetting } from '../../catalog/pg_db_role_setting.ts';
import { database_is_invalid_form } from '../../commands/dbcommands.ts';
import { ClientAuthentication } from '../../libpq/auth.ts';
import { be_tls_get_cipher, be_tls_get_cipher_bits, be_tls_get_version } from '../../libpq/be-secure-openssl.ts';
import { hba_authname, load_hba, load_ident } from '../../libpq/hba.ts';
import { lappend, list_free } from '../../nodes/list.ts';
import { autovacuum_worker_slots } from '../../postmaster/autovacuum.ts';
import { AuthenticationTimeout, ClientAuthInProgress, ReservedConnections, SuperuserReservedConnections, set_ClientAuthInProgress } from '../../postmaster/postmaster.ts';
import { InitializeProcessXLogLogicalInfo } from '../../replication/logical/logicalctl.ts';
import { ReplicationSlotInitialize } from '../../replication/slot.ts';
import { am_db_walsender, am_walsender, max_wal_senders } from '../../replication/walsender.ts';
import { pgaio_init_backend } from '../../storage/aio/aio_init.ts';
import { InitBufferManagerAccess } from '../../storage/buffer/bufmgr.ts';
import { InitFileAccess, InitTemporaryFileAccess } from '../../storage/file/fd.ts';
import { before_shmem_exit } from '../../storage/ipc/ipc.ts';
import { SetLatch } from '../../storage/ipc/latch.ts';
import { CountDBConnections } from '../../storage/ipc/procarray.ts';
import { ProcSignalInit } from '../../storage/ipc/procsignal.ts';
import { SharedInvalBackendInit } from '../../storage/ipc/sinvaladt.ts';
import { LockSharedObject } from '../../storage/lmgr/lmgr.ts';
import { InitLockManagerAccess, LockReleaseAll, max_locks_per_xact, set_FastPathLockGroupsPerBackend } from '../../storage/lmgr/lock.ts';
import { CheckDeadLockAlert, HaveNFreeProcs, InitProcessPhase2, MyProc } from '../../storage/lmgr/proc.ts';
import { smgrinit } from '../../storage/smgr/smgr.ts';
import { InitSync } from '../../storage/sync/sync.ts';
import { conn_timing, log_connections } from '../../tcop/backend_startup.ts';
import { PostAuthDelay, process_postgres_switches } from '../../tcop/postgres.ts';
import { pgstat_beinit, pgstat_bestart_final, pgstat_bestart_initial, pgstat_bestart_security } from '../activity/backend_status.ts';
import { pgstat_before_server_shutdown, pgstat_initialize } from '../activity/pgstat.ts';
import { has_privs_of_role, initialize_acl } from '../adt/acl.ts';
import { namestrcmp } from '../adt/name.ts';
import { get_collation_actual_version, init_database_collation, pg_perm_setlocale } from '../adt/pg_locale.ts';
import { quote_identifier } from '../adt/ruleutils.ts';
import { GetCurrentTimestamp } from '../adt/timestamp.ts';
import { text_to_cstring } from '../adt/varlena.ts';
import { InitPlanCache } from '../cache/plancache.ts';
import { RelationCacheInitialize, RelationCacheInitializePhase2, RelationCacheInitializePhase3, criticalSharedRelcachesBuilt } from '../cache/relcache.ts';
import { InitCatalogCache, ReleaseSysCache, SearchSysCache1, SysCacheGetAttr, SysCacheGetAttrNotNull } from '../cache/syscache.ts';
import { DebugFileOpen, errcode, errcode_for_file_access, errdetail, errhint, errmsg, errmsg_internal } from '../error/elog.ts';
import { IsBinaryUpgrade, IsUnderPostmaster, MaxBackends, MaxConnections, MyCancelKey, MyCancelKeyLength, MyDatabaseId, MyDatabaseTableSpace, MyLatch, MyProcPid, MyProcPort, max_worker_processes, set_CheckClientConnectionPending, set_IdleInTransactionSessionTimeoutPending, set_IdleSessionTimeoutPending, set_IdleStatsUpdateTimeoutPending, set_InterruptPending, set_MaxBackends, set_MyDatabaseHasLoginEventTriggers, set_MyDatabaseId, set_MyDatabaseTableSpace, set_TransactionTimeoutPending } from './globals.ts';
import { GetSessionUserId, GetUserId, InitializeSessionUserId, InitializeSessionUserIdStandalone, InitializeSystemUser, Mode, MyBackendType, MyClientConnectionInfo, SetDatabasePath, ValidatePgVersion, has_rolreplication, process_session_preload_libraries } from './miscinit.ts';
import { GetDatabaseEncodingName, InitializeClientEncoding, SetDatabaseEncoding } from '../mb/mbutils.ts';
import { SetConfigOption } from '../misc/guc.ts';
import { HbaFileName } from '../misc/guc_tables.ts';
import { InjectionPointRun } from '../misc/injection_point.ts';
import { superuser } from '../misc/superuser.ts';
import { RegisterTimeout, disable_timeout, enable_timeout_after } from '../misc/timeout.ts';
import { PostmasterContext, TopMemoryContext, pstrdup, set_PostmasterContext } from '../mmgr/mcxt.ts';
import { EnablePortalManager } from '../mmgr/portalmem.ts';
import { CreateAuxProcessResourceOwner, ReleaseAuxProcessResources, set_CurrentResourceOwner } from '../resowner/resowner.ts';
import { GetCatalogSnapshot, InvalidateCatalogSnapshot, RegisterSnapshot, UnregisterSnapshot } from '../time/snapmgr.ts';
import { GetDatabasePath } from '../../../common/relpath.ts';
import { appendStringInfo, appendStringInfoChar, initStringInfo, resetStringInfo } from '../../../common/stringinfo.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { ForwardScanDirection } from '../../../include/access/sdir.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../../include/access/stratnum.ts';
import { table_endscan } from '../../../include/access/tableam.inline.ts';
import { XACT_READ_COMMITTED } from '../../../include/access/xact.ts';
import { AuthIdRelationId, ROLE_PG_USE_RESERVED_CONNECTIONS } from '../../../include/catalog/pg_authid_d.ts';
import { COLLPROVIDER_LIBC } from '../../../include/catalog/pg_collation_d.ts';
import { FormData_pg_database } from '../../../include/catalog/pg_database.ts';
import { Anum_pg_database_datcollate, Anum_pg_database_datcollversion, Anum_pg_database_datctype, Anum_pg_database_datlocale, Anum_pg_database_datname, Anum_pg_database_oid, DatabaseNameIndexId, DatabaseOidIndexId, DatabaseRelationId, Template1DbOid } from '../../../include/catalog/pg_database_d.ts';
import { DbRoleSettingRelationId } from '../../../include/catalog/pg_db_role_setting_d.ts';
import { DEFAULTTABLESPACE_OID } from '../../../include/catalog/pg_tablespace_d.ts';
import { DATABASEOID } from '../../../include/catalog/syscache_ids.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { B_AUTOVAC_LAUNCHER, B_AUTOVAC_WORKER, B_BACKEND, B_BG_WORKER, B_SLOTSYNC_WORKER, BootstrapProcessing, INIT_PG_LOAD_SESSION_LIBS, INIT_PG_OVERRIDE_ALLOW_CONNS, INIT_PG_OVERRIDE_ROLE_LOGIN } from '../../../include/miscadmin.ts';
import { ACL_CONNECT } from '../../../include/nodes/parsenodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_head, lnext } from '../../../include/nodes/pg_list.inline.ts';
import { pg_nextpower2_32 } from '../../../include/port/pg_bitutils.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { AccessShareLock, RowExclusiveLock } from '../../../include/storage/lockdefs.ts';
import { USER_LOCKMETHOD } from '../../../include/storage/locktag.ts';
import { NUM_SPECIAL_WORKER_PROCS } from '../../../include/storage/proc.ts';
import { MAX_BACKENDS } from '../../../include/storage/procnumber.ts';
import { ENOENT, F_OK, LC_COLLATE, LC_CTYPE, SIGINT, SIGTERM, _ISspace } from '../../../include/system.ts';
import { LOG_CONNECTION_AUTHORIZATION } from '../../../include/tcop/backend_startup.ts';
import { ACLCHECK_OK } from '../../../include/utils/acl.ts';
import { F_NAMEEQ, F_OIDEQ } from '../../../include/utils/fmgroids.ts';
import { PGC_BACKEND, PGC_INTERNAL, PGC_SU_BACKEND, PGC_S_CLIENT, PGC_S_DATABASE, PGC_S_DATABASE_USER, PGC_S_DYNAMIC_DEFAULT, PGC_S_GLOBAL, PGC_S_USER } from '../../../include/utils/guc.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { set_ps_display } from '../../../include/utils/ps_status.inline.ts';
import { CLIENT_CONNECTION_CHECK_TIMEOUT, DEADLOCK_TIMEOUT, IDLE_IN_TRANSACTION_SESSION_TIMEOUT, IDLE_SESSION_TIMEOUT, IDLE_STATS_UPDATE_TIMEOUT, LOCK_TIMEOUT, STATEMENT_TIMEOUT, TRANSACTION_TIMEOUT } from '../../../include/utils/timeout.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocArray, elemAt, firstOf, intPtr, memOf, newArray, newBytes, offOf } from '../../../runtime/c.ts';
import { CStringGetDatum, DatumGetPointer, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { access } from '../../../runtime/io.ts';
import { __ctype_b_loc, errno, strcmp, strcpy, strlcpy, strlen } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import { kill, pg_usleep } from '../../../runtime/process.ts';
import { testing } from '../../../runtime/testing.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { SysScanDescData, TableScanDescData } from '../../../include/access/relscan.ts';
import type { Port } from '../../../include/libpq/libpq-be.ts';
import type { ConnectionWarningFilter } from '../../../include/miscadmin.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { GucContext } from '../../../include/utils/guc.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { SnapshotData } from '../../../include/utils/snapshot.ts';

export class ConnectionWarning extends Struct {
  message: Ptr = null;
  detail: Ptr = null;
  filter: ConnectionWarningFilter = null;
  $copy(s: any): void { this.message = s.message; this.detail = s.detail; this.filter = s.filter; }
  $clear(): void { this.message = null; this.detail = null; this.filter = null; }
  static at(p: ConnectionWarning, i: number): ConnectionWarning { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["message", 0, "ptr", 0], ["detail", 8, "ptr", 0], ["filter", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'postinit.c';

// has this backend called EmitConnectionWarnings()?
export let ConnectionWarningsEmitted: boolean = false;
export function set_ConnectionWarningsEmitted(v: boolean): boolean { return (ConnectionWarningsEmitted = v); }

// warnings to send via EmitConnectionWarnings()
export let ConnectionWarnings: List = null;
export function set_ConnectionWarnings(v: List): List { return (ConnectionWarnings = v); }

// InitPostgres support

/**
 * GetDatabaseTuple -- fetch the pg_database row for a database
 *
 * This is used during backend startup when we don't yet have any access to
 * system catalogs in general.  In the worst case, we can seqscan pg_database
 * using nothing but the hard-wired descriptor that relcache.c creates for
 * pg_database.  In more typical cases, relcache.c was able to load
 * descriptors for both pg_database and its indexes from the shared relcache
 * cache file, and so we can do an indexscan.  criticalSharedRelcachesBuilt
 * tells whether we got the cached descriptors.
 */
export function GetDatabaseTuple(dbname: Ptr): HeapTupleData {
  let tuple: HeapTupleData = null;
  let relation: RelationData = null;
  let scan: SysScanDescData = null;
  const key = allocArray(ScanKeyData, 1);
  // form a scan key
  ScanKeyInit(key[0], Anum_pg_database_datname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(dbname));
  // Open pg_database and fetch a tuple.  Force heap scan if we haven't yet
  // built the critical shared relcache entries (i.e., we're starting up
  // without a shared relcache cache file).
  relation = table_open(DatabaseRelationId, AccessShareLock);
  scan = systable_beginscan(relation, DatabaseNameIndexId, criticalSharedRelcachesBuilt, null, 1, firstOf(key));
  tuple = systable_getnext(scan);
  // Must copy tuple before releasing buffer
  if (tuple !== null) {
    tuple = heap_copytuple(tuple);
  }
  // all done
  systable_endscan(scan);
  table_close(relation, AccessShareLock);
  return tuple;
}

/** GetDatabaseTupleByOid -- as above, but search by database OID */
export function GetDatabaseTupleByOid(dboid: Oid): HeapTupleData {
  let tuple: HeapTupleData = null;
  let relation: RelationData = null;
  let scan: SysScanDescData = null;
  const key = allocArray(ScanKeyData, 1);
  // form a scan key
  ScanKeyInit(key[0], Anum_pg_database_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(dboid));
  // Open pg_database and fetch a tuple.  Force heap scan if we haven't yet
  // built the critical shared relcache entries (i.e., we're starting up
  // without a shared relcache cache file).
  relation = table_open(DatabaseRelationId, AccessShareLock);
  scan = systable_beginscan(relation, DatabaseOidIndexId, criticalSharedRelcachesBuilt, null, 1, firstOf(key));
  tuple = systable_getnext(scan);
  // Must copy tuple before releasing buffer
  if (tuple !== null) {
    tuple = heap_copytuple(tuple);
  }
  // all done
  systable_endscan(scan);
  table_close(relation, AccessShareLock);
  return tuple;
}

/**
 * PerformAuthentication -- authenticate a remote client
 *
 * returns: nothing.  Will not return at all if there's any failure.
 */
export function PerformAuthentication(port: Port): void {
  // This should be set already, but let's make sure
  set_ClientAuthInProgress(true); // limit visibility of log messages
  // In EXEC_BACKEND case, we didn't inherit the contents of pg_hba.conf
  // etcetera from the postmaster, and have to load them ourselves.
  //
  // FIXME: [fork/exec] Ugh.  Is there a way around this overhead?
  // load_hba() and load_ident() want to work within the PostmasterContext,
  // so create that if it doesn't exist (which it won't).  We'll delete it
  // again later, in PostgresMain.
  if (PostmasterContext === null) {
    set_PostmasterContext(AllocSetContextCreateInternal(TopMemoryContext, $("Postmaster"), 0, 8192, 8388608));
  }
  if (!load_hba()) {
    // It makes no sense to continue if we fail to load the HBA file,
    // since there is no way to connect to the database in this case.
    throw ereport(22, $c, 238, 'PerformAuthentication')(errmsg("could not load %s", HbaFileName));
    // translator: %s is a configuration file
  }
  if (!load_ident()) {
    // It is ok to continue if we fail to load the IDENT file, although it
    // means that you cannot log in using any of the authentication
    // methods that need a user name mapping. load_ident() already logged
    // the details of error to the log.
  }
  // Capture authentication start time for logging
  conn_timing.auth_start = GetCurrentTimestamp();
  // Set up a timeout in case a buggy or malicious client fails to respond
  // during authentication.  Since we're inside a transaction and might do
  // database access, we have to use the statement_timeout infrastructure.
  enable_timeout_after(STATEMENT_TIMEOUT, AuthenticationTimeout * 1000);
  // Now perform authentication exchange.
  set_ps_display($("authentication"));
  ClientAuthentication(port); // might not return, if failure
  // Done with authentication.  Disable the timeout, and log if needed.
  disable_timeout(STATEMENT_TIMEOUT, false);
  // Capture authentication end time for logging
  conn_timing.auth_end = GetCurrentTimestamp();
  if (log_connections & LOG_CONNECTION_AUTHORIZATION) {
    const logmsg = new StringInfoData();
    initStringInfo(logmsg);
    if (am_walsender) {
      appendStringInfo(logmsg, "replication connection authorized: user=%s", port.user_name);
    } else {
      appendStringInfo(logmsg, "connection authorized: user=%s", port.user_name);
    }
    if (!am_walsender) {
      appendStringInfo(logmsg, " database=%s", port.database_name);
    }
    if (port.application_name !== null) {
      appendStringInfo(logmsg, " application_name=%s", port.application_name);
    }
    if (port.ssl_in_use) {
      appendStringInfo(logmsg, " SSL enabled (protocol=%s, cipher=%s, bits=%d)", be_tls_get_version(port), be_tls_get_cipher(port), be_tls_get_cipher_bits(port));
    }
    ereport(15, $c, 324, 'PerformAuthentication')?.(errmsg_internal("%s", logmsg.data));
    pfree(logmsg.data);
  }
  set_ps_display($("startup"));
  set_ClientAuthInProgress(false); // client_min_messages is active now
}

/** CheckMyDatabase -- fetch information from the pg_database entry for our DB */
export function CheckMyDatabase(name: Ptr, am_superuser: boolean, override_allow_connections: boolean): void {
  let tup: HeapTupleData = null;
  let dbform: FormData_pg_database = null;
  let datum: Datum = 0;
  const isnull = [false];
  let collate: Ptr = null;
  let ctype: Ptr = null;
  // Fetch our pg_database row normally, via syscache
  tup = SearchSysCache1(DATABASEOID, ObjectIdGetDatum(MyDatabaseId));
  if (tup === null) {
    throw elog(21, $c, 350, 'CheckMyDatabase')("cache lookup failed for database %u", MyDatabaseId);
  }
  dbform = FormData_pg_database.of(GETSTRUCT(tup));
  // This recheck is strictly paranoia
  if (strcmp(name, dbform.datname.data) !== 0) {
    throw ereport(22, $c, 355, 'CheckMyDatabase')(errcode(1283), errmsg("database \"%s\" has disappeared from pg_database", name), errdetail("Database OID %u now seems to belong to \"%s\".", MyDatabaseId, dbform.datname.data));
  }
  // Check permissions to connect to the database.
  //
  // These checks are not enforced when in standalone mode, so that there is
  // a way to recover from disabling all access to all databases, for
  // example "UPDATE pg_database SET datallowconn = false;".
  if (IsUnderPostmaster) {
    // Check that the database is currently allowing connections.
    // (Background processes can override this test and the next one by
    // setting override_allow_connections.)
    if (!dbform.datallowconn && !override_allow_connections) {
      throw ereport(22, $c, 377, 'CheckMyDatabase')(errcode(325), errmsg("database \"%s\" is not currently accepting connections", name));
    }
    // Check privilege to connect to the database.  (The am_superuser test
    // is redundant, but since we have the flag, might as well check it
    // and save a few cycles.)
    if (!am_superuser && !override_allow_connections && object_aclcheck(DatabaseRelationId, MyDatabaseId, GetUserId(), 2048n) !== ACLCHECK_OK) {
      throw ereport(22, $c, 390, 'CheckMyDatabase')(errcode(16797828), errmsg("permission denied for database \"%s\"", name), errdetail("User does not have CONNECT privilege."));
    }
    // Check connection limit for this database.  We enforce the limit
    // only for regular backends, since other process types have their own
    // PGPROC pools.
    //
    // There is a race condition here --- we create our PGPROC before
    // checking for other PGPROCs.  If two backends did this at about the
    // same time, they might both think they were over the limit, while
    // ideally one should succeed and one fail.  Getting that to work
    // exactly seems more trouble than it is worth, however; instead we
    // just document that the connection limit is approximate.
    if (dbform.datconnlimit >= 0 && MyBackendType === B_BACKEND && !am_superuser && CountDBConnections(MyDatabaseId) > dbform.datconnlimit) {
      throw ereport(22, $c, 411, 'CheckMyDatabase')(errcode(12485), errmsg("too many connections for database \"%s\"", name));
    }
  }
  // OK, we're golden.  Next to-do item is to save the encoding info out of
  // the pg_database tuple.
  SetDatabaseEncoding(dbform.encoding);
  // Record it as a GUC internal option, too
  SetConfigOption($("server_encoding"), GetDatabaseEncodingName(), PGC_INTERNAL, PGC_S_DYNAMIC_DEFAULT);
  // If we have no other source of client_encoding, use server encoding
  SetConfigOption($("client_encoding"), GetDatabaseEncodingName(), PGC_BACKEND, PGC_S_DYNAMIC_DEFAULT);
  // assign locale variables
  datum = SysCacheGetAttrNotNull(DATABASEOID, tup, Anum_pg_database_datcollate);
  collate = text_to_cstring(DatumGetPointer(datum));
  datum = SysCacheGetAttrNotNull(DATABASEOID, tup, Anum_pg_database_datctype);
  ctype = text_to_cstring(DatumGetPointer(datum));
  if (pg_perm_setlocale(LC_COLLATE, collate) === null) {
    throw ereport(22, $c, 436, 'CheckMyDatabase')(errmsg("database locale is incompatible with operating system"), errdetail("The database was initialized with LC_COLLATE \"%s\",  which is not recognized by setlocale().", collate), errhint("Recreate the database with another locale or install the missing locale."));
  }
  if (pg_perm_setlocale(LC_CTYPE, ctype) === null) {
    throw ereport(22, $c, 443, 'CheckMyDatabase')(errmsg("database locale is incompatible with operating system"), errdetail("The database was initialized with LC_CTYPE \"%s\",  which is not recognized by setlocale().", ctype), errhint("Recreate the database with another locale or install the missing locale."));
  }
  init_database_collation();
  // Check collation version.  See similar code in
  // pg_newlocale_from_collation().  Note that here we warn instead of error
  // in any case, so that we don't prevent connecting.
  datum = SysCacheGetAttr(DATABASEOID, tup, Anum_pg_database_datcollversion, isnull);
  if (!isnull[0]) {
    let actual_versionstr: Ptr = null;
    let collversionstr: Ptr = null;
    let locale: Ptr = null;
    collversionstr = text_to_cstring(DatumGetPointer(datum));
    if (dbform.datlocprovider === COLLPROVIDER_LIBC) {
      locale = collate;
    } else {
      datum = SysCacheGetAttrNotNull(DATABASEOID, tup, Anum_pg_database_datlocale);
      locale = text_to_cstring(DatumGetPointer(datum));
    }
    actual_versionstr = get_collation_actual_version(dbform.datlocprovider, locale);
    if (actual_versionstr === null) {
      // should not happen
      elog(19, $c, 477, 'CheckMyDatabase')?.("database \"%s\" has no actual collation version, but a version was recorded", name);
    } else if (strcmp(actual_versionstr, collversionstr) !== 0) {
      ereport(19, $c, 481, 'CheckMyDatabase')?.(errmsg("database \"%s\" has a collation version mismatch", name), errdetail("The database was created using collation version %s, but the operating system provides version %s.", collversionstr, actual_versionstr), errhint("Rebuild all objects in this database that use the default collation and run ALTER DATABASE %s REFRESH COLLATION VERSION, or build PostgreSQL with the right library version.", quote_identifier(name)));
    }
  }
  ReleaseSysCache(tup);
}

/**
 * pg_split_opts -- split a string of options and append it to an argv array
 *
 * The caller is responsible for ensuring the argv array is large enough.  The
 * maximum possible number of arguments added by this routine is
 * (strlen(optstr) + 1) / 2.
 *
 * Because some option values can contain spaces we allow escaping using
 * backslashes, with \\ representing a literal backslash.
 */
export function pg_split_opts(argv: Arr<Ptr>, argcp: Arr<number>, optstr_in: Ptr): void {
  let optstr$ = memOf(optstr_in), optstr = offOf(optstr_in);
  const s = new StringInfoData();
  initStringInfo(s);
  while (optstr$.i8[optstr]) {
    let last_was_escape: boolean = false;
    resetStringInfo(s);
    // skip over leading space
    while (__ctype_b_loc()[0][optstr$.i8[optstr] & 0xff] & _ISspace) {
      optstr++;
    }
    if (optstr$.i8[optstr] === 0 /* \x0 */) {
      break;
    }
    // Parse a single option, stopping at the first space, unless it's
    // escaped.
    while (optstr$.i8[optstr]) {
      if ((__ctype_b_loc()[0][optstr$.i8[optstr] & 0xff] & _ISspace) !== 0 && !last_was_escape) {
        break;
      }
      if (!last_was_escape && optstr$.i8[optstr] === 92 /* '\' */) {
        last_was_escape = true;
      } else {
        last_was_escape = false;
        appendStringInfoChar(s, optstr$.i8[optstr]);
      }
      optstr++;
    }
    // now store the option in the next argv[] position
    argv[argcp[0]++] = pstrdup(s.data);
  }
  pfree(s.data);
}

/**
 * Initialize MaxBackends value from config options.
 *
 * This must be called after modules have had the chance to alter GUCs in
 * shared_preload_libraries and before shared memory size is determined.
 *
 * Note that in EXEC_BACKEND environment, the value is passed down from
 * postmaster to subprocesses via BackendParameters in SubPostmasterMain; only
 * postmaster itself and processes not under postmaster control should call
 * this.
 */
export function InitializeMaxBackends(): void {
  // Note that this does not include "auxiliary" processes
  set_MaxBackends(MaxConnections + autovacuum_worker_slots + max_worker_processes + max_wal_senders + NUM_SPECIAL_WORKER_PROCS);
  if (MaxBackends >>> 0 > MAX_BACKENDS) {
    throw ereport(21, $c, 575, 'InitializeMaxBackends')(errcode(50856066), errmsg("too many server processes configured"), errdetail("\"max_connections\" (%d) plus \"autovacuum_worker_slots\" (%d) plus \"max_worker_processes\" (%d) plus \"max_wal_senders\" (%d) must be less than %d.", MaxConnections, autovacuum_worker_slots, max_worker_processes, max_wal_senders, 262142));
  }
}

/**
 * Initialize the number of fast-path lock slots in PGPROC.
 *
 * This must be called after modules have had the chance to alter GUCs in
 * shared_preload_libraries and before shared memory size is determined.
 */
export function InitializeFastPathLocks(): void {
  // Should be initialized only once.
  // Based on the max_locks_per_transaction GUC, as that's a good indicator
  // of the expected number of locks, figure out the value for
  // FastPathLockGroupsPerBackend.  This must be a power-of-two.  We cap the
  // value at FP_LOCK_GROUPS_PER_BACKEND_MAX and insist the value is at
  // least 1.
  //
  // The default max_locks_per_transaction = 128 means 8 groups by default.
  set_FastPathLockGroupsPerBackend((((pg_nextpower2_32(max_locks_per_xact >>> 0) / 16) >>> 0 < 1024 ? (pg_nextpower2_32(max_locks_per_xact >>> 0) / 16) >>> 0 : 1024) > 1 ? (pg_nextpower2_32(max_locks_per_xact >>> 0) / 16) >>> 0 < 1024 ? (pg_nextpower2_32(max_locks_per_xact >>> 0) / 16) >>> 0 : 1024 : 1) | 0);
  // Validate we did get a power-of-two
}

/**
 * Early initialization of a backend (either standalone or under postmaster).
 * This happens even before InitPostgres.
 *
 * This is separate from InitPostgres because it is also called by auxiliary
 * processes, such as the background writer process, which may not call
 * InitPostgres at all.
 */
export function BaseInit(): void {
  // Initialize our input/output/debugging file descriptors.
  DebugFileOpen();
  // Initialize file access. Done early so other subsystems can access
  // files.
  InitFileAccess();
  // Initialize statistics reporting. This needs to happen early to ensure
  // that pgstat's shutdown callback runs after the shutdown callbacks of
  // all subsystems that can produce stats (like e.g. transaction commits
  // can).
  pgstat_initialize();
  // Initialize AIO before infrastructure that might need to actually
  // execute AIO.
  pgaio_init_backend();
  // Do local initialization of storage and buffer managers
  InitSync();
  smgrinit();
  InitBufferManagerAccess();
  // Initialize temporary file access after pgstat, so that the temporary
  // file shutdown hook can report temporary file statistics.
  InitTemporaryFileAccess();
  // Initialize local buffers for WAL record construction, in case we ever
  // try to insert XLOG.
  InitXLogInsert();
  // Initialize lock manager's local structs
  InitLockManagerAccess();
  // Initialize replication slots after pgstat. The exit hook might need to
  // drop ephemeral slots, which in turn triggers stats reporting.
  ReplicationSlotInitialize();
}

/**
 * InitPostgres
 *   Initialize POSTGRES.
 *
 * Parameters:
 * in_dbname, dboid: specify database to connect to, as described below
 * username, useroid: specify role to connect as, as described below
 * flags:
 *   - INIT_PG_LOAD_SESSION_LIBS to honor [session|local]_preload_libraries.
 *   - INIT_PG_OVERRIDE_ALLOW_CONNS to connect despite !datallowconn.
 *   - INIT_PG_OVERRIDE_ROLE_LOGIN to connect despite !rolcanlogin.
 * out_dbname: optional output parameter, see below; pass NULL if not used
 *
 * The database can be specified by name, using the in_dbname parameter, or by
 * OID, using the dboid parameter.  Specify NULL or InvalidOid respectively
 * for the unused parameter.  If dboid is provided, the actual database
 * name can be returned to the caller in out_dbname.  If out_dbname isn't
 * NULL, it must point to a buffer of size NAMEDATALEN.
 *
 * Similarly, the role can be passed by name, using the username parameter,
 * or by OID using the useroid parameter.
 *
 * In bootstrap mode the database and username parameters are NULL/InvalidOid.
 * The autovacuum launcher process doesn't specify these parameters either,
 * because it only goes far enough to be able to read pg_database; it doesn't
 * connect to any particular database.  An autovacuum worker specifies a
 * database but not a username; conversely, a physical walsender specifies
 * username but not database.
 *
 * By convention, INIT_PG_LOAD_SESSION_LIBS should be passed in "flags" in
 * "interactive" sessions (including standalone backends), but not in
 * background processes such as autovacuum.  Note in particular that it
 * shouldn't be true in parallel worker processes; those have another
 * mechanism for replicating their leader's set of loaded libraries.
 *
 * We expect that InitProcess() was already called, so we already have a
 * PGPROC struct ... but it's not completely filled in yet.
 *
 * Note:
 *   Be very careful with the order of calls in the InitPostgres function.
 */
export function InitPostgres(in_dbname: Ptr, dboid: Oid, username: Ptr, useroid: Oid, flags: number, out_dbname: Ptr): void {
  const bootstrap: boolean = Mode === BootstrapProcessing;
  let am_superuser: boolean = false;
  let fullpath: Ptr = null;
  const nfree = [0];
  elog(12, $c, 734, 'InitPostgres')?.("InitPostgres");
  // Add my PGPROC struct to the ProcArray.
  //
  // Once I have done this, I am visible to other backends!
  InitProcessPhase2();
  // Initialize status reporting
  pgstat_beinit();
  // And initialize an entry in the PgBackendStatus array.  That way, if
  // LWLocks or third-party authentication should happen to hang, it is
  // possible to retrieve some information about what is going on.
  if (!bootstrap) {
    pgstat_bestart_initial();
    if (testing) {
      InjectionPointRun($("init-pre-auth"), null);
    }
  }
  // Initialize my entry in the shared-invalidation manager's array of
  // per-backend data.
  SharedInvalBackendInit(false);
  ProcSignalInit(MyCancelKey, MyCancelKeyLength);
  // Also set up timeout handlers needed for backend operation.  We need
  // these in every case except bootstrap.
  if (!bootstrap) {
    RegisterTimeout(DEADLOCK_TIMEOUT, CheckDeadLockAlert);
    RegisterTimeout(STATEMENT_TIMEOUT, StatementTimeoutHandler);
    RegisterTimeout(LOCK_TIMEOUT, LockTimeoutHandler);
    RegisterTimeout(IDLE_IN_TRANSACTION_SESSION_TIMEOUT, IdleInTransactionSessionTimeoutHandler);
    RegisterTimeout(TRANSACTION_TIMEOUT, TransactionTimeoutHandler);
    RegisterTimeout(IDLE_SESSION_TIMEOUT, IdleSessionTimeoutHandler);
    RegisterTimeout(CLIENT_CONNECTION_CHECK_TIMEOUT, ClientCheckTimeoutHandler);
    RegisterTimeout(IDLE_STATS_UPDATE_TIMEOUT, IdleStatsUpdateTimeoutHandler);
  }
  // If this is either a bootstrap process or a standalone backend, start up
  // the XLOG machinery, and register to have it closed down at exit. In
  // other cases, the startup process is responsible for starting up the
  // XLOG machinery, and the checkpointer for closing it down.
  if (!IsUnderPostmaster) {
    // We don't yet have an aux-process resource owner, but StartupXLOG
    // and ShutdownXLOG will need one.  Hence, create said resource owner
    // (and register a callback to clean it up after ShutdownXLOG runs).
    CreateAuxProcessResourceOwner();
    StartupXLOG();
    // Release (and warn about) any buffer pins leaked in StartupXLOG
    ReleaseAuxProcessResources(true);
    // Reset CurrentResourceOwner to nothing for the moment
    set_CurrentResourceOwner(null);
    // Use before_shmem_exit() so that ShutdownXLOG() can rely on DSM
    // segments etc to work (which in turn is required for pgstats).
    before_shmem_exit(pgstat_before_server_shutdown, 0);
    before_shmem_exit(ShutdownXLOG, 0);
  }
  // Initialize the process-local logical info WAL logging state.
  //
  // This must be called after ProcSignalInit() so that the process can
  // participate in procsignal-based barriers that update this state.
  // Furthermore, in !IsUnderPostmaster cases, this must occur after
  // StartupXLOG() where the shared state is first established.
  InitializeProcessXLogLogicalInfo();
  // Initialize the relation cache and the system catalog caches.  Note that
  // no catalog access happens here; we only set up the hashtable structure.
  // We must do this before starting a transaction because transaction abort
  // would try to touch these hashtables.
  RelationCacheInitialize();
  InitCatalogCache();
  InitPlanCache();
  // Initialize portal manager
  EnablePortalManager();
  // Load relcache entries for the shared system catalogs.  This must create
  // at least entries for pg_database and catalogs used for authentication.
  RelationCacheInitializePhase2();
  // Set up process-exit callback to do pre-shutdown cleanup.  This is one
  // of the first before_shmem_exit callbacks we register; thus, this will
  // be one of the last things we do before low-level modules like the
  // buffer manager begin to close down.  We need to have this in place
  // before we begin our first transaction --- if we fail during the
  // initialization transaction, as is entirely possible, we need the
  // AbortTransaction call to clean up.
  before_shmem_exit(ShutdownPostgres, 0);
  // The autovacuum launcher is done here
  if (MyBackendType === B_AUTOVAC_LAUNCHER) {
    // fill in the remainder of this entry in the PgBackendStatus array
    pgstat_bestart_final();
    return;
  }
  // Start a new transaction here before first access to db.
  if (!bootstrap) {
    // statement_timestamp must be set for timeouts to work correctly
    SetCurrentStatementStartTimestamp();
    StartTransactionCommand();
    // transaction_isolation will have been set to the default by the
    // above.  If the default is "serializable", and we are in hot
    // standby, we will fail if we don't change it to something lower.
    // Fortunately, "read committed" is plenty good enough.
    set_XactIsoLevel(XACT_READ_COMMITTED);
  }
  // Perform client authentication if necessary, then figure out our
  // postgres user ID, and see if we are a superuser.
  //
  // In standalone mode, autovacuum worker processes and slot sync worker
  // process, we use a fixed ID, otherwise we figure it out from the
  // authenticated user name.
  if (bootstrap || MyBackendType === B_AUTOVAC_WORKER || MyBackendType === B_SLOTSYNC_WORKER) {
    InitializeSessionUserIdStandalone();
    am_superuser = true;
  } else if (!IsUnderPostmaster) {
    InitializeSessionUserIdStandalone();
    am_superuser = true;
    if (!ThereIsAtLeastOneRole()) {
      ereport(19, $c, 897, 'InitPostgres')?.(errcode(67137668), errmsg("no roles are defined in this database system"), errhint("You should immediately run CREATE USER \"%s\" SUPERUSER;.", username !== null ? username : $("postgres")));
    }
  } else if (MyBackendType === B_BG_WORKER) {
    if (username === null && useroid === 0) {
      InitializeSessionUserIdStandalone();
      am_superuser = true;
    } else {
      InitializeSessionUserId(username, useroid, (flags & INIT_PG_OVERRIDE_ROLE_LOGIN) !== 0);
      am_superuser = superuser();
    }
  } else {
    // normal multiuser case
    PerformAuthentication(MyProcPort);
    InitializeSessionUserId(username, useroid, false);
    // ensure that auth_method is actually valid, aka authn_id is not NULL
    if (MyClientConnectionInfo.authn_id) {
      InitializeSystemUser(MyClientConnectionInfo.authn_id, hba_authname(MyClientConnectionInfo.auth_method));
    }
    am_superuser = superuser();
  }
  // Report any SSL/GSS details for the session.
  if (MyProcPort !== null) {
    pgstat_bestart_security();
  }
  // Binary upgrades only allowed super-user connections
  if (IsBinaryUpgrade && !am_superuser) {
    throw ereport(22, $c, 943, 'InitPostgres')(errcode(16797828), errmsg("must be superuser to connect in binary upgrade mode"));
  }
  // The last few regular connection slots are reserved for superusers and
  // roles with privileges of pg_use_reserved_connections.  We do not apply
  // these limits to background processes, since they all have their own
  // pools of PGPROC slots.
  //
  // Note: At this point, the new backend has already claimed a proc struct,
  // so we must check whether the number of free slots is strictly less than
  // the reserved connection limits.
  if (MyBackendType === B_BACKEND && !am_superuser && SuperuserReservedConnections + ReservedConnections > 0 && !HaveNFreeProcs(SuperuserReservedConnections + ReservedConnections, nfree)) {
    if (nfree[0] < SuperuserReservedConnections) {
      throw ereport(22, $c, 963, 'InitPostgres')(errcode(12485), errmsg("remaining connection slots are reserved for roles with the %s attribute", "SUPERUSER"));
    }
    if (!has_privs_of_role(GetUserId(), ROLE_PG_USE_RESERVED_CONNECTIONS)) {
      throw ereport(22, $c, 969, 'InitPostgres')(errcode(12485), errmsg("remaining connection slots are reserved for roles with privileges of the \"%s\" role", "pg_use_reserved_connections"));
    }
  }
  // Check replication permissions needed for walsender processes.
  if (am_walsender) {
    if (!has_rolreplication(GetUserId())) {
      throw ereport(22, $c, 981, 'InitPostgres')(errcode(16797828), errmsg("permission denied to start WAL sender"), errdetail("Only roles with the %s attribute may start a WAL sender process.", "REPLICATION"));
    }
  }
  // If this is a plain walsender only supporting physical replication, we
  // don't want to connect to any particular database. Just finish the
  // backend startup by processing any options from the startup packet, and
  // we're done.
  if (am_walsender && !am_db_walsender) {
    // process any options passed in the startup packet
    if (MyProcPort !== null) {
      process_startup_options(MyProcPort, am_superuser);
    }
    // Apply PostAuthDelay as soon as we've read all options
    if (PostAuthDelay > 0) {
      pg_usleep(PostAuthDelay * 1000000);
    }
    // initialize client encoding
    InitializeClientEncoding();
    // fill in the remainder of this entry in the PgBackendStatus array
    pgstat_bestart_final();
    // close the transaction we started above
    CommitTransactionCommand();
    // send any WARNINGs we've accumulated during initialization
    EmitConnectionWarnings();
    return;
  }
  // Set up the global variables holding database id and default tablespace.
  // But note we won't actually try to touch the database just yet.
  //
  // We take a shortcut in the bootstrap case, otherwise we have to look up
  // the db's entry in pg_database.
  if (bootstrap) {
    dboid = Template1DbOid;
    set_MyDatabaseTableSpace(DEFAULTTABLESPACE_OID);
  } else if (in_dbname !== null) {
    let tuple: HeapTupleData = null;
    let dbform: FormData_pg_database = null;
    tuple = GetDatabaseTuple(in_dbname);
    if (tuple === null) {
      throw ereport(22, $c, 1038, 'InitPostgres')(errcode(1283), errmsg("database \"%s\" does not exist", in_dbname));
    }
    dbform = FormData_pg_database.of(GETSTRUCT(tuple));
    dboid = dbform.oid;
  } else if (dboid === 0) {
    // If this is a background worker not bound to any particular
    // database, we're done now.  Everything that follows only makes sense
    // if we are bound to a specific database.  We do need to close the
    // transaction we started before returning.
    if (!bootstrap) {
      pgstat_bestart_final();
      CommitTransactionCommand();
    }
    return;
  }
  // Now, take a writer's lock on the database we are trying to connect to.
  // If there is a concurrently running DROP DATABASE on that database, this
  // will block us until it finishes (and has committed its update of
  // pg_database).
  //
  // Note that the lock is not held long, only until the end of this startup
  // transaction.  This is OK since we will advertise our use of the
  // database in the ProcArray before dropping the lock (in fact, that's the
  // next thing to do).  Anyone trying a DROP DATABASE after this point will
  // see us in the array once they have the lock.  Ordering is important for
  // this because we don't want to advertise ourselves as being in this
  // database until we have the lock; otherwise we create what amounts to a
  // deadlock with CountOtherDBBackends().
  //
  // Note: use of RowExclusiveLock here is reasonable because we envision
  // our session as being a concurrent writer of the database.  If we had a
  // way of declaring a session as being guaranteed-read-only, we could use
  // AccessShareLock for such sessions and thereby not conflict against
  // CREATE DATABASE.
  if (!bootstrap) {
    LockSharedObject(DatabaseRelationId, dboid, 0, RowExclusiveLock);
  }
  const dbname = newBytes(64);
  // Recheck pg_database to make sure the target database hasn't gone away.
  // If there was a concurrent DROP DATABASE, this ensures we will die
  // cleanly without creating a mess.
  if (!bootstrap) {
    let tuple: HeapTupleData = null;
    let datform: FormData_pg_database = null;
    tuple = GetDatabaseTupleByOid(dboid);
    if (tuple !== null) {
      datform = FormData_pg_database.of(GETSTRUCT(tuple));
    }
    if (tuple === null || in_dbname !== null && namestrcmp(datform.datname, in_dbname) !== 0) {
      if (in_dbname) {
        throw ereport(22, $c, 1102, 'InitPostgres')(errcode(1283), errmsg("database \"%s\" does not exist", in_dbname), errdetail("It seems to have just been dropped or renamed."));
      } else {
        throw ereport(22, $c, 1107, 'InitPostgres')(errcode(1283), errmsg("database %u does not exist", dboid));
      }
    }
    strlcpy(dbname, datform.datname.data, 64);
    if (database_is_invalid_form(datform)) {
      throw ereport(22, $c, 1116, 'InitPostgres')(errcode(325), errmsg("cannot connect to invalid database \"%s\"", dbname), errhint("Use DROP DATABASE to drop invalid databases."));
    }
    set_MyDatabaseTableSpace(datform.dattablespace);
    set_MyDatabaseHasLoginEventTriggers(datform.dathasloginevt);
    // pass the database name back to the caller
    if (out_dbname) {
      strcpy(out_dbname, dbname);
    }
  }
  // Now that we rechecked, we are certain to be connected to a database and
  // thus can set MyDatabaseId.
  //
  // It is important that MyDatabaseId only be set once we are sure that the
  // target database can no longer be concurrently dropped or renamed.  For
  // example, without this guarantee, pgstat_update_dbstats() could create
  // entries for databases that were just dropped in the pgstat shutdown
  // callback, which could confuse other code paths like the autovacuum
  // scheduler.
  set_MyDatabaseId(dboid);
  // Now we can mark our PGPROC entry with the database ID.
  //
  // We assume this is an atomic store so no lock is needed; though actually
  // things would work fine even if it weren't atomic.  Anyone searching the
  // ProcArray for this database's ID should hold the database lock, so they
  // would not be executing concurrently with this store.  A process looking
  // for another database's ID could in theory see a chance match if it read
  // a partially-updated databaseId value; but as long as all such searches
  // wait and retry, as in CountOtherDBBackends(), they will certainly see
  // the correct value on their next try.
  MyProc.databaseId = MyDatabaseId;
  // We established a catalog snapshot while reading pg_authid and/or
  // pg_database; but until we have set up MyDatabaseId, we won't react to
  // incoming sinval messages for unshared catalogs, so we won't realize it
  // if the snapshot has been invalidated.  Assume it's no good anymore.
  InvalidateCatalogSnapshot();
  // Now we should be able to access the database directory safely. Verify
  // it's there and looks reasonable.
  fullpath = GetDatabasePath(MyDatabaseId, MyDatabaseTableSpace);
  if (!bootstrap) {
    if (access(fullpath, F_OK) === -1) {
      if (errno === ENOENT) {
        throw ereport(22, $c, 1175, 'InitPostgres')(errcode(1283), errmsg("database \"%s\" does not exist", dbname), errdetail("The database subdirectory \"%s\" is missing.", fullpath));
      } else {
        throw ereport(22, $c, 1182, 'InitPostgres')(errcode_for_file_access(), errmsg("could not access directory \"%s\": %m", fullpath));
      }
    }
    ValidatePgVersion(fullpath);
  }
  SetDatabasePath(fullpath);
  pfree(fullpath);
  // It's now possible to do real access to the system catalogs.
  //
  // Load relcache entries for the system catalogs.  This must create at
  // least the minimum set of "nailed-in" cache entries.
  RelationCacheInitializePhase3();
  // set up ACL framework (so CheckMyDatabase can check permissions)
  initialize_acl();
  // Re-read the pg_database row for our database, check permissions and set
  // up database-specific GUC settings.  We can't do this until all the
  // database-access infrastructure is up.  (Also, it wants to know if the
  // user is a superuser, so the above stuff has to happen first.)
  if (!bootstrap) {
    CheckMyDatabase(dbname, am_superuser, (flags & INIT_PG_OVERRIDE_ALLOW_CONNS) !== 0);
  }
  // Now process any command-line switches and any additional GUC variable
  // settings passed in the startup packet.   We couldn't do this before
  // because we didn't know if client is a superuser.
  if (MyProcPort !== null) {
    process_startup_options(MyProcPort, am_superuser);
  }
  // Process pg_db_role_setting options
  process_settings(MyDatabaseId, GetSessionUserId());
  // Apply PostAuthDelay as soon as we've read all options
  if (PostAuthDelay > 0) {
    pg_usleep(PostAuthDelay * 1000000);
  }
  // Initialize various default states that can't be set up until we've
  // selected the active user and gotten the right GUC settings.
  // set default namespace search path
  InitializeSearchPath();
  // initialize client encoding
  InitializeClientEncoding();
  // Initialize this backend's session state.
  InitializeSession();
  // If this is an interactive session, load any libraries that should be
  // preloaded at backend start.  Since those are determined by GUCs, this
  // can't happen until GUC settings are complete, but we want it to happen
  // during the initial transaction in case anything that requires database
  // access needs to be done.
  if ((flags & INIT_PG_LOAD_SESSION_LIBS) !== 0) {
    process_session_preload_libraries();
  }
  // fill in the remainder of this entry in the PgBackendStatus array
  if (!bootstrap) {
    pgstat_bestart_final();
  }
  // close the transaction we started above
  if (!bootstrap) {
    CommitTransactionCommand();
  }
  // send any WARNINGs we've accumulated during initialization
  EmitConnectionWarnings();
}

/**
 * Process any command-line switches and any additional GUC variable
 * settings passed in the startup packet.
 */
export function process_startup_options(port: Port, am_superuser: boolean): void {
  let gucctx: GucContext = 0;
  let gucopts: ListCell = null;
  gucctx = (am_superuser ? PGC_SU_BACKEND : PGC_BACKEND) >>> 0;
  // First process any command-line switches that were included in the
  // startup packet, if we are in a regular backend.
  if (port.cmdline_options !== null) {
    // The maximum possible number of commandline arguments that could
    // come from port->cmdline_options is (strlen + 1) / 2; see
    // pg_split_opts().
    let av: Arr<Ptr> = null;
    let maxac: number = 0;
    const ac = [0];
    maxac = 2 + Math.trunc((strlen(port.cmdline_options) + 1) / 2) | 0;
    av = newArray(maxac, null);
    ac[0] = 0;
    av[ac[0]++] = $("postgres");
    pg_split_opts(av, ac, port.cmdline_options);
    av[ac[0]] = null;
    process_postgres_switches(ac[0], av, gucctx, null);
  }
  // Process any additional GUC variable settings passed in startup packet.
  // These are handled exactly like command-line variables.
  gucopts = list_head(port.guc_options);
  while (gucopts) {
    let name: Ptr = null;
    let value: Ptr = null;
    name = gucopts.ptr_value;
    gucopts = lnext(port.guc_options, gucopts);
    value = gucopts.ptr_value;
    gucopts = lnext(port.guc_options, gucopts);
    SetConfigOption(name, value, gucctx, PGC_S_CLIENT);
  }
}

/**
 * Load GUC settings from pg_db_role_setting.
 *
 * We try specific settings for the database/role combination, as well as
 * general for this database and for this user.
 */
export function process_settings(databaseid: Oid, roleid: Oid): void {
  let relsetting: RelationData = null;
  let snapshot: SnapshotData = null;
  if (!IsUnderPostmaster) {
    return;
  }
  relsetting = table_open(DbRoleSettingRelationId, AccessShareLock);
  // read all the settings under the same snapshot for efficiency
  snapshot = RegisterSnapshot(GetCatalogSnapshot(DbRoleSettingRelationId));
  // Later settings are ignored if set earlier.
  ApplySetting(snapshot, databaseid, roleid, relsetting, PGC_S_DATABASE_USER);
  ApplySetting(snapshot, InvalidOid, roleid, relsetting, PGC_S_USER);
  ApplySetting(snapshot, databaseid, InvalidOid, relsetting, PGC_S_DATABASE);
  ApplySetting(snapshot, InvalidOid, InvalidOid, relsetting, PGC_S_GLOBAL);
  UnregisterSnapshot(snapshot);
  table_close(relsetting, AccessShareLock);
}

/**
 * Backend-shutdown callback.  Do cleanup that we want to be sure happens
 * before all the supporting modules begin to nail their doors shut via
 * their own callbacks.
 *
 * User-level cleanup, such as temp-relation removal and UNLISTEN, happens
 * via separate callbacks that execute before this one.  We don't combine the
 * callbacks because we still want this one to happen if the user-level
 * cleanup fails.
 */
export function ShutdownPostgres(code: number, arg: Datum): void {
  // Make sure we've killed any active transaction
  AbortOutOfAnyTransaction();
  // User locks are not released by transaction end, so be sure to release
  // them explicitly.
  LockReleaseAll(USER_LOCKMETHOD, true);
}

/** STATEMENT_TIMEOUT handler: trigger a query-cancel interrupt. */
export function StatementTimeoutHandler(): void {
  let sig: number = SIGINT;
  // During authentication the timeout is used to deal with
  // authentication_timeout - we want to quit in response to such timeouts.
  if (ClientAuthInProgress) {
    sig = SIGTERM;
  }
  // try to signal whole process group
  kill(-MyProcPid, sig);
  kill(MyProcPid, sig);
}

/** LOCK_TIMEOUT handler: trigger a query-cancel interrupt. */
export function LockTimeoutHandler(): void {
  // try to signal whole process group
  kill(-MyProcPid, SIGINT);
  kill(MyProcPid, SIGINT);
}

export function TransactionTimeoutHandler(): void {
  set_TransactionTimeoutPending(1);
  set_InterruptPending(1);
  SetLatch(MyLatch);
}

export function IdleInTransactionSessionTimeoutHandler(): void {
  set_IdleInTransactionSessionTimeoutPending(1);
  set_InterruptPending(1);
  SetLatch(MyLatch);
}

export function IdleSessionTimeoutHandler(): void {
  set_IdleSessionTimeoutPending(1);
  set_InterruptPending(1);
  SetLatch(MyLatch);
}

export function IdleStatsUpdateTimeoutHandler(): void {
  set_IdleStatsUpdateTimeoutPending(1);
  set_InterruptPending(1);
  SetLatch(MyLatch);
}

export function ClientCheckTimeoutHandler(): void {
  set_CheckClientConnectionPending(1);
  set_InterruptPending(1);
  SetLatch(MyLatch);
}

/** Returns true if at least one role is defined in this database cluster. */
export function ThereIsAtLeastOneRole(): boolean {
  let pg_authid_rel: RelationData = null;
  let scan: TableScanDescData = null;
  let result: boolean = false;
  pg_authid_rel = table_open(AuthIdRelationId, AccessShareLock);
  scan = table_beginscan_catalog(pg_authid_rel, 0, null);
  result = heap_getnext(scan, ForwardScanDirection) !== null;
  table_endscan(scan);
  table_close(pg_authid_rel, AccessShareLock);
  return result;
}

/**
 * Stores a warning message to be sent later via EmitConnectionWarnings().
 * Both msg and detail must be non-NULL.  If filter is non-NULL, it is called
 * just before the warning is emitted, after startup and role/database settings
 * have been applied.
 *
 * NB: Caller should ensure the strings are palloc'd in a long-lived context
 * like TopMemoryContext.  This function takes ownership of the strings, which
 * will be pfree'd in EmitConnectionWarnings().
 */
export function StoreConnectionWarning(msg: Ptr, detail: Ptr, filter: ConnectionWarningFilter): void {
  let oldcontext: MemoryContextData = null;
  let warning: ConnectionWarning = null;
  if (ConnectionWarningsEmitted) {
    throw elog(21, $c, 1499, 'StoreConnectionWarning')("StoreConnectionWarning() called after EmitConnectionWarnings()");
  }
  oldcontext = MemoryContextSwitchTo(TopMemoryContext);
  warning = new ConnectionWarning();
  warning.message = msg;
  warning.detail = detail;
  warning.filter = filter;
  ConnectionWarnings = lappend(ConnectionWarnings, warning);
  MemoryContextSwitchTo(oldcontext);
}

/**
 * Sends the warning messages saved via StoreConnectionWarning() and frees the
 * strings and lists.
 *
 * NB: This can only be called once per backend.
 */
export function EmitConnectionWarnings(): void {
  if (ConnectionWarningsEmitted) {
    throw elog(21, $c, 1522, 'EmitConnectionWarnings')("EmitConnectionWarnings() called more than once");
  } else {
    ConnectionWarningsEmitted = true;
  }
  {
    let warning: ConnectionWarning = null;
    let warning__outerloop: ConnectionWarning = intPtr(1);
    for (; warning__outerloop; warning__outerloop = null) {
      for (let warning__state = { l: ConnectionWarnings, i: 0 } as ForEachState; warning__state.l !== null && warning__state.i < warning__state.l.length && (warning = ListCell.at(warning__state.l.elements, warning__state.i).ptr_value, true); warning__state.i++) {
        if (warning.filter === null || warning.filter()) {
          ereport(19, $c, 1529, 'EmitConnectionWarnings')?.(errmsg("%s", warning.message), errdetail("%s", warning.detail));
        }
        pfree(warning.message);
        pfree(warning.detail);
        pfree(warning);
      }
    }
  }
  list_free(ConnectionWarnings);
  ConnectionWarnings = null;
}
