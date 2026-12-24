import { Layout, Struct, elemAt } from '../../../runtime/c.ts';
import type { PGconn } from '../../../interfaces/libpq/libpq-int.ts';

export type fe_oauth_step = number;
export const FE_OAUTH_INIT: number = 0;
export const FE_OAUTH_BEARER_SENT: number = 1;
export const FE_OAUTH_REQUESTING_TOKEN: number = 2;
export const FE_OAUTH_SERVER_ERROR: number = 3;

export class fe_oauth_state extends Struct {
  step: number = 0;
  conn: PGconn = null;
  async_ctx: any = null;
  v1: boolean = false;
  builtin: boolean = false;
  flow_module: any = null;
  $copy(s: any): void { this.step = s.step; this.conn = s.conn; this.async_ctx = s.async_ctx; this.v1 = s.v1; this.builtin = s.builtin; this.flow_module = s.flow_module; }
  $clear(): void { this.step = 0; this.conn = null; this.async_ctx = null; this.v1 = false; this.builtin = false; this.flow_module = null; }
  static at(p: fe_oauth_state, i: number): fe_oauth_state { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["step", 0, "e32", 0], ["conn", 8, "ptr", 0], ["async_ctx", 16, "ptr", 0], ["v1", 24, "bool", 0], ["builtin", 25, "bool", 0], ["flow_module", 32, "ptr", 0]];
}
