import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { NodeTag } from './nodes.ts';
import type { MemoryContextCallback } from '../utils/palloc.ts';

export type MemoryStatsPrintFunc = (a0: MemoryContextData, a1: any, a2: Ptr, a3: boolean) => void;

/**
 * MemoryContextCounters
 *   Summarization state for MemoryContextStats collection.
 *
 * The set of counters in this struct is biased towards AllocSet; if we ever
 * add any context types that are based on fundamentally different approaches,
 * we might need more or different counters here.  A possible API spec then
 * would be to print only nonzero counters, but for now we just summarize in
 * the format historically used by AllocSet.
 */
export class MemoryContextCounters extends Struct {
  /** Total number of malloc blocks */
  nblocks: number = 0;
  /** Total number of free chunks */
  freechunks: number = 0;
  /** Total bytes requested from malloc */
  totalspace: number = 0;
  /** The unused portion of totalspace */
  freespace: number = 0;
  $copy(s: any): void { this.nblocks = s.nblocks; this.freechunks = s.freechunks; this.totalspace = s.totalspace; this.freespace = s.freespace; }
  $clear(): void { this.nblocks = 0; this.freechunks = 0; this.totalspace = 0; this.freespace = 0; }
  static at(p: MemoryContextCounters, i: number): MemoryContextCounters { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["nblocks", 0, "un64", 0], ["freechunks", 8, "un64", 0], ["totalspace", 16, "un64", 0], ["freespace", 24, "un64", 0]];
}

export class MemoryContextMethods extends Struct {
  alloc: (a0: MemoryContextData, a1: number, a2: number) => any = null;
  free_p: (a0: any) => void = null;
  realloc: (a0: any, a1: number, a2: number) => any = null;
  reset: (a0: MemoryContextData) => void = null;
  delete_context: (a0: MemoryContextData) => void = null;
  get_chunk_context: (a0: any) => MemoryContextData = null;
  get_chunk_space: (a0: any) => number = null;
  is_empty: (a0: MemoryContextData) => boolean = null;
  stats: (a0: MemoryContextData, a1: MemoryStatsPrintFunc, a2: any, a3: MemoryContextCounters, a4: boolean) => void = null;
  $copy(s: any): void { this.alloc = s.alloc; this.free_p = s.free_p; this.realloc = s.realloc; this.reset = s.reset; this.delete_context = s.delete_context; this.get_chunk_context = s.get_chunk_context; this.get_chunk_space = s.get_chunk_space; this.is_empty = s.is_empty; this.stats = s.stats; }
  $clear(): void { this.alloc = null; this.free_p = null; this.realloc = null; this.reset = null; this.delete_context = null; this.get_chunk_context = null; this.get_chunk_space = null; this.is_empty = null; this.stats = null; }
  static at(p: MemoryContextMethods, i: number): MemoryContextMethods { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["alloc", 0, "ptr", 0], ["free_p", 8, "ptr", 0], ["realloc", 16, "ptr", 0], ["reset", 24, "ptr", 0], ["delete_context", 32, "ptr", 0], ["get_chunk_context", 40, "ptr", 0], ["get_chunk_space", 48, "ptr", 0], ["is_empty", 56, "ptr", 0], ["stats", 64, "ptr", 0]];
}

export class MemoryContextData extends Struct {
  /** identifies exact kind of context */
  type: NodeTag = 0;
  /** T = no space allocated since last reset */
  isReset: boolean = false;
  /** allow palloc in critical section */
  allowInCritSection: boolean = false;
  /** track memory allocated for this context */
  mem_allocated: number = 0;
  /** virtual function table */
  methods: MemoryContextMethods = null;
  /** NULL if no parent (toplevel context) */
  parent: MemoryContextData = null;
  /** head of linked list of children */
  firstchild: MemoryContextData = null;
  /** previous child of same parent */
  prevchild: MemoryContextData = null;
  /** next child of same parent */
  nextchild: MemoryContextData = null;
  /** context name */
  name: Ptr = null;
  /** context ID if any */
  ident: Ptr = null;
  /** list of reset/delete callbacks */
  reset_cbs: MemoryContextCallback = null;
  $copy(s: any): void { this.type = s.type; this.isReset = s.isReset; this.allowInCritSection = s.allowInCritSection; this.mem_allocated = s.mem_allocated; this.methods = s.methods; this.parent = s.parent; this.firstchild = s.firstchild; this.prevchild = s.prevchild; this.nextchild = s.nextchild; this.name = s.name; this.ident = s.ident; this.reset_cbs = s.reset_cbs; }
  $clear(): void { this.type = 0; this.isReset = false; this.allowInCritSection = false; this.mem_allocated = 0; this.methods = null; this.parent = null; this.firstchild = null; this.prevchild = null; this.nextchild = null; this.name = null; this.ident = null; this.reset_cbs = null; }
  static at(p: MemoryContextData, i: number): MemoryContextData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["type", 0, "e32", 0], ["isReset", 4, "bool", 0], ["allowInCritSection", 5, "bool", 0], ["mem_allocated", 8, "un64", 0], ["methods", 16, "ptr", 0], ["parent", 24, "ptr", 0], ["firstchild", 32, "ptr", 0], ["prevchild", 40, "ptr", 0], ["nextchild", 48, "ptr", 0], ["name", 56, "ptr", 0], ["ident", 64, "ptr", 0], ["reset_cbs", 72, "ptr", 0]];
}
