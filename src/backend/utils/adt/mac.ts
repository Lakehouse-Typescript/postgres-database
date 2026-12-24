// mac.c
//   PostgreSQL type definitions for 6 byte, EUI-48, MAC addresses.
//
// Portions Copyright (c) 1998-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//     src/backend/utils/adt/mac.c
import { pq_begintypsend, pq_endtypsend, pq_getmsgbyte } from '../../libpq/pqformat.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { ssup_datum_unsigned_cmp } from '../sort/tuplesort.ts';
import { hash_any, hash_any_extended } from '../../../include/common/hashfn.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendbyte } from '../../../include/libpq/pqformat.inline.ts';
import { pg_bswap64 } from '../../../include/port/pg_bswap.inline.ts';
import { macaddr } from '../../../include/utils/inet.ts';
import { DatumGetMacaddrP, MacaddrPGetDatum } from '../../../include/utils/inet.inline.ts';
import { Datum, Ptr, copyAs, fillAs, newBytes } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetCString, DatumGetInt64, DatumGetPointer, DatumGetUInt64, Int32GetDatum, UInt64GetDatum, shortKey } from '../../../runtime/datum.ts';
import { errsave } from '../../../runtime/error.ts';
import { palloc } from '../../../runtime/memory.ts';
import { pg_snprintf, sscanf } from '../../../runtime/printf.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { SortSupportData } from '../../../include/utils/sortsupport.ts';

/** For error reports. */
const $c = 'mac.c';

// Utility macros used for sorting and comparing:

/** MAC address reader.  Accepts several common notations. */
export function macaddr_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  const escontext: Node = fcinfo.context;
  let result: macaddr = null;
  const a = [0];
  const b = [0];
  const c = [0];
  const d = [0];
  const e = [0];
  const f = [0];
  let count: number = 0;
  const junk = newBytes(2);
  // %1s matches iff there is trailing non-whitespace garbage
  count = sscanf(str, "%x:%x:%x:%x:%x:%x%1s", a, b, c, d, e, f, junk);
  if (count !== 6) {
    count = sscanf(str, "%x-%x-%x-%x-%x-%x%1s", a, b, c, d, e, f, junk);
  }
  if (count !== 6) {
    count = sscanf(str, "%2x%2x%2x:%2x%2x%2x%1s", a, b, c, d, e, f, junk);
  }
  if (count !== 6) {
    count = sscanf(str, "%2x%2x%2x-%2x%2x%2x%1s", a, b, c, d, e, f, junk);
  }
  if (count !== 6) {
    count = sscanf(str, "%2x%2x.%2x%2x.%2x%2x%1s", a, b, c, d, e, f, junk);
  }
  if (count !== 6) {
    count = sscanf(str, "%2x%2x-%2x%2x-%2x%2x%1s", a, b, c, d, e, f, junk);
  }
  if (count !== 6) {
    count = sscanf(str, "%2x%2x%2x%2x%2x%2x%1s", a, b, c, d, e, f, junk);
  }
  if (count !== 6) {
    errsave(escontext, $c, 81, 'macaddr_in')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "macaddr", str));
    return 0;
  }
  if (a[0] < 0 || a[0] > 255 || b[0] < 0 || b[0] > 255 || c[0] < 0 || c[0] > 255 || d[0] < 0 || d[0] > 255 || e[0] < 0 || e[0] > 255 || f[0] < 0 || f[0] > 255) {
    errsave(escontext, $c, 89, 'macaddr_in')?.(errcode(50331778), errmsg("invalid octet value in \"macaddr\" value: \"%s\"", str));
    return 0;
  }
  result = macaddr.palloc();
  result.a = a[0] & 0xff;
  result.b = b[0] & 0xff;
  result.c = c[0] & 0xff;
  result.d = d[0] & 0xff;
  result.e = e[0] & 0xff;
  result.f = f[0] & 0xff;
  return MacaddrPGetDatum(result);
}

/** MAC address output function.  Fixed format. */
export function macaddr_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const addr: macaddr = DatumGetMacaddrP(fcinfo.args[0].value);
  let result: Ptr = null;
  result = palloc(32);
  pg_snprintf(result, 32, "%02x:%02x:%02x:%02x:%02x:%02x", addr.a, addr.b, addr.c, addr.d, addr.e, addr.f);
  return CStringGetDatum(result);
}

/**
 *   macaddr_recv      - converts external binary format to macaddr
 *
 * The external representation is just the six bytes, MSB first.
 */
export function macaddr_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let addr: macaddr = null;
  addr = macaddr.palloc();
  addr.a = pq_getmsgbyte(buf) & 0xff;
  addr.b = pq_getmsgbyte(buf) & 0xff;
  addr.c = pq_getmsgbyte(buf) & 0xff;
  addr.d = pq_getmsgbyte(buf) & 0xff;
  addr.e = pq_getmsgbyte(buf) & 0xff;
  addr.f = pq_getmsgbyte(buf) & 0xff;
  return MacaddrPGetDatum(addr);
}

/** macaddr_send      - converts macaddr to binary format */
export function macaddr_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const addr: macaddr = DatumGetMacaddrP(fcinfo.args[0].value);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendbyte(buf, addr.a);
  pq_sendbyte(buf, addr.b);
  pq_sendbyte(buf, addr.c);
  pq_sendbyte(buf, addr.d);
  pq_sendbyte(buf, addr.e);
  pq_sendbyte(buf, addr.f);
  return pq_endtypsend(buf) ?? 0;
}

/** Comparison function for sorting: */
export function macaddr_cmp_internal(a1: macaddr, a2: macaddr): number {
  if ((a1.a << 16 | a1.b << 8 | a1.c) < (a2.a << 16 | a2.b << 8 | a2.c)) {
    return -1;
  } else if ((a1.a << 16 | a1.b << 8 | a1.c) > (a2.a << 16 | a2.b << 8 | a2.c)) {
    return 1;
  } else if ((a1.d << 16 | a1.e << 8 | a1.f) < (a2.d << 16 | a2.e << 8 | a2.f)) {
    return -1;
  } else if ((a1.d << 16 | a1.e << 8 | a1.f) > (a2.d << 16 | a2.e << 8 | a2.f)) {
    return 1;
  } else {
    return 0;
  }
}

export function macaddr_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: macaddr = DatumGetMacaddrP(fcinfo.args[0].value);
  const a2: macaddr = DatumGetMacaddrP(fcinfo.args[1].value);
  return Int32GetDatum(macaddr_cmp_internal(a1, a2));
}

/** Boolean comparisons. */
export function macaddr_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: macaddr = DatumGetMacaddrP(fcinfo.args[0].value);
  const a2: macaddr = DatumGetMacaddrP(fcinfo.args[1].value);
  return BoolGetDatum(macaddr_cmp_internal(a1, a2) < 0);
}

export function macaddr_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: macaddr = DatumGetMacaddrP(fcinfo.args[0].value);
  const a2: macaddr = DatumGetMacaddrP(fcinfo.args[1].value);
  return BoolGetDatum(macaddr_cmp_internal(a1, a2) <= 0);
}

export function macaddr_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: macaddr = DatumGetMacaddrP(fcinfo.args[0].value);
  const a2: macaddr = DatumGetMacaddrP(fcinfo.args[1].value);
  return BoolGetDatum(macaddr_cmp_internal(a1, a2) === 0);
}

export function macaddr_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: macaddr = DatumGetMacaddrP(fcinfo.args[0].value);
  const a2: macaddr = DatumGetMacaddrP(fcinfo.args[1].value);
  return BoolGetDatum(macaddr_cmp_internal(a1, a2) >= 0);
}

export function macaddr_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: macaddr = DatumGetMacaddrP(fcinfo.args[0].value);
  const a2: macaddr = DatumGetMacaddrP(fcinfo.args[1].value);
  return BoolGetDatum(macaddr_cmp_internal(a1, a2) > 0);
}

export function macaddr_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const a1: macaddr = DatumGetMacaddrP(fcinfo.args[0].value);
  const a2: macaddr = DatumGetMacaddrP(fcinfo.args[1].value);
  return BoolGetDatum(macaddr_cmp_internal(a1, a2) !== 0);
}

/** Support function for hash indexes on macaddr. */
export function hashmacaddr(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: macaddr = DatumGetMacaddrP(fcinfo.args[0].value);
  return hash_any(key, macaddr.$size);
}

export function hashmacaddrextended(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: macaddr = DatumGetMacaddrP(fcinfo.args[0].value);
  return hash_any_extended(key, macaddr.$size, BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value)));
}

/** Arithmetic functions: bitwise NOT, AND, OR. */
export function macaddr_not(fcinfo: FunctionCallInfoBaseData): Datum {
  const addr: macaddr = DatumGetMacaddrP(fcinfo.args[0].value);
  let result: macaddr = null;
  result = macaddr.palloc();
  result.a = ~addr.a & 0xff;
  result.b = ~addr.b & 0xff;
  result.c = ~addr.c & 0xff;
  result.d = ~addr.d & 0xff;
  result.e = ~addr.e & 0xff;
  result.f = ~addr.f & 0xff;
  return MacaddrPGetDatum(result);
}

export function macaddr_and(fcinfo: FunctionCallInfoBaseData): Datum {
  const addr1: macaddr = DatumGetMacaddrP(fcinfo.args[0].value);
  const addr2: macaddr = DatumGetMacaddrP(fcinfo.args[1].value);
  let result: macaddr = null;
  result = macaddr.palloc();
  result.a = (addr1.a & addr2.a) & 0xff;
  result.b = (addr1.b & addr2.b) & 0xff;
  result.c = (addr1.c & addr2.c) & 0xff;
  result.d = (addr1.d & addr2.d) & 0xff;
  result.e = (addr1.e & addr2.e) & 0xff;
  result.f = (addr1.f & addr2.f) & 0xff;
  return MacaddrPGetDatum(result);
}

export function macaddr_or(fcinfo: FunctionCallInfoBaseData): Datum {
  const addr1: macaddr = DatumGetMacaddrP(fcinfo.args[0].value);
  const addr2: macaddr = DatumGetMacaddrP(fcinfo.args[1].value);
  let result: macaddr = null;
  result = macaddr.palloc();
  result.a = (addr1.a | addr2.a) & 0xff;
  result.b = (addr1.b | addr2.b) & 0xff;
  result.c = (addr1.c | addr2.c) & 0xff;
  result.d = (addr1.d | addr2.d) & 0xff;
  result.e = (addr1.e | addr2.e) & 0xff;
  result.f = (addr1.f | addr2.f) & 0xff;
  return MacaddrPGetDatum(result);
}

/**
 * Truncation function to allow comparing mac manufacturers.
 * From suggestion by Alex Pilosov <alex@pilosoft.com>
 */
export function macaddr_trunc(fcinfo: FunctionCallInfoBaseData): Datum {
  const addr: macaddr = DatumGetMacaddrP(fcinfo.args[0].value);
  let result: macaddr = null;
  result = macaddr.palloc();
  result.a = addr.a;
  result.b = addr.b;
  result.c = addr.c;
  result.d = 0;
  result.e = 0;
  result.f = 0;
  return MacaddrPGetDatum(result);
}

/**
 * SortSupport strategy function. Populates a SortSupport struct with the
 * information necessary to use comparison by abbreviated keys.
 */
export function macaddr_sortsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const ssup: SortSupportData = DatumGetPointer(fcinfo.args[0].value);
  ssup.comparator = macaddr_fast_cmp;
  ssup.ssup_extra = null;
  if (ssup.abbreviate) {
    ssup.comparator = ssup_datum_unsigned_cmp;
    ssup.abbrev_converter = macaddr_abbrev_convert;
    ssup.abbrev_abort = macaddr_abbrev_abort;
    ssup.abbrev_full_comparator = macaddr_fast_cmp;
  }
  return 0;
}

/**
 * SortSupport "traditional" comparison function. Pulls two MAC addresses from
 * the heap and runs a standard comparison on them.
 */
export function macaddr_fast_cmp(x: Datum, y: Datum, ssup: SortSupportData): number {
  const arg1: macaddr = DatumGetMacaddrP(x);
  const arg2: macaddr = DatumGetMacaddrP(y);
  return macaddr_cmp_internal(arg1, arg2);
}

/**
 * Abbreviation is never aborted for macaddr because the 6-byte MAC address
 * fits entirely within a 64-bit Datum, making the abbreviated key
 * authoritative.
 */
export function macaddr_abbrev_abort(memtupcount: number, ssup: SortSupportData): boolean {
  return false;
}

/**
 * SortSupport conversion routine. Converts original macaddr representation
 * to abbreviated key representation.
 *
 * Packs the bytes of a 6-byte MAC address into a Datum and treats it as an
 * unsigned integer for purposes of comparison. There will be two zeroed bytes
 * of padding. The integer is converted to native endianness to facilitate
 * easy comparison.
 */
export function macaddr_abbrev_convert(original: Datum, ssup: SortSupportData): Datum {
  const authoritative: macaddr = DatumGetMacaddrP(original);
  const res: Datum[] = [0];
  // Zero out the 8-byte Datum and copy in the 6 bytes of the MAC address.
  // There will be two bytes of zero padding on the end of the least
  // significant bits.
  fillAs(res, "datum", 0, 8);
  res[0] = shortKey(authoritative);
  // Byteswap on little-endian machines.
  //
  // This is needed so that ssup_datum_unsigned_cmp() (an unsigned integer
  // 3-way comparator) works correctly on all platforms. Without this, the
  // comparator would have to call memcmp() with a pair of pointers to the
  // first byte of each abbreviated key, which is slower.
  return res[0];
}
