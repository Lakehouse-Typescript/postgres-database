// varbit.c
//   Functions for the SQL datatypes BIT() and BIT VARYING().
//
// The data structure contains the following elements:
//   header  -- length of the whole data structure (incl header)
//              in bytes (as with all varying length datatypes)
//   data section -- private data section for the bits data structures
//     bitlength -- length of the bit string in bits
//     bitdata   -- bit string, most significant byte first
//
// The length of the bitdata vector should always be exactly as many
// bytes as are needed for the given bitlength.  If the bitlength is
// not a multiple of 8, the extra low-order padding bits of the last
// byte must be zeroes.
//
// attypmod is defined as the length of the bit string in bits, or for
// varying bits the maximum length.
//
// Code originally contributed by Adriaan Joubert.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/adt/varbit.c
import { pq_begintypsend, pq_copymsgbytes, pq_endtypsend, pq_getmsgint, pq_sendbytes } from '../../libpq/pqformat.ts';
import { exprTypmod, relabel_to_typmod } from '../../nodes/nodeFuncs.ts';
import { ArrayGetIntegerTypmods } from './arrayutils.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { DirectFunctionCall2Coll, pg_detoast_datum } from '../fmgr/fmgr.ts';
import { pg_mblen_cstr } from '../mb/mbutils.ts';
import { MaxAttrSize } from '../../../include/access/htup_details.ts';
import { HIGHBIT, VARHDRSZ } from '../../../include/c.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendint32 } from '../../../include/libpq/pqformat.inline.ts';
import { T_Const, T_SupportRequestSimplify } from '../../../include/nodes/nodes.ts';
import { list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { BITS_PER_BYTE } from '../../../include/pg_config_manual.ts';
import { pg_popcount } from '../../../include/port/pg_bitutils.inline.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { BITMASK, VARBITHDRSZ, VARBITMAXLEN, VarBit } from '../../../include/utils/varbit.ts';
import { DatumGetVarBitP, VarBitPGetDatum } from '../../../include/utils/varbit.inline.ts';
import { $, Arr, Datum, Mem, Ptr, memOf, memcmp, memcpy, memset, offOf, ptrTo, samePtr, toInt8 } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetInt32, DatumGetInt64, DatumGetPointer, Int32GetDatum, Int64GetDatum, SET_VARSIZE, VARSIZE } from '../../../runtime/datum.ts';
import { ereport, errsave } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { Const, FuncExpr } from '../../../include/nodes/primnodes.ts';
import type { SupportRequestSimplify } from '../../../include/nodes/supportnodes.ts';

/** For error reports. */
const $c = 'varbit.c';

// Mask off any bits that should be zero in the last byte of a bitstring

// Many functions work byte-by-byte, so they have a pointer handy to the
// last-plus-one byte, which saves a cycle or two.

// Assert proper padding of a bitstring

/** common code for bittypmodin and varbittypmodin */
export function anybit_typmodin(ta: ArrayType, typename: Ptr): number {
  let typmod: number = 0;
  let tl: Arr<number> = null;
  const n = [0];
  tl = ArrayGetIntegerTypmods(ta, n);
  // we're not too tense about good error message here because grammar
  // shouldn't allow wrong number of modifiers for BIT
  if (n[0] !== 1) {
    throw ereport(21, $c, 103, 'anybit_typmodin')(errcode(50856066), errmsg("invalid type modifier"));
  }
  if (tl[0] < 1) {
    throw ereport(21, $c, 108, 'anybit_typmodin')(errcode(50856066), errmsg("length for type %s must be at least 1", typename));
  }
  if (tl[0] > MaxAttrSize * BITS_PER_BYTE) {
    throw ereport(21, $c, 113, 'anybit_typmodin')(errcode(50856066), errmsg("length for type %s cannot exceed %d", typename, 83886080));
  }
  typmod = tl[0];
  return typmod;
}

/** common code for bittypmodout and varbittypmodout */
export function anybit_typmodout(typmod: number): Ptr {
  const res: Ptr = palloc(64);
  if (typmod >= 0) {
    pg_snprintf(res, 64, "(%d)", typmod);
  } else {
    res.$m.i8[res.$o] = 0 /* \x0 */;
  }
  return res;
}

/**
 * bit_in -
 *   converts a char string to the internal representation of a bitstring.
 *     The length is determined by the number of bits required plus
 *     VARHDRSZ bytes or from atttypmod.
 */
export function bit_in(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const input_string: Ptr = DatumGetCString(fcinfo.args[0].value);
  let atttypmod: number = DatumGetInt32(fcinfo.args[2].value);
  const escontext: Node = fcinfo.context;
  let result: VarBit = null; // The resulting bit string
  let sp$: Mem = null, sp = 0; // pointer into the character string
  let r$: Mem = null, r = 0; // pointer into the result
  let len: number = 0;
  let bitlen: number = 0;
  let slen: number = 0;
  // Length of the whole data structure
  // Number of bits in the bit string
  // Length of the input string
  let bit_not_hex: boolean = false; // false = hex string  true = bit string
  let bc: number = 0;
  let x: number = 0;
  // Check that the first character is a b or an x
  if (input_string.$m.i8[input_string.$o] === 98 /* 'b' */ || input_string.$m.i8[input_string.$o] === 66 /* 'B' */) {
    bit_not_hex = true;
    sp$ = memOf($tmp = input_string.$add(1)), sp = offOf($tmp);
  } else if (input_string.$m.i8[input_string.$o] === 120 /* 'x' */ || input_string.$m.i8[input_string.$o] === 88 /* 'X' */) {
    bit_not_hex = false;
    sp$ = memOf($tmp = input_string.$add(1)), sp = offOf($tmp);
  } else {
    // Otherwise it's binary.  This allows things like cast('1001' as bit)
    // to work transparently.
    bit_not_hex = true;
    sp$ = memOf(input_string), sp = offOf(input_string);
  }
  // Determine bitlength from input string.  MaxAllocSize ensures a regular
  // input is small enough, but we must check hex input.
  slen = strlen(ptrTo(sp$, sp)) | 0;
  if (bit_not_hex) {
    bitlen = slen;
  } else {
    if (slen > Math.trunc(VARBITMAXLEN / 4)) {
      errsave(escontext, $c, 196, 'bit_in')?.(errcode(261), errmsg("bit string length exceeds the maximum allowed (%d)", 2147483640));
      return 0;
    }
    bitlen = slen * 4;
  }
  // Sometimes atttypmod is not supplied. If it is supplied we need to make
  // sure that the bitstring fits.
  if (atttypmod <= 0) {
    atttypmod = bitlen;
  } else if (bitlen !== atttypmod) {
    errsave(escontext, $c, 210, 'bit_in')?.(errcode(101187714), errmsg("bit string length %d does not match type bit(%d)", bitlen, atttypmod));
    return 0;
  }
  len = Math.trunc((atttypmod + 8 - 1) / 8) + 4 + 4 | 0;
  // set to 0 so that *r is always initialised and string is zero-padded
  result = VarBit.palloc(len);
  SET_VARSIZE(result, len);
  result.bit_len = atttypmod;
  r$ = memOf($tmp = result.bit_dat), r = offOf($tmp);
  if (bit_not_hex) {
    // Parse the bit representation of the string
    // We know it fits, as bitlen was compared to atttypmod
    x = HIGHBIT;
    for (; sp$.i8[sp]; ptrTo(sp$, sp++)) {
      if (sp$.i8[sp] === 49 /* '1' */) {
        r$.u8[r] |= x;
      } else if (sp$.i8[sp] !== 48 /* '0' */) {
        errsave(escontext, $c, 232, 'bit_in')?.(errcode(33685634), errmsg("\"%.*s\" is not a valid binary digit", pg_mblen_cstr(ptrTo(sp$, sp)), ptrTo(sp$, sp)));
        return 0;
      }
      x = x >> 1 & 0xff;
      if (x === 0) {
        x = HIGHBIT;
        r++;
      }
    }
  } else {
    // Parse the hex representation of the string
    for (bc = 0; sp$.i8[sp]; ptrTo(sp$, sp++)) {
      if (sp$.i8[sp] >= 48 /* '0' */ && sp$.i8[sp] <= 57 /* '9' */) {
        x = sp$.i8[sp] - 48 /* '0' */ & 0xff;
      } else if (sp$.i8[sp] >= 65 /* 'A' */ && sp$.i8[sp] <= 70 /* 'F' */) {
        x = (sp$.i8[sp] - 65 /* 'A' */ & 0xff) + 10 & 0xff;
      } else if (sp$.i8[sp] >= 97 /* 'a' */ && sp$.i8[sp] <= 102 /* 'f' */) {
        x = (sp$.i8[sp] - 97 /* 'a' */ & 0xff) + 10 & 0xff;
      } else {
        errsave(escontext, $c, 257, 'bit_in')?.(errcode(33685634), errmsg("\"%.*s\" is not a valid hexadecimal digit", pg_mblen_cstr(ptrTo(sp$, sp)), ptrTo(sp$, sp)));
        return 0;
      }
      if (bc) {
        r$.u8[r++] |= x;
        bc = 0;
      } else {
        r$.u8[r] = x << 4 & 0xff;
        bc = 1;
      }
    }
  }
  return VarBitPGetDatum(result);
}

export function bit_out(fcinfo: FunctionCallInfoBaseData): Datum {
  // same as varbit output
  return varbit_out(fcinfo);
}

/** bit_recv      - converts external binary format to bit */
export function bit_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  const atttypmod: number = DatumGetInt32(fcinfo.args[2].value);
  let result: VarBit = null;
  let len: number = 0;
  let bitlen: number = 0;
  bitlen = pq_getmsgint(buf, 4) | 0;
  if (bitlen < 0 || bitlen > VARBITMAXLEN) {
    throw ereport(21, $c, 345, 'bit_recv')(errcode(50462850), errmsg("invalid length in external bit string"));
  }
  // Sometimes atttypmod is not supplied. If it is supplied we need to make
  // sure that the bitstring fits.
  if (atttypmod > 0 && bitlen !== atttypmod) {
    throw ereport(21, $c, 354, 'bit_recv')(errcode(101187714), errmsg("bit string length %d does not match type bit(%d)", bitlen, atttypmod));
  }
  len = Math.trunc((bitlen + 8 - 1) / 8) + 4 + 4 | 0;
  result = VarBit.palloc(len);
  SET_VARSIZE(result, len);
  result.bit_len = bitlen;
  pq_copymsgbytes(buf, result.bit_dat, VARSIZE(result) - 4 - 4 | 0);
  // Make sure last byte is correctly zero-padded
  {
    const pad_: number = (VARSIZE(result) - 4 - 4) * 8 - result.bit_len | 0;
    if (pad_ > 0) {
      result.bit_dat.$add((VARSIZE(result) - 4 - 4) + -1).$put(0, (result.bit_dat.$add((VARSIZE(result) - 4 - 4) + -1).$u8(0) & 0xff << pad_) & 0xff);
    }
  }
  return VarBitPGetDatum(result);
}

/** bit_send      - converts bit to binary format */
export function bit_send(fcinfo: FunctionCallInfoBaseData): Datum {
  // Exactly the same as varbit_send, so share code
  return varbit_send(fcinfo);
}

/**
 * bit()
 * Converts a bit() type to a specific internal length.
 * len is the bitlength specified in the column definition.
 *
 * If doing implicit cast, raise error when source data is wrong length.
 * If doing explicit cast, silently truncate or zero-pad to specified length.
 */
export function bit(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  const len: number = DatumGetInt32(fcinfo.args[1].value);
  const isExplicit: boolean = DatumGetBool(fcinfo.args[2].value);
  let result: VarBit = null;
  let rlen: number = 0;
  // No work if typmod is invalid or supplied data matches it already
  if (len <= 0 || len > VARBITMAXLEN || len === arg.bit_len) {
    return VarBitPGetDatum(arg);
  }
  if (!isExplicit) {
    errsave(fcinfo.context, $c, 404, 'bit')?.(errcode(101187714), errmsg("bit string length %d does not match type bit(%d)", arg.bit_len, len));
    return 0;
  }
  rlen = Math.trunc((len + 8 - 1) / 8) + 4 + 4 | 0;
  // set to 0 so that string is zero-padded
  result = VarBit.palloc(rlen);
  SET_VARSIZE(result, rlen);
  result.bit_len = len;
  memcpy(result.bit_dat, arg.bit_dat, VARSIZE(result) - 4 - 4 < VARSIZE(arg) - 4 - 4 ? VARSIZE(result) - 4 - 4 : VARSIZE(arg) - 4 - 4);
  // Make sure last byte is zero-padded if needed.  This is useless but safe
  // if source data was shorter than target length (we assume the last byte
  // of the source data was itself correctly zero-padded).
  {
    const pad_: number = (VARSIZE(result) - 4 - 4) * 8 - result.bit_len | 0;
    if (pad_ > 0) {
      result.bit_dat.$add((VARSIZE(result) - 4 - 4) + -1).$put(0, (result.bit_dat.$add((VARSIZE(result) - 4 - 4) + -1).$u8(0) & 0xff << pad_) & 0xff);
    }
  }
  return VarBitPGetDatum(result);
}

export function bittypmodin(fcinfo: FunctionCallInfoBaseData): Datum {
  const ta: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  return Int32GetDatum(anybit_typmodin(ta, $("bit")));
}

export function bittypmodout(fcinfo: FunctionCallInfoBaseData): Datum {
  const typmod: number = DatumGetInt32(fcinfo.args[0].value);
  return CStringGetDatum(anybit_typmodout(typmod));
}

/**
 * varbit_in -
 *   converts a string to the internal representation of a bitstring.
 *   This is the same as bit_in except that atttypmod is taken as
 *   the maximum length, not the exact length to force the bitstring to.
 */
export function varbit_in(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const input_string: Ptr = DatumGetCString(fcinfo.args[0].value);
  let atttypmod: number = DatumGetInt32(fcinfo.args[2].value);
  const escontext: Node = fcinfo.context;
  let result: VarBit = null; // The resulting bit string
  let sp$: Mem = null, sp = 0; // pointer into the character string
  let r$: Mem = null, r = 0; // pointer into the result
  let len: number = 0;
  let bitlen: number = 0;
  let slen: number = 0;
  // Length of the whole data structure
  // Number of bits in the bit string
  // Length of the input string
  let bit_not_hex: boolean = false; // false = hex string  true = bit string
  let bc: number = 0;
  let x: number = 0;
  // Check that the first character is a b or an x
  if (input_string.$m.i8[input_string.$o] === 98 /* 'b' */ || input_string.$m.i8[input_string.$o] === 66 /* 'B' */) {
    bit_not_hex = true;
    sp$ = memOf($tmp = input_string.$add(1)), sp = offOf($tmp);
  } else if (input_string.$m.i8[input_string.$o] === 120 /* 'x' */ || input_string.$m.i8[input_string.$o] === 88 /* 'X' */) {
    bit_not_hex = false;
    sp$ = memOf($tmp = input_string.$add(1)), sp = offOf($tmp);
  } else {
    bit_not_hex = true;
    sp$ = memOf(input_string), sp = offOf(input_string);
  }
  // Determine bitlength from input string.  MaxAllocSize ensures a regular
  // input is small enough, but we must check hex input.
  slen = strlen(ptrTo(sp$, sp)) | 0;
  if (bit_not_hex) {
    bitlen = slen;
  } else {
    if (slen > Math.trunc(VARBITMAXLEN / 4)) {
      errsave(escontext, $c, 497, 'varbit_in')?.(errcode(261), errmsg("bit string length exceeds the maximum allowed (%d)", 2147483640));
      return 0;
    }
    bitlen = slen * 4;
  }
  // Sometimes atttypmod is not supplied. If it is supplied we need to make
  // sure that the bitstring fits.
  if (atttypmod <= 0) {
    atttypmod = bitlen;
  } else if (bitlen > atttypmod) {
    errsave(escontext, $c, 511, 'varbit_in')?.(errcode(16777346), errmsg("bit string too long for type bit varying(%d)", atttypmod));
    return 0;
  }
  len = Math.trunc((bitlen + 8 - 1) / 8) + 4 + 4 | 0;
  // set to 0 so that *r is always initialised and string is zero-padded
  result = VarBit.palloc(len);
  SET_VARSIZE(result, len);
  result.bit_len = bitlen < atttypmod ? bitlen : atttypmod;
  r$ = memOf($tmp = result.bit_dat), r = offOf($tmp);
  if (bit_not_hex) {
    // Parse the bit representation of the string
    // We know it fits, as bitlen was compared to atttypmod
    x = HIGHBIT;
    for (; sp$.i8[sp]; ptrTo(sp$, sp++)) {
      if (sp$.i8[sp] === 49 /* '1' */) {
        r$.u8[r] |= x;
      } else if (sp$.i8[sp] !== 48 /* '0' */) {
        errsave(escontext, $c, 533, 'varbit_in')?.(errcode(33685634), errmsg("\"%.*s\" is not a valid binary digit", pg_mblen_cstr(ptrTo(sp$, sp)), ptrTo(sp$, sp)));
        return 0;
      }
      x = x >> 1 & 0xff;
      if (x === 0) {
        x = HIGHBIT;
        r++;
      }
    }
  } else {
    // Parse the hex representation of the string
    for (bc = 0; sp$.i8[sp]; ptrTo(sp$, sp++)) {
      if (sp$.i8[sp] >= 48 /* '0' */ && sp$.i8[sp] <= 57 /* '9' */) {
        x = sp$.i8[sp] - 48 /* '0' */ & 0xff;
      } else if (sp$.i8[sp] >= 65 /* 'A' */ && sp$.i8[sp] <= 70 /* 'F' */) {
        x = (sp$.i8[sp] - 65 /* 'A' */ & 0xff) + 10 & 0xff;
      } else if (sp$.i8[sp] >= 97 /* 'a' */ && sp$.i8[sp] <= 102 /* 'f' */) {
        x = (sp$.i8[sp] - 97 /* 'a' */ & 0xff) + 10 & 0xff;
      } else {
        errsave(escontext, $c, 558, 'varbit_in')?.(errcode(33685634), errmsg("\"%.*s\" is not a valid hexadecimal digit", pg_mblen_cstr(ptrTo(sp$, sp)), ptrTo(sp$, sp)));
        return 0;
      }
      if (bc) {
        r$.u8[r++] |= x;
        bc = 0;
      } else {
        r$.u8[r] = x << 4 & 0xff;
        bc = 1;
      }
    }
  }
  return VarBitPGetDatum(result);
}

/**
 * varbit_out -
 *   Prints the string as bits to preserve length accurately
 *
 * XXX varbit_recv() and hex input to varbit_in() can load a value that this
 * cannot emit.  Consider using hex output for such values.
 */
export function varbit_out(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const s: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  let result: Ptr = null;
  let r$: Mem = null, r = 0;
  let sp$: Mem = null, sp = 0;
  let x: number = 0;
  let i: number = 0;
  let k: number = 0;
  let len: number = 0;
  // Assertion to help catch any bit functions that don't pad correctly
  len = s.bit_len;
  result = palloc(len + 1);
  sp$ = memOf($tmp = s.bit_dat), sp = offOf($tmp);
  r$ = memOf(result), r = offOf(result);
  for (i = 0; i <= len - BITS_PER_BYTE; i += BITS_PER_BYTE, sp++) {
    // print full bytes
    x = sp$.u8[sp];
    for (k = 0; k < BITS_PER_BYTE; k++) {
      r$.i8[r++] = toInt8(x & 0x80 ? 49 /* '1' */ : 48 /* '0' */);
      x = x << 1 & 0xff;
    }
  }
  if (i < len) {
    // print the last partial byte
    x = sp$.u8[sp];
    for (k = i; k < len; k++) {
      r$.i8[r++] = toInt8(x & 0x80 ? 49 /* '1' */ : 48 /* '0' */);
      x = x << 1 & 0xff;
    }
  }
  r$.i8[r] = 0 /* \x0 */;
  return CStringGetDatum(result);
}

/**
 *   varbit_recv      - converts external binary format to varbit
 *
 * External format is the bitlen as an int32, then the byte array.
 */
export function varbit_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  const atttypmod: number = DatumGetInt32(fcinfo.args[2].value);
  let result: VarBit = null;
  let len: number = 0;
  let bitlen: number = 0;
  bitlen = pq_getmsgint(buf, 4) | 0;
  if (bitlen < 0 || bitlen > VARBITMAXLEN) {
    throw ereport(21, $c, 650, 'varbit_recv')(errcode(50462850), errmsg("invalid length in external bit string"));
  }
  // Sometimes atttypmod is not supplied. If it is supplied we need to make
  // sure that the bitstring fits.
  if (atttypmod > 0 && bitlen > atttypmod) {
    throw ereport(21, $c, 659, 'varbit_recv')(errcode(16777346), errmsg("bit string too long for type bit varying(%d)", atttypmod));
  }
  len = Math.trunc((bitlen + 8 - 1) / 8) + 4 + 4 | 0;
  result = VarBit.palloc(len);
  SET_VARSIZE(result, len);
  result.bit_len = bitlen;
  pq_copymsgbytes(buf, result.bit_dat, VARSIZE(result) - 4 - 4 | 0);
  // Make sure last byte is correctly zero-padded
  {
    const pad_: number = (VARSIZE(result) - 4 - 4) * 8 - result.bit_len | 0;
    if (pad_ > 0) {
      result.bit_dat.$add((VARSIZE(result) - 4 - 4) + -1).$put(0, (result.bit_dat.$add((VARSIZE(result) - 4 - 4) + -1).$u8(0) & 0xff << pad_) & 0xff);
    }
  }
  return VarBitPGetDatum(result);
}

/** varbit_send      - converts varbit to binary format */
export function varbit_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const s: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint32(buf, s.bit_len >>> 0);
  pq_sendbytes(buf, s.bit_dat, VARSIZE(s) - 4 - 4 | 0);
  return pq_endtypsend(buf) ?? 0;
}

/**
 * varbit_support()
 *
 * Planner support function for the varbit() length coercion function.
 *
 * Currently, the only interesting thing we can do is flatten calls that set
 * the new maximum length >= the previous maximum length.  We can ignore the
 * isExplicit argument, since that only affects truncation cases.
 */
export function varbit_support(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  let ret: Node = null;
  if (rawreq.type === T_SupportRequestSimplify) {
    const req: SupportRequestSimplify = rawreq as any as SupportRequestSimplify;
    const expr: FuncExpr = req.fcall;
    let typmod: Node = null;
    typmod = list_nth_cell(expr.args, 1).ptr_value;
    if (typmod.type === T_Const && !(typmod as any as Const).constisnull) {
      const source: Node = list_nth_cell(expr.args, 0).ptr_value;
      const new_typmod: number = DatumGetInt32((typmod as any as Const).constvalue);
      const old_max: number = exprTypmod(source);
      const new_max: number = new_typmod;
      // Note: varbit() treats typmod 0 as invalid, so we do too
      if (new_max <= 0 || old_max > 0 && old_max <= new_max) {
        ret = relabel_to_typmod(source, new_typmod);
      }
    }
  }
  return ret ?? 0;
}

/**
 * varbit()
 * Converts a varbit() type to a specific internal length.
 * len is the maximum bitlength specified in the column definition.
 *
 * If doing implicit cast, raise error when source data is too long.
 * If doing explicit cast, silently truncate to max length.
 */
export function varbit(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  const len: number = DatumGetInt32(fcinfo.args[1].value);
  const isExplicit: boolean = DatumGetBool(fcinfo.args[2].value);
  let result: VarBit = null;
  let rlen: number = 0;
  // No work if typmod is invalid or supplied data matches it already
  if (len <= 0 || len >= arg.bit_len) {
    return VarBitPGetDatum(arg);
  }
  if (!isExplicit) {
    errsave(fcinfo.context, $c, 755, 'varbit')?.(errcode(16777346), errmsg("bit string too long for type bit varying(%d)", len));
    return 0;
  }
  rlen = Math.trunc((len + 8 - 1) / 8) + 4 + 4 | 0;
  result = VarBit.palloc(rlen);
  SET_VARSIZE(result, rlen);
  result.bit_len = len;
  memcpy(result.bit_dat, arg.bit_dat, VARSIZE(result) - 4 - 4);
  // Make sure last byte is correctly zero-padded
  {
    const pad_: number = (VARSIZE(result) - 4 - 4) * 8 - result.bit_len | 0;
    if (pad_ > 0) {
      result.bit_dat.$add((VARSIZE(result) - 4 - 4) + -1).$put(0, (result.bit_dat.$add((VARSIZE(result) - 4 - 4) + -1).$u8(0) & 0xff << pad_) & 0xff);
    }
  }
  return VarBitPGetDatum(result);
}

export function varbittypmodin(fcinfo: FunctionCallInfoBaseData): Datum {
  const ta: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
  return Int32GetDatum(anybit_typmodin(ta, $("varbit")));
}

export function varbittypmodout(fcinfo: FunctionCallInfoBaseData): Datum {
  const typmod: number = DatumGetInt32(fcinfo.args[0].value);
  return CStringGetDatum(anybit_typmodout(typmod));
}

// Comparison operators
//
// We only need one set of comparison operators for bitstrings, as the lengths
// are stored in the same way for zero-padded and varying bit strings.
//
// Note that the standard is not unambiguous about the comparison between
// zero-padded bit strings and varying bitstrings. If the same value is written
// into a zero padded bitstring as into a varying bitstring, but the zero
// padded bitstring has greater length, it will be bigger.
//
// Zeros from the beginning of a bitstring cannot simply be ignored, as they
// may be part of a bit string and may be significant.
//
// Note: btree indexes need these routines not to leak memory; therefore,
// be careful to free working copies of toasted datums.  Most places don't
// need to be so careful.

/**
 * bit_cmp
 *
 * Compares two bitstrings and returns <0, 0, >0 depending on whether the first
 * string is smaller, equal, or bigger than the second. All bits are considered
 * and additional zero bits may make one string smaller/larger than the other,
 * even if their zero-padded values would be the same.
 */
export function bit_cmp(arg1: VarBit, arg2: VarBit): number {
  let bitlen1: number = 0;
  let bytelen1: number = 0;
  let bitlen2: number = 0;
  let bytelen2: number = 0;
  let cmp: number = 0;
  bytelen1 = VARSIZE(arg1) - 4 - 4 | 0;
  bytelen2 = VARSIZE(arg2) - 4 - 4 | 0;
  cmp = memcmp(arg1.bit_dat, arg2.bit_dat, bytelen1 < bytelen2 ? bytelen1 : bytelen2);
  if (cmp === 0) {
    bitlen1 = arg1.bit_len;
    bitlen2 = arg2.bit_len;
    if (bitlen1 !== bitlen2) {
      cmp = bitlen1 < bitlen2 ? -1 : 1;
    }
  }
  return cmp;
}

export function biteq(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  const arg2: VarBit = DatumGetVarBitP(fcinfo.args[1].value);
  let result: boolean = false;
  let bitlen1: number = 0;
  let bitlen2: number = 0;
  bitlen1 = arg1.bit_len;
  bitlen2 = arg2.bit_len;
  // fast path for different-length inputs
  if (bitlen1 !== bitlen2) {
    result = false;
  } else {
    result = bit_cmp(arg1, arg2) === 0;
  }
  if (!samePtr(arg1, VarBit.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, VarBit.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(arg2);
  }
  return BoolGetDatum(result);
}

export function bitne(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  const arg2: VarBit = DatumGetVarBitP(fcinfo.args[1].value);
  let result: boolean = false;
  let bitlen1: number = 0;
  let bitlen2: number = 0;
  bitlen1 = arg1.bit_len;
  bitlen2 = arg2.bit_len;
  // fast path for different-length inputs
  if (bitlen1 !== bitlen2) {
    result = true;
  } else {
    result = bit_cmp(arg1, arg2) !== 0;
  }
  if (!samePtr(arg1, VarBit.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, VarBit.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(arg2);
  }
  return BoolGetDatum(result);
}

export function bitlt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  const arg2: VarBit = DatumGetVarBitP(fcinfo.args[1].value);
  let result: boolean = false;
  result = bit_cmp(arg1, arg2) < 0;
  if (!samePtr(arg1, VarBit.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, VarBit.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(arg2);
  }
  return BoolGetDatum(result);
}

export function bitle(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  const arg2: VarBit = DatumGetVarBitP(fcinfo.args[1].value);
  let result: boolean = false;
  result = bit_cmp(arg1, arg2) <= 0;
  if (!samePtr(arg1, VarBit.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, VarBit.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(arg2);
  }
  return BoolGetDatum(result);
}

export function bitgt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  const arg2: VarBit = DatumGetVarBitP(fcinfo.args[1].value);
  let result: boolean = false;
  result = bit_cmp(arg1, arg2) > 0;
  if (!samePtr(arg1, VarBit.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, VarBit.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(arg2);
  }
  return BoolGetDatum(result);
}

export function bitge(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  const arg2: VarBit = DatumGetVarBitP(fcinfo.args[1].value);
  let result: boolean = false;
  result = bit_cmp(arg1, arg2) >= 0;
  if (!samePtr(arg1, VarBit.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, VarBit.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(arg2);
  }
  return BoolGetDatum(result);
}

export function bitcmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  const arg2: VarBit = DatumGetVarBitP(fcinfo.args[1].value);
  let result: number = 0;
  result = bit_cmp(arg1, arg2);
  if (!samePtr(arg1, VarBit.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(arg1);
  }
  if (!samePtr(arg2, VarBit.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(arg2);
  }
  return Int32GetDatum(result);
}

/**
 * bitcat
 * Concatenation of bit strings
 */
export function bitcat(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  const arg2: VarBit = DatumGetVarBitP(fcinfo.args[1].value);
  return VarBitPGetDatum(bit_catenate(arg1, arg2));
}

export function bit_catenate(arg1: VarBit, arg2: VarBit): VarBit {
  let $tmp: Ptr;
  let result: VarBit = null;
  let bitlen1: number = 0;
  let bitlen2: number = 0;
  let bytelen: number = 0;
  let bit1pad: number = 0;
  let bit2shift: number = 0;
  let pr$: Mem = null, pr = 0;
  let pa$: Mem = null, pa = 0;
  bitlen1 = arg1.bit_len;
  bitlen2 = arg2.bit_len;
  if (bitlen1 > VARBITMAXLEN - bitlen2) {
    throw ereport(21, $c, 992, 'bit_catenate')(errcode(261), errmsg("bit string length exceeds the maximum allowed (%d)", 2147483640));
  }
  bytelen = Math.trunc((bitlen1 + bitlen2 + 8 - 1) / 8) + 4 + 4 | 0;
  result = VarBit.palloc(bytelen);
  SET_VARSIZE(result, bytelen);
  result.bit_len = bitlen1 + bitlen2;
  // Copy the first bitstring in
  memcpy(result.bit_dat, arg1.bit_dat, VARSIZE(arg1) - 4 - 4);
  // Copy the second bit string
  bit1pad = (VARSIZE(arg1) - 4 - 4) * 8 - arg1.bit_len | 0;
  if (bit1pad === 0) {
    memcpy(result.bit_dat.$add(VARSIZE(arg1) - 4 - 4), arg2.bit_dat, VARSIZE(arg2) - 4 - 4);
  } else if (bitlen2 > 0) {
    // We need to shift all the bits to fit
    bit2shift = BITS_PER_BYTE - bit1pad;
    pr$ = memOf($tmp = result.bit_dat.$add((VARSIZE(arg1) - 4 - 4) + -1)), pr = offOf($tmp);
    for (pa$ = memOf($tmp = arg2.bit_dat), pa = offOf($tmp); pa < arg2.$add(VARSIZE(arg2)).$o; ptrTo(pa$, pa++)) {
      pr$.u8[pr] |= pa$.u8[pa] >> bit2shift & BITMASK;
      pr++;
      if (pr < result.$add(VARSIZE(result)).$o) {
        pr$.u8[pr] = (pa$.u8[pa] << bit1pad & BITMASK) & 0xff;
      }
    }
  }
  // The pad bits should be already zero at this point
  return result;
}

/**
 * bitsubstr
 * retrieve a substring from the bit string.
 * Note, s is 1-based.
 * SQL draft 6.10 9)
 */
export function bitsubstr(fcinfo: FunctionCallInfoBaseData): Datum {
  return VarBitPGetDatum(bitsubstring(DatumGetVarBitP(fcinfo.args[0].value), DatumGetInt32(fcinfo.args[1].value), DatumGetInt32(fcinfo.args[2].value), false));
}

export function bitsubstr_no_len(fcinfo: FunctionCallInfoBaseData): Datum {
  return VarBitPGetDatum(bitsubstring(DatumGetVarBitP(fcinfo.args[0].value), DatumGetInt32(fcinfo.args[1].value), -1, true));
}

export function bitsubstring(arg: VarBit, s: number, l: number, length_not_specified: boolean): VarBit {
  let $tmp: Ptr;
  let $n: number;
  let result: VarBit = null;
  let bitlen: number = 0;
  let rbitlen: number = 0;
  let len: number = 0;
  let ishift: number = 0;
  let i: number = 0;
  let e: number = 0;
  let s1: number = 0;
  let e1: number = 0;
  let r$: Mem = null, r = 0;
  let ps$: Mem = null, ps = 0;
  bitlen = arg.bit_len;
  s1 = s > 1 ? s : 1;
  // If we do not have an upper bound, use end of string
  if (length_not_specified) {
    e1 = bitlen + 1;
  } else if (l < 0) {
    // SQL99 says to throw an error for E < S, i.e., negative length
    throw ereport(21, $c, 1079, 'bitsubstring')(errcode(17039490), errmsg("negative substring length not allowed"));
    e1 = -1; // silence stupider compilers
  } else if (($n = s + l) !== (e = $n | 0)) {
    // L could be large enough for S + L to overflow, in which case the
    // substring must run to end of string.
    e1 = bitlen + 1;
  } else {
    e1 = e < bitlen + 1 ? e : bitlen + 1;
  }
  if (s1 > bitlen || e1 <= s1) {
    // Need to return a zero-length bitstring
    len = 8;
    result = VarBit.palloc(len);
    SET_VARSIZE(result, len);
    result.bit_len = 0;
  } else {
    // OK, we've got a true substring starting at position s1-1 and ending
    // at position e1-1
    rbitlen = e1 - s1;
    len = Math.trunc((rbitlen + 8 - 1) / 8) + 4 + 4 | 0;
    result = VarBit.palloc(len);
    SET_VARSIZE(result, len);
    result.bit_len = rbitlen;
    len = len - (VARHDRSZ + VARBITHDRSZ) | 0;
    // Are we copying from a byte boundary?
    if ((s1 - 1) % BITS_PER_BYTE === 0) {
      // Yep, we are copying bytes
      memcpy(result.bit_dat, arg.bit_dat.$add(Math.trunc((s1 - 1) / BITS_PER_BYTE)), len);
    } else {
      // Figure out how much we need to shift the sequence by
      ishift = (s1 - 1) % BITS_PER_BYTE;
      r$ = memOf($tmp = result.bit_dat), r = offOf($tmp);
      ps$ = memOf($tmp = arg.bit_dat.$add(Math.trunc((s1 - 1) / BITS_PER_BYTE))), ps = offOf($tmp);
      for (i = 0; i < len; i++) {
        r$.u8[r] = (ps$.u8[ps] << ishift & BITMASK) & 0xff;
        if (++ps < arg.$add(VARSIZE(arg)).$o) {
          r$.u8[r] |= ps$.u8[ps] >> BITS_PER_BYTE - ishift;
        }
        r++;
      }
    }
    // Make sure last byte is correctly zero-padded
    {
      const pad_: number = (VARSIZE(result) - 4 - 4) * 8 - result.bit_len | 0;
      if (pad_ > 0) {
        result.bit_dat.$add((VARSIZE(result) - 4 - 4) + -1).$put(0, (result.bit_dat.$add((VARSIZE(result) - 4 - 4) + -1).$u8(0) & 0xff << pad_) & 0xff);
      }
    }
  }
  return result;
}

/**
 * bitoverlay
 * Replace specified substring of first string with second
 *
 * The SQL standard defines OVERLAY() in terms of substring and concatenation.
 * This code is a direct implementation of what the standard says.
 */
export function bitoverlay(fcinfo: FunctionCallInfoBaseData): Datum {
  const t1: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  const t2: VarBit = DatumGetVarBitP(fcinfo.args[1].value);
  const sp: number = DatumGetInt32(fcinfo.args[2].value); // substring start position
  const sl: number = DatumGetInt32(fcinfo.args[3].value); // substring length
  return VarBitPGetDatum(bit_overlay(t1, t2, sp, sl));
}

export function bitoverlay_no_len(fcinfo: FunctionCallInfoBaseData): Datum {
  const t1: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  const t2: VarBit = DatumGetVarBitP(fcinfo.args[1].value);
  const sp: number = DatumGetInt32(fcinfo.args[2].value); // substring start position
  let sl: number = 0;
  sl = t2.bit_len; // defaults to length(t2)
  return VarBitPGetDatum(bit_overlay(t1, t2, sp, sl));
}

export function bit_overlay(t1: VarBit, t2: VarBit, sp: number, sl: number): VarBit {
  let $n: number;
  let result: VarBit = null;
  let s1: VarBit = null;
  let s2: VarBit = null;
  let sp_pl_sl: number = 0;
  // Check for possible integer-overflow cases.  For negative sp, throw a
  // "substring length" error because that's what should be expected
  // according to the spec's definition of OVERLAY().
  if (sp <= 0) {
    throw ereport(21, $c, 1189, 'bit_overlay')(errcode(17039490), errmsg("negative substring length not allowed"));
  }
  if (($n = sp + sl) !== (sp_pl_sl = $n | 0)) {
    throw ereport(21, $c, 1193, 'bit_overlay')(errcode(50331778), errmsg("integer out of range"));
  }
  s1 = bitsubstring(t1, 1, sp - 1, false);
  s2 = bitsubstring(t1, sp_pl_sl, -1, true);
  result = bit_catenate(s1, t2);
  result = bit_catenate(result, s2);
  return result;
}

/**
 * bit_count
 *
 * Returns the number of bits set in a bit string.
 */
export function bit_bit_count(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  return Int64GetDatum(BigInt.asIntN(64, pg_popcount(arg.bit_dat, VARSIZE(arg) - 4 - 4 | 0)));
}

/**
 * bitlength, bitoctetlength
 * Return the length of a bit string
 */
export function bitlength(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  return Int32GetDatum(arg.bit_len);
}

export function bitoctetlength(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  return Int32GetDatum(VARSIZE(arg) - 4 - 4 | 0);
}

/**
 * bit_and
 * perform a logical AND on two bit strings.
 */
export function bit_and(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const arg1: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  const arg2: VarBit = DatumGetVarBitP(fcinfo.args[1].value);
  let result: VarBit = null;
  let len: number = 0;
  let bitlen1: number = 0;
  let bitlen2: number = 0;
  let i: number = 0;
  let p1$: Mem = null, p1 = 0;
  let p2$: Mem = null, p2 = 0;
  let r$: Mem = null, r = 0;
  bitlen1 = arg1.bit_len;
  bitlen2 = arg2.bit_len;
  if (bitlen1 !== bitlen2) {
    throw ereport(21, $c, 1259, 'bit_and')(errcode(101187714), errmsg("cannot AND bit strings of different sizes"));
  }
  len = VARSIZE(arg1) | 0;
  result = VarBit.palloc(len);
  SET_VARSIZE(result, len);
  result.bit_len = bitlen1;
  p1$ = memOf($tmp = arg1.bit_dat), p1 = offOf($tmp);
  p2$ = memOf($tmp = arg2.bit_dat), p2 = offOf($tmp);
  r$ = memOf($tmp = result.bit_dat), r = offOf($tmp);
  for (i = 0; i < VARSIZE(arg1) - 4 - 4; i++) {
    r$.u8[r++] = (p1$.u8[p1++] & p2$.u8[p2++]) & 0xff;
  }
  // Padding is not needed as & of 0 pads is 0
  return VarBitPGetDatum(result);
}

/**
 * bit_or
 * perform a logical OR on two bit strings.
 */
export function bit_or(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const arg1: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  const arg2: VarBit = DatumGetVarBitP(fcinfo.args[1].value);
  let result: VarBit = null;
  let len: number = 0;
  let bitlen1: number = 0;
  let bitlen2: number = 0;
  let i: number = 0;
  let p1$: Mem = null, p1 = 0;
  let p2$: Mem = null, p2 = 0;
  let r$: Mem = null, r = 0;
  bitlen1 = arg1.bit_len;
  bitlen2 = arg2.bit_len;
  if (bitlen1 !== bitlen2) {
    throw ereport(21, $c, 1300, 'bit_or')(errcode(101187714), errmsg("cannot OR bit strings of different sizes"));
  }
  len = VARSIZE(arg1) | 0;
  result = VarBit.palloc(len);
  SET_VARSIZE(result, len);
  result.bit_len = bitlen1;
  p1$ = memOf($tmp = arg1.bit_dat), p1 = offOf($tmp);
  p2$ = memOf($tmp = arg2.bit_dat), p2 = offOf($tmp);
  r$ = memOf($tmp = result.bit_dat), r = offOf($tmp);
  for (i = 0; i < VARSIZE(arg1) - 4 - 4; i++) {
    r$.u8[r++] = (p1$.u8[p1++] | p2$.u8[p2++]) & 0xff;
  }
  // Padding is not needed as | of 0 pads is 0
  return VarBitPGetDatum(result);
}

/**
 * bitxor
 * perform a logical XOR on two bit strings.
 */
export function bitxor(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const arg1: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  const arg2: VarBit = DatumGetVarBitP(fcinfo.args[1].value);
  let result: VarBit = null;
  let len: number = 0;
  let bitlen1: number = 0;
  let bitlen2: number = 0;
  let i: number = 0;
  let p1$: Mem = null, p1 = 0;
  let p2$: Mem = null, p2 = 0;
  let r$: Mem = null, r = 0;
  bitlen1 = arg1.bit_len;
  bitlen2 = arg2.bit_len;
  if (bitlen1 !== bitlen2) {
    throw ereport(21, $c, 1340, 'bitxor')(errcode(101187714), errmsg("cannot XOR bit strings of different sizes"));
  }
  len = VARSIZE(arg1) | 0;
  result = VarBit.palloc(len);
  SET_VARSIZE(result, len);
  result.bit_len = bitlen1;
  p1$ = memOf($tmp = arg1.bit_dat), p1 = offOf($tmp);
  p2$ = memOf($tmp = arg2.bit_dat), p2 = offOf($tmp);
  r$ = memOf($tmp = result.bit_dat), r = offOf($tmp);
  for (i = 0; i < VARSIZE(arg1) - 4 - 4; i++) {
    r$.u8[r++] = (p1$.u8[p1++] ^ p2$.u8[p2++]) & 0xff;
  }
  // Padding is not needed as ^ of 0 pads is 0
  return VarBitPGetDatum(result);
}

/**
 * bitnot
 * perform a logical NOT on a bit string.
 */
export function bitnot(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const arg: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  let result: VarBit = null;
  let p$: Mem = null, p = 0;
  let r$: Mem = null, r = 0;
  result = VarBit.palloc(VARSIZE(arg));
  SET_VARSIZE(result, VARSIZE(arg));
  result.bit_len = arg.bit_len;
  p$ = memOf($tmp = arg.bit_dat), p = offOf($tmp);
  r$ = memOf($tmp = result.bit_dat), r = offOf($tmp);
  for (; p < arg.$add(VARSIZE(arg)).$o; ptrTo(p$, p++)) {
    r$.u8[r++] = ~p$.u8[p] & 0xff;
  }
  // Must zero-pad the result, because extra bits are surely 1's here
  {
    const pad_: number = (VARSIZE(result) - 4 - 4) * 8 - result.bit_len | 0;
    if (pad_ > 0) {
      r$.u8[r - 1] &= 0xff << pad_;
    }
  }
  return VarBitPGetDatum(result);
}

/**
 * bitshiftleft
 * do a left shift (i.e. towards the beginning of the string)
 */
export function bitshiftleft(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const arg: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  let shft: number = DatumGetInt32(fcinfo.args[1].value);
  let result: VarBit = null;
  let byte_shift: number = 0;
  let ishift: number = 0;
  let len: number = 0;
  let p$: Mem = null, p = 0;
  let r$: Mem = null, r = 0;
  // Negative shift is a shift to the right
  if (shft < 0) {
    // Prevent integer overflow in negation
    if (shft < -VARBITMAXLEN) {
      shft = -VARBITMAXLEN;
    }
    return DirectFunctionCall2Coll(bitshiftright, 0, VarBitPGetDatum(arg), Int32GetDatum(-shft));
  }
  result = VarBit.palloc(VARSIZE(arg));
  SET_VARSIZE(result, VARSIZE(arg));
  result.bit_len = arg.bit_len;
  r$ = memOf($tmp = result.bit_dat), r = offOf($tmp);
  // If we shifted all the bits out, return an all-zero string
  if (shft >= arg.bit_len) {
    memset(ptrTo(r$, r), 0, VARSIZE(arg) - 4 - 4);
    return VarBitPGetDatum(result);
  }
  byte_shift = Math.trunc(shft / BITS_PER_BYTE);
  ishift = shft % BITS_PER_BYTE;
  p$ = memOf($tmp = arg.bit_dat.$add(byte_shift)), p = offOf($tmp);
  if (ishift === 0) {
    // Special case: we can do a memcpy
    len = VARSIZE(arg) - 4 - 4 - byte_shift | 0;
    memcpy(ptrTo(r$, r), ptrTo(p$, p), len);
    memset(ptrTo(r$, r + len), 0, byte_shift);
  } else {
    for (; p < arg.$add(VARSIZE(arg)).$o; ptrTo(r$, r++)) {
      r$.u8[r] = p$.u8[p] << ishift & 0xff;
      if (++p < arg.$add(VARSIZE(arg)).$o) {
        r$.u8[r] |= p$.u8[p] >> BITS_PER_BYTE - ishift;
      }
    }
    for (; r < result.$add(VARSIZE(result)).$o; ptrTo(r$, r++)) {
      r$.u8[r] = 0;
    }
  }
  // The pad bits should be already zero at this point
  return VarBitPGetDatum(result);
}

/**
 * bitshiftright
 * do a right shift (i.e. towards the end of the string)
 */
export function bitshiftright(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const arg: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  let shft: number = DatumGetInt32(fcinfo.args[1].value);
  let result: VarBit = null;
  let byte_shift: number = 0;
  let ishift: number = 0;
  let len: number = 0;
  let p$: Mem = null, p = 0;
  let r$: Mem = null, r = 0;
  // Negative shift is a shift to the left
  if (shft < 0) {
    // Prevent integer overflow in negation
    if (shft < -VARBITMAXLEN) {
      shft = -VARBITMAXLEN;
    }
    return DirectFunctionCall2Coll(bitshiftleft, 0, VarBitPGetDatum(arg), Int32GetDatum(-shft));
  }
  result = VarBit.palloc(VARSIZE(arg));
  SET_VARSIZE(result, VARSIZE(arg));
  result.bit_len = arg.bit_len;
  r$ = memOf($tmp = result.bit_dat), r = offOf($tmp);
  // If we shifted all the bits out, return an all-zero string
  if (shft >= arg.bit_len) {
    memset(ptrTo(r$, r), 0, VARSIZE(arg) - 4 - 4);
    return VarBitPGetDatum(result);
  }
  byte_shift = Math.trunc(shft / BITS_PER_BYTE);
  ishift = shft % BITS_PER_BYTE;
  p$ = memOf($tmp = arg.bit_dat), p = offOf($tmp);
  // Set the first part of the result to 0
  memset(ptrTo(r$, r), 0, byte_shift);
  r += byte_shift;
  if (ishift === 0) {
    // Special case: we can do a memcpy
    len = VARSIZE(arg) - 4 - 4 - byte_shift | 0;
    memcpy(ptrTo(r$, r), ptrTo(p$, p), len);
    r += len;
  } else {
    if (r < result.$add(VARSIZE(result)).$o) {
      r$.u8[r] = 0; // initialize first byte
    }
    for (; r < result.$add(VARSIZE(result)).$o; ptrTo(p$, p++)) {
      r$.u8[r] |= p$.u8[p] >> ishift;
      if (++r < result.$add(VARSIZE(result)).$o) {
        r$.u8[r] = (p$.u8[p] << BITS_PER_BYTE - ishift & BITMASK) & 0xff;
      }
    }
  }
  // We may have shifted 1's into the pad bits, so fix that
  {
    const pad_: number = (VARSIZE(result) - 4 - 4) * 8 - result.bit_len | 0;
    if (pad_ > 0) {
      r$.u8[r - 1] &= 0xff << pad_;
    }
  }
  return VarBitPGetDatum(result);
}

/**
 * This is not defined in any standard. We retain the natural ordering of
 * bits here, as it just seems more intuitive.
 */
export function bitfromint4(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const a: number = DatumGetInt32(fcinfo.args[0].value);
  let typmod: number = DatumGetInt32(fcinfo.args[1].value);
  let result: VarBit = null;
  let r$: Mem = null, r = 0;
  let rlen: number = 0;
  let destbitsleft: number = 0;
  let srcbitsleft: number = 0;
  if (typmod <= 0 || typmod > VARBITMAXLEN) {
    typmod = 1; // default bit length
  }
  rlen = Math.trunc((typmod + 8 - 1) / 8) + 4 + 4 | 0;
  result = VarBit.palloc(rlen);
  SET_VARSIZE(result, rlen);
  result.bit_len = typmod;
  r$ = memOf($tmp = result.bit_dat), r = offOf($tmp);
  destbitsleft = typmod;
  srcbitsleft = 32;
  // drop any input bits that don't fit
  srcbitsleft = srcbitsleft < destbitsleft ? srcbitsleft : destbitsleft;
  // sign-fill any excess bytes in output
  while (destbitsleft >= srcbitsleft + 8) {
    r$.u8[r++] = (a < 0 ? BITMASK : 0) & 0xff;
    destbitsleft -= 8;
  }
  // store first fractional byte
  if (destbitsleft > srcbitsleft) {
    let val: number = a >> destbitsleft - 8 >>> 0;
    // Force sign-fill in case the compiler implements >> as zero-fill
    if (a < 0) {
      val = (val | (4294967295 << srcbitsleft + 8 - destbitsleft) >>> 0) >>> 0;
    }
    r$.u8[r++] = (val & BITMASK) & 0xff;
    destbitsleft -= 8;
  }
  // Now srcbitsleft and destbitsleft are the same, need not track both
  // store whole bytes
  while (destbitsleft >= 8) {
    r$.u8[r++] = (a >> destbitsleft - 8 & BITMASK) & 0xff;
    destbitsleft -= 8;
  }
  // store last fractional byte
  if (destbitsleft > 0) {
    r$.u8[r] = (a << 8 - destbitsleft & BITMASK) & 0xff;
  }
  return VarBitPGetDatum(result);
}

export function bittoint4(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const arg: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  let result: number = 0;
  let r$: Mem = null, r = 0;
  // Check that the bit string is not too long
  if (arg.bit_len > 4 * BITS_PER_BYTE) {
    errsave(fcinfo.context, $c, 1594, 'bittoint4')?.(errcode(50331778), errmsg("integer out of range"));
    return 0;
  }
  result = 0;
  for (r$ = memOf($tmp = arg.bit_dat), r = offOf($tmp); r < arg.$add(VARSIZE(arg)).$o; ptrTo(r$, r++)) {
    result = (result << BITS_PER_BYTE) >>> 0;
    result = (result | r$.u8[r]) >>> 0;
  }
  // Now shift the result to take account of the padding at the end
  result = result >>> (VARSIZE(arg) - 4 - 4) * 8 - arg.bit_len;
  return Int32GetDatum(result | 0);
}

export function bitfromint8(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const a: bigint = DatumGetInt64(fcinfo.args[0].value);
  let typmod: number = DatumGetInt32(fcinfo.args[1].value);
  let result: VarBit = null;
  let r$: Mem = null, r = 0;
  let rlen: number = 0;
  let destbitsleft: number = 0;
  let srcbitsleft: number = 0;
  if (typmod <= 0 || typmod > VARBITMAXLEN) {
    typmod = 1; // default bit length
  }
  rlen = Math.trunc((typmod + 8 - 1) / 8) + 4 + 4 | 0;
  result = VarBit.palloc(rlen);
  SET_VARSIZE(result, rlen);
  result.bit_len = typmod;
  r$ = memOf($tmp = result.bit_dat), r = offOf($tmp);
  destbitsleft = typmod;
  srcbitsleft = 64;
  // drop any input bits that don't fit
  srcbitsleft = srcbitsleft < destbitsleft ? srcbitsleft : destbitsleft;
  // sign-fill any excess bytes in output
  while (destbitsleft >= srcbitsleft + 8) {
    r$.u8[r++] = (a < 0n ? BITMASK : 0) & 0xff;
    destbitsleft -= 8;
  }
  // store first fractional byte
  if (destbitsleft > srcbitsleft) {
    let val: number = Number(BigInt.asUintN(32, a >> BigInt(destbitsleft - 8 & 63)));
    // Force sign-fill in case the compiler implements >> as zero-fill
    if (a < 0n) {
      val = (val | (4294967295 << srcbitsleft + 8 - destbitsleft) >>> 0) >>> 0;
    }
    r$.u8[r++] = (val & BITMASK) & 0xff;
    destbitsleft -= 8;
  }
  // Now srcbitsleft and destbitsleft are the same, need not track both
  // store whole bytes
  while (destbitsleft >= 8) {
    r$.u8[r++] = Number(BigInt.asUintN(8, a >> BigInt(destbitsleft - 8 & 63) & 255n));
    destbitsleft -= 8;
  }
  // store last fractional byte
  if (destbitsleft > 0) {
    r$.u8[r] = Number(BigInt.asUintN(8, BigInt.asIntN(64, a << BigInt(8 - destbitsleft & 63)) & 255n));
  }
  return VarBitPGetDatum(result);
}

export function bittoint8(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const arg: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  let result: bigint = 0n;
  let r$: Mem = null, r = 0;
  // Check that the bit string is not too long
  if (arg.bit_len > 8 * BITS_PER_BYTE) {
    errsave(fcinfo.context, $c, 1674, 'bittoint8')?.(errcode(50331778), errmsg("bigint out of range"));
    return 0;
  }
  result = 0n;
  for (r$ = memOf($tmp = arg.bit_dat), r = offOf($tmp); r < arg.$add(VARSIZE(arg)).$o; ptrTo(r$, r++)) {
    result = BigInt.asUintN(64, result << 8n);
    result = result | BigInt(r$.u8[r]);
  }
  // Now shift the result to take account of the padding at the end
  result = result >> BigInt((VARSIZE(arg) - 4 - 4) * 8 - arg.bit_len & 63);
  return Int64GetDatum(BigInt.asIntN(64, result));
}

/**
 * Determines the position of S2 in the bitstring S1 (1-based string).
 * If S2 does not appear in S1 this function returns 0.
 * If S2 is of length 0 this function returns 1.
 * Compatible in usage with POSITION() functions for other data types.
 */
export function bitposition(fcinfo: FunctionCallInfoBaseData): Datum {
  let $tmp: Ptr;
  const str: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  const substr: VarBit = DatumGetVarBitP(fcinfo.args[1].value);
  let substr_length: number = 0;
  let str_length: number = 0;
  let i: number = 0;
  let is: number = 0;
  let s$: Mem = null, s = 0;
  let p$: Mem = null, p = 0;
  // pointer into substring
  // pointer into str
  let cmp: number = 0;
  let mask1: number = 0;
  let mask2: number = 0;
  let end_mask: number = 0;
  let str_mask: number = 0;
  // shifted substring byte to compare
  // mask for substring byte shifted right
  // mask for substring byte shifted left
  // pad mask for last substring byte
  // pad mask for last string byte
  let is_match: boolean = false;
  // Get the substring length
  substr_length = substr.bit_len;
  str_length = str.bit_len;
  // String has zero length or substring longer than string, return 0
  if (str_length === 0 || substr_length > str_length) {
    return Int32GetDatum(0);
  }
  // zero-length substring means return 1
  if (substr_length === 0) {
    return Int32GetDatum(1);
  }
  // Initialise the padding masks
  end_mask = BITMASK << (VARSIZE(substr) - 4 - 4) * 8 - substr.bit_len & 0xff;
  str_mask = BITMASK << (VARSIZE(str) - 4 - 4) * 8 - str.bit_len & 0xff;
  for (i = 0; i < VARSIZE(str) - 4 - 4 - (VARSIZE(substr) - 4 - 4) + 1; i++) {
    for (is = 0; is < BITS_PER_BYTE; is++) {
      is_match = true;
      p$ = memOf($tmp = str.bit_dat.$add(i)), p = offOf($tmp);
      mask1 = BITMASK >> is & 0xff;
      mask2 = ~mask1 & 0xff;
      for (s$ = memOf($tmp = substr.bit_dat), s = offOf($tmp); is_match && s < substr.$add(VARSIZE(substr)).$o; ptrTo(s$, s++)) {
        cmp = s$.u8[s] >> is & 0xff;
        if (samePtr(ptrTo(s$, s), substr.$add(VARSIZE(substr) + -1))) {
          mask1 &= end_mask >> is;
          if (samePtr(ptrTo(p$, p), str.$add(VARSIZE(str) + -1))) {
            // Check that there is enough of str left
            if (mask1 & ~str_mask) {
              is_match = false;
              break;
            }
            mask1 &= str_mask;
          }
        }
        is_match = ((cmp ^ p$.u8[p]) & mask1) === 0;
        if (!is_match) {
          break;
        }
        // Move on to the next byte
        p++;
        if (samePtr(ptrTo(p$, p), str.$add(VARSIZE(str)))) {
          mask2 = end_mask << BITS_PER_BYTE - is & 0xff;
          is_match = mask2 === 0;
          break;
        }
        cmp = s$.u8[s] << BITS_PER_BYTE - is & 0xff;
        if (samePtr(ptrTo(s$, s), substr.$add(VARSIZE(substr) + -1))) {
          mask2 &= end_mask << BITS_PER_BYTE - is;
          if (samePtr(ptrTo(p$, p), str.$add(VARSIZE(str) + -1))) {
            if (mask2 & ~str_mask) {
              is_match = false;
              break;
            }
            mask2 &= str_mask;
          }
        }
        is_match = ((cmp ^ p$.u8[p]) & mask2) === 0;
      }
      // Have we found a match?
      if (is_match) {
        return Int32GetDatum(i * 8 + is + 1);
      }
    }
  }
  return Int32GetDatum(0);
}

/**
 * bitsetbit
 *
 * Given an instance of type 'bit' creates a new one with
 * the Nth bit set to the given value.
 *
 * The bit location is specified left-to-right in a zero-based fashion
 * consistent with the other get_bit and set_bit functions, but
 * inconsistent with the standard substring, position, overlay functions
 */
export function bitsetbit(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  const n: number = DatumGetInt32(fcinfo.args[1].value);
  const newBit: number = DatumGetInt32(fcinfo.args[2].value);
  let result: VarBit = null;
  let len: number = 0;
  let bitlen: number = 0;
  let r: Ptr = null;
  let p: Ptr = null;
  let byteNo: number = 0;
  let bitNo: number = 0;
  bitlen = arg1.bit_len;
  if (n < 0 || n >= bitlen) {
    throw ereport(21, $c, 1822, 'bitsetbit')(errcode(352845954), errmsg("bit index %d out of valid range (0..%d)", n, bitlen - 1));
  }
  // sanity check!
  if (newBit !== 0 && newBit !== 1) {
    throw ereport(21, $c, 1831, 'bitsetbit')(errcode(50856066), errmsg("new bit must be 0 or 1"));
  }
  len = VARSIZE(arg1) | 0;
  result = VarBit.palloc(len);
  SET_VARSIZE(result, len);
  result.bit_len = bitlen;
  p = arg1.bit_dat;
  r = result.bit_dat;
  memcpy(r, p, VARSIZE(arg1) - 4 - 4);
  byteNo = Math.trunc(n / BITS_PER_BYTE);
  bitNo = BITS_PER_BYTE - 1 - n % BITS_PER_BYTE;
  // Update the byte.
  if (newBit === 0) {
    r.$m.u8[r.$o + byteNo] &= ~(1 << bitNo);
  } else {
    r.$m.u8[r.$o + byteNo] |= 1 << bitNo;
  }
  return VarBitPGetDatum(result);
}

/**
 * bitgetbit
 *
 * returns the value of the Nth bit of a bit array (0 or 1).
 *
 * The bit location is specified left-to-right in a zero-based fashion
 * consistent with the other get_bit and set_bit functions, but
 * inconsistent with the standard substring, position, overlay functions
 */
export function bitgetbit(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: VarBit = DatumGetVarBitP(fcinfo.args[0].value);
  const n: number = DatumGetInt32(fcinfo.args[1].value);
  let bitlen: number = 0;
  let p: Ptr = null;
  let byteNo: number = 0;
  let bitNo: number = 0;
  bitlen = arg1.bit_len;
  if (n < 0 || n >= bitlen) {
    throw ereport(21, $c, 1880, 'bitgetbit')(errcode(352845954), errmsg("bit index %d out of valid range (0..%d)", n, bitlen - 1));
  }
  p = arg1.bit_dat;
  byteNo = Math.trunc(n / BITS_PER_BYTE);
  bitNo = BITS_PER_BYTE - 1 - n % BITS_PER_BYTE;
  if (p.$m.u8[p.$o + byteNo] & 1 << bitNo) {
    return Int32GetDatum(1);
  } else {
    return Int32GetDatum(0);
  }
}
