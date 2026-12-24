// test_radixtree.c
//   Test module for adaptive radix tree.
//
// Copyright (c) 2024-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_radixtree/test_radixtree.c
import { GetCurrentTimestamp } from '../../backend/utils/adt/timestamp.ts';
import { CurrentMemoryContext, MemoryContextReset } from '../../backend/utils/mmgr/mcxt.ts';
import { pg_prng_seed, pg_prng_uint64 } from '../../common/pg_prng.ts';
import { pg_cmp_u64 } from '../../include/common/int.inline.ts';
import { pg_prng_state } from '../../include/common/pg_prng.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { rt_child_ptr, rt_iter, rt_node, rt_node_16, rt_node_256, rt_node_4, rt_node_48, rt_radix_tree, rt_radix_tree_control, rt_size_class_elem } from '../../include/lib/generated_types.ts';
import { BITS_PER_BITMAPWORD } from '../../include/nodes/bitmapset.ts';
import { BITS_PER_BYTE } from '../../include/pg_config_manual.ts';
import { pg_leftmost_one_pos64, pg_nextpower2_32, pg_rightmost_one_pos32 } from '../../include/port/pg_bitutils.inline.ts';
import { UINT64_MAX } from '../../include/system.ts';
import { SLAB_DEFAULT_BLOCK_SIZE } from '../../include/utils/memutils.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, arrAt, arrDiff, asArr, charArray, copyAs, elemAt, memset, numbers, samePtr, shl64, sizeof, struct, structArray, subArr, typed } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { AllocSetContextCreateInternal, MemoryContextMemAllocated, SlabContextCreate, pfree } from '../../runtime/memory.ts';
import { abort } from '../../runtime/process.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import { pg_fprintf, stderr } from '../../runtime/stdio.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { rt_node_iter } from '../../include/lib/generated_types.ts';
import type { bitmapword } from '../../include/nodes/bitmapset.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';

export const RT_SPAN = 8;
export const RT_NUM_SIZE_CLASSES = 5;
export const RT_NODE_KIND_4 = 0;
export const RT_CLASS_4 = 0;
export const RT_NODE_KIND_16 = 1;
export const RT_NODE_KIND_48 = 2;
export const RT_INVALID_SLOT_IDX = 255;
export const RT_NODE_KIND_256 = 3;
export const RT_FANOUT_4 = 4;
export const RT_FANOUT_16_LO = 16;
export const RT_FANOUT_16_HI = 32;
export const RT_FANOUT_48 = 64;
export const RT_FANOUT_256 = 256;
export const RT_NODE_MAX_SLOTS = 256;
export const RT_CHUNK_MASK = 255;
export const RT_CLASS_16_LO = 1;
export const RT_CLASS_16_HI = 2;
export const RT_CLASS_48 = 3;
export const RT_CLASS_256 = 4;

export type TestValueType = bigint;

/**
 * The node class name and the number of keys big enough to grow nodes
 * into each size class.
 */
export class rt_node_class_test_elem extends Struct {
  class_name: Ptr = null;
  nkeys: number = 0;
  $copy(s: any): void { this.class_name = s.class_name; this.nkeys = s.nkeys; }
  $clear(): void { this.class_name = null; this.nkeys = 0; }
  static at(p: rt_node_class_test_elem, i: number): rt_node_class_test_elem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["class_name", 0, "ptr", 0], ["nkeys", 8, "i32", 0]];
}

/** For error reports. */
const $c = 'test_radixtree.c';

export function rt_value_is_embeddable(value_p: Arr<bigint>): boolean {
  return true;
}

export function rt_childptr_is_value(child: rt_node): boolean {
  return true;
}

export const rt_size_class_info: rt_size_class_elem[] = structArray(rt_size_class_elem, 5, [{ name: $("rt_radix_tree node4"), fanout: RT_FANOUT_4, allocsize: 40 }, { name: $("rt_radix_tree node16_lo"), fanout: RT_FANOUT_16_LO, allocsize: 168 }, { name: $("rt_radix_tree node16_hi"), fanout: RT_FANOUT_16_HI, allocsize: 296 }, { name: $("rt_radix_tree node48"), fanout: RT_FANOUT_48, allocsize: 784 }, { name: $("rt_radix_tree node256"), fanout: RT_FANOUT_256, allocsize: sizeof(rt_node_256) }]);

export function rt_ptr_set_local(tree: rt_radix_tree, node: rt_child_ptr): void {

}

export function rt_node_48_is_chunk_used(node: rt_node_48, chunk: number): boolean {
  return node.slot_idxs$at(chunk) !== RT_INVALID_SLOT_IDX;
}

export function rt_node_48_get_child(node: rt_node_48, chunk: number): Arr<rt_node> {
  return subArr(node.children, node.slot_idxs$at(chunk));
}

export function rt_node_256_is_chunk_used(node: rt_node_256, chunk: number): boolean {
  const idx: number = Math.trunc(chunk / 32);
  const bitnum: number = chunk % 32;
  return (node.isset$at(idx) & (1 << bitnum) >>> 0) >>> 0 !== 0;
}

export function rt_node_256_get_child(node: rt_node_256, chunk: number): Arr<rt_node> {
  return subArr(node.children, chunk);
}

export function rt_key_get_shift(key: bigint): number {
  if (key === 0n) {
    return 0;
  } else {
    return Math.trunc(pg_leftmost_one_pos64(key) / RT_SPAN) * RT_SPAN;
  }
}

export function rt_shift_get_max_val(shift: number): bigint {
  if (shift === rt_key_get_shift(18446744073709551615n)) {
    return 18446744073709551615n;
  } else {
    return (1n << BigInt(shift + RT_SPAN)) - 1n;
  }
}

export function rt_alloc_node(tree: rt_radix_tree, kind: number, size_class: number): rt_child_ptr {
  let node: rt_node = null;
  let allocsize: number = 0;
  allocsize = rt_size_class_info[size_class].allocsize;
  const allocnode = new rt_child_ptr();
  allocnode.alloc = rt_node.allocIn(tree.node_slabs[size_class], allocsize);
  rt_ptr_set_local(tree, allocnode);
  node = allocnode.local;
  switch (kind) {
    case RT_NODE_KIND_4:
      memset(node, 0, 8 /* children */);
      break;
    case RT_NODE_KIND_16:
      memset(node, 0, 40 /* children */);
      break;
    case RT_NODE_KIND_48:
      {
        const n48: rt_node_48 = rt_node_48.of(node);
        memset(n48, 0, 12 /* slot_idxs */);
        memset(n48.slot_idxs, RT_INVALID_SLOT_IDX, 256);
        break;
      }
    case RT_NODE_KIND_256:
      memset(node, 0, 40 /* children */);
      break;
    default:
      abort();
  }
  node.kind = kind;
  node.fanout = rt_size_class_info[size_class].fanout & 0xff;
  tree.ctl.num_nodes[size_class]++;
  return allocnode;
}

export function rt_alloc_leaf(tree: rt_radix_tree, allocsize: number): rt_child_ptr {
  const leaf = new rt_child_ptr();
  leaf.alloc = rt_node.allocIn(tree.leaf_context, allocsize);
  tree.ctl.num_leaves++;
  return leaf;
}

export function rt_copy_common(newnode: rt_child_ptr, oldnode: rt_child_ptr): void {
  newnode.local.count = oldnode.local.count;
}

export function rt_free_node(tree: rt_radix_tree, node: rt_child_ptr): void {
  let i: number = 0;
  for (i = 0; i < RT_NUM_SIZE_CLASSES; i++) {
    if (node.local.fanout === rt_size_class_info[i].fanout) {
      break;
    }
  }
  if (i === RT_NUM_SIZE_CLASSES) {
    i = RT_CLASS_256;
  }
  tree.ctl.num_nodes[i]--;
  pfree(node.alloc);
}

export function rt_free_leaf(tree: rt_radix_tree, leaf: rt_node): void {
  tree.ctl.num_leaves--;
  pfree(leaf);
}

export function rt_node_16_search_eq(node: rt_node_16, chunk: number): Arr<rt_node> {
  const count: number = node.$m.getU8(node.$o + 2 /* base.count */);
  let slot: Arr<rt_node> = null;
  for (let i: number = 0; i < count; i++) {
    if (node.chunks$at(i) === chunk) {
      slot = subArr(node.children, i);
      break;
    }
  }
  return slot as any;
}

export function rt_node_search(node: rt_node, chunk: number): Arr<rt_node> {
  switch (node.kind) {
    case RT_NODE_KIND_4:
      {
        const n4: rt_node_4 = rt_node_4.of(node);
        for (let i: number = 0; i < n4.$m.getU8(n4.$o + 2 /* base.count */); i++) {
          if (n4.chunks$at(i) === chunk) {
            return subArr(n4.children, i);
          }
        }
        return null;
      }
    case RT_NODE_KIND_16:
      return rt_node_16_search_eq(rt_node_16.of(node), chunk);
    case RT_NODE_KIND_48:
      {
        const n48: rt_node_48 = rt_node_48.of(node);
        const slotpos: number = n48.slot_idxs$at(chunk);
        if (slotpos === RT_INVALID_SLOT_IDX) {
          return null;
        }
        return rt_node_48_get_child(n48, chunk);
      }
    case RT_NODE_KIND_256:
      {
        const n256: rt_node_256 = rt_node_256.of(node);
        if (!rt_node_256_is_chunk_used(n256, chunk)) {
          return null;
        }
        return rt_node_256_get_child(n256, chunk);
      }
    default:
      abort();
  }
}

export function rt_find(tree: rt_radix_tree, key: bigint): Arr<bigint> {
  let slot: Arr<rt_node> = null;
  let shift: number = 0;
  if (key > tree.ctl.max_val) {
    return null;
  }
  const node = new rt_child_ptr();
  node.alloc = tree.ctl.root;
  shift = tree.ctl.start_shift;
  while (shift >= 0) {
    rt_ptr_set_local(tree, node);
    slot = rt_node_search(node.local, Number(BigInt.asUintN(8, key >> BigInt(shift & 63) & 255n)));
    if (slot === null) {
      return null;
    }
    node.alloc = slot[0];
    shift -= RT_SPAN;
  }
  if (rt_childptr_is_value(slot[0])) {
    return slot as any;
  } else {
    rt_ptr_set_local(tree, node);
    return arrAt(node.local, "u64");
  }
}

export function rt_node_4_get_insertpos(node: rt_node_4, chunk: number, count: number): number {
  let idx: number = 0;
  for (idx = 0; idx < count; idx++) {
    if (node.chunks$at(idx) >= chunk) {
      break;
    }
  }
  return idx;
}

export function rt_node_16_get_insertpos(node: rt_node_16, chunk: number): number {
  const count: number = node.$m.getU8(node.$o + 2 /* base.count */);
  let index: number = 0;
  if (node.chunks$at(count - 1) < chunk) {
    return count;
  }
  for (index = 0; index < count; index++) {
    if (node.chunks$at(index) > chunk) {
      break;
    }
  }
  return index;
}

export function rt_shift_arrays_for_insert(chunks: Ptr, children: Arr<rt_node>, count: number, insertpos: number): void {
  for (let i: number = count - 1; i >= insertpos; i--) {
    chunks.$m.u8[chunks.$o + (i + 1)] = chunks.$m.u8[chunks.$o + i];
    children[i + 1] = children[i];
  }
}

export function rt_copy_arrays_for_insert(dst_chunks: Ptr, dst_children: Arr<rt_node>, src_chunks: Ptr, src_children: Arr<rt_node>, count: number, insertpos: number): void {
  for (let i: number = 0; i < count; i++) {
    const sourceidx: number = i;
    const destidx: number = i + +(i >= insertpos);
    dst_chunks.$m.u8[dst_chunks.$o + destidx] = src_chunks.$m.u8[src_chunks.$o + sourceidx];
    dst_children[destidx] = src_children[sourceidx];
  }
}

export function rt_add_child_256(tree: rt_radix_tree, node: rt_child_ptr, chunk: number): Arr<rt_node> {
  const n256: rt_node_256 = rt_node_256.of(node.local);
  const idx: number = Math.trunc(chunk / 32);
  const bitnum: number = chunk % 32;
  n256.isset$put(idx, (n256.isset$at(idx) | (1 << bitnum) >>> 0) >>> 0);
  n256.$m.setU8(n256.$o + 2 /* base.count */, n256.$m.getU8(n256.$o + 2 /* base.count */) + 1);
  rt_verify_node(n256);
  return rt_node_256_get_child(n256, chunk);
}

export function rt_grow_node_48(tree: rt_radix_tree, parent_slot: Arr<rt_node>, node: rt_child_ptr, chunk: number): Arr<rt_node> {
  const n48: rt_node_48 = rt_node_48.of(node.local);
  let new256: rt_node_256 = null;
  let i: number = 0;
  let newnode = new rt_child_ptr();
  newnode.$set(rt_alloc_node(tree, RT_NODE_KIND_256, RT_CLASS_256));
  new256 = rt_node_256.of(newnode.local);
  rt_copy_common(newnode.$clone(), node.$clone());
  for (let word_num: number = 0; word_num < 8; word_num++) {
    let bitmap: bitmapword = 0;
    for (let bit: number = 0; bit < BITS_PER_BITMAPWORD; bit++) {
      const offset: number = n48.slot_idxs$at(i);
      if (offset !== RT_INVALID_SLOT_IDX) {
        bitmap = (bitmap | (1 << bit) >>> 0) >>> 0;
        new256.children[i] = n48.children[offset];
      }
      i++;
    }
    new256.isset$put(word_num, bitmap);
  }
  parent_slot[0] = newnode.alloc;
  rt_free_node(tree, node.$clone());
  return rt_add_child_256(tree, newnode.$clone(), chunk);
}

export function rt_add_child_48(tree: rt_radix_tree, node: rt_child_ptr, chunk: number): Arr<rt_node> {
  const n48: rt_node_48 = rt_node_48.of(node.local);
  let insertpos: number = 0;
  let idx: number = 0;
  let w: bitmapword = 0;
  let inverse: bitmapword = 0;
  for (let i: number = 0; i < 2; i++) {
    w = n48.isset$at(i);
    if (w < 4294967295) {
      idx = i;
      break;
    }
  }
  inverse = ~w >>> 0;
  insertpos = idx * BITS_PER_BITMAPWORD;
  insertpos += pg_rightmost_one_pos32(inverse);
  n48.isset$put(idx, (n48.isset$at(idx) | (w + 1) >>> 0) >>> 0);
  n48.slot_idxs$put(chunk, insertpos & 0xff);
  n48.$m.setU8(n48.$o + 2 /* base.count */, n48.$m.getU8(n48.$o + 2 /* base.count */) + 1);
  rt_verify_node(n48);
  return subArr(n48.children, insertpos);
}

export function rt_grow_node_16(tree: rt_radix_tree, parent_slot: Arr<rt_node>, node: rt_child_ptr, chunk: number): Arr<rt_node> {
  const n16: rt_node_16 = rt_node_16.of(node.local);
  let insertpos: number = 0;
  if (n16.$m.getU8(n16.$o + 1 /* base.fanout */) < RT_FANOUT_16_HI) {
    let new16: rt_node_16 = null;
    let newnode = new rt_child_ptr();
    newnode.$set(rt_alloc_node(tree, RT_NODE_KIND_16, RT_CLASS_16_HI));
    new16 = rt_node_16.of(newnode.local);
    rt_copy_common(newnode.$clone(), node.$clone());
    insertpos = rt_node_16_get_insertpos(n16, chunk);
    rt_copy_arrays_for_insert(new16.chunks, new16.children, n16.chunks, n16.children, RT_FANOUT_16_LO, insertpos);
    new16.chunks$put(insertpos, chunk);
    new16.$m.setU8(new16.$o + 2 /* base.count */, new16.$m.getU8(new16.$o + 2 /* base.count */) + 1);
    rt_verify_node(new16);
    rt_free_node(tree, node.$clone());
    parent_slot[0] = newnode.alloc;
    return subArr(new16.children, insertpos);
  } else {
    let new48: rt_node_48 = null;
    let idx: number = 0;
    let bit: number = 0;
    let newnode = new rt_child_ptr();
    newnode.$set(rt_alloc_node(tree, RT_NODE_KIND_48, RT_CLASS_48));
    new48 = rt_node_48.of(newnode.local);
    rt_copy_common(newnode.$clone(), node.$clone());
    for (let i: number = 0; i < RT_FANOUT_16_HI; i++) {
      new48.slot_idxs$put(n16.chunks$at(i), i & 0xff);
    }
    copyAs(new48.children, "ptr", n16.children, "ptr", RT_FANOUT_16_HI * 8);
    new48.isset$put(0, Number(BigInt.asUintN(32, BigInt.asUintN(64, BigInt.asUintN(64, 1n << 32n) - 1n))));
    insertpos = RT_FANOUT_16_HI;
    idx = Math.trunc(insertpos / 32);
    bit = insertpos % 32;
    new48.isset$put(idx, (new48.isset$at(idx) | (1 << bit) >>> 0) >>> 0);
    new48.slot_idxs$put(chunk, insertpos & 0xff);
    new48.$m.setU8(new48.$o + 2 /* base.count */, new48.$m.getU8(new48.$o + 2 /* base.count */) + 1);
    rt_verify_node(new48);
    parent_slot[0] = newnode.alloc;
    rt_free_node(tree, node.$clone());
    return subArr(new48.children, insertpos);
  }
}

export function rt_add_child_16(tree: rt_radix_tree, node: rt_child_ptr, chunk: number): Arr<rt_node> {
  const n16: rt_node_16 = rt_node_16.of(node.local);
  const insertpos: number = rt_node_16_get_insertpos(n16, chunk);
  rt_shift_arrays_for_insert(n16.chunks, n16.children, n16.$m.getU8(n16.$o + 2 /* base.count */), insertpos);
  n16.chunks$put(insertpos, chunk);
  n16.$m.setU8(n16.$o + 2 /* base.count */, n16.$m.getU8(n16.$o + 2 /* base.count */) + 1);
  rt_verify_node(n16);
  return subArr(n16.children, insertpos);
}

export function rt_grow_node_4(tree: rt_radix_tree, parent_slot: Arr<rt_node>, node: rt_child_ptr, chunk: number): Arr<rt_node> {
  const n4: rt_node_4 = rt_node_4.of(node.local);
  let new16: rt_node_16 = null;
  let insertpos: number = 0;
  let newnode = new rt_child_ptr();
  newnode.$set(rt_alloc_node(tree, RT_NODE_KIND_16, RT_CLASS_16_LO));
  new16 = rt_node_16.of(newnode.local);
  rt_copy_common(newnode.$clone(), node.$clone());
  insertpos = rt_node_4_get_insertpos(n4, chunk, RT_FANOUT_4);
  rt_copy_arrays_for_insert(new16.chunks, new16.children, n4.chunks, n4.children, RT_FANOUT_4, insertpos);
  new16.chunks$put(insertpos, chunk);
  new16.$m.setU8(new16.$o + 2 /* base.count */, new16.$m.getU8(new16.$o + 2 /* base.count */) + 1);
  rt_verify_node(new16);
  parent_slot[0] = newnode.alloc;
  rt_free_node(tree, node.$clone());
  return subArr(new16.children, insertpos);
}

export function rt_add_child_4(tree: rt_radix_tree, node: rt_child_ptr, chunk: number): Arr<rt_node> {
  const n4: rt_node_4 = rt_node_4.of(node.local);
  const count: number = n4.$m.getU8(n4.$o + 2 /* base.count */);
  const insertpos: number = rt_node_4_get_insertpos(n4, chunk, count);
  rt_shift_arrays_for_insert(n4.chunks, n4.children, count, insertpos);
  n4.chunks$put(insertpos, chunk);
  n4.$m.setU8(n4.$o + 2 /* base.count */, n4.$m.getU8(n4.$o + 2 /* base.count */) + 1);
  rt_verify_node(n4);
  return subArr(n4.children, insertpos);
}

export function rt_node_insert(tree: rt_radix_tree, parent_slot: Arr<rt_node>, node: rt_child_ptr, chunk: number): Arr<rt_node> {
  const n: rt_node = node.local;
  switch (n.kind) {
    case RT_NODE_KIND_4:
      {
        if (n.count === n.fanout) {
          return rt_grow_node_4(tree, parent_slot, node.$clone(), chunk);
        }
        return rt_add_child_4(tree, node.$clone(), chunk);
      }
    case RT_NODE_KIND_16:
      {
        if (n.count === n.fanout) {
          return rt_grow_node_16(tree, parent_slot, node.$clone(), chunk);
        }
        return rt_add_child_16(tree, node.$clone(), chunk);
      }
    case RT_NODE_KIND_48:
      {
        if (n.count === n.fanout) {
          return rt_grow_node_48(tree, parent_slot, node.$clone(), chunk);
        }
        return rt_add_child_48(tree, node.$clone(), chunk);
      }
    case RT_NODE_KIND_256:
      return rt_add_child_256(tree, node.$clone(), chunk);
    default:
      abort();
  }
}

export function rt_extend_up(tree: rt_radix_tree, key: bigint): void {
  const target_shift: number = rt_key_get_shift(key);
  let shift: number = tree.ctl.start_shift;
  while (shift < target_shift) {
    let n4: rt_node_4 = null;
    let node = new rt_child_ptr();
    node.$set(rt_alloc_node(tree, RT_NODE_KIND_4, RT_CLASS_4));
    n4 = rt_node_4.of(node.local);
    n4.$m.setU8(n4.$o + 2 /* base.count */, 1);
    n4.chunks$put(0, 0);
    n4.children[0] = tree.ctl.root;
    tree.ctl.root = node.alloc;
    shift += RT_SPAN;
  }
  tree.ctl.max_val = rt_shift_get_max_val(target_shift);
  tree.ctl.start_shift = target_shift;
}

export function rt_extend_down(tree: rt_radix_tree, parent_slot: Arr<rt_node>, key: bigint, shift: number): Arr<rt_node> {
  let n4: rt_node_4 = null;
  let child = new rt_child_ptr();
  child.$set(rt_alloc_node(tree, RT_NODE_KIND_4, RT_CLASS_4));
  parent_slot[0] = child.alloc;
  let node = new rt_child_ptr();
  node.$set(child);
  shift -= RT_SPAN;
  while (shift > 0) {
    child.$set(rt_alloc_node(tree, RT_NODE_KIND_4, RT_CLASS_4));
    n4 = rt_node_4.of(node.local);
    n4.$m.setU8(n4.$o + 2 /* base.count */, 1);
    n4.chunks$put(0, Number(BigInt.asUintN(8, key >> BigInt(shift & 63) & 255n)));
    n4.children[0] = child.alloc;
    node.$set(child);
    shift -= RT_SPAN;
  }
  n4 = rt_node_4.of(node.local);
  n4.chunks$put(0, Number(BigInt.asUintN(8, key >> 0n & 255n)));
  n4.$m.setU8(n4.$o + 2 /* base.count */, 1);
  return n4.children;
}

export function rt_get_slot_recursive(tree: rt_radix_tree, parent_slot: Arr<rt_node>, key: bigint, shift: number, found: Arr<boolean>): Arr<rt_node> {
  let slot: Arr<rt_node> = null;
  const chunk: number = Number(BigInt.asUintN(8, key >> BigInt(shift & 63) & 255n));
  const node = new rt_child_ptr();
  node.alloc = parent_slot[0];
  rt_ptr_set_local(tree, node);
  slot = rt_node_search(node.local, chunk);
  if (slot === null) {
    found[0] = false;
    slot = rt_node_insert(tree, parent_slot, node.$clone(), chunk);
    if (shift === 0) {
      return slot as any;
    } else {
      return rt_extend_down(tree, slot, key, shift);
    }
  } else {
    if (shift === 0) {
      found[0] = true;
      return slot as any;
    } else {
      return rt_get_slot_recursive(tree, slot, key, shift - RT_SPAN, found);
    }
  }
}

export function rt_set(tree: rt_radix_tree, key: bigint, value_p: Arr<bigint>): boolean {
  let found = [false];
  let slot: Arr<rt_node> = null;
  let value_sz: number = 0;
  have_slot: {
    value_sz = 8;
    if (key > tree.ctl.max_val) {
      if (tree.ctl.num_keys === 0n) {
        let n4: rt_node_4 = null;
        const start_shift: number = rt_key_get_shift(key);
        const node = new rt_child_ptr();
        node.alloc = tree.ctl.root;
        rt_ptr_set_local(tree, node);
        n4 = rt_node_4.of(node.local);
        n4.$m.setU8(n4.$o + 2 /* base.count */, 1);
        n4.chunks$put(0, Number(BigInt.asUintN(8, key >> BigInt(start_shift & 63) & 255n)));
        slot = rt_extend_down(tree, n4.children, key, start_shift);
        found[0] = false;
        tree.ctl.start_shift = start_shift;
        tree.ctl.max_val = rt_shift_get_max_val(start_shift);
        break have_slot;
      } else {
        rt_extend_up(tree, key);
      }
    }
    slot = rt_get_slot_recursive(tree, tree.ctl.root$, key, tree.ctl.start_shift, found);
  }
  if (rt_value_is_embeddable(value_p)) {
    if (found[0] && !rt_childptr_is_value(slot[0])) {
      rt_free_leaf(tree, slot[0]);
    }
    copyAs(slot, "ptr", value_p, "u64", value_sz);
  } else {
    let leaf = new rt_child_ptr();
    if (found[0] && !rt_childptr_is_value(slot[0])) {
      leaf.alloc = slot[0];
      rt_ptr_set_local(tree, leaf);
      if (8 !== value_sz) {
        rt_free_leaf(tree, slot[0]);
        leaf.$set(rt_alloc_leaf(tree, value_sz));
        slot[0] = leaf.alloc;
      }
    } else {
      leaf.$set(rt_alloc_leaf(tree, value_sz));
      slot[0] = leaf.alloc;
    }
    copyAs(leaf.local, "mem", value_p, "u64", value_sz);
  }
  if (!found[0]) {
    tree.ctl.num_keys++;
  }
  return found[0];
}

export function rt_create(ctx: MemoryContextData): rt_radix_tree {
  let tree: rt_radix_tree = null;
  tree = new rt_radix_tree();
  tree.ctl = new rt_radix_tree_control();
  for (let i: number = 0; i < RT_NUM_SIZE_CLASSES; i++) {
    const size_class = rt_size_class_info[i].$clone();
    const inner_blocksize: number = 8192 > pg_nextpower2_32(size_class.allocsize * 32 >>> 0) ? 8192 : pg_nextpower2_32(size_class.allocsize * 32 >>> 0);
    tree.node_slabs[i] = SlabContextCreate(ctx, size_class.name, inner_blocksize, size_class.allocsize);
  }
  tree.leaf_context = ctx;
  let rootnode = new rt_child_ptr();
  rootnode.$set(rt_alloc_node(tree, RT_NODE_KIND_4, RT_CLASS_4));
  tree.ctl.root = rootnode.alloc;
  tree.ctl.start_shift = 0;
  tree.ctl.max_val = rt_shift_get_max_val(0);
  return tree;
}

export function rt_free(tree: rt_radix_tree): void {
  MemoryContextReset(tree.leaf_context);
  pfree(tree.ctl);
  pfree(tree);
}

export function rt_begin_iterate(tree: rt_radix_tree): rt_iter {
  let iter: rt_iter = null;
  iter = new rt_iter();
  iter.tree = tree;
  const root = new rt_child_ptr();
  root.alloc = iter.tree.ctl.root;
  rt_ptr_set_local(tree, root);
  iter.top_level = Math.trunc(iter.tree.ctl.start_shift / RT_SPAN);
  iter.cur_level = iter.top_level;
  iter.node_iters[iter.cur_level].node.$set(root);
  iter.node_iters[iter.cur_level].idx = 0;
  return iter;
}

export function rt_node_iterate_next(iter: rt_iter, level: number): Arr<rt_node> {
  let key_chunk: number = 0;
  let node_iter: rt_node_iter = null;
  let slot: Arr<rt_node> = null;
  node_iter = iter.node_iters[level];
  let node = new rt_child_ptr();
  node.$set(node_iter.node);
  switch (node.local.kind) {
    case RT_NODE_KIND_4:
      {
        const n4: rt_node_4 = rt_node_4.of(node.local);
        if (node_iter.idx >= n4.$m.getU8(n4.$o + 2 /* base.count */)) {
          return null;
        }
        slot = subArr(n4.children, node_iter.idx);
        key_chunk = n4.chunks$at(node_iter.idx);
        node_iter.idx++;
        break;
      }
    case RT_NODE_KIND_16:
      {
        const n16: rt_node_16 = rt_node_16.of(node.local);
        if (node_iter.idx >= n16.$m.getU8(n16.$o + 2 /* base.count */)) {
          return null;
        }
        slot = subArr(n16.children, node_iter.idx);
        key_chunk = n16.chunks$at(node_iter.idx);
        node_iter.idx++;
        break;
      }
    case RT_NODE_KIND_48:
      {
        const n48: rt_node_48 = rt_node_48.of(node.local);
        let chunk: number = 0;
        for (chunk = node_iter.idx; chunk < RT_NODE_MAX_SLOTS; chunk++) {
          if (rt_node_48_is_chunk_used(n48, chunk & 0xff)) {
            break;
          }
        }
        if (chunk >= RT_NODE_MAX_SLOTS) {
          return null;
        }
        slot = rt_node_48_get_child(n48, chunk & 0xff);
        key_chunk = chunk & 0xff;
        node_iter.idx = chunk + 1;
        break;
      }
    case RT_NODE_KIND_256:
      {
        const n256: rt_node_256 = rt_node_256.of(node.local);
        let chunk: number = 0;
        for (chunk = node_iter.idx; chunk < RT_NODE_MAX_SLOTS; chunk++) {
          if (rt_node_256_is_chunk_used(n256, chunk & 0xff)) {
            break;
          }
        }
        if (chunk >= RT_NODE_MAX_SLOTS) {
          return null;
        }
        slot = rt_node_256_get_child(n256, chunk & 0xff);
        key_chunk = chunk & 0xff;
        node_iter.idx = chunk + 1;
        break;
      }
  }
  iter.key = iter.key & BigInt.asUintN(64, ~BigInt.asUintN(64, 255n << BigInt(level * RT_SPAN & 63)));
  iter.key = iter.key | BigInt.asUintN(64, BigInt(key_chunk) << BigInt(level * RT_SPAN & 63));
  return slot as any;
}

export function rt_iterate_next(iter: rt_iter, key_p: Arr<bigint>): Arr<bigint> {
  let slot: Arr<rt_node> = null;
  while (iter.cur_level <= iter.top_level) {
    slot = rt_node_iterate_next(iter, iter.cur_level);
    const node = new rt_child_ptr();
    if (iter.cur_level === 0 && slot !== null) {
      key_p[0] = iter.key;
      node.alloc = slot[0];
      if (rt_childptr_is_value(slot[0])) {
        return slot as any;
      } else {
        rt_ptr_set_local(iter.tree, node);
        return arrAt(node.local, "u64");
      }
    }
    if (slot !== null) {
      node.alloc = slot[0];
      rt_ptr_set_local(iter.tree, node);
      iter.cur_level--;
      iter.node_iters[iter.cur_level].node.$set(node);
      iter.node_iters[iter.cur_level].idx = 0;
    } else {
      iter.cur_level++;
    }
  }
  return null;
}

export function rt_end_iterate(iter: rt_iter): void {
  pfree(iter);
}

export function rt_shift_arrays_and_delete(chunks: Ptr, children: Arr<rt_node>, count: number, deletepos: number): void {
  for (let i: number = deletepos; i < count - 1; i++) {
    chunks.$m.u8[chunks.$o + i] = chunks.$m.u8[chunks.$o + (i + 1)];
    children[i] = children[i + 1];
  }
}

export function rt_copy_arrays_and_delete(dst_chunks: Ptr, dst_children: Arr<rt_node>, src_chunks: Ptr, src_children: Arr<rt_node>, count: number, deletepos: number): void {
  for (let i: number = 0; i < count - 1; i++) {
    const sourceidx: number = i + +(i >= deletepos);
    const destidx: number = i;
    dst_chunks.$m.u8[dst_chunks.$o + destidx] = src_chunks.$m.u8[src_chunks.$o + sourceidx];
    dst_children[destidx] = src_children[sourceidx];
  }
}

export function rt_shrink_child_256(tree: rt_radix_tree, parent_slot: Arr<rt_node>, node: rt_child_ptr, chunk: number): void {
  const n256: rt_node_256 = rt_node_256.of(node.local);
  let new48: rt_node_48 = null;
  let slot_idx: number = 0;
  let newnode = new rt_child_ptr();
  newnode.$set(rt_alloc_node(tree, RT_NODE_KIND_48, RT_CLASS_48));
  new48 = rt_node_48.of(newnode.local);
  rt_copy_common(newnode.$clone(), node.$clone());
  for (let i: number = 0; i < RT_NODE_MAX_SLOTS; i++) {
    if (rt_node_256_is_chunk_used(n256, i & 0xff)) {
      new48.slot_idxs$put(i, slot_idx & 0xff);
      new48.children[slot_idx] = n256.children[i];
      slot_idx++;
    }
  }
  new48.isset$put(0, Number(BigInt.asUintN(32, BigInt.asUintN(64, BigInt.asUintN(64, 1n << BigInt(n256.$m.getU8(n256.$o + 2 /* base.count */) & 63)) - 1n))));
  parent_slot[0] = newnode.alloc;
  rt_free_node(tree, node.$clone());
}

export function rt_remove_child_256(tree: rt_radix_tree, parent_slot: Arr<rt_node>, node: rt_child_ptr, chunk: number): void {
  let shrink_threshold: number = 0;
  const n256: rt_node_256 = rt_node_256.of(node.local);
  const idx: number = Math.trunc(chunk / 32);
  const bitnum: number = chunk % 32;
  n256.isset$put(idx, (n256.isset$at(idx) & ~((1 << bitnum) >>> 0) >>> 0) >>> 0);
  n256.$m.setU8(n256.$o + 2 /* base.count */, n256.$m.getU8(n256.$o + 2 /* base.count */) - 1);
  shrink_threshold = BITS_PER_BITMAPWORD;
  shrink_threshold = 48 < shrink_threshold ? 48 : shrink_threshold;
  if (n256.$m.getU8(n256.$o + 2 /* base.count */) <= shrink_threshold) {
    rt_shrink_child_256(tree, parent_slot, node.$clone(), chunk);
  }
}

export function rt_shrink_child_48(tree: rt_radix_tree, parent_slot: Arr<rt_node>, node: rt_child_ptr, chunk: number): void {
  const n48: rt_node_48 = rt_node_48.of(node.local);
  let new16: rt_node_16 = null;
  let destidx: number = 0;
  let newnode = new rt_child_ptr();
  newnode.$set(rt_alloc_node(tree, RT_NODE_KIND_16, RT_CLASS_16_LO));
  new16 = rt_node_16.of(newnode.local);
  rt_copy_common(newnode.$clone(), node.$clone());
  for (let chunk: number = 0; chunk < RT_NODE_MAX_SLOTS; chunk++) {
    if (n48.slot_idxs$at(chunk) !== RT_INVALID_SLOT_IDX) {
      new16.chunks$put(destidx, chunk & 0xff);
      new16.children[destidx] = n48.children[n48.slot_idxs$at(chunk)];
      destidx++;
    }
  }
  rt_verify_node(new16);
  parent_slot[0] = newnode.alloc;
  rt_free_node(tree, node.$clone());
}

export function rt_remove_child_48(tree: rt_radix_tree, parent_slot: Arr<rt_node>, node: rt_child_ptr, chunk: number): void {
  const n48: rt_node_48 = rt_node_48.of(node.local);
  const deletepos: number = n48.slot_idxs$at(chunk);
  const shrink_threshold: number = 12;
  let idx: number = 0;
  let bitnum: number = 0;
  idx = Math.trunc(deletepos / 32);
  bitnum = deletepos % 32;
  n48.isset$put(idx, (n48.isset$at(idx) & ~((1 << bitnum) >>> 0) >>> 0) >>> 0);
  n48.slot_idxs$put(chunk, RT_INVALID_SLOT_IDX);
  n48.$m.setU8(n48.$o + 2 /* base.count */, n48.$m.getU8(n48.$o + 2 /* base.count */) - 1);
  if (n48.$m.getU8(n48.$o + 2 /* base.count */) <= shrink_threshold) {
    rt_shrink_child_48(tree, parent_slot, node.$clone(), chunk);
  }
}

export function rt_shrink_child_16(tree: rt_radix_tree, parent_slot: Arr<rt_node>, node: rt_child_ptr, deletepos: number): void {
  const n16: rt_node_16 = rt_node_16.of(node.local);
  let new4: rt_node_4 = null;
  let newnode = new rt_child_ptr();
  newnode.$set(rt_alloc_node(tree, RT_NODE_KIND_4, RT_CLASS_4));
  new4 = rt_node_4.of(newnode.local);
  rt_copy_common(newnode.$clone(), node.$clone());
  rt_copy_arrays_and_delete(new4.chunks, new4.children, n16.chunks, n16.children, n16.$m.getU8(n16.$o + 2 /* base.count */), deletepos);
  new4.$m.setU8(new4.$o + 2 /* base.count */, new4.$m.getU8(new4.$o + 2 /* base.count */) - 1);
  rt_verify_node(new4);
  parent_slot[0] = newnode.alloc;
  rt_free_node(tree, node.$clone());
}

export function rt_remove_child_16(tree: rt_radix_tree, parent_slot: Arr<rt_node>, node: rt_child_ptr, chunk: number, slot: Arr<rt_node>): void {
  const n16: rt_node_16 = rt_node_16.of(node.local);
  const deletepos: number = arrDiff(slot, 0, n16.children, 0) | 0;
  if (n16.$m.getU8(n16.$o + 2 /* base.count */) <= 4) {
    rt_shrink_child_16(tree, parent_slot, node.$clone(), deletepos & 0xff);
    return;
  }
  rt_shift_arrays_and_delete(n16.chunks, n16.children, n16.$m.getU8(n16.$o + 2 /* base.count */), deletepos);
  n16.$m.setU8(n16.$o + 2 /* base.count */, n16.$m.getU8(n16.$o + 2 /* base.count */) - 1);
}

export function rt_remove_child_4(tree: rt_radix_tree, parent_slot: Arr<rt_node>, node: rt_child_ptr, chunk: number, slot: Arr<rt_node>): void {
  const n4: rt_node_4 = rt_node_4.of(node.local);
  if (n4.$m.getU8(n4.$o + 2 /* base.count */) === 1) {
    if (samePtr(parent_slot, tree.ctl.root$)) {
      n4.$m.setU8(n4.$o + 2 /* base.count */, 0);
      tree.ctl.start_shift = 0;
      tree.ctl.max_val = rt_shift_get_max_val(0);
    } else {
      rt_free_node(tree, node.$clone());
      parent_slot[0] = null;
    }
  } else {
    const deletepos: number = arrDiff(slot, 0, n4.children, 0) | 0;
    rt_shift_arrays_and_delete(n4.chunks, n4.children, n4.$m.getU8(n4.$o + 2 /* base.count */), deletepos);
    n4.$m.setU8(n4.$o + 2 /* base.count */, n4.$m.getU8(n4.$o + 2 /* base.count */) - 1);
  }
}

export function rt_node_delete(tree: rt_radix_tree, parent_slot: Arr<rt_node>, node: rt_child_ptr, chunk: number, slot: Arr<rt_node>): void {
  switch (node.local.kind) {
    case RT_NODE_KIND_4:
      {
        rt_remove_child_4(tree, parent_slot, node.$clone(), chunk, slot);
        return;
      }
    case RT_NODE_KIND_16:
      {
        rt_remove_child_16(tree, parent_slot, node.$clone(), chunk, slot);
        return;
      }
    case RT_NODE_KIND_48:
      {
        rt_remove_child_48(tree, parent_slot, node.$clone(), chunk);
        return;
      }
    case RT_NODE_KIND_256:
      {
        rt_remove_child_256(tree, parent_slot, node.$clone(), chunk);
        return;
      }
    default:
      abort();
  }
}

export function rt_delete_recursive(tree: rt_radix_tree, parent_slot: Arr<rt_node>, key: bigint, shift: number): boolean {
  let slot: Arr<rt_node> = null;
  const chunk: number = Number(BigInt.asUintN(8, key >> BigInt(shift & 63) & 255n));
  const node = new rt_child_ptr();
  node.alloc = parent_slot[0];
  rt_ptr_set_local(tree, node);
  slot = rt_node_search(node.local, chunk);
  if (slot === null) {
    return false;
  }
  if (shift === 0) {
    if (!rt_childptr_is_value(slot[0])) {
      rt_free_leaf(tree, slot[0]);
    }
    rt_node_delete(tree, parent_slot, node.$clone(), chunk, slot);
    return true;
  } else {
    let deleted: boolean = false;
    deleted = rt_delete_recursive(tree, slot, key, shift - RT_SPAN);
    if (slot[0] === null) {
      rt_node_delete(tree, parent_slot, node.$clone(), chunk, slot);
    }
    return deleted;
  }
}

export function rt_delete(tree: rt_radix_tree, key: bigint): boolean {
  let deleted: boolean = false;
  if (key > tree.ctl.max_val) {
    return false;
  }
  deleted = rt_delete_recursive(tree, tree.ctl.root$, key, tree.ctl.start_shift);
  if (deleted) {
    tree.ctl.num_keys--;
  }
  return deleted;
}

export function rt_memory_usage(tree: rt_radix_tree): bigint {
  let total: number = 0;
  total = MemoryContextMemAllocated(tree.leaf_context, true);
  return BigInt(total);
}

export function rt_verify_node(node: rt_node): void {

}

export function rt_stats(tree: rt_radix_tree): void {
  pg_fprintf(stderr, "max_val = %lu\n", tree.ctl.max_val);
  pg_fprintf(stderr, "num_keys = %ld\n", tree.ctl.num_keys);
  pg_fprintf(stderr, "height = %d", Math.trunc(tree.ctl.start_shift / RT_SPAN));
  for (let i: number = 0; i < RT_NUM_SIZE_CLASSES; i++) {
    const size_class = rt_size_class_info[i].$clone();
    pg_fprintf(stderr, ", n%d = %ld", size_class.fanout, tree.ctl.num_nodes[i]);
  }
  pg_fprintf(stderr, ", leaves = %ld", tree.ctl.num_leaves);
  pg_fprintf(stderr, "\n");
}

// uncomment to use shared memory for the tree
// #define TEST_SHARED_RT
// Convenient macros to test results
// With uint64, 64-bit platforms store the value in the last-level child
// pointer, and 32-bit platforms store this in a single-value leaf.
// This gives us buildfarm coverage for both paths in this module.
// The node class name and the number of keys big enough to grow nodes
// into each size class.
export const rt_node_class_tests: rt_node_class_test_elem[] = structArray(rt_node_class_test_elem, 5, [{ class_name: $("node-4"), nkeys: 2 }, { class_name: $("node-16-lo"), nkeys: 15 }, { class_name: $("node-16-hi"), nkeys: 30 }, { class_name: $("node-48"), nkeys: 60 }, { class_name: $("node-256"), nkeys: 256 }]);

// RT_CLASS_4

// RT_CLASS_16_LO

// RT_CLASS_16_HI

// RT_CLASS_48

// RT_CLASS_256

// define the radix tree implementation to test

/** Return the number of keys in the radix tree. */
export function rt_num_entries(tree: rt_radix_tree): bigint {
  return BigInt.asUintN(64, tree.ctl.num_keys);
}

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_test_radixtree$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_radixtree(): Pg_finfo_record {
  return pg_finfo_test_radixtree$my_finfo;
}

export function test_empty(): void {
  let radixtree: rt_radix_tree = null;
  let iter: rt_iter = null;
  const key = [0n];
  let radixtree_ctx: MemoryContextData = null;
  radixtree_ctx = AllocSetContextCreateInternal(CurrentMemoryContext, $("test_radix_tree"), 0, 1024, 8192);
  radixtree = rt_create(radixtree_ctx);
  // Should not find anything in an empty tree
  if (!(rt_find(radixtree, 0n) === null)) {
    throw elog(21, $c, 142, 'test_empty')("%s was unexpectedly false in file \"%s\" line %u", "rt_find(radixtree, 0) == NULL", "src/test/contrib/test_radixtree.c", 142);
  }
  if (!(rt_find(radixtree, 1n) === null)) {
    throw elog(21, $c, 143, 'test_empty')("%s was unexpectedly false in file \"%s\" line %u", "rt_find(radixtree, 1) == NULL", "src/test/contrib/test_radixtree.c", 143);
  }
  if (!(rt_find(radixtree, 18446744073709551615n) === null)) {
    throw elog(21, $c, 144, 'test_empty')("%s was unexpectedly false in file \"%s\" line %u", "rt_find(radixtree, PG_UINT64_MAX) == NULL", "src/test/contrib/test_radixtree.c", 144);
  }
  if (rt_delete(radixtree, 0n)) {
    throw elog(21, $c, 145, 'test_empty')("%s was unexpectedly true in file \"%s\" line %u", "rt_delete(radixtree, 0)", "src/test/contrib/test_radixtree.c", 145);
  }
  if (rt_num_entries(radixtree) !== 0n) {
    throw elog(21, $c, 146, 'test_empty')("%s was unexpectedly false in file \"%s\" line %u", "rt_num_entries(radixtree) == 0", "src/test/contrib/test_radixtree.c", 146);
  }
  // Iterating on an empty tree should not return anything
  iter = rt_begin_iterate(radixtree);
  if (!(rt_iterate_next(iter, key) === null)) {
    throw elog(21, $c, 150, 'test_empty')("%s was unexpectedly false in file \"%s\" line %u", "rt_iterate_next(iter, &key) == NULL", "src/test/contrib/test_radixtree.c", 150);
  }
  rt_end_iterate(iter);
  rt_free(radixtree);
}

/** Basic set, find, and delete tests */
export function test_basic(test_info: rt_node_class_test_elem, shift: number, asc: boolean): void {
  let radixtree: rt_radix_tree = null;
  let iter: rt_iter = null;
  let keys: Arr<bigint> = null;
  const children: number = test_info.nkeys;
  let radixtree_ctx: MemoryContextData = null;
  radixtree_ctx = AllocSetContextCreateInternal(CurrentMemoryContext, $("test_radix_tree"), 0, 1024, 8192);
  radixtree = rt_create(radixtree_ctx);
  elog(18, $c, 183, 'test_basic')?.("testing node %s with shift %d and %s keys", test_info.class_name, shift, asc ? $("ascending") : $("descending"));
  keys = numbers(BigUint64Array, children);
  for (let i: number = 0; i < children; i++) {
    if (asc) {
      keys[i] = BigInt.asUintN(64, BigInt.asUintN(64, BigInt(i)) << BigInt(shift & 63));
    } else {
      keys[i] = BigInt.asUintN(64, BigInt.asUintN(64, BigInt(children - 1 - i)) << BigInt(shift & 63));
    }
  }
  // Insert keys. Since the tree was just created, rt_set should return
  // false.
  for (let i: number = 0; i < children; i++) {
    if (rt_set(radixtree, keys[i], subArr(keys, i))) {
      throw elog(21, $c, 200, 'test_basic')("%s was unexpectedly true in file \"%s\" line %u", "rt_set(radixtree, keys[i], (TestValueType *) &keys[i])", "src/test/contrib/test_radixtree.c", 200);
    }
  }
  rt_stats(radixtree);
  // look up keys
  for (let i: number = 0; i < children; i++) {
    let value: Arr<bigint> = null;
    value = rt_find(radixtree, keys[i]);
    // Test rt_find returns the expected value
    if (value === null) {
      throw elog(21, $c, 212, 'test_basic')("%s was unexpectedly false in file \"%s\" line %u", "value != NULL", "src/test/contrib/test_radixtree.c", 212);
    }
    {
      const _result: bigint = value[0];
      const _expected: bigint = keys[i];
      if (_result !== _expected) {
        throw elog(21, $c, 213, 'test_basic')("%s yielded %lx, expected %lx (%s) in file \"%s\" line %u", "*value", _result, _expected, "(TestValueType) keys[i]", "src/test/contrib/test_radixtree.c", 213);
      }
    }
  }
  // update keys
  for (let i: number = 0; i < children; i++) {
    const update = [BigInt.asUintN(64, keys[i] + 1n)];
    // rt_set should report the key found
    if (!rt_set(radixtree, keys[i], update)) {
      throw elog(21, $c, 222, 'test_basic')("%s was unexpectedly false in file \"%s\" line %u", "rt_set(radixtree, keys[i], &update)", "src/test/contrib/test_radixtree.c", 222);
    }
  }
  // delete and re-insert keys
  for (let i: number = 0; i < children; i++) {
    if (!rt_delete(radixtree, keys[i])) {
      throw elog(21, $c, 228, 'test_basic')("%s was unexpectedly false in file \"%s\" line %u", "rt_delete(radixtree, keys[i])", "src/test/contrib/test_radixtree.c", 228);
    }
    if (rt_set(radixtree, keys[i], subArr(keys, i))) {
      throw elog(21, $c, 229, 'test_basic')("%s was unexpectedly true in file \"%s\" line %u", "rt_set(radixtree, keys[i], (TestValueType *) &keys[i])", "src/test/contrib/test_radixtree.c", 229);
    }
  }
  // look up keys after deleting and re-inserting
  for (let i: number = 0; i < children; i++) {
    let value: Arr<bigint> = null;
    value = rt_find(radixtree, keys[i]);
    // Test that rt_find returns the expected value
    if (value === null) {
      throw elog(21, $c, 240, 'test_basic')("%s was unexpectedly false in file \"%s\" line %u", "value != NULL", "src/test/contrib/test_radixtree.c", 240);
    }
    {
      const _result: bigint = value[0];
      const _expected: bigint = keys[i];
      if (_result !== _expected) {
        throw elog(21, $c, 241, 'test_basic')("%s yielded %lx, expected %lx (%s) in file \"%s\" line %u", "*value", _result, _expected, "(TestValueType) keys[i]", "src/test/contrib/test_radixtree.c", 241);
      }
    }
  }
  // test that iteration returns the expected keys and values
  iter = rt_begin_iterate(radixtree);
  for (let i: number = 0; i < children; i++) {
    let expected: bigint = 0n;
    const iterkey = [0n];
    let iterval: Arr<bigint> = null;
    // iteration is ordered by key, so adjust expected value accordingly
    if (asc) {
      expected = keys[i];
    } else {
      expected = keys[children - 1 - i];
    }
    iterval = rt_iterate_next(iter, iterkey);
    if (iterval === null) {
      throw elog(21, $c, 261, 'test_basic')("%s was unexpectedly false in file \"%s\" line %u", "iterval != NULL", "src/test/contrib/test_radixtree.c", 261);
    }
    {
      const _result: bigint = iterkey[0];
      const _expected: bigint = expected;
      if (_result !== _expected) {
        throw elog(21, $c, 262, 'test_basic')("%s yielded %lx, expected %lx (%s) in file \"%s\" line %u", "iterkey", _result, _expected, "expected", "src/test/contrib/test_radixtree.c", 262);
      }
    }
    {
      const _result: bigint = iterval[0];
      const _expected: bigint = expected;
      if (_result !== _expected) {
        throw elog(21, $c, 263, 'test_basic')("%s yielded %lx, expected %lx (%s) in file \"%s\" line %u", "*iterval", _result, _expected, "expected", "src/test/contrib/test_radixtree.c", 263);
      }
    }
  }
  rt_end_iterate(iter);
  // delete all keys again
  for (let i: number = 0; i < children; i++) {
    if (!rt_delete(radixtree, keys[i])) {
      throw elog(21, $c, 270, 'test_basic')("%s was unexpectedly false in file \"%s\" line %u", "rt_delete(radixtree, keys[i])", "src/test/contrib/test_radixtree.c", 270);
    }
  }
  // test that all keys were deleted
  for (let i: number = 0; i < children; i++) {
    if (!(rt_find(radixtree, keys[i]) === null)) {
      throw elog(21, $c, 274, 'test_basic')("%s was unexpectedly false in file \"%s\" line %u", "rt_find(radixtree, keys[i]) == NULL", "src/test/contrib/test_radixtree.c", 274);
    }
  }
  rt_stats(radixtree);
  pfree(typed(keys, "u64"));
  rt_free(radixtree);
}

export function key_cmp(a: any, b: any): number {
  return pg_cmp_u64(asArr(a, "u64")[0], asArr(b, "u64")[0]);
}

export function test_random(): void {
  let radixtree: rt_radix_tree = null;
  let iter: rt_iter = null;
  // limit memory usage by limiting the key space
  const filter: bigint = 134152447n;
  const seed: bigint = BigInt.asUintN(64, GetCurrentTimestamp());
  const num_keys: number = 100000;
  let keys: Arr<bigint> = null;
  let radixtree_ctx: MemoryContextData = null;
  radixtree_ctx = SlabContextCreate(CurrentMemoryContext, $("test_radix_tree"), SLAB_DEFAULT_BLOCK_SIZE, 8);
  radixtree = rt_create(radixtree_ctx);
  const state_ = new pg_prng_state();
  // add some random values
  pg_prng_seed(state_, seed);
  keys = numbers(BigUint64Array, num_keys);
  for (let i: bigint = 0n; i < BigInt.asUintN(64, BigInt(num_keys)); i++) {
    const key: bigint = pg_prng_uint64(state_) & filter;
    const val = [key];
    // save in an array
    keys[Number(i)] = key;
    rt_set(radixtree, key, val);
  }
  rt_stats(radixtree);
  for (let i: bigint = 0n; i < BigInt.asUintN(64, BigInt(num_keys)); i++) {
    let value: Arr<bigint> = null;
    value = rt_find(radixtree, keys[Number(i)]);
    // Test rt_find for values just inserted
    if (value === null) {
      throw elog(21, $c, 343, 'test_random')("%s was unexpectedly false in file \"%s\" line %u", "value != NULL", "src/test/contrib/test_radixtree.c", 343);
    }
    {
      const _result: bigint = value[0];
      const _expected: bigint = keys[Number(i)];
      if (_result !== _expected) {
        throw elog(21, $c, 344, 'test_random')("%s yielded %lx, expected %lx (%s) in file \"%s\" line %u", "*value", _result, _expected, "keys[i]", "src/test/contrib/test_radixtree.c", 344);
      }
    }
  }
  // sort keys for iteration and absence tests
  pg_qsort(typed(keys, "u64"), num_keys, 8, key_cmp);
  // should not find numbers in between the keys
  for (let i: bigint = 0n; i < BigInt.asUintN(64, BigInt(num_keys - 1)); i++) {
    let value: Arr<bigint> = null;
    // skip duplicate and adjacent keys
    if (keys[Number(BigInt.asUintN(64, i + 1n))] === keys[Number(i)] || keys[Number(BigInt.asUintN(64, i + 1n))] === BigInt.asUintN(64, keys[Number(i)] + 1n)) {
      continue;
    }
    // should not find the number right after key
    value = rt_find(radixtree, BigInt.asUintN(64, keys[Number(i)] + 1n));
    if (value !== null) {
      throw elog(21, $c, 361, 'test_random')("%s was unexpectedly false in file \"%s\" line %u", "value == NULL", "src/test/contrib/test_radixtree.c", 361);
    }
  }
  // should not find numbers lower than lowest key
  for (let key: bigint = 0n; key < keys[0]; key++) {
    let value: Arr<bigint> = null;
    // arbitrary stopping point
    if (key > 10000n) {
      break;
    }
    value = rt_find(radixtree, key);
    if (value !== null) {
      throw elog(21, $c, 374, 'test_random')("%s was unexpectedly false in file \"%s\" line %u", "value == NULL", "src/test/contrib/test_radixtree.c", 374);
    }
  }
  // should not find numbers higher than highest key
  for (let i: bigint = 1n; i < 10000n; i++) {
    let value: Arr<bigint> = null;
    value = rt_find(radixtree, BigInt.asUintN(64, keys[num_keys - 1] + i));
    if (value !== null) {
      throw elog(21, $c, 383, 'test_random')("%s was unexpectedly false in file \"%s\" line %u", "value == NULL", "src/test/contrib/test_radixtree.c", 383);
    }
  }
  // test that iteration returns the expected keys and values
  iter = rt_begin_iterate(radixtree);
  for (let i: number = 0; i < num_keys; i++) {
    let expected: bigint = 0n;
    const iterkey = [0n];
    let iterval: Arr<bigint> = null;
    // skip duplicate keys
    if (i < num_keys - 1 && keys[i + 1] === keys[i]) {
      continue;
    }
    expected = keys[i];
    iterval = rt_iterate_next(iter, iterkey);
    if (iterval === null) {
      throw elog(21, $c, 402, 'test_random')("%s was unexpectedly false in file \"%s\" line %u", "iterval != NULL", "src/test/contrib/test_radixtree.c", 402);
    }
    {
      const _result: bigint = iterkey[0];
      const _expected: bigint = expected;
      if (_result !== _expected) {
        throw elog(21, $c, 403, 'test_random')("%s yielded %lx, expected %lx (%s) in file \"%s\" line %u", "iterkey", _result, _expected, "expected", "src/test/contrib/test_radixtree.c", 403);
      }
    }
    {
      const _result: bigint = iterval[0];
      const _expected: bigint = expected;
      if (_result !== _expected) {
        throw elog(21, $c, 404, 'test_random')("%s yielded %lx, expected %lx (%s) in file \"%s\" line %u", "*iterval", _result, _expected, "expected", "src/test/contrib/test_radixtree.c", 404);
      }
    }
  }
  rt_end_iterate(iter);
  // reset random number generator for deletion
  pg_prng_seed(state_, seed);
  // delete in original random order
  for (let i: bigint = 0n; i < BigInt.asUintN(64, BigInt(num_keys)); i++) {
    const key: bigint = pg_prng_uint64(state_) & filter;
    rt_delete(radixtree, key);
  }
  if (rt_num_entries(radixtree) !== 0n) {
    throw elog(21, $c, 420, 'test_random')("%s was unexpectedly false in file \"%s\" line %u", "rt_num_entries(radixtree) == 0", "src/test/contrib/test_radixtree.c", 420);
  }
  pfree(typed(keys, "u64"));
  rt_free(radixtree);
}

export function test_radixtree(fcinfo: FunctionCallInfoBaseData): Datum {
  // borrowed from RT_MAX_SHIFT
  const max_shift: number = 7 * BITS_PER_BYTE;
  test_empty();
  for (let i: number = 0; i < 5; i++) {
    const test_info: rt_node_class_test_elem = rt_node_class_tests[i];
    // a tree with one level, i.e. a single node under the root node
    test_basic(test_info, 0, true);
    test_basic(test_info, 0, false);
    // a tree with two levels
    test_basic(test_info, 8, true);
    test_basic(test_info, 8, false);
    // a tree with the maximum number of levels
    test_basic(test_info, max_shift, true);
    test_basic(test_info, max_shift, false);
  }
  test_random();
  return 0;
}
