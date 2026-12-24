// pg_range.c
//   routines to support manipulation of the pg_range relation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/pg_range.c
import { heap_form_tuple, heap_freetuple } from '../access/common/heaptuple.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { add_exact_object_address, free_object_addresses, new_object_addresses, record_object_address_dependencies } from './dependency.ts';
import { CatalogTupleDelete, CatalogTupleInsert } from './indexing.ts';
import { recordDependencyOn } from './pg_depend.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { DEPENDENCY_INTERNAL, DEPENDENCY_NORMAL } from '../../include/catalog/dependency.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { Anum_pg_range_rngcanonical, Anum_pg_range_rngcollation, Anum_pg_range_rngconstruct2, Anum_pg_range_rngconstruct3, Anum_pg_range_rngmltconstruct0, Anum_pg_range_rngmltconstruct1, Anum_pg_range_rngmltconstruct2, Anum_pg_range_rngmultitypid, Anum_pg_range_rngsubdiff, Anum_pg_range_rngsubopc, Anum_pg_range_rngsubtype, Anum_pg_range_rngtypid, RangeRelationId, RangeTypidIndexId } from '../../include/catalog/pg_range_d.ts';
import { TypeRelationId } from '../../include/catalog/pg_type_d.ts';
import { RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { Arr, Datum, allocArray, fillAs, firstOf, newArray } from '../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../runtime/datum.ts';
import type { ObjectAddresses } from './dependency.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { RegProcedure } from '../../include/c.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/**
 * RangeCreate
 *   Create an entry in pg_range.
 */
export function RangeCreate(rangeTypeOid: Oid, rangeSubType: Oid, rangeCollation: Oid, rangeSubOpclass: Oid, rangeCanonical: RegProcedure, rangeSubDiff: RegProcedure, multirangeTypeOid: Oid, rangeConstruct2: RegProcedure, rangeConstruct3: RegProcedure, mltrngConstruct0: RegProcedure, mltrngConstruct1: RegProcedure, mltrngConstruct2: RegProcedure): void {
  let pg_range: RelationData = null;
  let tup: HeapTupleData = null;
  let addrs: ObjectAddresses = null;
  pg_range = table_open(RangeRelationId, RowExclusiveLock);
  const nulls = newArray(12, false);
  fillAs(nulls, "bool", 0, 12);
  const values = newArray<Datum>(12, 0);
  values[Anum_pg_range_rngtypid - 1] = ObjectIdGetDatum(rangeTypeOid);
  values[Anum_pg_range_rngsubtype - 1] = ObjectIdGetDatum(rangeSubType);
  values[Anum_pg_range_rngcollation - 1] = ObjectIdGetDatum(rangeCollation);
  values[Anum_pg_range_rngsubopc - 1] = ObjectIdGetDatum(rangeSubOpclass);
  values[Anum_pg_range_rngcanonical - 1] = ObjectIdGetDatum(rangeCanonical);
  values[Anum_pg_range_rngsubdiff - 1] = ObjectIdGetDatum(rangeSubDiff);
  values[Anum_pg_range_rngmultitypid - 1] = ObjectIdGetDatum(multirangeTypeOid);
  values[Anum_pg_range_rngconstruct2 - 1] = ObjectIdGetDatum(rangeConstruct2);
  values[Anum_pg_range_rngconstruct3 - 1] = ObjectIdGetDatum(rangeConstruct3);
  values[Anum_pg_range_rngmltconstruct0 - 1] = ObjectIdGetDatum(mltrngConstruct0);
  values[Anum_pg_range_rngmltconstruct1 - 1] = ObjectIdGetDatum(mltrngConstruct1);
  values[Anum_pg_range_rngmltconstruct2 - 1] = ObjectIdGetDatum(mltrngConstruct2);
  tup = heap_form_tuple(pg_range.rd_att, values, nulls);
  CatalogTupleInsert(pg_range, tup);
  heap_freetuple(tup);
  // record type's dependencies on range-related items
  addrs = new_object_addresses();
  const myself = new ObjectAddress();
  myself.classId = 1247;
  myself.objectId = rangeTypeOid;
  myself.objectSubId = 0;
  const referenced = new ObjectAddress();
  referenced.classId = 1247;
  referenced.objectId = rangeSubType;
  referenced.objectSubId = 0;
  add_exact_object_address(referenced, addrs);
  referenced.classId = 2616;
  referenced.objectId = rangeSubOpclass;
  referenced.objectSubId = 0;
  add_exact_object_address(referenced, addrs);
  if (rangeCollation !== 0) {
    referenced.classId = 3456;
    referenced.objectId = rangeCollation;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  if (rangeCanonical !== 0) {
    referenced.classId = 1255;
    referenced.objectId = rangeCanonical;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  if (rangeSubDiff !== 0) {
    referenced.classId = 1255;
    referenced.objectId = rangeSubDiff;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs);
  }
  record_object_address_dependencies(myself, addrs, DEPENDENCY_NORMAL);
  free_object_addresses(addrs);
  const referencing = new ObjectAddress();
  // record multirange type's dependency on the range type
  referencing.classId = TypeRelationId;
  referencing.objectId = multirangeTypeOid;
  referencing.objectSubId = 0;
  recordDependencyOn(referencing, myself, DEPENDENCY_INTERNAL);
  table_close(pg_range, RowExclusiveLock);
}

/**
 * RangeDelete
 *   Remove the pg_range entry for the specified type.
 */
export function RangeDelete(rangeTypeOid: Oid): void {
  let pg_range: RelationData = null;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  pg_range = table_open(RangeRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 1);
  ScanKeyInit(key[0], Anum_pg_range_rngtypid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(rangeTypeOid));
  scan = systable_beginscan(pg_range, RangeTypidIndexId, true, null, 1, firstOf(key));
  while ((tup = systable_getnext(scan)) !== null) {
    CatalogTupleDelete(pg_range, tup.t_self);
  }
  systable_endscan(scan);
  table_close(pg_range, RowExclusiveLock);
}
