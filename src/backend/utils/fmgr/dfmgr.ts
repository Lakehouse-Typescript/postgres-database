// dfmgr.c
//   Dynamic function manager code.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/fmgr/dfmgr.c
import { pg_file_exists } from '../../storage/file/fd.ts';
import { errcode, errcode_for_file_access, errdetail, errdetail_internal, errhint, errmsg } from '../error/elog.ts';
import { pkglib_path } from '../init/globals.ts';
import { add_size, pstrdup } from '../mmgr/mcxt.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../../common/stringinfo.ts';
import { Pg_abi_values, Pg_magic_struct } from '../../../include/fmgr.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { NAMEDATALEN } from '../../../include/pg_config_manual.ts';
import { RTLD_GLOBAL, RTLD_NOW, stat_ } from '../../../include/system.ts';
import { HASHCTL, HASH_ELEM, HASH_ENTER, HASH_STRINGS } from '../../../include/utils/hsearch.ts';
import { canonicalize_path, first_dir_separator, first_path_var_separator } from '../../../port/path.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, allocOf, charArray, compareAs, elemAt, fieldBox, fillAs, memOf, newBytes, offOf, ptrTo, samePtr, setArr, struct, zeroArr } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { hash_create, hash_search } from '../../../runtime/hash.ts';
import { stat } from '../../../runtime/io.ts';
import { free, strcmp, strcpy, strlcpy, strlen, strncmp } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf, pg_sprintf } from '../../../runtime/printf.ts';
import { dlclose, dlerror, dlopen, dlsym } from '../../../runtime/sys.ts';
import type { PGModuleMagicFunction } from '../../../include/fmgr.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export type PG_init_t = () => void;

/** hashtable entry for rendezvous variables */
export class rendezvousHashEntry extends Struct {
  /** hash key (must be first) */
  varName: Ptr = newBytes(64);
  varValue$v: any = null;
  varValue$p: Arr<any> = null;
  get varValue(): any { const p = this.varValue$p; return p === null ? this.varValue$v : p[0]; }
  set varValue(v: any) { const p = this.varValue$p; if (p === null) this.varValue$v = v; else p[0] = v; }
  get varValue$(): Arr<any> { return (this.varValue$p ??= fieldBox(this.varValue$v, "ptr")); }
  $copy(s: any): void { setArr(this.varName, s.varName, 64); this.varValue = s.varValue; }
  $clear(): void { zeroArr(this.varName, "mem", 64, null); this.varValue = null; }
  static at(p: rendezvousHashEntry, i: number): rendezvousHashEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["varName", 0, "mem[]", 64], ["varValue", 64, "ptr", 0]];
}

/**
 * List of dynamically loaded files (kept in malloc'd memory).
 *
 * Note: "typedef struct DynamicFileList DynamicFileList" appears in fmgr.h.
 */
export class DynamicFileList extends Struct {
  /** List link */
  next: DynamicFileList = null;
  /** Device file is on */
  device: number = 0;
  /** Inode number of file */
  inode: number = 0;
  /** a handle for pg_dl* functions */
  handle: any = null;
  /** Location of module's magic block */
  magic: Pg_magic_struct = null;
  /** Full pathname of file */
  filename: Ptr = null;
  $copy(s: any): void { this.next = s.next; this.device = s.device; this.inode = s.inode; this.handle = s.handle; this.magic = s.magic; }
  $clear(): void { this.next = null; this.device = 0; this.inode = 0; this.handle = null; this.magic = null; }
  static at(p: DynamicFileList, i: number): DynamicFileList { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["next", 0, "ptr", 0], ["device", 8, "un64", 0], ["inode", 16, "un64", 0], ["handle", 24, "ptr", 0], ["magic", 32, "ptr", 0], ["filename", 40, "mem[]", -1]];
}

/** For error reports. */
const $c = 'dfmgr.c';

// !WIN32
// signature for PostgreSQL-specific library init function
// hashtable entry for rendezvous variables
// hash key (must be first)
// List of dynamically loaded files (kept in malloc'd memory).
//
// Note: "typedef struct DynamicFileList DynamicFileList" appears in fmgr.h.
// List link
// Device file is on
// ensures we never again depend on this under
// win32
// Inode number of file
// a handle for pg_dl* functions
// Location of module's magic block
// Full pathname of file
export let file_list: DynamicFileList = null;
export function set_file_list(v: DynamicFileList): DynamicFileList { return (file_list = v); }

export let file_tail: DynamicFileList = null;
export function set_file_tail(v: DynamicFileList): DynamicFileList { return (file_tail = v); }

// stat() call under Win32 returns an st_ino field, but it has no meaning
export let Dynamic_library_path: Ptr = null;
export function set_Dynamic_library_path(v: Ptr): Ptr { return (Dynamic_library_path = v); }

// ABI values that module needs to match to be accepted
export const magic_data: Pg_abi_values = struct(Pg_abi_values, { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) });

/**
 * Load the specified dynamic-link library file, and look for a function
 * named funcname in it.
 *
 * If the function is not found, we raise an error if signalNotFound is true,
 * else return NULL.  Note that errors in loading the library
 * will provoke ereport() regardless of signalNotFound.
 *
 * If filehandle is not NULL, then *filehandle will be set to a handle
 * identifying the library file.  The filehandle can be used with
 * lookup_external_function to lookup additional functions in the same file
 * at less cost than repeating load_external_function.
 */
export function load_external_function(filename_in: Ptr, funcname: Ptr, signalNotFound: boolean, filehandle: Arr<any>): any {
  let filename$ = memOf(filename_in), filename = offOf(filename_in);
  let fullname: Ptr = null;
  let lib_handle: any = null;
  let retval: any = null;
  // For extensions with hardcoded '$libdir/' library names, we strip the
  // prefix to allow the library search path to be used. This is done only
  // for simple names (e.g., "$libdir/foo"), not for nested paths (e.g.,
  // "$libdir/foo/bar").
  //
  // For nested paths, 'expand_dynamic_library_name' directly expands the
  // '$libdir' macro, so we leave them untouched.
  if (strncmp(ptrTo(filename$, filename), $("$libdir/"), 8) === 0) {
    if (first_dir_separator(ptrTo(filename$, filename + 8)) === null) {
      filename += 8;
    }
  }
  // Expand the possibly-abbreviated filename to an exact path name
  fullname = expand_dynamic_library_name(ptrTo(filename$, filename));
  // Load the shared library, unless we already did
  lib_handle = internal_load_library(fullname);
  // Return handle if caller wants it
  if (filehandle) {
    filehandle[0] = lib_handle;
  }
  // Look up the function within the library.
  retval = dlsym(lib_handle, funcname);
  if (retval === null && signalNotFound) {
    throw ereport(21, $c, 131, 'load_external_function')(errcode(52461700), errmsg("could not find function \"%s\" in file \"%s\"", funcname, fullname));
  }
  pfree(fullname);
  return retval;
}

/**
 * This function loads a shlib file without looking up any particular
 * function in it.  If the same shlib has previously been loaded,
 * we do not load it again.
 *
 * When 'restricted' is true, only libraries in the presumed-secure
 * directory $libdir/plugins may be referenced.
 */
export function load_file(filename: Ptr, restricted: boolean): void {
  let fullname: Ptr = null;
  // Apply security restriction if requested
  if (restricted) {
    check_restricted_library_name(filename);
  }
  // Expand the possibly-abbreviated filename to an exact path name
  fullname = expand_dynamic_library_name(filename);
  // Load the shared library, unless we already did
  internal_load_library(fullname);
  pfree(fullname);
}

/**
 * Lookup a function whose library file is already loaded.
 * Return NULL if not found.
 */
export function lookup_external_function(filehandle: any, funcname: Ptr): any {
  return dlsym(filehandle, funcname);
}

/**
 * Load the specified dynamic-link library file, unless it already is
 * loaded.  Return the pg_dl* handle for the file.
 *
 * Note: libname is expected to be an exact name for the library file.
 *
 * NB: There is presently no way to unload a dynamically loaded file.  We might
 * add one someday if we can convince ourselves we have safe protocols for un-
 * hooking from hook function pointers, releasing custom GUC variables, and
 * perhaps other things that are definitely unsafe currently.
 */
export function internal_load_library(libname: Ptr): any {
  let file_scanner: DynamicFileList = null;
  let magic_func: PGModuleMagicFunction = null;
  let load_error: Ptr = null;
  let PG_init: () => void = null;
  // Scan the list of loaded FILES to see if the file has been loaded.
  for (file_scanner = file_list; file_scanner !== null && strcmp(libname, file_scanner.filename) !== 0; file_scanner = file_scanner.next) {
  }
  const stat_buf = new stat_();
  if (file_scanner === null) {
    // Check for same files - different paths (ie, symlink or link)
    if (stat(libname, stat_buf) === -1) {
      throw ereport(21, $c, 212, 'internal_load_library')(errcode_for_file_access(), errmsg("could not access file \"%s\": %m", libname));
    }
    for (file_scanner = file_list; file_scanner !== null && !(stat_buf.st_ino === file_scanner.inode && stat_buf.st_dev === file_scanner.device); file_scanner = file_scanner.next) {
    }
  }
  if (file_scanner === null) {
    // File not loaded yet.
    file_scanner = allocOf(DynamicFileList, 40 /* filename */ + strlen(libname) + 1);
    if (file_scanner === null) {
      throw ereport(21, $c, 232, 'internal_load_library')(errcode(8389), errmsg("out of memory"));
    }
    fillAs(file_scanner, "obj", 0, 40 /* filename */);
    strcpy(file_scanner.filename, libname);
    file_scanner.device = stat_buf.st_dev;
    file_scanner.inode = stat_buf.st_ino;
    file_scanner.next = null;
    file_scanner.handle = dlopen(file_scanner.filename, RTLD_NOW | RTLD_GLOBAL);
    if (file_scanner.handle === null) {
      load_error = dlerror();
      free(file_scanner);
      // errcode_for_file_access might not be appropriate here?
      throw ereport(21, $c, 250, 'internal_load_library')(errcode_for_file_access(), errmsg("could not load library \"%s\": %s", libname, load_error));
    }
    // Check the magic function to determine compatibility
    magic_func = dlsym(file_scanner.handle, $("Pg_magic_func"));
    if (magic_func) {
      const magic_data_ptr: Pg_magic_struct = magic_func();
      // Check ABI compatibility fields
      if (magic_data_ptr.len !== Pg_magic_struct.$size || compareAs(magic_data_ptr.abi_fields, "obj", magic_data, "obj", Pg_abi_values.$size) !== 0) {
        // copy data block before unlinking library
        const module_magic_data = magic_data_ptr.$clone();
        // try to close library
        dlclose(file_scanner.handle);
        free(file_scanner);
        // issue suitable complaint
        incompatible_module_error(libname, module_magic_data.abi_fields);
      }
      // Remember the magic block's location for future use
      file_scanner.magic = magic_data_ptr;
    } else {
      // try to close library
      dlclose(file_scanner.handle);
      free(file_scanner);
      // complain
      throw ereport(21, $c, 288, 'internal_load_library')(errmsg("incompatible library \"%s\": missing magic block", libname), errhint("Extension libraries are required to use the PG_MODULE_MAGIC macro."));
    }
    // If the library has a _PG_init() function, call it.
    PG_init = dlsym(file_scanner.handle, $("_PG_init"));
    if (PG_init) {
      PG_init();
    }
    // OK to link it into list
    if (file_list === null) {
      file_list = file_scanner;
    } else {
      file_tail.next = file_scanner;
    }
    file_tail = file_scanner;
  }
  return file_scanner.handle;
}

/** Report a suitable error for an incompatible magic block. */
export function incompatible_module_error(libname: Ptr, module_magic_data: Pg_abi_values): never {
  // If the version doesn't match, just report that, because the rest of the
  // block might not even have the fields we expect.
  if (magic_data.version !== module_magic_data.version) {
    const library_version = newBytes(32);
    if (module_magic_data.version >= 1000) {
      pg_snprintf(library_version, 32, "%d", Math.trunc(module_magic_data.version / 100));
    } else {
      pg_snprintf(library_version, 32, "%d.%d", Math.trunc(module_magic_data.version / 100), module_magic_data.version % 100);
    }
    throw ereport(21, $c, 336, 'incompatible_module_error')(errmsg("incompatible library \"%s\": version mismatch", libname), errdetail("Server is version %d, library is version %s.", Math.trunc(magic_data.version / 100), library_version));
  }
  // Similarly, if the ABI extra field doesn't match, error out.  Other
  // fields below might also mismatch, but that isn't useful information if
  // you're using the wrong product altogether.
  if (strcmp(module_magic_data.abi_extra, magic_data.abi_extra) !== 0) {
    throw ereport(21, $c, 350, 'incompatible_module_error')(errmsg("incompatible library \"%s\": ABI mismatch", libname), errdetail("Server has ABI \"%s\", library has \"%s\".", magic_data.abi_extra, module_magic_data.abi_extra));
  }
  const details = new StringInfoData();
  // Otherwise, spell out which fields don't agree.
  //
  // XXX this code has to be adjusted any time the set of fields in a magic
  // block change!
  initStringInfo(details);
  if (module_magic_data.funcmaxargs !== magic_data.funcmaxargs) {
    if (details.len) {
      appendStringInfoChar(details, 10 /* \xa */);
    }
    appendStringInfo(details, "Server has %s = %d, library has %d.", "FUNC_MAX_ARGS", magic_data.funcmaxargs, module_magic_data.funcmaxargs);
    // translator: %s is a variable name and %d its values
  }
  if (module_magic_data.indexmaxkeys !== magic_data.indexmaxkeys) {
    if (details.len) {
      appendStringInfoChar(details, 10 /* \xa */);
    }
    appendStringInfo(details, "Server has %s = %d, library has %d.", "INDEX_MAX_KEYS", magic_data.indexmaxkeys, module_magic_data.indexmaxkeys);
    // translator: %s is a variable name and %d its values
  }
  if (module_magic_data.namedatalen !== magic_data.namedatalen) {
    if (details.len) {
      appendStringInfoChar(details, 10 /* \xa */);
    }
    appendStringInfo(details, "Server has %s = %d, library has %d.", "NAMEDATALEN", magic_data.namedatalen, module_magic_data.namedatalen);
    // translator: %s is a variable name and %d its values
  }
  if (module_magic_data.float8byval !== magic_data.float8byval) {
    if (details.len) {
      appendStringInfoChar(details, 10 /* \xa */);
    }
    appendStringInfo(details, "Server has %s = %s, library has %s.", "FLOAT8PASSBYVAL", magic_data.float8byval ? $("true") : $("false"), module_magic_data.float8byval ? $("true") : $("false"));
    // translator: %s is a variable name and %d its values
  }
  if (details.len === 0) {
    appendStringInfoString(details, $("Magic block has unexpected length or padding difference."));
  }
  throw ereport(21, $c, 411, 'incompatible_module_error')(errmsg("incompatible library \"%s\": magic block mismatch", libname), errdetail_internal("%s", details.data));
}

/**
 * Iterator functions to allow callers to scan the list of loaded modules.
 *
 * Note: currently, there is no special provision for dealing with changes
 * in the list while a scan is happening.  Current callers don't need it.
 */
export function get_first_loaded_module(): DynamicFileList {
  return file_list;
}

export function get_next_loaded_module(dfptr: DynamicFileList): DynamicFileList {
  return dfptr.next;
}

/**
 * Return some details about the specified module.
 *
 * Note that module_name and module_version could be returned as NULL.
 *
 * We could dispense with this function by exposing struct DynamicFileList
 * globally, but this way seems preferable.
 */
export function get_loaded_module_details(dfptr: DynamicFileList, library_path: Arr<Ptr>, module_name: Arr<Ptr>, module_version: Arr<Ptr>): void {
  library_path[0] = dfptr.filename;
  module_name[0] = dfptr.magic.name;
  module_version[0] = dfptr.magic.version;
}

/**
 * If name contains a slash, check if the file exists, if so return
 * the name.  Else (no slash) try to expand using search path (see
 * find_in_path below); if that works, return the fully
 * expanded file name.  If the previous failed, append DLSUFFIX and
 * try again.  If all fails, just return the original name.
 *
 * The result will always be freshly palloc'd.
 */
export function expand_dynamic_library_name(name: Ptr): Ptr {
  let have_slash: boolean = false;
  let new_: Ptr = null;
  let full: Ptr = null;
  have_slash = first_dir_separator(name) !== null;
  if (!have_slash) {
    full = find_in_path(name, Dynamic_library_path, $("dynamic_library_path"), $("$libdir"), pkglib_path);
    if (full) {
      return full;
    }
  } else {
    full = substitute_path_macro(name, $("$libdir"), pkglib_path);
    if (pg_file_exists(full)) {
      return full;
    }
    pfree(full);
  }
  new_ = psprintf("%s%s", name, ".so");
  if (!have_slash) {
    full = find_in_path(new_, Dynamic_library_path, $("dynamic_library_path"), $("$libdir"), pkglib_path);
    pfree(new_);
    if (full) {
      return full;
    }
  } else {
    full = substitute_path_macro(new_, $("$libdir"), pkglib_path);
    pfree(new_);
    if (pg_file_exists(full)) {
      return full;
    }
    pfree(full);
  }
  // If we can't find the file, just return the string as-is. The ensuing
  // load attempt will fail and report a suitable message.
  return pstrdup(name);
}

/**
 * Check a restricted library name.  It must begin with "$libdir/plugins/"
 * and there must not be any directory separators after that (this is
 * sufficient to prevent ".." style attacks).
 */
export function check_restricted_library_name(name: Ptr): void {
  if (strncmp(name, $("$libdir/plugins/"), 16) !== 0 || first_dir_separator(name.$add(16)) !== null) {
    throw ereport(21, $c, 525, 'check_restricted_library_name')(errcode(16797828), errmsg("access to library \"%s\" is not allowed", name));
  }
}

/**
 * Substitute for any macros appearing in the given string.
 * Result is always freshly palloc'd.
 */
export function substitute_path_macro(str: Ptr, macro: Ptr, value: Ptr): Ptr {
  let sep_ptr: Ptr = null;
  // Currently, we only recognize $macro at the start of the string
  if (str.$m.i8[str.$o] !== 36 /* '$' */) {
    return pstrdup(str);
  }
  if ((sep_ptr = first_dir_separator(str)) === null) {
    sep_ptr = str.$add(strlen(str));
  }
  if (strlen(macro) !== sep_ptr.$o - str.$o || strncmp(str, macro, strlen(macro)) !== 0) {
    throw ereport(21, $c, 552, 'substitute_path_macro')(errcode(33579140), errmsg("invalid macro name in path: %s", str));
  }
  return psprintf("%s%s", value, sep_ptr);
}

/**
 * Search for a file called 'basename' in the colon-separated search
 * path given.  If the file is found, the full file name
 * is returned in freshly palloc'd memory.  If the file is not found,
 * return NULL.
 *
 * path_param is the name of the parameter that path came from, for error
 * messages.
 *
 * macro and macro_val allow substituting a macro; see
 * substitute_path_macro().
 */
export function find_in_path(basename: Ptr, path: Ptr, path_param: Ptr, macro: Ptr, macro_val: Ptr): Ptr {
  let p$: Mem = null, p = 0;
  let baselen: number = 0;
  p$ = memOf(path), p = offOf(path);
  // If the path variable is empty, don't do a path search.
  if (strlen(ptrTo(p$, p)) === 0) {
    return null;
  }
  baselen = strlen(basename);
  for (;;) {
    let len: number = 0;
    let piece: Ptr = null;
    let mangled: Ptr = null;
    let full: Ptr = null;
    piece = first_path_var_separator(ptrTo(p$, p));
    if (samePtr(piece, ptrTo(p$, p))) {
      throw ereport(21, $c, 604, 'find_in_path')(errcode(33579140), errmsg("zero-length component in parameter \"%s\"", path_param));
    }
    if (piece === null) {
      len = strlen(ptrTo(p$, p));
    } else {
      len = piece.$o - p;
    }
    piece = palloc(len + 1);
    strlcpy(piece, ptrTo(p$, p), len + 1);
    mangled = substitute_path_macro(piece, macro, macro_val);
    pfree(piece);
    canonicalize_path(mangled);
    // only absolute paths
    if (mangled.$m.i8[mangled.$o] !== 47 /* \x2f */) {
      throw ereport(21, $c, 623, 'find_in_path')(errcode(33579140), errmsg("component in parameter \"%s\" is not an absolute path", path_param));
    }
    full = palloc(strlen(mangled) + 1 + baselen + 1);
    pg_sprintf(full, "%s/%s", mangled, basename);
    pfree(mangled);
    elog(12, $c, 631, 'find_in_path')?.("%s: trying \"%s\"", "find_in_path", full);
    if (pg_file_exists(full)) {
      return full;
    }
    pfree(full);
    if (p$.i8[p + len] === 0 /* \x0 */) {
      break;
    } else {
      p += len + 1;
    }
  }
  return null;
}

/**
 * Find (or create) a rendezvous variable that one dynamically
 * loaded library can use to meet up with another.
 *
 * On the first call of this function for a particular varName,
 * a "rendezvous variable" is created with the given name.
 * The value of the variable is a void pointer (initially set to NULL).
 * Subsequent calls with the same varName just return the address of
 * the existing variable.  Once created, a rendezvous variable lasts
 * for the life of the process.
 *
 * Dynamically loaded libraries can use rendezvous variables
 * to find each other and share information: they just need to agree
 * on the variable name and the data it will point to.
 */
let find_rendezvous_variable$rendezvousHash: HTAB = null;

export function find_rendezvous_variable(varName: Ptr): Arr<any> {
  let hentry: rendezvousHashEntry = null;
  const found = [false];
  // Create a hashtable if we haven't already done so in this process
  if (find_rendezvous_variable$rendezvousHash === null) {
    const ctl = new HASHCTL();
    ctl.keysize = NAMEDATALEN;
    ctl.entrysize = rendezvousHashEntry.$size, ctl.$entry = rendezvousHashEntry;
    find_rendezvous_variable$rendezvousHash = hash_create($("Rendezvous variable hash"), 16n, ctl, HASH_ELEM | HASH_STRINGS);
  }
  // Find or create the hashtable entry for this varName
  hentry = hash_search(find_rendezvous_variable$rendezvousHash, varName, HASH_ENTER, found);
  // Initialize to NULL if first time
  if (!found[0]) {
    hentry.varValue = null;
  }
  return hentry.varValue$;
}

/**
 * Estimate the amount of space needed to serialize the list of libraries
 * we have loaded.
 */
export function EstimateLibraryStateSpace(): number {
  let file_scanner: DynamicFileList = null;
  let size: number = 1;
  for (file_scanner = file_list; file_scanner !== null; file_scanner = file_scanner.next) {
    size = add_size(size, strlen(file_scanner.filename) + 1);
  }
  return size;
}

/** Serialize the list of libraries we have loaded to a chunk of memory. */
export function SerializeLibraryState(maxsize: number, start_address_in: Ptr): void {
  let start_address$ = memOf(start_address_in), start_address = offOf(start_address_in);
  let file_scanner: DynamicFileList = null;
  for (file_scanner = file_list; file_scanner !== null; file_scanner = file_scanner.next) {
    let len: number = 0;
    len = strlcpy(ptrTo(start_address$, start_address), file_scanner.filename, maxsize) + 1;
    maxsize -= len;
    start_address += len;
  }
  start_address$.i8[start_address] = 0 /* \x0 */;
}

/** Load every library the serializing backend had loaded. */
export function RestoreLibraryState(start_address_in: Ptr): void {
  let start_address$ = memOf(start_address_in), start_address = offOf(start_address_in);
  while (start_address$.i8[start_address] !== 0 /* \x0 */) {
    internal_load_library(ptrTo(start_address$, start_address));
    start_address += strlen(ptrTo(start_address$, start_address)) + 1;
  }
}
