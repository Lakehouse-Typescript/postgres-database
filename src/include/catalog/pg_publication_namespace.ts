import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class FormData_pg_publication_namespace extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** oid */
  get oid(): Oid { return this.$m.getU32(this.$o); }
  set oid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** Oid of the publication */
  get pnpubid(): Oid { return this.$m.getU32(this.$o + 4); }
  set pnpubid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** Oid of the schema */
  get pnnspid(): Oid { return this.$m.getU32(this.$o + 8); }
  set pnnspid(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  static of(p: any): FormData_pg_publication_namespace { return p === null || p.constructor === FormData_pg_publication_namespace ? p : p.$m !== undefined ? new FormData_pg_publication_namespace(p.$m, p.$o) : asView(FormData_pg_publication_namespace, p); }
  static at(p: Ptr, i: number): FormData_pg_publication_namespace { return new FormData_pg_publication_namespace(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): FormData_pg_publication_namespace { return new FormData_pg_publication_namespace(p.$m, p.$o + n); }
  static alloc(n: number = 12): FormData_pg_publication_namespace { const o = reserve(n); return new FormData_pg_publication_namespace(reserved, o); }
  static palloc(n: number = 12): FormData_pg_publication_namespace { const o = allocator.take(allocator.current(), n); return new FormData_pg_publication_namespace(reserved, o); }
  static $size = 12;
}
