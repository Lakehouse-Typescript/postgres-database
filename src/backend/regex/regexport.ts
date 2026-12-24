// regexport.c
//   Functions for exporting info about a regex's NFA
//
// In this implementation, the NFA defines a necessary but not sufficient
// condition for a string to match the regex: that is, there can be strings
// that match the NFA but don't match the full regex, but not vice versa.
// Thus, for example, it is okay for the functions below to treat lookaround
// constraints as no-ops, since they merely constrain the string some more.
//
// Notice that these functions return info into caller-provided arrays
// rather than doing their own malloc's.  This simplifies the APIs by
// eliminating a class of error conditions, and in the case of colors
// allows the caller to decide how big is too big to bother with.
//
//
// Portions Copyright (c) 2013-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1998, 1999 Henry Spencer
//
// IDENTIFICATION
//   src/backend/regex/regexport.c
import { CHR_MIN, MAX_SIMPLE_CHR } from '../../include/regex/regcustom.ts';
import { regex_arc_t } from '../../include/regex/regexport.ts';
import { COLORLESS, PSEUDO, carc, colordesc, guts } from '../../include/regex/regguts.ts';
import { Arr, asObj } from '../../runtime/c.ts';
import { check_stack_depth } from '../../runtime/sys.ts';
import type { pg_wchar } from '../../include/mb/pg_wchar.ts';
import type { chr } from '../../include/regex/regcustom.ts';
import type { pg_regex_t } from '../../include/regex/regex.ts';
import type { cnfa, colormap } from '../../include/regex/regguts.ts';

/** Get total number of NFA states. */
export function pg_reg_getnumstates(regex: pg_regex_t): number {
  let cnfa_: cnfa = null;
  cnfa_ = asObj(guts, regex.re_guts).search;
  return cnfa_.nstates;
}

/** Get initial state of NFA. */
export function pg_reg_getinitialstate(regex: pg_regex_t): number {
  let cnfa_: cnfa = null;
  cnfa_ = asObj(guts, regex.re_guts).search;
  return cnfa_.pre;
}

/** Get final state of NFA. */
export function pg_reg_getfinalstate(regex: pg_regex_t): number {
  let cnfa_: cnfa = null;
  cnfa_ = asObj(guts, regex.re_guts).search;
  return cnfa_.post;
}

/**
 * pg_reg_getnumoutarcs() and pg_reg_getoutarcs() mask the existence of LACON
 * arcs from the caller, treating any LACON as being automatically satisfied.
 * Since the output representation does not support arcs that consume no
 * character when traversed, we have to recursively traverse LACON arcs here,
 * and report whatever normal arcs are reachable by traversing LACON arcs.
 * Note that this wouldn't work if it were possible to reach the final state
 * via LACON traversal, but the regex library never builds NFAs that have
 * LACON arcs leading directly to the final state.  (This is because the
 * regex executor is designed to consume one character beyond the nominal
 * match end --- possibly an EOS indicator --- so there is always a set of
 * ordinary arcs leading to the final state.)
 *
 * traverse_lacons is a recursive subroutine used by both exported functions
 * to count and then emit the reachable regular arcs.  *arcs_count is
 * incremented by the number of reachable arcs, and as many as will fit in
 * arcs_len (possibly 0) are emitted into arcs[].
 */
export function traverse_lacons(cnfa_: cnfa, st: number, arcs_count: Arr<number>, arcs: regex_arc_t, arcs_len: number): void {
  let ca: carc = null;
  // Since this function recurses, it could theoretically be driven to stack
  // overflow.  In practice, this is mostly useful to backstop against a
  // failure of the regex compiler to remove a loop of LACON arcs.
  check_stack_depth();
  for (ca = cnfa_.states[st]; ca.co !== COLORLESS; ca = carc.at(ca, 1)) {
    if (ca.co < cnfa_.ncolors) {
      // Ordinary arc, so count and possibly emit it
      const ndx: number = arcs_count[0]++;
      if (ndx < arcs_len) {
        regex_arc_t.at(arcs, ndx).co = ca.co;
        regex_arc_t.at(arcs, ndx).to = ca.to;
      }
    } else {
      // LACON arc --- assume it's satisfied and recurse...
      // ... but first, assert it doesn't lead directly to post state
      traverse_lacons(cnfa_, ca.to, arcs_count, arcs, arcs_len);
    }
  }
}

/** Get number of outgoing NFA arcs of state number "st". */
export function pg_reg_getnumoutarcs(regex: pg_regex_t, st: number): number {
  let cnfa_: cnfa = null;
  const arcs_count = [0];
  cnfa_ = asObj(guts, regex.re_guts).search;
  if (st < 0 || st >= cnfa_.nstates) {
    return 0;
  }
  arcs_count[0] = 0;
  traverse_lacons(cnfa_, st, arcs_count, null, 0);
  return arcs_count[0];
}

/**
 * Write array of outgoing NFA arcs of state number "st" into arcs[],
 * whose length arcs_len must be at least as long as indicated by
 * pg_reg_getnumoutarcs(), else not all arcs will be returned.
 */
export function pg_reg_getoutarcs(regex: pg_regex_t, st: number, arcs: regex_arc_t, arcs_len: number): void {
  let cnfa_: cnfa = null;
  const arcs_count = [0];
  cnfa_ = asObj(guts, regex.re_guts).search;
  if (st < 0 || st >= cnfa_.nstates || arcs_len <= 0) {
    return;
  }
  arcs_count[0] = 0;
  traverse_lacons(cnfa_, st, arcs_count, arcs, arcs_len);
}

/** Get total number of colors. */
export function pg_reg_getnumcolors(regex: pg_regex_t): number {
  let cm: colormap = null;
  cm = asObj(guts, regex.re_guts).cmap;
  return cm.max + 1 | 0;
}

/**
 * Check if color is beginning of line/string.
 *
 * (We might at some point need to offer more refined handling of pseudocolors,
 * but this will do for now.)
 */
export function pg_reg_colorisbegin(regex: pg_regex_t, co: number): number {
  let cnfa_: cnfa = null;
  cnfa_ = asObj(guts, regex.re_guts).search;
  if (co === cnfa_.bos[0] || co === cnfa_.bos[1]) {
    return 1;
  } else {
    return 0;
  }
}

/** Check if color is end of line/string. */
export function pg_reg_colorisend(regex: pg_regex_t, co: number): number {
  let cnfa_: cnfa = null;
  cnfa_ = asObj(guts, regex.re_guts).search;
  if (co === cnfa_.eos[0] || co === cnfa_.eos[1]) {
    return 1;
  } else {
    return 0;
  }
}

/**
 * Get number of member chrs of color number "co".
 *
 * Note: we return -1 if the color number is invalid, or if it is a special
 * color (WHITE, RAINBOW, or a pseudocolor), or if the number of members is
 * uncertain.
 * Callers should not try to extract the members if -1 is returned.
 */
export function pg_reg_getnumcharacters(regex: pg_regex_t, co: number): number {
  let cm: colormap = null;
  cm = asObj(guts, regex.re_guts).cmap;
  if (co <= 0 || co > cm.max) {
    // <= 0 rejects WHITE and RAINBOW
    return -1;
  }
  if (colordesc.at(cm.cd, co).flags & PSEUDO) {
    // also pseudocolors (BOS etc)
    return -1;
  }
  // If the color appears anywhere in the high colormap, treat its number of
  // members as uncertain.  In principle we could determine all the specific
  // chrs corresponding to each such entry, but it would be expensive
  // (particularly if character class tests are required) and it doesn't
  // seem worth it.
  if (colordesc.at(cm.cd, co).nuchrs !== 0) {
    return -1;
  }
  // OK, return the known number of member chrs
  return colordesc.at(cm.cd, co).nschrs;
}

/**
 * Write array of member chrs of color number "co" into chars[],
 * whose length chars_len must be at least as long as indicated by
 * pg_reg_getnumcharacters(), else not all chars will be returned.
 *
 * Fetching the members of WHITE, RAINBOW, or a pseudocolor is not supported.
 *
 * Caution: this is a relatively expensive operation.
 */
export function pg_reg_getcharacters(regex: pg_regex_t, co: number, chars_in: Arr<pg_wchar>, chars_len: number): void {
  let chars$ = chars_in, chars = 0;
  let cm: colormap = null;
  let c: chr = 0;
  cm = asObj(guts, regex.re_guts).cmap;
  if (co <= 0 || co > cm.max || chars_len <= 0) {
    return;
  }
  if (colordesc.at(cm.cd, co).flags & PSEUDO) {
    return;
  }
  // We need only examine the low character map; there should not be any
  // matching entries in the high map.
  for (c = CHR_MIN; c <= MAX_SIMPLE_CHR; c++) {
    if (cm.locolormap[(c - CHR_MIN) >>> 0] === co) {
      chars$[chars++] = c;
      if (--chars_len === 0) {
        break;
      }
    }
  }
}
