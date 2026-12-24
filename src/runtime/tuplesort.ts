// Sorting tuples in memory, with the same steps as sort_template.h, so that
// tuples that compare equal end up in the same order. The entries themselves
// change places in the array, their fields stay where they are.
import { Ptr, type Datum, type Mem } from './c.ts';
import { CHECK_FOR_INTERRUPTS } from './process.ts';
import { HeapTupleData } from '../include/access/htup.ts';
import { HeapTupleHeaderData } from '../include/access/htup_details.ts';
import { heap_getattr } from '../include/access/htup_details.inline.ts';
import { IndexTupleData } from '../include/access/itup.ts';
import { index_getattr } from '../include/access/itup.inline.ts';
import type { CompactAttribute, TupleDescData } from '../include/access/tupdesc.ts';
import type { SortSupportData } from '../include/utils/sortsupport.ts';
import { ApplySortComparator } from '../include/utils/sortsupport.inline.ts';
import type { SortTuple } from '../include/utils/tuplesort.ts';

type Compare = (a: SortTuple, b: SortTuple, arg: any) => number;

/** Puts two entries in each other's place. */
export function swapTuples(all: SortTuple[], i: number, j: number): void {
  const a: any = all[i], b: any = all[j]; all[i] = b; b.$idx = i; all[j] = a; a.$idx = j;
}
/** The entry that others know as the first of the array becomes the first again. */
export function keepFirst(all: SortTuple[], from: number, first: SortTuple): void {
  if (all[from] === first) return;
  const other = all[from], at = (first as any).$idx, kept = other.$clone(); other.$set(first); first.$set(kept); swapTuples(all, from, at);
}

function middle(all: SortTuple[], a: number, b: number, c: number, compare: Compare, arg: any): number {
  const x = all[a], y = all[b], z = all[c];
  return compare(x, y, arg) < 0 ? (compare(y, z, arg) < 0 ? b : compare(x, z, arg) < 0 ? c : a) : compare(y, z, arg) > 0 ? b : compare(x, z, arg) < 0 ? a : c;
}
function sort(all: SortTuple[], a: number, n: number, compare: Compare, arg: any): void {
  for (;;) {
    CHECK_FOR_INTERRUPTS();
    if (n < 7) { for (let pm = a + 1; pm < a + n; pm++) for (let pl = pm; pl > a && compare(all[pl - 1], all[pl], arg) > 0; pl--) swapTuples(all, pl, pl - 1); return; }
    let sorted = true; for (let pm = a + 1; pm < a + n; pm++) { CHECK_FOR_INTERRUPTS(); if (compare(all[pm - 1], all[pm], arg) > 0) { sorted = false; break; } }
    if (sorted) return;
    let pm = a + (n >> 1);
    if (n > 7) {
      let pl = a, pn = a + n - 1;
      if (n > 40) { const d = n >> 3; pl = middle(all, pl, pl + d, pl + 2 * d, compare, arg); pm = middle(all, pm - d, pm, pm + d, compare, arg); pn = middle(all, pn - 2 * d, pn - d, pn, compare, arg); }
      pm = middle(all, pl, pm, pn, compare, arg);
    }
    swapTuples(all, a, pm); const pivot = all[a]; let pa = a + 1, pb = pa, pc = a + n - 1, pd = pc;
    for (;;) {
      let r: number;
      while (pb <= pc && (r = compare(all[pb], pivot, arg)) <= 0) { if (r === 0) { swapTuples(all, pa, pb); pa++; } pb++; CHECK_FOR_INTERRUPTS(); }
      while (pb <= pc && (r = compare(all[pc], pivot, arg)) >= 0) { if (r === 0) { swapTuples(all, pc, pd); pd--; } pc--; CHECK_FOR_INTERRUPTS(); }
      if (pb > pc) break;
      swapTuples(all, pb, pc); pb++; pc--;
    }
    const pn = a + n; let d1 = Math.min(pa - a, pb - pa); for (let i = 0; i < d1; i++) swapTuples(all, a + i, pb - d1 + i);
    d1 = Math.min(pd - pc, pn - pd - 1); for (let i = 0; i < d1; i++) swapTuples(all, pb + i, pn - d1 + i);
    // the smaller part first, the larger one without another call
    d1 = pb - pa; const d2 = pd - pc;
    if (d1 <= d2) { if (d1 > 1) sort(all, a, d1, compare, arg); if (d2 <= 1) return; a = pn - d2; n = d2; } else { if (d2 > 1) sort(all, pn - d2, d2, compare, arg); if (d1 <= 1) return; n = d1; }
  }
}
export function sortTuples(first: SortTuple, n: number, compare: Compare, arg: any): void {
  const all: SortTuple[] = (first as any).$arr, from: number = (first as any).$idx; if (n < 2) return;
  sort(all, from, n, compare, arg); keepFirst(all, from, first);
}
/** For a sort that has just one key. */
export const compareOnly = (a: SortTuple, b: SortTuple, key: SortSupportData): number => ApplySortComparator(a.datum1, a.isnull1, b.datum1, b.isnull1, key);

const fetch = (m: Mem, o: number, a: CompactAttribute): Datum => (!a.attbyval ? new Ptr(m, o) : a.attlen === 4 ? m.dv.getInt32(o, true) : a.attlen === 8 ? m.dv.getBigInt64(o, true) : a.attlen === 2 ? m.dv.getInt16(o, true) : m.i8[o]);
/** A column of a minimal tuple, null for NULL. */
export function minimalColumn(t: Ptr, attno: number, desc: TupleDescData): Datum {
  const m = t.$m, dv = m.dv, o = t.$o;
  if (attno > 0 && attno <= (dv.getUint16(o + 10, true) & 0x7ff)) {
    const a = desc.compact_attrs[attno - 1]; let before = true;
    if ((dv.getUint16(o + 12, true) & 1) !== 0) {
      const has = (i: number): boolean => (m.u8[o + 15 + (i >> 3)] & (1 << (i & 7))) !== 0;
      if (!has(attno - 1)) return null;
      for (let i = 0; i < attno - 1 && before; i++) before = has(i);
    }
    // columns in front that are null take no room
    if (before && a.attcacheoff >= 0) return fetch(m, o + m.u8[o + 14] - 8 + a.attcacheoff, a);
  }
  const tuple = new HeapTupleData(), isnull = [false]; tuple.t_len = dv.getUint32(o, true) + 8; tuple.t_data = HeapTupleHeaderData.from(t, -8);
  const v = heap_getattr(tuple, attno, desc, isnull); return isnull[0] ? null : v;
}
/** The same for an index tuple. */
export function indexColumn(t: Ptr, attno: number, desc: TupleDescData): Datum {
  if ((t.$m.dv.getUint16(t.$o + 6, true) & 0x8000) === 0) { const a = desc.compact_attrs[attno - 1]; if (a.attcacheoff >= 0) return fetch(t.$m, t.$o + 8 + a.attcacheoff, a); }
  const isnull = [false], v = index_getattr(IndexTupleData.of(t), attno, desc, isnull); return isnull[0] ? null : v;
}
