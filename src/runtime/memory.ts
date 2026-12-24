// Memory contexts. The tree of contexts and its callbacks are PostgreSQL's own;
// the bytes come from here and are given back by the garbage collector.
//
// Every context fills buffers of its own, so values that live equally long sit
// together. In front of each allocation are 8 bytes with its size.
import { Mem, Ptr, View, memcpy, SIZES, allocator, reserved, setReserved } from './c.ts';
import { MemoryContextCreate, MemoryContextAllocationFailure, MemoryContextSizeFailure, CurrentMemoryContext, set_CurrentMemoryContext } from '../backend/utils/mmgr/mcxt.ts';
import { MemoryContextData, MemoryContextCounters, MemoryStatsPrintFunc } from '../include/nodes/memnodes.ts';
import { cstr } from './c.ts';

const FIRST = 1024, FULL = 16384;
export class ByteContext extends MemoryContextData { $chunk: Mem | null = null; $used = 0; $size = 0; $kind = 0; $blocks = 1; /** Size of a block, if whole ones count. */ $block = 0; }

const MAX_ALLOC = 0x3fffffff, HUGE = 1;
/** Buffers of contexts that are gone, zeroed again, by size. */
const spare: Mem[][] = [[], [], [], [], []]; const SPARE = 32;
const classOf = (size: number): number => 31 - Math.clz32(size / FIRST);
function giveBack(c: ByteContext): void {
  const m = c.$chunk; if (m === null) return; c.$chunk = null; const list = spare[classOf(c.$size)]; if (list.length >= SPARE) return;
  m.u8.fill(CLOBBER ? 0x7f : 0, 0, c.$used); m.refs = m.objs = m.links = null; m.ctx = null; if (!CLOBBER) list.push(m);
}
/** For debugging: memory that was given back is filled with rubbish and not used again. */
let CLOBBER = false; export function setClobber(on: boolean): void { CLOBBER = on; }
/** A place for n bytes in the context; the buffer goes to setReserved. */
function takeAt(c: ByteContext, n: number, flags: number): number {
  if (n > MAX_ALLOC && (!(flags & HUGE) || n > 0x7fffffff00)) MemoryContextSizeFailure(c, n, flags);
  c.isReset = false; const need = (n + 15) & ~7; c.mem_allocated += need;
  if (need > FULL / 4) {
    let m: Mem; try { m = new Mem(new ArrayBuffer(n > MAX_ALLOC ? Math.ceil((n + 15) / 8) * 8 : need)); } catch { MemoryContextAllocationFailure(c, n, flags); return -1; }
    m.ctx = c; m.dv.setUint32(0, n, true); c.$blocks++; return setReserved(m, 8);
  }
  let m = c.$chunk, u = c.$used;
  if (m === null || u + need > c.$size) { c.$size = c.$size === 0 ? FIRST : Math.min(FULL, c.$size * 2); while (c.$size < need) c.$size *= 2; m = c.$chunk = spare[classOf(c.$size)].pop() ?? new Mem(new ArrayBuffer(c.$size)); m.ctx = c; u = 0; }
  m.dv.setInt32(u, n, true); c.$used = u + need; return setReserved(m, u + 8);
}
function take(c: ByteContext, n: number, flags: number): any { const o = takeAt(c, n, flags); return o < 0 ? null : new Ptr(reserved, o); }
allocator.take = (c, n) => takeAt(c, n, 0); allocator.current = () => CurrentMemoryContext;
export function MemoryContextAlloc(c: MemoryContextData, n: number): any { return take(c as ByteContext, n, 0); }
export const MemoryContextAllocZero = MemoryContextAlloc;
export function MemoryContextAllocExtended(c: MemoryContextData, n: number, flags: number): any { return take(c as ByteContext, n, flags); }
export function MemoryContextAllocHuge(c: MemoryContextData, n: number): any { return take(c as ByteContext, n, HUGE); }
export function palloc(n: number): any { return take(CurrentMemoryContext as ByteContext, n, 0); }
export const palloc0 = palloc;
export function palloc_extended(n: number, flags: number): any { return take(CurrentMemoryContext as ByteContext, n, flags); }
const times = (a: number, b: number): number => { const n = a * b; if (n > Number.MAX_SAFE_INTEGER) MemoryContextSizeFailure(CurrentMemoryContext, n, 0); return n; };
export function palloc_mul(a: number, b: number): any { return palloc(times(a, b)); }
export const palloc0_mul = palloc_mul;
export function palloc_mul_extended(a: number, b: number, flags: number): any { return palloc_extended(times(a, b), flags); }
export function MemoryContextAllocAligned(c: MemoryContextData, n: number, align: number, flags: number): any { if (align <= 8) return take(c as ByteContext, n, flags); const p = take(c as ByteContext, n + align, flags); const o = Math.ceil((p.$o + 8) / align) * align; p.$m.dv.setUint32(o - 8, n, true); return new Ptr(p.$m, o); }
export function palloc_aligned(n: number, align: number, flags: number): any { return MemoryContextAllocAligned(CurrentMemoryContext, n, align, flags); }

export function pfree(p: any): void { if (p instanceof Ptr && p.$m.ctx !== null && p.$o >= 8) p.$m.ctx.mem_allocated -= (p.$m.dv.getUint32(p.$o - 8, true) + 15) & ~7; }
export function repalloc_extended(p: any, n: number, flags: number): any {
  const old = p.$m.dv.getUint32(p.$o - 8, true); const c = (p.$m.ctx ?? CurrentMemoryContext) as ByteContext;
  if (n <= old) { p.$m.dv.setUint32(p.$o - 8, n, true); return p; }
  const q = take(c, n, flags); if (q === null) return q; pfree(p); memcpy(q, p, old); return p instanceof View ? new (p.constructor as any)(q.$m, q.$o) : q;
}
export function repalloc(p: any, n: number): any { return repalloc_extended(p, n, 0); }
export function repalloc_huge(p: any, n: number): any { return repalloc_extended(p, n, HUGE); }
export function repalloc0(p: any, old: number, n: number): any { const q = repalloc_extended(p, n, 0); q.$m.u8.fill(0, q.$o + old, q.$o + n); return q; }
export function repalloc_mul(p: any, a: number, b: number): any { return repalloc(p, times(a, b)); }
export function repalloc_mul_extended(p: any, a: number, b: number, flags: number): any { return repalloc_extended(p, times(a, b), flags); }

export function GetMemoryChunkContext(p: any): MemoryContextData { return (p instanceof Ptr ? p.$m.ctx : null) ?? CurrentMemoryContext; }
/** What an array of n pointers takes up. */
export const spaceOf = (n: number): number => { if (n > 1024) return n * 8 + 8; let k = 1; while (k < n) k *= 2; return k * 8 + 8; };
/** What an allocation takes up, counted the way PostgreSQL's allocator rounds. */
export function GetMemoryChunkSpace(p: any): number {
  let n: number; if (p === null) return 0;
  if (p instanceof Ptr) n = p.$o >= 8 ? p.$m.dv.getUint32(p.$o - 8, true) : 0; else if (ArrayBuffer.isView(p)) n = p.byteLength; else if (Array.isArray(p)) n = p.length * (SIZES[(p as any).$code] ?? 8); else n = (p.$arr?.length ?? 1) * ((p.constructor as any).$size || 8);
  if (n > 8192 || (p instanceof Ptr && p.$m.ctx?.type === TAG_GEN)) return ((n + 7) & ~7) + 8; let k = 8; while (k < n) k *= 2; return k + 8;
}

// ---------------------------------------------------------------- the four kinds of context

import { T_AllocSetContext as TAG_ASET, T_GenerationContext as TAG_GEN, T_SlabContext as TAG_SLAB, T_BumpContext as TAG_BUMP } from '../include/nodes/nodes.ts';
import { MCTX_ASET_ID, MCTX_GENERATION_ID, MCTX_SLAB_ID, MCTX_BUMP_ID } from '../include/utils/memutils_internal.ts';
function create(parent: MemoryContextData, name: Ptr, tag: number, id: number): MemoryContextData { const c = new ByteContext(); MemoryContextCreate(c, tag, id, parent, name); return c; }
export function AllocSetContextCreateInternal(parent: MemoryContextData, name: Ptr, _min: number, _init: number, _max: number): MemoryContextData { return create(parent, name, TAG_ASET, MCTX_ASET_ID); }
export function GenerationContextCreate(parent: MemoryContextData, name: Ptr, _min: number, _init: number, _max: number): MemoryContextData { return create(parent, name, TAG_GEN, MCTX_GENERATION_ID); }
export function SlabContextCreate(parent: MemoryContextData, name: Ptr, block: number, _chunk: number): MemoryContextData { const c = create(parent, name, TAG_SLAB, MCTX_SLAB_ID); (c as ByteContext).$block = block; return c; }
/** Memory that a context takes, with its children if recurse. */
export function MemoryContextMemAllocated(c: MemoryContextData, recurse: boolean): number {
  const b = (c as ByteContext).$block; let n = b ? Math.ceil(c.mem_allocated / b) * b : c.mem_allocated; if (recurse) for (let x = c.firstchild; x !== null; x = x.nextchild) n += MemoryContextMemAllocated(x, true); return n;
}
export function BumpContextCreate(parent: MemoryContextData, name: Ptr, _min: number, _init: number, _max: number): MemoryContextData { return create(parent, name, TAG_BUMP, MCTX_BUMP_ID); }

export function AllocSetAlloc(c: MemoryContextData, n: number, flags: number): any { return take(c as ByteContext, n, flags); }
export const AllocSetFree = pfree, AllocSetRealloc = repalloc_extended, AllocSetGetChunkContext = GetMemoryChunkContext, AllocSetGetChunkSpace = GetMemoryChunkSpace;
/** The buffer in use is there again for the next values. */
export function AllocSetReset(c: MemoryContextData): void {
  const b = c as ByteContext, m = b.$chunk; c.mem_allocated = 0; b.$blocks = 1; if (m === null) return; if (CLOBBER) { giveBack(b); b.$size = 0; return; }
  m.u8.fill(0, 0, b.$used); m.refs = m.objs = m.links = null; b.$used = 0;
}
export function AllocSetDelete(c: MemoryContextData): void { c.mem_allocated = 0; giveBack(c as ByteContext); (c as ByteContext).$size = 0; if (c === CurrentMemoryContext) set_CurrentMemoryContext(c.parent); }
export function AllocSetIsEmpty(c: MemoryContextData): boolean { return c.isReset; }
export function AllocSetStats(c: MemoryContextData, print: MemoryStatsPrintFunc, passthru: any, totals: MemoryContextCounters, toStderr: boolean): void {
  const b = c as ByteContext; const total = Math.max(8192, Math.ceil(b.mem_allocated / 1024) * 1024), free = total - b.mem_allocated;
  if (print) print(c, passthru, cstr(`${total} total in ${b.$blocks} blocks; ${free} free (0 chunks); ${b.mem_allocated} used`), toStderr); if (totals) { totals.nblocks += b.$blocks; totals.totalspace += total; totals.freespace += free; }
}
export const GenerationAlloc = AllocSetAlloc, GenerationFree = AllocSetFree, GenerationRealloc = AllocSetRealloc, GenerationReset = AllocSetReset, GenerationDelete = AllocSetDelete, GenerationGetChunkContext = AllocSetGetChunkContext, GenerationGetChunkSpace = AllocSetGetChunkSpace, GenerationIsEmpty = AllocSetIsEmpty, GenerationStats = AllocSetStats;
export const SlabAlloc = AllocSetAlloc, SlabFree = AllocSetFree, SlabRealloc = AllocSetRealloc, SlabReset = AllocSetReset, SlabDelete = AllocSetDelete, SlabGetChunkContext = AllocSetGetChunkContext, SlabGetChunkSpace = AllocSetGetChunkSpace, SlabIsEmpty = AllocSetIsEmpty, SlabStats = AllocSetStats;
export const BumpAlloc = AllocSetAlloc, BumpFree = AllocSetFree, BumpRealloc = AllocSetRealloc, BumpReset = AllocSetReset, BumpDelete = AllocSetDelete, BumpGetChunkContext = AllocSetGetChunkContext, BumpGetChunkSpace = AllocSetGetChunkSpace, BumpIsEmpty = AllocSetIsEmpty, BumpStats = AllocSetStats;
export const AlignedAllocFree = pfree, AlignedAllocRealloc = repalloc_extended, AlignedAllocGetChunkContext = GetMemoryChunkContext, AlignedAllocGetChunkSpace = GetMemoryChunkSpace;
