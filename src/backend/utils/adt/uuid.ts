// uuid.c
//   Functions for the built-in type "uuid".
//
// Copyright (c) 2007-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/adt/uuid.c
import { addHyperLogLog, estimateHyperLogLog, initHyperLogLog } from '../../lib/hyperloglog.ts';
import { pq_begintypsend, pq_endtypsend, pq_getmsgbytes, pq_sendbytes } from '../../libpq/pqformat.ts';
import { timestamptz_pl_interval } from './timestamp.ts';
import { errcode, errdetail, errmsg } from '../error/elog.ts';
import { DirectFunctionCall2Coll } from '../fmgr/fmgr.ts';
import { ssup_datum_unsigned_cmp, trace_sort } from '../sort/tuplesort.ts';
import { hash_any, hash_any_extended, hash_uint32 } from '../../../include/common/hashfn.inline.ts';
import { POSTGRES_EPOCH_JDATE, SECS_PER_DAY, USECS_PER_SEC } from '../../../include/datatype/timestamp.ts';
import { hyperLogLogState } from '../../../include/lib/hyperloglog.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pg_bswap64 } from '../../../include/port/pg_bswap.inline.ts';
import { CLOCK_REALTIME, UCHAR_MAX, _ISxdigit, timespec } from '../../../include/system.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { DatumGetIntervalP, DatumGetTimestampTz, IntervalPGetDatum, TimestampTzGetDatum } from '../../../include/utils/timestamp.inline.ts';
import { UUID_LEN, pg_uuid_t } from '../../../include/utils/uuid.ts';
import { DatumGetUUIDP, UUIDPGetDatum } from '../../../include/utils/uuid.inline.ts';
import { Arr, Datum, Layout, Mem, Ptr, Struct, charArray, copyAs, elemAt, memOf, memcmp, memcpy, memset, newBytes, offOf, ptrTo } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetCString, DatumGetInt64, DatumGetPointer, DatumGetUInt32, DatumGetUInt64, Int32GetDatum, UInt16GetDatum, UInt64GetDatum, keyHash, shortKey } from '../../../runtime/datum.ts';
import { elog, ereport, errsave } from '../../../runtime/error.ts';
import { __ctype_b_loc, strtoul } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { clock_gettime, pg_strong_random } from '../../../runtime/sys.ts';
import type { Interval, TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { SkipSupportData } from '../../../include/utils/skipsupport.ts';
import type { SortSupportData } from '../../../include/utils/sortsupport.ts';

export const NS_PER_S = 1000000000;
export const SUBMS_MINIMAL_STEP_NS = 245;
export const SUBMS_BITS = 12;
export const NS_PER_MS = 1000000;
export const NS_PER_US = 1000;
export const PG_UNIX_EPOCH_OFFSET_US = 946684800000000;
export const UUIDV7_MIN_TIMESTAMP = -946684800000000;
export const UUIDV7_MAX_TIMESTAMP = 280528291910655000n;
export const US_PER_MS = 1000;
export const GREGORIAN_EPOCH_JDATE = 2299161;

/** sortsupport for uuid */
export class uuid_sortsupport_state extends Struct {
  /** number of non-null values seen */
  input_count: bigint = 0n;
  /** true if estimating cardinality */
  estimating: boolean = false;
  /** cardinality estimator */
  abbr_card: hyperLogLogState = new hyperLogLogState();
  $copy(s: any): void { this.input_count = s.input_count; this.estimating = s.estimating; this.abbr_card.$set(s.abbr_card); }
  $clear(): void { this.input_count = 0n; this.estimating = false; this.abbr_card.$zero(); }
  static at(p: uuid_sortsupport_state, i: number): uuid_sortsupport_state { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["input_count", 0, "i64", 0], ["estimating", 8, "bool", 0], ["abbr_card", 16, "obj", 0, () => hyperLogLogState]];
}

/** For error reports. */
const $c = 'uuid.c';

// for clock_gettime()

// helper macros

// The offset between the PostgreSQL epoch (2000-01-01) and the Unix epoch
// (1970-01-01) in microseconds. Subtract this from a Unix-epoch microseconds
// to get a TimestampTz.

// Valid timestamp range for UUID version 7, expressed in PostgreSQL-epoch
// microseconds. UUIDv7 uses a 48-bit unsigned millisecond field relative
// to the Unix epoch, so the representable window is [1970-01-01, ~10889].

// UUID version 7 uses 12 bits in "rand_a" to store  1/4096 (or 2^12) fractions of
// sub-millisecond. While most Unix-like platforms provide nanosecond-precision
// timestamps, some systems only offer microsecond precision, limiting us to 10
// bits of sub-millisecond information. For example, on macOS, real time is
// truncated to microseconds. Additionally, MSVC uses the ported version of
// gettimeofday() that returns microsecond precision.
//
// On systems with only 10 bits of sub-millisecond precision, we still use
// 1/4096 parts of a millisecond, but fill lower 2 bits with random numbers
// (see generate_uuidv7() for details).
//
// SUBMS_MINIMAL_STEP_NS defines the minimum number of nanoseconds that guarantees
// an increase in the UUID's clock precision.

// sortsupport for uuid

// number of non-null values seen

// true if estimating cardinality

/** cardinality estimator */
export function uuid_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const uuid_str: Ptr = DatumGetCString(fcinfo.args[0].value);
  let uuid: pg_uuid_t = null;
  uuid = pg_uuid_t.palloc();
  string_to_uuid(uuid_str, uuid, fcinfo.context);
  return UUIDPGetDatum(uuid);
}

let uuid_out$hex_chars: Ptr = charArray("0123456789abcdef", 17);

export function uuid_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const uuid: pg_uuid_t = DatumGetUUIDP(fcinfo.args[0].value);
  let buf: Ptr = null;
  let p$: Mem = null, p = 0;
  let i: number = 0;
  // counts for the four hyphens and the zero-terminator
  buf = palloc(37);
  p$ = memOf(buf), p = offOf(buf);
  for (i = 0; i < UUID_LEN; i++) {
    let hi: number = 0;
    let lo: number = 0;
    // We print uuid values as a string of 8, 4, 4, 4, and then 12
    // hexadecimal characters, with each group is separated by a hyphen
    // ("-"). Therefore, add the hyphens at the appropriate places here.
    if (i === 4 || i === 6 || i === 8 || i === 10) {
      p$.i8[p++] = 45 /* '-' */;
    }
    hi = uuid.data$at(i) >> 4;
    lo = uuid.data$at(i) & 0xf;
    p$.i8[p++] = uuid_out$hex_chars.$m.i8[uuid_out$hex_chars.$o + hi];
    p$.i8[p++] = uuid_out$hex_chars.$m.i8[uuid_out$hex_chars.$o + lo];
  }
  p$.i8[p] = 0 /* \x0 */;
  return CStringGetDatum(buf);
}

/**
 * We allow UUIDs as a series of 32 hexadecimal digits with an optional dash
 * after each group of 4 hexadecimal digits, and optionally surrounded by {}.
 * (The canonical format 8x-4x-4x-4x-12x, where "nx" means n hexadecimal
 * digits, is the only one used for output.)
 */
export function string_to_uuid(source: Ptr, uuid: pg_uuid_t, escontext: Node): void {
  let src$: Mem = null, src = 0;
  let braces: boolean = false;
  let i: number = 0;
  syntax_error: {
    src$ = memOf(source), src = offOf(source);
    braces = false;
    if (src$.i8[src] === 123 /* '{' */) {
      src++;
      braces = true;
    }
    for (i = 0; i < UUID_LEN; i++) {
      if (src$.i8[src] === 0 /* \x0 */ || src$.i8[src + 1] === 0 /* \x0 */) {
        break syntax_error;
      }
      const str_buf = newBytes(3);
      memcpy(str_buf, ptrTo(src$, src), 2);
      if ((__ctype_b_loc()[0][str_buf.$m.i8[str_buf.$o] & 0xff] & _ISxdigit) === 0 || (__ctype_b_loc()[0][str_buf.$m.i8[str_buf.$o + 1] & 0xff] & _ISxdigit) === 0) {
        break syntax_error;
      }
      str_buf.$m.i8[str_buf.$o + 2] = 0 /* \x0 */;
      uuid.data$put(i, strtoul(str_buf, null, 16) & 0xff);
      src += 2;
      if (src$.i8[src] === 45 /* '-' */ && i % 2 === 1 && i < UUID_LEN - 1) {
        src++;
      }
    }
    if (braces) {
      if (src$.i8[src] !== 125 /* '}' */) {
        break syntax_error;
      }
      src++;
    }
    if (src$.i8[src] !== 0 /* \x0 */) {
      break syntax_error;
    }
    return;
  }
  errsave(escontext, $c, 191, 'string_to_uuid')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "uuid", source));
  return;
}

export function uuid_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buffer: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  let uuid: pg_uuid_t = null;
  uuid = pg_uuid_t.palloc(UUID_LEN);
  memcpy(uuid.data, pq_getmsgbytes(buffer, UUID_LEN), UUID_LEN);
  return uuid ?? 0;
}

export function uuid_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const uuid: pg_uuid_t = DatumGetUUIDP(fcinfo.args[0].value);
  const buffer = new StringInfoData();
  pq_begintypsend(buffer);
  pq_sendbytes(buffer, uuid.data, UUID_LEN);
  return pq_endtypsend(buffer) ?? 0;
}

/** internal uuid compare function */
export function uuid_internal_cmp(arg1: pg_uuid_t, arg2: pg_uuid_t): number {
  return memcmp(arg1.data, arg2.data, UUID_LEN);
}

export function uuid_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: pg_uuid_t = DatumGetUUIDP(fcinfo.args[0].value);
  const arg2: pg_uuid_t = DatumGetUUIDP(fcinfo.args[1].value);
  return BoolGetDatum(uuid_internal_cmp(arg1, arg2) < 0);
}

export function uuid_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: pg_uuid_t = DatumGetUUIDP(fcinfo.args[0].value);
  const arg2: pg_uuid_t = DatumGetUUIDP(fcinfo.args[1].value);
  return BoolGetDatum(uuid_internal_cmp(arg1, arg2) <= 0);
}

export function uuid_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: pg_uuid_t = DatumGetUUIDP(fcinfo.args[0].value);
  const arg2: pg_uuid_t = DatumGetUUIDP(fcinfo.args[1].value);
  return BoolGetDatum(uuid_internal_cmp(arg1, arg2) === 0);
}

export function uuid_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: pg_uuid_t = DatumGetUUIDP(fcinfo.args[0].value);
  const arg2: pg_uuid_t = DatumGetUUIDP(fcinfo.args[1].value);
  return BoolGetDatum(uuid_internal_cmp(arg1, arg2) >= 0);
}

export function uuid_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: pg_uuid_t = DatumGetUUIDP(fcinfo.args[0].value);
  const arg2: pg_uuid_t = DatumGetUUIDP(fcinfo.args[1].value);
  return BoolGetDatum(uuid_internal_cmp(arg1, arg2) > 0);
}

export function uuid_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: pg_uuid_t = DatumGetUUIDP(fcinfo.args[0].value);
  const arg2: pg_uuid_t = DatumGetUUIDP(fcinfo.args[1].value);
  return BoolGetDatum(uuid_internal_cmp(arg1, arg2) !== 0);
}

/** handler for btree index operator */
export function uuid_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: pg_uuid_t = DatumGetUUIDP(fcinfo.args[0].value);
  const arg2: pg_uuid_t = DatumGetUUIDP(fcinfo.args[1].value);
  return Int32GetDatum(uuid_internal_cmp(arg1, arg2));
}

/** Sort support strategy routine */
export function uuid_sortsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const ssup: SortSupportData = DatumGetPointer(fcinfo.args[0].value);
  ssup.comparator = uuid_fast_cmp;
  ssup.ssup_extra = null;
  if (ssup.abbreviate) {
    let uss: uuid_sortsupport_state = null;
    let oldcontext: MemoryContextData = null;
    oldcontext = MemoryContextSwitchTo(ssup.ssup_cxt);
    uss = new uuid_sortsupport_state();
    uss.input_count = 0n;
    uss.estimating = true;
    initHyperLogLog(uss.abbr_card, 10);
    ssup.ssup_extra = uss;
    ssup.comparator = ssup_datum_unsigned_cmp;
    ssup.abbrev_converter = uuid_abbrev_convert;
    ssup.abbrev_abort = uuid_abbrev_abort;
    ssup.abbrev_full_comparator = uuid_fast_cmp;
    MemoryContextSwitchTo(oldcontext);
  }
  return 0;
}

/** SortSupport comparison func */
export function uuid_fast_cmp(x: Datum, y: Datum, ssup: SortSupportData): number {
  const arg1: pg_uuid_t = DatumGetUUIDP(x);
  const arg2: pg_uuid_t = DatumGetUUIDP(y);
  return uuid_internal_cmp(arg1, arg2);
}

/**
 * Callback for estimating effectiveness of abbreviated key optimization.
 *
 * We pay no attention to the cardinality of the non-abbreviated data, because
 * there is no equality fast-path within authoritative uuid comparator.
 */
export function uuid_abbrev_abort(memtupcount: number, ssup: SortSupportData): boolean {
  const uss: uuid_sortsupport_state = ssup.ssup_extra;
  let abbr_card: number = 0;
  if (memtupcount < 10000 || uss.input_count < 10000n || !uss.estimating) {
    return false;
  }
  abbr_card = estimateHyperLogLog(uss.abbr_card);
  // If we have >100k distinct values, then even if we were sorting many
  // billion rows we'd likely still break even, and the penalty of undoing
  // that many rows of abbrevs would probably not be worth it.  Stop even
  // counting at that point.
  if (abbr_card > 100000) {
    if (trace_sort) {
      elog(15, $c, 364, 'uuid_abbrev_abort')?.("uuid_abbrev: estimation ends at cardinality %f after %ld values (%d rows)", abbr_card, uss.input_count, memtupcount);
    }
    uss.estimating = false;
    return false;
  }
  // Target minimum cardinality is 1 per ~2k of non-null inputs.  0.5 row
  // fudge factor allows us to abort earlier on genuinely pathological data
  // where we've had exactly one abbreviated value in the first 2k
  // (non-null) rows.
  if (abbr_card < Number(uss.input_count) / 2000 + 0.5) {
    if (trace_sort) {
      elog(15, $c, 381, 'uuid_abbrev_abort')?.("uuid_abbrev: aborting abbreviation at cardinality %f below threshold %f after %ld values (%d rows)", abbr_card, Number(uss.input_count) / 2000 + 0.5, uss.input_count, memtupcount);
    }
    return true;
  }
  if (trace_sort) {
    elog(15, $c, 390, 'uuid_abbrev_abort')?.("uuid_abbrev: cardinality %f after %ld values (%d rows)", abbr_card, uss.input_count, memtupcount);
  }
  return false;
}

/**
 * Conversion routine for sortsupport.  Converts original uuid representation
 * to abbreviated key representation.  Our encoding strategy is simple -- pack
 * the first `sizeof(Datum)` bytes of uuid data into a Datum (on little-endian
 * machines, the bytes are stored in reverse order), and treat it as an
 * unsigned integer.
 */
export function uuid_abbrev_convert(original: Datum, ssup: SortSupportData): Datum {
  const uss: uuid_sortsupport_state = ssup.ssup_extra;
  const authoritative: pg_uuid_t = DatumGetUUIDP(original);
  const res: Datum[] = [0];
  res[0] = shortKey(authoritative.data);
  uss.input_count = BigInt.asIntN(64, uss.input_count + 1n);
  if (uss.estimating) {
    let tmp: number = 0;
    tmp = keyHash(res[0]);
    addHyperLogLog(uss.abbr_card, DatumGetUInt32(hash_uint32(tmp)));
  }
  // Byteswap on little-endian machines.
  //
  // This is needed so that ssup_datum_unsigned_cmp() (an unsigned integer
  // 3-way comparator) works correctly on all platforms.  If we didn't do
  // this, the comparator would have to call memcmp() with a pair of
  // pointers to the first byte of each abbreviated key, which is slower.
  return res[0];
}

export function uuid_decrement(rel: RelationData, existing: Datum, underflow: Arr<boolean>): Datum {
  let uuid: pg_uuid_t = null;
  uuid = pg_uuid_t.palloc(UUID_LEN);
  memcpy(uuid, DatumGetUUIDP(existing), UUID_LEN);
  for (let i: number = UUID_LEN - 1; i >= 0; i--) {
    if (uuid.data$at(i) > 0) {
      uuid.data$put(i, uuid.data$at(i) - 1);
      underflow[0] = false;
      return UUIDPGetDatum(uuid);
    }
    uuid.data$put(i, UCHAR_MAX);
  }
  pfree(uuid); // cannot leak memory
  // return value is undefined
  underflow[0] = true;
  return 0;
}

export function uuid_increment(rel: RelationData, existing: Datum, overflow: Arr<boolean>): Datum {
  let uuid: pg_uuid_t = null;
  uuid = pg_uuid_t.palloc(UUID_LEN);
  memcpy(uuid, DatumGetUUIDP(existing), UUID_LEN);
  for (let i: number = UUID_LEN - 1; i >= 0; i--) {
    if (uuid.data$at(i) < UCHAR_MAX) {
      uuid.data$put(i, uuid.data$at(i) + 1);
      overflow[0] = false;
      return UUIDPGetDatum(uuid);
    }
    uuid.data$put(i, 0);
  }
  pfree(uuid); // cannot leak memory
  // return value is undefined
  overflow[0] = true;
  return 0;
}

export function uuid_skipsupport(fcinfo: FunctionCallInfoBaseData): Datum {
  const sksup: SkipSupportData = DatumGetPointer(fcinfo.args[0].value);
  const uuid_min: pg_uuid_t = pg_uuid_t.palloc(UUID_LEN);
  const uuid_max: pg_uuid_t = pg_uuid_t.palloc(UUID_LEN);
  memset(uuid_min.data, 0x0, UUID_LEN);
  memset(uuid_max.data, 0xff, UUID_LEN);
  sksup.decrement = uuid_decrement;
  sksup.increment = uuid_increment;
  sksup.low_elem = UUIDPGetDatum(uuid_min);
  sksup.high_elem = UUIDPGetDatum(uuid_max);
  return 0;
}

/** hash index support */
export function uuid_hash(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: pg_uuid_t = DatumGetUUIDP(fcinfo.args[0].value);
  return hash_any(key.data, UUID_LEN);
}

export function uuid_hash_extended(fcinfo: FunctionCallInfoBaseData): Datum {
  const key: pg_uuid_t = DatumGetUUIDP(fcinfo.args[0].value);
  return hash_any_extended(key.data, UUID_LEN, BigInt.asUintN(64, DatumGetInt64(fcinfo.args[1].value)));
}

/** Set the given UUID version and the variant bits */
export function uuid_set_version(uuid: pg_uuid_t, version: number): void {
  // set version field, top four bits
  uuid.data$put(6, (uuid.data$at(6) & 0xf | version << 4) & 0xff);
  // set variant field, top two bits are 1, 0
  uuid.data$put(8, (uuid.data$at(8) & 0x3f | 0x80) & 0xff);
}

/**
 * Generate UUID version 4.
 *
 * All UUID bytes are filled with strong random numbers except version and
 * variant bits.
 */
export function gen_random_uuid(fcinfo: FunctionCallInfoBaseData): Datum {
  const uuid: pg_uuid_t = pg_uuid_t.palloc(UUID_LEN);
  if (!pg_strong_random(uuid, UUID_LEN)) {
    throw ereport(21, $c, 546, 'gen_random_uuid')(errcode(2600), errmsg("could not generate random values"));
  }
  // Set magic numbers for a "version 4" (pseudorandom) UUID and variant,
  // see https://datatracker.ietf.org/doc/html/rfc9562#name-uuid-version-4
  uuid_set_version(uuid, 4);
  return UUIDPGetDatum(uuid);
}

/**
 * Get the current timestamp with nanosecond precision for UUID generation.
 * The returned timestamp is ensured to be at least SUBMS_MINIMAL_STEP greater
 * than the previous returned timestamp (on this backend).
 */
let get_real_time_ns_ascending$previous_ns: bigint = 0n;

export function get_real_time_ns_ascending(): bigint {
  let ns: bigint = 0n;
  // Get the current real timestamp
  const tmp = new timespec();
  // We don't use gettimeofday(), instead use clock_gettime() with
  // CLOCK_REALTIME where available in order to get a high-precision
  // (nanoseconds) real timestamp.
  //
  // Note while a timestamp returned by clock_gettime() with CLOCK_REALTIME
  // is nanosecond-precision on most Unix-like platforms, on some platforms
  // such as macOS it's restricted to microsecond-precision.
  clock_gettime(CLOCK_REALTIME, tmp);
  ns = BigInt(tmp.tv_sec * NS_PER_S + tmp.tv_nsec);
  // Guarantee the minimal step advancement of the timestamp
  if (BigInt.asIntN(64, get_real_time_ns_ascending$previous_ns + 245n) >= ns) {
    ns = BigInt.asIntN(64, get_real_time_ns_ascending$previous_ns + 245n);
  }
  get_real_time_ns_ascending$previous_ns = ns;
  return ns;
}

/**
 * Generate UUID version 7 per RFC 9562, with the given timestamp.
 *
 * UUID version 7 consists of a Unix timestamp in milliseconds (48 bits) and
 * 74 random bits, excluding the required version and variant bits. To ensure
 * monotonicity in scenarios of high-frequency UUID generation, we employ the
 * method "Replace Leftmost Random Bits with Increased Clock Precision (Method 3)",
 * described in the RFC. This method utilizes 12 bits from the "rand_a" bits
 * to store a 1/4096 (or 2^12) fraction of sub-millisecond precision.
 *
 * unix_ts_ms is a number of milliseconds since start of the UNIX epoch,
 * and sub_ms is a number of nanoseconds within millisecond. These values are
 * used for time-dependent bits of UUID.
 *
 * NB: all numbers here are unsigned, unix_ts_ms cannot be negative per RFC.
 */
export function generate_uuidv7(unix_ts_ms: bigint, sub_ms: number): pg_uuid_t {
  const uuid: pg_uuid_t = pg_uuid_t.palloc(UUID_LEN);
  let increased_clock_precision: number = 0;
  // Fill in time part
  uuid.data$put(0, Number(BigInt.asUintN(8, unix_ts_ms >> 40n)));
  uuid.data$put(1, Number(BigInt.asUintN(8, unix_ts_ms >> 32n)));
  uuid.data$put(2, Number(BigInt.asUintN(8, unix_ts_ms >> 24n)));
  uuid.data$put(3, Number(BigInt.asUintN(8, unix_ts_ms >> 16n)));
  uuid.data$put(4, Number(BigInt.asUintN(8, unix_ts_ms >> 8n)));
  uuid.data$put(5, Number(BigInt.asUintN(8, unix_ts_ms)));
  // sub-millisecond timestamp fraction (SUBMS_BITS bits, not
  // SUBMS_MINIMAL_STEP_BITS)
  increased_clock_precision = Math.trunc((Math.imul(sub_ms, 1 << SUBMS_BITS) >>> 0) / NS_PER_MS) >>> 0;
  // Fill the increased clock precision to "rand_a" bits
  uuid.data$put(6, increased_clock_precision >>> 8 & 0xff);
  uuid.data$put(7, increased_clock_precision & 0xff);
  // fill everything after the increased clock precision with random bytes
  if (!pg_strong_random(uuid.data.$add(8), UUID_LEN - 8)) {
    throw ereport(21, $c, 643, 'generate_uuidv7')(errcode(2600), errmsg("could not generate random values"));
  }
  // Set magic numbers for a "version 7" (pseudorandom) UUID and variant,
  // see https://www.rfc-editor.org/rfc/rfc9562#name-version-field
  uuid_set_version(uuid, 7);
  return uuid;
}

/** Generate UUID version 7 with the current timestamp. */
export function uuidv7(fcinfo: FunctionCallInfoBaseData): Datum {
  const ns: bigint = get_real_time_ns_ascending();
  const uuid: pg_uuid_t = generate_uuidv7(BigInt.asUintN(64, ns / 1000000n), Number(BigInt.asUintN(32, ns % 1000000n)));
  return UUIDPGetDatum(uuid);
}

/** Similar to uuidv7() but with the timestamp adjusted by the given interval. */
export function uuidv7_interval(fcinfo: FunctionCallInfoBaseData): Datum {
  const shift: Interval = DatumGetIntervalP(fcinfo.args[0].value);
  let ts: TimestampTz = 0n;
  let uuid: pg_uuid_t = null;
  const ns: bigint = get_real_time_ns_ascending();
  let us: bigint = 0n;
  // Reject infinite intervals before any arithmetic
  if (shift.month === -2147483648 && shift.day === -2147483648 && shift.time === -9223372036854775808n || shift.month === 2147483647 && shift.day === 2147483647 && shift.time === 9223372036854775807n) {
    throw ereport(21, $c, 694, 'uuidv7_interval')(errcode(134217858), errmsg("interval out of range for UUID version 7"), errdetail("UUID version 7 does not support infinite intervals."));
  }
  // Shift the current timestamp by the given interval. To calculate time
  // shift correctly, we convert the UNIX epoch to TimestampTz and use
  // timestamptz_pl_interval(). This calculation is done with microsecond
  // precision.
  ts = BigInt.asIntN(64, ns / 1000n - 946684800000000n);
  // Compute time shift
  ts = DatumGetTimestampTz(DirectFunctionCall2Coll(timestamptz_pl_interval, 0, TimestampTzGetDatum(ts), IntervalPGetDatum(shift)));
  // Reject timestamps outside the range representable by UUID version 7's
  // 48-bit millisecond field. We compare in PostgreSQL-epoch units so that
  // the subsequent conversion to Unix-epoch microseconds cannot overflow.
  if (ts < -946684800000000n || ts > UUIDV7_MAX_TIMESTAMP) {
    throw ereport(21, $c, 719, 'uuidv7_interval')(errcode(134217858), errmsg("timestamp out of range for UUID version 7"), errdetail("UUID version 7 supports timestamps from 1970-01-01 to approximately year 10889."));
  }
  // Convert the TimestampTz value to a Unix-epoch timestamp in usec
  us = BigInt.asIntN(64, ts + 946684800000000n);
  // Generate an UUIDv7
  uuid = generate_uuidv7(BigInt.asUintN(64, us / 1000n), Number(BigInt.asUintN(32, BigInt.asIntN(64, BigInt.asIntN(64, us % 1000n * 1000n) + ns % 1000n))));
  return UUIDPGetDatum(uuid);
}

// Start of a Gregorian epoch == date2j(1582,10,15)
// We cast it to 64-bit because it's used in overflow-prone computations

/**
 * Extract timestamp from UUID.
 *
 * Returns null if not RFC 9562 variant or not a version that has a timestamp.
 */
export function uuid_extract_timestamp(fcinfo: FunctionCallInfoBaseData): Datum {
  const uuid: pg_uuid_t = DatumGetUUIDP(fcinfo.args[0].value);
  let version: number = 0;
  let tms: bigint = 0n;
  let ts: TimestampTz = 0n;
  // check if RFC 9562 variant
  if ((uuid.data$at(8) & 0xc0) !== 0x80) {
    fcinfo.isnull = true;
    return 0;
  }
  version = uuid.data$at(6) >> 4;
  if (version === 1) {
    tms = BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, BigInt(uuid.data$at(0)) << 24n) + BigInt.asUintN(64, BigInt(uuid.data$at(1)) << 16n)) + BigInt.asUintN(64, BigInt(uuid.data$at(2)) << 8n)) + BigInt(uuid.data$at(3))) + BigInt.asUintN(64, BigInt(uuid.data$at(4)) << 40n)) + BigInt.asUintN(64, BigInt(uuid.data$at(5)) << 32n)) + BigInt.asUintN(64, (BigInt(uuid.data$at(6)) & 15n) << 56n)) + BigInt.asUintN(64, BigInt(uuid.data$at(7)) << 48n));
    // convert 100-ns intervals to us, then adjust
    ts = BigInt.asIntN(64, BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asIntN(64, tms / 10n)) - BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, 2451545n - 2299161n) * 86400n) * 1000000n)));
    return TimestampTzGetDatum(ts);
  }
  if (version === 7) {
    tms = BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, BigInt.asUintN(64, BigInt(uuid.data$at(5)) + BigInt.asUintN(64, BigInt(uuid.data$at(4)) << 8n)) + BigInt.asUintN(64, BigInt(uuid.data$at(3)) << 16n)) + BigInt.asUintN(64, BigInt(uuid.data$at(2)) << 24n)) + BigInt.asUintN(64, BigInt(uuid.data$at(1)) << 32n)) + BigInt.asUintN(64, BigInt(uuid.data$at(0)) << 40n));
    // convert ms to us, then adjust
    ts = BigInt.asIntN(64, BigInt.asIntN(64, BigInt.asUintN(64, tms * 1000n)) - 946684800000000n);
    return TimestampTzGetDatum(ts);
  }
  // not a timestamp-containing UUID version
  fcinfo.isnull = true;
  return 0;
}

/**
 * Extract UUID version.
 *
 * Returns null if not RFC 9562 variant.
 */
export function uuid_extract_version(fcinfo: FunctionCallInfoBaseData): Datum {
  const uuid: pg_uuid_t = DatumGetUUIDP(fcinfo.args[0].value);
  let version: number = 0;
  // check if RFC 9562 variant
  if ((uuid.data$at(8) & 0xc0) !== 0x80) {
    fcinfo.isnull = true;
    return 0;
  }
  version = uuid.data$at(6) >> 4 & 0xffff;
  return UInt16GetDatum(version);
}
