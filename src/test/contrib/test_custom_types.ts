// test_custom_types.c
//   Test module for a set of functions for custom types.
//
// The custom type used in this module is similar to int4 for simplicity,
// except that it is able to use various typanalyze functions to enforce
// check patterns with ANALYZE.
//
// Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_custom_types/test_custom_types.c
import { default_statistics_target, std_typanalyze } from '../../backend/commands/analyze.ts';
import { pg_strtoint32_safe } from '../../backend/utils/adt/numutils.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { Datum, Ptr, charArray, struct } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetCString, DatumGetInt32, DatumGetPointer, Int32GetDatum } from '../../runtime/datum.ts';
import { palloc } from '../../runtime/memory.ts';
import { pg_ltoa } from '../../runtime/text.ts';
import type { AnalyzeAttrFetchFunc, VacAttrStats } from '../../include/commands/vacuum.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

/** Function declarations */
let pg_finfo_int_custom_in$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_int_custom_in(): Pg_finfo_record {
  return pg_finfo_int_custom_in$my_finfo;
}

let pg_finfo_int_custom_out$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_int_custom_out(): Pg_finfo_record {
  return pg_finfo_int_custom_out$my_finfo;
}

let pg_finfo_int_custom_typanalyze_false$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_int_custom_typanalyze_false(): Pg_finfo_record {
  return pg_finfo_int_custom_typanalyze_false$my_finfo;
}

let pg_finfo_int_custom_typanalyze_invalid$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_int_custom_typanalyze_invalid(): Pg_finfo_record {
  return pg_finfo_int_custom_typanalyze_invalid$my_finfo;
}

let pg_finfo_int_custom_typanalyze_false_target$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_int_custom_typanalyze_false_target(): Pg_finfo_record {
  return pg_finfo_int_custom_typanalyze_false_target$my_finfo;
}

let pg_finfo_int_custom_typanalyze_false_second$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_int_custom_typanalyze_false_second(): Pg_finfo_record {
  return pg_finfo_int_custom_typanalyze_false_second$my_finfo;
}

let pg_finfo_int_custom_eq$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_int_custom_eq(): Pg_finfo_record {
  return pg_finfo_int_custom_eq$my_finfo;
}

let pg_finfo_int_custom_ne$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_int_custom_ne(): Pg_finfo_record {
  return pg_finfo_int_custom_ne$my_finfo;
}

let pg_finfo_int_custom_lt$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_int_custom_lt(): Pg_finfo_record {
  return pg_finfo_int_custom_lt$my_finfo;
}

let pg_finfo_int_custom_le$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_int_custom_le(): Pg_finfo_record {
  return pg_finfo_int_custom_le$my_finfo;
}

let pg_finfo_int_custom_gt$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_int_custom_gt(): Pg_finfo_record {
  return pg_finfo_int_custom_gt$my_finfo;
}

let pg_finfo_int_custom_ge$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_int_custom_ge(): Pg_finfo_record {
  return pg_finfo_int_custom_ge$my_finfo;
}

let pg_finfo_int_custom_cmp$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_int_custom_cmp(): Pg_finfo_record {
  return pg_finfo_int_custom_cmp$my_finfo;
}

/**
 * int_custom_in - input function for int_custom type
 *
 * Converts a string to a int_custom (which is just an int32 internally).
 */
export function int_custom_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const num: Ptr = DatumGetCString(fcinfo.args[0].value);
  return Int32GetDatum(pg_strtoint32_safe(num, fcinfo.context));
}

/**
 * int_custom_out - output function for int_custom type
 *
 * Converts a int_custom to a string.
 */
export function int_custom_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const result: Ptr = palloc(12); // sign, 10 digits, '\0'
  pg_ltoa(arg1, result);
  return CStringGetDatum(result);
}

/**
 * int_custom_typanalyze_false - typanalyze function that returns false
 *
 * This function returns false, to simulate a type that cannot be analyzed.
 */
export function int_custom_typanalyze_false(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(false);
}

/** Callback used to compute invalid statistics. */
export function int_custom_invalid_stats(stats: VacAttrStats, fetchfunc: AnalyzeAttrFetchFunc, samplerows: number, totalrows: number): void {
  // We are not valid, and do not want to be.
  stats.stats_valid = false;
}

/**
 * int_custom_typanalyze_invalid
 *
 * This function sets some invalid stats data, letting the caller know that
 * we are safe for an analyze, returning true.
 */
export function int_custom_typanalyze_invalid(fcinfo: FunctionCallInfoBaseData): Datum {
  const stats: VacAttrStats = DatumGetPointer(fcinfo.args[0].value);
  // If the attstattarget column is negative, use the default value
  if (stats.attstattarget < 0) {
    stats.attstattarget = default_statistics_target;
  }
  // Buggy number, no need to care as long as it is positive
  stats.minrows = 300;
  // Set callback to compute some invalid stats
  stats.compute_stats = int_custom_invalid_stats;
  return BoolGetDatum(true);
}

/**
 * int_custom_typanalyze_false_target
 *
 * Returns false with a stats target.
 */
export function int_custom_typanalyze_false_target(fcinfo: FunctionCallInfoBaseData): Datum {
  const stats: VacAttrStats = DatumGetPointer(fcinfo.args[0].value);
  if (stats.attstattarget >= 0) {
    return BoolGetDatum(false);
  }
  return BoolGetDatum(std_typanalyze(stats));
}

/**
 * int_custom_typanalyze_false_second
 *
 * Returns false on the second call with a stats target.
 */
let int_custom_typanalyze_false_second$ncalls: number = 0;

export function int_custom_typanalyze_false_second(fcinfo: FunctionCallInfoBaseData): Datum {
  const stats: VacAttrStats = DatumGetPointer(fcinfo.args[0].value);
  if (stats.attstattarget < 0) {
    int_custom_typanalyze_false_second$ncalls = 0;
  } else if (++int_custom_typanalyze_false_second$ncalls > 1) {
    return BoolGetDatum(false);
  }
  return BoolGetDatum(std_typanalyze(stats));
}

/** Comparison functions for int_custom type */
export function int_custom_eq(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(arg1 === arg2);
}

export function int_custom_ne(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(arg1 !== arg2);
}

export function int_custom_lt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(arg1 < arg2);
}

export function int_custom_le(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(arg1 <= arg2);
}

export function int_custom_gt(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(arg1 > arg2);
}

export function int_custom_ge(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  return BoolGetDatum(arg1 >= arg2);
}

export function int_custom_cmp(fcinfo: FunctionCallInfoBaseData): Datum {
  const arg1: number = DatumGetInt32(fcinfo.args[0].value);
  const arg2: number = DatumGetInt32(fcinfo.args[1].value);
  if (arg1 < arg2) {
    return Int32GetDatum(-1);
  } else if (arg1 > arg2) {
    return Int32GetDatum(1);
  } else {
    return Int32GetDatum(0);
  }
}
