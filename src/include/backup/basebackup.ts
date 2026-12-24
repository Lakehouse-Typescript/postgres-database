import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export const MAX_RATE_LOWER = 32;
export const MAX_RATE_UPPER = 1048576;

/**
 * Information about a tablespace
 *
 * In some usages, "path" can be NULL to denote the PGDATA directory itself.
 */
export class tablespaceinfo extends Struct {
  /** tablespace's OID */
  oid: Oid = 0;
  /** full path to tablespace's directory */
  path: Ptr = null;
  rpath: Ptr = null;
  /** total size as sent; -1 if not known */
  size: bigint = 0n;
  $copy(s: any): void { this.oid = s.oid; this.path = s.path; this.rpath = s.rpath; this.size = s.size; }
  $clear(): void { this.oid = 0; this.path = null; this.rpath = null; this.size = 0n; }
  static at(p: tablespaceinfo, i: number): tablespaceinfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["oid", 0, "u32", 0], ["path", 8, "ptr", 0], ["rpath", 16, "ptr", 0], ["size", 24, "i64", 0]];
}
