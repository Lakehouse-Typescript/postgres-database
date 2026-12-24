import { HeapTupleData } from '../access/htup.ts';
import { ItemPointerData } from '../storage/itemptr.ts';
import { Arr, Datum, Layout, Ptr, Struct, bare, elemAt, fieldBox, memset } from '../../runtime/c.ts';
import { SlotReader } from '../../runtime/reader.ts';
import type { AttrNumber } from '../access/attnum.ts';
import type { MinimalTupleData } from '../access/htup_details.ts';
import type { TupleDescData } from '../access/tupdesc.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { NodeTag } from '../nodes/nodes.ts';
import type { Oid } from '../postgres_ext.ts';
import type { Buffer } from '../storage/buf.ts';

export const TTS_FLAG_EMPTY = 2;
export const TTS_FLAG_SHOULDFREE = 4;
export const TTS_FLAGS_TRANSIENT = 6;
export const TTS_FLAG_FIXED = 16;
export const TTS_FLAG_OBEYS_NOT_NULL_CONSTRAINTS = 8;

/** base tuple table slot type */
export class TupleTableSlot extends Struct {
  type: NodeTag = 0;
  /** Boolean states */
  tts_flags: number = 0;
  /** # of valid values in tts_values */
  tts_nvalid: AttrNumber = 0;
  /** Readers for the first columns and for those after them, see src/runtime/reader.ts. */
  first$: SlotReader = null;
  rest$: SlotReader = null;
  /** implementation of slot */
  tts_ops$v: TupleTableSlotOps = null;
  tts_ops$p: Arr<TupleTableSlotOps> = null;
  get tts_ops(): TupleTableSlotOps { const p = this.tts_ops$p; return p === null ? this.tts_ops$v : p[0]; }
  set tts_ops(v: TupleTableSlotOps) { const p = this.tts_ops$p; if (p === null) this.tts_ops$v = v; else p[0] = v; }
  get tts_ops$(): Arr<TupleTableSlotOps> { return (this.tts_ops$p ??= fieldBox(this.tts_ops$v, "ptr")); }
  /** slot's tuple descriptor */
  tts_tupleDescriptor: TupleDescData = null;
  /** current per-attribute values */
  tts_values: Arr<Datum> = null;
  tts_isnull: Arr<boolean> = null;
  tts_first_nonguaranteed: number = 0;
  /** slot itself is in this context */
  tts_mcxt: MemoryContextData = null;
  /** stored tuple's tid */
  tts_tid: ItemPointerData = ItemPointerData.alloc();
  /** table oid of tuple */
  tts_tableOid: Oid = 0;
  $copy(s: any): void { this.type = s.type; this.tts_flags = s.tts_flags; this.tts_nvalid = s.tts_nvalid; this.tts_ops = s.tts_ops; this.tts_tupleDescriptor = s.tts_tupleDescriptor; this.tts_values = s.tts_values; this.tts_isnull = s.tts_isnull; this.tts_first_nonguaranteed = s.tts_first_nonguaranteed; this.tts_mcxt = s.tts_mcxt; this.tts_tid.$set(s.tts_tid); this.tts_tableOid = s.tts_tableOid; }
  $clear(): void { this.type = 0; this.tts_flags = 0; this.tts_nvalid = 0; this.tts_ops = null; this.tts_tupleDescriptor = null; this.tts_values = null; this.tts_isnull = null; this.tts_first_nonguaranteed = 0; this.tts_mcxt = null; memset(this.tts_tid, 0, ItemPointerData.$size); this.tts_tableOid = 0; }
  static at(p: TupleTableSlot, i: number): TupleTableSlot { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["type", 0, "e32", 0], ["tts_flags", 4, "u16", 0], ["tts_nvalid", 6, "i16", 0], ["tts_ops", 8, "ptr", 0], ["tts_tupleDescriptor", 16, "ptr", 0], ["tts_values", 24, "ptr", 0], ["tts_isnull", 32, "ptr", 0], ["tts_first_nonguaranteed", 40, "i32", 0], ["tts_mcxt", 48, "ptr", 0], ["tts_tid", 56, "mem", 0, () => ItemPointerData], ["tts_tableOid", 64, "u32", 0]];
}

/** routines for a TupleTableSlot implementation */
export class TupleTableSlotOps extends Struct {
  base_slot_size: number = 0;
  init: (a0: TupleTableSlot) => void = null;
  release: (a0: TupleTableSlot) => void = null;
  clear: (a0: TupleTableSlot) => void = null;
  getsomeattrs: (a0: TupleTableSlot, a1: number) => void = null;
  getsysattr: (a0: TupleTableSlot, a1: number, a2: Arr<boolean>) => Datum = null;
  is_current_xact_tuple: (a0: TupleTableSlot) => boolean = null;
  materialize: (a0: TupleTableSlot) => void = null;
  copyslot: (a0: TupleTableSlot, a1: TupleTableSlot) => void = null;
  get_heap_tuple: (a0: TupleTableSlot) => HeapTupleData = null;
  get_minimal_tuple: (a0: TupleTableSlot) => MinimalTupleData = null;
  copy_heap_tuple: (a0: TupleTableSlot) => HeapTupleData = null;
  copy_minimal_tuple: (a0: TupleTableSlot, a1: number) => MinimalTupleData = null;
  $copy(s: any): void { this.base_slot_size = s.base_slot_size; this.init = s.init; this.release = s.release; this.clear = s.clear; this.getsomeattrs = s.getsomeattrs; this.getsysattr = s.getsysattr; this.is_current_xact_tuple = s.is_current_xact_tuple; this.materialize = s.materialize; this.copyslot = s.copyslot; this.get_heap_tuple = s.get_heap_tuple; this.get_minimal_tuple = s.get_minimal_tuple; this.copy_heap_tuple = s.copy_heap_tuple; this.copy_minimal_tuple = s.copy_minimal_tuple; }
  $clear(): void { this.base_slot_size = 0; this.init = null; this.release = null; this.clear = null; this.getsomeattrs = null; this.getsysattr = null; this.is_current_xact_tuple = null; this.materialize = null; this.copyslot = null; this.get_heap_tuple = null; this.get_minimal_tuple = null; this.copy_heap_tuple = null; this.copy_minimal_tuple = null; }
  static at(p: TupleTableSlotOps, i: number): TupleTableSlotOps { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["base_slot_size", 0, "un64", 0], ["init", 8, "ptr", 0], ["release", 16, "ptr", 0], ["clear", 24, "ptr", 0], ["getsomeattrs", 32, "ptr", 0], ["getsysattr", 40, "ptr", 0], ["is_current_xact_tuple", 48, "ptr", 0], ["materialize", 56, "ptr", 0], ["copyslot", 64, "ptr", 0], ["get_heap_tuple", 72, "ptr", 0], ["get_minimal_tuple", 80, "ptr", 0], ["copy_heap_tuple", 88, "ptr", 0], ["copy_minimal_tuple", 96, "ptr", 0]];
}

export class VirtualTupleTableSlot extends bare(TupleTableSlot) {
  /** data for materialized slots */
  data: Ptr = null;
  constructor() { super(); this.type = 0; this.tts_flags = 0; this.tts_nvalid = 0; this.tts_ops$v = null; this.tts_ops$p = null; this.tts_tupleDescriptor = null; this.tts_values = null; this.tts_isnull = null; this.tts_first_nonguaranteed = 0; this.tts_mcxt = null; this.tts_tid = ItemPointerData.alloc(); this.tts_tableOid = 0; }
  $copy(s: any): void { super.$copy(s); this.data = s.data; }
  $clear(): void { super.$clear(); this.data = null; }
  static at(p: VirtualTupleTableSlot, i: number): VirtualTupleTableSlot { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["data", 72, "ptr", 0]];
}

export class HeapTupleTableSlot extends bare(TupleTableSlot) {
  /** physical tuple */
  tuple: HeapTupleData = null;
  /** saved state for slot_deform_heap_tuple */
  off$v: number = 0;
  off$p: Arr<number> = null;
  get off(): number { const p = this.off$p; return p === null ? this.off$v : p[0]; }
  set off(v: number) { const p = this.off$p; if (p === null) this.off$v = v; else p[0] = v; }
  get off$(): Arr<number> { return (this.off$p ??= fieldBox(this.off$v, "u32")); }
  /** optional workspace for storing tuple */
  tupdata: HeapTupleData = new HeapTupleData();
  constructor() { super(); this.type = 0; this.tts_flags = 0; this.tts_nvalid = 0; this.tts_ops$v = null; this.tts_ops$p = null; this.tts_tupleDescriptor = null; this.tts_values = null; this.tts_isnull = null; this.tts_first_nonguaranteed = 0; this.tts_mcxt = null; this.tts_tid = ItemPointerData.alloc(); this.tts_tableOid = 0; }
  $copy(s: any): void { super.$copy(s); this.tuple = s.tuple; this.off = s.off; this.tupdata.$set(s.tupdata); }
  $clear(): void { super.$clear(); this.tuple = null; this.off = 0; this.tupdata.$zero(); }
  static at(p: HeapTupleTableSlot, i: number): HeapTupleTableSlot { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["tuple", 72, "ptr", 0], ["off", 80, "u32", 0], ["tupdata", 88, "obj", 0, () => HeapTupleData]];
}

/** heap tuple residing in a buffer */
export class BufferHeapTupleTableSlot extends bare(HeapTupleTableSlot) {
  /** tuple's buffer, or InvalidBuffer */
  buffer: Buffer = 0;
  constructor() { super(); this.type = 0; this.tts_flags = 0; this.tts_nvalid = 0; this.tts_ops$v = null; this.tts_ops$p = null; this.tts_tupleDescriptor = null; this.tts_values = null; this.tts_isnull = null; this.tts_first_nonguaranteed = 0; this.tts_mcxt = null; this.tts_tid = ItemPointerData.alloc(); this.tts_tableOid = 0; this.tuple = null; this.off$v = 0; this.off$p = null; this.tupdata = new HeapTupleData(); }
  $copy(s: any): void { super.$copy(s); this.buffer = s.buffer; }
  $clear(): void { super.$clear(); this.buffer = 0; }
  static at(p: BufferHeapTupleTableSlot, i: number): BufferHeapTupleTableSlot { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["buffer", 112, "i32", 0]];
}

export class MinimalTupleTableSlot extends bare(TupleTableSlot) {
  /** tuple wrapper */
  tuple: HeapTupleData = null;
  /** minimal tuple, or NULL if none */
  mintuple: MinimalTupleData = null;
  /** workspace for minimal-tuple-only case */
  minhdr: HeapTupleData = new HeapTupleData();
  /** saved state for slot_deform_heap_tuple */
  off$v: number = 0;
  off$p: Arr<number> = null;
  get off(): number { const p = this.off$p; return p === null ? this.off$v : p[0]; }
  set off(v: number) { const p = this.off$p; if (p === null) this.off$v = v; else p[0] = v; }
  get off$(): Arr<number> { return (this.off$p ??= fieldBox(this.off$v, "u32")); }
  constructor() { super(); this.type = 0; this.tts_flags = 0; this.tts_nvalid = 0; this.tts_ops$v = null; this.tts_ops$p = null; this.tts_tupleDescriptor = null; this.tts_values = null; this.tts_isnull = null; this.tts_first_nonguaranteed = 0; this.tts_mcxt = null; this.tts_tid = ItemPointerData.alloc(); this.tts_tableOid = 0; }
  $copy(s: any): void { super.$copy(s); this.tuple = s.tuple; this.mintuple = s.mintuple; this.minhdr.$set(s.minhdr); this.off = s.off; }
  $clear(): void { super.$clear(); this.tuple = null; this.mintuple = null; this.minhdr.$zero(); this.off = 0; }
  static at(p: MinimalTupleTableSlot, i: number): MinimalTupleTableSlot { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["tuple", 72, "ptr", 0], ["mintuple", 80, "ptr", 0], ["minhdr", 88, "obj", 0, () => HeapTupleData], ["off", 112, "u32", 0]];
}
