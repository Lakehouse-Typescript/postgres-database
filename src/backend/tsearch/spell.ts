// spell.c
//   Normalizing word with ISpell
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
// Ispell dictionary
//
// Rules of dictionaries are defined in two files with .affix and .dict
// extensions. They are used by spell checker programs Ispell and Hunspell.
//
// An .affix file declares morphological rules to get a basic form of words.
// The format of an .affix file has different structure for Ispell and Hunspell
// dictionaries. The Hunspell format is more complicated. But when an .affix
// file is imported and compiled, it is stored in the same structure AffixNode.
//
// A .dict file stores a list of basic forms of words with references to
// affix rules. The format of a .dict file has the same structure for Ispell
// and Hunspell dictionaries.
//
// Compilation of a dictionary
//
// A compiled dictionary is stored in the IspellDict structure. Compilation of
// a dictionary is divided into the several steps:
// - NIImportDictionary() - stores each word of a .dict file in the
//   temporary Spell field.
// - NIImportAffixes() - stores affix rules of an .affix file in the
//   Affix field (not temporary) if an .affix file has the Ispell format.
//   -> NIImportOOAffixes() - stores affix rules if an .affix file has the
//    Hunspell format. The AffixData field is initialized if AF parameter
//    is defined.
// - NISortDictionary() - builds a prefix tree (Trie) from the words list
//   and stores it in the Dictionary field. The words list is got from the
//   Spell field. The AffixData field is initialized if AF parameter is not
//   defined.
// - NISortAffixes():
//   - builds a list of compound affixes from the affix list and stores it
//   in the CompoundAffix.
//   - builds prefix trees (Trie) from the affix list for prefixes and suffixes
//   and stores them in Suffix and Prefix fields.
//   The affix list is got from the Affix field.
//
// Memory management
//
// The IspellDict structure has the Spell field which is used only in compile
// time. The Spell field stores a words list. It can take a lot of memory.
// Therefore when a dictionary is compiled this field is cleared by
// NIFinishBuild().
//
// All resources which should cleared by NIFinishBuild() is initialized using
// tmpalloc() and tmpalloc0().
//
// IDENTIFICATION
//   src/backend/tsearch/spell.c
import { pg_regcomp } from '../regex/regcomp.ts';
import { pg_regerror } from '../regex/regerror.ts';
import { pg_regexec } from '../regex/regexec.ts';
import { RS_compile, RS_execute, RS_isRegis } from './regis.ts';
import { t_isalpha_cstr, tsearch_readline, tsearch_readline_begin, tsearch_readline_end } from './ts_locale.ts';
import { str_tolower } from '../utils/adt/formatting.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { pg_mb2wchar_with_len, pg_mblen_cstr } from '../utils/mb/mbutils.ts';
import { CurTransactionContext, MemoryContextDelete, MemoryContextStrdup, pnstrdup, pstrdup } from '../utils/mmgr/mcxt.ts';
import { DEFAULT_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { REG_ADVANCED, REG_NOSUB, REG_OKAY, pg_regex_t } from '../../include/regex/regex.ts';
import { BUFSIZ, ERANGE, _ISdigit, _ISprint, _ISspace } from '../../include/system.ts';
import { AFFIX, ANHRDSZ, AffixNode, AffixNodeData, CMPDAffix, CompoundAffixFlag, FF_COMPOUNDBEGIN, FF_COMPOUNDFLAG, FF_COMPOUNDFLAGMASK, FF_COMPOUNDFORBIDFLAG, FF_COMPOUNDLAST, FF_COMPOUNDMIDDLE, FF_COMPOUNDONLY, FF_COMPOUNDPERMITFLAG, FF_CROSSPRODUCT, FF_PREFIX, FF_SUFFIX, FLAGNUM_MAXSIZE, FM_CHAR, FM_LONG, FM_NUM, SPELL, SPNode, SPNodeData } from '../../include/tsearch/dicts/spell.ts';
import { tsearch_readline_state } from '../../include/tsearch/ts_locale.ts';
import { ts_copychar_cstr, ts_copychar_with_len } from '../../include/tsearch/ts_locale.inline.ts';
import { TSLexeme } from '../../include/tsearch/ts_public.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, alignDown, allocObjs, allocOf, arrDiff, charArray, copyAs, elemAt, firstOf, indexOf, memOf, memcpy, memset, newArray, newBytes, numbers, offOf, ptrOrder, ptrTo, reallocArr, reallocOf, samePtr, shr64, subArr, toInt8, typed } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { __ctype_b_loc, atoi, bsearch, errno, set_errno, strchr, strcmp, strcpy, strlen, strncmp, strstr, strtol } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, MemoryContextAlloc, palloc, palloc0, pfree } from '../../runtime/memory.ts';
import { pg_sprintf } from '../../runtime/printf.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import { check_stack_depth } from '../../runtime/sys.ts';
import type { pg_wchar } from '../../include/mb/pg_wchar.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { IspellDict } from '../../include/tsearch/dicts/spell.ts';

export const COMPACT_MAX_REQ = 1024;
export const COMPACT_ALLOC_CHUNK = 8192;
export const PAE_WAIT_MASK = 0;
export const PAE_INMASK = 1;
export const PAE_WAIT_TYPE = 6;
export const PAE_WAIT_FLAG = 7;
export const PAE_WAIT_FIND = 2;
export const PAE_WAIT_REPL = 4;
export const PAE_INFIND = 3;
export const PAE_INREPL = 5;
export const MAXNORMLEN = 256;
export const MAX_NORM = 1024;

export class SplitVar extends Struct {
  nstem: number = 0;
  lenstem: number = 0;
  stem: Arr<Ptr> = null;
  next: SplitVar = null;
  $copy(s: any): void { this.nstem = s.nstem; this.lenstem = s.lenstem; this.stem = s.stem; this.next = s.next; }
  $clear(): void { this.nstem = 0; this.lenstem = 0; this.stem = null; this.next = null; }
  static at(p: SplitVar, i: number): SplitVar { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["nstem", 0, "i32", 0], ["lenstem", 4, "i32", 0], ["stem", 8, "ptr", 0], ["next", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'spell.c';

// Initialization requires a lot of memory that's not needed
// after the initialization is done.  During initialization,
// CurrentMemoryContext is the long-lived memory context associated
// with the dictionary cache entry.  We keep the short-lived stuff
// in the Conf->buildCxt context.

/**
 * Prepare for constructing an ISpell dictionary.
 *
 * The IspellDict struct is assumed to be zeroed when allocated.
 */
export function NIStartBuild(Conf: IspellDict): void {
  // The temp context is a child of CurTransactionContext, so that it will
  // go away automatically on error.
  Conf.buildCxt = AllocSetContextCreateInternal(CurTransactionContext, $("Ispell dictionary init context"), 0, 8192, 8388608);
}

/** Clean up when dictionary construction is complete. */
export function NIFinishBuild(Conf: IspellDict): void {
  // Release no-longer-needed temp memory
  MemoryContextDelete(Conf.buildCxt);
  // Just for cleanliness, zero the now-dangling pointers
  Conf.buildCxt = null;
  Conf.Spell = null;
  Conf.firstfree = null;
  Conf.CompoundAffixFlags = null;
}

// "Compact" palloc: allocate without extra palloc overhead.
//
// Since we have no need to free the ispell data items individually, there's
// not much value in the per-chunk overhead normally consumed by palloc.
// Getting rid of it is helpful since ispell can allocate a lot of small nodes.
//
// We currently pre-zero all data allocated this way, even though some of it
// doesn't need that.  The cpalloc and cpalloc0 macros are just documentation
// to indicate which allocations actually require zeroing.

// amount to get from palloc at once

/** must be < COMPACT_ALLOC_CHUNK */
export function compact_palloc0(Conf: IspellDict, size: number): any {
  let result: any = null;
  // Should only be called during init
  // No point in this for large chunks
  if (size > COMPACT_MAX_REQ) {
    return palloc0(size);
  }
  // Keep everything maxaligned
  size = alignDown(size + 7, 8);
  // Need more space?
  if (size > Conf.avail) {
    Conf.firstfree = palloc0(COMPACT_ALLOC_CHUNK);
    Conf.avail = COMPACT_ALLOC_CHUNK;
  }
  result = Conf.firstfree;
  Conf.firstfree = Conf.firstfree.$add(size);
  Conf.avail -= size;
  return result;
}

export function cpstrdup(Conf: IspellDict, str: Ptr): Ptr {
  const res: Ptr = compact_palloc0(Conf, strlen(str) + 1);
  strcpy(res, str);
  return res;
}

/** Apply str_tolower(), producing a temporary result (in the buildCxt). */
export function lowerstr_ctx(Conf: IspellDict, src: Ptr): Ptr {
  let saveCtx: MemoryContextData = null;
  let dst: Ptr = null;
  saveCtx = MemoryContextSwitchTo(Conf.buildCxt);
  dst = str_tolower(src, strlen(src), DEFAULT_COLLATION_OID);
  MemoryContextSwitchTo(saveCtx);
  return dst;
}

export let VoidString: Ptr = $("");
export function set_VoidString(v: Ptr): Ptr { return (VoidString = v); }

export function cmpspell(s1: any, s2: any): number {
  return strcmp(s1[0].word, s2[0].word);
}

export function cmpspellaffix(s1: any, s2: any): number {
  return strcmp(s1[0].p.flag, s2[0].p.flag);
}

export function cmpcmdflag(f1: any, f2: any): number {
  const fv1: CompoundAffixFlag = f1;
  const fv2: CompoundAffixFlag = f2;
  if (fv1.flagMode === FM_NUM) {
    if (fv1.flag.i === fv2.flag.i) {
      return 0;
    }
    return fv1.flag.i > fv2.flag.i ? 1 : -1;
  }
  return strcmp(fv1.flag.s, fv2.flag.s);
}

export function findchar(str_in: Ptr, c: number): Ptr {
  let str$ = memOf(str_in), str = offOf(str_in);
  while (str$.i8[str]) {
    if (str$.u8[str] === (c & 0xff)) {
      return ptrTo(str$, str);
    }
    str += pg_mblen_cstr(ptrTo(str$, str));
  }
  return null;
}

export function findchar2(str_in: Ptr, c1: number, c2: number): Ptr {
  let str$ = memOf(str_in), str = offOf(str_in);
  while (str$.i8[str]) {
    if (str$.u8[str] === (c1 & 0xff) || str$.u8[str] === (c2 & 0xff)) {
      return ptrTo(str$, str);
    }
    str += pg_mblen_cstr(ptrTo(str$, str));
  }
  return null;
}

/** backward string compare for suffix tree operations */
export function strbcmp(s1: Ptr, s2: Ptr): number {
  let l1: number = strlen(s1) - 1 | 0;
  let l2: number = strlen(s2) - 1 | 0;
  while (l1 >= 0 && l2 >= 0) {
    if (s1.$m.u8[s1.$o + l1] < s2.$m.u8[s2.$o + l2]) {
      return -1;
    }
    if (s1.$m.u8[s1.$o + l1] > s2.$m.u8[s2.$o + l2]) {
      return 1;
    }
    l1--;
    l2--;
  }
  if (l1 < l2) {
    return -1;
  }
  if (l1 > l2) {
    return 1;
  }
  return 0;
}

export function strbncmp(s1: Ptr, s2: Ptr, count: number): number {
  let l1: number = strlen(s1) - 1 | 0;
  let l2: number = strlen(s2) - 1 | 0;
  let l: number = count | 0;
  while (l1 >= 0 && l2 >= 0 && l > 0) {
    if (s1.$m.u8[s1.$o + l1] < s2.$m.u8[s2.$o + l2]) {
      return -1;
    }
    if (s1.$m.u8[s1.$o + l1] > s2.$m.u8[s2.$o + l2]) {
      return 1;
    }
    l1--;
    l2--;
    l--;
  }
  if (l === 0) {
    return 0;
  }
  if (l1 < l2) {
    return -1;
  }
  if (l1 > l2) {
    return 1;
  }
  return 0;
}

/**
 * Compares affixes.
 * First compares the type of an affix. Prefixes should go before affixes.
 * If types are equal then compares replaceable string.
 */
export function cmpaffix(s1: any, s2: any): number {
  const a1: AFFIX = s1;
  const a2: AFFIX = s2;
  if ((a1.type | 0) < (a2.type | 0)) {
    return -1;
  }
  if ((a1.type | 0) > (a2.type | 0)) {
    return 1;
  }
  if ((a1.type | 0) === FF_PREFIX) {
    return strcmp(a1.repl, a2.repl);
  } else {
    return strbcmp(a1.repl, a2.repl);
  }
}

/**
 * Gets an affix flag from the set of affix flags (sflagset).
 *
 * Several flags can be stored in a single string. Flags can be represented by:
 * - 1 character (FM_CHAR). A character may be Unicode.
 * - 2 characters (FM_LONG). A character may be Unicode.
 * - numbers from 1 to 65000 (FM_NUM).
 *
 * Depending on the flagMode an affix string can have the following format:
 * - FM_CHAR: ABCD
 *  Here we have 4 flags: A, B, C and D
 * - FM_LONG: ABCDE*
 *  Here we have 3 flags: AB, CD and E*
 * - FM_NUM: 200,205,50
 *  Here we have 3 flags: 200, 205 and 50
 *
 * Conf: current dictionary.
 * sflagset: the set of affix flags. Returns a reference to the start of a next
 *      affix flag.
 * sflag: returns an affix flag from sflagset.
 */
export function getNextFlagFromString(Conf: IspellDict, sflagset: Arr<Ptr>, sflag_in: Ptr): void {
  let sflag$ = memOf(sflag_in), sflag = offOf(sflag_in);
  let sval: number = 0;
  const next = [null] as Arr<Ptr>;
  const sbuf: Ptr = sflagset[0];
  let maxstep: number = 0;
  let clen: number = 0;
  let stop: boolean = false;
  let met_comma: boolean = false;
  maxstep = Conf.flagMode === FM_LONG ? 2 : 1;
  while (sflagset[0].$i8(0)) {
    switch (Conf.flagMode) {
      case FM_LONG:
      case FM_CHAR:
        clen = ts_copychar_cstr(ptrTo(sflag$, sflag), sflagset[0]);
        sflag += clen;
        // Go to start of the next flag
        sflagset[0] = sflagset[0].$add(clen);
        // Check if we get all characters of flag
        maxstep--;
        stop = maxstep === 0;
        break;
      case FM_NUM:
        set_errno(0);
        sval = strtol(sflagset[0], next, 10);
        if (samePtr(sflagset[0], next[0]) || errno === ERANGE) {
          throw ereport(21, $c, 382, 'getNextFlagFromString')(errcode(22), errmsg("invalid affix flag \"%s\"", sflagset[0]));
        }
        if (sval < 0 || sval > FLAGNUM_MAXSIZE) {
          throw ereport(21, $c, 386, 'getNextFlagFromString')(errcode(22), errmsg("affix flag \"%s\" is out of range", sflagset[0]));
        }
        sflag += pg_sprintf(ptrTo(sflag$, sflag), "%0d", sval | 0);
        // Go to start of the next flag
        sflagset[0] = next[0];
        while (sflagset[0].$i8(0)) {
          if (__ctype_b_loc()[0][sflagset[0].$i8(0) & 0xff] & _ISdigit) {
            if (!met_comma) {
              throw ereport(21, $c, 399, 'getNextFlagFromString')(errcode(22), errmsg("invalid affix flag \"%s\"", sflagset[0]));
            }
            break;
          } else if (sflagset[0].$u8(0) === 44 /* ',' */) {
            if (met_comma) {
              throw ereport(21, $c, 408, 'getNextFlagFromString')(errcode(22), errmsg("invalid affix flag \"%s\"", sflagset[0]));
            }
            met_comma = true;
          } else if ((__ctype_b_loc()[0][sflagset[0].$i8(0) & 0xff] & _ISspace) === 0) {
            throw ereport(21, $c, 416, 'getNextFlagFromString')(errcode(22), errmsg("invalid character in affix flag \"%s\"", sflagset[0]));
          }
          sflagset[0] = sflagset[0].$add(pg_mblen_cstr(sflagset[0]));
        }
        stop = true;
        break;
      default:
        throw elog(21, $c, 427, 'getNextFlagFromString')("unrecognized type of Conf->flagMode: %d", Conf.flagMode);
    }
    if (stop) {
      break;
    }
  }
  if (Conf.flagMode === FM_LONG && maxstep > 0) {
    throw ereport(21, $c, 436, 'getNextFlagFromString')(errcode(22), errmsg("invalid affix flag \"%s\" with \"long\" flag value", sbuf));
  }
  sflag$.i8[sflag] = 0 /* \x0 */;
}

/**
 * Checks if the affix set Conf->AffixData[affix] contains affixflag.
 * Conf->AffixData[affix] does not contain affixflag if this flag is not used
 * actually by the .dict file.
 *
 * Conf: current dictionary.
 * affix: index of the Conf->AffixData array.
 * affixflag: the affix flag.
 *
 * Returns true if the string Conf->AffixData[affix] contains affixflag,
 * otherwise returns false.
 */
export function IsAffixFlagInUse(Conf: IspellDict, affix: number, affixflag: Ptr): boolean {
  const flagcur = [null] as Arr<Ptr>;
  if (affixflag.$m.i8[affixflag.$o] === 0) {
    return true;
  }
  flagcur[0] = Conf.AffixData[affix];
  const flag = newBytes(8192);
  while (flagcur[0].$i8(0)) {
    getNextFlagFromString(Conf, flagcur, flag);
    // Compare first affix flag in flagcur with affixflag
    if (strcmp(flag, affixflag) === 0) {
      return true;
    }
  }
  // Could not find affixflag
  return false;
}

/**
 * Adds the new word into the temporary array Spell.
 *
 * Conf: current dictionary.
 * word: new word.
 * flag: set of affix flags. Single flag can be get by getNextFlagFromString().
 */
export function NIAddSpell(Conf: IspellDict, word_: Ptr, flag: Ptr): void {
  if (Conf.nspell >= Conf.mspell) {
    if (Conf.mspell) {
      Conf.mspell = Conf.mspell * 2;
      Conf.Spell = reallocArr(Conf.Spell, "ptr", Conf.mspell * 8);
    } else {
      Conf.mspell = 20480;
      Conf.Spell = newArray(Conf.mspell, null);
    }
  }
  Conf.Spell[Conf.nspell] = allocOf(SPELL, 8 /* word */ + strlen(word_) + 1);
  strcpy(Conf.Spell[Conf.nspell].word, word_);
  Conf.Spell[Conf.nspell].p.flag = flag.$m.i8[flag.$o] !== 0 /* \x0 */ ? cpstrdup(Conf, flag) : VoidString;
  Conf.nspell++;
}

/**
 * Imports dictionary into the temporary array Spell.
 *
 * Note caller must already have applied get_tsearch_config_filename.
 *
 * Conf: current dictionary.
 * filename: path to the .dict file.
 */
export function NIImportDictionary(Conf: IspellDict, filename: Ptr): void {
  let $tmp: Ptr;
  let line: Ptr = null;
  const trst = new tsearch_readline_state();
  if (!tsearch_readline_begin(trst, filename)) {
    throw ereport(21, $c, 526, 'NIImportDictionary')(errcode(22), errmsg("could not open dictionary file \"%s\": %m", filename));
  }
  while ((line = tsearch_readline(trst)) !== null) {
    let s$: Mem = null, s = 0;
    let pstr: Ptr = null;
    // Set of affix flags
    let flag: Ptr = null;
    // Extract flag from the line
    flag = null;
    if ((s$ = memOf($tmp = findchar(line, 47 /* \x2f */)), s = offOf($tmp), $tmp)) {
      s$.i8[s++] = 0 /* \x0 */;
      flag = ptrTo(s$, s);
      while (s$.i8[s]) {
        // we allow only single encoded flags for faster works
        if (pg_mblen_cstr(ptrTo(s$, s)) === 1 && (__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISprint) !== 0 && (__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISspace) === 0) {
          s++;
        } else {
          s$.i8[s] = 0 /* \x0 */;
          break;
        }
      }
    } else {
      flag = $("");
    }
    // Remove trailing spaces
    s$ = memOf(line), s = offOf(line);
    while (s$.i8[s]) {
      if (__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISspace) {
        s$.i8[s] = 0 /* \x0 */;
        break;
      }
      s += pg_mblen_cstr(ptrTo(s$, s));
    }
    pstr = lowerstr_ctx(Conf, line);
    NIAddSpell(Conf, pstr, flag);
    pfree(pstr);
    pfree(line);
  }
  tsearch_readline_end(trst);
}

/**
 * Searches a basic form of word in the prefix tree. This word was generated
 * using an affix rule. This rule may not be presented in an affix set of
 * a basic form of word.
 *
 * For example, we have the entry in the .dict file:
 * meter/GMD
 *
 * The affix rule with the flag S:
 * SFX S   y   ies    [^aeiou]y
 * is not presented here.
 *
 * The affix rule with the flag M:
 * SFX M   0   's         .
 * is presented here.
 *
 * Conf: current dictionary.
 * word: basic form of word.
 * affixflag: affix flag, by which a basic form of word was generated.
 * flag: compound flag used to compare with StopMiddle->compoundflag.
 *
 * Returns 1 if the word was found in the prefix tree, else returns 0.
 */
export function FindWord(Conf: IspellDict, word_: Ptr, affixflag: Ptr, flag: number): number {
  let node: SPNode = Conf.Dictionary;
  let StopLow: SPNodeData = null;
  let StopHigh: SPNodeData = null;
  let StopMiddle: SPNodeData = null;
  let ptr$: Mem = memOf(word_), ptr = offOf(word_);
  flag &= FF_COMPOUNDFLAGMASK;
  while (node !== null && ptr$.u8[ptr] !== 0) {
    StopLow = firstOf(node.data);
    StopHigh = SPNodeData.at(firstOf(node.data), node.length);
    while (ptrOrder(StopLow, StopHigh) < 0) {
      StopMiddle = SPNodeData.at(StopLow, shr64(indexOf(StopHigh) - indexOf(StopLow), 1));
      if ((StopMiddle.val | 0) === ptr$.u8[ptr]) {
        if (ptr$.u8[ptr + 1] === 0 /* \x0 */ && (StopMiddle.isword | 0) !== 0) {
          if (flag === 0) {
            // The word can be formed only with another word. And
            // in the flag parameter there is not a sign that we
            // search compound words.
            if ((StopMiddle.compoundflag | 0) & FF_COMPOUNDONLY) {
              return 0;
            }
          } else if ((flag & (StopMiddle.compoundflag | 0)) === 0) {
            return 0;
          }
          // Check if this affix rule is presented in the affix set
          // with index StopMiddle->affix.
          if (IsAffixFlagInUse(Conf, StopMiddle.affix | 0, affixflag)) {
            return 1;
          }
        }
        node = StopMiddle.node;
        ptr++;
        break;
      } else if ((StopMiddle.val | 0) < ptr$.u8[ptr]) {
        StopLow = SPNodeData.at(StopMiddle, 1);
      } else {
        StopHigh = StopMiddle;
      }
    }
    if (ptrOrder(StopLow, StopHigh) >= 0) {
      break;
    }
  }
  return 0;
}

/**
 * Adds a new affix rule to the Affix field.
 *
 * Conf: current dictionary.
 * flag: affix flag ('\' in the below example).
 * flagflags: set of flags from the flagval field for this affix rule. This set
 *       is listed after '/' character in the added string (repl).
 *
 *       For example L flag in the hunspell_sample.affix:
 *       SFX \   0 Y/L [^Y]
 *
 * mask: condition for search ('[^Y]' in the above example).
 * find: stripping characters from beginning (at prefix) or end (at suffix)
 *    of the word ('0' in the above example, 0 means that there is not
 *    stripping character).
 * repl: adding string after stripping ('Y' in the above example).
 * type: FF_SUFFIX or FF_PREFIX.
 */
export function NIAddAffix(Conf: IspellDict, flag: Ptr, flagflags: number, mask: Ptr, find: Ptr, repl: Ptr, type: number): void {
  let Affix: AFFIX = null;
  if (Conf.naffixes >= Conf.maffixes) {
    if (Conf.maffixes) {
      Conf.maffixes = Conf.maffixes * 2;
      Conf.Affix = reallocOf(Conf.Affix, AFFIX, Conf.maffixes * AFFIX.$size);
    } else {
      Conf.maffixes = 16;
      Conf.Affix = allocObjs(AFFIX, Conf.maffixes);
    }
  }
  Affix = AFFIX.at(Conf.Affix, Conf.naffixes);
  // This affix rule can be applied for words with any ending
  if (strcmp(mask, $(".")) === 0 || mask.$m.i8[mask.$o] === 0 /* \x0 */) {
    Affix.issimple = 1;
    Affix.isregis = 0;
  // This affix rule will use regis to search word ending
  } else if (RS_isRegis(mask)) {
    Affix.issimple = 0;
    Affix.isregis = 1;
    RS_compile(Affix.reg.regis, type === FF_SUFFIX, mask.$m.i8[mask.$o] ? mask : VoidString);
  } else {
    // This affix rule will use regex_t to search word ending
    let masklen: number = 0;
    let wmasklen: number = 0;
    let err: number = 0;
    let wmask: Arr<pg_wchar> = null;
    let tmask: Ptr = null;
    Affix.issimple = 0;
    Affix.isregis = 0;
    tmask = MemoryContextAlloc(Conf.buildCxt, strlen(mask) + 3);
    if (type === FF_SUFFIX) {
      pg_sprintf(tmask, "%s$", mask);
    } else {
      pg_sprintf(tmask, "^%s", mask);
    }
    masklen = strlen(tmask) | 0;
    wmask = numbers(Uint32Array, masklen + 1);
    wmasklen = pg_mb2wchar_with_len(tmask, wmask, masklen);
    // The regex and all internal state created by pg_regcomp are
    // allocated in the dictionary's memory context, and will be freed
    // automatically when it is destroyed.
    Affix.reg.pregex = new pg_regex_t();
    err = pg_regcomp(Affix.reg.pregex, wmask, wmasklen, REG_ADVANCED | REG_NOSUB, DEFAULT_COLLATION_OID);
    if (err) {
      const errstr = newBytes(100);
      pg_regerror(err, Affix.reg.pregex, errstr, 100);
      throw ereport(21, $c, 750, 'NIAddAffix')(errcode(302252162), errmsg("invalid regular expression: %s", errstr));
    }
  }
  Affix.flagflags = flagflags >>> 0;
  if (((Affix.flagflags | 0) & FF_COMPOUNDONLY) !== 0 || ((Affix.flagflags | 0) & FF_COMPOUNDPERMITFLAG) !== 0) {
    if (((Affix.flagflags | 0) & FF_COMPOUNDFLAG) === 0) {
      Affix.flagflags = (Affix.flagflags | 0 | FF_COMPOUNDFLAG) >>> 0;
    }
  }
  Affix.flag = cpstrdup(Conf, flag);
  Affix.type = type >>> 0;
  Affix.find = find !== null && find.$m.i8[find.$o] !== 0 ? cpstrdup(Conf, find) : VoidString;
  if (((Affix.replen = strlen(repl) >>> 0) | 0) > 0) {
    Affix.repl = cpstrdup(Conf, repl);
  } else {
    Affix.repl = VoidString;
  }
  Conf.naffixes++;
}

// Parsing states for parse_affentry() and friends

/**
 * Parse next space-separated field of an .affix file line.
 *
 * *str is the input pointer (will be advanced past field)
 * next is where to copy the field value to, with null termination
 *
 * The buffer at "next" must be of size BUFSIZ; we truncate the input to fit.
 *
 * Returns true if we found a field, false if not.
 */
export function get_nextfield(str: Arr<Ptr>, next_in: Ptr): boolean {
  let next$ = memOf(next_in), next = offOf(next_in);
  let state_: number = PAE_WAIT_MASK;
  let avail: number = BUFSIZ;
  while (str[0].$i8(0)) {
    const clen: number = pg_mblen_cstr(str[0]);
    if (state_ === PAE_WAIT_MASK) {
      if (str[0].$u8(0) === 35 /* '#' */) {
        return false;
      } else if ((__ctype_b_loc()[0][str[0].$i8(0) & 0xff] & _ISspace) === 0) {
        if (clen < avail) {
          ts_copychar_with_len(ptrTo(next$, next), str[0], clen);
          next += clen;
          avail -= clen;
        }
        state_ = PAE_INMASK;
      }
    } else {
      // state == PAE_INMASK
      if (__ctype_b_loc()[0][str[0].$i8(0) & 0xff] & _ISspace) {
        next$.i8[next] = 0 /* \x0 */;
        return true;
      } else {
        if (clen < avail) {
          ts_copychar_with_len(ptrTo(next$, next), str[0], clen);
          next += clen;
          avail -= clen;
        }
      }
    }
    str[0] = str[0].$add(clen);
  }
  next$.i8[next] = 0 /* \x0 */;
  return state_ === PAE_INMASK; // OK if we got a nonempty field
}

/**
 * Parses entry of an .affix file of MySpell or Hunspell format.
 *
 * An .affix file entry has the following format:
 * - header
 *  <type>  <flag>  <cross_flag>  <flag_count>
 * - fields after header:
 *  <type>  <flag>  <find>  <replace>  <mask>
 *
 * str is the input line
 * field values are returned to type etc, which must be buffers of size BUFSIZ.
 *
 * Returns number of fields found; any omitted fields are set to empty strings.
 */
export function parse_ooaffentry(str_in: Ptr, type: Ptr, flag: Ptr, find: Ptr, repl: Ptr, mask: Ptr): number {
  const str = [str_in];
  let state_: number = PAE_WAIT_TYPE;
  let fields_read: number = 0;
  let valid: boolean = false;
  type.$m.i8[type.$o] = flag.$m.i8[flag.$o] = find.$m.i8[find.$o] = repl.$m.i8[repl.$o] = mask.$m.i8[mask.$o] = 0 /* \x0 */;
  while (str[0].$i8(0)) {
    switch (state_) {
      case PAE_WAIT_TYPE:
        valid = get_nextfield(str, type);
        state_ = PAE_WAIT_FLAG;
        break;
      case PAE_WAIT_FLAG:
        valid = get_nextfield(str, flag);
        state_ = PAE_WAIT_FIND;
        break;
      case PAE_WAIT_FIND:
        valid = get_nextfield(str, find);
        state_ = PAE_WAIT_REPL;
        break;
      case PAE_WAIT_REPL:
        valid = get_nextfield(str, repl);
        state_ = PAE_WAIT_MASK;
        break;
      case PAE_WAIT_MASK:
        valid = get_nextfield(str, mask);
        state_ = -1; // force loop exit
        break;
      default:
        throw elog(21, $c, 892, 'parse_ooaffentry')("unrecognized state in parse_ooaffentry: %d", state_);
        break;
    }
    if (valid) {
      fields_read++;
    } else {
      break;
    }
    // early EOL
    if (state_ < 0) {
      break;
    }
    // got all fields
  }
  return fields_read;
}

/**
 * Parses entry of an .affix file of Ispell format
 *
 * An .affix file entry has the following format:
 * <mask>  >  [-<find>,]<replace>
 *
 * Output buffers mask, find, repl must be of length BUFSIZ;
 * we truncate the input to fit.
 */
export function parse_affentry(str_in: Ptr, mask: Ptr, find: Ptr, repl: Ptr): boolean {
  let str$ = memOf(str_in), str = offOf(str_in);
  let state_: number = PAE_WAIT_MASK;
  let pmask$: Mem = memOf(mask), pmask = offOf(mask);
  let pfind$: Mem = memOf(find), pfind = offOf(find);
  let prepl$: Mem = memOf(repl), prepl = offOf(repl);
  const emask: Ptr = mask.$add(BUFSIZ);
  const efind: Ptr = find.$add(BUFSIZ);
  const erepl: Ptr = repl.$add(BUFSIZ);
  mask.$m.i8[mask.$o] = find.$m.i8[find.$o] = repl.$m.i8[repl.$o] = 0 /* \x0 */;
  while (str$.i8[str]) {
    const clen: number = pg_mblen_cstr(ptrTo(str$, str));
    if (state_ === PAE_WAIT_MASK) {
      if (str$.u8[str] === 35 /* '#' */) {
        return false;
      } else if ((__ctype_b_loc()[0][str$.i8[str] & 0xff] & _ISspace) === 0) {
        if (pmask < emask.$add(-clen).$o) {
          pmask += ts_copychar_with_len(ptrTo(pmask$, pmask), ptrTo(str$, str), clen);
        }
        state_ = PAE_INMASK;
      }
    } else if (state_ === PAE_INMASK) {
      if (str$.u8[str] === 62 /* '>' */) {
        pmask$.i8[pmask] = 0 /* \x0 */;
        state_ = PAE_WAIT_FIND;
      } else if ((__ctype_b_loc()[0][str$.i8[str] & 0xff] & _ISspace) === 0) {
        if (pmask < emask.$add(-clen).$o) {
          pmask += ts_copychar_with_len(ptrTo(pmask$, pmask), ptrTo(str$, str), clen);
        }
      }
    } else if (state_ === PAE_WAIT_FIND) {
      if (str$.u8[str] === 45 /* '-' */) {
        state_ = PAE_INFIND;
      } else if (t_isalpha_cstr(ptrTo(str$, str)) !== 0 || str$.u8[str] === 39 /* ''' */) {
        // english 's
        if (prepl < erepl.$add(-clen).$o) {
          prepl += ts_copychar_with_len(ptrTo(prepl$, prepl), ptrTo(str$, str), clen);
        }
        state_ = PAE_INREPL;
      } else if ((__ctype_b_loc()[0][str$.i8[str] & 0xff] & _ISspace) === 0) {
        throw ereport(21, $c, 970, 'parse_affentry')(errcode(22), errmsg("syntax error"));
      }
    } else if (state_ === PAE_INFIND) {
      if (str$.u8[str] === 44 /* ',' */) {
        pfind$.i8[pfind] = 0 /* \x0 */;
        state_ = PAE_WAIT_REPL;
      } else if (t_isalpha_cstr(ptrTo(str$, str))) {
        if (pfind < efind.$add(-clen).$o) {
          pfind += ts_copychar_with_len(ptrTo(pfind$, pfind), ptrTo(str$, str), clen);
        }
      } else if ((__ctype_b_loc()[0][str$.i8[str] & 0xff] & _ISspace) === 0) {
        throw ereport(21, $c, 987, 'parse_affentry')(errcode(22), errmsg("syntax error"));
      }
    } else if (state_ === PAE_WAIT_REPL) {
      if (str$.u8[str] === 45 /* '-' */) {
        break;
        // void repl
      } else if (t_isalpha_cstr(ptrTo(str$, str))) {
        if (prepl < erepl.$add(-clen).$o) {
          prepl += ts_copychar_with_len(ptrTo(prepl$, prepl), ptrTo(str$, str), clen);
        }
        state_ = PAE_INREPL;
      } else if ((__ctype_b_loc()[0][str$.i8[str] & 0xff] & _ISspace) === 0) {
        throw ereport(21, $c, 1004, 'parse_affentry')(errcode(22), errmsg("syntax error"));
      }
    } else if (state_ === PAE_INREPL) {
      if (str$.u8[str] === 35 /* '#' */) {
        prepl$.i8[prepl] = 0 /* \x0 */;
        break;
      } else if (t_isalpha_cstr(ptrTo(str$, str))) {
        if (prepl < erepl.$add(-clen).$o) {
          prepl += ts_copychar_with_len(ptrTo(prepl$, prepl), ptrTo(str$, str), clen);
        }
      } else if ((__ctype_b_loc()[0][str$.i8[str] & 0xff] & _ISspace) === 0) {
        throw ereport(21, $c, 1021, 'parse_affentry')(errcode(22), errmsg("syntax error"));
      }
    } else {
      throw elog(21, $c, 1026, 'parse_affentry')("unrecognized state in parse_affentry: %d", state_);
    }
    str += clen;
  }
  pmask$.i8[pmask] = pfind$.i8[pfind] = prepl$.i8[prepl] = 0 /* \x0 */;
  return mask.$m.i8[mask.$o] !== 0 && (find.$m.i8[find.$o] !== 0 || repl.$m.i8[repl.$o] !== 0);
}

/** Parse an affix flag written in the "num" flag mode. */
export function parseNumericAffixFlag(s: Ptr): number {
  const next = [null] as Arr<Ptr>;
  let i: number = 0;
  set_errno(0);
  i = strtol(s, next, 10);
  if (samePtr(s, next[0]) || errno === ERANGE) {
    throw ereport(21, $c, 1048, 'parseNumericAffixFlag')(errcode(22), errmsg("invalid affix flag \"%s\"", s));
  }
  if (i < 0 || i > FLAGNUM_MAXSIZE) {
    throw ereport(21, $c, 1052, 'parseNumericAffixFlag')(errcode(22), errmsg("affix flag \"%s\" is out of range", s));
  }
  return i >>> 0;
}

/**
 * Sets a Hunspell options depending on flag type.
 *
 * Conf->flagMode must already have its final value, since it decides which
 * member of the entry's union is written.  See finalizeCompoundAffixFlags().
 */
export function setCompoundAffixFlagValue(Conf: IspellDict, entry: CompoundAffixFlag, s: Ptr, val: number): void {
  if (Conf.flagMode === FM_NUM) {
    entry.flag.i = parseNumericAffixFlag(s);
  } else {
    entry.flag.s = cpstrdup(Conf, s);
  }
  entry.flagMode = Conf.flagMode;
  entry.value = val;
}

/**
 * Sets up a correspondence for the affix parameter with the affix flag.
 *
 * Conf: current dictionary.
 * s: affix flag in string.
 * val: affix parameter.
 */
export function addCompoundAffixFlagValue(Conf: IspellDict, s_in: Ptr, val: number): void {
  let s$ = memOf(s_in), s = offOf(s_in);
  let newValue: CompoundAffixFlag = null;
  let sflag$: Mem = null, sflag = 0;
  while (s$.i8[s] !== 0 && (__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISspace) !== 0) {
    s += pg_mblen_cstr(ptrTo(s$, s));
  }
  if (s$.i8[s] === 0) {
    throw ereport(21, $c, 1096, 'addCompoundAffixFlagValue')(errcode(22), errmsg("syntax error"));
  }
  const sbuf = newBytes(8192);
  // Get flag without \n
  sflag$ = memOf(sbuf), sflag = offOf(sbuf);
  while (s$.i8[s] !== 0 && (__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISspace) === 0 && s$.i8[s] !== 10 /* \xa */) {
    const clen: number = pg_mblen_cstr(ptrTo(s$, s));
    // Truncate the input to fit in BUFSIZ
    if (sflag < sbuf.$add(BUFSIZ + -clen).$o) {
      sflag += ts_copychar_with_len(ptrTo(sflag$, sflag), ptrTo(s$, s), clen);
    }
    s += clen;
  }
  sflag$.i8[sflag] = 0 /* \x0 */;
  // Resize array or allocate memory for array CompoundAffixFlag
  if (Conf.nCompoundAffixFlag >= Conf.mCompoundAffixFlag) {
    if (Conf.mCompoundAffixFlag) {
      Conf.mCompoundAffixFlag = Conf.mCompoundAffixFlag * 2;
      Conf.CompoundAffixFlags = reallocOf(Conf.CompoundAffixFlags, CompoundAffixFlag, Conf.mCompoundAffixFlag * CompoundAffixFlag.$size);
    } else {
      Conf.mCompoundAffixFlag = 10;
      Conf.CompoundAffixFlags = allocObjs(CompoundAffixFlag, Conf.mCompoundAffixFlag);
    }
  }
  newValue = CompoundAffixFlag.at(Conf.CompoundAffixFlags, Conf.nCompoundAffixFlag);
  // Only remember the flag as a string for now.  The FLAG option that says
  // how flags are spelled may appear anywhere in the affix file, including
  // after the compound flags themselves, so the final representation cannot
  // be chosen until the whole file has been read.  See
  // finalizeCompoundAffixFlags(), which fills in flagMode as well.
  //
  // The interim copy goes in the short-lived build context, since the final
  // representation may well not be a string at all.
  newValue.flag.s = MemoryContextStrdup(Conf.buildCxt, sbuf);
  newValue.value = val;
  Conf.usecompound = true;
  Conf.nCompoundAffixFlag++;
}

/**
 * Convert the compound flags collected by addCompoundAffixFlagValue() to the
 * representation implied by the flag mode the affix file ended up declaring.
 *
 * This must run before the flags are sorted or searched.  Doing the conversion
 * here rather than while reading the file makes the position of the FLAG line
 * irrelevant, which is how the flags on AF, SFX and PFX lines are already
 * treated: those are parsed in a second pass over the file, and so always use
 * the final flag mode.
 */
export function finalizeCompoundAffixFlags(Conf: IspellDict): void {
  for (let i: number = 0; i < Conf.nCompoundAffixFlag; i++) {
    const entry: CompoundAffixFlag = CompoundAffixFlag.at(Conf.CompoundAffixFlags, i);
    // Replace the interim string with the representation the flag mode
    // calls for.  In both cases the old value is read before the new one
    // is stored, so overwriting the union in place is safe.
    if (Conf.flagMode === FM_NUM) {
      entry.flag.i = parseNumericAffixFlag(entry.flag.s);
    } else {
      entry.flag.s = cpstrdup(Conf, entry.flag.s);
    }
    entry.flagMode = Conf.flagMode;
  }
}

/**
 * Returns a set of affix parameters which correspondence to the set of affix
 * flags s.
 */
export function getCompoundAffixFlagValue(Conf: IspellDict, s: Ptr): number {
  let flag: number = 0;
  let found: CompoundAffixFlag = null;
  const flagcur = [null] as Arr<Ptr>;
  if (Conf.nCompoundAffixFlag === 0) {
    return 0;
  }
  flagcur[0] = s;
  const sflag = newBytes(8192);
  const key = new CompoundAffixFlag();
  while (flagcur[0].$i8(0)) {
    getNextFlagFromString(Conf, flagcur, sflag);
    setCompoundAffixFlagValue(Conf, key, sflag, 0);
    found = bsearch(key, Conf.CompoundAffixFlags, Conf.nCompoundAffixFlag, CompoundAffixFlag.$size, cmpcmdflag);
    if (found !== null) {
      flag = (flag | found.value) >>> 0;
    }
  }
  return flag | 0;
}

/**
 * Returns a flag set using the s parameter.
 *
 * If Conf->useFlagAliases is true then the s parameter is index of the
 * Conf->AffixData array and function returns its entry.
 * Else function returns the s parameter.
 */
export function getAffixFlagSet(Conf: IspellDict, s: Ptr): Ptr {
  if (Conf.useFlagAliases && s.$m.i8[s.$o] !== 0 /* \x0 */) {
    let curaffix: number = 0;
    const end = [null] as Arr<Ptr>;
    set_errno(0);
    curaffix = strtol(s, end, 10);
    if (samePtr(s, end[0]) || errno === ERANGE) {
      throw ereport(21, $c, 1232, 'getAffixFlagSet')(errcode(22), errmsg("invalid affix alias \"%s\"", s));
    }
    if (curaffix > 0 && curaffix < Conf.nAffixData) {
      if (Conf.AffixData[curaffix] === null) {
        throw ereport(21, $c, 1239, 'getAffixFlagSet')(errcode(22), errmsg("invalid affix alias \"%s\"", s));
      }
      // Do not subtract 1 from curaffix because empty string was added
      // in NIImportOOAffixes
      return Conf.AffixData[curaffix];
    } else if (curaffix > Conf.nAffixData) {
      throw ereport(21, $c, 1250, 'getAffixFlagSet')(errcode(22), errmsg("invalid affix alias \"%s\"", s));
    }
    return VoidString;
  } else {
    return s;
  }
}

/**
 * Import an affix file that follows MySpell or Hunspell format.
 *
 * Conf: current dictionary.
 * filename: path to the .affix file.
 */
export function NIImportOOAffixes(Conf: IspellDict, filename: Ptr): void {
  let $tmp: Ptr;
  let fields_read: number = 0;
  let ptype: Ptr = null;
  let pmask: Ptr = null;
  let pfind: Ptr = null;
  let prepl: Ptr = null;
  let isSuffix: boolean = false;
  let naffix: number = 0;
  let curaffix: number = 0;
  let sflaglen: number = 0;
  let flagflags: number = 0;
  let recoded: Ptr = null;
  // read file to find any flag
  Conf.usecompound = false;
  Conf.useFlagAliases = false;
  Conf.flagMode = FM_CHAR;
  const trst = new tsearch_readline_state();
  if (!tsearch_readline_begin(trst, filename)) {
    throw ereport(21, $c, 1291, 'NIImportOOAffixes')(errcode(22), errmsg("could not open affix file \"%s\": %m", filename));
  }
  while ((recoded = tsearch_readline(trst)) !== null) {
    if (recoded.$m.i8[recoded.$o] === 0 /* \x0 */ || (__ctype_b_loc()[0][recoded.$m.i8[recoded.$o] & 0xff] & _ISspace) !== 0 || recoded.$m.u8[recoded.$o] === 35 /* '#' */) {
      pfree(recoded);
      continue;
    }
    if (strncmp(recoded, $("COMPOUNDFLAG"), strlen($("COMPOUNDFLAG"))) === 0) {
      addCompoundAffixFlagValue(Conf, recoded.$add(strlen($("COMPOUNDFLAG"))), FF_COMPOUNDFLAG);
    } else if (strncmp(recoded, $("COMPOUNDBEGIN"), strlen($("COMPOUNDBEGIN"))) === 0) {
      addCompoundAffixFlagValue(Conf, recoded.$add(strlen($("COMPOUNDBEGIN"))), FF_COMPOUNDBEGIN);
    } else if (strncmp(recoded, $("COMPOUNDLAST"), strlen($("COMPOUNDLAST"))) === 0) {
      addCompoundAffixFlagValue(Conf, recoded.$add(strlen($("COMPOUNDLAST"))), FF_COMPOUNDLAST);
    // COMPOUNDLAST and COMPOUNDEND are synonyms
    } else if (strncmp(recoded, $("COMPOUNDEND"), strlen($("COMPOUNDEND"))) === 0) {
      addCompoundAffixFlagValue(Conf, recoded.$add(strlen($("COMPOUNDEND"))), FF_COMPOUNDLAST);
    } else if (strncmp(recoded, $("COMPOUNDMIDDLE"), strlen($("COMPOUNDMIDDLE"))) === 0) {
      addCompoundAffixFlagValue(Conf, recoded.$add(strlen($("COMPOUNDMIDDLE"))), FF_COMPOUNDMIDDLE);
    } else if (strncmp(recoded, $("ONLYINCOMPOUND"), strlen($("ONLYINCOMPOUND"))) === 0) {
      addCompoundAffixFlagValue(Conf, recoded.$add(strlen($("ONLYINCOMPOUND"))), FF_COMPOUNDONLY);
    } else if (strncmp(recoded, $("COMPOUNDPERMITFLAG"), strlen($("COMPOUNDPERMITFLAG"))) === 0) {
      addCompoundAffixFlagValue(Conf, recoded.$add(strlen($("COMPOUNDPERMITFLAG"))), FF_COMPOUNDPERMITFLAG);
    } else if (strncmp(recoded, $("COMPOUNDFORBIDFLAG"), strlen($("COMPOUNDFORBIDFLAG"))) === 0) {
      addCompoundAffixFlagValue(Conf, recoded.$add(strlen($("COMPOUNDFORBIDFLAG"))), FF_COMPOUNDFORBIDFLAG);
    } else if (strncmp(recoded, $("FLAG"), strlen($("FLAG"))) === 0) {
      let s$: Mem = memOf($tmp = recoded.$add(strlen($("FLAG")))), s = offOf($tmp);
      while (s$.i8[s] !== 0 && (__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISspace) !== 0) {
        s += pg_mblen_cstr(ptrTo(s$, s));
      }
      if (s$.i8[s]) {
        if (strncmp(ptrTo(s$, s), $("long"), strlen($("long"))) === 0) {
          Conf.flagMode = FM_LONG;
        } else if (strncmp(ptrTo(s$, s), $("num"), strlen($("num"))) === 0) {
          Conf.flagMode = FM_NUM;
        } else if (strncmp(ptrTo(s$, s), $("default"), strlen($("default"))) !== 0) {
          throw ereport(21, $c, 1345, 'NIImportOOAffixes')(errcode(22), errmsg("Ispell dictionary supports only \"default\", \"long\", and \"num\" flag values"));
        }
      }
    }
    pfree(recoded);
  }
  tsearch_readline_end(trst);
  // Conf->flagMode is final now, so the compound flags can be converted
  finalizeCompoundAffixFlags(Conf);
  if (Conf.nCompoundAffixFlag > 1) {
    pg_qsort(Conf.CompoundAffixFlags, Conf.nCompoundAffixFlag, CompoundAffixFlag.$size, cmpcmdflag);
  }
  if (!tsearch_readline_begin(trst, filename)) {
    throw ereport(21, $c, 1365, 'NIImportOOAffixes')(errcode(22), errmsg("could not open affix file \"%s\": %m", filename));
  }
  const repl = newBytes(8192);
  const find = newBytes(8192);
  const mask = newBytes(8192);
  const sflag = newBytes(8192);
  const type = newBytes(8192);
  while ((recoded = tsearch_readline(trst)) !== null) {
    nextline: {
      if (recoded.$m.i8[recoded.$o] === 0 /* \x0 */ || (__ctype_b_loc()[0][recoded.$m.i8[recoded.$o] & 0xff] & _ISspace) !== 0 || recoded.$m.u8[recoded.$o] === 35 /* '#' */) {
        break nextline;
      }
      fields_read = parse_ooaffentry(recoded, type, sflag, find, repl, mask);
      if (ptype) {
        pfree(ptype);
      }
      ptype = lowerstr_ctx(Conf, type);
      // First try to parse AF parameter (alias compression)
      if (strncmp(ptype, $("af"), strlen($("af"))) === 0) {
        // First line is the number of aliases
        if (!Conf.useFlagAliases) {
          Conf.useFlagAliases = true;
          naffix = atoi(sflag);
          if (naffix <= 0) {
            throw ereport(21, $c, 1392, 'NIImportOOAffixes')(errcode(22), errmsg("invalid number of flag vector aliases"));
          }
          // Also reserve place for empty flag set
          naffix++;
          Conf.AffixData = newArray(naffix, null);
          Conf.lenAffixData = Conf.nAffixData = naffix;
          // Add empty flag set into AffixData
          Conf.AffixData[curaffix] = VoidString;
          curaffix++;
        } else {
          // Other lines are aliases
          if (curaffix < naffix) {
            Conf.AffixData[curaffix] = cpstrdup(Conf, sflag);
            curaffix++;
          } else {
            throw ereport(21, $c, 1415, 'NIImportOOAffixes')(errcode(22), errmsg("number of aliases exceeds specified number %d", naffix - 1));
          }
        }
        break nextline;
      }
      // Else try to parse prefixes and suffixes
      if (fields_read < 4 || strncmp(ptype, $("sfx"), strlen($("sfx"))) !== 0 && strncmp(ptype, $("pfx"), strlen($("pfx"))) !== 0) {
        break nextline;
      }
      sflaglen = strlen(sflag) | 0;
      if (sflaglen === 0 || sflaglen > 1 && Conf.flagMode === FM_CHAR || sflaglen > 2 && Conf.flagMode === FM_LONG) {
        break nextline;
      }
      // Affix header. For example:
      // SFX \ N 1
      if (fields_read === 4) {
        isSuffix = strncmp(ptype, $("sfx"), strlen($("sfx"))) === 0;
        if (find.$m.u8[find.$o] === 121 /* 'y' */ || find.$m.u8[find.$o] === 89 /* 'Y' */) {
          flagflags = FF_CROSSPRODUCT;
        } else {
          flagflags = 0;
        }
      } else {
        // Affix fields. For example:
        // SFX \   0  Y/L [^Y]
        let ptr: Ptr = null;
        let aflg: number = 0;
        // Get flags after '/' (flags are case sensitive)
        if ((ptr = strchr(repl, 47 /* \x2f */)) !== null) {
          aflg |= getCompoundAffixFlagValue(Conf, getAffixFlagSet(Conf, ptr.$add(1)));
        }
        // Get lowercased version of string before '/'
        prepl = lowerstr_ctx(Conf, repl);
        if ((ptr = strchr(prepl, 47 /* \x2f */)) !== null) {
          ptr.$m.i8[ptr.$o] = 0 /* \x0 */;
        }
        pfind = lowerstr_ctx(Conf, find);
        pmask = lowerstr_ctx(Conf, mask);
        if (find.$m.u8[find.$o] === 48 /* '0' */) {
          pfind.$m.i8[pfind.$o] = 0 /* \x0 */;
        }
        if (repl.$m.u8[repl.$o] === 48 /* '0' */) {
          prepl.$m.i8[prepl.$o] = 0 /* \x0 */;
        }
        NIAddAffix(Conf, sflag, toInt8(flagflags | aflg), pmask, pfind, prepl, isSuffix ? FF_SUFFIX : FF_PREFIX);
        pfree(prepl);
        pfree(pfind);
        pfree(pmask);
      }
    }
    pfree(recoded);
  }
  tsearch_readline_end(trst);
  if (ptype) {
    pfree(ptype);
  }
  // Reject incomplete AF alias table.
  if (Conf.useFlagAliases && curaffix !== naffix) {
    throw ereport(21, $c, 1489, 'NIImportOOAffixes')(errcode(22), errmsg("number of aliases is less than specified number %d", naffix - 1));
  }
}

/**
 * import affixes
 *
 * Note caller must already have applied get_tsearch_config_filename
 *
 * This function is responsible for parsing ispell ("old format") affix files.
 * If we realize that the file contains new-format commands, we pass off the
 * work to NIImportOOAffixes(), which will re-read the whole file.
 */
export function NIImportAffixes(Conf: IspellDict, filename: Ptr): void {
  let $tmp: Ptr;
  let pstr: Ptr = null;
  let flag: Ptr;
  let mask: Ptr;
  let find: Ptr;
  let repl: Ptr;
  let s$: Mem = null, s = 0;
  let suffixes: boolean = false;
  let prefixes: boolean = false;
  let flagflags: number = 0;
  let trst: tsearch_readline_state;
  let oldformat: boolean = false;
  let recoded: Ptr = null;
  isnewformat: {
    pstr = null;
    flag = newBytes(8192);
    mask = newBytes(8192);
    find = newBytes(8192);
    repl = newBytes(8192);
    suffixes = false;
    prefixes = false;
    flagflags = 0;
    trst = new tsearch_readline_state();
    oldformat = false;
    recoded = null;
    flag.$m.i8[flag.$o] = 0 /* \x0 */; // no flag seen yet
    if (!tsearch_readline_begin(trst, filename)) {
      throw ereport(21, $c, 1523, 'NIImportAffixes')(errcode(22), errmsg("could not open affix file \"%s\": %m", filename));
    }
    Conf.usecompound = false;
    Conf.useFlagAliases = false;
    Conf.flagMode = FM_CHAR;
    while ((recoded = tsearch_readline(trst)) !== null) {
      nextline: {
        pstr = str_tolower(recoded, strlen(recoded), DEFAULT_COLLATION_OID);
        // Skip comments and empty lines
        if (pstr.$m.i8[pstr.$o] === 35 /* '#' */ || pstr.$m.i8[pstr.$o] === 10 /* \xa */) {
          break nextline;
        }
        if (strncmp(pstr, $("compoundwords"), strlen($("compoundwords"))) === 0) {
          // Find case-insensitive L flag in non-lowercased string
          s$ = memOf($tmp = findchar2(recoded, 108 /* 'l' */, 76 /* 'L' */)), s = offOf($tmp);
          if (s$ !== null) {
            while (s$.i8[s] !== 0 && (__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISspace) === 0) {
              s += pg_mblen_cstr(ptrTo(s$, s));
            }
            while (s$.i8[s] !== 0 && (__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISspace) !== 0) {
              s += pg_mblen_cstr(ptrTo(s$, s));
            }
            if (s$.i8[s] !== 0 && pg_mblen_cstr(ptrTo(s$, s)) === 1) {
              addCompoundAffixFlagValue(Conf, ptrTo(s$, s), FF_COMPOUNDFLAG);
              Conf.usecompound = true;
            }
            oldformat = true;
            break nextline;
          }
        }
        if (strncmp(pstr, $("suffixes"), strlen($("suffixes"))) === 0) {
          suffixes = true;
          prefixes = false;
          oldformat = true;
          break nextline;
        }
        if (strncmp(pstr, $("prefixes"), strlen($("prefixes"))) === 0) {
          suffixes = false;
          prefixes = true;
          oldformat = true;
          break nextline;
        }
        if (strncmp(pstr, $("flag"), strlen($("flag"))) === 0) {
          s$ = memOf($tmp = recoded.$add(4)), s = offOf($tmp); // we need non-lowercased string
          flagflags = 0;
          while (s$.i8[s] !== 0 && (__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISspace) !== 0) {
            s += pg_mblen_cstr(ptrTo(s$, s));
          }
          if (s$.i8[s] === 42 /* \x2a */) {
            flagflags |= FF_CROSSPRODUCT;
            s++;
          } else if (s$.i8[s] === 126 /* '~' */) {
            flagflags |= FF_COMPOUNDONLY;
            s++;
          }
          if (s$.i8[s] === 92 /* '\' */) {
            s++;
          }
          // An old-format flag is a single ASCII character; we expect it to
          // be followed by EOL, whitespace, or ':'.  Otherwise this is a
          // new-format flag command.
          if (s$.i8[s] !== 0 && pg_mblen_cstr(ptrTo(s$, s)) === 1) {
            flag.$m.i8[flag.$o] = s$.i8[s++];
            flag.$m.i8[flag.$o + 1] = 0 /* \x0 */;
            if (s$.i8[s] === 0 /* \x0 */ || s$.i8[s] === 35 /* '#' */ || s$.i8[s] === 10 /* \xa */ || s$.i8[s] === 58 /* ':' */ || (__ctype_b_loc()[0][s$.i8[s] & 0xff] & _ISspace) !== 0) {
              oldformat = true;
              break nextline;
            }
          }
          break isnewformat;
        }
        if (strncmp(recoded, $("COMPOUNDFLAG"), strlen($("COMPOUNDFLAG"))) === 0 || strncmp(recoded, $("COMPOUNDMIN"), strlen($("COMPOUNDMIN"))) === 0 || strncmp(recoded, $("PFX"), strlen($("PFX"))) === 0 || strncmp(recoded, $("SFX"), strlen($("SFX"))) === 0) {
          break isnewformat;
        }
        if (!suffixes && !prefixes) {
          break nextline;
        }
        if (!parse_affentry(pstr, mask, find, repl)) {
          break nextline;
        }
        NIAddAffix(Conf, flag, flagflags, mask, find, repl, suffixes ? FF_SUFFIX : FF_PREFIX);
      }
      pfree(recoded);
      pfree(pstr);
    }
    tsearch_readline_end(trst);
    // The old file format has no FLAG command, so the mode is still FM_CHAR
    // here, but the flags collected above must be converted all the same.
    finalizeCompoundAffixFlags(Conf);
    return;
  }
  if (oldformat) {
    throw ereport(21, $c, 1644, 'NIImportAffixes')(errcode(22), errmsg("affix file contains both old-style and new-style commands"));
  }
  tsearch_readline_end(trst);
  NIImportOOAffixes(Conf, filename);
}

/**
 * Merges two affix flag sets and stores a new affix flag set into
 * Conf->AffixData.
 *
 * Returns index of a new affix flag set.
 */
export function MergeAffix(Conf: IspellDict, a1: number, a2: number): number {
  let ptr$: Arr<Ptr> = null, ptr = 0;
  // Do not merge affix flags if one of affix flags is empty
  if (Conf.AffixData[a1].$i8(0) === 0 /* \x0 */) {
    return a2;
  } else if (Conf.AffixData[a2].$i8(0) === 0 /* \x0 */) {
    return a1;
  }
  // Double the size of AffixData if there's not enough space
  if (Conf.nAffixData + 1 >= Conf.lenAffixData) {
    Conf.lenAffixData = Conf.lenAffixData * 2;
    Conf.AffixData = reallocArr(Conf.AffixData, "ptr", 8 * Conf.lenAffixData);
  }
  ptr$ = Conf.AffixData, ptr = Conf.nAffixData;
  if (Conf.flagMode === FM_NUM) {
    const p: Ptr = compact_palloc0(Conf, strlen(Conf.AffixData[a1]) + strlen(Conf.AffixData[a2]) + 1 + 1); // comma
    // \0
    pg_sprintf(p, "%s,%s", Conf.AffixData[a1], Conf.AffixData[a2]);
    ptr$[ptr] = p;
  } else {
    const p: Ptr = compact_palloc0(Conf, strlen(Conf.AffixData[a1]) + strlen(Conf.AffixData[a2]) + 1); // \0
    pg_sprintf(p, "%s%s", Conf.AffixData[a1], Conf.AffixData[a2]);
    ptr$[ptr] = p;
  }
  ptr++;
  ptr$[ptr] = null;
  Conf.nAffixData++;
  return Conf.nAffixData - 1;
}

/**
 * Returns a set of affix parameters which correspondence to the set of affix
 * flags with the given index.
 */
export function makeCompoundFlags(Conf: IspellDict, affix: number): number {
  return (getCompoundAffixFlagValue(Conf, Conf.AffixData[affix]) & FF_COMPOUNDFLAGMASK) >>> 0;
}

/**
 * Makes a prefix tree for the given level.
 *
 * Conf: current dictionary.
 * low: lower index of the Conf->Spell array.
 * high: upper index of the Conf->Spell array.
 * level: current prefix tree level.
 */
export function mkSPNode(Conf: IspellDict, low: number, high: number, level: number): SPNode {
  let i: number = 0;
  let nchar: number = 0;
  let lastchar: number = 0 /* \x0 */;
  let rs: SPNode = null;
  let data: SPNodeData = null;
  let lownew: number = low;
  for (i = low; i < high; i++) {
    if (Conf.Spell[i].p.d.len > level && lastchar !== Conf.Spell[i].word.$i8(level)) {
      nchar++;
      lastchar = Conf.Spell[i].word.$i8(level);
    }
  }
  if (nchar === 0) {
    return null;
  }
  rs = allocOf(SPNode, 8 /* data */ + nchar * SPNodeData.$size);
  rs.length = nchar >>> 0;
  data = firstOf(rs.data);
  lastchar = 0 /* \x0 */;
  for (i = low; i < high; i++) {
    if (Conf.Spell[i].p.d.len > level) {
      if (lastchar !== Conf.Spell[i].word.$i8(level)) {
        if (lastchar) {
          // Next level of the prefix tree
          data.node = mkSPNode(Conf, lownew, i, level + 1);
          lownew = i;
          data = SPNodeData.at(data, 1);
        }
        lastchar = Conf.Spell[i].word.$i8(level);
      }
      data.val = Conf.Spell[i].word.$u8(level);
      if (Conf.Spell[i].p.d.len === level + 1) {
        let clearCompoundOnly: boolean = false;
        if ((data.isword | 0) !== 0 && (data.affix | 0) !== Conf.Spell[i].p.d.affix) {
          // MergeAffix called a few times. If one of word is
          // allowed to be in compound word and another isn't, then
          // clear FF_COMPOUNDONLY flag.
          clearCompoundOnly = ((FF_COMPOUNDONLY & (data.compoundflag | 0)) >>> 0 & makeCompoundFlags(Conf, Conf.Spell[i].p.d.affix)) >>> 0 ? false : true;
          data.affix = MergeAffix(Conf, data.affix | 0, Conf.Spell[i].p.d.affix) >>> 0;
        } else {
          data.affix = Conf.Spell[i].p.d.affix >>> 0;
        }
        data.isword = 1;
        data.compoundflag = makeCompoundFlags(Conf, data.affix | 0);
        if (((data.compoundflag | 0) & FF_COMPOUNDONLY) !== 0 && ((data.compoundflag | 0) & FF_COMPOUNDFLAG) === 0) {
          data.compoundflag = (data.compoundflag | 0 | FF_COMPOUNDFLAG) >>> 0;
        }
        if (clearCompoundOnly) {
          data.compoundflag = ((data.compoundflag | 0) & ~FF_COMPOUNDONLY) >>> 0;
        }
      }
    }
  }
  // Next level of the prefix tree
  data.node = mkSPNode(Conf, lownew, high, level + 1);
  return rs;
}

/**
 * Builds the Conf->Dictionary tree and AffixData from the imported dictionary
 * and affixes.
 */
export function NISortDictionary(Conf: IspellDict): void {
  let i: number = 0;
  let naffix: number = 0;
  let curaffix: number = 0;
  // compress affixes
  // If we use flag aliases then we need to use Conf->AffixData filled in
  // the NIImportOOAffixes().
  if (Conf.useFlagAliases) {
    for (i = 0; i < Conf.nspell; i++) {
      const end = [null] as Arr<Ptr>;
      if (Conf.Spell[i].p.flag.$i8(0) !== 0 /* \x0 */) {
        set_errno(0);
        curaffix = strtol(Conf.Spell[i].p.flag, end, 10);
        if (samePtr(Conf.Spell[i].p.flag, end[0]) || errno === ERANGE) {
          throw ereport(21, $c, 1832, 'NISortDictionary')(errcode(22), errmsg("invalid affix alias \"%s\"", Conf.Spell[i].p.flag));
        }
        if (curaffix < 0 || curaffix >= Conf.nAffixData) {
          throw ereport(21, $c, 1837, 'NISortDictionary')(errcode(22), errmsg("invalid affix alias \"%s\"", Conf.Spell[i].p.flag));
        }
        if (end[0].$i8(0) !== 0 /* \x0 */ && (__ctype_b_loc()[0][end[0].$i8(0) & 0xff] & _ISdigit) === 0 && (__ctype_b_loc()[0][end[0].$i8(0) & 0xff] & _ISspace) === 0) {
          throw ereport(21, $c, 1842, 'NISortDictionary')(errcode(22), errmsg("invalid affix alias \"%s\"", Conf.Spell[i].p.flag));
        }
      } else {
        // If Conf->Spell[i]->p.flag is empty, then get empty value of
        // Conf->AffixData (0 index).
        curaffix = 0;
      }
      Conf.Spell[i].p.d.affix = curaffix | 0;
      Conf.Spell[i].p.d.len = strlen(Conf.Spell[i].word) | 0;
    }
  } else {
    // Otherwise fill Conf->AffixData here
    // Count the number of different flags used in the dictionary
    pg_qsort(Conf.Spell, Conf.nspell, 8, cmpspellaffix);
    naffix = 0;
    for (i = 0; i < Conf.nspell; i++) {
      if (i === 0 || strcmp(Conf.Spell[i].p.flag, Conf.Spell[i - 1].p.flag) !== 0) {
        naffix++;
      }
    }
    // Fill in Conf->AffixData with the affixes that were used in the
    // dictionary. Replace textual flag-field of Conf->Spell entries with
    // indexes into Conf->AffixData array.
    Conf.AffixData = newArray(naffix, null);
    curaffix = -1;
    for (i = 0; i < Conf.nspell; i++) {
      if (i === 0 || strcmp(Conf.Spell[i].p.flag, Conf.AffixData[curaffix]) !== 0) {
        curaffix++;
        Conf.AffixData[curaffix] = cpstrdup(Conf, Conf.Spell[i].p.flag);
      }
      Conf.Spell[i].p.d.affix = curaffix | 0;
      Conf.Spell[i].p.d.len = strlen(Conf.Spell[i].word) | 0;
    }
    Conf.lenAffixData = Conf.nAffixData = naffix;
  }
  // Start build a prefix tree
  pg_qsort(Conf.Spell, Conf.nspell, 8, cmpspell);
  Conf.Dictionary = mkSPNode(Conf, 0, Conf.nspell, 0);
}

/**
 * Makes a prefix tree for the given level using the repl string of an affix
 * rule. Affixes with empty replace string do not include in the prefix tree.
 * This affixes are included by mkVoidAffix().
 *
 * Conf: current dictionary.
 * low: lower index of the Conf->Affix array.
 * high: upper index of the Conf->Affix array.
 * level: current prefix tree level.
 * type: FF_SUFFIX or FF_PREFIX.
 */
export function mkANode(Conf: IspellDict, low: number, high: number, level: number, type: number): AffixNode {
  let i: number = 0;
  let nchar: number = 0;
  let lastchar: number = 0 /* \x0 */;
  let rs: AffixNode = null;
  let data: AffixNodeData = null;
  let lownew: number = low;
  let naff: number = 0;
  let aff: Arr<AFFIX> = null;
  for (i = low; i < high; i++) {
    if ((AFFIX.at(Conf.Affix, i).replen | 0) > level && lastchar !== AFFIX.at(Conf.Affix, i).repl.$u8(type === 0 ? level : (AFFIX.at(Conf.Affix, i).replen | 0) - 1 - level)) {
      nchar++;
      lastchar = AFFIX.at(Conf.Affix, i).repl.$u8(type === 0 ? level : (AFFIX.at(Conf.Affix, i).replen | 0) - 1 - level);
    }
  }
  if (nchar === 0) {
    return null;
  }
  aff = newArray(high - low + 1, null);
  naff = 0;
  rs = allocOf(AffixNode, 8 /* data */ + nchar * AffixNodeData.$size);
  rs.length = nchar >>> 0;
  data = firstOf(rs.data);
  lastchar = 0 /* \x0 */;
  for (i = low; i < high; i++) {
    if ((AFFIX.at(Conf.Affix, i).replen | 0) > level) {
      if (lastchar !== AFFIX.at(Conf.Affix, i).repl.$u8(type === 0 ? level : (AFFIX.at(Conf.Affix, i).replen | 0) - 1 - level)) {
        if (lastchar) {
          // Next level of the prefix tree
          data.node = mkANode(Conf, lownew, i, level + 1, type);
          if (naff) {
            data.naff = naff >>> 0;
            data.aff = newArray(naff, null);
            copyAs(data.aff, "ptr", aff, "ptr", 8 * naff);
            naff = 0;
          }
          data = AffixNodeData.at(data, 1);
          lownew = i;
        }
        lastchar = AFFIX.at(Conf.Affix, i).repl.$u8(type === 0 ? level : (AFFIX.at(Conf.Affix, i).replen | 0) - 1 - level);
      }
      data.val = AFFIX.at(Conf.Affix, i).repl.$u8(type === 0 ? level : (AFFIX.at(Conf.Affix, i).replen | 0) - 1 - level);
      if ((AFFIX.at(Conf.Affix, i).replen | 0) === level + 1) {
        // affix stopped
        aff[naff++] = AFFIX.at(Conf.Affix, i);
      }
    }
  }
  // Next level of the prefix tree
  data.node = mkANode(Conf, lownew, high, level + 1, type);
  if (naff) {
    data.naff = naff >>> 0;
    data.aff = newArray(naff, null);
    copyAs(data.aff, "ptr", aff, "ptr", 8 * naff);
    naff = 0;
  }
  pfree(aff);
  return rs;
}

/**
 * Makes the root void node in the prefix tree. The root void node is created
 * for affixes which have empty replace string ("repl" field).
 */
export function mkVoidAffix(Conf: IspellDict, issuffix: boolean, startsuffix: number): void {
  let i: number = 0;
  let cnt: number = 0;
  const start: number = issuffix ? startsuffix : 0;
  const end: number = issuffix ? Conf.naffixes : startsuffix;
  const Affix: AffixNode = allocOf(AffixNode, ANHRDSZ + AffixNodeData.$size);
  Affix.length = 1;
  Affix.isvoid = 1;
  if (issuffix) {
    firstOf(Affix.data).node = Conf.Suffix;
    Conf.Suffix = Affix;
  } else {
    firstOf(Affix.data).node = Conf.Prefix;
    Conf.Prefix = Affix;
  }
  // Count affixes with empty replace string
  for (i = start; i < end; i++) {
    if ((AFFIX.at(Conf.Affix, i).replen | 0) === 0) {
      cnt++;
    }
  }
  // There is not affixes with empty replace string
  if (cnt === 0) {
    return;
  }
  firstOf(Affix.data).aff = newArray(cnt, null);
  firstOf(Affix.data).naff = cnt >>> 0;
  cnt = 0;
  for (i = start; i < end; i++) {
    if ((AFFIX.at(Conf.Affix, i).replen | 0) === 0) {
      firstOf(Affix.data).aff[cnt] = AFFIX.at(Conf.Affix, i);
      cnt++;
    }
  }
}

/**
 * Checks if the affixflag is used by dictionary. Conf->AffixData does not
 * contain affixflag if this flag is not used actually by the .dict file.
 *
 * Conf: current dictionary.
 * affixflag: affix flag.
 *
 * Returns true if the Conf->AffixData array contains affixflag, otherwise
 * returns false.
 */
export function isAffixInUse(Conf: IspellDict, affixflag: Ptr): boolean {
  let i: number = 0;
  for (i = 0; i < Conf.nAffixData; i++) {
    if (IsAffixFlagInUse(Conf, i, affixflag)) {
      return true;
    }
  }
  return false;
}

/** Builds Conf->Prefix and Conf->Suffix trees from the imported affixes. */
export function NISortAffixes(Conf: IspellDict): void {
  let Affix: AFFIX = null;
  let i: number = 0;
  let ptr: CMPDAffix = null;
  let firstsuffix: number = Conf.naffixes;
  if (Conf.naffixes === 0) {
    return;
  }
  // Store compound affixes in the Conf->CompoundAffix array
  if (Conf.naffixes > 1) {
    pg_qsort(Conf.Affix, Conf.naffixes, AFFIX.$size, cmpaffix);
  }
  // +1 for terminator
  Conf.CompoundAffix = ptr = allocObjs(CMPDAffix, Conf.naffixes + 1);
  ptr.affix = null;
  for (i = 0; i < Conf.naffixes; i++) {
    Affix = AFFIX.at(Conf.Affix, i);
    if ((Affix.type | 0) === FF_SUFFIX && i < firstsuffix) {
      firstsuffix = i | 0;
    }
    if (((Affix.flagflags | 0) & FF_COMPOUNDFLAG) !== 0 && (Affix.replen | 0) > 0 && isAffixInUse(Conf, Affix.flag)) {
      const issuffix: boolean = (Affix.type | 0) === FF_SUFFIX;
      if (ptr === Conf.CompoundAffix || issuffix !== CMPDAffix.at(ptr, -1).issuffix || strbncmp(CMPDAffix.at(ptr, -1).affix, Affix.repl, CMPDAffix.at(ptr, -1).len) !== 0) {
        // leave only unique and minimal suffixes
        ptr.affix = Affix.repl;
        ptr.len = Affix.replen | 0;
        ptr.issuffix = issuffix;
        ptr = CMPDAffix.at(ptr, 1);
      }
    }
  }
  ptr.affix = null;
  Conf.CompoundAffix = reallocOf(Conf.CompoundAffix, CMPDAffix, CMPDAffix.$size * (indexOf(ptr) - indexOf(Conf.CompoundAffix) + 1));
  // Start build a prefix tree
  Conf.Prefix = mkANode(Conf, 0, firstsuffix, 0, FF_PREFIX);
  Conf.Suffix = mkANode(Conf, firstsuffix, Conf.naffixes, 0, FF_SUFFIX);
  mkVoidAffix(Conf, true, firstsuffix);
  mkVoidAffix(Conf, false, firstsuffix);
}

export function FindAffixes(node: AffixNode, word_: Ptr, wrdlen: number, level: Arr<number>, type: number): AffixNodeData {
  let StopLow: AffixNodeData = null;
  let StopHigh: AffixNodeData = null;
  let StopMiddle: AffixNodeData = null;
  let symbol_: number = 0;
  if (node.isvoid) {
    // search void affixes
    if (firstOf(node.data).naff) {
      return firstOf(node.data);
    }
    node = firstOf(node.data).node;
  }
  while (node !== null && level[0] < wrdlen) {
    StopLow = firstOf(node.data);
    StopHigh = AffixNodeData.at(firstOf(node.data), node.length | 0);
    while (ptrOrder(StopLow, StopHigh) < 0) {
      StopMiddle = AffixNodeData.at(StopLow, shr64(indexOf(StopHigh) - indexOf(StopLow), 1));
      symbol_ = word_.$m.u8[word_.$o + (type === 0 ? level[0] : wrdlen - 1 - level[0])];
      if ((StopMiddle.val | 0) === symbol_) {
        level[0]++;
        if (StopMiddle.naff) {
          return StopMiddle;
        }
        node = StopMiddle.node;
        break;
      } else if ((StopMiddle.val | 0) < symbol_) {
        StopLow = AffixNodeData.at(StopMiddle, 1);
      } else {
        StopHigh = StopMiddle;
      }
    }
    if (ptrOrder(StopLow, StopHigh) >= 0) {
      break;
    }
  }
  return null;
}

/**
 * Checks to see if affix applies to word, transforms word if so.
 * The transformation consists of replacing Affix->replen leading or
 * trailing bytes with the Affix->find string.
 *
 * word: input word
 * len: length of input word
 * Affix: affix to consider
 * flagflags: context flags showing whether we are handling a compound word
 * newword: output buffer (MUST be of length 2 * MAXNORMLEN)
 * baselen: input/output argument
 *
 * If baselen isn't NULL, then *baselen is used to return the length of
 * the non-changed part of the word when applying a suffix, and is used
 * to detect whether the input contained only a prefix and suffix when
 * later applying a prefix.
 *
 * Returns newword on success, or NULL if the affix can't be applied.
 * On success, the modified word is stored into newword.
 */
export function CheckAffix(word_: Ptr, len: number, Affix: AFFIX, flagflags: number, newword: Ptr, baselen: Arr<number>): Ptr {
  let keeplen: number = 0;
  let findlen: number = 0;
  // Check compound allow flags
  if (flagflags === 0) {
    if ((Affix.flagflags | 0) & FF_COMPOUNDONLY) {
      return null;
    }
  } else if (flagflags & FF_COMPOUNDBEGIN) {
    if ((Affix.flagflags | 0) & FF_COMPOUNDFORBIDFLAG) {
      return null;
    }
    if (((Affix.flagflags | 0) & FF_COMPOUNDBEGIN) === 0) {
      if ((Affix.type | 0) === FF_SUFFIX) {
        return null;
      }
    }
  } else if (flagflags & FF_COMPOUNDMIDDLE) {
    if (((Affix.flagflags | 0) & FF_COMPOUNDMIDDLE) === 0 || ((Affix.flagflags | 0) & FF_COMPOUNDFORBIDFLAG) !== 0) {
      return null;
    }
  } else if (flagflags & FF_COMPOUNDLAST) {
    if ((Affix.flagflags | 0) & FF_COMPOUNDFORBIDFLAG) {
      return null;
    }
    if (((Affix.flagflags | 0) & FF_COMPOUNDLAST) === 0) {
      if ((Affix.type | 0) === FF_PREFIX) {
        return null;
      }
    }
  }
  // Protect against output buffer overrun (len < Affix->replen would be
  // caller error, but check anyway)
  if (len < Affix.replen) {
    return null;
  }
  keeplen = len - Affix.replen; // how much of word we will keep
  findlen = strlen(Affix.find);
  if (keeplen + findlen >= 2 * MAXNORMLEN) {
    return null;
  }
  // make replace pattern of affix
  if ((Affix.type | 0) === FF_SUFFIX) {
    memcpy(newword, word_, keeplen);
    strcpy(newword.$add(keeplen), Affix.find);
    if (baselen) { // store length of non-changed part of word
      baselen[0] = keeplen | 0;
    }
  } else {
    // if prefix is an all non-changed part's length then all word
    // contains only prefix and suffix, so out
    if (baselen !== null && baselen[0] + findlen <= Affix.replen) {
      return null;
    }
    memcpy(newword, Affix.find, findlen);
    strcpy(newword.$add(findlen), word_.$add(Affix.replen | 0));
  }
  // check resulting word
  if (Affix.issimple) {
    return newword;
  } else if (Affix.isregis) {
    if (RS_execute(Affix.reg.regis, newword)) {
      return newword;
    }
  } else {
    let data: Arr<pg_wchar> = null;
    let data_len: number = 0;
    let newword_len: number = 0;
    // Convert data string to wide characters
    newword_len = strlen(newword) | 0;
    data = numbers(Uint32Array, newword_len + 1);
    data_len = pg_mb2wchar_with_len(newword, data, newword_len);
    if (pg_regexec(Affix.reg.pregex, data, data_len, 0, null, 0, null, 0) === REG_OKAY) {
      pfree(typed(data, "u32"));
      return newword;
    }
    pfree(typed(data, "u32"));
  }
  return null;
}

export function addToResult(forms: Arr<Ptr>, cur: Arr<Ptr>, word_: Ptr): number {
  if (arrDiff(cur, 0, forms, 0) >= MAX_NORM - 1) {
    return 0;
  }
  if (samePtr(forms, cur) || strcmp(word_, subArr(cur, -1)[0]) !== 0) {
    cur[0] = pstrdup(word_);
    subArr(cur, 1)[0] = null;
    return 1;
  }
  return 0;
}

export function NormalizeSubWord(Conf: IspellDict, word_: Ptr, flag: number): Arr<Ptr> {
  let suffix: AffixNodeData = null;
  let prefix: AffixNodeData = null;
  const slevel = [0];
  const plevel = [0];
  const wrdlen: number = strlen(word_) | 0;
  let swrdlen: number = 0;
  let forms: Arr<Ptr> = null;
  let cur$: Arr<Ptr> = null, cur = 0;
  let snode: AffixNode = Conf.Suffix;
  let pnode: AffixNode = null;
  let i: number = 0;
  let j: number = 0;
  if (wrdlen > MAXNORMLEN) {
    return null;
  }
  cur$ = forms = newArray(1024, null), cur = 0;
  cur$[cur] = null;
  // Check that the word itself is normal form
  if (FindWord(Conf, word_, VoidString, flag)) {
    cur$[cur] = pstrdup(word_);
    cur++;
    cur$[cur] = null;
  }
  // Find all other NORMAL forms of the 'word' (check only prefix)
  pnode = Conf.Prefix;
  plevel[0] = 0;
  const newword = charArray("", 512);
  while (pnode) {
    prefix = FindAffixes(pnode, word_, wrdlen, plevel, FF_PREFIX);
    if (prefix === null) {
      break;
    }
    for (j = 0; j < (prefix.naff | 0); j++) {
      if (CheckAffix(word_, wrdlen, prefix.aff[j], flag, newword, null)) {
        // prefix success
        if (FindWord(Conf, newword, prefix.aff[j].flag, flag)) {
          cur += addToResult(forms, subArr(cur$, cur), newword);
        }
      }
    }
    pnode = prefix.node;
  }
  const pnewword = charArray("", 512);
  // Find all other NORMAL forms of the 'word' (check suffix and then
  // prefix)
  while (snode) {
    const baselen = [0];
    // find possible suffix
    suffix = FindAffixes(snode, word_, wrdlen, slevel, FF_SUFFIX);
    if (suffix === null) {
      break;
    }
    // foreach suffix check affix
    for (i = 0; i < (suffix.naff | 0); i++) {
      if (CheckAffix(word_, wrdlen, suffix.aff[i], flag, newword, baselen)) {
        // suffix success
        if (FindWord(Conf, newword, suffix.aff[i].flag, flag)) {
          cur += addToResult(forms, subArr(cur$, cur), newword);
        }
        // now we will look changed word with prefixes
        pnode = Conf.Prefix;
        plevel[0] = 0;
        swrdlen = strlen(newword) | 0;
        while (pnode) {
          prefix = FindAffixes(pnode, newword, swrdlen, plevel, FF_PREFIX);
          if (prefix === null) {
            break;
          }
          for (j = 0; j < (prefix.naff | 0); j++) {
            if (CheckAffix(newword, swrdlen, prefix.aff[j], flag, pnewword, baselen)) {
              // prefix success
              const ff: Ptr = (prefix.aff[j].flagflags | 0) & (suffix.aff[i].flagflags | 0) & FF_CROSSPRODUCT ? VoidString : prefix.aff[j].flag;
              if (FindWord(Conf, pnewword, ff, flag)) {
                cur += addToResult(forms, subArr(cur$, cur), pnewword);
              }
            }
          }
          pnode = prefix.node;
        }
      }
    }
    snode = suffix.node;
  }
  if (samePtr(subArr(cur$, cur), forms)) {
    pfree(forms);
    return null;
  }
  return forms;
}

export function CheckCompoundAffixes(ptr: Arr<CMPDAffix>, word_: Ptr, len: number, CheckInPlace: boolean): number {
  let issuffix: boolean = false;
  // in case CompoundAffix is null:
  if (ptr[0] === null) {
    return -1;
  }
  if (CheckInPlace) {
    while (ptr[0].affix) {
      if (len > ptr[0].len && strncmp(ptr[0].affix, word_, ptr[0].len) === 0) {
        len = ptr[0].len;
        issuffix = ptr[0].issuffix;
        ptr[0] = CMPDAffix.at(ptr[0], 1);
        return issuffix ? len : 0;
      }
      ptr[0] = CMPDAffix.at(ptr[0], 1);
    }
  } else {
    let affbegin: Ptr = null;
    while (ptr[0].affix) {
      if (len > ptr[0].len && (affbegin = strstr(word_, ptr[0].affix)) !== null) {
        len = ptr[0].len + (affbegin.$o - word_.$o) | 0;
        issuffix = ptr[0].issuffix;
        ptr[0] = CMPDAffix.at(ptr[0], 1);
        return issuffix ? len : 0;
      }
      ptr[0] = CMPDAffix.at(ptr[0], 1);
    }
  }
  return -1;
}

export function CopyVar(s: SplitVar, makedup: number): SplitVar {
  const v: SplitVar = new SplitVar();
  v.next = null;
  if (s) {
    let i: number = 0;
    v.lenstem = s.lenstem;
    v.stem = newArray(v.lenstem, null);
    v.nstem = s.nstem;
    for (i = 0; i < s.nstem; i++) {
      v.stem[i] = makedup ? pstrdup(s.stem[i]) : s.stem[i];
    }
  } else {
    v.lenstem = 16;
    v.stem = newArray(v.lenstem, null);
    v.nstem = 0;
  }
  return v;
}

export function AddStem(v: SplitVar, word_: Ptr): void {
  if (v.nstem >= v.lenstem) {
    v.lenstem = v.lenstem * 2;
    v.stem = reallocArr(v.stem, "ptr", 8 * v.lenstem);
  }
  v.stem[v.nstem] = word_;
  v.nstem++;
}

export function SplitToVariants(Conf: IspellDict, snode: SPNode, orig: SplitVar, word_: Ptr, wordlen: number, startpos: number, minpos: number): SplitVar {
  let var_: SplitVar = null;
  let StopLow: SPNodeData = null;
  let StopHigh: SPNodeData = null;
  let StopMiddle: SPNodeData = null;
  let node: SPNode = snode ? snode : Conf.Dictionary;
  let level: number = snode ? minpos : startpos;
  // recursive
  // minpos==level
  let lenaff: number = 0;
  const caff = [null] as Arr<CMPDAffix>;
  let notprobed: Ptr = null;
  let compoundflag: number = 0;
  // since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  notprobed = palloc(wordlen);
  memset(notprobed, 1, wordlen);
  var_ = CopyVar(orig, 1);
  while (level < wordlen) {
    // find word with epenthetic or/and compound affix
    caff[0] = Conf.CompoundAffix;
    while (level > startpos && (lenaff = CheckCompoundAffixes(caff, word_.$add(level), wordlen - level, node ? true : false)) >= 0) {
      // there is one of compound affixes, so check word for existings
      let subres: Arr<Ptr> = null;
      lenaff = level - startpos + lenaff;
      if (notprobed.$m.i8[notprobed.$o + (startpos + lenaff - 1)] === 0) {
        continue;
      }
      if (level + lenaff - 1 <= minpos) {
        continue;
      }
      if (lenaff >= MAXNORMLEN) {
        continue;
      }
      const buf = newBytes(256);
      // skip too big value
      if (lenaff > 0) {
        memcpy(buf, word_.$add(startpos), lenaff);
      }
      buf.$m.i8[buf.$o + lenaff] = 0 /* \x0 */;
      if (level === 0) {
        compoundflag = FF_COMPOUNDBEGIN;
      } else if (level === wordlen - 1) {
        compoundflag = FF_COMPOUNDLAST;
      } else {
        compoundflag = FF_COMPOUNDMIDDLE;
      }
      subres = NormalizeSubWord(Conf, buf, compoundflag);
      if (subres) {
        // Yes, it was a word from dictionary
        const new_: SplitVar = CopyVar(var_, 0);
        let ptr: SplitVar = var_;
        let sptr$: Arr<Ptr> = subres, sptr = 0;
        notprobed.$m.i8[notprobed.$o + (startpos + lenaff - 1)] = 0;
        while (sptr$[sptr]) {
          AddStem(new_, sptr$[sptr]);
          sptr++;
        }
        pfree(subres);
        while (ptr.next) {
          ptr = ptr.next;
        }
        ptr.next = SplitToVariants(Conf, null, new_, word_, wordlen, startpos + lenaff, startpos + lenaff);
        pfree(new_.stem);
        pfree(new_);
      }
    }
    if (node === null) {
      break;
    }
    StopLow = firstOf(node.data);
    StopHigh = SPNodeData.at(firstOf(node.data), node.length);
    while (ptrOrder(StopLow, StopHigh) < 0) {
      StopMiddle = SPNodeData.at(StopLow, shr64(indexOf(StopHigh) - indexOf(StopLow), 1));
      if ((StopMiddle.val | 0) === word_.$m.u8[word_.$o + level]) {
        break;
      } else if ((StopMiddle.val | 0) < word_.$m.u8[word_.$o + level]) {
        StopLow = SPNodeData.at(StopMiddle, 1);
      } else {
        StopHigh = StopMiddle;
      }
    }
    if (ptrOrder(StopLow, StopHigh) < 0) {
      if (startpos === 0) {
        compoundflag = FF_COMPOUNDBEGIN;
      } else if (level === wordlen - 1) {
        compoundflag = FF_COMPOUNDLAST;
      } else {
        compoundflag = FF_COMPOUNDMIDDLE;
      }
      // find infinitive
      if ((StopMiddle.isword | 0) !== 0 && ((StopMiddle.compoundflag | 0) & compoundflag) !== 0 && notprobed.$m.i8[notprobed.$o + level] !== 0) {
        // ok, we found full compoundallowed word
        if (level > minpos) {
          // and its length more than minimal
          if (wordlen === level + 1) {
            // well, it was last word
            AddStem(var_, pnstrdup(word_.$add(startpos), wordlen - startpos));
            pfree(notprobed);
            return var_;
          } else {
            // then we will search more big word at the same point
            let ptr: SplitVar = var_;
            while (ptr.next) {
              ptr = ptr.next;
            }
            ptr.next = SplitToVariants(Conf, node, var_, word_, wordlen, startpos, level);
            // we can find next word
            level++;
            AddStem(var_, pnstrdup(word_.$add(startpos), level - startpos));
            node = Conf.Dictionary;
            startpos = level;
            continue;
          }
        }
      }
      node = StopMiddle.node;
    } else {
      node = null;
    }
    level++;
  }
  AddStem(var_, pnstrdup(word_.$add(startpos), wordlen - startpos));
  pfree(notprobed);
  return var_;
}

export function addNorm(lres: Arr<TSLexeme>, lcur: Arr<TSLexeme>, word_: Ptr, flags: number, NVariant: number): void {
  if (lres[0] === null) {
    lcur[0] = lres[0] = allocObjs(TSLexeme, 1024);
  }
  if (indexOf(lcur[0]) - indexOf(lres[0]) < MAX_NORM - 1) {
    lcur[0].lexeme = word_;
    lcur[0].flags = flags & 0xffff;
    lcur[0].nvariant = NVariant;
    lcur[0] = TSLexeme.at(lcur[0], 1);
    lcur[0].lexeme = null;
  }
}

export function NINormalizeWord(Conf: IspellDict, word_: Ptr): TSLexeme {
  let res: Arr<Ptr> = null;
  const lcur = [null] as Arr<TSLexeme>;
  const lres = [null] as Arr<TSLexeme>;
  let NVariant: number = 1;
  res = NormalizeSubWord(Conf, word_, 0);
  if (res) {
    let ptr$: Arr<Ptr> = res, ptr = 0;
    while (ptr$[ptr] !== null && indexOf(lcur[0]) - indexOf(lres[0]) < MAX_NORM) {
      addNorm(lres, lcur, ptr$[ptr], 0, NVariant++);
      ptr++;
    }
    pfree(res);
  }
  if (Conf.usecompound) {
    const wordlen: number = strlen(word_) | 0;
    let ptr: SplitVar = null;
    let var_: SplitVar = SplitToVariants(Conf, null, null, word_, wordlen, 0, -1);
    let i: number = 0;
    while (var_) {
      if (var_.nstem > 1) {
        const subres: Arr<Ptr> = NormalizeSubWord(Conf, var_.stem[var_.nstem - 1], FF_COMPOUNDLAST);
        if (subres) {
          let subptr$: Arr<Ptr> = subres, subptr = 0;
          while (subptr$[subptr]) {
            for (i = 0; i < var_.nstem - 1; i++) {
              addNorm(lres, lcur, samePtr(subArr(subptr$, subptr), subres) ? var_.stem[i] : pstrdup(var_.stem[i]), 0, NVariant);
            }
            addNorm(lres, lcur, subptr$[subptr], 0, NVariant);
            subptr++;
            NVariant = NVariant + 1;
          }
          pfree(subres);
          var_.stem[0] = null;
          pfree(var_.stem[var_.nstem - 1]);
        }
      }
      for (i = 0; i < var_.nstem && var_.stem[i] !== null; i++) {
        pfree(var_.stem[i]);
      }
      ptr = var_.next;
      pfree(var_.stem);
      pfree(var_);
      var_ = ptr;
    }
  }
  return lres[0];
}
