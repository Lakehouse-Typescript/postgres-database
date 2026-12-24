// backup_manifest.c
//   code for generating and sending a backup manifest
//
// Portions Copyright (c) 2010-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/backup/backup_manifest.c
import { readTimeLineHistory } from '../access/transam/timeline.ts';
import { GetSystemIdentifier } from '../access/transam/xlog.ts';
import { BufFileClose, BufFileCreateTemp, BufFileReadExact, BufFileSeek, BufFileWrite } from '../storage/file/buffile.ts';
import { hex_encode } from '../utils/adt/encode.ts';
import { escape_json_with_len } from '../utils/adt/json.ts';
import { errcode_for_file_access, errmsg } from '../utils/error/elog.ts';
import { pg_verify_mbstr } from '../utils/mb/mbutils.ts';
import { pg_checksum_final, pg_checksum_type_name } from '../../common/checksum_helper.ts';
import { pg_cryptohash_create, pg_cryptohash_error, pg_cryptohash_final, pg_cryptohash_free, pg_cryptohash_init, pg_cryptohash_update } from '../../common/cryptohash.ts';
import { psprintf } from '../../common/psprintf.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString, enlargeStringInfo, initStringInfo } from '../../common/stringinfo.ts';
import { MANIFEST_OPTION_FORCE_ENCODE, MANIFEST_OPTION_NO, backup_manifest_info } from '../../include/backup/backup_manifest.ts';
import { bbsink_begin_manifest, bbsink_end_manifest, bbsink_manifest_contents } from '../../include/backup/basebackup_sink.inline.ts';
import { CHECKSUM_TYPE_NONE } from '../../include/common/checksum_helper.ts';
import { PG_SHA256 } from '../../include/common/cryptohash.ts';
import { PG_SHA256_DIGEST_STRING_LENGTH } from '../../include/common/sha2.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { PG_UTF8 } from '../../include/mb/pg_wchar.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { SEEK_SET } from '../../include/system.ts';
import { $, Layout, Ptr, Struct, elemAt, newBytes, shr64 } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { pg_gmtime } from '../../timezone/localtime.ts';
import { pg_strftime } from '../../timezone/strftime.ts';
import type { TimeLineHistoryEntry } from '../../include/access/timeline.ts';
import type { TimeLineID, XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { backup_manifest_option } from '../../include/backup/backup_manifest.ts';
import type { bbsink } from '../../include/backup/basebackup_sink.ts';
import type { pg_checksum_context, pg_checksum_type } from '../../include/common/checksum_helper.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { pg_time_t } from '../../include/pgtime.ts';
import type { Oid } from '../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'backup_manifest.c';

/**
 * Does the user want a backup manifest?
 *
 * It's simplest to always have a manifest_info object, so that we don't need
 * checks for NULL pointers in too many places. However, if the user doesn't
 * want a manifest, we set manifest->buffile to NULL.
 */
export function IsManifestEnabled(manifest: backup_manifest_info): boolean {
  return manifest.buffile !== null;
}

// Convenience macro for appending data to the backup manifest.

/**
 * Initialize state so that we can construct a backup manifest.
 *
 * NB: Although the checksum type for the data files is configurable, the
 * checksum for the manifest itself always uses SHA-256. See comments in
 * SendBackupManifest.
 */
export function InitializeBackupManifest(manifest: backup_manifest_info, want_manifest: backup_manifest_option, manifest_checksum_type: pg_checksum_type): void {
  manifest.$zero();
  manifest.checksum_type = manifest_checksum_type;
  if (want_manifest === MANIFEST_OPTION_NO) {
    manifest.buffile = null;
  } else {
    manifest.buffile = BufFileCreateTemp(false);
    manifest.manifest_ctx = pg_cryptohash_create(PG_SHA256);
    if (pg_cryptohash_init(manifest.manifest_ctx) < 0) {
      throw elog(21, $c, 71, 'InitializeBackupManifest')("failed to initialize checksum of backup manifest: %s", pg_cryptohash_error(manifest.manifest_ctx));
    }
  }
  manifest.manifest_size = 0n;
  manifest.force_encode = want_manifest === MANIFEST_OPTION_FORCE_ENCODE;
  manifest.first_file = true;
  manifest.still_checksumming = true;
  if (want_manifest !== MANIFEST_OPTION_NO) {
    const _manifest_s: Ptr = psprintf("{ \"PostgreSQL-Backup-Manifest-Version\": 2,\n\"System-Identifier\": %lu,\n\"Files\": [", GetSystemIdentifier());
    AppendStringToManifest(manifest, _manifest_s);
    pfree(_manifest_s);
  }
}

/** Free resources assigned to a backup manifest constructed. */
export function FreeBackupManifest(manifest: backup_manifest_info): void {
  pg_cryptohash_free(manifest.manifest_ctx);
  manifest.manifest_ctx = null;
}

/** Add an entry to the backup manifest for a file. */
export function AddFileToBackupManifest(manifest: backup_manifest_info, spcoid: Oid, pathname: Ptr, size: number, mtime_in: pg_time_t, checksum_ctx: pg_checksum_context): void {
  const mtime = [mtime_in];
  let pathlen: number = 0;
  if (!IsManifestEnabled(manifest)) {
    return;
  }
  // If this file is part of a tablespace, the pathname passed to this
  // function will be relative to the tar file that contains it. We want the
  // pathname relative to the data directory (ignoring the intermediate
  // symlink traversal).
  if (spcoid !== 0) {
    const pathbuf = newBytes(1024);
    pg_snprintf(pathbuf, 1024, "%s/%u/%s", "pg_tblspc", spcoid, pathname);
    pathname = pathbuf;
  }
  const buf = new StringInfoData();
  // Each file's entry needs to be separated from any entry that follows by
  // a comma, but there's no comma before the first one or after the last
  // one. To make that work, adding a file to the manifest starts by
  // terminating the most recently added line, with a comma if appropriate,
  // but does not terminate the line inserted for this file.
  initStringInfo(buf);
  if (manifest.first_file) {
    appendStringInfoChar(buf, 10 /* \xa */);
    manifest.first_file = false;
  } else {
    appendStringInfoString(buf, $(",\n"));
  }
  // Write the relative pathname to this file out to the manifest. The
  // manifest is always stored in UTF-8, so we have to encode paths that are
  // not valid in that encoding.
  pathlen = strlen(pathname) | 0;
  if (!manifest.force_encode && pg_verify_mbstr(PG_UTF8, pathname, pathlen, true)) {
    appendStringInfoString(buf, $("{ \"Path\": "));
    escape_json_with_len(buf, pathname, pathlen);
    appendStringInfoString(buf, $(", "));
  } else {
    appendStringInfoString(buf, $("{ \"Encoded-Path\": \""));
    enlargeStringInfo(buf, 2 * pathlen);
    buf.len = Number(BigInt.asIntN(32, BigInt.asUintN(64, BigInt.asUintN(64, BigInt(buf.len)) + hex_encode(pathname, pathlen, buf.data.$add(buf.len)))));
    appendStringInfoString(buf, $("\", "));
  }
  appendStringInfo(buf, "\"Size\": %zu, ", size);
  // Convert last modification time to a string and append it to the
  // manifest. Since it's not clear what time zone to use and since time
  // zone definitions can change, possibly causing confusion, use GMT
  // always.
  appendStringInfoString(buf, $("\"Last-Modified\": \""));
  enlargeStringInfo(buf, 128);
  buf.len = buf.len + pg_strftime(buf.data.$add(buf.len), 128, $("%Y-%m-%d %H:%M:%S %Z"), pg_gmtime(mtime)) | 0;
  appendStringInfoChar(buf, 34 /* '"' */);
  // Add checksum information.
  if (checksum_ctx.type !== CHECKSUM_TYPE_NONE) {
    let checksumlen: number = 0;
    const checksumbuf = newBytes(64);
    checksumlen = pg_checksum_final(checksum_ctx, checksumbuf);
    if (checksumlen < 0) {
      throw elog(21, $c, 186, 'AddFileToBackupManifest')("could not finalize checksum of file \"%s\"", pathname);
    }
    appendStringInfo(buf, ", \"Checksum-Algorithm\": \"%s\", \"Checksum\": \"", pg_checksum_type_name(checksum_ctx.type));
    enlargeStringInfo(buf, 2 * checksumlen);
    buf.len = Number(BigInt.asIntN(32, BigInt.asUintN(64, BigInt.asUintN(64, BigInt(buf.len)) + hex_encode(checksumbuf, checksumlen, buf.data.$add(buf.len)))));
    appendStringInfoChar(buf, 34 /* '"' */);
  }
  // Close out the object.
  appendStringInfoString(buf, $(" }"));
  // OK, add it to the manifest.
  AppendStringToManifest(manifest, buf.data);
  // Avoid leaking memory.
  pfree(buf.data);
}

/**
 * Add information about the WAL that will need to be replayed when restoring
 * this backup to the manifest.
 */
export function AddWALInfoToBackupManifest(manifest: backup_manifest_info, startptr: XLogRecPtr, starttli: TimeLineID, endptr: XLogRecPtr, endtli: TimeLineID): void {
  let timelines: List = null;
  let lc: ListCell = null;
  let first_wal_range: boolean = true;
  let found_start_timeline: boolean = false;
  if (!IsManifestEnabled(manifest)) {
    return;
  }
  // Terminate the list of files.
  AppendStringToManifest(manifest, $("\n],\n"));
  // Read the timeline history for the ending timeline.
  timelines = readTimeLineHistory(endtli);
  // Start a list of LSN ranges.
  AppendStringToManifest(manifest, $("\"WAL-Ranges\": [\n"));
  for (let lc__state = { l: timelines, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const entry: TimeLineHistoryEntry = lc.ptr_value;
    let tl_beginptr: XLogRecPtr = 0;
    // We only care about timelines that were active during the backup.
    // Skip any that ended before the backup started. (Note that if
    // entry->end is InvalidXLogRecPtr, it means that the timeline has not
    // yet ended.)
    if (entry.end !== 0 && entry.end < startptr) {
      continue;
    }
    // Because the timeline history file lists newer timelines before
    // older ones, the first timeline we encounter that is new enough to
    // matter ought to match the ending timeline of the backup.
    if (first_wal_range && endtli !== entry.tli) {
      throw ereport(21, $c, 254, 'AddWALInfoToBackupManifest')(errmsg("expected end timeline %u but found timeline %u", endtli, entry.tli));
    }
    // If this timeline entry matches with the timeline on which the
    // backup started, WAL needs to be checked from the start LSN of the
    // backup.  If this entry refers to a newer timeline, WAL needs to be
    // checked since the beginning of this timeline, so use the LSN where
    // the timeline began.
    if (starttli === entry.tli) {
      tl_beginptr = startptr;
    } else {
      tl_beginptr = entry.begin;
      // If we reach a TLI that has no valid beginning LSN, there can't
      // be any more timelines in the history after this point, so we'd
      // better have arrived at the expected starting TLI. If not,
      // something's gone horribly wrong.
      if (entry.begin === 0) {
        throw ereport(21, $c, 278, 'AddWALInfoToBackupManifest')(errmsg("expected start timeline %u but found timeline %u", starttli, entry.tli));
      }
    }
    {
      const _manifest_s: Ptr = psprintf("%s{ \"Timeline\": %u, \"Start-LSN\": \"%X/%08X\", \"End-LSN\": \"%X/%08X\" }", first_wal_range ? $("") : $(",\n"), entry.tli, shr64(tl_beginptr, 32) >>> 0, tl_beginptr >>> 0, shr64(endptr, 32) >>> 0, endptr >>> 0);
      AppendStringToManifest(manifest, _manifest_s);
      pfree(_manifest_s);
    }
    if (starttli === entry.tli) {
      found_start_timeline = true;
      break;
    }
    endptr = entry.begin;
    first_wal_range = false;
  }
  // The last entry in the timeline history for the ending timeline should
  // be the ending timeline itself. Verify that this is what we observed.
  if (!found_start_timeline) {
    throw ereport(21, $c, 305, 'AddWALInfoToBackupManifest')(errmsg("start timeline %u not found in history of timeline %u", starttli, endtli));
  }
  // Terminate the list of WAL ranges.
  AppendStringToManifest(manifest, $("\n],\n"));
}

/** Finalize the backup manifest, and send it to the client. */
export function SendBackupManifest(manifest: backup_manifest_info, sink: bbsink): void {
  let manifest_bytes_done: number = 0;
  if (!IsManifestEnabled(manifest)) {
    return;
  }
  // Append manifest checksum, so that the problems with the manifest itself
  // can be detected.
  //
  // We always use SHA-256 for this, regardless of what algorithm is chosen
  // for checksumming the files.  If we ever want to make the checksum
  // algorithm used for the manifest file variable, the client will need a
  // way to figure out which algorithm to use as close to the beginning of
  // the manifest file as possible, to avoid having to read the whole thing
  // twice.
  manifest.still_checksumming = false;
  const checksumbuf = newBytes(32);
  if (pg_cryptohash_final(manifest.manifest_ctx, checksumbuf, 32) < 0) {
    throw elog(21, $c, 340, 'SendBackupManifest')("failed to finalize checksum of backup manifest: %s", pg_cryptohash_error(manifest.manifest_ctx));
  }
  AppendStringToManifest(manifest, $("\"Manifest-Checksum\": \""));
  const checksumstringbuf = newBytes(65);
  hex_encode(checksumbuf, 32, checksumstringbuf);
  checksumstringbuf.$m.i8[checksumstringbuf.$o + (PG_SHA256_DIGEST_STRING_LENGTH - 1)] = 0 /* \x0 */;
  AppendStringToManifest(manifest, checksumstringbuf);
  AppendStringToManifest(manifest, $("\"}\n"));
  // We've written all the data to the manifest file.  Rewind the file so
  // that we can read it all back.
  if (BufFileSeek(manifest.buffile, 0, 0, SEEK_SET)) {
    throw ereport(21, $c, 355, 'SendBackupManifest')(errcode_for_file_access(), errmsg("could not rewind temporary file"));
  }
  // Send the backup manifest.
  bbsink_begin_manifest(sink);
  while (BigInt(manifest_bytes_done) < manifest.manifest_size) {
    let bytes_to_read: number = 0;
    bytes_to_read = Number(BigInt(sink.bbs_buffer_length) < BigInt.asUintN(64, manifest.manifest_size - BigInt(manifest_bytes_done)) ? BigInt(sink.bbs_buffer_length) : BigInt.asUintN(64, manifest.manifest_size - BigInt(manifest_bytes_done)));
    BufFileReadExact(manifest.buffile, sink.bbs_buffer, bytes_to_read);
    bbsink_manifest_contents(sink, bytes_to_read);
    manifest_bytes_done += bytes_to_read;
  }
  bbsink_end_manifest(sink);
  // Release resources
  BufFileClose(manifest.buffile);
}

/** Append a cstring to the manifest. */
export function AppendStringToManifest(manifest: backup_manifest_info, s: Ptr): void {
  const len: number = strlen(s) | 0;
  if (manifest.still_checksumming) {
    if (pg_cryptohash_update(manifest.manifest_ctx, s, len) < 0) {
      throw elog(21, $c, 392, 'AppendStringToManifest')("failed to update checksum of backup manifest: %s", pg_cryptohash_error(manifest.manifest_ctx));
    }
  }
  BufFileWrite(manifest.buffile, s, len);
  manifest.manifest_size = BigInt.asUintN(64, manifest.manifest_size + BigInt.asUintN(64, BigInt(len)));
}
