// objectaccess.c
//   functions for object_access_hook on various events
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
import { OAT_DROP, OAT_FUNCTION_EXECUTE, OAT_NAMESPACE_SEARCH, OAT_POST_ALTER, OAT_POST_CREATE, OAT_TRUNCATE, ObjectAccessDrop, ObjectAccessNamespaceSearch, ObjectAccessPostAlter, ObjectAccessPostCreate } from '../../include/catalog/objectaccess.ts';
import { RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { Ptr } from '../../runtime/c.ts';
import type { object_access_hook_type, object_access_hook_type_str } from '../../include/catalog/objectaccess.ts';
import type { Oid } from '../../include/postgres_ext.ts';

// Hook on object accesses.  This is intended as infrastructure for security
// and logging plugins.
export let object_access_hook: object_access_hook_type = null;
export function set_object_access_hook(v: object_access_hook_type): object_access_hook_type { return (object_access_hook = v); }

export let object_access_hook_str: object_access_hook_type_str = null;
export function set_object_access_hook_str(v: object_access_hook_type_str): object_access_hook_type_str { return (object_access_hook_str = v); }

/**
 * RunObjectPostCreateHook
 *
 * OAT_POST_CREATE object ID based event hook entrypoint
 */
export function RunObjectPostCreateHook(classId: Oid, objectId: Oid, subId: number, is_internal: boolean): void {
  // caller should check, but just in case...
  const pc_arg = new ObjectAccessPostCreate();
  pc_arg.is_internal = is_internal;
  object_access_hook(OAT_POST_CREATE, classId, objectId, subId, pc_arg);
}

/**
 * RunObjectDropHook
 *
 * OAT_DROP object ID based event hook entrypoint
 */
export function RunObjectDropHook(classId: Oid, objectId: Oid, subId: number, dropflags: number): void {
  // caller should check, but just in case...
  const drop_arg = new ObjectAccessDrop();
  drop_arg.dropflags = dropflags;
  object_access_hook(OAT_DROP, classId, objectId, subId, drop_arg);
}

/**
 * RunObjectTruncateHook
 *
 * OAT_TRUNCATE object ID based event hook entrypoint
 */
export function RunObjectTruncateHook(objectId: Oid): void {
  // caller should check, but just in case...
  object_access_hook(OAT_TRUNCATE, RelationRelationId, objectId, 0, null);
}

/**
 * RunObjectPostAlterHook
 *
 * OAT_POST_ALTER object ID based event hook entrypoint
 */
export function RunObjectPostAlterHook(classId: Oid, objectId: Oid, subId: number, auxiliaryId: Oid, is_internal: boolean): void {
  // caller should check, but just in case...
  const pa_arg = new ObjectAccessPostAlter();
  pa_arg.auxiliary_id = auxiliaryId;
  pa_arg.is_internal = is_internal;
  object_access_hook(OAT_POST_ALTER, classId, objectId, subId, pa_arg);
}

/**
 * RunNamespaceSearchHook
 *
 * OAT_NAMESPACE_SEARCH object ID based event hook entrypoint
 */
export function RunNamespaceSearchHook(objectId: Oid, ereport_on_violation: boolean): boolean {
  // caller should check, but just in case...
  const ns_arg = new ObjectAccessNamespaceSearch();
  ns_arg.ereport_on_violation = ereport_on_violation;
  ns_arg.result = true;
  object_access_hook(OAT_NAMESPACE_SEARCH, NamespaceRelationId, objectId, 0, ns_arg);
  return ns_arg.result;
}

/**
 * RunFunctionExecuteHook
 *
 * OAT_FUNCTION_EXECUTE object ID based event hook entrypoint
 */
export function RunFunctionExecuteHook(objectId: Oid): void {
  // caller should check, but just in case...
  object_access_hook(OAT_FUNCTION_EXECUTE, ProcedureRelationId, objectId, 0, null);
}

// String versions

/**
 * RunObjectPostCreateHookStr
 *
 * OAT_POST_CREATE object name based event hook entrypoint
 */
export function RunObjectPostCreateHookStr(classId: Oid, objectName: Ptr, subId: number, is_internal: boolean): void {
  // caller should check, but just in case...
  const pc_arg = new ObjectAccessPostCreate();
  pc_arg.is_internal = is_internal;
  object_access_hook_str(OAT_POST_CREATE, classId, objectName, subId, pc_arg);
}

/**
 * RunObjectDropHookStr
 *
 * OAT_DROP object name based event hook entrypoint
 */
export function RunObjectDropHookStr(classId: Oid, objectName: Ptr, subId: number, dropflags: number): void {
  // caller should check, but just in case...
  const drop_arg = new ObjectAccessDrop();
  drop_arg.dropflags = dropflags;
  object_access_hook_str(OAT_DROP, classId, objectName, subId, drop_arg);
}

/**
 * RunObjectTruncateHookStr
 *
 * OAT_TRUNCATE object name based event hook entrypoint
 */
export function RunObjectTruncateHookStr(objectName: Ptr): void {
  // caller should check, but just in case...
  object_access_hook_str(OAT_TRUNCATE, RelationRelationId, objectName, 0, null);
}

/**
 * RunObjectPostAlterHookStr
 *
 * OAT_POST_ALTER object name based event hook entrypoint
 */
export function RunObjectPostAlterHookStr(classId: Oid, objectName: Ptr, subId: number, auxiliaryId: Oid, is_internal: boolean): void {
  // caller should check, but just in case...
  const pa_arg = new ObjectAccessPostAlter();
  pa_arg.auxiliary_id = auxiliaryId;
  pa_arg.is_internal = is_internal;
  object_access_hook_str(OAT_POST_ALTER, classId, objectName, subId, pa_arg);
}

/**
 * RunNamespaceSearchHookStr
 *
 * OAT_NAMESPACE_SEARCH object name based event hook entrypoint
 */
export function RunNamespaceSearchHookStr(objectName: Ptr, ereport_on_violation: boolean): boolean {
  // caller should check, but just in case...
  const ns_arg = new ObjectAccessNamespaceSearch();
  ns_arg.ereport_on_violation = ereport_on_violation;
  ns_arg.result = true;
  object_access_hook_str(OAT_NAMESPACE_SEARCH, NamespaceRelationId, objectName, 0, ns_arg);
  return ns_arg.result;
}

/**
 * RunFunctionExecuteHookStr
 *
 * OAT_FUNCTION_EXECUTE object name based event hook entrypoint
 */
export function RunFunctionExecuteHookStr(objectName: Ptr): void {
  // caller should check, but just in case...
  object_access_hook_str(OAT_FUNCTION_EXECUTE, ProcedureRelationId, objectName, 0, null);
}
