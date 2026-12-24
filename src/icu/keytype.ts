// Ported from ICU 76.1 uloc_keytype.cpp and uloc.cpp, Copyright (C) 2014 and later: Unicode, Inc.
// and others, Copyright (C) 2014-2016, International Business Machines Corporation. Unicode License v3.
import { index } from './data.ts';
import { lower } from './locale.ts';

interface Type {
  legacy: string;
  bcp: string;
}

interface Key {
  legacy: string;
  bcp: string;
  /** By legacy and BCP 47 name and by aliases, all in lower case. */
  types: Map<string, Type>;
  special: string[];
}

const specials: Record<string, RegExp> = {
  CODEPOINTS: /^[0-9A-Fa-f]{4,6}(?:-[0-9A-Fa-f]{4,6})*$/,
  REORDER_CODE: /^[A-Za-z]{3,8}(?:-[A-Za-z]{3,8})*$/,
  RG_KEY_VALUE: /^[A-Za-z]{2}[Zz]{4}$/,
};

let keys: Map<string, string> | null = null;
const loaded = new Map<string, Key>();

function findKey(name: string): Key | null {
  const { keyMap, typeMap, typeAlias, bcpTypeAlias } = index.keyType;
  if (keys === null) {
    keys = new Map();
    for (const [legacy, bcp] of Object.entries(keyMap)) {
      keys.set(legacy, legacy);
      if (bcp !== '') keys.set(bcp, legacy);
    }
  }
  const legacy = keys.get(lower(name));
  if (legacy === undefined) return null;
  let key = loaded.get(legacy);
  if (key === undefined) {
    // a time zone ID has ':' for '/' in the resource
    const id = legacy === 'timezone' ? (s: string) => s.replaceAll(':', '/') : (s: string) => s;
    const bcpKey = keyMap[legacy] || legacy;
    key = { legacy, bcp: bcpKey, types: new Map(), special: [] };
    for (const [type, bcpType] of Object.entries(typeMap[legacy])) {
      if (type in specials) {
        key.special.push(type);
        continue;
      }
      const t: Type = { legacy: id(type), bcp: bcpType || id(type) };
      key.types.set(lower(t.legacy), t);
      key.types.set(lower(t.bcp), t);
      for (const [from, to] of Object.entries(typeAlias[legacy] ?? {})) if (to === t.legacy) key.types.set(lower(id(from)), t);
      for (const [from, to] of Object.entries(bcpTypeAlias[bcpKey] ?? {})) if (to === t.bcp) key.types.set(lower(from), t);
    }
    loaded.set(legacy, key);
  }
  return key;
}

// Known names, or the given one in lower case if it is well-formed; null if not.

export function toBcpKey(key: string): string | null {
  return findKey(key)?.bcp ?? (/^[A-Za-z0-9][A-Za-z]$/.test(key) ? key : null);
}

export function toLegacyKey(key: string): string | null {
  return findKey(key)?.legacy ?? (/^[A-Za-z0-9]*$/.test(key) ? lower(key) : null);
}

export function toBcpType(key: string, type: string): string | null {
  const k = findKey(key);
  const t = k?.types.get(lower(type));
  if (t) return t.bcp;
  if (k?.special.some((s) => specials[s].test(type)) || /^[A-Za-z0-9]{3,8}(?:-[A-Za-z0-9]{3,8})*$/.test(type)) return lower(type);
  return null;
}

export function toLegacyType(key: string, type: string): string | null {
  const k = findKey(key);
  const t = k?.types.get(lower(type));
  if (t) return t.legacy;
  if (k?.special.some((s) => specials[s].test(type)) || /^[A-Za-z0-9]+(?:[-_/][A-Za-z0-9]+)*$/.test(type)) return lower(type);
  return null;
}
