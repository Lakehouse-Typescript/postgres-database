// Ported from ICU 76.1 locdispnames.cpp and locresdata.cpp, Copyright (C) 2016 and later:
// Unicode, Inc. and others, Copyright (C) 1997-2016, International Business Machines
// Corporation. Unicode License v3. English names only.
import { index } from './data.ts';
import { IcuError, U_ILLEGAL_ARGUMENT_ERROR } from './error.ts';
import { canonicalize, getKeywordValue, getSubtags, keywordNames } from './locale.ts';

const exact = <T>(table: Record<string, T> | undefined, key: string): T | undefined =>
  table !== undefined && Object.hasOwn(table, key) ? table[key] : undefined;

// Keys are resource paths in ICU, one slash at the end does not matter.
const find = <T>(table: Record<string, T> | undefined, key: string): T | undefined =>
  exact(table, key.endsWith('/') ? key.slice(0, -1) : key);

/** A name by the given code or by the one that replaced it. */
const named = (table: Record<string, string>, current: Record<string, string>, code: string): string | undefined =>
  find(table, code) ?? find(table, exact(current, code) ?? '');

function languageName(code: string): string {
  const { Languages } = index.en;
  // a code that is a number in C's eyes has no name
  if (/^[ \t-\r]*[-+]?0*[1-9]/.test(code)) return code;
  const name = named(Languages, index.tables.currentLanguage, code);
  if (name !== undefined) return name;
  let id = code;
  try {
    id = canonicalize(code);
  } catch (e) {
    if (!(e instanceof IcuError)) throw e;
  }
  return named(Languages, index.tables.currentLanguage, exact(index.languageAlias, id) ?? id) ?? code;
}

const countryName = (code: string): string => named(index.en.Countries, index.tables.currentCountry, code) ?? code;

/** uloc_getDisplayName(id, "en") */
export function displayName(id: string): string {
  let sub;
  try {
    sub = getSubtags(id);
  } catch (e) {
    if (e instanceof IcuError) throw new IcuError(U_ILLEGAL_ARGUMENT_ERROR);
    throw e;
  }
  const { en } = index;
  const rest: string[] = [];
  if (sub.script !== '') rest.push(find(en.Scripts, sub.script) ?? sub.script);
  if (sub.region !== '') rest.push(countryName(sub.region));
  if (sub.variant !== '') rest.push(find(en.Variants, sub.variant) ?? sub.variant);
  for (const key of keywordNames(id) ?? []) {
    const value = getKeywordValue(id, key);
    const name = key === 'currency' ? find(en.Currencies, value) : find(find(en.Types, key), value);
    rest.push((find(en.Keys, key) ?? key) + '=' + (name ?? value));
  }
  const language = languageName(sub.language || 'und');
  if (rest.length === 0) return language;
  return language + ' (' + rest.join(', ').replaceAll('(', '[').replaceAll(')', ']') + ')';
}

/** uloc_getAvailable for all indexes */
export const available = (): string[] => index.available.slice();
