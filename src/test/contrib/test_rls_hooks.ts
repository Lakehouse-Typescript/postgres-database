// test_rls_hooks.c
//   Code for testing RLS hooks.
//
// Copyright (c) 2015-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_rls_hooks/test_rls_hooks.c
import { copyObjectImpl } from '../../backend/nodes/copyfuncs.ts';
import { list_make1_impl, list_make2_impl } from '../../backend/nodes/list.ts';
import { makeFuncCall, makeSimpleA_Expr } from '../../backend/nodes/makefuncs.ts';
import { makeString } from '../../backend/nodes/value.ts';
import { transformWhereClause } from '../../backend/parser/parse_clause.ts';
import { assign_expr_collations } from '../../backend/parser/parse_collate.ts';
import { make_parsestate } from '../../backend/parser/parse_node.ts';
import { addNSItemToQuery, addRangeTableEntryForRelation } from '../../backend/parser/parse_relation.ts';
import { set_row_security_policy_hook_permissive, set_row_security_policy_hook_restrictive } from '../../backend/rewrite/rowsecurity.ts';
import { construct_array_builtin } from '../../backend/utils/adt/arrayfuncs.ts';
import { pstrdup } from '../../backend/utils/mmgr/mcxt.ts';
import { OIDOID } from '../../include/catalog/pg_type_d.ts';
import { Pg_magic_struct } from '../../include/fmgr.ts';
import { T_ColumnRef, T_List } from '../../include/nodes/nodes.ts';
import { AEXPR_OP, ColumnRef } from '../../include/nodes/parsenodes.ts';
import { list_make_ptr_cell } from '../../include/nodes/pg_list.inline.ts';
import { COERCE_EXPLICIT_CALL } from '../../include/nodes/primnodes.ts';
import { EXPR_KIND_POLICY } from '../../include/parser/parse_node.ts';
import { RowSecurityPolicy } from '../../include/rewrite/rowsecurity.ts';
import { AccessShareLock } from '../../include/storage/lockdefs.ts';
import { ACL_ID_PUBLIC } from '../../include/utils/acl.ts';
import { $, Datum, charArray, makeNode, struct } from '../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../runtime/datum.ts';
import { strcmp } from '../../runtime/libc.ts';
import type { CmdType, Node } from '../../include/nodes/nodes.ts';
import type { FuncCall } from '../../include/nodes/parsenodes.ts';
import type { List } from '../../include/nodes/pg_list.ts';
import type { Expr } from '../../include/nodes/primnodes.ts';
import type { ParseNamespaceItem, ParseState } from '../../include/parser/parse_node.ts';
import type { RelationData } from '../../include/utils/rel.ts';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

/** Install hooks */
export function _PG_init(): void {
  // Set our hooks
  set_row_security_policy_hook_permissive(test_rls_hooks_permissive);
  set_row_security_policy_hook_restrictive(test_rls_hooks_restrictive);
}

/** Return permissive policies to be added */
export function test_rls_hooks_permissive(cmdtype: CmdType, relation: RelationData): List {
  let policies: List = null;
  const policy: RowSecurityPolicy = new RowSecurityPolicy();
  const role: Datum[] = [0];
  let n: FuncCall = null;
  let e: Node = null;
  let c: ColumnRef = null;
  let qual_pstate: ParseState = null;
  let nsitem: ParseNamespaceItem = null;
  if (strcmp(relation.rd_rel.relname.data, $("rls_test_permissive")) !== 0 && strcmp(relation.rd_rel.relname.data, $("rls_test_both")) !== 0) {
    return null;
  }
  qual_pstate = make_parsestate(null);
  nsitem = addRangeTableEntryForRelation(qual_pstate, relation, AccessShareLock, null, false, false);
  addNSItemToQuery(qual_pstate, nsitem, false, true, true);
  role[0] = ObjectIdGetDatum(ACL_ID_PUBLIC);
  policy.policy_name = pstrdup($("extension policy"));
  policy.polcmd = 42 /* \x2a */;
  policy.roles = construct_array_builtin(role, 1, OIDOID);
  // policy->qual = (Expr *) makeConst(BOOLOID, -1, InvalidOid,
  // sizeof(bool), BoolGetDatum(true), false, true);
  n = makeFuncCall(list_make2_impl(T_List, list_make_ptr_cell(makeString($("pg_catalog"))), list_make_ptr_cell(makeString($("current_user")))), null, COERCE_EXPLICIT_CALL, -1);
  c = makeNode(ColumnRef, T_ColumnRef);
  c.fields = list_make1_impl(T_List, list_make_ptr_cell(makeString($("username"))));
  c.location = 0;
  e = makeSimpleA_Expr(AEXPR_OP, $("="), n as any as Node, c as any as Node, 0) as any as Node;
  policy.qual = transformWhereClause(qual_pstate, copyObjectImpl(e), EXPR_KIND_POLICY, $("POLICY")) as any as Expr;
  // Fix up collation information
  assign_expr_collations(qual_pstate, policy.qual as any as Node);
  policy.with_check_qual = copyObjectImpl(policy.qual);
  policy.hassublinks = false;
  policies = list_make1_impl(T_List, list_make_ptr_cell(policy));
  return policies;
}

/**
 * Return restrictive policies to be added
 *
 * Note that a permissive policy must exist or the default-deny policy
 * will be included and nothing will be visible.  If no filtering should
 * be done except for the restrictive policy, then a single "USING (true)"
 * permissive policy can be used; see the regression tests.
 */
export function test_rls_hooks_restrictive(cmdtype: CmdType, relation: RelationData): List {
  let policies: List = null;
  const policy: RowSecurityPolicy = new RowSecurityPolicy();
  const role: Datum[] = [0];
  let n: FuncCall = null;
  let e: Node = null;
  let c: ColumnRef = null;
  let qual_pstate: ParseState = null;
  let nsitem: ParseNamespaceItem = null;
  if (strcmp(relation.rd_rel.relname.data, $("rls_test_restrictive")) !== 0 && strcmp(relation.rd_rel.relname.data, $("rls_test_both")) !== 0) {
    return null;
  }
  qual_pstate = make_parsestate(null);
  nsitem = addRangeTableEntryForRelation(qual_pstate, relation, AccessShareLock, null, false, false);
  addNSItemToQuery(qual_pstate, nsitem, false, true, true);
  role[0] = ObjectIdGetDatum(ACL_ID_PUBLIC);
  policy.policy_name = pstrdup($("extension policy"));
  policy.polcmd = 42 /* \x2a */;
  policy.roles = construct_array_builtin(role, 1, OIDOID);
  n = makeFuncCall(list_make2_impl(T_List, list_make_ptr_cell(makeString($("pg_catalog"))), list_make_ptr_cell(makeString($("current_user")))), null, COERCE_EXPLICIT_CALL, -1);
  c = makeNode(ColumnRef, T_ColumnRef);
  c.fields = list_make1_impl(T_List, list_make_ptr_cell(makeString($("supervisor"))));
  c.location = 0;
  e = makeSimpleA_Expr(AEXPR_OP, $("="), n as any as Node, c as any as Node, 0) as any as Node;
  policy.qual = transformWhereClause(qual_pstate, copyObjectImpl(e), EXPR_KIND_POLICY, $("POLICY")) as any as Expr;
  // Fix up collation information
  assign_expr_collations(qual_pstate, policy.qual as any as Node);
  policy.with_check_qual = copyObjectImpl(policy.qual);
  policy.hassublinks = false;
  policies = list_make1_impl(T_List, list_make_ptr_cell(policy));
  return policies;
}
