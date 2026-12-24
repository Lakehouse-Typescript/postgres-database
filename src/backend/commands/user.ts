// user.c
//   Commands for manipulating roles (formerly called users).
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/commands/user.c
import { heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { aclcheck_error, has_bypassrls_privilege, has_createrole_privilege, object_ownercheck } from '../catalog/aclchk.ts';
import { GetNewOidWithIndex, IsReservedName } from '../catalog/catalog.ts';
import { CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate } from '../catalog/indexing.ts';
import { RunObjectDropHook, RunObjectPostAlterHook, RunObjectPostCreateHook, object_access_hook } from '../catalog/objectaccess.ts';
import { AlterSetting, DropSetting } from '../catalog/pg_db_role_setting.ts';
import { checkSharedDependencies, deleteSharedDependencyRecordsFor, shdepDropOwned, shdepLockAndCheckObject, shdepReassignOwned, updateAclDependencies } from '../catalog/pg_shdepend.ts';
import { DeleteSharedComments } from './comment.ts';
import { get_database_oid, have_createdb_privilege } from './dbcommands.ts';
import { defGetString, errorConflictingDefElem } from './define.ts';
import { DeleteSharedSecurityLabel } from './seclabel.ts';
import { encrypt_password, get_password_type, plain_crypt_verify } from '../libpq/crypt.ts';
import { lappend_oid, list_append_unique_oid, list_free, list_make1_impl } from '../nodes/list.ts';
import { parser_errposition } from '../parser/parse_node.ts';
import { LockSharedObject } from '../storage/lmgr/lmgr.ts';
import { check_can_set_role, check_rolespec_name, get_role_oid, get_rolespec_name, get_rolespec_oid, get_rolespec_tuple, has_admin_privs_of_role, has_privs_of_role, is_admin_of_role, is_member_of_role_nosuper, select_best_admin } from '../utils/adt/acl.ts';
import { parse_bool } from '../utils/adt/bool.ts';
import { namein } from '../utils/adt/name.ts';
import { timestamptz_in } from '../utils/adt/timestamp.ts';
import { SplitIdentifierString, cstring_to_text, text_to_cstring } from '../utils/adt/varlena.ts';
import { ReleaseCatCacheList } from '../utils/cache/catcache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCache3, SearchSysCacheExists, SearchSysCacheList, SysCacheGetAttr } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errdetail_internal, errdetail_log, errhint, errmsg, format_elog_string, pre_format_elog_string } from '../utils/error/elog.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall3Coll } from '../utils/fmgr/fmgr.ts';
import { IsBinaryUpgrade } from '../utils/init/globals.ts';
import { GetOuterUserId, GetSessionUserId, GetUserId, GetUserNameFromId, has_rolreplication } from '../utils/init/miscinit.ts';
import { set_GUC_check_errdetail_string } from '../utils/misc/guc.ts';
import { superuser, superuser_arg } from '../utils/misc/superuser.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { GETSTRUCT, heap_getattr } from '../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { STATUS_OK } from '../../include/c.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { FormData_pg_auth_members } from '../../include/catalog/pg_auth_members.ts';
import { Anum_pg_auth_members_admin_option, Anum_pg_auth_members_grantor, Anum_pg_auth_members_inherit_option, Anum_pg_auth_members_member, Anum_pg_auth_members_oid, Anum_pg_auth_members_roleid, Anum_pg_auth_members_set_option, AuthMemMemRoleIndexId, AuthMemOidIndexId, AuthMemRelationId, AuthMemRoleMemIndexId } from '../../include/catalog/pg_auth_members_d.ts';
import { FormData_pg_authid } from '../../include/catalog/pg_authid.ts';
import { Anum_pg_authid_oid, Anum_pg_authid_rolbypassrls, Anum_pg_authid_rolcanlogin, Anum_pg_authid_rolconnlimit, Anum_pg_authid_rolcreatedb, Anum_pg_authid_rolcreaterole, Anum_pg_authid_rolinherit, Anum_pg_authid_rolname, Anum_pg_authid_rolpassword, Anum_pg_authid_rolreplication, Anum_pg_authid_rolsuper, Anum_pg_authid_rolvaliduntil, AuthIdOidIndexId, AuthIdRelationId, BOOTSTRAP_SUPERUSERID, Natts_pg_authid, ROLE_PG_DATABASE_OWNER } from '../../include/catalog/pg_authid_d.ts';
import { DatabaseRelationId } from '../../include/catalog/pg_database_d.ts';
import { AUTHMEMROLEMEM, AUTHNAME, AUTHOID } from '../../include/catalog/syscache_ids.ts';
import { PASSWORD_TYPE_MD5, PASSWORD_TYPE_SCRAM_SHA_256 } from '../../include/libpq/crypt.ts';
import { T_List, T_OidList, T_RoleSpec } from '../../include/nodes/nodes.ts';
import { DROP_CASCADE, DROP_RESTRICT, OBJECT_DATABASE, ROLESPEC_CSTRING, ROLESPEC_CURRENT_ROLE, ROLESTMT_GROUP, ROLESTMT_ROLE, ROLESTMT_USER, RoleSpec } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_make_oid_cell, list_make_ptr_cell } from '../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessExclusiveLock, AccessShareLock, NoLock, RowExclusiveLock, ShareUpdateExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_NOT_OWNER } from '../../include/utils/acl.ts';
import { F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, asArr, elemAt, fieldBox, makeNode, newArray, numbers, padArray, typed } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetPointer, Int32GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { errno, strcmp, strpbrk } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { check_password_hook_type } from '../../include/commands/user.ts';
import type { AccessPriv, AlterRoleSetStmt, AlterRoleStmt, CreateRoleStmt, DefElem, DropBehavior, DropOwnedStmt, DropRoleStmt, GrantRoleStmt, ReassignOwnedStmt } from '../../include/nodes/parsenodes.ts';
import type { ForBothState, ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Boolean, Integer, String } from '../../include/nodes/value.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { CatCList } from '../../include/utils/catcache.ts';
import type { GucSource } from '../../include/utils/guc.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export const GRANT_ROLE_SPECIFIED_ADMIN = 1;
export const GRANT_ROLE_SPECIFIED_INHERIT = 2;
export const GRANT_ROLE_SPECIFIED_SET = 4;

/**
 * Removing a role grant - or the admin option on it - might recurse to
 * dependent grants. We use these values to reason about what would need to
 * be done in such cases.
 *
 * RRG_NOOP indicates a grant that would not need to be altered by the
 * operation.
 *
 * RRG_REMOVE_ADMIN_OPTION indicates a grant that would need to have
 * admin_option set to false by the operation.
 *
 * Similarly, RRG_REMOVE_INHERIT_OPTION and RRG_REMOVE_SET_OPTION indicate
 * grants that would need to have the corresponding options set to false.
 *
 * RRG_DELETE_GRANT indicates a grant that would need to be removed entirely
 * by the operation.
 */

export const RRG_NOOP: number = 0;
export const RRG_REMOVE_ADMIN_OPTION: number = 1;
export const RRG_REMOVE_INHERIT_OPTION: number = 2;
export const RRG_REMOVE_SET_OPTION: number = 3;
export const RRG_DELETE_GRANT: number = 4;

export type RevokeRoleGrantAction = number;

export class GrantRoleOptions extends Struct {
  specified: number = 0;
  admin$v: boolean = false;
  admin$p: Arr<boolean> = null;
  get admin(): boolean { const p = this.admin$p; return p === null ? this.admin$v : p[0]; }
  set admin(v: boolean) { const p = this.admin$p; if (p === null) this.admin$v = v; else p[0] = v; }
  get admin$(): Arr<boolean> { return (this.admin$p ??= fieldBox(this.admin$v, "bool")); }
  inherit$v: boolean = false;
  inherit$p: Arr<boolean> = null;
  get inherit(): boolean { const p = this.inherit$p; return p === null ? this.inherit$v : p[0]; }
  set inherit(v: boolean) { const p = this.inherit$p; if (p === null) this.inherit$v = v; else p[0] = v; }
  get inherit$(): Arr<boolean> { return (this.inherit$p ??= fieldBox(this.inherit$v, "bool")); }
  set$v: boolean = false;
  set$p: Arr<boolean> = null;
  get set(): boolean { const p = this.set$p; return p === null ? this.set$v : p[0]; }
  set set(v: boolean) { const p = this.set$p; if (p === null) this.set$v = v; else p[0] = v; }
  get set$(): Arr<boolean> { return (this.set$p ??= fieldBox(this.set$v, "bool")); }
  $copy(s: any): void { this.specified = s.specified; this.admin = s.admin; this.inherit = s.inherit; this.set = s.set; }
  $clear(): void { this.specified = 0; this.admin = false; this.inherit = false; this.set = false; }
  static at(p: GrantRoleOptions, i: number): GrantRoleOptions { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["specified", 0, "u32", 0], ["admin", 4, "bool", 0], ["inherit", 5, "bool", 0], ["set", 6, "bool", 0]];
}

/** For error reports. */
const $c = 'user.c';

// Removing a role grant - or the admin option on it - might recurse to
// dependent grants. We use these values to reason about what would need to
// be done in such cases.
//
// RRG_NOOP indicates a grant that would not need to be altered by the
// operation.
//
// RRG_REMOVE_ADMIN_OPTION indicates a grant that would need to have
// admin_option set to false by the operation.
//
// Similarly, RRG_REMOVE_INHERIT_OPTION and RRG_REMOVE_SET_OPTION indicate
// grants that would need to have the corresponding options set to false.
//
// RRG_DELETE_GRANT indicates a grant that would need to be removed entirely
// by the operation.
// Potentially set by pg_upgrade_support functions
export let binary_upgrade_next_pg_authid_oid: Oid = InvalidOid;
export function set_binary_upgrade_next_pg_authid_oid(v: Oid): Oid { return (binary_upgrade_next_pg_authid_oid = v); }

// GUC parameters
export let Password_encryption: number = PASSWORD_TYPE_SCRAM_SHA_256;
export function set_Password_encryption(v: number): number { return (Password_encryption = v); }

export let createrole_self_grant: Ptr = $("");
export function set_createrole_self_grant(v: Ptr): Ptr { return (createrole_self_grant = v); }

export let createrole_self_grant_enabled: boolean = false;
export function set_createrole_self_grant_enabled(v: boolean): boolean { return (createrole_self_grant_enabled = v); }

export const createrole_self_grant_options: GrantRoleOptions = new GrantRoleOptions();

// Hook to check passwords in CreateRole() and AlterRole()
export let check_password_hook: check_password_hook_type = null;
export function set_check_password_hook(v: check_password_hook_type): check_password_hook_type { return (check_password_hook = v); }

/** Check if current user has createrole privileges */
export function have_createrole_privilege(): boolean {
  return has_createrole_privilege(GetUserId());
}

/** CREATE ROLE */
export function CreateRole(pstate: ParseState, stmt: CreateRoleStmt): Oid {
  let pg_authid_rel: RelationData = null;
  let pg_authid_dsc: TupleDescData = null;
  let tuple: HeapTupleData = null;
  const currentUserId: Oid = GetUserId();
  let roleid: Oid = 0;
  let item: ListCell = null;
  let option: ListCell = null;
  let password: Ptr = null; // user password
  let issuper: boolean = false; // Make the user a superuser?
  let inherit: boolean = true; // Auto inherit privileges?
  let createrole: boolean = false; // Can this user create roles?
  let createdb: boolean = false; // Can the user create databases?
  let canlogin: boolean = false; // Can this user login?
  let isreplication: boolean = false; // Is this a replication role?
  let bypassrls: boolean = false; // Is this a row security enabled role?
  let connlimit: number = -1; // maximum connections allowed
  let addroleto: List = null; // roles to make this a member of
  let rolemembers: List = null; // roles to be members of this role
  let adminmembers: List = null; // roles to be admins of this role
  let validUntil: Ptr = null; // time the login is valid until
  let validUntil_datum: Datum = 0; // same, as timestamptz Datum
  let validUntil_null: boolean = false;
  let dpassword: DefElem = null;
  let dissuper: DefElem = null;
  let dinherit: DefElem = null;
  let dcreaterole: DefElem = null;
  let dcreatedb: DefElem = null;
  let dcanlogin: DefElem = null;
  let disreplication: DefElem = null;
  let dconnlimit: DefElem = null;
  let daddroleto: DefElem = null;
  let drolemembers: DefElem = null;
  let dadminmembers: DefElem = null;
  let dvalidUntil: DefElem = null;
  let dbypassRLS: DefElem = null;
  // Report error if name has \n or \r character.
  if (strpbrk(stmt.role, $("\n\r"))) {
    throw ereport(21, $c, 176, 'CreateRole')(errcode(50856066), errmsg("role name \"%s\" contains a newline or carriage return character", stmt.role));
  }
  // The defaults can vary depending on the original statement type
  switch (stmt.stmt_type) {
    case ROLESTMT_ROLE:
      break;
    case ROLESTMT_USER:
      canlogin = true;
      // may eventually want inherit to default to false here
      break;
    case ROLESTMT_GROUP:
      break;
  }
  // Extract options from the statement node tree
  for (let option__state = { l: stmt.options, i: 0 } as ForEachState; option__state.l !== null && option__state.i < option__state.l.length ? (option = ListCell.at(option__state.l.elements, option__state.i), 1) : (option = null, 0); option__state.i++) {
    const defel: DefElem = option.ptr_value;
    if (strcmp(defel.defname, $("password")) === 0) {
      if (dpassword) {
        errorConflictingDefElem(defel, pstate);
      }
      dpassword = defel;
    } else if (strcmp(defel.defname, $("sysid")) === 0) {
      ereport(18, $c, 206, 'CreateRole')?.(errmsg("SYSID can no longer be specified"));
    } else if (strcmp(defel.defname, $("superuser")) === 0) {
      if (dissuper) {
        errorConflictingDefElem(defel, pstate);
      }
      dissuper = defel;
    } else if (strcmp(defel.defname, $("inherit")) === 0) {
      if (dinherit) {
        errorConflictingDefElem(defel, pstate);
      }
      dinherit = defel;
    } else if (strcmp(defel.defname, $("createrole")) === 0) {
      if (dcreaterole) {
        errorConflictingDefElem(defel, pstate);
      }
      dcreaterole = defel;
    } else if (strcmp(defel.defname, $("createdb")) === 0) {
      if (dcreatedb) {
        errorConflictingDefElem(defel, pstate);
      }
      dcreatedb = defel;
    } else if (strcmp(defel.defname, $("canlogin")) === 0) {
      if (dcanlogin) {
        errorConflictingDefElem(defel, pstate);
      }
      dcanlogin = defel;
    } else if (strcmp(defel.defname, $("isreplication")) === 0) {
      if (disreplication) {
        errorConflictingDefElem(defel, pstate);
      }
      disreplication = defel;
    } else if (strcmp(defel.defname, $("connectionlimit")) === 0) {
      if (dconnlimit) {
        errorConflictingDefElem(defel, pstate);
      }
      dconnlimit = defel;
    } else if (strcmp(defel.defname, $("addroleto")) === 0) {
      if (daddroleto) {
        errorConflictingDefElem(defel, pstate);
      }
      daddroleto = defel;
    } else if (strcmp(defel.defname, $("rolemembers")) === 0) {
      if (drolemembers) {
        errorConflictingDefElem(defel, pstate);
      }
      drolemembers = defel;
    } else if (strcmp(defel.defname, $("adminmembers")) === 0) {
      if (dadminmembers) {
        errorConflictingDefElem(defel, pstate);
      }
      dadminmembers = defel;
    } else if (strcmp(defel.defname, $("validUntil")) === 0) {
      if (dvalidUntil) {
        errorConflictingDefElem(defel, pstate);
      }
      dvalidUntil = defel;
    } else if (strcmp(defel.defname, $("bypassrls")) === 0) {
      if (dbypassRLS) {
        errorConflictingDefElem(defel, pstate);
      }
      dbypassRLS = defel;
    } else {
      throw elog(21, $c, 282, 'CreateRole')("option \"%s\" not recognized", defel.defname);
    }
  }
  if (dpassword !== null && dpassword.arg !== null) {
    password = (dpassword.arg as any as String).sval;
  }
  if (dissuper) {
    issuper = (dissuper.arg as any as Boolean).boolval;
  }
  if (dinherit) {
    inherit = (dinherit.arg as any as Boolean).boolval;
  }
  if (dcreaterole) {
    createrole = (dcreaterole.arg as any as Boolean).boolval;
  }
  if (dcreatedb) {
    createdb = (dcreatedb.arg as any as Boolean).boolval;
  }
  if (dcanlogin) {
    canlogin = (dcanlogin.arg as any as Boolean).boolval;
  }
  if (disreplication) {
    isreplication = (disreplication.arg as any as Boolean).boolval;
  }
  if (dconnlimit) {
    connlimit = (dconnlimit.arg as any as Integer).ival;
    if (connlimit < -1) {
      throw ereport(21, $c, 304, 'CreateRole')(errcode(50856066), errmsg("invalid connection limit: %d", connlimit));
    }
  }
  if (daddroleto) {
    addroleto = daddroleto.arg as any as List;
  }
  if (drolemembers) {
    rolemembers = drolemembers.arg as any as List;
  }
  if (dadminmembers) {
    adminmembers = dadminmembers.arg as any as List;
  }
  if (dvalidUntil) {
    validUntil = (dvalidUntil.arg as any as String).sval;
  }
  if (dbypassRLS) {
    bypassrls = (dbypassRLS.arg as any as Boolean).boolval;
  }
  // Check some permissions first
  if (!superuser_arg(currentUserId)) {
    if (!has_createrole_privilege(currentUserId)) {
      throw ereport(21, $c, 323, 'CreateRole')(errcode(16797828), errmsg("permission denied to create role"), errdetail("Only roles with the %s attribute may create roles.", "CREATEROLE"));
    }
    if (issuper) {
      throw ereport(21, $c, 329, 'CreateRole')(errcode(16797828), errmsg("permission denied to create role"), errdetail("Only roles with the %s attribute may create roles with the %s attribute.", "SUPERUSER", "SUPERUSER"));
    }
    if (createdb && !have_createdb_privilege()) {
      throw ereport(21, $c, 335, 'CreateRole')(errcode(16797828), errmsg("permission denied to create role"), errdetail("Only roles with the %s attribute may create roles with the %s attribute.", "CREATEDB", "CREATEDB"));
    }
    if (isreplication && !has_rolreplication(currentUserId)) {
      throw ereport(21, $c, 341, 'CreateRole')(errcode(16797828), errmsg("permission denied to create role"), errdetail("Only roles with the %s attribute may create roles with the %s attribute.", "REPLICATION", "REPLICATION"));
    }
    if (bypassrls && !has_bypassrls_privilege(currentUserId)) {
      throw ereport(21, $c, 347, 'CreateRole')(errcode(16797828), errmsg("permission denied to create role"), errdetail("Only roles with the %s attribute may create roles with the %s attribute.", "BYPASSRLS", "BYPASSRLS"));
    }
  }
  // Check that the user is not trying to create a role in the reserved
  // "pg_" namespace.
  if (IsReservedName(stmt.role)) {
    throw ereport(21, $c, 359, 'CreateRole')(errcode(151818372), errmsg("role name \"%s\" is reserved", stmt.role), errdetail("Role names starting with \"pg_\" are reserved."));
  }
  // If built with appropriate switch, whine when regression-testing
  // conventions for role names are violated.
  // Check the pg_authid relation to be certain the role doesn't already
  // exist.
  pg_authid_rel = table_open(AuthIdRelationId, RowExclusiveLock);
  pg_authid_dsc = pg_authid_rel.rd_att;
  if (get_role_oid(stmt.role, true) !== 0) {
    throw ereport(21, $c, 382, 'CreateRole')(errcode(290948), errmsg("role \"%s\" already exists", stmt.role));
  }
  // Convert validuntil to internal form
  if (validUntil) {
    validUntil_datum = DirectFunctionCall3Coll(timestamptz_in, 0, CStringGetDatum(validUntil), ObjectIdGetDatum(0), Int32GetDatum(-1));
    validUntil_null = false;
  } else {
    validUntil_datum = 0;
    validUntil_null = true;
  }
  // Call the password checking hook if there is one defined
  if (check_password_hook !== null && password !== null) {
    check_password_hook(stmt.role, password, get_password_type(password), validUntil_datum, validUntil_null);
  }
  const new_record = padArray(newArray<Datum>(12, 0), [0]);
  // Build a tuple to insert
  new_record[Anum_pg_authid_rolname - 1] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(stmt.role));
  new_record[Anum_pg_authid_rolsuper - 1] = BoolGetDatum(issuper);
  new_record[Anum_pg_authid_rolinherit - 1] = BoolGetDatum(inherit);
  new_record[Anum_pg_authid_rolcreaterole - 1] = BoolGetDatum(createrole);
  new_record[Anum_pg_authid_rolcreatedb - 1] = BoolGetDatum(createdb);
  new_record[Anum_pg_authid_rolcanlogin - 1] = BoolGetDatum(canlogin);
  new_record[Anum_pg_authid_rolreplication - 1] = BoolGetDatum(isreplication);
  new_record[Anum_pg_authid_rolconnlimit - 1] = Int32GetDatum(connlimit);
  const new_record_nulls = padArray(newArray(12, false), [false]);
  if (password) {
    let shadow_pass: Ptr = null;
    const logdetail = [null] as Arr<Ptr>;
    // Don't allow an empty password. Libpq treats an empty password the
    // same as no password at all, and won't even try to authenticate. But
    // other clients might, so allowing it would be confusing. By clearing
    // the password when an empty string is specified, the account is
    // consistently locked for all clients.
    //
    // Note that this only covers passwords stored in the database itself.
    // There are also checks in the authentication code, to forbid an
    // empty password from being used with authentication methods that
    // fetch the password from an external system, like LDAP or PAM.
    if (password.$m.i8[password.$o] === 0 /* \x0 */ || plain_crypt_verify(stmt.role, password, $(""), logdetail) === STATUS_OK) {
      ereport(18, $c, 445, 'CreateRole')?.(errmsg("empty string is not a valid password, clearing password"));
      new_record_nulls[Anum_pg_authid_rolpassword - 1] = true;
    } else {
      // Encrypt the password to the requested format.
      shadow_pass = encrypt_password(Password_encryption >>> 0, stmt.role, password);
      new_record[Anum_pg_authid_rolpassword - 1] = cstring_to_text(shadow_pass) ?? 0;
    }
  } else {
    new_record_nulls[Anum_pg_authid_rolpassword - 1] = true;
  }
  new_record[Anum_pg_authid_rolvaliduntil - 1] = validUntil_datum;
  new_record_nulls[Anum_pg_authid_rolvaliduntil - 1] = validUntil_null;
  new_record[Anum_pg_authid_rolbypassrls - 1] = BoolGetDatum(bypassrls);
  // pg_largeobject_metadata contains pg_authid.oid's, so we use the
  // binary-upgrade override.
  if (IsBinaryUpgrade) {
    if (binary_upgrade_next_pg_authid_oid === 0) {
      throw ereport(21, $c, 473, 'CreateRole')(errcode(50856066), errmsg("pg_authid OID value not set when in binary upgrade mode"));
    }
    roleid = binary_upgrade_next_pg_authid_oid;
    binary_upgrade_next_pg_authid_oid = InvalidOid;
  } else {
    roleid = GetNewOidWithIndex(pg_authid_rel, AuthIdOidIndexId, Anum_pg_authid_oid);
  }
  new_record[Anum_pg_authid_oid - 1] = ObjectIdGetDatum(roleid);
  tuple = heap_form_tuple(pg_authid_dsc, new_record, new_record_nulls);
  // Insert new record in the pg_authid table
  CatalogTupleInsert(pg_authid_rel, tuple);
  // Advance command counter so we can see new record; else tests in
  // AddRoleMems may fail.
  if (addroleto !== null || adminmembers !== null || rolemembers !== null) {
    CommandCounterIncrement();
  }
  const popt = new GrantRoleOptions();
  // Default grant.
  InitGrantRoleOptions(popt);
  // Add the new role to the specified existing roles.
  if (addroleto) {
    const thisrole: RoleSpec = makeNode(RoleSpec, T_RoleSpec);
    const thisrole_list: List = list_make1_impl(T_List, list_make_ptr_cell(thisrole));
    const thisrole_oidlist: List = list_make1_impl(T_OidList, list_make_oid_cell(roleid));
    thisrole.roletype = ROLESPEC_CSTRING;
    thisrole.rolename = stmt.role;
    thisrole.location = -1;
    for (let item__state = { l: addroleto, i: 0 } as ForEachState; item__state.l !== null && item__state.i < item__state.l.length ? (item = ListCell.at(item__state.l.elements, item__state.i), 1) : (item = null, 0); item__state.i++) {
      const oldrole: RoleSpec = item.ptr_value;
      const oldroletup: HeapTupleData = get_rolespec_tuple(oldrole);
      const oldroleform: FormData_pg_authid = FormData_pg_authid.of(GETSTRUCT(oldroletup));
      const oldroleid: Oid = oldroleform.oid;
      const oldrolename: Ptr = oldroleform.rolname.data;
      // can only add this role to roles for which you have rights
      check_role_membership_authorization(currentUserId, oldroleid, true);
      AddRoleMems(currentUserId, oldrolename, oldroleid, thisrole_list, thisrole_oidlist, InvalidOid, popt);
      ReleaseSysCache(oldroletup);
    }
  }
  // If the current user isn't a superuser, make them an admin of the new
  // role so that they can administer the new object they just created.
  // Superusers will be able to do that anyway.
  //
  // The grantor of record for this implicit grant is the bootstrap
  // superuser, which means that the CREATEROLE user cannot revoke the
  // grant. They can however grant the created role back to themselves with
  // different options, since they enjoy ADMIN OPTION on it.
  if (!superuser()) {
    const current_role: RoleSpec = makeNode(RoleSpec, T_RoleSpec);
    let memberSpecs: List = null;
    const memberIds: List = list_make1_impl(T_OidList, list_make_oid_cell(currentUserId));
    current_role.roletype = ROLESPEC_CURRENT_ROLE;
    current_role.location = -1;
    memberSpecs = list_make1_impl(T_List, list_make_ptr_cell(current_role));
    const poptself = new GrantRoleOptions();
    poptself.specified = GRANT_ROLE_SPECIFIED_ADMIN | GRANT_ROLE_SPECIFIED_INHERIT | GRANT_ROLE_SPECIFIED_SET;
    poptself.admin = true;
    poptself.inherit = false;
    poptself.set = false;
    AddRoleMems(BOOTSTRAP_SUPERUSERID, stmt.role, roleid, memberSpecs, memberIds, BOOTSTRAP_SUPERUSERID, poptself);
    // We must make the implicit grant visible to the code below, else the
    // additional grants will fail.
    CommandCounterIncrement();
    // Because of the implicit grant above, a CREATEROLE user who creates
    // a role has the ability to grant that role back to themselves with
    // the INHERIT or SET options, if they wish to inherit the role's
    // privileges or be able to SET ROLE to it. The createrole_self_grant
    // GUC can be used to make this happen automatically. This has no
    // security implications since the same user is able to make the same
    // grant using an explicit GRANT statement; it's just convenient.
    if (createrole_self_grant_enabled) {
      AddRoleMems(currentUserId, stmt.role, roleid, memberSpecs, memberIds, currentUserId, createrole_self_grant_options);
    }
  }
  // Add the specified members to this new role. adminmembers get the admin
  // option, rolemembers don't.
  //
  // NB: No permissions check is required here. If you have enough rights to
  // create a role, you can add any members you like.
  AddRoleMems(currentUserId, stmt.role, roleid, rolemembers, roleSpecsToIds(rolemembers), InvalidOid, popt);
  popt.specified = (popt.specified | GRANT_ROLE_SPECIFIED_ADMIN) >>> 0;
  popt.admin = true;
  AddRoleMems(currentUserId, stmt.role, roleid, adminmembers, roleSpecsToIds(adminmembers), InvalidOid, popt);
  // Post creation hook for new role
  if (object_access_hook) {
    RunObjectPostCreateHook(1260, roleid, 0, false);
  }
  // Close pg_authid, but keep lock till commit.
  table_close(pg_authid_rel, NoLock);
  return roleid;
}

/**
 * ALTER ROLE
 *
 * Note: the rolemembers option accepted here is intended to support the
 * backwards-compatible ALTER GROUP syntax.  Although it will work to say
 * "ALTER ROLE role ROLE rolenames", we don't document it.
 */
export function AlterRole(pstate: ParseState, stmt: AlterRoleStmt): Oid {
  let pg_authid_rel: RelationData = null;
  let pg_authid_dsc: TupleDescData = null;
  let tuple: HeapTupleData = null;
  let new_tuple: HeapTupleData = null;
  let authform: FormData_pg_authid = null;
  let option: ListCell = null;
  let rolename: Ptr = null;
  let password: Ptr = null; // user password
  let connlimit: number = -1; // maximum connections allowed
  let validUntil: Ptr = null; // time the login is valid until
  let validUntil_datum: Datum = 0; // same, as timestamptz Datum
  const validUntil_null = [false];
  let dpassword: DefElem = null;
  let dissuper: DefElem = null;
  let dinherit: DefElem = null;
  let dcreaterole: DefElem = null;
  let dcreatedb: DefElem = null;
  let dcanlogin: DefElem = null;
  let disreplication: DefElem = null;
  let dconnlimit: DefElem = null;
  let drolemembers: DefElem = null;
  let dvalidUntil: DefElem = null;
  let dbypassRLS: DefElem = null;
  let roleid: Oid = 0;
  const currentUserId: Oid = GetUserId();
  check_rolespec_name(stmt.role, $("Cannot alter reserved roles."));
  // Extract options from the statement node tree
  for (let option__state = { l: stmt.options, i: 0 } as ForEachState; option__state.l !== null && option__state.i < option__state.l.length ? (option = ListCell.at(option__state.l.elements, option__state.i), 1) : (option = null, 0); option__state.i++) {
    const defel: DefElem = option.ptr_value;
    if (strcmp(defel.defname, $("password")) === 0) {
      if (dpassword) {
        errorConflictingDefElem(defel, pstate);
      }
      dpassword = defel;
    } else if (strcmp(defel.defname, $("superuser")) === 0) {
      if (dissuper) {
        errorConflictingDefElem(defel, pstate);
      }
      dissuper = defel;
    } else if (strcmp(defel.defname, $("inherit")) === 0) {
      if (dinherit) {
        errorConflictingDefElem(defel, pstate);
      }
      dinherit = defel;
    } else if (strcmp(defel.defname, $("createrole")) === 0) {
      if (dcreaterole) {
        errorConflictingDefElem(defel, pstate);
      }
      dcreaterole = defel;
    } else if (strcmp(defel.defname, $("createdb")) === 0) {
      if (dcreatedb) {
        errorConflictingDefElem(defel, pstate);
      }
      dcreatedb = defel;
    } else if (strcmp(defel.defname, $("canlogin")) === 0) {
      if (dcanlogin) {
        errorConflictingDefElem(defel, pstate);
      }
      dcanlogin = defel;
    } else if (strcmp(defel.defname, $("isreplication")) === 0) {
      if (disreplication) {
        errorConflictingDefElem(defel, pstate);
      }
      disreplication = defel;
    } else if (strcmp(defel.defname, $("connectionlimit")) === 0) {
      if (dconnlimit) {
        errorConflictingDefElem(defel, pstate);
      }
      dconnlimit = defel;
    } else if (strcmp(defel.defname, $("rolemembers")) === 0 && stmt.action !== 0) {
      if (drolemembers) {
        errorConflictingDefElem(defel, pstate);
      }
      drolemembers = defel;
    } else if (strcmp(defel.defname, $("validUntil")) === 0) {
      if (dvalidUntil) {
        errorConflictingDefElem(defel, pstate);
      }
      dvalidUntil = defel;
    } else if (strcmp(defel.defname, $("bypassrls")) === 0) {
      if (dbypassRLS) {
        errorConflictingDefElem(defel, pstate);
      }
      dbypassRLS = defel;
    } else {
      throw elog(21, $c, 734, 'AlterRole')("option \"%s\" not recognized", defel.defname);
    }
  }
  if (dpassword !== null && dpassword.arg !== null) {
    password = (dpassword.arg as any as String).sval;
  }
  if (dconnlimit) {
    connlimit = (dconnlimit.arg as any as Integer).ival;
    if (connlimit < -1) {
      throw ereport(21, $c, 744, 'AlterRole')(errcode(50856066), errmsg("invalid connection limit: %d", connlimit));
    }
  }
  if (dvalidUntil) {
    validUntil = (dvalidUntil.arg as any as String).sval;
  }
  // Scan the pg_authid relation to be certain the user exists.
  pg_authid_rel = table_open(AuthIdRelationId, RowExclusiveLock);
  pg_authid_dsc = pg_authid_rel.rd_att;
  tuple = get_rolespec_tuple(stmt.role);
  authform = FormData_pg_authid.of(GETSTRUCT(tuple));
  rolename = pstrdup(authform.rolname.data);
  roleid = authform.oid;
  // To mess with a superuser in any way you gotta be superuser.
  if (!superuser() && authform.rolsuper) {
    throw ereport(21, $c, 764, 'AlterRole')(errcode(16797828), errmsg("permission denied to alter role"), errdetail("Only roles with the %s attribute may alter roles with the %s attribute.", "SUPERUSER", "SUPERUSER"));
  }
  if (!superuser() && dissuper !== null) {
    throw ereport(21, $c, 770, 'AlterRole')(errcode(16797828), errmsg("permission denied to alter role"), errdetail("Only roles with the %s attribute may change the %s attribute.", "SUPERUSER", "SUPERUSER"));
  }
  // Most changes to a role require that you both have CREATEROLE privileges
  // and also ADMIN OPTION on the role.
  if (!have_createrole_privilege() || !is_admin_of_role(GetUserId(), roleid)) {
    // things an unprivileged user certainly can't do
    if (dinherit !== null || dcreaterole !== null || dcreatedb !== null || dcanlogin !== null || dconnlimit !== null || dvalidUntil !== null || disreplication !== null || dbypassRLS !== null) {
      throw ereport(21, $c, 786, 'AlterRole')(errcode(16797828), errmsg("permission denied to alter role"), errdetail("Only roles with the %s attribute and the %s option on role \"%s\" may alter this role.", "CREATEROLE", "ADMIN", rolename));
    }
    // an unprivileged user can change their own password
    if (dpassword !== null && roleid !== currentUserId) {
      throw ereport(21, $c, 794, 'AlterRole')(errcode(16797828), errmsg("permission denied to alter role"), errdetail("To change another role's password, the current user must have the %s attribute and the %s option on the role.", "CREATEROLE", "ADMIN"));
    }
  } else if (!superuser()) {
    // Even if you have both CREATEROLE and ADMIN OPTION on a role, you
    // can only change the CREATEDB, REPLICATION, or BYPASSRLS attributes
    // if they are set for your own role (or you are the superuser).
    if (dcreatedb !== null && !have_createdb_privilege()) {
      throw ereport(21, $c, 808, 'AlterRole')(errcode(16797828), errmsg("permission denied to alter role"), errdetail("Only roles with the %s attribute may change the %s attribute.", "CREATEDB", "CREATEDB"));
    }
    if (disreplication !== null && !has_rolreplication(currentUserId)) {
      throw ereport(21, $c, 814, 'AlterRole')(errcode(16797828), errmsg("permission denied to alter role"), errdetail("Only roles with the %s attribute may change the %s attribute.", "REPLICATION", "REPLICATION"));
    }
    if (dbypassRLS !== null && !has_bypassrls_privilege(currentUserId)) {
      throw ereport(21, $c, 820, 'AlterRole')(errcode(16797828), errmsg("permission denied to alter role"), errdetail("Only roles with the %s attribute may change the %s attribute.", "BYPASSRLS", "BYPASSRLS"));
    }
  }
  // To add or drop members, you need ADMIN OPTION.
  if (drolemembers !== null && !has_admin_privs_of_role(currentUserId, roleid)) {
    throw ereport(21, $c, 829, 'AlterRole')(errcode(16797828), errmsg("permission denied to alter role"), errdetail("Only roles with the %s option on role \"%s\" may add or drop members.", "ADMIN", rolename));
  }
  // Convert validuntil to internal form
  if (dvalidUntil) {
    validUntil_datum = DirectFunctionCall3Coll(timestamptz_in, 0, CStringGetDatum(validUntil), ObjectIdGetDatum(0), Int32GetDatum(-1));
    validUntil_null[0] = false;
  } else {
    // fetch existing setting in case hook needs it
    validUntil_datum = SysCacheGetAttr(AUTHNAME, tuple, Anum_pg_authid_rolvaliduntil, validUntil_null);
  }
  // Call the password checking hook if there is one defined
  if (check_password_hook !== null && password !== null) {
    check_password_hook(rolename, password, get_password_type(password), validUntil_datum, validUntil_null[0]);
  }
  const new_record_repl = padArray(newArray(12, false), [false]);
  const new_record = padArray(newArray<Datum>(12, 0), [0]);
  // Build an updated tuple, perusing the information just obtained
  // issuper/createrole/etc
  if (dissuper) {
    const should_be_super: boolean = (dissuper.arg as any as Boolean).boolval;
    if (!should_be_super && roleid === BOOTSTRAP_SUPERUSERID) {
      throw ereport(21, $c, 874, 'AlterRole')(errcode(1088), errmsg("permission denied to alter role"), errdetail("The bootstrap superuser must have the %s attribute.", "SUPERUSER"));
    }
    new_record[Anum_pg_authid_rolsuper - 1] = BoolGetDatum(should_be_super);
    new_record_repl[Anum_pg_authid_rolsuper - 1] = true;
  }
  if (dinherit) {
    new_record[Anum_pg_authid_rolinherit - 1] = BoolGetDatum((dinherit.arg as any as Boolean).boolval);
    new_record_repl[Anum_pg_authid_rolinherit - 1] = true;
  }
  if (dcreaterole) {
    new_record[Anum_pg_authid_rolcreaterole - 1] = BoolGetDatum((dcreaterole.arg as any as Boolean).boolval);
    new_record_repl[Anum_pg_authid_rolcreaterole - 1] = true;
  }
  if (dcreatedb) {
    new_record[Anum_pg_authid_rolcreatedb - 1] = BoolGetDatum((dcreatedb.arg as any as Boolean).boolval);
    new_record_repl[Anum_pg_authid_rolcreatedb - 1] = true;
  }
  if (dcanlogin) {
    new_record[Anum_pg_authid_rolcanlogin - 1] = BoolGetDatum((dcanlogin.arg as any as Boolean).boolval);
    new_record_repl[Anum_pg_authid_rolcanlogin - 1] = true;
  }
  if (disreplication) {
    new_record[Anum_pg_authid_rolreplication - 1] = BoolGetDatum((disreplication.arg as any as Boolean).boolval);
    new_record_repl[Anum_pg_authid_rolreplication - 1] = true;
  }
  if (dconnlimit) {
    new_record[Anum_pg_authid_rolconnlimit - 1] = Int32GetDatum(connlimit);
    new_record_repl[Anum_pg_authid_rolconnlimit - 1] = true;
  }
  const new_record_nulls = padArray(newArray(12, false), [false]);
  // password
  if (password) {
    let shadow_pass: Ptr = null;
    const logdetail = [null] as Arr<Ptr>;
    // Like in CREATE USER, don't allow an empty password.
    if (password.$m.i8[password.$o] === 0 /* \x0 */ || plain_crypt_verify(rolename, password, $(""), logdetail) === STATUS_OK) {
      ereport(18, $c, 930, 'AlterRole')?.(errmsg("empty string is not a valid password, clearing password"));
      new_record_nulls[Anum_pg_authid_rolpassword - 1] = true;
    } else {
      // Encrypt the password to the requested format.
      shadow_pass = encrypt_password(Password_encryption >>> 0, rolename, password);
      new_record[Anum_pg_authid_rolpassword - 1] = cstring_to_text(shadow_pass) ?? 0;
    }
    new_record_repl[Anum_pg_authid_rolpassword - 1] = true;
  }
  // unset password
  if (dpassword !== null && dpassword.arg === null) {
    new_record_repl[Anum_pg_authid_rolpassword - 1] = true;
    new_record_nulls[Anum_pg_authid_rolpassword - 1] = true;
  }
  // valid until
  new_record[Anum_pg_authid_rolvaliduntil - 1] = validUntil_datum;
  new_record_nulls[Anum_pg_authid_rolvaliduntil - 1] = validUntil_null[0];
  new_record_repl[Anum_pg_authid_rolvaliduntil - 1] = true;
  if (dbypassRLS) {
    new_record[Anum_pg_authid_rolbypassrls - 1] = BoolGetDatum((dbypassRLS.arg as any as Boolean).boolval);
    new_record_repl[Anum_pg_authid_rolbypassrls - 1] = true;
  }
  new_tuple = heap_modify_tuple(tuple, pg_authid_dsc, new_record, new_record_nulls, new_record_repl);
  CatalogTupleUpdate(pg_authid_rel, tuple.t_self, new_tuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(1260, roleid, 0, 0, false);
  }
  ReleaseSysCache(tuple);
  heap_freetuple(new_tuple);
  const popt = new GrantRoleOptions();
  InitGrantRoleOptions(popt);
  // Advance command counter so we can see new record; else tests in
  // AddRoleMems may fail.
  if (drolemembers) {
    const rolemembers: List = drolemembers.arg as any as List;
    CommandCounterIncrement();
    if (stmt.action === 1) {
      // add members to role
      AddRoleMems(currentUserId, rolename, roleid, rolemembers, roleSpecsToIds(rolemembers), InvalidOid, popt);
    } else if (stmt.action === -1) {
      // drop members from role
      DelRoleMems(currentUserId, rolename, roleid, rolemembers, roleSpecsToIds(rolemembers), InvalidOid, popt, DROP_RESTRICT);
    }
  }
  // Close pg_authid, but keep lock till commit.
  table_close(pg_authid_rel, NoLock);
  return roleid;
}

/** ALTER ROLE ... SET */
export function AlterRoleSet(stmt: AlterRoleSetStmt): Oid {
  let roletuple: HeapTupleData = null;
  let roleform: FormData_pg_authid = null;
  let databaseid: Oid = InvalidOid;
  let roleid: Oid = InvalidOid;
  if (stmt.role) {
    check_rolespec_name(stmt.role, $("Cannot alter reserved roles."));
    roletuple = get_rolespec_tuple(stmt.role);
    roleform = FormData_pg_authid.of(GETSTRUCT(roletuple));
    roleid = roleform.oid;
    // Obtain a lock on the role and make sure it didn't go away in the
    // meantime.
    shdepLockAndCheckObject(AuthIdRelationId, roleid);
    // To mess with a superuser you gotta be superuser; otherwise you need
    // CREATEROLE plus admin option on the target role; unless you're just
    // trying to change your own settings
    if (roleform.rolsuper) {
      if (!superuser()) {
        throw ereport(21, $c, 1037, 'AlterRoleSet')(errcode(16797828), errmsg("permission denied to alter role"), errdetail("Only roles with the %s attribute may alter roles with the %s attribute.", "SUPERUSER", "SUPERUSER"));
      }
    } else {
      if ((!have_createrole_privilege() || !is_admin_of_role(GetUserId(), roleid)) && roleid !== GetUserId()) {
        throw ereport(21, $c, 1048, 'AlterRoleSet')(errcode(16797828), errmsg("permission denied to alter role"), errdetail("Only roles with the %s attribute and the %s option on role \"%s\" may alter this role.", "CREATEROLE", "ADMIN", roleform.rolname.data));
      }
    }
    ReleaseSysCache(roletuple);
  }
  // look up and lock the database, if specified
  if (stmt.database !== null) {
    databaseid = get_database_oid(stmt.database, false);
    shdepLockAndCheckObject(DatabaseRelationId, databaseid);
    if (stmt.role === null) {
      // If no role is specified, then this is effectively the same as
      // ALTER DATABASE ... SET, so use the same permission check.
      if (!object_ownercheck(DatabaseRelationId, databaseid, GetUserId())) {
        aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_DATABASE, stmt.database);
      }
    }
  }
  if (stmt.role === null && stmt.database === null) {
    // Must be superuser to alter settings globally.
    if (!superuser()) {
      throw ereport(21, $c, 1080, 'AlterRoleSet')(errcode(16797828), errmsg("permission denied to alter setting"), errdetail("Only roles with the %s attribute may alter settings globally.", "SUPERUSER"));
    }
  }
  AlterSetting(databaseid, roleid, stmt.setstmt);
  return roleid;
}

/** DROP ROLE */
export function DropRole(stmt: DropRoleStmt): void {
  let pg_authid_rel: RelationData = null;
  let pg_auth_members_rel: RelationData = null;
  let item: ListCell = null;
  let role_oids: List = null;
  if (!have_createrole_privilege()) {
    throw ereport(21, $c, 1105, 'DropRole')(errcode(16797828), errmsg("permission denied to drop role"), errdetail("Only roles with the %s attribute and the %s option on the target roles may drop roles.", "CREATEROLE", "ADMIN"));
  }
  // Scan the pg_authid relation to find the Oid of the role(s) to be
  // deleted and perform preliminary permissions and sanity checks.
  pg_authid_rel = table_open(AuthIdRelationId, RowExclusiveLock);
  pg_auth_members_rel = table_open(AuthMemRelationId, RowExclusiveLock);
  for (let item__state = { l: stmt.roles, i: 0 } as ForEachState; item__state.l !== null && item__state.i < item__state.l.length ? (item = ListCell.at(item__state.l.elements, item__state.i), 1) : (item = null, 0); item__state.i++) {
    const rolspec: RoleSpec = item.ptr_value;
    let role: Ptr = null;
    let tuple: HeapTupleData = null;
    let tmp_tuple: HeapTupleData = null;
    let roleform: FormData_pg_authid = null;
    let sscan: SysScanDescData = null;
    let roleid: Oid = 0;
    if (rolspec.roletype !== ROLESPEC_CSTRING) {
      throw ereport(21, $c, 1130, 'DropRole')(errcode(50856066), errmsg("cannot use special role specifier in DROP ROLE"));
    }
    role = rolspec.rolename;
    tuple = SearchSysCache1(AUTHNAME, role ?? 0);
    if (tuple === null) {
      if (!stmt.missing_ok) {
        throw ereport(21, $c, 1140, 'DropRole')(errcode(67137668), errmsg("role \"%s\" does not exist", role));
      } else {
        ereport(18, $c, 1146, 'DropRole')?.(errmsg("role \"%s\" does not exist, skipping", role));
      }
      continue;
    }
    roleform = FormData_pg_authid.of(GETSTRUCT(tuple));
    roleid = roleform.oid;
    if (roleid === GetUserId()) {
      throw ereport(21, $c, 1158, 'DropRole')(errcode(100663621), errmsg("current user cannot be dropped"));
    }
    if (roleid === GetOuterUserId()) {
      throw ereport(21, $c, 1162, 'DropRole')(errcode(100663621), errmsg("current user cannot be dropped"));
    }
    if (roleid === GetSessionUserId()) {
      throw ereport(21, $c, 1166, 'DropRole')(errcode(100663621), errmsg("session user cannot be dropped"));
    }
    // For safety's sake, we allow createrole holders to drop ordinary
    // roles but not superuser roles, and only if they also have ADMIN
    // OPTION.
    if (roleform.rolsuper && !superuser()) {
      throw ereport(21, $c, 1176, 'DropRole')(errcode(16797828), errmsg("permission denied to drop role"), errdetail("Only roles with the %s attribute may drop roles with the %s attribute.", "SUPERUSER", "SUPERUSER"));
    }
    if (!is_admin_of_role(GetUserId(), roleid)) {
      throw ereport(21, $c, 1182, 'DropRole')(errcode(16797828), errmsg("permission denied to drop role"), errdetail("Only roles with the %s attribute and the %s option on role \"%s\" may drop this role.", "CREATEROLE", "ADMIN", roleform.rolname.data));
    }
    // DROP hook for the role being removed
    if (object_access_hook) {
      RunObjectDropHook(1260, roleid, 0, 0);
    }
    // Don't leak the syscache tuple
    ReleaseSysCache(tuple);
    // Lock the role, so nobody can add dependencies to her while we drop
    // her.  We keep the lock until the end of transaction.
    LockSharedObject(AuthIdRelationId, roleid, 0, AccessExclusiveLock);
    const scankey = new ScanKeyData();
    // If there is a pg_auth_members entry that has one of the roles to be
    // dropped as the roleid or member, it should be silently removed, but
    // if there is a pg_auth_members entry that has one of the roles to be
    // dropped as the grantor, the operation should fail.
    //
    // It's possible, however, that a single pg_auth_members entry could
    // fall into multiple categories - e.g. the user could do "GRANT foo
    // TO bar GRANTED BY baz" and then "DROP ROLE baz, bar". We want such
    // an operation to succeed regardless of the order in which the
    // to-be-dropped roles are passed to DROP ROLE.
    //
    // To make that work, we remove all pg_auth_members entries that can
    // be silently removed in this loop, and then below we'll make a
    // second pass over the list of roles to be removed and check for any
    // remaining dependencies.
    ScanKeyInit(scankey, Anum_pg_auth_members_roleid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(roleid));
    sscan = systable_beginscan(pg_auth_members_rel, AuthMemRoleMemIndexId, true, null, 1, scankey);
    while ((tmp_tuple = systable_getnext(sscan)) !== null) {
      let authmem_form: FormData_pg_auth_members = null;
      authmem_form = FormData_pg_auth_members.of(GETSTRUCT(tmp_tuple));
      deleteSharedDependencyRecordsFor(AuthMemRelationId, authmem_form.oid, 0);
      CatalogTupleDelete(pg_auth_members_rel, tmp_tuple.t_self);
    }
    systable_endscan(sscan);
    ScanKeyInit(scankey, Anum_pg_auth_members_member, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(roleid));
    sscan = systable_beginscan(pg_auth_members_rel, AuthMemMemRoleIndexId, true, null, 1, scankey);
    while ((tmp_tuple = systable_getnext(sscan)) !== null) {
      let authmem_form: FormData_pg_auth_members = null;
      authmem_form = FormData_pg_auth_members.of(GETSTRUCT(tmp_tuple));
      deleteSharedDependencyRecordsFor(AuthMemRelationId, authmem_form.oid, 0);
      CatalogTupleDelete(pg_auth_members_rel, tmp_tuple.t_self);
    }
    systable_endscan(sscan);
    // Advance command counter so that later iterations of this loop will
    // see the changes already made.  This is essential if, for example,
    // we are trying to drop both a role and one of its direct members ---
    // we'll get an error if we try to delete the linking pg_auth_members
    // tuple twice.  (We do not need a CCI between the two delete loops
    // above, because it's not allowed for a role to directly contain
    // itself.)
    CommandCounterIncrement();
    // Looks tentatively OK, add it to the list if not there yet.
    role_oids = list_append_unique_oid(role_oids, roleid);
  }
  // Second pass over the roles to be removed.
  for (let item__state = { l: role_oids, i: 0 } as ForEachState; item__state.l !== null && item__state.i < item__state.l.length ? (item = ListCell.at(item__state.l.elements, item__state.i), 1) : (item = null, 0); item__state.i++) {
    const roleid: Oid = item.oid_value;
    let tuple: HeapTupleData = null;
    let roleform: FormData_pg_authid = null;
    const detail = [null] as Arr<Ptr>;
    const detail_log = [null] as Arr<Ptr>;
    // Re-find the pg_authid tuple.
    //
    // Since we've taken a lock on the role OID, it shouldn't be possible
    // for the tuple to have been deleted -- or for that matter updated --
    // unless the user is manually modifying the system catalogs.
    tuple = SearchSysCache1(AUTHOID, ObjectIdGetDatum(roleid));
    if (tuple === null) {
      throw elog(21, $c, 1292, 'DropRole')("could not find tuple for role %u", roleid);
    }
    roleform = FormData_pg_authid.of(GETSTRUCT(tuple));
    // Check for pg_shdepend entries depending on this role.
    //
    // This needs to happen after we've completed removing any
    // pg_auth_members entries that can be removed silently, in order to
    // avoid spurious failures. See notes above for more details.
    if (checkSharedDependencies(AuthIdRelationId, roleid, detail, detail_log)) {
      throw ereport(21, $c, 1304, 'DropRole')(errcode(16909442), errmsg("role \"%s\" cannot be dropped because some objects depend on it", roleform.rolname.data), errdetail_internal("%s", detail[0]), errdetail_log("%s", detail_log[0]));
    }
    // Remove the role from the pg_authid table
    CatalogTupleDelete(pg_authid_rel, tuple.t_self);
    ReleaseSysCache(tuple);
    // Remove any comments or security labels on this role.
    DeleteSharedComments(roleid, AuthIdRelationId);
    DeleteSharedSecurityLabel(roleid, AuthIdRelationId);
    // Remove settings for this role.
    DropSetting(InvalidOid, roleid);
  }
  // Now we can clean up; but keep locks until commit.
  table_close(pg_auth_members_rel, NoLock);
  table_close(pg_authid_rel, NoLock);
}

/** Rename role */
export function RenameRole(oldname: Ptr, newname: Ptr): ObjectAddress {
  let oldtuple: HeapTupleData = null;
  let newtuple: HeapTupleData = null;
  let dsc: TupleDescData = null;
  let rel: RelationData = null;
  let datum: Datum = 0;
  const isnull = [false];
  let i: number = 0;
  let roleid: Oid = 0;
  let authform: FormData_pg_authid = null;
  // Report error if name has \n or \r character.
  if (strpbrk(newname, $("\n\r"))) {
    throw ereport(21, $c, 1359, 'RenameRole')(errcode(50856066), errmsg("role name \"%s\" contains a newline or carriage return character", newname));
  }
  rel = table_open(AuthIdRelationId, RowExclusiveLock);
  dsc = rel.rd_att;
  oldtuple = SearchSysCache1(AUTHNAME, CStringGetDatum(oldname));
  if (oldtuple === null) {
    throw ereport(21, $c, 1368, 'RenameRole')(errcode(67137668), errmsg("role \"%s\" does not exist", oldname));
  }
  // XXX Client applications probably store the session user somewhere, so
  // renaming it could cause confusion.  On the other hand, there may not be
  // an actual problem besides a little confusion, so think about this and
  // decide.  Same for SET ROLE ... we don't restrict renaming the current
  // effective userid, though.
  authform = FormData_pg_authid.of(GETSTRUCT(oldtuple));
  roleid = authform.oid;
  if (roleid === GetSessionUserId()) {
    throw ereport(21, $c, 1384, 'RenameRole')(errcode(1088), errmsg("session user cannot be renamed"));
  }
  if (roleid === GetOuterUserId()) {
    throw ereport(21, $c, 1388, 'RenameRole')(errcode(1088), errmsg("current user cannot be renamed"));
  }
  // Check that the user is not trying to rename a system role and not
  // trying to rename a role into the reserved "pg_" namespace.
  if (IsReservedName(authform.rolname.data)) {
    throw ereport(21, $c, 1397, 'RenameRole')(errcode(151818372), errmsg("role name \"%s\" is reserved", authform.rolname.data), errdetail("Role names starting with \"pg_\" are reserved."));
  }
  if (IsReservedName(newname)) {
    throw ereport(21, $c, 1404, 'RenameRole')(errcode(151818372), errmsg("role name \"%s\" is reserved", newname), errdetail("Role names starting with \"pg_\" are reserved."));
  }
  // If built with appropriate switch, whine when regression-testing
  // conventions for role names are violated.
  // make sure the new name doesn't exist
  if (SearchSysCacheExists(AUTHNAME, CStringGetDatum(newname), 0, 0, 0)) {
    throw ereport(21, $c, 1421, 'RenameRole')(errcode(290948), errmsg("role \"%s\" already exists", newname));
  }
  // Only superusers can mess with superusers. Otherwise, a user with
  // CREATEROLE can rename a role for which they have ADMIN OPTION.
  if (authform.rolsuper) {
    if (!superuser()) {
      throw ereport(21, $c, 1432, 'RenameRole')(errcode(16797828), errmsg("permission denied to rename role"), errdetail("Only roles with the %s attribute may rename roles with the %s attribute.", "SUPERUSER", "SUPERUSER"));
    }
  } else {
    if (!have_createrole_privilege() || !is_admin_of_role(GetUserId(), roleid)) {
      throw ereport(21, $c, 1442, 'RenameRole')(errcode(16797828), errmsg("permission denied to rename role"), errdetail("Only roles with the %s attribute and the %s option on role \"%s\" may rename this role.", "CREATEROLE", "ADMIN", authform.rolname.data));
    }
  }
  const repl_repl = newArray(12, false);
  // OK, construct the modified tuple
  for (i = 0; i < Natts_pg_authid; i++) {
    repl_repl[i] = false;
  }
  repl_repl[Anum_pg_authid_rolname - 1] = true;
  const repl_val = newArray<Datum>(12, 0);
  repl_val[Anum_pg_authid_rolname - 1] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(newname));
  const repl_null = newArray(12, false);
  repl_null[Anum_pg_authid_rolname - 1] = false;
  datum = heap_getattr(oldtuple, Anum_pg_authid_rolpassword, dsc, isnull);
  if (!isnull[0] && get_password_type(text_to_cstring(DatumGetPointer(datum))) === PASSWORD_TYPE_MD5) {
    // MD5 uses the username as salt, so just clear it on a rename
    repl_repl[Anum_pg_authid_rolpassword - 1] = true;
    repl_null[Anum_pg_authid_rolpassword - 1] = true;
    ereport(18, $c, 1466, 'RenameRole')?.(errmsg("MD5 password cleared because of role rename"));
  }
  newtuple = heap_modify_tuple(oldtuple, dsc, repl_val, repl_null, repl_repl);
  CatalogTupleUpdate(rel, oldtuple.t_self, newtuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(1260, roleid, 0, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 1260;
  address.objectId = roleid;
  address.objectSubId = 0;
  ReleaseSysCache(oldtuple);
  // Close pg_authid, but keep lock till commit.
  table_close(rel, NoLock);
  return address;
}

/**
 * GrantRoleStmt
 *
 * Grant/Revoke roles to/from roles
 */
export function GrantRole(pstate: ParseState, stmt: GrantRoleStmt): void {
  let pg_authid_rel: RelationData = null;
  let grantor: Oid = 0;
  let grantee_ids: List = null;
  let item: ListCell = null;
  const currentUserId: Oid = GetUserId();
  const popt = new GrantRoleOptions();
  // Parse options list.
  InitGrantRoleOptions(popt);
  for (let item__state = { l: stmt.opt, i: 0 } as ForEachState; item__state.l !== null && item__state.i < item__state.l.length ? (item = ListCell.at(item__state.l.elements, item__state.i), 1) : (item = null, 0); item__state.i++) {
    const opt: DefElem = item.ptr_value;
    const optval: Ptr = defGetString(opt);
    if (strcmp(opt.defname, $("admin")) === 0) {
      popt.specified = (popt.specified | GRANT_ROLE_SPECIFIED_ADMIN) >>> 0;
      if (parse_bool(optval, popt.admin$)) {
        continue;
      }
    } else if (strcmp(opt.defname, $("inherit")) === 0) {
      popt.specified = (popt.specified | GRANT_ROLE_SPECIFIED_INHERIT) >>> 0;
      if (parse_bool(optval, popt.inherit$)) {
        continue;
      }
    } else if (strcmp(opt.defname, $("set")) === 0) {
      popt.specified = (popt.specified | GRANT_ROLE_SPECIFIED_SET) >>> 0;
      if (parse_bool(optval, popt.set$)) {
        continue;
      }
    } else {
      throw ereport(21, $c, 1529, 'GrantRole')(errcode(16801924), errmsg("unrecognized role option \"%s\"", opt.defname), parser_errposition(pstate, opt.location));
    }
    throw ereport(21, $c, 1534, 'GrantRole')(errcode(50856066), errmsg("unrecognized value for role option \"%s\": \"%s\"", opt.defname, optval), parser_errposition(pstate, opt.location));
  }
  // Lookup OID of grantor, if specified.
  if (stmt.grantor) {
    grantor = get_rolespec_oid(stmt.grantor, false);
  } else {
    grantor = InvalidOid;
  }
  grantee_ids = roleSpecsToIds(stmt.grantee_roles);
  // AccessShareLock is enough since we aren't modifying pg_authid
  pg_authid_rel = table_open(AuthIdRelationId, AccessShareLock);
  // Step through all of the granted roles and add, update, or remove
  // entries in pg_auth_members as appropriate. If stmt->is_grant is true,
  // we are adding new grants or, if they already exist, updating options on
  // those grants. If stmt->is_grant is false, we are revoking grants or
  // removing options from them.
  for (let item__state = { l: stmt.granted_roles, i: 0 } as ForEachState; item__state.l !== null && item__state.i < item__state.l.length ? (item = ListCell.at(item__state.l.elements, item__state.i), 1) : (item = null, 0); item__state.i++) {
    const priv: AccessPriv = item.ptr_value;
    const rolename: Ptr = priv.priv_name;
    let roleid: Oid = 0;
    // Must reject priv(columns) and ALL PRIVILEGES(columns)
    if (rolename === null || priv.cols !== null) {
      throw ereport(21, $c, 1567, 'GrantRole')(errcode(16910080), errmsg("column names cannot be included in GRANT/REVOKE ROLE"));
    }
    roleid = get_role_oid(rolename, false);
    check_role_membership_authorization(currentUserId, roleid, stmt.is_grant);
    if (stmt.is_grant) {
      AddRoleMems(currentUserId, rolename, roleid, stmt.grantee_roles, grantee_ids, grantor, popt);
    } else {
      DelRoleMems(currentUserId, rolename, roleid, stmt.grantee_roles, grantee_ids, grantor, popt, stmt.behavior);
    }
  }
  // Close pg_authid, but keep lock till commit.
  table_close(pg_authid_rel, NoLock);
}

/**
 * DropOwnedObjects
 *
 * Drop the objects owned by a given list of roles.
 */
export function DropOwnedObjects(stmt: DropOwnedStmt): void {
  const role_ids: List = roleSpecsToIds(stmt.roles);
  let cell: ListCell = null;
  // Check privileges
  for (let cell__state = { l: role_ids, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const roleid: Oid = cell.oid_value;
    if (!has_privs_of_role(GetUserId(), roleid)) {
      throw ereport(21, $c, 1607, 'DropOwnedObjects')(errcode(16797828), errmsg("permission denied to drop objects"), errdetail("Only roles with privileges of role \"%s\" may drop objects owned by it.", GetUserNameFromId(roleid, false)));
    }
  }
  // Ok, do it
  shdepDropOwned(role_ids, stmt.behavior);
}

/**
 * ReassignOwnedObjects
 *
 * Give the objects owned by a given list of roles away to another user.
 */
export function ReassignOwnedObjects(stmt: ReassignOwnedStmt): void {
  const role_ids: List = roleSpecsToIds(stmt.roles);
  let cell: ListCell = null;
  let newrole: Oid = 0;
  // Check privileges
  for (let cell__state = { l: role_ids, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const roleid: Oid = cell.oid_value;
    if (!has_privs_of_role(GetUserId(), roleid)) {
      throw ereport(21, $c, 1636, 'ReassignOwnedObjects')(errcode(16797828), errmsg("permission denied to reassign objects"), errdetail("Only roles with privileges of role \"%s\" may reassign objects owned by it.", GetUserNameFromId(roleid, false)));
    }
  }
  // Must be able to become the new owner, as for ALTER ... OWNER TO
  newrole = get_rolespec_oid(stmt.newrole, false);
  check_can_set_role(GetUserId(), newrole);
  // Ok, do it
  shdepReassignOwned(role_ids, newrole);
}

/**
 * roleSpecsToIds
 *
 * Given a list of RoleSpecs, generate a list of role OIDs in the same order.
 *
 * ROLESPEC_PUBLIC is not allowed.
 */
export function roleSpecsToIds(memberNames: List): List {
  let result: List = null;
  let l: ListCell = null;
  for (let l__state = { l: memberNames, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rolespec: RoleSpec = l.ptr_value;
    let roleid: Oid = 0;
    roleid = get_rolespec_oid(rolespec, false);
    result = lappend_oid(result, roleid);
  }
  return result;
}

/**
 * AddRoleMems -- Add given members to the specified role
 *
 * currentUserId: OID of role performing the operation
 * rolename: name of role to add to (used only for error messages)
 * roleid: OID of role to add to
 * memberSpecs: list of RoleSpec of roles to add (used only for error messages)
 * memberIds: OIDs of roles to add
 * grantorId: OID that should be recorded as having granted the membership
 * (InvalidOid if not set explicitly)
 * popt: information about grant options
 */
export function AddRoleMems(currentUserId: Oid, rolename: Ptr, roleid: Oid, memberSpecs: List, memberIds: List, grantorId: Oid, popt: GrantRoleOptions): void {
  let pg_authmem_rel: RelationData = null;
  let pg_authmem_dsc: TupleDescData = null;
  let specitem: ListCell = null;
  let iditem: ListCell = null;
  // Validate grantor (and resolve implicit grantor if not specified).
  grantorId = check_role_grantor(currentUserId, roleid, grantorId, true);
  pg_authmem_rel = table_open(AuthMemRelationId, RowExclusiveLock);
  pg_authmem_dsc = pg_authmem_rel.rd_att;
  // Only allow changes to this role by one backend at a time, so that we
  // can check integrity constraints like the lack of circular ADMIN OPTION
  // grants without fear of race conditions.
  LockSharedObject(AuthIdRelationId, roleid, 0, ShareUpdateExclusiveLock);
  // Preliminary sanity checks.
  for (let specitem__state = { l1: memberSpecs, l2: memberIds, i: 0 } as ForBothState; (specitem = specitem__state.l1 !== null && specitem__state.i < specitem__state.l1.length ? ListCell.at(specitem__state.l1.elements, specitem__state.i) : null, iditem = specitem__state.l2 !== null && specitem__state.i < specitem__state.l2.length ? ListCell.at(specitem__state.l2.elements, specitem__state.i) : null, specitem !== null && iditem !== null); specitem__state.i++) {
    const memberRole: RoleSpec = specitem.ptr_value;
    const memberid: Oid = iditem.oid_value;
    // pg_database_owner is never a role member.  Lifting this restriction
    // would require a policy decision about membership loops.  One could
    // prevent loops, which would include making "ALTER DATABASE x OWNER
    // TO proposed_datdba" fail if is_member_of_role(pg_database_owner,
    // proposed_datdba).  Hence, gaining a membership could reduce what a
    // role could do.  Alternately, one could allow these memberships to
    // complete loops.  A role could then have actual WITH ADMIN OPTION on
    // itself, prompting a decision about is_admin_of_role() treatment of
    // the case.
    //
    // Lifting this restriction also has policy implications for ownership
    // of shared objects (databases and tablespaces).  We allow such
    // ownership, but we might find cause to ban it in the future.
    // Designing such a ban would more troublesome if the design had to
    // address pg_database_owner being a member of role FOO that owns a
    // shared object.  (The effect of such ownership is that any owner of
    // another database can act as the owner of affected shared objects.)
    if (memberid === ROLE_PG_DATABASE_OWNER) {
      throw ereport(21, $c, 1739, 'AddRoleMems')(errcode(1088), errmsg("role \"%s\" cannot be a member of any role", get_rolespec_name(memberRole)));
    }
    // Refuse creation of membership loops, including the trivial case
    // where a role is made a member of itself.  We do this by checking to
    // see if the target role is already a member of the proposed member
    // role.  We have to ignore possible superuserness, however, else we
    // could never grant membership in a superuser-privileged role.
    if (is_member_of_role_nosuper(roleid, memberid)) {
      throw ereport(21, $c, 1752, 'AddRoleMems')(errcode(16910080), errmsg("role \"%s\" is a member of role \"%s\"", rolename, get_rolespec_name(memberRole)));
    }
  }
  // Disallow attempts to grant ADMIN OPTION back to a user who granted it
  // to you, similar to what check_circularity does for ACLs. We want the
  // chains of grants to remain acyclic, so that it's always possible to use
  // REVOKE .. CASCADE to clean up all grants that depend on the one being
  // revoked.
  //
  // NB: This check might look redundant with the check for membership loops
  // above, but it isn't. That's checking for role-member loop (e.g. A is a
  // member of B and B is a member of A) while this is checking for a
  // member-grantor loop (e.g. A gave ADMIN OPTION on X to B and now B, who
  // has no other source of ADMIN OPTION on X, tries to give ADMIN OPTION on
  // X back to A).
  if (popt.admin && grantorId !== BOOTSTRAP_SUPERUSERID) {
    let memlist: CatCList = null;
    let actions: Arr<number> = null;
    let i: number = 0;
    // Get the list of members for this role.
    memlist = SearchSysCacheList(AUTHMEMROLEMEM, 1, ObjectIdGetDatum(roleid), 0, 0);
    // Figure out what would happen if we removed all existing grants to
    // every role to which we've been asked to make a new grant.
    actions = initialize_revoke_actions(memlist);
    for (let iditem__state = { l: memberIds, i: 0 } as ForEachState; iditem__state.l !== null && iditem__state.i < iditem__state.l.length ? (iditem = ListCell.at(iditem__state.l.elements, iditem__state.i), 1) : (iditem = null, 0); iditem__state.i++) {
      const memberid: Oid = iditem.oid_value;
      if (memberid === BOOTSTRAP_SUPERUSERID) {
        throw ereport(21, $c, 1792, 'AddRoleMems')(errcode(16910080), errmsg("%s option cannot be granted back to your own grantor", "ADMIN"));
      }
      plan_member_revoke(memlist, actions, memberid);
    }
    // If the result would be that the grantor role would no longer have
    // the ability to perform the grant, then the proposed grant would
    // create a circularity.
    for (i = 0; i < memlist.n_members; ++i) {
      let authmem_tuple: HeapTupleData = null;
      let authmem_form: FormData_pg_auth_members = null;
      authmem_tuple = memlist.members[i].tuple;
      authmem_form = FormData_pg_auth_members.of(GETSTRUCT(authmem_tuple));
      if (actions[i] === RRG_NOOP && authmem_form.member === grantorId && authmem_form.admin_option) {
        break;
      }
    }
    if (i >= memlist.n_members) {
      throw ereport(21, $c, 1818, 'AddRoleMems')(errcode(16910080), errmsg("%s option cannot be granted back to your own grantor", "ADMIN"));
    }
    ReleaseCatCacheList(memlist);
  }
  // Now perform the catalog updates.
  for (let specitem__state = { l1: memberSpecs, l2: memberIds, i: 0 } as ForBothState; (specitem = specitem__state.l1 !== null && specitem__state.i < specitem__state.l1.length ? ListCell.at(specitem__state.l1.elements, specitem__state.i) : null, iditem = specitem__state.l2 !== null && specitem__state.i < specitem__state.l2.length ? ListCell.at(specitem__state.l2.elements, specitem__state.i) : null, specitem !== null && iditem !== null); specitem__state.i++) {
    const memberRole: RoleSpec = specitem.ptr_value;
    const memberid: Oid = iditem.oid_value;
    let authmem_tuple: HeapTupleData = null;
    let tuple: HeapTupleData = null;
    const new_record = padArray(newArray<Datum>(7, 0), [0]);
    // Common initialization for possible insert or update
    new_record[Anum_pg_auth_members_roleid - 1] = ObjectIdGetDatum(roleid);
    new_record[Anum_pg_auth_members_member - 1] = ObjectIdGetDatum(memberid);
    new_record[Anum_pg_auth_members_grantor - 1] = ObjectIdGetDatum(grantorId);
    // Find any existing tuple
    authmem_tuple = SearchSysCache3(AUTHMEMROLEMEM, ObjectIdGetDatum(roleid), ObjectIdGetDatum(memberid), ObjectIdGetDatum(grantorId));
    const new_record_nulls = padArray(newArray(7, false), [false]);
    // If we found a tuple, update it with new option values, unless there
    // are no changes, in which case issue a WARNING.
    //
    // If we didn't find a tuple, just insert one.
    if (authmem_tuple !== null) {
      let authmem_form: FormData_pg_auth_members = null;
      let at_least_one_change: boolean = false;
      authmem_form = FormData_pg_auth_members.of(GETSTRUCT(authmem_tuple));
      const new_record_repl = padArray(newArray(7, false), [false]);
      if ((popt.specified & GRANT_ROLE_SPECIFIED_ADMIN) !== 0 && authmem_form.admin_option !== popt.admin) {
        new_record[Anum_pg_auth_members_admin_option - 1] = BoolGetDatum(popt.admin);
        new_record_repl[Anum_pg_auth_members_admin_option - 1] = true;
        at_least_one_change = true;
      }
      if ((popt.specified & GRANT_ROLE_SPECIFIED_INHERIT) !== 0 && authmem_form.inherit_option !== popt.inherit) {
        new_record[Anum_pg_auth_members_inherit_option - 1] = BoolGetDatum(popt.inherit);
        new_record_repl[Anum_pg_auth_members_inherit_option - 1] = true;
        at_least_one_change = true;
      }
      if ((popt.specified & GRANT_ROLE_SPECIFIED_SET) !== 0 && authmem_form.set_option !== popt.set) {
        new_record[Anum_pg_auth_members_set_option - 1] = BoolGetDatum(popt.set);
        new_record_repl[Anum_pg_auth_members_set_option - 1] = true;
        at_least_one_change = true;
      }
      if (!at_least_one_change) {
        ereport(18, $c, 1896, 'AddRoleMems')?.(errmsg("role \"%s\" has already been granted membership in role \"%s\" by role \"%s\"", get_rolespec_name(memberRole), rolename, GetUserNameFromId(grantorId, false)));
        ReleaseSysCache(authmem_tuple);
        continue;
      }
      tuple = heap_modify_tuple(authmem_tuple, pg_authmem_dsc, new_record, new_record_nulls, new_record_repl);
      CatalogTupleUpdate(pg_authmem_rel, tuple.t_self, tuple);
      ReleaseSysCache(authmem_tuple);
    } else {
      let objectId: Oid = 0;
      const newmembers: Arr<Oid> = numbers(Uint32Array, 1);
      // The values for these options can be taken directly from 'popt'.
      // Either they were specified, or the defaults as set by
      // InitGrantRoleOptions are correct.
      new_record[Anum_pg_auth_members_admin_option - 1] = BoolGetDatum(popt.admin);
      new_record[Anum_pg_auth_members_set_option - 1] = BoolGetDatum(popt.set);
      // If the user specified a value for the inherit option, use
      // whatever was specified. Otherwise, set the default value based
      // on the role-level property.
      if ((popt.specified & GRANT_ROLE_SPECIFIED_INHERIT) !== 0) {
        new_record[Anum_pg_auth_members_inherit_option - 1] = BoolGetDatum(popt.inherit);
      } else {
        let mrtup: HeapTupleData = null;
        let mrform: FormData_pg_authid = null;
        mrtup = SearchSysCache1(AUTHOID, ObjectIdGetDatum(memberid));
        if (mrtup === null) {
          throw elog(21, $c, 1941, 'AddRoleMems')("cache lookup failed for role %u", memberid);
        }
        mrform = FormData_pg_authid.of(GETSTRUCT(mrtup));
        new_record[Anum_pg_auth_members_inherit_option - 1] = BoolGetDatum(mrform.rolinherit);
        ReleaseSysCache(mrtup);
      }
      // get an OID for the new row and insert it
      objectId = GetNewOidWithIndex(pg_authmem_rel, AuthMemOidIndexId, Anum_pg_auth_members_oid);
      new_record[Anum_pg_auth_members_oid - 1] = ObjectIdGetDatum(objectId);
      tuple = heap_form_tuple(pg_authmem_dsc, new_record, new_record_nulls);
      CatalogTupleInsert(pg_authmem_rel, tuple);
      // updateAclDependencies wants to pfree array inputs
      newmembers[0] = grantorId;
      updateAclDependencies(AuthMemRelationId, objectId, 0, InvalidOid, 0, null, 1, newmembers);
    }
    // CCI after each change, in case there are duplicates in list
    CommandCounterIncrement();
  }
  // Close pg_authmem, but keep lock till commit.
  table_close(pg_authmem_rel, NoLock);
}

/**
 * DelRoleMems -- Remove given members from the specified role
 *
 * rolename: name of role to del from (used only for error messages)
 * roleid: OID of role to del from
 * memberSpecs: list of RoleSpec of roles to del (used only for error messages)
 * memberIds: OIDs of roles to del
 * grantorId: who is revoking the membership
 * popt: information about grant options
 * behavior: RESTRICT or CASCADE behavior for recursive removal
 */
export function DelRoleMems(currentUserId: Oid, rolename: Ptr, roleid: Oid, memberSpecs: List, memberIds: List, grantorId: Oid, popt: GrantRoleOptions, behavior: DropBehavior): void {
  let pg_authmem_rel: RelationData = null;
  let pg_authmem_dsc: TupleDescData = null;
  let specitem: ListCell = null;
  let iditem: ListCell = null;
  let memlist: CatCList = null;
  let actions: Arr<number> = null;
  let i: number = 0;
  // Validate grantor (and resolve implicit grantor if not specified).
  grantorId = check_role_grantor(currentUserId, roleid, grantorId, false);
  pg_authmem_rel = table_open(AuthMemRelationId, RowExclusiveLock);
  pg_authmem_dsc = pg_authmem_rel.rd_att;
  // Only allow changes to this role by one backend at a time, so that we
  // can check for things like dependent privileges without fear of race
  // conditions.
  LockSharedObject(AuthIdRelationId, roleid, 0, ShareUpdateExclusiveLock);
  memlist = SearchSysCacheList(AUTHMEMROLEMEM, 1, ObjectIdGetDatum(roleid), 0, 0);
  actions = initialize_revoke_actions(memlist);
  // We may need to recurse to dependent privileges if DROP_CASCADE was
  // specified, or refuse to perform the operation if dependent privileges
  // exist and DROP_RESTRICT was specified. plan_single_revoke() will figure
  // out what to do with each catalog tuple.
  for (let specitem__state = { l1: memberSpecs, l2: memberIds, i: 0 } as ForBothState; (specitem = specitem__state.l1 !== null && specitem__state.i < specitem__state.l1.length ? ListCell.at(specitem__state.l1.elements, specitem__state.i) : null, iditem = specitem__state.l2 !== null && specitem__state.i < specitem__state.l2.length ? ListCell.at(specitem__state.l2.elements, specitem__state.i) : null, specitem !== null && iditem !== null); specitem__state.i++) {
    const memberRole: RoleSpec = specitem.ptr_value;
    const memberid: Oid = iditem.oid_value;
    if (!plan_single_revoke(memlist, actions, memberid, grantorId, popt, behavior)) {
      ereport(19, $c, 2031, 'DelRoleMems')?.(errmsg("role \"%s\" has not been granted membership in role \"%s\" by role \"%s\"", get_rolespec_name(memberRole), rolename, GetUserNameFromId(grantorId, false)));
      continue;
    }
  }
  // We now know what to do with each catalog tuple: it should either be
  // left alone, deleted, or just have the admin_option flag cleared.
  // Perform the appropriate action in each case.
  for (i = 0; i < memlist.n_members; ++i) {
    let authmem_tuple: HeapTupleData = null;
    let authmem_form: FormData_pg_auth_members = null;
    if (actions[i] === RRG_NOOP) {
      continue;
    }
    authmem_tuple = memlist.members[i].tuple;
    authmem_form = FormData_pg_auth_members.of(GETSTRUCT(authmem_tuple));
    if (actions[i] === RRG_DELETE_GRANT) {
      // Remove the entry altogether, after first removing its
      // dependencies
      deleteSharedDependencyRecordsFor(AuthMemRelationId, authmem_form.oid, 0);
      CatalogTupleDelete(pg_authmem_rel, authmem_tuple.t_self);
    } else {
      // Just turn off the specified option
      let tuple: HeapTupleData = null;
      const new_record_repl = padArray(newArray(7, false), [false]);
      const new_record = padArray(newArray<Datum>(7, 0), [0]);
      // Build a tuple to update with
      if (actions[i] === RRG_REMOVE_ADMIN_OPTION) {
        new_record[Anum_pg_auth_members_admin_option - 1] = BoolGetDatum(false);
        new_record_repl[Anum_pg_auth_members_admin_option - 1] = true;
      } else if (actions[i] === RRG_REMOVE_INHERIT_OPTION) {
        new_record[Anum_pg_auth_members_inherit_option - 1] = BoolGetDatum(false);
        new_record_repl[Anum_pg_auth_members_inherit_option - 1] = true;
      } else if (actions[i] === RRG_REMOVE_SET_OPTION) {
        new_record[Anum_pg_auth_members_set_option - 1] = BoolGetDatum(false);
        new_record_repl[Anum_pg_auth_members_set_option - 1] = true;
      } else {
        throw elog(21, $c, 2096, 'DelRoleMems')("unknown role revoke action");
      }
      const new_record_nulls = padArray(newArray(7, false), [false]);
      tuple = heap_modify_tuple(authmem_tuple, pg_authmem_dsc, new_record, new_record_nulls, new_record_repl);
      CatalogTupleUpdate(pg_authmem_rel, tuple.t_self, tuple);
    }
  }
  ReleaseCatCacheList(memlist);
  // Close pg_authmem, but keep lock till commit.
  table_close(pg_authmem_rel, NoLock);
}

/**
 * Check that currentUserId has permission to modify the membership list for
 * roleid. Throw an error if not.
 */
export function check_role_membership_authorization(currentUserId: Oid, roleid: Oid, is_grant: boolean): void {
  // The charter of pg_database_owner is to have exactly one, implicit,
  // situation-dependent member.  There's no technical need for this
  // restriction.  (One could lift it and take the further step of making
  // object_ownercheck(DatabaseRelationId, ...) equivalent to
  // has_privs_of_role(roleid, ROLE_PG_DATABASE_OWNER), in which case
  // explicit, situation-independent members could act as the owner of any
  // database.)
  if (is_grant && roleid === ROLE_PG_DATABASE_OWNER) {
    throw ereport(21, $c, 2131, 'check_role_membership_authorization')(errcode(1088), errmsg("role \"%s\" cannot have explicit members", GetUserNameFromId(roleid, false)));
  }
  // To mess with a superuser role, you gotta be superuser.
  if (superuser_arg(roleid)) {
    if (!superuser_arg(currentUserId)) {
      if (is_grant) {
        throw ereport(21, $c, 2142, 'check_role_membership_authorization')(errcode(16797828), errmsg("permission denied to grant role \"%s\"", GetUserNameFromId(roleid, false)), errdetail("Only roles with the %s attribute may grant roles with the %s attribute.", "SUPERUSER", "SUPERUSER"));
      } else {
        throw ereport(21, $c, 2149, 'check_role_membership_authorization')(errcode(16797828), errmsg("permission denied to revoke role \"%s\"", GetUserNameFromId(roleid, false)), errdetail("Only roles with the %s attribute may revoke roles with the %s attribute.", "SUPERUSER", "SUPERUSER"));
      }
    }
  } else {
    // Otherwise, must have admin option on the role to be changed.
    if (!has_admin_privs_of_role(currentUserId, roleid)) {
      if (is_grant) {
        throw ereport(21, $c, 2165, 'check_role_membership_authorization')(errcode(16797828), errmsg("permission denied to grant role \"%s\"", GetUserNameFromId(roleid, false)), errdetail("Only roles with the %s option on role \"%s\" may grant this role.", "ADMIN", GetUserNameFromId(roleid, false)));
      } else {
        throw ereport(21, $c, 2172, 'check_role_membership_authorization')(errcode(16797828), errmsg("permission denied to revoke role \"%s\"", GetUserNameFromId(roleid, false)), errdetail("Only roles with the %s option on role \"%s\" may revoke this role.", "ADMIN", GetUserNameFromId(roleid, false)));
      }
    }
  }
}

/**
 * Sanity-check, or infer, the grantor for a GRANT or REVOKE statement
 * targeting a role.
 *
 * The grantor must always be either a role with ADMIN OPTION on the role in
 * which membership is being granted, or the bootstrap superuser. This is
 * similar to the restriction enforced by select_best_grantor, except that
 * roles don't have owners, so we regard the bootstrap superuser as the
 * implicit owner.
 *
 * If the grantor was not explicitly specified by the user, grantorId should
 * be passed as InvalidOid, and this function will infer the user to be
 * recorded as the grantor. In many cases, this will be the current user, but
 * things get more complicated when the current user doesn't possess ADMIN
 * OPTION on the role but rather relies on having SUPERUSER privileges, or
 * on inheriting the privileges of a role which does have ADMIN OPTION. See
 * below for details.
 *
 * If the grantor was specified by the user, then it must be a user that
 * can legally be recorded as the grantor, as per the rule stated above.
 * This is an integrity constraint, not a permissions check, and thus even
 * superusers are subject to this restriction. However, there is also a
 * permissions check: to specify a role as the grantor, the current user
 * must possess the privileges of that role. Superusers will always pass
 * this check, but for non-superusers it may lead to an error.
 *
 * The return value is the OID to be regarded as the grantor when executing
 * the operation.
 */
export function check_role_grantor(currentUserId: Oid, roleid: Oid, grantorId: Oid, is_grant: boolean): Oid {
  // If the grantor ID was not specified, pick one to use.
  if (grantorId === 0) {
    // Grants where the grantor is recorded as the bootstrap superuser do
    // not depend on any other existing grants, so always default to this
    // interpretation when possible.
    if (superuser_arg(currentUserId)) {
      return BOOTSTRAP_SUPERUSERID;
    }
    // Otherwise, the grantor must either have ADMIN OPTION on the role or
    // inherit the privileges of a role which does. In the former case,
    // record the grantor as the current user; in the latter, pick one of
    // the roles that is "most directly" inherited by the current role
    // (i.e. fewest "hops").
    //
    // (We shouldn't fail to find a best grantor, because we've already
    // established that the current user has permission to perform the
    // operation.)
    grantorId = select_best_admin(currentUserId, roleid);
    if (grantorId === 0) {
      throw elog(21, $c, 2238, 'check_role_grantor')("no possible grantors");
    }
    return grantorId;
  }
  // If an explicit grantor is specified, it must be a role whose privileges
  // the current user possesses.
  //
  // It should also be a role that has ADMIN OPTION on the target role, but
  // we check this condition only in case of GRANT. For REVOKE, no matching
  // grant should exist anyway, but if it somehow does, let the user get rid
  // of it.
  if (is_grant) {
    if (!has_privs_of_role(currentUserId, grantorId)) {
      throw ereport(21, $c, 2254, 'check_role_grantor')(errcode(16797828), errmsg("permission denied to grant privileges as role \"%s\"", GetUserNameFromId(grantorId, false)), errdetail("Only roles with privileges of role \"%s\" may grant privileges as this role.", GetUserNameFromId(grantorId, false)));
    }
    if (grantorId !== BOOTSTRAP_SUPERUSERID && select_best_admin(grantorId, roleid) !== grantorId) {
      throw ereport(21, $c, 2263, 'check_role_grantor')(errcode(16797828), errmsg("permission denied to grant privileges as role \"%s\"", GetUserNameFromId(grantorId, false)), errdetail("The grantor must have the %s option on role \"%s\".", "ADMIN", GetUserNameFromId(roleid, false)));
    }
  } else {
    if (!has_privs_of_role(currentUserId, grantorId)) {
      throw ereport(21, $c, 2273, 'check_role_grantor')(errcode(16797828), errmsg("permission denied to revoke privileges granted by role \"%s\"", GetUserNameFromId(grantorId, false)), errdetail("Only roles with privileges of role \"%s\" may revoke privileges granted by this role.", GetUserNameFromId(grantorId, false)));
    }
  }
  // If a grantor was specified explicitly, always attribute the grant to
  // that role (unless we error out above).
  return grantorId;
}

/**
 * Initialize an array of RevokeRoleGrantAction objects.
 *
 * 'memlist' should be a list of all grants for the target role.
 *
 * This constructs an array indicating that no actions are to be performed;
 * that is, every element is initially RRG_NOOP.
 */
export function initialize_revoke_actions(memlist: CatCList): Arr<number> {
  let result: Arr<number> = null;
  let i: number = 0;
  if (memlist.n_members === 0) {
    return null;
  }
  result = numbers(Int32Array, memlist.n_members);
  for (i = 0; i < memlist.n_members; i++) {
    result[i] = RRG_NOOP;
  }
  return result;
}

/**
 * Figure out what we would need to do in order to revoke a grant, or just the
 * admin option on a grant, given that there might be dependent privileges.
 *
 * 'memlist' should be a list of all grants for the target role.
 *
 * Whatever actions prove to be necessary will be signalled by updating
 * 'actions'.
 *
 * If behavior is DROP_RESTRICT, an error will occur if there are dependent
 * role membership grants; if DROP_CASCADE, those grants will be scheduled
 * for deletion.
 *
 * The return value is true if the matching grant was found in the list,
 * and false if not.
 */
export function plan_single_revoke(memlist: CatCList, actions: Arr<number>, member: Oid, grantor: Oid, popt: GrantRoleOptions, behavior: DropBehavior): boolean {
  let i: number = 0;
  // If popt.specified == 0, we're revoking the grant entirely; otherwise,
  // we expect just one bit to be set, and we're revoking the corresponding
  // option. As of this writing, there's no syntax that would allow for an
  // attempt to revoke multiple options at once, and the logic below
  // wouldn't work properly if such syntax were added, so assert that our
  // caller isn't trying to do that.
  for (i = 0; i < memlist.n_members; ++i) {
    let authmem_tuple: HeapTupleData = null;
    let authmem_form: FormData_pg_auth_members = null;
    authmem_tuple = memlist.members[i].tuple;
    authmem_form = FormData_pg_auth_members.of(GETSTRUCT(authmem_tuple));
    if (authmem_form.member === member && authmem_form.grantor === grantor) {
      if ((popt.specified & GRANT_ROLE_SPECIFIED_INHERIT) !== 0) {
        // Revoking the INHERIT option doesn't change anything for
        // dependent privileges, so we don't need to recurse.
        actions[i] = RRG_REMOVE_INHERIT_OPTION;
      } else if ((popt.specified & GRANT_ROLE_SPECIFIED_SET) !== 0) {
        // Here too, no need to recurse.
        actions[i] = RRG_REMOVE_SET_OPTION;
      } else {
        let revoke_admin_option_only: boolean = false;
        // Revoking the grant entirely, or ADMIN option on a grant,
        // implicates dependent privileges, so we may need to recurse.
        revoke_admin_option_only = (popt.specified & GRANT_ROLE_SPECIFIED_ADMIN) !== 0;
        plan_recursive_revoke(memlist, actions, i, revoke_admin_option_only, behavior);
      }
      return true;
    }
  }
  return false;
}

/**
 * Figure out what we would need to do in order to revoke all grants to
 * a given member, given that there might be dependent privileges.
 *
 * 'memlist' should be a list of all grants for the target role.
 *
 * Whatever actions prove to be necessary will be signalled by updating
 * 'actions'.
 */
export function plan_member_revoke(memlist: CatCList, actions: Arr<number>, member: Oid): void {
  let i: number = 0;
  for (i = 0; i < memlist.n_members; ++i) {
    let authmem_tuple: HeapTupleData = null;
    let authmem_form: FormData_pg_auth_members = null;
    authmem_tuple = memlist.members[i].tuple;
    authmem_form = FormData_pg_auth_members.of(GETSTRUCT(authmem_tuple));
    if (authmem_form.member === member) {
      plan_recursive_revoke(memlist, actions, i, false, DROP_CASCADE);
    }
  }
}

/**
 * Workhorse for figuring out recursive revocation of role grants.
 *
 * This is similar to what recursive_revoke() does for ACLs.
 */
export function plan_recursive_revoke(memlist: CatCList, actions: Arr<number>, index: number, revoke_admin_option_only: boolean, behavior: DropBehavior): void {
  let would_still_have_admin_option: boolean = false;
  let authmem_tuple: HeapTupleData = null;
  let authmem_form: FormData_pg_auth_members = null;
  let i: number = 0;
  // If it's already been done, we can just return.
  if (actions[index] === RRG_DELETE_GRANT) {
    return;
  }
  if (actions[index] === RRG_REMOVE_ADMIN_OPTION && revoke_admin_option_only) {
    return;
  }
  // Locate tuple data.
  authmem_tuple = memlist.members[index].tuple;
  authmem_form = FormData_pg_auth_members.of(GETSTRUCT(authmem_tuple));
  // If the existing tuple does not have admin_option set, then we do not
  // need to recurse. If we're just supposed to clear that bit we don't need
  // to do anything at all; if we're supposed to remove the grant, we need
  // to do something, but only to the tuple, and not any others.
  if (!revoke_admin_option_only) {
    actions[index] = RRG_DELETE_GRANT;
    if (!authmem_form.admin_option) {
      return;
    }
  } else {
    if (!authmem_form.admin_option) {
      return;
    }
    actions[index] = RRG_REMOVE_ADMIN_OPTION;
  }
  // Determine whether the member would still have ADMIN OPTION.
  for (i = 0; i < memlist.n_members; ++i) {
    let am_cascade_tuple: HeapTupleData = null;
    let am_cascade_form: FormData_pg_auth_members = null;
    am_cascade_tuple = memlist.members[i].tuple;
    am_cascade_form = FormData_pg_auth_members.of(GETSTRUCT(am_cascade_tuple));
    if (am_cascade_form.member === authmem_form.member && am_cascade_form.admin_option && actions[i] === RRG_NOOP) {
      would_still_have_admin_option = true;
      break;
    }
  }
  // If the member would still have ADMIN OPTION, we need not recurse.
  if (would_still_have_admin_option) {
    return;
  }
  // Recurse to grants that are not yet slated for deletion which have this
  // member as the grantor.
  for (i = 0; i < memlist.n_members; ++i) {
    let am_cascade_tuple: HeapTupleData = null;
    let am_cascade_form: FormData_pg_auth_members = null;
    am_cascade_tuple = memlist.members[i].tuple;
    am_cascade_form = FormData_pg_auth_members.of(GETSTRUCT(am_cascade_tuple));
    if (am_cascade_form.grantor === authmem_form.member && actions[i] !== RRG_DELETE_GRANT) {
      if (behavior === DROP_RESTRICT) {
        throw ereport(21, $c, 2498, 'plan_recursive_revoke')(errcode(16909442), errmsg("dependent privileges exist"), errhint("Use CASCADE to revoke them too."));
      }
      plan_recursive_revoke(memlist, actions, i, false, behavior);
    }
  }
}

/** Initialize a GrantRoleOptions object with default values. */
export function InitGrantRoleOptions(popt: GrantRoleOptions): void {
  popt.specified = 0;
  popt.admin = false;
  popt.inherit = false;
  popt.set = true;
}

/** GUC check_hook for createrole_self_grant */
export function check_createrole_self_grant(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  let rawstring: Ptr = null;
  const elemlist = [null] as Arr<List>;
  let l: ListCell = null;
  let options: number = 0;
  let result: Arr<number> = null;
  // Need a modifiable copy of string
  rawstring = pstrdup(newval[0]);
  if (!SplitIdentifierString(rawstring, 44 /* ',' */, elemlist)) {
    // syntax error in list
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("List syntax is invalid."));
    pfree(rawstring);
    list_free(elemlist[0]);
    return false;
  }
  for (let l__state = { l: elemlist[0], i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tok: Ptr = l.ptr_value;
    if (pg_strcasecmp(tok, $("SET")) === 0) {
      options = (options | GRANT_ROLE_SPECIFIED_SET) >>> 0;
    } else if (pg_strcasecmp(tok, $("INHERIT")) === 0) {
      options = (options | GRANT_ROLE_SPECIFIED_INHERIT) >>> 0;
    } else {
      pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Unrecognized key word: \"%s\".", tok));
      pfree(rawstring);
      list_free(elemlist[0]);
      return false;
    }
  }
  pfree(rawstring);
  list_free(elemlist[0]);
  result = numbers(Uint32Array, 1);
  if (result === null) {
    return false;
  }
  result[0] = options;
  extra[0] = typed(result, "u32");
  return true;
}

/** GUC assign_hook for createrole_self_grant */
export function assign_createrole_self_grant(newval: Ptr, extra: any): void {
  const options: number = asArr(extra, "u32")[0];
  createrole_self_grant_enabled = options !== 0;
  createrole_self_grant_options.specified = GRANT_ROLE_SPECIFIED_ADMIN | GRANT_ROLE_SPECIFIED_INHERIT | GRANT_ROLE_SPECIFIED_SET;
  createrole_self_grant_options.admin = false;
  createrole_self_grant_options.inherit = (options & GRANT_ROLE_SPECIFIED_INHERIT) !== 0;
  createrole_self_grant_options.set = (options & GRANT_ROLE_SPECIFIED_SET) !== 0;
}
