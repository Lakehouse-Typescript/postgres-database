// bytea.c
//   Functions for the bytea type.
//
// Portions Copyright (c) 2025-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/utils/adt/bytea.c
import { toast_raw_datum_size } from '../../access/common/detoast.ts';
import { AggCheckCallContext } from '../../executor/nodeAgg.ts';
import { addHyperLogLog, estimateHyperLogLog, initHyperLogLog } from '../../lib/hyperloglog.ts';
import { pq_copymsgbytes } from '../../libpq/pqformat.ts';
import { hex_decode_safe, hex_encode } from './encode.ts';
import { int2send, int4send } from './int.ts';
import { int8send } from './int8.ts';
import { uuid_send } from './uuid.ts';
import { errcode, errdetail, errmsg, errmsg_internal } from '../error/elog.ts';
import { DirectFunctionCall1Coll, pg_detoast_datum_copy, pg_detoast_datum_packed, pg_detoast_datum_slice } from '../fmgr/fmgr.ts';
import { ssup_datum_unsigned_cmp, trace_sort } from '../sort/tuplesort.ts';
import { appendBinaryStringInfo, makeStringInfo } from '../../../common/stringinfo.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { hash_any, hash_uint32 } from '../../../include/common/hashfn.inline.ts';
import { hyperLogLogState } from '../../../include/lib/hyperloglog.ts';
import { BITS_PER_BYTE, PG_CACHE_LINE_SIZE } from '../../../include/pg_config_manual.ts';
import { pg_popcount } from '../../../include/port/pg_bitutils.inline.ts';
import { pg_bswap64 } from '../../../include/port/pg_bswap.inline.ts';
import { BYTEA_OUTPUT_ESCAPE, BYTEA_OUTPUT_HEX } from '../../../include/utils/bytea.ts';
import { MaxAllocSize } from '../../../include/utils/memutils.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { UUID_LEN, pg_uuid_t } from '../../../include/utils/uuid.ts';
import { UUIDPGetDatum } from '../../../include/utils/uuid.inline.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, bare, bytesOf, elemAt, memOf, memcmp, memcpy, memset, newBytes, offOf, ptrTo, samePtr, sizeof, toInt16, toInt8 } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetCString, DatumGetInt32, DatumGetInt64, DatumGetPointer, DatumGetUInt32, DatumGetUInt64, Int16GetDatum, Int32GetDatum, Int64GetDatum, SET_VARSIZE, UInt64GetDatum, VARDATA, VARDATA_ANY, VARSIZE, VARSIZE_ANY_EXHDR, keyHash, shortKey } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { SortSupportData } from '../../../include/utils/sortsupport.ts';

export class ByteaSortSupport extends bare(hyperLogLogState) {
  /** Full key cardinality state */
  full_card: hyperLogLogState = new hyperLogLogState();
  /** Required cardinality proportion */
  prop_card: number = 0;
  constructor() { super(); this.registerWidth = 0; this.nRegisters = 0; this.alphaMM = 0; this.hashesArr = null; this.arrSize = 0; }
  $copy(s: any): void { super.$copy(s); this.full_card.$set(s.full_card); this.prop_card = s.prop_card; }
  $clear(): void { super.$clear(); this.full_card.$zero(); this.prop_card = 0; }
  static at(p: ByteaSortSupport, i: number): ByteaSortSupport { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["full_card", 40, "obj", 0, () => hyperLogLogState], ["prop_card", 80, "f64", 0]];
}

/** For error reports. */
const $c = 'bytea.c';

// GUC variable
export let bytea_output: number = BYTEA_OUTPUT_HEX;
export function set_bytea_output(v: number): number { return (bytea_output = v); }

// Abbreviated key cardinality state

// Full key cardinality state

// Required cardinality proportion

// Static function declarations for sort support

/**
 * bytea_catenate
 * Guts of byteacat(), broken out so it can be used by other functions
 *
 * Arguments can be in short-header form, but not compressed or out-of-line
 */
export function bytea_catenate(t1: Ptr, t2: Ptr): Ptr {
  let result: Ptr = null;
  let len1: number = 0;
  let len2: number = 0;
  let len: number = 0;
  let ptr: Ptr = null;
  len1 = VARSIZE_ANY_EXHDR(t1) | 0;
  len2 = VARSIZE_ANY_EXHDR(t2) | 0;
  // paranoia ... probably should throw error instead?
  if (len1 < 0) {
    len1 = 0;
  }
  if (len2 < 0) {
    len2 = 0;
  }
  len = len1 + len2 + VARHDRSZ;
  result = palloc(len);
  // Set size of result string...
  SET_VARSIZE(result, len);
  // Fill data field of result string...
  ptr = VARDATA(result);
  if (len1 > 0) {
    memcpy(ptr, VARDATA_ANY(t1), len1);
  }
  if (len2 > 0) {
    memcpy(ptr.$add(len1), VARDATA_ANY(t2), len2);
  }
  return result;
}

export function bytea_substring(str: Datum, S: number, L: number, length_not_specified: boolean): Ptr {
  let $n: number;
  let S1: number = 0; // adjusted start position
  let L1: number = 0; // adjusted substring length
  let E: number = 0; // end position
  // The logic here should generally match text_substring().
  S1 = S > 1 ? S : 1;
  if (length_not_specified) {
    // Not passed a length - DatumGetByteaPSlice() grabs everything to the
    // end of the string if we pass it a negative value for length.
    L1 = -1;
  } else if (L < 0) {
    // SQL99 says to throw an error for E < S, i.e., negative length
    throw ereport(21, $c, 123, 'bytea_substring')(errcode(17039490), errmsg("negative substring length not allowed"));
    L1 = -1; // silence stupider compilers
  } else if (($n = S + L) !== (E = $n | 0)) {
    // L could be large enough for S + L to overflow, in which case the
    // substring must run to end of string.
    L1 = -1;
  } else {
    // A zero or negative value for the end position can happen if the
    // start was negative or one. SQL99 says to return a zero-length
    // string.
    if (E < 1) {
      return pg_detoast_datum_packed(DatumGetPointer(DirectFunctionCall1Coll(byteain, 0, CStringGetDatum($("")))));
    }
    L1 = E - S1;
  }
  // If the start position is past the end of the string, SQL99 says to
  // return a zero-length string -- DatumGetByteaPSlice() will do that for
  // us.  We need only convert S1 to zero-based starting position.
  return pg_detoast_datum_slice(DatumGetPointer(str), S1 - 1, L1);
}

export function bytea_overlay(t1: Ptr, t2: Ptr, sp: number, sl: number): Ptr {
  let $n: number;
  let result: Ptr = null;
  let s1: Ptr = null;
  let s2: Ptr = null;
  let sp_pl_sl: number = 0;
  // Check for possible integer-overflow cases.  For negative sp, throw a
  // "substring length" error because that's what should be expected
  // according to the spec's definition of OVERLAY().
  if (sp <= 0) {
    throw ereport(21, $c, 171, 'bytea_overlay')(errcode(17039490), errmsg("negative substring length not allowed"));
  }
  if (($n = sp + sl) !== (sp_pl_sl = $n | 0)) {
    throw ereport(21, $c, 175, 'bytea_overlay')(errcode(50331778), errmsg("integer out of range"));
  }
  s1 = bytea_substring(t1 ?? 0, 1, sp - 1, false);
  s2 = bytea_substring(t1 ?? 0, sp_pl_sl, -1, true);
  result = bytea_catenate(s1, t2);
  result = bytea_catenate(result, s2);
  return result;
}

// USER I/O ROUTINES                             *

/**
 *   byteain      - converts from printable representation of byte array
 *
 *   Non-printable characters must be passed as '\nnn' (octal) and are
 *   converted to internal form.  '\' must be passed as '\\'.
 */
export function byteain(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const inputText: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  const len: number = strlen(inputText);
  let bc: number = 0;
  let tp$: Mem = null, tp = 0;
  let rp$: Mem = null, rp = 0;
  let result: Ptr = null;
  // Recognize hex input
  if (inputText.$m.i8[inputText.$o] === 92 /* '\' */ && inputText.$m.i8[inputText.$o + 1] === 120 /* 'x' */) {
    bc = Math.trunc((len - 2) / 2) + VARHDRSZ; // maximum possible length
    result = palloc(bc);
    bc = Number(hex_decode_safe(inputText.$add(2), len - 2, VARDATA(result), escontext));
    SET_VARSIZE(result, bc + VARHDRSZ); // actual length
    return result ?? 0;
  }
  // Else, it's the traditional escaped style
  result = palloc(len + VARHDRSZ); // maximum possible length
  tp$ = memOf(inputText), tp = offOf(inputText);
  rp$ = memOf($tmp = VARDATA(result)), rp = offOf($tmp);
  while (tp$.i8[tp] !== 0 /* \x0 */) {
    if (tp$.i8[tp] !== 92 /* '\' */) {
      rp$.i8[rp++] = tp$.i8[tp++];
    } else if (tp$.i8[tp + 1] >= 48 /* '0' */ && tp$.i8[tp + 1] <= 51 /* '3' */ && (tp$.i8[tp + 2] >= 48 /* '0' */ && tp$.i8[tp + 2] <= 55 /* '7' */) && (tp$.i8[tp + 3] >= 48 /* '0' */ && tp$.i8[tp + 3] <= 55 /* '7' */)) {
      let v: number = 0;
      v = tp$.i8[tp + 1] - 48 /* '0' */;
      v <<= 3;
      v += tp$.i8[tp + 2] - 48 /* '0' */;
      v <<= 3;
      rp$.i8[rp++] = toInt8(v + (tp$.i8[tp + 3] - 48 /* '0' */));
      tp += 4;
    } else if (tp$.i8[tp + 1] === 92 /* '\' */) {
      rp$.i8[rp++] = 92 /* '\' */;
      tp += 2;
    } else {
      // one backslash, not followed by another or ### valid octal
      errsave(escontext, $c, 256, 'byteain')?.(errcode(33685634), errmsg("invalid input syntax for type %s", "bytea"));
      return 0;
    }
  }
  bc = rp - VARDATA(result).$o; // actual length
  SET_VARSIZE(result, bc + VARHDRSZ);
  return result ?? 0;
}

/**
 *   byteaout    - converts to printable representation of byte array
 *
 *   In the traditional escaped format, non-printable characters are
 *   printed as '\nnn' (octal) and '\' as '\\'.
 */
export function byteaout(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const vlena: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let result: Ptr = null;
  let rp$: Mem = null, rp = 0;
  if (bytea_output === BYTEA_OUTPUT_HEX) {
    // Print hex format
    rp$ = memOf($tmp = result = palloc(VARSIZE_ANY_EXHDR(vlena) * 2 + 2 + 1)), rp = offOf($tmp);
    rp$.i8[rp++] = 92 /* '\' */;
    rp$.i8[rp++] = 120 /* 'x' */;
    rp += Number(hex_encode(VARDATA_ANY(vlena), VARSIZE_ANY_EXHDR(vlena), ptrTo(rp$, rp)));
  } else if (bytea_output === BYTEA_OUTPUT_ESCAPE) {
    // Print traditional escaped format
    let vp$: Mem = null, vp = 0;
    let len: bigint = 0n;
    let i: number = 0;
    len = 1n; // empty string has 1 char
    vp$ = memOf($tmp = VARDATA_ANY(vlena)), vp = offOf($tmp);
    for (i = VARSIZE_ANY_EXHDR(vlena) | 0; i !== 0; i--, vp++) {
      if (vp$.i8[vp] === 92 /* '\' */) {
        len = BigInt.asUintN(64, len + 2n);
      } else if ((vp$.i8[vp] & 0xff) < 0x20 || (vp$.i8[vp] & 0xff) > 0x7e) {
        len = BigInt.asUintN(64, len + 4n);
      } else {
        len++;
      }
    }
    // In principle len can't overflow uint32 if the input fit in 1GB, but
    // for safety let's check rather than relying on palloc's internal
    // check.
    if (len > 1073741823n) {
      throw ereport(21, $c, 314, 'byteaout')(errcode(261), errmsg_internal("result of bytea output conversion is too large"));
    }
    rp$ = memOf($tmp = result = palloc(Number(len))), rp = offOf($tmp);
    vp$ = memOf($tmp = VARDATA_ANY(vlena)), vp = offOf($tmp);
    for (i = VARSIZE_ANY_EXHDR(vlena) | 0; i !== 0; i--, vp++) {
      if (vp$.i8[vp] === 92 /* '\' */) {
        rp$.i8[rp++] = 92 /* '\' */;
        rp$.i8[rp++] = 92 /* '\' */;
      } else if ((vp$.i8[vp] & 0xff) < 0x20 || (vp$.i8[vp] & 0xff) > 0x7e) {
        let val: number = 0; // holds unprintable chars
        val = vp$.i8[vp];
        rp$.i8[rp] = 92 /* '\' */;
        rp$.i8[rp + 3] = toInt8((val & 7) + 48 /* '0' */);
        val >>= 3;
        rp$.i8[rp + 2] = toInt8((val & 7) + 48 /* '0' */);
        val >>= 3;
        rp$.i8[rp + 1] = toInt8((val & 3) + 48 /* '0' */);
        rp += 4;
      } else {
        rp$.i8[rp++] = vp$.i8[vp];
      }
    }
  } else {
    throw elog(21, $c, 346, 'byteaout')("unrecognized \"bytea_output\" setting: %d", bytea_output);
    rp$ = memOf($tmp = result = null), rp = offOf($tmp); // keep compiler quiet
  }
  rp$.i8[rp] = 0 /* \x0 */;
  return CStringGetDatum(result);
}

/** bytearecv      - converts external binary format to bytea */
export function bytearecv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let result: Ptr = null;
  let nbytes: number = 0;
  nbytes = buf.len - buf.cursor;
  result = palloc(nbytes + VARHDRSZ);
  SET_VARSIZE(result, nbytes + VARHDRSZ);
  pq_copymsgbytes(buf, VARDATA(result), nbytes);
  return result ?? 0;
}

/**
 *   byteasend      - converts bytea to binary format
 *
 * This is a special case: just copy the input...
 */
export function byteasend(fcinfo: FunctionCallInfoBaseData): Datum {
  const vlena: Ptr = pg_detoast_datum_copy(DatumGetPointer(fcinfo.args[0].value));
  return vlena ?? 0;
}

export function bytea_string_agg_transfn(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: StringInfoData = null;
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  // Append the value unless null, preceding it with the delimiter.
  if (!fcinfo.args[1].isnull) {
    const value: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
    let isfirst: boolean = false;
    // You might think we can just throw away the first delimiter, however
    // we must keep it as we may be a parallel worker doing partial
    // aggregation building a state to send to the main process.  We need
    // to keep the delimiter of every aggregation so that the combine
    // function can properly join up the strings of two separately
    // partially aggregated results.  The first delimiter is only stripped
    // off in the final function.  To know how much to strip off the front
    // of the string, we store the length of the first delimiter in the
    // StringInfo's cursor field, which we don't otherwise need here.
    if (state_ === null) {
      const aggcontext = [null] as Arr<MemoryContextData>;
      let oldcontext: MemoryContextData = null;
      if (AggCheckCallContext(fcinfo, aggcontext) === 0) {
        // cannot be called directly because of internal-type argument
        throw elog(21, $c, 416, 'bytea_string_agg_transfn')("bytea_string_agg_transfn called in non-aggregate context");
      }
      // Create state in aggregate context.  It'll stay there across
      // subsequent calls.
      oldcontext = MemoryContextSwitchTo(aggcontext[0]);
      state_ = makeStringInfo();
      MemoryContextSwitchTo(oldcontext);
      isfirst = true;
    }
    if (!fcinfo.args[2].isnull) {
      const delim: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
      appendBinaryStringInfo(state_, VARDATA_ANY(delim), VARSIZE_ANY_EXHDR(delim) | 0);
      if (isfirst) {
        state_.cursor = VARSIZE_ANY_EXHDR(delim) | 0;
      }
    }
    appendBinaryStringInfo(state_, VARDATA_ANY(value), VARSIZE_ANY_EXHDR(value) | 0);
  }
  // The transition type for string_agg() is declared to be "internal",
  // which is a pass-by-value type the same size as a pointer.
  if (state_) {
    return state_ ?? 0;
  }
  fcinfo.isnull = true;
  return 0;
}

export function bytea_string_agg_finalfn(fcinfo: FunctionCallInfoBaseData): Datum {
  let state_: StringInfoData = null;
  // cannot be called directly because of internal-type argument
  state_ = fcinfo.args[0].isnull ? null : DatumGetPointer(fcinfo.args[0].value);
  if (state_ !== null) {
    // As per comment in transfn, strip data before the cursor position
    let result: Ptr = null;
    const strippedlen: number = state_.len - state_.cursor;
    result = palloc(strippedlen + VARHDRSZ);
    SET_VARSIZE(result, strippedlen + VARHDRSZ);
    memcpy(VARDATA(result), state_.data.$add(state_.cursor), strippedlen);
    return result ?? 0;
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

/**
 * byteaoctetlen
 *
 * get the number of bytes contained in an instance of type 'bytea'
 */
export function byteaoctetlen(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Datum = fcinfo.args[0].value;
  // We need not detoast the input at all
  return Int32GetDatum(toast_raw_datum_size(str) - 4 | 0);
}

/**
 * byteacat -
 *   takes two bytea* and returns a bytea* that is the concatenation of
 *   the two.
 *
 * Cloned from textcat and modified as required.
 */
export function byteacat(fcinfo: FunctionCallInfoBaseData): Datum {
  const t1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const t2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  return bytea_catenate(t1, t2) ?? 0;
}

/**
 * byteaoverlay
 * Replace specified substring of first string with second
 *
 * The SQL standard defines OVERLAY() in terms of substring and concatenation.
 * This code is a direct implementation of what the standard says.
 */
export function byteaoverlay(fcinfo: FunctionCallInfoBaseData): Datum {
  const t1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const t2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const sp: number = DatumGetInt32(fcinfo.args[2].value); // substring start position
  const sl: number = DatumGetInt32(fcinfo.args[3].value); // substring length
  return bytea_overlay(t1, t2, sp, sl) ?? 0;
}

export function byteaoverlay_no_len(fcinfo: FunctionCallInfoBaseData): Datum {
  const t1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const t2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const sp: number = DatumGetInt32(fcinfo.args[2].value); // substring start position
  let sl: number = 0;
  sl = VARSIZE_ANY_EXHDR(t2) | 0; // defaults to length(t2)
  return bytea_overlay(t1, t2, sp, sl) ?? 0;
}

/**
 * bytea_substr()
 * Return a substring starting at the specified position.
 * Cloned from text_substr and modified as required.
 *
 * Input:
 * - string
 * - starting position (is one-based)
 * - string length (optional)
 *
 * If the starting position is zero or less, then return from the start of the string
 * adjusting the length to be consistent with the "negative start" per SQL.
 * If the length is less than zero, an ERROR is thrown. If no third argument
 * (length) is provided, the length to the end of the string is assumed.
 */
export function bytea_substr(fcinfo: FunctionCallInfoBaseData): Datum {
  return bytea_substring(fcinfo.args[0].value, DatumGetInt32(fcinfo.args[1].value), DatumGetInt32(fcinfo.args[2].value), false) ?? 0;
}

/**
 * bytea_substr_no_len -
 *   Wrapper to avoid opr_sanity failure due to
 *   one function accepting a different number of args.
 */
export function bytea_substr_no_len(fcinfo: FunctionCallInfoBaseData): Datum {
  return bytea_substring(fcinfo.args[0].value, DatumGetInt32(fcinfo.args[1].value), -1, true) ?? 0;
}

/** bit_count */
export function bytea_bit_count(fcinfo: FunctionCallInfoBaseData): Datum {
  const t1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  return Int64GetDatum(BigInt.asIntN(64, pg_popcount(VARDATA_ANY(t1), VARSIZE_ANY_EXHDR(t1) | 0)));
}

/**
 * byteapos -
 *   Return the position of the specified substring.
 *   Implements the SQL POSITION() function.
 * Cloned from textpos and modified as required.
 */
export function byteapos(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const t1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const t2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let pos: number = 0;
  let px: number = 0;
  let p: number = 0;
  let len1: number = 0;
  let len2: number = 0;
  let p1$: Mem = null, p1 = 0;
  let p2: Ptr = null;
  len1 = VARSIZE_ANY_EXHDR(t1) | 0;
  len2 = VARSIZE_ANY_EXHDR(t2) | 0;
  if (len2 <= 0) {
    return Int32GetDatum(1); // result for empty pattern
  }
  p1$ = memOf($tmp = VARDATA_ANY(t1)), p1 = offOf($tmp);
  p2 = VARDATA_ANY(t2);
  pos = 0;
  px = len1 - len2;
  for (p = 0; p <= px; p++) {
    if (p2.$m.i8[p2.$o] === p1$.i8[p1] && memcmp(ptrTo(p1$, p1), p2, len2) === 0) {
      pos = p + 1;
      break;
    }
    p1++;
  }
  return Int32GetDatum(pos);
}

/**
 * byteaGetByte
 *
 * this routine treats "bytea" as an array of bytes.
 * It returns the Nth byte (a number between 0 and 255).
 */
export function byteaGetByte(fcinfo: FunctionCallInfoBaseData): Datum {
  const v: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const n: number = DatumGetInt32(fcinfo.args[1].value);
  let len: number = 0;
  let byte: number = 0;
  len = VARSIZE_ANY_EXHDR(v) | 0;
  if (n < 0 || n >= len) {
    throw ereport(21, $c, 649, 'byteaGetByte')(errcode(352845954), errmsg("index %d out of valid range, 0..%d", n, len - 1));
  }
  byte = VARDATA_ANY(v).$u8(n);
  return Int32GetDatum(byte);
}

/**
 * byteaGetBit
 *
 * This routine treats a "bytea" type like an array of bits.
 * It returns the value of the Nth bit (0 or 1).
 */
export function byteaGetBit(fcinfo: FunctionCallInfoBaseData): Datum {
  const v: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const n: bigint = DatumGetInt64(fcinfo.args[1].value);
  let byteNo: number = 0;
  let bitNo: number = 0;
  let len: number = 0;
  let byte: number = 0;
  len = VARSIZE_ANY_EXHDR(v) | 0;
  if (n < 0n || n >= BigInt.asIntN(64, BigInt(len) * 8n)) {
    throw ereport(21, $c, 680, 'byteaGetBit')(errcode(352845954), errmsg("index %ld out of valid range, 0..%ld", n, BigInt.asIntN(64, BigInt.asIntN(64, BigInt(len) * 8n) - 1n)));
  }
  // n/8 is now known < len, so safe to cast to int
  byteNo = Number(BigInt.asIntN(32, n / 8n));
  bitNo = Number(BigInt.asIntN(32, n % 8n));
  byte = VARDATA_ANY(v).$u8(byteNo);
  if (byte & 1 << bitNo) {
    return Int32GetDatum(1);
  } else {
    return Int32GetDatum(0);
  }
}

/**
 * byteaSetByte
 *
 * Given an instance of type 'bytea' creates a new one with
 * the Nth byte set to the given value.
 */
export function byteaSetByte(fcinfo: FunctionCallInfoBaseData): Datum {
  const res: Ptr = pg_detoast_datum_copy(DatumGetPointer(fcinfo.args[0].value));
  const n: number = DatumGetInt32(fcinfo.args[1].value);
  const newByte: number = DatumGetInt32(fcinfo.args[2].value);
  let len: number = 0;
  len = VARSIZE(res) - VARHDRSZ | 0;
  if (n < 0 || n >= len) {
    throw ereport(21, $c, 716, 'byteaSetByte')(errcode(352845954), errmsg("index %d out of valid range, 0..%d", n, len - 1));
  }
  // Now set the byte.
  VARDATA(res).$put(n, newByte & 0xff);
  return res ?? 0;
}

/**
 * byteaSetBit
 *
 * Given an instance of type 'bytea' creates a new one with
 * the Nth bit set to the given value.
 */
export function byteaSetBit(fcinfo: FunctionCallInfoBaseData): Datum {
  const res: Ptr = pg_detoast_datum_copy(DatumGetPointer(fcinfo.args[0].value));
  const n: bigint = DatumGetInt64(fcinfo.args[1].value);
  const newBit: number = DatumGetInt32(fcinfo.args[2].value);
  let len: number = 0;
  let oldByte: number = 0;
  let newByte: number = 0;
  let byteNo: number = 0;
  let bitNo: number = 0;
  len = VARSIZE(res) - VARHDRSZ | 0;
  if (n < 0n || n >= BigInt.asIntN(64, BigInt(len) * 8n)) {
    throw ereport(21, $c, 752, 'byteaSetBit')(errcode(352845954), errmsg("index %ld out of valid range, 0..%ld", n, BigInt.asIntN(64, BigInt.asIntN(64, BigInt(len) * 8n) - 1n)));
  }
  // n/8 is now known < len, so safe to cast to int
  byteNo = Number(BigInt.asIntN(32, n / 8n));
  bitNo = Number(BigInt.asIntN(32, n % 8n));
  // sanity check!
  if (newBit !== 0 && newBit !== 1) {
    throw ereport(21, $c, 765, 'byteaSetBit')(errcode(50856066), errmsg("new bit must be 0 or 1"));
  }
  // Update the byte.
  oldByte = VARDATA(res).$u8(byteNo);
  if (newBit === 0) {
    newByte = oldByte & ~(1 << bitNo);
  } else {
    newByte = oldByte | 1 << bitNo;
  }
  VARDATA(res).$put(byteNo, newByte & 0xff);
  return res ?? 0;
}

/** Return reversed bytea */
export function bytea_reverse(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const v: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let p$: Mem = memOf($tmp = VARDATA_ANY(v)), p = offOf($tmp);
  const len: number = VARSIZE_ANY_EXHDR(v) | 0;
  const endp: Ptr = ptrTo(p$, p + len);
  const result: Ptr = palloc(len + VARHDRSZ);
  let dst$: Mem = memOf($tmp = VARDATA(result).$add(len)), dst = offOf($tmp);
  SET_VARSIZE(result, len + VARHDRSZ);
  while (p < endp.$o) {
    dst$.i8[--dst] = p$.i8[p++];
  }
  return result ?? 0;
}

/**
 * Comparison Functions used for bytea
 *
 * Note: btree indexes need these routines not to leak memory; therefore,
 * be careful to free working copies of toasted datums.  Most places don't
 * need to be so careful.
 */
export function byteaeq(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Datum = fcinfo.args[0].value;
  const arg2: Datum = fcinfo.args[1].value;
  let result: boolean = false;
  let len1: number = 0;
  let len2: number = 0;
  // We can use a fast path for unequal lengths, which might save us from
  // having to detoast one or both values.
  len1 = toast_raw_datum_size(arg1);
  len2 = toast_raw_datum_size(arg2);
  if (len1 !== len2) {
    result = false;
  } else {
    const barg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(arg1));
    const barg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(arg2));
    result = memcmp(VARDATA_ANY(barg1), VARDATA_ANY(barg2), len1 - VARHDRSZ) === 0;
    if (!samePtr(barg1, DatumGetPointer(fcinfo.args[0].value))) {
      pfree(barg1);
    }
    if (!samePtr(barg2, DatumGetPointer(fcinfo.args[1].value))) {
      pfree(barg2);
    }
  }
  return BoolGetDatum(result);
}

export function byteane(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Datum = fcinfo.args[0].value;
  const arg2: Datum = fcinfo.args[1].value;
  let result: boolean = false;
  let len1: number = 0;
  let len2: number = 0;
  // We can use a fast path for unequal lengths, which might save us from
  // having to detoast one or both values.
  len1 = toast_raw_datum_size(arg1);
  len2 = toast_raw_datum_size(arg2);
  if (len1 !== len2) {
    result = true;
  } else {
    const barg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(arg1));
    const barg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(arg2));
    result = memcmp(VARDATA_ANY(barg1), VARDATA_ANY(barg2), len1 - VARHDRSZ) !== 0;
    if (!samePtr(barg1, DatumGetPointer(fcinfo.args[0].value))) {
      pfree(barg1);
    }
    if (!samePtr(barg2, DatumGetPointer(fcinfo.args[1].value))) {
      pfree(barg2);
    }
  }
  return BoolGetDatum(result);
}

export function bytealt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let len1: number = 0;
  let len2: number = 0;
  let cmp: number = 0;
  len1 = VARSIZE_ANY_EXHDR(arg1) | 0;
  len2 = VARSIZE_ANY_EXHDR(arg2) | 0;
  cmp = memcmp(VARDATA_ANY(arg1), VARDATA_ANY(arg2), len1 < len2 ? len1 : len2);
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(cmp < 0 || cmp === 0 && len1 < len2);
}

export function byteale(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let len1: number = 0;
  let len2: number = 0;
  let cmp: number = 0;
  len1 = VARSIZE_ANY_EXHDR(arg1) | 0;
  len2 = VARSIZE_ANY_EXHDR(arg2) | 0;
  cmp = memcmp(VARDATA_ANY(arg1), VARDATA_ANY(arg2), len1 < len2 ? len1 : len2);
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(cmp < 0 || cmp === 0 && len1 <= len2);
}

export function byteagt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let len1: number = 0;
  let len2: number = 0;
  let cmp: number = 0;
  len1 = VARSIZE_ANY_EXHDR(arg1) | 0;
  len2 = VARSIZE_ANY_EXHDR(arg2) | 0;
  cmp = memcmp(VARDATA_ANY(arg1), VARDATA_ANY(arg2), len1 < len2 ? len1 : len2);
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(cmp > 0 || cmp === 0 && len1 > len2);
}

export function byteage(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let len1: number = 0;
  let len2: number = 0;
  let cmp: number = 0;
  len1 = VARSIZE_ANY_EXHDR(arg1) | 0;
  len2 = VARSIZE_ANY_EXHDR(arg2) | 0;
  cmp = memcmp(VARDATA_ANY(arg1), VARDATA_ANY(arg2), len1 < len2 ? len1 : len2);
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return BoolGetDatum(cmp > 0 || cmp === 0 && len1 >= len2);
}

export function byteacmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let len1: number = 0;
  let len2: number = 0;
  let cmp: number = 0;
  len1 = VARSIZE_ANY_EXHDR(arg1) | 0;
  len2 = VARSIZE_ANY_EXHDR(arg2) | 0;
  cmp = memcmp(VARDATA_ANY(arg1), VARDATA_ANY(arg2), len1 < len2 ? len1 : len2);
  if (cmp === 0 && len1 !== len2) {
    cmp = len1 < len2 ? -1 : 1;
  }
  if (!samePtr(arg1, DatumGetPointer(fcinfo.args[0].value))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, DatumGetPointer(fcinfo.args[1].value))) {
    pfree(arg2);
  }
  return Int32GetDatum(cmp);
}

export function bytea_larger(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: Ptr = null;
  let len1: number = 0;
  let len2: number = 0;
  let cmp: number = 0;
  len1 = VARSIZE_ANY_EXHDR(arg1) | 0;
  len2 = VARSIZE_ANY_EXHDR(arg2) | 0;
  cmp = memcmp(VARDATA_ANY(arg1), VARDATA_ANY(arg2), len1 < len2 ? len1 : len2);
  result = cmp > 0 || cmp === 0 && len1 > len2 ? arg1 : arg2;
  return result ?? 0;
}

export function bytea_smaller(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  let result: Ptr = null;
  let len1: number = 0;
  let len2: number = 0;
  let cmp: number = 0;
  len1 = VARSIZE_ANY_EXHDR(arg1) | 0;
  len2 = VARSIZE_ANY_EXHDR(arg2) | 0;
  cmp = memcmp(VARDATA_ANY(arg1), VARDATA_ANY(arg2), len1 < len2 ? len1 : len2);
  result = cmp < 0 || cmp === 0 && len1 < len2 ? arg1 : arg2;
  return result ?? 0;
}

/** sortsupport comparison func */
export function byteafastcmp(x: Datum, y: Datum, ssup: SortSupportData): number {
  const arg1: Ptr = pg_detoast_datum_packed(DatumGetPointer(x));
  const arg2: Ptr = pg_detoast_datum_packed(DatumGetPointer(y));
  let a1p: Ptr = null;
  let a2p: Ptr = null;
  let len1: number = 0;
  let len2: number = 0;
  let result: number = 0;
  a1p = VARDATA_ANY(arg1);
  a2p = VARDATA_ANY(arg2);
  len1 = VARSIZE_ANY_EXHDR(arg1) | 0;
  len2 = VARSIZE_ANY_EXHDR(arg2) | 0;
  result = memcmp(a1p, a2p, len1 < len2 ? len1 : len2);
  if (result === 0 && len1 !== len2) {
    result = len1 < len2 ? -1 : 1;
  }
  // We can't afford to leak memory here.
  if ((arg1 ?? 0) !== x) {
    pfree(arg1);
  }
  if ((arg2 ?? 0) !== y) {
    pfree(arg2);
  }
  return result;
}

/**
 * Conversion routine for sortsupport.  Converts original to abbreviated key
 * representation.  Our encoding strategy is simple -- pack the first 8 bytes
 * of the bytea data into a Datum (on little-endian machines, the bytes are
 * stored in reverse order), and treat it as an unsigned integer.
 */
export function bytea_abbrev_convert(original: Datum, ssup: SortSupportData): Datum {
  const max_prefix_bytes: number = 8;
  const bss: ByteaSortSupport = ssup.ssup_extra;
  const authoritative: Ptr = pg_detoast_datum_packed(DatumGetPointer(original));
  const authoritative_data: Ptr = VARDATA_ANY(authoritative);
  const res: Datum[] = [0];
  let pres: Ptr = null;
  let len: number = 0;
  let hash: number = 0;
  pres = newBytes(8);
  // memset(), so any non-overwritten bytes are NUL
  memset(pres, 0, max_prefix_bytes);
  len = VARSIZE_ANY_EXHDR(authoritative) | 0;
  // Short byteas will have terminating NUL bytes in the abbreviated datum.
  // Abbreviated comparison need not make a distinction between these NUL
  // bytes, and NUL bytes representing actual NULs in the authoritative
  // representation.
  //
  // Hopefully a comparison at or past one abbreviated key's terminating NUL
  // byte will resolve the comparison without consulting the authoritative
  // representation; specifically, some later non-NUL byte in the longer
  // bytea can resolve the comparison against a subsequent terminating NUL
  // in the shorter bytea.  There will usually be what is effectively a
  // "length-wise" resolution there and then.
  //
  // If that doesn't work out -- if all bytes in the longer bytea positioned
  // at or past the offset of the smaller bytea (first) terminating NUL are
  // actually representative of NUL bytes in the authoritative binary bytea
  // (perhaps with some *terminating* NUL bytes towards the end of the
  // longer bytea iff it happens to still be small) -- then an authoritative
  // tie-breaker will happen, and do the right thing: explicitly consider
  // bytea length.
  memcpy(pres, authoritative_data, len < max_prefix_bytes ? len : max_prefix_bytes);
  // Maintain approximate cardinality of both abbreviated keys and original,
  // authoritative keys using HyperLogLog.  Used as cheap insurance against
  // the worst case, where we do many string abbreviations for no saving in
  // full memcmp()-based comparisons.  These statistics are used by
  // bytea_abbrev_abort().
  //
  // First, Hash key proper, or a significant fraction of it.  Mix in length
  // in order to compensate for cases where differences are past
  // PG_CACHE_LINE_SIZE bytes, so as to limit the overhead of hashing.
  hash = DatumGetUInt32(hash_any(authoritative_data, len < 128 ? len : 128));
  if (len > PG_CACHE_LINE_SIZE) {
    hash = (hash ^ DatumGetUInt32(hash_uint32(len >>> 0))) >>> 0;
  }
  addHyperLogLog(bss.full_card, hash);
  {
    // Hash abbreviated key
    let tmp: number = 0;
    tmp = keyHash(shortKey(pres));
    hash = DatumGetUInt32(hash_uint32(tmp));
  }
  addHyperLogLog(bss, hash);
  // Byteswap on little-endian machines.
  //
  // This is needed so that ssup_datum_unsigned_cmp() works correctly on all
  // platforms.
  res[0] = shortKey(pres);
  // Don't leak memory here
  if ((authoritative ?? 0) !== original) {
    pfree(authoritative);
  }
  return res[0];
}

/**
 * Callback for estimating effectiveness of abbreviated key optimization, using
 * heuristic rules.  Returns value indicating if the abbreviation optimization
 * should be aborted, based on its projected effectiveness.
 *
 * This is based on varstr_abbrev_abort(), but some comments have been elided
 * for brevity. See there for more details.
 */
export function bytea_abbrev_abort(memtupcount: number, ssup: SortSupportData): boolean {
  const bss: ByteaSortSupport = ssup.ssup_extra;
  let abbrev_distinct: number = 0;
  let key_distinct: number = 0;
  // Have a little patience
  if (memtupcount < 100) {
    return false;
  }
  abbrev_distinct = estimateHyperLogLog(bss);
  key_distinct = estimateHyperLogLog(bss.full_card);
  // Clamp cardinality estimates to at least one distinct value.  While
  // NULLs are generally disregarded, if only NULL values were seen so far,
  // that might misrepresent costs if we failed to clamp.
  if (abbrev_distinct < 1) {
    abbrev_distinct = 1;
  }
  if (key_distinct < 1) {
    key_distinct = 1;
  }
  if (trace_sort) {
    const norm_abbrev_card: number = abbrev_distinct / memtupcount;
    elog(15, $c, 1181, 'bytea_abbrev_abort')?.("bytea_abbrev: abbrev_distinct after %d: %f (key_distinct: %f, norm_abbrev_card: %f, prop_card: %f)", memtupcount, abbrev_distinct, key_distinct, norm_abbrev_card, bss.prop_card);
  }
  // If the number of distinct abbreviated keys approximately matches the
  // number of distinct original keys, continue with abbreviation.
  if (abbrev_distinct > key_distinct * bss.prop_card) {
    // Decay required cardinality aggressively after 10,000 tuples.
    if (memtupcount > 10000) {
      bss.prop_card *= 0.65;
    }
    return false;
  }
  // Abort abbreviation strategy.
  if (trace_sort) {
    elog(15, $c, 1206, 'bytea_abbrev_abort')?.("bytea_abbrev: aborted abbreviation at %d (abbrev_distinct: %f, key_distinct: %f, prop_card: %f)", memtupcount, abbrev_distinct, key_distinct, bss.prop_card);
  }
  return true;
}

export function bytea_sortsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const ssup: SortSupportData = DatumGetPointer(fcinfo.args[0].value);
  let oldcontext: MemoryContextData = null;
  oldcontext = MemoryContextSwitchTo(ssup.ssup_cxt);
  ssup.comparator = byteafastcmp;
  // Set up abbreviation support if requested.
  if (ssup.abbreviate) {
    let bss: ByteaSortSupport = null;
    bss = new ByteaSortSupport();
    bss.prop_card = 0.2;
    initHyperLogLog(bss, 10);
    initHyperLogLog(bss.full_card, 10);
    ssup.ssup_extra = bss;
    ssup.abbrev_full_comparator = ssup.comparator;
    ssup.comparator = ssup_datum_unsigned_cmp;
    ssup.abbrev_converter = bytea_abbrev_convert;
    ssup.abbrev_abort = bytea_abbrev_abort;
  }
  MemoryContextSwitchTo(oldcontext);
  return 0;
}

/** Cast bytea -> int2 */
export function bytea_int2(fcinfo: FunctionCallInfoBaseData): Datum {
  const v: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const len: number = VARSIZE_ANY_EXHDR(v) | 0;
  let result: number = 0;
  // Check that the byte array is not too long
  if (len > 2) {
    errsave(fcinfo.context, $c, 1257, 'bytea_int2')?.(errcode(50331778), errmsg("smallint out of range"));
    return 0;
  }
  // Convert it to an integer; most significant bytes come first
  result = 0;
  for (let i: number = 0; i < len; i++) {
    result = result << BITS_PER_BYTE & 0xffff;
    result |= VARDATA_ANY(v).$u8(i);
  }
  return Int16GetDatum(toInt16(result));
}

/** Cast bytea -> int4 */
export function bytea_int4(fcinfo: FunctionCallInfoBaseData): Datum {
  const v: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const len: number = VARSIZE_ANY_EXHDR(v) | 0;
  let result: number = 0;
  // Check that the byte array is not too long
  if (len > 4) {
    errsave(fcinfo.context, $c, 1282, 'bytea_int4')?.(errcode(50331778), errmsg("integer out of range"));
    return 0;
  }
  // Convert it to an integer; most significant bytes come first
  result = 0;
  for (let i: number = 0; i < len; i++) {
    result = (result << BITS_PER_BYTE) >>> 0;
    result = (result | VARDATA_ANY(v).$u8(i)) >>> 0;
  }
  return Int32GetDatum(result | 0);
}

/** Cast bytea -> int8 */
export function bytea_int8(fcinfo: FunctionCallInfoBaseData): Datum {
  const v: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const len: number = VARSIZE_ANY_EXHDR(v) | 0;
  let result: bigint = 0n;
  // Check that the byte array is not too long
  if (len > 8) {
    errsave(fcinfo.context, $c, 1307, 'bytea_int8')?.(errcode(50331778), errmsg("bigint out of range"));
    return 0;
  }
  // Convert it to an integer; most significant bytes come first
  result = 0n;
  for (let i: number = 0; i < len; i++) {
    result = BigInt.asUintN(64, result << 8n);
    result = result | BigInt(VARDATA_ANY(v).$u8(i));
  }
  return Int64GetDatum(BigInt.asIntN(64, result));
}

/** Cast int2 -> bytea; can just use int2send() */
export function int2_bytea(fcinfo: FunctionCallInfoBaseData): Datum {
  return int2send(fcinfo);
}

/** Cast int4 -> bytea; can just use int4send() */
export function int4_bytea(fcinfo: FunctionCallInfoBaseData): Datum {
  return int4send(fcinfo);
}

/** Cast int8 -> bytea; can just use int8send() */
export function int8_bytea(fcinfo: FunctionCallInfoBaseData): Datum {
  return int8send(fcinfo);
}

/** Cast bytea -> uuid */
export function bytea_uuid(fcinfo: FunctionCallInfoBaseData): Datum {
  const v: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const len: number = VARSIZE_ANY_EXHDR(v) | 0;
  let uuid: pg_uuid_t = null;
  if (len !== UUID_LEN) {
    errsave(fcinfo.context, $c, 1352, 'bytea_uuid')?.(errcode(50462850), errmsg("invalid input length for type %s", "uuid"), errdetail("Expected %d bytes, got %d.", 16, len));
    return 0;
  }
  uuid = pg_uuid_t.palloc();
  memcpy(uuid.data, VARDATA_ANY(v), UUID_LEN);
  return UUIDPGetDatum(uuid);
}

/** Cast uuid -> bytea; can just use uuid_send() */
export function uuid_bytea(fcinfo: FunctionCallInfoBaseData): Datum {
  return uuid_send(fcinfo);
}
