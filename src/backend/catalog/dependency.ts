// dependency.c
//   Routines to support inter-object dependencies.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/catalog/dependency.c
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext, systable_recheck_tuple } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { aclcheck_error_type, object_aclcheck } from './aclchk.ts';
import { IsPinnedObject, IsSharedRelation } from './catalog.ts';
import { RemoveAttributeById, heap_drop_with_catalog } from './heap.ts';
import { index_drop } from './index.ts';
import { CatalogTupleDelete } from './indexing.ts';
import { isAnyTempNamespace, isTempNamespace } from './namespace.ts';
import { RunObjectDropHook, object_access_hook } from './objectaccess.ts';
import { getObjectDescription, get_object_attnum_oid, get_object_catcache_oid, get_object_class_descr, get_object_namespace, get_object_oid_index } from './objectaddress.ts';
import { RemoveAttrDefaultById } from './pg_attrdef.ts';
import { RemoveConstraintById } from './pg_constraint.ts';
import { recordDependencyOn, recordMultipleDependencies } from './pg_depend.ts';
import { LargeObjectDrop } from './pg_largeobject.ts';
import { deleteSharedDependencyRecordsFor } from './pg_shdepend.ts';
import { DeleteComments } from '../commands/comment.ts';
import { EventTriggerSQLDropAddObject, EventTriggerSupportsObject, trackDroppedObjectsNeeded } from '../commands/event_trigger.ts';
import { CurrentExtensionObject, RemoveExtensionById, creating_extension } from '../commands/extension.ts';
import { RemoveFunctionById } from '../commands/functioncmds.ts';
import { RemoveOperatorById } from '../commands/operatorcmds.ts';
import { RemovePolicyById } from '../commands/policy.ts';
import { RemovePublicationById, RemovePublicationRelById, RemovePublicationSchemaById } from '../commands/publicationcmds.ts';
import { DeleteSecurityLabel } from '../commands/seclabel.ts';
import { DeleteSequenceTuple } from '../commands/sequence.ts';
import { RemoveStatisticsById } from '../commands/statscmds.ts';
import { RemoveTriggerById } from '../commands/trigger.ts';
import { RemoveTSConfigurationById } from '../commands/tsearchcmds.ts';
import { RemoveTypeById } from '../commands/typecmds.ts';
import { lcons, list_delete_first, list_make1_impl } from '../nodes/list.ts';
import { exprType, expression_tree_walker_impl, query_tree_walker_impl } from '../nodes/nodeFuncs.ts';
import { RemoveRewriteRuleById } from '../rewrite/rewriteRemove.ts';
import { LockDatabaseObject, LockRelationOid, LockSharedObject, UnlockDatabaseObject, UnlockRelationOid, UnlockSharedObject } from '../storage/lmgr/lmgr.ts';
import { getBaseType, get_rel_relkind, get_typ_typrelid } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheExists } from '../utils/cache/syscache.ts';
import { errcode, errdetail_internal, errdetail_log, errhint, errmsg, errmsg_internal, errmsg_plural, message_level_is_interesting } from '../utils/error/elog.ts';
import { get_expr_result_tupdesc } from '../utils/fmgr/funcapi.ts';
import { appendStringInfo, appendStringInfoChar, initStringInfo } from '../../common/stringinfo.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { DEPENDENCY_AUTO, DEPENDENCY_AUTO_EXTENSION, DEPENDENCY_EXTENSION, DEPENDENCY_INTERNAL, DEPENDENCY_NORMAL, DEPENDENCY_PARTITION_PRI, DEPENDENCY_PARTITION_SEC, PERFORM_DELETION_CONCURRENTLY, PERFORM_DELETION_CONCURRENT_LOCK, PERFORM_DELETION_INTERNAL, PERFORM_DELETION_QUIETLY, PERFORM_DELETION_SKIP_EXTENSIONS, PERFORM_DELETION_SKIP_ORIGINAL } from '../../include/catalog/dependency.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { AccessMethodRelationId } from '../../include/catalog/pg_am_d.ts';
import { AccessMethodOperatorRelationId } from '../../include/catalog/pg_amop_d.ts';
import { AccessMethodProcedureRelationId } from '../../include/catalog/pg_amproc_d.ts';
import { AttrDefaultRelationId } from '../../include/catalog/pg_attrdef_d.ts';
import { AuthMemRelationId } from '../../include/catalog/pg_auth_members_d.ts';
import { AuthIdRelationId } from '../../include/catalog/pg_authid_d.ts';
import { CastRelationId } from '../../include/catalog/pg_cast_d.ts';
import { RELKIND_INDEX, RELKIND_PARTITIONED_INDEX, RELKIND_RELATION, RELKIND_SEQUENCE, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { CollationRelationId, DEFAULT_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { ConstraintRelationId } from '../../include/catalog/pg_constraint_d.ts';
import { ConversionRelationId } from '../../include/catalog/pg_conversion_d.ts';
import { DatabaseRelationId } from '../../include/catalog/pg_database_d.ts';
import { DefaultAclRelationId } from '../../include/catalog/pg_default_acl_d.ts';
import { FormData_pg_depend } from '../../include/catalog/pg_depend.ts';
import { Anum_pg_depend_classid, Anum_pg_depend_objid, Anum_pg_depend_objsubid, Anum_pg_depend_refclassid, Anum_pg_depend_refobjid, Anum_pg_depend_refobjsubid, DependDependerIndexId, DependReferenceIndexId, DependRelationId } from '../../include/catalog/pg_depend_d.ts';
import { EventTriggerRelationId } from '../../include/catalog/pg_event_trigger_d.ts';
import { ExtensionRelationId } from '../../include/catalog/pg_extension_d.ts';
import { ForeignDataWrapperRelationId } from '../../include/catalog/pg_foreign_data_wrapper_d.ts';
import { ForeignServerRelationId } from '../../include/catalog/pg_foreign_server_d.ts';
import { Anum_pg_init_privs_classoid, Anum_pg_init_privs_objoid, Anum_pg_init_privs_objsubid, InitPrivsObjIndexId, InitPrivsRelationId } from '../../include/catalog/pg_init_privs_d.ts';
import { LanguageRelationId } from '../../include/catalog/pg_language_d.ts';
import { LargeObjectRelationId } from '../../include/catalog/pg_largeobject_d.ts';
import { NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { OperatorClassRelationId } from '../../include/catalog/pg_opclass_d.ts';
import { OperatorRelationId } from '../../include/catalog/pg_operator_d.ts';
import { OperatorFamilyRelationId } from '../../include/catalog/pg_opfamily_d.ts';
import { ParameterAclRelationId } from '../../include/catalog/pg_parameter_acl_d.ts';
import { PolicyRelationId } from '../../include/catalog/pg_policy_d.ts';
import { ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { PublicationRelationId } from '../../include/catalog/pg_publication_d.ts';
import { PublicationNamespaceRelationId } from '../../include/catalog/pg_publication_namespace_d.ts';
import { PublicationRelRelationId } from '../../include/catalog/pg_publication_rel_d.ts';
import { RewriteRelationId } from '../../include/catalog/pg_rewrite_d.ts';
import { StatisticExtRelationId } from '../../include/catalog/pg_statistic_ext_d.ts';
import { SubscriptionRelationId } from '../../include/catalog/pg_subscription_d.ts';
import { TableSpaceRelationId } from '../../include/catalog/pg_tablespace_d.ts';
import { TransformRelationId } from '../../include/catalog/pg_transform_d.ts';
import { TriggerRelationId } from '../../include/catalog/pg_trigger_d.ts';
import { TSConfigRelationId } from '../../include/catalog/pg_ts_config_d.ts';
import { TSDictionaryRelationId } from '../../include/catalog/pg_ts_dict_d.ts';
import { TSParserRelationId } from '../../include/catalog/pg_ts_parser_d.ts';
import { TSTemplateRelationId } from '../../include/catalog/pg_ts_template_d.ts';
import { RECORDOID, REGCLASSOID, REGCOLLATIONOID, REGCONFIGOID, REGDATABASEOID, REGDICTIONARYOID, REGNAMESPACEOID, REGOPERATOROID, REGOPEROID, REGPROCEDUREOID, REGPROCOID, REGROLEOID, REGTYPEOID, TypeRelationId } from '../../include/catalog/pg_type_d.ts';
import { UserMappingRelationId } from '../../include/catalog/pg_user_mapping_d.ts';
import { COLLOID, NAMESPACEOID, OPEROID, PROCOID, RELOID, TSCONFIGOID, TSDICTOID, TYPEOID } from '../../include/catalog/syscache_ids.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { CMD_INSERT, CMD_UPDATE, T_Aggref, T_ArrayCoerceExpr, T_CTECycleClause, T_CoerceToDomain, T_CoerceViaIO, T_CollateExpr, T_Const, T_ConvertRowtypeExpr, T_DistinctExpr, T_FieldSelect, T_FieldStore, T_FuncExpr, T_List, T_NextValueExpr, T_NullIfExpr, T_OnConflictExpr, T_OpExpr, T_Param, T_Query, T_RangeTblEntry, T_RangeTblFunction, T_RelabelType, T_RowCompareExpr, T_RowExpr, T_ScalarArrayOpExpr, T_SetOperationStmt, T_SortGroupClause, T_SubPlan, T_SubscriptingRef, T_TableFunc, T_TableSampleClause, T_Var, T_WindowClause, T_WindowFunc } from '../../include/nodes/nodes.ts';
import { ACL_USAGE, DROP_CASCADE, DROP_RESTRICT, RTE_FUNCTION, RTE_JOIN, RTE_NAMEDTUPLESTORE, RTE_RELATION, RangeTblEntry } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell, list_nth } from '../../include/nodes/pg_list.inline.ts';
import { AccessExclusiveLock, AccessShareLock, RowExclusiveLock, ShareUpdateExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_OK } from '../../include/utils/acl.ts';
import { DEBUG2, NOTICE } from '../../include/utils/elog.ts';
import { F_INT4EQ, F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { $, Arr, Layout, Ptr, Struct, allocArray, allocObjs, assignAs, bare, elemAt, firstOf, reallocOf, sizeof, toInt16 } from '../../runtime/c.ts';
import { DatumGetObjectId, Int32GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import { check_stack_depth } from '../../runtime/sys.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { DependencyType } from '../../include/catalog/dependency.ts';
import type { SysCacheIdentifier } from '../../include/catalog/syscache_ids.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { CTECycleClause, DropBehavior, Query, RangeTblFunction, SetOperationStmt, SortGroupClause, TableSampleClause, WindowClause } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Aggref, ArrayCoerceExpr, CoerceToDomain, CoerceViaIO, CollateExpr, Const, ConvertRowtypeExpr, FieldSelect, FieldStore, FuncExpr, NextValueExpr, OnConflictExpr, OpExpr, Param, RelabelType, RowCompareExpr, RowExpr, ScalarArrayOpExpr, SubscriptingRef, TableFunc, TargetEntry, Var, WindowFunc } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export const DEPFLAG_ORIGINAL = 1;
export const DEPFLAG_NORMAL = 2;
export const DEPFLAG_REVERSE = 64;
export const DEPFLAG_IS_PART = 128;
export const DEPFLAG_AUTO = 4;
export const DEPFLAG_INTERNAL = 8;
export const DEPFLAG_PARTITION = 16;
export const DEPFLAG_EXTENSION = 32;
export const DEPFLAG_SUBOBJECT = 256;
export const MAX_REPORTED_DEPS = 100;

/**
 * Deletion processing requires additional state for each ObjectAddress that
 * it's planning to delete.  For simplicity and code-sharing we make the
 * ObjectAddresses code support arrays with or without this extra state.
 */
export class ObjectAddressExtra extends Struct {
  /** bitmask, see bit definitions below */
  flags: number = 0;
  /** object whose deletion forced this one */
  dependee: ObjectAddress = new ObjectAddress();
  $copy(s: any): void { this.flags = s.flags; this.dependee.$set(s.dependee); }
  $clear(): void { this.flags = 0; this.dependee.$zero(); }
  static at(p: ObjectAddressExtra, i: number): ObjectAddressExtra { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["flags", 0, "i32", 0], ["dependee", 4, "obj", 0, () => ObjectAddress]];
}

/** expansible list of ObjectAddresses */
export class ObjectAddresses extends Struct {
  /** => palloc'd array */
  refs: ObjectAddress = null;
  /** => palloc'd array, or NULL if not used */
  extras: ObjectAddressExtra = null;
  /** current number of references */
  numrefs: number = 0;
  /** current size of palloc'd array(s) */
  maxrefs: number = 0;
  $copy(s: any): void { this.refs = s.refs; this.extras = s.extras; this.numrefs = s.numrefs; this.maxrefs = s.maxrefs; }
  $clear(): void { this.refs = null; this.extras = null; this.numrefs = 0; this.maxrefs = 0; }
  static at(p: ObjectAddresses, i: number): ObjectAddresses { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["refs", 0, "ptr", 0], ["extras", 8, "ptr", 0], ["numrefs", 16, "i32", 0], ["maxrefs", 20, "i32", 0]];
}

/** threaded list of ObjectAddresses, for recursion detection */
export class ObjectAddressStack extends Struct {
  /** object being visited */
  object: ObjectAddress = null;
  /** its current flag bits */
  flags: number = 0;
  /** next outer stack level */
  next: ObjectAddressStack = null;
  $copy(s: any): void { this.object = s.object; this.flags = s.flags; this.next = s.next; }
  $clear(): void { this.object = null; this.flags = 0; this.next = null; }
  static at(p: ObjectAddressStack, i: number): ObjectAddressStack { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["object", 0, "ptr", 0], ["flags", 8, "i32", 0], ["next", 16, "ptr", 0]];
}

/** temporary storage in findDependentObjects */
export class ObjectAddressAndFlags extends bare(ObjectAddress) {
  /** flags to pass down when recursing to obj */
  subflags: number = 0;
  constructor() { super(); this.classId = 0; this.objectId = 0; this.objectSubId = 0; }
  $copy(s: any): void { super.$copy(s); this.subflags = s.subflags; }
  $clear(): void { super.$clear(); this.subflags = 0; }
  static at(p: ObjectAddressAndFlags, i: number): ObjectAddressAndFlags { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["subflags", 12, "i32", 0]];
}

/** for find_expr_references_walker */
export class find_expr_references_context extends Struct {
  /** addresses being accumulated */
  addrs: ObjectAddresses = null;
  /** list of rangetables to resolve Vars */
  rtables: List = null;
  $copy(s: any): void { this.addrs = s.addrs; this.rtables = s.rtables; }
  $clear(): void { this.addrs = null; this.rtables = null; }
  static at(p: find_expr_references_context, i: number): find_expr_references_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["addrs", 0, "ptr", 0], ["rtables", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'dependency.c';

// Deletion processing requires additional state for each ObjectAddress that
// it's planning to delete.  For simplicity and code-sharing we make the
// ObjectAddresses code support arrays with or without this extra state.

// bitmask, see bit definitions below

// object whose deletion forced this one

// ObjectAddressExtra flag bits

// an original deletion target

// reached via normal dependency

// reached via auto dependency

// reached via internal dependency

// reached via partition dependency

// reached via extension dependency

// reverse internal/extension link

// has a partition dependency

// subobject of another deletable object

// expansible list of ObjectAddresses

// => palloc'd array

// => palloc'd array, or NULL if not used

// current number of references

// current size of palloc'd array(s)

// typedef ObjectAddresses appears in dependency.h

// threaded list of ObjectAddresses, for recursion detection

// object being visited

// its current flag bits

// next outer stack level

// temporary storage in findDependentObjects

// object to be deleted --- MUST BE FIRST

// flags to pass down when recursing to obj

// for find_expr_references_walker

// addresses being accumulated

// list of rangetables to resolve Vars

/**
 * Go through the objects given running the final actions on them, and execute
 * the actual deletion.
 */
export function deleteObjectsInList(targetObjects: ObjectAddresses, depRel: Arr<RelationData>, flags: number): void {
  let i: number = 0;
  // Keep track of objects for event triggers, if necessary.
  if (trackDroppedObjectsNeeded() && (flags & PERFORM_DELETION_INTERNAL) === 0) {
    for (i = 0; i < targetObjects.numrefs; i++) {
      const thisobj: ObjectAddress = ObjectAddress.at(targetObjects.refs, i);
      const extra: ObjectAddressExtra = ObjectAddressExtra.at(targetObjects.extras, i);
      let original: boolean = false;
      let normal: boolean = false;
      if (extra.flags & DEPFLAG_ORIGINAL) {
        original = true;
      }
      if (extra.flags & DEPFLAG_NORMAL) {
        normal = true;
      }
      if (extra.flags & DEPFLAG_REVERSE) {
        normal = true;
      }
      if (EventTriggerSupportsObject(thisobj)) {
        EventTriggerSQLDropAddObject(thisobj, original, normal);
      }
    }
  }
  // Delete all the objects in the proper order, except that if told to, we
  // should skip the original object(s).
  for (i = 0; i < targetObjects.numrefs; i++) {
    const thisobj: ObjectAddress = ObjectAddress.at(targetObjects.refs, i);
    const thisextra: ObjectAddressExtra = ObjectAddressExtra.at(targetObjects.extras, i);
    if ((flags & PERFORM_DELETION_SKIP_ORIGINAL) !== 0 && (thisextra.flags & DEPFLAG_ORIGINAL) !== 0) {
      continue;
    }
    deleteOneObject(thisobj, depRel, flags);
  }
}

/**
 * performDeletion: attempt to drop the specified object.  If CASCADE
 * behavior is specified, also drop any dependent objects (recursively).
 * If RESTRICT behavior is specified, error out if there are any dependent
 * objects, except for those that should be implicitly dropped anyway
 * according to the dependency type.
 *
 * This is the outer control routine for all forms of DROP that drop objects
 * that can participate in dependencies.  Note that performMultipleDeletions
 * is a variant on the same theme; if you change anything here you'll likely
 * need to fix that too.
 *
 * Bits in the flags argument can include:
 *
 * PERFORM_DELETION_INTERNAL: indicates that the drop operation is not the
 * direct result of a user-initiated action.  For example, when a temporary
 * schema is cleaned out so that a new backend can use it, or when a column
 * default is dropped as an intermediate step while adding a new one, that's
 * an internal operation.  On the other hand, when we drop something because
 * the user issued a DROP statement against it, that's not internal. Currently
 * this suppresses calling event triggers and making some permissions checks.
 *
 * PERFORM_DELETION_CONCURRENTLY: perform the drop concurrently.  This does
 * not currently work for anything except dropping indexes; don't set it for
 * other object types or you may get strange results.
 *
 * PERFORM_DELETION_QUIETLY: reduce message level from NOTICE to DEBUG2.
 *
 * PERFORM_DELETION_SKIP_ORIGINAL: do not delete the specified object(s),
 * but only what depends on it/them.
 *
 * PERFORM_DELETION_SKIP_EXTENSIONS: do not delete extensions, even when
 * deleting objects that are part of an extension.  This should generally
 * be used only when dropping temporary objects.
 *
 * PERFORM_DELETION_CONCURRENT_LOCK: perform the drop normally but with a lock
 * as if it were concurrent.  This is used by REINDEX CONCURRENTLY.
 */
export function performDeletion(object: ObjectAddress, behavior: DropBehavior, flags: number): void {
  const depRel = [null] as Arr<RelationData>;
  let targetObjects: ObjectAddresses = null;
  // We save some cycles by opening pg_depend just once and passing the
  // Relation pointer down to all the recursive deletion steps.
  depRel[0] = table_open(DependRelationId, RowExclusiveLock);
  // Acquire deletion lock on the target object.  (Ideally the caller has
  // done this already, but many places are sloppy about it.)
  AcquireDeletionLock(object, 0);
  // Construct a list of objects to delete (ie, the given object plus
  // everything directly or indirectly dependent on it).
  targetObjects = new_object_addresses();
  findDependentObjects(object, DEPFLAG_ORIGINAL, flags, null, targetObjects, null, depRel);
  // empty stack
  // no pendingObjects
  // Check if deletion is allowed, and report about cascaded deletes.
  reportDependentObjects(targetObjects, behavior, flags, object);
  // do the deed
  deleteObjectsInList(targetObjects, depRel, flags);
  // And clean up
  free_object_addresses(targetObjects);
  table_close(depRel[0], RowExclusiveLock);
}

/**
 * performMultipleDeletions: Similar to performDeletion, but act on multiple
 * objects at once.
 *
 * The main difference from issuing multiple performDeletion calls is that the
 * list of objects that would be implicitly dropped, for each object to be
 * dropped, is the union of the implicit-object list for all objects.  This
 * makes each check be more relaxed.
 */
export function performMultipleDeletions(objects: ObjectAddresses, behavior: DropBehavior, flags: number): void {
  const depRel = [null] as Arr<RelationData>;
  let targetObjects: ObjectAddresses = null;
  let i: number = 0;
  // No work if no objects...
  if (objects.numrefs <= 0) {
    return;
  }
  // We save some cycles by opening pg_depend just once and passing the
  // Relation pointer down to all the recursive deletion steps.
  depRel[0] = table_open(DependRelationId, RowExclusiveLock);
  // Construct a list of objects to delete (ie, the given objects plus
  // everything directly or indirectly dependent on them).  Note that
  // because we pass the whole objects list as pendingObjects context, we
  // won't get a failure from trying to delete an object that is internally
  // dependent on another one in the list; we'll just skip that object and
  // delete it when we reach its owner.
  targetObjects = new_object_addresses();
  for (i = 0; i < objects.numrefs; i++) {
    const thisobj: ObjectAddress = ObjectAddress.at(objects.refs, i);
    // Acquire deletion lock on each target object.  (Ideally the caller
    // has done this already, but many places are sloppy about it.)
    AcquireDeletionLock(thisobj, flags);
    findDependentObjects(thisobj, DEPFLAG_ORIGINAL, flags, null, targetObjects, objects, depRel);
    // empty stack
  }
  // Check if deletion is allowed, and report about cascaded deletes.
  //
  // If there's exactly one object being deleted, report it the same way as
  // in performDeletion(), else we have to be vaguer.
  reportDependentObjects(targetObjects, behavior, flags, objects.numrefs === 1 ? objects.refs : null);
  // do the deed
  deleteObjectsInList(targetObjects, depRel, flags);
  // And clean up
  free_object_addresses(targetObjects);
  table_close(depRel[0], RowExclusiveLock);
}

/**
 * findDependentObjects - find all objects that depend on 'object'
 *
 * For every object that depends on the starting object, acquire a deletion
 * lock on the object, add it to targetObjects (if not already there),
 * and recursively find objects that depend on it.  An object's dependencies
 * will be placed into targetObjects before the object itself; this means
 * that the finished list's order represents a safe deletion order.
 *
 * The caller must already have a deletion lock on 'object' itself,
 * but must not have added it to targetObjects.  (Note: there are corner
 * cases where we won't add the object either, and will also release the
 * caller-taken lock.  This is a bit ugly, but the API is set up this way
 * to allow easy rechecking of an object's liveness after we lock it.  See
 * notes within the function.)
 *
 * When dropping a whole object (subId = 0), we find dependencies for
 * its sub-objects too.
 *
 * object: the object to add to targetObjects and find dependencies on
 * objflags: flags to be ORed into the object's targetObjects entry
 * flags: PERFORM_DELETION_xxx flags for the deletion operation as a whole
 * stack: list of objects being visited in current recursion; topmost item
 *     is the object that we recursed from (NULL for external callers)
 * targetObjects: list of objects that are scheduled to be deleted
 * pendingObjects: list of other objects slated for destruction, but
 *     not necessarily in targetObjects yet (can be NULL if none)
 * *depRel: already opened pg_depend relation
 *
 * Note: objflags describes the reason for visiting this particular object
 * at this time, and is not passed down when recursing.  The flags argument
 * is passed down, since it describes what we're doing overall.
 */
export function findDependentObjects(object: ObjectAddress, objflags: number, flags: number, stack: ObjectAddressStack, targetObjects: ObjectAddresses, pendingObjects: ObjectAddresses, depRel: Arr<RelationData>): void {
  let nkeys: number = 0;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  let dependentObjects: ObjectAddressAndFlags = null;
  let numDependentObjects: number = 0;
  let maxDependentObjects: number = 0;
  // If the target object is already being visited in an outer recursion
  // level, just report the current objflags back to that level and exit.
  // This is needed to avoid infinite recursion in the face of circular
  // dependencies.
  //
  // The stack check alone would result in dependency loops being broken at
  // an arbitrary point, ie, the first member object of the loop to be
  // visited is the last one to be deleted.  This is obviously unworkable.
  // However, the check for internal dependency below guarantees that we
  // will not break a loop at an internal dependency: if we enter the loop
  // at an "owned" object we will switch and start at the "owning" object
  // instead.  We could probably hack something up to avoid breaking at an
  // auto dependency, too, if we had to.  However there are no known cases
  // where that would be necessary.
  if (stack_address_present_add_flags(object, objflags, stack)) {
    return;
  }
  // since this function recurses, it could be driven to stack overflow,
  // because of the deep dependency tree, not only due to dependency loops.
  check_stack_depth();
  // It's also possible that the target object has already been completely
  // processed and put into targetObjects.  If so, again we just add the
  // specified objflags to its entry and return.
  //
  // (Note: in these early-exit cases we could release the caller-taken
  // lock, since the object is presumably now locked multiple times; but it
  // seems not worth the cycles.)
  if (object_address_present_add_flags(object, objflags, targetObjects)) {
    return;
  }
  // If the target object is pinned, we can just error out immediately; it
  // won't have any objects recorded as depending on it.
  if (IsPinnedObject(object.classId, object.objectId)) {
    throw ereport(21, $c, 496, 'findDependentObjects')(errcode(16909442), errmsg("cannot drop %s because it is required by the database system", getObjectDescription(object, false)));
  }
  const key = allocArray(ScanKeyData, 3);
  // The target object might be internally dependent on some other object
  // (its "owner"), and/or be a member of an extension (also considered its
  // owner).  If so, and if we aren't recursing from the owning object, we
  // have to transform this deletion request into a deletion request of the
  // owning object.  (We'll eventually recurse back to this object, but the
  // owning object has to be visited first so it will be deleted after.) The
  // way to find out about this is to scan the pg_depend entries that show
  // what this object depends on.
  ScanKeyInit(key[0], Anum_pg_depend_classid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.classId));
  ScanKeyInit(key[1], Anum_pg_depend_objid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
  if (object.objectSubId !== 0) {
    // Consider only dependencies of this sub-object
    ScanKeyInit(key[2], Anum_pg_depend_objsubid, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(object.objectSubId));
    nkeys = 3;
  } else {
    // Consider dependencies of this object and any sub-objects it has
    nkeys = 2;
  }
  scan = systable_beginscan(depRel[0], DependDependerIndexId, true, null, nkeys, firstOf(key));
  let owningObject = new ObjectAddress();
  // initialize variables that loop may fill
  let partitionObject = new ObjectAddress();
  const otherObject = new ObjectAddress();
  while ((tup = systable_getnext(scan)) !== null) {
    const foundDep: FormData_pg_depend = FormData_pg_depend.of(GETSTRUCT(tup));
    otherObject.classId = foundDep.refclassid;
    otherObject.objectId = foundDep.refobjid;
    otherObject.objectSubId = foundDep.refobjsubid;
    // When scanning dependencies of a whole object, we may find rows
    // linking sub-objects of the object to the object itself.  (Normally,
    // such a dependency is implicit, but we must make explicit ones in
    // some cases involving partitioning.)  We must ignore such rows to
    // avoid infinite recursion.
    if (otherObject.classId === object.classId && otherObject.objectId === object.objectId && object.objectSubId === 0) {
      continue;
    }
    switch (foundDep.deptype) {
      case DEPENDENCY_NORMAL:
      case DEPENDENCY_AUTO:
      case DEPENDENCY_AUTO_EXTENSION:
        // no problem
        break;
      case DEPENDENCY_EXTENSION:
        // If told to, ignore EXTENSION dependencies altogether.  This
        // flag is normally used to prevent dropping extensions during
        // temporary-object cleanup, even if a temp object was created
        // during an extension script.
        if (flags & PERFORM_DELETION_SKIP_EXTENSIONS) {
          break;
        }
        // If the other object is the extension currently being
        // created/altered, ignore this dependency and continue with
        // the deletion.  This allows dropping of an extension's
        // objects within the extension's scripts, as well as corner
        // cases such as dropping a transient object created within
        // such a script.
        if (creating_extension && otherObject.classId === ExtensionRelationId && otherObject.objectId === CurrentExtensionObject) {
          break;
        }
        // Otherwise, treat this like an internal dependency
      case DEPENDENCY_INTERNAL:
        // This object is part of the internal implementation of
        // another object, or is part of the extension that is the
        // other object.  We have three cases:
        //
        // 1. At the outermost recursion level, we must disallow the
        // DROP.  However, if the owning object is listed in
        // pendingObjects, just release the caller's lock and return;
        // we'll eventually complete the DROP when we reach that entry
        // in the pending list.
        //
        // Note: the above statement is true only if this pg_depend
        // entry still exists by then; in principle, therefore, we
        // could miss deleting an item the user told us to delete.
        // However, no inconsistency can result: since we're at outer
        // level, there is no object depending on this one.
        if (stack === null) {
          if (pendingObjects !== null && object_address_present(otherObject, pendingObjects)) {
            systable_endscan(scan);
            // need to release caller's lock; see notes below
            ReleaseDeletionLock(object);
            return;
          }
          // We postpone actually issuing the error message until
          // after this loop, so that we can make the behavior
          // independent of the ordering of pg_depend entries, at
          // least if there's not more than one INTERNAL and one
          // EXTENSION dependency.  (If there's more, we'll complain
          // about a random one of them.)  Prefer to complain about
          // EXTENSION, since that's generally a more important
          // dependency.
          if (owningObject.classId === 0 || foundDep.deptype === DEPENDENCY_EXTENSION) {
            assignAs(ObjectAddress, owningObject, otherObject);
          }
          break;
        }
        // 2. When recursing from the other end of this dependency,
        // it's okay to continue with the deletion.  This holds when
        // recursing from a whole object that includes the nominal
        // other end as a component, too.  Since there can be more
        // than one "owning" object, we have to allow matches that are
        // more than one level down in the stack.
        if (stack_address_present_add_flags(otherObject, 0, stack)) {
          break;
        }
        // 3. Not all the owning objects have been visited, so
        // transform this deletion request into a delete of this
        // owning object.
        //
        // First, release caller's lock on this object and get
        // deletion lock on the owning object.  (We must release
        // caller's lock to avoid deadlock against a concurrent
        // deletion of the owning object.)
        ReleaseDeletionLock(object);
        AcquireDeletionLock(otherObject, 0);
        // The owning object might have been deleted while we waited
        // to lock it; if so, neither it nor the current object are
        // interesting anymore.  We test this by checking the
        // pg_depend entry (see notes below).
        if (!systable_recheck_tuple(scan, tup)) {
          systable_endscan(scan);
          ReleaseDeletionLock(otherObject);
          return;
        }
        // One way or the other, we're done with the scan; might as
        // well close it down before recursing, to reduce peak
        // resource consumption.
        systable_endscan(scan);
        // Okay, recurse to the owning object instead of proceeding.
        //
        // We do not need to stack the current object; we want the
        // traversal order to be as if the original reference had
        // linked to the owning object instead of this one.
        //
        // The dependency type is a "reverse" dependency: we need to
        // delete the owning object if this one is to be deleted, but
        // this linkage is never a reason for an automatic deletion.
        findDependentObjects(otherObject, DEPFLAG_REVERSE, flags, stack, targetObjects, pendingObjects, depRel);
        // The current target object should have been added to
        // targetObjects while processing the owning object; but it
        // probably got only the flag bits associated with the
        // dependency we're looking at.  We need to add the objflags
        // that were passed to this recursion level, too, else we may
        // get a bogus failure in reportDependentObjects (if, for
        // example, we were called due to a partition dependency).
        //
        // If somehow the current object didn't get scheduled for
        // deletion, bleat.  (That would imply that somebody deleted
        // this dependency record before the recursion got to it.)
        // Another idea would be to reacquire lock on the current
        // object and resume trying to delete it, but it seems not
        // worth dealing with the race conditions inherent in that.
        if (!object_address_present_add_flags(object, objflags, targetObjects)) {
          throw elog(21, $c, 723, 'findDependentObjects')("deletion of owning object %s failed to delete %s", getObjectDescription(otherObject, false), getObjectDescription(object, false));
        }
        // And we're done here.
        return;
      case DEPENDENCY_PARTITION_PRI:
        // Remember that this object has a partition-type dependency.
        // After the dependency scan, we'll complain if we didn't find
        // a reason to delete one of its partition dependencies.
        objflags |= DEPFLAG_IS_PART;
        // Also remember the primary partition owner, for error
        // messages.  If there are multiple primary owners (which
        // there should not be), we'll report a random one of them.
        assignAs(ObjectAddress, partitionObject, otherObject);
        break;
      case DEPENDENCY_PARTITION_SEC:
        // Only use secondary partition owners in error messages if we
        // find no primary owner (which probably shouldn't happen).
        if ((objflags & DEPFLAG_IS_PART) === 0) {
          assignAs(ObjectAddress, partitionObject, otherObject);
        }
        // Remember that this object has a partition-type dependency.
        // After the dependency scan, we'll complain if we didn't find
        // a reason to delete one of its partition dependencies.
        objflags |= DEPFLAG_IS_PART;
        break;
      default:
        throw elog(21, $c, 765, 'findDependentObjects')("unrecognized dependency type '%c' for %s", foundDep.deptype, getObjectDescription(object, false));
        break;
    }
  }
  systable_endscan(scan);
  // If we found an INTERNAL or EXTENSION dependency when we're at outer
  // level, complain about it now.  If we also found a PARTITION dependency,
  // we prefer to report the PARTITION dependency.  This is arbitrary but
  // seems to be more useful in practice.
  if (owningObject.classId !== 0) {
    let otherObjDesc: Ptr = null;
    if (partitionObject.classId !== 0) {
      otherObjDesc = getObjectDescription(partitionObject, false);
    } else {
      otherObjDesc = getObjectDescription(owningObject, false);
    }
    throw ereport(21, $c, 788, 'findDependentObjects')(errcode(16909442), errmsg("cannot drop %s because %s requires it", getObjectDescription(object, false), otherObjDesc), errhint("You can drop %s instead.", otherObjDesc));
  }
  // Next, identify all objects that directly depend on the current object.
  // To ensure predictable deletion order, we collect them up in
  // dependentObjects and sort the list before actually recursing.  (The
  // deletion order would be valid in any case, but doing this ensures
  // consistent output from DROP CASCADE commands, which is helpful for
  // regression testing.)
  maxDependentObjects = 128; // arbitrary initial allocation
  dependentObjects = allocObjs(ObjectAddressAndFlags, maxDependentObjects);
  numDependentObjects = 0;
  ScanKeyInit(key[0], Anum_pg_depend_refclassid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.classId));
  ScanKeyInit(key[1], Anum_pg_depend_refobjid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
  if (object.objectSubId !== 0) {
    ScanKeyInit(key[2], Anum_pg_depend_refobjsubid, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(object.objectSubId));
    nkeys = 3;
  } else {
    nkeys = 2;
  }
  scan = systable_beginscan(depRel[0], DependReferenceIndexId, true, null, nkeys, firstOf(key));
  while ((tup = systable_getnext(scan)) !== null) {
    const foundDep: FormData_pg_depend = FormData_pg_depend.of(GETSTRUCT(tup));
    let subflags: number = 0;
    otherObject.classId = foundDep.classid;
    otherObject.objectId = foundDep.objid;
    otherObject.objectSubId = foundDep.objsubid;
    // If what we found is a sub-object of the current object, just ignore
    // it.  (Normally, such a dependency is implicit, but we must make
    // explicit ones in some cases involving partitioning.)
    if (otherObject.classId === object.classId && otherObject.objectId === object.objectId && object.objectSubId === 0) {
      continue;
    }
    // Must lock the dependent object before recursing to it.
    AcquireDeletionLock(otherObject, 0);
    // The dependent object might have been deleted while we waited to
    // lock it; if so, we don't need to do anything more with it. We can
    // test this cheaply and independently of the object's type by seeing
    // if the pg_depend tuple we are looking at is still live. (If the
    // object got deleted, the tuple would have been deleted too.)
    if (!systable_recheck_tuple(scan, tup)) {
      // release the now-useless lock
      ReleaseDeletionLock(otherObject);
      // and continue scanning for dependencies
      continue;
    }
    // Check that the dependent object is not in a shared catalog, which
    // is not supported by doDeletion().
    if (IsSharedRelation(otherObject.classId)) {
      const otherObjDesc: Ptr = getObjectDescription(otherObject, false);
      throw ereport(21, $c, 877, 'findDependentObjects')(errcode(16909442), errmsg("cannot drop %s because %s depends on it", getObjectDescription(object, false), otherObjDesc), errhint("Drop %s first.", otherObjDesc));
    }
    // We do need to delete it, so identify objflags to be passed down,
    // which depend on the dependency type.
    switch (foundDep.deptype) {
      case DEPENDENCY_NORMAL:
        subflags = DEPFLAG_NORMAL;
        break;
      case DEPENDENCY_AUTO:
      case DEPENDENCY_AUTO_EXTENSION:
        subflags = DEPFLAG_AUTO;
        break;
      case DEPENDENCY_INTERNAL:
        subflags = DEPFLAG_INTERNAL;
        break;
      case DEPENDENCY_PARTITION_PRI:
      case DEPENDENCY_PARTITION_SEC:
        subflags = DEPFLAG_PARTITION;
        break;
      case DEPENDENCY_EXTENSION:
        subflags = DEPFLAG_EXTENSION;
        break;
      default:
        throw elog(21, $c, 908, 'findDependentObjects')("unrecognized dependency type '%c' for %s", foundDep.deptype, getObjectDescription(object, false));
        subflags = 0; // keep compiler quiet
        break;
    }
    // And add it to the pending-objects list
    if (numDependentObjects >= maxDependentObjects) {
      // enlarge array if needed
      maxDependentObjects = maxDependentObjects * 2;
      dependentObjects = reallocOf(dependentObjects, ObjectAddressAndFlags, maxDependentObjects * sizeof(ObjectAddressAndFlags));
    }
    assignAs(ObjectAddress, ObjectAddressAndFlags.at(dependentObjects, numDependentObjects), otherObject);
    ObjectAddressAndFlags.at(dependentObjects, numDependentObjects).subflags = subflags;
    numDependentObjects++;
  }
  systable_endscan(scan);
  // Now we can sort the dependent objects into a stable visitation order.
  // It's safe to use object_address_comparator here since the obj field is
  // first within ObjectAddressAndFlags.
  if (numDependentObjects > 1) {
    pg_qsort(dependentObjects, numDependentObjects, sizeof(ObjectAddressAndFlags), object_address_comparator);
  }
  const mystack = new ObjectAddressStack();
  // Now recurse to the dependent objects.  We must visit them first since
  // they have to be deleted before the current object.
  mystack.object = object; // set up a new stack level
  mystack.flags = objflags;
  mystack.next = stack;
  for (let i: number = 0; i < numDependentObjects; i++) {
    const depObj: ObjectAddressAndFlags = ObjectAddressAndFlags.at(dependentObjects, i);
    findDependentObjects(depObj, depObj.subflags, flags, mystack, targetObjects, pendingObjects, depRel);
  }
  pfree(dependentObjects);
  const extra = new ObjectAddressExtra();
  // Finally, we can add the target object to targetObjects.  Be careful to
  // include any flags that were passed back down to us from inner recursion
  // levels.  Record the "dependee" as being either the most important
  // partition owner if there is one, else the object we recursed from, if
  // any.  (The logic in reportDependentObjects() is such that it can only
  // need one of those objects.)
  extra.flags = mystack.flags;
  if (extra.flags & DEPFLAG_IS_PART) {
    assignAs(ObjectAddress, extra.dependee, partitionObject);
  } else if (stack) {
    assignAs(ObjectAddress, extra.dependee, stack.object);
  } else {
    extra.dependee.$zero();
  }
  add_exact_object_address_extra(object, extra, targetObjects);
}

/**
 * reportDependentObjects - report about dependencies, and fail if RESTRICT
 *
 * Tell the user about dependent objects that we are going to delete
 * (or would need to delete, but are prevented by RESTRICT mode);
 * then error out if there are any and it's not CASCADE mode.
 *
 * targetObjects: list of objects that are scheduled to be deleted
 * behavior: RESTRICT or CASCADE
 * flags: other flags for the deletion operation
 * origObject: base object of deletion, or NULL if not available
 *   (the latter case occurs in DROP OWNED)
 */
export function reportDependentObjects(targetObjects: ObjectAddresses, behavior: DropBehavior, flags: number, origObject: ObjectAddress): void {
  const msglevel: number = flags & PERFORM_DELETION_QUIETLY ? DEBUG2 : NOTICE;
  let ok: boolean = true;
  let numReportedClient: number = 0;
  let numNotReportedClient: number = 0;
  let i: number = 0;
  // If we need to delete any partition-dependent objects, make sure that
  // we're deleting at least one of their partition dependencies, too. That
  // can be detected by checking that we reached them by a PARTITION
  // dependency at some point.
  //
  // We just report the first such object, as in most cases the only way to
  // trigger this complaint is to explicitly try to delete one partition of
  // a partitioned object.
  for (i = 0; i < targetObjects.numrefs; i++) {
    const extra: ObjectAddressExtra = ObjectAddressExtra.at(targetObjects.extras, i);
    if ((extra.flags & DEPFLAG_IS_PART) !== 0 && (extra.flags & DEPFLAG_PARTITION) === 0) {
      const object: ObjectAddress = ObjectAddress.at(targetObjects.refs, i);
      const otherObjDesc: Ptr = getObjectDescription(extra.dependee, false);
      throw ereport(21, $c, 1030, 'reportDependentObjects')(errcode(16909442), errmsg("cannot drop %s because %s requires it", getObjectDescription(object, false), otherObjDesc), errhint("You can drop %s instead.", otherObjDesc));
    }
  }
  // If no error is to be thrown, and the msglevel is too low to be shown to
  // either client or server log, there's no need to do any of the rest of
  // the work.
  if (behavior === DROP_CASCADE && !message_level_is_interesting(msglevel)) {
    return;
  }
  const clientdetail = new StringInfoData();
  // We limit the number of dependencies reported to the client to
  // MAX_REPORTED_DEPS, since client software may not deal well with
  // enormous error strings.  The server log always gets a full report.
  initStringInfo(clientdetail);
  const logdetail = new StringInfoData();
  initStringInfo(logdetail);
  // We process the list back to front (ie, in dependency order not deletion
  // order), since this makes for a more understandable display.
  for (i = targetObjects.numrefs - 1; i >= 0; i--) {
    const obj: ObjectAddress = ObjectAddress.at(targetObjects.refs, i);
    const extra: ObjectAddressExtra = ObjectAddressExtra.at(targetObjects.extras, i);
    let objDesc: Ptr = null;
    // Ignore the original deletion target(s)
    if (extra.flags & DEPFLAG_ORIGINAL) {
      continue;
    }
    // Also ignore sub-objects; we'll report the whole object elsewhere
    if (extra.flags & DEPFLAG_SUBOBJECT) {
      continue;
    }
    objDesc = getObjectDescription(obj, false);
    // An object being dropped concurrently doesn't need to be reported
    if (objDesc === null) {
      continue;
    }
    // If, at any stage of the recursive search, we reached the object via
    // an AUTO, INTERNAL, PARTITION, or EXTENSION dependency, then it's
    // okay to delete it even in RESTRICT mode.
    if (extra.flags & (DEPFLAG_AUTO | DEPFLAG_INTERNAL | DEPFLAG_PARTITION | DEPFLAG_EXTENSION)) {
      // auto-cascades are reported at DEBUG2, not msglevel.  We don't
      // try to combine them with the regular message because the
      // results are too confusing when client_min_messages and
      // log_min_messages are different.
      ereport(13, $c, 1097, 'reportDependentObjects')?.(errmsg_internal("drop auto-cascades to %s", objDesc));
    } else if (behavior === DROP_RESTRICT) {
      const otherDesc: Ptr = getObjectDescription(extra.dependee, false);
      if (otherDesc) {
        if (numReportedClient < MAX_REPORTED_DEPS) {
          // separate entries with a newline
          if (clientdetail.len !== 0) {
            appendStringInfoChar(clientdetail, 10 /* \xa */);
          }
          appendStringInfo(clientdetail, "%s depends on %s", objDesc, otherDesc);
          numReportedClient++;
        } else {
          numNotReportedClient++;
        }
        // separate entries with a newline
        if (logdetail.len !== 0) {
          appendStringInfoChar(logdetail, 10 /* \xa */);
        }
        appendStringInfo(logdetail, "%s depends on %s", objDesc, otherDesc);
        pfree(otherDesc);
      } else {
        numNotReportedClient++;
      }
      ok = false;
    } else {
      if (numReportedClient < MAX_REPORTED_DEPS) {
        // separate entries with a newline
        if (clientdetail.len !== 0) {
          appendStringInfoChar(clientdetail, 10 /* \xa */);
        }
        appendStringInfo(clientdetail, "drop cascades to %s", objDesc);
        numReportedClient++;
      } else {
        numNotReportedClient++;
      }
      // separate entries with a newline
      if (logdetail.len !== 0) {
        appendStringInfoChar(logdetail, 10 /* \xa */);
      }
      appendStringInfo(logdetail, "drop cascades to %s", objDesc);
    }
    pfree(objDesc);
  }
  if (numNotReportedClient > 0) {
    appendStringInfo(clientdetail, numNotReportedClient === 1 ? "\nand %d other object (see server log for list)" : "\nand %d other objects (see server log for list)", numNotReportedClient);
  }
  if (!ok) {
    if (origObject) {
      throw ereport(21, $c, 1164, 'reportDependentObjects')(errcode(16909442), errmsg("cannot drop %s because other objects depend on it", getObjectDescription(origObject, false)), errdetail_internal("%s", clientdetail.data), errdetail_log("%s", logdetail.data), errhint("Use DROP ... CASCADE to drop the dependent objects too."));
    } else {
      throw ereport(21, $c, 1172, 'reportDependentObjects')(errcode(16909442), errmsg("cannot drop desired object(s) because other objects depend on them"), errdetail_internal("%s", clientdetail.data), errdetail_log("%s", logdetail.data), errhint("Use DROP ... CASCADE to drop the dependent objects too."));
    }
  } else if (numReportedClient > 1) {
    ereport(msglevel, $c, 1181, 'reportDependentObjects')?.(errmsg_plural($("drop cascades to %d other object"), $("drop cascades to %d other objects"), numReportedClient + numNotReportedClient, numReportedClient + numNotReportedClient), errdetail_internal("%s", clientdetail.data), errdetail_log("%s", logdetail.data));
  } else if (numReportedClient === 1) {
    // we just use the single item as-is
    ereport(msglevel, $c, 1192, 'reportDependentObjects')?.(errmsg_internal("%s", clientdetail.data));
  }
  pfree(clientdetail.data);
  pfree(logdetail.data);
}

/**
 * Drop an object by OID.  Works for most catalogs, if no special processing
 * is needed.
 */
export function DropObjectById(object: ObjectAddress): void {
  let cacheId: SysCacheIdentifier = 0;
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  cacheId = get_object_catcache_oid(object.classId);
  rel = table_open(object.classId, RowExclusiveLock);
  // Use the system cache for the oid column, if one exists.
  if ((cacheId | 0) >= 0) {
    tup = SearchSysCache1(cacheId, ObjectIdGetDatum(object.objectId));
    if (tup === null) {
      throw elog(21, $c, 1222, 'DropObjectById')("cache lookup failed for %s %u", get_object_class_descr(object.classId), object.objectId);
    }
    CatalogTupleDelete(rel, tup.t_self);
    ReleaseSysCache(tup);
  } else {
    let scan: SysScanDescData = null;
    const skey = allocArray(ScanKeyData, 1);
    ScanKeyInit(skey[0], get_object_attnum_oid(object.classId), BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
    scan = systable_beginscan(rel, get_object_oid_index(object.classId), true, null, 1, firstOf(skey));
    // we expect exactly one match
    tup = systable_getnext(scan);
    if (tup === null) {
      throw elog(21, $c, 1245, 'DropObjectById')("could not find tuple for %s %u", get_object_class_descr(object.classId), object.objectId);
    }
    CatalogTupleDelete(rel, tup.t_self);
    systable_endscan(scan);
  }
  table_close(rel, RowExclusiveLock);
}

/**
 * deleteOneObject: delete a single object for performDeletion.
 *
 * *depRel is the already-open pg_depend relation.
 */
export function deleteOneObject(object: ObjectAddress, depRel: Arr<RelationData>, flags: number): void {
  let nkeys: number = 0;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  // DROP hook of the objects being removed
  if (object_access_hook) {
    RunObjectDropHook(object.classId, object.objectId, object.objectSubId, flags);
  }
  // Close depRel if we are doing a drop concurrently.  The object deletion
  // subroutine will commit the current transaction, so we can't keep the
  // relation open across doDeletion().
  if (flags & PERFORM_DELETION_CONCURRENTLY) {
    table_close(depRel[0], RowExclusiveLock);
  }
  // Delete the object itself, in an object-type-dependent way.
  //
  // We used to do this after removing the outgoing dependency links, but it
  // seems just as reasonable to do it beforehand.  In the concurrent case
  // we *must* do it in this order, because we can't make any transactional
  // updates before calling doDeletion() --- they'd get committed right
  // away, which is not cool if the deletion then fails.
  doDeletion(object, flags);
  // Reopen depRel if we closed it above
  if (flags & PERFORM_DELETION_CONCURRENTLY) {
    depRel[0] = table_open(DependRelationId, RowExclusiveLock);
  }
  const key = allocArray(ScanKeyData, 3);
  // Now remove any pg_depend records that link from this object to others.
  // (Any records linking to this object should be gone already.)
  //
  // When dropping a whole object (subId = 0), remove all pg_depend records
  // for its sub-objects too.
  ScanKeyInit(key[0], Anum_pg_depend_classid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.classId));
  ScanKeyInit(key[1], Anum_pg_depend_objid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
  if (object.objectSubId !== 0) {
    ScanKeyInit(key[2], Anum_pg_depend_objsubid, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(object.objectSubId));
    nkeys = 3;
  } else {
    nkeys = 2;
  }
  scan = systable_beginscan(depRel[0], DependDependerIndexId, true, null, nkeys, firstOf(key));
  while ((tup = systable_getnext(scan)) !== null) {
    CatalogTupleDelete(depRel[0], tup.t_self);
  }
  systable_endscan(scan);
  // Delete shared dependency references related to this object.  Again, if
  // subId = 0, remove records for sub-objects too.
  deleteSharedDependencyRecordsFor(object.classId, object.objectId, object.objectSubId);
  // Delete any comments, security labels, or initial privileges associated
  // with this object.  (This is a convenient place to do these things,
  // rather than having every object type know to do it.)  As above, all
  // these functions must remove records for sub-objects too if the subid is
  // zero.
  DeleteComments(object.objectId, object.classId, object.objectSubId);
  DeleteSecurityLabel(object);
  DeleteInitPrivs(object);
  // CommandCounterIncrement here to ensure that preceding changes are all
  // visible to the next deletion step.
  CommandCounterIncrement();
  // And we're done!
}

/** doDeletion: actually delete a single object */
export function doDeletion(object: ObjectAddress, flags: number): void {
  switch (object.classId) {
    case RelationRelationId:
      {
        const relKind: number = get_rel_relkind(object.objectId);
        if (relKind === RELKIND_INDEX || relKind === RELKIND_PARTITIONED_INDEX) {
          const concurrent: boolean = (flags & PERFORM_DELETION_CONCURRENTLY) !== 0;
          const concurrent_lock_mode: boolean = (flags & PERFORM_DELETION_CONCURRENT_LOCK) !== 0;
          index_drop(object.objectId, concurrent, concurrent_lock_mode);
        } else {
          if (object.objectSubId !== 0) {
            RemoveAttributeById(object.objectId, toInt16(object.objectSubId));
          } else {
            heap_drop_with_catalog(object.objectId);
          }
        }
        // for a sequence, in addition to dropping the heap, also
        // delete pg_sequence tuple
        if (relKind === RELKIND_SEQUENCE) {
          DeleteSequenceTuple(object.objectId);
        }
        break;
      }
    case ProcedureRelationId:
      RemoveFunctionById(object.objectId);
      break;
    case TypeRelationId:
      RemoveTypeById(object.objectId);
      break;
    case ConstraintRelationId:
      RemoveConstraintById(object.objectId);
      break;
    case AttrDefaultRelationId:
      RemoveAttrDefaultById(object.objectId);
      break;
    case LargeObjectRelationId:
      LargeObjectDrop(object.objectId);
      break;
    case OperatorRelationId:
      RemoveOperatorById(object.objectId);
      break;
    case RewriteRelationId:
      RemoveRewriteRuleById(object.objectId);
      break;
    case TriggerRelationId:
      RemoveTriggerById(object.objectId);
      break;
    case StatisticExtRelationId:
      RemoveStatisticsById(object.objectId);
      break;
    case TSConfigRelationId:
      RemoveTSConfigurationById(object.objectId);
      break;
    case ExtensionRelationId:
      RemoveExtensionById(object.objectId);
      break;
    case PolicyRelationId:
      RemovePolicyById(object.objectId);
      break;
    case PublicationNamespaceRelationId:
      RemovePublicationSchemaById(object.objectId);
      break;
    case PublicationRelRelationId:
      RemovePublicationRelById(object.objectId);
      break;
    case PublicationRelationId:
      RemovePublicationById(object.objectId);
      break;
    case CastRelationId:
    case CollationRelationId:
    case ConversionRelationId:
    case LanguageRelationId:
    case OperatorClassRelationId:
    case OperatorFamilyRelationId:
    case AccessMethodRelationId:
    case AccessMethodOperatorRelationId:
    case AccessMethodProcedureRelationId:
    case NamespaceRelationId:
    case TSParserRelationId:
    case TSDictionaryRelationId:
    case TSTemplateRelationId:
    case ForeignDataWrapperRelationId:
    case ForeignServerRelationId:
    case UserMappingRelationId:
    case DefaultAclRelationId:
    case EventTriggerRelationId:
    case TransformRelationId:
    case AuthMemRelationId:
      DropObjectById(object);
      break;
    // These global object types are not supported here.
    case AuthIdRelationId:
    case DatabaseRelationId:
    case TableSpaceRelationId:
    case SubscriptionRelationId:
    case ParameterAclRelationId:
      throw elog(21, $c, 1494, 'doDeletion')("global objects cannot be deleted by doDeletion");
      break;
    default:
      throw elog(21, $c, 1498, 'doDeletion')("unsupported object class: %u", object.classId);
  }
}

/**
 * AcquireDeletionLock - acquire a suitable lock for deleting an object
 *
 * Accepts the same flags as performDeletion (though currently only
 * PERFORM_DELETION_CONCURRENTLY does anything).
 *
 * We use LockRelation for relations, and otherwise LockSharedObject or
 * LockDatabaseObject as appropriate for the object type.
 */
export function AcquireDeletionLock(object: ObjectAddress, flags: number): void {
  if (object.classId === RelationRelationId) {
    // In DROP INDEX CONCURRENTLY, take only ShareUpdateExclusiveLock on
    // the index for the moment.  index_drop() will promote the lock once
    // it's safe to do so.  In all other cases we need full exclusive
    // lock.
    if (flags & PERFORM_DELETION_CONCURRENTLY) {
      LockRelationOid(object.objectId, ShareUpdateExclusiveLock);
    } else {
      LockRelationOid(object.objectId, AccessExclusiveLock);
    }
  } else if (IsSharedRelation(object.classId)) {
    LockSharedObject(object.classId, object.objectId, 0, AccessExclusiveLock);
  } else {
    // assume we should lock the whole object not a sub-object
    LockDatabaseObject(object.classId, object.objectId, 0, AccessExclusiveLock);
  }
}

/**
 * ReleaseDeletionLock - release an object deletion lock
 *
 * Companion to AcquireDeletionLock.
 */
export function ReleaseDeletionLock(object: ObjectAddress): void {
  if (object.classId === RelationRelationId) {
    UnlockRelationOid(object.objectId, AccessExclusiveLock);
  } else if (IsSharedRelation(object.classId)) {
    UnlockSharedObject(object.classId, object.objectId, 0, AccessExclusiveLock);
  } else {
    // assume we should lock the whole object not a sub-object
    UnlockDatabaseObject(object.classId, object.objectId, 0, AccessExclusiveLock);
  }
}

/**
 * recordDependencyOnExpr - find expression dependencies
 *
 * This is used to find the dependencies of rules, constraint expressions,
 * etc.
 *
 * Given an expression or query in node-tree form, find all the objects
 * it refers to (tables, columns, operators, functions, etc).  Record
 * a dependency of the specified type from the given depender object
 * to each object mentioned in the expression.
 *
 * rtable is the rangetable to be used to interpret Vars with varlevelsup=0.
 * It can be NIL if no such variables are expected.
 */
export function recordDependencyOnExpr(depender: ObjectAddress, expr: Node, rtable: List, behavior: DependencyType): void {
  let addrs: ObjectAddresses = null;
  addrs = new_object_addresses();
  // Collect all dependencies from the expression
  collectDependenciesOfExpr(addrs, expr, rtable);
  // Remove duplicates
  eliminate_duplicate_dependencies(addrs);
  // And record 'em
  recordMultipleDependencies(depender, addrs.refs, addrs.numrefs, behavior);
  free_object_addresses(addrs);
}

/**
 * collectDependenciesOfExpr - collect expression dependencies
 *
 * This function analyzes an expression or query in node-tree form to
 * find all the objects it refers to (tables, columns, operators,
 * functions, etc.) and adds them to the provided ObjectAddresses
 * structure. Unlike recordDependencyOnExpr, this function does not
 * immediately record the dependencies, allowing the caller to add to,
 * filter, or modify the collected dependencies before recording them.
 *
 * rtable is the rangetable to be used to interpret Vars with varlevelsup=0.
 * It can be NIL if no such variables are expected.
 *
 * Note: the returned list may well contain duplicates.  The caller should
 * de-duplicate before recording the dependencies.  Within this file, callers
 * must call eliminate_duplicate_dependencies().  External callers typically
 * go through record_object_address_dependencies() which will see to that.
 * This choice allows collecting dependencies from multiple sources without
 * redundant de-duplication work.
 */
export function collectDependenciesOfExpr(addrs: ObjectAddresses, expr: Node, rtable: List): void {
  const context = new find_expr_references_context();
  context.addrs = addrs;
  // Set up interpretation for Vars at varlevelsup = 0
  context.rtables = list_make1_impl(T_List, list_make_ptr_cell(rtable));
  // Scan the expression tree for referenceable objects
  find_expr_references_walker(expr, context);
}

/**
 * recordDependencyOnSingleRelExpr - find expression dependencies
 *
 * As above, but only one relation is expected to be referenced (with
 * varno = 1 and varlevelsup = 0).  Pass the relation OID instead of a
 * range table.  An additional frammish is that dependencies on that
 * relation's component columns will be marked with 'self_behavior',
 * whereas 'behavior' is used for everything else; also, if 'reverse_self'
 * is true, those dependencies are reversed so that the columns are made
 * to depend on the table not vice versa.
 *
 * NOTE: the caller should ensure that a whole-table dependency on the
 * specified relation is created separately, if one is needed.  In particular,
 * a whole-row Var "relation.*" will not cause this routine to emit any
 * dependency item.  This is appropriate behavior for subexpressions of an
 * ordinary query, so other cases need to cope as necessary.
 */
export function recordDependencyOnSingleRelExpr(depender: ObjectAddress, expr: Node, relId: Oid, behavior: DependencyType, self_behavior: DependencyType, reverse_self: boolean): void {
  if (expr === null) {
    return;
  }
  const context = new find_expr_references_context();
  context.addrs = new_object_addresses();
  const rte = new RangeTblEntry();
  // We gin up a rather bogus rangetable list to handle Vars
  rte.type = T_RangeTblEntry;
  rte.rtekind = RTE_RELATION;
  rte.relid = relId;
  rte.relkind = RELKIND_RELATION; // no need for exactness here
  rte.rellockmode = AccessShareLock;
  context.rtables = list_make1_impl(T_List, list_make_ptr_cell(list_make1_impl(T_List, list_make_ptr_cell(rte))));
  // Scan the expression tree for referenceable objects
  find_expr_references_walker(expr, context);
  // Also add a dependency to the result type
  if (expr.type === T_List) {
    let l: ListCell = null;
    for (let l__state = { l: expr as any as List, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      add_object_address(TypeRelationId, exprType(l.ptr_value), 0, context.addrs);
    }
  } else {
    add_object_address(TypeRelationId, exprType(expr), 0, context.addrs);
  }
  // Remove any duplicates
  eliminate_duplicate_dependencies(context.addrs);
  // Separate self-dependencies if necessary
  if ((behavior !== self_behavior || reverse_self) && context.addrs.numrefs > 0) {
    let self_addrs: ObjectAddresses = null;
    let outobj: ObjectAddress = null;
    let oldref: number = 0;
    let outrefs: number = 0;
    self_addrs = new_object_addresses();
    outobj = context.addrs.refs;
    outrefs = 0;
    for (oldref = 0; oldref < context.addrs.numrefs; oldref++) {
      const thisobj: ObjectAddress = ObjectAddress.at(context.addrs.refs, oldref);
      if (thisobj.classId === RelationRelationId && thisobj.objectId === relId) {
        // Move this ref into self_addrs
        add_exact_object_address(thisobj, self_addrs);
      } else {
        // Keep it in context.addrs
        assignAs(ObjectAddress, outobj, thisobj);
        outobj = ObjectAddress.at(outobj, 1);
        outrefs++;
      }
    }
    context.addrs.numrefs = outrefs;
    // Record the self-dependencies with the appropriate direction
    if (!reverse_self) {
      recordMultipleDependencies(depender, self_addrs.refs, self_addrs.numrefs, self_behavior);
    } else {
      // Can't use recordMultipleDependencies, so do it the hard way
      let selfref: number = 0;
      for (selfref = 0; selfref < self_addrs.numrefs; selfref++) {
        const thisobj: ObjectAddress = ObjectAddress.at(self_addrs.refs, selfref);
        recordDependencyOn(thisobj, depender, self_behavior);
      }
    }
    free_object_addresses(self_addrs);
  }
  // Record the external dependencies
  recordMultipleDependencies(depender, context.addrs.refs, context.addrs.numrefs, behavior);
  free_object_addresses(context.addrs);
}

/**
 * We require USAGE on a type to store a dependency on it.  This helper
 * function does the appropriate privilege checks.
 *
 * NB: Other objects have privileges of their own, but recording those
 * dependencies doesn't require holding them.  For example, an expression may
 * reference a function for which the user lacks EXECUTE.  Instead, EXECUTE is
 * checked when the function is executed.
 */
export function check_usage_on_types(addrs: ObjectAddresses, roleid: Oid): void {
  for (let i: number = 0; i < addrs.numrefs; i++) {
    const ref: ObjectAddress = ObjectAddress.at(addrs.refs, i);
    let aclresult: AclResult = 0;
    if (ref.classId !== TypeRelationId) {
      continue;
    }
    // we don't record dependencies on pinned types
    if (IsPinnedObject(ref.classId, ref.objectId)) {
      continue;
    }
    aclresult = object_aclcheck(ref.classId, ref.objectId, roleid, 256n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error_type(aclresult, ref.objectId);
    }
  }
}

/**
 * CheckUsageOnTypesInExpr - require USAGE on all types named by an expression
 *
 * rtable is the rangetable for interpreting Vars (or NIL if none are
 * expected).  roleid is the role whose USAGE is required.
 */
export function CheckUsageOnTypesInExpr(expr: Node, rtable: List, roleid: Oid): void {
  const addrs: ObjectAddresses = new_object_addresses();
  collectDependenciesOfExpr(addrs, expr, rtable);
  eliminate_duplicate_dependencies(addrs);
  check_usage_on_types(addrs, roleid);
  free_object_addresses(addrs);
}

/**
 * CheckUsageOnTypesInSingleRelExpr - as above, for a single-rel expression
 *
 * Like recordDependencyOnSingleRelExpr(), this handles expressions whose Vars
 * all refer to one relation.  roleid is the role whose USAGE is required.
 */
export function CheckUsageOnTypesInSingleRelExpr(expr: Node, relId: Oid, roleid: Oid): void {
  if (expr === null) {
    return;
  }
  const context = new find_expr_references_context();
  context.addrs = new_object_addresses();
  const rte = new RangeTblEntry();
  // We gin up a rather bogus rangetable list to handle Vars
  rte.type = T_RangeTblEntry;
  rte.rtekind = RTE_RELATION;
  rte.relid = relId;
  rte.relkind = RELKIND_RELATION;
  rte.rellockmode = AccessShareLock;
  context.rtables = list_make1_impl(T_List, list_make_ptr_cell(list_make1_impl(T_List, list_make_ptr_cell(rte))));
  find_expr_references_walker(expr, context);
  // Also check USAGE on the result type
  if (expr.type === T_List) {
    let l: ListCell = null;
    for (let l__state = { l: expr as any as List, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      add_object_address(TypeRelationId, exprType(l.ptr_value), 0, context.addrs);
    }
  } else {
    add_object_address(TypeRelationId, exprType(expr), 0, context.addrs);
  }
  eliminate_duplicate_dependencies(context.addrs);
  check_usage_on_types(context.addrs, roleid);
  free_object_addresses(context.addrs);
}

/** CheckTypeDependencyInExpr - does 'expr' depend on the given type? */
export function CheckTypeDependencyInExpr(expr: Node, rtable: List, typeId: Oid): boolean {
  const addrs: ObjectAddresses = new_object_addresses();
  let result: boolean = false;
  collectDependenciesOfExpr(addrs, expr, rtable);
  const typeAddr = new ObjectAddress();
  typeAddr.classId = 1247;
  typeAddr.objectId = typeId;
  typeAddr.objectSubId = 0;
  result = object_address_present(typeAddr, addrs);
  free_object_addresses(addrs);
  return result;
}

/** CheckTypeDependencyInSingleRelExpr - as above, for a single-rel expression */
export function CheckTypeDependencyInSingleRelExpr(expr: Node, relId: Oid, typeId: Oid): boolean {
  const rte = new RangeTblEntry();
  // We gin up a rather bogus rangetable list to handle Vars
  rte.type = T_RangeTblEntry;
  rte.rtekind = RTE_RELATION;
  rte.relid = relId;
  rte.relkind = RELKIND_RELATION;
  rte.rellockmode = AccessShareLock;
  return CheckTypeDependencyInExpr(expr, list_make1_impl(T_List, list_make_ptr_cell(rte)), typeId);
}

/**
 * Recursively search an expression tree for object references.
 *
 * Note: in many cases we do not need to create dependencies on the datatypes
 * involved in an expression, because we'll have an indirect dependency via
 * some other object.  For instance Var nodes depend on a column which depends
 * on the datatype, and OpExpr nodes depend on the operator which depends on
 * the datatype.  However we do need a type dependency if there is no such
 * indirect dependency, as for example in Const and CoerceToDomain nodes.
 *
 * Similarly, we don't need to create dependencies on collations except where
 * the collation is being freshly introduced to the expression.
 */
export function find_expr_references_walker(node: Node, context: find_expr_references_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    let rtable: List = null;
    let rte: RangeTblEntry = null;
    // Find matching rtable entry, or complain if not found
    if (var_.varlevelsup >= list_length(context.rtables) >>> 0) {
      throw elog(21, $c, 1912, 'find_expr_references_walker')("invalid varlevelsup %d", var_.varlevelsup);
    }
    rtable = list_nth(context.rtables, var_.varlevelsup | 0);
    if (var_.varno <= 0 || var_.varno > list_length(rtable)) {
      throw elog(21, $c, 1915, 'find_expr_references_walker')("invalid varno %d", var_.varno);
    }
    rte = list_nth(rtable, var_.varno - 1);
    // A whole-row Var references no specific columns, so adds no new
    // dependency.  (We assume that there is a whole-table dependency
    // arising from each underlying rangetable entry.  While we could
    // record such a dependency when finding a whole-row Var that
    // references a relation directly, it's quite unclear how to extend
    // that to whole-row Vars for JOINs, so it seems better to leave the
    // responsibility with the range table.  Note that this poses some
    // risks for identifying dependencies of stand-alone expressions:
    // whole-table references may need to be created separately.)
    if (var_.varattno === InvalidAttrNumber) {
      return false;
    }
    if (rte.rtekind === RTE_RELATION) {
      // If it's a plain relation, reference this column
      add_object_address(RelationRelationId, rte.relid, var_.varattno, context.addrs);
    } else if (rte.rtekind === RTE_FUNCTION) {
      // Might need to add a dependency on a composite type's column
      // (done out of line, because it's a bit bulky)
      process_function_rte_ref(rte, var_.varattno, context);
    }
    // Vars referencing other RTE types require no additional work.  In
    // particular, a join alias Var can be ignored, because it must
    // reference a merged USING column.  The relevant join input columns
    // will also be referenced in the join qual, and any type coercion
    // functions involved in the alias expression will be dealt with when
    // we scan the RTE itself.
    return false;
  } else if (node.type === T_Const) {
    const con: Const = node as any as Const;
    let objoid: Oid = 0;
    // A constant must depend on the constant's datatype
    add_object_address(TypeRelationId, con.consttype, 0, context.addrs);
    // We must also depend on the constant's collation: it could be
    // different from the datatype's, if a CollateExpr was const-folded to
    // a simple constant.  However we can save work in the most common
    // case where the collation is "default", since we know that's pinned.
    if (con.constcollid !== 0 && con.constcollid !== DEFAULT_COLLATION_OID) {
      add_object_address(CollationRelationId, con.constcollid, 0, context.addrs);
    }
    // If it's a regclass or similar literal referring to an existing
    // object, add a reference to that object.  (Currently, only the
    // regclass and regconfig cases have any likely use, but we may as
    // well handle all the OID-alias datatypes consistently.)
    if (!con.constisnull) {
      switch (con.consttype) {
        case REGPROCOID:
        case REGPROCEDUREOID:
          objoid = DatumGetObjectId(con.constvalue);
          if (SearchSysCacheExists(PROCOID, ObjectIdGetDatum(objoid), 0, 0, 0)) {
            add_object_address(ProcedureRelationId, objoid, 0, context.addrs);
          }
          break;
        case REGOPEROID:
        case REGOPERATOROID:
          objoid = DatumGetObjectId(con.constvalue);
          if (SearchSysCacheExists(OPEROID, ObjectIdGetDatum(objoid), 0, 0, 0)) {
            add_object_address(OperatorRelationId, objoid, 0, context.addrs);
          }
          break;
        case REGCLASSOID:
          objoid = DatumGetObjectId(con.constvalue);
          if (SearchSysCacheExists(RELOID, ObjectIdGetDatum(objoid), 0, 0, 0)) {
            add_object_address(RelationRelationId, objoid, 0, context.addrs);
          }
          break;
        case REGTYPEOID:
          objoid = DatumGetObjectId(con.constvalue);
          if (SearchSysCacheExists(TYPEOID, ObjectIdGetDatum(objoid), 0, 0, 0)) {
            add_object_address(TypeRelationId, objoid, 0, context.addrs);
          }
          break;
        case REGCOLLATIONOID:
          objoid = DatumGetObjectId(con.constvalue);
          if (SearchSysCacheExists(COLLOID, ObjectIdGetDatum(objoid), 0, 0, 0)) {
            add_object_address(CollationRelationId, objoid, 0, context.addrs);
          }
          break;
        case REGCONFIGOID:
          objoid = DatumGetObjectId(con.constvalue);
          if (SearchSysCacheExists(TSCONFIGOID, ObjectIdGetDatum(objoid), 0, 0, 0)) {
            add_object_address(TSConfigRelationId, objoid, 0, context.addrs);
          }
          break;
        case REGDICTIONARYOID:
          objoid = DatumGetObjectId(con.constvalue);
          if (SearchSysCacheExists(TSDICTOID, ObjectIdGetDatum(objoid), 0, 0, 0)) {
            add_object_address(TSDictionaryRelationId, objoid, 0, context.addrs);
          }
          break;
        case REGNAMESPACEOID:
          objoid = DatumGetObjectId(con.constvalue);
          if (SearchSysCacheExists(NAMESPACEOID, ObjectIdGetDatum(objoid), 0, 0, 0)) {
            add_object_address(NamespaceRelationId, objoid, 0, context.addrs);
          }
          break;
        // Dependencies for regrole should be shared among all
        // databases, so explicitly inhibit to have dependencies.
        case REGROLEOID:
          throw ereport(21, $c, 2049, 'find_expr_references_walker')(errcode(1088), errmsg("constant of the type %s cannot be used here", "regrole"));
          break;
        // Dependencies for regdatabase should be shared among all
        // databases, so explicitly inhibit to have dependencies.
        case REGDATABASEOID:
          throw ereport(21, $c, 2060, 'find_expr_references_walker')(errcode(1088), errmsg("constant of the type %s cannot be used here", "regdatabase"));
          break;
      }
    }
    return false;
  } else if (node.type === T_Param) {
    const param: Param = node as any as Param;
    // A parameter must depend on the parameter's datatype
    add_object_address(TypeRelationId, param.paramtype, 0, context.addrs);
    // and its collation, just as for Consts
    if (param.paramcollid !== 0 && param.paramcollid !== DEFAULT_COLLATION_OID) {
      add_object_address(CollationRelationId, param.paramcollid, 0, context.addrs);
    }
  } else if (node.type === T_FuncExpr) {
    const funcexpr: FuncExpr = node as any as FuncExpr;
    add_object_address(ProcedureRelationId, funcexpr.funcid, 0, context.addrs);
    // fall through to examine arguments
  } else if (node.type === T_OpExpr) {
    const opexpr: OpExpr = node as any as OpExpr;
    add_object_address(OperatorRelationId, opexpr.opno, 0, context.addrs);
    // fall through to examine arguments
  } else if (node.type === T_DistinctExpr) {
    const distinctexpr: OpExpr = node as any as OpExpr;
    add_object_address(OperatorRelationId, distinctexpr.opno, 0, context.addrs);
    // fall through to examine arguments
  } else if (node.type === T_NullIfExpr) {
    const nullifexpr: OpExpr = node as any as OpExpr;
    add_object_address(OperatorRelationId, nullifexpr.opno, 0, context.addrs);
    // fall through to examine arguments
  } else if (node.type === T_ScalarArrayOpExpr) {
    const opexpr: ScalarArrayOpExpr = node as any as ScalarArrayOpExpr;
    add_object_address(OperatorRelationId, opexpr.opno, 0, context.addrs);
    // fall through to examine arguments
  } else if (node.type === T_Aggref) {
    const aggref: Aggref = node as any as Aggref;
    add_object_address(ProcedureRelationId, aggref.aggfnoid, 0, context.addrs);
    // fall through to examine arguments
  } else if (node.type === T_WindowFunc) {
    const wfunc: WindowFunc = node as any as WindowFunc;
    add_object_address(ProcedureRelationId, wfunc.winfnoid, 0, context.addrs);
    // fall through to examine arguments
  } else if (node.type === T_SubscriptingRef) {
    const sbsref: SubscriptingRef = node as any as SubscriptingRef;
    // The refexpr should provide adequate dependency on refcontainertype,
    // and that type in turn depends on refelemtype.  However, a custom
    // subscripting handler might set refrestype to something different
    // from either of those, in which case we'd better record it.
    if (sbsref.refrestype !== sbsref.refcontainertype && sbsref.refrestype !== sbsref.refelemtype) {
      add_object_address(TypeRelationId, sbsref.refrestype, 0, context.addrs);
    }
    // fall through to examine arguments
  } else if (node.type === T_SubPlan) {
    // Extra work needed here if we ever need this case
    throw elog(21, $c, 2157, 'find_expr_references_walker')("already-planned subqueries not supported");
  } else if (node.type === T_FieldSelect) {
    const fselect: FieldSelect = node as any as FieldSelect;
    const argtype: Oid = getBaseType(exprType(fselect.arg as any as Node));
    const reltype: Oid = get_typ_typrelid(argtype);
    // We need a dependency on the specific column named in FieldSelect,
    // assuming we can identify the pg_class OID for it.  (Probably we
    // always can at the moment, but in future it might be possible for
    // argtype to be RECORDOID.)  If we can make a column dependency then
    // we shouldn't need a dependency on the column's type; but if we
    // can't, make a dependency on the type, as it might not appear
    // anywhere else in the expression.
    if (reltype !== 0) {
      add_object_address(RelationRelationId, reltype, fselect.fieldnum, context.addrs);
    } else {
      add_object_address(TypeRelationId, fselect.resulttype, 0, context.addrs);
    }
    // the collation might not be referenced anywhere else, either
    if (fselect.resultcollid !== 0 && fselect.resultcollid !== DEFAULT_COLLATION_OID) {
      add_object_address(CollationRelationId, fselect.resultcollid, 0, context.addrs);
    }
  } else if (node.type === T_FieldStore) {
    const fstore: FieldStore = node as any as FieldStore;
    const reltype: Oid = get_typ_typrelid(fstore.resulttype);
    // similar considerations to FieldSelect, but multiple column(s)
    if (reltype !== 0) {
      let l: ListCell = null;
      for (let l__state = { l: fstore.fieldnums, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        add_object_address(RelationRelationId, reltype, l.int_value, context.addrs);
      }
    } else {
      add_object_address(TypeRelationId, fstore.resulttype, 0, context.addrs);
    }
  } else if (node.type === T_RelabelType) {
    const relab: RelabelType = node as any as RelabelType;
    // since there is no function dependency, need to depend on type
    add_object_address(TypeRelationId, relab.resulttype, 0, context.addrs);
    // the collation might not be referenced anywhere else, either
    if (relab.resultcollid !== 0 && relab.resultcollid !== DEFAULT_COLLATION_OID) {
      add_object_address(CollationRelationId, relab.resultcollid, 0, context.addrs);
    }
  } else if (node.type === T_CoerceViaIO) {
    const iocoerce: CoerceViaIO = node as any as CoerceViaIO;
    // since there is no exposed function, need to depend on type
    add_object_address(TypeRelationId, iocoerce.resulttype, 0, context.addrs);
    // the collation might not be referenced anywhere else, either
    if (iocoerce.resultcollid !== 0 && iocoerce.resultcollid !== DEFAULT_COLLATION_OID) {
      add_object_address(CollationRelationId, iocoerce.resultcollid, 0, context.addrs);
    }
  } else if (node.type === T_ArrayCoerceExpr) {
    const acoerce: ArrayCoerceExpr = node as any as ArrayCoerceExpr;
    // as above, depend on type
    add_object_address(TypeRelationId, acoerce.resulttype, 0, context.addrs);
    // the collation might not be referenced anywhere else, either
    if (acoerce.resultcollid !== 0 && acoerce.resultcollid !== DEFAULT_COLLATION_OID) {
      add_object_address(CollationRelationId, acoerce.resultcollid, 0, context.addrs);
    }
    // fall through to examine arguments
  } else if (node.type === T_ConvertRowtypeExpr) {
    const cvt: ConvertRowtypeExpr = node as any as ConvertRowtypeExpr;
    // since there is no function dependency, need to depend on type
    add_object_address(TypeRelationId, cvt.resulttype, 0, context.addrs);
  } else if (node.type === T_CollateExpr) {
    const coll: CollateExpr = node as any as CollateExpr;
    add_object_address(CollationRelationId, coll.collOid, 0, context.addrs);
  } else if (node.type === T_RowExpr) {
    const rowexpr: RowExpr = node as any as RowExpr;
    add_object_address(TypeRelationId, rowexpr.row_typeid, 0, context.addrs);
  } else if (node.type === T_RowCompareExpr) {
    const rcexpr: RowCompareExpr = node as any as RowCompareExpr;
    let l: ListCell = null;
    for (let l__state = { l: rcexpr.opnos, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      add_object_address(OperatorRelationId, l.oid_value, 0, context.addrs);
    }
    for (let l__state = { l: rcexpr.opfamilies, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      add_object_address(OperatorFamilyRelationId, l.oid_value, 0, context.addrs);
    }
    // fall through to examine arguments
  } else if (node.type === T_CoerceToDomain) {
    const cd: CoerceToDomain = node as any as CoerceToDomain;
    add_object_address(TypeRelationId, cd.resulttype, 0, context.addrs);
  } else if (node.type === T_NextValueExpr) {
    const nve: NextValueExpr = node as any as NextValueExpr;
    add_object_address(RelationRelationId, nve.seqid, 0, context.addrs);
  } else if (node.type === T_OnConflictExpr) {
    const onconflict: OnConflictExpr = node as any as OnConflictExpr;
    if (onconflict.constraint !== 0) {
      add_object_address(ConstraintRelationId, onconflict.constraint, 0, context.addrs);
    }
    // fall through to examine arguments
  } else if (node.type === T_SortGroupClause) {
    const sgc: SortGroupClause = node as any as SortGroupClause;
    add_object_address(OperatorRelationId, sgc.eqop, 0, context.addrs);
    if (sgc.sortop !== 0) {
      add_object_address(OperatorRelationId, sgc.sortop, 0, context.addrs);
    }
    return false;
  } else if (node.type === T_WindowClause) {
    const wc: WindowClause = node as any as WindowClause;
    if (wc.startInRangeFunc !== 0) {
      add_object_address(ProcedureRelationId, wc.startInRangeFunc, 0, context.addrs);
    }
    if (wc.endInRangeFunc !== 0) {
      add_object_address(ProcedureRelationId, wc.endInRangeFunc, 0, context.addrs);
    }
    if (wc.inRangeColl !== 0 && wc.inRangeColl !== DEFAULT_COLLATION_OID) {
      add_object_address(CollationRelationId, wc.inRangeColl, 0, context.addrs);
    }
    // fall through to examine substructure
  } else if (node.type === T_CTECycleClause) {
    const cc: CTECycleClause = node as any as CTECycleClause;
    if (cc.cycle_mark_type !== 0) {
      add_object_address(TypeRelationId, cc.cycle_mark_type, 0, context.addrs);
    }
    if (cc.cycle_mark_collation !== 0) {
      add_object_address(CollationRelationId, cc.cycle_mark_collation, 0, context.addrs);
    }
    if (cc.cycle_mark_neop !== 0) {
      add_object_address(OperatorRelationId, cc.cycle_mark_neop, 0, context.addrs);
    }
    // fall through to examine substructure
  } else if (node.type === T_Query) {
    // Recurse into RTE subquery or not-yet-planned sublink subquery
    const query: Query = node as any as Query;
    let lc: ListCell = null;
    let result: boolean = false;
    // Add whole-relation refs for each plain relation mentioned in the
    // subquery's rtable, and ensure we add refs for any type-coercion
    // functions used in join alias lists.
    //
    // Note: query_tree_walker takes care of recursing into RTE_FUNCTION
    // RTEs, subqueries, etc, so no need to do that here.  But we must
    // tell it not to visit join alias lists, or we'll add refs for join
    // input columns whether or not they are actually used in our query.
    //
    // Note: we don't need to worry about collations mentioned in
    // RTE_VALUES or RTE_CTE RTEs, because those must just duplicate
    // collations referenced in other parts of the Query.  We do have to
    // worry about collations mentioned in RTE_FUNCTION, but we take care
    // of those when we recurse to the RangeTblFunction node(s).
    for (let lc__state = { l: query.rtable, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const rte: RangeTblEntry = lc.ptr_value;
      switch (rte.rtekind) {
        case RTE_RELATION:
          add_object_address(RelationRelationId, rte.relid, 0, context.addrs);
          break;
        case RTE_JOIN:
          // Examine joinaliasvars entries only for merged JOIN
          // USING columns.  Only those entries could contain
          // type-coercion functions.  Also, their join input
          // columns must be referenced in the join quals, so this
          // won't accidentally add refs to otherwise-unused join
          // input columns.  (We want to ref the type coercion
          // functions even if the merged column isn't explicitly
          // used anywhere, to protect possible expansion of the
          // join RTE as a whole-row var, and because it seems like
          // a bad idea to allow dropping a function that's present
          // in our query tree, whether or not it could get called.)
          context.rtables = lcons(query.rtable, context.rtables);
          for (let i: number = 0; i < rte.joinmergedcols; i++) {
            const aliasvar: Node = list_nth(rte.joinaliasvars, i);
            if (aliasvar.type !== T_Var) {
              find_expr_references_walker(aliasvar, context);
            }
          }
          context.rtables = list_delete_first(context.rtables);
          break;
        case RTE_NAMEDTUPLESTORE:
          // Cataloged objects cannot depend on tuplestores, because
          // those have no cataloged representation.  For now we can
          // call the tuplestore a "transition table" because that's
          // the only kind exposed to SQL, but someday we might have
          // to work harder.
          throw ereport(21, $c, 2415, 'find_expr_references_walker')(errcode(1088), errmsg("transition table \"%s\" cannot be referenced in a persistent object", rte.eref.aliasname));
          break;
        default:
          // Other RTE types can be ignored here
          break;
      }
    }
    // If the query is an INSERT or UPDATE, we should create a dependency
    // on each target column, to prevent the specific target column from
    // being dropped.  Although we will visit the TargetEntry nodes again
    // during query_tree_walker, we won't have enough context to do this
    // conveniently, so do it here.
    if (query.commandType === CMD_INSERT || query.commandType === CMD_UPDATE) {
      let rte: RangeTblEntry = null;
      if (query.resultRelation <= 0 || query.resultRelation > list_length(query.rtable)) {
        throw elog(21, $c, 2440, 'find_expr_references_walker')("invalid resultRelation %d", query.resultRelation);
      }
      rte = list_nth(query.rtable, query.resultRelation - 1);
      if (rte.rtekind === RTE_RELATION) {
        for (let lc__state = { l: query.targetList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const tle: TargetEntry = lc.ptr_value;
          if (tle.resjunk) {
            continue;
          }
          // ignore junk tlist items
          add_object_address(RelationRelationId, rte.relid, tle.resno, context.addrs);
        }
      }
    }
    // Add dependencies on constraints listed in query's constraintDeps
    for (let lc__state = { l: query.constraintDeps, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      add_object_address(ConstraintRelationId, lc.oid_value, 0, context.addrs);
    }
    // Examine substructure of query
    context.rtables = lcons(query.rtable, context.rtables);
    result = query_tree_walker_impl(query, find_expr_references_walker as any, context, 132);
    context.rtables = list_delete_first(context.rtables);
    return result;
  } else if (node.type === T_SetOperationStmt) {
    const setop: SetOperationStmt = node as any as SetOperationStmt;
    // we need to look at the groupClauses for operator references
    find_expr_references_walker(setop.groupClauses as any as Node, context);
    // fall through to examine child nodes
  } else if (node.type === T_RangeTblFunction) {
    const rtfunc: RangeTblFunction = node as any as RangeTblFunction;
    let ct: ListCell = null;
    // Add refs for any datatypes and collations used in a column
    // definition list for a RECORD function.  (For other cases, it should
    // be enough to depend on the function itself.)
    for (let ct__state = { l: rtfunc.funccoltypes, i: 0 } as ForEachState; ct__state.l !== null && ct__state.i < ct__state.l.length ? (ct = ListCell.at(ct__state.l.elements, ct__state.i), 1) : (ct = null, 0); ct__state.i++) {
      add_object_address(TypeRelationId, ct.oid_value, 0, context.addrs);
    }
    for (let ct__state = { l: rtfunc.funccolcollations, i: 0 } as ForEachState; ct__state.l !== null && ct__state.i < ct__state.l.length ? (ct = ListCell.at(ct__state.l.elements, ct__state.i), 1) : (ct = null, 0); ct__state.i++) {
      const collid: Oid = ct.oid_value;
      if (collid !== 0 && collid !== DEFAULT_COLLATION_OID) {
        add_object_address(CollationRelationId, collid, 0, context.addrs);
      }
    }
  } else if (node.type === T_TableFunc) {
    const tf: TableFunc = node as any as TableFunc;
    let ct: ListCell = null;
    // Add refs for the datatypes and collations used in the TableFunc.
    for (let ct__state = { l: tf.coltypes, i: 0 } as ForEachState; ct__state.l !== null && ct__state.i < ct__state.l.length ? (ct = ListCell.at(ct__state.l.elements, ct__state.i), 1) : (ct = null, 0); ct__state.i++) {
      add_object_address(TypeRelationId, ct.oid_value, 0, context.addrs);
    }
    for (let ct__state = { l: tf.colcollations, i: 0 } as ForEachState; ct__state.l !== null && ct__state.i < ct__state.l.length ? (ct = ListCell.at(ct__state.l.elements, ct__state.i), 1) : (ct = null, 0); ct__state.i++) {
      const collid: Oid = ct.oid_value;
      if (collid !== 0 && collid !== DEFAULT_COLLATION_OID) {
        add_object_address(CollationRelationId, collid, 0, context.addrs);
      }
    }
  } else if (node.type === T_TableSampleClause) {
    const tsc: TableSampleClause = node as any as TableSampleClause;
    add_object_address(ProcedureRelationId, tsc.tsmhandler, 0, context.addrs);
    // fall through to examine arguments
  }
  return expression_tree_walker_impl(node, find_expr_references_walker as any, context);
}

/**
 * find_expr_references_walker subroutine: handle a Var reference
 * to an RTE_FUNCTION RTE
 */
export function process_function_rte_ref(rte: RangeTblEntry, attnum: AttrNumber, context: find_expr_references_context): void {
  let atts_done: number = 0;
  let lc: ListCell = null;
  // Identify which RangeTblFunction produces this attnum, and see if it
  // returns a composite type.  If so, we'd better make a dependency on the
  // referenced column of the composite type (or actually, of its associated
  // relation).
  for (let lc__state = { l: rte.functions, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rtfunc: RangeTblFunction = lc.ptr_value;
    if (attnum > atts_done && attnum <= atts_done + rtfunc.funccolcount) {
      let tupdesc: TupleDescData = null;
      // If it has a coldeflist, it certainly returns RECORD
      if (rtfunc.funccolnames !== null) {
        tupdesc = null; // no need to work hard
      } else {
        tupdesc = get_expr_result_tupdesc(rtfunc.funcexpr, true);
      }
      if (tupdesc !== null && tupdesc.tdtypeid !== RECORDOID) {
        // Named composite type, so individual columns could get
        // dropped.  Make a dependency on this specific column.
        const reltype: Oid = get_typ_typrelid(tupdesc.tdtypeid);
        if (reltype !== 0) { // can this fail?
          add_object_address(RelationRelationId, reltype, attnum - atts_done, context.addrs);
        }
        return;
      }
      // Nothing to do; function's result type is handled elsewhere
      return;
    }
    atts_done += rtfunc.funccolcount;
  }
  // If we get here, must be looking for the ordinality column
  if (rte.funcordinality && attnum === atts_done + 1) {
    return;
  }
  // this probably can't happen ...
  throw ereport(21, $c, 2600, 'process_function_rte_ref')(errcode(50360452), errmsg("column %d of relation \"%s\" does not exist", attnum, rte.eref.aliasname));
}

/**
 * find_temp_object - search an array of dependency references for temp objects
 *
 * Scan an ObjectAddresses array for references to temporary objects (objects
 * in temporary namespaces), ignoring those in our own temp namespace if
 * local_temp_okay is true.  If one is found, return true after storing its
 * address in *foundobj.
 *
 * Current callers only use this to deliver helpful notices, so reporting
 * one such object seems sufficient.  We return the first one, which should
 * be a stable result for a given query since it depends only on the order
 * in which this module searches query trees.  (However, it's important to
 * call this before de-duplicating the objects, else OID order would affect
 * the result.)
 */
export function find_temp_object(addrs: ObjectAddresses, local_temp_okay: boolean, foundobj: ObjectAddress): boolean {
  for (let i: number = 0; i < addrs.numrefs; i++) {
    const thisobj: ObjectAddress = ObjectAddress.at(addrs.refs, i);
    let objnamespace: Oid = 0;
    // Use get_object_namespace() to see if this object belongs to a
    // schema.  If not, we can skip it.
    objnamespace = get_object_namespace(thisobj);
    // If the object is in a temporary namespace, complain, except if
    // local_temp_okay and it's our own temp namespace.
    if (objnamespace !== 0 && isAnyTempNamespace(objnamespace) && !(local_temp_okay && isTempNamespace(objnamespace))) {
      assignAs(ObjectAddress, foundobj, thisobj);
      return true;
    }
  }
  return false;
}

/**
 * query_uses_temp_object - convenience wrapper for find_temp_object
 *
 * If the Query includes any use of a temporary object, fill *temp_object
 * with the address of one such object and return true.
 */
export function query_uses_temp_object(query: Query, temp_object: ObjectAddress): boolean {
  let result: boolean = false;
  let addrs: ObjectAddresses = null;
  addrs = new_object_addresses();
  // Collect all dependencies from the Query
  collectDependenciesOfExpr(addrs, query as any as Node, null);
  // Look for one that is temp
  result = find_temp_object(addrs, false, temp_object);
  free_object_addresses(addrs);
  return result;
}

/** Given an array of dependency references, eliminate any duplicates. */
export function eliminate_duplicate_dependencies(addrs: ObjectAddresses): void {
  let priorobj: ObjectAddress = null;
  let oldref: number = 0;
  let newrefs: number = 0;
  // We can't sort if the array has "extra" data, because there's no way to
  // keep it in sync.  Fortunately that combination of features is not
  // needed.
  if (addrs.numrefs <= 1) {
    return; // nothing to do
  }
  // Sort the refs so that duplicates are adjacent
  pg_qsort(addrs.refs, addrs.numrefs, ObjectAddress.$size, object_address_comparator);
  // Remove dups
  priorobj = addrs.refs;
  newrefs = 1;
  for (oldref = 1; oldref < addrs.numrefs; oldref++) {
    const thisobj: ObjectAddress = ObjectAddress.at(addrs.refs, oldref);
    if (priorobj.classId === thisobj.classId && priorobj.objectId === thisobj.objectId) {
      if (priorobj.objectSubId === thisobj.objectSubId) {
        continue;
      }
      // identical, so drop thisobj
      // If we have a whole-object reference and a reference to a part
      // of the same object, we don't need the whole-object reference
      // (for example, we don't need to reference both table foo and
      // column foo.bar).  The whole-object reference will always appear
      // first in the sorted list.
      if (priorobj.objectSubId === 0) {
        // replace whole ref with partial
        priorobj.objectSubId = thisobj.objectSubId;
        continue;
      }
    }
    // Not identical, so add thisobj to output set
    priorobj = ObjectAddress.at(priorobj, 1);
    assignAs(ObjectAddress, priorobj, thisobj);
    newrefs++;
  }
  addrs.numrefs = newrefs;
}

/** qsort comparator for ObjectAddress items */
export function object_address_comparator(a: any, b: any): number {
  const obja: ObjectAddress = a;
  const objb: ObjectAddress = b;
  // Primary sort key is OID descending.  Most of the time, this will result
  // in putting newer objects before older ones, which is likely to be the
  // right order to delete in.
  if (obja.objectId > objb.objectId) {
    return -1;
  }
  if (obja.objectId < objb.objectId) {
    return 1;
  }
  // Next sort on catalog ID, in case identical OIDs appear in different
  // catalogs.  Sort direction is pretty arbitrary here.
  if (obja.classId < objb.classId) {
    return -1;
  }
  if (obja.classId > objb.classId) {
    return 1;
  }
  // Last, sort on object subId.
  //
  // We sort the subId as an unsigned int so that 0 (the whole object) will
  // come first.  This is essential for eliminate_duplicate_dependencies,
  // and is also the best order for findDependentObjects.
  if (obja.objectSubId >>> 0 < objb.objectSubId >>> 0) {
    return -1;
  }
  if (obja.objectSubId >>> 0 > objb.objectSubId >>> 0) {
    return 1;
  }
  return 0;
}

/**
 * Routines for handling an expansible array of ObjectAddress items.
 *
 * new_object_addresses: create a new ObjectAddresses array.
 */
export function new_object_addresses(): ObjectAddresses {
  let addrs: ObjectAddresses = null;
  addrs = new ObjectAddresses();
  addrs.numrefs = 0;
  addrs.maxrefs = 32;
  addrs.refs = allocObjs(ObjectAddress, addrs.maxrefs);
  addrs.extras = null; // until/unless needed
  return addrs;
}

/** Add an entry to an ObjectAddresses array. */
export function add_object_address(classId: Oid, objectId: Oid, subId: number, addrs: ObjectAddresses): void {
  let item: ObjectAddress = null;
  // enlarge array if needed
  if (addrs.numrefs >= addrs.maxrefs) {
    addrs.maxrefs = addrs.maxrefs * 2;
    addrs.refs = reallocOf(addrs.refs, ObjectAddress, addrs.maxrefs * ObjectAddress.$size);
  }
  // record this item
  item = ObjectAddress.at(addrs.refs, addrs.numrefs);
  item.classId = classId;
  item.objectId = objectId;
  item.objectSubId = subId;
  addrs.numrefs++;
}

/**
 * Add an entry to an ObjectAddresses array.
 *
 * As above, but specify entry exactly.
 */
export function add_exact_object_address(object: ObjectAddress, addrs: ObjectAddresses): void {
  let item: ObjectAddress = null;
  // enlarge array if needed
  if (addrs.numrefs >= addrs.maxrefs) {
    addrs.maxrefs = addrs.maxrefs * 2;
    addrs.refs = reallocOf(addrs.refs, ObjectAddress, addrs.maxrefs * ObjectAddress.$size);
  }
  // record this item
  item = ObjectAddress.at(addrs.refs, addrs.numrefs);
  assignAs(ObjectAddress, item, object);
  addrs.numrefs++;
}

/**
 * Add an entry to an ObjectAddresses array.
 *
 * As above, but specify entry exactly and provide some "extra" data too.
 */
export function add_exact_object_address_extra(object: ObjectAddress, extra: ObjectAddressExtra, addrs: ObjectAddresses): void {
  let item: ObjectAddress = null;
  let itemextra: ObjectAddressExtra = null;
  // allocate extra space if first time
  if (addrs.extras === null) {
    addrs.extras = allocObjs(ObjectAddressExtra, addrs.maxrefs);
  }
  // enlarge array if needed
  if (addrs.numrefs >= addrs.maxrefs) {
    addrs.maxrefs = addrs.maxrefs * 2;
    addrs.refs = reallocOf(addrs.refs, ObjectAddress, addrs.maxrefs * ObjectAddress.$size);
    addrs.extras = reallocOf(addrs.extras, ObjectAddressExtra, addrs.maxrefs * ObjectAddressExtra.$size);
  }
  // record this item
  item = ObjectAddress.at(addrs.refs, addrs.numrefs);
  assignAs(ObjectAddress, item, object);
  itemextra = ObjectAddressExtra.at(addrs.extras, addrs.numrefs);
  itemextra.$set(extra);
  addrs.numrefs++;
}

/**
 * Test whether an object is present in an ObjectAddresses array.
 *
 * We return "true" if object is a subobject of something in the array, too.
 */
export function object_address_present(object: ObjectAddress, addrs: ObjectAddresses): boolean {
  let i: number = 0;
  for (i = addrs.numrefs - 1; i >= 0; i--) {
    const thisobj: ObjectAddress = ObjectAddress.at(addrs.refs, i);
    if (object.classId === thisobj.classId && object.objectId === thisobj.objectId) {
      if (object.objectSubId === thisobj.objectSubId || thisobj.objectSubId === 0) {
        return true;
      }
    }
  }
  return false;
}

/**
 * As above, except that if the object is present then also OR the given
 * flags into its associated extra data (which must exist).
 */
export function object_address_present_add_flags(object: ObjectAddress, flags: number, addrs: ObjectAddresses): boolean {
  let result: boolean = false;
  let i: number = 0;
  for (i = addrs.numrefs - 1; i >= 0; i--) {
    const thisobj: ObjectAddress = ObjectAddress.at(addrs.refs, i);
    if (object.classId === thisobj.classId && object.objectId === thisobj.objectId) {
      if (object.objectSubId === thisobj.objectSubId) {
        const thisextra: ObjectAddressExtra = ObjectAddressExtra.at(addrs.extras, i);
        thisextra.flags |= flags;
        result = true;
      } else if (thisobj.objectSubId === 0) {
        // We get here if we find a need to delete a column after
        // having already decided to drop its whole table.  Obviously
        // we no longer need to drop the subobject, so report that we
        // found the subobject in the array.  But don't plaster its
        // flags on the whole object.
        result = true;
      } else if (object.objectSubId === 0) {
        // We get here if we find a need to delete a whole table after
        // having already decided to drop one of its columns.  We
        // can't report that the whole object is in the array, but we
        // should mark the subobject with the whole object's flags.
        //
        // It might seem attractive to physically delete the column's
        // array entry, or at least mark it as no longer needing
        // separate deletion.  But that could lead to, e.g., dropping
        // the column's datatype before we drop the table, which does
        // not seem like a good idea.  This is a very rare situation
        // in practice, so we just take the hit of doing a separate
        // DROP COLUMN action even though we know we're gonna delete
        // the table later.
        //
        // What we can do, though, is mark this as a subobject so that
        // we don't report it separately, which is confusing because
        // it's unpredictable whether it happens or not.  But do so
        // only if flags != 0 (flags == 0 is a read-only probe).
        //
        // Because there could be other subobjects of this object in
        // the array, this case means we always have to loop through
        // the whole array; we cannot exit early on a match.
        const thisextra: ObjectAddressExtra = ObjectAddressExtra.at(addrs.extras, i);
        if (flags) {
          thisextra.flags |= flags | DEPFLAG_SUBOBJECT;
        }
      }
    }
  }
  return result;
}

/** Similar to above, except we search an ObjectAddressStack. */
export function stack_address_present_add_flags(object: ObjectAddress, flags: number, stack: ObjectAddressStack): boolean {
  let result: boolean = false;
  let stackptr: ObjectAddressStack = null;
  for (stackptr = stack; stackptr; stackptr = stackptr.next) {
    const thisobj: ObjectAddress = stackptr.object;
    if (object.classId === thisobj.classId && object.objectId === thisobj.objectId) {
      if (object.objectSubId === thisobj.objectSubId) {
        stackptr.flags |= flags;
        result = true;
      } else if (thisobj.objectSubId === 0) {
        // We're visiting a column with whole table already on stack.
        // As in object_address_present_add_flags(), we can skip
        // further processing of the subobject, but we don't want to
        // propagate flags for the subobject to the whole object.
        result = true;
      } else if (object.objectSubId === 0) {
        // We're visiting a table with column already on stack.  As in
        // object_address_present_add_flags(), we should propagate
        // flags for the whole object to each of its subobjects.
        if (flags) {
          stackptr.flags |= flags | DEPFLAG_SUBOBJECT;
        }
      }
    }
  }
  return result;
}

/**
 * Record multiple dependencies from an ObjectAddresses array, after first
 * removing any duplicates.
 */
export function record_object_address_dependencies(depender: ObjectAddress, referenced: ObjectAddresses, behavior: DependencyType): void {
  eliminate_duplicate_dependencies(referenced);
  recordMultipleDependencies(depender, referenced.refs, referenced.numrefs, behavior);
}

/**
 * Sort the items in an ObjectAddresses array.
 *
 * The major sort key is OID-descending, so that newer objects will be listed
 * first in most cases.  This is primarily useful for ensuring stable outputs
 * from regression tests; it's not recommended if the order of the objects is
 * determined by user input, such as the order of targets in a DROP command.
 */
export function sort_object_addresses(addrs: ObjectAddresses): void {
  if (addrs.numrefs > 1) {
    pg_qsort(addrs.refs, addrs.numrefs, ObjectAddress.$size, object_address_comparator);
  }
}

/** Clean up when done with an ObjectAddresses array. */
export function free_object_addresses(addrs: ObjectAddresses): void {
  pfree(addrs.refs);
  if (addrs.extras) {
    pfree(addrs.extras);
  }
  pfree(addrs);
}

/** delete initial ACL for extension objects */
export function DeleteInitPrivs(object: ObjectAddress): void {
  let relation: RelationData = null;
  let nkeys: number = 0;
  let scan: SysScanDescData = null;
  let oldtuple: HeapTupleData = null;
  relation = table_open(InitPrivsRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 3);
  ScanKeyInit(key[0], Anum_pg_init_privs_objoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.objectId));
  ScanKeyInit(key[1], Anum_pg_init_privs_classoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(object.classId));
  if (object.objectSubId !== 0) {
    ScanKeyInit(key[2], Anum_pg_init_privs_objsubid, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(object.objectSubId));
    nkeys = 3;
  } else {
    nkeys = 2;
  }
  scan = systable_beginscan(relation, InitPrivsObjIndexId, true, null, nkeys, firstOf(key));
  while ((oldtuple = systable_getnext(scan)) !== null) {
    CatalogTupleDelete(relation, oldtuple.t_self);
  }
  systable_endscan(scan);
  table_close(relation, RowExclusiveLock);
}
