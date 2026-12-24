// pg_publication.c
//   publication C API manipulation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/catalog/pg_publication.c
import { heap_form_tuple, heap_freetuple } from '../access/common/heaptuple.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitEntry } from '../access/common/tupdesc.ts';
import { heap_getnext } from '../access/heap/heapam.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open, try_table_open } from '../access/table/table.ts';
import { table_beginscan_catalog } from '../access/table/tableam.ts';
import { GetNewOidWithIndex, IsCatalogNamespace, IsCatalogRelation, IsCatalogRelationOid, IsToastNamespace } from './catalog.ts';
import { CheckUsageOnTypesInSingleRelExpr, recordDependencyOnSingleRelExpr } from './dependency.ts';
import { CatalogTupleInsert } from './indexing.ts';
import { isAnyTempNamespace } from './namespace.ts';
import { InvalidObjectAddress } from './objectaddress.ts';
import { get_partition_ancestors } from './partition.ts';
import { errdetail_relkind_not_supported } from './pg_class.ts';
import { recordDependencyOn } from './pg_depend.ts';
import { PartitionHasPendingDetach, find_all_inheritors } from './pg_inherits.ts';
import { InvalidatePublicationRels } from '../commands/publicationcmds.ts';
import { BlessTupleDesc } from '../executor/execTuples.ts';
import { bms_add_member, bms_is_member, bms_next_member, bms_num_members } from '../nodes/bitmapset.ts';
import { lappend, lappend_oid, list_concat, list_concat_unique_oid, list_deduplicate_oid, list_delete_nth_cell, list_free, list_make1_impl, list_member_oid, list_oid_cmp, list_sort } from '../nodes/list.ts';
import { nodeToString } from '../nodes/outfuncs.ts';
import { deconstruct_array_builtin } from '../utils/adt/arrayfuncs.ts';
import { buildint2vector } from '../utils/adt/int.ts';
import { cstring_to_text, text_to_cstring } from '../utils/adt/varlena.ts';
import { ReleaseCatCacheList } from '../utils/cache/catcache.ts';
import { get_attnum, get_namespace_name, get_publication_oid, get_rel_namespace, get_rel_relispartition, get_rel_relkind } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCache2, SearchSysCacheCopy, SearchSysCacheExists, SearchSysCacheList, SysCacheGetAttr } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { pg_detoast_datum, pg_detoast_datum_packed } from '../utils/fmgr/fmgr.ts';
import { end_MultiFuncCall, init_MultiFuncCall, per_MultiFuncCall } from '../utils/fmgr/funcapi.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { psprintf } from '../../common/psprintf.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { table_endscan } from '../../include/access/tableam.inline.ts';
import { FirstNormalObjectId } from '../../include/access/transam.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { DEPENDENCY_AUTO, DEPENDENCY_NORMAL } from '../../include/catalog/dependency.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { ATTRIBUTE_GENERATED_STORED, ATTRIBUTE_GENERATED_VIRTUAL } from '../../include/catalog/pg_attribute_d.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { Anum_pg_class_relkind, Anum_pg_class_relnamespace, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_SEQUENCE, RELPERSISTENCE_PERMANENT, RELPERSISTENCE_TEMP, RELPERSISTENCE_UNLOGGED, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { FormData_pg_publication, PUBLICATION_PART_ALL, PUBLICATION_PART_LEAF, PUBLICATION_PART_ROOT, Publication } from '../../include/catalog/pg_publication.ts';
import { Anum_pg_publication_puballtables, PUBLISH_GENCOLS_STORED, PublicationRelationId } from '../../include/catalog/pg_publication_d.ts';
import { FormData_pg_publication_namespace } from '../../include/catalog/pg_publication_namespace.ts';
import { Anum_pg_publication_namespace_oid, Anum_pg_publication_namespace_pnnspid, Anum_pg_publication_namespace_pnpubid, PublicationNamespaceObjectIndexId, PublicationNamespacePnnspidPnpubidIndexId, PublicationNamespaceRelationId } from '../../include/catalog/pg_publication_namespace_d.ts';
import { FormData_pg_publication_rel } from '../../include/catalog/pg_publication_rel.ts';
import { Anum_pg_publication_rel_oid, Anum_pg_publication_rel_prattrs, Anum_pg_publication_rel_prexcept, Anum_pg_publication_rel_prpubid, Anum_pg_publication_rel_prqual, Anum_pg_publication_rel_prrelid, PublicationRelObjectIndexId, PublicationRelPrpubidIndexId, PublicationRelRelationId } from '../../include/catalog/pg_publication_rel_d.ts';
import { INT2VECTOROID, OIDOID, PG_NODE_TREEOID, TEXTOID } from '../../include/catalog/pg_type_d.ts';
import { PUBLICATIONNAMESPACEMAP, PUBLICATIONOID, PUBLICATIONRELMAP, RELOID } from '../../include/catalog/syscache_ids.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../include/nodes/execnodes.ts';
import { T_OidList } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_last_cell, list_length, list_make_oid_cell, list_nth, list_nth_oid } from '../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessShareLock, NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { F_BOOLEQ, F_CHAREQ, F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, alignDown, allocArray, arrAt, cloneAs, elemAt, fillAs, firstOf, newArray, numbers, padArray, readI32, subArr, toInt16 } from '../../runtime/c.ts';
import { BoolGetDatum, CharGetDatum, DatumGetObjectId, DatumGetPointer, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData, TableScanDescData } from '../../include/access/relscan.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { int2vector } from '../../include/c.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { PublicationPartOpt, PublicationRelInfo } from '../../include/catalog/pg_publication.ts';
import type { PublishGencolsType } from '../../include/catalog/pg_publication_d.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { FuncCallContext } from '../../include/funcapi.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { AlterPublicationStmt } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { CatCList } from '../../include/utils/catcache.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export const NUM_PUBLICATION_TABLES_ELEM = 4;

/** Records association between publication and published table */
export class published_rel extends Struct {
  /** OID of published table */
  relid: Oid = 0;
  pubid: Oid = 0;
  $copy(s: any): void { this.relid = s.relid; this.pubid = s.pubid; }
  $clear(): void { this.relid = 0; this.pubid = 0; }
  static at(p: published_rel, i: number): published_rel { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["relid", 0, "u32", 0], ["pubid", 4, "u32", 0]];
}

/**
 * State carried across SRF calls. We track the index ourselves instead of
 * using funcctx->call_cntr, so that concurrently dropped tables can be
 * skipped without emitting a row.
 */
export class publication_tables_state extends Struct {
  /** list of published_rel */
  table_infos: List = null;
  /** current index into table_infos */
  curr_idx: number = 0;
  $copy(s: any): void { this.table_infos = s.table_infos; this.curr_idx = s.curr_idx; }
  $clear(): void { this.table_infos = null; this.curr_idx = 0; }
  static at(p: publication_tables_state, i: number): publication_tables_state { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["table_infos", 0, "ptr", 0], ["curr_idx", 8, "i32", 0]];
}

/** For error reports. */
const $c = 'pg_publication.c';

// Records association between publication and published table

// OID of published table

// OID of publication that publishes this
// table.

/**
 * Check if relation can be in given publication and throws appropriate
 * error if not.
 */
export function check_publication_add_relation(pri: PublicationRelInfo): void {
  const targetrel: RelationData = pri.relation;
  let relname: Ptr = null;
  let errormsg: Ptr = null;
  if (pri.except) {
    // The name parts must not be quoted here, because the message already
    // encloses the whole name in double quotes.
    relname = psprintf("%s.%s", get_namespace_name(targetrel.rd_rel.relnamespace), targetrel.rd_rel.relname.data);
    errormsg = $("cannot specify relation \"%s\" in the publication EXCEPT clause");
  } else {
    relname = targetrel.rd_rel.relname.data;
    errormsg = $("cannot add relation \"%s\" to publication");
  }
  // If in EXCEPT clause, must be root partitioned table
  if (pri.except && targetrel.rd_rel.relispartition) {
    if (PartitionHasPendingDetach(targetrel.rd_id)) {
      throw ereport(21, $c, 84, 'check_publication_add_relation')(errcode(50856066), errmsg(errormsg, relname), errdetail("This operation is not supported for partitions with an incomplete detach."), errhint("Use ALTER TABLE ... DETACH PARTITION ... FINALIZE to complete the pending detach operation."));
    }
    throw ereport(21, $c, 90, 'check_publication_add_relation')(errcode(50856066), errmsg(errormsg, relname), errdetail("This operation is not supported for individual partitions."));
  }
  // Must be a regular or partitioned table
  if (targetrel.rd_rel.relkind !== RELKIND_RELATION && targetrel.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE) {
    throw ereport(21, $c, 99, 'check_publication_add_relation')(errcode(50856066), errmsg(errormsg, relname), errdetail_relkind_not_supported(targetrel.rd_rel.relkind));
  }
  // Can't be system table
  if (IsCatalogRelation(targetrel)) {
    throw ereport(21, $c, 106, 'check_publication_add_relation')(errcode(50856066), errmsg(errormsg, relname), errdetail("This operation is not supported for system tables."));
  }
  // UNLOGGED and TEMP relations cannot be part of publication.
  if (targetrel.rd_rel.relpersistence === RELPERSISTENCE_TEMP) {
    throw ereport(21, $c, 113, 'check_publication_add_relation')(errcode(50856066), errmsg(errormsg, relname), errdetail("This operation is not supported for temporary tables."));
  } else if (targetrel.rd_rel.relpersistence === RELPERSISTENCE_UNLOGGED) {
    throw ereport(21, $c, 118, 'check_publication_add_relation')(errcode(50856066), errmsg(errormsg, relname), errdetail("This operation is not supported for unlogged tables."));
  }
}

/**
 * Check if schema can be in given publication and throw appropriate error if
 * not.
 */
export function check_publication_add_schema(schemaid: Oid): void {
  // Can't be system namespace
  if (IsCatalogNamespace(schemaid) || IsToastNamespace(schemaid)) {
    throw ereport(21, $c, 133, 'check_publication_add_schema')(errcode(50856066), errmsg("cannot add schema \"%s\" to publication", get_namespace_name(schemaid)), errdetail("This operation is not supported for system schemas."));
  }
  // Can't be temporary namespace
  if (isAnyTempNamespace(schemaid)) {
    throw ereport(21, $c, 141, 'check_publication_add_schema')(errcode(50856066), errmsg("cannot add schema \"%s\" to publication", get_namespace_name(schemaid)), errdetail("Temporary schemas cannot be replicated."));
  }
}

/**
 * Returns if relation represented by oid and Form_pg_class entry
 * is publishable.
 *
 * Does same checks as check_publication_add_relation() above except for
 * RELKIND_SEQUENCE, but does not need relation to be opened and also does
 * not throw errors. Here, the additional check is to support ALL SEQUENCES
 * publication.
 *
 * XXX  This also excludes all tables with relid < FirstNormalObjectId,
 * ie all tables created during initdb.  This mainly affects the preinstalled
 * information_schema.  IsCatalogRelationOid() only excludes tables with
 * relid < FirstUnpinnedObjectId, making that test rather redundant,
 * but really we should get rid of the FirstNormalObjectId test not
 * IsCatalogRelationOid.  We can't do so today because we don't want
 * information_schema tables to be considered publishable; but this test
 * is really inadequate for that, since the information_schema could be
 * dropped and reloaded and then it'll be considered publishable.  The best
 * long-term solution may be to add a "relispublishable" bool to pg_class,
 * and depend on that instead of OID checks.
 */
export function is_publishable_class(relid: Oid, reltuple: FormData_pg_class): boolean {
  return (reltuple.relkind === RELKIND_RELATION || reltuple.relkind === RELKIND_PARTITIONED_TABLE || reltuple.relkind === RELKIND_SEQUENCE) && !IsCatalogRelationOid(relid) && reltuple.relpersistence === RELPERSISTENCE_PERMANENT && relid >= FirstNormalObjectId;
}

/** Another variant of is_publishable_class(), taking a Relation. */
export function is_publishable_relation(rel: RelationData): boolean {
  return is_publishable_class(rel.rd_id, rel.rd_rel);
}

/**
 * Similar to is_publishable_class() but checks whether the given OID
 * is a publishable "table" or not.
 */
export function is_publishable_table(tableoid: Oid): boolean {
  let tuple: HeapTupleData = null;
  let relform: FormData_pg_class = null;
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(tableoid));
  if (tuple === null) {
    return false;
  }
  relform = FormData_pg_class.of(GETSTRUCT(tuple));
  // is_publishable_class() includes sequences, so we need to explicitly
  // check the relkind to filter them out here.
  if (relform.relkind !== RELKIND_SEQUENCE && is_publishable_class(tableoid, relform)) {
    ReleaseSysCache(tuple);
    return true;
  }
  ReleaseSysCache(tuple);
  return false;
}

/**
 * SQL-callable variant of the above
 *
 * This returns null when the relation does not exist.  This is intended to be
 * used for example in psql to avoid gratuitous errors when there are
 * concurrent catalog changes.
 */
export function pg_relation_is_publishable(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let tuple: HeapTupleData = null;
  let result: boolean = false;
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tuple === null) {
    fcinfo.isnull = true;
    return 0;
  }
  result = is_publishable_class(relid, FormData_pg_class.of(GETSTRUCT(tuple)));
  ReleaseSysCache(tuple);
  return BoolGetDatum(result);
}

/**
 * Returns true if the ancestor is in the list of published relations.
 * Otherwise, returns false.
 */
export function is_ancestor_member_tableinfos(ancestor: Oid, table_infos: List): boolean {
  let lc: ListCell = null;
  for (let lc__state = { l: table_infos, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const relid: Oid = lc.ptr_value.relid;
    if (relid === ancestor) {
      return true;
    }
  }
  return false;
}

/** Filter out the partitions whose parent tables are also present in the list. */
export function filter_partitions(table_infos: List): void {
  let lc: ListCell = null;
  for (let lc__state = { l: table_infos, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let skip: boolean = false;
    let ancestors: List = null;
    let lc2: ListCell = null;
    const table_info: published_rel = lc.ptr_value;
    if (get_rel_relispartition(table_info.relid)) {
      ancestors = get_partition_ancestors(table_info.relid);
    }
    for (let lc2__state = { l: ancestors, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const ancestor: Oid = lc2.oid_value;
      if (is_ancestor_member_tableinfos(ancestor, table_infos)) {
        skip = true;
        break;
      }
    }
    if (skip) {
      table_infos = lc__state.l = list_delete_nth_cell(table_infos, lc__state.i--);
    }
  }
}

/**
 * Returns true if any schema is associated with the publication, false if no
 * schema is associated with the publication.
 */
export function is_schema_publication(pubid: Oid): boolean {
  let pubschsrel: RelationData = null;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  let result: boolean = false;
  pubschsrel = table_open(PublicationNamespaceRelationId, AccessShareLock);
  const scankey = new ScanKeyData();
  ScanKeyInit(scankey, Anum_pg_publication_namespace_pnpubid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(pubid));
  scan = systable_beginscan(pubschsrel, PublicationNamespacePnnspidPnpubidIndexId, true, null, 1, scankey);
  tup = systable_getnext(scan);
  result = tup !== null;
  systable_endscan(scan);
  table_close(pubschsrel, AccessShareLock);
  return result;
}

/**
 * Returns true if the publication has explicitly included relation (i.e.,
 * not marked as EXCEPT).
 */
export function is_table_publication(pubid: Oid): boolean {
  let pubrelsrel: RelationData = null;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  let result: boolean = false;
  pubrelsrel = table_open(PublicationRelRelationId, AccessShareLock);
  const scankey = new ScanKeyData();
  ScanKeyInit(scankey, Anum_pg_publication_rel_prpubid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(pubid));
  scan = systable_beginscan(pubrelsrel, PublicationRelPrpubidIndexId, true, null, 1, scankey);
  tup = systable_getnext(scan);
  if (tup !== null) {
    let pubrel: FormData_pg_publication_rel = null;
    pubrel = FormData_pg_publication_rel.of(GETSTRUCT(tup));
    // For any publication, pg_publication_rel contains either only EXCEPT
    // entries or only explicitly included tables. Therefore, examining
    // the first tuple is sufficient to determine table inclusion.
    result = !pubrel.prexcept;
  }
  systable_endscan(scan);
  table_close(pubrelsrel, AccessShareLock);
  return result;
}

/**
 * Returns true if the relation has column list associated with the
 * publication, false otherwise.
 *
 * If a column list is found, the corresponding bitmap is returned through the
 * cols parameter, if provided. The bitmap is constructed within the given
 * memory context (mcxt).
 */
export function check_and_fetch_column_list(pub: Publication, relid: Oid, mcxt: MemoryContextData, cols: Arr<Bitmapset>): boolean {
  let cftuple: HeapTupleData = null;
  let found: boolean = false;
  if (pub.alltables) {
    return false;
  }
  cftuple = SearchSysCache2(PUBLICATIONRELMAP, ObjectIdGetDatum(relid), ObjectIdGetDatum(pub.oid));
  if (cftuple !== null) {
    let cfdatum: Datum = 0;
    const isnull = [false];
    // Lookup the column list attribute.
    cfdatum = SysCacheGetAttr(PUBLICATIONRELMAP, cftuple, Anum_pg_publication_rel_prattrs, isnull);
    // Was a column list found?
    if (!isnull[0]) {
      // Build the column list bitmap in the given memory context.
      if (cols) {
        cols[0] = pub_collist_to_bitmapset(cols[0], cfdatum, mcxt);
      }
      found = true;
    }
    ReleaseSysCache(cftuple);
  }
  return found;
}

/**
 * Gets the relations based on the publication partition option for a specified
 * relation.
 */
export function GetPubPartitionOptionRelations(result: List, pub_partopt: PublicationPartOpt, relid: Oid): List {
  if (get_rel_relkind(relid) === RELKIND_PARTITIONED_TABLE && pub_partopt !== PUBLICATION_PART_ROOT) {
    const all_parts: List = find_all_inheritors(relid, NoLock, null);
    if (pub_partopt === PUBLICATION_PART_ALL) {
      result = list_concat(result, all_parts);
    } else if (pub_partopt === PUBLICATION_PART_LEAF) {
      let lc: ListCell = null;
      for (let lc__state = { l: all_parts, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const partOid: Oid = lc.oid_value;
        if (get_rel_relkind(partOid) !== RELKIND_PARTITIONED_TABLE) {
          result = lappend_oid(result, partOid);
        }
      }
    } else {
    }
  } else {
    result = lappend_oid(result, relid);
  }
  return result;
}

/**
 * Returns the relid of the topmost ancestor that is published via this
 * publication if any and set its ancestor level to ancestor_level,
 * otherwise returns InvalidOid.
 *
 * The ancestor_level value allows us to compare the results for multiple
 * publications, and decide which value is higher up.
 *
 * Note that the list of ancestors should be ordered such that the topmost
 * ancestor is at the end of the list.
 */
export function GetTopMostAncestorInPublication(puboid: Oid, ancestors: List, ancestor_level: Arr<number>): Oid {
  let lc: ListCell = null;
  let topmost_relid: Oid = InvalidOid;
  let level: number = 0;
  // Find the "topmost" ancestor that is in this publication.
  for (let lc__state = { l: ancestors, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const ancestor: Oid = lc.oid_value;
    const apubids: List = GetRelationIncludedPublications(ancestor);
    let aschemaPubids: List = null;
    level++;
    if (list_member_oid(apubids, puboid)) {
      topmost_relid = ancestor;
      if (ancestor_level) {
        ancestor_level[0] = level;
      }
    } else {
      aschemaPubids = GetSchemaPublications(get_rel_namespace(ancestor));
      if (list_member_oid(aschemaPubids, puboid)) {
        topmost_relid = ancestor;
        if (ancestor_level) {
          ancestor_level[0] = level;
        }
      }
    }
    list_free(apubids);
    list_free(aschemaPubids);
  }
  return topmost_relid;
}

/**
 * attnumstoint2vector
 *   Convert a Bitmapset of AttrNumbers into an int2vector.
 *
 * AttrNumber numbers are 0-based, i.e., not offset by
 * FirstLowInvalidHeapAttributeNumber.
 */
export function attnumstoint2vector(attrs: Bitmapset): int2vector {
  let result: int2vector = null;
  const n: number = bms_num_members(attrs);
  let i: number = -1;
  let j: number = 0;
  result = buildint2vector(null, n);
  while ((i = bms_next_member(attrs, i)) >= 0) {
    result.values$put(j++, toInt16(i));
  }
  return result;
}

/** Insert new publication / relation mapping. */
export function publication_add_relation(pubid: Oid, pri: PublicationRelInfo, if_not_exists: boolean, alter_stmt: AlterPublicationStmt): ObjectAddress {
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  const targetrel: RelationData = pri.relation;
  const relid: Oid = targetrel.rd_id;
  let pubreloid: Oid = 0;
  let attnums: Bitmapset = null;
  const pub: Publication = GetPublication(pubid);
  let relids: List = null;
  let i: number = 0;
  let inval_except_table: boolean = false;
  rel = table_open(PublicationRelRelationId, RowExclusiveLock);
  // Check for duplicates. Note that this does not really prevent
  // duplicates, it's here just to provide nicer error message in common
  // case. The real protection is the unique key on the catalog.
  if (SearchSysCacheExists(PUBLICATIONRELMAP, ObjectIdGetDatum(relid), ObjectIdGetDatum(pubid), 0, 0)) {
    table_close(rel, RowExclusiveLock);
    if (if_not_exists) {
      return cloneAs(ObjectAddress, InvalidObjectAddress);
    }
    throw ereport(21, $c, 572, 'publication_add_relation')(errcode(290948), errmsg("relation \"%s\" is already member of publication \"%s\"", targetrel.rd_rel.relname.data, pub.name));
  }
  check_publication_add_relation(pri);
  // Validate and translate column names into a Bitmapset of attnums.
  attnums = pub_collist_validate(pri.relation, pri.columns);
  const values = newArray<Datum>(6, 0);
  // Form a tuple.
  fillAs(values, "datum", 0, 48);
  const nulls = newArray(6, false);
  fillAs(nulls, "bool", 0, 6);
  pubreloid = GetNewOidWithIndex(rel, PublicationRelObjectIndexId, Anum_pg_publication_rel_oid);
  values[Anum_pg_publication_rel_oid - 1] = ObjectIdGetDatum(pubreloid);
  values[Anum_pg_publication_rel_prpubid - 1] = ObjectIdGetDatum(pubid);
  values[Anum_pg_publication_rel_prrelid - 1] = ObjectIdGetDatum(relid);
  values[Anum_pg_publication_rel_prexcept - 1] = BoolGetDatum(pri.except);
  // Add qualifications, if available
  if (pri.whereClause !== null) {
    values[Anum_pg_publication_rel_prqual - 1] = cstring_to_text(nodeToString(pri.whereClause)) ?? 0;
  } else {
    nulls[Anum_pg_publication_rel_prqual - 1] = true;
  }
  // Add column list, if available
  if (pri.columns) {
    values[Anum_pg_publication_rel_prattrs - 1] = attnumstoint2vector(attnums) ?? 0;
  } else {
    nulls[Anum_pg_publication_rel_prattrs - 1] = true;
  }
  tup = heap_form_tuple(rel.rd_att, values, nulls);
  // Insert tuple into catalog.
  CatalogTupleInsert(rel, tup);
  heap_freetuple(tup);
  const myself = new ObjectAddress();
  // Register dependencies as needed
  myself.classId = 6106;
  myself.objectId = pubreloid;
  myself.objectSubId = 0;
  const referenced = new ObjectAddress();
  // Add dependency on the publication
  referenced.classId = 6104;
  referenced.objectId = pubid;
  referenced.objectSubId = 0;
  recordDependencyOn(myself, referenced, DEPENDENCY_AUTO);
  // Add dependency on the relation
  referenced.classId = 1259;
  referenced.objectId = relid;
  referenced.objectSubId = 0;
  recordDependencyOn(myself, referenced, DEPENDENCY_AUTO);
  // Add dependency on the objects mentioned in the qualifications
  if (pri.whereClause) {
    CheckUsageOnTypesInSingleRelExpr(pri.whereClause, relid, GetUserId());
    recordDependencyOnSingleRelExpr(myself, pri.whereClause, relid, DEPENDENCY_NORMAL, DEPENDENCY_NORMAL, false);
  }
  // Add dependency on the columns, if any are listed
  i = -1;
  while ((i = bms_next_member(attnums, i)) >= 0) {
    referenced.classId = 1259;
    referenced.objectId = relid;
    referenced.objectSubId = i;
    recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
  }
  // Close the table.
  table_close(rel, RowExclusiveLock);
  // Determine whether EXCEPT tables require explicit relcache invalidation.
  //
  // For CREATE PUBLICATION with EXCEPT tables, invalidation is skipped
  // here, as CreatePublication() function invalidates all relations as part
  // of defining a FOR ALL TABLES publication.
  //
  // For ALTER PUBLICATION, invalidation is needed only when adding an
  // EXCEPT table to a publication already marked as ALL TABLES. For
  // publications that were originally empty or defined as ALL SEQUENCES and
  // are being converted to ALL TABLES, invalidation is skipped here, as
  // AlterPublicationAllFlags() function invalidates all relations while
  // marking the publication as ALL TABLES publication.
  inval_except_table = alter_stmt !== null && pub.alltables && (alter_stmt.for_all_tables && pri.except);
  if (!pri.except || inval_except_table) {
    // Invalidate relcache so that publication info is rebuilt.
    //
    // For the partitioned tables, we must invalidate all partitions
    // contained in the respective partition hierarchies, not just the one
    // explicitly mentioned in the publication. This is required because
    // we implicitly publish the child tables when the parent table is
    // published.
    relids = GetPubPartitionOptionRelations(relids, PUBLICATION_PART_ALL, relid);
    InvalidatePublicationRels(relids);
  }
  return myself;
}

/**
 * pub_collist_validate
 *   Process and validate the 'columns' list and ensure the columns are all
 *   valid to use for a publication.  Checks for and raises an ERROR for
 *   any unknown columns, system columns, duplicate columns, or virtual
 *   generated columns.
 *
 * Looks up each column's attnum and returns a 0-based Bitmapset of the
 * corresponding attnums.
 */
export function pub_collist_validate(targetrel: RelationData, columns: List): Bitmapset {
  let set: Bitmapset = null;
  let lc: ListCell = null;
  const tupdesc: TupleDescData = targetrel.rd_att;
  for (let lc__state = { l: columns, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const colname: Ptr = lc.ptr_value.sval;
    const attnum: AttrNumber = get_attnum(targetrel.rd_id, colname);
    if (attnum === InvalidAttrNumber) {
      throw ereport(21, $c, 706, 'pub_collist_validate')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", colname, targetrel.rd_rel.relname.data));
    }
    if (!(attnum > 0)) {
      throw ereport(21, $c, 712, 'pub_collist_validate')(errcode(393348), errmsg("cannot use system column \"%s\" in publication column list", colname));
    }
    if (TupleDescAttr(tupdesc, attnum - 1).attgenerated === ATTRIBUTE_GENERATED_VIRTUAL) {
      throw ereport(21, $c, 718, 'pub_collist_validate')(errcode(393348), errmsg("cannot use virtual generated column \"%s\" in publication column list", colname));
    }
    if (bms_is_member(attnum, set)) {
      throw ereport(21, $c, 724, 'pub_collist_validate')(errcode(290948), errmsg("duplicate column \"%s\" in publication column list", colname));
    }
    set = bms_add_member(set, attnum);
  }
  return set;
}

/**
 * Transform a column list (represented by an array Datum) to a bitmapset.
 *
 * If columns isn't NULL, add the column numbers to that set.
 *
 * If mcxt isn't NULL, build the bitmapset in that context.
 */
export function pub_collist_to_bitmapset(columns: Bitmapset, pubcols: Datum, mcxt: MemoryContextData): Bitmapset {
  let result: Bitmapset = columns;
  let arr: ArrayType = null;
  let nelems: number = 0;
  let elems: Arr<number> = null;
  let oldcxt: MemoryContextData = null;
  arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(pubcols)));
  nelems = readI32(arr.$add(ArrayType.$size));
  elems = arrAt(arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8)), "i16");
  // If a memory context was specified, switch to it.
  if (mcxt) {
    oldcxt = MemoryContextSwitchTo(mcxt);
  }
  for (let i: number = 0; i < nelems; i++) {
    result = bms_add_member(result, elems[i]);
  }
  if (mcxt) {
    MemoryContextSwitchTo(oldcxt);
  }
  return result;
}

/**
 * Returns a bitmap representing the columns of the specified table.
 *
 * Generated columns are included if include_gencols_type is
 * PUBLISH_GENCOLS_STORED.
 */
export function pub_form_cols_map(relation: RelationData, include_gencols_type: PublishGencolsType): Bitmapset {
  let result: Bitmapset = null;
  const desc: TupleDescData = relation.rd_att;
  for (let i: number = 0; i < desc.natts; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(desc, i);
    if (att.attisdropped) {
      continue;
    }
    if (att.attgenerated) {
      // We only support replication of STORED generated cols.
      if (att.attgenerated !== ATTRIBUTE_GENERATED_STORED) {
        continue;
      }
      // User hasn't requested to replicate STORED generated cols.
      if (include_gencols_type !== PUBLISH_GENCOLS_STORED) {
        continue;
      }
    }
    result = bms_add_member(result, att.attnum);
  }
  return result;
}

/** Insert new publication / schema mapping. */
export function publication_add_schema(pubid: Oid, schemaid: Oid, if_not_exists: boolean): ObjectAddress {
  let rel: RelationData = null;
  let tup: HeapTupleData = null;
  let psschid: Oid = 0;
  const pub: Publication = GetPublication(pubid);
  let schemaRels: List = null;
  rel = table_open(PublicationNamespaceRelationId, RowExclusiveLock);
  // Check for duplicates. Note that this does not really prevent
  // duplicates, it's here just to provide nicer error message in common
  // case. The real protection is the unique key on the catalog.
  if (SearchSysCacheExists(PUBLICATIONNAMESPACEMAP, ObjectIdGetDatum(schemaid), ObjectIdGetDatum(pubid), 0, 0)) {
    table_close(rel, RowExclusiveLock);
    if (if_not_exists) {
      return cloneAs(ObjectAddress, InvalidObjectAddress);
    }
    throw ereport(21, $c, 836, 'publication_add_schema')(errcode(290948), errmsg("schema \"%s\" is already member of publication \"%s\"", get_namespace_name(schemaid), pub.name));
  }
  check_publication_add_schema(schemaid);
  const values = newArray<Datum>(3, 0);
  // Form a tuple
  fillAs(values, "datum", 0, 24);
  const nulls = newArray(3, false);
  fillAs(nulls, "bool", 0, 3);
  psschid = GetNewOidWithIndex(rel, PublicationNamespaceObjectIndexId, Anum_pg_publication_namespace_oid);
  values[Anum_pg_publication_namespace_oid - 1] = ObjectIdGetDatum(psschid);
  values[Anum_pg_publication_namespace_pnpubid - 1] = ObjectIdGetDatum(pubid);
  values[Anum_pg_publication_namespace_pnnspid - 1] = ObjectIdGetDatum(schemaid);
  tup = heap_form_tuple(rel.rd_att, values, nulls);
  // Insert tuple into catalog
  CatalogTupleInsert(rel, tup);
  heap_freetuple(tup);
  const myself = new ObjectAddress();
  myself.classId = 6237;
  myself.objectId = psschid;
  myself.objectSubId = 0;
  const referenced = new ObjectAddress();
  // Add dependency on the publication
  referenced.classId = 6104;
  referenced.objectId = pubid;
  referenced.objectSubId = 0;
  recordDependencyOn(myself, referenced, DEPENDENCY_AUTO);
  // Add dependency on the schema
  referenced.classId = 2615;
  referenced.objectId = schemaid;
  referenced.objectSubId = 0;
  recordDependencyOn(myself, referenced, DEPENDENCY_AUTO);
  // Close the table
  table_close(rel, RowExclusiveLock);
  // Invalidate relcache so that publication info is rebuilt. See
  // publication_add_relation for why we need to consider all the
  // partitions.
  schemaRels = GetSchemaPublicationRelations(schemaid, PUBLICATION_PART_ALL);
  InvalidatePublicationRels(schemaRels);
  return myself;
}

/**
 * Internal function to get the list of publication oids for a relation.
 *
 * If except_flag is true, returns the list of publication that specified the
 * relation in the EXCEPT clause; otherwise, returns the list of publications
 * in which relation is included.
 */
export function get_relation_publications(relid: Oid, except_flag: boolean): List {
  let result: List = null;
  let pubrellist: CatCList = null;
  // Find all publications associated with the relation.
  pubrellist = SearchSysCacheList(PUBLICATIONRELMAP, 1, ObjectIdGetDatum(relid), 0, 0);
  for (let i: number = 0; i < pubrellist.n_members; i++) {
    const tup: HeapTupleData = pubrellist.members[i].tuple;
    const pubrel: FormData_pg_publication_rel = FormData_pg_publication_rel.of(GETSTRUCT(tup));
    const pubid: Oid = pubrel.prpubid;
    if (pubrel.prexcept === except_flag) {
      result = lappend_oid(result, pubid);
    }
  }
  ReleaseCatCacheList(pubrellist);
  return result;
}

/** Gets list of publication oids for a relation. */
export function GetRelationIncludedPublications(relid: Oid): List {
  return get_relation_publications(relid, false);
}

/** Gets list of publication oids which has relation in the EXCEPT clause. */
export function GetRelationExcludedPublications(relid: Oid): List {
  return get_relation_publications(relid, true);
}

/**
 * Check whether the relation is referenced by any publication, either as a
 * published relation or in a publication's EXCEPT clause.
 */
export function RelationHasPublication(relid: Oid): boolean {
  let pubrellist: CatCList = null;
  let found: boolean = false;
  pubrellist = SearchSysCacheList(PUBLICATIONRELMAP, 1, ObjectIdGetDatum(relid), 0, 0);
  found = pubrellist.n_members > 0;
  ReleaseCatCacheList(pubrellist);
  return found;
}

/**
 * Internal function to get the list of relation oids for a publication.
 *
 * If except_flag is true, returns the list of relations specified in the
 * EXCEPT clause of the publication; otherwise, returns the list of relations
 * included in the publication.
 */
export function get_publication_relations(pubid: Oid, pub_partopt: PublicationPartOpt, except_flag: boolean): List {
  let result: List = null;
  let pubrelsrel: RelationData = null;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  // Find all relations associated with the publication.
  pubrelsrel = table_open(PublicationRelRelationId, AccessShareLock);
  const scankey = new ScanKeyData();
  ScanKeyInit(scankey, Anum_pg_publication_rel_prpubid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(pubid));
  scan = systable_beginscan(pubrelsrel, PublicationRelPrpubidIndexId, true, null, 1, scankey);
  result = null;
  while ((tup = systable_getnext(scan)) !== null) {
    let pubrel: FormData_pg_publication_rel = null;
    pubrel = FormData_pg_publication_rel.of(GETSTRUCT(tup));
    if (except_flag === pubrel.prexcept) {
      result = GetPubPartitionOptionRelations(result, pub_partopt, pubrel.prrelid);
    }
  }
  systable_endscan(scan);
  table_close(pubrelsrel, AccessShareLock);
  // Now sort and de-duplicate the result list
  list_sort(result, list_oid_cmp);
  list_deduplicate_oid(result);
  return result;
}

/**
 * Gets list of relation oids that are associated with a publication.
 *
 * This should only be used FOR TABLE publications, the FOR ALL TABLES/SEQUENCES
 * should use GetAllPublicationRelations().
 */
export function GetIncludedPublicationRelations(pubid: Oid, pub_partopt: PublicationPartOpt): List {
  return get_publication_relations(pubid, pub_partopt, false);
}

/**
 * Gets list of table oids that were specified in the EXCEPT clause for a
 * publication.
 *
 * This should only be used FOR ALL TABLES publications.
 */
export function GetExcludedPublicationTables(pubid: Oid, pub_partopt: PublicationPartOpt): List {
  return get_publication_relations(pubid, pub_partopt, true);
}

/** Gets list of publication oids for publications marked as FOR ALL TABLES. */
export function GetAllTablesPublications(): List {
  let result: List = null;
  let rel: RelationData = null;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  // Find all publications that are marked as for all tables.
  rel = table_open(PublicationRelationId, AccessShareLock);
  const scankey = new ScanKeyData();
  ScanKeyInit(scankey, Anum_pg_publication_puballtables, BTEqualStrategyNumber, F_BOOLEQ, BoolGetDatum(true));
  scan = systable_beginscan(rel, InvalidOid, false, null, 1, scankey);
  result = null;
  while ((tup = systable_getnext(scan)) !== null) {
    const oid: Oid = FormData_pg_publication.of(GETSTRUCT(tup)).oid;
    result = lappend_oid(result, oid);
  }
  systable_endscan(scan);
  table_close(rel, AccessShareLock);
  return result;
}

/**
 * Gets list of all relations published by FOR ALL TABLES/SEQUENCES
 * publication.
 *
 * If the publication publishes partition changes via their respective root
 * partitioned tables, we must exclude partitions in favor of including the
 * root partitioned tables. This is not applicable to FOR ALL SEQUENCES
 * publication.
 *
 * For a FOR ALL TABLES publication, the returned list excludes tables mentioned
 * in the EXCEPT clause.
 */
export function GetAllPublicationRelations(pubid: Oid, relkind: number, pubviaroot: boolean): List {
  let classRel: RelationData = null;
  let scan: TableScanDescData = null;
  let tuple: HeapTupleData = null;
  let result: List = null;
  let exceptlist: List = null;
  // EXCEPT filtering applies only to relations, not sequences
  if (relkind === RELKIND_RELATION) {
    exceptlist = GetExcludedPublicationTables(pubid, (pubviaroot ? PUBLICATION_PART_ROOT : PUBLICATION_PART_LEAF) >>> 0);
  }
  classRel = table_open(RelationRelationId, AccessShareLock);
  const key = allocArray(ScanKeyData, 1);
  ScanKeyInit(key[0], Anum_pg_class_relkind, BTEqualStrategyNumber, F_CHAREQ, CharGetDatum(relkind));
  scan = table_beginscan_catalog(classRel, 1, firstOf(key));
  while ((tuple = heap_getnext(scan, ForwardScanDirection)) !== null) {
    const relForm: FormData_pg_class = FormData_pg_class.of(GETSTRUCT(tuple));
    const relid: Oid = relForm.oid;
    if (is_publishable_class(relid, relForm) && !(relForm.relispartition && pubviaroot) && !list_member_oid(exceptlist, relid)) {
      result = lappend_oid(result, relid);
    }
  }
  table_endscan(scan);
  if (pubviaroot) {
    ScanKeyInit(key[0], Anum_pg_class_relkind, BTEqualStrategyNumber, F_CHAREQ, CharGetDatum(RELKIND_PARTITIONED_TABLE));
    scan = table_beginscan_catalog(classRel, 1, firstOf(key));
    while ((tuple = heap_getnext(scan, ForwardScanDirection)) !== null) {
      const relForm: FormData_pg_class = FormData_pg_class.of(GETSTRUCT(tuple));
      const relid: Oid = relForm.oid;
      if (is_publishable_class(relid, relForm) && !relForm.relispartition && !list_member_oid(exceptlist, relid)) {
        result = lappend_oid(result, relid);
      }
    }
    table_endscan(scan);
  }
  table_close(classRel, AccessShareLock);
  return result;
}

/**
 * Gets the list of schema oids for a publication.
 *
 * This should only be used FOR TABLES IN SCHEMA publications.
 */
export function GetPublicationSchemas(pubid: Oid): List {
  let result: List = null;
  let pubschsrel: RelationData = null;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  // Find all schemas associated with the publication
  pubschsrel = table_open(PublicationNamespaceRelationId, AccessShareLock);
  const scankey = new ScanKeyData();
  ScanKeyInit(scankey, Anum_pg_publication_namespace_pnpubid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(pubid));
  scan = systable_beginscan(pubschsrel, PublicationNamespacePnnspidPnpubidIndexId, true, null, 1, scankey);
  while ((tup = systable_getnext(scan)) !== null) {
    let pubsch: FormData_pg_publication_namespace = null;
    pubsch = FormData_pg_publication_namespace.of(GETSTRUCT(tup));
    result = lappend_oid(result, pubsch.pnnspid);
  }
  systable_endscan(scan);
  table_close(pubschsrel, AccessShareLock);
  return result;
}

/** Gets the list of publication oids associated with a specified schema. */
export function GetSchemaPublications(schemaid: Oid): List {
  let result: List = null;
  let pubschlist: CatCList = null;
  let i: number = 0;
  // Find all publications associated with the schema
  pubschlist = SearchSysCacheList(PUBLICATIONNAMESPACEMAP, 1, ObjectIdGetDatum(schemaid), 0, 0);
  for (i = 0; i < pubschlist.n_members; i++) {
    const tup: HeapTupleData = pubschlist.members[i].tuple;
    const pubid: Oid = FormData_pg_publication_namespace.of(GETSTRUCT(tup)).pnpubid;
    result = lappend_oid(result, pubid);
  }
  ReleaseCatCacheList(pubschlist);
  return result;
}

/** Get the list of publishable relation oids for a specified schema. */
export function GetSchemaPublicationRelations(schemaid: Oid, pub_partopt: PublicationPartOpt): List {
  let classRel: RelationData = null;
  let scan: TableScanDescData = null;
  let tuple: HeapTupleData = null;
  let result: List = null;
  classRel = table_open(RelationRelationId, AccessShareLock);
  const key = allocArray(ScanKeyData, 1);
  ScanKeyInit(key[0], Anum_pg_class_relnamespace, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(schemaid));
  // get all the relations present in the specified schema
  scan = table_beginscan_catalog(classRel, 1, firstOf(key));
  while ((tuple = heap_getnext(scan, ForwardScanDirection)) !== null) {
    const relForm: FormData_pg_class = FormData_pg_class.of(GETSTRUCT(tuple));
    const relid: Oid = relForm.oid;
    let relkind: number = 0;
    if (!is_publishable_class(relid, relForm)) {
      continue;
    }
    relkind = get_rel_relkind(relid);
    if (relkind === RELKIND_RELATION) {
      result = lappend_oid(result, relid);
    } else if (relkind === RELKIND_PARTITIONED_TABLE) {
      let partitionrels: List = null;
      // It is quite possible that some of the partitions are in a
      // different schema than the parent table, so we need to get such
      // partitions separately.
      partitionrels = GetPubPartitionOptionRelations(partitionrels, pub_partopt, relForm.oid);
      result = list_concat_unique_oid(result, partitionrels);
    }
  }
  table_endscan(scan);
  table_close(classRel, AccessShareLock);
  return result;
}

/**
 * Gets the list of all relations published by FOR TABLES IN SCHEMA
 * publication.
 */
export function GetAllSchemaPublicationRelations(pubid: Oid, pub_partopt: PublicationPartOpt): List {
  let result: List = null;
  const pubschemalist: List = GetPublicationSchemas(pubid);
  let cell: ListCell = null;
  for (let cell__state = { l: pubschemalist, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const schemaid: Oid = cell.oid_value;
    let schemaRels: List = null;
    schemaRels = GetSchemaPublicationRelations(schemaid, pub_partopt);
    result = list_concat(result, schemaRels);
  }
  return result;
}

/**
 * Get publication using oid
 *
 * The Publication struct and its data are palloc'ed here.
 */
export function GetPublication(pubid: Oid): Publication {
  let tup: HeapTupleData = null;
  let pub: Publication = null;
  let pubform: FormData_pg_publication = null;
  tup = SearchSysCache1(PUBLICATIONOID, ObjectIdGetDatum(pubid));
  if (tup === null) {
    throw elog(21, $c, 1308, 'GetPublication')("cache lookup failed for publication %u", pubid);
  }
  pubform = FormData_pg_publication.of(GETSTRUCT(tup));
  pub = new Publication();
  pub.oid = pubid;
  pub.name = pstrdup(pubform.pubname.data);
  pub.alltables = pubform.puballtables;
  pub.allsequences = pubform.puballsequences;
  pub.pubactions.pubinsert = pubform.pubinsert;
  pub.pubactions.pubupdate = pubform.pubupdate;
  pub.pubactions.pubdelete = pubform.pubdelete;
  pub.pubactions.pubtruncate = pubform.pubtruncate;
  pub.pubviaroot = pubform.pubviaroot;
  pub.pubgencols_type = pubform.pubgencols >>> 0;
  ReleaseSysCache(tup);
  return pub;
}

/** Get Publication using name. */
export function GetPublicationByName(pubname: Ptr, missing_ok: boolean): Publication {
  let oid: Oid = 0;
  oid = get_publication_oid(pubname, missing_ok);
  return oid !== 0 ? GetPublication(oid) : null;
}

/**
 * A helper function for pg_get_publication_tables() to check whether the
 * table with the given relid is published in the specified publication.
 *
 * This function evaluates the effective published OID based on the
 * publish_via_partition_root setting, rather than just checking catalog entries
 * (e.g., pg_publication_rel). For instance, when publish_via_partition_root is
 * false, it returns false for a parent partitioned table and returns true
 * for its leaf partitions, even if the parent is the one explicitly added
 * to the publication.
 *
 * For performance reasons, this function avoids the overhead of constructing
 * the complete list of published tables during the evaluation. It can execute
 * quickly even when the publication contains a large number of relations.
 *
 * Note: this leaks memory for the ancestors list into the current memory
 * context.
 */
export function is_table_publishable_in_publication(relid: Oid, pub: Publication): boolean {
  let relispartition: boolean = false;
  let ancestors: List = null;
  // For non-pubviaroot publications, a partitioned table is never the
  // effective published OID; only its leaf partitions can be.
  if (!pub.pubviaroot && get_rel_relkind(relid) === RELKIND_PARTITIONED_TABLE) {
    return false;
  }
  relispartition = get_rel_relispartition(relid);
  if (relispartition) {
    ancestors = get_partition_ancestors(relid);
  }
  if (pub.alltables) {
    // ALL TABLES with pubviaroot includes only regular tables or top-most
    // partitioned tables -- never child partitions.
    if (pub.pubviaroot && relispartition) {
      return false;
    }
    // For ALL TABLES publications, the table is published unless it
    // appears in the EXCEPT clause. Only the top-most can appear in the
    // EXCEPT clause, so exclusion must be evaluated at the top-most
    // ancestor if it has. These publications store only EXCEPT'ed tables
    // in pg_publication_rel, so checking existence is sufficient.
    //
    // Note that this existence check below would incorrectly return true
    // (published) for partitions when pubviaroot is enabled; however,
    // that case is already caught and returned false by the above check.
    return !SearchSysCacheExists(PUBLICATIONRELMAP, ObjectIdGetDatum(ancestors ? list_last_cell(ancestors).oid_value : relid), ObjectIdGetDatum(pub.oid), 0, 0);
  }
  // Non-ALL-TABLE publication cases.
  //
  // A table is published if it (or a containing schema) was explicitly
  // added, or if it is a partition whose ancestor was added.
  // If an ancestor is published, the partition's status depends on
  // publish_via_partition_root value.
  //
  // If it's true, the ancestor's relation OID is the effective published
  // OID, so the partition itself should be excluded (return false).
  //
  // If it's false, the partition is covered by its ancestor's presence in
  // the publication, it should be included (return true).
  if (relispartition && GetTopMostAncestorInPublication(pub.oid, ancestors, null) !== 0) {
    return !pub.pubviaroot;
  }
  // Check whether the table is explicitly published via pg_publication_rel
  // or pg_publication_namespace.
  return SearchSysCacheExists(PUBLICATIONRELMAP, ObjectIdGetDatum(relid), ObjectIdGetDatum(pub.oid), 0, 0) || SearchSysCacheExists(PUBLICATIONNAMESPACEMAP, ObjectIdGetDatum(get_rel_namespace(relid)), ObjectIdGetDatum(pub.oid), 0, 0);
}

/**
 * Helper function to get information of the tables in the given
 * publication(s).
 *
 * If filter_by_relid is true, only the row(s) for target_relid is returned;
 * if target_relid does not exist or is not part of the publications, zero
 * rows are returned.  If filter_by_relid is false, rows for all tables
 * within the specified publications are returned and target_relid is
 * ignored.
 *
 * Returns pubid, relid, column list, and row filter for each table.
 */
export function pg_get_publication_tables(fcinfo: FunctionCallInfoBaseData, pubnames: ArrayType, target_relid: Oid, filter_by_relid: boolean, pub_missing_ok: boolean): Datum {
  // State carried across SRF calls. We track the index ourselves instead of
  // using funcctx->call_cntr, so that concurrently dropped tables can be
  // skipped without emitting a row.
  // list of published_rel
  // current index into table_infos
  let funcctx: FuncCallContext = null;
  let ptstate: publication_tables_state = null;
  // stuff done only on the first call of the function
  if (fcinfo.flinfo.fn_extra === null) {
    let tupdesc: TupleDescData = null;
    let oldcontext: MemoryContextData = null;
    let table_infos: List = null;
    const elems = [null] as Arr<Arr<Datum>>;
    const nelems = [0];
    let i: number = 0;
    let viaroot: boolean = false;
    // create a function context for cross-call persistence
    funcctx = init_MultiFuncCall(fcinfo);
    // Preliminary check if the specified table can be published in the
    // first place. If not, we can return early without checking the given
    // publications and the table.
    if (filter_by_relid && !is_publishable_table(target_relid)) {
      {
        let rsi: ReturnSetInfo = null;
        end_MultiFuncCall(fcinfo, funcctx);
        rsi = fcinfo.resultinfo as any as ReturnSetInfo;
        rsi.isDone = ExprEndResult;
        fcinfo.isnull = true;
        return 0;
      }
    }
    // switch to memory context appropriate for multiple function calls
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    // Deconstruct the parameter into elements where each element is a
    // publication name.
    deconstruct_array_builtin(pubnames, TEXTOID, elems, null, nelems);
    // Get Oids of tables from each publication.
    for (i = 0; i < nelems[0]; i++) {
      let pub_elem: Publication = null;
      let pub_elem_tables: List = null;
      let lc: ListCell = null;
      pub_elem = GetPublicationByName(text_to_cstring(DatumGetPointer(elems[0][i])), pub_missing_ok);
      if (pub_elem === null) {
        continue;
      }
      if (filter_by_relid) {
        // Check if the given table is published for the publication
        if (is_table_publishable_in_publication(target_relid, pub_elem)) {
          pub_elem_tables = list_make1_impl(T_OidList, list_make_oid_cell(target_relid));
        }
      } else {
        // Publications support partitioned tables. If
        // publish_via_partition_root is false, all changes are
        // replicated using leaf partition identity and schema, so we
        // only need those. Otherwise, get the partitioned table
        // itself.
        if (pub_elem.alltables) {
          pub_elem_tables = GetAllPublicationRelations(pub_elem.oid, RELKIND_RELATION, pub_elem.pubviaroot);
        } else {
          let relids: List = null;
          let schemarelids: List = null;
          relids = GetIncludedPublicationRelations(pub_elem.oid, (pub_elem.pubviaroot ? PUBLICATION_PART_ROOT : PUBLICATION_PART_LEAF) >>> 0);
          schemarelids = GetAllSchemaPublicationRelations(pub_elem.oid, (pub_elem.pubviaroot ? PUBLICATION_PART_ROOT : PUBLICATION_PART_LEAF) >>> 0);
          pub_elem_tables = list_concat_unique_oid(relids, schemarelids);
        }
      }
      // Record the published table and the corresponding publication so
      // that we can get row filters and column lists later.
      //
      // When a table is published by multiple publications, to obtain
      // all row filters and column lists, the structure related to this
      // table will be recorded multiple times.
      for (let lc__state = { l: pub_elem_tables, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const table_info: published_rel = new published_rel();
        table_info.relid = lc.oid_value;
        table_info.pubid = pub_elem.oid;
        table_infos = lappend(table_infos, table_info);
      }
      // At least one publication is using publish_via_partition_root.
      if (pub_elem.pubviaroot) {
        viaroot = true;
      }
    }
    // If the publication publishes partition changes via their respective
    // root partitioned tables, we must exclude partitions in favor of
    // including the root partitioned tables. Otherwise, the function
    // could return both the child and parent tables which could cause
    // data of the child table to be double-published on the subscriber
    // side.
    if (viaroot) {
      filter_partitions(table_infos);
    }
    // Construct a tuple descriptor for the result rows.
    tupdesc = CreateTemplateTupleDesc(NUM_PUBLICATION_TABLES_ELEM);
    TupleDescInitEntry(tupdesc, 1, $("pubid"), OIDOID, -1, 0);
    TupleDescInitEntry(tupdesc, 2, $("relid"), OIDOID, -1, 0);
    TupleDescInitEntry(tupdesc, 3, $("attrs"), INT2VECTOROID, -1, 0);
    TupleDescInitEntry(tupdesc, 4, $("qual"), PG_NODE_TREEOID, -1, 0);
    TupleDescFinalize(tupdesc);
    funcctx.tuple_desc = BlessTupleDesc(tupdesc);
    // Store the state to be used across SRF calls.
    ptstate = new publication_tables_state();
    ptstate.table_infos = table_infos;
    ptstate.curr_idx = 0;
    funcctx.user_fctx = ptstate;
    MemoryContextSwitchTo(oldcontext);
  }
  // stuff done on every call of the function
  funcctx = per_MultiFuncCall(fcinfo);
  ptstate = funcctx.user_fctx;
  while (ptstate.curr_idx < list_length(ptstate.table_infos)) {
    let pubtuple: HeapTupleData = null;
    let rettuple: HeapTupleData = null;
    let pub: Publication = null;
    const table_info: published_rel = list_nth(ptstate.table_infos, ptstate.curr_idx);
    const relid: Oid = table_info.relid;
    let rel: RelationData = null;
    let schemaid: Oid = 0;
    // Advance the index for the next call.
    ptstate.curr_idx++;
    // The table OIDs were collected earlier, so a table may have been
    // dropped before we get here. try_table_open() returns NULL if it is
    // already gone, in which case we skip it; such tables are simply
    // absent from the result set, which is the expected point-in-time
    // behavior.
    rel = try_table_open(relid, AccessShareLock);
    if (rel === null) {
      continue;
    }
    // Form tuple with appropriate data.
    pub = GetPublication(table_info.pubid);
    const values = padArray(newArray<Datum>(4, 0), [0]);
    values[0] = ObjectIdGetDatum(pub.oid);
    values[1] = ObjectIdGetDatum(relid);
    // We don't consider row filters or column lists for FOR ALL TABLES or
    // FOR TABLES IN SCHEMA publications.
    schemaid = rel.rd_rel.relnamespace;
    if (!pub.alltables && !SearchSysCacheExists(PUBLICATIONNAMESPACEMAP, ObjectIdGetDatum(schemaid), ObjectIdGetDatum(pub.oid), 0, 0)) {
      pubtuple = SearchSysCacheCopy(PUBLICATIONRELMAP, ObjectIdGetDatum(relid), ObjectIdGetDatum(pub.oid), 0, 0);
    }
    const nulls = padArray(newArray(4, false), [false]);
    if (pubtuple !== null) {
      // Lookup the column list attribute.
      values[2] = SysCacheGetAttr(PUBLICATIONRELMAP, pubtuple, Anum_pg_publication_rel_prattrs, subArr(nulls, 2));
      // Null indicates no filter.
      values[3] = SysCacheGetAttr(PUBLICATIONRELMAP, pubtuple, Anum_pg_publication_rel_prqual, subArr(nulls, 3));
    } else {
      nulls[2] = true;
      nulls[3] = true;
    }
    // Show all columns when the column list is not specified.
    if (nulls[2]) {
      let nattnums: number = 0;
      let attnums: Arr<number> = null;
      const desc: TupleDescData = rel.rd_att;
      let i: number = 0;
      attnums = numbers(Int16Array, desc.natts);
      for (i = 0; i < desc.natts; i++) {
        const att: FormData_pg_attribute = TupleDescAttr(desc, i);
        if (att.attisdropped) {
          continue;
        }
        if (att.attgenerated) {
          // We only support replication of STORED generated cols.
          if (att.attgenerated !== ATTRIBUTE_GENERATED_STORED) {
            continue;
          }
          // User hasn't requested to replicate STORED generated
          // cols.
          if (pub.pubgencols_type !== PUBLISH_GENCOLS_STORED) {
            continue;
          }
        }
        attnums[nattnums++] = att.attnum;
      }
      if (nattnums > 0) {
        values[2] = buildint2vector(attnums, nattnums) ?? 0;
        nulls[2] = false;
      }
    }
    table_close(rel, AccessShareLock);
    rettuple = heap_form_tuple(funcctx.tuple_desc, values, nulls);
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return HeapTupleGetDatum(rettuple);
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

export function pg_get_publication_tables_a(fcinfo: FunctionCallInfoBaseData): Datum {
  // Get information for all tables in the given publications.
  // filter_by_relid is false so all tables are returned; pub_missing_ok is
  // false for backward compatibility.
  return pg_get_publication_tables(fcinfo, ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value))), InvalidOid, false, false);
}

export function pg_get_publication_tables_b(fcinfo: FunctionCallInfoBaseData): Datum {
  // Get information for the specified table in the given publications. The
  // SQL-level function is declared STRICT, so target_relid is guaranteed to
  // be non-NULL here.
  return pg_get_publication_tables(fcinfo, ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value))), DatumGetObjectId(fcinfo.args[1].value), true, true);
}

/** Returns Oids of sequences in a publication. */
export function pg_get_publication_sequences(fcinfo: FunctionCallInfoBaseData): Datum {
  let funcctx: FuncCallContext = null;
  let sequences: List = null;
  // stuff done only on the first call of the function
  if (fcinfo.flinfo.fn_extra === null) {
    const pubname: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
    let publication: Publication = null;
    let oldcontext: MemoryContextData = null;
    // create a function context for cross-call persistence
    funcctx = init_MultiFuncCall(fcinfo);
    // switch to memory context appropriate for multiple function calls
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    publication = GetPublicationByName(pubname, false);
    if (publication.allsequences) {
      sequences = GetAllPublicationRelations(publication.oid, RELKIND_SEQUENCE, false);
    }
    funcctx.user_fctx = sequences;
    MemoryContextSwitchTo(oldcontext);
  }
  // stuff done on every call of the function
  funcctx = per_MultiFuncCall(fcinfo);
  sequences = funcctx.user_fctx;
  if (funcctx.call_cntr < BigInt.asUintN(64, BigInt(list_length(sequences)))) {
    const relid: Oid = list_nth_oid(sequences, Number(BigInt.asIntN(32, funcctx.call_cntr)));
    {
      let rsi: ReturnSetInfo = null;
      funcctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return ObjectIdGetDatum(relid);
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
