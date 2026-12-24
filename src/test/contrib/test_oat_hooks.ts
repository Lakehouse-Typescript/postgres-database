// test_oat_hooks.c
//   Code for testing mandatory access control (MAC) using object access hooks.
//
// Copyright (c) 2015-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_oat_hooks/test_oat_hooks.c
import { ParallelWorkerNumber } from '../../backend/access/transam/parallel.ts';
import { object_access_hook, object_access_hook_str, set_object_access_hook, set_object_access_hook_str } from '../../backend/catalog/objectaccess.ts';
import { ExecutorCheckPerms_hook, set_ExecutorCheckPerms_hook } from '../../backend/executor/execMain.ts';
import { GetCommandTagName } from '../../backend/tcop/cmdtag.ts';
import { CreateCommandTag, ProcessUtility_hook, set_ProcessUtility_hook, standard_ProcessUtility } from '../../backend/tcop/utility.ts';
import { errcode, errmsg } from '../../backend/utils/error/elog.ts';
import { GetUserId } from '../../backend/utils/init/miscinit.ts';
import { DefineCustomBoolVariable, MarkGUCPrefixReserved } from '../../backend/utils/misc/guc.ts';
import { superuser_arg } from '../../backend/utils/misc/superuser.ts';
import { pstrdup } from '../../backend/utils/mmgr/mcxt.ts';
import { psprintf } from '../../common/psprintf.ts';
import { PERFORM_DELETION_CONCURRENTLY, PERFORM_DELETION_CONCURRENT_LOCK, PERFORM_DELETION_INTERNAL, PERFORM_DELETION_QUIETLY, PERFORM_DELETION_SKIP_EXTENSIONS, PERFORM_DELETION_SKIP_ORIGINAL } from '../../include/catalog/dependency.ts';
import { OAT_DROP, OAT_FUNCTION_EXECUTE, OAT_NAMESPACE_SEARCH, OAT_POST_ALTER, OAT_POST_CREATE, OAT_TRUNCATE } from '../../include/catalog/objectaccess.ts';
import { Pg_magic_struct } from '../../include/fmgr.ts';
import { ACL_ALTER_SYSTEM, ACL_SET } from '../../include/nodes/parsenodes.ts';
import { GUC_NOT_IN_SAMPLE, PGC_SUSET, PGC_USERSET } from '../../include/utils/guc.ts';
import { $, Ptr, charArray, globalRef, struct } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import type { QueryEnvironment } from '../../backend/utils/misc/queryenvironment.ts';
import type { ObjectAccessDrop, ObjectAccessNamespaceSearch, ObjectAccessPostAlter, ObjectAccessPostCreate, ObjectAccessType, object_access_hook_type, object_access_hook_type_str } from '../../include/catalog/objectaccess.ts';
import type { ExecutorCheckPerms_hook_type } from '../../include/executor/executor.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ParamListInfoData } from '../../include/nodes/params.ts';
import type { List } from '../../include/nodes/pg_list.ts';
import type { PlannedStmt } from '../../include/nodes/plannodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { QueryCompletion } from '../../include/tcop/cmdtag.ts';
import type { DestReceiver } from '../../include/tcop/dest.ts';
import type { ProcessUtilityContext, ProcessUtility_hook_type } from '../../include/tcop/utility.ts';

/** For error reports. */
const $c = 'test_oat_hooks.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

// GUCs controlling which operations to deny
export let REGRESS_deny_set_variable: boolean = false;
export function set_REGRESS_deny_set_variable(v: boolean): boolean { return (REGRESS_deny_set_variable = v); }

export let REGRESS_deny_alter_system: boolean = false;
export function set_REGRESS_deny_alter_system(v: boolean): boolean { return (REGRESS_deny_alter_system = v); }

export let REGRESS_deny_object_access: boolean = false;
export function set_REGRESS_deny_object_access(v: boolean): boolean { return (REGRESS_deny_object_access = v); }

export let REGRESS_deny_exec_perms: boolean = false;
export function set_REGRESS_deny_exec_perms(v: boolean): boolean { return (REGRESS_deny_exec_perms = v); }

export let REGRESS_deny_utility_commands: boolean = false;
export function set_REGRESS_deny_utility_commands(v: boolean): boolean { return (REGRESS_deny_utility_commands = v); }

export let REGRESS_audit: boolean = false;
export function set_REGRESS_audit(v: boolean): boolean { return (REGRESS_audit = v); }

// GUCs for testing privileges on USERSET and SUSET variables,
// with and without privileges granted prior to module load.
export let REGRESS_userset_variable1: boolean = false;
export function set_REGRESS_userset_variable1(v: boolean): boolean { return (REGRESS_userset_variable1 = v); }

export let REGRESS_userset_variable2: boolean = false;
export function set_REGRESS_userset_variable2(v: boolean): boolean { return (REGRESS_userset_variable2 = v); }

export let REGRESS_suset_variable1: boolean = false;
export function set_REGRESS_suset_variable1(v: boolean): boolean { return (REGRESS_suset_variable1 = v); }

export let REGRESS_suset_variable2: boolean = false;
export function set_REGRESS_suset_variable2(v: boolean): boolean { return (REGRESS_suset_variable2 = v); }

// Saved hook values
export let next_object_access_hook: object_access_hook_type = null;
export function set_next_object_access_hook(v: object_access_hook_type): object_access_hook_type { return (next_object_access_hook = v); }

export let next_object_access_hook_str: object_access_hook_type_str = null;
export function set_next_object_access_hook_str(v: object_access_hook_type_str): object_access_hook_type_str { return (next_object_access_hook_str = v); }

export let next_exec_check_perms_hook: ExecutorCheckPerms_hook_type = null;
export function set_next_exec_check_perms_hook(v: ExecutorCheckPerms_hook_type): ExecutorCheckPerms_hook_type { return (next_exec_check_perms_hook = v); }

export let next_ProcessUtility_hook: ProcessUtility_hook_type = null;
export function set_next_ProcessUtility_hook(v: ProcessUtility_hook_type): ProcessUtility_hook_type { return (next_ProcessUtility_hook = v); }

// Test Object Access Type Hook hooks

// Helper functions

/** Module load callback */
export function _PG_init(): void {
  // test_oat_hooks.deny_set_variable = (on|off)
  DefineCustomBoolVariable($("test_oat_hooks.deny_set_variable"), $("Deny non-superuser set permissions"), null, globalRef(() => REGRESS_deny_set_variable, (v) => { REGRESS_deny_set_variable = v; }, "bool"), false, PGC_SUSET, GUC_NOT_IN_SAMPLE, null, null, null);
  // test_oat_hooks.deny_alter_system = (on|off)
  DefineCustomBoolVariable($("test_oat_hooks.deny_alter_system"), $("Deny non-superuser alter system set permissions"), null, globalRef(() => REGRESS_deny_alter_system, (v) => { REGRESS_deny_alter_system = v; }, "bool"), false, PGC_SUSET, GUC_NOT_IN_SAMPLE, null, null, null);
  // test_oat_hooks.deny_object_access = (on|off)
  DefineCustomBoolVariable($("test_oat_hooks.deny_object_access"), $("Deny non-superuser object access permissions"), null, globalRef(() => REGRESS_deny_object_access, (v) => { REGRESS_deny_object_access = v; }, "bool"), false, PGC_SUSET, GUC_NOT_IN_SAMPLE, null, null, null);
  // test_oat_hooks.deny_exec_perms = (on|off)
  DefineCustomBoolVariable($("test_oat_hooks.deny_exec_perms"), $("Deny non-superuser exec permissions"), null, globalRef(() => REGRESS_deny_exec_perms, (v) => { REGRESS_deny_exec_perms = v; }, "bool"), false, PGC_SUSET, GUC_NOT_IN_SAMPLE, null, null, null);
  // test_oat_hooks.deny_utility_commands = (on|off)
  DefineCustomBoolVariable($("test_oat_hooks.deny_utility_commands"), $("Deny non-superuser utility commands"), null, globalRef(() => REGRESS_deny_utility_commands, (v) => { REGRESS_deny_utility_commands = v; }, "bool"), false, PGC_SUSET, GUC_NOT_IN_SAMPLE, null, null, null);
  // test_oat_hooks.audit = (on|off)
  DefineCustomBoolVariable($("test_oat_hooks.audit"), $("Turn on/off debug audit messages"), null, globalRef(() => REGRESS_audit, (v) => { REGRESS_audit = v; }, "bool"), false, PGC_SUSET, GUC_NOT_IN_SAMPLE, null, null, null);
  // test_oat_hooks.user_var{1,2} = (on|off)
  DefineCustomBoolVariable($("test_oat_hooks.user_var1"), $("Dummy parameter settable by public"), null, globalRef(() => REGRESS_userset_variable1, (v) => { REGRESS_userset_variable1 = v; }, "bool"), false, PGC_USERSET, GUC_NOT_IN_SAMPLE, null, null, null);
  DefineCustomBoolVariable($("test_oat_hooks.user_var2"), $("Dummy parameter settable by public"), null, globalRef(() => REGRESS_userset_variable2, (v) => { REGRESS_userset_variable2 = v; }, "bool"), false, PGC_USERSET, GUC_NOT_IN_SAMPLE, null, null, null);
  // test_oat_hooks.super_var{1,2} = (on|off)
  DefineCustomBoolVariable($("test_oat_hooks.super_var1"), $("Dummy parameter settable by superuser"), null, globalRef(() => REGRESS_suset_variable1, (v) => { REGRESS_suset_variable1 = v; }, "bool"), false, PGC_SUSET, GUC_NOT_IN_SAMPLE, null, null, null);
  DefineCustomBoolVariable($("test_oat_hooks.super_var2"), $("Dummy parameter settable by superuser"), null, globalRef(() => REGRESS_suset_variable2, (v) => { REGRESS_suset_variable2 = v; }, "bool"), false, PGC_SUSET, GUC_NOT_IN_SAMPLE, null, null, null);
  MarkGUCPrefixReserved($("test_oat_hooks"));
  // Object access hook
  next_object_access_hook = object_access_hook;
  set_object_access_hook(REGRESS_object_access_hook);
  // Object access hook str
  next_object_access_hook_str = object_access_hook_str;
  set_object_access_hook_str(REGRESS_object_access_hook_str);
  // DML permission check
  next_exec_check_perms_hook = ExecutorCheckPerms_hook;
  set_ExecutorCheckPerms_hook(REGRESS_exec_check_perms);
  // ProcessUtility hook
  next_ProcessUtility_hook = ProcessUtility_hook;
  set_ProcessUtility_hook(REGRESS_utility_command);
}

export function emit_audit_message(type: Ptr, hook: Ptr, action: Ptr, objName: Ptr): void {
  // Ensure that audit messages are not duplicated by only emitting them
  // from a leader process, not a worker process. This makes the test
  // results deterministic even if run with debug_parallel_query = regress.
  if (REGRESS_audit && !(ParallelWorkerNumber >= 0)) {
    const who: Ptr = superuser_arg(GetUserId()) ? $("superuser") : $("non-superuser");
    if (objName) {
      ereport(18, $c, 242, 'emit_audit_message')?.(errcode(2600), errmsg("in %s: %s %s %s [%s]", hook, who, type, action, objName));
    } else {
      ereport(18, $c, 246, 'emit_audit_message')?.(errcode(2600), errmsg("in %s: %s %s %s", hook, who, type, action));
    }
  }
  if (action) {
    pfree(action);
  }
  if (objName) {
    pfree(objName);
  }
}

export function audit_attempt(hook: Ptr, action: Ptr, objName: Ptr): void {
  emit_audit_message($("attempting"), hook, action, objName);
}

export function audit_success(hook: Ptr, action: Ptr, objName: Ptr): void {
  emit_audit_message($("finished"), hook, action, objName);
}

export function audit_failure(hook: Ptr, action: Ptr, objName: Ptr): void {
  emit_audit_message($("denied"), hook, action, objName);
}

export function REGRESS_object_access_hook_str(access: ObjectAccessType, classId: Oid, objName: Ptr, subId: number, arg: any): void {
  audit_attempt($("object_access_hook_str"), accesstype_to_string(access, subId), pstrdup(objName));
  if (next_object_access_hook_str) {
    next_object_access_hook_str(access, classId, objName, subId, arg);
  }
  switch (access) {
    case OAT_POST_ALTER:
      if ((subId & ACL_SET) !== 0 && (subId & ACL_ALTER_SYSTEM) !== 0) {
        if (REGRESS_deny_set_variable && !superuser_arg(GetUserId())) {
          throw ereport(21, $c, 293, 'REGRESS_object_access_hook_str')(errcode(16797828), errmsg("permission denied: all privileges %s", objName));
        }
      } else if (subId & ACL_SET) {
        if (REGRESS_deny_set_variable && !superuser_arg(GetUserId())) {
          throw ereport(21, $c, 300, 'REGRESS_object_access_hook_str')(errcode(16797828), errmsg("permission denied: set %s", objName));
        }
      } else if (subId & ACL_ALTER_SYSTEM) {
        if (REGRESS_deny_alter_system && !superuser_arg(GetUserId())) {
          throw ereport(21, $c, 307, 'REGRESS_object_access_hook_str')(errcode(16797828), errmsg("permission denied: alter system set %s", objName));
        }
      } else {
        throw elog(21, $c, 312, 'REGRESS_object_access_hook_str')("Unknown ParameterAclRelationId subId: %d", subId);
      }
      break;
    default:
      break;
  }
  audit_success($("object_access_hook_str"), accesstype_to_string(access, subId), pstrdup(objName));
}

export function REGRESS_object_access_hook(access: ObjectAccessType, classId: Oid, objectId: Oid, subId: number, arg: any): void {
  audit_attempt($("object access"), accesstype_to_string(access, 0), accesstype_arg_to_string(access, arg));
  if (REGRESS_deny_object_access && !superuser_arg(GetUserId())) {
    throw ereport(21, $c, 331, 'REGRESS_object_access_hook')(errcode(16797828), errmsg("permission denied: %s [%s]", accesstype_to_string(access, 0), accesstype_arg_to_string(access, arg)));
  }
  // Forward to next hook in the chain
  if (next_object_access_hook) {
    next_object_access_hook(access, classId, objectId, subId, arg);
  }
  audit_success($("object access"), accesstype_to_string(access, 0), accesstype_arg_to_string(access, arg));
}

export function REGRESS_exec_check_perms(rangeTabls: List, rteperminfos: List, do_abort: boolean): boolean {
  const am_super: boolean = superuser_arg(GetUserId());
  let allow: boolean = true;
  audit_attempt($("executor check perms"), pstrdup($("execute")), null);
  // Perform our check
  allow = !REGRESS_deny_exec_perms || am_super;
  if (do_abort && !allow) {
    throw ereport(21, $c, 357, 'REGRESS_exec_check_perms')(errcode(16797828), errmsg("permission denied: %s", "execute"));
  }
  // Forward to next hook in the chain
  if (next_exec_check_perms_hook !== null && !next_exec_check_perms_hook(rangeTabls, rteperminfos, do_abort)) {
    allow = false;
  }
  if (allow) {
    audit_success($("executor check perms"), pstrdup($("execute")), null);
  } else {
    audit_failure($("executor check perms"), pstrdup($("execute")), null);
  }
  return allow;
}

export function REGRESS_utility_command(pstmt: PlannedStmt, queryString: Ptr, readOnlyTree: boolean, context: ProcessUtilityContext, params: ParamListInfoData, queryEnv: QueryEnvironment, dest: DestReceiver, qc: QueryCompletion): void {
  const parsetree: Node = pstmt.utilityStmt;
  const action: Ptr = GetCommandTagName(CreateCommandTag(parsetree));
  audit_attempt($("process utility"), pstrdup(action), null);
  // Check permissions
  if (REGRESS_deny_utility_commands && !superuser_arg(GetUserId())) {
    throw ereport(21, $c, 397, 'REGRESS_utility_command')(errcode(16797828), errmsg("permission denied: %s", action));
  }
  // Forward to next hook in the chain
  if (next_ProcessUtility_hook) {
    next_ProcessUtility_hook(pstmt, queryString, readOnlyTree, context, params, queryEnv, dest, qc);
  } else {
    standard_ProcessUtility(pstmt, queryString, readOnlyTree, context, params, queryEnv, dest, qc);
  }
  // We're done
  audit_success($("process utility"), pstrdup(action), null);
}

export function accesstype_to_string(access: ObjectAccessType, subId: number): Ptr {
  let type: Ptr = null;
  switch (access) {
    case OAT_POST_CREATE:
      type = $("create");
      break;
    case OAT_DROP:
      type = $("drop");
      break;
    case OAT_POST_ALTER:
      type = $("alter");
      break;
    case OAT_NAMESPACE_SEARCH:
      type = $("namespace search");
      break;
    case OAT_FUNCTION_EXECUTE:
      type = $("execute");
      break;
    case OAT_TRUNCATE:
      type = $("truncate");
      break;
    default:
      type = $("UNRECOGNIZED ObjectAccessType");
  }
  if ((subId & ACL_SET) !== 0 && (subId & ACL_ALTER_SYSTEM) !== 0) {
    return psprintf("%s (subId=0x%x, all privileges)", type, subId);
  }
  if (subId & ACL_SET) {
    return psprintf("%s (subId=0x%x, set)", type, subId);
  }
  if (subId & ACL_ALTER_SYSTEM) {
    return psprintf("%s (subId=0x%x, alter system)", type, subId);
  }
  return psprintf("%s (subId=0x%x)", type, subId);
}

export function accesstype_arg_to_string(access: ObjectAccessType, arg: any): Ptr {
  if (arg === null) {
    return pstrdup($("extra info null"));
  }
  switch (access) {
    case OAT_POST_CREATE:
      {
        const pc_arg: ObjectAccessPostCreate = arg;
        return pstrdup(pc_arg.is_internal ? $("internal") : $("explicit"));
      }
      break;
    case OAT_DROP:
      {
        const drop_arg: ObjectAccessDrop = arg;
        return psprintf("%s%s%s%s%s%s", drop_arg.dropflags & PERFORM_DELETION_INTERNAL ? $("internal action,") : $(""), drop_arg.dropflags & PERFORM_DELETION_CONCURRENTLY ? $("concurrent drop,") : $(""), drop_arg.dropflags & PERFORM_DELETION_QUIETLY ? $("suppress notices,") : $(""), drop_arg.dropflags & PERFORM_DELETION_SKIP_ORIGINAL ? $("keep original object,") : $(""), drop_arg.dropflags & PERFORM_DELETION_SKIP_EXTENSIONS ? $("keep extensions,") : $(""), drop_arg.dropflags & PERFORM_DELETION_CONCURRENT_LOCK ? $("normal concurrent drop,") : $(""));
      }
      break;
    case OAT_POST_ALTER:
      {
        const pa_arg: ObjectAccessPostAlter = arg;
        return psprintf("%s %s auxiliary object", pa_arg.is_internal ? $("internal") : $("explicit"), pa_arg.auxiliary_id !== 0 ? $("with") : $("without"));
      }
      break;
    case OAT_NAMESPACE_SEARCH:
      {
        const ns_arg: ObjectAccessNamespaceSearch = arg;
        return psprintf("%s, %s", ns_arg.ereport_on_violation ? $("report on violation") : $("no report on violation"), ns_arg.result ? $("allowed") : $("denied"));
      }
      break;
    case OAT_TRUNCATE:
    case OAT_FUNCTION_EXECUTE:
      // hook takes no arg.
      return pstrdup($("unexpected extra info pointer received"));
    default:
      return pstrdup($("cannot parse extra info for unrecognized access type"));
  }
  return pstrdup($("unknown"));
}
