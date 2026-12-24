import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { TimestampTz } from '../datatype/timestamp.ts';

/**
 * Granular control over which messages to log for the log_connections GUC.
 *
 * RECEIPT, AUTHENTICATION, AUTHORIZATION, and SETUP_DURATIONS are different
 * aspects of connection establishment and backend setup for which we may emit
 * a log message.
 *
 * ALL is a convenience alias equivalent to all of the above aspects.
 *
 * ON is backwards compatibility alias for the connection aspects that were
 * logged in Postgres versions < 18.
 */

export type LogConnectionOption = number;
export const LOG_CONNECTION_RECEIPT: number = 1;
export const LOG_CONNECTION_AUTHENTICATION: number = 2;
export const LOG_CONNECTION_AUTHORIZATION: number = 4;
export const LOG_CONNECTION_SETUP_DURATIONS: number = 8;
export const LOG_CONNECTION_ON: number = 7;
export const LOG_CONNECTION_ALL: number = 15;

/**
 * CAC_state is passed from postmaster to the backend process, to indicate
 * whether the connection should be accepted, or if the process should just
 * send an error to the client and close the connection.  Note that the
 * connection can fail for various reasons even if postmaster passed CAC_OK.
 */

export const CAC_OK: number = 0;
export const CAC_STARTUP: number = 1;
export const CAC_SHUTDOWN: number = 2;
export const CAC_RECOVERY: number = 3;
export const CAC_NOTHOTSTANDBY: number = 4;
export const CAC_TOOMANY: number = 5;
export type CAC_state = number;

/** Information passed from postmaster to backend process in 'startup_data' */
export class BackendStartupData extends Struct {
  canAcceptConnections: CAC_state = 0;
  socket_created: TimestampTz = 0n;
  fork_started: TimestampTz = 0n;
  $copy(s: any): void { this.canAcceptConnections = s.canAcceptConnections; this.socket_created = s.socket_created; this.fork_started = s.fork_started; }
  $clear(): void { this.canAcceptConnections = 0; this.socket_created = 0n; this.fork_started = 0n; }
  static at(p: BackendStartupData, i: number): BackendStartupData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["canAcceptConnections", 0, "e32", 0], ["socket_created", 8, "i64", 0], ["fork_started", 16, "i64", 0]];
}

/**
 * A collection of timings of various stages of connection establishment and
 * setup for client backends and WAL senders.
 *
 * Used to emit the setup_durations log message for the log_connections GUC.
 */
export class ConnectionTiming extends Struct {
  socket_create: TimestampTz = 0n;
  ready_for_use: TimestampTz = 0n;
  fork_start: TimestampTz = 0n;
  fork_end: TimestampTz = 0n;
  auth_start: TimestampTz = 0n;
  auth_end: TimestampTz = 0n;
  $copy(s: any): void { this.socket_create = s.socket_create; this.ready_for_use = s.ready_for_use; this.fork_start = s.fork_start; this.fork_end = s.fork_end; this.auth_start = s.auth_start; this.auth_end = s.auth_end; }
  $clear(): void { this.socket_create = 0n; this.ready_for_use = 0n; this.fork_start = 0n; this.fork_end = 0n; this.auth_start = 0n; this.auth_end = 0n; }
  static at(p: ConnectionTiming, i: number): ConnectionTiming { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["socket_create", 0, "i64", 0], ["ready_for_use", 8, "i64", 0], ["fork_start", 16, "i64", 0], ["fork_end", 24, "i64", 0], ["auth_start", 32, "i64", 0], ["auth_end", 40, "i64", 0]];
}
