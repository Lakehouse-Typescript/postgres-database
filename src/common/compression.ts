// compression.c
//
// Shared code for compression methods and specifications.
//
// A compression specification specifies the parameters that should be used
// when performing compression with a specific algorithm. The simplest
// possible compression specification is an integer, which sets the
// compression level.
//
// Otherwise, a compression specification is a comma-separated list of items,
// each having the form keyword or keyword=value.
//
// Currently, the supported keywords are "level", "long", and "workers".
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//     src/common/compression.c
import { pstrdup } from '../backend/utils/mmgr/mcxt.ts';
import { psprintf } from './psprintf.ts';
import { PG_COMPRESSION_GZIP, PG_COMPRESSION_LZ4, PG_COMPRESSION_NONE, PG_COMPRESSION_OPTION_LONG_DISTANCE, PG_COMPRESSION_OPTION_WORKERS, PG_COMPRESSION_ZSTD } from '../include/common/compression.ts';
import { Z_DEFAULT_COMPRESSION } from '../include/zlib.ts';
import { ZSTD_CLEVEL_DEFAULT } from '../include/zstd.ts';
import { pg_strcasecmp } from '../port/pgstrcasecmp.ts';
import { $, Arr, Mem, Ptr, memOf, memcpy, offOf, ptrTo, samePtr } from '../runtime/c.ts';
import { strcmp, strlen, strtol } from '../runtime/libc.ts';
import { palloc, pfree } from '../runtime/memory.ts';
import { ZSTD_maxCLevel, ZSTD_minCLevel } from '../runtime/zstd.ts';
import type { pg_compress_algorithm, pg_compress_specification } from '../include/common/compression.ts';

/**
 * Look up a compression algorithm by archive file extension. Sets *algorithm
 * and returns the length of the non-extension portion of the filename, or -1
 * if the filename does not end with a recognized tar extension.
 */
export function parse_tar_compress_algorithm(fname: Ptr, algorithm: Arr<pg_compress_algorithm>): number {
  const fname_len: number = strlen(fname) | 0;
  if (fname_len >= 4 && strcmp(fname.$add(fname_len + -4), $(".tar")) === 0) {
    algorithm[0] = PG_COMPRESSION_NONE;
    return fname_len - 4;
  } else if (fname_len >= 4 && strcmp(fname.$add(fname_len + -4), $(".tgz")) === 0) {
    algorithm[0] = PG_COMPRESSION_GZIP;
    return fname_len - 4;
  } else if (fname_len >= 7 && strcmp(fname.$add(fname_len + -7), $(".tar.gz")) === 0) {
    algorithm[0] = PG_COMPRESSION_GZIP;
    return fname_len - 7;
  } else if (fname_len >= 8 && strcmp(fname.$add(fname_len + -8), $(".tar.lz4")) === 0) {
    algorithm[0] = PG_COMPRESSION_LZ4;
    return fname_len - 8;
  } else if (fname_len >= 8 && strcmp(fname.$add(fname_len + -8), $(".tar.zst")) === 0) {
    algorithm[0] = PG_COMPRESSION_ZSTD;
    return fname_len - 8;
  }
  return -1;
}

/**
 * Look up a compression algorithm by name. Returns true and sets *algorithm
 * if the name is recognized. Otherwise returns false.
 */
export function parse_compress_algorithm(name: Ptr, algorithm: Arr<pg_compress_algorithm>): boolean {
  if (strcmp(name, $("none")) === 0) {
    algorithm[0] = PG_COMPRESSION_NONE;
  } else if (strcmp(name, $("gzip")) === 0) {
    algorithm[0] = PG_COMPRESSION_GZIP;
  } else if (strcmp(name, $("lz4")) === 0) {
    algorithm[0] = PG_COMPRESSION_LZ4;
  } else if (strcmp(name, $("zstd")) === 0) {
    algorithm[0] = PG_COMPRESSION_ZSTD;
  } else {
    return false;
  }
  return true;
}

/**
 * Get the human-readable name corresponding to a particular compression
 * algorithm.
 */
export function get_compress_algorithm_name(algorithm: pg_compress_algorithm): Ptr {
  switch (algorithm) {
    case PG_COMPRESSION_NONE:
      return $("none");
    case PG_COMPRESSION_GZIP:
      return $("gzip");
    case PG_COMPRESSION_LZ4:
      return $("lz4");
    case PG_COMPRESSION_ZSTD:
      return $("zstd");
  }
  // no default, to provoke compiler warnings if values are added
  return $("???"); // placate compiler
}

/**
 * Parse a compression specification for a specified algorithm.
 *
 * See the file header comments for a brief description of what a compression
 * specification is expected to look like.
 *
 * On return, all fields of the result object will be initialized.
 * In particular, result->parse_error will be NULL if no errors occurred
 * during parsing, and will otherwise contain an appropriate error message.
 * The caller may free this error message string using pfree, if desired.
 * Note, however, even if there's no parse error, the string might not make
 * sense: e.g. for gzip, level=12 is not sensible, but it does parse OK.
 *
 * The compression level is assigned by default if not directly specified
 * by the specification.
 *
 * Use validate_compress_specification() to find out whether a compression
 * specification is semantically sensible.
 */
export function parse_compress_specification(algorithm: pg_compress_algorithm, specification: Ptr, result: pg_compress_specification): void {
  let bare_level: number = 0;
  const bare_level_endp = [null] as Arr<Ptr>;
  // Initial setup of result object.
  result.algorithm = algorithm;
  result.options = 0;
  result.parse_error = null;
  // Assign a default level depending on the compression method.  This may
  // be enforced later.
  switch (result.algorithm) {
    case PG_COMPRESSION_NONE:
      result.level = 0;
      break;
    case PG_COMPRESSION_LZ4:
      result.level = 0; // fast compression mode
      break;
    case PG_COMPRESSION_ZSTD:
      result.level = ZSTD_CLEVEL_DEFAULT;
      break;
    case PG_COMPRESSION_GZIP:
      result.level = Z_DEFAULT_COMPRESSION;
      break;
  }
  // If there is no specification, we're done already.
  if (specification === null) {
    return;
  }
  // As a special case, the specification can be a bare integer.
  bare_level = strtol(specification, bare_level_endp, 10) | 0;
  if (!samePtr(specification, bare_level_endp[0]) && bare_level_endp[0].$i8(0) === 0 /* \x0 */) {
    result.level = bare_level;
    return;
  }
  // Look for comma-separated keyword or keyword=value entries.
  while (true) {
    let kwstart: Ptr = null;
    let kwend$: Mem = null, kwend = 0;
    let vstart: Ptr = null;
    let vend$: Mem = null, vend = 0;
    let kwlen: number = 0;
    let vlen: number = 0;
    let has_value: boolean = false;
    let keyword: Ptr = null;
    let value: Ptr = null;
    // Figure start, end, and length of next keyword and any value.
    kwstart = (kwend$ = memOf(specification), kwend = offOf(specification), specification);
    while (kwend$.i8[kwend] !== 0 /* \x0 */ && kwend$.i8[kwend] !== 44 /* ',' */ && kwend$.i8[kwend] !== 61 /* '=' */) {
      ++kwend;
    }
    kwlen = kwend - kwstart.$o | 0;
    if (kwend$.i8[kwend] !== 61 /* '=' */) {
      vstart = (vend$ = null, vend = 0, null);
      vlen = 0;
      has_value = false;
    } else {
      vstart = (vend$ = kwend$, vend = kwend + 1, vend$ === null ? null : ptrTo(vend$, vend));
      while (vend$.i8[vend] !== 0 /* \x0 */ && vend$.i8[vend] !== 44 /* ',' */) {
        ++vend;
      }
      vlen = vend - vstart.$o | 0;
      has_value = true;
    }
    // Reject empty keyword.
    if (kwlen === 0) {
      result.parse_error = pstrdup($("found empty string where a compression option was expected"));
      break;
    }
    // Extract keyword and value as separate C strings.
    keyword = palloc(kwlen + 1);
    memcpy(keyword, kwstart, kwlen);
    keyword.$m.i8[keyword.$o + kwlen] = 0 /* \x0 */;
    if (!has_value) {
      value = null;
    } else {
      value = palloc(vlen + 1);
      memcpy(value, vstart, vlen);
      value.$m.i8[value.$o + vlen] = 0 /* \x0 */;
    }
    // Handle whatever keyword we found.
    if (strcmp(keyword, $("level")) === 0) {
      result.level = expect_integer_value(keyword, value, result);
      // No need to set a flag in "options", there is a default level
      // set at least thanks to the logic above.
    } else if (strcmp(keyword, $("workers")) === 0) {
      result.workers = expect_integer_value(keyword, value, result);
      result.options = (result.options | PG_COMPRESSION_OPTION_WORKERS) >>> 0;
    } else if (strcmp(keyword, $("long")) === 0) {
      result.long_distance = expect_boolean_value(keyword, value, result);
      result.options = (result.options | PG_COMPRESSION_OPTION_LONG_DISTANCE) >>> 0;
    } else {
      result.parse_error = psprintf("unrecognized compression option: \"%s\"", keyword);
    }
    // Release memory, just to be tidy.
    pfree(keyword);
    if (value !== null) {
      pfree(value);
    }
    // If we got an error or have reached the end of the string, stop.
    //
    // If there is no value, then the end of the keyword might have been
    // the end of the string. If there is a value, then the end of the
    // keyword cannot have been the end of the string, but the end of the
    // value might have been.
    if (result.parse_error !== null || (vend$ === null ? kwend$.i8[kwend] === 0 /* \x0 */ : vend$.i8[vend] === 0 /* \x0 */)) {
      break;
    }
    // Advance to next entry and loop around.
    specification = vend$ === null ? ptrTo(kwend$, kwend + 1) : ptrTo(vend$, vend + 1);
  }
}

/**
 * Parse 'value' as an integer and return the result.
 *
 * If parsing fails, set result->parse_error to an appropriate message
 * and return -1.
 */
export function expect_integer_value(keyword: Ptr, value: Ptr, result: pg_compress_specification): number {
  let ivalue: number = 0;
  const ivalue_endp = [null] as Arr<Ptr>;
  if (value === null) {
    result.parse_error = psprintf("compression option \"%s\" requires a value", keyword);
    return -1;
  }
  ivalue = strtol(value, ivalue_endp, 10) | 0;
  if (samePtr(ivalue_endp[0], value) || ivalue_endp[0].$i8(0) !== 0 /* \x0 */) {
    result.parse_error = psprintf("value for compression option \"%s\" must be an integer", keyword);
    return -1;
  }
  return ivalue;
}

/**
 * Parse 'value' as a boolean and return the result.
 *
 * If parsing fails, set result->parse_error to an appropriate message
 * and return -1.  The caller must check result->parse_error to determine if
 * the call was successful.
 *
 * Valid values are: yes, no, on, off, 1, 0.
 *
 * Inspired by ParseVariableBool().
 */
export function expect_boolean_value(keyword: Ptr, value: Ptr, result: pg_compress_specification): boolean {
  if (value === null) {
    return true;
  }
  if (pg_strcasecmp(value, $("yes")) === 0) {
    return true;
  }
  if (pg_strcasecmp(value, $("on")) === 0) {
    return true;
  }
  if (pg_strcasecmp(value, $("1")) === 0) {
    return true;
  }
  if (pg_strcasecmp(value, $("no")) === 0) {
    return false;
  }
  if (pg_strcasecmp(value, $("off")) === 0) {
    return false;
  }
  if (pg_strcasecmp(value, $("0")) === 0) {
    return false;
  }
  result.parse_error = psprintf("value for compression option \"%s\" must be a Boolean value", keyword);
  return false;
}

/**
 * Returns NULL if the compression specification string was syntactically
 * valid and semantically sensible.  Otherwise, returns an error message.
 *
 * Does not test whether this build of PostgreSQL supports the requested
 * compression method.
 */
export function validate_compress_specification(spec: pg_compress_specification): Ptr {
  let min_level: number = 1;
  let max_level: number = 1;
  let default_level: number = 0;
  // If it didn't even parse OK, it's definitely no good.
  if (spec.parse_error !== null) {
    return spec.parse_error;
  }
  // Check that the algorithm expects a compression level and it is within
  // the legal range for the algorithm.
  switch (spec.algorithm) {
    case PG_COMPRESSION_GZIP:
      max_level = 9;
      default_level = Z_DEFAULT_COMPRESSION;
      break;
    case PG_COMPRESSION_LZ4:
      max_level = 12;
      default_level = 0; // fast mode
      break;
    case PG_COMPRESSION_ZSTD:
      max_level = ZSTD_maxCLevel();
      min_level = ZSTD_minCLevel();
      default_level = ZSTD_CLEVEL_DEFAULT;
      break;
    case PG_COMPRESSION_NONE:
      if (spec.level !== 0) {
        return psprintf("compression algorithm \"%s\" does not accept a compression level", get_compress_algorithm_name(spec.algorithm));
      }
      break;
  }
  if ((spec.level < min_level || spec.level > max_level) && spec.level !== default_level) {
    return psprintf("compression algorithm \"%s\" expects a compression level between %d and %d (default at %d)", get_compress_algorithm_name(spec.algorithm), min_level, max_level, default_level);
  }
  // Of the compression algorithms that we currently support, only zstd
  // allows parallel workers.
  if ((spec.options & PG_COMPRESSION_OPTION_WORKERS) !== 0 && spec.algorithm !== PG_COMPRESSION_ZSTD) {
    return psprintf("compression algorithm \"%s\" does not accept a worker count", get_compress_algorithm_name(spec.algorithm));
  }
  // Of the compression algorithms that we currently support, only zstd
  // supports long-distance mode.
  if ((spec.options & PG_COMPRESSION_OPTION_LONG_DISTANCE) !== 0 && spec.algorithm !== PG_COMPRESSION_ZSTD) {
    return psprintf("compression algorithm \"%s\" does not support long-distance mode", get_compress_algorithm_name(spec.algorithm));
  }
  return null;
}
