// scansup.c
//   scanner support routines used by the core lexer
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/parser/scansup.c
import { errcode, errmsg } from '../utils/error/elog.ts';
import { pg_database_encoding_max_length, pg_mbcliplen } from '../utils/mb/mbutils.ts';
import { NAMEDATALEN } from '../../include/pg_config_manual.ts';
import { _ISupper } from '../../include/system.ts';
import { Ptr, toInt8 } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import { __ctype_b_loc, tolower } from '../../runtime/libc.ts';
import { palloc } from '../../runtime/memory.ts';

/** For error reports. */
const $c = 'scansup.c';

/**
 * downcase_truncate_identifier() --- do appropriate downcasing and
 * truncation of an unquoted identifier.  Optionally warn of truncation.
 *
 * Returns a palloc'd string containing the adjusted identifier.
 *
 * Note: in some usages the passed string is not null-terminated.
 *
 * Note: the API of this function is designed to allow for downcasing
 * transformations that increase the string length, but we don't yet
 * support that.  If you want to implement it, you'll need to fix
 * SplitIdentifierString() in utils/adt/varlena.c.
 */
export function downcase_truncate_identifier(ident: Ptr, len: number, warn: boolean): Ptr {
  return downcase_identifier(ident, len, warn, true);
}

/** a workhorse for downcase_truncate_identifier */
export function downcase_identifier(ident: Ptr, len: number, warn: boolean, truncate: boolean): Ptr {
  let result: Ptr = null;
  let i: number = 0;
  let enc_is_single_byte: boolean = false;
  result = palloc(len + 1);
  enc_is_single_byte = pg_database_encoding_max_length() === 1;
  // SQL99 specifies Unicode-aware case normalization, which we don't yet
  // have the infrastructure for.  Instead we use tolower() to provide a
  // locale-aware translation.  However, there are some locales where this
  // is not right either (eg, Turkish may do strange things with 'i' and
  // 'I').  Our current compromise is to use tolower() for characters with
  // the high bit set, as long as they aren't part of a multi-byte
  // character, and use an ASCII-only downcasing for 7-bit characters.
  for (i = 0; i < len; i++) {
    let ch: number = ident.$m.i8[ident.$o + i] & 0xff;
    if (ch >= 65 /* 'A' */ && ch <= 90 /* 'Z' */) {
      ch = ch + 32 & 0xff;
    } else if (enc_is_single_byte && (ch & 0x80) !== 0 && (__ctype_b_loc()[0][ch] & _ISupper) !== 0) {
      ch = tolower(ch) & 0xff;
    }
    result.$m.i8[result.$o + i] = toInt8(ch);
  }
  result.$m.i8[result.$o + i] = 0 /* \x0 */;
  if (i >= NAMEDATALEN && truncate) {
    truncate_identifier(result, i, warn);
  }
  return result;
}

/**
 * truncate_identifier() --- truncate an identifier to NAMEDATALEN-1 bytes.
 *
 * The given string is modified in-place, if necessary.  A warning is
 * issued if requested.
 *
 * We require the caller to pass in the string length since this saves a
 * strlen() call in some common usages.
 */
export function truncate_identifier(ident: Ptr, len: number, warn: boolean): void {
  if (len >= NAMEDATALEN) {
    len = pg_mbcliplen(ident, len, NAMEDATALEN - 1);
    if (warn) {
      ereport(18, $c, 99, 'truncate_identifier')?.(errcode(34103428), errmsg("identifier \"%s\" will be truncated to \"%.*s\"", ident, len, ident));
    }
    ident.$m.i8[ident.$o + len] = 0 /* \x0 */;
  }
}

/**
 * scanner_isspace() --- return true if flex scanner considers char whitespace
 *
 * This should be used instead of the potentially locale-dependent isspace()
 * function when it's important to match the lexer's behavior.
 *
 * In principle we might need similar functions for isalnum etc, but for the
 * moment only isspace seems needed.
 */
export function scanner_isspace(ch: number): boolean {
  // This must match scan.l's list of {space} characters
  if (ch === 32 /* ' ' */ || ch === 9 /* \x9 */ || ch === 10 /* \xa */ || ch === 13 /* \xd */ || ch === 11 /* \xb */ || ch === 12 /* \xc */) {
    return true;
  }
  return false;
}
