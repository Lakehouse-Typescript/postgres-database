// tidstore.c
//   TID (ItemPointerData) storage implementation.
//
// TidStore is a in-memory data structure to store TIDs (ItemPointerData).
// Internally it uses a radix tree as the storage for TIDs. The key is the
// BlockNumber and the value is a bitmap of offsets, BlocktableEntry.
//
// TidStore can be shared among parallel worker processes by using
// TidStoreCreateShared(). Other backends can attach to the shared TidStore
// by TidStoreAttach().
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/common/tidstore.c
import { LWLockAcquire, LWLockInitialize, LWLockRelease } from '../../storage/lmgr/lwlock.ts';
import { dsa_allocate_extended, dsa_attach, dsa_create_ext, dsa_detach, dsa_free, dsa_get_address, dsa_get_total_size } from '../../utils/mmgr/dsa.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset } from '../../utils/mmgr/mcxt.ts';
import { TidStoreIterResult } from '../../../include/access/tidstore.ts';
import { local_ts_child_ptr, local_ts_iter, local_ts_node, local_ts_node_16, local_ts_node_256, local_ts_node_4, local_ts_node_48, local_ts_radix_tree, local_ts_radix_tree_control, local_ts_size_class_elem, shared_ts_child_ptr, shared_ts_iter, shared_ts_node, shared_ts_node_16, shared_ts_node_256, shared_ts_node_4, shared_ts_node_48, shared_ts_radix_tree, shared_ts_radix_tree_control, shared_ts_size_class_elem } from '../../../include/lib/generated_types.ts';
import { BITS_PER_BITMAPWORD } from '../../../include/nodes/bitmapset.ts';
import { pg_leftmost_one_pos64, pg_nextpower2_32, pg_rightmost_one_pos32 } from '../../../include/port/pg_bitutils.inline.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber } from '../../../include/storage/itemptr.inline.ts';
import { LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { UINT64_MAX } from '../../../include/system.ts';
import { DSA_DEFAULT_INIT_SEGMENT_SIZE, DSA_MAX_SEGMENT_SIZE, DSA_MIN_SEGMENT_SIZE } from '../../../include/utils/dsa.ts';
import { ALLOCSET_DEFAULT_INITSIZE, ALLOCSET_DEFAULT_MAXSIZE, ALLOCSET_DEFAULT_MINSIZE } from '../../../include/utils/memutils.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, View, addrOf, allocator, arrIn, asView, assignAs, bare, bytesOf, cloneAs, copyAs, copyNumbers, elemAt, memcpy, memset, or64, refAt, reserve, reserved, setArr, shl64, shr64, sizeof, structArray, subArr, toInt8 } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { AllocSetContextCreateInternal, BumpContextCreate, MemoryContextMemAllocated, SlabContextCreate, pfree } from '../../../runtime/memory.ts';
import { abort } from '../../../runtime/process.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { dsa_area } from '../../utils/mmgr/dsa.ts';
import type { local_ts_node_iter, shared_ts_node_iter } from '../../../include/lib/generated_types.ts';
import type { bitmapword } from '../../../include/nodes/bitmapset.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { ItemPointerData } from '../../../include/storage/itemptr.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { dsa_handle, dsa_pointer } from '../../../include/utils/dsa.ts';

export const NUM_FULL_OFFSETS = 3;
export const MAX_OFFSET_IN_BITMAP = 2048;
export const RT_NUM_SIZE_CLASSES = 5;
export const RT_NODE_KIND_4 = 0;
export const RT_CLASS_4 = 0;
export const RT_RADIX_TREE_MAGIC = 1420067175;
export const RT_SPAN = 8;
export const RT_FANOUT_4 = 4;
export const RT_FANOUT_256 = 256;
export const RT_NODE_KIND_16 = 1;
export const RT_NODE_KIND_48 = 2;
export const RT_INVALID_SLOT_IDX = 255;
export const RT_NODE_KIND_256 = 3;
export const RT_NODE_MAX_SLOTS = 256;
export const RT_CHUNK_MASK = 255;
export const RT_CLASS_16_LO = 1;
export const RT_CLASS_16_HI = 2;
export const RT_CLASS_48 = 3;
export const RT_CLASS_256 = 4;

/**
 * This is named similarly to PagetableEntry in tidbitmap.c
 * because the two have a similar function.
 */
export class BlocktableEntry_header extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get flags(): number { return this.$m.getU8(this.$o); }
  set flags(v: number) { this.$m.setU8(this.$o, v); }
  get nwords(): number { return this.$m.getI8(this.$o + 1); }
  set nwords(v: number) { this.$m.setI8(this.$o + 1, v); }
  full_offsets$at(i: number): OffsetNumber { return this.$m.getU16(this.$o + 2 + i * 2); }
  full_offsets$put(i: number, v: OffsetNumber): OffsetNumber { this.$m.setU16(this.$o + 2 + i * 2, v); return v; }
  get full_offsets(): Arr<OffsetNumber> { return arrIn(this.$m, this.$o + 2, "u16", 3) as any; }
  set full_offsets(v: Arr<OffsetNumber>) { setArr(this.full_offsets, v, 3); }
  static of(p: any): BlocktableEntry_header { return p === null || p.constructor === BlocktableEntry_header ? p : p.$m !== undefined ? new BlocktableEntry_header(p.$m, p.$o) : asView(BlocktableEntry_header, p); }
  static at(p: Ptr, i: number): BlocktableEntry_header { return new BlocktableEntry_header(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): BlocktableEntry_header { return new BlocktableEntry_header(p.$m, p.$o + n); }
  static alloc(n: number = 8): BlocktableEntry_header { const o = reserve(n); return new BlocktableEntry_header(reserved, o); }
  static palloc(n: number = 8): BlocktableEntry_header { const o = allocator.take(allocator.current(), n); return new BlocktableEntry_header(reserved, o); }
  static $size = 8;
}

/**
 * This is named similarly to PagetableEntry in tidbitmap.c
 * because the two have a similar function.
 */
export class BlocktableEntry extends bare(BlocktableEntry_header) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  words$at(i: number): bitmapword { return this.$m.getU32(this.$o + 8 + i * 4); }
  words$put(i: number, v: bitmapword): bitmapword { this.$m.setU32(this.$o + 8 + i * 4, v); return v; }
  get words(): Arr<bitmapword> { return arrIn(this.$m, this.$o + 8, "u32", -1) as any; }
  set words(v: Arr<bitmapword>) { setArr(this.words, v, -1); }
  static of(p: any): BlocktableEntry { return p === null || p.constructor === BlocktableEntry ? p : p.$m !== undefined ? new BlocktableEntry(p.$m, p.$o) : asView(BlocktableEntry, p); }
  static at(p: Ptr, i: number): BlocktableEntry { return new BlocktableEntry(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): BlocktableEntry { return new BlocktableEntry(p.$m, p.$o + n); }
  static alloc(n: number = 8): BlocktableEntry { const o = reserve(n); return new BlocktableEntry(reserved, o); }
  static palloc(n: number = 8): BlocktableEntry { const o = allocator.take(allocator.current(), n); return new BlocktableEntry(reserved, o); }
  static $size = 8;
}

/** Per-backend state for a TidStore */
export class TidStore extends Struct {
  rt_context: MemoryContextData = null;
  tree: TidStore_tree = new TidStore_tree();
  area: dsa_area = null;
  $copy(s: any): void { this.rt_context = s.rt_context; this.tree.$set(s.tree); this.area = s.area; }
  $clear(): void { this.rt_context = null; this.tree.$zero(); this.area = null; }
  static at(p: TidStore, i: number): TidStore { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["rt_context", 0, "ptr", 0], ["tree", 8, "obj", 0, () => TidStore_tree], ["area", 16, "ptr", 0]];
}

/** Storage for TIDs. Use either one depending on TidStoreIsShared() */
export class TidStore_tree extends Struct {
  local: local_ts_radix_tree = null;
  shared: shared_ts_radix_tree = null;
  $copy(s: any): void { this.local = s.local; this.shared = s.shared; }
  $clear(): void { this.local = null; this.shared = null; }
  static at(p: TidStore_tree, i: number): TidStore_tree { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["local", 0, "ptr", 0], ["shared", 0, "ptr", 0]];
}

/** Iterator for TidStore */
export class TidStoreIter extends Struct {
  ts: TidStore = null;
  tree_iter: TidStoreIter_tree_iter = new TidStoreIter_tree_iter();
  output: TidStoreIterResult = TidStoreIterResult.alloc();
  $copy(s: any): void { this.ts = s.ts; this.tree_iter.$set(s.tree_iter); this.output.$set(s.output); }
  $clear(): void { this.ts = null; this.tree_iter.$zero(); memset(this.output, 0, TidStoreIterResult.$size); }
  static at(p: TidStoreIter, i: number): TidStoreIter { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["ts", 0, "ptr", 0], ["tree_iter", 8, "obj", 0, () => TidStoreIter_tree_iter], ["output", 16, "mem", 0, () => TidStoreIterResult]];
}

/** iterator of radix tree. Use either one depending on TidStoreIsShared() */
export class TidStoreIter_tree_iter extends Struct {
  shared: shared_ts_iter = null;
  local: local_ts_iter = null;
  $copy(s: any): void { this.shared = s.shared; this.local = s.local; }
  $clear(): void { this.shared = null; this.local = null; }
  static at(p: TidStoreIter_tree_iter, i: number): TidStoreIter_tree_iter { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["shared", 0, "ptr", 0], ["local", 0, "ptr", 0]];
}

export class Anon_tidstore_c_348 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  data$at(i: number): number { return this.$m.getI8(this.$o + i); }
  data$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o); }
  set data(v: Ptr) { setArr(this.data, v, 268); }
  get force_align_entry(): BlocktableEntry { return new BlocktableEntry(this.$m, this.$o); }
  set force_align_entry(v: BlocktableEntry) { this.force_align_entry.$set(v); }
  static of(p: any): Anon_tidstore_c_348 { return p === null || p.constructor === Anon_tidstore_c_348 ? p : p.$m !== undefined ? new Anon_tidstore_c_348(p.$m, p.$o) : asView(Anon_tidstore_c_348, p); }
  static at(p: Ptr, i: number): Anon_tidstore_c_348 { return new Anon_tidstore_c_348(p.$m, p.$o + i * 268); }
  static from(p: Ptr, n: number): Anon_tidstore_c_348 { return new Anon_tidstore_c_348(p.$m, p.$o + n); }
  static alloc(n: number = 268): Anon_tidstore_c_348 { const o = reserve(n); return new Anon_tidstore_c_348(reserved, o); }
  static palloc(n: number = 268): Anon_tidstore_c_348 { const o = allocator.take(allocator.current(), n); return new Anon_tidstore_c_348(reserved, o); }
  static $size = 268;
}

/** For error reports. */
const $c = 'tidstore.c';

export function shared_ts_value_is_embeddable(value_p: BlocktableEntry): boolean {
  return false; // values always get a leaf of their own
  return 8 /* words */ + 4 * value_p.$m.getI8(value_p.$o + 1 /* header.nwords */) <= 4;
}

export function local_ts_value_is_embeddable(value_p: BlocktableEntry): boolean {
  return false; // values always get a leaf of their own
  return 8 /* words */ + 4 * value_p.$m.getI8(value_p.$o + 1 /* header.nwords */) <= 8;
}

export function shared_ts_childptr_is_value(child: dsa_pointer): boolean {
  return (child & 1) !== 0;
}

export function local_ts_childptr_is_value(child: local_ts_node): boolean {
  return (addrOf(child) & 1) !== 0;
}

export const local_ts_size_class_info: local_ts_size_class_elem[] = structArray(local_ts_size_class_elem, 5, [{ name: $("local_ts_radix_tree node4"), fanout: RT_FANOUT_4, allocsize: 40 }, { name: $("local_ts_radix_tree node16_lo"), fanout: 16, allocsize: 168 }, { name: $("local_ts_radix_tree node16_hi"), fanout: 32, allocsize: 296 }, { name: $("local_ts_radix_tree node48"), fanout: 64, allocsize: 784 }, { name: $("local_ts_radix_tree node256"), fanout: RT_FANOUT_256, allocsize: sizeof(local_ts_node_256) }]);
export const shared_ts_size_class_info: shared_ts_size_class_elem[] = structArray(shared_ts_size_class_elem, 5, [{ name: $("shared_ts_radix_tree node4"), fanout: RT_FANOUT_4, allocsize: 24 }, { name: $("shared_ts_radix_tree node16_lo"), fanout: 15, allocsize: 96 }, { name: $("shared_ts_radix_tree node16_hi"), fanout: 31, allocsize: 160 }, { name: $("shared_ts_radix_tree node48"), fanout: 61, allocsize: 512 }, { name: $("shared_ts_radix_tree node256"), fanout: RT_FANOUT_256, allocsize: sizeof(shared_ts_node_256) }]);

export function shared_ts_ptr_set_local(tree: shared_ts_radix_tree, node: shared_ts_child_ptr): void {
  node.local = shared_ts_node.of(dsa_get_address(tree.dsa, node.alloc));
}

export function local_ts_ptr_set_local(tree: local_ts_radix_tree, node: local_ts_child_ptr): void {

}

export function shared_ts_node_48_is_chunk_used(node: shared_ts_node_48, chunk: number): boolean {
  return node.slot_idxs$at(chunk) !== RT_INVALID_SLOT_IDX;
}

export function local_ts_node_48_is_chunk_used(node: local_ts_node_48, chunk: number): boolean {
  return node.slot_idxs$at(chunk) !== RT_INVALID_SLOT_IDX;
}

export function shared_ts_node_48_get_child(node: shared_ts_node_48, chunk: number): Arr<dsa_pointer> {
  return subArr(node.children, node.slot_idxs$at(chunk));
}

export function local_ts_node_48_get_child(node: local_ts_node_48, chunk: number): Arr<local_ts_node> {
  return subArr(node.children, node.slot_idxs$at(chunk));
}

export function shared_ts_node_256_is_chunk_used(node: shared_ts_node_256, chunk: number): boolean {
  const idx: number = Math.trunc(chunk / 32);
  const bitnum: number = chunk % 32;
  return (node.isset$at(idx) & (1 << bitnum) >>> 0) >>> 0 !== 0;
}

export function local_ts_node_256_is_chunk_used(node: local_ts_node_256, chunk: number): boolean {
  const idx: number = Math.trunc(chunk / 32);
  const bitnum: number = chunk % 32;
  return (node.isset$at(idx) & (1 << bitnum) >>> 0) >>> 0 !== 0;
}

export function shared_ts_node_256_get_child(node: shared_ts_node_256, chunk: number): Arr<dsa_pointer> {
  return subArr(node.children, chunk);
}

export function local_ts_node_256_get_child(node: local_ts_node_256, chunk: number): Arr<local_ts_node> {
  return subArr(node.children, chunk);
}

export function shared_ts_key_get_shift(key: bigint): number {
  if (key === 0n) {
    return 0;
  } else {
    return Math.trunc(pg_leftmost_one_pos64(key) / RT_SPAN) * RT_SPAN;
  }
}

export function local_ts_key_get_shift(key: bigint): number {
  if (key === 0n) {
    return 0;
  } else {
    return Math.trunc(pg_leftmost_one_pos64(key) / RT_SPAN) * RT_SPAN;
  }
}

export function local_ts_shift_get_max_val(shift: number): bigint {
  if (shift === local_ts_key_get_shift(18446744073709551615n)) {
    return 18446744073709551615n;
  } else {
    return (1n << BigInt(shift + RT_SPAN)) - 1n;
  }
}

export function shared_ts_shift_get_max_val(shift: number): bigint {
  if (shift === shared_ts_key_get_shift(18446744073709551615n)) {
    return 18446744073709551615n;
  } else {
    return (1n << BigInt(shift + RT_SPAN)) - 1n;
  }
}

export function local_ts_alloc_node(tree: local_ts_radix_tree, kind: number, size_class: number): local_ts_child_ptr {
  let node: local_ts_node = null;
  let allocsize: number = 0;
  allocsize = local_ts_size_class_info[size_class].allocsize;
  const allocnode = new local_ts_child_ptr();
  allocnode.alloc = local_ts_node.allocIn(tree.node_slabs[size_class], allocsize);
  local_ts_ptr_set_local(tree, allocnode);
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
        const n48: local_ts_node_48 = local_ts_node_48.of(node);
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
  node.fanout = local_ts_size_class_info[size_class].fanout & 0xff;
  return allocnode;
}

export function shared_ts_alloc_node(tree: shared_ts_radix_tree, kind: number, size_class: number): shared_ts_child_ptr {
  let node: shared_ts_node = null;
  let allocsize: number = 0;
  allocsize = shared_ts_size_class_info[size_class].allocsize;
  const allocnode = new shared_ts_child_ptr();
  allocnode.alloc = dsa_allocate_extended(tree.dsa, allocsize, 0);
  shared_ts_ptr_set_local(tree, allocnode);
  node = allocnode.local;
  switch (kind) {
    case RT_NODE_KIND_4:
      memset(node, 0, 8 /* children */);
      break;
    case RT_NODE_KIND_16:
      memset(node, 0, 36 /* children */);
      break;
    case RT_NODE_KIND_48:
      {
        const n48: shared_ts_node_48 = shared_ts_node_48.of(node);
        memset(n48, 0, 12 /* slot_idxs */);
        memset(n48.slot_idxs, RT_INVALID_SLOT_IDX, 256);
        break;
      }
    case RT_NODE_KIND_256:
      memset(node, 0, 36 /* children */);
      break;
    default:
      abort();
  }
  node.kind = kind;
  node.fanout = shared_ts_size_class_info[size_class].fanout & 0xff;
  return allocnode;
}

export function shared_ts_alloc_leaf(tree: shared_ts_radix_tree, allocsize: number): shared_ts_child_ptr {
  const leaf = new shared_ts_child_ptr();
  leaf.alloc = dsa_allocate_extended(tree.dsa, allocsize, 0);
  shared_ts_ptr_set_local(tree, leaf);
  return leaf;
}

export function local_ts_alloc_leaf(tree: local_ts_radix_tree, allocsize: number): local_ts_child_ptr {
  const leaf = new local_ts_child_ptr();
  leaf.alloc = local_ts_node.allocIn(tree.leaf_context, allocsize);
  return leaf;
}

export function shared_ts_copy_common(newnode: shared_ts_child_ptr, oldnode: shared_ts_child_ptr): void {
  newnode.local.count = oldnode.local.count;
}

export function local_ts_copy_common(newnode: local_ts_child_ptr, oldnode: local_ts_child_ptr): void {
  newnode.local.count = oldnode.local.count;
}

export function shared_ts_free_node(tree: shared_ts_radix_tree, node: shared_ts_child_ptr): void {
  dsa_free(tree.dsa, node.alloc);
}

export function local_ts_free_node(tree: local_ts_radix_tree, node: local_ts_child_ptr): void {
  pfree(node.alloc);
}

export function shared_ts_free_leaf(tree: shared_ts_radix_tree, leaf: dsa_pointer): void {
  dsa_free(tree.dsa, leaf);
}

export function local_ts_free_leaf(tree: local_ts_radix_tree, leaf: local_ts_node): void {
  pfree(leaf);
}

export function shared_ts_node_16_search_eq(node: shared_ts_node_16, chunk: number): Arr<dsa_pointer> {
  const count: number = node.$m.getU8(node.$o + 2 /* base.count */);
  let slot: Arr<dsa_pointer> = null;
  for (let i: number = 0; i < count; i++) {
    if (node.chunks$at(i) === chunk) {
      slot = subArr(node.children, i);
      break;
    }
  }
  return slot;
}

export function local_ts_node_16_search_eq(node: local_ts_node_16, chunk: number): Arr<local_ts_node> {
  const count: number = node.$m.getU8(node.$o + 2 /* base.count */);
  let slot: Arr<local_ts_node> = null;
  for (let i: number = 0; i < count; i++) {
    if (node.chunks$at(i) === chunk) {
      slot = subArr(node.children, i);
      break;
    }
  }
  return slot;
}

export function shared_ts_node_search(node: shared_ts_node, chunk: number): Arr<dsa_pointer> {
  switch (node.kind) {
    case RT_NODE_KIND_4:
      {
        const n4: shared_ts_node_4 = shared_ts_node_4.of(node);
        for (let i: number = 0; i < n4.$m.getU8(n4.$o + 2 /* base.count */); i++) {
          if (n4.chunks$at(i) === chunk) {
            return subArr(n4.children, i);
          }
        }
        return null;
      }
    case RT_NODE_KIND_16:
      return shared_ts_node_16_search_eq(shared_ts_node_16.of(node), chunk);
    case RT_NODE_KIND_48:
      {
        const n48: shared_ts_node_48 = shared_ts_node_48.of(node);
        const slotpos: number = n48.slot_idxs$at(chunk);
        if (slotpos === RT_INVALID_SLOT_IDX) {
          return null;
        }
        return shared_ts_node_48_get_child(n48, chunk);
      }
    case RT_NODE_KIND_256:
      {
        const n256: shared_ts_node_256 = shared_ts_node_256.of(node);
        if (!shared_ts_node_256_is_chunk_used(n256, chunk)) {
          return null;
        }
        return shared_ts_node_256_get_child(n256, chunk);
      }
    default:
      abort();
  }
}

export function local_ts_node_search(node: local_ts_node, chunk: number): Arr<local_ts_node> {
  switch (node.kind) {
    case RT_NODE_KIND_4:
      {
        const n4: local_ts_node_4 = local_ts_node_4.of(node);
        for (let i: number = 0; i < n4.$m.getU8(n4.$o + 2 /* base.count */); i++) {
          if (n4.chunks$at(i) === chunk) {
            return subArr(n4.children, i);
          }
        }
        return null;
      }
    case RT_NODE_KIND_16:
      return local_ts_node_16_search_eq(local_ts_node_16.of(node), chunk);
    case RT_NODE_KIND_48:
      {
        const n48: local_ts_node_48 = local_ts_node_48.of(node);
        const slotpos: number = n48.slot_idxs$at(chunk);
        if (slotpos === RT_INVALID_SLOT_IDX) {
          return null;
        }
        return local_ts_node_48_get_child(n48, chunk);
      }
    case RT_NODE_KIND_256:
      {
        const n256: local_ts_node_256 = local_ts_node_256.of(node);
        if (!local_ts_node_256_is_chunk_used(n256, chunk)) {
          return null;
        }
        return local_ts_node_256_get_child(n256, chunk);
      }
    default:
      abort();
  }
}

export function shared_ts_find(tree: shared_ts_radix_tree, key: bigint): BlocktableEntry {
  let slot: Arr<dsa_pointer> = null;
  let shift: number = 0;
  if (key > tree.ctl.max_val) {
    return null;
  }
  const node = new shared_ts_child_ptr();
  node.alloc = tree.ctl.root;
  shift = tree.ctl.start_shift;
  while (shift >= 0) {
    shared_ts_ptr_set_local(tree, node);
    slot = shared_ts_node_search(node.local, Number(BigInt.asUintN(8, key >> BigInt(shift & 63) & 255n)));
    if (slot === null) {
      return null;
    }
    node.alloc = slot[0];
    shift -= RT_SPAN;
  }
  if (shared_ts_childptr_is_value(slot[0])) {
    return BlocktableEntry.of(bytesOf(slot, "u32"));
  } else {
    shared_ts_ptr_set_local(tree, node);
    return BlocktableEntry.of(node.local);
  }
}

export function local_ts_find(tree: local_ts_radix_tree, key: bigint): BlocktableEntry {
  let slot: Arr<local_ts_node> = null;
  let shift: number = 0;
  if (key > tree.ctl.max_val) {
    return null;
  }
  const node = new local_ts_child_ptr();
  node.alloc = tree.ctl.root;
  shift = tree.ctl.start_shift;
  while (shift >= 0) {
    local_ts_ptr_set_local(tree, node);
    slot = local_ts_node_search(node.local, Number(BigInt.asUintN(8, key >> BigInt(shift & 63) & 255n)));
    if (slot === null) {
      return null;
    }
    node.alloc = slot[0];
    shift -= RT_SPAN;
  }
  if (local_ts_childptr_is_value(slot[0])) {
    return BlocktableEntry.of(bytesOf(slot, "ptr"));
  } else {
    local_ts_ptr_set_local(tree, node);
    return BlocktableEntry.of(node.local);
  }
}

export function shared_ts_node_4_get_insertpos(node: shared_ts_node_4, chunk: number, count: number): number {
  let idx: number = 0;
  for (idx = 0; idx < count; idx++) {
    if (node.chunks$at(idx) >= chunk) {
      break;
    }
  }
  return idx;
}

export function local_ts_node_4_get_insertpos(node: local_ts_node_4, chunk: number, count: number): number {
  let idx: number = 0;
  for (idx = 0; idx < count; idx++) {
    if (node.chunks$at(idx) >= chunk) {
      break;
    }
  }
  return idx;
}

export function shared_ts_node_16_get_insertpos(node: shared_ts_node_16, chunk: number): number {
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

export function local_ts_node_16_get_insertpos(node: local_ts_node_16, chunk: number): number {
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

export function shared_ts_shift_arrays_for_insert(chunks: Ptr, children: Arr<dsa_pointer>, count: number, insertpos: number): void {
  for (let i: number = count - 1; i >= insertpos; i--) {
    chunks.$m.u8[chunks.$o + (i + 1)] = chunks.$m.u8[chunks.$o + i];
    children[i + 1] = children[i];
  }
}

export function local_ts_shift_arrays_for_insert(chunks: Ptr, children: Arr<local_ts_node>, count: number, insertpos: number): void {
  for (let i: number = count - 1; i >= insertpos; i--) {
    chunks.$m.u8[chunks.$o + (i + 1)] = chunks.$m.u8[chunks.$o + i];
    children[i + 1] = children[i];
  }
}

export function shared_ts_copy_arrays_for_insert(dst_chunks: Ptr, dst_children: Arr<dsa_pointer>, src_chunks: Ptr, src_children: Arr<dsa_pointer>, count: number, insertpos: number): void {
  for (let i: number = 0; i < count; i++) {
    const sourceidx: number = i;
    const destidx: number = i + +(i >= insertpos);
    dst_chunks.$m.u8[dst_chunks.$o + destidx] = src_chunks.$m.u8[src_chunks.$o + sourceidx];
    dst_children[destidx] = src_children[sourceidx];
  }
}

export function local_ts_copy_arrays_for_insert(dst_chunks: Ptr, dst_children: Arr<local_ts_node>, src_chunks: Ptr, src_children: Arr<local_ts_node>, count: number, insertpos: number): void {
  for (let i: number = 0; i < count; i++) {
    const sourceidx: number = i;
    const destidx: number = i + +(i >= insertpos);
    dst_chunks.$m.u8[dst_chunks.$o + destidx] = src_chunks.$m.u8[src_chunks.$o + sourceidx];
    dst_children[destidx] = src_children[sourceidx];
  }
}

export function shared_ts_add_child_256(tree: shared_ts_radix_tree, node: shared_ts_child_ptr, chunk: number): Arr<dsa_pointer> {
  const n256: shared_ts_node_256 = shared_ts_node_256.of(node.local);
  const idx: number = Math.trunc(chunk / 32);
  const bitnum: number = chunk % 32;
  n256.isset$put(idx, (n256.isset$at(idx) | (1 << bitnum) >>> 0) >>> 0);
  n256.$m.setU8(n256.$o + 2 /* base.count */, n256.$m.getU8(n256.$o + 2 /* base.count */) + 1);
  shared_ts_verify_node(n256);
  return shared_ts_node_256_get_child(n256, chunk);
}

export function local_ts_add_child_256(tree: local_ts_radix_tree, node: local_ts_child_ptr, chunk: number): Arr<local_ts_node> {
  const n256: local_ts_node_256 = local_ts_node_256.of(node.local);
  const idx: number = Math.trunc(chunk / 32);
  const bitnum: number = chunk % 32;
  n256.isset$put(idx, (n256.isset$at(idx) | (1 << bitnum) >>> 0) >>> 0);
  n256.$m.setU8(n256.$o + 2 /* base.count */, n256.$m.getU8(n256.$o + 2 /* base.count */) + 1);
  local_ts_verify_node(n256);
  return local_ts_node_256_get_child(n256, chunk);
}

export function shared_ts_grow_node_48(tree: shared_ts_radix_tree, parent_slot: Arr<dsa_pointer>, node: shared_ts_child_ptr, chunk: number): Arr<dsa_pointer> {
  const n48: shared_ts_node_48 = shared_ts_node_48.of(node.local);
  let new256: shared_ts_node_256 = null;
  let i: number = 0;
  let newnode = new shared_ts_child_ptr();
  assignAs(shared_ts_child_ptr, newnode, shared_ts_alloc_node(tree, RT_NODE_KIND_256, RT_CLASS_256));
  new256 = shared_ts_node_256.of(newnode.local);
  shared_ts_copy_common(cloneAs(shared_ts_child_ptr, newnode), cloneAs(shared_ts_child_ptr, node));
  for (let word_num: number = 0; word_num < 8; word_num++) {
    let bitmap: bitmapword = 0;
    for (let bit: number = 0; bit < BITS_PER_BITMAPWORD; bit++) {
      const offset: number = n48.slot_idxs$at(i);
      if (offset !== RT_INVALID_SLOT_IDX) {
        bitmap = (bitmap | (1 << bit) >>> 0) >>> 0;
        new256.children$put(i, n48.children$at(offset));
      }
      i++;
    }
    new256.isset$put(word_num, bitmap);
  }
  parent_slot[0] = newnode.alloc;
  shared_ts_free_node(tree, cloneAs(shared_ts_child_ptr, node));
  return shared_ts_add_child_256(tree, cloneAs(shared_ts_child_ptr, newnode), chunk);
}

export function local_ts_grow_node_48(tree: local_ts_radix_tree, parent_slot: Arr<local_ts_node>, node: local_ts_child_ptr, chunk: number): Arr<local_ts_node> {
  const n48: local_ts_node_48 = local_ts_node_48.of(node.local);
  let new256: local_ts_node_256 = null;
  let i: number = 0;
  let newnode = new local_ts_child_ptr();
  newnode.$set(local_ts_alloc_node(tree, RT_NODE_KIND_256, RT_CLASS_256));
  new256 = local_ts_node_256.of(newnode.local);
  local_ts_copy_common(newnode.$clone(), node.$clone());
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
  local_ts_free_node(tree, node.$clone());
  return local_ts_add_child_256(tree, newnode.$clone(), chunk);
}

export function shared_ts_add_child_48(tree: shared_ts_radix_tree, node: shared_ts_child_ptr, chunk: number): Arr<dsa_pointer> {
  const n48: shared_ts_node_48 = shared_ts_node_48.of(node.local);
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
  shared_ts_verify_node(n48);
  return subArr(n48.children, insertpos);
}

export function local_ts_add_child_48(tree: local_ts_radix_tree, node: local_ts_child_ptr, chunk: number): Arr<local_ts_node> {
  const n48: local_ts_node_48 = local_ts_node_48.of(node.local);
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
  local_ts_verify_node(n48);
  return subArr(n48.children, insertpos);
}

export function shared_ts_grow_node_16(tree: shared_ts_radix_tree, parent_slot: Arr<dsa_pointer>, node: shared_ts_child_ptr, chunk: number): Arr<dsa_pointer> {
  const n16: shared_ts_node_16 = shared_ts_node_16.of(node.local);
  let insertpos: number = 0;
  if (n16.$m.getU8(n16.$o + 1 /* base.fanout */) < 31) {
    let new16: shared_ts_node_16 = null;
    let newnode = new shared_ts_child_ptr();
    assignAs(shared_ts_child_ptr, newnode, shared_ts_alloc_node(tree, RT_NODE_KIND_16, RT_CLASS_16_HI));
    new16 = shared_ts_node_16.of(newnode.local);
    shared_ts_copy_common(cloneAs(shared_ts_child_ptr, newnode), cloneAs(shared_ts_child_ptr, node));
    insertpos = shared_ts_node_16_get_insertpos(n16, chunk);
    shared_ts_copy_arrays_for_insert(new16.chunks, new16.children, n16.chunks, n16.children, 15, insertpos);
    new16.chunks$put(insertpos, chunk);
    new16.$m.setU8(new16.$o + 2 /* base.count */, new16.$m.getU8(new16.$o + 2 /* base.count */) + 1);
    shared_ts_verify_node(new16);
    shared_ts_free_node(tree, cloneAs(shared_ts_child_ptr, node));
    parent_slot[0] = newnode.alloc;
    return subArr(new16.children, insertpos);
  } else {
    let new48: shared_ts_node_48 = null;
    let idx: number = 0;
    let bit: number = 0;
    let newnode = new shared_ts_child_ptr();
    assignAs(shared_ts_child_ptr, newnode, shared_ts_alloc_node(tree, RT_NODE_KIND_48, RT_CLASS_48));
    new48 = shared_ts_node_48.of(newnode.local);
    shared_ts_copy_common(cloneAs(shared_ts_child_ptr, newnode), cloneAs(shared_ts_child_ptr, node));
    for (let i: number = 0; i < 31; i++) {
      new48.slot_idxs$put(n16.chunks$at(i), i & 0xff);
    }
    copyNumbers(new48.children, 0, n16.children, 0, "u32", 124);
    new48.isset$put(0, 2147483647);
    insertpos = 31;
    idx = Math.trunc(insertpos / 32);
    bit = insertpos % 32;
    new48.isset$put(idx, (new48.isset$at(idx) | (1 << bit) >>> 0) >>> 0);
    new48.slot_idxs$put(chunk, insertpos & 0xff);
    new48.$m.setU8(new48.$o + 2 /* base.count */, new48.$m.getU8(new48.$o + 2 /* base.count */) + 1);
    shared_ts_verify_node(new48);
    parent_slot[0] = newnode.alloc;
    shared_ts_free_node(tree, cloneAs(shared_ts_child_ptr, node));
    return subArr(new48.children, insertpos);
  }
}

export function local_ts_grow_node_16(tree: local_ts_radix_tree, parent_slot: Arr<local_ts_node>, node: local_ts_child_ptr, chunk: number): Arr<local_ts_node> {
  const n16: local_ts_node_16 = local_ts_node_16.of(node.local);
  let insertpos: number = 0;
  if (n16.$m.getU8(n16.$o + 1 /* base.fanout */) < 32) {
    let new16: local_ts_node_16 = null;
    let newnode = new local_ts_child_ptr();
    newnode.$set(local_ts_alloc_node(tree, RT_NODE_KIND_16, RT_CLASS_16_HI));
    new16 = local_ts_node_16.of(newnode.local);
    local_ts_copy_common(newnode.$clone(), node.$clone());
    insertpos = local_ts_node_16_get_insertpos(n16, chunk);
    local_ts_copy_arrays_for_insert(new16.chunks, new16.children, n16.chunks, n16.children, 16, insertpos);
    new16.chunks$put(insertpos, chunk);
    new16.$m.setU8(new16.$o + 2 /* base.count */, new16.$m.getU8(new16.$o + 2 /* base.count */) + 1);
    local_ts_verify_node(new16);
    local_ts_free_node(tree, node.$clone());
    parent_slot[0] = newnode.alloc;
    return subArr(new16.children, insertpos);
  } else {
    let new48: local_ts_node_48 = null;
    let idx: number = 0;
    let bit: number = 0;
    let newnode = new local_ts_child_ptr();
    newnode.$set(local_ts_alloc_node(tree, RT_NODE_KIND_48, RT_CLASS_48));
    new48 = local_ts_node_48.of(newnode.local);
    local_ts_copy_common(newnode.$clone(), node.$clone());
    for (let i: number = 0; i < 32; i++) {
      new48.slot_idxs$put(n16.chunks$at(i), i & 0xff);
    }
    copyAs(new48.children, "ptr", n16.children, "ptr", 256);
    new48.isset$put(0, 4294967295);
    insertpos = 32;
    idx = Math.trunc(insertpos / 32);
    bit = insertpos % 32;
    new48.isset$put(idx, (new48.isset$at(idx) | (1 << bit) >>> 0) >>> 0);
    new48.slot_idxs$put(chunk, insertpos & 0xff);
    new48.$m.setU8(new48.$o + 2 /* base.count */, new48.$m.getU8(new48.$o + 2 /* base.count */) + 1);
    local_ts_verify_node(new48);
    parent_slot[0] = newnode.alloc;
    local_ts_free_node(tree, node.$clone());
    return subArr(new48.children, insertpos);
  }
}

export function shared_ts_add_child_16(tree: shared_ts_radix_tree, node: shared_ts_child_ptr, chunk: number): Arr<dsa_pointer> {
  const n16: shared_ts_node_16 = shared_ts_node_16.of(node.local);
  const insertpos: number = shared_ts_node_16_get_insertpos(n16, chunk);
  shared_ts_shift_arrays_for_insert(n16.chunks, n16.children, n16.$m.getU8(n16.$o + 2 /* base.count */), insertpos);
  n16.chunks$put(insertpos, chunk);
  n16.$m.setU8(n16.$o + 2 /* base.count */, n16.$m.getU8(n16.$o + 2 /* base.count */) + 1);
  shared_ts_verify_node(n16);
  return subArr(n16.children, insertpos);
}

export function local_ts_add_child_16(tree: local_ts_radix_tree, node: local_ts_child_ptr, chunk: number): Arr<local_ts_node> {
  const n16: local_ts_node_16 = local_ts_node_16.of(node.local);
  const insertpos: number = local_ts_node_16_get_insertpos(n16, chunk);
  local_ts_shift_arrays_for_insert(n16.chunks, n16.children, n16.$m.getU8(n16.$o + 2 /* base.count */), insertpos);
  n16.chunks$put(insertpos, chunk);
  n16.$m.setU8(n16.$o + 2 /* base.count */, n16.$m.getU8(n16.$o + 2 /* base.count */) + 1);
  local_ts_verify_node(n16);
  return subArr(n16.children, insertpos);
}

export function shared_ts_grow_node_4(tree: shared_ts_radix_tree, parent_slot: Arr<dsa_pointer>, node: shared_ts_child_ptr, chunk: number): Arr<dsa_pointer> {
  const n4: shared_ts_node_4 = shared_ts_node_4.of(node.local);
  let new16: shared_ts_node_16 = null;
  let insertpos: number = 0;
  let newnode = new shared_ts_child_ptr();
  assignAs(shared_ts_child_ptr, newnode, shared_ts_alloc_node(tree, RT_NODE_KIND_16, RT_CLASS_16_LO));
  new16 = shared_ts_node_16.of(newnode.local);
  shared_ts_copy_common(cloneAs(shared_ts_child_ptr, newnode), cloneAs(shared_ts_child_ptr, node));
  insertpos = shared_ts_node_4_get_insertpos(n4, chunk, RT_FANOUT_4);
  shared_ts_copy_arrays_for_insert(new16.chunks, new16.children, n4.chunks, n4.children, RT_FANOUT_4, insertpos);
  new16.chunks$put(insertpos, chunk);
  new16.$m.setU8(new16.$o + 2 /* base.count */, new16.$m.getU8(new16.$o + 2 /* base.count */) + 1);
  shared_ts_verify_node(new16);
  parent_slot[0] = newnode.alloc;
  shared_ts_free_node(tree, cloneAs(shared_ts_child_ptr, node));
  return subArr(new16.children, insertpos);
}

export function local_ts_grow_node_4(tree: local_ts_radix_tree, parent_slot: Arr<local_ts_node>, node: local_ts_child_ptr, chunk: number): Arr<local_ts_node> {
  const n4: local_ts_node_4 = local_ts_node_4.of(node.local);
  let new16: local_ts_node_16 = null;
  let insertpos: number = 0;
  let newnode = new local_ts_child_ptr();
  newnode.$set(local_ts_alloc_node(tree, RT_NODE_KIND_16, RT_CLASS_16_LO));
  new16 = local_ts_node_16.of(newnode.local);
  local_ts_copy_common(newnode.$clone(), node.$clone());
  insertpos = local_ts_node_4_get_insertpos(n4, chunk, RT_FANOUT_4);
  local_ts_copy_arrays_for_insert(new16.chunks, new16.children, n4.chunks, n4.children, RT_FANOUT_4, insertpos);
  new16.chunks$put(insertpos, chunk);
  new16.$m.setU8(new16.$o + 2 /* base.count */, new16.$m.getU8(new16.$o + 2 /* base.count */) + 1);
  local_ts_verify_node(new16);
  parent_slot[0] = newnode.alloc;
  local_ts_free_node(tree, node.$clone());
  return subArr(new16.children, insertpos);
}

export function shared_ts_add_child_4(tree: shared_ts_radix_tree, node: shared_ts_child_ptr, chunk: number): Arr<dsa_pointer> {
  const n4: shared_ts_node_4 = shared_ts_node_4.of(node.local);
  const count: number = n4.$m.getU8(n4.$o + 2 /* base.count */);
  const insertpos: number = shared_ts_node_4_get_insertpos(n4, chunk, count);
  shared_ts_shift_arrays_for_insert(n4.chunks, n4.children, count, insertpos);
  n4.chunks$put(insertpos, chunk);
  n4.$m.setU8(n4.$o + 2 /* base.count */, n4.$m.getU8(n4.$o + 2 /* base.count */) + 1);
  shared_ts_verify_node(n4);
  return subArr(n4.children, insertpos);
}

export function local_ts_add_child_4(tree: local_ts_radix_tree, node: local_ts_child_ptr, chunk: number): Arr<local_ts_node> {
  const n4: local_ts_node_4 = local_ts_node_4.of(node.local);
  const count: number = n4.$m.getU8(n4.$o + 2 /* base.count */);
  const insertpos: number = local_ts_node_4_get_insertpos(n4, chunk, count);
  local_ts_shift_arrays_for_insert(n4.chunks, n4.children, count, insertpos);
  n4.chunks$put(insertpos, chunk);
  n4.$m.setU8(n4.$o + 2 /* base.count */, n4.$m.getU8(n4.$o + 2 /* base.count */) + 1);
  local_ts_verify_node(n4);
  return subArr(n4.children, insertpos);
}

export function shared_ts_node_insert(tree: shared_ts_radix_tree, parent_slot: Arr<dsa_pointer>, node: shared_ts_child_ptr, chunk: number): Arr<dsa_pointer> {
  const n: shared_ts_node = node.local;
  switch (n.kind) {
    case RT_NODE_KIND_4:
      {
        if (n.count === n.fanout) {
          return shared_ts_grow_node_4(tree, parent_slot, cloneAs(shared_ts_child_ptr, node), chunk);
        }
        return shared_ts_add_child_4(tree, cloneAs(shared_ts_child_ptr, node), chunk);
      }
    case RT_NODE_KIND_16:
      {
        if (n.count === n.fanout) {
          return shared_ts_grow_node_16(tree, parent_slot, cloneAs(shared_ts_child_ptr, node), chunk);
        }
        return shared_ts_add_child_16(tree, cloneAs(shared_ts_child_ptr, node), chunk);
      }
    case RT_NODE_KIND_48:
      {
        if (n.count === n.fanout) {
          return shared_ts_grow_node_48(tree, parent_slot, cloneAs(shared_ts_child_ptr, node), chunk);
        }
        return shared_ts_add_child_48(tree, cloneAs(shared_ts_child_ptr, node), chunk);
      }
    case RT_NODE_KIND_256:
      return shared_ts_add_child_256(tree, cloneAs(shared_ts_child_ptr, node), chunk);
    default:
      abort();
  }
}

export function local_ts_node_insert(tree: local_ts_radix_tree, parent_slot: Arr<local_ts_node>, node: local_ts_child_ptr, chunk: number): Arr<local_ts_node> {
  const n: local_ts_node = node.local;
  switch (n.kind) {
    case RT_NODE_KIND_4:
      {
        if (n.count === n.fanout) {
          return local_ts_grow_node_4(tree, parent_slot, node.$clone(), chunk);
        }
        return local_ts_add_child_4(tree, node.$clone(), chunk);
      }
    case RT_NODE_KIND_16:
      {
        if (n.count === n.fanout) {
          return local_ts_grow_node_16(tree, parent_slot, node.$clone(), chunk);
        }
        return local_ts_add_child_16(tree, node.$clone(), chunk);
      }
    case RT_NODE_KIND_48:
      {
        if (n.count === n.fanout) {
          return local_ts_grow_node_48(tree, parent_slot, node.$clone(), chunk);
        }
        return local_ts_add_child_48(tree, node.$clone(), chunk);
      }
    case RT_NODE_KIND_256:
      return local_ts_add_child_256(tree, node.$clone(), chunk);
    default:
      abort();
  }
}

export function shared_ts_extend_up(tree: shared_ts_radix_tree, key: bigint): void {
  const target_shift: number = shared_ts_key_get_shift(key);
  let shift: number = tree.ctl.start_shift;
  while (shift < target_shift) {
    let n4: shared_ts_node_4 = null;
    let node = new shared_ts_child_ptr();
    assignAs(shared_ts_child_ptr, node, shared_ts_alloc_node(tree, RT_NODE_KIND_4, RT_CLASS_4));
    n4 = shared_ts_node_4.of(node.local);
    n4.$m.setU8(n4.$o + 2 /* base.count */, 1);
    n4.chunks$put(0, 0);
    n4.children$put(0, tree.ctl.root);
    tree.ctl.root = node.alloc;
    shift += RT_SPAN;
  }
  tree.ctl.max_val = shared_ts_shift_get_max_val(target_shift);
  tree.ctl.start_shift = target_shift;
}

export function local_ts_extend_up(tree: local_ts_radix_tree, key: bigint): void {
  const target_shift: number = local_ts_key_get_shift(key);
  let shift: number = tree.ctl.start_shift;
  while (shift < target_shift) {
    let n4: local_ts_node_4 = null;
    let node = new local_ts_child_ptr();
    node.$set(local_ts_alloc_node(tree, RT_NODE_KIND_4, RT_CLASS_4));
    n4 = local_ts_node_4.of(node.local);
    n4.$m.setU8(n4.$o + 2 /* base.count */, 1);
    n4.chunks$put(0, 0);
    n4.children[0] = tree.ctl.root;
    tree.ctl.root = node.alloc;
    shift += RT_SPAN;
  }
  tree.ctl.max_val = local_ts_shift_get_max_val(target_shift);
  tree.ctl.start_shift = target_shift;
}

export function shared_ts_extend_down(tree: shared_ts_radix_tree, parent_slot: Arr<dsa_pointer>, key: bigint, shift: number): Arr<dsa_pointer> {
  let n4: shared_ts_node_4 = null;
  let child = new shared_ts_child_ptr();
  assignAs(shared_ts_child_ptr, child, shared_ts_alloc_node(tree, RT_NODE_KIND_4, RT_CLASS_4));
  parent_slot[0] = child.alloc;
  let node = new shared_ts_child_ptr();
  assignAs(shared_ts_child_ptr, node, child);
  shift -= RT_SPAN;
  while (shift > 0) {
    assignAs(shared_ts_child_ptr, child, shared_ts_alloc_node(tree, RT_NODE_KIND_4, RT_CLASS_4));
    n4 = shared_ts_node_4.of(node.local);
    n4.$m.setU8(n4.$o + 2 /* base.count */, 1);
    n4.chunks$put(0, Number(BigInt.asUintN(8, key >> BigInt(shift & 63) & 255n)));
    n4.children$put(0, child.alloc);
    assignAs(shared_ts_child_ptr, node, child);
    shift -= RT_SPAN;
  }
  n4 = shared_ts_node_4.of(node.local);
  n4.chunks$put(0, Number(BigInt.asUintN(8, key >> 0n & 255n)));
  n4.$m.setU8(n4.$o + 2 /* base.count */, 1);
  return n4.children;
}

export function local_ts_extend_down(tree: local_ts_radix_tree, parent_slot: Arr<local_ts_node>, key: bigint, shift: number): Arr<local_ts_node> {
  let n4: local_ts_node_4 = null;
  let child = new local_ts_child_ptr();
  child.$set(local_ts_alloc_node(tree, RT_NODE_KIND_4, RT_CLASS_4));
  parent_slot[0] = child.alloc;
  let node = new local_ts_child_ptr();
  node.$set(child);
  shift -= RT_SPAN;
  while (shift > 0) {
    child.$set(local_ts_alloc_node(tree, RT_NODE_KIND_4, RT_CLASS_4));
    n4 = local_ts_node_4.of(node.local);
    n4.$m.setU8(n4.$o + 2 /* base.count */, 1);
    n4.chunks$put(0, Number(BigInt.asUintN(8, key >> BigInt(shift & 63) & 255n)));
    n4.children[0] = child.alloc;
    node.$set(child);
    shift -= RT_SPAN;
  }
  n4 = local_ts_node_4.of(node.local);
  n4.chunks$put(0, Number(BigInt.asUintN(8, key >> 0n & 255n)));
  n4.$m.setU8(n4.$o + 2 /* base.count */, 1);
  return n4.children;
}

export function shared_ts_get_slot_recursive(tree: shared_ts_radix_tree, parent_slot: Arr<dsa_pointer>, key: bigint, shift: number, found: Arr<boolean>): Arr<dsa_pointer> {
  let slot: Arr<dsa_pointer> = null;
  const chunk: number = Number(BigInt.asUintN(8, key >> BigInt(shift & 63) & 255n));
  const node = new shared_ts_child_ptr();
  node.alloc = parent_slot[0];
  shared_ts_ptr_set_local(tree, node);
  slot = shared_ts_node_search(node.local, chunk);
  if (slot === null) {
    found[0] = false;
    slot = shared_ts_node_insert(tree, parent_slot, cloneAs(shared_ts_child_ptr, node), chunk);
    if (shift === 0) {
      return slot;
    } else {
      return shared_ts_extend_down(tree, slot, key, shift);
    }
  } else {
    if (shift === 0) {
      found[0] = true;
      return slot;
    } else {
      return shared_ts_get_slot_recursive(tree, slot, key, shift - RT_SPAN, found);
    }
  }
}

export function local_ts_get_slot_recursive(tree: local_ts_radix_tree, parent_slot: Arr<local_ts_node>, key: bigint, shift: number, found: Arr<boolean>): Arr<local_ts_node> {
  let slot: Arr<local_ts_node> = null;
  const chunk: number = Number(BigInt.asUintN(8, key >> BigInt(shift & 63) & 255n));
  const node = new local_ts_child_ptr();
  node.alloc = parent_slot[0];
  local_ts_ptr_set_local(tree, node);
  slot = local_ts_node_search(node.local, chunk);
  if (slot === null) {
    found[0] = false;
    slot = local_ts_node_insert(tree, parent_slot, node.$clone(), chunk);
    if (shift === 0) {
      return slot;
    } else {
      return local_ts_extend_down(tree, slot, key, shift);
    }
  } else {
    if (shift === 0) {
      found[0] = true;
      return slot;
    } else {
      return local_ts_get_slot_recursive(tree, slot, key, shift - RT_SPAN, found);
    }
  }
}

export function shared_ts_set(tree: shared_ts_radix_tree, key: bigint, value_p: BlocktableEntry): boolean {
  let found = [false];
  let slot: Arr<dsa_pointer> = null;
  let value_sz: number = 0;
  have_slot: {
    value_sz = 8 /* words */ + 4 * value_p.$m.getI8(value_p.$o + 1 /* header.nwords */);
    if (key > tree.ctl.max_val) {
      if (tree.ctl.num_keys === 0n) {
        let n4: shared_ts_node_4 = null;
        const start_shift: number = shared_ts_key_get_shift(key);
        const node = new shared_ts_child_ptr();
        node.alloc = tree.ctl.root;
        shared_ts_ptr_set_local(tree, node);
        n4 = shared_ts_node_4.of(node.local);
        n4.$m.setU8(n4.$o + 2 /* base.count */, 1);
        n4.chunks$put(0, Number(BigInt.asUintN(8, key >> BigInt(start_shift & 63) & 255n)));
        slot = shared_ts_extend_down(tree, n4.children, key, start_shift);
        found[0] = false;
        tree.ctl.start_shift = start_shift;
        tree.ctl.max_val = shared_ts_shift_get_max_val(start_shift);
        break have_slot;
      } else {
        shared_ts_extend_up(tree, key);
      }
    }
    slot = shared_ts_get_slot_recursive(tree, refAt(tree.ctl, 24, "u32"), key, tree.ctl.start_shift, found);
  }
  if (shared_ts_value_is_embeddable(value_p)) {
    if (found[0] && !shared_ts_childptr_is_value(slot[0])) {
      shared_ts_free_leaf(tree, slot[0]);
    }
    copyAs(slot, "u32", value_p, "mem", value_sz);
    slot[0] = (slot[0] | 1) >>> 0;
  } else {
    let leaf = new shared_ts_child_ptr();
    if (found[0] && !shared_ts_childptr_is_value(slot[0])) {
      leaf.alloc = slot[0];
      shared_ts_ptr_set_local(tree, leaf);
      if (8 /* words */ + 4 * BlocktableEntry.of(leaf.local).nwords !== value_sz) {
        shared_ts_free_leaf(tree, slot[0]);
        assignAs(shared_ts_child_ptr, leaf, shared_ts_alloc_leaf(tree, value_sz));
        slot[0] = leaf.alloc;
      }
    } else {
      assignAs(shared_ts_child_ptr, leaf, shared_ts_alloc_leaf(tree, value_sz));
      slot[0] = leaf.alloc;
    }
    memcpy(leaf.local, value_p, value_sz);
  }
  if (!found[0]) {
    tree.ctl.num_keys++;
  }
  return found[0];
}

export function local_ts_set(tree: local_ts_radix_tree, key: bigint, value_p: BlocktableEntry): boolean {
  let found = [false];
  let slot: Arr<local_ts_node> = null;
  let value_sz: number = 0;
  have_slot: {
    value_sz = 8 /* words */ + 4 * value_p.$m.getI8(value_p.$o + 1 /* header.nwords */);
    if (key > tree.ctl.max_val) {
      if (tree.ctl.num_keys === 0n) {
        let n4: local_ts_node_4 = null;
        const start_shift: number = local_ts_key_get_shift(key);
        const node = new local_ts_child_ptr();
        node.alloc = tree.ctl.root;
        local_ts_ptr_set_local(tree, node);
        n4 = local_ts_node_4.of(node.local);
        n4.$m.setU8(n4.$o + 2 /* base.count */, 1);
        n4.chunks$put(0, Number(BigInt.asUintN(8, key >> BigInt(start_shift & 63) & 255n)));
        slot = local_ts_extend_down(tree, n4.children, key, start_shift);
        found[0] = false;
        tree.ctl.start_shift = start_shift;
        tree.ctl.max_val = local_ts_shift_get_max_val(start_shift);
        break have_slot;
      } else {
        local_ts_extend_up(tree, key);
      }
    }
    slot = local_ts_get_slot_recursive(tree, tree.ctl.root$, key, tree.ctl.start_shift, found);
  }
  if (local_ts_value_is_embeddable(value_p)) {
    if (found[0] && !local_ts_childptr_is_value(slot[0])) {
      local_ts_free_leaf(tree, slot[0]);
    }
    copyAs(slot, "ptr", value_p, "mem", value_sz);
  } else {
    let leaf = new local_ts_child_ptr();
    if (found[0] && !local_ts_childptr_is_value(slot[0])) {
      leaf.alloc = slot[0];
      local_ts_ptr_set_local(tree, leaf);
      if (8 /* words */ + 4 * BlocktableEntry.of(leaf.local).nwords !== value_sz) {
        local_ts_free_leaf(tree, slot[0]);
        leaf.$set(local_ts_alloc_leaf(tree, value_sz));
        slot[0] = leaf.alloc;
      }
    } else {
      leaf.$set(local_ts_alloc_leaf(tree, value_sz));
      slot[0] = leaf.alloc;
    }
    memcpy(leaf.local, value_p, value_sz);
  }
  if (!found[0]) {
    tree.ctl.num_keys++;
  }
  return found[0];
}

export function local_ts_create(ctx: MemoryContextData): local_ts_radix_tree {
  let tree: local_ts_radix_tree = null;
  tree = new local_ts_radix_tree();
  tree.ctl = new local_ts_radix_tree_control();
  for (let i: number = 0; i < RT_NUM_SIZE_CLASSES; i++) {
    const size_class = local_ts_size_class_info[i].$clone();
    const inner_blocksize: number = 8192 > pg_nextpower2_32(size_class.allocsize * 32 >>> 0) ? 8192 : pg_nextpower2_32(size_class.allocsize * 32 >>> 0);
    tree.node_slabs[i] = SlabContextCreate(ctx, size_class.name, inner_blocksize, size_class.allocsize);
  }
  tree.leaf_context = ctx;
  let rootnode = new local_ts_child_ptr();
  rootnode.$set(local_ts_alloc_node(tree, RT_NODE_KIND_4, RT_CLASS_4));
  tree.ctl.root = rootnode.alloc;
  tree.ctl.start_shift = 0;
  tree.ctl.max_val = local_ts_shift_get_max_val(0);
  return tree;
}

export function shared_ts_create(dsa: dsa_area, tranche_id: number): shared_ts_radix_tree {
  let tree: shared_ts_radix_tree = null;
  let dp: dsa_pointer = 0;
  tree = new shared_ts_radix_tree();
  tree.dsa = dsa;
  dp = dsa_allocate_extended(dsa, shared_ts_radix_tree_control.$size, 0x4);
  tree.ctl = shared_ts_radix_tree_control.of(dsa_get_address(dsa, dp));
  tree.ctl.handle = dp;
  tree.ctl.magic = RT_RADIX_TREE_MAGIC;
  LWLockInitialize(tree.ctl.lock, tranche_id);
  let rootnode = new shared_ts_child_ptr();
  assignAs(shared_ts_child_ptr, rootnode, shared_ts_alloc_node(tree, RT_NODE_KIND_4, RT_CLASS_4));
  tree.ctl.root = rootnode.alloc;
  tree.ctl.start_shift = 0;
  tree.ctl.max_val = shared_ts_shift_get_max_val(0);
  return tree;
}

export function shared_ts_attach(dsa: dsa_area, handle: number): shared_ts_radix_tree {
  let tree: shared_ts_radix_tree = null;
  let control: dsa_pointer = 0;
  tree = new shared_ts_radix_tree();
  control = handle;
  tree.dsa = dsa;
  tree.ctl = shared_ts_radix_tree_control.of(dsa_get_address(dsa, control));
  return tree;
}

export function shared_ts_detach(tree: shared_ts_radix_tree): void {
  pfree(tree);
}

export function shared_ts_get_handle(tree: shared_ts_radix_tree): number {
  return tree.ctl.handle;
}

export function shared_ts_lock_exclusive(tree: shared_ts_radix_tree): void {
  LWLockAcquire(tree.ctl.lock, LW_EXCLUSIVE);
}

export function shared_ts_lock_share(tree: shared_ts_radix_tree): void {
  LWLockAcquire(tree.ctl.lock, LW_SHARED);
}

export function shared_ts_unlock(tree: shared_ts_radix_tree): void {
  LWLockRelease(tree.ctl.lock);
}

export function shared_ts_free_recurse(tree: shared_ts_radix_tree, ptr: dsa_pointer, shift: number): void {
  check_stack_depth();
  const node = new shared_ts_child_ptr();
  node.alloc = ptr;
  shared_ts_ptr_set_local(tree, node);
  switch (node.local.kind) {
    case RT_NODE_KIND_4:
      {
        const n4: shared_ts_node_4 = shared_ts_node_4.of(node.local);
        for (let i: number = 0; i < n4.$m.getU8(n4.$o + 2 /* base.count */); i++) {
          const child: dsa_pointer = n4.children$at(i);
          if (shift > 0) {
            shared_ts_free_recurse(tree, child, shift - RT_SPAN);
          } else if (!shared_ts_childptr_is_value(child)) {
            dsa_free(tree.dsa, child);
          }
        }
        break;
      }
    case RT_NODE_KIND_16:
      {
        const n16: shared_ts_node_16 = shared_ts_node_16.of(node.local);
        for (let i: number = 0; i < n16.$m.getU8(n16.$o + 2 /* base.count */); i++) {
          const child: dsa_pointer = n16.children$at(i);
          if (shift > 0) {
            shared_ts_free_recurse(tree, child, shift - RT_SPAN);
          } else if (!shared_ts_childptr_is_value(child)) {
            dsa_free(tree.dsa, child);
          }
        }
        break;
      }
    case RT_NODE_KIND_48:
      {
        const n48: shared_ts_node_48 = shared_ts_node_48.of(node.local);
        for (let i: number = 0; i < RT_NODE_MAX_SLOTS; i++) {
          let child: dsa_pointer = 0;
          if (!shared_ts_node_48_is_chunk_used(n48, i & 0xff)) {
            continue;
          }
          child = shared_ts_node_48_get_child(n48, i & 0xff)[0];
          if (shift > 0) {
            shared_ts_free_recurse(tree, child, shift - RT_SPAN);
          } else if (!shared_ts_childptr_is_value(child)) {
            dsa_free(tree.dsa, child);
          }
        }
        break;
      }
    case RT_NODE_KIND_256:
      {
        const n256: shared_ts_node_256 = shared_ts_node_256.of(node.local);
        for (let i: number = 0; i < RT_NODE_MAX_SLOTS; i++) {
          let child: dsa_pointer = 0;
          if (!shared_ts_node_256_is_chunk_used(n256, i & 0xff)) {
            continue;
          }
          child = shared_ts_node_256_get_child(n256, i & 0xff)[0];
          if (shift > 0) {
            shared_ts_free_recurse(tree, child, shift - RT_SPAN);
          } else if (!shared_ts_childptr_is_value(child)) {
            dsa_free(tree.dsa, child);
          }
        }
        break;
      }
  }
  dsa_free(tree.dsa, ptr);
}

export function shared_ts_free(tree: shared_ts_radix_tree): void {
  shared_ts_free_recurse(tree, tree.ctl.root, tree.ctl.start_shift);
  tree.ctl.magic = 0;
  dsa_free(tree.dsa, tree.ctl.handle);
  pfree(tree);
}

export function local_ts_free(tree: local_ts_radix_tree): void {
  MemoryContextReset(tree.leaf_context);
  pfree(tree.ctl);
  pfree(tree);
}

export function shared_ts_begin_iterate(tree: shared_ts_radix_tree): shared_ts_iter {
  let iter: shared_ts_iter = null;
  iter = new shared_ts_iter();
  iter.tree = tree;
  const root = new shared_ts_child_ptr();
  root.alloc = iter.tree.ctl.root;
  shared_ts_ptr_set_local(tree, root);
  iter.top_level = Math.trunc(iter.tree.ctl.start_shift / RT_SPAN);
  iter.cur_level = iter.top_level;
  assignAs(shared_ts_child_ptr, iter.node_iters[iter.cur_level], root);
  iter.node_iters[iter.cur_level].idx = 0;
  return iter;
}

export function local_ts_begin_iterate(tree: local_ts_radix_tree): local_ts_iter {
  let iter: local_ts_iter = null;
  iter = new local_ts_iter();
  iter.tree = tree;
  const root = new local_ts_child_ptr();
  root.alloc = iter.tree.ctl.root;
  local_ts_ptr_set_local(tree, root);
  iter.top_level = Math.trunc(iter.tree.ctl.start_shift / RT_SPAN);
  iter.cur_level = iter.top_level;
  iter.node_iters[iter.cur_level].node.$set(root);
  iter.node_iters[iter.cur_level].idx = 0;
  return iter;
}

export function shared_ts_node_iterate_next(iter: shared_ts_iter, level: number): Arr<dsa_pointer> {
  let key_chunk: number = 0;
  let node_iter: shared_ts_node_iter = null;
  let slot: Arr<dsa_pointer> = null;
  node_iter = iter.node_iters[level];
  let node = new shared_ts_child_ptr();
  assignAs(shared_ts_child_ptr, node, node_iter);
  switch (node.local.kind) {
    case RT_NODE_KIND_4:
      {
        const n4: shared_ts_node_4 = shared_ts_node_4.of(node.local);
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
        const n16: shared_ts_node_16 = shared_ts_node_16.of(node.local);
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
        const n48: shared_ts_node_48 = shared_ts_node_48.of(node.local);
        let chunk: number = 0;
        for (chunk = node_iter.idx; chunk < RT_NODE_MAX_SLOTS; chunk++) {
          if (shared_ts_node_48_is_chunk_used(n48, chunk & 0xff)) {
            break;
          }
        }
        if (chunk >= RT_NODE_MAX_SLOTS) {
          return null;
        }
        slot = shared_ts_node_48_get_child(n48, chunk & 0xff);
        key_chunk = chunk & 0xff;
        node_iter.idx = chunk + 1;
        break;
      }
    case RT_NODE_KIND_256:
      {
        const n256: shared_ts_node_256 = shared_ts_node_256.of(node.local);
        let chunk: number = 0;
        for (chunk = node_iter.idx; chunk < RT_NODE_MAX_SLOTS; chunk++) {
          if (shared_ts_node_256_is_chunk_used(n256, chunk & 0xff)) {
            break;
          }
        }
        if (chunk >= RT_NODE_MAX_SLOTS) {
          return null;
        }
        slot = shared_ts_node_256_get_child(n256, chunk & 0xff);
        key_chunk = chunk & 0xff;
        node_iter.idx = chunk + 1;
        break;
      }
  }
  iter.key = iter.key & BigInt.asUintN(64, ~BigInt.asUintN(64, 255n << BigInt(level * RT_SPAN & 63)));
  iter.key = iter.key | BigInt.asUintN(64, BigInt(key_chunk) << BigInt(level * RT_SPAN & 63));
  return slot;
}

export function local_ts_node_iterate_next(iter: local_ts_iter, level: number): Arr<local_ts_node> {
  let key_chunk: number = 0;
  let node_iter: local_ts_node_iter = null;
  let slot: Arr<local_ts_node> = null;
  node_iter = iter.node_iters[level];
  let node = new local_ts_child_ptr();
  node.$set(node_iter.node);
  switch (node.local.kind) {
    case RT_NODE_KIND_4:
      {
        const n4: local_ts_node_4 = local_ts_node_4.of(node.local);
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
        const n16: local_ts_node_16 = local_ts_node_16.of(node.local);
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
        const n48: local_ts_node_48 = local_ts_node_48.of(node.local);
        let chunk: number = 0;
        for (chunk = node_iter.idx; chunk < RT_NODE_MAX_SLOTS; chunk++) {
          if (local_ts_node_48_is_chunk_used(n48, chunk & 0xff)) {
            break;
          }
        }
        if (chunk >= RT_NODE_MAX_SLOTS) {
          return null;
        }
        slot = local_ts_node_48_get_child(n48, chunk & 0xff);
        key_chunk = chunk & 0xff;
        node_iter.idx = chunk + 1;
        break;
      }
    case RT_NODE_KIND_256:
      {
        const n256: local_ts_node_256 = local_ts_node_256.of(node.local);
        let chunk: number = 0;
        for (chunk = node_iter.idx; chunk < RT_NODE_MAX_SLOTS; chunk++) {
          if (local_ts_node_256_is_chunk_used(n256, chunk & 0xff)) {
            break;
          }
        }
        if (chunk >= RT_NODE_MAX_SLOTS) {
          return null;
        }
        slot = local_ts_node_256_get_child(n256, chunk & 0xff);
        key_chunk = chunk & 0xff;
        node_iter.idx = chunk + 1;
        break;
      }
  }
  iter.key = iter.key & BigInt.asUintN(64, ~BigInt.asUintN(64, 255n << BigInt(level * RT_SPAN & 63)));
  iter.key = iter.key | BigInt.asUintN(64, BigInt(key_chunk) << BigInt(level * RT_SPAN & 63));
  return slot;
}

export function shared_ts_iterate_next(iter: shared_ts_iter, key_p: Arr<bigint>): BlocktableEntry {
  let slot: Arr<dsa_pointer> = null;
  while (iter.cur_level <= iter.top_level) {
    slot = shared_ts_node_iterate_next(iter, iter.cur_level);
    const node = new shared_ts_child_ptr();
    if (iter.cur_level === 0 && slot !== null) {
      key_p[0] = iter.key;
      node.alloc = slot[0];
      if (shared_ts_childptr_is_value(slot[0])) {
        return BlocktableEntry.of(bytesOf(slot, "u32"));
      } else {
        shared_ts_ptr_set_local(iter.tree, node);
        return BlocktableEntry.of(node.local);
      }
    }
    if (slot !== null) {
      node.alloc = slot[0];
      shared_ts_ptr_set_local(iter.tree, node);
      iter.cur_level--;
      assignAs(shared_ts_child_ptr, iter.node_iters[iter.cur_level], node);
      iter.node_iters[iter.cur_level].idx = 0;
    } else {
      iter.cur_level++;
    }
  }
  return null;
}

export function local_ts_iterate_next(iter: local_ts_iter, key_p: Arr<bigint>): BlocktableEntry {
  let slot: Arr<local_ts_node> = null;
  while (iter.cur_level <= iter.top_level) {
    slot = local_ts_node_iterate_next(iter, iter.cur_level);
    const node = new local_ts_child_ptr();
    if (iter.cur_level === 0 && slot !== null) {
      key_p[0] = iter.key;
      node.alloc = slot[0];
      if (local_ts_childptr_is_value(slot[0])) {
        return BlocktableEntry.of(bytesOf(slot, "ptr"));
      } else {
        local_ts_ptr_set_local(iter.tree, node);
        return BlocktableEntry.of(node.local);
      }
    }
    if (slot !== null) {
      node.alloc = slot[0];
      local_ts_ptr_set_local(iter.tree, node);
      iter.cur_level--;
      iter.node_iters[iter.cur_level].node.$set(node);
      iter.node_iters[iter.cur_level].idx = 0;
    } else {
      iter.cur_level++;
    }
  }
  return null;
}

export function shared_ts_end_iterate(iter: shared_ts_iter): void {
  pfree(iter);
}

export function local_ts_end_iterate(iter: local_ts_iter): void {
  pfree(iter);
}

export function shared_ts_memory_usage(tree: shared_ts_radix_tree): bigint {
  let total: number = 0;
  total = dsa_get_total_size(tree.dsa);
  return BigInt(total);
}

export function local_ts_memory_usage(tree: local_ts_radix_tree): bigint {
  let total: number = 0;
  total = MemoryContextMemAllocated(tree.leaf_context, true);
  return BigInt(total);
}

export function shared_ts_verify_node(node: shared_ts_node): void {

}

export function local_ts_verify_node(node: local_ts_node): void {

}

// number of active words for a page:

// number of offsets we can store in the header of a BlocktableEntry

// This is named similarly to PagetableEntry in tidbitmap.c
// because the two have a similar function.

// We need to position this member to reserve space for the backing
// radix tree to tag the lowest bit when struct 'header' is stored
// inside a pointer or DSA pointer.

// We can store a small number of offsets here to avoid wasting space
// with a sparse bitmap.

// We don't expect any padding space here, but to be cautious, code
// creating new entries should zero out space up to 'words'.

// The type of 'nwords' limits the max number of words in the 'words' array.
// This computes the max offset we can actually store in the bitmap. In
// practice, it's almost always the same as MaxOffsetNumber.

// Per-backend state for a TidStore

// MemoryContext for the radix tree when using local memory, NULL for
// shared memory

// Storage for TIDs. Use either one depending on TidStoreIsShared()

// DSA area for TidStore if using shared memory

// Iterator for TidStore

// iterator of radix tree. Use either one depending on TidStoreIsShared()

// output for the caller

/**
 * Create a TidStore. The TidStore will live in the memory context that is
 * CurrentMemoryContext at the time of this call. The TID storage, backed
 * by a radix tree, will live in its child memory context, rt_context.
 *
 * "max_bytes" is not an internally-enforced limit; it is used only as a
 * hint to cap the memory block size of the memory context for TID storage.
 * This reduces space wastage due to over-allocation. If the caller wants to
 * monitor memory usage, it must compare its limit with the value reported
 * by TidStoreMemoryUsage().
 */
export function TidStoreCreateLocal(max_bytes: number, insert_only: boolean): TidStore {
  let ts: TidStore = null;
  const initBlockSize: number = ALLOCSET_DEFAULT_INITSIZE;
  const minContextSize: number = ALLOCSET_DEFAULT_MINSIZE;
  let maxBlockSize: number = ALLOCSET_DEFAULT_MAXSIZE;
  ts = new TidStore();
  // choose the maxBlockSize to be no larger than 1/16 of max_bytes
  while (16 * maxBlockSize > max_bytes) {
    maxBlockSize = shr64(maxBlockSize, 1);
  }
  if (maxBlockSize < ALLOCSET_DEFAULT_INITSIZE) {
    maxBlockSize = ALLOCSET_DEFAULT_INITSIZE;
  }
  // Create a memory context for the TID storage
  if (insert_only) {
    ts.rt_context = BumpContextCreate(CurrentMemoryContext, $("TID storage"), minContextSize, initBlockSize, maxBlockSize);
  } else {
    ts.rt_context = AllocSetContextCreateInternal(CurrentMemoryContext, $("TID storage"), minContextSize, initBlockSize, maxBlockSize);
  }
  ts.tree.local = local_ts_create(ts.rt_context);
  return ts;
}

/**
 * Similar to TidStoreCreateLocal() but create a shared TidStore on a
 * DSA area.
 *
 * The returned object is allocated in backend-local memory.
 */
export function TidStoreCreateShared(max_bytes: number, tranche_id: number): TidStore {
  let ts: TidStore = null;
  let area: dsa_area = null;
  let dsa_init_size: number = DSA_DEFAULT_INIT_SEGMENT_SIZE;
  let dsa_max_size: number = DSA_MAX_SEGMENT_SIZE;
  ts = new TidStore();
  // Choose the initial and maximum DSA segment sizes to be no longer than
  // 1/8 of max_bytes.
  while (8 * dsa_max_size > max_bytes) {
    dsa_max_size = shr64(dsa_max_size, 1);
  }
  if (dsa_max_size < DSA_MIN_SEGMENT_SIZE) {
    dsa_max_size = DSA_MIN_SEGMENT_SIZE;
  }
  if (dsa_init_size > dsa_max_size) {
    dsa_init_size = dsa_max_size;
  }
  area = dsa_create_ext(tranche_id, dsa_init_size, dsa_max_size);
  ts.tree.shared = shared_ts_create(area, tranche_id);
  ts.area = area;
  return ts;
}

/**
 * Attach to the shared TidStore. 'area_handle' is the DSA handle where
 * the TidStore is created. 'handle' is the dsa_pointer returned by
 * TidStoreGetHandle(). The returned object is allocated in backend-local
 * memory using the CurrentMemoryContext.
 */
export function TidStoreAttach(area_handle: dsa_handle, handle: dsa_pointer): TidStore {
  let ts: TidStore = null;
  let area: dsa_area = null;
  // create per-backend state
  ts = new TidStore();
  area = dsa_attach(area_handle);
  // Find the shared radix tree
  ts.tree.shared = shared_ts_attach(area, handle);
  ts.area = area;
  return ts;
}

/**
 * Detach from a TidStore. This also detaches from radix tree and frees
 * the backend-local resources.
 */
export function TidStoreDetach(ts: TidStore): void {
  shared_ts_detach(ts.tree.shared);
  dsa_detach(ts.area);
  pfree(ts);
}

/**
 * Lock support functions.
 *
 * We can use the radix tree's lock for shared TidStore as the data we
 * need to protect is only the shared radix tree.
 */
export function TidStoreLockExclusive(ts: TidStore): void {
  if (ts.area !== null) {
    shared_ts_lock_exclusive(ts.tree.shared);
  }
}

export function TidStoreLockShare(ts: TidStore): void {
  if (ts.area !== null) {
    shared_ts_lock_share(ts.tree.shared);
  }
}

export function TidStoreUnlock(ts: TidStore): void {
  if (ts.area !== null) {
    shared_ts_unlock(ts.tree.shared);
  }
}

/**
 * Destroy a TidStore, returning all memory.
 *
 * Note that the caller must be certain that no other backend will attempt to
 * access the TidStore before calling this function. Other backend must
 * explicitly call TidStoreDetach() to free up backend-local memory associated
 * with the TidStore. The backend that calls TidStoreDestroy() must not call
 * TidStoreDetach().
 */
export function TidStoreDestroy(ts: TidStore): void {
  // Destroy underlying radix tree
  if (ts.area !== null) {
    shared_ts_free(ts.tree.shared);
    dsa_detach(ts.area);
  } else {
    local_ts_free(ts.tree.local);
    MemoryContextDelete(ts.rt_context);
  }
  pfree(ts);
}

/**
 * Create or replace an entry for the given block and array of offsets.
 *
 * NB: This function is designed and optimized for vacuum's heap scanning
 * phase, so has some limitations:
 *
 * - The offset numbers "offsets" must be sorted in ascending order.
 * - If the block number already exists, the entry will be replaced --
 *  there is no way to add or remove offsets from an entry.
 */
export function TidStoreSetBlockOffsets(ts: TidStore, blkno: BlockNumber, offsets: Arr<OffsetNumber>, num_offsets: number): void {
  const data = Anon_tidstore_c_348.alloc();
  const page: BlocktableEntry = BlocktableEntry.of(data.data);
  let word_: bitmapword = 0;
  let wordnum: number = 0;
  let next_word_threshold: number = 0;
  let idx: number = 0;
  // Check if the given offset numbers are ordered
  for (let i: number = 1; i < num_offsets; i++) {
  }
  memset(page, 0, 8 /* words */);
  if (num_offsets <= NUM_FULL_OFFSETS) {
    for (let i: number = 0; i < num_offsets; i++) {
      const off: OffsetNumber = offsets[i];
      // safety check to ensure we don't overrun bit array bounds
      if (off === InvalidOffsetNumber || off > MAX_OFFSET_IN_BITMAP) {
        throw elog(21, $c, 375, 'TidStoreSetBlockOffsets')("tuple offset out of range: %u", off);
      }
      page.full_offsets$put(i, off);
    }
    page.$m.setI8(page.$o + 1 /* header.nwords */, 0);
  } else {
    for (wordnum = 0, next_word_threshold = BITS_PER_BITMAPWORD; wordnum <= Math.trunc(offsets[num_offsets - 1] / 32); wordnum++, next_word_threshold += BITS_PER_BITMAPWORD) {
      word_ = 0;
      while (idx < num_offsets) {
        const off: OffsetNumber = offsets[idx];
        // safety check to ensure we don't overrun bit array bounds
        if (off === InvalidOffsetNumber || off > MAX_OFFSET_IN_BITMAP) {
          throw elog(21, $c, 396, 'TidStoreSetBlockOffsets')("tuple offset out of range: %u", off);
        }
        if (off >= next_word_threshold) {
          break;
        }
        word_ = (word_ | (1 << off % 32) >>> 0) >>> 0;
        idx++;
      }
      // write out offset bitmap for this wordnum
      page.words$put(wordnum, word_);
    }
    page.$m.setI8(page.$o + 1 /* header.nwords */, toInt8(wordnum));
  }
  if (ts.area !== null) {
    shared_ts_set(ts.tree.shared, BigInt(blkno), page);
  } else {
    local_ts_set(ts.tree.local, BigInt(blkno), page);
  }
}

/** Return true if the given TID is present in the TidStore */
export function TidStoreIsMember(ts: TidStore, tid: ItemPointerData): boolean {
  let wordnum: number = 0;
  let bitnum: number = 0;
  let page: BlocktableEntry = null;
  const blk: BlockNumber = ItemPointerGetBlockNumber(tid);
  const off: OffsetNumber = ItemPointerGetOffsetNumber(tid);
  if (ts.area !== null) {
    page = shared_ts_find(ts.tree.shared, BigInt(blk));
  } else {
    page = local_ts_find(ts.tree.local, BigInt(blk));
  }
  // no entry for the blk
  if (page === null) {
    return false;
  }
  if (page.$m.getI8(page.$o + 1 /* header.nwords */) === 0) {
    // we have offsets in the header
    for (let i: number = 0; i < NUM_FULL_OFFSETS; i++) {
      if (page.full_offsets$at(i) === off) {
        return true;
      }
    }
    return false;
  } else {
    wordnum = Math.trunc(off / 32);
    bitnum = off % 32;
    // no bitmap for the off
    if (wordnum >= page.$m.getI8(page.$o + 1 /* header.nwords */)) {
      return false;
    }
    return (page.words$at(wordnum) & (1 << bitnum) >>> 0) >>> 0 !== 0;
  }
}

/**
 * Prepare to iterate through a TidStore.
 *
 * The TidStoreIter struct is created in the caller's memory context, and it
 * will be freed in TidStoreEndIterate.
 *
 * The caller is responsible for locking TidStore until the iteration is
 * finished.
 */
export function TidStoreBeginIterate(ts: TidStore): TidStoreIter {
  let iter: TidStoreIter = null;
  iter = new TidStoreIter();
  iter.ts = ts;
  if (ts.area !== null) {
    iter.tree_iter.shared = shared_ts_begin_iterate(ts.tree.shared);
  } else {
    iter.tree_iter.local = local_ts_begin_iterate(ts.tree.local);
  }
  return iter;
}

/**
 * Return a result that contains the next block number and that can be used to
 * obtain the set of offsets by calling TidStoreGetBlockOffsets().  The result
 * is copyable.
 */
export function TidStoreIterateNext(iter: TidStoreIter): TidStoreIterResult {
  const key = [0n];
  let page: BlocktableEntry = null;
  if (iter.ts.area !== null) {
    page = shared_ts_iterate_next(iter.tree_iter.shared, key);
  } else {
    page = local_ts_iterate_next(iter.tree_iter.local, key);
  }
  if (page === null) {
    return null;
  }
  iter.output.blkno = Number(BigInt.asUintN(32, key[0]));
  iter.output.internal_page = page;
  return iter.output;
}

/**
 * Finish the iteration on TidStore.
 *
 * The caller is responsible for releasing any locks.
 */
export function TidStoreEndIterate(iter: TidStoreIter): void {
  if (iter.ts.area !== null) {
    shared_ts_end_iterate(iter.tree_iter.shared);
  } else {
    local_ts_end_iterate(iter.tree_iter.local);
  }
  pfree(iter);
}

/** Return the memory usage of TidStore. */
export function TidStoreMemoryUsage(ts: TidStore): number {
  if (ts.area !== null) {
    return Number(shared_ts_memory_usage(ts.tree.shared));
  } else {
    return Number(local_ts_memory_usage(ts.tree.local));
  }
}

/** Return the DSA area where the TidStore lives. */
export function TidStoreGetDSA(ts: TidStore): dsa_area {
  return ts.area;
}

export function TidStoreGetHandle(ts: TidStore): dsa_pointer {
  return shared_ts_get_handle(ts.tree.shared);
}

/**
 * Given a TidStoreIterResult returned by TidStoreIterateNext(), extract the
 * offset numbers.  Returns the number of offsets filled in, if <=
 * max_offsets.  Otherwise, fills in as much as it can in the given space, and
 * returns the size of the buffer that would be needed.
 */
export function TidStoreGetBlockOffsets(result: TidStoreIterResult, offsets: Arr<OffsetNumber>, max_offsets: number): number {
  const page: BlocktableEntry = BlocktableEntry.of(result.internal_page);
  let num_offsets: number = 0;
  let wordnum: number = 0;
  if (page.$m.getI8(page.$o + 1 /* header.nwords */) === 0) {
    // we have offsets in the header
    for (let i: number = 0; i < NUM_FULL_OFFSETS; i++) {
      if (page.full_offsets$at(i) !== InvalidOffsetNumber) {
        if (num_offsets < max_offsets) {
          offsets[num_offsets] = page.full_offsets$at(i);
        }
        num_offsets++;
      }
    }
  } else {
    for (wordnum = 0; wordnum < page.$m.getI8(page.$o + 1 /* header.nwords */); wordnum++) {
      let w: bitmapword = page.words$at(wordnum);
      let off: number = wordnum * BITS_PER_BITMAPWORD;
      while (w !== 0) {
        if (w & 1) {
          if (num_offsets < max_offsets) {
            offsets[num_offsets] = off & 0xffff;
          }
          num_offsets++;
        }
        off++;
        w = w >>> 1;
      }
    }
  }
  return num_offsets;
}
