// genfile.c
//   Functions for direct access to files
//
//
// Copyright (c) 2004-2026, PostgreSQL Global Development Group
//
// Author: Andreas Pflug <pgadmin@pse-consulting.de>
//
// IDENTIFICATION
//   src/backend/utils/adt/genfile.c
import { heap_form_tuple } from '../../access/common/heaptuple.ts';
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitEntry } from '../../access/common/tupdesc.ts';
import { BlessTupleDesc } from '../../executor/execTuples.ts';
import { Log_directory } from '../../postmaster/syslogger.ts';
import { SearchNamedReplicationSlot } from '../../replication/slot.ts';
import { AllocateDir, AllocateFile, FreeDir, FreeFile, ReadDir, TempTablespacePath } from '../../storage/file/fd.ts';
import { has_privs_of_role } from './acl.ts';
import { time_t_to_timestamptz } from './timestamp.ts';
import { cstring_to_text, text_to_cstring } from './varlena.ts';
import { SearchSysCacheExists } from '../cache/syscache.ts';
import { errcode, errcode_for_file_access, errmsg } from '../error/elog.ts';
import { pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { InitMaterializedSRF } from '../fmgr/funcapi.ts';
import { DataDir } from '../init/globals.ts';
import { GetUserId } from '../init/miscinit.ts';
import { pg_verifymbstr } from '../mb/mbutils.ts';
import { tuplestore_putvalues } from '../sort/tuplestore.ts';
import { enlargeStringInfo, initStringInfo } from '../../../common/stringinfo.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { ROLE_PG_READ_SERVER_FILES } from '../../../include/catalog/pg_authid_d.ts';
import { DEFAULTTABLESPACE_OID } from '../../../include/catalog/pg_tablespace_d.ts';
import { BOOLOID, INT8OID, TIMESTAMPTZOID } from '../../../include/catalog/pg_type_d.ts';
import { TABLESPACEOID } from '../../../include/catalog/syscache_ids.ts';
import { MAT_SRF_USE_EXPECTED_DESC } from '../../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../../include/funcapi.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { ENOENT, SEEK_END, SEEK_SET, stat_ } from '../../../include/system.ts';
import { MaxAllocSize } from '../../../include/utils/memutils.ts';
import { TimestampTzGetDatum } from '../../../include/utils/timestamp.inline.ts';
import { canonicalize_path, path_is_prefix_of_path, path_is_relative_and_below_cwd } from '../../../port/path.ts';
import { $, Arr, Datum, Ptr, fillAs, newArray, newBytes } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetInt64, DatumGetObjectId, DatumGetPointer, Int64GetDatum, ObjectIdGetDatum, SET_VARSIZE, VARDATA, VARSIZE } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import { stat } from '../../../runtime/io.ts';
import { errno, strcmp } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { feof, ferror, fread, fseeko } from '../../../runtime/stdio.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { DIR, dirent } from '../../../include/system.ts';
import type { FILE } from '../../../runtime/stdio.ts';

export const MIN_READ_SIZE = 4096;

/** For error reports. */
const $c = 'genfile.c';

/**
 * Convert a "text" filename argument to C string, and check it's allowable.
 *
 * Filename may be absolute or relative to the DataDir, but we only allow
 * absolute paths that match DataDir or Log_directory.
 *
 * This does a privilege check against the 'pg_read_server_files' role, so
 * this function is really only appropriate for callers who are only checking
 * 'read' access.  Do not use this function if you are looking for a check
 * for 'write' or 'program' access without updating it to access the type
 * of check as an argument and checking the appropriate role membership.
 */
export function convert_and_check_filename(arg: Ptr): Ptr {
  let filename: Ptr = null;
  filename = text_to_cstring(arg);
  canonicalize_path(filename); // filename can change length here
  // Roles with privileges of the 'pg_read_server_files' role are allowed to
  // access any files on the server as the PG user, so no need to do any
  // further checks here.
  if (has_privs_of_role(GetUserId(), ROLE_PG_READ_SERVER_FILES)) {
    return filename;
  }
  // User isn't a member of the pg_read_server_files role, so check if it's
  // allowable
  if (filename.$m.i8[filename.$o] === 47 /* \x2f */) {
    // Allow absolute paths if within DataDir or Log_directory, even
    // though Log_directory might be outside DataDir.
    if (!path_is_prefix_of_path(DataDir, filename) && (Log_directory.$m.i8[Log_directory.$o] !== 47 /* \x2f */ || !path_is_prefix_of_path(Log_directory, filename))) {
      throw ereport(21, $c, 82, 'convert_and_check_filename')(errcode(16797828), errmsg("absolute path not allowed"));
    }
  } else if (!path_is_relative_and_below_cwd(filename)) {
    throw ereport(21, $c, 87, 'convert_and_check_filename')(errcode(16797828), errmsg("path must be in or below the data directory"));
  }
  return filename;
}

/**
 * Read a section of a file, returning it as bytea
 *
 * Caller is responsible for all permissions checking.
 *
 * We read the whole of the file when bytes_to_read is negative.
 */
export function read_binary_file(filename: Ptr, seek_offset: bigint, bytes_to_read: bigint, missing_ok: boolean): Ptr {
  let buf: Ptr = null;
  let nbytes: number = 0;
  let file: FILE = null;
  // clamp request size to what we can actually deliver
  if (bytes_to_read > 1073741819n) {
    throw ereport(21, $c, 112, 'read_binary_file')(errcode(50856066), errmsg("requested length too large"));
  }
  if ((file = AllocateFile(filename, $("r"))) === null) {
    if (missing_ok && errno === ENOENT) {
      return null;
    } else {
      throw ereport(21, $c, 121, 'read_binary_file')(errcode_for_file_access(), errmsg("could not open file \"%s\" for reading: %m", filename));
    }
  }
  if (fseeko(file, Number(seek_offset), seek_offset >= 0n ? SEEK_SET : SEEK_END) !== 0) {
    throw ereport(21, $c, 129, 'read_binary_file')(errcode_for_file_access(), errmsg("could not seek in file \"%s\": %m", filename));
  }
  if (bytes_to_read >= 0n) {
    // If passed explicit read size just do it
    buf = palloc(Number(bytes_to_read) + VARHDRSZ);
    nbytes = fread(VARDATA(buf), 1, Number(bytes_to_read), file);
  } else {
    // Negative read size, read rest of file
    const sbuf = new StringInfoData();
    initStringInfo(sbuf);
    // Leave room in the buffer for the varlena length word
    sbuf.len += VARHDRSZ;
    while (!(feof(file) !== 0 || ferror(file) !== 0)) {
      let rbytes: number = 0;
      // Minimum amount to read at a time
      // If not at end of file, and sbuf.len is equal to MaxAllocSize -
      // 1, then either the file is too large, or there is nothing left
      // to read. Attempt to read one more byte to see if the end of
      // file has been reached. If not, the file is too large; we'd
      // rather give the error message for that ourselves.
      if (sbuf.len === MaxAllocSize - 1) {
        const rbuf = newBytes(1);
        if (fread(rbuf, 1, 1, file) !== 0 || feof(file) === 0) {
          throw ereport(21, $c, 169, 'read_binary_file')(errcode(261), errmsg("file length too large"));
        } else {
          break;
        }
      }
      // OK, ensure that we can read at least MIN_READ_SIZE
      enlargeStringInfo(sbuf, MIN_READ_SIZE);
      // stringinfo.c likes to allocate in powers of 2, so it's likely
      // that much more space is available than we asked for.  Use all
      // of it, rather than making more fread calls than necessary.
      rbytes = fread(sbuf.data.$add(sbuf.len), 1, sbuf.maxlen - sbuf.len - 1, file);
      sbuf.len = sbuf.len + rbytes | 0;
      nbytes += rbytes;
    }
    // Now we can commandeer the stringinfo's buffer as the result
    buf = sbuf.data;
  }
  if (ferror(file)) {
    throw ereport(21, $c, 195, 'read_binary_file')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", filename));
  }
  SET_VARSIZE(buf, nbytes + VARHDRSZ);
  FreeFile(file);
  return buf;
}

/**
 * Similar to read_binary_file, but we verify that the contents are valid
 * in the database encoding.
 */
export function read_text_file(filename: Ptr, seek_offset: bigint, bytes_to_read: bigint, missing_ok: boolean): Ptr {
  let buf: Ptr = null;
  buf = read_binary_file(filename, seek_offset, bytes_to_read, missing_ok);
  if (buf !== null) {
    // Make sure the input is valid
    pg_verifymbstr(VARDATA(buf), VARSIZE(buf) - VARHDRSZ | 0, false);
    // OK, we can cast it to text safely
    return buf;
  } else {
    return null;
  }
}

/**
 * Read a section of a file, returning it as text
 *
 * No superuser check done here- instead privileges are handled by the
 * GRANT system.
 *
 * If read_to_eof is true, bytes_to_read must be -1, otherwise negative values
 * are not allowed for bytes_to_read.
 */
export function pg_read_file_common(filename_t: Ptr, seek_offset: bigint, bytes_to_read: bigint, read_to_eof: boolean, missing_ok: boolean): Ptr {
  if (read_to_eof) {
  } else if (bytes_to_read < 0n) {
    throw ereport(21, $c, 246, 'pg_read_file_common')(errcode(50856066), errmsg("requested length cannot be negative"));
  }
  return read_text_file(convert_and_check_filename(filename_t), seek_offset, bytes_to_read, missing_ok);
}

/**
 * Read a section of a file, returning it as bytea
 *
 * Parameters are interpreted the same as pg_read_file_common().
 */
export function pg_read_binary_file_common(filename_t: Ptr, seek_offset: bigint, bytes_to_read: bigint, read_to_eof: boolean, missing_ok: boolean): Ptr {
  if (read_to_eof) {
  } else if (bytes_to_read < 0n) {
    throw ereport(21, $c, 267, 'pg_read_binary_file_common')(errcode(50856066), errmsg("requested length cannot be negative"));
  }
  return read_binary_file(convert_and_check_filename(filename_t), seek_offset, bytes_to_read, missing_ok);
}

/**
 * Wrapper functions for the variants of SQL functions pg_read_file() and
 * pg_read_binary_file().
 *
 * These are necessary to pass the sanity check in opr_sanity, which checks
 * that all built-in functions that share the implementing C function take
 * the same number of arguments.
 */
export function pg_read_file_off_len(fcinfo: FunctionCallInfoBaseData): Datum {
  const filename_t: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const seek_offset: bigint = DatumGetInt64(fcinfo.args[1].value);
  const bytes_to_read: bigint = DatumGetInt64(fcinfo.args[2].value);
  let ret: Ptr = null;
  ret = pg_read_file_common(filename_t, seek_offset, bytes_to_read, false, false);
  if (ret === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return ret ?? 0;
}

export function pg_read_file_off_len_missing(fcinfo: FunctionCallInfoBaseData): Datum {
  const filename_t: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const seek_offset: bigint = DatumGetInt64(fcinfo.args[1].value);
  const bytes_to_read: bigint = DatumGetInt64(fcinfo.args[2].value);
  const missing_ok: boolean = DatumGetBool(fcinfo.args[3].value);
  let ret: Ptr = null;
  ret = pg_read_file_common(filename_t, seek_offset, bytes_to_read, false, missing_ok);
  if (ret === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return ret ?? 0;
}

export function pg_read_file_all(fcinfo: FunctionCallInfoBaseData): Datum {
  const filename_t: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let ret: Ptr = null;
  ret = pg_read_file_common(filename_t, 0n, -1n, true, false);
  if (ret === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return ret ?? 0;
}

export function pg_read_file_all_missing(fcinfo: FunctionCallInfoBaseData): Datum {
  const filename_t: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const missing_ok: boolean = DatumGetBool(fcinfo.args[1].value);
  let ret: Ptr = null;
  ret = pg_read_file_common(filename_t, 0n, -1n, true, missing_ok);
  if (ret === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return ret ?? 0;
}

export function pg_read_binary_file_off_len(fcinfo: FunctionCallInfoBaseData): Datum {
  const filename_t: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const seek_offset: bigint = DatumGetInt64(fcinfo.args[1].value);
  const bytes_to_read: bigint = DatumGetInt64(fcinfo.args[2].value);
  let ret: Ptr = null;
  ret = pg_read_binary_file_common(filename_t, seek_offset, bytes_to_read, false, false);
  if (ret === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return ret ?? 0;
}

export function pg_read_binary_file_off_len_missing(fcinfo: FunctionCallInfoBaseData): Datum {
  const filename_t: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const seek_offset: bigint = DatumGetInt64(fcinfo.args[1].value);
  const bytes_to_read: bigint = DatumGetInt64(fcinfo.args[2].value);
  const missing_ok: boolean = DatumGetBool(fcinfo.args[3].value);
  let ret: Ptr = null;
  ret = pg_read_binary_file_common(filename_t, seek_offset, bytes_to_read, false, missing_ok);
  if (ret === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return ret ?? 0;
}

export function pg_read_binary_file_all(fcinfo: FunctionCallInfoBaseData): Datum {
  const filename_t: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let ret: Ptr = null;
  ret = pg_read_binary_file_common(filename_t, 0n, -1n, true, false);
  if (ret === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return ret ?? 0;
}

export function pg_read_binary_file_all_missing(fcinfo: FunctionCallInfoBaseData): Datum {
  const filename_t: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const missing_ok: boolean = DatumGetBool(fcinfo.args[1].value);
  let ret: Ptr = null;
  ret = pg_read_binary_file_common(filename_t, 0n, -1n, true, missing_ok);
  if (ret === null) {
    fcinfo.isnull = true;
    return 0;
  }
  return ret ?? 0;
}

/** stat a file */
export function pg_stat_file(fcinfo: FunctionCallInfoBaseData): Datum {
  const filename_t: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let filename: Ptr = null;
  let tuple: HeapTupleData = null;
  let tupdesc: TupleDescData = null;
  let missing_ok: boolean = false;
  // check the optional argument
  if (fcinfo.nargs === 2) {
    missing_ok = DatumGetBool(fcinfo.args[1].value);
  }
  filename = convert_and_check_filename(filename_t);
  const fst = new stat_();
  if (stat(filename, fst) < 0) {
    if (missing_ok && errno === ENOENT) {
      fcinfo.isnull = true;
      return 0;
    } else {
      throw ereport(21, $c, 435, 'pg_stat_file')(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", filename));
    }
  }
  // This record type had better match the output parameters declared for me
  // in pg_proc.h.
  tupdesc = CreateTemplateTupleDesc(6);
  TupleDescInitEntry(tupdesc, 1, $("size"), INT8OID, -1, 0);
  TupleDescInitEntry(tupdesc, 2, $("access"), TIMESTAMPTZOID, -1, 0);
  TupleDescInitEntry(tupdesc, 3, $("modification"), TIMESTAMPTZOID, -1, 0);
  TupleDescInitEntry(tupdesc, 4, $("change"), TIMESTAMPTZOID, -1, 0);
  TupleDescInitEntry(tupdesc, 5, $("creation"), TIMESTAMPTZOID, -1, 0);
  TupleDescInitEntry(tupdesc, 6, $("isdir"), BOOLOID, -1, 0);
  TupleDescFinalize(tupdesc);
  BlessTupleDesc(tupdesc);
  const isnull = newArray(6, false);
  fillAs(isnull, "bool", 0, 6);
  const values = newArray<Datum>(6, 0);
  values[0] = Int64GetDatum(BigInt(fst.st_size));
  values[1] = TimestampTzGetDatum(time_t_to_timestamptz(fst.st_atim.tv_sec));
  values[2] = TimestampTzGetDatum(time_t_to_timestamptz(fst.st_mtim.tv_sec));
  // Unix has file status change time, while Win32 has creation time
  values[3] = TimestampTzGetDatum(time_t_to_timestamptz(fst.st_ctim.tv_sec));
  isnull[4] = true;
  values[5] = BoolGetDatum((fst.st_mode & 61440) === 16384);
  tuple = heap_form_tuple(tupdesc, values, isnull);
  pfree(filename);
  return HeapTupleGetDatum(tuple);
}

/**
 * stat a file (1 argument version)
 *
 * note: this wrapper is necessary to pass the sanity check in opr_sanity,
 * which checks that all built-in functions that share the implementing C
 * function take the same number of arguments
 */
export function pg_stat_file_1arg(fcinfo: FunctionCallInfoBaseData): Datum {
  return pg_stat_file(fcinfo);
}

/** List a directory (returns the filenames only) */
export function pg_ls_dir(fcinfo: FunctionCallInfoBaseData): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let location: Ptr = null;
  let missing_ok: boolean = false;
  let include_dot_dirs: boolean = false;
  let dirdesc: DIR = null;
  let de: dirent = null;
  location = convert_and_check_filename(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  // check the optional arguments
  if (fcinfo.nargs === 3) {
    if (!fcinfo.args[1].isnull) {
      missing_ok = DatumGetBool(fcinfo.args[1].value);
    }
    if (!fcinfo.args[2].isnull) {
      include_dot_dirs = DatumGetBool(fcinfo.args[2].value);
    }
  }
  InitMaterializedSRF(fcinfo, MAT_SRF_USE_EXPECTED_DESC);
  dirdesc = AllocateDir(location);
  if (dirdesc === null) {
    // Return empty tuplestore if appropriate
    if (missing_ok && errno === ENOENT) {
      return 0;
    }
    // Otherwise, we can let ReadDir() throw the error
  }
  while ((de = ReadDir(dirdesc, location)) !== null) {
    if (!include_dot_dirs && (strcmp(de.d_name, $(".")) === 0 || strcmp(de.d_name, $("..")) === 0)) {
      continue;
    }
    const values = newArray<Datum>(1, 0);
    values[0] = cstring_to_text(de.d_name) ?? 0;
    const nulls = newArray(1, false);
    nulls[0] = false;
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  FreeDir(dirdesc);
  return 0;
}

/**
 * List a directory (1 argument version)
 *
 * note: this wrapper is necessary to pass the sanity check in opr_sanity,
 * which checks that all built-in functions that share the implementing C
 * function take the same number of arguments.
 */
export function pg_ls_dir_1arg(fcinfo: FunctionCallInfoBaseData): Datum {
  return pg_ls_dir(fcinfo);
}

/**
 * Generic function to return a directory listing of files.
 *
 * If the directory isn't there, silently return an empty set if missing_ok.
 * Other unreadable-directory cases throw an error.
 */
export function pg_ls_dir_files(fcinfo: FunctionCallInfoBaseData, dir: Ptr, missing_ok: boolean): Datum {
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let dirdesc: DIR = null;
  let de: dirent = null;
  InitMaterializedSRF(fcinfo, 0);
  // Now walk the directory.  Note that we must do this within a single SRF
  // call, not leave the directory open across multiple calls, since we
  // can't count on the SRF being run to completion.
  dirdesc = AllocateDir(dir);
  if (dirdesc === null) {
    // Return empty tuplestore if appropriate
    if (missing_ok && errno === ENOENT) {
      return 0;
    }
    // Otherwise, we can let ReadDir() throw the error
  }
  while ((de = ReadDir(dirdesc, dir)) !== null) {
    // Skip hidden files
    if (de.d_name.$i8(0) === 46 /* '.' */) {
      continue;
    }
    const path = newBytes(2048);
    // Get the file info
    pg_snprintf(path, 2048, "%s/%s", dir, de.d_name);
    const attrib = new stat_();
    if (stat(path, attrib) < 0) {
      // Ignore concurrently-deleted files, else complain
      if (errno === ENOENT) {
        continue;
      }
      throw ereport(21, $c, 611, 'pg_ls_dir_files')(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", path));
    }
    // Ignore anything but regular files
    if (!((attrib.st_mode & 61440) === 32768)) {
      continue;
    }
    const values = newArray<Datum>(3, 0);
    values[0] = cstring_to_text(de.d_name) ?? 0;
    values[1] = Int64GetDatum(BigInt(attrib.st_size));
    values[2] = TimestampTzGetDatum(time_t_to_timestamptz(attrib.st_mtim.tv_sec));
    const nulls = newArray(3, false);
    fillAs(nulls, "bool", 0, 3);
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  FreeDir(dirdesc);
  return 0;
}

/** Function to return the list of files in the log directory */
export function pg_ls_logdir(fcinfo: FunctionCallInfoBaseData): Datum {
  return pg_ls_dir_files(fcinfo, Log_directory, false);
}

/** Function to return the list of files in the WAL directory */
export function pg_ls_waldir(fcinfo: FunctionCallInfoBaseData): Datum {
  return pg_ls_dir_files(fcinfo, $("pg_wal"), false);
}

/** Generic function to return the list of files in pgsql_tmp */
export function pg_ls_tmpdir(fcinfo: FunctionCallInfoBaseData, tblspc: Oid): Datum {
  if (!SearchSysCacheExists(TABLESPACEOID, ObjectIdGetDatum(tblspc), 0, 0, 0)) {
    throw ereport(21, $c, 655, 'pg_ls_tmpdir')(errcode(67137668), errmsg("tablespace with OID %u does not exist", tblspc));
  }
  const path = newBytes(1024);
  TempTablespacePath(path, tblspc);
  return pg_ls_dir_files(fcinfo, path, true);
}

/**
 * Function to return the list of temporary files in the pg_default tablespace's
 * pgsql_tmp directory
 */
export function pg_ls_tmpdir_noargs(fcinfo: FunctionCallInfoBaseData): Datum {
  return pg_ls_tmpdir(fcinfo, DEFAULTTABLESPACE_OID);
}

/**
 * Function to return the list of temporary files in the specified tablespace's
 * pgsql_tmp directory
 */
export function pg_ls_tmpdir_1arg(fcinfo: FunctionCallInfoBaseData): Datum {
  return pg_ls_tmpdir(fcinfo, DatumGetObjectId(fcinfo.args[0].value));
}

/** Function to return the list of files in the WAL archive status directory. */
export function pg_ls_archive_statusdir(fcinfo: FunctionCallInfoBaseData): Datum {
  return pg_ls_dir_files(fcinfo, $("pg_wal/archive_status"), true);
}

/** Function to return the list of files in the WAL summaries directory. */
export function pg_ls_summariesdir(fcinfo: FunctionCallInfoBaseData): Datum {
  return pg_ls_dir_files(fcinfo, $("pg_wal/summaries"), true);
}

/**
 * Function to return the list of files in the PG_LOGICAL_SNAPSHOTS_DIR
 * directory.
 */
export function pg_ls_logicalsnapdir(fcinfo: FunctionCallInfoBaseData): Datum {
  return pg_ls_dir_files(fcinfo, $("pg_logical/snapshots"), false);
}

/**
 * Function to return the list of files in the PG_LOGICAL_MAPPINGS_DIR
 * directory.
 */
export function pg_ls_logicalmapdir(fcinfo: FunctionCallInfoBaseData): Datum {
  return pg_ls_dir_files(fcinfo, $("pg_logical/mappings"), false);
}

/**
 * Function to return the list of files in the PG_REPLSLOT_DIR/<slot_name>
 * directory.
 */
export function pg_ls_replslotdir(fcinfo: FunctionCallInfoBaseData): Datum {
  let slotname_t: Ptr = null;
  let slotname: Ptr = null;
  slotname_t = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  slotname = text_to_cstring(slotname_t);
  if (SearchNamedReplicationSlot(slotname, true) === null) {
    throw ereport(21, $c, 738, 'pg_ls_replslotdir')(errcode(67137668), errmsg("replication slot \"%s\" does not exist", slotname));
  }
  const path = newBytes(1024);
  pg_snprintf(path, 1024, "%s/%s", "pg_replslot", slotname);
  return pg_ls_dir_files(fcinfo, path, false);
}
