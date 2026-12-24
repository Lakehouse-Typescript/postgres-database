// be-secure-common.c
//
// common implementation-independent SSL support code
//
// While be-secure.c contains the interfaces that the rest of the
// communications code calls, this file contains support routines that are
// used by the library-specific implementations such as be-secure-openssl.c.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/libpq/be-secure-common.c
import { free_auth_file, open_auth_file, tokenize_auth_file } from './hba.ts';
import { lappend } from '../nodes/list.ts';
import { ClosePipeStream, OpenPipeStream } from '../storage/file/fd.ts';
import { parse_bool } from '../utils/adt/bool.ts';
import { errcode, errcode_for_file_access, errcontext_msg, errdetail, errdetail_internal, errmsg } from '../utils/error/elog.ts';
import { HostsFileName } from '../utils/misc/guc_tables.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { replace_percent_placeholders } from '../../common/percentrepl.ts';
import { psprintf } from '../../common/psprintf.ts';
import { pg_strip_crlf } from '../../common/string.ts';
import { wait_result_to_str } from '../../common/wait_error.ts';
import { HostsLine } from '../../include/libpq/hba.ts';
import { HOSTSFILE_EMPTY, HOSTSFILE_LOAD_FAILED, HOSTSFILE_LOAD_OK, HOSTSFILE_MISSING } from '../../include/libpq/libpq.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_head, list_nth_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { ENOENT, S_IRWXG, S_IRWXO, S_IWGRP, S_IXGRP, stat_ } from '../../include/system.ts';
import { ERROR, FATAL, LOG } from '../../include/utils/elog.ts';
import { $, Arr, Ptr, intPtr, memset } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import { stat } from '../../runtime/io.ts';
import { errno, strcmp } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { ferror, fgets } from '../../runtime/stdio.ts';
import { geteuid } from '../../runtime/sys.ts';
import type { AuthToken, TokenizedAuthLine } from '../../include/libpq/hba.ts';
import type { HostsFileLoadResult } from '../../include/libpq/libpq.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { FILE } from '../../runtime/stdio.ts';

/** For error reports. */
const $c = 'be-secure-common.c';

/**
 * Run ssl_passphrase_command
 *
 * prompt will be substituted for %p.  is_server_start determines the loglevel
 * of error messages from executing the command, the loglevel for failures in
 * param substitution will be ERROR regardless of is_server_start.  The actual
 * command used depends on the configuration for the current host.
 *
 * The result will be put in buffer buf, which is of size size.  The return
 * value is the length of the actual result.
 */
export function run_ssl_passphrase_command(cmd: Ptr, prompt: Ptr, is_server_start: boolean, buf: Ptr, size: number): number {
  let loglevel: number = 0;
  let command: Ptr = null;
  let fh: FILE = null;
  let pclose_rc: number = 0;
  let len: number = 0;
  error: {
    loglevel = is_server_start ? ERROR : LOG;
    len = 0;
    buf.$m.i8[buf.$o] = 0 /* \x0 */;
    command = replace_percent_placeholders(cmd, $("ssl_passphrase_command"), "p", prompt);
    fh = OpenPipeStream(command, $("r"));
    if (fh === null) {
      ereport(loglevel, $c, 64, 'run_ssl_passphrase_command')?.(errcode_for_file_access(), errmsg("could not execute command \"%s\": %m", command));
      break error;
    }
    if (fgets(buf, size, fh) === null) {
      if (ferror(fh)) {
        memset(buf, 0, size);
        ereport(loglevel, $c, 76, 'run_ssl_passphrase_command')?.(errcode_for_file_access(), errmsg("could not read from command \"%s\": %m", command));
        break error;
      }
    }
    pclose_rc = ClosePipeStream(fh);
    if (pclose_rc === -1) {
      memset(buf, 0, size);
      ereport(loglevel, $c, 88, 'run_ssl_passphrase_command')?.(errcode_for_file_access(), errmsg("could not close pipe to external command: %m"));
      break error;
    } else if (pclose_rc !== 0) {
      let reason: Ptr = null;
      memset(buf, 0, size);
      reason = wait_result_to_str(pclose_rc);
      ereport(loglevel, $c, 99, 'run_ssl_passphrase_command')?.(errcode_for_file_access(), errmsg("command \"%s\" failed", command), errdetail_internal("%s", reason));
      pfree(reason);
      break error;
    }
    // strip trailing newline and carriage return
    len = pg_strip_crlf(buf);
  }
  pfree(command);
  return len | 0;
}

/** Check permissions for SSL key files. */
export function check_ssl_key_file_permissions(ssl_key_file: Ptr, isServerStart: boolean): boolean {
  const loglevel: number = isServerStart ? FATAL : LOG;
  const buf = new stat_();
  if (stat(ssl_key_file, buf) !== 0) {
    ereport(loglevel, $c, 128, 'check_ssl_key_file_permissions')?.(errcode_for_file_access(), errmsg("could not access private key file \"%s\": %m", ssl_key_file));
    return false;
  }
  // Key file must be a regular file
  if (!((buf.st_mode & 61440) === 32768)) {
    ereport(loglevel, $c, 138, 'check_ssl_key_file_permissions')?.(errcode(22), errmsg("private key file \"%s\" is not a regular file", ssl_key_file));
    return false;
  }
  // Refuse to load key files owned by users other than us or root, and
  // require no public access to the key file.  If the file is owned by us,
  // require mode 0600 or less.  If owned by root, require 0640 or less to
  // allow read access through either our gid or a supplementary gid that
  // allows us to read system-wide certificates.
  //
  // Note that roughly similar checks are performed in
  // src/interfaces/libpq/fe-secure-openssl.c so any changes here may need
  // to be made there as well.  The environment is different though; this
  // code can assume that we're not running as root.
  //
  // Ideally we would do similar permissions checks on Windows, but it is
  // not clear how that would work since Unix-style permissions may not be
  // available.
  if (buf.st_uid !== geteuid() && buf.st_uid !== 0) {
    ereport(loglevel, $c, 164, 'check_ssl_key_file_permissions')?.(errcode(22), errmsg("private key file \"%s\" must be owned by the database user or root", ssl_key_file));
    return false;
  }
  if (buf.st_uid === geteuid() && (buf.st_mode & (S_IRWXG | S_IRWXO)) !== 0 || buf.st_uid === 0 && (buf.st_mode & (S_IWGRP | S_IXGRP | S_IRWXO)) !== 0) {
    ereport(loglevel, $c, 174, 'check_ssl_key_file_permissions')?.(errcode(22), errmsg("private key file \"%s\" has group or world access", ssl_key_file), errdetail("File must have permissions u=rw (0600) or less if owned by the database user, or permissions u=rw,g=r (0640) or less if owned by root."));
    return false;
  }
  return true;
}

/**
 * parse_hosts_line
 *
 * Parses a loaded line from the pg_hosts.conf configuration and pulls out the
 * hostname, certificate, key and CA parts in order to build an SNI config in
 * the TLS backend. Validation of the parsed values is left for the TLS backend
 * to implement.
 */
export function parse_hosts_line(tok_line: TokenizedAuthLine, elevel: number): HostsLine {
  let parsedline: HostsLine = null;
  let tokens: List = null;
  let field: ListCell = null;
  let token: AuthToken = null;
  parsedline = new HostsLine();
  parsedline.sourcefile = pstrdup(tok_line.file_name);
  parsedline.linenumber = tok_line.line_num;
  parsedline.rawline = pstrdup(tok_line.raw_line);
  parsedline.hostnames = null;
  // Initialize optional fields
  parsedline.ssl_passphrase_cmd = null;
  parsedline.ssl_passphrase_reload = false;
  // Hostname
  field = list_head(tok_line.fields);
  tokens = field.ptr_value;
  {
    let hostname: AuthToken = null;
    let hostname__outerloop: AuthToken = intPtr(1);
    for (; hostname__outerloop; hostname__outerloop = null) {
      for (let hostname__state = { l: tokens, i: 0 } as ForEachState; hostname__state.l !== null && hostname__state.i < hostname__state.l.length && (hostname = ListCell.at(hostname__state.l.elements, hostname__state.i).ptr_value, true); hostname__state.i++) {
        if (tokens.length > 1 && (strcmp(hostname.string, $("*")) === 0 || strcmp(hostname.string, $("/no_sni/")) === 0)) {
          ereport(elevel, $c, 220, 'parse_hosts_line')?.(errcode(22), errmsg("default and non-SNI entries cannot be mixed with other entries"), errcontext_msg("line %d of configuration file \"%s\"", tok_line.line_num, tok_line.file_name));
          return null;
        }
        parsedline.hostnames = lappend(parsedline.hostnames, pstrdup(hostname.string));
      }
    }
  }
  // SSL Certificate (Required)
  field = lnext(tok_line.fields, field);
  if (field === null) {
    ereport(elevel, $c, 235, 'parse_hosts_line')?.(errcode(22), errmsg("missing entry at end of line"), errcontext_msg("line %d of configuration file \"%s\"", tok_line.line_num, tok_line.file_name));
    return null;
  }
  tokens = field.ptr_value;
  if (tokens.length > 1) {
    ereport(elevel, $c, 245, 'parse_hosts_line')?.(errcode(22), errmsg("multiple values specified for SSL certificate"), errcontext_msg("line %d of configuration file \"%s\"", tok_line.line_num, tok_line.file_name));
    return null;
  }
  token = list_nth_cell(tokens, 0).ptr_value;
  parsedline.ssl_cert = pstrdup(token.string);
  // SSL key (Required)
  field = lnext(tok_line.fields, field);
  if (field === null) {
    ereport(elevel, $c, 259, 'parse_hosts_line')?.(errcode(22), errmsg("missing entry at end of line"), errcontext_msg("line %d of configuration file \"%s\"", tok_line.line_num, tok_line.file_name));
    return null;
  }
  tokens = field.ptr_value;
  if (tokens.length > 1) {
    ereport(elevel, $c, 269, 'parse_hosts_line')?.(errcode(22), errmsg("multiple values specified for SSL key"), errcontext_msg("line %d of configuration file \"%s\"", tok_line.line_num, tok_line.file_name));
    return null;
  }
  token = list_nth_cell(tokens, 0).ptr_value;
  parsedline.ssl_key = pstrdup(token.string);
  // SSL CA (optional)
  field = lnext(tok_line.fields, field);
  if (field === null) {
    return parsedline;
  }
  tokens = field.ptr_value;
  if (tokens.length > 1) {
    ereport(elevel, $c, 286, 'parse_hosts_line')?.(errcode(22), errmsg("multiple values specified for SSL CA"), errcontext_msg("line %d of configuration file \"%s\"", tok_line.line_num, tok_line.file_name));
    return null;
  }
  token = list_nth_cell(tokens, 0).ptr_value;
  parsedline.ssl_ca = pstrdup(token.string);
  // SSL Passphrase Command (optional)
  field = lnext(tok_line.fields, field);
  if (field) {
    tokens = field.ptr_value;
    if (tokens.length > 1) {
      ereport(elevel, $c, 303, 'parse_hosts_line')?.(errcode(22), errmsg("multiple values specified for SSL passphrase command"), errcontext_msg("line %d of configuration file \"%s\"", tok_line.line_num, tok_line.file_name));
      return null;
    }
    token = list_nth_cell(tokens, 0).ptr_value;
    parsedline.ssl_passphrase_cmd = pstrdup(token.string);
    // SSL Passphrase Command support reload (optional). This field is
    // only supported if there was a passphrase command parsed first, so
    // nest it under the previous token.
    field = lnext(tok_line.fields, field);
    if (field) {
      tokens = field.ptr_value;
      token = list_nth_cell(tokens, 0).ptr_value;
      // There should be no more tokens after this, if there are break
      // parsing and report error to avoid silently accepting incorrect
      // config.
      if (lnext(tok_line.fields, field)) {
        ereport(elevel, $c, 331, 'parse_hosts_line')?.(errcode(22), errmsg("extra fields at end of line"), errcontext_msg("line %d of configuration file \"%s\"", tok_line.line_num, tok_line.file_name));
        return null;
      }
      if (tokens.length > 1 || !parse_bool(token.string, parsedline.ssl_passphrase_reload$)) {
        ereport(elevel, $c, 341, 'parse_hosts_line')?.(errcode(22), errmsg("incorrect syntax for boolean value SSL_passphrase_cmd_reload"), errcontext_msg("line %d of configuration file \"%s\"", tok_line.line_num, tok_line.file_name));
        return null;
      }
    }
  }
  return parsedline;
}

/**
 * load_hosts
 *
 * Reads and parses the pg_hosts.conf configuration file and passes back a List
 * of HostsLine elements containing the parsed lines, or NIL in case of an empty
 * file.  The list is returned in the hosts parameter. The function will return
 * a HostsFileLoadResult value detailing the result of the operation.  When
 * the hosts configuration failed to load, the err_msg variable may have more
 * information in case it was passed as non-NULL.
 */
export function load_hosts(hosts_: Arr<List>, err_msg: Arr<Ptr>): HostsFileLoadResult {
  let file: FILE = null;
  let line: ListCell = null;
  const hosts_lines = [null] as Arr<List>;
  let parsed_lines: List = null;
  let newline: HostsLine = null;
  let ok: boolean = true;
  // If we cannot return results then error out immediately. This implies
  // API misuse or a similar kind of programmer error.
  if (hosts_ === null) {
    if (err_msg) {
      err_msg[0] = psprintf("cannot load config from \"%s\", return variable missing", HostsFileName);
    }
    return HOSTSFILE_LOAD_FAILED;
  }
  hosts_[0] = null;
  // This is not an auth file per se, but it is using the same file format
  // as the pg_hba and pg_ident files and thus the same code infrastructure.
  // A future TODO might be to rename the supporting code with a more
  // generic name?
  file = open_auth_file(HostsFileName, LOG, 0, err_msg);
  if (file === null) {
    if (errno === ENOENT) {
      return HOSTSFILE_MISSING;
    }
    return HOSTSFILE_LOAD_FAILED;
  }
  tokenize_auth_file(HostsFileName, file, hosts_lines, LOG, 0);
  for (let line__state = { l: hosts_lines[0], i: 0 } as ForEachState; line__state.l !== null && line__state.i < line__state.l.length ? (line = ListCell.at(line__state.l.elements, line__state.i), 1) : (line = null, 0); line__state.i++) {
    const tok_line: TokenizedAuthLine = line.ptr_value;
    // Mark processing as not-ok in case lines are found with errors in
    // tokenization (.err_msg is set) or during parsing.
    if (tok_line.err_msg !== null || (newline = parse_hosts_line(tok_line, LOG)) === null) {
      ok = false;
      continue;
    }
    parsed_lines = lappend(parsed_lines, newline);
  }
  // Free memory from tokenizer
  free_auth_file(file, 0);
  hosts_[0] = parsed_lines;
  if (!ok) {
    if (err_msg) {
      err_msg[0] = psprintf("loading config from \"%s\" failed due to parsing error", HostsFileName);
    }
    return HOSTSFILE_LOAD_FAILED;
  }
  if (parsed_lines === null) {
    return HOSTSFILE_EMPTY;
  }
  return HOSTSFILE_LOAD_OK;
}
