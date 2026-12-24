import { NameData } from '../c.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_foreign_server extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** foreign server name */
  get srvname(): NameData { return new NameData(this.$m, this.$o + 4); }
  set srvname(v: NameData) { this.srvname.$set(v); }
  /** server owner */
  get srvowner(): Oid { return this.$m.getU32(this.$o + 68); }
  set srvowner(v: Oid) { this.$m.setU32(this.$o + 68, v); }
  /** server FDW */
  get srvfdw(): Oid { return this.$m.getU32(this.$o + 72); }
  set srvfdw(v: Oid) { this.$m.setU32(this.$o + 72, v); }
  static of(p: any): FormData_pg_foreign_server { return p === null || p.constructor === FormData_pg_foreign_server ? p : p.$m !== undefined ? new FormData_pg_foreign_server(p.$m, p.$o) : asView(FormData_pg_foreign_server, p); }
  static at(p: Ptr, i: number): FormData_pg_foreign_server { return new FormData_pg_foreign_server(p.$m, p.$o + i * 76); }
  static from(p: Ptr, n: number): FormData_pg_foreign_server { return new FormData_pg_foreign_server(p.$m, p.$o + n); }
  static alloc(n: number = 76): FormData_pg_foreign_server { const o = reserve(n); return new FormData_pg_foreign_server(reserved, o); }
  static palloc(n: number = 76): FormData_pg_foreign_server { const o = allocator.take(allocator.current(), n); return new FormData_pg_foreign_server(reserved, o); }
  static $size = 76;
}
