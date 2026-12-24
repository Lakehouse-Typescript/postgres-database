import { Arr, Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { PGconn } from './libpq-int.ts';

/**
 * Possible states for the SASL exchange, see the comment on exchange for an
 * explanation of these.
 */

export const SASL_COMPLETE: number = 0;
export const SASL_FAILED: number = 1;
export const SASL_CONTINUE: number = 2;
export const SASL_ASYNC: number = 3;
export type SASLStatus = number;

/**
 * Frontend SASL mechanism callbacks.
 *
 * To implement a frontend mechanism, declare a pg_fe_sasl_mech struct with
 * appropriate callback implementations, then hook it into conn->sasl during
 * pg_SASL_init()'s mechanism negotiation.
 */
export class pg_fe_sasl_mech extends Struct {
  init: (a0: PGconn, a1: Ptr, a2: Ptr) => any = null;
  exchange: (a0: any, a1: boolean, a2: Ptr, a3: number, a4: Arr<Ptr>, a5: Arr<number>) => SASLStatus = null;
  channel_bound: (a0: any) => boolean = null;
  free: (a0: any) => void = null;
  $copy(s: any): void { this.init = s.init; this.exchange = s.exchange; this.channel_bound = s.channel_bound; this.free = s.free; }
  $clear(): void { this.init = null; this.exchange = null; this.channel_bound = null; this.free = null; }
  static at(p: pg_fe_sasl_mech, i: number): pg_fe_sasl_mech { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["init", 0, "ptr", 0], ["exchange", 8, "ptr", 0], ["channel_bound", 16, "ptr", 0], ["free", 24, "ptr", 0]];
}
