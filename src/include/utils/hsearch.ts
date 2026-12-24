import { Layout, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { Arr } from '../../runtime/c.ts';
import type { HASHHDR, HTAB } from '../../runtime/hash.ts';

export const HASH_ELEM = 8;
export const HASH_CONTEXT = 1024;
export const HASH_FUNCTION = 64;
export const HASH_COMPARE = 128;
export const HASH_BLOBS = 32;
export const HASH_STRINGS = 16;
export const HASH_FIXED_SIZE = 8192;
export const HASH_ATTACH = 4096;
export const HASH_SHARED_MEM = 2048;
export const HASH_ALLOC = 512;
export const HASH_KEYCOPY = 256;
export const HASH_PARTITION = 1;
export const NO_MAX_DSIZE = -1;

/** hash_search operations */

export const HASH_FIND: number = 0;
export const HASH_ENTER: number = 1;
export const HASH_REMOVE: number = 2;
export const HASH_ENTER_NULL: number = 3;
export type HashValueFunc = (a0: any, a1: number) => number;
export type HashCompareFunc = (a0: any, a1: any, a2: number) => number;
export type HASHACTION = number;
export type HashCopyFunc = (a0: any, a1: any, a2: number) => any;
export type HashAllocFunc = (a0: number, a1: any) => any;

/**
 * HASHELEMENT is the private part of a hashtable entry.  The caller's data
 * follows the HASHELEMENT structure (on a MAXALIGN'd boundary).  The hash key
 * is expected to be at the start of the caller's hash entry data structure.
 */
export class HASHELEMENT extends Struct {
  /** link to next entry in same bucket */
  link$v: HASHELEMENT = null;
  link$p: Arr<HASHELEMENT> = null;
  get link(): HASHELEMENT { const p = this.link$p; return p === null ? this.link$v : p[0]; }
  set link(v: HASHELEMENT) { const p = this.link$p; if (p === null) this.link$v = v; else p[0] = v; }
  get link$(): Arr<HASHELEMENT> { return (this.link$p ??= fieldBox(this.link$v, "ptr")); }
  /** hash function result for this entry */
  hashvalue: number = 0;
  $copy(s: any): void { this.link = s.link; this.hashvalue = s.hashvalue; }
  $clear(): void { this.link = null; this.hashvalue = 0; }
  static at(p: HASHELEMENT, i: number): HASHELEMENT { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["link", 0, "ptr", 0], ["hashvalue", 8, "u32", 0]];
}

/** Only those fields indicated by hash_flags need be set */
export class HASHCTL extends Struct {
  /** # partitions (must be power of 2) */
  num_partitions: bigint = 0n;
  /** hash key length in bytes */
  keysize: number = 0;
  /** total user element size in bytes */
  entrysize: number = 0;
  /** hash function */
  hash: HashValueFunc = null;
  /** key comparison function */
  match: HashCompareFunc = null;
  /** key copying function */
  keycopy: HashCopyFunc = null;
  /** memory allocator */
  alloc: HashAllocFunc = null;
  /** opaque argument passed to allocator */
  alloc_arg: any = null;
  /** memory context to use for allocations */
  hcxt: MemoryContextData = null;
  /** location of header in shared mem */
  hctl: HASHHDR = null;
  $copy(s: any): void { this.num_partitions = s.num_partitions; this.keysize = s.keysize; this.entrysize = s.entrysize; this.hash = s.hash; this.match = s.match; this.keycopy = s.keycopy; this.alloc = s.alloc; this.alloc_arg = s.alloc_arg; this.hcxt = s.hcxt; this.hctl = s.hctl; }
  $clear(): void { this.num_partitions = 0n; this.keysize = 0; this.entrysize = 0; this.hash = null; this.match = null; this.keycopy = null; this.alloc = null; this.alloc_arg = null; this.hcxt = null; this.hctl = null; }
  static at(p: HASHCTL, i: number): HASHCTL { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["num_partitions", 0, "i64", 0], ["keysize", 8, "un64", 0], ["entrysize", 16, "un64", 0], ["hash", 24, "ptr", 0], ["match", 32, "ptr", 0], ["keycopy", 40, "ptr", 0], ["alloc", 48, "ptr", 0], ["alloc_arg", 56, "ptr", 0], ["hcxt", 64, "ptr", 0], ["hctl", 72, "ptr", 0]];
}

/** hash_seq status (should be considered an opaque type by callers) */
export class HASH_SEQ_STATUS extends Struct {
  hashp: HTAB = null;
  /** index of current bucket */
  curBucket: number = 0;
  /** current entry in bucket */
  curEntry: HASHELEMENT = null;
  /** true if hashvalue was provided */
  hasHashvalue: boolean = false;
  /** hashvalue to start seqscan over hash */
  hashvalue: number = 0;
  $copy(s: any): void { this.hashp = s.hashp; this.curBucket = s.curBucket; this.curEntry = s.curEntry; this.hasHashvalue = s.hasHashvalue; this.hashvalue = s.hashvalue; }
  $clear(): void { this.hashp = null; this.curBucket = 0; this.curEntry = null; this.hasHashvalue = false; this.hashvalue = 0; }
  static at(p: HASH_SEQ_STATUS, i: number): HASH_SEQ_STATUS { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["hashp", 0, "ptr", 0], ["curBucket", 8, "u32", 0], ["curEntry", 16, "ptr", 0], ["hasHashvalue", 24, "bool", 0], ["hashvalue", 28, "u32", 0]];
}
