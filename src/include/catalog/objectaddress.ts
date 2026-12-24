import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

/** An ObjectAddress represents a database object of any type. */
export class ObjectAddress extends Struct {
  /** Class Id from pg_class */
  classId: Oid = 0;
  /** OID of the object */
  objectId: Oid = 0;
  /** Subitem within object (eg column), or 0 */
  objectSubId: number = 0;
  $copy(s: any): void { this.classId = s.classId; this.objectId = s.objectId; this.objectSubId = s.objectSubId; }
  $clear(): void { this.classId = 0; this.objectId = 0; this.objectSubId = 0; }
  static at(p: ObjectAddress, i: number): ObjectAddress { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["classId", 0, "u32", 0], ["objectId", 4, "u32", 0], ["objectSubId", 8, "i32", 0]];
}
