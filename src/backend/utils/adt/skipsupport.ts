// skipsupport.c
//   Support routines for B-Tree skip scan.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/adt/skipsupport.c
import { get_opfamily_proc } from '../cache/lsyscache.ts';
import { OidFunctionCall1Coll } from '../fmgr/fmgr.ts';
import { BTSKIPSUPPORT_PROC } from '../../../include/access/nbtree.ts';
import { SkipSupportData } from '../../../include/utils/skipsupport.ts';
import { Datum } from '../../../runtime/c.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { SkipSupportIncDec } from '../../../include/utils/skipsupport.ts';

/**
 * Fill in SkipSupport given an operator class (opfamily + opcintype).
 *
 * On success, returns skip support struct, allocating in caller's memory
 * context.  Otherwise returns NULL, indicating that operator class has no
 * skip support function.
 */
export function PrepareSkipSupportFromOpclass(opfamily: Oid, opcintype: Oid, reverse: boolean): SkipSupportData {
  let skipSupportFunction: Oid = 0;
  let sksup: SkipSupportData = null;
  // Look for a skip support function
  skipSupportFunction = get_opfamily_proc(opfamily, opcintype, opcintype, BTSKIPSUPPORT_PROC);
  if (skipSupportFunction === 0) {
    return null;
  }
  sksup = new SkipSupportData();
  OidFunctionCall1Coll(skipSupportFunction, 0, sksup ?? 0);
  if (reverse) {
    // DESC/reverse case: swap low_elem with high_elem, and swap decrement
    // with increment
    const low_elem: Datum = sksup.low_elem;
    const decrement: SkipSupportIncDec = sksup.decrement;
    sksup.low_elem = sksup.high_elem;
    sksup.decrement = sksup.increment;
    sksup.high_elem = low_elem;
    sksup.increment = decrement;
  }
  return sksup;
}
