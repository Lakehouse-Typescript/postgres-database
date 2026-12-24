// dbcommands.c
//   Database management commands (create/drop database).
//
// Note: database creation/destruction commands use exclusive locks on
// the database objects (as expressed by LockSharedObject()) to avoid
// stepping on each others' toes.  Formerly we used table-level locks
// on pg_database, but that's too coarse-grained.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/dbcommands.c
import { heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { heap_getnext } from '../access/heap/heapam.ts';
import { HeapTupleSatisfiesVisibility } from '../access/heap/heapam_visibility.ts';
import { systable_beginscan, systable_endscan, systable_getnext, systable_inplace_update_begin, systable_inplace_update_finish } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { table_beginscan_catalog } from '../access/table/tableam.ts';
import { CommitTransactionCommand, ForceSyncCommit, PreventInTransactionBlock, StartTransactionCommand } from '../access/transam/xact.ts';
import { XLogFlush, XactLastRecEnd } from '../access/transam/xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterData } from '../access/transam/xloginsert.ts';
import { reachedConsistency } from '../access/transam/xlogrecovery.ts';
import { XLogDropDatabase, standbyState } from '../access/transam/xlogutils.ts';
import { aclcheck_error, object_aclcheck, object_ownercheck } from '../catalog/aclchk.ts';
import { GetNewOidWithIndex } from '../catalog/catalog.ts';
import { CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate } from '../catalog/indexing.ts';
import { RunObjectDropHook, RunObjectPostAlterHook, RunObjectPostCreateHook, object_access_hook } from '../catalog/objectaccess.ts';
import { AlterSetting, DropSetting } from '../catalog/pg_db_role_setting.ts';
import { changeDependencyOnOwner, copyTemplateDependencies, dropDatabaseDependencies, recordDependencyOnOwner, shdepLockAndCheckObject } from '../catalog/pg_shdepend.ts';
import { CountDBSubscriptions } from '../catalog/pg_subscription.ts';
import { DeleteSharedComments } from './comment.ts';
import { defGetBoolean, defGetInt32, defGetObjectId, defGetString, errorConflictingDefElem } from './define.ts';
import { DeleteSharedSecurityLabel } from './seclabel.ts';
import { allow_in_place_tablespaces, directory_is_empty, get_tablespace_oid } from './tablespace.ts';
import { lappend, lappend_oid, list_free, list_free_deep } from '../nodes/list.ts';
import { parser_errposition } from '../parser/parse_node.ts';
import { RequestCheckpoint } from '../postmaster/checkpointer.ts';
import { ReplicationSlotsCountDBSlots, ReplicationSlotsDropDBSlots } from '../replication/slot.ts';
import { BufferGetBlockNumber, CreateAndCopyRelationData, DropDatabaseBuffers, FlushDatabaseBuffers, ReadBufferWithoutRelcache, UnlockReleaseBuffer } from '../storage/buffer/bufmgr.ts';
import { GetAccessStrategy } from '../storage/buffer/freelist.ts';
import { copydir } from '../storage/file/copydir.ts';
import { AllocateDir, CloseTransientFile, FreeDir, MakePGDirectory, OpenTransientFile, ReadDir, data_sync_elevel, fsync_fname, pg_fsync } from '../storage/file/fd.ts';
import { before_shmem_exit, cancel_before_shmem_exit } from '../storage/ipc/ipc.ts';
import { CountOtherDBBackends, TerminateOtherDBBackends } from '../storage/ipc/procarray.ts';
import { EmitProcSignalBarrier, WaitForProcSignalBarrier } from '../storage/ipc/procsignal.ts';
import { ResolveRecoveryConflictWithDatabase } from '../storage/ipc/standby.ts';
import { LockRelationId, LockSharedObject, LockSharedObjectForSession, LockTuple, UnlockRelationId, UnlockSharedObject, UnlockSharedObjectForSession, UnlockTuple } from '../storage/lmgr/lmgr.ts';
import { ForgetDatabaseSyncRequests } from '../storage/smgr/md.ts';
import { smgrclose, smgrnblocks, smgropen } from '../storage/smgr/smgr.ts';
import { pgstat_drop_database } from '../utils/activity/pgstat_database.ts';
import { aclnewowner, check_can_set_role, get_role_oid } from '../utils/adt/acl.ts';
import { namein, namestrcpy } from '../utils/adt/name.ts';
import { builtin_validate_locale, check_locale, get_collation_actual_version, icu_language_tag, icu_validate_locale, icu_validation_level } from '../utils/adt/pg_locale.ts';
import { quote_identifier } from '../utils/adt/ruleutils.ts';
import { cstring_to_text, text_to_cstring } from '../utils/adt/varlena.ts';
import { get_database_name } from '../utils/cache/lsyscache.ts';
import { RelationMapCopy, RelationMapOidToFilenumberForDatabase } from '../utils/cache/relmapper.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheLockedCopy1, SysCacheGetAttr, SysCacheGetAttrNotNull } from '../utils/cache/syscache.ts';
import { errcode, errcode_for_file_access, errdetail, errdetail_plural, errhint, errmsg } from '../utils/error/elog.ts';
import { DirectFunctionCall1Coll, pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { CritSectionCount, IsBinaryUpgrade, MyDatabaseId, allowSystemTableMods, set_CritSectionCount } from '../utils/init/globals.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { InjectionPointRun } from '../utils/misc/injection_point.ts';
import { superuser } from '../utils/misc/superuser.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { GetLatestSnapshot, PopActiveSnapshot, RegisterSnapshot, UnregisterSnapshot } from '../utils/time/snapmgr.ts';
import { is_encoding_supported_by_icu, pg_encoding_to_char_private, pg_valid_server_encoding_private } from '../../common/encnames.ts';
import { pg_dir_create_mode } from '../../common/file_perm.ts';
import { GetDatabasePath } from '../../common/relpath.ts';
import { rmtree } from '../../common/rmtree.ts';
import { HeapTupleData } from '../../include/access/htup.ts';
import { HeapTupleHeaderData } from '../../include/access/htup_details.ts';
import { GETSTRUCT, heap_getattr } from '../../include/access/htup_details.inline.ts';
import { InvalidMultiXactId } from '../../include/access/multixact.ts';
import { RM_DBASE_ID } from '../../include/access/rmgr.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { table_endscan } from '../../include/access/tableam.inline.ts';
import { FirstNormalObjectId, InvalidTransactionId } from '../../include/access/transam.ts';
import { CHECKPOINT_FAST, CHECKPOINT_FLUSH_UNLOGGED, CHECKPOINT_FORCE, CHECKPOINT_WAIT } from '../../include/access/xlog.ts';
import { XLR_INFO_MASK, XLR_SPECIAL_REL_UPDATE } from '../../include/access/xlogrecord.ts';
import { STANDBY_SNAPSHOT_PENDING } from '../../include/access/xlogutils.ts';
import { PG_BINARY } from '../../include/c.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { FormData_pg_authid } from '../../include/catalog/pg_authid.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { RELPERSISTENCE_PERMANENT, RELPERSISTENCE_TEMP, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { COLLPROVIDER_BUILTIN, COLLPROVIDER_ICU, COLLPROVIDER_LIBC } from '../../include/catalog/pg_collation_d.ts';
import { collprovider_name } from '../../include/catalog/pg_collation_d.inline.ts';
import { DATCONNLIMIT_INVALID_DB, DATCONNLIMIT_UNLIMITED, FormData_pg_database } from '../../include/catalog/pg_database.ts';
import { Anum_pg_database_datacl, Anum_pg_database_datallowconn, Anum_pg_database_datcollate, Anum_pg_database_datcollversion, Anum_pg_database_datconnlimit, Anum_pg_database_datctype, Anum_pg_database_datdba, Anum_pg_database_datfrozenxid, Anum_pg_database_dathasloginevt, Anum_pg_database_daticurules, Anum_pg_database_datistemplate, Anum_pg_database_datlocale, Anum_pg_database_datlocprovider, Anum_pg_database_datminmxid, Anum_pg_database_datname, Anum_pg_database_dattablespace, Anum_pg_database_encoding, Anum_pg_database_oid, DatabaseNameIndexId, DatabaseOidIndexId, DatabaseRelationId } from '../../include/catalog/pg_database_d.ts';
import { FormData_pg_tablespace } from '../../include/catalog/pg_tablespace.ts';
import { GLOBALTABLESPACE_OID, TableSpaceRelationId } from '../../include/catalog/pg_tablespace_d.ts';
import { AUTHOID, DATABASEOID } from '../../include/catalog/syscache_ids.ts';
import { MinSizeOfDbaseDropRec, XLOG_DBASE_CREATE_FILE_COPY, XLOG_DBASE_CREATE_WAL_LOG, XLOG_DBASE_DROP, xl_dbase_create_file_copy_rec, xl_dbase_create_wal_log_rec, xl_dbase_drop_rec } from '../../include/commands/dbcommands_xlog.ts';
import { InvalidRelFileNumber, MAIN_FORKNUM } from '../../include/common/relpath.ts';
import { PG_KOI8U, PG_SQL_ASCII, PG_UNUSED_1 } from '../../include/mb/pg_wchar.ts';
import { T_Integer } from '../../include/nodes/nodes.ts';
import { ACL_CREATE, OBJECT_DATABASE, OBJECT_TABLESPACE } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { BAS_BULKREAD, BUFFER_LOCK_SHARE, RBM_NORMAL } from '../../include/storage/bufmgr.ts';
import { BufferGetPage, LockBuffer } from '../../include/storage/bufmgr.inline.ts';
import { PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageIsEmpty, PageIsNew } from '../../include/storage/bufpage.inline.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { ItemPointerSet } from '../../include/storage/itemptr.inline.ts';
import { AccessExclusiveLock, AccessShareLock, InplaceUpdateTupleLock, NoLock, RowExclusiveLock, ShareLock } from '../../include/storage/lockdefs.ts';
import { FirstOffsetNumber } from '../../include/storage/off.ts';
import { PROCSIGNAL_BARRIER_SMGRRELEASE } from '../../include/storage/procsignal.ts';
import { RelFileLocator } from '../../include/storage/relfilelocator.ts';
import { EEXIST, ENOENT, ENOSPC, LC_COLLATE, LC_CTYPE, O_CREAT, O_EXCL, O_TRUNC, O_WRONLY, stat_ } from '../../include/system.ts';
import { ACLCHECK_NOT_OWNER, ACLCHECK_OK } from '../../include/utils/acl.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { F_NAMEEQ } from '../../include/utils/fmgroids.ts';
import { LockRelId } from '../../include/utils/rel.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_VERSION_FILE_SYNC, WAIT_EVENT_VERSION_FILE_WRITE } from '../../include/utils/wait_event_types.ts';
import { pg_get_encoding_from_locale } from '../../port/chklocale.ts';
import { get_parent_directory } from '../../port/path.ts';
import { pg_mkdir_p } from '../../port/pgmkdirp.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocArray, byteBox, elemAt, firstOf, memset, newArray, newBytes, numbers, padArray, samePtr, scalarBox, setPlain, typed } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, CharGetDatum, DatumGetObjectId, DatumGetPointer, Int32GetDatum, ObjectIdGetDatum, TransactionIdGetDatum } from '../../runtime/datum.ts';
import { catchError, elog, ereport, rethrow, tryEnd, tryStart } from '../../runtime/error.ts';
import { lstat, rmdir, stat, write } from '../../runtime/io.ts';
import { errno, set_errno, strcmp, strlen, strpbrk, strstr } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_snprintf, pg_sprintf } from '../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import { testing } from '../../runtime/testing.ts';
import type { BufferAccessStrategyData } from '../storage/buffer/freelist.ts';
import type { SysScanDescData, TableScanDescData } from '../../include/access/relscan.ts';
import type { XLogReaderState } from '../../include/access/xlogreader.ts';
import type { MultiXactId, TransactionId } from '../../include/c.ts';
import type { RelFileNumber } from '../../include/common/relpath.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { AlterDatabaseRefreshCollStmt, AlterDatabaseSetStmt, AlterDatabaseStmt, CreatedbStmt, DefElem, DropdbStmt } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { Buffer } from '../../include/storage/buf.ts';
import type { ItemIdData } from '../../include/storage/itemid.ts';
import type { LOCKMODE } from '../../include/storage/lockdefs.ts';
import type { OffsetNumber } from '../../include/storage/off.ts';
import type { SMgrRelationData } from '../../include/storage/smgr.ts';
import type { DIR, dirent } from '../../include/system.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { SnapshotData } from '../../include/utils/snapshot.ts';

/**
 * Create database strategy.
 *
 * CREATEDB_WAL_LOG will copy the database at the block level and WAL log each
 * copied block.
 *
 * CREATEDB_FILE_COPY will simply perform a file system level copy of the
 * database and log a single record for each tablespace copied. To make this
 * safe, it also triggers checkpoints before and after the operation.
 */

export const CREATEDB_WAL_LOG: number = 0;
export const CREATEDB_FILE_COPY: number = 1;

export type CreateDBStrategy = number;

export class createdb_failure_params extends Struct {
  /** source (template) DB */
  src_dboid: Oid = 0;
  /** DB we are trying to create */
  dest_dboid: Oid = 0;
  /** create db strategy */
  strategy: number = 0;
  $copy(s: any): void { this.src_dboid = s.src_dboid; this.dest_dboid = s.dest_dboid; this.strategy = s.strategy; }
  $clear(): void { this.src_dboid = 0; this.dest_dboid = 0; this.strategy = 0; }
  static at(p: createdb_failure_params, i: number): createdb_failure_params { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["src_dboid", 0, "u32", 0], ["dest_dboid", 4, "u32", 0], ["strategy", 8, "e32", 0]];
}

export class movedb_failure_params extends Struct {
  /** DB we are trying to move */
  dest_dboid: Oid = 0;
  /** tablespace we are trying to move to */
  dest_tsoid: Oid = 0;
  $copy(s: any): void { this.dest_dboid = s.dest_dboid; this.dest_tsoid = s.dest_tsoid; }
  $clear(): void { this.dest_dboid = 0; this.dest_tsoid = 0; }
  static at(p: movedb_failure_params, i: number): movedb_failure_params { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["dest_dboid", 0, "u32", 0], ["dest_tsoid", 4, "u32", 0]];
}

/** Information about a relation to be copied when creating a database. */
export class CreateDBRelInfo extends Struct {
  /** physical relation identifier */
  rlocator: RelFileLocator = RelFileLocator.alloc();
  /** relation oid */
  reloid: Oid = 0;
  /** relation is permanent or unlogged */
  permanent: boolean = false;
  $copy(s: any): void { this.rlocator.$set(s.rlocator); this.reloid = s.reloid; this.permanent = s.permanent; }
  $clear(): void { memset(this.rlocator, 0, RelFileLocator.$size); this.reloid = 0; this.permanent = false; }
  static at(p: CreateDBRelInfo, i: number): CreateDBRelInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 20;
  static $layout: Layout = [["rlocator", 0, "mem", 0, () => RelFileLocator], ["reloid", 12, "u32", 0], ["permanent", 16, "bool", 0]];
}

/** For error reports. */
const $c = 'dbcommands.c';

// Create database strategy.
//
// CREATEDB_WAL_LOG will copy the database at the block level and WAL log each
// copied block.
//
// CREATEDB_FILE_COPY will simply perform a file system level copy of the
// database and log a single record for each tablespace copied. To make this
// safe, it also triggers checkpoints before and after the operation.

// source (template) DB

// DB we are trying to create

// create db strategy

// DB we are trying to move

// tablespace we are trying to move to

// Information about a relation to be copied when creating a database.

// physical relation identifier

// relation oid

// relation is permanent or unlogged

// non-export function prototypes

/**
 * Create a new database using the WAL_LOG strategy.
 *
 * Each copied block is separately written to the write-ahead log.
 */
export function CreateDatabaseUsingWalLog(src_dboid: Oid, dst_dboid: Oid, src_tsid: Oid, dst_tsid: Oid): void {
  let srcpath: Ptr = null;
  let dstpath: Ptr = null;
  let rlocatorlist: List = null;
  let cell: ListCell = null;
  let relinfo: CreateDBRelInfo = null;
  // Get source and destination database paths.
  srcpath = GetDatabasePath(src_dboid, src_tsid);
  dstpath = GetDatabasePath(dst_dboid, dst_tsid);
  // Create database directory and write PG_VERSION file.
  CreateDirAndVersionFile(dstpath, dst_dboid, dst_tsid, false);
  // Copy relmap file from source database to the destination database.
  RelationMapCopy(dst_dboid, dst_tsid, srcpath, dstpath);
  // Get list of relfilelocators to copy from the source database.
  rlocatorlist = ScanSourceDatabasePgClass(src_tsid, src_dboid, srcpath);
  const srcrelid = LockRelId.alloc();
  // Database IDs will be the same for all relations so set them before
  // entering the loop.
  srcrelid.dbId = src_dboid;
  const dstrelid = LockRelId.alloc();
  dstrelid.dbId = dst_dboid;
  const dstrlocator = RelFileLocator.alloc();
  let srcrlocator = RelFileLocator.alloc();
  // Loop over our list of relfilelocators and copy each one.
  for (let cell__state = { l: rlocatorlist, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    relinfo = cell.ptr_value;
    setPlain(srcrlocator, relinfo.rlocator, 12);
    // If the relation is from the source db's default tablespace then we
    // need to create it in the destination db's default tablespace.
    // Otherwise, we need to create in the same tablespace as it is in the
    // source database.
    if (srcrlocator.spcOid === src_tsid) {
      dstrlocator.spcOid = dst_tsid;
    } else {
      dstrlocator.spcOid = srcrlocator.spcOid;
    }
    dstrlocator.dbOid = dst_dboid;
    dstrlocator.relNumber = srcrlocator.relNumber;
    // Acquire locks on source and target relations before copying.
    //
    // We typically do not read relation data into shared_buffers without
    // holding a relation lock. It's unclear what could go wrong if we
    // skipped it in this case, because nobody can be modifying either the
    // source or destination database at this point, and we have locks on
    // both databases, too, but let's take the conservative route.
    dstrelid.relId = srcrelid.relId = relinfo.reloid;
    LockRelationId(srcrelid, AccessShareLock);
    LockRelationId(dstrelid, AccessShareLock);
    // Copy relation storage from source to the destination.
    CreateAndCopyRelationData(setPlain(RelFileLocator.alloc(), srcrlocator, 12), setPlain(RelFileLocator.alloc(), dstrlocator, 12), relinfo.permanent);
    // Release the relation locks.
    UnlockRelationId(srcrelid, AccessShareLock);
    UnlockRelationId(dstrelid, AccessShareLock);
  }
  pfree(srcpath);
  pfree(dstpath);
  list_free_deep(rlocatorlist);
}

/**
 * Scan the pg_class table in the source database to identify the relations
 * that need to be copied to the destination database.
 *
 * This is an exception to the usual rule that cross-database access is
 * not possible. We can make it work here because we know that there are no
 * connections to the source database and (since there can't be prepared
 * transactions touching that database) no in-doubt tuples either. This
 * means that we don't need to worry about pruning removing anything from
 * under us, and we don't need to be too picky about our snapshot either.
 * As long as it sees all previously-committed XIDs as committed and all
 * aborted XIDs as aborted, we should be fine: nothing else is possible
 * here.
 *
 * We can't rely on the relcache for anything here, because that only knows
 * about the database to which we are connected, and can't handle access to
 * other databases. That also means we can't rely on the heap scan
 * infrastructure, which would be a bad idea anyway since it might try
 * to do things like HOT pruning which we definitely can't do safely in
 * a database to which we're not even connected.
 */
export function ScanSourceDatabasePgClass(tbid: Oid, dbid: Oid, srcpath: Ptr): List {
  let nblocks: BlockNumber = 0;
  let blkno: BlockNumber = 0;
  let buf: Buffer = 0;
  let relfilenumber: RelFileNumber = 0;
  let page: Ptr = null;
  let rlocatorlist: List = null;
  let snapshot: SnapshotData = null;
  let smgr: SMgrRelationData = null;
  let bstrategy: BufferAccessStrategyData = null;
  // Get pg_class relfilenumber.
  relfilenumber = RelationMapOidToFilenumberForDatabase(srcpath, RelationRelationId);
  const relid = LockRelId.alloc();
  // Don't read data into shared_buffers without holding a relation lock.
  relid.dbId = dbid;
  relid.relId = RelationRelationId;
  LockRelationId(relid, AccessShareLock);
  const rlocator = RelFileLocator.alloc();
  // Prepare a RelFileLocator for the pg_class relation.
  rlocator.spcOid = tbid;
  rlocator.dbOid = dbid;
  rlocator.relNumber = relfilenumber;
  smgr = smgropen(setPlain(RelFileLocator.alloc(), rlocator, 12), -1);
  nblocks = smgrnblocks(smgr, MAIN_FORKNUM);
  smgrclose(smgr);
  // Use a buffer access strategy since this is a bulk read operation.
  bstrategy = GetAccessStrategy(BAS_BULKREAD);
  // As explained in the function header comments, we need a snapshot that
  // will see all committed transactions as committed, and our transaction
  // snapshot - or the active snapshot - might not be new enough for that,
  // but the return value of GetLatestSnapshot() should work fine.
  snapshot = RegisterSnapshot(GetLatestSnapshot());
  // Process the relation block by block.
  for (blkno = 0; blkno < nblocks; blkno++) {
    CHECK_FOR_INTERRUPTS();
    buf = ReadBufferWithoutRelcache(setPlain(RelFileLocator.alloc(), rlocator, 12), MAIN_FORKNUM, blkno, RBM_NORMAL, bstrategy, true);
    LockBuffer(buf, BUFFER_LOCK_SHARE);
    page = BufferGetPage(buf);
    if (PageIsNew(page) || PageIsEmpty(page)) {
      UnlockReleaseBuffer(buf);
      continue;
    }
    // Append relevant pg_class tuples for current page to rlocatorlist.
    rlocatorlist = ScanSourceDatabasePgClassPage(page, buf, tbid, dbid, srcpath, rlocatorlist, snapshot);
    UnlockReleaseBuffer(buf);
  }
  UnregisterSnapshot(snapshot);
  // Release relation lock.
  UnlockRelationId(relid, AccessShareLock);
  return rlocatorlist;
}

/**
 * Scan one page of the source database's pg_class relation and add relevant
 * entries to rlocatorlist. The return value is the updated list.
 */
export function ScanSourceDatabasePgClassPage(page: Ptr, buf: Buffer, tbid: Oid, dbid: Oid, srcpath: Ptr, rlocatorlist: List, snapshot: SnapshotData): List {
  const blkno: BlockNumber = BufferGetBlockNumber(buf);
  let offnum: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  maxoff = PageGetMaxOffsetNumber(page);
  const tuple = new HeapTupleData();
  // Loop over offsets.
  for (offnum = FirstOffsetNumber; offnum <= maxoff; offnum = 1 + offnum & 0xffff) {
    let itemid: ItemIdData = null;
    itemid = PageGetItemId(page, offnum);
    // Nothing to do if slot is empty or already dead.
    if (!((itemid.lp_flags | 0) !== 0) || (itemid.lp_flags | 0) === 3 || (itemid.lp_flags | 0) === 2) {
      continue;
    }
    ItemPointerSet(tuple.t_self, blkno, offnum);
    // Initialize a HeapTupleData structure.
    tuple.t_data = HeapTupleHeaderData.of(PageGetItem(page, itemid));
    tuple.t_len = itemid.lp_len;
    tuple.t_tableOid = RelationRelationId;
    // Skip tuples that are not visible to this snapshot.
    if (HeapTupleSatisfiesVisibility(tuple, snapshot, buf)) {
      let relinfo: CreateDBRelInfo = null;
      // ScanSourceDatabasePgClassTuple is in charge of constructing a
      // CreateDBRelInfo object for this tuple, but can also decide that
      // this tuple isn't something we need to copy. If we do need to
      // copy the relation, add it to the list.
      relinfo = ScanSourceDatabasePgClassTuple(tuple, tbid, dbid, srcpath);
      if (relinfo !== null) {
        rlocatorlist = lappend(rlocatorlist, relinfo);
      }
    }
  }
  return rlocatorlist;
}

/**
 * Decide whether a certain pg_class tuple represents something that
 * needs to be copied from the source database to the destination database,
 * and if so, construct a CreateDBRelInfo for it.
 *
 * Visibility checks are handled by the caller, so our job here is just
 * to assess the data stored in the tuple.
 */
export function ScanSourceDatabasePgClassTuple(tuple: HeapTupleData, tbid: Oid, dbid: Oid, srcpath: Ptr): CreateDBRelInfo {
  let relinfo: CreateDBRelInfo = null;
  let classForm: FormData_pg_class = null;
  let relfilenumber: RelFileNumber = InvalidRelFileNumber;
  classForm = FormData_pg_class.of(GETSTRUCT(tuple));
  // Return NULL if this object does not need to be copied.
  //
  // Shared objects don't need to be copied, because they are shared.
  // Objects without storage can't be copied, because there's nothing to
  // copy. Temporary relations don't need to be copied either, because they
  // are inaccessible outside of the session that created them, which must
  // be gone already, and couldn't connect to a different database if it
  // still existed. autovacuum will eventually remove the pg_class entries
  // as well.
  if (classForm.reltablespace === GLOBALTABLESPACE_OID || !(classForm.relkind === 114 /* 'r' */ || classForm.relkind === 105 /* 'i' */ || classForm.relkind === 83 /* 'S' */ || classForm.relkind === 116 /* 't' */ || classForm.relkind === 109 /* 'm' */) || classForm.relpersistence === RELPERSISTENCE_TEMP) {
    return null;
  }
  // If relfilenumber is valid then directly use it.  Otherwise, consult the
  // relmap.
  if (classForm.relfilenode !== 0) {
    relfilenumber = classForm.relfilenode;
  } else {
    relfilenumber = RelationMapOidToFilenumberForDatabase(srcpath, classForm.oid);
  }
  // We must have a valid relfilenumber.
  if (relfilenumber === 0) {
    throw elog(21, $c, 433, 'ScanSourceDatabasePgClassTuple')("relation with OID %u does not have a valid relfilenumber", classForm.oid);
  }
  // Prepare a rel info element and add it to the list.
  relinfo = new CreateDBRelInfo();
  if (classForm.reltablespace !== 0) {
    relinfo.rlocator.spcOid = classForm.reltablespace;
  } else {
    relinfo.rlocator.spcOid = tbid;
  }
  relinfo.rlocator.dbOid = dbid;
  relinfo.rlocator.relNumber = relfilenumber;
  relinfo.reloid = classForm.oid;
  // Temporary relations were rejected above.
  relinfo.permanent = classForm.relpersistence === RELPERSISTENCE_PERMANENT ? true : false;
  return relinfo;
}

/**
 * Create database directory and write out the PG_VERSION file in the database
 * path.  If isRedo is true, it's okay for the database directory to exist
 * already.
 */
export function CreateDirAndVersionFile(dbpath: Ptr, dbid: Oid, tsid: Oid, isRedo: boolean): void {
  let fd: number = 0;
  let nbytes: number = 0;
  const buf = newBytes(16);
  // Note that we don't have to copy version data from the source database;
  // there's only one legal value.
  pg_sprintf(buf, "%s\n", "19");
  nbytes = strlen($("19")) + 1 | 0;
  // Create database directory.
  if (MakePGDirectory(dbpath) < 0) {
    // Failure other than already exists or not in WAL replay?
    if (errno !== EEXIST || !isRedo) {
      throw ereport(21, $c, 480, 'CreateDirAndVersionFile')(errcode_for_file_access(), errmsg("could not create directory \"%s\": %m", dbpath));
    }
  }
  const versionfile = newBytes(1024);
  // Create PG_VERSION file in the database path.  If the file already
  // exists and we are in WAL replay then try again to open it in write
  // mode.
  pg_snprintf(versionfile, 1024, "%s/%s", dbpath, "PG_VERSION");
  fd = OpenTransientFile(versionfile, O_WRONLY | O_CREAT | O_EXCL | PG_BINARY);
  if (fd < 0 && errno === EEXIST && isRedo) {
    fd = OpenTransientFile(versionfile, O_WRONLY | O_TRUNC | PG_BINARY);
  }
  if (fd < 0) {
    throw ereport(21, $c, 497, 'CreateDirAndVersionFile')(errcode_for_file_access(), errmsg("could not create file \"%s\": %m", versionfile));
  }
  // Write PG_MAJORVERSION in the PG_VERSION file.
  pgstat_report_wait_start(WAIT_EVENT_VERSION_FILE_WRITE);
  set_errno(0);
  if ((write(fd, buf, nbytes) | 0) !== nbytes) {
    // If write didn't set errno, assume problem is no disk space.
    if (errno === 0) {
      set_errno(ENOSPC);
    }
    throw ereport(21, $c, 509, 'CreateDirAndVersionFile')(errcode_for_file_access(), errmsg("could not write to file \"%s\": %m", versionfile));
  }
  pgstat_report_wait_end();
  pgstat_report_wait_start(WAIT_EVENT_VERSION_FILE_SYNC);
  if (pg_fsync(fd) !== 0) {
    ereport(data_sync_elevel(21), $c, 517, 'CreateDirAndVersionFile')?.(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", versionfile));
  }
  fsync_fname(dbpath, true);
  pgstat_report_wait_end();
  // Close the version file.
  CloseTransientFile(fd);
  // If we are not in WAL replay then write the WAL.
  if (!isRedo) {
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    const xlrec = xl_dbase_create_wal_log_rec.alloc();
    xlrec.db_id = dbid;
    xlrec.tablespace_id = tsid;
    XLogBeginInsert();
    XLogRegisterData(xlrec, xl_dbase_create_wal_log_rec.$size);
    XLogInsert(RM_DBASE_ID, XLOG_DBASE_CREATE_WAL_LOG);
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
  }
}

/**
 * Create a new database using the FILE_COPY strategy.
 *
 * Copy each tablespace at the filesystem level, and log a single WAL record
 * for each tablespace copied.  This requires a checkpoint before and after the
 * copy, which may be expensive, but it does greatly reduce WAL generation
 * if the copied database is large.
 */
export function CreateDatabaseUsingFileCopy(src_dboid: Oid, dst_dboid: Oid, src_tsid: Oid, dst_tsid: Oid): void {
  let scan: TableScanDescData = null;
  let rel: RelationData = null;
  let tuple: HeapTupleData = null;
  // Force a checkpoint before starting the copy. This will force all dirty
  // buffers, including those of unlogged tables, out to disk, to ensure
  // source database is up-to-date on disk for the copy.
  // FlushDatabaseBuffers() would suffice for that, but we also want to
  // process any pending unlink requests. Otherwise, if a checkpoint
  // happened while we're copying files, a file might be deleted just when
  // we're about to copy it, causing the lstat() call in copydir() to fail
  // with ENOENT.
  //
  // In binary upgrade mode, we can skip this checkpoint because pg_upgrade
  // is careful to ensure that template0 is fully written to disk prior to
  // any CREATE DATABASE commands.
  if (!IsBinaryUpgrade) {
    RequestCheckpoint(CHECKPOINT_FAST | CHECKPOINT_FORCE | CHECKPOINT_WAIT | CHECKPOINT_FLUSH_UNLOGGED);
  }
  // Iterate through all tablespaces of the template database, and copy each
  // one to the new database.
  rel = table_open(TableSpaceRelationId, AccessShareLock);
  scan = table_beginscan_catalog(rel, 0, null);
  while ((tuple = heap_getnext(scan, ForwardScanDirection)) !== null) {
    const spaceform: FormData_pg_tablespace = FormData_pg_tablespace.of(GETSTRUCT(tuple));
    const srctablespace: Oid = spaceform.oid;
    let dsttablespace: Oid = 0;
    let srcpath: Ptr = null;
    let dstpath: Ptr = null;
    // No need to copy global tablespace
    if (srctablespace === GLOBALTABLESPACE_OID) {
      continue;
    }
    srcpath = GetDatabasePath(src_dboid, srctablespace);
    const st = new stat_();
    if (stat(srcpath, st) < 0 || !((st.st_mode & 61440) === 16384) || directory_is_empty(srcpath)) {
      // Assume we can ignore it
      pfree(srcpath);
      continue;
    }
    if (srctablespace === src_tsid) {
      dsttablespace = dst_tsid;
    } else {
      dsttablespace = srctablespace;
    }
    dstpath = GetDatabasePath(dst_dboid, dsttablespace);
    // Copy this subdirectory to the new location
    //
    // We don't need to copy subdirectories
    copydir(srcpath, dstpath, false);
    {
      // Record the filesystem change in XLOG
      const xlrec = xl_dbase_create_file_copy_rec.alloc();
      xlrec.db_id = dst_dboid;
      xlrec.tablespace_id = dsttablespace;
      xlrec.src_db_id = src_dboid;
      xlrec.src_tablespace_id = srctablespace;
      XLogBeginInsert();
      XLogRegisterData(xlrec, xl_dbase_create_file_copy_rec.$size);
      XLogInsert(RM_DBASE_ID, XLOG_DBASE_CREATE_FILE_COPY | XLR_SPECIAL_REL_UPDATE);
    }
    pfree(srcpath);
    pfree(dstpath);
  }
  table_endscan(scan);
  table_close(rel, AccessShareLock);
  // We force a checkpoint before committing.  This effectively means that
  // committed XLOG_DBASE_CREATE_FILE_COPY operations will never need to be
  // replayed (at least not in ordinary crash recovery; we still have to
  // make the XLOG entry for the benefit of PITR operations). This avoids
  // two nasty scenarios:
  //
  // #1: At wal_level=minimal, we don't XLOG the contents of newly created
  // relfilenodes; therefore the drop-and-recreate-whole-directory behavior
  // of DBASE_CREATE replay would lose such files created in the new
  // database between our commit and the next checkpoint.
  //
  // #2: Since we have to recopy the source database during DBASE_CREATE
  // replay, we run the risk of copying changes in it that were committed
  // after the original CREATE DATABASE command but before the system crash
  // that led to the replay.  This is at least unexpected and at worst could
  // lead to inconsistencies, eg duplicate table names.
  //
  // (Both of these were real bugs in releases 8.0 through 8.0.3.)
  //
  // In PITR replay, the first of these isn't an issue, and the second is
  // only a risk if the CREATE DATABASE and subsequent template database
  // change both occur while a base backup is being taken. There doesn't
  // seem to be much we can do about that except document it as a
  // limitation.
  //
  // In binary upgrade mode, we can skip this checkpoint because neither of
  // these problems applies: we don't ever replay the WAL generated during
  // pg_upgrade, and we don't support taking base backups during pg_upgrade
  // (not to mention that we don't concurrently modify template0, either).
  //
  // See CreateDatabaseUsingWalLog() for a less cheesy CREATE DATABASE
  // strategy that avoids these problems.
  if (!IsBinaryUpgrade) {
    RequestCheckpoint(CHECKPOINT_FAST | CHECKPOINT_FORCE | CHECKPOINT_WAIT);
  }
}

/** CREATE DATABASE */
export function createdb(pstate: ParseState, stmt: CreatedbStmt): Oid {
  const src_dboid = [0];
  const src_owner = [0];
  const src_encoding = [-1];
  const src_collate = [null] as Arr<Ptr>;
  const src_ctype = [null] as Arr<Ptr>;
  const src_locale = [null] as Arr<Ptr>;
  const src_icurules = [null] as Arr<Ptr>;
  const src_locprovider = byteBox(0 /* \x0 */);
  const src_collversion = [null] as Arr<Ptr>;
  const src_istemplate = [false];
  const src_hasloginevt = [false];
  const src_allowconn = [false];
  const src_frozenxid = [InvalidTransactionId];
  const src_minmxid = [InvalidMultiXactId];
  const src_deftablespace = [0];
  let dst_deftablespace: Oid = 0;
  let pg_database_rel: RelationData = null;
  let tuple: HeapTupleData = null;
  let dboid: Oid = InvalidOid;
  let datdba: Oid = 0;
  let option: ListCell = null;
  let tablespacenameEl: DefElem = null;
  let ownerEl: DefElem = null;
  let templateEl: DefElem = null;
  let encodingEl: DefElem = null;
  let localeEl: DefElem = null;
  let builtinlocaleEl: DefElem = null;
  let collateEl: DefElem = null;
  let ctypeEl: DefElem = null;
  let iculocaleEl: DefElem = null;
  let icurulesEl: DefElem = null;
  let locproviderEl: DefElem = null;
  let istemplateEl: DefElem = null;
  let allowconnectionsEl: DefElem = null;
  let connlimitEl: DefElem = null;
  let collversionEl: DefElem = null;
  let strategyEl: DefElem = null;
  const dbname: Ptr = stmt.dbname;
  let dbowner: Ptr = null;
  let dbtemplate: Ptr = null;
  let dbcollate: Ptr = null;
  let dbctype: Ptr = null;
  let dblocale: Ptr = null;
  let dbicurules: Ptr = null;
  let dblocprovider: number = 0 /* \x0 */;
  const canonname = [null] as Arr<Ptr>;
  let encoding: number = -1;
  let dbistemplate: boolean = false;
  let dballowconnections: boolean = true;
  let dbconnlimit: number = DATCONNLIMIT_UNLIMITED;
  let dbcollversion: Ptr = null;
  const notherbackends = [0];
  const npreparedxacts = [0];
  let dbstrategy: number = CREATEDB_WAL_LOG;
  // Report error if name has \n or \r character.
  if (strpbrk(dbname, $("\n\r"))) {
    throw ereport(21, $c, 750, 'createdb')(errcode(50856066), errmsg("database name \"%s\" contains a newline or carriage return character", dbname));
  }
  // Extract options from the statement node tree
  for (let option__state = { l: stmt.options, i: 0 } as ForEachState; option__state.l !== null && option__state.i < option__state.l.length ? (option = ListCell.at(option__state.l.elements, option__state.i), 1) : (option = null, 0); option__state.i++) {
    const defel: DefElem = option.ptr_value;
    if (strcmp(defel.defname, $("tablespace")) === 0) {
      if (tablespacenameEl) {
        errorConflictingDefElem(defel, pstate);
      }
      tablespacenameEl = defel;
    } else if (strcmp(defel.defname, $("owner")) === 0) {
      if (ownerEl) {
        errorConflictingDefElem(defel, pstate);
      }
      ownerEl = defel;
    } else if (strcmp(defel.defname, $("template")) === 0) {
      if (templateEl) {
        errorConflictingDefElem(defel, pstate);
      }
      templateEl = defel;
    } else if (strcmp(defel.defname, $("encoding")) === 0) {
      if (encodingEl) {
        errorConflictingDefElem(defel, pstate);
      }
      encodingEl = defel;
    } else if (strcmp(defel.defname, $("locale")) === 0) {
      if (localeEl) {
        errorConflictingDefElem(defel, pstate);
      }
      localeEl = defel;
    } else if (strcmp(defel.defname, $("builtin_locale")) === 0) {
      if (builtinlocaleEl) {
        errorConflictingDefElem(defel, pstate);
      }
      builtinlocaleEl = defel;
    } else if (strcmp(defel.defname, $("lc_collate")) === 0) {
      if (collateEl) {
        errorConflictingDefElem(defel, pstate);
      }
      collateEl = defel;
    } else if (strcmp(defel.defname, $("lc_ctype")) === 0) {
      if (ctypeEl) {
        errorConflictingDefElem(defel, pstate);
      }
      ctypeEl = defel;
    } else if (strcmp(defel.defname, $("icu_locale")) === 0) {
      if (iculocaleEl) {
        errorConflictingDefElem(defel, pstate);
      }
      iculocaleEl = defel;
    } else if (strcmp(defel.defname, $("icu_rules")) === 0) {
      if (icurulesEl) {
        errorConflictingDefElem(defel, pstate);
      }
      icurulesEl = defel;
    } else if (strcmp(defel.defname, $("locale_provider")) === 0) {
      if (locproviderEl) {
        errorConflictingDefElem(defel, pstate);
      }
      locproviderEl = defel;
    } else if (strcmp(defel.defname, $("is_template")) === 0) {
      if (istemplateEl) {
        errorConflictingDefElem(defel, pstate);
      }
      istemplateEl = defel;
    } else if (strcmp(defel.defname, $("allow_connections")) === 0) {
      if (allowconnectionsEl) {
        errorConflictingDefElem(defel, pstate);
      }
      allowconnectionsEl = defel;
    } else if (strcmp(defel.defname, $("connection_limit")) === 0) {
      if (connlimitEl) {
        errorConflictingDefElem(defel, pstate);
      }
      connlimitEl = defel;
    } else if (strcmp(defel.defname, $("collation_version")) === 0) {
      if (collversionEl) {
        errorConflictingDefElem(defel, pstate);
      }
      collversionEl = defel;
    } else if (strcmp(defel.defname, $("location")) === 0) {
      ereport(19, $c, 851, 'createdb')?.(errcode(1088), errmsg("LOCATION is not supported anymore"), errhint("Consider using tablespaces instead."), parser_errposition(pstate, defel.location));
    } else if (strcmp(defel.defname, $("oid")) === 0) {
      dboid = defGetObjectId(defel);
      // We don't normally permit new databases to be created with
      // system-assigned OIDs. pg_upgrade tries to preserve database
      // OIDs, so we can't allow any database to be created with an OID
      // that might be in use in a freshly-initialized cluster created
      // by some future version. We assume all such OIDs will be from
      // the system-managed OID range.
      //
      // As an exception, however, we permit any OID to be assigned when
      // allow_system_table_mods=on (so that initdb can assign system
      // OIDs to template0 and postgres) or when performing a binary
      // upgrade (so that pg_upgrade can preserve whatever OIDs it finds
      // in the source cluster).
      if (dboid < FirstNormalObjectId && !allowSystemTableMods && !IsBinaryUpgrade) {
        throw ereport(21, $c, 877, 'createdb')(errcode(50856066), errmsg("OIDs less than %u are reserved for system objects", 16384));
      }
    } else if (strcmp(defel.defname, $("strategy")) === 0) {
      if (strategyEl) {
        errorConflictingDefElem(defel, pstate);
      }
      strategyEl = defel;
    } else {
      throw ereport(21, $c, 888, 'createdb')(errcode(16801924), errmsg("option \"%s\" not recognized", defel.defname), parser_errposition(pstate, defel.location));
    }
  }
  if (ownerEl !== null && ownerEl.arg !== null) {
    dbowner = defGetString(ownerEl);
  }
  if (templateEl !== null && templateEl.arg !== null) {
    dbtemplate = defGetString(templateEl);
  }
  if (encodingEl !== null && encodingEl.arg !== null) {
    let encoding_name: Ptr = null;
    if (encodingEl.arg.type === T_Integer) {
      encoding = defGetInt32(encodingEl);
      encoding_name = pg_encoding_to_char_private(encoding);
      if (strcmp(encoding_name, $("")) === 0 || pg_valid_server_encoding_private(encoding_name) < 0) {
        throw ereport(21, $c, 908, 'createdb')(errcode(67137668), errmsg("%d is not a valid encoding code", encoding), parser_errposition(pstate, encodingEl.location));
      }
    } else {
      encoding_name = defGetString(encodingEl);
      encoding = pg_valid_server_encoding_private(encoding_name);
      if (encoding < 0) {
        throw ereport(21, $c, 919, 'createdb')(errcode(67137668), errmsg("%s is not a valid encoding name", encoding_name), parser_errposition(pstate, encodingEl.location));
      }
    }
  }
  if (localeEl !== null && localeEl.arg !== null) {
    dbcollate = defGetString(localeEl);
    dbctype = defGetString(localeEl);
    dblocale = defGetString(localeEl);
  }
  if (builtinlocaleEl !== null && builtinlocaleEl.arg !== null) {
    dblocale = defGetString(builtinlocaleEl);
  }
  if (collateEl !== null && collateEl.arg !== null) {
    dbcollate = defGetString(collateEl);
  }
  if (ctypeEl !== null && ctypeEl.arg !== null) {
    dbctype = defGetString(ctypeEl);
  }
  if (iculocaleEl !== null && iculocaleEl.arg !== null) {
    dblocale = defGetString(iculocaleEl);
  }
  if (icurulesEl !== null && icurulesEl.arg !== null) {
    dbicurules = defGetString(icurulesEl);
  }
  if (locproviderEl !== null && locproviderEl.arg !== null) {
    const locproviderstr: Ptr = defGetString(locproviderEl);
    if (pg_strcasecmp(locproviderstr, $("builtin")) === 0) {
      dblocprovider = COLLPROVIDER_BUILTIN;
    } else if (pg_strcasecmp(locproviderstr, $("icu")) === 0) {
      dblocprovider = COLLPROVIDER_ICU;
    } else if (pg_strcasecmp(locproviderstr, $("libc")) === 0) {
      dblocprovider = COLLPROVIDER_LIBC;
    } else {
      throw ereport(21, $c, 953, 'createdb')(errcode(117833860), errmsg("unrecognized locale provider: %s", locproviderstr));
    }
  }
  if (istemplateEl !== null && istemplateEl.arg !== null) {
    dbistemplate = defGetBoolean(istemplateEl);
  }
  if (allowconnectionsEl !== null && allowconnectionsEl.arg !== null) {
    dballowconnections = defGetBoolean(allowconnectionsEl);
  }
  if (connlimitEl !== null && connlimitEl.arg !== null) {
    dbconnlimit = defGetInt32(connlimitEl);
    if (dbconnlimit < DATCONNLIMIT_UNLIMITED) {
      throw ereport(21, $c, 966, 'createdb')(errcode(50856066), errmsg("invalid connection limit: %d", dbconnlimit));
    }
  }
  if (collversionEl) {
    dbcollversion = defGetString(collversionEl);
  }
  // obtain OID of proposed owner
  if (dbowner) {
    datdba = get_role_oid(dbowner, false);
  } else {
    datdba = GetUserId();
  }
  // To create a database, must have createdb privilege and must be able to
  // become the target role (this does not imply that the target role itself
  // must have createdb privilege).  The latter provision guards against
  // "giveaway" attacks.  Note that a superuser will always have both of
  // these privileges a fortiori.
  if (!have_createdb_privilege()) {
    throw ereport(21, $c, 987, 'createdb')(errcode(16797828), errmsg("permission denied to create database"));
  }
  check_can_set_role(GetUserId(), datdba);
  // Lookup database (template) to be cloned, and obtain share lock on it.
  // ShareLock allows two CREATE DATABASEs to work from the same template
  // concurrently, while ensuring no one is busy dropping it in parallel
  // (which would be Very Bad since we'd likely get an incomplete copy
  // without knowing it).  This also prevents any new connections from being
  // made to the source until we finish copying it, so we can be sure it
  // won't change underneath us.
  if (dbtemplate === null) {
    dbtemplate = $("template1"); // Default template database name
  }
  if (!get_db_info(dbtemplate, ShareLock, src_dboid, src_owner, src_encoding, src_istemplate, src_allowconn, src_hasloginevt, src_frozenxid, src_minmxid, src_deftablespace, src_collate, src_ctype, src_locale, src_icurules, src_locprovider, src_collversion)) {
    throw ereport(21, $c, 1011, 'createdb')(errcode(1283), errmsg("template database \"%s\" does not exist", dbtemplate));
  }
  // If the source database was in the process of being dropped, we can't
  // use it as a template.
  if (database_is_invalid_oid(src_dboid[0])) {
    throw ereport(21, $c, 1021, 'createdb')(errcode(325), errmsg("cannot use invalid database \"%s\" as template", dbtemplate), errhint("Use DROP DATABASE to drop invalid databases."));
  }
  // Permission check: to copy a DB that's not marked datistemplate, you
  // must be superuser or the owner thereof.
  if (!src_istemplate[0]) {
    if (!object_ownercheck(DatabaseRelationId, src_dboid[0], GetUserId())) {
      throw ereport(21, $c, 1033, 'createdb')(errcode(16797828), errmsg("permission denied to copy database \"%s\"", dbtemplate));
    }
  }
  // Validate the database creation strategy.
  if (strategyEl !== null && strategyEl.arg !== null) {
    let strategy: Ptr = null;
    strategy = defGetString(strategyEl);
    if (pg_strcasecmp(strategy, $("wal_log")) === 0) {
      dbstrategy = CREATEDB_WAL_LOG;
    } else if (pg_strcasecmp(strategy, $("file_copy")) === 0) {
      dbstrategy = CREATEDB_FILE_COPY;
    } else {
      throw ereport(21, $c, 1050, 'createdb')(errcode(50856066), errmsg("invalid create database strategy \"%s\"", strategy), errhint("Valid strategies are \"wal_log\" and \"file_copy\"."));
    }
  }
  // If encoding or locales are defaulted, use source's setting
  if (encoding < 0) {
    encoding = src_encoding[0];
  }
  if (dbcollate === null) {
    dbcollate = src_collate[0];
  }
  if (dbctype === null) {
    dbctype = src_ctype[0];
  }
  if (dblocprovider === 0 /* \x0 */) {
    dblocprovider = src_locprovider.$m.i8[src_locprovider.$o];
  }
  if (dblocale === null && dblocprovider === src_locprovider.$m.i8[src_locprovider.$o]) {
    dblocale = src_locale[0];
  }
  if (dbicurules === null) {
    dbicurules = src_icurules[0];
  }
  // Some encodings are client only
  if (!(encoding >= 0 && encoding <= PG_KOI8U && encoding !== PG_UNUSED_1)) {
    throw ereport(21, $c, 1072, 'createdb')(errcode(151027844), errmsg("invalid server encoding %d", encoding));
  }
  // Check that the chosen locales are valid, and get canonical spellings
  if (!check_locale(LC_COLLATE, dbcollate, canonname)) {
    if (dblocprovider === COLLPROVIDER_BUILTIN) {
      throw ereport(21, $c, 1080, 'createdb')(errcode(151027844), errmsg("invalid LC_COLLATE locale name: \"%s\"", dbcollate), errhint("If the locale name is specific to the builtin provider, use BUILTIN_LOCALE."));
    } else if (dblocprovider === COLLPROVIDER_ICU) {
      throw ereport(21, $c, 1085, 'createdb')(errcode(151027844), errmsg("invalid LC_COLLATE locale name: \"%s\"", dbcollate), errhint("If the locale name is specific to the ICU provider, use ICU_LOCALE."));
    } else {
      throw ereport(21, $c, 1090, 'createdb')(errcode(151027844), errmsg("invalid LC_COLLATE locale name: \"%s\"", dbcollate));
    }
  }
  dbcollate = canonname[0];
  if (!check_locale(LC_CTYPE, dbctype, canonname)) {
    if (dblocprovider === COLLPROVIDER_BUILTIN) {
      throw ereport(21, $c, 1098, 'createdb')(errcode(151027844), errmsg("invalid LC_CTYPE locale name: \"%s\"", dbctype), errhint("If the locale name is specific to the builtin provider, use BUILTIN_LOCALE."));
    } else if (dblocprovider === COLLPROVIDER_ICU) {
      throw ereport(21, $c, 1103, 'createdb')(errcode(151027844), errmsg("invalid LC_CTYPE locale name: \"%s\"", dbctype), errhint("If the locale name is specific to the ICU provider, use ICU_LOCALE."));
    } else {
      throw ereport(21, $c, 1108, 'createdb')(errcode(151027844), errmsg("invalid LC_CTYPE locale name: \"%s\"", dbctype));
    }
  }
  dbctype = canonname[0];
  check_encoding_locale_matches(encoding, dbcollate, dbctype);
  // validate provider-specific parameters
  if (dblocprovider !== COLLPROVIDER_BUILTIN) {
    if (builtinlocaleEl) {
      throw ereport(21, $c, 1121, 'createdb')(errcode(117833860), errmsg("BUILTIN_LOCALE cannot be specified unless locale provider is builtin"));
    }
  }
  if (dblocprovider !== COLLPROVIDER_ICU) {
    if (iculocaleEl) {
      throw ereport(21, $c, 1129, 'createdb')(errcode(117833860), errmsg("ICU locale cannot be specified unless locale provider is ICU"));
    }
    if (dbicurules) {
      throw ereport(21, $c, 1134, 'createdb')(errcode(117833860), errmsg("ICU rules cannot be specified unless locale provider is ICU"));
    }
  }
  // validate and canonicalize locale for the provider
  if (dblocprovider === COLLPROVIDER_BUILTIN) {
    // This would happen if template0 uses the libc provider but the new
    // database uses builtin.
    if (dblocale === null) {
      throw ereport(21, $c, 1147, 'createdb')(errcode(50856066), errmsg("LOCALE or BUILTIN_LOCALE must be specified"));
    }
    dblocale = builtin_validate_locale(encoding, dblocale);
  } else if (dblocprovider === COLLPROVIDER_ICU) {
    if (!is_encoding_supported_by_icu(encoding)) {
      throw ereport(21, $c, 1156, 'createdb')(errcode(50856066), errmsg("encoding \"%s\" is not supported with ICU provider", pg_encoding_to_char_private(encoding)));
    }
    // This would happen if template0 uses the libc provider but the new
    // database uses icu.
    if (dblocale === null) {
      throw ereport(21, $c, 1166, 'createdb')(errcode(50856066), errmsg("LOCALE or ICU_LOCALE must be specified"));
    }
    // During binary upgrade, or when the locale came from the template
    // database, preserve locale string. Otherwise, canonicalize to a
    // language tag.
    if (!IsBinaryUpgrade && !samePtr(dblocale, src_locale[0])) {
      const langtag: Ptr = icu_language_tag(dblocale, icu_validation_level);
      if (langtag !== null && strcmp(dblocale, langtag) !== 0) {
        ereport(18, $c, 1182, 'createdb')?.(errmsg("using standard form \"%s\" for ICU locale \"%s\"", langtag, dblocale));
        dblocale = langtag;
      }
    }
    icu_validate_locale(dblocale);
  }
  // for libc, locale comes from datcollate and datctype
  if (dblocprovider === COLLPROVIDER_LIBC) {
    dblocale = null;
  }
  // Check that the new encoding and locale settings match the source
  // database.  We insist on this because we simply copy the source data ---
  // any non-ASCII data would be wrongly encoded, and any indexes sorted
  // according to the source locale would be wrong.
  //
  // However, we assume that template0 doesn't contain any non-ASCII data
  // nor any indexes that depend on collation or ctype, so template0 can be
  // used as template for creating a database with any encoding or locale.
  if (strcmp(dbtemplate, $("template0")) !== 0) {
    if (encoding !== src_encoding[0]) {
      throw ereport(21, $c, 1210, 'createdb')(errcode(50856066), errmsg("new encoding (%s) is incompatible with the encoding of the template database (%s)", pg_encoding_to_char_private(encoding), pg_encoding_to_char_private(src_encoding[0])), errhint("Use the same encoding as in the template database, or use template0 as template."));
    }
    if (strcmp(dbcollate, src_collate[0]) !== 0) {
      throw ereport(21, $c, 1218, 'createdb')(errcode(50856066), errmsg("new collation (%s) is incompatible with the collation of the template database (%s)", dbcollate, src_collate[0]), errhint("Use the same collation as in the template database, or use template0 as template."));
    }
    if (strcmp(dbctype, src_ctype[0]) !== 0) {
      throw ereport(21, $c, 1225, 'createdb')(errcode(50856066), errmsg("new LC_CTYPE (%s) is incompatible with the LC_CTYPE of the template database (%s)", dbctype, src_ctype[0]), errhint("Use the same LC_CTYPE as in the template database, or use template0 as template."));
    }
    if (dblocprovider !== src_locprovider.$m.i8[src_locprovider.$o]) {
      throw ereport(21, $c, 1232, 'createdb')(errcode(50856066), errmsg("new locale provider (%s) does not match locale provider of the template database (%s)", collprovider_name(dblocprovider), collprovider_name(src_locprovider.$m.i8[src_locprovider.$o])), errhint("Use the same locale provider as in the template database, or use template0 as template."));
    }
    if (dblocprovider === COLLPROVIDER_ICU) {
      let val1: Ptr = null;
      let val2: Ptr = null;
      if (strcmp(dblocale, src_locale[0]) !== 0) {
        throw ereport(21, $c, 1246, 'createdb')(errcode(50856066), errmsg("new ICU locale (%s) is incompatible with the ICU locale of the template database (%s)", dblocale, src_locale[0]), errhint("Use the same ICU locale as in the template database, or use template0 as template."));
      }
      val1 = dbicurules;
      if (val1 === null) {
        val1 = $("");
      }
      val2 = src_icurules[0];
      if (val2 === null) {
        val2 = $("");
      }
      if (strcmp(val1, val2) !== 0) {
        throw ereport(21, $c, 1259, 'createdb')(errcode(50856066), errmsg("new ICU collation rules (%s) are incompatible with the ICU collation rules of the template database (%s)", val1, val2), errhint("Use the same ICU collation rules as in the template database, or use template0 as template."));
      }
    }
  }
  // If we got a collation version for the template database, check that it
  // matches the actual OS collation version.  Otherwise error; the user
  // needs to fix the template database first.  Don't complain if a
  // collation version was specified explicitly as a statement option; that
  // is used by pg_upgrade to reproduce the old state exactly.
  //
  // (If the template database has no collation version, then either the
  // platform/provider does not support collation versioning, or it's
  // template0, for which we stipulate that it does not contain
  // collation-using objects.)
  if (src_collversion[0] !== null && collversionEl === null) {
    let actual_versionstr: Ptr = null;
    let locale: Ptr = null;
    if (dblocprovider === COLLPROVIDER_LIBC) {
      locale = dbcollate;
    } else {
      locale = dblocale;
    }
    actual_versionstr = get_collation_actual_version(dblocprovider, locale);
    if (actual_versionstr === null) {
      throw ereport(21, $c, 1291, 'createdb')(errmsg("template database \"%s\" has a collation version, but no actual collation version could be determined", dbtemplate));
    }
    if (strcmp(actual_versionstr, src_collversion[0]) !== 0) {
      throw ereport(21, $c, 1296, 'createdb')(errmsg("template database \"%s\" has a collation version mismatch", dbtemplate), errdetail("The template database was created using collation version %s, but the operating system provides version %s.", src_collversion[0], actual_versionstr), errhint("Rebuild all objects in the template database that use the default collation and run ALTER DATABASE %s REFRESH COLLATION VERSION, or build PostgreSQL with the right library version.", quote_identifier(dbtemplate)));
    }
  }
  if (dbcollversion === null) {
    dbcollversion = src_collversion[0];
  }
  // Normally, we copy the collation version from the template database.
  // This last resort only applies if the template database does not have a
  // collation version, which is normally only the case for template0.
  if (dbcollversion === null) {
    let locale: Ptr = null;
    if (dblocprovider === COLLPROVIDER_LIBC) {
      locale = dbcollate;
    } else {
      locale = dblocale;
    }
    dbcollversion = get_collation_actual_version(dblocprovider, locale);
  }
  // Resolve default tablespace for new database
  if (tablespacenameEl !== null && tablespacenameEl.arg !== null) {
    let tablespacename: Ptr = null;
    let aclresult: AclResult = 0;
    tablespacename = defGetString(tablespacenameEl);
    dst_deftablespace = get_tablespace_oid(tablespacename, false);
    // check permissions
    aclresult = object_aclcheck(TableSpaceRelationId, dst_deftablespace, GetUserId(), 512n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_TABLESPACE, tablespacename);
    }
    // pg_global must never be the default tablespace
    if (dst_deftablespace === GLOBALTABLESPACE_OID) {
      throw ereport(21, $c, 1345, 'createdb')(errcode(50856066), errmsg("pg_global cannot be used as default tablespace"));
    }
    // If we are trying to change the default tablespace of the template,
    // we require that the template not have any files in the new default
    // tablespace.  This is necessary because otherwise the copied
    // database would contain pg_class rows that refer to its default
    // tablespace both explicitly (by OID) and implicitly (as zero), which
    // would cause problems.  For example another CREATE DATABASE using
    // the copied database as template, and trying to change its default
    // tablespace again, would yield outright incorrect results (it would
    // improperly move tables to the new default tablespace that should
    // stay in the same tablespace).
    if (dst_deftablespace !== src_deftablespace[0]) {
      let srcpath: Ptr = null;
      srcpath = GetDatabasePath(src_dboid[0], dst_deftablespace);
      const st = new stat_();
      if (stat(srcpath, st) === 0 && (st.st_mode & 61440) === 16384 && !directory_is_empty(srcpath)) {
        throw ereport(21, $c, 1371, 'createdb')(errcode(1088), errmsg("cannot assign new default tablespace \"%s\"", tablespacename), errdetail("There is a conflict because database \"%s\" already has some tables in this tablespace.", dbtemplate));
      }
      pfree(srcpath);
    }
  } else {
    // Use template database's default tablespace
    dst_deftablespace = src_deftablespace[0];
    // Note there is no additional permission check in this path
  }
  // If built with appropriate switch, whine when regression-testing
  // conventions for database names are violated.  But don't complain during
  // initdb.
  // Check for db name conflict.  This is just to give a more friendly error
  // message than "unique index violation".  There's a race condition but
  // we're willing to accept the less friendly message in that case.
  if (get_database_oid(dbname, true) !== 0) {
    throw ereport(21, $c, 1403, 'createdb')(errcode(67240068), errmsg("database \"%s\" already exists", dbname));
  }
  // The source DB can't have any active backends, except this one
  // (exception is to allow CREATE DB while connected to template1).
  // Otherwise we might copy inconsistent data.
  //
  // This should be last among the basic error checks, because it involves
  // potential waiting; we may as well throw an error first if we're gonna
  // throw one.
  if (CountOtherDBBackends(src_dboid[0], notherbackends, npreparedxacts)) {
    throw ereport(21, $c, 1417, 'createdb')(errcode(100663621), errmsg("source database \"%s\" is being accessed by other users", dbtemplate), errdetail_busy_db(notherbackends[0], npreparedxacts[0]));
  }
  // Select an OID for the new database, checking that it doesn't have a
  // filename conflict with anything already existing in the tablespace
  // directories.
  pg_database_rel = table_open(DatabaseRelationId, RowExclusiveLock);
  // If database OID is configured, check if the OID is already in use or
  // data directory already exists.
  if (dboid !== 0) {
    const existing_dbname: Ptr = get_database_name(dboid);
    if (existing_dbname !== null) {
      throw ereport(21, $c, 1439, 'createdb')(errcode(50856066), errmsg("database OID %u is already in use by database \"%s\"", dboid, existing_dbname));
    }
    if (check_db_file_conflict(dboid)) {
      throw ereport(21, $c, 1445, 'createdb')(errcode(50856066), errmsg("data directory with the specified OID %u already exists", dboid));
    }
  } else {
    // Select an OID for the new database if is not explicitly configured.
    do {
      dboid = GetNewOidWithIndex(pg_database_rel, DatabaseOidIndexId, Anum_pg_database_oid);
    } while (check_db_file_conflict(dboid));
  }
  // Insert a new tuple into pg_database.  This establishes our ownership of
  // the new database name (anyone else trying to insert the same name will
  // block on the unique index, and fail after we commit).
  const new_record = padArray(newArray<Datum>(18, 0), [0]);
  // Form tuple
  new_record[Anum_pg_database_oid - 1] = ObjectIdGetDatum(dboid);
  new_record[Anum_pg_database_datname - 1] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(dbname));
  new_record[Anum_pg_database_datdba - 1] = ObjectIdGetDatum(datdba);
  new_record[Anum_pg_database_encoding - 1] = Int32GetDatum(encoding);
  new_record[Anum_pg_database_datlocprovider - 1] = CharGetDatum(dblocprovider);
  new_record[Anum_pg_database_datistemplate - 1] = BoolGetDatum(dbistemplate);
  new_record[Anum_pg_database_datallowconn - 1] = BoolGetDatum(dballowconnections);
  new_record[Anum_pg_database_dathasloginevt - 1] = BoolGetDatum(src_hasloginevt[0]);
  new_record[Anum_pg_database_datconnlimit - 1] = Int32GetDatum(dbconnlimit);
  new_record[Anum_pg_database_datfrozenxid - 1] = TransactionIdGetDatum(src_frozenxid[0]);
  new_record[Anum_pg_database_datminmxid - 1] = TransactionIdGetDatum(src_minmxid[0]);
  new_record[Anum_pg_database_dattablespace - 1] = ObjectIdGetDatum(dst_deftablespace);
  new_record[Anum_pg_database_datcollate - 1] = cstring_to_text(dbcollate) ?? 0;
  new_record[Anum_pg_database_datctype - 1] = cstring_to_text(dbctype) ?? 0;
  const new_record_nulls = padArray(newArray(18, false), [false]);
  if (dblocale) {
    new_record[Anum_pg_database_datlocale - 1] = cstring_to_text(dblocale) ?? 0;
  } else {
    new_record_nulls[Anum_pg_database_datlocale - 1] = true;
  }
  if (dbicurules) {
    new_record[Anum_pg_database_daticurules - 1] = cstring_to_text(dbicurules) ?? 0;
  } else {
    new_record_nulls[Anum_pg_database_daticurules - 1] = true;
  }
  if (dbcollversion) {
    new_record[Anum_pg_database_datcollversion - 1] = cstring_to_text(dbcollversion) ?? 0;
  } else {
    new_record_nulls[Anum_pg_database_datcollversion - 1] = true;
  }
  // We deliberately set datacl to default (NULL), rather than copying it
  // from the template database.  Copying it would be a bad idea when the
  // owner is not the same as the template's owner.
  new_record_nulls[Anum_pg_database_datacl - 1] = true;
  tuple = heap_form_tuple(pg_database_rel.rd_att, new_record, new_record_nulls);
  if (testing) {
    InjectionPointRun($("createdb-before-catalog-insert"), null);
  }
  CatalogTupleInsert(pg_database_rel, tuple);
  // Now generate additional catalog entries associated with the new DB
  // Register owner dependency
  recordDependencyOnOwner(DatabaseRelationId, dboid, datdba);
  // Create pg_shdepend entries for objects within database
  copyTemplateDependencies(src_dboid[0], dboid);
  // Post creation hook for new database
  if (object_access_hook) {
    RunObjectPostCreateHook(1262, dboid, 0, false);
  }
  // If we're going to be reading data for the to-be-created database into
  // shared_buffers, take a lock on it. Nobody should know that this
  // database exists yet, but it's good to maintain the invariant that an
  // AccessExclusiveLock on the database is sufficient to drop all of its
  // buffers without worrying about more being read later.
  //
  // Note that we need to do this before entering the
  // PG_ENSURE_ERROR_CLEANUP block below, because createdb_failure_callback
  // expects this lock to be held already.
  if (dbstrategy === CREATEDB_WAL_LOG) {
    LockSharedObject(DatabaseRelationId, dboid, 0, AccessShareLock);
  }
  const fparms = new createdb_failure_params();
  // Once we start copying subdirectories, we need to be able to clean 'em
  // up if we fail.  Use an ENSURE block to make sure this happens.  (This
  // is not a 100% solution, because of the possibility of failure during
  // transaction commit after we leave this routine, but it should handle
  // most scenarios.)
  fparms.src_dboid = src_dboid[0];
  fparms.dest_dboid = dboid;
  fparms.strategy = dbstrategy;
  before_shmem_exit(createdb_failure_callback, fparms ?? 0);
  const $ctx1 = tryStart();
  try {
    {
      // If the user has asked to create a database with WAL_LOG strategy
      // then call CreateDatabaseUsingWalLog, which will copy the database
      // at the block level and it will WAL log each copied block.
      // Otherwise, call CreateDatabaseUsingFileCopy that will copy the
      // database file by file.
      if (dbstrategy === CREATEDB_WAL_LOG) {
        CreateDatabaseUsingWalLog(src_dboid[0], dboid, src_deftablespace[0], dst_deftablespace);
      } else {
        CreateDatabaseUsingFileCopy(src_dboid[0], dboid, src_deftablespace[0], dst_deftablespace);
      }
      // Close pg_database, but keep lock till commit.
      table_close(pg_database_rel, NoLock);
      // Force synchronous commit, thus minimizing the window between
      // creation of the database files and committal of the transaction. If
      // we crash before committing, we'll have a DB that's taking up disk
      // space but is not in pg_database, which is not good.
      ForceSyncCommit();
    }
    cancel_before_shmem_exit(createdb_failure_callback, fparms ?? 0);
  } catch ($e) {
    catchError($e, $ctx1);
    {
      cancel_before_shmem_exit(createdb_failure_callback, fparms ?? 0);
      createdb_failure_callback(0, fparms ?? 0);
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  return dboid;
}

/**
 * Check whether chosen encoding matches chosen locale settings.  This
 * restriction is necessary because libc's locale-specific code usually
 * fails when presented with data in an encoding it's not expecting. We
 * allow mismatch in four cases:
 *
 * 1. locale encoding = SQL_ASCII, which means that the locale is C/POSIX
 * which works with any encoding.
 *
 * 2. locale encoding = -1, which means that we couldn't determine the
 * locale's encoding and have to trust the user to get it right.
 *
 * 3. selected encoding is UTF8 and platform is win32. This is because
 * UTF8 is a pseudo codepage that is supported in all locales since it's
 * converted to UTF16 before being used.
 *
 * 4. selected encoding is SQL_ASCII, but only if you're a superuser. This
 * is risky but we have historically allowed it --- notably, the
 * regression tests require it.
 *
 * Note: if you change this policy, fix initdb to match.
 */
export function check_encoding_locale_matches(encoding: number, collate: Ptr, ctype: Ptr): void {
  const ctype_encoding: number = pg_get_encoding_from_locale(ctype, true);
  const collate_encoding: number = pg_get_encoding_from_locale(collate, true);
  if (!(ctype_encoding === encoding || ctype_encoding === PG_SQL_ASCII || ctype_encoding === -1 || encoding === PG_SQL_ASCII && superuser())) {
    throw ereport(21, $c, 1620, 'check_encoding_locale_matches')(errcode(50856066), errmsg("encoding \"%s\" does not match locale \"%s\"", pg_encoding_to_char_private(encoding), ctype), errdetail("The chosen LC_CTYPE setting requires encoding \"%s\".", pg_encoding_to_char_private(ctype_encoding)));
  }
  if (!(collate_encoding === encoding || collate_encoding === PG_SQL_ASCII || collate_encoding === -1 || encoding === PG_SQL_ASCII && superuser())) {
    throw ereport(21, $c, 1635, 'check_encoding_locale_matches')(errcode(50856066), errmsg("encoding \"%s\" does not match locale \"%s\"", pg_encoding_to_char_private(encoding), collate), errdetail("The chosen LC_COLLATE setting requires encoding \"%s\".", pg_encoding_to_char_private(collate_encoding)));
  }
}

/** Error cleanup callback for createdb */
export function createdb_failure_callback(code: number, arg: Datum): void {
  const fparms: createdb_failure_params = DatumGetPointer(arg);
  // If we were copying database at block levels then drop pages for the
  // destination database that are in the shared buffer cache.  And tell
  // checkpointer to forget any pending fsync and unlink requests for files
  // in the database.  The reasoning behind doing this is same as explained
  // in dropdb function.  But unlike dropdb we don't need to call
  // pgstat_drop_database because this database is still not created so
  // there should not be any stat for this.
  if (fparms.strategy === CREATEDB_WAL_LOG) {
    DropDatabaseBuffers(fparms.dest_dboid);
    ForgetDatabaseSyncRequests(fparms.dest_dboid);
    // Release lock on the target database.
    UnlockSharedObject(DatabaseRelationId, fparms.dest_dboid, 0, AccessShareLock);
  }
  // Release lock on source database before doing recursive remove. This is
  // not essential but it seems desirable to release the lock as soon as
  // possible.
  UnlockSharedObject(DatabaseRelationId, fparms.src_dboid, 0, ShareLock);
  // Throw away any successfully copied subdirectories
  remove_dbtablespaces(fparms.dest_dboid);
}

/** DROP DATABASE */
export function dropdb(dbname: Ptr, missing_ok: boolean, force: boolean): void {
  const db_id = [0];
  const db_istemplate = [false];
  let pgdbrel: RelationData = null;
  const tup = [null] as Arr<HeapTupleData>;
  const inplace_state = [null] as Arr<any>;
  let datform: FormData_pg_database = null;
  const notherbackends = [0];
  const npreparedxacts = [0];
  const nslots = [0];
  const nslots_active = [0];
  let nsubscriptions: number = 0;
  // Look up the target database's OID, and get exclusive lock on it. We
  // need this to ensure that no new backend starts up in the target
  // database while we are deleting it (see postinit.c), and that no one is
  // using it as a CREATE DATABASE template or trying to delete it for
  // themselves.
  pgdbrel = table_open(DatabaseRelationId, RowExclusiveLock);
  if (!get_db_info(dbname, AccessExclusiveLock, db_id, null, null, db_istemplate, null, null, null, null, null, null, null, null, null, null, null)) {
    if (!missing_ok) {
      throw ereport(21, $c, 1714, 'dropdb')(errcode(1283), errmsg("database \"%s\" does not exist", dbname));
    } else {
      // Close pg_database, release the lock, since we changed nothing
      table_close(pgdbrel, RowExclusiveLock);
      ereport(18, $c, 1722, 'dropdb')?.(errmsg("database \"%s\" does not exist, skipping", dbname));
      return;
    }
  }
  // Permission checks
  if (!object_ownercheck(DatabaseRelationId, db_id[0], GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_DATABASE, dbname);
  }
  // DROP hook for the database being removed
  if (object_access_hook) {
    RunObjectDropHook(1262, db_id[0], 0, 0);
  }
  // Disallow dropping a DB that is marked istemplate.  This is just to
  // prevent people from accidentally dropping template0 or template1; they
  // can do so if they're really determined ...
  if (db_istemplate[0]) {
    throw ereport(21, $c, 1745, 'dropdb')(errcode(151027844), errmsg("cannot drop a template database"));
  }
  // Obviously can't drop my own database
  if (db_id[0] === MyDatabaseId) {
    throw ereport(21, $c, 1751, 'dropdb')(errcode(100663621), errmsg("cannot drop the currently open database"));
  }
  // Check whether there are active logical slots that refer to the
  // to-be-dropped database. The database lock we are holding prevents the
  // creation of new slots using the database or existing slots becoming
  // active.
  ReplicationSlotsCountDBSlots(db_id[0], nslots, nslots_active);
  if (nslots_active[0]) {
    throw ereport(21, $c, 1764, 'dropdb')(errcode(100663621), errmsg("database \"%s\" is used by an active logical replication slot", dbname), errdetail_plural($("There is %d active slot."), $("There are %d active slots."), nslots_active[0], nslots_active[0]));
  }
  // Check if there are subscriptions defined in the target database.
  //
  // We can't drop them automatically because they might be holding
  // resources in other databases/instances.
  if ((nsubscriptions = CountDBSubscriptions(db_id[0])) > 0) {
    throw ereport(21, $c, 1780, 'dropdb')(errcode(100663621), errmsg("database \"%s\" is being used by logical replication subscription", dbname), errdetail_plural($("There is %d subscription."), $("There are %d subscriptions."), nsubscriptions, nsubscriptions));
  }
  // Attempt to terminate all existing connections to the target database if
  // the user has requested to do so.
  if (force) {
    TerminateOtherDBBackends(db_id[0]);
  }
  // Check for other backends in the target database.  (Because we hold the
  // database lock, no new ones can start after this.)
  //
  // As in CREATE DATABASE, check this after other error conditions.
  if (CountOtherDBBackends(db_id[0], notherbackends, npreparedxacts)) {
    throw ereport(21, $c, 1803, 'dropdb')(errcode(100663621), errmsg("database \"%s\" is being accessed by other users", dbname), errdetail_busy_db(notherbackends[0], npreparedxacts[0]));
  }
  // Delete any comments or security labels associated with the database.
  DeleteSharedComments(db_id[0], DatabaseRelationId);
  DeleteSharedSecurityLabel(db_id[0], DatabaseRelationId);
  // Remove settings associated with this database
  DropSetting(db_id[0], InvalidOid);
  // Remove shared dependency references for the database.
  dropDatabaseDependencies(db_id[0]);
  // Tell the cumulative stats system to forget it immediately, too.
  pgstat_drop_database(db_id[0]);
  const scankey = new ScanKeyData();
  // Except for the deletion of the catalog row, subsequent actions are not
  // transactional (consider DropDatabaseBuffers() discarding modified
  // buffers). But we might crash or get interrupted below. To prevent
  // accesses to a database with invalid contents, mark the database as
  // invalid using an in-place update.
  //
  // We need to flush the WAL before continuing, to guarantee the
  // modification is durable before performing irreversible filesystem
  // operations.
  ScanKeyInit(scankey, Anum_pg_database_datname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(dbname));
  systable_inplace_update_begin(pgdbrel, DatabaseNameIndexId, true, null, 1, scankey, tup, inplace_state);
  if (tup[0] === null) {
    throw elog(21, $c, 1848, 'dropdb')("cache lookup failed for database %u", db_id[0]);
  }
  datform = FormData_pg_database.of(GETSTRUCT(tup[0]));
  datform.datconnlimit = DATCONNLIMIT_INVALID_DB;
  systable_inplace_update_finish(inplace_state[0], tup[0]);
  XLogFlush(XactLastRecEnd);
  // Also delete the tuple - transactionally. If this transaction commits,
  // the row will be gone, but if we fail, dropdb() can be invoked again.
  CatalogTupleDelete(pgdbrel, tup[0].t_self);
  heap_freetuple(tup[0]);
  // Drop db-specific replication slots.
  ReplicationSlotsDropDBSlots(db_id[0]);
  // Drop pages for this database that are in the shared buffer cache. This
  // is important to ensure that no remaining backend tries to write out a
  // dirty buffer to the dead database later...
  DropDatabaseBuffers(db_id[0]);
  // Tell checkpointer to forget any pending fsync and unlink requests for
  // files in the database; else the fsyncs will fail at next checkpoint, or
  // worse, it will delete files that belong to a newly created database
  // with the same OID.
  ForgetDatabaseSyncRequests(db_id[0]);
  // Force a checkpoint to make sure the checkpointer has received the
  // message sent by ForgetDatabaseSyncRequests.
  RequestCheckpoint(CHECKPOINT_FAST | CHECKPOINT_FORCE | CHECKPOINT_WAIT);
  // Close all smgr fds in all backends.
  WaitForProcSignalBarrier(EmitProcSignalBarrier(PROCSIGNAL_BARRIER_SMGRRELEASE));
  // Remove all tablespace subdirs belonging to the database.
  remove_dbtablespaces(db_id[0]);
  // Close pg_database, but keep lock till commit.
  table_close(pgdbrel, NoLock);
  // Force synchronous commit, thus minimizing the window between removal of
  // the database files and committal of the transaction. If we crash before
  // committing, we'll have a DB that's gone on disk but still there
  // according to pg_database, which is not good.
  ForceSyncCommit();
}

/** Rename database */
export function RenameDatabase(oldname: Ptr, newname: Ptr): ObjectAddress {
  const db_id = [0];
  let newtup: HeapTupleData = null;
  let rel: RelationData = null;
  const notherbackends = [0];
  const npreparedxacts = [0];
  // Report error if name has \n or \r character.
  if (strpbrk(newname, $("\n\r"))) {
    throw ereport(21, $c, 1926, 'RenameDatabase')(errcode(50856066), errmsg("database name \"%s\" contains a newline or carriage return character", newname));
  }
  // Look up the target database's OID, and get exclusive lock on it. We
  // need this for the same reasons as DROP DATABASE.
  rel = table_open(DatabaseRelationId, RowExclusiveLock);
  if (!get_db_info(oldname, AccessExclusiveLock, db_id, null, null, null, null, null, null, null, null, null, null, null, null, null, null)) {
    throw ereport(21, $c, 1938, 'RenameDatabase')(errcode(1283), errmsg("database \"%s\" does not exist", oldname));
  }
  // must be owner
  if (!object_ownercheck(DatabaseRelationId, db_id[0], GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_DATABASE, oldname);
  }
  // must have createdb rights
  if (!have_createdb_privilege()) {
    throw ereport(21, $c, 1949, 'RenameDatabase')(errcode(16797828), errmsg("permission denied to rename database"));
  }
  // If built with appropriate switch, whine when regression-testing
  // conventions for database names are violated.
  // Make sure the new name doesn't exist.  See notes for same error in
  // CREATE DATABASE.
  if (get_database_oid(newname, true) !== 0) {
    throw ereport(21, $c, 1967, 'RenameDatabase')(errcode(67240068), errmsg("database \"%s\" already exists", newname));
  }
  // XXX Client applications probably store the current database somewhere,
  // so renaming it could cause confusion.  On the other hand, there may not
  // be an actual problem besides a little confusion, so think about this
  // and decide.
  if (db_id[0] === MyDatabaseId) {
    throw ereport(21, $c, 1978, 'RenameDatabase')(errcode(1088), errmsg("current database cannot be renamed"));
  }
  // Make sure the database does not have active sessions.  This is the same
  // concern as above, but applied to other sessions.
  //
  // As in CREATE DATABASE, check this after other error conditions.
  if (CountOtherDBBackends(db_id[0], notherbackends, npreparedxacts)) {
    throw ereport(21, $c, 1989, 'RenameDatabase')(errcode(100663621), errmsg("database \"%s\" is being accessed by other users", oldname), errdetail_busy_db(notherbackends[0], npreparedxacts[0]));
  }
  // rename
  newtup = SearchSysCacheLockedCopy1(DATABASEOID, ObjectIdGetDatum(db_id[0]));
  if (newtup === null) {
    throw elog(21, $c, 1998, 'RenameDatabase')("cache lookup failed for database %u", db_id[0]);
  }
  let otid = ItemPointerData.alloc();
  setPlain(otid, newtup.t_self, 6);
  namestrcpy(FormData_pg_database.of(GETSTRUCT(newtup)).datname, newname);
  CatalogTupleUpdate(rel, otid, newtup);
  UnlockTuple(rel, otid, InplaceUpdateTupleLock);
  if (object_access_hook) {
    RunObjectPostAlterHook(1262, db_id[0], 0, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 1262;
  address.objectId = db_id[0];
  address.objectSubId = 0;
  // Close pg_database, but keep lock till commit.
  table_close(rel, NoLock);
  return address;
}

/** ALTER DATABASE SET TABLESPACE */
export function movedb(dbname: Ptr, tblspcname: Ptr): void {
  const db_id = [0];
  let pgdbrel: RelationData = null;
  const notherbackends = [0];
  const npreparedxacts = [0];
  let oldtuple: HeapTupleData = null;
  let newtuple: HeapTupleData = null;
  const src_tblspcoid = scalarBox("u32", 0);
  let dst_tblspcoid: Oid = 0;
  let sysscan: SysScanDescData = null;
  let aclresult: AclResult = 0;
  let src_dbpath: Ptr = null;
  let dst_dbpath: Ptr = null;
  let dstdir: DIR = null;
  let xlde: dirent = null;
  // Look up the target database's OID, and get exclusive lock on it. We
  // need this to ensure that no new backend starts up in the database while
  // we are moving it, and that no one is using it as a CREATE DATABASE
  // template or trying to delete it.
  pgdbrel = table_open(DatabaseRelationId, RowExclusiveLock);
  if (!get_db_info(dbname, AccessExclusiveLock, db_id, null, null, null, null, null, null, null, src_tblspcoid, null, null, null, null, null, null)) {
    throw ereport(21, $c, 2050, 'movedb')(errcode(1283), errmsg("database \"%s\" does not exist", dbname));
  }
  // We actually need a session lock, so that the lock will persist across
  // the commit/restart below.  (We could almost get away with letting the
  // lock be released at commit, except that someone could try to move
  // relations of the DB back into the old directory while we rmtree() it.)
  LockSharedObjectForSession(DatabaseRelationId, db_id[0], 0, AccessExclusiveLock);
  // Permission checks
  if (!object_ownercheck(DatabaseRelationId, db_id[0], GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_DATABASE, dbname);
  }
  // Obviously can't move the tables of my own database
  if (db_id[0] === MyDatabaseId) {
    throw ereport(21, $c, 2074, 'movedb')(errcode(100663621), errmsg("cannot change the tablespace of the currently open database"));
  }
  // Get tablespace's oid
  dst_tblspcoid = get_tablespace_oid(tblspcname, false);
  // Permission checks
  aclresult = object_aclcheck(TableSpaceRelationId, dst_tblspcoid, GetUserId(), 512n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_TABLESPACE, tblspcname);
  }
  // pg_global must never be the default tablespace
  if (dst_tblspcoid === GLOBALTABLESPACE_OID) {
    throw ereport(21, $c, 2096, 'movedb')(errcode(50856066), errmsg("pg_global cannot be used as default tablespace"));
  }
  // No-op if same tablespace
  if (src_tblspcoid[0] === dst_tblspcoid) {
    table_close(pgdbrel, NoLock);
    UnlockSharedObjectForSession(DatabaseRelationId, db_id[0], 0, AccessExclusiveLock);
    return;
  }
  // Check for other backends in the target database.  (Because we hold the
  // database lock, no new ones can start after this.)
  //
  // As in CREATE DATABASE, check this after other error conditions.
  if (CountOtherDBBackends(db_id[0], notherbackends, npreparedxacts)) {
    throw ereport(21, $c, 2118, 'movedb')(errcode(100663621), errmsg("database \"%s\" is being accessed by other users", dbname), errdetail_busy_db(notherbackends[0], npreparedxacts[0]));
  }
  // Get old and new database paths
  src_dbpath = GetDatabasePath(db_id[0], src_tblspcoid[0]);
  dst_dbpath = GetDatabasePath(db_id[0], dst_tblspcoid);
  // Force a checkpoint before proceeding. This will force all dirty
  // buffers, including those of unlogged tables, out to disk, to ensure
  // source database is up-to-date on disk for the copy.
  // FlushDatabaseBuffers() would suffice for that, but we also want to
  // process any pending unlink requests. Otherwise, the check for existing
  // files in the target directory might fail unnecessarily, not to mention
  // that the copy might fail due to source files getting deleted under it.
  // On Windows, this also ensures that background procs don't hold any open
  // files, which would cause rmdir() to fail.
  RequestCheckpoint(CHECKPOINT_FAST | CHECKPOINT_FORCE | CHECKPOINT_WAIT | CHECKPOINT_FLUSH_UNLOGGED);
  // Close all smgr fds in all backends.
  WaitForProcSignalBarrier(EmitProcSignalBarrier(PROCSIGNAL_BARRIER_SMGRRELEASE));
  // Now drop all buffers holding data of the target database; they should
  // no longer be dirty so DropDatabaseBuffers is safe.
  //
  // It might seem that we could just let these buffers age out of shared
  // buffers naturally, since they should not get referenced anymore.  The
  // problem with that is that if the user later moves the database back to
  // its original tablespace, any still-surviving buffers would appear to
  // contain valid data again --- but they'd be missing any changes made in
  // the database while it was in the new tablespace.  In any case, freeing
  // buffers that should never be used again seems worth the cycles.
  //
  // Note: it'd be sufficient to get rid of buffers matching db_id and
  // src_tblspcoid, but bufmgr.c presently provides no API for that.
  DropDatabaseBuffers(db_id[0]);
  // Check for existence of files in the target directory, i.e., objects of
  // this database that are already in the target tablespace.  We can't
  // allow the move in such a case, because we would need to change those
  // relations' pg_class.reltablespace entries to zero, and we don't have
  // access to the DB's pg_class to do so.
  dstdir = AllocateDir(dst_dbpath);
  if (dstdir !== null) {
    while ((xlde = ReadDir(dstdir, dst_dbpath)) !== null) {
      if (strcmp(xlde.d_name, $(".")) === 0 || strcmp(xlde.d_name, $("..")) === 0) {
        continue;
      }
      throw ereport(21, $c, 2180, 'movedb')(errcode(325), errmsg("some relations of database \"%s\" are already in tablespace \"%s\"", dbname, tblspcname), errhint("You must move them back to the database's default tablespace before using this command."));
    }
    FreeDir(dstdir);
    // The directory exists but is empty. We must remove it before using
    // the copydir function.
    if (rmdir(dst_dbpath) !== 0) {
      throw elog(21, $c, 2194, 'movedb')("could not remove directory \"%s\": %m", dst_dbpath);
    }
  }
  const fparms = new movedb_failure_params();
  // Use an ENSURE block to make sure we remove the debris if the copy fails
  // (eg, due to out-of-disk-space).  This is not a 100% solution, because
  // of the possibility of failure during transaction commit, but it should
  // handle most scenarios.
  fparms.dest_dboid = db_id[0];
  fparms.dest_tsoid = dst_tblspcoid;
  const scankey = new ScanKeyData();
  before_shmem_exit(movedb_failure_callback, fparms ?? 0);
  const $ctx1 = tryStart();
  try {
    {
      // Copy files from the old tablespace to the new one
      copydir(src_dbpath, dst_dbpath, false);
      {
        // Record the filesystem change in XLOG
        const xlrec = xl_dbase_create_file_copy_rec.alloc();
        xlrec.db_id = db_id[0];
        xlrec.tablespace_id = dst_tblspcoid;
        xlrec.src_db_id = db_id[0];
        xlrec.src_tablespace_id = src_tblspcoid[0];
        XLogBeginInsert();
        XLogRegisterData(xlrec, xl_dbase_create_file_copy_rec.$size);
        XLogInsert(RM_DBASE_ID, XLOG_DBASE_CREATE_FILE_COPY | XLR_SPECIAL_REL_UPDATE);
      }
      // Update the database's pg_database tuple
      ScanKeyInit(scankey, Anum_pg_database_datname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(dbname));
      sysscan = systable_beginscan(pgdbrel, DatabaseNameIndexId, true, null, 1, scankey);
      oldtuple = systable_getnext(sysscan);
      if (oldtuple === null) { // shouldn't happen...
        throw ereport(21, $c, 2248, 'movedb')(errcode(1283), errmsg("database \"%s\" does not exist", dbname));
      }
      LockTuple(pgdbrel, oldtuple.t_self, InplaceUpdateTupleLock);
      const new_record = padArray(newArray<Datum>(18, 0), [0]);
      new_record[Anum_pg_database_dattablespace - 1] = ObjectIdGetDatum(dst_tblspcoid);
      const new_record_repl = padArray(newArray(18, false), [false]);
      new_record_repl[Anum_pg_database_dattablespace - 1] = true;
      const new_record_nulls = padArray(newArray(18, false), [false]);
      newtuple = heap_modify_tuple(oldtuple, pgdbrel.rd_att, new_record, new_record_nulls, new_record_repl);
      CatalogTupleUpdate(pgdbrel, oldtuple.t_self, newtuple);
      UnlockTuple(pgdbrel, oldtuple.t_self, InplaceUpdateTupleLock);
      if (object_access_hook) {
        RunObjectPostAlterHook(1262, db_id[0], 0, 0, false);
      }
      systable_endscan(sysscan);
      // Force another checkpoint here.  As in CREATE DATABASE, this is to
      // ensure that we don't have to replay a committed
      // XLOG_DBASE_CREATE_FILE_COPY operation, which would cause us to lose
      // any unlogged operations done in the new DB tablespace before the
      // next checkpoint.
      RequestCheckpoint(CHECKPOINT_FAST | CHECKPOINT_FORCE | CHECKPOINT_WAIT);
      // Force synchronous commit, thus minimizing the window between
      // copying the database files and committal of the transaction. If we
      // crash before committing, we'll leave an orphaned set of files on
      // disk, which is not fatal but not good either.
      ForceSyncCommit();
      // Close pg_database, but keep lock till commit.
      table_close(pgdbrel, NoLock);
    }
    cancel_before_shmem_exit(movedb_failure_callback, fparms ?? 0);
  } catch ($e) {
    catchError($e, $ctx1);
    {
      cancel_before_shmem_exit(movedb_failure_callback, fparms ?? 0);
      movedb_failure_callback(0, fparms ?? 0);
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  // Commit the transaction so that the pg_database update is committed. If
  // we crash while removing files, the database won't be corrupt, we'll
  // just leave some orphaned files in the old directory.
  //
  // (This is OK because we know we aren't inside a transaction block.)
  //
  // XXX would it be safe/better to do this inside the ensure block?  Not
  // convinced it's a good idea; consider elog just after the transaction
  // really commits.
  PopActiveSnapshot();
  CommitTransactionCommand();
  // Start new transaction for the remaining work; don't need a snapshot
  StartTransactionCommand();
  // Remove files from the old tablespace
  if (!rmtree(src_dbpath, true)) {
    ereport(19, $c, 2312, 'movedb')?.(errmsg("some useless files may be left behind in old database directory \"%s\"", src_dbpath));
  }
  {
    // Record the filesystem change in XLOG
    const xlrec = xl_dbase_drop_rec.alloc();
    xlrec.db_id = db_id[0];
    xlrec.ntablespaces = 1;
    XLogBeginInsert();
    XLogRegisterData(xlrec, xl_dbase_drop_rec.$size);
    XLogRegisterData(typed(src_tblspcoid, "u32"), 4);
    XLogInsert(RM_DBASE_ID, XLOG_DBASE_DROP | XLR_SPECIAL_REL_UPDATE);
  }
  // Now it's safe to release the database lock
  UnlockSharedObjectForSession(DatabaseRelationId, db_id[0], 0, AccessExclusiveLock);
  pfree(src_dbpath);
  pfree(dst_dbpath);
}

/** Error cleanup callback for movedb */
export function movedb_failure_callback(code: number, arg: Datum): void {
  const fparms: movedb_failure_params = DatumGetPointer(arg);
  let dstpath: Ptr = null;
  // Get rid of anything we managed to copy to the target directory
  dstpath = GetDatabasePath(fparms.dest_dboid, fparms.dest_tsoid);
  rmtree(dstpath, true);
  pfree(dstpath);
}

/** Process options and call dropdb function. */
export function DropDatabase(pstate: ParseState, stmt: DropdbStmt): void {
  let force: boolean = false;
  let lc: ListCell = null;
  for (let lc__state = { l: stmt.options, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const opt: DefElem = lc.ptr_value;
    if (strcmp(opt.defname, $("force")) === 0) {
      force = true;
    } else {
      throw ereport(21, $c, 2372, 'DropDatabase')(errcode(16801924), errmsg("unrecognized %s option \"%s\"", "DROP DATABASE", opt.defname), parser_errposition(pstate, opt.location));
    }
  }
  dropdb(stmt.dbname, stmt.missing_ok, force);
}

/** ALTER DATABASE name ... */
export function AlterDatabase(pstate: ParseState, stmt: AlterDatabaseStmt, isTopLevel: boolean): Oid {
  let rel: RelationData = null;
  let dboid: Oid = 0;
  let tuple: HeapTupleData = null;
  let newtuple: HeapTupleData = null;
  let datform: FormData_pg_database = null;
  let scan: SysScanDescData = null;
  let option: ListCell = null;
  let dbistemplate: boolean = false;
  let dballowconnections: boolean = true;
  let dbconnlimit: number = DATCONNLIMIT_UNLIMITED;
  let distemplate: DefElem = null;
  let dallowconnections: DefElem = null;
  let dconnlimit: DefElem = null;
  let dtablespace: DefElem = null;
  // Extract options from the statement node tree
  for (let option__state = { l: stmt.options, i: 0 } as ForEachState; option__state.l !== null && option__state.i < option__state.l.length ? (option = ListCell.at(option__state.l.elements, option__state.i), 1) : (option = null, 0); option__state.i++) {
    const defel: DefElem = option.ptr_value;
    if (strcmp(defel.defname, $("is_template")) === 0) {
      if (distemplate) {
        errorConflictingDefElem(defel, pstate);
      }
      distemplate = defel;
    } else if (strcmp(defel.defname, $("allow_connections")) === 0) {
      if (dallowconnections) {
        errorConflictingDefElem(defel, pstate);
      }
      dallowconnections = defel;
    } else if (strcmp(defel.defname, $("connection_limit")) === 0) {
      if (dconnlimit) {
        errorConflictingDefElem(defel, pstate);
      }
      dconnlimit = defel;
    } else if (strcmp(defel.defname, $("tablespace")) === 0) {
      if (dtablespace) {
        errorConflictingDefElem(defel, pstate);
      }
      dtablespace = defel;
    } else {
      throw ereport(21, $c, 2437, 'AlterDatabase')(errcode(16801924), errmsg("option \"%s\" not recognized", defel.defname), parser_errposition(pstate, defel.location));
    }
  }
  if (dtablespace) {
    // While the SET TABLESPACE syntax doesn't allow any other options,
    // somebody could write "WITH TABLESPACE ...".  Forbid any other
    // options from being specified in that case.
    if (list_length(stmt.options) !== 1) {
      throw ereport(21, $c, 2451, 'AlterDatabase')(errcode(1088), errmsg("option \"%s\" cannot be specified with other options", dtablespace.defname), parser_errposition(pstate, dtablespace.location));
    }
    // this case isn't allowed within a transaction block
    PreventInTransactionBlock(isTopLevel, $("ALTER DATABASE SET TABLESPACE"));
    movedb(stmt.dbname, defGetString(dtablespace));
    return InvalidOid;
  }
  if (distemplate !== null && distemplate.arg !== null) {
    dbistemplate = defGetBoolean(distemplate);
  }
  if (dallowconnections !== null && dallowconnections.arg !== null) {
    dballowconnections = defGetBoolean(dallowconnections);
  }
  if (dconnlimit !== null && dconnlimit.arg !== null) {
    dbconnlimit = defGetInt32(dconnlimit);
    if (dbconnlimit < DATCONNLIMIT_UNLIMITED) {
      throw ereport(21, $c, 2470, 'AlterDatabase')(errcode(50856066), errmsg("invalid connection limit: %d", dbconnlimit));
    }
  }
  // Get the old tuple.  We don't need a lock on the database per se,
  // because we're not going to do anything that would mess up incoming
  // connections.
  rel = table_open(DatabaseRelationId, RowExclusiveLock);
  const scankey = new ScanKeyData();
  ScanKeyInit(scankey, Anum_pg_database_datname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(stmt.dbname));
  scan = systable_beginscan(rel, DatabaseNameIndexId, true, null, 1, scankey);
  tuple = systable_getnext(scan);
  if (tuple === null) {
    throw ereport(21, $c, 2489, 'AlterDatabase')(errcode(1283), errmsg("database \"%s\" does not exist", stmt.dbname));
  }
  LockTuple(rel, tuple.t_self, InplaceUpdateTupleLock);
  datform = FormData_pg_database.of(GETSTRUCT(tuple));
  dboid = datform.oid;
  if (database_is_invalid_form(datform)) {
    throw ereport(22, $c, 2499, 'AlterDatabase')(errcode(325), errmsg("cannot alter invalid database \"%s\"", stmt.dbname), errhint("Use DROP DATABASE to drop invalid databases."));
  }
  if (!object_ownercheck(DatabaseRelationId, dboid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_DATABASE, stmt.dbname);
  }
  // In order to avoid getting locked out and having to go through
  // standalone mode, we refuse to disallow connections to the database
  // we're currently connected to.  Lockout can still happen with concurrent
  // sessions but the likeliness of that is not high enough to worry about.
  if (!dballowconnections && dboid === MyDatabaseId) {
    throw ereport(21, $c, 2516, 'AlterDatabase')(errcode(50856066), errmsg("cannot disallow connections for current database"));
  }
  const new_record_repl = padArray(newArray(18, false), [false]);
  const new_record = padArray(newArray<Datum>(18, 0), [0]);
  // Build an updated tuple, perusing the information just obtained
  if (distemplate) {
    new_record[Anum_pg_database_datistemplate - 1] = BoolGetDatum(dbistemplate);
    new_record_repl[Anum_pg_database_datistemplate - 1] = true;
  }
  if (dallowconnections) {
    new_record[Anum_pg_database_datallowconn - 1] = BoolGetDatum(dballowconnections);
    new_record_repl[Anum_pg_database_datallowconn - 1] = true;
  }
  if (dconnlimit) {
    new_record[Anum_pg_database_datconnlimit - 1] = Int32GetDatum(dbconnlimit);
    new_record_repl[Anum_pg_database_datconnlimit - 1] = true;
  }
  const new_record_nulls = padArray(newArray(18, false), [false]);
  newtuple = heap_modify_tuple(tuple, rel.rd_att, new_record, new_record_nulls, new_record_repl);
  CatalogTupleUpdate(rel, tuple.t_self, newtuple);
  UnlockTuple(rel, tuple.t_self, InplaceUpdateTupleLock);
  if (object_access_hook) {
    RunObjectPostAlterHook(1262, dboid, 0, 0, false);
  }
  systable_endscan(scan);
  // Close pg_database, but keep lock till commit
  table_close(rel, NoLock);
  return dboid;
}

/** ALTER DATABASE name REFRESH COLLATION VERSION */
export function AlterDatabaseRefreshColl(stmt: AlterDatabaseRefreshCollStmt): ObjectAddress {
  let rel: RelationData = null;
  let scan: SysScanDescData = null;
  let db_id: Oid = 0;
  let tuple: HeapTupleData = null;
  let datForm: FormData_pg_database = null;
  let datum: Datum = 0;
  const isnull = [false];
  let oldversion: Ptr = null;
  let newversion: Ptr = null;
  rel = table_open(DatabaseRelationId, RowExclusiveLock);
  const scankey = new ScanKeyData();
  ScanKeyInit(scankey, Anum_pg_database_datname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(stmt.dbname));
  scan = systable_beginscan(rel, DatabaseNameIndexId, true, null, 1, scankey);
  tuple = systable_getnext(scan);
  if (tuple === null) {
    throw ereport(21, $c, 2582, 'AlterDatabaseRefreshColl')(errcode(1283), errmsg("database \"%s\" does not exist", stmt.dbname));
  }
  datForm = FormData_pg_database.of(GETSTRUCT(tuple));
  db_id = datForm.oid;
  if (!object_ownercheck(DatabaseRelationId, db_id, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_DATABASE, stmt.dbname);
  }
  LockTuple(rel, tuple.t_self, InplaceUpdateTupleLock);
  datum = heap_getattr(tuple, Anum_pg_database_datcollversion, rel.rd_att, isnull);
  oldversion = isnull[0] ? null : text_to_cstring(DatumGetPointer(datum));
  if (datForm.datlocprovider === COLLPROVIDER_LIBC) {
    datum = heap_getattr(tuple, Anum_pg_database_datcollate, rel.rd_att, isnull);
    if (isnull[0]) {
      throw elog(21, $c, 2601, 'AlterDatabaseRefreshColl')("unexpected null in pg_database");
    }
  } else {
    datum = heap_getattr(tuple, Anum_pg_database_datlocale, rel.rd_att, isnull);
    if (isnull[0]) {
      throw elog(21, $c, 2607, 'AlterDatabaseRefreshColl')("unexpected null in pg_database");
    }
  }
  newversion = get_collation_actual_version(datForm.datlocprovider, text_to_cstring(DatumGetPointer(datum)));
  // cannot change from NULL to non-NULL or vice versa
  if (oldversion === null && newversion !== null || oldversion !== null && newversion === null) {
    throw elog(21, $c, 2615, 'AlterDatabaseRefreshColl')("invalid collation version change");
  } else if (oldversion !== null && newversion !== null && strcmp(newversion, oldversion) !== 0) {
    let newtuple: HeapTupleData = null;
    ereport(18, $c, 2623, 'AlterDatabaseRefreshColl')?.(errmsg("changing version from %s to %s", oldversion, newversion));
    const values = padArray(newArray<Datum>(18, 0), [0]);
    values[Anum_pg_database_datcollversion - 1] = cstring_to_text(newversion) ?? 0;
    const replaces = padArray(newArray(18, false), [false]);
    replaces[Anum_pg_database_datcollversion - 1] = true;
    const nulls = padArray(newArray(18, false), [false]);
    newtuple = heap_modify_tuple(tuple, rel.rd_att, values, nulls, replaces);
    CatalogTupleUpdate(rel, tuple.t_self, newtuple);
    heap_freetuple(newtuple);
  } else {
    ereport(18, $c, 2636, 'AlterDatabaseRefreshColl')?.(errmsg("version has not changed"));
  }
  UnlockTuple(rel, tuple.t_self, InplaceUpdateTupleLock);
  if (object_access_hook) {
    RunObjectPostAlterHook(1262, db_id, 0, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 1262;
  address.objectId = db_id;
  address.objectSubId = 0;
  systable_endscan(scan);
  table_close(rel, NoLock);
  return address;
}

/** ALTER DATABASE name SET ... */
export function AlterDatabaseSet(stmt: AlterDatabaseSetStmt): Oid {
  const datid: Oid = get_database_oid(stmt.dbname, false);
  // Obtain a lock on the database and make sure it didn't go away in the
  // meantime.
  shdepLockAndCheckObject(DatabaseRelationId, datid);
  if (!object_ownercheck(DatabaseRelationId, datid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_DATABASE, stmt.dbname);
  }
  AlterSetting(datid, InvalidOid, stmt.setstmt);
  UnlockSharedObject(DatabaseRelationId, datid, 0, AccessShareLock);
  return datid;
}

/** ALTER DATABASE name OWNER TO newowner */
export function AlterDatabaseOwner(dbname: Ptr, newOwnerId: Oid): ObjectAddress {
  let db_id: Oid = 0;
  let tuple: HeapTupleData = null;
  let rel: RelationData = null;
  let scan: SysScanDescData = null;
  let datForm: FormData_pg_database = null;
  // Get the old tuple.  We don't need a lock on the database per se,
  // because we're not going to do anything that would mess up incoming
  // connections.
  rel = table_open(DatabaseRelationId, RowExclusiveLock);
  const scankey = new ScanKeyData();
  ScanKeyInit(scankey, Anum_pg_database_datname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(dbname));
  scan = systable_beginscan(rel, DatabaseNameIndexId, true, null, 1, scankey);
  tuple = systable_getnext(scan);
  if (tuple === null) {
    throw ereport(21, $c, 2706, 'AlterDatabaseOwner')(errcode(1283), errmsg("database \"%s\" does not exist", dbname));
  }
  datForm = FormData_pg_database.of(GETSTRUCT(tuple));
  db_id = datForm.oid;
  // If the new owner is the same as the existing owner, consider the
  // command to have succeeded.  This is to be consistent with other
  // objects.
  if (datForm.datdba !== newOwnerId) {
    let newAcl: ArrayType = null;
    let aclDatum: Datum = 0;
    const isNull = [false];
    let newtuple: HeapTupleData = null;
    // Otherwise, must be owner of the existing object
    if (!object_ownercheck(DatabaseRelationId, db_id, GetUserId())) {
      aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_DATABASE, dbname);
    }
    // Must be able to become new owner
    check_can_set_role(GetUserId(), newOwnerId);
    // must have createdb rights
    //
    // NOTE: This is different from other alter-owner checks in that the
    // current user is checked for createdb privileges instead of the
    // destination owner.  This is consistent with the CREATE case for
    // databases.  Because superusers will always have this right, we need
    // no special case for them.
    if (!have_createdb_privilege()) {
      throw ereport(21, $c, 2746, 'AlterDatabaseOwner')(errcode(16797828), errmsg("permission denied to change owner of database"));
    }
    LockTuple(rel, tuple.t_self, InplaceUpdateTupleLock);
    const repl_repl = padArray(newArray(18, false), [false]);
    repl_repl[Anum_pg_database_datdba - 1] = true;
    const repl_val = newArray<Datum>(18, 0);
    repl_val[Anum_pg_database_datdba - 1] = ObjectIdGetDatum(newOwnerId);
    // Determine the modified ACL for the new owner.  This is only
    // necessary when the ACL is non-null.
    aclDatum = heap_getattr(tuple, Anum_pg_database_datacl, rel.rd_att, isNull);
    if (!isNull[0]) {
      newAcl = aclnewowner(ArrayType.of(pg_detoast_datum(DatumGetPointer(aclDatum))), datForm.datdba, newOwnerId);
      repl_repl[Anum_pg_database_datacl - 1] = true;
      repl_val[Anum_pg_database_datacl - 1] = newAcl ?? 0;
    }
    const repl_null = padArray(newArray(18, false), [false]);
    newtuple = heap_modify_tuple(tuple, rel.rd_att, repl_val, repl_null, repl_repl);
    CatalogTupleUpdate(rel, newtuple.t_self, newtuple);
    UnlockTuple(rel, tuple.t_self, InplaceUpdateTupleLock);
    heap_freetuple(newtuple);
    // Update owner dependency reference
    changeDependencyOnOwner(DatabaseRelationId, db_id, newOwnerId);
  }
  if (object_access_hook) {
    RunObjectPostAlterHook(1262, db_id, 0, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 1262;
  address.objectId = db_id;
  address.objectSubId = 0;
  systable_endscan(scan);
  // Close pg_database, but keep lock till commit
  table_close(rel, NoLock);
  return address;
}

export function pg_database_collation_actual_version(fcinfo: FunctionCallInfoBaseData): Datum {
  const dbid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let tp: HeapTupleData = null;
  let datlocprovider: number = 0;
  let datum: Datum = 0;
  let version: Ptr = null;
  tp = SearchSysCache1(DATABASEOID, ObjectIdGetDatum(dbid));
  if (tp === null) {
    throw ereport(21, $c, 2805, 'pg_database_collation_actual_version')(errcode(67137668), errmsg("database with OID %u does not exist", dbid));
  }
  datlocprovider = FormData_pg_database.of(GETSTRUCT(tp)).datlocprovider;
  if (datlocprovider === COLLPROVIDER_LIBC) {
    datum = SysCacheGetAttrNotNull(DATABASEOID, tp, Anum_pg_database_datcollate);
  } else {
    datum = SysCacheGetAttrNotNull(DATABASEOID, tp, Anum_pg_database_datlocale);
  }
  version = get_collation_actual_version(datlocprovider, text_to_cstring(DatumGetPointer(datum)));
  ReleaseSysCache(tp);
  if (version) {
    return cstring_to_text(version) ?? 0;
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

// Helper functions

/**
 * Look up info about the database named "name".  If the database exists,
 * obtain the specified lock type on it, fill in any of the remaining
 * parameters that aren't NULL, and return true.  If no such database,
 * return false.
 */
export function get_db_info(name: Ptr, lockmode: LOCKMODE, dbIdP: Arr<Oid>, ownerIdP: Arr<Oid>, encodingP: Arr<number>, dbIsTemplateP: Arr<boolean>, dbAllowConnP: Arr<boolean>, dbHasLoginEvtP: Arr<boolean>, dbFrozenXidP: Arr<TransactionId>, dbMinMultiP: Arr<MultiXactId>, dbTablespace: Arr<Oid>, dbCollate: Arr<Ptr>, dbCtype: Arr<Ptr>, dbLocale: Arr<Ptr>, dbIcurules: Arr<Ptr>, dbLocProvider: Ptr, dbCollversion: Arr<Ptr>): boolean {
  let result: boolean = false;
  let relation: RelationData = null;
  // Caller may wish to grab a better lock on pg_database beforehand...
  relation = table_open(DatabaseRelationId, AccessShareLock);
  // Loop covers the rare case where the database is renamed before we can
  // lock it.  We try again just in case we can find a new one of the same
  // name.
  for (;;) {
    let scan: SysScanDescData = null;
    let tuple: HeapTupleData = null;
    let dbOid: Oid = 0;
    const scanKey = new ScanKeyData();
    // there's no syscache for database-indexed-by-name, so must do it the
    // hard way
    ScanKeyInit(scanKey, Anum_pg_database_datname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(name));
    scan = systable_beginscan(relation, DatabaseNameIndexId, true, null, 1, scanKey);
    tuple = systable_getnext(scan);
    if (tuple === null) {
      // definitely no database of that name
      systable_endscan(scan);
      break;
    }
    dbOid = FormData_pg_database.of(GETSTRUCT(tuple)).oid;
    systable_endscan(scan);
    // Now that we have a database OID, we can try to lock the DB.
    if (lockmode !== NoLock) {
      LockSharedObject(DatabaseRelationId, dbOid, 0, lockmode);
    }
    // And now, re-fetch the tuple by OID.  If it's still there and still
    // the same name, we win; else, drop the lock and loop back to try
    // again.
    tuple = SearchSysCache1(DATABASEOID, ObjectIdGetDatum(dbOid));
    if (tuple !== null) {
      const dbform: FormData_pg_database = FormData_pg_database.of(GETSTRUCT(tuple));
      if (strcmp(name, dbform.datname.data) === 0) {
        let datum: Datum = 0;
        const isnull = [false];
        // oid of the database
        if (dbIdP) {
          dbIdP[0] = dbOid;
        }
        // oid of the owner
        if (ownerIdP) {
          ownerIdP[0] = dbform.datdba;
        }
        // character encoding
        if (encodingP) {
          encodingP[0] = dbform.encoding;
        }
        // allowed as template?
        if (dbIsTemplateP) {
          dbIsTemplateP[0] = dbform.datistemplate;
        }
        // Has on login event trigger?
        if (dbHasLoginEvtP) {
          dbHasLoginEvtP[0] = dbform.dathasloginevt;
        }
        // allowing connections?
        if (dbAllowConnP) {
          dbAllowConnP[0] = dbform.datallowconn;
        }
        // limit of frozen XIDs
        if (dbFrozenXidP) {
          dbFrozenXidP[0] = dbform.datfrozenxid;
        }
        // minimum MultiXactId
        if (dbMinMultiP) {
          dbMinMultiP[0] = dbform.datminmxid;
        }
        // default tablespace for this database
        if (dbTablespace) {
          dbTablespace[0] = dbform.dattablespace;
        }
        // default locale settings for this database
        if (dbLocProvider) {
          dbLocProvider.$m.i8[dbLocProvider.$o] = dbform.datlocprovider;
        }
        if (dbCollate) {
          datum = SysCacheGetAttrNotNull(DATABASEOID, tuple, Anum_pg_database_datcollate);
          dbCollate[0] = text_to_cstring(DatumGetPointer(datum));
        }
        if (dbCtype) {
          datum = SysCacheGetAttrNotNull(DATABASEOID, tuple, Anum_pg_database_datctype);
          dbCtype[0] = text_to_cstring(DatumGetPointer(datum));
        }
        if (dbLocale) {
          datum = SysCacheGetAttr(DATABASEOID, tuple, Anum_pg_database_datlocale, isnull);
          if (isnull[0]) {
            dbLocale[0] = null;
          } else {
            dbLocale[0] = text_to_cstring(DatumGetPointer(datum));
          }
        }
        if (dbIcurules) {
          datum = SysCacheGetAttr(DATABASEOID, tuple, Anum_pg_database_daticurules, isnull);
          if (isnull[0]) {
            dbIcurules[0] = null;
          } else {
            dbIcurules[0] = text_to_cstring(DatumGetPointer(datum));
          }
        }
        if (dbCollversion) {
          datum = SysCacheGetAttr(DATABASEOID, tuple, Anum_pg_database_datcollversion, isnull);
          if (isnull[0]) {
            dbCollversion[0] = null;
          } else {
            dbCollversion[0] = text_to_cstring(DatumGetPointer(datum));
          }
        }
        ReleaseSysCache(tuple);
        result = true;
        break;
      }
      // can only get here if it was just renamed
      ReleaseSysCache(tuple);
    }
    if (lockmode !== NoLock) {
      UnlockSharedObject(DatabaseRelationId, dbOid, 0, lockmode);
    }
  }
  table_close(relation, AccessShareLock);
  return result;
}

/** Check if current user has createdb privileges */
export function have_createdb_privilege(): boolean {
  let result: boolean = false;
  let utup: HeapTupleData = null;
  // Superusers can always do everything
  if (superuser()) {
    return true;
  }
  utup = SearchSysCache1(AUTHOID, ObjectIdGetDatum(GetUserId()));
  if (utup !== null) {
    result = FormData_pg_authid.of(GETSTRUCT(utup)).rolcreatedb;
    ReleaseSysCache(utup);
  }
  return result;
}

/**
 * Remove tablespace directories
 *
 * We don't know what tablespaces db_id is using, so iterate through all
 * tablespaces removing <tablespace>/db_id
 */
export function remove_dbtablespaces(db_id: Oid): void {
  let rel: RelationData = null;
  let scan: TableScanDescData = null;
  let tuple: HeapTupleData = null;
  let ltblspc: List = null;
  let cell: ListCell = null;
  let ntblspc: number = 0;
  let i: number = 0;
  let tablespace_ids: Arr<Oid> = null;
  rel = table_open(TableSpaceRelationId, AccessShareLock);
  scan = table_beginscan_catalog(rel, 0, null);
  while ((tuple = heap_getnext(scan, ForwardScanDirection)) !== null) {
    const spcform: FormData_pg_tablespace = FormData_pg_tablespace.of(GETSTRUCT(tuple));
    const dsttablespace: Oid = spcform.oid;
    let dstpath: Ptr = null;
    // Don't mess with the global tablespace
    if (dsttablespace === GLOBALTABLESPACE_OID) {
      continue;
    }
    dstpath = GetDatabasePath(db_id, dsttablespace);
    const st = new stat_();
    if (lstat(dstpath, st) < 0 || !((st.st_mode & 61440) === 16384)) {
      // Assume we can ignore it
      pfree(dstpath);
      continue;
    }
    if (!rmtree(dstpath, true)) {
      ereport(19, $c, 3056, 'remove_dbtablespaces')?.(errmsg("some useless files may be left behind in old database directory \"%s\"", dstpath));
    }
    ltblspc = lappend_oid(ltblspc, dsttablespace);
    pfree(dstpath);
  }
  ntblspc = list_length(ltblspc);
  if (ntblspc === 0) {
    table_endscan(scan);
    table_close(rel, AccessShareLock);
    return;
  }
  tablespace_ids = numbers(Uint32Array, ntblspc);
  i = 0;
  for (let cell__state = { l: ltblspc, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    tablespace_ids[i++] = cell.oid_value;
  }
  {
    // Record the filesystem change in XLOG
    const xlrec = xl_dbase_drop_rec.alloc();
    xlrec.db_id = db_id;
    xlrec.ntablespaces = ntblspc;
    XLogBeginInsert();
    XLogRegisterData(xlrec, MinSizeOfDbaseDropRec);
    XLogRegisterData(typed(tablespace_ids, "u32"), ntblspc * 4 >>> 0);
    XLogInsert(RM_DBASE_ID, XLOG_DBASE_DROP | XLR_SPECIAL_REL_UPDATE);
  }
  list_free(ltblspc);
  pfree(typed(tablespace_ids, "u32"));
  table_endscan(scan);
  table_close(rel, AccessShareLock);
}

/**
 * Check for existing files that conflict with a proposed new DB OID;
 * return true if there are any
 *
 * If there were a subdirectory in any tablespace matching the proposed new
 * OID, we'd get a create failure due to the duplicate name ... and then we'd
 * try to remove that already-existing subdirectory during the cleanup in
 * remove_dbtablespaces.  Nuking existing files seems like a bad idea, so
 * instead we make this extra check before settling on the OID of the new
 * database.  This exactly parallels what GetNewRelFileNumber() does for table
 * relfilenumber values.
 */
export function check_db_file_conflict(db_id: Oid): boolean {
  let result: boolean = false;
  let rel: RelationData = null;
  let scan: TableScanDescData = null;
  let tuple: HeapTupleData = null;
  rel = table_open(TableSpaceRelationId, AccessShareLock);
  scan = table_beginscan_catalog(rel, 0, null);
  while ((tuple = heap_getnext(scan, ForwardScanDirection)) !== null) {
    const spcform: FormData_pg_tablespace = FormData_pg_tablespace.of(GETSTRUCT(tuple));
    const dsttablespace: Oid = spcform.oid;
    let dstpath: Ptr = null;
    // Don't mess with the global tablespace
    if (dsttablespace === GLOBALTABLESPACE_OID) {
      continue;
    }
    dstpath = GetDatabasePath(db_id, dsttablespace);
    const st = new stat_();
    if (lstat(dstpath, st) === 0) {
      // Found a conflicting file (or directory, whatever)
      pfree(dstpath);
      result = true;
      break;
    }
    pfree(dstpath);
  }
  table_endscan(scan);
  table_close(rel, AccessShareLock);
  return result;
}

/** Issue a suitable errdetail message for a busy database */
export function errdetail_busy_db(notherbackends: number, npreparedxacts: number): number {
  if (notherbackends > 0 && npreparedxacts > 0) {
    // We don't deal with singular versus plural here, since gettext
    // doesn't support multiple plurals in one string.
    errdetail("There are %d other session(s) and %d prepared transaction(s) using the database.", notherbackends, npreparedxacts);
  } else if (notherbackends > 0) {
    errdetail_plural($("There is %d other session using the database."), $("There are %d other sessions using the database."), notherbackends, notherbackends);
  } else {
    errdetail_plural($("There is %d prepared transaction using the database."), $("There are %d prepared transactions using the database."), npreparedxacts, npreparedxacts);
  }
  return 0; // just to keep ereport macro happy
}

/**
 * get_database_oid - given a database name, look up the OID
 *
 * If missing_ok is false, throw an error if database name not found.  If
 * true, just return InvalidOid.
 */
export function get_database_oid(dbname: Ptr, missing_ok: boolean): Oid {
  let pg_database: RelationData = null;
  let scan: SysScanDescData = null;
  let dbtuple: HeapTupleData = null;
  let oid: Oid = 0;
  // There's no syscache for pg_database indexed by name, so we must look
  // the hard way.
  pg_database = table_open(DatabaseRelationId, AccessShareLock);
  const entry = allocArray(ScanKeyData, 1);
  ScanKeyInit(entry[0], Anum_pg_database_datname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(dbname));
  scan = systable_beginscan(pg_database, DatabaseNameIndexId, true, null, 1, firstOf(entry));
  dbtuple = systable_getnext(scan);
  // We assume that there can be at most one matching tuple
  if (dbtuple !== null) {
    oid = FormData_pg_database.of(GETSTRUCT(dbtuple)).oid;
  } else {
    oid = InvalidOid;
  }
  systable_endscan(scan);
  table_close(pg_database, AccessShareLock);
  if (oid === 0 && !missing_ok) {
    throw ereport(21, $c, 3217, 'get_database_oid')(errcode(1283), errmsg("database \"%s\" does not exist", dbname));
  }
  return oid;
}

/**
 * While dropping a database the pg_database row is marked invalid, but the
 * catalog contents still exist. Connections to such a database are not
 * allowed.
 */
export function database_is_invalid_form(datform: FormData_pg_database): boolean {
  return datform.datconnlimit === DATCONNLIMIT_INVALID_DB;
}

/** Convenience wrapper around database_is_invalid_form() */
export function database_is_invalid_oid(dboid: Oid): boolean {
  let dbtup: HeapTupleData = null;
  let dbform: FormData_pg_database = null;
  let invalid: boolean = false;
  dbtup = SearchSysCache1(DATABASEOID, ObjectIdGetDatum(dboid));
  if (dbtup === null) {
    throw elog(21, $c, 3250, 'database_is_invalid_oid')("cache lookup failed for database %u", dboid);
  }
  dbform = FormData_pg_database.of(GETSTRUCT(dbtup));
  invalid = database_is_invalid_form(dbform);
  ReleaseSysCache(dbtup);
  return invalid;
}

/**
 * recovery_create_dbdir()
 *
 * During recovery, there's a case where we validly need to recover a missing
 * tablespace directory so that recovery can continue.  This happens when
 * recovery wants to create a database but the holding tablespace has been
 * removed before the server stopped.  Since we expect that the directory will
 * be gone before reaching recovery consistency, and we have no knowledge about
 * the tablespace other than its OID here, we create a real directory under
 * pg_tblspc here instead of restoring the symlink.
 *
 * If only_tblspc is true, then the requested directory must be in pg_tblspc/
 */
export function recovery_create_dbdir(path: Ptr, only_tblspc: boolean): void {
  const st = new stat_();
  if (stat(path, st) === 0) {
    return;
  }
  if (only_tblspc && strstr(path, $("pg_tblspc/")) === null) {
    throw elog(24, $c, 3285, 'recovery_create_dbdir')("requested to created invalid directory: %s", path);
  }
  if (reachedConsistency && !allow_in_place_tablespaces) {
    throw ereport(24, $c, 3288, 'recovery_create_dbdir')(errmsg("missing directory \"%s\"", path));
  }
  elog(reachedConsistency ? 19 : 14, $c, 3291, 'recovery_create_dbdir')?.("creating missing directory: %s", path);
  if (pg_mkdir_p(path, pg_dir_create_mode) !== 0) {
    throw ereport(24, $c, 3295, 'recovery_create_dbdir')(errmsg("could not create missing directory \"%s\": %m", path));
  }
}

/** DATABASE resource manager's routines */
export function dbase_redo(record: XLogReaderState): void {
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  // Backup blocks are not used in dbase records
  if (info === XLOG_DBASE_CREATE_FILE_COPY) {
    const xlrec: xl_dbase_create_file_copy_rec = xl_dbase_create_file_copy_rec.of(record.record.main_data);
    let src_path: Ptr = null;
    let dst_path: Ptr = null;
    let parent_path: Ptr = null;
    src_path = GetDatabasePath(xlrec.src_db_id, xlrec.src_tablespace_id);
    dst_path = GetDatabasePath(xlrec.db_id, xlrec.tablespace_id);
    const st = new stat_();
    // Our theory for replaying a CREATE is to forcibly drop the target
    // subdirectory if present, then re-copy the source data. This may be
    // more work than needed, but it is simple to implement.
    if (stat(dst_path, st) === 0 && (st.st_mode & 61440) === 16384) {
      if (!rmtree(dst_path, true)) {
        // If this failed, copydir() below is going to error.
        ereport(19, $c, 3332, 'dbase_redo')?.(errmsg("some useless files may be left behind in old database directory \"%s\"", dst_path));
      }
    }
    // If the parent of the target path doesn't exist, create it now. This
    // enables us to create the target underneath later.
    parent_path = pstrdup(dst_path);
    get_parent_directory(parent_path);
    if (stat(parent_path, st) < 0) {
      if (errno !== ENOENT) {
        throw ereport(22, $c, 3346, 'dbase_redo')(errmsg("could not stat directory \"%s\": %m", dst_path));
      }
      // create the parent directory if needed and valid
      recovery_create_dbdir(parent_path, true);
    }
    pfree(parent_path);
    // There's a case where the copy source directory is missing for the
    // same reason above.  Create the empty source directory so that
    // copydir below doesn't fail.  The directory will be dropped soon by
    // recovery.
    if (stat(src_path, st) < 0 && errno === ENOENT) {
      recovery_create_dbdir(src_path, false);
    }
    // Force dirty buffers out to disk, to ensure source database is
    // up-to-date for the copy.
    FlushDatabaseBuffers(xlrec.src_db_id);
    // Close all smgr fds in all backends.
    WaitForProcSignalBarrier(EmitProcSignalBarrier(PROCSIGNAL_BARRIER_SMGRRELEASE));
    // Copy this subdirectory to the new location
    //
    // We don't need to copy subdirectories
    copydir(src_path, dst_path, false);
    pfree(src_path);
    pfree(dst_path);
  } else if (info === XLOG_DBASE_CREATE_WAL_LOG) {
    const xlrec: xl_dbase_create_wal_log_rec = xl_dbase_create_wal_log_rec.of(record.record.main_data);
    let dbpath: Ptr = null;
    let parent_path: Ptr = null;
    dbpath = GetDatabasePath(xlrec.db_id, xlrec.tablespace_id);
    // create the parent directory if needed and valid
    parent_path = pstrdup(dbpath);
    get_parent_directory(parent_path);
    recovery_create_dbdir(parent_path, true);
    pfree(parent_path);
    // Create the database directory with the version file.
    CreateDirAndVersionFile(dbpath, xlrec.db_id, xlrec.tablespace_id, true);
    pfree(dbpath);
  } else if (info === XLOG_DBASE_DROP) {
    const xlrec: xl_dbase_drop_rec = xl_dbase_drop_rec.of(record.record.main_data);
    let dst_path: Ptr = null;
    let i: number = 0;
    if (standbyState >= STANDBY_SNAPSHOT_PENDING) {
      // Lock database while we resolve conflicts to ensure that
      // InitPostgres() cannot fully re-execute concurrently. This
      // avoids backends re-connecting automatically to same database,
      // which can happen in some cases.
      //
      // This will lock out walsenders trying to connect to db-specific
      // slots for logical decoding too, so it's safe for us to drop
      // slots.
      LockSharedObjectForSession(DatabaseRelationId, xlrec.db_id, 0, AccessExclusiveLock);
      ResolveRecoveryConflictWithDatabase(xlrec.db_id);
    }
    // Drop any database-specific replication slots
    ReplicationSlotsDropDBSlots(xlrec.db_id);
    // Drop pages for this database that are in the shared buffer cache
    DropDatabaseBuffers(xlrec.db_id);
    // Also, clean out any fsync requests that might be pending in md.c
    ForgetDatabaseSyncRequests(xlrec.db_id);
    // Clean out the xlog relcache too
    XLogDropDatabase(xlrec.db_id);
    // Close all smgr fds in all backends.
    WaitForProcSignalBarrier(EmitProcSignalBarrier(PROCSIGNAL_BARRIER_SMGRRELEASE));
    for (i = 0; i < xlrec.ntablespaces; i++) {
      dst_path = GetDatabasePath(xlrec.db_id, xlrec.tablespace_ids$at(i));
      // And remove the physical files
      if (!rmtree(dst_path, true)) {
        ereport(19, $c, 3446, 'dbase_redo')?.(errmsg("some useless files may be left behind in old database directory \"%s\"", dst_path));
      }
      pfree(dst_path);
    }
    if (standbyState >= STANDBY_SNAPSHOT_PENDING) {
      // Release locks prior to commit. XXX There is a race condition
      // here that may allow backends to reconnect, but the window for
      // this is small because the gap between here and commit is mostly
      // fairly small and it is unlikely that people will be dropping
      // databases that we are trying to connect to anyway.
      UnlockSharedObjectForSession(DatabaseRelationId, xlrec.db_id, 0, AccessExclusiveLock);
    }
  } else {
    throw elog(24, $c, 3465, 'dbase_redo')("dbase_redo: unknown op code %u", info);
  }
}
