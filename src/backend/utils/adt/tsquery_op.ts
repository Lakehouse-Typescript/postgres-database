// tsquery_op.c
//   Various operations with tsquery
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/adt/tsquery_op.c
import { QT2QTN, QTN2QT, QTNFree, QTNodeCompare } from './tsquery_util.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { DirectFunctionCall2Coll, DirectFunctionCall3Coll } from '../fmgr/fmgr.ts';
import { MAXENTRYPOS, OP_AND, OP_NOT, OP_OR, OP_PHRASE, QI_OPR, QI_VAL, QueryItem, TSQueryData } from '../../../include/tsearch/ts_type.ts';
import { DatumGetTSQuery, DatumGetTSQueryCopy, TSQueryGetDatum } from '../../../include/tsearch/ts_type.inline.ts';
import { QTN_NEEDFREE, QTNode, TSQS_SIGLEN } from '../../../include/tsearch/ts_utils.ts';
import { Arr, Datum, Ptr, memcpy, newArray, samePtr, toInt16 } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetInt32, DatumGetPointer, Int32GetDatum, VARSIZE } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import { strcmp } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { pg_qsort, qunique } from '../../../runtime/sort.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { TSQuerySign } from '../../../include/tsearch/ts_utils.ts';

/** For error reports. */
const $c = 'tsquery_op.c';

export function tsquery_numnode(fcinfo: FunctionCallInfoBaseData): Datum {
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[0].value);
  const nnode: number = query.size;
  if (!samePtr(query, TSQueryData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(query);
  }
  return Int32GetDatum(nnode);
}

export function join_tsqueries(a: TSQueryData, b: TSQueryData, operator: number, distance: number): QTNode {
  const res: QTNode = new QTNode();
  res.flags = (res.flags | QTN_NEEDFREE) >>> 0;
  res.valnode = QueryItem.palloc();
  res.valnode.type = QI_OPR;
  res.valnode.qoperator.oper = operator;
  if (operator === OP_PHRASE) {
    res.valnode.qoperator.distance = toInt16(distance);
  }
  res.child = newArray(2, null);
  res.child[0] = QT2QTN(QueryItem.from(b, 8), QueryItem.from(b, 8).$add(b.size * QueryItem.$size));
  res.child[1] = QT2QTN(QueryItem.from(a, 8), QueryItem.from(a, 8).$add(a.size * QueryItem.$size));
  res.nchild = 2;
  return res;
}

export function tsquery_and(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[0].value);
  const b: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[1].value);
  let res: QTNode = null;
  let query: TSQueryData = null;
  if (a.size === 0) {
    if (!samePtr(a, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
      pfree(a);
    }
    return b ?? 0;
  } else if (b.size === 0) {
    if (!samePtr(b, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
      pfree(b);
    }
    return a ?? 0;
  }
  res = join_tsqueries(a, b, OP_AND, 0);
  query = QTN2QT(res);
  QTNFree(res);
  if (!samePtr(a, TSQueryData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(a);
  }
  if (!samePtr(b, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(b);
  }
  return TSQueryGetDatum(query);
}

export function tsquery_or(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[0].value);
  const b: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[1].value);
  let res: QTNode = null;
  let query: TSQueryData = null;
  if (a.size === 0) {
    if (!samePtr(a, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
      pfree(a);
    }
    return b ?? 0;
  } else if (b.size === 0) {
    if (!samePtr(b, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
      pfree(b);
    }
    return a ?? 0;
  }
  res = join_tsqueries(a, b, OP_OR, 0);
  query = QTN2QT(res);
  QTNFree(res);
  if (!samePtr(a, TSQueryData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(a);
  }
  if (!samePtr(b, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(b);
  }
  return TSQueryGetDatum(query);
}

export function tsquery_phrase_distance(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[0].value);
  const b: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[1].value);
  let res: QTNode = null;
  let query: TSQueryData = null;
  const distance: number = DatumGetInt32(fcinfo.args[2].value);
  if (distance < 0 || distance > MAXENTRYPOS) {
    throw ereport(21, $c, 123, 'tsquery_phrase_distance')(errcode(50856066), errmsg("distance in phrase operator must be an integer value between zero and %d inclusive", 16384));
  }
  if (a.size === 0) {
    if (!samePtr(a, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
      pfree(a);
    }
    return b ?? 0;
  } else if (b.size === 0) {
    if (!samePtr(b, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
      pfree(b);
    }
    return a ?? 0;
  }
  res = join_tsqueries(a, b, OP_PHRASE, distance & 0xffff);
  query = QTN2QT(res);
  QTNFree(res);
  if (!samePtr(a, TSQueryData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(a);
  }
  if (!samePtr(b, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(b);
  }
  return TSQueryGetDatum(query);
}

export function tsquery_phrase(fcinfo: FunctionCallInfoBaseData): Datum {
  return DirectFunctionCall3Coll(tsquery_phrase_distance, 0, fcinfo.args[0].value, fcinfo.args[1].value, Int32GetDatum(1));
}

export function tsquery_not(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[0].value);
  let res: QTNode = null;
  let query: TSQueryData = null;
  if (a.size === 0) {
    return a ?? 0;
  }
  res = new QTNode();
  res.flags = (res.flags | QTN_NEEDFREE) >>> 0;
  res.valnode = QueryItem.palloc();
  res.valnode.type = QI_OPR;
  res.valnode.qoperator.oper = OP_NOT;
  res.child = newArray(1, null);
  res.child[0] = QT2QTN(QueryItem.from(a, 8), QueryItem.from(a, 8).$add(a.size * QueryItem.$size));
  res.nchild = 1;
  query = QTN2QT(res);
  QTNFree(res);
  if (!samePtr(a, TSQueryData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(a);
  }
  return query ?? 0;
}

export function CompareTSQ(a: TSQueryData, b: TSQueryData): number {
  if (a.size !== b.size) {
    return a.size < b.size ? -1 : 1;
  } else if (VARSIZE(a) !== VARSIZE(b)) {
    return VARSIZE(a) < VARSIZE(b) ? -1 : 1;
  } else if (a.size !== 0) {
    const an: QTNode = QT2QTN(QueryItem.from(a, 8), QueryItem.from(a, 8).$add(a.size * QueryItem.$size));
    const bn: QTNode = QT2QTN(QueryItem.from(b, 8), QueryItem.from(b, 8).$add(b.size * QueryItem.$size));
    const res: number = QTNodeCompare(an, bn);
    QTNFree(an);
    QTNFree(bn);
    return res;
  }
  return 0;
}

export function tsquery_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[0].value);
  const b: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[1].value);
  const res: number = CompareTSQ(a, b);
  if (!samePtr(a, TSQueryData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(a);
  }
  if (!samePtr(b, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(b);
  }
  return Int32GetDatum(res);
}

/**
 * \
 * keep compiler quiet - no extra ;
 */
export function tsquery_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[0].value);
  const b: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[1].value);
  const res: number = CompareTSQ(a, b);
  if (!samePtr(a, TSQueryData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(a);
  }
  if (!samePtr(b, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(b);
  }
  return BoolGetDatum(res < 0);
}

export function tsquery_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[0].value);
  const b: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[1].value);
  const res: number = CompareTSQ(a, b);
  if (!samePtr(a, TSQueryData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(a);
  }
  if (!samePtr(b, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(b);
  }
  return BoolGetDatum(res <= 0);
}

export function tsquery_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[0].value);
  const b: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[1].value);
  const res: number = CompareTSQ(a, b);
  if (!samePtr(a, TSQueryData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(a);
  }
  if (!samePtr(b, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(b);
  }
  return BoolGetDatum(res === 0);
}

export function tsquery_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[0].value);
  const b: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[1].value);
  const res: number = CompareTSQ(a, b);
  if (!samePtr(a, TSQueryData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(a);
  }
  if (!samePtr(b, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(b);
  }
  return BoolGetDatum(res >= 0);
}

export function tsquery_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[0].value);
  const b: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[1].value);
  const res: number = CompareTSQ(a, b);
  if (!samePtr(a, TSQueryData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(a);
  }
  if (!samePtr(b, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(b);
  }
  return BoolGetDatum(res > 0);
}

export function tsquery_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[0].value);
  const b: TSQueryData = DatumGetTSQueryCopy(fcinfo.args[1].value);
  const res: number = CompareTSQ(a, b);
  if (!samePtr(a, TSQueryData.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(a);
  }
  if (!samePtr(b, TSQueryData.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(b);
  }
  return BoolGetDatum(res !== 0);
}

export function makeTSQuerySign(a: TSQueryData): TSQuerySign {
  let i: number = 0;
  let ptr: QueryItem = QueryItem.from(a, 8);
  let sign: TSQuerySign = 0n;
  for (i = 0; i < a.size; i++) {
    if (ptr.type === QI_VAL) {
      sign = sign | BigInt.asUintN(64, 1n << BigInt((ptr.$m.getI32(ptr.$o + 4 /* qoperand.valcrc */) >>> 0) % TSQS_SIGLEN & 63));
    }
    ptr = QueryItem.at(ptr, 1);
  }
  return sign;
}

export function collectTSQueryValues(a: TSQueryData, nvalues_p: Arr<number>): Arr<Ptr> {
  let ptr: QueryItem = QueryItem.from(a, 8);
  const operand: Ptr = QueryItem.from(a, 8).$add(a.size * QueryItem.$size);
  let values: Arr<Ptr> = null;
  let nvalues: number = 0;
  let i: number = 0;
  values = newArray(a.size, null);
  for (i = 0; i < a.size; i++) {
    if (ptr.type === QI_VAL) {
      const len: number = ptr.qoperand.length | 0;
      let val: Ptr = null;
      val = palloc(len + 1);
      memcpy(val, operand.$add(ptr.qoperand.distance | 0), len);
      val.$m.i8[val.$o + len] = 0 /* \x0 */;
      values[nvalues++] = val;
    }
    ptr = QueryItem.at(ptr, 1);
  }
  nvalues_p[0] = nvalues;
  return values;
}

export function cmp_string(a: any, b: any): number {
  const sa: Ptr = a[0];
  const sb: Ptr = b[0];
  return strcmp(sa, sb);
}

export function tsq_mcontains(fcinfo: FunctionCallInfoBaseData): Datum {
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[0].value);
  const ex: TSQueryData = DatumGetTSQuery(fcinfo.args[1].value);
  let query_values: Arr<Ptr> = null;
  const query_nvalues = [0];
  let ex_values: Arr<Ptr> = null;
  const ex_nvalues = [0];
  let result: boolean = true;
  // Extract the query terms into arrays
  query_values = collectTSQueryValues(query, query_nvalues);
  ex_values = collectTSQueryValues(ex, ex_nvalues);
  // Sort and remove duplicates from both arrays
  pg_qsort(query_values, query_nvalues[0], 8, cmp_string);
  query_nvalues[0] = qunique(query_values, query_nvalues[0], 8, cmp_string) | 0;
  pg_qsort(ex_values, ex_nvalues[0], 8, cmp_string);
  ex_nvalues[0] = qunique(ex_values, ex_nvalues[0], 8, cmp_string) | 0;
  if (ex_nvalues[0] > query_nvalues[0]) {
    result = false;
  } else {
    let i: number = 0;
    let j: number = 0;
    for (i = 0; i < ex_nvalues[0]; i++) {
      for (; j < query_nvalues[0]; j++) {
        if (strcmp(ex_values[i], query_values[j]) === 0) {
          break;
        }
      }
      if (j === query_nvalues[0]) {
        result = false;
        break;
      }
    }
  }
  return BoolGetDatum(result);
}

export function tsq_mcontained(fcinfo: FunctionCallInfoBaseData): Datum {
  return DirectFunctionCall2Coll(tsq_mcontains, 0, fcinfo.args[1].value, fcinfo.args[0].value);
}
