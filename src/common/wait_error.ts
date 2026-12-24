// wait_error.c
//   Convert a wait/waitpid(2) result code to a human-readable string
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/common/wait_error.c
import { pstrdup } from '../backend/utils/mmgr/mcxt.ts';
import { pg_strsignal } from '../port/pgstrsignal.ts';
import { Ptr, newBytes, toInt8 } from '../runtime/c.ts';
import { pg_snprintf } from '../runtime/printf.ts';

/**
 * Return a human-readable string explaining the reason a child process
 * terminated. The argument is a return code returned by wait(2) or
 * waitpid(2), which also applies to pclose(3) and system(3). The result is a
 * translated, palloc'd or malloc'd string.
 */
export function wait_result_to_str(exitstatus: number): Ptr {
  const str = newBytes(512);
  // To simplify using this after pclose() and system(), handle status -1
  // first.  In that case, there is no wait result but some error indicated
  // by errno.
  if (exitstatus === -1) {
    pg_snprintf(str, 512, "%m");
  } else if ((exitstatus & 0x7f) === 0) {
    // Give more specific error message for some common exit codes that
    // have a special meaning in shells.
    switch ((exitstatus & 0xff00) >> 8) {
      case 126:
        pg_snprintf(str, 512, "command not executable");
        break;
      case 127:
        pg_snprintf(str, 512, "command not found");
        break;
      default:
        pg_snprintf(str, 512, "child process exited with exit code %d", (exitstatus & 0xff00) >> 8);
    }
  } else if (toInt8((exitstatus & 0x7f) + 1) >> 1 > 0) {
    pg_snprintf(str, 512, "child process was terminated by signal %d: %s", exitstatus & 0x7f, pg_strsignal(exitstatus & 0x7f));
  } else {
    pg_snprintf(str, 512, "child process exited with unrecognized status %d", exitstatus);
  }
  return pstrdup(str);
}

/**
 * Return true if a wait(2) result indicates that the child process
 * died due to the specified signal.
 *
 * The reason this is worth having a wrapper function for is that
 * there are two cases: the signal might have been received by our
 * immediate child process, or there might've been a shell process
 * between us and the child that died.  The shell will, per POSIX,
 * report the child death using exit code 128 + signal number.
 *
 * If there is no possibility of an intermediate shell, this function
 * need not (and probably should not) be used.
 */
export function wait_result_is_signal(exit_status: number, signum: number): boolean {
  if (toInt8((exit_status & 0x7f) + 1) >> 1 > 0 && (exit_status & 0x7f) === signum) {
    return true;
  }
  if ((exit_status & 0x7f) === 0 && (exit_status & 0xff00) >> 8 === 128 + signum) {
    return true;
  }
  return false;
}

/**
 * Return true if a wait(2) result indicates that the child process
 * died due to any signal.  We consider either direct child death
 * or a shell report of child process death as matching the condition.
 *
 * If include_command_not_found is true, also return true for shell
 * exit codes indicating "command not found" and the like
 * (specifically, exit codes 126 and 127; see above).
 */
export function wait_result_is_any_signal(exit_status: number, include_command_not_found: boolean): boolean {
  if (toInt8((exit_status & 0x7f) + 1) >> 1 > 0) {
    return true;
  }
  if ((exit_status & 0x7f) === 0 && (exit_status & 0xff00) >> 8 > (include_command_not_found ? 125 : 128)) {
    return true;
  }
  return false;
}

/**
 * Return the shell exit code (normally 0 to 255) that corresponds to the
 * given wait status.  The argument is a wait status as returned by wait(2)
 * or waitpid(2), which also applies to pclose(3) and system(3).  To support
 * the latter two cases, we pass through "-1" unchanged.
 */
export function wait_result_to_exit_code(exit_status: number): number {
  if (exit_status === -1) {
    return -1; // failure of pclose() or system()
  }
  if ((exit_status & 0x7f) === 0) {
    return (exit_status & 0xff00) >> 8;
  }
  if (toInt8((exit_status & 0x7f) + 1) >> 1 > 0) {
    return 128 + (exit_status & 0x7f);
  }
  // On many systems, this is unreachable
  return -1;
}
