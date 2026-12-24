// multixactfuncs.c
//   Functions for accessing multixact-related data.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/adt/multixactfuncs.c
import { heap_form_tuple } from '../../access/common/heaptuple.ts';
import { GetMultiXactIdMembers, GetMultiXactInfo, mxstatus_to_string } from '../../access/transam/multixact.ts';
import { RecoveryInProgress } from '../../access/transam/xlog.ts';
import { BuildTupleFromCStrings, TupleDescGetAttInMetadata } from '../../executor/execTuples.ts';
import { has_privs_of_role } from './acl.ts';
import { errcode, errhint, errmsg } from '../error/elog.ts';
import { end_MultiFuncCall, get_call_result_type, init_MultiFuncCall, per_MultiFuncCall } from '../fmgr/funcapi.ts';
import { GetUserId } from '../init/miscinit.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { FirstMultiXactId, MultiXactMember } from '../../../include/access/multixact.ts';
import { MultiXactOffsetStorageSize } from '../../../include/access/multixact_internal.inline.ts';
import { ROLE_PG_READ_ALL_STATS } from '../../../include/catalog/pg_authid_d.ts';
import { TYPEFUNC_COMPOSITE } from '../../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../../include/funcapi.inline.ts';
import { ExprEndResult, ExprMultipleResult } from '../../../include/nodes/execnodes.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { Arr, Datum, Layout, Ptr, Struct, elemAt, fieldBox, fillAs, newArray } from '../../../runtime/c.ts';
import { DatumGetTransactionId, Int64GetDatum, UInt32GetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { MultiXactId, MultiXactOffset } from '../../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { FuncCallContext } from '../../../include/funcapi.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';

export class mxact extends Struct {
  members$v: MultiXactMember = null;
  members$p: Arr<MultiXactMember> = null;
  get members(): MultiXactMember { const p = this.members$p; return p === null ? this.members$v : p[0]; }
  set members(v: MultiXactMember) { const p = this.members$p; if (p === null) this.members$v = v; else p[0] = v; }
  get members$(): Arr<MultiXactMember> { return (this.members$p ??= fieldBox(this.members$v, "ptr")); }
  nmembers: number = 0;
  iter: number = 0;
  $copy(s: any): void { this.members = s.members; this.nmembers = s.nmembers; this.iter = s.iter; }
  $clear(): void { this.members = null; this.nmembers = 0; this.iter = 0; }
  static at(p: mxact, i: number): mxact { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["members", 0, "ptr", 0], ["nmembers", 8, "i32", 0], ["iter", 12, "i32", 0]];
}

/** For error reports. */
const $c = 'multixactfuncs.c';

/**
 * pg_get_multixact_members
 *
 * Returns information about the MultiXactMembers of the specified
 * MultiXactId.
 */
export function pg_get_multixact_members(fcinfo: FunctionCallInfoBaseData): Datum {
  const mxid: MultiXactId = DatumGetTransactionId(fcinfo.args[0].value);
  let multi: mxact = null;
  let funccxt: FuncCallContext = null;
  if (mxid < FirstMultiXactId) {
    throw ereport(21, $c, 47, 'pg_get_multixact_members')(errcode(50856066), errmsg("invalid MultiXactId: %u", mxid));
  }
  if (fcinfo.flinfo.fn_extra === null) {
    let oldcxt: MemoryContextData = null;
    const tupdesc = [null] as Arr<TupleDescData>;
    funccxt = init_MultiFuncCall(fcinfo);
    oldcxt = MemoryContextSwitchTo(funccxt.multi_call_memory_ctx);
    multi = new mxact();
    // no need to allow for old values here
    multi.nmembers = GetMultiXactIdMembers(mxid, multi.members$, false, false);
    multi.iter = 0;
    if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
      throw elog(21, $c, 66, 'pg_get_multixact_members')("return type must be a row type");
    }
    funccxt.tuple_desc = tupdesc[0];
    funccxt.attinmeta = TupleDescGetAttInMetadata(tupdesc[0]);
    funccxt.user_fctx = multi;
    MemoryContextSwitchTo(oldcxt);
  }
  funccxt = per_MultiFuncCall(fcinfo);
  multi = funccxt.user_fctx;
  while (multi.iter < multi.nmembers) {
    let tuple: HeapTupleData = null;
    const values: Arr<Ptr> = newArray(2, null);
    values[0] = psprintf("%u", MultiXactMember.at(multi.members, multi.iter).xid);
    values[1] = mxstatus_to_string(MultiXactMember.at(multi.members, multi.iter).status);
    tuple = BuildTupleFromCStrings(funccxt.attinmeta, values);
    multi.iter++;
    pfree(values[0]);
    {
      let rsi: ReturnSetInfo = null;
      funccxt.call_cntr++;
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprMultipleResult;
      return HeapTupleGetDatum(tuple);
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    end_MultiFuncCall(fcinfo, funccxt);
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprEndResult;
    fcinfo.isnull = true;
    return 0;
  }
}

/**
 * pg_get_multixact_stats
 *
 * Returns statistics about current multixact usage.
 */
export function pg_get_multixact_stats(fcinfo: FunctionCallInfoBaseData): Datum {
  const tupdesc = [null] as Arr<TupleDescData>;
  if (RecoveryInProgress()) {
    throw ereport(21, $c, 108, 'pg_get_multixact_stats')(errcode(325), errmsg("recovery is in progress"), errhint("%s cannot be executed during recovery.", "pg_get_multixact_stats()"));
  }
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw ereport(21, $c, 115, 'pg_get_multixact_stats')(errcode(1088), errmsg("return type must be a row type"));
  }
  const nulls = newArray(4, false);
  const values = newArray<Datum>(4, 0);
  if (!has_privs_of_role(GetUserId(), ROLE_PG_READ_ALL_STATS)) {
    // Only superusers and roles with privileges of pg_read_all_stats can
    // see details.
    fillAs(nulls, "bool", 1, 1 * tupdesc[0].natts);
  } else {
    let members: bigint = 0n;
    const oldestMultiXactId = [0];
    const multixacts = [0];
    const oldestOffset = [0];
    const nextOffset = [0];
    let membersBytes: bigint = 0n;
    GetMultiXactInfo(multixacts, nextOffset, oldestMultiXactId, oldestOffset);
    members = BigInt(nextOffset[0] - oldestOffset[0]);
    membersBytes = MultiXactOffsetStorageSize(nextOffset[0], oldestOffset[0]);
    values[0] = UInt32GetDatum(multixacts[0]);
    values[1] = Int64GetDatum(BigInt.asIntN(64, members));
    values[2] = Int64GetDatum(BigInt.asIntN(64, membersBytes));
    values[3] = UInt32GetDatum(oldestMultiXactId[0]);
    fillAs(nulls, "bool", 0, 4);
  }
  return HeapTupleGetDatum(heap_form_tuple(tupdesc[0], values, nulls));
}
