// acl.c
//   Basic access control list data structures manipulation routines.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/adt/acl.c
import { heap_form_tuple } from '../../access/common/heaptuple.ts';
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitEntry } from '../../access/common/tupdesc.ts';
import { boot_get_role_oid } from '../../bootstrap/bootstrap.ts';
import { object_aclcheck, object_aclcheck_ext, pg_attribute_aclcheck_all, pg_attribute_aclcheck_all_ext, pg_attribute_aclcheck_ext, pg_class_aclcheck, pg_class_aclcheck_ext, pg_largeobject_aclcheck_snapshot, pg_parameter_aclcheck } from '../../catalog/aclchk.ts';
import { IsReservedName } from '../../catalog/catalog.ts';
import { RangeVarGetRelidExtended, get_namespace_oid, makeRangeVarFromNameList } from '../../catalog/namespace.ts';
import { LargeObjectExistsWithSnapshot } from '../../catalog/pg_largeobject.ts';
import { get_database_oid } from '../../commands/dbcommands.ts';
import { get_language_oid } from '../../commands/proclang.ts';
import { get_tablespace_oid } from '../../commands/tablespace.ts';
import { BlessTupleDesc } from '../../executor/execTuples.ts';
import { get_foreign_data_wrapper_oid, get_foreign_server_oid } from '../../foreign/foreign.ts';
import { bloom_add_element, bloom_create, bloom_free, bloom_lacks_element } from '../../lib/bloomfilter.ts';
import { lappend_oid, list_copy, list_free, list_make1_impl, list_member_oid } from '../../nodes/list.ts';
import { lo_compat_privileges } from '../../storage/large_object/inv_api.ts';
import { oid_cmp } from './oid.ts';
import { regprocedurein, regtypein } from './regproc.ts';
import { cstring_to_text, textToQualifiedNameList, text_to_cstring } from './varlena.ts';
import { ReleaseCatCacheList } from '../cache/catcache.ts';
import { CacheRegisterSyscacheCallback } from '../cache/inval.ts';
import { get_rel_name, get_rel_relkind } from '../cache/lsyscache.ts';
import { GetSysCacheHashValue, GetSysCacheOid, ReleaseSysCache, SearchSysCache1, SearchSysCache2, SearchSysCacheList } from '../cache/syscache.ts';
import { errcode, errdetail, errdetail_internal, errhint, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, pg_detoast_datum, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { end_MultiFuncCall, init_MultiFuncCall, per_MultiFuncCall } from '../fmgr/funcapi.ts';
import { MyDatabaseId, work_mem } from '../init/globals.ts';
import { GetSessionUserId, GetUserId, GetUserNameFromId, Mode } from '../init/miscinit.ts';
import { superuser_arg } from '../misc/superuser.ts';
import { TopMemoryContext, pstrdup } from '../mmgr/mcxt.ts';
import { GetActiveSnapshot } from '../time/snapmgr.ts';
import { InvalidAttrNumber } from '../../../include/access/attnum.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { RVR_MISSING_OK } from '../../../include/catalog/namespace.ts';
import { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import { FormData_pg_auth_members } from '../../../include/catalog/pg_auth_members.ts';
import { FormData_pg_authid } from '../../../include/catalog/pg_authid.ts';
import { BOOTSTRAP_SUPERUSERID, ROLE_PG_DATABASE_OWNER } from '../../../include/catalog/pg_authid_d.ts';
import { RELKIND_SEQUENCE } from '../../../include/catalog/pg_class_d.ts';
import { FormData_pg_database } from '../../../include/catalog/pg_database.ts';
import { DatabaseRelationId } from '../../../include/catalog/pg_database_d.ts';
import { ForeignDataWrapperRelationId } from '../../../include/catalog/pg_foreign_data_wrapper_d.ts';
import { ForeignServerRelationId } from '../../../include/catalog/pg_foreign_server_d.ts';
import { LanguageRelationId } from '../../../include/catalog/pg_language_d.ts';
import { NamespaceRelationId } from '../../../include/catalog/pg_namespace_d.ts';
import { ProcedureRelationId } from '../../../include/catalog/pg_proc_d.ts';
import { TableSpaceRelationId } from '../../../include/catalog/pg_tablespace_d.ts';
import { ACLITEMOID, BOOLOID, OIDOID, TEXTOID, TypeRelationId } from '../../../include/catalog/pg_type_d.ts';
import { ATTNAME, AUTHMEMMEMROLE, AUTHMEMROLEMEM, AUTHNAME, AUTHOID, DATABASEOID } from '../../../include/catalog/syscache_ids.ts';
import { hash_uint32_extended } from '../../../include/common/hashfn.inline.ts';
import { HeapTupleGetDatum } from '../../../include/funcapi.inline.ts';
import { BootstrapProcessing } from '../../../include/miscadmin.ts';
import { ExprEndResult, ExprMultipleResult } from '../../../include/nodes/execnodes.ts';
import { T_OidList } from '../../../include/nodes/nodes.ts';
import { ACL_ALTER_SYSTEM, ACL_CONNECT, ACL_CREATE, ACL_CREATE_TEMP, ACL_DELETE, ACL_EXECUTE, ACL_INSERT, ACL_MAINTAIN, ACL_NO_RIGHTS, ACL_REFERENCES, ACL_SELECT, ACL_SET, ACL_TRIGGER, ACL_TRUNCATE, ACL_UPDATE, ACL_USAGE, DROP_CASCADE, DROP_RESTRICT, N_ACL_RIGHTS, OBJECT_COLUMN, OBJECT_DATABASE, OBJECT_DOMAIN, OBJECT_FDW, OBJECT_FOREIGN_SERVER, OBJECT_FUNCTION, OBJECT_LANGUAGE, OBJECT_LARGEOBJECT, OBJECT_PARAMETER_ACL, OBJECT_SCHEMA, OBJECT_SEQUENCE, OBJECT_TABLE, OBJECT_TABLESPACE, OBJECT_TYPE, ROLESPEC_CSTRING, ROLESPEC_CURRENT_ROLE, ROLESPEC_CURRENT_USER, ROLESPEC_PUBLIC, ROLESPEC_SESSION_USER } from '../../../include/nodes/parsenodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_make_oid_cell } from '../../../include/nodes/pg_list.inline.ts';
import { NAMEDATALEN } from '../../../include/pg_config_manual.ts';
import { pg_popcount64 } from '../../../include/port/pg_bitutils.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { _ISalnum, _ISalpha, _ISspace } from '../../../include/system.ts';
import { ACLCHECK_NO_PRIV, ACLCHECK_OK, ACLITEM_ALL_GOPTION_BITS, ACLMASK_ALL, ACLMASK_ANY, ACL_ALL_RIGHTS_DATABASE, ACL_ALL_RIGHTS_FDW, ACL_ALL_RIGHTS_FOREIGN_SERVER, ACL_ALL_RIGHTS_FUNCTION, ACL_ALL_RIGHTS_LANGUAGE, ACL_ALL_RIGHTS_LARGEOBJECT, ACL_ALL_RIGHTS_PARAMETER_ACL, ACL_ALL_RIGHTS_RELATION, ACL_ALL_RIGHTS_SCHEMA, ACL_ALL_RIGHTS_SEQUENCE, ACL_ALL_RIGHTS_TABLESPACE, ACL_ALL_RIGHTS_TYPE, ACL_ALTER_SYSTEM_CHR, ACL_CONNECT_CHR, ACL_CREATE_CHR, ACL_CREATE_TEMP_CHR, ACL_DELETE_CHR, ACL_EXECUTE_CHR, ACL_ID_PUBLIC, ACL_INSERT_CHR, ACL_MAINTAIN_CHR, ACL_MODECHG_ADD, ACL_MODECHG_DEL, ACL_MODECHG_EQL, ACL_REFERENCES_CHR, ACL_SELECT_CHR, ACL_SET_CHR, ACL_TRIGGER_CHR, ACL_TRUNCATE_CHR, ACL_UPDATE_CHR, ACL_USAGE_CHR, AclItem } from '../../../include/utils/acl.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { pg_strcasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, alignDown, arrAt, asArr, bytesOf, elemAt, firstOf, memOf, memcmp, memcpy, memmove, newArray, newBytes, numbers, offOf, padArray, ptrTo, readI32, scalarBox, setPlain, shl64, structArray, typed } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetChar, DatumGetInt16, DatumGetInt64, DatumGetName, DatumGetObjectId, DatumGetPointer, ObjectIdGetDatum, SET_VARSIZE, UInt32GetDatum, UInt64GetDatum, VARSIZE } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { __ctype_b_loc, strchr, strcmp, strlen } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { pg_sprintf } from '../../../runtime/printf.ts';
import { pg_qsort, qunique } from '../../../runtime/sort.ts';
import type { bloom_filter } from '../../lib/bloomfilter.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { NameData } from '../../../include/c.ts';
import type { SysCacheIdentifier } from '../../../include/catalog/syscache_ids.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { FuncCallContext } from '../../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { AclMode, DropBehavior, ObjectType, RoleSpec } from '../../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { RangeVar } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { AclMaskHow, AclResult } from '../../../include/utils/acl.ts';
import type { CatCList } from '../../../include/utils/catcache.ts';
import type { SnapshotData } from '../../../include/utils/snapshot.ts';

export const ROLES_LIST_BLOOM_THRESHOLD = 1024;

/**
 * We frequently need to test whether a given role is a member of some other
 * role.  In most of these tests the "given role" is the same, namely the
 * active current user.  So we can optimize it by keeping cached lists of all
 * the roles the "given role" is a member of, directly or indirectly.
 *
 * Possibly this mechanism should be generalized to allow caching membership
 * info for multiple roles?
 *
 * Each element of cached_roles is an OID list of constituent roles for the
 * corresponding element of cached_role (always including the cached_role
 * itself).  There's a separate cache for each RoleRecurseType, with the
 * corresponding semantics.
 */

export type RoleRecurseType = number;
export const ROLERECURSE_MEMBERS: number = 0;
export const ROLERECURSE_PRIVS: number = 1;
export const ROLERECURSE_SETROLE: number = 2;

export class priv_map extends Struct {
  name: Ptr = null;
  value: AclMode = 0n;
  $copy(s: any): void { this.name = s.name; this.value = s.value; }
  $clear(): void { this.name = null; this.value = 0n; }
  static at(p: priv_map, i: number): priv_map { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["name", 0, "ptr", 0], ["value", 8, "u64", 0]];
}

/** For error reports. */
const $c = 'acl.c';

// We frequently need to test whether a given role is a member of some other
// role.  In most of these tests the "given role" is the same, namely the
// active current user.  So we can optimize it by keeping cached lists of all
// the roles the "given role" is a member of, directly or indirectly.
//
// Possibly this mechanism should be generalized to allow caching membership
// info for multiple roles?
//
// Each element of cached_roles is an OID list of constituent roles for the
// corresponding element of cached_role (always including the cached_role
// itself).  There's a separate cache for each RoleRecurseType, with the
// corresponding semantics.
// recurse unconditionally
// recurse through inheritable grants
// recurse through grants with set_option
export const cached_role: Arr<Oid> = new Uint32Array([InvalidOid, InvalidOid, InvalidOid]);
export const cached_roles: Arr<List> = [null, null, null];

export let cached_db_hash: number = 0;
export function set_cached_db_hash(v: number): number { return (cached_db_hash = v); }

// If the list of roles gathered by roles_is_member_of() grows larger than the
// below threshold, a Bloom filter is created to speed up list membership
// checks.  This threshold is set arbitrarily high to avoid the overhead of
// creating the Bloom filter until it seems likely to provide a net benefit.

/**
 * Test whether an identifier char can be left unquoted in ACLs.
 *
 * Formerly, we used isalnum() even on non-ASCII characters, resulting in
 * unportable behavior.  To ensure dump compatibility with old versions,
 * we now treat high-bit-set characters as always requiring quoting during
 * putid(), but getid() will always accept them without quotes.
 */
export function is_safe_acl_char(c: number, is_getid: boolean): boolean {
  if (c & 0x80) {
    return is_getid;
  }
  return (__ctype_b_loc()[0][c] & _ISalnum) !== 0 || c === 95 /* '_' */;
}

/**
 * getid
 *   Consumes the first alphanumeric string (identifier) found in string
 *   's', ignoring any leading white space.  If it finds a double quote
 *   it returns the word inside the quotes.
 *
 * RETURNS:
 *   the string position in 's' that points to the next non-space character
 *   in 's', after any quotes.  Also:
 *   - loads the identifier into 'n'.  (If no identifier is found, 'n'
 *     contains an empty string.)  'n' must be NAMEDATALEN bytes.
 *
 * Errors are reported via ereport, unless escontext is an ErrorSaveData node,
 * in which case we log the error there and return NULL.
 */
export function getid(s_in: Ptr, n: Ptr, escontext: Node): Ptr {
  let s$ = memOf(s_in), s = offOf(s_in);
  let len: number = 0;
  let in_quotes: boolean = false;
  while (__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISspace) {
    s++;
  }
  for (; s$.i8[s] !== 0 /* \x0 */ && (in_quotes || s$.i8[s] === 34 /* '"' */ || is_safe_acl_char(s$.i8[s] & 0xff, true)); ptrTo(s$, s++)) {
    if (s$.i8[s] === 34 /* '"' */) {
      if (!in_quotes) {
        in_quotes = true;
        continue;
      }
      // safe to look at next char (could be '\0' though)
      if (s$.i8[s + 1] !== 34 /* '"' */) {
        in_quotes = false;
        continue;
      }
      // it's an escaped double quote; skip the escaping char
      s++;
    }
    // Add the character to the string
    if (len >= NAMEDATALEN - 1) {
      errsave(escontext, $c, 204, 'getid')?.(errcode(34103428), errmsg("identifier too long"), errdetail("Identifier must be less than %d characters.", 64));
      return null;
    }
    n.$m.i8[n.$o + len++] = s$.i8[s];
  }
  n.$m.i8[n.$o + len] = 0 /* \x0 */;
  while (__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISspace) {
    s++;
  }
  return ptrTo(s$, s);
}

/**
 * Write a role name at *p, adding double quotes if needed.
 * There must be at least (2*NAMEDATALEN)+2 bytes available at *p.
 * This needs to be kept in sync with dequoteAclUserName in pg_dump/dumputils.c
 */
export function putid(p_in: Ptr, s: Ptr): void {
  let p$ = memOf(p_in), p = offOf(p_in);
  let src$: Mem = null, src = 0;
  let safe: boolean = true;
  // Detect whether we need to use double quotes
  for (src$ = memOf(s), src = offOf(s); src$.i8[src]; ptrTo(src$, src++)) {
    if (!is_safe_acl_char(src$.i8[src] & 0xff, false)) {
      safe = false;
      break;
    }
  }
  if (!safe) {
    p$.i8[p++] = 34 /* '"' */;
  }
  for (src$ = memOf(s), src = offOf(s); src$.i8[src]; ptrTo(src$, src++)) {
    // A double quote character in a username is encoded as ""
    if (src$.i8[src] === 34 /* '"' */) {
      p$.i8[p++] = 34 /* '"' */;
    }
    p$.i8[p++] = src$.i8[src];
  }
  if (!safe) {
    p$.i8[p++] = 34 /* '"' */;
  }
  p$.i8[p] = 0 /* \x0 */;
}

/**
 * aclparse
 *   Consumes and parses an ACL specification of the form:
 *       [group|user] [A-Za-z0-9]*=[rwaR]*
 *   from string 's', ignoring any leading white space or white space
 *   between the optional id type keyword (group|user) and the actual
 *   ACL specification.
 *
 *   The group|user decoration is unnecessary in the roles world,
 *   but we still accept it for backward compatibility.
 *
 *   This routine is called by the parser as well as aclitemin(), hence
 *   the added generality.
 *
 *   In bootstrap mode, we consult a hard-wired list of role names
 *   (see bootstrap.c) rather than trying to access the catalogs.
 *
 * RETURNS:
 *   the string position in 's' immediately following the ACL
 *   specification.  Also:
 *   - loads the structure pointed to by 'aip' with the appropriate
 *     UID/GID, id type identifier and mode type values.
 *
 * Errors are reported via ereport, unless escontext is an ErrorSaveData node,
 * in which case we log the error there and return NULL.
 */
export function aclparse(s_in: Ptr, aip: AclItem, escontext: Node): Ptr {
  let $tmp: Ptr;
  let s$ = memOf(s_in), s = offOf(s_in);
  let privs: AclMode = 0n;
  let goption: AclMode = 0n;
  let read: AclMode = 0n;
  const name = newBytes(64);
  s$ = memOf($tmp = getid(ptrTo(s$, s), name, escontext)), s = offOf($tmp);
  if (s$ === null) {
    return null;
  }
  if (s$.i8[s] !== 61 /* '=' */) {
    // we just read a keyword, not a name
    if (strcmp(name, $("group")) !== 0 && strcmp(name, $("user")) !== 0) {
      errsave(escontext, $c, 296, 'aclparse')?.(errcode(33685634), errmsg("unrecognized key word: \"%s\"", name), errhint("ACL key word must be \"group\" or \"user\"."));
      return null;
    }
    // move s to the name beyond the keyword
    s$ = memOf($tmp = getid(ptrTo(s$, s), name, escontext)), s = offOf($tmp);
    if (s$ === null) {
      return null;
    }
    if (name.$m.i8[name.$o] === 0 /* \x0 */) {
      errsave(escontext, $c, 305, 'aclparse')?.(errcode(33685634), errmsg("missing name"), errhint("A name must follow the \"group\" or \"user\" key word."));
      return null;
    }
  }
  if (s$.i8[s] !== 61 /* '=' */) {
    errsave(escontext, $c, 312, 'aclparse')?.(errcode(33685634), errmsg("missing \"=\" sign"));
    return null;
  }
  privs = goption = 0n;
  for (++s, read = 0n; (__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISalpha) !== 0 || s$.i8[s] === 42 /* \x2a */; ptrTo(s$, s++)) {
    switch (s$.i8[s]) {
      case 42 /* \x2a */:
        goption = goption | read;
        break;
      case ACL_INSERT_CHR:
        read = 1n;
        break;
      case ACL_SELECT_CHR:
        read = 2n;
        break;
      case ACL_UPDATE_CHR:
        read = 4n;
        break;
      case ACL_DELETE_CHR:
        read = 8n;
        break;
      case ACL_TRUNCATE_CHR:
        read = 16n;
        break;
      case ACL_REFERENCES_CHR:
        read = 32n;
        break;
      case ACL_TRIGGER_CHR:
        read = 64n;
        break;
      case ACL_EXECUTE_CHR:
        read = 128n;
        break;
      case ACL_USAGE_CHR:
        read = 256n;
        break;
      case ACL_CREATE_CHR:
        read = 512n;
        break;
      case ACL_CREATE_TEMP_CHR:
        read = 1024n;
        break;
      case ACL_CONNECT_CHR:
        read = 2048n;
        break;
      case ACL_SET_CHR:
        read = 4096n;
        break;
      case ACL_ALTER_SYSTEM_CHR:
        read = 8192n;
        break;
      case ACL_MAINTAIN_CHR:
        read = 16384n;
        break;
      default:
        errsave(escontext, $c, 371, 'aclparse')?.(errcode(33685634), errmsg("invalid mode character: must be one of \"%s\"", "arwdDxtXUCTcsAm"));
        return null;
    }
    privs = privs | read;
  }
  if (name.$m.i8[name.$o] === 0 /* \x0 */) {
    aip.ai_grantee = ACL_ID_PUBLIC;
  } else {
    if (Mode === BootstrapProcessing) {
      aip.ai_grantee = boot_get_role_oid(name);
    } else {
      aip.ai_grantee = get_role_oid(name, true);
    }
    if (aip.ai_grantee === 0) {
      errsave(escontext, $c, 389, 'aclparse')?.(errcode(67137668), errmsg("role \"%s\" does not exist", name));
      return null;
    }
  }
  // XXX Allow a degree of backward compatibility by defaulting the grantor
  // to the superuser.  We condone that practice in the catalog .dat files
  // (i.e., in bootstrap mode) for brevity; otherwise, issue a warning.
  if (s$.i8[s] === 47 /* \x2f */) {
    const name2 = newBytes(64);
    s$ = memOf($tmp = getid(ptrTo(s$, s + 1), name2, escontext)), s = offOf($tmp);
    if (s$ === null) {
      return null;
    }
    if (name2.$m.i8[name2.$o] === 0 /* \x0 */) {
      errsave(escontext, $c, 405, 'aclparse')?.(errcode(33685634), errmsg("a name must follow the \"/\" sign"));
      return null;
    }
    if (Mode === BootstrapProcessing) {
      aip.ai_grantor = boot_get_role_oid(name2);
    } else {
      aip.ai_grantor = get_role_oid(name2, true);
    }
    if (aip.ai_grantor === 0) {
      errsave(escontext, $c, 413, 'aclparse')?.(errcode(67137668), errmsg("role \"%s\" does not exist", name2));
      return null;
    }
  } else {
    aip.ai_grantor = BOOTSTRAP_SUPERUSERID;
    if (Mode !== BootstrapProcessing) {
      ereport(19, $c, 421, 'aclparse')?.(errcode(1792), errmsg("defaulting grantor to user ID %u", 10));
    }
  }
  aip.ai_privs = privs & 4294967295n | BigInt.asUintN(64, (goption & 4294967295n) << 32n);
  return ptrTo(s$, s);
}

/**
 * allocacl
 *   Allocates storage for a new Acl with 'n' entries.
 *
 * RETURNS:
 *   the new Acl
 */
export function allocacl(n: number): ArrayType {
  let new_acl: ArrayType = null;
  let size: number = 0;
  if (n < 0) {
    throw elog(21, $c, 446, 'allocacl')("invalid size: %d", n);
  }
  size = 24 + n * AclItem.$size;
  new_acl = ArrayType.palloc(size);
  SET_VARSIZE(new_acl, size);
  new_acl.ndim = 1;
  new_acl.dataoffset = 0; // we never put in any nulls
  new_acl.elemtype = ACLITEMOID;
  arrAt(new_acl.$add(ArrayType.$size + (4 * new_acl.ndim)), "i32")[0] = 1;
  arrAt(new_acl.$add(ArrayType.$size), "i32")[0] = n;
  return new_acl;
}

/** Create a zero-entry ACL */
export function make_empty_acl(): ArrayType {
  return allocacl(0);
}

/** Copy an ACL */
export function aclcopy(orig_acl: ArrayType): ArrayType {
  let result_acl: ArrayType = null;
  result_acl = allocacl(readI32(orig_acl.$add(ArrayType.$size)));
  memcpy(AclItem.from(result_acl, result_acl.dataoffset !== 0 ? result_acl.dataoffset : alignDown(ArrayType.$size + 8 * result_acl.ndim + 7, 8)), AclItem.from(orig_acl, orig_acl.dataoffset !== 0 ? orig_acl.dataoffset : alignDown(ArrayType.$size + 8 * orig_acl.ndim + 7, 8)), readI32(orig_acl.$add(ArrayType.$size)) * AclItem.$size);
  return result_acl;
}

/**
 * Concatenate two ACLs
 *
 * This is a bit cheesy, since we may produce an ACL with redundant entries.
 * Be careful what the result is used for!
 */
export function aclconcat(left_acl: ArrayType, right_acl: ArrayType): ArrayType {
  let result_acl: ArrayType = null;
  result_acl = allocacl(readI32(left_acl.$add(ArrayType.$size)) + readI32(right_acl.$add(ArrayType.$size)));
  memcpy(AclItem.from(result_acl, result_acl.dataoffset !== 0 ? result_acl.dataoffset : alignDown(ArrayType.$size + 8 * result_acl.ndim + 7, 8)), AclItem.from(left_acl, left_acl.dataoffset !== 0 ? left_acl.dataoffset : alignDown(ArrayType.$size + 8 * left_acl.ndim + 7, 8)), readI32(left_acl.$add(ArrayType.$size)) * AclItem.$size);
  memcpy(AclItem.at(AclItem.from(result_acl, result_acl.dataoffset !== 0 ? result_acl.dataoffset : alignDown(ArrayType.$size + 8 * result_acl.ndim + 7, 8)), readI32(left_acl.$add(ArrayType.$size))), AclItem.from(right_acl, right_acl.dataoffset !== 0 ? right_acl.dataoffset : alignDown(ArrayType.$size + 8 * right_acl.ndim + 7, 8)), readI32(right_acl.$add(ArrayType.$size)) * AclItem.$size);
  return result_acl;
}

/**
 * Merge two ACLs
 *
 * This produces a properly merged ACL with no redundant entries.
 * Returns NULL on NULL input.
 */
export function aclmerge(left_acl: ArrayType, right_acl: ArrayType, ownerId: Oid): ArrayType {
  let result_acl: ArrayType = null;
  let aip: AclItem = null;
  let i: number = 0;
  let num: number = 0;
  // Check for cases where one or both are empty/null
  if (left_acl === null || readI32(left_acl.$add(ArrayType.$size)) === 0) {
    if (right_acl === null || readI32(right_acl.$add(ArrayType.$size)) === 0) {
      return null;
    } else {
      return aclcopy(right_acl);
    }
  } else {
    if (right_acl === null || readI32(right_acl.$add(ArrayType.$size)) === 0) {
      return aclcopy(left_acl);
    }
  }
  // Merge them the hard way, one item at a time
  result_acl = aclcopy(left_acl);
  aip = AclItem.from(right_acl, right_acl.dataoffset !== 0 ? right_acl.dataoffset : alignDown(ArrayType.$size + 8 * right_acl.ndim + 7, 8));
  num = readI32(right_acl.$add(ArrayType.$size));
  for (i = 0; i < num; i++, aip = AclItem.at(aip, 1)) {
    let tmp_acl: ArrayType = null;
    tmp_acl = aclupdate(result_acl, aip, ACL_MODECHG_ADD, ownerId, DROP_RESTRICT);
    pfree(result_acl);
    result_acl = tmp_acl;
  }
  return result_acl;
}

/** Sort the items in an ACL (into an arbitrary but consistent order) */
export function aclitemsort(acl: ArrayType): void {
  if (acl !== null && readI32(acl.$add(ArrayType.$size)) > 1) {
    pg_qsort(AclItem.from(acl, acl.dataoffset !== 0 ? acl.dataoffset : alignDown(ArrayType.$size + 8 * acl.ndim + 7, 8)), readI32(acl.$add(ArrayType.$size)), AclItem.$size, aclitemComparator);
  }
}

/**
 * Check if two ACLs are exactly equal
 *
 * This will not detect equality if the two arrays contain the same items
 * in different orders.  To handle that case, sort both inputs first,
 * using aclitemsort().
 */
export function aclequal(left_acl: ArrayType, right_acl: ArrayType): boolean {
  // Check for cases where one or both are empty/null
  if (left_acl === null || readI32(left_acl.$add(ArrayType.$size)) === 0) {
    if (right_acl === null || readI32(right_acl.$add(ArrayType.$size)) === 0) {
      return true;
    } else {
      return false;
    }
  } else {
    if (right_acl === null || readI32(right_acl.$add(ArrayType.$size)) === 0) {
      return false;
    }
  }
  if (readI32(left_acl.$add(ArrayType.$size)) !== readI32(right_acl.$add(ArrayType.$size))) {
    return false;
  }
  if (memcmp(AclItem.from(left_acl, left_acl.dataoffset !== 0 ? left_acl.dataoffset : alignDown(ArrayType.$size + 8 * left_acl.ndim + 7, 8)), AclItem.from(right_acl, right_acl.dataoffset !== 0 ? right_acl.dataoffset : alignDown(ArrayType.$size + 8 * right_acl.ndim + 7, 8)), readI32(left_acl.$add(ArrayType.$size)) * AclItem.$size) === 0) {
    return true;
  }
  return false;
}

/** Verify that an ACL array is acceptable (one-dimensional and has no nulls) */
export function check_acl(acl: ArrayType): void {
  if (acl.elemtype !== ACLITEMOID) {
    throw ereport(21, $c, 607, 'check_acl')(errcode(50856066), errmsg("ACL array contains wrong data type"));
  }
  if (acl.ndim !== 1) {
    throw ereport(21, $c, 611, 'check_acl')(errcode(50856066), errmsg("ACL arrays must be one-dimensional"));
  }
  if (acl.dataoffset !== 0) {
    throw ereport(21, $c, 615, 'check_acl')(errcode(67108994), errmsg("ACL arrays must not contain null values"));
  }
}

/**
 * aclitemin
 *   Allocates storage for, and fills in, a new AclItem given a string
 *   's' that contains an ACL specification.  See aclparse for details.
 *
 * RETURNS:
 *   the new AclItem
 */
export function aclitemin(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  let s$: Mem = memOf($tmp = DatumGetCString(fcinfo.args[0].value)), s = offOf($tmp);
  const escontext: Node = fcinfo.context;
  let aip: AclItem = null;
  aip = AclItem.palloc();
  s$ = memOf($tmp = aclparse(ptrTo(s$, s), aip, escontext)), s = offOf($tmp);
  if (s$ === null) {
    fcinfo.isnull = true;
    return 0;
  }
  while (__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISspace) {
    ++s;
  }
  if (s$.i8[s]) {
    errsave(escontext, $c, 644, 'aclitemin')?.(errcode(33685634), errmsg("extra garbage at the end of the ACL specification"));
    return 0;
  }
  return aip ?? 0;
}

/**
 * aclitemout
 *   Allocates storage for, and fills in, a new null-delimited string
 *   containing a formatted ACL specification.  See aclparse for details.
 *
 *   In bootstrap mode, this is called for debug printouts (initdb -d).
 *   We could ask bootstrap.c to provide an inverse of boot_get_role_oid(),
 *   but it seems at least as useful to just print numeric role OIDs.
 *
 * RETURNS:
 *   the new string
 */
export function aclitemout(fcinfo: FunctionCallInfoBaseData): Datum {
  const aip: AclItem = AclItem.of(DatumGetPointer(fcinfo.args[0].value));
  let p$: Mem = null, p = 0;
  let out: Ptr = null;
  let htup: HeapTupleData = null;
  let i: number = 0;
  out = palloc(strlen($("=/")) + 2 * N_ACL_RIGHTS + 260 + 1);
  p$ = memOf(out), p = offOf(out);
  p$.i8[p] = 0 /* \x0 */;
  if (aip.ai_grantee !== ACL_ID_PUBLIC) {
    if (Mode !== BootstrapProcessing) {
      htup = SearchSysCache1(AUTHOID, ObjectIdGetDatum(aip.ai_grantee));
    } else {
      htup = null;
    }
    if (htup !== null) {
      putid(ptrTo(p$, p), FormData_pg_authid.of(GETSTRUCT(htup)).rolname.data);
      ReleaseSysCache(htup);
    } else {
      // No such entry, or bootstrap mode: print numeric OID
      pg_sprintf(ptrTo(p$, p), "%u", aip.ai_grantee);
    }
  }
  while (p$.i8[p]) {
    ++p;
  }
  p$.i8[p++] = 61 /* '=' */;
  for (i = 0; i < N_ACL_RIGHTS; ++i) {
    if (aip.ai_privs & 4294967295n & BigInt(shl64(1, i))) {
      p$.i8[p++] = $("arwdDxtXUCTcsAm").$i8(i);
    }
    if (aip.ai_privs >> 32n & 4294967295n & BigInt(shl64(1, i))) {
      p$.i8[p++] = 42 /* \x2a */;
    }
  }
  p$.i8[p++] = 47 /* \x2f */;
  p$.i8[p] = 0 /* \x0 */;
  if (Mode !== BootstrapProcessing) {
    htup = SearchSysCache1(AUTHOID, ObjectIdGetDatum(aip.ai_grantor));
  } else {
    htup = null;
  }
  if (htup !== null) {
    putid(ptrTo(p$, p), FormData_pg_authid.of(GETSTRUCT(htup)).rolname.data);
    ReleaseSysCache(htup);
  } else {
    // No such entry, or bootstrap mode: print numeric OID
    pg_sprintf(ptrTo(p$, p), "%u", aip.ai_grantor);
  }
  return CStringGetDatum(out);
}

/**
 * aclitem_match
 *   Two AclItems are considered to match iff they have the same
 *   grantee and grantor; the privileges are ignored.
 */
export function aclitem_match(a1: AclItem, a2: AclItem): boolean {
  return a1.ai_grantee === a2.ai_grantee && a1.ai_grantor === a2.ai_grantor;
}

/**
 * aclitemComparator
 *   qsort comparison function for AclItems
 */
export function aclitemComparator(arg1: any, arg2: any): number {
  const a1: AclItem = AclItem.of(arg1);
  const a2: AclItem = AclItem.of(arg2);
  if (a1.ai_grantee > a2.ai_grantee) {
    return 1;
  }
  if (a1.ai_grantee < a2.ai_grantee) {
    return -1;
  }
  if (a1.ai_grantor > a2.ai_grantor) {
    return 1;
  }
  if (a1.ai_grantor < a2.ai_grantor) {
    return -1;
  }
  if (a1.ai_privs > a2.ai_privs) {
    return 1;
  }
  if (a1.ai_privs < a2.ai_privs) {
    return -1;
  }
  return 0;
}

/** aclitem equality operator */
export function aclitem_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: AclItem = AclItem.of(DatumGetPointer(fcinfo.args[0].value));
  const a2: AclItem = AclItem.of(DatumGetPointer(fcinfo.args[1].value));
  let result: boolean = false;
  result = a1.ai_privs === a2.ai_privs && a1.ai_grantee === a2.ai_grantee && a1.ai_grantor === a2.ai_grantor;
  return BoolGetDatum(result);
}

/**
 * aclitem hash function
 *
 * We make aclitems hashable not so much because anyone is likely to hash
 * them, as because we want array equality to work on aclitem arrays, and
 * with the typcache mechanism we must have a hash or btree opclass.
 */
export function hash_aclitem(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: AclItem = AclItem.of(DatumGetPointer(fcinfo.args[0].value));
  // not very bright, but avoids any issue of padding in struct
  return UInt32GetDatum(Number(BigInt.asUintN(32, BigInt.asUintN(64, BigInt.asUintN(64, a.ai_privs + BigInt(a.ai_grantee)) + BigInt(a.ai_grantor)))));
}

/**
 * 64-bit hash function for aclitem.
 *
 * Similar to hash_aclitem, but accepts a seed and returns a uint64 value.
 */
export function hash_aclitem_extended(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: AclItem = AclItem.of(DatumGetPointer(fcinfo.args[0].value));
  const seed: bigint = BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value));
  const sum: number = Number(BigInt.asUintN(32, BigInt.asUintN(64, BigInt.asUintN(64, a.ai_privs + BigInt(a.ai_grantee)) + BigInt(a.ai_grantor))));
  return seed === 0n ? UInt64GetDatum(BigInt(sum)) : hash_uint32_extended(sum, seed);
}

/**
 * acldefault()  --- create an ACL describing default access permissions
 *
 * Change this routine if you want to alter the default access policy for
 * newly-created objects (or any object with a NULL acl entry).  When
 * you make a change here, don't forget to update the GRANT man page,
 * which explains all the default permissions.
 *
 * Note that these are the hard-wired "defaults" that are used in the
 * absence of any pg_default_acl entry.
 */
export function acldefault(objtype: ObjectType, ownerId: Oid): ArrayType {
  let world_default: AclMode = 0n;
  let owner_default: AclMode = 0n;
  let nacl: number = 0;
  let acl: ArrayType = null;
  let aip: AclItem = null;
  switch (objtype) {
    case OBJECT_COLUMN:
      // by default, columns have no extra privileges
      world_default = 0n;
      owner_default = 0n;
      break;
    case OBJECT_TABLE:
      world_default = 0n;
      owner_default = 16511n;
      break;
    case OBJECT_SEQUENCE:
      world_default = 0n;
      owner_default = 262n;
      break;
    case OBJECT_DATABASE:
      // for backwards compatibility, grant some rights by default
      world_default = 3072n;
      owner_default = 3584n;
      break;
    case OBJECT_FUNCTION:
      // Grant EXECUTE by default, for now
      world_default = 128n;
      owner_default = 128n;
      break;
    case OBJECT_LANGUAGE:
      // Grant USAGE by default, for now
      world_default = 256n;
      owner_default = 256n;
      break;
    case OBJECT_LARGEOBJECT:
      world_default = 0n;
      owner_default = 6n;
      break;
    case OBJECT_SCHEMA:
      world_default = 0n;
      owner_default = 768n;
      break;
    case OBJECT_TABLESPACE:
      world_default = 0n;
      owner_default = 512n;
      break;
    case OBJECT_FDW:
      world_default = 0n;
      owner_default = 256n;
      break;
    case OBJECT_FOREIGN_SERVER:
      world_default = 0n;
      owner_default = 256n;
      break;
    case OBJECT_DOMAIN:
    case OBJECT_TYPE:
      world_default = 256n;
      owner_default = 256n;
      break;
    case OBJECT_PARAMETER_ACL:
      world_default = 0n;
      owner_default = 12288n;
      break;
    default:
      throw elog(21, $c, 895, 'acldefault')("unrecognized object type: %d", objtype | 0);
      world_default = 0n; // keep compiler quiet
      owner_default = 0n;
      break;
  }
  nacl = 0;
  if (world_default !== 0n) {
    nacl++;
  }
  if (owner_default !== 0n) {
    nacl++;
  }
  acl = allocacl(nacl);
  aip = AclItem.from(acl, acl.dataoffset !== 0 ? acl.dataoffset : alignDown(ArrayType.$size + 8 * acl.ndim + 7, 8));
  if (world_default !== 0n) {
    aip.ai_grantee = ACL_ID_PUBLIC;
    aip.ai_grantor = ownerId;
    aip.ai_privs = world_default & 4294967295n | 0n;
    aip = AclItem.at(aip, 1);
  }
  // Note that the owner's entry shows all ordinary privileges but no grant
  // options.  This is because his grant options come "from the system" and
  // not from his own efforts.  (The SQL spec says that the owner's rights
  // come from a "_SYSTEM" authid.)  However, we do consider that the
  // owner's ordinary privileges are self-granted; this lets him revoke
  // them.  We implement the owner's grant options without any explicit
  // "_SYSTEM"-like ACL entry, by internally special-casing the owner
  // wherever we are testing grant options.
  if (owner_default !== 0n) {
    aip.ai_grantee = ownerId;
    aip.ai_grantor = ownerId;
    aip.ai_privs = owner_default & 4294967295n | 0n;
  }
  return acl;
}

/**
 * SQL-accessible version of acldefault().  Hackish mapping from "char" type to
 * OBJECT_* values.
 */
export function acldefault_sql(fcinfo: FunctionCallInfoBaseData): Datum {
  const objtypec: number = DatumGetChar(fcinfo.args[0].value);
  const owner: Oid = DatumGetObjectId(fcinfo.args[1].value);
  let objtype: ObjectType = 0;
  switch (objtypec) {
    case 99 /* 'c' */:
      objtype = OBJECT_COLUMN;
      break;
    case 114 /* 'r' */:
      objtype = OBJECT_TABLE;
      break;
    case 115 /* 's' */:
      objtype = OBJECT_SEQUENCE;
      break;
    case 100 /* 'd' */:
      objtype = OBJECT_DATABASE;
      break;
    case 102 /* 'f' */:
      objtype = OBJECT_FUNCTION;
      break;
    case 108 /* 'l' */:
      objtype = OBJECT_LANGUAGE;
      break;
    case 76 /* 'L' */:
      objtype = OBJECT_LARGEOBJECT;
      break;
    case 110 /* 'n' */:
      objtype = OBJECT_SCHEMA;
      break;
    case 112 /* 'p' */:
      objtype = OBJECT_PARAMETER_ACL;
      break;
    case 116 /* 't' */:
      objtype = OBJECT_TABLESPACE;
      break;
    case 70 /* 'F' */:
      objtype = OBJECT_FDW;
      break;
    case 83 /* 'S' */:
      objtype = OBJECT_FOREIGN_SERVER;
      break;
    case 84 /* 'T' */:
      objtype = OBJECT_TYPE;
      break;
    default:
      throw elog(21, $c, 992, 'acldefault_sql')("unrecognized object type abbreviation: %c", objtypec);
  }
  return acldefault(objtype, owner) ?? 0;
}

/**
 * Update an ACL array to add or remove specified privileges.
 *
 * old_acl: the input ACL array
 * mod_aip: defines the privileges to be added, removed, or substituted
 * modechg: ACL_MODECHG_ADD, ACL_MODECHG_DEL, or ACL_MODECHG_EQL
 * ownerId: Oid of object owner
 * behavior: RESTRICT or CASCADE behavior for recursive removal
 *
 * ownerid and behavior are only relevant when the update operation specifies
 * deletion of grant options.
 *
 * The result is a modified copy; the input object is not changed.
 *
 * NB: caller is responsible for having detoasted the input ACL, if needed.
 */
export function aclupdate(old_acl: ArrayType, mod_aip: AclItem, modechg: number, ownerId: Oid, behavior: DropBehavior): ArrayType {
  let new_acl: ArrayType = null;
  let old_aip: AclItem = null;
  let new_aip: AclItem = null;
  let old_rights: AclMode = 0n;
  let old_goptions: AclMode = 0n;
  let new_rights: AclMode = 0n;
  let new_goptions: AclMode = 0n;
  let dst: number = 0;
  let num: number = 0;
  // Caller probably already checked old_acl, but be safe
  check_acl(old_acl);
  // If granting grant options, check for circularity
  if (modechg !== ACL_MODECHG_DEL && (mod_aip.ai_privs >> 32n & 4294967295n) !== 0n) {
    check_circularity(old_acl, mod_aip, ownerId);
  }
  num = readI32(old_acl.$add(ArrayType.$size));
  old_aip = AclItem.from(old_acl, old_acl.dataoffset !== 0 ? old_acl.dataoffset : alignDown(ArrayType.$size + 8 * old_acl.ndim + 7, 8));
  // Search the ACL for an existing entry for this grantee and grantor. If
  // one exists, just modify the entry in-place (well, in the same position,
  // since we actually return a copy); otherwise, insert the new entry at
  // the end.
  for (dst = 0; dst < num; ++dst) {
    if (aclitem_match(mod_aip, AclItem.at(old_aip, dst))) {
      // found a match, so modify existing item
      new_acl = allocacl(num);
      new_aip = AclItem.from(new_acl, new_acl.dataoffset !== 0 ? new_acl.dataoffset : alignDown(ArrayType.$size + 8 * new_acl.ndim + 7, 8));
      memcpy(new_acl, old_acl, VARSIZE(old_acl));
      break;
    }
  }
  if (dst === num) {
    // need to append a new item
    new_acl = allocacl(num + 1);
    new_aip = AclItem.from(new_acl, new_acl.dataoffset !== 0 ? new_acl.dataoffset : alignDown(ArrayType.$size + 8 * new_acl.ndim + 7, 8));
    memcpy(new_aip, old_aip, num * AclItem.$size);
    // initialize the new entry with no permissions
    AclItem.at(new_aip, dst).ai_grantee = mod_aip.ai_grantee;
    AclItem.at(new_aip, dst).ai_grantor = mod_aip.ai_grantor;
    AclItem.at(new_aip, dst).ai_privs = 0n;
    num++; // set num to the size of new_acl
  }
  old_rights = AclItem.at(new_aip, dst).ai_privs;
  old_goptions = AclItem.at(new_aip, dst).ai_privs >> 32n & 4294967295n;
  // apply the specified permissions change
  switch (modechg) {
    case ACL_MODECHG_ADD:
      AclItem.at(new_aip, dst).ai_privs = old_rights | mod_aip.ai_privs;
      break;
    case ACL_MODECHG_DEL:
      AclItem.at(new_aip, dst).ai_privs = old_rights & BigInt.asUintN(64, ~mod_aip.ai_privs);
      break;
    case ACL_MODECHG_EQL:
      AclItem.at(new_aip, dst).ai_privs = mod_aip.ai_privs;
      break;
  }
  new_rights = AclItem.at(new_aip, dst).ai_privs;
  new_goptions = AclItem.at(new_aip, dst).ai_privs >> 32n & 4294967295n;
  // If the adjusted entry has no permissions, delete it from the list.
  if (new_rights === 0n) {
    memmove(AclItem.at(new_aip, dst), AclItem.at(AclItem.at(new_aip, dst), 1), (num - dst - 1) * AclItem.$size);
    // Adjust array size to be 'num - 1' items
    arrAt(new_acl.$add(ArrayType.$size), "i32")[0] = num - 1;
    SET_VARSIZE(new_acl, 24 + (num - 1) * AclItem.$size);
  }
  // Remove abandoned privileges (cascading revoke).  Currently we can only
  // handle this when the grantee is not PUBLIC.
  if ((old_goptions & BigInt.asUintN(64, ~new_goptions)) !== 0n) {
    new_acl = recursive_revoke(new_acl, mod_aip.ai_grantee, old_goptions & BigInt.asUintN(64, ~new_goptions), ownerId, behavior);
  }
  return new_acl;
}

/**
 * Update an ACL array to reflect a change of owner to the parent object
 *
 * old_acl: the input ACL array (must not be NULL)
 * oldOwnerId: Oid of the old object owner
 * newOwnerId: Oid of the new object owner
 *
 * The result is a modified copy; the input object is not changed.
 *
 * NB: caller is responsible for having detoasted the input ACL, if needed.
 *
 * Note: the name of this function is a bit of a misnomer, since it will
 * happily make the specified role substitution whether the old role is
 * really the owner of the parent object or merely mentioned in its ACL.
 * But the vast majority of callers use it in connection with ALTER OWNER
 * operations, so we'll keep the name.
 */
export function aclnewowner(old_acl: ArrayType, oldOwnerId: Oid, newOwnerId: Oid): ArrayType {
  let new_acl: ArrayType = null;
  let new_aip: AclItem = null;
  let old_aip: AclItem = null;
  let dst_aip: AclItem = null;
  let src_aip: AclItem = null;
  let targ_aip: AclItem = null;
  let newpresent: boolean = false;
  let dst: number = 0;
  let src: number = 0;
  let targ: number = 0;
  let num: number = 0;
  check_acl(old_acl);
  // Make a copy of the given ACL, substituting new owner ID for old
  // wherever it appears as either grantor or grantee.  Also note if the new
  // owner ID is already present.
  num = readI32(old_acl.$add(ArrayType.$size));
  old_aip = AclItem.from(old_acl, old_acl.dataoffset !== 0 ? old_acl.dataoffset : alignDown(ArrayType.$size + 8 * old_acl.ndim + 7, 8));
  new_acl = allocacl(num);
  new_aip = AclItem.from(new_acl, new_acl.dataoffset !== 0 ? new_acl.dataoffset : alignDown(ArrayType.$size + 8 * new_acl.ndim + 7, 8));
  memcpy(new_aip, old_aip, num * AclItem.$size);
  for (dst = 0, dst_aip = new_aip; dst < num; dst++, dst_aip = AclItem.at(dst_aip, 1)) {
    if (dst_aip.ai_grantor === oldOwnerId) {
      dst_aip.ai_grantor = newOwnerId;
    } else if (dst_aip.ai_grantor === newOwnerId) {
      newpresent = true;
    }
    if (dst_aip.ai_grantee === oldOwnerId) {
      dst_aip.ai_grantee = newOwnerId;
    } else if (dst_aip.ai_grantee === newOwnerId) {
      newpresent = true;
    }
  }
  // If the old ACL contained any references to the new owner, then we may
  // now have generated an ACL containing duplicate entries.  Find them and
  // merge them so that there are not duplicates.  (This is relatively
  // expensive since we use a stupid O(N^2) algorithm, but it's unlikely to
  // be the normal case.)
  //
  // To simplify deletion of duplicate entries, we temporarily leave them in
  // the array but set their privilege masks to zero; when we reach such an
  // entry it's just skipped.  (Thus, a side effect of this code will be to
  // remove privilege-free entries, should there be any in the input.)  dst
  // is the next output slot, targ is the currently considered input slot
  // (always >= dst), and src scans entries to the right of targ looking for
  // duplicates.  Once an entry has been emitted to dst it is known
  // duplicate-free and need not be considered anymore.
  if (newpresent) {
    dst = 0;
    for (targ = 0, targ_aip = new_aip; targ < num; targ++, targ_aip = AclItem.at(targ_aip, 1)) {
      // ignore if deleted in an earlier pass
      if (targ_aip.ai_privs === 0n) {
        continue;
      }
      // find and merge any duplicates
      for (src = targ + 1, src_aip = AclItem.at(targ_aip, 1); src < num; src++, src_aip = AclItem.at(src_aip, 1)) {
        if (src_aip.ai_privs === 0n) {
          continue;
        }
        if (aclitem_match(targ_aip, src_aip)) {
          targ_aip.ai_privs = targ_aip.ai_privs | src_aip.ai_privs;
          // mark the duplicate deleted
          src_aip.ai_privs = 0n;
        }
      }
      // and emit to output
      setPlain(AclItem.at(new_aip, dst), targ_aip, 16);
      dst++;
    }
    // Adjust array size to be 'dst' items
    arrAt(new_acl.$add(ArrayType.$size), "i32")[0] = dst;
    SET_VARSIZE(new_acl, 24 + dst * AclItem.$size);
  }
  return new_acl;
}

/**
 * When granting grant options, we must disallow attempts to set up circular
 * chains of grant options.  Suppose A (the object owner) grants B some
 * privileges with grant option, and B re-grants them to C.  If C could
 * grant the privileges to B as well, then A would be unable to effectively
 * revoke the privileges from B, since recursive_revoke would consider that
 * B still has 'em from C.
 *
 * We check for this by recursively deleting all grant options belonging to
 * the target grantee, and then seeing if the would-be grantor still has the
 * grant option or not.
 */
export function check_circularity(old_acl: ArrayType, mod_aip: AclItem, ownerId: Oid): void {
  let acl: ArrayType = null;
  let aip: AclItem = null;
  let i: number = 0;
  let num: number = 0;
  let own_privs: AclMode = 0n;
  check_acl(old_acl);
  // For now, grant options can only be granted to roles, not PUBLIC.
  // Otherwise we'd have to work a bit harder here.
  // The owner always has grant options, no need to check
  if (mod_aip.ai_grantor === ownerId) {
    return;
  }
  // Make a working copy
  acl = allocacl(readI32(old_acl.$add(ArrayType.$size)));
  memcpy(acl, old_acl, VARSIZE(old_acl));
  cc_restart$again: for (;;) {
    // Zap all grant options of target grantee, plus what depends on 'em
    num = readI32(acl.$add(ArrayType.$size));
    aip = AclItem.from(acl, acl.dataoffset !== 0 ? acl.dataoffset : alignDown(ArrayType.$size + 8 * acl.ndim + 7, 8));
    for (i = 0; i < num; i++) {
      if (AclItem.at(aip, i).ai_grantee === mod_aip.ai_grantee && (AclItem.at(aip, i).ai_privs >> 32n & 4294967295n) !== 0n) {
        let new_acl: ArrayType = null;
        // We'll actually zap ordinary privs too, but no matter
        new_acl = aclupdate(acl, AclItem.at(aip, i), ACL_MODECHG_DEL, ownerId, DROP_CASCADE);
        pfree(acl);
        acl = new_acl;
        continue cc_restart$again;
      }
    }
    // Now we can compute grantor's independently-derived privileges
    own_privs = aclmask(acl, mod_aip.ai_grantor, ownerId, BigInt.asUintN(64, (mod_aip.ai_privs >> 32n & 4294967295n & 4294967295n) << 32n), ACLMASK_ALL);
    own_privs = own_privs >> 32n & 4294967295n;
    if ((mod_aip.ai_privs >> 32n & 4294967295n & BigInt.asUintN(64, ~own_privs)) !== 0n) {
      throw ereport(21, $c, 1302, 'check_circularity')(errcode(16910080), errmsg("grant options cannot be granted back to your own grantor"));
    }
    pfree(acl);
    break;
  }
}

/**
 * Ensure that no privilege is "abandoned".  A privilege is abandoned
 * if the user that granted the privilege loses the grant option.  (So
 * the chain through which it was granted is broken.)  Either the
 * abandoned privileges are revoked as well, or an error message is
 * printed, depending on the drop behavior option.
 *
 * acl: the input ACL list
 * grantee: the user from whom some grant options have been revoked
 * revoke_privs: the grant options being revoked
 * ownerId: Oid of object owner
 * behavior: RESTRICT or CASCADE behavior for recursive removal
 *
 * The input Acl object is pfree'd if replaced.
 */
export function recursive_revoke(acl: ArrayType, grantee: Oid, revoke_privs: AclMode, ownerId: Oid, behavior: DropBehavior): ArrayType {
  let still_has: AclMode = 0n;
  let aip: AclItem = null;
  let i: number = 0;
  let num: number = 0;
  check_acl(acl);
  // The owner can never truly lose grant options, so short-circuit
  if (grantee === ownerId) {
    return acl;
  }
  // The grantee might still have some grant options via another grantor
  still_has = aclmask(acl, grantee, ownerId, BigInt.asUintN(64, (revoke_privs & 4294967295n) << 32n), ACLMASK_ALL);
  revoke_privs = revoke_privs & BigInt.asUintN(64, ~(still_has >> 32n & 4294967295n));
  if (revoke_privs === 0n) {
    return acl;
  }
  restart$again: for (;;) {
    num = readI32(acl.$add(ArrayType.$size));
    aip = AclItem.from(acl, acl.dataoffset !== 0 ? acl.dataoffset : alignDown(ArrayType.$size + 8 * acl.ndim + 7, 8));
    for (i = 0; i < num; i++) {
      if (AclItem.at(aip, i).ai_grantor === grantee && (AclItem.at(aip, i).ai_privs & 4294967295n & revoke_privs) !== 0n) {
        let new_acl: ArrayType = null;
        if (behavior === DROP_RESTRICT) {
          throw ereport(21, $c, 1363, 'recursive_revoke')(errcode(16909442), errmsg("dependent privileges exist"), errhint("Use CASCADE to revoke them too."));
        }
        const mod_acl = AclItem.alloc();
        mod_acl.ai_grantor = grantee;
        mod_acl.ai_grantee = AclItem.at(aip, i).ai_grantee;
        mod_acl.ai_privs = revoke_privs & 4294967295n | BigInt.asUintN(64, (revoke_privs & 4294967295n) << 32n);
        new_acl = aclupdate(acl, mod_acl, ACL_MODECHG_DEL, ownerId, behavior);
        pfree(acl);
        acl = new_acl;
        continue restart$again;
      }
    }
    return acl;
  }
}

/**
 * aclmask --- compute bitmask of all privileges held by roleid.
 *
 * When 'how' = ACLMASK_ALL, this simply returns the privilege bits
 * held by the given roleid according to the given ACL list, ANDed
 * with 'mask'.  (The point of passing 'mask' is to let the routine
 * exit early if all privileges of interest have been found.)
 *
 * When 'how' = ACLMASK_ANY, returns as soon as any bit in the mask
 * is known true.  (This lets us exit soonest in cases where the
 * caller is only going to test for zero or nonzero result.)
 *
 * Usage patterns:
 *
 * To see if any of a set of privileges are held:
 *   if (aclmask(acl, roleid, ownerId, privs, ACLMASK_ANY) != 0)
 *
 * To see if all of a set of privileges are held:
 *   if (aclmask(acl, roleid, ownerId, privs, ACLMASK_ALL) == privs)
 *
 * To determine exactly which of a set of privileges are held:
 *   heldprivs = aclmask(acl, roleid, ownerId, privs, ACLMASK_ALL);
 */
export function aclmask(acl: ArrayType, roleid: Oid, ownerId: Oid, mask: AclMode, how: AclMaskHow): AclMode {
  let result: AclMode = 0n;
  let remaining: AclMode = 0n;
  let aidat: AclItem = null;
  let i: number = 0;
  let num: number = 0;
  // Null ACL should not happen, since caller should have inserted
  // appropriate default
  if (acl === null) {
    throw elog(21, $c, 1426, 'aclmask')("null ACL");
  }
  check_acl(acl);
  // Quick exit for mask == 0
  if (mask === 0n) {
    return 0n;
  }
  result = 0n;
  // Owner always implicitly has all grant options
  if ((mask & ACLITEM_ALL_GOPTION_BITS) !== 0n && has_privs_of_role(roleid, ownerId)) {
    result = mask & ACLITEM_ALL_GOPTION_BITS;
    if (how === ACLMASK_ALL ? result === mask : result !== 0n) {
      return result;
    }
  }
  num = readI32(acl.$add(ArrayType.$size));
  aidat = AclItem.from(acl, acl.dataoffset !== 0 ? acl.dataoffset : alignDown(ArrayType.$size + 8 * acl.ndim + 7, 8));
  // Check privileges granted directly to roleid or to public
  for (i = 0; i < num; i++) {
    const aidata: AclItem = AclItem.at(aidat, i);
    if (aidata.ai_grantee === ACL_ID_PUBLIC || aidata.ai_grantee === roleid) {
      result = result | aidata.ai_privs & mask;
      if (how === ACLMASK_ALL ? result === mask : result !== 0n) {
        return result;
      }
    }
  }
  // Check privileges granted indirectly via role memberships. We do this in
  // a separate pass to minimize expensive indirect membership tests.  In
  // particular, it's worth testing whether a given ACL entry grants any
  // privileges still of interest before we perform the has_privs_of_role
  // test.
  remaining = mask & BigInt.asUintN(64, ~result);
  for (i = 0; i < num; i++) {
    const aidata: AclItem = AclItem.at(aidat, i);
    if (aidata.ai_grantee === ACL_ID_PUBLIC || aidata.ai_grantee === roleid) {
      continue;
    }
    // already checked it
    if ((aidata.ai_privs & remaining) !== 0n && has_privs_of_role(roleid, aidata.ai_grantee)) {
      result = result | aidata.ai_privs & mask;
      if (how === ACLMASK_ALL ? result === mask : result !== 0n) {
        return result;
      }
      remaining = mask & BigInt.asUintN(64, ~result);
    }
  }
  return result;
}

/**
 * aclmask_direct --- compute bitmask of all privileges held by roleid.
 *
 * This is exactly like aclmask() except that we consider only privileges
 * held *directly* by roleid, not those inherited via role membership.
 */
export function aclmask_direct(acl: ArrayType, roleid: Oid, ownerId: Oid, mask: AclMode, how: AclMaskHow): AclMode {
  let result: AclMode = 0n;
  let aidat: AclItem = null;
  let i: number = 0;
  let num: number = 0;
  // Null ACL should not happen, since caller should have inserted
  // appropriate default
  if (acl === null) {
    throw elog(21, $c, 1514, 'aclmask_direct')("null ACL");
  }
  check_acl(acl);
  // Quick exit for mask == 0
  if (mask === 0n) {
    return 0n;
  }
  result = 0n;
  // Owner always implicitly has all grant options
  if ((mask & ACLITEM_ALL_GOPTION_BITS) !== 0n && roleid === ownerId) {
    result = mask & ACLITEM_ALL_GOPTION_BITS;
    if (how === ACLMASK_ALL ? result === mask : result !== 0n) {
      return result;
    }
  }
  num = readI32(acl.$add(ArrayType.$size));
  aidat = AclItem.from(acl, acl.dataoffset !== 0 ? acl.dataoffset : alignDown(ArrayType.$size + 8 * acl.ndim + 7, 8));
  // Check privileges granted directly to roleid (and not to public)
  for (i = 0; i < num; i++) {
    const aidata: AclItem = AclItem.at(aidat, i);
    if (aidata.ai_grantee === roleid) {
      result = result | aidata.ai_privs & mask;
      if (how === ACLMASK_ALL ? result === mask : result !== 0n) {
        return result;
      }
    }
  }
  return result;
}

/**
 * aclmembers
 *   Find out all the roleids mentioned in an Acl.
 *   Note that we do not distinguish grantors from grantees.
 *
 * *roleids is set to point to a palloc'd array containing distinct OIDs
 * in sorted order.  The length of the array is the function result.
 */
export function aclmembers(acl: ArrayType, roleids: Arr<Arr<Oid>>): number {
  let list: Arr<Oid> = null;
  let acldat: AclItem = null;
  let i: number = 0;
  let j: number = 0;
  if (acl === null || readI32(acl.$add(ArrayType.$size)) === 0) {
    roleids[0] = null;
    return 0;
  }
  check_acl(acl);
  // Allocate the worst-case space requirement
  list = numbers(Uint32Array, readI32(acl.$add(ArrayType.$size)) * 2);
  acldat = AclItem.from(acl, acl.dataoffset !== 0 ? acl.dataoffset : alignDown(ArrayType.$size + 8 * acl.ndim + 7, 8));
  // Walk the ACL collecting mentioned RoleIds.
  j = 0;
  for (i = 0; i < readI32(acl.$add(ArrayType.$size)); i++) {
    const ai: AclItem = AclItem.at(acldat, i);
    if (ai.ai_grantee !== ACL_ID_PUBLIC) {
      list[j++] = ai.ai_grantee;
    }
    // grantor is currently never PUBLIC, but let's check anyway
    if (ai.ai_grantor !== ACL_ID_PUBLIC) {
      list[j++] = ai.ai_grantor;
    }
  }
  // Sort the array
  pg_qsort(typed(list, "u32"), j, 4, oid_cmp);
  // We could repalloc the array down to minimum size, but it's hardly worth
  // it since it's only transient memory.
  roleids[0] = list;
  // Remove duplicates from the array
  return qunique(typed(list, "u32"), j, 4, oid_cmp) | 0;
}

/** aclinsert (exported function) */
export function aclinsert(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 1618, 'aclinsert')(errcode(1088), errmsg("aclinsert is no longer supported"));
  fcinfo.isnull = true; // keep compiler quiet
  return 0;
}

export function aclremove(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 1628, 'aclremove')(errcode(1088), errmsg("aclremove is no longer supported"));
  fcinfo.isnull = true; // keep compiler quiet
  return 0;
}

export function aclcontains(fcinfo: FunctionCallInfoBaseData): Datum {
  const acl: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  const aip: AclItem = AclItem.of(DatumGetPointer(fcinfo.args[1].value));
  let aidat: AclItem = null;
  let i: number = 0;
  let num: number = 0;
  check_acl(acl);
  num = readI32(acl.$add(ArrayType.$size));
  aidat = AclItem.from(acl, acl.dataoffset !== 0 ? acl.dataoffset : alignDown(ArrayType.$size + 8 * acl.ndim + 7, 8));
  for (i = 0; i < num; ++i) {
    if (aip.ai_grantee === AclItem.at(aidat, i).ai_grantee && aip.ai_grantor === AclItem.at(aidat, i).ai_grantor && (aip.ai_privs & AclItem.at(aidat, i).ai_privs) === aip.ai_privs) {
      return BoolGetDatum(true);
    }
  }
  return BoolGetDatum(false);
}

let makeaclitem$any_priv_map: priv_map[] = structArray(priv_map, 17, [{ name: $("SELECT"), value: 2n }, { name: $("INSERT"), value: 1n }, { name: $("UPDATE"), value: 4n }, { name: $("DELETE"), value: 8n }, { name: $("TRUNCATE"), value: 16n }, { name: $("REFERENCES"), value: 32n }, { name: $("TRIGGER"), value: 64n }, { name: $("EXECUTE"), value: 128n }, { name: $("USAGE"), value: 256n }, { name: $("CREATE"), value: 512n }, { name: $("TEMP"), value: 1024n }, { name: $("TEMPORARY"), value: 1024n }, { name: $("CONNECT"), value: 2048n }, { name: $("SET"), value: 4096n }, { name: $("ALTER SYSTEM"), value: 8192n }, { name: $("MAINTAIN"), value: 16384n }, { name: null, value: 0n }]);

export function makeaclitem(fcinfo: FunctionCallInfoBaseData): Datum {
  const grantee: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const grantor: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const privtext: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  const goption: boolean = DatumGetBool(fcinfo.args[3].value);
  let result: AclItem = null;
  let priv: AclMode = 0n;
  priv = convert_any_priv_string(privtext, firstOf(makeaclitem$any_priv_map));
  result = AclItem.palloc();
  result.ai_grantee = grantee;
  result.ai_grantor = grantor;
  result.ai_privs = priv & 4294967295n | BigInt.asUintN(64, ((goption ? priv : 0n) & 4294967295n) << 32n);
  return result ?? 0;
}

/**
 * convert_any_priv_string: recognize privilege strings for has_foo_privilege
 *
 * We accept a comma-separated list of case-insensitive privilege names,
 * producing a bitmask of the OR'd privilege bits.  We are liberal about
 * whitespace between items, not so much about whitespace within items.
 * The allowed privilege names are given as an array of priv_map structs,
 * terminated by one with a NULL name pointer.
 */
export function convert_any_priv_string(priv_type_text: Ptr, privileges: priv_map): AclMode {
  let $tmp: Ptr;
  let result: AclMode = 0n;
  const priv_type: Ptr = text_to_cstring(priv_type_text);
  let chunk$: Mem = null, chunk = 0;
  let next_chunk$: Mem = null, next_chunk = 0;
  // We rely on priv_type being a private, modifiable string
  for (chunk$ = memOf(priv_type), chunk = offOf(priv_type); chunk$ !== null; chunk$ = next_chunk$, chunk = next_chunk) {
    let chunk_len: number = 0;
    let this_priv: priv_map = null;
    // Split string at commas
    next_chunk$ = memOf($tmp = strchr(ptrTo(chunk$, chunk), 44 /* ',' */)), next_chunk = offOf($tmp);
    if (next_chunk$ !== null) {
      next_chunk$.i8[next_chunk++] = 0 /* \x0 */;
    }
    // Drop leading/trailing whitespace in this chunk
    while (chunk$.i8[chunk] !== 0 && (__ctype_b_loc()[0][chunk$.i8[chunk] & 0xff] & _ISspace) !== 0) {
      chunk++;
    }
    chunk_len = strlen(ptrTo(chunk$, chunk)) | 0;
    while (chunk_len > 0 && (__ctype_b_loc()[0][chunk$.i8[chunk + (chunk_len - 1)] & 0xff] & _ISspace) !== 0) {
      chunk_len--;
    }
    chunk$.i8[chunk + chunk_len] = 0 /* \x0 */;
    // Match to the privileges list
    for (this_priv = privileges; this_priv.name; this_priv = priv_map.at(this_priv, 1)) {
      if (pg_strcasecmp(this_priv.name, ptrTo(chunk$, chunk)) === 0) {
        result = result | this_priv.value;
        break;
      }
    }
    if (this_priv.name === null) {
      throw ereport(21, $c, 1747, 'convert_any_priv_string')(errcode(50856066), errmsg("unrecognized privilege type: \"%s\"", ptrTo(chunk$, chunk)));
    }
  }
  pfree(priv_type);
  return result;
}

export function convert_aclright_to_string(aclright: number): Ptr {
  switch (aclright) {
    case ACL_INSERT:
      return $("INSERT");
    case ACL_SELECT:
      return $("SELECT");
    case ACL_UPDATE:
      return $("UPDATE");
    case ACL_DELETE:
      return $("DELETE");
    case ACL_TRUNCATE:
      return $("TRUNCATE");
    case ACL_REFERENCES:
      return $("REFERENCES");
    case ACL_TRIGGER:
      return $("TRIGGER");
    case ACL_EXECUTE:
      return $("EXECUTE");
    case ACL_USAGE:
      return $("USAGE");
    case ACL_CREATE:
      return $("CREATE");
    case ACL_CREATE_TEMP:
      return $("TEMPORARY");
    case ACL_CONNECT:
      return $("CONNECT");
    case ACL_SET:
      return $("SET");
    case ACL_ALTER_SYSTEM:
      return $("ALTER SYSTEM");
    case ACL_MAINTAIN:
      return $("MAINTAIN");
    default:
      throw elog(21, $c, 1793, 'convert_aclright_to_string')("unrecognized aclright: %d", aclright);
      return null;
  }
}

/**
 * Convert an aclitem[] to a table.
 *
 * Example:
 *
 * aclexplode('{=r/joe,foo=a*w/joe}'::aclitem[])
 *
 * returns the table
 *
 * {{ OID(joe), 0::OID,   'SELECT', false },
 * { OID(joe), OID(foo), 'INSERT', true },
 * { OID(joe), OID(foo), 'UPDATE', false }}
 */
export function aclexplode(fcinfo: FunctionCallInfoBaseData): Datum {
  const acl: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let funcctx: FuncCallContext = null;
  let idx: Arr<number> = null;
  let aidat: AclItem = null;
  if (fcinfo.flinfo.fn_extra === null) {
    let tupdesc: TupleDescData = null;
    let oldcontext: MemoryContextData = null;
    check_acl(acl);
    funcctx = init_MultiFuncCall(fcinfo);
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    // build tupdesc for result tuples (matches out parameters in pg_proc
    // entry)
    tupdesc = CreateTemplateTupleDesc(4);
    TupleDescInitEntry(tupdesc, 1, $("grantor"), OIDOID, -1, 0);
    TupleDescInitEntry(tupdesc, 2, $("grantee"), OIDOID, -1, 0);
    TupleDescInitEntry(tupdesc, 3, $("privilege_type"), TEXTOID, -1, 0);
    TupleDescInitEntry(tupdesc, 4, $("is_grantable"), BOOLOID, -1, 0);
    TupleDescFinalize(tupdesc);
    funcctx.tuple_desc = BlessTupleDesc(tupdesc);
    // allocate memory for user context
    idx = numbers(Int32Array, 2);
    idx[0] = 0; // ACL array item index
    idx[1] = -1; // privilege type counter
    funcctx.user_fctx = typed(idx, "i32");
    MemoryContextSwitchTo(oldcontext);
  }
  funcctx = per_MultiFuncCall(fcinfo);
  idx = asArr(funcctx.user_fctx, "i32");
  aidat = AclItem.from(acl, acl.dataoffset !== 0 ? acl.dataoffset : alignDown(ArrayType.$size + 8 * acl.ndim + 7, 8));
  // need test here in case acl has no items
  while (idx[0] < readI32(acl.$add(ArrayType.$size))) {
    let aidata: AclItem = null;
    let priv_bit: AclMode = 0n;
    idx[1]++;
    if (idx[1] === N_ACL_RIGHTS) {
      idx[1] = 0;
      idx[0]++;
      if (idx[0] >= readI32(acl.$add(ArrayType.$size))) {
        // done
        break;
      }
    }
    aidata = AclItem.at(aidat, idx[0]);
    priv_bit = BigInt(shl64(1, idx[1]));
    if (aidata.ai_privs & 4294967295n & priv_bit) {
      let result: Datum = 0;
      let tuple: HeapTupleData = null;
      const values = newArray<Datum>(4, 0);
      values[0] = ObjectIdGetDatum(aidata.ai_grantor);
      values[1] = ObjectIdGetDatum(aidata.ai_grantee);
      values[2] = cstring_to_text(convert_aclright_to_string(Number(BigInt.asIntN(32, priv_bit)))) ?? 0;
      values[3] = BoolGetDatum((aidata.ai_privs >> 32n & 4294967295n & priv_bit) !== 0n);
      const nulls = padArray(newArray(4, false), [false]);
      tuple = heap_form_tuple(funcctx.tuple_desc, values, nulls);
      result = HeapTupleGetDatum(tuple);
      {
        let rsi: ReturnSetInfo = null;
        funcctx.call_cntr++;
        rsi = fcinfo.resultinfo as any as ReturnSetInfo;
        rsi.isDone = ExprMultipleResult;
        return result;
      }
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funcctx);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

// has_table_privilege variants
//   These are all named "has_table_privilege" at the SQL level.
//   They take various combinations of relation name, relation OID,
//   user name, user OID, or implicit user = current_user.
//
//   The result is a boolean value: true if user has the indicated
//   privilege, false if not.  The variants that take a relation OID
//   return NULL if the OID doesn't exist (rather than failing, as
//   they did before Postgres 8.4).

/**
 * has_table_privilege_name_name
 *   Check user privileges on a table given
 *   name username, text tablename, and text priv name.
 */
export function has_table_privilege_name_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const rolename: NameData = DatumGetName(fcinfo.args[0].value);
  const tablename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let tableoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = get_role_oid_or_public(rolename.data);
  tableoid = convert_table_name(tablename);
  mode = convert_table_priv_string(priv_type_text);
  aclresult = pg_class_aclcheck(tableoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_table_privilege_name
 *   Check user privileges on a table given
 *   text tablename and text priv name.
 *   current_user is assumed
 */
export function has_table_privilege_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const tablename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let tableoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = GetUserId();
  tableoid = convert_table_name(tablename);
  mode = convert_table_priv_string(priv_type_text);
  aclresult = pg_class_aclcheck(tableoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_table_privilege_name_id
 *   Check user privileges on a table given
 *   name usename, table oid, and text priv name.
 */
export function has_table_privilege_name_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const tableoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  roleid = get_role_oid_or_public(username.data);
  mode = convert_table_priv_string(priv_type_text);
  aclresult = pg_class_aclcheck_ext(tableoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_table_privilege_id
 *   Check user privileges on a table given
 *   table oid, and text priv name.
 *   current_user is assumed
 */
export function has_table_privilege_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const tableoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  roleid = GetUserId();
  mode = convert_table_priv_string(priv_type_text);
  aclresult = pg_class_aclcheck_ext(tableoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_table_privilege_id_name
 *   Check user privileges on a table given
 *   roleid, text tablename, and text priv name.
 */
export function has_table_privilege_id_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const tablename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let tableoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  tableoid = convert_table_name(tablename);
  mode = convert_table_priv_string(priv_type_text);
  aclresult = pg_class_aclcheck(tableoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_table_privilege_id_id
 *   Check user privileges on a table given
 *   roleid, table oid, and text priv name.
 */
export function has_table_privilege_id_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const tableoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  mode = convert_table_priv_string(priv_type_text);
  aclresult = pg_class_aclcheck_ext(tableoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

// Support routines for has_table_privilege family.

/** Given a table name expressed as a string, look it up and return Oid */
export function convert_table_name(tablename: Ptr): Oid {
  let relrv: RangeVar = null;
  relrv = makeRangeVarFromNameList(textToQualifiedNameList(tablename));
  // We might not even have permissions on this relation; don't lock it.
  return RangeVarGetRelidExtended(relrv, 0, 0, null, null);
}

/**
 * convert_table_priv_string
 *   Convert text string to AclMode value.
 */
let convert_table_priv_string$table_priv_map: priv_map[] = structArray(priv_map, 17, [{ name: $("SELECT"), value: 2n }, { name: $("SELECT WITH GRANT OPTION"), value: 8589934592n }, { name: $("INSERT"), value: 1n }, { name: $("INSERT WITH GRANT OPTION"), value: 4294967296n }, { name: $("UPDATE"), value: 4n }, { name: $("UPDATE WITH GRANT OPTION"), value: 17179869184n }, { name: $("DELETE"), value: 8n }, { name: $("DELETE WITH GRANT OPTION"), value: 34359738368n }, { name: $("TRUNCATE"), value: 16n }, { name: $("TRUNCATE WITH GRANT OPTION"), value: 68719476736n }, { name: $("REFERENCES"), value: 32n }, { name: $("REFERENCES WITH GRANT OPTION"), value: 137438953472n }, { name: $("TRIGGER"), value: 64n }, { name: $("TRIGGER WITH GRANT OPTION"), value: 274877906944n }, { name: $("MAINTAIN"), value: 16384n }, { name: $("MAINTAIN WITH GRANT OPTION"), value: 70368744177664n }, { name: null, value: 0n }]);

export function convert_table_priv_string(priv_type_text: Ptr): AclMode {
  return convert_any_priv_string(priv_type_text, firstOf(convert_table_priv_string$table_priv_map));
}

// has_sequence_privilege variants
//   These are all named "has_sequence_privilege" at the SQL level.
//   They take various combinations of relation name, relation OID,
//   user name, user OID, or implicit user = current_user.
//
//   The result is a boolean value: true if user has the indicated
//   privilege, false if not.  The variants that take a relation OID
//   return NULL if the OID doesn't exist.

/**
 * has_sequence_privilege_name_name
 *   Check user privileges on a sequence given
 *   name username, text sequencename, and text priv name.
 */
export function has_sequence_privilege_name_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const rolename: NameData = DatumGetName(fcinfo.args[0].value);
  const sequencename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let sequenceoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = get_role_oid_or_public(rolename.data);
  mode = convert_sequence_priv_string(priv_type_text);
  sequenceoid = convert_table_name(sequencename);
  if (get_rel_relkind(sequenceoid) !== RELKIND_SEQUENCE) {
    throw ereport(21, $c, 2144, 'has_sequence_privilege_name_name')(errcode(151027844), errmsg("\"%s\" is not a sequence", text_to_cstring(sequencename)));
  }
  aclresult = pg_class_aclcheck(sequenceoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_sequence_privilege_name
 *   Check user privileges on a sequence given
 *   text sequencename and text priv name.
 *   current_user is assumed
 */
export function has_sequence_privilege_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const sequencename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let sequenceoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = GetUserId();
  mode = convert_sequence_priv_string(priv_type_text);
  sequenceoid = convert_table_name(sequencename);
  if (get_rel_relkind(sequenceoid) !== RELKIND_SEQUENCE) {
    throw ereport(21, $c, 2174, 'has_sequence_privilege_name')(errcode(151027844), errmsg("\"%s\" is not a sequence", text_to_cstring(sequencename)));
  }
  aclresult = pg_class_aclcheck(sequenceoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_sequence_privilege_name_id
 *   Check user privileges on a sequence given
 *   name usename, sequence oid, and text priv name.
 */
export function has_sequence_privilege_name_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const sequenceoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  let relkind: number = 0;
  const is_missing = [false];
  roleid = get_role_oid_or_public(username.data);
  mode = convert_sequence_priv_string(priv_type_text);
  relkind = get_rel_relkind(sequenceoid);
  if (relkind === 0 /* \x0 */) {
    fcinfo.isnull = true;
    return 0;
  } else if (relkind !== RELKIND_SEQUENCE) {
    throw ereport(21, $c, 2207, 'has_sequence_privilege_name_id')(errcode(151027844), errmsg("\"%s\" is not a sequence", get_rel_name(sequenceoid)));
  }
  aclresult = pg_class_aclcheck_ext(sequenceoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_sequence_privilege_id
 *   Check user privileges on a sequence given
 *   sequence oid, and text priv name.
 *   current_user is assumed
 */
export function has_sequence_privilege_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const sequenceoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  let relkind: number = 0;
  const is_missing = [false];
  roleid = GetUserId();
  mode = convert_sequence_priv_string(priv_type_text);
  relkind = get_rel_relkind(sequenceoid);
  if (relkind === 0 /* \x0 */) {
    fcinfo.isnull = true;
    return 0;
  } else if (relkind !== RELKIND_SEQUENCE) {
    throw ereport(21, $c, 2243, 'has_sequence_privilege_id')(errcode(151027844), errmsg("\"%s\" is not a sequence", get_rel_name(sequenceoid)));
  }
  aclresult = pg_class_aclcheck_ext(sequenceoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_sequence_privilege_id_name
 *   Check user privileges on a sequence given
 *   roleid, text sequencename, and text priv name.
 */
export function has_sequence_privilege_id_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const sequencename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let sequenceoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  mode = convert_sequence_priv_string(priv_type_text);
  sequenceoid = convert_table_name(sequencename);
  if (get_rel_relkind(sequenceoid) !== RELKIND_SEQUENCE) {
    throw ereport(21, $c, 2274, 'has_sequence_privilege_id_name')(errcode(151027844), errmsg("\"%s\" is not a sequence", text_to_cstring(sequencename)));
  }
  aclresult = pg_class_aclcheck(sequenceoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_sequence_privilege_id_id
 *   Check user privileges on a sequence given
 *   roleid, sequence oid, and text priv name.
 */
export function has_sequence_privilege_id_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const sequenceoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  let relkind: number = 0;
  const is_missing = [false];
  mode = convert_sequence_priv_string(priv_type_text);
  relkind = get_rel_relkind(sequenceoid);
  if (relkind === 0 /* \x0 */) {
    fcinfo.isnull = true;
    return 0;
  } else if (relkind !== RELKIND_SEQUENCE) {
    throw ereport(21, $c, 2305, 'has_sequence_privilege_id_id')(errcode(151027844), errmsg("\"%s\" is not a sequence", get_rel_name(sequenceoid)));
  }
  aclresult = pg_class_aclcheck_ext(sequenceoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * convert_sequence_priv_string
 *   Convert text string to AclMode value.
 */
let convert_sequence_priv_string$sequence_priv_map: priv_map[] = structArray(priv_map, 7, [{ name: $("USAGE"), value: 256n }, { name: $("USAGE WITH GRANT OPTION"), value: 1099511627776n }, { name: $("SELECT"), value: 2n }, { name: $("SELECT WITH GRANT OPTION"), value: 8589934592n }, { name: $("UPDATE"), value: 4n }, { name: $("UPDATE WITH GRANT OPTION"), value: 17179869184n }, { name: null, value: 0n }]);

export function convert_sequence_priv_string(priv_type_text: Ptr): AclMode {
  return convert_any_priv_string(priv_type_text, firstOf(convert_sequence_priv_string$sequence_priv_map));
}

// has_any_column_privilege variants
//   These are all named "has_any_column_privilege" at the SQL level.
//   They take various combinations of relation name, relation OID,
//   user name, user OID, or implicit user = current_user.
//
//   The result is a boolean value: true if user has the indicated
//   privilege for any column of the table, false if not.  The variants
//   that take a relation OID return NULL if the OID doesn't exist.

/**
 * has_any_column_privilege_name_name
 *   Check user privileges on any column of a table given
 *   name username, text tablename, and text priv name.
 */
export function has_any_column_privilege_name_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const rolename: NameData = DatumGetName(fcinfo.args[0].value);
  const tablename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let tableoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = get_role_oid_or_public(rolename.data);
  tableoid = convert_table_name(tablename);
  mode = convert_column_priv_string(priv_type_text);
  // First check at table level, then examine each column if needed
  aclresult = pg_class_aclcheck(tableoid, roleid, mode);
  if (aclresult !== ACLCHECK_OK) {
    aclresult = pg_attribute_aclcheck_all(tableoid, roleid, mode, ACLMASK_ANY);
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_any_column_privilege_name
 *   Check user privileges on any column of a table given
 *   text tablename and text priv name.
 *   current_user is assumed
 */
export function has_any_column_privilege_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const tablename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let tableoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = GetUserId();
  tableoid = convert_table_name(tablename);
  mode = convert_column_priv_string(priv_type_text);
  // First check at table level, then examine each column if needed
  aclresult = pg_class_aclcheck(tableoid, roleid, mode);
  if (aclresult !== ACLCHECK_OK) {
    aclresult = pg_attribute_aclcheck_all(tableoid, roleid, mode, ACLMASK_ANY);
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_any_column_privilege_name_id
 *   Check user privileges on any column of a table given
 *   name usename, table oid, and text priv name.
 */
export function has_any_column_privilege_name_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const tableoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  roleid = get_role_oid_or_public(username.data);
  mode = convert_column_priv_string(priv_type_text);
  // First check at table level, then examine each column if needed
  aclresult = pg_class_aclcheck_ext(tableoid, roleid, mode, is_missing);
  if (aclresult !== ACLCHECK_OK) {
    if (is_missing[0]) {
      fcinfo.isnull = true;
      return 0;
    }
    aclresult = pg_attribute_aclcheck_all_ext(tableoid, roleid, mode, ACLMASK_ANY, is_missing);
    if (is_missing[0]) {
      fcinfo.isnull = true;
      return 0;
    }
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_any_column_privilege_id
 *   Check user privileges on any column of a table given
 *   table oid, and text priv name.
 *   current_user is assumed
 */
export function has_any_column_privilege_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const tableoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  roleid = GetUserId();
  mode = convert_column_priv_string(priv_type_text);
  // First check at table level, then examine each column if needed
  aclresult = pg_class_aclcheck_ext(tableoid, roleid, mode, is_missing);
  if (aclresult !== ACLCHECK_OK) {
    if (is_missing[0]) {
      fcinfo.isnull = true;
      return 0;
    }
    aclresult = pg_attribute_aclcheck_all_ext(tableoid, roleid, mode, ACLMASK_ANY, is_missing);
    if (is_missing[0]) {
      fcinfo.isnull = true;
      return 0;
    }
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_any_column_privilege_id_name
 *   Check user privileges on any column of a table given
 *   roleid, text tablename, and text priv name.
 */
export function has_any_column_privilege_id_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const tablename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let tableoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  tableoid = convert_table_name(tablename);
  mode = convert_column_priv_string(priv_type_text);
  // First check at table level, then examine each column if needed
  aclresult = pg_class_aclcheck(tableoid, roleid, mode);
  if (aclresult !== ACLCHECK_OK) {
    aclresult = pg_attribute_aclcheck_all(tableoid, roleid, mode, ACLMASK_ANY);
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_any_column_privilege_id_id
 *   Check user privileges on any column of a table given
 *   roleid, table oid, and text priv name.
 */
export function has_any_column_privilege_id_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const tableoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  mode = convert_column_priv_string(priv_type_text);
  // First check at table level, then examine each column if needed
  aclresult = pg_class_aclcheck_ext(tableoid, roleid, mode, is_missing);
  if (aclresult !== ACLCHECK_OK) {
    if (is_missing[0]) {
      fcinfo.isnull = true;
      return 0;
    }
    aclresult = pg_attribute_aclcheck_all_ext(tableoid, roleid, mode, ACLMASK_ANY, is_missing);
    if (is_missing[0]) {
      fcinfo.isnull = true;
      return 0;
    }
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

// has_column_privilege variants
//   These are all named "has_column_privilege" at the SQL level.
//   They take various combinations of relation name, relation OID,
//   column name, column attnum, user name, user OID, or
//   implicit user = current_user.
//
//   The result is a boolean value: true if user has the indicated
//   privilege, false if not.  The variants that take a relation OID
//   return NULL (rather than throwing an error) if that relation OID
//   doesn't exist.  Likewise, the variants that take an integer attnum
//   return NULL (rather than throwing an error) if there is no such
//   pg_attribute entry.  All variants return NULL if an attisdropped
//   column is selected.  These rules are meant to avoid unnecessary
//   failures in queries that scan pg_attribute.

/**
 * column_privilege_check: check column privileges, but don't throw an error
 *   for dropped column or table
 *
 * Returns 1 if have the privilege, 0 if not, -1 if dropped column/table.
 */
export function column_privilege_check(tableoid: Oid, attnum: AttrNumber, roleid: Oid, mode: AclMode): number {
  let aclresult: AclResult = 0;
  const is_missing = [false];
  // If convert_column_name failed, we can just return -1 immediately.
  if (attnum === InvalidAttrNumber) {
    return -1;
  }
  // Check for column-level privileges first. This serves in part as a check
  // on whether the column even exists, so we need to do it before checking
  // table-level privilege.
  aclresult = pg_attribute_aclcheck_ext(tableoid, attnum, roleid, mode, is_missing);
  if (aclresult === ACLCHECK_OK) {
    return 1;
  } else if (is_missing[0]) {
    return -1;
  }
  // Next check if we have the privilege at the table level
  aclresult = pg_class_aclcheck_ext(tableoid, roleid, mode, is_missing);
  if (aclresult === ACLCHECK_OK) {
    return 1;
  } else if (is_missing[0]) {
    return -1;
  } else {
    return 0;
  }
}

/**
 * has_column_privilege_name_name_name
 *   Check user privileges on a column given
 *   name username, text tablename, text colname, and text priv name.
 */
export function has_column_privilege_name_name_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const rolename: NameData = DatumGetName(fcinfo.args[0].value);
  const tablename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const column: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value));
  let roleid: Oid = 0;
  let tableoid: Oid = 0;
  let colattnum: AttrNumber = 0;
  let mode: AclMode = 0n;
  let privresult: number = 0;
  roleid = get_role_oid_or_public(rolename.data);
  tableoid = convert_table_name(tablename);
  colattnum = convert_column_name(tableoid, column);
  mode = convert_column_priv_string(priv_type_text);
  privresult = column_privilege_check(tableoid, colattnum, roleid, mode);
  if (privresult < 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(privresult !== 0);
}

/**
 * has_column_privilege_name_name_attnum
 *   Check user privileges on a column given
 *   name username, text tablename, int attnum, and text priv name.
 */
export function has_column_privilege_name_name_attnum(fcinfo: FunctionCallInfoBaseData): Datum {
  const rolename: NameData = DatumGetName(fcinfo.args[0].value);
  const tablename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const colattnum: AttrNumber = DatumGetInt16(fcinfo.args[2].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value));
  let roleid: Oid = 0;
  let tableoid: Oid = 0;
  let mode: AclMode = 0n;
  let privresult: number = 0;
  roleid = get_role_oid_or_public(rolename.data);
  tableoid = convert_table_name(tablename);
  mode = convert_column_priv_string(priv_type_text);
  privresult = column_privilege_check(tableoid, colattnum, roleid, mode);
  if (privresult < 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(privresult !== 0);
}

/**
 * has_column_privilege_name_id_name
 *   Check user privileges on a column given
 *   name username, table oid, text colname, and text priv name.
 */
export function has_column_privilege_name_id_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const tableoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const column: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value));
  let roleid: Oid = 0;
  let colattnum: AttrNumber = 0;
  let mode: AclMode = 0n;
  let privresult: number = 0;
  roleid = get_role_oid_or_public(username.data);
  colattnum = convert_column_name(tableoid, column);
  mode = convert_column_priv_string(priv_type_text);
  privresult = column_privilege_check(tableoid, colattnum, roleid, mode);
  if (privresult < 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(privresult !== 0);
}

/**
 * has_column_privilege_name_id_attnum
 *   Check user privileges on a column given
 *   name username, table oid, int attnum, and text priv name.
 */
export function has_column_privilege_name_id_attnum(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const tableoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const colattnum: AttrNumber = DatumGetInt16(fcinfo.args[2].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let privresult: number = 0;
  roleid = get_role_oid_or_public(username.data);
  mode = convert_column_priv_string(priv_type_text);
  privresult = column_privilege_check(tableoid, colattnum, roleid, mode);
  if (privresult < 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(privresult !== 0);
}

/**
 * has_column_privilege_id_name_name
 *   Check user privileges on a column given
 *   oid roleid, text tablename, text colname, and text priv name.
 */
export function has_column_privilege_id_name_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const tablename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const column: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value));
  let tableoid: Oid = 0;
  let colattnum: AttrNumber = 0;
  let mode: AclMode = 0n;
  let privresult: number = 0;
  tableoid = convert_table_name(tablename);
  colattnum = convert_column_name(tableoid, column);
  mode = convert_column_priv_string(priv_type_text);
  privresult = column_privilege_check(tableoid, colattnum, roleid, mode);
  if (privresult < 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(privresult !== 0);
}

/**
 * has_column_privilege_id_name_attnum
 *   Check user privileges on a column given
 *   oid roleid, text tablename, int attnum, and text priv name.
 */
export function has_column_privilege_id_name_attnum(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const tablename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const colattnum: AttrNumber = DatumGetInt16(fcinfo.args[2].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value));
  let tableoid: Oid = 0;
  let mode: AclMode = 0n;
  let privresult: number = 0;
  tableoid = convert_table_name(tablename);
  mode = convert_column_priv_string(priv_type_text);
  privresult = column_privilege_check(tableoid, colattnum, roleid, mode);
  if (privresult < 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(privresult !== 0);
}

/**
 * has_column_privilege_id_id_name
 *   Check user privileges on a column given
 *   oid roleid, table oid, text colname, and text priv name.
 */
export function has_column_privilege_id_id_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const tableoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const column: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value));
  let colattnum: AttrNumber = 0;
  let mode: AclMode = 0n;
  let privresult: number = 0;
  colattnum = convert_column_name(tableoid, column);
  mode = convert_column_priv_string(priv_type_text);
  privresult = column_privilege_check(tableoid, colattnum, roleid, mode);
  if (privresult < 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(privresult !== 0);
}

/**
 * has_column_privilege_id_id_attnum
 *   Check user privileges on a column given
 *   oid roleid, table oid, int attnum, and text priv name.
 */
export function has_column_privilege_id_id_attnum(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const tableoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const colattnum: AttrNumber = DatumGetInt16(fcinfo.args[2].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[3].value));
  let mode: AclMode = 0n;
  let privresult: number = 0;
  mode = convert_column_priv_string(priv_type_text);
  privresult = column_privilege_check(tableoid, colattnum, roleid, mode);
  if (privresult < 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(privresult !== 0);
}

/**
 * has_column_privilege_name_name
 *   Check user privileges on a column given
 *   text tablename, text colname, and text priv name.
 *   current_user is assumed
 */
export function has_column_privilege_name_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const tablename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const column: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let tableoid: Oid = 0;
  let colattnum: AttrNumber = 0;
  let mode: AclMode = 0n;
  let privresult: number = 0;
  roleid = GetUserId();
  tableoid = convert_table_name(tablename);
  colattnum = convert_column_name(tableoid, column);
  mode = convert_column_priv_string(priv_type_text);
  privresult = column_privilege_check(tableoid, colattnum, roleid, mode);
  if (privresult < 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(privresult !== 0);
}

/**
 * has_column_privilege_name_attnum
 *   Check user privileges on a column given
 *   text tablename, int attnum, and text priv name.
 *   current_user is assumed
 */
export function has_column_privilege_name_attnum(fcinfo: FunctionCallInfoBaseData): Datum {
  const tablename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const colattnum: AttrNumber = DatumGetInt16(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let tableoid: Oid = 0;
  let mode: AclMode = 0n;
  let privresult: number = 0;
  roleid = GetUserId();
  tableoid = convert_table_name(tablename);
  mode = convert_column_priv_string(priv_type_text);
  privresult = column_privilege_check(tableoid, colattnum, roleid, mode);
  if (privresult < 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(privresult !== 0);
}

/**
 * has_column_privilege_id_name
 *   Check user privileges on a column given
 *   table oid, text colname, and text priv name.
 *   current_user is assumed
 */
export function has_column_privilege_id_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const tableoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const column: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let colattnum: AttrNumber = 0;
  let mode: AclMode = 0n;
  let privresult: number = 0;
  roleid = GetUserId();
  colattnum = convert_column_name(tableoid, column);
  mode = convert_column_priv_string(priv_type_text);
  privresult = column_privilege_check(tableoid, colattnum, roleid, mode);
  if (privresult < 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(privresult !== 0);
}

/**
 * has_column_privilege_id_attnum
 *   Check user privileges on a column given
 *   table oid, int attnum, and text priv name.
 *   current_user is assumed
 */
export function has_column_privilege_id_attnum(fcinfo: FunctionCallInfoBaseData): Datum {
  const tableoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const colattnum: AttrNumber = DatumGetInt16(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let privresult: number = 0;
  roleid = GetUserId();
  mode = convert_column_priv_string(priv_type_text);
  privresult = column_privilege_check(tableoid, colattnum, roleid, mode);
  if (privresult < 0) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(privresult !== 0);
}

// Support routines for has_column_privilege family.

/**
 * Given a table OID and a column name expressed as a string, look it up
 * and return the column number.  Returns InvalidAttrNumber in cases
 * where caller should return NULL instead of failing.
 */
export function convert_column_name(tableoid: Oid, column: Ptr): AttrNumber {
  let colname: Ptr = null;
  let attTuple: HeapTupleData = null;
  let attnum: AttrNumber = 0;
  colname = text_to_cstring(column);
  // We don't use get_attnum() here because it will report that dropped
  // columns don't exist.  We need to treat dropped columns differently from
  // nonexistent columns.
  attTuple = SearchSysCache2(ATTNAME, ObjectIdGetDatum(tableoid), CStringGetDatum(colname));
  if (attTuple !== null) {
    let attributeForm: FormData_pg_attribute = null;
    attributeForm = FormData_pg_attribute.of(GETSTRUCT(attTuple));
    // We want to return NULL for dropped columns
    if (attributeForm.attisdropped) {
      attnum = InvalidAttrNumber;
    } else {
      attnum = attributeForm.attnum;
    }
    ReleaseSysCache(attTuple);
  } else {
    const tablename: Ptr = get_rel_name(tableoid);
    // If the table OID is bogus, or it's just been dropped, we'll get
    // NULL back.  In such cases we want has_column_privilege to return
    // NULL too, so just return InvalidAttrNumber.
    if (tablename !== null) {
      // tableoid exists, colname does not, so throw error
      throw ereport(21, $c, 2960, 'convert_column_name')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", colname, tablename));
    }
    // tableoid doesn't exist, so act like attisdropped case
    attnum = InvalidAttrNumber;
  }
  pfree(colname);
  return attnum;
}

/**
 * convert_column_priv_string
 *   Convert text string to AclMode value.
 */
let convert_column_priv_string$column_priv_map: priv_map[] = structArray(priv_map, 9, [{ name: $("SELECT"), value: 2n }, { name: $("SELECT WITH GRANT OPTION"), value: 8589934592n }, { name: $("INSERT"), value: 1n }, { name: $("INSERT WITH GRANT OPTION"), value: 4294967296n }, { name: $("UPDATE"), value: 4n }, { name: $("UPDATE WITH GRANT OPTION"), value: 17179869184n }, { name: $("REFERENCES"), value: 32n }, { name: $("REFERENCES WITH GRANT OPTION"), value: 137438953472n }, { name: null, value: 0n }]);

export function convert_column_priv_string(priv_type_text: Ptr): AclMode {
  return convert_any_priv_string(priv_type_text, firstOf(convert_column_priv_string$column_priv_map));
}

// has_database_privilege variants
//   These are all named "has_database_privilege" at the SQL level.
//   They take various combinations of database name, database OID,
//   user name, user OID, or implicit user = current_user.
//
//   The result is a boolean value: true if user has the indicated
//   privilege, false if not, or NULL if object doesn't exist.

/**
 * has_database_privilege_name_name
 *   Check user privileges on a database given
 *   name username, text databasename, and text priv name.
 */
export function has_database_privilege_name_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const databasename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let databaseoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = get_role_oid_or_public(username.data);
  databaseoid = convert_database_name(databasename);
  mode = convert_database_priv_string(priv_type_text);
  aclresult = object_aclcheck(DatabaseRelationId, databaseoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_database_privilege_name
 *   Check user privileges on a database given
 *   text databasename and text priv name.
 *   current_user is assumed
 */
export function has_database_privilege_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const databasename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let databaseoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = GetUserId();
  databaseoid = convert_database_name(databasename);
  mode = convert_database_priv_string(priv_type_text);
  aclresult = object_aclcheck(DatabaseRelationId, databaseoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_database_privilege_name_id
 *   Check user privileges on a database given
 *   name usename, database oid, and text priv name.
 */
export function has_database_privilege_name_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const databaseoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  roleid = get_role_oid_or_public(username.data);
  mode = convert_database_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(DatabaseRelationId, databaseoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_database_privilege_id
 *   Check user privileges on a database given
 *   database oid, and text priv name.
 *   current_user is assumed
 */
export function has_database_privilege_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const databaseoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  roleid = GetUserId();
  mode = convert_database_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(DatabaseRelationId, databaseoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_database_privilege_id_name
 *   Check user privileges on a database given
 *   roleid, text databasename, and text priv name.
 */
export function has_database_privilege_id_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const databasename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let databaseoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  databaseoid = convert_database_name(databasename);
  mode = convert_database_priv_string(priv_type_text);
  aclresult = object_aclcheck(DatabaseRelationId, databaseoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_database_privilege_id_id
 *   Check user privileges on a database given
 *   roleid, database oid, and text priv name.
 */
export function has_database_privilege_id_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const databaseoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  mode = convert_database_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(DatabaseRelationId, databaseoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

// Support routines for has_database_privilege family.

/** Given a database name expressed as a string, look it up and return Oid */
export function convert_database_name(databasename: Ptr): Oid {
  const dbname: Ptr = text_to_cstring(databasename);
  return get_database_oid(dbname, false);
}

/**
 * convert_database_priv_string
 *   Convert text string to AclMode value.
 */
let convert_database_priv_string$database_priv_map: priv_map[] = structArray(priv_map, 9, [{ name: $("CREATE"), value: 512n }, { name: $("CREATE WITH GRANT OPTION"), value: 2199023255552n }, { name: $("TEMPORARY"), value: 1024n }, { name: $("TEMPORARY WITH GRANT OPTION"), value: 4398046511104n }, { name: $("TEMP"), value: 1024n }, { name: $("TEMP WITH GRANT OPTION"), value: 4398046511104n }, { name: $("CONNECT"), value: 2048n }, { name: $("CONNECT WITH GRANT OPTION"), value: 8796093022208n }, { name: null, value: 0n }]);

export function convert_database_priv_string(priv_type_text: Ptr): AclMode {
  return convert_any_priv_string(priv_type_text, firstOf(convert_database_priv_string$database_priv_map));
}

// has_foreign_data_wrapper_privilege variants
//   These are all named "has_foreign_data_wrapper_privilege" at the SQL level.
//   They take various combinations of foreign-data wrapper name,
//   fdw OID, user name, user OID, or implicit user = current_user.
//
//   The result is a boolean value: true if user has the indicated
//   privilege, false if not.

/**
 * has_foreign_data_wrapper_privilege_name_name
 *   Check user privileges on a foreign-data wrapper given
 *   name username, text fdwname, and text priv name.
 */
export function has_foreign_data_wrapper_privilege_name_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const fdwname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let fdwid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = get_role_oid_or_public(username.data);
  fdwid = convert_foreign_data_wrapper_name(fdwname);
  mode = convert_foreign_data_wrapper_priv_string(priv_type_text);
  aclresult = object_aclcheck(ForeignDataWrapperRelationId, fdwid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_foreign_data_wrapper_privilege_name
 *   Check user privileges on a foreign-data wrapper given
 *   text fdwname and text priv name.
 *   current_user is assumed
 */
export function has_foreign_data_wrapper_privilege_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const fdwname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let fdwid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = GetUserId();
  fdwid = convert_foreign_data_wrapper_name(fdwname);
  mode = convert_foreign_data_wrapper_priv_string(priv_type_text);
  aclresult = object_aclcheck(ForeignDataWrapperRelationId, fdwid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_foreign_data_wrapper_privilege_name_id
 *   Check user privileges on a foreign-data wrapper given
 *   name usename, foreign-data wrapper oid, and text priv name.
 */
export function has_foreign_data_wrapper_privilege_name_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const fdwid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  roleid = get_role_oid_or_public(username.data);
  mode = convert_foreign_data_wrapper_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(ForeignDataWrapperRelationId, fdwid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_foreign_data_wrapper_privilege_id
 *   Check user privileges on a foreign-data wrapper given
 *   foreign-data wrapper oid, and text priv name.
 *   current_user is assumed
 */
export function has_foreign_data_wrapper_privilege_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const fdwid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  roleid = GetUserId();
  mode = convert_foreign_data_wrapper_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(ForeignDataWrapperRelationId, fdwid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_foreign_data_wrapper_privilege_id_name
 *   Check user privileges on a foreign-data wrapper given
 *   roleid, text fdwname, and text priv name.
 */
export function has_foreign_data_wrapper_privilege_id_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const fdwname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let fdwid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  fdwid = convert_foreign_data_wrapper_name(fdwname);
  mode = convert_foreign_data_wrapper_priv_string(priv_type_text);
  aclresult = object_aclcheck(ForeignDataWrapperRelationId, fdwid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_foreign_data_wrapper_privilege_id_id
 *   Check user privileges on a foreign-data wrapper given
 *   roleid, fdw oid, and text priv name.
 */
export function has_foreign_data_wrapper_privilege_id_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const fdwid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  mode = convert_foreign_data_wrapper_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(ForeignDataWrapperRelationId, fdwid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

// Support routines for has_foreign_data_wrapper_privilege family.

/** Given a FDW name expressed as a string, look it up and return Oid */
export function convert_foreign_data_wrapper_name(fdwname: Ptr): Oid {
  const fdwstr: Ptr = text_to_cstring(fdwname);
  return get_foreign_data_wrapper_oid(fdwstr, false);
}

/**
 * convert_foreign_data_wrapper_priv_string
 *   Convert text string to AclMode value.
 */
let convert_foreign_data_wrapper_priv_string$foreign_data_wrapper_priv_map: priv_map[] = structArray(priv_map, 3, [{ name: $("USAGE"), value: 256n }, { name: $("USAGE WITH GRANT OPTION"), value: 1099511627776n }, { name: null, value: 0n }]);

export function convert_foreign_data_wrapper_priv_string(priv_type_text: Ptr): AclMode {
  return convert_any_priv_string(priv_type_text, firstOf(convert_foreign_data_wrapper_priv_string$foreign_data_wrapper_priv_map));
}

// has_function_privilege variants
//   These are all named "has_function_privilege" at the SQL level.
//   They take various combinations of function name, function OID,
//   user name, user OID, or implicit user = current_user.
//
//   The result is a boolean value: true if user has the indicated
//   privilege, false if not, or NULL if object doesn't exist.

/**
 * has_function_privilege_name_name
 *   Check user privileges on a function given
 *   name username, text functionname, and text priv name.
 */
export function has_function_privilege_name_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const functionname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let functionoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = get_role_oid_or_public(username.data);
  functionoid = convert_function_name(functionname);
  mode = convert_function_priv_string(priv_type_text);
  aclresult = object_aclcheck(ProcedureRelationId, functionoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_function_privilege_name
 *   Check user privileges on a function given
 *   text functionname and text priv name.
 *   current_user is assumed
 */
export function has_function_privilege_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const functionname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let functionoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = GetUserId();
  functionoid = convert_function_name(functionname);
  mode = convert_function_priv_string(priv_type_text);
  aclresult = object_aclcheck(ProcedureRelationId, functionoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_function_privilege_name_id
 *   Check user privileges on a function given
 *   name usename, function oid, and text priv name.
 */
export function has_function_privilege_name_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const functionoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  roleid = get_role_oid_or_public(username.data);
  mode = convert_function_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(ProcedureRelationId, functionoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_function_privilege_id
 *   Check user privileges on a function given
 *   function oid, and text priv name.
 *   current_user is assumed
 */
export function has_function_privilege_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const functionoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  roleid = GetUserId();
  mode = convert_function_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(ProcedureRelationId, functionoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_function_privilege_id_name
 *   Check user privileges on a function given
 *   roleid, text functionname, and text priv name.
 */
export function has_function_privilege_id_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const functionname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let functionoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  functionoid = convert_function_name(functionname);
  mode = convert_function_priv_string(priv_type_text);
  aclresult = object_aclcheck(ProcedureRelationId, functionoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_function_privilege_id_id
 *   Check user privileges on a function given
 *   roleid, function oid, and text priv name.
 */
export function has_function_privilege_id_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const functionoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  mode = convert_function_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(ProcedureRelationId, functionoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

// Support routines for has_function_privilege family.

/** Given a function name expressed as a string, look it up and return Oid */
export function convert_function_name(functionname: Ptr): Oid {
  const funcname: Ptr = text_to_cstring(functionname);
  let oid: Oid = 0;
  oid = DatumGetObjectId(DirectFunctionCall1Coll(regprocedurein, 0, CStringGetDatum(funcname)));
  if (oid === 0) {
    throw ereport(21, $c, 3587, 'convert_function_name')(errcode(52461700), errmsg("function \"%s\" does not exist", funcname));
  }
  return oid;
}

/**
 * convert_function_priv_string
 *   Convert text string to AclMode value.
 */
let convert_function_priv_string$function_priv_map: priv_map[] = structArray(priv_map, 3, [{ name: $("EXECUTE"), value: 128n }, { name: $("EXECUTE WITH GRANT OPTION"), value: 549755813888n }, { name: null, value: 0n }]);

export function convert_function_priv_string(priv_type_text: Ptr): AclMode {
  return convert_any_priv_string(priv_type_text, firstOf(convert_function_priv_string$function_priv_map));
}

// has_language_privilege variants
//   These are all named "has_language_privilege" at the SQL level.
//   They take various combinations of language name, language OID,
//   user name, user OID, or implicit user = current_user.
//
//   The result is a boolean value: true if user has the indicated
//   privilege, false if not, or NULL if object doesn't exist.

/**
 * has_language_privilege_name_name
 *   Check user privileges on a language given
 *   name username, text languagename, and text priv name.
 */
export function has_language_privilege_name_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const languagename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let languageoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = get_role_oid_or_public(username.data);
  languageoid = convert_language_name(languagename);
  mode = convert_language_priv_string(priv_type_text);
  aclresult = object_aclcheck(LanguageRelationId, languageoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_language_privilege_name
 *   Check user privileges on a language given
 *   text languagename and text priv name.
 *   current_user is assumed
 */
export function has_language_privilege_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const languagename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let languageoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = GetUserId();
  languageoid = convert_language_name(languagename);
  mode = convert_language_priv_string(priv_type_text);
  aclresult = object_aclcheck(LanguageRelationId, languageoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_language_privilege_name_id
 *   Check user privileges on a language given
 *   name usename, language oid, and text priv name.
 */
export function has_language_privilege_name_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const languageoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  roleid = get_role_oid_or_public(username.data);
  mode = convert_language_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(LanguageRelationId, languageoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_language_privilege_id
 *   Check user privileges on a language given
 *   language oid, and text priv name.
 *   current_user is assumed
 */
export function has_language_privilege_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const languageoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  roleid = GetUserId();
  mode = convert_language_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(LanguageRelationId, languageoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_language_privilege_id_name
 *   Check user privileges on a language given
 *   roleid, text languagename, and text priv name.
 */
export function has_language_privilege_id_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const languagename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let languageoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  languageoid = convert_language_name(languagename);
  mode = convert_language_priv_string(priv_type_text);
  aclresult = object_aclcheck(LanguageRelationId, languageoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_language_privilege_id_id
 *   Check user privileges on a language given
 *   roleid, language oid, and text priv name.
 */
export function has_language_privilege_id_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const languageoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  mode = convert_language_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(LanguageRelationId, languageoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

// Support routines for has_language_privilege family.

/** Given a language name expressed as a string, look it up and return Oid */
export function convert_language_name(languagename: Ptr): Oid {
  const langname: Ptr = text_to_cstring(languagename);
  return get_language_oid(langname, false);
}

/**
 * convert_language_priv_string
 *   Convert text string to AclMode value.
 */
let convert_language_priv_string$language_priv_map: priv_map[] = structArray(priv_map, 3, [{ name: $("USAGE"), value: 256n }, { name: $("USAGE WITH GRANT OPTION"), value: 1099511627776n }, { name: null, value: 0n }]);

export function convert_language_priv_string(priv_type_text: Ptr): AclMode {
  return convert_any_priv_string(priv_type_text, firstOf(convert_language_priv_string$language_priv_map));
}

// has_schema_privilege variants
//   These are all named "has_schema_privilege" at the SQL level.
//   They take various combinations of schema name, schema OID,
//   user name, user OID, or implicit user = current_user.
//
//   The result is a boolean value: true if user has the indicated
//   privilege, false if not, or NULL if object doesn't exist.

/**
 * has_schema_privilege_name_name
 *   Check user privileges on a schema given
 *   name username, text schemaname, and text priv name.
 */
export function has_schema_privilege_name_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const schemaname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let schemaoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = get_role_oid_or_public(username.data);
  schemaoid = convert_schema_name(schemaname);
  mode = convert_schema_priv_string(priv_type_text);
  aclresult = object_aclcheck(NamespaceRelationId, schemaoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_schema_privilege_name
 *   Check user privileges on a schema given
 *   text schemaname and text priv name.
 *   current_user is assumed
 */
export function has_schema_privilege_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const schemaname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let schemaoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = GetUserId();
  schemaoid = convert_schema_name(schemaname);
  mode = convert_schema_priv_string(priv_type_text);
  aclresult = object_aclcheck(NamespaceRelationId, schemaoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_schema_privilege_name_id
 *   Check user privileges on a schema given
 *   name usename, schema oid, and text priv name.
 */
export function has_schema_privilege_name_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const schemaoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  roleid = get_role_oid_or_public(username.data);
  mode = convert_schema_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(NamespaceRelationId, schemaoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_schema_privilege_id
 *   Check user privileges on a schema given
 *   schema oid, and text priv name.
 *   current_user is assumed
 */
export function has_schema_privilege_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const schemaoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  roleid = GetUserId();
  mode = convert_schema_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(NamespaceRelationId, schemaoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_schema_privilege_id_name
 *   Check user privileges on a schema given
 *   roleid, text schemaname, and text priv name.
 */
export function has_schema_privilege_id_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const schemaname: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let schemaoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  schemaoid = convert_schema_name(schemaname);
  mode = convert_schema_priv_string(priv_type_text);
  aclresult = object_aclcheck(NamespaceRelationId, schemaoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_schema_privilege_id_id
 *   Check user privileges on a schema given
 *   roleid, schema oid, and text priv name.
 */
export function has_schema_privilege_id_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const schemaoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  mode = convert_schema_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(NamespaceRelationId, schemaoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

// Support routines for has_schema_privilege family.

/** Given a schema name expressed as a string, look it up and return Oid */
export function convert_schema_name(schemaname: Ptr): Oid {
  const nspname: Ptr = text_to_cstring(schemaname);
  return get_namespace_oid(nspname, false);
}

/**
 * convert_schema_priv_string
 *   Convert text string to AclMode value.
 */
let convert_schema_priv_string$schema_priv_map: priv_map[] = structArray(priv_map, 5, [{ name: $("CREATE"), value: 512n }, { name: $("CREATE WITH GRANT OPTION"), value: 2199023255552n }, { name: $("USAGE"), value: 256n }, { name: $("USAGE WITH GRANT OPTION"), value: 1099511627776n }, { name: null, value: 0n }]);

export function convert_schema_priv_string(priv_type_text: Ptr): AclMode {
  return convert_any_priv_string(priv_type_text, firstOf(convert_schema_priv_string$schema_priv_map));
}

// has_server_privilege variants
//   These are all named "has_server_privilege" at the SQL level.
//   They take various combinations of foreign server name,
//   server OID, user name, user OID, or implicit user = current_user.
//
//   The result is a boolean value: true if user has the indicated
//   privilege, false if not.

/**
 * has_server_privilege_name_name
 *   Check user privileges on a foreign server given
 *   name username, text servername, and text priv name.
 */
export function has_server_privilege_name_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const servername: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let serverid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = get_role_oid_or_public(username.data);
  serverid = convert_server_name(servername);
  mode = convert_server_priv_string(priv_type_text);
  aclresult = object_aclcheck(ForeignServerRelationId, serverid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_server_privilege_name
 *   Check user privileges on a foreign server given
 *   text servername and text priv name.
 *   current_user is assumed
 */
export function has_server_privilege_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const servername: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let serverid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = GetUserId();
  serverid = convert_server_name(servername);
  mode = convert_server_priv_string(priv_type_text);
  aclresult = object_aclcheck(ForeignServerRelationId, serverid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_server_privilege_name_id
 *   Check user privileges on a foreign server given
 *   name usename, foreign server oid, and text priv name.
 */
export function has_server_privilege_name_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const serverid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  roleid = get_role_oid_or_public(username.data);
  mode = convert_server_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(ForeignServerRelationId, serverid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_server_privilege_id
 *   Check user privileges on a foreign server given
 *   server oid, and text priv name.
 *   current_user is assumed
 */
export function has_server_privilege_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const serverid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  roleid = GetUserId();
  mode = convert_server_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(ForeignServerRelationId, serverid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_server_privilege_id_name
 *   Check user privileges on a foreign server given
 *   roleid, text servername, and text priv name.
 */
export function has_server_privilege_id_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const servername: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let serverid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  serverid = convert_server_name(servername);
  mode = convert_server_priv_string(priv_type_text);
  aclresult = object_aclcheck(ForeignServerRelationId, serverid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_server_privilege_id_id
 *   Check user privileges on a foreign server given
 *   roleid, server oid, and text priv name.
 */
export function has_server_privilege_id_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const serverid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  mode = convert_server_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(ForeignServerRelationId, serverid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

// Support routines for has_server_privilege family.

/** Given a server name expressed as a string, look it up and return Oid */
export function convert_server_name(servername: Ptr): Oid {
  const serverstr: Ptr = text_to_cstring(servername);
  return get_foreign_server_oid(serverstr, false);
}

/**
 * convert_server_priv_string
 *   Convert text string to AclMode value.
 */
let convert_server_priv_string$server_priv_map: priv_map[] = structArray(priv_map, 3, [{ name: $("USAGE"), value: 256n }, { name: $("USAGE WITH GRANT OPTION"), value: 1099511627776n }, { name: null, value: 0n }]);

export function convert_server_priv_string(priv_type_text: Ptr): AclMode {
  return convert_any_priv_string(priv_type_text, firstOf(convert_server_priv_string$server_priv_map));
}

// has_tablespace_privilege variants
//   These are all named "has_tablespace_privilege" at the SQL level.
//   They take various combinations of tablespace name, tablespace OID,
//   user name, user OID, or implicit user = current_user.
//
//   The result is a boolean value: true if user has the indicated
//   privilege, false if not.

/**
 * has_tablespace_privilege_name_name
 *   Check user privileges on a tablespace given
 *   name username, text tablespacename, and text priv name.
 */
export function has_tablespace_privilege_name_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const tablespacename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let tablespaceoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = get_role_oid_or_public(username.data);
  tablespaceoid = convert_tablespace_name(tablespacename);
  mode = convert_tablespace_priv_string(priv_type_text);
  aclresult = object_aclcheck(TableSpaceRelationId, tablespaceoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_tablespace_privilege_name
 *   Check user privileges on a tablespace given
 *   text tablespacename and text priv name.
 *   current_user is assumed
 */
export function has_tablespace_privilege_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const tablespacename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let tablespaceoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = GetUserId();
  tablespaceoid = convert_tablespace_name(tablespacename);
  mode = convert_tablespace_priv_string(priv_type_text);
  aclresult = object_aclcheck(TableSpaceRelationId, tablespaceoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_tablespace_privilege_name_id
 *   Check user privileges on a tablespace given
 *   name usename, tablespace oid, and text priv name.
 */
export function has_tablespace_privilege_name_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const tablespaceoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  roleid = get_role_oid_or_public(username.data);
  mode = convert_tablespace_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(TableSpaceRelationId, tablespaceoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_tablespace_privilege_id
 *   Check user privileges on a tablespace given
 *   tablespace oid, and text priv name.
 *   current_user is assumed
 */
export function has_tablespace_privilege_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const tablespaceoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  roleid = GetUserId();
  mode = convert_tablespace_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(TableSpaceRelationId, tablespaceoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_tablespace_privilege_id_name
 *   Check user privileges on a tablespace given
 *   roleid, text tablespacename, and text priv name.
 */
export function has_tablespace_privilege_id_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const tablespacename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let tablespaceoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  tablespaceoid = convert_tablespace_name(tablespacename);
  mode = convert_tablespace_priv_string(priv_type_text);
  aclresult = object_aclcheck(TableSpaceRelationId, tablespaceoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_tablespace_privilege_id_id
 *   Check user privileges on a tablespace given
 *   roleid, tablespace oid, and text priv name.
 */
export function has_tablespace_privilege_id_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const tablespaceoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  mode = convert_tablespace_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(TableSpaceRelationId, tablespaceoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

// Support routines for has_tablespace_privilege family.

/** Given a tablespace name expressed as a string, look it up and return Oid */
export function convert_tablespace_name(tablespacename: Ptr): Oid {
  const spcname: Ptr = text_to_cstring(tablespacename);
  return get_tablespace_oid(spcname, false);
}

/**
 * convert_tablespace_priv_string
 *   Convert text string to AclMode value.
 */
let convert_tablespace_priv_string$tablespace_priv_map: priv_map[] = structArray(priv_map, 3, [{ name: $("CREATE"), value: 512n }, { name: $("CREATE WITH GRANT OPTION"), value: 2199023255552n }, { name: null, value: 0n }]);

export function convert_tablespace_priv_string(priv_type_text: Ptr): AclMode {
  return convert_any_priv_string(priv_type_text, firstOf(convert_tablespace_priv_string$tablespace_priv_map));
}

// has_type_privilege variants
//   These are all named "has_type_privilege" at the SQL level.
//   They take various combinations of type name, type OID,
//   user name, user OID, or implicit user = current_user.
//
//   The result is a boolean value: true if user has the indicated
//   privilege, false if not, or NULL if object doesn't exist.

/**
 * has_type_privilege_name_name
 *   Check user privileges on a type given
 *   name username, text typename, and text priv name.
 */
export function has_type_privilege_name_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const typename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let typeoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = get_role_oid_or_public(username.data);
  typeoid = convert_type_name(typename);
  mode = convert_type_priv_string(priv_type_text);
  aclresult = object_aclcheck(TypeRelationId, typeoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_type_privilege_name
 *   Check user privileges on a type given
 *   text typename and text priv name.
 *   current_user is assumed
 */
export function has_type_privilege_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const typename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let typeoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = GetUserId();
  typeoid = convert_type_name(typename);
  mode = convert_type_priv_string(priv_type_text);
  aclresult = object_aclcheck(TypeRelationId, typeoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_type_privilege_name_id
 *   Check user privileges on a type given
 *   name usename, type oid, and text priv name.
 */
export function has_type_privilege_name_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const typeoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  roleid = get_role_oid_or_public(username.data);
  mode = convert_type_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(TypeRelationId, typeoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_type_privilege_id
 *   Check user privileges on a type given
 *   type oid, and text priv name.
 *   current_user is assumed
 */
export function has_type_privilege_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const typeoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  roleid = GetUserId();
  mode = convert_type_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(TypeRelationId, typeoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_type_privilege_id_name
 *   Check user privileges on a type given
 *   roleid, text typename, and text priv name.
 */
export function has_type_privilege_id_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const typename: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let typeoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  typeoid = convert_type_name(typename);
  mode = convert_type_priv_string(priv_type_text);
  aclresult = object_aclcheck(TypeRelationId, typeoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * has_type_privilege_id_id
 *   Check user privileges on a type given
 *   roleid, type oid, and text priv name.
 */
export function has_type_privilege_id_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const typeoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  const is_missing = [false];
  mode = convert_type_priv_string(priv_type_text);
  aclresult = object_aclcheck_ext(TypeRelationId, typeoid, roleid, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

// Support routines for has_type_privilege family.

/** Given a type name expressed as a string, look it up and return Oid */
export function convert_type_name(typename: Ptr): Oid {
  const typname: Ptr = text_to_cstring(typename);
  let oid: Oid = 0;
  oid = DatumGetObjectId(DirectFunctionCall1Coll(regtypein, 0, CStringGetDatum(typname)));
  if (oid === 0) {
    throw ereport(21, $c, 4597, 'convert_type_name')(errcode(67137668), errmsg("type \"%s\" does not exist", typname));
  }
  return oid;
}

/**
 * convert_type_priv_string
 *   Convert text string to AclMode value.
 */
let convert_type_priv_string$type_priv_map: priv_map[] = structArray(priv_map, 3, [{ name: $("USAGE"), value: 256n }, { name: $("USAGE WITH GRANT OPTION"), value: 1099511627776n }, { name: null, value: 0n }]);

export function convert_type_priv_string(priv_type_text: Ptr): AclMode {
  return convert_any_priv_string(priv_type_text, firstOf(convert_type_priv_string$type_priv_map));
}

// has_parameter_privilege variants
//   These are all named "has_parameter_privilege" at the SQL level.
//   They take various combinations of parameter name with
//   user name, user OID, or implicit user = current_user.
//
//   The result is a boolean value: true if user has been granted
//   the indicated privilege or false if not.

/**
 * has_param_priv_byname
 *
 *   Helper function to check user privileges on a parameter given the
 *   role by Oid, parameter by text name, and privileges as AclMode.
 */
export function has_param_priv_byname(roleid: Oid, parameter: Ptr, priv: AclMode): boolean {
  const paramstr: Ptr = text_to_cstring(parameter);
  return pg_parameter_aclcheck(paramstr, roleid, priv) === ACLCHECK_OK;
}

/**
 * has_parameter_privilege_name_name
 *   Check user privileges on a parameter given name username, text
 *   parameter, and text priv name.
 */
export function has_parameter_privilege_name_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const parameter: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv: AclMode = convert_parameter_priv_string(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value)));
  const roleid: Oid = get_role_oid_or_public(username.data);
  return BoolGetDatum(has_param_priv_byname(roleid, parameter, priv));
}

/**
 * has_parameter_privilege_name
 *   Check user privileges on a parameter given text parameter and text priv
 *   name.  current_user is assumed
 */
export function has_parameter_privilege_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const parameter: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const priv: AclMode = convert_parameter_priv_string(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value)));
  return BoolGetDatum(has_param_priv_byname(GetUserId(), parameter, priv));
}

/**
 * has_parameter_privilege_id_name
 *   Check user privileges on a parameter given roleid, text parameter, and
 *   text priv name.
 */
export function has_parameter_privilege_id_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const parameter: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const priv: AclMode = convert_parameter_priv_string(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value)));
  return BoolGetDatum(has_param_priv_byname(roleid, parameter, priv));
}

// Support routines for has_parameter_privilege family.

/**
 * convert_parameter_priv_string
 *   Convert text string to AclMode value.
 */
let convert_parameter_priv_string$parameter_priv_map: priv_map[] = structArray(priv_map, 5, [{ name: $("SET"), value: 4096n }, { name: $("SET WITH GRANT OPTION"), value: 17592186044416n }, { name: $("ALTER SYSTEM"), value: 8192n }, { name: $("ALTER SYSTEM WITH GRANT OPTION"), value: 35184372088832n }, { name: null, value: 0n }]);

export function convert_parameter_priv_string(priv_text: Ptr): AclMode {
  return convert_any_priv_string(priv_text, firstOf(convert_parameter_priv_string$parameter_priv_map));
}

// has_largeobject_privilege variants
//   These are all named "has_largeobject_privilege" at the SQL level.
//   They take various combinations of large object OID with
//   user name, user OID, or implicit user = current_user.
//
//   The result is a boolean value: true if user has the indicated
//   privilege, false if not, or NULL if object doesn't exist.

/**
 * has_lo_priv_byid
 *
 *   Helper function to check user privileges on a large object given the
 *   role by Oid, large object by Oid, and privileges as AclMode.
 */
export function has_lo_priv_byid(roleid: Oid, lobjId: Oid, priv: AclMode, is_missing: Arr<boolean>): boolean {
  let snapshot: SnapshotData = null;
  let aclresult: AclResult = 0;
  if (priv & 4n) {
    snapshot = null;
  } else {
    snapshot = GetActiveSnapshot();
  }
  if (!LargeObjectExistsWithSnapshot(lobjId, snapshot)) {
    is_missing[0] = true;
    return false;
  }
  if (lo_compat_privileges) {
    return true;
  }
  aclresult = pg_largeobject_aclcheck_snapshot(lobjId, roleid, priv, snapshot);
  return aclresult === ACLCHECK_OK;
}

/**
 * has_largeobject_privilege_name_id
 *   Check user privileges on a large object given
 *   name username, large object oid, and text priv name.
 */
export function has_largeobject_privilege_name_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const roleid: Oid = get_role_oid_or_public(username.data);
  const lobjId: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let mode: AclMode = 0n;
  const is_missing = [false];
  let result: boolean = false;
  mode = convert_largeobject_priv_string(priv_type_text);
  result = has_lo_priv_byid(roleid, lobjId, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(result);
}

/**
 * has_largeobject_privilege_id
 *   Check user privileges on a large object given
 *   large object oid, and text priv name.
 *   current_user is assumed
 */
export function has_largeobject_privilege_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const lobjId: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const roleid: Oid = GetUserId();
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let mode: AclMode = 0n;
  const is_missing = [false];
  let result: boolean = false;
  mode = convert_largeobject_priv_string(priv_type_text);
  result = has_lo_priv_byid(roleid, lobjId, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(result);
}

/**
 * has_largeobject_privilege_id_id
 *   Check user privileges on a large object given
 *   roleid, large object oid, and text priv name.
 */
export function has_largeobject_privilege_id_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const lobjId: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let mode: AclMode = 0n;
  const is_missing = [false];
  let result: boolean = false;
  mode = convert_largeobject_priv_string(priv_type_text);
  result = has_lo_priv_byid(roleid, lobjId, mode, is_missing);
  if (is_missing[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(result);
}

/**
 * convert_largeobject_priv_string
 *   Convert text string to AclMode value.
 */
let convert_largeobject_priv_string$largeobject_priv_map: priv_map[] = structArray(priv_map, 5, [{ name: $("SELECT"), value: 2n }, { name: $("SELECT WITH GRANT OPTION"), value: 8589934592n }, { name: $("UPDATE"), value: 4n }, { name: $("UPDATE WITH GRANT OPTION"), value: 17179869184n }, { name: null, value: 0n }]);

export function convert_largeobject_priv_string(priv_type_text: Ptr): AclMode {
  return convert_any_priv_string(priv_type_text, firstOf(convert_largeobject_priv_string$largeobject_priv_map));
}

// pg_has_role variants
//   These are all named "pg_has_role" at the SQL level.
//   They take various combinations of role name, role OID,
//   user name, user OID, or implicit user = current_user.
//
//   The result is a boolean value: true if user has the indicated
//   privilege, false if not.

/**
 * pg_has_role_name_name
 *   Check user privileges on a role given
 *   name username, name rolename, and text priv name.
 */
export function pg_has_role_name_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const rolename: NameData = DatumGetName(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let roleoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = get_role_oid(username.data, false);
  roleoid = get_role_oid(rolename.data, false);
  mode = convert_role_priv_string(priv_type_text);
  aclresult = pg_role_aclcheck(roleoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * pg_has_role_name
 *   Check user privileges on a role given
 *   name rolename and text priv name.
 *   current_user is assumed
 */
export function pg_has_role_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const rolename: NameData = DatumGetName(fcinfo.args[0].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let roleoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = GetUserId();
  roleoid = get_role_oid(rolename.data, false);
  mode = convert_role_priv_string(priv_type_text);
  aclresult = pg_role_aclcheck(roleoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * pg_has_role_name_id
 *   Check user privileges on a role given
 *   name usename, role oid, and text priv name.
 */
export function pg_has_role_name_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const username: NameData = DatumGetName(fcinfo.args[0].value);
  const roleoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = get_role_oid(username.data, false);
  mode = convert_role_priv_string(priv_type_text);
  aclresult = pg_role_aclcheck(roleoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * pg_has_role_id
 *   Check user privileges on a role given
 *   role oid, and text priv name.
 *   current_user is assumed
 */
export function pg_has_role_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleoid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let roleid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleid = GetUserId();
  mode = convert_role_priv_string(priv_type_text);
  aclresult = pg_role_aclcheck(roleoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * pg_has_role_id_name
 *   Check user privileges on a role given
 *   roleid, name rolename, and text priv name.
 */
export function pg_has_role_id_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const rolename: NameData = DatumGetName(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let roleoid: Oid = 0;
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  roleoid = get_role_oid(rolename.data, false);
  mode = convert_role_priv_string(priv_type_text);
  aclresult = pg_role_aclcheck(roleoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

/**
 * pg_has_role_id_id
 *   Check user privileges on a role given
 *   roleid, role oid, and text priv name.
 */
export function pg_has_role_id_id(fcinfo: FunctionCallInfoBaseData): Datum {
  const roleid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const roleoid: Oid = DatumGetObjectId(fcinfo.args[1].value);
  const priv_type_text: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  let mode: AclMode = 0n;
  let aclresult: AclResult = 0;
  mode = convert_role_priv_string(priv_type_text);
  aclresult = pg_role_aclcheck(roleoid, roleid, mode);
  return BoolGetDatum(aclresult === ACLCHECK_OK);
}

// Support routines for pg_has_role family.

/**
 * convert_role_priv_string
 *   Convert text string to AclMode value.
 *
 * We use USAGE to denote whether the privileges of the role are accessible
 * (has_privs_of_role), MEMBER to denote is_member, and MEMBER WITH GRANT
 * (or ADMIN) OPTION to denote is_admin.  There is no ACL bit corresponding
 * to MEMBER so we cheat and use ACL_CREATE for that.  This convention
 * is shared only with pg_role_aclcheck, below.
 */
let convert_role_priv_string$role_priv_map: priv_map[] = structArray(priv_map, 10, [{ name: $("USAGE"), value: 256n }, { name: $("MEMBER"), value: 512n }, { name: $("SET"), value: 4096n }, { name: $("USAGE WITH GRANT OPTION"), value: 2199023255552n }, { name: $("USAGE WITH ADMIN OPTION"), value: 2199023255552n }, { name: $("MEMBER WITH GRANT OPTION"), value: 2199023255552n }, { name: $("MEMBER WITH ADMIN OPTION"), value: 2199023255552n }, { name: $("SET WITH GRANT OPTION"), value: 2199023255552n }, { name: $("SET WITH ADMIN OPTION"), value: 2199023255552n }, { name: null, value: 0n }]);

export function convert_role_priv_string(priv_type_text: Ptr): AclMode {
  return convert_any_priv_string(priv_type_text, firstOf(convert_role_priv_string$role_priv_map));
}

/**
 * pg_role_aclcheck
 *   Quick-and-dirty support for pg_has_role
 */
export function pg_role_aclcheck(role_oid: Oid, roleid: Oid, mode: AclMode): AclResult {
  if (mode & 2199023255552n) {
    if (is_admin_of_role(roleid, role_oid)) {
      return ACLCHECK_OK;
    }
  }
  if (mode & 512n) {
    if (is_member_of_role(roleid, role_oid)) {
      return ACLCHECK_OK;
    }
  }
  if (mode & 256n) {
    if (has_privs_of_role(roleid, role_oid)) {
      return ACLCHECK_OK;
    }
  }
  if (mode & 4096n) {
    if (member_can_set_role(roleid, role_oid)) {
      return ACLCHECK_OK;
    }
  }
  return ACLCHECK_NO_PRIV;
}

/** initialization function (called by InitPostgres) */
export function initialize_acl(): void {
  if (Mode !== BootstrapProcessing) {
    cached_db_hash = GetSysCacheHashValue(DATABASEOID, ObjectIdGetDatum(MyDatabaseId), 0, 0, 0);
    // In normal mode, set a callback on any syscache invalidation of rows
    // of pg_auth_members (for roles_is_member_of()) pg_database (for
    // roles_is_member_of())
    CacheRegisterSyscacheCallback(AUTHMEMROLEMEM, RoleMembershipCacheCallback, 0);
    CacheRegisterSyscacheCallback(AUTHOID, RoleMembershipCacheCallback, 0);
    CacheRegisterSyscacheCallback(DATABASEOID, RoleMembershipCacheCallback, 0);
  }
}

/**
 * RoleMembershipCacheCallback
 *   Syscache inval callback function
 */
export function RoleMembershipCacheCallback(arg: Datum, cacheid: SysCacheIdentifier, hashvalue: number): void {
  if ((cacheid | 0) === DATABASEOID && hashvalue !== cached_db_hash && hashvalue !== 0) {
    return; // ignore pg_database changes for other DBs
  }
  // Force membership caches to be recomputed on next use
  cached_role[ROLERECURSE_MEMBERS] = InvalidOid;
  cached_role[ROLERECURSE_PRIVS] = InvalidOid;
  cached_role[ROLERECURSE_SETROLE] = InvalidOid;
}

/**
 * A helper function for roles_is_member_of() that provides an optimized
 * implementation of list_append_unique_oid() via a Bloom filter.  The caller
 * (i.e., roles_is_member_of()) is responsible for freeing bf once it is done
 * using this function.
 */
export function roles_list_append(roles_list: List, bf: Arr<bloom_filter>, role_in: Oid): List {
  const role = scalarBox("u32", role_in);
  const roleptr: Ptr = bytesOf(role, "u32");
  // If there is a previously-created Bloom filter, use it to try to
  // determine whether the role is missing from the list.  If it says yes,
  // that's a hard fact and we can go ahead and add the role.  If it says
  // no, that's only probabilistic and we'd better search the list.  Without
  // a filter, we must always do an ordinary linear search through the
  // existing list.
  if (bf[0] !== null && bloom_lacks_element(bf[0], roleptr, 4) || !list_member_oid(roles_list, role[0])) {
    // If the list is large, we take on the overhead of creating and
    // populating a Bloom filter to speed up future calls to this
    // function.
    if (bf[0] === null && list_length(roles_list) > ROLES_LIST_BLOOM_THRESHOLD) {
      bf[0] = bloom_create(10240n, work_mem, 0n);
      {
        const roleid = scalarBox("u32", 0);
        let roleid__outerloop: Oid = 1;
        for (; roleid__outerloop; roleid__outerloop = 0) {
          for (let roleid__state = { l: roles_list, i: 0 } as ForEachState; roleid__state.l !== null && roleid__state.i < roleid__state.l.length && (roleid[0] = ListCell.at(roleid__state.l.elements, roleid__state.i).oid_value, true); roleid__state.i++) {
            bloom_add_element(bf[0], bytesOf(roleid, "u32"), 4);
          }
        }
      }
    }
    // Finally, add the role to the list and the Bloom filter, if it
    // exists.
    roles_list = lappend_oid(roles_list, role[0]);
    if (bf[0]) {
      bloom_add_element(bf[0], roleptr, 4);
    }
  }
  return roles_list;
}

/**
 * Get a list of roles that the specified roleid is a member of
 *
 * Type ROLERECURSE_MEMBERS recurses through all grants; ROLERECURSE_PRIVS
 * recurses only through inheritable grants; and ROLERECURSE_SETROLE recurses
 * only through grants with set_option.
 *
 * Since indirect membership testing is relatively expensive, we cache
 * a list of memberships.  Hence, the result is only guaranteed good until
 * the next call of roles_is_member_of()!
 *
 * For the benefit of select_best_grantor, the result is defined to be
 * in breadth-first order, ie, closer relationships earlier.
 *
 * If admin_of is not InvalidOid, this function sets *admin_role, either
 * to the OID of the first role in the result list that directly possesses
 * ADMIN OPTION on the role corresponding to admin_of, or to InvalidOid if
 * there is no such role.
 */
export function roles_is_member_of(roleid: Oid, type: number, admin_of: Oid, admin_role: Arr<Oid>): List {
  let dba: Oid = 0;
  let roles_list: List = null;
  let l: ListCell = null;
  let new_cached_roles: List = null;
  let oldctx: MemoryContextData = null;
  const bf = [null] as Arr<bloom_filter>;
  if (admin_role !== null) {
    admin_role[0] = InvalidOid;
  }
  // If cache is valid and ADMIN OPTION not sought, just return the list
  if (cached_role[type] === roleid && admin_of === 0 && cached_role[type] !== 0) {
    return cached_roles[type];
  }
  // Role expansion happens in a non-database backend when guc.c checks
  // ROLE_PG_READ_ALL_SETTINGS for a physical walsender SHOW command.  In
  // that case, no role gets pg_database_owner.
  if (MyDatabaseId === 0) {
    dba = InvalidOid;
  } else {
    let dbtup: HeapTupleData = null;
    dbtup = SearchSysCache1(DATABASEOID, ObjectIdGetDatum(MyDatabaseId));
    if (dbtup === null) {
      throw elog(21, $c, 5210, 'roles_is_member_of')("cache lookup failed for database %u", MyDatabaseId);
    }
    dba = FormData_pg_database.of(GETSTRUCT(dbtup)).datdba;
    ReleaseSysCache(dbtup);
  }
  // Find all the roles that roleid is a member of, including multi-level
  // recursion.  The role itself will always be the first element of the
  // resulting list.
  //
  // Each element of the list is scanned to see if it adds any indirect
  // memberships.  We can use a single list as both the record of
  // already-found memberships and the agenda of roles yet to be scanned.
  // This is a bit tricky but works because the foreach() macro doesn't
  // fetch the next list element until the bottom of the loop.
  roles_list = list_make1_impl(T_OidList, list_make_oid_cell(roleid));
  for (let l__state = { l: roles_list, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const memberid: Oid = l.oid_value;
    let memlist: CatCList = null;
    let i: number = 0;
    // Find roles that memberid is directly a member of
    memlist = SearchSysCacheList(AUTHMEMMEMROLE, 1, ObjectIdGetDatum(memberid), 0, 0);
    for (i = 0; i < memlist.n_members; i++) {
      const tup: HeapTupleData = memlist.members[i].tuple;
      const form: FormData_pg_auth_members = FormData_pg_auth_members.of(GETSTRUCT(tup));
      const otherid: Oid = form.roleid;
      // While otherid==InvalidOid shouldn't appear in the catalog, the
      // OidIsValid() avoids crashing if that arises.
      if (otherid === admin_of && form.admin_option && admin_of !== 0 && admin_role[0] === 0) {
        admin_role[0] = memberid;
      }
      // If we're supposed to ignore non-heritable grants, do so.
      if (type === ROLERECURSE_PRIVS && !form.inherit_option) {
        continue;
      }
      // If we're supposed to ignore non-SET grants, do so.
      if (type === ROLERECURSE_SETROLE && !form.set_option) {
        continue;
      }
      // Even though there shouldn't be any loops in the membership
      // graph, we must test for having already seen this role. It is
      // legal for instance to have both A->B and A->C->B.
      roles_list = roles_list_append(roles_list, bf, otherid);
    }
    ReleaseCatCacheList(memlist);
    // implement pg_database_owner implicit membership
    if (memberid === dba && dba !== 0) {
      roles_list = roles_list_append(roles_list, bf, ROLE_PG_DATABASE_OWNER);
    }
  }
  // Free the Bloom filter created by roles_list_append(), if there is one.
  if (bf[0]) {
    bloom_free(bf[0]);
  }
  // Copy the completed list into TopMemoryContext so it will persist.
  oldctx = MemoryContextSwitchTo(TopMemoryContext);
  new_cached_roles = list_copy(roles_list);
  MemoryContextSwitchTo(oldctx);
  list_free(roles_list);
  // Now safe to assign to state variable
  cached_role[type] = InvalidOid; // just paranoia
  list_free(cached_roles[type]);
  cached_roles[type] = new_cached_roles;
  cached_role[type] = roleid;
  // And now we can return the answer
  return cached_roles[type];
}

/**
 * Does member have the privileges of role (directly or indirectly)?
 *
 * This is defined not to recurse through grants that are not inherited,
 * and only inherited grants confer the associated privileges automatically.
 *
 * See also member_can_set_role, below.
 */
export function has_privs_of_role(member: Oid, role: Oid): boolean {
  // Fast path for simple case
  if (member === role) {
    return true;
  }
  // Superusers have every privilege, so are part of every role
  if (superuser_arg(member)) {
    return true;
  }
  // Find all the roles that member has the privileges of, including
  // multi-level recursion, then see if target role is any one of them.
  return list_member_oid(roles_is_member_of(member, ROLERECURSE_PRIVS, InvalidOid, null), role);
}

/**
 * Can member use SET ROLE to this role?
 *
 * There must be a chain of grants from 'member' to 'role' each of which
 * permits SET ROLE; that is, each of which has set_option = true.
 *
 * It doesn't matter whether the grants are inheritable. That's a separate
 * question; see has_privs_of_role.
 *
 * This function should be used to determine whether the session user can
 * use SET ROLE to become the target user. We also use it to determine whether
 * the session user can change an existing object to be owned by the target
 * user, or create new objects owned by the target user.
 */
export function member_can_set_role(member: Oid, role: Oid): boolean {
  // Fast path for simple case
  if (member === role) {
    return true;
  }
  // Superusers have every privilege, so can always SET ROLE
  if (superuser_arg(member)) {
    return true;
  }
  // Find all the roles that member can access via SET ROLE, including
  // multi-level recursion, then see if target role is any one of them.
  return list_member_oid(roles_is_member_of(member, ROLERECURSE_SETROLE, InvalidOid, null), role);
}

/** Permission violation error unless able to SET ROLE to target role. */
export function check_can_set_role(member: Oid, role: Oid): void {
  if (!member_can_set_role(member, role)) {
    throw ereport(21, $c, 5370, 'check_can_set_role')(errcode(16797828), errmsg("must be able to SET ROLE \"%s\"", GetUserNameFromId(role, false)));
  }
}

/**
 * Is member a member of role (directly or indirectly)?
 *
 * This is defined to recurse through grants whether they are inherited or not.
 *
 * Do not use this for privilege checking, instead use has_privs_of_role().
 * Don't use it for determining whether it's possible to SET ROLE to some
 * other role; for that, use member_can_set_role(). And don't use it for
 * determining whether it's OK to create an object owned by some other role:
 * use member_can_set_role() for that, too.
 *
 * In short, calling this function is the wrong thing to do nearly everywhere.
 */
export function is_member_of_role(member: Oid, role: Oid): boolean {
  // Fast path for simple case
  if (member === role) {
    return true;
  }
  // Superusers have every privilege, so are part of every role
  if (superuser_arg(member)) {
    return true;
  }
  // Find all the roles that member is a member of, including multi-level
  // recursion, then see if target role is any one of them.
  return list_member_oid(roles_is_member_of(member, ROLERECURSE_MEMBERS, InvalidOid, null), role);
}

/**
 * Is member a member of role, not considering superuserness?
 *
 * This is identical to is_member_of_role except we ignore superuser
 * status.
 *
 * Do not use this for privilege checking, instead use has_privs_of_role()
 */
export function is_member_of_role_nosuper(member: Oid, role: Oid): boolean {
  // Fast path for simple case
  if (member === role) {
    return true;
  }
  // Find all the roles that member is a member of, including multi-level
  // recursion, then see if target role is any one of them.
  return list_member_oid(roles_is_member_of(member, ROLERECURSE_MEMBERS, InvalidOid, null), role);
}

/**
 * Is member an admin of role?  That is, is member the role itself (subject to
 * restrictions below), a member (directly or indirectly) WITH ADMIN OPTION,
 * or a superuser?
 *
 * See also has_admin_privs_of_role() below.
 */
export function is_admin_of_role(member: Oid, role: Oid): boolean {
  const admin_role = [0];
  if (superuser_arg(member)) {
    return true;
  }
  // By policy, a role cannot have WITH ADMIN OPTION on itself.
  if (member === role) {
    return false;
  }
  roles_is_member_of(member, ROLERECURSE_MEMBERS, role, admin_role);
  return admin_role[0] !== 0;
}

/**
 * Does member hold ADMIN OPTION on role, either directly or through a role
 * whose privileges member inherits?
 *
 * Unlike is_admin_of_role(), this does not recurse through grants that are not
 * inherited.  Callers that must go on to record a grantor for the operation
 * should use this rather than is_admin_of_role(), since select_best_admin()
 * searches the same way.
 */
export function has_admin_privs_of_role(member: Oid, role: Oid): boolean {
  const admin_role = [0];
  if (superuser_arg(member)) {
    return true;
  }
  // By policy, a role cannot have WITH ADMIN OPTION on itself.
  if (member === role) {
    return false;
  }
  roles_is_member_of(member, ROLERECURSE_PRIVS, role, admin_role);
  return admin_role[0] !== 0;
}

/**
 * Find a role whose privileges "member" inherits which has ADMIN OPTION
 * on "role", ignoring super-userness.
 *
 * There might be more than one such role; prefer one which involves fewer
 * hops. That is, if member has ADMIN OPTION, prefer that over all other
 * options; if not, prefer a role from which member inherits more directly
 * over more indirect inheritance.
 */
export function select_best_admin(member: Oid, role: Oid): Oid {
  const admin_role = [0];
  // By policy, a role cannot have WITH ADMIN OPTION on itself.
  if (member === role) {
    return InvalidOid;
  }
  roles_is_member_of(member, ROLERECURSE_PRIVS, role, admin_role);
  return admin_role[0];
}

/**
 * Select the effective grantor ID for a GRANT or REVOKE operation.
 *
 * If the GRANT/REVOKE has an explicit GRANTED BY clause, we always use
 * exactly that role (which may result in granting/revoking no privileges).
 * Otherwise, we seek a "best" grantor, starting with the current user.
 *
 * The grantor must always be either the object owner or some role that has
 * been explicitly granted grant options.  This ensures that all granted
 * privileges appear to flow from the object owner, and there are never
 * multiple "original sources" of a privilege.  Therefore, if the would-be
 * grantor is a member of a role that has the needed grant options, we have
 * to do the grant as that role instead.
 *
 * It is possible that the would-be grantor is a member of several roles
 * that have different subsets of the desired grant options, but no one
 * role has 'em all.  In this case we pick a role with the largest number
 * of desired options.  Ties are broken in favor of closer ancestors.
 *
 * grantedBy: the GRANTED BY clause of GRANT/REVOKE, or NULL if none
 * privileges: the privileges to be granted/revoked
 * acl: the ACL of the object in question
 * ownerId: the role owning the object in question
 * *grantorId: receives the OID of the role to do the grant as
 * *grantOptions: receives grant options actually held by grantorId (maybe 0)
 */
export function select_best_grantor(grantedBy: RoleSpec, privileges: AclMode, acl: ArrayType, ownerId: Oid, grantorId: Arr<Oid>, grantOptions: Arr<AclMode>): void {
  const roleId: Oid = GetUserId();
  const needed_goptions: AclMode = BigInt.asUintN(64, (privileges & 4294967295n) << 32n);
  let roles_list: List = null;
  let nrights: number = 0;
  let l: ListCell = null;
  // If we have GRANTED BY, resolve it and verify current user is allowed to
  // specify that role.
  if (grantedBy) {
    const grantor: Oid = get_rolespec_oid(grantedBy, false);
    if (!has_privs_of_role(roleId, grantor)) {
      throw ereport(21, $c, 5550, 'select_best_grantor')(errcode(16797828), errmsg("must inherit privileges of role \"%s\"", GetUserNameFromId(grantor, false)));
    }
    // Use exactly that grantor, whether it has privileges or not
    grantorId[0] = grantor;
    grantOptions[0] = aclmask_direct(acl, grantor, ownerId, needed_goptions, ACLMASK_ALL);
    return;
  }
  // The object owner is always treated as having all grant options, so if
  // roleId is the owner it's easy.  Also, if roleId is a superuser it's
  // easy: superusers are implicitly members of every role, so they act as
  // the object owner.
  if (roleId === ownerId || superuser_arg(roleId)) {
    grantorId[0] = ownerId;
    grantOptions[0] = needed_goptions;
    return;
  }
  // Otherwise we have to do a careful search to see if roleId has the
  // privileges of any suitable role.  Note: we can hang onto the result of
  // roles_is_member_of() throughout this loop, because aclmask_direct()
  // doesn't query any role memberships.
  roles_list = roles_is_member_of(roleId, ROLERECURSE_PRIVS, InvalidOid, null);
  // initialize candidate result as default
  grantorId[0] = roleId;
  grantOptions[0] = 0n;
  nrights = 0;
  for (let l__state = { l: roles_list, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const otherrole: Oid = l.oid_value;
    let otherprivs: AclMode = 0n;
    otherprivs = aclmask_direct(acl, otherrole, ownerId, needed_goptions, ACLMASK_ALL);
    if (otherprivs === needed_goptions) {
      // Found a suitable grantor
      grantorId[0] = otherrole;
      grantOptions[0] = otherprivs;
      return;
    }
    // If it has just some of the needed privileges, remember best
    // candidate.
    if (otherprivs !== 0n) {
      const nnewrights: number = pg_popcount64(otherprivs);
      if (nnewrights > nrights) {
        grantorId[0] = otherrole;
        grantOptions[0] = otherprivs;
        nrights = nnewrights;
      }
    }
  }
}

/**
 * get_role_oid - Given a role name, look up the role's OID.
 *
 * If missing_ok is false, throw an error if role name not found.  If
 * true, just return InvalidOid.
 */
export function get_role_oid(rolname: Ptr, missing_ok: boolean): Oid {
  let oid: Oid = 0;
  oid = GetSysCacheOid(AUTHNAME, 1, CStringGetDatum(rolname), 0, 0, 0);
  if (oid === 0 && !missing_ok) {
    throw ereport(21, $c, 5635, 'get_role_oid')(errcode(67137668), errmsg("role \"%s\" does not exist", rolname));
  }
  return oid;
}

/**
 * get_role_oid_or_public - As above, but return ACL_ID_PUBLIC if the
 *   role name is "public".
 */
export function get_role_oid_or_public(rolname: Ptr): Oid {
  if (strcmp(rolname, $("public")) === 0) {
    return ACL_ID_PUBLIC;
  }
  return get_role_oid(rolname, false);
}

/**
 * Given a RoleSpec node, return the OID it corresponds to.  If missing_ok is
 * true, return InvalidOid if the role does not exist.
 *
 * PUBLIC is always disallowed here.  Routines wanting to handle the PUBLIC
 * case must check the case separately.
 */
export function get_rolespec_oid(role: RoleSpec, missing_ok: boolean): Oid {
  let oid: Oid = 0;
  switch (role.roletype) {
    case ROLESPEC_CSTRING:
      oid = get_role_oid(role.rolename, missing_ok);
      break;
    case ROLESPEC_CURRENT_ROLE:
    case ROLESPEC_CURRENT_USER:
      oid = GetUserId();
      break;
    case ROLESPEC_SESSION_USER:
      oid = GetSessionUserId();
      break;
    case ROLESPEC_PUBLIC:
      throw ereport(21, $c, 5683, 'get_rolespec_oid')(errcode(67137668), errmsg("role \"%s\" does not exist", "public"));
      oid = InvalidOid; // make compiler happy
      break;
    default:
      throw elog(21, $c, 5690, 'get_rolespec_oid')("unexpected role type %d", role.roletype);
  }
  return oid;
}

/**
 * Given a RoleSpec node, return the pg_authid HeapTuple it corresponds to.
 * Caller must ReleaseSysCache when done with the result tuple.
 */
export function get_rolespec_tuple(role: RoleSpec): HeapTupleData {
  let tuple: HeapTupleData = null;
  switch (role.roletype) {
    case ROLESPEC_CSTRING:
      tuple = SearchSysCache1(AUTHNAME, CStringGetDatum(role.rolename));
      if (tuple === null) {
        throw ereport(21, $c, 5711, 'get_rolespec_tuple')(errcode(67137668), errmsg("role \"%s\" does not exist", role.rolename));
      }
      break;
    case ROLESPEC_CURRENT_ROLE:
    case ROLESPEC_CURRENT_USER:
      tuple = SearchSysCache1(AUTHOID, ObjectIdGetDatum(GetUserId()));
      if (tuple === null) {
        throw elog(21, $c, 5720, 'get_rolespec_tuple')("cache lookup failed for role %u", GetUserId());
      }
      break;
    case ROLESPEC_SESSION_USER:
      tuple = SearchSysCache1(AUTHOID, ObjectIdGetDatum(GetSessionUserId()));
      if (tuple === null) {
        throw elog(21, $c, 5726, 'get_rolespec_tuple')("cache lookup failed for role %u", GetSessionUserId());
      }
      break;
    case ROLESPEC_PUBLIC:
      throw ereport(21, $c, 5730, 'get_rolespec_tuple')(errcode(67137668), errmsg("role \"%s\" does not exist", "public"));
      tuple = null; // make compiler happy
      break;
    default:
      throw elog(21, $c, 5737, 'get_rolespec_tuple')("unexpected role type %d", role.roletype);
  }
  return tuple;
}

/** Given a RoleSpec, returns a palloc'ed copy of the corresponding role's name. */
export function get_rolespec_name(role: RoleSpec): Ptr {
  let tp: HeapTupleData = null;
  let authForm: FormData_pg_authid = null;
  let rolename: Ptr = null;
  tp = get_rolespec_tuple(role);
  authForm = FormData_pg_authid.of(GETSTRUCT(tp));
  rolename = pstrdup(authForm.rolname.data);
  ReleaseSysCache(tp);
  return rolename;
}

/**
 * Given a RoleSpec, throw an error if the name is reserved, using detail_msg,
 * if provided (which must be already translated).
 *
 * If node is NULL, no error is thrown.  If detail_msg is NULL then no detail
 * message is provided.
 */
export function check_rolespec_name(role: RoleSpec, detail_msg: Ptr): void {
  if (role === null) {
    return;
  }
  if (role.roletype !== ROLESPEC_CSTRING) {
    return;
  }
  if (IsReservedName(role.rolename)) {
    if (detail_msg) {
      throw ereport(21, $c, 5780, 'check_rolespec_name')(errcode(151818372), errmsg("role name \"%s\" is reserved", role.rolename), errdetail_internal("%s", detail_msg));
    } else {
      throw ereport(21, $c, 5786, 'check_rolespec_name')(errcode(151818372), errmsg("role name \"%s\" is reserved", role.rolename));
    }
  }
}
