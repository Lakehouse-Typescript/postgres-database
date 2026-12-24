// name.c
//   Functions for the built-in type "name".
//
// name replaces char16 and is carefully implemented so that it
// is a string of physical length NAMEDATALEN.
// DO NOT use hard-coded constants anywhere
// always use NAMEDATALEN as the symbolic constant!   - jolly 8/21/95
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/name.c
import { fetch_search_path } from '../../catalog/namespace.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgtext, pq_sendtext } from '../../libpq/pqformat.ts';
import { list_free } from '../../nodes/list.ts';
import { construct_array_builtin } from './arrayfuncs.ts';
import { varstr_cmp, varstr_sortsupport } from './varlena.ts';
import { get_namespace_name } from '../cache/lsyscache.ts';
import { errcode, errdetail, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll } from '../fmgr/fmgr.ts';
import { GetSessionUserId, GetUserId, GetUserNameFromId } from '../init/miscinit.ts';
import { pg_mbcliplen } from '../mb/mbutils.ts';
import { pstrdup } from '../mmgr/mcxt.ts';
import { NameData } from '../../../include/c.ts';
import { C_COLLATION_OID } from '../../../include/catalog/pg_collation_d.ts';
import { NAMEOID } from '../../../include/catalog/pg_type_d.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { NAMEDATALEN } from '../../../include/pg_config_manual.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { Arr, Datum, Ptr, memcpy, newArray, newBytes } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetName, DatumGetObjectId, DatumGetPointer, Int32GetDatum, NameGetDatum } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import { strlen, strncmp, strncpy } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { ArrayType } from '../../../include/utils/array.ts';
import type { SortSupportData } from '../../../include/utils/sortsupport.ts';

/** For error reports. */
const $c = 'name.c';

// USER I/O ROUTINES (none)                         *

/**
 *   namein  - converts cstring to internal representation
 *
 *   Note:
 *       [Old] Currently if strlen(s) < NAMEDATALEN, the extra chars are nulls
 *       Now, always NULL terminated
 */
export function namein(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: Ptr = DatumGetCString(fcinfo.args[0].value);
  let result: NameData = null;
  let len: number = 0;
  len = strlen(s) | 0;
  // Truncate oversize input
  if (len >= NAMEDATALEN) {
    len = pg_mbcliplen(s, len, NAMEDATALEN - 1);
  }
  // We use palloc0 here to ensure result is zero-padded
  result = NameData.palloc(NAMEDATALEN);
  memcpy(result.data, s, len);
  return NameGetDatum(result);
}

/** nameout - converts internal representation to cstring */
export function nameout(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: NameData = DatumGetName(fcinfo.args[0].value);
  return CStringGetDatum(pstrdup(s.data));
}

/** namerecv      - converts external binary format to name */
export function namerecv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let result: NameData = null;
  let str: Ptr = null;
  const nbytes = [0];
  str = pq_getmsgtext(buf, buf.len - buf.cursor, nbytes);
  if (nbytes[0] >= NAMEDATALEN) {
    throw ereport(21, $c, 91, 'namerecv')(errcode(34103428), errmsg("identifier too long"), errdetail("Identifier must be less than %d characters.", 64));
  }
  result = NameData.palloc(NAMEDATALEN);
  memcpy(result, str, nbytes[0]);
  pfree(str);
  return NameGetDatum(result);
}

/** namesend      - converts name to binary format */
export function namesend(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: NameData = DatumGetName(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendtext(buf, s.data, strlen(s.data) | 0);
  return pq_endtypsend(buf) ?? 0;
}

// COMPARISON/SORTING ROUTINES                       *

/**
 *   nameeq  - returns 1 iff arguments are equal
 *   namene  - returns 1 iff arguments are not equal
 *   namelt  - returns 1 iff a < b
 *   namele  - returns 1 iff a <= b
 *   namegt  - returns 1 iff a > b
 *   namege  - returns 1 iff a >= b
 *
 * Note that the use of strncmp with NAMEDATALEN limit is mostly historical;
 * strcmp would do as well, because we do not allow NAME values that don't
 * have a '\0' terminator.  Whatever might be past the terminator is not
 * considered relevant to comparisons.
 */
export function namecmp(arg1: NameData, arg2: NameData, collid: Oid): number {
  // Fast path for common case used in system catalogs
  if (collid === C_COLLATION_OID) {
    return strncmp(arg1.data, arg2.data, NAMEDATALEN);
  }
  // Else rely on the varstr infrastructure
  return varstr_cmp(arg1.data, strlen(arg1.data) | 0, arg2.data, strlen(arg2.data) | 0, collid);
}

export function nameeq(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: NameData = DatumGetName(fcinfo.args[0].value);
  const arg2: NameData = DatumGetName(fcinfo.args[1].value);
  return BoolGetDatum(namecmp(arg1, arg2, fcinfo.fncollation) === 0);
}

export function namene(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: NameData = DatumGetName(fcinfo.args[0].value);
  const arg2: NameData = DatumGetName(fcinfo.args[1].value);
  return BoolGetDatum(namecmp(arg1, arg2, fcinfo.fncollation) !== 0);
}

export function namelt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: NameData = DatumGetName(fcinfo.args[0].value);
  const arg2: NameData = DatumGetName(fcinfo.args[1].value);
  return BoolGetDatum(namecmp(arg1, arg2, fcinfo.fncollation) < 0);
}

export function namele(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: NameData = DatumGetName(fcinfo.args[0].value);
  const arg2: NameData = DatumGetName(fcinfo.args[1].value);
  return BoolGetDatum(namecmp(arg1, arg2, fcinfo.fncollation) <= 0);
}

export function namegt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: NameData = DatumGetName(fcinfo.args[0].value);
  const arg2: NameData = DatumGetName(fcinfo.args[1].value);
  return BoolGetDatum(namecmp(arg1, arg2, fcinfo.fncollation) > 0);
}

export function namege(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: NameData = DatumGetName(fcinfo.args[0].value);
  const arg2: NameData = DatumGetName(fcinfo.args[1].value);
  return BoolGetDatum(namecmp(arg1, arg2, fcinfo.fncollation) >= 0);
}

export function btnamecmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: NameData = DatumGetName(fcinfo.args[0].value);
  const arg2: NameData = DatumGetName(fcinfo.args[1].value);
  return Int32GetDatum(namecmp(arg1, arg2, fcinfo.fncollation));
}

export function btnamesortsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const ssup: SortSupportData = DatumGetPointer(fcinfo.args[0].value);
  const collid: Oid = ssup.ssup_collation;
  let oldcontext: MemoryContextData = null;
  oldcontext = MemoryContextSwitchTo(ssup.ssup_cxt);
  // Use generic string SortSupport
  varstr_sortsupport(ssup, NAMEOID, collid);
  MemoryContextSwitchTo(oldcontext);
  return 0;
}

/** MISCELLANEOUS PUBLIC ROUTINES                       * */
export function namestrcpy(name: NameData, str: Ptr): void {
  // NB: We need to zero-pad the destination.
  strncpy(name.data, str, NAMEDATALEN);
  name.data$put(NAMEDATALEN - 1, 0 /* \x0 */);
}

/**
 * Compare a NAME to a C string
 *
 * Assumes C collation always; be careful when using this for
 * anything but equality checks!
 */
export function namestrcmp(name: NameData, str: Ptr): number {
  if (name === null && str === null) {
    return 0;
  }
  if (name === null) {
    return -1; // NULL < anything
  }
  if (str === null) {
    return 1; // NULL < anything
  }
  return strncmp(name.data, str, NAMEDATALEN);
}

/** SQL-functions CURRENT_USER, SESSION_USER */
export function current_user(fcinfo: FunctionCallInfoBaseData): Datum {
  return DirectFunctionCall1Coll(namein, 0, CStringGetDatum(GetUserNameFromId(GetUserId(), false)));
}

export function session_user(fcinfo: FunctionCallInfoBaseData): Datum {
  return DirectFunctionCall1Coll(namein, 0, CStringGetDatum(GetUserNameFromId(GetSessionUserId(), false)));
}

/** SQL-functions CURRENT_SCHEMA, CURRENT_SCHEMAS */
export function current_schema(fcinfo: FunctionCallInfoBaseData): Datum {
  const search_path: List = fetch_search_path(false);
  let nspname: Ptr = null;
  if (search_path === null) {
    fcinfo.isnull = true;
    return 0;
  }
  nspname = get_namespace_name(list_nth_cell(search_path, 0).oid_value);
  list_free(search_path);
  if (nspname === null) {
    fcinfo.isnull = true; // recently-deleted namespace?
    return 0;
  }
  return DirectFunctionCall1Coll(namein, 0, CStringGetDatum(nspname));
}

export function current_schemas(fcinfo: FunctionCallInfoBaseData): Datum {
  const search_path: List = fetch_search_path(DatumGetBool(fcinfo.args[0].value));
  let l: ListCell = null;
  let names: Arr<Datum> = null;
  let i: number = 0;
  let array: ArrayType = null;
  names = newArray<Datum>(list_length(search_path), 0);
  i = 0;
  for (let l__state = { l: search_path, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    let nspname: Ptr = null;
    nspname = get_namespace_name(l.oid_value);
    if (nspname) { // watch out for deleted namespace
      names[i] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(nspname));
      i++;
    }
  }
  list_free(search_path);
  array = construct_array_builtin(names, i, NAMEOID);
  return array ?? 0;
}

/**
 * SQL-function nameconcatoid(name, oid) returns name
 *
 * This is used in the information_schema to produce specific_name columns,
 * which are supposed to be unique per schema.  We achieve that (in an ugly
 * way) by appending the object's OID.  The result is the same as
 *   ($1::text || '_' || $2::text)::name
 * except that, if it would not fit in NAMEDATALEN, we make it do so by
 * truncating the name input (not the oid).
 */
export function nameconcatoid(fcinfo: FunctionCallInfoBaseData): Datum {
  const nam: NameData = DatumGetName(fcinfo.args[0].value);
  const oid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  let result: NameData = null;
  let suflen: number = 0;
  let namlen: number = 0;
  const suffix = newBytes(20);
  suflen = pg_snprintf(suffix, 20, "_%u", oid);
  namlen = strlen(nam.data) | 0;
  // Truncate oversize input by truncating name part, not suffix
  if (namlen + suflen >= NAMEDATALEN) {
    namlen = pg_mbcliplen(nam.data, namlen, NAMEDATALEN - 1 - suflen);
  }
  // We use palloc0 here to ensure result is zero-padded
  result = NameData.palloc(NAMEDATALEN);
  memcpy(result.data, nam.data, namlen);
  memcpy(result.data.$add(namlen), suffix, suflen);
  return NameGetDatum(result);
}
