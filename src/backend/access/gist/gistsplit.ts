// gistsplit.c
//   Multi-column page splitting algorithm
//
// This file is concerned with making good page-split decisions in multi-column
// GiST indexes.  The opclass-specific picksplit functions can only be expected
// to produce answers based on a single column.  We first run the picksplit
// function for column 1; then, if there are more columns, we check if any of
// the tuples are "don't cares" so far as the column 1 split is concerned
// (that is, they could go to either side for no additional penalty).  If so,
// we try to redistribute those tuples on the basis of the next column.
// Repeat till we're out of columns.
//
// gistSplitByKey() is the entry point to this file.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/gist/gistsplit.c
import { gistDeCompressAtt, gistKeyIsEQ, gistMakeUnionItVec, gistMakeUnionKey, gistdentryinit, gistpenalty } from './gistutil.ts';
import { errcode, errhint, errmsg } from '../../utils/error/elog.ts';
import { FunctionCall2Coll } from '../../utils/fmgr/fmgr.ts';
import { GEVHDRSZ, GISTENTRY, GIST_SPLITVEC, GistEntryVector } from '../../../include/access/gist.ts';
import { index_getattr } from '../../../include/access/itup.inline.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { Arr, Datum, Layout, Ptr, Struct, allocArr, allocArray, allocOf, assignAs, copyAs, copyNumbers, elemAt, firstOf, newArray, numbers } from '../../../runtime/c.ts';
import { ereport } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { GISTSTATE, GistSplitVector } from '../../../include/access/gist_private.ts';
import type { IndexTupleData } from '../../../include/access/itup.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export class GistSplitUnion extends Struct {
  entries: Arr<OffsetNumber> = null;
  len: number = 0;
  attr: Arr<Datum> = null;
  isnull: Arr<boolean> = null;
  dontcare: Arr<boolean> = null;
  $copy(s: any): void { this.entries = s.entries; this.len = s.len; this.attr = s.attr; this.isnull = s.isnull; this.dontcare = s.dontcare; }
  $clear(): void { this.entries = null; this.len = 0; this.attr = null; this.isnull = null; this.dontcare = null; }
  static at(p: GistSplitUnion, i: number): GistSplitUnion { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["entries", 0, "ptr", 0], ["len", 8, "i32", 0], ["attr", 16, "ptr", 0], ["isnull", 24, "ptr", 0], ["dontcare", 32, "ptr", 0]];
}

/** For error reports. */
const $c = 'gistsplit.c';

/**
 * Form unions of subkeys in itvec[] entries listed in gsvp->entries[],
 * ignoring any tuples that are marked in gsvp->dontcare[].  Subroutine for
 * gistunionsubkey.
 */
export function gistunionsubkeyvec(giststate: GISTSTATE, itvec: Arr<IndexTupleData>, gsvp: GistSplitUnion): void {
  let cleanedItVec: Arr<IndexTupleData> = null;
  let i: number = 0;
  let cleanedLen: number = 0;
  cleanedItVec = newArray(gsvp.len, null);
  for (i = 0; i < gsvp.len; i++) {
    if (gsvp.dontcare !== null && gsvp.dontcare[gsvp.entries[i]]) {
      continue;
    }
    cleanedItVec[cleanedLen++] = itvec[gsvp.entries[i] - 1];
  }
  gistMakeUnionItVec(giststate, cleanedItVec, cleanedLen, gsvp.attr, gsvp.isnull);
  pfree(cleanedItVec);
}

/**
 * Recompute unions of left- and right-side subkeys after a page split,
 * ignoring any tuples that are marked in spl->spl_dontcare[].
 *
 * Note: we always recompute union keys for all index columns.  In some cases
 * this might represent duplicate work for the leftmost column(s), but it's
 * not safe to assume that "zero penalty to move a tuple" means "the union
 * key doesn't change at all".  Penalty functions aren't 100% accurate.
 */
export function gistunionsubkey(giststate: GISTSTATE, itvec: Arr<IndexTupleData>, spl: GistSplitVector): void {
  const gsvp = new GistSplitUnion();
  gsvp.dontcare = spl.spl_dontcare;
  gsvp.entries = spl.spl_left;
  gsvp.len = spl.spl_nleft;
  gsvp.attr = spl.spl_lattr;
  gsvp.isnull = spl.spl_lisnull;
  gistunionsubkeyvec(giststate, itvec, gsvp);
  gsvp.entries = spl.spl_right;
  gsvp.len = spl.spl_nright;
  gsvp.attr = spl.spl_rattr;
  gsvp.isnull = spl.spl_risnull;
  gistunionsubkeyvec(giststate, itvec, gsvp);
}

/**
 * Find tuples that are "don't cares", that is could be moved to the other
 * side of the split with zero penalty, so far as the attno column is
 * concerned.
 *
 * Don't-care tuples are marked by setting the corresponding entry in
 * spl->spl_dontcare[] to "true".  Caller must have initialized that array
 * to zeroes.
 *
 * Returns number of don't-cares found.
 */
export function findDontCares(r: RelationData, giststate: GISTSTATE, valvec: GISTENTRY, spl: GistSplitVector, attno: number): number {
  let i: number = 0;
  let NumDontCare: number = 0;
  const entry = new GISTENTRY();
  // First, search the left-side tuples to see if any have zero penalty to
  // be added to the right-side union key.
  //
  // attno column is known all-not-null (see gistSplitByKey), so we need not
  // check for nulls
  entry.key = spl.spl_rdatum;
  entry.rel = r;
  entry.page = null;
  entry.offset = 0;
  entry.leafkey = false;
  for (i = 0; i < spl.spl_nleft; i++) {
    const j: number = spl.spl_left[i];
    const penalty: number = gistpenalty(giststate, attno, entry, false, GISTENTRY.at(valvec, j), false);
    if (penalty === 0) {
      spl.spl_dontcare[j] = true;
      NumDontCare++;
    }
  }
  // And conversely for the right-side tuples
  entry.key = spl.spl_ldatum;
  entry.rel = r;
  entry.page = null;
  entry.offset = 0;
  entry.leafkey = false;
  for (i = 0; i < spl.spl_nright; i++) {
    const j: number = spl.spl_right[i];
    const penalty: number = gistpenalty(giststate, attno, entry, false, GISTENTRY.at(valvec, j), false);
    if (penalty === 0) {
      spl.spl_dontcare[j] = true;
      NumDontCare++;
    }
  }
  return NumDontCare;
}

/**
 * Remove tuples that are marked don't-cares from the tuple index array a[]
 * of length *len.  This is applied separately to the spl_left and spl_right
 * arrays.
 */
export function removeDontCares(a: Arr<OffsetNumber>, len: Arr<number>, dontcare: Arr<boolean>): void {
  let origlen: number = 0;
  let newlen: number = 0;
  let i: number = 0;
  let curwpos$: Arr<OffsetNumber> = null, curwpos = 0;
  origlen = newlen = len[0];
  curwpos$ = a, curwpos = 0;
  for (i = 0; i < origlen; i++) {
    const ai: OffsetNumber = a[i];
    if (dontcare[ai] === false) {
      // re-emit item into a[]
      curwpos$[curwpos] = ai;
      curwpos++;
    } else {
      newlen--;
    }
  }
  len[0] = newlen;
}

/**
 * Place a single don't-care tuple into either the left or right side of the
 * split, according to which has least penalty for merging the tuple into
 * the previously-computed union keys.  We need consider only columns starting
 * at attno.
 */
export function placeOne(r: RelationData, giststate: GISTSTATE, v: GistSplitVector, itup: IndexTupleData, off: OffsetNumber, attno: number): void {
  let toLeft: boolean = true;
  const isnull = newArray(32, false);
  const identry = allocArray(GISTENTRY, 32);
  gistDeCompressAtt(giststate, r, itup, null, 0, firstOf(identry), isnull);
  for (; attno < giststate.nonLeafTupdesc.natts; attno++) {
    let lpenalty: number = 0;
    let rpenalty: number = 0;
    const entry = new GISTENTRY();
    entry.key = v.spl_lattr[attno];
    entry.rel = r;
    entry.page = null;
    entry.offset = 0;
    entry.leafkey = false;
    lpenalty = gistpenalty(giststate, attno, entry, v.spl_lisnull[attno], GISTENTRY.at(firstOf(identry), attno), isnull[attno]);
    entry.key = v.spl_rattr[attno];
    entry.rel = r;
    entry.page = null;
    entry.offset = 0;
    entry.leafkey = false;
    rpenalty = gistpenalty(giststate, attno, entry, v.spl_risnull[attno], GISTENTRY.at(firstOf(identry), attno), isnull[attno]);
    if (lpenalty !== rpenalty) {
      if (lpenalty > rpenalty) {
        toLeft = false;
      }
      break;
    }
  }
  if (toLeft) {
    v.spl_left[v.spl_nleft++] = off;
  } else {
    v.spl_right[v.spl_nright++] = off;
  }
}

/**
 * Clean up when we did a secondary split but the user-defined PickSplit
 * method didn't support it (leaving spl_ldatum_exists or spl_rdatum_exists
 * true).
 *
 * We consider whether to swap the left and right outputs of the secondary
 * split; this can be worthwhile if the penalty for merging those tuples into
 * the previously chosen sets is less that way.
 *
 * In any case we must update the union datums for the current column by
 * adding in the previous union keys (oldL/oldR), since the user-defined
 * PickSplit method didn't do so.
 */
export function supportSecondarySplit(r: RelationData, giststate: GISTSTATE, attno: number, sv: GIST_SPLITVEC, oldL: Datum, oldR: Datum): void {
  let leaveOnLeft: boolean = true;
  const tmpBool = [false];
  const entryL = new GISTENTRY();
  entryL.key = oldL;
  entryL.rel = r;
  entryL.page = null;
  entryL.offset = 0;
  entryL.leafkey = false;
  const entryR = new GISTENTRY();
  entryR.key = oldR;
  entryR.rel = r;
  entryR.page = null;
  entryR.offset = 0;
  entryR.leafkey = false;
  const entrySL = new GISTENTRY();
  entrySL.key = sv.spl_ldatum;
  entrySL.rel = r;
  entrySL.page = null;
  entrySL.offset = 0;
  entrySL.leafkey = false;
  const entrySR = new GISTENTRY();
  entrySR.key = sv.spl_rdatum;
  entrySR.rel = r;
  entrySR.page = null;
  entrySR.offset = 0;
  entrySR.leafkey = false;
  if (sv.spl_ldatum_exists && sv.spl_rdatum_exists) {
    let penalty1: number = 0;
    let penalty2: number = 0;
    penalty1 = Math.fround(gistpenalty(giststate, attno, entryL, false, entrySL, false) + gistpenalty(giststate, attno, entryR, false, entrySR, false));
    penalty2 = Math.fround(gistpenalty(giststate, attno, entryL, false, entrySR, false) + gistpenalty(giststate, attno, entryR, false, entrySL, false));
    if (penalty1 > penalty2) {
      leaveOnLeft = false;
    }
  } else {
    const entry1: GISTENTRY = sv.spl_ldatum_exists ? entryL : entryR;
    let penalty1: number = 0;
    let penalty2: number = 0;
    // There is only one previously defined union, so we just choose swap
    // or not by lowest penalty for that side.  We can only get here if a
    // secondary split happened to have all NULLs in its column in the
    // tuples that the outer recursion level had assigned to one side.
    // (Note that the null checks in gistSplitByKey don't prevent the
    // case, because they'll only be checking tuples that were considered
    // don't-cares at the outer recursion level, not the tuples that went
    // into determining the passed-down left and right union keys.)
    penalty1 = gistpenalty(giststate, attno, entry1, false, entrySL, false);
    penalty2 = gistpenalty(giststate, attno, entry1, false, entrySR, false);
    if (penalty1 < penalty2) {
      leaveOnLeft = sv.spl_ldatum_exists;
    } else {
      leaveOnLeft = sv.spl_rdatum_exists;
    }
  }
  if (leaveOnLeft === false) {
    // swap left and right
    let off: Arr<OffsetNumber> = null;
    let noff: OffsetNumber = 0;
    let datum: Datum = 0;
    off = sv.spl_left;
    sv.spl_left = sv.spl_right;
    sv.spl_right = off;
    noff = sv.spl_nleft & 0xffff;
    sv.spl_nleft = sv.spl_nright;
    sv.spl_nright = noff;
    datum = sv.spl_ldatum;
    sv.spl_ldatum = sv.spl_rdatum;
    sv.spl_rdatum = datum;
    entrySL.key = sv.spl_ldatum;
    entrySL.rel = r;
    entrySL.page = null;
    entrySL.offset = 0;
    entrySL.leafkey = false;
    entrySR.key = sv.spl_rdatum;
    entrySR.rel = r;
    entrySR.page = null;
    entrySR.offset = 0;
    entrySR.leafkey = false;
  }
  if (sv.spl_ldatum_exists) {
    gistMakeUnionKey(giststate, attno, entryL, false, entrySL, false, sv.spl_ldatum$, tmpBool);
  }
  if (sv.spl_rdatum_exists) {
    gistMakeUnionKey(giststate, attno, entryR, false, entrySR, false, sv.spl_rdatum$, tmpBool);
  }
  sv.spl_ldatum_exists = sv.spl_rdatum_exists = false;
}

/**
 * Trivial picksplit implementation. Function called only
 * if user-defined picksplit puts all keys on the same side of the split.
 * That is a bug of user-defined picksplit but we don't want to fail.
 */
export function genericPickSplit(giststate: GISTSTATE, entryvec: GistEntryVector, v: GIST_SPLITVEC, attno: number): void {
  let i: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  const nbytes = [0];
  let evec: GistEntryVector = null;
  maxoff = entryvec.n - 1 & 0xffff;
  nbytes[0] = (maxoff + 2) * 2 | 0;
  v.spl_left = allocArr("u16", nbytes[0]);
  v.spl_right = allocArr("u16", nbytes[0]);
  v.spl_nleft = v.spl_nright = 0;
  for (i = FirstOffsetNumber; i <= maxoff; i = 1 + i & 0xffff) {
    if (i <= Math.trunc((maxoff - FirstOffsetNumber + 1) / 2)) {
      v.spl_left[v.spl_nleft] = i;
      v.spl_nleft++;
    } else {
      v.spl_right[v.spl_nright] = i;
      v.spl_nright++;
    }
  }
  // Form union datums for each side
  evec = allocOf(GistEntryVector, GISTENTRY.$size * entryvec.n + GEVHDRSZ);
  evec.n = v.spl_nleft;
  copyAs(firstOf(evec.vector), "obj", GISTENTRY.at(firstOf(entryvec.vector), FirstOffsetNumber), "obj", GISTENTRY.$size * evec.n);
  v.spl_ldatum = FunctionCall2Coll(giststate.unionFn[attno], giststate.supportCollation[attno], evec ?? 0, nbytes ?? 0);
  evec.n = v.spl_nright;
  copyAs(firstOf(evec.vector), "obj", GISTENTRY.at(GISTENTRY.at(firstOf(entryvec.vector), FirstOffsetNumber), v.spl_nleft), "obj", GISTENTRY.$size * evec.n);
  v.spl_rdatum = FunctionCall2Coll(giststate.unionFn[attno], giststate.supportCollation[attno], evec ?? 0, nbytes ?? 0);
}

/**
 * Calls user picksplit method for attno column to split tuples into
 * two vectors.
 *
 * Returns false if split is complete (there are no more index columns, or
 * there is no need to consider them because split is optimal already).
 *
 * Returns true and v->spl_dontcare = NULL if the picksplit result is
 * degenerate (all tuples seem to be don't-cares), so we should just
 * disregard this column and split on the next column(s) instead.
 *
 * Returns true and v->spl_dontcare != NULL if there are don't-care tuples
 * that could be relocated based on the next column(s).  The don't-care
 * tuples have been removed from the split and must be reinserted by caller.
 * There is at least one non-don't-care tuple on each side of the split,
 * and union keys for all columns are updated to include just those tuples.
 *
 * A true result implies there is at least one more index column.
 */
export function gistUserPicksplit(r: RelationData, entryvec: GistEntryVector, attno: number, v: GistSplitVector, itup: Arr<IndexTupleData>, len: number, giststate: GISTSTATE): boolean {
  const sv: GIST_SPLITVEC = v;
  // Prepare spl_ldatum/spl_rdatum/spl_ldatum_exists/spl_rdatum_exists in
  // case we are doing a secondary split (see comments in gist.h).
  sv.spl_ldatum_exists = !v.spl_lisnull[attno];
  sv.spl_rdatum_exists = !v.spl_risnull[attno];
  sv.spl_ldatum = v.spl_lattr[attno];
  sv.spl_rdatum = v.spl_rattr[attno];
  // Let the opclass-specific PickSplit method do its thing.  Note that at
  // this point we know there are no null keys in the entryvec.
  FunctionCall2Coll(giststate.picksplitFn[attno], giststate.supportCollation[attno], entryvec ?? 0, sv ?? 0);
  if (sv.spl_nleft === 0 || sv.spl_nright === 0) {
    // User-defined picksplit failed to create an actual split, ie it put
    // everything on the same side.  Complain but cope.
    ereport(14, $c, 444, 'gistUserPicksplit')?.(errcode(2600), errmsg("picksplit method for column %d of index \"%s\" failed", attno + 1, r.rd_rel.relname.data), errhint("The index is not optimal. To optimize it, contact a developer, or try to use the column as the second one in the CREATE INDEX command."));
    // Reinit GIST_SPLITVEC. Although these fields are not used by
    // genericPickSplit(), set them up for further processing
    sv.spl_ldatum_exists = !v.spl_lisnull[attno];
    sv.spl_rdatum_exists = !v.spl_risnull[attno];
    sv.spl_ldatum = v.spl_lattr[attno];
    sv.spl_rdatum = v.spl_rattr[attno];
    // Do a generic split
    genericPickSplit(giststate, entryvec, sv, attno);
  } else {
    // hack for compatibility with old picksplit API
    if (sv.spl_left[sv.spl_nleft - 1] === InvalidOffsetNumber) {
      sv.spl_left[sv.spl_nleft - 1] = entryvec.n - 1 & 0xffff;
    }
    if (sv.spl_right[sv.spl_nright - 1] === InvalidOffsetNumber) {
      sv.spl_right[sv.spl_nright - 1] = entryvec.n - 1 & 0xffff;
    }
  }
  // Clean up if PickSplit didn't take care of a secondary split
  if (sv.spl_ldatum_exists || sv.spl_rdatum_exists) {
    supportSecondarySplit(r, giststate, attno, sv, v.spl_lattr[attno], v.spl_rattr[attno]);
  }
  // emit union datums computed by PickSplit back to v arrays
  v.spl_lattr[attno] = sv.spl_ldatum;
  v.spl_rattr[attno] = sv.spl_rdatum;
  v.spl_lisnull[attno] = false;
  v.spl_risnull[attno] = false;
  // If index columns remain, then consider whether we can improve the split
  // by using them.
  v.spl_dontcare = null;
  if (attno + 1 < giststate.nonLeafTupdesc.natts) {
    let NumDontCare: number = 0;
    // Make a quick check to see if left and right union keys are equal;
    // if so, the split is certainly degenerate, so tell caller to
    // re-split with the next column.
    if (gistKeyIsEQ(giststate, attno, sv.spl_ldatum, sv.spl_rdatum)) {
      return true;
    }
    // Locate don't-care tuples, if any.  If there are none, the split is
    // optimal, so just fall out and return false.
    v.spl_dontcare = newArray(entryvec.n + 1, false);
    NumDontCare = findDontCares(r, giststate, firstOf(entryvec.vector), v, attno);
    if (NumDontCare > 0) {
      // Remove don't-cares from spl_left[] and spl_right[].
      removeDontCares(sv.spl_left, sv.spl_nleft$, v.spl_dontcare);
      removeDontCares(sv.spl_right, sv.spl_nright$, v.spl_dontcare);
      // If all tuples on either side were don't-cares, the split is
      // degenerate, and we're best off to ignore it and split on the
      // next column.  (We used to try to press on with a secondary
      // split by forcing a random tuple on each side to be treated as
      // non-don't-care, but it seems unlikely that that technique
      // really gives a better result.  Note that we don't want to try a
      // secondary split with empty left or right primary split sides,
      // because then there is no union key on that side for the
      // PickSplit function to try to expand, so it can have no good
      // figure of merit for what it's doing.  Also note that this check
      // ensures we can't produce a bogus one-side-only split in the
      // NumDontCare == 1 special case below.)
      if (sv.spl_nleft === 0 || sv.spl_nright === 0) {
        v.spl_dontcare = null;
        return true;
      }
      // Recompute union keys, considering only non-don't-care tuples.
      // NOTE: this will set union keys for remaining index columns,
      // which will cause later calls of gistUserPicksplit to pass those
      // values down to user-defined PickSplit methods with
      // spl_ldatum_exists/spl_rdatum_exists set true.
      gistunionsubkey(giststate, itup, v);
      if (NumDontCare === 1) {
        // If there's only one don't-care tuple then we can't do a
        // PickSplit on it, so just choose whether to send it left or
        // right by comparing penalties.  We needed the
        // gistunionsubkey step anyway so that we have appropriate
        // union keys for figuring the penalties.
        let toMove: OffsetNumber = 0;
        // find it ...
        for (toMove = FirstOffsetNumber; toMove < entryvec.n; toMove++) {
          if (v.spl_dontcare[toMove]) {
            break;
          }
        }
        // ... and assign it to cheaper side
        placeOne(r, giststate, v, itup[toMove - 1], toMove, attno + 1);
        // At this point the union keys are wrong, but we don't care
        // because we're done splitting.  The outermost recursion
        // level of gistSplitByKey will fix things before returning.
      } else {
        return true;
      }
    }
  }
  return false;
}

/** simply split page in half */
export function gistSplitHalf(v: GIST_SPLITVEC, len: number): void {
  let i: number = 0;
  v.spl_nright = v.spl_nleft = 0;
  v.spl_left = numbers(Uint16Array, len);
  v.spl_right = numbers(Uint16Array, len);
  for (i = 1; i <= len; i++) {
    if (i < Math.trunc(len / 2)) {
      v.spl_right[v.spl_nright++] = i & 0xffff;
    } else {
      v.spl_left[v.spl_nleft++] = i & 0xffff;
    }
  }
  // we need not compute union keys, caller took care of it
}

/**
 * gistSplitByKey: main entry point for page-splitting algorithm
 *
 * r: index relation
 * page: page being split
 * itup: array of IndexTuples to be processed
 * len: number of IndexTuples to be processed (must be at least 2)
 * giststate: additional info about index
 * v: working state and output area
 * attno: column we are working on (zero-based index)
 *
 * Outside caller must initialize v->spl_lisnull and v->spl_risnull arrays
 * to all-true.  On return, spl_left/spl_nleft contain indexes of tuples
 * to go left, spl_right/spl_nright contain indexes of tuples to go right,
 * spl_lattr/spl_lisnull contain left-side union key values, and
 * spl_rattr/spl_risnull contain right-side union key values.  Other fields
 * in this struct are workspace for this file.
 *
 * Outside caller must pass zero for attno.  The function may internally
 * recurse to the next column by passing attno+1.
 */
export function gistSplitByKey(r: RelationData, page: Ptr, itup: Arr<IndexTupleData>, len: number, giststate: GISTSTATE, v: GistSplitVector, attno: number): void {
  let entryvec: GistEntryVector = null;
  let offNullTuples: Arr<OffsetNumber> = null;
  let nOffNullTuples: number = 0;
  let i: number = 0;
  // generate the item array, and identify tuples with null keys
  // note that entryvec->vector[0] goes unused in this code
  entryvec = allocOf(GistEntryVector, GEVHDRSZ + (len + 1) * GISTENTRY.$size);
  entryvec.n = len + 1;
  offNullTuples = numbers(Uint16Array, len);
  for (i = 1; i <= len; i++) {
    let datum: Datum = 0;
    const IsNull = [false];
    datum = index_getattr(itup[i - 1], attno + 1, giststate.leafTupdesc, IsNull);
    gistdentryinit(giststate, attno, entryvec.vector[i], datum, r, page, i & 0xffff, false, IsNull[0]);
    if (IsNull[0]) {
      offNullTuples[nOffNullTuples++] = i & 0xffff;
    }
  }
  if (nOffNullTuples === len) {
    // Corner case: All keys in attno column are null, so just transfer
    // our attention to the next column.  If there's no next column, just
    // split page in half.
    v.spl_risnull[attno] = v.spl_lisnull[attno] = true;
    if (attno + 1 < giststate.nonLeafTupdesc.natts) {
      gistSplitByKey(r, page, itup, len, giststate, v, attno + 1);
    } else {
      gistSplitHalf(v, len);
    }
  } else if (nOffNullTuples > 0) {
    let j: number = 0;
    // We don't want to mix NULL and not-NULL keys on one page, so split
    // nulls to right page and not-nulls to left.
    v.spl_right = offNullTuples;
    v.spl_nright = nOffNullTuples;
    v.spl_risnull[attno] = true;
    v.spl_left = numbers(Uint16Array, len);
    v.spl_nleft = 0;
    for (i = 1; i <= len; i++) {
      if (j < v.spl_nright && offNullTuples[j] === i) {
        j++;
      } else {
        v.spl_left[v.spl_nleft++] = i & 0xffff;
      }
    }
    // Compute union keys, unless outer recursion level will handle it
    if (attno === 0 && giststate.nonLeafTupdesc.natts === 1) {
      v.spl_dontcare = null;
      gistunionsubkey(giststate, itup, v);
    }
  } else {
    // All keys are not-null, so apply user-defined PickSplit method
    if (gistUserPicksplit(r, entryvec, attno, v, itup, len, giststate)) {
      // Splitting on attno column is not optimal, so consider
      // redistributing don't-care tuples according to the next column
      if (v.spl_dontcare === null) {
        // This split was actually degenerate, so ignore it altogether
        // and just split according to the next column.
        gistSplitByKey(r, page, itup, len, giststate, v, attno + 1);
      } else {
        // Form an array of just the don't-care tuples to pass to a
        // recursive invocation of this function for the next column.
        const newitup: Arr<IndexTupleData> = newArray(len, null);
        const map: Arr<OffsetNumber> = numbers(Uint16Array, len);
        let newlen: number = 0;
        for (i = 0; i < len; i++) {
          if (v.spl_dontcare[i + 1]) {
            newitup[newlen] = itup[i];
            map[newlen] = i + 1 & 0xffff;
            newlen++;
          }
        }
        let backupSplit = new GIST_SPLITVEC();
        // Make a backup copy of v->splitVector, since the recursive
        // call will overwrite that with its own result.
        assignAs(GIST_SPLITVEC, backupSplit, v);
        backupSplit.spl_left = numbers(Uint16Array, len);
        copyNumbers(backupSplit.spl_left, 0, v.spl_left, 0, "u16", 2 * v.spl_nleft);
        backupSplit.spl_right = numbers(Uint16Array, len);
        copyNumbers(backupSplit.spl_right, 0, v.spl_right, 0, "u16", 2 * v.spl_nright);
        // Recursively decide how to split the don't-care tuples
        gistSplitByKey(r, page, newitup, newlen, giststate, v, attno + 1);
        // Merge result of subsplit with non-don't-care tuples
        for (i = 0; i < v.spl_nleft; i++) {
          backupSplit.spl_left[backupSplit.spl_nleft++] = map[v.spl_left[i] - 1];
        }
        for (i = 0; i < v.spl_nright; i++) {
          backupSplit.spl_right[backupSplit.spl_nright++] = map[v.spl_right[i] - 1];
        }
        assignAs(GIST_SPLITVEC, v, backupSplit);
      }
    }
  }
  // If we're handling a multicolumn index, at the end of the recursion
  // recompute the left and right union datums for all index columns.  This
  // makes sure we hand back correct union datums in all corner cases,
  // including when we haven't processed all columns to start with, or when
  // a secondary split moved "don't care" tuples from one side to the other
  // (we really shouldn't assume that that didn't change the union datums).
  //
  // Note: when we're in an internal recursion (attno > 0), we do not worry
  // about whether the union datums we return with are sensible, since
  // calling levels won't care.  Also, in a single-column index, we expect
  // that PickSplit (or the special cases above) produced correct union
  // datums.
  if (attno === 0 && giststate.nonLeafTupdesc.natts > 1) {
    v.spl_dontcare = null;
    gistunionsubkey(giststate, itup, v);
  }
}
