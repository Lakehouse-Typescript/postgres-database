// pseudorandomfuncs.c
//   Functions giving SQL access to a pseudorandom number generator.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/adt/pseudorandomfuncs.c
import { random_numeric } from './numeric.ts';
import { GetCurrentTimestamp } from './timestamp.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { MyProcPid } from '../init/globals.ts';
import { pg_prng_double, pg_prng_double_normal, pg_prng_fseed, pg_prng_int64_range, pg_prng_seed, pg_prng_seed_check } from '../../../common/pg_prng.ts';
import { pg_prng_state } from '../../../include/common/pg_prng.ts';
import { DateADTGetDatum, DatumGetDateADT } from '../../../include/utils/date.inline.ts';
import { DatumGetNumeric, NumericGetDatum } from '../../../include/utils/numeric.inline.ts';
import { DatumGetTimestamp, DatumGetTimestampTz, TimestampGetDatum, TimestampTzGetDatum } from '../../../include/utils/timestamp.inline.ts';
import { Datum } from '../../../runtime/c.ts';
import { DatumGetFloat8, DatumGetInt32, DatumGetInt64, Float8GetDatum, Int32GetDatum, Int64GetDatum } from '../../../runtime/datum.ts';
import { ereport } from '../../../runtime/error.ts';
import { pg_strong_random } from '../../../runtime/sys.ts';
import type { NumericData } from './numeric.ts';
import type { Timestamp, TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { DateADT } from '../../../include/utils/date.ts';

/** For error reports. */
const $c = 'pseudorandomfuncs.c';

// Shared PRNG state used by all the random functions
export const prng_state: pg_prng_state = new pg_prng_state();

export let prng_seed_set: boolean = false;
export function set_prng_seed_set(v: boolean): boolean { return (prng_seed_set = v); }

// Macro for checking the range bounds of random(min, max) functions. Throws
// an error if they're the wrong way round.

/**
 * initialize_prng() -
 *
 * Initialize (seed) the PRNG, if not done yet in this process.
 */
export function initialize_prng(): void {
  if (!prng_seed_set) {
    // If possible, seed the PRNG using high-quality random bits. Should
    // that fail for some reason, we fall back on a lower-quality seed
    // based on current time and PID.
    if ((pg_strong_random(prng_state, pg_prng_state.$size) ? +pg_prng_seed_check(prng_state) : 0) === 0) {
      const now: TimestampTz = GetCurrentTimestamp();
      let iseed: bigint = 0n;
      // Mix the PID with the most predictable bits of the timestamp
      iseed = BigInt.asUintN(64, now) ^ BigInt.asUintN(64, BigInt.asUintN(64, BigInt(MyProcPid)) << 32n);
      pg_prng_seed(prng_state, iseed);
    }
    prng_seed_set = true;
  }
}

/**
 * setseed() -
 *
 * Seed the PRNG from a specified value in the range [-1.0, 1.0].
 */
export function setseed(fcinfo: FunctionCallInfoBaseData): Datum {
  const seed: number = DatumGetFloat8(fcinfo.args[0].value);
  if (seed < -1 || seed > 1 || Number.isNaN(seed)) {
    throw ereport(21, $c, 80, 'setseed')(errcode(50856066), errmsg("setseed parameter %g is out of allowed range [-1,1]", seed));
  }
  pg_prng_fseed(prng_state, seed);
  prng_seed_set = true;
  return 0;
}

/**
 * drandom() -
 *
 * Returns a random number chosen uniformly in the range [0.0, 1.0).
 */
export function drandom(fcinfo: FunctionCallInfoBaseData): Datum {
  let result: number = 0;
  initialize_prng();
  // pg_prng_double produces desired result range [0.0, 1.0)
  result = pg_prng_double(prng_state);
  return Float8GetDatum(result);
}

/**
 * drandom_normal() -
 *
 * Returns a random number from a normal distribution.
 */
export function drandom_normal(fcinfo: FunctionCallInfoBaseData): Datum {
  const mean: number = DatumGetFloat8(fcinfo.args[0].value);
  const stddev: number = DatumGetFloat8(fcinfo.args[1].value);
  let result: number = 0;
  let z: number = 0;
  initialize_prng();
  // Get random value from standard normal(mean = 0.0, stddev = 1.0)
  z = pg_prng_double_normal(prng_state);
  // Transform the normal standard variable (z)
  // using the target normal distribution parameters
  result = stddev * z + mean;
  return Float8GetDatum(result);
}

/**
 * int4random() -
 *
 * Returns a random 32-bit integer chosen uniformly in the specified range.
 */
export function int4random(fcinfo: FunctionCallInfoBaseData): Datum {
  const rmin: number = DatumGetInt32(fcinfo.args[0].value);
  const rmax: number = DatumGetInt32(fcinfo.args[1].value);
  let result: number = 0;
  if (rmin > rmax) {
    throw ereport(21, $c, 145, 'int4random')(errcode(50856066), errmsg("lower bound must be less than or equal to upper bound"));
  }
  initialize_prng();
  result = Number(BigInt.asIntN(32, pg_prng_int64_range(prng_state, BigInt(rmin), BigInt(rmax))));
  return Int32GetDatum(result);
}

/**
 * int8random() -
 *
 * Returns a random 64-bit integer chosen uniformly in the specified range.
 */
export function int8random(fcinfo: FunctionCallInfoBaseData): Datum {
  const rmin: bigint = DatumGetInt64(fcinfo.args[0].value);
  const rmax: bigint = DatumGetInt64(fcinfo.args[1].value);
  let result: bigint = 0n;
  if (rmin > rmax) {
    throw ereport(21, $c, 166, 'int8random')(errcode(50856066), errmsg("lower bound must be less than or equal to upper bound"));
  }
  initialize_prng();
  result = pg_prng_int64_range(prng_state, rmin, rmax);
  return Int64GetDatum(result);
}

/**
 * numeric_random() -
 *
 * Returns a random numeric value chosen uniformly in the specified range.
 */
export function numeric_random(fcinfo: FunctionCallInfoBaseData): Datum {
  const rmin: NumericData = DatumGetNumeric(fcinfo.args[0].value);
  const rmax: NumericData = DatumGetNumeric(fcinfo.args[1].value);
  let result: NumericData = null;
  // Leave range bound checking to random_numeric()
  initialize_prng();
  result = random_numeric(prng_state, rmin, rmax);
  return NumericGetDatum(result);
}

/**
 * date_random() -
 *
 * Returns a random date chosen uniformly in the specified range.
 */
export function date_random(fcinfo: FunctionCallInfoBaseData): Datum {
  const rmin: number = DatumGetDateADT(fcinfo.args[0].value);
  const rmax: number = DatumGetDateADT(fcinfo.args[1].value);
  let result: DateADT = 0;
  if (rmin > rmax) {
    throw ereport(21, $c, 209, 'date_random')(errcode(50856066), errmsg("lower bound must be less than or equal to upper bound"));
  }
  if (rmin === -2147483648 || rmax === 2147483647) {
    throw ereport(21, $c, 212, 'date_random')(errcode(50856066), errmsg("lower and upper bounds must be finite"));
  }
  initialize_prng();
  result = Number(BigInt.asIntN(32, pg_prng_int64_range(prng_state, BigInt(rmin), BigInt(rmax))));
  return DateADTGetDatum(result);
}

/**
 * timestamp_random() -
 *
 * Returns a random timestamp chosen uniformly in the specified range.
 */
export function timestamp_random(fcinfo: FunctionCallInfoBaseData): Datum {
  const rmin: bigint = DatumGetTimestamp(fcinfo.args[0].value);
  const rmax: bigint = DatumGetTimestamp(fcinfo.args[1].value);
  let result: Timestamp = 0n;
  if (rmin > rmax) {
    throw ereport(21, $c, 235, 'timestamp_random')(errcode(50856066), errmsg("lower bound must be less than or equal to upper bound"));
  }
  if (rmin === -9223372036854775808n || rmax === 9223372036854775807n) {
    throw ereport(21, $c, 238, 'timestamp_random')(errcode(50856066), errmsg("lower and upper bounds must be finite"));
  }
  initialize_prng();
  result = pg_prng_int64_range(prng_state, rmin, rmax);
  return TimestampGetDatum(result);
}

/**
 * timestamptz_random() -
 *
 * Returns a random timestamptz chosen uniformly in the specified range.
 */
export function timestamptz_random(fcinfo: FunctionCallInfoBaseData): Datum {
  const rmin: bigint = DatumGetTimestampTz(fcinfo.args[0].value);
  const rmax: bigint = DatumGetTimestampTz(fcinfo.args[1].value);
  let result: TimestampTz = 0n;
  if (rmin > rmax) {
    throw ereport(21, $c, 261, 'timestamptz_random')(errcode(50856066), errmsg("lower bound must be less than or equal to upper bound"));
  }
  if (rmin === -9223372036854775808n || rmax === 9223372036854775807n) {
    throw ereport(21, $c, 264, 'timestamptz_random')(errcode(50856066), errmsg("lower and upper bounds must be finite"));
  }
  initialize_prng();
  result = pg_prng_int64_range(prng_state, rmin, rmax);
  return TimestampTzGetDatum(result);
}
