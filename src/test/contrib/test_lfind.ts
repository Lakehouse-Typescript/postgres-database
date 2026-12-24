// test_lfind.c
//   Test correctness of optimized linear search functions.
//
// Copyright (c) 2022-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_lfind/test_lfind.c
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { pg_lfind32, pg_lfind8, pg_lfind8_le } from '../../include/port/pg_lfind.inline.ts';
import { Arr, Datum, Ptr, charArray, memset, newBytes, padArray, struct } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';

export const TEST_ARRAY_SIZE = 135;

/** For error reports. */
const $c = 'test_lfind.c';

/**
 * Convenience macros for testing both vector and scalar operations. The 2x
 * factor is to make sure iteration works
 */
let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

/** workhorse for test_lfind8 */
export function test_lfind8_internal(key: number): void {
  const len_no_tail: number = 16;
  const len_with_tail: number = 19;
  const charbuf = newBytes(19);
  memset(charbuf, 0xff, len_with_tail);
  // search tail to test one-byte-at-a-time path
  charbuf.$m.u8[charbuf.$o + (len_with_tail - 1)] = key;
  if (key > 0x0 && pg_lfind8(key - 1 & 0xff, charbuf, len_with_tail >>> 0)) {
    throw elog(21, $c, 40, 'test_lfind8_internal')("pg_lfind8() found nonexistent element '0x%x'", key - 1);
  }
  if (key < 0xff && !pg_lfind8(key, charbuf, len_with_tail >>> 0)) {
    throw elog(21, $c, 42, 'test_lfind8_internal')("pg_lfind8() did not find existing element '0x%x'", key);
  }
  if (key < 0xfe && pg_lfind8(key + 1 & 0xff, charbuf, len_with_tail >>> 0)) {
    throw elog(21, $c, 44, 'test_lfind8_internal')("pg_lfind8() found nonexistent element '0x%x'", key + 1);
  }
  memset(charbuf, 0xff, len_with_tail);
  // search with vector operations
  charbuf.$m.u8[charbuf.$o + (len_no_tail - 1)] = key;
  if (key > 0x0 && pg_lfind8(key - 1 & 0xff, charbuf, len_no_tail >>> 0)) {
    throw elog(21, $c, 50, 'test_lfind8_internal')("pg_lfind8() found nonexistent element '0x%x'", key - 1);
  }
  if (key < 0xff && !pg_lfind8(key, charbuf, len_no_tail >>> 0)) {
    throw elog(21, $c, 52, 'test_lfind8_internal')("pg_lfind8() did not find existing element '0x%x'", key);
  }
  if (key < 0xfe && pg_lfind8(key + 1 & 0xff, charbuf, len_no_tail >>> 0)) {
    throw elog(21, $c, 54, 'test_lfind8_internal')("pg_lfind8() found nonexistent element '0x%x'", key + 1);
  }
}

let pg_finfo_test_lfind8$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_lfind8(): Pg_finfo_record {
  return pg_finfo_test_lfind8$my_finfo;
}

export function test_lfind8(fcinfo: FunctionCallInfoBaseData): Datum {
  test_lfind8_internal(0);
  test_lfind8_internal(1);
  test_lfind8_internal(0x7f);
  test_lfind8_internal(0x80);
  test_lfind8_internal(0x81);
  test_lfind8_internal(0xfd);
  test_lfind8_internal(0xfe);
  test_lfind8_internal(0xff);
  return 0;
}

/** workhorse for test_lfind8_le */
export function test_lfind8_le_internal(key: number): void {
  const len_no_tail: number = 16;
  const len_with_tail: number = 19;
  const charbuf = newBytes(19);
  memset(charbuf, 0xff, len_with_tail);
  // search tail to test one-byte-at-a-time path
  charbuf.$m.u8[charbuf.$o + (len_with_tail - 1)] = key;
  if (key > 0x0 && pg_lfind8_le(key - 1 & 0xff, charbuf, len_with_tail >>> 0)) {
    throw elog(21, $c, 85, 'test_lfind8_le_internal')("pg_lfind8_le() found nonexistent element <= '0x%x'", key - 1);
  }
  if (key < 0xff && !pg_lfind8_le(key, charbuf, len_with_tail >>> 0)) {
    throw elog(21, $c, 87, 'test_lfind8_le_internal')("pg_lfind8_le() did not find existing element <= '0x%x'", key);
  }
  if (key < 0xfe && !pg_lfind8_le(key + 1 & 0xff, charbuf, len_with_tail >>> 0)) {
    throw elog(21, $c, 89, 'test_lfind8_le_internal')("pg_lfind8_le() did not find existing element <= '0x%x'", key + 1);
  }
  memset(charbuf, 0xff, len_with_tail);
  // search with vector operations
  charbuf.$m.u8[charbuf.$o + (len_no_tail - 1)] = key;
  if (key > 0x0 && pg_lfind8_le(key - 1 & 0xff, charbuf, len_no_tail >>> 0)) {
    throw elog(21, $c, 95, 'test_lfind8_le_internal')("pg_lfind8_le() found nonexistent element <= '0x%x'", key - 1);
  }
  if (key < 0xff && !pg_lfind8_le(key, charbuf, len_no_tail >>> 0)) {
    throw elog(21, $c, 97, 'test_lfind8_le_internal')("pg_lfind8_le() did not find existing element <= '0x%x'", key);
  }
  if (key < 0xfe && !pg_lfind8_le(key + 1 & 0xff, charbuf, len_no_tail >>> 0)) {
    throw elog(21, $c, 99, 'test_lfind8_le_internal')("pg_lfind8_le() did not find existing element <= '0x%x'", key + 1);
  }
}

let pg_finfo_test_lfind8_le$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_lfind8_le(): Pg_finfo_record {
  return pg_finfo_test_lfind8_le$my_finfo;
}

export function test_lfind8_le(fcinfo: FunctionCallInfoBaseData): Datum {
  test_lfind8_le_internal(0);
  test_lfind8_le_internal(1);
  test_lfind8_le_internal(0x7f);
  test_lfind8_le_internal(0x80);
  test_lfind8_le_internal(0x81);
  test_lfind8_le_internal(0xfd);
  test_lfind8_le_internal(0xfe);
  test_lfind8_le_internal(0xff);
  return 0;
}

let pg_finfo_test_lfind32$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_lfind32(): Pg_finfo_record {
  return pg_finfo_test_lfind32$my_finfo;
}

export function test_lfind32(fcinfo: FunctionCallInfoBaseData): Datum {
  const test_array = padArray(new Uint32Array(135), [0]);
  test_array[8] = 1;
  test_array[64] = 2;
  test_array[TEST_ARRAY_SIZE - 1] = 3;
  if (pg_lfind32(1, test_array, 4)) {
    throw elog(21, $c, 130, 'test_lfind32')("pg_lfind32() found nonexistent element");
  }
  if (!pg_lfind32(1, test_array, TEST_ARRAY_SIZE)) {
    throw elog(21, $c, 132, 'test_lfind32')("pg_lfind32() did not find existing element");
  }
  if (pg_lfind32(2, test_array, 32)) {
    throw elog(21, $c, 135, 'test_lfind32')("pg_lfind32() found nonexistent element");
  }
  if (!pg_lfind32(2, test_array, TEST_ARRAY_SIZE)) {
    throw elog(21, $c, 137, 'test_lfind32')("pg_lfind32() did not find existing element");
  }
  if (pg_lfind32(3, test_array, 96)) {
    throw elog(21, $c, 140, 'test_lfind32')("pg_lfind32() found nonexistent element");
  }
  if (!pg_lfind32(3, test_array, TEST_ARRAY_SIZE)) {
    throw elog(21, $c, 142, 'test_lfind32')("pg_lfind32() did not find existing element");
  }
  if (pg_lfind32(4, test_array, TEST_ARRAY_SIZE)) {
    throw elog(21, $c, 145, 'test_lfind32')("pg_lfind32() found nonexistent element");
  }
  return 0;
}
