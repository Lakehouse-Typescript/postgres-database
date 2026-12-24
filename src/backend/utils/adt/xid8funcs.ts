// xid8funcs.c
//
// Export internal transaction IDs to user level.
//
// Note that only top-level transaction IDs are exposed to user sessions.
// This is important because xid8s frequently persist beyond the global
// xmin horizon, or may even be shipped to other machines, so we cannot
// rely on being able to correlate subtransaction IDs with their parents
// via functions such as SubTransGetTopmostTransaction().
//
// These functions are used to support the txid_XXX functions and the newer
// pg_current_xact_id, pg_current_snapshot and related fmgr functions, since
// the only difference between them is whether they expose xid8 or int8 values
// to users.  The txid_XXX variants should eventually be dropped.
//
//
// Copyright (c) 2003-2026, PostgreSQL Global Development Group
// Author: Jan Wieck, Afilias USA INC.
// 64-bit txids: Marko Kreen, Skype Technologies
//
// src/backend/utils/adt/xid8funcs.c
import { TransactionIdDidCommit } from '../../access/transam/transam.ts';
import { ReadNextFullTransactionId, TransamVariables } from '../../access/transam/varsup.ts';
import { GetTopFullTransactionId, GetTopFullTransactionIdIfAny } from '../../access/transam/xact.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgint, pq_getmsgint64 } from '../../libpq/pqformat.ts';
import { TransactionIdIsInProgress } from '../../storage/ipc/procarray.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { PreventCommandDuringRecovery } from '../../tcop/utility.ts';
import { cstring_to_text } from './varlena.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { pg_detoast_datum } from '../fmgr/fmgr.ts';
import { end_MultiFuncCall, init_MultiFuncCall, per_MultiFuncCall } from '../fmgr/funcapi.ts';
import { GetActiveSnapshot } from '../time/snapmgr.ts';
import { appendBinaryStringInfo, appendStringInfo, appendStringInfoChar, initStringInfo, makeStringInfo } from '../../../common/stringinfo.ts';
import { FullTransactionId } from '../../../include/access/transam.ts';
import { FullTransactionIdFromAllowableAt, FullTransactionIdFromEpochAndXid, FullTransactionIdFromU64 } from '../../../include/access/transam.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendint32, pq_sendint64 } from '../../../include/libpq/pqformat.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../../include/nodes/execnodes.ts';
import { LWLockPadded, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { DatumGetFullTransactionId, FullTransactionIdGetDatum } from '../../../include/utils/xid8.inline.ts';
import { $, Arr, Datum, Mem, Ptr, View, allocator, asView, memOf, memcpy, offOf, ptrTo, reserve, reserved, setArr, setPlain } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetCString, DatumGetPointer, SET_VARSIZE, VARSIZE } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { bsearch, strtoul, strtoull } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_qsort, qunique } from '../../../runtime/sort.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { FuncCallContext } from '../../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { SnapshotData } from '../../../include/utils/snapshot.ts';

export const USE_BSEARCH_IF_NXIP_GREATER = 30;
export const PG_SNAPSHOT_MAX_NXIP = 134217724;

/** Snapshot containing FullTransactionIds. */
export class pg_snapshot extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get __varsz(): number { return this.$m.getI32(this.$o); }
  set __varsz(v: number) { this.$m.setI32(this.$o, v); }
  /** number of fxids in xip array */
  get nxip(): number { return this.$m.getU32(this.$o + 4); }
  set nxip(v: number) { this.$m.setU32(this.$o + 4, v); }
  get xmin(): FullTransactionId { return new FullTransactionId(this.$m, this.$o + 8); }
  set xmin(v: FullTransactionId) { this.xmin.$set(v); }
  get xmax(): FullTransactionId { return new FullTransactionId(this.$m, this.$o + 16); }
  set xmax(v: FullTransactionId) { this.xmax.$set(v); }
  get xip(): FullTransactionId { return new FullTransactionId(this.$m, this.$o + 24); }
  set xip(v: FullTransactionId) { setArr(this.xip, v, -1); }
  static of(p: any): pg_snapshot { return p === null || p.constructor === pg_snapshot ? p : p.$m !== undefined ? new pg_snapshot(p.$m, p.$o) : asView(pg_snapshot, p); }
  static at(p: Ptr, i: number): pg_snapshot { return new pg_snapshot(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): pg_snapshot { return new pg_snapshot(p.$m, p.$o + n); }
  static alloc(n: number = 24): pg_snapshot { const o = reserve(n); return new pg_snapshot(reserved, o); }
  static palloc(n: number = 24): pg_snapshot { const o = allocator.take(allocator.current(), n); return new pg_snapshot(reserved, o); }
  static $size = 24;
}

/** For error reports. */
const $c = 'xid8funcs.c';

// If defined, use bsearch() function for searching for xid8s in snapshots
// that have more than the specified number of values.

// Snapshot containing FullTransactionIds.

// 4-byte length hdr, should not be touched directly.
//
// Explicit embedding is ok as we want always correct alignment anyway.

// number of fxids in xip array

// in-progress fxids, xmin <= xip[i] < xmax:

// Compile-time limits on the procarray (MAX_BACKENDS processes plus
// MAX_BACKENDS prepared transactions) guarantee nxip won't be too large.

/**
 * Helper to get a TransactionId from a 64-bit xid with wraparound detection.
 *
 * It is an ERROR if the xid is in the future.  Otherwise, returns true if
 * the transaction is still new enough that we can determine whether it
 * committed and false otherwise.  If *extracted_xid is not NULL, it is set
 * to the low 32 bits of the transaction ID (i.e. the actual XID, without the
 * epoch).
 *
 * The caller must hold XactTruncationLock since it's dealing with arbitrary
 * XIDs, and must continue to hold it until it's done with any clog lookups
 * relating to those XIDs.
 */
export function TransactionIdInRecentPast(fxid: FullTransactionId, extracted_xid: Arr<TransactionId>): boolean {
  const xid: TransactionId = Number(BigInt.asUintN(32, fxid.value));
  let oldest_clog_xid: TransactionId = 0;
  let now_fullxid = FullTransactionId.alloc();
  setPlain(now_fullxid, ReadNextFullTransactionId(), 8);
  if (extracted_xid !== null) {
    extracted_xid[0] = xid;
  }
  if (xid === 0) {
    return false;
  }
  // For non-normal transaction IDs, we can ignore the epoch.
  if (!(xid >= 3)) {
    return true;
  }
  // If the transaction ID is in the future, throw an error.
  if (!(fxid.value < now_fullxid.value)) {
    throw ereport(21, $c, 119, 'TransactionIdInRecentPast')(errcode(50856066), errmsg("transaction ID %lu is in the future", fxid.value));
  }
  // TransamVariables->oldestClogXid is protected by XactTruncationLock, but
  // we don't acquire that lock here.  Instead, we require the caller to
  // acquire it, because the caller is presumably going to look up the
  // returned XID.  If we took and released the lock within this function, a
  // CLOG truncation could occur before the caller finished with the XID.
  // If fxid is not older than TransamVariables->oldestClogXid, the relevant
  // CLOG entry is guaranteed to still exist.
  //
  // TransamVariables->oldestXid governs allowable XIDs.  Usually,
  // oldestClogXid==oldestXid.  It's also possible for oldestClogXid to
  // follow oldestXid, in which case oldestXid might advance after our
  // ReadNextFullTransactionId() call.  If oldestXid has advanced, that
  // advancement reinstated the usual oldestClogXid==oldestXid.  Whether or
  // not that happened, oldestClogXid is allowable relative to now_fullxid.
  oldest_clog_xid = TransamVariables.oldestClogXid;
  let oldest_clog_fxid = FullTransactionId.alloc();
  setPlain(oldest_clog_fxid, FullTransactionIdFromAllowableAt(setPlain(FullTransactionId.alloc(), now_fullxid, 8), oldest_clog_xid), 8);
  return !(fxid.value < oldest_clog_fxid.value);
}

/** txid comparator for qsort/bsearch */
export function cmp_fxid(aa: any, bb: any): number {
  const a = setPlain(FullTransactionId.alloc(), FullTransactionId.of(aa), 8);
  const b = setPlain(FullTransactionId.alloc(), FullTransactionId.of(bb), 8);
  if (a.value < b.value) {
    return -1;
  }
  if (b.value < a.value) {
    return 1;
  }
  return 0;
}

/**
 * Sort a snapshot's txids, so we can use bsearch() later.  Also remove
 * any duplicates.
 *
 * For consistency of on-disk representation, we always sort even if bsearch
 * will not be used.
 */
export function sort_snapshot(snap: pg_snapshot): void {
  if (snap.nxip > 1) {
    pg_qsort(snap.xip, snap.nxip, FullTransactionId.$size, cmp_fxid);
    snap.nxip = qunique(snap.xip, snap.nxip, FullTransactionId.$size, cmp_fxid) >>> 0;
  }
}

/** check fxid visibility. */
export function is_visible_fxid(value: FullTransactionId, snap: pg_snapshot): boolean {
  if (value.value < snap.$m.getU64(snap.$o + 8 /* xmin.value */)) {
    return true;
  } else if (!(value.value < snap.$m.getU64(snap.$o + 16 /* xmax.value */))) {
    return false;
  } else if (snap.nxip > USE_BSEARCH_IF_NXIP_GREATER) {
    let res: any = null;
    res = bsearch(value, snap.xip, snap.nxip, FullTransactionId.$size, cmp_fxid);
    // if found, transaction is still in progress
    return res ? false : true;
  } else {
    let i: number = 0;
    for (i = 0; i < snap.nxip; i++) {
      if (value.value === FullTransactionId.at(snap.xip, i).value) {
        return false;
      }
    }
    return true;
  }
}

/** helper functions to use StringInfo for pg_snapshot creation. */
export function buf_init(xmin: FullTransactionId, xmax: FullTransactionId): StringInfoData {
  let buf: StringInfoData = null;
  const snap = pg_snapshot.alloc();
  setPlain(snap.xmin, xmin, 8);
  setPlain(snap.xmax, xmax, 8);
  snap.nxip = 0;
  buf = makeStringInfo();
  appendBinaryStringInfo(buf, snap, 24);
  return buf;
}

export function buf_add_txid(buf: StringInfoData, fxid: FullTransactionId): void {
  const snap: pg_snapshot = pg_snapshot.of(buf.data);
  // do this before possible realloc
  snap.nxip = (snap.nxip + 1) >>> 0;
  appendBinaryStringInfo(buf, fxid, FullTransactionId.$size);
}

export function buf_finalize(buf: StringInfoData): pg_snapshot {
  const snap: pg_snapshot = pg_snapshot.of(buf.data);
  SET_VARSIZE(snap, buf.len);
  // buf is not needed anymore
  buf.data = null;
  pfree(buf);
  return snap;
}

/** parse snapshot from cstring */
export function parse_snapshot(str_in: Ptr, escontext: Node): pg_snapshot {
  let $tmp: Ptr;
  let str$ = memOf(str_in), str = offOf(str_in);
  let xmin: FullTransactionId;
  let xmax: FullTransactionId;
  let last_val: FullTransactionId;
  let val: FullTransactionId;
  let str_start: Ptr = null;
  let endp = [null] as Arr<Ptr>;
  let buf: StringInfoData = null;
  bad_format: {
    xmin = FullTransactionId.alloc();
    xmax = FullTransactionId.alloc();
    last_val = FullTransactionIdFromEpochAndXid(0, 0);
    val = FullTransactionId.alloc();
    str_start = ptrTo(str$, str);
    setPlain(xmin, FullTransactionIdFromU64(strtoull(ptrTo(str$, str), endp, 10)), 8);
    if (endp[0].$i8(0) !== 58 /* ':' */) {
      break bad_format;
    }
    str$ = memOf($tmp = endp[0].$add(1)), str = offOf($tmp);
    setPlain(xmax, FullTransactionIdFromU64(strtoull(ptrTo(str$, str), endp, 10)), 8);
    if (endp[0].$i8(0) !== 58 /* ':' */) {
      break bad_format;
    }
    str$ = memOf($tmp = endp[0].$add(1)), str = offOf($tmp);
    // it should look sane
    if (!(Number(BigInt.asUintN(32, xmin.value)) !== 0) || !(Number(BigInt.asUintN(32, xmax.value)) !== 0) || xmax.value < xmin.value) {
      break bad_format;
    }
    // allocate buffer
    buf = buf_init(setPlain(FullTransactionId.alloc(), xmin, 8), setPlain(FullTransactionId.alloc(), xmax, 8));
    // loop over values
    while (str$.i8[str] !== 0 /* \x0 */) {
      // read next value
      setPlain(val, FullTransactionIdFromU64(strtoull(ptrTo(str$, str), endp, 10)), 8);
      str$ = memOf($tmp = endp[0]), str = offOf($tmp);
      // require the input to be in order
      if (val.value < xmin.value || val.value >= xmax.value || val.value < last_val.value) {
        break bad_format;
      }
      // skip duplicates
      if (val.value !== last_val.value) {
        buf_add_txid(buf, setPlain(FullTransactionId.alloc(), val, 8));
      }
      setPlain(last_val, val, 8);
      if (str$.i8[str] === 44 /* ',' */) {
        str++;
      } else if (str$.i8[str] !== 0 /* \x0 */) {
        break bad_format;
      }
    }
    return buf_finalize(buf);
  }
  errsave(escontext, $c, 322, 'parse_snapshot')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "pg_snapshot", str_start));
  return null;
}

/**
 * pg_current_xact_id() returns xid8
 *
 * Return the current toplevel full transaction ID.
 * If the current transaction does not have one, one is assigned.
 */
export function pg_current_xact_id(fcinfo: FunctionCallInfoBaseData): Datum {
  // Must prevent during recovery because if an xid is not assigned we try
  // to assign one, which would fail. Programs already rely on this function
  // to always return a valid current xid, so we should not change this to
  // return NULL or similar invalid xid.
  PreventCommandDuringRecovery($("pg_current_xact_id()"));
  return FullTransactionIdGetDatum(GetTopFullTransactionId());
}

/**
 * Same as pg_current_xact_id() but doesn't assign a new xid if there
 * isn't one yet.
 */
export function pg_current_xact_id_if_assigned(fcinfo: FunctionCallInfoBaseData): Datum {
  const topfxid = GetTopFullTransactionIdIfAny();
  if (!(Number(BigInt.asUintN(32, topfxid.value)) !== 0)) {
    fcinfo.isnull = true;
    return 0;
  }
  return FullTransactionIdGetDatum(setPlain(FullTransactionId.alloc(), topfxid, 8));
}

/**
 * pg_current_snapshot() returns pg_snapshot
 *
 *   Return current snapshot
 *
 * Note that only top-transaction XIDs are included in the snapshot.
 */
export function pg_current_snapshot(fcinfo: FunctionCallInfoBaseData): Datum {
  let snap: pg_snapshot = null;
  let nxip: number = 0;
  let i: number = 0;
  let cur: SnapshotData = null;
  const next_fxid = ReadNextFullTransactionId();
  cur = GetActiveSnapshot();
  if (cur === null) {
    throw elog(21, $c, 381, 'pg_current_snapshot')("no active snapshot set");
  }
  // allocate
  nxip = cur.xcnt;
  snap = pg_snapshot.palloc(24 /* xip */ + FullTransactionId.$size * nxip);
  // Fill.  This is the current backend's active snapshot, so MyProc->xmin
  // is <= all these XIDs.  As long as that remains so, oldestXid can't
  // advance past any of these XIDs.  Hence, these XIDs remain allowable
  // relative to next_fxid.
  setPlain(snap.xmin, FullTransactionIdFromAllowableAt(setPlain(FullTransactionId.alloc(), next_fxid, 8), cur.xmin), 8);
  setPlain(snap.xmax, FullTransactionIdFromAllowableAt(setPlain(FullTransactionId.alloc(), next_fxid, 8), cur.xmax), 8);
  snap.nxip = nxip;
  for (i = 0; i < nxip; i++) {
    setPlain(FullTransactionId.at(snap.xip, i), FullTransactionIdFromAllowableAt(setPlain(FullTransactionId.alloc(), next_fxid, 8), cur.xip[i]), 8);
  }
  // We want them guaranteed to be in ascending order.  This also removes
  // any duplicate xids.  Normally, an XID can only be assigned to one
  // backend, but when preparing a transaction for two-phase commit, there
  // is a transient state when both the original backend and the dummy
  // PGPROC entry reserved for the prepared transaction hold the same XID.
  sort_snapshot(snap);
  // set size after sorting, because it may have removed duplicate xips
  SET_VARSIZE(snap, 24 /* xip */ + FullTransactionId.$size * snap.nxip);
  return snap ?? 0;
}

/**
 * pg_snapshot_in(cstring) returns pg_snapshot
 *
 *   input function for type pg_snapshot
 */
export function pg_snapshot_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  let snap: pg_snapshot = null;
  snap = parse_snapshot(str, fcinfo.context);
  return snap ?? 0;
}

/**
 * pg_snapshot_out(pg_snapshot) returns cstring
 *
 *   output function for type pg_snapshot
 */
export function pg_snapshot_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const snap: pg_snapshot = pg_snapshot.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let i: number = 0;
  const str = new StringInfoData();
  initStringInfo(str);
  appendStringInfo(str, "%lu:", snap.$m.getU64(snap.$o + 8 /* xmin.value */));
  appendStringInfo(str, "%lu:", snap.$m.getU64(snap.$o + 16 /* xmax.value */));
  for (i = 0; i < snap.nxip; i++) {
    if (i > 0) {
      appendStringInfoChar(str, 44 /* ',' */);
    }
    appendStringInfo(str, "%lu", FullTransactionId.at(snap.xip, i).value);
  }
  return CStringGetDatum(str.data);
}

/**
 * pg_snapshot_recv(internal) returns pg_snapshot
 *
 *   binary input function for type pg_snapshot
 *
 *   format: int4 nxip, int8 xmin, int8 xmax, int8 xip
 */
export function pg_snapshot_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  let buf: StringInfoData = null;
  let snap: pg_snapshot = null;
  let last: FullTransactionId;
  let nxip: number = 0;
  let i: number = 0;
  let xmin: FullTransactionId;
  let xmax: FullTransactionId;
  bad_format: {
    buf = DatumGetPointer(fcinfo.args[0].value);
    last = FullTransactionIdFromEpochAndXid(0, 0);
    xmin = FullTransactionId.alloc();
    xmax = FullTransactionId.alloc();
    // load and validate nxip
    nxip = pq_getmsgint(buf, 4) | 0;
    if (nxip < 0 || nxip > PG_SNAPSHOT_MAX_NXIP) {
      break bad_format;
    }
    setPlain(xmin, FullTransactionIdFromU64(BigInt.asUintN(64, pq_getmsgint64(buf))), 8);
    setPlain(xmax, FullTransactionIdFromU64(BigInt.asUintN(64, pq_getmsgint64(buf))), 8);
    if (!(Number(BigInt.asUintN(32, xmin.value)) !== 0) || !(Number(BigInt.asUintN(32, xmax.value)) !== 0) || xmax.value < xmin.value) {
      break bad_format;
    }
    snap = pg_snapshot.palloc(24 /* xip */ + FullTransactionId.$size * nxip);
    setPlain(snap.xmin, xmin, 8);
    setPlain(snap.xmax, xmax, 8);
    for (i = 0; i < nxip; i++) {
      const cur = FullTransactionIdFromU64(BigInt.asUintN(64, pq_getmsgint64(buf)));
      if (cur.value < last.value || cur.value < xmin.value || xmax.value < cur.value) {
        break bad_format;
      }
      // skip duplicate xips
      if (cur.value === last.value) {
        i--;
        nxip--;
        continue;
      }
      setPlain(FullTransactionId.at(snap.xip, i), cur, 8);
      setPlain(last, cur, 8);
    }
    snap.nxip = nxip >>> 0;
    SET_VARSIZE(snap, 24 /* xip */ + FullTransactionId.$size * nxip);
    return snap ?? 0;
  }
  throw ereport(21, $c, 521, 'pg_snapshot_recv')(errcode(50462850), errmsg("invalid external pg_snapshot data"));
  return 0; // keep compiler quiet
}

/**
 * pg_snapshot_send(pg_snapshot) returns bytea
 *
 *   binary output function for type pg_snapshot
 *
 *   format: int4 nxip, u64 xmin, u64 xmax, u64 xip...
 */
export function pg_snapshot_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const snap: pg_snapshot = pg_snapshot.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let i: number = 0;
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint32(buf, snap.nxip);
  pq_sendint64(buf, BigInt.asUintN(64, BigInt.asIntN(64, snap.$m.getU64(snap.$o + 8 /* xmin.value */))));
  pq_sendint64(buf, BigInt.asUintN(64, BigInt.asIntN(64, snap.$m.getU64(snap.$o + 16 /* xmax.value */))));
  for (i = 0; i < snap.nxip; i++) {
    pq_sendint64(buf, BigInt.asUintN(64, BigInt.asIntN(64, FullTransactionId.at(snap.xip, i).value)));
  }
  return pq_endtypsend(buf) ?? 0;
}

/**
 * pg_visible_in_snapshot(xid8, pg_snapshot) returns bool
 *
 *   is txid visible in snapshot ?
 */
export function pg_visible_in_snapshot(fcinfo: FunctionCallInfoBaseData): Datum {
  const value = DatumGetFullTransactionId(fcinfo.args[0].value);
  const snap: pg_snapshot = pg_snapshot.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  return BoolGetDatum(is_visible_fxid(setPlain(FullTransactionId.alloc(), value, 8), snap));
}

/**
 * pg_snapshot_xmin(pg_snapshot) returns xid8
 *
 *   return snapshot's xmin
 */
export function pg_snapshot_xmin(fcinfo: FunctionCallInfoBaseData): Datum {
  const snap: pg_snapshot = pg_snapshot.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  return FullTransactionIdGetDatum(setPlain(FullTransactionId.alloc(), snap.xmin, 8));
}

/**
 * pg_snapshot_xmax(pg_snapshot) returns xid8
 *
 *   return snapshot's xmax
 */
export function pg_snapshot_xmax(fcinfo: FunctionCallInfoBaseData): Datum {
  const snap: pg_snapshot = pg_snapshot.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  return FullTransactionIdGetDatum(setPlain(FullTransactionId.alloc(), snap.xmax, 8));
}

/**
 * pg_snapshot_xip(pg_snapshot) returns setof xid8
 *
 *   return in-progress xid8s in snapshot.
 */
export function pg_snapshot_xip(fcinfo: FunctionCallInfoBaseData): Datum {
  let fctx: FuncCallContext = null;
  let snap: pg_snapshot = null;
  // on first call initialize fctx and get copy of snapshot
  if (fcinfo.flinfo.fn_extra === null) {
    const arg: pg_snapshot = pg_snapshot.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
    fctx = init_MultiFuncCall(fcinfo);
    // make a copy of user snapshot
    snap = pg_snapshot.allocIn(fctx.multi_call_memory_ctx, VARSIZE(arg));
    memcpy(snap, arg, VARSIZE(arg));
    fctx.user_fctx = snap;
  }
  // return values one-by-one
  fctx = per_MultiFuncCall(fcinfo);
  snap = pg_snapshot.of(fctx.user_fctx);
  if (fctx.call_cntr < BigInt(snap.nxip)) {
    let value = FullTransactionId.alloc();
    setPlain(value, FullTransactionId.at(snap.xip, Number(fctx.call_cntr)), 8);
    {
      let rsi: ReturnSetInfo = null;
      fctx.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return FullTransactionIdGetDatum(setPlain(FullTransactionId.alloc(), value, 8));
    }
  } else {
    {
      let rsi: ReturnSetInfo = null;
      end_MultiFuncCall(fcinfo, fctx);
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprEndResult;
      fcinfo.isnull = true;
      return 0;
    }
  }
}

/**
 * Report the status of a recent transaction ID, or null for wrapped,
 * truncated away or otherwise too old XIDs.
 *
 * The passed epoch-qualified xid is treated as a normal xid, not a
 * multixact id.
 *
 * If it points to a committed subxact the result is the subxact status even
 * though the parent xact may still be in progress or may have aborted.
 */
export function pg_xact_status(fcinfo: FunctionCallInfoBaseData): Datum {
  let status: Ptr = null;
  const fxid = DatumGetFullTransactionId(fcinfo.args[0].value);
  const xid = [0];
  // We must protect against concurrent truncation of clog entries to avoid
  // an I/O error on SLRU lookup.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 44).lock, LW_SHARED);
  if (TransactionIdInRecentPast(setPlain(FullTransactionId.alloc(), fxid, 8), xid)) {
    // Like when doing visibility checks on a row, check whether the
    // transaction is still in progress before looking into the CLOG.
    // Otherwise we would incorrectly return "committed" for a transaction
    // that is committing and has already updated the CLOG, but hasn't
    // removed its XID from the proc array yet. (See comment on that race
    // condition at the top of heapam_visibility.c)
    if (TransactionIdIsInProgress(xid[0])) {
      status = $("in progress");
    } else if (TransactionIdDidCommit(xid[0])) {
      status = $("committed");
    } else {
      // it must have aborted or crashed
      status = $("aborted");
    }
  } else {
    status = null;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 44).lock);
  if (status === null) {
    fcinfo.isnull = true;
    return 0;
  } else {
    return cstring_to_text(status) ?? 0;
  }
}
