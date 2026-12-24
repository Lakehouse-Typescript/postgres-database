// nbtpreprocesskeys.c
//   Preprocessing for Postgres btree scan keys.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/nbtree/nbtpreprocesskeys.c
import { ScanKeyEntryInitialize } from '../common/scankey.ts';
import { index_getprocinfo } from '../index/indexam.ts';
import { _bt_binsrch_array_skey } from './nbtreadpage.ts';
import { deconstruct_array } from '../../utils/adt/arrayfuncs.ts';
import { PrepareSkipSupportFromOpclass } from '../../utils/adt/skipsupport.ts';
import { get_opcode, get_opfamily_member, get_opfamily_proc, get_typlenbyvalalign } from '../../utils/cache/lsyscache.ts';
import { errcode, errmsg_internal } from '../../utils/error/elog.ts';
import { FunctionCall2Coll, OidFunctionCall2Coll, fmgr_info, fmgr_info_cxt, pg_detoast_datum } from '../../utils/fmgr/fmgr.ts';
import { CurrentMemoryContext, MemoryContextReset } from '../../utils/mmgr/mcxt.ts';
import { InvalidAttrNumber } from '../../../include/access/attnum.ts';
import { BTArrayKeyInfo, BTORDER_PROC, SK_BT_DESC, SK_BT_INDOPTION_SHIFT, SK_BT_NULLS_FIRST, SK_BT_REQBKWD, SK_BT_REQFWD, SK_BT_SKIP } from '../../../include/access/nbtree.ts';
import { NoMovementScanDirection } from '../../../include/access/sdir.ts';
import { SK_ISNULL, SK_ROW_END, SK_ROW_HEADER, SK_SEARCHARRAY, SK_SEARCHNOTNULL, SK_SEARCHNULL, ScanKeyData } from '../../../include/access/skey.ts';
import { BTEqualStrategyNumber, BTGreaterEqualStrategyNumber, BTGreaterStrategyNumber, BTLessEqualStrategyNumber, BTLessStrategyNumber, BTMaxStrategyNumber } from '../../../include/access/stratnum.ts';
import { TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { INDOPTION_DESC } from '../../../include/catalog/pg_index_d.ts';
import { pg_cmp_s32 } from '../../../include/common/int.inline.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { INDEX_MAX_KEYS } from '../../../include/pg_config_manual.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Struct, allocArray, allocObjs, assignAs, byteBox, copyAs, elemAt, fillAs, firstOf, newArray, numbers, reallocOf, subArr, toInt16, typed } from '../../../runtime/c.ts';
import { DatumGetBool, DatumGetInt32, DatumGetPointer } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import { pg_qsort, qsort_arg, qunique_arg } from '../../../runtime/sort.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { BTScanOpaqueData } from '../../../include/access/nbtree.ts';
import type { IndexScanDescData } from '../../../include/access/relscan.ts';
import type { StrategyNumber } from '../../../include/access/stratnum.ts';
import type { CompactAttribute } from '../../../include/access/tupdesc.ts';
import type { RegProcedure } from '../../../include/c.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export class BTScanKeyPreproc extends Struct {
  inkey: ScanKeyData = null;
  inkeyi: number = 0;
  arrayidx: number = 0;
  $copy(s: any): void { this.inkey = s.inkey; this.inkeyi = s.inkeyi; this.arrayidx = s.arrayidx; }
  $clear(): void { this.inkey = null; this.inkeyi = 0; this.arrayidx = 0; }
  static at(p: BTScanKeyPreproc, i: number): BTScanKeyPreproc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["inkey", 0, "ptr", 0], ["inkeyi", 8, "i32", 0], ["arrayidx", 12, "i32", 0]];
}

export class BTSortArrayContext extends Struct {
  sortproc: FmgrInfo = null;
  collation: Oid = 0;
  reverse: boolean = false;
  $copy(s: any): void { this.sortproc = s.sortproc; this.collation = s.collation; this.reverse = s.reverse; }
  $clear(): void { this.sortproc = null; this.collation = 0; this.reverse = false; }
  static at(p: BTSortArrayContext, i: number): BTSortArrayContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["sortproc", 0, "ptr", 0], ["collation", 8, "u32", 0], ["reverse", 12, "bool", 0]];
}

/** For error reports. */
const $c = 'nbtpreprocesskeys.c';

/**
 * _bt_preprocess_keys() -- Preprocess scan keys
 *
 * The given search-type keys (taken from scan->keyData[])
 * are copied to so->keyData[] with possible transformation.
 * scan->numberOfKeys is the number of input keys, so->numberOfKeys gets
 * the number of output keys.  Calling here a second or subsequent time
 * (during the same btrescan) is a no-op.
 *
 * The output keys are marked with additional sk_flags bits beyond the
 * system-standard bits supplied by the caller.  The DESC and NULLS_FIRST
 * indoption bits for the relevant index attribute are copied into the flags.
 * Also, for a DESC column, we commute (flip) all the sk_strategy numbers
 * so that the index sorts in the desired direction.
 *
 * One key purpose of this routine is to discover which scan keys must be
 * satisfied to continue the scan.  It also attempts to eliminate redundant
 * keys and detect contradictory keys.  (If the index opfamily provides
 * incomplete sets of cross-type operators, we may fail to detect redundant
 * or contradictory keys, but we can survive that.)
 *
 * Required output keys are sorted by index attribute.  Presently we expect
 * (but verify) that the input keys are already so sorted --- this is done
 * by match_clauses_to_index() in indxpath.c.  Some reordering of the keys
 * within each attribute may be done as a byproduct of the processing here.
 * That process must leave array scan keys (within an attribute) in the same
 * order as corresponding entries from the scan's BTArrayKeyInfo array info.
 * We might also construct skip array scan keys that weren't present in the
 * original input keys; these are also output in standard attribute order.
 *
 * The output keys are marked with flags SK_BT_REQFWD and/or SK_BT_REQBKWD
 * if they must be satisfied in order to continue the scan forward or backward
 * respectively.  _bt_checkkeys uses these flags.  For example, if the quals
 * are "x = 1 AND y < 4 AND z < 5", then _bt_checkkeys will reject a tuple
 * (1,2,7), but we must continue the scan in case there are tuples (1,3,z).
 * But once we reach tuples like (1,4,z) we can stop scanning because no
 * later tuples could match.  This is reflected by marking the x and y keys,
 * but not the z key, with SK_BT_REQFWD.  In general, the keys for leading
 * attributes with "=" keys are marked both SK_BT_REQFWD and SK_BT_REQBKWD.
 * For the first attribute without an "=" key, any "<" and "<=" keys are
 * marked SK_BT_REQFWD while any ">" and ">=" keys are marked SK_BT_REQBKWD.
 * This can be seen to be correct by considering the above example.
 * (Actually, the z key _will_ be marked SK_BT_REQFWD, since preprocessing
 * will generate a skip array on y -- except when DEBUG_DISABLE_SKIP_SCAN.
 * See below description of how and why we generate skip array = keys in the
 * presence of a "contradictory" condition such as "y < 4".)
 *
 * If we never generated skip array scan keys, it would be possible for "gaps"
 * to appear that make it unsafe to mark any subsequent input scan keys
 * (copied from scan->keyData[]) as required to continue the scan.  Prior to
 * Postgres 18, a qual like "WHERE y = 4" always resulted in a full scan.
 * This qual now becomes "WHERE x = ANY('{every possible x value}') and y = 4"
 * on output.  In other words, preprocessing now adds a skip array on "x".
 * This has the potential to be much more efficient than a full index scan
 * (though it behaves like a full scan when there's many distinct "x" values).
 *
 * Typically, redundant keys are eliminated: we keep only the tightest
 * >/>= bound and the tightest </<= bound, and if there's an = key then
 * that's the only one returned.  (So, we return either a single = key,
 * or one or two boundary-condition keys for each attr.)  However, if we
 * cannot compare two keys for lack of a suitable cross-type operator,
 * we cannot eliminate either key.
 *
 * When all redundant keys could not be eliminated, we'll output a key array
 * that can more or less be treated as if it had no redundant keys.  Suppose
 * we have "x > 4::int AND x > 10::bigint AND x < 70", and we are unable to
 * determine which > key is more restrictive for lack of a suitable cross-type
 * operator.  We'll arbitrarily pick one of the > keys; the other > key won't
 * be marked required.  Obviously, the scan will be less efficient if we
 * choose x > 4 over x > 10 -- but it can still largely proceed as if there
 * was only a single > condition.  "x > 10" will be placed at the end of the
 * so->keyData[] output array.  It'll always be evaluated last, after the keys
 * that could be marked required in the usual way (after "x > 4 AND x < 70").
 * This can sometimes result in so->keyData[] keys that aren't even in index
 * attribute order (if the qual involves multiple attributes).  The scan's
 * required keys will still be in attribute order, though, so it can't matter.
 *
 * This scheme ensures that _bt_first always uses the same set of keys at the
 * start of a forwards scan as those _bt_checkkeys uses to determine when to
 * end a similar backwards scan (and vice-versa).  _bt_advance_array_keys
 * depends on this: it expects to be able to reliably predict what the next
 * _bt_first call will do by testing whether _bt_checkkeys' routines report
 * that the final tuple on the page is past the end of matches for the scan's
 * keys with the scan direction flipped.  If it is (if continuescan=false),
 * then it follows that calling _bt_first will, at a minimum, relocate the
 * scan to the very next leaf page (in the current scan direction).
 *
 * As a byproduct of this work, we can detect contradictory quals such
 * as "x = 1 AND x > 2".  If we see that, we return so->qual_ok = false,
 * indicating the scan need not be run at all since no tuples can match.
 * (In this case we do not bother completing the output key array!)
 * Again, missing cross-type operators might cause us to fail to prove the
 * quals contradictory when they really are, but the scan will work correctly.
 *
 * Skip array = keys will even be generated in the presence of "contradictory"
 * inequality quals when it'll enable marking later input quals as required.
 * We'll merge any such inequalities into the generated skip array by setting
 * its array.low_compare or array.high_compare key field.  The resulting skip
 * array will generate its array elements from a range that's constrained by
 * any merged input inequalities (which won't get output in so->keyData[]).
 *
 * Row compares are treated as ordinary inequality comparisons on the row's
 * first index column whenever possible.  We treat their first subkey as if it
 * was a simple scalar inequality for the purposes of the logic about required
 * keys.  This also gives us limited ability to detect contradictory/redundant
 * conditions involving a row compare: we can do so whenever it involves an
 * SK_ISNULL condition on a row compare's first column (the same rules used
 * with simple inequalities work just as well here).  We have no ability to
 * detect redundant/contradictory conditions in any other row compare case.
 * Note in particular that we are unable to merge a row comparison key into a
 * skip array (only ordinary inequalities are merged).  Any so->keyData[] key
 * on a column that comes after a row comparison's first column can therefore
 * never be marked as required at present.
 *
 * Note: the reason we have to copy the preprocessed scan keys into private
 * storage is that we are modifying the array based on comparisons of the
 * key argument values, which could change on a rescan.  Therefore we can't
 * overwrite the source data.
 */
export function _bt_preprocess_keys(scan: IndexScanDescData): void {
  if (scan.numberOfKeys === 1 && scan.keyData.sk_attno === 1 && (scan.keyData.sk_flags & SK_SEARCHARRAY) === 0) {
    const so: BTScanOpaqueData = scan.opaque, key = scan.keyData;
    if (so.numberOfKeys > 0) {
      return;
    }
    so.skipScan = false;
    so.qual_ok = _bt_fix_scankey_strategy(key, scan.indexRelation.rd_indoption);
    so.keyData.$set(key);
    so.numberOfKeys = 1;
    _bt_mark_scankey_required(so.keyData);
    return;
  }
  const so: BTScanOpaqueData = scan.opaque;
  const numberOfKeys = [scan.numberOfKeys];
  const indoption: Arr<number> = scan.indexRelation.rd_indoption;
  let new_numberOfKeys: number = 0;
  let numberOfEqualCols: number = 0;
  let inkeys: ScanKeyData = null;
  const test_result = [false];
  let redundant_key_kept: boolean = false;
  let attno: AttrNumber = 0;
  let arrayKeyData: ScanKeyData = null;
  let keyDataMap: Arr<number> = null;
  let arrayidx: number = 0;
  if (so.numberOfKeys > 0) {
    // Only need to do preprocessing once per btrescan, at most.  All
    // calls after the first are handled as no-ops.
    return;
  }
  // initialize result variables
  so.qual_ok = true;
  so.numberOfKeys = 0;
  if (numberOfKeys[0] < 1) {
    return; // done if qual-less scan
  }
  // If any keys are SK_SEARCHARRAY type, set up array-key info
  arrayKeyData = _bt_preprocess_array_keys(scan, numberOfKeys);
  if (!so.qual_ok) {
    // unmatchable array, so give up
    return;
  }
  // Treat arrayKeyData[] (a partially preprocessed copy of scan->keyData[])
  // as our input if _bt_preprocess_array_keys just allocated it, else just
  // use scan->keyData[]
  if (arrayKeyData) {
    inkeys = arrayKeyData;
    // Also maintain keyDataMap for remapping so->orderProcs[] later
    keyDataMap = numbers(Int32Array, numberOfKeys[0]);
    // Also enlarge output array when it might otherwise not have room for
    // a skip array's scan key
    if (numberOfKeys[0] > scan.numberOfKeys) {
      so.keyData = reallocOf(so.keyData, ScanKeyData, numberOfKeys[0] * ScanKeyData.$size);
    }
  } else {
    inkeys = scan.keyData;
  }
  // we check that input keys are correctly ordered
  if (inkeys.sk_attno < 1) {
    throw elog(21, $c, 269, '_bt_preprocess_keys')("btree index keys must be ordered by attribute");
  }
  // We can short-circuit most of the work if there's just one key
  if (numberOfKeys[0] === 1) {
    // Apply indoption to scankey (might change sk_strategy!)
    if (!_bt_fix_scankey_strategy(inkeys, indoption)) {
      so.qual_ok = false;
    }
    so.keyData.$set(inkeys);
    so.numberOfKeys = 1;
    // We can mark the qual as required if it's for first index col
    if (inkeys.sk_attno === 1) {
      _bt_mark_scankey_required(so.keyData);
    }
    if (arrayKeyData) {
      // Don't call _bt_preprocess_array_keys_final in this fast path
      // (we'll miss out on the single value array transformation, but
      // that's not nearly as important when there's only one scan key)
    }
    return;
  }
  // Otherwise, do the full set of pushups.
  new_numberOfKeys = 0;
  numberOfEqualCols = 0;
  // Initialize for processing of keys for attr 1.
  //
  // xform[i] points to the currently best scan key of strategy type i+1; it
  // is NULL if we haven't yet found such a key for this attr.
  attno = 1;
  const xform = allocArray(BTScanKeyPreproc, 5);
  fillAs(firstOf(xform), "obj", 0, 80);
  // Loop iterates from 0 to numberOfKeys inclusive; we use the last pass to
  // handle after-last-key processing.  Actual exit from the loop is at the
  // "break" statement below.
  for (let i: number = 0; ; i++) {
    const inkey: ScanKeyData = ScanKeyData.at(inkeys, i);
    let j: number = 0;
    if (i < numberOfKeys[0]) {
      // Apply indoption to scankey (might change sk_strategy!)
      if (!_bt_fix_scankey_strategy(inkey, indoption)) {
        // NULL can't be matched, so give up
        so.qual_ok = false;
        return;
      }
    }
    // If we are at the end of the keys for a particular attr, finish up
    // processing and emit the cleaned-up keys.
    if (i === numberOfKeys[0] || inkey.sk_attno !== attno) {
      const priorNumberOfEqualCols: number = numberOfEqualCols;
      // check input keys are correctly ordered
      if (i < numberOfKeys[0] && inkey.sk_attno < attno) {
        throw elog(21, $c, 345, '_bt_preprocess_keys')("btree index keys must be ordered by attribute");
      }
      // If = has been specified, all other keys can be eliminated as
      // redundant.  Note that this is no less true if the = key is
      // SEARCHARRAY; the only real difference is that the inequality
      // key _becomes_ redundant by making _bt_compare_scankey_args
      // eliminate the subset of elements that won't need to be matched
      // (with SAOP arrays and skip arrays alike).
      //
      // If we have a case like "key = 1 AND key > 2", we set qual_ok to
      // false and abandon further processing.  We'll do the same thing
      // given a case like "key IN (0, 1) AND key > 2".
      //
      // We also have to deal with the case of "key IS NULL", which is
      // unsatisfiable in combination with any other index condition. By
      // the time we get here, that's been classified as an equality
      // check, and we've rejected any combination of it with a regular
      // equality condition; but not with other types of conditions.
      if (xform[BTEqualStrategyNumber - 1].inkey) {
        const eq: ScanKeyData = xform[BTEqualStrategyNumber - 1].inkey;
        let array: BTArrayKeyInfo = null;
        let orderproc: FmgrInfo = null;
        if (arrayKeyData !== null && (eq.sk_flags & SK_SEARCHARRAY) !== 0) {
          let eq_in_ikey: number = 0;
          let eq_arrayidx: number = 0;
          eq_in_ikey = xform[BTEqualStrategyNumber - 1].inkeyi;
          eq_arrayidx = xform[BTEqualStrategyNumber - 1].arrayidx;
          array = BTArrayKeyInfo.at(so.arrayKeys, eq_arrayidx - 1);
          orderproc = FmgrInfo.at(so.orderProcs, eq_in_ikey);
        }
        for (j = BTMaxStrategyNumber; --j >= 0; ) {
          const chk: ScanKeyData = xform[j].inkey;
          if (chk === null || j === BTEqualStrategyNumber - 1) {
            continue;
          }
          if (eq.sk_flags & SK_SEARCHNULL) {
            // IS NULL is contradictory to anything else
            so.qual_ok = false;
            return;
          }
          if (_bt_compare_scankey_args(scan, chk, eq, chk, array, orderproc, test_result)) {
            if (!test_result[0]) {
              // keys proven mutually contradictory
              so.qual_ok = false;
              return;
            }
            // else discard the redundant non-equality key
            xform[j].inkey = null;
            xform[j].inkeyi = -1;
          } else {
            redundant_key_kept = true;
          }
        }
        // track number of attrs for which we have "=" keys
        numberOfEqualCols++;
      }
      // try to keep only one of <, <=
      if (xform[BTLessStrategyNumber - 1].inkey !== null && xform[BTLessEqualStrategyNumber - 1].inkey !== null) {
        const lt: ScanKeyData = xform[BTLessStrategyNumber - 1].inkey;
        const le: ScanKeyData = xform[BTLessEqualStrategyNumber - 1].inkey;
        if (_bt_compare_scankey_args(scan, le, lt, le, null, null, test_result)) {
          if (test_result[0]) {
            xform[BTLessEqualStrategyNumber - 1].inkey = null;
          } else {
            xform[BTLessStrategyNumber - 1].inkey = null;
          }
        } else {
          redundant_key_kept = true;
        }
      }
      // try to keep only one of >, >=
      if (xform[BTGreaterStrategyNumber - 1].inkey !== null && xform[BTGreaterEqualStrategyNumber - 1].inkey !== null) {
        const gt: ScanKeyData = xform[BTGreaterStrategyNumber - 1].inkey;
        const ge: ScanKeyData = xform[BTGreaterEqualStrategyNumber - 1].inkey;
        if (_bt_compare_scankey_args(scan, ge, gt, ge, null, null, test_result)) {
          if (test_result[0]) {
            xform[BTGreaterEqualStrategyNumber - 1].inkey = null;
          } else {
            xform[BTGreaterStrategyNumber - 1].inkey = null;
          }
        } else {
          redundant_key_kept = true;
        }
      }
      // Emit the cleaned-up keys into the so->keyData[] array, and then
      // mark them if they are required.  They are required (possibly
      // only in one direction) if all attrs before this one had "=".
      //
      // In practice we'll rarely output non-required scan keys here;
      // typically, _bt_preprocess_array_keys has already added "=" keys
      // sufficient to form an unbroken series of "=" constraints on all
      // attrs prior to the attr from the final scan->keyData[] key.
      for (j = BTMaxStrategyNumber; --j >= 0; ) {
        if (xform[j].inkey) {
          const outkey: ScanKeyData = ScanKeyData.at(so.keyData, new_numberOfKeys++);
          outkey.$set(xform[j].inkey);
          if (arrayKeyData) {
            keyDataMap[new_numberOfKeys - 1] = xform[j].inkeyi;
          }
          if (priorNumberOfEqualCols === attno - 1) {
            _bt_mark_scankey_required(outkey);
          }
        }
      }
      // Exit loop here if done.
      if (i === numberOfKeys[0]) {
        break;
      }
      // Re-initialize for new attno
      attno = inkey.sk_attno;
      fillAs(firstOf(xform), "obj", 0, 80);
    }
    // check strategy this key's operator corresponds to
    j = inkey.sk_strategy - 1;
    if (inkey.sk_strategy === BTEqualStrategyNumber && (inkey.sk_flags & SK_SEARCHARRAY) !== 0) {
      // must track how input scan keys map to arrays
      arrayidx++;
    }
    // have we seen a scan key for this same attribute and using this same
    // operator strategy before now?
    if (xform[j].inkey === null) {
      // nope, so this scan key wins by default (at least for now)
      xform[j].inkey = inkey;
      xform[j].inkeyi = i;
      xform[j].arrayidx = arrayidx;
    } else {
      let orderproc: FmgrInfo = null;
      let array: BTArrayKeyInfo = null;
      // Seen one of these before, so keep only the more restrictive key
      // if possible
      if (j === BTEqualStrategyNumber - 1 && arrayKeyData !== null) {
        // Have to set up array keys
        if (inkey.sk_flags & SK_SEARCHARRAY) {
          array = BTArrayKeyInfo.at(so.arrayKeys, arrayidx - 1);
          orderproc = FmgrInfo.at(so.orderProcs, i);
        } else if (xform[j].inkey.sk_flags & SK_SEARCHARRAY) {
          array = BTArrayKeyInfo.at(so.arrayKeys, xform[j].arrayidx - 1);
          orderproc = FmgrInfo.at(so.orderProcs, xform[j].inkeyi);
        }
        // Both scan keys might have arrays, in which case we'll
        // arbitrarily pass only one of the arrays.  That won't
        // matter, since _bt_compare_scankey_args is aware that two
        // SEARCHARRAY scan keys mean that _bt_preprocess_array_keys
        // failed to eliminate redundant arrays through array merging.
        // _bt_compare_scankey_args just returns false when it sees
        // this; it won't even try to examine either array.
      }
      if (_bt_compare_scankey_args(scan, inkey, inkey, xform[j].inkey, array, orderproc, test_result)) {
        // Have all we need to determine redundancy
        if (test_result[0]) {
          // New key is more restrictive, and so replaces old key...
          if (j !== BTEqualStrategyNumber - 1 || (xform[j].inkey.sk_flags & SK_SEARCHARRAY) === 0) {
            xform[j].inkey = inkey;
            xform[j].inkeyi = i;
            xform[j].arrayidx = arrayidx;
          } else {
            // ...unless we have to keep the old key because it's
            // an array that rendered the new key redundant.  We
            // need to make sure that we don't throw away an array
            // scan key.  _bt_preprocess_array_keys_final expects
            // us to keep all of the arrays that weren't already
            // eliminated by _bt_preprocess_array_keys earlier on.
          }
        } else if (j === BTEqualStrategyNumber - 1) {
          // key == a && key == b, but a != b
          so.qual_ok = false;
          return;
        }
        // else old key is more restrictive, keep it
      } else {
        // We can't determine which key is more restrictive.  Push
        // xform[j] directly to the output array, then set xform[j] to
        // the new scan key.
        //
        // Note: We do things this way around so that our arrays are
        // always in the same order as their corresponding scan keys.
        // _bt_preprocess_array_keys_final expects this.
        const outkey: ScanKeyData = ScanKeyData.at(so.keyData, new_numberOfKeys++);
        outkey.$set(xform[j].inkey);
        if (arrayKeyData) {
          keyDataMap[new_numberOfKeys - 1] = xform[j].inkeyi;
        }
        if (numberOfEqualCols === attno - 1) {
          _bt_mark_scankey_required(outkey);
        }
        xform[j].inkey = inkey;
        xform[j].inkeyi = i;
        xform[j].arrayidx = arrayidx;
        redundant_key_kept = true;
      }
    }
  }
  so.numberOfKeys = new_numberOfKeys;
  // Now that we've built a temporary mapping from so->keyData[] (output
  // scan keys) to arrayKeyData[] (our input scan keys), fix array->scan_key
  // references.  Also consolidate the so->orderProcs[] array such that it
  // can be subscripted using so->keyData[]-wise offsets.
  if (arrayKeyData) {
    _bt_preprocess_array_keys_final(scan, keyDataMap);
  }
  // If there are remaining redundant inequality keys, we must make sure
  // that each index attribute has no more than one required >/>= key, and
  // no more than one required </<= key.  Attributes that have one or more
  // required = keys now must keep only one required key (the first = key).
  if (redundant_key_kept && so.qual_ok) {
    _bt_unmark_keys(scan, keyDataMap);
  }
  // Could pfree arrayKeyData/keyDataMap now, but not worth the cycles
}

/**
 * Adjust a scankey's strategy and flags setting as needed for indoptions.
 *
 * We copy the appropriate indoption value into the scankey sk_flags
 * (shifting to avoid clobbering system-defined flag bits).  Also, if
 * the DESC option is set, commute (flip) the operator strategy number.
 *
 * A secondary purpose is to check for IS NULL/NOT NULL scankeys and set up
 * the strategy field correctly for them.
 *
 * Lastly, for ordinary scankeys (not IS NULL/NOT NULL), we check for a
 * NULL comparison value.  Since all btree operators are assumed strict,
 * a NULL means that the qual cannot be satisfied.  We return true if the
 * comparison value isn't NULL, or false if the scan should be abandoned.
 *
 * This function is applied to the *input* scankey structure; therefore
 * on a rescan we will be looking at already-processed scankeys.  Hence
 * we have to be careful not to re-commute the strategy if we already did it.
 * It's a bit ugly to modify the caller's copy of the scankey but in practice
 * there shouldn't be any problem, since the index's indoptions are certainly
 * not going to change while the scankey survives.
 */
export function _bt_fix_scankey_strategy(skey: ScanKeyData, indoption: Arr<number>): boolean {
  let addflags: number = 0;
  addflags = indoption[skey.sk_attno - 1] << SK_BT_INDOPTION_SHIFT;
  // We treat all btree operators as strict (even if they're not so marked
  // in pg_proc). This means that it is impossible for an operator condition
  // with a NULL comparison constant to succeed, and we can reject it right
  // away.
  //
  // However, we now also support "x IS NULL" clauses as search conditions,
  // so in that case keep going. The planner has not filled in any
  // particular strategy in this case, so set it to BTEqualStrategyNumber
  // --- we can treat IS NULL as an equality operator for purposes of search
  // strategy.
  //
  // Likewise, "x IS NOT NULL" is supported.  We treat that as either "less
  // than NULL" in a NULLS LAST index, or "greater than NULL" in a NULLS
  // FIRST index.
  //
  // Note: someday we might have to fill in sk_collation from the index
  // column's collation.  At the moment this is a non-issue because we'll
  // never actually call the comparison operator on a NULL.
  if (skey.sk_flags & SK_ISNULL) {
    // SK_ISNULL shouldn't be set in a row header scankey
    // Set indoption flags in scankey (might be done already)
    skey.sk_flags |= addflags;
    // Set correct strategy for IS NULL or NOT NULL search
    if (skey.sk_flags & SK_SEARCHNULL) {
      skey.sk_strategy = BTEqualStrategyNumber;
      skey.sk_subtype = InvalidOid;
      skey.sk_collation = InvalidOid;
    } else if (skey.sk_flags & SK_SEARCHNOTNULL) {
      if (skey.sk_flags & SK_BT_NULLS_FIRST) {
        skey.sk_strategy = BTGreaterStrategyNumber;
      } else {
        skey.sk_strategy = BTLessStrategyNumber;
      }
      skey.sk_subtype = InvalidOid;
      skey.sk_collation = InvalidOid;
    } else {
      // regular qual, so it cannot be satisfied
      return false;
    }
    // Needn't do the rest
    return true;
  }
  // Adjust strategy for DESC, if we didn't already
  if ((addflags & SK_BT_DESC) !== 0 && (skey.sk_flags & SK_BT_DESC) === 0) {
    skey.sk_strategy = 6 - skey.sk_strategy & 0xffff;
  }
  skey.sk_flags |= addflags;
  // If it's a row header, fix row member flags and strategies similarly
  if (skey.sk_flags & SK_ROW_HEADER) {
    let satisfiable: boolean = false;
    let subkey: ScanKeyData = DatumGetPointer(skey.sk_argument);
    // If first row member is NULL, RowCompare is unsatisfiable
    satisfiable = (subkey.sk_flags & SK_ISNULL) === 0;
    for (;;) {
      addflags = indoption[subkey.sk_attno - 1] << SK_BT_INDOPTION_SHIFT;
      if ((addflags & SK_BT_DESC) !== 0 && (subkey.sk_flags & SK_BT_DESC) === 0) {
        subkey.sk_strategy = 6 - subkey.sk_strategy & 0xffff;
      }
      subkey.sk_flags |= addflags;
      if (subkey.sk_flags & SK_ROW_END) {
        break;
      }
      subkey = ScanKeyData.at(subkey, 1);
    }
    return satisfiable;
  }
  return true;
}

/**
 * Mark a scankey as "required to continue the scan".
 *
 * Depending on the operator type, the key may be required for both scan
 * directions or just one.  Also, if the key is a row comparison header,
 * we have to mark the appropriate subsidiary ScanKeys as required.  In such
 * cases, the first subsidiary key is required, but subsequent ones are
 * required only as long as they correspond to successive index columns and
 * match the leading column as to sort direction.  Otherwise the row
 * comparison ordering is different from the index ordering and so we can't
 * stop the scan on the basis of those lower-order columns.
 *
 * Note: when we set required-key flag bits in a subsidiary scankey, we are
 * scribbling on a data structure belonging to the index AM's caller, not on
 * our private copy.  This should be OK because the marking will not change
 * from scan to scan within a query, and so we'd just re-mark the same way
 * anyway on a rescan.  Something to keep an eye on though.
 */
export function _bt_mark_scankey_required(skey: ScanKeyData): void {
  let addflags: number = 0;
  switch (skey.sk_strategy) {
    case BTLessStrategyNumber:
    case BTLessEqualStrategyNumber:
      addflags = SK_BT_REQFWD;
      break;
    case BTEqualStrategyNumber:
      addflags = SK_BT_REQFWD | SK_BT_REQBKWD;
      break;
    case BTGreaterEqualStrategyNumber:
    case BTGreaterStrategyNumber:
      addflags = SK_BT_REQBKWD;
      break;
    default:
      throw elog(21, $c, 797, '_bt_mark_scankey_required')("unrecognized StrategyNumber: %d", skey.sk_strategy);
      addflags = 0; // keep compiler quiet
      break;
  }
  skey.sk_flags |= addflags;
  if (skey.sk_flags & SK_ROW_HEADER) {
    let subkey: ScanKeyData = DatumGetPointer(skey.sk_argument);
    let attno: AttrNumber = skey.sk_attno;
    // First subkey should be same column/operator as the header
    for (;;) {
      if (subkey.sk_attno !== attno) {
        break;
      }
      // non-adjacent key, so not required
      if (subkey.sk_strategy !== skey.sk_strategy) {
        break;
      }
      // wrong direction, so not required
      subkey.sk_flags |= addflags;
      if (subkey.sk_flags & SK_ROW_END) {
        break;
      }
      subkey = ScanKeyData.at(subkey, 1);
      attno++;
    }
  }
}

/**
 * Compare two scankey values using a specified operator.
 *
 * The test we want to perform is logically "leftarg op rightarg", where
 * leftarg and rightarg are the sk_argument values in those ScanKeys, and
 * the comparison operator is the one in the op ScanKey.  However, in
 * cross-data-type situations we may need to look up the correct operator in
 * the index's opfamily: it is the one having amopstrategy = op->sk_strategy
 * and amoplefttype/amoprighttype equal to the two argument datatypes.
 *
 * If the opfamily doesn't supply a complete set of cross-type operators we
 * may not be able to make the comparison.  If we can make the comparison
 * we store the operator result in *result and return true.  We return false
 * if the comparison could not be made.
 *
 * If either leftarg or rightarg are an array, we'll apply array-specific
 * rules to determine which array elements are redundant on behalf of caller.
 * It is up to our caller to save whichever of the two scan keys is the array,
 * and discard the non-array scan key (the non-array scan key is guaranteed to
 * be redundant with any complete opfamily).  Caller isn't expected to call
 * here with a pair of array scan keys provided we're dealing with a complete
 * opfamily (_bt_preprocess_array_keys will merge array keys together to make
 * sure of that).
 *
 * Note: we'll also shrink caller's array as needed to eliminate redundant
 * array elements.  One reason why caller should prefer to discard non-array
 * scan keys is so that we'll have the opportunity to shrink the array
 * multiple times, in multiple calls (for each of several other scan keys on
 * the same index attribute).
 *
 * Note: op always points at the same ScanKey as either leftarg or rightarg.
 * Since we don't scribble on the scankeys themselves, this aliasing should
 * cause no trouble.
 *
 * Note: this routine needs to be insensitive to any DESC option applied
 * to the index column.  For example, "x < 4" is a tighter constraint than
 * "x < 5" regardless of which way the index is sorted.
 */
export function _bt_compare_scankey_args(scan: IndexScanDescData, op: ScanKeyData, leftarg: ScanKeyData, rightarg: ScanKeyData, array: BTArrayKeyInfo, orderproc: FmgrInfo, result: Arr<boolean>): boolean {
  const rel: RelationData = scan.indexRelation;
  let lefttype: Oid = 0;
  let righttype: Oid = 0;
  let optype: Oid = 0;
  let opcintype: Oid = 0;
  let cmp_op: Oid = 0;
  let strat: StrategyNumber = 0;
  // First, deal with cases where one or both args are NULL.  This should
  // only happen when the scankeys represent IS NULL/NOT NULL conditions.
  if ((leftarg.sk_flags | rightarg.sk_flags) & SK_ISNULL) {
    let leftnull: boolean = false;
    let rightnull: boolean = false;
    // Handle skip array comparison with IS NOT NULL scan key
    if ((leftarg.sk_flags | rightarg.sk_flags) & SK_BT_SKIP) {
      // Shouldn't generate skip array in presence of IS NULL key
      // Skip array will have no NULL element/IS NULL scan key
      array.null_elem = false;
      // IS NOT NULL key (could be leftarg or rightarg) now redundant
      result[0] = true;
      return true;
    }
    if (leftarg.sk_flags & SK_ISNULL) {
      leftnull = true;
    } else {
      leftnull = false;
    }
    if (rightarg.sk_flags & SK_ISNULL) {
      rightnull = true;
    } else {
      rightnull = false;
    }
    // We treat NULL as either greater than or less than all other values.
    // Since true > false, the tests below work correctly for NULLS LAST
    // logic.  If the index is NULLS FIRST, we need to flip the strategy.
    strat = op.sk_strategy;
    if (op.sk_flags & SK_BT_NULLS_FIRST) {
      strat = 6 - strat & 0xffff;
    }
    switch (strat) {
      case BTLessStrategyNumber:
        result[0] = leftnull < rightnull;
        break;
      case BTLessEqualStrategyNumber:
        result[0] = leftnull <= rightnull;
        break;
      case BTEqualStrategyNumber:
        result[0] = leftnull === rightnull;
        break;
      case BTGreaterEqualStrategyNumber:
        result[0] = leftnull >= rightnull;
        break;
      case BTGreaterStrategyNumber:
        result[0] = leftnull > rightnull;
        break;
      default:
        throw elog(21, $c, 951, '_bt_compare_scankey_args')("unrecognized StrategyNumber: %d", strat);
        result[0] = false; // keep compiler quiet
        break;
    }
    return true;
  }
  // We don't yet know how to determine redundancy when it involves a row
  // compare key (barring simple cases involving IS NULL/IS NOT NULL)
  if ((leftarg.sk_flags | rightarg.sk_flags) & SK_ROW_HEADER) {
    return false;
  }
  // If either leftarg or rightarg are equality-type array scankeys, we need
  // specialized handling (since by now we know that IS NULL wasn't used)
  if (array) {
    let leftarray: boolean = false;
    let rightarray: boolean = false;
    leftarray = (leftarg.sk_flags & SK_SEARCHARRAY) !== 0 && leftarg.sk_strategy === BTEqualStrategyNumber;
    rightarray = (rightarg.sk_flags & SK_SEARCHARRAY) !== 0 && rightarg.sk_strategy === BTEqualStrategyNumber;
    // _bt_preprocess_array_keys is responsible for merging together array
    // scan keys, and will do so whenever the opfamily has the required
    // cross-type support.  If it failed to do that, we handle it just
    // like the case where we can't make the comparison ourselves.
    if (leftarray && rightarray) {
      // Can't make the comparison
      result[0] = false; // suppress compiler warnings
      return false;
    }
    // Otherwise we need to determine if either one of leftarg or rightarg
    // uses an array, then pass this through to a dedicated helper
    // function.
    if (leftarray) {
      return _bt_compare_array_scankey_args(scan, leftarg, rightarg, orderproc, array, result);
    } else if (rightarray) {
      return _bt_compare_array_scankey_args(scan, rightarg, leftarg, orderproc, array, result);
    }
    // FALL THRU
  }
  // The opfamily we need to worry about is identified by the index column.
  opcintype = rel.rd_opcintype[leftarg.sk_attno - 1];
  // Determine the actual datatypes of the ScanKey arguments.  We have to
  // support the convention that sk_subtype == InvalidOid means the opclass
  // input type; this is a hack to simplify life for ScanKeyInit().
  lefttype = leftarg.sk_subtype;
  if (lefttype === InvalidOid) {
    lefttype = opcintype;
  }
  righttype = rightarg.sk_subtype;
  if (righttype === InvalidOid) {
    righttype = opcintype;
  }
  optype = op.sk_subtype;
  if (optype === InvalidOid) {
    optype = opcintype;
  }
  // If leftarg and rightarg match the types expected for the "op" scankey,
  // we can use its already-looked-up comparison function.
  if (lefttype === opcintype && righttype === optype) {
    result[0] = DatumGetBool(FunctionCall2Coll(op.sk_func, op.sk_collation, leftarg.sk_argument, rightarg.sk_argument));
    return true;
  }
  // Otherwise, we need to go to the syscache to find the appropriate
  // operator.  (This cannot result in infinite recursion, since no
  // indexscan initiated by syscache lookup will use cross-data-type
  // operators.)
  //
  // If the sk_strategy was flipped by _bt_fix_scankey_strategy, we have to
  // un-flip it to get the correct opfamily member.
  strat = op.sk_strategy;
  if (op.sk_flags & SK_BT_DESC) {
    strat = 6 - strat & 0xffff;
  }
  cmp_op = get_opfamily_member(rel.rd_opfamily[leftarg.sk_attno - 1], lefttype, righttype, toInt16(strat));
  if (cmp_op !== 0) {
    const cmp_proc: RegProcedure = get_opcode(cmp_op);
    if (cmp_proc !== 0) {
      result[0] = DatumGetBool(OidFunctionCall2Coll(cmp_proc, op.sk_collation, leftarg.sk_argument, rightarg.sk_argument));
      return true;
    }
  }
  // Can't make the comparison
  result[0] = false; // suppress compiler warnings
  return false;
}

/**
 * Compare an array scan key to a scalar scan key, eliminating contradictory
 * array elements such that the scalar scan key becomes redundant.
 *
 * If the opfamily is incomplete we may not be able to determine which
 * elements are contradictory.  When we return true we'll have validly set
 * *qual_ok, guaranteeing that at least the scalar scan key can be considered
 * redundant.  We return false if the comparison could not be made (caller
 * must keep both scan keys when this happens).
 *
 * Note: it's up to caller to deal with IS [NOT] NULL scan keys, as well as
 * row comparison scan keys.  We only deal with scalar scan keys.
 */
export function _bt_compare_array_scankey_args(scan: IndexScanDescData, arraysk: ScanKeyData, skey: ScanKeyData, orderproc: FmgrInfo, array: BTArrayKeyInfo, qual_ok: Arr<boolean>): boolean {
  // don't expect to have to deal with NULLs/row comparison scan keys
  // Just call the appropriate helper function based on whether it's a SAOP
  // array or a skip array.  Both helpers will set *qual_ok in passing.
  if (array.num_elems !== -1) {
    return _bt_saoparray_shrink(scan, arraysk, skey, orderproc, array, qual_ok);
  } else {
    return _bt_skiparray_shrink(scan, skey, array, qual_ok);
  }
}

/**
 * Preprocessing of SAOP array scan key, used to determine which array
 * elements are eliminated as contradictory by a non-array scalar key.
 *
 * _bt_compare_array_scankey_args helper function.
 *
 * Array elements can be eliminated as contradictory when excluded by some
 * other operator on the same attribute.  For example, with an index scan qual
 * "WHERE a IN (1, 2, 3) AND a < 2", all array elements except the value "1"
 * are eliminated, and the < scan key is eliminated as redundant.  Cases where
 * every array element is eliminated by a redundant scalar scan key have an
 * unsatisfiable qual, which we handle by setting *qual_ok=false for caller.
 */
export function _bt_saoparray_shrink(scan: IndexScanDescData, arraysk: ScanKeyData, skey: ScanKeyData, orderproc: FmgrInfo, array: BTArrayKeyInfo, qual_ok: Arr<boolean>): boolean {
  const rel: RelationData = scan.indexRelation;
  const opcintype: Oid = rel.rd_opcintype[arraysk.sk_attno - 1];
  const cmpresult = [0];
  let cmpexact: number = 0;
  let matchelem: number = 0;
  let new_nelems: number = 0;
  let orderprocp: FmgrInfo = orderproc;
  // _bt_binsrch_array_skey searches an array for the entry best matching a
  // datum of opclass input type for the index's attribute (on-disk type).
  // We can reuse the array's ORDER proc whenever the non-array scan key's
  // type is a match for the corresponding attribute's input opclass type.
  // Otherwise, we have to do another ORDER proc lookup so that our call to
  // _bt_binsrch_array_skey applies the correct comparator.
  //
  // Note: we have to support the convention that sk_subtype == InvalidOid
  // means the opclass input type; this is a hack to simplify life for
  // ScanKeyInit().
  if (skey.sk_subtype !== opcintype && skey.sk_subtype !== InvalidOid) {
    let cmp_proc: RegProcedure = 0;
    let arraysk_elemtype: Oid = 0;
    // Need an ORDER proc lookup to detect redundancy/contradictoriness
    // with this pair of scankeys.
    //
    // Scalar scan key's argument will be passed to _bt_compare_array_skey
    // as its tupdatum/lefthand argument (rhs arg is for array elements).
    arraysk_elemtype = arraysk.sk_subtype;
    if (arraysk_elemtype === InvalidOid) {
      arraysk_elemtype = rel.rd_opcintype[arraysk.sk_attno - 1];
    }
    cmp_proc = get_opfamily_proc(rel.rd_opfamily[arraysk.sk_attno - 1], skey.sk_subtype, arraysk_elemtype, BTORDER_PROC);
    if (cmp_proc === 0) {
      // Can't make the comparison
      qual_ok[0] = false; // suppress compiler warnings
      return false;
    }
    const crosstypeproc = new FmgrInfo();
    // We have all we need to determine redundancy/contradictoriness
    orderprocp = crosstypeproc;
    fmgr_info(cmp_proc, orderprocp);
  }
  matchelem = _bt_binsrch_array_skey(orderprocp, false, NoMovementScanDirection, skey.sk_argument, false, array, arraysk, cmpresult);
  switch (skey.sk_strategy) {
    case BTLessStrategyNumber:
      cmpexact = 1; // exclude exact match, if any
    case BTLessEqualStrategyNumber:
      if (cmpresult[0] >= cmpexact) {
        matchelem++;
      }
      // Resize, keeping elements from the start of the array
      new_nelems = matchelem;
      break;
    case BTEqualStrategyNumber:
      if (cmpresult[0] !== 0) {
        // qual is unsatisfiable
        new_nelems = 0;
      } else {
        // Shift matching element to the start of the array, resize
        array.elem_values[0] = array.elem_values[matchelem];
        new_nelems = 1;
      }
      break;
    case BTGreaterEqualStrategyNumber:
      cmpexact = 1; // include exact match, if any
    case BTGreaterStrategyNumber:
      if (cmpresult[0] >= cmpexact) {
        matchelem++;
      }
      // Shift matching elements to the start of the array, resize
      new_nelems = array.num_elems - matchelem;
      copyAs(array.elem_values, "datum", subArr(array.elem_values, matchelem), "datum", 8 * new_nelems);
      break;
    default:
      throw elog(21, $c, 1232, '_bt_saoparray_shrink')("unrecognized StrategyNumber: %d", skey.sk_strategy);
      break;
  }
  array.num_elems = new_nelems;
  qual_ok[0] = new_nelems > 0;
  return true;
}

/**
 * Preprocessing of skip array scan key, used to determine redundancy against
 * a non-array scalar scan key (must be an inequality).
 *
 * _bt_compare_array_scankey_args helper function.
 *
 * Skip arrays work by procedurally generating their elements as needed, so we
 * just store the inequality as the skip array's low_compare or high_compare
 * (except when there's already a more restrictive low_compare/high_compare).
 * The array's final elements are the range of values that still satisfy the
 * array's final low_compare and high_compare.
 */
export function _bt_skiparray_shrink(scan: IndexScanDescData, skey: ScanKeyData, array: BTArrayKeyInfo, qual_ok: Arr<boolean>): boolean {
  const test_result = [false];
  // Array's index attribute will be constrained by a strict operator/key.
  // Array must not "contain a NULL element" (i.e. the scan must not apply
  // "IS NULL" qual when it reaches the end of the index that stores NULLs).
  array.null_elem = false;
  qual_ok[0] = true;
  // Consider if we should treat caller's scalar scan key as the skip
  // array's high_compare or low_compare.
  //
  // In general the current array element must either be a copy of a value
  // taken from an index tuple, or a derivative value generated by opclass's
  // skip support function.  That way the scan can always safely assume that
  // it's okay to use the only-input-opclass-type proc from so->orderProcs[]
  // (they can be cross-type with SAOP arrays, but never with skip arrays).
  //
  // This approach is enabled by MINVAL/MAXVAL sentinel key markings, which
  // can be thought of as representing either the lowest or highest matching
  // array element (excluding the NULL element, where applicable, though as
  // just discussed it isn't applicable to this range skip array anyway).
  // Array keys marked MINVAL/MAXVAL never have a valid datum in their
  // sk_argument field.  The scan directly applies the array's low_compare
  // key when it encounters MINVAL in the array key proper (just as it
  // applies high_compare when it sees MAXVAL set in the array key proper).
  // The scan must never use the array's so->orderProcs[] proc against
  // low_compare's/high_compare's sk_argument, either (so->orderProcs[] is
  // only intended to be used with rhs datums from the array proper/index).
  switch (skey.sk_strategy) {
    case BTLessStrategyNumber:
    case BTLessEqualStrategyNumber:
      if (array.high_compare) {
        // replace existing high_compare with caller's key?
        if (!_bt_compare_scankey_args(scan, array.high_compare, skey, array.high_compare, null, null, test_result)) {
          return false; // can't determine more restrictive key
        }
        if (!test_result[0]) {
          return true; // no, just discard caller's key
        }
        // yes, replace existing high_compare with caller's key
      }
      // caller's key becomes skip array's high_compare
      array.high_compare = skey;
      break;
    case BTGreaterEqualStrategyNumber:
    case BTGreaterStrategyNumber:
      if (array.low_compare) {
        // replace existing low_compare with caller's key?
        if (!_bt_compare_scankey_args(scan, array.low_compare, skey, array.low_compare, null, null, test_result)) {
          return false; // can't determine more restrictive key
        }
        if (!test_result[0]) {
          return true; // no, just discard caller's key
        }
        // yes, replace existing low_compare with caller's key
      }
      // caller's key becomes skip array's low_compare
      array.low_compare = skey;
      break;
    case BTEqualStrategyNumber:
    default:
      throw elog(21, $c, 1338, '_bt_skiparray_shrink')("unrecognized StrategyNumber: %d", skey.sk_strategy);
      break;
  }
  return true;
}

/**
 * Applies the opfamily's skip support routine to convert the skip array's >
 * low_compare key (if any) into a >= key, and to convert its < high_compare
 * key (if any) into a <= key.  Decrements the high_compare key's sk_argument,
 * and/or increments the low_compare key's sk_argument (also adjusts their
 * operator strategies, while changing the operator as appropriate).
 *
 * This optional optimization reduces the number of descents required within
 * _bt_first.  Whenever _bt_first is called with a skip array whose current
 * array element is the sentinel value MINVAL, using a transformed >= key
 * instead of using the original > key makes it safe to include lower-order
 * scan keys in the insertion scan key (there must be lower-order scan keys
 * after the skip array).  We will avoid an extra _bt_first to find the first
 * value in the index > sk_argument -- at least when the first real matching
 * value in the index happens to be an exact match for the sk_argument value
 * that we produced here by incrementing the original input key's sk_argument.
 * (Backwards scans derive the same benefit when they encounter the sentinel
 * value MAXVAL, by converting the high_compare key from < to <=.)
 *
 * Note: The transformation is only correct when it cannot allow the scan to
 * overlook matching tuples, but we don't have enough semantic information to
 * safely make sure that can't happen during scans with cross-type operators.
 * That's why we'll never apply the transformation in cross-type scenarios.
 * For example, if we attempted to convert "sales_ts > '2024-01-01'::date"
 * into "sales_ts >= '2024-01-02'::date" given a "sales_ts" attribute whose
 * input opclass is timestamp_ops, the scan would overlook almost all (or all)
 * tuples for sales that fell on '2024-01-01'.
 *
 * Note: We can safely modify array->low_compare/array->high_compare in place
 * because they just point to copies of our scan->keyData[] input scan keys
 * (namely the copies returned by _bt_preprocess_array_keys to be used as
 * input into the standard preprocessing steps in _bt_preprocess_keys).
 * Everything will be reset if there's a rescan.
 */
export function _bt_skiparray_strat_adjust(scan: IndexScanDescData, arraysk: ScanKeyData, array: BTArrayKeyInfo): void {
  const so: BTScanOpaqueData = scan.opaque;
  let oldContext: MemoryContextData = null;
  // Called last among all preprocessing steps, when the skip array's final
  // low_compare and high_compare have both been chosen
  oldContext = MemoryContextSwitchTo(so.arrayContext);
  if (array.high_compare !== null && array.high_compare.sk_strategy === BTLessStrategyNumber) {
    _bt_skiparray_strat_decrement(scan, arraysk, array);
  }
  if (array.low_compare !== null && array.low_compare.sk_strategy === BTGreaterStrategyNumber) {
    _bt_skiparray_strat_increment(scan, arraysk, array);
  }
  MemoryContextSwitchTo(oldContext);
}

/** Convert skip array's < high_compare key into a <= key */
export function _bt_skiparray_strat_decrement(scan: IndexScanDescData, arraysk: ScanKeyData, array: BTArrayKeyInfo): void {
  const rel: RelationData = scan.indexRelation;
  const opfamily: Oid = rel.rd_opfamily[arraysk.sk_attno - 1];
  const opcintype: Oid = rel.rd_opcintype[arraysk.sk_attno - 1];
  let leop: Oid = 0;
  let cmp_proc: RegProcedure = 0;
  const high_compare: ScanKeyData = array.high_compare;
  const orig_sk_argument: Datum = high_compare.sk_argument;
  let new_sk_argument: Datum = 0;
  const uflow = [false];
  let lookupstrat: number = 0;
  // Only perform the transformation when the operator type matches the
  // index attribute's input opclass type
  if (high_compare.sk_subtype !== opcintype && high_compare.sk_subtype !== InvalidOid) {
    return;
  }
  // Decrement, handling underflow by marking the qual unsatisfiable
  new_sk_argument = array.sksup.decrement(rel, orig_sk_argument, uflow);
  if (uflow[0]) {
    const so: BTScanOpaqueData = scan.opaque;
    so.qual_ok = false;
    return;
  }
  // Look up <= operator (might fail), accounting for the fact that a
  // high_compare on a DESC column already had its strategy commuted
  lookupstrat = BTLessEqualStrategyNumber;
  if (high_compare.sk_flags & SK_BT_DESC) {
    lookupstrat = BTGreaterEqualStrategyNumber; // commute this too
  }
  leop = get_opfamily_member(opfamily, opcintype, opcintype, lookupstrat);
  if (leop === 0) {
    return;
  }
  cmp_proc = get_opcode(leop);
  if (cmp_proc !== 0) {
    // Transform < high_compare key into <= key
    fmgr_info(cmp_proc, high_compare.sk_func);
    high_compare.sk_argument = new_sk_argument;
    high_compare.sk_strategy = BTLessEqualStrategyNumber;
  }
}

/** Convert skip array's > low_compare key into a >= key */
export function _bt_skiparray_strat_increment(scan: IndexScanDescData, arraysk: ScanKeyData, array: BTArrayKeyInfo): void {
  const rel: RelationData = scan.indexRelation;
  const opfamily: Oid = rel.rd_opfamily[arraysk.sk_attno - 1];
  const opcintype: Oid = rel.rd_opcintype[arraysk.sk_attno - 1];
  let geop: Oid = 0;
  let cmp_proc: RegProcedure = 0;
  const low_compare: ScanKeyData = array.low_compare;
  const orig_sk_argument: Datum = low_compare.sk_argument;
  let new_sk_argument: Datum = 0;
  const oflow = [false];
  let lookupstrat: number = 0;
  // Only perform the transformation when the operator type matches the
  // index attribute's input opclass type
  if (low_compare.sk_subtype !== opcintype && low_compare.sk_subtype !== InvalidOid) {
    return;
  }
  // Increment, handling overflow by marking the qual unsatisfiable
  new_sk_argument = array.sksup.increment(rel, orig_sk_argument, oflow);
  if (oflow[0]) {
    const so: BTScanOpaqueData = scan.opaque;
    so.qual_ok = false;
    return;
  }
  // Look up >= operator (might fail), accounting for the fact that a
  // low_compare on a DESC column already had its strategy commuted
  lookupstrat = BTGreaterEqualStrategyNumber;
  if (low_compare.sk_flags & SK_BT_DESC) {
    lookupstrat = BTLessEqualStrategyNumber; // commute this too
  }
  geop = get_opfamily_member(opfamily, opcintype, opcintype, lookupstrat);
  if (geop === 0) {
    return;
  }
  cmp_proc = get_opcode(geop);
  if (cmp_proc !== 0) {
    // Transform > low_compare key into >= key
    fmgr_info(cmp_proc, low_compare.sk_func);
    low_compare.sk_argument = new_sk_argument;
    low_compare.sk_strategy = BTGreaterEqualStrategyNumber;
  }
}

/**
 * _bt_unmark_keys() -- make superfluous required keys nonrequired after all
 *
 * When _bt_preprocess_keys fails to eliminate one or more redundant keys, it
 * calls here to make sure that no index attribute has more than one > or >=
 * key marked required, and no more than one required < or <= key.  Attributes
 * with = keys will always get one = key as their required key.  All other
 * keys that were initially marked required get "unmarked" here.  That way,
 * _bt_first and _bt_checkkeys will reliably agree on which keys to use to
 * start and/or to end the scan.
 *
 * We also relocate keys that become/started out nonrequired to the end of
 * so->keyData[].  That way, _bt_first and _bt_checkkeys cannot fail to reach
 * a required key due to some earlier nonrequired key getting in the way.
 *
 * Only call here when _bt_compare_scankey_args returned false at least once
 * (otherwise, calling here will just waste cycles).
 */
export function _bt_unmark_keys(scan: IndexScanDescData, keyDataMap: Arr<number>): void {
  const so: BTScanOpaqueData = scan.opaque;
  let attno: AttrNumber = 0;
  let unmarkikey: Arr<boolean> = null;
  let nunmark: number = 0;
  let nunmarked: number = 0;
  let nkept: number = 0;
  let firsti: number = 0;
  let keepKeys: ScanKeyData = null;
  let unmarkKeys: ScanKeyData = null;
  let keepOrderProcs: FmgrInfo = null;
  let unmarkOrderProcs: FmgrInfo = null;
  let haveReqEquals: boolean = false;
  let haveReqForward: boolean = false;
  let haveReqBackward: boolean = false;
  // Do an initial pass over so->keyData[] that determines which keys to
  // keep as required.  We expect so->keyData[] to still be in attribute
  // order when we're called (though we don't expect any particular order
  // among each attribute's keys).
  //
  // When both equality and inequality keys remain on a single attribute, we
  // *must* make sure that exactly one of the equalities remains required.
  // Any requiredness markings that we might leave on later keys/attributes
  // are predicated on there being required = keys on all prior columns.
  unmarkikey = newArray(so.numberOfKeys, false);
  nunmark = 0;
  // Set things up for first key's attribute
  attno = so.keyData.sk_attno;
  firsti = 0;
  haveReqEquals = false;
  haveReqForward = false;
  haveReqBackward = false;
  for (let i: number = 0; i < so.numberOfKeys; i++) {
    const origkey: ScanKeyData = ScanKeyData.at(so.keyData, i);
    if (origkey.sk_attno !== attno) {
      // Reset for next attribute
      attno = origkey.sk_attno;
      firsti = i;
      haveReqEquals = false;
      haveReqForward = false;
      haveReqBackward = false;
    }
    // Equalities get priority over inequalities
    if (haveReqEquals) {
      // We already found the first "=" key for this attribute.  We've
      // already decided that all its other keys will be unmarked.
      unmarkikey[i] = true;
      nunmark++;
      continue;
    } else if ((origkey.sk_flags & SK_BT_REQFWD) !== 0 && (origkey.sk_flags & SK_BT_REQBKWD) !== 0) {
      // Found the first "=" key for attno.  All other attno keys will
      // be unmarked.
      haveReqEquals = true;
      for (let j: number = firsti; j < i; j++) {
        // Unmark any prior inequality keys on attno after all
        if (!unmarkikey[j]) {
          unmarkikey[j] = true;
          nunmark++;
        }
      }
      continue;
    }
    // Deal with inequalities next
    if ((origkey.sk_flags & SK_BT_REQFWD) !== 0 && !haveReqForward) {
      haveReqForward = true;
      continue;
    } else if ((origkey.sk_flags & SK_BT_REQBKWD) !== 0 && !haveReqBackward) {
      haveReqBackward = true;
      continue;
    }
    // We have either a redundant inequality key that will be unmarked, or
    // we have a key that wasn't marked required in the first place
    unmarkikey[i] = true;
    nunmark++;
  }
  // Should only be called when _bt_compare_scankey_args reported failure
  // Next, allocate temp arrays: one for required keys that'll remain
  // required, the other for all remaining keys
  unmarkKeys = allocObjs(ScanKeyData, nunmark);
  keepKeys = allocObjs(ScanKeyData, so.numberOfKeys - nunmark);
  nunmarked = 0;
  nkept = 0;
  if (so.numArrayKeys) {
    unmarkOrderProcs = allocObjs(FmgrInfo, nunmark);
    keepOrderProcs = allocObjs(FmgrInfo, so.numberOfKeys - nunmark);
  }
  // Next, copy the contents of so->keyData[] into the appropriate temp
  // array.
  //
  // Scans with = array keys need us to maintain invariants around the order
  // of so->orderProcs[] and so->arrayKeys[] relative to so->keyData[].  See
  // _bt_preprocess_array_keys_final for a full explanation.
  for (let i: number = 0; i < so.numberOfKeys; i++) {
    const origkey: ScanKeyData = ScanKeyData.at(so.keyData, i);
    let unmark: ScanKeyData = null;
    if (!unmarkikey[i]) {
      // Key gets to keep its original requiredness markings.
      //
      // Key will stay in its original position, unless we're going to
      // unmark an earlier key (in which case this key gets moved back).
      (ScanKeyData.at(keepKeys, nkept)).$set(origkey);
      if (so.numArrayKeys) {
        keyDataMap[i] = nkept;
        (FmgrInfo.at(keepOrderProcs, nkept)).$set(FmgrInfo.at(so.orderProcs, i));
      }
      nkept++;
      continue;
    }
    // Key will be unmarked as needed, and moved to the end of the array,
    // next to other keys that will become (or always were) nonrequired
    unmark = ScanKeyData.at(unmarkKeys, nunmarked);
    unmark.$set(origkey);
    if (so.numArrayKeys) {
      keyDataMap[i] = so.numberOfKeys - nunmark + nunmarked;
      (FmgrInfo.at(unmarkOrderProcs, nunmarked)).$set(FmgrInfo.at(so.orderProcs, i));
    }
    // Preprocessing only generates skip arrays when it knows that they'll
    // be the only required = key on the attr.  We'll never unmark them.
    // Also shouldn't have to unmark an IS NULL or an IS NOT NULL key.
    // They aren't cross-type, so an incomplete opfamily can't matter.
    // Clear requiredness flags on redundant key (and on any subkeys)
    unmark.sk_flags &= -196609;
    if (unmark.sk_flags & SK_ROW_HEADER) {
      let subkey: ScanKeyData = DatumGetPointer(unmark.sk_argument);
      for (;;) {
        subkey.sk_flags &= -196609;
        if (subkey.sk_flags & SK_ROW_END) {
          break;
        }
        subkey = ScanKeyData.at(subkey, 1);
      }
    }
    nunmarked++;
  }
  // Copy both temp arrays back into so->keyData[] to reorder
  copyAs(so.keyData, "obj", keepKeys, "obj", ScanKeyData.$size * nkept);
  copyAs(ScanKeyData.at(so.keyData, nkept), "obj", unmarkKeys, "obj", ScanKeyData.$size * nunmarked);
  // Done with temp arrays
  pfree(typed(unmarkikey, "bool"));
  pfree(keepKeys);
  pfree(unmarkKeys);
  // Now copy so->orderProcs[] temp entries needed by scans with = array
  // keys back (just like with the so->keyData[] temp arrays)
  if (so.numArrayKeys) {
    copyAs(so.orderProcs, "obj", keepOrderProcs, "obj", FmgrInfo.$size * nkept);
    copyAs(FmgrInfo.at(so.orderProcs, nkept), "obj", unmarkOrderProcs, "obj", FmgrInfo.$size * nunmarked);
    // Also fix-up array->scan_key references
    for (let arridx: number = 0; arridx < so.numArrayKeys; arridx++) {
      const array: BTArrayKeyInfo = BTArrayKeyInfo.at(so.arrayKeys, arridx);
      array.scan_key = keyDataMap[array.scan_key];
    }
    // Sort so->arrayKeys[] based on its new BTArrayKeyInfo.scan_key
    // offsets, so that its order matches so->keyData[] order as expected
    pg_qsort(so.arrayKeys, so.numArrayKeys, BTArrayKeyInfo.$size, _bt_reorder_array_cmp);
    // Done with temp arrays
    pfree(unmarkOrderProcs);
    pfree(keepOrderProcs);
  }
}

/** qsort comparator for reordering so->arrayKeys[] BTArrayKeyInfo entries */
export function _bt_reorder_array_cmp(a: any, b: any): number {
  const arraya: BTArrayKeyInfo = a;
  const arrayb: BTArrayKeyInfo = b;
  return pg_cmp_s32(arraya.scan_key, arrayb.scan_key);
}

/**
 * _bt_preprocess_array_keys() -- Preprocess SK_SEARCHARRAY scan keys
 *
 * If there are any SK_SEARCHARRAY scan keys, deconstruct the array(s) and
 * set up BTArrayKeyInfo info for each one that is an equality-type key.
 * Returns modified scan keys as input for further, standard preprocessing.
 *
 * Currently we perform two kinds of preprocessing to deal with redundancies.
 * For inequality array keys, it's sufficient to find the extreme element
 * value and replace the whole array with that scalar value.  This eliminates
 * all but one array element as redundant.  Similarly, we are capable of
 * "merging together" multiple equality array keys (from two or more input
 * scan keys) into a single output scan key containing only the intersecting
 * array elements.  This can eliminate many redundant array elements, as well
 * as eliminating whole array scan keys as redundant.  It can also allow us to
 * detect contradictory quals.
 *
 * Caller must pass *new_numberOfKeys to give us a way to change the number of
 * scan keys that caller treats as input to standard preprocessing steps.  The
 * returned array is smaller than scan->keyData[] when we could eliminate a
 * redundant array scan key (redundant with another array scan key).  It is
 * convenient for _bt_preprocess_keys caller to have to deal with no more than
 * one equality strategy array scan key per index attribute.  We'll always be
 * able to set things up that way when complete opfamilies are used.
 *
 * We're also responsible for generating skip arrays (and their associated
 * scan keys) here.  This enables skip scan.  We do this for index attributes
 * that initially lacked an equality condition within scan->keyData[], iff
 * doing so allows a later scan key (that was passed to us in scan->keyData[])
 * to be marked required by our _bt_preprocess_keys caller.
 *
 * We set the scan key references from the scan's BTArrayKeyInfo info array to
 * offsets into the temp modified input array returned to caller.  Scans that
 * have array keys should call _bt_preprocess_array_keys_final when standard
 * preprocessing steps are complete.  This will convert the scan key offset
 * references into references to the scan's so->keyData[] output scan keys.
 *
 * Note: the reason we need to return a temp scan key array, rather than just
 * modifying scan->keyData[], is that callers are permitted to call btrescan
 * without supplying a new set of scankey data.  Certain other preprocessing
 * routines (e.g., _bt_fix_scankey_strategy) _can_ modify scan->keyData[], but
 * we can't make that work here because our modifications are non-idempotent.
 */
export function _bt_preprocess_array_keys(scan: IndexScanDescData, new_numberOfKeys: Arr<number>): ScanKeyData {
  const so: BTScanOpaqueData = scan.opaque;
  const rel: RelationData = scan.indexRelation;
  const indoption: Arr<number> = rel.rd_indoption;
  let numArrayKeys: number = 0;
  const numSkipArrayKeys = [0];
  let numArrayKeyData: number = 0;
  let attno_skip: AttrNumber = 1;
  let origarrayatt: number = InvalidAttrNumber;
  let origarraykey: number = -1;
  let origelemtype: Oid = InvalidOid;
  let oldContext: MemoryContextData = null;
  let arrayKeyData: ScanKeyData = null; // modified copy of scan->keyData
  const skip_eq_ops = numbers(Uint32Array, 32);
  // Check the number of input array keys within scan->keyData[] input keys
  // (also checks if we should add extra skip arrays based on input keys)
  numArrayKeys = _bt_num_array_keys(scan, skip_eq_ops, numSkipArrayKeys);
  so.skipScan = numSkipArrayKeys[0] > 0;
  // Quit if nothing to do.
  if (numArrayKeys === 0) {
    return null;
  }
  // Estimated final size of arrayKeyData[] array we'll return to our caller
  // is the size of the original scan->keyData[] input array, plus space for
  // any additional skip array scan keys we'll need to generate below
  numArrayKeyData = scan.numberOfKeys + numSkipArrayKeys[0];
  // Make a scan-lifespan context to hold array-associated data, or reset it
  // if we already have one from a previous rescan cycle.
  if (so.arrayContext === null) {
    so.arrayContext = AllocSetContextCreateInternal(CurrentMemoryContext, $("BTree array context"), 0, 1024, 8192);
  } else {
    MemoryContextReset(so.arrayContext);
  }
  oldContext = MemoryContextSwitchTo(so.arrayContext);
  // Create output scan keys in the workspace context
  arrayKeyData = allocObjs(ScanKeyData, numArrayKeyData);
  // Allocate space for per-array data in the workspace context
  so.arrayKeys = allocObjs(BTArrayKeyInfo, numArrayKeys);
  // Allocate space for ORDER procs used to help _bt_checkkeys
  so.orderProcs = allocObjs(FmgrInfo, numArrayKeyData);
  numArrayKeys = 0;
  numArrayKeyData = 0;
  for (let input_ikey: number = 0; input_ikey < scan.numberOfKeys; input_ikey++) {
    const inkey: ScanKeyData = ScanKeyData.at(scan.keyData, input_ikey);
    let cur: ScanKeyData = null;
    const sortproc = new FmgrInfo();
    const sortprocp = [sortproc];
    let elemtype: Oid = 0;
    let reverse: boolean = false;
    let arrayval: ArrayType = null;
    const elmlen = [0];
    const elmbyval = [false];
    const elmalign = byteBox(0);
    const num_elems = [0];
    const elem_values = [null] as Arr<Arr<Datum>>;
    const elem_nulls = [null] as Arr<Arr<boolean>>;
    let num_nonnulls: number = 0;
    // set up next output scan key
    cur = ScanKeyData.at(arrayKeyData, numArrayKeyData);
    // Backfill skip arrays for attrs < or <= input key's attr?
    while (numSkipArrayKeys[0] !== 0 && attno_skip <= inkey.sk_attno) {
      const opfamily: Oid = rel.rd_opfamily[attno_skip - 1];
      const opcintype: Oid = rel.rd_opcintype[attno_skip - 1];
      const collation: Oid = rel.rd_indcollation[attno_skip - 1];
      const eq_op: Oid = skip_eq_ops[attno_skip - 1];
      let attr: CompactAttribute = null;
      let cmp_proc: RegProcedure = 0;
      if (eq_op === 0) {
        // Attribute already has an = input key, so don't output a
        // skip array for attno_skip.  Just copy attribute's = input
        // key into arrayKeyData[] once outside this inner loop.
        //
        // Note: When we get here there must be a later attribute that
        // lacks an equality input key, and still needs a skip array
        // (if there wasn't then numSkipArrayKeys would be 0 by now).
        // inkey can't be last input key to be marked required:
        attno_skip++;
        break;
      }
      cmp_proc = get_opcode(eq_op);
      if (cmp_proc === 0) {
        throw elog(21, $c, 1958, '_bt_preprocess_array_keys')("missing oprcode for skipping equals operator %u", eq_op);
      }
      ScanKeyEntryInitialize(cur, SK_SEARCHARRAY | SK_BT_SKIP, attno_skip, BTEqualStrategyNumber, InvalidOid, collation, cmp_proc, 0);
      // flags
      // skipped att number
      // equality strategy
      // opclass input subtype
      // index column's collation
      // equality operator's proc
      // constant
      // Initialize generic BTArrayKeyInfo fields
      BTArrayKeyInfo.at(so.arrayKeys, numArrayKeys).scan_key = numArrayKeyData;
      BTArrayKeyInfo.at(so.arrayKeys, numArrayKeys).num_elems = -1;
      // Initialize skip array specific BTArrayKeyInfo fields
      attr = TupleDescCompactAttr(rel.rd_att, attno_skip - 1);
      reverse = (indoption[attno_skip - 1] & INDOPTION_DESC) !== 0;
      BTArrayKeyInfo.at(so.arrayKeys, numArrayKeys).attlen = attr.attlen;
      BTArrayKeyInfo.at(so.arrayKeys, numArrayKeys).attbyval = attr.attbyval;
      BTArrayKeyInfo.at(so.arrayKeys, numArrayKeys).null_elem = true; // for now
      BTArrayKeyInfo.at(so.arrayKeys, numArrayKeys).sksup = PrepareSkipSupportFromOpclass(opfamily, opcintype, reverse);
      BTArrayKeyInfo.at(so.arrayKeys, numArrayKeys).low_compare = null; // for now
      BTArrayKeyInfo.at(so.arrayKeys, numArrayKeys).high_compare = null; // for now
      // We'll need a 3-way ORDER proc.  Set that up now.
      _bt_setup_array_cmp(scan, cur, opcintype, FmgrInfo.at(so.orderProcs, numArrayKeyData), null);
      numArrayKeys++;
      numArrayKeyData++; // keep this scan key/array
      // set up next output scan key
      cur = ScanKeyData.at(arrayKeyData, numArrayKeyData);
      // remember having output this skip array and scan key
      numSkipArrayKeys[0]--;
      attno_skip++;
    }
    // Provisionally copy scan key into arrayKeyData[] array we'll return
    // to _bt_preprocess_keys caller
    cur.$set(inkey);
    if ((cur.sk_flags & SK_SEARCHARRAY) === 0) {
      numArrayKeyData++; // keep this non-array scan key
      continue;
    }
    // Process SAOP array scan key
    // If array is null as a whole, the scan qual is unsatisfiable
    if (cur.sk_flags & SK_ISNULL) {
      so.qual_ok = false;
      break;
    }
    // Deconstruct the array into elements
    arrayval = ArrayType.of(pg_detoast_datum(DatumGetPointer(cur.sk_argument)));
    // We could cache this data, but not clear it's worth it
    get_typlenbyvalalign(arrayval.elemtype, elmlen, elmbyval, elmalign);
    deconstruct_array(arrayval, arrayval.elemtype, elmlen[0], elmbyval[0], elmalign.$m.i8[elmalign.$o], elem_values, elem_nulls, num_elems);
    // Compress out any null elements.  We can ignore them since we assume
    // all btree operators are strict.
    num_nonnulls = 0;
    for (let j: number = 0; j < num_elems[0]; j++) {
      if (!elem_nulls[0][j]) {
        elem_values[0][num_nonnulls++] = elem_values[0][j];
      }
    }
    // We could pfree(elem_nulls) now, but not worth the cycles
    // If there's no non-nulls, the scan qual is unsatisfiable
    if (num_nonnulls === 0) {
      so.qual_ok = false;
      break;
    }
    // Determine the nominal datatype of the array elements.  We have to
    // support the convention that sk_subtype == InvalidOid means the
    // opclass input type; this is a hack to simplify life for
    // ScanKeyInit().
    elemtype = cur.sk_subtype;
    if (elemtype === InvalidOid) {
      elemtype = rel.rd_opcintype[cur.sk_attno - 1];
    }
    // If the comparison operator is not equality, then the array qual
    // degenerates to a simple comparison against the smallest or largest
    // non-null array element, as appropriate.
    switch (cur.sk_strategy) {
      case BTLessStrategyNumber:
      case BTLessEqualStrategyNumber:
        cur.sk_argument = _bt_find_extreme_element(scan, cur, elemtype, BTGreaterStrategyNumber, elem_values[0], num_nonnulls);
        numArrayKeyData++; // keep this transformed scan key
        continue;
      case BTEqualStrategyNumber:
        // proceed with rest of loop
        break;
      case BTGreaterEqualStrategyNumber:
      case BTGreaterStrategyNumber:
        cur.sk_argument = _bt_find_extreme_element(scan, cur, elemtype, BTLessStrategyNumber, elem_values[0], num_nonnulls);
        numArrayKeyData++; // keep this transformed scan key
        continue;
      default:
        throw elog(21, $c, 2094, '_bt_preprocess_array_keys')("unrecognized StrategyNumber: %d", cur.sk_strategy);
        break;
    }
    // We'll need a 3-way ORDER proc to perform binary searches for the
    // next matching array element.  Set that up now.
    //
    // Array scan keys with cross-type equality operators will require a
    // separate same-type ORDER proc for sorting their array.  Otherwise,
    // sortproc just points to the same proc used during binary searches.
    _bt_setup_array_cmp(scan, cur, elemtype, FmgrInfo.at(so.orderProcs, numArrayKeyData), sortprocp);
    // Sort the non-null elements and eliminate any duplicates.  We must
    // sort in the same ordering used by the index column, so that the
    // arrays can be advanced in lockstep with the scan's progress through
    // the index's key space.
    reverse = (indoption[cur.sk_attno - 1] & INDOPTION_DESC) !== 0;
    num_elems[0] = _bt_sort_array_elements(cur, sortprocp[0], reverse, elem_values[0], num_nonnulls);
    if (origarrayatt === cur.sk_attno) {
      const orig: BTArrayKeyInfo = BTArrayKeyInfo.at(so.arrayKeys, origarraykey);
      // This array scan key is redundant with a previous equality
      // operator array scan key.  Merge the two arrays together to
      // eliminate contradictory non-intersecting elements (or try to).
      //
      // We merge this next array back into attribute's original array.
      if (_bt_merge_arrays(scan, cur, sortprocp[0], reverse, origelemtype, elemtype, orig.elem_values, orig.num_elems$, elem_values[0], num_elems[0])) {
        // Successfully eliminated this array
        pfree(elem_values[0]);
        // If no intersecting elements remain in the original array,
        // the scan qual is unsatisfiable
        if (orig.num_elems === 0) {
          so.qual_ok = false;
          break;
        }
        // Throw away this scan key/array
        continue;
      }
      // Unable to merge this array with previous array due to a lack of
      // suitable cross-type opfamily support.  Will need to keep both
      // scan keys/arrays.
    } else {
      // This array is the first for current index attribute.
      //
      // If it turns out to not be the last array (that is, if the next
      // array is redundantly applied to this same index attribute),
      // we'll then treat this array as the attribute's "original" array
      // when merging.
      origarrayatt = cur.sk_attno;
      origarraykey = numArrayKeys;
      origelemtype = elemtype;
    }
    // Initialize generic BTArrayKeyInfo fields
    BTArrayKeyInfo.at(so.arrayKeys, numArrayKeys).scan_key = numArrayKeyData;
    BTArrayKeyInfo.at(so.arrayKeys, numArrayKeys).num_elems = num_elems[0];
    // Initialize SAOP array specific BTArrayKeyInfo fields
    BTArrayKeyInfo.at(so.arrayKeys, numArrayKeys).elem_values = elem_values[0];
    BTArrayKeyInfo.at(so.arrayKeys, numArrayKeys).cur_elem = -1; // i.e. invalid
    numArrayKeys++;
    numArrayKeyData++; // keep this scan key/array
  }
  // Set final number of equality-type array keys
  so.numArrayKeys = numArrayKeys;
  // Set number of scan keys in arrayKeyData[]
  new_numberOfKeys[0] = numArrayKeyData;
  MemoryContextSwitchTo(oldContext);
  return arrayKeyData;
}

/**
 * _bt_preprocess_array_keys_final() -- fix up array scan key references
 *
 * When _bt_preprocess_array_keys performed initial array preprocessing, it
 * set each array's array->scan_key to its scankey's arrayKeyData[] offset.
 * This function handles translation of the scan key references from the
 * BTArrayKeyInfo info array, from input scan key references (to the keys in
 * arrayKeyData[]), into output references (to the keys in so->keyData[]).
 * Caller's keyDataMap[] array tells us how to perform this remapping.
 *
 * Also finalizes so->orderProcs[] for the scan.  Arrays already have an ORDER
 * proc, which might need to be repositioned to its so->keyData[]-wise offset
 * (very much like the remapping that we apply to array->scan_key references).
 * Non-array equality strategy scan keys (that survived preprocessing) don't
 * yet have an so->orderProcs[] entry, so we set one for them here.
 *
 * Also converts single-element array scan keys into equivalent non-array
 * equality scan keys, which decrements so->numArrayKeys.  It's possible that
 * this will leave this new btrescan without any arrays at all.  This isn't
 * necessary for correctness; it's just an optimization.  Non-array equality
 * scan keys are slightly faster than equivalent array scan keys at runtime.
 */
export function _bt_preprocess_array_keys_final(scan: IndexScanDescData, keyDataMap: Arr<number>): void {
  const so: BTScanOpaqueData = scan.opaque;
  const rel: RelationData = scan.indexRelation;
  let arrayidx: number = 0;
  let last_equal_output_ikey: number = -1;
  // Nothing for us to do when _bt_preprocess_array_keys only had to deal
  // with array inequalities
  if (so.numArrayKeys === 0) {
    return;
  }
  for (let output_ikey: number = 0; output_ikey < so.numberOfKeys; output_ikey++) {
    const outkey: ScanKeyData = ScanKeyData.at(so.keyData, output_ikey);
    let input_ikey: number = 0;
    let found: boolean = false;
    if (outkey.sk_strategy !== BTEqualStrategyNumber) {
      continue;
    }
    input_ikey = keyDataMap[output_ikey];
    last_equal_output_ikey = output_ikey;
    // We're lazy about looking up ORDER procs for non-array keys, since
    // not all input keys become output keys.  Take care of it now.
    if ((outkey.sk_flags & SK_SEARCHARRAY) === 0) {
      let elemtype: Oid = 0;
      // No need for an ORDER proc given an IS NULL scan key
      if (outkey.sk_flags & SK_SEARCHNULL) {
        continue;
      }
      // A non-required scan key doesn't need an ORDER proc, either
      // (unless it's associated with an array, which this one isn't)
      if ((outkey.sk_flags & SK_BT_REQFWD) === 0) {
        continue;
      }
      elemtype = outkey.sk_subtype;
      if (elemtype === InvalidOid) {
        elemtype = rel.rd_opcintype[outkey.sk_attno - 1];
      }
      _bt_setup_array_cmp(scan, outkey, elemtype, FmgrInfo.at(so.orderProcs, output_ikey), null);
      continue;
    }
    // Reorder existing array scan key so->orderProcs[] entries.
    //
    // Doing this in-place is safe because preprocessing is required to
    // output all equality strategy scan keys in original input order
    // (among each group of entries against the same index attribute).
    // This is also the order that the arrays themselves appear in.
    assignAs(FmgrInfo, FmgrInfo.at(so.orderProcs, output_ikey), FmgrInfo.at(so.orderProcs, input_ikey));
    // Fix-up array->scan_key references for arrays
    for (; arrayidx < so.numArrayKeys; arrayidx++) {
      const array: BTArrayKeyInfo = BTArrayKeyInfo.at(so.arrayKeys, arrayidx);
      // All skip arrays must be marked required, and final column can
      // never have a skip array
      if (array.scan_key === input_ikey) {
        // found it
        array.scan_key = output_ikey;
        found = true;
        // Transform array scan keys that have exactly 1 element
        // remaining (following all prior preprocessing) into
        // equivalent non-array scan keys.
        if (array.num_elems === 1) {
          outkey.sk_flags &= ~SK_SEARCHARRAY;
          outkey.sk_argument = array.elem_values[0];
          so.numArrayKeys--;
          // If we're out of array keys, we can quit right away
          if (so.numArrayKeys === 0) {
            return;
          }
          // Shift other arrays forward
          copyAs(array, "obj", BTArrayKeyInfo.at(array, 1), "obj", BTArrayKeyInfo.$size * (so.numArrayKeys - arrayidx));
          // Don't increment arrayidx (there was an entry that was
          // just shifted forward to the offset at arrayidx, which
          // will still need to be matched)
        } else {
          // Any skip array low_compare and high_compare scan keys
          // are now final.  Transform the array's > low_compare key
          // into a >= key (and < high_compare keys into a <= key).
          if (array.num_elems === -1 && array.sksup !== null && !array.null_elem) {
            _bt_skiparray_strat_adjust(scan, outkey, array);
          }
          // Match found, so done with this array
          arrayidx++;
        }
        break;
      }
    }
  }
  // Parallel index scans require space in shared memory to store the
  // current array elements (for arrays kept by preprocessing) to schedule
  // the next primitive index scan.  The underlying structure is protected
  // using an LWLock, so defensively limit its size.  In practice this can
  // only affect parallel scans that use an incomplete opfamily.
  if (scan.parallel_scan !== null && so.numArrayKeys > INDEX_MAX_KEYS) {
    throw ereport(21, $c, 2371, '_bt_preprocess_array_keys_final')(errcode(261), errmsg_internal("number of array scan keys left by preprocessing (%d) exceeds the maximum allowed by parallel btree index scans (%d)", so.numArrayKeys, 32));
  }
}

/**
 * _bt_num_array_keys() -- determine # of BTArrayKeyInfo entries
 *
 * _bt_preprocess_array_keys helper function.  Returns the estimated size of
 * the scan's BTArrayKeyInfo array, which is guaranteed to be large enough to
 * fit every so->arrayKeys[] entry.
 *
 * Also sets *numSkipArrayKeys_out to the number of skip arrays caller must
 * add to the scan keys it'll output.  Caller must add this many skip arrays:
 * one array for each of the most significant attributes that lack a = input
 * key (IS NULL keys count as = input keys here).  The specific attributes
 * that need skip arrays are indicated by initializing skip_eq_ops_out[] arg
 * 0-based attribute offset to a valid = op strategy Oid.  We'll only ever set
 * skip_eq_ops_out[] entries to InvalidOid for attributes that already have an
 * equality key in scan->keyData[] input keys -- and only when there's some
 * later "attribute gap" for us to "fill-in" with a skip array.
 *
 * We're optimistic about skipping working out: we always add exactly the skip
 * arrays needed to maximize the number of input scan keys that can ultimately
 * be marked as required to continue the scan (but no more).  Given a
 * multi-column index on (a, b, c, d), we add skip arrays as follows:
 *
 * Input keys            Output keys (after all preprocessing)
 * ----------            -------------------------------------
 * a = 1              a = 1 (no skip arrays)
 * b = 42              skip a AND b = 42
 * a = 1 AND b = 42          a = 1 AND b = 42 (no skip arrays)
 * a >= 1 AND b = 42        range skip a AND b = 42
 * a = 1 AND b > 42          a = 1 AND b > 42 (no skip arrays)
 * a >= 1 AND a <= 3 AND b = 42    range skip a AND b = 42
 * a = 1 AND c <= 27        a = 1 AND skip b AND c <= 27
 * a = 1 AND d >= 1          a = 1 AND skip b AND skip c AND d >= 1
 * a = 1 AND b >= 42 AND d > 1    a = 1 AND range skip b AND skip c AND d > 1
 */
export function _bt_num_array_keys(scan: IndexScanDescData, skip_eq_ops_out: Arr<Oid>, numSkipArrayKeys_out: Arr<number>): number {
  const rel: RelationData = scan.indexRelation;
  let attno_skip: AttrNumber = 1;
  let attno_inkey: AttrNumber = 1;
  let attno_has_equal: boolean = false;
  let attno_has_rowcompare: boolean = false;
  let numSAOPArrayKeys: number = 0;
  let numSkipArrayKeys: number = 0;
  let prev_numSkipArrayKeys: number = 0;
  // Initial pass over input scan keys counts the number of SAOP arrays
  numSAOPArrayKeys = 0;
  numSkipArrayKeys_out[0] = prev_numSkipArrayKeys = numSkipArrayKeys = 0;
  for (let i: number = 0; i < scan.numberOfKeys; i++) {
    const inkey: ScanKeyData = ScanKeyData.at(scan.keyData, i);
    if (inkey.sk_flags & SK_SEARCHARRAY) {
      numSAOPArrayKeys++;
    }
  }
  for (let i: number = 0; ; i++) {
    const inkey: ScanKeyData = ScanKeyData.at(scan.keyData, i);
    // Backfill skip arrays for any wholly omitted attributes prior to
    // attno_inkey
    while (attno_skip < attno_inkey) {
      const opfamily: Oid = rel.rd_opfamily[attno_skip - 1];
      const opcintype: Oid = rel.rd_opcintype[attno_skip - 1];
      // Look up input opclass's equality operator (might fail)
      skip_eq_ops_out[attno_skip - 1] = get_opfamily_member(opfamily, opcintype, opcintype, BTEqualStrategyNumber);
      if (skip_eq_ops_out[attno_skip - 1] === 0) {
        // Cannot generate a skip array for this or later attributes
        // (input opclass lacks an equality strategy operator)
        numSkipArrayKeys_out[0] = prev_numSkipArrayKeys;
        return numSAOPArrayKeys + prev_numSkipArrayKeys;
      }
      // plan on adding a backfill skip array for this attribute
      numSkipArrayKeys++;
      attno_skip++;
    }
    prev_numSkipArrayKeys = numSkipArrayKeys;
    // Stop once past the final input scan key.  We deliberately never add
    // a skip array for the last input scan key's attribute -- even when
    // there are only inequality keys on that attribute.
    if (i === scan.numberOfKeys) {
      break;
    }
    // Later preprocessing steps cannot merge a RowCompare into a skip
    // array, so stop adding skip arrays once we see one.  (Note that we
    // can backfill skip arrays before a RowCompare, which will allow keys
    // up to and including the RowCompare to be marked required.)
    //
    // Skip arrays work by maintaining a current array element value,
    // which anchors lower-order keys via an implied equality constraint.
    // This is incompatible with the current nbtree row comparison design,
    // which compares all columns together, as an indivisible group.
    // Alternative designs that can be used alongside skip arrays are
    // possible, but it's not clear that they're really worth pursuing.
    //
    // A RowCompare qual "(a, b, c) > (10, 'foo', 42)" is equivalent to
    // "(a=10 AND b='foo' AND c>42) OR (a=10 AND b>'foo') OR (a>10)".
    // Decomposing this RowCompare into these 3 disjuncts allows each
    // disjunct to be executed as a separate "single value" index scan.
    // That'll give all 3 scans the ability to add skip arrays in the
    // usual way (when there are any scalar keys after the RowCompare).
    // Under this scheme, a qual "(a, b, c) > (10, 'foo', 42) AND d = 99"
    // performs 3 separate scans, each of which can mark keys up to and
    // including its "d = 99" key as required to continue the scan.
    if (attno_has_rowcompare) {
      break;
    }
    // Now consider next attno_inkey (or keep going if this is an
    // additional scan key against the same attribute)
    if (attno_inkey < inkey.sk_attno) {
      // Now add skip array for previous scan key's attribute, though
      // only if the attribute has no equality strategy scan keys
      if (attno_has_equal) {
        // Attributes with an = key must have InvalidOid eq_op set
        skip_eq_ops_out[attno_skip - 1] = InvalidOid;
      } else {
        const opfamily: Oid = rel.rd_opfamily[attno_skip - 1];
        const opcintype: Oid = rel.rd_opcintype[attno_skip - 1];
        // Look up input opclass's equality operator (might fail)
        skip_eq_ops_out[attno_skip - 1] = get_opfamily_member(opfamily, opcintype, opcintype, BTEqualStrategyNumber);
        if (skip_eq_ops_out[attno_skip - 1] === 0) {
          // Input opclass lacks an equality strategy operator, so
          // don't generate a skip array that definitely won't work
          break;
        }
        // plan on adding a backfill skip array for this attribute
        numSkipArrayKeys++;
      }
      // Set things up for this new attribute
      attno_skip++;
      attno_inkey = inkey.sk_attno;
      attno_has_equal = false;
    }
    // Track if this attribute's scan keys include any equality strategy
    // scan keys (IS NULL keys count as equality keys here).  Also track
    // if it has any RowCompare keys.
    if (inkey.sk_strategy === BTEqualStrategyNumber || (inkey.sk_flags & SK_SEARCHNULL) !== 0) {
      attno_has_equal = true;
    }
    if (inkey.sk_flags & SK_ROW_HEADER) {
      attno_has_rowcompare = true;
    }
  }
  numSkipArrayKeys_out[0] = numSkipArrayKeys;
  return numSAOPArrayKeys + numSkipArrayKeys;
}

/**
 * _bt_find_extreme_element() -- get least or greatest array element
 *
 * scan and skey identify the index column, whose opfamily determines the
 * comparison semantics.  strat should be BTLessStrategyNumber to get the
 * least element, or BTGreaterStrategyNumber to get the greatest.
 */
export function _bt_find_extreme_element(scan: IndexScanDescData, skey: ScanKeyData, elemtype: Oid, strat: StrategyNumber, elems: Arr<Datum>, nelems: number): Datum {
  const rel: RelationData = scan.indexRelation;
  let cmp_op: Oid = 0;
  let cmp_proc: RegProcedure = 0;
  let result: Datum = 0;
  let i: number = 0;
  // Look up the appropriate comparison operator in the opfamily.
  //
  // Note: it's possible that this would fail, if the opfamily is
  // incomplete, but it seems quite unlikely that an opfamily would omit
  // non-cross-type comparison operators for any datatype that it supports
  // at all.
  cmp_op = get_opfamily_member(rel.rd_opfamily[skey.sk_attno - 1], elemtype, elemtype, toInt16(strat));
  if (cmp_op === 0) {
    throw elog(21, $c, 2604, '_bt_find_extreme_element')("missing operator %d(%u,%u) in opfamily %u", strat, elemtype, elemtype, rel.rd_opfamily[skey.sk_attno - 1]);
  }
  cmp_proc = get_opcode(cmp_op);
  if (cmp_proc === 0) {
    throw elog(21, $c, 2609, '_bt_find_extreme_element')("missing oprcode for operator %u", cmp_op);
  }
  const flinfo = new FmgrInfo();
  fmgr_info(cmp_proc, flinfo);
  result = elems[0];
  for (i = 1; i < nelems; i++) {
    if (DatumGetBool(FunctionCall2Coll(flinfo, skey.sk_collation, elems[i], result))) {
      result = elems[i];
    }
  }
  return result;
}

/**
 * _bt_setup_array_cmp() -- Set up array comparison functions
 *
 * Sets ORDER proc in caller's orderproc argument, which is used during binary
 * searches of arrays during the index scan.  Also sets a same-type ORDER proc
 * in caller's *sortprocp argument, which is used when sorting the array.
 *
 * Preprocessing calls here with all equality strategy scan keys (when scan
 * uses equality array keys), including those not associated with any array.
 * See _bt_advance_array_keys for an explanation of why it'll need to treat
 * simple scalar equality scan keys as degenerate single element arrays.
 *
 * Caller should pass an orderproc pointing to space that'll store the ORDER
 * proc for the scan, and a *sortprocp pointing to its own separate space.
 * When calling here for a non-array scan key, sortprocp arg should be NULL.
 *
 * In the common case where we don't need to deal with cross-type operators,
 * only one ORDER proc is actually required by caller.  We'll set *sortprocp
 * to point to the same memory that caller's orderproc continues to point to.
 * Otherwise, *sortprocp will continue to point to caller's own space.  Either
 * way, *sortprocp will point to a same-type ORDER proc (since that's the only
 * safe way to sort/deduplicate the array associated with caller's scan key).
 */
export function _bt_setup_array_cmp(scan: IndexScanDescData, skey: ScanKeyData, elemtype: Oid, orderproc: FmgrInfo, sortprocp: Arr<FmgrInfo>): void {
  const so: BTScanOpaqueData = scan.opaque;
  const rel: RelationData = scan.indexRelation;
  let cmp_proc: RegProcedure = 0;
  const opcintype: Oid = rel.rd_opcintype[skey.sk_attno - 1];
  // If scankey operator is not a cross-type comparison, we can use the
  // cached comparison function; otherwise gotta look it up in the catalogs
  if (elemtype === opcintype) {
    // Set same-type ORDER procs for caller
    assignAs(FmgrInfo, orderproc, index_getprocinfo(rel, skey.sk_attno, BTORDER_PROC));
    if (sortprocp) {
      sortprocp[0] = orderproc;
    }
    return;
  }
  // Look up the appropriate cross-type comparison function in the opfamily.
  //
  // Use the opclass input type as the left hand arg type, and the array
  // element type as the right hand arg type (since binary searches use an
  // index tuple's attribute value to search for a matching array element).
  //
  // Note: it's possible that this would fail, if the opfamily is
  // incomplete, but only in cases where it's quite likely that _bt_first
  // would fail in just the same way (had we not failed before it could).
  cmp_proc = get_opfamily_proc(rel.rd_opfamily[skey.sk_attno - 1], opcintype, elemtype, BTORDER_PROC);
  if (cmp_proc === 0) {
    throw elog(21, $c, 2690, '_bt_setup_array_cmp')("missing support function %d(%u,%u) for attribute %d of index \"%s\"", 1, opcintype, elemtype, skey.sk_attno, rel.rd_rel.relname.data);
  }
  // Set cross-type ORDER proc for caller
  fmgr_info_cxt(cmp_proc, orderproc, so.arrayContext);
  // Done if caller doesn't actually have an array they'll need to sort
  if (sortprocp === null) {
    return;
  }
  // Look up the appropriate same-type comparison function in the opfamily.
  //
  // Note: it's possible that this would fail, if the opfamily is
  // incomplete, but it seems quite unlikely that an opfamily would omit
  // non-cross-type comparison procs for any datatype that it supports at
  // all.
  cmp_proc = get_opfamily_proc(rel.rd_opfamily[skey.sk_attno - 1], elemtype, elemtype, BTORDER_PROC);
  if (cmp_proc === 0) {
    throw elog(21, $c, 2712, '_bt_setup_array_cmp')("missing support function %d(%u,%u) for attribute %d of index \"%s\"", 1, elemtype, elemtype, skey.sk_attno, rel.rd_rel.relname.data);
  }
  // Set same-type ORDER proc for caller
  fmgr_info_cxt(cmp_proc, sortprocp[0], so.arrayContext);
}

/**
 * _bt_sort_array_elements() -- sort and de-dup array elements
 *
 * The array elements are sorted in-place, and the new number of elements
 * after duplicate removal is returned.
 *
 * skey identifies the index column whose opfamily determines the comparison
 * semantics, and sortproc is a corresponding ORDER proc.  If reverse is true,
 * we sort in descending order.
 */
export function _bt_sort_array_elements(skey: ScanKeyData, sortproc: FmgrInfo, reverse: boolean, elems: Arr<Datum>, nelems: number): number {
  if (nelems <= 1) {
    return nelems; // no work to do
  }
  const cxt = new BTSortArrayContext();
  // Sort the array elements
  cxt.sortproc = sortproc;
  cxt.collation = skey.sk_collation;
  cxt.reverse = reverse;
  qsort_arg(elems, nelems, 8, _bt_compare_array_elements, cxt);
  // Now scan the sorted elements and remove duplicates
  return qunique_arg(elems, nelems, 8, _bt_compare_array_elements, cxt) | 0;
}

/**
 * _bt_merge_arrays() -- merge next array's elements into an original array
 *
 * Called when preprocessing encounters a pair of array equality scan keys,
 * both against the same index attribute (during initial array preprocessing).
 * Merging reorganizes caller's original array (the left hand arg) in-place,
 * without ever copying elements from one array into the other. (Mixing the
 * elements together like this would be wrong, since they don't necessarily
 * use the same underlying element type, despite all the other similarities.)
 *
 * Both arrays must have already been sorted and deduplicated by calling
 * _bt_sort_array_elements.  sortproc is the same-type ORDER proc that was
 * just used to sort and deduplicate caller's "next" array.  We'll usually be
 * able to reuse that order PROC to merge the arrays together now.  If not,
 * then we'll perform a separate ORDER proc lookup.
 *
 * If the opfamily doesn't supply a complete set of cross-type ORDER procs we
 * may not be able to determine which elements are contradictory.  If we have
 * the required ORDER proc then we return true (and validly set *nelems_orig),
 * guaranteeing that at least the next array can be considered redundant.  We
 * return false if the required comparisons cannot be made (caller must keep
 * both arrays when this happens).
 */
export function _bt_merge_arrays(scan: IndexScanDescData, skey: ScanKeyData, sortproc: FmgrInfo, reverse: boolean, origelemtype: Oid, nextelemtype: Oid, elems_orig: Arr<Datum>, nelems_orig: Arr<number>, elems_next: Arr<Datum>, nelems_next: number): boolean {
  const rel: RelationData = scan.indexRelation;
  const so: BTScanOpaqueData = scan.opaque;
  const nelems_orig_start: number = nelems_orig[0];
  let nelems_orig_merged: number = 0;
  let mergeproc: FmgrInfo = sortproc;
  if (origelemtype !== nextelemtype) {
    let cmp_proc: RegProcedure = 0;
    // Cross-array-element-type merging is required, so can't just reuse
    // sortproc when merging
    cmp_proc = get_opfamily_proc(rel.rd_opfamily[skey.sk_attno - 1], origelemtype, nextelemtype, BTORDER_PROC);
    if (cmp_proc === 0) {
      // Can't make the required comparisons
      return false;
    }
    const crosstypeproc = new FmgrInfo();
    // We have all we need to determine redundancy/contradictoriness
    mergeproc = crosstypeproc;
    fmgr_info_cxt(cmp_proc, mergeproc, so.arrayContext);
  }
  const cxt = new BTSortArrayContext();
  cxt.sortproc = mergeproc;
  cxt.collation = skey.sk_collation;
  cxt.reverse = reverse;
  {
    let i: number = 0;
    let j: number = 0;
    while (i < nelems_orig_start && j < nelems_next) {
      let oelem$: Arr<Datum> = elems_orig, oelem = i;
      let nelem$: Arr<Datum> = elems_next, nelem = j;
      const res: number = _bt_compare_array_elements(subArr(oelem$, oelem), subArr(nelem$, nelem), cxt);
      if (res === 0) {
        elems_orig[nelems_orig_merged++] = oelem$[oelem];
        i++;
        j++;
      } else if (res < 0) {
        i++;
      } else {
        // res > 0
        j++;
      }
    }
  }
  nelems_orig[0] = nelems_orig_merged;
  return true;
}

/** qsort_arg comparator for sorting array elements */
export function _bt_compare_array_elements(a: any, b: any, arg: any): number {
  const da: Datum = a[0];
  const db: Datum = b[0];
  const cxt: BTSortArrayContext = arg;
  let compare: number = 0;
  compare = DatumGetInt32(FunctionCall2Coll(cxt.sortproc, cxt.collation, da, db));
  if (cxt.reverse) {
    compare = compare < 0 ? 1 : -compare;
  }
  return compare;
}
