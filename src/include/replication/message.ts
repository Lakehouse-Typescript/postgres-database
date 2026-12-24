import { Mem, Ptr, View, allocator, asView, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export const XLOG_LOGICAL_MESSAGE = 0;
export const SizeOfLogicalMessage = 24;

/** Generic logical decoding message wal record. */
export class xl_logical_message extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** database Oid emitted from */
  get dbId(): Oid { return this.$m.getU32(this.$o); }
  set dbId(v: Oid) { this.$m.setU32(this.$o, v); }
  /** is message transactional? */
  get transactional(): boolean { return this.$m.getBool(this.$o + 4); }
  set transactional(v: boolean) { this.$m.setBool(this.$o + 4, v); }
  /** length of prefix */
  get prefix_size(): number { return this.$m.getUn64(this.$o + 8); }
  set prefix_size(v: number) { this.$m.setUn64(this.$o + 8, v); }
  /** size of the message */
  get message_size(): number { return this.$m.getUn64(this.$o + 16); }
  set message_size(v: number) { this.$m.setUn64(this.$o + 16, v); }
  message$at(i: number): number { return this.$m.getI8(this.$o + 24 + i); }
  message$put(i: number, v: number): number { this.$m.setI8(this.$o + 24 + i, v); return v; }
  get message(): Ptr { return new Ptr(this.$m, this.$o + 24); }
  set message(v: Ptr) { setArr(this.message, v, -1); }
  static of(p: any): xl_logical_message { return p === null || p.constructor === xl_logical_message ? p : p.$m !== undefined ? new xl_logical_message(p.$m, p.$o) : asView(xl_logical_message, p); }
  static at(p: Ptr, i: number): xl_logical_message { return new xl_logical_message(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): xl_logical_message { return new xl_logical_message(p.$m, p.$o + n); }
  static alloc(n: number = 24): xl_logical_message { const o = reserve(n); return new xl_logical_message(reserved, o); }
  static palloc(n: number = 24): xl_logical_message { const o = allocator.take(allocator.current(), n); return new xl_logical_message(reserved, o); }
  static $size = 24;
}
