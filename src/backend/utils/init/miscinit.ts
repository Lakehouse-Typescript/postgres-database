// miscinit.c
//   miscellaneous initialization support stuff
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/init/miscinit.c
import { InitializingParallelWorker } from '../../access/transam/parallel.ts';
import { FeBeWaitSet } from '../../libpq/pqcomm.ts';
import { BlockSig, pqinitmask } from '../../libpq/pqsignal.ts';
import { lcons, list_free_deep } from '../../nodes/list.ts';
import { SignalHandlerForCrashExit } from '../../postmaster/interrupt.ts';
import { InitProcessGlobals, PostPortNumber, postmaster_alive_fds } from '../../postmaster/postmaster.ts';
import { AllocateFile, FreeFile, pg_fsync } from '../../storage/file/fd.ts';
import { on_exit_reset, on_proc_exit } from '../../storage/ipc/ipc.ts';
import { InitLatch, InitializeLatchWaitSet, SetLatch } from '../../storage/ipc/latch.ts';
import { PostmasterDeathSignalInit } from '../../storage/ipc/pmsignal.ts';
import { CountUserBackends } from '../../storage/ipc/procarray.ts';
import { InitializeWaitEventSupport, ModifyWaitEvent } from '../../storage/ipc/waiteventset.ts';
import { MyProc } from '../../storage/lmgr/proc.ts';
import { SplitDirectoriesString, cstring_to_text } from '../adt/varlena.ts';
import { AcceptInvalidationMessages } from '../cache/inval.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../cache/syscache.ts';
import { errcode, errcode_for_file_access, errcode_for_socket_access, errdetail, errhint, errmsg, errmsg_internal } from '../error/elog.ts';
import { load_file } from '../fmgr/dfmgr.ts';
import { DataDir, IsPostmasterEnvironment, IsUnderPostmaster, MyLatch, MyStartTime, my_exec_path, pkglib_path, set_DataDir, set_DatabasePath, set_IsUnderPostmaster, set_MyLatch, set_data_directory_mode } from './globals.ts';
import { SetConfigOption } from '../misc/guc.ts';
import { superuser_arg } from '../misc/superuser.ts';
import { MemoryContextStrdup, TopMemoryContext, add_size, pstrdup } from '../mmgr/mcxt.ts';
import { SetDataDirectoryCreatePerm, pg_dir_create_mode, pg_file_create_mode, pg_mode_mask } from '../../../common/file_perm.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { PG_BINARY } from '../../../include/c.ts';
import { FormData_pg_authid } from '../../../include/catalog/pg_authid.ts';
import { BOOTSTRAP_SUPERUSERID } from '../../../include/catalog/pg_authid_d.ts';
import { AUTHNAME, AUTHOID } from '../../../include/catalog/syscache_ids.ts';
import { PG_MODE_MASK_GROUP } from '../../../include/common/file_perm.ts';
import { FeBeWaitSetLatchPos } from '../../../include/libpq/libpq.ts';
import { ClientConnectionInfo } from '../../../include/libpq/libpq-be.ts';
import { B_ARCHIVER, B_AUTOVAC_LAUNCHER, B_AUTOVAC_WORKER, B_BACKEND, B_BG_WORKER, B_BG_WRITER, B_CHECKPOINTER, B_DEAD_END_BACKEND, B_INVALID, B_IO_WORKER, B_LOGGER, B_SLOTSYNC_WORKER, B_STANDALONE_BACKEND, B_STARTUP, B_WAL_RECEIVER, B_WAL_SENDER, B_WAL_SUMMARIZER, B_WAL_WRITER, InitProcessing, SECURITY_LOCAL_USERID_CHANGE, SECURITY_NOFORCE_RLS, SECURITY_RESTRICTED_OPERATION } from '../../../include/miscadmin.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { POSTMASTER_FD_WATCH } from '../../../include/postmaster/postmaster.ts';
import { Latch } from '../../../include/storage/latch.ts';
import { WL_LATCH_SET } from '../../../include/storage/waiteventset.ts';
import { EACCES, EEXIST, ENOENT, ENOSPC, ENOTDIR, EPERM, ESRCH, FD_CLOEXEC, F_SETFD, O_CREAT, O_EXCL, O_RDONLY, O_RDWR, SIGQUIT, SIG_SETMASK, stat_ } from '../../../include/system.ts';
import { PGC_BACKEND, PGC_INTERNAL, PGC_S_DYNAMIC_DEFAULT, PGC_S_OVERRIDE } from '../../../include/utils/guc.ts';
import { LOCK_FILE_LINE_SHMEM_KEY } from '../../../include/utils/pidfile.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_LOCK_FILE_ADDTODATADIR_READ, WAIT_EVENT_LOCK_FILE_ADDTODATADIR_SYNC, WAIT_EVENT_LOCK_FILE_ADDTODATADIR_WRITE, WAIT_EVENT_LOCK_FILE_CREATE_READ, WAIT_EVENT_LOCK_FILE_CREATE_SYNC, WAIT_EVENT_LOCK_FILE_CREATE_WRITE, WAIT_EVENT_LOCK_FILE_RECHECKDATADIR_READ } from '../../../include/utils/wait_event_types.ts';
import { first_dir_separator, get_pkglib_path, make_absolute_path } from '../../../port/path.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, copyAs, elemAt, memOf, memcpy, newBytes, offOf, ptrTo, samePtr } from '../../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { chdir, close, fcntl, open, pwrite, read, stat, umask, unlink, utime, write } from '../../../runtime/io.ts';
import { atoi, atol, errno, free, set_errno, strchr, strcmp, strlcat, strlen, strtol } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_snprintf, sscanf } from '../../../runtime/printf.ts';
import { getpid, getppid, kill, pqsignal_be, setsid, sigdelset, sigprocmask } from '../../../runtime/process.ts';
import { PGSharedMemoryIsInUse } from '../../../runtime/shmem.ts';
import { fscanf } from '../../../runtime/stdio.ts';
import { find_my_exec, getenv, geteuid } from '../../../runtime/sys.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { UserAuth } from '../../../include/libpq/hba.ts';
import type { BackendType, ProcessingMode, shmem_request_hook_type } from '../../../include/miscadmin.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { FILE } from '../../../runtime/stdio.ts';

/**
 * Intermediate representation of ClientConnectionInfo for easier
 * serialization.  Variable-length fields are allocated right after this
 * header.
 */
export class SerializedClientConnectionInfo extends Struct {
  /** strlen(authn_id), or -1 if NULL */
  authn_id_len: number = 0;
  auth_method: UserAuth = 0;
  $copy(s: any): void { this.authn_id_len = s.authn_id_len; this.auth_method = s.auth_method; }
  $clear(): void { this.authn_id_len = 0; this.auth_method = 0; }
  static at(p: SerializedClientConnectionInfo, i: number): SerializedClientConnectionInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["authn_id_len", 0, "i32", 0], ["auth_method", 4, "e32", 0]];
}

/** For error reports. */
const $c = 'miscinit.c';

export let Mode: ProcessingMode = InitProcessing;
export function set_Mode(v: ProcessingMode): ProcessingMode { return (Mode = v); }

export let MyBackendType: BackendType = 0;
export function set_MyBackendType(v: BackendType): BackendType { return (MyBackendType = v); }

// List of lock files to be removed at proc exit
export let lock_files: List = null;
export function set_lock_files(v: List): List { return (lock_files = v); }

export const LocalLatchData: Latch = Latch.alloc();

//   ignoring system indexes support stuff
//
// NOTE: "ignoring system indexes" means we do not use the system indexes
// for lookups (either in hardwired catalog accesses or in planner-generated
// plans).  We do, however, still update the indexes when a catalog
// modification is made.
export let IgnoreSystemIndexes: boolean = false;
export function set_IgnoreSystemIndexes(v: boolean): boolean { return (IgnoreSystemIndexes = v); }

// common process startup code

/**
 * Initialize the basic environment for a postmaster child
 *
 * Should be called as early as possible after the child's startup. However,
 * on EXEC_BACKEND builds it does need to be after read_backend_variables().
 */
export function InitPostmasterChild(): void {
  set_IsUnderPostmaster(true); // we are a postmaster subprocess now
  // Start our win32 signal implementation. This has to be done after we
  // read the backend variables, because we need to pick up the signal pipe
  // from the parent process.
  InitProcessGlobals();
  // make sure stderr is in binary mode before anything can possibly be
  // written to it, in case it's actually the syslogger pipe, so the pipe
  // chunking protocol isn't disturbed. Non-logpipe data gets translated on
  // redirection (e.g. via pg_ctl -l) anyway.
  // We don't want the postmaster's proc_exit() handlers
  on_exit_reset();
  // In EXEC_BACKEND case we will not have inherited BlockSig etc values
  pqinitmask();
  // Initialize process-local latch support
  InitializeWaitEventSupport();
  InitProcessLocalLatch();
  InitializeLatchWaitSet();
  // If possible, make this process a group leader, so that the postmaster
  // can signal any child processes too. Not all processes will have
  // children, but for consistency we make all postmaster child processes do
  // this.
  if (setsid() < 0) {
    throw elog(22, $c, 143, 'InitPostmasterChild')("setsid() failed: %m");
  }
  // Every postmaster child process is expected to respond promptly to
  // SIGQUIT at all times.  Therefore we centrally remove SIGQUIT from
  // BlockSig and install a suitable signal handler.  (Client-facing
  // processes may choose to replace this default choice of handler with
  // quickdie().)  All other blockable signals remain blocked for now.
  pqsignal_be(SIGQUIT, SignalHandlerForCrashExit);
  sigdelset(BlockSig, SIGQUIT);
  sigprocmask(SIG_SETMASK, BlockSig, null);
  // Request a signal if the postmaster dies, if possible.
  PostmasterDeathSignalInit();
  // Don't give the pipe to subprograms that we execute.
  if (fcntl(postmaster_alive_fds[POSTMASTER_FD_WATCH], F_SETFD, FD_CLOEXEC) < 0) {
    throw ereport(22, $c, 164, 'InitPostmasterChild')(errcode_for_socket_access(), errmsg_internal("could not set postmaster death monitoring pipe to FD_CLOEXEC mode: %m"));
  }
}

/**
 * Initialize the basic environment for a standalone process.
 *
 * argv0 has to be suitable to find the program's executable.
 */
export function InitStandaloneProcess(argv0: Ptr): void {
  MyBackendType = B_STANDALONE_BACKEND;
  // Start our win32 signal implementation
  InitProcessGlobals();
  // Initialize process-local latch support
  InitializeWaitEventSupport();
  InitProcessLocalLatch();
  InitializeLatchWaitSet();
  // For consistency with InitPostmasterChild, initialize signal mask here.
  // But we don't unblock SIGQUIT or provide a default handler for it.
  pqinitmask();
  sigprocmask(SIG_SETMASK, BlockSig, null);
  // Compute paths, no postmaster to inherit from
  if (my_exec_path.$m.i8[my_exec_path.$o] === 0 /* \x0 */) {
    if (find_my_exec(argv0, my_exec_path) < 0) {
      throw elog(22, $c, 207, 'InitStandaloneProcess')("%s: could not locate my own executable path", argv0);
    }
  }
  if (pkglib_path.$m.i8[pkglib_path.$o] === 0 /* \x0 */) {
    get_pkglib_path(my_exec_path, pkglib_path);
  }
}

export function SwitchToSharedLatch(): void {
  set_MyLatch(MyProc.procLatch);
  if (FeBeWaitSet) {
    ModifyWaitEvent(FeBeWaitSet, FeBeWaitSetLatchPos, WL_LATCH_SET, MyLatch);
  }
  // Set the shared latch as the local one might have been set. This
  // shouldn't normally be necessary as code is supposed to check the
  // condition before waiting for the latch, but a bit care can't hurt.
  SetLatch(MyLatch);
}

export function InitProcessLocalLatch(): void {
  set_MyLatch(LocalLatchData);
  InitLatch(MyLatch);
}

export function SwitchBackToLocalLatch(): void {
  set_MyLatch(LocalLatchData);
  if (FeBeWaitSet) {
    ModifyWaitEvent(FeBeWaitSet, FeBeWaitSetLatchPos, WL_LATCH_SET, MyLatch);
  }
  SetLatch(MyLatch);
}

/**
 * Return a human-readable string representation of a BackendType.
 *
 * The string is not localized here, but we mark the strings for translation
 * so that callers can invoke _() on the result.
 */
export function GetBackendTypeDesc(backendType: BackendType): Ptr {
  let backendDesc: Ptr = $("unknown process type");
  switch (backendType) {
    case B_ARCHIVER:
      backendDesc = $("archiver");
      break;
    case B_AUTOVAC_LAUNCHER:
      backendDesc = $("autovacuum launcher");
      break;
    case B_AUTOVAC_WORKER:
      backendDesc = $("autovacuum worker");
      break;
    case B_BACKEND:
      backendDesc = $("client backend");
      break;
    case B_BG_WORKER:
      backendDesc = $("background worker");
      break;
    case B_BG_WRITER:
      backendDesc = $("background writer");
      break;
    case B_CHECKPOINTER:
      backendDesc = $("checkpointer");
      break;
    case B_DEAD_END_BACKEND:
      backendDesc = $("dead-end client backend");
      break;
    case B_INVALID:
      backendDesc = $("unrecognized");
      break;
    case B_IO_WORKER:
      backendDesc = $("io worker");
      break;
    case B_LOGGER:
      backendDesc = $("syslogger");
      break;
    case B_SLOTSYNC_WORKER:
      backendDesc = $("slotsync worker");
      break;
    case B_STANDALONE_BACKEND:
      backendDesc = $("standalone backend");
      break;
    case B_STARTUP:
      backendDesc = $("startup");
      break;
    case B_WAL_RECEIVER:
      backendDesc = $("walreceiver");
      break;
    case B_WAL_SENDER:
      backendDesc = $("walsender");
      break;
    case B_WAL_SUMMARIZER:
      backendDesc = $("walsummarizer");
      break;
    case B_WAL_WRITER:
      backendDesc = $("walwriter");
      break;
  }
  return backendDesc;
}

/** database path / name support stuff */
export function SetDatabasePath(path: Ptr): void {
  // This should happen only once per process
  set_DatabasePath(MemoryContextStrdup(TopMemoryContext, path));
}

/**
 * Validate the proposed data directory.
 *
 * Also initialize file and directory create modes and mode mask.
 */
export function checkDataDir(): void {
  const stat_buf = new stat_();
  if (stat(DataDir, stat_buf) !== 0) {
    if (errno === ENOENT) {
      throw ereport(22, $c, 306, 'checkDataDir')(errcode_for_file_access(), errmsg("data directory \"%s\" does not exist", DataDir));
    } else {
      throw ereport(22, $c, 311, 'checkDataDir')(errcode_for_file_access(), errmsg("could not read permissions of directory \"%s\": %m", DataDir));
    }
  }
  // eventual chdir would fail anyway, but let's test ...
  if (!((stat_buf.st_mode & 61440) === 16384)) {
    throw ereport(22, $c, 319, 'checkDataDir')(errcode(325), errmsg("specified data directory \"%s\" is not a directory", DataDir));
  }
  // Check that the directory belongs to my userid; if not, reject.
  //
  // This check is an essential part of the interlock that prevents two
  // postmasters from starting in the same directory (see CreateLockFile()).
  // Do not remove or weaken it.
  //
  // XXX can we safely enable this check on Windows?
  if (stat_buf.st_uid !== geteuid()) {
    throw ereport(22, $c, 335, 'checkDataDir')(errcode(325), errmsg("data directory \"%s\" has wrong ownership", DataDir), errhint("The server must be started by the user that owns the data directory."));
  }
  // Check if the directory has correct permissions.  If not, reject.
  //
  // Only two possible modes are allowed, 0700 and 0750.  The latter mode
  // indicates that group read/execute should be allowed on all newly
  // created files and directories.
  //
  // XXX temporarily suppress check when on Windows, because there may not
  // be proper support for Unix-y file permissions.  Need to think of a
  // reasonable check to apply on Windows.
  if (stat_buf.st_mode & PG_MODE_MASK_GROUP) {
    throw ereport(22, $c, 355, 'checkDataDir')(errcode(325), errmsg("data directory \"%s\" has invalid permissions", DataDir), errdetail("Permissions should be u=rwx (0700) or u=rwx,g=rx (0750)."));
  }
  // Reset creation modes and mask based on the mode of the data directory.
  //
  // The mask was set earlier in startup to disallow group permissions on
  // newly created files and directories.  However, if group read/execute
  // are present on the data directory then modify the create modes and mask
  // to allow group read/execute on newly created files and directories and
  // set the data_directory_mode GUC.
  //
  // Suppress when on Windows, because there may not be proper support for
  // Unix-y file permissions.
  SetDataDirectoryCreatePerm(stat_buf.st_mode | 0);
  umask(pg_mode_mask >>> 0);
  set_data_directory_mode(pg_dir_create_mode);
  // Check for PG_VERSION
  ValidatePgVersion(DataDir);
}

/**
 * Set data directory, but make sure it's an absolute path.  Use this,
 * never set DataDir directly.
 */
export function SetDataDir(dir: Ptr): void {
  let new_: Ptr = null;
  // If presented path is relative, convert to absolute
  new_ = make_absolute_path(dir);
  free(DataDir);
  set_DataDir(new_);
}

/**
 * Change working directory to DataDir.  Most of the postmaster and backend
 * code assumes that we are in DataDir so it can use relative paths to access
 * stuff in and under the data directory.  For convenience during path
 * setup, however, we don't force the chdir to occur during SetDataDir.
 */
export function ChangeToDataDir(): void {
  if (chdir(DataDir) < 0) {
    throw ereport(22, $c, 415, 'ChangeToDataDir')(errcode_for_file_access(), errmsg("could not change directory to \"%s\": %m", DataDir));
  }
}

// User ID state
//
// We have to track several different values associated with the concept
// of "user ID".
//
// AuthenticatedUserId is determined at connection start and never changes.
//
// SessionUserId is initially the same as AuthenticatedUserId, but can be
// changed by SET SESSION AUTHORIZATION (if AuthenticatedUserId is a
// superuser).  This is the ID reported by the SESSION_USER SQL function.
//
// OuterUserId is the current user ID in effect at the "outer level" (outside
// any transaction or function).  This is initially the same as SessionUserId,
// but can be changed by SET ROLE to any role that SessionUserId is a
// member of.  (XXX rename to something like CurrentRoleId?)
//
// CurrentUserId is the current effective user ID; this is the one to use
// for all normal permissions-checking purposes.  At outer level this will
// be the same as OuterUserId, but it changes during calls to SECURITY
// DEFINER functions, as well as locally in some specialized commands.
//
// SecurityRestrictionContext holds flags indicating reason(s) for changing
// CurrentUserId.  In some cases we need to lock down operations that are
// not directly controlled by privilege settings, and this provides a
// convenient way to do it.
export let AuthenticatedUserId: Oid = InvalidOid;
export function set_AuthenticatedUserId(v: Oid): Oid { return (AuthenticatedUserId = v); }

export let SessionUserId: Oid = InvalidOid;
export function set_SessionUserId(v: Oid): Oid { return (SessionUserId = v); }

export let OuterUserId: Oid = InvalidOid;
export function set_OuterUserId(v: Oid): Oid { return (OuterUserId = v); }

export let CurrentUserId: Oid = InvalidOid;
export function set_CurrentUserId(v: Oid): Oid { return (CurrentUserId = v); }

export let SystemUser: Ptr = null;
export function set_SystemUser(v: Ptr): Ptr { return (SystemUser = v); }

// We also have to remember the superuser state of the session user
export let SessionUserIsSuperuser: boolean = false;
export function set_SessionUserIsSuperuser(v: boolean): boolean { return (SessionUserIsSuperuser = v); }

export let SecurityRestrictionContext: number = 0;
export function set_SecurityRestrictionContext(v: number): number { return (SecurityRestrictionContext = v); }

// We also remember if a SET ROLE is currently active
export let SetRoleIsActive: boolean = false;
export function set_SetRoleIsActive(v: boolean): boolean { return (SetRoleIsActive = v); }

/**
 * GetUserId - get the current effective user ID.
 *
 * Note: there's no SetUserId() anymore; use SetUserIdAndSecContext().
 */
export function GetUserId(): Oid {
  return CurrentUserId;
}

/** GetOuterUserId/SetOuterUserId - get/set the outer-level user ID. */
export function GetOuterUserId(): Oid {
  return OuterUserId;
}

export function SetOuterUserId(userid: Oid, is_superuser: boolean): void {
  OuterUserId = userid;
  // We force the effective user ID to match, too
  CurrentUserId = userid;
  // Also update the is_superuser GUC to match OuterUserId's property
  SetConfigOption($("is_superuser"), is_superuser ? $("on") : $("off"), PGC_INTERNAL, PGC_S_DYNAMIC_DEFAULT);
}

/** GetSessionUserId/SetSessionUserId - get/set the session user ID. */
export function GetSessionUserId(): Oid {
  return SessionUserId;
}

export function GetSessionUserIsSuperuser(): boolean {
  return SessionUserIsSuperuser;
}

export function SetSessionUserId(userid: Oid, is_superuser: boolean): void {
  SessionUserId = userid;
  SessionUserIsSuperuser = is_superuser;
}

/**
 * Return the system user representing the authenticated identity.
 * It is defined in InitializeSystemUser() as auth_method:authn_id.
 */
export function GetSystemUser(): Ptr {
  return SystemUser;
}

/**
 * GetAuthenticatedUserId/SetAuthenticatedUserId - get/set the authenticated
 * user ID
 */
export function GetAuthenticatedUserId(): Oid {
  return AuthenticatedUserId;
}

export function SetAuthenticatedUserId(userid: Oid): void {
  // call only once
  AuthenticatedUserId = userid;
  // Also mark our PGPROC entry with the authenticated user id
  // (We assume this is an atomic store so no lock is needed)
  MyProc.roleId = userid;
}

/**
 * GetUserIdAndSecContext/SetUserIdAndSecContext - get/set the current user ID
 * and the SecurityRestrictionContext flags.
 *
 * Currently there are three valid bits in SecurityRestrictionContext:
 *
 * SECURITY_LOCAL_USERID_CHANGE indicates that we are inside an operation
 * that is temporarily changing CurrentUserId via these functions.  This is
 * needed to indicate that the actual value of CurrentUserId is not in sync
 * with guc.c's internal state, so SET ROLE has to be disallowed.
 *
 * SECURITY_RESTRICTED_OPERATION indicates that we are inside an operation
 * that does not wish to trust called user-defined functions at all.  The
 * policy is to use this before operations, e.g. autovacuum and REINDEX, that
 * enumerate relations of a database or schema and run functions associated
 * with each found relation.  The relation owner is the new user ID.  Set this
 * as soon as possible after locking the relation.  Restore the old user ID as
 * late as possible before closing the relation; restoring it shortly after
 * close is also tolerable.  If a command has both relation-enumerating and
 * non-enumerating modes, e.g. ANALYZE, both modes set this bit.  This bit
 * prevents not only SET ROLE, but various other changes of session state that
 * normally is unprotected but might possibly be used to subvert the calling
 * session later.  An example is replacing an existing prepared statement with
 * new code, which will then be executed with the outer session's permissions
 * when the prepared statement is next used.  These restrictions are fairly
 * draconian, but the functions called in relation-enumerating operations are
 * really supposed to be side-effect-free anyway.
 *
 * SECURITY_NOFORCE_RLS indicates that we are inside an operation which should
 * ignore the FORCE ROW LEVEL SECURITY per-table indication.  This is used to
 * ensure that FORCE RLS does not mistakenly break referential integrity
 * checks.  Note that this is intentionally only checked when running as the
 * owner of the table (which should always be the case for referential
 * integrity checks).
 *
 * Unlike GetUserId, GetUserIdAndSecContext does *not* Assert that the current
 * value of CurrentUserId is valid; nor does SetUserIdAndSecContext require
 * the new value to be valid.  In fact, these routines had better not
 * ever throw any kind of error.  This is because they are used by
 * StartTransaction and AbortTransaction to save/restore the settings,
 * and during the first transaction within a backend, the value to be saved
 * and perhaps restored is indeed invalid.  We have to be able to get
 * through AbortTransaction without asserting in case InitPostgres fails.
 */
export function GetUserIdAndSecContext(userid: Arr<Oid>, sec_context: Arr<number>): void {
  userid[0] = CurrentUserId;
  sec_context[0] = SecurityRestrictionContext;
}

export function SetUserIdAndSecContext(userid: Oid, sec_context: number): void {
  CurrentUserId = userid;
  SecurityRestrictionContext = sec_context;
}

/** InLocalUserIdChange - are we inside a local change of CurrentUserId? */
export function InLocalUserIdChange(): boolean {
  return (SecurityRestrictionContext & SECURITY_LOCAL_USERID_CHANGE) !== 0;
}

/** InSecurityRestrictedOperation - are we inside a security-restricted command? */
export function InSecurityRestrictedOperation(): boolean {
  return (SecurityRestrictionContext & SECURITY_RESTRICTED_OPERATION) !== 0;
}

/** InNoForceRLSOperation - are we ignoring FORCE ROW LEVEL SECURITY ? */
export function InNoForceRLSOperation(): boolean {
  return (SecurityRestrictionContext & SECURITY_NOFORCE_RLS) !== 0;
}

/**
 * These are obsolete versions of Get/SetUserIdAndSecContext that are
 * only provided for bug-compatibility with some rather dubious code in
 * pljava.  We allow the userid to be set, but only when not inside a
 * security restriction context.
 */
export function GetUserIdAndContext(userid: Arr<Oid>, sec_def_context: Arr<boolean>): void {
  userid[0] = CurrentUserId;
  sec_def_context[0] = InLocalUserIdChange();
}

export function SetUserIdAndContext(userid: Oid, sec_def_context: boolean): void {
  // We throw the same error SET ROLE would.
  if (InSecurityRestrictedOperation()) {
    throw ereport(21, $c, 673, 'SetUserIdAndContext')(errcode(16797828), errmsg("cannot set parameter \"%s\" within security-restricted operation", "role"));
  }
  CurrentUserId = userid;
  if (sec_def_context) {
    SecurityRestrictionContext |= SECURITY_LOCAL_USERID_CHANGE;
  } else {
    SecurityRestrictionContext &= ~SECURITY_LOCAL_USERID_CHANGE;
  }
}

/** Check whether specified role has explicit REPLICATION privilege */
export function has_rolreplication(roleid: Oid): boolean {
  let result: boolean = false;
  let utup: HeapTupleData = null;
  // Superusers bypass all permission checking.
  if (superuser_arg(roleid)) {
    return true;
  }
  utup = SearchSysCache1(AUTHOID, ObjectIdGetDatum(roleid));
  if (utup !== null) {
    result = FormData_pg_authid.of(GETSTRUCT(utup)).rolreplication;
    ReleaseSysCache(utup);
  }
  return result;
}

/** Initialize user identity during normal backend startup */
export function InitializeSessionUserId(rolename: Ptr, roleid: Oid, bypass_login_check: boolean): void {
  let roleTup: HeapTupleData = null;
  let rform: FormData_pg_authid = null;
  let rname: Ptr = null;
  let is_superuser: boolean = false;
  // In a parallel worker, we don't have to do anything here.
  // ParallelWorkerMain already set our output variables, and we aren't
  // going to enforce either rolcanlogin or rolconnlimit.  Furthermore, we
  // don't really want to perform a catalog lookup for the role: we don't
  // want to fail if it's been dropped.
  if (InitializingParallelWorker) {
    return;
  }
  // Don't do scans if we're bootstrapping, none of the system catalogs
  // exist yet, and they should be owned by postgres anyway.
  // Make sure syscache entries are flushed for recent catalog changes. This
  // allows us to find roles that were created on-the-fly during
  // authentication.
  AcceptInvalidationMessages();
  // Look up the role, either by name if that's given or by OID if not.
  if (rolename !== null) {
    roleTup = SearchSysCache1(AUTHNAME, rolename ?? 0);
    if (roleTup === null) {
      throw ereport(22, $c, 752, 'InitializeSessionUserId')(errcode(514), errmsg("role \"%s\" does not exist", rolename));
    }
  } else {
    roleTup = SearchSysCache1(AUTHOID, ObjectIdGetDatum(roleid));
    if (roleTup === null) {
      throw ereport(22, $c, 760, 'InitializeSessionUserId')(errcode(514), errmsg("role with OID %u does not exist", roleid));
    }
  }
  rform = FormData_pg_authid.of(GETSTRUCT(roleTup));
  roleid = rform.oid;
  rname = rform.rolname.data;
  is_superuser = rform.rolsuper;
  SetAuthenticatedUserId(roleid);
  // Set SessionUserId and related variables, including "role", via the GUC
  // mechanisms.
  //
  // Note: ideally we would use PGC_S_DYNAMIC_DEFAULT here, so that
  // session_authorization could subsequently be changed from
  // pg_db_role_setting entries.  Instead, session_authorization in
  // pg_db_role_setting has no effect.  Changing that would require solving
  // two problems:
  //
  // 1. If pg_db_role_setting has values for both session_authorization and
  // role, we could not be sure which order those would be applied in, and
  // it would matter.
  //
  // 2. Sites may have years-old session_authorization entries.  There's not
  // been any particular reason to remove them.  Ending the dormancy of
  // those entries could seriously change application behavior, so only a
  // major release should do that.
  SetConfigOption($("session_authorization"), rname, PGC_BACKEND, PGC_S_OVERRIDE);
  // These next checks are not enforced when in standalone mode, so that
  // there is a way to recover from sillinesses like "UPDATE pg_authid SET
  // rolcanlogin = false;".
  if (IsUnderPostmaster) {
    // Is role allowed to login at all?  (But background workers can
    // override this by setting bypass_login_check.)
    if (!bypass_login_check && !rform.rolcanlogin) {
      throw ereport(22, $c, 806, 'InitializeSessionUserId')(errcode(514), errmsg("role \"%s\" is not permitted to log in", rname));
    }
    // Check connection limit for this role.  We enforce the limit only
    // for regular backends, since other process types have their own
    // PGPROC pools.
    //
    // There is a race condition here --- we create our PGPROC before
    // checking for other PGPROCs.  If two backends did this at about the
    // same time, they might both think they were over the limit, while
    // ideally one should succeed and one fail.  Getting that to work
    // exactly seems more trouble than it is worth, however; instead we
    // just document that the connection limit is approximate.
    if (rform.rolconnlimit >= 0 && MyBackendType === B_BACKEND && !is_superuser && CountUserBackends(roleid) > rform.rolconnlimit) {
      throw ereport(22, $c, 827, 'InitializeSessionUserId')(errcode(12485), errmsg("too many connections for role \"%s\"", rname));
    }
  }
  ReleaseSysCache(roleTup);
}

/** Initialize user identity during special backend startup */
export function InitializeSessionUserIdStandalone(): void {
  // This function should only be called in single-user mode, in autovacuum
  // workers, in slot sync worker and in background workers.
  // call only once
  AuthenticatedUserId = BOOTSTRAP_SUPERUSERID;
  // XXX Ideally we'd do this via SetConfigOption("session_authorization"),
  // but we lack the role name needed to do that, and we can't fetch it
  // because one reason for this special case is to be able to start up even
  // if something's happened to the BOOTSTRAP_SUPERUSERID's pg_authid row.
  // Since we don't set the GUC itself, C code will see the value as NULL,
  // and current_setting() will report an empty string within this session.
  SetSessionAuthorization(BOOTSTRAP_SUPERUSERID, true);
  // We could do SetConfigOption("role"), but let's be consistent
  SetCurrentRoleId(InvalidOid, false);
}

/**
 * Initialize the system user.
 *
 * This is built as auth_method:authn_id.
 */
export function InitializeSystemUser(authn_id: Ptr, auth_method: Ptr): void {
  let system_user: Ptr = null;
  // call only once
  // InitializeSystemUser should be called only when authn_id is not NULL,
  // meaning that auth_method is valid.
  system_user = psprintf("%s:%s", auth_method, authn_id);
  // Store SystemUser in long-lived storage
  SystemUser = MemoryContextStrdup(TopMemoryContext, system_user);
  pfree(system_user);
}

/** SQL-function SYSTEM_USER */
export function system_user(fcinfo: FunctionCallInfoBaseData): Datum {
  const sysuser: Ptr = GetSystemUser();
  if (sysuser) {
    return cstring_to_text(sysuser) ?? 0;
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

/**
 * Change session auth ID while running
 *
 * The SQL standard says that SET SESSION AUTHORIZATION implies SET ROLE NONE.
 * We mechanize that at higher levels not here, because this is the GUC
 * assign hook for "session_authorization", and it must be commutative with
 * SetCurrentRoleId (the hook for "role") because guc.c provides no guarantees
 * which will run first during cases such as transaction rollback.  Therefore,
 * we update derived state (OuterUserId/CurrentUserId/is_superuser) only if
 * !SetRoleIsActive.
 */
export function SetSessionAuthorization(userid: Oid, is_superuser: boolean): void {
  SetSessionUserId(userid, is_superuser);
  if (!SetRoleIsActive) {
    SetOuterUserId(userid, is_superuser);
  }
}

/**
 * Report current role id
 *   This follows the semantics of SET ROLE, ie return the outer-level ID
 *   not the current effective ID, and return InvalidOid when the setting
 *   is logically SET ROLE NONE.
 */
export function GetCurrentRoleId(): Oid {
  if (SetRoleIsActive) {
    return OuterUserId;
  } else {
    return InvalidOid;
  }
}

/**
 * Change Role ID while running (SET ROLE)
 *
 * If roleid is InvalidOid, we are doing SET ROLE NONE: revert to the
 * session user authorization.  In this case the is_superuser argument
 * is ignored.
 *
 * When roleid is not InvalidOid, the caller must have checked whether
 * the session user has permission to become that role.  (We cannot check
 * here because this routine must be able to execute in a failed transaction
 * to restore a prior value of the ROLE GUC variable.)
 */
export function SetCurrentRoleId(roleid: Oid, is_superuser: boolean): void {
  // Get correct info if it's SET ROLE NONE
  //
  // If SessionUserId hasn't been set yet, do nothing beyond updating
  // SetRoleIsActive --- the eventual SetSessionAuthorization call will
  // update the derived state.  This is needed since we will get called
  // during GUC initialization.
  if (roleid === 0) {
    SetRoleIsActive = false;
    if (SessionUserId === 0) {
      return;
    }
    roleid = SessionUserId;
    is_superuser = SessionUserIsSuperuser;
  } else {
    SetRoleIsActive = true;
  }
  SetOuterUserId(roleid, is_superuser);
}

/**
 * Get user name from user oid, returns NULL for nonexistent roleid if noerr
 * is true.
 */
export function GetUserNameFromId(roleid: Oid, noerr: boolean): Ptr {
  let tuple: HeapTupleData = null;
  let result: Ptr = null;
  tuple = SearchSysCache1(AUTHOID, ObjectIdGetDatum(roleid));
  if (tuple === null) {
    if (!noerr) {
      throw ereport(21, $c, 998, 'GetUserNameFromId')(errcode(67137668), errmsg("invalid role OID: %u", roleid));
    }
    result = null;
  } else {
    result = pstrdup(FormData_pg_authid.of(GETSTRUCT(tuple)).rolname.data);
    ReleaseSysCache(tuple);
  }
  return result;
}

//       Client connection state shared with parallel workers
//
// ClientConnectionInfo contains pieces of information about the client that
// need to be synced to parallel workers when they initialize.
export const MyClientConnectionInfo: ClientConnectionInfo = new ClientConnectionInfo();

// Intermediate representation of ClientConnectionInfo for easier
// serialization.  Variable-length fields are allocated right after this
// header.

// strlen(authn_id), or -1 if NULL

/** Calculate the space needed to serialize MyClientConnectionInfo. */
export function EstimateClientConnectionInfoSpace(): number {
  let size: number = 0;
  size = add_size(size, SerializedClientConnectionInfo.$size);
  if (MyClientConnectionInfo.authn_id) {
    size = add_size(size, strlen(MyClientConnectionInfo.authn_id) + 1);
  }
  return size;
}

/** Serialize MyClientConnectionInfo for use by parallel workers. */
export function SerializeClientConnectionInfo(maxsize: number, start_address_in: Ptr): void {
  let start_address$ = memOf(start_address_in), start_address = offOf(start_address_in);
  const serialized = new SerializedClientConnectionInfo();
  serialized.authn_id_len = -1;
  serialized.auth_method = MyClientConnectionInfo.auth_method;
  if (MyClientConnectionInfo.authn_id) {
    serialized.authn_id_len = strlen(MyClientConnectionInfo.authn_id) | 0;
  }
  // Copy serialized representation to buffer
  copyAs(ptrTo(start_address$, start_address), "mem", serialized, "obj", SerializedClientConnectionInfo.$size);
  maxsize -= 8;
  start_address += SerializedClientConnectionInfo.$size;
  // Copy authn_id into the space after the struct
  if (serialized.authn_id_len >= 0) {
    memcpy(ptrTo(start_address$, start_address), MyClientConnectionInfo.authn_id, serialized.authn_id_len + 1);
    // include the NULL terminator to ease deserialization
  }
}

/** Restore MyClientConnectionInfo from its serialized representation. */
export function RestoreClientConnectionInfo(conninfo: Ptr): void {
  const serialized = new SerializedClientConnectionInfo();
  copyAs(serialized, "obj", conninfo, "mem", SerializedClientConnectionInfo.$size);
  // Copy the fields back into place
  MyClientConnectionInfo.authn_id = null;
  MyClientConnectionInfo.auth_method = serialized.auth_method;
  if (serialized.authn_id_len >= 0) {
    let authn_id: Ptr = null;
    authn_id = conninfo.$add(SerializedClientConnectionInfo.$size);
    MyClientConnectionInfo.authn_id = MemoryContextStrdup(TopMemoryContext, authn_id);
  }
}

//       Interlock-file support
//
// These routines are used to create both a data-directory lockfile
// ($DATADIR/postmaster.pid) and Unix-socket-file lockfiles ($SOCKFILE.lock).
// Both kinds of files contain the same info initially, although we can add
// more information to a data-directory lockfile after it's created, using
// AddToDataDirLockFile().  See pidfile.h for documentation of the contents
// of these lockfiles.
//
// On successful lockfile creation, a proc_exit callback to remove the
// lockfile is automatically created.

/** proc_exit callback to remove lockfiles. */
export function UnlinkLockFiles(status: number, arg: Datum): void {
  let l: ListCell = null;
  for (let l__state = { l: lock_files, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const curfile: Ptr = l.ptr_value;
    unlink(curfile);
    // Should we complain if the unlink fails?
  }
  // Since we're about to exit, no need to reclaim storage
  // Lock file removal should always be the last externally visible action
  // of a postmaster or standalone backend, while we won't come here at all
  // when exiting postmaster child processes.  Therefore, this is a good
  // place to log completion of shutdown.  We could alternatively teach
  // proc_exit() to do it, but that seems uglier.  In a standalone backend,
  // use NOTICE elevel to be less chatty.
  ereport(IsPostmasterEnvironment ? 15 : 18, $c, 1146, 'UnlinkLockFiles')?.(errmsg("database system is shut down"));
}

/**
 * Create a lockfile.
 *
 * filename is the path name of the lockfile to create.
 * amPostmaster is used to determine how to encode the output PID.
 * socketDir is the Unix socket directory path to include (possibly empty).
 * isDDLock and refName are used to determine what error message to produce.
 */
export function CreateLockFile(filename: Ptr, amPostmaster: boolean, socketDir: Ptr, isDDLock: boolean, refName: Ptr): void {
  let $tmp: Ptr;
  let fd: number = 0;
  let ntries: number = 0;
  let len: number = 0;
  let encoded_pid: number = 0;
  let other_pid: number = 0;
  let my_pid: number = 0;
  let my_p_pid: number = 0;
  let my_gp_pid: number = 0;
  let envvar: Ptr = null;
  // If the PID in the lockfile is our own PID or our parent's or
  // grandparent's PID, then the file must be stale (probably left over from
  // a previous system boot cycle).  We need to check this because of the
  // likelihood that a reboot will assign exactly the same PID as we had in
  // the previous reboot, or one that's only one or two counts larger and
  // hence the lockfile's PID now refers to an ancestor shell process.  We
  // allow pg_ctl to pass down its parent shell PID (our grandparent PID)
  // via the environment variable PG_GRANDPARENT_PID; this is so that
  // launching the postmaster via pg_ctl can be just as reliable as
  // launching it directly.  There is no provision for detecting
  // further-removed ancestor processes, but if the init script is written
  // carefully then all but the immediate parent shell will be root-owned
  // processes and so the kill test will fail with EPERM.  Note that we
  // cannot get a false negative this way, because an existing postmaster
  // would surely never launch a competing postmaster or pg_ctl process
  // directly.
  my_pid = getpid();
  my_p_pid = getppid();
  envvar = getenv($("PG_GRANDPARENT_PID"));
  if (envvar) {
    my_gp_pid = atoi(envvar);
  } else {
    my_gp_pid = 0;
  }
  const buffer = newBytes(2304);
  // We need a loop here because of race conditions.  But don't loop forever
  // (for example, a non-writable $PGDATA directory might cause a failure
  // that won't go away).  100 tries seems like plenty.
  for (ntries = 0; ; ntries++) {
    // Try to create the lock file --- O_EXCL makes this atomic.
    //
    // Think not to make the file protection weaker than 0600/0640.  See
    // comments below.
    fd = open(filename, O_RDWR | O_CREAT | O_EXCL, pg_file_create_mode);
    if (fd >= 0) {
      break;
    }
    // Success; exit the retry loop
    // Couldn't create the pid file. Probably it already exists.
    if ((errno as number) !== EEXIST && (errno as number) !== EACCES || ntries > 100) {
      throw ereport(22, $c, 1232, 'CreateLockFile')(errcode_for_file_access(), errmsg("could not create lock file \"%s\": %m", filename));
    }
    // Read the file to get the old owner's PID.  Note race condition
    // here: file might have been deleted since we tried to create it.
    fd = open(filename, O_RDONLY, pg_file_create_mode);
    if (fd < 0) {
      if (errno === ENOENT) {
        continue;
      }
      // race condition; try again
      throw ereport(22, $c, 1246, 'CreateLockFile')(errcode_for_file_access(), errmsg("could not open lock file \"%s\": %m", filename));
    }
    pgstat_report_wait_start(WAIT_EVENT_LOCK_FILE_CREATE_READ);
    if ((len = read(fd, buffer, 2303) | 0) < 0) {
      throw ereport(22, $c, 1253, 'CreateLockFile')(errcode_for_file_access(), errmsg("could not read lock file \"%s\": %m", filename));
    }
    pgstat_report_wait_end();
    close(fd);
    if (len === 0) {
      throw ereport(22, $c, 1262, 'CreateLockFile')(errcode(16777238), errmsg("lock file \"%s\" is empty", filename), errhint("Either another server is starting, or the lock file is the remnant of a previous server startup crash."));
    }
    buffer.$m.i8[buffer.$o + len] = 0 /* \x0 */;
    encoded_pid = atoi(buffer);
    // if pid < 0, the pid is for postgres, not postmaster
    other_pid = encoded_pid < 0 ? -encoded_pid : encoded_pid;
    if (other_pid <= 0) {
      throw elog(22, $c, 1275, 'CreateLockFile')("bogus data in lock file \"%s\": \"%s\"", filename, buffer);
    }
    // Check to see if the other process still exists
    //
    // Per discussion above, my_pid, my_p_pid, and my_gp_pid can be
    // ignored as false matches.
    //
    // Normally kill() will fail with ESRCH if the given PID doesn't
    // exist.
    //
    // We can treat the EPERM-error case as okay because that error
    // implies that the existing process has a different userid than we
    // do, which means it cannot be a competing postmaster.  A postmaster
    // cannot successfully attach to a data directory owned by a userid
    // other than its own, as enforced in checkDataDir(). Also, since we
    // create the lockfiles mode 0600/0640, we'd have failed above if the
    // lockfile belonged to another userid --- which means that whatever
    // process kill() is reporting about isn't the one that made the
    // lockfile.  (NOTE: this last consideration is the only one that
    // keeps us from blowing away a Unix socket file belonging to an
    // instance of Postgres being run by someone else, at least on
    // machines where /tmp hasn't got a stickybit.)
    if (other_pid !== my_pid && other_pid !== my_p_pid && other_pid !== my_gp_pid) {
      if (kill(other_pid, 0) === 0 || errno !== ESRCH && errno !== EPERM) {
        // lockfile belongs to a live process
        throw ereport(22, $c, 1307, 'CreateLockFile')(errcode(16777238), errmsg("lock file \"%s\" already exists", filename), isDDLock ? encoded_pid < 0 ? errhint("Is another postgres (PID %d) running in data directory \"%s\"?", other_pid, refName) : errhint("Is another postmaster (PID %d) running in data directory \"%s\"?", other_pid, refName) : encoded_pid < 0 ? errhint("Is another postgres (PID %d) using socket file \"%s\"?", other_pid, refName) : errhint("Is another postmaster (PID %d) using socket file \"%s\"?", other_pid, refName));
      }
    }
    // No, the creating process did not exist.  However, it could be that
    // the postmaster crashed (or more likely was kill -9'd by a clueless
    // admin) but has left orphan backends behind.  Check for this by
    // looking to see if there is an associated shmem segment that is
    // still in use.
    //
    // Note: because postmaster.pid is written in multiple steps, we might
    // not find the shmem ID values in it; we can't treat that as an
    // error.
    if (isDDLock) {
      let ptr$: Mem = memOf(buffer), ptr = offOf(buffer);
      const id1 = [0];
      const id2 = [0];
      let lineno: number = 0;
      for (lineno = 1; lineno < LOCK_FILE_LINE_SHMEM_KEY; lineno++) {
        if ((ptr$ = memOf($tmp = strchr(ptrTo(ptr$, ptr), 10 /* \xa */)), ptr = offOf($tmp), $tmp) === null) {
          break;
        }
        ptr++;
      }
      if (ptr$ !== null && sscanf(ptrTo(ptr$, ptr), "%lu %lu", id1, id2) === 2) {
        if (PGSharedMemoryIsInUse(id1[0], id2[0])) {
          throw ereport(22, $c, 1354, 'CreateLockFile')(errcode(16777238), errmsg("pre-existing shared memory block (key %lu, ID %lu) is still in use", id1[0], id2[0]), errhint("Terminate any old server processes associated with data directory \"%s\".", refName));
        }
      }
    }
    // Looks like nobody's home.  Unlink the file and try again to create
    // it.  Need a loop because of possible race condition against other
    // would-be creators.
    if (unlink(filename) < 0) {
      throw ereport(22, $c, 1369, 'CreateLockFile')(errcode_for_file_access(), errmsg("could not remove old lock file \"%s\": %m", filename), errhint("The file seems accidentally left over, but it could not be removed. Please remove the file by hand and try again."));
    }
  }
  // Successfully created the file, now fill it.  See comment in pidfile.h
  // about the contents.  Note that we write the same first five lines into
  // both datadir and socket lockfiles; although more stuff may get added to
  // the datadir lockfile later.
  pg_snprintf(buffer, 2304, "%d\n%s\n%ld\n%d\n%s\n", amPostmaster ? my_pid : -my_pid, DataDir, MyStartTime, PostPortNumber, socketDir);
  // In a standalone backend, the next line (LOCK_FILE_LINE_LISTEN_ADDR)
  // will never receive data, so fill it in as empty now.
  if (isDDLock && !amPostmaster) {
    strlcat(buffer, $("\n"), 2304);
  }
  set_errno(0);
  pgstat_report_wait_start(WAIT_EVENT_LOCK_FILE_CREATE_WRITE);
  if (write(fd, buffer, strlen(buffer)) !== strlen(buffer)) {
    const save_errno: number = errno;
    close(fd);
    unlink(filename);
    // if write didn't set errno, assume problem is no disk space
    set_errno(save_errno ? save_errno : ENOSPC);
    throw ereport(22, $c, 1408, 'CreateLockFile')(errcode_for_file_access(), errmsg("could not write lock file \"%s\": %m", filename));
  }
  pgstat_report_wait_end();
  pgstat_report_wait_start(WAIT_EVENT_LOCK_FILE_CREATE_SYNC);
  if (pg_fsync(fd) !== 0) {
    const save_errno: number = errno;
    close(fd);
    unlink(filename);
    set_errno(save_errno);
    throw ereport(22, $c, 1422, 'CreateLockFile')(errcode_for_file_access(), errmsg("could not write lock file \"%s\": %m", filename));
  }
  pgstat_report_wait_end();
  if (close(fd) !== 0) {
    const save_errno: number = errno;
    unlink(filename);
    set_errno(save_errno);
    throw ereport(22, $c, 1433, 'CreateLockFile')(errcode_for_file_access(), errmsg("could not write lock file \"%s\": %m", filename));
  }
  // Arrange to unlink the lock file(s) at proc_exit.  If this is the first
  // one, set up the on_proc_exit function to do it; then add this lock file
  // to the list of files to unlink.
  if (lock_files === null) {
    on_proc_exit(UnlinkLockFiles, 0);
  }
  // Use lcons so that the lock files are unlinked in reverse order of
  // creation; this is critical!
  lock_files = lcons(pstrdup(filename), lock_files);
}

/**
 * Create the data directory lockfile.
 *
 * When this is called, we must have already switched the working
 * directory to DataDir, so we can just use a relative path.  This
 * helps ensure that we are locking the directory we should be.
 *
 * Note that the socket directory path line is initially written as empty.
 * postmaster.c will rewrite it upon creating the first Unix socket.
 */
export function CreateDataDirLockFile(amPostmaster: boolean): void {
  CreateLockFile($("postmaster.pid"), amPostmaster, $(""), true, DataDir);
}

/** Create a lockfile for the specified Unix socket file. */
export function CreateSocketLockFile(socketfile: Ptr, amPostmaster: boolean, socketDir: Ptr): void {
  const lockfile = newBytes(1024);
  pg_snprintf(lockfile, 1024, "%s.lock", socketfile);
  CreateLockFile(lockfile, amPostmaster, socketDir, false, socketfile);
}

/**
 * TouchSocketLockFiles -- mark socket lock files as recently accessed
 *
 * This routine should be called every so often to ensure that the socket
 * lock files have a recent mod or access date.  That saves them
 * from being removed by overenthusiastic /tmp-directory-cleaner daemons.
 * (Another reason we should never have put the socket file in /tmp...)
 */
export function TouchSocketLockFiles(): void {
  let l: ListCell = null;
  for (let l__state = { l: lock_files, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const socketLockFile: Ptr = l.ptr_value;
    // No need to touch the data directory lock file, we trust
    if (strcmp(socketLockFile, $("postmaster.pid")) === 0) {
      continue;
    }
    // we just ignore any error here
    utime(socketLockFile, null);
  }
}

/**
 * Add (or replace) a line in the data directory lock file.
 * The given string should not include a trailing newline.
 *
 * Note: because we don't truncate the file, if we were to rewrite a line
 * with less data than it had before, there would be garbage after the last
 * line.  While we could fix that by adding a truncate call, that would make
 * the file update non-atomic, which we'd rather avoid.  Therefore, callers
 * should endeavor never to shorten a line once it's been written.
 */
export function AddToDataDirLockFile(target_line: number, str: Ptr): void {
  let $tmp: Ptr;
  let fd: number = 0;
  let len: number = 0;
  let lineno: number = 0;
  let srcptr$: Mem = null, srcptr = 0;
  let destptr$: Mem = null, destptr = 0;
  fd = open($("postmaster.pid"), O_RDWR | PG_BINARY, 0);
  if (fd < 0) {
    ereport(15, $c, 1533, 'AddToDataDirLockFile')?.(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", "postmaster.pid"));
    return;
  }
  pgstat_report_wait_start(WAIT_EVENT_LOCK_FILE_ADDTODATADIR_READ);
  const srcbuffer = newBytes(8192);
  len = read(fd, srcbuffer, 8191) | 0;
  pgstat_report_wait_end();
  if (len < 0) {
    ereport(15, $c, 1544, 'AddToDataDirLockFile')?.(errcode_for_file_access(), errmsg("could not read from file \"%s\": %m", "postmaster.pid"));
    close(fd);
    return;
  }
  srcbuffer.$m.i8[srcbuffer.$o + len] = 0 /* \x0 */;
  // Advance over lines we are not supposed to rewrite, then copy them to
  // destbuffer.
  srcptr$ = memOf(srcbuffer), srcptr = offOf(srcbuffer);
  for (lineno = 1; lineno < target_line; lineno++) {
    const eol: Ptr = strchr(ptrTo(srcptr$, srcptr), 10 /* \xa */);
    if (eol === null) {
      break;
    }
    // not enough lines in file yet
    srcptr$ = memOf($tmp = eol.$add(1)), srcptr = offOf($tmp);
  }
  const destbuffer = newBytes(8192);
  memcpy(destbuffer, srcbuffer, srcptr - srcbuffer.$o);
  destptr$ = memOf($tmp = destbuffer.$add(srcptr - srcbuffer.$o)), destptr = offOf($tmp);
  // Fill in any missing lines before the target line, in case lines are
  // added to the file out of order.
  for (; lineno < target_line; lineno++) {
    if (destptr < destbuffer.$add(8192).$o) {
      destptr$.i8[destptr++] = 10 /* \xa */;
    }
  }
  // Write or rewrite the target line.
  pg_snprintf(ptrTo(destptr$, destptr), destbuffer.$add(8192).$o - destptr, "%s\n", str);
  destptr += strlen(ptrTo(destptr$, destptr));
  // If there are more lines in the old file, append them to destbuffer.
  if ((srcptr$ = memOf($tmp = strchr(ptrTo(srcptr$, srcptr), 10 /* \xa */)), srcptr = offOf($tmp), $tmp) !== null) {
    srcptr++;
    pg_snprintf(ptrTo(destptr$, destptr), destbuffer.$add(8192).$o - destptr, "%s", ptrTo(srcptr$, srcptr));
  }
  // And rewrite the data.  Since we write in a single kernel call, this
  // update should appear atomic to onlookers.
  len = strlen(destbuffer) | 0;
  set_errno(0);
  pgstat_report_wait_start(WAIT_EVENT_LOCK_FILE_ADDTODATADIR_WRITE);
  if (pwrite(fd, destbuffer, len, 0) !== len) {
    pgstat_report_wait_end();
    // if write didn't set errno, assume problem is no disk space
    if (errno === 0) {
      set_errno(ENOSPC);
    }
    ereport(15, $c, 1608, 'AddToDataDirLockFile')?.(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", "postmaster.pid"));
    close(fd);
    return;
  }
  pgstat_report_wait_end();
  pgstat_report_wait_start(WAIT_EVENT_LOCK_FILE_ADDTODATADIR_SYNC);
  if (pg_fsync(fd) !== 0) {
    ereport(15, $c, 1619, 'AddToDataDirLockFile')?.(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", "postmaster.pid"));
  }
  pgstat_report_wait_end();
  if (close(fd) !== 0) {
    ereport(15, $c, 1627, 'AddToDataDirLockFile')?.(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", "postmaster.pid"));
  }
}

/**
 * Recheck that the data directory lock file still exists with expected
 * content.  Return true if the lock file appears OK, false if it isn't.
 *
 * We call this periodically in the postmaster.  The idea is that if the
 * lock file has been removed or replaced by another postmaster, we should
 * do a panic database shutdown.  Therefore, we should return true if there
 * is any doubt: we do not want to cause a panic shutdown unnecessarily.
 * Transient failures like EINTR or ENFILE should not cause us to fail.
 * (If there really is something wrong, we'll detect it on a future recheck.)
 */
export function RecheckDataDirLockFile(): boolean {
  let fd: number = 0;
  let len: number = 0;
  let file_pid: number = 0;
  fd = open($("postmaster.pid"), O_RDWR | PG_BINARY, 0);
  if (fd < 0) {
    // There are many foreseeable false-positive error conditions.  For
    // safety, fail only on enumerated clearly-something-is-wrong
    // conditions.
    switch (errno) {
      case ENOENT:
      case ENOTDIR:
        // disaster
        ereport(15, $c, 1667, 'RecheckDataDirLockFile')?.(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", "postmaster.pid"));
        return false;
      default:
        // non-fatal, at least for now
        ereport(15, $c, 1674, 'RecheckDataDirLockFile')?.(errcode_for_file_access(), errmsg("could not open file \"%s\": %m; continuing anyway", "postmaster.pid"));
        return true;
    }
  }
  pgstat_report_wait_start(WAIT_EVENT_LOCK_FILE_RECHECKDATADIR_READ);
  const buffer = newBytes(8192);
  len = read(fd, buffer, 8191) | 0;
  pgstat_report_wait_end();
  if (len < 0) {
    ereport(15, $c, 1686, 'RecheckDataDirLockFile')?.(errcode_for_file_access(), errmsg("could not read from file \"%s\": %m", "postmaster.pid"));
    close(fd);
    return true; // treat read failure as nonfatal
  }
  buffer.$m.i8[buffer.$o + len] = 0 /* \x0 */;
  close(fd);
  file_pid = atol(buffer);
  if (file_pid === getpid()) {
    return true; // all is well
  }
  // Trouble: someone's overwritten the lock file
  ereport(15, $c, 1700, 'RecheckDataDirLockFile')?.(errmsg("lock file \"%s\" contains wrong PID: %ld instead of %ld", "postmaster.pid", file_pid, getpid()));
  return false;
}

// Version checking support

/**
 * Determine whether the PG_VERSION file in directory `path' indicates
 * a data version compatible with the version of this program.
 *
 * If compatible, return. Otherwise, ereport(FATAL).
 */
export function ValidatePgVersion(path: Ptr): void {
  let file: FILE = null;
  let ret: number = 0;
  let file_major: number = 0;
  let my_major: number = 0;
  const endptr = [null] as Arr<Ptr>;
  const my_version_string: Ptr = $("19.0");
  my_major = strtol(my_version_string, endptr, 10);
  const full_path = newBytes(1024);
  pg_snprintf(full_path, 1024, "%s/PG_VERSION", path);
  file = AllocateFile(full_path, $("r"));
  if (file === null) {
    if (errno === ENOENT) {
      throw ereport(22, $c, 1738, 'ValidatePgVersion')(errcode(50856066), errmsg("\"%s\" is not a valid data directory", path), errdetail("File \"%s\" is missing.", full_path));
    } else {
      throw ereport(22, $c, 1744, 'ValidatePgVersion')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", full_path));
    }
  }
  const file_version_string = newBytes(64);
  file_version_string.$m.i8[file_version_string.$o] = 0 /* \x0 */;
  ret = fscanf(file, "%63s", file_version_string);
  file_major = strtol(file_version_string, endptr, 10);
  if (ret !== 1 || samePtr(endptr[0], file_version_string)) {
    throw ereport(22, $c, 1754, 'ValidatePgVersion')(errcode(50856066), errmsg("\"%s\" is not a valid data directory", path), errdetail("File \"%s\" does not contain valid data.", full_path), errhint("You might need to initdb."));
  }
  FreeFile(file);
  if (my_major !== file_major) {
    throw ereport(22, $c, 1765, 'ValidatePgVersion')(errcode(50856066), errmsg("database files are incompatible with server"), errdetail("The data directory was initialized by PostgreSQL version %s, which is not compatible with this version %s.", file_version_string, my_version_string));
  }
}

// Library preload support
// GUC variables: lists of library names to be preloaded at postmaster
// start and at backend start
export let session_preload_libraries_string: Ptr = null;
export function set_session_preload_libraries_string(v: Ptr): Ptr { return (session_preload_libraries_string = v); }

export let shared_preload_libraries_string: Ptr = null;
export function set_shared_preload_libraries_string(v: Ptr): Ptr { return (shared_preload_libraries_string = v); }

export let local_preload_libraries_string: Ptr = null;
export function set_local_preload_libraries_string(v: Ptr): Ptr { return (local_preload_libraries_string = v); }

// Flag telling that we are loading shared_preload_libraries
export let process_shared_preload_libraries_in_progress: boolean = false;
export function set_process_shared_preload_libraries_in_progress(v: boolean): boolean { return (process_shared_preload_libraries_in_progress = v); }

export let process_shared_preload_libraries_done: boolean = false;
export function set_process_shared_preload_libraries_done(v: boolean): boolean { return (process_shared_preload_libraries_done = v); }

export let shmem_request_hook: shmem_request_hook_type = null;
export function set_shmem_request_hook(v: shmem_request_hook_type): shmem_request_hook_type { return (shmem_request_hook = v); }

export let process_shmem_requests_in_progress: boolean = false;
export function set_process_shmem_requests_in_progress(v: boolean): boolean { return (process_shmem_requests_in_progress = v); }

/**
 * load the shared libraries listed in 'libraries'
 *
 * 'gucname': name of GUC variable, for error reports
 * 'restricted': if true, force libraries to be in $libdir/plugins/
 */
export function load_libraries(libraries: Ptr, gucname: Ptr, restricted: boolean): void {
  let rawstring: Ptr = null;
  const elemlist = [null] as Arr<List>;
  let l: ListCell = null;
  if (libraries === null || libraries.$m.i8[libraries.$o] === 0 /* \x0 */) {
    return; // nothing to do
  }
  // Need a modifiable copy of string
  rawstring = pstrdup(libraries);
  // Parse string into list of filename paths
  if (!SplitDirectoriesString(rawstring, 44 /* ',' */, elemlist)) {
    // syntax error in list
    list_free_deep(elemlist[0]);
    pfree(rawstring);
    ereport(15, $c, 1818, 'load_libraries')?.(errcode(16801924), errmsg("invalid list syntax in parameter \"%s\"", gucname));
    return;
  }
  for (let l__state = { l: elemlist[0], i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    // Note that filename was already canonicalized
    let filename: Ptr = l.ptr_value;
    let expanded: Ptr = null;
    // If restricting, insert $libdir/plugins if not mentioned already
    if (restricted && first_dir_separator(filename) === null) {
      expanded = psprintf("$libdir/plugins/%s", filename);
      filename = expanded;
    }
    load_file(filename, restricted);
    ereport(14, $c, 1838, 'load_libraries')?.(errmsg_internal("loaded library \"%s\"", filename));
    if (expanded) {
      pfree(expanded);
    }
  }
  list_free_deep(elemlist[0]);
  pfree(rawstring);
}

/** process any libraries that should be preloaded at postmaster start */
export function process_shared_preload_libraries(): void {
  process_shared_preload_libraries_in_progress = true;
  load_libraries(shared_preload_libraries_string, $("shared_preload_libraries"), false);
  process_shared_preload_libraries_in_progress = false;
  process_shared_preload_libraries_done = true;
}

/** process any libraries that should be preloaded at backend start */
export function process_session_preload_libraries(): void {
  load_libraries(session_preload_libraries_string, $("session_preload_libraries"), false);
  load_libraries(local_preload_libraries_string, $("local_preload_libraries"), true);
}

/** process any shared memory requests from preloaded libraries */
export function process_shmem_requests(): void {
  process_shmem_requests_in_progress = true;
  if (shmem_request_hook) {
    shmem_request_hook();
  }
  process_shmem_requests_in_progress = false;
}

export function pg_bindtextdomain(domain: Ptr): void {

}
