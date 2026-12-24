// sharedfileset.c
//   Shared temporary file management.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/storage/file/sharedfileset.c
//
// SharedFileSets provide a temporary namespace (think directory) so that
// files can be discovered by name, and a shared ownership semantics so that
// shared files survive until the last user detaches.
import { FileSetDeleteAll, FileSetInit } from './fileset.ts';
import { on_dsm_detach } from '../ipc/dsm.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { SharedFileSet } from '../../../include/storage/sharedfileset.ts';
import { Datum, refAt } from '../../../runtime/c.ts';
import { DatumGetPointer } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import { SpinLockInit, spinOff, spinOn } from '../../../runtime/process.ts';
import type { dsm_segment } from '../ipc/dsm.ts';

/** For error reports. */
const $c = 'sharedfileset.c';

/**
 * Initialize a space for temporary files that can be opened by other backends.
 * Other backends must attach to it before accessing it.  Associate this
 * SharedFileSet with 'seg'.  Any contained files will be deleted when the
 * last backend detaches.
 *
 * Under the covers the set is one or more directories which will eventually
 * be deleted.
 */
export function SharedFileSetInit(fileset: SharedFileSet, seg: dsm_segment): void {
  // Initialize the shared fileset specific members.
  SpinLockInit(refAt(fileset, 44, "i32"));
  fileset.refcnt = 1;
  // Initialize the fileset.
  FileSetInit(fileset);
  // Register our cleanup callback.
  if (seg) {
    on_dsm_detach(seg, SharedFileSetOnDetach, fileset ?? 0);
  }
}

/** Attach to a set of directories that was created with SharedFileSetInit. */
export function SharedFileSetAttach(fileset: SharedFileSet, seg: dsm_segment): void {
  let success: boolean = false;
  spinOn(fileset.$m, fileset.$o + 44);
  if (fileset.refcnt === 0) {
    success = false;
  } else {
    ++fileset.refcnt;
    success = true;
  }
  spinOff(fileset.$m, fileset.$o + 44);
  if (!success) {
    throw ereport(21, $c, 71, 'SharedFileSetAttach')(errcode(325), errmsg("could not attach to a SharedFileSet that is already destroyed"));
  }
  // Register our cleanup callback.
  on_dsm_detach(seg, SharedFileSetOnDetach, fileset ?? 0);
}

/** Delete all files in the set. */
export function SharedFileSetDeleteAll(fileset: SharedFileSet): void {
  FileSetDeleteAll(fileset);
}

/**
 * Callback function that will be invoked when this backend detaches from a
 * DSM segment holding a SharedFileSet that it has created or attached to.  If
 * we are the last to detach, then try to remove the directories and
 * everything in them.  We can't raise an error on failures, because this runs
 * in error cleanup paths.
 */
export function SharedFileSetOnDetach(segment: dsm_segment, datum: Datum): void {
  let unlink_all: boolean = false;
  const fileset: SharedFileSet = SharedFileSet.of(DatumGetPointer(datum));
  spinOn(fileset.$m, fileset.$o + 44);
  if (--fileset.refcnt === 0) {
    unlink_all = true;
  }
  spinOff(fileset.$m, fileset.$o + 44);
  // If we are the last to detach, we delete the directory in all
  // tablespaces.  Note that we are still actually attached for the rest of
  // this function so we can safely access its data.
  if (unlink_all) {
    FileSetDeleteAll(fileset);
  }
}
