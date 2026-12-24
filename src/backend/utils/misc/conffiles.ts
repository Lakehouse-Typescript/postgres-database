// conffiles.c
//
// Utilities related to the handling of configuration files.
//
// This file contains some generic tools to work on configuration files
// used by PostgreSQL, be they related to GUCs or authentication.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/misc/conffiles.c
import { AllocateDir, FreeDir, ReadDir } from '../../storage/file/fd.ts';
import { errcode, errcode_for_file_access, errmsg } from '../error/elog.ts';
import { DataDir } from '../init/globals.ts';
import { pstrdup } from '../mmgr/mcxt.ts';
import { get_dirent_type } from '../../../common/file_utils.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { PGFILETYPE_DIR, PGFILETYPE_ERROR } from '../../../include/common/file_utils.ts';
import { canonicalize_path, get_parent_directory, join_path_components } from '../../../port/path.ts';
import { $, Arr, Ptr, newArray, newBytes, reallocArr } from '../../../runtime/c.ts';
import { ereport } from '../../../runtime/error.ts';
import { strcmp, strlcpy, strlen, strspn } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_qsort, pg_qsort_strcmp } from '../../../runtime/sort.ts';
import type { PGFileType } from '../../../include/common/file_utils.ts';
import type { DIR, dirent } from '../../../include/system.ts';

/** For error reports. */
const $c = 'conffiles.c';

/**
 * AbsoluteConfigLocation
 *
 * Given a configuration file or directory location that may be a relative
 * path, return an absolute one.  We consider the location to be relative to
 * the directory holding the calling file, or to DataDir if no calling file.
 */
export function AbsoluteConfigLocation(location: Ptr, calling_file: Ptr): Ptr {
  if (location.$m.i8[location.$o] === 47 /* \x2f */) {
    return pstrdup(location);
  } else {
    const abs_path = newBytes(1024);
    if (calling_file !== null) {
      strlcpy(abs_path, calling_file, 1024);
      get_parent_directory(abs_path);
      join_path_components(abs_path, abs_path, location);
      canonicalize_path(abs_path);
    } else {
      join_path_components(abs_path, DataDir, location);
      canonicalize_path(abs_path);
    }
    return pstrdup(abs_path);
  }
}

/**
 * GetConfFilesInDir
 *
 * Returns the list of config files located in a directory, in alphabetical
 * order.  On error, returns NULL with details about the error stored in
 * "err_msg".
 */
export function GetConfFilesInDir(includedir: Ptr, calling_file: Ptr, elevel: number, num_filenames: Arr<number>, err_msg: Arr<Ptr>): Arr<Ptr> {
  let directory: Ptr = null;
  let d: DIR = null;
  let de: dirent = null;
  let filenames: Arr<Ptr> = null;
  let size_filenames: number = 0;
  cleanup: {
    filenames = null;
    // Reject directory name that is all-blank (including empty), as that
    // leads to confusion --- we'd read the containing directory, typically
    // resulting in recursive inclusion of the same file(s).
    if (strspn(includedir, $(" \t\r\n")) === strlen(includedir)) {
      ereport(elevel, $c, 86, 'GetConfFilesInDir')?.(errcode(50856066), errmsg("empty configuration directory name: \"%s\"", includedir));
      err_msg[0] = $("empty configuration directory name");
      return null;
    }
    directory = AbsoluteConfigLocation(includedir, calling_file);
    d = AllocateDir(directory);
    if (d === null) {
      ereport(elevel, $c, 98, 'GetConfFilesInDir')?.(errcode_for_file_access(), errmsg("could not open configuration directory \"%s\": %m", directory));
      err_msg[0] = psprintf("could not open directory \"%s\"", directory);
      break cleanup;
    }
    // Read the directory and put the filenames in an array, so we can sort
    // them prior to caller processing the contents.
    size_filenames = 32;
    filenames = newArray(size_filenames, null);
    num_filenames[0] = 0;
    while ((de = ReadDir(d, directory)) !== null) {
      let de_type: PGFileType = 0;
      // Only parse files with names ending in ".conf".  Explicitly reject
      // files starting with ".".  This excludes things like "." and "..",
      // as well as typical hidden files, backup files, and editor debris.
      if (strlen(de.d_name) < 6) {
        continue;
      }
      if (de.d_name.$i8(0) === 46 /* '.' */) {
        continue;
      }
      if (strcmp(de.d_name.$add(strlen(de.d_name) + -5), $(".conf")) !== 0) {
        continue;
      }
      const filename = newBytes(1024);
      join_path_components(filename, directory, de.d_name);
      canonicalize_path(filename);
      de_type = get_dirent_type(filename, de, true, elevel);
      if (de_type === PGFILETYPE_ERROR) {
        err_msg[0] = psprintf("could not stat file \"%s\"", filename);
        pfree(filenames);
        filenames = null;
        break cleanup;
      } else if (de_type !== PGFILETYPE_DIR) {
        // Add file to array, increasing its size in blocks of 32
        if (num_filenames[0] >= size_filenames) {
          size_filenames += 32;
          filenames = reallocArr(filenames, "ptr", size_filenames * 8);
        }
        filenames[num_filenames[0]] = pstrdup(filename);
        num_filenames[0]++;
      }
    }
    // Sort the files by name before leaving
    if (num_filenames[0] > 0) {
      pg_qsort(filenames, num_filenames[0], 8, pg_qsort_strcmp);
    }
  }
  if (d) {
    FreeDir(d);
  }
  pfree(directory);
  return filenames;
}
