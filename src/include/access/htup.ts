import { ItemPointerData } from '../storage/itemptr.ts';
import { Layout, Struct, elemAt, fieldBox, memset } from '../../runtime/c.ts';
import type { HeapTupleHeaderData } from './htup_details.ts';
import type { Oid } from '../postgres_ext.ts';
import type { Arr } from '../../runtime/c.ts';

export const HEAPTUPLESIZE = 24;

/**
 * HeapTupleData is an in-memory data structure that points to a tuple.
 *
 * There are several ways in which this data structure is used:
 *
 * * Pointer to a tuple in a disk buffer: t_data points directly into the
 *  buffer (which the code had better be holding a pin on, but this is not
 *  reflected in HeapTupleData itself).
 *
 * * Pointer to nothing: t_data is NULL.  This is used as a failure indication
 *  in some functions.
 *
 * * Part of a palloc'd tuple: the HeapTupleData itself and the tuple
 *  form a single palloc'd chunk.  t_data points to the memory location
 *  immediately following the HeapTupleData struct (at offset HEAPTUPLESIZE).
 *  This is the output format of heap_form_tuple and related routines.
 *
 * * Separately allocated tuple: t_data points to a palloc'd chunk that
 *  is not adjacent to the HeapTupleData.  (This case is deprecated since
 *  it's difficult to tell apart from case #1.  It should be used only in
 *  limited contexts where the code knows that case #1 will never apply.)
 *
 * * Separately allocated minimal tuple: t_data points MINIMAL_TUPLE_OFFSET
 *  bytes before the start of a MinimalTuple.  As with the previous case,
 *  this can't be told apart from case #1 by inspection; code setting up
 *  or destroying this representation has to know what it's doing.
 *
 * t_len should always be valid, except in the pointer-to-nothing case.
 * t_self and t_tableOid should be valid if the HeapTupleData points to
 * a disk buffer, or if it represents a copy of a tuple on disk.  They
 * should be explicitly set invalid in manufactured tuples.
 */
export class HeapTupleData extends Struct {
  /** length of *t_data */
  t_len$v: number = 0;
  t_len$p: Arr<number> = null;
  get t_len(): number { const p = this.t_len$p; return p === null ? this.t_len$v : p[0]; }
  set t_len(v: number) { const p = this.t_len$p; if (p === null) this.t_len$v = v; else p[0] = v; }
  get t_len$(): Arr<number> { return (this.t_len$p ??= fieldBox(this.t_len$v, "u32")); }
  /** SelfItemPointer */
  t_self: ItemPointerData = ItemPointerData.alloc();
  /** table the tuple came from */
  t_tableOid: Oid = 0;
  /** -> tuple header and data */
  t_data: HeapTupleHeaderData = null;
  $copy(s: any): void { this.t_len = s.t_len; this.t_self.$set(s.t_self); this.t_tableOid = s.t_tableOid; this.t_data = s.t_data; }
  $clear(): void { this.t_len = 0; memset(this.t_self, 0, ItemPointerData.$size); this.t_tableOid = 0; this.t_data = null; }
  static at(p: HeapTupleData, i: number): HeapTupleData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["t_len", 0, "u32", 0], ["t_self", 4, "mem", 0, () => ItemPointerData], ["t_tableOid", 12, "u32", 0], ["t_data", 16, "ptr", 0]];
}
