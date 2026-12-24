// pgfnames.c
//   directory handling functions
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/common/pgfnames.c
import { pstrdup } from '../backend/utils/mmgr/mcxt.ts';
import { $, Arr, Ptr, newArray, reallocArr, subArr } from '../runtime/c.ts';
import { elog } from '../runtime/error.ts';
import { closedir, opendir, readdir } from '../runtime/io.ts';
import { errno, set_errno, strcmp } from '../runtime/libc.ts';
import { pfree } from '../runtime/memory.ts';
import type { DIR, dirent } from '../include/system.ts';

/** For error reports. */
const $c = 'pgfnames.c';

/**
 * pgfnames
 *
 * return a list of the names of objects in the argument directory.  Caller
 * must call pgfnames_cleanup later to free the memory allocated by this
 * function.
 */
export function pgfnames(path: Ptr): Arr<Ptr> {
  let dir: DIR = null;
  let file: dirent = null;
  let filenames: Arr<Ptr> = null;
  let numnames: number = 0;
  let fnsize: number = 200; // enough for many small dbs
  dir = opendir(path);
  if (dir === null) {
    elog(19, $c, 48, 'pgfnames')?.("could not open directory \"%s\": %m", path);
    return null;
  }
  filenames = newArray(fnsize, null);
  while ((set_errno(0), (file = readdir(dir)) !== null)) {
    if (strcmp(file.d_name, $(".")) !== 0 && strcmp(file.d_name, $("..")) !== 0) {
      if (numnames + 1 >= fnsize) {
        fnsize = fnsize * 2;
        filenames = reallocArr(filenames, "ptr", 8 * fnsize);
      }
      filenames[numnames++] = pstrdup(file.d_name);
    }
  }
  if (errno) {
    elog(19, $c, 68, 'pgfnames')?.("could not read directory \"%s\": %m", path);
  }
  filenames[numnames] = null;
  if (closedir(dir)) {
    elog(19, $c, 73, 'pgfnames')?.("could not close directory \"%s\": %m", path);
  }
  return filenames;
}

/**
 * pgfnames_cleanup
 *
 * deallocate memory used for filenames
 */
export function pgfnames_cleanup(filenames: Arr<Ptr>): void {
  let fn$: Arr<Ptr> = null, fn = 0;
  for (fn$ = filenames, fn = 0; fn$[fn]; subArr(fn$, fn++)) {
    pfree(fn$[fn]);
  }
  pfree(filenames);
}
