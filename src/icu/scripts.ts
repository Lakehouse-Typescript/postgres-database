// Ported from ICU 76.1 collationruleparser.cpp and uprops.cpp, Copyright (C) 2002 and later: Unicode, Inc.
// and others, Copyright (C) 2002-2016, International Business Machines Corporation. Unicode License v3.
import { REORDER_FIRST } from './collation.ts';
import { index } from './data.ts';
import { lower } from './locale.ts';

/** Property names are compared without case, '-', '_' and white space. */
export const looseName = (name: string): string => lower(name.replace(/[-_ \t-\r]/g, ''));

/** The number of a script with any of its names. */
export function scriptCode(name: string): number | undefined {
  const loose = looseName(name);
  return Object.hasOwn(index.scriptNames, loose) ? index.scriptNames[loose] : undefined;
}

/** The reorder code of a group of characters that come before the scripts. */
export function groupCode(name: string): number | undefined {
  const i = ['space', 'punct', 'symbol', 'currency', 'digit'].indexOf(lower(name));
  return i < 0 ? undefined : REORDER_FIRST + i;
}
