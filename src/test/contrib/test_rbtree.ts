// test_rbtree.c
//   Test correctness of red-black tree operations.
//
// Copyright (c) 2009-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_rbtree/test_rbtree.c
import { rbt_begin_iterate, rbt_create, rbt_delete, rbt_find, rbt_find_great, rbt_find_less, rbt_insert, rbt_iterate, rbt_leftmost } from '../../backend/lib/rbtree.ts';
import { pg_global_prng_state, pg_prng_uint64_range } from '../../common/pg_prng.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { LeftRightWalk, RBTNode, RBTreeIterator, RightLeftWalk } from '../../include/lib/rbtree.ts';
import { MaxAllocSize } from '../../include/utils/memutils.ts';
import { Arr, Datum, Layout, allocOf, bare, charArray, elemAt, newArray, numbers, sizeof, struct, typed } from '../../runtime/c.ts';
import { DatumGetInt32 } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import type { RBTree } from '../../backend/lib/rbtree.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';

/** Our test trees store an integer key, and nothing else. */
export class IntRBTreeNode extends bare(RBTNode) {
  key: number = 0;
  constructor() { super(); this.color = 0; this.left = null; this.right = null; this.parent = null; }
  $copy(s: any): void { super.$copy(s); this.key = s.key; }
  $clear(): void { super.$clear(); this.key = 0; }
  static at(p: IntRBTreeNode, i: number): IntRBTreeNode { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["key", 32, "i32", 0]];
}

/** For error reports. */
const $c = 'test_rbtree.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

// Our test trees store an integer key, and nothing else.

/**
 * Node comparator.  We don't worry about overflow in the subtraction,
 * since none of our test keys are negative.
 */
export function irbt_cmp(a: RBTNode, b: RBTNode, arg: any): number {
  const ea: IntRBTreeNode = a as any as IntRBTreeNode;
  const eb: IntRBTreeNode = b as any as IntRBTreeNode;
  return ea.key - eb.key;
}

/**
 * Node combiner.  For testing purposes, just check that library doesn't
 * try to combine unequal keys.
 */
export function irbt_combine(existing: RBTNode, newdata: RBTNode, arg: any): void {
  const eexist: IntRBTreeNode = existing as any as IntRBTreeNode;
  const enew: IntRBTreeNode = newdata as any as IntRBTreeNode;
  if (eexist.key !== enew.key) {
    throw elog(21, $c, 58, 'irbt_combine')("red-black tree combines %d into %d", enew.key, eexist.key);
  }
}

/** Node allocator */
export function irbt_alloc(arg: any): RBTNode {
  return allocOf(IntRBTreeNode, sizeof(IntRBTreeNode)) as any;
}

/** Node freer */
export function irbt_free(node: RBTNode, arg: any): void {
  pfree(node);
}

/** Create a red-black tree using our support functions */
export function create_int_rbtree(): RBTree {
  return rbt_create(sizeof(IntRBTreeNode), irbt_cmp, irbt_combine, irbt_alloc, irbt_free, null);
}

/** Generate a random permutation of the integers 0..size-1 */
export function GetPermutation(size: number): Arr<number> {
  let permutation: Arr<number> = null;
  let i: number = 0;
  permutation = numbers(Int32Array, size);
  permutation[0] = 0;
  // This is the "inside-out" variant of the Fisher-Yates shuffle algorithm.
  // Notionally, we append each new value to the array and then swap it with
  // a randomly-chosen array element (possibly including itself, else we
  // fail to generate permutations with the last integer last).  The swap
  // step can be optimized by combining it with the insertion.
  for (i = 1; i < size; i++) {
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
 * Populate an empty RBTree with "size" integers having the values
 * 0, step, 2*step, 3*step, ..., inserting them in random order
 */
export function rbt_populate(tree: RBTree, size: number, step: number): void {
  const permutation: Arr<number> = GetPermutation(size);
  const isNew = [false];
  let i: number = 0;
  const node = new IntRBTreeNode();
  // Insert values.  We don't expect any collisions.
  for (i = 0; i < size; i++) {
    node.key = step * permutation[i];
    rbt_insert(tree, node, isNew);
    if (!isNew[0]) {
      throw elog(21, $c, 140, 'rbt_populate')("unexpected !isNew result from rbt_insert");
    }
  }
  // Re-insert the first value to make sure collisions work right.  It's
  // probably not useful to test that case over again for all the values.
  if (size > 0) {
    node.key = step * permutation[0];
    rbt_insert(tree, node, isNew);
    if (isNew[0]) {
      throw elog(21, $c, 152, 'rbt_populate')("unexpected isNew result from rbt_insert");
    }
  }
  pfree(typed(permutation, "i32"));
}

/**
 * Check the correctness of left-right traversal.
 * Left-right traversal is correct if all elements are
 * visited in increasing order.
 */
export function testleftright(size: number): void {
  const tree: RBTree = create_int_rbtree();
  let node: IntRBTreeNode = null;
  let lastKey: number = -1;
  let count: number = 0;
  const iter = new RBTreeIterator();
  // check iteration over empty tree
  rbt_begin_iterate(tree, LeftRightWalk, iter);
  if (rbt_iterate(iter) !== null) {
    throw elog(21, $c, 175, 'testleftright')("left-right walk over empty tree produced an element");
  }
  // fill tree with consecutive natural numbers
  rbt_populate(tree, size, 1);
  // iterate over the tree
  rbt_begin_iterate(tree, LeftRightWalk, iter);
  while ((node = rbt_iterate(iter) as any as IntRBTreeNode) !== null) {
    // check that order is increasing
    if (node.key <= lastKey) {
      throw elog(21, $c, 187, 'testleftright')("left-right walk gives elements not in sorted order");
    }
    lastKey = node.key;
    count++;
  }
  if (lastKey !== size - 1) {
    throw elog(21, $c, 193, 'testleftright')("left-right walk did not reach end");
  }
  if (count !== size) {
    throw elog(21, $c, 195, 'testleftright')("left-right walk missed some elements");
  }
}

/**
 * Check the correctness of right-left traversal.
 * Right-left traversal is correct if all elements are
 * visited in decreasing order.
 */
export function testrightleft(size: number): void {
  const tree: RBTree = create_int_rbtree();
  let node: IntRBTreeNode = null;
  let lastKey: number = size;
  let count: number = 0;
  const iter = new RBTreeIterator();
  // check iteration over empty tree
  rbt_begin_iterate(tree, RightLeftWalk, iter);
  if (rbt_iterate(iter) !== null) {
    throw elog(21, $c, 215, 'testrightleft')("right-left walk over empty tree produced an element");
  }
  // fill tree with consecutive natural numbers
  rbt_populate(tree, size, 1);
  // iterate over the tree
  rbt_begin_iterate(tree, RightLeftWalk, iter);
  while ((node = rbt_iterate(iter) as any as IntRBTreeNode) !== null) {
    // check that order is decreasing
    if (node.key >= lastKey) {
      throw elog(21, $c, 227, 'testrightleft')("right-left walk gives elements not in sorted order");
    }
    lastKey = node.key;
    count++;
  }
  if (lastKey !== 0) {
    throw elog(21, $c, 233, 'testrightleft')("right-left walk did not reach end");
  }
  if (count !== size) {
    throw elog(21, $c, 235, 'testrightleft')("right-left walk missed some elements");
  }
}

/**
 * Check the correctness of the rbt_find operation by searching for
 * both elements we inserted and elements we didn't.
 */
export function testfind(size: number): void {
  const tree: RBTree = create_int_rbtree();
  let i: number = 0;
  // Insert even integers from 0 to 2 * (size-1)
  rbt_populate(tree, size, 2);
  // Check that all inserted elements can be found
  for (i = 0; i < size; i++) {
    let resultNode: IntRBTreeNode = null;
    const node = new IntRBTreeNode();
    node.key = 2 * i;
    resultNode = rbt_find(tree, node) as any as IntRBTreeNode;
    if (resultNode === null) {
      throw elog(21, $c, 260, 'testfind')("inserted element was not found");
    }
    if (node.key !== resultNode.key) {
      throw elog(21, $c, 262, 'testfind')("find operation in rbtree gave wrong result");
    }
  }
  // Check that not-inserted elements can not be found, being sure to try
  // values before the first and after the last element.
  for (i = -1; i <= 2 * size; i += 2) {
    let resultNode: IntRBTreeNode = null;
    const node = new IntRBTreeNode();
    node.key = i;
    resultNode = rbt_find(tree, node) as any as IntRBTreeNode;
    if (resultNode !== null) {
      throw elog(21, $c, 277, 'testfind')("not-inserted element was found");
    }
  }
}

/**
 * Check the correctness of the rbt_find_less() and rbt_find_great() functions
 * by searching for an equal key and iterating the lesser keys then the greater
 * keys.
 */
export function testfindltgt(size: number): void {
  const tree: RBTree = create_int_rbtree();
  // Using the size as the random key to search wouldn't allow us to get at
  // least one greater match, so we do size - 1
  const randomKey: number = Number(BigInt.asIntN(32, pg_prng_uint64_range(pg_global_prng_state, 0n, BigInt.asUintN(64, BigInt(size - 1)))));
  let keyDeleted: boolean = false;
  const searchNode = new IntRBTreeNode();
  searchNode.key = randomKey;
  let lteNode: IntRBTreeNode = null;
  let gteNode: IntRBTreeNode = null;
  let node: IntRBTreeNode = null;
  // Insert natural numbers
  rbt_populate(tree, size, 1);
  // Since the search key is included in the naturals of the tree, we're
  // sure to find an equal match
  lteNode = rbt_find_less(tree, searchNode, true) as any as IntRBTreeNode;
  gteNode = rbt_find_great(tree, searchNode, true) as any as IntRBTreeNode;
  if (lteNode === null || lteNode.key !== searchNode.key) {
    throw elog(21, $c, 313, 'testfindltgt')("rbt_find_less() didn't find the equal key");
  }
  if (gteNode === null || gteNode.key !== searchNode.key) {
    throw elog(21, $c, 316, 'testfindltgt')("rbt_find_great() didn't find the equal key");
  }
  if (lteNode !== gteNode) {
    throw elog(21, $c, 319, 'testfindltgt')("rbt_find_less() and rbt_find_great() found different equal keys");
  }
  // Find the rest of the naturals lesser than the search key
  keyDeleted = false;
  for (; searchNode.key > 0; searchNode.key--) {
    // Find the next key.  If the current key is deleted, we can pass
    // equal_match == true and still find the next one.
    node = rbt_find_less(tree, searchNode, keyDeleted) as any as IntRBTreeNode;
    // ensure we find a lesser match
    if (node === null || !(node.key < searchNode.key)) {
      throw elog(21, $c, 334, 'testfindltgt')("rbt_find_less() didn't find a lesser key");
    }
    // randomly delete the found key or leave it
    keyDeleted = pg_prng_uint64_range(pg_global_prng_state, 0n, 1n) === 1n;
    if (keyDeleted) {
      rbt_delete(tree, node);
    }
  }
  // Find the rest of the naturals greater than the search key
  keyDeleted = false;
  for (searchNode.key = randomKey; searchNode.key < size - 1; searchNode.key++) {
    // Find the next key.  If the current key is deleted, we can pass
    // equal_match == true and still find the next one.
    node = rbt_find_great(tree, searchNode, keyDeleted) as any as IntRBTreeNode;
    // ensure we find a greater match
    if (node === null || !(node.key > searchNode.key)) {
      throw elog(21, $c, 355, 'testfindltgt')("rbt_find_great() didn't find a greater key");
    }
    // randomly delete the found key or leave it
    keyDeleted = pg_prng_uint64_range(pg_global_prng_state, 0n, 1n) === 1n;
    if (keyDeleted) {
      rbt_delete(tree, node);
    }
  }
  // Check out of bounds searches find nothing
  searchNode.key = -1;
  node = rbt_find_less(tree, searchNode, true) as any as IntRBTreeNode;
  if (node !== null) {
    throw elog(21, $c, 367, 'testfindltgt')("rbt_find_less() found non-inserted element");
  }
  searchNode.key = 0;
  node = rbt_find_less(tree, searchNode, false) as any as IntRBTreeNode;
  if (node !== null) {
    throw elog(21, $c, 371, 'testfindltgt')("rbt_find_less() found non-inserted element");
  }
  searchNode.key = size;
  node = rbt_find_great(tree, searchNode, true) as any as IntRBTreeNode;
  if (node !== null) {
    throw elog(21, $c, 375, 'testfindltgt')("rbt_find_great() found non-inserted element");
  }
  searchNode.key = size - 1;
  node = rbt_find_great(tree, searchNode, false) as any as IntRBTreeNode;
  if (node !== null) {
    throw elog(21, $c, 379, 'testfindltgt')("rbt_find_great() found non-inserted element");
  }
}

/**
 * Check the correctness of the rbt_leftmost operation.
 * This operation should always return the smallest element of the tree.
 */
export function testleftmost(size: number): void {
  const tree: RBTree = create_int_rbtree();
  let result: IntRBTreeNode = null;
  // Check that empty tree has no leftmost element
  if (rbt_leftmost(tree) !== null) {
    throw elog(21, $c, 394, 'testleftmost')("leftmost node of empty tree is not NULL");
  }
  // fill tree with consecutive natural numbers
  rbt_populate(tree, size, 1);
  // Check that leftmost element is the smallest one
  result = rbt_leftmost(tree) as any as IntRBTreeNode;
  if (result === null || result.key !== 0) {
    throw elog(21, $c, 402, 'testleftmost')("rbt_leftmost gave wrong result");
  }
}

/** Check the correctness of the rbt_delete operation. */
export function testdelete(size: number, delsize: number): void {
  const tree: RBTree = create_int_rbtree();
  let deleteIds: Arr<number> = null;
  let chosen: Arr<boolean> = null;
  let i: number = 0;
  // fill tree with consecutive natural numbers
  rbt_populate(tree, size, 1);
  // Choose unique ids to delete
  deleteIds = numbers(Int32Array, delsize);
  chosen = newArray(size, false);
  for (i = 0; i < delsize; i++) {
    let k: number = Number(BigInt.asIntN(32, pg_prng_uint64_range(pg_global_prng_state, 0n, BigInt.asUintN(64, BigInt(size - 1)))));
    while (chosen[k]) {
      k = (k + 1) % size;
    }
    deleteIds[i] = k;
    chosen[k] = true;
  }
  // Delete elements
  for (i = 0; i < delsize; i++) {
    let node: IntRBTreeNode = null;
    const find = new IntRBTreeNode();
    find.key = deleteIds[i];
    // Locate the node to be deleted
    node = rbt_find(tree, find) as any as IntRBTreeNode;
    if (node === null || node.key !== deleteIds[i]) {
      throw elog(21, $c, 443, 'testdelete')("expected element was not found during deleting");
    }
    // Delete it
    rbt_delete(tree, node);
  }
  // Check that deleted elements are deleted
  for (i = 0; i < size; i++) {
    let result: IntRBTreeNode = null;
    const node = new IntRBTreeNode();
    node.key = i;
    result = rbt_find(tree, node) as any as IntRBTreeNode;
    if (chosen[i]) {
      // Deleted element should be absent
      if (result !== null) {
        throw elog(21, $c, 460, 'testdelete')("deleted element still present in the rbtree");
      }
    } else {
      // Else it should be present
      if (result === null || result.key !== i) {
        throw elog(21, $c, 466, 'testdelete')("delete operation removed wrong rbtree value");
      }
    }
  }
  // Delete remaining elements, so as to exercise reducing tree to empty
  for (i = 0; i < size; i++) {
    let node: IntRBTreeNode = null;
    if (chosen[i]) {
      continue;
    }
    const find = new IntRBTreeNode();
    find.key = i;
    // Locate the node to be deleted
    node = rbt_find(tree, find) as any as IntRBTreeNode;
    if (node === null || node.key !== i) {
      throw elog(21, $c, 482, 'testdelete')("expected element was not found during deleting");
    }
    // Delete it
    rbt_delete(tree, node);
  }
  // Tree should now be empty
  if (rbt_leftmost(tree) !== null) {
    throw elog(21, $c, 489, 'testdelete')("deleting all elements failed");
  }
  pfree(typed(deleteIds, "i32"));
  pfree(typed(chosen, "bool"));
}

/**
 * SQL-callable entry point to perform all tests
 *
 * Argument is the number of entries to put in the trees
 */
let pg_finfo_test_rb_tree$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_rb_tree(): Pg_finfo_record {
  return pg_finfo_test_rb_tree$my_finfo;
}

export function test_rb_tree(fcinfo: FunctionCallInfoBaseData): Datum {
  const size: number = DatumGetInt32(fcinfo.args[0].value);
  if (size <= 0 || size > Math.trunc(MaxAllocSize / 4)) {
    throw elog(21, $c, 508, 'test_rb_tree')("invalid size for test_rb_tree: %d", size);
  }
  testleftright(size);
  testrightleft(size);
  testfind(size);
  testfindltgt(size);
  testleftmost(size);
  testdelete(size, Math.trunc(size / 10) > 1 ? Math.trunc(size / 10) : 1);
  return 0;
}
