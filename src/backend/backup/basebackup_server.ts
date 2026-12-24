// basebackup_server.c
//   store basebackup archives on the server
//
// IDENTIFICATION
//   src/backend/backup/basebackup_server.c
import { CommitTransactionCommand, StartTransactionCommand } from '../access/transam/xact.ts';
import { bbsink_forward_archive_contents, bbsink_forward_begin_archive, bbsink_forward_begin_backup, bbsink_forward_begin_manifest, bbsink_forward_cleanup, bbsink_forward_end_archive, bbsink_forward_end_backup, bbsink_forward_end_manifest, bbsink_forward_manifest_contents } from './basebackup_sink.ts';
import { FileClose, FilePathName, FileSync, MakePGDirectory, PathNameOpenFile, durable_rename } from '../storage/file/fd.ts';
import { has_privs_of_role } from '../utils/adt/acl.ts';
import { errcode, errcode_for_file_access, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { psprintf } from '../../common/psprintf.ts';
import { bbsink, bbsink_ops } from '../../include/backup/basebackup_sink.ts';
import { PG_BINARY } from '../../include/c.ts';
import { ROLE_PG_WRITE_SERVER_FILES } from '../../include/catalog/pg_authid_d.ts';
import { FileWrite } from '../../include/storage/fd.inline.ts';
import { O_CREAT, O_EXCL, O_WRONLY } from '../../include/system.ts';
import { ERROR } from '../../include/utils/elog.ts';
import { WAIT_EVENT_BASEBACKUP_SYNC, WAIT_EVENT_BASEBACKUP_WRITE } from '../../include/utils/wait_event_types.ts';
import { pg_check_dir } from '../../port/pgcheckdir.ts';
import { Layout, Ptr, bare, elemAt, sizeof, struct } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import type { File } from '../../include/storage/fd.ts';

export class bbsink_server extends bare(bbsink) {
  pathname: Ptr = null;
  file: File = 0;
  filepos: number = 0;
  constructor() { super(); this.bbs_ops$v = null; this.bbs_ops$p = null; this.bbs_buffer = null; this.bbs_buffer_length = 0; this.bbs_next = null; this.bbs_state = null; }
  $copy(s: any): void { super.$copy(s); this.pathname = s.pathname; this.file = s.file; this.filepos = s.filepos; }
  $clear(): void { super.$clear(); this.pathname = null; this.file = 0; this.filepos = 0; }
  static at(p: bbsink_server, i: number): bbsink_server { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["pathname", 40, "ptr", 0], ["file", 48, "i32", 0], ["filepos", 56, "n64", 0]];
}

/** For error reports. */
const $c = 'basebackup_server.c';

// Common information for all types of sink.
// Directory in which backup is to be stored.
// Currently open file (or 0 if nothing open).
// Current file position.
export const bbsink_server_ops: bbsink_ops = struct(bbsink_ops, { begin_backup: bbsink_forward_begin_backup, begin_archive: bbsink_server_begin_archive, archive_contents: bbsink_server_archive_contents, end_archive: bbsink_server_end_archive, begin_manifest: bbsink_server_begin_manifest, manifest_contents: bbsink_server_manifest_contents, end_manifest: bbsink_server_end_manifest, end_backup: bbsink_forward_end_backup, cleanup: bbsink_forward_cleanup });

/** Create a new 'server' bbsink. */
export function bbsink_server_new(next: bbsink, pathname: Ptr): bbsink {
  const sink: bbsink_server = new bbsink_server();
  sink.bbs_ops$[0] = bbsink_server_ops;
  sink.pathname = pathname;
  sink.bbs_next = next;
  // Replication permission is not sufficient in this case.
  StartTransactionCommand();
  if (!has_privs_of_role(GetUserId(), ROLE_PG_WRITE_SERVER_FILES)) {
    throw ereport(21, $c, 71, 'bbsink_server_new')(errcode(16797828), errmsg("permission denied to create backup stored on server"), errdetail("Only roles with privileges of the \"%s\" role may create a backup stored on the server.", "pg_write_server_files"));
  }
  CommitTransactionCommand();
  // It's not a good idea to store your backups in the same directory that
  // you're backing up. If we allowed a relative path here, that could
  // easily happen accidentally, so we don't. The user could still
  // accomplish the same thing by including the absolute path to $PGDATA in
  // the pathname, but that's likely an intentional bad decision rather than
  // an accident.
  if (pathname.$m.i8[pathname.$o] !== 47 /* \x2f */) {
    throw ereport(21, $c, 87, 'bbsink_server_new')(errcode(33579140), errmsg("relative path not allowed for backup stored on server"));
  }
  switch (pg_check_dir(pathname)) {
    case 0:
      // Does not exist, so create it using the same permissions we'd
      // use for a new subdirectory of the data directory itself.
      if (MakePGDirectory(pathname) < 0) {
        throw ereport(21, $c, 100, 'bbsink_server_new')(errcode_for_file_access(), errmsg("could not create directory \"%s\": %m", pathname));
      }
      break;
    case 1:
      // Exists, empty.
      break;
    case 2:
    case 3:
    case 4:
      // Exists, not empty.
      throw ereport(21, $c, 113, 'bbsink_server_new')(errcode(33686021), errmsg("directory \"%s\" exists but is not empty", pathname));
      break;
    default:
      // Access problem.
      throw ereport(21, $c, 121, 'bbsink_server_new')(errcode_for_file_access(), errmsg("could not access directory \"%s\": %m", pathname));
  }
  return sink;
}

/** Open the correct output file for this archive. */
export function bbsink_server_begin_archive(sink: bbsink, archive_name: Ptr): void {
  const mysink: bbsink_server = sink as any as bbsink_server;
  let filename: Ptr = null;
  filename = psprintf("%s/%s", mysink.pathname, archive_name);
  mysink.file = PathNameOpenFile(filename, O_CREAT | O_EXCL | O_WRONLY | PG_BINARY);
  if (mysink.file <= 0) {
    throw ereport(21, $c, 147, 'bbsink_server_begin_archive')(errcode_for_file_access(), errmsg("could not create file \"%s\": %m", filename));
  }
  pfree(filename);
  bbsink_forward_begin_archive(sink, archive_name);
}

/** Write the data to the output file. */
export function bbsink_server_archive_contents(sink: bbsink, len: number): void {
  const mysink: bbsink_server = sink as any as bbsink_server;
  let nbytes: number = 0;
  nbytes = FileWrite(mysink.file, mysink.bbs_buffer, len, mysink.filepos, WAIT_EVENT_BASEBACKUP_WRITE) | 0;
  if (nbytes !== len) {
    if (nbytes < 0) {
      throw ereport(21, $c, 171, 'bbsink_server_archive_contents')(errcode_for_file_access(), errmsg("could not write file \"%s\": %m", FilePathName(mysink.file)), errhint("Check free disk space."));
    }
    // short write: complain appropriately
    throw ereport(21, $c, 177, 'bbsink_server_archive_contents')(errcode(4293), errmsg("could not write file \"%s\": wrote only %d of %zu bytes at offset %lld", FilePathName(mysink.file), nbytes, len, mysink.filepos), errhint("Check free disk space."));
  }
  mysink.filepos += nbytes;
  bbsink_forward_archive_contents(sink, len);
}

/** fsync and close the current output file. */
export function bbsink_server_end_archive(sink: bbsink): void {
  const mysink: bbsink_server = sink as any as bbsink_server;
  // We intentionally don't use data_sync_elevel here, because the server
  // shouldn't PANIC just because we can't guarantee that the backup has
  // been written down to disk. Running recovery won't fix anything in this
  // case anyway.
  if (FileSync(mysink.file, WAIT_EVENT_BASEBACKUP_SYNC) < 0) {
    throw ereport(21, $c, 205, 'bbsink_server_end_archive')(errcode_for_file_access(), errmsg("could not fsync file \"%s\": %m", FilePathName(mysink.file)));
  }
  // We're done with this file now.
  FileClose(mysink.file);
  mysink.file = 0;
  mysink.filepos = 0;
  bbsink_forward_end_archive(sink);
}

/**
 * Open the output file to which we will write the manifest.
 *
 * Just like pg_basebackup, we write the manifest first under a temporary
 * name and then rename it into place after fsync. That way, if the manifest
 * is there and under the correct name, the user can be sure that the backup
 * completed.
 */
export function bbsink_server_begin_manifest(sink: bbsink): void {
  const mysink: bbsink_server = sink as any as bbsink_server;
  let tmp_filename: Ptr = null;
  tmp_filename = psprintf("%s/backup_manifest.tmp", mysink.pathname);
  mysink.file = PathNameOpenFile(tmp_filename, O_CREAT | O_EXCL | O_WRONLY | PG_BINARY);
  if (mysink.file <= 0) {
    throw ereport(21, $c, 240, 'bbsink_server_begin_manifest')(errcode_for_file_access(), errmsg("could not create file \"%s\": %m", tmp_filename));
  }
  pfree(tmp_filename);
  bbsink_forward_begin_manifest(sink);
}

/** Each chunk of manifest data is sent using a CopyData message. */
export function bbsink_server_manifest_contents(sink: bbsink, len: number): void {
  const mysink: bbsink_server = sink as any as bbsink_server;
  let nbytes: number = 0;
  nbytes = FileWrite(mysink.file, mysink.bbs_buffer, len, mysink.filepos, WAIT_EVENT_BASEBACKUP_WRITE) | 0;
  if (nbytes !== len) {
    if (nbytes < 0) {
      throw ereport(21, $c, 264, 'bbsink_server_manifest_contents')(errcode_for_file_access(), errmsg("could not write file \"%s\": %m", FilePathName(mysink.file)), errhint("Check free disk space."));
    }
    // short write: complain appropriately
    throw ereport(21, $c, 270, 'bbsink_server_manifest_contents')(errcode(4293), errmsg("could not write file \"%s\": wrote only %d of %zu bytes at offset %lld", FilePathName(mysink.file), nbytes, len, mysink.filepos), errhint("Check free disk space."));
  }
  mysink.filepos += nbytes;
  bbsink_forward_manifest_contents(sink, len);
}

/** fsync the backup manifest, close the file, and then rename it into place. */
export function bbsink_server_end_manifest(sink: bbsink): void {
  const mysink: bbsink_server = sink as any as bbsink_server;
  let tmp_filename: Ptr = null;
  let filename: Ptr = null;
  // We're done with this file now.
  FileClose(mysink.file);
  mysink.file = 0;
  // Rename it into place. This also fsyncs the temporary file, so we don't
  // need to do that here. We don't use data_sync_elevel here for the same
  // reasons as in bbsink_server_end_archive.
  tmp_filename = psprintf("%s/backup_manifest.tmp", mysink.pathname);
  filename = psprintf("%s/backup_manifest", mysink.pathname);
  durable_rename(tmp_filename, filename, ERROR);
  pfree(filename);
  pfree(tmp_filename);
  bbsink_forward_end_manifest(sink);
}
