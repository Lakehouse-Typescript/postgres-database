// archive.c
//   Common WAL archive routines
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/common/archive.c
import { pstrdup } from '../backend/utils/mmgr/mcxt.ts';
import { replace_percent_placeholders } from './percentrepl.ts';
import { make_native_path } from '../port/path.ts';
import { $, Ptr } from '../runtime/c.ts';
import { pfree } from '../runtime/memory.ts';

/**
 * BuildRestoreCommand
 *
 * Builds a restore command to retrieve a file from WAL archives, replacing
 * the supported aliases with values supplied by the caller as defined by
 * the GUC parameter restore_command: xlogpath for %p, xlogfname for %f and
 * lastRestartPointFname for %r.
 *
 * The result is a palloc'd string for the restore command built.  The
 * caller is responsible for freeing it.  If any of the required arguments
 * is NULL and that the corresponding alias is found in the command given
 * by the caller, then an error is thrown.
 */
export function BuildRestoreCommand(restoreCommand: Ptr, xlogpath: Ptr, xlogfname: Ptr, lastRestartPointFname: Ptr): Ptr {
  let nativePath: Ptr = null;
  let result: Ptr = null;
  if (xlogpath) {
    nativePath = pstrdup(xlogpath);
    make_native_path(nativePath);
  }
  result = replace_percent_placeholders(restoreCommand, $("restore_command"), "frp", xlogfname, lastRestartPointFname, nativePath);
  if (nativePath) {
    pfree(nativePath);
  }
  return result;
}
