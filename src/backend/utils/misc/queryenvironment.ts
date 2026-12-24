// queryenvironment.c
//   Query environment, to store context-specific values like ephemeral named
//   relations.  Initial use is for named tuplestores for delta information
//   from "normal" relations.
//
// The initial implementation uses a list because the number of such relations
// in any one context is expected to be very small.  If that becomes a
// performance problem, the implementation can be changed with no other impact
// on callers, since this is an opaque structure.  This is the reason to
// require a create function.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/misc/queryenvironment.c
import { table_close, table_open } from '../../access/table/table.ts';
import { lappend, list_delete } from '../../nodes/list.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { NoLock } from '../../../include/storage/lockdefs.ts';
import { Layout, Ptr, Struct, elemAt } from '../../../runtime/c.ts';
import { strcmp } from '../../../runtime/libc.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { EphemeralNamedRelationData, EphemeralNamedRelationMetadataData } from '../../../include/utils/queryenvironment.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** Private state of a query environment. */
export class QueryEnvironment extends Struct {
  namedRelList: List = null;
  $copy(s: any): void { this.namedRelList = s.namedRelList; }
  $clear(): void { this.namedRelList = null; }
  static at(p: QueryEnvironment, i: number): QueryEnvironment { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["namedRelList", 0, "ptr", 0]];
}

/** Private state of a query environment. */
export function create_queryEnv(): QueryEnvironment {
  return new QueryEnvironment();
}

export function get_visible_ENR_metadata(queryEnv: QueryEnvironment, refname: Ptr): EphemeralNamedRelationMetadataData {
  let enr: EphemeralNamedRelationData = null;
  if (queryEnv === null) {
    return null;
  }
  enr = get_ENR(queryEnv, refname);
  if (enr) {
    return enr;
  }
  return null;
}

/**
 * Register a named relation for use in the given environment.
 *
 * If this is intended exclusively for planning purposes, the tstate field can
 * be left NULL;
 */
export function register_ENR(queryEnv: QueryEnvironment, enr: EphemeralNamedRelationData): void {
  queryEnv.namedRelList = lappend(queryEnv.namedRelList, enr);
}

/**
 * Unregister an ephemeral relation by name.  This will probably be a rarely
 * used function, but seems like it should be provided "just in case".
 */
export function unregister_ENR(queryEnv: QueryEnvironment, name: Ptr): void {
  let match: EphemeralNamedRelationData = null;
  match = get_ENR(queryEnv, name);
  if (match) {
    queryEnv.namedRelList = list_delete(queryEnv.namedRelList, match);
  }
}

/**
 * This returns an ENR if there is a name match in the given collection.  It
 * must quietly return NULL if no match is found.
 */
export function get_ENR(queryEnv: QueryEnvironment, name: Ptr): EphemeralNamedRelationData {
  let lc: ListCell = null;
  if (queryEnv === null) {
    return null;
  }
  for (let lc__state = { l: queryEnv.namedRelList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const enr: EphemeralNamedRelationData = lc.ptr_value;
    if (strcmp(enr.name, name) === 0) {
      return enr;
    }
  }
  return null;
}

/**
 * Gets the TupleDesc for a Ephemeral Named Relation, based on which field was
 * filled.
 *
 * When the TupleDesc is based on a relation from the catalogs, we count on
 * that relation being used at the same time, so that appropriate locks will
 * already be held.  Locking here would be too late anyway.
 */
export function ENRMetadataGetTupDesc(enrmd: EphemeralNamedRelationMetadataData): TupleDescData {
  let tupdesc: TupleDescData = null;
  // One, and only one, of these fields must be filled.
  if (enrmd.tupdesc !== null) {
    tupdesc = enrmd.tupdesc;
  } else {
    let relation: RelationData = null;
    relation = table_open(enrmd.reliddesc, NoLock);
    tupdesc = relation.rd_att;
    table_close(relation, NoLock);
  }
  return tupdesc;
}
