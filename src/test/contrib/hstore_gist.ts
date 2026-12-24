// contrib/hstore/hstore_gist.c
import { add_local_int_reloption, init_local_reloptions } from '../../backend/access/common/reloptions.ts';
import { deconstruct_array_builtin } from '../../backend/utils/adt/arrayfuncs.ts';
import { errcode, errmsg } from '../../backend/utils/error/elog.ts';
import { get_fn_opclass_options, has_fn_opclass_options, pg_detoast_datum, pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { pg_crc32_table } from '../../backend/utils/hash/pg_crc.ts';
import { GISTENTRY } from '../../include/access/gist.ts';
import { VARHDRSZ } from '../../include/c.ts';
import { TEXTOID } from '../../include/catalog/pg_type_d.ts';
import { pg_cmp_s32 } from '../../include/common/int.inline.ts';
import { Pg_finfo_record } from '../../include/fmgr.ts';
import { FirstOffsetNumber } from '../../include/storage/off.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, allocArr, allocObjs, allocator, asArr, asObj, asView, elemAt, memOf, memcpy, memset, offOf, reserve, reserved, setArr, struct, toInt8 } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetPointer, DatumGetUInt16, SET_VARSIZE, VARDATA, VARDATA_ANY, VARSIZE, VARSIZE_ANY_EXHDR } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { abs } from '../../runtime/libc.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import { HEntry, HStore, HStoreContainsStrategyNumber, HStoreExistsAllStrategyNumber, HStoreExistsAnyStrategyNumber, HStoreExistsStrategyNumber, HStoreOldContainsStrategyNumber } from './hstore.ts';
import { hstoreUpgrade } from './hstore_compat.ts';
import type { GIST_SPLITVEC, GistEntryVector } from '../../include/access/gist.ts';
import type { local_relopts } from '../../include/access/reloptions.ts';
import type { StrategyNumber } from '../../include/access/stratnum.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { OffsetNumber } from '../../include/storage/off.ts';
import type { pg_crc32 } from '../../include/utils/pg_crc.ts';

export const ALLISTRUE = 4;
export const SIGLEN_DEFAULT = 16;
export const SIGLEN_MAX = 2024;

/** gist_hstore_ops opclass options */
export class GistHstoreOptions extends Struct {
  /** varlena header (do not touch directly!) */
  vl_len_: number = 0;
  /** signature length in bytes */
  siglen: number = 0;
  $copy(s: any): void { this.vl_len_ = s.vl_len_; this.siglen = s.siglen; }
  $clear(): void { this.vl_len_ = 0; this.siglen = 0; }
  static at(p: GistHstoreOptions, i: number): GistHstoreOptions { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["vl_len_", 0, "i32", 0], ["siglen", 4, "i32", 0]];
}

export class GISTTYPE extends View {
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
  static of(p: any): GISTTYPE { return p === null || p.constructor === GISTTYPE ? p : p.$m !== undefined ? new GISTTYPE(p.$m, p.$o) : asView(GISTTYPE, p); }
  static at(p: Ptr, i: number): GISTTYPE { return new GISTTYPE(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): GISTTYPE { return new GISTTYPE(p.$m, p.$o + n); }
  static alloc(n: number = 8): GISTTYPE { const o = reserve(n); return new GISTTYPE(reserved, o); }
  static palloc(n: number = 8): GISTTYPE { const o = allocator.take(allocator.current(), n); return new GISTTYPE(reserved, o); }
  static $size = 8;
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
const $c = 'hstore_gist.c';

// gist_hstore_ops opclass options

// varlena header (do not touch directly!)

// signature length in bytes

// bigint defines

// beware of multiple evaluation of arguments to these macros!

// varlena header (do not touch directly!)

/** shorthand for calculating CRC-32 of a single chunk of data. */
export function crc32_sz(buf: Ptr, size: number): pg_crc32 {
  let crc: pg_crc32 = 0;
  crc = 0xffffffff;
  {
    let __data$: Mem = memOf(buf), __data = offOf(buf);
    let __len: number = size >>> 0;
    while (__len-- > 0) {
      const __tab_index: number = ((crc | 0) ^ __data$.u8[__data++]) & 0xff;
      crc = (pg_crc32_table[__tab_index] ^ crc >>> 8) >>> 0;
    }
  }
  crc = (crc ^ 0xffffffff) >>> 0;
  return crc;
}

let pg_finfo_ghstore_in$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_ghstore_in(): Pg_finfo_record {
  return pg_finfo_ghstore_in$my_finfo;
}

let pg_finfo_ghstore_out$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_ghstore_out(): Pg_finfo_record {
  return pg_finfo_ghstore_out$my_finfo;
}

export function ghstore_in(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 100, 'ghstore_in')(errcode(1088), errmsg("cannot accept a value of type %s", "ghstore"));
  return 0; // keep compiler quiet
}

export function ghstore_out(fcinfo: FunctionCallInfoBaseData): Datum {
  throw ereport(21, $c, 110, 'ghstore_out')(errcode(1088), errmsg("cannot display a value of type %s", "ghstore"));
  return 0; // keep compiler quiet
}

export function ghstore_alloc(allistrue: boolean, siglen: number, sign: Ptr): GISTTYPE {
  const flag: number = allistrue ? ALLISTRUE : 0;
  const size: number = 8 + (flag & 0x4 ? 0 : siglen) | 0;
  const res: GISTTYPE = GISTTYPE.palloc(size);
  SET_VARSIZE(res, size);
  res.flag = flag;
  if (!allistrue) {
    if (sign) {
      memcpy(res.$add(8), sign, siglen);
    } else {
      memset(res.$add(8), 0, siglen);
    }
  }
  return res;
}

let pg_finfo_ghstore_consistent$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_ghstore_consistent(): Pg_finfo_record {
  return pg_finfo_ghstore_consistent$my_finfo;
}

let pg_finfo_ghstore_compress$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_ghstore_compress(): Pg_finfo_record {
  return pg_finfo_ghstore_compress$my_finfo;
}

let pg_finfo_ghstore_decompress$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_ghstore_decompress(): Pg_finfo_record {
  return pg_finfo_ghstore_decompress$my_finfo;
}

let pg_finfo_ghstore_penalty$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_ghstore_penalty(): Pg_finfo_record {
  return pg_finfo_ghstore_penalty$my_finfo;
}

let pg_finfo_ghstore_picksplit$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_ghstore_picksplit(): Pg_finfo_record {
  return pg_finfo_ghstore_picksplit$my_finfo;
}

let pg_finfo_ghstore_union$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_ghstore_union(): Pg_finfo_record {
  return pg_finfo_ghstore_union$my_finfo;
}

let pg_finfo_ghstore_same$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_ghstore_same(): Pg_finfo_record {
  return pg_finfo_ghstore_same$my_finfo;
}

let pg_finfo_ghstore_options$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_ghstore_options(): Pg_finfo_record {
  return pg_finfo_ghstore_options$my_finfo;
}

export function ghstore_compress(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value);
  const siglen: number = (has_fn_opclass_options(fcinfo.flinfo) ? asObj(GistHstoreOptions, get_fn_opclass_options(fcinfo.flinfo)).siglen : 16) | 0;
  let retval: GISTENTRY = entry;
  if (entry.leafkey) {
    const res: GISTTYPE = ghstore_alloc(false, siglen, null);
    const val: HStore = hstoreUpgrade(entry.key);
    const hsent: HEntry = HEntry.of(HStore.at(val, 1));
    const ptr: Ptr = HEntry.at(HEntry.of(HStore.at(val, 1)), Math.imul(val.size_ & 0xfffffff, 2) >>> 0);
    const count: number = val.size_ & 0xfffffff | 0;
    let i: number = 0;
    for (i = 0; i < count; ++i) {
      let h: number = 0;
      h = crc32_sz(ptr.$add((HEntry.at(hsent, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(hsent, 2 * i), -1).entry & 0x3fffffff), ((HEntry.at(hsent, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(hsent, 2 * i).entry & 0x3fffffff : ((HEntry.at(hsent, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(hsent, 2 * i), -1).entry & 0x3fffffff)) >>> 0) | 0) | 0;
      res.$add(8 + (((h >>> 0) % (siglen * 8 >>> 0) / 8) >>> 0 | 0)).$put(0, toInt8(res.$add(8 + (((h >>> 0) % (siglen * 8 >>> 0) / 8) >>> 0 | 0)).$i8(0) | 0x1 << (h >>> 0) % (siglen * 8 >>> 0) % 8));
      if (!((HEntry.at(hsent, 2 * i + 1).entry & 0x40000000) !== 0)) {
        h = crc32_sz(ptr.$add((HEntry.at(hsent, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(hsent, 2 * i + 1), -1).entry & 0x3fffffff), ((HEntry.at(hsent, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(hsent, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(hsent, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(hsent, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) | 0) | 0;
        res.$add(8 + (((h >>> 0) % (siglen * 8 >>> 0) / 8) >>> 0 | 0)).$put(0, toInt8(res.$add(8 + (((h >>> 0) % (siglen * 8 >>> 0) / 8) >>> 0 | 0)).$i8(0) | 0x1 << (h >>> 0) % (siglen * 8 >>> 0) % 8));
      }
    }
    retval = new GISTENTRY();
    retval.key = res ?? 0;
    retval.rel = entry.rel;
    retval.page = entry.page;
    retval.offset = entry.offset;
    retval.leafkey = false;
  } else if ((GISTTYPE.of(DatumGetPointer(entry.key)).flag & 0x4) === 0) {
    let i: number = 0;
    let res: GISTTYPE = null;
    const sign: Ptr = DatumGetPointer(entry.key).$add(8);
    for (i = 0; i < siglen; i++) {
      if ((sign.$m.i8[sign.$o + i] & 0xff) !== 0xff) {
        return retval ?? 0;
      }
    }
    res = ghstore_alloc(true, siglen, null);
    retval = new GISTENTRY();
    retval.key = res ?? 0;
    retval.rel = entry.rel;
    retval.page = entry.page;
    retval.offset = entry.offset;
    retval.leafkey = false;
  }
  return retval ?? 0;
}

/**
 * Since type ghstore isn't toastable (and doesn't need to be),
 * this function can be a no-op.
 */
export function ghstore_decompress(fcinfo: FunctionCallInfoBaseData): Datum {
  return DatumGetPointer(fcinfo.args[0].value) ?? 0;
}

export function ghstore_same(fcinfo: FunctionCallInfoBaseData): Datum {
  const a: GISTTYPE = GISTTYPE.of(DatumGetPointer(fcinfo.args[0].value));
  const b: GISTTYPE = GISTTYPE.of(DatumGetPointer(fcinfo.args[1].value));
  const result: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[2].value), "bool");
  const siglen: number = (has_fn_opclass_options(fcinfo.flinfo) ? asObj(GistHstoreOptions, get_fn_opclass_options(fcinfo.flinfo)).siglen : 16) | 0;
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
  return result ?? 0;
}

export function sizebitvec(sign: Ptr, siglen: number): number {
  let size: number = 0;
  let i: number = 0;
  for (i = 0; i < siglen; i++) {
    size += (sign.$m.i8[sign.$o] >> 0 & 0x1) + (sign.$m.i8[sign.$o] >> 1 & 0x1) + (sign.$m.i8[sign.$o] >> 2 & 0x1) + (sign.$m.i8[sign.$o] >> 3 & 0x1) + (sign.$m.i8[sign.$o] >> 4 & 0x1) + (sign.$m.i8[sign.$o] >> 5 & 0x1) + (sign.$m.i8[sign.$o] >> 6 & 0x1) + (sign.$m.i8[sign.$o] >> 7 & 0x1);
    sign = sign.$add(1);
  }
  return size;
}

export function hemdistsign(a: Ptr, b: Ptr, siglen: number): number {
  let i: number = 0;
  let dist: number = 0;
  for (i = 0; i < siglen * 8; i++) {
    if ((a.$add(Math.trunc(i / 8)).$i8(0) >> i % 8 & 0x1) !== (b.$add(Math.trunc(i / 8)).$i8(0) >> i % 8 & 0x1)) {
      dist++;
    }
  }
  return dist;
}

export function hemdist(a: GISTTYPE, b: GISTTYPE, siglen: number): number {
  if (a.flag & 0x4) {
    if (b.flag & 0x4) {
      return 0;
    } else {
      return siglen * 8 - sizebitvec(b.$add(8), siglen);
    }
  } else if (b.flag & 0x4) {
    return siglen * 8 - sizebitvec(a.$add(8), siglen);
  }
  return hemdistsign(a.$add(8), b.$add(8), siglen);
}

export function unionkey(sbase: Ptr, add: GISTTYPE, siglen: number): number {
  let i: number = 0;
  const sadd: Ptr = add.$add(8);
  if (add.flag & 0x4) {
    return 1;
  }
  for (i = 0; i < siglen; i++) {
    sbase.$m.i8[sbase.$o + i] |= sadd.$m.i8[sadd.$o + i];
  }
  return 0;
}

export function ghstore_union(fcinfo: FunctionCallInfoBaseData): Datum {
  const entryvec: GistEntryVector = DatumGetPointer(fcinfo.args[0].value);
  const len: number = entryvec.n;
  const size: Arr<number> = asArr(DatumGetPointer(fcinfo.args[1].value), "i32");
  const siglen: number = (has_fn_opclass_options(fcinfo.flinfo) ? asObj(GistHstoreOptions, get_fn_opclass_options(fcinfo.flinfo)).siglen : 16) | 0;
  let i: number = 0;
  const result: GISTTYPE = ghstore_alloc(false, siglen, null);
  const base: Ptr = result.$add(8);
  for (i = 0; i < len; i++) {
    if (unionkey(base, GISTTYPE.of(DatumGetPointer(entryvec.vector[i].key)), siglen)) {
      result.flag |= ALLISTRUE;
      SET_VARSIZE(result, 8);
      break;
    }
  }
  size[0] = VARSIZE(result) | 0;
  return result ?? 0;
}

export function ghstore_penalty(fcinfo: FunctionCallInfoBaseData): Datum {
  const origentry: GISTENTRY = DatumGetPointer(fcinfo.args[0].value); // always ISSIGNKEY
  const newentry: GISTENTRY = DatumGetPointer(fcinfo.args[1].value);
  const penalty: Arr<number> = asArr(DatumGetPointer(fcinfo.args[2].value), "f32");
  const siglen: number = (has_fn_opclass_options(fcinfo.flinfo) ? asObj(GistHstoreOptions, get_fn_opclass_options(fcinfo.flinfo)).siglen : 16) | 0;
  const origval: GISTTYPE = GISTTYPE.of(DatumGetPointer(origentry.key));
  const newval: GISTTYPE = GISTTYPE.of(DatumGetPointer(newentry.key));
  penalty[0] = Math.fround(hemdist(origval, newval, siglen));
  return penalty ?? 0;
}

export function comparecost(a: any, b: any): number {
  return pg_cmp_s32(a.cost, b.cost);
}

export function ghstore_picksplit(fcinfo: FunctionCallInfoBaseData): Datum {
  const entryvec: GistEntryVector = DatumGetPointer(fcinfo.args[0].value);
  let maxoff: OffsetNumber = entryvec.n - 2 & 0xffff;
  const v: GIST_SPLITVEC = DatumGetPointer(fcinfo.args[1].value);
  const siglen: number = (has_fn_opclass_options(fcinfo.flinfo) ? asObj(GistHstoreOptions, get_fn_opclass_options(fcinfo.flinfo)).siglen : 16) | 0;
  let k: OffsetNumber = 0;
  let j: OffsetNumber = 0;
  let datum_l: GISTTYPE = null;
  let datum_r: GISTTYPE = null;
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
  let ptr: Ptr = null;
  let i: number = 0;
  let costvector: SPLITCOST = null;
  let _k: GISTTYPE = null;
  let _j: GISTTYPE = null;
  nbytes = (maxoff + 2) * 2 | 0;
  v.spl_left = allocArr("u16", nbytes);
  v.spl_right = allocArr("u16", nbytes);
  for (k = FirstOffsetNumber; k < maxoff; k = 1 + k & 0xffff) {
    _k = GISTTYPE.of(DatumGetPointer(entryvec.vector[k].key));
    for (j = 1 + k & 0xffff; j <= maxoff; j = 1 + j & 0xffff) {
      size_waste = hemdist(_k, GISTTYPE.of(DatumGetPointer(entryvec.vector[j].key)), siglen);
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
  // form initial ..
  datum_l = ghstore_alloc((GISTTYPE.of(DatumGetPointer(entryvec.vector[seed_1].key)).flag & 0x4) !== 0, siglen, GISTTYPE.of(DatumGetPointer(entryvec.vector[seed_1].key)).$add(8));
  datum_r = ghstore_alloc((GISTTYPE.of(DatumGetPointer(entryvec.vector[seed_2].key)).flag & 0x4) !== 0, siglen, GISTTYPE.of(DatumGetPointer(entryvec.vector[seed_2].key)).$add(8));
  maxoff = 1 + maxoff & 0xffff;
  // sort before ...
  costvector = allocObjs(SPLITCOST, maxoff);
  for (j = FirstOffsetNumber; j <= maxoff; j = 1 + j & 0xffff) {
    SPLITCOST.at(costvector, j - 1).pos = j;
    _j = GISTTYPE.of(DatumGetPointer(entryvec.vector[j].key));
    size_alpha = hemdist(datum_l, _j, siglen);
    size_beta = hemdist(datum_r, _j, siglen);
    SPLITCOST.at(costvector, j - 1).cost = abs(size_alpha - size_beta);
  }
  pg_qsort(costvector, maxoff, SPLITCOST.$size, comparecost);
  union_l = datum_l.$add(8);
  union_r = datum_r.$add(8);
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
    _j = GISTTYPE.of(DatumGetPointer(entryvec.vector[j].key));
    size_alpha = hemdist(datum_l, _j, siglen);
    size_beta = hemdist(datum_r, _j, siglen);
    if (size_alpha < size_beta + -((v.spl_nleft - v.spl_nright) * (v.spl_nleft - v.spl_nright) * (v.spl_nleft - v.spl_nright)) * 0.0001) {
      if ((datum_l.flag & 0x4) !== 0 || (_j.flag & 0x4) !== 0) {
        if ((datum_l.flag & 0x4) === 0) {
          memset(union_l, 0xff, siglen);
        }
      } else {
        ptr = _j.$add(8);
        for (i = 0; i < siglen; i++) {
          union_l.$m.i8[union_l.$o + i] |= ptr.$m.i8[ptr.$o + i];
        }
      }
      left$[left++] = j;
      v.spl_nleft++;
    } else {
      if ((datum_r.flag & 0x4) !== 0 || (_j.flag & 0x4) !== 0) {
        if ((datum_r.flag & 0x4) === 0) {
          memset(union_r, 0xff, siglen);
        }
      } else {
        ptr = _j.$add(8);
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

export function ghstore_consistent(fcinfo: FunctionCallInfoBaseData): Datum {
  const entry: GISTTYPE = GISTTYPE.of(DatumGetPointer(DatumGetPointer(fcinfo.args[0].value).key));
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[2].value);
  const recheck: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[4].value), "bool");
  const siglen: number = (has_fn_opclass_options(fcinfo.flinfo) ? asObj(GistHstoreOptions, get_fn_opclass_options(fcinfo.flinfo)).siglen : 16) | 0;
  let res: boolean = true;
  let sign: Ptr = null;
  // All cases served by this function are inexact
  recheck[0] = true;
  if (entry.flag & 0x4) {
    return BoolGetDatum(true);
  }
  sign = entry.$add(8);
  if (strategy === HStoreContainsStrategyNumber || strategy === HStoreOldContainsStrategyNumber) {
    const query: HStore = hstoreUpgrade(fcinfo.args[1].value);
    const qe: HEntry = HEntry.of(HStore.at(query, 1));
    const qv: Ptr = HEntry.at(HEntry.of(HStore.at(query, 1)), Math.imul(query.size_ & 0xfffffff, 2) >>> 0);
    const count: number = query.size_ & 0xfffffff | 0;
    let i: number = 0;
    for (i = 0; res && i < count; ++i) {
      let crc: number = crc32_sz(qv.$add((HEntry.at(qe, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(qe, 2 * i), -1).entry & 0x3fffffff), ((HEntry.at(qe, 2 * i).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(qe, 2 * i).entry & 0x3fffffff : ((HEntry.at(qe, 2 * i).entry & 0x3fffffff) - (HEntry.at(HEntry.at(qe, 2 * i), -1).entry & 0x3fffffff)) >>> 0) | 0) | 0;
      if (sign.$add(((crc >>> 0) % (siglen * 8 >>> 0) / 8) >>> 0 | 0).$i8(0) >> (crc >>> 0) % (siglen * 8 >>> 0) % 8 & 0x1) {
        if (!((HEntry.at(qe, 2 * i + 1).entry & 0x40000000) !== 0)) {
          crc = crc32_sz(qv.$add((HEntry.at(qe, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? 0 : HEntry.at(HEntry.at(qe, 2 * i + 1), -1).entry & 0x3fffffff), ((HEntry.at(qe, 2 * i + 1).entry & 0x80000000) >>> 0 !== 0 ? HEntry.at(qe, 2 * i + 1).entry & 0x3fffffff : ((HEntry.at(qe, 2 * i + 1).entry & 0x3fffffff) - (HEntry.at(HEntry.at(qe, 2 * i + 1), -1).entry & 0x3fffffff)) >>> 0) | 0) | 0;
          if ((sign.$add(((crc >>> 0) % (siglen * 8 >>> 0) / 8) >>> 0 | 0).$i8(0) >> (crc >>> 0) % (siglen * 8 >>> 0) % 8 & 0x1) === 0) {
            res = false;
          }
        }
      } else {
        res = false;
      }
    }
  } else if (strategy === HStoreExistsStrategyNumber) {
    const query: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
    const crc: number = crc32_sz(VARDATA_ANY(query), VARSIZE_ANY_EXHDR(query) | 0) | 0;
    res = sign.$add(((crc >>> 0) % (siglen * 8 >>> 0) / 8) >>> 0 | 0).$i8(0) >> (crc >>> 0) % (siglen * 8 >>> 0) % 8 & 0x1 ? true : false;
  } else if (strategy === HStoreExistsAllStrategyNumber) {
    const query: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
    const key_datums = [null] as Arr<Arr<Datum>>;
    const key_nulls = [null] as Arr<Arr<boolean>>;
    const key_count = [0];
    let i: number = 0;
    deconstruct_array_builtin(query, TEXTOID, key_datums, key_nulls, key_count);
    for (i = 0; res && i < key_count[0]; ++i) {
      let crc: number = 0;
      if (key_nulls[0][i]) {
        continue;
      }
      crc = crc32_sz(VARDATA(DatumGetPointer(key_datums[0][i])), VARSIZE(DatumGetPointer(key_datums[0][i])) - VARHDRSZ | 0) | 0;
      if ((sign.$add(((crc >>> 0) % (siglen * 8 >>> 0) / 8) >>> 0 | 0).$i8(0) >> (crc >>> 0) % (siglen * 8 >>> 0) % 8 & 0x1) === 0) {
        res = false;
      }
    }
  } else if (strategy === HStoreExistsAnyStrategyNumber) {
    const query: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
    const key_datums = [null] as Arr<Arr<Datum>>;
    const key_nulls = [null] as Arr<Arr<boolean>>;
    const key_count = [0];
    let i: number = 0;
    deconstruct_array_builtin(query, TEXTOID, key_datums, key_nulls, key_count);
    res = false;
    for (i = 0; !res && i < key_count[0]; ++i) {
      let crc: number = 0;
      if (key_nulls[0][i]) {
        continue;
      }
      crc = crc32_sz(VARDATA(DatumGetPointer(key_datums[0][i])), VARSIZE(DatumGetPointer(key_datums[0][i])) - VARHDRSZ | 0) | 0;
      if (sign.$add(((crc >>> 0) % (siglen * 8 >>> 0) / 8) >>> 0 | 0).$i8(0) >> (crc >>> 0) % (siglen * 8 >>> 0) % 8 & 0x1) {
        res = true;
      }
    }
  } else {
    throw elog(21, $c, 609, 'ghstore_consistent')("Unsupported strategy number: %d", strategy);
  }
  return BoolGetDatum(res);
}

export function ghstore_options(fcinfo: FunctionCallInfoBaseData): Datum {
  const relopts: local_relopts = DatumGetPointer(fcinfo.args[0].value);
  init_local_reloptions(relopts, GistHstoreOptions.$size);
  add_local_int_reloption(relopts, $("siglen"), $("signature length in bytes"), SIGLEN_DEFAULT, 1, SIGLEN_MAX, 4 /* siglen */);
  return 0;
}
