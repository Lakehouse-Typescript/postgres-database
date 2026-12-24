// pg_class.c
//   routines to support manipulation of the pg_class relation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/pg_class.c
import { errdetail } from '../utils/error/elog.ts';
import { RELKIND_COMPOSITE_TYPE, RELKIND_FOREIGN_TABLE, RELKIND_INDEX, RELKIND_MATVIEW, RELKIND_PARTITIONED_INDEX, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_SEQUENCE, RELKIND_TOASTVALUE, RELKIND_VIEW } from '../../include/catalog/pg_class_d.ts';
import { elog } from '../../runtime/error.ts';

/** For error reports. */
const $c = 'pg_class.c';

/**
 * Issue an errdetail() informing that the relkind is not supported for this
 * operation.
 */
export function errdetail_relkind_not_supported(relkind: number): number {
  switch (relkind) {
    case RELKIND_RELATION:
      return errdetail("This operation is not supported for tables.");
    case RELKIND_INDEX:
      return errdetail("This operation is not supported for indexes.");
    case RELKIND_SEQUENCE:
      return errdetail("This operation is not supported for sequences.");
    case RELKIND_TOASTVALUE:
      return errdetail("This operation is not supported for TOAST tables.");
    case RELKIND_VIEW:
      return errdetail("This operation is not supported for views.");
    case RELKIND_MATVIEW:
      return errdetail("This operation is not supported for materialized views.");
    case RELKIND_COMPOSITE_TYPE:
      return errdetail("This operation is not supported for composite types.");
    case RELKIND_FOREIGN_TABLE:
      return errdetail("This operation is not supported for foreign tables.");
    case RELKIND_PARTITIONED_TABLE:
      return errdetail("This operation is not supported for partitioned tables.");
    case RELKIND_PARTITIONED_INDEX:
      return errdetail("This operation is not supported for partitioned indexes.");
    default:
      throw elog(21, $c, 49, 'errdetail_relkind_not_supported')("unrecognized relkind: '%c'", relkind);
      return 0;
  }
}
