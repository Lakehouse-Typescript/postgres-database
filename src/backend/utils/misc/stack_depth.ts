// stack_depth.c
//   Functions for monitoring and limiting process stack depth
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/misc/stack_depth.c
import { format_elog_string, pre_format_elog_string } from '../error/elog.ts';
import { set_GUC_check_errdetail_string, set_GUC_check_errhint_string } from './guc.ts';
import { STACK_DEPTH_SLOP } from '../../../include/miscadmin.ts';
import { RLIMIT_STACK, RLIM_INFINITY, SSIZE_MAX, rlimit } from '../../../include/system.ts';
import { Arr, Ptr, signed64 } from '../../../runtime/c.ts';
import { errno } from '../../../runtime/libc.ts';
import { getrlimit } from '../../../runtime/sys.ts';
import type { GucSource } from '../../../include/utils/guc.ts';

// GUC variable for maximum stack depth (measured in kilobytes)
export let max_stack_depth: number = 100;
export function set_max_stack_depth(v: number): number { return (max_stack_depth = v); }

// max_stack_depth converted to bytes for speed of checking
export let max_stack_depth_bytes: number = 102400;
export function set_max_stack_depth_bytes(v: number): number { return (max_stack_depth_bytes = v); }

// Stack base pointer -- initialized by set_stack_base(), which
// should be called from main().
export let stack_base_ptr: Ptr = null;
export function set_stack_base_ptr(v: Ptr): Ptr { return (stack_base_ptr = v); }

// set_stack_base: set up reference point for stack depth checking
//
// Returns the old reference point, if any.

// Set up reference point for stack depth checking.  On recent gcc we use
// __builtin_frame_address() to avoid a warning about storing a local
// variable's address in a long-lived variable.  This is also important
// with address sanitizer, see comment in stack_is_too_deep().

// restore_stack_base: restore reference point for stack depth checking
//
// This can be used after set_stack_base() to restore the old value. This
// is currently only used in PL/Java. When PL/Java calls a backend function
// from different thread, the thread's stack is at a different location than
// the main thread's stack, so it sets the base pointer before the call, and
// restores it afterwards.

// check_stack_depth/stack_is_too_deep: check for excessively deep recursion
//
// This should be called someplace in any recursive routine that might possibly
// recurse deep enough to overflow the stack.  Most Unixen treat stack
// overflow as an unrecoverable SIGSEGV, so we want to error out ourselves
// before hitting the hardware limit.
//
// check_stack_depth() just throws an error summarily.  stack_is_too_deep()
// can be used by code that wants to handle the error condition itself.

// With address sanitizer's stack-use-after-return check, stack variables
// are moved to heap allocations, to allow to detect references to the
// memory at a later time. That would break our stack-depth check. Luckily
// __builtin_frame_address() works correctly, even under asan.

// Compute distance from reference point to my stack frame.

// Take abs value, since stacks grow up on some machines, down on others

// Trouble?
//
// The test on stack_base_ptr prevents us from erroring out if called
// before that's been set.  Logically it should be done first, but putting
// it last avoids wasting cycles during normal cases.

/** GUC check hook for max_stack_depth */
export function check_max_stack_depth(newval: Arr<number>, extra: Arr<any>, source: GucSource): boolean {
  const newval_bytes: number = newval[0] * 1024;
  const stack_rlimit: number = get_stack_depth_rlimit();
  if (stack_rlimit > 0 && newval_bytes > stack_rlimit - STACK_DEPTH_SLOP) {
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("\"max_stack_depth\" must not exceed %zdkB.", Math.trunc((stack_rlimit - STACK_DEPTH_SLOP) / 1024)));
    pre_format_elog_string(errno, null), set_GUC_check_errhint_string(format_elog_string("Increase the platform's stack depth limit via \"ulimit -s\" or local equivalent."));
    return false;
  }
  return true;
}

/** GUC assign hook for max_stack_depth */
export function assign_max_stack_depth(newval: number, extra: any): void {
  const newval_bytes: number = newval * 1024;
  max_stack_depth_bytes = newval_bytes;
}

/**
 * Obtain platform stack depth limit (in bytes)
 *
 * Return -1 if unknown
 *
 * Note: we choose to use ssize_t not size_t as the result type because
 * callers compute values that could theoretically go negative,
 * such as "result - STACK_DEPTH_SLOP".
 */
let get_stack_depth_rlimit$val: number = 0;

export function get_stack_depth_rlimit(): number {
  // This won't change after process launch, so check just once
  if (get_stack_depth_rlimit$val === 0) {
    const rlim = new rlimit();
    if (getrlimit(RLIMIT_STACK, rlim) < 0) {
      get_stack_depth_rlimit$val = -1;
    } else if (rlim.rlim_cur === RLIM_INFINITY) {
      get_stack_depth_rlimit$val = 9223372036854775807;
    // rlim_cur is probably of an unsigned type, so check for overflow
    } else if (rlim.rlim_cur >= 9223372036854775807) {
      get_stack_depth_rlimit$val = 9223372036854775807;
    } else {
      get_stack_depth_rlimit$val = signed64(rlim.rlim_cur);
    }
  }
  return get_stack_depth_rlimit$val;
}
