// rewriteDefine.c
//   routines for defining a rewrite rule
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/rewrite/rewriteDefine.c
import { heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { relation_close, relation_open } from '../access/common/relation.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { aclcheck_error, object_ownercheck } from '../catalog/aclchk.ts';
import { GetNewOidWithIndex, IsSystemClass, IsSystemRelation } from '../catalog/catalog.ts';
import { CheckUsageOnTypesInExpr, recordDependencyOnExpr } from '../catalog/dependency.ts';
import { CatalogTupleInsert, CatalogTupleUpdate } from '../catalog/indexing.ts';
import { RangeVarGetRelidExtended } from '../catalog/namespace.ts';
import { RunObjectPostAlterHook, RunObjectPostCreateHook, object_access_hook } from '../catalog/objectaccess.ts';
import { get_relkind_objtype } from '../catalog/objectaddress.ts';
import { errdetail_relkind_not_supported } from '../catalog/pg_class.ts';
import { deleteDependencyRecordsFor, recordDependencyOn } from '../catalog/pg_depend.ts';
import { exprType, exprTypmod, expression_tree_walker_impl, query_tree_walker_impl } from '../nodes/nodeFuncs.ts';
import { nodeToString } from '../nodes/outfuncs.ts';
import { transformRuleStmt } from '../parser/parse_utilcmd.ts';
import { getInsertSelectQuery } from './rewriteManip.ts';
import { IsDefinedRewriteRule, SetRelationRuleStatus } from './rewriteSupport.ts';
import { format_type_be, format_type_with_typemod } from '../utils/adt/format_type.ts';
import { namestrcpy } from '../utils/adt/name.ts';
import { cstring_to_text } from '../utils/adt/varlena.ts';
import { CacheInvalidateRelcache } from '../utils/cache/inval.ts';
import { get_rel_name, get_rel_relkind } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCache2, SearchSysCacheCopy } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { allowSystemTableMods } from '../utils/init/globals.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { NameData } from '../../include/c.ts';
import { DEPENDENCY_AUTO, DEPENDENCY_INTERNAL, DEPENDENCY_NORMAL } from '../../include/catalog/dependency.ts';
import { RVR_MISSING_OK } from '../../include/catalog/namespace.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { RELKIND_MATVIEW, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_VIEW, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { FormData_pg_rewrite } from '../../include/catalog/pg_rewrite.ts';
import { Anum_pg_rewrite_ev_action, Anum_pg_rewrite_ev_class, Anum_pg_rewrite_ev_enabled, Anum_pg_rewrite_ev_qual, Anum_pg_rewrite_ev_type, Anum_pg_rewrite_is_instead, Anum_pg_rewrite_oid, Anum_pg_rewrite_rulename, RewriteOidIndexId, RewriteRelationId } from '../../include/catalog/pg_rewrite_d.ts';
import { RELOID, RULERELNAME } from '../../include/catalog/syscache_ids.ts';
import { CMD_SELECT, T_Query } from '../../include/nodes/nodes.ts';
import { RTE_SUBQUERY } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { PRS2_NEW_VARNO, PRS2_OLD_VARNO } from '../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { RULE_FIRES_ON_ORIGIN } from '../../include/rewrite/rewriteDefine.ts';
import { AccessExclusiveLock, NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_NOT_OWNER } from '../../include/utils/acl.ts';
import { $, Arr, Datum, Ptr, newArray, padArray, scalarBox, toInt8, typed } from '../../runtime/c.ts';
import { BoolGetDatum, CharGetDatum, NameGetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { CmdType, Node } from '../../include/nodes/nodes.ts';
import type { CommonTableExpr, Query, RTEPermissionInfo, RangeTblEntry, RuleStmt } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { RangeVar, TargetEntry } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RewriteRule } from '../../include/rewrite/prs2lock.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'rewriteDefine.c';

/**
 * InsertRule -
 *   takes the arguments and inserts them as a row into the system
 *   relation "pg_rewrite"
 */
export function InsertRule(rulname: Ptr, evtype: number, eventrel_oid: Oid, evinstead: boolean, event_qual: Node, action: List, replace: boolean): Oid {
  const evqual: Ptr = nodeToString(event_qual);
  const actiontree: Ptr = nodeToString(action as any as Node);
  let pg_rewrite_desc: RelationData = null;
  let tup: HeapTupleData = null;
  let oldtup: HeapTupleData = null;
  let rewriteObjectId: Oid = 0;
  let is_update: boolean = false;
  const rname = NameData.alloc();
  // Set up *nulls and *values arrays
  namestrcpy(rname, rulname);
  const values = newArray<Datum>(8, 0);
  values[Anum_pg_rewrite_rulename - 1] = NameGetDatum(rname);
  values[Anum_pg_rewrite_ev_class - 1] = ObjectIdGetDatum(eventrel_oid);
  values[Anum_pg_rewrite_ev_type - 1] = CharGetDatum(toInt8(evtype + 48 /* '0' */));
  values[Anum_pg_rewrite_ev_enabled - 1] = CharGetDatum(RULE_FIRES_ON_ORIGIN);
  values[Anum_pg_rewrite_is_instead - 1] = BoolGetDatum(evinstead);
  values[Anum_pg_rewrite_ev_qual - 1] = cstring_to_text(evqual) ?? 0;
  values[Anum_pg_rewrite_ev_action - 1] = cstring_to_text(actiontree) ?? 0;
  // Ready to store new pg_rewrite tuple
  pg_rewrite_desc = table_open(RewriteRelationId, RowExclusiveLock);
  // Check to see if we are replacing an existing tuple
  oldtup = SearchSysCache2(RULERELNAME, ObjectIdGetDatum(eventrel_oid), rulname ?? 0);
  const nulls = padArray(newArray(8, false), [false]);
  if (oldtup !== null) {
    if (!replace) {
      throw ereport(21, $c, 102, 'InsertRule')(errcode(290948), errmsg("rule \"%s\" for relation \"%s\" already exists", rulname, get_rel_name(eventrel_oid)));
    }
    const replaces = padArray(newArray(8, false), [false]);
    // When replacing, we don't need to replace every attribute
    replaces[Anum_pg_rewrite_ev_type - 1] = true;
    replaces[Anum_pg_rewrite_is_instead - 1] = true;
    replaces[Anum_pg_rewrite_ev_qual - 1] = true;
    replaces[Anum_pg_rewrite_ev_action - 1] = true;
    tup = heap_modify_tuple(oldtup, pg_rewrite_desc.rd_att, values, nulls, replaces);
    CatalogTupleUpdate(pg_rewrite_desc, tup.t_self, tup);
    ReleaseSysCache(oldtup);
    rewriteObjectId = FormData_pg_rewrite.of(GETSTRUCT(tup)).oid;
    is_update = true;
  } else {
    rewriteObjectId = GetNewOidWithIndex(pg_rewrite_desc, RewriteOidIndexId, Anum_pg_rewrite_oid);
    values[Anum_pg_rewrite_oid - 1] = ObjectIdGetDatum(rewriteObjectId);
    tup = heap_form_tuple(pg_rewrite_desc.rd_att, values, nulls);
    CatalogTupleInsert(pg_rewrite_desc, tup);
  }
  heap_freetuple(tup);
  // If replacing, get rid of old dependencies and make new ones
  if (is_update) {
    deleteDependencyRecordsFor(RewriteRelationId, rewriteObjectId, false);
  }
  const myself = new ObjectAddress();
  // Install dependency on rule's relation to ensure it will go away on
  // relation deletion.  If the rule is ON SELECT, make the dependency
  // implicit --- this prevents deleting a view's SELECT rule.  Other kinds
  // of rules can be AUTO.
  myself.classId = RewriteRelationId;
  myself.objectId = rewriteObjectId;
  myself.objectSubId = 0;
  const referenced = new ObjectAddress();
  referenced.classId = RelationRelationId;
  referenced.objectId = eventrel_oid;
  referenced.objectSubId = 0;
  recordDependencyOn(myself, referenced, (evtype === CMD_SELECT ? DEPENDENCY_INTERNAL : DEPENDENCY_AUTO) >>> 0);
  // Also install dependencies on objects referenced in action and qual.
  CheckUsageOnTypesInExpr(action as any as Node, null, GetUserId());
  recordDependencyOnExpr(myself, action as any as Node, null, DEPENDENCY_NORMAL);
  if (event_qual !== null) {
    // Find query containing OLD/NEW rtable entries
    let qry: Query = list_nth_cell(action, 0).ptr_value;
    qry = getInsertSelectQuery(qry, null);
    CheckUsageOnTypesInExpr(event_qual, qry.rtable, GetUserId());
    recordDependencyOnExpr(myself, event_qual, qry.rtable, DEPENDENCY_NORMAL);
  }
  // Post creation hook for new rule
  if (object_access_hook) {
    RunObjectPostCreateHook(2618, rewriteObjectId, 0, false);
  }
  table_close(pg_rewrite_desc, RowExclusiveLock);
  return rewriteObjectId;
}

/**
 * DefineRule
 *   Execute a CREATE RULE command.
 */
export function DefineRule(stmt: RuleStmt, queryString: Ptr): ObjectAddress {
  const actions = [null] as Arr<List>;
  const whereClause = [null] as Arr<Node>;
  let relId: Oid = 0;
  // Parse analysis.
  transformRuleStmt(stmt, queryString, actions, whereClause);
  // Find and lock the relation.  Lock level should match
  // DefineQueryRewrite.
  relId = RangeVarGetRelidExtended(stmt.relation, 8, 0, null, null);
  // ... and execute
  return DefineQueryRewrite(stmt.rulename, relId, whereClause[0], stmt.event, stmt.instead, stmt.replace, actions[0]);
}

/**
 * DefineQueryRewrite
 *   Create a rule
 *
 * This is essentially the same as DefineRule() except that the rule's
 * action and qual have already been passed through parse analysis.
 */
export function DefineQueryRewrite(rulename: Ptr, event_relid: Oid, event_qual: Node, event_type: CmdType, is_instead: boolean, replace: boolean, action: List): ObjectAddress {
  let event_relation: RelationData = null;
  let l: ListCell = null;
  let query: Query = null;
  let ruleId: Oid = InvalidOid;
  // If we are installing an ON SELECT rule, we had better grab
  // AccessExclusiveLock to ensure no SELECTs are currently running on the
  // event relation. For other types of rules, it would be sufficient to
  // grab ShareRowExclusiveLock to lock out insert/update/delete actions and
  // to ensure that we lock out current CREATE RULE statements; but because
  // of race conditions in access to catalog entries, we can't do that yet.
  //
  // Note that this lock level should match the one used in DefineRule.
  event_relation = table_open(event_relid, AccessExclusiveLock);
  // Verify relation is of a type that rules can sensibly be applied to.
  // Internal callers can target materialized views, but transformRuleStmt()
  // blocks them for users.  Don't mention them in the error message.
  if (event_relation.rd_rel.relkind !== RELKIND_RELATION && event_relation.rd_rel.relkind !== RELKIND_MATVIEW && event_relation.rd_rel.relkind !== RELKIND_VIEW && event_relation.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE) {
    throw ereport(21, $c, 261, 'DefineQueryRewrite')(errcode(151027844), errmsg("relation \"%s\" cannot have rules", event_relation.rd_rel.relname.data), errdetail_relkind_not_supported(event_relation.rd_rel.relkind));
  }
  if (!allowSystemTableMods && IsSystemRelation(event_relation)) {
    throw ereport(21, $c, 268, 'DefineQueryRewrite')(errcode(16797828), errmsg("permission denied: \"%s\" is a system catalog", event_relation.rd_rel.relname.data));
  }
  // Check user has permission to apply rules to this relation.
  if (!object_ownercheck(RelationRelationId, event_relid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, get_relkind_objtype(event_relation.rd_rel.relkind), event_relation.rd_rel.relname.data);
  }
  // No rule actions that modify OLD or NEW
  for (let l__state = { l: action, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    query = l.ptr_value;
    if (query.resultRelation === 0) {
      continue;
    }
    // Don't be fooled by INSERT/SELECT
    if (query !== getInsertSelectQuery(query, null)) {
      continue;
    }
    if (query.resultRelation === PRS2_OLD_VARNO) {
      throw ereport(21, $c, 292, 'DefineQueryRewrite')(errcode(1088), errmsg("rule actions on OLD are not implemented"), errhint("Use views or triggers instead."));
    }
    if (query.resultRelation === PRS2_NEW_VARNO) {
      throw ereport(21, $c, 297, 'DefineQueryRewrite')(errcode(1088), errmsg("rule actions on NEW are not implemented"), errhint("Use triggers instead."));
    }
  }
  if (event_type === CMD_SELECT) {
    // Rules ON SELECT are restricted to view definitions
    //
    // So this had better be a view, ...
    if (event_relation.rd_rel.relkind !== RELKIND_VIEW && event_relation.rd_rel.relkind !== RELKIND_MATVIEW) {
      throw ereport(21, $c, 312, 'DefineQueryRewrite')(errcode(151027844), errmsg("relation \"%s\" cannot have ON SELECT rules", event_relation.rd_rel.relname.data), errdetail_relkind_not_supported(event_relation.rd_rel.relkind));
    }
    // ... there cannot be INSTEAD NOTHING, ...
    if (action === null) {
      throw ereport(21, $c, 322, 'DefineQueryRewrite')(errcode(1088), errmsg("INSTEAD NOTHING rules on SELECT are not implemented"), errhint("Use views instead."));
    }
    // ... there cannot be multiple actions, ...
    if (list_length(action) > 1) {
      throw ereport(21, $c, 331, 'DefineQueryRewrite')(errcode(1088), errmsg("multiple actions for rules on SELECT are not implemented"));
    }
    // ... the one action must be a SELECT, ...
    query = list_nth_cell(action, 0).ptr_value;
    if (!is_instead || query.commandType !== CMD_SELECT) {
      throw ereport(21, $c, 341, 'DefineQueryRewrite')(errcode(1088), errmsg("rules on SELECT must have action INSTEAD SELECT"));
    }
    // ... it cannot contain data-modifying WITH ...
    if (query.hasModifyingCTE) {
      throw ereport(21, $c, 349, 'DefineQueryRewrite')(errcode(1088), errmsg("rules on SELECT must not contain data-modifying statements in WITH"));
    }
    // ... there can be no rule qual, ...
    if (event_qual !== null) {
      throw ereport(21, $c, 357, 'DefineQueryRewrite')(errcode(1088), errmsg("event qualifications are not implemented for rules on SELECT"));
    }
    // ... the targetlist of the SELECT action must exactly match the
    // event relation, ...
    checkRuleResultList(query.targetList, event_relation.rd_att, true, event_relation.rd_rel.relkind !== RELKIND_MATVIEW);
    // ... there must not be another ON SELECT rule already ...
    if (!replace && event_relation.rd_rules !== null) {
      let i: number = 0;
      for (i = 0; i < event_relation.rd_rules.numLocks; i++) {
        let rule_: RewriteRule = null;
        rule_ = event_relation.rd_rules.rules[i];
        if (rule_.event === CMD_SELECT) {
          throw ereport(21, $c, 384, 'DefineQueryRewrite')(errcode(325), errmsg("\"%s\" is already a view", event_relation.rd_rel.relname.data));
        }
      }
    }
    // ... and finally the rule must be named _RETURN.
    if (strcmp(rulename, $("_RETURN")) !== 0) {
      throw ereport(21, $c, 395, 'DefineQueryRewrite')(errcode(117833860), errmsg("view rule for \"%s\" must be named \"%s\"", event_relation.rd_rel.relname.data, "_RETURN"));
    }
  } else {
    // For non-SELECT rules, a RETURNING list can appear in at most one of
    // the actions ... and there can't be any RETURNING list at all in a
    // conditional or non-INSTEAD rule.  (Actually, there can be at most
    // one RETURNING list across all rules on the same event, but it seems
    // best to enforce that at rule expansion time.)  If there is a
    // RETURNING list, it must match the event relation.
    let haveReturning: boolean = false;
    for (let l__state = { l: action, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      query = l.ptr_value;
      if (query.returningList === null) {
        continue;
      }
      if (haveReturning) {
        throw ereport(21, $c, 420, 'DefineQueryRewrite')(errcode(1088), errmsg("cannot have multiple RETURNING lists in a rule"));
      }
      haveReturning = true;
      if (event_qual !== null) {
        throw ereport(21, $c, 425, 'DefineQueryRewrite')(errcode(1088), errmsg("RETURNING lists are not supported in conditional rules"));
      }
      if (!is_instead) {
        throw ereport(21, $c, 429, 'DefineQueryRewrite')(errcode(1088), errmsg("RETURNING lists are not supported in non-INSTEAD rules"));
      }
      checkRuleResultList(query.returningList, event_relation.rd_att, false, false);
    }
    // And finally, if it's not an ON SELECT rule then it must *not* be
    // named _RETURN.  This prevents accidentally or maliciously replacing
    // a view's ON SELECT rule with some other kind of rule.
    if (strcmp(rulename, $("_RETURN")) === 0) {
      throw ereport(21, $c, 443, 'DefineQueryRewrite')(errcode(117833860), errmsg("non-view rule for \"%s\" must not be named \"%s\"", event_relation.rd_rel.relname.data, "_RETURN"));
    }
  }
  // This rule is allowed - prepare to install it.
  // discard rule if it's null action and not INSTEAD; it's a no-op
  if (action !== null || is_instead) {
    ruleId = InsertRule(rulename, event_type | 0, event_relid, is_instead, event_qual, action, replace);
    // Set pg_class 'relhasrules' field true for event relation.
    //
    // Important side effect: an SI notice is broadcast to force all
    // backends (including me!) to update relcache entries with the new
    // rule.
    SetRelationRuleStatus(event_relid, true);
  }
  const address = new ObjectAddress();
  address.classId = 2618;
  address.objectId = ruleId;
  address.objectSubId = 0;
  // Close rel, but keep lock till commit...
  table_close(event_relation, NoLock);
  return address;
}

/**
 * checkRuleResultList
 *   Verify that targetList produces output compatible with a tupledesc
 *
 * The targetList might be either a SELECT targetlist, or a RETURNING list;
 * isSelect tells which.  This is used for choosing error messages.
 *
 * A SELECT targetlist may optionally require that column names match.
 */
export function checkRuleResultList(targetList: List, resultDesc: TupleDescData, isSelect: boolean, requireColumnNameMatch: boolean): void {
  let tllist: ListCell = null;
  let i: number = 0;
  // Only a SELECT may require a column name match.
  i = 0;
  for (let tllist__state = { l: targetList, i: 0 } as ForEachState; tllist__state.l !== null && tllist__state.i < tllist__state.l.length ? (tllist = ListCell.at(tllist__state.l.elements, tllist__state.i), 1) : (tllist = null, 0); tllist__state.i++) {
    const tle: TargetEntry = tllist.ptr_value;
    let tletypid: Oid = 0;
    let tletypmod: number = 0;
    let attr: FormData_pg_attribute = null;
    let attname: Ptr = null;
    // resjunk entries may be ignored
    if (tle.resjunk) {
      continue;
    }
    i++;
    if (i > resultDesc.natts) {
      throw ereport(21, $c, 516, 'checkRuleResultList')(errcode(117833860), isSelect ? errmsg("SELECT rule's target list has too many entries") : errmsg("RETURNING list has too many entries"));
    }
    attr = TupleDescAttr(resultDesc, i - 1);
    attname = attr.attname.data;
    // Disallow dropped columns in the relation.  This is not really
    // expected to happen when creating an ON SELECT rule.  It'd be
    // possible if someone tried to convert a relation with dropped
    // columns to a view, but the only case we care about supporting
    // table-to-view conversion for is pg_dump, and pg_dump won't do that.
    //
    // Unfortunately, the situation is also possible when adding a rule
    // with RETURNING to a regular table, and rejecting that case is
    // altogether more annoying.  In principle we could support it by
    // modifying the targetlist to include dummy NULL columns
    // corresponding to the dropped columns in the tupdesc.  However,
    // places like ruleutils.c would have to be fixed to not process such
    // entries, and that would take an uncertain and possibly rather large
    // amount of work.  (Note we could not dodge that by marking the dummy
    // columns resjunk, since it's precisely the non-resjunk tlist columns
    // that are expected to correspond to table columns.)
    if (attr.attisdropped) {
      throw ereport(21, $c, 544, 'checkRuleResultList')(errcode(1088), isSelect ? errmsg("cannot convert relation containing dropped columns to view") : errmsg("cannot create a RETURNING list for a relation containing dropped columns"));
    }
    // Check name match if required; no need for two error texts here
    if (requireColumnNameMatch && strcmp(tle.resname, attname) !== 0) {
      throw ereport(21, $c, 552, 'checkRuleResultList')(errcode(117833860), errmsg("SELECT rule's target entry %d has different column name from column \"%s\"", i, attname), errdetail("SELECT target entry is named \"%s\".", tle.resname));
    }
    // Check type match.
    tletypid = exprType(tle.expr as any as Node);
    if (attr.atttypid !== tletypid) {
      throw ereport(21, $c, 562, 'checkRuleResultList')(errcode(117833860), isSelect ? errmsg("SELECT rule's target entry %d has different type from column \"%s\"", i, attname) : errmsg("RETURNING list's entry %d has different type from column \"%s\"", i, attname), isSelect ? errdetail("SELECT target entry has type %s, but column has type %s.", format_type_be(tletypid), format_type_be(attr.atttypid)) : errdetail("RETURNING list entry has type %s, but column has type %s.", format_type_be(tletypid), format_type_be(attr.atttypid)));
    }
    // Allow typmods to be different only if one of them is -1, ie,
    // "unspecified".  This is necessary for cases like "numeric", where
    // the table will have a filled-in default length but the select
    // rule's expression will probably have typmod = -1.
    tletypmod = exprTypmod(tle.expr as any as Node);
    if (attr.atttypmod !== tletypmod && attr.atttypmod !== -1 && tletypmod !== -1) {
      throw ereport(21, $c, 586, 'checkRuleResultList')(errcode(117833860), isSelect ? errmsg("SELECT rule's target entry %d has different size from column \"%s\"", i, attname) : errmsg("RETURNING list's entry %d has different size from column \"%s\"", i, attname), isSelect ? errdetail("SELECT target entry has type %s, but column has type %s.", format_type_with_typemod(tletypid, tletypmod), format_type_with_typemod(attr.atttypid, attr.atttypmod)) : errdetail("RETURNING list entry has type %s, but column has type %s.", format_type_with_typemod(tletypid, tletypmod), format_type_with_typemod(attr.atttypid, attr.atttypmod)));
    }
  }
  if (i !== resultDesc.natts) {
    throw ereport(21, $c, 605, 'checkRuleResultList')(errcode(117833860), isSelect ? errmsg("SELECT rule's target list has too few entries") : errmsg("RETURNING list has too few entries"));
  }
}

/**
 * setRuleCheckAsUser
 *   Recursively scan a query or expression tree and set the checkAsUser
 *   field to the given userid in all RTEPermissionInfos of the query.
 */
export function setRuleCheckAsUser(node: Node, userid_in: Oid): void {
  const userid = [userid_in];
  setRuleCheckAsUser_walker(node, userid);
}

export function setRuleCheckAsUser_walker(node: Node, context: Arr<Oid>): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Query) {
    setRuleCheckAsUser_Query(node as any as Query, context[0]);
    return false;
  }
  return expression_tree_walker_impl(node, setRuleCheckAsUser_walker as any, typed(context, "u32"));
}

export function setRuleCheckAsUser_Query(qry: Query, userid_in: Oid): void {
  const userid = scalarBox("u32", userid_in);
  let l: ListCell = null;
  // Set in all RTEPermissionInfos for this query.
  for (let l__state = { l: qry.rteperminfos, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const perminfo: RTEPermissionInfo = l.ptr_value;
    perminfo.checkAsUser = userid[0];
  }
  // Now recurse to any subquery RTEs
  for (let l__state = { l: qry.rtable, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rte: RangeTblEntry = l.ptr_value;
    if (rte.rtekind === RTE_SUBQUERY) {
      setRuleCheckAsUser_Query(rte.subquery, userid[0]);
    }
  }
  // Recurse into subquery-in-WITH
  for (let l__state = { l: qry.cteList, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const cte: CommonTableExpr = l.ptr_value;
    setRuleCheckAsUser_Query(cte.ctequery as any as Query, userid[0]);
  }
  // If there are sublinks, search for them and process their RTEs
  if (qry.hasSubLinks) {
    query_tree_walker_impl(qry, setRuleCheckAsUser_walker as any, typed(userid, "u32"), 0x3);
  }
}

/** Change the firing semantics of an existing rule. */
export function EnableDisableRule(rel: RelationData, rulename: Ptr, fires_when: number): void {
  let pg_rewrite_desc: RelationData = null;
  const owningRel: Oid = rel.rd_id;
  let eventRelationOid: Oid = 0;
  let ruletup: HeapTupleData = null;
  let ruleform: FormData_pg_rewrite = null;
  let changed: boolean = false;
  // Find the rule tuple to change.
  pg_rewrite_desc = table_open(RewriteRelationId, RowExclusiveLock);
  ruletup = SearchSysCacheCopy(RULERELNAME, ObjectIdGetDatum(owningRel), rulename ?? 0, 0, 0);
  if (ruletup === null) {
    throw ereport(21, $c, 696, 'EnableDisableRule')(errcode(67137668), errmsg("rule \"%s\" for relation \"%s\" does not exist", rulename, get_rel_name(owningRel)));
  }
  ruleform = FormData_pg_rewrite.of(GETSTRUCT(ruletup));
  // Verify that the user has appropriate permissions.
  eventRelationOid = ruleform.ev_class;
  if (!object_ownercheck(RelationRelationId, eventRelationOid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, get_relkind_objtype(get_rel_relkind(eventRelationOid)), get_rel_name(eventRelationOid));
  }
  // Change ev_enabled if it is different from the desired new state.
  if (ruleform.ev_enabled !== fires_when) {
    ruleform.ev_enabled = fires_when;
    CatalogTupleUpdate(pg_rewrite_desc, ruletup.t_self, ruletup);
    changed = true;
  }
  if (object_access_hook) {
    RunObjectPostAlterHook(2618, ruleform.oid, 0, 0, false);
  }
  heap_freetuple(ruletup);
  table_close(pg_rewrite_desc, RowExclusiveLock);
  // If we changed anything, broadcast a SI inval message to force each
  // backend (including our own!) to rebuild relation's relcache entry.
  // Otherwise they will fail to apply the change promptly.
  if (changed) {
    CacheInvalidateRelcache(rel);
  }
}

/** Perform permissions and integrity checks before acquiring a relation lock. */
export function RangeVarCallbackForRenameRule(rv: RangeVar, relid: Oid, oldrelid: Oid, arg: any): void {
  let tuple: HeapTupleData = null;
  let form: FormData_pg_class = null;
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tuple === null) {
    return; // concurrently dropped
  }
  form = FormData_pg_class.of(GETSTRUCT(tuple));
  // only tables and views can have rules
  if (form.relkind !== RELKIND_RELATION && form.relkind !== RELKIND_VIEW && form.relkind !== RELKIND_PARTITIONED_TABLE) {
    throw ereport(21, $c, 757, 'RangeVarCallbackForRenameRule')(errcode(151027844), errmsg("relation \"%s\" cannot have rules", rv.relname), errdetail_relkind_not_supported(form.relkind));
  }
  if (!allowSystemTableMods && IsSystemClass(relid, form)) {
    throw ereport(21, $c, 763, 'RangeVarCallbackForRenameRule')(errcode(16797828), errmsg("permission denied: \"%s\" is a system catalog", rv.relname));
  }
  // you must own the table to rename one of its rules
  if (!object_ownercheck(RelationRelationId, relid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, get_relkind_objtype(get_rel_relkind(relid)), rv.relname);
  }
  ReleaseSysCache(tuple);
}

/** Rename an existing rewrite rule. */
export function RenameRewriteRule(relation: RangeVar, oldName: Ptr, newName: Ptr): ObjectAddress {
  let relid: Oid = 0;
  let targetrel: RelationData = null;
  let pg_rewrite_desc: RelationData = null;
  let ruletup: HeapTupleData = null;
  let ruleform: FormData_pg_rewrite = null;
  let ruleOid: Oid = 0;
  // Look up name, check permissions, and acquire lock (which we will NOT
  // release until end of transaction).
  relid = RangeVarGetRelidExtended(relation, AccessExclusiveLock, 0, RangeVarCallbackForRenameRule, null);
  // Have lock already, so just need to build relcache entry.
  targetrel = relation_open(relid, NoLock);
  // Prepare to modify pg_rewrite
  pg_rewrite_desc = table_open(RewriteRelationId, RowExclusiveLock);
  // Fetch the rule's entry (it had better exist)
  ruletup = SearchSysCacheCopy(RULERELNAME, ObjectIdGetDatum(relid), oldName ?? 0, 0, 0);
  if (ruletup === null) {
    throw ereport(21, $c, 810, 'RenameRewriteRule')(errcode(67137668), errmsg("rule \"%s\" for relation \"%s\" does not exist", oldName, targetrel.rd_rel.relname.data));
  }
  ruleform = FormData_pg_rewrite.of(GETSTRUCT(ruletup));
  ruleOid = ruleform.oid;
  // rule with the new name should not already exist
  if (IsDefinedRewriteRule(relid, newName)) {
    throw ereport(21, $c, 819, 'RenameRewriteRule')(errcode(290948), errmsg("rule \"%s\" for relation \"%s\" already exists", newName, targetrel.rd_rel.relname.data));
  }
  // We disallow renaming ON SELECT rules, because they should always be
  // named "_RETURN".
  if (ruleform.ev_type === CMD_SELECT + 48 /* '0' */) {
    throw ereport(21, $c, 829, 'RenameRewriteRule')(errcode(117833860), errmsg("renaming an ON SELECT rule is not allowed"));
  }
  // Conversely, if it's not an ON SELECT rule then it must *not* be named
  // _RETURN.
  if (strcmp(newName, $("_RETURN")) === 0) {
    throw ereport(21, $c, 838, 'RenameRewriteRule')(errcode(117833860), errmsg("non-view rule for \"%s\" must not be named \"%s\"", targetrel.rd_rel.relname.data, "_RETURN"));
  }
  // OK, do the update
  namestrcpy(ruleform.rulename, newName);
  CatalogTupleUpdate(pg_rewrite_desc, ruletup.t_self, ruletup);
  if (object_access_hook) {
    RunObjectPostAlterHook(2618, ruleOid, 0, 0, false);
  }
  heap_freetuple(ruletup);
  table_close(pg_rewrite_desc, RowExclusiveLock);
  // Invalidate relation's relcache entry so that other backends (and this
  // one too!) are sent SI message to make them rebuild relcache entries.
  // (Ideally this should happen automatically...)
  CacheInvalidateRelcache(targetrel);
  const address = new ObjectAddress();
  address.classId = 2618;
  address.objectId = ruleOid;
  address.objectSubId = 0;
  // Close rel, but keep exclusive lock!
  relation_close(targetrel, NoLock);
  return address;
}
