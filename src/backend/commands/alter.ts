// alter.c
//   Drivers for generic alter commands
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/alter.c
import { heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { relation_close, relation_open } from '../access/common/relation.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { aclcheck_error, object_aclcheck } from '../catalog/aclchk.ts';
import { CatalogTupleUpdate } from '../catalog/indexing.ts';
import { CheckSetNamespace, LookupCreationNamespace } from '../catalog/namespace.ts';
import { RunObjectPostAlterHook, object_access_hook } from '../catalog/objectaccess.ts';
import { InvalidObjectAddress, check_object_ownership, getObjectDescriptionOids, get_catalog_object_by_oid_extended, get_object_address, get_object_address_rv, get_object_attnum_acl, get_object_attnum_name, get_object_attnum_namespace, get_object_attnum_oid, get_object_attnum_owner, get_object_catcache_name, get_object_catcache_oid, get_object_type } from '../catalog/objectaddress.ts';
import { changeDependencyFor, deleteDependencyRecordsForSpecific, getAutoExtensionsOfObject, recordDependencyOn } from '../catalog/pg_depend.ts';
import { changeDependencyOnOwner } from '../catalog/pg_shdepend.ts';
import { IsThereCollationInNamespace } from './collationcmds.ts';
import { AlterDatabaseOwner, RenameDatabase } from './dbcommands.ts';
import { AlterEventTriggerOwner } from './event_trigger.ts';
import { AlterExtensionNamespace } from './extension.ts';
import { AlterForeignDataWrapperOwner, AlterForeignServerOwner } from './foreigncmds.ts';
import { IsThereFunctionInNamespace } from './functioncmds.ts';
import { IsThereOpClassInNamespace, IsThereOpFamilyInNamespace } from './opclasscmds.ts';
import { rename_policy } from './policy.ts';
import { AlterPublicationOwner, InvalidatePubRelSyncCache } from './publicationcmds.ts';
import { AlterSchemaOwner, RenameSchema } from './schemacmds.ts';
import { AlterSubscriptionOwner } from './subscriptioncmds.ts';
import { AlterTableNamespace, AlterTableNamespaceInternal, RenameConstraint, RenameRelation, renameatt } from './tablecmds.ts';
import { RenameTableSpace } from './tablespace.ts';
import { renametrig } from './trigger.ts';
import { AlterTypeNamespace, AlterTypeNamespace_oid, AlterTypeOwner, RenameType } from './typecmds.ts';
import { RenameRole } from './user.ts';
import { list_member_oid } from '../nodes/list.ts';
import { LogicalRepWorkersWakeupAtCommit } from '../replication/logical/worker.ts';
import { RenameRewriteRule } from '../rewrite/rewriteDefine.ts';
import { UnlockTuple } from '../storage/lmgr/lmgr.ts';
import { aclnewowner, check_can_set_role, get_rolespec_oid, has_privs_of_role } from '../utils/adt/acl.ts';
import { namestrcpy } from '../utils/adt/name.ts';
import { get_database_name, get_namespace_name } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheCopy, SearchSysCacheExists } from '../utils/cache/syscache.ts';
import { errcode, errhint, errmsg } from '../utils/error/elog.ts';
import { pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { MyDatabaseId } from '../utils/init/globals.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { superuser } from '../utils/misc/superuser.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { GETSTRUCT, heap_getattr } from '../../include/access/htup_details.inline.ts';
import { NameData } from '../../include/c.ts';
import { DEPENDENCY_AUTO_EXTENSION } from '../../include/catalog/dependency.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { FormData_pg_collation } from '../../include/catalog/pg_collation.ts';
import { CollationRelationId } from '../../include/catalog/pg_collation_d.ts';
import { ConversionRelationId } from '../../include/catalog/pg_conversion_d.ts';
import { DatabaseRelationId } from '../../include/catalog/pg_database_d.ts';
import { EventTriggerRelationId } from '../../include/catalog/pg_event_trigger_d.ts';
import { ForeignDataWrapperRelationId } from '../../include/catalog/pg_foreign_data_wrapper_d.ts';
import { ForeignServerRelationId } from '../../include/catalog/pg_foreign_server_d.ts';
import { LanguageRelationId } from '../../include/catalog/pg_language_d.ts';
import { LargeObjectRelationId } from '../../include/catalog/pg_largeobject_d.ts';
import { LargeObjectMetadataRelationId } from '../../include/catalog/pg_largeobject_metadata_d.ts';
import { NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { FormData_pg_opclass } from '../../include/catalog/pg_opclass.ts';
import { OperatorClassRelationId } from '../../include/catalog/pg_opclass_d.ts';
import { OperatorRelationId } from '../../include/catalog/pg_operator_d.ts';
import { FormData_pg_opfamily } from '../../include/catalog/pg_opfamily.ts';
import { OperatorFamilyRelationId } from '../../include/catalog/pg_opfamily_d.ts';
import { FormData_pg_proc } from '../../include/catalog/pg_proc.ts';
import { ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { FormData_pg_publication } from '../../include/catalog/pg_publication.ts';
import { PublicationRelationId } from '../../include/catalog/pg_publication_d.ts';
import { StatisticExtRelationId } from '../../include/catalog/pg_statistic_ext_d.ts';
import { FormData_pg_subscription } from '../../include/catalog/pg_subscription.ts';
import { SubscriptionRelationId } from '../../include/catalog/pg_subscription_d.ts';
import { TSConfigRelationId } from '../../include/catalog/pg_ts_config_d.ts';
import { TSDictionaryRelationId } from '../../include/catalog/pg_ts_dict_d.ts';
import { TSParserRelationId } from '../../include/catalog/pg_ts_parser_d.ts';
import { TSTemplateRelationId } from '../../include/catalog/pg_ts_template_d.ts';
import { TypeRelationId } from '../../include/catalog/pg_type_d.ts';
import { SUBSCRIPTIONNAME } from '../../include/catalog/syscache_ids.ts';
import { ACL_CREATE, OBJECT_AGGREGATE, OBJECT_ATTRIBUTE, OBJECT_COLLATION, OBJECT_COLUMN, OBJECT_CONVERSION, OBJECT_DATABASE, OBJECT_DOMAIN, OBJECT_DOMCONSTRAINT, OBJECT_EVENT_TRIGGER, OBJECT_EXTENSION, OBJECT_FDW, OBJECT_FOREIGN_SERVER, OBJECT_FOREIGN_TABLE, OBJECT_FUNCTION, OBJECT_INDEX, OBJECT_LANGUAGE, OBJECT_LARGEOBJECT, OBJECT_MATVIEW, OBJECT_OPCLASS, OBJECT_OPERATOR, OBJECT_OPFAMILY, OBJECT_POLICY, OBJECT_PROCEDURE, OBJECT_PUBLICATION, OBJECT_ROLE, OBJECT_ROUTINE, OBJECT_RULE, OBJECT_SCHEMA, OBJECT_SEQUENCE, OBJECT_STATISTIC_EXT, OBJECT_SUBSCRIPTION, OBJECT_TABCONSTRAINT, OBJECT_TABLE, OBJECT_TABLESPACE, OBJECT_TRIGGER, OBJECT_TSCONFIGURATION, OBJECT_TSDICTIONARY, OBJECT_TSPARSER, OBJECT_TSTEMPLATE, OBJECT_TYPE, OBJECT_VIEW } from '../../include/nodes/parsenodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessExclusiveLock, InplaceUpdateTupleLock, NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_NOT_OWNER, ACLCHECK_OK } from '../../include/utils/acl.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { $, Arr, Datum, Ptr, assignAs, cloneAs, newArray, newBytes, typed } from '../../runtime/c.ts';
import { CStringGetDatum, DatumGetName, DatumGetObjectId, DatumGetPointer, NameGetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import type { ObjectAddresses } from '../catalog/dependency.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysCacheIdentifier } from '../../include/catalog/syscache_ids.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { AlterObjectDependsStmt, AlterObjectSchemaStmt, AlterOwnerStmt, RenameStmt } from '../../include/nodes/parsenodes.ts';
import type { List } from '../../include/nodes/pg_list.ts';
import type { String } from '../../include/nodes/value.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'alter.c';

/**
 * Raise an error to the effect that an object of the given name is already
 * present in the given namespace.
 */
export function report_name_conflict(classId: Oid, name: Ptr): void {
  let msgfmt: Ptr = null;
  switch (classId) {
    case EventTriggerRelationId:
      msgfmt = $("event trigger \"%s\" already exists");
      break;
    case ForeignDataWrapperRelationId:
      msgfmt = $("foreign-data wrapper \"%s\" already exists");
      break;
    case ForeignServerRelationId:
      msgfmt = $("server \"%s\" already exists");
      break;
    case LanguageRelationId:
      msgfmt = $("language \"%s\" already exists");
      break;
    case PublicationRelationId:
      msgfmt = $("publication \"%s\" already exists");
      break;
    case SubscriptionRelationId:
      msgfmt = $("subscription \"%s\" already exists");
      break;
    default:
      throw elog(21, $c, 101, 'report_name_conflict')("unsupported object class: %u", classId);
      break;
  }
  throw ereport(21, $c, 105, 'report_name_conflict')(errcode(290948), errmsg(msgfmt, name));
}

export function report_namespace_conflict(classId: Oid, name: Ptr, nspOid: Oid): void {
  let msgfmt: Ptr = null;
  switch (classId) {
    case ConversionRelationId:
      msgfmt = $("conversion \"%s\" already exists in schema \"%s\"");
      break;
    case StatisticExtRelationId:
      msgfmt = $("statistics object \"%s\" already exists in schema \"%s\"");
      break;
    case TSParserRelationId:
      msgfmt = $("text search parser \"%s\" already exists in schema \"%s\"");
      break;
    case TSDictionaryRelationId:
      msgfmt = $("text search dictionary \"%s\" already exists in schema \"%s\"");
      break;
    case TSTemplateRelationId:
      msgfmt = $("text search template \"%s\" already exists in schema \"%s\"");
      break;
    case TSConfigRelationId:
      msgfmt = $("text search configuration \"%s\" already exists in schema \"%s\"");
      break;
    default:
      throw elog(21, $c, 138, 'report_namespace_conflict')("unsupported object class: %u", classId);
      break;
  }
  throw ereport(21, $c, 142, 'report_namespace_conflict')(errcode(290948), errmsg(msgfmt, name, get_namespace_name(nspOid)));
}

/**
 * AlterObjectRename_internal
 *
 * Generic function to rename the given object, for simple cases (won't
 * work for tables, nor other cases where we need to do more than change
 * the name column of a single catalog entry).
 *
 * rel: catalog relation containing object (RowExclusiveLock'd by caller)
 * objectId: OID of object to be renamed
 * new_name: CString representation of new name
 */
export function AlterObjectRename_internal(rel: RelationData, objectId: Oid, new_name: Ptr): void {
  const classId: Oid = rel.rd_id;
  const oidCacheId: SysCacheIdentifier = get_object_catcache_oid(classId);
  const nameCacheId: SysCacheIdentifier = get_object_catcache_name(classId);
  const Anum_name: AttrNumber = get_object_attnum_name(classId);
  const Anum_namespace: AttrNumber = get_object_attnum_namespace(classId);
  const Anum_owner: AttrNumber = get_object_attnum_owner(classId);
  let oldtup: HeapTupleData = null;
  let newtup: HeapTupleData = null;
  let datum: Datum = 0;
  const isnull = [false];
  let namespaceId: Oid = 0;
  let ownerId: Oid = 0;
  let old_name: Ptr = null;
  let aclresult: AclResult = 0;
  let values: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  let replaces: Arr<boolean> = null;
  oldtup = SearchSysCache1(oidCacheId, ObjectIdGetDatum(objectId));
  if (oldtup === null) {
    throw elog(21, $c, 182, 'AlterObjectRename_internal')("cache lookup failed for object %u of catalog \"%s\"", objectId, rel.rd_rel.relname.data);
  }
  datum = heap_getattr(oldtup, Anum_name, rel.rd_att, isnull);
  old_name = DatumGetName(datum).data;
  // Get OID of namespace
  if (Anum_namespace > 0) {
    datum = heap_getattr(oldtup, Anum_namespace, rel.rd_att, isnull);
    namespaceId = DatumGetObjectId(datum);
  } else {
    namespaceId = InvalidOid;
  }
  // Permission checks ... superusers can always do it
  if (!superuser()) {
    // Fail if object does not have an explicit owner
    if (Anum_owner <= 0) {
      throw ereport(21, $c, 206, 'AlterObjectRename_internal')(errcode(16797828), errmsg("must be superuser to rename %s", getObjectDescriptionOids(classId, objectId)));
    }
    // Otherwise, must be owner of the existing object
    datum = heap_getattr(oldtup, Anum_owner, rel.rd_att, isnull);
    ownerId = DatumGetObjectId(datum);
    if (!has_privs_of_role(GetUserId(), ownerId)) {
      aclcheck_error(ACLCHECK_NOT_OWNER, get_object_type(classId, objectId), old_name);
    }
    // User must have CREATE privilege on the namespace
    if (namespaceId !== 0) {
      aclresult = object_aclcheck(NamespaceRelationId, namespaceId, GetUserId(), 512n);
      if (aclresult !== ACLCHECK_OK) {
        aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(namespaceId));
      }
    }
    if (classId === SubscriptionRelationId) {
      let form: FormData_pg_subscription = null;
      // must have CREATE privilege on database
      aclresult = object_aclcheck(DatabaseRelationId, MyDatabaseId, GetUserId(), 512n);
      if (aclresult !== ACLCHECK_OK) {
        aclcheck_error(aclresult, OBJECT_DATABASE, get_database_name(MyDatabaseId));
      }
      // Don't allow non-superuser modification of a subscription with
      // password_required=false.
      form = FormData_pg_subscription.of(GETSTRUCT(oldtup));
      if (!form.subpasswordrequired && !superuser()) {
        throw ereport(21, $c, 248, 'AlterObjectRename_internal')(errcode(16797828), errmsg("password_required=false is superuser-only"), errhint("Subscriptions with the password_required option set to false may only be created or modified by the superuser."));
      }
    }
  }
  // Check for duplicate name (more friendly than unique-index failure).
  // Since this is just a friendliness check, we can just skip it in cases
  // where there isn't suitable support.
  if (classId === ProcedureRelationId) {
    const proc: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(oldtup));
    IsThereFunctionInNamespace(new_name, proc.pronargs, proc.proargtypes, proc.pronamespace);
  } else if (classId === CollationRelationId) {
    const coll: FormData_pg_collation = FormData_pg_collation.of(GETSTRUCT(oldtup));
    IsThereCollationInNamespace(new_name, coll.collnamespace);
  } else if (classId === OperatorClassRelationId) {
    const opc: FormData_pg_opclass = FormData_pg_opclass.of(GETSTRUCT(oldtup));
    IsThereOpClassInNamespace(new_name, opc.opcmethod, opc.opcnamespace);
  } else if (classId === OperatorFamilyRelationId) {
    const opf: FormData_pg_opfamily = FormData_pg_opfamily.of(GETSTRUCT(oldtup));
    IsThereOpFamilyInNamespace(new_name, opf.opfmethod, opf.opfnamespace);
  } else if (classId === SubscriptionRelationId) {
    if (SearchSysCacheExists(SUBSCRIPTIONNAME, ObjectIdGetDatum(MyDatabaseId), CStringGetDatum(new_name), 0, 0)) {
      report_name_conflict(classId, new_name);
    }
    // Also enforce regression testing naming rules, if enabled
    // Wake up related replication workers to handle this change quickly
    LogicalRepWorkersWakeupAtCommit(objectId);
  } else if ((nameCacheId | 0) >= 0) {
    if (namespaceId !== 0) {
      if (SearchSysCacheExists(nameCacheId, CStringGetDatum(new_name), ObjectIdGetDatum(namespaceId), 0, 0)) {
        report_namespace_conflict(classId, new_name, namespaceId);
      }
    } else {
      if (SearchSysCacheExists(nameCacheId, CStringGetDatum(new_name), 0, 0, 0)) {
        report_name_conflict(classId, new_name);
      }
    }
  }
  // Build modified tuple
  values = newArray<Datum>(rel.rd_rel.relnatts, 0);
  nulls = newArray(rel.rd_rel.relnatts, false);
  replaces = newArray(rel.rd_rel.relnatts, false);
  const nameattrdata = NameData.alloc();
  namestrcpy(nameattrdata, new_name);
  values[Anum_name - 1] = NameGetDatum(nameattrdata);
  replaces[Anum_name - 1] = true;
  newtup = heap_modify_tuple(oldtup, rel.rd_att, values, nulls, replaces);
  // Perform actual update
  CatalogTupleUpdate(rel, oldtup.t_self, newtup);
  if (object_access_hook) {
    RunObjectPostAlterHook(classId, objectId, 0, 0, false);
  }
  // Do post catalog-update tasks
  if (classId === PublicationRelationId) {
    const pub: FormData_pg_publication = FormData_pg_publication.of(GETSTRUCT(oldtup));
    // Invalidate relsynccache entries.
    //
    // Unlike ALTER PUBLICATION ADD/SET/DROP commands, renaming a
    // publication does not impact the publication status of tables. So,
    // we don't need to invalidate relcache to rebuild the rd_pubdesc.
    // Instead, we invalidate only the relsyncache.
    InvalidatePubRelSyncCache(pub.oid, pub.puballtables);
  }
  // Release memory
  pfree(values);
  pfree(typed(nulls, "bool"));
  pfree(typed(replaces, "bool"));
  heap_freetuple(newtup);
  ReleaseSysCache(oldtup);
}

/**
 * Executes an ALTER OBJECT / RENAME TO statement.  Based on the object
 * type, the function appropriate to that type is executed.
 *
 * Return value is the address of the renamed object.
 */
export function ExecRenameStmt(stmt: RenameStmt): ObjectAddress {
  switch (stmt.renameType) {
    case OBJECT_TABCONSTRAINT:
    case OBJECT_DOMCONSTRAINT:
      return RenameConstraint(stmt);
    case OBJECT_DATABASE:
      return RenameDatabase(stmt.subname, stmt.newname);
    case OBJECT_ROLE:
      return RenameRole(stmt.subname, stmt.newname);
    case OBJECT_SCHEMA:
      return RenameSchema(stmt.subname, stmt.newname);
    case OBJECT_TABLESPACE:
      return RenameTableSpace(stmt.subname, stmt.newname);
    case OBJECT_TABLE:
    case OBJECT_SEQUENCE:
    case OBJECT_VIEW:
    case OBJECT_MATVIEW:
    case OBJECT_INDEX:
    case OBJECT_FOREIGN_TABLE:
      return RenameRelation(stmt);
    case OBJECT_COLUMN:
    case OBJECT_ATTRIBUTE:
      return renameatt(stmt);
    case OBJECT_RULE:
      return RenameRewriteRule(stmt.relation, stmt.subname, stmt.newname);
    case OBJECT_TRIGGER:
      return renametrig(stmt);
    case OBJECT_POLICY:
      return rename_policy(stmt);
    case OBJECT_DOMAIN:
    case OBJECT_TYPE:
      return RenameType(stmt);
    case OBJECT_AGGREGATE:
    case OBJECT_COLLATION:
    case OBJECT_CONVERSION:
    case OBJECT_EVENT_TRIGGER:
    case OBJECT_FDW:
    case OBJECT_FOREIGN_SERVER:
    case OBJECT_FUNCTION:
    case OBJECT_OPCLASS:
    case OBJECT_OPFAMILY:
    case OBJECT_LANGUAGE:
    case OBJECT_PROCEDURE:
    case OBJECT_ROUTINE:
    case OBJECT_STATISTIC_EXT:
    case OBJECT_TSCONFIGURATION:
    case OBJECT_TSDICTIONARY:
    case OBJECT_TSPARSER:
    case OBJECT_TSTEMPLATE:
    case OBJECT_PUBLICATION:
    case OBJECT_SUBSCRIPTION:
      {
        let catalog: RelationData = null;
        let address = new ObjectAddress();
        assignAs(ObjectAddress, address, get_object_address(stmt.renameType, stmt.object, null, AccessExclusiveLock, false));
        catalog = table_open(address.classId, RowExclusiveLock);
        AlterObjectRename_internal(catalog, address.objectId, stmt.newname);
        table_close(catalog, RowExclusiveLock);
        return address;
      }
    default:
      throw elog(21, $c, 451, 'ExecRenameStmt')("unrecognized rename stmt type: %d", stmt.renameType | 0);
      return cloneAs(ObjectAddress, InvalidObjectAddress); // keep compiler happy
  }
}

/**
 * Executes an ALTER OBJECT / [NO] DEPENDS ON EXTENSION statement.
 *
 * Return value is the address of the altered object.  refAddress is an output
 * argument which, if not null, receives the address of the object that the
 * altered object now depends on.
 */
export function ExecAlterObjectDependsStmt(stmt: AlterObjectDependsStmt, refAddress: ObjectAddress): ObjectAddress {
  const rel = [null] as Arr<RelationData>;
  let address = new ObjectAddress();
  assignAs(ObjectAddress, address, get_object_address_rv(stmt.objectType, stmt.relation, stmt.object as any as List, rel, AccessExclusiveLock, false));
  // Verify that the user is entitled to run the command.
  //
  // We don't check any privileges on the extension, because that's not
  // needed.  The object owner is stipulating, by running this command, that
  // the extension owner can drop the object whenever they feel like it,
  // which is not considered a problem.
  check_object_ownership(GetUserId(), stmt.objectType, cloneAs(ObjectAddress, address), stmt.object, rel[0]);
  // If a relation was involved, it would have been opened and locked. We
  // don't need the relation here, but we'll retain the lock until commit.
  if (rel[0]) {
    table_close(rel[0], NoLock);
  }
  let refAddr = new ObjectAddress();
  assignAs(ObjectAddress, refAddr, get_object_address(OBJECT_EXTENSION, stmt.extname as any as Node, null, AccessExclusiveLock, false));
  if (refAddress) {
    assignAs(ObjectAddress, refAddress, refAddr);
  }
  if (stmt.remove) {
    deleteDependencyRecordsForSpecific(address.classId, address.objectId, DEPENDENCY_AUTO_EXTENSION, refAddr.classId, refAddr.objectId);
  } else {
    let currexts: List = null;
    // Avoid duplicates
    currexts = getAutoExtensionsOfObject(address.classId, address.objectId);
    if (!list_member_oid(currexts, refAddr.objectId)) {
      recordDependencyOn(address, refAddr, DEPENDENCY_AUTO_EXTENSION);
    }
  }
  return address;
}

/**
 * Executes an ALTER OBJECT / SET SCHEMA statement.  Based on the object
 * type, the function appropriate to that type is executed.
 *
 * Return value is that of the altered object.
 *
 * oldSchemaAddr is an output argument which, if not NULL, is set to the object
 * address of the original schema.
 */
export function ExecAlterObjectSchemaStmt(stmt: AlterObjectSchemaStmt, oldSchemaAddr: ObjectAddress): ObjectAddress {
  const oldNspOid = [0];
  let address = new ObjectAddress();
  switch (stmt.objectType) {
    case OBJECT_EXTENSION:
      assignAs(ObjectAddress, address, AlterExtensionNamespace((stmt.object as any as String).sval, stmt.newschema, oldSchemaAddr ? oldNspOid : null));
      break;
    case OBJECT_FOREIGN_TABLE:
    case OBJECT_SEQUENCE:
    case OBJECT_TABLE:
    case OBJECT_VIEW:
    case OBJECT_MATVIEW:
      assignAs(ObjectAddress, address, AlterTableNamespace(stmt, oldSchemaAddr ? oldNspOid : null));
      break;
    case OBJECT_DOMAIN:
    case OBJECT_TYPE:
      assignAs(ObjectAddress, address, AlterTypeNamespace(stmt.object as any as List, stmt.newschema, stmt.objectType, oldSchemaAddr ? oldNspOid : null));
      break;
    // generic code path
    case OBJECT_AGGREGATE:
    case OBJECT_COLLATION:
    case OBJECT_CONVERSION:
    case OBJECT_FUNCTION:
    case OBJECT_OPERATOR:
    case OBJECT_OPCLASS:
    case OBJECT_OPFAMILY:
    case OBJECT_PROCEDURE:
    case OBJECT_ROUTINE:
    case OBJECT_STATISTIC_EXT:
    case OBJECT_TSCONFIGURATION:
    case OBJECT_TSDICTIONARY:
    case OBJECT_TSPARSER:
    case OBJECT_TSTEMPLATE:
      {
        let catalog: RelationData = null;
        let classId: Oid = 0;
        let nspOid: Oid = 0;
        assignAs(ObjectAddress, address, get_object_address(stmt.objectType, stmt.object, null, AccessExclusiveLock, false));
        classId = address.classId;
        catalog = table_open(classId, RowExclusiveLock);
        nspOid = LookupCreationNamespace(stmt.newschema);
        oldNspOid[0] = AlterObjectNamespace_internal(catalog, address.objectId, nspOid);
        table_close(catalog, RowExclusiveLock);
      }
      break;
    default:
      throw elog(21, $c, 593, 'ExecAlterObjectSchemaStmt')("unrecognized AlterObjectSchemaStmt type: %d", stmt.objectType | 0);
      return cloneAs(ObjectAddress, InvalidObjectAddress); // keep compiler happy
  }
  if (oldSchemaAddr) {
    oldSchemaAddr.classId = 2615;
    oldSchemaAddr.objectId = oldNspOid[0];
    oldSchemaAddr.objectSubId = 0;
  }
  return address;
}

/**
 * Change an object's namespace given its classOid and object Oid.
 *
 * Objects that don't have a namespace should be ignored, as should
 * dependent types such as array types.
 *
 * This function is currently used only by ALTER EXTENSION SET SCHEMA,
 * so it only needs to cover object kinds that can be members of an
 * extension, and it can silently ignore dependent types --- we assume
 * those will be moved when their parent object is moved.
 *
 * Returns the OID of the object's previous namespace, or InvalidOid if
 * object doesn't have a schema or was ignored due to being a dependent type.
 */
export function AlterObjectNamespace_oid(classId: Oid, objid: Oid, nspOid: Oid, objsMoved: ObjectAddresses): Oid {
  let oldNspOid: Oid = InvalidOid;
  switch (classId) {
    case RelationRelationId:
      {
        let rel: RelationData = null;
        rel = relation_open(objid, AccessExclusiveLock);
        oldNspOid = rel.rd_rel.relnamespace;
        AlterTableNamespaceInternal(rel, oldNspOid, nspOid, objsMoved);
        relation_close(rel, NoLock);
        break;
      }
    case TypeRelationId:
      oldNspOid = AlterTypeNamespace_oid(objid, nspOid, true, objsMoved);
      break;
    case ProcedureRelationId:
    case CollationRelationId:
    case ConversionRelationId:
    case OperatorRelationId:
    case OperatorClassRelationId:
    case OperatorFamilyRelationId:
    case StatisticExtRelationId:
    case TSParserRelationId:
    case TSDictionaryRelationId:
    case TSTemplateRelationId:
    case TSConfigRelationId:
      {
        let catalog: RelationData = null;
        catalog = table_open(classId, RowExclusiveLock);
        oldNspOid = AlterObjectNamespace_internal(catalog, objid, nspOid);
        table_close(catalog, RowExclusiveLock);
      }
      break;
    default:
      // ignore object types that don't have schema-qualified names
  }
  return oldNspOid;
}

/**
 * Generic function to change the namespace of a given object, for simple
 * cases (won't work for tables, nor other cases where we need to do more
 * than change the namespace column of a single catalog entry).
 *
 * rel: catalog relation containing object (RowExclusiveLock'd by caller)
 * objid: OID of object to change the namespace of
 * nspOid: OID of new namespace
 *
 * Returns the OID of the object's previous namespace.
 */
export function AlterObjectNamespace_internal(rel: RelationData, objid: Oid, nspOid: Oid): Oid {
  const classId: Oid = rel.rd_id;
  const oidCacheId: SysCacheIdentifier = get_object_catcache_oid(classId);
  const nameCacheId: SysCacheIdentifier = get_object_catcache_name(classId);
  const Anum_name: AttrNumber = get_object_attnum_name(classId);
  const Anum_namespace: AttrNumber = get_object_attnum_namespace(classId);
  const Anum_owner: AttrNumber = get_object_attnum_owner(classId);
  let oldNspOid: Oid = 0;
  let name: Datum = 0;
  let namespace: Datum = 0;
  const isnull = [false];
  let tup: HeapTupleData = null;
  let newtup: HeapTupleData = null;
  let values: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  let replaces: Arr<boolean> = null;
  tup = SearchSysCacheCopy(oidCacheId, ObjectIdGetDatum(objid), 0, 0, 0);
  if (tup === null) { // should not happen
    throw elog(21, $c, 706, 'AlterObjectNamespace_internal')("cache lookup failed for object %u of catalog \"%s\"", objid, rel.rd_rel.relname.data);
  }
  name = heap_getattr(tup, Anum_name, rel.rd_att, isnull);
  namespace = heap_getattr(tup, Anum_namespace, rel.rd_att, isnull);
  oldNspOid = DatumGetObjectId(namespace);
  // If the object is already in the correct namespace, we don't need to do
  // anything except fire the object access hook.
  if (oldNspOid === nspOid) {
    if (object_access_hook) {
      RunObjectPostAlterHook(classId, objid, 0, 0, false);
    }
    return oldNspOid;
  }
  // Check basic namespace related issues
  CheckSetNamespace(oldNspOid, nspOid);
  // Permission checks ... superusers can always do it
  if (!superuser()) {
    let owner: Datum = 0;
    let ownerId: Oid = 0;
    let aclresult: AclResult = 0;
    // Fail if object does not have an explicit owner
    if (Anum_owner <= 0) {
      throw ereport(21, $c, 738, 'AlterObjectNamespace_internal')(errcode(16797828), errmsg("must be superuser to set schema of %s", getObjectDescriptionOids(classId, objid)));
    }
    // Otherwise, must be owner of the existing object
    owner = heap_getattr(tup, Anum_owner, rel.rd_att, isnull);
    ownerId = DatumGetObjectId(owner);
    if (!has_privs_of_role(GetUserId(), ownerId)) {
      aclcheck_error(ACLCHECK_NOT_OWNER, get_object_type(classId, objid), DatumGetName(name).data);
    }
    // User must have CREATE privilege on new namespace
    aclresult = object_aclcheck(NamespaceRelationId, nspOid, GetUserId(), 512n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(nspOid));
    }
  }
  // Check for duplicate name (more friendly than unique-index failure).
  // Since this is just a friendliness check, we can just skip it in cases
  // where there isn't suitable support.
  if (classId === ProcedureRelationId) {
    const proc: FormData_pg_proc = FormData_pg_proc.of(GETSTRUCT(tup));
    IsThereFunctionInNamespace(proc.proname.data, proc.pronargs, proc.proargtypes, nspOid);
  } else if (classId === CollationRelationId) {
    const coll: FormData_pg_collation = FormData_pg_collation.of(GETSTRUCT(tup));
    IsThereCollationInNamespace(coll.collname.data, nspOid);
  } else if (classId === OperatorClassRelationId) {
    const opc: FormData_pg_opclass = FormData_pg_opclass.of(GETSTRUCT(tup));
    IsThereOpClassInNamespace(opc.opcname.data, opc.opcmethod, nspOid);
  } else if (classId === OperatorFamilyRelationId) {
    const opf: FormData_pg_opfamily = FormData_pg_opfamily.of(GETSTRUCT(tup));
    IsThereOpFamilyInNamespace(opf.opfname.data, opf.opfmethod, nspOid);
  } else if ((nameCacheId | 0) >= 0 && SearchSysCacheExists(nameCacheId, name, ObjectIdGetDatum(nspOid), 0, 0)) {
    report_namespace_conflict(classId, DatumGetName(name).data, nspOid);
  }
  // Build modified tuple
  values = newArray<Datum>(rel.rd_rel.relnatts, 0);
  nulls = newArray(rel.rd_rel.relnatts, false);
  replaces = newArray(rel.rd_rel.relnatts, false);
  values[Anum_namespace - 1] = ObjectIdGetDatum(nspOid);
  replaces[Anum_namespace - 1] = true;
  newtup = heap_modify_tuple(tup, rel.rd_att, values, nulls, replaces);
  // Perform actual update
  CatalogTupleUpdate(rel, tup.t_self, newtup);
  // Release memory
  pfree(values);
  pfree(typed(nulls, "bool"));
  pfree(typed(replaces, "bool"));
  // update dependency to point to the new schema
  if (changeDependencyFor(classId, objid, NamespaceRelationId, oldNspOid, nspOid) !== 1) {
    throw elog(21, $c, 818, 'AlterObjectNamespace_internal')("could not change schema dependency for object %u", objid);
  }
  if (object_access_hook) {
    RunObjectPostAlterHook(classId, objid, 0, 0, false);
  }
  return oldNspOid;
}

/**
 * Executes an ALTER OBJECT / OWNER TO statement.  Based on the object
 * type, the function appropriate to that type is executed.
 */
export function ExecAlterOwnerStmt(stmt: AlterOwnerStmt): ObjectAddress {
  const newowner: Oid = get_rolespec_oid(stmt.newowner, false);
  switch (stmt.objectType) {
    case OBJECT_DATABASE:
      return AlterDatabaseOwner((stmt.object as any as String).sval, newowner);
    case OBJECT_SCHEMA:
      return AlterSchemaOwner((stmt.object as any as String).sval, newowner);
    case OBJECT_TYPE:
    case OBJECT_DOMAIN: // same as TYPE
      return AlterTypeOwner(stmt.object as any as List, newowner, stmt.objectType);
      break;
    case OBJECT_FDW:
      return AlterForeignDataWrapperOwner((stmt.object as any as String).sval, newowner);
    case OBJECT_FOREIGN_SERVER:
      return AlterForeignServerOwner((stmt.object as any as String).sval, newowner);
    case OBJECT_EVENT_TRIGGER:
      return AlterEventTriggerOwner((stmt.object as any as String).sval, newowner);
    case OBJECT_PUBLICATION:
      return AlterPublicationOwner((stmt.object as any as String).sval, newowner);
    case OBJECT_SUBSCRIPTION:
      return AlterSubscriptionOwner((stmt.object as any as String).sval, newowner);
    // Generic cases
    case OBJECT_AGGREGATE:
    case OBJECT_COLLATION:
    case OBJECT_CONVERSION:
    case OBJECT_FUNCTION:
    case OBJECT_LANGUAGE:
    case OBJECT_LARGEOBJECT:
    case OBJECT_OPERATOR:
    case OBJECT_OPCLASS:
    case OBJECT_OPFAMILY:
    case OBJECT_PROCEDURE:
    case OBJECT_ROUTINE:
    case OBJECT_STATISTIC_EXT:
    case OBJECT_TABLESPACE:
    case OBJECT_TSDICTIONARY:
    case OBJECT_TSCONFIGURATION:
      {
        let address = new ObjectAddress();
        assignAs(ObjectAddress, address, get_object_address(stmt.objectType, stmt.object, null, AccessExclusiveLock, false));
        AlterObjectOwner_internal(address.classId, address.objectId, newowner);
        return address;
      }
      break;
    default:
      throw elog(21, $c, 901, 'ExecAlterOwnerStmt')("unrecognized AlterOwnerStmt type: %d", stmt.objectType | 0);
      return cloneAs(ObjectAddress, InvalidObjectAddress); // keep compiler happy
  }
}

/**
 * Generic function to change the ownership of a given object, for simple
 * cases (won't work for tables, nor other cases where we need to do more than
 * change the ownership column of a single catalog entry).
 *
 * classId: OID of catalog containing object
 * objectId: OID of object to change the ownership of
 * new_ownerId: OID of new object owner
 *
 * This will work on large objects, but we have to beware of the fact that
 * classId isn't the OID of the catalog to modify in that case.
 */
export function AlterObjectOwner_internal(classId: Oid, objectId: Oid, new_ownerId: Oid): void {
  // For large objects, the catalog to modify is pg_largeobject_metadata
  const catalogId: Oid = classId === LargeObjectRelationId ? LargeObjectMetadataRelationId : classId;
  const Anum_oid: AttrNumber = get_object_attnum_oid(catalogId);
  const Anum_owner: AttrNumber = get_object_attnum_owner(catalogId);
  const Anum_namespace: AttrNumber = get_object_attnum_namespace(catalogId);
  const Anum_acl: AttrNumber = get_object_attnum_acl(catalogId);
  const Anum_name: AttrNumber = get_object_attnum_name(catalogId);
  let rel: RelationData = null;
  let oldtup: HeapTupleData = null;
  let datum: Datum = 0;
  const isnull = [false];
  let old_ownerId: Oid = 0;
  let namespaceId: Oid = InvalidOid;
  rel = table_open(catalogId, RowExclusiveLock);
  // Search tuple and lock it.
  oldtup = get_catalog_object_by_oid_extended(rel, Anum_oid, objectId, true);
  if (oldtup === null) {
    throw elog(21, $c, 942, 'AlterObjectOwner_internal')("cache lookup failed for object %u of catalog \"%s\"", objectId, rel.rd_rel.relname.data);
  }
  datum = heap_getattr(oldtup, Anum_owner, rel.rd_att, isnull);
  old_ownerId = DatumGetObjectId(datum);
  if (Anum_namespace !== InvalidAttrNumber) {
    datum = heap_getattr(oldtup, Anum_namespace, rel.rd_att, isnull);
    namespaceId = DatumGetObjectId(datum);
  }
  if (old_ownerId !== new_ownerId) {
    let nattrs: AttrNumber = 0;
    let newtup: HeapTupleData = null;
    let values: Arr<Datum> = null;
    let nulls: Arr<boolean> = null;
    let replaces: Arr<boolean> = null;
    // Superusers can bypass permission checks
    if (!superuser()) {
      // must be owner
      if (!has_privs_of_role(GetUserId(), old_ownerId)) {
        let objname: Ptr = null;
        if (Anum_name !== InvalidAttrNumber) {
          datum = heap_getattr(oldtup, Anum_name, rel.rd_att, isnull);
          objname = DatumGetName(datum).data;
        } else {
          const namebuf = newBytes(64);
          pg_snprintf(namebuf, 64, "%u", objectId);
          objname = namebuf;
        }
        aclcheck_error(ACLCHECK_NOT_OWNER, get_object_type(catalogId, objectId), objname);
      }
      // Must be able to become new owner
      check_can_set_role(GetUserId(), new_ownerId);
      // New owner must have CREATE privilege on namespace
      if (namespaceId !== 0) {
        let aclresult: AclResult = 0;
        aclresult = object_aclcheck(NamespaceRelationId, namespaceId, new_ownerId, 512n);
        if (aclresult !== ACLCHECK_OK) {
          aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(namespaceId));
        }
      }
    }
    // Build a modified tuple
    nattrs = rel.rd_rel.relnatts;
    values = newArray<Datum>(nattrs, 0);
    nulls = newArray(nattrs, false);
    replaces = newArray(nattrs, false);
    values[Anum_owner - 1] = ObjectIdGetDatum(new_ownerId);
    replaces[Anum_owner - 1] = true;
    // Determine the modified ACL for the new owner.  This is only
    // necessary when the ACL is non-null.
    if (Anum_acl !== InvalidAttrNumber) {
      datum = heap_getattr(oldtup, Anum_acl, rel.rd_att, isnull);
      if (!isnull[0]) {
        let newAcl: ArrayType = null;
        newAcl = aclnewowner(ArrayType.of(pg_detoast_datum(DatumGetPointer(datum))), old_ownerId, new_ownerId);
        values[Anum_acl - 1] = newAcl ?? 0;
        replaces[Anum_acl - 1] = true;
      }
    }
    newtup = heap_modify_tuple(oldtup, rel.rd_att, values, nulls, replaces);
    // Perform actual update
    CatalogTupleUpdate(rel, newtup.t_self, newtup);
    UnlockTuple(rel, oldtup.t_self, InplaceUpdateTupleLock);
    // Update owner dependency reference
    changeDependencyOnOwner(classId, objectId, new_ownerId);
    // Release memory
    pfree(values);
    pfree(typed(nulls, "bool"));
    pfree(typed(replaces, "bool"));
  } else {
    UnlockTuple(rel, oldtup.t_self, InplaceUpdateTupleLock);
  }
  // Note the post-alter hook gets classId not catalogId
  if (object_access_hook) {
    RunObjectPostAlterHook(classId, objectId, 0, 0, false);
  }
  table_close(rel, RowExclusiveLock);
}
