import { Layout, Ptr, Struct, elemAt } from '../runtime/c.ts';
import type { internal_state } from './system.ts';

export const Z_DEFLATED = 8;
export const Z_DEFAULT_STRATEGY = 0;
export const Z_OK = 0;
export const Z_NO_FLUSH = 0;
export const Z_STREAM_ERROR = -2;
export const Z_FINISH = 4;
export const Z_DEFAULT_COMPRESSION = -1;
export type alloc_func = (a0: any, a1: number, a2: number) => any;
export type free_func = (a0: any, a1: any) => void;

export class z_stream extends Struct {
  next_in: Ptr = null;
  avail_in: number = 0;
  next_out: Ptr = null;
  avail_out: number = 0;
  msg: Ptr = null;
  state: internal_state = null;
  zalloc: alloc_func = null;
  zfree: free_func = null;
  opaque: any = null;
  $copy(s: any): void { this.next_in = s.next_in; this.avail_in = s.avail_in; this.next_out = s.next_out; this.avail_out = s.avail_out; this.msg = s.msg; this.state = s.state; this.zalloc = s.zalloc; this.zfree = s.zfree; this.opaque = s.opaque; }
  $clear(): void { this.next_in = null; this.avail_in = 0; this.next_out = null; this.avail_out = 0; this.msg = null; this.state = null; this.zalloc = null; this.zfree = null; this.opaque = null; }
  static at(p: z_stream, i: number): z_stream { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["next_in", 0, "ptr", 0], ["avail_in", 8, "u32", 0], ["next_out", 16, "ptr", 0], ["avail_out", 24, "u32", 0], ["msg", 32, "ptr", 0], ["state", 40, "ptr", 0], ["zalloc", 48, "ptr", 0], ["zfree", 56, "ptr", 0], ["opaque", 64, "ptr", 0]];
}
