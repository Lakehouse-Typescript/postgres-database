// heap.c
//   code to create and destroy POSTGRES heap relations
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/heap.c
//
//
// INTERFACE ROUTINES
//   heap_create()      - Create an uncataloged heap relation
//   heap_create_with_catalog() - Create a cataloged relation
//   heap_drop_with_catalog() - Removes named relation from catalogs
//
// NOTES
//   this code taken from access/heap/create.c, which contains
//   the old heap_create_with_catalog, amcreate, and amdestroy.
//   those routines will soon call these routines using the function
//   manager,
//   just like the poorly named "NewXXX" routines do.  The
//   "New" routines are all going to die soon, once and for all!
//   -cim 1/13/91
import { heap_copytuple, heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { relation_close, relation_open } from '../access/common/relation.ts';
import { attoptions_get_version, attoptions_set_version } from '../access/common/reloptions.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { CreateTupleDesc, FreeTupleDesc, TupleDescGetAttrVersion, TupleDescSetAttrVersion, TupleDescSetVersion } from '../access/common/tupdesc.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { index_close, index_open } from '../access/index/indexam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { GetXLogInsertRecPtr } from '../access/transam/xlog.ts';
import { get_user_default_acl, recordDependencyOnNewAcl } from './aclchk.ts';
import { GetNewRelFileNumber, HasVersionedAttributes, IsCatalogNamespace, IsToastNamespace } from './catalog.ts';
import { CheckUsageOnTypesInSingleRelExpr, add_exact_object_address, free_object_addresses, new_object_addresses, recordDependencyOnSingleRelExpr, record_object_address_dependencies } from './dependency.ts';
import { BuildDummyIndexInfo, index_build } from './index.ts';
import { CatalogCloseIndexes, CatalogOpenIndexes, CatalogTupleDelete, CatalogTupleInsert, CatalogTupleInsertWithInfo, CatalogTupleUpdate, CatalogTuplesMultiInsertWithInfo } from './indexing.ts';
import { RunObjectPostCreateHook, object_access_hook } from './objectaccess.ts';
import { get_default_partition_oid, get_partition_parent, update_default_partition_oid } from './partition.ts';
import { StoreAttrDefault } from './pg_attrdef.ts';
import { AdjustNotNullInheritance, ChooseConstraintName, ConstraintNameIsUsed, CreateConstraintEntry } from './pg_constraint.ts';
import { recordDependencyOn, recordDependencyOnCurrentExtension } from './pg_depend.ts';
import { recordDependencyOnOwner, recordDependencyOnTablespace } from './pg_shdepend.ts';
import { RemoveSubscriptionRel } from './pg_subscription.ts';
import { TypeCreate, makeArrayTypeName, moveArrayTypeName } from './pg_type.ts';
import { RelationCreateStorage, RelationDropStorage, RelationTruncate } from './storage.ts';
import { CheckTableNotInUse, register_on_commit_action, remove_on_commit_action } from '../commands/tablecmds.ts';
import { AssignTypeArrayOid } from '../commands/typecmds.ts';
import { ExecDropSingleTupleTableSlot, ExecStoreVirtualTuple, MakeSingleTupleTableSlot, TTSOpsHeapTuple } from '../executor/execTuples.ts';
import { equal } from '../nodes/equalfuncs.ts';
import { lappend, lappend_int, lappend_oid, list_append_unique_oid, list_copy, list_deduplicate_oid, list_delete_last, list_delete_nth_cell, list_free, list_make1_impl, list_member_oid, list_oid_cmp, list_sort, list_union } from '../nodes/list.ts';
import { check_functions_in_node, exprLocation, exprType, expression_tree_walker_impl } from '../nodes/nodeFuncs.ts';
import { nodeToString } from '../nodes/outfuncs.ts';
import { stringToNode } from '../nodes/read.ts';
import { contain_mutable_functions_after_planning } from '../optimizer/util/clauses.ts';
import { pull_var_clause } from '../optimizer/util/var.ts';
import { coerce_to_boolean, coerce_to_target_type } from '../parser/parse_coerce.ts';
import { assign_expr_collations } from '../parser/parse_collate.ts';
import { transformExpr } from '../parser/parse_expr.ts';
import { make_parsestate, parser_errposition } from '../parser/parse_node.ts';
import { addNSItemToQuery, addRangeTableEntryForRelation } from '../parser/parse_relation.ts';
import { RelationGetPartitionDesc, get_default_oid_from_partdesc } from '../partitioning/partdesc.ts';
import { LockRelationOid } from '../storage/lmgr/lmgr.ts';
import { CheckTableForSerializableConflictIn } from '../storage/lmgr/predicate.ts';
import { pgstat_create_relation, pgstat_drop_relation } from '../utils/activity/pgstat_relation.ts';
import { construct_array } from '../utils/adt/arrayfuncs.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { buildint2vector } from '../utils/adt/int.ts';
import { namestrcpy } from '../utils/adt/name.ts';
import { buildoidvector } from '../utils/adt/oid.ts';
import { cstring_to_text, text_to_cstring } from '../utils/adt/varlena.ts';
import { CacheInvalidateRelcache, CacheInvalidateRelcacheByRelid } from '../utils/cache/inval.ts';
import { getBaseType, get_attgenerated, get_attname, get_attnum, get_element_type, get_multirange_range, get_namespace_name, get_range_collation, get_range_subtype, get_rel_name, get_relname_relid, get_typ_typrelid, get_typtype, type_is_collatable } from '../utils/cache/lsyscache.ts';
import { RelationBuildLocalRelation, RelationForgetRelation, RelationGetIndexList } from '../utils/cache/relcache.ts';
import { GetSysCacheOid, ReleaseSysCache, SearchSysCache1, SearchSysCache2, SearchSysCacheAttName, SearchSysCacheCopy, SysCacheGetAttr } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { OidFunctionCall3Coll } from '../utils/fmgr/fmgr.ts';
import { IsBinaryUpgrade, MyDatabaseTableSpace } from '../utils/init/globals.ts';
import { GetUserId, Mode } from '../utils/init/miscinit.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { MaxHeapAttributeNumber } from '../../include/access/htup_details.ts';
import { GETSTRUCT, fastgetattr, heap_getattr } from '../../include/access/htup_details.inline.ts';
import { InvalidMultiXactId } from '../../include/access/multixact.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber, BTLessEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { MaxCommandIdAttributeNumber, MaxTransactionIdAttributeNumber, MinCommandIdAttributeNumber, MinTransactionIdAttributeNumber, SelfItemPointerAttributeNumber, TableOidAttributeNumber } from '../../include/access/sysattr.ts';
import { table_relation_nontransactional_truncate, table_relation_set_new_filelocator } from '../../include/access/tableam.inline.ts';
import { FirstUnpinnedObjectId, InvalidTransactionId } from '../../include/access/transam.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { InvalidXLogRecPtr } from '../../include/access/xlogdefs.ts';
import { DEPENDENCY_INTERNAL, DEPENDENCY_NORMAL } from '../../include/catalog/dependency.ts';
import { CHKATYPE_ANYARRAY, CHKATYPE_ANYRECORD, CHKATYPE_IS_PARTKEY, CHKATYPE_IS_VIRTUAL, CookedConstraint } from '../../include/catalog/heap.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { FormData_pg_attribute, FormExtraData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import { ATTRIBUTE_GENERATED_VIRTUAL, Anum_pg_attribute_attacl, Anum_pg_attribute_attalign, Anum_pg_attribute_attbyval, Anum_pg_attribute_attcollation, Anum_pg_attribute_attcompression, Anum_pg_attribute_attfdwoptions, Anum_pg_attribute_attgenerated, Anum_pg_attribute_atthasdef, Anum_pg_attribute_atthasmissing, Anum_pg_attribute_attidentity, Anum_pg_attribute_attinhcount, Anum_pg_attribute_attisdropped, Anum_pg_attribute_attislocal, Anum_pg_attribute_attlen, Anum_pg_attribute_attmissingval, Anum_pg_attribute_attname, Anum_pg_attribute_attndims, Anum_pg_attribute_attnotnull, Anum_pg_attribute_attnum, Anum_pg_attribute_attoptions, Anum_pg_attribute_attrelid, Anum_pg_attribute_attstattarget, Anum_pg_attribute_attstorage, Anum_pg_attribute_atttypid, Anum_pg_attribute_atttypmod, AttributeRelationId, AttributeRelidNumIndexId } from '../../include/catalog/pg_attribute_d.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { Anum_pg_class_oid, Anum_pg_class_relacl, Anum_pg_class_relallfrozen, Anum_pg_class_relallvisible, Anum_pg_class_relam, Anum_pg_class_relchecks, Anum_pg_class_relfilenode, Anum_pg_class_relforcerowsecurity, Anum_pg_class_relfrozenxid, Anum_pg_class_relhasindex, Anum_pg_class_relhasrules, Anum_pg_class_relhassubclass, Anum_pg_class_relhastriggers, Anum_pg_class_relispartition, Anum_pg_class_relispopulated, Anum_pg_class_relisshared, Anum_pg_class_relkind, Anum_pg_class_relminmxid, Anum_pg_class_relname, Anum_pg_class_relnamespace, Anum_pg_class_relnatts, Anum_pg_class_reloftype, Anum_pg_class_reloptions, Anum_pg_class_relowner, Anum_pg_class_relpages, Anum_pg_class_relpartbound, Anum_pg_class_relpersistence, Anum_pg_class_relreplident, Anum_pg_class_relrewrite, Anum_pg_class_relrowsecurity, Anum_pg_class_reltablespace, Anum_pg_class_reltoastrelid, Anum_pg_class_reltuples, Anum_pg_class_reltype, RELKIND_COMPOSITE_TYPE, RELKIND_FOREIGN_TABLE, RELKIND_INDEX, RELKIND_MATVIEW, RELKIND_PARTITIONED_INDEX, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_SEQUENCE, RELKIND_TOASTVALUE, RELKIND_VIEW, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { DEFAULT_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { CONSTRAINT_RELATION, FormData_pg_constraint } from '../../include/catalog/pg_constraint.ts';
import { Anum_pg_constraint_conbin, Anum_pg_constraint_conname, Anum_pg_constraint_conrelid, Anum_pg_constraint_contypid, Anum_pg_constraint_oid, CONSTRAINT_CHECK, CONSTRAINT_FOREIGN, CONSTRAINT_NOTNULL, ConstraintOidIndexId, ConstraintRelationId, ConstraintRelidTypidNameIndexId } from '../../include/catalog/pg_constraint_d.ts';
import { ForeignTableRelationId } from '../../include/catalog/pg_foreign_table_d.ts';
import { Anum_pg_inherits_inhrelid, InheritsRelationId, InheritsRelidSeqnoIndexId } from '../../include/catalog/pg_inherits_d.ts';
import { Anum_pg_partitioned_table_partattrs, Anum_pg_partitioned_table_partclass, Anum_pg_partitioned_table_partcollation, Anum_pg_partitioned_table_partdefid, Anum_pg_partitioned_table_partexprs, Anum_pg_partitioned_table_partnatts, Anum_pg_partitioned_table_partrelid, Anum_pg_partitioned_table_partstrat, PartitionedRelationId } from '../../include/catalog/pg_partitioned_table_d.ts';
import { FormData_pg_statistic } from '../../include/catalog/pg_statistic.ts';
import { Anum_pg_statistic_staattnum, Anum_pg_statistic_starelid, StatisticRelationId, StatisticRelidAttnumInhIndexId } from '../../include/catalog/pg_statistic_d.ts';
import { GLOBALTABLESPACE_OID } from '../../include/catalog/pg_tablespace_d.ts';
import { ANYARRAYOID, CIDOID, OIDOID, RECORDARRAYOID, RECORDOID, TIDOID, TYPALIGN_DOUBLE, TYPALIGN_INT, TYPALIGN_SHORT, TYPCATEGORY_ARRAY, TYPCATEGORY_COMPOSITE, TYPSTORAGE_EXTENDED, TYPSTORAGE_PLAIN, TYPTYPE_BASE, TYPTYPE_COMPOSITE, TYPTYPE_DOMAIN, TYPTYPE_MULTIRANGE, TYPTYPE_PSEUDO, TYPTYPE_RANGE, XIDOID } from '../../include/catalog/pg_type_d.ts';
import { ATTNUM, FOREIGNTABLEREL, PARTRELID, RELOID, TYPENAMENSP } from '../../include/catalog/syscache_ids.ts';
import { DEFAULT_TYPDELIM } from '../../include/commands/typecmds.ts';
import { InvalidRelFileNumber } from '../../include/common/relpath.ts';
import { ExecClearTuple } from '../../include/executor/tuptable.inline.ts';
import { BootstrapProcessing, NormalProcessing } from '../../include/miscadmin.ts';
import { T_Const, T_List, T_OidList, T_Var } from '../../include/nodes/nodes.ts';
import { CONSTR_CHECK, CONSTR_DEFAULT, CONSTR_NOTNULL, OBJECT_SEQUENCE, OBJECT_TABLE } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_make_oid_cell, list_nth, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { COERCE_IMPLICIT_CAST, COERCION_ASSIGNMENT, ONCOMMIT_NOOP } from '../../include/nodes/primnodes.ts';
import { EXPR_KIND_CHECK_CONSTRAINT, EXPR_KIND_COLUMN_DEFAULT, EXPR_KIND_GENERATED_COLUMN } from '../../include/parser/parse_node.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { AccessExclusiveLock, AccessShareLock, NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { RelFileLocator } from '../../include/storage/relfilelocator.ts';
import { INT16_MAX } from '../../include/system.ts';
import { ERROR } from '../../include/utils/elog.ts';
import { F_ARRAY_IN, F_ARRAY_OUT, F_ARRAY_RECV, F_ARRAY_SEND, F_ARRAY_SUBSCRIPT_HANDLER, F_ARRAY_TYPANALYZE, F_INT2EQ, F_INT2LE, F_NAMEEQ, F_OIDEQ, F_RECORD_IN, F_RECORD_OUT, F_RECORD_RECV, F_RECORD_SEND } from '../../include/utils/fmgroids.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocArray, allocObjs, assignAs, charArray, elemAt, fillAs, firstOf, intPtr, newArray, newBytes, numbers, padArray, setPlain, shr64, sizeof, struct, toInt16 } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, CharGetDatum, DatumGetPointer, Float4GetDatum, Int16GetDatum, Int32GetDatum, MultiXactIdGetDatum, NameGetDatum, ObjectIdGetDatum, TransactionIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { check_stack_depth } from '../../runtime/sys.ts';
import type { ObjectAddresses } from './dependency.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { TupleConstr, TupleDescData } from '../../include/access/tupdesc.ts';
import type { XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { MultiXactId, TransactionId, int2vector, oidvector } from '../../include/c.ts';
import type { BinaryUpgradeAttributeVersions } from '../../include/catalog/binary_upgrade.ts';
import type { RawColumnDefault } from '../../include/catalog/heap.ts';
import type { RelFileNumber } from '../../include/common/relpath.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { IndexInfo, ResultRelInfo } from '../../include/nodes/execnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { Constraint, PartitionBoundSpec } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Const, Expr, OnCommitAction, Var } from '../../include/nodes/primnodes.ts';
import type { ParseNamespaceItem, ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { ArrayType } from '../../include/utils/array.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'heap.c';

// Potentially set by pg_upgrade_support functions
export let binary_upgrade_next_heap_pg_class_oid: Oid = InvalidOid;
export function set_binary_upgrade_next_heap_pg_class_oid(v: Oid): Oid { return (binary_upgrade_next_heap_pg_class_oid = v); }

export let binary_upgrade_next_toast_pg_class_oid: Oid = InvalidOid;
export function set_binary_upgrade_next_toast_pg_class_oid(v: Oid): Oid { return (binary_upgrade_next_toast_pg_class_oid = v); }

export let binary_upgrade_next_heap_pg_class_relfilenumber: RelFileNumber = InvalidRelFileNumber;
export function set_binary_upgrade_next_heap_pg_class_relfilenumber(v: RelFileNumber): RelFileNumber { return (binary_upgrade_next_heap_pg_class_relfilenumber = v); }

export let binary_upgrade_next_toast_pg_class_relfilenumber: RelFileNumber = InvalidRelFileNumber;
export function set_binary_upgrade_next_toast_pg_class_relfilenumber(v: RelFileNumber): RelFileNumber { return (binary_upgrade_next_toast_pg_class_relfilenumber = v); }

export let binary_upgrade_next_attribute_versions: BinaryUpgradeAttributeVersions = null;
export function set_binary_upgrade_next_attribute_versions(v: BinaryUpgradeAttributeVersions): BinaryUpgradeAttributeVersions { return (binary_upgrade_next_attribute_versions = v); }

//       XXX UGLY HARD CODED BADNESS FOLLOWS XXX
//
//   these should all be moved to someplace in the lib/catalog
//   module, if not obliterated first.
// Note:
//   Should the system special case these attributes in the future?
//   Advantage:  consume much less space in the ATTRIBUTE relation.
//   Disadvantage:  special cases will be all over the place.
// The initializers below do not include trailing variable length fields,
// but that's OK - we're never going to reference anything beyond the
// fixed-size portion of the structure anyway.  Fields that can default
// to zeroes are also not mentioned.
export const a1: FormData_pg_attribute = struct(FormData_pg_attribute, { attname: { data: charArray("ctid", 64) }, atttypid: TIDOID, attlen: sizeof(ItemPointerData), attnum: SelfItemPointerAttributeNumber, atttypmod: -1, attbyval: false, attalign: TYPALIGN_SHORT, attstorage: TYPSTORAGE_PLAIN, attnotnull: true, attislocal: true });
export const a2: FormData_pg_attribute = struct(FormData_pg_attribute, { attname: { data: charArray("xmin", 64) }, atttypid: XIDOID, attlen: 4, attnum: MinTransactionIdAttributeNumber, atttypmod: -1, attbyval: true, attalign: TYPALIGN_INT, attstorage: TYPSTORAGE_PLAIN, attnotnull: true, attislocal: true });
export const a3: FormData_pg_attribute = struct(FormData_pg_attribute, { attname: { data: charArray("cmin", 64) }, atttypid: CIDOID, attlen: 4, attnum: MinCommandIdAttributeNumber, atttypmod: -1, attbyval: true, attalign: TYPALIGN_INT, attstorage: TYPSTORAGE_PLAIN, attnotnull: true, attislocal: true });
export const a4: FormData_pg_attribute = struct(FormData_pg_attribute, { attname: { data: charArray("xmax", 64) }, atttypid: XIDOID, attlen: 4, attnum: MaxTransactionIdAttributeNumber, atttypmod: -1, attbyval: true, attalign: TYPALIGN_INT, attstorage: TYPSTORAGE_PLAIN, attnotnull: true, attislocal: true });
export const a5: FormData_pg_attribute = struct(FormData_pg_attribute, { attname: { data: charArray("cmax", 64) }, atttypid: CIDOID, attlen: 4, attnum: MaxCommandIdAttributeNumber, atttypmod: -1, attbyval: true, attalign: TYPALIGN_INT, attstorage: TYPSTORAGE_PLAIN, attnotnull: true, attislocal: true });

// We decided to call this attribute "tableoid" rather than say
// "classoid" on the basis that in the future there may be more than one
// table of a particular class/type. In any case table is still the word
// used in SQL.
export const a6: FormData_pg_attribute = struct(FormData_pg_attribute, { attname: { data: charArray("tableoid", 64) }, atttypid: OIDOID, attlen: 4, attnum: TableOidAttributeNumber, atttypmod: -1, attbyval: true, attalign: TYPALIGN_INT, attstorage: TYPSTORAGE_PLAIN, attnotnull: true, attislocal: true });
export const SysAtt: Arr<FormData_pg_attribute> = [a1, a2, a3, a4, a5, a6];

/**
 * This function returns a Form_pg_attribute pointer for a system attribute.
 * Note that we elog if the presented attno is invalid, which would only
 * happen if there's a problem upstream.
 */
export function SystemAttributeDefinition(attno: AttrNumber): FormData_pg_attribute {
  if (attno >= 0 || attno < -6) {
    throw elog(21, $c, 242, 'SystemAttributeDefinition')("invalid system attribute number %d", attno);
  }
  return SysAtt[-attno - 1];
}

/**
 * If the given name is a system attribute name, return a Form_pg_attribute
 * pointer for a prototype definition.  If not, return NULL.
 */
export function SystemAttributeByName(attname: Ptr): FormData_pg_attribute {
  let j: number = 0;
  for (j = 0; j < 6; j++) {
    const att: FormData_pg_attribute = SysAtt[j];
    if (strcmp(att.attname.data, attname) === 0) {
      return att;
    }
  }
  return null;
}

// XXX END OF UGLY HARD CODED BADNESS XXX

/**
 *   heap_create    - Create an uncataloged heap relation
 *
 *   Note API change: the caller must now always provide the OID
 *   to use for the relation.  The relfilenumber may be (and in
 *   the simplest cases is) left unspecified.
 *
 *   create_storage indicates whether or not to create the storage.
 *   However, even if create_storage is true, no storage will be
 *   created if the relkind is one that doesn't have storage.
 *
 *   rel->rd_rel is initialized by RelationBuildLocalRelation,
 *   and is mostly zeroes at return.
 */
export function heap_create(relname: Ptr, relnamespace: Oid, reltablespace: Oid, relid: Oid, relfilenumber: RelFileNumber, accessmtd: Oid, tupDesc: TupleDescData, relkind: number, relpersistence: number, shared_relation: boolean, mapped_relation: boolean, allow_system_table_mods: boolean, relfrozenxid: Arr<TransactionId>, relminmxid: Arr<MultiXactId>, create_storage: boolean): RelationData {
  let rel: RelationData = null;
  // The caller must have provided an OID for the relation.
  // Don't allow creating relations in pg_catalog directly, even though it
  // is allowed to move user defined relations there. Semantics with search
  // paths including pg_catalog are too confusing for now.
  //
  // But allow creating indexes on relations in pg_catalog even if
  // allow_system_table_mods = off, upper layers already guarantee it's on a
  // user defined relation, not a system one.
  if (!allow_system_table_mods && (IsCatalogNamespace(relnamespace) && relkind !== RELKIND_INDEX || IsToastNamespace(relnamespace)) && Mode === NormalProcessing) {
    throw ereport(21, $c, 323, 'heap_create')(errcode(16797828), errmsg("permission denied to create \"%s.%s\"", get_namespace_name(relnamespace), relname), errdetail("System catalog modifications are currently disallowed."));
  }
  relfrozenxid[0] = InvalidTransactionId;
  relminmxid[0] = InvalidMultiXactId;
  // Force reltablespace to zero if the relation kind does not support
  // tablespaces.  This is mainly just for cleanliness' sake.
  if (!((relkind === 114 /* 'r' */ || relkind === 105 /* 'i' */ || relkind === 83 /* 'S' */ || relkind === 116 /* 't' */ || relkind === 109 /* 'm' */ || (relkind === 112 /* 'p' */ || relkind === 73 /* 'I' */)) && relkind !== 83 /* 'S' */)) {
    reltablespace = InvalidOid;
  }
  // Don't create storage for relkinds without physical storage.
  if (!(relkind === 114 /* 'r' */ || relkind === 105 /* 'i' */ || relkind === 83 /* 'S' */ || relkind === 116 /* 't' */ || relkind === 109 /* 'm' */)) {
    create_storage = false;
  } else {
    // If relfilenumber is unspecified by the caller then create storage
    // with oid same as relid.
    if (relfilenumber === 0) {
      relfilenumber = relid;
    }
  }
  // Never allow a pg_class entry to explicitly specify the database's
  // default tablespace in reltablespace; force it to zero instead. This
  // ensures that if the database is cloned with a different default
  // tablespace, the pg_class entry will still match where CREATE DATABASE
  // will put the physically copied relation.
  //
  // Yes, this is a bit of a hack.
  if (reltablespace === MyDatabaseTableSpace) {
    reltablespace = InvalidOid;
  }
  // build the relcache entry.
  rel = RelationBuildLocalRelation(relname, relnamespace, tupDesc, relid, accessmtd, relfilenumber, reltablespace, shared_relation, mapped_relation, relpersistence, relkind);
  // Have the storage manager create the relation's disk file, if needed.
  //
  // For tables, the AM callback creates both the main and the init fork.
  // For others, only the main fork is created; the other forks will be
  // created on demand.
  if (create_storage) {
    if (rel.rd_rel.relkind === 114 /* 'r' */ || rel.rd_rel.relkind === 116 /* 't' */ || rel.rd_rel.relkind === 109 /* 'm' */) {
      table_relation_set_new_filelocator(rel, rel.rd_locator, relpersistence, relfrozenxid, relminmxid);
    } else if (rel.rd_rel.relkind === 114 /* 'r' */ || rel.rd_rel.relkind === 105 /* 'i' */ || rel.rd_rel.relkind === 83 /* 'S' */ || rel.rd_rel.relkind === 116 /* 't' */ || rel.rd_rel.relkind === 109 /* 'm' */) {
      RelationCreateStorage(setPlain(RelFileLocator.alloc(), rel.rd_locator, 12), relpersistence, true);
    } else {
    }
  }
  // If a tablespace is specified, removal of that tablespace is normally
  // protected by the existence of a physical file; but for relations with
  // no files, add a pg_shdepend entry to account for that.
  if (!create_storage && reltablespace !== InvalidOid) {
    recordDependencyOnTablespace(RelationRelationId, relid, reltablespace);
  }
  // ensure that stats are dropped if transaction aborts
  pgstat_create_relation(rel);
  return rel;
}

//   heap_create_with_catalog    - Create a cataloged relation
//
//   this is done in multiple steps:
//
//   1) CheckAttributeNamesTypes() is used to make certain the tuple
//      descriptor contains a valid set of attribute names and types
//
//   2) pg_class is opened and get_relname_relid()
//      performs a scan to ensure that no relation with the
//      same name already exists.
//
//   3) heap_create() is called to create the new relation on disk.
//
//   4) TypeCreate() is called to define a new type corresponding
//      to the new relation.
//
//   5) AddNewRelationTuple() is called to register the
//      relation in pg_class.
//
//   6) AddNewAttributeTuples() is called to register the
//      new relation's schema in pg_attribute.
//
//   7) StoreConstraints() is called      - vadim 08/22/97
//
//   8) the relations are closed and the new relation's oid
//      is returned.

/**
 *   CheckAttributeNamesTypes
 *
 *   this is used to make certain the tuple descriptor contains a
 *   valid set of attribute names and datatypes.  a problem simply
 *   generates ereport(ERROR) which aborts the current transaction.
 *
 *   relkind is the relkind of the relation to be created.
 *   flags controls which datatypes are allowed, cf CheckAttributeType.
 */
export function CheckAttributeNamesTypes(tupdesc: TupleDescData, relkind: number, flags: number): void {
  let i: number = 0;
  let j: number = 0;
  const natts: number = tupdesc.natts;
  // Sanity check on column count
  if (natts < 0 || natts > MaxHeapAttributeNumber) {
    throw ereport(21, $c, 465, 'CheckAttributeNamesTypes')(errcode(17039621), errmsg("tables can have at most %d columns", 1600));
  }
  // first check for collision with system attribute names
  //
  // Skip this for a view or type relation, since those don't have system
  // attributes.
  if (relkind !== RELKIND_VIEW && relkind !== RELKIND_COMPOSITE_TYPE) {
    for (i = 0; i < natts; i++) {
      const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
      if (SystemAttributeByName(attr.attname.data) !== null) {
        throw ereport(21, $c, 483, 'CheckAttributeNamesTypes')(errcode(16806020), errmsg("column name \"%s\" conflicts with a system column name", attr.attname.data));
      }
    }
  }
  // next check for repeated attribute names
  for (i = 1; i < natts; i++) {
    for (j = 0; j < i; j++) {
      if (strcmp(TupleDescAttr(tupdesc, j).attname.data, TupleDescAttr(tupdesc, i).attname.data) === 0) {
        throw ereport(21, $c, 499, 'CheckAttributeNamesTypes')(errcode(16806020), errmsg("column name \"%s\" specified more than once", TupleDescAttr(tupdesc, j).attname.data));
      }
    }
  }
  // next check the attribute types
  for (i = 0; i < natts; i++) {
    const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
    if (attr.attisdropped) {
      continue;
    }
    CheckAttributeType(attr.attname.data, attr.atttypid, attr.attcollation, null, flags | (attr.attgenerated === ATTRIBUTE_GENERATED_VIRTUAL ? CHKATYPE_IS_VIRTUAL : 0));
    // assume we're creating a new rowtype
  }
}

/**
 *   CheckAttributeType
 *
 *   Verify that the proposed datatype of an attribute is legal.
 *   This is needed mainly because there are types (and pseudo-types)
 *   in the catalogs that we do not support as elements of real tuples.
 *   We also check some other properties required of a table column.
 *
 * If the attribute is being proposed for addition to an existing table or
 * composite type, pass a one-element list of the rowtype OID as
 * containing_rowtypes.  When checking a to-be-created rowtype, it's
 * sufficient to pass NIL, because there could not be any recursive reference
 * to a not-yet-existing rowtype.
 *
 * flags is a bitmask controlling which datatypes we allow.  For the most
 * part, pseudo-types are disallowed as attribute types, but there are some
 * exceptions: ANYARRAYOID, RECORDOID, and RECORDARRAYOID can be allowed
 * in some cases.  (This works because values of those type classes are
 * self-identifying to some extent.  However, RECORDOID and RECORDARRAYOID
 * are reliably identifiable only within a session, since the identity info
 * may use a typmod that is only locally assigned.  The caller is expected
 * to know whether these cases are safe.)
 *
 * flags can also control the phrasing of the error messages.  If
 * CHKATYPE_IS_PARTKEY is specified, "attname" should be a partition key
 * column number as text, not a real column name.
 *
 * attname can be NULL when checking an expression that has no column name,
 * such as an extended statistics expression. This can't be combined with
 * CHKATYPE_IS_PARTKEY or CHKATYPE_IS_VIRTUAL.
 */
export function CheckAttributeType(attname: Ptr, atttypid: Oid, attcollation: Oid, containing_rowtypes: List, flags: number): void {
  const att_typtype: number = get_typtype(atttypid);
  let att_typelem: Oid = 0;
  // since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  if (att_typtype === TYPTYPE_PSEUDO) {
    // We disallow pseudo-type columns, with the exception of ANYARRAY,
    // RECORD, and RECORD[] when the caller says that those are OK.
    //
    // We don't need to worry about recursive containment for RECORD and
    // RECORD[] because (a) no named composite type should be allowed to
    // contain those, and (b) two "anonymous" record types couldn't be
    // considered to be the same type, so infinite recursion isn't
    // possible.
    if (!(atttypid === ANYARRAYOID && (flags & CHKATYPE_ANYARRAY) !== 0 || atttypid === RECORDOID && (flags & CHKATYPE_ANYRECORD) !== 0 || atttypid === RECORDARRAYOID && (flags & CHKATYPE_ANYRECORD) !== 0)) {
      if (flags & CHKATYPE_IS_PARTKEY) {
        throw ereport(21, $c, 587, 'CheckAttributeType')(errcode(101056644), errmsg("partition key column %s has pseudo-type %s", attname, format_type_be(atttypid)));
      // translator: first %s is an integer not a name
      } else if (attname) {
        throw ereport(21, $c, 593, 'CheckAttributeType')(errcode(101056644), errmsg("column \"%s\" has pseudo-type %s", attname, format_type_be(atttypid)));
      } else {
        throw ereport(21, $c, 598, 'CheckAttributeType')(errcode(101056644), errmsg("expression has pseudo-type %s", format_type_be(atttypid)));
      }
    }
  } else if (att_typtype === TYPTYPE_DOMAIN) {
    // Prevent virtual generated columns from having a domain type.  We
    // would have to enforce domain constraints when columns underlying
    // the generated column change.  This could possibly be implemented,
    // but it's not.
    if (flags & CHKATYPE_IS_VIRTUAL) {
      throw ereport(21, $c, 613, 'CheckAttributeType')(errcode(1088), errmsg("virtual generated column \"%s\" cannot have a domain type", attname));
    }
    // If it's a domain, recurse to check its base type.
    CheckAttributeType(attname, getBaseType(atttypid), attcollation, containing_rowtypes, flags);
  } else if (att_typtype === TYPTYPE_COMPOSITE) {
    // For a composite type, recurse into its attributes.
    let relation: RelationData = null;
    let tupdesc: TupleDescData = null;
    let i: number = 0;
    // Check for self-containment.  Eventually we might be able to allow
    // this (just return without complaint, if so) but it's not clear how
    // many other places would require anti-recursion defenses before it
    // would be safe to allow tables to contain their own rowtype.
    if (list_member_oid(containing_rowtypes, atttypid)) {
      throw ereport(21, $c, 640, 'CheckAttributeType')(errcode(101056644), errmsg("composite type %s cannot be made a member of itself", format_type_be(atttypid)));
    }
    containing_rowtypes = lappend_oid(containing_rowtypes, atttypid);
    // Lock the composite type relation to prevent its attributes from
    // being modified in an incompatible way until we record the
    // dependency to it and commit.
    relation = relation_open(get_typ_typrelid(atttypid), AccessShareLock);
    tupdesc = relation.rd_att;
    for (i = 0; i < tupdesc.natts; i++) {
      const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
      if (attr.attisdropped) {
        continue;
      }
      CheckAttributeType(attr.attname.data, attr.atttypid, attr.attcollation, containing_rowtypes, flags & ~CHKATYPE_IS_PARTKEY);
    }
    relation_close(relation, NoLock);
    containing_rowtypes = list_delete_last(containing_rowtypes);
  } else if (att_typtype === TYPTYPE_RANGE) {
    // If it's a range, recurse to check its subtype.
    CheckAttributeType(attname, get_range_subtype(atttypid), get_range_collation(atttypid), containing_rowtypes, flags);
  } else if (att_typtype === TYPTYPE_MULTIRANGE) {
    // If it's a multirange, recurse to check its plain range type.
    CheckAttributeType(attname, get_multirange_range(atttypid), InvalidOid, containing_rowtypes, flags);
    // range types are not collatable
  } else if ((att_typelem = get_element_type(atttypid)) !== 0) {
    // Must recurse into array types, too, in case they are composite.
    CheckAttributeType(attname, att_typelem, attcollation, containing_rowtypes, flags);
  }
  // For consistency with check_virtual_generated_security().
  if ((flags & CHKATYPE_IS_VIRTUAL) !== 0 && atttypid >= FirstUnpinnedObjectId) {
    throw ereport(21, $c, 706, 'CheckAttributeType')(errcode(1088), errmsg("virtual generated column \"%s\" cannot have a user-defined type", attname), errdetail("Virtual generated columns that make use of user-defined types are not yet supported."));
  }
  // This might not be strictly invalid per SQL standard, but it is pretty
  // useless, and it cannot be dumped, so we must disallow it.
  if (attcollation === 0 && type_is_collatable(atttypid)) {
    if (flags & CHKATYPE_IS_PARTKEY) {
      throw ereport(21, $c, 718, 'CheckAttributeType')(errcode(101056644), errmsg("no collation was derived for partition key column %s with collatable type %s", attname, format_type_be(atttypid)), errhint("Use the COLLATE clause to set the collation explicitly."));
    // translator: first %s is an integer not a name
    } else if (attname) {
      throw ereport(21, $c, 725, 'CheckAttributeType')(errcode(101056644), errmsg("no collation was derived for column \"%s\" with collatable type %s", attname, format_type_be(atttypid)), errhint("Use the COLLATE clause to set the collation explicitly."));
    } else {
      throw ereport(21, $c, 731, 'CheckAttributeType')(errcode(101056644), errmsg("no collation was derived for expression with collatable type %s", format_type_be(atttypid)), errhint("Use the COLLATE clause to set the collation explicitly."));
    }
  }
}

/**
 * InsertPgAttributeTuples
 *   Construct and insert a set of tuples in pg_attribute.
 *
 * Caller has already opened and locked pg_attribute.  tupdesc contains the
 * attributes to insert.  tupdesc_extra supplies the values for certain
 * variable-length/nullable pg_attribute fields and must contain the same
 * number of elements as tupdesc or be NULL.  The other variable-length fields
 * of pg_attribute are always initialized to null values.
 *
 * indstate is the index state for CatalogTupleInsertWithInfo.  It can be
 * passed as NULL, in which case we'll fetch the necessary info.  (Don't do
 * this when inserting multiple attributes, because it's a tad more
 * expensive.)
 *
 * new_rel_oid is the relation OID assigned to the attributes inserted.
 * If set to InvalidOid, the relation OID from tupdesc is used instead.
 */
export function InsertPgAttributeTuples(pg_attribute_rel: RelationData, tupdesc: TupleDescData, new_rel_oid: Oid, tupdesc_extra: FormExtraData_pg_attribute, indstate: ResultRelInfo): void {
  let slot: Arr<TupleTableSlot> = null;
  let td: TupleDescData = null;
  let nslots: number = 0;
  let natts: number = 0;
  let slotCount: number = 0;
  let close_index: boolean = false;
  td = pg_attribute_rel.rd_att;
  // Initialize the number of slots to use
  nslots = (tupdesc.natts < 655 ? tupdesc.natts : 655) | 0;
  slot = newArray(nslots, null);
  for (let i: number = 0; i < nslots; i++) {
    slot[i] = MakeSingleTupleTableSlot(td, TTSOpsHeapTuple);
  }
  while (natts < tupdesc.natts) {
    const attrs: FormData_pg_attribute = TupleDescAttr(tupdesc, natts);
    const attrs_extra: FormExtraData_pg_attribute = tupdesc_extra ? FormExtraData_pg_attribute.at(tupdesc_extra, natts) : null;
    ExecClearTuple(slot[slotCount]);
    fillAs(slot[slotCount].tts_isnull, "bool", 0, slot[slotCount].tts_tupleDescriptor.natts * 1);
    if (new_rel_oid !== InvalidOid) {
      slot[slotCount].tts_values[Anum_pg_attribute_attrelid - 1] = ObjectIdGetDatum(new_rel_oid);
    } else {
      slot[slotCount].tts_values[Anum_pg_attribute_attrelid - 1] = ObjectIdGetDatum(attrs.attrelid);
    }
    slot[slotCount].tts_values[Anum_pg_attribute_attname - 1] = NameGetDatum(attrs.attname);
    slot[slotCount].tts_values[Anum_pg_attribute_atttypid - 1] = ObjectIdGetDatum(attrs.atttypid);
    slot[slotCount].tts_values[Anum_pg_attribute_attlen - 1] = Int16GetDatum(attrs.attlen);
    slot[slotCount].tts_values[Anum_pg_attribute_attnum - 1] = Int16GetDatum(attrs.attnum);
    slot[slotCount].tts_values[Anum_pg_attribute_atttypmod - 1] = Int32GetDatum(attrs.atttypmod);
    slot[slotCount].tts_values[Anum_pg_attribute_attndims - 1] = Int16GetDatum(attrs.attndims);
    slot[slotCount].tts_values[Anum_pg_attribute_attbyval - 1] = BoolGetDatum(attrs.attbyval);
    slot[slotCount].tts_values[Anum_pg_attribute_attalign - 1] = CharGetDatum(attrs.attalign);
    slot[slotCount].tts_values[Anum_pg_attribute_attstorage - 1] = CharGetDatum(attrs.attstorage);
    slot[slotCount].tts_values[Anum_pg_attribute_attcompression - 1] = CharGetDatum(attrs.attcompression);
    slot[slotCount].tts_values[Anum_pg_attribute_attnotnull - 1] = BoolGetDatum(attrs.attnotnull);
    slot[slotCount].tts_values[Anum_pg_attribute_atthasdef - 1] = BoolGetDatum(attrs.atthasdef);
    slot[slotCount].tts_values[Anum_pg_attribute_atthasmissing - 1] = BoolGetDatum(attrs.atthasmissing);
    slot[slotCount].tts_values[Anum_pg_attribute_attidentity - 1] = CharGetDatum(attrs.attidentity);
    slot[slotCount].tts_values[Anum_pg_attribute_attgenerated - 1] = CharGetDatum(attrs.attgenerated);
    slot[slotCount].tts_values[Anum_pg_attribute_attisdropped - 1] = BoolGetDatum(attrs.attisdropped);
    slot[slotCount].tts_values[Anum_pg_attribute_attislocal - 1] = BoolGetDatum(attrs.attislocal);
    slot[slotCount].tts_values[Anum_pg_attribute_attinhcount - 1] = Int16GetDatum(attrs.attinhcount);
    slot[slotCount].tts_values[Anum_pg_attribute_attcollation - 1] = ObjectIdGetDatum(attrs.attcollation);
    if (attrs_extra) {
      slot[slotCount].tts_values[Anum_pg_attribute_attstattarget - 1] = attrs_extra.value;
      slot[slotCount].tts_isnull[Anum_pg_attribute_attstattarget - 1] = attrs_extra.isnull;
      slot[slotCount].tts_values[Anum_pg_attribute_attoptions - 1] = attrs_extra.attoptions.value;
      slot[slotCount].tts_isnull[Anum_pg_attribute_attoptions - 1] = attrs_extra.attoptions.isnull;
    } else {
      slot[slotCount].tts_isnull[Anum_pg_attribute_attstattarget - 1] = true;
      slot[slotCount].tts_isnull[Anum_pg_attribute_attoptions - 1] = true;
    }
    // The remaining fields are not set for new columns.
    slot[slotCount].tts_isnull[Anum_pg_attribute_attacl - 1] = true;
    slot[slotCount].tts_isnull[Anum_pg_attribute_attfdwoptions - 1] = true;
    slot[slotCount].tts_isnull[Anum_pg_attribute_attmissingval - 1] = true;
    ExecStoreVirtualTuple(slot[slotCount]);
    slotCount++;
    // If slots are full or the end of processing has been reached, insert
    // a batch of tuples.
    if (slotCount === nslots || natts === tupdesc.natts - 1) {
      // fetch index info only when we know we need it
      if (indstate === null) {
        indstate = CatalogOpenIndexes(pg_attribute_rel);
        close_index = true;
      }
      // insert the new tuples and update the indexes
      CatalogTuplesMultiInsertWithInfo(pg_attribute_rel, slot, slotCount, indstate);
      slotCount = 0;
    }
    natts++;
  }
  if (close_index) {
    CatalogCloseIndexes(indstate);
  }
  for (let i: number = 0; i < nslots; i++) {
    ExecDropSingleTupleTableSlot(slot[i]);
  }
  pfree(slot);
}

/**
 *   AddNewAttributeTuples
 *
 *   this registers the new relation's schema by adding
 *   tuples to pg_attribute.
 */
export function AddNewAttributeTuples(new_rel_oid: Oid, tupdesc: TupleDescData, relkind: number, attversion: XLogRecPtr): void {
  let rel: RelationData = null;
  let indstate: ResultRelInfo = null;
  const natts: number = tupdesc.natts;
  let attrs_extra: FormExtraData_pg_attribute = null;
  // Attribute versions are passed down to InsertPgAttributeTuples() via its
  // tupdesc_extra argument, for which we need to allocate space.
  if (attversion !== 0 || IsBinaryUpgrade) {
    attrs_extra = allocObjs(FormExtraData_pg_attribute, natts);
  }
  // If asked to, set the version of each new attribute to attversion.
  if (attversion !== 0) {
    const optval: Datum = attoptions_set_version(0, true, attversion);
    for (let i: number = 0; i < natts; i++) {
      FormExtraData_pg_attribute.at(attrs_extra, i).isnull = true;
      FormExtraData_pg_attribute.at(attrs_extra, i).attoptions.value = optval;
      FormExtraData_pg_attribute.at(attrs_extra, i).attoptions.isnull = false;
    }
    // Note that the relcache entry will not be consistent until the next
    // CommandCounterIncrement(). That's fine, nobody will form tuples
    // before that.
  } else if (IsBinaryUpgrade) {
    // Binary upgrade supplies a version per attribute instead, already
    // set in the descriptor by SetBinaryUpgradeAttributeVersions().  A
    // relation whose attributes are not versioned, never had them set,
    // and ends up with the NULL attoptions it would have had anyway.
    for (let i: number = 0; i < natts; i++) {
      const version: XLogRecPtr = TupleDescGetAttrVersion(tupdesc, toInt16(i + 1));
      FormExtraData_pg_attribute.at(attrs_extra, i).isnull = true;
      // an unversioned attribute has no version to store
      if (version === 0) {
        FormExtraData_pg_attribute.at(attrs_extra, i).attoptions.isnull = true;
      } else {
        FormExtraData_pg_attribute.at(attrs_extra, i).attoptions.value = attoptions_set_version(0, true, version);
        FormExtraData_pg_attribute.at(attrs_extra, i).attoptions.isnull = false;
      }
    }
  }
  // open pg_attribute and its indexes.
  rel = table_open(AttributeRelationId, RowExclusiveLock);
  indstate = CatalogOpenIndexes(rel);
  InsertPgAttributeTuples(rel, tupdesc, new_rel_oid, attrs_extra, indstate);
  const myself = new ObjectAddress();
  const referenced = new ObjectAddress();
  // add dependencies on their datatypes and collations
  for (let i: number = 0; i < natts; i++) {
    const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
    if (attr.attisdropped) {
      continue;
    }
    // Add dependency info
    myself.classId = 1259;
    myself.objectId = new_rel_oid;
    myself.objectSubId = i + 1;
    referenced.classId = 1247;
    referenced.objectId = attr.atttypid;
    referenced.objectSubId = 0;
    recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
    // The default collation is pinned, so don't bother recording it
    if (attr.attcollation !== 0 && attr.attcollation !== DEFAULT_COLLATION_OID) {
      referenced.classId = 3456;
      referenced.objectId = attr.attcollation;
      referenced.objectSubId = 0;
      recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
    }
  }
  // Next we add the system attributes.  Skip all for a view or type
  // relation.  We don't bother with making datatype dependencies here,
  // since presumably all these types are pinned.
  if (relkind !== RELKIND_VIEW && relkind !== RELKIND_COMPOSITE_TYPE) {
    let td: TupleDescData = null;
    td = CreateTupleDesc(6, SysAtt);
    InsertPgAttributeTuples(rel, td, new_rel_oid, null, indstate);
    FreeTupleDesc(td);
  }
  // clean up
  CatalogCloseIndexes(indstate);
  table_close(rel, RowExclusiveLock);
}

/**
 * Stamp the descriptor with the attribute versions pg_dump supplied for this
 * relation and consume them.
 *
 * The versions have to be in the descriptor before AddNewAttributeTuples()
 * writes the pg_attribute rows, because the same statement can go on to
 * parse-analyze an expression - a partition key expression, say - embedding a
 * composite constant of the row type being created.  Such a constant is
 * stamped with the version in effect at that moment, so a fixup afterwards
 * would strand the datum.
 */
export function SetBinaryUpgradeAttributeVersions(tupdesc: TupleDescData, relname: Ptr): void {
  const pending: BinaryUpgradeAttributeVersions = binary_upgrade_next_attribute_versions;
  if (pending === null) {
    throw ereport(21, $c, 1014, 'SetBinaryUpgradeAttributeVersions')(errcode(50856066), errmsg("attribute version values not set for \"%s\" when in binary upgrade mode", relname));
  }
  if (pending.natts !== tupdesc.natts) {
    throw ereport(21, $c, 1019, 'SetBinaryUpgradeAttributeVersions')(errcode(50856066), errmsg("expected %d attribute version values for \"%s\" when in binary upgrade mode, got %d", tupdesc.natts, relname, pending.natts));
  }
  for (let i: number = 0; i < tupdesc.natts; i++) {
    TupleDescSetAttrVersion(tupdesc, toInt16(i + 1), pending.versions[i]);
  }
  // like RelationBuildTupleDesc(), the aggregate is the last attribute's
  if (tupdesc.natts > 0) {
    TupleDescSetVersion(tupdesc, TupleDescGetAttrVersion(tupdesc, toInt16(tupdesc.natts)));
  }
  // otherwise we'd error out later, which would be harder to debug
  CheckAttributeVersions(tupdesc, relname, ERROR);
  binary_upgrade_next_attribute_versions = null;
  pfree(pending);
}

/**
 * Return the next attribute version.
 *
 * While it would be attractive to always use the LSN of a catalog
 * modification related to the DDL being run as the version of an attribute,
 * that is not always viable: E.g. when altering a column type, there
 * currently is no catalog update before the update of the pg_attribute row.
 *
 * To deal with that case, we use GetXLogInsertRecPtr(), which is guaranteed
 * to be bigger than any already used attribute version (being the LSN of a
 * future WAL insertion). Another concurrent ALTER could get the same version,
 * but due to the per-object locking, that would have to be on a different
 * object.
 *
 * We could sometimes use the LSN of a related WAL record and sometimes
 * GetXLogInsertRecPtr(), but that does not seem advantageous.
 *
 * XLogAssignLSN() would be the more direct way to obtain a distinct LSN, but
 * it isn't available in the back branches. GetXLogInsertRecPtr() suffices, as
 * the pg_attribute row storing a version is always WAL-logged, which advances
 * the insert position before the same attribute can be assigned its next
 * version.
 */
export function GetNextAttributeVersion(): XLogRecPtr {
  return GetXLogInsertRecPtr();
}

/**
 * Return a copy of the pg_attribute tuple with the attribute version updated
 * to version.
 *
 * This is used directly by outside code that needs to set the version of an
 * attribute as part of a larger catalog update, where we do not want to do a
 * CommandCounterIncrement() making an intermediary state visible.  It also is
 * used as an implementation detail of SetAttributeVersions().
 */
export function SetAttributeVersionInTuple(attrelation: RelationData, tuple: HeapTupleData, version: XLogRecPtr): HeapTupleData {
  const isnull = [false];
  let attoptions: Datum = 0;
  let oldVersion: XLogRecPtr = 0;
  let newtuple: HeapTupleData = null;
  attoptions = heap_getattr(tuple, Anum_pg_attribute_attoptions, attrelation.rd_att, isnull);
  oldVersion = attoptions_get_version(attoptions, isnull[0]);
  // Crucial property, so it seems worth verifying this even in non-assert
  // builds.
  if (oldVersion >= version) {
    throw elog(21, $c, 1101, 'SetAttributeVersionInTuple')("version of attribute is not increasing");
  }
  attoptions = attoptions_set_version(attoptions, isnull[0], version);
  const valuesAtt = padArray(newArray<Datum>(25, 0), [0]);
  valuesAtt[Anum_pg_attribute_attoptions - 1] = attoptions;
  const replacesAtt = padArray(newArray(25, false), [false]);
  replacesAtt[Anum_pg_attribute_attoptions - 1] = true;
  const nullsAtt = padArray(newArray(25, false), [false]);
  nullsAtt[Anum_pg_attribute_attoptions - 1] = false;
  newtuple = heap_modify_tuple(tuple, attrelation.rd_att, valuesAtt, nullsAtt, replacesAtt);
  return newtuple;
}

/**
 * Update the attribute version for all attributes between fromAttnum and
 * rd_rel->relnatts (including dropped columns).
 *
 * This is used to maintain the invariant that attribute versions are
 * monotonic.
 */
export function SetAttributeVersions(rel: RelationData, fromAttnum: AttrNumber, version: XLogRecPtr): void {
  let attrelation: RelationData = null;
  const relid: Oid = rel.rd_id;
  const natts: number = rel.rd_rel.relnatts;
  // the caller should still hold a lock
  attrelation = table_open(AttributeRelationId, NoLock);
  for (let attnum: AttrNumber = fromAttnum; attnum <= natts; attnum++) {
    let tuple: HeapTupleData = null;
    let newtuple: HeapTupleData = null;
    tuple = SearchSysCache2(ATTNUM, ObjectIdGetDatum(relid), Int16GetDatum(attnum));
    if (tuple === null) {
      throw elog(21, $c, 1143, 'SetAttributeVersions')("could not find attribute %d of relation %u", attnum, relid);
    }
    newtuple = SetAttributeVersionInTuple(attrelation, tuple, version);
    ReleaseSysCache(tuple);
    CatalogTupleUpdate(attrelation, newtuple.t_self, newtuple);
    heap_freetuple(newtuple);
  }
  table_close(attrelation, NoLock);
}

/**
 * Verify that the attribute versions are monotonic / non-decreasing.
 *
 * This checks, as much as reasonably possible, the assumptions documented in
 * src/backend/catalog/README.attver.md and warns / errors.
 *
 * This accepts a tuple descriptor + relname instead of a Relation, because we
 * may not yet have built a valid relcache entry when this is called.
 */
export function CheckAttributeVersions(td: TupleDescData, relname: Ptr, elevel: number): boolean {
  let prevAttVersion: XLogRecPtr = InvalidXLogRecPtr;
  for (let attnum: number = 1; attnum <= td.natts; attnum++) {
    const attVersion: XLogRecPtr = TupleDescGetAttrVersion(td, toInt16(attnum));
    if (attVersion >= prevAttVersion) {
      prevAttVersion = attVersion;
      continue;
    }
    ereport(elevel, $c, 1181, 'CheckAttributeVersions')?.(errmsg("attribute versions of relation \"%s\" are non-monotonic", relname), errdetail("Version %X/%X of attribute \"%s\" at position %d is lower than version %X/%X of attribute \"%s\" at position %d.", shr64(attVersion, 32) >>> 0, attVersion >>> 0, TupleDescAttr(td, attnum - 1).attname.data, attnum, shr64(prevAttVersion, 32) >>> 0, prevAttVersion >>> 0, TupleDescAttr(td, attnum - 2).attname.data, attnum - 1));
    return false;
  }
  // the descriptor's version is the last attribute's, see callers
  return true;
}

/**
 *   InsertPgClassTuple
 *
 *   Construct and insert a new tuple in pg_class.
 *
 * Caller has already opened and locked pg_class.
 * Tuple data is taken from new_rel_desc->rd_rel, except for the
 * variable-width fields which are not present in a cached reldesc.
 * relacl and reloptions are passed in Datum form (to avoid having
 * to reference the data types in heap.h).  Pass (Datum) 0 to set them
 * to NULL.
 */
export function InsertPgClassTuple(pg_class_desc: RelationData, new_rel_desc: RelationData, new_rel_oid: Oid, relacl: Datum, reloptions: Datum): void {
  const rd_rel: FormData_pg_class = new_rel_desc.rd_rel;
  let tup: HeapTupleData = null;
  // Sanity-check RELKIND_HAS_ROWTYPE, quite likely to detect any
  // mismatches.
  const values = newArray<Datum>(34, 0);
  // This is a tad tedious, but way cleaner than what we used to do...
  fillAs(values, "datum", 0, 272);
  const nulls = newArray(34, false);
  fillAs(nulls, "bool", 0, 34);
  values[Anum_pg_class_oid - 1] = ObjectIdGetDatum(new_rel_oid);
  values[Anum_pg_class_relname - 1] = NameGetDatum(rd_rel.relname);
  values[Anum_pg_class_relnamespace - 1] = ObjectIdGetDatum(rd_rel.relnamespace);
  values[Anum_pg_class_reltype - 1] = ObjectIdGetDatum(rd_rel.reltype);
  values[Anum_pg_class_reloftype - 1] = ObjectIdGetDatum(rd_rel.reloftype);
  values[Anum_pg_class_relowner - 1] = ObjectIdGetDatum(rd_rel.relowner);
  values[Anum_pg_class_relam - 1] = ObjectIdGetDatum(rd_rel.relam);
  values[Anum_pg_class_relfilenode - 1] = ObjectIdGetDatum(rd_rel.relfilenode);
  values[Anum_pg_class_reltablespace - 1] = ObjectIdGetDatum(rd_rel.reltablespace);
  values[Anum_pg_class_relpages - 1] = Int32GetDatum(rd_rel.relpages);
  values[Anum_pg_class_reltuples - 1] = Float4GetDatum(rd_rel.reltuples);
  values[Anum_pg_class_relallvisible - 1] = Int32GetDatum(rd_rel.relallvisible);
  values[Anum_pg_class_relallfrozen - 1] = Int32GetDatum(rd_rel.relallfrozen);
  values[Anum_pg_class_reltoastrelid - 1] = ObjectIdGetDatum(rd_rel.reltoastrelid);
  values[Anum_pg_class_relhasindex - 1] = BoolGetDatum(rd_rel.relhasindex);
  values[Anum_pg_class_relisshared - 1] = BoolGetDatum(rd_rel.relisshared);
  values[Anum_pg_class_relpersistence - 1] = CharGetDatum(rd_rel.relpersistence);
  values[Anum_pg_class_relkind - 1] = CharGetDatum(rd_rel.relkind);
  values[Anum_pg_class_relnatts - 1] = Int16GetDatum(rd_rel.relnatts);
  values[Anum_pg_class_relchecks - 1] = Int16GetDatum(rd_rel.relchecks);
  values[Anum_pg_class_relhasrules - 1] = BoolGetDatum(rd_rel.relhasrules);
  values[Anum_pg_class_relhastriggers - 1] = BoolGetDatum(rd_rel.relhastriggers);
  values[Anum_pg_class_relrowsecurity - 1] = BoolGetDatum(rd_rel.relrowsecurity);
  values[Anum_pg_class_relforcerowsecurity - 1] = BoolGetDatum(rd_rel.relforcerowsecurity);
  values[Anum_pg_class_relhassubclass - 1] = BoolGetDatum(rd_rel.relhassubclass);
  values[Anum_pg_class_relispopulated - 1] = BoolGetDatum(rd_rel.relispopulated);
  values[Anum_pg_class_relreplident - 1] = CharGetDatum(rd_rel.relreplident);
  values[Anum_pg_class_relispartition - 1] = BoolGetDatum(rd_rel.relispartition);
  values[Anum_pg_class_relrewrite - 1] = ObjectIdGetDatum(rd_rel.relrewrite);
  values[Anum_pg_class_relfrozenxid - 1] = TransactionIdGetDatum(rd_rel.relfrozenxid);
  values[Anum_pg_class_relminmxid - 1] = MultiXactIdGetDatum(rd_rel.relminmxid);
  if (relacl !== 0) {
    values[Anum_pg_class_relacl - 1] = relacl;
  } else {
    nulls[Anum_pg_class_relacl - 1] = true;
  }
  if (reloptions !== 0) {
    values[Anum_pg_class_reloptions - 1] = reloptions;
  } else {
    nulls[Anum_pg_class_reloptions - 1] = true;
  }
  // relpartbound is set by updating this tuple, if necessary
  nulls[Anum_pg_class_relpartbound - 1] = true;
  tup = heap_form_tuple(pg_class_desc.rd_att, values, nulls);
  // finally insert the new tuple, update the indexes, and clean up
  CatalogTupleInsert(pg_class_desc, tup);
  heap_freetuple(tup);
}

/**
 *   AddNewRelationTuple
 *
 *   this registers the new relation in the catalogs by
 *   adding a tuple to pg_class.
 */
export function AddNewRelationTuple(pg_class_desc: RelationData, new_rel_desc: RelationData, new_rel_oid: Oid, new_type_oid: Oid, reloftype: Oid, relowner: Oid, relkind: number, relfrozenxid: TransactionId, relminmxid: TransactionId, relacl: Datum, reloptions: Datum): void {
  let new_rel_reltup: FormData_pg_class = null;
  // first we update some of the information in our uncataloged relation's
  // relation descriptor.
  new_rel_reltup = new_rel_desc.rd_rel;
  // The relation is empty
  new_rel_reltup.relpages = 0;
  new_rel_reltup.reltuples = Math.fround(-1);
  new_rel_reltup.relallvisible = 0;
  new_rel_reltup.relallfrozen = 0;
  // Sequences always have a known size
  if (relkind === RELKIND_SEQUENCE) {
    new_rel_reltup.relpages = 1;
    new_rel_reltup.reltuples = Math.fround(1);
  }
  new_rel_reltup.relfrozenxid = relfrozenxid;
  new_rel_reltup.relminmxid = relminmxid;
  new_rel_reltup.relowner = relowner;
  new_rel_reltup.reltype = new_type_oid;
  new_rel_reltup.reloftype = reloftype;
  // relispartition is always set by updating this tuple later
  new_rel_reltup.relispartition = false;
  // fill rd_att's type ID with something sane even if reltype is zero
  new_rel_desc.rd_att.tdtypeid = new_type_oid ? new_type_oid : RECORDOID;
  new_rel_desc.rd_att.tdtypmod = -1;
  // Now build and insert the tuple
  InsertPgClassTuple(pg_class_desc, new_rel_desc, new_rel_oid, relacl, reloptions);
}

/**
 *   AddNewRelationType -
 *
 *   define a composite type corresponding to the new relation
 */
export function AddNewRelationType(typeName: Ptr, typeNamespace: Oid, new_rel_oid: Oid, new_rel_kind: number, ownerid: Oid, new_row_type: Oid, new_array_type: Oid): ObjectAddress {
  return TypeCreate(new_row_type, typeName, typeNamespace, new_rel_oid, new_rel_kind, ownerid, -1, TYPTYPE_COMPOSITE, TYPCATEGORY_COMPOSITE, false, DEFAULT_TYPDELIM, F_RECORD_IN, F_RECORD_OUT, F_RECORD_RECV, F_RECORD_SEND, InvalidOid, InvalidOid, InvalidOid, InvalidOid, InvalidOid, false, new_array_type, InvalidOid, null, null, false, TYPALIGN_DOUBLE, TYPSTORAGE_EXTENDED, -1, 0, false, InvalidOid);
  // optional predetermined OID
  // type name
  // type namespace
  // relation oid
  // relation kind
  // owner's ID
  // internal size (varlena)
  // type-type (composite)
  // type-category (ditto)
  // composite types are never preferred
  // default array delimiter
  // input procedure
  // output procedure
  // receive procedure
  // send procedure
  // typmodin procedure - none
  // typmodout procedure - none
  // analyze procedure - default
  // subscript procedure - none
  // array element type - irrelevant
  // this is not an array type
  // array type if any
  // domain base type - irrelevant
  // default value - none
  // default binary representation
  // passed by reference
  // alignment - must be the largest!
  // fully TOASTable
  // typmod
  // array dimensions for typBaseType
  // Type NOT NULL
  // rowtypes never have a collation
}

/**
 *   heap_create_with_catalog
 *
 *   creates a new cataloged relation.  see comments above.
 *
 * Arguments:
 * relname: name to give to new rel
 * relnamespace: OID of namespace it goes in
 * reltablespace: OID of tablespace it goes in
 * relid: OID to assign to new rel, or InvalidOid to select a new OID
 * reltypeid: OID to assign to rel's rowtype, or InvalidOid to select one
 * reloftypeid: if a typed table, OID of underlying type; else InvalidOid
 * ownerid: OID of new rel's owner
 * accessmtd: OID of new rel's access method
 * tupdesc: tuple descriptor (source of column definitions)
 * cooked_constraints: list of precooked check constraints and defaults
 * relkind: relkind for new rel
 * relpersistence: rel's persistence status (permanent, temp, or unlogged)
 * shared_relation: true if it's to be a shared relation
 * mapped_relation: true if the relation will use the relfilenumber map
 * oncommit: ON COMMIT marking (only relevant if it's a temp table)
 * reloptions: reloptions in Datum form, or (Datum) 0 if none
 * use_user_acl: true if should look for user-defined default permissions;
 *   if false, relacl is always set NULL
 * allow_system_table_mods: true to allow creation in system namespaces
 * is_internal: is this a system-generated catalog?
 * relrewrite: link to original relation during a table rewrite
 *
 * Output parameters:
 * typaddress: if not null, gets the object address of the new pg_type entry
 * (this must be null if the relkind is one that doesn't get a pg_type entry)
 *
 * Returns the OID of the new relation
 */
export function heap_create_with_catalog(relname: Ptr, relnamespace: Oid, reltablespace: Oid, relid: Oid, reltypeid: Oid, reloftypeid: Oid, ownerid: Oid, accessmtd: Oid, tupdesc: TupleDescData, cooked_constraints: List, relkind: number, relpersistence: number, shared_relation: boolean, mapped_relation: boolean, oncommit: OnCommitAction, reloptions: Datum, use_user_acl: boolean, allow_system_table_mods: boolean, is_internal: boolean, relrewrite: Oid, typaddress: ObjectAddress): Oid {
  let pg_class_desc: RelationData = null;
  let new_rel_desc: RelationData = null;
  let relacl: ArrayType = null;
  let existing_relid: Oid = 0;
  let old_type_oid: Oid = 0;
  let new_type_oid: Oid = 0;
  let attversion: XLogRecPtr = InvalidXLogRecPtr;
  // By default set to InvalidOid unless overridden by binary-upgrade
  let relfilenumber: RelFileNumber = InvalidRelFileNumber;
  const relfrozenxid = [0];
  const relminmxid = [0];
  pg_class_desc = table_open(RelationRelationId, RowExclusiveLock);
  // sanity checks
  // Validate proposed tupdesc for the desired relkind.  If
  // allow_system_table_mods is on, allow ANYARRAY to be used; this is a
  // hack to allow creating pg_statistic and cloning it during VACUUM FULL.
  CheckAttributeNamesTypes(tupdesc, relkind, allow_system_table_mods ? CHKATYPE_ANYARRAY : 0);
  // This would fail later on anyway, if the relation already exists.  But
  // by catching it here we can emit a nicer error message.
  existing_relid = get_relname_relid(relname, relnamespace);
  if (existing_relid !== InvalidOid) {
    throw ereport(21, $c, 1489, 'heap_create_with_catalog')(errcode(117571716), errmsg("relation \"%s\" already exists", relname));
  }
  // Since we are going to create a rowtype as well, also check for
  // collision with an existing type name.  If there is one and it's an
  // autogenerated array, we can rename it out of the way; otherwise we can
  // at least give a good error message.
  old_type_oid = GetSysCacheOid(TYPENAMENSP, 1, CStringGetDatum(relname), ObjectIdGetDatum(relnamespace), 0, 0);
  if (old_type_oid !== 0) {
    if (!moveArrayTypeName(old_type_oid, relname, relnamespace)) {
      throw ereport(21, $c, 1505, 'heap_create_with_catalog')(errcode(290948), errmsg("type \"%s\" already exists", relname), errhint("A relation has an associated type of the same name, so you must use a name that doesn't conflict with any existing type."));
    }
  }
  // Shared relations must be in pg_global (last-ditch check)
  if (shared_relation && reltablespace !== GLOBALTABLESPACE_OID) {
    throw elog(21, $c, 1517, 'heap_create_with_catalog')("shared relations must be placed in pg_global tablespace");
  }
  // Allocate an OID for the relation, unless we were told what to use.
  //
  // The OID will be the relfilenumber as well, so make sure it doesn't
  // collide with either pg_class OIDs or existing physical files.
  if (relid === 0) {
    // Use binary-upgrade override for pg_class.oid and relfilenumber
    if (IsBinaryUpgrade) {
      // Indexes are not supported here; they use
      // binary_upgrade_next_index_pg_class_oid.
      if (relkind === RELKIND_TOASTVALUE) {
        // There might be no TOAST table, so we have to test for it.
        if (binary_upgrade_next_toast_pg_class_oid !== 0) {
          relid = binary_upgrade_next_toast_pg_class_oid;
          binary_upgrade_next_toast_pg_class_oid = InvalidOid;
          if (binary_upgrade_next_toast_pg_class_relfilenumber === 0) {
            throw ereport(21, $c, 1546, 'heap_create_with_catalog')(errcode(50856066), errmsg("toast relfilenumber value not set when in binary upgrade mode"));
          }
          relfilenumber = binary_upgrade_next_toast_pg_class_relfilenumber;
          binary_upgrade_next_toast_pg_class_relfilenumber = InvalidRelFileNumber;
        }
      } else {
        if (binary_upgrade_next_heap_pg_class_oid === 0) {
          throw ereport(21, $c, 1557, 'heap_create_with_catalog')(errcode(50856066), errmsg("pg_class heap OID value not set when in binary upgrade mode"));
        }
        relid = binary_upgrade_next_heap_pg_class_oid;
        binary_upgrade_next_heap_pg_class_oid = InvalidOid;
        if (relkind === 114 /* 'r' */ || relkind === 105 /* 'i' */ || relkind === 83 /* 'S' */ || relkind === 116 /* 't' */ || relkind === 109 /* 'm' */) {
          if (binary_upgrade_next_heap_pg_class_relfilenumber === 0) {
            throw ereport(21, $c, 1567, 'heap_create_with_catalog')(errcode(50856066), errmsg("relfilenumber value not set when in binary upgrade mode"));
          }
          relfilenumber = binary_upgrade_next_heap_pg_class_relfilenumber;
          binary_upgrade_next_heap_pg_class_relfilenumber = InvalidRelFileNumber;
        }
      }
    }
    if (relid === 0) {
      relid = GetNewRelFileNumber(reltablespace, pg_class_desc, relpersistence);
    }
  }
  // Other sessions' catalog scans can't find this until we commit.  Hence,
  // it doesn't hurt to hold AccessExclusiveLock.  Do it here so callers
  // can't accidentally vary in their lock mode or acquisition timing.
  LockRelationOid(relid, AccessExclusiveLock);
  // Determine the relation's initial permissions.
  if (use_user_acl) {
    switch (relkind) {
      case RELKIND_RELATION:
      case RELKIND_VIEW:
      case RELKIND_MATVIEW:
      case RELKIND_FOREIGN_TABLE:
      case RELKIND_PARTITIONED_TABLE:
        relacl = get_user_default_acl(OBJECT_TABLE, ownerid, relnamespace);
        break;
      case RELKIND_SEQUENCE:
        relacl = get_user_default_acl(OBJECT_SEQUENCE, ownerid, relnamespace);
        break;
      default:
        relacl = null;
        break;
    }
  } else {
    relacl = null;
  }
  // Create the relcache entry (mostly dummy at this point) and the physical
  // disk file.  (If we fail further down, it's the smgr's responsibility to
  // remove the disk file again.)
  //
  // NB: Note that passing create_storage = true is correct even for binary
  // upgrade.  The storage we create here will be replaced later, but we
  // need to have something on disk in the meanwhile.
  new_rel_desc = heap_create(relname, relnamespace, reltablespace, relid, relfilenumber, accessmtd, tupdesc, relkind, relpersistence, shared_relation, mapped_relation, allow_system_table_mods, relfrozenxid, relminmxid, true);
  new_rel_desc.rd_rel.relrewrite = relrewrite;
  // Decide whether to create a pg_type entry for the relation's rowtype.
  // These types are made except where the use of a relation as such is an
  // implementation detail: toast tables, sequences and indexes.
  if (!(relkind === RELKIND_SEQUENCE || relkind === RELKIND_TOASTVALUE || relkind === RELKIND_INDEX || relkind === RELKIND_PARTITIONED_INDEX)) {
    let new_array_oid: Oid = 0;
    let relarrayname: Ptr = null;
    // We'll make an array over the composite type, too.  For largely
    // historical reasons, the array type's OID is assigned first.
    new_array_oid = AssignTypeArrayOid();
    let new_type_addr = new ObjectAddress();
    // Make the pg_type entry for the composite type.  The OID of the
    // composite type can be preselected by the caller, but if reltypeid
    // is InvalidOid, we'll generate a new OID for it.
    //
    // NOTE: we could get a unique-index failure here, in case someone
    // else is creating the same type name in parallel but hadn't
    // committed yet when we checked for a duplicate name above.
    assignAs(ObjectAddress, new_type_addr, AddNewRelationType(relname, relnamespace, relid, relkind, ownerid, reltypeid, new_array_oid));
    new_type_oid = new_type_addr.objectId;
    if (typaddress) {
      assignAs(ObjectAddress, typaddress, new_type_addr);
    }
    // Now create the array type.
    relarrayname = makeArrayTypeName(relname, relnamespace);
    TypeCreate(new_array_oid, relarrayname, relnamespace, InvalidOid, 0, ownerid, -1, TYPTYPE_BASE, TYPCATEGORY_ARRAY, false, DEFAULT_TYPDELIM, F_ARRAY_IN, F_ARRAY_OUT, F_ARRAY_RECV, F_ARRAY_SEND, InvalidOid, InvalidOid, F_ARRAY_TYPANALYZE, F_ARRAY_SUBSCRIPT_HANDLER, new_type_oid, true, InvalidOid, InvalidOid, null, null, false, TYPALIGN_DOUBLE, TYPSTORAGE_EXTENDED, -1, 0, false, InvalidOid);
    // force the type's OID to this
    // Array type name
    // Same namespace as parent
    // Not composite, no relationOid
    // relkind, also N/A here
    // owner's ID
    // Internal size (varlena)
    // Not composite - typelem is
    // type-category (array)
    // array types are never preferred
    // default array delimiter
    // array input proc
    // array output proc
    // array recv (bin) proc
    // array send (bin) proc
    // typmodin procedure - none
    // typmodout procedure - none
    // array analyze procedure
    // array subscript procedure
    // array element type - the rowtype
    // yes, this is an array type
    // this has no array type
    // domain base type - irrelevant
    // default value - none
    // default binary representation
    // passed by reference
    // alignment - must be the largest!
    // fully TOASTable
    // typmod
    // array dimensions for typBaseType
    // Type NOT NULL
    // rowtypes never have a collation
    pfree(relarrayname);
  } else {
    // Caller should not be expecting a type to be created.
    new_type_oid = InvalidOid;
  }
  // now create an entry in pg_class for the relation.
  //
  // NOTE: we could get a unique-index failure here, in case someone else is
  // creating the same relation name in parallel but hadn't committed yet
  // when we checked for a duplicate name above.
  AddNewRelationTuple(pg_class_desc, new_rel_desc, relid, new_type_oid, reloftypeid, ownerid, relkind, relfrozenxid[0], relminmxid[0], relacl ?? 0, reloptions);
  // If the relation has versioned attributes, determine that version.
  // During binary upgrade the versions have to come from the old cluster,
  // so pg_dump supplies them per attribute ahead of the CREATE; stamp them
  // into the descriptor instead.
  if (HasVersionedAttributes(new_rel_desc)) {
    if (IsBinaryUpgrade) {
      SetBinaryUpgradeAttributeVersions(new_rel_desc.rd_att, relname);
    } else {
      attversion = GetNextAttributeVersion();
    }
  }
  // now add tuples to pg_attribute for the attributes in our new relation.
  AddNewAttributeTuples(relid, new_rel_desc.rd_att, relkind, attversion);
  // Make a dependency link to force the relation to be deleted if its
  // namespace is.  Also make a dependency link to its owner, as well as
  // dependencies for any roles mentioned in the default ACL.
  //
  // For composite types, these dependencies are tracked for the pg_type
  // entry, so we needn't record them here.  Likewise, TOAST tables don't
  // need a namespace dependency (they live in a pinned namespace) nor an
  // owner dependency (they depend indirectly through the parent table), nor
  // should they have any ACL entries.  The same applies for extension
  // dependencies.
  //
  // Also, skip this in bootstrap mode, since we don't make dependencies
  // while bootstrapping.
  if (relkind !== RELKIND_COMPOSITE_TYPE && relkind !== RELKIND_TOASTVALUE && Mode !== BootstrapProcessing) {
    let addrs: ObjectAddresses = null;
    const myself = new ObjectAddress();
    myself.classId = 1259;
    myself.objectId = relid;
    myself.objectSubId = 0;
    recordDependencyOnOwner(RelationRelationId, relid, ownerid);
    recordDependencyOnNewAcl(RelationRelationId, relid, 0, ownerid, relacl);
    recordDependencyOnCurrentExtension(myself, false);
    addrs = new_object_addresses();
    const referenced = new ObjectAddress();
    referenced.classId = 2615;
    referenced.objectId = relnamespace;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
    if (reloftypeid) {
      referenced.classId = 1247;
      referenced.objectId = reloftypeid;
      referenced.objectSubId = 0;
      add_exact_object_address(referenced, addrs);
    }
    // Make a dependency link to force the relation to be deleted if its
    // access method is.
    //
    // No need to add an explicit dependency for the toast table, as the
    // main table depends on it.  Partitioned tables may not have an
    // access method set.
    if ((relkind === 114 /* 'r' */ || relkind === 116 /* 't' */ || relkind === 109 /* 'm' */) && relkind !== RELKIND_TOASTVALUE || relkind === RELKIND_PARTITIONED_TABLE && accessmtd !== 0) {
      referenced.classId = 2601;
      referenced.objectId = accessmtd;
      referenced.objectSubId = 0;
      add_exact_object_address(referenced, addrs);
    }
    record_object_address_dependencies(myself, addrs, DEPENDENCY_NORMAL);
    free_object_addresses(addrs);
  }
  // Post creation hook for new relation
  if (object_access_hook) {
    RunObjectPostCreateHook(1259, relid, 0, is_internal);
  }
  // Store any supplied CHECK constraints and defaults.
  //
  // NB: this may do a CommandCounterIncrement and rebuild the relcache
  // entry, so the relation must be valid and self-consistent at this point.
  // In particular, there are not yet constraints and defaults anywhere.
  StoreConstraints(new_rel_desc, cooked_constraints, is_internal);
  // If there's a special on-commit action, remember it
  if (oncommit !== ONCOMMIT_NOOP) {
    register_on_commit_action(relid, oncommit);
  }
  // ok, the relation has been cataloged, so close our relations and return
  // the OID of the newly created relation.
  table_close(new_rel_desc, NoLock); // do not unlock till end of xact
  table_close(pg_class_desc, RowExclusiveLock);
  return relid;
}

/**
 *   RelationRemoveInheritance
 *
 * Formerly, this routine checked for child relations and aborted the
 * deletion if any were found.  Now we rely on the dependency mechanism
 * to check for or delete child relations.  By the time we get here,
 * there are no children and we need only remove any pg_inherits rows
 * linking this relation to its parent(s).
 */
export function RelationRemoveInheritance(relid: Oid): void {
  let catalogRelation: RelationData = null;
  let scan: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  catalogRelation = table_open(InheritsRelationId, RowExclusiveLock);
  const key = new ScanKeyData();
  ScanKeyInit(key, Anum_pg_inherits_inhrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relid));
  scan = systable_beginscan(catalogRelation, InheritsRelidSeqnoIndexId, true, null, 1, key);
  while ((tuple = systable_getnext(scan)) !== null) {
    CatalogTupleDelete(catalogRelation, tuple.t_self);
  }
  systable_endscan(scan);
  table_close(catalogRelation, RowExclusiveLock);
}

/**
 *   DeleteRelationTuple
 *
 * Remove pg_class row for the given relid.
 *
 * Note: this is shared by relation deletion and index deletion.  It's
 * not intended for use anyplace else.
 */
export function DeleteRelationTuple(relid: Oid): void {
  let pg_class_desc: RelationData = null;
  let tup: HeapTupleData = null;
  // Grab an appropriate lock on the pg_class relation
  pg_class_desc = table_open(RelationRelationId, RowExclusiveLock);
  tup = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tup === null) {
    throw elog(21, $c, 1912, 'DeleteRelationTuple')("cache lookup failed for relation %u", relid);
  }
  // delete the relation tuple from pg_class, and finish up
  CatalogTupleDelete(pg_class_desc, tup.t_self);
  ReleaseSysCache(tup);
  table_close(pg_class_desc, RowExclusiveLock);
}

/**
 *   DeleteAttributeTuples
 *
 * Remove pg_attribute rows for the given relid.
 *
 * Note: this is shared by relation deletion and index deletion.  It's
 * not intended for use anyplace else.
 */
export function DeleteAttributeTuples(relid: Oid): void {
  let attrel: RelationData = null;
  let scan: SysScanDescData = null;
  let atttup: HeapTupleData = null;
  // Grab an appropriate lock on the pg_attribute relation
  attrel = table_open(AttributeRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 1);
  // Use the index to scan only attributes of the target relation
  ScanKeyInit(key[0], Anum_pg_attribute_attrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relid));
  scan = systable_beginscan(attrel, AttributeRelidNumIndexId, true, null, 1, firstOf(key));
  // Delete all the matching tuples
  while ((atttup = systable_getnext(scan)) !== null) {
    CatalogTupleDelete(attrel, atttup.t_self);
  }
  // Clean up after the scan
  systable_endscan(scan);
  table_close(attrel, RowExclusiveLock);
}

/**
 *   DeleteSystemAttributeTuples
 *
 * Remove pg_attribute rows for system columns of the given relid.
 *
 * Note: this is only used when converting a table to a view.  Views don't
 * have system columns, so we should remove them from pg_attribute.
 */
export function DeleteSystemAttributeTuples(relid: Oid): void {
  let attrel: RelationData = null;
  let scan: SysScanDescData = null;
  let atttup: HeapTupleData = null;
  // Grab an appropriate lock on the pg_attribute relation
  attrel = table_open(AttributeRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 2);
  // Use the index to scan only system attributes of the target relation
  ScanKeyInit(key[0], Anum_pg_attribute_attrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relid));
  ScanKeyInit(key[1], Anum_pg_attribute_attnum, BTLessEqualStrategyNumber, F_INT2LE, Int16GetDatum(0));
  scan = systable_beginscan(attrel, AttributeRelidNumIndexId, true, null, 2, firstOf(key));
  // Delete all the matching tuples
  while ((atttup = systable_getnext(scan)) !== null) {
    CatalogTupleDelete(attrel, atttup.t_self);
  }
  // Clean up after the scan
  systable_endscan(scan);
  table_close(attrel, RowExclusiveLock);
}

/**
 *   RemoveAttributeById
 *
 * This is the guts of ALTER TABLE DROP COLUMN: actually mark the attribute
 * deleted in pg_attribute.  We also remove pg_statistic entries for it.
 * (Everything else needed, such as getting rid of any pg_attrdef entry,
 * is handled by dependency.c.)
 */
export function RemoveAttributeById(relid: Oid, attnum: AttrNumber): void {
  let rel: RelationData = null;
  let attr_rel: RelationData = null;
  let tuple: HeapTupleData = null;
  let attStruct: FormData_pg_attribute = null;
  // Grab an exclusive lock on the target table, which we will NOT release
  // until end of transaction.  (In the simple case where we are directly
  // dropping this column, ATExecDropColumn already did this ... but when
  // cascading from a drop of some other object, we may not have any lock.)
  rel = relation_open(relid, AccessExclusiveLock);
  attr_rel = table_open(AttributeRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopy(ATTNUM, ObjectIdGetDatum(relid), Int16GetDatum(attnum), 0, 0);
  if (tuple === null) { // shouldn't happen
    throw elog(21, $c, 2034, 'RemoveAttributeById')("cache lookup failed for attribute %d of relation %u", attnum, relid);
  }
  attStruct = FormData_pg_attribute.of(GETSTRUCT(tuple));
  // Mark the attribute as dropped
  attStruct.attisdropped = true;
  // Set the type OID to invalid.  A dropped attribute's type link cannot be
  // relied on (once the attribute is dropped, the type might be too).
  // Fortunately we do not need the type row --- the only really essential
  // information is the type's typlen and typalign, which are preserved in
  // the attribute's attlen and attalign.  We set atttypid to zero here as a
  // means of catching code that incorrectly expects it to be valid.
  attStruct.atttypid = InvalidOid;
  // Remove any not-null constraint the column may have
  attStruct.attnotnull = false;
  // Unset this so no one tries to look up the generation expression
  attStruct.attgenerated = 0 /* \x0 */;
  const newattname = newBytes(64);
  // Change the column name to something that isn't likely to conflict
  pg_snprintf(newattname, 64, "........pg.dropped.%d........", attnum);
  namestrcpy(attStruct.attname, newattname);
  // Clear the missing value
  attStruct.atthasmissing = false;
  const nullsAtt = padArray(newArray(25, false), [false]);
  nullsAtt[Anum_pg_attribute_attmissingval - 1] = true;
  const replacesAtt = padArray(newArray(25, false), [false]);
  replacesAtt[Anum_pg_attribute_attmissingval - 1] = true;
  // Clear the other nullable fields.  This saves some space in pg_attribute
  // and removes no longer useful information.
  nullsAtt[Anum_pg_attribute_attstattarget - 1] = true;
  replacesAtt[Anum_pg_attribute_attstattarget - 1] = true;
  nullsAtt[Anum_pg_attribute_attacl - 1] = true;
  replacesAtt[Anum_pg_attribute_attacl - 1] = true;
  const valuesAtt = padArray(newArray<Datum>(25, 0), [0]);
  {
    // Clear attoptions, but leave the per-attribute version in place: a
    // dropped column still occupies its slot (attlen/attalign are kept) and
    // still participates in the deform-time version check, so losing its
    // version would spuriously invalidate older datum tuples that contain the
    // column.
    const optisnull = [false];
    let optdatum: Datum = 0;
    let version: XLogRecPtr = 0;
    optdatum = SysCacheGetAttr(ATTNUM, tuple, Anum_pg_attribute_attoptions, optisnull);
    version = attoptions_get_version(optdatum, optisnull[0]);
    if (version === 0) {
      nullsAtt[Anum_pg_attribute_attoptions - 1] = true;
    } else {
      valuesAtt[Anum_pg_attribute_attoptions - 1] = attoptions_set_version(0, true, version);
    }
    replacesAtt[Anum_pg_attribute_attoptions - 1] = true;
  }
  nullsAtt[Anum_pg_attribute_attfdwoptions - 1] = true;
  replacesAtt[Anum_pg_attribute_attfdwoptions - 1] = true;
  tuple = heap_modify_tuple(tuple, attr_rel.rd_att, valuesAtt, nullsAtt, replacesAtt);
  CatalogTupleUpdate(attr_rel, tuple.t_self, tuple);
  // Because updating the pg_attribute row will trigger a relcache flush for
  // the target relation, we need not do anything else to notify other
  // backends of the change.
  table_close(attr_rel, RowExclusiveLock);
  RemoveStatistics(relid, attnum);
  relation_close(rel, NoLock);
}

/**
 * heap_drop_with_catalog  - removes specified relation from catalogs
 *
 * Note that this routine is not responsible for dropping objects that are
 * linked to the pg_class entry via dependencies (for example, indexes and
 * constraints).  Those are deleted by the dependency-tracing logic in
 * dependency.c before control gets here.  In general, therefore, this routine
 * should never be called directly; go through performDeletion() instead.
 */
export function heap_drop_with_catalog(relid: Oid): void {
  let rel: RelationData = null;
  let tuple: HeapTupleData = null;
  let parentOid: Oid = InvalidOid;
  let defaultPartOid: Oid = InvalidOid;
  // To drop a partition safely, we must grab exclusive lock on its parent,
  // because another backend might be about to execute a query on the parent
  // table.  If it relies on previously cached partition descriptor, then it
  // could attempt to access the just-dropped relation as its partition. We
  // must therefore take a table lock strong enough to prevent all queries
  // on the table from proceeding until we commit and send out a
  // shared-cache-inval notice that will make them update their partition
  // descriptors.
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tuple === null) {
    throw elog(21, $c, 2152, 'heap_drop_with_catalog')("cache lookup failed for relation %u", relid);
  }
  if (FormData_pg_class.of(GETSTRUCT(tuple)).relispartition) {
    // We have to lock the parent if the partition is being detached,
    // because it's possible that some query still has a partition
    // descriptor that includes this partition.
    parentOid = get_partition_parent(relid, true);
    LockRelationOid(parentOid, AccessExclusiveLock);
    // If this is not the default partition, dropping it will change the
    // default partition's partition constraint, so we must lock it.
    defaultPartOid = get_default_partition_oid(parentOid);
    if (defaultPartOid !== 0 && relid !== defaultPartOid) {
      LockRelationOid(defaultPartOid, AccessExclusiveLock);
    }
  }
  ReleaseSysCache(tuple);
  // Open and lock the relation.
  rel = relation_open(relid, AccessExclusiveLock);
  // There can no longer be anyone *else* touching the relation, but we
  // might still have open queries or cursors, or pending trigger events, in
  // our own session.
  CheckTableNotInUse(rel, $("DROP TABLE"));
  // This effectively deletes all rows in the table, and may be done in a
  // serializable transaction.  In that case we must record a rw-conflict in
  // to this transaction from each transaction holding a predicate lock on
  // the table.
  CheckTableForSerializableConflictIn(rel);
  // Delete pg_foreign_table tuple first.
  if (rel.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
    let ftrel: RelationData = null;
    let fttuple: HeapTupleData = null;
    ftrel = table_open(ForeignTableRelationId, RowExclusiveLock);
    fttuple = SearchSysCache1(FOREIGNTABLEREL, ObjectIdGetDatum(relid));
    if (fttuple === null) {
      throw elog(21, $c, 2206, 'heap_drop_with_catalog')("cache lookup failed for foreign table %u", relid);
    }
    CatalogTupleDelete(ftrel, fttuple.t_self);
    ReleaseSysCache(fttuple);
    table_close(ftrel, RowExclusiveLock);
  }
  // If a partitioned table, delete the pg_partitioned_table tuple.
  if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    RemovePartitionKeyByRelId(relid);
  }
  // If the relation being dropped is the default partition itself,
  // invalidate its entry in pg_partitioned_table.
  if (relid === defaultPartOid) {
    update_default_partition_oid(parentOid, InvalidOid);
  }
  // Schedule unlinking of the relation's physical files at commit.
  if (rel.rd_rel.relkind === 114 /* 'r' */ || rel.rd_rel.relkind === 105 /* 'i' */ || rel.rd_rel.relkind === 83 /* 'S' */ || rel.rd_rel.relkind === 116 /* 't' */ || rel.rd_rel.relkind === 109 /* 'm' */) {
    RelationDropStorage(rel);
  }
  // ensure that stats are dropped if transaction commits
  pgstat_drop_relation(rel);
  // Close relcache entry, but *keep* AccessExclusiveLock on the relation
  // until transaction commit.  This ensures no one else will try to do
  // something with the doomed relation.
  relation_close(rel, NoLock);
  // Remove any associated relation synchronization states.
  RemoveSubscriptionRel(InvalidOid, relid);
  // Forget any ON COMMIT action for the rel
  remove_on_commit_action(relid);
  // Flush the relation from the relcache.  We want to do this before
  // starting to remove catalog entries, just to be certain that no relcache
  // entry rebuild will happen partway through.  (That should not really
  // matter, since we don't do CommandCounterIncrement here, but let's be
  // safe.)
  RelationForgetRelation(relid);
  // remove inheritance information
  RelationRemoveInheritance(relid);
  // delete statistics
  RemoveStatistics(relid, 0);
  // delete attribute tuples
  DeleteAttributeTuples(relid);
  // delete relation tuple
  DeleteRelationTuple(relid);
  if (parentOid !== 0) {
    // If this is not the default partition, the partition constraint of
    // the default partition has changed to include the portion of the key
    // space previously covered by the dropped partition.
    if (defaultPartOid !== 0 && relid !== defaultPartOid) {
      CacheInvalidateRelcacheByRelid(defaultPartOid);
    }
    // Invalidate the parent's relcache so that the partition is no longer
    // included in its partition descriptor.
    CacheInvalidateRelcacheByRelid(parentOid);
    // keep the lock
  }
}

/**
 * RelationClearMissing
 *
 * Set atthasmissing and attmissingval to false/null for all attributes
 * where they are currently set. This can be safely and usefully done if
 * the table is rewritten (e.g. by VACUUM FULL or CLUSTER) where we know there
 * are no rows left with less than a full complement of attributes.
 *
 * The caller must have an AccessExclusive lock on the relation.
 */
export function RelationClearMissing(rel: RelationData): void {
  let attr_rel: RelationData = null;
  const relid: Oid = rel.rd_id;
  const natts: number = rel.rd_rel.relnatts;
  let attnum: number = 0;
  let attrtuple: FormData_pg_attribute = null;
  let tuple: HeapTupleData = null;
  let newtuple: HeapTupleData = null;
  const repl_val = newArray<Datum>(25, 0);
  fillAs(repl_val, "datum", 0, 200);
  const repl_null = newArray(25, false);
  fillAs(repl_null, "bool", 0, 25);
  const repl_repl = newArray(25, false);
  fillAs(repl_repl, "bool", 0, 25);
  repl_val[Anum_pg_attribute_atthasmissing - 1] = BoolGetDatum(false);
  repl_null[Anum_pg_attribute_attmissingval - 1] = true;
  repl_repl[Anum_pg_attribute_atthasmissing - 1] = true;
  repl_repl[Anum_pg_attribute_attmissingval - 1] = true;
  // Get a lock on pg_attribute
  attr_rel = table_open(AttributeRelationId, RowExclusiveLock);
  // process each non-system attribute, including any dropped columns
  for (attnum = 1; attnum <= natts; attnum++) {
    tuple = SearchSysCache2(ATTNUM, ObjectIdGetDatum(relid), Int16GetDatum(toInt16(attnum)));
    if (tuple === null) { // shouldn't happen
      throw elog(21, $c, 2347, 'RelationClearMissing')("cache lookup failed for attribute %d of relation %u", attnum, relid);
    }
    attrtuple = FormData_pg_attribute.of(GETSTRUCT(tuple));
    // ignore any where atthasmissing is not true
    if (attrtuple.atthasmissing) {
      newtuple = heap_modify_tuple(tuple, attr_rel.rd_att, repl_val, repl_null, repl_repl);
      CatalogTupleUpdate(attr_rel, newtuple.t_self, newtuple);
      heap_freetuple(newtuple);
    }
    ReleaseSysCache(tuple);
  }
  // Our update of the pg_attribute rows will force a relcache rebuild, so
  // there's nothing else to do here.
  table_close(attr_rel, RowExclusiveLock);
}

/**
 * StoreAttrMissingVal
 *
 * Set the missing value of a single attribute.
 */
export function StoreAttrMissingVal(rel: RelationData, attnum: AttrNumber, missingval_in: Datum): void {
  const missingval = [missingval_in];
  let attrrel: RelationData = null;
  let attStruct: FormData_pg_attribute = null;
  let atttup: HeapTupleData = null;
  let newtup: HeapTupleData = null;
  // This is only supported for plain tables
  // Fetch the pg_attribute row
  attrrel = table_open(AttributeRelationId, RowExclusiveLock);
  atttup = SearchSysCache2(ATTNUM, ObjectIdGetDatum(rel.rd_id), Int16GetDatum(attnum));
  if (atttup === null) { // shouldn't happen
    throw elog(21, $c, 2399, 'StoreAttrMissingVal')("cache lookup failed for attribute %d of relation %u", attnum, rel.rd_id);
  }
  attStruct = FormData_pg_attribute.of(GETSTRUCT(atttup));
  // Make a one-element array containing the value
  missingval[0] = construct_array(missingval, 1, attStruct.atttypid, attStruct.attlen, attStruct.attbyval, attStruct.attalign) ?? 0;
  const valuesAtt = padArray(newArray<Datum>(25, 0), [0]);
  // Update the pg_attribute row
  valuesAtt[Anum_pg_attribute_atthasmissing - 1] = BoolGetDatum(true);
  const replacesAtt = padArray(newArray(25, false), [false]);
  replacesAtt[Anum_pg_attribute_atthasmissing - 1] = true;
  valuesAtt[Anum_pg_attribute_attmissingval - 1] = missingval[0];
  replacesAtt[Anum_pg_attribute_attmissingval - 1] = true;
  const nullsAtt = padArray(newArray(25, false), [false]);
  newtup = heap_modify_tuple(atttup, attrrel.rd_att, valuesAtt, nullsAtt, replacesAtt);
  CatalogTupleUpdate(attrrel, newtup.t_self, newtup);
  // clean up
  ReleaseSysCache(atttup);
  table_close(attrrel, RowExclusiveLock);
}

/**
 * SetAttrMissing
 *
 * Set the missing value of a single attribute. This should only be used by
 * binary upgrade. Takes an AccessExclusive lock on the relation owning the
 * attribute.
 */
export function SetAttrMissing(relid: Oid, attname: Ptr, value: Ptr): void {
  let missingval: Datum = 0;
  let attStruct: FormData_pg_attribute = null;
  let attrrel: RelationData = null;
  let tablerel: RelationData = null;
  let atttup: HeapTupleData = null;
  let newtup: HeapTupleData = null;
  // lock the table the attribute belongs to
  tablerel = table_open(relid, AccessExclusiveLock);
  // Don't do anything unless it's a plain table
  if (tablerel.rd_rel.relkind !== RELKIND_RELATION) {
    table_close(tablerel, AccessExclusiveLock);
    return;
  }
  // Lock the attribute row and get the data
  attrrel = table_open(AttributeRelationId, RowExclusiveLock);
  atttup = SearchSysCacheAttName(relid, attname);
  if (atttup === null) {
    throw elog(21, $c, 2461, 'SetAttrMissing')("cache lookup failed for attribute %s of relation %u", attname, relid);
  }
  attStruct = FormData_pg_attribute.of(GETSTRUCT(atttup));
  // get an array value from the value string
  missingval = OidFunctionCall3Coll(750, 0, CStringGetDatum(value), ObjectIdGetDatum(attStruct.atttypid), Int32GetDatum(attStruct.atttypmod));
  const valuesAtt = padArray(newArray<Datum>(25, 0), [0]);
  // update the tuple - set atthasmissing and attmissingval
  valuesAtt[Anum_pg_attribute_atthasmissing - 1] = BoolGetDatum(true);
  const replacesAtt = padArray(newArray(25, false), [false]);
  replacesAtt[Anum_pg_attribute_atthasmissing - 1] = true;
  valuesAtt[Anum_pg_attribute_attmissingval - 1] = missingval;
  replacesAtt[Anum_pg_attribute_attmissingval - 1] = true;
  const nullsAtt = padArray(newArray(25, false), [false]);
  newtup = heap_modify_tuple(atttup, attrrel.rd_att, valuesAtt, nullsAtt, replacesAtt);
  CatalogTupleUpdate(attrrel, newtup.t_self, newtup);
  // clean up
  ReleaseSysCache(atttup);
  table_close(attrrel, RowExclusiveLock);
  table_close(tablerel, AccessExclusiveLock);
}

/**
 * Store a check-constraint expression for the given relation.
 *
 * Caller is responsible for updating the count of constraints
 * in the pg_class entry for the relation.
 *
 * The OID of the new constraint is returned.
 *
 * NB: Caller is responsible for ensuring the user has USAGE on all types expr
 * depends on.
 */
export function StoreRelCheck(rel: RelationData, ccname: Ptr, expr: Node, is_enforced: boolean, is_validated: boolean, is_local: boolean, inhcount: number, is_no_inherit: boolean, is_internal: boolean): Oid {
  let ccbin: Ptr = null;
  let varList: List = null;
  let keycount: number = 0;
  let attNos: Arr<number> = null;
  let constrOid: Oid = 0;
  // Flatten expression to string form for storage.
  ccbin = nodeToString(expr);
  // Find columns of rel that are used in expr
  //
  // NB: pull_var_clause is okay here only because we don't allow subselects
  // in check constraints; it would fail to examine the contents of
  // subselects.
  varList = pull_var_clause(expr, 0);
  keycount = list_length(varList);
  if (keycount > 0) {
    let vl: ListCell = null;
    let i: number = 0;
    attNos = numbers(Int16Array, keycount);
    for (let vl__state = { l: varList, i: 0 } as ForEachState; vl__state.l !== null && vl__state.i < vl__state.l.length ? (vl = ListCell.at(vl__state.l.elements, vl__state.i), 1) : (vl = null, 0); vl__state.i++) {
      const var_: Var = vl.ptr_value;
      let j: number = 0;
      for (j = 0; j < i; j++) {
        if (attNos[j] === var_.varattno) {
          break;
        }
      }
      if (j === i) {
        attNos[i++] = var_.varattno;
      }
    }
    keycount = i;
  } else {
    attNos = null;
  }
  // Partitioned tables do not contain any rows themselves, so a NO INHERIT
  // constraint makes no sense.
  if (is_no_inherit && rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    throw ereport(21, $c, 2552, 'StoreRelCheck')(errcode(101056644), errmsg("cannot add NO INHERIT constraint to partitioned table \"%s\"", rel.rd_rel.relname.data));
  }
  // Create the Check Constraint
  constrOid = CreateConstraintEntry(ccname, rel.rd_rel.relnamespace, CONSTRAINT_CHECK, false, false, is_enforced, is_validated, InvalidOid, rel.rd_id, attNos, keycount, keycount, InvalidOid, InvalidOid, InvalidOid, null, null, null, null, 0, 32 /* ' ' */, 32 /* ' ' */, null, 0, 32 /* ' ' */, null, expr, ccbin, is_local, inhcount, is_no_inherit, false, is_internal);
  // Constraint Name
  // namespace
  // Constraint Type
  // Is Deferrable
  // Is Deferred
  // Is Enforced
  // no parent constraint
  // relation
  // attrs in the constraint
  // # key attrs in the constraint
  // # total attrs in the constraint
  // not a domain constraint
  // no associated index
  // Foreign key fields
  // not an exclusion constraint
  // Tree form of check constraint
  // Binary form of check constraint
  // conislocal
  // coninhcount
  // connoinherit
  // conperiod
  // internally constructed?
  pfree(ccbin);
  return constrOid;
}

/**
 * Store a not-null constraint for the given relation
 *
 * The OID of the new constraint is returned.
 */
export function StoreRelNotNull(rel: RelationData, nnname: Ptr, attnum_in: AttrNumber, is_validated: boolean, is_local: boolean, inhcount: number, is_no_inherit: boolean): Oid {
  const attnum = [attnum_in];
  let constrOid: Oid = 0;
  // Partitioned tables do not contain any rows themselves, so a NO INHERIT
  // constraint makes no sense.
  if (is_no_inherit && rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    throw ereport(21, $c, 2620, 'StoreRelNotNull')(errcode(1088), errmsg("not-null constraints on partitioned tables cannot be NO INHERIT"));
  }
  constrOid = CreateConstraintEntry(nnname, rel.rd_rel.relnamespace, CONSTRAINT_NOTNULL, false, false, true, is_validated, InvalidOid, rel.rd_id, attnum, 1, 1, InvalidOid, InvalidOid, InvalidOid, null, null, null, null, 0, 32 /* ' ' */, 32 /* ' ' */, null, 0, 32 /* ' ' */, null, null, null, is_local, toInt16(inhcount), is_no_inherit, false, false);
  // Is Enforced
  // not a domain constraint
  // no associated index
  // Foreign key fields
  // not an exclusion constraint
  return constrOid;
}

/**
 * Store defaults and CHECK constraints (passed as a list of CookedConstraint).
 *
 * Each CookedConstraint struct is modified to store the new catalog tuple OID.
 *
 * NOTE: only pre-cooked expressions will be passed this way, which is to
 * say expressions inherited from an existing relation.  Newly parsed
 * expressions can be added later, by direct calls to StoreAttrDefault
 * and StoreRelCheck (see AddRelationNewConstraints()).
 */
export function StoreConstraints(rel: RelationData, cooked_constraints: List, is_internal: boolean): void {
  let $n: number;
  let numchecks: number = 0;
  let lc: ListCell = null;
  if (cooked_constraints === null) {
    return; // nothing to do
  }
  // Deparsing of constraint expressions will fail unless the just-created
  // pg_attribute tuples for this relation are made visible.  So, bump the
  // command counter.  CAUTION: this will cause a relcache entry rebuild.
  CommandCounterIncrement();
  for (let lc__state = { l: cooked_constraints, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const con: CookedConstraint = lc.ptr_value;
    switch (con.contype) {
      case CONSTR_DEFAULT:
        con.conoid = StoreAttrDefault(rel, con.attnum, con.expr, is_internal);
        break;
      case CONSTR_CHECK:
        if (($n = numchecks + 1) !== (numchecks = toInt16($n))) {
          throw ereport(21, $c, 2699, 'StoreConstraints')(errcode(261), errmsg("too many check constraints on relation \"%s\"", rel.rd_rel.relname.data));
        }
        con.conoid = StoreRelCheck(rel, con.name, con.expr, con.is_enforced, !con.skip_validation, con.is_local, con.inhcount, con.is_no_inherit, is_internal);
        break;
      default:
        throw elog(21, $c, 2713, 'StoreConstraints')("unrecognized constraint type: %d", con.contype | 0);
    }
  }
  if (numchecks > 0) {
    SetRelationNumChecks(rel, numchecks);
  }
}

/**
 * AddRelationNewConstraints
 *
 * Add new column default expressions and/or constraint check expressions
 * to an existing relation.  This is defined to do both for efficiency in
 * DefineRelation, but of course you can do just one or the other by passing
 * empty lists.
 *
 * rel: relation to be modified
 * newColDefaults: list of RawColumnDefault structures
 * newConstraints: list of Constraint nodes
 * allow_merge: true if check constraints may be merged with existing ones
 * is_local: true if definition is local, false if it's inherited
 * is_internal: true if result of some internal process, not a user request
 * queryString: used during expression transformation of default values and
 *   cooked CHECK constraints
 *
 * All entries in newColDefaults will be processed.  Entries in newConstraints
 * will be processed only if they are CONSTR_CHECK or CONSTR_NOTNULL types.
 *
 * Returns a list of CookedConstraint nodes that shows the cooked form of
 * the default and constraint expressions added to the relation.
 *
 * NB: caller should have opened rel with some self-conflicting lock mode,
 * and should hold that lock till end of transaction; for normal cases that'll
 * be AccessExclusiveLock, but if caller knows that the constraint is already
 * enforced by some other means, it can be ShareUpdateExclusiveLock.  Also, we
 * assume the caller has done a CommandCounterIncrement if necessary to make
 * the relation's catalog tuples visible.
 */
export function AddRelationNewConstraints(rel: RelationData, newColDefaults: List, newConstraints: List, allow_merge: boolean, is_local: boolean, is_internal: boolean, queryString: Ptr): List {
  let $n: number;
  let cookedConstraints: List = null;
  let tupleDesc: TupleDescData = null;
  let oldconstr: TupleConstr = null;
  let numoldchecks: number = 0;
  let pstate: ParseState = null;
  let nsitem: ParseNamespaceItem = null;
  let numchecks: number = 0;
  let checknames: List = null;
  let nnnames: List = null;
  let expr: Node = null;
  let cooked: CookedConstraint = null;
  // Get info about existing constraints.
  tupleDesc = rel.rd_att;
  oldconstr = tupleDesc.constr;
  if (oldconstr) {
    numoldchecks = oldconstr.num_check;
  } else {
    numoldchecks = 0;
  }
  // Create a dummy ParseState and insert the target relation as its sole
  // rangetable entry.  We need a ParseState for transformExpr.
  pstate = make_parsestate(null);
  pstate.p_sourcetext = queryString;
  nsitem = addRangeTableEntryForRelation(pstate, rel, AccessShareLock, null, false, true);
  addNSItemToQuery(pstate, nsitem, true, true, true);
  // Process column default expressions.
  {
    let colDef: RawColumnDefault = null;
    let colDef__outerloop: RawColumnDefault = intPtr(1);
    for (; colDef__outerloop; colDef__outerloop = null) {
      for (let colDef__state = { l: newColDefaults, i: 0 } as ForEachState; colDef__state.l !== null && colDef__state.i < colDef__state.l.length && (colDef = ListCell.at(colDef__state.l.elements, colDef__state.i).ptr_value, true); colDef__state.i++) {
        const atp: FormData_pg_attribute = TupleDescAttr(rel.rd_att, colDef.attnum - 1);
        let defOid: Oid = 0;
        expr = cookDefault(pstate, colDef.raw_default, atp.atttypid, atp.atttypmod, atp.attname.data, atp.attgenerated);
        // If the expression is just a NULL constant, we do not bother to make
        // an explicit pg_attrdef entry, since the default behavior is
        // equivalent.  This applies to column defaults, but not for
        // generation expressions.
        //
        // Note a nonobvious property of this test: if the column is of a
        // domain type, what we'll get is not a bare null Const but a
        // CoerceToDomain expr, so we will not discard the default.  This is
        // critical because the column default needs to be retained to
        // override any default that the domain might have.
        if (expr === null || colDef.generated === 0 && expr.type === T_Const && (expr as any as Const).constisnull) {
          continue;
        }
        // The below call to StoreAttrDefault() adds the dependencies on
        // types.  We are responsible for checking USAGE.
        if (!is_internal) {
          CheckUsageOnTypesInSingleRelExpr(expr, rel.rd_id, GetUserId());
        }
        defOid = StoreAttrDefault(rel, colDef.attnum, expr, is_internal);
        cooked = new CookedConstraint();
        cooked.contype = CONSTR_DEFAULT;
        cooked.conoid = defOid;
        cooked.name = null;
        cooked.attnum = colDef.attnum;
        cooked.expr = expr;
        cooked.is_enforced = true;
        cooked.skip_validation = false;
        cooked.is_local = is_local;
        cooked.inhcount = toInt16(is_local ? 0 : 1);
        cooked.is_no_inherit = false;
        cookedConstraints = lappend(cookedConstraints, cooked);
      }
    }
  }
  // Process constraint expressions.
  numchecks = toInt16(numoldchecks);
  checknames = null;
  nnnames = null;
  {
    let cdef: Constraint = null;
    let cdef__outerloop: Constraint = intPtr(1);
    for (; cdef__outerloop; cdef__outerloop = null) {
      for (let cdef__state = { l: newConstraints, i: 0 } as ForEachState; cdef__state.l !== null && cdef__state.i < cdef__state.l.length && (cdef = ListCell.at(cdef__state.l.elements, cdef__state.i).ptr_value, true); cdef__state.i++) {
        let constrOid: Oid = 0;
        if (cdef.contype === CONSTR_CHECK) {
          let ccname: Ptr = null;
          if (cdef.raw_expr !== null) {
            // Transform raw parsetree to executable expression, and
            // verify it's valid as a CHECK constraint.
            expr = cookConstraint(pstate, cdef.raw_expr, rel.rd_rel.relname.data);
            // The below call to StoreRelCheck() calls
            // CreateConstraintEntry(), which adds the dependencies on
            // types.  We are responsible for checking USAGE.
            if (!is_internal) {
              CheckUsageOnTypesInSingleRelExpr(expr, rel.rd_id, GetUserId());
            }
          } else {
            // Here, we assume the parser will only pass us valid CHECK
            // expressions, so we do no particular checking.
            expr = stringToNode(cdef.cooked_expr);
          }
          // Check name uniqueness, or generate a name if none was given.
          if (cdef.conname !== null) {
            ccname = cdef.conname;
            // Check against other new constraints
            // Needed because we don't do CommandCounterIncrement in loop
            {
              let chkname: Ptr = null;
              let chkname__outerloop: Ptr = intPtr(1);
              for (; chkname__outerloop; chkname__outerloop = null) {
                for (let chkname__state = { l: checknames, i: 0 } as ForEachState; chkname__state.l !== null && chkname__state.i < chkname__state.l.length && (chkname = ListCell.at(chkname__state.l.elements, chkname__state.i).ptr_value, true); chkname__state.i++) {
                  if (strcmp(chkname, ccname) === 0) {
                    throw ereport(21, $c, 2906, 'AddRelationNewConstraints')(errcode(290948), errmsg("check constraint \"%s\" already exists", ccname));
                  }
                }
              }
            }
            // save name for future checks
            checknames = lappend(checknames, ccname);
            // Check against pre-existing constraints.  If we are allowed
            // to merge with an existing constraint, there's no more to do
            // here. (We omit the duplicate constraint from the result,
            // which is what ATAddCheckNNConstraint wants.)
            if (MergeWithExistingConstraint(rel, ccname, expr, allow_merge, is_local, cdef.is_enforced, cdef.initially_valid, cdef.is_no_inherit)) {
              continue;
            }
          } else {
            // When generating a name, we want to create "tab_col_check"
            // for a column constraint and "tab_check" for a table
            // constraint.  We no longer have any info about the syntactic
            // positioning of the constraint phrase, so we approximate
            // this by seeing whether the expression references more than
            // one column.  (If the user played by the rules, the result
            // is the same...)
            //
            // Note: pull_var_clause() doesn't descend into sublinks, but
            // we eliminated those above; and anyway this only needs to be
            // an approximate answer.
            let vars_: List = null;
            let colname: Ptr = null;
            vars_ = pull_var_clause(expr, 0);
            // eliminate duplicates
            vars_ = list_union(null, vars_);
            if (list_length(vars_) === 1) {
              colname = get_attname(rel.rd_id, list_nth_cell(vars_, 0).ptr_value.varattno, true);
            } else {
              colname = null;
            }
            ccname = ChooseConstraintName(rel.rd_rel.relname.data, colname, $("check"), rel.rd_rel.relnamespace, checknames);
            // save name for future checks
            checknames = lappend(checknames, ccname);
          }
          // pg_class.relchecks stores this count in an int16, so we should
          // avoid overflowing that field
          if (($n = numchecks + 1) !== (numchecks = toInt16($n))) {
            throw ereport(21, $c, 2973, 'AddRelationNewConstraints')(errcode(261), errmsg("too many check constraints on relation \"%s\"", rel.rd_rel.relname.data));
          }
          // OK, store it.
          constrOid = StoreRelCheck(rel, ccname, expr, cdef.is_enforced, cdef.initially_valid, is_local, toInt16(is_local ? 0 : 1), cdef.is_no_inherit, is_internal);
          cooked = new CookedConstraint();
          cooked.contype = CONSTR_CHECK;
          cooked.conoid = constrOid;
          cooked.name = ccname;
          cooked.attnum = 0;
          cooked.expr = expr;
          cooked.is_enforced = cdef.is_enforced;
          cooked.skip_validation = cdef.skip_validation;
          cooked.is_local = is_local;
          cooked.inhcount = toInt16(is_local ? 0 : 1);
          cooked.is_no_inherit = cdef.is_no_inherit;
          cookedConstraints = lappend(cookedConstraints, cooked);
        } else if (cdef.contype === CONSTR_NOTNULL) {
          let nncooked: CookedConstraint = null;
          let colnum: AttrNumber = 0;
          const inhcount: number = toInt16(is_local ? 0 : 1);
          let nnname: Ptr = null;
          // Determine which column to modify
          colnum = get_attnum(rel.rd_id, list_nth_cell(cdef.keys, 0).ptr_value.sval);
          if (colnum === InvalidAttrNumber) {
            throw ereport(21, $c, 3010, 'AddRelationNewConstraints')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", list_nth_cell(cdef.keys, 0).ptr_value.sval, rel.rd_rel.relname.data));
          }
          if (colnum < InvalidAttrNumber) {
            throw ereport(21, $c, 3015, 'AddRelationNewConstraints')(errcode(1088), errmsg("cannot add not-null constraint on system column \"%s\"", list_nth_cell(cdef.keys, 0).ptr_value.sval));
          }
          // If the column already has a not-null constraint, we don't want
          // to add another one; adjust inheritance status as needed.  This
          // also checks whether the existing constraint matches the
          // requested validity.
          if (AdjustNotNullInheritance(rel.rd_id, colnum, cdef.conname, is_local, cdef.is_no_inherit, cdef.skip_validation)) {
            continue;
          }
          // If a constraint name is specified, check that it isn't already
          // used.  Otherwise, choose a non-conflicting one ourselves.
          if (cdef.conname) {
            if (ConstraintNameIsUsed(CONSTRAINT_RELATION, rel.rd_id, cdef.conname)) {
              throw ereport(21, $c, 3043, 'AddRelationNewConstraints')(errcode(290948), errmsg("constraint \"%s\" for relation \"%s\" already exists", cdef.conname, rel.rd_rel.relname.data));
            }
            nnname = cdef.conname;
          } else {
            nnname = ChooseConstraintName(rel.rd_rel.relname.data, list_nth_cell(cdef.keys, 0).ptr_value.sval, $("not_null"), rel.rd_rel.relnamespace, nnnames);
          }
          nnnames = lappend(nnnames, nnname);
          constrOid = StoreRelNotNull(rel, nnname, colnum, cdef.initially_valid, is_local, inhcount, cdef.is_no_inherit);
          nncooked = new CookedConstraint();
          nncooked.contype = CONSTR_NOTNULL;
          nncooked.conoid = constrOid;
          nncooked.name = nnname;
          nncooked.attnum = colnum;
          nncooked.expr = null;
          nncooked.is_enforced = true;
          nncooked.skip_validation = cdef.skip_validation;
          nncooked.is_local = is_local;
          nncooked.inhcount = inhcount;
          nncooked.is_no_inherit = cdef.is_no_inherit;
          cookedConstraints = lappend(cookedConstraints, nncooked);
        }
      }
    }
  }
  // Update the count of constraints in the relation's pg_class tuple. We do
  // this even if there was no change, in order to ensure that an SI update
  // message is sent out for the pg_class tuple, which will force other
  // backends to rebuild their relcache entries for the rel. (This is
  // critical if we added defaults but not constraints.)
  SetRelationNumChecks(rel, numchecks);
  return cookedConstraints;
}

/**
 * Check for a pre-existing check constraint that conflicts with a proposed
 * new one, and either adjust its conislocal/coninhcount settings or throw
 * error as needed.
 *
 * Returns true if merged (constraint is a duplicate), or false if it's
 * got a so-far-unique name, or throws error if conflict.
 *
 * XXX See MergeConstraintsIntoExisting too if you change this code.
 */
export function MergeWithExistingConstraint(rel: RelationData, ccname: Ptr, expr: Node, allow_merge: boolean, is_local: boolean, is_enforced: boolean, is_initially_valid: boolean, is_no_inherit: boolean): boolean {
  let $n: number;
  let found: boolean = false;
  let conDesc: RelationData = null;
  let conscan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  // Search for a pg_constraint entry with same name and relation
  conDesc = table_open(ConstraintRelationId, RowExclusiveLock);
  found = false;
  const skey = allocArray(ScanKeyData, 3);
  ScanKeyInit(skey[0], Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(rel.rd_id));
  ScanKeyInit(skey[1], Anum_pg_constraint_contypid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(InvalidOid));
  ScanKeyInit(skey[2], Anum_pg_constraint_conname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(ccname));
  conscan = systable_beginscan(conDesc, ConstraintRelidTypidNameIndexId, true, null, 3, firstOf(skey));
  // There can be at most one matching row
  if ((tup = systable_getnext(conscan)) !== null) {
    let con: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(tup));
    // Found it.  Conflicts if not identical check constraint
    if (con.contype === CONSTRAINT_CHECK) {
      let val: Datum = 0;
      const isnull = [false];
      val = fastgetattr(tup, Anum_pg_constraint_conbin, conDesc.rd_att, isnull);
      if (isnull[0]) {
        throw elog(21, $c, 3151, 'MergeWithExistingConstraint')("null conbin for rel %s", rel.rd_rel.relname.data);
      }
      if (equal(expr, stringToNode(text_to_cstring(DatumGetPointer(val))))) {
        found = true;
      }
    }
    // If the existing constraint is purely inherited (no local
    // definition) then interpret addition of a local constraint as a
    // legal merge.  This allows ALTER ADD CONSTRAINT on parent and child
    // tables to be given in either order with same end state.  However if
    // the relation is a partition, all inherited constraints are always
    // non-local, including those that were merged.
    if (is_local && !con.conislocal && !rel.rd_rel.relispartition) {
      allow_merge = true;
    }
    if (!found || !allow_merge) {
      throw ereport(21, $c, 3169, 'MergeWithExistingConstraint')(errcode(290948), errmsg("constraint \"%s\" for relation \"%s\" already exists", ccname, rel.rd_rel.relname.data));
    }
    // If the child constraint is "no inherit" then cannot merge
    if (con.connoinherit) {
      throw ereport(21, $c, 3176, 'MergeWithExistingConstraint')(errcode(117833860), errmsg("constraint \"%s\" conflicts with non-inherited constraint on relation \"%s\"", ccname, rel.rd_rel.relname.data));
    }
    // Must not change an existing inherited constraint to "no inherit"
    // status.  That's because inherited constraints should be able to
    // propagate to lower-level children.
    if (con.coninhcount > 0 && is_no_inherit) {
      throw ereport(21, $c, 3187, 'MergeWithExistingConstraint')(errcode(117833860), errmsg("constraint \"%s\" conflicts with inherited constraint on relation \"%s\"", ccname, rel.rd_rel.relname.data));
    }
    // If the child constraint is "not valid" then cannot merge with a
    // valid parent constraint.
    if (is_initially_valid && con.conenforced && !con.convalidated) {
      throw ereport(21, $c, 3197, 'MergeWithExistingConstraint')(errcode(117833860), errmsg("constraint \"%s\" conflicts with NOT VALID constraint on relation \"%s\"", ccname, rel.rd_rel.relname.data));
    }
    // A non-enforced child constraint cannot be merged with an enforced
    // parent constraint. However, the reverse is allowed, where the child
    // constraint is enforced.
    if (!is_local && is_enforced && !con.conenforced || is_local && !is_enforced && con.conenforced) {
      throw ereport(21, $c, 3209, 'MergeWithExistingConstraint')(errcode(117833860), errmsg("constraint \"%s\" conflicts with NOT ENFORCED constraint on relation \"%s\"", ccname, rel.rd_rel.relname.data));
    }
    // OK to update the tuple
    ereport(18, $c, 3215, 'MergeWithExistingConstraint')?.(errmsg("merging constraint \"%s\" with inherited definition", ccname));
    tup = heap_copytuple(tup);
    con = FormData_pg_constraint.of(GETSTRUCT(tup));
    // In case of partitions, an inherited constraint must be inherited
    // only once since it cannot have multiple parents and it is never
    // considered local.
    if (rel.rd_rel.relispartition) {
      con.coninhcount = 1;
      con.conislocal = false;
    } else {
      if (is_local) {
        con.conislocal = true;
      } else if (($n = con.coninhcount + 1) !== (con.coninhcount = toInt16($n))) {
        throw ereport(21, $c, 3238, 'MergeWithExistingConstraint')(errcode(261), errmsg("too many inheritance parents"));
      }
    }
    if (is_no_inherit) {
      con.connoinherit = true;
    }
    // If the child constraint is required to be enforced while the parent
    // constraint is not, this should be allowed by marking the child
    // constraint as enforced. In the reverse case, an error would have
    // already been thrown before reaching this point.
    if (is_enforced && !con.conenforced) {
      con.conenforced = true;
      con.convalidated = true;
    }
    CatalogTupleUpdate(conDesc, tup.t_self, tup);
  }
  systable_endscan(conscan);
  table_close(conDesc, RowExclusiveLock);
  return found;
}

/**
 * Create the not-null constraints when creating a new relation
 *
 * These come from two sources: the 'constraints' list (of Constraint) is
 * specified directly by the user; the 'old_notnulls' list (of
 * CookedConstraint) comes from inheritance.  We create one constraint
 * for each column, giving priority to user-specified ones, and setting
 * inhcount according to how many parents cause each column to get a
 * not-null constraint.  If a user-specified name clashes with another
 * user-specified name, an error is raised.  'existing_constraints'
 * is a list of already defined constraint names, which should be avoided
 * when generating further ones.
 *
 * Returns a list of AttrNumber for columns that need to have the attnotnull
 * flag set.
 */
export function AddRelationNotNullConstraints(rel: RelationData, constraints: List, old_notnulls: List, existing_constraints: List): List {
  let givennames: List = null;
  let nnnames: List = null;
  let nncols: List = null;
  // We track two lists of names: nnnames keeps all the constraint names,
  // givennames tracks user-generated names.  The distinction is important,
  // because we must raise error for user-generated name conflicts, but for
  // system-generated name conflicts we just generate another.
  nnnames = list_copy(existing_constraints); // don't scribble on input
  givennames = null;
  // First, create all not-null constraints that are directly specified by
  // the user.  Note that inheritance might have given us another source for
  // each, so we must scan the old_notnulls list and increment inhcount for
  // each element with identical attnum.  We delete from there any element
  // that we process.
  //
  // We don't use foreach() here because we have two nested loops over the
  // constraint list, with possible element deletions in the inner one. If
  // we used foreach_delete_current() it could only fix up the state of one
  // of the loops, so it seems cleaner to use looping over list indexes for
  // both loops.  Note that any deletion will happen beyond where the outer
  // loop is, so its index never needs adjustment.
  for (let outerpos: number = 0; outerpos < list_length(constraints); outerpos++) {
    let constr: Constraint = null;
    let attnum: AttrNumber = 0;
    let conname: Ptr = null;
    let inhcount: number = 0;
    constr = list_nth(constraints, outerpos);
    attnum = get_attnum(rel.rd_id, list_nth_cell(constr.keys, 0).ptr_value.sval);
    if (attnum === InvalidAttrNumber) {
      throw ereport(21, $c, 3332, 'AddRelationNotNullConstraints')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", list_nth_cell(constr.keys, 0).ptr_value.sval, rel.rd_rel.relname.data));
    }
    if (attnum < InvalidAttrNumber) {
      throw ereport(21, $c, 3338, 'AddRelationNotNullConstraints')(errcode(1088), errmsg("cannot add not-null constraint on system column \"%s\"", list_nth_cell(constr.keys, 0).ptr_value.sval));
    }
    // A column can only have one not-null constraint, so discard any
    // additional ones that appear for columns we already saw; but check
    // that the NO INHERIT flags match.
    for (let restpos: number = outerpos + 1; restpos < list_length(constraints); ) {
      let other: Constraint = null;
      other = list_nth(constraints, restpos);
      if (strcmp(list_nth_cell(constr.keys, 0).ptr_value.sval, list_nth_cell(other.keys, 0).ptr_value.sval) === 0) {
        if (other.is_no_inherit !== constr.is_no_inherit) {
          throw ereport(21, $c, 3357, 'AddRelationNotNullConstraints')(errcode(16801924), errmsg("conflicting NO INHERIT declaration for not-null constraint on column \"%s\"", list_nth_cell(constr.keys, 0).ptr_value.sval));
        }
        // Preserve constraint name if one is specified, but raise an
        // error if conflicting ones are specified.
        if (other.conname) {
          if (constr.conname === null) {
            constr.conname = pstrdup(other.conname);
          } else if (strcmp(constr.conname, other.conname) !== 0) {
            throw ereport(21, $c, 3371, 'AddRelationNotNullConstraints')(errcode(16801924), errmsg("conflicting not-null constraint names \"%s\" and \"%s\"", constr.conname, other.conname));
          }
        }
        // XXX do we need to verify any other fields?
        constraints = list_delete_nth_cell(constraints, restpos);
      } else {
        restpos++;
      }
    }
    // Search in the list of inherited constraints for any entries on the
    // same column; determine an inheritance count from that.  Also, if at
    // least one parent has a constraint for this column, then we must not
    // accept a user specification for a NO INHERIT one.  Any constraint
    // from parents that we process here is deleted from the list: we no
    // longer need to process it in the loop below.
    {
      let old: CookedConstraint = null;
      let old__outerloop: CookedConstraint = intPtr(1);
      for (; old__outerloop; old__outerloop = null) {
        for (let old__state = { l: old_notnulls, i: 0 } as ForEachState; old__state.l !== null && old__state.i < old__state.l.length && (old = ListCell.at(old__state.l.elements, old__state.i).ptr_value, true); old__state.i++) {
          if (old.attnum === attnum) {
            // If we get a constraint from the parent, having a local NO
            // INHERIT one doesn't work.
            if (constr.is_no_inherit) {
              throw ereport(21, $c, 3401, 'AddRelationNotNullConstraints')(errcode(67141764), errmsg("cannot define not-null constraint with NO INHERIT on column \"%s\"", list_nth_cell(constr.keys, 0).ptr_value.sval), errdetail("The column has an inherited not-null constraint."));
            }
            inhcount++;
            old_notnulls = old__state.l = list_delete_nth_cell(old_notnulls, old__state.i--);
          }
        }
      }
    }
    // Determine a constraint name, which may have been specified by the
    // user, or raise an error if a conflict exists with another
    // user-specified name.
    if (constr.conname) {
      {
        let thisname: Ptr = null;
        let thisname__outerloop: Ptr = intPtr(1);
        for (; thisname__outerloop; thisname__outerloop = null) {
          for (let thisname__state = { l: givennames, i: 0 } as ForEachState; thisname__state.l !== null && thisname__state.i < thisname__state.l.length && (thisname = ListCell.at(thisname__state.l.elements, thisname__state.i).ptr_value, true); thisname__state.i++) {
            if (strcmp(thisname, constr.conname) === 0) {
              throw ereport(21, $c, 3422, 'AddRelationNotNullConstraints')(errcode(290948), errmsg("constraint \"%s\" for relation \"%s\" already exists", constr.conname, rel.rd_rel.relname.data));
            }
          }
        }
      }
      conname = constr.conname;
      givennames = lappend(givennames, conname);
    } else {
      conname = ChooseConstraintName(rel.rd_rel.relname.data, get_attname(rel.rd_id, attnum, false), $("not_null"), rel.rd_rel.relnamespace, nnnames);
    }
    nnnames = lappend(nnnames, conname);
    StoreRelNotNull(rel, conname, attnum, true, true, inhcount, constr.is_no_inherit);
    nncols = lappend_int(nncols, attnum);
  }
  // If any column remains in the old_notnulls list, we must create a not-
  // null constraint marked not-local for that column.  Because multiple
  // parents could specify a not-null constraint for the same column, we
  // must count how many there are and set an appropriate inhcount
  // accordingly, deleting elements we've already processed.
  //
  // We don't use foreach() here because we have two nested loops over the
  // constraint list, with possible element deletions in the inner one. If
  // we used foreach_delete_current() it could only fix up the state of one
  // of the loops, so it seems cleaner to use looping over list indexes for
  // both loops.  Note that any deletion will happen beyond where the outer
  // loop is, so its index never needs adjustment.
  for (let outerpos: number = 0; outerpos < list_length(old_notnulls); outerpos++) {
    let cooked: CookedConstraint = null;
    let conname: Ptr = null;
    let inhcount: number = 1;
    cooked = list_nth(old_notnulls, outerpos);
    // Preserve the first non-conflicting constraint name we come across.
    if (conname === null) {
      conname = cooked.name;
    }
    for (let restpos: number = outerpos + 1; restpos < list_length(old_notnulls); ) {
      let other: CookedConstraint = null;
      other = list_nth(old_notnulls, restpos);
      if (other.attnum === cooked.attnum) {
        if (conname === null) {
          conname = other.name;
        }
        inhcount++;
        old_notnulls = list_delete_nth_cell(old_notnulls, restpos);
      } else {
        restpos++;
      }
    }
    // If we got a name, make sure it isn't one we've already used
    if (conname !== null) {
      {
        let thisname: Ptr = null;
        let thisname__outerloop: Ptr = intPtr(1);
        for (; thisname__outerloop; thisname__outerloop = null) {
          for (let thisname__state = { l: nnnames, i: 0 } as ForEachState; thisname__state.l !== null && thisname__state.i < thisname__state.l.length && (thisname = ListCell.at(thisname__state.l.elements, thisname__state.i).ptr_value, true); thisname__state.i++) {
            if (strcmp(thisname, conname) === 0) {
              conname = null;
              break;
            }
          }
        }
      }
    }
    // and choose a name, if needed
    if (conname === null) {
      conname = ChooseConstraintName(rel.rd_rel.relname.data, get_attname(rel.rd_id, cooked.attnum, false), $("not_null"), rel.rd_rel.relnamespace, nnnames);
    }
    nnnames = lappend(nnnames, conname);
    // ignore the origin constraint's is_local and inhcount
    StoreRelNotNull(rel, conname, cooked.attnum, true, false, inhcount, false);
    nncols = lappend_int(nncols, cooked.attnum);
  }
  return nncols;
}

/**
 * Update the count of constraints in the relation's pg_class tuple.
 *
 * Caller had better hold exclusive lock on the relation.
 *
 * An important side effect is that a SI update message will be sent out for
 * the pg_class tuple, which will force other backends to rebuild their
 * relcache entries for the rel.  Also, this backend will rebuild its
 * own relcache entry at the next CommandCounterIncrement.
 */
export function SetRelationNumChecks(rel: RelationData, numchecks: number): void {
  let relrel: RelationData = null;
  let reltup: HeapTupleData = null;
  let relStruct: FormData_pg_class = null;
  relrel = table_open(RelationRelationId, RowExclusiveLock);
  reltup = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(rel.rd_id), 0, 0, 0);
  if (reltup === null) {
    throw elog(21, $c, 3550, 'SetRelationNumChecks')("cache lookup failed for relation %u", rel.rd_id);
  }
  relStruct = FormData_pg_class.of(GETSTRUCT(reltup));
  if (relStruct.relchecks !== numchecks) {
    if (numchecks > INT16_MAX || numchecks < 0) {
      throw elog(21, $c, 3557, 'SetRelationNumChecks')("invalid new relchecks %d for relation %u", numchecks, rel.rd_id);
    }
    relStruct.relchecks = toInt16(numchecks);
    CatalogTupleUpdate(relrel, reltup.t_self, reltup);
  } else {
    // Skip the disk update, but force relcache inval anyway
    CacheInvalidateRelcache(rel);
  }
  heap_freetuple(reltup);
  table_close(relrel, RowExclusiveLock);
}

/** Check for references to generated columns */
export function check_nested_generated_walker(node: Node, context: any): boolean {
  const pstate: ParseState = context;
  if (node === null) {
    return false;
  } else if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    let relid: Oid = 0;
    let attnum: AttrNumber = 0;
    relid = list_nth(pstate.p_rtable, var_.varno - 1).relid;
    if (relid === 0) {
      return false; // XXX shouldn't we raise an error?
    }
    attnum = var_.varattno;
    if (attnum > 0 && get_attgenerated(relid, attnum) !== 0) {
      throw ereport(21, $c, 3597, 'check_nested_generated_walker')(errcode(117833860), errmsg("cannot use generated column \"%s\" in column generation expression", get_attname(relid, attnum, false)), errdetail("A generated column cannot reference another generated column."), parser_errposition(pstate, var_.location));
    }
    // A whole-row Var is necessarily self-referential, so forbid it
    if (attnum === 0) {
      throw ereport(21, $c, 3605, 'check_nested_generated_walker')(errcode(117833860), errmsg("cannot use whole-row variable in column generation expression"), errdetail("This would cause the generated column to depend on its own value."), parser_errposition(pstate, var_.location));
    }
    // System columns were already checked in the parser
    return false;
  } else {
    return expression_tree_walker_impl(node, check_nested_generated_walker, context);
  }
}

export function check_nested_generated(pstate: ParseState, node: Node): void {
  check_nested_generated_walker(node, pstate);
}

// Check security of virtual generated column expression.
//
// Just like selecting from a view is exploitable (CVE-2024-7348), selecting
// from a table with virtual generated columns is exploitable.  Users who are
// concerned about this can avoid selecting from views, but telling them to
// avoid selecting from tables is less practical.
//
// To address this, this restricts generation expressions for virtual
// generated columns are restricted to using built-in functions and types.  We
// assume that built-in functions and types cannot be exploited for this
// purpose.  Note the overall security also requires that all functions in use
// a immutable.  (For example, there are some built-in non-immutable functions
// that can run arbitrary SQL.)  The immutability is checked elsewhere, since
// that is a property that needs to hold independent of security
// considerations.
//
// In the future, this could be expanded by some new mechanism to declare
// other functions and types as safe or trusted for this purpose, but that is
// to be designed.

/**
 * Callback for check_functions_in_node() that determines whether a function
 * is user-defined.
 */
export function contains_user_functions_checker(func_id: Oid, context: any): boolean {
  return func_id >= FirstUnpinnedObjectId;
}

/**
 * Checks for all the things we don't want in the generation expressions of
 * virtual generated columns for security reasons.  Errors out if it finds
 * one.
 */
export function check_virtual_generated_security_walker(node: Node, context: any): boolean {
  const pstate: ParseState = context;
  if (node === null) {
    return false;
  }
  if (node.type !== T_List) {
    if (check_functions_in_node(node, contains_user_functions_checker, null)) {
      throw ereport(21, $c, 3673, 'check_virtual_generated_security_walker')(errcode(1088), errmsg("generation expression uses user-defined function"), errdetail("Virtual generated columns that make use of user-defined functions are not yet supported."), parser_errposition(pstate, exprLocation(node)));
    }
    // check_functions_in_node() doesn't check some node types (see
    // comment there).  We handle CoerceToDomain and MinMaxExpr by
    // checking for built-in types.  The other listed node types cannot
    // call user-definable SQL-visible functions.
    //
    // We furthermore need this type check to handle built-in, immutable
    // polymorphic functions such as array_eq().
    if (exprType(node) >= FirstUnpinnedObjectId) {
      throw ereport(21, $c, 3689, 'check_virtual_generated_security_walker')(errcode(1088), errmsg("generation expression uses user-defined type"), errdetail("Virtual generated columns that make use of user-defined types are not yet supported."), parser_errposition(pstate, exprLocation(node)));
    }
  }
  return expression_tree_walker_impl(node, check_virtual_generated_security_walker, context);
}

export function check_virtual_generated_security(pstate: ParseState, node: Node): void {
  check_virtual_generated_security_walker(node, pstate);
}

/**
 * Take a raw default and convert it to a cooked format ready for
 * storage.
 *
 * Parse state should be set up to recognize any vars that might appear
 * in the expression.  (Even though we plan to reject vars, it's more
 * user-friendly to give the correct error message than "unknown var".)
 *
 * If atttypid is not InvalidOid, coerce the expression to the specified
 * type (and typmod atttypmod).   attname is only needed in this case:
 * it is used in the error message, if any.
 */
export function cookDefault(pstate: ParseState, raw_default: Node, atttypid: Oid, atttypmod: number, attname: Ptr, attgenerated: number): Node {
  let expr: Node = null;
  // Transform raw parsetree to executable expression.
  expr = transformExpr(pstate, raw_default, (attgenerated ? EXPR_KIND_GENERATED_COLUMN : EXPR_KIND_COLUMN_DEFAULT) >>> 0);
  if (attgenerated) {
    // Disallow refs to other generated columns
    check_nested_generated(pstate, expr);
    // Disallow mutable functions
    if (contain_mutable_functions_after_planning(expr as any as Expr)) {
      throw ereport(21, $c, 3741, 'cookDefault')(errcode(117833860), errmsg("generation expression is not immutable"));
    }
    // Check security of expressions for virtual generated column
    if (attgenerated === ATTRIBUTE_GENERATED_VIRTUAL) {
      check_virtual_generated_security(pstate, expr);
    }
  } else {
    // For a default expression, transformExpr() should have rejected
    // column references.
  }
  // Coerce the expression to the correct type and typmod, if given. This
  // should match the parser's processing of non-defaulted expressions ---
  // see transformAssignedExpr().
  if (atttypid !== 0) {
    const type_id: Oid = exprType(expr);
    expr = coerce_to_target_type(pstate, expr, type_id, atttypid, atttypmod, COERCION_ASSIGNMENT, COERCE_IMPLICIT_CAST, -1);
    if (expr === null) {
      throw ereport(21, $c, 3773, 'cookDefault')(errcode(67141764), errmsg("column \"%s\" is of type %s but default expression is of type %s", attname, format_type_be(atttypid), format_type_be(type_id)), errhint("You will need to rewrite or cast the expression."));
    }
  }
  // Finally, take care of collations in the finished expression.
  assign_expr_collations(pstate, expr);
  return expr;
}

/**
 * Take a raw CHECK constraint expression and convert it to a cooked format
 * ready for storage.
 *
 * Parse state must be set up to recognize any vars that might appear
 * in the expression.
 */
export function cookConstraint(pstate: ParseState, raw_constraint: Node, relname: Ptr): Node {
  let expr: Node = null;
  // Transform raw parsetree to executable expression.
  expr = transformExpr(pstate, raw_constraint, EXPR_KIND_CHECK_CONSTRAINT);
  // Make sure it yields a boolean result.
  expr = coerce_to_boolean(pstate, expr, $("CHECK"));
  // Take care of collations.
  assign_expr_collations(pstate, expr);
  // Make sure no outside relations are referred to (this is probably dead
  // code now that add_missing_from is history).
  if (list_length(pstate.p_rtable) !== 1) {
    throw ereport(21, $c, 3825, 'cookConstraint')(errcode(393348), errmsg("only table \"%s\" can be referenced in check constraint", relname));
  }
  return expr;
}

/** CopyStatistics --- copy entries in pg_statistic from one rel to another */
export function CopyStatistics(fromrelid: Oid, torelid: Oid): void {
  let tup: HeapTupleData = null;
  let scan: SysScanDescData = null;
  let statrel: RelationData = null;
  let indstate: ResultRelInfo = null;
  statrel = table_open(StatisticRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 1);
  // Now search for stat records
  ScanKeyInit(key[0], Anum_pg_statistic_starelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(fromrelid));
  scan = systable_beginscan(statrel, StatisticRelidAttnumInhIndexId, true, null, 1, firstOf(key));
  while ((tup = systable_getnext(scan)) !== null) {
    let statform: FormData_pg_statistic = null;
    // make a modifiable copy
    tup = heap_copytuple(tup);
    statform = FormData_pg_statistic.of(GETSTRUCT(tup));
    // update the copy of the tuple and insert it
    statform.starelid = torelid;
    // fetch index information when we know we need it
    if (indstate === null) {
      indstate = CatalogOpenIndexes(statrel);
    }
    CatalogTupleInsertWithInfo(statrel, tup, indstate);
    heap_freetuple(tup);
  }
  systable_endscan(scan);
  if (indstate !== null) {
    CatalogCloseIndexes(indstate);
  }
  table_close(statrel, RowExclusiveLock);
}

/**
 * RemoveStatistics --- remove entries in pg_statistic for a rel or column
 *
 * If attnum is zero, remove all entries for rel; else remove only the one(s)
 * for that column.
 */
export function RemoveStatistics(relid: Oid, attnum: AttrNumber): void {
  let pgstatistic: RelationData = null;
  let scan: SysScanDescData = null;
  let nkeys: number = 0;
  let tuple: HeapTupleData = null;
  pgstatistic = table_open(StatisticRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 2);
  ScanKeyInit(key[0], Anum_pg_statistic_starelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relid));
  if (attnum === 0) {
    nkeys = 1;
  } else {
    ScanKeyInit(key[1], Anum_pg_statistic_staattnum, BTEqualStrategyNumber, F_INT2EQ, Int16GetDatum(attnum));
    nkeys = 2;
  }
  scan = systable_beginscan(pgstatistic, StatisticRelidAttnumInhIndexId, true, null, nkeys, firstOf(key));
  // we must loop even when attnum != 0, in case of inherited stats
  while ((tuple = systable_getnext(scan)) !== null) {
    CatalogTupleDelete(pgstatistic, tuple.t_self);
  }
  systable_endscan(scan);
  table_close(pgstatistic, RowExclusiveLock);
}

/**
 * RelationTruncateIndexes - truncate all indexes associated
 * with the heap relation to zero tuples.
 *
 * The routine will truncate and then reconstruct the indexes on
 * the specified relation.  Caller must hold exclusive lock on rel.
 */
export function RelationTruncateIndexes(heapRelation: RelationData): void {
  let indlist: ListCell = null;
  // Ask the relcache to produce a list of the indexes of the rel
  for (let indlist__state = { l: RelationGetIndexList(heapRelation), i: 0 } as ForEachState; indlist__state.l !== null && indlist__state.i < indlist__state.l.length ? (indlist = ListCell.at(indlist__state.l.elements, indlist__state.i), 1) : (indlist = null, 0); indlist__state.i++) {
    const indexId: Oid = indlist.oid_value;
    let currentIndex: RelationData = null;
    let indexInfo: IndexInfo = null;
    // Open the index relation; use exclusive lock, just to be sure
    currentIndex = index_open(indexId, AccessExclusiveLock);
    // Fetch info needed for index_build.  Since we know there are no
    // tuples that actually need indexing, we can use a dummy IndexInfo.
    // This is slightly cheaper to build, but the real point is to avoid
    // possibly running user-defined code in index expressions or
    // predicates.  We might be getting invoked during ON COMMIT
    // processing, and we don't want to run any such code then.
    indexInfo = BuildDummyIndexInfo(currentIndex);
    // Now truncate the actual file (and discard buffers).
    RelationTruncate(currentIndex, 0);
    // Initialize the index and rebuild
    // Note: we do not need to re-establish pkey setting
    index_build(heapRelation, currentIndex, indexInfo, true, false, true);
    // We're done with this index
    index_close(currentIndex, NoLock);
  }
}

/**
 *  heap_truncate
 *
 *  This routine deletes all data within all the specified relations.
 *
 * This is not transaction-safe!  There is another, transaction-safe
 * implementation in commands/tablecmds.c.  We now use this only for
 * ON COMMIT truncation of temporary tables, where it doesn't matter.
 */
export function heap_truncate(relids: List): void {
  let relations: List = null;
  let cell: ListCell = null;
  // Open relations for processing, and grab exclusive access on each
  for (let cell__state = { l: relids, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const rid: Oid = cell.oid_value;
    let rel: RelationData = null;
    rel = table_open(rid, AccessExclusiveLock);
    relations = lappend(relations, rel);
  }
  // Don't allow truncate on tables that are referenced by foreign keys
  heap_truncate_check_FKs(relations, true);
  // OK to do it
  for (let cell__state = { l: relations, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const rel: RelationData = cell.ptr_value;
    // Truncate the relation
    heap_truncate_one_rel(rel);
    // Close the relation, but keep exclusive lock on it until commit
    table_close(rel, NoLock);
  }
}

/**
 *  heap_truncate_one_rel
 *
 *  This routine deletes all data within the specified relation.
 *
 * This is not transaction-safe, because the truncation is done immediately
 * and cannot be rolled back later.  Caller is responsible for having
 * checked permissions etc, and must have obtained AccessExclusiveLock.
 */
export function heap_truncate_one_rel(rel: RelationData): void {
  let toastrelid: Oid = 0;
  // Truncate the relation.  Partitioned tables have no storage, so there is
  // nothing to do for them here.
  if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    return;
  }
  // Truncate the underlying relation
  table_relation_nontransactional_truncate(rel);
  // If the relation has indexes, truncate the indexes too
  RelationTruncateIndexes(rel);
  // If there is a toast table, truncate that too
  toastrelid = rel.rd_rel.reltoastrelid;
  if (toastrelid !== 0) {
    const toastrel: RelationData = table_open(toastrelid, AccessExclusiveLock);
    table_relation_nontransactional_truncate(toastrel);
    RelationTruncateIndexes(toastrel);
    // keep the lock...
    table_close(toastrel, NoLock);
  }
}

/**
 * heap_truncate_check_FKs
 *   Check for foreign keys referencing a list of relations that
 *   are to be truncated, and raise error if there are any
 *
 * We disallow such FKs (except self-referential ones) since the whole point
 * of TRUNCATE is to not scan the individual rows to be thrown away.
 *
 * This is split out so it can be shared by both implementations of truncate.
 * Caller should already hold a suitable lock on the relations.
 *
 * tempTables is only used to select an appropriate error message.
 */
export function heap_truncate_check_FKs(relations: List, tempTables: boolean): void {
  let oids: List = null;
  let dependents: List = null;
  let cell: ListCell = null;
  // Build a list of OIDs of the interesting relations.
  //
  // If a relation has no triggers, then it can neither have FKs nor be
  // referenced by a FK from another table, so we can ignore it.  For
  // partitioned tables, FKs have no triggers, so we must include them
  // anyway.
  for (let cell__state = { l: relations, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const rel: RelationData = cell.ptr_value;
    if (rel.rd_rel.relhastriggers || rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
      oids = lappend_oid(oids, rel.rd_id);
    }
  }
  // Fast path: if no relation has triggers, none has FKs either.
  if (oids === null) {
    return;
  }
  // Otherwise, must scan pg_constraint.  We make one pass with all the
  // relations considered; if this finds nothing, then all is well.
  dependents = heap_truncate_find_FKs(oids);
  if (dependents === null) {
    return;
  }
  // Otherwise we repeat the scan once per relation to identify a particular
  // pair of relations to complain about.  This is pretty slow, but
  // performance shouldn't matter much in a failure path.  The reason for
  // doing things this way is to ensure that the message produced is not
  // dependent on chance row locations within pg_constraint.
  for (let cell__state = { l: oids, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const relid: Oid = cell.oid_value;
    let cell2: ListCell = null;
    dependents = heap_truncate_find_FKs(list_make1_impl(T_OidList, list_make_oid_cell(relid)));
    for (let cell2__state = { l: dependents, i: 0 } as ForEachState; cell2__state.l !== null && cell2__state.i < cell2__state.l.length ? (cell2 = ListCell.at(cell2__state.l.elements, cell2__state.i), 1) : (cell2 = null, 0); cell2__state.i++) {
      const relid2: Oid = cell2.oid_value;
      if (!list_member_oid(oids, relid2)) {
        const relname: Ptr = get_rel_name(relid);
        const relname2: Ptr = get_rel_name(relid2);
        if (tempTables) {
          throw ereport(21, $c, 4132, 'heap_truncate_check_FKs')(errcode(1088), errmsg("unsupported ON COMMIT and foreign key combination"), errdetail("Table \"%s\" references \"%s\", but they do not have the same ON COMMIT setting.", relname2, relname));
        } else {
          throw ereport(21, $c, 4138, 'heap_truncate_check_FKs')(errcode(1088), errmsg("cannot truncate a table referenced in a foreign key constraint"), errdetail("Table \"%s\" references \"%s\".", relname2, relname), errhint("Truncate table \"%s\" at the same time, or use TRUNCATE ... CASCADE.", relname2));
        }
      }
    }
  }
}

/**
 * heap_truncate_find_FKs
 *   Find relations having foreign keys referencing any of the given rels
 *
 * Input and result are both lists of relation OIDs.  The result contains
 * no duplicates, does *not* include any rels that were already in the input
 * list, and is sorted in OID order.  (The last property is enforced mainly
 * to guarantee consistent behavior in the regression tests; we don't want
 * behavior to change depending on chance locations of rows in pg_constraint.)
 *
 * Note: caller should already have appropriate lock on all rels mentioned
 * in relationIds.  Since adding or dropping an FK requires exclusive lock
 * on both rels, this ensures that the answer will be stable.
 */
export function heap_truncate_find_FKs(relationIds: List): List {
  let result: List = null;
  let oids: List = null;
  let parent_cons: List = null;
  let cell: ListCell = null;
  let key: ScanKeyData;
  let fkeyRel: RelationData = null;
  let fkeyScan: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  let restart: boolean = false;
  result = null;
  key = new ScanKeyData();
  oids = list_copy(relationIds);
  // Must scan pg_constraint.  Right now, it is a seqscan because there is
  // no available index on confrelid.
  fkeyRel = table_open(ConstraintRelationId, AccessShareLock);
  restart$again: for (;;) {
    restart = false;
    parent_cons = null;
    fkeyScan = systable_beginscan(fkeyRel, InvalidOid, false, null, 0, null);
    while ((tuple = systable_getnext(fkeyScan)) !== null) {
      const con: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(tuple));
      // Not a foreign key
      if (con.contype !== CONSTRAINT_FOREIGN) {
        continue;
      }
      // Not referencing one of our list of tables
      if (!list_member_oid(oids, con.confrelid)) {
        continue;
      }
      // If this constraint has a parent constraint which we have not seen
      // yet, keep track of it for the second loop, below.  Tracking parent
      // constraints allows us to climb up to the top-level constraint and
      // look for all possible relations referencing the partitioned table.
      if (con.conparentid !== 0 && !list_member_oid(parent_cons, con.conparentid)) {
        parent_cons = lappend_oid(parent_cons, con.conparentid);
      }
      // Add referencer to result, unless present in input list.  (Don't
      // worry about dupes: we'll fix that below).
      if (!list_member_oid(relationIds, con.conrelid)) {
        result = lappend_oid(result, con.conrelid);
      }
    }
    systable_endscan(fkeyScan);
    // Process each parent constraint we found to add the list of referenced
    // relations by them to the oids list.  If we do add any new such
    // relations, redo the first loop above.  Also, if we see that the parent
    // constraint in turn has a parent, add that so that we process all
    // relations in a single additional pass.
    for (let cell__state = { l: parent_cons, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      const parent: Oid = cell.oid_value;
      ScanKeyInit(key, Anum_pg_constraint_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(parent));
      fkeyScan = systable_beginscan(fkeyRel, ConstraintOidIndexId, true, null, 1, key);
      tuple = systable_getnext(fkeyScan);
      if (tuple !== null) {
        const con: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(tuple));
        // pg_constraint rows always appear for partitioned hierarchies
        // this way: on the each side of the constraint, one row appears
        // for each partition that points to the top-most table on the
        // other side.
        //
        // Because of this arrangement, we can correctly catch all
        // relevant relations by adding to 'parent_cons' all rows with
        // valid conparentid, and to the 'oids' list all rows with a zero
        // conparentid.  If any oids are added to 'oids', redo the first
        // loop above by setting 'restart'.
        if (con.conparentid !== 0) {
          parent_cons = list_append_unique_oid(parent_cons, con.conparentid);
        } else if (!list_member_oid(oids, con.confrelid)) {
          oids = lappend_oid(oids, con.confrelid);
          restart = true;
        }
      }
      systable_endscan(fkeyScan);
    }
    list_free(parent_cons);
    if (restart) {
      continue restart$again;
    }
    table_close(fkeyRel, AccessShareLock);
    list_free(oids);
    // Now sort and de-duplicate the result list
    list_sort(result, list_oid_cmp);
    list_deduplicate_oid(result);
    return result;
  }
}

/**
 * StorePartitionKey
 *   Store information about the partition key rel into the catalog
 */
export function StorePartitionKey(rel: RelationData, strategy: number, partnatts: number, partattrs: Arr<AttrNumber>, partexprs: List, partopclass: Arr<Oid>, partcollation: Arr<Oid>): void {
  let i: number = 0;
  let partattrs_vec: int2vector = null;
  let partopclass_vec: oidvector = null;
  let partcollation_vec: oidvector = null;
  let partexprDatum: Datum = 0;
  let pg_partitioned_table: RelationData = null;
  let tuple: HeapTupleData = null;
  let addrs: ObjectAddresses = null;
  // Copy the partition attribute numbers, opclass OIDs into arrays
  partattrs_vec = buildint2vector(partattrs, partnatts);
  partopclass_vec = buildoidvector(partopclass, partnatts);
  partcollation_vec = buildoidvector(partcollation, partnatts);
  // Convert the expressions (if any) to a text datum
  if (partexprs) {
    let exprString: Ptr = null;
    exprString = nodeToString(partexprs);
    partexprDatum = cstring_to_text(exprString) ?? 0;
    pfree(exprString);
  } else {
    partexprDatum = 0;
  }
  pg_partitioned_table = table_open(PartitionedRelationId, RowExclusiveLock);
  const nulls = padArray(newArray(8, false), [false]);
  // Only this can ever be NULL
  if (!partexprDatum) {
    nulls[Anum_pg_partitioned_table_partexprs - 1] = true;
  }
  const values = newArray<Datum>(8, 0);
  values[Anum_pg_partitioned_table_partrelid - 1] = ObjectIdGetDatum(rel.rd_id);
  values[Anum_pg_partitioned_table_partstrat - 1] = CharGetDatum(strategy);
  values[Anum_pg_partitioned_table_partnatts - 1] = Int16GetDatum(partnatts);
  values[Anum_pg_partitioned_table_partdefid - 1] = ObjectIdGetDatum(InvalidOid);
  values[Anum_pg_partitioned_table_partattrs - 1] = partattrs_vec ?? 0;
  values[Anum_pg_partitioned_table_partclass - 1] = partopclass_vec ?? 0;
  values[Anum_pg_partitioned_table_partcollation - 1] = partcollation_vec ?? 0;
  values[Anum_pg_partitioned_table_partexprs - 1] = partexprDatum;
  tuple = heap_form_tuple(pg_partitioned_table.rd_att, values, nulls);
  CatalogTupleInsert(pg_partitioned_table, tuple);
  table_close(pg_partitioned_table, RowExclusiveLock);
  // Mark this relation as dependent on a few things as follows
  addrs = new_object_addresses();
  const myself = new ObjectAddress();
  myself.classId = 1259;
  myself.objectId = rel.rd_id;
  myself.objectSubId = 0;
  const referenced = new ObjectAddress();
  // Operator class and collation per key column
  for (i = 0; i < partnatts; i++) {
    referenced.classId = 2616;
    referenced.objectId = partopclass[i];
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
    // The default collation is pinned, so don't bother recording it
    if (partcollation[i] !== 0 && partcollation[i] !== DEFAULT_COLLATION_OID) {
      referenced.classId = 3456;
      referenced.objectId = partcollation[i];
      referenced.objectSubId = 0;
      add_exact_object_address(referenced, addrs);
    }
  }
  record_object_address_dependencies(myself, addrs, DEPENDENCY_NORMAL);
  free_object_addresses(addrs);
  // The partitioning columns are made internally dependent on the table,
  // because we cannot drop any of them without dropping the whole table.
  // (ATExecDropColumn independently enforces that, but it's not bulletproof
  // so we need the dependencies too.)
  for (i = 0; i < partnatts; i++) {
    if (partattrs[i] === 0) {
      continue;
    }
    // ignore expressions here
    referenced.classId = 1259;
    referenced.objectId = rel.rd_id;
    referenced.objectSubId = partattrs[i];
    recordDependencyOn(referenced, myself, DEPENDENCY_INTERNAL);
  }
  // Also consider anything mentioned in partition expressions.  External
  // references (e.g. functions) get NORMAL dependencies.  Table columns
  // mentioned in the expressions are handled the same as plain partitioning
  // columns, i.e. they become internally dependent on the whole table.
  if (partexprs) {
    CheckUsageOnTypesInSingleRelExpr(partexprs as any as Node, rel.rd_id, GetUserId());
    recordDependencyOnSingleRelExpr(myself, partexprs as any as Node, rel.rd_id, DEPENDENCY_NORMAL, DEPENDENCY_INTERNAL, true); // reverse the self-deps
  }
  // We must invalidate the relcache so that the next
  // CommandCounterIncrement() will cause the same to be rebuilt using the
  // information in just created catalog entry.
  CacheInvalidateRelcache(rel);
}

/**
 * RemovePartitionKeyByRelId
 *   Remove pg_partitioned_table entry for a relation
 */
export function RemovePartitionKeyByRelId(relid: Oid): void {
  let rel: RelationData = null;
  let tuple: HeapTupleData = null;
  rel = table_open(PartitionedRelationId, RowExclusiveLock);
  tuple = SearchSysCache1(PARTRELID, ObjectIdGetDatum(relid));
  if (tuple === null) {
    throw elog(21, $c, 4431, 'RemovePartitionKeyByRelId')("cache lookup failed for partition key of relation %u", relid);
  }
  CatalogTupleDelete(rel, tuple.t_self);
  ReleaseSysCache(tuple);
  table_close(rel, RowExclusiveLock);
}

/**
 * StorePartitionBound
 *   Update pg_class tuple of rel to store the partition bound and set
 *   relispartition to true
 *
 * If this is the default partition, also update the default partition OID in
 * pg_partitioned_table.
 *
 * Also, invalidate the parent's relcache, so that the next rebuild will load
 * the new partition's info into its partition descriptor.  If there is a
 * default partition, we must invalidate its relcache entry as well.
 */
export function StorePartitionBound(rel: RelationData, parent: RelationData, bound: PartitionBoundSpec): void {
  let classRel: RelationData = null;
  let tuple: HeapTupleData = null;
  let newtuple: HeapTupleData = null;
  let defaultPartOid: Oid = 0;
  // Update pg_class tuple
  classRel = table_open(RelationRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(rel.rd_id), 0, 0, 0);
  if (tuple === null) {
    throw elog(21, $c, 4468, 'StorePartitionBound')("cache lookup failed for relation %u", rel.rd_id);
  }
  const new_val = newArray<Datum>(34, 0);
  // Fill in relpartbound value
  fillAs(new_val, "datum", 0, 272);
  const new_null = newArray(34, false);
  fillAs(new_null, "bool", 0, 34);
  const new_repl = newArray(34, false);
  fillAs(new_repl, "bool", 0, 34);
  new_val[Anum_pg_class_relpartbound - 1] = cstring_to_text(nodeToString(bound)) ?? 0;
  new_null[Anum_pg_class_relpartbound - 1] = false;
  new_repl[Anum_pg_class_relpartbound - 1] = true;
  newtuple = heap_modify_tuple(tuple, classRel.rd_att, new_val, new_null, new_repl);
  // Also set the flag
  FormData_pg_class.of(GETSTRUCT(newtuple)).relispartition = true;
  // We already checked for no inheritance children, but reset
  // relhassubclass in case it was left over.
  if (rel.rd_rel.relkind === RELKIND_RELATION && rel.rd_rel.relhassubclass) {
    FormData_pg_class.of(GETSTRUCT(newtuple)).relhassubclass = false;
  }
  CatalogTupleUpdate(classRel, newtuple.t_self, newtuple);
  heap_freetuple(newtuple);
  table_close(classRel, RowExclusiveLock);
  // If we're storing bounds for the default partition, update
  // pg_partitioned_table too.
  if (bound.is_default) {
    update_default_partition_oid(parent.rd_id, rel.rd_id);
  }
  // Make these updates visible
  CommandCounterIncrement();
  // The partition constraint for the default partition depends on the
  // partition bounds of every other partition, so we must invalidate the
  // relcache entry for that partition every time a partition is added or
  // removed.
  defaultPartOid = get_default_oid_from_partdesc(RelationGetPartitionDesc(parent, true));
  if (defaultPartOid !== 0) {
    CacheInvalidateRelcacheByRelid(defaultPartOid);
  }
  CacheInvalidateRelcache(parent);
}
