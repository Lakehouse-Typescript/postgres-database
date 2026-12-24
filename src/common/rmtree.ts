// rmtree.c
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/common/rmtree.c
import { AllocateDir, FreeDir } from '../backend/storage/file/fd.ts';
import { pstrdup } from '../backend/utils/mmgr/mcxt.ts';
import { get_dirent_type } from './file_utils.ts';
import { PGFILETYPE_DIR, PGFILETYPE_ERROR } from '../include/common/file_utils.ts';
import { ENOENT } from '../include/system.ts';
import { $, Arr, Ptr, newArray, newBytes, reallocArr } from '../runtime/c.ts';
import { elog } from '../runtime/error.ts';
import { readdir, rmdir, unlink } from '../runtime/io.ts';
import { errno, set_errno, strcmp } from '../runtime/libc.ts';
import { pfree } from '../runtime/memory.ts';
import { pg_snprintf } from '../runtime/printf.ts';
import type { DIR, dirent } from '../include/system.ts';

export const LOG_LEVEL = 19;

/** For error reports. */
const $c = 'rmtree.c';

/**
 * rmtree
 *
 * Delete a directory tree recursively.
 * Assumes path points to a valid directory.
 * Deletes everything under path.
 * If rmtopdir is true deletes the directory too.
 * Returns true if successful, false if there was any problem.
 * (The details of the problem are reported already, so caller
 * doesn't really have to say anything more, but most do.)
 */
export function rmtree(path: Ptr, rmtopdir: boolean): boolean {
  let dir: DIR = null;
  let de: dirent = null;
  let result: boolean = true;
  let dirnames_size: number = 0;
  let dirnames_capacity: number = 8;
  let dirnames: Arr<Ptr> = null;
  dir = AllocateDir(path);
  if (dir === null) {
    elog(19, $c, 63, 'rmtree')?.("could not open directory \"%s\": %m", path);
    return false;
  }
  dirnames = newArray(dirnames_capacity, null);
  const pathbuf = newBytes(1024);
  while ((set_errno(0), de = readdir(dir))) {
    if (strcmp(de.d_name, $(".")) === 0 || strcmp(de.d_name, $("..")) === 0) {
      continue;
    }
    pg_snprintf(pathbuf, 1024, "%s/%s", path, de.d_name);
    switch (get_dirent_type(pathbuf, de, false, LOG_LEVEL)) {
      case PGFILETYPE_ERROR:
        // already logged, press on
        break;
      case PGFILETYPE_DIR:
        // Defer recursion until after we've closed this directory, to
        // avoid using more than one file descriptor at a time.
        if (dirnames_size === dirnames_capacity) {
          dirnames = reallocArr(dirnames, "ptr", 8 * dirnames_capacity * 2);
          dirnames_capacity *= 2;
        }
        dirnames[dirnames_size++] = pstrdup(pathbuf);
        break;
      default:
        if (unlink(pathbuf) !== 0 && errno !== ENOENT) {
          elog(19, $c, 97, 'rmtree')?.("could not remove file \"%s\": %m", pathbuf);
          result = false;
        }
        break;
    }
  }
  if (errno !== 0) {
    elog(19, $c, 106, 'rmtree')?.("could not read directory \"%s\": %m", path);
    result = false;
  }
  FreeDir(dir);
  // Now recurse into the subdirectories we found.
  for (let i: number = 0; i < dirnames_size; ++i) {
    if (!rmtree(dirnames[i], true)) {
      result = false;
    }
    pfree(dirnames[i]);
  }
  if (rmtopdir) {
    if (rmdir(path) !== 0) {
      elog(19, $c, 124, 'rmtree')?.("could not remove directory \"%s\": %m", path);
      result = false;
    }
  }
  pfree(dirnames);
  return result;
}
