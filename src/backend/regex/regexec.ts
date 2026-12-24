// re_*exec and friends - match REs
//
// Copyright (c) 1998, 1999 Henry Spencer.  All rights reserved.
//
// Development of this software was funded, in part, by Cray Research Inc.,
// UUNET Communications Services Inc., Sun Microsystems Inc., and Scriptics
// Corporation, none of whom are responsible for the results.  The author
// thanks all of them.
//
// Redistribution and use in source and binary forms -- with or without
// modification -- are permitted for any purpose, provided that
// redistributions in source form retain this entire copyright notice and
// indicate the origin and nature of any modifications.
//
// I'd appreciate being given credit for this package in the documentation
// of software which uses it, but that is not a requirement.
//
// THIS SOFTWARE IS PROVIDED ``AS IS'' AND ANY EXPRESS OR IMPLIED WARRANTIES,
// INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY
// AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED.  IN NO EVENT SHALL
// HENRY SPENCER BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
// EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO,
// PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS;
// OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY,
// WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR
// OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF
// ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
//
// src/backend/regex/regexec.c
import { pg_reg_getcolor, pg_set_regex_collation } from './regcomp.ts';
import { REG_ASSERT, REG_ESPACE, REG_ETOOBIG, REG_EXPECT, REG_INVARG, REG_MIXED, REG_NOMATCH, REG_NOSUB, REG_NOTBOL, REG_NOTEOL, REG_OKAY, REG_SMALL, REG_UBACKREF, REG_UIMPOSSIBLE, pg_regmatch_t } from '../../include/regex/regex.ts';
import { CNFA_NOPROGRESS, COLORLESS, DUPINF, HASLACONS, MATCHALL, PSEUDO, RAINBOW, REMAGIC, SHORTER, UBITS, WHITE, carc, colordesc, fns, guts, subre_ } from '../../include/regex/regguts.ts';
import { INT_MAX } from '../../include/system.ts';
import { Arr, Layout, Struct, allocArray, allocObjs, asObj, bare, compareAs, copyAs, elemAt, firstOf, newArray, nextOf, numbers, ptrOrder, samePtr, setArr, sizeof, subArr, toInt16, typed, zeroArr } from '../../runtime/c.ts';
import { pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import { spareDfas } from '../../runtime/regex.ts';
import type { chr } from '../../include/regex/regcustom.ts';
import type { pg_regex_t, rm_detail_t } from '../../include/regex/regex.ts';
import type { cnfa, color, colormap } from '../../include/regex/regguts.ts';

export const LOCALMAT = 20;
export const LOCALDFAS = 40;
export const POSTSTATE = 2;
export const NOPROGRESS = 8;
export const FEWSTATES = 20;
export const FEWCOLORS = 15;
export const WORK = 1;
export const STARTER = 1;
export const LOCKED = 4;

export type chrpos = number;

/** lazy-DFA representation */
export class arcp extends Struct {
  ss: sset = null;
  co: color = 0;
  $copy(s: any): void { this.ss = s.ss; this.co = s.co; }
  $clear(): void { this.ss = null; this.co = 0; }
  static at(p: arcp, i: number): arcp { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["ss", 0, "ptr", 0], ["co", 8, "i16", 0]];
}

export class sset extends Struct {
  /** pointer to bitvector */
  states: Arr<number> = null;
  /** hash of bitvector */
  hash: number = 0;
  flags: number = 0;
  /** chain of inarcs pointing here */
  ins: arcp = new arcp();
  /** last entered on arrival here */
  lastseen: number = 0;
  /** outarc vector indexed by color */
  outs: Arr<sset> = null;
  /** chain-pointer vector for outarcs */
  inchain: arcp = null;
  $copy(s: any): void { this.states = s.states; this.hash = s.hash; this.flags = s.flags; this.ins.$set(s.ins); this.lastseen = s.lastseen; this.outs = s.outs; this.inchain = s.inchain; }
  $clear(): void { this.states = null; this.hash = 0; this.flags = 0; this.ins.$zero(); this.lastseen = 0; this.outs = null; this.inchain = null; }
  static at(p: sset, i: number): sset { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["states", 0, "ptr", 0], ["hash", 8, "u32", 0], ["flags", 12, "i32", 0], ["ins", 16, "obj", 0, () => arcp], ["lastseen", 32, "i32", 0], ["outs", 40, "ptr", 0], ["inchain", 48, "ptr", 0]];
}

export class dfa extends Struct {
  /** size of cache */
  nssets: number = 0;
  /** how many entries occupied yet */
  nssused: number = 0;
  /** number of states */
  nstates: number = 0;
  /** length of outarc and inchain vectors */
  ncolors: number = 0;
  /** length of state-set bitvectors */
  wordsper: number = 0;
  /** state-set cache */
  ssets: sset = null;
  /** bitvector storage */
  statesarea: Arr<number> = null;
  /** pointer to work area within statesarea */
  work: Arr<number> = null;
  /** outarc-vector storage */
  outsarea: Arr<sset> = null;
  /** inchain storage */
  incarea: arcp = null;
  cnfa: cnfa = null;
  cm: colormap = null;
  /** location of last cache-flushed success */
  lastpost: number = 0;
  /** location of last cache-flushed NOPROGRESS */
  lastnopr: number = 0;
  /** replacement-search-pointer memory */
  search: sset = null;
  /** if DFA for a backref, subno it refers to */
  backno: number = 0;
  /** min repetitions for backref */
  backmin: number = 0;
  /** max repetitions for backref */
  backmax: number = 0;
  /** should this struct dfa be freed? */
  ismalloced: boolean = false;
  /** should its subsidiary arrays be freed? */
  arraysmalloced: boolean = false;
  $copy(s: any): void { this.nssets = s.nssets; this.nssused = s.nssused; this.nstates = s.nstates; this.ncolors = s.ncolors; this.wordsper = s.wordsper; this.ssets = s.ssets; this.statesarea = s.statesarea; this.work = s.work; this.outsarea = s.outsarea; this.incarea = s.incarea; this.cnfa = s.cnfa; this.cm = s.cm; this.lastpost = s.lastpost; this.lastnopr = s.lastnopr; this.search = s.search; this.backno = s.backno; this.backmin = s.backmin; this.backmax = s.backmax; this.ismalloced = s.ismalloced; this.arraysmalloced = s.arraysmalloced; }
  $clear(): void { this.nssets = 0; this.nssused = 0; this.nstates = 0; this.ncolors = 0; this.wordsper = 0; this.ssets = null; this.statesarea = null; this.work = null; this.outsarea = null; this.incarea = null; this.cnfa = null; this.cm = null; this.lastpost = 0; this.lastnopr = 0; this.search = null; this.backno = 0; this.backmin = 0; this.backmax = 0; this.ismalloced = false; this.arraysmalloced = false; }
  static at(p: dfa, i: number): dfa { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["nssets", 0, "i32", 0], ["nssused", 4, "i32", 0], ["nstates", 8, "i32", 0], ["ncolors", 12, "i32", 0], ["wordsper", 16, "i32", 0], ["ssets", 24, "ptr", 0], ["statesarea", 32, "ptr", 0], ["work", 40, "ptr", 0], ["outsarea", 48, "ptr", 0], ["incarea", 56, "ptr", 0], ["cnfa", 64, "ptr", 0], ["cm", 72, "ptr", 0], ["lastpost", 80, "i32", 0], ["lastnopr", 84, "i32", 0], ["search", 88, "ptr", 0], ["backno", 96, "i32", 0], ["backmin", 100, "i16", 0], ["backmax", 102, "i16", 0], ["ismalloced", 104, "bool", 0], ["arraysmalloced", 105, "bool", 0]];
}

export class smalldfa extends bare(dfa) {
  ssets_: sset[] = allocArray(sset, 40);
  statesarea_: Arr<number> = numbers(Uint32Array, 41);
  outsarea_: Arr<sset> = newArray(600, null);
  incarea_: arcp[] = allocArray(arcp, 600);
  constructor() { super(); this.nssets = 0; this.nssused = 0; this.nstates = 0; this.ncolors = 0; this.wordsper = 0; this.ssets = null; this.statesarea = null; this.work = null; this.outsarea = null; this.incarea = null; this.cnfa = null; this.cm = null; this.lastpost = 0; this.lastnopr = 0; this.search = null; this.backno = 0; this.backmin = 0; this.backmax = 0; this.ismalloced = false; this.arraysmalloced = false; }
  $copy(s: any): void { super.$copy(s); setArr(this.ssets_, s.ssets_, 40); setArr(this.statesarea_, s.statesarea_, 41); setArr(this.outsarea_, s.outsarea_, 600); setArr(this.incarea_, s.incarea_, 600); }
  $clear(): void { super.$clear(); zeroArr(this.ssets_, "obj", 40, null); zeroArr(this.statesarea_, "u32", 41, null); zeroArr(this.outsarea_, "ptr", 600, null); zeroArr(this.incarea_, "obj", 600, null); }
  static at(p: smalldfa, i: number): smalldfa { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16920;
  static $layout: Layout = [["ssets_", 112, "obj[]", 40, () => sset], ["statesarea_", 2352, "u32[]", 41], ["outsarea_", 2520, "ptr[]", 600], ["incarea_", 7320, "obj[]", 600, () => arcp]];
}

/** internal variables, bundled for easy passing around */
export class vars extends Struct {
  re: pg_regex_t = null;
  g: guts = null;
  /** copies of arguments */
  eflags: number = 0;
  nmatch: number = 0;
  pmatch: pg_regmatch_t = null;
  details: rm_detail_t = null;
  /** the string */
  string: Arr<chr> = null;
  /** start of string */
  start: number = 0;
  /** search start of string */
  search_start: number = 0;
  /** just past end of string */
  stop: number = 0;
  /** error code if any (0 none) */
  err: number = 0;
  /** per-tree-subre DFAs */
  subdfas: Arr<dfa> = null;
  /** per-lacon-subre DFAs */
  ladfas: Arr<dfa> = null;
  /** per-lacon-subre lookbehind restart data */
  lblastcss: Arr<sset> = null;
  /** per-lacon-subre lookbehind restart data */
  lblastcp: Arr<number> = null;
  dfa1: smalldfa = null;
  dfa2: smalldfa = null;
  $copy(s: any): void { this.re = s.re; this.g = s.g; this.eflags = s.eflags; this.nmatch = s.nmatch; this.pmatch = s.pmatch; this.details = s.details; this.string = s.string; this.start = s.start; this.search_start = s.search_start; this.stop = s.stop; this.err = s.err; this.subdfas = s.subdfas; this.ladfas = s.ladfas; this.lblastcss = s.lblastcss; this.lblastcp = s.lblastcp; this.dfa1.$set(s.dfa1); this.dfa2.$set(s.dfa2); }
  $clear(): void { this.re = null; this.g = null; this.eflags = 0; this.nmatch = 0; this.pmatch = null; this.details = null; this.string = null; this.start = 0; this.search_start = 0; this.stop = 0; this.err = 0; this.subdfas = null; this.ladfas = null; this.lblastcss = null; this.lblastcp = null; this.dfa1.$zero(); this.dfa2.$zero(); }
  static at(p: vars, i: number): vars { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 33944;
  static $layout: Layout = [["re", 0, "ptr", 0], ["g", 8, "ptr", 0], ["eflags", 16, "i32", 0], ["nmatch", 24, "un64", 0], ["pmatch", 32, "ptr", 0], ["details", 40, "ptr", 0], ["string", 48, "ptr", 0], ["start", 56, "i32", 0], ["search_start", 60, "i32", 0], ["stop", 64, "i32", 0], ["err", 68, "i32", 0], ["subdfas", 72, "ptr", 0], ["ladfas", 80, "ptr", 0], ["lblastcss", 88, "ptr", 0], ["lblastcp", 96, "ptr", 0], ["dfa1", 104, "obj", 0, () => smalldfa], ["dfa2", 17024, "obj", 0, () => smalldfa]];
}

export function longest(v: vars, d: dfa, start: number, stop: number, hitstopp: Arr<number>): number {
  let cp: number = 0;
  const realstop: number = stop === v.stop ? stop : stop + 1;
  let co: color = 0;
  let css: sset = null;
  let ss: sset = null;
  let post: number = 0;
  let i: number = 0;
  const cm: colormap = d.cm;
  if (hitstopp !== null) {
    hitstopp[0] = 0;
  }
  if (d.backno >= 0) {
    if (pg_regmatch_t.at(v.pmatch, d.backno).rm_so >= 0) {
      cp = dfa_backref(v, d, start, start, stop, false);
      if (cp === v.stop && stop === v.stop && hitstopp !== null) {
        hitstopp[0] = 1;
      }
      return cp;
    }
  }
  if (d.cnfa.flags & MATCHALL) {
    const nchr: number = stop - start;
    const maxmatchall: number = d.cnfa.maxmatchall;
    if (nchr < d.cnfa.minmatchall) {
      return 0;
    }
    if (maxmatchall === DUPINF) {
      if (stop === v.stop && hitstopp !== null) {
        hitstopp[0] = 1;
      }
    } else {
      if (stop === v.stop && nchr <= maxmatchall + 1 && hitstopp !== null) {
        hitstopp[0] = 1;
      }
      if (nchr > maxmatchall) {
        return start + maxmatchall | 0;
      }
    }
    return stop;
  }
  css = initialize(v, d, start);
  if (css === null) {
    return 0;
  }
  cp = start;
  if (cp === v.start) {
    co = d.cnfa.bos[v.eflags & REG_NOTBOL ? 0 : 1];
  } else {
    co = toInt16(v.string[cp - 2] <= 0x7ff ? cm.locolormap[(v.string[cp - 2] - 0x0) >>> 0] : pg_reg_getcolor(cm, v.string[cp - 2]));
  }
  css = miss(v, d, css, co, cp, start);
  if (css === null) {
    return 0;
  }
  css.lastseen = cp;
  {
    while (cp < realstop) {
      co = toInt16(v.string[cp - 1] <= 0x7ff ? cm.locolormap[(v.string[cp - 1] - 0x0) >>> 0] : pg_reg_getcolor(cm, v.string[cp - 1]));
      ss = css.outs[co];
      if (ss === null) {
        ss = miss(v, d, css, co, cp + 1, start);
        if (ss === null) {
          break;
        }
      }
      cp++;
      ss.lastseen = cp;
      css = ss;
    }
  }
  if (v.err !== 0) {
    return 0;
  }
  if (cp === v.stop && stop === v.stop) {
    if (hitstopp !== null) {
      hitstopp[0] = 1;
    }
    co = d.cnfa.eos[v.eflags & REG_NOTEOL ? 0 : 1];
    ss = miss(v, d, css, co, cp, start);
    if (v.err !== 0) {
      return 0;
    }
    if (ss !== null && (ss.flags & POSTSTATE) !== 0) {
      return cp;
    } else if (ss !== null) {
      ss.lastseen = cp;
    }
  }
  post = d.lastpost;
  for (ss = d.ssets, i = d.nssused; i > 0; ss = sset.at(ss, 1), i--) {
    if ((ss.flags & POSTSTATE) !== 0 && post !== ss.lastseen && (post === 0 || post < ss.lastseen)) {
      post = ss.lastseen;
    }
  }
  if (post !== 0) {
    return post - 1;
  }
  return 0;
}

export function shortest(v: vars, d: dfa, start: number, min: number, max: number, coldp: Arr<number>, hitstopp: Arr<number>): number {
  let cp: number = 0;
  const realmin: number = min === v.stop ? min : min + 1;
  const realmax: number = max === v.stop ? max : max + 1;
  let co: color = 0;
  let css: sset = null;
  let ss: sset = null;
  const cm: colormap = d.cm;
  if (coldp !== null) {
    coldp[0] = 0;
  }
  if (hitstopp !== null) {
    hitstopp[0] = 0;
  }
  if (d.backno >= 0) {
    if (pg_regmatch_t.at(v.pmatch, d.backno).rm_so >= 0) {
      cp = dfa_backref(v, d, start, min, max, true);
      if (cp !== 0 && coldp !== null) {
        coldp[0] = start;
      }
      return cp;
    }
  }
  if (d.cnfa.flags & MATCHALL) {
    const nchr: number = min - start;
    if (d.cnfa.maxmatchall !== DUPINF && nchr > d.cnfa.maxmatchall) {
      return 0;
    }
    if (max - start < d.cnfa.minmatchall) {
      return 0;
    }
    if (nchr < d.cnfa.minmatchall) {
      min = start + d.cnfa.minmatchall;
    }
    if (coldp !== null) {
      coldp[0] = start;
    }
    return min;
  }
  css = initialize(v, d, start);
  if (css === null) {
    return 0;
  }
  cp = start;
  if (cp === v.start) {
    co = d.cnfa.bos[v.eflags & REG_NOTBOL ? 0 : 1];
  } else {
    co = toInt16(v.string[cp - 2] <= 0x7ff ? cm.locolormap[(v.string[cp - 2] - 0x0) >>> 0] : pg_reg_getcolor(cm, v.string[cp - 2]));
  }
  css = miss(v, d, css, co, cp, start);
  if (css === null) {
    return 0;
  }
  css.lastseen = cp;
  ss = css;
  {
    while (cp < realmax) {
      co = toInt16(v.string[cp - 1] <= 0x7ff ? cm.locolormap[(v.string[cp - 1] - 0x0) >>> 0] : pg_reg_getcolor(cm, v.string[cp - 1]));
      ss = css.outs[co];
      if (ss === null) {
        ss = miss(v, d, css, co, cp + 1, start);
        if (ss === null) {
          break;
        }
      }
      cp++;
      ss.lastseen = cp;
      css = ss;
      if ((ss.flags & POSTSTATE) !== 0 && cp >= realmin) {
        break;
      }
    }
  }
  if (ss === null) {
    return 0;
  }
  if (coldp !== null) {
    coldp[0] = lastcold(v, d);
  }
  if ((ss.flags & POSTSTATE) !== 0 && cp > min) {
    cp--;
  } else if (cp === v.stop && max === v.stop) {
    co = d.cnfa.eos[v.eflags & REG_NOTEOL ? 0 : 1];
    ss = miss(v, d, css, co, cp, start);
    if ((ss === null || (ss.flags & POSTSTATE) === 0) && hitstopp !== null) {
      hitstopp[0] = 1;
    }
  }
  if (ss === null || (ss.flags & POSTSTATE) === 0) {
    return 0;
  }
  return cp;
}

export function matchuntil(v: vars, d: dfa, probe: number, lastcss: Arr<sset>, lastcp: Arr<number>): number {
  let cp: number = lastcp[0];
  let co: color = 0;
  let css: sset = lastcss[0];
  let ss: sset = null;
  const cm: colormap = d.cm;
  if (d.cnfa.flags & MATCHALL) {
    const nchr: number = probe - v.start;
    if (nchr < d.cnfa.minmatchall) {
      return 0;
    }
    return 1;
  }
  if (cp === 0 || cp > probe) {
    cp = v.start;
    css = initialize(v, d, cp);
    if (css === null) {
      return 0;
    }
    co = d.cnfa.bos[v.eflags & REG_NOTBOL ? 0 : 1];
    css = miss(v, d, css, co, cp, v.start);
    if (css === null) {
      return 0;
    }
    css.lastseen = cp;
  } else if (css === null) {
    return 0;
  }
  ss = css;
  {
    while (cp < probe) {
      co = toInt16(v.string[cp - 1] <= 0x7ff ? cm.locolormap[(v.string[cp - 1] - 0x0) >>> 0] : pg_reg_getcolor(cm, v.string[cp - 1]));
      ss = css.outs[co];
      if (ss === null) {
        ss = miss(v, d, css, co, cp + 1, v.start);
        if (ss === null) {
          break;
        }
      }
      cp++;
      ss.lastseen = cp;
      css = ss;
    }
  }
  lastcss[0] = ss;
  lastcp[0] = cp;
  if (ss === null) {
    return 0;
  }
  if (cp < v.stop) {
    co = toInt16(v.string[cp - 1] <= 0x7ff ? cm.locolormap[(v.string[cp - 1] - 0x0) >>> 0] : pg_reg_getcolor(cm, v.string[cp - 1]));
    ss = css.outs[co];
    if (ss === null) {
      ss = miss(v, d, css, co, cp + 1, v.start);
    }
  } else {
    co = d.cnfa.eos[v.eflags & REG_NOTEOL ? 0 : 1];
    ss = miss(v, d, css, co, cp, v.start);
  }
  if (ss === null || (ss.flags & POSTSTATE) === 0) {
    return 0;
  }
  return 1;
}

export function dfa_backref(v: vars, d: dfa, start: number, min: number, max: number, shortest: boolean): number {
  const n: number = d.backno;
  const backmin: number = d.backmin;
  const backmax: number = d.backmax;
  let numreps: number = 0;
  let minreps: number = 0;
  let maxreps: number = 0;
  let brlen: number = 0;
  let brstring: number = 0;
  let p: number = 0;
  if (pg_regmatch_t.at(v.pmatch, n).rm_so === -1) {
    return 0;
  }
  brstring = v.start + pg_regmatch_t.at(v.pmatch, n).rm_so | 0;
  brlen = pg_regmatch_t.at(v.pmatch, n).rm_eo - pg_regmatch_t.at(v.pmatch, n).rm_so;
  if (brlen === 0) {
    if (min === start && backmin <= backmax) {
      return start;
    }
    return 0;
  }
  if (min <= start) {
    minreps = 0;
  } else {
    minreps = Math.trunc((min - start - 1) / brlen) + 1;
  }
  maxreps = Math.trunc((max - start) / brlen);
  if (minreps < backmin) {
    minreps = backmin;
  }
  if (backmax !== DUPINF && maxreps > backmax) {
    maxreps = backmax;
  }
  if (maxreps < minreps) {
    return 0;
  }
  if (shortest && minreps === 0) {
    return start;
  }
  p = start;
  numreps = 0;
  while (numreps < maxreps) {
    if (v.g.compare(subArr(v.string, brstring - 1), subArr(v.string, p - 1), brlen) !== 0) {
      break;
    }
    p = p + brlen | 0;
    numreps++;
    if (shortest && numreps >= minreps) {
      break;
    }
  }
  if (numreps >= minreps) {
    return p;
  }
  return 0;
}

export function lastcold(v: vars, d: dfa): number {
  let ss: sset = null;
  let nopr: number = 0;
  let i: number = 0;
  nopr = d.lastnopr;
  if (nopr === 0) {
    nopr = v.start;
  }
  for (ss = d.ssets, i = d.nssused; i > 0; ss = sset.at(ss, 1), i--) {
    if ((ss.flags & NOPROGRESS) !== 0 && nopr < ss.lastseen) {
      nopr = ss.lastseen;
    }
  }
  return nopr;
}

export function newdfa(v: vars, cnfa_: cnfa, cm: colormap, sml: smalldfa): dfa {
  const nss = cnfa_.nstates * 2, wordsper = Math.trunc((cnfa_.nstates + UBITS - 1) / UBITS) | 0;
  if (wordsper >= Math.trunc(INT_MAX / (nss + WORK)) || cnfa_.ncolors >= Math.trunc(INT_MAX / nss)) { v.err = v.err ? v.err : 19; return null; }
  const d: dfa = spareDfas.pop() ?? new dfa(); if (d.ssets === null) d.ssets = allocObjs(sset, 1); if (d.work === null || (d.work as Uint32Array).length < wordsper) d.work = numbers(Uint32Array, wordsper);
  d.nssets = (v.eflags & REG_SMALL ? 7 : nss) | 0; d.nssused = 0; d.nstates = cnfa_.nstates; d.ncolors = cnfa_.ncolors; d.wordsper = wordsper;
  d.cnfa = cnfa_; d.cm = cm; d.lastpost = 0; d.lastnopr = 0; d.search = d.ssets; d.backno = -1; d.backmin = d.backmax = 0;
  return d;
}

export function freedfa(d: dfa): void {
  if (spareDfas.length < 8 && d.nssused * d.ncolors < 20000) { d.cnfa = null; d.cm = null; spareDfas.push(d); }
}

export function hash(uv: Arr<number>, n: number): number {
  let i: number = 0;
  let h: number = 0;
  h = 0;
  for (i = 0; i < n; i++) {
    h = (h ^ uv[i]) >>> 0;
  }
  return h;
}

export function initialize(v: vars, d: dfa, start: number): sset {
  let ss: sset = null;
  let i: number = 0;
  if (d.nssused > 0 && (d.ssets.flags & STARTER) !== 0) {
    ss = d.ssets;
  } else {
    ss = getvacant(v, d, start, start);
    if (ss === null) {
      return null;
    }
    for (i = 0; i < d.wordsper; i++) {
      ss.states[i] = 0;
    }
    ss.states[Math.trunc(d.cnfa.pre / 32)] = (ss.states[Math.trunc(d.cnfa.pre / 32)] | (1 << d.cnfa.pre % 32) >>> 0) >>> 0;
    ss.hash = d.wordsper === 1 ? ss.states[0] : hash(ss.states, d.wordsper);
    ss.flags = STARTER | LOCKED | NOPROGRESS;
  }
  for (i = 0; i < d.nssused; i++) {
    sset.at(d.ssets, i).lastseen = 0;
  }
  ss.lastseen = start;
  d.lastpost = 0;
  d.lastnopr = 0;
  return ss;
}

export function miss(v: vars, d: dfa, css: sset, co: color, cp: number, start: number): sset {
  const cnfa_: cnfa = d.cnfa;
  let i: number = 0;
  let h: number = 0;
  let ca: carc = null;
  let p: sset = null;
  let ispseudocolor: number = 0;
  let ispost: number = 0;
  let noprogress: number = 0;
  let gotstate: number = 0;
  let dolacons: number = 0;
  let sawlacons: number = 0;
  if (css.outs[co] !== null) {
    return css.outs[co];
  }
  CHECK_FOR_INTERRUPTS();
  for (i = 0; i < d.wordsper; i++) {
    d.work[i] = 0;
  }
  ispseudocolor = colordesc.at(d.cm.cd, co).flags & PSEUDO;
  ispost = 0;
  noprogress = 1;
  gotstate = 0;
  for (i = 0; i < d.nstates; i++) {
    if ((css.states[Math.trunc(i / 32)] & (1 << i % 32) >>> 0) >>> 0) {
      for (ca = cnfa_.states[i]; ca.co !== COLORLESS; ca = carc.at(ca, 1)) {
        if (ca.co === co || ca.co === RAINBOW && ispseudocolor === 0) {
          d.work[Math.trunc(ca.to / 32)] = (d.work[Math.trunc(ca.to / 32)] | (1 << ca.to % 32) >>> 0) >>> 0;
          gotstate = 1;
          if (ca.to === cnfa_.post) {
            ispost = 1;
          }
          if ((cnfa_.stflags.$i8(ca.to) & CNFA_NOPROGRESS) === 0) {
            noprogress = 0;
          }
        }
      }
    }
  }
  if (gotstate === 0) {
    return null;
  }
  dolacons = cnfa_.flags & HASLACONS;
  sawlacons = 0;
  while (dolacons) {
    dolacons = 0;
    for (i = 0; i < d.nstates; i++) {
      if ((d.work[Math.trunc(i / 32)] & (1 << i % 32) >>> 0) >>> 0) {
        for (ca = cnfa_.states[i]; ca.co !== COLORLESS; ca = carc.at(ca, 1)) {
          if (ca.co < cnfa_.ncolors) {
            continue;
          }
          if ((d.work[Math.trunc(ca.to / 32)] & (1 << ca.to % 32) >>> 0) >>> 0) {
            continue;
          }
          sawlacons = 1;
          if (lacon(v, cnfa_, cp, ca.co) === 0) {
            if (v.err !== 0) {
              return null;
            }
            continue;
          }
          if (v.err !== 0) {
            return null;
          }
          d.work[Math.trunc(ca.to / 32)] = (d.work[Math.trunc(ca.to / 32)] | (1 << ca.to % 32) >>> 0) >>> 0;
          dolacons = 1;
          if (ca.to === cnfa_.post) {
            ispost = 1;
          }
          if ((cnfa_.stflags.$i8(ca.to) & CNFA_NOPROGRESS) === 0) {
            noprogress = 0;
          }
        }
      }
    }
  }
  h = d.wordsper === 1 ? d.work[0] : hash(d.work, d.wordsper);
  for (p = d.ssets, i = d.nssused; i > 0; p = sset.at(p, 1), i--) {
    if (p.hash === h && (d.wordsper === 1 || compareAs(d.work, "u32", p.states, "u32", d.wordsper * 4) === 0)) {
      break;
    }
  }
  if (i === 0) {
    p = getvacant(v, d, cp, start);
    if (p === null) {
      return null;
    }
    for (i = 0; i < d.wordsper; i++) {
      p.states[i] = d.work[i];
    }
    p.hash = h;
    p.flags = ispost ? POSTSTATE : 0;
    if (noprogress) {
      p.flags |= NOPROGRESS;
    }
  }
  if (sawlacons === 0) {
    css.outs[co] = p;
    arcp.at(css.inchain, co).$set(p.ins);
    p.ins.ss = css;
    p.ins.co = co;
  }
  return p;
}

export function lacon(v: vars, pcnfa: cnfa, cp: number, co: color): number {
  let n: number = 0;
  let sub: subre_ = null;
  let d: dfa = null;
  let end: number = 0;
  let satisfied: number = 0;
  if (asObj(fns, v.re.re_fns).stack_too_deep()) {
    v.err = v.err ? v.err : 19;
    return 0;
  }
  n = co - pcnfa.ncolors;
  sub = subre_.at(v.g.lacons, n);
  d = getladfa(v, n);
  if (d === null) {
    return 0;
  }
  if (sub.latype & 2) {
    end = shortest(v, d, cp, cp, v.stop, null, null);
    satisfied = +(sub.latype & 1 ? end !== 0 : end === 0);
  } else {
    satisfied = matchuntil(v, d, cp, subArr(v.lblastcss, n), subArr(v.lblastcp, n));
    if ((sub.latype & 1) === 0) {
      satisfied = +(satisfied === 0);
    }
  }
  return satisfied;
}

export function getvacant(v: vars, d: dfa, cp: number, start: number): sset {
  let i: number = 0;
  let ss: sset = null;
  let p: sset = null;
  let co: color = 0;
  ss = pickss(v, d, cp, start);
  if (ss === null) {
    return null;
  }
  let ap = new arcp();
  ap.$set(ss.ins);
  while ((p = ap.ss) !== null) {
    co = ap.co;
    p.outs[co] = null;
    ap.$set(arcp.at(p.inchain, co));
    arcp.at(p.inchain, co).ss = null;
  }
  ss.ins.ss = null;
  for (i = 0; i < d.ncolors; i++) {
    p = ss.outs[i];
    if (p === null) {
      continue;
    }
    if (p.ins.ss === ss && p.ins.co === i) {
      p.ins.$set(arcp.at(ss.inchain, i));
    } else {
      let lastap = new arcp();
      for (ap.$set(p.ins); ap.ss !== null && !(ap.ss === ss && ap.co === i); ap.$set(arcp.at(ap.ss.inchain, ap.co))) {
        lastap.$set(ap);
      }
      arcp.at(lastap.ss.inchain, lastap.co).$set(arcp.at(ss.inchain, i));
    }
    ss.outs[i] = null;
    arcp.at(ss.inchain, i).ss = null;
  }
  if ((ss.flags & POSTSTATE) !== 0 && ss.lastseen !== d.lastpost && (d.lastpost === 0 || d.lastpost < ss.lastseen)) {
    d.lastpost = ss.lastseen;
  }
  if ((ss.flags & NOPROGRESS) !== 0 && ss.lastseen !== d.lastnopr && (d.lastnopr === 0 || d.lastnopr < ss.lastseen)) {
    d.lastnopr = ss.lastseen;
  }
  return ss;
}

export function pickss(v: vars, d: dfa, cp: number, start: number): sset {
  let i: number = 0;
  let ss: sset = null;
  let end: sset = null;
  let ancient: number = 0;
  if (d.nssused < d.nssets) {
    i = d.nssused;
    d.nssused++;
    ss = nextOf(sset, d.ssets, i);
    if (ss.states === null || (ss.states as Uint32Array).length < d.wordsper) {
      ss.states = numbers(Uint32Array, d.wordsper);
    }
    ss.flags = 0;
    ss.ins.ss = null;
    ss.ins.co = WHITE;
    if (ss.outs === null || (ss.outs as sset[]).length < d.ncolors) {
      ss.outs = newArray(d.ncolors, null);
      ss.inchain = allocObjs(arcp, d.ncolors);
    }
    for (i = 0; i < d.ncolors; i++) {
      ss.outs[i] = null;
      arcp.at(ss.inchain, i).ss = null;
    }
    return ss;
  }
  if (cp - start > Math.trunc(d.nssets * 2 / 3)) {
    ancient = cp - Math.trunc(d.nssets * 2 / 3);
  } else {
    ancient = start;
  }
  for (ss = d.search, end = sset.at(d.ssets, d.nssets); ptrOrder(ss, end) < 0; ss = sset.at(ss, 1)) {
    if ((ss.lastseen === 0 || ss.lastseen < ancient) && (ss.flags & LOCKED) === 0) {
      d.search = sset.at(ss, 1);
      return ss;
    }
  }
  for (ss = d.ssets, end = d.search; ptrOrder(ss, end) < 0; ss = sset.at(ss, 1)) {
    if ((ss.lastseen === 0 || ss.lastseen < ancient) && (ss.flags & LOCKED) === 0) {
      d.search = sset.at(ss, 1);
      return ss;
    }
  }
  v.err = v.err ? v.err : 15;
  return null;
}

// a place in the string that is searched, counted from 1; 0 is none

// lazy-DFA representation

// "pointer" to an outarc

// state set

// pointer to bitvector

// hash of bitvector

// the initial state set

// includes the goal state

// locked in cache

// zero-progress state set

// chain of inarcs pointing here

// last entered on arrival here

// outarc vector indexed by color

// chain-pointer vector for outarcs

// size of cache

// how many entries occupied yet

// number of states

// length of outarc and inchain vectors

// length of state-set bitvectors

// state-set cache

// bitvector storage

// pointer to work area within statesarea

// outarc-vector storage

// inchain storage

// location of last cache-flushed success

// location of last cache-flushed NOPROGRESS

// replacement-search-pointer memory

// if DFA for a backref, subno it refers to

// min repetitions for backref

// max repetitions for backref

// should this struct dfa be freed?

// should its subsidiary arrays be freed?

// number of work bitvectors needed

// setup for non-malloc allocation for small cases

// must be less than UBITS

// must be first

// force malloc

// internal variables, bundled for easy passing around

// copies of arguments

// the string

// start of string

// search start of string

// just past end of string

// error code if any (0 none)

// per-tree-subre DFAs

// per-lacon-subre DFAs

// per-lacon-subre lookbehind restart data

// per-lacon-subre lookbehind restart data

// have we seen an error yet?

// record an error

// if error seen, return it

// forward declarations

// === regexec.c ===

// === rege_dfa.c ===

/** pg_regexec - match regular expression */
export function pg_regexec(re: pg_regex_t, string: Arr<chr>, len: number, search_start: number, details: rm_detail_t, nmatch: number, pmatch: pg_regmatch_t, flags: number): number {
  let var_: vars;
  let v: vars = null;
  let st: number = 0;
  let n: number = 0;
  let i: number = 0;
  let backref: number = 0;
  let mat: pg_regmatch_t[];
  let subdfas: Arr<dfa>;
  cleanup: {
    var_ = new vars();
    v = var_;
    mat = allocArray(pg_regmatch_t, 20);
    subdfas = newArray(40, null);
    // sanity checks
    if (re === null || string === null || re.re_magic !== REMAGIC) {
      return REG_INVARG;
    }
    if (re.re_csize !== 4) {
      return REG_MIXED;
    }
    if (search_start > len) {
      return REG_NOMATCH;
    }
    // Initialize locale-dependent support
    pg_set_regex_collation(re.re_collation);
    // setup
    v.re = re;
    v.g = asObj(guts, re.re_guts);
    if ((v.g.cflags & REG_EXPECT) !== 0 && details === null) {
      return REG_INVARG;
    }
    if (v.g.info & REG_UIMPOSSIBLE) {
      return REG_NOMATCH;
    }
    backref = v.g.info & REG_UBACKREF ? 1 : 0;
    v.eflags = flags;
    if (backref !== 0 && nmatch <= v.g.nsub) {
      // need larger work area
      v.nmatch = v.g.nsub + 1;
      if (v.nmatch <= LOCALMAT) {
        v.pmatch = firstOf(mat);
      } else {
        v.pmatch = allocObjs(pg_regmatch_t, v.nmatch);
      }
      if (v.pmatch === null) {
        return REG_ESPACE;
      }
      zapallsubs(v.pmatch, v.nmatch);
    } else {
      // we can store results directly in caller's array
      v.pmatch = pmatch;
      // ensure any extra entries in caller's array are filled with -1
      if (nmatch > 0) {
        zapallsubs(pmatch, nmatch);
      }
      // then forget about extra entries, to avoid useless work in find()
      if (nmatch > v.g.nsub + 1) {
        nmatch = v.g.nsub + 1;
      }
      v.nmatch = nmatch;
    }
    v.details = details;
    v.string = string;
    v.start = 1;
    v.search_start = 1 + search_start | 0;
    v.stop = 1 + len | 0;
    v.err = 0;
    v.subdfas = null;
    v.ladfas = null;
    v.lblastcss = null;
    v.lblastcp = null;
    // below this point, "goto cleanup" will behave sanely
    n = v.g.ntree;
    if (n <= LOCALDFAS) {
      v.subdfas = subdfas;
    } else {
      // ntree is surely less than the number of states, so this is safe:
      v.subdfas = newArray(n, null);
      if (v.subdfas === null) {
        st = REG_ESPACE;
        break cleanup;
      }
    }
    for (i = 0; i < n; i++) {
      v.subdfas[i] = null;
    }
    n = v.g.nlacons;
    if (n > 0) {
      // nlacons is surely less than the number of arcs, so this is safe:
      v.ladfas = newArray(n, null);
      if (v.ladfas === null) {
        st = REG_ESPACE;
        break cleanup;
      }
      for (i = 0; i < n; i++) {
        v.ladfas[i] = null;
      }
      v.lblastcss = newArray(n, null);
      v.lblastcp = numbers(Int32Array, n);
      if (v.lblastcss === null || v.lblastcp === null) {
        st = REG_ESPACE;
        break cleanup;
      }
      for (i = 0; i < n; i++) {
        v.lblastcss[i] = null;
        v.lblastcp[i] = 0;
      }
    }
    // do it
    if (backref) {
      st = cfind(v, v.g.tree.cnfa, v.g.cmap);
    } else {
      st = find(v, v.g.tree.cnfa, v.g.cmap);
    }
    // on success, ensure caller's match vector is filled correctly
    if (st === REG_OKAY && nmatch > 0) {
      if (v.pmatch !== pmatch) {
        // copy portion of match vector over from (larger) work area
        copyAs(pmatch, "obj", v.pmatch, "obj", nmatch * pg_regmatch_t.$size);
      }
      if (v.g.cflags & REG_NOSUB) {
        // don't expose possibly-partial sub-match results to caller
        zapallsubs(pmatch, nmatch);
      }
    }
  }
  // clean up
  if (v.pmatch !== pmatch && v.pmatch !== firstOf(mat)) {
    pfree(v.pmatch);
  }
  if (v.subdfas !== null) {
    n = v.g.ntree;
    for (i = 0; i < n; i++) {
      if (v.subdfas[i] !== null) {
        freedfa(v.subdfas[i]);
      }
    }
    if (!samePtr(v.subdfas, subdfas)) {
      pfree(v.subdfas);
    }
  }
  if (v.ladfas !== null) {
    n = v.g.nlacons;
    for (i = 0; i < n; i++) {
      if (v.ladfas[i] !== null) {
        freedfa(v.ladfas[i]);
      }
    }
    pfree(v.ladfas);
  }
  if (v.lblastcss !== null) {
    pfree(v.lblastcss);
  }
  if (v.lblastcp !== null) {
    pfree(typed(v.lblastcp, "i32"));
  }
  return st;
}

/**
 * getsubdfa - create or re-fetch the DFA for a tree subre node
 *
 * We only need to create the DFA once per overall regex execution.
 * The DFA will be freed by the cleanup step in pg_regexec().
 */
export function getsubdfa(v: vars, t: subre_): dfa {
  let d: dfa = v.subdfas[t.id];
  if (d === null) {
    d = newdfa(v, t.cnfa, v.g.cmap, null);
    if (d === null) {
      return null;
    }
    // set up additional info if this is a backref node
    if (t.op === 98 /* 'b' */) {
      d.backno = t.backno;
      d.backmin = t.min;
      d.backmax = t.max;
    }
    v.subdfas[t.id] = d;
  }
  return d;
}

/**
 * getladfa - create or re-fetch the DFA for a LACON subre node
 *
 * Same as above, but for LACONs.
 */
export function getladfa(v: vars, n: number): dfa {
  if (v.ladfas[n] === null) {
    const sub: subre_ = subre_.at(v.g.lacons, n);
    v.ladfas[n] = newdfa(v, sub.cnfa, v.g.cmap, null);
    // a LACON can't contain a backref, so nothing else to do
  }
  return v.ladfas[n];
}

/** find - find a match for the main NFA (no-complications case) */
export function find(v: vars, cnfa_: cnfa, cm: colormap): number {
  let s: dfa = null;
  let d: dfa = null;
  let begin: number = 0;
  let end: number = 0;
  const cold = [0];
  let open: number = 0; // open and close of range of possible starts
  let close: number = 0;
  const hitend = [0];
  const shorter: number = v.g.tree.flags & SHORTER ? 1 : 0;
  // first, a shot with the search RE
  s = newdfa(v, v.g.search, cm, v.dfa1);
  if (s === null) {
    return v.err;
  }
  cold[0] = 0;
  close = shortest(v, s, v.search_start, v.search_start, v.stop, cold, null);
  freedfa(s);
  {
    if (v.err !== 0) {
      return v.err;
    }
  }
  if (v.g.cflags & REG_EXPECT) {
    if (cold[0] !== 0) {
      v.details.rm_so = cold[0] - v.start;
    } else {
      v.details.rm_so = v.stop - v.start;
    }
    v.details.rm_eo = v.stop - v.start; // unknown
  }
  if (close === 0) {
    // not found
    return REG_NOMATCH;
  }
  if (v.nmatch === 0) {
    // found, don't need exact location
    return REG_OKAY;
  }
  // find starting point and match
  open = cold[0];
  cold[0] = 0;
  d = newdfa(v, cnfa_, cm, v.dfa1);
  if (d === null) {
    return v.err;
  }
  for (begin = open; begin <= close; begin++) {
    if (shorter) {
      end = shortest(v, d, begin, begin, v.stop, null, hitend);
    } else {
      end = longest(v, d, begin, v.stop, hitend);
    }
    if (v.err !== 0) {
      freedfa(d);
      return v.err;
    }
    if (hitend[0] !== 0 && cold[0] === 0) {
      cold[0] = begin;
    }
    if (end !== 0) {
      break;
    }
    // NOTE BREAK OUT
  } // search RE succeeded so loop should
  freedfa(d);
  // and pin down details
  v.pmatch.rm_so = begin - v.start;
  v.pmatch.rm_eo = end - v.start;
  if (v.g.cflags & REG_EXPECT) {
    if (cold[0] !== 0) {
      v.details.rm_so = cold[0] - v.start;
    } else {
      v.details.rm_so = v.stop - v.start;
    }
    v.details.rm_eo = v.stop - v.start; // unknown
  }
  if (v.nmatch === 1) {
    // no need for submatches
    return REG_OKAY;
  }
  // find submatches
  return cdissect(v, v.g.tree, begin, end);
}

/** cfind - find a match for the main NFA (with complications) */
export function cfind(v: vars, cnfa_: cnfa, cm: colormap): number {
  let s: dfa = null;
  let d: dfa = null;
  const cold = [0];
  let ret: number = 0;
  s = newdfa(v, v.g.search, cm, v.dfa1);
  if (s === null) {
    return v.err;
  }
  d = newdfa(v, cnfa_, cm, v.dfa2);
  if (d === null) {
    freedfa(s);
    return v.err;
  }
  ret = cfindloop(v, cnfa_, cm, d, s, cold);
  freedfa(d);
  freedfa(s);
  {
    if (v.err !== 0) {
      return v.err;
    }
  }
  if (v.g.cflags & REG_EXPECT) {
    if (cold[0] !== 0) {
      v.details.rm_so = cold[0] - v.start;
    } else {
      v.details.rm_so = v.stop - v.start;
    }
    v.details.rm_eo = v.stop - v.start; // unknown
  }
  return ret;
}

/** cfindloop - the heart of cfind */
export function cfindloop(v: vars, cnfa_: cnfa, cm: colormap, d: dfa, s: dfa, coldp: Arr<number>): number {
  let begin: number = 0;
  let end: number = 0;
  const cold = [0];
  let open: number = 0; // open and close of range of possible starts
  let close: number = 0;
  let estart: number = 0;
  let estop: number = 0;
  let er: number = 0;
  const shorter: number = v.g.tree.flags & SHORTER;
  const hitend = [0];
  cold[0] = 0;
  close = v.search_start;
  do {
    // Search with the search RE for match range at/beyond "close"
    close = shortest(v, s, close, close, v.stop, cold, null);
    if (v.err !== 0) {
      coldp[0] = cold[0];
      return v.err;
    }
    if (close === 0) {
      break;
    }
    // no more possible match anywhere
    open = cold[0];
    cold[0] = 0;
    // Search for matches starting between "open" and "close" inclusive
    for (begin = open; begin <= close; begin++) {
      estart = begin;
      estop = v.stop;
      for (;;) {
        // Here we use the top node's detailed RE
        if (shorter) {
          end = shortest(v, d, begin, estart, estop, null, hitend);
        } else {
          end = longest(v, d, begin, estop, hitend);
        }
        if (v.err !== 0) {
          coldp[0] = cold[0];
          return v.err;
        }
        if (hitend[0] !== 0 && cold[0] === 0) {
          cold[0] = begin;
        }
        if (end === 0) {
          break;
        }
        // no match with this begin point, try next
        // Dissect the potential match to see if it really matches
        er = cdissect(v, v.g.tree, begin, end);
        if (er === REG_OKAY) {
          if (v.nmatch > 0) {
            v.pmatch.rm_so = begin - v.start;
            v.pmatch.rm_eo = end - v.start;
          }
          coldp[0] = cold[0];
          return REG_OKAY;
        }
        if (er !== REG_NOMATCH) {
          v.err = v.err ? v.err : er;
          coldp[0] = cold[0];
          return er;
        }
        // Try next longer/shorter match with same begin point
        if (shorter) {
          if (end === estop) {
            break;
          }
          // no more, so try next begin point
          estart = end + 1;
        } else {
          if (end === begin) {
            break;
          }
          // no more, so try next begin point
          estop = end - 1;
        }
      }
      // end loop over endpoint positions
    }
    // end loop over beginning positions
    // If we get here, there is no possible match starting at or before
    // "close", so consider matches beyond that.  We'll do a fresh search
    // with the search RE to find a new promising match range.
    close++;
  } while (close < v.stop);
  coldp[0] = cold[0];
  return REG_NOMATCH;
}

/**
 * zapallsubs - initialize all subexpression matches to "no match"
 *
 * Note that p[0], the overall-match location, is not touched.
 */
export function zapallsubs(p: pg_regmatch_t, n: number): void {
  let i: number = 0;
  for (i = n - 1; i > 0; i--) {
    pg_regmatch_t.at(p, i).rm_so = -1;
    pg_regmatch_t.at(p, i).rm_eo = -1;
  }
}

/** zaptreesubs - initialize subexpressions within subtree to "no match" */
export function zaptreesubs(v: vars, t: subre_): void {
  const n: number = t.capno;
  let t2: subre_ = null;
  if (n > 0) {
    if (n < v.nmatch) {
      pg_regmatch_t.at(v.pmatch, n).rm_so = -1;
      pg_regmatch_t.at(v.pmatch, n).rm_eo = -1;
    }
  }
  for (t2 = t.child; t2 !== null; t2 = t2.sibling) {
    zaptreesubs(v, t2);
  }
}

/** subset - set subexpression match data for a successful subre */
export function subset(v: vars, sub: subre_, begin: number, end: number): void {
  const n: number = sub.capno;
  if (n >= v.nmatch) {
    return;
  }
  pg_regmatch_t.at(v.pmatch, n).rm_so = begin - v.start;
  pg_regmatch_t.at(v.pmatch, n).rm_eo = end - v.start;
}

/**
 * cdissect - check backrefs and determine subexpression matches
 *
 * cdissect recursively processes a subre tree to check matching of backrefs
 * and/or identify submatch boundaries for capture nodes.  The proposed match
 * runs from "begin" to "end" (not including "end"), and we are basically
 * "dissecting" it to see where the submatches are.
 *
 * Before calling any level of cdissect, the caller must have run the node's
 * DFA and found that the proposed substring satisfies the DFA.  (We make
 * the caller do that because in concatenation and iteration nodes, it's
 * much faster to check all the substrings against the child DFAs before we
 * recurse.)
 *
 * A side-effect of a successful match is to save match locations for
 * capturing subexpressions in v->pmatch[].  This is a little bit tricky,
 * so we make the following rules:
 * 1. Before initial entry to cdissect, all match data must have been
 *    cleared (this is seen to by zapallsubs).
 * 2. Before any recursive entry to cdissect, the match data for that
 *    subexpression tree must be guaranteed clear (see zaptreesubs).
 * 3. When returning REG_OKAY, each level of cdissect will have saved
 *    any relevant match locations.
 * 4. When returning REG_NOMATCH, each level of cdissect will guarantee
 *    that its subexpression match locations are again clear.
 * 5. No guarantees are made for error cases (i.e., other result codes).
 * 6. When a level of cdissect abandons a successful sub-match, it will
 *    clear that subtree's match locations with zaptreesubs before trying
 *    any new DFA match or cdissect call for that subtree or any subtree
 *    to its right (that is, any subtree that could have a backref into the
 *    abandoned match).
 * This may seem overly complicated, but it's difficult to simplify it
 * because of the provision that match locations must be reset before
 * any fresh DFA match (a rule that is needed to make dfa_backref safe).
 * That means it won't work to just reset relevant match locations at the
 * start of each cdissect level.
 */
export function cdissect(v: vars, t: subre_, begin: number, end: number): number {
  let er: number = 0;
  // handy place to check for operation cancel
  CHECK_FOR_INTERRUPTS();
  // ... and stack overrun
  if (asObj(fns, v.re.re_fns).stack_too_deep()) {
    return REG_ETOOBIG;
  }
  switch (t.op) {
    case 61 /* '=' */: // terminal node
      er = REG_OKAY; // no action, parent did the work
      break;
    case 98 /* 'b' */: // back reference
      er = cbrdissect(v, t, begin, end);
      break;
    case 46 /* '.' */: // concatenation
      if (t.child.flags & SHORTER) {
        // reverse scan
        er = crevcondissect(v, t, begin, end);
      } else {
        er = ccondissect(v, t, begin, end);
      }
      break;
    case 124 /* '|' */: // alternation
      er = caltdissect(v, t, begin, end);
      break;
    case 42 /* \x2a */: // iteration
      if (t.child.flags & SHORTER) {
        // reverse scan
        er = creviterdissect(v, t, begin, end);
      } else {
        er = citerdissect(v, t, begin, end);
      }
      break;
    case 40 /* '(' */: // no-op capture node
      er = cdissect(v, t.child, begin, end);
      break;
    default:
      er = REG_ASSERT;
      break;
  }
  // We should never have a match failure unless backrefs lurk below;
  // otherwise, either caller failed to check the DFA, or there's some
  // inconsistency between the DFA and the node's innards.
  // If this node is marked as capturing, save successful match's location.
  if (t.capno > 0 && er === REG_OKAY) {
    subset(v, t, begin, end);
  }
  return er;
}

/** ccondissect - dissect match for concatenation node */
export function ccondissect(v: vars, t: subre_, begin: number, end: number): number {
  const left: subre_ = t.child;
  const right: subre_ = left.sibling;
  let d: dfa = null;
  let d2: dfa = null;
  let mid: number = 0;
  let er: number = 0;
  d = getsubdfa(v, left);
  {
    if (v.err !== 0) {
      return v.err;
    }
  }
  d2 = getsubdfa(v, right);
  {
    if (v.err !== 0) {
      return v.err;
    }
  }
  // pick a tentative midpoint
  mid = longest(v, d, begin, end, null);
  {
    if (v.err !== 0) {
      return v.err;
    }
  }
  if (mid === 0) {
    return REG_NOMATCH;
  }
  // iterate until satisfaction or failure
  for (;;) {
    // try this midpoint on for size
    if (longest(v, d2, mid, end, null) === end) {
      er = cdissect(v, left, begin, mid);
      if (er === REG_OKAY) {
        er = cdissect(v, right, mid, end);
        if (er === REG_OKAY) {
          // satisfaction
          return REG_OKAY;
        }
        // Reset left's matches (right should have done so itself)
        zaptreesubs(v, left);
      }
      if (er !== REG_NOMATCH) {
        return er;
      }
    }
    {
      if (v.err !== 0) {
        return v.err;
      }
    }
    // that midpoint didn't work, find a new one
    if (mid === begin) {
      // all possibilities exhausted
      return REG_NOMATCH;
    }
    mid = longest(v, d, begin, mid - 1, null);
    {
      if (v.err !== 0) {
        return v.err;
      }
    }
    if (mid === 0) {
      // failed to find a new one
      return REG_NOMATCH;
    }
  }
  // can't get here
  return REG_ASSERT;
}

/** crevcondissect - dissect match for concatenation node, shortest-first */
export function crevcondissect(v: vars, t: subre_, begin: number, end: number): number {
  const left: subre_ = t.child;
  const right: subre_ = left.sibling;
  let d: dfa = null;
  let d2: dfa = null;
  let mid: number = 0;
  let er: number = 0;
  d = getsubdfa(v, left);
  {
    if (v.err !== 0) {
      return v.err;
    }
  }
  d2 = getsubdfa(v, right);
  {
    if (v.err !== 0) {
      return v.err;
    }
  }
  // pick a tentative midpoint
  mid = shortest(v, d, begin, begin, end, null, null);
  {
    if (v.err !== 0) {
      return v.err;
    }
  }
  if (mid === 0) {
    return REG_NOMATCH;
  }
  // iterate until satisfaction or failure
  for (;;) {
    // try this midpoint on for size
    if (longest(v, d2, mid, end, null) === end) {
      er = cdissect(v, left, begin, mid);
      if (er === REG_OKAY) {
        er = cdissect(v, right, mid, end);
        if (er === REG_OKAY) {
          // satisfaction
          return REG_OKAY;
        }
        // Reset left's matches (right should have done so itself)
        zaptreesubs(v, left);
      }
      if (er !== REG_NOMATCH) {
        return er;
      }
    }
    {
      if (v.err !== 0) {
        return v.err;
      }
    }
    // that midpoint didn't work, find a new one
    if (mid === end) {
      // all possibilities exhausted
      return REG_NOMATCH;
    }
    mid = shortest(v, d, begin, mid + 1, end, null, null);
    {
      if (v.err !== 0) {
        return v.err;
      }
    }
    if (mid === 0) {
      // failed to find a new one
      return REG_NOMATCH;
    }
  }
  // can't get here
  return REG_ASSERT;
}

/**
 * cbrdissect - dissect match for backref node
 *
 * The backref match might already have been verified by dfa_backref(),
 * but we don't know that for sure so must check it here.
 */
export function cbrdissect(v: vars, t: subre_, begin: number, end: number): number {
  const n: number = t.backno;
  let numreps: number = 0;
  let tlen: number = 0;
  let brlen: number = 0;
  let brstring: number = 0;
  let p: number = 0;
  const min: number = t.min;
  const max: number = t.max;
  // get the backreferenced string
  if (pg_regmatch_t.at(v.pmatch, n).rm_so === -1) {
    return REG_NOMATCH;
  }
  brstring = v.start + pg_regmatch_t.at(v.pmatch, n).rm_so | 0;
  brlen = pg_regmatch_t.at(v.pmatch, n).rm_eo - pg_regmatch_t.at(v.pmatch, n).rm_so;
  // special cases for zero-length strings
  if (brlen === 0) {
    // matches only if target is zero length, but any number of
    // repetitions can be considered to be present
    if (begin === end && min <= max) {
      return REG_OKAY;
    }
    return REG_NOMATCH;
  }
  if (begin === end) {
    // matches only if zero repetitions are okay
    if (min === 0) {
      return REG_OKAY;
    }
    return REG_NOMATCH;
  }
  // check target length to see if it could possibly be an allowed number of
  // repetitions of brstring
  tlen = end - begin;
  if (tlen % brlen !== 0) {
    return REG_NOMATCH;
  }
  numreps = Math.trunc(tlen / brlen);
  if (numreps < min || numreps > max && max !== DUPINF) {
    return REG_NOMATCH;
  }
  // okay, compare the actual string contents
  p = begin;
  while (numreps-- > 0) {
    if (v.g.compare(subArr(v.string, brstring - 1), subArr(v.string, p - 1), brlen) !== 0) {
      return REG_NOMATCH;
    }
    p = p + brlen | 0;
  }
  return REG_OKAY;
}

/** caltdissect - dissect match for alternation node */
export function caltdissect(v: vars, t: subre_, begin: number, end: number): number {
  let d: dfa = null;
  let er: number = 0;
  t = t.child;
  // there should be at least 2 alternatives
  while (t !== null) {
    d = getsubdfa(v, t);
    {
      if (v.err !== 0) {
        return v.err;
      }
    }
    if (longest(v, d, begin, end, null) === end) {
      er = cdissect(v, t, begin, end);
      if (er !== REG_NOMATCH) {
        return er;
      }
    }
    {
      if (v.err !== 0) {
        return v.err;
      }
    }
    t = t.sibling;
  }
  return REG_NOMATCH;
}

/** citerdissect - dissect match for iteration node */
export function citerdissect(v: vars, t: subre_, begin: number, end: number): number {
  let d: dfa = null;
  let endpts: Arr<number> = null;
  let limit: number = 0;
  let min_matches: number = 0;
  let max_matches: number = 0;
  let nverified: number = 0;
  let k: number = 0;
  let i: number = 0;
  let er: number = 0;
  // For the moment, assume the minimum number of matches is 1.  If zero
  // matches are allowed, and the target string is empty, we are allowed to
  // match regardless of the contents of the iter node --- but we would
  // prefer to match once, so that capturing parens get set.  (An example of
  // the concern here is a pattern like "()*\1", which historically this
  // code has allowed to succeed.)  Therefore, we deal with the zero-matches
  // case at the bottom, after failing to find any other way to match.
  min_matches = t.min;
  if (min_matches <= 0) {
    min_matches = 1;
  }
  // We need workspace to track the endpoints of each sub-match.  Normally
  // we consider only nonzero-length sub-matches, so there can be at most
  // end-begin of them.  However, if min is larger than that, we will also
  // consider zero-length sub-matches in order to find enough matches.
  //
  // For convenience, endpts[0] contains the "begin" pointer and we store
  // sub-match endpoints in endpts[1..max_matches].
  max_matches = end - begin;
  if (max_matches > t.max && t.max !== DUPINF) {
    max_matches = t.max;
  }
  if (max_matches < min_matches) {
    max_matches = min_matches;
  }
  endpts = numbers(Int32Array, max_matches + 1);
  if (endpts === null) {
    return REG_ESPACE;
  }
  endpts[0] = begin;
  d = getsubdfa(v, t.child);
  if (v.err !== 0) {
    pfree(typed(endpts, "i32"));
    return v.err;
  }
  // Our strategy is to first find a set of sub-match endpoints that are
  // valid according to the child node's DFA, and then recursively dissect
  // each sub-match to confirm validity.  If any validity check fails,
  // backtrack that sub-match and try again.  And, when we next try for a
  // validity check, we need not recheck any successfully verified
  // sub-matches that we didn't move the endpoints of.  nverified remembers
  // how many sub-matches are currently known okay.
  // initialize to consider first sub-match
  nverified = 0;
  k = 1;
  limit = end;
  // iterate until satisfaction or failure
  while (k > 0) {
    backtrack: {
      // try to find an endpoint for the k'th sub-match
      endpts[k] = longest(v, d, endpts[k - 1], limit, null);
      if (v.err !== 0) {
        pfree(typed(endpts, "i32"));
        return v.err;
      }
      if (endpts[k] === 0) {
        // no match possible, so see if we can shorten previous one
        k--;
        break backtrack;
      }
      // k'th sub-match can no longer be considered verified
      if (nverified >= k) {
        nverified = k - 1;
      }
      if (endpts[k] !== end) {
        // haven't reached end yet, try another iteration if allowed
        if (k >= max_matches) {
          // must try to shorten some previous match
          k--;
          break backtrack;
        }
        // reject zero-length match unless necessary to achieve min
        if (endpts[k] === endpts[k - 1] && (k >= min_matches || min_matches - k < end - endpts[k])) {
          break backtrack;
        }
        k++;
        limit = end;
        continue;
      }
      // We've identified a way to divide the string into k sub-matches that
      // works so far as the child DFA can tell.  If k is an allowed number
      // of matches, start the slow part: recurse to verify each sub-match.
      // We always have k <= max_matches, needn't check that.
      if (k < min_matches) {
        break backtrack;
      }
      for (i = nverified + 1; i <= k; i++) {
        // zap any match data from a non-last iteration
        zaptreesubs(v, t.child);
        er = cdissect(v, t.child, endpts[i - 1], endpts[i]);
        if (er === REG_OKAY) {
          nverified = i;
          continue;
        }
        if (er === REG_NOMATCH) {
          break;
        }
        // oops, something failed
        pfree(typed(endpts, "i32"));
        return er;
      }
      if (i > k) {
        // satisfaction
        pfree(typed(endpts, "i32"));
        return REG_OKAY;
      }
      // i'th match failed to verify, so backtrack it
      k = i;
    }
    // Must consider shorter versions of the k'th sub-match.  However,
    // we'll only ask for a zero-length match if necessary.
    while (k > 0) {
      const prev_end: number = endpts[k - 1];
      if (endpts[k] > prev_end) {
        limit = endpts[k] - 1;
        if (limit > prev_end || k < min_matches && min_matches - k >= end - prev_end) {
          // break out of backtrack loop, continue the outer one
          break;
        }
      }
      // can't shorten k'th sub-match any more, consider previous one
      k--;
    }
  }
  // all possibilities exhausted
  pfree(typed(endpts, "i32"));
  // Now consider the possibility that we can match to a zero-length string
  // by using zero repetitions.
  if (t.min === 0 && begin === end) {
    return REG_OKAY;
  }
  return REG_NOMATCH;
}

/** creviterdissect - dissect match for iteration node, shortest-first */
export function creviterdissect(v: vars, t: subre_, begin: number, end: number): number {
  let d: dfa = null;
  let endpts: Arr<number> = null;
  let limit: number = 0;
  let min_matches: number = 0;
  let max_matches: number = 0;
  let nverified: number = 0;
  let k: number = 0;
  let i: number = 0;
  let er: number = 0;
  // If zero matches are allowed, and target string is empty, just declare
  // victory.  OTOH, if target string isn't empty, zero matches can't work
  // so we pretend the min is 1.
  min_matches = t.min;
  if (min_matches <= 0) {
    if (begin === end) {
      return REG_OKAY;
    }
    min_matches = 1;
  }
  // We need workspace to track the endpoints of each sub-match.  Normally
  // we consider only nonzero-length sub-matches, so there can be at most
  // end-begin of them.  However, if min is larger than that, we will also
  // consider zero-length sub-matches in order to find enough matches.
  //
  // For convenience, endpts[0] contains the "begin" pointer and we store
  // sub-match endpoints in endpts[1..max_matches].
  max_matches = end - begin;
  if (max_matches > t.max && t.max !== DUPINF) {
    max_matches = t.max;
  }
  if (max_matches < min_matches) {
    max_matches = min_matches;
  }
  endpts = numbers(Int32Array, max_matches + 1);
  if (endpts === null) {
    return REG_ESPACE;
  }
  endpts[0] = begin;
  d = getsubdfa(v, t.child);
  if (v.err !== 0) {
    pfree(typed(endpts, "i32"));
    return v.err;
  }
  // Our strategy is to first find a set of sub-match endpoints that are
  // valid according to the child node's DFA, and then recursively dissect
  // each sub-match to confirm validity.  If any validity check fails,
  // backtrack that sub-match and try again.  And, when we next try for a
  // validity check, we need not recheck any successfully verified
  // sub-matches that we didn't move the endpoints of.  nverified remembers
  // how many sub-matches are currently known okay.
  // initialize to consider first sub-match
  nverified = 0;
  k = 1;
  limit = begin;
  // iterate until satisfaction or failure
  while (k > 0) {
    backtrack: {
      // disallow zero-length match unless necessary to achieve min
      if (limit === endpts[k - 1] && limit !== end && (k >= min_matches || min_matches - k < end - limit)) {
        limit++;
      }
      // if this is the last allowed sub-match, it must reach to the end
      if (k >= max_matches) {
        limit = end;
      }
      // try to find an endpoint for the k'th sub-match
      endpts[k] = shortest(v, d, endpts[k - 1], limit, end, null, null);
      if (v.err !== 0) {
        pfree(typed(endpts, "i32"));
        return v.err;
      }
      if (endpts[k] === 0) {
        // no match possible, so see if we can lengthen previous one
        k--;
        break backtrack;
      }
      // k'th sub-match can no longer be considered verified
      if (nverified >= k) {
        nverified = k - 1;
      }
      if (endpts[k] !== end) {
        // haven't reached end yet, try another iteration if allowed
        if (k >= max_matches) {
          // must try to lengthen some previous match
          k--;
          break backtrack;
        }
        k++;
        limit = endpts[k - 1];
        continue;
      }
      // We've identified a way to divide the string into k sub-matches that
      // works so far as the child DFA can tell.  If k is an allowed number
      // of matches, start the slow part: recurse to verify each sub-match.
      // We always have k <= max_matches, needn't check that.
      if (k < min_matches) {
        break backtrack;
      }
      for (i = nverified + 1; i <= k; i++) {
        // zap any match data from a non-last iteration
        zaptreesubs(v, t.child);
        er = cdissect(v, t.child, endpts[i - 1], endpts[i]);
        if (er === REG_OKAY) {
          nverified = i;
          continue;
        }
        if (er === REG_NOMATCH) {
          break;
        }
        // oops, something failed
        pfree(typed(endpts, "i32"));
        return er;
      }
      if (i > k) {
        // satisfaction
        pfree(typed(endpts, "i32"));
        return REG_OKAY;
      }
      // i'th match failed to verify, so backtrack it
      k = i;
    }
    // Must consider longer versions of the k'th sub-match.
    while (k > 0) {
      if (endpts[k] < end) {
        limit = endpts[k] + 1;
        // break out of backtrack loop, continue the outer one
        break;
      }
      // can't lengthen k'th sub-match any more, consider previous one
      k--;
    }
  }
  // all possibilities exhausted
  pfree(typed(endpts, "i32"));
  return REG_NOMATCH;
}
