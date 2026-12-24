// publicationcmds.c
//   publication manipulation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/commands/publicationcmds.c
import { heap_attisnull, heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { table_close, table_open, table_openrv } from '../access/table/table.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { wal_level } from '../access/transam/xlog.ts';
import { aclcheck_error, object_aclcheck, object_ownercheck } from '../catalog/aclchk.ts';
import { GetNewOidWithIndex } from '../catalog/catalog.ts';
import { performDeletion } from '../catalog/dependency.ts';
import { CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate } from '../catalog/indexing.ts';
import { fetch_search_path, get_namespace_oid } from '../catalog/namespace.ts';
import { RunObjectPostAlterHook, RunObjectPostCreateHook, object_access_hook } from '../catalog/objectaccess.ts';
import { InvalidObjectAddress, get_relkind_objtype } from '../catalog/objectaddress.ts';
import { find_all_inheritors } from '../catalog/pg_inherits.ts';
import { GetAllSchemaPublicationRelations, GetExcludedPublicationTables, GetIncludedPublicationRelations, GetPubPartitionOptionRelations, GetPublication, GetPublicationSchemas, GetSchemaPublicationRelations, GetTopMostAncestorInPublication, check_and_fetch_column_list, is_schema_publication, is_table_publication, pub_collist_to_bitmapset, pub_collist_validate, publication_add_relation, publication_add_schema } from '../catalog/pg_publication.ts';
import { changeDependencyOnOwner, recordDependencyOnOwner } from '../catalog/pg_shdepend.ts';
import { defGetBoolean, defGetString, errorConflictingDefElem } from './define.ts';
import { EventTriggerCollectSimpleCommand } from './event_trigger.ts';
import { bms_equal, bms_free, bms_is_member, bms_next_member } from '../nodes/bitmapset.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { equal } from '../nodes/equalfuncs.ts';
import { lappend, lappend_oid, list_append_unique_oid, list_concat, list_concat_unique_oid, list_difference_oid, list_free, list_free_deep, list_member_oid } from '../nodes/list.ts';
import { check_functions_in_node, exprCollation, exprInputCollation, exprLocation, exprType, expression_tree_walker_impl } from '../nodes/nodeFuncs.ts';
import { stringToNode } from '../nodes/read.ts';
import { transformWhereClause } from '../parser/parse_clause.ts';
import { assign_expr_collations } from '../parser/parse_collate.ts';
import { free_parsestate, make_parsestate, parser_errposition } from '../parser/parse_node.ts';
import { addNSItemToQuery, addRangeTableEntryForRelation } from '../parser/parse_relation.ts';
import { expand_generated_columns_in_expr } from '../rewrite/rewriteHandler.ts';
import { LockDatabaseObject } from '../storage/lmgr/lmgr.ts';
import { check_can_set_role } from '../utils/adt/acl.ts';
import { namein } from '../utils/adt/name.ts';
import { SplitIdentifierString, text_to_cstring } from '../utils/adt/varlena.ts';
import { CacheInvalidateRelSync, CacheInvalidateRelSyncAll, CacheInvalidateRelcacheAll, CacheInvalidateRelcacheByRelid } from '../utils/cache/inval.ts';
import { func_volatile, get_attname, get_attnum, get_database_name, get_namespace_name, get_rel_name, get_rel_relkind } from '../utils/cache/lsyscache.ts';
import { RelationGetIndexAttrBitmap } from '../utils/cache/relcache.ts';
import { GetSysCacheOid, ReleaseSysCache, SearchSysCache1, SearchSysCache2, SearchSysCacheCopy, SearchSysCacheExists, SysCacheGetAttr } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errdetail_internal, errhint, errmsg } from '../utils/error/elog.ts';
import { DirectFunctionCall1Coll } from '../utils/fmgr/fmgr.ts';
import { MyDatabaseId } from '../utils/init/globals.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { superuser, superuser_arg } from '../utils/misc/superuser.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../include/access/sysattr.ts';
import { FirstNormalObjectId } from '../../include/access/transam.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { WAL_LEVEL_REPLICA } from '../../include/access/xlog.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { ATTRIBUTE_GENERATED_STORED, ATTRIBUTE_GENERATED_VIRTUAL } from '../../include/catalog/pg_attribute_d.ts';
import { RELKIND_PARTITIONED_TABLE, REPLICA_IDENTITY_FULL, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { DatabaseRelationId } from '../../include/catalog/pg_database_d.ts';
import { NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { PROVOLATILE_IMMUTABLE } from '../../include/catalog/pg_proc_d.ts';
import { FormData_pg_publication, PUBLICATION_PART_ALL, PUBLICATION_PART_ROOT, PublicationActions, PublicationRelInfo } from '../../include/catalog/pg_publication.ts';
import { Anum_pg_publication_oid, Anum_pg_publication_puballsequences, Anum_pg_publication_puballtables, Anum_pg_publication_pubdelete, Anum_pg_publication_pubgencols, Anum_pg_publication_pubinsert, Anum_pg_publication_pubname, Anum_pg_publication_pubowner, Anum_pg_publication_pubtruncate, Anum_pg_publication_pubupdate, Anum_pg_publication_pubviaroot, PUBLISH_GENCOLS_NONE, PUBLISH_GENCOLS_STORED, PublicationObjectIndexId, PublicationRelationId } from '../../include/catalog/pg_publication_d.ts';
import { FormData_pg_publication_namespace } from '../../include/catalog/pg_publication_namespace.ts';
import { PublicationNamespaceRelationId } from '../../include/catalog/pg_publication_namespace_d.ts';
import { FormData_pg_publication_rel } from '../../include/catalog/pg_publication_rel.ts';
import { Anum_pg_publication_rel_prattrs, Anum_pg_publication_rel_prqual, PublicationRelRelationId } from '../../include/catalog/pg_publication_rel_d.ts';
import { NAMESPACEOID, PUBLICATIONNAME, PUBLICATIONNAMESPACE, PUBLICATIONNAMESPACEMAP, PUBLICATIONOID, PUBLICATIONREL, PUBLICATIONRELMAP } from '../../include/catalog/syscache_ids.ts';
import { MAX_RELCACHE_INVAL_MSGS } from '../../include/commands/publicationcmds.ts';
import { T_ArrayExpr, T_BoolExpr, T_BooleanTest, T_CaseExpr, T_CaseTestExpr, T_CoalesceExpr, T_CollateExpr, T_Const, T_DistinctExpr, T_FuncExpr, T_List, T_MinMaxExpr, T_NullIfExpr, T_NullTest, T_OpExpr, T_RelabelType, T_RowCompareExpr, T_RowExpr, T_ScalarArrayOpExpr, T_Var, T_XmlExpr } from '../../include/nodes/nodes.ts';
import { ACL_CREATE, AP_AddObjects, AP_DropObjects, AP_SetObjects, DROP_CASCADE, OBJECT_DATABASE, OBJECT_PUBLICATION, PUBLICATIONOBJ_EXCEPT_TABLE, PUBLICATIONOBJ_TABLE, PUBLICATIONOBJ_TABLES_IN_CUR_SCHEMA, PUBLICATIONOBJ_TABLES_IN_SCHEMA } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { EXPR_KIND_WHERE } from '../../include/parser/parse_node.ts';
import { AccessExclusiveLock, AccessShareLock, NoLock, RowExclusiveLock, ShareUpdateExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_NOT_OWNER, ACLCHECK_OK } from '../../include/utils/acl.ts';
import { INDEX_ATTR_BITMAP_IDENTITY_KEY } from '../../include/utils/relcache.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, assignAs, byteBox, cloneAs, elemAt, fillAs, newArray, padArray, toInt16 } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, CharGetDatum, DatumGetPointer, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { Publication } from '../../include/catalog/pg_publication.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { AlterPublicationStmt, CreatePublicationStmt, DefElem, PublicationObjSpec, PublicationTable } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { OpExpr, RowCompareExpr, ScalarArrayOpExpr, Var } from '../../include/nodes/primnodes.ts';
import type { ParseNamespaceItem, ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/**
 * Information used to validate the columns in the row filter expression. See
 * contain_invalid_rfcolumn_walker for details.
 */
export class rf_context extends Struct {
  /** bitset of replica identity columns */
  bms_replident: Bitmapset = null;
  pubviaroot: boolean = false;
  /** relid of the relation */
  relid: Oid = 0;
  /** relid of the parent relation */
  parentid: Oid = 0;
  $copy(s: any): void { this.bms_replident = s.bms_replident; this.pubviaroot = s.pubviaroot; this.relid = s.relid; this.parentid = s.parentid; }
  $clear(): void { this.bms_replident = null; this.pubviaroot = false; this.relid = 0; this.parentid = 0; }
  static at(p: rf_context, i: number): rf_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["bms_replident", 0, "ptr", 0], ["pubviaroot", 8, "bool", 0], ["relid", 12, "u32", 0], ["parentid", 16, "u32", 0]];
}

/** For error reports. */
const $c = 'publicationcmds.c';

// Information used to validate the columns in the row filter expression. See
// contain_invalid_rfcolumn_walker for details.

// bitset of replica identity columns

// true if we are validating the parent
// relation's row filter

// relid of the relation

/** relid of the parent relation */
export function parse_publication_options(pstate: ParseState, options: List, publish_given: Arr<boolean>, pubactions: PublicationActions, publish_via_partition_root_given: Arr<boolean>, publish_via_partition_root: Arr<boolean>, publish_generated_columns_given: Arr<boolean>, publish_generated_columns: Ptr): void {
  let lc: ListCell = null;
  publish_given[0] = false;
  publish_via_partition_root_given[0] = false;
  publish_generated_columns_given[0] = false;
  // defaults
  pubactions.pubinsert = true;
  pubactions.pubupdate = true;
  pubactions.pubdelete = true;
  pubactions.pubtruncate = true;
  publish_via_partition_root[0] = false;
  publish_generated_columns.$m.i8[publish_generated_columns.$o] = PUBLISH_GENCOLS_NONE;
  // Parse options
  for (let lc__state = { l: options, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const defel: DefElem = lc.ptr_value;
    if (strcmp(defel.defname, $("publish")) === 0) {
      let publish: Ptr = null;
      const publish_list = [null] as Arr<List>;
      let lc2: ListCell = null;
      if (publish_given[0]) {
        errorConflictingDefElem(defel, pstate);
      }
      // If publish option was given only the explicitly listed actions
      // should be published.
      pubactions.pubinsert = false;
      pubactions.pubupdate = false;
      pubactions.pubdelete = false;
      pubactions.pubtruncate = false;
      publish_given[0] = true;
      // SplitIdentifierString destructively modifies its input, so make
      // a copy so we don't modify the memory of the executing statement
      publish = pstrdup(defGetString(defel));
      if (!SplitIdentifierString(publish, 44 /* ',' */, publish_list)) {
        throw ereport(21, $c, 132, 'parse_publication_options')(errcode(16801924), errmsg("invalid list syntax in parameter \"%s\"", "publish"));
      }
      // Process the option list.
      for (let lc2__state = { l: publish_list[0], i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
        const publish_opt: Ptr = lc2.ptr_value;
        if (strcmp(publish_opt, $("insert")) === 0) {
          pubactions.pubinsert = true;
        } else if (strcmp(publish_opt, $("update")) === 0) {
          pubactions.pubupdate = true;
        } else if (strcmp(publish_opt, $("delete")) === 0) {
          pubactions.pubdelete = true;
        } else if (strcmp(publish_opt, $("truncate")) === 0) {
          pubactions.pubtruncate = true;
        } else {
          throw ereport(21, $c, 151, 'parse_publication_options')(errcode(16801924), errmsg("unrecognized value for publication option \"%s\": \"%s\"", "publish", publish_opt));
        }
      }
    } else if (strcmp(defel.defname, $("publish_via_partition_root")) === 0) {
      if (publish_via_partition_root_given[0]) {
        errorConflictingDefElem(defel, pstate);
      }
      publish_via_partition_root_given[0] = true;
      publish_via_partition_root[0] = defGetBoolean(defel);
    } else if (strcmp(defel.defname, $("publish_generated_columns")) === 0) {
      if (publish_generated_columns_given[0]) {
        errorConflictingDefElem(defel, pstate);
      }
      publish_generated_columns_given[0] = true;
      publish_generated_columns.$m.i8[publish_generated_columns.$o] = defGetGeneratedColsOption(defel);
    } else {
      throw ereport(21, $c, 172, 'parse_publication_options')(errcode(16801924), errmsg("unrecognized publication parameter: \"%s\"", defel.defname));
    }
  }
}

/**
 * Convert the PublicationObjSpecType list into schema oid list and
 * PublicationTable list.
 */
export function ObjectsInPublicationToOids(pubobjspec_list: List, pstate: ParseState, rels: Arr<List>, exceptrels: Arr<List>, schemas: Arr<List>): void {
  let cell: ListCell = null;
  let pubobj: PublicationObjSpec = null;
  if (pubobjspec_list === null) {
    return;
  }
  for (let cell__state = { l: pubobjspec_list, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    let schemaid: Oid = 0;
    let search_path: List = null;
    pubobj = cell.ptr_value;
    switch (pubobj.pubobjtype) {
      case PUBLICATIONOBJ_EXCEPT_TABLE:
        pubobj.pubtable.except = true;
        exceptrels[0] = lappend(exceptrels[0], pubobj.pubtable);
        break;
      case PUBLICATIONOBJ_TABLE:
        pubobj.pubtable.except = false;
        rels[0] = lappend(rels[0], pubobj.pubtable);
        break;
      case PUBLICATIONOBJ_TABLES_IN_SCHEMA:
        schemaid = get_namespace_oid(pubobj.name, false);
        // Filter out duplicates if user specifies "sch1, sch1"
        schemas[0] = list_append_unique_oid(schemas[0], schemaid);
        break;
      case PUBLICATIONOBJ_TABLES_IN_CUR_SCHEMA:
        search_path = fetch_search_path(false);
        if (search_path === null) {
          // nothing valid in search_path?
          throw ereport(21, $c, 218, 'ObjectsInPublicationToOids')(errcode(1411), errmsg("no schema has been selected for CURRENT_SCHEMA"));
        }
        schemaid = list_nth_cell(search_path, 0).oid_value;
        list_free(search_path);
        // Filter out duplicates if user specifies "sch1, sch1"
        schemas[0] = list_append_unique_oid(schemas[0], schemaid);
        break;
      default:
        // shouldn't happen
        throw elog(21, $c, 230, 'ObjectsInPublicationToOids')("invalid publication object type %d", pubobj.pubobjtype);
        break;
    }
  }
}

/**
 * Returns true if any of the columns used in the row filter WHERE expression is
 * not part of REPLICA IDENTITY, false otherwise.
 */
export function contain_invalid_rfcolumn_walker(node: Node, context: rf_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Var) {
    const var_: Var = node as any as Var;
    let attnum: AttrNumber = var_.varattno;
    // If pubviaroot is true, we are validating the row filter of the
    // parent table, but the bitmap contains the replica identity
    // information of the child table. So, get the column number of the
    // child table as parent and child column order could be different.
    if (context.pubviaroot) {
      const colname: Ptr = get_attname(context.parentid, attnum, false);
      attnum = get_attnum(context.relid, colname);
    }
    if (!bms_is_member(attnum - FirstLowInvalidHeapAttributeNumber, context.bms_replident)) {
      return true;
    }
  }
  return expression_tree_walker_impl(node, contain_invalid_rfcolumn_walker as any, context);
}

/**
 * Check if all columns referenced in the filter expression are part of the
 * REPLICA IDENTITY index or not.
 *
 * Returns true if any invalid column is found.
 */
export function pub_rf_contains_invalid_column(pubid: Oid, relation: RelationData, ancestors: List, pubviaroot: boolean): boolean {
  let rftuple: HeapTupleData = null;
  const relid: Oid = relation.rd_id;
  let publish_as_relid: Oid = relation.rd_id;
  let result: boolean = false;
  let rfdatum: Datum = 0;
  const rfisnull = [false];
  // FULL means all columns are in the REPLICA IDENTITY, so all columns are
  // allowed in the row filter and we can skip the validation.
  if (relation.rd_rel.relreplident === REPLICA_IDENTITY_FULL) {
    return false;
  }
  // For a partition, if pubviaroot is true, find the topmost ancestor that
  // is published via this publication as we need to use its row filter
  // expression to filter the partition's changes.
  //
  // Note that even though the row filter used is for an ancestor, the
  // REPLICA IDENTITY used will be for the actual child table.
  if (pubviaroot && relation.rd_rel.relispartition) {
    publish_as_relid = GetTopMostAncestorInPublication(pubid, ancestors, null);
    if (publish_as_relid === 0) {
      publish_as_relid = relid;
    }
  }
  rftuple = SearchSysCache2(PUBLICATIONRELMAP, ObjectIdGetDatum(publish_as_relid), ObjectIdGetDatum(pubid));
  if (rftuple === null) {
    return false;
  }
  rfdatum = SysCacheGetAttr(PUBLICATIONRELMAP, rftuple, Anum_pg_publication_rel_prqual, rfisnull);
  if (!rfisnull[0]) {
    let rfnode: Node = null;
    let bms: Bitmapset = null;
    const context = new rf_context();
    context.pubviaroot = pubviaroot;
    context.parentid = publish_as_relid;
    context.relid = relid;
    // Remember columns that are part of the REPLICA IDENTITY
    bms = RelationGetIndexAttrBitmap(relation, INDEX_ATTR_BITMAP_IDENTITY_KEY);
    context.bms_replident = bms;
    rfnode = stringToNode(text_to_cstring(DatumGetPointer(rfdatum)));
    result = contain_invalid_rfcolumn_walker(rfnode, context);
  }
  ReleaseSysCache(rftuple);
  return result;
}

/**
 * Check for invalid columns in the publication table definition.
 *
 * This function evaluates two conditions:
 *
 * 1. Ensures that all columns referenced in the REPLICA IDENTITY are covered
 *    by the column list. If any column is missing, *invalid_column_list is set
 *    to true.
 * 2. Ensures that all the generated columns referenced in the REPLICA IDENTITY
 *    are published, either by being explicitly named in the column list or, if
 *    no column list is specified, by setting the option
 *    publish_generated_columns to stored. If any unpublished
 *    generated column is found, *invalid_gen_col is set to true.
 *
 * Returns true if any of the above conditions are not met.
 */
export function pub_contains_invalid_column(pubid: Oid, relation: RelationData, ancestors: List, pubviaroot: boolean, pubgencols_type: number, invalid_column_list: Arr<boolean>, invalid_gen_col: Arr<boolean>): boolean {
  const relid: Oid = relation.rd_id;
  let publish_as_relid: Oid = relation.rd_id;
  let idattrs: Bitmapset = null;
  const columns = [null] as Arr<Bitmapset>;
  const desc: TupleDescData = relation.rd_att;
  let pub: Publication = null;
  let x: number = 0;
  invalid_column_list[0] = false;
  invalid_gen_col[0] = false;
  // For a partition, if pubviaroot is true, find the topmost ancestor that
  // is published via this publication as we need to use its column list for
  // the changes.
  //
  // Note that even though the column list used is for an ancestor, the
  // REPLICA IDENTITY used will be for the actual child table.
  if (pubviaroot && relation.rd_rel.relispartition) {
    publish_as_relid = GetTopMostAncestorInPublication(pubid, ancestors, null);
    if (publish_as_relid === 0) {
      publish_as_relid = relid;
    }
  }
  // Fetch the column list
  pub = GetPublication(pubid);
  check_and_fetch_column_list(pub, publish_as_relid, null, columns);
  if (relation.rd_rel.relreplident === REPLICA_IDENTITY_FULL) {
    // With REPLICA IDENTITY FULL, no column list is allowed.
    invalid_column_list[0] = columns[0] !== null;
    // As we don't allow a column list with REPLICA IDENTITY FULL, the
    // publish_generated_columns option must be set to stored if the table
    // has any stored generated columns.
    if (pubgencols_type !== PUBLISH_GENCOLS_STORED && relation.rd_att.constr !== null && relation.rd_att.constr.has_generated_stored) {
      invalid_gen_col[0] = true;
    }
    // Virtual generated columns are currently not supported for logical
    // replication at all.
    if (relation.rd_att.constr !== null && relation.rd_att.constr.has_generated_virtual) {
      invalid_gen_col[0] = true;
    }
    if (invalid_gen_col[0] && invalid_column_list[0]) {
      return true;
    }
  }
  // Remember columns that are part of the REPLICA IDENTITY
  idattrs = RelationGetIndexAttrBitmap(relation, INDEX_ATTR_BITMAP_IDENTITY_KEY);
  // Attnums in the bitmap returned by RelationGetIndexAttrBitmap are offset
  // (to handle system columns the usual way), while column list does not
  // use offset, so we can't do bms_is_subset(). Instead, we have to loop
  // over the idattrs and check all of them are in the list.
  x = -1;
  while ((x = bms_next_member(idattrs, x)) >= 0) {
    let attnum: AttrNumber = toInt16(x + FirstLowInvalidHeapAttributeNumber);
    const att: FormData_pg_attribute = TupleDescAttr(desc, attnum - 1);
    if (columns[0] === null) {
      // The publish_generated_columns option must be set to stored if
      // the REPLICA IDENTITY contains any stored generated column.
      if (att.attgenerated === ATTRIBUTE_GENERATED_STORED && pubgencols_type !== PUBLISH_GENCOLS_STORED) {
        invalid_gen_col[0] = true;
        break;
      }
      // The equivalent setting for virtual generated columns does not
      // exist yet.
      if (att.attgenerated === ATTRIBUTE_GENERATED_VIRTUAL) {
        invalid_gen_col[0] = true;
        break;
      }
      // Skip validating the column list since it is not defined
      continue;
    }
    // If pubviaroot is true, we are validating the column list of the
    // parent table, but the bitmap contains the replica identity
    // information of the child table. The parent/child attnums may not
    // match, so translate them to the parent - get the attname from the
    // child, and look it up in the parent.
    if (pubviaroot) {
      // attribute name in the child table
      const colname: Ptr = get_attname(relid, attnum, false);
      // Determine the attnum for the attribute name in parent (we are
      // using the column list defined on the parent).
      attnum = get_attnum(publish_as_relid, colname);
    }
    // replica identity column, not covered by the column list
    invalid_column_list[0] = (+invalid_column_list[0] | +!bms_is_member(attnum, columns[0])) !== 0;
    if (invalid_column_list[0] && invalid_gen_col[0]) {
      break;
    }
  }
  bms_free(columns[0]);
  bms_free(idattrs);
  return invalid_column_list[0] || invalid_gen_col[0];
}

/**
 * Invalidate entries in the RelationSyncCache for relations included in the
 * specified publication, either via FOR TABLE or FOR TABLES IN SCHEMA.
 *
 * If 'puballtables' is true, invalidate all cache entries.
 */
export function InvalidatePubRelSyncCache(pubid: Oid, puballtables: boolean): void {
  if (puballtables) {
    CacheInvalidateRelSyncAll();
  } else {
    let relids: List = null;
    let schemarelids: List = null;
    // For partitioned tables, we must invalidate all partitions and
    // itself. WAL records for INSERT/UPDATE/DELETE specify leaf tables as
    // a target. However, WAL records for TRUNCATE specify both a root and
    // its leaves.
    relids = GetIncludedPublicationRelations(pubid, PUBLICATION_PART_ALL);
    schemarelids = GetAllSchemaPublicationRelations(pubid, PUBLICATION_PART_ALL);
    relids = list_concat_unique_oid(relids, schemarelids);
    // Invalidate the relsyncache
    {
      let relid: Oid = 0;
      let relid__outerloop: Oid = 1;
      for (; relid__outerloop; relid__outerloop = 0) {
        for (let relid__state = { l: relids, i: 0 } as ForEachState; relid__state.l !== null && relid__state.i < relid__state.l.length && (relid = ListCell.at(relid__state.l.elements, relid__state.i).oid_value, true); relid__state.i++) {
          CacheInvalidateRelSync(relid);
        }
      }
    }
  }
  return;
}

/** check_functions_in_node callback */
export function contain_mutable_or_user_functions_checker(func_id: Oid, context: any): boolean {
  return func_volatile(func_id) !== PROVOLATILE_IMMUTABLE || func_id >= FirstNormalObjectId;
}

/**
 * The row filter walker checks if the row filter expression is a "simple
 * expression".
 *
 * It allows only simple or compound expressions such as:
 * - (Var Op Const)
 * - (Var Op Var)
 * - (Var Op Const) AND/OR (Var Op Const)
 * - etc
 * (where Var is a column of the table this filter belongs to)
 *
 * The simple expression has the following restrictions:
 * - User-defined operators are not allowed;
 * - User-defined functions are not allowed;
 * - User-defined types are not allowed;
 * - User-defined collations are not allowed;
 * - Non-immutable built-in functions are not allowed;
 * - System columns are not allowed.
 *
 * NOTES
 *
 * We don't allow user-defined functions/operators/types/collations because
 * (a) if a user drops a user-defined object used in a row filter expression or
 * if there is any other error while using it, the logical decoding
 * infrastructure won't be able to recover from such an error even if the
 * object is recreated again because a historic snapshot is used to evaluate
 * the row filter;
 * (b) a user-defined function can be used to access tables that could have
 * unpleasant results because a historic snapshot is used. That's why only
 * immutable built-in functions are allowed in row filter expressions.
 *
 * We don't allow system columns because currently, we don't have that
 * information in the tuple passed to downstream. Also, as we don't replicate
 * those to subscribers, there doesn't seem to be a need for a filter on those
 * columns.
 *
 * We can allow other node types after more analysis and testing.
 */
export function check_simple_rowfilter_expr_walker(node: Node, pstate: ParseState): boolean {
  let errdetail_msg: Ptr = null;
  if (node === null) {
    return false;
  }
  switch (node.type) {
    case T_Var:
      // System columns are not allowed.
      if ((node as any as Var).varattno < InvalidAttrNumber) {
        errdetail_msg = $("System columns are not allowed.");
      }
      break;
    case T_OpExpr:
    case T_DistinctExpr:
    case T_NullIfExpr:
      // OK, except user-defined operators are not allowed.
      if ((node as any as OpExpr).opno >= FirstNormalObjectId) {
        errdetail_msg = $("User-defined operators are not allowed.");
      }
      break;
    case T_ScalarArrayOpExpr:
      // OK, except user-defined operators are not allowed.
      if ((node as any as ScalarArrayOpExpr).opno >= FirstNormalObjectId) {
        errdetail_msg = $("User-defined operators are not allowed.");
      }
      // We don't need to check the hashfuncid and negfuncid of
      // ScalarArrayOpExpr as those functions are only built for a
      // subquery.
      break;
    case T_RowCompareExpr:
      {
        let opid: ListCell = null;
        // OK, except user-defined operators are not allowed.
        for (let opid__state = { l: (node as any as RowCompareExpr).opnos, i: 0 } as ForEachState; opid__state.l !== null && opid__state.i < opid__state.l.length ? (opid = ListCell.at(opid__state.l.elements, opid__state.i), 1) : (opid = null, 0); opid__state.i++) {
          if (opid.oid_value >= FirstNormalObjectId) {
            errdetail_msg = $("User-defined operators are not allowed.");
            break;
          }
        }
      }
      break;
    case T_Const:
    case T_FuncExpr:
    case T_BoolExpr:
    case T_RelabelType:
    case T_CollateExpr:
    case T_CaseExpr:
    case T_CaseTestExpr:
    case T_ArrayExpr:
    case T_RowExpr:
    case T_CoalesceExpr:
    case T_MinMaxExpr:
    case T_XmlExpr:
    case T_NullTest:
    case T_BooleanTest:
    case T_List:
      // OK, supported
      break;
    default:
      errdetail_msg = $("Only columns, constants, built-in operators, built-in data types, built-in collations, and immutable built-in functions are allowed.");
      break;
  }
  // For all the supported nodes, if we haven't already found a problem,
  // check the types, functions, and collations used in it.  We check List
  // by walking through each element.
  if (errdetail_msg === null && node.type !== T_List) {
    if (exprType(node) >= FirstNormalObjectId) {
      errdetail_msg = $("User-defined types are not allowed.");
    } else if (check_functions_in_node(node, contain_mutable_or_user_functions_checker, pstate)) {
      errdetail_msg = $("User-defined or built-in mutable functions are not allowed.");
    } else if (exprCollation(node) >= FirstNormalObjectId || exprInputCollation(node) >= FirstNormalObjectId) {
      errdetail_msg = $("User-defined collations are not allowed.");
    }
  }
  // If we found a problem in this node, throw error now. Otherwise keep
  // going.
  if (errdetail_msg) {
    throw ereport(21, $c, 680, 'check_simple_rowfilter_expr_walker')(errcode(1088), errmsg("invalid publication WHERE expression"), errdetail_internal("%s", errdetail_msg), parser_errposition(pstate, exprLocation(node)));
  }
  return expression_tree_walker_impl(node, check_simple_rowfilter_expr_walker as any, pstate);
}

/**
 * Check if the row filter expression is a "simple expression".
 *
 * See check_simple_rowfilter_expr_walker for details.
 */
export function check_simple_rowfilter_expr(node: Node, pstate: ParseState): boolean {
  return check_simple_rowfilter_expr_walker(node, pstate);
}

/**
 * Transform the publication WHERE expression for all the relations in the list,
 * ensuring it is coerced to boolean and necessary collation information is
 * added if required, and add a new nsitem/RTE for the associated relation to
 * the ParseState's namespace list.
 *
 * Also check the publication row filter expression and throw an error if
 * anything not permitted or unexpected is encountered.
 */
export function TransformPubWhereClauses(tables: List, queryString: Ptr, pubviaroot: boolean): void {
  let lc: ListCell = null;
  for (let lc__state = { l: tables, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let nsitem: ParseNamespaceItem = null;
    let whereclause: Node = null;
    let pstate: ParseState = null;
    const pri: PublicationRelInfo = lc.ptr_value;
    if (pri.whereClause === null) {
      continue;
    }
    // If the publication doesn't publish changes via the root partitioned
    // table, the partition's row filter will be used. So disallow using
    // WHERE clause on partitioned table in this case.
    if (!pubviaroot && pri.relation.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
      throw ereport(21, $c, 733, 'TransformPubWhereClauses')(errcode(50856066), errmsg("cannot use publication WHERE clause for relation \"%s\"", pri.relation.rd_rel.relname.data), errdetail("WHERE clause cannot be used for a partitioned table when %s is false.", "publish_via_partition_root"));
    }
    // A fresh pstate is required so that we only have "this" table in its
    // rangetable
    pstate = make_parsestate(null);
    pstate.p_sourcetext = queryString;
    nsitem = addRangeTableEntryForRelation(pstate, pri.relation, AccessShareLock, null, false, false);
    addNSItemToQuery(pstate, nsitem, false, true, true);
    whereclause = transformWhereClause(pstate, copyObjectImpl(pri.whereClause), EXPR_KIND_WHERE, $("PUBLICATION WHERE"));
    // Fix up collation information
    assign_expr_collations(pstate, whereclause);
    whereclause = expand_generated_columns_in_expr(whereclause, pri.relation, 1);
    // We allow only simple expressions in row filters. See
    // check_simple_rowfilter_expr_walker.
    check_simple_rowfilter_expr(whereclause, pstate);
    free_parsestate(pstate);
    pri.whereClause = whereclause;
  }
}

/**
 * Given a list of tables that are going to be added to a publication,
 * verify that they fulfill the necessary preconditions, namely: no tables
 * have a column list if any schema is published; and partitioned tables do
 * not have column lists if publish_via_partition_root is not set.
 *
 * 'publish_schema' indicates that the publication contains any TABLES IN
 * SCHEMA elements (newly added in this command, or preexisting).
 * 'pubviaroot' is the value of publish_via_partition_root.
 */
export function CheckPubRelationColumnList(pubname: Ptr, tables: List, publish_schema: boolean, pubviaroot: boolean): void {
  let lc: ListCell = null;
  for (let lc__state = { l: tables, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const pri: PublicationRelInfo = lc.ptr_value;
    if (pri.columns === null) {
      continue;
    }
    // Disallow specifying column list if any schema is in the
    // publication.
    //
    // XXX We could instead just forbid the case when the publication
    // tries to publish the table with a column list and a schema for that
    // table. However, if we do that then we need a restriction during
    // ALTER TABLE ... SET SCHEMA to prevent such a case which doesn't
    // seem to be a good idea.
    if (publish_schema) {
      throw ereport(21, $c, 808, 'CheckPubRelationColumnList')(errcode(50856066), errmsg("cannot use column list for relation \"%s.%s\" in publication \"%s\"", get_namespace_name(pri.relation.rd_rel.relnamespace), pri.relation.rd_rel.relname.data, pubname), errdetail("Column lists cannot be specified in publications containing FOR TABLES IN SCHEMA elements."));
    }
    // If the publication doesn't publish changes via the root partitioned
    // table, the partition's column list will be used. So disallow using
    // a column list on the partitioned table in this case.
    if (!pubviaroot && pri.relation.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
      throw ereport(21, $c, 822, 'CheckPubRelationColumnList')(errcode(50856066), errmsg("cannot use column list for relation \"%s.%s\" in publication \"%s\"", get_namespace_name(pri.relation.rd_rel.relnamespace), pri.relation.rd_rel.relname.data, pubname), errdetail("Column lists cannot be specified for partitioned tables when %s is false.", "publish_via_partition_root"));
    }
  }
}

/** Create new publication. */
export function CreatePublication(pstate: ParseState, stmt: CreatePublicationStmt): ObjectAddress {
  let rel: RelationData = null;
  let puboid: Oid = 0;
  let tup: HeapTupleData = null;
  const publish_given = [false];
  const publish_via_partition_root_given = [false];
  const publish_via_partition_root = [false];
  const publish_generated_columns_given = [false];
  const publish_generated_columns = byteBox(0);
  let aclresult: AclResult = 0;
  const relations = [null] as Arr<List>;
  const exceptrelations = [null] as Arr<List>;
  const schemaidlist = [null] as Arr<List>;
  // must have CREATE privilege on database
  aclresult = object_aclcheck(DatabaseRelationId, MyDatabaseId, GetUserId(), 512n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_DATABASE, get_database_name(MyDatabaseId));
  }
  // FOR ALL TABLES and FOR ALL SEQUENCES requires superuser
  if (!superuser()) {
    if (stmt.for_all_tables || stmt.for_all_sequences) {
      throw ereport(21, $c, 865, 'CreatePublication')(errcode(16797828), errmsg("must be superuser to create a FOR ALL TABLES or ALL SEQUENCES publication"));
    }
  }
  rel = table_open(PublicationRelationId, RowExclusiveLock);
  // Check if name is used
  puboid = GetSysCacheOid(PUBLICATIONNAME, 1, CStringGetDatum(stmt.pubname), 0, 0, 0);
  if (puboid !== 0) {
    throw ereport(21, $c, 876, 'CreatePublication')(errcode(290948), errmsg("publication \"%s\" already exists", stmt.pubname));
  }
  const values = newArray<Datum>(11, 0);
  // Form a tuple.
  fillAs(values, "datum", 0, 88);
  const nulls = newArray(11, false);
  fillAs(nulls, "bool", 0, 11);
  values[Anum_pg_publication_pubname - 1] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(stmt.pubname));
  values[Anum_pg_publication_pubowner - 1] = ObjectIdGetDatum(GetUserId());
  const pubactions = new PublicationActions();
  parse_publication_options(pstate, stmt.options, publish_given, pubactions, publish_via_partition_root_given, publish_via_partition_root, publish_generated_columns_given, publish_generated_columns);
  if (stmt.for_all_sequences && (publish_given[0] || publish_via_partition_root_given[0] || publish_generated_columns_given[0])) {
    ereport(18, $c, 900, 'CreatePublication')?.(errcode(325), errmsg("publication parameters are not applicable to sequence synchronization and will be ignored for sequences"));
  }
  puboid = GetNewOidWithIndex(rel, PublicationObjectIndexId, Anum_pg_publication_oid);
  values[Anum_pg_publication_oid - 1] = ObjectIdGetDatum(puboid);
  values[Anum_pg_publication_puballtables - 1] = BoolGetDatum(stmt.for_all_tables);
  values[Anum_pg_publication_puballsequences - 1] = BoolGetDatum(stmt.for_all_sequences);
  values[Anum_pg_publication_pubinsert - 1] = BoolGetDatum(pubactions.pubinsert);
  values[Anum_pg_publication_pubupdate - 1] = BoolGetDatum(pubactions.pubupdate);
  values[Anum_pg_publication_pubdelete - 1] = BoolGetDatum(pubactions.pubdelete);
  values[Anum_pg_publication_pubtruncate - 1] = BoolGetDatum(pubactions.pubtruncate);
  values[Anum_pg_publication_pubviaroot - 1] = BoolGetDatum(publish_via_partition_root[0]);
  values[Anum_pg_publication_pubgencols - 1] = CharGetDatum(publish_generated_columns.$m.i8[publish_generated_columns.$o]);
  tup = heap_form_tuple(rel.rd_att, values, nulls);
  // Insert tuple into catalog.
  CatalogTupleInsert(rel, tup);
  heap_freetuple(tup);
  recordDependencyOnOwner(PublicationRelationId, puboid, GetUserId());
  const myself = new ObjectAddress();
  myself.classId = 6104;
  myself.objectId = puboid;
  myself.objectSubId = 0;
  // Make the changes visible.
  CommandCounterIncrement();
  // Associate objects with the publication.
  ObjectsInPublicationToOids(stmt.pubobjects, pstate, relations, exceptrelations, schemaidlist);
  if (stmt.for_all_tables) {
    // Process EXCEPT table list
    if (exceptrelations[0] !== null) {
      let rels: List = null;
      rels = OpenTableList(exceptrelations[0]);
      PublicationAddTables(puboid, rels, true, null);
      CloseTableList(rels);
    }
    // Invalidate relcache so that publication info is rebuilt. Sequences
    // publication doesn't require invalidation, as replica identity
    // checks don't apply to them.
    CacheInvalidateRelcacheAll();
  } else if (!stmt.for_all_sequences) {
    // FOR TABLES IN SCHEMA requires superuser
    if (schemaidlist[0] !== null && !superuser()) {
      throw ereport(21, $c, 964, 'CreatePublication')(errcode(16797828), errmsg("must be superuser to create FOR TABLES IN SCHEMA publication"));
    }
    if (relations[0] !== null) {
      let rels: List = null;
      rels = OpenTableList(relations[0]);
      TransformPubWhereClauses(rels, pstate.p_sourcetext, publish_via_partition_root[0]);
      CheckPubRelationColumnList(stmt.pubname, rels, schemaidlist[0] !== null, publish_via_partition_root[0]);
      PublicationAddTables(puboid, rels, true, null);
      CloseTableList(rels);
    }
    if (schemaidlist[0] !== null) {
      // Schema lock is held until the publication is created to prevent
      // concurrent schema deletion.
      LockSchemaList(schemaidlist[0]);
      PublicationAddSchemas(puboid, schemaidlist[0], true, null);
    }
  }
  table_close(rel, RowExclusiveLock);
  if (object_access_hook) {
    RunObjectPostCreateHook(6104, puboid, 0, false);
  }
  // We don't need this warning message when wal_level >= 'replica' since
  // logical decoding is automatically enabled up on a logical slot
  // creation.
  if (wal_level < WAL_LEVEL_REPLICA) {
    ereport(19, $c, 1005, 'CreatePublication')?.(errcode(325), errmsg("logical decoding must be enabled to publish logical changes"), errhint("Before creating subscriptions, ensure that \"wal_level\" is set to \"replica\" or higher."));
  }
  return myself;
}

/** Change options of a publication. */
export function AlterPublicationOptions(pstate: ParseState, stmt: AlterPublicationStmt, rel: RelationData, tup: HeapTupleData): void {
  const publish_given = [false];
  const publish_via_partition_root_given = [false];
  const publish_via_partition_root = [false];
  const publish_generated_columns_given = [false];
  const publish_generated_columns = byteBox(0);
  let pubform: FormData_pg_publication = null;
  let root_relids: List = null;
  let lc: ListCell = null;
  pubform = FormData_pg_publication.of(GETSTRUCT(tup));
  const pubactions = new PublicationActions();
  parse_publication_options(pstate, stmt.options, publish_given, pubactions, publish_via_partition_root_given, publish_via_partition_root, publish_generated_columns_given, publish_generated_columns);
  if (pubform.puballsequences && (publish_given[0] || publish_via_partition_root_given[0] || publish_generated_columns_given[0])) {
    ereport(18, $c, 1047, 'AlterPublicationOptions')?.(errcode(325), errmsg("publication parameters are not applicable to sequence synchronization and will be ignored for sequences"));
  }
  // If the publication doesn't publish changes via the root partitioned
  // table, the partition's row filter and column list will be used. So
  // disallow using WHERE clause and column lists on partitioned table in
  // this case.
  if (!pubform.puballtables && publish_via_partition_root_given[0] && !publish_via_partition_root[0]) {
    root_relids = GetIncludedPublicationRelations(pubform.oid, PUBLICATION_PART_ROOT);
    for (let lc__state = { l: root_relids, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const relid: Oid = lc.oid_value;
      let rftuple: HeapTupleData = null;
      let relkind: number = 0;
      let relname: Ptr = null;
      let has_rowfilter: boolean = false;
      let has_collist: boolean = false;
      // Beware: we don't have lock on the relations, so cope silently
      // with the cache lookups returning NULL.
      rftuple = SearchSysCache2(PUBLICATIONRELMAP, ObjectIdGetDatum(relid), ObjectIdGetDatum(pubform.oid));
      if (rftuple === null) {
        continue;
      }
      has_rowfilter = !heap_attisnull(rftuple, Anum_pg_publication_rel_prqual, null);
      has_collist = !heap_attisnull(rftuple, Anum_pg_publication_rel_prattrs, null);
      if (!has_rowfilter && !has_collist) {
        ReleaseSysCache(rftuple);
        continue;
      }
      relkind = get_rel_relkind(relid);
      if (relkind !== RELKIND_PARTITIONED_TABLE) {
        ReleaseSysCache(rftuple);
        continue;
      }
      relname = get_rel_name(relid);
      if (relname === null) {
        // table concurrently dropped
        ReleaseSysCache(rftuple);
        continue;
      }
      if (has_rowfilter) {
        throw ereport(21, $c, 1104, 'AlterPublicationOptions')(errcode(50856066), errmsg("cannot set parameter \"%s\" to false for publication \"%s\"", "publish_via_partition_root", stmt.pubname), errdetail("The publication contains a WHERE clause for partitioned table \"%s\", which is not allowed when \"%s\" is false.", relname, "publish_via_partition_root"));
      }
      throw ereport(21, $c, 1112, 'AlterPublicationOptions')(errcode(50856066), errmsg("cannot set parameter \"%s\" to false for publication \"%s\"", "publish_via_partition_root", stmt.pubname), errdetail("The publication contains a column list for partitioned table \"%s\", which is not allowed when \"%s\" is false.", relname, "publish_via_partition_root"));
    }
  }
  const values = newArray<Datum>(11, 0);
  // Everything ok, form a new tuple.
  fillAs(values, "datum", 0, 88);
  const nulls = newArray(11, false);
  fillAs(nulls, "bool", 0, 11);
  const replaces = newArray(11, false);
  fillAs(replaces, "bool", 0, 11);
  if (publish_given[0]) {
    values[Anum_pg_publication_pubinsert - 1] = BoolGetDatum(pubactions.pubinsert);
    replaces[Anum_pg_publication_pubinsert - 1] = true;
    values[Anum_pg_publication_pubupdate - 1] = BoolGetDatum(pubactions.pubupdate);
    replaces[Anum_pg_publication_pubupdate - 1] = true;
    values[Anum_pg_publication_pubdelete - 1] = BoolGetDatum(pubactions.pubdelete);
    replaces[Anum_pg_publication_pubdelete - 1] = true;
    values[Anum_pg_publication_pubtruncate - 1] = BoolGetDatum(pubactions.pubtruncate);
    replaces[Anum_pg_publication_pubtruncate - 1] = true;
  }
  if (publish_via_partition_root_given[0]) {
    values[Anum_pg_publication_pubviaroot - 1] = BoolGetDatum(publish_via_partition_root[0]);
    replaces[Anum_pg_publication_pubviaroot - 1] = true;
  }
  if (publish_generated_columns_given[0]) {
    values[Anum_pg_publication_pubgencols - 1] = CharGetDatum(publish_generated_columns.$m.i8[publish_generated_columns.$o]);
    replaces[Anum_pg_publication_pubgencols - 1] = true;
  }
  tup = heap_modify_tuple(tup, rel.rd_att, values, nulls, replaces);
  // Update the catalog.
  CatalogTupleUpdate(rel, tup.t_self, tup);
  CommandCounterIncrement();
  pubform = FormData_pg_publication.of(GETSTRUCT(tup));
  // Invalidate the relcache.
  if (pubform.puballtables) {
    CacheInvalidateRelcacheAll();
  } else {
    let relids: List = null;
    let schemarelids: List = null;
    // For any partitioned tables contained in the publication, we must
    // invalidate all partitions contained in the respective partition
    // trees, not just those explicitly mentioned in the publication.
    if (root_relids === null) {
      relids = GetIncludedPublicationRelations(pubform.oid, PUBLICATION_PART_ALL);
    } else {
      // We already got tables explicitly mentioned in the publication.
      // Now get all partitions for the partitioned table in the list.
      for (let lc__state = { l: root_relids, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        relids = GetPubPartitionOptionRelations(relids, PUBLICATION_PART_ALL, lc.oid_value);
      }
    }
    schemarelids = GetAllSchemaPublicationRelations(pubform.oid, PUBLICATION_PART_ALL);
    relids = list_concat_unique_oid(relids, schemarelids);
    InvalidatePublicationRels(relids);
  }
  const obj = new ObjectAddress();
  obj.classId = 6104;
  obj.objectId = pubform.oid;
  obj.objectSubId = 0;
  EventTriggerCollectSimpleCommand(cloneAs(ObjectAddress, obj), cloneAs(ObjectAddress, InvalidObjectAddress), stmt as any as Node);
  if (object_access_hook) {
    RunObjectPostAlterHook(6104, pubform.oid, 0, 0, false);
  }
}

/** Invalidate the relations. */
export function InvalidatePublicationRels(relids: List): void {
  // We don't want to send too many individual messages, at some point it's
  // cheaper to just reset whole relcache.
  if (list_length(relids) < MAX_RELCACHE_INVAL_MSGS) {
    let lc: ListCell = null;
    for (let lc__state = { l: relids, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      CacheInvalidateRelcacheByRelid(lc.oid_value);
    }
  } else {
    CacheInvalidateRelcacheAll();
  }
}

/** Add or remove table to/from publication. */
export function AlterPublicationTables(stmt: AlterPublicationStmt, tup: HeapTupleData, tables: List, queryString: Ptr, publish_schema: boolean): void {
  let rels: List = null;
  const pubform: FormData_pg_publication = FormData_pg_publication.of(GETSTRUCT(tup));
  const pubid: Oid = pubform.oid;
  // Nothing to do if no objects, except in SET: for that it is quite
  // possible that user has not specified any tables in which case we need
  // to remove all the existing tables.
  if (tables === null && stmt.action !== AP_SetObjects) {
    return;
  }
  rels = OpenTableList(tables);
  if (stmt.action === AP_AddObjects) {
    TransformPubWhereClauses(rels, queryString, pubform.pubviaroot);
    publish_schema = (+publish_schema | +is_schema_publication(pubid)) !== 0;
    CheckPubRelationColumnList(stmt.pubname, rels, publish_schema, pubform.pubviaroot);
    PublicationAddTables(pubid, rels, false, stmt);
  } else if (stmt.action === AP_DropObjects) {
    PublicationDropTables(pubid, rels, false);
  } else {
    // AP_SetObjects
    let oldrelids: List = null;
    let delrels: List = null;
    let oldlc: ListCell = null;
    if (stmt.for_all_tables || stmt.for_all_sequences) {
      // In FOR ALL TABLES mode, relations are tracked as exclusions
      // (EXCEPT clause). Fetch the current excluded relations so they
      // can be reconciled with the specified EXCEPT list.
      //
      // This applies only if the existing publication is already
      // defined as FOR ALL TABLES; otherwise, there are no exclusion
      // entries to process.
      if (pubform.puballtables) {
        oldrelids = GetExcludedPublicationTables(pubid, PUBLICATION_PART_ROOT);
      }
    } else {
      oldrelids = GetIncludedPublicationRelations(pubid, PUBLICATION_PART_ROOT);
      TransformPubWhereClauses(rels, queryString, pubform.pubviaroot);
      CheckPubRelationColumnList(stmt.pubname, rels, publish_schema, pubform.pubviaroot);
    }
    // To recreate the relation list for the publication, look for
    // existing relations that do not need to be dropped.
    for (let oldlc__state = { l: oldrelids, i: 0 } as ForEachState; oldlc__state.l !== null && oldlc__state.i < oldlc__state.l.length ? (oldlc = ListCell.at(oldlc__state.l.elements, oldlc__state.i), 1) : (oldlc = null, 0); oldlc__state.i++) {
      const oldrelid: Oid = oldlc.oid_value;
      let newlc: ListCell = null;
      let oldrel: PublicationRelInfo = null;
      let found: boolean = false;
      let rftuple: HeapTupleData = null;
      let oldrelwhereclause: Node = null;
      let oldcolumns: Bitmapset = null;
      // look up the cache for the old relmap
      rftuple = SearchSysCache2(PUBLICATIONRELMAP, ObjectIdGetDatum(oldrelid), ObjectIdGetDatum(pubid));
      // See if the existing relation currently has a WHERE clause or a
      // column list. We need to compare those too.
      if (rftuple !== null) {
        const isnull = [true];
        let whereClauseDatum: Datum = 0;
        let columnListDatum: Datum = 0;
        // Load the WHERE clause for this table.
        whereClauseDatum = SysCacheGetAttr(PUBLICATIONRELMAP, rftuple, Anum_pg_publication_rel_prqual, isnull);
        if (!isnull[0]) {
          oldrelwhereclause = stringToNode(text_to_cstring(DatumGetPointer(whereClauseDatum)));
        }
        // Transform the int2vector column list to a bitmap.
        columnListDatum = SysCacheGetAttr(PUBLICATIONRELMAP, rftuple, Anum_pg_publication_rel_prattrs, isnull);
        if (!isnull[0]) {
          oldcolumns = pub_collist_to_bitmapset(null, columnListDatum, null);
        }
        ReleaseSysCache(rftuple);
      }
      for (let newlc__state = { l: rels, i: 0 } as ForEachState; newlc__state.l !== null && newlc__state.i < newlc__state.l.length ? (newlc = ListCell.at(newlc__state.l.elements, newlc__state.i), 1) : (newlc = null, 0); newlc__state.i++) {
        let newpubrel: PublicationRelInfo = null;
        let newrelid: Oid = 0;
        let newcolumns: Bitmapset = null;
        newpubrel = newlc.ptr_value;
        newrelid = newpubrel.relation.rd_id;
        // Validate the column list.  If the column list or WHERE
        // clause changes, then the validation done here will be
        // duplicated inside PublicationAddTables().  The validation
        // is cheap enough that that seems harmless.
        newcolumns = pub_collist_validate(newpubrel.relation, newpubrel.columns);
        // Check if any of the new set of relations matches with the
        // existing relations in the publication. Additionally, if the
        // relation has an associated WHERE clause, check the WHERE
        // expressions also match. Same for the column list. Drop the
        // rest.
        if (newrelid === oldrelid) {
          if (equal(oldrelwhereclause, newpubrel.whereClause) && bms_equal(oldcolumns, newcolumns)) {
            found = true;
            break;
          }
        }
      }
      // Add the non-matched relations to a list so that they can be
      // dropped.
      if (!found) {
        oldrel = new PublicationRelInfo();
        oldrel.whereClause = null;
        oldrel.columns = null;
        oldrel.except = false;
        oldrel.relation = table_open(oldrelid, ShareUpdateExclusiveLock);
        delrels = lappend(delrels, oldrel);
      }
    }
    // And drop them.
    PublicationDropTables(pubid, delrels, true);
    // Don't bother calculating the difference for adding, we'll catch and
    // skip existing ones when doing catalog update.
    PublicationAddTables(pubid, rels, true, stmt);
    CloseTableList(delrels);
  }
  CloseTableList(rels);
}

/**
 * Alter the publication schemas.
 *
 * Add or remove schemas to/from publication.
 */
export function AlterPublicationSchemas(stmt: AlterPublicationStmt, tup: HeapTupleData, schemaidlist: List): void {
  const pubform: FormData_pg_publication = FormData_pg_publication.of(GETSTRUCT(tup));
  // Nothing to do if no objects, except in SET: for that it is quite
  // possible that user has not specified any schemas in which case we need
  // to remove all the existing schemas.
  if (schemaidlist === null && stmt.action !== AP_SetObjects) {
    return;
  }
  // Schema lock is held until the publication is altered to prevent
  // concurrent schema deletion.
  LockSchemaList(schemaidlist);
  if (stmt.action === AP_AddObjects) {
    let lc: ListCell = null;
    let reloids: List = null;
    reloids = GetIncludedPublicationRelations(pubform.oid, PUBLICATION_PART_ROOT);
    for (let lc__state = { l: reloids, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      let coltuple: HeapTupleData = null;
      coltuple = SearchSysCache2(PUBLICATIONRELMAP, ObjectIdGetDatum(lc.oid_value), ObjectIdGetDatum(pubform.oid));
      if (coltuple === null) {
        continue;
      }
      // Disallow adding schema if column list is already part of the
      // publication. See CheckPubRelationColumnList.
      if (!heap_attisnull(coltuple, Anum_pg_publication_rel_prattrs, null)) {
        throw ereport(21, $c, 1460, 'AlterPublicationSchemas')(errcode(50856066), errmsg("cannot add schema to publication \"%s\"", stmt.pubname), errdetail("Schemas cannot be added if any tables that specify a column list are already part of the publication."));
      }
      ReleaseSysCache(coltuple);
    }
    PublicationAddSchemas(pubform.oid, schemaidlist, false, stmt);
  } else if (stmt.action === AP_DropObjects) {
    PublicationDropSchemas(pubform.oid, schemaidlist, false);
  } else {
    // AP_SetObjects
    const oldschemaids: List = GetPublicationSchemas(pubform.oid);
    let delschemas: List = null;
    // Identify which schemas should be dropped
    delschemas = list_difference_oid(oldschemaids, schemaidlist);
    // Schema lock is held until the publication is altered to prevent
    // concurrent schema deletion.
    LockSchemaList(delschemas);
    // And drop them
    PublicationDropSchemas(pubform.oid, delschemas, true);
    // Don't bother calculating the difference for adding, we'll catch and
    // skip existing ones when doing catalog update.
    PublicationAddSchemas(pubform.oid, schemaidlist, true, stmt);
  }
}

/**
 * Check if relations and schemas can be in a given publication and throw
 * appropriate error if not.
 */
export function CheckAlterPublication(stmt: AlterPublicationStmt, tup: HeapTupleData, tables: List, schemaidlist: List): void {
  const pubform: FormData_pg_publication = FormData_pg_publication.of(GETSTRUCT(tup));
  if ((stmt.action === AP_AddObjects || stmt.action === AP_SetObjects) && schemaidlist !== null && !superuser()) {
    throw ereport(21, $c, 1510, 'CheckAlterPublication')(errcode(16797828), errmsg("must be superuser to add or set schemas"));
  }
  if (stmt.for_all_tables && !superuser()) {
    throw ereport(21, $c, 1515, 'CheckAlterPublication')(errcode(16797828), errmsg("must be superuser to set ALL TABLES"));
  }
  if (stmt.for_all_sequences && !superuser()) {
    throw ereport(21, $c, 1520, 'CheckAlterPublication')(errcode(16797828), errmsg("must be superuser to set ALL SEQUENCES"));
  }
  // Check that user is allowed to manipulate the publication tables in
  // schema
  if (schemaidlist !== null && (pubform.puballtables || pubform.puballsequences)) {
    if (pubform.puballtables && pubform.puballsequences) {
      throw ereport(21, $c, 1531, 'CheckAlterPublication')(errcode(325), errmsg("publication \"%s\" is defined as FOR ALL TABLES, ALL SEQUENCES", pubform.pubname.data), errdetail("Schemas cannot be added to or dropped from FOR ALL TABLES, ALL SEQUENCES publications."));
    } else if (pubform.puballtables) {
      throw ereport(21, $c, 1537, 'CheckAlterPublication')(errcode(325), errmsg("publication \"%s\" is defined as FOR ALL TABLES", pubform.pubname.data), errdetail("Schemas cannot be added to or dropped from FOR ALL TABLES publications."));
    } else {
      throw ereport(21, $c, 1543, 'CheckAlterPublication')(errcode(325), errmsg("publication \"%s\" is defined as FOR ALL SEQUENCES", pubform.pubname.data), errdetail("Schemas cannot be added to or dropped from FOR ALL SEQUENCES publications."));
    }
  }
  // Check that user is allowed to manipulate the publication tables.
  if (tables !== null && (pubform.puballtables || pubform.puballsequences)) {
    if (pubform.puballtables && pubform.puballsequences) {
      throw ereport(21, $c, 1554, 'CheckAlterPublication')(errcode(325), errmsg("publication \"%s\" is defined as FOR ALL TABLES, ALL SEQUENCES", pubform.pubname.data), errdetail("Tables or sequences cannot be added to or dropped from FOR ALL TABLES, ALL SEQUENCES publications."));
    } else if (pubform.puballtables) {
      throw ereport(21, $c, 1560, 'CheckAlterPublication')(errcode(325), errmsg("publication \"%s\" is defined as FOR ALL TABLES", pubform.pubname.data), errdetail("Tables or sequences cannot be added to or dropped from FOR ALL TABLES publications."));
    } else {
      throw ereport(21, $c, 1566, 'CheckAlterPublication')(errcode(325), errmsg("publication \"%s\" is defined as FOR ALL SEQUENCES", pubform.pubname.data), errdetail("Tables or sequences cannot be added to or dropped from FOR ALL SEQUENCES publications."));
    }
  }
  if (stmt.for_all_tables || stmt.for_all_sequences) {
    // If the publication already contains specific tables or schemas, we
    // prevent switching to a ALL state.
    if (is_table_publication(pubform.oid) || is_schema_publication(pubform.oid)) {
      throw ereport(21, $c, 1582, 'CheckAlterPublication')(errcode(325), stmt.for_all_tables ? errmsg("publication \"%s\" does not support ALL TABLES operations", pubform.pubname.data) : errmsg("publication \"%s\" does not support ALL SEQUENCES operations", pubform.pubname.data), errdetail("This operation requires the publication to be defined as FOR ALL TABLES/SEQUENCES or to be empty."));
    }
  }
}

/** Update FOR ALL TABLES / FOR ALL SEQUENCES flags of a publication. */
export function AlterPublicationAllFlags(stmt: AlterPublicationStmt, rel: RelationData, tup: HeapTupleData): void {
  let pubform: FormData_pg_publication = null;
  let dirty: boolean = false;
  if (!stmt.for_all_tables && !stmt.for_all_sequences) {
    return;
  }
  pubform = FormData_pg_publication.of(GETSTRUCT(tup));
  const values = padArray(newArray<Datum>(11, 0), [0]);
  const replaces = padArray(newArray(11, false), [false]);
  // Update FOR ALL TABLES flag if changed
  if (stmt.for_all_tables !== pubform.puballtables) {
    values[Anum_pg_publication_puballtables - 1] = BoolGetDatum(stmt.for_all_tables);
    replaces[Anum_pg_publication_puballtables - 1] = true;
    dirty = true;
  }
  // Update FOR ALL SEQUENCES flag if changed
  if (stmt.for_all_sequences !== pubform.puballsequences) {
    values[Anum_pg_publication_puballsequences - 1] = BoolGetDatum(stmt.for_all_sequences);
    replaces[Anum_pg_publication_puballsequences - 1] = true;
    dirty = true;
  }
  if (dirty) {
    const nulls = padArray(newArray(11, false), [false]);
    tup = heap_modify_tuple(tup, rel.rd_att, values, nulls, replaces);
    CatalogTupleUpdate(rel, tup.t_self, tup);
    CommandCounterIncrement();
    // For ALL TABLES, we must invalidate all relcache entries
    if (replaces[Anum_pg_publication_puballtables - 1]) {
      CacheInvalidateRelcacheAll();
    }
  }
}

/**
 * Alter the existing publication.
 *
 * This is dispatcher function for AlterPublicationOptions,
 * AlterPublicationSchemas and AlterPublicationTables.
 */
export function AlterPublication(pstate: ParseState, stmt: AlterPublicationStmt): void {
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  let pubform: FormData_pg_publication = null;
  const relations = [null] as Arr<List>;
  const exceptrelations = [null] as Arr<List>;
  const schemaidlist = [null] as Arr<List>;
  let pubid: Oid = 0;
  rel = table_open(PublicationRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(PUBLICATIONNAME, CStringGetDatum(stmt.pubname), 0, 0, 0);
  if (tup === null) {
    throw ereport(21, $c, 1664, 'AlterPublication')(errcode(67137668), errmsg("publication \"%s\" does not exist", stmt.pubname));
  }
  pubform = FormData_pg_publication.of(GETSTRUCT(tup));
  // must be owner
  if (!object_ownercheck(PublicationRelationId, pubform.oid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_PUBLICATION, stmt.pubname);
  }
  pubid = pubform.oid;
  // Resolve publication objects to OIDs when altering the publication
  // objects.
  if (stmt.options === null) {
    ObjectsInPublicationToOids(stmt.pubobjects, pstate, relations, exceptrelations, schemaidlist);
  }
  heap_freetuple(tup);
  // Lock the publication while we validate and update it. This prevents
  // concurrent changes to the publication's relation and schema set, such
  // as adding partitioned table(s) with WHERE clause(s) and/or column
  // lists, which are not allowed when not publishing via root. It also
  // ensures that the publication definition does not change via SET ALL
  // TABLES between the validation performed by AlterPublicationOptions()
  // and the subsequent catalog update.
  LockDatabaseObject(PublicationRelationId, pubid, 0, stmt.options ? AccessShareLock : AccessExclusiveLock);
  // It is possible that by the time we acquire the lock on publication,
  // concurrent DDL has removed it. We can test this by checking the
  // existence of publication. We get the tuple again to avoid the risk of
  // any publication option getting changed.
  tup = SearchSysCacheCopy(PUBLICATIONOID, ObjectIdGetDatum(pubid), 0, 0, 0);
  if (tup === null) {
    throw ereport(21, $c, 1708, 'AlterPublication')(errcode(67137668), errmsg("publication \"%s\" does not exist", stmt.pubname));
  }
  if (stmt.options) {
    AlterPublicationOptions(pstate, stmt, rel, tup);
  } else {
    CheckAlterPublication(stmt, tup, relations[0], schemaidlist[0]);
    relations[0] = list_concat(relations[0], exceptrelations[0]);
    AlterPublicationTables(stmt, tup, relations[0], pstate.p_sourcetext, schemaidlist[0] !== null);
    AlterPublicationSchemas(stmt, tup, schemaidlist[0]);
    AlterPublicationAllFlags(stmt, rel, tup);
  }
  // Cleanup.
  heap_freetuple(tup);
  table_close(rel, RowExclusiveLock);
}

/** Remove relation from publication by mapping OID. */
export function RemovePublicationRelById(proid: Oid): void {
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  let pubrel: FormData_pg_publication_rel = null;
  let relids: List = null;
  rel = table_open(PublicationRelRelationId, RowExclusiveLock);
  tup = SearchSysCache1(PUBLICATIONREL, ObjectIdGetDatum(proid));
  if (tup === null) {
    throw elog(21, $c, 1747, 'RemovePublicationRelById')("cache lookup failed for publication table %u", proid);
  }
  pubrel = FormData_pg_publication_rel.of(GETSTRUCT(tup));
  // Invalidate relcache so that publication info is rebuilt.
  //
  // For the partitioned tables, we must invalidate all partitions contained
  // in the respective partition hierarchies, not just the one explicitly
  // mentioned in the publication. This is required because we implicitly
  // publish the child tables when the parent table is published.
  relids = GetPubPartitionOptionRelations(relids, PUBLICATION_PART_ALL, pubrel.prrelid);
  InvalidatePublicationRels(relids);
  CatalogTupleDelete(rel, tup.t_self);
  ReleaseSysCache(tup);
  table_close(rel, RowExclusiveLock);
}

/** Remove the publication by mapping OID. */
export function RemovePublicationById(pubid: Oid): void {
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  let pubform: FormData_pg_publication = null;
  rel = table_open(PublicationRelationId, RowExclusiveLock);
  tup = SearchSysCache1(PUBLICATIONOID, ObjectIdGetDatum(pubid));
  if (tup === null) {
    throw elog(21, $c, 1786, 'RemovePublicationById')("cache lookup failed for publication %u", pubid);
  }
  pubform = FormData_pg_publication.of(GETSTRUCT(tup));
  // Invalidate relcache so that publication info is rebuilt.
  if (pubform.puballtables) {
    CacheInvalidateRelcacheAll();
  }
  CatalogTupleDelete(rel, tup.t_self);
  ReleaseSysCache(tup);
  table_close(rel, RowExclusiveLock);
}

/** Remove schema from publication by mapping OID. */
export function RemovePublicationSchemaById(psoid: Oid): void {
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  let schemaRels: List = null;
  let pubsch: FormData_pg_publication_namespace = null;
  rel = table_open(PublicationNamespaceRelationId, RowExclusiveLock);
  tup = SearchSysCache1(PUBLICATIONNAMESPACE, ObjectIdGetDatum(psoid));
  if (tup === null) {
    throw elog(21, $c, 1817, 'RemovePublicationSchemaById')("cache lookup failed for publication schema %u", psoid);
  }
  pubsch = FormData_pg_publication_namespace.of(GETSTRUCT(tup));
  // Invalidate relcache so that publication info is rebuilt. See
  // RemovePublicationRelById for why we need to consider all the
  // partitions.
  schemaRels = GetSchemaPublicationRelations(pubsch.pnnspid, PUBLICATION_PART_ALL);
  InvalidatePublicationRels(schemaRels);
  CatalogTupleDelete(rel, tup.t_self);
  ReleaseSysCache(tup);
  table_close(rel, RowExclusiveLock);
}

/**
 * Open relations specified by a PublicationTable list.
 * The returned tables are locked in ShareUpdateExclusiveLock mode in order to
 * add them to a publication.
 */
export function OpenTableList(tables: List): List {
  let relids: List = null;
  let rels: List = null;
  let lc: ListCell = null;
  let relids_with_rf: List = null;
  let relids_with_collist: List = null;
  // Open, share-lock, and check all the explicitly-specified relations
  for (let lc__state = { l: tables, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const t: PublicationTable = lc.ptr_value;
    const recurse: boolean = t.relation.inh;
    let rel: RelationData = null;
    let myrelid: Oid = 0;
    let pub_rel: PublicationRelInfo = null;
    // Allow query cancel in case this takes a long time
    CHECK_FOR_INTERRUPTS();
    rel = table_openrv(t.relation, ShareUpdateExclusiveLock);
    myrelid = rel.rd_id;
    // Filter out duplicates if user specifies "foo, foo".
    //
    // Note that this algorithm is known to not be very efficient (O(N^2))
    // but given that it only works on list of tables given to us by user
    // it's deemed acceptable.
    if (list_member_oid(relids, myrelid)) {
      // Disallow duplicate tables if there are any with row filters.
      if (t.whereClause !== null || list_member_oid(relids_with_rf, myrelid)) {
        throw ereport(21, $c, 1879, 'OpenTableList')(errcode(290948), errmsg("conflicting or redundant WHERE clauses for table \"%s\"", rel.rd_rel.relname.data));
      }
      // Disallow duplicate tables if there are any with column lists.
      if (t.columns !== null || list_member_oid(relids_with_collist, myrelid)) {
        throw ereport(21, $c, 1886, 'OpenTableList')(errcode(290948), errmsg("conflicting or redundant column lists for table \"%s\"", rel.rd_rel.relname.data));
      }
      table_close(rel, ShareUpdateExclusiveLock);
      continue;
    }
    pub_rel = new PublicationRelInfo();
    pub_rel.relation = rel;
    pub_rel.whereClause = t.whereClause;
    pub_rel.columns = t.columns;
    pub_rel.except = t.except;
    rels = lappend(rels, pub_rel);
    relids = lappend_oid(relids, myrelid);
    if (t.whereClause) {
      relids_with_rf = lappend_oid(relids_with_rf, myrelid);
    }
    if (t.columns) {
      relids_with_collist = lappend_oid(relids_with_collist, myrelid);
    }
    // Add children of this rel, if requested, so that they too are added
    // to the publication.  A partitioned table can't have any inheritance
    // children other than its partitions, which need not be explicitly
    // added to the publication.
    if (recurse && rel.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE) {
      let children: List = null;
      let child: ListCell = null;
      children = find_all_inheritors(myrelid, ShareUpdateExclusiveLock, null);
      for (let child__state = { l: children, i: 0 } as ForEachState; child__state.l !== null && child__state.i < child__state.l.length ? (child = ListCell.at(child__state.l.elements, child__state.i), 1) : (child = null, 0); child__state.i++) {
        const childrelid: Oid = child.oid_value;
        // Allow query cancel in case this takes a long time
        CHECK_FOR_INTERRUPTS();
        // Skip duplicates if user specified both parent and child
        // tables.
        if (list_member_oid(relids, childrelid)) {
          // We don't allow to specify row filter for both parent
          // and child table at the same time as it is not very
          // clear which one should be given preference.
          if (childrelid !== myrelid && (t.whereClause !== null || list_member_oid(relids_with_rf, childrelid))) {
            throw ereport(21, $c, 1943, 'OpenTableList')(errcode(290948), errmsg("conflicting or redundant WHERE clauses for table \"%s\"", rel.rd_rel.relname.data));
          }
          // We don't allow to specify column list for both parent
          // and child table at the same time as it is not very
          // clear which one should be given preference.
          if (childrelid !== myrelid && (t.columns !== null || list_member_oid(relids_with_collist, childrelid))) {
            throw ereport(21, $c, 1955, 'OpenTableList')(errcode(290948), errmsg("conflicting or redundant column lists for table \"%s\"", rel.rd_rel.relname.data));
          }
          continue;
        }
        // find_all_inheritors already got lock
        rel = table_open(childrelid, NoLock);
        pub_rel = new PublicationRelInfo();
        pub_rel.relation = rel;
        // child inherits WHERE clause from parent
        pub_rel.whereClause = t.whereClause;
        // child inherits column list from parent
        pub_rel.columns = t.columns;
        pub_rel.except = t.except;
        rels = lappend(rels, pub_rel);
        relids = lappend_oid(relids, childrelid);
        if (t.whereClause) {
          relids_with_rf = lappend_oid(relids_with_rf, childrelid);
        }
        if (t.columns) {
          relids_with_collist = lappend_oid(relids_with_collist, childrelid);
        }
      }
    }
  }
  list_free(relids);
  list_free(relids_with_rf);
  return rels;
}

/** Close all relations in the list. */
export function CloseTableList(rels: List): void {
  let lc: ListCell = null;
  for (let lc__state = { l: rels, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let pub_rel: PublicationRelInfo = null;
    pub_rel = lc.ptr_value;
    table_close(pub_rel.relation, NoLock);
  }
  list_free_deep(rels);
}

/**
 * Lock the schemas specified in the schema list in AccessShareLock mode in
 * order to prevent concurrent schema deletion.
 */
export function LockSchemaList(schemalist: List): void {
  let lc: ListCell = null;
  for (let lc__state = { l: schemalist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const schemaid: Oid = lc.oid_value;
    // Allow query cancel in case this takes a long time
    CHECK_FOR_INTERRUPTS();
    LockDatabaseObject(NamespaceRelationId, schemaid, 0, AccessShareLock);
    // It is possible that by the time we acquire the lock on schema,
    // concurrent DDL has removed it. We can test this by checking the
    // existence of schema.
    if (!SearchSysCacheExists(NAMESPACEOID, ObjectIdGetDatum(schemaid), 0, 0, 0)) {
      throw ereport(21, $c, 2033, 'LockSchemaList')(errcode(1411), errmsg("schema with OID %u does not exist", schemaid));
    }
  }
}

/** Add listed tables to the publication. */
export function PublicationAddTables(pubid: Oid, rels: List, if_not_exists: boolean, stmt: AlterPublicationStmt): void {
  let lc: ListCell = null;
  for (let lc__state = { l: rels, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const pub_rel: PublicationRelInfo = lc.ptr_value;
    const rel: RelationData = pub_rel.relation;
    // Must be owner of the table or superuser.
    if (!object_ownercheck(RelationRelationId, rel.rd_id, GetUserId())) {
      aclcheck_error(ACLCHECK_NOT_OWNER, get_relkind_objtype(rel.rd_rel.relkind), rel.rd_rel.relname.data);
    }
    let obj = new ObjectAddress();
    assignAs(ObjectAddress, obj, publication_add_relation(pubid, pub_rel, if_not_exists, stmt));
    if (stmt) {
      EventTriggerCollectSimpleCommand(cloneAs(ObjectAddress, obj), cloneAs(ObjectAddress, InvalidObjectAddress), stmt as any as Node);
      if (object_access_hook) {
        RunObjectPostCreateHook(6106, obj.objectId, 0, false);
      }
    }
  }
}

/** Remove listed tables from the publication. */
export function PublicationDropTables(pubid: Oid, rels: List, missing_ok: boolean): void {
  let lc: ListCell = null;
  let prid: Oid = 0;
  const obj = new ObjectAddress();
  for (let lc__state = { l: rels, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const pubrel: PublicationRelInfo = lc.ptr_value;
    const rel: RelationData = pubrel.relation;
    const relid: Oid = rel.rd_id;
    if (pubrel.columns) {
      throw ereport(21, $c, 2088, 'PublicationDropTables')(errcode(16801924), errmsg("column list must not be specified in ALTER PUBLICATION ... DROP"));
    }
    prid = GetSysCacheOid(PUBLICATIONRELMAP, 1, ObjectIdGetDatum(relid), ObjectIdGetDatum(pubid), 0, 0);
    if (prid === 0) {
      if (missing_ok) {
        continue;
      }
      throw ereport(21, $c, 2100, 'PublicationDropTables')(errcode(67137668), errmsg("relation \"%s\" is not part of the publication", rel.rd_rel.relname.data));
    }
    if (pubrel.whereClause) {
      throw ereport(21, $c, 2107, 'PublicationDropTables')(errcode(16801924), errmsg("cannot use a WHERE clause when removing a table from a publication"));
    }
    obj.classId = 6106;
    obj.objectId = prid;
    obj.objectSubId = 0;
    performDeletion(obj, DROP_CASCADE, 0);
  }
}

/** Add listed schemas to the publication. */
export function PublicationAddSchemas(pubid: Oid, schemas: List, if_not_exists: boolean, stmt: AlterPublicationStmt): void {
  let lc: ListCell = null;
  for (let lc__state = { l: schemas, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const schemaid: Oid = lc.oid_value;
    let obj = new ObjectAddress();
    assignAs(ObjectAddress, obj, publication_add_schema(pubid, schemaid, if_not_exists));
    if (stmt) {
      EventTriggerCollectSimpleCommand(cloneAs(ObjectAddress, obj), cloneAs(ObjectAddress, InvalidObjectAddress), stmt as any as Node);
      if (object_access_hook) {
        RunObjectPostCreateHook(6237, obj.objectId, 0, false);
      }
    }
  }
}

/** Remove listed schemas from the publication. */
export function PublicationDropSchemas(pubid: Oid, schemas: List, missing_ok: boolean): void {
  let lc: ListCell = null;
  let psid: Oid = 0;
  const obj = new ObjectAddress();
  for (let lc__state = { l: schemas, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const schemaid: Oid = lc.oid_value;
    psid = GetSysCacheOid(PUBLICATIONNAMESPACEMAP, 1, ObjectIdGetDatum(schemaid), ObjectIdGetDatum(pubid), 0, 0);
    if (psid === 0) {
      if (missing_ok) {
        continue;
      }
      throw ereport(21, $c, 2165, 'PublicationDropSchemas')(errcode(67137668), errmsg("tables from schema \"%s\" are not part of the publication", get_namespace_name(schemaid)));
    }
    obj.classId = 6237;
    obj.objectId = psid;
    obj.objectSubId = 0;
    performDeletion(obj, DROP_CASCADE, 0);
  }
}

/** Internal workhorse for changing a publication owner */
export function AlterPublicationOwner_internal(rel: RelationData, tup: HeapTupleData, newOwnerId: Oid): void {
  let form: FormData_pg_publication = null;
  form = FormData_pg_publication.of(GETSTRUCT(tup));
  if (form.pubowner === newOwnerId) {
    return;
  }
  if (!superuser()) {
    let aclresult: AclResult = 0;
    // Must be owner
    if (!object_ownercheck(PublicationRelationId, form.oid, GetUserId())) {
      aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_PUBLICATION, form.pubname.data);
    }
    // Must be able to become new owner
    check_can_set_role(GetUserId(), newOwnerId);
    // New owner must have CREATE privilege on database
    aclresult = object_aclcheck(DatabaseRelationId, MyDatabaseId, newOwnerId, 512n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_DATABASE, get_database_name(MyDatabaseId));
    }
    if (!superuser_arg(newOwnerId)) {
      if (form.puballtables || form.puballsequences || is_schema_publication(form.oid)) {
        throw ereport(21, $c, 2211, 'AlterPublicationOwner_internal')(errcode(16797828), errmsg("permission denied to change owner of publication \"%s\"", form.pubname.data), errhint("The owner of a FOR ALL TABLES or ALL SEQUENCES or TABLES IN SCHEMA publication must be a superuser."));
      }
    }
  }
  form.pubowner = newOwnerId;
  CatalogTupleUpdate(rel, tup.t_self, tup);
  // Update owner dependency reference
  changeDependencyOnOwner(PublicationRelationId, form.oid, newOwnerId);
  if (object_access_hook) {
    RunObjectPostAlterHook(6104, form.oid, 0, 0, false);
  }
}

/** Change publication owner -- by name */
export function AlterPublicationOwner(name: Ptr, newOwnerId: Oid): ObjectAddress {
  let pubid: Oid = 0;
  let tup: HeapTupleData = null;
  let rel: RelationData = null;
  let pubform: FormData_pg_publication = null;
  rel = table_open(PublicationRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(PUBLICATIONNAME, CStringGetDatum(name), 0, 0, 0);
  if (tup === null) {
    throw ereport(21, $c, 2248, 'AlterPublicationOwner')(errcode(67137668), errmsg("publication \"%s\" does not exist", name));
  }
  pubform = FormData_pg_publication.of(GETSTRUCT(tup));
  pubid = pubform.oid;
  AlterPublicationOwner_internal(rel, tup, newOwnerId);
  const address = new ObjectAddress();
  address.classId = 6104;
  address.objectId = pubid;
  address.objectSubId = 0;
  heap_freetuple(tup);
  table_close(rel, RowExclusiveLock);
  return address;
}

/** Change publication owner -- by OID */
export function AlterPublicationOwner_oid(pubid: Oid, newOwnerId: Oid): void {
  let tup: HeapTupleData = null;
  let rel: RelationData = null;
  rel = table_open(PublicationRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(PUBLICATIONOID, ObjectIdGetDatum(pubid), 0, 0, 0);
  if (tup === null) {
    throw ereport(21, $c, 2280, 'AlterPublicationOwner_oid')(errcode(67137668), errmsg("publication with OID %u does not exist", pubid));
  }
  AlterPublicationOwner_internal(rel, tup, newOwnerId);
  heap_freetuple(tup);
  table_close(rel, RowExclusiveLock);
}

/**
 * Extract the publish_generated_columns option value from a DefElem. "stored"
 * and "none" values are accepted.
 */
export function defGetGeneratedColsOption(def: DefElem): number {
  let sval: Ptr = $("");
  // A parameter value is required.
  if (def.arg) {
    sval = defGetString(def);
    if (pg_strcasecmp(sval, $("none")) === 0) {
      return PUBLISH_GENCOLS_NONE;
    }
    if (pg_strcasecmp(sval, $("stored")) === 0) {
      return PUBLISH_GENCOLS_STORED;
    }
  }
  throw ereport(21, $c, 2313, 'defGetGeneratedColsOption')(errcode(16801924), errmsg("invalid value for publication parameter \"%s\": \"%s\"", def.defname, sval), errdetail("Valid values are \"%s\" and \"%s\".", "none", "stored"));
  return PUBLISH_GENCOLS_NONE; // keep compiler quiet
}
