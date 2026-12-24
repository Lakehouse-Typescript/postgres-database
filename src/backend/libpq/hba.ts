// hba.c
//   Routines to handle host based authentication (that's the scheme
//   wherein you authenticate a user by seeing what IP address the system
//   says he comes from and choosing authentication method based on it).
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/libpq/hba.c
import { check_oauth_validator, valid_oauth_hba_option_name } from './auth-oauth.ts';
import { lappend, list_make1_impl } from '../nodes/list.ts';
import { EnableSSL } from '../postmaster/postmaster.ts';
import { pg_regcomp } from '../regex/regcomp.ts';
import { pg_regerror } from '../regex/regerror.ts';
import { pg_regexec } from '../regex/regexec.ts';
import { pg_regfree } from '../regex/regfree.ts';
import { am_db_walsender, am_walsender } from '../replication/walsender.ts';
import { AllocateFile, FreeFile } from '../storage/file/fd.ts';
import { get_role_oid, is_member_of_role_nosuper } from '../utils/adt/acl.ts';
import { errcode, errcode_for_file_access, errcontext_msg, errhint, errmsg, error_context_stack, set_error_context_stack } from '../utils/error/elog.ts';
import { pg_mb2wchar_with_len } from '../utils/mb/mbutils.ts';
import { AbsoluteConfigLocation, GetConfFilesInDir } from '../utils/misc/conffiles.ts';
import { HbaFileName, IdentFileName } from '../utils/misc/guc_tables.ts';
import { CurrentMemoryContext, MemoryContextDelete, PostmasterContext, pstrdup } from '../utils/mmgr/mcxt.ts';
import { pg_freeaddrinfo_all, pg_getaddrinfo_all, pg_getnameinfo_all } from '../../common/ip.ts';
import { pg_get_line_append } from '../../common/pg_get_line.ts';
import { psprintf } from '../../common/psprintf.ts';
import { pg_strip_crlf } from '../../common/string.ts';
import { appendStringInfoChar, appendStringInfoString, initStringInfo, resetStringInfo } from '../../common/stringinfo.ts';
import { STATUS_ERROR, STATUS_OK } from '../../include/c.ts';
import { C_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { AuthToken, HbaLine, IdentLine, TokenizedAuthLine, clientCertCA, clientCertCN, clientCertDN, clientCertFull, ctHost, ctHostGSS, ctHostNoGSS, ctHostNoSSL, ctHostSSL, ctLocal, ipCmpAll, ipCmpMask, ipCmpSameHost, ipCmpSameNet, uaCert, uaGSS, uaIdent, uaImplicitReject, uaLDAP, uaMD5, uaOAuth, uaPAM, uaPassword, uaPeer, uaReject, uaSCRAM, uaSSPI, uaTrust } from '../../include/libpq/hba.ts';
import { T_List } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_head, list_length, list_make_ptr_cell, list_nth_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { REG_ADVANCED, REG_NOMATCH, REG_OKAY, pg_regex_t, pg_regmatch_t } from '../../include/regex/regex.ts';
import { AF_INET, AF_INET6, AF_UNIX, AF_UNSPEC, AI_NUMERICHOST, EAI_NONAME, ENOENT, NI_NAMEREQD, _ISblank, addrinfo, sockaddr, sockaddr_in, sockaddr_in6, sockaddr_storage } from '../../include/system.ts';
import { CONF_FILE_MAX_DEPTH, CONF_FILE_START_DEPTH } from '../../include/utils/conffiles.ts';
import { ErrorContextCallback, LOG } from '../../include/utils/elog.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, allocArray, allocOf, elemAt, firstOf, memOf, memcpy, newBytes, numbers, offOf, ptrTo, rawOf, samePtr, toInt8, typed } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { __ctype_b_loc, atoi, errno, set_errno, strchr, strcmp, strcpy, strlen, strncmp, strstr } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, palloc, pfree } from '../../runtime/memory.ts';
import { feof, ferror } from '../../runtime/stdio.ts';
import { freeaddrinfo, gai_strerror, getaddrinfo, pg_foreach_ifaddr, pg_range_sockaddr, pg_sockaddr_cidr_mask } from '../../runtime/sys.ts';
import type { IPCompareMethod, UserAuth } from '../../include/libpq/hba.ts';
import type { Port } from '../../include/libpq/libpq-be.ts';
import type { SockAddr } from '../../include/libpq/pqcomm.ts';
import type { pg_wchar } from '../../include/mb/pg_wchar.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { FILE } from '../../runtime/stdio.ts';

/** callback data for check_network_callback */
export class check_network_data extends Struct {
  /** test method */
  method: IPCompareMethod = 0;
  /** client's actual address */
  raddr: SockAddr = null;
  /** set to true if match */
  result: boolean = false;
  $copy(s: any): void { this.method = s.method; this.raddr = s.raddr; this.result = s.result; }
  $clear(): void { this.method = 0; this.raddr = null; this.result = false; }
  static at(p: check_network_data, i: number): check_network_data { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["method", 0, "e32", 0], ["raddr", 8, "ptr", 0], ["result", 16, "bool", 0]];
}

export class tokenize_error_callback_arg extends Struct {
  filename: Ptr = null;
  linenum: number = 0;
  $copy(s: any): void { this.filename = s.filename; this.linenum = s.linenum; }
  $clear(): void { this.filename = null; this.linenum = 0; }
  static at(p: tokenize_error_callback_arg, i: number): tokenize_error_callback_arg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["filename", 0, "ptr", 0], ["linenum", 8, "i32", 0]];
}

/** For error reports. */
const $c = 'hba.c';

// callback data for check_network_callback
// test method
// client's actual address
// set to true if match
// Memory context holding the list of TokenizedAuthLines when parsing
// HBA or ident configuration files.  This is created when opening the first
// file (depth of CONF_FILE_START_DEPTH).
export let tokenize_context: MemoryContextData = null;
export function set_tokenize_context(v: MemoryContextData): MemoryContextData { return (tokenize_context = v); }

// pre-parsed content of HBA config file: list of HbaLine structs.
// parsed_hba_context is the memory context where it lives.
export let parsed_hba_lines: List = null;
export function set_parsed_hba_lines(v: List): List { return (parsed_hba_lines = v); }

export let parsed_hba_context: MemoryContextData = null;
export function set_parsed_hba_context(v: MemoryContextData): MemoryContextData { return (parsed_hba_context = v); }

// pre-parsed content of ident mapping file: list of IdentLine structs.
// parsed_ident_context is the memory context where it lives.
export let parsed_ident_lines: List = null;
export function set_parsed_ident_lines(v: List): List { return (parsed_ident_lines = v); }

export let parsed_ident_context: MemoryContextData = null;
export function set_parsed_ident_context(v: MemoryContextData): MemoryContextData { return (parsed_ident_context = v); }

// The following character array represents the names of the authentication
// methods that are supported by PostgreSQL.
//
// Note: keep this in sync with the UserAuth enum in hba.h.
export const UserAuthName: Arr<Ptr> = [$("reject"), $("implicit reject"), $("trust"), $("ident"), $("password"), $("md5"), $("scram-sha-256"), $("gss"), $("sspi"), $("pam"), $("bsd"), $("ldap"), $("cert"), $("peer"), $("oauth")];

// Not a user-visible option

/** Make sure UserAuthName[] tracks additions to the UserAuth enum */
export function pg_isblank(c: number): boolean {
  // don't accept non-ASCII data
  return (c & 0xff & 0x80) === 0 && (__ctype_b_loc()[0][c] & _ISblank) !== 0;
}

/**
 * Grab one token out of the string pointed to by *lineptr.
 *
 * Tokens are strings of non-blank characters bounded by blank characters,
 * commas, beginning of line, and end of line.  Blank means space or tab.
 *
 * Tokens can be delimited by double quotes (this allows the inclusion of
 * commas, blanks, and '#', but not newlines).  As in SQL, write two
 * double-quotes to represent a double quote.
 *
 * Comments (started by an unquoted '#') are skipped, i.e. the remainder
 * of the line is ignored.
 *
 * (Note that line continuation processing happens before tokenization.
 * Thus, if a continuation occurs within quoted text or a comment, the
 * quoted text or comment is considered to continue to the next line.)
 *
 * The token, if any, is returned into buf (replacing any previous
 * contents), and *lineptr is advanced past the token.
 *
 * Also, we set *initial_quote to indicate whether there was quoting before
 * the first character.  (We use that to prevent "@x" from being treated
 * as a file inclusion request.  Note that @"x" should be so treated;
 * we want to allow that to support embedded spaces in file paths.)
 *
 * We set *terminating_comma to indicate whether the token is terminated by a
 * comma (which is not returned, nor advanced over).
 *
 * The only possible error condition is lack of terminating quote, but we
 * currently do not detect that, but just return the rest of the line.
 *
 * If successful: store dequoted token in buf and return true.
 * If no more tokens on line: set buf to empty and return false.
 */
export function next_token(lineptr: Arr<Ptr>, buf: StringInfoData, initial_quote: Arr<boolean>, terminating_comma: Arr<boolean>): boolean {
  let c: number = 0;
  let in_quote: boolean = false;
  let was_quote: boolean = false;
  let saw_quote: boolean = false;
  // Initialize output parameters
  resetStringInfo(buf);
  initial_quote[0] = false;
  terminating_comma[0] = false;
  // Move over any whitespace and commas preceding the next token
  while ((c = (lineptr[0] = lineptr[0].$add(1), lineptr[0].$add(-1)).$i8(0)) !== 0 /* \x0 */ && (pg_isblank(toInt8(c)) || c === 44 /* ',' */)) {
  }
  // Build a token in buf of next characters up to EOL, unquoted comma, or
  // unquoted whitespace.
  while (c !== 0 /* \x0 */ && (!pg_isblank(toInt8(c)) || in_quote)) {
    // skip comments to EOL
    if (c === 35 /* '#' */ && !in_quote) {
      while ((c = (lineptr[0] = lineptr[0].$add(1), lineptr[0].$add(-1)).$i8(0)) !== 0 /* \x0 */) {
      }
      break;
    }
    // we do not pass back a terminating comma in the token
    if (c === 44 /* ',' */ && !in_quote) {
      terminating_comma[0] = true;
      break;
    }
    if (c !== 34 /* '"' */ || was_quote) {
      appendStringInfoChar(buf, toInt8(c));
    }
    // Literal double-quote is two double-quotes
    if (in_quote && c === 34 /* '"' */) {
      was_quote = !was_quote;
    } else {
      was_quote = false;
    }
    if (c === 34 /* '"' */) {
      in_quote = !in_quote;
      saw_quote = true;
      if (buf.len === 0) {
        initial_quote[0] = true;
      }
    }
    c = (lineptr[0] = lineptr[0].$add(1), lineptr[0].$add(-1)).$i8(0);
  }
  // Un-eat the char right after the token (critical in case it is '\0',
  // else next call will read past end of string).
  lineptr[0] = lineptr[0].$add(-1);
  return saw_quote || buf.len > 0;
}

/** Construct a palloc'd AuthToken struct, copying the given string. */
export function make_auth_token(token: Ptr, quoted: boolean): AuthToken {
  let authtoken: AuthToken = null;
  let toklen: number = 0;
  toklen = strlen(token) | 0;
  // we copy string into same palloc block as the struct
  authtoken = allocOf(AuthToken, AuthToken.$size + toklen + 1);
  authtoken.string = rawOf(authtoken).$add(AuthToken.$size);
  authtoken.quoted = quoted;
  authtoken.regex = null;
  memcpy(authtoken.string, token, toklen + 1);
  return authtoken;
}

/**
 * Free an AuthToken, that may include a regular expression that needs
 * to be cleaned up explicitly.
 */
export function free_auth_token(token: AuthToken): void {
  if (token.regex !== null) {
    pg_regfree(token.regex);
  }
}

/** Copy a AuthToken struct into freshly palloc'd memory. */
export function copy_auth_token(in_: AuthToken): AuthToken {
  const out: AuthToken = make_auth_token(in_.string, in_.quoted);
  return out;
}

/**
 * Compile the regular expression and store it in the AuthToken given in
 * input.  Returns the result of pg_regcomp().  On error, the details are
 * stored in "err_msg".
 */
export function regcomp_auth_token(token: AuthToken, filename: Ptr, line_num: number, err_msg: Arr<Ptr>, elevel: number): number {
  let wstr: Arr<pg_wchar> = null;
  let wlen: number = 0;
  let rc: number = 0;
  if (token.string.$i8(0) !== 47 /* \x2f */) {
    return 0; // nothing to compile
  }
  token.regex = new pg_regex_t();
  wstr = numbers(Uint32Array, strlen(token.string.$add(1)) + 1);
  wlen = pg_mb2wchar_with_len(token.string.$add(1), wstr, strlen(token.string.$add(1)) | 0);
  rc = pg_regcomp(token.regex, wstr, wlen, REG_ADVANCED, C_COLLATION_OID);
  if (rc) {
    const errstr = newBytes(100);
    pg_regerror(rc, token.regex, errstr, 100);
    ereport(elevel, $c, 323, 'regcomp_auth_token')?.(errcode(302252162), errmsg("invalid regular expression \"%s\": %s", token.string.$add(1), errstr), errcontext_msg("line %d of configuration file \"%s\"", line_num, filename));
    err_msg[0] = psprintf("invalid regular expression \"%s\": %s", token.string.$add(1), errstr);
  }
  pfree(typed(wstr, "u32"));
  return rc;
}

/**
 * Execute a regular expression computed in an AuthToken, checking for a match
 * with the string specified in "match".  The caller may optionally give an
 * array to store the matches.  Returns the result of pg_regexec().
 */
export function regexec_auth_token(match: Ptr, token: AuthToken, nmatch: number, pmatch: pg_regmatch_t): number {
  let wmatchstr: Arr<pg_wchar> = null;
  let wmatchlen: number = 0;
  let r: number = 0;
  wmatchstr = numbers(Uint32Array, strlen(match) + 1);
  wmatchlen = pg_mb2wchar_with_len(match, wmatchstr, strlen(match) | 0);
  r = pg_regexec(token.regex, wmatchstr, wmatchlen, 0, null, nmatch, pmatch, 0);
  pfree(typed(wmatchstr, "u32"));
  return r;
}

/**
 * Tokenize one HBA field from a line, handling file inclusion and comma lists.
 *
 * filename: current file's pathname (needed to resolve relative pathnames)
 * *lineptr: current line pointer, which will be advanced past field
 *
 * In event of an error, log a message at ereport level elevel, and also
 * set *err_msg to a string describing the error.  Note that the result
 * may be non-NIL anyway, so *err_msg must be tested to determine whether
 * there was an error.
 *
 * The result is a List of AuthToken structs, one for each token in the field,
 * or NIL if we reached EOL.
 */
export function next_field_expand(filename: Ptr, lineptr: Arr<Ptr>, elevel: number, depth: number, err_msg: Arr<Ptr>): List {
  const trailing_comma = [false];
  const initial_quote = [false];
  let tokens: List = null;
  const buf = new StringInfoData();
  initStringInfo(buf);
  do {
    if (!next_token(lineptr, buf, initial_quote, trailing_comma)) {
      break;
    }
    // Is this referencing a file?
    if (!initial_quote[0] && buf.len > 1 && buf.data.$i8(0) === 64 /* '@' */) {
      tokens = tokenize_expand_file(tokens, filename, buf.data.$add(1), elevel, depth + 1, err_msg);
    } else {
      let oldcxt: MemoryContextData = null;
      // lappend() may do its own allocations, so move to the context
      // for the list of tokens.
      oldcxt = MemoryContextSwitchTo(tokenize_context);
      tokens = lappend(tokens, make_auth_token(buf.data, initial_quote[0]));
      MemoryContextSwitchTo(oldcxt);
    }
  } while (trailing_comma[0] && err_msg[0] === null);
  pfree(buf.data);
  return tokens;
}

/**
 * tokenize_include_file
 *   Include a file from another file into an hba "field".
 *
 * Opens and tokenises a file included from another authentication file
 * with one of the include records ("include", "include_if_exists" or
 * "include_dir"), and assign all values found to an existing list of
 * list of AuthTokens.
 *
 * All new tokens are allocated in the memory context dedicated to the
 * tokenization, aka tokenize_context.
 *
 * If missing_ok is true, ignore a missing file.
 *
 * In event of an error, log a message at ereport level elevel, and also
 * set *err_msg to a string describing the error.  Note that the result
 * may be non-NIL anyway, so *err_msg must be tested to determine whether
 * there was an error.
 */
export function tokenize_include_file(outer_filename: Ptr, inc_filename: Ptr, tok_lines: Arr<List>, elevel: number, depth: number, missing_ok: boolean, err_msg: Arr<Ptr>): void {
  let inc_fullname: Ptr = null;
  let inc_file: FILE = null;
  inc_fullname = AbsoluteConfigLocation(inc_filename, outer_filename);
  inc_file = open_auth_file(inc_fullname, elevel, depth, err_msg);
  if (inc_file === null) {
    if (errno === ENOENT && missing_ok) {
      ereport(elevel, $c, 454, 'tokenize_include_file')?.(errmsg("skipping missing authentication file \"%s\"", inc_fullname));
      err_msg[0] = null;
      pfree(inc_fullname);
      return;
    }
    // error in err_msg, so leave and report
    pfree(inc_fullname);
    return;
  }
  tokenize_auth_file(inc_fullname, inc_file, tok_lines, elevel, depth);
  free_auth_file(inc_file, depth);
  pfree(inc_fullname);
}

/**
 * tokenize_expand_file
 *   Expand a file included from another file into an hba "field"
 *
 * Opens and tokenises a file included from another HBA config file with @,
 * and returns all values found therein as a flat list of AuthTokens.  If a
 * @-token or include record is found, recursively expand it.  The newly
 * read tokens are appended to "tokens" (so that foo,bar,@baz does what you
 * expect).  All new tokens are allocated in the memory context dedicated
 * to the list of TokenizedAuthLines, aka tokenize_context.
 *
 * In event of an error, log a message at ereport level elevel, and also
 * set *err_msg to a string describing the error.  Note that the result
 * may be non-NIL anyway, so *err_msg must be tested to determine whether
 * there was an error.
 */
export function tokenize_expand_file(tokens: List, outer_filename: Ptr, inc_filename: Ptr, elevel: number, depth: number, err_msg: Arr<Ptr>): List {
  let inc_fullname: Ptr = null;
  let inc_file: FILE = null;
  const inc_lines = [null] as Arr<List>;
  let inc_line: ListCell = null;
  inc_fullname = AbsoluteConfigLocation(inc_filename, outer_filename);
  inc_file = open_auth_file(inc_fullname, elevel, depth, err_msg);
  if (inc_file === null) {
    // error already logged
    pfree(inc_fullname);
    return tokens;
  }
  // There is possible recursion here if the file contains @ or an include
  // record.
  tokenize_auth_file(inc_fullname, inc_file, inc_lines, elevel, depth);
  pfree(inc_fullname);
  // Move all the tokens found in the file to the tokens list.  These are
  // already saved in tokenize_context.
  for (let inc_line__state = { l: inc_lines[0], i: 0 } as ForEachState; inc_line__state.l !== null && inc_line__state.i < inc_line__state.l.length ? (inc_line = ListCell.at(inc_line__state.l.elements, inc_line__state.i), 1) : (inc_line = null, 0); inc_line__state.i++) {
    const tok_line: TokenizedAuthLine = inc_line.ptr_value;
    let inc_field: ListCell = null;
    // If any line has an error, propagate that up to caller
    if (tok_line.err_msg) {
      err_msg[0] = pstrdup(tok_line.err_msg);
      break;
    }
    for (let inc_field__state = { l: tok_line.fields, i: 0 } as ForEachState; inc_field__state.l !== null && inc_field__state.i < inc_field__state.l.length ? (inc_field = ListCell.at(inc_field__state.l.elements, inc_field__state.i), 1) : (inc_field = null, 0); inc_field__state.i++) {
      const inc_tokens: List = inc_field.ptr_value;
      let inc_token: ListCell = null;
      for (let inc_token__state = { l: inc_tokens, i: 0 } as ForEachState; inc_token__state.l !== null && inc_token__state.i < inc_token__state.l.length ? (inc_token = ListCell.at(inc_token__state.l.elements, inc_token__state.i), 1) : (inc_token = null, 0); inc_token__state.i++) {
        const token: AuthToken = inc_token.ptr_value;
        let oldcxt: MemoryContextData = null;
        // lappend() may do its own allocations, so move to the
        // context for the list of tokens.
        oldcxt = MemoryContextSwitchTo(tokenize_context);
        tokens = lappend(tokens, token);
        MemoryContextSwitchTo(oldcxt);
      }
    }
  }
  free_auth_file(inc_file, depth);
  return tokens;
}

/**
 * free_auth_file
 *   Free a file opened by open_auth_file().
 */
export function free_auth_file(file: FILE, depth: number): void {
  FreeFile(file);
  // If this is the last cleanup, remove the tokenization context
  if (depth === CONF_FILE_START_DEPTH) {
    MemoryContextDelete(tokenize_context);
    tokenize_context = null;
  }
}

/**
 * open_auth_file
 *   Open the given file.
 *
 * filename: the absolute path to the target file
 * elevel: message logging level
 * depth: recursion level when opening the file
 * err_msg: details about the error
 *
 * Return value is the opened file.  On error, returns NULL with details
 * about the error stored in "err_msg".
 */
export function open_auth_file(filename: Ptr, elevel: number, depth: number, err_msg: Arr<Ptr>): FILE {
  let file: FILE = null;
  // Reject too-deep include nesting depth.  This is just a safety check to
  // avoid dumping core due to stack overflow if an include file loops back
  // to itself.  The maximum nesting depth is pretty arbitrary.
  if (depth > CONF_FILE_MAX_DEPTH) {
    ereport(elevel, $c, 605, 'open_auth_file')?.(errcode_for_file_access(), errmsg("could not open file \"%s\": maximum nesting depth exceeded", filename));
    if (err_msg) {
      err_msg[0] = psprintf("could not open file \"%s\": maximum nesting depth exceeded", filename);
    }
    return null;
  }
  file = AllocateFile(filename, $("r"));
  if (file === null) {
    const save_errno: number = errno;
    ereport(elevel, $c, 620, 'open_auth_file')?.(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", filename));
    if (err_msg) {
      set_errno(save_errno);
      err_msg[0] = psprintf("could not open file \"%s\": %m", filename);
    }
    // the caller may care about some specific errno
    set_errno(save_errno);
    return null;
  }
  // When opening the top-level file, create the memory context used for the
  // tokenization.  This will be closed with this file when coming back to
  // this level of cleanup.
  if (depth === CONF_FILE_START_DEPTH) {
    // A context may be present, but assume that it has been eliminated
    // already.
    tokenize_context = AllocSetContextCreateInternal(CurrentMemoryContext, $("tokenize_context"), 0, 1024, 8388608);
  }
  return file;
}

/** error context callback for tokenize_auth_file() */
export function tokenize_error_callback(arg: any): void {
  const callback_arg: tokenize_error_callback_arg = arg;
  errcontext_msg("line %d of configuration file \"%s\"", callback_arg.linenum, callback_arg.filename);
}

/**
 * tokenize_auth_file
 *   Tokenize the given file.
 *
 * The output is a list of TokenizedAuthLine structs; see the struct definition
 * in libpq/hba.h.  This is the central piece in charge of parsing the
 * authentication files.  All the operations of this function happen in its own
 * local memory context, easing the cleanup of anything allocated here.  This
 * matters a lot when reloading authentication files in the postmaster.
 *
 * filename: the absolute path to the target file
 * file: the already-opened target file
 * tok_lines: receives output list, saved into tokenize_context
 * elevel: message logging level
 * depth: level of recursion when tokenizing the target file
 *
 * Errors are reported by logging messages at ereport level elevel and by
 * adding TokenizedAuthLine structs containing non-null err_msg fields to the
 * output list.
 */
export function tokenize_auth_file(filename: Ptr, file: FILE, tok_lines: Arr<List>, elevel: number, depth: number): void {
  let tok_line: TokenizedAuthLine = null;
  let oldcxt: MemoryContextData = null;
  let lineptr = [null] as Arr<Ptr>;
  let current_line: List = null;
  let err_msg = [null] as Arr<Ptr>;
  let last_backslash_buflen: number = 0;
  let continuations: number = 0;
  let line_number: number = 1;
  let linecxt: MemoryContextData = null;
  let funccxt: MemoryContextData = null; // context of this function's caller
  const callback_arg = new tokenize_error_callback_arg();
  callback_arg.filename = filename;
  callback_arg.linenum = line_number;
  const tokenerrcontext = new ErrorContextCallback();
  tokenerrcontext.callback = tokenize_error_callback;
  tokenerrcontext.arg = callback_arg;
  tokenerrcontext.previous = error_context_stack;
  set_error_context_stack(tokenerrcontext);
  // Do all the local tokenization in its own context, to ease the cleanup
  // of any memory allocated while tokenizing.
  linecxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("tokenize_auth_file"), 0, 1024, 8192);
  funccxt = MemoryContextSwitchTo(linecxt);
  const buf = new StringInfoData();
  initStringInfo(buf);
  if (depth === CONF_FILE_START_DEPTH) {
    tok_lines[0] = null;
  }
  while (feof(file) === 0 && ferror(file) === 0) {
    next_line: {
      process_line: {
        current_line = null;
        err_msg[0] = null;
        last_backslash_buflen = 0;
        continuations = 0;
        // Collect the next input line, handling backslash continuations
        resetStringInfo(buf);
        while (pg_get_line_append(file, buf, null)) {
          // Strip trailing newline, including \r in case we're on Windows
          buf.len = pg_strip_crlf(buf.data);
          // Check for backslash continuation.  The backslash must be after
          // the last place we found a continuation, else two backslashes
          // followed by two \n's would behave surprisingly.
          if (buf.len > last_backslash_buflen && buf.data.$i8(buf.len - 1) === 92 /* '\' */) {
            // Continuation, so strip it and keep reading
            buf.data.$put(--buf.len, 0 /* \x0 */);
            last_backslash_buflen = buf.len;
            continuations++;
            continue;
          }
          // Nope, so we have the whole line
          break;
        }
        if (ferror(file)) {
          // I/O error!
          const save_errno: number = errno;
          ereport(elevel, $c, 763, 'tokenize_auth_file')?.(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", filename));
          set_errno(save_errno);
          err_msg[0] = psprintf("could not read file \"%s\": %m", filename);
          break;
        }
        // Parse fields
        lineptr[0] = buf.data;
        while (lineptr[0].$i8(0) !== 0 && err_msg[0] === null) {
          let current_field: List = null;
          current_field = next_field_expand(filename, lineptr, elevel, depth, err_msg);
          // add field to line, unless we are at EOL or comment start
          if (current_field !== null) {
            // lappend() may do its own allocations, so move to the
            // context for the list of tokens.
            oldcxt = MemoryContextSwitchTo(tokenize_context);
            current_line = lappend(current_line, current_field);
            MemoryContextSwitchTo(oldcxt);
          }
        }
        // Reached EOL; no need to emit line to TokenizedAuthLine list if it's
        // boring.
        if (current_line === null && err_msg[0] === null) {
          break next_line;
        }
        // If the line is valid, check if that's an include directive
        if (err_msg[0] === null && list_length(current_line) === 2) {
          let first: AuthToken = null;
          let second: AuthToken = null;
          first = list_nth_cell(list_nth_cell(current_line, 0).ptr_value, 0).ptr_value;
          second = list_nth_cell(list_nth_cell(current_line, 1).ptr_value, 0).ptr_value;
          if (strcmp(first.string, $("include")) === 0) {
            tokenize_include_file(filename, second.string, tok_lines, elevel, depth + 1, false, err_msg);
            if (err_msg[0]) {
              break process_line;
            }
            // tokenize_auth_file() has taken care of creating the
            // TokenizedAuthLines.
            break next_line;
          } else if (strcmp(first.string, $("include_dir")) === 0) {
            let filenames: Arr<Ptr> = null;
            const dir_name: Ptr = second.string;
            const num_filenames = [0];
            filenames = GetConfFilesInDir(dir_name, filename, elevel, num_filenames, err_msg);
            if (filenames === null) {
              // the error is in err_msg, so create an entry
              break process_line;
            }
            const err_buf = new StringInfoData();
            initStringInfo(err_buf);
            for (let i: number = 0; i < num_filenames[0]; i++) {
              tokenize_include_file(filename, filenames[i], tok_lines, elevel, depth + 1, false, err_msg);
              // cumulate errors if any
              if (err_msg[0]) {
                if (err_buf.len > 0) {
                  appendStringInfoChar(err_buf, 10 /* \xa */);
                }
                appendStringInfoString(err_buf, err_msg[0]);
              }
            }
            // clean up things
            for (let i: number = 0; i < num_filenames[0]; i++) {
              pfree(filenames[i]);
            }
            pfree(filenames);
            // If there were no errors, the line is fully processed,
            // bypass the general TokenizedAuthLine processing.
            if (err_buf.len === 0) {
              break next_line;
            }
            // Otherwise, process the cumulated errors, if any.
            err_msg[0] = err_buf.data;
            break process_line;
          } else if (strcmp(first.string, $("include_if_exists")) === 0) {
            tokenize_include_file(filename, second.string, tok_lines, elevel, depth + 1, true, err_msg);
            if (err_msg[0]) {
              break process_line;
            }
            // tokenize_auth_file() has taken care of creating the
            // TokenizedAuthLines.
            break next_line;
          }
        }
      }
      // General processing: report the error if any and emit line to the
      // TokenizedAuthLine.  This is saved in the memory context dedicated
      // to this list.
      oldcxt = MemoryContextSwitchTo(tokenize_context);
      tok_line = new TokenizedAuthLine();
      tok_line.fields = current_line;
      tok_line.file_name = pstrdup(filename);
      tok_line.line_num = line_number;
      tok_line.raw_line = pstrdup(buf.data);
      tok_line.err_msg = err_msg[0] ? pstrdup(err_msg[0]) : null;
      tok_lines[0] = lappend(tok_lines[0], tok_line);
      MemoryContextSwitchTo(oldcxt);
    }
    line_number += continuations + 1;
    callback_arg.linenum = line_number;
  }
  MemoryContextSwitchTo(funccxt);
  MemoryContextDelete(linecxt);
  set_error_context_stack(tokenerrcontext.previous);
}

/**
 * Does user belong to role?
 *
 * userid is the OID of the role given as the attempted login identifier.
 * We check to see if it is a member of the specified role name.
 */
export function is_member(userid: Oid, role: Ptr): boolean {
  let roleid: Oid = 0;
  if (userid === 0) {
    return false; // if user not exist, say "no"
  }
  roleid = get_role_oid(role, true);
  if (roleid === 0) {
    return false; // if target role not exist, say "no"
  }
  // See if user is directly or indirectly a member of role. For this
  // purpose, a superuser is not considered to be automatically a member of
  // the role, so group auth only applies to explicit membership.
  return is_member_of_role_nosuper(userid, roleid);
}

/**
 * Check AuthToken list for a match to role, allowing group names.
 *
 * Each AuthToken listed is checked one-by-one.  Keywords are processed
 * first (these cannot have regular expressions), followed by regular
 * expressions (if any), the case-insensitive match (if requested) and
 * the exact match.
 */
export function check_role(role: Ptr, roleid: Oid, tokens: List, case_insensitive: boolean): boolean {
  let cell: ListCell = null;
  let tok: AuthToken = null;
  for (let cell__state = { l: tokens, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    tok = cell.ptr_value;
    if (!tok.quoted && tok.string.$i8(0) === 43 /* '+' */) {
      if (is_member(roleid, tok.string.$add(1))) {
        return true;
      }
    } else if (!tok.quoted && strcmp(tok.string, $("all")) === 0) {
      return true;
    } else if (tok.regex !== null) {
      if (regexec_auth_token(role, tok, 0, null) === REG_OKAY) {
        return true;
      }
    } else if (case_insensitive) {
      if (pg_strcasecmp(tok.string, role) === 0) {
        return true;
      }
    } else if (strcmp(tok.string, role) === 0) {
      return true;
    }
  }
  return false;
}

/**
 * Check to see if db/role combination matches AuthToken list.
 *
 * Each AuthToken listed is checked one-by-one.  Keywords are checked
 * first (these cannot have regular expressions), followed by regular
 * expressions (if any) and the exact match.
 */
export function check_db(dbname: Ptr, role: Ptr, roleid: Oid, tokens: List): boolean {
  let cell: ListCell = null;
  let tok: AuthToken = null;
  for (let cell__state = { l: tokens, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    tok = cell.ptr_value;
    if (am_walsender && !am_db_walsender) {
      // physical replication walsender connections can only match
      // replication keyword
      if (!tok.quoted && strcmp(tok.string, $("replication")) === 0) {
        return true;
      }
    } else if (!tok.quoted && strcmp(tok.string, $("all")) === 0) {
      return true;
    } else if (!tok.quoted && strcmp(tok.string, $("sameuser")) === 0) {
      if (strcmp(dbname, role) === 0) {
        return true;
      }
    } else if (!tok.quoted && strcmp(tok.string, $("samegroup")) === 0 || !tok.quoted && strcmp(tok.string, $("samerole")) === 0) {
      if (is_member(roleid, dbname)) {
        return true;
      }
    } else if (!tok.quoted && strcmp(tok.string, $("replication")) === 0) {
      continue;
    // never match this if not walsender
    } else if (tok.regex !== null) {
      if (regexec_auth_token(dbname, tok, 0, null) === REG_OKAY) {
        return true;
      }
    } else if (strcmp(tok.string, dbname) === 0) {
      return true;
    }
  }
  return false;
}

export function ipv4eq(a: sockaddr_in, b: sockaddr_in): boolean {
  return a.$m.getU32(a.$o + 4 /* sin_addr.s_addr */) === b.$m.getU32(b.$o + 4 /* sin_addr.s_addr */);
}

export function ipv6eq(a: sockaddr_in6, b: sockaddr_in6): boolean {
  let i: number = 0;
  for (i = 0; i < 16; i++) {
    if (a.sin6_addr.__in6_u.__u6_addr8$at(i) !== b.sin6_addr.__in6_u.__u6_addr8$at(i)) {
      return false;
    }
  }
  return true;
}

/** Check whether host name matches pattern. */
export function hostname_match(pattern: Ptr, actual_hostname: Ptr): boolean {
  if (pattern.$m.i8[pattern.$o] === 46 /* '.' */) {
    // suffix match
    const plen: number = strlen(pattern);
    const hlen: number = strlen(actual_hostname);
    if (hlen < plen) {
      return false;
    }
    return pg_strcasecmp(pattern, actual_hostname.$add(hlen - plen)) === 0;
  } else {
    return pg_strcasecmp(pattern, actual_hostname) === 0;
  }
}

/** Check to see if a connecting IP matches a given host name. */
export function check_hostname(port: Port, hostname: Ptr): boolean {
  const gai_result = [null] as Arr<addrinfo>;
  let gai: addrinfo = null;
  let ret: number = 0;
  let found: boolean = false;
  // Quick out if remote host name already known bad
  if (port.remote_hostname_resolv < 0) {
    return false;
  }
  // Lookup remote host name if not already done
  if (port.remote_hostname === null) {
    const remote_hostname = newBytes(1025);
    ret = pg_getnameinfo_all(port.raddr, port.raddr.salen | 0, remote_hostname, 1025, null, 0, NI_NAMEREQD);
    if (ret !== 0) {
      // remember failure; don't complain in the postmaster log yet
      port.remote_hostname_resolv = -2;
      port.remote_hostname_errcode = ret;
      return false;
    }
    port.remote_hostname = pstrdup(remote_hostname);
  }
  // Now see if remote host name matches this pg_hba line
  if (!hostname_match(hostname, port.remote_hostname)) {
    return false;
  }
  // If we already verified the forward lookup, we're done
  if (port.remote_hostname_resolv === 1) {
    return true;
  }
  // Lookup IP from host name and check against original IP
  ret = getaddrinfo(port.remote_hostname, null, null, gai_result);
  if (ret !== 0) {
    // remember failure; don't complain in the postmaster log yet
    port.remote_hostname_resolv = -2;
    port.remote_hostname_errcode = ret;
    return false;
  }
  found = false;
  for (gai = gai_result[0]; gai; gai = gai.ai_next) {
    if (gai.ai_addr.sa_family === port.raddr.ss_family) {
      if (gai.ai_addr.sa_family === AF_INET) {
        if (ipv4eq(sockaddr_in.of(gai.ai_addr), sockaddr_in.of(port.raddr))) {
          found = true;
          break;
        }
      } else if (gai.ai_addr.sa_family === AF_INET6) {
        if (ipv6eq(sockaddr_in6.of(gai.ai_addr), sockaddr_in6.of(port.raddr))) {
          found = true;
          break;
        }
      }
    }
  }
  if (gai_result[0]) {
    freeaddrinfo(gai_result[0]);
  }
  if (!found) {
    elog(13, $c, 1153, 'check_hostname')?.("pg_hba.conf host name \"%s\" rejected because address resolution did not return a match with IP address of client", hostname);
  }
  port.remote_hostname_resolv = found ? 1 : -1;
  return found;
}

/** Check to see if a connecting IP matches the given address and netmask. */
export function check_ip(raddr: SockAddr, addr: sockaddr, mask: sockaddr): boolean {
  if (raddr.$m.getU16(raddr.$o /* addr.ss_family */) === addr.sa_family && pg_range_sockaddr(raddr, sockaddr_storage.of(addr), sockaddr_storage.of(mask)) !== 0) {
    return true;
  }
  return false;
}

/** pg_foreach_ifaddr callback: does client addr match this machine interface? */
export function check_network_callback(addr: sockaddr, netmask: sockaddr, cb_data: any): void {
  const cn: check_network_data = cb_data;
  // Already found a match?
  if (cn.result) {
    return;
  }
  if (cn.method === ipCmpSameHost) {
    const mask = sockaddr_storage.alloc();
    // Make an all-ones netmask of appropriate length for family
    pg_sockaddr_cidr_mask(mask, null, addr.sa_family);
    cn.result = check_ip(cn.raddr, addr, sockaddr.of(mask));
  } else {
    // Use the netmask of the interface itself
    cn.result = check_ip(cn.raddr, addr, netmask);
  }
}

/** Use pg_foreach_ifaddr to check a samehost or samenet match */
export function check_same_host_or_net(raddr: SockAddr, method: IPCompareMethod): boolean {
  const cn = new check_network_data();
  cn.method = method;
  cn.raddr = raddr;
  cn.result = false;
  set_errno(0);
  if (pg_foreach_ifaddr(check_network_callback, cn) < 0) {
    ereport(15, $c, 1217, 'check_same_host_or_net')?.(errmsg("error enumerating network interfaces: %m"));
    return false;
  }
  return cn.result;
}

// Macros used to check and report on invalid configuration options.
// On error: log a message at level elevel, set *err_msg, and exit the function.
// These macros are not as general-purpose as they look, because they know
// what the calling function's error-exit value is.
//
// INVALID_AUTH_OPTION = reports when an option is specified for a method where it's
//            not supported.
// REQUIRE_AUTH_OPTION = same as INVALID_AUTH_OPTION, except it also checks if the
//            method is actually the one specified. Used as a shortcut when
//            the option is only valid for one authentication method.
// MANDATORY_AUTH_ARG  = check if a required option is set for an authentication method,
//            reporting error if it's not.

// translator: the second %s is a list of auth methods

// Macros for handling pg_ident problems, similar as above.
//
// IDENT_FIELD_ABSENT:
// Reports when the given ident field ListCell is not populated.
//
// IDENT_MULTI_VALUE:
// Reports when the given ident token List has more than one element.

/**
 * Parse one tokenised line from the hba config file and store the result in a
 * HbaLine structure.
 *
 * If parsing fails, log a message at ereport level elevel, store an error
 * string in tok_line->err_msg, and return NULL.  (Some non-error conditions
 * can also result in such messages.)
 *
 * Note: this function leaks memory when an error occurs.  Caller is expected
 * to have set a memory context that will be reset if this function returns
 * NULL.
 */
export function parse_hba_line(tok_line: TokenizedAuthLine, elevel: number): HbaLine {
  let $tmp: Ptr;
  const line_num: number = tok_line.line_num;
  const file_name: Ptr = tok_line.file_name;
  const err_msg: Arr<Ptr> = tok_line.err_msg$;
  let str: Ptr = null;
  const gai_result = [null] as Arr<addrinfo>;
  let ret: number = 0;
  let cidr_slash: Ptr = null;
  let unsupauth: Ptr = null;
  let field: ListCell = null;
  let tokens: List = null;
  let tokencell: ListCell = null;
  let token: AuthToken = null;
  let parsedline: HbaLine = null;
  parsedline = new HbaLine();
  parsedline.sourcefile = pstrdup(file_name);
  parsedline.linenumber = line_num;
  parsedline.rawline = pstrdup(tok_line.raw_line);
  // Check the record type.
  field = list_head(tok_line.fields);
  tokens = field.ptr_value;
  if (tokens.length > 1) {
    ereport(elevel, $c, 1352, 'parse_hba_line')?.(errcode(22), errmsg("multiple values specified for connection type"), errhint("Specify exactly one connection type per line."), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
    err_msg[0] = $("multiple values specified for connection type");
    return null;
  }
  token = list_nth_cell(tokens, 0).ptr_value;
  if (strcmp(token.string, $("local")) === 0) {
    parsedline.conntype = ctLocal;
  } else if (strcmp(token.string, $("host")) === 0 || strcmp(token.string, $("hostssl")) === 0 || strcmp(token.string, $("hostnossl")) === 0 || strcmp(token.string, $("hostgssenc")) === 0 || strcmp(token.string, $("hostnogssenc")) === 0) {
    if (token.string.$i8(4) === 115 /* 's' */) {
      // "hostssl"
      parsedline.conntype = ctHostSSL;
      // Log a warning if SSL support is not active
      if (!EnableSSL) {
        ereport(elevel, $c, 1380, 'parse_hba_line')?.(errcode(22), errmsg("hostssl record cannot match because SSL is disabled"), errhint("Set \"ssl = on\" in postgresql.conf."), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
        err_msg[0] = $("hostssl record cannot match because SSL is disabled");
      }
    } else if (token.string.$i8(4) === 103 /* 'g' */) {
      // "hostgssenc"
      parsedline.conntype = ctHostGSS;
      ereport(elevel, $c, 1401, 'parse_hba_line')?.(errcode(22), errmsg("hostgssenc record cannot match because GSSAPI is not supported by this build"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = $("hostgssenc record cannot match because GSSAPI is not supported by this build");
    } else if (token.string.$i8(4) === 110 /* 'n' */ && token.string.$i8(6) === 115 /* 's' */) {
      parsedline.conntype = ctHostNoSSL;
    } else if (token.string.$i8(4) === 110 /* 'n' */ && token.string.$i8(6) === 103 /* 'g' */) {
      parsedline.conntype = ctHostNoGSS;
    } else {
      // "host"
      parsedline.conntype = ctHost;
    }
  } else {
    // record type
    ereport(elevel, $c, 1421, 'parse_hba_line')?.(errcode(22), errmsg("invalid connection type \"%s\"", token.string), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
    err_msg[0] = psprintf("invalid connection type \"%s\"", token.string);
    return null;
  }
  // Get the databases.
  field = lnext(tok_line.fields, field);
  if (field === null) {
    ereport(elevel, $c, 1435, 'parse_hba_line')?.(errcode(22), errmsg("end-of-line before database specification"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
    err_msg[0] = $("end-of-line before database specification");
    return null;
  }
  parsedline.databases = null;
  tokens = field.ptr_value;
  for (let tokencell__state = { l: tokens, i: 0 } as ForEachState; tokencell__state.l !== null && tokencell__state.i < tokencell__state.l.length ? (tokencell = ListCell.at(tokencell__state.l.elements, tokencell__state.i), 1) : (tokencell = null, 0); tokencell__state.i++) {
    const tok: AuthToken = copy_auth_token(tokencell.ptr_value);
    // Compile a regexp for the database token, if necessary
    if (regcomp_auth_token(tok, file_name, line_num, err_msg, elevel)) {
      return null;
    }
    parsedline.databases = lappend(parsedline.databases, tok);
  }
  // Get the roles.
  field = lnext(tok_line.fields, field);
  if (field === null) {
    ereport(elevel, $c, 1460, 'parse_hba_line')?.(errcode(22), errmsg("end-of-line before role specification"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
    err_msg[0] = $("end-of-line before role specification");
    return null;
  }
  parsedline.roles = null;
  tokens = field.ptr_value;
  for (let tokencell__state = { l: tokens, i: 0 } as ForEachState; tokencell__state.l !== null && tokencell__state.i < tokencell__state.l.length ? (tokencell = ListCell.at(tokencell__state.l.elements, tokencell__state.i), 1) : (tokencell = null, 0); tokencell__state.i++) {
    const tok: AuthToken = copy_auth_token(tokencell.ptr_value);
    // Compile a regexp from the role token, if necessary
    if (regcomp_auth_token(tok, file_name, line_num, err_msg, elevel)) {
      return null;
    }
    parsedline.roles = lappend(parsedline.roles, tok);
  }
  if (parsedline.conntype !== ctLocal) {
    // Read the IP address field. (with or without CIDR netmask)
    field = lnext(tok_line.fields, field);
    if (field === null) {
      ereport(elevel, $c, 1487, 'parse_hba_line')?.(errcode(22), errmsg("end-of-line before IP address specification"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = $("end-of-line before IP address specification");
      return null;
    }
    tokens = field.ptr_value;
    if (tokens.length > 1) {
      ereport(elevel, $c, 1498, 'parse_hba_line')?.(errcode(22), errmsg("multiple values specified for host address"), errhint("Specify one address range per line."), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = $("multiple values specified for host address");
      return null;
    }
    token = list_nth_cell(tokens, 0).ptr_value;
    if (!token.quoted && strcmp(token.string, $("all")) === 0) {
      parsedline.ip_cmp_method = ipCmpAll;
    } else {
      if (!token.quoted && strcmp(token.string, $("samehost")) === 0) {
        // Any IP on this host is allowed to connect
        parsedline.ip_cmp_method = ipCmpSameHost;
      } else {
        if (!token.quoted && strcmp(token.string, $("samenet")) === 0) {
          // Any IP on the host's subnets is allowed to connect
          parsedline.ip_cmp_method = ipCmpSameNet;
        } else {
          // IP and netmask are specified
          parsedline.ip_cmp_method = ipCmpMask;
          // need a modifiable copy of token
          str = pstrdup(token.string);
          // Check if it has a CIDR suffix and if so isolate it
          cidr_slash = strchr(str, 47 /* \x2f */);
          if (cidr_slash) {
            cidr_slash.$m.i8[cidr_slash.$o] = 0 /* \x0 */;
          }
          const hints = new addrinfo();
          // Get the IP address either way
          hints.ai_flags = AI_NUMERICHOST;
          hints.ai_family = AF_UNSPEC;
          hints.ai_socktype = 0;
          hints.ai_protocol = 0;
          hints.ai_addrlen = 0;
          hints.ai_canonname = null;
          hints.ai_addr = null;
          hints.ai_next = null;
          ret = pg_getaddrinfo_all(str, null, hints, gai_result);
          if (ret === 0 && gai_result[0] !== null) {
            memcpy(parsedline.addr, gai_result[0].ai_addr, gai_result[0].ai_addrlen);
            parsedline.addrlen = gai_result[0].ai_addrlen | 0;
          } else if (ret === EAI_NONAME) {
            parsedline.hostname = str;
          } else {
            ereport(elevel, $c, 1557, 'parse_hba_line')?.(errcode(22), errmsg("invalid IP address \"%s\": %s", str, gai_strerror(ret)), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
            err_msg[0] = psprintf("invalid IP address \"%s\": %s", str, gai_strerror(ret));
            if (gai_result[0]) {
              pg_freeaddrinfo_all(hints.ai_family, gai_result[0]);
            }
            return null;
          }
          pg_freeaddrinfo_all(hints.ai_family, gai_result[0]);
          // Get the netmask
          if (cidr_slash) {
            if (parsedline.hostname) {
              ereport(elevel, $c, 1577, 'parse_hba_line')?.(errcode(22), errmsg("specifying both host name and CIDR mask is invalid: \"%s\"", token.string), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
              err_msg[0] = psprintf("specifying both host name and CIDR mask is invalid: \"%s\"", token.string);
              return null;
            }
            if (pg_sockaddr_cidr_mask(parsedline.mask, cidr_slash.$add(1), parsedline.addr.ss_family) < 0) {
              ereport(elevel, $c, 1591, 'parse_hba_line')?.(errcode(22), errmsg("invalid CIDR mask in address \"%s\"", token.string), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
              err_msg[0] = psprintf("invalid CIDR mask in address \"%s\"", token.string);
              return null;
            }
            parsedline.masklen = parsedline.addrlen;
            pfree(str);
          } else if (parsedline.hostname === null) {
            // Read the mask field.
            pfree(str);
            field = lnext(tok_line.fields, field);
            if (field === null) {
              ereport(elevel, $c, 1611, 'parse_hba_line')?.(errcode(22), errmsg("end-of-line before netmask specification"), errhint("Specify an address range in CIDR notation, or provide a separate netmask."), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
              err_msg[0] = $("end-of-line before netmask specification");
              return null;
            }
            tokens = field.ptr_value;
            if (tokens.length > 1) {
              ereport(elevel, $c, 1623, 'parse_hba_line')?.(errcode(22), errmsg("multiple values specified for netmask"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
              err_msg[0] = $("multiple values specified for netmask");
              return null;
            }
            token = list_nth_cell(tokens, 0).ptr_value;
            ret = pg_getaddrinfo_all(token.string, null, hints, gai_result);
            if (ret !== 0 || gai_result[0] === null) {
              ereport(elevel, $c, 1637, 'parse_hba_line')?.(errcode(22), errmsg("invalid IP mask \"%s\": %s", token.string, gai_strerror(ret)), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
              err_msg[0] = psprintf("invalid IP mask \"%s\": %s", token.string, gai_strerror(ret));
              if (gai_result[0]) {
                pg_freeaddrinfo_all(hints.ai_family, gai_result[0]);
              }
              return null;
            }
            memcpy(parsedline.mask, gai_result[0].ai_addr, gai_result[0].ai_addrlen);
            parsedline.masklen = gai_result[0].ai_addrlen | 0;
            pg_freeaddrinfo_all(hints.ai_family, gai_result[0]);
            if (parsedline.addr.ss_family !== parsedline.mask.ss_family) {
              ereport(elevel, $c, 1657, 'parse_hba_line')?.(errcode(22), errmsg("IP address and mask do not match"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
              err_msg[0] = $("IP address and mask do not match");
              return null;
            }
          }
        }
      }
    }
  }
  // != ctLocal
  // Get the authentication method
  field = lnext(tok_line.fields, field);
  if (field === null) {
    ereport(elevel, $c, 1673, 'parse_hba_line')?.(errcode(22), errmsg("end-of-line before authentication method"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
    err_msg[0] = $("end-of-line before authentication method");
    return null;
  }
  tokens = field.ptr_value;
  if (tokens.length > 1) {
    ereport(elevel, $c, 1684, 'parse_hba_line')?.(errcode(22), errmsg("multiple values specified for authentication type"), errhint("Specify exactly one authentication type per line."), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
    err_msg[0] = $("multiple values specified for authentication type");
    return null;
  }
  token = list_nth_cell(tokens, 0).ptr_value;
  unsupauth = null;
  if (strcmp(token.string, $("trust")) === 0) {
    parsedline.auth_method = uaTrust;
  } else if (strcmp(token.string, $("ident")) === 0) {
    parsedline.auth_method = uaIdent;
  } else if (strcmp(token.string, $("peer")) === 0) {
    parsedline.auth_method = uaPeer;
  } else if (strcmp(token.string, $("password")) === 0) {
    parsedline.auth_method = uaPassword;
  } else if (strcmp(token.string, $("gss")) === 0) {
    unsupauth = $("gss");
  } else if (strcmp(token.string, $("sspi")) === 0) {
    unsupauth = $("sspi");
  } else if (strcmp(token.string, $("reject")) === 0) {
    parsedline.auth_method = uaReject;
  } else if (strcmp(token.string, $("md5")) === 0) {
    parsedline.auth_method = uaMD5;
  } else if (strcmp(token.string, $("scram-sha-256")) === 0) {
    parsedline.auth_method = uaSCRAM;
  } else if (strcmp(token.string, $("pam")) === 0) {
    unsupauth = $("pam");
  } else if (strcmp(token.string, $("bsd")) === 0) {
    unsupauth = $("bsd");
  } else if (strcmp(token.string, $("ldap")) === 0) {
    unsupauth = $("ldap");
  } else if (strcmp(token.string, $("cert")) === 0) {
    parsedline.auth_method = uaCert;
  } else if (strcmp(token.string, $("oauth")) === 0) {
    parsedline.auth_method = uaOAuth;
  } else {
    ereport(elevel, $c, 1750, 'parse_hba_line')?.(errcode(22), errmsg("invalid authentication method \"%s\"", token.string), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
    err_msg[0] = psprintf("invalid authentication method \"%s\"", token.string);
    return null;
  }
  if (unsupauth) {
    ereport(elevel, $c, 1763, 'parse_hba_line')?.(errcode(22), errmsg("invalid authentication method \"%s\": not supported by this build", token.string), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
    err_msg[0] = psprintf("invalid authentication method \"%s\": not supported by this build", token.string);
    return null;
  }
  // XXX: When using ident on local connections, change it to peer, for
  // backwards compatibility.
  if (parsedline.conntype === ctLocal && parsedline.auth_method === uaIdent) {
    parsedline.auth_method = uaPeer;
  }
  // Invalid authentication combinations
  if (parsedline.conntype === ctLocal && parsedline.auth_method === uaGSS) {
    ereport(elevel, $c, 1786, 'parse_hba_line')?.(errcode(22), errmsg("gssapi authentication is not supported on local sockets"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
    err_msg[0] = $("gssapi authentication is not supported on local sockets");
    return null;
  }
  if (parsedline.conntype !== ctLocal && parsedline.auth_method === uaPeer) {
    ereport(elevel, $c, 1798, 'parse_hba_line')?.(errcode(22), errmsg("peer authentication is only supported on local sockets"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
    err_msg[0] = $("peer authentication is only supported on local sockets");
    return null;
  }
  // SSPI authentication can never be enabled on ctLocal connections,
  // because it's only supported on Windows, where ctLocal isn't supported.
  if (parsedline.conntype !== ctHostSSL && parsedline.auth_method === uaCert) {
    ereport(elevel, $c, 1816, 'parse_hba_line')?.(errcode(22), errmsg("cert authentication is only supported on hostssl connections"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
    err_msg[0] = $("cert authentication is only supported on hostssl connections");
    return null;
  }
  // For GSS and SSPI, set the default value of include_realm to true.
  // Having include_realm set to false is dangerous in multi-realm
  // situations and is generally considered bad practice.  We keep the
  // capability around for backwards compatibility, but we might want to
  // remove it at some point in the future.  Users who still need to strip
  // the realm off would be better served by using an appropriate regex in a
  // pg_ident.conf mapping.
  if (parsedline.auth_method === uaGSS || parsedline.auth_method === uaSSPI) {
    parsedline.include_realm = true;
  }
  // For SSPI, include_realm defaults to the SAM-compatible domain (aka
  // NetBIOS name) and user names instead of the Kerberos principal name for
  // compatibility.
  if (parsedline.auth_method === uaSSPI) {
    parsedline.compat_realm = true;
    parsedline.upn_username = false;
  }
  // Parse remaining arguments
  while ((field = lnext(tok_line.fields, field)) !== null) {
    tokens = field.ptr_value;
    for (let tokencell__state = { l: tokens, i: 0 } as ForEachState; tokencell__state.l !== null && tokencell__state.i < tokencell__state.l.length ? (tokencell = ListCell.at(tokencell__state.l.elements, tokencell__state.i), 1) : (tokencell = null, 0); tokencell__state.i++) {
      let val$: Mem = null, val = 0;
      token = tokencell.ptr_value;
      str = pstrdup(token.string);
      val$ = memOf($tmp = strchr(str, 61 /* '=' */)), val = offOf($tmp);
      if (val$ === null) {
        // Got something that's not a name=value pair.
        ereport(elevel, $c, 1866, 'parse_hba_line')?.(errcode(22), errmsg("authentication option not in name=value format: %s", token.string), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
        err_msg[0] = psprintf("authentication option not in name=value format: %s", token.string);
        return null;
      }
      val$.i8[val++] = 0 /* \x0 */; // str now holds "name", val holds "value"
      if (!parse_hba_auth_opt(str, ptrTo(val$, val), parsedline, elevel, err_msg)) {
        // parse_hba_auth_opt already logged the error message
        return null;
      }
      pfree(str);
    }
  }
  // Check if the selected authentication method has any mandatory arguments
  // that are not set.
  if (parsedline.auth_method === uaLDAP) {
    // Not mandatory for OpenLDAP, because it can use DNS SRV records
    if (parsedline.ldapserver === null) {
      ereport(elevel, $c, 1892, 'parse_hba_line')?.(errcode(22), errmsg("authentication method \"%s\" requires argument \"%s\" to be set", "ldap", "ldapserver"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication method \"%s\" requires argument \"%s\" to be set", "ldap", "ldapserver");
      return null;
    }
    // LDAP can operate in two modes: either with a direct bind, using
    // ldapprefix and ldapsuffix, or using a search+bind, using
    // ldapbasedn, ldapbinddn, ldapbindpasswd and one of
    // ldapsearchattribute or ldapsearchfilter.  Disallow mixing these
    // parameters.
    if (parsedline.ldapprefix !== null || parsedline.ldapsuffix !== null) {
      if (parsedline.ldapbasedn !== null || parsedline.ldapbinddn !== null || parsedline.ldapbindpasswd !== null || parsedline.ldapsearchattribute !== null || parsedline.ldapsearchfilter !== null) {
        ereport(elevel, $c, 1910, 'parse_hba_line')?.(errcode(22), errmsg("cannot mix options for simple bind and search+bind modes"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
        err_msg[0] = $("cannot mix options for simple bind and search+bind modes");
        return null;
      }
    } else if (parsedline.ldapbasedn === null) {
      ereport(elevel, $c, 1921, 'parse_hba_line')?.(errcode(22), errmsg("authentication method \"ldap\" requires argument \"ldapbasedn\", \"ldapprefix\", or \"ldapsuffix\" to be set"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = $("authentication method \"ldap\" requires argument \"ldapbasedn\", \"ldapprefix\", or \"ldapsuffix\" to be set");
      return null;
    }
    // When using search+bind, you can either use a simple attribute
    // (defaulting to "uid") or a fully custom search filter.  You can't
    // do both.
    if (parsedline.ldapsearchattribute !== null && parsedline.ldapsearchfilter !== null) {
      ereport(elevel, $c, 1937, 'parse_hba_line')?.(errcode(22), errmsg("cannot use ldapsearchattribute together with ldapsearchfilter"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = $("cannot use ldapsearchattribute together with ldapsearchfilter");
      return null;
    }
  }
  // Enforce any parameters implied by other settings.
  if (parsedline.auth_method === uaCert) {
    // For auth method cert, client certificate validation is mandatory,
    // and it implies the level of verify-full.
    parsedline.clientcert = clientCertFull;
  }
  // Enforce proper configuration of OAuth authentication.
  if (parsedline.auth_method === uaOAuth) {
    if (parsedline.oauth_scope === null) {
      ereport(elevel, $c, 1964, 'parse_hba_line')?.(errcode(22), errmsg("authentication method \"%s\" requires argument \"%s\" to be set", "oauth", "scope"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication method \"%s\" requires argument \"%s\" to be set", "oauth", "scope");
      return null;
    }
    if (parsedline.oauth_issuer === null) {
      ereport(elevel, $c, 1965, 'parse_hba_line')?.(errcode(22), errmsg("authentication method \"%s\" requires argument \"%s\" to be set", "oauth", "issuer"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication method \"%s\" requires argument \"%s\" to be set", "oauth", "issuer");
      return null;
    }
    // Ensure a validator library is set and permitted by the config.
    if (!check_oauth_validator(parsedline, elevel, err_msg)) {
      return null;
    }
    // Supplying a usermap combined with the option to skip usermapping is
    // nonsensical and indicates a configuration error.
    if (parsedline.oauth_skip_usermap && parsedline.usermap !== null) {
      ereport(elevel, $c, 1977, 'parse_hba_line')?.(errcode(22), errmsg("%s cannot be used in combination with %s", "map", "delegate_ident_mapping"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      // translator: strings are replaced with hba options
      err_msg[0] = $("map cannot be used in combination with delegate_ident_mapping");
      return null;
    }
  }
  return parsedline;
}

/**
 * Parse one name-value pair as an authentication option into the given
 * HbaLine.  Return true if we successfully parse the option, false if we
 * encounter an error.  In the event of an error, also log a message at
 * ereport level elevel, and store a message string into *err_msg.
 */
export function parse_hba_auth_opt(name: Ptr, val: Ptr, hbaline: HbaLine, elevel: number, err_msg: Arr<Ptr>): boolean {
  const line_num: number = hbaline.linenumber;
  const file_name: Ptr = hbaline.sourcefile;
  if (strcmp(name, $("map")) === 0) {
    if (hbaline.auth_method !== uaIdent && hbaline.auth_method !== uaPeer && hbaline.auth_method !== uaGSS && hbaline.auth_method !== uaSSPI && hbaline.auth_method !== uaCert && hbaline.auth_method !== uaOAuth) {
      ereport(elevel, $c, 2018, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "map", "ident, peer, gssapi, sspi, cert, and oauth"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "map", "ident, peer, gssapi, sspi, cert, and oauth");
      return false;
    }
    hbaline.usermap = pstrdup(val);
  } else if (strcmp(name, $("clientcert")) === 0) {
    if (hbaline.conntype !== ctHostSSL) {
      ereport(elevel, $c, 2025, 'parse_hba_auth_opt')?.(errcode(22), errmsg("clientcert can only be configured for \"hostssl\" rows"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = $("clientcert can only be configured for \"hostssl\" rows");
      return false;
    }
    if (strcmp(val, $("verify-full")) === 0) {
      hbaline.clientcert = clientCertFull;
    } else if (strcmp(val, $("verify-ca")) === 0) {
      if (hbaline.auth_method === uaCert) {
        ereport(elevel, $c, 2042, 'parse_hba_auth_opt')?.(errcode(22), errmsg("clientcert only accepts \"verify-full\" when using \"cert\" authentication"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
        err_msg[0] = $("clientcert can only be set to \"verify-full\" when using \"cert\" authentication");
        return false;
      }
      hbaline.clientcert = clientCertCA;
    } else {
      ereport(elevel, $c, 2055, 'parse_hba_auth_opt')?.(errcode(22), errmsg("invalid value for clientcert: \"%s\"", val), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      return false;
    }
  } else if (strcmp(name, $("clientname")) === 0) {
    if (hbaline.conntype !== ctHostSSL) {
      ereport(elevel, $c, 2067, 'parse_hba_auth_opt')?.(errcode(22), errmsg("clientname can only be configured for \"hostssl\" rows"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = $("clientname can only be configured for \"hostssl\" rows");
      return false;
    }
    if (strcmp(val, $("CN")) === 0) {
      hbaline.clientcertname = clientCertCN;
    } else if (strcmp(val, $("DN")) === 0) {
      hbaline.clientcertname = clientCertDN;
    } else {
      ereport(elevel, $c, 2086, 'parse_hba_auth_opt')?.(errcode(22), errmsg("invalid value for clientname: \"%s\"", val), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      return false;
    }
  } else if (strcmp(name, $("pamservice")) === 0) {
    if (hbaline.auth_method !== uaPAM) {
      ereport(elevel, $c, 2096, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "pamservice", "pam"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "pamservice", "pam");
      return false;
    }
    hbaline.pamservice = pstrdup(val);
  } else if (strcmp(name, $("pam_use_hostname")) === 0) {
    if (hbaline.auth_method !== uaPAM) {
      ereport(elevel, $c, 2101, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "pam_use_hostname", "pam"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "pam_use_hostname", "pam");
      return false;
    }
    if (strcmp(val, $("1")) === 0) {
      hbaline.pam_use_hostname = true;
    } else {
      hbaline.pam_use_hostname = false;
    }
  } else if (strcmp(name, $("ldapurl")) === 0) {
    if (hbaline.auth_method !== uaLDAP) {
      ereport(elevel, $c, 2114, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "ldapurl", "ldap"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "ldapurl", "ldap");
      return false;
    }
    // not OpenLDAP
    ereport(elevel, $c, 2154, 'parse_hba_auth_opt')?.(errcode(1088), errmsg("LDAP URLs not supported on this platform"));
    err_msg[0] = $("LDAP URLs not supported on this platform");
    // not OpenLDAP
  } else if (strcmp(name, $("ldaptls")) === 0) {
    if (hbaline.auth_method !== uaLDAP) {
      ereport(elevel, $c, 2162, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "ldaptls", "ldap"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "ldaptls", "ldap");
      return false;
    }
    if (strcmp(val, $("1")) === 0) {
      hbaline.ldaptls = true;
    } else {
      hbaline.ldaptls = false;
    }
  } else if (strcmp(name, $("ldapscheme")) === 0) {
    if (hbaline.auth_method !== uaLDAP) {
      ereport(elevel, $c, 2170, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "ldapscheme", "ldap"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "ldapscheme", "ldap");
      return false;
    }
    if (strcmp(val, $("ldap")) !== 0 && strcmp(val, $("ldaps")) !== 0) {
      ereport(elevel, $c, 2172, 'parse_hba_auth_opt')?.(errcode(22), errmsg("invalid ldapscheme value: \"%s\"", val), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
    }
    hbaline.ldapscheme = pstrdup(val);
  } else if (strcmp(name, $("ldapserver")) === 0) {
    if (hbaline.auth_method !== uaLDAP) {
      ereport(elevel, $c, 2181, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "ldapserver", "ldap"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "ldapserver", "ldap");
      return false;
    }
    hbaline.ldapserver = pstrdup(val);
  } else if (strcmp(name, $("ldapport")) === 0) {
    if (hbaline.auth_method !== uaLDAP) {
      ereport(elevel, $c, 2186, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "ldapport", "ldap"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "ldapport", "ldap");
      return false;
    }
    hbaline.ldapport = atoi(val);
    if (hbaline.ldapport === 0) {
      ereport(elevel, $c, 2190, 'parse_hba_auth_opt')?.(errcode(22), errmsg("invalid LDAP port number: \"%s\"", val), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("invalid LDAP port number: \"%s\"", val);
      return false;
    }
  } else if (strcmp(name, $("ldapbinddn")) === 0) {
    if (hbaline.auth_method !== uaLDAP) {
      ereport(elevel, $c, 2201, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "ldapbinddn", "ldap"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "ldapbinddn", "ldap");
      return false;
    }
    hbaline.ldapbinddn = pstrdup(val);
  } else if (strcmp(name, $("ldapbindpasswd")) === 0) {
    if (hbaline.auth_method !== uaLDAP) {
      ereport(elevel, $c, 2206, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "ldapbindpasswd", "ldap"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "ldapbindpasswd", "ldap");
      return false;
    }
    hbaline.ldapbindpasswd = pstrdup(val);
  } else if (strcmp(name, $("ldapsearchattribute")) === 0) {
    if (hbaline.auth_method !== uaLDAP) {
      ereport(elevel, $c, 2211, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "ldapsearchattribute", "ldap"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "ldapsearchattribute", "ldap");
      return false;
    }
    hbaline.ldapsearchattribute = pstrdup(val);
  } else if (strcmp(name, $("ldapsearchfilter")) === 0) {
    if (hbaline.auth_method !== uaLDAP) {
      ereport(elevel, $c, 2216, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "ldapsearchfilter", "ldap"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "ldapsearchfilter", "ldap");
      return false;
    }
    hbaline.ldapsearchfilter = pstrdup(val);
  } else if (strcmp(name, $("ldapbasedn")) === 0) {
    if (hbaline.auth_method !== uaLDAP) {
      ereport(elevel, $c, 2221, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "ldapbasedn", "ldap"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "ldapbasedn", "ldap");
      return false;
    }
    hbaline.ldapbasedn = pstrdup(val);
  } else if (strcmp(name, $("ldapprefix")) === 0) {
    if (hbaline.auth_method !== uaLDAP) {
      ereport(elevel, $c, 2226, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "ldapprefix", "ldap"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "ldapprefix", "ldap");
      return false;
    }
    hbaline.ldapprefix = pstrdup(val);
  } else if (strcmp(name, $("ldapsuffix")) === 0) {
    if (hbaline.auth_method !== uaLDAP) {
      ereport(elevel, $c, 2231, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "ldapsuffix", "ldap"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "ldapsuffix", "ldap");
      return false;
    }
    hbaline.ldapsuffix = pstrdup(val);
  } else if (strcmp(name, $("krb_realm")) === 0) {
    if (hbaline.auth_method !== uaGSS && hbaline.auth_method !== uaSSPI) {
      ereport(elevel, $c, 2238, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "krb_realm", "gssapi and sspi"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "krb_realm", "gssapi and sspi");
      return false;
    }
    hbaline.krb_realm = pstrdup(val);
  } else if (strcmp(name, $("include_realm")) === 0) {
    if (hbaline.auth_method !== uaGSS && hbaline.auth_method !== uaSSPI) {
      ereport(elevel, $c, 2245, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "include_realm", "gssapi and sspi"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "include_realm", "gssapi and sspi");
      return false;
    }
    if (strcmp(val, $("1")) === 0) {
      hbaline.include_realm = true;
    } else {
      hbaline.include_realm = false;
    }
  } else if (strcmp(name, $("compat_realm")) === 0) {
    if (hbaline.auth_method !== uaSSPI) {
      ereport(elevel, $c, 2254, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "compat_realm", "sspi"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "compat_realm", "sspi");
      return false;
    }
    if (strcmp(val, $("1")) === 0) {
      hbaline.compat_realm = true;
    } else {
      hbaline.compat_realm = false;
    }
  } else if (strcmp(name, $("upn_username")) === 0) {
    if (hbaline.auth_method !== uaSSPI) {
      ereport(elevel, $c, 2263, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "upn_username", "sspi"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "upn_username", "sspi");
      return false;
    }
    if (strcmp(val, $("1")) === 0) {
      hbaline.upn_username = true;
    } else {
      hbaline.upn_username = false;
    }
  } else if (strcmp(name, $("issuer")) === 0) {
    if (hbaline.auth_method !== uaOAuth) {
      ereport(elevel, $c, 2271, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "issuer", "oauth"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "issuer", "oauth");
      return false;
    }
    hbaline.oauth_issuer = pstrdup(val);
  } else if (strcmp(name, $("scope")) === 0) {
    if (hbaline.auth_method !== uaOAuth) {
      ereport(elevel, $c, 2276, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "scope", "oauth"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "scope", "oauth");
      return false;
    }
    hbaline.oauth_scope = pstrdup(val);
  } else if (strcmp(name, $("validator")) === 0) {
    if (hbaline.auth_method !== uaOAuth) {
      ereport(elevel, $c, 2281, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "validator", "oauth"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "validator", "oauth");
      return false;
    }
    hbaline.oauth_validator = pstrdup(val);
  } else if (strncmp(name, $("validator."), strlen($("validator."))) === 0) {
    const key: Ptr = name.$add(strlen($("validator.")));
    if (hbaline.auth_method !== uaOAuth) {
      ereport(elevel, $c, 2288, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", name, "oauth"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", name, "oauth");
      return false;
    }
    // Validator modules may register their own per-HBA-line options.
    // Unfortunately, since we don't want to require these modules to be
    // loaded into the postmaster, we don't know if the options are valid
    // yet and must store them for later. Perform only a basic syntax
    // check here.
    if (!valid_oauth_hba_option_name(key)) {
      ereport(elevel, $c, 2299, 'parse_hba_auth_opt')?.(errcode(22), errmsg("invalid OAuth validator option name: \"%s\"", name), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      return false;
    }
    hbaline.oauth_opt_keys = lappend(hbaline.oauth_opt_keys, pstrdup(key));
    hbaline.oauth_opt_vals = lappend(hbaline.oauth_opt_vals, pstrdup(val));
  } else if (strcmp(name, $("delegate_ident_mapping")) === 0) {
    if (hbaline.auth_method !== uaOAuth) {
      ereport(elevel, $c, 2312, 'parse_hba_auth_opt')?.(errcode(22), errmsg("authentication option \"%s\" is only valid for authentication methods %s", "delegate_ident_mapping", "oauth"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
      err_msg[0] = psprintf("authentication option \"%s\" is only valid for authentication methods %s", "delegate_ident_mapping", "oauth");
      return false;
    }
    if (strcmp(val, $("1")) === 0) {
      hbaline.oauth_skip_usermap = true;
    } else {
      hbaline.oauth_skip_usermap = false;
    }
  } else {
    ereport(elevel, $c, 2320, 'parse_hba_auth_opt')?.(errcode(22), errmsg("unrecognized authentication option name: \"%s\"", name), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
    err_msg[0] = psprintf("unrecognized authentication option name: \"%s\"", name);
    return false;
  }
  return true;
}

/**
 * Scan the pre-parsed hba file, looking for a match to the port's connection
 * request.
 */
export function check_hba(port: Port): void {
  let roleid: Oid = 0;
  let line: ListCell = null;
  let hba: HbaLine = null;
  // Get the target role's OID.  Note we do not error out for bad role.
  roleid = get_role_oid(port.user_name, true);
  for (let line__state = { l: parsed_hba_lines, i: 0 } as ForEachState; line__state.l !== null && line__state.i < line__state.l.length ? (line = ListCell.at(line__state.l.elements, line__state.i), 1) : (line = null, 0); line__state.i++) {
    hba = line.ptr_value;
    // Check connection type
    if (hba.conntype === ctLocal) {
      if (port.raddr.ss_family !== AF_UNIX) {
        continue;
      }
    } else {
      if (port.raddr.ss_family === AF_UNIX) {
        continue;
      }
      // Check SSL state
      if (port.ssl_in_use) {
        // Connection is SSL, match both "host" and "hostssl"
        if (hba.conntype === ctHostNoSSL) {
          continue;
        }
      } else {
        // Connection is not SSL, match both "host" and "hostnossl"
        if (hba.conntype === ctHostSSL) {
          continue;
        }
      }
      // Check GSSAPI state
      if (hba.conntype === ctHostGSS) {
        continue;
      }
      // Check IP address
      switch (hba.ip_cmp_method) {
        case ipCmpMask:
          if (hba.hostname) {
            if (!check_hostname(port, hba.hostname)) {
              continue;
            }
          } else {
            if (!check_ip(port.raddr, sockaddr.of(hba.addr), sockaddr.of(hba.mask))) {
              continue;
            }
          }
          break;
        case ipCmpAll:
          break;
        case ipCmpSameHost:
        case ipCmpSameNet:
          if (!check_same_host_or_net(port.raddr, hba.ip_cmp_method)) {
            continue;
          }
          break;
        default:
          // shouldn't get here, but deem it no-match if so
          continue;
      }
    }
    // != ctLocal
    // Check database and role
    if (!check_db(port.database_name, port.user_name, roleid, hba.databases)) {
      continue;
    }
    if (!check_role(port.user_name, roleid, hba.roles, false)) {
      continue;
    }
    // Found a record that matched!
    port.hba = hba;
    return;
  }
  // If no matching entry was found, then implicitly reject.
  hba = new HbaLine();
  hba.auth_method = uaImplicitReject;
  port.hba = hba;
}

/**
 * Read the config file and create a List of HbaLine records for the contents.
 *
 * The configuration is read into a temporary list, and if any parse error
 * occurs the old list is kept in place and false is returned.  Only if the
 * whole file parses OK is the list replaced, and the function returns true.
 *
 * On a false result, caller will take care of reporting a FATAL error in case
 * this is the initial startup.  If it happens on reload, we just keep running
 * with the old data.
 */
export function load_hba(): boolean {
  let file: FILE = null;
  const hba_lines = [null] as Arr<List>;
  let line: ListCell = null;
  let new_parsed_lines: List = null;
  let ok: boolean = true;
  let oldcxt: MemoryContextData = null;
  let hbacxt: MemoryContextData = null;
  file = open_auth_file(HbaFileName, LOG, 0, null);
  if (file === null) {
    // error already logged
    return false;
  }
  tokenize_auth_file(HbaFileName, file, hba_lines, LOG, 0);
  // Now parse all the lines
  hbacxt = AllocSetContextCreateInternal(PostmasterContext, $("hba parser context"), 0, 1024, 8192);
  oldcxt = MemoryContextSwitchTo(hbacxt);
  for (let line__state = { l: hba_lines[0], i: 0 } as ForEachState; line__state.l !== null && line__state.i < line__state.l.length ? (line = ListCell.at(line__state.l.elements, line__state.i), 1) : (line = null, 0); line__state.i++) {
    const tok_line: TokenizedAuthLine = line.ptr_value;
    let newline: HbaLine = null;
    // don't parse lines that already have errors
    if (tok_line.err_msg !== null) {
      ok = false;
      continue;
    }
    if ((newline = parse_hba_line(tok_line, LOG)) === null) {
      // Parse error; remember there's trouble
      ok = false;
      // Keep parsing the rest of the file so we can report errors on
      // more than the first line.  Error has already been logged, no
      // need for more chatter here.
      continue;
    }
    new_parsed_lines = lappend(new_parsed_lines, newline);
  }
  // A valid HBA file must have at least one entry; else there's no way to
  // connect to the postmaster.  But only complain about this if we didn't
  // already have parsing errors.
  if (ok && new_parsed_lines === null) {
    ereport(15, $c, 2512, 'load_hba')?.(errcode(22), errmsg("configuration file \"%s\" contains no entries", HbaFileName));
    ok = false;
  }
  // Free tokenizer memory
  free_auth_file(file, 0);
  MemoryContextSwitchTo(oldcxt);
  if (!ok) {
    // File contained one or more errors, so bail out. MemoryContextDelete
    // is enough to clean up everything, including regexes.
    MemoryContextDelete(hbacxt);
    return false;
  }
  // Loaded new file successfully, replace the one we use
  if (parsed_hba_context !== null) {
    MemoryContextDelete(parsed_hba_context);
  }
  parsed_hba_context = hbacxt;
  parsed_hba_lines = new_parsed_lines;
  return true;
}

/**
 * Parse one tokenised line from the ident config file and store the result in
 * an IdentLine structure.
 *
 * If parsing fails, log a message at ereport level elevel, store an error
 * string in tok_line->err_msg and return NULL.
 *
 * If ident_user is a regular expression (ie. begins with a slash), it is
 * compiled and stored in IdentLine structure.
 *
 * Note: this function leaks memory when an error occurs.  Caller is expected
 * to have set a memory context that will be reset if this function returns
 * NULL.
 */
export function parse_ident_line(tok_line: TokenizedAuthLine, elevel: number): IdentLine {
  const line_num: number = tok_line.line_num;
  const file_name: Ptr = tok_line.file_name;
  const err_msg: Arr<Ptr> = tok_line.err_msg$;
  let field: ListCell = null;
  let tokens: List = null;
  let token: AuthToken = null;
  let parsedline: IdentLine = null;
  field = list_head(tok_line.fields);
  parsedline = new IdentLine();
  parsedline.linenumber = line_num;
  // Get the map token (must exist)
  tokens = field.ptr_value;
  if (tokens.length > 1) {
    ereport(elevel, $c, 2576, 'parse_ident_line')?.(errcode(22), errmsg("multiple values in ident field"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
    err_msg[0] = pstrdup($("multiple values in ident field"));
    return null;
  }
  token = list_nth_cell(tokens, 0).ptr_value;
  parsedline.usermap = pstrdup(token.string);
  // Get the ident user token
  field = lnext(tok_line.fields, field);
  if (field === null) {
    ereport(elevel, $c, 2582, 'parse_ident_line')?.(errcode(22), errmsg("missing entry at end of line"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
    err_msg[0] = pstrdup($("missing entry at end of line"));
    return null;
  }
  tokens = field.ptr_value;
  if (tokens.length > 1) {
    ereport(elevel, $c, 2584, 'parse_ident_line')?.(errcode(22), errmsg("multiple values in ident field"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
    err_msg[0] = pstrdup($("multiple values in ident field"));
    return null;
  }
  token = list_nth_cell(tokens, 0).ptr_value;
  // Copy the ident user token
  parsedline.system_user = copy_auth_token(token);
  // Get the PG rolename token
  field = lnext(tok_line.fields, field);
  if (field === null) {
    ereport(elevel, $c, 2592, 'parse_ident_line')?.(errcode(22), errmsg("missing entry at end of line"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
    err_msg[0] = pstrdup($("missing entry at end of line"));
    return null;
  }
  tokens = field.ptr_value;
  if (tokens.length > 1) {
    ereport(elevel, $c, 2594, 'parse_ident_line')?.(errcode(22), errmsg("multiple values in ident field"), errcontext_msg("line %d of configuration file \"%s\"", line_num, file_name));
    err_msg[0] = pstrdup($("multiple values in ident field"));
    return null;
  }
  token = list_nth_cell(tokens, 0).ptr_value;
  parsedline.pg_user = copy_auth_token(token);
  // Now that the field validation is done, compile a regex from the user
  // tokens, if necessary.
  if (regcomp_auth_token(parsedline.system_user, file_name, line_num, err_msg, elevel)) {
    // err_msg includes the error to report
    return null;
  }
  if (regcomp_auth_token(parsedline.pg_user, file_name, line_num, err_msg, elevel)) {
    // err_msg includes the error to report
    return null;
  }
  return parsedline;
}

/**
 * Process one line from the parsed ident config lines.
 *
 * Compare input parsed ident line to the needed map, pg_user and system_user.
 * *found_p and *error_p are set according to our results.
 */
export function check_ident_usermap(identLine: IdentLine, usermap_name: Ptr, pg_user: Ptr, system_user: Ptr, case_insensitive: boolean, found_p: Arr<boolean>, error_p: Arr<boolean>): void {
  let roleid: Oid = 0;
  found_p[0] = false;
  error_p[0] = false;
  if (strcmp(identLine.usermap, usermap_name) !== 0) {
    // Line does not match the map name we're looking for, so just abort
    return;
  }
  // Get the target role's OID.  Note we do not error out for bad role.
  roleid = get_role_oid(pg_user, true);
  // Match?
  if (identLine.system_user.regex !== null) {
    // Process the system username as a regular expression that returns
    // exactly one match. This is replaced for \1 in the database username
    // string, if present.
    let r: number = 0;
    let ofs: Ptr = null;
    let expanded_pg_user_token: AuthToken = null;
    let created_temporary_token: boolean = false;
    const matches = allocArray(pg_regmatch_t, 2);
    r = regexec_auth_token(system_user, identLine.system_user, 2, firstOf(matches));
    if (r) {
      if (r !== REG_NOMATCH) {
        const errstr = newBytes(100);
        // REG_NOMATCH is not an error, everything else is
        pg_regerror(r, identLine.system_user.regex, errstr, 100);
        ereport(15, $c, 2665, 'check_ident_usermap')?.(errcode(302252162), errmsg("regular expression match for \"%s\" failed: %s", identLine.system_user.string.$add(1), errstr));
        error_p[0] = true;
      }
      return;
    }
    // Replace \1 with the first captured group unless the field already
    // has some special meaning, like a group membership or a regexp-based
    // check.
    if (!(!identLine.pg_user.quoted && identLine.pg_user.string.$i8(0) === 43 /* '+' */) && identLine.pg_user.regex === null && (ofs = strstr(identLine.pg_user.string, $("\\1"))) !== null) {
      let repl_str: Ptr = null;
      let repl_len: number = 0;
      let old_pg_user: Ptr = null;
      let expanded_pg_user: Ptr = null;
      let offset: number = 0;
      // substitution of the first argument requested
      if (matches[1].rm_so < 0) {
        ereport(15, $c, 2692, 'check_ident_usermap')?.(errcode(302252162), errmsg("regular expression \"%s\" has no subexpressions as requested by backreference in \"%s\"", identLine.system_user.string.$add(1), identLine.pg_user.string));
        error_p[0] = true;
        return;
      }
      repl_str = system_user.$add(matches[1].rm_so);
      repl_len = matches[1].rm_eo - matches[1].rm_so;
      // It's allowed to have more than one \1 in the string, and we'll
      // replace them all.  But that's pretty unusual so we optimize on
      // the assumption of only one occurrence, which motivates doing
      // repeated replacements instead of making two passes over the
      // string to determine the final length right away.
      old_pg_user = identLine.pg_user.string;
      do {
        // length: current length minus length of \1 plus length of
        // replacement plus null terminator
        expanded_pg_user = palloc(strlen(old_pg_user) - 2 + repl_len + 1);
        // ofs points into the old_pg_user string at this point
        offset = ofs.$o - old_pg_user.$o;
        memcpy(expanded_pg_user, old_pg_user, offset);
        memcpy(expanded_pg_user.$add(offset), repl_str, repl_len);
        strcpy(expanded_pg_user.$add(offset + repl_len), ofs.$add(2));
        if (!samePtr(old_pg_user, identLine.pg_user.string)) {
          pfree(old_pg_user);
        }
        old_pg_user = expanded_pg_user;
      } while ((ofs = strstr(old_pg_user.$add(offset + repl_len), $("\\1"))) !== null);
      // Mark the token as quoted, so it will only be compared literally
      // and not for some special meaning, such as "all" or a group
      // membership check.
      expanded_pg_user_token = make_auth_token(expanded_pg_user, true);
      created_temporary_token = true;
      pfree(expanded_pg_user);
    } else {
      expanded_pg_user_token = identLine.pg_user;
    }
    // check the Postgres user
    found_p[0] = check_role(pg_user, roleid, list_make1_impl(T_List, list_make_ptr_cell(expanded_pg_user_token)), case_insensitive);
    if (created_temporary_token) {
      free_auth_token(expanded_pg_user_token);
    }
    return;
  } else {
    // Not a regular expression, so make a complete match.  If the system
    // user does not match, just leave.
    if (case_insensitive) {
      if (!(pg_strcasecmp(identLine.system_user.string, system_user) === 0)) {
        return;
      }
    } else {
      if (!(strcmp(identLine.system_user.string, system_user) === 0)) {
        return;
      }
    }
    // check the Postgres user
    found_p[0] = check_role(pg_user, roleid, list_make1_impl(T_List, list_make_ptr_cell(identLine.pg_user)), case_insensitive);
  }
}

/**
 * Scan the (pre-parsed) ident usermap file line by line, looking for a match
 *
 * See if the system user with ident username "system_user" is allowed to act as
 * Postgres user "pg_user" according to usermap "usermap_name".
 *
 * Special case: Usermap NULL, equivalent to what was previously called
 * "sameuser" or "samerole", means don't look in the usermap file.
 * That's an implied map wherein "pg_user" must be identical to
 * "system_user" in order to be authorized.
 *
 * Iff authorized, return STATUS_OK, otherwise return STATUS_ERROR.
 */
export function check_usermap(usermap_name: Ptr, pg_user: Ptr, system_user: Ptr, case_insensitive: boolean): number {
  const found_entry = [false];
  const error = [false];
  if (usermap_name === null || usermap_name.$m.i8[usermap_name.$o] === 0 /* \x0 */) {
    if (case_insensitive) {
      if (pg_strcasecmp(pg_user, system_user) === 0) {
        return STATUS_OK;
      }
    } else {
      if (strcmp(pg_user, system_user) === 0) {
        return STATUS_OK;
      }
    }
    ereport(15, $c, 2811, 'check_usermap')?.(errmsg("provided user name (%s) and authenticated user name (%s) do not match", pg_user, system_user));
    return STATUS_ERROR;
  } else {
    let line_cell: ListCell = null;
    for (let line_cell__state = { l: parsed_ident_lines, i: 0 } as ForEachState; line_cell__state.l !== null && line_cell__state.i < line_cell__state.l.length ? (line_cell = ListCell.at(line_cell__state.l.elements, line_cell__state.i), 1) : (line_cell = null, 0); line_cell__state.i++) {
      check_ident_usermap(line_cell.ptr_value, usermap_name, pg_user, system_user, case_insensitive, found_entry, error);
      if (found_entry[0] || error[0]) {
        break;
      }
    }
  }
  if (!found_entry[0] && !error[0]) {
    ereport(15, $c, 2831, 'check_usermap')?.(errmsg("no match in usermap \"%s\" for user \"%s\" authenticated as \"%s\"", usermap_name, pg_user, system_user));
  }
  return found_entry[0] ? STATUS_OK : STATUS_ERROR;
}

/**
 * Read the ident config file and create a List of IdentLine records for
 * the contents.
 *
 * This works the same as load_hba(), but for the user config file.
 */
export function load_ident(): boolean {
  let file: FILE = null;
  const ident_lines = [null] as Arr<List>;
  let line_cell: ListCell = null;
  let new_parsed_lines: List = null;
  let ok: boolean = true;
  let oldcxt: MemoryContextData = null;
  let ident_context: MemoryContextData = null;
  let newline: IdentLine = null;
  // not FATAL ... we just won't do any special ident maps
  file = open_auth_file(IdentFileName, LOG, 0, null);
  if (file === null) {
    // error already logged
    return false;
  }
  tokenize_auth_file(IdentFileName, file, ident_lines, LOG, 0);
  // Now parse all the lines
  ident_context = AllocSetContextCreateInternal(PostmasterContext, $("ident parser context"), 0, 1024, 8192);
  oldcxt = MemoryContextSwitchTo(ident_context);
  for (let line_cell__state = { l: ident_lines[0], i: 0 } as ForEachState; line_cell__state.l !== null && line_cell__state.i < line_cell__state.l.length ? (line_cell = ListCell.at(line_cell__state.l.elements, line_cell__state.i), 1) : (line_cell = null, 0); line_cell__state.i++) {
    const tok_line: TokenizedAuthLine = line_cell.ptr_value;
    // don't parse lines that already have errors
    if (tok_line.err_msg !== null) {
      ok = false;
      continue;
    }
    if ((newline = parse_ident_line(tok_line, LOG)) === null) {
      // Parse error; remember there's trouble
      ok = false;
      // Keep parsing the rest of the file so we can report errors on
      // more than the first line.  Error has already been logged, no
      // need for more chatter here.
      continue;
    }
    new_parsed_lines = lappend(new_parsed_lines, newline);
  }
  // Free tokenizer memory
  free_auth_file(file, 0);
  MemoryContextSwitchTo(oldcxt);
  if (!ok) {
    // File contained one or more errors, so bail out. MemoryContextDelete
    // is enough to clean up everything, including regexes.
    MemoryContextDelete(ident_context);
    return false;
  }
  // Loaded new file successfully, replace the one we use
  if (parsed_ident_context !== null) {
    MemoryContextDelete(parsed_ident_context);
  }
  parsed_ident_context = ident_context;
  parsed_ident_lines = new_parsed_lines;
  return true;
}

/**
 * Determine what authentication method should be used when accessing database
 * "database" from frontend "raddr", user "user".  Return the method and
 * an optional argument (stored in fields of *port), and STATUS_OK.
 *
 * If the file does not contain any entry matching the request, we return
 * method = uaImplicitReject.
 */
export function hba_getauthmethod(port: Port): void {
  check_hba(port);
}

/**
 * Return the name of the auth method in use ("gss", "md5", "trust", etc.).
 *
 * The return value is statically allocated (see the UserAuthName array) and
 * should not be freed.
 */
export function hba_authname(auth_method: UserAuth): Ptr {
  return UserAuthName[auth_method];
}
