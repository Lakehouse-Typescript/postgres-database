// reinit.c
//   Reinitialization of unlogged relations
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/storage/file/reinit.c
import { begin_startup_progress_phase, has_startup_progress_timeout_expired } from '../../postmaster/startup.ts';
import { copy_file } from './copydir.ts';
import { AllocateDir, FreeDir, ReadDir, fsync_fname } from './fd.ts';
import { errcode_for_file_access, errmsg } from '../../utils/error/elog.ts';
import { CurrentMemoryContext, MemoryContextDelete } from '../../utils/mmgr/mcxt.ts';
import { forkname_chars } from '../../../common/relpath.ts';
import { PG_UINT32_MAX } from '../../../include/c.ts';
import { INIT_FORKNUM, InvalidForkNumber, InvalidRelFileNumber, MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { UNLOGGED_RELATION_CLEANUP, UNLOGGED_RELATION_INIT } from '../../../include/storage/reinit.ts';
import { ENOENT } from '../../../include/system.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND } from '../../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Layout, Ptr, Struct, elemAt, fieldBox, memOf, newBytes, offOf, ptrTo, samePtr } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { hash_create, hash_destroy, hash_get_num_entries, hash_search } from '../../../runtime/hash.ts';
import { unlink } from '../../../runtime/io.ts';
import { errno, set_errno, strcmp, strlen, strspn, strtoul } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import type { ForkNumber, RelFileNumber } from '../../../include/common/relpath.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { DIR, dirent } from '../../../include/system.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export class unlogged_relation_entry extends Struct {
  /** hash key */
  relnumber$v: RelFileNumber = 0;
  relnumber$p: Arr<RelFileNumber> = null;
  get relnumber(): RelFileNumber { const p = this.relnumber$p; return p === null ? this.relnumber$v : p[0]; }
  set relnumber(v: RelFileNumber) { const p = this.relnumber$p; if (p === null) this.relnumber$v = v; else p[0] = v; }
  get relnumber$(): Arr<RelFileNumber> { return (this.relnumber$p ??= fieldBox(this.relnumber$v, "u32")); }
  $copy(s: any): void { this.relnumber = s.relnumber; }
  $clear(): void { this.relnumber = 0; }
  static at(p: unlogged_relation_entry, i: number): unlogged_relation_entry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["relnumber", 0, "u32", 0]];
}

/** For error reports. */
const $c = 'reinit.c';

// hash key

/**
 * Reset unlogged relations from before the last restart.
 *
 * If op includes UNLOGGED_RELATION_CLEANUP, we remove all forks of any
 * relation with an "init" fork, except for the "init" fork itself.
 *
 * If op includes UNLOGGED_RELATION_INIT, we copy the "init" fork to the main
 * fork.
 */
export function ResetUnloggedRelations(op: number): void {
  let spc_dir: DIR = null;
  let spc_de: dirent = null;
  let tmpctx: MemoryContextData = null;
  let oldctx: MemoryContextData = null;
  // Log it.
  elog(14, $c, 56, 'ResetUnloggedRelations')?.("resetting unlogged relations: cleanup %d init %d", (op & 0x1) !== 0, (op & 0x2) !== 0);
  // Just to be sure we don't leak any memory, let's create a temporary
  // memory context for this operation.
  tmpctx = AllocSetContextCreateInternal(CurrentMemoryContext, $("ResetUnloggedRelations"), 0, 8192, 8388608);
  oldctx = MemoryContextSwitchTo(tmpctx);
  // Prepare to report progress resetting unlogged relations.
  begin_startup_progress_phase();
  // First process unlogged files in pg_default ($PGDATA/base)
  ResetUnloggedRelationsInTablespaceDir($("base"), op);
  // Cycle through directories for all non-default tablespaces.
  spc_dir = AllocateDir($("pg_tblspc"));
  const temp_path = newBytes(1050);
  while ((spc_de = ReadDir(spc_dir, $("pg_tblspc"))) !== null) {
    if (strcmp(spc_de.d_name, $(".")) === 0 || strcmp(spc_de.d_name, $("..")) === 0) {
      continue;
    }
    pg_snprintf(temp_path, 1050, "%s/%s/%s", "pg_tblspc", spc_de.d_name, "PG_19_202610061");
    ResetUnloggedRelationsInTablespaceDir(temp_path, op);
  }
  FreeDir(spc_dir);
  // Restore memory context.
  MemoryContextSwitchTo(oldctx);
  MemoryContextDelete(tmpctx);
}

/** Process one tablespace directory for ResetUnloggedRelations */
export function ResetUnloggedRelationsInTablespaceDir(tsdirname: Ptr, op: number): void {
  let ts_dir: DIR = null;
  let de: dirent = null;
  ts_dir = AllocateDir(tsdirname);
  // If we get ENOENT on a tablespace directory, log it and return.  This
  // can happen if a previous DROP TABLESPACE crashed between removing the
  // tablespace directory and removing the symlink in pg_tblspc.  We don't
  // really want to prevent database startup in that scenario, so let it
  // pass instead.  Any other type of error will be reported by ReadDir
  // (causing a startup failure).
  if (ts_dir === null && errno === ENOENT) {
    ereport(15, $c, 124, 'ResetUnloggedRelationsInTablespaceDir')?.(errcode_for_file_access(), errmsg("could not open directory \"%s\": %m", tsdirname));
    return;
  }
  const dbspace_path = newBytes(2048);
  while ((de = ReadDir(ts_dir, tsdirname)) !== null) {
    // We're only interested in the per-database directories, which have
    // numeric names.  Note that this code will also (properly) ignore "."
    // and "..".
    if (strspn(de.d_name, $("0123456789")) !== strlen(de.d_name)) {
      continue;
    }
    pg_snprintf(dbspace_path, 2048, "%s/%s", tsdirname, de.d_name);
    if (op & UNLOGGED_RELATION_INIT) {
      {
        const secs = [0];
        const usecs = [0];
        if (has_startup_progress_timeout_expired(secs, usecs)) {
          ereport(15, $c, 145, 'ResetUnloggedRelationsInTablespaceDir')?.(errmsg("resetting unlogged relations (init), elapsed time: %ld.%02d s, current path: %s", secs[0], Math.trunc(usecs[0] / 10000), dbspace_path));
        }
      }
    } else if (op & UNLOGGED_RELATION_CLEANUP) {
      {
        const secs = [0];
        const usecs = [0];
        if (has_startup_progress_timeout_expired(secs, usecs)) {
          ereport(15, $c, 148, 'ResetUnloggedRelationsInTablespaceDir')?.(errmsg("resetting unlogged relations (cleanup), elapsed time: %ld.%02d s, current path: %s", secs[0], Math.trunc(usecs[0] / 10000), dbspace_path));
        }
      }
    }
    ResetUnloggedRelationsInDbspaceDir(dbspace_path, op);
  }
  FreeDir(ts_dir);
}

/** Process one per-dbspace directory for ResetUnloggedRelations */
export function ResetUnloggedRelationsInDbspaceDir(dbspacedirname: Ptr, op: number): void {
  let dbspace_dir: DIR = null;
  let de: dirent = null;
  // Caller must specify at least one operation.
  // Cleanup is a two-pass operation.  First, we go through and identify all
  // the files with init forks.  Then, we go through again and nuke
  // everything with the same OID except the init fork.
  if ((op & UNLOGGED_RELATION_CLEANUP) !== 0) {
    let hash: HTAB = null;
    const ctl = new HASHCTL();
    // It's possible that someone could create a ton of unlogged relations
    // in the same database & tablespace, so we'd better use a hash table
    // rather than an array or linked list to keep track of which files
    // need to be reset.  Otherwise, this cleanup operation would be
    // O(n^2).
    ctl.keysize = 4;
    ctl.entrysize = unlogged_relation_entry.$size, ctl.$entry = unlogged_relation_entry;
    ctl.hcxt = CurrentMemoryContext;
    hash = hash_create($("unlogged relation OIDs"), 32n, ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
    // Scan the directory.
    dbspace_dir = AllocateDir(dbspacedirname);
    while ((de = ReadDir(dbspace_dir, dbspacedirname)) !== null) {
      const forkNum = [0];
      const segno = [0];
      const ent = new unlogged_relation_entry();
      // Skip anything that doesn't look like a relation data file.
      if (!parse_filename_for_nontemp_relation(de.d_name, ent.relnumber$, forkNum, segno)) {
        continue;
      }
      // Also skip it unless this is the init fork.
      if ((forkNum[0] | 0) !== INIT_FORKNUM) {
        continue;
      }
      // Put the RelFileNumber into the hash table, if it isn't already.
      hash_search(hash, ent, HASH_ENTER, null);
    }
    // Done with the first pass.
    FreeDir(dbspace_dir);
    // If we didn't find any init forks, there's no point in continuing;
    // we can bail out now.
    if (hash_get_num_entries(hash) === 0n) {
      hash_destroy(hash);
      return;
    }
    // Now, make a second pass and remove anything that matches.
    dbspace_dir = AllocateDir(dbspacedirname);
    const rm_path = newBytes(2048);
    while ((de = ReadDir(dbspace_dir, dbspacedirname)) !== null) {
      const forkNum = [0];
      const segno = [0];
      const ent = new unlogged_relation_entry();
      // Skip anything that doesn't look like a relation data file.
      if (!parse_filename_for_nontemp_relation(de.d_name, ent.relnumber$, forkNum, segno)) {
        continue;
      }
      // We never remove the init fork.
      if ((forkNum[0] | 0) === INIT_FORKNUM) {
        continue;
      }
      // See whether the OID portion of the name shows up in the hash
      // table.  If so, nuke it!
      if (hash_search(hash, ent, HASH_FIND, null)) {
        pg_snprintf(rm_path, 2048, "%s/%s", dbspacedirname, de.d_name);
        if (unlink(rm_path) < 0) {
          throw ereport(21, $c, 259, 'ResetUnloggedRelationsInDbspaceDir')(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", rm_path));
        } else {
          elog(13, $c, 264, 'ResetUnloggedRelationsInDbspaceDir')?.("unlinked file \"%s\"", rm_path);
        }
      }
    }
    // Cleanup is complete.
    FreeDir(dbspace_dir);
    hash_destroy(hash);
  }
  // Initialization happens after cleanup is complete: we copy each init
  // fork file to the corresponding main fork file.  Note that if we are
  // asked to do both cleanup and init, we may never get here: if the
  // cleanup code determines that there are no init forks in this dbspace,
  // it will return before we get to this point.
  if ((op & UNLOGGED_RELATION_INIT) !== 0) {
    // Scan the directory.
    dbspace_dir = AllocateDir(dbspacedirname);
    while ((de = ReadDir(dbspace_dir, dbspacedirname)) !== null) {
      const forkNum = [0];
      const relNumber = [0];
      const segno = [0];
      // Skip anything that doesn't look like a relation data file.
      if (!parse_filename_for_nontemp_relation(de.d_name, relNumber, forkNum, segno)) {
        continue;
      }
      // Also skip it unless this is the init fork.
      if ((forkNum[0] | 0) !== INIT_FORKNUM) {
        continue;
      }
      const srcpath = newBytes(2048);
      // Construct source pathname.
      pg_snprintf(srcpath, 2048, "%s/%s", dbspacedirname, de.d_name);
      const dstpath = newBytes(1024);
      // Construct destination pathname.
      if (segno[0] === 0) {
        pg_snprintf(dstpath, 1024, "%s/%u", dbspacedirname, relNumber[0]);
      } else {
        pg_snprintf(dstpath, 1024, "%s/%u.%u", dbspacedirname, relNumber[0], segno[0]);
      }
      // OK, we're ready to perform the actual copy.
      elog(13, $c, 314, 'ResetUnloggedRelationsInDbspaceDir')?.("copying %s to %s", srcpath, dstpath);
      copy_file(srcpath, dstpath);
    }
    FreeDir(dbspace_dir);
    // copy_file() above has already called pg_flush_data() on the files
    // it created. Now we need to fsync those files, because a checkpoint
    // won't do it for us while we're in recovery. We do this in a
    // separate pass to allow the kernel to perform all the flushes
    // (especially the metadata ones) at once.
    dbspace_dir = AllocateDir(dbspacedirname);
    while ((de = ReadDir(dbspace_dir, dbspacedirname)) !== null) {
      const relNumber = [0];
      const forkNum = [0];
      const segno = [0];
      // Skip anything that doesn't look like a relation data file.
      if (!parse_filename_for_nontemp_relation(de.d_name, relNumber, forkNum, segno)) {
        continue;
      }
      // Also skip it unless this is the init fork.
      if ((forkNum[0] | 0) !== INIT_FORKNUM) {
        continue;
      }
      const mainpath = newBytes(1024);
      // Construct main fork pathname.
      if (segno[0] === 0) {
        pg_snprintf(mainpath, 1024, "%s/%u", dbspacedirname, relNumber[0]);
      } else {
        pg_snprintf(mainpath, 1024, "%s/%u.%u", dbspacedirname, relNumber[0], segno[0]);
      }
      fsync_fname(mainpath, false);
    }
    FreeDir(dbspace_dir);
    // Lastly, fsync the database directory itself, ensuring the
    // filesystem remembers the file creations and deletions we've done.
    // We don't bother with this during a call that does only
    // UNLOGGED_RELATION_CLEANUP, because if recovery crashes before we
    // get to doing UNLOGGED_RELATION_INIT, we'll redo the cleanup step
    // too at the next startup attempt.
    fsync_fname(dbspacedirname, true);
  }
}

/**
 * Basic parsing of putative relation filenames.
 *
 * This function returns true if the file appears to be in the correct format
 * for a non-temporary relation and false otherwise.
 *
 * If it returns true, it sets *relnumber, *fork, and *segno to the values
 * extracted from the filename. If it returns false, these values are set to
 * InvalidRelFileNumber, InvalidForkNumber, and 0, respectively.
 */
export function parse_filename_for_nontemp_relation(name_in: Ptr, relnumber: Arr<RelFileNumber>, fork: Arr<ForkNumber>, segno: Arr<number>): boolean {
  let $tmp: Ptr;
  let name$ = memOf(name_in), name = offOf(name_in);
  let n: number = 0;
  let s: number = 0;
  const f = [0];
  const endp = [null] as Arr<Ptr>;
  relnumber[0] = InvalidRelFileNumber;
  fork[0] = 4294967295;
  segno[0] = 0;
  // Relation filenames should begin with a digit that is not a zero. By
  // rejecting cases involving leading zeroes, the caller can assume that
  // there's only one possible string of characters that could have produced
  // any given value for *relnumber.
  //
  // (To be clear, we don't expect files with names like 0017.3 to exist at
  // all -- but if 0017.3 does exist, it's a non-relation file, not part of
  // the main fork for relfilenode 17.)
  if (name$.i8[name] < 49 /* '1' */ || name$.i8[name] > 57 /* '9' */) {
    return false;
  }
  // Parse the leading digit string. If the value is out of range, we
  // conclude that this isn't a relation file at all.
  set_errno(0);
  n = strtoul(ptrTo(name$, name), endp, 10);
  if (errno !== 0 || samePtr(ptrTo(name$, name), endp[0]) || n <= 0 || n > PG_UINT32_MAX) {
    return false;
  }
  name$ = memOf($tmp = endp[0]), name = offOf($tmp);
  // Check for a fork name.
  if (name$.i8[name] !== 95 /* '_' */) {
    f[0] = MAIN_FORKNUM;
  } else {
    let forkchar: number = 0;
    forkchar = forkname_chars(ptrTo(name$, name + 1), f);
    if (forkchar <= 0) {
      return false;
    }
    name += forkchar + 1;
  }
  // Check for a segment number.
  if (name$.i8[name] !== 46 /* '.' */) {
    s = 0;
  } else {
    // Reject leading zeroes, just like we do for RelFileNumber.
    if (name$.i8[name + 1] < 49 /* '1' */ || name$.i8[name + 1] > 57 /* '9' */) {
      return false;
    }
    set_errno(0);
    s = strtoul(ptrTo(name$, name + 1), endp, 10);
    if (errno !== 0 || samePtr(ptrTo(name$, name + 1), endp[0]) || s <= 0 || s > PG_UINT32_MAX) {
      return false;
    }
    name$ = memOf($tmp = endp[0]), name = offOf($tmp);
  }
  // Now we should be at the end.
  if (name$.i8[name] !== 0 /* \x0 */) {
    return false;
  }
  // Set out parameters and return.
  relnumber[0] = n >>> 0;
  fork[0] = f[0];
  segno[0] = s >>> 0;
  return true;
}
