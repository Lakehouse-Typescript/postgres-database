// test_binaryheap.c
//   Test correctness of binary heap implementation.
//
// Copyright (c) 2025-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_binaryheap/test_binaryheap.c
import { binaryheap_add, binaryheap_add_unordered, binaryheap_allocate, binaryheap_build, binaryheap_first, binaryheap_remove_first, binaryheap_remove_node, binaryheap_replace_first, binaryheap_reset } from '../../common/binaryheap.ts';
import { pg_global_prng_state, pg_prng_uint64_range } from '../../common/pg_prng.ts';
import { pg_cmp_s32 } from '../../include/common/int.inline.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { Arr, Datum, charArray, numbers, struct } from '../../runtime/c.ts';
import { DatumGetInt32, Int32GetDatum } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { binaryheap } from '../../include/lib/binaryheap.ts';

/** For error reports. */
const $c = 'test_binaryheap.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

/** Test binaryheap_comparator for max-heap of integers. */
export function int_cmp(a: Datum, b: Datum, arg: any): number {
  return pg_cmp_s32(DatumGetInt32(a), DatumGetInt32(b));
}

/** Loops through all nodes and returns the maximum value. */
export function get_max_from_heap(heap: binaryheap): number {
  let max: number = -1;
  for (let i: number = 0; i < heap.bh_size; i++) {
    max = max > DatumGetInt32(heap.bh_nodes[i]) ? max : DatumGetInt32(heap.bh_nodes[i]);
  }
  return max;
}

/** Generate a random permutation of the integers 0..size-1. */
export function get_permutation(size: number): Arr<number> {
  const permutation: Arr<number> = numbers(Int32Array, size);
  permutation[0] = 0;
  // This is the "inside-out" variant of the Fisher-Yates shuffle algorithm.
  // Notionally, we append each new value to the array and then swap it with
  // a randomly-chosen array element (possibly including itself, else we
  // fail to generate permutations with the last integer last).  The swap
  // step can be optimized by combining it with the insertion.
  for (let i: number = 1; i < size; i++) {
    const j: number = Number(BigInt.asIntN(32, pg_prng_uint64_range(pg_global_prng_state, 0n, BigInt.asUintN(64, BigInt(i)))));
    if (j < i) {
      // avoid fetching undefined data if j=i
      permutation[i] = permutation[j];
    }
    permutation[j] = i;
  }
  return permutation;
}

/**
 * Ensure that the heap property holds for the given heap, i.e., each parent is
 * greater than or equal to its children.
 */
export function verify_heap_property(heap: binaryheap): void {
  for (let i: number = 0; i < heap.bh_size; i++) {
    const left: number = 2 * i + 1;
    const right: number = 2 * i + 2;
    const parent_val: number = DatumGetInt32(heap.bh_nodes[i]);
    if (left < heap.bh_size && parent_val < DatumGetInt32(heap.bh_nodes[left])) {
      throw elog(21, $c, 90, 'verify_heap_property')("parent node less than left child");
    }
    if (right < heap.bh_size && parent_val < DatumGetInt32(heap.bh_nodes[right])) {
      throw elog(21, $c, 94, 'verify_heap_property')("parent node less than right child");
    }
  }
}

/** Check correctness of basic operations. */
export function test_basic(size: number): void {
  const heap: binaryheap = binaryheap_allocate(size, int_cmp, null);
  const permutation: Arr<number> = get_permutation(size);
  if (heap.bh_size !== 0) {
    throw elog(21, $c, 108, 'test_basic')("new heap not empty");
  }
  if (heap.bh_size !== 0) {
    throw elog(21, $c, 110, 'test_basic')("wrong size for new heap");
  }
  for (let i: number = 0; i < size; i++) {
    binaryheap_add(heap, Int32GetDatum(permutation[i]));
    verify_heap_property(heap);
  }
  if (heap.bh_size === 0) {
    throw elog(21, $c, 119, 'test_basic')("heap empty after adding values");
  }
  if (heap.bh_size !== size) {
    throw elog(21, $c, 121, 'test_basic')("wrong size for heap after adding values");
  }
  if (DatumGetInt32(binaryheap_first(heap)) !== get_max_from_heap(heap)) {
    throw elog(21, $c, 124, 'test_basic')("incorrect root node after adding values");
  }
  for (let i: number = 0; i < size; i++) {
    const expected: number = get_max_from_heap(heap);
    const actual: number = DatumGetInt32(binaryheap_remove_first(heap));
    if (actual !== expected) {
      throw elog(21, $c, 132, 'test_basic')("incorrect root node after removing root");
    }
    verify_heap_property(heap);
  }
  if (heap.bh_size !== 0) {
    throw elog(21, $c, 137, 'test_basic')("heap not empty after removing all nodes");
  }
}

/** Test building heap after unordered additions. */
export function test_build(size: number): void {
  const heap: binaryheap = binaryheap_allocate(size, int_cmp, null);
  const permutation: Arr<number> = get_permutation(size);
  for (let i: number = 0; i < size; i++) {
    binaryheap_add_unordered(heap, Int32GetDatum(permutation[i]));
  }
  if (heap.bh_size !== size) {
    throw elog(21, $c, 153, 'test_build')("wrong size for heap after unordered additions");
  }
  binaryheap_build(heap);
  verify_heap_property(heap);
}

/** Test removing nodes. */
export function test_remove_node(size: number): void {
  const heap: binaryheap = binaryheap_allocate(size, int_cmp, null);
  const permutation: Arr<number> = get_permutation(size);
  const remove_count: number = Number(BigInt.asIntN(32, pg_prng_uint64_range(pg_global_prng_state, 0n, BigInt.asUintN(64, BigInt(size - 1)))));
  for (let i: number = 0; i < size; i++) {
    binaryheap_add(heap, Int32GetDatum(permutation[i]));
  }
  for (let i: number = 0; i < remove_count; i++) {
    const idx: number = Number(BigInt.asIntN(32, pg_prng_uint64_range(pg_global_prng_state, 0n, BigInt.asUintN(64, BigInt(heap.bh_size - 1)))));
    binaryheap_remove_node(heap, idx);
    verify_heap_property(heap);
  }
  if (heap.bh_size !== size - remove_count) {
    throw elog(21, $c, 183, 'test_remove_node')("wrong size after removing nodes");
  }
}

/** Test replacing the root node. */
export function test_replace_first(size: number): void {
  const heap: binaryheap = binaryheap_allocate(size, int_cmp, null);
  for (let i: number = 0; i < size; i++) {
    binaryheap_add(heap, Int32GetDatum(i));
  }
  // Replace root with a value smaller than everything in the heap.
  binaryheap_replace_first(heap, Int32GetDatum(-1));
  verify_heap_property(heap);
  // Replace root with a value in the middle of the heap.
  binaryheap_replace_first(heap, Int32GetDatum(Math.trunc(size / 2)));
  verify_heap_property(heap);
  // Replace root with a larger value than everything in the heap.
  binaryheap_replace_first(heap, Int32GetDatum(size + 1));
  verify_heap_property(heap);
}

/** Test duplicate values. */
export function test_duplicates(size: number): void {
  const heap: binaryheap = binaryheap_allocate(size, int_cmp, null);
  const dup: number = Number(BigInt.asIntN(32, pg_prng_uint64_range(pg_global_prng_state, 0n, BigInt.asUintN(64, BigInt(size - 1)))));
  for (let i: number = 0; i < size; i++) {
    binaryheap_add(heap, Int32GetDatum(dup));
  }
  for (let i: number = 0; i < size; i++) {
    if (DatumGetInt32(binaryheap_remove_first(heap)) !== dup) {
      throw elog(21, $c, 231, 'test_duplicates')("unexpected value in heap with duplicates");
    }
  }
}

/** Test resetting. */
export function test_reset(size: number): void {
  const heap: binaryheap = binaryheap_allocate(size, int_cmp, null);
  for (let i: number = 0; i < size; i++) {
    binaryheap_add(heap, Int32GetDatum(i));
  }
  binaryheap_reset(heap);
  if (heap.bh_size !== 0) {
    throw elog(21, $c, 249, 'test_reset')("heap not empty after resetting");
  }
}

/** SQL-callable entry point to perform all tests. */
let pg_finfo_test_binaryheap$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_binaryheap(): Pg_finfo_record {
  return pg_finfo_test_binaryheap$my_finfo;
}

let test_binaryheap$test_sizes: Arr<number> = new Int32Array([1, 2, 3, 10, 100, 1000]);

export function test_binaryheap(fcinfo: FunctionCallInfoBaseData): Datum {
  for (let i: number = 0; i < 6; i++) {
    const size: number = test_binaryheap$test_sizes[i];
    test_basic(size);
    test_build(size);
    test_remove_node(size);
    test_replace_first(size);
    test_duplicates(size);
    test_reset(size);
  }
  return 0;
}
