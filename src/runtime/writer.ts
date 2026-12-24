// Writers for tuples, the counterpart of reader.ts: functions written for the
// columns of a descriptor, which turn values without nulls into a tuple's data.
import type { Arr, Datum, Mem } from './c.ts';
import { storeDatum8 } from './c.ts';
import { DatumGetPointer } from './datum.ts';
import { compileAfter, compileText } from './compile.ts';
import { putBytes, putVar, sizeWithVar, wasExternal } from './tuple.ts';
import type { TupleDescData } from '../include/access/tupdesc.ts';

export interface TupleWriter {
  /** The bytes that the columns take. */
  size(values: Arr<Datum>): number;
  /** Writes them from o on, a multiple of 8. The result is what infomask says about them. */
  fill(m: Mem, o: number, values: Arr<Datum>): number;
}

/** Longer ones would take the compiler too long. */
const MOST = 60;
const PUT: Record<number, string> = { 1: 'm.i8[AT] = V;', 2: 'dv.setInt16(AT, V, true);', 4: 'dv.setInt32(AT, V, true);', 8: "v = V; if (typeof v === 'bigint') dv.setBigInt64(AT, v, true); else put8(m, AT, v);" };

export function writerFor(desc: TupleDescData): TupleWriter | null {
  const attrs = desc.compact_attrs; if (desc.natts > MOST || desc.natts === 0) return null;
  const size: string[] = [], fill: string[] = []; let varies = false;
  // where the next column starts: a number, or a variable from the first column whose length differs from row to row
  let known = 0;
  for (let i = 0; i < desc.natts; i++) {
    const a = attrs[i], len = a.attlen, align = a.attalignby;
    if (len < -1 || (a.attbyval && PUT[len] === undefined)) return null;
    if (len === -1) {
      if (known >= 0) { size.push(`n = ${known};`); if (known > 0) fill.push(`o += ${known};`); known = -1; }
      size.push(`n = sizeWithVar(n, values[${i}], ${align}, ${a.attispackable});`); fill.push(`o = putVar(m, o, values[${i}], ${align}, ${a.attispackable});`); varies = true; continue;
    }
    let at = 'o';
    if (known >= 0) { known = (known + align - 1) & -align; if (known > 0) at = `o + ${known}`; known += len; } else { size.push(`n = (n % ${align} === 0 ? n : n + ${align} - n % ${align}) + ${len};`); if (align > 1) fill.push(`o = o + ${align - 1} & ${-align};`); }
    fill.push(a.attbyval ? PUT[len].replaceAll('AT', at).replace('V', `values[${i}]`) : `putBytes(m, ${at}, ptr(values[${i}]), ${len});`);
    if (known < 0) fill.push(`o += ${len};`);
  }
  return compileText(['put8', 'ptr', 'putBytes', 'putVar', 'sizeWithVar', 'wasExternal'], [storeDatum8, DatumGetPointer, putBytes, putVar, sizeWithVar, wasExternal],
    `return {\nsize(values) {\n${known >= 0 ? `return ${known};` : `let n;\n${size.join('\n')}\nreturn n;`}\n},\nfill(m, o, values) {\nconst dv = m.dv; let v;\n${fill.join('\n')}\nreturn ${varies ? '2 | wasExternal()' : '0'};\n} };`);
}
/** The writer of a descriptor that makes tuples again and again. */
export function writerOf(desc: TupleDescData): TupleWriter | null {
  if (++desc.forms === compileAfter) desc.writer$ = writerFor(desc);
  return desc.writer$;
}
