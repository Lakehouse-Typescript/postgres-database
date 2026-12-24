// tablespace.c
//   Commands to manipulate table spaces
//
// Tablespaces in PostgreSQL are designed to allow users to determine
// where the data file(s) for a given database object reside on the file
// system.
//
// A tablespace represents a directory on the file system. At tablespace
// creation time, the directory must be empty. To simplify things and
// remove the possibility of having file name conflicts, we isolate
// files within a tablespace into database-specific subdirectories.
//
// To support file access via the information given in RelFileLocator, we
// maintain a symbolic-link map in $PGDATA/pg_tblspc. The symlinks are
// named by tablespace OIDs and point to the actual tablespace directories.
// There is also a per-cluster version directory in each tablespace.
// Thus the full path to an arbitrary file is
//     $PGDATA/pg_tblspc/spcoid/PG_MAJORVER_CATVER/dboid/relfilenumber
// e.g.
//     $PGDATA/pg_tblspc/20981/PG_9.0_201002161/719849/83292814
//
// There are two tablespaces created at initdb time: pg_global (for shared
// tables) and pg_default (for everything else).  For backwards compatibility
// and to remain functional on platforms without symlinks, these tablespaces
// are accessed specially: they are respectively
//     $PGDATA/global/relfilenumber
//     $PGDATA/base/dboid/relfilenumber
//
// To allow CREATE DATABASE to give a new database a default tablespace
// that's different from the template database's default, we make the
// provision that a zero in pg_class.reltablespace means the database's
// default tablespace.  Without this, CREATE DATABASE would have to go in
// and munge the system catalogs of the new database.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/tablespace.c
import { heap_copytuple, heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { tablespace_reloptions, transformRelOptions } from '../access/common/reloptions.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { heap_getnext } from '../access/heap/heapam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { table_beginscan_catalog } from '../access/table/tableam.ts';
import { ForceSyncCommit, IsTransactionState } from '../access/transam/xact.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterData } from '../access/transam/xloginsert.ts';
import { InRecovery } from '../access/transam/xlogutils.ts';
import { aclcheck_error, object_aclcheck, object_ownercheck } from '../catalog/aclchk.ts';
import { GetNewOidWithIndex, IsPinnedObject, IsReservedName } from '../catalog/catalog.ts';
import { CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate } from '../catalog/indexing.ts';
import { RunObjectDropHook, RunObjectPostAlterHook, RunObjectPostCreateHook, object_access_hook } from '../catalog/objectaccess.ts';
import { checkSharedDependencies, deleteSharedDependencyRecordsFor, recordDependencyOnOwner, shdepLockAndCheckObject } from '../catalog/pg_shdepend.ts';
import { DeleteSharedComments } from './comment.ts';
import { DeleteSharedSecurityLabel } from './seclabel.ts';
import { list_free } from '../nodes/list.ts';
import { RequestCheckpoint } from '../postmaster/checkpointer.ts';
import { AllocateDir, FreeDir, GetNextTempTableSpace, MakePGDirectory, ReadDir, SetTempTablespaces, TempTablespacesAreSet } from '../storage/file/fd.ts';
import { EmitProcSignalBarrier, WaitForProcSignalBarrier } from '../storage/ipc/procsignal.ts';
import { ResolveRecoveryConflictWithTablespace } from '../storage/ipc/standby.ts';
import { LockSharedObject } from '../storage/lmgr/lmgr.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../storage/lmgr/lwlock.ts';
import { get_rolespec_oid } from '../utils/adt/acl.ts';
import { namein, namestrcpy } from '../utils/adt/name.ts';
import { SplitIdentifierString } from '../utils/adt/varlena.ts';
import { errcode, errcode_for_file_access, errdetail, errdetail_internal, errdetail_log, errhint, errmsg, format_elog_string, pre_format_elog_string } from '../utils/error/elog.ts';
import { DirectFunctionCall1Coll } from '../utils/fmgr/fmgr.ts';
import { DataDir, IsBinaryUpgrade, MyDatabaseId, MyDatabaseTableSpace, allowSystemTableMods } from '../utils/init/globals.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { set_GUC_check_errdetail_string } from '../utils/misc/guc.ts';
import { superuser } from '../utils/misc/superuser.ts';
import { TopTransactionContext, pstrdup } from '../utils/mmgr/mcxt.ts';
import { pg_dir_create_mode } from '../../common/file_perm.ts';
import { psprintf } from '../../common/psprintf.ts';
import { GetDatabasePath } from '../../common/relpath.ts';
import { GETSTRUCT, heap_getattr } from '../../include/access/htup_details.inline.ts';
import { RM_TBLSPC_ID } from '../../include/access/rmgr.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { table_endscan } from '../../include/access/tableam.inline.ts';
import { CHECKPOINT_FAST, CHECKPOINT_FORCE, CHECKPOINT_WAIT } from '../../include/access/xlog.ts';
import { XLR_INFO_MASK } from '../../include/access/xlogrecord.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { RELPERSISTENCE_TEMP } from '../../include/catalog/pg_class_d.ts';
import { FormData_pg_tablespace } from '../../include/catalog/pg_tablespace.ts';
import { Anum_pg_tablespace_oid, Anum_pg_tablespace_spcacl, Anum_pg_tablespace_spcname, Anum_pg_tablespace_spcoptions, Anum_pg_tablespace_spcowner, GLOBALTABLESPACE_OID, TableSpaceRelationId, TablespaceOidIndexId } from '../../include/catalog/pg_tablespace_d.ts';
import { XLOG_TBLSPC_CREATE, XLOG_TBLSPC_DROP, xl_tblspc_create_rec, xl_tblspc_drop_rec } from '../../include/commands/tablespace.ts';
import { FORKNAMECHARS, OIDCHARS } from '../../include/common/relpath.ts';
import { ACL_CREATE, OBJECT_TABLESPACE } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { MAXPGPATH } from '../../include/pg_config_manual.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessExclusiveLock, AccessShareLock, NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { LWLockPadded, LW_EXCLUSIVE } from '../../include/storage/lwlock.ts';
import { PROCSIGNAL_BARRIER_SMGRRELEASE } from '../../include/storage/procsignal.ts';
import { EEXIST, ENOENT, stat_ } from '../../include/system.ts';
import { ACLCHECK_NOT_OWNER, ACLCHECK_NO_PRIV, ACLCHECK_OK } from '../../include/utils/acl.ts';
import { F_NAMEEQ, F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { PGC_S_INTERACTIVE, PGC_S_TEST } from '../../include/utils/guc.ts';
import { canonicalize_path, get_parent_directory, path_is_prefix_of_path } from '../../port/path.ts';
import { pg_mkdir_p } from '../../port/pgmkdirp.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocArray, allocOf, copyNumbers, elemAt, fillAs, firstOf, newArray, numbers, padArray, typed } from '../../runtime/c.ts';
import { CStringGetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { chmod, lstat, rmdir, stat, symlink, unlink } from '../../runtime/io.ts';
import { errno, strchr, strcmp, strlen, strpbrk } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TableScanDescData } from '../../include/access/relscan.ts';
import type { XLogReaderState } from '../../include/access/xlogreader.ts';
import type { AlterTableSpaceOptionsStmt, CreateTableSpaceStmt, DropTableSpaceStmt } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { DIR, dirent } from '../../include/system.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { GucSource } from '../../include/utils/guc.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export class temp_tablespaces_extra extends Struct {
  numSpcs: number = 0;
  tblSpcs: Arr<Oid> = null;
  $copy(s: any): void { this.numSpcs = s.numSpcs; }
  $clear(): void { this.numSpcs = 0; }
  static at(p: temp_tablespaces_extra, i: number): temp_tablespaces_extra { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["numSpcs", 0, "i32", 0], ["tblSpcs", 4, "u32[]", -1]];
}

/** For error reports. */
const $c = 'tablespace.c';

// GUC variables
export let default_tablespace: Ptr = null;
export function set_default_tablespace(v: Ptr): Ptr { return (default_tablespace = v); }

export let temp_tablespaces: Ptr = null;
export function set_temp_tablespaces(v: Ptr): Ptr { return (temp_tablespaces = v); }

export let allow_in_place_tablespaces: boolean = false;
export function set_allow_in_place_tablespaces(v: boolean): boolean { return (allow_in_place_tablespaces = v); }

export let binary_upgrade_next_pg_tablespace_oid: Oid = InvalidOid;
export function set_binary_upgrade_next_pg_tablespace_oid(v: Oid): Oid { return (binary_upgrade_next_pg_tablespace_oid = v); }

/**
 * Each database using a table space is isolated into its own name space
 * by a subdirectory named for the database OID.  On first creation of an
 * object in the tablespace, create the subdirectory.  If the subdirectory
 * already exists, fall through quietly.
 *
 * isRedo indicates that we are creating an object during WAL replay.
 * In this case we will cope with the possibility of the tablespace
 * directory not being there either --- this could happen if we are
 * replaying an operation on a table in a subsequently-dropped tablespace.
 * We handle this by making a directory in the place where the tablespace
 * symlink would normally be.  This isn't an exact replay of course, but
 * it's the best we can do given the available information.
 *
 * If tablespaces are not supported, we still need it in case we have to
 * re-create a database subdirectory (of $PGDATA/base) during WAL replay.
 */
export function TablespaceCreateDbspace(spcOid: Oid, dbOid: Oid, isRedo: boolean): void {
  let dir: Ptr = null;
  // The global tablespace doesn't have per-database subdirectories, so
  // nothing to do for it.
  if (spcOid === GLOBALTABLESPACE_OID) {
    return;
  }
  dir = GetDatabasePath(dbOid, spcOid);
  const st = new stat_();
  if (stat(dir, st) < 0) {
    // Directory does not exist?
    if (errno === ENOENT) {
      // Acquire TablespaceCreateLock to ensure that no DROP TABLESPACE
      // or TablespaceCreateDbspace is running concurrently.
      LWLockAcquire(LWLockPadded.at(MainLWLockArray, 19).lock, LW_EXCLUSIVE);
      // Recheck to see if someone created the directory while we were
      // waiting for lock.
      if (stat(dir, st) === 0 && (st.st_mode & 61440) === 16384) {
        // Directory was created
      } else {
        // Directory creation failed?
        if (MakePGDirectory(dir) < 0) {
          // Failure other than not exists or not in WAL replay?
          if (errno !== ENOENT || !isRedo) {
            throw ereport(21, $c, 158, 'TablespaceCreateDbspace')(errcode_for_file_access(), errmsg("could not create directory \"%s\": %m", dir));
          }
          // During WAL replay, it's conceivable that several levels
          // of directories are missing if tablespaces are dropped
          // further ahead of the WAL stream than we're currently
          // replaying.  An easy way forward is to create them as
          // plain directories and hope they are removed by further
          // WAL replay if necessary.  If this also fails, there is
          // trouble we cannot get out of, so just report that and
          // bail out.
          if (pg_mkdir_p(dir, pg_dir_create_mode) < 0) {
            throw ereport(21, $c, 174, 'TablespaceCreateDbspace')(errcode_for_file_access(), errmsg("could not create directory \"%s\": %m", dir));
          }
        }
      }
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 19).lock);
    } else {
      throw ereport(21, $c, 185, 'TablespaceCreateDbspace')(errcode_for_file_access(), errmsg("could not stat directory \"%s\": %m", dir));
    }
  } else {
    // Is it not a directory?
    if (!((st.st_mode & 61440) === 16384)) {
      throw ereport(21, $c, 194, 'TablespaceCreateDbspace')(errcode(151027844), errmsg("\"%s\" exists but is not a directory", dir));
    }
  }
  pfree(dir);
}

/**
 * Create a table space
 *
 * Only superusers can create a tablespace. This seems a reasonable restriction
 * since we're determining the system layout and, anyway, we probably have
 * root if we're doing this kind of activity
 */
export function CreateTableSpace(stmt: CreateTableSpaceStmt): Oid {
  let rel: RelationData = null;
  let tuple: HeapTupleData = null;
  let tablespaceoid: Oid = 0;
  let location: Ptr = null;
  let ownerId: Oid = 0;
  let newOptions: Datum = 0;
  let in_place: boolean = false;
  // Must be superuser
  if (!superuser()) {
    throw ereport(21, $c, 225, 'CreateTableSpace')(errcode(16797828), errmsg("permission denied to create tablespace \"%s\"", stmt.tablespacename), errhint("Must be superuser to create a tablespace."));
  }
  // However, the eventual owner of the tablespace need not be
  if (stmt.owner) {
    ownerId = get_rolespec_oid(stmt.owner, false);
  } else {
    ownerId = GetUserId();
  }
  // Unix-ify the offered path, and strip any trailing slashes
  location = pstrdup(stmt.location);
  canonicalize_path(location);
  // disallow quotes, else CREATE DATABASE would be at risk
  if (strchr(location, 39 /* ''' */)) {
    throw ereport(21, $c, 243, 'CreateTableSpace')(errcode(33579140), errmsg("tablespace location cannot contain single quotes"));
  }
  // Report error if name has \n or \r character.
  if (strpbrk(stmt.tablespacename, $("\n\r"))) {
    throw ereport(21, $c, 249, 'CreateTableSpace')(errcode(50856066), errmsg("tablespace name \"%s\" contains a newline or carriage return character", stmt.tablespacename));
  }
  in_place = allow_in_place_tablespaces && strlen(location) === 0;
  // Allowing relative paths seems risky
  //
  // This also helps us ensure that location is not empty or whitespace,
  // unless specifying a developer-only in-place tablespace.
  if (!in_place && location.$m.i8[location.$o] !== 47 /* \x2f */) {
    throw ereport(21, $c, 262, 'CreateTableSpace')(errcode(117833860), errmsg("tablespace location must be an absolute path"));
  }
  // Check that location isn't too long. Remember that we're going to append
  // 'PG_XXX/<dboid>/<relid>_<fork>.<nnn>'.  FYI, we never actually
  // reference the whole path here, but MakePGDirectory() uses the first two
  // parts.
  if (strlen(location) + 1 + strlen($("PG_19_202610061")) + 1 + OIDCHARS + 1 + OIDCHARS + 1 + FORKNAMECHARS + 1 + OIDCHARS > MAXPGPATH) {
    throw ereport(21, $c, 274, 'CreateTableSpace')(errcode(117833860), errmsg("tablespace location \"%s\" is too long", location));
  }
  // Warn if the tablespace is in the data directory.
  if (path_is_prefix_of_path(DataDir, location)) {
    ereport(19, $c, 281, 'CreateTableSpace')?.(errcode(117833860), errmsg("tablespace location should not be inside the data directory"));
  }
  // Disallow creation of tablespaces named "pg_xxx"; we reserve this
  // namespace for system purposes.
  if (!allowSystemTableMods && IsReservedName(stmt.tablespacename)) {
    throw ereport(21, $c, 290, 'CreateTableSpace')(errcode(151818372), errmsg("unacceptable tablespace name \"%s\"", stmt.tablespacename), errdetail("The prefix \"pg_\" is reserved for system tablespaces."));
  }
  // If built with appropriate switch, whine when regression-testing
  // conventions for tablespace names are violated.
  // Check that there is no other tablespace by this name.  (The unique
  // index would catch this anyway, but might as well give a friendlier
  // message.)
  if (get_tablespace_oid(stmt.tablespacename, true) !== 0) {
    throw ereport(21, $c, 311, 'CreateTableSpace')(errcode(290948), errmsg("tablespace \"%s\" already exists", stmt.tablespacename));
  }
  // Insert tuple into pg_tablespace.  The purpose of doing this first is to
  // lock the proposed tablename against other would-be creators. The
  // insertion will roll back if we find problems below.
  rel = table_open(TableSpaceRelationId, RowExclusiveLock);
  if (IsBinaryUpgrade) {
    // Use binary-upgrade override for tablespace oid
    if (binary_upgrade_next_pg_tablespace_oid === 0) {
      throw ereport(21, $c, 327, 'CreateTableSpace')(errcode(50856066), errmsg("pg_tablespace OID value not set when in binary upgrade mode"));
    }
    tablespaceoid = binary_upgrade_next_pg_tablespace_oid;
    binary_upgrade_next_pg_tablespace_oid = InvalidOid;
  } else {
    tablespaceoid = GetNewOidWithIndex(rel, TablespaceOidIndexId, Anum_pg_tablespace_oid);
  }
  const values = newArray<Datum>(5, 0);
  values[Anum_pg_tablespace_oid - 1] = ObjectIdGetDatum(tablespaceoid);
  values[Anum_pg_tablespace_spcname - 1] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(stmt.tablespacename));
  values[Anum_pg_tablespace_spcowner - 1] = ObjectIdGetDatum(ownerId);
  const nulls = padArray(newArray(5, false), [false]);
  nulls[Anum_pg_tablespace_spcacl - 1] = true;
  // Generate new proposed spcoptions (text array)
  newOptions = transformRelOptions(0, stmt.options, null, null, false, false);
  tablespace_reloptions(newOptions, true);
  if (newOptions !== 0) {
    values[Anum_pg_tablespace_spcoptions - 1] = newOptions;
  } else {
    nulls[Anum_pg_tablespace_spcoptions - 1] = true;
  }
  tuple = heap_form_tuple(rel.rd_att, values, nulls);
  CatalogTupleInsert(rel, tuple);
  heap_freetuple(tuple);
  // Record dependency on owner
  recordDependencyOnOwner(TableSpaceRelationId, tablespaceoid, ownerId);
  // Post creation hook for new tablespace
  if (object_access_hook) {
    RunObjectPostCreateHook(1213, tablespaceoid, 0, false);
  }
  create_tablespace_directories(location, tablespaceoid);
  {
    // Record the filesystem change in XLOG
    const xlrec = xl_tblspc_create_rec.alloc();
    xlrec.ts_id = tablespaceoid;
    XLogBeginInsert();
    XLogRegisterData(xlrec, 4 /* ts_path */);
    XLogRegisterData(location, strlen(location) + 1 >>> 0);
    XLogInsert(RM_TBLSPC_ID, XLOG_TBLSPC_CREATE);
  }
  // Force synchronous commit, to minimize the window between creating the
  // symlink on-disk and marking the transaction committed.  It's not great
  // that there is any window at all, but definitely we don't want to make
  // it larger than necessary.
  ForceSyncCommit();
  pfree(location);
  // We keep the lock on pg_tablespace until commit
  table_close(rel, NoLock);
  return tablespaceoid;
}

/**
 * Drop a table space
 *
 * Be careful to check that the tablespace is empty.
 */
export function DropTableSpace(stmt: DropTableSpaceStmt): void {
  const tablespacename: Ptr = stmt.tablespacename;
  let scandesc: TableScanDescData = null;
  let rel: RelationData = null;
  let tuple: HeapTupleData = null;
  let spcform: FormData_pg_tablespace = null;
  let tablespaceoid: Oid = 0;
  const detail = [null] as Arr<Ptr>;
  const detail_log = [null] as Arr<Ptr>;
  // Find the target tuple
  rel = table_open(TableSpaceRelationId, RowExclusiveLock);
  const entry = allocArray(ScanKeyData, 1);
  ScanKeyInit(entry[0], Anum_pg_tablespace_spcname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(tablespacename));
  scandesc = table_beginscan_catalog(rel, 1, firstOf(entry));
  tuple = heap_getnext(scandesc, ForwardScanDirection);
  if (tuple === null) {
    if (!stmt.missing_ok) {
      throw ereport(21, $c, 432, 'DropTableSpace')(errcode(67137668), errmsg("tablespace \"%s\" does not exist", tablespacename));
    } else {
      ereport(18, $c, 439, 'DropTableSpace')?.(errmsg("tablespace \"%s\" does not exist, skipping", tablespacename));
      table_endscan(scandesc);
      table_close(rel, NoLock);
    }
    return;
  }
  spcform = FormData_pg_tablespace.of(GETSTRUCT(tuple));
  tablespaceoid = spcform.oid;
  // Must be tablespace owner
  if (!object_ownercheck(TableSpaceRelationId, tablespaceoid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_TABLESPACE, tablespacename);
  }
  // Disallow drop of the standard tablespaces, even by superuser
  if (IsPinnedObject(TableSpaceRelationId, tablespaceoid)) {
    aclcheck_error(ACLCHECK_NO_PRIV, OBJECT_TABLESPACE, tablespacename);
  }
  // Prevent new shared dependencies while we drop the tablespace.
  LockSharedObject(TableSpaceRelationId, tablespaceoid, 0, AccessExclusiveLock);
  // Check for pg_shdepend entries depending on this tablespace
  if (checkSharedDependencies(TableSpaceRelationId, tablespaceoid, detail, detail_log)) {
    throw ereport(21, $c, 468, 'DropTableSpace')(errcode(16909442), errmsg("tablespace \"%s\" cannot be dropped because some objects depend on it", tablespacename), errdetail_internal("%s", detail[0]), errdetail_log("%s", detail_log[0]));
  }
  // DROP hook for the tablespace being removed
  if (object_access_hook) {
    RunObjectDropHook(1213, tablespaceoid, 0, 0);
  }
  // Remove the pg_tablespace tuple (this will roll back if we fail below)
  CatalogTupleDelete(rel, tuple.t_self);
  table_endscan(scandesc);
  // Remove any comments or security labels on this tablespace.
  DeleteSharedComments(tablespaceoid, TableSpaceRelationId);
  DeleteSharedSecurityLabel(tablespaceoid, TableSpaceRelationId);
  // Remove dependency on owner.
  deleteSharedDependencyRecordsFor(TableSpaceRelationId, tablespaceoid, 0);
  // Acquire TablespaceCreateLock to ensure that no TablespaceCreateDbspace
  // is running concurrently.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 19).lock, LW_EXCLUSIVE);
  // Try to remove the physical infrastructure.
  if (!destroy_tablespace_directories(tablespaceoid, false)) {
    // Not all files deleted?  However, there can be lingering empty files
    // in the directories, left behind by for example DROP TABLE, that
    // have been scheduled for deletion at next checkpoint (see comments
    // in mdunlink() for details).  We could just delete them immediately,
    // but we can't tell them apart from important data files that we
    // mustn't delete.  So instead, we force a checkpoint which will clean
    // out any lingering files, and try again.
    RequestCheckpoint(CHECKPOINT_FAST | CHECKPOINT_FORCE | CHECKPOINT_WAIT);
    // On Windows, an unlinked file persists in the directory listing
    // until no process retains an open handle for the file.  The DDL
    // commands that schedule files for unlink send invalidation messages
    // directing other PostgreSQL processes to close the files, but
    // nothing guarantees they'll be processed in time.  So, we'll also
    // use a global barrier to ask all backends to close all files, and
    // wait until they're finished.
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 19).lock);
    WaitForProcSignalBarrier(EmitProcSignalBarrier(PROCSIGNAL_BARRIER_SMGRRELEASE));
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 19).lock, LW_EXCLUSIVE);
    // And now try again.
    if (!destroy_tablespace_directories(tablespaceoid, false)) {
      // Still not empty, the files must be important then
      throw ereport(21, $c, 535, 'DropTableSpace')(errcode(325), errmsg("tablespace \"%s\" is not empty", tablespacename));
    }
  }
  {
    // Record the filesystem change in XLOG
    const xlrec = xl_tblspc_drop_rec.alloc();
    xlrec.ts_id = tablespaceoid;
    XLogBeginInsert();
    XLogRegisterData(xlrec, xl_tblspc_drop_rec.$size);
    XLogInsert(RM_TBLSPC_ID, XLOG_TBLSPC_DROP);
  }
  // Note: because we checked that the tablespace was empty, there should be
  // no need to worry about flushing shared buffers or free space map
  // entries for relations in the tablespace.
  // Force synchronous commit, to minimize the window between removing the
  // files on-disk and marking the transaction committed.  It's not great
  // that there is any window at all, but definitely we don't want to make
  // it larger than necessary.
  ForceSyncCommit();
  // Allow TablespaceCreateDbspace again.
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 19).lock);
  // We keep the lock on pg_tablespace until commit
  table_close(rel, NoLock);
}

/**
 * create_tablespace_directories
 *
 * Attempt to create filesystem infrastructure linking $PGDATA/pg_tblspc/
 * to the specified directory
 */
export function create_tablespace_directories(location: Ptr, tablespaceoid: Oid): void {
  let linkloc: Ptr = null;
  let location_with_version_dir: Ptr = null;
  let in_place: boolean = false;
  linkloc = psprintf("%s/%u", "pg_tblspc", tablespaceoid);
  // If we're asked to make an 'in place' tablespace, create the directory
  // directly where the symlink would normally go.  This is a developer-only
  // option for now, to facilitate regression testing.
  in_place = strlen(location) === 0;
  if (in_place) {
    if (MakePGDirectory(linkloc) < 0 && errno !== EEXIST) {
      throw ereport(21, $c, 604, 'create_tablespace_directories')(errcode_for_file_access(), errmsg("could not create directory \"%s\": %m", linkloc));
    }
  }
  location_with_version_dir = psprintf("%s/%s", in_place ? linkloc : location, "PG_19_202610061");
  // Attempt to coerce target directory to safe permissions.  If this fails,
  // it doesn't exist or has the wrong owner.  Not needed for in-place mode,
  // because in that case we created the directory with the desired
  // permissions.
  if (!in_place && chmod(location, pg_dir_create_mode >>> 0) !== 0) {
    if (errno === ENOENT) {
      throw ereport(21, $c, 622, 'create_tablespace_directories')(errcode(16908805), errmsg("directory \"%s\" does not exist", location), InRecovery ? errhint("Create this directory for the tablespace before restarting the server.") : 0);
    } else {
      throw ereport(21, $c, 628, 'create_tablespace_directories')(errcode_for_file_access(), errmsg("could not set permissions on directory \"%s\": %m", location));
    }
  }
  const st = new stat_();
  // The creation of the version directory prevents more than one tablespace
  // in a single location.  This imitates TablespaceCreateDbspace(), but it
  // ignores concurrency and missing parent directories.  The chmod() would
  // have failed in the absence of a parent.  pg_tablespace_spcname_index
  // prevents concurrency.
  if (stat(location_with_version_dir, st) < 0) {
    if (errno !== ENOENT) {
      throw ereport(21, $c, 644, 'create_tablespace_directories')(errcode_for_file_access(), errmsg("could not stat directory \"%s\": %m", location_with_version_dir));
    } else if (MakePGDirectory(location_with_version_dir) < 0) {
      throw ereport(21, $c, 649, 'create_tablespace_directories')(errcode_for_file_access(), errmsg("could not create directory \"%s\": %m", location_with_version_dir));
    }
  } else if (!((st.st_mode & 61440) === 16384)) {
    throw ereport(21, $c, 655, 'create_tablespace_directories')(errcode(151027844), errmsg("\"%s\" exists but is not a directory", location_with_version_dir));
  } else if (!InRecovery) {
    throw ereport(21, $c, 660, 'create_tablespace_directories')(errcode(100663621), errmsg("directory \"%s\" already in use as a tablespace", location_with_version_dir));
  }
  // In recovery, remove old symlink, in case it points to the wrong place.
  if (!in_place && InRecovery) {
    remove_tablespace_symlink(linkloc);
  }
  // Create the symlink under PGDATA
  if (!in_place && symlink(location, linkloc) < 0) {
    throw ereport(21, $c, 675, 'create_tablespace_directories')(errcode_for_file_access(), errmsg("could not create symbolic link \"%s\": %m", linkloc));
  }
  pfree(linkloc);
  pfree(location_with_version_dir);
}

/**
 * destroy_tablespace_directories
 *
 * Attempt to remove filesystem infrastructure for the tablespace.
 *
 * 'redo' indicates we are redoing a drop from XLOG; in that case we should
 * not throw an ERROR for problems, just LOG them.  The worst consequence of
 * not removing files here would be failure to release some disk space, which
 * does not justify throwing an error that would require manual intervention
 * to get the database running again.
 *
 * Returns true if successful, false if some subdirectory is not empty
 */
export function destroy_tablespace_directories(tablespaceoid: Oid, redo: boolean): boolean {
  let linkloc: Ptr = null;
  let linkloc_with_version_dir: Ptr = null;
  let dirdesc: DIR = null;
  let de: dirent = null;
  let subfile: Ptr = null;
  let st: stat_;
  remove_symlink: {
    st = new stat_();
    linkloc_with_version_dir = psprintf("%s/%u/%s", "pg_tblspc", tablespaceoid, "PG_19_202610061");
    // Check if the tablespace still contains any files.  We try to rmdir each
    // per-database directory we find in it.  rmdir failure implies there are
    // still files in that subdirectory, so give up.  (We do not have to worry
    // about undoing any already completed rmdirs, since the next attempt to
    // use the tablespace from that database will simply recreate the
    // subdirectory via TablespaceCreateDbspace.)
    //
    // Since we hold TablespaceCreateLock, no one else should be creating any
    // fresh subdirectories in parallel. It is possible that new files are
    // being created within subdirectories, though, so the rmdir call could
    // fail.  Worst consequence is a less friendly error message.
    //
    // If redo is true then ENOENT is a likely outcome here, and we allow it
    // to pass without comment.  In normal operation we still allow it, but
    // with a warning.  This is because even though ProcessUtility disallows
    // DROP TABLESPACE in a transaction block, it's possible that a previous
    // DROP failed and rolled back after removing the tablespace directories
    // and/or symlink.  We want to allow a new DROP attempt to succeed at
    // removing the catalog entries (and symlink if still present), so we
    // should not give a hard error here.
    dirdesc = AllocateDir(linkloc_with_version_dir);
    if (dirdesc === null) {
      if (errno === ENOENT) {
        if (!redo) {
          ereport(19, $c, 739, 'destroy_tablespace_directories')?.(errcode_for_file_access(), errmsg("could not open directory \"%s\": %m", linkloc_with_version_dir));
        }
        // The symlink might still exist, so go try to remove it
        break remove_symlink;
      } else if (redo) {
        // in redo, just log other types of error
        ereport(15, $c, 749, 'destroy_tablespace_directories')?.(errcode_for_file_access(), errmsg("could not open directory \"%s\": %m", linkloc_with_version_dir));
        pfree(linkloc_with_version_dir);
        return false;
      }
      // else let ReadDir report the error
    }
    while ((de = ReadDir(dirdesc, linkloc_with_version_dir)) !== null) {
      if (strcmp(de.d_name, $(".")) === 0 || strcmp(de.d_name, $("..")) === 0) {
        continue;
      }
      subfile = psprintf("%s/%s", linkloc_with_version_dir, de.d_name);
      // This check is just to deliver a friendlier error message
      if (!redo && !directory_is_empty(subfile)) {
        FreeDir(dirdesc);
        pfree(subfile);
        pfree(linkloc_with_version_dir);
        return false;
      }
      // remove empty directory
      if (rmdir(subfile) < 0) {
        ereport(redo ? 15 : 21, $c, 778, 'destroy_tablespace_directories')?.(errcode_for_file_access(), errmsg("could not remove directory \"%s\": %m", subfile));
      }
      pfree(subfile);
    }
    FreeDir(dirdesc);
    // remove version directory
    if (rmdir(linkloc_with_version_dir) < 0) {
      ereport(redo ? 15 : 21, $c, 791, 'destroy_tablespace_directories')?.(errcode_for_file_access(), errmsg("could not remove directory \"%s\": %m", linkloc_with_version_dir));
      pfree(linkloc_with_version_dir);
      return false;
    }
  }
  // Try to remove the symlink.  We must however deal with the possibility
  // that it's a directory instead of a symlink --- this could happen during
  // WAL replay (see TablespaceCreateDbspace).
  //
  // Note: in the redo case, we'll return true if this final step fails;
  // there's no point in retrying it.  Also, ENOENT should provoke no more
  // than a warning.
  linkloc = pstrdup(linkloc_with_version_dir);
  get_parent_directory(linkloc);
  if (lstat(linkloc, st) < 0) {
    const saved_errno: number = errno;
    ereport(redo ? 15 : saved_errno === 2 ? 19 : 21, $c, 815, 'destroy_tablespace_directories')?.(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", linkloc));
  } else if ((st.st_mode & 61440) === 16384) {
    if (rmdir(linkloc) < 0) {
      const saved_errno: number = errno;
      ereport(redo ? 15 : saved_errno === 2 ? 19 : 21, $c, 826, 'destroy_tablespace_directories')?.(errcode_for_file_access(), errmsg("could not remove directory \"%s\": %m", linkloc));
    }
  } else if ((st.st_mode & 61440) === 40960) {
    if (unlink(linkloc) < 0) {
      const saved_errno: number = errno;
      ereport(redo ? 15 : saved_errno === 2 ? 19 : 21, $c, 838, 'destroy_tablespace_directories')?.(errcode_for_file_access(), errmsg("could not remove symbolic link \"%s\": %m", linkloc));
    }
  } else {
    // Refuse to remove anything that's not a directory or symlink
    ereport(redo ? 15 : 21, $c, 847, 'destroy_tablespace_directories')?.(errcode(325), errmsg("\"%s\" is not a directory or symbolic link", linkloc));
  }
  pfree(linkloc_with_version_dir);
  pfree(linkloc);
  return true;
}

/**
 * Check if a directory is empty.
 *
 * This probably belongs somewhere else, but not sure where...
 */
export function directory_is_empty(path: Ptr): boolean {
  let dirdesc: DIR = null;
  let de: dirent = null;
  dirdesc = AllocateDir(path);
  while ((de = ReadDir(dirdesc, path)) !== null) {
    if (strcmp(de.d_name, $(".")) === 0 || strcmp(de.d_name, $("..")) === 0) {
      continue;
    }
    FreeDir(dirdesc);
    return false;
  }
  FreeDir(dirdesc);
  return true;
}

/**
 * remove_tablespace_symlink
 *
 * This function removes symlinks in pg_tblspc.  On Windows, junction points
 * act like directories so we must be able to apply rmdir.  This function
 * works like the symlink removal code in destroy_tablespace_directories,
 * except that failure to remove is always an ERROR.  But if the file doesn't
 * exist at all, that's OK.
 */
export function remove_tablespace_symlink(linkloc: Ptr): void {
  const st = new stat_();
  if (lstat(linkloc, st) < 0) {
    if (errno === ENOENT) {
      return;
    }
    throw ereport(21, $c, 904, 'remove_tablespace_symlink')(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", linkloc));
  }
  if ((st.st_mode & 61440) === 16384) {
    // This will fail if the directory isn't empty, but not if it's a
    // junction point.
    if (rmdir(linkloc) < 0 && errno !== ENOENT) {
      throw ereport(21, $c, 916, 'remove_tablespace_symlink')(errcode_for_file_access(), errmsg("could not remove directory \"%s\": %m", linkloc));
    }
  } else if ((st.st_mode & 61440) === 40960) {
    if (unlink(linkloc) < 0 && errno !== ENOENT) {
      throw ereport(21, $c, 924, 'remove_tablespace_symlink')(errcode_for_file_access(), errmsg("could not remove symbolic link \"%s\": %m", linkloc));
    }
  } else {
    // Refuse to remove anything that's not a directory or symlink
    throw ereport(21, $c, 932, 'remove_tablespace_symlink')(errcode(325), errmsg("\"%s\" is not a directory or symbolic link", linkloc));
  }
}

/** Rename a tablespace */
export function RenameTableSpace(oldname: Ptr, newname: Ptr): ObjectAddress {
  let tspId: Oid = 0;
  let rel: RelationData = null;
  let scan: TableScanDescData = null;
  let tup: HeapTupleData = null;
  let newtuple: HeapTupleData = null;
  let newform: FormData_pg_tablespace = null;
  // Search pg_tablespace
  rel = table_open(TableSpaceRelationId, RowExclusiveLock);
  const entry = allocArray(ScanKeyData, 1);
  ScanKeyInit(entry[0], Anum_pg_tablespace_spcname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(oldname));
  scan = table_beginscan_catalog(rel, 1, firstOf(entry));
  tup = heap_getnext(scan, ForwardScanDirection);
  if (tup === null) {
    throw ereport(21, $c, 964, 'RenameTableSpace')(errcode(67137668), errmsg("tablespace \"%s\" does not exist", oldname));
  }
  newtuple = heap_copytuple(tup);
  newform = FormData_pg_tablespace.of(GETSTRUCT(newtuple));
  tspId = newform.oid;
  table_endscan(scan);
  // Lock the tablespace before updating its catalog tuple.
  shdepLockAndCheckObject(TableSpaceRelationId, tspId);
  // Must be owner
  if (!object_ownercheck(TableSpaceRelationId, tspId, GetUserId())) {
    aclcheck_error(ACLCHECK_NO_PRIV, OBJECT_TABLESPACE, oldname);
  }
  // Validate new name
  if (!allowSystemTableMods && IsReservedName(newname)) {
    throw ereport(21, $c, 984, 'RenameTableSpace')(errcode(151818372), errmsg("unacceptable tablespace name \"%s\"", newname), errdetail("The prefix \"pg_\" is reserved for system tablespaces."));
  }
  // Report error if name has \n or \r character.
  if (strpbrk(newname, $("\n\r"))) {
    throw ereport(21, $c, 991, 'RenameTableSpace')(errcode(50856066), errmsg("tablespace name \"%s\" contains a newline or carriage return character", newname));
  }
  // If built with appropriate switch, whine when regression-testing
  // conventions for tablespace names are violated.
  // Make sure the new name doesn't exist
  ScanKeyInit(entry[0], Anum_pg_tablespace_spcname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(newname));
  scan = table_beginscan_catalog(rel, 1, firstOf(entry));
  tup = heap_getnext(scan, ForwardScanDirection);
  if (tup !== null) {
    throw ereport(21, $c, 1012, 'RenameTableSpace')(errcode(290948), errmsg("tablespace \"%s\" already exists", newname));
  }
  table_endscan(scan);
  // OK, update the entry
  namestrcpy(newform.spcname, newname);
  CatalogTupleUpdate(rel, newtuple.t_self, newtuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(1213, tspId, 0, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 1213;
  address.objectId = tspId;
  address.objectSubId = 0;
  table_close(rel, NoLock);
  return address;
}

/** Alter table space options */
export function AlterTableSpaceOptions(stmt: AlterTableSpaceOptionsStmt): Oid {
  let rel: RelationData = null;
  let scandesc: TableScanDescData = null;
  let tup: HeapTupleData = null;
  let tablespaceoid: Oid = 0;
  let datum: Datum = 0;
  let newOptions: Datum = 0;
  const isnull = [false];
  let newtuple: HeapTupleData = null;
  // Search pg_tablespace
  rel = table_open(TableSpaceRelationId, RowExclusiveLock);
  const entry = allocArray(ScanKeyData, 1);
  ScanKeyInit(entry[0], Anum_pg_tablespace_spcname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(stmt.tablespacename));
  scandesc = table_beginscan_catalog(rel, 1, firstOf(entry));
  tup = heap_getnext(scandesc, ForwardScanDirection);
  if (tup === null) {
    throw ereport(21, $c, 1062, 'AlterTableSpaceOptions')(errcode(67137668), errmsg("tablespace \"%s\" does not exist", stmt.tablespacename));
  }
  tup = heap_copytuple(tup);
  tablespaceoid = FormData_pg_tablespace.of(GETSTRUCT(tup)).oid;
  table_endscan(scandesc);
  // Lock the tablespace before updating its catalog tuple.
  shdepLockAndCheckObject(TableSpaceRelationId, tablespaceoid);
  // Must be owner of the existing object
  if (!object_ownercheck(TableSpaceRelationId, tablespaceoid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_TABLESPACE, stmt.tablespacename);
  }
  // Generate new proposed spcoptions (text array)
  datum = heap_getattr(tup, Anum_pg_tablespace_spcoptions, rel.rd_att, isnull);
  newOptions = transformRelOptions(isnull[0] ? 0 : datum, stmt.options, null, null, false, stmt.isReset);
  tablespace_reloptions(newOptions, true);
  const repl_null = newArray(5, false);
  // Build new tuple.
  fillAs(repl_null, "bool", 0, 5);
  const repl_repl = newArray(5, false);
  fillAs(repl_repl, "bool", 0, 5);
  const repl_val = newArray<Datum>(5, 0);
  if (newOptions !== 0) {
    repl_val[Anum_pg_tablespace_spcoptions - 1] = newOptions;
  } else {
    repl_null[Anum_pg_tablespace_spcoptions - 1] = true;
  }
  repl_repl[Anum_pg_tablespace_spcoptions - 1] = true;
  newtuple = heap_modify_tuple(tup, rel.rd_att, repl_val, repl_null, repl_repl);
  // Update system catalog.
  CatalogTupleUpdate(rel, newtuple.t_self, newtuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(1213, tablespaceoid, 0, 0, false);
  }
  heap_freetuple(newtuple);
  heap_freetuple(tup);
  table_close(rel, NoLock);
  return tablespaceoid;
}

// Routines for handling the GUC variable 'default_tablespace'.

/** check_hook: validate new default_tablespace */
export function check_default_tablespace(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  // If we aren't inside a transaction, or connected to a database, we
  // cannot do the catalog accesses necessary to verify the name.  Must
  // accept the value on faith.
  if (IsTransactionState() && MyDatabaseId !== InvalidOid) {
    if (newval[0].$i8(0) !== 0 /* \x0 */ && !(get_tablespace_oid(newval[0], true) !== 0)) {
      // When source == PGC_S_TEST, don't throw a hard error for a
      // nonexistent tablespace, only a NOTICE.  See comments in guc.h.
      if (source === PGC_S_TEST) {
        ereport(18, $c, 1135, 'check_default_tablespace')?.(errcode(67137668), errmsg("tablespace \"%s\" does not exist", newval[0]));
      } else {
        pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Tablespace \"%s\" does not exist.", newval[0]));
        return false;
      }
    }
  }
  return true;
}

/**
 * GetDefaultTablespace -- get the OID of the current default tablespace
 *
 * Temporary objects have different default tablespaces, hence the
 * relpersistence parameter must be specified.  Also, for partitioned tables,
 * we disallow specifying the database default, so that needs to be specified
 * too.
 *
 * May return InvalidOid to indicate "use the database's default tablespace".
 *
 * Note that caller is expected to check appropriate permissions for any
 * result other than InvalidOid.
 *
 * This exists to hide (and possibly optimize the use of) the
 * default_tablespace GUC variable.
 */
export function GetDefaultTablespace(relpersistence: number, partitioned: boolean): Oid {
  let result: Oid = 0;
  // The temp-table case is handled elsewhere
  if (relpersistence === RELPERSISTENCE_TEMP) {
    PrepareTempTablespaces();
    return GetNextTempTableSpace();
  }
  // Fast path for default_tablespace == ""
  if (default_tablespace === null || default_tablespace.$m.i8[default_tablespace.$o] === 0 /* \x0 */) {
    return InvalidOid;
  }
  // It is tempting to cache this lookup for more speed, but then we would
  // fail to detect the case where the tablespace was dropped since the GUC
  // variable was set.  Note also that we don't complain if the value fails
  // to refer to an existing tablespace; we just silently return InvalidOid,
  // causing the new object to be created in the database's tablespace.
  result = get_tablespace_oid(default_tablespace, true);
  // Allow explicit specification of database's default tablespace in
  // default_tablespace without triggering permissions checks.  Don't allow
  // specifying that when creating a partitioned table, however, since the
  // result is confusing.
  if (result === MyDatabaseTableSpace) {
    if (partitioned) {
      throw ereport(21, $c, 1202, 'GetDefaultTablespace')(errcode(1088), errmsg("cannot specify default tablespace for partitioned relations"));
    }
    result = InvalidOid;
  }
  return result;
}

// Routines for handling the GUC variable 'temp_tablespaces'.

// Array of OIDs to be passed to SetTempTablespaces()

/** check_hook: validate new temp_tablespaces */
export function check_temp_tablespaces(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  let rawname: Ptr = null;
  const namelist = [null] as Arr<List>;
  // Need a modifiable copy of string
  rawname = pstrdup(newval[0]);
  // Parse string into list of identifiers
  if (!SplitIdentifierString(rawname, 44 /* ',' */, namelist)) {
    // syntax error in name list
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("List syntax is invalid."));
    pfree(rawname);
    list_free(namelist[0]);
    return false;
  }
  // If we aren't inside a transaction, or connected to a database, we
  // cannot do the catalog accesses necessary to verify the name.  Must
  // accept the value on faith. Fortunately, there's then also no need to
  // pass the data to fd.c.
  if (IsTransactionState() && MyDatabaseId !== InvalidOid) {
    let myextra: temp_tablespaces_extra = null;
    let tblSpcs: Arr<Oid> = null;
    let numSpcs: number = 0;
    let l: ListCell = null;
    // temporary workspace until we are done verifying the list
    tblSpcs = numbers(Uint32Array, list_length(namelist[0]));
    numSpcs = 0;
    for (let l__state = { l: namelist[0], i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const curname: Ptr = l.ptr_value;
      let curoid: Oid = 0;
      let aclresult: AclResult = 0;
      // Allow an empty string (signifying database default)
      if (curname.$m.i8[curname.$o] === 0 /* \x0 */) {
        // InvalidOid signifies database's default tablespace
        tblSpcs[numSpcs++] = InvalidOid;
        continue;
      }
      // In an interactive SET command, we ereport for bad info.  When
      // source == PGC_S_TEST, don't throw a hard error for a
      // nonexistent tablespace, only a NOTICE.  See comments in guc.h.
      curoid = get_tablespace_oid(curname, source <= PGC_S_TEST);
      if (curoid === InvalidOid) {
        if (source === PGC_S_TEST) {
          ereport(18, $c, 1281, 'check_temp_tablespaces')?.(errcode(67137668), errmsg("tablespace \"%s\" does not exist", curname));
        }
        continue;
      }
      // Allow explicit specification of database's default tablespace
      // in temp_tablespaces without triggering permissions checks.
      if (curoid === MyDatabaseTableSpace) {
        // InvalidOid signifies database's default tablespace
        tblSpcs[numSpcs++] = InvalidOid;
        continue;
      }
      // Check permissions, similarly complaining only if interactive
      aclresult = object_aclcheck(TableSpaceRelationId, curoid, GetUserId(), 512n);
      if (aclresult !== ACLCHECK_OK) {
        if (source >= PGC_S_INTERACTIVE) {
          aclcheck_error(aclresult, OBJECT_TABLESPACE, curname);
        }
        continue;
      }
      tblSpcs[numSpcs++] = curoid;
    }
    // Now prepare an "extra" struct for assign_temp_tablespaces
    myextra = allocOf(temp_tablespaces_extra, 4 /* tblSpcs */ + numSpcs * 4);
    if (myextra === null) {
      return false;
    }
    myextra.numSpcs = numSpcs;
    copyNumbers(myextra.tblSpcs, 0, tblSpcs, 0, "u32", numSpcs * 4);
    extra[0] = myextra;
    pfree(typed(tblSpcs, "u32"));
  }
  pfree(rawname);
  list_free(namelist[0]);
  return true;
}

/** assign_hook: do extra actions as needed */
export function assign_temp_tablespaces(newval: Ptr, extra: any): void {
  const myextra: temp_tablespaces_extra = extra;
  // If check_temp_tablespaces was executed inside a transaction, then pass
  // the list it made to fd.c.  Otherwise, clear fd.c's list; we must be
  // still outside a transaction, or else restoring during transaction exit,
  // and in either case we can just let the next PrepareTempTablespaces call
  // make things sane.
  if (myextra) {
    SetTempTablespaces(myextra.tblSpcs, myextra.numSpcs);
  } else {
    SetTempTablespaces(null, 0);
  }
}

/**
 * PrepareTempTablespaces -- prepare to use temp tablespaces
 *
 * If we have not already done so in the current transaction, parse the
 * temp_tablespaces GUC variable and tell fd.c which tablespace(s) to use
 * for temp files.
 */
export function PrepareTempTablespaces(): void {
  let rawname: Ptr = null;
  const namelist = [null] as Arr<List>;
  let tblSpcs: Arr<Oid> = null;
  let numSpcs: number = 0;
  let l: ListCell = null;
  // No work if already done in current transaction
  if (TempTablespacesAreSet()) {
    return;
  }
  // Can't do catalog access unless within a transaction.  This is just a
  // safety check in case this function is called by low-level code that
  // could conceivably execute outside a transaction.  Note that in such a
  // scenario, fd.c will fall back to using the current database's default
  // tablespace, which should always be OK.
  if (!IsTransactionState()) {
    return;
  }
  // Need a modifiable copy of string
  rawname = pstrdup(temp_tablespaces);
  // Parse string into list of identifiers
  if (!SplitIdentifierString(rawname, 44 /* ',' */, namelist)) {
    // syntax error in name list
    SetTempTablespaces(null, 0);
    pfree(rawname);
    list_free(namelist[0]);
    return;
  }
  // Store tablespace OIDs in an array in TopTransactionContext
  tblSpcs = numbers(Uint32Array, list_length(namelist[0]));
  numSpcs = 0;
  for (let l__state = { l: namelist[0], i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const curname: Ptr = l.ptr_value;
    let curoid: Oid = 0;
    let aclresult: AclResult = 0;
    // Allow an empty string (signifying database default)
    if (curname.$m.i8[curname.$o] === 0 /* \x0 */) {
      // InvalidOid signifies database's default tablespace
      tblSpcs[numSpcs++] = InvalidOid;
      continue;
    }
    // Else verify that name is a valid tablespace name
    curoid = get_tablespace_oid(curname, true);
    if (curoid === InvalidOid) {
      // Skip any bad list elements
      continue;
    }
    // Allow explicit specification of database's default tablespace in
    // temp_tablespaces without triggering permissions checks.
    if (curoid === MyDatabaseTableSpace) {
      // InvalidOid signifies database's default tablespace
      tblSpcs[numSpcs++] = InvalidOid;
      continue;
    }
    // Check permissions similarly
    aclresult = object_aclcheck(TableSpaceRelationId, curoid, GetUserId(), 512n);
    if (aclresult !== ACLCHECK_OK) {
      continue;
    }
    tblSpcs[numSpcs++] = curoid;
  }
  SetTempTablespaces(tblSpcs, numSpcs);
  pfree(rawname);
  list_free(namelist[0]);
}

/**
 * get_tablespace_oid - given a tablespace name, look up the OID
 *
 * If missing_ok is false, throw an error if tablespace name not found.  If
 * true, just return InvalidOid.
 */
export function get_tablespace_oid(tablespacename: Ptr, missing_ok: boolean): Oid {
  let result: Oid = 0;
  let rel: RelationData = null;
  let scandesc: TableScanDescData = null;
  let tuple: HeapTupleData = null;
  // Search pg_tablespace.  We use a heapscan here even though there is an
  // index on name, on the theory that pg_tablespace will usually have just
  // a few entries and so an indexed lookup is a waste of effort.
  rel = table_open(TableSpaceRelationId, AccessShareLock);
  const entry = allocArray(ScanKeyData, 1);
  ScanKeyInit(entry[0], Anum_pg_tablespace_spcname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(tablespacename));
  scandesc = table_beginscan_catalog(rel, 1, firstOf(entry));
  tuple = heap_getnext(scandesc, ForwardScanDirection);
  // We assume that there can be at most one matching tuple
  if (tuple !== null) {
    result = FormData_pg_tablespace.of(GETSTRUCT(tuple)).oid;
  } else {
    result = InvalidOid;
  }
  table_endscan(scandesc);
  table_close(rel, AccessShareLock);
  if (result === 0 && !missing_ok) {
    throw ereport(21, $c, 1484, 'get_tablespace_oid')(errcode(67137668), errmsg("tablespace \"%s\" does not exist", tablespacename));
  }
  return result;
}

/**
 * get_tablespace_name - given a tablespace OID, look up the name
 *
 * Returns a palloc'd string, or NULL if no such tablespace.
 */
export function get_tablespace_name(spc_oid: Oid): Ptr {
  let result: Ptr = null;
  let rel: RelationData = null;
  let scandesc: TableScanDescData = null;
  let tuple: HeapTupleData = null;
  // Search pg_tablespace.  We use a heapscan here even though there is an
  // index on oid, on the theory that pg_tablespace will usually have just a
  // few entries and so an indexed lookup is a waste of effort.
  rel = table_open(TableSpaceRelationId, AccessShareLock);
  const entry = allocArray(ScanKeyData, 1);
  ScanKeyInit(entry[0], Anum_pg_tablespace_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(spc_oid));
  scandesc = table_beginscan_catalog(rel, 1, firstOf(entry));
  tuple = heap_getnext(scandesc, ForwardScanDirection);
  // We assume that there can be at most one matching tuple
  if (tuple !== null) {
    result = pstrdup(FormData_pg_tablespace.of(GETSTRUCT(tuple)).spcname.data);
  } else {
    result = null;
  }
  table_endscan(scandesc);
  table_close(rel, AccessShareLock);
  return result;
}

/** TABLESPACE resource manager's routines */
export function tblspc_redo(record: XLogReaderState): void {
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  // Backup blocks are not used in tblspc records
  if (info === XLOG_TBLSPC_CREATE) {
    const xlrec: xl_tblspc_create_rec = xl_tblspc_create_rec.of(record.record.main_data);
    const location: Ptr = xlrec.ts_path;
    create_tablespace_directories(location, xlrec.ts_id);
  } else if (info === XLOG_TBLSPC_DROP) {
    const xlrec: xl_tblspc_drop_rec = xl_tblspc_drop_rec.of(record.record.main_data);
    // Close all smgr fds in all backends.
    WaitForProcSignalBarrier(EmitProcSignalBarrier(PROCSIGNAL_BARRIER_SMGRRELEASE));
    // If we issued a WAL record for a drop tablespace it implies that
    // there were no files in it at all when the DROP was done. That means
    // that no permanent objects can exist in it at this point.
    //
    // It is possible for standby users to be using this tablespace as a
    // location for their temporary files, so if we fail to remove all
    // files then do conflict processing and try again, if currently
    // enabled.
    //
    // Other possible reasons for failure include bollixed file
    // permissions on a standby server when they were okay on the primary,
    // etc etc. There's not much we can do about that, so just remove what
    // we can and press on.
    if (!destroy_tablespace_directories(xlrec.ts_id, true)) {
      ResolveRecoveryConflictWithTablespace(xlrec.ts_id);
      // If we did recovery processing then hopefully the backends who
      // wrote temp files should have cleaned up and exited by now.  So
      // retry before complaining.  If we fail again, this is just a LOG
      // condition, because it's not worth throwing an ERROR for (as
      // that would crash the database and require manual intervention
      // before we could get past this WAL record on restart).
      if (!destroy_tablespace_directories(xlrec.ts_id, true)) {
        ereport(15, $c, 1586, 'tblspc_redo')?.(errcode(325), errmsg("directories for tablespace %u could not be removed", xlrec.ts_id), errhint("You can remove the directories manually if necessary."));
      }
    }
  } else {
    throw elog(24, $c, 1594, 'tblspc_redo')("tblspc_redo: unknown op code %u", info);
  }
}
