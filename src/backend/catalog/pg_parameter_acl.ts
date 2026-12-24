// pg_parameter_acl.c
//   routines to support manipulation of the pg_parameter_acl relation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/pg_parameter_acl.c
import { heap_form_tuple, heap_freetuple } from '../access/common/heaptuple.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { GetNewOidWithIndex } from './catalog.ts';
import { CatalogTupleInsert } from './indexing.ts';
import { cstring_to_text } from '../utils/adt/varlena.ts';
import { GetSysCacheOid } from '../utils/cache/syscache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { check_GUC_name_for_parameter_acl, convert_GUC_name_for_parameter_acl } from '../utils/misc/guc.ts';
import { Anum_pg_parameter_acl_oid, Anum_pg_parameter_acl_paracl, Anum_pg_parameter_acl_parname, ParameterAclOidIndexId, ParameterAclRelationId } from '../../include/catalog/pg_parameter_acl_d.ts';
import { PARAMETERACLNAME } from '../../include/catalog/syscache_ids.ts';
import { NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { Arr, Datum, Ptr, newArray, padArray } from '../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'pg_parameter_acl.c';

/**
 * ParameterAclLookup - Given a configuration parameter name,
 * look up the associated configuration parameter ACL's OID.
 *
 * If missing_ok is false, throw an error if ACL entry not found.  If
 * true, just return InvalidOid.
 */
export function ParameterAclLookup(parameter: Ptr, missing_ok: boolean): Oid {
  let oid: Oid = 0;
  let parname: Ptr = null;
  // Convert name to the form it should have in pg_parameter_acl...
  parname = convert_GUC_name_for_parameter_acl(parameter);
  // ... and look it up
  oid = GetSysCacheOid(PARAMETERACLNAME, 1, cstring_to_text(parname) ?? 0, 0, 0, 0);
  if (oid === 0 && !missing_ok) {
    throw ereport(21, $c, 49, 'ParameterAclLookup')(errcode(67137668), errmsg("parameter ACL \"%s\" does not exist", parameter));
  }
  pfree(parname);
  return oid;
}

/**
 * ParameterAclCreate
 *
 * Add a new tuple to pg_parameter_acl.
 *
 * parameter: the parameter name to create an entry for.
 * Caller should have verified that there's no such entry already.
 *
 * Returns the new entry's OID.
 */
export function ParameterAclCreate(parameter: Ptr): Oid {
  let parameterId: Oid = 0;
  let parname: Ptr = null;
  let rel: RelationData = null;
  let tupDesc: TupleDescData = null;
  let tuple: HeapTupleData = null;
  // To prevent cluttering pg_parameter_acl with useless entries, insist
  // that the name be valid.
  check_GUC_name_for_parameter_acl(parameter);
  // Convert name to the form it should have in pg_parameter_acl.
  parname = convert_GUC_name_for_parameter_acl(parameter);
  // Create and insert a new record containing a null ACL.
  //
  // We don't take a strong enough lock to prevent concurrent insertions,
  // relying instead on the unique index.
  rel = table_open(ParameterAclRelationId, RowExclusiveLock);
  tupDesc = rel.rd_att;
  parameterId = GetNewOidWithIndex(rel, ParameterAclOidIndexId, Anum_pg_parameter_acl_oid);
  const values = padArray(newArray<Datum>(3, 0), [0]);
  values[Anum_pg_parameter_acl_oid - 1] = ObjectIdGetDatum(parameterId);
  values[Anum_pg_parameter_acl_parname - 1] = cstring_to_text(parname) ?? 0;
  const nulls = padArray(newArray(3, false), [false]);
  nulls[Anum_pg_parameter_acl_paracl - 1] = true;
  tuple = heap_form_tuple(tupDesc, values, nulls);
  CatalogTupleInsert(rel, tuple);
  // Close pg_parameter_acl, but keep lock till commit.
  heap_freetuple(tuple);
  table_close(rel, NoLock);
  return parameterId;
}
