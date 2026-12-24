// relpath.c
//   Shared frontend/backend code to compute pathnames of relation files
//
// This module also contains some logic associated with fork names.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/common/relpath.c
import { errcode, errhint, errmsg } from '../backend/utils/error/elog.ts';
import { pstrdup } from '../backend/utils/mmgr/mcxt.ts';
import { psprintf } from './psprintf.ts';
import { DEFAULTTABLESPACE_OID, GLOBALTABLESPACE_OID } from '../include/catalog/pg_tablespace_d.ts';
import { InvalidForkNumber, MAIN_FORKNUM, MAX_FORKNUM, RelPathStr } from '../include/common/relpath.ts';
import { $, Arr, Ptr } from '../runtime/c.ts';
import { ereport } from '../runtime/error.ts';
import { strcmp, strlen, strncmp } from '../runtime/libc.ts';
import { pg_sprintf } from '../runtime/printf.ts';
import type { ForkNumber, RelFileNumber } from '../include/common/relpath.ts';
import type { Oid } from '../include/postgres_ext.ts';

/** For error reports. */
const $c = 'relpath.c';

// Lookup table of fork name by fork number.
//
// If you add a new entry, remember to update the errhint in
// forkname_to_number() below, and update the SGML documentation for
// pg_relation_size().
export const forkNames: Arr<Ptr> = [$("main"), $("fsm"), $("vm"), $("init")];

/**
 * forkname_to_number - look up fork number by name
 *
 * In backend, we throw an error for no match; in frontend, we just
 * return InvalidForkNumber.
 */
export function forkname_to_number(forkName: Ptr): ForkNumber {
  let forkNum: ForkNumber = 0;
  for (forkNum = 0; (forkNum | 0) <= MAX_FORKNUM; forkNum++) {
    if (strcmp(forkNames[forkNum], forkName) === 0) {
      return forkNum;
    }
  }
  throw ereport(21, $c, 59, 'forkname_to_number')(errcode(50856066), errmsg("invalid fork name"), errhint("Valid fork names are \"main\", \"fsm\", \"vm\", and \"init\"."));
  return 4294967295;
}

/**
 * forkname_chars
 *   We use this to figure out whether a filename could be a relation
 *   fork (as opposed to an oddly named stray file that somehow ended
 *   up in the database directory).  If the passed string begins with
 *   a fork name (other than the main fork name), we return its length,
 *   and set *fork (if not NULL) to the fork number.  If not, we return 0.
 *
 * Note that the present coding assumes that there are no fork names which
 * are prefixes of other fork names.
 */
export function forkname_chars(str: Ptr, fork: Arr<ForkNumber>): number {
  let forkNum: ForkNumber = 0;
  for (forkNum = 1; (forkNum | 0) <= MAX_FORKNUM; forkNum++) {
    const len: number = strlen(forkNames[forkNum]) | 0;
    if (strncmp(forkNames[forkNum], str, len) === 0) {
      if (fork) {
        fork[0] = forkNum;
      }
      return len;
    }
  }
  if (fork) {
    fork[0] = 4294967295;
  }
  return 0;
}

/**
 * GetDatabasePath - construct path to a database directory
 *
 * Result is a palloc'd string.
 *
 * XXX this must agree with GetRelationPath()!
 */
export function GetDatabasePath(dbOid: Oid, spcOid: Oid): Ptr {
  if (spcOid === GLOBALTABLESPACE_OID) {
    // Shared system relations live in {datadir}/global
    return pstrdup($("global"));
  } else if (spcOid === DEFAULTTABLESPACE_OID) {
    // The default tablespace is {datadir}/base
    return psprintf("base/%u", dbOid);
  } else {
    // All other tablespaces are accessed via symlinks
    return psprintf("%s/%u/%s/%u", "pg_tblspc", spcOid, "PG_19_202610061", dbOid);
  }
}

/**
 * GetRelationPath - construct path to a relation's file
 *
 * The result is returned in-place as a struct, to make it suitable for use in
 * critical sections etc.
 *
 * Note: ideally, procNumber would be declared as type ProcNumber, but
 * relpath.h would have to include a backend-only header to do that; doesn't
 * seem worth the trouble considering ProcNumber is just int anyway.
 */
export function GetRelationPath(dbOid: Oid, spcOid: Oid, relNumber: RelFileNumber, procNumber: number, forkNumber: ForkNumber): RelPathStr {
  const rp = RelPathStr.alloc();
  if (spcOid === GLOBALTABLESPACE_OID) {
    // Shared system relations live in {datadir}/global
    if ((forkNumber | 0) !== MAIN_FORKNUM) {
      pg_sprintf(rp.str, "global/%u_%s", relNumber, forkNames[forkNumber]);
    } else {
      pg_sprintf(rp.str, "global/%u", relNumber);
    }
  } else if (spcOid === DEFAULTTABLESPACE_OID) {
    // The default tablespace is {datadir}/base
    if (procNumber === -1) {
      if ((forkNumber | 0) !== MAIN_FORKNUM) {
        pg_sprintf(rp.str, "base/%u/%u_%s", dbOid, relNumber, forkNames[forkNumber]);
      } else {
        pg_sprintf(rp.str, "base/%u/%u", dbOid, relNumber);
      }
    } else {
      if ((forkNumber | 0) !== MAIN_FORKNUM) {
        pg_sprintf(rp.str, "base/%u/t%d_%u_%s", dbOid, procNumber, relNumber, forkNames[forkNumber]);
      } else {
        pg_sprintf(rp.str, "base/%u/t%d_%u", dbOid, procNumber, relNumber);
      }
    }
  } else {
    // All other tablespaces are accessed via symlinks
    if (procNumber === -1) {
      if ((forkNumber | 0) !== MAIN_FORKNUM) {
        pg_sprintf(rp.str, "%s/%u/%s/%u/%u_%s", "pg_tblspc", spcOid, "PG_19_202610061", dbOid, relNumber, forkNames[forkNumber]);
      } else {
        pg_sprintf(rp.str, "%s/%u/%s/%u/%u", "pg_tblspc", spcOid, "PG_19_202610061", dbOid, relNumber);
      }
    } else {
      if ((forkNumber | 0) !== MAIN_FORKNUM) {
        pg_sprintf(rp.str, "%s/%u/%s/%u/t%d_%u_%s", "pg_tblspc", spcOid, "PG_19_202610061", dbOid, procNumber, relNumber, forkNames[forkNumber]);
      } else {
        pg_sprintf(rp.str, "%s/%u/%s/%u/t%d_%u", "pg_tblspc", spcOid, "PG_19_202610061", dbOid, procNumber, relNumber);
      }
    }
  }
  return rp;
}
