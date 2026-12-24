// ps_status.c
//
// Routines to support changing the ps display of PostgreSQL backends
// to contain some useful information. Mechanism differs wildly across
// platforms.
//
// src/backend/utils/misc/ps_status.c
//
// Copyright (c) 2000-2026, PostgreSQL Global Development Group
// various details abducted from various places
import { write_stderr } from '../error/elog.ts';
import { IsUnderPostmaster } from '../init/globals.ts';
import { GetBackendTypeDesc, MyBackendType } from '../init/miscinit.ts';
import { cluster_name } from './guc_tables.ts';
import { set_ps_display } from '../../../include/utils/ps_status.inline.ts';
import { $, Arr, Ptr, memcpy, memset, newArray, samePtr } from '../../../runtime/c.ts';
import { strdup, strlen } from '../../../runtime/libc.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { exit } from '../../../runtime/process.ts';
import { environ, set_environ } from '../../../runtime/sys.ts';

// GUC variable
export let update_process_title: boolean = true;
export function set_update_process_title(v: boolean): boolean { return (update_process_title = v); }

// Alternative ways of updating ps display:
//
// PS_USE_SETPROCTITLE_FAST
//    use the function setproctitle_fast(const char *, ...)
//    (FreeBSD)
// PS_USE_SETPROCTITLE
//    use the function setproctitle(const char *, ...)
//    (other BSDs)
// PS_USE_CLOBBER_ARGV
//    write over the argv and environment area
//    (Linux and most SysV-like systems)
// PS_USE_WIN32
//    push the string out as the name of a Windows event
// PS_USE_NONE
//    don't update ps display
//    (This is the default, as it is safest.)
// Different systems want the buffer padded differently
// PS_USE_CLOBBER_ARGV
export let ps_buffer: Ptr = null; // will point to argv area
export function set_ps_buffer(v: Ptr): Ptr { return (ps_buffer = v); }

export let ps_buffer_size: number = 0; // space determined at run time
export function set_ps_buffer_size(v: number): number { return (ps_buffer_size = v); }

export let last_status_len: number = 0; // use to minimize length of clobber
export function set_last_status_len(v: number): number { return (last_status_len = v); }

// PS_USE_CLOBBER_ARGV
export let ps_buffer_cur_len: number = 0; // nominal strlen(ps_buffer)
export function set_ps_buffer_cur_len(v: number): number { return (ps_buffer_cur_len = v); }

export let ps_buffer_fixed_size: number = 0; // size of the constant prefix
export function set_ps_buffer_fixed_size(v: number): number { return (ps_buffer_fixed_size = v); }

// Length of ps_buffer before the suffix was appended to the end, or 0 if we
// didn't set a suffix.
export let ps_buffer_nosuffix_len: number = 0;
export function set_ps_buffer_nosuffix_len(v: number): number { return (ps_buffer_nosuffix_len = v); }

// not PS_USE_NONE
// save the original argv[] location here
export let save_argc: number = 0;
export function set_save_argc(v: number): number { return (save_argc = v); }

export let save_argv: Arr<Ptr> = null;
export function set_save_argv(v: Arr<Ptr>): Arr<Ptr> { return (save_argv = v); }

// Valgrind seems not to consider the global "environ" variable as a valid
// root pointer; so when we allocate a new environment array, it claims that
// data is leaked.  To fix that, keep our own statically-allocated copy of the
// pointer.  (Oddly, this doesn't seem to be a problem for "argv".)

/**
 * Call this early in startup to save the original argc/argv values.
 * If needed, we make a copy of the original argv[] array to preserve it
 * from being clobbered by subsequent ps_display actions.
 *
 * (The original argv[] will not be overwritten by this routine, but may be
 * overwritten during init_ps_display.  Also, the physical location of the
 * environment strings may be moved, so this should be called before any code
 * that might try to hang onto a getenv() result.  But see hack for musl
 * within.)
 *
 * Note that in case of failure this cannot call elog() as that is not
 * initialized yet.  We rely on write_stderr() instead.
 */
export function save_ps_display_args(argc: number, argv: Arr<Ptr>): Arr<Ptr> {
  save_argc = argc;
  save_argv = argv;
  {
    // If we're going to overwrite the argv area, count the available space.
    // Also move the environment strings to make additional room.
    let end_of_area: Ptr = null;
    let new_environ: Arr<Ptr> = null;
    let i: number = 0;
    // check for contiguous argv strings
    for (i = 0; i < argc; i++) {
      if (i === 0 || samePtr(end_of_area.$add(1), argv[i])) {
        end_of_area = argv[i].$add(strlen(argv[i]));
      }
    }
    if (end_of_area === null) {
      // probably can't happen?
      ps_buffer = null;
      ps_buffer_size = 0;
      return argv;
    }
    // check for contiguous environ strings following argv
    for (i = 0; environ[i] !== null; i++) {
      if (samePtr(end_of_area.$add(1), environ[i])) {
        {
          // The musl dynamic linker keeps a static pointer to the
          // initial value of LD_LIBRARY_PATH, if that is defined in the
          // process's environment. Therefore, we must not overwrite the
          // value of that setting and thus cannot advance end_of_area
          // beyond it.  Musl does not define any identifying compiler
          // symbol, so we have to do this unless we see a symbol
          // identifying a Linux libc we know is safe.
          end_of_area = environ[i].$add(strlen(environ[i]));
        }
      }
    }
    ps_buffer = argv[0];
    last_status_len = ps_buffer_size = end_of_area.$o - argv[0].$o;
    // move the environment out of the way
    new_environ = newArray(i + 1, null);
    if (new_environ === null) {
      write_stderr("out of memory\n");
      exit(1);
    }
    for (i = 0; environ[i] !== null; i++) {
      new_environ[i] = strdup(environ[i]);
      if (new_environ[i] === null) {
        write_stderr("out of memory\n");
        exit(1);
      }
    }
    new_environ[i] = null;
    set_environ(new_environ);
    // See notes about Valgrind above.
  }
  {
    // If we're going to change the original argv[] then make a copy for
    // argument parsing purposes.
    //
    // NB: do NOT think to remove the copying of argv[], even though
    // postmaster.c finishes looking at argv[] long before we ever consider
    // changing the ps display.  On some platforms, getopt() keeps pointers
    // into the argv array, and will get horribly confused when it is
    // re-called to analyze a subprocess' argument string if the argv storage
    // has been clobbered meanwhile.  Other platforms have other dependencies
    // on argv[]. (We use custom pg_getopt_start/next() functions nowadays
    // that don't do that, but those other dependencies might still exist.)
    let new_argv: Arr<Ptr> = null;
    let i: number = 0;
    new_argv = newArray(argc + 1, null);
    if (new_argv === null) {
      write_stderr("out of memory\n");
      exit(1);
    }
    for (i = 0; i < argc; i++) {
      new_argv[i] = strdup(argv[i]);
      if (new_argv[i] === null) {
        write_stderr("out of memory\n");
        exit(1);
      }
    }
    new_argv[argc] = null;
    argv = new_argv;
  }
  // PS_USE_CLOBBER_ARGV
  return argv;
}

/**
 * Call this once during subprocess startup to set the identification
 * values.
 *
 * If fixed_part is NULL, a default will be obtained from MyBackendType.
 *
 * At this point, the original argv[] array may be overwritten.
 */
export function init_ps_display(fixed_part: Ptr): void {
  let save_update_process_title: boolean = false;
  if (fixed_part === null) {
    fixed_part = GetBackendTypeDesc(MyBackendType);
  }
  // no ps display for stand-alone backend
  if (!IsUnderPostmaster) {
    return;
  }
  // no ps display if you didn't call save_ps_display_args()
  if (save_argv === null) {
    return;
  }
  // If ps_buffer is a pointer, it might still be null
  if (ps_buffer === null) {
    return;
  }
  // make extra argv slots point at end_of_area (a NUL)
  for (let i: number = 1; i < save_argc; i++) {
    save_argv[i] = ps_buffer.$add(ps_buffer_size);
  }
  // PS_USE_CLOBBER_ARGV
  // Make fixed prefix of ps display.
  if (cluster_name.$m.i8[cluster_name.$o] === 0 /* \x0 */) {
    pg_snprintf(ps_buffer, ps_buffer_size, "postgres: %s ", fixed_part);
  } else {
    pg_snprintf(ps_buffer, ps_buffer_size, "postgres: %s: %s ", cluster_name, fixed_part);
  }
  ps_buffer_cur_len = ps_buffer_fixed_size = strlen(ps_buffer);
  // On the first run, force the update.
  save_update_process_title = update_process_title;
  update_process_title = true;
  set_ps_display($(""));
  update_process_title = save_update_process_title;
  // not PS_USE_NONE
}

/**
 * update_ps_display_precheck
 *   Helper function to determine if updating the process title is
 *   something that we need to do.
 */
export function update_ps_display_precheck(): boolean {
  // update_process_title=off disables updates
  if (!update_process_title) {
    return false;
  }
  // no ps display for stand-alone backend
  if (!IsUnderPostmaster) {
    return false;
  }
  // If ps_buffer is a pointer, it might still be null
  if (ps_buffer === null) {
    return false;
  }
  return true;
}

// not PS_USE_NONE

/**
 * set_ps_display_suffix
 *   Adjust the process title to append 'suffix' onto the end with a space
 *   between it and the current process title.
 */
export function set_ps_display_suffix(suffix: Ptr): void {
  let len: number = 0;
  // first, check if we need to update the process title
  if (!update_ps_display_precheck()) {
    return;
  }
  // if there's already a suffix, overwrite it
  if (ps_buffer_nosuffix_len > 0) {
    ps_buffer_cur_len = ps_buffer_nosuffix_len;
  } else {
    ps_buffer_nosuffix_len = ps_buffer_cur_len;
  }
  len = strlen(suffix);
  // check if we have enough space to append the suffix
  if (ps_buffer_cur_len + len + 1 >= ps_buffer_size) {
    // not enough space.  Check the buffer isn't full already
    if (ps_buffer_cur_len < ps_buffer_size - 1) {
      // append a space before the suffix
      ps_buffer.$m.i8[ps_buffer.$o + ps_buffer_cur_len++] = 32 /* ' ' */;
      // just add what we can and fill the ps_buffer
      memcpy(ps_buffer.$add(ps_buffer_cur_len), suffix, ps_buffer_size - ps_buffer_cur_len - 1);
      ps_buffer.$m.i8[ps_buffer.$o + (ps_buffer_size - 1)] = 0 /* \x0 */;
      ps_buffer_cur_len = ps_buffer_size - 1;
    }
  } else {
    ps_buffer.$m.i8[ps_buffer.$o + ps_buffer_cur_len++] = 32 /* ' ' */;
    memcpy(ps_buffer.$add(ps_buffer_cur_len), suffix, len + 1);
    ps_buffer_cur_len = ps_buffer_cur_len + len;
  }
  // and set the new title
  flush_ps_display();
  // not PS_USE_NONE
}

/**
 * set_ps_display_remove_suffix
 *   Remove the process display suffix added by set_ps_display_suffix
 */
export function set_ps_display_remove_suffix(): void {
  // first, check if we need to update the process title
  if (!update_ps_display_precheck()) {
    return;
  }
  // check we added a suffix
  if (ps_buffer_nosuffix_len === 0) {
    return; // no suffix
  }
  // remove the suffix from ps_buffer
  ps_buffer.$m.i8[ps_buffer.$o + ps_buffer_nosuffix_len] = 0 /* \x0 */;
  ps_buffer_cur_len = ps_buffer_nosuffix_len;
  ps_buffer_nosuffix_len = 0;
  // and set the new title
  flush_ps_display();
  // not PS_USE_NONE
}

/**
 * Call this to update the ps status display to a fixed prefix plus an
 * indication of what you're currently doing passed in the argument.
 *
 * 'len' must be the same as strlen(activity)
 */
export function set_ps_display_with_len(activity: Ptr, len: number): void {
  // first, check if we need to update the process title
  if (!update_ps_display_precheck()) {
    return;
  }
  // wipe out any suffix when the title is completely changed
  ps_buffer_nosuffix_len = 0;
  // Update ps_buffer to contain both fixed part and activity
  if (ps_buffer_fixed_size + len >= ps_buffer_size) {
    // handle the case where ps_buffer doesn't have enough space
    memcpy(ps_buffer.$add(ps_buffer_fixed_size), activity, ps_buffer_size - ps_buffer_fixed_size - 1);
    ps_buffer.$m.i8[ps_buffer.$o + (ps_buffer_size - 1)] = 0 /* \x0 */;
    ps_buffer_cur_len = ps_buffer_size - 1;
  } else {
    memcpy(ps_buffer.$add(ps_buffer_fixed_size), activity, len + 1);
    ps_buffer_cur_len = ps_buffer_fixed_size + len;
  }
  // Transmit new setting to kernel, if necessary
  flush_ps_display();
  // not PS_USE_NONE
}

export function flush_ps_display(): void {
  // pad unused memory; need only clobber remainder of old status string
  if (last_status_len > ps_buffer_cur_len) {
    memset(ps_buffer.$add(ps_buffer_cur_len), 0 /* \x0 */, last_status_len - ps_buffer_cur_len);
  }
  last_status_len = ps_buffer_cur_len;
  // PS_USE_CLOBBER_ARGV
  // PS_USE_WIN32
}

// not PS_USE_NONE

/**
 * Returns what's currently in the ps display, in case someone needs
 * it.  Note that only the activity part is returned.  On some platforms
 * the string will not be null-terminated, so return the effective
 * length into *displen.
 */
export function get_ps_display(displen: Arr<number>): Ptr {
  // If ps_buffer is a pointer, it might still be null
  if (ps_buffer === null) {
    displen[0] = 0;
    return $("");
  }
  displen[0] = ps_buffer_cur_len - ps_buffer_fixed_size | 0;
  return ps_buffer.$add(ps_buffer_fixed_size);
}
