// tsquery_gist.c
//   GiST index support for tsquery
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/adt/tsquery_gist.c
import { makeTSQuerySign } from './tsquery_op.ts';
import { GISTENTRY, GISTPageOpaqueData } from '../../../include/access/gist.ts';
import { RTContainedByStrategyNumber, RTContainsStrategyNumber } from '../../../include/access/stratnum.ts';
import { pg_cmp_s32 } from '../../../include/common/int.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { FirstOffsetNumber } from '../../../include/storage/off.ts';
import { DatumGetTSQuery } from '../../../include/tsearch/ts_type.inline.ts';
import { TSQS_SIGLEN } from '../../../include/tsearch/ts_utils.ts';
import { DatumGetTSQuerySign, TSQuerySignGetDatum } from '../../../include/tsearch/ts_utils.inline.ts';
import { Arr, Datum, Layout, Struct, allocArr, allocObjs, asArr, elemAt } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetPointer, DatumGetUInt16 } from '../../../runtime/datum.ts';
import { abs } from '../../../runtime/libc.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import type { GIST_SPLITVEC, GistEntryVector } from '../../../include/access/gist.ts';
import type { StrategyNumber } from '../../../include/access/stratnum.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { TSQueryData } from '../../../include/tsearch/ts_type.ts';
import type { TSQuerySign } from '../../../include/tsearch/ts_utils.ts';

export class SPLITCOST extends Struct {
  pos: OffsetNumber = 0;
  cost: number = 0;
  $copy(s: any): void { this.pos = s.pos; this.cost = s.cost; }
  $clear(): void { this.pos = 0; this.cost = 0; }
  static at(p: SPLITCOST, i: number): SPLITCOST { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["pos", 0, "u16", 0], ["cost", 4, "i32", 0]];
}

export function gtsquery_compress(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  let retval: GISTENTRY = entry;
  if (entry.leafkey) {
    let sign: TSQuerySign = 0n;
    retval = new GISTENTRY();
    sign = makeTSQuerySign(DatumGetTSQuery(entry.key));
    retval.key = TSQuerySignGetDatum(sign);
    retval.rel = entry.rel;
    retval.page = entry.page;
    retval.offset = entry.offset;
    retval.leafkey = false;
  }
  return retval ?? 0;
}

/**
 * We do not need a decompress function, because the other gtsquery
 * support functions work with the compressed representation.
 */
export function gtsquery_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[1].value);
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[2].value);
  const recheck: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[4].value), "bool");
  const key: TSQuerySign = DatumGetTSQuerySign(entry.key);
  const sq: TSQuerySign = makeTSQuerySign(query);
  let retval: boolean = false;
  // All cases served by this function are inexact
  recheck[0] = true;
  switch (strategy) {
    case RTContainsStrategyNumber:
      if (GISTPageOpaqueData.of((PageValidateSpecialPointer(entry.page), entry.page.$add(PageHeaderData.of(entry.page).pd_special))).flags & 1) {
        retval = (key & sq) === sq;
      } else {
        retval = (key & sq) !== 0n;
      }
      break;
    case RTContainedByStrategyNumber:
      if (GISTPageOpaqueData.of((PageValidateSpecialPointer(entry.page), entry.page.$add(PageHeaderData.of(entry.page).pd_special))).flags & 1) {
        retval = (key & sq) === key;
      } else {
        retval = (key & sq) !== 0n;
      }
      break;
    default:
      retval = false;
  }
  return BoolGetDatum(retval);
}

export function gtsquery_union(fcinfo: FunctionCallInfoBaseData): Datum {
  const entryvec: GistEntryVector = DatumGetPointer(fcinfo.args[0].value);
  const size: Arr<number> = asArr(DatumGetPointer(fcinfo.args[1].value), "i32");
  let sign: TSQuerySign = 0n;
  let i: number = 0;
  sign = 0n;
  for (i = 0; i < entryvec.n; i++) {
    sign = sign | DatumGetTSQuerySign(entryvec.vector[i].key);
  }
  size[0] = 8;
  return TSQuerySignGetDatum(sign);
}

export function gtsquery_same(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: TSQuerySign = DatumGetTSQuerySign(fcinfo.args[0].value);
  const b: TSQuerySign = DatumGetTSQuerySign(fcinfo.args[1].value);
  const result: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[2].value), "bool");
  result[0] = a === b;
  return result ?? 0;
}

export function sizebitvec(sign: TSQuerySign): number {
  let size: number = 0;
  let i: number = 0;
  for (i = 0; i < TSQS_SIGLEN; i++) {
    size = Number(BigInt.asIntN(32, BigInt.asUintN(64, BigInt.asUintN(64, BigInt(size)) + (1n & sign >> BigInt(i & 63)))));
  }
  return size;
}

export function hemdist(a: TSQuerySign, b: TSQuerySign): number {
  const res: TSQuerySign = a ^ b;
  return sizebitvec(res);
}

export function gtsquery_penalty(fcinfo: FunctionCallInfoBaseData): Datum {
  const origval: TSQuerySign = DatumGetTSQuerySign(DatumGetPointer(fcinfo.args[0].value).key);
  const newval: TSQuerySign = DatumGetTSQuerySign(DatumGetPointer(fcinfo.args[1].value).key);
  const penalty: Arr<number> = asArr(DatumGetPointer(fcinfo.args[2].value), "f32");
  penalty[0] = Math.fround(hemdist(origval, newval));
  return penalty ?? 0;
}

export function comparecost(a: any, b: any): number {
  return pg_cmp_s32(a.cost, b.cost);
}

export function gtsquery_picksplit(fcinfo: FunctionCallInfoBaseData): Datum {
  const entryvec: GistEntryVector = DatumGetPointer(fcinfo.args[0].value);
  const v: GIST_SPLITVEC = DatumGetPointer(fcinfo.args[1].value);
  let maxoff: OffsetNumber = entryvec.n - 2 & 0xffff;
  let k: OffsetNumber = 0;
  let j: OffsetNumber = 0;
  let datum_l: TSQuerySign = 0n;
  let datum_r: TSQuerySign = 0n;
  let size_alpha: number = 0;
  let size_beta: number = 0;
  let size_waste: number = 0;
  let waste: number = -1;
  let nbytes: number = 0;
  let seed_1: OffsetNumber = 0;
  let seed_2: OffsetNumber = 0;
  let left$: Arr<OffsetNumber> = null, left = 0;
  let right$: Arr<OffsetNumber> = null, right = 0;
  let costvector: SPLITCOST = null;
  nbytes = (maxoff + 2) * 2 | 0;
  left$ = v.spl_left = allocArr("u16", nbytes), left = 0;
  right$ = v.spl_right = allocArr("u16", nbytes), right = 0;
  v.spl_nleft = v.spl_nright = 0;
  for (k = FirstOffsetNumber; k < maxoff; k = 1 + k & 0xffff) {
    for (j = 1 + k & 0xffff; j <= maxoff; j = 1 + j & 0xffff) {
      size_waste = hemdist(DatumGetTSQuerySign(entryvec.vector[j].key), DatumGetTSQuerySign(entryvec.vector[k].key));
      if (size_waste > waste) {
        waste = size_waste;
        seed_1 = k;
        seed_2 = j;
      }
    }
  }
  if (seed_1 === 0 || seed_2 === 0) {
    seed_1 = 1;
    seed_2 = 2;
  }
  datum_l = DatumGetTSQuerySign(entryvec.vector[seed_1].key);
  datum_r = DatumGetTSQuerySign(entryvec.vector[seed_2].key);
  maxoff = 1 + maxoff & 0xffff;
  costvector = allocObjs(SPLITCOST, maxoff);
  for (j = FirstOffsetNumber; j <= maxoff; j = 1 + j & 0xffff) {
    SPLITCOST.at(costvector, j - 1).pos = j;
    size_alpha = hemdist(DatumGetTSQuerySign(entryvec.vector[seed_1].key), DatumGetTSQuerySign(entryvec.vector[j].key));
    size_beta = hemdist(DatumGetTSQuerySign(entryvec.vector[seed_2].key), DatumGetTSQuerySign(entryvec.vector[j].key));
    SPLITCOST.at(costvector, j - 1).cost = abs(size_alpha - size_beta);
  }
  pg_qsort(costvector, maxoff, SPLITCOST.$size, comparecost);
  for (k = 0; k < maxoff; k++) {
    j = SPLITCOST.at(costvector, k).pos;
    if (j === seed_1) {
      left$[left++] = j;
      v.spl_nleft++;
      continue;
    } else if (j === seed_2) {
      right$[right++] = j;
      v.spl_nright++;
      continue;
    }
    size_alpha = hemdist(datum_l, DatumGetTSQuerySign(entryvec.vector[j].key));
    size_beta = hemdist(datum_r, DatumGetTSQuerySign(entryvec.vector[j].key));
    if (size_alpha < size_beta + -((v.spl_nleft - v.spl_nright) * (v.spl_nleft - v.spl_nright) * (v.spl_nleft - v.spl_nright)) * 0.05) {
      datum_l = datum_l | DatumGetTSQuerySign(entryvec.vector[j].key);
      left$[left++] = j;
      v.spl_nleft++;
    } else {
      datum_r = datum_r | DatumGetTSQuerySign(entryvec.vector[j].key);
      right$[right++] = j;
      v.spl_nright++;
    }
  }
  right$[right] = left$[left] = FirstOffsetNumber;
  v.spl_ldatum = TSQuerySignGetDatum(datum_l);
  v.spl_rdatum = TSQuerySignGetDatum(datum_r);
  return v ?? 0;
}

/**
 * Formerly, gtsquery_consistent was declared in pg_proc.h with arguments
 * that did not match the documented conventions for GiST support functions.
 * We fixed that, but we still need a pg_proc entry with the old signature
 * to support reloading pre-9.6 contrib/tsearch2 opclass declarations.
 * This compatibility function should go away eventually.
 */
export function gtsquery_consistent_oldsig(fcinfo: FunctionCallInfoBaseData): Datum {
  return gtsquery_consistent(fcinfo);
}
