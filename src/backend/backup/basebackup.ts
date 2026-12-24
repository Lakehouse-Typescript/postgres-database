// basebackup.c
//   code for taking a base backup and streaming it to a standby
//
// Portions Copyright (c) 2010-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/backup/basebackup.c
import { CheckXLogRemoved, DataChecksumsEnabled, RecoveryInProgress, do_pg_abort_backup, do_pg_backup_start, do_pg_backup_stop, get_backup_status, wal_segment_size } from '../access/transam/xlog.ts';
import { build_backup_content } from '../access/transam/xlogbackup.ts';
import { AddFileToBackupManifest, AddWALInfoToBackupManifest, FreeBackupManifest, InitializeBackupManifest, SendBackupManifest } from './backup_manifest.ts';
import { bbsink_copystream_new } from './basebackup_copy.ts';
import { bbsink_gzip_new } from './basebackup_gzip.ts';
import { GetFileBackupMethod, GetIncrementalFileSize, PrepareForIncrementalBackup } from './basebackup_incremental.ts';
import { bbsink_lz4_new } from './basebackup_lz4.ts';
import { basebackup_progress_estimate_backup_size, basebackup_progress_transfer_wal, basebackup_progress_wait_checkpoint, basebackup_progress_wait_wal_archive, bbsink_progress_new } from './basebackup_progress.ts';
import { BaseBackupGetSink, BaseBackupGetTargetHandle } from './basebackup_target.ts';
import { bbsink_throttle_new } from './basebackup_throttle.ts';
import { bbsink_zstd_new } from './basebackup_zstd.ts';
import { defGetBoolean, defGetInt64, defGetString } from '../commands/define.ts';
import { lappend, list_sort } from '../nodes/list.ts';
import { summarize_wal } from '../postmaster/walsummarizer.ts';
import { WalSndSetState } from '../replication/walsender.ts';
import { AllocateDir, CloseTransientFile, FreeDir, OpenTransientFile, ReadDir, looks_like_temp_rel_name } from '../storage/file/fd.ts';
import { parse_filename_for_nontemp_relation } from '../storage/file/reinit.ts';
import { before_shmem_exit, cancel_before_shmem_exit } from '../storage/ipc/ipc.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../storage/lmgr/lwlock.ts';
import { pgstat_prepare_report_checksum_failure, pgstat_report_checksum_failures_in_db } from '../utils/activity/pgstat_database.ts';
import { parse_bool } from '../utils/adt/bool.ts';
import { errcode, errcode_for_file_access, errhint, errmsg, errmsg_plural } from '../utils/error/elog.ts';
import { DataDir } from '../utils/init/globals.ts';
import { update_process_title } from '../utils/misc/ps_status.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { AuxProcessResourceOwner, ReleaseAuxProcessResources, set_CurrentResourceOwner } from '../utils/resowner/resowner.ts';
import { pg_checksum_init, pg_checksum_parse_type, pg_checksum_update } from '../../common/checksum_helper.ts';
import { parse_compress_algorithm, parse_compress_specification, validate_compress_specification } from '../../common/compression.ts';
import { get_controlfile } from '../../common/controldata_utils.ts';
import { pg_dir_create_mode, pg_file_create_mode } from '../../common/file_perm.ts';
import { psprintf } from '../../common/psprintf.ts';
import { initStringInfo } from '../../common/stringinfo.ts';
import { SESSION_BACKUP_RUNNING } from '../../include/access/xlog.ts';
import { IsTLHistoryFileName, IsXLogFileName, StatusFilePath, XLogFileName, XLogFromFileName } from '../../include/access/xlog_internal.inline.ts';
import { BackupState } from '../../include/access/xlogbackup.ts';
import { MANIFEST_OPTION_FORCE_ENCODE, MANIFEST_OPTION_NO, MANIFEST_OPTION_YES, backup_manifest_info } from '../../include/backup/backup_manifest.ts';
import { MAX_RATE_LOWER, MAX_RATE_UPPER, tablespaceinfo } from '../../include/backup/basebackup.ts';
import { BACK_UP_FILE_FULLY, BACK_UP_FILE_INCREMENTALLY, INCREMENTAL_MAGIC } from '../../include/backup/basebackup_incremental.ts';
import { bbsink_state } from '../../include/backup/basebackup_sink.ts';
import { bbsink_archive_contents, bbsink_begin_archive, bbsink_begin_backup, bbsink_cleanup, bbsink_end_archive, bbsink_end_backup } from '../../include/backup/basebackup_sink.inline.ts';
import { PG_BINARY } from '../../include/c.ts';
import { ControlFileData, PG_CONTROL_FILE_SIZE } from '../../include/catalog/pg_control.ts';
import { DEFAULTTABLESPACE_OID, GLOBALTABLESPACE_OID } from '../../include/catalog/pg_tablespace_d.ts';
import { CHECKSUM_TYPE_CRC32C, CHECKSUM_TYPE_NONE, pg_checksum_context } from '../../include/common/checksum_helper.ts';
import { PG_COMPRESSION_GZIP, PG_COMPRESSION_LZ4, PG_COMPRESSION_NONE, PG_COMPRESSION_ZSTD, pg_compress_specification } from '../../include/common/compression.ts';
import { INIT_FORKNUM, InvalidForkNumber, InvalidRelFileNumber } from '../../include/common/relpath.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { BLCKSZ, RELSEG_SIZE } from '../../include/pg_config.ts';
import { MAXPGPATH } from '../../include/pg_config_manual.ts';
import { TAR_BLOCK_SIZE, TAR_NAME_TOO_LONG, TAR_OK, TAR_SYMLINK_TOO_LONG } from '../../include/pgtar.ts';
import { tarPaddingBytesRequired } from '../../include/pgtar.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { WALSNDSTATE_BACKUP } from '../../include/replication/walsender_private.ts';
import { PageHeaderData } from '../../include/storage/bufpage.ts';
import { PageGetLSN, PageIsNew } from '../../include/storage/bufpage.inline.ts';
import { LWLockPadded, LW_SHARED } from '../../include/storage/lwlock.ts';
import { ENOENT, O_RDONLY, S_IFDIR, stat_ } from '../../include/system.ts';
import { set_ps_display } from '../../include/utils/ps_status.inline.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_BASEBACKUP_READ } from '../../include/utils/wait_event_types.ts';
import { last_dir_separator } from '../../port/path.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { tarCreateHeader } from '../../port/tar.ts';
import { $, Arr, Layout, Ptr, Struct, copyAs, elemAt, fieldBox, memOf, memcpy, memset, newBytes, numbers, offOf, ptrTo, scalarBox, structArray, typed } from '../../runtime/c.ts';
import { BoolGetDatum } from '../../runtime/datum.ts';
import { catchError, elog, ereport, finallyError, rethrow, tryEnd, tryStart } from '../../runtime/error.ts';
import { fstat, lstat, pread, readlink } from '../../runtime/io.ts';
import { errno, set_errno, strcmp, strlen, strncmp, strspn, strtoul } from '../../runtime/libc.ts';
import { palloc0, pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import { getegid, geteuid, pg_checksum_page, time } from '../../runtime/sys.ts';
import type { IncrementalBackupInfo } from './basebackup_incremental.ts';
import type { BaseBackupTargetHandle } from './basebackup_target.ts';
import type { SessionBackupState } from '../../include/access/xlog.ts';
import type { TimeLineID, XLogRecPtr, XLogSegNo } from '../../include/access/xlogdefs.ts';
import type { backup_manifest_option } from '../../include/backup/backup_manifest.ts';
import type { FileBackupMethod } from '../../include/backup/basebackup_incremental.ts';
import type { bbsink } from '../../include/backup/basebackup_sink.ts';
import type { pg_checksum_type } from '../../include/common/checksum_helper.ts';
import type { pg_compress_algorithm } from '../../include/common/compression.ts';
import type { ForkNumber, RelFileNumber } from '../../include/common/relpath.ts';
import type { DefElem } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { BaseBackupCmd } from '../../include/nodes/replnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { DIR, dirent } from '../../include/system.ts';

export const SINK_BUFFER_LENGTH = 32768;
export const TAR_NUM_TERMINATION_BLOCKS = 2;

export class basebackup_options extends Struct {
  label: Ptr = null;
  progress: boolean = false;
  fastcheckpoint: boolean = false;
  nowait: boolean = false;
  includewal: boolean = false;
  incremental: boolean = false;
  maxrate: number = 0;
  sendtblspcmapfile: boolean = false;
  send_to_client: boolean = false;
  use_copytblspc: boolean = false;
  target_handle: BaseBackupTargetHandle = null;
  manifest: backup_manifest_option = 0;
  compression$v: pg_compress_algorithm = 0;
  compression$p: Arr<pg_compress_algorithm> = null;
  get compression(): pg_compress_algorithm { const p = this.compression$p; return p === null ? this.compression$v : p[0]; }
  set compression(v: pg_compress_algorithm) { const p = this.compression$p; if (p === null) this.compression$v = v; else p[0] = v; }
  get compression$(): Arr<pg_compress_algorithm> { return (this.compression$p ??= fieldBox(this.compression$v, "e32")); }
  compression_specification: pg_compress_specification = new pg_compress_specification();
  manifest_checksum_type$v: pg_checksum_type = 0;
  manifest_checksum_type$p: Arr<pg_checksum_type> = null;
  get manifest_checksum_type(): pg_checksum_type { const p = this.manifest_checksum_type$p; return p === null ? this.manifest_checksum_type$v : p[0]; }
  set manifest_checksum_type(v: pg_checksum_type) { const p = this.manifest_checksum_type$p; if (p === null) this.manifest_checksum_type$v = v; else p[0] = v; }
  get manifest_checksum_type$(): Arr<pg_checksum_type> { return (this.manifest_checksum_type$p ??= fieldBox(this.manifest_checksum_type$v, "e32")); }
  $copy(s: any): void { this.label = s.label; this.progress = s.progress; this.fastcheckpoint = s.fastcheckpoint; this.nowait = s.nowait; this.includewal = s.includewal; this.incremental = s.incremental; this.maxrate = s.maxrate; this.sendtblspcmapfile = s.sendtblspcmapfile; this.send_to_client = s.send_to_client; this.use_copytblspc = s.use_copytblspc; this.target_handle = s.target_handle; this.manifest = s.manifest; this.compression = s.compression; this.compression_specification.$set(s.compression_specification); this.manifest_checksum_type = s.manifest_checksum_type; }
  $clear(): void { this.label = null; this.progress = false; this.fastcheckpoint = false; this.nowait = false; this.includewal = false; this.incremental = false; this.maxrate = 0; this.sendtblspcmapfile = false; this.send_to_client = false; this.use_copytblspc = false; this.target_handle = null; this.manifest = 0; this.compression = 0; this.compression_specification.$zero(); this.manifest_checksum_type = 0; }
  static at(p: basebackup_options, i: number): basebackup_options { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["label", 0, "ptr", 0], ["progress", 8, "bool", 0], ["fastcheckpoint", 9, "bool", 0], ["nowait", 10, "bool", 0], ["includewal", 11, "bool", 0], ["incremental", 12, "bool", 0], ["maxrate", 16, "u32", 0], ["sendtblspcmapfile", 20, "bool", 0], ["send_to_client", 21, "bool", 0], ["use_copytblspc", 22, "bool", 0], ["target_handle", 24, "ptr", 0], ["manifest", 32, "e32", 0], ["compression", 36, "e32", 0], ["compression_specification", 40, "obj", 0, () => pg_compress_specification], ["manifest_checksum_type", 72, "e32", 0]];
}

/**
 * Definition of one element part of an exclusion list, used for paths part
 * of checksum validation or base backups.  "name" is the name of the file
 * or path to check for exclusion.  If "match_prefix" is true, any items
 * matching the name as prefix are excluded.
 */
export class exclude_list_item extends Struct {
  name: Ptr = null;
  match_prefix: boolean = false;
  $copy(s: any): void { this.name = s.name; this.match_prefix = s.match_prefix; }
  $clear(): void { this.name = null; this.match_prefix = false; }
  static at(p: exclude_list_item, i: number): exclude_list_item { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["name", 0, "ptr", 0], ["match_prefix", 8, "bool", 0]];
}

/** For error reports. */
const $c = 'basebackup.c';

// How much data do we want to send in one CopyData message? Note that
// this may also result in reading the underlying files in chunks of this
// size.
//
// NB: The buffer size is required to be a multiple of the system block
// size, so use that value instead if it's bigger than our preference.
// Was the backup currently in-progress initiated in recovery mode?
export let backup_started_in_recovery: boolean = false;
export function set_backup_started_in_recovery(v: boolean): boolean { return (backup_started_in_recovery = v); }

// Total number of checksum failures during base backup.
export let total_checksum_failures: number = 0;
export function set_total_checksum_failures(v: number): number { return (total_checksum_failures = v); }

// Do not verify checksums.
export let noverify_checksums: boolean = false;
export function set_noverify_checksums(v: boolean): boolean { return (noverify_checksums = v); }

// Definition of one element part of an exclusion list, used for paths part
// of checksum validation or base backups.  "name" is the name of the file
// or path to check for exclusion.  If "match_prefix" is true, any items
// matching the name as prefix are excluded.
// The contents of these directories are removed or recreated during server
// start so they are not included in backups.  The directories themselves are
// kept and included as empty to preserve access permissions.
//
// Note: this list should be kept in sync with the filter lists in pg_rewind's
// filemap.c.
export const excludeDirContents: Arr<Ptr> = [$("pg_stat_tmp"), $("pg_replslot"), $("pg_dynshmem"), $("pg_notify"), $("pg_serial"), $("pg_snapshots"), $("pg_subtrans"), null];

// Skip temporary statistics files. PG_STAT_TMP_DIR must be skipped
// because extensions like pg_stat_statements store data there.
// It is generally not useful to backup the contents of this directory
// even if the intention is to restore to another primary. See backup.sgml
// for a more detailed description.
// Contents removed on startup, see dsm_cleanup_for_mmap().
// Contents removed on startup, see AsyncShmemInit().
// Old contents are loaded for possible debugging but are not required for
// normal operation, see SerialInit().
// Contents removed on startup, see DeleteAllExportedSnapshotFiles().
// Contents zeroed on startup, see StartupSUBTRANS().
// end of list
// List of files excluded from backups.
export const excludeFiles: exclude_list_item[] = structArray(exclude_list_item, 9, [{ name: $("postgresql.auto.conf.tmp"), match_prefix: false }, { name: $("current_logfiles.tmp"), match_prefix: false }, { name: $("pg_internal.init"), match_prefix: true }, { name: $("backup_label"), match_prefix: false }, { name: $("tablespace_map"), match_prefix: false }, { name: $("backup_manifest"), match_prefix: false }, { name: $("postmaster.pid"), match_prefix: false }, { name: $("postmaster.opts"), match_prefix: false }, { name: null, match_prefix: false }]);

// Skip auto conf temporary file.

// Skip current log file temporary file

// Skip relation cache because it is rebuilt on startup.  This includes
// temporary files.

// backup_label and tablespace_map should not exist in a running cluster
// capable of doing an online backup, but exclude them just in case.

// If there's a backup_manifest, it belongs to a backup that was used to
// start this server. It is *not* correct for this backup. Our
// backup_manifest is injected into the backup separately if users want
// it.

// end of list

/**
 * Actually do a base backup for the specified tablespaces.
 *
 * This is split out mainly to avoid complaints about "variable might be
 * clobbered by longjmp" from stupider versions of gcc.
 */
export function perform_base_backup(opt: basebackup_options, sink: bbsink, ib: IncrementalBackupInfo): void {
  let endptr: XLogRecPtr = 0;
  let endtli: TimeLineID = 0;
  let backup_state: BackupState = null;
  const state_ = new bbsink_state();
  // Initial backup state, insofar as we know it now.
  state_.tablespaces = null;
  state_.tablespace_num = 0;
  state_.bytes_done = 0n;
  state_.bytes_total = 0n;
  state_.bytes_total_is_valid = false;
  // we're going to use a BufFile, so we need a ResourceOwner
  set_CurrentResourceOwner(AuxProcessResourceOwner);
  backup_started_in_recovery = RecoveryInProgress();
  const manifest = new backup_manifest_info();
  InitializeBackupManifest(manifest, opt.manifest, opt.manifest_checksum_type);
  total_checksum_failures = 0;
  // Allocate backup related variables.
  backup_state = new BackupState();
  const tablespace_map = new StringInfoData();
  initStringInfo(tablespace_map);
  basebackup_progress_wait_checkpoint();
  do_pg_backup_start(opt.label, opt.fastcheckpoint, state_.tablespaces$, backup_state, tablespace_map);
  state_.startptr = backup_state.startpoint;
  state_.starttli = backup_state.starttli;
  // Once do_pg_backup_start has been called, ensure that any failure causes
  // us to abort the backup so we don't "leak" a backup counter. For this
  // reason, *all* functionality between do_pg_backup_start() and the end of
  // do_pg_backup_stop() should be inside the error cleanup block!
  before_shmem_exit(do_pg_abort_backup, BoolGetDatum(false));
  const $ctx1 = tryStart();
  try {
    {
      let lc: ListCell = null;
      let newti: tablespaceinfo = null;
      // If this is an incremental backup, execute preparatory steps.
      if (ib !== null) {
        PrepareForIncrementalBackup(ib, backup_state);
      }
      // Add a node for the base directory at the end
      newti = new tablespaceinfo();
      newti.size = -1n;
      state_.tablespaces = lappend(state_.tablespaces, newti);
      // Calculate the total backup size by summing up the size of each
      // tablespace
      if (opt.progress) {
        basebackup_progress_estimate_backup_size();
        for (let lc__state = { l: state_.tablespaces, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const tmp: tablespaceinfo = lc.ptr_value;
          if (tmp.path === null) {
            tmp.size = sendDir(sink, $("."), 1, true, state_.tablespaces, true, null, InvalidOid, ib);
          } else {
            tmp.size = sendTablespace(sink, tmp.path, tmp.oid, true, null, ib);
          }
          state_.bytes_total = BigInt.asUintN(64, state_.bytes_total + BigInt.asUintN(64, tmp.size));
        }
        state_.bytes_total_is_valid = true;
      }
      // notify basebackup sink about start of backup
      bbsink_begin_backup(sink, state_, SINK_BUFFER_LENGTH);
      // Send off our tablespaces one by one
      for (let lc__state = { l: state_.tablespaces, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const ti: tablespaceinfo = lc.ptr_value;
        if (ti.path === null) {
          let sendtblspclinks: boolean = true;
          let backup_label: Ptr = null;
          let controlData: ControlFileData = null;
          const crc_ok = [false];
          let controlFile: Ptr = null;
          bbsink_begin_archive(sink, $("base.tar"));
          // In the main tar, include the backup_label first...
          backup_label = build_backup_content(backup_state, false);
          sendFileWithContent(sink, $("backup_label"), backup_label, -1, manifest);
          pfree(backup_label);
          // Then the tablespace_map file, if required...
          if (opt.sendtblspcmapfile) {
            sendFileWithContent(sink, $("tablespace_map"), tablespace_map.data, -1, manifest);
            sendtblspclinks = false;
          }
          // Then the bulk of the files...
          sendDir(sink, $("."), 1, false, state_.tablespaces, sendtblspclinks, manifest, InvalidOid, ib);
          // ... and pg_control after everything else.
          LWLockAcquire(LWLockPadded.at(MainLWLockArray, 9).lock, LW_SHARED);
          controlData = get_controlfile(DataDir, crc_ok);
          LWLockRelease(LWLockPadded.at(MainLWLockArray, 9).lock);
          if (!crc_ok[0]) {
            throw ereport(21, $c, 370, 'perform_base_backup')(errmsg("calculated CRC checksum does not match value stored in file"));
          }
          // Send the full file, zero-padded as it is on disk
          controlFile = palloc0(PG_CONTROL_FILE_SIZE);
          memcpy(controlFile, controlData, ControlFileData.$size);
          pfree(controlData);
          sendFileWithContent(sink, $("global/pg_control"), controlFile, PG_CONTROL_FILE_SIZE, manifest);
          pfree(controlFile);
        } else {
          const archive_name: Ptr = psprintf("%u.tar", ti.oid);
          bbsink_begin_archive(sink, archive_name);
          sendTablespace(sink, ti.path, ti.oid, false, manifest, ib);
        }
        // If we're including WAL, and this is the main data directory we
        // don't treat this as the end of the tablespace. Instead, we will
        // include the xlog files below and stop afterwards. This is safe
        // since the main data directory is always sent *last*.
        if (opt.includewal && ti.path === null) {
        } else {
          // Properly terminate the tarfile.
          memset(sink.bbs_buffer, 0, TAR_NUM_TERMINATION_BLOCKS * TAR_BLOCK_SIZE);
          bbsink_archive_contents(sink, TAR_NUM_TERMINATION_BLOCKS * TAR_BLOCK_SIZE);
          // OK, that's the end of the archive.
          bbsink_end_archive(sink);
        }
      }
      basebackup_progress_wait_wal_archive(state_);
      do_pg_backup_stop(backup_state, !opt.nowait);
      endptr = backup_state.stoppoint;
      endtli = backup_state.stoptli;
      // Deallocate backup-related variables.
      pfree(tablespace_map.data);
      pfree(backup_state);
    }
    cancel_before_shmem_exit(do_pg_abort_backup, BoolGetDatum(false));
  } catch ($e) {
    catchError($e, $ctx1);
    {
      cancel_before_shmem_exit(do_pg_abort_backup, BoolGetDatum(false));
      do_pg_abort_backup(0, BoolGetDatum(false));
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  if (opt.includewal) {
    // We've left the last tar file "open", so we can now append the
    // required WAL files to it.
    const segno = [0];
    let startsegno: XLogSegNo = 0;
    let endsegno: XLogSegNo = 0;
    let historyFileList: List = null;
    let walFileList: List = null;
    let dir: DIR = null;
    let de: dirent = null;
    let lc: ListCell = null;
    const tli = [0];
    basebackup_progress_transfer_wal();
    // I'd rather not worry about timelines here, so scan pg_wal and
    // include all WAL files in the range between 'startptr' and 'endptr',
    // regardless of the timeline the file is stamped with. If there are
    // some spurious WAL files belonging to timelines that don't belong in
    // this server's history, they will be included too. Normally there
    // shouldn't be such files, but if there are, there's little harm in
    // including them.
    startsegno = Math.trunc(state_.startptr / wal_segment_size);
    const firstoff = newBytes(64);
    XLogFileName(firstoff, state_.starttli, startsegno, wal_segment_size);
    endsegno = Math.trunc((endptr - 1) / wal_segment_size);
    const lastoff = newBytes(64);
    XLogFileName(lastoff, endtli, endsegno, wal_segment_size);
    dir = AllocateDir($("pg_wal"));
    while ((de = ReadDir(dir, $("pg_wal"))) !== null) {
      // Does it look like a WAL segment, and is it in the range?
      if (IsXLogFileName(de.d_name) && strcmp(de.d_name.$add(8), firstoff.$add(8)) >= 0 && strcmp(de.d_name.$add(8), lastoff.$add(8)) <= 0) {
        walFileList = lappend(walFileList, pstrdup(de.d_name));
      // Does it look like a timeline history file?
      } else if (IsTLHistoryFileName(de.d_name)) {
        historyFileList = lappend(historyFileList, pstrdup(de.d_name));
      }
    }
    FreeDir(dir);
    // Before we go any further, check that none of the WAL segments we
    // need were removed.
    CheckXLogRemoved(startsegno, state_.starttli);
    // Sort the WAL filenames.  We want to send the files in order from
    // oldest to newest, to reduce the chance that a file is recycled
    // before we get a chance to send it over.
    list_sort(walFileList, compareWalFileNames);
    // There must be at least one xlog file in the pg_wal directory, since
    // we are doing backup-including-xlog.
    if (walFileList === null) {
      throw ereport(21, $c, 498, 'perform_base_backup')(errmsg("could not find any WAL files"));
    }
    // Sanity check: the first and last segment should cover startptr and
    // endptr, with no gaps in between.
    XLogFromFileName(list_nth_cell(walFileList, 0).ptr_value, tli, segno, wal_segment_size);
    if (segno[0] !== startsegno) {
      const startfname = newBytes(64);
      XLogFileName(startfname, state_.starttli, startsegno, wal_segment_size);
      throw ereport(21, $c, 513, 'perform_base_backup')(errmsg("could not find WAL file \"%s\"", startfname));
    }
    for (let lc__state = { l: walFileList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const walFileName: Ptr = lc.ptr_value;
      const currsegno: XLogSegNo = segno[0];
      const nextsegno: XLogSegNo = segno[0] + 1;
      XLogFromFileName(walFileName, tli, segno, wal_segment_size);
      if (!(nextsegno === segno[0] || currsegno === segno[0])) {
        const nextfname = newBytes(64);
        XLogFileName(nextfname, tli[0], nextsegno, wal_segment_size);
        throw ereport(21, $c, 528, 'perform_base_backup')(errmsg("could not find WAL file \"%s\"", nextfname));
      }
    }
    if (segno[0] !== endsegno) {
      const endfname = newBytes(64);
      XLogFileName(endfname, endtli, endsegno, wal_segment_size);
      throw ereport(21, $c, 537, 'perform_base_backup')(errmsg("could not find WAL file \"%s\"", endfname));
    }
    const statbuf = new stat_();
    const pathbuf = newBytes(1024);
    // Ok, we have everything we need. Send the WAL files.
    for (let lc__state = { l: walFileList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const walFileName: Ptr = lc.ptr_value;
      let fd: number = 0;
      let cnt: number = 0;
      let len: number = 0;
      pg_snprintf(pathbuf, MAXPGPATH, "pg_wal/%s", walFileName);
      XLogFromFileName(walFileName, tli, segno, wal_segment_size);
      fd = OpenTransientFile(pathbuf, O_RDONLY | PG_BINARY);
      if (fd < 0) {
        const save_errno: number = errno;
        // Most likely reason for this is that the file was already
        // removed by a checkpoint, so check for that to get a better
        // error message.
        CheckXLogRemoved(segno[0], tli[0]);
        set_errno(save_errno);
        throw ereport(21, $c, 565, 'perform_base_backup')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", pathbuf));
      }
      if (fstat(fd, statbuf) !== 0) {
        throw ereport(21, $c, 571, 'perform_base_backup')(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", pathbuf));
      }
      if (statbuf.st_size !== wal_segment_size) {
        CheckXLogRemoved(segno[0], tli[0]);
        throw ereport(21, $c, 578, 'perform_base_backup')(errcode_for_file_access(), errmsg("unexpected WAL file size \"%s\"", walFileName));
      }
      // send the WAL file itself
      _tarWriteHeader(sink, pathbuf, null, statbuf, false);
      while ((cnt = basebackup_read_file(fd, sink.bbs_buffer, sink.bbs_buffer_length < wal_segment_size - len ? sink.bbs_buffer_length : wal_segment_size - len, len, pathbuf, true)) > 0) {
        CheckXLogRemoved(segno[0], tli[0]);
        bbsink_archive_contents(sink, cnt);
        len += cnt;
        if (len === wal_segment_size) {
          break;
        }
      }
      if (len !== wal_segment_size) {
        CheckXLogRemoved(segno[0], tli[0]);
        throw ereport(21, $c, 603, 'perform_base_backup')(errcode_for_file_access(), errmsg("unexpected WAL file size \"%s\"", walFileName));
      }
      // wal_segment_size is a multiple of TAR_BLOCK_SIZE, so no need
      // for padding.
      CloseTransientFile(fd);
      // Mark file as archived, otherwise files can get archived again
      // after promotion of a new node. This is in line with
      // walreceiver.c always doing an XLogArchiveForceDone() after a
      // complete segment.
      StatusFilePath(pathbuf, walFileName, $(".done"));
      sendFileWithContent(sink, pathbuf, $(""), -1, manifest);
    }
    // Send timeline history files too. Only the latest timeline history
    // file is required for recovery, and even that only if there happens
    // to be a timeline switch in the first WAL segment that contains the
    // checkpoint record, or if we're taking a base backup from a standby
    // server and the target timeline changes while the backup is taken.
    // But they are small and highly useful for debugging purposes, so
    // better include them all, always.
    for (let lc__state = { l: historyFileList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const fname: Ptr = lc.ptr_value;
      pg_snprintf(pathbuf, MAXPGPATH, "pg_wal/%s", fname);
      if (lstat(pathbuf, statbuf) !== 0) {
        throw ereport(21, $c, 642, 'perform_base_backup')(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", pathbuf));
      }
      sendFile(sink, pathbuf, pathbuf, statbuf, false, InvalidOid, InvalidOid, InvalidRelFileNumber, 0, manifest, 0, null, 0);
      // unconditionally mark file as archived
      StatusFilePath(pathbuf, fname, $(".done"));
      sendFileWithContent(sink, pathbuf, $(""), -1, manifest);
    }
    // Properly terminate the tar file.
    memset(sink.bbs_buffer, 0, TAR_NUM_TERMINATION_BLOCKS * TAR_BLOCK_SIZE);
    bbsink_archive_contents(sink, TAR_NUM_TERMINATION_BLOCKS * TAR_BLOCK_SIZE);
    // OK, that's the end of the archive.
    bbsink_end_archive(sink);
  }
  AddWALInfoToBackupManifest(manifest, state_.startptr, state_.starttli, endptr, endtli);
  SendBackupManifest(manifest, sink);
  bbsink_end_backup(sink, endptr, endtli);
  if (total_checksum_failures) {
    ereport(19, $c, 672, 'perform_base_backup')?.(errmsg_plural($("%lld total checksum verification failure"), $("%lld total checksum verification failures"), total_checksum_failures, total_checksum_failures));
    throw ereport(21, $c, 678, 'perform_base_backup')(errcode(16779816), errmsg("checksum verification failure during base backup"));
  }
  // Make sure to free the manifest before the resource owners as manifests
  // use cryptohash contexts that may depend on resource owners (like
  // OpenSSL).
  FreeBackupManifest(manifest);
  // clean up the resource owner we created
  ReleaseAuxProcessResources(true);
}

/**
 * list_sort comparison function, to compare log/seg portion of WAL segment
 * filenames, ignoring the timeline portion.
 */
export function compareWalFileNames(a: ListCell, b: ListCell): number {
  const fna: Ptr = a.ptr_value;
  const fnb: Ptr = b.ptr_value;
  return strcmp(fna.$add(8), fnb.$add(8));
}

/** Parse the base backup options passed down by the parser */
export function parse_basebackup_options(options: List, opt: basebackup_options): void {
  let lopt: ListCell = null;
  let o_label: boolean = false;
  let o_progress: boolean = false;
  let o_checkpoint: boolean = false;
  let o_nowait: boolean = false;
  let o_wal: boolean = false;
  let o_incremental: boolean = false;
  let o_maxrate: boolean = false;
  let o_tablespace_map: boolean = false;
  let o_noverify_checksums: boolean = false;
  let o_manifest: boolean = false;
  let o_manifest_checksums: boolean = false;
  let o_target: boolean = false;
  let o_target_detail: boolean = false;
  let target_str: Ptr = null;
  let target_detail_str: Ptr = null;
  let o_compression: boolean = false;
  let o_compression_detail: boolean = false;
  let compression_detail_str: Ptr = null;
  opt.$zero();
  opt.manifest = MANIFEST_OPTION_NO;
  opt.manifest_checksum_type = CHECKSUM_TYPE_CRC32C;
  opt.compression = PG_COMPRESSION_NONE;
  opt.compression_specification.algorithm = PG_COMPRESSION_NONE;
  for (let lopt__state = { l: options, i: 0 } as ForEachState; lopt__state.l !== null && lopt__state.i < lopt__state.l.length ? (lopt = ListCell.at(lopt__state.l.elements, lopt__state.i), 1) : (lopt = null, 0); lopt__state.i++) {
    const defel: DefElem = lopt.ptr_value;
    if (strcmp(defel.defname, $("label")) === 0) {
      if (o_label) {
        throw ereport(21, $c, 746, 'parse_basebackup_options')(errcode(16801924), errmsg("duplicate option \"%s\"", defel.defname));
      }
      opt.label = defGetString(defel);
      o_label = true;
    } else if (strcmp(defel.defname, $("progress")) === 0) {
      if (o_progress) {
        throw ereport(21, $c, 755, 'parse_basebackup_options')(errcode(16801924), errmsg("duplicate option \"%s\"", defel.defname));
      }
      opt.progress = defGetBoolean(defel);
      o_progress = true;
    } else if (strcmp(defel.defname, $("checkpoint")) === 0) {
      const optval: Ptr = defGetString(defel);
      if (o_checkpoint) {
        throw ereport(21, $c, 766, 'parse_basebackup_options')(errcode(16801924), errmsg("duplicate option \"%s\"", defel.defname));
      }
      if (pg_strcasecmp(optval, $("fast")) === 0) {
        opt.fastcheckpoint = true;
      } else if (pg_strcasecmp(optval, $("spread")) === 0) {
        opt.fastcheckpoint = false;
      } else {
        throw ereport(21, $c, 774, 'parse_basebackup_options')(errcode(16801924), errmsg("unrecognized checkpoint type: \"%s\"", optval));
      }
      o_checkpoint = true;
    } else if (strcmp(defel.defname, $("wait")) === 0) {
      if (o_nowait) {
        throw ereport(21, $c, 783, 'parse_basebackup_options')(errcode(16801924), errmsg("duplicate option \"%s\"", defel.defname));
      }
      opt.nowait = !defGetBoolean(defel);
      o_nowait = true;
    } else if (strcmp(defel.defname, $("wal")) === 0) {
      if (o_wal) {
        throw ereport(21, $c, 792, 'parse_basebackup_options')(errcode(16801924), errmsg("duplicate option \"%s\"", defel.defname));
      }
      opt.includewal = defGetBoolean(defel);
      o_wal = true;
    } else if (strcmp(defel.defname, $("incremental")) === 0) {
      if (o_incremental) {
        throw ereport(21, $c, 801, 'parse_basebackup_options')(errcode(16801924), errmsg("duplicate option \"%s\"", defel.defname));
      }
      opt.incremental = defGetBoolean(defel);
      if (opt.incremental && !summarize_wal) {
        throw ereport(21, $c, 806, 'parse_basebackup_options')(errcode(325), errmsg("incremental backups cannot be taken unless WAL summarization is enabled"));
      }
      o_incremental = true;
    } else if (strcmp(defel.defname, $("max_rate")) === 0) {
      let maxrate: bigint = 0n;
      if (o_maxrate) {
        throw ereport(21, $c, 816, 'parse_basebackup_options')(errcode(16801924), errmsg("duplicate option \"%s\"", defel.defname));
      }
      maxrate = defGetInt64(defel);
      if (maxrate < 32n || maxrate > 1048576n) {
        throw ereport(21, $c, 822, 'parse_basebackup_options')(errcode(50331778), errmsg("%ld is outside the valid range for parameter \"%s\" (%d .. %d)", maxrate, "MAX_RATE", 32, 1048576));
      }
      opt.maxrate = Number(BigInt.asUintN(32, maxrate));
      o_maxrate = true;
    } else if (strcmp(defel.defname, $("tablespace_map")) === 0) {
      if (o_tablespace_map) {
        throw ereport(21, $c, 833, 'parse_basebackup_options')(errcode(16801924), errmsg("duplicate option \"%s\"", defel.defname));
      }
      opt.sendtblspcmapfile = defGetBoolean(defel);
      o_tablespace_map = true;
    } else if (strcmp(defel.defname, $("verify_checksums")) === 0) {
      if (o_noverify_checksums) {
        throw ereport(21, $c, 842, 'parse_basebackup_options')(errcode(16801924), errmsg("duplicate option \"%s\"", defel.defname));
      }
      noverify_checksums = !defGetBoolean(defel);
      o_noverify_checksums = true;
    } else if (strcmp(defel.defname, $("manifest")) === 0) {
      const optval: Ptr = defGetString(defel);
      const manifest_bool = [false];
      if (o_manifest) {
        throw ereport(21, $c, 854, 'parse_basebackup_options')(errcode(16801924), errmsg("duplicate option \"%s\"", defel.defname));
      }
      if (parse_bool(optval, manifest_bool)) {
        if (manifest_bool[0]) {
          opt.manifest = MANIFEST_OPTION_YES;
        } else {
          opt.manifest = MANIFEST_OPTION_NO;
        }
      } else if (pg_strcasecmp(optval, $("force-encode")) === 0) {
        opt.manifest = MANIFEST_OPTION_FORCE_ENCODE;
      } else {
        throw ereport(21, $c, 867, 'parse_basebackup_options')(errcode(16801924), errmsg("unrecognized manifest option: \"%s\"", optval));
      }
      o_manifest = true;
    } else if (strcmp(defel.defname, $("manifest_checksums")) === 0) {
      const optval: Ptr = defGetString(defel);
      if (o_manifest_checksums) {
        throw ereport(21, $c, 878, 'parse_basebackup_options')(errcode(16801924), errmsg("duplicate option \"%s\"", defel.defname));
      }
      if (!pg_checksum_parse_type(optval, opt.manifest_checksum_type$)) {
        throw ereport(21, $c, 883, 'parse_basebackup_options')(errcode(16801924), errmsg("unrecognized checksum algorithm: \"%s\"", optval));
      }
      o_manifest_checksums = true;
    } else if (strcmp(defel.defname, $("target")) === 0) {
      if (o_target) {
        throw ereport(21, $c, 892, 'parse_basebackup_options')(errcode(16801924), errmsg("duplicate option \"%s\"", defel.defname));
      }
      target_str = defGetString(defel);
      o_target = true;
    } else if (strcmp(defel.defname, $("target_detail")) === 0) {
      const optval: Ptr = defGetString(defel);
      if (o_target_detail) {
        throw ereport(21, $c, 903, 'parse_basebackup_options')(errcode(16801924), errmsg("duplicate option \"%s\"", defel.defname));
      }
      target_detail_str = optval;
      o_target_detail = true;
    } else if (strcmp(defel.defname, $("compression")) === 0) {
      const optval: Ptr = defGetString(defel);
      if (o_compression) {
        throw ereport(21, $c, 914, 'parse_basebackup_options')(errcode(16801924), errmsg("duplicate option \"%s\"", defel.defname));
      }
      if (!parse_compress_algorithm(optval, opt.compression$)) {
        throw ereport(21, $c, 918, 'parse_basebackup_options')(errcode(16801924), errmsg("unrecognized compression algorithm: \"%s\"", optval));
      }
      o_compression = true;
    } else if (strcmp(defel.defname, $("compression_detail")) === 0) {
      if (o_compression_detail) {
        throw ereport(21, $c, 927, 'parse_basebackup_options')(errcode(16801924), errmsg("duplicate option \"%s\"", defel.defname));
      }
      compression_detail_str = defGetString(defel);
      o_compression_detail = true;
    } else {
      throw ereport(21, $c, 934, 'parse_basebackup_options')(errcode(16801924), errmsg("unrecognized base backup option: \"%s\"", defel.defname));
    }
  }
  if (opt.label === null) {
    opt.label = $("base backup");
  }
  if (opt.manifest === MANIFEST_OPTION_NO) {
    if (o_manifest_checksums) {
      throw ereport(21, $c, 945, 'parse_basebackup_options')(errcode(16801924), errmsg("manifest checksums require a backup manifest"));
    }
    opt.manifest_checksum_type = CHECKSUM_TYPE_NONE;
  }
  if (target_str === null) {
    if (target_detail_str !== null) {
      throw ereport(21, $c, 954, 'parse_basebackup_options')(errcode(16801924), errmsg("target detail cannot be used without target"));
    }
    opt.use_copytblspc = true;
    opt.send_to_client = true;
  } else if (strcmp(target_str, $("client")) === 0) {
    if (target_detail_str !== null) {
      throw ereport(21, $c, 963, 'parse_basebackup_options')(errcode(16801924), errmsg("target \"%s\" does not accept a target detail", target_str));
    }
    opt.send_to_client = true;
  } else {
    opt.target_handle = BaseBackupGetTargetHandle(target_str, target_detail_str);
  }
  if (o_compression_detail && !o_compression) {
    throw ereport(21, $c, 974, 'parse_basebackup_options')(errcode(16801924), errmsg("compression detail cannot be specified unless compression is enabled"));
  }
  if (o_compression) {
    let error_detail: Ptr = null;
    parse_compress_specification(opt.compression, compression_detail_str, opt.compression_specification);
    error_detail = validate_compress_specification(opt.compression_specification);
    if (error_detail !== null) {
      throw ereport(21, $c, 987, 'parse_basebackup_options')(errcode(16801924), errmsg("invalid compression specification: %s", error_detail));
    }
  }
}

/**
 * SendBaseBackup() - send a complete base backup.
 *
 * The function will put the system into backup mode like pg_backup_start()
 * does, so that the backup is consistent even though we read directly from
 * the filesystem, bypassing the buffer cache.
 */
export function SendBaseBackup(cmd: BaseBackupCmd, ib: IncrementalBackupInfo): void {
  let sink: bbsink = null;
  const status: SessionBackupState = get_backup_status();
  if (status === SESSION_BACKUP_RUNNING) {
    throw ereport(21, $c, 1010, 'SendBaseBackup')(errcode(325), errmsg("a backup is already in progress in this session"));
  }
  const opt = new basebackup_options();
  parse_basebackup_options(cmd.options, opt);
  WalSndSetState(WALSNDSTATE_BACKUP);
  if (update_process_title) {
    const activitymsg = newBytes(50);
    pg_snprintf(activitymsg, 50, "sending backup \"%s\"", opt.label);
    set_ps_display(activitymsg);
  }
  // If we're asked to perform an incremental backup and the user has not
  // supplied a manifest, that's an ERROR.
  //
  // If we're asked to perform a full backup and the user did supply a
  // manifest, just ignore it.
  if (!opt.incremental) {
    ib = null;
  } else if (ib === null) {
    throw ereport(21, $c, 1037, 'SendBaseBackup')(errcode(325), errmsg("must UPLOAD_MANIFEST before performing an incremental BASE_BACKUP"));
  }
  // If the target is specifically 'client' then set up to stream the backup
  // to the client; otherwise, it's being sent someplace else and should not
  // be sent to the client. BaseBackupGetSink has the job of setting up a
  // sink to send the backup data wherever it needs to go.
  sink = bbsink_copystream_new(opt.send_to_client);
  if (opt.target_handle !== null) {
    sink = BaseBackupGetSink(opt.target_handle, sink);
  }
  // Set up network throttling, if client requested it
  if (opt.maxrate > 0) {
    sink = bbsink_throttle_new(sink, opt.maxrate);
  }
  // Set up server-side compression, if client requested it
  if (opt.compression === PG_COMPRESSION_GZIP) {
    sink = bbsink_gzip_new(sink, opt.compression_specification);
  } else if (opt.compression === PG_COMPRESSION_LZ4) {
    sink = bbsink_lz4_new(sink, opt.compression_specification);
  } else if (opt.compression === PG_COMPRESSION_ZSTD) {
    sink = bbsink_zstd_new(sink, opt.compression_specification);
  }
  // Set up progress reporting.
  sink = bbsink_progress_new(sink, opt.progress, opt.incremental);
  // Perform the base backup, but make sure we clean up the bbsink even if
  // an error occurs.
  const $ctx1 = tryStart();
  try {
    {
      perform_base_backup(opt, sink, ib);
    }
  } finally {
    finallyError($ctx1);
    {
      bbsink_cleanup(sink);
    }
  }
}

/**
 * Inject a file with given name and content in the output tar stream.
 *
 * "len" can optionally be set to an arbitrary length of data sent.  If set
 * to -1, the content sent is treated as a string with strlen() as length.
 */
export function sendFileWithContent(sink: bbsink, filename: Ptr, content_in: Ptr, len: number, manifest: backup_manifest_info): void {
  let content$ = memOf(content_in), content = offOf(content_in);
  let bytes_done: number = 0;
  const checksum_ctx = new pg_checksum_context();
  if (pg_checksum_init(checksum_ctx, manifest.checksum_type) < 0) {
    throw elog(21, $c, 1096, 'sendFileWithContent')("could not initialize checksum of file \"%s\"", filename);
  }
  if (len < 0) {
    len = strlen(ptrTo(content$, content)) | 0;
  }
  const statbuf = new stat_();
  // Construct a stat struct for the file we're injecting in the tar.
  // Windows doesn't have the concept of uid and gid
  statbuf.st_uid = geteuid();
  statbuf.st_gid = getegid();
  statbuf.st_mtim.tv_sec = time(null);
  statbuf.st_mode = pg_file_create_mode >>> 0;
  statbuf.st_size = len;
  _tarWriteHeader(sink, filename, null, statbuf, false);
  if (pg_checksum_update(checksum_ctx, ptrTo(content$, content), len) < 0) {
    throw elog(21, $c, 1121, 'sendFileWithContent')("could not update checksum of file \"%s\"", filename);
  }
  while (bytes_done < len) {
    const remaining: number = len - bytes_done;
    const nbytes: number = sink.bbs_buffer_length < remaining ? sink.bbs_buffer_length : remaining;
    memcpy(sink.bbs_buffer, ptrTo(content$, content), nbytes);
    bbsink_archive_contents(sink, nbytes);
    bytes_done = bytes_done + nbytes | 0;
    content += nbytes;
  }
  _tarWritePadding(sink, len);
  AddFileToBackupManifest(manifest, InvalidOid, filename, len, statbuf.st_mtim.tv_sec, checksum_ctx);
}

/**
 * Include the tablespace directory pointed to by 'path' in the output tar
 * stream.  If 'sizeonly' is true, we just calculate a total length and return
 * it, without actually sending anything.
 *
 * Only used to send auxiliary tablespaces, not PGDATA.
 */
export function sendTablespace(sink: bbsink, path: Ptr, spcoid: Oid, sizeonly: boolean, manifest: backup_manifest_info, ib: IncrementalBackupInfo): bigint {
  let size: bigint = 0n;
  const pathbuf = newBytes(1024);
  // 'path' points to the tablespace location, but we only want to include
  // the version directory in it that belongs to us.
  pg_snprintf(pathbuf, 1024, "%s/%s", path, "PG_19_202610061");
  const statbuf = new stat_();
  // Store a directory entry in the tar file so we get the permissions
  // right.
  if (lstat(pathbuf, statbuf) !== 0) {
    if (errno !== ENOENT) {
      throw ereport(21, $c, 1170, 'sendTablespace')(errcode_for_file_access(), errmsg("could not stat file or directory \"%s\": %m", pathbuf));
    }
    // If the tablespace went away while scanning, it's no error.
    return 0n;
  }
  size = _tarWriteHeader(sink, $("PG_19_202610061"), null, statbuf, sizeonly);
  // Send all the files in the tablespace version directory
  size = BigInt.asIntN(64, size + sendDir(sink, pathbuf, strlen(path) | 0, sizeonly, null, true, manifest, spcoid, ib));
  return size;
}

/**
 * Include all files from the given directory in the output tar stream. If
 * 'sizeonly' is true, we just calculate a total length and return it, without
 * actually sending anything. A file that will be sent incrementally is
 * counted at the size of the incremental file.
 *
 * Omit any directory in the tablespaces list, to avoid backing up
 * tablespaces twice when they were created inside PGDATA.
 *
 * If sendtblspclinks is true, we need to include symlink
 * information in the tar file. If not, we can skip that
 * as it will be sent separately in the tablespace_map file.
 */
export function sendDir(sink: bbsink, path: Ptr, basepathlen: number, sizeonly: boolean, tablespaces: List, sendtblspclinks: boolean, manifest: backup_manifest_info, spcoid: Oid, ib: IncrementalBackupInfo): bigint {
  let dir: DIR = null;
  let de: dirent = null;
  let size: bigint = 0n;
  let lastDir: Ptr = null; // Split last dir from parent path.
  let isRelationDir: boolean = false; // Does directory contain relations?
  let isGlobalDir: boolean = false;
  let dboid: Oid = InvalidOid;
  let relative_block_numbers: Arr<BlockNumber> = null;
  // Since this array is relatively large, avoid putting it on the stack.
  // But we don't need it at all if this is not an incremental backup.
  if (ib !== null) {
    relative_block_numbers = numbers(Uint32Array, 131072);
  }
  // Determine if the current path is a database directory that can contain
  // relations.
  //
  // Start by finding the location of the delimiter between the parent path
  // and the current path.
  lastDir = last_dir_separator(path);
  // Does this path look like a database path (i.e. all digits)?
  if (lastDir !== null && strspn(lastDir.$add(1), $("0123456789")) === strlen(lastDir.$add(1))) {
    // Part of path that contains the parent directory.
    const parentPathLen: number = lastDir.$o - path.$o | 0;
    // Mark path as a database directory if the parent path is either
    // $PGDATA/base or a tablespace version path.
    if (strncmp(path, $("./base"), parentPathLen) === 0 || parentPathLen >= 15 && strncmp(lastDir.$add(-15), $("PG_19_202610061"), 15) === 0) {
      isRelationDir = true;
      dboid = strtoul(lastDir.$add(1), null, 10) >>> 0;
    }
  } else if (strcmp(path, $("./global")) === 0) {
    isRelationDir = true;
    isGlobalDir = true;
  }
  dir = AllocateDir(path);
  const statbuf = new stat_();
  const pathbuf = newBytes(2048);
  while ((de = ReadDir(dir, path)) !== null) {
    let excludeIdx: number = 0;
    let excludeFound: boolean = false;
    const relfilenumber = [InvalidRelFileNumber];
    const relForkNum = [4294967295];
    const segno = [0];
    let isRelationFile: boolean = false;
    // Skip special stuff
    if (strcmp(de.d_name, $(".")) === 0 || strcmp(de.d_name, $("..")) === 0) {
      continue;
    }
    // Skip temporary files
    if (strncmp(de.d_name, $("pgsql_tmp"), strlen($("pgsql_tmp"))) === 0) {
      continue;
    }
    // Skip macOS system files
    if (strcmp(de.d_name, $(".DS_Store")) === 0) {
      continue;
    }
    // Check if the postmaster has signaled us to exit, and abort with an
    // error in that case. The error handler further up will call
    // do_pg_abort_backup() for us. Also check that if the backup was
    // started while still in recovery, the server wasn't promoted.
    // do_pg_backup_stop() will check that too, but it's better to stop
    // the backup early than continue to the end and fail there.
    CHECK_FOR_INTERRUPTS();
    if (RecoveryInProgress() !== backup_started_in_recovery) {
      throw ereport(21, $c, 1295, 'sendDir')(errcode(325), errmsg("the standby was promoted during online backup"), errhint("This means that the backup being taken is corrupt and should not be used. Try taking another online backup."));
    }
    // Scan for files that should be excluded
    excludeFound = false;
    for (excludeIdx = 0; excludeFiles[excludeIdx].name !== null; excludeIdx++) {
      let cmplen: number = strlen(excludeFiles[excludeIdx].name) | 0;
      if (!excludeFiles[excludeIdx].match_prefix) {
        cmplen++;
      }
      if (strncmp(de.d_name, excludeFiles[excludeIdx].name, cmplen) === 0) {
        elog(14, $c, 1312, 'sendDir')?.("file \"%s\" excluded from backup", de.d_name);
        excludeFound = true;
        break;
      }
    }
    if (excludeFound) {
      continue;
    }
    // If there could be non-temporary relation files in this directory,
    // try to parse the filename.
    if (isRelationDir) {
      isRelationFile = parse_filename_for_nontemp_relation(de.d_name, relfilenumber, relForkNum, segno);
    }
    // Exclude all forks for unlogged tables except the init fork
    if (isRelationFile && (relForkNum[0] | 0) !== INIT_FORKNUM) {
      const initForkFile = newBytes(1024);
      // If any other type of fork, check if there is an init fork with
      // the same RelFileNumber. If so, the file can be excluded.
      pg_snprintf(initForkFile, 1024, "%s/%u_init", path, relfilenumber[0]);
      if (lstat(initForkFile, statbuf) === 0) {
        elog(13, $c, 1345, 'sendDir')?.("unlogged relation file \"%s\" excluded from backup", de.d_name);
        continue;
      }
    }
    // Exclude temporary relations
    if (dboid !== 0 && looks_like_temp_rel_name(de.d_name)) {
      elog(13, $c, 1356, 'sendDir')?.("temporary relation file \"%s\" excluded from backup", de.d_name);
      continue;
    }
    pg_snprintf(pathbuf, 2048, "%s/%s", path, de.d_name);
    // Skip pg_control here to back up it last
    if (strcmp(pathbuf, $("./global/pg_control")) === 0) {
      continue;
    }
    if (lstat(pathbuf, statbuf) !== 0) {
      if (errno !== ENOENT) {
        throw ereport(21, $c, 1372, 'sendDir')(errcode_for_file_access(), errmsg("could not stat file or directory \"%s\": %m", pathbuf));
      }
      // If the file went away while scanning, it's not an error.
      continue;
    }
    // Scan for directories whose contents should be excluded
    excludeFound = false;
    for (excludeIdx = 0; excludeDirContents[excludeIdx] !== null; excludeIdx++) {
      if (strcmp(de.d_name, excludeDirContents[excludeIdx]) === 0) {
        elog(14, $c, 1387, 'sendDir')?.("contents of directory \"%s\" excluded from backup", de.d_name);
        convert_link_to_directory(pathbuf, statbuf);
        size = BigInt.asIntN(64, size + _tarWriteHeader(sink, pathbuf.$add(basepathlen + 1), null, statbuf, sizeonly));
        excludeFound = true;
        break;
      }
    }
    if (excludeFound) {
      continue;
    }
    // We can skip pg_wal, the WAL segments need to be fetched from the
    // WAL archive anyway. But include it as an empty directory anyway, so
    // we get permissions right.
    if (strcmp(pathbuf, $("./pg_wal")) === 0) {
      // If pg_wal is a symlink, write it as a directory anyway
      convert_link_to_directory(pathbuf, statbuf);
      size = BigInt.asIntN(64, size + _tarWriteHeader(sink, pathbuf.$add(basepathlen + 1), null, statbuf, sizeonly));
      // Also send archive_status and summaries directories (by
      // hackishly reusing statbuf from above ...).
      size = BigInt.asIntN(64, size + _tarWriteHeader(sink, $("./pg_wal/archive_status"), null, statbuf, sizeonly));
      size = BigInt.asIntN(64, size + _tarWriteHeader(sink, $("./pg_wal/summaries"), null, statbuf, sizeonly));
      continue;
      // don't recurse into pg_wal
    }
    // Allow symbolic links in pg_tblspc only
    if (strcmp(path, $("./pg_tblspc")) === 0 && (statbuf.st_mode & 61440) === 40960) {
      let rllen: number = 0;
      const linkpath = newBytes(1024);
      rllen = readlink(pathbuf, linkpath, 1024) | 0;
      if (rllen < 0) {
        throw ereport(21, $c, 1431, 'sendDir')(errcode_for_file_access(), errmsg("could not read symbolic link \"%s\": %m", pathbuf));
      }
      if (rllen >= 1024) {
        throw ereport(21, $c, 1436, 'sendDir')(errcode(261), errmsg("symbolic link \"%s\" target is too long", pathbuf));
      }
      linkpath.$m.i8[linkpath.$o + rllen] = 0 /* \x0 */;
      size = BigInt.asIntN(64, size + _tarWriteHeader(sink, pathbuf.$add(basepathlen + 1), linkpath, statbuf, sizeonly));
    } else if ((statbuf.st_mode & 61440) === 16384) {
      let skip_this_dir: boolean = false;
      let lc: ListCell = null;
      // Store a directory entry in the tar file so we can get the
      // permissions right.
      size = BigInt.asIntN(64, size + _tarWriteHeader(sink, pathbuf.$add(basepathlen + 1), null, statbuf, sizeonly));
      // Call ourselves recursively for a directory, unless it happens
      // to be a separate tablespace located within PGDATA.
      for (let lc__state = { l: tablespaces, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const ti: tablespaceinfo = lc.ptr_value;
        // ti->rpath is the tablespace relative path within PGDATA, or
        // NULL if the tablespace has been properly located somewhere
        // else.
        //
        // Skip past the leading "./" in pathbuf when comparing.
        if (ti.rpath !== null && strcmp(ti.rpath, pathbuf.$add(2)) === 0) {
          skip_this_dir = true;
          break;
        }
      }
      // skip sending directories inside pg_tblspc, if not required.
      if (strcmp(pathbuf, $("./pg_tblspc")) === 0 && !sendtblspclinks) {
        skip_this_dir = true;
      }
      if (!skip_this_dir) {
        size = BigInt.asIntN(64, size + sendDir(sink, pathbuf, basepathlen, sizeonly, tablespaces, sendtblspclinks, manifest, spcoid, ib));
      }
    } else if ((statbuf.st_mode & 61440) === 32768) {
      let sent: boolean = false;
      const num_blocks_required = [0];
      const truncation_block_length = [0];
      let tarfilename: Ptr = pathbuf.$add(basepathlen + 1);
      let method: FileBackupMethod = BACK_UP_FILE_FULLY;
      if (ib !== null && isRelationFile) {
        let relspcoid: Oid = 0;
        let lookup_path: Ptr = null;
        if (spcoid !== 0) {
          relspcoid = spcoid;
          lookup_path = psprintf("%s/%u/%s", "pg_tblspc", spcoid, tarfilename);
        } else {
          if (isGlobalDir) {
            relspcoid = GLOBALTABLESPACE_OID;
          } else {
            relspcoid = DEFAULTTABLESPACE_OID;
          }
          lookup_path = pstrdup(tarfilename);
        }
        method = GetFileBackupMethod(ib, lookup_path, dboid, relspcoid, relfilenumber[0], relForkNum[0], segno[0], statbuf.st_size, num_blocks_required, relative_block_numbers, truncation_block_length);
        if (method === BACK_UP_FILE_INCREMENTALLY) {
          statbuf.st_size = GetIncrementalFileSize(num_blocks_required[0]);
          const tarfilenamebuf = newBytes(2048);
          pg_snprintf(tarfilenamebuf, 2048, "%s/INCREMENTAL.%s", path.$add(basepathlen + 1), de.d_name);
          tarfilename = tarfilenamebuf;
        }
        pfree(lookup_path);
      }
      if (!sizeonly) {
        sent = sendFile(sink, pathbuf, tarfilename, statbuf, true, dboid, spcoid, relfilenumber[0], segno[0], manifest, num_blocks_required[0], method === BACK_UP_FILE_INCREMENTALLY ? relative_block_numbers : null, truncation_block_length[0]);
      }
      if (sent || sizeonly) {
        // Add size.
        size = BigInt.asIntN(64, size + BigInt(statbuf.st_size));
        // Pad to a multiple of the tar block size.
        size = BigInt.asIntN(64, BigInt.asUintN(64, size + BigInt(tarPaddingBytesRequired(statbuf.st_size))));
        // Size of the header for the file.
        size = BigInt.asIntN(64, size + 512n);
      }
    } else {
      ereport(19, $c, 1559, 'sendDir')?.(errmsg("skipping special file \"%s\"", pathbuf));
    }
  }
  if (relative_block_numbers !== null) {
    pfree(typed(relative_block_numbers, "u32"));
  }
  FreeDir(dir);
  return size;
}

/**
 * Given the member, write the TAR header & send the file.
 *
 * If 'missing_ok' is true, will not throw an error if the file is not found.
 *
 * If dboid is anything other than InvalidOid then any checksum failures
 * detected will get reported to the cumulative stats system.
 *
 * If the file is to be sent incrementally, then num_incremental_blocks
 * should be the number of blocks to be sent, and incremental_blocks
 * an array of block numbers relative to the start of the current segment.
 * If the whole file is to be sent, then incremental_blocks should be NULL,
 * and num_incremental_blocks can have any value, as it will be ignored.
 *
 * For non-relation files, the stat data of the opened file is used, not
 * 'statbuf'.
 *
 * Returns true if the file was successfully sent, false if 'missing_ok',
 * and the file did not exist.
 */
export function sendFile(sink: bbsink, readfilename: Ptr, tarfilename: Ptr, statbuf: stat_, missing_ok: boolean, dboid: Oid, spcoid: Oid, relfilenumber: RelFileNumber, segno: number, manifest: backup_manifest_info, num_incremental_blocks_in: number, incremental_blocks: Arr<BlockNumber>, truncation_block_length_in: number): boolean {
  const num_incremental_blocks = scalarBox("u32", num_incremental_blocks_in);
  const truncation_block_length = scalarBox("u32", truncation_block_length_in);
  let fd: number = 0;
  let blkno: BlockNumber = 0;
  const checksum_failures = [0];
  let cnt: number = 0;
  let bytes_done: number = 0;
  let verify_checksum: boolean = false;
  let ibindex: number = 0;
  const checksum_ctx = new pg_checksum_context();
  if (pg_checksum_init(checksum_ctx, manifest.checksum_type) < 0) {
    throw elog(21, $c, 1608, 'sendFile')("could not initialize checksum of file \"%s\"", readfilename);
  }
  fd = OpenTransientFile(readfilename, O_RDONLY | PG_BINARY);
  if (fd < 0) {
    if (errno === ENOENT && missing_ok) {
      return false;
    }
    throw ereport(21, $c, 1616, 'sendFile')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", readfilename));
  }
  let filestat = new stat_();
  // Non-relation files may be replaced by a rename(), making irrelevant the
  // caller's stat data.  Reuse fstat() on the opened file.
  filestat.$set(statbuf);
  if (relfilenumber === 0 && fstat(fd, filestat) !== 0) {
    throw ereport(21, $c, 1628, 'sendFile')(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", readfilename));
  }
  _tarWriteHeader(sink, tarfilename, null, filestat, false);
  // Checksums are verified in multiples of BLCKSZ, so the buffer length
  // should be a multiple of the block size as well.
  // If we weren't told not to verify checksums, and if checksums are
  // enabled for this cluster, and if this is a relation file, then verify
  // the checksum.
  if (!noverify_checksums && DataChecksumsEnabled() && relfilenumber !== 0) {
    verify_checksum = true;
  }
  // If we're sending an incremental file, write the file header.
  if (incremental_blocks !== null) {
    const magic = scalarBox("u32", INCREMENTAL_MAGIC);
    const header_bytes_done = [0];
    let paddinglen: number = 0;
    // Emit header data.
    push_to_sink(sink, checksum_ctx, header_bytes_done, typed(magic, "u32"), 4);
    push_to_sink(sink, checksum_ctx, header_bytes_done, typed(num_incremental_blocks, "u32"), 4);
    push_to_sink(sink, checksum_ctx, header_bytes_done, typed(truncation_block_length, "u32"), 4);
    push_to_sink(sink, checksum_ctx, header_bytes_done, typed(incremental_blocks, "u32"), 4 * num_incremental_blocks[0]);
    // Add padding to align header to a multiple of BLCKSZ, but only if
    // the incremental file has some blocks, and the alignment is actually
    // needed (i.e. header is not already a multiple of BLCKSZ). If there
    // are no blocks we don't want to make the file unnecessarily large,
    // as that might make some filesystem optimizations impossible.
    if (num_incremental_blocks[0] > 0 && header_bytes_done[0] % BLCKSZ !== 0) {
      paddinglen = BLCKSZ - header_bytes_done[0] % BLCKSZ;
      const padding = newBytes(8192);
      memset(padding, 0, paddinglen);
      bytes_done += paddinglen;
      push_to_sink(sink, checksum_ctx, header_bytes_done, padding, paddinglen);
    }
    // Flush out any data still in the buffer so it's again empty.
    if (header_bytes_done[0] > 0) {
      bbsink_archive_contents(sink, header_bytes_done[0]);
      if (pg_checksum_update(checksum_ctx, sink.bbs_buffer, header_bytes_done[0]) < 0) {
        throw elog(21, $c, 1695, 'sendFile')("could not update checksum of base backup");
      }
    }
    // Update our notion of file position.
    bytes_done += 4;
    bytes_done += 4;
    bytes_done += 4;
    bytes_done += 4 * num_incremental_blocks[0];
  }
  // Loop until we read the amount of data the caller told us to expect. The
  // file could be longer, if it was extended while we were sending it, but
  // for a base backup we can ignore such extended data. It will be restored
  // from WAL.
  while (true) {
    // Determine whether we've read all the data that we need, and if not,
    // read some more.
    if (incremental_blocks === null) {
      const remaining: number = filestat.st_size - bytes_done;
      // If we've read the required number of bytes, then it's time to
      // stop.
      if (bytes_done >= filestat.st_size) {
        break;
      }
      // Read as many bytes as will fit in the buffer, or however many
      // are left to read, whichever is less.
      cnt = read_file_data_into_buffer(sink, readfilename, fd, bytes_done, remaining, (blkno + (Math.imul(segno, RELSEG_SIZE) >>> 0)) >>> 0, verify_checksum, checksum_failures);
    } else {
      let relative_blkno: BlockNumber = 0;
      // If we've read all the blocks, then it's time to stop.
      if (ibindex >>> 0 >= num_incremental_blocks[0]) {
        break;
      }
      // Read just one block, whichever one is the next that we're
      // supposed to include.
      relative_blkno = incremental_blocks[ibindex++];
      cnt = read_file_data_into_buffer(sink, readfilename, fd, Math.imul(relative_blkno, BLCKSZ) >>> 0, BLCKSZ, (relative_blkno + (Math.imul(segno, RELSEG_SIZE) >>> 0)) >>> 0, verify_checksum, checksum_failures);
      // If we get a partial read, that must mean that the relation is
      // being truncated. Ultimately, it should be truncated to a
      // multiple of BLCKSZ, since this path should only be reached for
      // relation files, but we might transiently observe an
      // intermediate value.
      //
      // It should be fine to treat this just as if the entire block had
      // been truncated away - i.e. fill this and all later blocks with
      // zeroes. WAL replay will fix things up.
      if (cnt < BLCKSZ) {
        break;
      }
    }
    // If the amount of data we were able to read was not a multiple of
    // BLCKSZ, we cannot verify checksums, which are block-level.
    if (verify_checksum && cnt % BLCKSZ !== 0) {
      ereport(19, $c, 1781, 'sendFile')?.(errmsg("could not verify checksum in file \"%s\", block %u: read buffer size %d and page size %d differ", readfilename, blkno, cnt | 0, 8192));
      verify_checksum = false;
    }
    // If we hit end-of-file, a concurrent truncation must have occurred.
    // That's not an error condition, because WAL replay will fix things
    // up.
    if (cnt === 0) {
      break;
    }
    // Update block number and # of bytes done for next loop iteration.
    blkno = blkno + Math.trunc(cnt / BLCKSZ) >>> 0;
    bytes_done += cnt;
    // Make sure incremental files with block data are properly aligned
    // (header is a multiple of BLCKSZ, blocks are BLCKSZ too).
    // Archive the data we just read.
    bbsink_archive_contents(sink, cnt);
    // Also feed it to the checksum machinery.
    if (pg_checksum_update(checksum_ctx, sink.bbs_buffer, cnt) < 0) {
      throw elog(21, $c, 1814, 'sendFile')("could not update checksum of base backup");
    }
  }
  // If the file was truncated while we were sending it, pad it with zeros
  while (bytes_done < filestat.st_size) {
    const remaining: number = filestat.st_size - bytes_done;
    const nbytes: number = sink.bbs_buffer_length < remaining ? sink.bbs_buffer_length : remaining;
    memset(sink.bbs_buffer, 0, nbytes);
    if (pg_checksum_update(checksum_ctx, sink.bbs_buffer, nbytes) < 0) {
      throw elog(21, $c, 1827, 'sendFile')("could not update checksum of base backup");
    }
    bbsink_archive_contents(sink, nbytes);
    bytes_done += nbytes;
  }
  // Pad to a block boundary, per tar format requirements. (This small piece
  // of data is probably not worth throttling, and is not checksummed
  // because it's not actually part of the file.)
  _tarWritePadding(sink, bytes_done | 0);
  CloseTransientFile(fd);
  if (checksum_failures[0] > 0) {
    ereport(19, $c, 1843, 'sendFile')?.(errmsg_plural($("file \"%s\" has a total of %d checksum verification failure"), $("file \"%s\" has a total of %d checksum verification failures"), checksum_failures[0], readfilename, checksum_failures[0]));
    pgstat_prepare_report_checksum_failure(dboid);
    pgstat_report_checksum_failures_in_db(dboid, checksum_failures[0]);
  }
  total_checksum_failures += checksum_failures[0];
  AddFileToBackupManifest(manifest, spcoid, tarfilename, filestat.st_size, filestat.st_mtim.tv_sec, checksum_ctx);
  return true;
}

/**
 * Read some more data from the file into the bbsink's buffer, verifying
 * checksums as required.
 *
 * 'offset' is the file offset from which we should begin to read, and
 * 'length' is the amount of data that should be read. The actual amount
 * of data read will be less than the requested amount if the bbsink's
 * buffer isn't big enough to hold it all, or if the underlying file has
 * been truncated. The return value is the number of bytes actually read.
 *
 * 'blkno' is the block number of the first page in the bbsink's buffer
 * relative to the start of the relation.
 *
 * 'verify_checksum' indicates whether we should try to verify checksums
 * for the blocks we read. If we do this, we'll update *checksum_failures
 * and issue warnings as appropriate.
 */
export function read_file_data_into_buffer(sink: bbsink, readfilename: Ptr, fd: number, offset: number, length: number, blkno: BlockNumber, verify_checksum: boolean, checksum_failures: Arr<number>): number {
  let cnt: number = 0;
  let i: number = 0;
  let page: Ptr = null;
  // Try to read some more data.
  cnt = basebackup_read_file(fd, sink.bbs_buffer, sink.bbs_buffer_length < length ? sink.bbs_buffer_length : length, offset, readfilename, true);
  // Can't verify checksums if read length is not a multiple of BLCKSZ.
  if (!verify_checksum || cnt % BLCKSZ !== 0) {
    return cnt;
  }
  // Verify checksum for each block.
  for (i = 0; i < Math.trunc(cnt / BLCKSZ); i++) {
    let reread_cnt: number = 0;
    const expected_checksum = [0];
    page = sink.bbs_buffer.$add(BLCKSZ * i);
    // If the page is OK, go on to the next one.
    if (verify_page_checksum(page, sink.bbs_state.startptr, (blkno + (i >>> 0)) >>> 0, expected_checksum)) {
      continue;
    }
    // Retry the block on the first failure.  It's possible that we read
    // the first 4K page of the block just before postgres updated the
    // entire block so it ends up looking torn to us. If, before we retry
    // the read, the concurrent write of the block finishes, the page LSN
    // will be updated and we'll realize that we should ignore this block.
    //
    // There's no guarantee that this will actually happen, though: the
    // torn write could take an arbitrarily long time to complete.
    // Retrying multiple times wouldn't fix this problem, either, though
    // it would reduce the chances of it happening in practice. The only
    // real fix here seems to be to have some kind of interlock that
    // allows us to wait until we can be certain that no write to the
    // block is in progress. Since we don't have any such thing right now,
    // we just do this and hope for the best.
    reread_cnt = basebackup_read_file(fd, sink.bbs_buffer.$add(BLCKSZ * i), BLCKSZ, offset + BLCKSZ * i, readfilename, false) | 0;
    if (reread_cnt === 0) {
      // If we hit end-of-file, a concurrent truncation must have
      // occurred, so reduce cnt to reflect only the blocks already
      // processed and break out of this loop.
      cnt = BLCKSZ * i;
      break;
    }
    // If the page now looks OK, go on to the next one.
    if (verify_page_checksum(page, sink.bbs_state.startptr, (blkno + (i >>> 0)) >>> 0, expected_checksum)) {
      continue;
    }
    // Handle checksum failure.
    checksum_failures[0]++;
    if (checksum_failures[0] <= 5) {
      ereport(19, $c, 1948, 'read_file_data_into_buffer')?.(errmsg("checksum verification failed in file \"%s\", block %u: calculated %X but expected %X", readfilename, (blkno + (i >>> 0)) >>> 0, expected_checksum[0], PageHeaderData.of(page).pd_checksum));
    }
    if (checksum_failures[0] === 5) {
      ereport(19, $c, 1955, 'read_file_data_into_buffer')?.(errmsg("further checksum verification failures in file \"%s\" will not be reported", readfilename));
    }
  }
  return cnt;
}

/**
 * Push data into a bbsink.
 *
 * It's better, when possible, to read data directly into the bbsink's buffer,
 * rather than using this function to copy it into the buffer; this function is
 * for cases where that approach is not practical.
 *
 * bytes_done should point to a count of the number of bytes that are
 * currently used in the bbsink's buffer. Upon return, the bytes identified by
 * data and length will have been copied into the bbsink's buffer, flushing
 * as required, and *bytes_done will have been updated accordingly. If the
 * buffer was flushed, the previous contents will also have been fed to
 * checksum_ctx.
 *
 * Note that after one or more calls to this function it is the caller's
 * responsibility to perform any required final flush.
 */
export function push_to_sink(sink: bbsink, checksum_ctx: pg_checksum_context, bytes_done: Arr<number>, data: any, length: number): void {
  while (length > 0) {
    let bytes_to_copy: number = 0;
    // We use < here rather than <= so that if the data exactly fills the
    // remaining buffer space, we trigger a flush now.
    if (length < sink.bbs_buffer_length - bytes_done[0]) {
      // Append remaining data to buffer.
      copyAs(sink.bbs_buffer.$add(bytes_done[0]), "mem", data, "any", length);
      bytes_done[0] += length;
      return;
    }
    // Copy until buffer is full and flush it.
    bytes_to_copy = sink.bbs_buffer_length - bytes_done[0];
    copyAs(sink.bbs_buffer.$add(bytes_done[0]), "mem", data, "any", bytes_to_copy);
    data = data.$add(bytes_to_copy);
    length -= bytes_to_copy;
    bbsink_archive_contents(sink, sink.bbs_buffer_length);
    if (pg_checksum_update(checksum_ctx, sink.bbs_buffer, sink.bbs_buffer_length) < 0) {
      throw elog(21, $c, 2009, 'push_to_sink')("could not update checksum");
    }
    bytes_done[0] = 0;
  }
}

/**
 * Try to verify the checksum for the provided page, if it seems appropriate
 * to do so.
 *
 * Returns true if verification succeeds or if we decide not to check it,
 * and false if verification fails. When return false, it also sets
 * *expected_checksum to the computed value.
 */
export function verify_page_checksum(page: Ptr, start_lsn: XLogRecPtr, blkno: BlockNumber, expected_checksum: Arr<number>): boolean {
  let phdr: PageHeaderData = null;
  let checksum: number = 0;
  // Only check pages which have not been modified since the start of the
  // base backup. Otherwise, they might have been written only halfway and
  // the checksum would not be valid.  However, replaying WAL would
  // reinstate the correct page in this case. We also skip completely new
  // pages, since they don't have a checksum yet.
  if (PageIsNew(page) || PageGetLSN(page) >= start_lsn) {
    return true;
  }
  // Perform the actual checksum calculation.
  checksum = pg_checksum_page(page, blkno);
  // See whether it matches the value from the page.
  phdr = PageHeaderData.of(page);
  if (phdr.pd_checksum === checksum) {
    return true;
  }
  expected_checksum[0] = checksum;
  return false;
}

export function _tarWriteHeader(sink: bbsink, filename: Ptr, linktarget: Ptr, statbuf: stat_, sizeonly: boolean): bigint {
  let rc: number = 0;
  if (!sizeonly) {
    // As of this writing, the smallest supported block size is 1kB, which
    // is twice TAR_BLOCK_SIZE. Since the buffer size is required to be a
    // multiple of BLCKSZ, it should be safe to assume that the buffer is
    // large enough to fit an entire tar block. We double-check by means
    // of these assertions.
    rc = tarCreateHeader(sink.bbs_buffer, filename, linktarget, statbuf.st_size, statbuf.st_mode, statbuf.st_uid, statbuf.st_gid, statbuf.st_mtim.tv_sec);
    switch (rc) {
      case TAR_OK:
        break;
      case TAR_NAME_TOO_LONG:
        throw ereport(21, $c, 2079, '_tarWriteHeader')(errcode(261), errmsg("file name too long for tar format: \"%s\"", filename));
        break;
      case TAR_SYMLINK_TOO_LONG:
        throw ereport(21, $c, 2085, '_tarWriteHeader')(errcode(261), errmsg("symbolic link target too long for tar format: file name \"%s\", target \"%s\"", filename, linktarget));
        break;
      default:
        throw elog(21, $c, 2092, '_tarWriteHeader')("unrecognized tar error: %d", rc);
    }
    bbsink_archive_contents(sink, TAR_BLOCK_SIZE);
  }
  return 512n;
}

/** Pad with zero bytes out to a multiple of TAR_BLOCK_SIZE. */
export function _tarWritePadding(sink: bbsink, len: number): void {
  const pad: number = tarPaddingBytesRequired(len) | 0;
  // As in _tarWriteHeader, it should be safe to assume that the buffer is
  // large enough that we don't need to do this in multiple chunks.
  if (pad > 0) {
    memset(sink.bbs_buffer, 0, pad);
    bbsink_archive_contents(sink, pad);
  }
}

/**
 * If the entry in statbuf is a link, then adjust statbuf to make it look like a
 * directory, so that it will be written that way.
 */
export function convert_link_to_directory(pathbuf: Ptr, statbuf: stat_): void {
  // If symlink, write it as a directory anyway
  if ((statbuf.st_mode & 61440) === 40960) {
    statbuf.st_mode = (S_IFDIR | pg_dir_create_mode) >>> 0;
  }
}

/**
 * Read some data from a file, setting a wait event and reporting any error
 * encountered.
 *
 * If partial_read_ok is false, also report an error if the number of bytes
 * read is not equal to the number of bytes requested.
 *
 * Returns the number of bytes read.
 */
export function basebackup_read_file(fd: number, buf: Ptr, nbytes: number, offset: number, filename: Ptr, partial_read_ok: boolean): number {
  let rc: number = 0;
  pgstat_report_wait_start(WAIT_EVENT_BASEBACKUP_READ);
  rc = pread(fd, buf, nbytes, offset);
  pgstat_report_wait_end();
  if (rc < 0) {
    throw ereport(21, $c, 2155, 'basebackup_read_file')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", filename));
  }
  if (!partial_read_ok && rc > 0 && rc !== nbytes) {
    throw ereport(21, $c, 2159, 'basebackup_read_file')(errcode_for_file_access(), errmsg("could not read file \"%s\": read %zd of %zu", filename, rc, nbytes));
  }
  return rc;
}
