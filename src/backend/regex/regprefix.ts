// regprefix.c
//   Extract a common prefix, if any, from a compiled regex.
//
//
// Portions Copyright (c) 2012-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1998, 1999 Henry Spencer
//
// IDENTIFICATION
//   src/backend/regex/regprefix.c
import { pg_reg_getcolor, pg_set_regex_collation } from './regcomp.ts';
import { REG_ESPACE, REG_EXACT, REG_INVARG, REG_MIXED, REG_NOMATCH, REG_PREFIX, REG_UIMPOSSIBLE } from '../../include/regex/regex.ts';
import { COLORLESS, MATCHALL, RAINBOW, REMAGIC, carc, colordesc, guts } from '../../include/regex/regguts.ts';
import { Arr, asObj, numbers } from '../../runtime/c.ts';
import { pfree } from '../../runtime/memory.ts';
import type { chr } from '../../include/regex/regcustom.ts';
import type { pg_regex_t } from '../../include/regex/regex.ts';
import type { cnfa, color, colormap } from '../../include/regex/regguts.ts';

// forward declarations

/**
 * pg_regprefix - get common prefix for regular expression
 *
 * Returns one of:
 * REG_NOMATCH: there is no common prefix of strings matching the regex
 * REG_PREFIX: there is a common prefix of strings matching the regex
 * REG_EXACT: all strings satisfying the regex must match the same string
 * or a REG_XXX error code
 *
 * In the non-failure cases, *string is set to a palloc'd string containing
 * the common prefix or exact value, of length *slength (measured in chrs
 * not bytes!).
 *
 * This function does not analyze all complex cases (such as lookaround
 * constraints) exactly.  Therefore it is possible that some strings matching
 * the reported prefix or exact-match string do not satisfy the regex.  But
 * it should never be the case that a string satisfying the regex does not
 * match the reported prefix or exact-match string.
 */
export function pg_regprefix(re: pg_regex_t, string: Arr<Arr<chr>>, slength: Arr<number>): number {
  let g: guts = null;
  let cnfa_: cnfa = null;
  let st: number = 0;
  // sanity checks
  if (string === null || slength === null) {
    return REG_INVARG;
  }
  string[0] = null; // initialize for failure cases
  slength[0] = 0;
  if (re === null || re.re_magic !== REMAGIC) {
    return REG_INVARG;
  }
  if (re.re_csize !== 4) {
    return REG_MIXED;
  }
  // Initialize locale-dependent support
  pg_set_regex_collation(re.re_collation);
  // setup
  g = asObj(guts, re.re_guts);
  if (g.info & REG_UIMPOSSIBLE) {
    return REG_NOMATCH;
  }
  // This implementation considers only the search NFA for the topmost regex
  // tree node.  Therefore, constraints such as backrefs are not fully
  // applied, which is allowed per the function's API spec.
  cnfa_ = g.tree.cnfa;
  // matchall NFAs never have a fixed prefix
  if (cnfa_.flags & MATCHALL) {
    return REG_NOMATCH;
  }
  // Since a correct NFA should never contain any exit-free loops, it should
  // not be possible for our traversal to return to a previously visited NFA
  // state.  Hence we need at most nstates chrs in the output string.
  string[0] = numbers(Uint32Array, cnfa_.nstates);
  if (string[0] === null) {
    return REG_ESPACE;
  }
  // do it
  st = findprefix(cnfa_, g.cmap, string[0], slength);
  // clean up
  if (st !== REG_PREFIX && st !== REG_EXACT) {
    pfree(string[0]);
    string[0] = null;
    slength[0] = 0;
  }
  return st;
}

/**
 * findprefix - extract common prefix from cNFA
 *
 * Results are returned into the preallocated chr array string[], with
 * *slength (which must be preset to zero) incremented for each chr.
 */
export function findprefix(cnfa_: cnfa, cm: colormap, string: Arr<chr>, slength: Arr<number>): number {
  let st: number = 0;
  let nextst: number = 0;
  let thiscolor: color = 0;
  let c: chr = 0;
  let ca: carc = null;
  // The "pre" state must have only BOS/BOL outarcs, else pattern isn't
  // anchored left.  If we have both BOS and BOL, they must go to the same
  // next state.
  st = cnfa_.pre;
  nextst = -1;
  for (ca = cnfa_.states[st]; ca.co !== COLORLESS; ca = carc.at(ca, 1)) {
    if (ca.co === cnfa_.bos[0] || ca.co === cnfa_.bos[1]) {
      if (nextst === -1) {
        nextst = ca.to;
      } else if (nextst !== ca.to) {
        return REG_NOMATCH;
      }
    } else {
      return REG_NOMATCH;
    }
  }
  if (nextst === -1) {
    return REG_NOMATCH;
  }
  // Scan through successive states, stopping as soon as we find one with
  // more than one acceptable transition character (either multiple colors
  // on out-arcs, or a color with more than one member chr).
  //
  // We could find a state with multiple out-arcs that are all labeled with
  // the same singleton color; this comes from patterns like "^ab(cde|cxy)".
  // In that case we add the chr "c" to the output string but then exit the
  // loop with nextst == -1.  This leaves a little bit on the table: if the
  // pattern is like "^ab(cde|cdy)", we won't notice that "d" could be added
  // to the prefix.  But chasing multiple parallel state chains doesn't seem
  // worth the trouble.
  do {
    st = nextst;
    nextst = -1;
    thiscolor = COLORLESS;
    for (ca = cnfa_.states[st]; ca.co !== COLORLESS; ca = carc.at(ca, 1)) {
      // We can ignore BOS/BOL arcs
      if (ca.co === cnfa_.bos[0] || ca.co === cnfa_.bos[1]) {
        continue;
      }
      // ... but EOS/EOL arcs terminate the search, as do RAINBOW arcs
      // and LACONs
      if (ca.co === cnfa_.eos[0] || ca.co === cnfa_.eos[1] || ca.co === RAINBOW || ca.co >= cnfa_.ncolors) {
        thiscolor = COLORLESS;
        break;
      }
      if (thiscolor === COLORLESS) {
        // First plain outarc
        thiscolor = ca.co;
        nextst = ca.to;
      } else if (thiscolor === ca.co) {
        // Another plain outarc for same color
        nextst = -1;
      } else {
        // More than one plain outarc color terminates the search
        thiscolor = COLORLESS;
        break;
      }
    }
    // Done if we didn't find exactly one color on plain outarcs
    if (thiscolor === COLORLESS) {
      break;
    }
    // The color must be a singleton
    if (colordesc.at(cm.cd, thiscolor).nschrs !== 1) {
      break;
    }
    // Must not have any high-color-map entries
    if (colordesc.at(cm.cd, thiscolor).nuchrs !== 0) {
      break;
    }
    // Identify the color's sole member chr and add it to the prefix
    // string.  In general the colormap data structure doesn't provide a
    // way to find color member chrs, except by trying GETCOLOR() on each
    // possible chr value, which won't do at all.  However, for the cases
    // we care about it should be sufficient to test the "firstchr" value,
    // that is the first chr ever added to the color.  There are cases
    // where this might no longer be a member of the color (so we do need
    // to test), but none of them are likely to arise for a character that
    // is a member of a common prefix.  If we do hit such a corner case,
    // we just fall out without adding anything to the prefix string.
    c = colordesc.at(cm.cd, thiscolor).firstchr;
    if ((c <= 0x7ff ? cm.locolormap[(c - 0x0) >>> 0] : pg_reg_getcolor(cm, c)) !== thiscolor) {
      break;
    }
    string[slength[0]++] = c;
    // Advance to next state, but only if we have a unique next state
  } while (nextst !== -1);
  // If we ended at a state that only has EOS/EOL outarcs leading to the
  // "post" state, then we have an exact-match string.  Note this is true
  // even if the string is of zero length.
  nextst = -1;
  for (ca = cnfa_.states[st]; ca.co !== COLORLESS; ca = carc.at(ca, 1)) {
    if (ca.co === cnfa_.eos[0] || ca.co === cnfa_.eos[1]) {
      if (nextst === -1) {
        nextst = ca.to;
      } else if (nextst !== ca.to) {
        nextst = -1;
        break;
      }
    } else {
      nextst = -1;
      break;
    }
  }
  if (nextst === cnfa_.post) {
    return REG_EXACT;
  }
  // Otherwise, if we were unable to identify any prefix characters, say
  // NOMATCH --- the pattern is anchored left, but doesn't specify any
  // particular first character.
  if (slength[0] > 0) {
    return REG_PREFIX;
  }
  return REG_NOMATCH;
}
