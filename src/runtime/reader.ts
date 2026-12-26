// Readers for tuples: functions written for the columns of a table, which take
// the values out of a tuple without looking at the descriptor for every one.
import { Ptr, type Arr, type Datum, type Mem } from './c.ts';
import { VARSIZE_ANY } from './datum.ts';
import { strlen } from './libc.ts';
import { compileAfter, compileText } from './compile.ts';
import type { CompactAttribute, TupleDescData } from '../include/access/tupdesc.ts';

/**
 * Reads columns out of the bytes at `tp`. `off` is where the first of them may
 * start, and the result where they end, both counted from `tp`. `bits` is the
 * place of the bitmap of the nulls.
 */
export type Reader = (m: Mem, tp: number, off: number, values: Arr<Datum>, isnull: Arr<boolean>, bits: number) => number;

/** Longer ones would take the compiler too long. */
const MOST = 60;
const GET: Record<number, string> = { 1: 'm.i8[AT]', 2: 'dv.getInt16(AT, true)', 4: 'dv.getInt32(AT, true)', 8: 'dv.getBigInt64(AT, true)' };

/** Read a short prefix of a tuple without nulls, leaving the slot ready to
 * fetch later columns. Use the same alignment and header rules as readerFor. */
export function inlineReader(desc: TupleDescData, to: number, use: (value: any) => string): string | null {
  if (to < 1 || to > 8 || to > desc.natts) return null;
  const body = readerBody(desc.compact_attrs, 0, to, false);
  if (!body) return null;
  const helpers = body.needsPtr ? `const Ptr = ${use(Ptr)}, size = ${use(VARSIZE_ANY)}, strlen = ${use(strlen)};` : '';
  return `const m = t.$m, dv = m.dv, tp = t.$o + t.t_hoff, values = slot.tts_values, isnull = slot.tts_isnull;
    ${helpers}
    ${body.end === 'off' ? 'const u = m.u8; let off, p, b;' : ''}
    ${body.text}
    slot.off = ${body.end};
    slot.tts_nvalid = ${to};`;
}

/** Generate column reads and the offset of the next unread column. */
function readerBody(attrs: CompactAttribute[], from: number, to: number, nulls: boolean): { text: string; end: string; needsPtr: boolean } | null {
  if (to - from > MOST || to <= from) return null;
  const out: string[] = [];
  let needsPtr = false;
  // where the next column starts: a number, or a variable from the first column whose length differs from row to row
  let known = from === 0 && !nulls ? 0 : -1;
  const leave = (): void => { if (known >= 0) { out.push(`off = ${known};`); known = -1; } };
  for (let i = from; i < to; i++) {
    const a = attrs[i], len = a.attlen, align = a.attalignby, before = out.length;
    if (!a.attbyval || len <= 0) needsPtr = true;
    if (len > 0) {
      if (a.attbyval && GET[len] === undefined) return null;
      const read = (at: string): string => `values[${i}] = ${a.attbyval ? GET[len].replace('AT', at) : `new Ptr(m, ${at})`};`;
      if (known >= 0) { known = (known + align - 1) & -align; out.push(read(known === 0 ? 'tp' : `tp + ${known}`)); known += len; }
      else out.push(`${align > 1 ? `off = off + ${align - 1} & ${-align}; ` : ''}${read('tp + off')} off += ${len};`);
    } else {
      // a short header or a string needs no alignment, and the padding in front of others is zero
      leave();
      if (align > 1) out.push(len === -1 ? `if ((u[tp + off] & 1) === 0) off = off + ${align - 1} & ${-align};` : `off = off + ${align - 1} & ${-align};`);
      out.push(`p = new Ptr(m, tp + off); values[${i}] = p;`);
      out.push(len === -1 ? 'b = u[tp + off]; off += b !== 1 && (b & 1) === 1 ? b >> 1 : size(p);' : 'off += strlen(p) + 1;');
    }
    if (nulls) { const read = out.splice(before).join(' '); out.push(`if ((u[bits + ${i >> 3}] & ${1 << (i & 7)}) === 0) { values[${i}] = 0; isnull[${i}] = true; } else { ${read} isnull[${i}] = false; }`); } else out.push(`isnull[${i}] = false;`);
  }
  return { text: out.join('\n'), end: known >= 0 ? String(known) : 'off', needsPtr };
}

/** The reader for the columns from `from` up to `to`, or null if there can't be one. With `nulls` it looks at the bitmap. */
export function readerFor(attrs: CompactAttribute[], from: number, to: number, nulls: boolean): Reader | null {
  const body = readerBody(attrs, from, to, nulls);
  if (!body) return null;
  const { text, end } = body;
  return compileText(['Ptr', 'size', 'strlen'], [Ptr, VARSIZE_ANY, strlen], `return function (m, tp, off, values, isnull, bits) {\nconst dv = m.dv, u = m.u8;${/\bp = /.test(text) ? ' let p, b;' : ''}\n${text}\nreturn ${end};\n};`);
}

/** The reader of a slot, for the columns it is asked for again and again. */
export class SlotReader {
  attrs: CompactAttribute[] | null = null;
  from = 0;
  to = 0;
  runs = 0;
  plain: Reader | null = null;
  nulls: Reader | null = null;
  /** Counts a tuple, and makes the readers when there were enough. */
  count(attrs: CompactAttribute[], from: number, to: number): void {
    if (attrs !== this.attrs || from !== this.from || to !== this.to) { this.attrs = attrs; this.from = from; this.to = to; this.runs = 0; this.plain = this.nulls = null; }
    if (++this.runs === compileAfter) { this.plain = readerFor(attrs, from, to, false); this.nulls = readerFor(attrs, from, to, true); }
  }
}
