import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_publication_rel extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** Oid of the publication */
  get prpubid(): Oid { return this.$m.getU32(this.$o + 4); }
  set prpubid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** Oid of the relation */
  get prrelid(): Oid { return this.$m.getU32(this.$o + 8); }
  set prrelid(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  /** relation is not published */
  get prexcept(): boolean { return this.$m.getBool(this.$o + 12); }
  set prexcept(v: boolean) { this.$m.setBool(this.$o + 12, v); }
  static of(p: any): FormData_pg_publication_rel { return p === null || p.constructor === FormData_pg_publication_rel ? p : p.$m !== undefined ? new FormData_pg_publication_rel(p.$m, p.$o) : asView(FormData_pg_publication_rel, p); }
  static at(p: Ptr, i: number): FormData_pg_publication_rel { return new FormData_pg_publication_rel(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): FormData_pg_publication_rel { return new FormData_pg_publication_rel(p.$m, p.$o + n); }
  static alloc(n: number = 16): FormData_pg_publication_rel { const o = reserve(n); return new FormData_pg_publication_rel(reserved, o); }
  static palloc(n: number = 16): FormData_pg_publication_rel { const o = allocator.take(allocator.current(), n); return new FormData_pg_publication_rel(reserved, o); }
  static $size = 16;
}
