import { Arr, Layout, Ptr, Struct, allocArray, elemAt, fieldBox, setArr, zeroArr } from '../../runtime/c.ts';
import type { vars } from '../../backend/regex/regcomp.ts';
import type { chr } from './regcustom.ts';
import type { pg_regex_t } from './regex.ts';

export const COLORLESS = -1;
export const REMAGIC = 65239;
export const SHORTER = 2;
export const GUTSMAGIC = 65241;
export const MATCHALL = 2;
export const DUPINF = 256;
export const LONGER = 1;
export const CAP = 8;
export const BACKR = 16;
export const BRUSE = 32;
export const MIXED = 4;
export const DUPMAX = 255;
export const NUM_CCLASSES = 14;
export const COLMARK = 4;
export const PSEUDO = 2;
export const RAINBOW = -2;
export const LATYPE_AHEAD_POS = 3;
export const LATYPE_AHEAD_NEG = 2;
export const LATYPE_BEHIND_POS = 1;
export const LATYPE_BEHIND_NEG = 0;
export const INUSE = 64;
export const CMMAGIC = 2166;
export const NINLINECDS = 10;
export const NOSUB = -1;
export const WHITE = 0;
export const MAX_COLOR = 32767;
export const FREECOL = 1;
export const HASCANTMATCH = 4;
export const REG_MAX_COMPILE_SPACE = 172000000;
export const FIRSTSBSIZE = 32;
export const MAXSBSIZE = 1024;
export const FREESTATE = -1;
export const FIRSTABSIZE = 64;
export const MAXABSIZE = 1024;
export const HASLACONS = 1;
export const CNFA_NOPROGRESS = 1;
export const UBITS = 32;

/** known character classes */

export type char_classes = number;
export const CC_ALNUM: number = 0;
export const CC_ALPHA: number = 1;
export const CC_ASCII: number = 2;
export const CC_BLANK: number = 3;
export const CC_CNTRL: number = 4;
export const CC_DIGIT: number = 5;
export const CC_GRAPH: number = 6;
export const CC_LOWER: number = 7;
export const CC_PRINT: number = 8;
export const CC_PUNCT: number = 9;
export const CC_SPACE: number = 10;
export const CC_UPPER: number = 11;
export const CC_XDIGIT: number = 12;
export const CC_WORD: number = 13;
export type color = number;

/**
 * Per-color data structure for the compile-time color machinery
 *
 * If "sub" is not NOSUB then it is the number of the color's current
 * subcolor, i.e. we are in process of dividing this color (character
 * equivalence class) into two colors.  See src/backend/regex/README for
 * discussion of subcolors.
 *
 * Currently-unused colors have the FREECOL bit set and are linked into a
 * freelist using their "sub" fields, but only if their color numbers are
 * less than colormap.max.  Any array entries beyond "max" are just garbage.
 */
export class colordesc extends Struct {
  /** number of simple chars of this color */
  nschrs: number = 0;
  /** number of upper map entries of this color */
  nuchrs: number = 0;
  /** open subcolor, if any; or free-chain ptr */
  sub: color = 0;
  /** chain of all arcs of this color */
  arcs: arc = null;
  /** simple char first assigned to this color */
  firstchr: chr = 0;
  /** bitmask of the following flags: */
  flags: number = 0;
  $copy(s: any): void { this.nschrs = s.nschrs; this.nuchrs = s.nuchrs; this.sub = s.sub; this.arcs = s.arcs; this.firstchr = s.firstchr; this.flags = s.flags; }
  $clear(): void { this.nschrs = 0; this.nuchrs = 0; this.sub = 0; this.arcs = null; this.firstchr = 0; this.flags = 0; }
  static at(p: colordesc, i: number): colordesc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["nschrs", 0, "i32", 0], ["nuchrs", 4, "i32", 0], ["sub", 8, "i16", 0], ["arcs", 16, "ptr", 0], ["firstchr", 24, "u32", 0], ["flags", 28, "i32", 0]];
}

export class colormaprange extends Struct {
  /** range represents cmin..cmax inclusive */
  cmin: chr = 0;
  cmax: chr = 0;
  /** row index in hicolormap array (>= 1) */
  rownum: number = 0;
  $copy(s: any): void { this.cmin = s.cmin; this.cmax = s.cmax; this.rownum = s.rownum; }
  $clear(): void { this.cmin = 0; this.cmax = 0; this.rownum = 0; }
  static at(p: colormaprange, i: number): colormaprange { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["cmin", 0, "u32", 0], ["cmax", 4, "u32", 0], ["rownum", 8, "i32", 0]];
}

export class colormap extends Struct {
  magic: number = 0;
  /** for compile error reporting */
  v: vars = null;
  /** allocated length of colordescs array */
  ncds: number = 0;
  /** highest color number currently in use */
  max: number = 0;
  /** beginning of free chain (if non-0) */
  free: color = 0;
  /** pointer to array of colordescs */
  cd: colordesc = null;
  /** simple array indexed by chr code */
  locolormap: Arr<color> = null;
  /** see comment above */
  classbits: Arr<number> = new Int32Array(14);
  /** number of colormapranges */
  numcmranges: number = 0;
  /** ranges of high chrs */
  cmranges: colormaprange = null;
  /** 2-D array of color entries */
  hicolormap: Arr<color> = null;
  /** number of array rows allocated */
  maxarrayrows: number = 0;
  /** number of array rows in use */
  hiarrayrows: number = 0;
  /** number of array columns (2^N) */
  hiarraycols: number = 0;
  cdspace: colordesc[] = allocArray(colordesc, 10);
  $copy(s: any): void { this.magic = s.magic; this.v = s.v; this.ncds = s.ncds; this.max = s.max; this.free = s.free; this.cd = s.cd; this.locolormap = s.locolormap; setArr(this.classbits, s.classbits, 14); this.numcmranges = s.numcmranges; this.cmranges = s.cmranges; this.hicolormap = s.hicolormap; this.maxarrayrows = s.maxarrayrows; this.hiarrayrows = s.hiarrayrows; this.hiarraycols = s.hiarraycols; setArr(this.cdspace, s.cdspace, 10); }
  $clear(): void { this.magic = 0; this.v = null; this.ncds = 0; this.max = 0; this.free = 0; this.cd = null; this.locolormap = null; zeroArr(this.classbits, "i32", 14, null); this.numcmranges = 0; this.cmranges = null; this.hicolormap = null; this.maxarrayrows = 0; this.hiarrayrows = 0; this.hiarraycols = 0; zeroArr(this.cdspace, "obj", 10, null); }
  static at(p: colormap, i: number): colormap { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 472;
  static $layout: Layout = [["magic", 0, "i32", 0], ["v", 8, "ptr", 0], ["ncds", 16, "un64", 0], ["max", 24, "un64", 0], ["free", 32, "i16", 0], ["cd", 40, "ptr", 0], ["locolormap", 48, "ptr", 0], ["classbits", 56, "i32[]", 14], ["numcmranges", 112, "i32", 0], ["cmranges", 120, "ptr", 0], ["hicolormap", 128, "ptr", 0], ["maxarrayrows", 136, "i32", 0], ["hiarrayrows", 140, "i32", 0], ["hiarraycols", 144, "i32", 0], ["cdspace", 152, "obj[]", 10, () => colordesc]];
}

/**
 * Representation of a set of characters.  chrs[] represents individual
 * code points, ranges[] represents ranges in the form min..max inclusive.
 *
 * If the cvec represents a locale-specific character class, eg [[:alpha:]],
 * then the chrs[] and ranges[] arrays contain only members of that class
 * up to MAX_SIMPLE_CHR (inclusive).  cclasscode is set to regc_locale.c's
 * code for the class, rather than being -1 as it is in an ordinary cvec.
 *
 * Note that in cvecs gotten from newcvec() and intended to be freed by
 * freecvec(), both arrays of chrs are after the end of the struct, not
 * separately malloc'd; so chrspace and rangespace are effectively immutable.
 */
export class cvec extends Struct {
  /** number of chrs */
  nchrs: number = 0;
  /** number of chrs allocated in chrs[] */
  chrspace: number = 0;
  /** pointer to vector of chrs */
  chrs: Arr<chr> = null;
  /** number of ranges (chr pairs) */
  nranges: number = 0;
  /** number of ranges allocated in ranges[] */
  rangespace: number = 0;
  /** pointer to vector of chr pairs */
  ranges: Arr<chr> = null;
  /** value of "enum classes", or -1 */
  cclasscode: number = 0;
  $copy(s: any): void { this.nchrs = s.nchrs; this.chrspace = s.chrspace; this.chrs = s.chrs; this.nranges = s.nranges; this.rangespace = s.rangespace; this.ranges = s.ranges; this.cclasscode = s.cclasscode; }
  $clear(): void { this.nchrs = 0; this.chrspace = 0; this.chrs = null; this.nranges = 0; this.rangespace = 0; this.ranges = null; this.cclasscode = 0; }
  static at(p: cvec, i: number): cvec { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["nchrs", 0, "i32", 0], ["chrspace", 4, "i32", 0], ["chrs", 8, "ptr", 0], ["nranges", 16, "i32", 0], ["rangespace", 20, "i32", 0], ["ranges", 24, "ptr", 0], ["cclasscode", 32, "i32", 0]];
}

export class arc extends Struct {
  /** 0 if free, else an NFA arc type code */
  type: number = 0;
  /** color the arc matches (possibly RAINBOW) */
  co: color = 0;
  /** where it's from */
  from: state = null;
  /** where it's to */
  to: state = null;
  /** link in *from's outs chain or free chain */
  outchain: arc = null;
  /** back-link in *from's outs chain */
  outchainRev: arc = null;
  /** link in *to's ins chain */
  inchain: arc = null;
  /** back-link in *to's ins chain */
  inchainRev: arc = null;
  /** link in color's arc chain */
  colorchain: arc = null;
  /** back-link in color's arc chain */
  colorchainRev: arc = null;
  $copy(s: any): void { this.type = s.type; this.co = s.co; this.from = s.from; this.to = s.to; this.outchain = s.outchain; this.outchainRev = s.outchainRev; this.inchain = s.inchain; this.inchainRev = s.inchainRev; this.colorchain = s.colorchain; this.colorchainRev = s.colorchainRev; }
  $clear(): void { this.type = 0; this.co = 0; this.from = null; this.to = null; this.outchain = null; this.outchainRev = null; this.inchain = null; this.inchainRev = null; this.colorchain = null; this.colorchainRev = null; }
  static at(p: arc, i: number): arc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["type", 0, "i32", 0], ["co", 4, "i16", 0], ["from", 8, "ptr", 0], ["to", 16, "ptr", 0], ["outchain", 24, "ptr", 0], ["outchainRev", 32, "ptr", 0], ["inchain", 40, "ptr", 0], ["inchainRev", 48, "ptr", 0], ["colorchain", 56, "ptr", 0], ["colorchainRev", 64, "ptr", 0]];
}

export class arcbatch extends Struct {
  /** chain link */
  next: arcbatch = null;
  /** number of arcs allocated in this arcbatch */
  narcs: number = 0;
  a: arc[] = null;
  $copy(s: any): void { this.next = s.next; this.narcs = s.narcs; }
  $clear(): void { this.next = null; this.narcs = 0; }
  static at(p: arcbatch, i: number): arcbatch { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["next", 0, "ptr", 0], ["narcs", 8, "un64", 0], ["a", 16, "obj[]", -1, () => arc]];
}

export class state extends Struct {
  /** state number, zero and up; or FREESTATE */
  no: number = 0;
  /** marks special states */
  flag: number = 0;
  /** number of inarcs */
  nins: number = 0;
  /** number of outarcs */
  nouts: number = 0;
  /** chain of inarcs */
  ins: arc = null;
  /** chain of outarcs */
  outs: arc = null;
  /** temporary for traversal algorithms */
  tmp: state = null;
  /** chain for traversing all live states */
  next: state = null;
  /** back-link in chain of all live states */
  prev: state = null;
  $copy(s: any): void { this.no = s.no; this.flag = s.flag; this.nins = s.nins; this.nouts = s.nouts; this.ins = s.ins; this.outs = s.outs; this.tmp = s.tmp; this.next = s.next; this.prev = s.prev; }
  $clear(): void { this.no = 0; this.flag = 0; this.nins = 0; this.nouts = 0; this.ins = null; this.outs = null; this.tmp = null; this.next = null; this.prev = null; }
  static at(p: state, i: number): state { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["no", 0, "i32", 0], ["flag", 4, "i8", 0], ["nins", 8, "i32", 0], ["nouts", 12, "i32", 0], ["ins", 16, "ptr", 0], ["outs", 24, "ptr", 0], ["tmp", 32, "ptr", 0], ["next", 40, "ptr", 0], ["prev", 48, "ptr", 0]];
}

export class statebatch extends Struct {
  /** chain link */
  next: statebatch = null;
  /** number of states allocated in this batch */
  nstates: number = 0;
  s: state[] = null;
  $copy(s: any): void { this.next = s.next; this.nstates = s.nstates; }
  $clear(): void { this.next = null; this.nstates = 0; }
  static at(p: statebatch, i: number): statebatch { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["next", 0, "ptr", 0], ["nstates", 8, "un64", 0], ["s", 16, "obj[]", -1, () => state]];
}

export class nfa extends Struct {
  /** pre-initial state */
  pre: state = null;
  /** initial state */
  init: state = null;
  /** final state */
  final: state = null;
  /** post-final state */
  post: state = null;
  /** for numbering states */
  nstates: number = 0;
  /** chain of live states */
  states: state = null;
  /** tail of the chain */
  slast: state = null;
  /** chain of free states */
  freestates: state = null;
  /** chain of free arcs */
  freearcs: arc = null;
  /** chain of statebatches */
  lastsb: statebatch = null;
  /** chain of arcbatches */
  lastab: arcbatch = null;
  /** number of states consumed from *lastsb */
  lastsbused: number = 0;
  /** number of arcs consumed from *lastab */
  lastabused: number = 0;
  /** the color map */
  cm: colormap = null;
  /** colors, if any, assigned to BOS and BOL */
  bos: Arr<color> = new Int16Array(2);
  /** colors, if any, assigned to EOS and EOL */
  eos: Arr<color> = new Int16Array(2);
  /** flags to pass forward to cNFA */
  flags: number = 0;
  /** min number of chrs to match, if matchall */
  minmatchall: number = 0;
  /** max number of chrs to match, or DUPINF */
  maxmatchall: number = 0;
  /** simplifies compile error reporting */
  v: vars = null;
  /** parent NFA, if any */
  parent: nfa = null;
  $copy(s: any): void { this.pre = s.pre; this.init = s.init; this.final = s.final; this.post = s.post; this.nstates = s.nstates; this.states = s.states; this.slast = s.slast; this.freestates = s.freestates; this.freearcs = s.freearcs; this.lastsb = s.lastsb; this.lastab = s.lastab; this.lastsbused = s.lastsbused; this.lastabused = s.lastabused; this.cm = s.cm; setArr(this.bos, s.bos, 2); setArr(this.eos, s.eos, 2); this.flags = s.flags; this.minmatchall = s.minmatchall; this.maxmatchall = s.maxmatchall; this.v = s.v; this.parent = s.parent; }
  $clear(): void { this.pre = null; this.init = null; this.final = null; this.post = null; this.nstates = 0; this.states = null; this.slast = null; this.freestates = null; this.freearcs = null; this.lastsb = null; this.lastab = null; this.lastsbused = 0; this.lastabused = 0; this.cm = null; zeroArr(this.bos, "i16", 2, null); zeroArr(this.eos, "i16", 2, null); this.flags = 0; this.minmatchall = 0; this.maxmatchall = 0; this.v = null; this.parent = null; }
  static at(p: nfa, i: number): nfa { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 152;
  static $layout: Layout = [["pre", 0, "ptr", 0], ["init", 8, "ptr", 0], ["final", 16, "ptr", 0], ["post", 24, "ptr", 0], ["nstates", 32, "i32", 0], ["states", 40, "ptr", 0], ["slast", 48, "ptr", 0], ["freestates", 56, "ptr", 0], ["freearcs", 64, "ptr", 0], ["lastsb", 72, "ptr", 0], ["lastab", 80, "ptr", 0], ["lastsbused", 88, "un64", 0], ["lastabused", 96, "un64", 0], ["cm", 104, "ptr", 0], ["bos", 112, "i16[]", 2], ["eos", 116, "i16[]", 2], ["flags", 120, "i32", 0], ["minmatchall", 124, "i32", 0], ["maxmatchall", 128, "i32", 0], ["v", 136, "ptr", 0], ["parent", 144, "ptr", 0]];
}

/**
 * definitions for compacted NFA
 *
 * The main space savings in a compacted NFA is from making the arcs as small
 * as possible.  We store only the transition color and next-state number for
 * each arc.  The list of out arcs for each state is an array beginning at
 * cnfa.states[statenumber], and terminated by a dummy carc struct with
 * co == COLORLESS.
 *
 * The non-dummy carc structs are of two types: plain arcs and LACON arcs.
 * Plain arcs just store the transition color number as "co".  LACON arcs
 * store the lookaround constraint number plus cnfa.ncolors as "co".  LACON
 * arcs can be distinguished from plain by testing for co >= cnfa.ncolors.
 *
 * Note that in a plain arc, "co" can be RAINBOW; since that's negative,
 * it doesn't break the rule about how to recognize LACON arcs.
 *
 * We have special markings for "trivial" NFAs that can match any string
 * (possibly with limits on the number of characters therein).  In such a
 * case, flags & MATCHALL is set (and HASLACONS can't be set).  Then the
 * fields minmatchall and maxmatchall give the minimum and maximum numbers
 * of characters to match.  For example, ".*" produces minmatchall = 0
 * and maxmatchall = DUPINF, while ".+" produces minmatchall = 1 and
 * maxmatchall = DUPINF.
 */
export class carc extends Struct {
  /** COLORLESS is list terminator */
  co: color = 0;
  /** next-state number */
  to: number = 0;
  $copy(s: any): void { this.co = s.co; this.to = s.to; }
  $clear(): void { this.co = 0; this.to = 0; }
  static at(p: carc, i: number): carc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["co", 0, "i16", 0], ["to", 4, "i32", 0]];
}

export class cnfa extends Struct {
  /** number of states */
  nstates: number = 0;
  /** number of colors (max color in use + 1) */
  ncolors: number = 0;
  /** bitmask of the following flags: */
  flags: number = 0;
  /** setup state number */
  pre: number = 0;
  /** teardown state number */
  post: number = 0;
  /** colors, if any, assigned to BOS and BOL */
  bos: Arr<color> = new Int16Array(2);
  /** colors, if any, assigned to EOS and EOL */
  eos: Arr<color> = new Int16Array(2);
  /** vector of per-state flags bytes */
  stflags: Ptr = null;
  /** vector of pointers to outarc lists */
  states: Arr<carc> = null;
  /** the area for the lists */
  arcs: carc = null;
  /** min number of chrs to match */
  minmatchall: number = 0;
  /** max number of chrs to match, or DUPINF */
  maxmatchall: number = 0;
  $copy(s: any): void { this.nstates = s.nstates; this.ncolors = s.ncolors; this.flags = s.flags; this.pre = s.pre; this.post = s.post; setArr(this.bos, s.bos, 2); setArr(this.eos, s.eos, 2); this.stflags = s.stflags; this.states = s.states; this.arcs = s.arcs; this.minmatchall = s.minmatchall; this.maxmatchall = s.maxmatchall; }
  $clear(): void { this.nstates = 0; this.ncolors = 0; this.flags = 0; this.pre = 0; this.post = 0; zeroArr(this.bos, "i16", 2, null); zeroArr(this.eos, "i16", 2, null); this.stflags = null; this.states = null; this.arcs = null; this.minmatchall = 0; this.maxmatchall = 0; }
  static at(p: cnfa, i: number): cnfa { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["nstates", 0, "i32", 0], ["ncolors", 4, "i32", 0], ["flags", 8, "i32", 0], ["pre", 12, "i32", 0], ["post", 16, "i32", 0], ["bos", 20, "i16[]", 2], ["eos", 24, "i16[]", 2], ["stflags", 32, "ptr", 0], ["states", 40, "ptr", 0], ["arcs", 48, "ptr", 0], ["minmatchall", 56, "i32", 0], ["maxmatchall", 60, "i32", 0]];
}

/**
 * subexpression tree
 *
 * "op" is one of:
 *   '='  plain regex without interesting substructure (implemented as DFA)
 *   'b'  back-reference (has no substructure either)
 *   '('  no-op capture node: captures the match of its single child
 *   '.'  concatenation: matches a match for first child, then second child
 *   '|'  alternation: matches a match for any of its children
 *   '*'  iteration: matches some number of matches of its single child
 *
 * An alternation node can have any number of children (but at least two),
 * linked through their sibling fields.
 *
 * A concatenation node must have exactly two children.  It might be useful
 * to support more, but that would complicate the executor.  Note that it is
 * the first child's greediness that determines the node's preference for
 * where to split a match.
 *
 * Note: when a backref is directly quantified, we stick the min/max counts
 * into the backref rather than plastering an iteration node on top.  This is
 * for efficiency: there is no need to search for possible division points.
 */
export class subre_ extends Struct {
  /** see type codes above */
  op: number = 0;
  flags: number = 0;
  /** LATYPE code, if lookaround constraint */
  latype: number = 0;
  /** ID of subre (1..ntree-1) */
  id: number = 0;
  /** if capture node, subno to capture into */
  capno: number = 0;
  /** if backref node, subno it refers to */
  backno: number = 0;
  /** min repetitions for iteration or backref */
  min: number = 0;
  /** max repetitions for iteration or backref */
  max: number = 0;
  /** first child, if any (also freelist chain) */
  child$v: subre_ = null;
  child$p: Arr<subre_> = null;
  get child(): subre_ { const p = this.child$p; return p === null ? this.child$v : p[0]; }
  set child(v: subre_) { const p = this.child$p; if (p === null) this.child$v = v; else p[0] = v; }
  get child$(): Arr<subre_> { return (this.child$p ??= fieldBox(this.child$v, "ptr")); }
  /** next child of same parent, if any */
  sibling: subre_ = null;
  /** outarcs from here... */
  begin: state = null;
  /** ...ending in inarcs here */
  end: state = null;
  /** compacted NFA, if any */
  cnfa: cnfa = new cnfa();
  /** for bookkeeping and error cleanup */
  chain: subre_ = null;
  $copy(s: any): void { this.op = s.op; this.flags = s.flags; this.latype = s.latype; this.id = s.id; this.capno = s.capno; this.backno = s.backno; this.min = s.min; this.max = s.max; this.child = s.child; this.sibling = s.sibling; this.begin = s.begin; this.end = s.end; this.cnfa.$set(s.cnfa); this.chain = s.chain; }
  $clear(): void { this.op = 0; this.flags = 0; this.latype = 0; this.id = 0; this.capno = 0; this.backno = 0; this.min = 0; this.max = 0; this.child = null; this.sibling = null; this.begin = null; this.end = null; this.cnfa.$zero(); this.chain = null; }
  static at(p: subre_, i: number): subre_ { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 128;
  static $layout: Layout = [["op", 0, "i8", 0], ["flags", 1, "i8", 0], ["latype", 2, "i8", 0], ["id", 4, "i32", 0], ["capno", 8, "i32", 0], ["backno", 12, "i32", 0], ["min", 16, "i16", 0], ["max", 18, "i16", 0], ["child", 24, "ptr", 0], ["sibling", 32, "ptr", 0], ["begin", 40, "ptr", 0], ["end", 48, "ptr", 0], ["cnfa", 56, "obj", 0, () => cnfa], ["chain", 120, "ptr", 0]];
}

/**
 * table of function pointers for generic manipulation functions
 * A regex_t's re_fns points to one of these.
 */
export class fns extends Struct {
  free: (a0: pg_regex_t) => void = null;
  stack_too_deep: () => number = null;
  $copy(s: any): void { this.free = s.free; this.stack_too_deep = s.stack_too_deep; }
  $clear(): void { this.free = null; this.stack_too_deep = null; }
  static at(p: fns, i: number): fns { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["free", 0, "ptr", 0], ["stack_too_deep", 8, "ptr", 0]];
}

/** the insides of a regex_t, hidden behind a void * */
export class guts extends Struct {
  magic: number = 0;
  /** copy of compile flags */
  cflags: number = 0;
  /** copy of re_info */
  info: number = 0;
  /** copy of re_nsub */
  nsub: number = 0;
  tree: subre_ = null;
  /** for fast preliminary search */
  search: cnfa = new cnfa();
  /** number of subre's, plus one */
  ntree: number = 0;
  cmap: colormap = new colormap();
  compare: (a0: Arr<chr>, a1: Arr<chr>, a2: number) => number = null;
  /** lookaround-constraint vector */
  lacons: subre_ = null;
  nlacons: number = 0;
  $copy(s: any): void { this.magic = s.magic; this.cflags = s.cflags; this.info = s.info; this.nsub = s.nsub; this.tree = s.tree; this.search.$set(s.search); this.ntree = s.ntree; this.cmap.$set(s.cmap); this.compare = s.compare; this.lacons = s.lacons; this.nlacons = s.nlacons; }
  $clear(): void { this.magic = 0; this.cflags = 0; this.info = 0; this.nsub = 0; this.tree = null; this.search.$zero(); this.ntree = 0; this.cmap.$zero(); this.compare = null; this.lacons = null; this.nlacons = 0; }
  static at(p: guts, i: number): guts { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 600;
  static $layout: Layout = [["magic", 0, "i32", 0], ["cflags", 4, "i32", 0], ["info", 8, "n64", 0], ["nsub", 16, "un64", 0], ["tree", 24, "ptr", 0], ["search", 32, "obj", 0, () => cnfa], ["ntree", 96, "i32", 0], ["cmap", 104, "obj", 0, () => colormap], ["compare", 576, "ptr", 0], ["lacons", 584, "ptr", 0], ["nlacons", 592, "i32", 0]];
}
