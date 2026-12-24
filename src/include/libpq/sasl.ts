import { Arr, Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { StringInfoData } from '../lib/stringinfo.ts';
import type { Port } from './libpq-be.ts';

export const PG_SASL_EXCHANGE_CONTINUE = 0;
export const PG_SASL_EXCHANGE_ABANDONED = 3;
export const PG_SASL_EXCHANGE_FAILURE = 2;
export const PG_SASL_EXCHANGE_SUCCESS = 1;
export const PG_MAX_SASL_MESSAGE_LENGTH = 1024;

/**
 * Backend SASL mechanism callbacks and metadata.
 *
 * To implement a backend mechanism, declare a pg_be_sasl_mech struct with
 * appropriate callback implementations.  Then pass the mechanism to
 * CheckSASLAuth() during ClientAuthentication(), once the server has decided
 * which authentication method to use.
 */
export class pg_be_sasl_mech extends Struct {
  get_mechanisms: (a0: Port, a1: StringInfoData) => void = null;
  init: (a0: Port, a1: Ptr, a2: Ptr) => any = null;
  exchange: (a0: any, a1: Ptr, a2: number, a3: Arr<Ptr>, a4: Arr<number>, a5: Arr<Ptr>) => number = null;
  max_message_length: number = 0;
  $copy(s: any): void { this.get_mechanisms = s.get_mechanisms; this.init = s.init; this.exchange = s.exchange; this.max_message_length = s.max_message_length; }
  $clear(): void { this.get_mechanisms = null; this.init = null; this.exchange = null; this.max_message_length = 0; }
  static at(p: pg_be_sasl_mech, i: number): pg_be_sasl_mech { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["get_mechanisms", 0, "ptr", 0], ["init", 8, "ptr", 0], ["exchange", 16, "ptr", 0], ["max_message_length", 24, "i32", 0]];
}
