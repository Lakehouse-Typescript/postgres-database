// tsgistidx.c
//   GiST support functions for tsvector_ops
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/adt/tsgistidx.c
import { add_local_int_reloption, init_local_reloptions } from '../../access/common/reloptions.ts';
import { TS_execute } from './tsvector_op.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { get_fn_opclass_options, has_fn_opclass_options, pg_detoast_datum } from '../fmgr/fmgr.ts';
import { pg_crc32_table } from '../hash/pg_crc.ts';
import { pstrdup } from '../mmgr/mcxt.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { GISTENTRY } from '../../../include/access/gist.ts';
import { TOAST_INDEX_TARGET } from '../../../include/access/heaptoast.ts';
import { pg_cmp_s32 } from '../../../include/common/int.inline.ts';
import { pg_popcount } from '../../../include/port/pg_bitutils.inline.ts';
import { FirstOffsetNumber } from '../../../include/storage/off.ts';
import { QueryItem, WordEntry } from '../../../include/tsearch/ts_type.ts';
import { DatumGetTSQuery, DatumGetTSVector } from '../../../include/tsearch/ts_type.inline.ts';
import { TS_MAYBE, TS_NO } from '../../../include/tsearch/ts_utils.ts';
import { pg_number_of_ones } from '../../../port/pg_bitutils.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, allocArr, allocObjs, allocator, arrAt, arrDiff, asArr, asView, elemAt, memOf, memcpy, memset, offOf, reallocOf, recast, reserve, reserved, samePtr, scalarBox, setArr, subArr, toInt8 } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetPointer, SET_VARSIZE, VARSIZE } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import { abs } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { pg_qsort, qunique } from '../../../runtime/sort.ts';
import type { GIST_SPLITVEC, GistEntryVector } from '../../../include/access/gist.ts';
import type { local_relopts } from '../../../include/access/reloptions.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { QueryOperand, TSQueryData, TSVectorData } from '../../../include/tsearch/ts_type.ts';
import type { ExecPhraseData, TSTernaryValue } from '../../../include/tsearch/ts_utils.ts';
import type { pg_crc32 } from '../../../include/utils/pg_crc.ts';

export const SIGNKEY = 2;
export const ALLISTRUE = 4;
export const ARRKEY = 1;
export const SIGLEN_DEFAULT = 124;
export const SIGLEN_MAX = 2024;

/** tsvector_ops opclass options */
export class GistTsVectorOptions extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  /** signature length */
  get siglen(): number { return this.$m.getI32(this.$o + 4); }
  set siglen(v: number) { this.$m.setI32(this.$o + 4, v); }
  static of(p: any): GistTsVectorOptions { return p === null || p.constructor === GistTsVectorOptions ? p : p.$m !== undefined ? new GistTsVectorOptions(p.$m, p.$o) : asView(GistTsVectorOptions, p); }
  static at(p: Ptr, i: number): GistTsVectorOptions { return new GistTsVectorOptions(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): GistTsVectorOptions { return new GistTsVectorOptions(p.$m, p.$o + n); }
  static alloc(n: number = 8): GistTsVectorOptions { const o = reserve(n); return new GistTsVectorOptions(reserved, o); }
  static palloc(n: number = 8): GistTsVectorOptions { const o = allocator.take(allocator.current(), n); return new GistTsVectorOptions(reserved, o); }
  static $size = 8;
}

export class SignTSVector extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  get flag(): number { return this.$m.getI32(this.$o + 4); }
  set flag(v: number) { this.$m.setI32(this.$o + 4, v); }
  data$at(i: number): number { return this.$m.getI8(this.$o + 8 + i); }
  data$put(i: number, v: number): number { this.$m.setI8(this.$o + 8 + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o + 8); }
  set data(v: Ptr) { setArr(this.data, v, -1); }
  static of(p: any): SignTSVector { return p === null || p.constructor === SignTSVector ? p : p.$m !== undefined ? new SignTSVector(p.$m, p.$o) : asView(SignTSVector, p); }
  static at(p: Ptr, i: number): SignTSVector { return new SignTSVector(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): SignTSVector { return new SignTSVector(p.$m, p.$o + n); }
  static alloc(n: number = 8): SignTSVector { const o = reserve(n); return new SignTSVector(reserved, o); }
  static palloc(n: number = 8): SignTSVector { const o = allocator.take(allocator.current(), n); return new SignTSVector(reserved, o); }
  static $size = 8;
}

export class CHKVAL extends Struct {
  arrb: Arr<number> = null;
  arre: Arr<number> = null;
  $copy(s: any): void { this.arrb = s.arrb; this.arre = s.arre; }
  $clear(): void { this.arrb = null; this.arre = null; }
  static at(p: CHKVAL, i: number): CHKVAL { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["arrb", 0, "ptr", 0], ["arre", 8, "ptr", 0]];
}

export class CACHESIGN extends Struct {
  allistrue: boolean = false;
  sign: Ptr = null;
  $copy(s: any): void { this.allistrue = s.allistrue; this.sign = s.sign; }
  $clear(): void { this.allistrue = false; this.sign = null; }
  static at(p: CACHESIGN, i: number): CACHESIGN { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["allistrue", 0, "bool", 0], ["sign", 8, "ptr", 0]];
}

export class SPLITCOST extends Struct {
  pos: OffsetNumber = 0;
  cost: number = 0;
  $copy(s: any): void { this.pos = s.pos; this.cost = s.cost; }
  $clear(): void { this.pos = 0; this.cost = 0; }
  static at(p: SPLITCOST, i: number): SPLITCOST { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["pos", 0, "u16", 0], ["cost", 4, "i32", 0]];
}

/** For error reports. */
const $c = 'tsgistidx.c';

// tsvector_ops opclass options

// varlena header (do not touch directly!)

// signature length

// type of GiST index key

/** varlena header (do not touch directly!) */
export function gtsvectorin(fcinfo: FunctionCallInfoBaseData): Datum {
  // There's no need to support input of gtsvectors
  throw ereport(21, $c, 92, 'gtsvectorin')(errcode(1088), errmsg("cannot accept a value of type %s", "gtsvector"));
  return 0; // keep compiler quiet
}

export function gtsvectorout(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: SignTSVector = SignTSVector.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  let outbuf: Ptr = null;
  if (key.flag & 0x1) {
    outbuf = psprintf("%d unique words", Math.trunc((VARSIZE(key) - 8) / 4) | 0);
  } else {
    if (key.flag & 0x4) {
      outbuf = pstrdup($("all true bits"));
    } else {
      const siglen: number = VARSIZE(key) - 8 | 0;
      const cnttrue: number = sizebitvec(key.$add(8), siglen);
      outbuf = psprintf("%d true bits, %d false bits", cnttrue, siglen * 8 - cnttrue);
    }
  }
  if (!samePtr(key, SignTSVector.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(key);
  }
  return outbuf ?? 0;
}

export function compareint(va: any, vb: any): number {
  const a: number = asArr(va, "i32")[0];
  const b: number = asArr(vb, "i32")[0];
  return pg_cmp_s32(a, b);
}

export function makesign(sign: Ptr, a: SignTSVector, siglen: number): void {
  let k: number = 0;
  const len: number = Math.trunc((VARSIZE(a) - 8) / 4) | 0;
  const ptr: Arr<number> = arrAt(a.$add(8), "i32");
  memset(sign, 0, siglen);
  for (k = 0; k < len; k++) {
    sign.$add(((ptr[k] >>> 0) % (siglen * 8 >>> 0) / 8) >>> 0 | 0).$put(0, toInt8(sign.$add(((ptr[k] >>> 0) % (siglen * 8 >>> 0) / 8) >>> 0 | 0).$i8(0) | 0x1 << (ptr[k] >>> 0) % (siglen * 8 >>> 0) % 8));
  }
}

export function gtsvector_alloc(flag: number, len: number, sign: Ptr): SignTSVector {
  const size: number = 8 + (flag & 0x1 ? len * 4 : flag & 0x4 ? 0 : len) | 0;
  const res: SignTSVector = SignTSVector.palloc(size);
  SET_VARSIZE(res, size);
  res.flag = flag;
  if ((flag & (SIGNKEY | ALLISTRUE)) === SIGNKEY && sign !== null) {
    memcpy(res.$add(8), sign, len);
  }
  return res;
}

export function gtsvector_compress(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  const siglen: number = has_fn_opclass_options(fcinfo.flinfo) ? GistTsVectorOptions.of(get_fn_opclass_options(fcinfo.flinfo)).siglen : 124;
  let retval: GISTENTRY = entry;
  if (entry.leafkey) {
    // tsvector
    const val: TSVectorData = DatumGetTSVector(entry.key);
    let res: SignTSVector = gtsvector_alloc(ARRKEY, val.size, null);
    let len: number = 0;
    let arr$: Arr<number> = null, arr = 0;
    let ptr: WordEntry = val.entries;
    const words: Ptr = WordEntry.at(val.entries, val.size);
    arr$ = arrAt(res.$add(8), "i32"), arr = 0;
    len = val.size;
    while (len--) {
      const c = scalarBox("u32", 0);
      c[0] = 0xffffffff;
      {
        let __data$: Mem = memOf($tmp = words.$add(ptr.pos | 0)), __data = offOf($tmp);
        let __len: number = ptr.len;
        while (__len-- > 0) {
          const __tab_index: number = ((c[0] >>> 24 | 0) ^ __data$.u8[__data++]) & 0xff;
          c[0] = (pg_crc32_table[__tab_index] ^ (c[0] << 8) >>> 0) >>> 0;
        }
      }
      c[0] = (c[0] ^ 0xffffffff) >>> 0;
      arr$[arr] = recast(c, "i32")[0];
      arr++;
      ptr = WordEntry.at(ptr, 1);
    }
    pg_qsort(arrAt(res.$add(8), "i32"), val.size, 4, compareint);
    len = qunique(arrAt(res.$add(8), "i32"), val.size, 4, compareint) | 0;
    if (len !== val.size) {
      // there is a collision of hash-function; len is always less than
      // val->size
      len = 8 + len * 4 | 0;
      res = reallocOf(res, SignTSVector, len);
      SET_VARSIZE(res, len);
    }
    // make signature, if array is too long
    if (VARSIZE(res) > TOAST_INDEX_TARGET) {
      const ressign: SignTSVector = gtsvector_alloc(SIGNKEY, siglen, null);
      makesign(ressign.$add(8), res, siglen);
      res = ressign;
    }
    retval = new GISTENTRY();
    retval.key = res ?? 0;
    retval.rel = entry.rel;
    retval.page = entry.page;
    retval.offset = entry.offset;
    retval.leafkey = false;
  } else if ((SignTSVector.of(DatumGetPointer(entry.key)).flag & 0x2) !== 0 && (SignTSVector.of(DatumGetPointer(entry.key)).flag & 0x4) === 0) {
    let i: number = 0;
    let res: SignTSVector = null;
    const sign: Ptr = DatumGetPointer(entry.key).$add(8);
    for (i = 0; i < siglen; i++) {
      if ((sign.$m.i8[sign.$o + i] & 0xff) !== 0xff) {
        return retval ?? 0;
      }
    }
    res = gtsvector_alloc(SIGNKEY | ALLISTRUE, siglen, sign);
    retval = new GISTENTRY();
    retval.key = res ?? 0;
    retval.rel = entry.rel;
    retval.page = entry.page;
    retval.offset = entry.offset;
    retval.leafkey = false;
  }
  return retval ?? 0;
}

export function gtsvector_decompress(fcinfo: FunctionCallInfoBaseData): Datum {
  // We need to detoast the stored value, because the other gtsvector
  // support functions don't cope with toasted values.
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  const key: SignTSVector = SignTSVector.of(pg_detoast_datum(DatumGetPointer(entry.key)));
  if (!samePtr(key, SignTSVector.of(DatumGetPointer(entry.key)))) {
    const retval: GISTENTRY = new GISTENTRY();
    retval.key = key ?? 0;
    retval.rel = entry.rel;
    retval.page = entry.page;
    retval.offset = entry.offset;
    retval.leafkey = false;
    return retval ?? 0;
  }
  return entry ?? 0;
}

/** TS_execute callback for matching a tsquery operand to GIST leaf-page data */
export function checkcondition_arr(checkval: any, val: QueryOperand, data: ExecPhraseData): TSTernaryValue {
  let StopLow: Arr<number> = checkval.arrb;
  let StopHigh: Arr<number> = checkval.arre;
  let StopMiddle: Arr<number> = null;
  // Loop invariant: StopLow <= val < StopHigh
  // we are not able to find a prefix by hash value
  if (val.prefix) {
    return TS_MAYBE;
  }
  while (arrDiff(StopLow, 0, StopHigh, 0) < 0) {
    StopMiddle = subArr(StopLow, Math.trunc(arrDiff(StopHigh, 0, StopLow, 0) / 2));
    if (StopMiddle[0] === val.valcrc) {
      return TS_MAYBE;
    } else if (StopMiddle[0] < val.valcrc) {
      StopLow = subArr(StopMiddle, 1);
    } else {
      StopHigh = StopMiddle;
    }
  }
  return TS_NO;
}

/** TS_execute callback for matching a tsquery operand to GIST non-leaf data */
export function checkcondition_bit(checkval: any, val: QueryOperand, data: ExecPhraseData): TSTernaryValue {
  const key: any = SignTSVector.of(checkval);
  // we are not able to find a prefix in signature tree
  if (val.prefix) {
    return TS_MAYBE;
  }
  if (key.$add(8 + (Math.trunc((val.valcrc >>> 0) % ((VARSIZE(key) - 8) * 8) / 8) | 0)).$i8(0) >> (val.valcrc >>> 0) % ((VARSIZE(key) - 8) * 8) % 8 & 0x1) {
    return TS_MAYBE;
  } else {
    return TS_NO;
  }
}

export function gtsvector_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  const query: TSQueryData = DatumGetTSQuery(fcinfo.args[1].value);
  const recheck: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[4].value), "bool");
  const key: SignTSVector = SignTSVector.of(DatumGetPointer(entry.key));
  // All cases served by this function are inexact
  recheck[0] = true;
  if (query.size === 0) {
    return BoolGetDatum(false);
  }
  if (key.flag & 0x2) {
    if (key.flag & 0x4) {
      return BoolGetDatum(true);
    }
    return BoolGetDatum(TS_execute(QueryItem.from(query, 8), key, 0x2, checkcondition_bit));
  } else {
    // only leaf pages
    const chkval = new CHKVAL();
    chkval.arrb = arrAt(key.$add(8), "i32");
    chkval.arre = subArr(chkval.arrb, Math.trunc((VARSIZE(key) - 8) / 4));
    return BoolGetDatum(TS_execute(QueryItem.from(query, 8), chkval, 0x2, checkcondition_arr));
  }
}

export function unionkey(sbase: Ptr, add: SignTSVector, siglen: number): number {
  let i: number = 0;
  if (add.flag & 0x2) {
    const sadd: Ptr = add.$add(8);
    if (add.flag & 0x4) {
      return 1;
    }
    for (i = 0; i < siglen; i++) {
      sbase.$m.i8[sbase.$o + i] |= sadd.$m.i8[sadd.$o + i];
    }
  } else {
    const ptr: Arr<number> = arrAt(add.$add(8), "i32");
    for (i = 0; i < Math.trunc((VARSIZE(add) - 8) / 4); i++) {
      sbase.$add(((ptr[i] >>> 0) % (siglen * 8 >>> 0) / 8) >>> 0 | 0).$put(0, toInt8(sbase.$add(((ptr[i] >>> 0) % (siglen * 8 >>> 0) / 8) >>> 0 | 0).$i8(0) | 0x1 << (ptr[i] >>> 0) % (siglen * 8 >>> 0) % 8));
    }
  }
  return 0;
}

export function gtsvector_union(fcinfo: FunctionCallInfoBaseData): Datum {
  const entryvec: GistEntryVector = DatumGetPointer(fcinfo.args[0].value);
  const size: Arr<number> = asArr(DatumGetPointer(fcinfo.args[1].value), "i32");
  const siglen: number = has_fn_opclass_options(fcinfo.flinfo) ? GistTsVectorOptions.of(get_fn_opclass_options(fcinfo.flinfo)).siglen : 124;
  const result: SignTSVector = gtsvector_alloc(SIGNKEY, siglen, null);
  const base: Ptr = result.$add(8);
  let i: number = 0;
  memset(base, 0, siglen);
  for (i = 0; i < entryvec.n; i++) {
    if (unionkey(base, SignTSVector.of(DatumGetPointer(entryvec.vector[i].key)), siglen)) {
      result.flag |= ALLISTRUE;
      SET_VARSIZE(result, 8 + (result.flag & 0x1 ? siglen * 4 : result.flag & 0x4 ? 0 : siglen));
      break;
    }
  }
  size[0] = VARSIZE(result) | 0;
  return result ?? 0;
}

export function gtsvector_same(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: SignTSVector = SignTSVector.of(DatumGetPointer(fcinfo.args[0].value));
  const b: SignTSVector = SignTSVector.of(DatumGetPointer(fcinfo.args[1].value));
  const result: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[2].value), "bool");
  const siglen: number = has_fn_opclass_options(fcinfo.flinfo) ? GistTsVectorOptions.of(get_fn_opclass_options(fcinfo.flinfo)).siglen : 124;
  if (a.flag & 0x2) {
    // then b also ISSIGNKEY
    if ((a.flag & 0x4) !== 0 && (b.flag & 0x4) !== 0) {
      result[0] = true;
    } else if (a.flag & 0x4) {
      result[0] = false;
    } else if (b.flag & 0x4) {
      result[0] = false;
    } else {
      let i: number = 0;
      const sa: Ptr = a.$add(8);
      const sb: Ptr = b.$add(8);
      result[0] = true;
      for (i = 0; i < siglen; i++) {
        if (sa.$m.i8[sa.$o + i] !== sb.$m.i8[sb.$o + i]) {
          result[0] = false;
          break;
        }
      }
    }
  } else {
    // a and b ISARRKEY
    const lena: number = Math.trunc((VARSIZE(a) - 8) / 4) | 0;
    const lenb: number = Math.trunc((VARSIZE(b) - 8) / 4) | 0;
    if (lena !== lenb) {
      result[0] = false;
    } else {
      const ptra: Arr<number> = arrAt(a.$add(8), "i32");
      const ptrb: Arr<number> = arrAt(b.$add(8), "i32");
      let i: number = 0;
      result[0] = true;
      for (i = 0; i < lena; i++) {
        if (ptra[i] !== ptrb[i]) {
          result[0] = false;
          break;
        }
      }
    }
  }
  return result ?? 0;
}

export function sizebitvec(sign: Ptr, siglen: number): number {
  return Number(BigInt.asIntN(32, pg_popcount(sign, siglen)));
}

export function hemdistsign(a: Ptr, b: Ptr, siglen: number): number {
  let i: number = 0;
  let diff: number = 0;
  let dist: number = 0;
  for (i = 0; i < siglen; i++) {
    diff = (a.$m.i8[a.$o + i] ^ b.$m.i8[b.$o + i]) & 0xff;
    // Using the popcount functions here isn't likely to win
    dist += pg_number_of_ones.$m.u8[pg_number_of_ones.$o + diff];
  }
  return dist;
}

export function hemdist(a: SignTSVector, b: SignTSVector): number {
  const siglena: number = VARSIZE(a) - 8 | 0;
  const siglenb: number = VARSIZE(b) - 8 | 0;
  if (a.flag & 0x4) {
    if (b.flag & 0x4) {
      return 0;
    } else {
      return siglenb * 8 - sizebitvec(b.$add(8), siglenb);
    }
  } else if (b.flag & 0x4) {
    return siglena * 8 - sizebitvec(a.$add(8), siglena);
  }
  return hemdistsign(a.$add(8), b.$add(8), siglena);
}

export function gtsvector_penalty(fcinfo: FunctionCallInfoBaseData): Datum {
  const origentry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value); // always ISSIGNKEY
  const newentry: GISTENTRY = DatumGetPointer(fcinfo.args[1].value);
  const penalty: Arr<number> = asArr(DatumGetPointer(fcinfo.args[2].value), "f32");
  const siglen: number = has_fn_opclass_options(fcinfo.flinfo) ? GistTsVectorOptions.of(get_fn_opclass_options(fcinfo.flinfo)).siglen : 124;
  const origval: SignTSVector = SignTSVector.of(DatumGetPointer(origentry.key));
  const newval: SignTSVector = SignTSVector.of(DatumGetPointer(newentry.key));
  const orig: Ptr = origval.$add(8);
  penalty[0] = Math.fround(0);
  if (newval.flag & 0x1) {
    const sign: Ptr = palloc(siglen);
    makesign(sign, newval, siglen);
    if (origval.flag & 0x4) {
      const siglenbit: number = siglen * 8;
      penalty[0] = Math.fround(Math.fround(siglenbit - sizebitvec(sign, siglen)) / Math.fround(siglenbit + 1));
    } else {
      penalty[0] = Math.fround(hemdistsign(sign, orig, siglen));
    }
    pfree(sign);
  } else {
    penalty[0] = Math.fround(hemdist(origval, newval));
  }
  return penalty ?? 0;
}

export function fillcache(item: CACHESIGN, key: SignTSVector, siglen: number): void {
  item.allistrue = false;
  if (key.flag & 0x1) {
    makesign(item.sign, key, siglen);
  } else if (key.flag & 0x4) {
    item.allistrue = true;
  } else {
    memcpy(item.sign, key.$add(8), siglen);
  }
}

export function comparecost(va: any, vb: any): number {
  const a: SPLITCOST = va;
  const b: SPLITCOST = vb;
  return pg_cmp_s32(a.cost, b.cost);
}

export function hemdistcache(a: CACHESIGN, b: CACHESIGN, siglen: number): number {
  if (a.allistrue) {
    if (b.allistrue) {
      return 0;
    } else {
      return siglen * 8 - sizebitvec(b.sign, siglen);
    }
  } else if (b.allistrue) {
    return siglen * 8 - sizebitvec(a.sign, siglen);
  }
  return hemdistsign(a.sign, b.sign, siglen);
}

export function gtsvector_picksplit(fcinfo: FunctionCallInfoBaseData): Datum {
  const entryvec: GistEntryVector = DatumGetPointer(fcinfo.args[0].value);
  const v: GIST_SPLITVEC = DatumGetPointer(fcinfo.args[1].value);
  const siglen: number = has_fn_opclass_options(fcinfo.flinfo) ? GistTsVectorOptions.of(get_fn_opclass_options(fcinfo.flinfo)).siglen : 124;
  let k: OffsetNumber = 0;
  let j: OffsetNumber = 0;
  let datum_l: SignTSVector = null;
  let datum_r: SignTSVector = null;
  let union_l: Ptr = null;
  let union_r: Ptr = null;
  let size_alpha: number = 0;
  let size_beta: number = 0;
  let size_waste: number = 0;
  let waste: number = -1;
  let nbytes: number = 0;
  let seed_1: OffsetNumber = 0;
  let seed_2: OffsetNumber = 0;
  let left$: Arr<OffsetNumber> = null, left = 0;
  let right$: Arr<OffsetNumber> = null, right = 0;
  let maxoff: OffsetNumber = 0;
  let ptr: Ptr = null;
  let i: number = 0;
  let cache: CACHESIGN = null;
  let cache_sign: Ptr = null;
  let costvector: SPLITCOST = null;
  maxoff = entryvec.n - 2 & 0xffff;
  nbytes = (maxoff + 2) * 2 | 0;
  v.spl_left = allocArr("u16", nbytes);
  v.spl_right = allocArr("u16", nbytes);
  cache = allocObjs(CACHESIGN, maxoff + 2);
  cache_sign = palloc(siglen * (maxoff + 2));
  for (j = 0; j < maxoff + 2; j++) {
    CACHESIGN.at(cache, j).sign = cache_sign.$add(siglen * j);
  }
  fillcache(CACHESIGN.at(cache, FirstOffsetNumber), SignTSVector.of(DatumGetPointer(entryvec.vector[1].key)), siglen);
  for (k = FirstOffsetNumber; k < maxoff; k = 1 + k & 0xffff) {
    for (j = 1 + k & 0xffff; j <= maxoff; j = 1 + j & 0xffff) {
      if (k === FirstOffsetNumber) {
        fillcache(CACHESIGN.at(cache, j), SignTSVector.of(DatumGetPointer(entryvec.vector[j].key)), siglen);
      }
      size_waste = hemdistcache(CACHESIGN.at(cache, j), CACHESIGN.at(cache, k), siglen);
      if (size_waste > waste) {
        waste = size_waste;
        seed_1 = k;
        seed_2 = j;
      }
    }
  }
  left$ = v.spl_left, left = 0;
  v.spl_nleft = 0;
  right$ = v.spl_right, right = 0;
  v.spl_nright = 0;
  if (seed_1 === 0 || seed_2 === 0) {
    seed_1 = 1;
    seed_2 = 2;
  }
  // seed_2 can be the last entry, so fill its cache first
  maxoff = 1 + maxoff & 0xffff;
  fillcache(CACHESIGN.at(cache, maxoff), SignTSVector.of(DatumGetPointer(entryvec.vector[maxoff].key)), siglen);
  // form initial ..
  datum_l = gtsvector_alloc(SIGNKEY | (CACHESIGN.at(cache, seed_1).allistrue ? ALLISTRUE : 0), siglen, CACHESIGN.at(cache, seed_1).sign);
  datum_r = gtsvector_alloc(SIGNKEY | (CACHESIGN.at(cache, seed_2).allistrue ? ALLISTRUE : 0), siglen, CACHESIGN.at(cache, seed_2).sign);
  union_l = datum_l.$add(8);
  union_r = datum_r.$add(8);
  // sort before ...
  costvector = allocObjs(SPLITCOST, maxoff);
  for (j = FirstOffsetNumber; j <= maxoff; j = 1 + j & 0xffff) {
    SPLITCOST.at(costvector, j - 1).pos = j;
    size_alpha = hemdistcache(CACHESIGN.at(cache, seed_1), CACHESIGN.at(cache, j), siglen);
    size_beta = hemdistcache(CACHESIGN.at(cache, seed_2), CACHESIGN.at(cache, j), siglen);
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
    if ((datum_l.flag & 0x4) !== 0 || CACHESIGN.at(cache, j).allistrue) {
      if ((datum_l.flag & 0x4) !== 0 && CACHESIGN.at(cache, j).allistrue) {
        size_alpha = 0;
      } else {
        size_alpha = siglen * 8 - sizebitvec(CACHESIGN.at(cache, j).allistrue ? datum_l.$add(8) : CACHESIGN.at(cache, j).sign, siglen);
      }
    } else {
      size_alpha = hemdistsign(CACHESIGN.at(cache, j).sign, datum_l.$add(8), siglen);
    }
    if ((datum_r.flag & 0x4) !== 0 || CACHESIGN.at(cache, j).allistrue) {
      if ((datum_r.flag & 0x4) !== 0 && CACHESIGN.at(cache, j).allistrue) {
        size_beta = 0;
      } else {
        size_beta = siglen * 8 - sizebitvec(CACHESIGN.at(cache, j).allistrue ? datum_r.$add(8) : CACHESIGN.at(cache, j).sign, siglen);
      }
    } else {
      size_beta = hemdistsign(CACHESIGN.at(cache, j).sign, datum_r.$add(8), siglen);
    }
    if (size_alpha < size_beta + -((v.spl_nleft - v.spl_nright) * (v.spl_nleft - v.spl_nright) * (v.spl_nleft - v.spl_nright)) * 0.1) {
      if ((datum_l.flag & 0x4) !== 0 || CACHESIGN.at(cache, j).allistrue) {
        if ((datum_l.flag & 0x4) === 0) {
          memset(datum_l.$add(8), 0xff, siglen);
        }
      } else {
        ptr = CACHESIGN.at(cache, j).sign;
        for (i = 0; i < siglen; i++) {
          union_l.$m.i8[union_l.$o + i] |= ptr.$m.i8[ptr.$o + i];
        }
      }
      left$[left++] = j;
      v.spl_nleft++;
    } else {
      if ((datum_r.flag & 0x4) !== 0 || CACHESIGN.at(cache, j).allistrue) {
        if ((datum_r.flag & 0x4) === 0) {
          memset(datum_r.$add(8), 0xff, siglen);
        }
      } else {
        ptr = CACHESIGN.at(cache, j).sign;
        for (i = 0; i < siglen; i++) {
          union_r.$m.i8[union_r.$o + i] |= ptr.$m.i8[ptr.$o + i];
        }
      }
      right$[right++] = j;
      v.spl_nright++;
    }
  }
  right$[right] = left$[left] = FirstOffsetNumber;
  v.spl_ldatum = datum_l ?? 0;
  v.spl_rdatum = datum_r ?? 0;
  return v ?? 0;
}

/**
 * Formerly, gtsvector_consistent was declared in pg_proc.h with arguments
 * that did not match the documented conventions for GiST support functions.
 * We fixed that, but we still need a pg_proc entry with the old signature
 * to support reloading pre-9.6 contrib/tsearch2 opclass declarations.
 * This compatibility function should go away eventually.
 */
export function gtsvector_consistent_oldsig(fcinfo: FunctionCallInfoBaseData): Datum {
  return gtsvector_consistent(fcinfo);
}

export function gtsvector_options(fcinfo: FunctionCallInfoBaseData): Datum {
  const relopts: local_relopts = DatumGetPointer(fcinfo.args[0].value);
  init_local_reloptions(relopts, GistTsVectorOptions.$size);
  add_local_int_reloption(relopts, $("siglen"), $("signature length"), SIGLEN_DEFAULT, 1, SIGLEN_MAX, 4 /* siglen */);
  return 0;
}
