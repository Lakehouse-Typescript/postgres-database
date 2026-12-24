// Ported from ICU 76.1 uniset_props.cpp, ruleiter.cpp and ustring.cpp, Copyright (C) 1998 and later:
// Unicode, Inc. and others, Copyright (C) 1998-2016, International Business Machines Corporation.
// Unicode License v3.
//
// Patterns such as [a-z{ch}[:Lu:]-[\u00C0]] in collation rules. Only the characters of a set count
// there, not its strings. The properties of characters come from the regular expressions of the
// JavaScript engine; there are fewer of them than in ICU.
import { index } from './data.ts';
import { getCombiningClass, getFCD16 } from './normalizer.ts';
import { looseName, scriptCode } from './scripts.ts';

/** Sorted starts and limits of ranges of code points. */
export type UnicodeSet = number[];

const LIMIT = 0x110000;
const MAX_DEPTH = 100;
/** Of an escape sequence, after the backslash. */
const MAX_ESCAPE = 12;

export function* codePoints(set: UnicodeSet): Generator<number> {
  for (let i = 0; i < set.length; i += 2) for (let c = set[i]; c < set[i + 1]; ++c) yield c;
}

/** The code points in at least so many of the two sets. */
function combine(a: UnicodeSet, b: UnicodeSet, count: number): UnicodeSet {
  const result: UnicodeSet = [];
  let i = 0;
  let j = 0;
  let inside = false;
  while (i < a.length || j < b.length) {
    const c = Math.min(a[i] ?? LIMIT, b[j] ?? LIMIT);
    if (a[i] === c) ++i;
    if (b[j] === c) ++j;
    if ((i & 1) + (j & 1) >= count !== inside) {
      result.push(c);
      inside = !inside;
    }
  }
  return result;
}

const union = (a: UnicodeSet, b: UnicodeSet): UnicodeSet => combine(a, b, 1);
const intersection = (a: UnicodeSet, b: UnicodeSet): UnicodeSet => combine(a, b, 2);

function complement(set: UnicodeSet): UnicodeSet {
  const result = set[0] === 0 ? set.slice(1) : [0, ...set];
  if (result[result.length - 1] === LIMIT) result.pop();
  else result.push(LIMIT);
  return result;
}

// ---- properties ----

const categories = `L letter,LC casedletter,Lu uppercaseletter,Ll lowercaseletter,Lt titlecaseletter,Lm modifierletter,
Lo otherletter,M mark combiningmark,Mn nonspacingmark,Mc spacingmark,Me enclosingmark,N number,Nd decimalnumber digit,
Nl letternumber,No othernumber,P punctuation punct,Pc connectorpunctuation,Pd dashpunctuation,Ps openpunctuation,
Pe closepunctuation,Pi initialpunctuation,Pf finalpunctuation,Po otherpunctuation,S symbol,Sm mathsymbol,
Sc currencysymbol,Sk modifiersymbol,So othersymbol,Z separator,Zs spaceseparator,Zl lineseparator,
Zp paragraphseparator,C other,Cc control cntrl,Cf format,Cs surrogate,Co privateuse,Cn unassigned`;

/** Properties without a value as in regular expressions, with their other names. */
const binary = `ASCII_Hex_Digit ahex,Alphabetic alpha,Bidi_Control bidic,Bidi_Mirrored bidim,Case_Ignorable ci,Cased,
Changes_When_Casefolded cwcf,Changes_When_Casemapped cwcm,Changes_When_Lowercased cwl,
Changes_When_NFKC_Casefolded cwkcf,Changes_When_Titlecased cwt,Changes_When_Uppercased cwu,Dash,
Default_Ignorable_Code_Point di,Deprecated dep,Diacritic dia,Emoji,Emoji_Component ecomp,Emoji_Modifier emod,
Emoji_Modifier_Base ebase,Emoji_Presentation epres,Extended_Pictographic extpict,Extender ext,Grapheme_Base grbase,
Grapheme_Extend grext,Hex_Digit hex,IDS_Binary_Operator idsb,IDS_Trinary_Operator idst,ID_Continue idc,ID_Start ids,
Ideographic ideo,Join_Control joinc,Logical_Order_Exception loe,Lowercase lower,Math,Noncharacter_Code_Point nchar,
Pattern_Syntax patsyn,Pattern_White_Space patws,Quotation_Mark qmark,Radical,Regional_Indicator ri,
Sentence_Terminal sterm,Soft_Dotted sd,Terminal_Punctuation term,Unified_Ideograph uideo,Uppercase upper,
Variation_Selector vs,White_Space wspace space,XID_Continue xidc,XID_Start xids`;

/** The names of POSIX that are properties in ICU. */
const posix: Record<string, string> = {
  alnum: '[\\p{Alphabetic}\\p{Nd}]',
  blank: '[\\p{Zs}\\t]',
  graph: '[^\\p{White_Space}\\p{Cc}\\p{Cs}\\p{Cn}]',
  print: '[^\\p{Zl}\\p{Zp}\\p{Cc}\\p{Cs}\\p{Cn}]',
  xdigit: '[\\p{Nd}\\p{Hex_Digit}]',
};

function findName(table: string, name: string): string | null {
  for (const entry of table.split(/,\s*/)) {
    const [first, ...others] = entry.split(' ');
    if (looseName(first) === name || others.includes(name)) return first;
  }
  return null;
}

function rangesOf(test: (c: number) => boolean): UnicodeSet {
  const result: UnicodeSet = [];
  for (let c = 0; c <= LIMIT; ++c) if ((c < LIMIT && test(c)) !== ((result.length & 1) === 1)) result.push(c);
  return result;
}

const matching = (pattern: string): UnicodeSet => {
  const expression = new RegExp(pattern, 'u');
  return rangesOf((c) => expression.test(String.fromCodePoint(c)));
};

const matchingCategory = (name: string): UnicodeSet | null => {
  const category = findName(categories, looseName(name));
  return category === null ? null : matching('\\p{' + category + '}');
};

function matchingScript(property: string, name: string): UnicodeSet | null {
  const code = scriptCode(name);
  if (code === undefined) return null;
  // the short names of the script, one of them is known to the engine
  for (const short of Object.keys(index.scriptNames)) {
    if (short.length !== 4 || index.scriptNames[short] !== code) continue;
    try {
      return matching('\\p{' + property + '=' + short[0].toUpperCase() + short.slice(1) + '}');
    } catch {
      // the next one
    }
  }
  return [];
}

function matchingBinary(name: string): UnicodeSet | null {
  if (Object.hasOwn(posix, name)) return matching(posix[name]);
  const property = findName(binary, name);
  return property === null ? null : matching('\\p{' + property + '}');
}

function matchingProperty(name: string, value: string): UnicodeSet | null {
  if (value === '') {
    const set = matchingCategory(name) ?? matchingScript('Script', name) ?? matchingBinary(looseName(name));
    if (set !== null) return set;
    if (looseName(name) === 'any') return [0, LIMIT];
    if (looseName(name) === 'ascii') return [0, 0x80];
    if (looseName(name) === 'assigned') return matching('\\P{Cn}');
    return null;
  }
  name = looseName(name);
  value = looseName(value);
  switch (name) {
    case 'gc':
    case 'generalcategory':
    case 'gcm':
    case 'generalcategorymask':
      return matchingCategory(value);
    case 'sc':
    case 'script':
      return matchingScript('Script', value);
    case 'scx':
    case 'scriptextensions':
      return matchingScript('Script_Extensions', value);
    case 'ccc':
    case 'canonicalcombiningclass':
    case 'lccc':
    case 'leadcanonicalcombiningclass':
    case 'tccc':
    case 'trailcanonicalcombiningclass': {
      if (!/^\d+$/.test(value) || Number(value) > 255) return null;
      const cc = Number(value);
      if (name.startsWith('c')) return rangesOf((c) => getCombiningClass(c) === cc);
      const shift = name.startsWith('l') ? 8 : 0;
      return rangesOf((c) => ((getFCD16(c) >> shift) & 0xff) === cc);
    }
  }
  const set = matchingBinary(name);
  if (set !== null && ['y', 'yes', 't', 'true'].includes(value)) return set;
  if (set !== null && ['n', 'no', 'f', 'false'].includes(value)) return complement(set);
  return null;
}

// ---- patterns ----

const escapes: Record<string, number> = { a: 7, b: 8, e: 0x1b, f: 0xc, n: 0xa, r: 0xd, t: 9, v: 0xb };

class PatternError extends Error {}

const wrong = (): PatternError => new PatternError();

class PatternParser {
  private pattern: string;
  private at = 0;
  /** Was the last character written with a backslash? */
  private escaped = false;

  constructor(pattern: string) {
    this.pattern = pattern;
  }

  parseAll(): UnicodeSet {
    const set = this.parse(0);
    this.skipWhiteSpace();
    if (this.at !== this.pattern.length) throw wrong();
    return set;
  }

  private skipWhiteSpace(): void {
    while (/[\t-\r \x85\u200e\u200f\u2028\u2029]/.test(this.pattern.charAt(this.at))) ++this.at;
  }

  /** The next character other than white space, -1 at the end. */
  private next(): number {
    this.skipWhiteSpace();
    this.escaped = false;
    if (this.at === this.pattern.length) return -1;
    if (this.pattern[this.at] !== '\\') return this.codePoint();
    this.escaped = true;
    const [c, end] = unescape(this.pattern, this.at + 1, Math.min(this.at + 1 + MAX_ESCAPE, this.pattern.length));
    if (c < 0) throw wrong();
    this.at = end;
    return c;
  }

  private codePoint(): number {
    const c = this.pattern.codePointAt(this.at);
    this.at += c > 0xffff ? 2 : 1;
    return c;
  }

  /** Is this the next character, without a backslash? If so, goes on after it. */
  private skip(expected: string): boolean {
    this.skipWhiteSpace();
    if (this.pattern[this.at] !== expected) return false;
    ++this.at;
    return true;
  }

  private parse(depth: number): UnicodeSet {
    if (depth > MAX_DEPTH) throw wrong();
    this.skipWhiteSpace();
    if (this.isProperty()) return this.parseProperty();
    if (!this.skip('[')) throw wrong();
    const invert = this.skip('^');
    let set: UnicodeSet = [];
    const add = (from: number, to = from): void => {
      if (from >= 0) set = union(set, [from, to + 1]);
    };
    let last: 'none' | 'char' | 'set' = 'none';
    let lastChar = -1;
    let operator = '';
    const flush = (): void => {
      if (last === 'char') add(lastChar);
    };

    let isFirst = true;
    for (;; isFirst = false) {
      this.skipWhiteSpace();
      const isProperty = this.isProperty();
      if (isProperty || this.pattern[this.at] === '[') {
        if (last === 'char') {
          if (operator !== '') throw wrong();
          add(lastChar);
        }
        const nested = isProperty ? this.parseProperty() : this.parse(depth + 1);
        if (operator === '-') set = intersection(set, complement(nested));
        else if (operator === '&') set = intersection(set, nested);
        else set = union(set, nested);
        operator = '';
        last = 'set';
        continue;
      }

      const c = this.next();
      if (c < 0) throw wrong();
      const special = this.escaped || (isFirst && c === 0x2d) ? '' : String.fromCodePoint(c);
      if (special === ']') {
        flush();
        if (operator === '&') throw wrong();
        if (operator === '-') add(0x2d);
        break;
      }
      if (special === '-' && operator === '') {
        if (last !== 'none') {
          operator = '-';
          continue;
        }
        add(0x2d);
        if (this.skip(']')) break;
        throw wrong();
      }
      if (special === '&' && operator === '' && last === 'set') {
        operator = '&';
        continue;
      }
      if (special === '-' || special === '&' || special === '^') throw wrong();
      if (special === '{') {
        if (operator !== '') throw wrong();
        flush();
        last = 'none';
        const string: number[] = [];
        for (;;) {
          const d = this.next();
          if (d < 0) throw wrong();
          if (d === 0x7d && !this.escaped) break;
          string.push(d);
        }
        if (string.length === 1) add(string[0]);
        continue;
      }
      if (special === '$' && this.skip(']')) {
        if (operator !== '') throw wrong();
        flush();
        add(0xffff); // stands for the start or end of the text
        break;
      }

      if (last === 'char' && operator === '-') {
        if (lastChar >= c) throw wrong();
        add(lastChar, c);
        last = 'none';
        operator = '';
      } else {
        if (operator !== '') throw wrong();
        flush();
        last = 'char';
        lastChar = c;
      }
    }
    this.skipWhiteSpace();
    return invert ? complement(set) : set;
  }

  private isProperty(): boolean {
    const start = this.pattern.slice(this.at, this.at + 2);
    return start === '[:' || start === '\\p' || start === '\\P' || start === '\\N';
  }

  /** [:name:], [:^name=value:], \p{name}, \P{name=value} */
  private parseProperty(): UnicodeSet {
    const { pattern } = this;
    const start = pattern[this.at + 1];
    if (this.at + 5 > pattern.length || start === 'N') throw wrong();
    this.at += 2;
    let invert = start === 'P';
    let end: string;
    this.skipWhiteSpace();
    if (start === ':') {
      end = ':]';
      if (pattern[this.at] === '^') {
        invert = true;
        ++this.at;
      }
    } else {
      end = '}';
      if (pattern[this.at++] !== '{') throw wrong();
    }
    const close = pattern.indexOf(end, this.at);
    if (close < 0) throw wrong();
    const text = pattern.slice(this.at, close);
    const equals = text.indexOf('=');
    const set = equals < 0 ? matchingProperty(text, '') : matchingProperty(text.slice(0, equals), text.slice(equals + 1));
    if (set === null) throw wrong();
    this.at = close + end.length;
    return invert ? complement(set) : set;
  }
}

/** The character after a backslash, -1 if it is not valid, and where the escape sequence ends. */
function unescape(s: string, at: number, limit: number): [c: number, end: number] {
  const invalid: [number, number] = [-1, at];
  if (at >= limit) return invalid;
  const read = (i: number): number => {
    const c = s.codePointAt(i);
    return c > 0xffff && i + 1 >= limit ? s.charCodeAt(i) : c;
  };
  const start = s[at];
  let digits: RegExp;
  let min = 1;
  let radix = 16;
  let from = at + 1;
  let braces = false;
  if (start === 'u') {
    digits = /[\da-fA-F]{0,4}/y;
    min = 4;
  } else if (start === 'U') {
    digits = /[\da-fA-F]{0,8}/y;
    min = 8;
  } else if (start === 'x') {
    braces = from < limit && s[from] === '{';
    if (braces) ++from;
    digits = braces ? /[\da-fA-F]{0,8}/y : /[\da-fA-F]{0,2}/y;
  } else if (/[0-7]/.test(start)) {
    digits = /[0-7]{1,3}/y;
    radix = 8;
    from = at;
  } else {
    if (Object.hasOwn(escapes, start)) return [escapes[start], at + 1];
    let c = read(at);
    at += c > 0xffff ? 2 : 1;
    if (start !== 'c' || at >= limit) return [c, at];
    c = read(at);
    return [c & 0x1f, at + (c > 0xffff ? 2 : 1)];
  }
  digits.lastIndex = from;
  const [found] = digits.exec(s.slice(0, limit)) ?? [''];
  if (found.length < min) return invalid;
  let end = from + found.length;
  // ICU does not find the brace after eight digits
  if (braces && (found.length === 8 || end >= limit || s[end++] !== '}')) return invalid;
  let c = parseInt(found, radix);
  if (c >= LIMIT) return invalid;
  if ((c & ~0x3ff) === 0xd800 && end < limit) {
    // a trail surrogate may follow, also as an escape sequence
    let trail = s.charCodeAt(end);
    let trailEnd = end + 1;
    if (trail === 0x5c && trailEnd < limit) [trail, trailEnd] = unescape(s, trailEnd, Math.min(trailEnd + 11, limit));
    if ((trail & ~0x3ff) === 0xdc00) {
      c = (c << 10) + trail - 0x35fdc00;
      end = trailEnd;
    }
  }
  return [c, end];
}

/** The code points of a set, or null if the pattern is not valid. */
export function parseUnicodeSet(pattern: string): UnicodeSet | null {
  try {
    return new PatternParser(pattern).parseAll();
  } catch (error) {
    if (error instanceof PatternError) return null;
    throw error;
  }
}
