// lockcmds.c
//   LOCK command support code
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/lockcmds.c
import { table_close, table_open } from '../access/table/table.ts';
import { MyXactFlags, set_MyXactFlags } from '../access/transam/xact.ts';
import { aclcheck_error, pg_class_aclcheck } from '../catalog/aclchk.ts';
import { RangeVarGetRelidExtended } from '../catalog/namespace.ts';
import { get_relkind_objtype } from '../catalog/objectaddress.ts';
import { errdetail_relkind_not_supported } from '../catalog/pg_class.ts';
import { find_all_inheritors } from '../catalog/pg_inherits.ts';
import { lappend_oid, list_delete_last, list_member_oid } from '../nodes/list.ts';
import { expression_tree_walker_impl, query_tree_walker_impl } from '../nodes/nodeFuncs.ts';
import { get_view_query } from '../rewrite/rewriteHandler.ts';
import { ConditionalLockRelationOid, LockRelationOid, UnlockRelationOid } from '../storage/lmgr/lmgr.ts';
import { get_rel_name, get_rel_persistence, get_rel_relkind } from '../utils/cache/lsyscache.ts';
import { SearchSysCacheExists } from '../utils/cache/syscache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { XACT_FLAGS_ACCESSEDTEMPNAMESPACE } from '../../include/access/xact.ts';
import { RVR_NOWAIT } from '../../include/catalog/namespace.ts';
import { RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_VIEW, RELPERSISTENCE_TEMP } from '../../include/catalog/pg_class_d.ts';
import { RELOID } from '../../include/catalog/syscache_ids.ts';
import { T_Query } from '../../include/nodes/nodes.ts';
import { ACL_DELETE, ACL_INSERT, ACL_MAINTAIN, ACL_SELECT, ACL_TRUNCATE, ACL_UPDATE } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { AccessShareLock, NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_OK } from '../../include/utils/acl.ts';
import { ViewOptions } from '../../include/utils/rel.ts';
import { Layout, Ptr, Struct, asArr, elemAt, typed } from '../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { AclMode, LockStmt, Query, RangeTblEntry } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { RangeVar } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { LOCKMODE } from '../../include/storage/lockdefs.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export class LockViewRecurse_context extends Struct {
  /** lock mode to use */
  lockmode: LOCKMODE = 0;
  /** no wait mode */
  nowait: boolean = false;
  /** user for checking the privilege */
  check_as_user: Oid = 0;
  /** OID of the view to be locked */
  viewoid: Oid = 0;
  /** OIDs of ancestor views */
  ancestor_views: List = null;
  $copy(s: any): void { this.lockmode = s.lockmode; this.nowait = s.nowait; this.check_as_user = s.check_as_user; this.viewoid = s.viewoid; this.ancestor_views = s.ancestor_views; }
  $clear(): void { this.lockmode = 0; this.nowait = false; this.check_as_user = 0; this.viewoid = 0; this.ancestor_views = null; }
  static at(p: LockViewRecurse_context, i: number): LockViewRecurse_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["lockmode", 0, "i32", 0], ["nowait", 4, "bool", 0], ["check_as_user", 8, "u32", 0], ["viewoid", 12, "u32", 0], ["ancestor_views", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'lockcmds.c';

/** LOCK TABLE */
export function LockTableCommand(lockstmt: LockStmt): void {
  let p: ListCell = null;
  // Iterate over the list and process the named relations one at a time
  for (let p__state = { l: lockstmt.relations, i: 0 } as ForEachState; p__state.l !== null && p__state.i < p__state.l.length ? (p = ListCell.at(p__state.l.elements, p__state.i), 1) : (p = null, 0); p__state.i++) {
    const rv: RangeVar = p.ptr_value;
    const recurse: boolean = rv.inh;
    let reloid: Oid = 0;
    reloid = RangeVarGetRelidExtended(rv, lockstmt.mode, (lockstmt.nowait ? RVR_NOWAIT : 0) >>> 0, RangeVarCallbackForLockTable, typed(lockstmt.mode$, "i32"));
    if (get_rel_relkind(reloid) === RELKIND_VIEW) {
      LockViewRecurse(reloid, lockstmt.mode, lockstmt.nowait, null);
    } else if (recurse) {
      LockTableRecurse(reloid, lockstmt.mode, lockstmt.nowait);
    }
  }
}

/**
 * Before acquiring a table lock on the named table, check whether we have
 * permission to do so.
 */
export function RangeVarCallbackForLockTable(rv: RangeVar, relid: Oid, oldrelid: Oid, arg: any): void {
  const lockmode: LOCKMODE = asArr(arg, "i32")[0];
  let relkind: number = 0;
  let relpersistence: number = 0;
  let aclresult: AclResult = 0;
  if (relid === 0) {
    return; // doesn't exist, so no permissions check
  }
  relkind = get_rel_relkind(relid);
  if (relkind === 0) {
    return;
  }
  // woops, concurrently dropped; no permissions
  // check
  // Currently, we only allow plain tables or views to be locked
  if (relkind !== RELKIND_RELATION && relkind !== RELKIND_PARTITIONED_TABLE && relkind !== RELKIND_VIEW) {
    throw ereport(21, $c, 89, 'RangeVarCallbackForLockTable')(errcode(151027844), errmsg("cannot lock relation \"%s\"", rv.relname), errdetail_relkind_not_supported(relkind));
  }
  // Make note if a temporary relation has been accessed in this
  // transaction.
  relpersistence = get_rel_persistence(relid);
  if (relpersistence === RELPERSISTENCE_TEMP) {
    set_MyXactFlags((MyXactFlags >>> 0 | XACT_FLAGS_ACCESSEDTEMPNAMESPACE) >>> 0 | 0);
  }
  // Check permissions.
  aclresult = LockTableAclCheck(relid, lockmode, GetUserId());
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, get_relkind_objtype(get_rel_relkind(relid)), rv.relname);
  }
}

/**
 * Apply LOCK TABLE recursively over an inheritance tree
 *
 * This doesn't check permission to perform LOCK TABLE on the child tables,
 * because getting here means that the user has permission to lock the
 * parent which is enough.
 */
export function LockTableRecurse(reloid: Oid, lockmode: LOCKMODE, nowait: boolean): void {
  let children: List = null;
  let lc: ListCell = null;
  children = find_all_inheritors(reloid, NoLock, null);
  for (let lc__state = { l: children, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const childreloid: Oid = lc.oid_value;
    // Parent already locked.
    if (childreloid === reloid) {
      continue;
    }
    if (!nowait) {
      LockRelationOid(childreloid, lockmode);
    } else if (!ConditionalLockRelationOid(childreloid, lockmode)) {
      // try to throw error by name; relation could be deleted...
      const relname: Ptr = get_rel_name(childreloid);
      if (relname === null) {
        continue;
      }
      // child concurrently dropped, just skip it
      throw ereport(21, $c, 141, 'LockTableRecurse')(errcode(50463045), errmsg("could not obtain lock on relation \"%s\"", relname));
    }
    // Even if we got the lock, child might have been concurrently
    // dropped. If so, we can skip it.
    if (!SearchSysCacheExists(RELOID, ObjectIdGetDatum(childreloid), 0, 0, 0)) {
      // Release useless lock
      UnlockRelationOid(childreloid, lockmode);
      continue;
    }
  }
}

// Apply LOCK TABLE recursively over a view
//
// All tables and views appearing in the view definition query are locked
// recursively with the same lock mode.

// lock mode to use

// no wait mode

// user for checking the privilege

// OID of the view to be locked

/** OIDs of ancestor views */
export function LockViewRecurse_walker(node: Node, context: LockViewRecurse_context): boolean {
  if (node === null) {
    return false;
  }
  if (node.type === T_Query) {
    const query: Query = node as any as Query;
    let rtable: ListCell = null;
    for (let rtable__state = { l: query.rtable, i: 0 } as ForEachState; rtable__state.l !== null && rtable__state.i < rtable__state.l.length ? (rtable = ListCell.at(rtable__state.l.elements, rtable__state.i), 1) : (rtable = null, 0); rtable__state.i++) {
      const rte: RangeTblEntry = rtable.ptr_value;
      let aclresult: AclResult = 0;
      const relid: Oid = rte.relid;
      const relkind: number = rte.relkind;
      const relname: Ptr = get_rel_name(relid);
      // Currently, we only allow plain tables or views to be locked.
      if (relkind !== RELKIND_RELATION && relkind !== RELKIND_PARTITIONED_TABLE && relkind !== RELKIND_VIEW) {
        continue;
      }
      // We might be dealing with a self-referential view.  If so, we
      // can just stop recursing, since we already locked it.
      if (list_member_oid(context.ancestor_views, relid)) {
        continue;
      }
      // Check permissions as the specified user.  This will either be
      // the view owner or the current user.
      aclresult = LockTableAclCheck(relid, context.lockmode, context.check_as_user);
      if (aclresult !== ACLCHECK_OK) {
        aclcheck_error(aclresult, get_relkind_objtype(relkind), relname);
      }
      // We have enough rights to lock the relation; do so.
      if (!context.nowait) {
        LockRelationOid(relid, context.lockmode);
      } else if (!ConditionalLockRelationOid(relid, context.lockmode)) {
        throw ereport(21, $c, 221, 'LockViewRecurse_walker')(errcode(50463045), errmsg("could not obtain lock on relation \"%s\"", relname));
      }
      if (relkind === RELKIND_VIEW) {
        LockViewRecurse(relid, context.lockmode, context.nowait, context.ancestor_views);
      } else if (rte.inh) {
        LockTableRecurse(relid, context.lockmode, context.nowait);
      }
    }
    return query_tree_walker_impl(query, LockViewRecurse_walker as any, context, 0x4);
  }
  return expression_tree_walker_impl(node, LockViewRecurse_walker as any, context);
}

export function LockViewRecurse(reloid: Oid, lockmode: LOCKMODE, nowait: boolean, ancestor_views: List): void {
  let view: RelationData = null;
  let viewquery: Query = null;
  // caller has already locked the view
  view = table_open(reloid, NoLock);
  viewquery = get_view_query(view);
  const context = new LockViewRecurse_context();
  // If the view has the security_invoker property set, check permissions as
  // the current user.  Otherwise, check permissions as the view owner.
  context.lockmode = lockmode;
  context.nowait = nowait;
  if (view.rd_options ? +ViewOptions.of(view.rd_options).security_invoker : 0) {
    context.check_as_user = GetUserId();
  } else {
    context.check_as_user = view.rd_rel.relowner;
  }
  context.viewoid = reloid;
  context.ancestor_views = lappend_oid(ancestor_views, reloid);
  LockViewRecurse_walker(viewquery as any as Node, context);
  context.ancestor_views = list_delete_last(context.ancestor_views);
  table_close(view, NoLock);
}

/** Check whether the current user is permitted to lock this relation. */
export function LockTableAclCheck(reloid: Oid, lockmode: LOCKMODE, userid: Oid): AclResult {
  let aclresult: AclResult = 0;
  let aclmask: AclMode = 0n;
  // any of these privileges permit any lock mode
  aclmask = 16412n;
  // SELECT privileges also permit ACCESS SHARE and below
  if (lockmode <= AccessShareLock) {
    aclmask = aclmask | 2n;
  }
  // INSERT privileges also permit ROW EXCLUSIVE and below
  if (lockmode <= RowExclusiveLock) {
    aclmask = aclmask | 1n;
  }
  aclresult = pg_class_aclcheck(reloid, userid, aclmask);
  return aclresult;
}
