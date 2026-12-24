// parse_relation.c
//   parser support routines dealing with relations
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/parser/parse_relation.c
import { relation_close, relation_open } from '../access/common/relation.ts';
import { CreateTemplateTupleDesc, TupleDescCopyEntry, TupleDescFinalize, TupleDescInitEntry, TupleDescInitEntryCollation } from '../access/common/tupdesc.ts';
import { table_close, table_openrv_extended } from '../access/table/table.ts';
import { CheckAttributeNamesTypes, SystemAttributeByName, SystemAttributeDefinition } from '../catalog/heap.ts';
import { LookupNamespaceNoError, RangeVarGetRelidExtended } from '../catalog/namespace.ts';
import { bms_add_member, bms_union } from '../nodes/bitmapset.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { lappend, lappend_int, lappend_oid, list_concat, list_copy, list_copy_tail, list_truncate } from '../nodes/list.ts';
import { makeAlias, makeNullConst, makeTargetEntry, makeVar } from '../nodes/makefuncs.ts';
import { exprCollation, exprLocation, exprType, exprTypmod } from '../nodes/nodeFuncs.ts';
import { makeString } from '../nodes/value.ts';
import { get_visible_ENR, name_matches_visible_ENR } from './parse_enr.ts';
import { cancel_parser_errposition_callback, parser_errposition, setup_parser_errposition_callback } from './parse_node.ts';
import { GetColumnDefCollation, typenameTypeIdAndMod } from './parse_type.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { namestrcmp } from '../utils/adt/name.ts';
import { varstr_levenshtein_less_equal } from '../utils/adt/varlena.ts';
import { get_attname, get_relname_relid } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache2, SearchSysCacheExists } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { get_expr_result_tupdesc, get_expr_result_type, get_func_result_name } from '../utils/fmgr/funcapi.ts';
import { ENRMetadataGetTupDesc } from '../utils/misc/queryenvironment.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { InvalidAttrNumber, MaxAttrNumber } from '../../include/access/attnum.ts';
import { MaxHeapAttributeNumber, MaxTupleAttributeNumber } from '../../include/access/htup_details.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { FirstLowInvalidHeapAttributeNumber, TableOidAttributeNumber } from '../../include/access/sysattr.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../include/access/tupdesc.inline.ts';
import { CHKATYPE_ANYRECORD } from '../../include/catalog/heap.ts';
import { RVR_MISSING_OK } from '../../include/catalog/namespace.ts';
import { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import { RELKIND_COMPOSITE_TYPE } from '../../include/catalog/pg_class_d.ts';
import { INT4OID, INT8OID, RECORDARRAYOID, RECORDOID } from '../../include/catalog/pg_type_d.ts';
import { ATTNUM } from '../../include/catalog/syscache_ids.ts';
import { TYPEFUNC_COMPOSITE, TYPEFUNC_COMPOSITE_DOMAIN, TYPEFUNC_RECORD, TYPEFUNC_SCALAR } from '../../include/funcapi.ts';
import { CMD_SELECT, T_FuncExpr, T_JoinExpr, T_Query, T_RTEPermissionInfo, T_RangeTblEntry, T_RangeTblFunction, T_RangeTblRef, T_Var } from '../../include/nodes/nodes.ts';
import { ACL_SELECT, RTEPermissionInfo, RTE_CTE, RTE_FUNCTION, RTE_GROUP, RTE_JOIN, RTE_NAMEDTUPLESTORE, RTE_RELATION, RTE_RESULT, RTE_SUBQUERY, RTE_TABLEFUNC, RTE_VALUES, RangeTblEntry, RangeTblFunction } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_head, list_last_cell, list_length, list_nth, list_nth_cell, list_nth_oid, lnext } from '../../include/nodes/pg_list.inline.ts';
import { RangeTblRef, TFT_XMLTABLE, VAR_RETURNING_DEFAULT } from '../../include/nodes/primnodes.ts';
import { EXPR_KIND_CHECK_CONSTRAINT, EXPR_KIND_GENERATED_COLUMN, EXPR_KIND_MERGE_WHEN, ParseCallbackState, ParseNamespaceColumn, ParseNamespaceItem } from '../../include/parser/parse_node.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessShareLock, NoLock, RowShareLock } from '../../include/storage/lockdefs.ts';
import { ENR_NAMED_TUPLESTORE } from '../../include/utils/queryenvironment.ts';
import { $, Arr, Layout, Ptr, Struct, allocObjs, elemAt, makeNode, newArray, newBytes, toInt16 } from '../../runtime/c.ts';
import { Int16GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp, strlen } from '../../runtime/libc.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { CompactAttribute, TupleDescData } from '../../include/access/tupdesc.ts';
import type { Index, NameData } from '../../include/c.ts';
import type { TypeFuncClass } from '../../include/funcapi.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { JoinType, Node } from '../../include/nodes/nodes.ts';
import type { ColumnDef, CommonTableExpr, LockingClause, Query, RangeFunction, RowMarkClause } from '../../include/nodes/parsenodes.ts';
import type { ForBothState, ForEachState, ForThreeState, List } from '../../include/nodes/pg_list.ts';
import type { Alias, FuncExpr, JoinExpr, RangeVar, TableFunc, TargetEntry, Var, VarReturningType } from '../../include/nodes/primnodes.ts';
import type { String } from '../../include/nodes/value.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { LOCKMODE } from '../../include/storage/lockdefs.ts';
import type { EphemeralNamedRelationMetadataData } from '../../include/utils/queryenvironment.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export const MAX_FUZZY_DISTANCE = 3;

/**
 * Support for fuzzily matching columns.
 *
 * This is for building diagnostic messages, where multiple or non-exact
 * matching attributes are of interest.
 *
 * "distance" is the current best fuzzy-match distance if rfirst isn't NULL,
 * otherwise it is the maximum acceptable distance plus 1.
 *
 * rfirst/first record the closest non-exact match so far, and distance
 * is its distance from the target name.  If we have found a second non-exact
 * match of exactly the same distance, rsecond/second record that.  (If
 * we find three of the same distance, we conclude that "distance" is not
 * a tight enough bound for a useful hint and clear rfirst/rsecond again.
 * Only if we later find something closer will we re-populate rfirst.)
 *
 * rexact1/exact1 record the location of the first exactly-matching column,
 * if any.  If we find multiple exact matches then rexact2/exact2 record
 * another one (we don't especially care which).  Currently, these get
 * populated independently of the fuzzy-match fields.
 */
export class FuzzyAttrMatchState extends Struct {
  /** Current or limit distance */
  distance: number = 0;
  /** RTE of closest non-exact match, or NULL */
  rfirst: RangeTblEntry = null;
  /** Col index in rfirst */
  first: AttrNumber = 0;
  /** RTE of another non-exact match w/same dist */
  rsecond: RangeTblEntry = null;
  /** Col index in rsecond */
  second: AttrNumber = 0;
  /** RTE of first exact match, or NULL */
  rexact1: RangeTblEntry = null;
  /** Col index in rexact1 */
  exact1: AttrNumber = 0;
  /** RTE of second exact match, or NULL */
  rexact2: RangeTblEntry = null;
  /** Col index in rexact2 */
  exact2: AttrNumber = 0;
  $copy(s: any): void { this.distance = s.distance; this.rfirst = s.rfirst; this.first = s.first; this.rsecond = s.rsecond; this.second = s.second; this.rexact1 = s.rexact1; this.exact1 = s.exact1; this.rexact2 = s.rexact2; this.exact2 = s.exact2; }
  $clear(): void { this.distance = 0; this.rfirst = null; this.first = 0; this.rsecond = null; this.second = 0; this.rexact1 = null; this.exact1 = 0; this.rexact2 = null; this.exact2 = 0; }
  static at(p: FuzzyAttrMatchState, i: number): FuzzyAttrMatchState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["distance", 0, "i32", 0], ["rfirst", 8, "ptr", 0], ["first", 16, "i16", 0], ["rsecond", 24, "ptr", 0], ["second", 32, "i16", 0], ["rexact1", 40, "ptr", 0], ["exact1", 48, "i16", 0], ["rexact2", 56, "ptr", 0], ["exact2", 64, "i16", 0]];
}

/** For error reports. */
const $c = 'parse_relation.c';

// Support for fuzzily matching columns.
//
// This is for building diagnostic messages, where multiple or non-exact
// matching attributes are of interest.
//
// "distance" is the current best fuzzy-match distance if rfirst isn't NULL,
// otherwise it is the maximum acceptable distance plus 1.
//
// rfirst/first record the closest non-exact match so far, and distance
// is its distance from the target name.  If we have found a second non-exact
// match of exactly the same distance, rsecond/second record that.  (If
// we find three of the same distance, we conclude that "distance" is not
// a tight enough bound for a useful hint and clear rfirst/rsecond again.
// Only if we later find something closer will we re-populate rfirst.)
//
// rexact1/exact1 record the location of the first exactly-matching column,
// if any.  If we find multiple exact matches then rexact2/exact2 record
// another one (we don't especially care which).  Currently, these get
// populated independently of the fuzzy-match fields.

// Current or limit distance

// RTE of closest non-exact match, or NULL

// Col index in rfirst

// RTE of another non-exact match w/same dist

// Col index in rsecond

// RTE of first exact match, or NULL

// Col index in rexact1

// RTE of second exact match, or NULL

// Col index in rexact2

/**
 * refnameNamespaceItem
 *   Given a possibly-qualified refname, look to see if it matches any visible
 *   namespace item.  If so, return a pointer to the nsitem; else return NULL.
 *
 *   Optionally get nsitem's nesting depth (0 = current) into *sublevels_up.
 *   If sublevels_up is NULL, only consider items at the current nesting
 *   level.
 *
 * An unqualified refname (schemaname == NULL) can match any item with matching
 * alias, or matching unqualified relname in the case of alias-less relation
 * items.  It is possible that such a refname matches multiple items in the
 * nearest nesting level that has a match; if so, we report an error via
 * ereport().
 *
 * A qualified refname (schemaname != NULL) can only match a relation item
 * that (a) has no alias and (b) is for the same relation identified by
 * schemaname.refname.  In this case we convert schemaname.refname to a
 * relation OID and search by relid, rather than by alias name.  This is
 * peculiar, but it's what SQL says to do.  While processing a query's
 * RETURNING list, there may be additional namespace items for OLD and NEW,
 * with the same relation OID as the target namespace item.  These are
 * ignored in the search, since they don't match by schemaname.refname.
 */
export function refnameNamespaceItem(pstate: ParseState, schemaname: Ptr, refname: Ptr, location: number, sublevels_up: Arr<number>): ParseNamespaceItem {
  let relId: Oid = InvalidOid;
  if (sublevels_up) {
    sublevels_up[0] = 0;
  }
  if (schemaname !== null) {
    let namespaceId: Oid = 0;
    // We can use LookupNamespaceNoError() here because we are only
    // interested in finding existing RTEs.  Checking USAGE permission on
    // the schema is unnecessary since it would have already been checked
    // when the RTE was made.  Furthermore, we want to report "RTE not
    // found", not "no permissions for schema", if the name happens to
    // match a schema name the user hasn't got access to.
    namespaceId = LookupNamespaceNoError(schemaname);
    if (namespaceId === 0) {
      return null;
    }
    relId = get_relname_relid(refname, namespaceId);
    if (relId === 0) {
      return null;
    }
  }
  while (pstate !== null) {
    let result: ParseNamespaceItem = null;
    if (relId !== 0) {
      result = scanNameSpaceForRelid(pstate, relId, location);
    } else {
      result = scanNameSpaceForRefname(pstate, refname, location);
    }
    if (result) {
      return result;
    }
    if (sublevels_up) {
      sublevels_up[0]++;
    } else {
      break;
    }
    pstate = pstate.parentParseState;
  }
  return null;
}

/**
 * Search the query's table namespace for an item matching the
 * given unqualified refname.  Return the nsitem if a unique match, or NULL
 * if no match.  Raise error if multiple matches.
 *
 * Note: it might seem that we shouldn't have to worry about the possibility
 * of multiple matches; after all, the SQL standard disallows duplicate table
 * aliases within a given SELECT level.  Historically, however, Postgres has
 * been laxer than that.  For example, we allow
 *   SELECT ... FROM tab1 x CROSS JOIN (tab2 x CROSS JOIN tab3 y) z
 * on the grounds that the aliased join (z) hides the aliases within it,
 * therefore there is no conflict between the two RTEs named "x".  However,
 * if tab3 is a LATERAL subquery, then from within the subquery both "x"es
 * are visible.  Rather than rejecting queries that used to work, we allow
 * this situation, and complain only if there's actually an ambiguous
 * reference to "x".
 */
export function scanNameSpaceForRefname(pstate: ParseState, refname: Ptr, location: number): ParseNamespaceItem {
  let result: ParseNamespaceItem = null;
  let l: ListCell = null;
  for (let l__state = { l: pstate.p_namespace, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const nsitem: ParseNamespaceItem = l.ptr_value;
    // Ignore columns-only items
    if (!nsitem.p_rel_visible) {
      continue;
    }
    // If not inside LATERAL, ignore lateral-only items
    if (nsitem.p_lateral_only && !pstate.p_lateral_active) {
      continue;
    }
    if (strcmp(nsitem.p_names.aliasname, refname) === 0) {
      if (result) {
        throw ereport(21, $c, 220, 'scanNameSpaceForRefname')(errcode(151126148), errmsg("table reference \"%s\" is ambiguous", refname), parser_errposition(pstate, location));
      }
      check_lateral_ref_ok(pstate, nsitem, location);
      result = nsitem;
    }
  }
  return result;
}

/**
 * Search the query's table namespace for a relation item matching the
 * given relation OID.  Return the nsitem if a unique match, or NULL
 * if no match.  Raise error if multiple matches.
 *
 * See the comments for refnameNamespaceItem to understand why this
 * acts the way it does.
 */
export function scanNameSpaceForRelid(pstate: ParseState, relid: Oid, location: number): ParseNamespaceItem {
  let result: ParseNamespaceItem = null;
  let l: ListCell = null;
  for (let l__state = { l: pstate.p_namespace, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const nsitem: ParseNamespaceItem = l.ptr_value;
    const rte: RangeTblEntry = nsitem.p_rte;
    // Ignore columns-only items
    if (!nsitem.p_rel_visible) {
      continue;
    }
    // If not inside LATERAL, ignore lateral-only items
    if (nsitem.p_lateral_only && !pstate.p_lateral_active) {
      continue;
    }
    // Ignore OLD/NEW namespace items that can appear in RETURNING
    if (nsitem.p_returning_type !== VAR_RETURNING_DEFAULT) {
      continue;
    }
    // yes, the test for alias == NULL should be there...
    if (rte.rtekind === RTE_RELATION && rte.relid === relid && rte.alias === null) {
      if (result) {
        throw ereport(21, $c, 267, 'scanNameSpaceForRelid')(errcode(151126148), errmsg("table reference %u is ambiguous", relid), parser_errposition(pstate, location));
      }
      check_lateral_ref_ok(pstate, nsitem, location);
      result = nsitem;
    }
  }
  return result;
}

/**
 * Search the query's CTE namespace for a CTE matching the given unqualified
 * refname.  Return the CTE (and its levelsup count) if a match, or NULL
 * if no match.  We need not worry about multiple matches, since parse_cte.c
 * rejects WITH lists containing duplicate CTE names.
 */
export function scanNameSpaceForCTE(pstate: ParseState, refname: Ptr, ctelevelsup: Arr<Index>): CommonTableExpr {
  let levelsup: Index = 0;
  for (levelsup = 0; pstate !== null; pstate = pstate.parentParseState, levelsup = (levelsup + 1) >>> 0) {
    let lc: ListCell = null;
    for (let lc__state = { l: pstate.p_ctenamespace, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const cte: CommonTableExpr = lc.ptr_value;
      if (strcmp(cte.ctename, refname) === 0) {
        ctelevelsup[0] = levelsup;
        return cte;
      }
    }
  }
  return null;
}

/**
 * Search for a possible "future CTE", that is one that is not yet in scope
 * according to the WITH scoping rules.  This has nothing to do with valid
 * SQL semantics, but it's important for error reporting purposes.
 */
export function isFutureCTE(pstate: ParseState, refname: Ptr): boolean {
  for (; pstate !== null; pstate = pstate.parentParseState) {
    let lc: ListCell = null;
    for (let lc__state = { l: pstate.p_future_ctes, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const cte: CommonTableExpr = lc.ptr_value;
      if (strcmp(cte.ctename, refname) === 0) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Search the query's ephemeral named relation namespace for a relation
 * matching the given unqualified refname.
 */
export function scanNameSpaceForENR(pstate: ParseState, refname: Ptr): boolean {
  return name_matches_visible_ENR(pstate, refname);
}

/**
 * searchRangeTableForRel
 *   See if any RangeTblEntry could possibly match the RangeVar.
 *   If so, return a pointer to the RangeTblEntry; else return NULL.
 *
 * This is different from refnameNamespaceItem in that it considers every
 * entry in the ParseState's rangetable(s), not only those that are currently
 * visible in the p_namespace list(s).  This behavior is invalid per the SQL
 * spec, and it may give ambiguous results (there might be multiple equally
 * valid matches, but only one will be returned).  This must be used ONLY
 * as a heuristic in giving suitable error messages.  See errorMissingRTE.
 *
 * Notice that we consider both matches on actual relation (or CTE) name
 * and matches on alias.
 */
export function searchRangeTableForRel(pstate: ParseState, relation: RangeVar): RangeTblEntry {
  const refname: Ptr = relation.relname;
  let relId: Oid = InvalidOid;
  let cte: CommonTableExpr = null;
  let isenr: boolean = false;
  const ctelevelsup = [0];
  let levelsup: Index = 0;
  // If it's an unqualified name, check for possible CTE matches. A CTE
  // hides any real relation matches.  If no CTE, look for a matching
  // relation.
  //
  // NB: It's not critical that RangeVarGetRelid return the correct answer
  // here in the face of concurrent DDL.  If it doesn't, the worst case
  // scenario is a less-clear error message.  Also, the tables involved in
  // the query are already locked, which reduces the number of cases in
  // which surprising behavior can occur.  So we do the name lookup
  // unlocked.
  if (relation.schemaname === null) {
    cte = scanNameSpaceForCTE(pstate, refname, ctelevelsup);
    if (cte === null) {
      isenr = scanNameSpaceForENR(pstate, refname);
    }
  }
  if (cte === null && !isenr) {
    relId = RangeVarGetRelidExtended(relation, 0, RVR_MISSING_OK, null, null);
  }
  // Now look for RTEs matching either the relation/CTE/ENR or the alias
  for (levelsup = 0; pstate !== null; pstate = pstate.parentParseState, levelsup = (levelsup + 1) >>> 0) {
    let l: ListCell = null;
    for (let l__state = { l: pstate.p_rtable, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const rte: RangeTblEntry = l.ptr_value;
      if (rte.rtekind === RTE_RELATION && relId !== 0 && rte.relid === relId) {
        return rte;
      }
      if (rte.rtekind === RTE_CTE && cte !== null && (rte.ctelevelsup + levelsup) >>> 0 === ctelevelsup[0] && strcmp(rte.ctename, refname) === 0) {
        return rte;
      }
      if (rte.rtekind === RTE_NAMEDTUPLESTORE && isenr && strcmp(rte.enrname, refname) === 0) {
        return rte;
      }
      if (strcmp(rte.eref.aliasname, refname) === 0) {
        return rte;
      }
    }
  }
  return null;
}

/**
 * Check for relation-name conflicts between two namespace lists.
 * Raise an error if any is found.
 *
 * Note: we assume that each given argument does not contain conflicts
 * itself; we just want to know if the two can be merged together.
 *
 * Per SQL, two alias-less plain relation RTEs do not conflict even if
 * they have the same eref->aliasname (ie, same relation name), if they
 * are for different relation OIDs (implying they are in different schemas).
 *
 * We ignore the lateral-only flags in the namespace items: the lists must
 * not conflict, even when all items are considered visible.  However,
 * columns-only items should be ignored.
 */
export function checkNameSpaceConflicts(pstate: ParseState, namespace1: List, namespace2: List): void {
  let l1: ListCell = null;
  for (let l1__state = { l: namespace1, i: 0 } as ForEachState; l1__state.l !== null && l1__state.i < l1__state.l.length ? (l1 = ListCell.at(l1__state.l.elements, l1__state.i), 1) : (l1 = null, 0); l1__state.i++) {
    const nsitem1: ParseNamespaceItem = l1.ptr_value;
    const rte1: RangeTblEntry = nsitem1.p_rte;
    const aliasname1: Ptr = nsitem1.p_names.aliasname;
    let l2: ListCell = null;
    if (!nsitem1.p_rel_visible) {
      continue;
    }
    for (let l2__state = { l: namespace2, i: 0 } as ForEachState; l2__state.l !== null && l2__state.i < l2__state.l.length ? (l2 = ListCell.at(l2__state.l.elements, l2__state.i), 1) : (l2 = null, 0); l2__state.i++) {
      const nsitem2: ParseNamespaceItem = l2.ptr_value;
      const rte2: RangeTblEntry = nsitem2.p_rte;
      const aliasname2: Ptr = nsitem2.p_names.aliasname;
      if (!nsitem2.p_rel_visible) {
        continue;
      }
      if (strcmp(aliasname2, aliasname1) !== 0) {
        continue;
      }
      // definitely no conflict
      if (rte1.rtekind === RTE_RELATION && rte1.alias === null && rte2.rtekind === RTE_RELATION && rte2.alias === null && rte1.relid !== rte2.relid) {
        continue;
      }
      // no conflict per SQL rule
      throw ereport(21, $c, 467, 'checkNameSpaceConflicts')(errcode(33845380), errmsg("table name \"%s\" specified more than once", aliasname1));
    }
  }
}

/**
 * Complain if a namespace item is currently disallowed as a LATERAL reference.
 * This enforces both SQL:2008's rather odd idea of what to do with a LATERAL
 * reference to the wrong side of an outer join, and our own prohibition on
 * referencing the target table of an UPDATE or DELETE as a lateral reference
 * in a FROM/USING clause.
 *
 * Note: the pstate should be the same query level the nsitem was found in.
 *
 * Convenience subroutine to avoid multiple copies of a rather ugly ereport.
 */
export function check_lateral_ref_ok(pstate: ParseState, nsitem: ParseNamespaceItem, location: number): void {
  if (nsitem.p_lateral_only && !nsitem.p_lateral_ok) {
    // SQL:2008 demands this be an error, not an invisible item
    const rte: RangeTblEntry = nsitem.p_rte;
    const refname: Ptr = nsitem.p_names.aliasname;
    throw ereport(21, $c, 496, 'check_lateral_ref_ok')(errcode(393348), errmsg("invalid reference to FROM-clause entry for table \"%s\"", refname), pstate.p_target_nsitem !== null && rte === pstate.p_target_nsitem.p_rte ? errhint("There is an entry for table \"%s\", but it cannot be referenced from this part of the query.", refname) : errdetail("The combining JOIN type must be INNER or LEFT for a LATERAL reference."), parser_errposition(pstate, location));
  }
}

/**
 * Given an RT index and nesting depth, find the corresponding
 * ParseNamespaceItem (there must be one).
 *
 * NB: Callers starting from a Var should consider using GetNSItemByVar()
 * instead, to find the namespace item with matching varreturningtype.
 */
export function GetNSItemByRangeTablePosn(pstate: ParseState, varno: number, sublevels_up: number): ParseNamespaceItem {
  let lc: ListCell = null;
  while (sublevels_up-- > 0) {
    pstate = pstate.parentParseState;
  }
  for (let lc__state = { l: pstate.p_namespace, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const nsitem: ParseNamespaceItem = lc.ptr_value;
    if (nsitem.p_rtindex === varno) {
      return nsitem;
    }
  }
  throw elog(21, $c, 535, 'GetNSItemByRangeTablePosn')("nsitem not found (internal error)");
  return null; // keep compiler quiet
}

/**
 * Given a Var, find the corresponding ParseNamespaceItem (there must be one).
 *
 * Like GetNSItemByRangeTablePosn(), but uses the Var's varreturningtype in
 * addition to its varno and varlevelsup to find the namespace item.
 */
export function GetNSItemByVar(pstate: ParseState, var_: Var): ParseNamespaceItem {
  let sublevels_up: number = var_.varlevelsup | 0;
  let lc: ListCell = null;
  while (sublevels_up-- > 0) {
    pstate = pstate.parentParseState;
  }
  for (let lc__state = { l: pstate.p_namespace, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const nsitem: ParseNamespaceItem = lc.ptr_value;
    if (nsitem.p_rtindex === var_.varno && nsitem.p_returning_type === var_.varreturningtype) {
      return nsitem;
    }
  }
  throw elog(21, $c, 564, 'GetNSItemByVar')("nsitem not found (internal error)");
  return null; // keep compiler quiet
}

/**
 * Given an RT index and nesting depth, find the corresponding RTE.
 * (Note that the RTE need not be in the query's namespace.)
 */
export function GetRTEByRangeTablePosn(pstate: ParseState, varno: number, sublevels_up: number): RangeTblEntry {
  while (sublevels_up-- > 0) {
    pstate = pstate.parentParseState;
  }
  return list_nth(pstate.p_rtable, varno - 1);
}

/**
 * Fetch the CTE for a CTE-reference RTE.
 *
 * rtelevelsup is the number of query levels above the given pstate that the
 * RTE came from.
 */
export function GetCTEForRTE(pstate: ParseState, rte: RangeTblEntry, rtelevelsup: number): CommonTableExpr {
  let levelsup: Index = 0;
  let lc: ListCell = null;
  levelsup = (rte.ctelevelsup + (rtelevelsup >>> 0)) >>> 0;
  while (levelsup-- > 0) {
    pstate = pstate.parentParseState;
    if (pstate === null) { // shouldn't happen
      throw elog(21, $c, 604, 'GetCTEForRTE')("bad levelsup for CTE \"%s\"", rte.ctename);
    }
  }
  for (let lc__state = { l: pstate.p_ctenamespace, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const cte: CommonTableExpr = lc.ptr_value;
    if (strcmp(cte.ctename, rte.ctename) === 0) {
      return cte;
    }
  }
  // shouldn't happen
  throw elog(21, $c, 614, 'GetCTEForRTE')("could not find CTE \"%s\"", rte.ctename);
  return null; // keep compiler quiet
}

/**
 * updateFuzzyAttrMatchState
 *   Using Levenshtein distance, consider if column is best fuzzy match.
 */
export function updateFuzzyAttrMatchState(fuzzy_rte_penalty: number, fuzzystate: FuzzyAttrMatchState, rte: RangeTblEntry, actual: Ptr, match: Ptr, attnum: number): void {
  let columndistance: number = 0;
  let matchlen: number = 0;
  // Bail before computing the Levenshtein distance if there's no hope.
  if (fuzzy_rte_penalty > fuzzystate.distance) {
    return;
  }
  // Outright reject dropped columns, which can appear here with apparent
  // empty actual names, per remarks within scanRTEForColumn().
  if (actual.$m.i8[actual.$o] === 0 /* \x0 */) {
    return;
  }
  // Use Levenshtein to compute match distance.
  matchlen = strlen(match) | 0;
  columndistance = varstr_levenshtein_less_equal(actual, strlen(actual) | 0, match, matchlen, 1, 1, 1, fuzzystate.distance + 1 - fuzzy_rte_penalty, true);
  // If more than half the characters are different, don't treat it as a
  // match, to avoid making ridiculous suggestions.
  if (columndistance > Math.trunc(matchlen / 2)) {
    return;
  }
  // From this point on, we can ignore the distinction between the RTE-name
  // distance and the column-name distance.
  columndistance += fuzzy_rte_penalty;
  // If the new distance is less than or equal to that of the best match
  // found so far, update fuzzystate.
  if (columndistance < fuzzystate.distance) {
    // Store new lowest observed distance as first/only match
    fuzzystate.distance = columndistance;
    fuzzystate.rfirst = rte;
    fuzzystate.first = toInt16(attnum);
    fuzzystate.rsecond = null;
  } else if (columndistance === fuzzystate.distance) {
    // If we already have a match of this distance, update state
    if (fuzzystate.rsecond !== null) {
      // Too many matches at same distance.  Clearly, this value of
      // distance is too low a bar, so drop these entries while keeping
      // the current distance value, so that only smaller distances will
      // be considered interesting.  Only if we find something of lower
      // distance will we re-populate rfirst (via the stanza above).
      fuzzystate.rfirst = null;
      fuzzystate.rsecond = null;
    } else if (fuzzystate.rfirst !== null) {
      // Record as provisional second match
      fuzzystate.rsecond = rte;
      fuzzystate.second = toInt16(attnum);
    }
    // Do nothing.  When rfirst is NULL, distance is more than what we
    // want to consider acceptable, so we should ignore this match.
  }
}

/**
 * scanNSItemForColumn
 *   Search the column names of a single namespace item for the given name.
 *   If found, return an appropriate Var node, else return NULL.
 *   If the name proves ambiguous within this nsitem, raise error.
 *
 * Side effect: if we find a match, mark the corresponding RTE as requiring
 * read access for the column.
 */
export function scanNSItemForColumn(pstate: ParseState, nsitem: ParseNamespaceItem, sublevels_up: number, colname: Ptr, location: number): Node {
  const rte: RangeTblEntry = nsitem.p_rte;
  let attnum: number = 0;
  let var_: Var = null;
  // Scan the nsitem's column names (or aliases) for a match.  Complain if
  // multiple matches.
  attnum = scanRTEForColumn(pstate, rte, nsitem.p_names, colname, location, 0, null);
  if (attnum === InvalidAttrNumber) {
    return null; // Return NULL if no match
  }
  // In constraint check, no system column is allowed except tableOid
  if (pstate.p_expr_kind === EXPR_KIND_CHECK_CONSTRAINT && attnum < InvalidAttrNumber && attnum !== TableOidAttributeNumber) {
    throw ereport(21, $c, 737, 'scanNSItemForColumn')(errcode(393348), errmsg("system column \"%s\" reference in check constraint is invalid", colname), parser_errposition(pstate, location));
  }
  // In generated column, no system column is allowed except tableOid.
  // (Required for stored generated, but we also do it for virtual generated
  // for now for consistency.)
  if (pstate.p_expr_kind === EXPR_KIND_GENERATED_COLUMN && attnum < InvalidAttrNumber && attnum !== TableOidAttributeNumber) {
    throw ereport(21, $c, 750, 'scanNSItemForColumn')(errcode(393348), errmsg("cannot use system column \"%s\" in column generation expression", colname), parser_errposition(pstate, location));
  }
  // In a MERGE WHEN condition, no system column is allowed except tableOid
  if (pstate.p_expr_kind === EXPR_KIND_MERGE_WHEN && attnum < InvalidAttrNumber && attnum !== TableOidAttributeNumber) {
    throw ereport(21, $c, 761, 'scanNSItemForColumn')(errcode(393348), errmsg("cannot use system column \"%s\" in MERGE WHEN condition", colname), parser_errposition(pstate, location));
  }
  // Found a valid match, so build a Var
  if (attnum > InvalidAttrNumber) {
    // Get attribute data from the ParseNamespaceColumn array
    const nscol: ParseNamespaceColumn = ParseNamespaceColumn.at(nsitem.p_nscolumns, attnum - 1);
    // Complain if dropped column.  See notes in scanRTEForColumn.
    if (nscol.p_varno === 0) {
      throw ereport(21, $c, 775, 'scanNSItemForColumn')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", colname, nsitem.p_names.aliasname));
    }
    var_ = makeVar(nscol.p_varno | 0, nscol.p_varattno, nscol.p_vartype, nscol.p_vartypmod, nscol.p_varcollid, sublevels_up >>> 0);
    // makeVar doesn't offer parameters for these, so set them by hand:
    var_.varnosyn = nscol.p_varnosyn;
    var_.varattnosyn = nscol.p_varattnosyn;
  } else {
    // System column, so use predetermined type data
    let sysatt: FormData_pg_attribute = null;
    sysatt = SystemAttributeDefinition(toInt16(attnum));
    var_ = makeVar(nsitem.p_rtindex, toInt16(attnum), sysatt.atttypid, sysatt.atttypmod, sysatt.attcollation, sublevels_up >>> 0);
  }
  var_.location = location;
  // Mark Var for RETURNING OLD/NEW, as necessary
  var_.varreturningtype = nsitem.p_returning_type;
  // Mark Var if it's nulled by any outer joins
  markNullableIfNeeded(pstate, var_);
  // Require read access to the column
  markVarForSelectPriv(pstate, var_);
  return var_ as any as Node;
}

/**
 * scanRTEForColumn
 *   Search the column names of a single RTE for the given name.
 *   If found, return the attnum (possibly negative, for a system column);
 *   else return InvalidAttrNumber.
 *   If the name proves ambiguous within this RTE, raise error.
 *
 * Actually, we only search the names listed in "eref".  This can be either
 * rte->eref, in which case we are indeed searching all the column names,
 * or for a join it can be rte->join_using_alias, in which case we are only
 * considering the common column names (which are the first N columns of the
 * join, so everything works).
 *
 * pstate and location are passed only for error-reporting purposes.
 *
 * Side effect: if fuzzystate is non-NULL, check non-system columns
 * for an approximate match and update fuzzystate accordingly.
 *
 * Note: this is factored out of scanNSItemForColumn because error message
 * creation may want to check RTEs that are not in the namespace.  To support
 * that usage, minimize the number of validity checks performed here.  It's
 * okay to complain about ambiguous-name cases, though, since if we are
 * working to complain about an invalid name, we've already eliminated that.
 */
export function scanRTEForColumn(pstate: ParseState, rte: RangeTblEntry, eref: Alias, colname: Ptr, location: number, fuzzy_rte_penalty: number, fuzzystate: FuzzyAttrMatchState): number {
  let result: number = InvalidAttrNumber;
  let attnum: number = 0;
  let c: ListCell = null;
  // Scan the user column names (or aliases) for a match. Complain if
  // multiple matches.
  //
  // Note: eref->colnames may include entries for dropped columns, but those
  // will be empty strings that cannot match any legal SQL identifier, so we
  // don't bother to test for that case here.
  //
  // Should this somehow go wrong and we try to access a dropped column,
  // we'll still catch it by virtue of the check in scanNSItemForColumn().
  // Callers interested in finding match with shortest distance need to
  // defend against this directly, though.
  for (let c__state = { l: eref.colnames, i: 0 } as ForEachState; c__state.l !== null && c__state.i < c__state.l.length ? (c = ListCell.at(c__state.l.elements, c__state.i), 1) : (c = null, 0); c__state.i++) {
    const attcolname: Ptr = c.ptr_value.sval;
    attnum++;
    if (strcmp(attcolname, colname) === 0) {
      if (result) {
        throw ereport(21, $c, 874, 'scanRTEForColumn')(errcode(33583236), errmsg("column reference \"%s\" is ambiguous", colname), parser_errposition(pstate, location));
      }
      result = attnum;
    }
    // Update fuzzy match state, if provided.
    if (fuzzystate !== null) {
      updateFuzzyAttrMatchState(fuzzy_rte_penalty, fuzzystate, rte, attcolname, colname, attnum);
    }
  }
  // If we have a unique match, return it.  Note that this allows a user
  // alias to override a system column name (such as OID) without error.
  if (result) {
    return result;
  }
  // If the RTE represents a real relation, consider system column names.
  // Composites are only used for pseudo-relations like ON CONFLICT's
  // excluded.
  if (rte.rtekind === RTE_RELATION && rte.relkind !== RELKIND_COMPOSITE_TYPE) {
    // quick check to see if name could be a system column
    attnum = specialAttNum(colname);
    if (attnum !== InvalidAttrNumber) {
      // now check to see if column actually is defined
      if (SearchSysCacheExists(ATTNUM, ObjectIdGetDatum(rte.relid), Int16GetDatum(toInt16(attnum)), 0, 0)) {
        result = attnum;
      }
    }
  }
  return result;
}

/**
 * colNameToVar
 *   Search for an unqualified column name.
 *   If found, return the appropriate Var node (or expression).
 *   If not found, return NULL.  If the name proves ambiguous, raise error.
 *   If localonly is true, only names in the innermost query are considered.
 */
export function colNameToVar(pstate: ParseState, colname: Ptr, localonly: boolean, location: number): Node {
  let result: Node = null;
  let sublevels_up: number = 0;
  const orig_pstate: ParseState = pstate;
  while (pstate !== null) {
    let l: ListCell = null;
    for (let l__state = { l: pstate.p_namespace, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const nsitem: ParseNamespaceItem = l.ptr_value;
      let newresult: Node = null;
      // Ignore table-only items
      if (!nsitem.p_cols_visible) {
        continue;
      }
      // If not inside LATERAL, ignore lateral-only items
      if (nsitem.p_lateral_only && !pstate.p_lateral_active) {
        continue;
      }
      // use orig_pstate here for consistency with other callers
      newresult = scanNSItemForColumn(orig_pstate, nsitem, sublevels_up, colname, location);
      if (newresult) {
        if (result) {
          throw ereport(21, $c, 956, 'colNameToVar')(errcode(33583236), errmsg("column reference \"%s\" is ambiguous", colname), parser_errposition(pstate, location));
        }
        check_lateral_ref_ok(pstate, nsitem, location);
        result = newresult;
      }
    }
    if (result !== null || localonly) {
      break;
    }
    // found, or don't want to look at parent
    pstate = pstate.parentParseState;
    sublevels_up++;
  }
  return result;
}

/**
 * searchRangeTableForCol
 *   See if any RangeTblEntry could possibly provide the given column name (or
 *   find the best match available).  Returns state with relevant details.
 *
 * This is different from colNameToVar in that it considers every entry in
 * the ParseState's rangetable(s), not only those that are currently visible
 * in the p_namespace list(s).  This behavior is invalid per the SQL spec,
 * and it may give ambiguous results (since there might be multiple equally
 * valid matches).  This must be used ONLY as a heuristic in giving suitable
 * error messages.  See errorMissingColumn.
 *
 * This function is also different in that it will consider approximate
 * matches -- if the user entered an alias/column pair that is only slightly
 * different from a valid pair, we may be able to infer what they meant to
 * type and provide a reasonable hint.  We return a FuzzyAttrMatchState
 * struct providing information about both exact and approximate matches.
 */
export function searchRangeTableForCol(pstate: ParseState, alias: Ptr, colname: Ptr, location: number): FuzzyAttrMatchState {
  const orig_pstate: ParseState = pstate;
  const fuzzystate: FuzzyAttrMatchState = new FuzzyAttrMatchState();
  fuzzystate.distance = MAX_FUZZY_DISTANCE + 1;
  fuzzystate.rfirst = null;
  fuzzystate.rsecond = null;
  fuzzystate.rexact1 = null;
  fuzzystate.rexact2 = null;
  while (pstate !== null) {
    let l: ListCell = null;
    for (let l__state = { l: pstate.p_rtable, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const rte: RangeTblEntry = l.ptr_value;
      let fuzzy_rte_penalty: number = 0;
      let attnum: number = 0;
      // Typically, it is not useful to look for matches within join
      // RTEs; they effectively duplicate other RTEs for our purposes,
      // and if a match is chosen from a join RTE, an unhelpful alias is
      // displayed in the final diagnostic message.
      if (rte.rtekind === RTE_JOIN) {
        continue;
      }
      // If the user didn't specify an alias, then matches against one
      // RTE are as good as another.  But if the user did specify an
      // alias, then we want at least a fuzzy - and preferably an exact
      // - match for the range table entry.
      if (alias !== null) {
        fuzzy_rte_penalty = varstr_levenshtein_less_equal(alias, strlen(alias) | 0, rte.eref.aliasname, strlen(rte.eref.aliasname) | 0, 1, 1, 1, MAX_FUZZY_DISTANCE + 1, true);
      }
      // Scan for a matching column, and update fuzzystate.  Non-exact
      // matches are dealt with inside scanRTEForColumn, but exact
      // matches are handled here.  (There won't be more than one exact
      // match in the same RTE, else we'd have thrown error earlier.)
      attnum = scanRTEForColumn(orig_pstate, rte, rte.eref, colname, location, fuzzy_rte_penalty, fuzzystate);
      if (attnum !== InvalidAttrNumber && fuzzy_rte_penalty === 0) {
        if (fuzzystate.rexact1 === null) {
          fuzzystate.rexact1 = rte;
          fuzzystate.exact1 = toInt16(attnum);
        } else {
          // Needn't worry about overwriting previous rexact2
          fuzzystate.rexact2 = rte;
          fuzzystate.exact2 = toInt16(attnum);
        }
      }
    }
    pstate = pstate.parentParseState;
  }
  return fuzzystate;
}

/**
 * markNullableIfNeeded
 *   If the RTE referenced by the Var is nullable by outer join(s)
 *   at this point in the query, set var->varnullingrels to show that.
 */
export function markNullableIfNeeded(pstate: ParseState, var_: Var): void {
  const rtindex: number = var_.varno;
  let relids: Bitmapset = null;
  // Find the appropriate pstate
  for (let lv: number = 0; lv >>> 0 < var_.varlevelsup; lv++) {
    pstate = pstate.parentParseState;
  }
  // Find currently-relevant join relids for the Var's rel
  if (rtindex > 0 && rtindex <= list_length(pstate.p_nullingrels)) {
    relids = list_nth(pstate.p_nullingrels, rtindex - 1);
  } else {
    relids = null;
  }
  // Merge with any already-declared nulling rels.  (Typically there won't
  // be any, but let's get it right if there are.)
  if (relids !== null) {
    var_.varnullingrels = bms_union(var_.varnullingrels, relids);
  }
}

/**
 * markRTEForSelectPriv
 *    Mark the specified column of the RTE with index rtindex
 *    as requiring SELECT privilege
 *
 * col == InvalidAttrNumber means a "whole row" reference
 */
export function markRTEForSelectPriv(pstate: ParseState, rtindex: number, col: AttrNumber): void {
  const rte: RangeTblEntry = list_nth(pstate.p_rtable, rtindex - 1);
  if (rte.rtekind === RTE_RELATION) {
    let perminfo: RTEPermissionInfo = null;
    // Make sure the rel as a whole is marked for SELECT access
    perminfo = getRTEPermissionInfo(pstate.p_rteperminfos, rte);
    perminfo.requiredPerms = perminfo.requiredPerms | 2n;
    // Must offset the attnum to fit in a bitmapset
    perminfo.selectedCols = bms_add_member(perminfo.selectedCols, col - FirstLowInvalidHeapAttributeNumber);
  } else if (rte.rtekind === RTE_JOIN) {
    if (col === InvalidAttrNumber) {
      // A whole-row reference to a join has to be treated as whole-row
      // references to the two inputs.
      let j: JoinExpr = null;
      if (rtindex > 0 && rtindex <= list_length(pstate.p_joinexprs)) {
        j = list_nth(pstate.p_joinexprs, rtindex - 1);
      } else {
        j = null;
      }
      if (j === null) {
        throw elog(21, $c, 1140, 'markRTEForSelectPriv')("could not find JoinExpr for whole-row reference");
      }
      // Note: we can't see FromExpr here
      if (j.larg.type === T_RangeTblRef) {
        const varno: number = (j.larg as any as RangeTblRef).rtindex;
        markRTEForSelectPriv(pstate, varno, InvalidAttrNumber);
      } else if (j.larg.type === T_JoinExpr) {
        const varno: number = (j.larg as any as JoinExpr).rtindex;
        markRTEForSelectPriv(pstate, varno, InvalidAttrNumber);
      } else {
        throw elog(21, $c, 1156, 'markRTEForSelectPriv')("unrecognized node type: %d", j.larg.type | 0);
      }
      if (j.rarg.type === T_RangeTblRef) {
        const varno: number = (j.rarg as any as RangeTblRef).rtindex;
        markRTEForSelectPriv(pstate, varno, InvalidAttrNumber);
      } else if (j.rarg.type === T_JoinExpr) {
        const varno: number = (j.rarg as any as JoinExpr).rtindex;
        markRTEForSelectPriv(pstate, varno, InvalidAttrNumber);
      } else {
        throw elog(21, $c, 1171, 'markRTEForSelectPriv')("unrecognized node type: %d", j.rarg.type | 0);
      }
    }
    // Join alias Vars for ordinary columns must refer to merged JOIN
    // USING columns.  We don't need to do anything here, because the
    // join input columns will also be referenced in the join's qual
    // clause, and will get marked for select privilege there.
  }
  // other RTE types don't require privilege marking
}

/**
 * markVarForSelectPriv
 *    Mark the RTE referenced by the Var as requiring SELECT privilege
 *    for the Var's column (the Var could be a whole-row Var, too)
 */
export function markVarForSelectPriv(pstate: ParseState, var_: Var): void {
  let lv: Index = 0;
  // Find the appropriate pstate if it's an uplevel Var
  for (lv = 0; lv < var_.varlevelsup; lv++) {
    pstate = pstate.parentParseState;
  }
  markRTEForSelectPriv(pstate, var_.varno, var_.varattno);
}

/**
 * buildRelationAliases
 *   Construct the eref column name list for a relation RTE.
 *   This code is also used for function RTEs.
 *
 * tupdesc: the physical column information
 * alias: the user-supplied alias, or NULL if none
 * eref: the eref Alias to store column names in
 *
 * eref->colnames is filled in.  Also, alias->colnames is rebuilt to insert
 * empty strings for any dropped columns, so that it will be one-to-one with
 * physical column numbers.
 *
 * It is an error for there to be more aliases present than required.
 */
export function buildRelationAliases(tupdesc: TupleDescData, alias: Alias, eref: Alias): void {
  const maxattrs: number = tupdesc.natts;
  let aliaslist: List = null;
  let aliaslc: ListCell = null;
  let numaliases: number = 0;
  let varattno: number = 0;
  let numdropped: number = 0;
  if (alias) {
    aliaslist = alias.colnames;
    aliaslc = list_head(aliaslist);
    numaliases = list_length(aliaslist);
    // We'll rebuild the alias colname list
    alias.colnames = null;
  } else {
    aliaslist = null;
    aliaslc = null;
    numaliases = 0;
  }
  for (varattno = 0; varattno < maxattrs; varattno++) {
    const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, varattno);
    let attrname: String = null;
    if (attr.attisdropped) {
      // Always insert an empty string for a dropped column
      attrname = makeString(pstrdup($("")));
      if (aliaslc) {
        alias.colnames = lappend(alias.colnames, attrname);
      }
      numdropped++;
    } else if (aliaslc) {
      // Use the next user-supplied alias
      attrname = aliaslc.ptr_value;
      aliaslc = lnext(aliaslist, aliaslc);
      alias.colnames = lappend(alias.colnames, attrname);
    } else {
      attrname = makeString(pstrdup(attr.attname.data));
      // we're done with the alias if any
    }
    eref.colnames = lappend(eref.colnames, attrname);
  }
  // Too many user-supplied aliases?
  if (aliaslc) {
    throw ereport(21, $c, 1277, 'buildRelationAliases')(errcode(393348), errmsg("table \"%s\" has %d columns available but %d columns specified", eref.aliasname, maxattrs - numdropped, numaliases));
  }
}

/**
 * chooseScalarFunctionAlias
 *   Select the column alias for a function in a function RTE,
 *   when the function returns a scalar type (not composite or RECORD).
 *
 * funcexpr: transformed expression tree for the function call
 * funcname: function name (as determined by FigureColname)
 * alias: the user-supplied alias for the RTE, or NULL if none
 * nfuncs: the number of functions appearing in the function RTE
 *
 * Note that the name we choose might be overridden later, if the user-given
 * alias includes column alias names.  That's of no concern here.
 */
export function chooseScalarFunctionAlias(funcexpr: Node, funcname: Ptr, alias: Alias, nfuncs: number): Ptr {
  let pname: Ptr = null;
  // If the expression is a simple function call, and the function has a
  // single OUT parameter that is named, use the parameter's name.
  if (funcexpr !== null && funcexpr.type === T_FuncExpr) {
    pname = get_func_result_name((funcexpr as any as FuncExpr).funcid);
    if (pname) {
      return pname;
    }
  }
  // If there's just one function in the RTE, and the user gave an RTE alias
  // name, use that name.  (This makes FROM func() AS foo use "foo" as the
  // column name as well as the table alias.)
  if (nfuncs === 1 && alias !== null) {
    return alias.aliasname;
  }
  // Otherwise use the function name.
  return funcname;
}

/**
 * buildNSItemFromTupleDesc
 *   Build a ParseNamespaceItem, given a tupdesc describing the columns.
 *
 * rte: the new RangeTblEntry for the rel
 * rtindex: its index in the rangetable list
 * perminfo: permission list entry for the rel
 * tupdesc: the physical column information
 */
export function buildNSItemFromTupleDesc(rte: RangeTblEntry, rtindex: Index, perminfo: RTEPermissionInfo, tupdesc: TupleDescData): ParseNamespaceItem {
  let nsitem: ParseNamespaceItem = null;
  let nscolumns: ParseNamespaceColumn = null;
  const maxattrs: number = tupdesc.natts;
  let varattno: number = 0;
  // colnames must have the same number of entries as the nsitem
  // extract per-column data from the tupdesc
  nscolumns = allocObjs(ParseNamespaceColumn, maxattrs);
  for (varattno = 0; varattno < maxattrs; varattno++) {
    const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, varattno);
    // For a dropped column, just leave the entry as zeroes
    if (attr.attisdropped) {
      continue;
    }
    ParseNamespaceColumn.at(nscolumns, varattno).p_varno = rtindex;
    ParseNamespaceColumn.at(nscolumns, varattno).p_varattno = toInt16(varattno + 1);
    ParseNamespaceColumn.at(nscolumns, varattno).p_vartype = attr.atttypid;
    ParseNamespaceColumn.at(nscolumns, varattno).p_vartypmod = attr.atttypmod;
    ParseNamespaceColumn.at(nscolumns, varattno).p_varcollid = attr.attcollation;
    ParseNamespaceColumn.at(nscolumns, varattno).p_varnosyn = rtindex;
    ParseNamespaceColumn.at(nscolumns, varattno).p_varattnosyn = toInt16(varattno + 1);
  }
  // ... and build the nsitem
  nsitem = new ParseNamespaceItem();
  nsitem.p_names = rte.eref;
  nsitem.p_rte = rte;
  nsitem.p_rtindex = rtindex | 0;
  nsitem.p_perminfo = perminfo;
  nsitem.p_nscolumns = nscolumns;
  // set default visibility flags; might get changed later
  nsitem.p_rel_visible = true;
  nsitem.p_cols_visible = true;
  nsitem.p_lateral_only = false;
  nsitem.p_lateral_ok = true;
  nsitem.p_returning_type = VAR_RETURNING_DEFAULT;
  return nsitem;
}

/**
 * buildNSItemFromLists
 *   Build a ParseNamespaceItem, given column type information in lists.
 *
 * rte: the new RangeTblEntry for the rel
 * rtindex: its index in the rangetable list
 * coltypes: per-column datatype OIDs
 * coltypmods: per-column type modifiers
 * colcollation: per-column collation OIDs
 */
export function buildNSItemFromLists(rte: RangeTblEntry, rtindex: Index, coltypes: List, coltypmods: List, colcollations: List): ParseNamespaceItem {
  let nsitem: ParseNamespaceItem = null;
  let nscolumns: ParseNamespaceColumn = null;
  const maxattrs: number = list_length(coltypes);
  let varattno: number = 0;
  let lct: ListCell = null;
  let lcm: ListCell = null;
  let lcc: ListCell = null;
  // colnames must have the same number of entries as the nsitem
  // extract per-column data from the lists
  nscolumns = allocObjs(ParseNamespaceColumn, maxattrs);
  varattno = 0;
  for (let lct__state = { l1: coltypes, l2: coltypmods, l3: colcollations, i: 0 } as ForThreeState; (lct = lct__state.l1 !== null && lct__state.i < lct__state.l1.length ? ListCell.at(lct__state.l1.elements, lct__state.i) : null, lcm = lct__state.l2 !== null && lct__state.i < lct__state.l2.length ? ListCell.at(lct__state.l2.elements, lct__state.i) : null, lcc = lct__state.l3 !== null && lct__state.i < lct__state.l3.length ? ListCell.at(lct__state.l3.elements, lct__state.i) : null, lct !== null && lcm !== null && lcc !== null); lct__state.i++) {
    ParseNamespaceColumn.at(nscolumns, varattno).p_varno = rtindex;
    ParseNamespaceColumn.at(nscolumns, varattno).p_varattno = toInt16(varattno + 1);
    ParseNamespaceColumn.at(nscolumns, varattno).p_vartype = lct.oid_value;
    ParseNamespaceColumn.at(nscolumns, varattno).p_vartypmod = lcm.int_value;
    ParseNamespaceColumn.at(nscolumns, varattno).p_varcollid = lcc.oid_value;
    ParseNamespaceColumn.at(nscolumns, varattno).p_varnosyn = rtindex;
    ParseNamespaceColumn.at(nscolumns, varattno).p_varattnosyn = toInt16(varattno + 1);
    varattno++;
  }
  // ... and build the nsitem
  nsitem = new ParseNamespaceItem();
  nsitem.p_names = rte.eref;
  nsitem.p_rte = rte;
  nsitem.p_rtindex = rtindex | 0;
  nsitem.p_perminfo = null;
  nsitem.p_nscolumns = nscolumns;
  // set default visibility flags; might get changed later
  nsitem.p_rel_visible = true;
  nsitem.p_cols_visible = true;
  nsitem.p_lateral_only = false;
  nsitem.p_lateral_ok = true;
  nsitem.p_returning_type = VAR_RETURNING_DEFAULT;
  return nsitem;
}

/**
 * Open a table during parse analysis
 *
 * This is essentially just the same as table_openrv(), except that it caters
 * to some parser-specific error reporting needs, notably that it arranges
 * to include the RangeVar's parse location in any resulting error.
 */
export function parserOpenTable(pstate: ParseState, relation: RangeVar, lockmode: LOCKMODE): RelationData {
  let rel: RelationData = null;
  const pcbstate = new ParseCallbackState();
  setup_parser_errposition_callback(pcbstate, pstate, relation.location);
  rel = table_openrv_extended(relation, lockmode, true);
  if (rel === null) {
    if (relation.schemaname) {
      throw ereport(21, $c, 1469, 'parserOpenTable')(errcode(16908420), errmsg("relation \"%s.%s\" does not exist", relation.schemaname, relation.relname));
    } else {
      // An unqualified name might have been meant as a reference to
      // some not-yet-in-scope CTE.  The bare "does not exist" message
      // has proven remarkably unhelpful for figuring out such problems,
      // so we take pains to offer a specific hint.
      if (isFutureCTE(pstate, relation.relname)) {
        throw ereport(21, $c, 1482, 'parserOpenTable')(errcode(16908420), errmsg("relation \"%s\" does not exist", relation.relname), errdetail("There is a WITH item named \"%s\", but it cannot be referenced from this part of the query.", relation.relname), errhint("Use WITH RECURSIVE, or re-order the WITH items to remove forward references."));
      } else {
        throw ereport(21, $c, 1490, 'parserOpenTable')(errcode(16908420), errmsg("relation \"%s\" does not exist", relation.relname));
      }
    }
  }
  cancel_parser_errposition_callback(pcbstate);
  return rel;
}

/**
 * Add an entry for a relation to the pstate's range table (p_rtable).
 * Then, construct and return a ParseNamespaceItem for the new RTE.
 *
 * We do not link the ParseNamespaceItem into the pstate here; it's the
 * caller's job to do that in the appropriate way.
 *
 * Note: formerly this checked for refname conflicts, but that's wrong.
 * Caller is responsible for checking for conflicts in the appropriate scope.
 */
export function addRangeTableEntry(pstate: ParseState, relation: RangeVar, alias: Alias, inh: boolean, inFromCl: boolean): ParseNamespaceItem {
  const rte: RangeTblEntry = makeNode(RangeTblEntry, T_RangeTblEntry);
  let perminfo: RTEPermissionInfo = null;
  const refname: Ptr = alias ? alias.aliasname : relation.relname;
  let lockmode: LOCKMODE = 0;
  let rel: RelationData = null;
  let nsitem: ParseNamespaceItem = null;
  rte.rtekind = RTE_RELATION;
  rte.alias = alias;
  // Identify the type of lock we'll need on this relation.  It's not the
  // query's target table (that case is handled elsewhere), so we need
  // either RowShareLock if it's locked by FOR UPDATE/SHARE, or plain
  // AccessShareLock otherwise.
  lockmode = isLockedRefname(pstate, refname) ? RowShareLock : AccessShareLock;
  // Get the rel's OID.  This access also ensures that we have an up-to-date
  // relcache entry for the rel.  Since this is typically the first access
  // to a rel in a statement, we must open the rel with the proper lockmode.
  rel = parserOpenTable(pstate, relation, lockmode);
  rte.relid = rel.rd_id;
  rte.inh = inh;
  rte.relkind = rel.rd_rel.relkind;
  rte.rellockmode = lockmode;
  // Build the list of effective column names using user-supplied aliases
  // and/or actual column names.
  rte.eref = makeAlias(refname, null);
  buildRelationAliases(rel.rd_att, alias, rte.eref);
  // Set flags and initialize access permissions.
  //
  // The initial default on access checks is always check-for-READ-access,
  // which is the right thing for all except target tables.
  rte.lateral = false;
  rte.inFromCl = inFromCl;
  perminfo = addRTEPermissionInfo(pstate.p_rteperminfos$, rte);
  perminfo.requiredPerms = 2n;
  // Add completed RTE to pstate's range table list, so that we know its
  // index.  But we don't add it to the join list --- caller must do that if
  // appropriate.
  pstate.p_rtable = lappend(pstate.p_rtable, rte);
  // Build a ParseNamespaceItem, but don't add it to the pstate's namespace
  // list --- caller must do that if appropriate.
  nsitem = buildNSItemFromTupleDesc(rte, list_length(pstate.p_rtable) >>> 0, perminfo, rel.rd_att);
  // Drop the rel refcount, but keep the access lock till end of transaction
  // so that the table can't be deleted or have its schema modified
  // underneath us.
  table_close(rel, NoLock);
  return nsitem;
}

/**
 * Add an entry for a relation to the pstate's range table (p_rtable).
 * Then, construct and return a ParseNamespaceItem for the new RTE.
 *
 * This is just like addRangeTableEntry() except that it makes an RTE
 * given an already-open relation instead of a RangeVar reference.
 *
 * lockmode is the lock type required for query execution; it must be one
 * of AccessShareLock, RowShareLock, or RowExclusiveLock depending on the
 * RTE's role within the query.  The caller must hold that lock mode
 * or a stronger one.
 */
export function addRangeTableEntryForRelation(pstate: ParseState, rel: RelationData, lockmode: LOCKMODE, alias: Alias, inh: boolean, inFromCl: boolean): ParseNamespaceItem {
  const rte: RangeTblEntry = makeNode(RangeTblEntry, T_RangeTblEntry);
  let perminfo: RTEPermissionInfo = null;
  const refname: Ptr = alias ? alias.aliasname : rel.rd_rel.relname.data;
  rte.rtekind = RTE_RELATION;
  rte.alias = alias;
  rte.relid = rel.rd_id;
  rte.inh = inh;
  rte.relkind = rel.rd_rel.relkind;
  rte.rellockmode = lockmode;
  // Build the list of effective column names using user-supplied aliases
  // and/or actual column names.
  rte.eref = makeAlias(refname, null);
  buildRelationAliases(rel.rd_att, alias, rte.eref);
  // Set flags and initialize access permissions.
  //
  // The initial default on access checks is always check-for-READ-access,
  // which is the right thing for all except target tables.
  rte.lateral = false;
  rte.inFromCl = inFromCl;
  perminfo = addRTEPermissionInfo(pstate.p_rteperminfos$, rte);
  perminfo.requiredPerms = 2n;
  // Add completed RTE to pstate's range table list, so that we know its
  // index.  But we don't add it to the join list --- caller must do that if
  // appropriate.
  pstate.p_rtable = lappend(pstate.p_rtable, rte);
  // Build a ParseNamespaceItem, but don't add it to the pstate's namespace
  // list --- caller must do that if appropriate.
  return buildNSItemFromTupleDesc(rte, list_length(pstate.p_rtable) >>> 0, perminfo, rel.rd_att);
}

/**
 * Add an entry for a subquery to the pstate's range table (p_rtable).
 * Then, construct and return a ParseNamespaceItem for the new RTE.
 *
 * This is much like addRangeTableEntry() except that it makes a subquery RTE.
 *
 * If the subquery does not have an alias, the auto-generated relation name in
 * the returned ParseNamespaceItem will be marked as not visible, and so only
 * unqualified references to the subquery columns will be allowed, and the
 * relation name will not conflict with others in the pstate's namespace list.
 */
export function addRangeTableEntryForSubquery(pstate: ParseState, subquery: Query, alias: Alias, lateral: boolean, inFromCl: boolean): ParseNamespaceItem {
  const rte: RangeTblEntry = makeNode(RangeTblEntry, T_RangeTblEntry);
  let eref: Alias = null;
  let numaliases: number = 0;
  let coltypes: List = null;
  let coltypmods: List = null;
  let colcollations: List = null;
  let varattno: number = 0;
  let tlistitem: ListCell = null;
  let nsitem: ParseNamespaceItem = null;
  rte.rtekind = RTE_SUBQUERY;
  rte.subquery = subquery;
  rte.alias = alias;
  eref = alias ? copyObjectImpl(alias) : makeAlias($("unnamed_subquery"), null);
  numaliases = list_length(eref.colnames);
  // fill in any unspecified alias columns, and extract column type info
  coltypes = coltypmods = colcollations = null;
  varattno = 0;
  for (let tlistitem__state = { l: subquery.targetList, i: 0 } as ForEachState; tlistitem__state.l !== null && tlistitem__state.i < tlistitem__state.l.length ? (tlistitem = ListCell.at(tlistitem__state.l.elements, tlistitem__state.i), 1) : (tlistitem = null, 0); tlistitem__state.i++) {
    const te: TargetEntry = tlistitem.ptr_value;
    if (te.resjunk) {
      continue;
    }
    varattno++;
    if (varattno > numaliases) {
      let attrname: Ptr = null;
      attrname = pstrdup(te.resname);
      eref.colnames = lappend(eref.colnames, makeString(attrname));
    }
    coltypes = lappend_oid(coltypes, exprType(te.expr as any as Node));
    coltypmods = lappend_int(coltypmods, exprTypmod(te.expr as any as Node));
    colcollations = lappend_oid(colcollations, exprCollation(te.expr as any as Node));
  }
  if (varattno < numaliases) {
    throw ereport(21, $c, 1726, 'addRangeTableEntryForSubquery')(errcode(393348), errmsg("table \"%s\" has %d columns available but %d columns specified", eref.aliasname, varattno, numaliases));
  }
  rte.eref = eref;
  // Set flags.
  //
  // Subqueries are never checked for access rights, so no need to perform
  // addRTEPermissionInfo().
  rte.lateral = lateral;
  rte.inFromCl = inFromCl;
  // Add completed RTE to pstate's range table list, so that we know its
  // index.  But we don't add it to the join list --- caller must do that if
  // appropriate.
  pstate.p_rtable = lappend(pstate.p_rtable, rte);
  // Build a ParseNamespaceItem, but don't add it to the pstate's namespace
  // list --- caller must do that if appropriate.
  nsitem = buildNSItemFromLists(rte, list_length(pstate.p_rtable) >>> 0, coltypes, coltypmods, colcollations);
  // Mark it visible as a relation name only if it had a user-written alias.
  nsitem.p_rel_visible = alias !== null;
  return nsitem;
}

/**
 * Add an entry for a function (or functions) to the pstate's range table
 * (p_rtable).  Then, construct and return a ParseNamespaceItem for the new RTE.
 *
 * This is much like addRangeTableEntry() except that it makes a function RTE.
 */
export function addRangeTableEntryForFunction(pstate: ParseState, funcnames: List, funcexprs: List, coldeflists: List, rangefunc: RangeFunction, lateral: boolean, inFromCl: boolean): ParseNamespaceItem {
  const rte: RangeTblEntry = makeNode(RangeTblEntry, T_RangeTblEntry);
  const alias: Alias = rangefunc.alias;
  let eref: Alias = null;
  let aliasname: Ptr = null;
  const nfuncs: number = list_length(funcexprs);
  let functupdescs: Arr<TupleDescData> = null;
  const tupdesc = [null] as Arr<TupleDescData>;
  let lc1: ListCell = null;
  let lc2: ListCell = null;
  let lc3: ListCell = null;
  let i: number = 0;
  let j: number = 0;
  let funcno: number = 0;
  let natts: number = 0;
  let totalatts: number = 0;
  rte.rtekind = RTE_FUNCTION;
  rte.relid = InvalidOid;
  rte.subquery = null;
  rte.functions = null; // we'll fill this list below
  rte.funcordinality = rangefunc.ordinality;
  rte.alias = alias;
  // Choose the RTE alias name.  We default to using the first function's
  // name even when there's more than one; which is maybe arguable but beats
  // using something constant like "table".
  if (alias) {
    aliasname = alias.aliasname;
  } else {
    aliasname = list_nth_cell(funcnames, 0).ptr_value;
  }
  eref = makeAlias(aliasname, null);
  rte.eref = eref;
  // Process each function ...
  functupdescs = newArray(nfuncs, null);
  totalatts = 0;
  funcno = 0;
  for (let lc1__state = { l1: funcexprs, l2: funcnames, l3: coldeflists, i: 0 } as ForThreeState; (lc1 = lc1__state.l1 !== null && lc1__state.i < lc1__state.l1.length ? ListCell.at(lc1__state.l1.elements, lc1__state.i) : null, lc2 = lc1__state.l2 !== null && lc1__state.i < lc1__state.l2.length ? ListCell.at(lc1__state.l2.elements, lc1__state.i) : null, lc3 = lc1__state.l3 !== null && lc1__state.i < lc1__state.l3.length ? ListCell.at(lc1__state.l3.elements, lc1__state.i) : null, lc1 !== null && lc2 !== null && lc3 !== null); lc1__state.i++) {
    const funcexpr: Node = lc1.ptr_value;
    const funcname: Ptr = lc2.ptr_value;
    const coldeflist: List = lc3.ptr_value;
    const rtfunc: RangeTblFunction = makeNode(RangeTblFunction, T_RangeTblFunction);
    let functypclass: TypeFuncClass = 0;
    const funcrettype = [0];
    // Initialize RangeTblFunction node
    rtfunc.funcexpr = funcexpr;
    rtfunc.funccolnames = null;
    rtfunc.funccoltypes = null;
    rtfunc.funccoltypmods = null;
    rtfunc.funccolcollations = null;
    rtfunc.funcparams = null; // not set until planning
    // Now determine if the function returns a simple or composite type.
    functypclass = get_expr_result_type(funcexpr, funcrettype, tupdesc);
    // A coldeflist is required if the function returns RECORD and hasn't
    // got a predetermined record type, and is prohibited otherwise.  This
    // can be a bit confusing, so we expend some effort on delivering a
    // relevant error message.
    if (coldeflist !== null) {
      switch (functypclass) {
        case TYPEFUNC_RECORD:
          // ok
          break;
        case TYPEFUNC_COMPOSITE:
        case TYPEFUNC_COMPOSITE_DOMAIN:
          // If the function's raw result type is RECORD, we must
          // have resolved it using its OUT parameters.  Otherwise,
          // it must have a named composite type.
          if (exprType(funcexpr) === RECORDOID) {
            throw ereport(21, $c, 1868, 'addRangeTableEntryForFunction')(errcode(16801924), errmsg("a column definition list is redundant for a function with OUT parameters"), parser_errposition(pstate, exprLocation(coldeflist as any as Node)));
          } else {
            throw ereport(21, $c, 1874, 'addRangeTableEntryForFunction')(errcode(16801924), errmsg("a column definition list is redundant for a function returning a named composite type"), parser_errposition(pstate, exprLocation(coldeflist as any as Node)));
          }
          break;
        default:
          throw ereport(21, $c, 1881, 'addRangeTableEntryForFunction')(errcode(16801924), errmsg("a column definition list is only allowed for functions returning \"record\""), parser_errposition(pstate, exprLocation(coldeflist as any as Node)));
          break;
      }
    } else {
      if (functypclass === TYPEFUNC_RECORD) {
        throw ereport(21, $c, 1892, 'addRangeTableEntryForFunction')(errcode(16801924), errmsg("a column definition list is required for functions returning \"record\""), parser_errposition(pstate, exprLocation(funcexpr)));
      }
    }
    if (functypclass === TYPEFUNC_COMPOSITE || functypclass === TYPEFUNC_COMPOSITE_DOMAIN) {
      // Composite data type, e.g. a table's row type
    } else if (functypclass === TYPEFUNC_SCALAR) {
      // Base data type, i.e. scalar
      tupdesc[0] = CreateTemplateTupleDesc(1);
      TupleDescInitEntry(tupdesc[0], 1, chooseScalarFunctionAlias(funcexpr, funcname, alias, nfuncs), funcrettype[0], exprTypmod(funcexpr), 0);
      TupleDescInitEntryCollation(tupdesc[0], 1, exprCollation(funcexpr));
      TupleDescFinalize(tupdesc[0]);
    } else if (functypclass === TYPEFUNC_RECORD) {
      let col: ListCell = null;
      // Use the column definition list to construct a tupdesc and fill
      // in the RangeTblFunction's lists.  Limit number of columns to
      // MaxHeapAttributeNumber, because CheckAttributeNamesTypes will.
      if (list_length(coldeflist) > MaxHeapAttributeNumber) {
        throw ereport(21, $c, 1930, 'addRangeTableEntryForFunction')(errcode(17039621), errmsg("column definition lists can have at most %d entries", 1600), parser_errposition(pstate, exprLocation(coldeflist as any as Node)));
      }
      tupdesc[0] = CreateTemplateTupleDesc(list_length(coldeflist));
      i = 1;
      for (let col__state = { l: coldeflist, i: 0 } as ForEachState; col__state.l !== null && col__state.i < col__state.l.length ? (col = ListCell.at(col__state.l.elements, col__state.i), 1) : (col = null, 0); col__state.i++) {
        const n: ColumnDef = col.ptr_value;
        let attrname: Ptr = null;
        const attrtype = [0];
        const attrtypmod = [0];
        let attrcollation: Oid = 0;
        attrname = n.colname;
        if (n.typeName.setof) {
          throw ereport(21, $c, 1948, 'addRangeTableEntryForFunction')(errcode(101056644), errmsg("column \"%s\" cannot be declared SETOF", attrname), parser_errposition(pstate, n.location));
        }
        typenameTypeIdAndMod(pstate, n.typeName, attrtype, attrtypmod);
        attrcollation = GetColumnDefCollation(pstate, n, attrtype[0]);
        TupleDescInitEntry(tupdesc[0], toInt16(i), attrname, attrtype[0], attrtypmod[0], 0);
        TupleDescInitEntryCollation(tupdesc[0], toInt16(i), attrcollation);
        rtfunc.funccolnames = lappend(rtfunc.funccolnames, makeString(pstrdup(attrname)));
        rtfunc.funccoltypes = lappend_oid(rtfunc.funccoltypes, attrtype[0]);
        rtfunc.funccoltypmods = lappend_int(rtfunc.funccoltypmods, attrtypmod[0]);
        rtfunc.funccolcollations = lappend_oid(rtfunc.funccolcollations, attrcollation);
        i++;
      }
      TupleDescFinalize(tupdesc[0]);
      // Ensure that the coldeflist defines a legal set of names (no
      // duplicates, but we needn't worry about system column names) and
      // datatypes.  Although we mostly can't allow pseudo-types, it
      // seems safe to allow RECORD and RECORD[], since values within
      // those type classes are self-identifying at runtime, and the
      // coldeflist doesn't represent anything that will be visible to
      // other sessions.
      CheckAttributeNamesTypes(tupdesc[0], RELKIND_COMPOSITE_TYPE, CHKATYPE_ANYRECORD);
    } else {
      throw ereport(21, $c, 1991, 'addRangeTableEntryForFunction')(errcode(67141764), errmsg("function \"%s\" in FROM has unsupported return type %s", funcname, format_type_be(funcrettype[0])), parser_errposition(pstate, exprLocation(funcexpr)));
    }
    // Finish off the RangeTblFunction and add it to the RTE's list
    rtfunc.funccolcount = tupdesc[0].natts;
    rte.functions = lappend(rte.functions, rtfunc);
    // Save the tupdesc for use below
    functupdescs[funcno] = tupdesc[0];
    totalatts += tupdesc[0].natts;
    funcno++;
  }
  // If there's more than one function, or we want an ordinality column, we
  // have to produce a merged tupdesc.
  if (nfuncs > 1 || rangefunc.ordinality) {
    if (rangefunc.ordinality) {
      totalatts++;
    }
    // Disallow more columns than will fit in a tuple
    if (totalatts > MaxTupleAttributeNumber) {
      throw ereport(21, $c, 2018, 'addRangeTableEntryForFunction')(errcode(17039621), errmsg("functions in FROM can return at most %d columns", 1664), parser_errposition(pstate, exprLocation(funcexprs as any as Node)));
    }
    // Merge the tuple descs of each function into a composite one
    tupdesc[0] = CreateTemplateTupleDesc(totalatts);
    natts = 0;
    for (i = 0; i < nfuncs; i++) {
      for (j = 1; j <= functupdescs[i].natts; j++) {
        TupleDescCopyEntry(tupdesc[0], toInt16(++natts), functupdescs[i], toInt16(j));
      }
    }
    // Add the ordinality column if needed
    if (rangefunc.ordinality) {
      TupleDescInitEntry(tupdesc[0], toInt16(++natts), $("ordinality"), INT8OID, -1, 0);
      // no need to set collation
    }
    TupleDescFinalize(tupdesc[0]);
  } else {
    // We can just use the single function's tupdesc as-is
    tupdesc[0] = functupdescs[0];
  }
  // Use the tupdesc while assigning column aliases for the RTE
  buildRelationAliases(tupdesc[0], alias, eref);
  // Set flags and access permissions.
  //
  // Functions are never checked for access rights (at least, not by
  // ExecCheckPermissions()), so no need to perform addRTEPermissionInfo().
  rte.lateral = lateral;
  rte.inFromCl = inFromCl;
  // Add completed RTE to pstate's range table list, so that we know its
  // index.  But we don't add it to the join list --- caller must do that if
  // appropriate.
  pstate.p_rtable = lappend(pstate.p_rtable, rte);
  // Build a ParseNamespaceItem, but don't add it to the pstate's namespace
  // list --- caller must do that if appropriate.
  return buildNSItemFromTupleDesc(rte, list_length(pstate.p_rtable) >>> 0, null, tupdesc[0]);
}

/**
 * Add an entry for a table function to the pstate's range table (p_rtable).
 * Then, construct and return a ParseNamespaceItem for the new RTE.
 *
 * This is much like addRangeTableEntry() except that it makes a tablefunc RTE.
 */
export function addRangeTableEntryForTableFunc(pstate: ParseState, tf: TableFunc, alias: Alias, lateral: boolean, inFromCl: boolean): ParseNamespaceItem {
  const rte: RangeTblEntry = makeNode(RangeTblEntry, T_RangeTblEntry);
  let refname: Ptr = null;
  let eref: Alias = null;
  let numaliases: number = 0;
  // Disallow more columns than will fit in a tuple
  if (list_length(tf.colnames) > MaxTupleAttributeNumber) {
    throw ereport(21, $c, 2103, 'addRangeTableEntryForTableFunc')(errcode(17039621), errmsg("functions in FROM can return at most %d columns", 1664), parser_errposition(pstate, exprLocation(tf as any as Node)));
  }
  rte.rtekind = RTE_TABLEFUNC;
  rte.relid = InvalidOid;
  rte.subquery = null;
  rte.tablefunc = tf;
  rte.coltypes = tf.coltypes;
  rte.coltypmods = tf.coltypmods;
  rte.colcollations = tf.colcollations;
  rte.alias = alias;
  refname = alias ? alias.aliasname : pstrdup(tf.functype === TFT_XMLTABLE ? $("xmltable") : $("json_table"));
  eref = alias ? copyObjectImpl(alias) : makeAlias(refname, null);
  numaliases = list_length(eref.colnames);
  // fill in any unspecified alias columns
  if (numaliases < list_length(tf.colnames)) {
    eref.colnames = list_concat(eref.colnames, list_copy_tail(tf.colnames, numaliases));
  }
  if (numaliases > list_length(tf.colnames)) {
    throw ereport(21, $c, 2133, 'addRangeTableEntryForTableFunc')(errcode(393348), errmsg("%s function has %d columns available but %d columns specified", tf.functype === TFT_XMLTABLE ? $("XMLTABLE") : $("JSON_TABLE"), list_length(tf.colnames), numaliases));
  }
  rte.eref = eref;
  // Set flags and access permissions.
  //
  // Tablefuncs are never checked for access rights (at least, not by
  // ExecCheckPermissions()), so no need to perform addRTEPermissionInfo().
  rte.lateral = lateral;
  rte.inFromCl = inFromCl;
  // Add completed RTE to pstate's range table list, so that we know its
  // index.  But we don't add it to the join list --- caller must do that if
  // appropriate.
  pstate.p_rtable = lappend(pstate.p_rtable, rte);
  // Build a ParseNamespaceItem, but don't add it to the pstate's namespace
  // list --- caller must do that if appropriate.
  return buildNSItemFromLists(rte, list_length(pstate.p_rtable) >>> 0, rte.coltypes, rte.coltypmods, rte.colcollations);
}

/**
 * Add an entry for a VALUES list to the pstate's range table (p_rtable).
 * Then, construct and return a ParseNamespaceItem for the new RTE.
 *
 * This is much like addRangeTableEntry() except that it makes a values RTE.
 */
export function addRangeTableEntryForValues(pstate: ParseState, exprs: List, coltypes: List, coltypmods: List, colcollations: List, alias: Alias, lateral: boolean, inFromCl: boolean): ParseNamespaceItem {
  const rte: RangeTblEntry = makeNode(RangeTblEntry, T_RangeTblEntry);
  const refname: Ptr = alias ? alias.aliasname : pstrdup($("*VALUES*"));
  let eref: Alias = null;
  let numaliases: number = 0;
  let numcolumns: number = 0;
  rte.rtekind = RTE_VALUES;
  rte.relid = InvalidOid;
  rte.subquery = null;
  rte.values_lists = exprs;
  rte.coltypes = coltypes;
  rte.coltypmods = coltypmods;
  rte.colcollations = colcollations;
  rte.alias = alias;
  eref = alias ? copyObjectImpl(alias) : makeAlias(refname, null);
  // fill in any unspecified alias columns
  numcolumns = list_length(list_nth_cell(exprs, 0).ptr_value);
  numaliases = list_length(eref.colnames);
  while (numaliases < numcolumns) {
    numaliases++;
    const attrname = newBytes(64);
    pg_snprintf(attrname, 64, "column%d", numaliases);
    eref.colnames = lappend(eref.colnames, makeString(pstrdup(attrname)));
  }
  if (numcolumns < numaliases) {
    throw ereport(21, $c, 2214, 'addRangeTableEntryForValues')(errcode(393348), errmsg("VALUES lists \"%s\" have %d columns available but %d columns specified", refname, numcolumns, numaliases));
  }
  rte.eref = eref;
  // Set flags and access permissions.
  //
  // Subqueries are never checked for access rights, so no need to perform
  // addRTEPermissionInfo().
  rte.lateral = lateral;
  rte.inFromCl = inFromCl;
  // Add completed RTE to pstate's range table list, so that we know its
  // index.  But we don't add it to the join list --- caller must do that if
  // appropriate.
  pstate.p_rtable = lappend(pstate.p_rtable, rte);
  // Build a ParseNamespaceItem, but don't add it to the pstate's namespace
  // list --- caller must do that if appropriate.
  return buildNSItemFromLists(rte, list_length(pstate.p_rtable) >>> 0, rte.coltypes, rte.coltypmods, rte.colcollations);
}

/**
 * Add an entry for a join to the pstate's range table (p_rtable).
 * Then, construct and return a ParseNamespaceItem for the new RTE.
 *
 * This is much like addRangeTableEntry() except that it makes a join RTE.
 * Also, it's more convenient for the caller to construct the
 * ParseNamespaceColumn array, so we pass that in.
 */
export function addRangeTableEntryForJoin(pstate: ParseState, colnames: List, nscolumns: ParseNamespaceColumn, jointype: JoinType, nummergedcols: number, aliasvars: List, leftcols: List, rightcols: List, join_using_alias: Alias, alias: Alias, inFromCl: boolean): ParseNamespaceItem {
  const rte: RangeTblEntry = makeNode(RangeTblEntry, T_RangeTblEntry);
  let eref: Alias = null;
  let numaliases: number = 0;
  let nsitem: ParseNamespaceItem = null;
  // Fail if join has too many columns --- we must be able to reference any
  // of the columns with an AttrNumber.
  if (list_length(aliasvars) > MaxAttrNumber) {
    throw ereport(21, $c, 2279, 'addRangeTableEntryForJoin')(errcode(261), errmsg("joins can have at most %d columns", 32767));
  }
  rte.rtekind = RTE_JOIN;
  rte.relid = InvalidOid;
  rte.subquery = null;
  rte.jointype = jointype;
  rte.joinmergedcols = nummergedcols;
  rte.joinaliasvars = aliasvars;
  rte.joinleftcols = leftcols;
  rte.joinrightcols = rightcols;
  rte.join_using_alias = join_using_alias;
  rte.alias = alias;
  eref = alias ? copyObjectImpl(alias) : makeAlias($("unnamed_join"), null);
  numaliases = list_length(eref.colnames);
  // fill in any unspecified alias columns
  if (numaliases < list_length(colnames)) {
    eref.colnames = list_concat(eref.colnames, list_copy_tail(colnames, numaliases));
  }
  if (numaliases > list_length(colnames)) {
    throw ereport(21, $c, 2304, 'addRangeTableEntryForJoin')(errcode(393348), errmsg("join expression \"%s\" has %d columns available but %d columns specified", eref.aliasname, list_length(colnames), numaliases));
  }
  rte.eref = eref;
  // Set flags and access permissions.
  //
  // Joins are never checked for access rights, so no need to perform
  // addRTEPermissionInfo().
  rte.lateral = false;
  rte.inFromCl = inFromCl;
  // Add completed RTE to pstate's range table list, so that we know its
  // index.  But we don't add it to the join list --- caller must do that if
  // appropriate.
  pstate.p_rtable = lappend(pstate.p_rtable, rte);
  // Build a ParseNamespaceItem, but don't add it to the pstate's namespace
  // list --- caller must do that if appropriate.
  nsitem = new ParseNamespaceItem();
  nsitem.p_names = rte.eref;
  nsitem.p_rte = rte;
  nsitem.p_perminfo = null;
  nsitem.p_rtindex = list_length(pstate.p_rtable);
  nsitem.p_nscolumns = nscolumns;
  // set default visibility flags; might get changed later
  nsitem.p_rel_visible = true;
  nsitem.p_cols_visible = true;
  nsitem.p_lateral_only = false;
  nsitem.p_lateral_ok = true;
  nsitem.p_returning_type = VAR_RETURNING_DEFAULT;
  return nsitem;
}

/**
 * Add an entry for a CTE reference to the pstate's range table (p_rtable).
 * Then, construct and return a ParseNamespaceItem for the new RTE.
 *
 * This is much like addRangeTableEntry() except that it makes a CTE RTE.
 */
export function addRangeTableEntryForCTE(pstate: ParseState, cte: CommonTableExpr, levelsup: Index, rv: RangeVar, inFromCl: boolean): ParseNamespaceItem {
  const rte: RangeTblEntry = makeNode(RangeTblEntry, T_RangeTblEntry);
  const alias: Alias = rv.alias;
  const refname: Ptr = alias ? alias.aliasname : cte.ctename;
  let eref: Alias = null;
  let numaliases: number = 0;
  let varattno: number = 0;
  let lc: ListCell = null;
  let n_dontexpand_columns: number = 0;
  let psi: ParseNamespaceItem = null;
  rte.rtekind = RTE_CTE;
  rte.ctename = cte.ctename;
  rte.ctelevelsup = levelsup;
  // Self-reference if and only if CTE's parse analysis isn't completed
  rte.self_reference = cte.ctequery.type !== T_Query;
  // Bump the CTE's refcount if this isn't a self-reference
  if (!rte.self_reference) {
    cte.cterefcount++;
  }
  // We throw error if the CTE is INSERT/UPDATE/DELETE/MERGE without
  // RETURNING.  This won't get checked in case of a self-reference, but
  // that's OK because data-modifying CTEs aren't allowed to be recursive
  // anyhow.
  if (cte.ctequery.type === T_Query) {
    const ctequery: Query = cte.ctequery as any as Query;
    if (ctequery.commandType !== CMD_SELECT && ctequery.returningList === null) {
      throw ereport(21, $c, 2395, 'addRangeTableEntryForCTE')(errcode(1088), errmsg("WITH query \"%s\" does not have a RETURNING clause", cte.ctename), parser_errposition(pstate, rv.location));
    }
  }
  rte.coltypes = list_copy(cte.ctecoltypes);
  rte.coltypmods = list_copy(cte.ctecoltypmods);
  rte.colcollations = list_copy(cte.ctecolcollations);
  rte.alias = alias;
  if (alias) {
    eref = copyObjectImpl(alias);
  } else {
    eref = makeAlias(refname, null);
  }
  numaliases = list_length(eref.colnames);
  // fill in any unspecified alias columns
  varattno = 0;
  for (let lc__state = { l: cte.ctecolnames, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    varattno++;
    if (varattno > numaliases) {
      eref.colnames = lappend(eref.colnames, lc.ptr_value);
    }
  }
  if (varattno < numaliases) {
    throw ereport(21, $c, 2422, 'addRangeTableEntryForCTE')(errcode(393348), errmsg("table \"%s\" has %d columns available but %d columns specified", refname, varattno, numaliases));
  }
  rte.eref = eref;
  if (cte.search_clause) {
    rte.eref.colnames = lappend(rte.eref.colnames, makeString(cte.search_clause.search_seq_column));
    if (cte.search_clause.search_breadth_first) {
      rte.coltypes = lappend_oid(rte.coltypes, RECORDOID);
    } else {
      rte.coltypes = lappend_oid(rte.coltypes, RECORDARRAYOID);
    }
    rte.coltypmods = lappend_int(rte.coltypmods, -1);
    rte.colcollations = lappend_oid(rte.colcollations, InvalidOid);
    n_dontexpand_columns += 1;
  }
  if (cte.cycle_clause) {
    rte.eref.colnames = lappend(rte.eref.colnames, makeString(cte.cycle_clause.cycle_mark_column));
    rte.coltypes = lappend_oid(rte.coltypes, cte.cycle_clause.cycle_mark_type);
    rte.coltypmods = lappend_int(rte.coltypmods, cte.cycle_clause.cycle_mark_typmod);
    rte.colcollations = lappend_oid(rte.colcollations, cte.cycle_clause.cycle_mark_collation);
    rte.eref.colnames = lappend(rte.eref.colnames, makeString(cte.cycle_clause.cycle_path_column));
    rte.coltypes = lappend_oid(rte.coltypes, RECORDARRAYOID);
    rte.coltypmods = lappend_int(rte.coltypmods, -1);
    rte.colcollations = lappend_oid(rte.colcollations, InvalidOid);
    n_dontexpand_columns += 2;
  }
  // Set flags and access permissions.
  //
  // Subqueries are never checked for access rights, so no need to perform
  // addRTEPermissionInfo().
  rte.lateral = false;
  rte.inFromCl = inFromCl;
  // Add completed RTE to pstate's range table list, so that we know its
  // index.  But we don't add it to the join list --- caller must do that if
  // appropriate.
  pstate.p_rtable = lappend(pstate.p_rtable, rte);
  // Build a ParseNamespaceItem, but don't add it to the pstate's namespace
  // list --- caller must do that if appropriate.
  psi = buildNSItemFromLists(rte, list_length(pstate.p_rtable) >>> 0, rte.coltypes, rte.coltypmods, rte.colcollations);
  // The columns added by search and cycle clauses are not included in star
  // expansion in queries contained in the CTE.
  if (rte.ctelevelsup > 0) {
    for (let i: number = 0; i < n_dontexpand_columns; i++) {
      ParseNamespaceColumn.at(psi.p_nscolumns, list_length(psi.p_names.colnames) - 1 - i).p_dontexpand = true;
    }
  }
  return psi;
}

/**
 * Add an entry for an ephemeral named relation reference to the pstate's
 * range table (p_rtable).
 * Then, construct and return a ParseNamespaceItem for the new RTE.
 *
 * It is expected that the RangeVar, which up until now is only known to be an
 * ephemeral named relation, will (in conjunction with the QueryEnvironment in
 * the ParseState), create a RangeTblEntry for a specific *kind* of ephemeral
 * named relation, based on enrtype.
 *
 * This is much like addRangeTableEntry() except that it makes an RTE for an
 * ephemeral named relation.
 */
export function addRangeTableEntryForENR(pstate: ParseState, rv: RangeVar, inFromCl: boolean): ParseNamespaceItem {
  const rte: RangeTblEntry = makeNode(RangeTblEntry, T_RangeTblEntry);
  const alias: Alias = rv.alias;
  const refname: Ptr = alias ? alias.aliasname : rv.relname;
  let enrmd: EphemeralNamedRelationMetadataData = null;
  let tupdesc: TupleDescData = null;
  let attno: number = 0;
  enrmd = get_visible_ENR(pstate, rv.relname);
  switch (enrmd.enrtype) {
    case ENR_NAMED_TUPLESTORE:
      rte.rtekind = RTE_NAMEDTUPLESTORE;
      break;
    default:
      throw elog(21, $c, 2528, 'addRangeTableEntryForENR')("unexpected enrtype: %d", enrmd.enrtype);
      return null; // for fussy compilers
  }
  // Record dependency on a relation.  This allows plans to be invalidated
  // if they access transition tables linked to a table that is altered.
  rte.relid = enrmd.reliddesc;
  // Build the list of effective column names using user-supplied aliases
  // and/or actual column names.
  tupdesc = ENRMetadataGetTupDesc(enrmd);
  rte.eref = makeAlias(refname, null);
  buildRelationAliases(tupdesc, alias, rte.eref);
  // Record additional data for ENR, including column type info
  rte.enrname = enrmd.name;
  rte.enrtuples = enrmd.enrtuples;
  rte.coltypes = null;
  rte.coltypmods = null;
  rte.colcollations = null;
  for (attno = 1; attno <= tupdesc.natts; ++attno) {
    const att: FormData_pg_attribute = TupleDescAttr(tupdesc, attno - 1);
    if (att.attisdropped) {
      // Record zeroes for a dropped column
      rte.coltypes = lappend_oid(rte.coltypes, InvalidOid);
      rte.coltypmods = lappend_int(rte.coltypmods, 0);
      rte.colcollations = lappend_oid(rte.colcollations, InvalidOid);
    } else {
      // Let's just make sure we can tell this isn't dropped
      if (att.atttypid === InvalidOid) {
        throw elog(21, $c, 2567, 'addRangeTableEntryForENR')("atttypid is invalid for non-dropped column in \"%s\"", rv.relname);
      }
      rte.coltypes = lappend_oid(rte.coltypes, att.atttypid);
      rte.coltypmods = lappend_int(rte.coltypmods, att.atttypmod);
      rte.colcollations = lappend_oid(rte.colcollations, att.attcollation);
    }
  }
  // Set flags and access permissions.
  //
  // ENRs are never checked for access rights, so no need to perform
  // addRTEPermissionInfo().
  rte.lateral = false;
  rte.inFromCl = inFromCl;
  // Add completed RTE to pstate's range table list, so that we know its
  // index.  But we don't add it to the join list --- caller must do that if
  // appropriate.
  pstate.p_rtable = lappend(pstate.p_rtable, rte);
  // Build a ParseNamespaceItem, but don't add it to the pstate's namespace
  // list --- caller must do that if appropriate.
  return buildNSItemFromTupleDesc(rte, list_length(pstate.p_rtable) >>> 0, null, tupdesc);
}

/**
 * Add an entry for grouping step to the pstate's range table (p_rtable).
 * Then, construct and return a ParseNamespaceItem for the new RTE.
 */
export function addRangeTableEntryForGroup(pstate: ParseState, groupClauses: List): ParseNamespaceItem {
  const rte: RangeTblEntry = makeNode(RangeTblEntry, T_RangeTblEntry);
  let eref: Alias = null;
  let groupexprs: List = null;
  let coltypes: List = null;
  let coltypmods: List = null;
  let colcollations: List = null;
  let lc: ListCell = null;
  let nsitem: ParseNamespaceItem = null;
  rte.rtekind = RTE_GROUP;
  rte.alias = null;
  eref = makeAlias($("*GROUP*"), null);
  // fill in any unspecified alias columns, and extract column type info
  groupexprs = null;
  coltypes = coltypmods = colcollations = null;
  for (let lc__state = { l: groupClauses, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const te: TargetEntry = lc.ptr_value;
    const colname: Ptr = te.resname ? pstrdup(te.resname) : $("?column?");
    eref.colnames = lappend(eref.colnames, makeString(colname));
    groupexprs = lappend(groupexprs, copyObjectImpl(te.expr));
    coltypes = lappend_oid(coltypes, exprType(te.expr as any as Node));
    coltypmods = lappend_int(coltypmods, exprTypmod(te.expr as any as Node));
    colcollations = lappend_oid(colcollations, exprCollation(te.expr as any as Node));
  }
  rte.eref = eref;
  rte.groupexprs = groupexprs;
  // Set flags.
  //
  // The grouping step is never checked for access rights, so no need to
  // perform addRTEPermissionInfo().
  rte.lateral = false;
  rte.inFromCl = false;
  // Add completed RTE to pstate's range table list, so that we know its
  // index.  But we don't add it to the join list --- caller must do that if
  // appropriate.
  pstate.p_rtable = lappend(pstate.p_rtable, rte);
  // Build a ParseNamespaceItem, but don't add it to the pstate's namespace
  // list --- caller must do that if appropriate.
  nsitem = buildNSItemFromLists(rte, list_length(pstate.p_rtable) >>> 0, coltypes, coltypmods, colcollations);
  return nsitem;
}

/**
 * Has the specified refname been selected FOR UPDATE/FOR SHARE?
 *
 * This is used when we have not yet done transformLockingClause, but need
 * to know the correct lock to take during initial opening of relations.
 *
 * Note that refname may be NULL (for a subquery without an alias), in which
 * case the relation can't be locked by name, but it might still be locked if
 * a locking clause requests that all tables be locked.
 *
 * Note: we pay no attention to whether it's FOR UPDATE vs FOR SHARE,
 * since the table-level lock is the same either way.
 */
export function isLockedRefname(pstate: ParseState, refname: Ptr): boolean {
  let l: ListCell = null;
  // If we are in a subquery specified as locked FOR UPDATE/SHARE from
  // parent level, then act as though there's a generic FOR UPDATE here.
  if (pstate.p_locked_from_parent) {
    return true;
  }
  for (let l__state = { l: pstate.p_locking_clause, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const lc: LockingClause = l.ptr_value;
    if (lc.lockedRels === null) {
      // all tables used in query
      return true;
    } else if (refname !== null) {
      // just the named tables
      let l2: ListCell = null;
      for (let l2__state = { l: lc.lockedRels, i: 0 } as ForEachState; l2__state.l !== null && l2__state.i < l2__state.l.length ? (l2 = ListCell.at(l2__state.l.elements, l2__state.i), 1) : (l2 = null, 0); l2__state.i++) {
        const thisrel: RangeVar = l2.ptr_value;
        if (strcmp(refname, thisrel.relname) === 0) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Add the given nsitem/RTE as a top-level entry in the pstate's join list
 * and/or namespace list.  (We assume caller has checked for any
 * namespace conflicts.)  The nsitem is always marked as unconditionally
 * visible, that is, not LATERAL-only.
 */
export function addNSItemToQuery(pstate: ParseState, nsitem: ParseNamespaceItem, addToJoinList: boolean, addToRelNameSpace: boolean, addToVarNameSpace: boolean): void {
  if (addToJoinList) {
    const rtr: RangeTblRef = makeNode(RangeTblRef, T_RangeTblRef);
    rtr.rtindex = nsitem.p_rtindex;
    pstate.p_joinlist = lappend(pstate.p_joinlist, rtr);
  }
  if (addToRelNameSpace || addToVarNameSpace) {
    // Set the new nsitem's visibility flags correctly
    nsitem.p_rel_visible = addToRelNameSpace;
    nsitem.p_cols_visible = addToVarNameSpace;
    nsitem.p_lateral_only = false;
    nsitem.p_lateral_ok = true;
    pstate.p_namespace = lappend(pstate.p_namespace, nsitem);
  }
}

/**
 * expandRTE -- expand the columns of a rangetable entry
 *
 * This creates lists of an RTE's column names (aliases if provided, else
 * real names) and Vars for each column.  Only user columns are considered.
 * If include_dropped is false then dropped columns are omitted from the
 * results.  If include_dropped is true then empty strings and NULL constants
 * (not Vars!) are returned for dropped columns.
 *
 * rtindex, sublevels_up, returning_type, and location are the varno,
 * varlevelsup, varreturningtype, and location values to use in the created
 * Vars.  Ordinarily rtindex should match the actual position of the RTE in
 * its rangetable.
 *
 * The output lists go into *colnames and *colvars.
 * If only one of the two kinds of output list is needed, pass NULL for the
 * output pointer for the unwanted one.
 */
export function expandRTE(rte: RangeTblEntry, rtindex: number, sublevels_up: number, returning_type: VarReturningType, location: number, include_dropped: boolean, colnames: Arr<List>, colvars: Arr<List>): void {
  let varattno: number = 0;
  if (colnames) {
    colnames[0] = null;
  }
  if (colvars) {
    colvars[0] = null;
  }
  switch (rte.rtekind) {
    case RTE_RELATION:
      // Ordinary relation RTE
      expandRelation(rte.relid, rte.eref, rtindex, sublevels_up, returning_type, location, include_dropped, colnames, colvars);
      break;
    case RTE_SUBQUERY:
      {
        // Subquery RTE
        let aliasp_item: ListCell = list_head(rte.eref.colnames);
        let tlistitem: ListCell = null;
        varattno = 0;
        for (let tlistitem__state = { l: rte.subquery.targetList, i: 0 } as ForEachState; tlistitem__state.l !== null && tlistitem__state.i < tlistitem__state.l.length ? (tlistitem = ListCell.at(tlistitem__state.l.elements, tlistitem__state.i), 1) : (tlistitem = null, 0); tlistitem__state.i++) {
          const te: TargetEntry = tlistitem.ptr_value;
          if (te.resjunk) {
            continue;
          }
          varattno++;
          // Formerly it was possible for the subquery tlist to have
          // more non-junk entries than the colnames list does (if
          // this RTE has been expanded from a view that has more
          // columns than it did when the current query was parsed).
          // Now that ApplyRetrieveRule cleans up such cases, we
          // shouldn't see that anymore, but let's just check.
          if (aliasp_item === null) {
            throw elog(21, $c, 2818, 'expandRTE')("too few column names for subquery %s", rte.eref.aliasname);
          }
          if (colnames) {
            const label: Ptr = aliasp_item.ptr_value.sval;
            colnames[0] = lappend(colnames[0], makeString(pstrdup(label)));
          }
          if (colvars) {
            let varnode: Var = null;
            varnode = makeVar(rtindex, toInt16(varattno), exprType(te.expr as any as Node), exprTypmod(te.expr as any as Node), exprCollation(te.expr as any as Node), sublevels_up >>> 0);
            varnode.varreturningtype = returning_type;
            varnode.location = location;
            colvars[0] = lappend(colvars[0], varnode);
          }
          aliasp_item = lnext(rte.eref.colnames, aliasp_item);
        }
      }
      break;
    case RTE_FUNCTION:
      {
        // Function RTE
        let atts_done: number = 0;
        let lc: ListCell = null;
        for (let lc__state = { l: rte.functions, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const rtfunc: RangeTblFunction = lc.ptr_value;
          let functypclass: TypeFuncClass = 0;
          const funcrettype = [InvalidOid];
          const tupdesc = [null] as Arr<TupleDescData>;
          // If it has a coldeflist, it returns RECORD
          if (rtfunc.funccolnames !== null) {
            functypclass = TYPEFUNC_RECORD;
          } else {
            functypclass = get_expr_result_type(rtfunc.funcexpr, funcrettype, tupdesc);
          }
          if (functypclass === TYPEFUNC_COMPOSITE || functypclass === TYPEFUNC_COMPOSITE_DOMAIN) {
            // Composite data type, e.g. a table's row type
            expandTupleDesc(tupdesc[0], rte.eref, rtfunc.funccolcount, atts_done, rtindex, sublevels_up, returning_type, location, include_dropped, colnames, colvars);
          } else if (functypclass === TYPEFUNC_SCALAR) {
            // Base data type, i.e. scalar
            if (colnames) {
              colnames[0] = lappend(colnames[0], list_nth(rte.eref.colnames, atts_done));
            }
            if (colvars) {
              let varnode: Var = null;
              varnode = makeVar(rtindex, toInt16(atts_done + 1), funcrettype[0], exprTypmod(rtfunc.funcexpr), exprCollation(rtfunc.funcexpr), sublevels_up >>> 0);
              varnode.varreturningtype = returning_type;
              varnode.location = location;
              colvars[0] = lappend(colvars[0], varnode);
            }
          } else if (functypclass === TYPEFUNC_RECORD) {
            if (colnames) {
              let namelist: List = null;
              // extract appropriate subset of column list
              namelist = list_copy_tail(rte.eref.colnames, atts_done);
              namelist = list_truncate(namelist, rtfunc.funccolcount);
              colnames[0] = list_concat(colnames[0], namelist);
            }
            if (colvars) {
              let l1: ListCell = null;
              let l2: ListCell = null;
              let l3: ListCell = null;
              let attnum: number = atts_done;
              for (let l1__state = { l1: rtfunc.funccoltypes, l2: rtfunc.funccoltypmods, l3: rtfunc.funccolcollations, i: 0 } as ForThreeState; (l1 = l1__state.l1 !== null && l1__state.i < l1__state.l1.length ? ListCell.at(l1__state.l1.elements, l1__state.i) : null, l2 = l1__state.l2 !== null && l1__state.i < l1__state.l2.length ? ListCell.at(l1__state.l2.elements, l1__state.i) : null, l3 = l1__state.l3 !== null && l1__state.i < l1__state.l3.length ? ListCell.at(l1__state.l3.elements, l1__state.i) : null, l1 !== null && l2 !== null && l3 !== null); l1__state.i++) {
                const attrtype: Oid = l1.oid_value;
                const attrtypmod: number = l2.int_value;
                const attrcollation: Oid = l3.oid_value;
                let varnode: Var = null;
                attnum++;
                varnode = makeVar(rtindex, toInt16(attnum), attrtype, attrtypmod, attrcollation, sublevels_up >>> 0);
                varnode.varreturningtype = returning_type;
                varnode.location = location;
                colvars[0] = lappend(colvars[0], varnode);
              }
            }
          } else {
            // addRangeTableEntryForFunction should've caught this
            throw elog(21, $c, 2948, 'expandRTE')("function in FROM has unsupported return type");
          }
          atts_done += rtfunc.funccolcount;
        }
        // Append the ordinality column if any
        if (rte.funcordinality) {
          if (colnames) {
            colnames[0] = lappend(colnames[0], list_last_cell(rte.eref.colnames).ptr_value);
          }
          if (colvars) {
            const varnode: Var = makeVar(rtindex, toInt16(atts_done + 1), INT8OID, -1, InvalidOid, sublevels_up >>> 0);
            varnode.varreturningtype = returning_type;
            colvars[0] = lappend(colvars[0], varnode);
          }
        }
      }
      break;
    case RTE_JOIN:
      {
        // Join RTE
        let colname: ListCell = null;
        let aliasvar: ListCell = null;
        varattno = 0;
        for (let colname__state = { l1: rte.eref.colnames, l2: rte.joinaliasvars, i: 0 } as ForBothState; (colname = colname__state.l1 !== null && colname__state.i < colname__state.l1.length ? ListCell.at(colname__state.l1.elements, colname__state.i) : null, aliasvar = colname__state.l2 !== null && colname__state.i < colname__state.l2.length ? ListCell.at(colname__state.l2.elements, colname__state.i) : null, colname !== null && aliasvar !== null); colname__state.i++) {
          const avar: Node = aliasvar.ptr_value;
          varattno++;
          // During ordinary parsing, there will never be any
          // deleted columns in the join.  While this function is
          // also used by the rewriter and planner, they do not
          // currently call it on any JOIN RTEs.  Therefore, this
          // next bit is dead code, but it seems prudent to handle
          // the case correctly anyway.
          if (avar === null) {
            if (include_dropped) {
              if (colnames) {
                colnames[0] = lappend(colnames[0], makeString(pstrdup($(""))));
              }
              if (colvars) {
                // Can't use join's column type here (it might
                // be dropped!); but it doesn't really matter
                // what type the Const claims to be.
                colvars[0] = lappend(colvars[0], makeNullConst(INT4OID, -1, InvalidOid));
              }
            }
            continue;
          }
          if (colnames) {
            const label: Ptr = colname.ptr_value.sval;
            colnames[0] = lappend(colnames[0], makeString(pstrdup(label)));
          }
          if (colvars) {
            let varnode: Var = null;
            // If the joinaliasvars entry is a simple Var, just
            // copy it (with adjustment of varlevelsup and
            // location); otherwise it is a JOIN USING column and
            // we must generate a join alias Var.  This matches
            // the results that expansion of "join.*" by
            // expandNSItemVars would have produced, if we had
            // access to the ParseNamespaceItem for the join.
            if (avar.type === T_Var) {
              varnode = copyObjectImpl(avar as any as Var);
              varnode.varlevelsup = sublevels_up >>> 0;
            } else {
              varnode = makeVar(rtindex, toInt16(varattno), exprType(avar), exprTypmod(avar), exprCollation(avar), sublevels_up >>> 0);
            }
            varnode.varreturningtype = returning_type;
            varnode.location = location;
            colvars[0] = lappend(colvars[0], varnode);
          }
        }
      }
      break;
    case RTE_TABLEFUNC:
    case RTE_VALUES:
    case RTE_CTE:
    case RTE_NAMEDTUPLESTORE:
      {
        // Tablefunc, Values, CTE, or ENR RTE
        let aliasp_item: ListCell = list_head(rte.eref.colnames);
        let lct: ListCell = null;
        let lcm: ListCell = null;
        let lcc: ListCell = null;
        varattno = 0;
        for (let lct__state = { l1: rte.coltypes, l2: rte.coltypmods, l3: rte.colcollations, i: 0 } as ForThreeState; (lct = lct__state.l1 !== null && lct__state.i < lct__state.l1.length ? ListCell.at(lct__state.l1.elements, lct__state.i) : null, lcm = lct__state.l2 !== null && lct__state.i < lct__state.l2.length ? ListCell.at(lct__state.l2.elements, lct__state.i) : null, lcc = lct__state.l3 !== null && lct__state.i < lct__state.l3.length ? ListCell.at(lct__state.l3.elements, lct__state.i) : null, lct !== null && lcm !== null && lcc !== null); lct__state.i++) {
          const coltype: Oid = lct.oid_value;
          const coltypmod: number = lcm.int_value;
          const colcoll: Oid = lcc.oid_value;
          varattno++;
          if (colnames) {
            // Assume there is one alias per output column
            if (coltype !== 0) {
              const label: Ptr = aliasp_item.ptr_value.sval;
              colnames[0] = lappend(colnames[0], makeString(pstrdup(label)));
            } else if (include_dropped) {
              colnames[0] = lappend(colnames[0], makeString(pstrdup($(""))));
            }
            aliasp_item = lnext(rte.eref.colnames, aliasp_item);
          }
          if (colvars) {
            if (coltype !== 0) {
              let varnode: Var = null;
              varnode = makeVar(rtindex, toInt16(varattno), coltype, coltypmod, colcoll, sublevels_up >>> 0);
              varnode.varreturningtype = returning_type;
              varnode.location = location;
              colvars[0] = lappend(colvars[0], varnode);
            } else if (include_dropped) {
              // It doesn't really matter what type the Const
              // claims to be.
              colvars[0] = lappend(colvars[0], makeNullConst(INT4OID, -1, InvalidOid));
            }
          }
        }
      }
      break;
    case RTE_RESULT:
    case RTE_GROUP:
      // These expose no columns, so nothing to do
      break;
    default:
      throw elog(21, $c, 3132, 'expandRTE')("unrecognized RTE kind: %d", rte.rtekind | 0);
  }
}

/** expandRelation -- expandRTE subroutine */
export function expandRelation(relid: Oid, eref: Alias, rtindex: number, sublevels_up: number, returning_type: VarReturningType, location: number, include_dropped: boolean, colnames: Arr<List>, colvars: Arr<List>): void {
  let rel: RelationData = null;
  // Get the tupledesc and turn it over to expandTupleDesc
  rel = relation_open(relid, AccessShareLock);
  expandTupleDesc(rel.rd_att, eref, rel.rd_att.natts, 0, rtindex, sublevels_up, returning_type, location, include_dropped, colnames, colvars);
  relation_close(rel, AccessShareLock);
}

/**
 * expandTupleDesc -- expandRTE subroutine
 *
 * Generate names and/or Vars for the first "count" attributes of the tupdesc,
 * and append them to colnames/colvars.  "offset" is added to the varattno
 * that each Var would otherwise have, and we also skip the first "offset"
 * entries in eref->colnames.  (These provisions allow use of this code for
 * an individual composite-returning function in an RTE_FUNCTION RTE.)
 */
export function expandTupleDesc(tupdesc: TupleDescData, eref: Alias, count: number, offset: number, rtindex: number, sublevels_up: number, returning_type: VarReturningType, location: number, include_dropped: boolean, colnames: Arr<List>, colvars: Arr<List>): void {
  let aliascell: ListCell = null;
  let varattno: number = 0;
  aliascell = offset < list_length(eref.colnames) ? list_nth_cell(eref.colnames, offset) : null;
  for (varattno = 0; varattno < count; varattno++) {
    const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, varattno);
    if (attr.attisdropped) {
      if (include_dropped) {
        if (colnames) {
          colnames[0] = lappend(colnames[0], makeString(pstrdup($(""))));
        }
        if (colvars) {
          // can't use atttypid here, but it doesn't really matter
          // what type the Const claims to be.
          colvars[0] = lappend(colvars[0], makeNullConst(INT4OID, -1, InvalidOid));
        }
      }
      if (aliascell) {
        aliascell = lnext(eref.colnames, aliascell);
      }
      continue;
    }
    if (colnames) {
      let label: Ptr = null;
      if (aliascell) {
        label = aliascell.ptr_value.sval;
        aliascell = lnext(eref.colnames, aliascell);
      } else {
        // If we run out of aliases, use the underlying name
        label = attr.attname.data;
      }
      colnames[0] = lappend(colnames[0], makeString(pstrdup(label)));
    }
    if (colvars) {
      let varnode: Var = null;
      varnode = makeVar(rtindex, toInt16(varattno + offset + 1), attr.atttypid, attr.atttypmod, attr.attcollation, sublevels_up >>> 0);
      varnode.varreturningtype = returning_type;
      varnode.location = location;
      colvars[0] = lappend(colvars[0], varnode);
    }
  }
}

/**
 * expandNSItemVars
 *   Produce a list of Vars, and optionally a list of column names,
 *   for the non-dropped columns of the nsitem.
 *
 * The emitted Vars are marked with the given sublevels_up and location.
 *
 * If colnames isn't NULL, a list of String items for the columns is stored
 * there; note that it's just a subset of the RTE's eref list, and hence
 * the list elements mustn't be modified.
 */
export function expandNSItemVars(pstate: ParseState, nsitem: ParseNamespaceItem, sublevels_up: number, location: number, colnames: Arr<List>): List {
  let result: List = null;
  let colindex: number = 0;
  let lc: ListCell = null;
  if (colnames) {
    colnames[0] = null;
  }
  colindex = 0;
  for (let lc__state = { l: nsitem.p_names.colnames, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const colnameval: String = lc.ptr_value;
    const colname: Ptr = colnameval.sval;
    const nscol: ParseNamespaceColumn = ParseNamespaceColumn.at(nsitem.p_nscolumns, colindex);
    if (nscol.p_dontexpand) {
      // skip
    } else if (colname.$m.i8[colname.$o]) {
      let var_: Var = null;
      var_ = makeVar(nscol.p_varno | 0, nscol.p_varattno, nscol.p_vartype, nscol.p_vartypmod, nscol.p_varcollid, sublevels_up >>> 0);
      // makeVar doesn't offer parameters for these, so set by hand:
      var_.varreturningtype = nscol.p_varreturningtype;
      var_.varnosyn = nscol.p_varnosyn;
      var_.varattnosyn = nscol.p_varattnosyn;
      var_.location = location;
      // ... and update varnullingrels
      markNullableIfNeeded(pstate, var_);
      result = lappend(result, var_);
      if (colnames) {
        colnames[0] = lappend(colnames[0], colnameval);
      }
    } else {
      // dropped column, ignore
    }
    colindex++;
  }
  return result;
}

/**
 * expandNSItemAttrs -
 *   Workhorse for "*" expansion: produce a list of targetentries
 *   for the attributes of the nsitem
 *
 * pstate->p_next_resno determines the resnos assigned to the TLEs.
 * The referenced columns are marked as requiring SELECT access, if
 * caller requests that.
 */
export function expandNSItemAttrs(pstate: ParseState, nsitem: ParseNamespaceItem, sublevels_up: number, require_col_privs: boolean, location: number): List {
  const rte: RangeTblEntry = nsitem.p_rte;
  const perminfo: RTEPermissionInfo = nsitem.p_perminfo;
  const names = [null] as Arr<List>;
  let vars_: List = null;
  let name: ListCell = null;
  let var_: ListCell = null;
  let te_list: List = null;
  vars_ = expandNSItemVars(pstate, nsitem, sublevels_up, location, names);
  // Require read access to the table.  This is normally redundant with the
  // markVarForSelectPriv calls below, but not if the table has zero
  // columns.  We need not do anything if the nsitem is for a join: its
  // component tables will have been marked ACL_SELECT when they were added
  // to the rangetable.  (This step changes things only for the target
  // relation of UPDATE/DELETE, which cannot be under a join.)
  if (rte.rtekind === RTE_RELATION) {
    perminfo.requiredPerms = perminfo.requiredPerms | 2n;
  }
  for (let name__state = { l1: names[0], l2: vars_, i: 0 } as ForBothState; (name = name__state.l1 !== null && name__state.i < name__state.l1.length ? ListCell.at(name__state.l1.elements, name__state.i) : null, var_ = name__state.l2 !== null && name__state.i < name__state.l2.length ? ListCell.at(name__state.l2.elements, name__state.i) : null, name !== null && var_ !== null); name__state.i++) {
    const label: Ptr = name.ptr_value.sval;
    const varnode: Var = var_.ptr_value;
    let te: TargetEntry = null;
    te = makeTargetEntry(varnode, toInt16(pstate.p_next_resno++), label, false);
    te_list = lappend(te_list, te);
    if (require_col_privs) {
      // Require read access to each column
      markVarForSelectPriv(pstate, varnode);
    }
  } // lists not the same length?
  return te_list;
}

/**
 * get_rte_attribute_name
 *   Get an attribute name from a RangeTblEntry
 *
 * This is unlike get_attname() because we use aliases if available.
 * In particular, it will work on an RTE for a subselect or join, whereas
 * get_attname() only works on real relations.
 *
 * "*" is returned if the given attnum is InvalidAttrNumber --- this case
 * occurs when a Var represents a whole tuple of a relation.
 *
 * It is caller's responsibility to not call this on a dropped attribute.
 * (You will get some answer for such cases, but it might not be sensible.)
 */
export function get_rte_attribute_name(rte: RangeTblEntry, attnum: AttrNumber): Ptr {
  if (attnum === InvalidAttrNumber) {
    return $("*");
  }
  // If there is a user-written column alias, use it.
  if (rte.alias !== null && attnum > 0 && attnum <= list_length(rte.alias.colnames)) {
    return list_nth(rte.alias.colnames, attnum - 1).sval;
  }
  // If the RTE is a relation, go to the system catalogs not the
  // eref->colnames list.  This is a little slower but it will give the
  // right answer if the column has been renamed since the eref list was
  // built (which can easily happen for rules).
  if (rte.rtekind === RTE_RELATION) {
    return get_attname(rte.relid, attnum, false);
  }
  // Otherwise use the column name from eref.  There should always be one.
  if (attnum > 0 && attnum <= list_length(rte.eref.colnames)) {
    return list_nth(rte.eref.colnames, attnum - 1).sval;
  }
  // else caller gave us a bogus attnum
  throw elog(21, $c, 3408, 'get_rte_attribute_name')("invalid attnum %d for rangetable entry %s", attnum, rte.eref.aliasname);
  return null; // keep compiler quiet
}

/**
 * get_rte_attribute_is_dropped
 *   Check whether attempted attribute ref is to a dropped column
 */
export function get_rte_attribute_is_dropped(rte: RangeTblEntry, attnum: AttrNumber): boolean {
  let result: boolean = false;
  switch (rte.rtekind) {
    case RTE_RELATION:
      {
        // Plain relation RTE --- get the attribute's catalog entry
        let tp: HeapTupleData = null;
        let att_tup: FormData_pg_attribute = null;
        tp = SearchSysCache2(ATTNUM, ObjectIdGetDatum(rte.relid), Int16GetDatum(attnum));
        if (tp === null) { // shouldn't happen
          throw elog(21, $c, 3436, 'get_rte_attribute_is_dropped')("cache lookup failed for attribute %d of relation %u", attnum, rte.relid);
        }
        att_tup = FormData_pg_attribute.of(GETSTRUCT(tp));
        result = att_tup.attisdropped;
        ReleaseSysCache(tp);
      }
      break;
    case RTE_SUBQUERY:
    case RTE_TABLEFUNC:
    case RTE_VALUES:
    case RTE_CTE:
    case RTE_GROUP:
      // Subselect, Table Functions, Values, CTE, GROUP RTEs never have
      // dropped columns
      result = false;
      break;
    case RTE_NAMEDTUPLESTORE:
      {
        // Check dropped-ness by testing for valid coltype
        if (attnum <= 0 || attnum > list_length(rte.coltypes)) {
          throw elog(21, $c, 3460, 'get_rte_attribute_is_dropped')("invalid varattno %d", attnum);
        }
        result = !(list_nth_oid(rte.coltypes, attnum - 1) !== 0);
      }
      break;
    case RTE_JOIN:
      {
        // A join RTE would not have dropped columns when constructed,
        // but one in a stored rule might contain columns that were
        // dropped from the underlying tables, if said columns are
        // nowhere explicitly referenced in the rule.  This will be
        // signaled to us by a null pointer in the joinaliasvars list.
        let aliasvar: Var = null;
        if (attnum <= 0 || attnum > list_length(rte.joinaliasvars)) {
          throw elog(21, $c, 3477, 'get_rte_attribute_is_dropped')("invalid varattno %d", attnum);
        }
        aliasvar = list_nth(rte.joinaliasvars, attnum - 1);
        result = aliasvar === null;
      }
      break;
    case RTE_FUNCTION:
      {
        // Function RTE
        let lc: ListCell = null;
        let atts_done: number = 0;
        // Dropped attributes are only possible with functions that
        // return named composite types.  In such a case we have to
        // look up the result type to see if it currently has this
        // column dropped.  So first, loop over the funcs until we
        // find the one that covers the requested column.
        for (let lc__state = { l: rte.functions, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          const rtfunc: RangeTblFunction = lc.ptr_value;
          if (attnum > atts_done && attnum <= atts_done + rtfunc.funccolcount) {
            let tupdesc: TupleDescData = null;
            // If it has a coldeflist, it returns RECORD
            if (rtfunc.funccolnames !== null) {
              return false; // can't have any dropped columns
            }
            tupdesc = get_expr_result_tupdesc(rtfunc.funcexpr, true);
            if (tupdesc) {
              // Composite data type, e.g. a table's row type
              let att: CompactAttribute = null;
              att = TupleDescCompactAttr(tupdesc, attnum - atts_done - 1);
              return att.attisdropped;
            }
            // Otherwise, it can't have any dropped columns
            return false;
          }
          atts_done += rtfunc.funccolcount;
        }
        // If we get here, must be looking for the ordinality column
        if (rte.funcordinality && attnum === atts_done + 1) {
          return false;
        }
        // this probably can't happen ...
        throw ereport(21, $c, 3533, 'get_rte_attribute_is_dropped')(errcode(50360452), errmsg("column %d of relation \"%s\" does not exist", attnum, rte.eref.aliasname));
        result = false; // keep compiler quiet
      }
      break;
    case RTE_RESULT:
      // this probably can't happen ...
      throw ereport(21, $c, 3543, 'get_rte_attribute_is_dropped')(errcode(50360452), errmsg("column %d of relation \"%s\" does not exist", attnum, rte.eref.aliasname));
      result = false; // keep compiler quiet
      break;
    default:
      throw elog(21, $c, 3551, 'get_rte_attribute_is_dropped')("unrecognized RTE kind: %d", rte.rtekind | 0);
      result = false; // keep compiler quiet
  }
  return result;
}

/**
 * Given a targetlist and a resno, return the matching TargetEntry
 *
 * Returns NULL if resno is not present in list.
 *
 * Note: we need to search, rather than just indexing with list_nth(),
 * because not all tlists are sorted by resno.
 */
export function get_tle_by_resno(tlist: List, resno: AttrNumber): TargetEntry {
  let l: ListCell = null;
  for (let l__state = { l: tlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tle: TargetEntry = l.ptr_value;
    if (tle.resno === resno) {
      return tle;
    }
  }
  return null;
}

/**
 * Given a Query and rangetable index, return relation's RowMarkClause if any
 *
 * Returns NULL if relation is not selected FOR UPDATE/SHARE
 */
export function get_parse_rowmark(qry: Query, rtindex: Index): RowMarkClause {
  let l: ListCell = null;
  for (let l__state = { l: qry.rowMarks, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rc: RowMarkClause = l.ptr_value;
    if (rc.rti === rtindex) {
      return rc;
    }
  }
  return null;
}

/**
 * given relation and att name, return attnum of variable
 *
 * Returns InvalidAttrNumber if the attr doesn't exist (or is dropped).
 *
 * This should only be used if the relation is already
 * table_open()'ed.  Use the cache version get_attnum()
 * for access to non-opened relations.
 */
export function attnameAttNum(rd: RelationData, attname: Ptr, sysColOK: boolean): number {
  let i: number = 0;
  for (i = 0; i < rd.rd_rel.relnatts; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(rd.rd_att, i);
    if (namestrcmp(att.attname, attname) === 0 && !att.attisdropped) {
      return i + 1;
    }
  }
  if (sysColOK) {
    if ((i = specialAttNum(attname)) !== InvalidAttrNumber) {
      return i;
    }
  }
  // on failure
  return InvalidAttrNumber;
}

/**
 * specialAttNum()
 *
 * Check attribute name to see if it is "special", e.g. "xmin".
 * - thomas 2000-02-07
 *
 * Note: this only discovers whether the name could be a system attribute.
 * Caller needs to ensure that it really is an attribute of the rel.
 */
export function specialAttNum(attname: Ptr): number {
  let sysatt: FormData_pg_attribute = null;
  sysatt = SystemAttributeByName(attname);
  if (sysatt !== null) {
    return sysatt.attnum;
  }
  return InvalidAttrNumber;
}

/**
 * given attribute id, return name of that attribute
 *
 * This should only be used if the relation is already
 * table_open()'ed.  Use the cache version get_atttype()
 * for access to non-opened relations.
 */
export function attnumAttName(rd: RelationData, attid: number): NameData {
  if (attid <= 0) {
    let sysatt: FormData_pg_attribute = null;
    sysatt = SystemAttributeDefinition(toInt16(attid));
    return sysatt.attname;
  }
  if (attid > rd.rd_att.natts) {
    throw elog(21, $c, 3672, 'attnumAttName')("invalid attribute number %d", attid);
  }
  return TupleDescAttr(rd.rd_att, attid - 1).attname;
}

/**
 * given attribute id, return type of that attribute
 *
 * This should only be used if the relation is already
 * table_open()'ed.  Use the cache version get_atttype()
 * for access to non-opened relations.
 */
export function attnumTypeId(rd: RelationData, attid: number): Oid {
  if (attid <= 0) {
    let sysatt: FormData_pg_attribute = null;
    sysatt = SystemAttributeDefinition(toInt16(attid));
    return sysatt.atttypid;
  }
  if (attid > rd.rd_att.natts) {
    throw elog(21, $c, 3694, 'attnumTypeId')("invalid attribute number %d", attid);
  }
  return TupleDescAttr(rd.rd_att, attid - 1).atttypid;
}

/**
 * given attribute id, return collation of that attribute
 *
 * This should only be used if the relation is already table_open()'ed.
 */
export function attnumCollationId(rd: RelationData, attid: number): Oid {
  if (attid <= 0) {
    // All system attributes are of noncollatable types.
    return InvalidOid;
  }
  if (attid > rd.rd_att.natts) {
    throw elog(21, $c, 3712, 'attnumCollationId')("invalid attribute number %d", attid);
  }
  return TupleDescAttr(rd.rd_att, attid - 1).attcollation;
}

/**
 * Generate a suitable error about a missing RTE.
 *
 * Since this is a very common type of error, we work rather hard to
 * produce a helpful message.
 */
export function errorMissingRTE(pstate: ParseState, relation: RangeVar): never {
  let rte: RangeTblEntry = null;
  let badAlias: Ptr = null;
  // Check to see if there are any potential matches in the query's
  // rangetable.  (Note: cases involving a bad schema name in the RangeVar
  // will throw error immediately here.  That seems OK.)
  rte = searchRangeTableForRel(pstate, relation);
  // If we found a match that has an alias and the alias is visible in the
  // namespace, then the problem is probably use of the relation's real name
  // instead of its alias, ie "SELECT foo.* FROM foo f". This mistake is
  // common enough to justify a specific hint.
  //
  // If we found a match that doesn't meet those criteria, assume the
  // problem is illegal use of a relation outside its scope, as in the
  // MySQL-ism "SELECT ... FROM a, b LEFT JOIN c ON (a.x = c.y)".
  if (rte !== null && rte.alias !== null && strcmp(rte.eref.aliasname, relation.relname) !== 0) {
    let nsitem: ParseNamespaceItem = null;
    const sublevels_up = [0];
    nsitem = refnameNamespaceItem(pstate, null, rte.eref.aliasname, relation.location, sublevels_up);
    if (nsitem !== null && nsitem.p_rte === rte) {
      badAlias = rte.eref.aliasname;
    }
  }
  // If it looks like the user forgot to use an alias, hint about that
  if (badAlias) {
    throw ereport(21, $c, 3760, 'errorMissingRTE')(errcode(16908420), errmsg("invalid reference to FROM-clause entry for table \"%s\"", relation.relname), errhint("Perhaps you meant to reference the table alias \"%s\".", badAlias), parser_errposition(pstate, relation.location));
  // Hint about case where we found an (inaccessible) exact match
  } else if (rte) {
    throw ereport(21, $c, 3769, 'errorMissingRTE')(errcode(16908420), errmsg("invalid reference to FROM-clause entry for table \"%s\"", relation.relname), errdetail("There is an entry for table \"%s\", but it cannot be referenced from this part of the query.", rte.eref.aliasname), rte_visible_if_lateral(pstate, rte) ? errhint("To reference that table, you must mark this subquery with LATERAL.") : 0, parser_errposition(pstate, relation.location));
  } else {
    // Else, we have nothing to offer but the bald statement of error
    throw ereport(21, $c, 3780, 'errorMissingRTE')(errcode(16908420), errmsg("missing FROM-clause entry for table \"%s\"", relation.relname), parser_errposition(pstate, relation.location));
  }
}

/**
 * Generate a suitable error about a missing column.
 *
 * Since this is a very common type of error, we work rather hard to
 * produce a helpful message.
 */
export function errorMissingColumn(pstate: ParseState, relname: Ptr, colname: Ptr, location: number): never {
  let state_: FuzzyAttrMatchState = null;
  // Search the entire rtable looking for possible matches.  If we find one,
  // emit a hint about it.
  state_ = searchRangeTableForCol(pstate, relname, colname, location);
  // If there are exact match(es), they must be inaccessible for some
  // reason.
  if (state_.rexact1) {
    // We don't try too hard when there's multiple inaccessible exact
    // matches, but at least be sure that we don't misleadingly suggest
    // that there's only one.
    if (state_.rexact2) {
      throw ereport(21, $c, 3817, 'errorMissingColumn')(errcode(50360452), relname ? errmsg("column %s.%s does not exist", relname, colname) : errmsg("column \"%s\" does not exist", colname), errdetail("There are columns named \"%s\", but they are in tables that cannot be referenced from this part of the query.", colname), relname === null ? errhint("Try using a table-qualified name.") : 0, parser_errposition(pstate, location));
    }
    // Single exact match, so try to determine why it's inaccessible.
    throw ereport(21, $c, 3827, 'errorMissingColumn')(errcode(50360452), relname ? errmsg("column %s.%s does not exist", relname, colname) : errmsg("column \"%s\" does not exist", colname), errdetail("There is a column named \"%s\" in table \"%s\", but it cannot be referenced from this part of the query.", colname, state_.rexact1.eref.aliasname), rte_visible_if_lateral(pstate, state_.rexact1) ? errhint("To reference that column, you must mark this subquery with LATERAL.") : relname === null && rte_visible_if_qualified(pstate, state_.rexact1) ? errhint("To reference that column, you must use a table-qualified name.") : 0, parser_errposition(pstate, location));
  }
  if (state_.rsecond === null) {
    // If we found no match at all, we have little to report
    if (state_.rfirst === null) {
      throw ereport(21, $c, 3845, 'errorMissingColumn')(errcode(50360452), relname ? errmsg("column %s.%s does not exist", relname, colname) : errmsg("column \"%s\" does not exist", colname), parser_errposition(pstate, location));
    }
    // Handle case where we have a single alternative spelling to offer
    throw ereport(21, $c, 3852, 'errorMissingColumn')(errcode(50360452), relname ? errmsg("column %s.%s does not exist", relname, colname) : errmsg("column \"%s\" does not exist", colname), errhint("Perhaps you meant to reference the column \"%s.%s\".", state_.rfirst.eref.aliasname, list_nth(state_.rfirst.eref.colnames, state_.first - 1).sval), parser_errposition(pstate, location));
  } else {
    // Handle case where there are two equally useful column hints
    throw ereport(21, $c, 3866, 'errorMissingColumn')(errcode(50360452), relname ? errmsg("column %s.%s does not exist", relname, colname) : errmsg("column \"%s\" does not exist", colname), errhint("Perhaps you meant to reference the column \"%s.%s\" or the column \"%s.%s\".", state_.rfirst.eref.aliasname, list_nth(state_.rfirst.eref.colnames, state_.first - 1).sval, state_.rsecond.eref.aliasname, list_nth(state_.rsecond.eref.colnames, state_.second - 1).sval), parser_errposition(pstate, location));
  }
}

/**
 * Find ParseNamespaceItem for RTE, if it's visible at all.
 * We assume an RTE couldn't appear more than once in the namespace lists.
 */
export function findNSItemForRTE(pstate: ParseState, rte: RangeTblEntry): ParseNamespaceItem {
  while (pstate !== null) {
    let l: ListCell = null;
    for (let l__state = { l: pstate.p_namespace, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const nsitem: ParseNamespaceItem = l.ptr_value;
      if (nsitem.p_rte === rte) {
        return nsitem;
      }
    }
    pstate = pstate.parentParseState;
  }
  return null;
}

/**
 * Would this RTE be visible, if only the user had written LATERAL?
 *
 * This is a helper for deciding whether to issue a HINT about LATERAL.
 * As such, it doesn't need to be 100% accurate; the HINT could be useful
 * even if it's not quite right.  Hence, we don't delve into fine points
 * about whether a found nsitem has the appropriate one of p_rel_visible or
 * p_cols_visible set.
 */
export function rte_visible_if_lateral(pstate: ParseState, rte: RangeTblEntry): boolean {
  let nsitem: ParseNamespaceItem = null;
  // If LATERAL *is* active, we're clearly barking up the wrong tree
  if (pstate.p_lateral_active) {
    return false;
  }
  nsitem = findNSItemForRTE(pstate, rte);
  if (nsitem) {
    // Found it, report whether it's LATERAL-only
    return nsitem.p_lateral_only && nsitem.p_lateral_ok;
  }
  return false;
}

/** Would columns in this RTE be visible if qualified? */
export function rte_visible_if_qualified(pstate: ParseState, rte: RangeTblEntry): boolean {
  const nsitem: ParseNamespaceItem = findNSItemForRTE(pstate, rte);
  if (nsitem) {
    // Found it, report whether it's relation-only
    return nsitem.p_rel_visible && !nsitem.p_cols_visible;
  }
  return false;
}

/**
 * addRTEPermissionInfo
 *   Creates RTEPermissionInfo for a given RTE and adds it into the
 *   provided list.
 *
 * Returns the RTEPermissionInfo and sets rte->perminfoindex.
 */
export function addRTEPermissionInfo(rteperminfos: Arr<List>, rte: RangeTblEntry): RTEPermissionInfo {
  let perminfo: RTEPermissionInfo = null;
  // Nope, so make one and add to the list.
  perminfo = makeNode(RTEPermissionInfo, T_RTEPermissionInfo);
  perminfo.relid = rte.relid;
  perminfo.inh = rte.inh;
  // Other information is set by fetching the node as and where needed.
  rteperminfos[0] = lappend(rteperminfos[0], perminfo);
  // Note its index (1-based!)
  rte.perminfoindex = list_length(rteperminfos[0]) >>> 0;
  return perminfo;
}

/**
 * getRTEPermissionInfo
 *   Find RTEPermissionInfo for a given relation in the provided list.
 *
 * This is a simple list_nth() operation, though it's good to have the
 * function for the various sanity checks.
 */
export function getRTEPermissionInfo(rteperminfos: List, rte: RangeTblEntry): RTEPermissionInfo {
  let perminfo: RTEPermissionInfo = null;
  if (rte.perminfoindex === 0 || rte.perminfoindex > list_length(rteperminfos) >>> 0) {
    throw elog(21, $c, 3991, 'getRTEPermissionInfo')("invalid perminfoindex %u in RTE with relid %u", rte.perminfoindex, rte.relid);
  }
  perminfo = list_nth(rteperminfos, (rte.perminfoindex - 1) >>> 0 | 0);
  if (perminfo.relid !== rte.relid) {
    throw elog(21, $c, 3996, 'getRTEPermissionInfo')("permission info at index %u (with relid=%u) does not match provided RTE (with relid=%u)", rte.perminfoindex, perminfo.relid, rte.relid);
  }
  return perminfo;
}
