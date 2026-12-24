// hstore_subs.c
//   Subscripting support functions for hstore.
//
// This is a great deal simpler than array_subs.c, because the result of
// subscripting an hstore is just a text string (the value for the key).
// We do not need to support array slicing notation, nor multiple subscripts.
// Less obviously, because the subscript result is never a SQL container
// type, there will never be any nested-assignment scenarios, so we do not
// need a fetch_old function.  In turn, that means we can drop the
// check_subscripts function and just let the fetch and assign functions
// do everything.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   contrib/hstore/hstore_subs.c
import { list_make1_impl } from '../../backend/nodes/list.ts';
import { exprLocation, exprType } from '../../backend/nodes/nodeFuncs.ts';
import { coerce_to_target_type } from '../../backend/parser/parse_coerce.ts';
import { transformExpr } from '../../backend/parser/parse_expr.ts';
import { parser_errposition } from '../../backend/parser/parse_node.ts';
import { cstring_to_text_with_len } from '../../backend/utils/adt/varlena.ts';
import { errcode, errmsg } from '../../backend/utils/error/elog.ts';
import { pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { TEXTOID } from '../../include/catalog/pg_type_d.ts';
import { Pg_finfo_record } from '../../include/fmgr.ts';
import { T_List } from '../../include/nodes/nodes.ts';
import { list_length, list_make_ptr_cell, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { COERCE_IMPLICIT_CAST, COERCION_ASSIGNMENT } from '../../include/nodes/primnodes.ts';
import { SubscriptRoutines } from '../../include/nodes/subscripting.ts';
import { Datum, Mem, Ptr, memOf, memcmp, memcpy, memmove, offOf, or64, ptrTo, struct } from '../../runtime/c.ts';
import { DatumGetPointer, SET_VARSIZE, VARDATA_ANY, VARSIZE, VARSIZE_ANY_EXHDR } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { HEntry, HStore, Pairs } from './hstore.ts';
import { hstoreUpgrade } from './hstore_compat.ts';
import { hstoreCheckKeyLen, hstoreCheckValLen, hstorePairs } from './hstore_io.ts';
import { hstoreFindKey } from './hstore_op.ts';
import type { ExprEvalStep, SubscriptExecSteps, SubscriptingRefState } from '../../include/executor/execExpr.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { ExprContext, ExprState } from '../../include/nodes/execnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { A_Indices } from '../../include/nodes/parsenodes.ts';
import type { List } from '../../include/nodes/pg_list.ts';
import type { SubscriptingRef } from '../../include/nodes/primnodes.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';

/** For error reports. */
const $c = 'hstore_subs.c';

/**
 * Finish parse analysis of a SubscriptingRef expression for hstore.
 *
 * Verify there's just one subscript, coerce it to text,
 * and set the result type of the SubscriptingRef node.
 */
export function hstore_subscript_transform(sbsref: SubscriptingRef, indirection: List, pstate: ParseState, isSlice: boolean, isAssignment: boolean): void {
  let ai: A_Indices = null;
  let subexpr: Node = null;
  // We support only single-subscript, non-slice cases
  if (isSlice || list_length(indirection) !== 1) {
    throw ereport(21, $c, 54, 'hstore_subscript_transform')(errcode(1088), errmsg("hstore allows only one subscript"), parser_errposition(pstate, exprLocation(indirection as any as Node)));
  }
  // Transform the subscript expression to type text
  ai = list_nth_cell(indirection, 0).ptr_value;
  subexpr = transformExpr(pstate, ai.uidx, pstate.p_expr_kind);
  // If it's not text already, try to coerce
  subexpr = coerce_to_target_type(pstate, subexpr, exprType(subexpr), TEXTOID, -1, COERCION_ASSIGNMENT, COERCE_IMPLICIT_CAST, -1);
  if (subexpr === null) {
    throw ereport(21, $c, 73, 'hstore_subscript_transform')(errcode(67141764), errmsg("hstore subscript must have type text"), parser_errposition(pstate, exprLocation(ai.uidx)));
  }
  // ... and store the transformed subscript into the SubscriptingRef node
  sbsref.refupperindexpr = list_make1_impl(T_List, list_make_ptr_cell(subexpr));
  sbsref.reflowerindexpr = null;
  // Determine the result type of the subscripting operation; always text
  sbsref.refrestype = TEXTOID;
  sbsref.reftypmod = -1;
}

/**
 * Evaluate SubscriptingRef fetch for hstore.
 *
 * Source container is in step's result variable (it's known not NULL, since
 * we set fetch_strict to true), and the subscript expression is in the
 * upperindex[] array.
 */
export function hstore_subscript_fetch(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  const sbsrefstate: SubscriptingRefState = op.d.sbsref.state;
  let hs: HStore = null;
  let key: Ptr = null;
  let entries: HEntry = null;
  let idx: number = 0;
  let out: Ptr = null;
  // Should not get here if source hstore is null
  // Check for null subscript
  if (sbsrefstate.upperindexnull[0]) {
    op.resnull[0] = true;
    return;
  }
  // OK, fetch/detoast the hstore and subscript
  hs = hstoreUpgrade(op.resvalue[0]);
  key = pg_detoast_datum_packed(DatumGetPointer(sbsrefstate.upperindex[0]));
  // The rest is basically the same as hstore_fetchval()
  entries = HEntry.of(HStore.at(hs, 1));
  idx = hstoreFindKey(hs, null, VARDATA_ANY(key), VARSIZE_ANY_EXHDR(key) | 0);
  if (idx < 0 || (HEntry.at(entries, 2 * idx + 1).entry & 0x40000000) !== 0) {
    op.resnull[0] = true;
    return;
  }
  out = cstring_to_text_with_len(HEntry.at(HEntry.of(HStore.at(hs, 1)), Math.imul(hs.size_ & 0xfffffff, 2) >>> 0).$add((HEntry.at(entries, 2 * idx + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(entries, 2 * idx + 1), -1).entry & 0x3fffffff), ((HEntry.at(entries, 2 * idx + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(entries, 2 * idx + 1).entry & 0x3fffffff : ((HEntry.at(entries, 2 * idx + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(entries, 2 * idx + 1), -1).entry & 0x3fffffff)) >>> 0) | 0);
  op.resvalue[0] = out ?? 0;
}

/**
 * Evaluate SubscriptingRef assignment for hstore.
 *
 * Input container (possibly null) is in result area, replacement value is in
 * SubscriptingRefState's replacevalue/replacenull.
 */
export function hstore_subscript_assign(state_: ExprState, op: ExprEvalStep, econtext: ExprContext): void {
  let $tmp: Ptr;
  const sbsrefstate: SubscriptingRefState = op.d.sbsref.state;
  let key: Ptr = null;
  let out: HStore = null;
  // Check for null subscript
  if (sbsrefstate.upperindexnull[0]) {
    throw ereport(21, $c, 155, 'hstore_subscript_assign')(errcode(67108994), errmsg("hstore subscript in assignment must not be null"));
  }
  // OK, fetch/detoast the subscript
  key = pg_detoast_datum_packed(DatumGetPointer(sbsrefstate.upperindex[0]));
  const p = new Pairs();
  // Create a Pairs entry for subscript + replacement value
  p.needfree = false;
  p.key = VARDATA_ANY(key);
  p.keylen = hstoreCheckKeyLen(VARSIZE_ANY_EXHDR(key));
  if (sbsrefstate.replacenull) {
    p.vallen = 0;
    p.isnull = true;
  } else {
    const val: Ptr = pg_detoast_datum_packed(DatumGetPointer(sbsrefstate.replacevalue));
    p.val = VARDATA_ANY(val);
    p.vallen = hstoreCheckValLen(VARSIZE_ANY_EXHDR(val));
    p.isnull = false;
  }
  if (op.resnull[0]) {
    // Just build a one-element hstore (cf. hstore_from_text)
    out = hstorePairs(p, 1, p.keylen + p.vallen | 0);
  } else {
    // Otherwise, merge the new key into the hstore.  Based on
    // hstore_concat.
    const hs: HStore = hstoreUpgrade(op.resvalue[0]);
    const s1count: number = hs.size_ & 0xfffffff | 0;
    let outcount: number = 0;
    let vsize: number = 0;
    let ps1: Ptr = null;
    let bufd: Ptr = null;
    let pd$: Mem = null, pd = 0;
    let es1: HEntry = null;
    let ed: HEntry = null;
    let s1idx: number = 0;
    let s2idx: number = 0;
    // Allocate result without considering possibility of duplicate
    vsize = (s1count + 1) * 2 * HEntry.$size + HStore.$size + (VARSIZE(hs) + p.keylen + p.vallen) | 0;
    out = HStore.palloc(vsize);
    SET_VARSIZE(out, vsize);
    out.size_ = (s1count + 1 >>> 0 | 0x80000000) >>> 0;
    ps1 = HEntry.at(HEntry.of(HStore.at(hs, 1)), Math.imul(hs.size_ & 0xfffffff, 2) >>> 0);
    bufd = (pd$ = memOf($tmp = HEntry.at(HEntry.of(HStore.at(out, 1)), Math.imul(out.size_ & 0xfffffff, 2) >>> 0)), pd = offOf($tmp), $tmp);
    es1 = HEntry.of(HStore.at(hs, 1));
    ed = HEntry.of(HStore.at(out, 1));
    for (s1idx = s2idx = 0; s1idx < s1count || s2idx < 1; ++outcount) {
      let difference: number = 0;
      if (s1idx >= s1count) {
        difference = 1;
      } else if (s2idx >= 1) {
        difference = -1;
      } else {
        const s1keylen: number = ((HEntry.at(es1, 2 * s1idx).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es1, 2 * s1idx).entry & 0x3fffffff : ((HEntry.at(es1, 2 * s1idx).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es1, 2 * s1idx), -1).entry & 0x3fffffff)) >>> 0) | 0;
        const s2keylen: number = p.keylen | 0;
        if (s1keylen === s2keylen) {
          difference = memcmp(ps1.$add((HEntry.at(es1, 2 * s1idx).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(es1, 2 * s1idx), -1).entry & 0x3fffffff), p.key, s1keylen);
        } else {
          difference = s1keylen > s2keylen ? 1 : -1;
        }
      }
      if (difference >= 0) {
        memcpy(ptrTo(pd$, pd), p.key, p.keylen);
        pd += p.keylen;
        (ed = HEntry.at(ed, 1), HEntry.at(ed, -1)).entry = (pd - bufd.$o & 0x3fffffff) >>> 0;
        if (p.isnull) {
          (ed = HEntry.at(ed, 1), HEntry.at(ed, -1)).entry = or64(pd - bufd.$o & 0x3fffffff, 0x40000000) >>> 0;
        } else {
          memcpy(ptrTo(pd$, pd), p.val, p.vallen);
          pd += p.vallen;
          (ed = HEntry.at(ed, 1), HEntry.at(ed, -1)).entry = (pd - bufd.$o & 0x3fffffff) >>> 0;
        }
        ++s2idx;
        if (difference === 0) {
          ++s1idx;
        }
      } else {
        memcpy(ptrTo(pd$, pd), ps1.$add((HEntry.at(es1, 2 * s1idx).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(es1, 2 * s1idx), -1).entry & 0x3fffffff), (((HEntry.at(es1, 2 * s1idx).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es1, 2 * s1idx).entry & 0x3fffffff : ((HEntry.at(es1, 2 * s1idx).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es1, 2 * s1idx), -1).entry & 0x3fffffff)) >>> 0) + ((HEntry.at(es1, 2 * s1idx + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es1, 2 * s1idx + 1).entry & 0x3fffffff : ((HEntry.at(es1, 2 * s1idx + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es1, 2 * s1idx + 1), -1).entry & 0x3fffffff)) >>> 0)) >>> 0);
        pd += (((HEntry.at(es1, 2 * s1idx).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es1, 2 * s1idx).entry & 0x3fffffff : ((HEntry.at(es1, 2 * s1idx).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es1, 2 * s1idx), -1).entry & 0x3fffffff)) >>> 0) + ((HEntry.at(es1, 2 * s1idx + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es1, 2 * s1idx + 1).entry & 0x3fffffff : ((HEntry.at(es1, 2 * s1idx + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es1, 2 * s1idx + 1), -1).entry & 0x3fffffff)) >>> 0)) >>> 0;
        (ed = HEntry.at(ed, 1), HEntry.at(ed, -1)).entry = (pd - bufd.$o - ((HEntry.at(es1, 2 * s1idx + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(es1, 2 * s1idx + 1).entry & 0x3fffffff : ((HEntry.at(es1, 2 * s1idx + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(es1, 2 * s1idx + 1), -1).entry & 0x3fffffff)) >>> 0) & 0x3fffffff) >>> 0;
        (ed = HEntry.at(ed, 1), HEntry.at(ed, -1)).entry = or64(pd - bufd.$o & 0x3fffffff, (HEntry.at(es1, 2 * s1idx + 1).entry & 0x40000000) !== 0 ? 0x40000000 : 0) >>> 0;
        ++s1idx;
      }
    }
    {
      const _buflen: number = pd - bufd.$o | 0;
      if (outcount) {
        HEntry.of(HStore.at(out, 1)).entry = (HEntry.of(HStore.at(out, 1)).entry | 0x80000000) >>> 0;
      }
      if (outcount >>> 0 !== (out.size_ & 0xfffffff)) {
        out.size_ = (outcount >>> 0 | 0x80000000) >>> 0;
        memmove(HEntry.at(HEntry.of(HStore.at(out, 1)), Math.imul(out.size_ & 0xfffffff, 2) >>> 0), bufd, _buflen);
      }
      SET_VARSIZE(out, outcount * 2 * HEntry.$size + HStore.$size + _buflen);
    }
  }
  op.resvalue[0] = out ?? 0;
  op.resnull[0] = false;
}

/** Set up execution state for an hstore subscript operation. */
export function hstore_exec_setup(sbsref: SubscriptingRef, sbsrefstate: SubscriptingRefState, methods: SubscriptExecSteps): void {
  // Assert we are dealing with one subscript
  // We can't check upperprovided[0] here, but it must be true
  // Pass back pointers to appropriate step execution functions
  methods.sbs_check_subscripts = null;
  methods.sbs_fetch = hstore_subscript_fetch;
  methods.sbs_assign = hstore_subscript_assign;
  methods.sbs_fetch_old = null;
}

/**
 * hstore_subscript_handler
 *   Subscripting handler for hstore.
 */
let pg_finfo_hstore_subscript_handler$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_hstore_subscript_handler(): Pg_finfo_record {
  return pg_finfo_hstore_subscript_handler$my_finfo;
}

let hstore_subscript_handler$sbsroutines: SubscriptRoutines = struct(SubscriptRoutines, { transform: hstore_subscript_transform, exec_setup: hstore_exec_setup, fetch_strict: true, fetch_leakproof: true, store_leakproof: false });

export function hstore_subscript_handler(fcinfo: FunctionCallInfoBaseData): Datum {
  // fetch returns NULL for NULL inputs
  // fetch returns NULL for bad subscript
  // ... but assignment throws error
  return hstore_subscript_handler$sbsroutines ?? 0;
}
