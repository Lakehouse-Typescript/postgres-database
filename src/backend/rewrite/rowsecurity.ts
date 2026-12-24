// rewrite/rowsecurity.c
//   Routines to support policies for row-level security (aka RLS).
//
// Policies in PostgreSQL provide a mechanism to limit what records are
// returned to a user and what records a user is permitted to add to a table.
//
// Policies can be defined for specific roles, specific commands, or provided
// by an extension.  Row security can also be enabled for a table without any
// policies being explicitly defined, in which case a default-deny policy is
// applied.
//
// Any part of the system which is returning records back to the user, or
// which is accepting records from the user to add to a table, needs to
// consider the policies associated with the table (if any).  For normal
// queries, this is handled by calling get_row_security_policies() during
// rewrite, for each RTE in the query.  This returns the expressions defined
// by the table's policies as a list that is prepended to the securityQuals
// list for the RTE.  For queries which modify the table, any WITH CHECK
// clauses from the table's policies are also returned and prepended to the
// list of WithCheckOptions for the Query to check each row that is being
// added to the table.  Other parts of the system (eg: COPY) simply construct
// a normal query and use that, if RLS is to be applied.
//
// The check to see if RLS should be enabled is provided through
// check_enable_rls(), which returns an enum (defined in rowsecurity.h) to
// indicate if RLS should be enabled (RLS_ENABLED), or bypassed (RLS_NONE or
// RLS_NONE_ENV).  RLS_NONE_ENV indicates that RLS should be bypassed
// in the current environment, but that may change if the row_security GUC or
// the current role changes.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
import { table_close, table_open } from '../access/table/table.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { lappend, list_append_unique, list_sort } from '../nodes/list.ts';
import { makeBoolExpr, makeConst } from '../nodes/makefuncs.ts';
import { getRTEPermissionInfo } from '../parser/parse_relation.ts';
import { setRuleCheckAsUser } from './rewriteDefine.ts';
import { ChangeVarNodes } from './rewriteManip.ts';
import { has_privs_of_role } from '../utils/adt/acl.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { check_enable_rls } from '../utils/misc/rls.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { RELKIND_PARTITIONED_TABLE, RELKIND_RELATION } from '../../include/catalog/pg_class_d.ts';
import { BOOLOID } from '../../include/catalog/pg_type_d.ts';
import { CMD_DELETE, CMD_INSERT, CMD_MERGE, CMD_SELECT, CMD_UPDATE, ONCONFLICT_SELECT, ONCONFLICT_UPDATE, T_WithCheckOption } from '../../include/nodes/nodes.ts';
import { ACL_SELECT, ACL_UPDATE, WCO_RLS_CONFLICT_CHECK, WCO_RLS_INSERT_CHECK, WCO_RLS_MERGE_DELETE_CHECK, WCO_RLS_MERGE_UPDATE_CHECK, WCO_RLS_UPDATE_CHECK, WithCheckOption } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { OR_EXPR } from '../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { NoLock } from '../../include/storage/lockdefs.ts';
import { ACL_DELETE_CHR, ACL_ID_PUBLIC, ACL_INSERT_CHR, ACL_SELECT_CHR, ACL_UPDATE_CHR } from '../../include/utils/acl.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { RLS_NONE, RLS_NONE_ENV } from '../../include/utils/rls.ts';
import { Arr, alignDown, arrAt, makeNode, readI32 } from '../../runtime/c.ts';
import { BoolGetDatum } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import type { CmdType, Node } from '../../include/nodes/nodes.ts';
import type { Query, RTEPermissionInfo, RangeTblEntry, WCOKind } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Expr } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RowSecurityPolicy, row_security_policy_hook_type } from '../../include/rewrite/rowsecurity.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'rowsecurity.c';

// hooks to allow extensions to add their own security policies
//
// row_security_policy_hook_permissive can be used to add policies which
// are combined with the other permissive policies, using OR.
//
// row_security_policy_hook_restrictive can be used to add policies which
// are enforced, regardless of other policies (they are combined using AND).
export let row_security_policy_hook_permissive: row_security_policy_hook_type = null;
export function set_row_security_policy_hook_permissive(v: row_security_policy_hook_type): row_security_policy_hook_type { return (row_security_policy_hook_permissive = v); }

export let row_security_policy_hook_restrictive: row_security_policy_hook_type = null;
export function set_row_security_policy_hook_restrictive(v: row_security_policy_hook_type): row_security_policy_hook_type { return (row_security_policy_hook_restrictive = v); }

/**
 * Get any row security quals and WithCheckOption checks that should be
 * applied to the specified RTE.
 *
 * In addition, hasRowSecurity is set to true if row-level security is enabled
 * (even if this RTE doesn't have any row security quals), and hasSubLinks is
 * set to true if any of the quals returned contain sublinks.
 */
export function get_row_security_policies(root: Query, rte: RangeTblEntry, rt_index: number, securityQuals: Arr<List>, withCheckOptions: Arr<List>, hasRowSecurity: Arr<boolean>, hasSubLinks: Arr<boolean>): void {
  let user_id: Oid = 0;
  let rls_status: number = 0;
  let rel: RelationData = null;
  let commandType: CmdType = 0;
  const permissive_policies = [null] as Arr<List>;
  const restrictive_policies = [null] as Arr<List>;
  let perminfo: RTEPermissionInfo = null;
  // Defaults for the return values
  securityQuals[0] = null;
  withCheckOptions[0] = null;
  hasRowSecurity[0] = false;
  hasSubLinks[0] = false;
  // If this is not a normal relation, just return immediately
  if (rte.relkind !== RELKIND_RELATION && rte.relkind !== RELKIND_PARTITIONED_TABLE) {
    return;
  }
  perminfo = getRTEPermissionInfo(root.rteperminfos, rte);
  // Switch to checkAsUser if it's set
  user_id = perminfo.checkAsUser !== 0 ? perminfo.checkAsUser : GetUserId();
  // Determine the state of RLS for this, pass checkAsUser explicitly
  rls_status = check_enable_rls(rte.relid, perminfo.checkAsUser, false);
  // If there is no RLS on this table at all, nothing to do
  if (rls_status === RLS_NONE) {
    return;
  }
  // RLS_NONE_ENV means we are not doing any RLS now, but that may change
  // with changes to the environment, so we mark it as hasRowSecurity to
  // force a re-plan when the environment changes.
  if (rls_status === RLS_NONE_ENV) {
    // Indicate that this query may involve RLS and must therefore be
    // replanned if the environment changes (GUCs, role), but we are not
    // adding anything here.
    hasRowSecurity[0] = true;
    return;
  }
  // RLS is enabled for this relation.
  //
  // Get the security policies that should be applied, based on the command
  // type.  Note that if this isn't the target relation, we actually want
  // the relation's SELECT policies, regardless of the query command type,
  // for example in UPDATE t1 ... FROM t2 we need to apply t1's UPDATE
  // policies and t2's SELECT policies.
  rel = table_open(rte.relid, NoLock);
  commandType = rt_index === root.resultRelation ? root.commandType : CMD_SELECT;
  // In some cases, we need to apply USING policies (which control the
  // visibility of records) associated with multiple command types (see
  // specific cases below).
  //
  // When considering the order in which to apply these USING policies, we
  // prefer to apply higher privileged policies, those which allow the user
  // to lock records (UPDATE and DELETE), first, followed by policies which
  // don't (SELECT).
  //
  // Note that the optimizer is free to push down and reorder quals which
  // use leakproof functions.
  //
  // In all cases, if there are no policy clauses allowing access to rows in
  // the table for the specific type of operation, then a single
  // always-false clause (a default-deny policy) will be added (see
  // add_security_quals).
  // For a SELECT, if UPDATE privileges are required (eg: the user has
  // specified FOR [KEY] UPDATE/SHARE), then add the UPDATE USING quals
  // first.
  //
  // This way, we filter out any records from the SELECT FOR SHARE/UPDATE
  // which the user does not have access to via the UPDATE USING policies,
  // similar to how we require normal UPDATE rights for these queries.
  if (commandType === CMD_SELECT && (perminfo.requiredPerms & 4n) !== 0n) {
    const update_permissive_policies = [null] as Arr<List>;
    const update_restrictive_policies = [null] as Arr<List>;
    get_policies_for_relation(rel, CMD_UPDATE, user_id, update_permissive_policies, update_restrictive_policies);
    add_security_quals(rt_index, update_permissive_policies[0], update_restrictive_policies[0], securityQuals, hasSubLinks);
  }
  // For SELECT, UPDATE and DELETE, add security quals to enforce the USING
  // policies.  These security quals control access to existing table rows.
  // Restrictive policies are combined together using AND, and permissive
  // policies are combined together using OR.
  get_policies_for_relation(rel, commandType, user_id, permissive_policies, restrictive_policies);
  if (commandType === CMD_SELECT || commandType === CMD_UPDATE || commandType === CMD_DELETE) {
    add_security_quals(rt_index, permissive_policies[0], restrictive_policies[0], securityQuals, hasSubLinks);
  }
  // Similar to above, during an UPDATE, DELETE, or MERGE, if SELECT rights
  // are also required (eg: when a RETURNING clause exists, or the user has
  // provided a WHERE clause which involves columns from the relation), we
  // collect up CMD_SELECT policies and add them via add_security_quals
  // first.
  //
  // This way, we filter out any records which are not visible through an
  // ALL or SELECT USING policy.
  if ((commandType === CMD_UPDATE || commandType === CMD_DELETE || commandType === CMD_MERGE) && (perminfo.requiredPerms & 2n) !== 0n) {
    const select_permissive_policies = [null] as Arr<List>;
    const select_restrictive_policies = [null] as Arr<List>;
    get_policies_for_relation(rel, CMD_SELECT, user_id, select_permissive_policies, select_restrictive_policies);
    add_security_quals(rt_index, select_permissive_policies[0], select_restrictive_policies[0], securityQuals, hasSubLinks);
  }
  // For INSERT and UPDATE, add withCheckOptions to verify that any new
  // records added are consistent with the security policies.  This will use
  // each policy's WITH CHECK clause, or its USING clause if no explicit
  // WITH CHECK clause is defined.
  if (commandType === CMD_INSERT || commandType === CMD_UPDATE) {
    // This should be the target relation
    add_with_check_options(rel, rt_index, (commandType === CMD_INSERT ? WCO_RLS_INSERT_CHECK : WCO_RLS_UPDATE_CHECK) >>> 0, permissive_policies[0], restrictive_policies[0], withCheckOptions, hasSubLinks, false);
    // Get and add ALL/SELECT policies, if SELECT rights are required for
    // this relation (eg: when RETURNING is used).  These are added as WCO
    // policies rather than security quals to ensure that an error is
    // raised if a policy is violated; otherwise, we might end up silently
    // dropping rows to be added.
    if (perminfo.requiredPerms & 2n) {
      const select_permissive_policies = [null] as Arr<List>;
      const select_restrictive_policies = [null] as Arr<List>;
      get_policies_for_relation(rel, CMD_SELECT, user_id, select_permissive_policies, select_restrictive_policies);
      add_with_check_options(rel, rt_index, (commandType === CMD_INSERT ? WCO_RLS_INSERT_CHECK : WCO_RLS_UPDATE_CHECK) >>> 0, select_permissive_policies[0], select_restrictive_policies[0], withCheckOptions, hasSubLinks, true);
    }
    // For INSERT ... ON CONFLICT DO SELECT/UPDATE we need additional
    // policy checks for the SELECT/UPDATE which may be applied to the
    // same RTE.
    if (commandType === CMD_INSERT && root.onConflict !== null && (root.onConflict.action === ONCONFLICT_UPDATE || root.onConflict.action === ONCONFLICT_SELECT)) {
      const conflict_permissive_policies = [null] as Arr<List>;
      const conflict_restrictive_policies = [null] as Arr<List>;
      const conflict_select_permissive_policies = [null] as Arr<List>;
      const conflict_select_restrictive_policies = [null] as Arr<List>;
      if (perminfo.requiredPerms & 4n) {
        // Get the policies that apply to the auxiliary UPDATE or
        // SELECT FOR UPDATE/SHARE.
        get_policies_for_relation(rel, CMD_UPDATE, user_id, conflict_permissive_policies, conflict_restrictive_policies);
        // Enforce the USING clauses of the UPDATE policies using WCOs
        // rather than security quals.  This ensures that an error is
        // raised if the conflicting row cannot be updated/locked due
        // to RLS, rather than the change being silently dropped.
        add_with_check_options(rel, rt_index, WCO_RLS_CONFLICT_CHECK, conflict_permissive_policies[0], conflict_restrictive_policies[0], withCheckOptions, hasSubLinks, true);
      }
      // Get and add ALL/SELECT policies, as WCO_RLS_CONFLICT_CHECK WCOs
      // to ensure they are considered when taking the SELECT/UPDATE
      // path of an INSERT .. ON CONFLICT, if SELECT rights are required
      // for this relation, also as WCO policies, again, to avoid
      // silently dropping data.  See above.
      if (perminfo.requiredPerms & 2n) {
        get_policies_for_relation(rel, CMD_SELECT, user_id, conflict_select_permissive_policies, conflict_select_restrictive_policies);
        add_with_check_options(rel, rt_index, WCO_RLS_CONFLICT_CHECK, conflict_select_permissive_policies[0], conflict_select_restrictive_policies[0], withCheckOptions, hasSubLinks, true);
      }
      // For INSERT .. ON CONFLICT DO UPDATE, add additional policies to
      // be checked when the auxiliary UPDATE is executed.
      if (root.onConflict.action === ONCONFLICT_UPDATE) {
        // Enforce the WITH CHECK clauses of the UPDATE policies
        add_with_check_options(rel, rt_index, WCO_RLS_UPDATE_CHECK, conflict_permissive_policies[0], conflict_restrictive_policies[0], withCheckOptions, hasSubLinks, false);
        // Add ALL/SELECT policies as WCO_RLS_UPDATE_CHECK WCOs, to
        // ensure that the final updated row is visible when taking
        // the UPDATE path of an INSERT .. ON CONFLICT, if SELECT
        // rights are required for this relation.
        if (perminfo.requiredPerms & 2n) {
          add_with_check_options(rel, rt_index, WCO_RLS_UPDATE_CHECK, conflict_select_permissive_policies[0], conflict_select_restrictive_policies[0], withCheckOptions, hasSubLinks, true);
        }
      }
    }
  }
  // FOR MERGE, we fetch policies for UPDATE, DELETE and INSERT (and ALL)
  // and set them up so that we can enforce the appropriate policy depending
  // on the final action we take.
  //
  // We already fetched the SELECT policies above, to check existing rows,
  // but we must also check that new rows created by INSERT/UPDATE actions
  // are visible, if SELECT rights are required. For INSERT actions, we only
  // do this if RETURNING is specified, to be consistent with a plain INSERT
  // command, which can only require SELECT rights when RETURNING is used.
  //
  // We don't push the UPDATE/DELETE USING quals to the RTE because we don't
  // really want to apply them while scanning the relation since we don't
  // know whether we will be doing an UPDATE or a DELETE at the end. We
  // apply the respective policy once we decide the final action on the
  // target tuple.
  //
  // XXX We are setting up USING quals as WITH CHECK. If RLS prohibits
  // UPDATE/DELETE on the target row, we shall throw an error instead of
  // silently ignoring the row. This is different than how normal
  // UPDATE/DELETE works and more in line with INSERT ON CONFLICT DO
  // SELECT/UPDATE handling.
  if (commandType === CMD_MERGE) {
    const merge_update_permissive_policies = [null] as Arr<List>;
    const merge_update_restrictive_policies = [null] as Arr<List>;
    const merge_delete_permissive_policies = [null] as Arr<List>;
    const merge_delete_restrictive_policies = [null] as Arr<List>;
    const merge_insert_permissive_policies = [null] as Arr<List>;
    const merge_insert_restrictive_policies = [null] as Arr<List>;
    const merge_select_permissive_policies = [null] as Arr<List>;
    const merge_select_restrictive_policies = [null] as Arr<List>;
    // Fetch the UPDATE policies and set them up to execute on the
    // existing target row before doing UPDATE.
    get_policies_for_relation(rel, CMD_UPDATE, user_id, merge_update_permissive_policies, merge_update_restrictive_policies);
    // WCO_RLS_MERGE_UPDATE_CHECK is used to check UPDATE USING quals on
    // the existing target row.
    add_with_check_options(rel, rt_index, WCO_RLS_MERGE_UPDATE_CHECK, merge_update_permissive_policies[0], merge_update_restrictive_policies[0], withCheckOptions, hasSubLinks, true);
    // Enforce the WITH CHECK clauses of the UPDATE policies
    add_with_check_options(rel, rt_index, WCO_RLS_UPDATE_CHECK, merge_update_permissive_policies[0], merge_update_restrictive_policies[0], withCheckOptions, hasSubLinks, false);
    // Add ALL/SELECT policies as WCO_RLS_UPDATE_CHECK WCOs, to ensure
    // that the updated row is visible when executing an UPDATE action, if
    // SELECT rights are required for this relation.
    if (perminfo.requiredPerms & 2n) {
      get_policies_for_relation(rel, CMD_SELECT, user_id, merge_select_permissive_policies, merge_select_restrictive_policies);
      add_with_check_options(rel, rt_index, WCO_RLS_UPDATE_CHECK, merge_select_permissive_policies[0], merge_select_restrictive_policies[0], withCheckOptions, hasSubLinks, true);
    }
    // Fetch the DELETE policies and set them up to execute on the
    // existing target row before doing DELETE.
    get_policies_for_relation(rel, CMD_DELETE, user_id, merge_delete_permissive_policies, merge_delete_restrictive_policies);
    // WCO_RLS_MERGE_DELETE_CHECK is used to check DELETE USING quals on
    // the existing target row.
    add_with_check_options(rel, rt_index, WCO_RLS_MERGE_DELETE_CHECK, merge_delete_permissive_policies[0], merge_delete_restrictive_policies[0], withCheckOptions, hasSubLinks, true);
    // No special handling is required for INSERT policies. They will be
    // checked and enforced during ExecInsert(). But we must add them to
    // withCheckOptions.
    get_policies_for_relation(rel, CMD_INSERT, user_id, merge_insert_permissive_policies, merge_insert_restrictive_policies);
    add_with_check_options(rel, rt_index, WCO_RLS_INSERT_CHECK, merge_insert_permissive_policies[0], merge_insert_restrictive_policies[0], withCheckOptions, hasSubLinks, false);
    // Add ALL/SELECT policies as WCO_RLS_INSERT_CHECK WCOs, to ensure
    // that the inserted row is visible when executing an INSERT action,
    // if RETURNING is specified and SELECT rights are required for this
    // relation.
    if ((perminfo.requiredPerms & 2n) !== 0n && root.returningList !== null) {
      add_with_check_options(rel, rt_index, WCO_RLS_INSERT_CHECK, merge_select_permissive_policies[0], merge_select_restrictive_policies[0], withCheckOptions, hasSubLinks, true);
    }
  }
  table_close(rel, NoLock);
  // Copy checkAsUser to the row security quals and WithCheckOption checks,
  // in case they contain any subqueries referring to other relations.
  setRuleCheckAsUser(securityQuals[0] as any as Node, perminfo.checkAsUser);
  setRuleCheckAsUser(withCheckOptions[0] as any as Node, perminfo.checkAsUser);
  // Mark this query as having row security, so plancache can invalidate it
  // when necessary (eg: role changes)
  hasRowSecurity[0] = true;
}

/**
 * get_policies_for_relation
 *
 * Returns lists of permissive and restrictive policies to be applied to the
 * specified relation, based on the command type and role.
 *
 * This includes any policies added by extensions.
 */
export function get_policies_for_relation(relation: RelationData, cmd: CmdType, user_id: Oid, permissive_policies: Arr<List>, restrictive_policies: Arr<List>): void {
  let item: ListCell = null;
  permissive_policies[0] = null;
  restrictive_policies[0] = null;
  // First find all internal policies for the relation.
  for (let item__state = { l: relation.rd_rsdesc.policies, i: 0 } as ForEachState; item__state.l !== null && item__state.i < item__state.l.length ? (item = ListCell.at(item__state.l.elements, item__state.i), 1) : (item = null, 0); item__state.i++) {
    let cmd_matches: boolean = false;
    const policy: RowSecurityPolicy = item.ptr_value;
    // Always add ALL policies, if they exist.
    if (policy.polcmd === 42 /* \x2a */) {
      cmd_matches = true;
    } else {
      // Check whether the policy applies to the specified command type
      switch (cmd) {
        case CMD_SELECT:
          if (policy.polcmd === ACL_SELECT_CHR) {
            cmd_matches = true;
          }
          break;
        case CMD_INSERT:
          if (policy.polcmd === ACL_INSERT_CHR) {
            cmd_matches = true;
          }
          break;
        case CMD_UPDATE:
          if (policy.polcmd === ACL_UPDATE_CHR) {
            cmd_matches = true;
          }
          break;
        case CMD_DELETE:
          if (policy.polcmd === ACL_DELETE_CHR) {
            cmd_matches = true;
          }
          break;
        case CMD_MERGE:
          // We do not support a separate policy for MERGE command.
          // Instead it derives from the policies defined for other
          // commands.
          break;
        default:
          throw elog(21, $c, 604, 'get_policies_for_relation')("unrecognized policy command type %d", cmd | 0);
          break;
      }
    }
    // Add this policy to the relevant list of policies if it applies to
    // the specified role.
    if (cmd_matches && check_role_for_policy(policy.roles, user_id)) {
      if (policy.permissive) {
        permissive_policies[0] = lappend(permissive_policies[0], policy);
      } else {
        restrictive_policies[0] = lappend(restrictive_policies[0], policy);
      }
    }
  }
  // We sort restrictive policies by name so that any WCOs they generate are
  // checked in a well-defined order.
  sort_policies_by_name(restrictive_policies[0]);
  // Then add any permissive or restrictive policies defined by extensions.
  // These are simply appended to the lists of internal policies, if they
  // apply to the specified role.
  if (row_security_policy_hook_restrictive) {
    const hook_policies: List = row_security_policy_hook_restrictive(cmd, relation);
    // As with built-in restrictive policies, we sort any hook-provided
    // restrictive policies by name also.  Note that we also intentionally
    // always check all built-in restrictive policies, in name order,
    // before checking restrictive policies added by hooks, in name order.
    sort_policies_by_name(hook_policies);
    for (let item__state = { l: hook_policies, i: 0 } as ForEachState; item__state.l !== null && item__state.i < item__state.l.length ? (item = ListCell.at(item__state.l.elements, item__state.i), 1) : (item = null, 0); item__state.i++) {
      const policy: RowSecurityPolicy = item.ptr_value;
      if (check_role_for_policy(policy.roles, user_id)) {
        restrictive_policies[0] = lappend(restrictive_policies[0], policy);
      }
    }
  }
  if (row_security_policy_hook_permissive) {
    const hook_policies: List = row_security_policy_hook_permissive(cmd, relation);
    for (let item__state = { l: hook_policies, i: 0 } as ForEachState; item__state.l !== null && item__state.i < item__state.l.length ? (item = ListCell.at(item__state.l.elements, item__state.i), 1) : (item = null, 0); item__state.i++) {
      const policy: RowSecurityPolicy = item.ptr_value;
      if (check_role_for_policy(policy.roles, user_id)) {
        permissive_policies[0] = lappend(permissive_policies[0], policy);
      }
    }
  }
}

/**
 * sort_policies_by_name
 *
 * This is only used for restrictive policies, ensuring that any
 * WithCheckOptions they generate are applied in a well-defined order.
 * This is not necessary for permissive policies, since they are all combined
 * together using OR into a single WithCheckOption check.
 */
export function sort_policies_by_name(policies: List): void {
  list_sort(policies, row_security_policy_cmp);
}

/** list_sort comparator to sort RowSecurityPolicy entries by name */
export function row_security_policy_cmp(a: ListCell, b: ListCell): number {
  const pa: RowSecurityPolicy = a.ptr_value;
  const pb: RowSecurityPolicy = b.ptr_value;
  // Guard against NULL policy names from extensions
  if (pa.policy_name === null) {
    return pb.policy_name === null ? 0 : 1;
  }
  if (pb.policy_name === null) {
    return -1;
  }
  return strcmp(pa.policy_name, pb.policy_name);
}

/**
 * add_security_quals
 *
 * Add security quals to enforce the specified RLS policies, restricting
 * access to existing data in a table.  If there are no policies controlling
 * access to the table, then all access is prohibited --- i.e., an implicit
 * default-deny policy is used.
 *
 * New security quals are added to securityQuals, and hasSubLinks is set to
 * true if any of the quals added contain sublink subqueries.
 */
export function add_security_quals(rt_index: number, permissive_policies: List, restrictive_policies: List, securityQuals: Arr<List>, hasSubLinks: Arr<boolean>): void {
  let item: ListCell = null;
  let permissive_quals: List = null;
  let rowsec_expr: Expr = null;
  // First collect up the permissive quals.  If we do not find any
  // permissive policies then no rows are visible (this is handled below).
  for (let item__state = { l: permissive_policies, i: 0 } as ForEachState; item__state.l !== null && item__state.i < item__state.l.length ? (item = ListCell.at(item__state.l.elements, item__state.i), 1) : (item = null, 0); item__state.i++) {
    const policy: RowSecurityPolicy = item.ptr_value;
    if (policy.qual !== null) {
      permissive_quals = lappend(permissive_quals, copyObjectImpl(policy.qual));
      hasSubLinks[0] = (+hasSubLinks[0] | +policy.hassublinks) !== 0;
    }
  }
  // We must have permissive quals, always, or no rows are visible.
  //
  // If we do not, then we simply return a single 'false' qual which results
  // in no rows being visible.
  if (permissive_quals !== null) {
    // We now know that permissive policies exist, so we can now add
    // security quals based on the USING clauses from the restrictive
    // policies.  Since these need to be combined together using AND, we
    // can just add them one at a time.
    for (let item__state = { l: restrictive_policies, i: 0 } as ForEachState; item__state.l !== null && item__state.i < item__state.l.length ? (item = ListCell.at(item__state.l.elements, item__state.i), 1) : (item = null, 0); item__state.i++) {
      const policy: RowSecurityPolicy = item.ptr_value;
      let qual: Expr = null;
      if (policy.qual !== null) {
        qual = copyObjectImpl(policy.qual);
        ChangeVarNodes(qual as any as Node, 1, rt_index, 0);
        securityQuals[0] = list_append_unique(securityQuals[0], qual);
        hasSubLinks[0] = (+hasSubLinks[0] | +policy.hassublinks) !== 0;
      }
    }
    // Then add a single security qual combining together the USING
    // clauses from all the permissive policies using OR.
    if (list_length(permissive_quals) === 1) {
      rowsec_expr = list_nth_cell(permissive_quals, 0).ptr_value;
    } else {
      rowsec_expr = makeBoolExpr(OR_EXPR, permissive_quals, -1);
    }
    ChangeVarNodes(rowsec_expr as any as Node, 1, rt_index, 0);
    securityQuals[0] = list_append_unique(securityQuals[0], rowsec_expr);
  } else {
    // A permissive policy must exist for rows to be visible at all.
    // Therefore, if there were no permissive policies found, return a
    // single always-false clause.
    securityQuals[0] = lappend(securityQuals[0], makeConst(BOOLOID, -1, InvalidOid, 1, BoolGetDatum(false), false, true));
  }
}

/**
 * add_with_check_options
 *
 * Add WithCheckOptions of the specified kind to check that new records
 * added by an INSERT or UPDATE are consistent with the specified RLS
 * policies.  Normally new data must satisfy the WITH CHECK clauses from the
 * policies.  If a policy has no explicit WITH CHECK clause, its USING clause
 * is used instead.  In the special case of a SELECT or UPDATE arising from an
 * INSERT ... ON CONFLICT DO SELECT/UPDATE, existing records are first checked
 * using a WCO_RLS_CONFLICT_CHECK WithCheckOption, which always uses the USING
 * clauses from RLS policies.
 *
 * New WCOs are added to withCheckOptions, and hasSubLinks is set to true if
 * any of the check clauses added contain sublink subqueries.
 */
export function add_with_check_options(rel: RelationData, rt_index: number, kind: WCOKind, permissive_policies: List, restrictive_policies: List, withCheckOptions: Arr<List>, hasSubLinks: Arr<boolean>, force_using: boolean): void {
  let item: ListCell = null;
  let permissive_quals: List = null;
  // First collect up the permissive policy clauses, similar to
  // add_security_quals.
  for (let item__state = { l: permissive_policies, i: 0 } as ForEachState; item__state.l !== null && item__state.i < item__state.l.length ? (item = ListCell.at(item__state.l.elements, item__state.i), 1) : (item = null, 0); item__state.i++) {
    const policy: RowSecurityPolicy = item.ptr_value;
    const qual: Expr = !force_using && policy.with_check_qual !== null ? policy.with_check_qual : policy.qual;
    if (qual !== null) {
      permissive_quals = lappend(permissive_quals, copyObjectImpl(qual));
      hasSubLinks[0] = (+hasSubLinks[0] | +policy.hassublinks) !== 0;
    }
  }
  // There must be at least one permissive qual found or no rows are allowed
  // to be added.  This is the same as in add_security_quals.
  //
  // If there are no permissive_quals then we fall through and return a
  // single 'false' WCO, preventing all new rows.
  if (permissive_quals !== null) {
    // Add a single WithCheckOption for all the permissive policy clauses,
    // combining them together using OR.  This check has no policy name,
    // since if the check fails it means that no policy granted permission
    // to perform the update, rather than any particular policy being
    // violated.
    let wco: WithCheckOption = null;
    wco = makeNode(WithCheckOption, T_WithCheckOption);
    wco.kind = kind;
    wco.relname = pstrdup(rel.rd_rel.relname.data);
    wco.polname = null;
    wco.cascaded = false;
    if (list_length(permissive_quals) === 1) {
      wco.qual = list_nth_cell(permissive_quals, 0).ptr_value;
    } else {
      wco.qual = makeBoolExpr(OR_EXPR, permissive_quals, -1) as any as Node;
    }
    ChangeVarNodes(wco.qual, 1, rt_index, 0);
    withCheckOptions[0] = list_append_unique(withCheckOptions[0], wco);
    // Now add WithCheckOptions for each of the restrictive policy clauses
    // (which will be combined together using AND).  We use a separate
    // WithCheckOption for each restrictive policy to allow the policy
    // name to be included in error reports if the policy is violated.
    for (let item__state = { l: restrictive_policies, i: 0 } as ForEachState; item__state.l !== null && item__state.i < item__state.l.length ? (item = ListCell.at(item__state.l.elements, item__state.i), 1) : (item = null, 0); item__state.i++) {
      const policy: RowSecurityPolicy = item.ptr_value;
      let qual: Expr = !force_using && policy.with_check_qual !== null ? policy.with_check_qual : policy.qual;
      if (qual !== null) {
        qual = copyObjectImpl(qual);
        ChangeVarNodes(qual as any as Node, 1, rt_index, 0);
        wco = makeNode(WithCheckOption, T_WithCheckOption);
        wco.kind = kind;
        wco.relname = pstrdup(rel.rd_rel.relname.data);
        wco.polname = pstrdup(policy.policy_name);
        wco.qual = qual as any as Node;
        wco.cascaded = false;
        withCheckOptions[0] = list_append_unique(withCheckOptions[0], wco);
        hasSubLinks[0] = (+hasSubLinks[0] | +policy.hassublinks) !== 0;
      }
    }
  } else {
    // If there were no policy clauses to check new data, add a single
    // always-false WCO (a default-deny policy).
    let wco: WithCheckOption = null;
    wco = makeNode(WithCheckOption, T_WithCheckOption);
    wco.kind = kind;
    wco.relname = pstrdup(rel.rd_rel.relname.data);
    wco.polname = null;
    wco.qual = makeConst(BOOLOID, -1, InvalidOid, 1, BoolGetDatum(false), false, true) as any as Node;
    wco.cascaded = false;
    withCheckOptions[0] = lappend(withCheckOptions[0], wco);
  }
}

/**
 * check_role_for_policy -
 *  determines if the policy should be applied for the current role
 */
export function check_role_for_policy(policy_roles: ArrayType, user_id: Oid): boolean {
  let i: number = 0;
  const roles: Arr<Oid> = arrAt(policy_roles.$add(policy_roles.dataoffset !== 0 ? policy_roles.dataoffset : alignDown(ArrayType.$size + 8 * policy_roles.ndim + 7, 8)), "u32");
  // Quick fall-thru for policies applied to all roles
  if (roles[0] === ACL_ID_PUBLIC) {
    return true;
  }
  for (i = 0; i < readI32(policy_roles.$add(ArrayType.$size)); i++) {
    if (has_privs_of_role(user_id, roles[i])) {
      return true;
    }
  }
  return false;
}
