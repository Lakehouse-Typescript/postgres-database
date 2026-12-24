import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { pgsocket } from '../port.ts';

export const WL_LATCH_SET = 1;
export const WL_TIMEOUT = 8;
export const WL_EXIT_ON_PM_DEATH = 32;
export const WL_POSTMASTER_DEATH = 16;
export const WL_SOCKET_READABLE = 2;
export const WL_SOCKET_WRITEABLE = 4;
export const WL_SOCKET_CLOSED = 128;
export const WL_SOCKET_ACCEPT = 2;
export const WL_SOCKET_MASK = 134;

export class WaitEvent extends Struct {
  /** position in the event data structure */
  pos: number = 0;
  /** triggered events */
  events: number = 0;
  /** socket fd associated with event */
  fd: pgsocket = 0;
  /** pointer provided in AddWaitEventToSet */
  user_data: any = null;
  $copy(s: any): void { this.pos = s.pos; this.events = s.events; this.fd = s.fd; this.user_data = s.user_data; }
  $clear(): void { this.pos = 0; this.events = 0; this.fd = 0; this.user_data = null; }
  static at(p: WaitEvent, i: number): WaitEvent { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["pos", 0, "i32", 0], ["events", 4, "u32", 0], ["fd", 8, "i32", 0], ["user_data", 16, "ptr", 0]];
}
