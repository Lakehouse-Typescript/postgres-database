// quotes.c
//   string quoting and escaping functions
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/port/quotes.c
import { Ptr } from '../runtime/c.ts';
import { malloc, strlen } from '../runtime/libc.ts';

/**
 * Escape (by doubling) any single quotes or backslashes in given string
 *
 * Note: this is used to process postgresql.conf entries and to quote
 * string literals in pg_basebackup for writing the recovery configuration.
 * Since postgresql.conf strings are defined to treat backslashes as escapes,
 * we have to double backslashes here.
 *
 * Since this function is only used for parsing or creating configuration
 * files, we do not care about encoding considerations.
 *
 * Returns a malloced() string that it's the responsibility of the caller
 * to free.
 */
export function escape_single_quotes_ascii(src: Ptr): Ptr {
  const len: number = strlen(src) | 0;
  let i: number = 0;
  let j: number = 0;
  const result: Ptr = malloc(len * 2 + 1);
  if (result === null) {
    return null;
  }
  for (i = 0, j = 0; i < len; i++) {
    if (src.$m.i8[src.$o + i] === 39 /* ''' */ || src.$m.i8[src.$o + i] === 92 /* '\' */ && true) {
      result.$m.i8[result.$o + j++] = src.$m.i8[src.$o + i];
    }
    result.$m.i8[result.$o + j++] = src.$m.i8[src.$o + i];
  }
  result.$m.i8[result.$o + j] = 0 /* \x0 */;
  return result;
}
