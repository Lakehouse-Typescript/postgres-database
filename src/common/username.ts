// username.c
//   get user name
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/common/username.c
import { psprintf } from './psprintf.ts';
import { $, Arr, Ptr } from '../runtime/c.ts';
import { errno, set_errno } from '../runtime/libc.ts';
import { pg_strerror } from '../runtime/printf.ts';
import { exit } from '../runtime/process.ts';
import { pg_fprintf, stderr } from '../runtime/stdio.ts';
import { geteuid, getpwuid } from '../runtime/sys.ts';
import type { passwd } from '../include/system.ts';

/**
 * Returns the current user name in a static buffer
 * On error, returns NULL and sets *errstr to point to a palloc'd message
 */
export function get_user_name(errstr: Arr<Ptr>): Ptr {
  let pw: passwd = null;
  const user_id: number = geteuid();
  errstr[0] = null;
  set_errno(0); // clear errno before call
  pw = getpwuid(user_id);
  if (pw === null) {
    errstr[0] = psprintf("could not look up effective user ID %ld: %s", user_id, errno ? pg_strerror(errno) : $("user does not exist"));
    return null;
  }
  return pw.pw_name;
}

/** Returns the current user name in a static buffer or exits */
export function get_user_name_or_exit(progname: Ptr): Ptr {
  let user_name: Ptr = null;
  const errstr = [null] as Arr<Ptr>;
  user_name = get_user_name(errstr);
  if (user_name === null) {
    pg_fprintf(stderr, "%s: %s\n", progname, errstr[0]);
    exit(1);
  }
  return user_name;
}
