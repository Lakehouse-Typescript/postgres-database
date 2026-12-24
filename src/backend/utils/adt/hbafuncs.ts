// hbafuncs.c
//   Support functions for SQL views of authentication files.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/hbafuncs.c
import { heap_form_tuple } from '../../access/common/heaptuple.ts';
import { strlist_to_textarray } from '../../catalog/objectaddress.ts';
import { free_auth_file, hba_authname, open_auth_file, parse_hba_line, parse_ident_line, tokenize_auth_file } from '../../libpq/hba.ts';
import { lappend } from '../../nodes/list.ts';
import { construct_array_builtin } from './arrayfuncs.ts';
import { clean_ipv6_addr } from './network.ts';
import { cstring_to_text } from './varlena.ts';
import { InitMaterializedSRF } from '../fmgr/funcapi.ts';
import { HbaFileName, IdentFileName } from '../misc/guc_tables.ts';
import { CurrentMemoryContext, MemoryContextDelete, pstrdup } from '../mmgr/mcxt.ts';
import { tuplestore_puttuple } from '../sort/tuplestore.ts';
import { pg_getnameinfo_all } from '../../../common/ip.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { TEXTOID } from '../../../include/catalog/pg_type_d.ts';
import { clientCertCA, clientCertOff, ctHost, ctHostGSS, ctHostNoGSS, ctHostNoSSL, ctHostSSL, ctLocal, ipCmpAll, ipCmpMask, ipCmpSameHost, ipCmpSameNet, uaGSS, uaLDAP, uaOAuth, uaSSPI } from '../../../include/libpq/hba.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { NI_NUMERICHOST } from '../../../include/system.ts';
import { DEBUG3, ERROR } from '../../../include/utils/elog.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Ptr, fillAs, newArray, newBytes, subArr } from '../../../runtime/c.ts';
import { Int32GetDatum } from '../../../runtime/datum.ts';
import { AllocSetContextCreateInternal } from '../../../runtime/memory.ts';
import type { Tuplestorestate } from '../sort/tuplestore.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { AuthToken, HbaLine, IdentLine, TokenizedAuthLine } from '../../../include/libpq/hba.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { ArrayType } from '../../../include/utils/array.ts';
import type { FILE } from '../../../runtime/stdio.ts';

export const NUM_PG_HBA_FILE_RULES_ATTS = 11;
export const NUM_PG_IDENT_FILE_MAPPINGS_ATTS = 7;

// This macro specifies the maximum number of authentication options
// that are possible with any given authentication method that is supported.
// Currently LDAP supports 12, and there are 3 that are not dependent on
// the auth method here.  It may not actually be possible to set all of them
// at the same time, but we'll set the macro value high enough to be
// conservative and avoid warnings from static analysis tools.

/**
 * Create a text array listing the options specified in the HBA line.
 * Return NULL if no options are specified.
 */
export function get_hba_options(hba: HbaLine): ArrayType {
  let noptions: number = 0;
  noptions = 0;
  const options = newArray<Datum>(15, 0);
  if (hba.auth_method === uaGSS || hba.auth_method === uaSSPI) {
    if (hba.include_realm) {
      options[noptions++] = cstring_to_text($("include_realm=true")) ?? 0;
    }
    if (hba.krb_realm) {
      options[noptions++] = cstring_to_text(psprintf("krb_realm=%s", hba.krb_realm)) ?? 0;
    }
  }
  if (hba.usermap) {
    options[noptions++] = cstring_to_text(psprintf("map=%s", hba.usermap)) ?? 0;
  }
  if (hba.clientcert !== clientCertOff) {
    options[noptions++] = cstring_to_text(psprintf("clientcert=%s", hba.clientcert === clientCertCA ? $("verify-ca") : $("verify-full"))) ?? 0;
  }
  if (hba.pamservice) {
    options[noptions++] = cstring_to_text(psprintf("pamservice=%s", hba.pamservice)) ?? 0;
  }
  if (hba.auth_method === uaLDAP) {
    if (hba.ldapserver) {
      options[noptions++] = cstring_to_text(psprintf("ldapserver=%s", hba.ldapserver)) ?? 0;
    }
    if (hba.ldapport) {
      options[noptions++] = cstring_to_text(psprintf("ldapport=%d", hba.ldapport)) ?? 0;
    }
    if (hba.ldapscheme) {
      options[noptions++] = cstring_to_text(psprintf("ldapscheme=%s", hba.ldapscheme)) ?? 0;
    }
    if (hba.ldaptls) {
      options[noptions++] = cstring_to_text($("ldaptls=true")) ?? 0;
    }
    if (hba.ldapprefix) {
      options[noptions++] = cstring_to_text(psprintf("ldapprefix=%s", hba.ldapprefix)) ?? 0;
    }
    if (hba.ldapsuffix) {
      options[noptions++] = cstring_to_text(psprintf("ldapsuffix=%s", hba.ldapsuffix)) ?? 0;
    }
    if (hba.ldapbasedn) {
      options[noptions++] = cstring_to_text(psprintf("ldapbasedn=%s", hba.ldapbasedn)) ?? 0;
    }
    if (hba.ldapbinddn) {
      options[noptions++] = cstring_to_text(psprintf("ldapbinddn=%s", hba.ldapbinddn)) ?? 0;
    }
    if (hba.ldapbindpasswd) {
      options[noptions++] = cstring_to_text(psprintf("ldapbindpasswd=%s", hba.ldapbindpasswd)) ?? 0;
    }
    if (hba.ldapsearchattribute) {
      options[noptions++] = cstring_to_text(psprintf("ldapsearchattribute=%s", hba.ldapsearchattribute)) ?? 0;
    }
    if (hba.ldapsearchfilter) {
      options[noptions++] = cstring_to_text(psprintf("ldapsearchfilter=%s", hba.ldapsearchfilter)) ?? 0;
    }
    if (hba.ldapscope) {
      options[noptions++] = cstring_to_text(psprintf("ldapscope=%d", hba.ldapscope)) ?? 0;
    }
  }
  if (hba.auth_method === uaOAuth) {
    if (hba.oauth_issuer) {
      options[noptions++] = cstring_to_text(psprintf("issuer=%s", hba.oauth_issuer)) ?? 0;
    }
    if (hba.oauth_scope) {
      options[noptions++] = cstring_to_text(psprintf("scope=%s", hba.oauth_scope)) ?? 0;
    }
    if (hba.oauth_validator) {
      options[noptions++] = cstring_to_text(psprintf("validator=%s", hba.oauth_validator)) ?? 0;
    }
    if (hba.oauth_skip_usermap) {
      options[noptions++] = cstring_to_text(psprintf("delegate_ident_mapping=true")) ?? 0;
    }
  }
  // If you add more options, consider increasing MAX_HBA_OPTIONS.
  if (noptions > 0) {
    return construct_array_builtin(options, noptions, TEXTOID);
  } else {
    return null;
  }
}

// Number of columns in pg_hba_file_rules view

/**
 * fill_hba_line
 *   Build one row of pg_hba_file_rules view, add it to tuplestore.
 *
 * tuple_store: where to store data
 * tupdesc: tuple descriptor for the view
 * rule_number: unique identifier among all valid rules
 * filename: configuration file name (must always be valid)
 * lineno: line number of configuration file (must always be valid)
 * hba: parsed line data (can be NULL, in which case err_msg should be set)
 * err_msg: error message (NULL if none)
 *
 * Note: leaks memory, but we don't care since this is run in a short-lived
 * memory context.
 */
export function fill_hba_line(tuple_store: Tuplestorestate, tupdesc: TupleDescData, rule_number: number, filename: Ptr, lineno: number, hba: HbaLine, err_msg: Ptr): void {
  let tuple: HeapTupleData = null;
  let index: number = 0;
  let lc: ListCell = null;
  let typestr: Ptr = null;
  let addrstr: Ptr = null;
  let maskstr: Ptr = null;
  let options: ArrayType = null;
  const values = newArray<Datum>(11, 0);
  fillAs(values, "datum", 0, 88);
  const nulls = newArray(11, false);
  fillAs(nulls, "bool", 0, 11);
  index = 0;
  // rule_number, nothing on error
  if (err_msg) {
    nulls[index++] = true;
  } else {
    values[index++] = Int32GetDatum(rule_number);
  }
  // file_name
  values[index++] = cstring_to_text(filename) ?? 0;
  // line_number
  values[index++] = Int32GetDatum(lineno);
  if (hba !== null) {
    // type
    // Avoid a default: case so compiler will warn about missing cases
    typestr = null;
    switch (hba.conntype) {
      case ctLocal:
        typestr = $("local");
        break;
      case ctHost:
        typestr = $("host");
        break;
      case ctHostSSL:
        typestr = $("hostssl");
        break;
      case ctHostNoSSL:
        typestr = $("hostnossl");
        break;
      case ctHostGSS:
        typestr = $("hostgssenc");
        break;
      case ctHostNoGSS:
        typestr = $("hostnogssenc");
        break;
    }
    if (typestr) {
      values[index++] = cstring_to_text(typestr) ?? 0;
    } else {
      nulls[index++] = true;
    }
    // database
    if (hba.databases) {
      // Flatten AuthToken list to string list.  It might seem that we
      // should re-quote any quoted tokens, but that has been rejected
      // on the grounds that it makes it harder to compare the array
      // elements to other system catalogs.  That makes entries like
      // "all" or "samerole" formally ambiguous ... but users who name
      // databases/roles that way are inflicting their own pain.
      let names: List = null;
      for (let lc__state = { l: hba.databases, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const tok: AuthToken = lc.ptr_value;
        names = lappend(names, tok.string);
      }
      values[index++] = strlist_to_textarray(names) ?? 0;
    } else {
      nulls[index++] = true;
    }
    // user
    if (hba.roles) {
      // Flatten AuthToken list to string list; see comment above
      let roles: List = null;
      for (let lc__state = { l: hba.roles, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const tok: AuthToken = lc.ptr_value;
        roles = lappend(roles, tok.string);
      }
      values[index++] = strlist_to_textarray(roles) ?? 0;
    } else {
      nulls[index++] = true;
    }
    // address and netmask
    // Avoid a default: case so compiler will warn about missing cases
    addrstr = maskstr = null;
    const buffer = newBytes(1025);
    switch (hba.ip_cmp_method) {
      case ipCmpMask:
        if (hba.hostname) {
          addrstr = hba.hostname;
        } else {
          // Note: if pg_getnameinfo_all fails, it'll set buffer to
          // "???", which we want to return.
          if (hba.addrlen > 0) {
            if (pg_getnameinfo_all(hba.addr, hba.addrlen, buffer, 1025, null, 0, NI_NUMERICHOST) === 0) {
              clean_ipv6_addr(hba.addr.ss_family, buffer);
            }
            addrstr = pstrdup(buffer);
          }
          if (hba.masklen > 0) {
            if (pg_getnameinfo_all(hba.mask, hba.masklen, buffer, 1025, null, 0, NI_NUMERICHOST) === 0) {
              clean_ipv6_addr(hba.mask.ss_family, buffer);
            }
            maskstr = pstrdup(buffer);
          }
        }
        break;
      case ipCmpAll:
        addrstr = $("all");
        break;
      case ipCmpSameHost:
        addrstr = $("samehost");
        break;
      case ipCmpSameNet:
        addrstr = $("samenet");
        break;
    }
    if (addrstr) {
      values[index++] = cstring_to_text(addrstr) ?? 0;
    } else {
      nulls[index++] = true;
    }
    if (maskstr) {
      values[index++] = cstring_to_text(maskstr) ?? 0;
    } else {
      nulls[index++] = true;
    }
    // auth_method
    values[index++] = cstring_to_text(hba_authname(hba.auth_method)) ?? 0;
    // options
    options = get_hba_options(hba);
    if (options) {
      values[index++] = options ?? 0;
    } else {
      nulls[index++] = true;
    }
  } else {
    // no parsing result, so set relevant fields to nulls
    fillAs(subArr(nulls, 3), "bool", 1, 7);
  }
  // error
  if (err_msg) {
    values[NUM_PG_HBA_FILE_RULES_ATTS - 1] = cstring_to_text(err_msg) ?? 0;
  } else {
    nulls[NUM_PG_HBA_FILE_RULES_ATTS - 1] = true;
  }
  tuple = heap_form_tuple(tupdesc, values, nulls);
  tuplestore_puttuple(tuple_store, tuple);
}

/**
 * fill_hba_view
 *   Read the pg_hba.conf file and fill the tuplestore with view records.
 */
export function fill_hba_view(tuple_store: Tuplestorestate, tupdesc: TupleDescData): void {
  let file: FILE = null;
  const hba_lines = [null] as Arr<List>;
  let line: ListCell = null;
  let rule_number: number = 0;
  let hbacxt: MemoryContextData = null;
  let oldcxt: MemoryContextData = null;
  // In the unlikely event that we can't open pg_hba.conf, we throw an
  // error, rather than trying to report it via some sort of view entry.
  // (Most other error conditions should result in a message in a view
  // entry.)
  file = open_auth_file(HbaFileName, ERROR, 0, null);
  tokenize_auth_file(HbaFileName, file, hba_lines, DEBUG3, 0);
  // Now parse all the lines
  hbacxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("hba parser context"), 0, 1024, 8192);
  oldcxt = MemoryContextSwitchTo(hbacxt);
  for (let line__state = { l: hba_lines[0], i: 0 } as ForEachState; line__state.l !== null && line__state.i < line__state.l.length ? (line = ListCell.at(line__state.l.elements, line__state.i), 1) : (line = null, 0); line__state.i++) {
    const tok_line: TokenizedAuthLine = line.ptr_value;
    let hbaline: HbaLine = null;
    // don't parse lines that already have errors
    if (tok_line.err_msg === null) {
      hbaline = parse_hba_line(tok_line, DEBUG3);
    }
    // No error, set a new rule number
    if (tok_line.err_msg === null) {
      rule_number++;
    }
    fill_hba_line(tuple_store, tupdesc, rule_number, tok_line.file_name, tok_line.line_num, hbaline, tok_line.err_msg);
  }
  // Free tokenizer memory
  free_auth_file(file, 0);
  // Free parse_hba_line memory
  MemoryContextSwitchTo(oldcxt);
  MemoryContextDelete(hbacxt);
}

/**
 * pg_hba_file_rules
 *
 * SQL-accessible set-returning function to return all the entries in the
 * pg_hba.conf file.
 */
export function pg_hba_file_rules(fcinfo: FunctionCallInfoBaseData): Datum {
  let rsi: ReturnSetInfo = null;
  // Build tuplestore to hold the result rows.  We must use the Materialize
  // mode to be safe against HBA file changes while the cursor is open. It's
  // also more efficient than having to look up our current position in the
  // parsed list every time.
  InitMaterializedSRF(fcinfo, 0);
  // Fill the tuplestore
  rsi = fcinfo.resultinfo as any as ReturnSetInfo;
  fill_hba_view(rsi.setResult, rsi.setDesc);
  fcinfo.isnull = true;
  return 0;
}

// Number of columns in pg_ident_file_mappings view

/**
 * fill_ident_line: build one row of pg_ident_file_mappings view, add it to
 * tuplestore
 *
 * tuple_store: where to store data
 * tupdesc: tuple descriptor for the view
 * map_number: unique identifier among all valid maps
 * filename: configuration file name (must always be valid)
 * lineno: line number of configuration file (must always be valid)
 * ident: parsed line data (can be NULL, in which case err_msg should be set)
 * err_msg: error message (NULL if none)
 *
 * Note: leaks memory, but we don't care since this is run in a short-lived
 * memory context.
 */
export function fill_ident_line(tuple_store: Tuplestorestate, tupdesc: TupleDescData, map_number: number, filename: Ptr, lineno: number, ident: IdentLine, err_msg: Ptr): void {
  let tuple: HeapTupleData = null;
  let index: number = 0;
  const values = newArray<Datum>(7, 0);
  fillAs(values, "datum", 0, 56);
  const nulls = newArray(7, false);
  fillAs(nulls, "bool", 0, 7);
  index = 0;
  // map_number, nothing on error
  if (err_msg) {
    nulls[index++] = true;
  } else {
    values[index++] = Int32GetDatum(map_number);
  }
  // file_name
  values[index++] = cstring_to_text(filename) ?? 0;
  // line_number
  values[index++] = Int32GetDatum(lineno);
  if (ident !== null) {
    values[index++] = cstring_to_text(ident.usermap) ?? 0;
    values[index++] = cstring_to_text(ident.system_user.string) ?? 0;
    values[index++] = cstring_to_text(ident.pg_user.string) ?? 0;
  } else {
    // no parsing result, so set relevant fields to nulls
    fillAs(subArr(nulls, 3), "bool", 1, 3);
  }
  // error
  if (err_msg) {
    values[NUM_PG_IDENT_FILE_MAPPINGS_ATTS - 1] = cstring_to_text(err_msg) ?? 0;
  } else {
    nulls[NUM_PG_IDENT_FILE_MAPPINGS_ATTS - 1] = true;
  }
  tuple = heap_form_tuple(tupdesc, values, nulls);
  tuplestore_puttuple(tuple_store, tuple);
}

/** Read the pg_ident.conf file and fill the tuplestore with view records. */
export function fill_ident_view(tuple_store: Tuplestorestate, tupdesc: TupleDescData): void {
  let file: FILE = null;
  const ident_lines = [null] as Arr<List>;
  let line: ListCell = null;
  let map_number: number = 0;
  let identcxt: MemoryContextData = null;
  let oldcxt: MemoryContextData = null;
  // In the unlikely event that we can't open pg_ident.conf, we throw an
  // error, rather than trying to report it via some sort of view entry.
  // (Most other error conditions should result in a message in a view
  // entry.)
  file = open_auth_file(IdentFileName, ERROR, 0, null);
  tokenize_auth_file(IdentFileName, file, ident_lines, DEBUG3, 0);
  // Now parse all the lines
  identcxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("ident parser context"), 0, 1024, 8192);
  oldcxt = MemoryContextSwitchTo(identcxt);
  for (let line__state = { l: ident_lines[0], i: 0 } as ForEachState; line__state.l !== null && line__state.i < line__state.l.length ? (line = ListCell.at(line__state.l.elements, line__state.i), 1) : (line = null, 0); line__state.i++) {
    const tok_line: TokenizedAuthLine = line.ptr_value;
    let identline: IdentLine = null;
    // don't parse lines that already have errors
    if (tok_line.err_msg === null) {
      identline = parse_ident_line(tok_line, DEBUG3);
    }
    // no error, set a new mapping number
    if (tok_line.err_msg === null) {
      map_number++;
    }
    fill_ident_line(tuple_store, tupdesc, map_number, tok_line.file_name, tok_line.line_num, identline, tok_line.err_msg);
  }
  // Free tokenizer memory
  free_auth_file(file, 0);
  // Free parse_ident_line memory
  MemoryContextSwitchTo(oldcxt);
  MemoryContextDelete(identcxt);
}

/** SQL-accessible SRF to return all the entries in the pg_ident.conf file. */
export function pg_ident_file_mappings(fcinfo: FunctionCallInfoBaseData): Datum {
  let rsi: ReturnSetInfo = null;
  // Build tuplestore to hold the result rows.  We must use the Materialize
  // mode to be safe against HBA file changes while the cursor is open. It's
  // also more efficient than having to look up our current position in the
  // parsed list every time.
  InitMaterializedSRF(fcinfo, 0);
  // Fill the tuplestore
  rsi = fcinfo.resultinfo as any as ReturnSetInfo;
  fill_ident_view(rsi.setResult, rsi.setDesc);
  fcinfo.isnull = true;
  return 0;
}
