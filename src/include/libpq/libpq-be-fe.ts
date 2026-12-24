import { MemoryContextCallback } from '../utils/palloc.ts';
import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { PGresult } from '../../interfaces/libpq/libpq-int.ts';

/** Memory-context-safe wrapper object for a PGresult. */
export class libpqsrv_PGresult extends Struct {
  /** the wrapped PGresult */
  res: PGresult = null;
  /** the MemoryContext it's attached to */
  ctx: MemoryContextData = null;
  /** the callback that implements freeing */
  cb: MemoryContextCallback = new MemoryContextCallback();
  $copy(s: any): void { this.res = s.res; this.ctx = s.ctx; this.cb.$set(s.cb); }
  $clear(): void { this.res = null; this.ctx = null; this.cb.$zero(); }
  static at(p: libpqsrv_PGresult, i: number): libpqsrv_PGresult { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["res", 0, "ptr", 0], ["ctx", 8, "ptr", 0], ["cb", 16, "obj", 0, () => MemoryContextCallback]];
}
