import { setData } from './data.ts';
import * as langtag from './langtag.ts';
import * as locale from './locale.ts';
import * as names from './localenames.ts';

export { type Collator, openCollator, openRules } from './collator.ts';
export { IcuError, errorName } from './error.ts';
export { available } from './localenames.ts';
export { type Words, wordRules } from './words.ts';

export const load = (data: Uint8Array): void => setData(data);

/** uloc_toLanguageTag */
export const toLanguageTag = (id: string, strict: boolean): string =>
  locale.fromBytes(langtag.toLanguageTag(locale.toBytes(id), strict));

/** uloc_getLanguage */
export const getLanguage = (id: string): string =>
  locale.fromBytes(locale.getSubtags(locale.toBytes(id), 'language').language);

/** uloc_canonicalize */
export const canonicalize = (id: string): string => locale.fromBytes(locale.canonicalize(locale.toBytes(id)));

/** uloc_getDisplayName(id, "en"); bytes above 0x7f in unnamed parts come out as Latin-1, as in ICU. */
export const displayName = (id: string): string => names.displayName(locale.toBytes(id));
