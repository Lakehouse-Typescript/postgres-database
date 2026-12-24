// pg_tablespace.c
//   routines to support manipulation of the pg_tablespace relation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/pg_tablespace.c
import { errcode, errcode_for_file_access, errmsg } from '../utils/error/elog.ts';
import { MyDatabaseTableSpace } from '../utils/init/globals.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { DEFAULTTABLESPACE_OID, GLOBALTABLESPACE_OID } from '../../include/catalog/pg_tablespace_d.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { stat_ } from '../../include/system.ts';
import { $, Ptr, newBytes } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import { lstat, readlink } from '../../runtime/io.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import type { Oid } from '../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'pg_tablespace.c';

/**
 * get_tablespace_location
 *   Get a tablespace's location as a C-string, by its OID
 */
export function get_tablespace_location(tablespaceOid: Oid): Ptr {
  let rllen: number = 0;
  // It's useful to apply this to pg_class.reltablespace, wherein zero means
  // "the database's default tablespace".  So, rather than throwing an error
  // for zero, we choose to assume that's what is meant.
  if (tablespaceOid === InvalidOid) {
    tablespaceOid = MyDatabaseTableSpace;
  }
  // Return empty string for the cluster's default tablespaces
  if (tablespaceOid === DEFAULTTABLESPACE_OID || tablespaceOid === GLOBALTABLESPACE_OID) {
    return pstrdup($(""));
  }
  const sourcepath = newBytes(1024);
  // Find the location of the tablespace by reading the symbolic link that
  // is in pg_tblspc/<oid>.
  pg_snprintf(sourcepath, 1024, "%s/%u", "pg_tblspc", tablespaceOid);
  const st = new stat_();
  // Before reading the link, check if the source path is a link or a
  // junction point.  Note that a directory is possible for a tablespace
  // created with allow_in_place_tablespaces enabled.  If a directory is
  // found, a relative path to the data directory is returned.
  if (lstat(sourcepath, st) < 0) {
    throw ereport(21, $c, 65, 'get_tablespace_location')(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", sourcepath));
  }
  if (!((st.st_mode & 61440) === 40960)) {
    return pstrdup(sourcepath);
  }
  const targetpath = newBytes(1024);
  // In presence of a link or a junction point, return the path pointed to.
  rllen = readlink(sourcepath, targetpath, 1024) | 0;
  if (rllen < 0) {
    throw ereport(21, $c, 78, 'get_tablespace_location')(errcode_for_file_access(), errmsg("could not read symbolic link \"%s\": %m", sourcepath));
  }
  if (rllen >= 1024) {
    throw ereport(21, $c, 83, 'get_tablespace_location')(errcode(261), errmsg("symbolic link \"%s\" target is too long", sourcepath));
  }
  targetpath.$m.i8[targetpath.$o + rllen] = 0 /* \x0 */;
  return pstrdup(targetpath);
}
