// qsort with the same steps as the server's own version, so that entries that
// compare equal end up in the same order.
import { Ptr, Struct, arrange, elemAt, memcpy, newBytes } from './c.ts';
import { entryAt } from './libc.ts';
import { CHECK_FOR_INTERRUPTS } from './process.ts';

type Cmp = (a: any, b: any, arg?: any) => number;
interface Table { cmp(i: number, j: number): number; swap(i: number, j: number): void; done?(): void }

function table(base: any, n: number, size: number, cmp: Cmp, arg: any): Table {
  if (base instanceof Ptr) {
    const C = base.constructor as any; const typed = !!C.$size; const m = base.$m, o = base.$o; const at = (i: number) => (typed ? new C(m, o + i * size) : new Ptr(m, o + i * size)); const t = newBytes(size);
    return { cmp: (i, j) => cmp(at(i), at(j), arg), swap(i, j) { const a = at(i), b = at(j); memcpy(t, a, size); memcpy(a, b, size); memcpy(b, t, size); } };
  }
  if (base instanceof Struct) {
    // the structs stay where they are until their order is known
    let a: any[] = (base as any).$arr, from: number = (base as any).$idx ?? 0;
    if (a === undefined) { a = []; from = 0; for (let i = 0; i < n; i++) a.push(elemAt(base, i)); }
    const order: number[] = []; for (let i = 0; i < n; i++) order.push(i); let moved = false;
    return { cmp: (i, j) => cmp(a[from + order[i]], a[from + order[j]], arg), swap(i, j) { const t = order[i]; order[i] = order[j]; order[j] = t; moved = true; }, done() { if (moved) arrange(a, from, order); } };
  }
  const x: any[] = [null], y: any[] = [null]; const at = base.$a !== undefined ? base.$i : 0; const a = base.$a ?? base;
  return { cmp(i, j) { x[0] = a[at + i]; y[0] = a[at + j]; return cmp(x, y, arg); }, swap(i, j) { const t = a[at + i]; a[at + i] = a[at + j]; a[at + j] = t; } };
}
const med3 = (t: Table, a: number, b: number, c: number): number => (t.cmp(a, b) < 0 ? (t.cmp(b, c) < 0 ? b : t.cmp(a, c) < 0 ? c : a) : t.cmp(b, c) > 0 ? b : t.cmp(a, c) < 0 ? a : c);
function sort(t: Table, a: number, n: number, check: boolean): void {
  for (;;) {
    if (check) CHECK_FOR_INTERRUPTS();
    if (n < 7) { for (let pm = a + 1; pm < a + n; pm++) for (let pl = pm; pl > a && t.cmp(pl - 1, pl) > 0; pl--) t.swap(pl, pl - 1); return; }
    let sorted = true; for (let pm = a + 1; pm < a + n; pm++) { if (check) CHECK_FOR_INTERRUPTS(); if (t.cmp(pm - 1, pm) > 0) { sorted = false; break; } } if (sorted) return;
    let pm = a + (n >> 1);
    if (n > 7) { let pl = a, pn = a + n - 1; if (n > 40) { const d = n >> 3; pl = med3(t, pl, pl + d, pl + 2 * d); pm = med3(t, pm - d, pm, pm + d); pn = med3(t, pn - 2 * d, pn - d, pn); } pm = med3(t, pl, pm, pn); }
    t.swap(a, pm); let pa = a + 1, pb = pa, pc = a + n - 1, pd = pc;
    for (;;) {
      let r: number;
      while (pb <= pc && (r = t.cmp(pb, a)) <= 0) { if (r === 0) { t.swap(pa, pb); pa++; } pb++; if (check) CHECK_FOR_INTERRUPTS(); }
      while (pb <= pc && (r = t.cmp(pc, a)) >= 0) { if (r === 0) { t.swap(pc, pd); pd--; } pc--; if (check) CHECK_FOR_INTERRUPTS(); }
      if (pb > pc) break; t.swap(pb, pc); pb++; pc--;
    }
    const pn = a + n; let d1 = Math.min(pa - a, pb - pa); for (let i = 0; i < d1; i++) t.swap(a + i, pb - d1 + i);
    d1 = Math.min(pd - pc, pn - pd - 1); for (let i = 0; i < d1; i++) t.swap(pb + i, pn - d1 + i);
    d1 = pb - pa; const d2 = pd - pc;
    if (d1 <= d2) { if (d1 > 1) sort(t, a, d1, check); if (d2 > 1) { a = pn - d2; n = d2; continue; } } else { if (d2 > 1) sort(t, pn - d2, d2, check); if (d1 > 1) { n = d1; continue; } }
    return;
  }
}
function run(base: any, n: number, size: number, cmp: Cmp, arg: any, check: boolean): void { if (n <= 1) return; const t = table(base, n, size, cmp, arg); sort(t, 0, n, check); t.done?.(); }
export function pg_qsort(base: any, n: number, size: number, cmp: Cmp): void { run(base, n, size, cmp, undefined, false); }
export function qsort_arg(base: any, n: number, size: number, cmp: Cmp, arg: any): void { run(base, n, size, cmp, arg, false); }
export function qsort_interruptible(base: any, n: number, size: number, cmp: Cmp, arg: any): void { run(base, n, size, cmp, arg, true); }
export function pg_qsort_strcmp(a: any, b: any): number { const x: Ptr = a[0], y: Ptr = b[0]; const u = x.$m.u8, v = y.$m.u8; for (let i = x.$o, j = y.$o; ; i++, j++) { if (u[i] !== v[j]) return u[i] - v[j]; if (u[i] === 0) return 0; } }
export { entryAt };
/** Drop neighbours that compare equal; the number that stay comes back. */
export function qunique_arg(base: any, n: number, size: number, cmp: Cmp, arg: any): number { if (n <= 1) return n; const t = table(base, n, size, cmp, arg); let j = 0; for (let i = 1; i < n; i++) if (t.cmp(i, j) !== 0 && ++j !== i) t.swap(j, i); t.done?.(); return j + 1; }
export function qunique(base: any, n: number, size: number, cmp: Cmp): number { return qunique_arg(base, n, size, cmp, undefined); }
