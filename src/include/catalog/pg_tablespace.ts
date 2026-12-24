import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_tablespace extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** tablespace name */
  get spcname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set spcname(v: NameData) { this.spcname.$set(v); }
  get spcowner(): Oid { return this.$m.getU32(this.$o + 68); }
  set spcowner(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  static of(p: any): FormData_pg_tablespace { return p === null || p.constructor === FormData_pg_tablespace ? p : p.$m !== undefined ? new FormData_pg_tablespace(p.$m, p.$o) : asView(FormData_pg_tablespace, p); }
  static at(p: Ptr, i: number): FormData_pg_tablespace { return new FormData_pg_tablespace(p.$m, p.$o + i * 72); }
  static from(p: Ptr, n: number): FormData_pg_tablespace { return new FormData_pg_tablespace(p.$m, p.$o + n); }
  static alloc(n: number = 72): FormData_pg_tablespace { const o = reserve(n); return new FormData_pg_tablespace(reserved, o); }
  static palloc(n: number = 72): FormData_pg_tablespace { const o = allocator.take(allocator.current(), n); return new FormData_pg_tablespace(reserved, o); }
  static $size = 72;
}
