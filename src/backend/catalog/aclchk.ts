// aclchk.c
//   Routines to check access control permissions.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/aclchk.c
//
// NOTES
//   See acl.h.
//
//   The xxx_aclmask() functions in this file are wrappers around
//   acl.c's aclmask() function; see that for basic usage information.
//   The wrapper functions add object-type-specific lookup capability.
//   Generally, they will throw error if the object doesn't exist.
//
//   The xxx_aclmask_ext() functions add the ability to not throw
//   error if the object doesn't exist.  If their "is_missing" argument
//   isn't NULL, then when the object isn't found they will set
//   *is_missing = true and return zero (no privileges) instead of
//   throwing an error.  Caller must initialize *is_missing = false.
//
//   The xxx_aclcheck() functions are simplified wrappers around the
//   corresponding xxx_aclmask() functions, simply returning ACLCHECK_OK
//   if any of the privileges specified in "mode" are held, and otherwise
//   a suitable error code (in practice, always ACLCHECK_NO_PRIV).
//   Again, they will throw error if the object doesn't exist.
//
//   The xxx_aclcheck_ext() functions add the ability to not throw
//   error if the object doesn't exist.  Their "is_missing" argument
//   works similarly to the xxx_aclmask_ext() functions.
import { heap_form_tuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { heap_getnext } from '../access/heap/heapam.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { table_beginscan_catalog } from '../access/table/tableam.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { GetNewOidWithIndex, IsSystemClass } from './catalog.ts';
import { performDeletion } from './dependency.ts';
import { CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate } from './indexing.ts';
import { LookupExplicitNamespace, RangeVarGetRelidExtended, get_namespace_oid, isTempNamespace } from './namespace.ts';
import { RunObjectPostAlterHook, RunObjectPostCreateHook, object_access_hook } from './objectaccess.ts';
import { get_object_address, get_object_attnum_acl, get_object_attnum_name, get_object_attnum_oid, get_object_attnum_owner, get_object_catcache_oid, get_object_class_descr, get_object_oid_index, get_object_type } from './objectaddress.ts';
import { recordDependencyOn } from './pg_depend.ts';
import { ParameterAclCreate, ParameterAclLookup } from './pg_parameter_acl.ts';
import { recordDependencyOnOwner, updateAclDependencies, updateInitAclDependencies } from './pg_shdepend.ts';
import { errorConflictingDefElem } from '../commands/define.ts';
import { EventTriggerCollectGrant, EventTriggerSupportsObjectType } from '../commands/event_trigger.ts';
import { creating_extension } from '../commands/extension.ts';
import { lappend, lappend_oid, list_concat, list_make1_impl } from '../nodes/list.ts';
import { makeTypeNameFromNameList } from '../nodes/makefuncs.ts';
import { UnlockTuple } from '../storage/lmgr/lmgr.ts';
import { aclconcat, aclcopy, acldefault, aclequal, aclitemsort, aclmask, aclmembers, aclmerge, aclnewowner, aclupdate, get_rolespec_oid, has_privs_of_role, make_empty_acl, select_best_grantor } from '../utils/adt/acl.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { cstring_to_text, text_to_cstring } from '../utils/adt/varlena.ts';
import { get_attnum, get_element_type, get_multirange_range, get_rel_name } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCache2, SearchSysCache3, SearchSysCacheLocked1, SysCacheGetAttr, SysCacheGetAttrNotNull } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { pg_detoast_datum, pg_detoast_datum_copy } from '../utils/fmgr/fmgr.ts';
import { MyDatabaseId } from '../utils/init/globals.ts';
import { GetUserId, Mode } from '../utils/init/miscinit.ts';
import { convert_GUC_name_for_parameter_acl } from '../utils/misc/guc.ts';
import { superuser_arg } from '../utils/misc/superuser.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { GETSTRUCT, heap_getattr } from '../../include/access/htup_details.inline.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../include/access/sysattr.ts';
import { table_endscan } from '../../include/access/tableam.inline.ts';
import { DEPENDENCY_AUTO } from '../../include/catalog/dependency.ts';
import { RVR_MISSING_OK } from '../../include/catalog/namespace.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import { Anum_pg_attribute_attacl, AttributeRelationId } from '../../include/catalog/pg_attribute_d.ts';
import { FormData_pg_authid } from '../../include/catalog/pg_authid.ts';
import { BOOTSTRAP_SUPERUSERID, ROLE_PG_MAINTAIN, ROLE_PG_READ_ALL_DATA, ROLE_PG_WRITE_ALL_DATA } from '../../include/catalog/pg_authid_d.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { Anum_pg_class_relacl, Anum_pg_class_relkind, Anum_pg_class_relnamespace, RELKIND_COMPOSITE_TYPE, RELKIND_FOREIGN_TABLE, RELKIND_INDEX, RELKIND_MATVIEW, RELKIND_PARTITIONED_INDEX, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_SEQUENCE, RELKIND_VIEW, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { DatabaseRelationId } from '../../include/catalog/pg_database_d.ts';
import { FormData_pg_default_acl } from '../../include/catalog/pg_default_acl.ts';
import { Anum_pg_default_acl_defaclacl, Anum_pg_default_acl_defaclnamespace, Anum_pg_default_acl_defaclobjtype, Anum_pg_default_acl_defaclrole, Anum_pg_default_acl_oid, DEFACLOBJ_FUNCTION, DEFACLOBJ_LARGEOBJECT, DEFACLOBJ_NAMESPACE, DEFACLOBJ_RELATION, DEFACLOBJ_SEQUENCE, DEFACLOBJ_TYPE, DefaultAclOidIndexId, DefaultAclRelationId } from '../../include/catalog/pg_default_acl_d.ts';
import { ForeignDataWrapperRelationId } from '../../include/catalog/pg_foreign_data_wrapper_d.ts';
import { ForeignServerRelationId } from '../../include/catalog/pg_foreign_server_d.ts';
import { INITPRIVS_EXTENSION } from '../../include/catalog/pg_init_privs.ts';
import { Anum_pg_init_privs_classoid, Anum_pg_init_privs_initprivs, Anum_pg_init_privs_objoid, Anum_pg_init_privs_objsubid, Anum_pg_init_privs_privtype, InitPrivsObjIndexId, InitPrivsRelationId } from '../../include/catalog/pg_init_privs_d.ts';
import { FormData_pg_language } from '../../include/catalog/pg_language.ts';
import { LanguageRelationId } from '../../include/catalog/pg_language_d.ts';
import { LargeObjectRelationId } from '../../include/catalog/pg_largeobject_d.ts';
import { FormData_pg_largeobject_metadata } from '../../include/catalog/pg_largeobject_metadata.ts';
import { Anum_pg_largeobject_metadata_lomacl, Anum_pg_largeobject_metadata_oid, LargeObjectMetadataOidIndexId, LargeObjectMetadataRelationId } from '../../include/catalog/pg_largeobject_metadata_d.ts';
import { FormData_pg_namespace } from '../../include/catalog/pg_namespace.ts';
import { Anum_pg_namespace_nspacl, NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { Anum_pg_parameter_acl_paracl, Anum_pg_parameter_acl_parname, ParameterAclRelationId } from '../../include/catalog/pg_parameter_acl_d.ts';
import { FormData_pg_proc } from '../../include/catalog/pg_proc.ts';
import { Anum_pg_proc_prokind, Anum_pg_proc_pronamespace, PROKIND_PROCEDURE, ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { TableSpaceRelationId } from '../../include/catalog/pg_tablespace_d.ts';
import { FormData_pg_type } from '../../include/catalog/pg_type.ts';
import { Anum_pg_type_typacl, TYPTYPE_MULTIRANGE, TypeRelationId } from '../../include/catalog/pg_type_d.ts';
import { ATTNUM, AUTHOID, DEFACLROLENSPOBJ, NAMESPACEOID, PARAMETERACLNAME, PARAMETERACLOID, RELOID, SYSCACHEID_INVALID, TYPEOID } from '../../include/catalog/syscache_ids.ts';
import { BootstrapProcessing } from '../../include/miscadmin.ts';
import { T_OidList } from '../../include/nodes/nodes.ts';
import { ACL_ALTER_SYSTEM, ACL_CONNECT, ACL_CREATE, ACL_CREATE_TEMP, ACL_DELETE, ACL_EXECUTE, ACL_INSERT, ACL_MAINTAIN, ACL_NO_RIGHTS, ACL_REFERENCES, ACL_SELECT, ACL_SET, ACL_TARGET_ALL_IN_SCHEMA, ACL_TARGET_OBJECT, ACL_TRIGGER, ACL_TRUNCATE, ACL_UPDATE, ACL_USAGE, DROP_CASCADE, DROP_RESTRICT, OBJECT_ACCESS_METHOD, OBJECT_AGGREGATE, OBJECT_AMOP, OBJECT_AMPROC, OBJECT_ATTRIBUTE, OBJECT_CAST, OBJECT_COLLATION, OBJECT_COLUMN, OBJECT_CONVERSION, OBJECT_DATABASE, OBJECT_DEFACL, OBJECT_DEFAULT, OBJECT_DOMAIN, OBJECT_DOMCONSTRAINT, OBJECT_EVENT_TRIGGER, OBJECT_EXTENSION, OBJECT_FDW, OBJECT_FOREIGN_SERVER, OBJECT_FOREIGN_TABLE, OBJECT_FUNCTION, OBJECT_INDEX, OBJECT_LANGUAGE, OBJECT_LARGEOBJECT, OBJECT_MATVIEW, OBJECT_OPCLASS, OBJECT_OPERATOR, OBJECT_OPFAMILY, OBJECT_PARAMETER_ACL, OBJECT_POLICY, OBJECT_PROCEDURE, OBJECT_PUBLICATION, OBJECT_PUBLICATION_EXCLUDED_REL, OBJECT_PUBLICATION_NAMESPACE, OBJECT_PUBLICATION_REL, OBJECT_ROLE, OBJECT_ROUTINE, OBJECT_RULE, OBJECT_SCHEMA, OBJECT_SEQUENCE, OBJECT_STATISTIC_EXT, OBJECT_SUBSCRIPTION, OBJECT_TABCONSTRAINT, OBJECT_TABLE, OBJECT_TABLESPACE, OBJECT_TRANSFORM, OBJECT_TRIGGER, OBJECT_TSCONFIGURATION, OBJECT_TSDICTIONARY, OBJECT_TSPARSER, OBJECT_TSTEMPLATE, OBJECT_TYPE, OBJECT_USER_MAPPING, OBJECT_VIEW, ROLESPEC_PUBLIC } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_make_oid_cell } from '../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessShareLock, InplaceUpdateTupleLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_NOT_OWNER, ACLCHECK_NO_PRIV, ACLCHECK_OK, ACLITEM_ALL_PRIV_BITS, ACLMASK_ALL, ACLMASK_ANY, ACL_ALL_RIGHTS_COLUMN, ACL_ALL_RIGHTS_DATABASE, ACL_ALL_RIGHTS_FDW, ACL_ALL_RIGHTS_FOREIGN_SERVER, ACL_ALL_RIGHTS_FUNCTION, ACL_ALL_RIGHTS_LANGUAGE, ACL_ALL_RIGHTS_LARGEOBJECT, ACL_ALL_RIGHTS_PARAMETER_ACL, ACL_ALL_RIGHTS_RELATION, ACL_ALL_RIGHTS_SCHEMA, ACL_ALL_RIGHTS_SEQUENCE, ACL_ALL_RIGHTS_TABLESPACE, ACL_ALL_RIGHTS_TYPE, ACL_ID_PUBLIC, ACL_MODECHG_ADD, ACL_MODECHG_DEL, AclItem } from '../../include/utils/acl.ts';
import { InternalGrant } from '../../include/utils/aclchk_internal.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { F_CHAREQ, F_CHARNE, F_INT4EQ, F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocArray, arrAt, assignAs, elemAt, firstOf, newArray, newBytes, numbers, padArray, readI32, samePtr, toInt16, typed } from '../../runtime/c.ts';
import { CharGetDatum, DatumGetName, DatumGetObjectId, DatumGetPointer, Int16GetDatum, Int32GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData, TableScanDescData } from '../../include/access/relscan.ts';
import type { SysCacheIdentifier } from '../../include/catalog/syscache_ids.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { AccessPriv, AclMode, AlterDefaultPrivilegesStmt, DefElem, DropBehavior, GrantStmt, ObjectType, RoleSpec, TypeName } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { RangeVar } from '../../include/nodes/primnodes.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { LOCKMODE } from '../../include/storage/lockdefs.ts';
import type { AclMaskHow, AclResult } from '../../include/utils/acl.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { SnapshotData } from '../../include/utils/snapshot.ts';

/** Internal format used by ALTER DEFAULT PRIVILEGES. */
export class InternalDefaultACL extends Struct {
  /** owning role */
  roleid: Oid = 0;
  /** namespace, or InvalidOid if none */
  nspid: Oid = 0;
  is_grant: boolean = false;
  objtype: ObjectType = 0;
  all_privs: boolean = false;
  privileges: AclMode = 0n;
  grantees: List = null;
  grant_option: boolean = false;
  grantor: RoleSpec = null;
  behavior: DropBehavior = 0;
  $copy(s: any): void { this.roleid = s.roleid; this.nspid = s.nspid; this.is_grant = s.is_grant; this.objtype = s.objtype; this.all_privs = s.all_privs; this.privileges = s.privileges; this.grantees = s.grantees; this.grant_option = s.grant_option; this.grantor = s.grantor; this.behavior = s.behavior; }
  $clear(): void { this.roleid = 0; this.nspid = 0; this.is_grant = false; this.objtype = 0; this.all_privs = false; this.privileges = 0n; this.grantees = null; this.grant_option = false; this.grantor = null; this.behavior = 0; }
  static at(p: InternalDefaultACL, i: number): InternalDefaultACL { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["roleid", 0, "u32", 0], ["nspid", 4, "u32", 0], ["is_grant", 8, "bool", 0], ["objtype", 12, "e32", 0], ["all_privs", 16, "bool", 0], ["privileges", 24, "u64", 0], ["grantees", 32, "ptr", 0], ["grant_option", 40, "bool", 0], ["grantor", 48, "ptr", 0], ["behavior", 56, "e32", 0]];
}

/** For error reports. */
const $c = 'aclchk.c';

// Internal format used by ALTER DEFAULT PRIVILEGES.
// owning role
// namespace, or InvalidOid if none
// remaining fields are same as in InternalGrant:
// When performing a binary-upgrade, pg_dump will call a function to set
// this variable to let us know that we need to populate the pg_init_privs
// table for the GRANT/REVOKE commands while this variable is set to true.
export let binary_upgrade_record_init_privs: boolean = false;
export function set_binary_upgrade_record_init_privs(v: boolean): boolean { return (binary_upgrade_record_init_privs = v); }

/**
 * If is_grant is true, adds the given privileges for the list of
 * grantees to the existing old_acl.  If is_grant is false, the
 * privileges for the given grantees are removed from old_acl.
 *
 * NB: the original old_acl is pfree'd.
 */
export function merge_acl_with_grant(old_acl: ArrayType, is_grant: boolean, grant_option: boolean, behavior: DropBehavior, grantees: List, privileges: AclMode, grantorId: Oid, ownerId: Oid): ArrayType {
  let modechg: number = 0;
  let j: ListCell = null;
  let new_acl: ArrayType = null;
  modechg = (is_grant ? ACL_MODECHG_ADD : ACL_MODECHG_DEL) >>> 0;
  new_acl = old_acl;
  for (let j__state = { l: grantees, i: 0 } as ForEachState; j__state.l !== null && j__state.i < j__state.l.length ? (j = ListCell.at(j__state.l.elements, j__state.i), 1) : (j = null, 0); j__state.i++) {
    let newer_acl: ArrayType = null;
    const aclitem = AclItem.alloc();
    aclitem.ai_grantee = j.oid_value;
    // Grant options can only be granted to individual roles, not PUBLIC.
    // The reason is that if a user would re-grant a privilege that he
    // held through PUBLIC, and later the user is removed, the situation
    // is impossible to clean up.
    if (is_grant && grant_option && aclitem.ai_grantee === ACL_ID_PUBLIC) {
      throw ereport(21, $c, 209, 'merge_acl_with_grant')(errcode(16910080), errmsg("grant options can only be granted to roles"));
    }
    aclitem.ai_grantor = grantorId;
    // The asymmetry in the conditions here comes from the spec.  In
    // GRANT, the grant_option flag signals WITH GRANT OPTION, which means
    // to grant both the basic privilege and its grant option. But in
    // REVOKE, plain revoke revokes both the basic privilege and its grant
    // option, while REVOKE GRANT OPTION revokes only the option.
    aclitem.ai_privs = (is_grant || !grant_option ? privileges : 0n) & 4294967295n | BigInt.asUintN(64, ((!is_grant || grant_option ? privileges : 0n) & 4294967295n) << 32n);
    newer_acl = aclupdate(new_acl, aclitem, modechg | 0, ownerId, behavior);
    // avoid memory leak when there are many grantees
    pfree(new_acl);
    new_acl = newer_acl;
  }
  return new_acl;
}

/**
 * Restrict the privileges to what we can actually grant, and emit
 * the standards-mandated warning and error messages.
 */
export function restrict_and_check_grant(is_grant: boolean, avail_goptions: AclMode, all_privs: boolean, privileges: AclMode, objectId: Oid, grantorId: Oid, objtype: ObjectType, objname: Ptr, att_number: AttrNumber, colname: Ptr): AclMode {
  let this_privileges: AclMode = 0n;
  let whole_mask: AclMode = 0n;
  switch (objtype) {
    case OBJECT_COLUMN:
      whole_mask = 39n;
      break;
    case OBJECT_TABLE:
      whole_mask = 16511n;
      break;
    case OBJECT_SEQUENCE:
      whole_mask = 262n;
      break;
    case OBJECT_DATABASE:
      whole_mask = 3584n;
      break;
    case OBJECT_FUNCTION:
      whole_mask = 128n;
      break;
    case OBJECT_LANGUAGE:
      whole_mask = 256n;
      break;
    case OBJECT_LARGEOBJECT:
      whole_mask = 6n;
      break;
    case OBJECT_SCHEMA:
      whole_mask = 768n;
      break;
    case OBJECT_TABLESPACE:
      whole_mask = 512n;
      break;
    case OBJECT_FDW:
      whole_mask = 256n;
      break;
    case OBJECT_FOREIGN_SERVER:
      whole_mask = 256n;
      break;
    case OBJECT_EVENT_TRIGGER:
      throw elog(21, $c, 285, 'restrict_and_check_grant')("grantable rights not supported for event triggers");
      // not reached, but keep compiler quiet
      return 0n;
    case OBJECT_TYPE:
      whole_mask = 256n;
      break;
    case OBJECT_PARAMETER_ACL:
      whole_mask = 12288n;
      break;
    default:
      throw elog(21, $c, 295, 'restrict_and_check_grant')("unrecognized object type: %d", objtype);
      // not reached, but keep compiler quiet
      return 0n;
  }
  // If we found no grant options, consider whether to issue a hard error.
  // Per spec, having any privilege at all on the object will get you by
  // here.
  if (avail_goptions === 0n) {
    if (pg_aclmask(objtype, objectId, att_number, grantorId, whole_mask | BigInt.asUintN(64, (whole_mask & 4294967295n) << 32n), ACLMASK_ANY) === 0n) {
      if (objtype === OBJECT_COLUMN && colname !== null) {
        aclcheck_error_col(ACLCHECK_NO_PRIV, objtype, objname, colname);
      } else {
        aclcheck_error(ACLCHECK_NO_PRIV, objtype, objname);
      }
    }
  }
  // Restrict the operation to what we can actually grant or revoke, and
  // issue a warning if appropriate.  (For REVOKE this isn't quite what the
  // spec says to do: the spec seems to want a warning only if no privilege
  // bits actually change in the ACL. In practice that behavior seems much
  // too noisy, as well as inconsistent with the GRANT case.)
  this_privileges = privileges & avail_goptions >> 32n & 4294967295n;
  if (is_grant) {
    if (this_privileges === 0n) {
      if (objtype === OBJECT_COLUMN && colname !== null) {
        ereport(19, $c, 331, 'restrict_and_check_grant')?.(errcode(117440576), errmsg("no privileges were granted for column \"%s\" of relation \"%s\"", colname, objname));
      } else {
        ereport(19, $c, 336, 'restrict_and_check_grant')?.(errcode(117440576), errmsg("no privileges were granted for \"%s\"", objname));
      }
    } else if (!all_privs && this_privileges !== privileges) {
      if (objtype === OBJECT_COLUMN && colname !== null) {
        ereport(19, $c, 344, 'restrict_and_check_grant')?.(errcode(117440576), errmsg("not all privileges were granted for column \"%s\" of relation \"%s\"", colname, objname));
      } else {
        ereport(19, $c, 349, 'restrict_and_check_grant')?.(errcode(117440576), errmsg("not all privileges were granted for \"%s\"", objname));
      }
    }
  } else {
    if (this_privileges === 0n) {
      if (objtype === OBJECT_COLUMN && colname !== null) {
        ereport(19, $c, 360, 'restrict_and_check_grant')?.(errcode(100663360), errmsg("no privileges could be revoked for column \"%s\" of relation \"%s\"", colname, objname));
      } else {
        ereport(19, $c, 365, 'restrict_and_check_grant')?.(errcode(100663360), errmsg("no privileges could be revoked for \"%s\"", objname));
      }
    } else if (!all_privs && this_privileges !== privileges) {
      if (objtype === OBJECT_COLUMN && colname !== null) {
        ereport(19, $c, 373, 'restrict_and_check_grant')?.(errcode(100663360), errmsg("not all privileges could be revoked for column \"%s\" of relation \"%s\"", colname, objname));
      } else {
        ereport(19, $c, 378, 'restrict_and_check_grant')?.(errcode(100663360), errmsg("not all privileges could be revoked for \"%s\"", objname));
      }
    }
  }
  return this_privileges;
}

/** Called to execute the utility commands GRANT and REVOKE */
export function ExecuteGrantStmt(stmt: GrantStmt): void {
  let cell: ListCell = null;
  let errormsg: Ptr = null;
  let all_privileges: AclMode = 0n;
  const istmt = new InternalGrant();
  // Turn the regular GrantStmt into the InternalGrant form.
  istmt.is_grant = stmt.is_grant;
  istmt.objtype = stmt.objtype;
  // Collect the OIDs of the target objects
  switch (stmt.targtype) {
    case ACL_TARGET_OBJECT:
      istmt.objects = objectNamesToOids(stmt.objtype, stmt.objects, stmt.is_grant);
      break;
    case ACL_TARGET_ALL_IN_SCHEMA:
      istmt.objects = objectsInSchemaToOids(stmt.objtype, stmt.objects);
      break;
    // ACL_TARGET_DEFAULTS should not be seen here
    default:
      throw elog(21, $c, 417, 'ExecuteGrantStmt')("unrecognized GrantStmt.targtype: %d", stmt.targtype | 0);
  }
  // all_privs to be filled below
  // privileges to be filled below
  istmt.col_privs = null; // may get filled below
  istmt.grantees = null; // filled below
  istmt.grant_option = stmt.grant_option;
  istmt.grantor = stmt.grantor;
  istmt.behavior = stmt.behavior;
  // Convert the RoleSpec list into an Oid list.  Note that at this point we
  // insert an ACL_ID_PUBLIC into the list if appropriate, so downstream
  // there shouldn't be any additional work needed to support this case.
  for (let cell__state = { l: stmt.grantees, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const grantee: RoleSpec = cell.ptr_value;
    let grantee_uid: Oid = 0;
    switch (grantee.roletype) {
      case ROLESPEC_PUBLIC:
        grantee_uid = ACL_ID_PUBLIC;
        break;
      default:
        grantee_uid = get_rolespec_oid(grantee, false);
        break;
    }
    istmt.grantees = lappend_oid(istmt.grantees, grantee_uid);
  }
  // Convert stmt->privileges, a list of AccessPriv nodes, into an AclMode
  // bitmask.  Note: objtype can't be OBJECT_COLUMN.
  switch (stmt.objtype) {
    case OBJECT_TABLE:
      // Because this might be a sequence, we test both relation and
      // sequence bits, and later do a more limited test when we know
      // the object type.
      all_privileges = 16767n;
      errormsg = $("invalid privilege type %s for relation");
      break;
    case OBJECT_SEQUENCE:
      all_privileges = 262n;
      errormsg = $("invalid privilege type %s for sequence");
      break;
    case OBJECT_DATABASE:
      all_privileges = 3584n;
      errormsg = $("invalid privilege type %s for database");
      break;
    case OBJECT_DOMAIN:
      all_privileges = 256n;
      errormsg = $("invalid privilege type %s for domain");
      break;
    case OBJECT_FUNCTION:
      all_privileges = 128n;
      errormsg = $("invalid privilege type %s for function");
      break;
    case OBJECT_LANGUAGE:
      all_privileges = 256n;
      errormsg = $("invalid privilege type %s for language");
      break;
    case OBJECT_LARGEOBJECT:
      all_privileges = 6n;
      errormsg = $("invalid privilege type %s for large object");
      break;
    case OBJECT_SCHEMA:
      all_privileges = 768n;
      errormsg = $("invalid privilege type %s for schema");
      break;
    case OBJECT_PROCEDURE:
      all_privileges = 128n;
      errormsg = $("invalid privilege type %s for procedure");
      break;
    case OBJECT_ROUTINE:
      all_privileges = 128n;
      errormsg = $("invalid privilege type %s for routine");
      break;
    case OBJECT_TABLESPACE:
      all_privileges = 512n;
      errormsg = $("invalid privilege type %s for tablespace");
      break;
    case OBJECT_TYPE:
      all_privileges = 256n;
      errormsg = $("invalid privilege type %s for type");
      break;
    case OBJECT_FDW:
      all_privileges = 256n;
      errormsg = $("invalid privilege type %s for foreign-data wrapper");
      break;
    case OBJECT_FOREIGN_SERVER:
      all_privileges = 256n;
      errormsg = $("invalid privilege type %s for foreign server");
      break;
    case OBJECT_PARAMETER_ACL:
      all_privileges = 12288n;
      errormsg = $("invalid privilege type %s for parameter");
      break;
    default:
      throw elog(21, $c, 524, 'ExecuteGrantStmt')("unrecognized GrantStmt.objtype: %d", stmt.objtype | 0);
      // keep compiler quiet
      all_privileges = 0n;
      errormsg = null;
  }
  if (stmt.privileges === null) {
    istmt.all_privs = true;
    // will be turned into ACL_ALL_RIGHTS_* by the internal routines
    // depending on the object type
    istmt.privileges = 0n;
  } else {
    istmt.all_privs = false;
    istmt.privileges = 0n;
    for (let cell__state = { l: stmt.privileges, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      const privnode: AccessPriv = cell.ptr_value;
      let priv: AclMode = 0n;
      // If it's a column-level specification, we just set it aside in
      // col_privs for the moment; but insist it's for a relation.
      if (privnode.cols) {
        if (stmt.objtype !== OBJECT_TABLE) {
          throw ereport(21, $c, 558, 'ExecuteGrantStmt')(errcode(16910080), errmsg("column privileges are only valid for relations"));
        }
        istmt.col_privs = lappend(istmt.col_privs, privnode);
        continue;
      }
      if (privnode.priv_name === null) {
        // parser mistake?
        throw elog(21, $c, 566, 'ExecuteGrantStmt')("AccessPriv node must specify privilege or columns");
      }
      priv = string_to_privilege(privnode.priv_name);
      if (priv & BigInt.asUintN(64, ~all_privileges)) {
        throw ereport(21, $c, 570, 'ExecuteGrantStmt')(errcode(16910080), errmsg(errormsg, privilege_to_string(priv)));
      }
      istmt.privileges = istmt.privileges | priv;
    }
  }
  ExecGrantStmt_oids(istmt);
}

/**
 * ExecGrantStmt_oids
 *
 * Internal entry point for granting and revoking privileges.
 */
export function ExecGrantStmt_oids(istmt: InternalGrant): void {
  switch (istmt.objtype) {
    case OBJECT_TABLE:
    case OBJECT_SEQUENCE:
      ExecGrant_Relation(istmt);
      break;
    case OBJECT_DATABASE:
      ExecGrant_common(istmt, DatabaseRelationId, 3584n, null);
      break;
    case OBJECT_DOMAIN:
    case OBJECT_TYPE:
      ExecGrant_common(istmt, TypeRelationId, 256n, ExecGrant_Type_check);
      break;
    case OBJECT_FDW:
      ExecGrant_common(istmt, ForeignDataWrapperRelationId, 256n, null);
      break;
    case OBJECT_FOREIGN_SERVER:
      ExecGrant_common(istmt, ForeignServerRelationId, 256n, null);
      break;
    case OBJECT_FUNCTION:
    case OBJECT_PROCEDURE:
    case OBJECT_ROUTINE:
      ExecGrant_common(istmt, ProcedureRelationId, 128n, null);
      break;
    case OBJECT_LANGUAGE:
      ExecGrant_common(istmt, LanguageRelationId, 256n, ExecGrant_Language_check);
      break;
    case OBJECT_LARGEOBJECT:
      ExecGrant_Largeobject(istmt);
      break;
    case OBJECT_SCHEMA:
      ExecGrant_common(istmt, NamespaceRelationId, 768n, null);
      break;
    case OBJECT_TABLESPACE:
      ExecGrant_common(istmt, TableSpaceRelationId, 512n, null);
      break;
    case OBJECT_PARAMETER_ACL:
      ExecGrant_Parameter(istmt);
      break;
    default:
      throw elog(21, $c, 629, 'ExecGrantStmt_oids')("unrecognized GrantStmt.objtype: %d", istmt.objtype | 0);
  }
  // Pass the info to event triggers about the just-executed GRANT.  Note
  // that we prefer to do it after actually executing it, because that gives
  // the functions a chance to adjust the istmt with privileges actually
  // granted.
  if (EventTriggerSupportsObjectType(istmt.objtype)) {
    EventTriggerCollectGrant(istmt);
  }
}

/**
 * objectNamesToOids
 *
 * Turn a list of object names of a given type into an Oid list.
 *
 * XXX This function intentionally takes only an AccessShareLock.  In the face
 * of concurrent DDL, we might easily latch onto an old version of an object,
 * causing the GRANT or REVOKE statement to fail.  But it does prevent the
 * object from disappearing altogether.  To do better, we would need to use a
 * self-exclusive lock, perhaps ShareUpdateExclusiveLock, here and before
 * *every* CatalogTupleUpdate() of a row that GRANT/REVOKE can affect.
 * Besides that additional work, this could have operational costs.  For
 * example, it would make GRANT ALL TABLES IN SCHEMA terminate every
 * autovacuum running in the schema and consume a shared lock table entry per
 * table in the schema.  The user-visible benefit of that additional work is
 * just changing "ERROR: tuple concurrently updated" to blocking.  That's not
 * nothing, but it might not outweigh autovacuum termination and lock table
 * consumption spikes.
 */
export function objectNamesToOids(objtype: ObjectType, objnames: List, is_grant: boolean): List {
  let objects: List = null;
  let cell: ListCell = null;
  const lockmode: LOCKMODE = AccessShareLock;
  switch (objtype) {
    default:
      // For most object types, we use get_object_address() directly.
      for (let cell__state = { l: objnames, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
        let address = new ObjectAddress();
        assignAs(ObjectAddress, address, get_object_address(objtype, cell.ptr_value, null, lockmode, false));
        objects = lappend_oid(objects, address.objectId);
      }
      break;
    case OBJECT_TABLE:
    case OBJECT_SEQUENCE:
      // Here, we don't use get_object_address().  It requires that the
      // specified object type match the actual type of the object, but
      // in GRANT/REVOKE, all table-like things are addressed as TABLE.
      for (let cell__state = { l: objnames, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
        const relvar: RangeVar = cell.ptr_value;
        let relOid: Oid = 0;
        relOid = RangeVarGetRelidExtended(relvar, lockmode, 0, null, null);
        objects = lappend_oid(objects, relOid);
      }
      break;
    case OBJECT_DOMAIN:
    case OBJECT_TYPE:
      // The parse representation of types and domains in privilege
      // targets is different from that expected by get_object_address()
      // (for parse conflict reasons), so we have to do a bit of
      // conversion here.
      for (let cell__state = { l: objnames, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
        const typname: List = cell.ptr_value;
        const tn: TypeName = makeTypeNameFromNameList(typname);
        const relation = [null] as Arr<RelationData>;
        let address = new ObjectAddress();
        assignAs(ObjectAddress, address, get_object_address(objtype, tn as any as Node, relation, lockmode, false));
        objects = lappend_oid(objects, address.objectId);
      }
      break;
    case OBJECT_PARAMETER_ACL:
      // Parameters are handled completely differently.
      for (let cell__state = { l: objnames, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
        // In this code we represent a GUC by the OID of its entry in
        // pg_parameter_acl, which we have to manufacture here if it
        // doesn't exist yet.  (That's a hack for sure, but it avoids
        // messing with all the GRANT/REVOKE infrastructure that
        // expects to use OIDs for object identities.)  However, if
        // this is a REVOKE, we can instead just ignore any GUCs that
        // don't have such an entry, as they must not have any
        // privileges needing removal.
        const parameter: Ptr = cell.ptr_value.sval;
        let parameterId: Oid = ParameterAclLookup(parameter, true);
        if (parameterId === 0 && is_grant) {
          parameterId = ParameterAclCreate(parameter);
          // Prevent error when processing duplicate objects, and
          // make this new entry visible so that ExecGrant_Parameter
          // can update it.
          CommandCounterIncrement();
        }
        if (parameterId !== 0) {
          objects = lappend_oid(objects, parameterId);
        }
      }
      break;
  }
  return objects;
}

/**
 * objectsInSchemaToOids
 *
 * Find all objects of a given type in specified schemas, and make a list
 * of their Oids.  We check USAGE privilege on the schemas, but there is
 * no privilege checking on the individual objects here.
 */
export function objectsInSchemaToOids(objtype: ObjectType, nspnames: List): List {
  let objects: List = null;
  let cell: ListCell = null;
  for (let cell__state = { l: nspnames, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const nspname: Ptr = cell.ptr_value.sval;
    let namespaceId: Oid = 0;
    let objs: List = null;
    namespaceId = LookupExplicitNamespace(nspname, false);
    switch (objtype) {
      case OBJECT_TABLE:
        objs = getRelationsInNamespace(namespaceId, RELKIND_RELATION);
        objects = list_concat(objects, objs);
        objs = getRelationsInNamespace(namespaceId, RELKIND_VIEW);
        objects = list_concat(objects, objs);
        objs = getRelationsInNamespace(namespaceId, RELKIND_MATVIEW);
        objects = list_concat(objects, objs);
        objs = getRelationsInNamespace(namespaceId, RELKIND_FOREIGN_TABLE);
        objects = list_concat(objects, objs);
        objs = getRelationsInNamespace(namespaceId, RELKIND_PARTITIONED_TABLE);
        objects = list_concat(objects, objs);
        break;
      case OBJECT_SEQUENCE:
        objs = getRelationsInNamespace(namespaceId, RELKIND_SEQUENCE);
        objects = list_concat(objects, objs);
        break;
      case OBJECT_FUNCTION:
      case OBJECT_PROCEDURE:
      case OBJECT_ROUTINE:
        {
          let keycount: number = 0;
          let rel: RelationData = null;
          let scan: TableScanDescData = null;
          let tuple: HeapTupleData = null;
          keycount = 0;
          const key = allocArray(ScanKeyData, 2);
          ScanKeyInit(key[keycount++], Anum_pg_proc_pronamespace, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(namespaceId));
          if (objtype === OBJECT_FUNCTION) {
            // includes aggregates and window functions
            ScanKeyInit(key[keycount++], Anum_pg_proc_prokind, BTEqualStrategyNumber, F_CHARNE, CharGetDatum(PROKIND_PROCEDURE));
          } else if (objtype === OBJECT_PROCEDURE) {
            ScanKeyInit(key[keycount++], Anum_pg_proc_prokind, BTEqualStrategyNumber, F_CHAREQ, CharGetDatum(PROKIND_PROCEDURE));
          }
          rel = table_open(ProcedureRelationId, AccessShareLock);
          scan = table_beginscan_catalog(rel, keycount, firstOf(key));
          while ((tuple = heap_getnext(scan, ForwardScanDirection)) !== null) {
            const oid: Oid = FormData_pg_proc.of(GETSTRUCT(tuple)).oid;
            objects = lappend_oid(objects, oid);
          }
          table_endscan(scan);
          table_close(rel, AccessShareLock);
        }
        break;
      default:
        // should not happen
        throw elog(21, $c, 850, 'objectsInSchemaToOids')("unrecognized GrantStmt.objtype: %d", objtype | 0);
    }
  }
  return objects;
}

/**
 * getRelationsInNamespace
 *
 * Return Oid list of relations in given namespace filtered by relation kind
 */
export function getRelationsInNamespace(namespaceId: Oid, relkind: number): List {
  let relations: List = null;
  let rel: RelationData = null;
  let scan: TableScanDescData = null;
  let tuple: HeapTupleData = null;
  const key = allocArray(ScanKeyData, 2);
  ScanKeyInit(key[0], Anum_pg_class_relnamespace, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(namespaceId));
  ScanKeyInit(key[1], Anum_pg_class_relkind, BTEqualStrategyNumber, F_CHAREQ, CharGetDatum(relkind));
  rel = table_open(RelationRelationId, AccessShareLock);
  scan = table_beginscan_catalog(rel, 2, firstOf(key));
  while ((tuple = heap_getnext(scan, ForwardScanDirection)) !== null) {
    const oid: Oid = FormData_pg_class.of(GETSTRUCT(tuple)).oid;
    relations = lappend_oid(relations, oid);
  }
  table_endscan(scan);
  table_close(rel, AccessShareLock);
  return relations;
}

/** ALTER DEFAULT PRIVILEGES statement */
export function ExecAlterDefaultPrivilegesStmt(pstate: ParseState, stmt: AlterDefaultPrivilegesStmt): void {
  const action: GrantStmt = stmt.action;
  let cell: ListCell = null;
  let rolespecs: List = null;
  let nspnames: List = null;
  let drolespecs: DefElem = null;
  let dnspnames: DefElem = null;
  let all_privileges: AclMode = 0n;
  let errormsg: Ptr = null;
  // Deconstruct the "options" part of the statement
  for (let cell__state = { l: stmt.options, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const defel: DefElem = cell.ptr_value;
    if (strcmp(defel.defname, $("schemas")) === 0) {
      if (dnspnames) {
        errorConflictingDefElem(defel, pstate);
      }
      dnspnames = defel;
    } else if (strcmp(defel.defname, $("roles")) === 0) {
      if (drolespecs) {
        errorConflictingDefElem(defel, pstate);
      }
      drolespecs = defel;
    } else {
      throw elog(21, $c, 932, 'ExecAlterDefaultPrivilegesStmt')("option \"%s\" not recognized", defel.defname);
    }
  }
  if (dnspnames) {
    nspnames = dnspnames.arg as any as List;
  }
  if (drolespecs) {
    rolespecs = drolespecs.arg as any as List;
  }
  const iacls = new InternalDefaultACL();
  // Prepare the InternalDefaultACL representation of the statement
  // roleid to be filled below
  // nspid to be filled in SetDefaultACLsInSchemas
  iacls.is_grant = action.is_grant;
  iacls.objtype = action.objtype;
  // all_privs to be filled below
  // privileges to be filled below
  iacls.grantees = null; // filled below
  iacls.grant_option = action.grant_option;
  iacls.grantor = action.grantor;
  iacls.behavior = action.behavior;
  // Convert the RoleSpec list into an Oid list.  Note that at this point we
  // insert an ACL_ID_PUBLIC into the list if appropriate, so downstream
  // there shouldn't be any additional work needed to support this case.
  for (let cell__state = { l: action.grantees, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const grantee: RoleSpec = cell.ptr_value;
    let grantee_uid: Oid = 0;
    switch (grantee.roletype) {
      case ROLESPEC_PUBLIC:
        grantee_uid = ACL_ID_PUBLIC;
        break;
      default:
        grantee_uid = get_rolespec_oid(grantee, false);
        break;
    }
    iacls.grantees = lappend_oid(iacls.grantees, grantee_uid);
  }
  // Convert action->privileges, a list of privilege strings, into an
  // AclMode bitmask.
  switch (action.objtype) {
    case OBJECT_TABLE:
      all_privileges = 16511n;
      errormsg = $("invalid privilege type %s for relation");
      break;
    case OBJECT_SEQUENCE:
      all_privileges = 262n;
      errormsg = $("invalid privilege type %s for sequence");
      break;
    case OBJECT_FUNCTION:
      all_privileges = 128n;
      errormsg = $("invalid privilege type %s for function");
      break;
    case OBJECT_PROCEDURE:
      all_privileges = 128n;
      errormsg = $("invalid privilege type %s for procedure");
      break;
    case OBJECT_ROUTINE:
      all_privileges = 128n;
      errormsg = $("invalid privilege type %s for routine");
      break;
    case OBJECT_TYPE:
      all_privileges = 256n;
      errormsg = $("invalid privilege type %s for type");
      break;
    case OBJECT_SCHEMA:
      all_privileges = 768n;
      errormsg = $("invalid privilege type %s for schema");
      break;
    case OBJECT_LARGEOBJECT:
      all_privileges = 6n;
      errormsg = $("invalid privilege type %s for large object");
      break;
    default:
      throw elog(21, $c, 1013, 'ExecAlterDefaultPrivilegesStmt')("unrecognized GrantStmt.objtype: %d", action.objtype | 0);
      // keep compiler quiet
      all_privileges = 0n;
      errormsg = null;
  }
  if (action.privileges === null) {
    iacls.all_privs = true;
    // will be turned into ACL_ALL_RIGHTS_* by the internal routines
    // depending on the object type
    iacls.privileges = 0n;
  } else {
    iacls.all_privs = false;
    iacls.privileges = 0n;
    for (let cell__state = { l: action.privileges, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      const privnode: AccessPriv = cell.ptr_value;
      let priv: AclMode = 0n;
      if (privnode.cols) {
        throw ereport(21, $c, 1041, 'ExecAlterDefaultPrivilegesStmt')(errcode(16910080), errmsg("default privileges cannot be set for columns"));
      }
      if (privnode.priv_name === null) {
        // parser mistake?
        throw elog(21, $c, 1046, 'ExecAlterDefaultPrivilegesStmt')("AccessPriv node must specify privilege");
      }
      priv = string_to_privilege(privnode.priv_name);
      if (priv & BigInt.asUintN(64, ~all_privileges)) {
        throw ereport(21, $c, 1050, 'ExecAlterDefaultPrivilegesStmt')(errcode(16910080), errmsg(errormsg, privilege_to_string(priv)));
      }
      iacls.privileges = iacls.privileges | priv;
    }
  }
  if (rolespecs === null) {
    // Set permissions for myself
    iacls.roleid = GetUserId();
    SetDefaultACLsInSchemas(iacls, nspnames);
  } else {
    // Look up the role OIDs and do permissions checks
    let rolecell: ListCell = null;
    for (let rolecell__state = { l: rolespecs, i: 0 } as ForEachState; rolecell__state.l !== null && rolecell__state.i < rolecell__state.l.length ? (rolecell = ListCell.at(rolecell__state.l.elements, rolecell__state.i), 1) : (rolecell = null, 0); rolecell__state.i++) {
      const rolespec: RoleSpec = rolecell.ptr_value;
      iacls.roleid = get_rolespec_oid(rolespec, false);
      if (!has_privs_of_role(GetUserId(), iacls.roleid)) {
        throw ereport(21, $c, 1077, 'ExecAlterDefaultPrivilegesStmt')(errcode(16797828), errmsg("permission denied to change default privileges"));
      }
      SetDefaultACLsInSchemas(iacls, nspnames);
    }
  }
}

/**
 * Process ALTER DEFAULT PRIVILEGES for a list of target schemas
 *
 * All fields of *iacls except nspid were filled already
 */
export function SetDefaultACLsInSchemas(iacls: InternalDefaultACL, nspnames: List): void {
  if (nspnames === null) {
    // Set database-wide permissions if no schema was specified
    iacls.nspid = InvalidOid;
    SetDefaultACL(iacls);
  } else {
    // Look up the schema OIDs and set permissions for each one
    let nspcell: ListCell = null;
    for (let nspcell__state = { l: nspnames, i: 0 } as ForEachState; nspcell__state.l !== null && nspcell__state.i < nspcell__state.l.length ? (nspcell = ListCell.at(nspcell__state.l.elements, nspcell__state.i), 1) : (nspcell = null, 0); nspcell__state.i++) {
      const nspname: Ptr = nspcell.ptr_value.sval;
      iacls.nspid = get_namespace_oid(nspname, false);
      // We used to insist that the target role have CREATE privileges
      // on the schema, since without that it wouldn't be able to create
      // an object for which these default privileges would apply.
      // However, this check proved to be more confusing than helpful,
      // and it also caused certain database states to not be
      // dumpable/restorable, since revoking CREATE doesn't cause
      // default privileges for the schema to go away.  So now, we just
      // allow the ALTER; if the user lacks CREATE he'll find out when
      // he tries to create an object.
      SetDefaultACL(iacls);
    }
  }
}

/** Create or update a pg_default_acl entry */
export function SetDefaultACL(iacls: InternalDefaultACL): void {
  let this_privileges: AclMode = iacls.privileges;
  let objtype: number = 0;
  let rel: RelationData = null;
  let tuple: HeapTupleData = null;
  let isNew: boolean = false;
  let def_acl: ArrayType = null;
  let old_acl: ArrayType = null;
  let new_acl: ArrayType = null;
  let newtuple: HeapTupleData = null;
  let noldmembers: number = 0;
  let nnewmembers: number = 0;
  const oldmembers = [null] as Arr<Arr<Oid>>;
  const newmembers = [null] as Arr<Arr<Oid>>;
  rel = table_open(DefaultAclRelationId, RowExclusiveLock);
  // The default for a global entry is the hard-wired default ACL for the
  // particular object type.  The default for non-global entries is an empty
  // ACL.  This must be so because global entries replace the hard-wired
  // defaults, while others are added on.
  if (iacls.nspid === 0) {
    def_acl = acldefault(iacls.objtype, iacls.roleid);
  } else {
    def_acl = make_empty_acl();
  }
  // Convert ACL object type to pg_default_acl object type and handle
  // all_privs option
  switch (iacls.objtype) {
    case OBJECT_TABLE:
      objtype = DEFACLOBJ_RELATION;
      if (iacls.all_privs && this_privileges === 0n) {
        this_privileges = 16511n;
      }
      break;
    case OBJECT_SEQUENCE:
      objtype = DEFACLOBJ_SEQUENCE;
      if (iacls.all_privs && this_privileges === 0n) {
        this_privileges = 262n;
      }
      break;
    case OBJECT_FUNCTION:
      objtype = DEFACLOBJ_FUNCTION;
      if (iacls.all_privs && this_privileges === 0n) {
        this_privileges = 128n;
      }
      break;
    case OBJECT_TYPE:
      objtype = DEFACLOBJ_TYPE;
      if (iacls.all_privs && this_privileges === 0n) {
        this_privileges = 256n;
      }
      break;
    case OBJECT_SCHEMA:
      if (iacls.nspid !== 0) {
        throw ereport(21, $c, 1195, 'SetDefaultACL')(errcode(16910080), errmsg("cannot use IN SCHEMA clause when using %s", "GRANT/REVOKE ON SCHEMAS"));
      }
      objtype = DEFACLOBJ_NAMESPACE;
      if (iacls.all_privs && this_privileges === 0n) {
        this_privileges = 768n;
      }
      break;
    case OBJECT_LARGEOBJECT:
      if (iacls.nspid !== 0) {
        throw ereport(21, $c, 1206, 'SetDefaultACL')(errcode(16910080), errmsg("cannot use IN SCHEMA clause when using %s", "GRANT/REVOKE ON LARGE OBJECTS"));
      }
      objtype = DEFACLOBJ_LARGEOBJECT;
      if (iacls.all_privs && this_privileges === 0n) {
        this_privileges = 6n;
      }
      break;
    default:
      throw elog(21, $c, 1216, 'SetDefaultACL')("unrecognized object type: %d", iacls.objtype | 0);
      objtype = 0; // keep compiler quiet
      break;
  }
  // Search for existing row for this object type in catalog
  tuple = SearchSysCache3(DEFACLROLENSPOBJ, ObjectIdGetDatum(iacls.roleid), ObjectIdGetDatum(iacls.nspid), CharGetDatum(objtype));
  if (tuple !== null) {
    let aclDatum: Datum = 0;
    const isNull = [false];
    aclDatum = SysCacheGetAttr(DEFACLROLENSPOBJ, tuple, Anum_pg_default_acl_defaclacl, isNull);
    if (!isNull[0]) {
      old_acl = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(aclDatum)));
    } else {
      old_acl = null; // this case shouldn't happen, probably
    }
    isNew = false;
  } else {
    old_acl = null;
    isNew = true;
  }
  if (old_acl !== null) {
    // We need the members of both old and new ACLs so we can correct the
    // shared dependency information.  Collect data before
    // merge_acl_with_grant throws away old_acl.
    noldmembers = aclmembers(old_acl, oldmembers);
  } else {
    // If no or null entry, start with the default ACL value
    old_acl = aclcopy(def_acl);
    // There are no old member roles according to the catalogs
    noldmembers = 0;
    oldmembers[0] = null;
  }
  // Generate new ACL.  Grantor of rights is always the same as the target
  // role.
  new_acl = merge_acl_with_grant(old_acl, iacls.is_grant, iacls.grant_option, iacls.behavior, iacls.grantees, this_privileges, iacls.roleid, iacls.roleid);
  // If the result is the same as the default value, we do not need an
  // explicit pg_default_acl entry, and should in fact remove the entry if
  // it exists.  Must sort both arrays to compare properly.
  aclitemsort(new_acl);
  aclitemsort(def_acl);
  if (aclequal(new_acl, def_acl)) {
    // delete old entry, if indeed there is one
    if (!isNew) {
      const myself = new ObjectAddress();
      // The dependency machinery will take care of removing all
      // associated dependency entries.  We use DROP_RESTRICT since
      // there shouldn't be anything depending on this entry.
      myself.classId = DefaultAclRelationId;
      myself.objectId = FormData_pg_default_acl.of(GETSTRUCT(tuple)).oid;
      myself.objectSubId = 0;
      performDeletion(myself, DROP_RESTRICT, 0);
    }
  } else {
    let defAclOid: Oid = 0;
    const nulls = padArray(newArray(5, false), [false]);
    const values = padArray(newArray<Datum>(5, 0), [0]);
    if (isNew) {
      // insert new entry
      defAclOid = GetNewOidWithIndex(rel, DefaultAclOidIndexId, Anum_pg_default_acl_oid);
      values[Anum_pg_default_acl_oid - 1] = ObjectIdGetDatum(defAclOid);
      values[Anum_pg_default_acl_defaclrole - 1] = ObjectIdGetDatum(iacls.roleid);
      values[Anum_pg_default_acl_defaclnamespace - 1] = ObjectIdGetDatum(iacls.nspid);
      values[Anum_pg_default_acl_defaclobjtype - 1] = CharGetDatum(objtype);
      values[Anum_pg_default_acl_defaclacl - 1] = new_acl ?? 0;
      newtuple = heap_form_tuple(rel.rd_att, values, nulls);
      CatalogTupleInsert(rel, newtuple);
    } else {
      defAclOid = FormData_pg_default_acl.of(GETSTRUCT(tuple)).oid;
      // update existing entry
      values[Anum_pg_default_acl_defaclacl - 1] = new_acl ?? 0;
      const replaces = padArray(newArray(5, false), [false]);
      replaces[Anum_pg_default_acl_defaclacl - 1] = true;
      newtuple = heap_modify_tuple(tuple, rel.rd_att, values, nulls, replaces);
      CatalogTupleUpdate(rel, newtuple.t_self, newtuple);
    }
    // these dependencies don't change in an update
    if (isNew) {
      // dependency on role
      recordDependencyOnOwner(DefaultAclRelationId, defAclOid, iacls.roleid);
      // dependency on namespace
      if (iacls.nspid !== 0) {
        const myself = new ObjectAddress();
        myself.classId = DefaultAclRelationId;
        myself.objectId = defAclOid;
        myself.objectSubId = 0;
        const referenced = new ObjectAddress();
        referenced.classId = NamespaceRelationId;
        referenced.objectId = iacls.nspid;
        referenced.objectSubId = 0;
        recordDependencyOn(myself, referenced, DEPENDENCY_AUTO);
      }
    }
    // Update the shared dependency ACL info
    nnewmembers = aclmembers(new_acl, newmembers);
    updateAclDependencies(DefaultAclRelationId, defAclOid, 0, iacls.roleid, noldmembers, oldmembers[0], nnewmembers, newmembers[0]);
    if (isNew) {
      if (object_access_hook) {
        RunObjectPostCreateHook(826, defAclOid, 0, false);
      }
    } else {
      if (object_access_hook) {
        RunObjectPostAlterHook(826, defAclOid, 0, 0, false);
      }
    }
  }
  if (tuple !== null) {
    ReleaseSysCache(tuple);
  }
  table_close(rel, RowExclusiveLock);
  // prevent error when processing duplicate objects
  CommandCounterIncrement();
}

/**
 * RemoveRoleFromObjectACL
 *
 * Used by shdepDropOwned to remove mentions of a role in ACLs.
 *
 * Notice that this doesn't accept an objsubid parameter, which is a bit bogus
 * since the pg_shdepend record that caused us to call it certainly had one.
 * If, for example, pg_shdepend records the existence of a permission on
 * mytable.mycol, this function will effectively issue a REVOKE ALL ON TABLE
 * mytable.  That gets the job done because (per SQL spec) such a REVOKE also
 * revokes per-column permissions.  We could not recreate a situation where
 * the role has table-level but not column-level permissions; but it's okay
 * (for now anyway) because this is only used when we're dropping the role
 * and so all its permissions everywhere must go away.  At worst it's a bit
 * inefficient if the role has column permissions on several columns of the
 * same table.
 */
export function RemoveRoleFromObjectACL(roleid: Oid, classid: Oid, objid: Oid): void {
  if (classid === DefaultAclRelationId) {
    let pg_default_acl_tuple: FormData_pg_default_acl = null;
    let rel: RelationData = null;
    let scan: SysScanDescData = null;
    let tuple: HeapTupleData = null;
    // first fetch info needed by SetDefaultACL
    rel = table_open(DefaultAclRelationId, AccessShareLock);
    const skey = allocArray(ScanKeyData, 1);
    ScanKeyInit(skey[0], Anum_pg_default_acl_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(objid));
    scan = systable_beginscan(rel, DefaultAclOidIndexId, true, null, 1, firstOf(skey));
    tuple = systable_getnext(scan);
    if (tuple === null) {
      throw elog(21, $c, 1434, 'RemoveRoleFromObjectACL')("could not find tuple for default ACL %u", objid);
    }
    pg_default_acl_tuple = FormData_pg_default_acl.of(GETSTRUCT(tuple));
    const iacls = new InternalDefaultACL();
    iacls.roleid = pg_default_acl_tuple.defaclrole;
    iacls.nspid = pg_default_acl_tuple.defaclnamespace;
    switch (pg_default_acl_tuple.defaclobjtype) {
      case DEFACLOBJ_RELATION:
        iacls.objtype = OBJECT_TABLE;
        break;
      case DEFACLOBJ_SEQUENCE:
        iacls.objtype = OBJECT_SEQUENCE;
        break;
      case DEFACLOBJ_FUNCTION:
        iacls.objtype = OBJECT_FUNCTION;
        break;
      case DEFACLOBJ_TYPE:
        iacls.objtype = OBJECT_TYPE;
        break;
      case DEFACLOBJ_NAMESPACE:
        iacls.objtype = OBJECT_SCHEMA;
        break;
      case DEFACLOBJ_LARGEOBJECT:
        iacls.objtype = OBJECT_LARGEOBJECT;
        break;
      default:
        // Shouldn't get here
        throw elog(21, $c, 1463, 'RemoveRoleFromObjectACL')("unexpected default ACL type: %d", pg_default_acl_tuple.defaclobjtype);
        break;
    }
    systable_endscan(scan);
    table_close(rel, AccessShareLock);
    iacls.is_grant = false;
    iacls.all_privs = true;
    iacls.privileges = 0n;
    iacls.grantees = list_make1_impl(T_OidList, list_make_oid_cell(roleid));
    iacls.grant_option = false;
    iacls.grantor = null;
    iacls.behavior = DROP_CASCADE;
    // Do it
    SetDefaultACL(iacls);
  } else {
    const istmt = new InternalGrant();
    switch (classid) {
      case RelationRelationId:
        // it's OK to use TABLE for a sequence
        istmt.objtype = OBJECT_TABLE;
        break;
      case DatabaseRelationId:
        istmt.objtype = OBJECT_DATABASE;
        break;
      case TypeRelationId:
        istmt.objtype = OBJECT_TYPE;
        break;
      case ProcedureRelationId:
        istmt.objtype = OBJECT_ROUTINE;
        break;
      case LanguageRelationId:
        istmt.objtype = OBJECT_LANGUAGE;
        break;
      case LargeObjectRelationId:
        istmt.objtype = OBJECT_LARGEOBJECT;
        break;
      case NamespaceRelationId:
        istmt.objtype = OBJECT_SCHEMA;
        break;
      case TableSpaceRelationId:
        istmt.objtype = OBJECT_TABLESPACE;
        break;
      case ForeignServerRelationId:
        istmt.objtype = OBJECT_FOREIGN_SERVER;
        break;
      case ForeignDataWrapperRelationId:
        istmt.objtype = OBJECT_FDW;
        break;
      case ParameterAclRelationId:
        istmt.objtype = OBJECT_PARAMETER_ACL;
        break;
      default:
        throw elog(21, $c, 1523, 'RemoveRoleFromObjectACL')("unexpected object class %u", classid);
        break;
    }
    istmt.is_grant = false;
    istmt.objects = list_make1_impl(T_OidList, list_make_oid_cell(objid));
    istmt.all_privs = true;
    istmt.privileges = 0n;
    istmt.col_privs = null;
    istmt.grantees = list_make1_impl(T_OidList, list_make_oid_cell(roleid));
    istmt.grant_option = false;
    istmt.grantor = null;
    istmt.behavior = DROP_CASCADE;
    ExecGrantStmt_oids(istmt);
  }
}

/**
 * expand_col_privileges
 *
 * OR the specified privilege(s) into per-column array entries for each
 * specified attribute.  The per-column array is indexed starting at
 * FirstLowInvalidHeapAttributeNumber, up to relation's last attribute.
 */
export function expand_col_privileges(colnames: List, table_oid: Oid, this_privileges: AclMode, col_privileges: Arr<AclMode>, num_col_privileges: number): void {
  let cell: ListCell = null;
  for (let cell__state = { l: colnames, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const colname: Ptr = cell.ptr_value.sval;
    let attnum: AttrNumber = 0;
    attnum = get_attnum(table_oid, colname);
    if (attnum === InvalidAttrNumber) {
      throw ereport(21, $c, 1563, 'expand_col_privileges')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", colname, get_rel_name(table_oid)));
    }
    attnum = toInt16(attnum - FirstLowInvalidHeapAttributeNumber);
    if (attnum <= 0 || attnum >= num_col_privileges) {
      throw elog(21, $c, 1569, 'expand_col_privileges')("column number out of range"); // safety check
    }
    col_privileges[attnum] = col_privileges[attnum] | this_privileges;
  }
}

/**
 * expand_all_col_privileges
 *
 * OR the specified privilege(s) into per-column array entries for each valid
 * attribute of a relation.  The per-column array is indexed starting at
 * FirstLowInvalidHeapAttributeNumber, up to relation's last attribute.
 */
export function expand_all_col_privileges(table_oid: Oid, classForm: FormData_pg_class, this_privileges: AclMode, col_privileges: Arr<AclMode>, num_col_privileges: number): void {
  let curr_att: AttrNumber = 0;
  for (curr_att = FirstLowInvalidHeapAttributeNumber + 1; curr_att <= classForm.relnatts; curr_att++) {
    let attTuple: HeapTupleData = null;
    let isdropped: boolean = false;
    if (curr_att === InvalidAttrNumber) {
      continue;
    }
    // Views don't have any system columns at all
    if (classForm.relkind === RELKIND_VIEW && curr_att < 0) {
      continue;
    }
    attTuple = SearchSysCache2(ATTNUM, ObjectIdGetDatum(table_oid), Int16GetDatum(curr_att));
    if (attTuple === null) {
      throw elog(21, $c, 1608, 'expand_all_col_privileges')("cache lookup failed for attribute %d of relation %u", curr_att, table_oid);
    }
    isdropped = FormData_pg_attribute.of(GETSTRUCT(attTuple)).attisdropped;
    ReleaseSysCache(attTuple);
    // ignore dropped columns
    if (isdropped) {
      continue;
    }
    col_privileges[curr_att - FirstLowInvalidHeapAttributeNumber] = col_privileges[curr_att - FirstLowInvalidHeapAttributeNumber] | this_privileges;
  }
}

/**
 * This processes attributes, but expects to be called from
 * ExecGrant_Relation, not directly from ExecuteGrantStmt.
 */
export function ExecGrant_Attribute(istmt: InternalGrant, relOid: Oid, relname: Ptr, attnum: AttrNumber, ownerId: Oid, col_privileges: AclMode, attRelation: RelationData, old_rel_acl: ArrayType): void {
  let attr_tuple: HeapTupleData = null;
  let pg_attribute_tuple: FormData_pg_attribute = null;
  let old_acl: ArrayType = null;
  let new_acl: ArrayType = null;
  let merged_acl: ArrayType = null;
  let aclDatum: Datum = 0;
  const isNull = [false];
  const grantorId = [0];
  const avail_goptions = [0n];
  let need_update: boolean = false;
  let newtuple: HeapTupleData = null;
  let noldmembers: number = 0;
  let nnewmembers: number = 0;
  const oldmembers = [null] as Arr<Arr<Oid>>;
  const newmembers = [null] as Arr<Arr<Oid>>;
  attr_tuple = SearchSysCache2(ATTNUM, ObjectIdGetDatum(relOid), Int16GetDatum(attnum));
  if (attr_tuple === null) {
    throw elog(21, $c, 1655, 'ExecGrant_Attribute')("cache lookup failed for attribute %d of relation %u", attnum, relOid);
  }
  pg_attribute_tuple = FormData_pg_attribute.of(GETSTRUCT(attr_tuple));
  // Get working copy of existing ACL. If there's no ACL, substitute the
  // proper default.
  aclDatum = SysCacheGetAttr(ATTNUM, attr_tuple, Anum_pg_attribute_attacl, isNull);
  if (isNull[0]) {
    old_acl = acldefault(OBJECT_COLUMN, ownerId);
    // There are no old member roles according to the catalogs
    noldmembers = 0;
    oldmembers[0] = null;
  } else {
    old_acl = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(aclDatum)));
    // Get the roles mentioned in the existing ACL
    noldmembers = aclmembers(old_acl, oldmembers);
  }
  // In select_best_grantor we should consider existing table-level ACL bits
  // as well as the per-column ACL.  Build a new ACL that is their
  // concatenation.  (This is a bit cheap and dirty compared to merging them
  // properly with no duplications, but it's all we need here.)
  merged_acl = aclconcat(old_rel_acl, old_acl);
  // Determine ID to do the grant as, and available grant options
  select_best_grantor(istmt.grantor, col_privileges, merged_acl, ownerId, grantorId, avail_goptions);
  pfree(merged_acl);
  // Restrict the privileges to what we can actually grant, and emit the
  // standards-mandated warning and error messages.  Note: we don't track
  // whether the user actually used the ALL PRIVILEGES(columns) syntax for
  // each column; we just approximate it by whether all the possible
  // privileges are specified now.  Since the all_privs flag only determines
  // whether a warning is issued, this seems close enough.
  col_privileges = restrict_and_check_grant(istmt.is_grant, avail_goptions[0], col_privileges === 39n, col_privileges, relOid, grantorId[0], OBJECT_COLUMN, relname, attnum, pg_attribute_tuple.attname.data);
  // Generate new ACL.
  new_acl = merge_acl_with_grant(old_acl, istmt.is_grant, istmt.grant_option, istmt.behavior, istmt.grantees, col_privileges, grantorId[0], ownerId);
  // We need the members of both old and new ACLs so we can correct the
  // shared dependency information.
  nnewmembers = aclmembers(new_acl, newmembers);
  const nulls = padArray(newArray(25, false), [false]);
  const values = padArray(newArray<Datum>(25, 0), [0]);
  // finished building new ACL value, now insert it
  // If the updated ACL is empty, we can set attacl to null, and maybe even
  // avoid an update of the pg_attribute row.  This is worth testing because
  // we'll come through here multiple times for any relation-level REVOKE,
  // even if there were never any column GRANTs.  Note we are assuming that
  // the "default" ACL state for columns is empty.
  if (readI32(new_acl.$add(ArrayType.$size)) > 0) {
    values[Anum_pg_attribute_attacl - 1] = new_acl ?? 0;
    need_update = true;
  } else {
    nulls[Anum_pg_attribute_attacl - 1] = true;
    need_update = !isNull[0];
  }
  const replaces = padArray(newArray(25, false), [false]);
  replaces[Anum_pg_attribute_attacl - 1] = true;
  if (need_update) {
    newtuple = heap_modify_tuple(attr_tuple, attRelation.rd_att, values, nulls, replaces);
    CatalogTupleUpdate(attRelation, newtuple.t_self, newtuple);
    // Update initial privileges for extensions
    recordExtensionInitPriv(relOid, RelationRelationId, attnum, readI32(new_acl.$add(ArrayType.$size)) > 0 ? new_acl : null);
    // Update the shared dependency ACL info
    updateAclDependencies(RelationRelationId, relOid, attnum, ownerId, noldmembers, oldmembers[0], nnewmembers, newmembers[0]);
  }
  pfree(new_acl);
  ReleaseSysCache(attr_tuple);
}

/** This processes both sequences and non-sequences. */
export function ExecGrant_Relation(istmt: InternalGrant): void {
  let relation: RelationData = null;
  let attRelation: RelationData = null;
  let cell: ListCell = null;
  relation = table_open(RelationRelationId, RowExclusiveLock);
  attRelation = table_open(AttributeRelationId, RowExclusiveLock);
  for (let cell__state = { l: istmt.objects, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const relOid: Oid = cell.oid_value;
    let aclDatum: Datum = 0;
    let pg_class_tuple: FormData_pg_class = null;
    const isNull = [false];
    let this_privileges: AclMode = 0n;
    let col_privileges: Arr<AclMode> = null;
    let num_col_privileges: number = 0;
    let have_col_privileges: boolean = false;
    let old_acl: ArrayType = null;
    let old_rel_acl: ArrayType = null;
    let noldmembers: number = 0;
    const oldmembers = [null] as Arr<Arr<Oid>>;
    let ownerId: Oid = 0;
    let tuple: HeapTupleData = null;
    let cell_colprivs: ListCell = null;
    tuple = SearchSysCacheLocked1(RELOID, ObjectIdGetDatum(relOid));
    if (tuple === null) {
      throw elog(21, $c, 1802, 'ExecGrant_Relation')("cache lookup failed for relation %u", relOid);
    }
    pg_class_tuple = FormData_pg_class.of(GETSTRUCT(tuple));
    // Not sensible to grant on an index
    if (pg_class_tuple.relkind === RELKIND_INDEX || pg_class_tuple.relkind === RELKIND_PARTITIONED_INDEX) {
      throw ereport(21, $c, 1808, 'ExecGrant_Relation')(errcode(151027844), errmsg("\"%s\" is an index", pg_class_tuple.relname.data));
    }
    // Composite types aren't tables either
    if (pg_class_tuple.relkind === RELKIND_COMPOSITE_TYPE) {
      throw ereport(21, $c, 1815, 'ExecGrant_Relation')(errcode(151027844), errmsg("\"%s\" is a composite type", pg_class_tuple.relname.data));
    }
    // Used GRANT SEQUENCE on a non-sequence?
    if (istmt.objtype === OBJECT_SEQUENCE && pg_class_tuple.relkind !== RELKIND_SEQUENCE) {
      throw ereport(21, $c, 1823, 'ExecGrant_Relation')(errcode(151027844), errmsg("\"%s\" is not a sequence", pg_class_tuple.relname.data));
    }
    // Adjust the default permissions based on object type
    if (istmt.all_privs && istmt.privileges === 0n) {
      if (pg_class_tuple.relkind === RELKIND_SEQUENCE) {
        this_privileges = 262n;
      } else {
        this_privileges = 16511n;
      }
    } else {
      this_privileges = istmt.privileges;
    }
    // The GRANT TABLE syntax can be used for sequences and non-sequences,
    // so we have to look at the relkind to determine the supported
    // permissions.  The OR of table and sequence permissions were already
    // checked.
    if (istmt.objtype === OBJECT_TABLE) {
      if (pg_class_tuple.relkind === RELKIND_SEQUENCE) {
        // For backward compatibility, just throw a warning for
        // invalid sequence permissions when using the non-sequence
        // GRANT syntax.
        if (this_privileges & 18446744073709551353n) {
          // Mention the object name because the user needs to know
          // which operations succeeded.  This is required because
          // WARNING allows the command to continue.
          ereport(19, $c, 1861, 'ExecGrant_Relation')?.(errcode(16910080), errmsg("sequence \"%s\" only supports USAGE, SELECT, and UPDATE privileges", pg_class_tuple.relname.data));
          this_privileges = this_privileges & 262n;
        }
      } else {
        if (this_privileges & 18446744073709535104n) {
          // USAGE is the only permission supported by sequences but
          // not by non-sequences.  Don't mention the object name
          // because we didn't in the combined TABLE | SEQUENCE
          // check.
          throw ereport(21, $c, 1878, 'ExecGrant_Relation')(errcode(16910080), errmsg("invalid privilege type %s for table", "USAGE"));
        }
      }
    }
    // Set up array in which we'll accumulate any column privilege bits
    // that need modification.  The array is indexed such that entry [0]
    // corresponds to FirstLowInvalidHeapAttributeNumber.
    num_col_privileges = pg_class_tuple.relnatts - FirstLowInvalidHeapAttributeNumber + 1;
    col_privileges = numbers(BigUint64Array, num_col_privileges);
    have_col_privileges = false;
    // If we are revoking relation privileges that are also column
    // privileges, we must implicitly revoke them from each column too,
    // per SQL spec.  (We don't need to implicitly add column privileges
    // during GRANT because the permissions-checking code always checks
    // both relation and per-column privileges.)
    if (!istmt.is_grant && (this_privileges & 39n) !== 0n) {
      expand_all_col_privileges(relOid, pg_class_tuple, this_privileges & 39n, col_privileges, num_col_privileges);
      have_col_privileges = true;
    }
    // Get owner ID and working copy of existing ACL. If there's no ACL,
    // substitute the proper default.
    ownerId = pg_class_tuple.relowner;
    aclDatum = SysCacheGetAttr(RELOID, tuple, Anum_pg_class_relacl, isNull);
    if (isNull[0]) {
      switch (pg_class_tuple.relkind) {
        case RELKIND_SEQUENCE:
          old_acl = acldefault(OBJECT_SEQUENCE, ownerId);
          break;
        default:
          old_acl = acldefault(OBJECT_TABLE, ownerId);
          break;
      }
      // There are no old member roles according to the catalogs
      noldmembers = 0;
      oldmembers[0] = null;
    } else {
      old_acl = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(aclDatum)));
      // Get the roles mentioned in the existing ACL
      noldmembers = aclmembers(old_acl, oldmembers);
    }
    // Need an extra copy of original rel ACL for column handling
    old_rel_acl = aclcopy(old_acl);
    // Handle relation-level privileges, if any were specified
    if (this_privileges !== 0n) {
      const avail_goptions = [0n];
      let new_acl: ArrayType = null;
      const grantorId = [0];
      let newtuple: HeapTupleData = null;
      let nnewmembers: number = 0;
      const newmembers = [null] as Arr<Arr<Oid>>;
      let objtype: ObjectType = 0;
      // Determine ID to do the grant as, and available grant options
      select_best_grantor(istmt.grantor, this_privileges, old_acl, ownerId, grantorId, avail_goptions);
      switch (pg_class_tuple.relkind) {
        case RELKIND_SEQUENCE:
          objtype = OBJECT_SEQUENCE;
          break;
        default:
          objtype = OBJECT_TABLE;
          break;
      }
      // Restrict the privileges to what we can actually grant, and emit
      // the standards-mandated warning and error messages.
      this_privileges = restrict_and_check_grant(istmt.is_grant, avail_goptions[0], istmt.all_privs, this_privileges, relOid, grantorId[0], objtype, pg_class_tuple.relname.data, 0, null);
      // Generate new ACL.
      new_acl = merge_acl_with_grant(old_acl, istmt.is_grant, istmt.grant_option, istmt.behavior, istmt.grantees, this_privileges, grantorId[0], ownerId);
      // We need the members of both old and new ACLs so we can correct
      // the shared dependency information.
      nnewmembers = aclmembers(new_acl, newmembers);
      const replaces = padArray(newArray(34, false), [false]);
      // finished building new ACL value, now insert it
      replaces[Anum_pg_class_relacl - 1] = true;
      const values = padArray(newArray<Datum>(34, 0), [0]);
      values[Anum_pg_class_relacl - 1] = new_acl ?? 0;
      const nulls = padArray(newArray(34, false), [false]);
      newtuple = heap_modify_tuple(tuple, relation.rd_att, values, nulls, replaces);
      CatalogTupleUpdate(relation, newtuple.t_self, newtuple);
      UnlockTuple(relation, tuple.t_self, InplaceUpdateTupleLock);
      // Update initial privileges for extensions
      recordExtensionInitPriv(relOid, RelationRelationId, 0, new_acl);
      // Update the shared dependency ACL info
      updateAclDependencies(RelationRelationId, relOid, 0, ownerId, noldmembers, oldmembers[0], nnewmembers, newmembers[0]);
      pfree(new_acl);
    } else {
      UnlockTuple(relation, tuple.t_self, InplaceUpdateTupleLock);
    }
    // Handle column-level privileges, if any were specified or implied.
    // We first expand the user-specified column privileges into the
    // array, and then iterate over all nonempty array entries.
    for (let cell_colprivs__state = { l: istmt.col_privs, i: 0 } as ForEachState; cell_colprivs__state.l !== null && cell_colprivs__state.i < cell_colprivs__state.l.length ? (cell_colprivs = ListCell.at(cell_colprivs__state.l.elements, cell_colprivs__state.i), 1) : (cell_colprivs = null, 0); cell_colprivs__state.i++) {
      const col_privs: AccessPriv = cell_colprivs.ptr_value;
      if (col_privs.priv_name === null) {
        this_privileges = 39n;
      } else {
        this_privileges = string_to_privilege(col_privs.priv_name);
      }
      if (this_privileges & 18446744073709551576n) {
        throw ereport(21, $c, 2043, 'ExecGrant_Relation')(errcode(16910080), errmsg("invalid privilege type %s for column", privilege_to_string(this_privileges)));
      }
      if (pg_class_tuple.relkind === RELKIND_SEQUENCE && (this_privileges & 18446744073709551613n) !== 0n) {
        // The only column privilege allowed on sequences is SELECT.
        // This is a warning not error because we do it that way for
        // relation-level privileges.
        ereport(19, $c, 2056, 'ExecGrant_Relation')?.(errcode(16910080), errmsg("sequence \"%s\" only supports SELECT column privileges", pg_class_tuple.relname.data));
        this_privileges = this_privileges & 2n;
      }
      expand_col_privileges(col_privs.cols, relOid, this_privileges, col_privileges, num_col_privileges);
      have_col_privileges = true;
    }
    if (have_col_privileges) {
      let i: AttrNumber = 0;
      for (i = 0; i < num_col_privileges; i++) {
        if (col_privileges[i] === 0n) {
          continue;
        }
        ExecGrant_Attribute(istmt, relOid, pg_class_tuple.relname.data, toInt16(i + FirstLowInvalidHeapAttributeNumber), ownerId, col_privileges[i], attRelation, old_rel_acl);
      }
    }
    pfree(old_rel_acl);
    pfree(typed(col_privileges, "u64"));
    ReleaseSysCache(tuple);
    // prevent error when processing duplicate objects
    CommandCounterIncrement();
  }
  table_close(attRelation, RowExclusiveLock);
  table_close(relation, RowExclusiveLock);
}

export function ExecGrant_common(istmt: InternalGrant, classid: Oid, default_privs: AclMode, object_check: (a0: InternalGrant, a1: HeapTupleData) => void): void {
  let cacheid: SysCacheIdentifier = 0;
  let relation: RelationData = null;
  let cell: ListCell = null;
  if (istmt.all_privs && istmt.privileges === 0n) {
    istmt.privileges = default_privs;
  }
  cacheid = get_object_catcache_oid(classid);
  relation = table_open(classid, RowExclusiveLock);
  for (let cell__state = { l: istmt.objects, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const objectid: Oid = cell.oid_value;
    let aclDatum: Datum = 0;
    let nameDatum: Datum = 0;
    const isNull = [false];
    const avail_goptions = [0n];
    let this_privileges: AclMode = 0n;
    let old_acl: ArrayType = null;
    let new_acl: ArrayType = null;
    const grantorId = [0];
    let ownerId: Oid = 0;
    let tuple: HeapTupleData = null;
    let newtuple: HeapTupleData = null;
    const values: Arr<Datum> = newArray<Datum>(relation.rd_att.natts, 0);
    const nulls: Arr<boolean> = newArray(relation.rd_att.natts, false);
    const replaces: Arr<boolean> = newArray(relation.rd_att.natts, false);
    let noldmembers: number = 0;
    let nnewmembers: number = 0;
    const oldmembers = [null] as Arr<Arr<Oid>>;
    const newmembers = [null] as Arr<Arr<Oid>>;
    tuple = SearchSysCacheLocked1(cacheid, ObjectIdGetDatum(objectid));
    if (tuple === null) {
      throw elog(21, $c, 2142, 'ExecGrant_common')("cache lookup failed for %s %u", get_object_class_descr(classid), objectid);
    }
    // Additional object-type-specific checks
    if (object_check) {
      object_check(istmt, tuple);
    }
    // Get owner ID and working copy of existing ACL. If there's no ACL,
    // substitute the proper default.
    ownerId = DatumGetObjectId(SysCacheGetAttrNotNull(cacheid, tuple, get_object_attnum_owner(classid)));
    aclDatum = SysCacheGetAttr(cacheid, tuple, get_object_attnum_acl(classid), isNull);
    if (isNull[0]) {
      old_acl = acldefault(get_object_type(classid, objectid), ownerId);
      // There are no old member roles according to the catalogs
      noldmembers = 0;
      oldmembers[0] = null;
    } else {
      old_acl = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(aclDatum)));
      // Get the roles mentioned in the existing ACL
      noldmembers = aclmembers(old_acl, oldmembers);
    }
    // Determine ID to do the grant as, and available grant options
    select_best_grantor(istmt.grantor, istmt.privileges, old_acl, ownerId, grantorId, avail_goptions);
    nameDatum = SysCacheGetAttrNotNull(cacheid, tuple, get_object_attnum_name(classid));
    // Restrict the privileges to what we can actually grant, and emit the
    // standards-mandated warning and error messages.
    this_privileges = restrict_and_check_grant(istmt.is_grant, avail_goptions[0], istmt.all_privs, istmt.privileges, objectid, grantorId[0], get_object_type(classid, objectid), DatumGetName(nameDatum).data, 0, null);
    // Generate new ACL.
    new_acl = merge_acl_with_grant(old_acl, istmt.is_grant, istmt.grant_option, istmt.behavior, istmt.grantees, this_privileges, grantorId[0], ownerId);
    // We need the members of both old and new ACLs so we can correct the
    // shared dependency information.
    nnewmembers = aclmembers(new_acl, newmembers);
    // finished building new ACL value, now insert it
    replaces[get_object_attnum_acl(classid) - 1] = true;
    values[get_object_attnum_acl(classid) - 1] = new_acl ?? 0;
    newtuple = heap_modify_tuple(tuple, relation.rd_att, values, nulls, replaces);
    CatalogTupleUpdate(relation, newtuple.t_self, newtuple);
    UnlockTuple(relation, tuple.t_self, InplaceUpdateTupleLock);
    // Update initial privileges for extensions
    recordExtensionInitPriv(objectid, classid, 0, new_acl);
    // Update the shared dependency ACL info
    updateAclDependencies(classid, objectid, 0, ownerId, noldmembers, oldmembers[0], nnewmembers, newmembers[0]);
    ReleaseSysCache(tuple);
    pfree(new_acl);
    // prevent error when processing duplicate objects
    CommandCounterIncrement();
  }
  table_close(relation, RowExclusiveLock);
}

export function ExecGrant_Language_check(istmt: InternalGrant, tuple: HeapTupleData): void {
  let pg_language_tuple: FormData_pg_language = null;
  pg_language_tuple = FormData_pg_language.of(GETSTRUCT(tuple));
  if (!pg_language_tuple.lanpltrusted) {
    throw ereport(21, $c, 2247, 'ExecGrant_Language_check')(errcode(151027844), errmsg("language \"%s\" is not trusted", pg_language_tuple.lanname.data), errdetail("GRANT and REVOKE are not allowed on untrusted languages, because only superusers can use untrusted languages."));
  }
}

export function ExecGrant_Largeobject(istmt: InternalGrant): void {
  let relation: RelationData = null;
  let cell: ListCell = null;
  if (istmt.all_privs && istmt.privileges === 0n) {
    istmt.privileges = 6n;
  }
  relation = table_open(LargeObjectMetadataRelationId, RowExclusiveLock);
  for (let cell__state = { l: istmt.objects, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const loid: Oid = cell.oid_value;
    let form_lo_meta: FormData_pg_largeobject_metadata = null;
    let aclDatum: Datum = 0;
    const isNull = [false];
    const avail_goptions = [0n];
    let this_privileges: AclMode = 0n;
    let old_acl: ArrayType = null;
    let new_acl: ArrayType = null;
    const grantorId = [0];
    let ownerId: Oid = 0;
    let newtuple: HeapTupleData = null;
    let noldmembers: number = 0;
    let nnewmembers: number = 0;
    const oldmembers = [null] as Arr<Arr<Oid>>;
    const newmembers = [null] as Arr<Arr<Oid>>;
    let scan: SysScanDescData = null;
    let tuple: HeapTupleData = null;
    const entry = allocArray(ScanKeyData, 1);
    // There's no syscache for pg_largeobject_metadata
    ScanKeyInit(entry[0], Anum_pg_largeobject_metadata_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(loid));
    scan = systable_beginscan(relation, LargeObjectMetadataOidIndexId, true, null, 1, firstOf(entry));
    tuple = systable_getnext(scan);
    if (tuple === null) {
      throw elog(21, $c, 2304, 'ExecGrant_Largeobject')("could not find tuple for large object %u", loid);
    }
    form_lo_meta = FormData_pg_largeobject_metadata.of(GETSTRUCT(tuple));
    // Get owner ID and working copy of existing ACL. If there's no ACL,
    // substitute the proper default.
    ownerId = form_lo_meta.lomowner;
    aclDatum = heap_getattr(tuple, Anum_pg_largeobject_metadata_lomacl, relation.rd_att, isNull);
    if (isNull[0]) {
      old_acl = acldefault(OBJECT_LARGEOBJECT, ownerId);
      // There are no old member roles according to the catalogs
      noldmembers = 0;
      oldmembers[0] = null;
    } else {
      old_acl = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(aclDatum)));
      // Get the roles mentioned in the existing ACL
      noldmembers = aclmembers(old_acl, oldmembers);
    }
    // Determine ID to do the grant as, and available grant options
    select_best_grantor(istmt.grantor, istmt.privileges, old_acl, ownerId, grantorId, avail_goptions);
    const loname = newBytes(64);
    // Restrict the privileges to what we can actually grant, and emit the
    // standards-mandated warning and error messages.
    pg_snprintf(loname, 64, "large object %u", loid);
    this_privileges = restrict_and_check_grant(istmt.is_grant, avail_goptions[0], istmt.all_privs, istmt.privileges, loid, grantorId[0], OBJECT_LARGEOBJECT, loname, 0, null);
    // Generate new ACL.
    new_acl = merge_acl_with_grant(old_acl, istmt.is_grant, istmt.grant_option, istmt.behavior, istmt.grantees, this_privileges, grantorId[0], ownerId);
    // We need the members of both old and new ACLs so we can correct the
    // shared dependency information.
    nnewmembers = aclmembers(new_acl, newmembers);
    const replaces = padArray(newArray(3, false), [false]);
    // finished building new ACL value, now insert it
    replaces[Anum_pg_largeobject_metadata_lomacl - 1] = true;
    const values = padArray(newArray<Datum>(3, 0), [0]);
    values[Anum_pg_largeobject_metadata_lomacl - 1] = new_acl ?? 0;
    const nulls = padArray(newArray(3, false), [false]);
    newtuple = heap_modify_tuple(tuple, relation.rd_att, values, nulls, replaces);
    CatalogTupleUpdate(relation, newtuple.t_self, newtuple);
    // Update initial privileges for extensions
    recordExtensionInitPriv(loid, LargeObjectRelationId, 0, new_acl);
    // Update the shared dependency ACL info
    updateAclDependencies(LargeObjectRelationId, form_lo_meta.oid, 0, ownerId, noldmembers, oldmembers[0], nnewmembers, newmembers[0]);
    systable_endscan(scan);
    pfree(new_acl);
    // prevent error when processing duplicate objects
    CommandCounterIncrement();
  }
  table_close(relation, RowExclusiveLock);
}

export function ExecGrant_Type_check(istmt: InternalGrant, tuple: HeapTupleData): void {
  let pg_type_tuple: FormData_pg_type = null;
  pg_type_tuple = FormData_pg_type.of(GETSTRUCT(tuple));
  // Disallow GRANT on dependent types
  if (pg_type_tuple.typelem !== 0 && pg_type_tuple.typsubscript === 6179) {
    throw ereport(21, $c, 2400, 'ExecGrant_Type_check')(errcode(16910080), errmsg("cannot set privileges of array types"), errhint("Set the privileges of the element type instead."));
  }
  if (pg_type_tuple.typtype === TYPTYPE_MULTIRANGE) {
    throw ereport(21, $c, 2405, 'ExecGrant_Type_check')(errcode(16910080), errmsg("cannot set privileges of multirange types"), errhint("Set the privileges of the range type instead."));
  }
}

export function ExecGrant_Parameter(istmt: InternalGrant): void {
  let relation: RelationData = null;
  let cell: ListCell = null;
  if (istmt.all_privs && istmt.privileges === 0n) {
    istmt.privileges = 12288n;
  }
  relation = table_open(ParameterAclRelationId, RowExclusiveLock);
  for (let cell__state = { l: istmt.objects, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const parameterId: Oid = cell.oid_value;
    let nameDatum: Datum = 0;
    let parname: Ptr = null;
    let aclDatum: Datum = 0;
    const isNull = [false];
    const avail_goptions = [0n];
    let this_privileges: AclMode = 0n;
    let old_acl: ArrayType = null;
    let new_acl: ArrayType = null;
    const grantorId = [0];
    let ownerId: Oid = 0;
    let tuple: HeapTupleData = null;
    let noldmembers: number = 0;
    let nnewmembers: number = 0;
    const oldmembers = [null] as Arr<Arr<Oid>>;
    const newmembers = [null] as Arr<Arr<Oid>>;
    tuple = SearchSysCache1(PARAMETERACLOID, ObjectIdGetDatum(parameterId));
    if (tuple === null) {
      throw elog(21, $c, 2443, 'ExecGrant_Parameter')("cache lookup failed for parameter ACL %u", parameterId);
    }
    // We'll need the GUC's name
    nameDatum = SysCacheGetAttrNotNull(PARAMETERACLOID, tuple, Anum_pg_parameter_acl_parname);
    parname = text_to_cstring(DatumGetPointer(nameDatum));
    // Treat all parameters as belonging to the bootstrap superuser.
    ownerId = BOOTSTRAP_SUPERUSERID;
    // Get working copy of existing ACL. If there's no ACL, substitute the
    // proper default.
    aclDatum = SysCacheGetAttr(PARAMETERACLOID, tuple, Anum_pg_parameter_acl_paracl, isNull);
    if (isNull[0]) {
      old_acl = acldefault(istmt.objtype, ownerId);
      // There are no old member roles according to the catalogs
      noldmembers = 0;
      oldmembers[0] = null;
    } else {
      old_acl = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(aclDatum)));
      // Get the roles mentioned in the existing ACL
      noldmembers = aclmembers(old_acl, oldmembers);
    }
    // Determine ID to do the grant as, and available grant options
    select_best_grantor(istmt.grantor, istmt.privileges, old_acl, ownerId, grantorId, avail_goptions);
    // Restrict the privileges to what we can actually grant, and emit the
    // standards-mandated warning and error messages.
    this_privileges = restrict_and_check_grant(istmt.is_grant, avail_goptions[0], istmt.all_privs, istmt.privileges, parameterId, grantorId[0], OBJECT_PARAMETER_ACL, parname, 0, null);
    // Generate new ACL.
    new_acl = merge_acl_with_grant(old_acl, istmt.is_grant, istmt.grant_option, istmt.behavior, istmt.grantees, this_privileges, grantorId[0], ownerId);
    // We need the members of both old and new ACLs so we can correct the
    // shared dependency information.
    nnewmembers = aclmembers(new_acl, newmembers);
    // If the new ACL is equal to the default, we don't need the catalog
    // entry any longer.  Delete it rather than updating it, to avoid
    // leaving a degenerate entry.
    if (aclequal(new_acl, acldefault(istmt.objtype, ownerId))) {
      CatalogTupleDelete(relation, tuple.t_self);
    } else {
      // finished building new ACL value, now insert it
      let newtuple: HeapTupleData = null;
      const replaces = padArray(newArray(3, false), [false]);
      replaces[Anum_pg_parameter_acl_paracl - 1] = true;
      const values = padArray(newArray<Datum>(3, 0), [0]);
      values[Anum_pg_parameter_acl_paracl - 1] = new_acl ?? 0;
      const nulls = padArray(newArray(3, false), [false]);
      newtuple = heap_modify_tuple(tuple, relation.rd_att, values, nulls, replaces);
      CatalogTupleUpdate(relation, newtuple.t_self, newtuple);
    }
    // Update initial privileges for extensions
    recordExtensionInitPriv(parameterId, ParameterAclRelationId, 0, new_acl);
    // Update the shared dependency ACL info
    updateAclDependencies(ParameterAclRelationId, parameterId, 0, ownerId, noldmembers, oldmembers[0], nnewmembers, newmembers[0]);
    ReleaseSysCache(tuple);
    pfree(new_acl);
    // prevent error when processing duplicate objects
    CommandCounterIncrement();
  }
  table_close(relation, RowExclusiveLock);
}

export function string_to_privilege(privname: Ptr): AclMode {
  if (strcmp(privname, $("insert")) === 0) {
    return 1n;
  }
  if (strcmp(privname, $("select")) === 0) {
    return 2n;
  }
  if (strcmp(privname, $("update")) === 0) {
    return 4n;
  }
  if (strcmp(privname, $("delete")) === 0) {
    return 8n;
  }
  if (strcmp(privname, $("truncate")) === 0) {
    return 16n;
  }
  if (strcmp(privname, $("references")) === 0) {
    return 32n;
  }
  if (strcmp(privname, $("trigger")) === 0) {
    return 64n;
  }
  if (strcmp(privname, $("execute")) === 0) {
    return 128n;
  }
  if (strcmp(privname, $("usage")) === 0) {
    return 256n;
  }
  if (strcmp(privname, $("create")) === 0) {
    return 512n;
  }
  if (strcmp(privname, $("temporary")) === 0) {
    return 1024n;
  }
  if (strcmp(privname, $("temp")) === 0) {
    return 1024n;
  }
  if (strcmp(privname, $("connect")) === 0) {
    return 2048n;
  }
  if (strcmp(privname, $("set")) === 0) {
    return 4096n;
  }
  if (strcmp(privname, $("alter system")) === 0) {
    return 8192n;
  }
  if (strcmp(privname, $("maintain")) === 0) {
    return 16384n;
  }
  throw ereport(21, $c, 2589, 'string_to_privilege')(errcode(16801924), errmsg("unrecognized privilege type \"%s\"", privname));
  return 0n; // appease compiler
}

export function privilege_to_string(privilege: AclMode): Ptr {
  switch (Number(privilege)) {
    case 1:
      return $("INSERT");
    case 2:
      return $("SELECT");
    case 4:
      return $("UPDATE");
    case 8:
      return $("DELETE");
    case 16:
      return $("TRUNCATE");
    case 32:
      return $("REFERENCES");
    case 64:
      return $("TRIGGER");
    case 128:
      return $("EXECUTE");
    case 256:
      return $("USAGE");
    case 512:
      return $("CREATE");
    case 1024:
      return $("TEMP");
    case 2048:
      return $("CONNECT");
    case 4096:
      return $("SET");
    case 8192:
      return $("ALTER SYSTEM");
    case 16384:
      return $("MAINTAIN");
    default:
      throw elog(21, $c, 2631, 'privilege_to_string')("unrecognized privilege: %d", Number(BigInt.asIntN(32, privilege)));
  }
  return null; // appease compiler
}

/**
 * Standardized reporting of aclcheck permissions failures.
 *
 * Note: we do not double-quote the %s's below, because many callers
 * supply strings that might be already quoted.
 */
export function aclcheck_error(aclerr: AclResult, objtype: ObjectType, objectname: Ptr): void {
  switch (aclerr) {
    case ACLCHECK_OK:
      // no error, so return to caller
      break;
    case ACLCHECK_NO_PRIV:
      {
        let msg: Ptr = $("???");
        switch (objtype) {
          case OBJECT_AGGREGATE:
            msg = $("permission denied for aggregate %s");
            break;
          case OBJECT_COLLATION:
            msg = $("permission denied for collation %s");
            break;
          case OBJECT_COLUMN:
            msg = $("permission denied for column %s");
            break;
          case OBJECT_CONVERSION:
            msg = $("permission denied for conversion %s");
            break;
          case OBJECT_DATABASE:
            msg = $("permission denied for database %s");
            break;
          case OBJECT_DOMAIN:
            msg = $("permission denied for domain %s");
            break;
          case OBJECT_EVENT_TRIGGER:
            msg = $("permission denied for event trigger %s");
            break;
          case OBJECT_EXTENSION:
            msg = $("permission denied for extension %s");
            break;
          case OBJECT_FDW:
            msg = $("permission denied for foreign-data wrapper %s");
            break;
          case OBJECT_FOREIGN_SERVER:
            msg = $("permission denied for foreign server %s");
            break;
          case OBJECT_FOREIGN_TABLE:
            msg = $("permission denied for foreign table %s");
            break;
          case OBJECT_FUNCTION:
            msg = $("permission denied for function %s");
            break;
          case OBJECT_INDEX:
            msg = $("permission denied for index %s");
            break;
          case OBJECT_LANGUAGE:
            msg = $("permission denied for language %s");
            break;
          case OBJECT_LARGEOBJECT:
            msg = $("permission denied for large object %s");
            break;
          case OBJECT_MATVIEW:
            msg = $("permission denied for materialized view %s");
            break;
          case OBJECT_OPCLASS:
            msg = $("permission denied for operator class %s");
            break;
          case OBJECT_OPERATOR:
            msg = $("permission denied for operator %s");
            break;
          case OBJECT_OPFAMILY:
            msg = $("permission denied for operator family %s");
            break;
          case OBJECT_PARAMETER_ACL:
            msg = $("permission denied for parameter %s");
            break;
          case OBJECT_POLICY:
            msg = $("permission denied for policy %s");
            break;
          case OBJECT_PROCEDURE:
            msg = $("permission denied for procedure %s");
            break;
          case OBJECT_PUBLICATION:
            msg = $("permission denied for publication %s");
            break;
          case OBJECT_ROUTINE:
            msg = $("permission denied for routine %s");
            break;
          case OBJECT_SCHEMA:
            msg = $("permission denied for schema %s");
            break;
          case OBJECT_SEQUENCE:
            msg = $("permission denied for sequence %s");
            break;
          case OBJECT_STATISTIC_EXT:
            msg = $("permission denied for statistics object %s");
            break;
          case OBJECT_SUBSCRIPTION:
            msg = $("permission denied for subscription %s");
            break;
          case OBJECT_TABLE:
            msg = $("permission denied for table %s");
            break;
          case OBJECT_TABLESPACE:
            msg = $("permission denied for tablespace %s");
            break;
          case OBJECT_TSCONFIGURATION:
            msg = $("permission denied for text search configuration %s");
            break;
          case OBJECT_TSDICTIONARY:
            msg = $("permission denied for text search dictionary %s");
            break;
          case OBJECT_TYPE:
            msg = $("permission denied for type %s");
            break;
          case OBJECT_VIEW:
            msg = $("permission denied for view %s");
            break;
          // these currently aren't used
          case OBJECT_ACCESS_METHOD:
          case OBJECT_AMOP:
          case OBJECT_AMPROC:
          case OBJECT_ATTRIBUTE:
          case OBJECT_CAST:
          case OBJECT_DEFAULT:
          case OBJECT_DEFACL:
          case OBJECT_DOMCONSTRAINT:
          case OBJECT_PUBLICATION_EXCLUDED_REL:
          case OBJECT_PUBLICATION_NAMESPACE:
          case OBJECT_PUBLICATION_REL:
          case OBJECT_ROLE:
          case OBJECT_RULE:
          case OBJECT_TABCONSTRAINT:
          case OBJECT_TRANSFORM:
          case OBJECT_TRIGGER:
          case OBJECT_TSPARSER:
          case OBJECT_TSTEMPLATE:
          case OBJECT_USER_MAPPING:
            throw elog(21, $c, 2779, 'aclcheck_error')("unsupported object type: %d", objtype);
        }
        throw ereport(21, $c, 2782, 'aclcheck_error')(errcode(16797828), errmsg(msg, objectname));
        break;
      }
    case ACLCHECK_NOT_OWNER:
      {
        let msg: Ptr = $("???");
        switch (objtype) {
          case OBJECT_AGGREGATE:
            msg = $("must be owner of aggregate %s");
            break;
          case OBJECT_COLLATION:
            msg = $("must be owner of collation %s");
            break;
          case OBJECT_CONVERSION:
            msg = $("must be owner of conversion %s");
            break;
          case OBJECT_DATABASE:
            msg = $("must be owner of database %s");
            break;
          case OBJECT_DOMAIN:
            msg = $("must be owner of domain %s");
            break;
          case OBJECT_EVENT_TRIGGER:
            msg = $("must be owner of event trigger %s");
            break;
          case OBJECT_EXTENSION:
            msg = $("must be owner of extension %s");
            break;
          case OBJECT_FDW:
            msg = $("must be owner of foreign-data wrapper %s");
            break;
          case OBJECT_FOREIGN_SERVER:
            msg = $("must be owner of foreign server %s");
            break;
          case OBJECT_FOREIGN_TABLE:
            msg = $("must be owner of foreign table %s");
            break;
          case OBJECT_FUNCTION:
            msg = $("must be owner of function %s");
            break;
          case OBJECT_INDEX:
            msg = $("must be owner of index %s");
            break;
          case OBJECT_LANGUAGE:
            msg = $("must be owner of language %s");
            break;
          case OBJECT_LARGEOBJECT:
            msg = $("must be owner of large object %s");
            break;
          case OBJECT_MATVIEW:
            msg = $("must be owner of materialized view %s");
            break;
          case OBJECT_OPCLASS:
            msg = $("must be owner of operator class %s");
            break;
          case OBJECT_OPERATOR:
            msg = $("must be owner of operator %s");
            break;
          case OBJECT_OPFAMILY:
            msg = $("must be owner of operator family %s");
            break;
          case OBJECT_PROCEDURE:
            msg = $("must be owner of procedure %s");
            break;
          case OBJECT_PUBLICATION:
            msg = $("must be owner of publication %s");
            break;
          case OBJECT_ROUTINE:
            msg = $("must be owner of routine %s");
            break;
          case OBJECT_SEQUENCE:
            msg = $("must be owner of sequence %s");
            break;
          case OBJECT_SUBSCRIPTION:
            msg = $("must be owner of subscription %s");
            break;
          case OBJECT_TABLE:
            msg = $("must be owner of table %s");
            break;
          case OBJECT_TYPE:
            msg = $("must be owner of type %s");
            break;
          case OBJECT_VIEW:
            msg = $("must be owner of view %s");
            break;
          case OBJECT_SCHEMA:
            msg = $("must be owner of schema %s");
            break;
          case OBJECT_STATISTIC_EXT:
            msg = $("must be owner of statistics object %s");
            break;
          case OBJECT_TABLESPACE:
            msg = $("must be owner of tablespace %s");
            break;
          case OBJECT_TSCONFIGURATION:
            msg = $("must be owner of text search configuration %s");
            break;
          case OBJECT_TSDICTIONARY:
            msg = $("must be owner of text search dictionary %s");
            break;
          // Special cases: For these, the error message talks
          // about "relation", because that's where the
          // ownership is attached.  See also
          // check_object_ownership().
          case OBJECT_COLUMN:
          case OBJECT_POLICY:
          case OBJECT_RULE:
          case OBJECT_TABCONSTRAINT:
          case OBJECT_TRIGGER:
            msg = $("must be owner of relation %s");
            break;
          // these currently aren't used
          case OBJECT_ACCESS_METHOD:
          case OBJECT_AMOP:
          case OBJECT_AMPROC:
          case OBJECT_ATTRIBUTE:
          case OBJECT_CAST:
          case OBJECT_DEFAULT:
          case OBJECT_DEFACL:
          case OBJECT_DOMCONSTRAINT:
          case OBJECT_PARAMETER_ACL:
          case OBJECT_PUBLICATION_EXCLUDED_REL:
          case OBJECT_PUBLICATION_NAMESPACE:
          case OBJECT_PUBLICATION_REL:
          case OBJECT_ROLE:
          case OBJECT_TRANSFORM:
          case OBJECT_TSPARSER:
          case OBJECT_TSTEMPLATE:
          case OBJECT_USER_MAPPING:
            throw elog(21, $c, 2918, 'aclcheck_error')("unsupported object type: %d", objtype);
        }
        throw ereport(21, $c, 2921, 'aclcheck_error')(errcode(16797828), errmsg(msg, objectname));
        break;
      }
    default:
      throw elog(21, $c, 2927, 'aclcheck_error')("unrecognized AclResult: %d", aclerr | 0);
      break;
  }
}

export function aclcheck_error_col(aclerr: AclResult, objtype: ObjectType, objectname: Ptr, colname: Ptr): void {
  switch (aclerr) {
    case ACLCHECK_OK:
      // no error, so return to caller
      break;
    case ACLCHECK_NO_PRIV:
      throw ereport(21, $c, 2943, 'aclcheck_error_col')(errcode(16797828), errmsg("permission denied for column \"%s\" of relation \"%s\"", colname, objectname));
      break;
    case ACLCHECK_NOT_OWNER:
      // relation msg is OK since columns don't have separate owners
      aclcheck_error(aclerr, objtype, objectname);
      break;
    default:
      throw elog(21, $c, 2953, 'aclcheck_error_col')("unrecognized AclResult: %d", aclerr | 0);
      break;
  }
}

/**
 * Special common handling for types: use element type instead of array type,
 * and format nicely
 */
export function aclcheck_error_type(aclerr: AclResult, typeOid: Oid): void {
  const element_type: Oid = get_element_type(typeOid);
  aclcheck_error(aclerr, OBJECT_TYPE, format_type_be(element_type ? element_type : typeOid));
}

/** Relay for the various pg_*_mask routines depending on object kind */
export function pg_aclmask(objtype: ObjectType, object_oid: Oid, attnum: AttrNumber, roleid: Oid, mask: AclMode, how: AclMaskHow): AclMode {
  switch (objtype) {
    case OBJECT_COLUMN:
      return pg_class_aclmask(object_oid, roleid, mask, how) | pg_attribute_aclmask(object_oid, attnum, roleid, mask, how);
    case OBJECT_TABLE:
    case OBJECT_SEQUENCE:
      return pg_class_aclmask(object_oid, roleid, mask, how);
    case OBJECT_DATABASE:
      return object_aclmask(DatabaseRelationId, object_oid, roleid, mask, how);
    case OBJECT_FUNCTION:
      return object_aclmask(ProcedureRelationId, object_oid, roleid, mask, how);
    case OBJECT_LANGUAGE:
      return object_aclmask(LanguageRelationId, object_oid, roleid, mask, how);
    case OBJECT_LARGEOBJECT:
      return pg_largeobject_aclmask_snapshot(object_oid, roleid, mask, how, null);
    case OBJECT_PARAMETER_ACL:
      return pg_parameter_acl_aclmask(object_oid, roleid, mask, how);
    case OBJECT_SCHEMA:
      return object_aclmask(NamespaceRelationId, object_oid, roleid, mask, how);
    case OBJECT_STATISTIC_EXT:
      throw elog(21, $c, 3002, 'pg_aclmask')("grantable rights not supported for statistics objects");
      // not reached, but keep compiler quiet
      return 0n;
    case OBJECT_TABLESPACE:
      return object_aclmask(TableSpaceRelationId, object_oid, roleid, mask, how);
    case OBJECT_FDW:
      return object_aclmask(ForeignDataWrapperRelationId, object_oid, roleid, mask, how);
    case OBJECT_FOREIGN_SERVER:
      return object_aclmask(ForeignServerRelationId, object_oid, roleid, mask, how);
    case OBJECT_EVENT_TRIGGER:
      throw elog(21, $c, 3012, 'pg_aclmask')("grantable rights not supported for event triggers");
      // not reached, but keep compiler quiet
      return 0n;
    case OBJECT_TYPE:
      return object_aclmask(TypeRelationId, object_oid, roleid, mask, how);
    default:
      throw elog(21, $c, 3018, 'pg_aclmask')("unrecognized object type: %d", objtype | 0);
      // not reached, but keep compiler quiet
      return 0n;
  }
}

// ****************************************************************
// Exported routines for examining a user's privileges for various objects
//
// See aclmask() for a description of the common API for these functions.
// ****************************************************************

/** Generic routine for examining a user's privileges for an object */
export function object_aclmask(classid: Oid, objectid: Oid, roleid: Oid, mask: AclMode, how: AclMaskHow): AclMode {
  return object_aclmask_ext(classid, objectid, roleid, mask, how, null);
}

/**
 * Generic routine for examining a user's privileges for an object,
 * with is_missing
 */
export function object_aclmask_ext(classid: Oid, objectid: Oid, roleid: Oid, mask: AclMode, how: AclMaskHow, is_missing: Arr<boolean>): AclMode {
  let cacheid: SysCacheIdentifier = 0;
  let result: AclMode = 0n;
  let tuple: HeapTupleData = null;
  let aclDatum: Datum = 0;
  const isNull = [false];
  let acl: ArrayType = null;
  let ownerId: Oid = 0;
  // Special cases
  switch (classid) {
    case NamespaceRelationId:
      return pg_namespace_aclmask_ext(objectid, roleid, mask, how, is_missing);
    case TypeRelationId:
      return pg_type_aclmask_ext(objectid, roleid, mask, how, is_missing);
  }
  // Even more special cases // should use pg_class_acl*
  // should use
  // pg_largeobject_acl*
  // Superusers bypass all permission checking.
  if (superuser_arg(roleid)) {
    return mask;
  }
  // Get the object's ACL from its catalog
  cacheid = get_object_catcache_oid(classid);
  tuple = SearchSysCache1(cacheid, ObjectIdGetDatum(objectid));
  if (tuple === null) {
    if (is_missing !== null) {
      // return "no privileges" instead of throwing an error
      is_missing[0] = true;
      return 0n;
    } else {
      throw elog(21, $c, 3097, 'object_aclmask_ext')("cache lookup failed for %s %u", get_object_class_descr(classid), objectid);
    }
  }
  ownerId = DatumGetObjectId(SysCacheGetAttrNotNull(cacheid, tuple, get_object_attnum_owner(classid)));
  aclDatum = SysCacheGetAttr(cacheid, tuple, get_object_attnum_acl(classid), isNull);
  if (isNull[0]) {
    // No ACL, so build default ACL
    acl = acldefault(get_object_type(classid, objectid), ownerId);
    aclDatum = 0;
  } else {
    // detoast ACL if necessary
    acl = ArrayType.of(pg_detoast_datum(DatumGetPointer(aclDatum)));
  }
  result = aclmask(acl, roleid, ownerId, mask, how);
  // if we have a detoasted copy, free it
  if (acl !== null && !samePtr(acl, ArrayType.of(DatumGetPointer(aclDatum)))) {
    pfree(acl);
  }
  ReleaseSysCache(tuple);
  return result;
}

/**
 * Routine for examining a user's privileges for a column
 *
 * Note: this considers only privileges granted specifically on the column.
 * It is caller's responsibility to take relation-level privileges into account
 * as appropriate.  (For the same reason, we have no special case for
 * superuser-ness here.)
 */
export function pg_attribute_aclmask(table_oid: Oid, attnum: AttrNumber, roleid: Oid, mask: AclMode, how: AclMaskHow): AclMode {
  return pg_attribute_aclmask_ext(table_oid, attnum, roleid, mask, how, null);
}

/** Routine for examining a user's privileges for a column, with is_missing */
export function pg_attribute_aclmask_ext(table_oid: Oid, attnum: AttrNumber, roleid: Oid, mask: AclMode, how: AclMaskHow, is_missing: Arr<boolean>): AclMode {
  let result: AclMode = 0n;
  let classTuple: HeapTupleData = null;
  let attTuple: HeapTupleData = null;
  let classForm: FormData_pg_class = null;
  let attributeForm: FormData_pg_attribute = null;
  let aclDatum: Datum = 0;
  const isNull = [false];
  let acl: ArrayType = null;
  let ownerId: Oid = 0;
  // First, get the column's ACL from its pg_attribute entry
  attTuple = SearchSysCache2(ATTNUM, ObjectIdGetDatum(table_oid), Int16GetDatum(attnum));
  if (attTuple === null) {
    if (is_missing !== null) {
      // return "no privileges" instead of throwing an error
      is_missing[0] = true;
      return 0n;
    } else {
      throw ereport(21, $c, 3178, 'pg_attribute_aclmask_ext')(errcode(50360452), errmsg("attribute %d of relation with OID %u does not exist", attnum, table_oid));
    }
  }
  attributeForm = FormData_pg_attribute.of(GETSTRUCT(attTuple));
  // Check dropped columns, too
  if (attributeForm.attisdropped) {
    if (is_missing !== null) {
      // return "no privileges" instead of throwing an error
      is_missing[0] = true;
      ReleaseSysCache(attTuple);
      return 0n;
    } else {
      throw ereport(21, $c, 3197, 'pg_attribute_aclmask_ext')(errcode(50360452), errmsg("attribute %d of relation with OID %u does not exist", attnum, table_oid));
    }
  }
  aclDatum = SysCacheGetAttr(ATTNUM, attTuple, Anum_pg_attribute_attacl, isNull);
  // Here we hard-wire knowledge that the default ACL for a column grants no
  // privileges, so that we can fall out quickly in the very common case
  // where attacl is null.
  if (isNull[0]) {
    ReleaseSysCache(attTuple);
    return 0n;
  }
  // Must get the relation's ownerId from pg_class.  Since we already found
  // a pg_attribute entry, the only likely reason for this to fail is that a
  // concurrent DROP of the relation committed since then (which could only
  // happen if we don't have lock on the relation).  Treat that similarly to
  // not finding the attribute entry.
  classTuple = SearchSysCache1(RELOID, ObjectIdGetDatum(table_oid));
  if (classTuple === null) {
    ReleaseSysCache(attTuple);
    if (is_missing !== null) {
      // return "no privileges" instead of throwing an error
      is_missing[0] = true;
      return 0n;
    } else {
      throw ereport(21, $c, 3235, 'pg_attribute_aclmask_ext')(errcode(16908420), errmsg("relation with OID %u does not exist", table_oid));
    }
  }
  classForm = FormData_pg_class.of(GETSTRUCT(classTuple));
  ownerId = classForm.relowner;
  ReleaseSysCache(classTuple);
  // detoast column's ACL if necessary
  acl = ArrayType.of(pg_detoast_datum(DatumGetPointer(aclDatum)));
  result = aclmask(acl, roleid, ownerId, mask, how);
  // if we have a detoasted copy, free it
  if (acl !== null && !samePtr(acl, ArrayType.of(DatumGetPointer(aclDatum)))) {
    pfree(acl);
  }
  ReleaseSysCache(attTuple);
  return result;
}

/** Exported routine for examining a user's privileges for a table */
export function pg_class_aclmask(table_oid: Oid, roleid: Oid, mask: AclMode, how: AclMaskHow): AclMode {
  return pg_class_aclmask_ext(table_oid, roleid, mask, how, null);
}

/** Routine for examining a user's privileges for a table, with is_missing */
export function pg_class_aclmask_ext(table_oid: Oid, roleid: Oid, mask: AclMode, how: AclMaskHow, is_missing: Arr<boolean>): AclMode {
  let result: AclMode = 0n;
  let tuple: HeapTupleData = null;
  let classForm: FormData_pg_class = null;
  let aclDatum: Datum = 0;
  const isNull = [false];
  let acl: ArrayType = null;
  let ownerId: Oid = 0;
  // Must get the relation's tuple from pg_class
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(table_oid));
  if (tuple === null) {
    if (is_missing !== null) {
      // return "no privileges" instead of throwing an error
      is_missing[0] = true;
      return 0n;
    } else {
      throw ereport(21, $c, 3298, 'pg_class_aclmask_ext')(errcode(16908420), errmsg("relation with OID %u does not exist", table_oid));
    }
  }
  classForm = FormData_pg_class.of(GETSTRUCT(tuple));
  // Deny anyone permission to update a system catalog unless
  // pg_authid.rolsuper is set.
  //
  // As of 7.4 we have some updatable system views; those shouldn't be
  // protected in this way.  Assume the view rules can take care of
  // themselves.  ACL_USAGE is if we ever have system sequences.
  if ((mask & 285n) !== 0n && IsSystemClass(table_oid, classForm) && classForm.relkind !== RELKIND_VIEW && !superuser_arg(roleid)) {
    mask = mask & 18446744073709551330n;
  }
  // Otherwise, superusers bypass all permission-checking.
  if (superuser_arg(roleid)) {
    ReleaseSysCache(tuple);
    return mask;
  }
  // Normal case: get the relation's ACL from pg_class
  ownerId = classForm.relowner;
  aclDatum = SysCacheGetAttr(RELOID, tuple, Anum_pg_class_relacl, isNull);
  if (isNull[0]) {
    // No ACL, so build default ACL
    switch (classForm.relkind) {
      case RELKIND_SEQUENCE:
        acl = acldefault(OBJECT_SEQUENCE, ownerId);
        break;
      default:
        acl = acldefault(OBJECT_TABLE, ownerId);
        break;
    }
    aclDatum = 0;
  } else {
    // detoast rel's ACL if necessary
    acl = ArrayType.of(pg_detoast_datum(DatumGetPointer(aclDatum)));
  }
  result = aclmask(acl, roleid, ownerId, mask, how);
  // if we have a detoasted copy, free it
  if (acl !== null && !samePtr(acl, ArrayType.of(DatumGetPointer(aclDatum)))) {
    pfree(acl);
  }
  ReleaseSysCache(tuple);
  // Check if ACL_SELECT is being checked and, if so, and not set already as
  // part of the result, then check if the user is a member of the
  // pg_read_all_data role, which allows read access to all relations.
  if ((mask & 2n) !== 0n && !(result & 2n) && has_privs_of_role(roleid, ROLE_PG_READ_ALL_DATA)) {
    result = result | 2n;
  }
  // Check if ACL_INSERT, ACL_UPDATE, or ACL_DELETE is being checked and, if
  // so, and not set already as part of the result, then check if the user
  // is a member of the pg_write_all_data role, which allows
  // INSERT/UPDATE/DELETE access to all relations (except system catalogs,
  // which requires superuser, see above).
  if ((mask & 13n) !== 0n && !(result & 13n) && has_privs_of_role(roleid, ROLE_PG_WRITE_ALL_DATA)) {
    result = result | mask & 13n;
  }
  // Check if ACL_MAINTAIN is being checked and, if so, and not already set
  // as part of the result, then check if the user is a member of the
  // pg_maintain role, which allows VACUUM, ANALYZE, CLUSTER, REPACK,
  // REFRESH MATERIALIZED VIEW, REINDEX, and LOCK TABLE on all relations.
  if ((mask & 16384n) !== 0n && !(result & 16384n) && has_privs_of_role(roleid, ROLE_PG_MAINTAIN)) {
    result = result | 16384n;
  }
  return result;
}

/**
 * Routine for examining a user's privileges for a configuration
 * parameter (GUC), identified by GUC name.
 */
export function pg_parameter_aclmask(name: Ptr, roleid: Oid, mask: AclMode, how: AclMaskHow): AclMode {
  let result: AclMode = 0n;
  let parname: Ptr = null;
  let partext: Ptr = null;
  let tuple: HeapTupleData = null;
  // Superusers bypass all permission checking.
  if (superuser_arg(roleid)) {
    return mask;
  }
  // Convert name to the form it should have in pg_parameter_acl...
  parname = convert_GUC_name_for_parameter_acl(name);
  partext = cstring_to_text(parname);
  // ... and look it up
  tuple = SearchSysCache1(PARAMETERACLNAME, partext ?? 0);
  if (tuple === null) {
    // If no entry, GUC has no permissions for non-superusers
    result = 0n;
  } else {
    let aclDatum: Datum = 0;
    const isNull = [false];
    let acl: ArrayType = null;
    aclDatum = SysCacheGetAttr(PARAMETERACLNAME, tuple, Anum_pg_parameter_acl_paracl, isNull);
    if (isNull[0]) {
      // No ACL, so build default ACL
      acl = acldefault(OBJECT_PARAMETER_ACL, BOOTSTRAP_SUPERUSERID);
      aclDatum = 0;
    } else {
      // detoast ACL if necessary
      acl = ArrayType.of(pg_detoast_datum(DatumGetPointer(aclDatum)));
    }
    result = aclmask(acl, roleid, BOOTSTRAP_SUPERUSERID, mask, how);
    // if we have a detoasted copy, free it
    if (acl !== null && !samePtr(acl, ArrayType.of(DatumGetPointer(aclDatum)))) {
      pfree(acl);
    }
    ReleaseSysCache(tuple);
  }
  pfree(parname);
  pfree(partext);
  return result;
}

/**
 * Routine for examining a user's privileges for a configuration
 * parameter (GUC), identified by the OID of its pg_parameter_acl entry.
 */
export function pg_parameter_acl_aclmask(acl_oid: Oid, roleid: Oid, mask: AclMode, how: AclMaskHow): AclMode {
  let result: AclMode = 0n;
  let tuple: HeapTupleData = null;
  let aclDatum: Datum = 0;
  const isNull = [false];
  let acl: ArrayType = null;
  // Superusers bypass all permission checking.
  if (superuser_arg(roleid)) {
    return mask;
  }
  // Get the ACL from pg_parameter_acl
  tuple = SearchSysCache1(PARAMETERACLOID, ObjectIdGetDatum(acl_oid));
  if (tuple === null) {
    throw ereport(21, $c, 3483, 'pg_parameter_acl_aclmask')(errcode(67137668), errmsg("parameter ACL with OID %u does not exist", acl_oid));
  }
  aclDatum = SysCacheGetAttr(PARAMETERACLOID, tuple, Anum_pg_parameter_acl_paracl, isNull);
  if (isNull[0]) {
    // No ACL, so build default ACL
    acl = acldefault(OBJECT_PARAMETER_ACL, BOOTSTRAP_SUPERUSERID);
    aclDatum = 0;
  } else {
    // detoast ACL if necessary
    acl = ArrayType.of(pg_detoast_datum(DatumGetPointer(aclDatum)));
  }
  result = aclmask(acl, roleid, BOOTSTRAP_SUPERUSERID, mask, how);
  // if we have a detoasted copy, free it
  if (acl !== null && !samePtr(acl, ArrayType.of(DatumGetPointer(aclDatum)))) {
    pfree(acl);
  }
  ReleaseSysCache(tuple);
  return result;
}

/**
 * Routine for examining a user's privileges for a largeobject
 *
 * When a large object is opened for reading, it is opened relative to the
 * caller's snapshot, but when it is opened for writing, a current
 * MVCC snapshot will be used.  See doc/src/sgml/lobj.sgml.  This function
 * takes a snapshot argument so that the permissions check can be made
 * relative to the same snapshot that will be used to read the underlying
 * data.  The caller will actually pass NULL for an instantaneous MVCC
 * snapshot, since all we do with the snapshot argument is pass it through
 * to systable_beginscan().
 */
export function pg_largeobject_aclmask_snapshot(lobj_oid: Oid, roleid: Oid, mask: AclMode, how: AclMaskHow, snapshot: SnapshotData): AclMode {
  let result: AclMode = 0n;
  let pg_lo_meta: RelationData = null;
  let scan: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  let aclDatum: Datum = 0;
  const isNull = [false];
  let acl: ArrayType = null;
  let ownerId: Oid = 0;
  // Superusers bypass all permission checking.
  if (superuser_arg(roleid)) {
    return mask;
  }
  // Get the largeobject's ACL from pg_largeobject_metadata
  pg_lo_meta = table_open(LargeObjectMetadataRelationId, AccessShareLock);
  const entry = allocArray(ScanKeyData, 1);
  ScanKeyInit(entry[0], Anum_pg_largeobject_metadata_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(lobj_oid));
  scan = systable_beginscan(pg_lo_meta, LargeObjectMetadataOidIndexId, true, snapshot, 1, firstOf(entry));
  tuple = systable_getnext(scan);
  if (tuple === null) {
    throw ereport(21, $c, 3562, 'pg_largeobject_aclmask_snapshot')(errcode(67137668), errmsg("large object %u does not exist", lobj_oid));
  }
  ownerId = FormData_pg_largeobject_metadata.of(GETSTRUCT(tuple)).lomowner;
  aclDatum = heap_getattr(tuple, Anum_pg_largeobject_metadata_lomacl, pg_lo_meta.rd_att, isNull);
  if (isNull[0]) {
    // No ACL, so build default ACL
    acl = acldefault(OBJECT_LARGEOBJECT, ownerId);
    aclDatum = 0;
  } else {
    // detoast ACL if necessary
    acl = ArrayType.of(pg_detoast_datum(DatumGetPointer(aclDatum)));
  }
  result = aclmask(acl, roleid, ownerId, mask, how);
  // if we have a detoasted copy, free it
  if (acl !== null && !samePtr(acl, ArrayType.of(DatumGetPointer(aclDatum)))) {
    pfree(acl);
  }
  systable_endscan(scan);
  table_close(pg_lo_meta, AccessShareLock);
  // Check if ACL_SELECT is being checked and, if so, and not set already as
  // part of the result, then check if the user has privileges of the
  // pg_read_all_data role, which allows read access to all large objects.
  if ((mask & 2n) !== 0n && !(result & 2n) && has_privs_of_role(roleid, ROLE_PG_READ_ALL_DATA)) {
    result = result | 2n;
  }
  // Check if ACL_UPDATE is being checked and, if so, and not set already as
  // part of the result, then check if the user has privileges of the
  // pg_write_all_data role, which allows write access to all large objects.
  if ((mask & 4n) !== 0n && !(result & 4n) && has_privs_of_role(roleid, ROLE_PG_WRITE_ALL_DATA)) {
    result = result | 4n;
  }
  return result;
}

/** Routine for examining a user's privileges for a namespace, with is_missing */
export function pg_namespace_aclmask_ext(nsp_oid: Oid, roleid: Oid, mask: AclMode, how: AclMaskHow, is_missing: Arr<boolean>): AclMode {
  let result: AclMode = 0n;
  let tuple: HeapTupleData = null;
  let aclDatum: Datum = 0;
  const isNull = [false];
  let acl: ArrayType = null;
  let ownerId: Oid = 0;
  // Superusers bypass all permission checking.
  if (superuser_arg(roleid)) {
    return mask;
  }
  // If we have been assigned this namespace as a temp namespace, check to
  // make sure we have CREATE TEMP permission on the database, and if so act
  // as though we have all standard (but not GRANT OPTION) permissions on
  // the namespace.  If we don't have CREATE TEMP, act as though we have
  // only USAGE (and not CREATE) rights.
  //
  // This may seem redundant given the check in InitTempTableNamespace, but
  // it really isn't since current user ID may have changed since then. The
  // upshot of this behavior is that a SECURITY DEFINER function can create
  // temp tables that can then be accessed (if permission is granted) by
  // code in the same session that doesn't have permissions to create temp
  // tables.
  //
  // XXX Would it be safe to ereport a special error message as
  // InitTempTableNamespace does?  Returning zero here means we'll get a
  // generic "permission denied for schema pg_temp_N" message, which is not
  // remarkably user-friendly.
  if (isTempNamespace(nsp_oid)) {
    if (object_aclcheck_ext(DatabaseRelationId, MyDatabaseId, roleid, 1024n, is_missing) === ACLCHECK_OK) {
      return mask & 768n;
    } else {
      return mask & 256n;
    }
  }
  // Get the schema's ACL from pg_namespace
  tuple = SearchSysCache1(NAMESPACEOID, ObjectIdGetDatum(nsp_oid));
  if (tuple === null) {
    if (is_missing !== null) {
      // return "no privileges" instead of throwing an error
      is_missing[0] = true;
      return 0n;
    } else {
      throw ereport(21, $c, 3674, 'pg_namespace_aclmask_ext')(errcode(1411), errmsg("schema with OID %u does not exist", nsp_oid));
    }
  }
  ownerId = FormData_pg_namespace.of(GETSTRUCT(tuple)).nspowner;
  aclDatum = SysCacheGetAttr(NAMESPACEOID, tuple, Anum_pg_namespace_nspacl, isNull);
  if (isNull[0]) {
    // No ACL, so build default ACL
    acl = acldefault(OBJECT_SCHEMA, ownerId);
    aclDatum = 0;
  } else {
    // detoast ACL if necessary
    acl = ArrayType.of(pg_detoast_datum(DatumGetPointer(aclDatum)));
  }
  result = aclmask(acl, roleid, ownerId, mask, how);
  // if we have a detoasted copy, free it
  if (acl !== null && !samePtr(acl, ArrayType.of(DatumGetPointer(aclDatum)))) {
    pfree(acl);
  }
  ReleaseSysCache(tuple);
  // Check if ACL_USAGE is being checked and, if so, and not set already as
  // part of the result, then check if the user is a member of the
  // pg_read_all_data or pg_write_all_data roles, which allow usage access
  // to all schemas.
  if ((mask & 256n) !== 0n && !(result & 256n) && (has_privs_of_role(roleid, ROLE_PG_READ_ALL_DATA) || has_privs_of_role(roleid, ROLE_PG_WRITE_ALL_DATA))) {
    result = result | 256n;
  }
  return result;
}

/** Routine for examining a user's privileges for a type, with is_missing */
export function pg_type_aclmask_ext(type_oid: Oid, roleid: Oid, mask: AclMode, how: AclMaskHow, is_missing: Arr<boolean>): AclMode {
  let result: AclMode = 0n;
  let tuple: HeapTupleData = null;
  let typeForm: FormData_pg_type = null;
  let aclDatum: Datum = 0;
  const isNull = [false];
  let acl: ArrayType = null;
  let ownerId: Oid = 0;
  // Bypass permission checks for superusers
  if (superuser_arg(roleid)) {
    return mask;
  }
  // Must get the type's tuple from pg_type
  tuple = SearchSysCache1(TYPEOID, ObjectIdGetDatum(type_oid));
  if (tuple === null) {
    if (is_missing !== null) {
      // return "no privileges" instead of throwing an error
      is_missing[0] = true;
      return 0n;
    } else {
      throw ereport(21, $c, 3748, 'pg_type_aclmask_ext')(errcode(67137668), errmsg("type with OID %u does not exist", type_oid));
    }
  }
  typeForm = FormData_pg_type.of(GETSTRUCT(tuple));
  // "True" array types don't manage permissions of their own; consult the
  // element type instead.
  if (typeForm.typelem !== 0 && typeForm.typsubscript === 6179) {
    const elttype_oid: Oid = typeForm.typelem;
    ReleaseSysCache(tuple);
    tuple = SearchSysCache1(TYPEOID, ObjectIdGetDatum(elttype_oid));
    if (tuple === null) {
      if (is_missing !== null) {
        // return "no privileges" instead of throwing an error
        is_missing[0] = true;
        return 0n;
      } else {
        throw ereport(21, $c, 3775, 'pg_type_aclmask_ext')(errcode(67137668), errmsg("type with OID %u does not exist", elttype_oid));
      }
    }
    typeForm = FormData_pg_type.of(GETSTRUCT(tuple));
  }
  // Likewise, multirange types don't manage their own permissions; consult
  // the associated range type.  (Note we must do this after the array step
  // to get the right answer for arrays of multiranges.)
  if (typeForm.typtype === TYPTYPE_MULTIRANGE) {
    const rangetype: Oid = get_multirange_range(typeForm.oid);
    ReleaseSysCache(tuple);
    tuple = SearchSysCache1(TYPEOID, ObjectIdGetDatum(rangetype));
    if (tuple === null) {
      if (is_missing !== null) {
        // return "no privileges" instead of throwing an error
        is_missing[0] = true;
        return 0n;
      } else {
        throw ereport(21, $c, 3804, 'pg_type_aclmask_ext')(errcode(67137668), errmsg("type with OID %u does not exist", rangetype));
      }
    }
    typeForm = FormData_pg_type.of(GETSTRUCT(tuple));
  }
  // Now get the type's owner and ACL from the tuple
  ownerId = typeForm.typowner;
  aclDatum = SysCacheGetAttr(TYPEOID, tuple, Anum_pg_type_typacl, isNull);
  if (isNull[0]) {
    // No ACL, so build default ACL
    acl = acldefault(OBJECT_TYPE, ownerId);
    aclDatum = 0;
  } else {
    // detoast rel's ACL if necessary
    acl = ArrayType.of(pg_detoast_datum(DatumGetPointer(aclDatum)));
  }
  result = aclmask(acl, roleid, ownerId, mask, how);
  // if we have a detoasted copy, free it
  if (acl !== null && !samePtr(acl, ArrayType.of(DatumGetPointer(aclDatum)))) {
    pfree(acl);
  }
  ReleaseSysCache(tuple);
  return result;
}

/** Exported generic routine for checking a user's access privileges to an object */
export function object_aclcheck(classid: Oid, objectid: Oid, roleid: Oid, mode: AclMode): AclResult {
  return object_aclcheck_ext(classid, objectid, roleid, mode, null);
}

/**
 * Exported generic routine for checking a user's access privileges to an
 * object, with is_missing
 */
export function object_aclcheck_ext(classid: Oid, objectid: Oid, roleid: Oid, mode: AclMode, is_missing: Arr<boolean>): AclResult {
  if (object_aclmask_ext(classid, objectid, roleid, mode, ACLMASK_ANY, is_missing) !== 0n) {
    return ACLCHECK_OK;
  } else {
    return ACLCHECK_NO_PRIV;
  }
}

/**
 * Exported routine for checking a user's access privileges to a column
 *
 * Returns ACLCHECK_OK if the user has any of the privileges identified by
 * 'mode'; otherwise returns a suitable error code (in practice, always
 * ACLCHECK_NO_PRIV).
 *
 * As with pg_attribute_aclmask, only privileges granted directly on the
 * column are considered here.
 */
export function pg_attribute_aclcheck(table_oid: Oid, attnum: AttrNumber, roleid: Oid, mode: AclMode): AclResult {
  return pg_attribute_aclcheck_ext(table_oid, attnum, roleid, mode, null);
}

/**
 * Exported routine for checking a user's access privileges to a column,
 * with is_missing
 */
export function pg_attribute_aclcheck_ext(table_oid: Oid, attnum: AttrNumber, roleid: Oid, mode: AclMode, is_missing: Arr<boolean>): AclResult {
  if (pg_attribute_aclmask_ext(table_oid, attnum, roleid, mode, ACLMASK_ANY, is_missing) !== 0n) {
    return ACLCHECK_OK;
  } else {
    return ACLCHECK_NO_PRIV;
  }
}

/**
 * Exported routine for checking a user's access privileges to any/all columns
 *
 * If 'how' is ACLMASK_ANY, then returns ACLCHECK_OK if user has any of the
 * privileges identified by 'mode' on any non-dropped column in the relation;
 * otherwise returns a suitable error code (in practice, always
 * ACLCHECK_NO_PRIV).
 *
 * If 'how' is ACLMASK_ALL, then returns ACLCHECK_OK if user has any of the
 * privileges identified by 'mode' on each non-dropped column in the relation
 * (and there must be at least one such column); otherwise returns a suitable
 * error code (in practice, always ACLCHECK_NO_PRIV).
 *
 * As with pg_attribute_aclmask, only privileges granted directly on the
 * column(s) are considered here.
 *
 * Note: system columns are not considered here; there are cases where that
 * might be appropriate but there are also cases where it wouldn't.
 */
export function pg_attribute_aclcheck_all(table_oid: Oid, roleid: Oid, mode: AclMode, how: AclMaskHow): AclResult {
  return pg_attribute_aclcheck_all_ext(table_oid, roleid, mode, how, null);
}

/**
 * Exported routine for checking a user's access privileges to any/all columns,
 * with is_missing
 */
export function pg_attribute_aclcheck_all_ext(table_oid: Oid, roleid: Oid, mode: AclMode, how: AclMaskHow, is_missing: Arr<boolean>): AclResult {
  let result: AclResult = 0;
  let classTuple: HeapTupleData = null;
  let classForm: FormData_pg_class = null;
  let ownerId: Oid = 0;
  let nattrs: AttrNumber = 0;
  let curr_att: AttrNumber = 0;
  // Must fetch pg_class row to get owner ID and number of attributes.
  classTuple = SearchSysCache1(RELOID, ObjectIdGetDatum(table_oid));
  if (classTuple === null) {
    if (is_missing !== null) {
      // return "no privileges" instead of throwing an error
      is_missing[0] = true;
      return ACLCHECK_NO_PRIV;
    } else {
      throw ereport(21, $c, 3955, 'pg_attribute_aclcheck_all_ext')(errcode(16908420), errmsg("relation with OID %u does not exist", table_oid));
    }
  }
  classForm = FormData_pg_class.of(GETSTRUCT(classTuple));
  ownerId = classForm.relowner;
  nattrs = classForm.relnatts;
  ReleaseSysCache(classTuple);
  // Initialize result in case there are no non-dropped columns.  We want to
  // report failure in such cases for either value of 'how'.
  result = ACLCHECK_NO_PRIV;
  for (curr_att = 1; curr_att <= nattrs; curr_att++) {
    let attTuple: HeapTupleData = null;
    let aclDatum: Datum = 0;
    const isNull = [false];
    let acl: ArrayType = null;
    let attmask: AclMode = 0n;
    attTuple = SearchSysCache2(ATTNUM, ObjectIdGetDatum(table_oid), Int16GetDatum(curr_att));
    // Lookup failure probably indicates that the table was just dropped,
    // but we'll treat it the same as a dropped column rather than
    // throwing error.
    if (attTuple === null) {
      continue;
    }
    // ignore dropped columns
    if (FormData_pg_attribute.of(GETSTRUCT(attTuple)).attisdropped) {
      ReleaseSysCache(attTuple);
      continue;
    }
    aclDatum = SysCacheGetAttr(ATTNUM, attTuple, Anum_pg_attribute_attacl, isNull);
    // Here we hard-wire knowledge that the default ACL for a column
    // grants no privileges, so that we can fall out quickly in the very
    // common case where attacl is null.
    if (isNull[0]) {
      attmask = 0n;
    } else {
      // detoast column's ACL if necessary
      acl = ArrayType.of(pg_detoast_datum(DatumGetPointer(aclDatum)));
      attmask = aclmask(acl, roleid, ownerId, mode, ACLMASK_ANY);
      // if we have a detoasted copy, free it
      if (!samePtr(acl, ArrayType.of(DatumGetPointer(aclDatum)))) {
        pfree(acl);
      }
    }
    ReleaseSysCache(attTuple);
    if (attmask !== 0n) {
      result = ACLCHECK_OK;
      if (how === ACLMASK_ANY) {
        break;
      }
      // succeed on any success
    } else {
      result = ACLCHECK_NO_PRIV;
      if (how === ACLMASK_ALL) {
        break;
      }
      // fail on any failure
    }
  }
  return result;
}

/**
 * Exported routine for checking a user's access privileges to a table
 *
 * Returns ACLCHECK_OK if the user has any of the privileges identified by
 * 'mode'; otherwise returns a suitable error code (in practice, always
 * ACLCHECK_NO_PRIV).
 */
export function pg_class_aclcheck(table_oid: Oid, roleid: Oid, mode: AclMode): AclResult {
  return pg_class_aclcheck_ext(table_oid, roleid, mode, null);
}

/**
 * Exported routine for checking a user's access privileges to a table,
 * with is_missing
 */
export function pg_class_aclcheck_ext(table_oid: Oid, roleid: Oid, mode: AclMode, is_missing: Arr<boolean>): AclResult {
  if (pg_class_aclmask_ext(table_oid, roleid, mode, ACLMASK_ANY, is_missing) !== 0n) {
    return ACLCHECK_OK;
  } else {
    return ACLCHECK_NO_PRIV;
  }
}

/**
 * Exported routine for checking a user's access privileges to a configuration
 * parameter (GUC), identified by GUC name.
 */
export function pg_parameter_aclcheck(name: Ptr, roleid: Oid, mode: AclMode): AclResult {
  if (pg_parameter_aclmask(name, roleid, mode, ACLMASK_ANY) !== 0n) {
    return ACLCHECK_OK;
  } else {
    return ACLCHECK_NO_PRIV;
  }
}

/** Exported routine for checking a user's access privileges to a largeobject */
export function pg_largeobject_aclcheck_snapshot(lobj_oid: Oid, roleid: Oid, mode: AclMode, snapshot: SnapshotData): AclResult {
  if (pg_largeobject_aclmask_snapshot(lobj_oid, roleid, mode, ACLMASK_ANY, snapshot) !== 0n) {
    return ACLCHECK_OK;
  } else {
    return ACLCHECK_NO_PRIV;
  }
}

/** Generic ownership check for an object */
export function object_ownercheck(classid: Oid, objectid: Oid, roleid: Oid): boolean {
  let cacheid: SysCacheIdentifier = 0;
  let ownerId: Oid = 0;
  // Superusers bypass all permission checking.
  if (superuser_arg(roleid)) {
    return true;
  }
  // For large objects, the catalog to consult is pg_largeobject_metadata
  if (classid === LargeObjectRelationId) {
    classid = LargeObjectMetadataRelationId;
  }
  cacheid = get_object_catcache_oid(classid);
  if ((cacheid | 0) !== SYSCACHEID_INVALID) {
    // we can get the object's tuple from the syscache
    let tuple: HeapTupleData = null;
    tuple = SearchSysCache1(cacheid, ObjectIdGetDatum(objectid));
    if (tuple === null) {
      throw elog(21, $c, 4121, 'object_ownercheck')("cache lookup failed for %s %u", get_object_class_descr(classid), objectid);
    }
    ownerId = DatumGetObjectId(SysCacheGetAttrNotNull(cacheid, tuple, get_object_attnum_owner(classid)));
    ReleaseSysCache(tuple);
  } else {
    // for catalogs without an appropriate syscache
    let rel: RelationData = null;
    let scan: SysScanDescData = null;
    let tuple: HeapTupleData = null;
    const isnull = [false];
    rel = table_open(classid, AccessShareLock);
    const entry = allocArray(ScanKeyData, 1);
    ScanKeyInit(entry[0], get_object_attnum_oid(classid), BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(objectid));
    scan = systable_beginscan(rel, get_object_oid_index(classid), true, null, 1, firstOf(entry));
    tuple = systable_getnext(scan);
    if (tuple === null) {
      throw elog(21, $c, 4151, 'object_ownercheck')("could not find tuple for %s %u", get_object_class_descr(classid), objectid);
    }
    ownerId = DatumGetObjectId(heap_getattr(tuple, get_object_attnum_owner(classid), rel.rd_att, isnull));
    systable_endscan(scan);
    table_close(rel, AccessShareLock);
  }
  return has_privs_of_role(roleid, ownerId);
}

/**
 * Check whether specified role has CREATEROLE privilege (or is a superuser)
 *
 * Note: roles do not have owners per se; instead we use this test in
 * places where an ownership-like permissions test is needed for a role.
 * Be sure to apply it to the role trying to do the operation, not the
 * role being operated on!  Also note that this generally should not be
 * considered enough privilege if the target role is a superuser.
 * (We don't handle that consideration here because we want to give a
 * separate error message for such cases, so the caller has to deal with it.)
 */
export function has_createrole_privilege(roleid: Oid): boolean {
  let result: boolean = false;
  let utup: HeapTupleData = null;
  // Superusers bypass all permission checking.
  if (superuser_arg(roleid)) {
    return true;
  }
  utup = SearchSysCache1(AUTHOID, ObjectIdGetDatum(roleid));
  if (utup !== null) {
    result = FormData_pg_authid.of(GETSTRUCT(utup)).rolcreaterole;
    ReleaseSysCache(utup);
  }
  return result;
}

export function has_bypassrls_privilege(roleid: Oid): boolean {
  let result: boolean = false;
  let utup: HeapTupleData = null;
  // Superusers bypass all permission checking.
  if (superuser_arg(roleid)) {
    return true;
  }
  utup = SearchSysCache1(AUTHOID, ObjectIdGetDatum(roleid));
  if (utup !== null) {
    result = FormData_pg_authid.of(GETSTRUCT(utup)).rolbypassrls;
    ReleaseSysCache(utup);
  }
  return result;
}

/**
 * Fetch pg_default_acl entry for given role, namespace and object type
 * (object type must be given in pg_default_acl's encoding).
 * Returns NULL if no such entry.
 */
export function get_default_acl_internal(roleId: Oid, nsp_oid: Oid, objtype: number): ArrayType {
  let result: ArrayType = null;
  let tuple: HeapTupleData = null;
  tuple = SearchSysCache3(DEFACLROLENSPOBJ, ObjectIdGetDatum(roleId), ObjectIdGetDatum(nsp_oid), CharGetDatum(objtype));
  if (tuple !== null) {
    let aclDatum: Datum = 0;
    const isNull = [false];
    aclDatum = SysCacheGetAttr(DEFACLROLENSPOBJ, tuple, Anum_pg_default_acl_defaclacl, isNull);
    if (!isNull[0]) {
      result = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(aclDatum)));
    }
    ReleaseSysCache(tuple);
  }
  return result;
}

/**
 * Get default permissions for newly created object within given schema
 *
 * Returns NULL if built-in system defaults should be used.
 *
 * If the result is not NULL, caller must call recordDependencyOnNewAcl
 * once the OID of the new object is known.
 */
export function get_user_default_acl(objtype: ObjectType, ownerId: Oid, nsp_oid: Oid): ArrayType {
  let result: ArrayType = null;
  let glob_acl: ArrayType = null;
  let schema_acl: ArrayType = null;
  let def_acl: ArrayType = null;
  let defaclobjtype: number = 0;
  // Use NULL during bootstrap, since pg_default_acl probably isn't there
  // yet.
  if (Mode === BootstrapProcessing) {
    return null;
  }
  // Check if object type is supported in pg_default_acl
  switch (objtype) {
    case OBJECT_TABLE:
      defaclobjtype = DEFACLOBJ_RELATION;
      break;
    case OBJECT_SEQUENCE:
      defaclobjtype = DEFACLOBJ_SEQUENCE;
      break;
    case OBJECT_FUNCTION:
      defaclobjtype = DEFACLOBJ_FUNCTION;
      break;
    case OBJECT_TYPE:
      defaclobjtype = DEFACLOBJ_TYPE;
      break;
    case OBJECT_SCHEMA:
      defaclobjtype = DEFACLOBJ_NAMESPACE;
      break;
    case OBJECT_LARGEOBJECT:
      defaclobjtype = DEFACLOBJ_LARGEOBJECT;
      break;
    default:
      return null;
  }
  // Look up the relevant pg_default_acl entries
  glob_acl = get_default_acl_internal(ownerId, InvalidOid, defaclobjtype);
  schema_acl = get_default_acl_internal(ownerId, nsp_oid, defaclobjtype);
  // Quick out if neither entry exists
  if (glob_acl === null && schema_acl === null) {
    return null;
  }
  // We need to know the hard-wired default value, too
  def_acl = acldefault(objtype, ownerId);
  // If there's no global entry, substitute the hard-wired default
  if (glob_acl === null) {
    glob_acl = def_acl;
  }
  // Merge in any per-schema privileges
  result = aclmerge(glob_acl, schema_acl, ownerId);
  // For efficiency, we want to return NULL if the result equals default.
  // This requires sorting both arrays to get an accurate comparison.
  aclitemsort(result);
  aclitemsort(def_acl);
  if (aclequal(result, def_acl)) {
    result = null;
  }
  return result;
}

/** Record dependencies on roles mentioned in a new object's ACL. */
export function recordDependencyOnNewAcl(classId: Oid, objectId: Oid, objsubId: number, ownerId: Oid, acl: ArrayType): void {
  let nmembers: number = 0;
  const members = [null] as Arr<Arr<Oid>>;
  // Nothing to do if ACL is defaulted
  if (acl === null) {
    return;
  }
  // Extract roles mentioned in ACL
  nmembers = aclmembers(acl, members);
  // Update the shared dependency ACL info
  updateAclDependencies(classId, objectId, objsubId, ownerId, 0, null, nmembers, members[0]);
}

/**
 * Record initial privileges for the top-level object passed in.
 *
 * For the object passed in, this will record its ACL (if any) and the ACLs of
 * any sub-objects (eg: columns) into pg_init_privs.
 */
export function recordExtObjInitPriv(objoid: Oid, classoid: Oid): void {
  // pg_class / pg_attribute
  //
  // If this is a relation then we need to see if there are any sub-objects
  // (eg: columns) for it and, if so, be sure to call
  // recordExtensionInitPrivWorker() for each one.
  if (classoid === RelationRelationId) {
    let pg_class_tuple: FormData_pg_class = null;
    let aclDatum: Datum = 0;
    const isNull = [false];
    let tuple: HeapTupleData = null;
    tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(objoid));
    if (tuple === null) {
      throw elog(21, $c, 4382, 'recordExtObjInitPriv')("cache lookup failed for relation %u", objoid);
    }
    pg_class_tuple = FormData_pg_class.of(GETSTRUCT(tuple));
    // Indexes don't have permissions, neither do the pg_class rows for
    // composite types.  (These cases are unreachable given the
    // restrictions in ALTER EXTENSION ADD, but let's check anyway.)
    if (pg_class_tuple.relkind === RELKIND_INDEX || pg_class_tuple.relkind === RELKIND_PARTITIONED_INDEX || pg_class_tuple.relkind === RELKIND_COMPOSITE_TYPE) {
      ReleaseSysCache(tuple);
      return;
    }
    // If this isn't a sequence then it's possibly going to have
    // column-level ACLs associated with it.
    if (pg_class_tuple.relkind !== RELKIND_SEQUENCE) {
      let curr_att: AttrNumber = 0;
      const nattrs: AttrNumber = pg_class_tuple.relnatts;
      for (curr_att = 1; curr_att <= nattrs; curr_att++) {
        let attTuple: HeapTupleData = null;
        let attaclDatum: Datum = 0;
        attTuple = SearchSysCache2(ATTNUM, ObjectIdGetDatum(objoid), Int16GetDatum(curr_att));
        if (attTuple === null) {
          continue;
        }
        // ignore dropped columns
        if (FormData_pg_attribute.of(GETSTRUCT(attTuple)).attisdropped) {
          ReleaseSysCache(attTuple);
          continue;
        }
        attaclDatum = SysCacheGetAttr(ATTNUM, attTuple, Anum_pg_attribute_attacl, isNull);
        // no need to do anything for a NULL ACL
        if (isNull[0]) {
          ReleaseSysCache(attTuple);
          continue;
        }
        recordExtensionInitPrivWorker(objoid, classoid, curr_att, ArrayType.of(pg_detoast_datum(DatumGetPointer(attaclDatum))));
        ReleaseSysCache(attTuple);
      }
    }
    aclDatum = SysCacheGetAttr(RELOID, tuple, Anum_pg_class_relacl, isNull);
    // Add the record, if any, for the top-level object
    if (!isNull[0]) {
      recordExtensionInitPrivWorker(objoid, classoid, 0, ArrayType.of(pg_detoast_datum(DatumGetPointer(aclDatum))));
    }
    ReleaseSysCache(tuple);
  } else if (classoid === LargeObjectRelationId) {
    // For large objects, we must consult pg_largeobject_metadata
    let aclDatum: Datum = 0;
    const isNull = [false];
    let tuple: HeapTupleData = null;
    let scan: SysScanDescData = null;
    let relation: RelationData = null;
    // Note: this is dead code, given that we don't allow large objects to
    // be made extension members.  But it seems worth carrying in case
    // some future caller of this function has need for it.
    relation = table_open(LargeObjectMetadataRelationId, RowExclusiveLock);
    const entry = allocArray(ScanKeyData, 1);
    // There's no syscache for pg_largeobject_metadata
    ScanKeyInit(entry[0], Anum_pg_largeobject_metadata_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(objoid));
    scan = systable_beginscan(relation, LargeObjectMetadataOidIndexId, true, null, 1, firstOf(entry));
    tuple = systable_getnext(scan);
    if (tuple === null) {
      throw elog(21, $c, 4483, 'recordExtObjInitPriv')("could not find tuple for large object %u", objoid);
    }
    aclDatum = heap_getattr(tuple, Anum_pg_largeobject_metadata_lomacl, relation.rd_att, isNull);
    // Add the record, if any, for the top-level object
    if (!isNull[0]) {
      recordExtensionInitPrivWorker(objoid, classoid, 0, ArrayType.of(pg_detoast_datum(DatumGetPointer(aclDatum))));
    }
    systable_endscan(scan);
  // This will error on unsupported classoid.
  } else if (get_object_attnum_acl(classoid) !== InvalidAttrNumber) {
    let cacheid: SysCacheIdentifier = 0;
    let aclDatum: Datum = 0;
    const isNull = [false];
    let tuple: HeapTupleData = null;
    cacheid = get_object_catcache_oid(classoid);
    tuple = SearchSysCache1(cacheid, ObjectIdGetDatum(objoid));
    if (tuple === null) {
      throw elog(21, $c, 4507, 'recordExtObjInitPriv')("cache lookup failed for %s %u", get_object_class_descr(classoid), objoid);
    }
    aclDatum = SysCacheGetAttr(cacheid, tuple, get_object_attnum_acl(classoid), isNull);
    // Add the record, if any, for the top-level object
    if (!isNull[0]) {
      recordExtensionInitPrivWorker(objoid, classoid, 0, ArrayType.of(pg_detoast_datum(DatumGetPointer(aclDatum))));
    }
    ReleaseSysCache(tuple);
  }
}

/**
 * For the object passed in, remove its ACL and the ACLs of any object subIds
 * from pg_init_privs (via recordExtensionInitPrivWorker()).
 */
export function removeExtObjInitPriv(objoid: Oid, classoid: Oid): void {
  // If this is a relation then we need to see if there are any sub-objects
  // (eg: columns) for it and, if so, be sure to call
  // recordExtensionInitPrivWorker() for each one.
  if (classoid === RelationRelationId) {
    let pg_class_tuple: FormData_pg_class = null;
    let tuple: HeapTupleData = null;
    tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(objoid));
    if (tuple === null) {
      throw elog(21, $c, 4542, 'removeExtObjInitPriv')("cache lookup failed for relation %u", objoid);
    }
    pg_class_tuple = FormData_pg_class.of(GETSTRUCT(tuple));
    // Indexes don't have permissions, neither do the pg_class rows for
    // composite types.  (These cases are unreachable given the
    // restrictions in ALTER EXTENSION DROP, but let's check anyway.)
    if (pg_class_tuple.relkind === RELKIND_INDEX || pg_class_tuple.relkind === RELKIND_PARTITIONED_INDEX || pg_class_tuple.relkind === RELKIND_COMPOSITE_TYPE) {
      ReleaseSysCache(tuple);
      return;
    }
    // If this isn't a sequence then it's possibly going to have
    // column-level ACLs associated with it.
    if (pg_class_tuple.relkind !== RELKIND_SEQUENCE) {
      let curr_att: AttrNumber = 0;
      const nattrs: AttrNumber = pg_class_tuple.relnatts;
      for (curr_att = 1; curr_att <= nattrs; curr_att++) {
        let attTuple: HeapTupleData = null;
        attTuple = SearchSysCache2(ATTNUM, ObjectIdGetDatum(objoid), Int16GetDatum(curr_att));
        if (attTuple === null) {
          continue;
        }
        // when removing, remove all entries, even dropped columns
        recordExtensionInitPrivWorker(objoid, classoid, curr_att, null);
        ReleaseSysCache(attTuple);
      }
    }
    ReleaseSysCache(tuple);
  }
  // Remove the record, if any, for the top-level object
  recordExtensionInitPrivWorker(objoid, classoid, 0, null);
}

/**
 * Record initial ACL for an extension object
 *
 * Can be called at any time, we check if 'creating_extension' is set and, if
 * not, exit immediately.
 *
 * Pass in the object OID, the OID of the class (the OID of the table which
 * the object is defined in) and the 'sub' id of the object (objsubid), if
 * any.  If there is no 'sub' id (they are currently only used for columns of
 * tables) then pass in '0'.  Finally, pass in the complete ACL to store.
 *
 * If an ACL already exists for this object/sub-object then we will replace
 * it with what is passed in.
 *
 * Passing in NULL for 'new_acl' will result in the entry for the object being
 * removed, if one is found.
 */
export function recordExtensionInitPriv(objoid: Oid, classoid: Oid, objsubid: number, new_acl: ArrayType): void {
  // Generally, we only record the initial privileges when an extension is
  // being created, but because we don't actually use CREATE EXTENSION
  // during binary upgrades with pg_upgrade, there is a variable to let us
  // know that the GRANT and REVOKE statements being issued, while this
  // variable is true, are for the initial privileges of the extension
  // object and therefore we need to record them.
  if (!creating_extension && !binary_upgrade_record_init_privs) {
    return;
  }
  recordExtensionInitPrivWorker(objoid, classoid, objsubid, new_acl);
}

/**
 * Record initial ACL for an extension object, worker.
 *
 * This will perform a wholesale replacement of the entire ACL for the object
 * passed in, therefore be sure to pass in the complete new ACL to use.
 *
 * Generally speaking, do *not* use this function directly but instead use
 * recordExtensionInitPriv(), which checks if 'creating_extension' is set.
 * This function does *not* check if 'creating_extension' is set as it is also
 * used when an object is added to or removed from an extension via ALTER
 * EXTENSION ... ADD/DROP.
 */
export function recordExtensionInitPrivWorker(objoid: Oid, classoid: Oid, objsubid: number, new_acl: ArrayType): void {
  let relation: RelationData = null;
  let scan: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  let oldtuple: HeapTupleData = null;
  let noldmembers: number = 0;
  let nnewmembers: number = 0;
  const oldmembers = [null] as Arr<Arr<Oid>>;
  const newmembers = [null] as Arr<Arr<Oid>>;
  // We'll need the role membership of the new ACL.
  nnewmembers = aclmembers(new_acl, newmembers);
  // Search pg_init_privs for an existing entry.
  relation = table_open(InitPrivsRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 3);
  ScanKeyInit(key[0], Anum_pg_init_privs_objoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(objoid));
  ScanKeyInit(key[1], Anum_pg_init_privs_classoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(classoid));
  ScanKeyInit(key[2], Anum_pg_init_privs_objsubid, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(objsubid));
  scan = systable_beginscan(relation, InitPrivsObjIndexId, true, null, 3, firstOf(key));
  // There should exist only one entry or none.
  oldtuple = systable_getnext(scan);
  // If we find an entry, update it with the latest ACL.
  if (oldtuple !== null) {
    let oldAclDatum: Datum = 0;
    const isNull = [false];
    let old_acl: ArrayType = null;
    // Update pg_shdepend for roles mentioned in the old/new ACLs.
    oldAclDatum = heap_getattr(oldtuple, Anum_pg_init_privs_initprivs, relation.rd_att, isNull);
    old_acl = ArrayType.of(pg_detoast_datum(DatumGetPointer(oldAclDatum)));
    noldmembers = aclmembers(old_acl, oldmembers);
    updateInitAclDependencies(classoid, objoid, objsubid, noldmembers, oldmembers[0], nnewmembers, newmembers[0]);
    // If we have a new ACL to set, then update the row with it.
    if (new_acl !== null && readI32(new_acl.$add(ArrayType.$size)) !== 0) {
      const values = padArray(newArray<Datum>(5, 0), [0]);
      values[Anum_pg_init_privs_initprivs - 1] = new_acl ?? 0;
      const replace = padArray(newArray(5, false), [false]);
      replace[Anum_pg_init_privs_initprivs - 1] = true;
      const nulls = padArray(newArray(5, false), [false]);
      oldtuple = heap_modify_tuple(oldtuple, relation.rd_att, values, nulls, replace);
      CatalogTupleUpdate(relation, oldtuple.t_self, oldtuple);
    } else {
      // new_acl is NULL/empty, so delete the entry we found.
      CatalogTupleDelete(relation, oldtuple.t_self);
    }
  } else {
    // Only add a new entry if the new ACL is non-NULL.
    //
    // If we are passed in a NULL ACL and no entry exists, we can just
    // fall through and do nothing.
    if (new_acl !== null && readI32(new_acl.$add(ArrayType.$size)) !== 0) {
      const values = padArray(newArray<Datum>(5, 0), [0]);
      // No entry found, so add it.
      values[Anum_pg_init_privs_objoid - 1] = ObjectIdGetDatum(objoid);
      values[Anum_pg_init_privs_classoid - 1] = ObjectIdGetDatum(classoid);
      values[Anum_pg_init_privs_objsubid - 1] = Int32GetDatum(objsubid);
      // This function only handles initial privileges of extensions
      values[Anum_pg_init_privs_privtype - 1] = CharGetDatum(INITPRIVS_EXTENSION);
      values[Anum_pg_init_privs_initprivs - 1] = new_acl ?? 0;
      const nulls = padArray(newArray(5, false), [false]);
      tuple = heap_form_tuple(relation.rd_att, values, nulls);
      CatalogTupleInsert(relation, tuple);
      // Update pg_shdepend, too.
      noldmembers = 0;
      oldmembers[0] = null;
      updateInitAclDependencies(classoid, objoid, objsubid, noldmembers, oldmembers[0], nnewmembers, newmembers[0]);
    }
  }
  systable_endscan(scan);
  // prevent error when processing objects multiple times
  CommandCounterIncrement();
  table_close(relation, RowExclusiveLock);
}

/**
 * ReplaceRoleInInitPriv
 *
 * Used by shdepReassignOwned to replace mentions of a role in pg_init_privs.
 */
export function ReplaceRoleInInitPriv(oldroleid: Oid, newroleid: Oid, classid: Oid, objid: Oid, objsubid: number): void {
  let rel: RelationData = null;
  let scan: SysScanDescData = null;
  let oldtuple: HeapTupleData = null;
  let oldAclDatum: Datum = 0;
  const isNull = [false];
  let old_acl: ArrayType = null;
  let new_acl: ArrayType = null;
  let newtuple: HeapTupleData = null;
  let noldmembers: number = 0;
  let nnewmembers: number = 0;
  const oldmembers = [null] as Arr<Arr<Oid>>;
  const newmembers = [null] as Arr<Arr<Oid>>;
  // Search for existing pg_init_privs entry for the target object.
  rel = table_open(InitPrivsRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 3);
  ScanKeyInit(key[0], Anum_pg_init_privs_objoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(objid));
  ScanKeyInit(key[1], Anum_pg_init_privs_classoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(classid));
  ScanKeyInit(key[2], Anum_pg_init_privs_objsubid, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(objsubid));
  scan = systable_beginscan(rel, InitPrivsObjIndexId, true, null, 3, firstOf(key));
  // There should exist only one entry or none.
  oldtuple = systable_getnext(scan);
  if (oldtuple === null) {
    // Hmm, why are we here if there's no entry?  But pack up and go away
    // quietly.
    systable_endscan(scan);
    table_close(rel, RowExclusiveLock);
    return;
  }
  // Get a writable copy of the existing ACL.
  oldAclDatum = heap_getattr(oldtuple, Anum_pg_init_privs_initprivs, rel.rd_att, isNull);
  old_acl = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(oldAclDatum)));
  // Generate new ACL.  This usage of aclnewowner is a bit off-label when
  // oldroleid isn't the owner; but it does the job fine.
  new_acl = aclnewowner(old_acl, oldroleid, newroleid);
  // If we end with an empty ACL, delete the pg_init_privs entry.  (That
  // probably can't happen here, but we may as well cover the case.)
  if (new_acl === null || readI32(new_acl.$add(ArrayType.$size)) === 0) {
    CatalogTupleDelete(rel, oldtuple.t_self);
  } else {
    const values = padArray(newArray<Datum>(5, 0), [0]);
    // Update existing entry.
    values[Anum_pg_init_privs_initprivs - 1] = new_acl ?? 0;
    const replaces = padArray(newArray(5, false), [false]);
    replaces[Anum_pg_init_privs_initprivs - 1] = true;
    const nulls = padArray(newArray(5, false), [false]);
    newtuple = heap_modify_tuple(oldtuple, rel.rd_att, values, nulls, replaces);
    CatalogTupleUpdate(rel, newtuple.t_self, newtuple);
  }
  // Update the shared dependency ACL info.
  noldmembers = aclmembers(old_acl, oldmembers);
  nnewmembers = aclmembers(new_acl, newmembers);
  updateInitAclDependencies(classid, objid, objsubid, noldmembers, oldmembers[0], nnewmembers, newmembers[0]);
  systable_endscan(scan);
  // prevent error when processing objects multiple times
  CommandCounterIncrement();
  table_close(rel, RowExclusiveLock);
}

/**
 * RemoveRoleFromInitPriv
 *
 * Used by shdepDropOwned to remove mentions of a role in pg_init_privs.
 */
export function RemoveRoleFromInitPriv(roleid: Oid, classid: Oid, objid: Oid, objsubid: number): void {
  let rel: RelationData = null;
  let scan: SysScanDescData = null;
  let oldtuple: HeapTupleData = null;
  let cacheid: SysCacheIdentifier = 0;
  let objtuple: HeapTupleData = null;
  let ownerId: Oid = 0;
  let oldAclDatum: Datum = 0;
  const isNull = [false];
  let old_acl: ArrayType = null;
  let new_acl: ArrayType = null;
  let newtuple: HeapTupleData = null;
  let noldmembers: number = 0;
  let nnewmembers: number = 0;
  const oldmembers = [null] as Arr<Arr<Oid>>;
  const newmembers = [null] as Arr<Arr<Oid>>;
  // Search for existing pg_init_privs entry for the target object.
  rel = table_open(InitPrivsRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 3);
  ScanKeyInit(key[0], Anum_pg_init_privs_objoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(objid));
  ScanKeyInit(key[1], Anum_pg_init_privs_classoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(classid));
  ScanKeyInit(key[2], Anum_pg_init_privs_objsubid, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(objsubid));
  scan = systable_beginscan(rel, InitPrivsObjIndexId, true, null, 3, firstOf(key));
  // There should exist only one entry or none.
  oldtuple = systable_getnext(scan);
  if (oldtuple === null) {
    // Hmm, why are we here if there's no entry?  But pack up and go away
    // quietly.
    systable_endscan(scan);
    table_close(rel, RowExclusiveLock);
    return;
  }
  // Get a writable copy of the existing ACL.
  oldAclDatum = heap_getattr(oldtuple, Anum_pg_init_privs_initprivs, rel.rd_att, isNull);
  old_acl = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(oldAclDatum)));
  // We need the members of both old and new ACLs so we can correct the
  // shared dependency information.  Collect data before
  // merge_acl_with_grant throws away old_acl.
  noldmembers = aclmembers(old_acl, oldmembers);
  // Must find out the owner's OID the hard way.
  cacheid = get_object_catcache_oid(classid);
  objtuple = SearchSysCache1(cacheid, ObjectIdGetDatum(objid));
  if (objtuple === null) {
    throw elog(21, $c, 4946, 'RemoveRoleFromInitPriv')("cache lookup failed for %s %u", get_object_class_descr(classid), objid);
  }
  ownerId = DatumGetObjectId(SysCacheGetAttrNotNull(cacheid, objtuple, get_object_attnum_owner(classid)));
  ReleaseSysCache(objtuple);
  // Generate new ACL.  Grantor of rights is always the same as the owner.
  if (old_acl !== null) {
    new_acl = merge_acl_with_grant(old_acl, false, false, DROP_RESTRICT, list_make1_impl(T_OidList, list_make_oid_cell(roleid)), 4294967295n, ownerId, ownerId);
  } else {
    // is_grant
    // grant_option
    new_acl = null; // this case shouldn't happen, probably
  }
  // If we end with an empty ACL, delete the pg_init_privs entry.
  if (new_acl === null || readI32(new_acl.$add(ArrayType.$size)) === 0) {
    CatalogTupleDelete(rel, oldtuple.t_self);
  } else {
    const values = padArray(newArray<Datum>(5, 0), [0]);
    // Update existing entry.
    values[Anum_pg_init_privs_initprivs - 1] = new_acl ?? 0;
    const replaces = padArray(newArray(5, false), [false]);
    replaces[Anum_pg_init_privs_initprivs - 1] = true;
    const nulls = padArray(newArray(5, false), [false]);
    newtuple = heap_modify_tuple(oldtuple, rel.rd_att, values, nulls, replaces);
    CatalogTupleUpdate(rel, newtuple.t_self, newtuple);
  }
  // Update the shared dependency ACL info.
  nnewmembers = aclmembers(new_acl, newmembers);
  updateInitAclDependencies(classid, objid, objsubid, noldmembers, oldmembers[0], nnewmembers, newmembers[0]);
  systable_endscan(scan);
  // prevent error when processing objects multiple times
  CommandCounterIncrement();
  table_close(rel, RowExclusiveLock);
}
