// fileset.c
//   Management of named temporary files.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/storage/file/fileset.c
//
// FileSets provide a temporary namespace (think directory) so that files can
// be discovered by name.
//
// FileSets can be used by backends when the temporary files need to be
// opened/closed multiple times and the underlying files need to survive across
// transactions.
import { PrepareTempTablespaces } from '../../commands/tablespace.ts';
import { GetTempTablespaces, PathNameCreateTemporaryDir, PathNameCreateTemporaryFile, PathNameDeleteTemporaryDir, PathNameDeleteTemporaryFile, PathNameOpenTemporaryFile, TempTablespacePath } from './fd.ts';
import { MyDatabaseTableSpace, MyProcPid } from '../../utils/init/globals.ts';
import { MAXPGPATH } from '../../../include/pg_config_manual.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { INT_MAX } from '../../../include/system.ts';
import { Ptr, newBytes } from '../../../runtime/c.ts';
import { strlen } from '../../../runtime/libc.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { hash_bytes } from '../../../runtime/sums.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { File } from '../../../include/storage/fd.ts';
import type { FileSet } from '../../../include/storage/fileset.ts';

/**
 * Initialize a space for temporary files. This API can be used by shared
 * fileset as well as if the temporary files are used only by single backend
 * but the files need to be opened and closed multiple times and also the
 * underlying files need to survive across transactions.
 *
 * The callers are expected to explicitly remove such files by using
 * FileSetDelete/FileSetDeleteAll.
 *
 * Files will be distributed over the tablespaces configured in
 * temp_tablespaces.
 *
 * Under the covers the set is one or more directories which will eventually
 * be deleted.
 */
let FileSetInit$counter: number = 0;

export function FileSetInit(fileset: FileSet): void {
  fileset.creator_pid = MyProcPid;
  fileset.number = FileSetInit$counter;
  FileSetInit$counter = ((FileSetInit$counter + 1) >>> 0) % INT_MAX;
  // Capture the tablespace OIDs so that all backends agree on them.
  PrepareTempTablespaces();
  fileset.ntablespaces = GetTempTablespaces(fileset.tablespaces, 8);
  if (fileset.ntablespaces === 0) {
    // If the GUC is empty, use current database's default tablespace
    fileset.tablespaces$put(0, MyDatabaseTableSpace);
    fileset.ntablespaces = 1;
  } else {
    let i: number = 0;
    // An entry of InvalidOid means use the default tablespace for the
    // current database.  Replace that now, to be sure that all users of
    // the FileSet agree on what to do.
    for (i = 0; i < fileset.ntablespaces; i++) {
      if (fileset.tablespaces$at(i) === InvalidOid) {
        fileset.tablespaces$put(i, MyDatabaseTableSpace);
      }
    }
  }
}

/** Create a new file in the given set. */
export function FileSetCreate(fileset: FileSet, name: Ptr): File {
  let file: File = 0;
  const path = newBytes(1024);
  FilePath(path, fileset, name);
  file = PathNameCreateTemporaryFile(path, false);
  // If we failed, see if we need to create the directory on demand.
  if (file <= 0) {
    const tablespace: Oid = ChooseTablespace(fileset, name);
    const tempdirpath = newBytes(1024);
    TempTablespacePath(tempdirpath, tablespace);
    const filesetpath = newBytes(1024);
    FileSetPath(filesetpath, fileset, tablespace);
    PathNameCreateTemporaryDir(tempdirpath, filesetpath);
    file = PathNameCreateTemporaryFile(path, true);
  }
  return file;
}

/** Open a file that was created with FileSetCreate() */
export function FileSetOpen(fileset: FileSet, name: Ptr, mode: number): File {
  let file: File = 0;
  const path = newBytes(1024);
  FilePath(path, fileset, name);
  file = PathNameOpenTemporaryFile(path, mode);
  return file;
}

/**
 * Delete a file that was created with FileSetCreate().
 *
 * Return true if the file existed, false if didn't.
 */
export function FileSetDelete(fileset: FileSet, name: Ptr, error_on_failure: boolean): boolean {
  const path = newBytes(1024);
  FilePath(path, fileset, name);
  return PathNameDeleteTemporaryFile(path, error_on_failure);
}

/** Delete all files in the set. */
export function FileSetDeleteAll(fileset: FileSet): void {
  let i: number = 0;
  const dirpath = newBytes(1024);
  // Delete the directory we created in each tablespace.  Doesn't fail
  // because we use this in error cleanup paths, but can generate LOG
  // message on IO error.
  for (i = 0; i < fileset.ntablespaces; ++i) {
    FileSetPath(dirpath, fileset, fileset.tablespaces$at(i));
    PathNameDeleteTemporaryDir(dirpath);
  }
}

/**
 * Build the path for the directory holding the files backing a FileSet in a
 * given tablespace.
 */
export function FileSetPath(path: Ptr, fileset: FileSet, tablespace: Oid): void {
  const tempdirpath = newBytes(1024);
  TempTablespacePath(tempdirpath, tablespace);
  pg_snprintf(path, MAXPGPATH, "%s/%s%lu.%u.fileset", tempdirpath, "pgsql_tmp", fileset.creator_pid, fileset.number);
}

/** Sorting has to determine which tablespace a given temporary file belongs in. */
export function ChooseTablespace(fileset: FileSet, name: Ptr): Oid {
  const hash: number = hash_bytes(name, strlen(name) | 0);
  return fileset.tablespaces$at(hash % (fileset.ntablespaces >>> 0));
}

/** Compute the full path of a file in a FileSet. */
export function FilePath(path: Ptr, fileset: FileSet, name: Ptr): void {
  const dirpath = newBytes(1024);
  FileSetPath(dirpath, fileset, ChooseTablespace(fileset, name));
  pg_snprintf(path, MAXPGPATH, "%s/%s", dirpath, name);
}
