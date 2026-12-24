// mac8.c
//   PostgreSQL type definitions for 8 byte (EUI-64) MAC addresses.
//
// EUI-48 (6 byte) MAC addresses are accepted as input and are stored in
// EUI-64 format, with the 4th and 5th bytes set to FF and FE, respectively.
//
// Output is always in 8 byte (EUI-64) format.
//
// The following code is written with the assumption that the OUI field
// size is 24 bits.
//
// Portions Copyright (c) 1998-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//     src/backend/utils/adt/mac8.c
import { pq_begintypsend, pq_endtypsend, pq_getmsgbyte } from '../../libpq/pqformat.ts';
import { errcode, errhint, errmsg } from '../error/elog.ts';
import { hash_any, hash_any_extended } from '../../../include/common/hashfn.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendbyte } from '../../../include/libpq/pqformat.inline.ts';
import { _ISspace } from '../../../include/system.ts';
import { macaddr, macaddr8 } from '../../../include/utils/inet.ts';
import { DatumGetMacaddr8P, DatumGetMacaddrP, Macaddr8PGetDatum, MacaddrPGetDatum } from '../../../include/utils/inet.inline.ts';
import { Arr, Datum, Mem, Ptr, byteArray, memOf, offOf, ptrTo } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetCString, DatumGetInt64, DatumGetPointer, Int32GetDatum } from '../../../runtime/datum.ts';
import { errsave } from '../../../runtime/error.ts';
import { __ctype_b_loc } from '../../../runtime/libc.ts';
import { palloc } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Node } from '../../../include/nodes/nodes.ts';

/** For error reports. */
const $c = 'mac8.c';

// Utility macros used for sorting and comparing:
export const hexlookup: Ptr = byteArray([-1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, -1, -1, -1, -1, -1, -1, -1, 10, 11, 12, 13, 14, 15, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, 10, 11, 12, 13, 14, 15, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1], 128);

/**
 * hex2_to_uchar - convert 2 hex digits to a byte (unsigned char)
 *
 * Sets *badhex to true if the end of the string is reached ('\0' found), or if
 * either character is not a valid hex digit.
 */
export function hex2_to_uchar(ptr_in: Ptr, badhex: Arr<boolean>): number {
  let ptr$ = memOf(ptr_in), ptr = offOf(ptr_in);
  let ret: number = 0;
  let lookup: number = 0;
  invalid_input: {
    // Handle the first character
    if (ptr$.u8[ptr] > 127) {
      break invalid_input;
    }
    lookup = hexlookup.$m.i8[hexlookup.$o + ptr$.u8[ptr]];
    if (lookup < 0) {
      break invalid_input;
    }
    ret = lookup << 4 & 0xff;
    // Move to the second character
    ptr++;
    if (ptr$.u8[ptr] > 127) {
      break invalid_input;
    }
    lookup = hexlookup.$m.i8[hexlookup.$o + ptr$.u8[ptr]];
    if (lookup < 0) {
      break invalid_input;
    }
    ret = ret + lookup & 0xff;
    return ret;
  }
  badhex[0] = true;
  return 0;
}

/** MAC address (EUI-48 and EUI-64) reader. Accepts several common notations. */
export function macaddr8_in(fcinfo: FunctionCallInfoBaseData): Datum {
  let str: Ptr = null;
  let escontext: Node = null;
  let ptr$: Mem = null, ptr = 0;
  let badhex = [false];
  let result: macaddr8 = null;
  let a: number = 0;
  let b: number = 0;
  let c: number = 0;
  let d: number = 0;
  let e: number = 0;
  let f: number = 0;
  let g: number = 0;
  let h: number = 0;
  let count: number = 0;
  let spacer: number = 0;
  fail: {
    str = DatumGetCString(fcinfo.args[0].value);
    escontext = fcinfo.context;
    ptr$ = memOf(str), ptr = offOf(str);
    badhex[0] = false;
    a = 0;
    b = 0;
    c = 0;
    d = 0;
    e = 0;
    f = 0;
    g = 0;
    h = 0;
    count = 0;
    spacer = 0 /* \x0 */;
    // skip leading spaces
    while (ptr$.u8[ptr] !== 0 && (__ctype_b_loc()[0][ptr$.u8[ptr]] & _ISspace) !== 0) {
      ptr++;
    }
    // digits must always come in pairs
    while (ptr$.u8[ptr] !== 0 && ptr$.u8[ptr + 1] !== 0) {
      // Attempt to decode each byte, which must be 2 hex digits in a row.
      // If either digit is not hex, hex2_to_uchar will throw ereport() for
      // us.  Either 6 or 8 byte MAC addresses are supported.
      // Attempt to collect a byte
      count++;
      switch (count) {
        case 1:
          a = hex2_to_uchar(ptrTo(ptr$, ptr), badhex);
          break;
        case 2:
          b = hex2_to_uchar(ptrTo(ptr$, ptr), badhex);
          break;
        case 3:
          c = hex2_to_uchar(ptrTo(ptr$, ptr), badhex);
          break;
        case 4:
          d = hex2_to_uchar(ptrTo(ptr$, ptr), badhex);
          break;
        case 5:
          e = hex2_to_uchar(ptrTo(ptr$, ptr), badhex);
          break;
        case 6:
          f = hex2_to_uchar(ptrTo(ptr$, ptr), badhex);
          break;
        case 7:
          g = hex2_to_uchar(ptrTo(ptr$, ptr), badhex);
          break;
        case 8:
          h = hex2_to_uchar(ptrTo(ptr$, ptr), badhex);
          break;
        default:
          // must be trailing garbage...
          break fail;
      }
      if (badhex[0]) {
        break fail;
      }
      // Move forward to where the next byte should be
      ptr += 2;
      // Check for a spacer, these are valid, anything else is not
      if (ptr$.u8[ptr] === 58 /* ':' */ || ptr$.u8[ptr] === 45 /* '-' */ || ptr$.u8[ptr] === 46 /* '.' */) {
        // remember the spacer used, if it changes then it isn't valid
        if (spacer === 0 /* \x0 */) {
          spacer = ptr$.u8[ptr];
        // Have to use the same spacer throughout
        } else if (spacer !== ptr$.u8[ptr]) {
          break fail;
        }
        // move past the spacer
        ptr++;
      }
      // allow trailing whitespace after if we have 6 or 8 bytes
      if (count === 6 || count === 8) {
        if (__ctype_b_loc()[0][ptr$.u8[ptr]] & _ISspace) {
          while (ptr$.u8[++ptr] !== 0 && (__ctype_b_loc()[0][ptr$.u8[ptr]] & _ISspace) !== 0) {
          }
          // If we found a space and then non-space, it's invalid
          if (ptr$.u8[ptr]) {
            break fail;
          }
        }
      }
    }
    // Convert a 6 byte MAC address to macaddr8
    if (count === 6) {
      h = f;
      g = e;
      f = d;
      d = 0xff;
      e = 0xfe;
    } else if (count !== 8) {
      break fail;
    }
    result = macaddr8.palloc();
    result.a = a;
    result.b = b;
    result.c = c;
    result.d = d;
    result.e = e;
    result.f = f;
    result.g = g;
    result.h = h;
    return Macaddr8PGetDatum(result);
  }
  errsave(escontext, $c, 224, 'macaddr8_in')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "macaddr8", str));
  return 0;
}

/** MAC8 address (EUI-64) output function. Fixed format. */
export function macaddr8_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const addr: macaddr8 = DatumGetMacaddr8P(fcinfo.args[0].value);
  let result: Ptr = null;
  result = palloc(32);
  pg_snprintf(result, 32, "%02x:%02x:%02x:%02x:%02x:%02x:%02x:%02x", addr.a, addr.b, addr.c, addr.d, addr.e, addr.f, addr.g, addr.h);
  return CStringGetDatum(result);
}

/**
 * macaddr8_recv - converts external binary format(EUI-48 and EUI-64) to macaddr8
 *
 * The external representation is just the eight bytes, MSB first.
 */
export function macaddr8_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let addr: macaddr8 = null;
  addr = macaddr8.palloc();
  addr.a = pq_getmsgbyte(buf) & 0xff;
  addr.b = pq_getmsgbyte(buf) & 0xff;
  addr.c = pq_getmsgbyte(buf) & 0xff;
  if (buf.len === 6) {
    addr.d = 0xff;
    addr.e = 0xfe;
  } else {
    addr.d = pq_getmsgbyte(buf) & 0xff;
    addr.e = pq_getmsgbyte(buf) & 0xff;
  }
  addr.f = pq_getmsgbyte(buf) & 0xff;
  addr.g = pq_getmsgbyte(buf) & 0xff;
  addr.h = pq_getmsgbyte(buf) & 0xff;
  return Macaddr8PGetDatum(addr);
}

/** macaddr8_send - converts macaddr8(EUI-64) to binary format */
export function macaddr8_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const addr: macaddr8 = DatumGetMacaddr8P(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendbyte(buf, addr.a);
  pq_sendbyte(buf, addr.b);
  pq_sendbyte(buf, addr.c);
  pq_sendbyte(buf, addr.d);
  pq_sendbyte(buf, addr.e);
  pq_sendbyte(buf, addr.f);
  pq_sendbyte(buf, addr.g);
  pq_sendbyte(buf, addr.h);
  return pq_endtypsend(buf) ?? 0;
}

/** macaddr8_cmp_internal - comparison function for sorting: */
export function macaddr8_cmp_internal(a1: macaddr8, a2: macaddr8): number {
  if ((a1.a << 24 | a1.b << 16 | a1.c << 8 | a1.d) >>> 0 < (a2.a << 24 | a2.b << 16 | a2.c << 8 | a2.d) >>> 0) {
    return -1;
  } else if ((a1.a << 24 | a1.b << 16 | a1.c << 8 | a1.d) >>> 0 > (a2.a << 24 | a2.b << 16 | a2.c << 8 | a2.d) >>> 0) {
    return 1;
  } else if ((a1.e << 24 | a1.f << 16 | a1.g << 8 | a1.h) >>> 0 < (a2.e << 24 | a2.f << 16 | a2.g << 8 | a2.h) >>> 0) {
    return -1;
  } else if ((a1.e << 24 | a1.f << 16 | a1.g << 8 | a1.h) >>> 0 > (a2.e << 24 | a2.f << 16 | a2.g << 8 | a2.h) >>> 0) {
    return 1;
  } else {
    return 0;
  }
}

export function macaddr8_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: macaddr8 = DatumGetMacaddr8P(fcinfo.args[0].value);
  const a2: macaddr8 = DatumGetMacaddr8P(fcinfo.args[1].value);
  return Int32GetDatum(macaddr8_cmp_internal(a1, a2));
}

/** Boolean comparison functions. */
export function macaddr8_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: macaddr8 = DatumGetMacaddr8P(fcinfo.args[0].value);
  const a2: macaddr8 = DatumGetMacaddr8P(fcinfo.args[1].value);
  return BoolGetDatum(macaddr8_cmp_internal(a1, a2) < 0);
}

export function macaddr8_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: macaddr8 = DatumGetMacaddr8P(fcinfo.args[0].value);
  const a2: macaddr8 = DatumGetMacaddr8P(fcinfo.args[1].value);
  return BoolGetDatum(macaddr8_cmp_internal(a1, a2) <= 0);
}

export function macaddr8_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: macaddr8 = DatumGetMacaddr8P(fcinfo.args[0].value);
  const a2: macaddr8 = DatumGetMacaddr8P(fcinfo.args[1].value);
  return BoolGetDatum(macaddr8_cmp_internal(a1, a2) === 0);
}

export function macaddr8_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: macaddr8 = DatumGetMacaddr8P(fcinfo.args[0].value);
  const a2: macaddr8 = DatumGetMacaddr8P(fcinfo.args[1].value);
  return BoolGetDatum(macaddr8_cmp_internal(a1, a2) >= 0);
}

export function macaddr8_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: macaddr8 = DatumGetMacaddr8P(fcinfo.args[0].value);
  const a2: macaddr8 = DatumGetMacaddr8P(fcinfo.args[1].value);
  return BoolGetDatum(macaddr8_cmp_internal(a1, a2) > 0);
}

export function macaddr8_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: macaddr8 = DatumGetMacaddr8P(fcinfo.args[0].value);
  const a2: macaddr8 = DatumGetMacaddr8P(fcinfo.args[1].value);
  return BoolGetDatum(macaddr8_cmp_internal(a1, a2) !== 0);
}

/** Support function for hash indexes on macaddr8. */
export function hashmacaddr8(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: macaddr8 = DatumGetMacaddr8P(fcinfo.args[0].value);
  return hash_any(key, macaddr8.$size);
}

export function hashmacaddr8extended(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: macaddr8 = DatumGetMacaddr8P(fcinfo.args[0].value);
  return hash_any_extended(key, macaddr8.$size, BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value)));
}

/** Arithmetic functions: bitwise NOT, AND, OR. */
export function macaddr8_not(fcinfo: FunctionCallInfoBaseData): Datum {
  const addr: macaddr8 = DatumGetMacaddr8P(fcinfo.args[0].value);
  let result: macaddr8 = null;
  result = macaddr8.palloc();
  result.a = ~addr.a & 0xff;
  result.b = ~addr.b & 0xff;
  result.c = ~addr.c & 0xff;
  result.d = ~addr.d & 0xff;
  result.e = ~addr.e & 0xff;
  result.f = ~addr.f & 0xff;
  result.g = ~addr.g & 0xff;
  result.h = ~addr.h & 0xff;
  return Macaddr8PGetDatum(result);
}

export function macaddr8_and(fcinfo: FunctionCallInfoBaseData): Datum {
  const addr1: macaddr8 = DatumGetMacaddr8P(fcinfo.args[0].value);
  const addr2: macaddr8 = DatumGetMacaddr8P(fcinfo.args[1].value);
  let result: macaddr8 = null;
  result = macaddr8.palloc();
  result.a = (addr1.a & addr2.a) & 0xff;
  result.b = (addr1.b & addr2.b) & 0xff;
  result.c = (addr1.c & addr2.c) & 0xff;
  result.d = (addr1.d & addr2.d) & 0xff;
  result.e = (addr1.e & addr2.e) & 0xff;
  result.f = (addr1.f & addr2.f) & 0xff;
  result.g = (addr1.g & addr2.g) & 0xff;
  result.h = (addr1.h & addr2.h) & 0xff;
  return Macaddr8PGetDatum(result);
}

export function macaddr8_or(fcinfo: FunctionCallInfoBaseData): Datum {
  const addr1: macaddr8 = DatumGetMacaddr8P(fcinfo.args[0].value);
  const addr2: macaddr8 = DatumGetMacaddr8P(fcinfo.args[1].value);
  let result: macaddr8 = null;
  result = macaddr8.palloc();
  result.a = (addr1.a | addr2.a) & 0xff;
  result.b = (addr1.b | addr2.b) & 0xff;
  result.c = (addr1.c | addr2.c) & 0xff;
  result.d = (addr1.d | addr2.d) & 0xff;
  result.e = (addr1.e | addr2.e) & 0xff;
  result.f = (addr1.f | addr2.f) & 0xff;
  result.g = (addr1.g | addr2.g) & 0xff;
  result.h = (addr1.h | addr2.h) & 0xff;
  return Macaddr8PGetDatum(result);
}

/** Truncation function to allow comparing macaddr8 manufacturers. */
export function macaddr8_trunc(fcinfo: FunctionCallInfoBaseData): Datum {
  const addr: macaddr8 = DatumGetMacaddr8P(fcinfo.args[0].value);
  let result: macaddr8 = null;
  result = macaddr8.palloc();
  result.a = addr.a;
  result.b = addr.b;
  result.c = addr.c;
  result.d = 0;
  result.e = 0;
  result.f = 0;
  result.g = 0;
  result.h = 0;
  return Macaddr8PGetDatum(result);
}

/** Set 7th bit for modified EUI-64 as used in IPv6. */
export function macaddr8_set7bit(fcinfo: FunctionCallInfoBaseData): Datum {
  const addr: macaddr8 = DatumGetMacaddr8P(fcinfo.args[0].value);
  let result: macaddr8 = null;
  result = macaddr8.palloc();
  result.a = (addr.a | 0x2) & 0xff;
  result.b = addr.b;
  result.c = addr.c;
  result.d = addr.d;
  result.e = addr.e;
  result.f = addr.f;
  result.g = addr.g;
  result.h = addr.h;
  return Macaddr8PGetDatum(result);
}

/** Conversion operators. */
export function macaddrtomacaddr8(fcinfo: FunctionCallInfoBaseData): Datum {
  const addr6: macaddr = DatumGetMacaddrP(fcinfo.args[0].value);
  let result: macaddr8 = null;
  result = macaddr8.palloc();
  result.a = addr6.a;
  result.b = addr6.b;
  result.c = addr6.c;
  result.d = 0xff;
  result.e = 0xfe;
  result.f = addr6.d;
  result.g = addr6.e;
  result.h = addr6.f;
  return Macaddr8PGetDatum(result);
}

export function macaddr8tomacaddr(fcinfo: FunctionCallInfoBaseData): Datum {
  const addr: macaddr8 = DatumGetMacaddr8P(fcinfo.args[0].value);
  let result: macaddr = null;
  result = macaddr.palloc();
  if (addr.d !== 0xff || addr.e !== 0xfe) {
    errsave(fcinfo.context, $c, 553, 'macaddr8tomacaddr')?.(errcode(50331778), errmsg("macaddr8 data out of range to convert to macaddr"), errhint("Only addresses that have FF and FE as values in the 4th and 5th bytes from the left, for example xx:xx:xx:ff:fe:xx:xx:xx, are eligible to be converted from macaddr8 to macaddr."));
    return 0;
  }
  result.a = addr.a;
  result.b = addr.b;
  result.c = addr.c;
  result.d = addr.f;
  result.e = addr.g;
  result.f = addr.h;
  return MacaddrPGetDatum(result);
}
