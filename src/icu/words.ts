// Word boundaries, after RuleBasedBreakIterator::handleNext of ICU 76.1 rbbi.cpp, Copyright (C) 2016 and later:
// Unicode, Inc. and others, Copyright (C) 1999-2016 International Business Machines Corporation. Unicode License v3.
// ICU also divides Thai, Chinese and the like with dictionaries. That is left out: those scripts have no upper case.
import { index, part } from './data.ts';

const START = 1, STOP = 0, END_OF_TEXT = 1;
export type Words = (s: string, from: number) => number;
const known = new Map<string, Words>();

/** A function that gives the end of the word, space or mark that starts at a place in a text. */
export function wordRules(locale: string): Words {
  const name = /^(fi|sv)([-_@]|$)/i.test(locale) ? 'fi_sv' : /^en[-_]us[-_](u-va-)?posix/i.test(locale) ? 'POSIX' : 'root';
  let f = known.get(name);
  if (!f) {
    const r = index.words[name], { width } = r, rows = part(r.rows), stage1 = part(r.stage1), stage2 = part(r.stage2);
    f = (s, from) => {
      let state = START, end = from, at = from;
      for (;;) {
        let category = END_OF_TEXT;
        const last = at >= s.length;
        if (!last) {
          const c = s.codePointAt(at)!;
          at += c > 0xffff ? 2 : 1;
          category = stage2[(stage1[c >> 7] << 7) | (c & 127)];
        }
        state = rows[state * width + 3 + category];
        if (rows[state * width] === 1) end = at;
        if (state === STOP || last) break;
      }
      return end > from ? end : from + (s.codePointAt(from)! > 0xffff ? 2 : 1);
    };
    known.set(name, f);
  }
  return f;
}
