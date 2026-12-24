import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { XLogRecPtr } from '../access/xlogdefs.ts';

export const SYNC_REP_NO_WAIT = -1;
export const SYNC_REP_WAITING = 1;
export const SYNC_REP_WAIT_COMPLETE = 2;
export const SYNC_REP_NOT_WAITING = 0;
export const SYNC_REP_PRIORITY = 0;
export const SYNC_REP_WAIT_WRITE = 0;
export const SYNC_REP_WAIT_FLUSH = 1;
export const SYNC_REP_WAIT_APPLY = 2;
export const NUM_SYNC_REP_WAIT_MODE = 3;
export const SYNC_REP_QUORUM = 1;

/**
 * SyncRepGetCandidateStandbys returns an array of these structs,
 * one per candidate synchronous walsender.
 */
export class SyncRepStandbyData extends Struct {
  pid: number = 0;
  write: XLogRecPtr = 0;
  flush: XLogRecPtr = 0;
  apply: XLogRecPtr = 0;
  sync_standby_priority: number = 0;
  walsnd_index: number = 0;
  is_me: boolean = false;
  $copy(s: any): void { this.pid = s.pid; this.write = s.write; this.flush = s.flush; this.apply = s.apply; this.sync_standby_priority = s.sync_standby_priority; this.walsnd_index = s.walsnd_index; this.is_me = s.is_me; }
  $clear(): void { this.pid = 0; this.write = 0; this.flush = 0; this.apply = 0; this.sync_standby_priority = 0; this.walsnd_index = 0; this.is_me = false; }
  static at(p: SyncRepStandbyData, i: number): SyncRepStandbyData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["pid", 0, "i32", 0], ["write", 8, "un64", 0], ["flush", 16, "un64", 0], ["apply", 24, "un64", 0], ["sync_standby_priority", 32, "i32", 0], ["walsnd_index", 36, "i32", 0], ["is_me", 40, "bool", 0]];
}

/**
 * Struct for the configuration of synchronous replication.
 *
 * Note: this must be a flat representation that can be held in a single
 * chunk of malloc'd memory, so that it can be stored as the "extra" data
 * for the synchronous_standby_names GUC.
 */
export class SyncRepConfigData extends Struct {
  /** total size of this struct, in bytes */
  config_size: number = 0;
  num_sync: number = 0;
  /** method to choose sync standbys */
  syncrep_method: number = 0;
  /** number of members in the following list */
  nmembers: number = 0;
  member_names: Ptr = null;
  $copy(s: any): void { this.config_size = s.config_size; this.num_sync = s.num_sync; this.syncrep_method = s.syncrep_method; this.nmembers = s.nmembers; }
  $clear(): void { this.config_size = 0; this.num_sync = 0; this.syncrep_method = 0; this.nmembers = 0; }
  static at(p: SyncRepConfigData, i: number): SyncRepConfigData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["config_size", 0, "i32", 0], ["num_sync", 4, "i32", 0], ["syncrep_method", 8, "u8", 0], ["nmembers", 12, "i32", 0], ["member_names", 16, "mem[]", -1]];
}
