import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';

export const PQ_LARGE_MESSAGE_LIMIT = 1073741822;
export const PQ_SMALL_MESSAGE_LIMIT = 10000;
export const FeBeWaitSetSocketPos = 0;
export const FeBeWaitSetNEvents = 3;
export const FeBeWaitSetLatchPos = 1;
export const HOSTSFILE_LOAD_OK: number = 0;
export const HOSTSFILE_LOAD_FAILED: number = 1;
export const HOSTSFILE_EMPTY: number = 2;
export const HOSTSFILE_MISSING: number = 3;
export const HOSTSFILE_DISABLED: number = 4;
export type ssl_protocol_versions = number;
export const PG_TLS_ANY: number = 0;
export const PG_TLS1_VERSION: number = 1;
export const PG_TLS1_1_VERSION: number = 2;
export const PG_TLS1_2_VERSION: number = 3;
export const PG_TLS1_3_VERSION: number = 4;
export type HostsFileLoadResult = number;

export class PQcommMethods extends Struct {
  comm_reset: () => void = null;
  flush: () => number = null;
  flush_if_writable: () => number = null;
  is_send_pending: () => boolean = null;
  putmessage: (a0: number, a1: Ptr, a2: number) => number = null;
  putmessage_noblock: (a0: number, a1: Ptr, a2: number) => void = null;
  $copy(s: any): void { this.comm_reset = s.comm_reset; this.flush = s.flush; this.flush_if_writable = s.flush_if_writable; this.is_send_pending = s.is_send_pending; this.putmessage = s.putmessage; this.putmessage_noblock = s.putmessage_noblock; }
  $clear(): void { this.comm_reset = null; this.flush = null; this.flush_if_writable = null; this.is_send_pending = null; this.putmessage = null; this.putmessage_noblock = null; }
  static at(p: PQcommMethods, i: number): PQcommMethods { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["comm_reset", 0, "ptr", 0], ["flush", 8, "ptr", 0], ["flush_if_writable", 16, "ptr", 0], ["is_send_pending", 24, "ptr", 0], ["putmessage", 32, "ptr", 0], ["putmessage_noblock", 40, "ptr", 0]];
}
