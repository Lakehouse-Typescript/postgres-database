import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { regproc } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_ts_parser extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  get prsname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set prsname(v: NameData) { this.prsname.$set(v); }
  get prsnamespace(): Oid { return this.$m.getU32(this.$o + 68); }
  set prsnamespace(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  get prsstart(): regproc { return this.$m.getU32(this.$o + 72); }
  set prsstart(v: regproc) { this.$m.setU32(this.$o + 72, v); }
  get prstoken(): regproc { return this.$m.getU32(this.$o + 76); }
  set prstoken(v: regproc) { this.$m.setU32(this.$o + 76, v); }
  get prsend(): regproc { return this.$m.getU32(this.$o + 80); }
  set prsend(v: regproc) { this.$m.setU32(this.$o + 80, v); }
  get prsheadline(): regproc { return this.$m.getU32(this.$o + 84); }
  set prsheadline(v: regproc) { this.$m.setU32(this.$o + 84, v); }
  get prslextype(): regproc { return this.$m.getU32(this.$o + 88); }
  set prslextype(v: regproc) { this.$m.setU32(this.$o + 88, v); }
  static of(p: any): FormData_pg_ts_parser { return p === null || p.constructor === FormData_pg_ts_parser ? p : p.$m !== undefined ? new FormData_pg_ts_parser(p.$m, p.$o) : asView(FormData_pg_ts_parser, p); }
  static at(p: Ptr, i: number): FormData_pg_ts_parser { return new FormData_pg_ts_parser(p.$m, p.$o + i * 92); }
  static from(p: Ptr, n: number): FormData_pg_ts_parser { return new FormData_pg_ts_parser(p.$m, p.$o + n); }
  static alloc(n: number = 92): FormData_pg_ts_parser { const o = reserve(n); return new FormData_pg_ts_parser(reserved, o); }
  static palloc(n: number = 92): FormData_pg_ts_parser { const o = allocator.take(allocator.current(), n); return new FormData_pg_ts_parser(reserved, o); }
  static $size = 92;
}
