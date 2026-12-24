import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { AclMode } from '../nodes/parsenodes.ts';
import type { Oid } from '../postgres_ext.ts';

export const ACL_MODECHG_ADD = 1;
export const ACL_MODECHG_DEL = 2;
export const ACL_ID_PUBLIC = 0;
export const ACL_ALL_RIGHTS_COLUMN = 39;
export const ACL_ALL_RIGHTS_RELATION = 16511;
export const ACL_ALL_RIGHTS_SEQUENCE = 262;
export const ACL_ALL_RIGHTS_DATABASE = 3584;
export const ACL_ALL_RIGHTS_FUNCTION = 128;
export const ACL_ALL_RIGHTS_LANGUAGE = 256;
export const ACL_ALL_RIGHTS_LARGEOBJECT = 6;
export const ACL_ALL_RIGHTS_SCHEMA = 768;
export const ACL_ALL_RIGHTS_TABLESPACE = 512;
export const ACL_ALL_RIGHTS_FDW = 256;
export const ACL_ALL_RIGHTS_FOREIGN_SERVER = 256;
export const ACL_ALL_RIGHTS_TYPE = 256;
export const ACL_ALL_RIGHTS_PARAMETER_ACL = 12288;
export const ACLITEM_ALL_PRIV_BITS = 4294967295;
export const ACL_SELECT_CHR = 114;
export const ACL_INSERT_CHR = 97;
export const ACL_UPDATE_CHR = 119;
export const ACL_DELETE_CHR = 100;
export const ACL_TRUNCATE_CHR = 68;
export const ACL_REFERENCES_CHR = 120;
export const ACL_TRIGGER_CHR = 116;
export const ACL_EXECUTE_CHR = 88;
export const ACL_USAGE_CHR = 85;
export const ACL_CREATE_CHR = 67;
export const ACL_CREATE_TEMP_CHR = 84;
export const ACL_CONNECT_CHR = 99;
export const ACL_SET_CHR = 115;
export const ACL_ALTER_SYSTEM_CHR = 65;
export const ACL_MAINTAIN_CHR = 109;
export const ACL_MODECHG_EQL = 3;
export const ACLITEM_ALL_GOPTION_BITS = 18446744069414584320n;

/** result codes for pg_*_aclcheck */

export const ACLCHECK_OK: number = 0;
export const ACLCHECK_NO_PRIV: number = 1;
export const ACLCHECK_NOT_OWNER: number = 2;

/** operation codes for pg_*_aclmask */

export const ACLMASK_ALL: number = 0;
export const ACLMASK_ANY: number = 1;
export type AclResult = number;
export type AclMaskHow = number;

/**
 * AclItem
 *
 * Note: must be same size on all platforms, because the size is hardcoded
 * in the pg_type.h entry for aclitem.
 */
export class AclItem extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** ID that this item grants privs to */
  get ai_grantee(): Oid { return this.$m.getU32(this.$o); }
  set ai_grantee(v: Oid) { this.$m.setU32(this.$o, v); }
  /** grantor of privs */
  get ai_grantor(): Oid { return this.$m.getU32(this.$o + 4); }
  set ai_grantor(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** privilege bits */
  get ai_privs(): AclMode { return this.$m.getU64(this.$o + 8); }
  set ai_privs(v: AclMode) { this.$m.setU64(this.$o + 8, v); }
  static of(p: any): AclItem { return p === null || p.constructor === AclItem ? p : p.$m !== undefined ? new AclItem(p.$m, p.$o) : asView(AclItem, p); }
  static at(p: Ptr, i: number): AclItem { return new AclItem(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): AclItem { return new AclItem(p.$m, p.$o + n); }
  static alloc(n: number = 16): AclItem { const o = reserve(n); return new AclItem(reserved, o); }
  static palloc(n: number = 16): AclItem { const o = allocator.take(allocator.current(), n); return new AclItem(reserved, o); }
  static $size = 16;
}
