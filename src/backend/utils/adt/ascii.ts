// ascii.c
//  The PostgreSQL routine for string to ascii conversion.
//
//  Portions Copyright (c) 1999-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/adt/ascii.c
import { errcode, errmsg } from '../error/elog.ts';
import { pg_detoast_datum_copy } from '../fmgr/fmgr.ts';
import { GetDatabaseEncoding } from '../mb/mbutils.ts';
import { pg_char_to_encoding_private, pg_encoding_to_char_private } from '../../../common/encnames.ts';
import { PG_LATIN1, PG_LATIN2, PG_LATIN9, PG_UNUSED_1, PG_WIN1250, _PG_LAST_ENCODING_ } from '../../../include/mb/pg_wchar.ts';
import { $, Datum, Mem, Ptr, memOf, offOf, ptrTo, toInt8 } from '../../../runtime/c.ts';
import { DatumGetInt32, DatumGetName, DatumGetPointer, VARDATA, VARSIZE } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';

export const RANGE_160 = 160;
export const RANGE_128 = 128;

/** For error reports. */
const $c = 'ascii.c';

/** to_ascii */
export function pg_to_ascii(src: Ptr, src_end: Ptr, dest_in: Ptr, enc: number): void {
  let dest$ = memOf(dest_in), dest = offOf(dest_in);
  let x$: Mem = null, x = 0;
  let ascii: Ptr = null;
  let range: number = 0;
  // relevant start for an encoding
  if (enc === PG_LATIN1) {
    // ISO-8859-1 <range: 160 -- 255>
    ascii = $("  cL Y  \"Ca  -R     'u .,      ?AAAAAAACEEEEIIII NOOOOOxOUUUUYTBaaaaaaaceeeeiiii nooooo/ouuuuyty");
    range = RANGE_160;
  } else if (enc === PG_LATIN2) {
    // ISO-8859-2 <range: 160 -- 255>
    ascii = $(" A L LS \"SSTZ-ZZ a,l'ls ,sstz\"zzRAAAALCCCEEEEIIDDNNOOOOxRUUUUYTBraaaalccceeeeiiddnnoooo/ruuuuyt.");
    range = RANGE_160;
  } else if (enc === PG_LATIN9) {
    // ISO-8859-15 <range: 160 -- 255>
    ascii = $("  cL YS sCa  -R     Zu .z   EeY?AAAAAAACEEEEIIII NOOOOOxOUUUUYTBaaaaaaaceeeeiiii nooooo/ouuuuyty");
    range = RANGE_160;
  } else if (enc === PG_WIN1250) {
    // Window CP1250 <range: 128 -- 255>
    ascii = $("  ' \"    %S<STZZ `'\"\".--  s>stzz   L A  \"CS  -RZ  ,l'u .,as L\"lzRAAAALCCCEEEEIIDDNNOOOOxRUUUUYTBraaaalccceeeeiiddnnoooo/ruuuuyt ");
    range = RANGE_128;
  } else {
    throw ereport(21, $c, 75, 'pg_to_ascii')(errcode(1088), errmsg("encoding conversion from %s to ASCII not supported", pg_encoding_to_char_private(enc)));
    return; // keep compiler quiet
  }
  // Encode
  for (x$ = memOf(src), x = offOf(src); x < src_end.$o; ptrTo(x$, x++)) {
    if (x$.u8[x] < 128) {
      dest$.u8[dest++] = x$.u8[x];
    } else if (x$.u8[x] < range) {
      dest$.u8[dest++] = 32 /* ' ' */; // bogus 128 to 'range'
    } else {
      dest$.u8[dest++] = ascii.$m.u8[ascii.$o + (x$.u8[x] - range)];
    }
  }
}

/**
 * encode text
 *
 * The text datum is overwritten in-place, therefore this coding method
 * cannot support conversions that change the string length!
 */
export function encode_to_ascii(data: Ptr, enc: number): Ptr {
  pg_to_ascii(VARDATA(data), data.$add(VARSIZE(data)), VARDATA(data), enc);
  // src
  // src end
  // dest
  // encoding
  return data;
}

/** convert to ASCII - enc is set as 'name' arg. */
export function to_ascii_encname(fcinfo: FunctionCallInfoBaseData): Datum {
  const data: Ptr = pg_detoast_datum_copy(DatumGetPointer(fcinfo.args[0].value));
  const encname: Ptr = DatumGetName(fcinfo.args[1].value).data;
  const enc: number = pg_char_to_encoding_private(encname);
  if (enc < 0) {
    throw ereport(21, $c, 126, 'to_ascii_encname')(errcode(67137668), errmsg("%s is not a valid encoding name", encname));
  }
  return encode_to_ascii(data, enc) ?? 0;
}

/** convert to ASCII - enc is set as int4 */
export function to_ascii_enc(fcinfo: FunctionCallInfoBaseData): Datum {
  const data: Ptr = pg_detoast_datum_copy(DatumGetPointer(fcinfo.args[0].value));
  const enc: number = DatumGetInt32(fcinfo.args[1].value);
  if (!(enc >= 0 && enc < _PG_LAST_ENCODING_ && enc !== PG_UNUSED_1)) {
    throw ereport(21, $c, 144, 'to_ascii_enc')(errcode(67137668), errmsg("%d is not a valid encoding code", enc));
  }
  return encode_to_ascii(data, enc) ?? 0;
}

/** convert to ASCII - current enc is DatabaseEncoding */
export function to_ascii_default(fcinfo: FunctionCallInfoBaseData): Datum {
  const data: Ptr = pg_detoast_datum_copy(DatumGetPointer(fcinfo.args[0].value));
  const enc: number = GetDatabaseEncoding();
  return encode_to_ascii(data, enc) ?? 0;
}

/**
 * Copy a string in an arbitrary backend-safe encoding, converting it to a
 * valid ASCII string by replacing non-ASCII bytes with '?'.  Otherwise the
 * behavior is identical to strlcpy(), except that we don't bother with a
 * return value.
 *
 * This must not trigger ereport(ERROR), as it is called in postmaster.
 */
export function ascii_safe_strlcpy(dest_in: Ptr, src_in: Ptr, destsiz: number): void {
  let dest$ = memOf(dest_in), dest = offOf(dest_in);
  let src$ = memOf(src_in), src = offOf(src_in);
  if (destsiz === 0) {
    // corner case: no room for trailing nul
    return;
  }
  while (--destsiz > 0) {
    // use unsigned char here to avoid compiler warning
    const ch: number = src$.i8[src++] & 0xff;
    if (ch === 0 /* \x0 */) {
      break;
    }
    // Keep printable ASCII characters
    if (32 <= ch && ch <= 127) {
      dest$.i8[dest] = toInt8(ch);
    // White-space is also OK
    } else if (ch === 10 /* \xa */ || ch === 13 /* \xd */ || ch === 9 /* \x9 */) {
      dest$.i8[dest] = toInt8(ch);
    } else {
      // Everything else is replaced with '?'
      dest$.i8[dest] = 63 /* '?' */;
    }
    dest++;
  }
  dest$.i8[dest] = 0 /* \x0 */;
}
