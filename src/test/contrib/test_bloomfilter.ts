// test_bloomfilter.c
//   Test false positive rate of Bloom filter.
//
// Copyright (c) 2018-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_bloomfilter/test_bloomfilter.c
import { bloom_add_element, bloom_create, bloom_free, bloom_lacks_element, bloom_prop_bits_set } from '../../backend/lib/bloomfilter.ts';
import { errmsg_internal } from '../../backend/utils/error/elog.ts';
import { pg_global_prng_state, pg_prng_int32p } from '../../common/pg_prng.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { Datum, Ptr, charArray, newBytes, struct } from '../../runtime/c.ts';
import { DatumGetInt32, DatumGetInt64 } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { bloom_filter } from '../../backend/lib/bloomfilter.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';

/** For error reports. */
const $c = 'test_bloomfilter.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

// Fits decimal representation of PG_INT64_MIN + 2 bytes:

// False positive rate WARNING threshold (1%):

/** Populate an empty Bloom filter with "nelements" dummy strings. */
export function populate_with_dummy_strings(filter: bloom_filter, nelements: bigint): void {
  let i: bigint = 0n;
  const element = newBytes(21);
  for (i = 0n; i < nelements; i++) {
    CHECK_FOR_INTERRUPTS();
    pg_snprintf(element, 21, "i%ld", i);
    bloom_add_element(filter, element, strlen(element));
  }
}

/**
 * Returns number of strings that are indicated as probably appearing in Bloom
 * filter that were in fact never added by populate_with_dummy_strings().
 * These are false positives.
 */
export function nfalsepos_for_missing_strings(filter: bloom_filter, nelements: bigint): bigint {
  let nfalsepos: bigint = 0n;
  let i: bigint = 0n;
  const element = newBytes(21);
  for (i = 0n; i < nelements; i++) {
    CHECK_FOR_INTERRUPTS();
    pg_snprintf(element, 21, "M%ld", i);
    if (!bloom_lacks_element(filter, element, strlen(element))) {
      nfalsepos++;
    }
  }
  return nfalsepos;
}

export function create_and_test_bloom(power: number, nelements: bigint, callerseed: number): void {
  let bloom_work_mem: number = 0;
  let seed: bigint = 0n;
  let nfalsepos: bigint = 0n;
  let filter: bloom_filter = null;
  bloom_work_mem = Number(BigInt.asIntN(32, BigInt.asIntN(64, 1n << BigInt(power & 63)) / 8192n));
  elog(14, $c, 81, 'create_and_test_bloom')?.("bloom_work_mem (KB): %d", bloom_work_mem);
  // Generate random seed, or use caller's.  Seed should always be a
  // positive value less than or equal to PG_INT32_MAX, to ensure that any
  // random seed can be recreated through callerseed if the need arises.
  seed = BigInt.asUintN(64, BigInt(callerseed < 0 ? pg_prng_int32p(pg_global_prng_state) : callerseed));
  // Create Bloom filter, populate it, and report on false positive rate
  filter = bloom_create(nelements, bloom_work_mem, seed);
  populate_with_dummy_strings(filter, nelements);
  nfalsepos = nfalsepos_for_missing_strings(filter, nelements);
  ereport(Number(nfalsepos) > Number(nelements) * 0.01 ? 19 : 14, $c, 95, 'create_and_test_bloom')?.(errmsg_internal("seed: %lu false positives: %ld (%.6f%%) bitset %.2f%% set", seed, nfalsepos, Number(nfalsepos) / Number(nelements), 100 * bloom_prop_bits_set(filter)));
  bloom_free(filter);
}

let pg_finfo_test_bloomfilter$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bloomfilter(): Pg_finfo_record {
  return pg_finfo_test_bloomfilter$my_finfo;
}

/**
 * SQL-callable entry point to perform all tests.
 *
 * If a 1% false positive threshold is not met, emits WARNINGs.
 *
 * See README for details of arguments.
 */
export function test_bloomfilter(fcinfo: FunctionCallInfoBaseData): Datum {
  const power: number = DatumGetInt32(fcinfo.args[0].value);
  const nelements: bigint = DatumGetInt64(fcinfo.args[1].value);
  const seed: number = DatumGetInt32(fcinfo.args[2].value);
  const tests: number = DatumGetInt32(fcinfo.args[3].value);
  let i: number = 0;
  if (power < 23 || power > 32) {
    throw elog(21, $c, 122, 'test_bloomfilter')("power argument must be between 23 and 32 inclusive");
  }
  if (tests <= 0) {
    throw elog(21, $c, 125, 'test_bloomfilter')("invalid number of tests: %d", tests);
  }
  if (nelements < 0n) {
    throw elog(21, $c, 128, 'test_bloomfilter')("invalid number of elements: %ld", nelements);
  }
  for (i = 0; i < tests; i++) {
    elog(14, $c, 132, 'test_bloomfilter')?.("beginning test #%d...", i + 1);
    create_and_test_bloom(power, nelements, seed);
  }
  return 0;
}
