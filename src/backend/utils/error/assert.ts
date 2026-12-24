// assert.c
//   Assert support code.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/error/assert.c
import { write_stderr } from './elog.ts';
import { Ptr } from '../../../runtime/c.ts';
import { abort, getpid } from '../../../runtime/process.ts';
import { fflush, stderr } from '../../../runtime/stdio.ts';

/**
 * ExceptionalCondition - Handles the failure of an Assert()
 *
 * We intentionally do not go through elog() here, on the grounds of
 * wanting to minimize the amount of infrastructure that has to be
 * working to report an assertion failure.
 */
export function ExceptionalCondition(conditionName: Ptr, fileName: Ptr, lineNumber: number): never {
  // Report the failure on stderr (or local equivalent)
  if (conditionName === null || fileName === null) {
    write_stderr("TRAP: ExceptionalCondition: bad arguments in PID %d\n", getpid());
  } else {
    write_stderr("TRAP: failed Assert(\"%s\"), File: \"%s\", Line: %d, PID: %d\n", conditionName, fileName, lineNumber, getpid());
  }
  // Usually this shouldn't be needed, but make sure the msg went out
  fflush(stderr);
  // If we have support for it, dump a simple backtrace
  // If configured to do so, sleep indefinitely to allow user to attach a
  // debugger.  It would be nice to use pg_usleep() here, but that can sleep
  // at most 2G usec or ~33 minutes, which seems too short.
  abort();
  throw new Error('unreachable');
}
