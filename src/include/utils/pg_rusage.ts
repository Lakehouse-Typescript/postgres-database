import { rusage, timeval } from '../system.ts';
import { Layout, bare, elemAt } from '../../runtime/c.ts';

/** State structure for pg_rusage_init/pg_rusage_show */
export class PGRUsage extends bare(timeval) {
  ru: rusage = new rusage();
  constructor() { super(); this.tv_sec = 0; this.tv_usec = 0; }
  $copy(s: any): void { super.$copy(s); this.ru.$set(s.ru); }
  $clear(): void { super.$clear(); this.ru.$zero(); }
  static at(p: PGRUsage, i: number): PGRUsage { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 160;
  static $layout: Layout = [["ru", 16, "obj", 0, () => rusage]];
}
