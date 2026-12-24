// test_integerset.c
//   Test integer set data structure.
//
// Copyright (c) 2019-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_integerset/test_integerset.c
import { intset_add_member, intset_begin_iterate, intset_create, intset_is_member, intset_iterate_next, intset_memory_usage, intset_num_entries } from '../../backend/lib/integerset.ts';
import { GetCurrentTimestamp } from '../../backend/utils/adt/timestamp.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextSetIdentifier, MemoryContextStats } from '../../backend/utils/mmgr/mcxt.ts';
import { pg_global_prng_state, pg_prng_uint32, pg_prng_uint64_range } from '../../common/pg_prng.ts';
import { PG_UINT64_MAX } from '../../include/c.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, charArray, elemAt, numbers, struct, structArray } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal } from '../../runtime/memory.ts';
import { pg_fprintf, stderr } from '../../runtime/stdio.ts';
import type { IntegerSet } from '../../backend/lib/integerset.ts';
import type { TimestampTz } from '../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';

/**
 * A struct to define a pattern of integers, for use with the test_pattern()
 * function.
 */
export class test_spec extends Struct {
  /** short name of the test, for humans */
  test_name: Ptr = null;
  /** a bit pattern */
  pattern_str: Ptr = null;
  /** pattern repeats at this interval */
  spacing: bigint = 0n;
  /** number of integers to set in total */
  num_values: bigint = 0n;
  $copy(s: any): void { this.test_name = s.test_name; this.pattern_str = s.pattern_str; this.spacing = s.spacing; this.num_values = s.num_values; }
  $clear(): void { this.test_name = null; this.pattern_str = null; this.spacing = 0n; this.num_values = 0n; }
  static at(p: test_spec, i: number): test_spec { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["test_name", 0, "ptr", 0], ["pattern_str", 8, "ptr", 0], ["spacing", 16, "u64", 0], ["num_values", 24, "u64", 0]];
}

/** For error reports. */
const $c = 'test_integerset.c';

// If you enable this, the "pattern" tests will print information about
// how long populating, probing, and iterating the test set takes, and
// how much memory the test set consumed.  That can be used as
// micro-benchmark of various operations and input patterns (you might
// want to increase the number of values used in each of the test, if
// you do that, to reduce noise).
//
// The information is printed to the server's stderr, mostly because
// that's where MemoryContextStats() output goes.
export let intset_test_stats: boolean = false;
export function set_intset_test_stats(v: boolean): boolean { return (intset_test_stats = v); }

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_test_integerset$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_integerset(): Pg_finfo_record {
  return pg_finfo_test_integerset$my_finfo;
}

// A struct to define a pattern of integers, for use with the test_pattern()
// function.
// short name of the test, for humans
// a bit pattern
// pattern repeats at this interval
// number of integers to set in total
export const test_specs: test_spec[] = structArray(test_spec, 9, [{ test_name: $("all ones"), pattern_str: $("1111111111"), spacing: 10n, num_values: 10000000n }, { test_name: $("alternating bits"), pattern_str: $("0101010101"), spacing: 10n, num_values: 10000000n }, { test_name: $("clusters of ten"), pattern_str: $("1111111111"), spacing: 10000n, num_values: 10000000n }, { test_name: $("clusters of hundred"), pattern_str: $("1111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111"), spacing: 10000n, num_values: 100000000n }, { test_name: $("one-every-64k"), pattern_str: $("1"), spacing: 65536n, num_values: 10000000n }, { test_name: $("sparse"), pattern_str: $("100000000000000000000000000000001"), spacing: 10000000n, num_values: 10000000n }, { test_name: $("single values, distance > 2^32"), pattern_str: $("1"), spacing: 10000000000n, num_values: 1000000n }, { test_name: $("clusters, distance > 2^32"), pattern_str: $("10101010"), spacing: 10000000000n, num_values: 10000000n }, { test_name: $("clusters, distance > 2^60"), pattern_str: $("10101010"), spacing: 2000000000000000000n, num_values: 23n }]);

// can't be much higher than this, or we
// overflow uint64

/** SQL-callable entry point to perform all tests. */
export function test_integerset(fcinfo: FunctionCallInfoBaseData): Datum {
  // Tests for various corner cases
  test_empty();
  test_huge_distances();
  test_single_value(0n);
  test_single_value(1n);
  test_single_value(18446744073709551614n);
  test_single_value(18446744073709551615n);
  test_single_value_and_filler(0n, 1000n, 2000n);
  test_single_value_and_filler(1n, 1000n, 2000n);
  test_single_value_and_filler(1n, 1000n, 2000000n);
  test_single_value_and_filler(18446744073709551614n, 1000n, 2000n);
  test_single_value_and_filler(18446744073709551615n, 1000n, 2000n);
  // Test different test patterns, with lots of entries
  for (let i: number = 0; i < 9; i++) {
    test_pattern(test_specs[i]);
  }
  return 0;
}

/** Test with a repeating pattern, defined by the 'spec'. */
export function test_pattern(spec: test_spec): void {
  let intset: IntegerSet = null;
  let intset_ctx: MemoryContextData = null;
  let old_ctx: MemoryContextData = null;
  let starttime: TimestampTz = 0n;
  let endtime: TimestampTz = 0n;
  let n: bigint = 0n;
  let last_int: bigint = 0n;
  let patternlen: number = 0;
  let pattern_values: Arr<bigint> = null;
  let pattern_num_values: bigint = 0n;
  elog(18, $c, 144, 'test_pattern')?.("testing intset with pattern \"%s\"", spec.test_name);
  if (intset_test_stats) {
    pg_fprintf(stderr, "-----\ntesting intset with pattern \"%s\"\n", spec.test_name);
  }
  // Pre-process the pattern, creating an array of integers from it.
  patternlen = strlen(spec.pattern_str) | 0;
  pattern_values = numbers(BigUint64Array, patternlen);
  pattern_num_values = 0n;
  for (let i: number = 0; i < patternlen; i++) {
    if (spec.pattern_str.$i8(i) === 49 /* '1' */) {
      pattern_values[Number(pattern_num_values++)] = BigInt.asUintN(64, BigInt(i));
    }
  }
  // Allocate the integer set.
  //
  // Allocate it in a separate memory context, so that we can print its
  // memory usage easily.  (intset_create() creates a memory context of its
  // own, too, but we don't have direct access to it, so we cannot call
  // MemoryContextStats() on it directly).
  intset_ctx = AllocSetContextCreateInternal(CurrentMemoryContext, $("intset test"), 0, 1024, 8192);
  MemoryContextSetIdentifier(intset_ctx, spec.test_name);
  old_ctx = MemoryContextSwitchTo(intset_ctx);
  intset = intset_create();
  MemoryContextSwitchTo(old_ctx);
  // Add values to the set.
  starttime = GetCurrentTimestamp();
  n = 0n;
  last_int = 0n;
  while (n < spec.num_values) {
    let x: bigint = 0n;
    for (let i: number = 0; BigInt.asUintN(64, BigInt(i)) < pattern_num_values && n < spec.num_values; i++) {
      x = BigInt.asUintN(64, last_int + pattern_values[i]);
      intset_add_member(intset, x);
      n++;
    }
    last_int = BigInt.asUintN(64, last_int + spec.spacing);
  }
  endtime = GetCurrentTimestamp();
  if (intset_test_stats) {
    pg_fprintf(stderr, "added %lu values in %d ms\n", spec.num_values, Math.trunc(Number(BigInt.asIntN(32, BigInt.asIntN(64, endtime - starttime))) / 1000));
  }
  // Print stats on the amount of memory used.
  //
  // We print the usage reported by intset_memory_usage(), as well as the
  // stats from the memory context.  They should be in the same ballpark,
  // but it's hard to automate testing that, so if you're making changes to
  // the implementation, just observe that manually.
  if (intset_test_stats) {
    let mem_usage: bigint = 0n;
    // Also print memory usage as reported by intset_memory_usage().  It
    // should be in the same ballpark as the usage reported by
    // MemoryContextStats().
    mem_usage = intset_memory_usage(intset);
    pg_fprintf(stderr, "intset_memory_usage() reported %lu (%0.2f bytes / integer)\n", mem_usage, Number(mem_usage) / Number(spec.num_values));
    MemoryContextStats(intset_ctx);
  }
  // Check that intset_get_num_entries works
  n = intset_num_entries(intset);
  if (n !== spec.num_values) {
    throw elog(21, $c, 228, 'test_pattern')("intset_num_entries returned %lu, expected %lu", n, spec.num_values);
  }
  // Test random-access probes with intset_is_member()
  starttime = GetCurrentTimestamp();
  for (n = 0n; n < 100000n; n++) {
    let b: boolean = false;
    let expected: boolean = false;
    let x: bigint = 0n;
    // Pick next value to probe at random.  We limit the probes to the
    // last integer that we added to the set, plus an arbitrary constant
    // (1000).  There's no point in probing the whole 0 - 2^64 range, if
    // only a small part of the integer space is used.  We would very
    // rarely hit values that are actually in the set.
    x = pg_prng_uint64_range(pg_global_prng_state, 0n, BigInt.asUintN(64, last_int + 1000n));
    // Do we expect this value to be present in the set?
    if (x >= last_int) {
      expected = false;
    } else {
      const idx: bigint = x % spec.spacing;
      if (idx >= BigInt.asUintN(64, BigInt(patternlen))) {
        expected = false;
      } else if (spec.pattern_str.$i8(Number(idx)) === 49 /* '1' */) {
        expected = true;
      } else {
        expected = false;
      }
    }
    // Is it present according to intset_is_member() ?
    b = intset_is_member(intset, x);
    if (b !== expected) {
      throw elog(21, $c, 269, 'test_pattern')("mismatch at %lu: %d vs %d", x, b, expected);
    }
  }
  endtime = GetCurrentTimestamp();
  if (intset_test_stats) {
    pg_fprintf(stderr, "probed %lu values in %d ms\n", n, Math.trunc(Number(BigInt.asIntN(32, BigInt.asIntN(64, endtime - starttime))) / 1000));
  }
  // Test iterator
  starttime = GetCurrentTimestamp();
  intset_begin_iterate(intset);
  n = 0n;
  last_int = 0n;
  while (n < spec.num_values) {
    for (let i: number = 0; BigInt.asUintN(64, BigInt(i)) < pattern_num_values && n < spec.num_values; i++) {
      const expected: bigint = BigInt.asUintN(64, last_int + pattern_values[i]);
      const x = [0n];
      if (!intset_iterate_next(intset, x)) {
        break;
      }
      if (x[0] !== expected) {
        throw elog(21, $c, 295, 'test_pattern')("iterate returned wrong value; got %lu, expected %lu", x[0], expected);
      }
      n++;
    }
    last_int = BigInt.asUintN(64, last_int + spec.spacing);
  }
  endtime = GetCurrentTimestamp();
  if (intset_test_stats) {
    pg_fprintf(stderr, "iterated %lu values in %d ms\n", n, Math.trunc(Number(BigInt.asIntN(32, BigInt.asIntN(64, endtime - starttime))) / 1000));
  }
  if (n < spec.num_values) {
    throw elog(21, $c, 306, 'test_pattern')("iterator stopped short after %lu entries, expected %lu", n, spec.num_values);
  }
  if (n > spec.num_values) {
    throw elog(21, $c, 308, 'test_pattern')("iterator returned %lu entries, %lu was expected", n, spec.num_values);
  }
  MemoryContextDelete(intset_ctx);
}

/** Test with a set containing a single integer. */
export function test_single_value(value: bigint): void {
  let intset: IntegerSet = null;
  const x = [0n];
  let num_entries: bigint = 0n;
  let found: boolean = false;
  elog(18, $c, 324, 'test_single_value')?.("testing intset with single value %lu", value);
  // Create the set.
  intset = intset_create();
  intset_add_member(intset, value);
  // Test intset_get_num_entries()
  num_entries = intset_num_entries(intset);
  if (num_entries !== 1n) {
    throw elog(21, $c, 333, 'test_single_value')("intset_num_entries returned %lu, expected 1", num_entries);
  }
  // Test intset_is_member() at various special values, like 0 and maximum
  // possible 64-bit integer, as well as the value itself.
  if (intset_is_member(intset, 0n) !== (value === 0n)) {
    throw elog(21, $c, 340, 'test_single_value')("intset_is_member failed for 0");
  }
  if (intset_is_member(intset, 1n) !== (value === 1n)) {
    throw elog(21, $c, 342, 'test_single_value')("intset_is_member failed for 1");
  }
  if (intset_is_member(intset, 18446744073709551615n) !== (value === 18446744073709551615n)) {
    throw elog(21, $c, 344, 'test_single_value')("intset_is_member failed for PG_UINT64_MAX");
  }
  if (intset_is_member(intset, value) !== true) {
    throw elog(21, $c, 346, 'test_single_value')("intset_is_member failed for the tested value");
  }
  // Test iterator
  intset_begin_iterate(intset);
  found = intset_iterate_next(intset, x);
  if (!found || x[0] !== value) {
    throw elog(21, $c, 354, 'test_single_value')("intset_iterate_next failed for %lu", x[0]);
  }
  found = intset_iterate_next(intset, x);
  if (found) {
    throw elog(21, $c, 358, 'test_single_value')("intset_iterate_next failed %lu", x[0]);
  }
}

/**
 * Test with an integer set that contains:
 *
 * - a given single 'value', and
 * - all integers between 'filler_min' and 'filler_max'.
 *
 * This exercises different codepaths than testing just with a single value,
 * because the implementation buffers newly-added values.  If we add just a
 * single value to the set, we won't test the internal B-tree code at all,
 * just the code that deals with the buffer.
 */
export function test_single_value_and_filler(value: bigint, filler_min: bigint, filler_max: bigint): void {
  let intset: IntegerSet = null;
  const x = [0n];
  let found: boolean = false;
  let iter_expected: Arr<bigint> = null;
  let n: bigint = 0n;
  let num_entries: bigint = 0n;
  let mem_usage: bigint = 0n;
  elog(18, $c, 383, 'test_single_value_and_filler')?.("testing intset with value %lu, and all between %lu and %lu", value, filler_min, filler_max);
  intset = intset_create();
  iter_expected = numbers(BigUint64Array, Number(BigInt.asUintN(64, BigInt.asUintN(64, filler_max - filler_min) + 1n)));
  if (value < filler_min) {
    intset_add_member(intset, value);
    iter_expected[Number(n++)] = value;
  }
  for (x[0] = filler_min; x[0] < filler_max; x[0]++) {
    intset_add_member(intset, x[0]);
    iter_expected[Number(n++)] = x[0];
  }
  if (value >= filler_max) {
    intset_add_member(intset, value);
    iter_expected[Number(n++)] = value;
  }
  // Test intset_get_num_entries()
  num_entries = intset_num_entries(intset);
  if (num_entries !== n) {
    throw elog(21, $c, 410, 'test_single_value_and_filler')("intset_num_entries returned %lu, expected %lu", num_entries, n);
  }
  // Test intset_is_member() at various spots, at and around the values that
  // we expect to be set, as well as 0 and the maximum possible value.
  check_with_filler(intset, 0n, value, filler_min, filler_max);
  check_with_filler(intset, 1n, value, filler_min, filler_max);
  check_with_filler(intset, BigInt.asUintN(64, filler_min - 1n), value, filler_min, filler_max);
  check_with_filler(intset, filler_min, value, filler_min, filler_max);
  check_with_filler(intset, BigInt.asUintN(64, filler_min + 1n), value, filler_min, filler_max);
  check_with_filler(intset, BigInt.asUintN(64, value - 1n), value, filler_min, filler_max);
  check_with_filler(intset, value, value, filler_min, filler_max);
  check_with_filler(intset, BigInt.asUintN(64, value + 1n), value, filler_min, filler_max);
  check_with_filler(intset, BigInt.asUintN(64, filler_max - 1n), value, filler_min, filler_max);
  check_with_filler(intset, filler_max, value, filler_min, filler_max);
  check_with_filler(intset, BigInt.asUintN(64, filler_max + 1n), value, filler_min, filler_max);
  check_with_filler(intset, 18446744073709551614n, value, filler_min, filler_max);
  check_with_filler(intset, 18446744073709551615n, value, filler_min, filler_max);
  intset_begin_iterate(intset);
  for (let i: bigint = 0n; i < n; i++) {
    found = intset_iterate_next(intset, x);
    if (!found || x[0] !== iter_expected[Number(i)]) {
      throw elog(21, $c, 448, 'test_single_value_and_filler')("intset_iterate_next failed for %lu", x[0]);
    }
  }
  found = intset_iterate_next(intset, x);
  if (found) {
    throw elog(21, $c, 452, 'test_single_value_and_filler')("intset_iterate_next failed %lu", x[0]);
  }
  mem_usage = intset_memory_usage(intset);
  if (mem_usage < 5000n || mem_usage > 500000000n) {
    throw elog(21, $c, 456, 'test_single_value_and_filler')("intset_memory_usage() reported suspicious value: %lu", mem_usage);
  }
}

/**
 * Helper function for test_single_value_and_filler.
 *
 * Calls intset_is_member() for value 'x', and checks that the result is what
 * we expect.
 */
export function check_with_filler(intset: IntegerSet, x: bigint, value: bigint, filler_min: bigint, filler_max: bigint): void {
  let expected: boolean = false;
  let actual: boolean = false;
  expected = x === value || filler_min <= x && x < filler_max;
  actual = intset_is_member(intset, x);
  if (actual !== expected) {
    throw elog(21, $c, 477, 'check_with_filler')("intset_is_member failed for %lu", x);
  }
}

/** Test empty set */
export function test_empty(): void {
  let intset: IntegerSet = null;
  const x = [0n];
  elog(18, $c, 489, 'test_empty')?.("testing intset with empty set");
  intset = intset_create();
  // Test intset_is_member()
  if (intset_is_member(intset, 0n) !== false) {
    throw elog(21, $c, 495, 'test_empty')("intset_is_member on empty set returned true");
  }
  if (intset_is_member(intset, 1n) !== false) {
    throw elog(21, $c, 497, 'test_empty')("intset_is_member on empty set returned true");
  }
  if (intset_is_member(intset, 18446744073709551615n) !== false) {
    throw elog(21, $c, 499, 'test_empty')("intset_is_member on empty set returned true");
  }
  // Test iterator
  intset_begin_iterate(intset);
  if (intset_iterate_next(intset, x)) {
    throw elog(21, $c, 504, 'test_empty')("intset_iterate_next on empty set returned a value (%lu)", x[0]);
  }
}

/**
 * Test with integers that are more than 2^60 apart.
 *
 * The Simple-8b encoding used by the set implementation can only encode
 * values up to 2^60.  That makes large differences like this interesting
 * to test.
 */
export function test_huge_distances(): void {
  let intset: IntegerSet = null;
  let num_values: number = 0;
  let val: bigint = 0n;
  let found: boolean = false;
  const x = [0n];
  elog(18, $c, 524, 'test_huge_distances')?.("testing intset with distances > 2^60 between values");
  val = 0n;
  const values = numbers(BigUint64Array, 1000);
  values[num_values++] = val;
  // Test differences on both sides of the 2^60 boundary.
  val = BigInt.asUintN(64, val + 1152921504606846975n); // 2^60 - 1
  values[num_values++] = val;
  val = BigInt.asUintN(64, val + 1152921504606846975n); // 2^60 - 1
  values[num_values++] = val;
  val = BigInt.asUintN(64, val + 1152921504606846976n); // 2^60
  values[num_values++] = val;
  val = BigInt.asUintN(64, val + 1152921504606846976n); // 2^60
  values[num_values++] = val;
  val = BigInt.asUintN(64, val + 1152921504606846976n); // 2^60
  values[num_values++] = val;
  val = BigInt.asUintN(64, val + 1152921504606846977n); // 2^60 + 1
  values[num_values++] = val;
  val = BigInt.asUintN(64, val + 1152921504606846977n); // 2^60 + 1
  values[num_values++] = val;
  val = BigInt.asUintN(64, val + 1152921504606846977n); // 2^60 + 1
  values[num_values++] = val;
  val = BigInt.asUintN(64, val + 1152921504606846978n); // 2^60 + 2
  values[num_values++] = val;
  val = BigInt.asUintN(64, val + 1152921504606846978n); // 2^60 + 2
  values[num_values++] = val;
  val = BigInt.asUintN(64, val + 1152921504606846976n); // 2^60
  values[num_values++] = val;
  // We're now very close to 2^64, so can't add large values anymore.  But
  // add more smaller values to the end, to make sure that all the above
  // values get flushed and packed into the tree structure.
  while (num_values < 1000) {
    val = BigInt.asUintN(64, val + BigInt(pg_prng_uint32(pg_global_prng_state)));
    values[num_values++] = val;
  }
  // Create an IntegerSet using these values
  intset = intset_create();
  for (let i: number = 0; i < num_values; i++) {
    intset_add_member(intset, values[i]);
  }
  // Test intset_is_member() around each of these values
  for (let i: number = 0; i < num_values; i++) {
    const y: bigint = values[i];
    let expected: boolean = false;
    let result: boolean = false;
    if (y > 0n) {
      expected = values[i - 1] === BigInt.asUintN(64, y - 1n);
      result = intset_is_member(intset, BigInt.asUintN(64, y - 1n));
      if (result !== expected) {
        throw elog(21, $c, 593, 'test_huge_distances')("intset_is_member failed for %lu", BigInt.asUintN(64, y - 1n));
      }
    }
    result = intset_is_member(intset, y);
    if (result !== true) {
      throw elog(21, $c, 598, 'test_huge_distances')("intset_is_member failed for %lu", y);
    }
    expected = i !== num_values - 1 ? values[i + 1] === BigInt.asUintN(64, y + 1n) : false;
    result = intset_is_member(intset, BigInt.asUintN(64, y + 1n));
    if (result !== expected) {
      throw elog(21, $c, 603, 'test_huge_distances')("intset_is_member failed for %lu", BigInt.asUintN(64, y + 1n));
    }
  }
  // Test iterator
  intset_begin_iterate(intset);
  for (let i: number = 0; i < num_values; i++) {
    found = intset_iterate_next(intset, x);
    if (!found || x[0] !== values[i]) {
      throw elog(21, $c, 614, 'test_huge_distances')("intset_iterate_next failed for %lu", x[0]);
    }
  }
  found = intset_iterate_next(intset, x);
  if (found) {
    throw elog(21, $c, 618, 'test_huge_distances')("intset_iterate_next failed %lu", x[0]);
  }
}
