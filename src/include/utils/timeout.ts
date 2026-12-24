import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { TimestampTz } from '../datatype/timestamp.ts';

/**
 * Identifiers for timeout reasons.  Note that in case multiple timeouts
 * trigger at the same time, they are serviced in the order of this enum.
 */

export const STARTUP_PACKET_TIMEOUT: number = 0;
export const DEADLOCK_TIMEOUT: number = 1;
export const LOCK_TIMEOUT: number = 2;
export const STATEMENT_TIMEOUT: number = 3;
export const STANDBY_DEADLOCK_TIMEOUT: number = 4;
export const STANDBY_TIMEOUT: number = 5;
export const STANDBY_LOCK_TIMEOUT: number = 6;
export const IDLE_IN_TRANSACTION_SESSION_TIMEOUT: number = 7;
export const TRANSACTION_TIMEOUT: number = 8;
export const IDLE_SESSION_TIMEOUT: number = 9;
export const IDLE_STATS_UPDATE_TIMEOUT: number = 10;
export const CLIENT_CONNECTION_CHECK_TIMEOUT: number = 11;
export const STARTUP_PROGRESS_TIMEOUT: number = 12;
export const USER_TIMEOUT: number = 13;
export const MAX_TIMEOUTS: number = 23;

/** Parameter structure for setting multiple timeouts at once */

export const TMPARAM_AFTER: number = 0;
export const TMPARAM_AT: number = 1;
export const TMPARAM_EVERY: number = 2;
export type TimeoutId = number;
export type timeout_handler_proc = () => void;
export type TimeoutType = number;

export class EnableTimeoutParams extends Struct {
  /** timeout to set */
  id: TimeoutId = 0;
  /** TMPARAM_AFTER or TMPARAM_AT */
  type: TimeoutType = 0;
  /** only used for TMPARAM_AFTER/EVERY */
  delay_ms: number = 0;
  /** only used for TMPARAM_AT */
  fin_time: TimestampTz = 0n;
  $copy(s: any): void { this.id = s.id; this.type = s.type; this.delay_ms = s.delay_ms; this.fin_time = s.fin_time; }
  $clear(): void { this.id = 0; this.type = 0; this.delay_ms = 0; this.fin_time = 0n; }
  static at(p: EnableTimeoutParams, i: number): EnableTimeoutParams { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["id", 0, "e32", 0], ["type", 4, "e32", 0], ["delay_ms", 8, "i32", 0], ["fin_time", 16, "i64", 0]];
}

/** Parameter structure for clearing multiple timeouts at once */
export class DisableTimeoutParams extends Struct {
  /** timeout to clear */
  id: TimeoutId = 0;
  /** keep the indicator flag? */
  keep_indicator: boolean = false;
  $copy(s: any): void { this.id = s.id; this.keep_indicator = s.keep_indicator; }
  $clear(): void { this.id = 0; this.keep_indicator = false; }
  static at(p: DisableTimeoutParams, i: number): DisableTimeoutParams { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["id", 0, "e32", 0], ["keep_indicator", 4, "bool", 0]];
}
