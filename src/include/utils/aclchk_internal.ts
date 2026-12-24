import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { AclMode, DropBehavior, ObjectType, RoleSpec } from '../nodes/parsenodes.ts';
import type { List } from '../nodes/pg_list.ts';

/**
 * The information about one Grant/Revoke statement, in internal format: object
 * and grantees names have been turned into Oids, the privilege list is an
 * AclMode bitmask.  If 'privileges' is ACL_NO_RIGHTS (the 0 value) and
 * all_privs is true, 'privileges' will be internally set to the right kind of
 * ACL_ALL_RIGHTS_*, depending on the object type (NB - this will modify the
 * InternalGrant struct!)
 *
 * Note: 'all_privs' and 'privileges' represent object-level privileges only.
 * There might also be column-level privilege specifications, which are
 * represented in col_privs (this is a list of untransformed AccessPriv nodes).
 * Column privileges are only valid for objtype OBJECT_TABLE.
 */
export class InternalGrant extends Struct {
  is_grant: boolean = false;
  objtype: ObjectType = 0;
  objects: List = null;
  all_privs: boolean = false;
  privileges: AclMode = 0n;
  col_privs: List = null;
  grantees: List = null;
  grant_option: boolean = false;
  grantor: RoleSpec = null;
  behavior: DropBehavior = 0;
  $copy(s: any): void { this.is_grant = s.is_grant; this.objtype = s.objtype; this.objects = s.objects; this.all_privs = s.all_privs; this.privileges = s.privileges; this.col_privs = s.col_privs; this.grantees = s.grantees; this.grant_option = s.grant_option; this.grantor = s.grantor; this.behavior = s.behavior; }
  $clear(): void { this.is_grant = false; this.objtype = 0; this.objects = null; this.all_privs = false; this.privileges = 0n; this.col_privs = null; this.grantees = null; this.grant_option = false; this.grantor = null; this.behavior = 0; }
  static at(p: InternalGrant, i: number): InternalGrant { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["is_grant", 0, "bool", 0], ["objtype", 4, "e32", 0], ["objects", 8, "ptr", 0], ["all_privs", 16, "bool", 0], ["privileges", 24, "u64", 0], ["col_privs", 32, "ptr", 0], ["grantees", 40, "ptr", 0], ["grant_option", 48, "bool", 0], ["grantor", 56, "ptr", 0], ["behavior", 64, "e32", 0]];
}
