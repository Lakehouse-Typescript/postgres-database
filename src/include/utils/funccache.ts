import { ItemPointerData } from '../storage/itemptr.ts';
import { Arr, Layout, Struct, elemAt, memset, numbers, setArr, zeroArr } from '../../runtime/c.ts';
import type { HeapTupleData } from '../access/htup.ts';
import type { TupleDescData } from '../access/tupdesc.ts';
import type { TransactionId } from '../c.ts';
import type { FunctionCallInfoBaseData } from '../fmgr.ts';
import type { Oid } from '../postgres_ext.ts';

export type CachedFunctionCompileCallback = (a0: FunctionCallInfoBaseData, a1: HeapTupleData, a2: CachedFunctionHashKey, a3: CachedFunction, a4: boolean) => void;
export type CachedFunctionDeleteCallback = (a0: CachedFunction) => void;

/**
 * Hash lookup key for functions.  This must account for all aspects
 * of a specific call that might lead to different data types or
 * collations being used within the function.
 */
export class CachedFunctionHashKey extends Struct {
  funcOid: Oid = 0;
  /** true if called as a DML trigger */
  isTrigger: boolean = false;
  /** true if called as an event trigger */
  isEventTrigger: boolean = false;
  cacheEntrySize: number = 0;
  trigOid: Oid = 0;
  inputCollation: Oid = 0;
  nargs: number = 0;
  callResultType: TupleDescData = null;
  argtypes: Arr<Oid> = numbers(Uint32Array, 100);
  $copy(s: any): void { this.funcOid = s.funcOid; this.isTrigger = s.isTrigger; this.isEventTrigger = s.isEventTrigger; this.cacheEntrySize = s.cacheEntrySize; this.trigOid = s.trigOid; this.inputCollation = s.inputCollation; this.nargs = s.nargs; this.callResultType = s.callResultType; setArr(this.argtypes, s.argtypes, 100); }
  $clear(): void { this.funcOid = 0; this.isTrigger = false; this.isEventTrigger = false; this.cacheEntrySize = 0; this.trigOid = 0; this.inputCollation = 0; this.nargs = 0; this.callResultType = null; zeroArr(this.argtypes, "u32", 100, null); }
  static at(p: CachedFunctionHashKey, i: number): CachedFunctionHashKey { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 440;
  static $layout: Layout = [["funcOid", 0, "u32", 0], ["isTrigger", 4, "bool", 0], ["isEventTrigger", 5, "bool", 0], ["cacheEntrySize", 8, "un64", 0], ["trigOid", 16, "u32", 0], ["inputCollation", 20, "u32", 0], ["nargs", 24, "i32", 0], ["callResultType", 32, "ptr", 0], ["argtypes", 40, "u32[]", 100]];
}

/**
 * Representation of a compiled function.  This struct contains just the
 * fields that funccache.c needs to deal with.  It will typically be
 * embedded in a larger struct containing function-language-specific data.
 */
export class CachedFunction extends Struct {
  fn_hashkey: CachedFunctionHashKey = null;
  fn_xmin: TransactionId = 0;
  fn_tid: ItemPointerData = ItemPointerData.alloc();
  dcallback: CachedFunctionDeleteCallback = null;
  use_count: bigint = 0n;
  $copy(s: any): void { this.fn_hashkey = s.fn_hashkey; this.fn_xmin = s.fn_xmin; this.fn_tid.$set(s.fn_tid); this.dcallback = s.dcallback; this.use_count = s.use_count; }
  $clear(): void { this.fn_hashkey = null; this.fn_xmin = 0; memset(this.fn_tid, 0, ItemPointerData.$size); this.dcallback = null; this.use_count = 0n; }
  static at(p: CachedFunction, i: number): CachedFunction { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["fn_hashkey", 0, "ptr", 0], ["fn_xmin", 8, "u32", 0], ["fn_tid", 12, "mem", 0, () => ItemPointerData], ["dcallback", 24, "ptr", 0], ["use_count", 32, "u64", 0]];
}
