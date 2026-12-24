// pg_conversion.c
//   routines to support manipulation of the pg_conversion relation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/pg_conversion.c
import { heap_form_tuple, heap_freetuple } from '../access/common/heaptuple.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { GetNewOidWithIndex } from './catalog.ts';
import { CatalogTupleInsert } from './indexing.ts';
import { RunObjectPostCreateHook, object_access_hook } from './objectaccess.ts';
import { recordDependencyOn, recordDependencyOnCurrentExtension } from './pg_depend.ts';
import { recordDependencyOnOwner } from './pg_shdepend.ts';
import { namestrcpy } from '../utils/adt/name.ts';
import { ReleaseCatCacheList } from '../utils/cache/catcache.ts';
import { SearchSysCacheExists, SearchSysCacheList } from '../utils/cache/syscache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { pg_encoding_to_char_private } from '../../common/encnames.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { NameData } from '../../include/c.ts';
import { DEPENDENCY_NORMAL } from '../../include/catalog/dependency.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { FormData_pg_conversion } from '../../include/catalog/pg_conversion.ts';
import { Anum_pg_conversion_condefault, Anum_pg_conversion_conforencoding, Anum_pg_conversion_conname, Anum_pg_conversion_connamespace, Anum_pg_conversion_conowner, Anum_pg_conversion_conproc, Anum_pg_conversion_contoencoding, Anum_pg_conversion_oid, ConversionOidIndexId, ConversionRelationId, Natts_pg_conversion } from '../../include/catalog/pg_conversion_d.ts';
import { NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { CONDEFAULT, CONNAMENSP } from '../../include/catalog/syscache_ids.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { Arr, Datum, Ptr, newArray } from '../../runtime/c.ts';
import { BoolGetDatum, Int32GetDatum, NameGetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { CatCList } from '../../include/utils/catcache.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'pg_conversion.c';

/**
 * ConversionCreate
 *
 * Add a new tuple to pg_conversion.
 */
export function ConversionCreate(conname: Ptr, connamespace: Oid, conowner: Oid, conforencoding: number, contoencoding: number, conproc: Oid, def: boolean): ObjectAddress {
  let i: number = 0;
  let rel: RelationData = null;
  let tupDesc: TupleDescData = null;
  let tup: HeapTupleData = null;
  let oid: Oid = 0;
  // sanity checks
  if (conname === null) {
    throw elog(21, $c, 56, 'ConversionCreate')("no conversion name supplied");
  }
  // make sure there is no existing conversion of same name
  if (SearchSysCacheExists(CONNAMENSP, conname ?? 0, ObjectIdGetDatum(connamespace), 0, 0)) {
    throw ereport(21, $c, 62, 'ConversionCreate')(errcode(290948), errmsg("conversion \"%s\" already exists", conname));
  }
  if (def) {
    // make sure there is no existing default <for encoding><to encoding>
    // pair in this name space
    if (FindDefaultConversion(connamespace, conforencoding, contoencoding)) {
      throw ereport(21, $c, 75, 'ConversionCreate')(errcode(290948), errmsg("default conversion for %s to %s already exists", pg_encoding_to_char_private(conforencoding), pg_encoding_to_char_private(contoencoding)));
    }
  }
  // open pg_conversion
  rel = table_open(ConversionRelationId, RowExclusiveLock);
  tupDesc = rel.rd_att;
  const values = newArray<Datum>(8, 0);
  const nulls = newArray(8, false);
  // initialize nulls and values
  for (i = 0; i < Natts_pg_conversion; i++) {
    nulls[i] = false;
    values[i] = 0;
  }
  const cname_ = NameData.alloc();
  // form a tuple
  namestrcpy(cname_, conname);
  oid = GetNewOidWithIndex(rel, ConversionOidIndexId, Anum_pg_conversion_oid);
  values[Anum_pg_conversion_oid - 1] = ObjectIdGetDatum(oid);
  values[Anum_pg_conversion_conname - 1] = NameGetDatum(cname_);
  values[Anum_pg_conversion_connamespace - 1] = ObjectIdGetDatum(connamespace);
  values[Anum_pg_conversion_conowner - 1] = ObjectIdGetDatum(conowner);
  values[Anum_pg_conversion_conforencoding - 1] = Int32GetDatum(conforencoding);
  values[Anum_pg_conversion_contoencoding - 1] = Int32GetDatum(contoencoding);
  values[Anum_pg_conversion_conproc - 1] = ObjectIdGetDatum(conproc);
  values[Anum_pg_conversion_condefault - 1] = BoolGetDatum(def);
  tup = heap_form_tuple(tupDesc, values, nulls);
  // insert a new tuple
  CatalogTupleInsert(rel, tup);
  const myself = new ObjectAddress();
  myself.classId = ConversionRelationId;
  myself.objectId = oid;
  myself.objectSubId = 0;
  const referenced = new ObjectAddress();
  // create dependency on conversion procedure
  referenced.classId = ProcedureRelationId;
  referenced.objectId = conproc;
  referenced.objectSubId = 0;
  recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
  // create dependency on namespace
  referenced.classId = NamespaceRelationId;
  referenced.objectId = connamespace;
  referenced.objectSubId = 0;
  recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
  // create dependency on owner
  recordDependencyOnOwner(ConversionRelationId, oid, conowner);
  // dependency on extension
  recordDependencyOnCurrentExtension(myself, false);
  // Post creation hook for new conversion
  if (object_access_hook) {
    RunObjectPostCreateHook(2607, oid, 0, false);
  }
  heap_freetuple(tup);
  table_close(rel, RowExclusiveLock);
  return myself;
}

/**
 * FindDefaultConversion
 *
 * Find "default" conversion proc by for_encoding and to_encoding in the
 * given namespace.
 *
 * If found, returns the procedure's oid, otherwise InvalidOid.  Note that
 * you get the procedure's OID not the conversion's OID!
 */
export function FindDefaultConversion(name_space: Oid, for_encoding: number, to_encoding: number): Oid {
  let catlist: CatCList = null;
  let tuple: HeapTupleData = null;
  let body: FormData_pg_conversion = null;
  let proc: Oid = InvalidOid;
  let i: number = 0;
  catlist = SearchSysCacheList(CONDEFAULT, 3, ObjectIdGetDatum(name_space), Int32GetDatum(for_encoding), Int32GetDatum(to_encoding));
  for (i = 0; i < catlist.n_members; i++) {
    tuple = catlist.members[i].tuple;
    body = FormData_pg_conversion.of(GETSTRUCT(tuple));
    if (body.condefault) {
      proc = body.conproc;
      break;
    }
  }
  ReleaseCatCacheList(catlist);
  return proc;
}
