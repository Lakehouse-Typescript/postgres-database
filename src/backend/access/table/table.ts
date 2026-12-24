// table.c
//   Generic routines for table related code.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/table/table.c
//
//
// NOTES
//   This file contains table_ routines that implement access to tables (in
//   contrast to other relation types like indexes) that are independent of
//   individual table access methods.
import { relation_close, relation_open, relation_openrv, relation_openrv_extended, try_relation_open } from '../common/relation.ts';
import { errdetail_relkind_not_supported } from '../../catalog/pg_class.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { RELKIND_FOREIGN_TABLE, RELKIND_MATVIEW, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_SEQUENCE, RELKIND_TOASTVALUE, RELKIND_VIEW } from '../../../include/catalog/pg_class_d.ts';
import { ereport } from '../../../runtime/error.ts';
import type { RangeVar } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { LOCKMODE } from '../../../include/storage/lockdefs.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'table.c';

/**
 *   table_open - open a table relation by relation OID
 *
 *   This is essentially relation_open plus check that the relation
 *   is not an index nor a composite type.  (The caller should also
 *   check that it's not a view or foreign table before assuming it has
 *   storage.)
 */
export function table_open(relationId: Oid, lockmode: LOCKMODE): RelationData {
  let r: RelationData = null;
  r = relation_open(relationId, lockmode);
  validate_relation_as_table(r);
  return r;
}

/**
 *   try_table_open - open a table relation by relation OID
 *
 *   Same as table_open, except return NULL instead of failing
 *   if the relation does not exist.
 */
export function try_table_open(relationId: Oid, lockmode: LOCKMODE): RelationData {
  let r: RelationData = null;
  r = try_relation_open(relationId, lockmode);
  // leave if table does not exist
  if (r === null) {
    return null;
  }
  validate_relation_as_table(r);
  return r;
}

/**
 *   table_openrv - open a table relation specified
 *   by a RangeVar node
 *
 *   As above, but relation is specified by a RangeVar.
 */
export function table_openrv(relation: RangeVar, lockmode: LOCKMODE): RelationData {
  let r: RelationData = null;
  r = relation_openrv(relation, lockmode);
  validate_relation_as_table(r);
  return r;
}

/**
 *   table_openrv_extended - open a table relation specified
 *   by a RangeVar node
 *
 *   As above, but optionally return NULL instead of failing for
 *   relation-not-found.
 */
export function table_openrv_extended(relation: RangeVar, lockmode: LOCKMODE, missing_ok: boolean): RelationData {
  let r: RelationData = null;
  r = relation_openrv_extended(relation, lockmode, missing_ok);
  if (r) {
    validate_relation_as_table(r);
  }
  return r;
}

/**
 *   table_close - close a table
 *
 *   If lockmode is not "NoLock", we then release the specified lock.
 *
 *   Note that it is often sensible to hold a lock beyond relation_close;
 *   in that case, the lock is released automatically at xact end.
 *   ----------------
 */
export function table_close(relation: RelationData, lockmode: LOCKMODE): void {
  relation_close(relation, lockmode);
}

/**
 *   validate_relation_as_table
 *
 *   Make sure relkind is table-like, that is, something that could be read
 *   from or written to directly in a query.
 */
export function validate_relation_as_table(r: RelationData): void {
  if (r.rd_rel.relkind !== RELKIND_RELATION && r.rd_rel.relkind !== RELKIND_SEQUENCE && r.rd_rel.relkind !== RELKIND_TOASTVALUE && r.rd_rel.relkind !== RELKIND_VIEW && r.rd_rel.relkind !== RELKIND_MATVIEW && r.rd_rel.relkind !== RELKIND_FOREIGN_TABLE && r.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE) {
    throw ereport(21, $c, 148, 'validate_relation_as_table')(errcode(151027844), errmsg("cannot open relation \"%s\"", r.rd_rel.relname.data), errdetail_relkind_not_supported(r.rd_rel.relkind));
  }
}
