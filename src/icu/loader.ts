// Ported from ICU 76.1 ucol_res.cpp and uresbund.cpp, Copyright (C) 1996 and later: Unicode, Inc.
// and others, Copyright (C) 1996-2016, International Business Machines Corporation. Unicode License v3.
import { index, part, type Tailorings, text } from './data.ts';
import {
  IcuError,
  U_ILLEGAL_ARGUMENT_ERROR,
  U_MISSING_RESOURCE_ERROR,
  U_USING_DEFAULT_WARNING,
  U_USING_FALLBACK_WARNING,
  U_ZERO_ERROR,
} from './error.ts';
import { getKeywordValue, getSubtags, type Locale, lower } from './locale.ts';
import { loadNormalizer } from './normalizer.ts';
import { readTailoring, type Tailoring } from './reader.ts';

const cache = new Map<string, Tailoring>();
let cachedFor: unknown;
let rootTailoring: Tailoring;

export function getRoot(): Tailoring {
  if (cachedFor !== index) {
    loadNormalizer();
    rootTailoring = readTailoring(null, part(index.root));
    cache.clear();
    cachedFor = index;
  }
  return rootTailoring;
}

const bundle = (name: string): Tailorings | undefined => (Object.hasOwn(index.coll, name) ? index.coll[name] : undefined);

/** The name of the bundle itself or, for an alias, of its target. */
function resolve(name: string): string | undefined {
  while (bundle(name) !== undefined) {
    const { alias } = bundle(name);
    if (alias === undefined) return name;
    name = alias;
  }
  return undefined;
}

function chop(name: string): string | undefined {
  const at = name.lastIndexOf('_');
  return at < 0 ? undefined : name.slice(0, at);
}

function defaultScript(language: string, region: string): string {
  for (const name of region === '' ? [language] : [language + '_' + region, language]) {
    for (const script of Object.keys(index.defaultScript)) {
      if (index.defaultScript[script].split(' ').includes(name)) return script;
    }
  }
  return 'Latn';
}

/** Where to look next for a locale without data. */
function parentLocale(name: string, original: string): string | undefined {
  if (name === '' || name.endsWith('_')) return chop(name);
  const { language, script, region, variant } = getSubtags(name);
  if (variant !== '') return chop(name);
  if (script !== '' && region !== '') {
    return language + '_' + (defaultScript(language, region) === script ? region : script);
  }
  if (region !== '') return language + '_' + (getSubtags(original).script || defaultScript(language, region));
  return script === '' || language === '' ? undefined : language;
}

/** The bundles in which to look for the collations of a locale, without the root one. */
function bundleChain(locale: string): { names: string[]; warning: number } {
  const names: string[] = [];
  let name = locale;
  let found: string | undefined;
  let warning = U_ZERO_ERROR;
  while ((found = resolve(name === '' ? 'root' : name)) === undefined) {
    warning = U_USING_FALLBACK_WARNING;
    name = parentLocale(name, locale);
    if (name === undefined) return { names, warning: U_USING_DEFAULT_WARNING };
    if (name === '') name = 'und';
  }
  // The parents of an existing bundle come from its own data or from its name.
  name = found;
  while (found !== 'root') {
    if (found !== undefined) names.push(found);
    const cut = chop(name);
    if (cut === undefined && name !== 'nb' && name !== 'nn') break;
    name = (found === undefined ? undefined : bundle(found).parent) ?? cut ?? name;
    if (name === 'root') break;
    found = resolve(name);
  }
  return { names, warning };
}

const MAX_TYPE = 15;

/** The tailoring for a locale with the collation type, and the status that ICU gives with it. */
export function loadTailoring({ name, base }: Locale): { tailoring: Tailoring; warning: number } {
  const root = getRoot();
  if (name === '' || name === 'root') return { tailoring: root, warning: U_ZERO_ERROR };
  let type = '';
  if (name !== base) {
    type = getKeywordValue(name, 'collation');
    if (type.length > MAX_TYPE) throw new IcuError(U_ILLEGAL_ARGUMENT_ERROR);
    type = lower(type);
    if (type === 'default') type = '';
  }

  const { names, warning } = bundleChain(base);
  const bundles = [...names, 'root'];
  const defaultType = bundles.map((x) => bundle(x).default).find((x) => x !== undefined) ?? 'standard';
  if (type === '') type = defaultType;
  const tried = [type];
  for (;;) {
    const actual = bundles.find((x) => bundle(x).types !== undefined && Object.hasOwn(bundle(x).types, type));
    if (actual !== undefined) {
      return {
        tailoring: getTailoring(actual, type),
        warning:
          warning ||
          (tried.length > 1 || (actual === 'root' && names.length !== 0) ? U_USING_DEFAULT_WARNING
            : actual !== bundles[0] ? U_USING_FALLBACK_WARNING
            : U_ZERO_ERROR),
      };
    }
    // "search" for something like "searchjl", then the default type, then "standard"
    if (type.length > 6 && type.startsWith('search') && !tried.includes('search')) type = 'search';
    else if (!tried.includes(defaultType)) type = defaultType;
    else if (!tried.includes('standard')) type = 'standard';
    else return { tailoring: root, warning: warning || U_USING_DEFAULT_WARNING };
    tried.push(type);
  }
}

function getTailoring(name: string, type: string): Tailoring {
  if (name === 'root' && type === 'standard') return getRoot();
  const key = name + ' ' + type;
  let tailoring = cache.get(key);
  if (tailoring === undefined) {
    const [rules, binary] = bundle(name).types[type];
    if (binary === undefined) throw new IcuError(U_MISSING_RESOURCE_ERROR);
    tailoring = readTailoring(getRoot(), part(binary));
    if (rules !== null) tailoring.rules = text(rules);
    cache.set(key, tailoring);
  }
  return tailoring;
}

/** What ICU takes for its default locale where the environment does not say more. */
const DEFAULT_LOCALE = 'en_US_POSIX';

/** The rules of a collation type, for [import]. */
export function loadRules(locale: string, type: string): string {
  if (type.length > MAX_TYPE) throw new IcuError(U_ILLEGAL_ARGUMENT_ERROR);
  type = lower(type);
  let { names, warning } = bundleChain(locale);
  if (warning === U_USING_DEFAULT_WARNING) ({ names } = bundleChain(DEFAULT_LOCALE));
  for (const name of [...names, 'root']) {
    const { types } = bundle(name);
    if (types === undefined || !Object.hasOwn(types, type)) continue;
    const [rules] = types[type];
    if (rules !== null) return text(rules);
    break;
  }
  throw new IcuError(U_MISSING_RESOURCE_ERROR);
}
