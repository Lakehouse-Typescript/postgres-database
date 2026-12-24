import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { List } from '../nodes/pg_list.ts';
import type { Oid } from '../postgres_ext.ts';

export const FDW_MISSING_OK = 1;
export const FSV_MISSING_OK = 1;

export class ForeignDataWrapper extends Struct {
  /** FDW Oid */
  fdwid: Oid = 0;
  /** FDW owner user Oid */
  owner: Oid = 0;
  /** Name of the FDW */
  fdwname: Ptr = null;
  /** Oid of handler function, or 0 */
  fdwhandler: Oid = 0;
  /** Oid of validator function, or 0 */
  fdwvalidator: Oid = 0;
  /** Oid of connection string function, or 0 */
  fdwconnection: Oid = 0;
  /** fdwoptions as DefElem list */
  options: List = null;
  $copy(s: any): void { this.fdwid = s.fdwid; this.owner = s.owner; this.fdwname = s.fdwname; this.fdwhandler = s.fdwhandler; this.fdwvalidator = s.fdwvalidator; this.fdwconnection = s.fdwconnection; this.options = s.options; }
  $clear(): void { this.fdwid = 0; this.owner = 0; this.fdwname = null; this.fdwhandler = 0; this.fdwvalidator = 0; this.fdwconnection = 0; this.options = null; }
  static at(p: ForeignDataWrapper, i: number): ForeignDataWrapper { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["fdwid", 0, "u32", 0], ["owner", 4, "u32", 0], ["fdwname", 8, "ptr", 0], ["fdwhandler", 16, "u32", 0], ["fdwvalidator", 20, "u32", 0], ["fdwconnection", 24, "u32", 0], ["options", 32, "ptr", 0]];
}

export class ForeignServer extends Struct {
  /** server Oid */
  serverid: Oid = 0;
  /** foreign-data wrapper */
  fdwid: Oid = 0;
  /** server owner user Oid */
  owner: Oid = 0;
  /** name of the server */
  servername: Ptr = null;
  /** server type, optional */
  servertype: Ptr = null;
  /** server version, optional */
  serverversion: Ptr = null;
  /** srvoptions as DefElem list */
  options: List = null;
  $copy(s: any): void { this.serverid = s.serverid; this.fdwid = s.fdwid; this.owner = s.owner; this.servername = s.servername; this.servertype = s.servertype; this.serverversion = s.serverversion; this.options = s.options; }
  $clear(): void { this.serverid = 0; this.fdwid = 0; this.owner = 0; this.servername = null; this.servertype = null; this.serverversion = null; this.options = null; }
  static at(p: ForeignServer, i: number): ForeignServer { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["serverid", 0, "u32", 0], ["fdwid", 4, "u32", 0], ["owner", 8, "u32", 0], ["servername", 16, "ptr", 0], ["servertype", 24, "ptr", 0], ["serverversion", 32, "ptr", 0], ["options", 40, "ptr", 0]];
}

export class UserMapping extends Struct {
  /** Oid of user mapping */
  umid: Oid = 0;
  /** local user Oid */
  userid: Oid = 0;
  /** server Oid */
  serverid: Oid = 0;
  /** useoptions as DefElem list */
  options: List = null;
  $copy(s: any): void { this.umid = s.umid; this.userid = s.userid; this.serverid = s.serverid; this.options = s.options; }
  $clear(): void { this.umid = 0; this.userid = 0; this.serverid = 0; this.options = null; }
  static at(p: UserMapping, i: number): UserMapping { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["umid", 0, "u32", 0], ["userid", 4, "u32", 0], ["serverid", 8, "u32", 0], ["options", 16, "ptr", 0]];
}

export class ForeignTable extends Struct {
  /** relation Oid */
  relid: Oid = 0;
  /** server Oid */
  serverid: Oid = 0;
  /** ftoptions as DefElem list */
  options: List = null;
  $copy(s: any): void { this.relid = s.relid; this.serverid = s.serverid; this.options = s.options; }
  $clear(): void { this.relid = 0; this.serverid = 0; this.options = null; }
  static at(p: ForeignTable, i: number): ForeignTable { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["relid", 0, "u32", 0], ["serverid", 4, "u32", 0], ["options", 8, "ptr", 0]];
}
