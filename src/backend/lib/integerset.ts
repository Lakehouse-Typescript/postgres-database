// integerset.c
//   Data structure to hold a large set of 64-bit integers efficiently
//
// IntegerSet provides an in-memory data structure to hold a set of
// arbitrary 64-bit integers.  Internally, the values are stored in a
// B-tree, with a special packed representation at the leaf level using
// the Simple-8b algorithm, which can pack clusters of nearby values
// very tightly.
//
// Memory consumption depends on the number of values stored, but also
// on how far the values are from each other.  In the best case, with
// long runs of consecutive integers, memory consumption can be as low as
// 0.1 bytes per integer.  In the worst case, if integers are more than
// 2^32 apart, it uses about 8 bytes per integer.  In typical use, the
// consumption per integer is somewhere between those extremes, depending
// on the range of integers stored, and how "clustered" they are.
//
//
// Interface
//
// intset_create      - Create a new, empty set
// intset_add_member    - Add an integer to the set
// intset_is_member    - Test if an integer is in the set
// intset_begin_iterate  - Begin iterating through all integers in set
// intset_iterate_next    - Return next set member, if any
//
// intset_create() creates the set in the current memory context.  Subsequent
// operations that add to the data structure will continue to allocate from
// that same context, even if it's not current anymore.
//
// Note that there is no function to free an integer set.  If you need to do
// that, create a dedicated memory context to hold it, and destroy the memory
// context instead.
//
//
// Limitations
//
// - Values must be added in order.  (Random insertions would require
//   splitting nodes, which hasn't been implemented.)
//
// - Values cannot be added while iteration is in progress.
//
// - No support for removing values.
//
// None of these limitations are fundamental to the data structure, so they
// could be lifted if needed, by writing some new code.  But the current
// users of this facility don't need them.
//
//
// References
//
// Simple-8b encoding is based on:
//
// Vo Ngoc Anh, Alistair Moffat, Index compression using 64-bit words,
//   Software - Practice & Experience, v.40 n.2, p.131-147, February 2010
//   (https://doi.org/10.1002/spe.948)
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/lib/integerset.c
import { CurrentMemoryContext } from '../utils/mmgr/mcxt.ts';
import { Arr, Layout, Struct, allocArray, copyNumbers, elemAt, fillAs, firstOf, newArray, numbers, samePtr, setArr, shl64, structArray, subArr, zeroArr } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { GetMemoryChunkSpace } from '../../runtime/memory.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';

export const MAX_BUFFERED_VALUES = 482;
export const MAX_VALUES_PER_LEAF_ITEM = 241;
export const MAX_LEAF_ITEMS = 64;
export const MAX_TREE_LEVELS = 11;
export const MAX_INTERNAL_ITEMS = 64;
export const EMPTY_CODEWORD = 1152921504606846975n;

/** Common structure of both leaf and internal nodes. */
export class intset_node extends Struct {
  /** tree level of this node */
  level: number = 0;
  /** number of items in this node */
  num_items: number = 0;
  $copy(s: any): void { this.level = s.level; this.num_items = s.num_items; }
  $clear(): void { this.level = 0; this.num_items = 0; }
  static at(p: intset_node, i: number): intset_node { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["level", 0, "u16", 0], ["num_items", 2, "u16", 0]];
}

/** Internal node */
export class intset_internal_node extends Struct {
  /** >= 1 on internal nodes */
  level: number = 0;
  num_items: number = 0;
  values: Arr<bigint> = numbers(BigUint64Array, 64);
  downlinks: Arr<intset_node> = newArray(64, null);
  $copy(s: any): void { this.level = s.level; this.num_items = s.num_items; setArr(this.values, s.values, 64); setArr(this.downlinks, s.downlinks, 64); }
  $clear(): void { this.level = 0; this.num_items = 0; zeroArr(this.values, "u64", 64, null); zeroArr(this.downlinks, "ptr", 64, null); }
  static at(p: intset_internal_node, i: number): intset_internal_node { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1032;
  static $layout: Layout = [["level", 0, "u16", 0], ["num_items", 2, "u16", 0], ["values", 8, "u64[]", 64], ["downlinks", 520, "ptr[]", 64]];
}

/** Leaf node */
export class leaf_item extends Struct {
  /** first integer in this item */
  first: bigint = 0n;
  /** simple8b encoded differences from 'first' */
  codeword: bigint = 0n;
  $copy(s: any): void { this.first = s.first; this.codeword = s.codeword; }
  $clear(): void { this.first = 0n; this.codeword = 0n; }
  static at(p: leaf_item, i: number): leaf_item { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["first", 0, "u64", 0], ["codeword", 8, "u64", 0]];
}

export class intset_leaf_node extends Struct {
  /** 0 on leafs */
  level: number = 0;
  num_items: number = 0;
  /** right sibling, if any */
  next: intset_leaf_node = null;
  items: leaf_item[] = allocArray(leaf_item, 64);
  $copy(s: any): void { this.level = s.level; this.num_items = s.num_items; this.next = s.next; setArr(this.items, s.items, 64); }
  $clear(): void { this.level = 0; this.num_items = 0; this.next = null; zeroArr(this.items, "obj", 64, null); }
  static at(p: intset_leaf_node, i: number): intset_leaf_node { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1040;
  static $layout: Layout = [["level", 0, "u16", 0], ["num_items", 2, "u16", 0], ["next", 8, "ptr", 0], ["items", 16, "obj[]", 64, () => leaf_item]];
}

/**
 * IntegerSet is the top-level object representing the set.
 *
 * The integers are stored in an in-memory B-tree structure, plus an array
 * for newly-added integers.  IntegerSet also tracks information about memory
 * usage, as well as the current position when iterating the set with
 * intset_begin_iterate / intset_iterate_next.
 */
export class IntegerSet extends Struct {
  context: MemoryContextData = null;
  mem_used: bigint = 0n;
  /** total # of values in the set */
  num_entries: bigint = 0n;
  /** highest value stored in this set */
  highest_value: bigint = 0n;
  /** height of the tree */
  num_levels: number = 0;
  /** root node */
  root: intset_node = null;
  rightmost_nodes: Arr<intset_node> = newArray(11, null);
  /** leftmost leaf node */
  leftmost_leaf: intset_leaf_node = null;
  buffered_values: Arr<bigint> = numbers(BigUint64Array, 482);
  num_buffered_values: number = 0;
  /** is iteration in progress? */
  iter_active: boolean = false;
  iter_values: Arr<bigint> = null;
  /** number of elements in 'iter_values' */
  iter_num_values: number = 0;
  /** next index into 'iter_values' */
  iter_valueno: number = 0;
  /** current leaf node */
  iter_node: intset_leaf_node = null;
  /** next item in 'iter_node' to decode */
  iter_itemno: number = 0;
  iter_values_buf: Arr<bigint> = numbers(BigUint64Array, 241);
  $copy(s: any): void { this.context = s.context; this.mem_used = s.mem_used; this.num_entries = s.num_entries; this.highest_value = s.highest_value; this.num_levels = s.num_levels; this.root = s.root; setArr(this.rightmost_nodes, s.rightmost_nodes, 11); this.leftmost_leaf = s.leftmost_leaf; setArr(this.buffered_values, s.buffered_values, 482); this.num_buffered_values = s.num_buffered_values; this.iter_active = s.iter_active; this.iter_values = s.iter_values; this.iter_num_values = s.iter_num_values; this.iter_valueno = s.iter_valueno; this.iter_node = s.iter_node; this.iter_itemno = s.iter_itemno; setArr(this.iter_values_buf, s.iter_values_buf, 241); }
  $clear(): void { this.context = null; this.mem_used = 0n; this.num_entries = 0n; this.highest_value = 0n; this.num_levels = 0; this.root = null; zeroArr(this.rightmost_nodes, "ptr", 11, null); this.leftmost_leaf = null; zeroArr(this.buffered_values, "u64", 482, null); this.num_buffered_values = 0; this.iter_active = false; this.iter_values = null; this.iter_num_values = 0; this.iter_valueno = 0; this.iter_node = null; this.iter_itemno = 0; zeroArr(this.iter_values_buf, "u64", 241, null); }
  static at(p: IntegerSet, i: number): IntegerSet { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 5968;
  static $layout: Layout = [["context", 0, "ptr", 0], ["mem_used", 8, "u64", 0], ["num_entries", 16, "u64", 0], ["highest_value", 24, "u64", 0], ["num_levels", 32, "i32", 0], ["root", 40, "ptr", 0], ["rightmost_nodes", 48, "ptr[]", 11], ["leftmost_leaf", 136, "ptr", 0], ["buffered_values", 144, "u64[]", 482], ["num_buffered_values", 4000, "i32", 0], ["iter_active", 4004, "bool", 0], ["iter_values", 4008, "ptr", 0], ["iter_num_values", 4016, "i32", 0], ["iter_valueno", 4020, "i32", 0], ["iter_node", 4024, "ptr", 0], ["iter_itemno", 4032, "i32", 0], ["iter_values_buf", 4040, "u64[]", 241]];
}

/**
 * Simple-8b encoding.
 *
 * The simple-8b algorithm packs between 1 and 240 integers into 64-bit words,
 * called "codewords".  The number of integers packed into a single codeword
 * depends on the integers being packed; small integers are encoded using
 * fewer bits than large integers.  A single codeword can store a single
 * 60-bit integer, or two 30-bit integers, for example.
 *
 * Since we're storing a unique, sorted, set of integers, we actually encode
 * the *differences* between consecutive integers.  That way, clusters of
 * integers that are close to each other are packed efficiently, regardless
 * of their absolute values.
 *
 * In Simple-8b, each codeword consists of a 4-bit selector, which indicates
 * how many integers are encoded in the codeword, and the encoded integers are
 * packed into the remaining 60 bits.  The selector allows for 16 different
 * ways of using the remaining 60 bits, called "modes".  The number of integers
 * packed into a single codeword in each mode is listed in the simple8b_modes
 * table below.  For example, consider the following codeword:
 *
 *      20-bit integer       20-bit integer       20-bit integer
 * 1101 00000000000000010010 01111010000100100000 00000000000000010100
 * ^
 * selector
 *
 * The selector 1101 is 13 in decimal.  From the modes table below, we see
 * that it means that the codeword encodes three 20-bit integers.  In decimal,
 * those integers are 18, 500000 and 20.  Because we encode deltas rather than
 * absolute values, the actual values that they represent are 18, 500018 and
 * 500038.
 *
 * Modes 0 and 1 are a bit special; they encode a run of 240 or 120 zeroes
 * (which means 240 or 120 consecutive integers, since we're encoding the
 * deltas between integers), without using the rest of the codeword bits
 * for anything.
 *
 * Simple-8b cannot encode integers larger than 60 bits.  Values larger than
 * that are always stored in the 'first' field of a leaf item, never in the
 * packed codeword.  If there is a sequence of integers that are more than
 * 2^60 apart, the codeword will go unused on those items.  To represent that,
 * we use a magic EMPTY_CODEWORD codeword value.
 */
export class simple8b_mode extends Struct {
  bits_per_int: number = 0;
  num_ints: number = 0;
  $copy(s: any): void { this.bits_per_int = s.bits_per_int; this.num_ints = s.num_ints; }
  $clear(): void { this.bits_per_int = 0; this.num_ints = 0; }
  static at(p: simple8b_mode, i: number): simple8b_mode { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 2;
  static $layout: Layout = [["bits_per_int", 0, "u8", 0], ["num_ints", 1, "u8", 0]];
}

/** For error reports. */
const $c = 'integerset.c';

// Maximum number of integers that can be encoded in a single Simple-8b
// codeword. (Defined here before anything else, so that we can size arrays
// using this.)

// Parameters for shape of the in-memory B-tree.
//
// These set the size of each internal and leaf node.  They don't necessarily
// need to be the same, because the tree is just an in-memory structure.
// With the default 64, each node is about 1 kb.
//
// If you change these, you must recalculate MAX_TREE_LEVELS, too!

// Maximum height of the tree.
//
// MAX_TREE_ITEMS is calculated from the "fan-out" of the B-tree.  The
// theoretical maximum number of items that we can store in a set is 2^64,
// so MAX_TREE_LEVELS should be set so that:
//
//   MAX_LEAF_ITEMS * MAX_INTERNAL_ITEMS ^ (MAX_TREE_LEVELS - 1) >= 2^64.
//
// In practice, we'll need far fewer levels, because you will run out of
// memory long before reaching that number, but let's be conservative.

// Node structures, for the in-memory B-tree.
//
// An internal node holds a number of downlink pointers to leaf nodes, or
// to internal nodes on a lower level.  For each downlink, the key value
// corresponding to the lower level node is stored in a sorted array.  The
// stored key values are low keys.  In other words, if the downlink has value
// X, then all items stored on that child are >= X.
//
// Each leaf node holds a number of "items", with a varying number of
// integers packed into each item.  Each item consists of two 64-bit words:
// The first word holds the first integer stored in the item, in plain format.
// The second word contains between 0 and 240 more integers, packed using
// Simple-8b encoding.  By storing the first integer in plain, unpacked,
// format, we can use binary search to quickly find an item that holds (or
// would hold) a particular integer.  And by storing the rest in packed form,
// we still get pretty good memory density, if there are clusters of integers
// with similar values.
//
// Each leaf node also has a pointer to the next leaf node, so that the leaf
// nodes can be easily walked from beginning to end when iterating.

// Common structure of both leaf and internal nodes.

// tree level of this node

// number of items in this node

// Internal node

// common header, must match intset_node

// >= 1 on internal nodes

// 'values' is an array of key values, and 'downlinks' are pointers to
// lower-level nodes, corresponding to the key values.

// Leaf node

// first integer in this item

// simple8b encoded differences from 'first'

// common header, must match intset_node

// 0 on leafs

// right sibling, if any

// We buffer insertions in a simple array, before packing and inserting them
// into the B-tree.  MAX_BUFFERED_VALUES sets the size of the buffer.  The
// encoder assumes that it is large enough that we can always fill a leaf
// item with buffered new items.  In other words, MAX_BUFFERED_VALUES must be
// larger than MAX_VALUES_PER_LEAF_ITEM.  For efficiency, make it much larger.

// IntegerSet is the top-level object representing the set.
//
// The integers are stored in an in-memory B-tree structure, plus an array
// for newly-added integers.  IntegerSet also tracks information about memory
// usage, as well as the current position when iterating the set with
// intset_begin_iterate / intset_iterate_next.

// 'context' is the memory context holding this integer set and all its
// tree nodes.
//
// 'mem_used' tracks the amount of memory used.  We don't do anything with
// it in integerset.c itself, but the callers can ask for it with
// intset_memory_usage().

// total # of values in the set

// highest value stored in this set

// B-tree to hold the packed values.
//
// 'rightmost_nodes' hold pointers to the rightmost node on each level.
// rightmost_parent[0] is rightmost leaf, rightmost_parent[1] is its
// parent, and so forth, all the way up to the root. These are needed when
// adding new values. (Currently, we require that new values are added at
// the end.)

// height of the tree

// root node

// leftmost leaf node

// Holding area for new items that haven't been inserted to the tree yet.

// Iterator support.
//
// 'iter_values' is an array of integers ready to be returned to the
// caller; 'iter_num_values' is the length of that array, and
// 'iter_valueno' is the next index.  'iter_node' and 'iter_itemno' point
// to the leaf node, and item within the leaf node, to get the next batch
// of values from.
//
// Normally, 'iter_values' points to 'iter_values_buf', which holds items
// decoded from a leaf item.  But after we have scanned the whole B-tree,
// we iterate through all the unbuffered values, too, by pointing
// iter_values to 'buffered_values'.

// is iteration in progress?

// number of elements in 'iter_values'

// next index into 'iter_values'

// current leaf node

// next item in 'iter_node' to decode

// Prototypes for internal functions.

/**
 * Create a new, initially empty, integer set.
 *
 * The integer set is created in the current memory context.
 * We will do all subsequent allocations in the same context, too, regardless
 * of which memory context is current when new integers are added to the set.
 */
export function intset_create(): IntegerSet {
  let intset: IntegerSet = null;
  intset = new IntegerSet();
  intset.context = CurrentMemoryContext;
  intset.mem_used = BigInt(GetMemoryChunkSpace(intset));
  intset.num_entries = 0n;
  intset.highest_value = 0n;
  intset.num_levels = 0;
  intset.root = null;
  fillAs(intset.rightmost_nodes, "ptr", 0, 88);
  intset.leftmost_leaf = null;
  intset.num_buffered_values = 0;
  intset.iter_active = false;
  intset.iter_node = null;
  intset.iter_itemno = 0;
  intset.iter_valueno = 0;
  intset.iter_num_values = 0;
  intset.iter_values = null;
  return intset;
}

/** Allocate a new node. */
export function intset_new_internal_node(intset: IntegerSet): intset_internal_node {
  let n: intset_internal_node = null;
  n = new intset_internal_node();
  intset.mem_used = BigInt.asUintN(64, intset.mem_used + BigInt(GetMemoryChunkSpace(n)));
  n.level = 0; // caller must set
  n.num_items = 0;
  return n;
}

export function intset_new_leaf_node(intset: IntegerSet): intset_leaf_node {
  let n: intset_leaf_node = null;
  n = new intset_leaf_node();
  intset.mem_used = BigInt.asUintN(64, intset.mem_used + BigInt(GetMemoryChunkSpace(n)));
  n.level = 0;
  n.num_items = 0;
  n.next = null;
  return n;
}

/** Return the number of entries in the integer set. */
export function intset_num_entries(intset: IntegerSet): bigint {
  return intset.num_entries;
}

/** Return the amount of memory used by the integer set. */
export function intset_memory_usage(intset: IntegerSet): bigint {
  return intset.mem_used;
}

/**
 * Add a value to the set.
 *
 * Values must be added in order.
 */
export function intset_add_member(intset: IntegerSet, x: bigint): void {
  if (intset.iter_active) {
    throw elog(21, $c, 372, 'intset_add_member')("cannot add new values to integer set while iteration is in progress");
  }
  if (x <= intset.highest_value && intset.num_entries > 0n) {
    throw elog(21, $c, 375, 'intset_add_member')("cannot add value to integer set out of order");
  }
  if (intset.num_buffered_values >= MAX_BUFFERED_VALUES) {
    // Time to flush our buffer
    intset_flush_buffered_values(intset);
  }
  // Add it to the buffer of newly-added values
  intset.buffered_values[intset.num_buffered_values] = x;
  intset.num_buffered_values++;
  intset.num_entries++;
  intset.highest_value = x;
}

/** Take a batch of buffered values, and pack them into the B-tree. */
export function intset_flush_buffered_values(intset: IntegerSet): void {
  const values: Arr<bigint> = intset.buffered_values;
  const num_values: bigint = BigInt.asUintN(64, BigInt(intset.num_buffered_values));
  let num_packed: number = 0;
  let leaf: intset_leaf_node = null;
  leaf = intset.rightmost_nodes[0] as any as intset_leaf_node;
  // If the tree is completely empty, create the first leaf page, which is
  // also the root.
  if (leaf === null) {
    // This is the very first item in the set.
    //
    // Allocate root node. It's also a leaf.
    leaf = intset_new_leaf_node(intset);
    intset.root = leaf as any as intset_node;
    intset.leftmost_leaf = leaf;
    intset.rightmost_nodes[0] = leaf as any as intset_node;
    intset.num_levels = 1;
  }
  // If there are less than MAX_VALUES_PER_LEAF_ITEM values in the buffer,
  // stop.  In most cases, we cannot encode that many values in a single
  // value, but this way, the encoder doesn't have to worry about running
  // out of input.
  while (BigInt.asUintN(64, num_values - BigInt.asUintN(64, BigInt(num_packed))) >= 241n) {
    const num_encoded = [0];
    const item = new leaf_item();
    // Construct the next leaf item, packing as many buffered values as
    // possible.
    item.first = values[num_packed];
    item.codeword = simple8b_encode(subArr(values, num_packed + 1), num_encoded, item.first);
    // Add the item to the node, allocating a new node if the old one is
    // full.
    if (leaf.num_items >= MAX_LEAF_ITEMS) {
      // Allocate new leaf and link it to the tree
      const old_leaf: intset_leaf_node = leaf;
      leaf = intset_new_leaf_node(intset);
      old_leaf.next = leaf;
      intset.rightmost_nodes[0] = leaf as any as intset_node;
      intset_update_upper(intset, 1, leaf as any as intset_node, item.first);
    }
    leaf.items[leaf.num_items++].$set(item);
    num_packed += 1 + num_encoded[0];
  }
  // Move any remaining buffered values to the beginning of the array.
  if (num_packed < intset.num_buffered_values) {
    copyNumbers(intset.buffered_values, 0, intset.buffered_values, num_packed, "u64", (intset.num_buffered_values - num_packed) * 8);
  }
  intset.num_buffered_values -= num_packed;
}

/**
 * Insert a downlink into parent node, after creating a new node.
 *
 * Recurses if the parent node is full, too.
 */
export function intset_update_upper(intset: IntegerSet, level: number, child: intset_node, child_key: bigint): void {
  let parent: intset_internal_node = null;
  // Create a new root node, if necessary.
  if (level >= intset.num_levels) {
    const oldroot: intset_node = intset.root;
    let downlink_key: bigint = 0n;
    // MAX_TREE_LEVELS should be more than enough, this shouldn't happen
    if (intset.num_levels === MAX_TREE_LEVELS) {
      throw elog(21, $c, 497, 'intset_update_upper')("could not expand integer set, maximum number of levels reached");
    }
    intset.num_levels++;
    // Get the first value on the old root page, to be used as the
    // downlink.
    if (intset.root.level === 0) {
      downlink_key = (oldroot as any as intset_leaf_node).items[0].first;
    } else {
      downlink_key = (oldroot as any as intset_internal_node).values[0];
    }
    parent = intset_new_internal_node(intset);
    parent.level = level & 0xffff;
    parent.values[0] = downlink_key;
    parent.downlinks[0] = oldroot;
    parent.num_items = 1;
    intset.root = parent as any as intset_node;
    intset.rightmost_nodes[level] = parent as any as intset_node;
  }
  // Place the downlink on the parent page.
  parent = intset.rightmost_nodes[level] as any as intset_internal_node;
  if (parent.num_items < MAX_INTERNAL_ITEMS) {
    parent.values[parent.num_items] = child_key;
    parent.downlinks[parent.num_items] = child;
    parent.num_items = parent.num_items + 1;
  } else {
    // Doesn't fit.  Allocate new parent, with the downlink as the first
    // item on it, and recursively insert the downlink to the new parent
    // to the grandparent.
    parent = intset_new_internal_node(intset);
    parent.level = level & 0xffff;
    parent.values[0] = child_key;
    parent.downlinks[0] = child;
    parent.num_items = 1;
    intset.rightmost_nodes[level] = parent as any as intset_node;
    intset_update_upper(intset, level + 1, parent as any as intset_node, child_key);
  }
}

/** Does the set contain the given value? */
export function intset_is_member(intset: IntegerSet, x: bigint): boolean {
  let node: intset_node = null;
  let leaf: intset_leaf_node = null;
  let level: number = 0;
  let itemno: number = 0;
  let item: leaf_item = null;
  // The value might be in the buffer of newly-added values.
  if (intset.num_buffered_values > 0 && x >= intset.buffered_values[0]) {
    itemno = intset_binsrch_uint64(x, intset.buffered_values, intset.num_buffered_values, false);
    if (itemno >= intset.num_buffered_values) {
      return false;
    } else {
      return intset.buffered_values[itemno] === x;
    }
  }
  // Start from the root, and walk down the B-tree to find the right leaf
  // node.
  if (intset.root === null) {
    return false;
  }
  node = intset.root;
  for (level = intset.num_levels - 1; level > 0; level--) {
    const n: intset_internal_node = node as any as intset_internal_node;
    itemno = intset_binsrch_uint64(x, n.values, n.num_items, true);
    if (itemno === 0) {
      return false;
    }
    node = n.downlinks[itemno - 1];
  }
  leaf = node as any as intset_leaf_node;
  // Binary search to find the right item on the leaf page
  itemno = intset_binsrch_leaf(x, firstOf(leaf.items), leaf.num_items, true);
  if (itemno === 0) {
    return false;
  }
  item = leaf.items[itemno - 1];
  // Is this a match to the first value on the item?
  if (item.first === x) {
    return true;
  }
  // Is it in the packed codeword?
  if (simple8b_contains(item.codeword, x, item.first)) {
    return true;
  }
  return false;
}

/**
 * Begin in-order scan through all the values.
 *
 * While the iteration is in-progress, you cannot add new values to the set.
 */
export function intset_begin_iterate(intset: IntegerSet): void {
  // Note that we allow an iteration to be abandoned midway
  intset.iter_active = true;
  intset.iter_node = intset.leftmost_leaf;
  intset.iter_itemno = 0;
  intset.iter_valueno = 0;
  intset.iter_num_values = 0;
  intset.iter_values = intset.iter_values_buf;
}

/**
 * Returns the next integer, when iterating.
 *
 * intset_begin_iterate() must be called first.  intset_iterate_next() returns
 * the next value in the set.  Returns true, if there was another value, and
 * stores the value in *next.  Otherwise, returns false.
 */
export function intset_iterate_next(intset: IntegerSet, next: Arr<bigint>): boolean {
  for (;;) {
    // Return next iter_values[] entry if any
    if (intset.iter_valueno < intset.iter_num_values) {
      next[0] = intset.iter_values[intset.iter_valueno++];
      return true;
    }
    // Decode next item in current leaf node, if any
    if (intset.iter_node !== null && intset.iter_itemno < intset.iter_node.num_items) {
      let item: leaf_item = null;
      let num_decoded: number = 0;
      item = intset.iter_node.items[intset.iter_itemno++];
      intset.iter_values_buf[0] = item.first;
      num_decoded = simple8b_decode(item.codeword, subArr(intset.iter_values_buf, 1), item.first);
      intset.iter_num_values = num_decoded + 1;
      intset.iter_valueno = 0;
      continue;
    }
    // No more items on this leaf, step to next node
    if (intset.iter_node) {
      intset.iter_node = intset.iter_node.next;
      intset.iter_itemno = 0;
      continue;
    }
    // We have reached the end of the B-tree.  But we might still have
    // some integers in the buffer of newly-added values.
    if (samePtr(intset.iter_values, intset.iter_values_buf)) {
      intset.iter_values = intset.buffered_values;
      intset.iter_num_values = intset.num_buffered_values;
      intset.iter_valueno = 0;
      continue;
    }
    break;
  }
  // No more results.
  intset.iter_active = false;
  next[0] = 0n; // prevent uninitialized-variable warnings
  return false;
}

/**
 * intset_binsrch_uint64() -- search a sorted array of uint64s
 *
 * Returns the first position with key equal or less than the given key.
 * The returned position would be the "insert" location for the given key,
 * that is, the position where the new key should be inserted to.
 *
 * 'nextkey' affects the behavior on equal keys.  If true, and there is an
 * equal key in the array, this returns the position immediately after the
 * equal key.  If false, this returns the position of the equal key itself.
 */
export function intset_binsrch_uint64(item: bigint, arr: Arr<bigint>, arr_elems: number, nextkey: boolean): number {
  let low: number = 0;
  let high: number = 0;
  let mid: number = 0;
  low = 0;
  high = arr_elems;
  while (high > low) {
    mid = low + Math.trunc((high - low) / 2);
    if (nextkey) {
      if (item >= arr[mid]) {
        low = mid + 1;
      } else {
        high = mid;
      }
    } else {
      if (item > arr[mid]) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
  }
  return low;
}

/** same, but for an array of leaf items */
export function intset_binsrch_leaf(item: bigint, arr: leaf_item, arr_elems: number, nextkey: boolean): number {
  let low: number = 0;
  let high: number = 0;
  let mid: number = 0;
  low = 0;
  high = arr_elems;
  while (high > low) {
    mid = low + Math.trunc((high - low) / 2);
    if (nextkey) {
      if (item >= leaf_item.at(arr, mid).first) {
        low = mid + 1;
      } else {
        high = mid;
      }
    } else {
      if (item > leaf_item.at(arr, mid).first) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
  }
  return low;
}

// Simple-8b encoding.
//
// The simple-8b algorithm packs between 1 and 240 integers into 64-bit words,
// called "codewords".  The number of integers packed into a single codeword
// depends on the integers being packed; small integers are encoded using
// fewer bits than large integers.  A single codeword can store a single
// 60-bit integer, or two 30-bit integers, for example.
//
// Since we're storing a unique, sorted, set of integers, we actually encode
// the *differences* between consecutive integers.  That way, clusters of
// integers that are close to each other are packed efficiently, regardless
// of their absolute values.
//
// In Simple-8b, each codeword consists of a 4-bit selector, which indicates
// how many integers are encoded in the codeword, and the encoded integers are
// packed into the remaining 60 bits.  The selector allows for 16 different
// ways of using the remaining 60 bits, called "modes".  The number of integers
// packed into a single codeword in each mode is listed in the simple8b_modes
// table below.  For example, consider the following codeword:
//
//      20-bit integer       20-bit integer       20-bit integer
// 1101 00000000000000010010 01111010000100100000 00000000000000010100
// ^
// selector
//
// The selector 1101 is 13 in decimal.  From the modes table below, we see
// that it means that the codeword encodes three 20-bit integers.  In decimal,
// those integers are 18, 500000 and 20.  Because we encode deltas rather than
// absolute values, the actual values that they represent are 18, 500018 and
// 500038.
//
// Modes 0 and 1 are a bit special; they encode a run of 240 or 120 zeroes
// (which means 240 or 120 consecutive integers, since we're encoding the
// deltas between integers), without using the rest of the codeword bits
// for anything.
//
// Simple-8b cannot encode integers larger than 60 bits.  Values larger than
// that are always stored in the 'first' field of a leaf item, never in the
// packed codeword.  If there is a sequence of integers that are more than
// 2^60 apart, the codeword will go unused on those items.  To represent that,
// we use a magic EMPTY_CODEWORD codeword value.
export const simple8b_modes: simple8b_mode[] = structArray(simple8b_mode, 17, [{ bits_per_int: 0, num_ints: 240 }, { bits_per_int: 0, num_ints: 120 }, { bits_per_int: 1, num_ints: 60 }, { bits_per_int: 2, num_ints: 30 }, { bits_per_int: 3, num_ints: 20 }, { bits_per_int: 4, num_ints: 15 }, { bits_per_int: 5, num_ints: 12 }, { bits_per_int: 6, num_ints: 10 }, { bits_per_int: 7, num_ints: 8 }, { bits_per_int: 8, num_ints: 7 }, { bits_per_int: 10, num_ints: 6 }, { bits_per_int: 12, num_ints: 5 }, { bits_per_int: 15, num_ints: 4 }, { bits_per_int: 20, num_ints: 3 }, { bits_per_int: 30, num_ints: 2 }, { bits_per_int: 60, num_ints: 1 }, { bits_per_int: 0, num_ints: 0 }]);

// mode  0: 240 zeroes

// mode  1: 120 zeroes

// mode  2: sixty 1-bit integers

// mode  3: thirty 2-bit integers

// mode  4: twenty 3-bit integers

// mode  5: fifteen 4-bit integers

// mode  6: twelve 5-bit integers

// mode  7: ten 6-bit integers

// mode  8: eight 7-bit integers (four bits
// are wasted)

// mode  9: seven 8-bit integers (four bits
// are wasted)

// mode 10: six 10-bit integers

// mode 11: five 12-bit integers

// mode 12: four 15-bit integers

// mode 13: three 20-bit integers

// mode 14: two 30-bit integers

// mode 15: one 60-bit integer

// sentinel value

// EMPTY_CODEWORD is a special value, used to indicate "no values".
// It is used if the next value is too large to be encoded with Simple-8b.
//
// This value looks like a mode-0 codeword, but we can distinguish it
// because a regular mode-0 codeword would have zeroes in the unused bits.

/**
 * Encode a number of integers into a Simple-8b codeword.
 *
 * (What we actually encode are deltas between successive integers.
 * "base" is the value before ints[0].)
 *
 * The input array must contain at least SIMPLE8B_MAX_VALUES_PER_CODEWORD
 * elements, ensuring that we can produce a full codeword.
 *
 * Returns the encoded codeword, and sets *num_encoded to the number of
 * input integers that were encoded.  That can be zero, if the first delta
 * is too large to be encoded.
 */
export function simple8b_encode(ints: Arr<bigint>, num_encoded: Arr<number>, base: bigint): bigint {
  let selector: number = 0;
  let nints: number = 0;
  let bits: number = 0;
  let diff: bigint = 0n;
  let last_val: bigint = 0n;
  let codeword: bigint = 0n;
  let i: number = 0;
  // Select the "mode" to use for this codeword.
  //
  // In each iteration, check if the next value can be represented in the
  // current mode we're considering.  If it's too large, then step up the
  // mode to a wider one, and repeat.  If it fits, move on to the next
  // integer.  Repeat until the codeword is full, given the current mode.
  //
  // Note that we don't have any way to represent unused slots in the
  // codeword, so we require each codeword to be "full".  It is always
  // possible to produce a full codeword unless the very first delta is too
  // large to be encoded.  For example, if the first delta is small but the
  // second is too large to be encoded, we'll end up using the last "mode",
  // which has nints == 1.
  selector = 0;
  nints = simple8b_modes[0].num_ints;
  bits = simple8b_modes[0].bits_per_int;
  diff = BigInt.asUintN(64, BigInt.asUintN(64, ints[0] - base) - 1n);
  last_val = ints[0];
  i = 0; // number of deltas we have accepted
  for (;;) {
    if (diff >= BigInt(shl64(1, bits))) {
      // too large, step up to next mode
      selector++;
      nints = simple8b_modes[selector].num_ints;
      bits = simple8b_modes[selector].bits_per_int;
      // we might already have accepted enough deltas for this mode
      if (i >= nints) {
        break;
      }
    } else {
      // accept this delta; then done if codeword is full
      i++;
      if (i >= nints) {
        break;
      }
      // examine next delta
      diff = BigInt.asUintN(64, BigInt.asUintN(64, ints[i] - last_val) - 1n);
      last_val = ints[i];
    }
  }
  if (nints === 0) {
    // The first delta is too large to be encoded with Simple-8b.
    //
    // If there is at least one not-too-large integer in the input, we
    // will encode it using mode 15 (or a more compact mode).  Hence, we
    // can only get here if the *first* delta is >= 2^60.
    num_encoded[0] = 0;
    return EMPTY_CODEWORD;
  }
  // Encode the integers using the selected mode.  Note that we shift them
  // into the codeword in reverse order, so that they will come out in the
  // correct order in the decoder.
  codeword = 0n;
  if (bits > 0) {
    for (i = nints - 1; i > 0; i--) {
      diff = BigInt.asUintN(64, BigInt.asUintN(64, ints[i] - ints[i - 1]) - 1n);
      codeword = codeword | diff;
      codeword = BigInt.asUintN(64, codeword << BigInt(bits & 63));
    }
    diff = BigInt.asUintN(64, BigInt.asUintN(64, ints[0] - base) - 1n);
    codeword = codeword | diff;
  }
  // add selector to the codeword, and return
  codeword = codeword | BigInt.asUintN(64, BigInt.asUintN(64, BigInt(selector)) << 60n);
  num_encoded[0] = nints;
  return codeword;
}

/**
 * Decode a codeword into an array of integers.
 * Returns the number of integers decoded.
 */
export function simple8b_decode(codeword: bigint, decoded: Arr<bigint>, base: bigint): number {
  const selector: number = Number(BigInt.asIntN(32, codeword >> 60n));
  const nints: number = simple8b_modes[selector].num_ints;
  const bits: number = simple8b_modes[selector].bits_per_int;
  const mask: bigint = (1n << BigInt(bits)) - 1n;
  let curr_value: bigint = 0n;
  if (codeword === EMPTY_CODEWORD) {
    return 0;
  }
  curr_value = base;
  for (let i: number = 0; i < nints; i++) {
    const diff: bigint = codeword & mask;
    curr_value = BigInt.asUintN(64, curr_value + BigInt.asUintN(64, 1n + diff));
    decoded[i] = curr_value;
    codeword = codeword >> BigInt(bits & 63);
  }
  return nints;
}

/**
 * This is very similar to simple8b_decode(), but instead of decoding all
 * the values to an array, it just checks if the given "key" is part of
 * the codeword.
 */
export function simple8b_contains(codeword: bigint, key: bigint, base: bigint): boolean {
  const selector: number = Number(BigInt.asIntN(32, codeword >> 60n));
  const nints: number = simple8b_modes[selector].num_ints;
  const bits: number = simple8b_modes[selector].bits_per_int;
  if (codeword === EMPTY_CODEWORD) {
    return false;
  }
  if (bits === 0) {
    // Special handling for 0-bit cases.
    return BigInt.asUintN(64, key - base) <= BigInt.asUintN(64, BigInt(nints));
  } else {
    const mask: bigint = (1n << BigInt(bits)) - 1n;
    let curr_value: bigint = 0n;
    curr_value = base;
    for (let i: number = 0; i < nints; i++) {
      const diff: bigint = codeword & mask;
      curr_value = BigInt.asUintN(64, curr_value + BigInt.asUintN(64, 1n + diff));
      if (curr_value >= key) {
        if (curr_value === key) {
          return true;
        } else {
          return false;
        }
      }
      codeword = codeword >> BigInt(bits & 63);
    }
  }
  return false;
}
