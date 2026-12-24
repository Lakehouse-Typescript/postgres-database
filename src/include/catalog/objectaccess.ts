import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

/**
 * Object access hooks are intended to be called just before or just after
 * performing certain actions on a SQL object.  This is intended as
 * infrastructure for security or logging plugins.
 *
 * OAT_POST_CREATE should be invoked just after the object is created.
 * Typically, this is done after inserting the primary catalog records and
 * associated dependencies. The command counter may or may not be incremented
 * at the time the hook is invoked; if not, the extension can use SnapshotSelf
 * to get the new version of the tuple.
 *
 * OAT_DROP should be invoked just before deletion of objects; typically
 * deleteOneObject(). Its arguments are packed within ObjectAccessDrop.
 *
 * OAT_POST_ALTER should be invoked just after the object is altered,
 * but before the command counter is incremented.  An extension using the
 * hook can use a current MVCC snapshot to get the old version of the tuple,
 * and can use SnapshotSelf to get the new version of the tuple.
 *
 * OAT_NAMESPACE_SEARCH should be invoked prior to object name lookup under
 * a particular namespace. This event is equivalent to usage permission
 * on a schema under the default access control mechanism.
 *
 * OAT_FUNCTION_EXECUTE should be invoked prior to function execution.
 * This event is almost equivalent to execute permission on functions,
 * except for the case when execute permission is checked during object
 * creation or altering, because OAT_POST_CREATE or OAT_POST_ALTER are
 * sufficient for extensions to track these kind of checks.
 *
 * OAT_TRUNCATE should be invoked just before truncation of objects. This
 * event is equivalent to truncate permission on a relation under the
 * default access control mechanism.
 *
 * Other types may be added in the future.
 */

export const OAT_POST_CREATE: number = 0;
export const OAT_DROP: number = 1;
export const OAT_POST_ALTER: number = 2;
export const OAT_NAMESPACE_SEARCH: number = 3;
export const OAT_FUNCTION_EXECUTE: number = 4;
export const OAT_TRUNCATE: number = 5;
export type object_access_hook_type = (a0: ObjectAccessType, a1: Oid, a2: Oid, a3: number, a4: any) => void;
export type ObjectAccessType = number;
export type object_access_hook_type_str = (a0: ObjectAccessType, a1: Oid, a2: Ptr, a3: number, a4: any) => void;

/** Arguments of OAT_POST_CREATE event */
export class ObjectAccessPostCreate extends Struct {
  is_internal: boolean = false;
  $copy(s: any): void { this.is_internal = s.is_internal; }
  $clear(): void { this.is_internal = false; }
  static at(p: ObjectAccessPostCreate, i: number): ObjectAccessPostCreate { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1;
  static $layout: Layout = [["is_internal", 0, "bool", 0]];
}

/** Arguments of OAT_DROP event */
export class ObjectAccessDrop extends Struct {
  dropflags: number = 0;
  $copy(s: any): void { this.dropflags = s.dropflags; }
  $clear(): void { this.dropflags = 0; }
  static at(p: ObjectAccessDrop, i: number): ObjectAccessDrop { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["dropflags", 0, "i32", 0]];
}

/** Arguments of OAT_POST_ALTER event */
export class ObjectAccessPostAlter extends Struct {
  auxiliary_id: Oid = 0;
  is_internal: boolean = false;
  $copy(s: any): void { this.auxiliary_id = s.auxiliary_id; this.is_internal = s.is_internal; }
  $clear(): void { this.auxiliary_id = 0; this.is_internal = false; }
  static at(p: ObjectAccessPostAlter, i: number): ObjectAccessPostAlter { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["auxiliary_id", 0, "u32", 0], ["is_internal", 4, "bool", 0]];
}

/** Arguments of OAT_NAMESPACE_SEARCH */
export class ObjectAccessNamespaceSearch extends Struct {
  ereport_on_violation: boolean = false;
  result: boolean = false;
  $copy(s: any): void { this.ereport_on_violation = s.ereport_on_violation; this.result = s.result; }
  $clear(): void { this.ereport_on_violation = false; this.result = false; }
  static at(p: ObjectAccessNamespaceSearch, i: number): ObjectAccessNamespaceSearch { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 2;
  static $layout: Layout = [["ereport_on_violation", 0, "bool", 0], ["result", 1, "bool", 0]];
}
