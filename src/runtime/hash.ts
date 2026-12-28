// Hash tables with the interface and the iteration order of dynahash.c.
//
// Tables of one process hold their entries as objects. Tables in shared memory
// are bytes: a header, 32 free lists, the buckets and all elements up front.
// Links are positions relative to the header, in units of 8 bytes; 0 is "none".
import { Ptr, Struct, Mem, View, bytesOf, copyAs, fieldRef, loadObj, codeOf, memcmp, memcpy, newBytes, addrOf, type Arr } from './c.ts';
import { ereport, elog } from './error.ts';
import { strlcpy, strlen, strncmp } from './libc.ts';
import { SpinLockAcquire, SpinLockRelease } from './process.ts';
import { string_hash, tag_hash } from '../common/hashfn.ts';
import { hash_bytes, hash_bytes_uint32 } from './sums.ts';
import { errcode, errmsg } from '../backend/utils/error/elog.ts';
import { AllocSetContextCreateInternal } from './memory.ts';
import { MemoryContextDelete, MemoryContextSetIdentifier, TopMemoryContext } from '../backend/utils/mmgr/mcxt.ts';
import { GetCurrentTransactionNestLevel } from '../backend/access/transam/xact.ts';
import type { HASHCTL, HASH_SEQ_STATUS } from '../include/utils/hsearch.ts';

const HASH_PARTITION = 1, HASH_ELEM = 8, HASH_STRINGS = 16, HASH_BLOBS = 32, HASH_FUNCTION = 64, HASH_COMPARE = 128, HASH_KEYCOPY = 256, HASH_CONTEXT = 1024, HASH_SHARED_MEM = 2048, HASH_ATTACH = 4096, HASH_FIXED_SIZE = 8192;
export const HASH_FLAG_VALUES = { HASH_PARTITION, HASH_ELEM, HASH_STRINGS, HASH_BLOBS, HASH_FUNCTION, HASH_COMPARE, HASH_KEYCOPY, HASH_CONTEXT, HASH_SHARED_MEM, HASH_ATTACH, HASH_FIXED_SIZE };
const FIND = 0, ENTER = 1, REMOVE = 2, ENTER_NULL = 3;

class Elem { link: Elem | null = null; hash: number; key: any; entry: any; constructor(hash: number, key: any) { this.hash = hash; this.key = key; } }
/** How keys are compared. */
const U32 = 0, STRING = 1, BYTES = 2, CUSTOM = 3;

/** The header of a shared table, as a place in shared memory. */
export class HASHHDR extends View { constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; } }
export class HTAB extends Struct {
  tabname: Ptr = null as any; keysize = 0; entrysize = 0; mode = BYTES; hash: any = null; match: any = null; keycopy: any = null; hcxt: any = null;
  frozen = false; isshared = false; fixed = false; $class: any = null; keyIsBase = false; keyIsFirst = false; firstField = ''; firstCode = '';
  // local tables
  buckets: (Elem | null)[] = []; count = 0; maxBucket = 0; lowMask = 0; highMask = 0;
  // shared tables
  m: Mem = null as any; o = 0; lists = 1; stride = 0;
}

const HEADER = 64, LISTS = 32, LIST = 64;
const pow2 = (n: number): number => { let p = 1; while (p < n) p *= 2; return p; };
const up8 = (n: number): number => Math.ceil(n / 8) * 8;
export function hash_estimate_size(n: bigint, entrysize: number): number { const k = Number(n); return HEADER + LISTS * LIST + up8(pow2(k) * 4) + (k + LISTS) * (8 + up8(entrysize)); }

export function hash_create(tabname: Ptr, nelem: bigint, info: HASHCTL, flags: number): HTAB {
  const h = new HTAB(); h.tabname = tabname; h.keysize = info.keysize; h.entrysize = info.entrysize; h.isshared = (flags & HASH_SHARED_MEM) !== 0; h.fixed = (flags & HASH_FIXED_SIZE) !== 0;
  if (flags & HASH_FUNCTION) { h.hash = info.hash; h.mode = CUSTOM; } else if (flags & HASH_BLOBS) h.mode = info.keysize === 4 ? U32 : BYTES; else h.mode = STRING;
  if (h.hash === tag_hash) h.mode = BYTES;
  if (flags & HASH_COMPARE) { h.match = info.match; h.mode = CUSTOM; } if (flags & HASH_KEYCOPY) h.keycopy = info.keycopy;
  if (h.mode === CUSTOM && !h.hash) h.hash = info.keysize === 4 ? (k: any) => hash_bytes_uint32(k instanceof Ptr ? k.$m.getU32(k.$o) : k[0]) : tag_hash;
  if (h.isshared) return shared(h, Number(nelem), info, flags);
  h.hcxt = AllocSetContextCreateInternal(flags & HASH_CONTEXT ? info.hcxt : TopMemoryContext, tabnameLiteral, 0, 8192, 8192 * 1024); h.tabname = copyName(tabname); MemoryContextSetIdentifier(h.hcxt, h.tabname);
  h.$class = (info as any).$entry ?? null; const L = h.$class?.$layout; if (L) { h.keyIsBase = !(L.length > 0 && L[0][1] === 0) || (h.mode === CUSTOM && h.keysize === h.$class.$size && L.length > 1); if (!h.keyIsBase) { h.firstField = L[0][0]; h.firstCode = L[0][2]; h.keyIsFirst = h.firstCode === 'mem' && !(h.keycopy || h.mode === STRING) && ((L[0][4] as any)?.()?.$size ?? 0) >= h.keysize; } }
  const n = Math.max(1, pow2(Math.max(1, Number(nelem)))); h.buckets = new Array(n).fill(null); h.maxBucket = h.lowMask = n - 1; h.highMask = n * 2 - 1; return h;
}
import { $ } from './c.ts';
const tabnameLiteral = $('dynahash');
function copyName(p: Ptr): Ptr { const n = strlen(p) + 1; return memcpy(newBytes(n), p, n); }

const bucketOf = (hash: number, low: number, high: number, max: number): number => { const b = (hash & high) >>> 0; return b > max ? (b & low) >>> 0 : b; };

// ---------------------------------------------------------------- keys

const scratch = newBytes(1024);
/** The bytes of a key, whatever kind of pointer it is. */
function keyBytes(k: any, n: number): Ptr { if (k instanceof Ptr) return k; if (ArrayBuffer.isView(k)) return bytesOf(k, 'u32'); const p = n <= 512 ? scratch : newBytes(n); return copyAs(p, 'mem', k, codeOf(k, 'any') === 'ptr' ? (n === 4 ? 'u32' : 'n64') : 'any', n); }
const u32Key = (k: any): number => (k instanceof Ptr ? k.$m.getU32(k.$o) : ArrayBuffer.isView(k) || Array.isArray(k) || k[0] !== undefined ? k[0] >>> 0 : keyBytes(k, 4).$m.getU32(scratch.$o));
function hashOf(h: HTAB, k: any): number {
  switch (h.mode) {
    case U32: return hash_bytes_uint32(u32Key(k));
    case STRING: return string_hash(k, h.keysize);
    case BYTES: if (isPointerKey(h, k)) return hash_bytes_uint32(addrOf(k[0]) >>> 0); return hash_bytes(keyBytes(k, h.keysize), h.keysize);
    default: return h.hash(k, h.keysize) >>> 0;
  }
}
/** Tables keyed by a pointer compare identity. */
const isPointerKey = (h: HTAB, k: any): boolean => h.keysize === 8 && !(k instanceof Ptr) && !ArrayBuffer.isView(k) && !(k instanceof Struct) && typeof k[0] === 'object' && k[0] !== null;
/** What the elements of the chain remember of their key. */
function keep(h: HTAB, k: any): any { switch (h.mode) { case U32: return u32Key(k); case STRING: { const p = newBytes(h.keysize); strlcpy(p, k, h.keysize); return p; } case BYTES: { if (isPointerKey(h, k)) return k[0]; const p = newBytes(h.keysize); return memcpy(p, keyBytes(k, h.keysize), h.keysize); } default: return null; } }
const entryKey = (h: HTAB, e: any): any => (e instanceof Ptr || h.keyIsBase || h.$class === null ? e : fieldRef(e, h.firstField, h.firstCode));
function sameKey(h: HTAB, e: Elem, k: any): boolean {
  switch (h.mode) {
    case U32: return e.key === u32Key(k);
    case STRING: return strncmp(e.key, k, h.keysize - 1) === 0;
    case BYTES: return e.key instanceof Ptr ? memcmp(e.key, keyBytes(k, h.keysize), h.keysize) === 0 : isPointerKey(h, k) && e.key === k[0];
    default: return h.match === null ? h.keysize === 4 ? u32Key(entryKey(h, e.entry)) === u32Key(k) : memcmp(keyBytes(entryKey(h, e.entry), h.keysize), keyBytes(k, h.keysize), h.keysize) === 0 : h.match(entryKey(h, e.entry), k, h.keysize) === 0;
  }
}
/** A new entry with its key filled in. */
function newEntry(h: HTAB, k: any, kept: any): any {
  const C = h.$class;
  if (C === null || C.alloc) { const p = C === null ? newBytes(h.entrysize) : C.alloc(h.entrysize); if (h.keycopy) h.keycopy(p, k, h.keysize); else if (h.mode === STRING) strlcpy(p, k, h.keysize); else memcpy(p, keyBytes(k, h.keysize), h.keysize); return p; }
  const e = new C(); if (h.keyIsFirst && kept instanceof Ptr) { memcpy(e[h.firstField], kept, h.keysize); return e; } if (h.keycopy) { h.keycopy(entryKey(h, e), k, h.keysize); return e; }
  if (h.mode === STRING) { strlcpy(e[h.firstField], k, h.keysize); return e; }
  if (k instanceof Struct) { if (h.keyIsBase) { copyAs(e, 'obj', k, 'obj', h.keysize); return e; } } else if (!(k instanceof Ptr) && !h.keyIsBase && !(e[h.firstField] instanceof Ptr) && !(e[h.firstField] instanceof Struct)) { e[h.firstField] = k[0]; return e; }
  if (kept instanceof Ptr || h.mode === U32) { loadObj(e, kept instanceof Ptr ? kept : keyBytes(k, 4), h.keysize); return e; }
  loadObj(e, keyBytes(k, h.keysize), h.keysize); return e;
}

// ---------------------------------------------------------------- the interface

export function get_hash_value(h: HTAB, key: any): number { return hashOf(h, key); }
export function hash_search(h: HTAB, key: any, action: number, found: Arr<boolean>): any { return hash_search_with_hash_value(h, key, hashOf(h, key), action, found); }
export function hash_search_with_hash_value(h: HTAB, key: any, hash: number, action: number, found: Arr<boolean>): any {
  if (h.isshared) return sharedSearch(h, key, hash, action, found);
  if ((action === ENTER || action === ENTER_NULL) && !h.fixed && h.count > h.maxBucket && !hasScans(h)) grow(h);
  const b = bucketOf(hash, h.lowMask, h.highMask, h.maxBucket); let prev: Elem | null = null, e = h.buckets[b];
  while (e !== null) { if (e.hash === hash && sameKey(h, e, key)) break; prev = e; e = e.link; }
  if (found) found[0] = e !== null;
  switch (action) {
    case FIND: return e === null ? null : e.entry;
    case REMOVE: if (e === null) return null; if (prev === null) h.buckets[b] = e.link; else prev.link = e.link; h.count--; return e.entry;
    default: {
      if (e !== null) return e.entry; if (h.frozen) throw elog(21)!('cannot insert into frozen hashtable "%s"', h.tabname);
      const n = new Elem(hash, null);
      if (h.mode === BYTES && h.keyIsFirst && !h.$class.alloc && key instanceof Ptr) {
        // Like dynahash, keep the key in the entry's own leading bytes. The caller may reuse its buffer.
        n.entry = newEntry(h, key, key);
        n.key = n.entry[h.firstField];
      } else {
        n.key = keep(h, key);
        n.entry = newEntry(h, key, n.key);
      }
      if (prev === null) h.buckets[b] = n; else prev.link = n; h.count++; return n.entry;
    }
  }
}
/** Add one bucket and move over what belongs there, as dynahash does. */
function grow(h: HTAB): void {
  const nb = h.maxBucket + 1; h.buckets.push(null); h.maxBucket = nb; const ob = nb & h.lowMask; if (nb > h.highMask) { h.lowMask = h.highMask; h.highMask = nb | h.lowMask; }
  let e = h.buckets[ob], stay: Elem | null = null, move: Elem | null = null; h.buckets[ob] = null;
  while (e !== null) { const next: Elem | null = e.link; e.link = null; if (bucketOf(e.hash, h.lowMask, h.highMask, nb) === ob) { if (stay) stay.link = e; else h.buckets[ob] = e; stay = e; } else { if (move) move.link = e; else h.buckets[nb] = e; move = e; } e = next; }
}
export function hash_update_hash_key(h: HTAB, entry: any, newKey: any): boolean {
  if (h.isshared) return sharedRekey(h, entry, newKey); if (h.frozen) throw elog(21)!('cannot update in frozen hashtable "%s"', h.tabname);
  for (let b = 0; b <= h.maxBucket; b++) for (let prev: Elem | null = null, e = h.buckets[b]; e !== null; prev = e, e = e.link) if (e.entry === entry) {
    if (hash_search(h, newKey, FIND, null as any) !== null) return false; if (prev) prev.link = e.link; else h.buckets[b] = e.link; e.hash = hashOf(h, newKey); e.key = keep(h, newKey); e.link = null; const t = newEntry(h, newKey, e.key); copyAs(entry, entry instanceof Ptr ? 'mem' : 'obj', t, entry instanceof Ptr ? 'mem' : 'obj', h.keysize);
    const nb = bucketOf(e.hash, h.lowMask, h.highMask, h.maxBucket); let last = h.buckets[nb]; if (last === null) h.buckets[nb] = e; else { while (last.link) last = last.link; last.link = e; } return true;
  }
  throw elog(21)!('hash_update_hash_key argument is not in hashtable "%s"', h.tabname);
}
export function hash_destroy(h: HTAB): void { if (h !== null) { MemoryContextDelete(h.hcxt); h.buckets = []; } }
export function hash_stats(_caller: Ptr, _h: HTAB): void {}
export function hash_get_num_entries(h: HTAB): bigint { if (!h.isshared) return BigInt(h.count); let n = 0; for (let i = 0; i < h.lists; i++) n += h.m.getI32(h.o + HEADER + i * LIST + 4); return BigInt(n); }
export function hash_freeze(h: HTAB): void { if (h.isshared) throw elog(21)!('cannot freeze shared hashtable "%s"', h.tabname); if (!h.frozen && hasScans(h)) throw elog(21)!('cannot freeze hashtable "%s" because it has active scans', h.tabname); h.frozen = true; }

// ---------------------------------------------------------------- scans

const scans: { h: HTAB; level: number }[] = [];
const hasScans = (h: HTAB): boolean => { for (const s of scans) if (s.h === h) return true; return false; };
export function hash_seq_init(st: HASH_SEQ_STATUS, h: HTAB): void { const s = st as any; s.hashp = h; s.curBucket = 0; s.curEntry = null; s.hasHashvalue = false; if (!h.frozen) { if (scans.length >= 100) throw elog(21)!('too many active hash_seq_search scans, cannot start one on "%s"', h.tabname); scans.push({ h, level: GetCurrentTransactionNestLevel() }); } }
export function hash_seq_init_with_hash_value(st: HASH_SEQ_STATUS, h: HTAB, hash: number): void { hash_seq_init(st, h); const s = st as any; s.hasHashvalue = true; s.hashvalue = hash; s.curBucket = bucketOf(hash, h.lowMask, h.highMask, h.maxBucket); s.curEntry = h.isshared ? link(h, s.curBucket) : h.buckets[s.curBucket]; }
export function hash_seq_search(st: HASH_SEQ_STATUS): any {
  const s = st as any; const h: HTAB = s.hashp;
  if (h.isshared) {
    if (s.hasHashvalue) { while (s.curEntry) { const at = s.curEntry; s.curEntry = h.m.getI32(h.o + at * 8); if (h.m.getU32(h.o + at * 8 + 4) === s.hashvalue) return new Ptr(h.m, h.o + at * 8 + 8); } hash_seq_term(st); return null; }
    let at = s.curEntry ?? 0; while (!at) { if (s.curBucket > h.maxBucket) { hash_seq_term(st); return null; } at = link(h, s.curBucket++); } s.curEntry = h.m.getI32(h.o + at * 8); return new Ptr(h.m, h.o + at * 8 + 8);
  }
  if (s.hasHashvalue) { while (s.curEntry) { const e: Elem = s.curEntry; s.curEntry = e.link; if (e.hash === s.hashvalue) return e.entry; } hash_seq_term(st); return null; }
  let e: Elem | null = s.curEntry; while (e === null) { if (s.curBucket > h.maxBucket || s.curBucket >= h.buckets.length) { hash_seq_term(st); return null; } e = h.buckets[s.curBucket++]; } s.curEntry = e.link; return e.entry;
}
export function hash_seq_term(st: HASH_SEQ_STATUS): void { const h = (st as any).hashp as HTAB; if (h.frozen) return; for (let i = scans.length - 1; i >= 0; i--) if (scans[i].h === h) { scans[i] = scans[scans.length - 1]; scans.pop(); return; } throw elog(21)!('no hash_seq_search scan for hash table "%s"', h.tabname); }
export function AtEOXact_HashTables(isCommit: boolean): void { if (isCommit) for (const s of scans) elog(19)?.('leaked hash_seq_search scan for hash table %p', s.h); scans.length = 0; }
export function AtEOSubXact_HashTables(isCommit: boolean, level: number): void { for (let i = scans.length - 1; i >= 0; i--) if (scans[i].level >= level) { if (isCommit) elog(19)?.('leaked hash_seq_search scan for hash table %p', scans[i].h); scans[i] = scans[scans.length - 1]; scans.pop(); } }

// ---------------------------------------------------------------- shared tables

function shared(h: HTAB, n: number, info: HASHCTL, flags: number): HTAB {
  const attach = (flags & HASH_ATTACH) !== 0; const at = attach ? (info.hctl as any as Ptr) : (info.alloc(hash_estimate_size(BigInt(n), info.entrysize) - 64, info.alloc_arg) as Ptr);
  if (at === null) throw ereport(21)!(errcode(8389), errmsg('out of memory')); h.m = at.$m; h.o = at.$o; const m = h.m, o = h.o;
  if (!attach) {
    const b = pow2(Math.max(n, 1)); m.setI32(o, info.keysize); m.setI32(o + 4, info.entrysize); m.setU32(o + 8, b - 1); const lists = flags & HASH_PARTITION ? LISTS : 1; m.setI32(o + 12, lists); m.u8.fill(0, o + HEADER, o + HEADER + LISTS * LIST + up8(b * 4));
    const stride = 8 + up8(info.entrysize); let e = (HEADER + LISTS * LIST + up8(b * 4)) / 8; const each = Math.max(1, Math.floor(n / lists)); let left = n; for (let l = 0; l < lists; l++) { const take = l === 0 ? Math.max(1, n - each * (lists - 1)) : Math.min(each, left); left -= take; let first = 0; for (let i = 0; i < take; i++) { m.setI32(o + e * 8, first); first = e; e += stride / 8; } m.setI32(o + HEADER + l * LIST + 8, first); }
  }
  h.keysize = m.getI32(o); h.entrysize = m.getI32(o + 4); h.maxBucket = h.lowMask = m.getU32(o + 8); h.highMask = h.maxBucket * 2 + 1; h.lists = m.getI32(o + 12); h.stride = 8 + up8(h.entrysize); return h;
}
const bucketAt = (h: HTAB, b: number): number => h.o + HEADER + LISTS * LIST + b * 4;
const link = (h: HTAB, b: number): number => h.m.getI32(bucketAt(h, b));
class Lock { $m: Mem; $o: number; constructor(m: Mem, o: number) { this.$m = m; this.$o = o; } }
function sharedSame(h: HTAB, at: number, k: any): boolean {
  const p = h.o + at * 8 + 8; if (h.mode === U32) return h.m.getU32(p) === u32Key(k); if (h.mode === STRING) return strncmp(new Ptr(h.m, p), k, h.keysize - 1) === 0; if (h.match) return h.match(new Ptr(h.m, p), k, h.keysize) === 0; const b = keyBytes(k, h.keysize), n = h.keysize;
  if (((p | b.$o | n) & 3) !== 0) return memcmp(new Ptr(h.m, p), b, n) === 0;
  const x = h.m.i32, y = b.$m.i32; for (let i = p >> 2, j = b.$o >> 2, e = i + (n >> 2); i < e; i++, j++) if (x[i] !== y[j]) return false; return true;
}
function takeFree(h: HTAB, hash: number): number {
  const own = h.lists > 1 ? hash % LISTS : 0;
  for (let i = 0; i < h.lists; i++) { const f = h.o + HEADER + ((own + i) % h.lists) * LIST; if (i > 0 && h.m.getI32(f + 8) === 0) continue; const lock = new Lock(h.m, f); if (h.lists > 1) SpinLockAcquire(lock); const e = h.m.getI32(f + 8); if (e !== 0) h.m.setI32(f + 8, h.m.getI32(h.o + e * 8)); if (h.lists > 1) SpinLockRelease(lock); if (e !== 0) { count(h, own, 1); return e; } }
  return 0;
}
function count(h: HTAB, list: number, d: number): void { Atomics.add(h.m.i32, (h.o + HEADER + list * LIST + 4) >> 2, d); }
function sharedSearch(h: HTAB, key: any, hash: number, action: number, found: Arr<boolean>): any {
  const m = h.m; const b = bucketOf(hash, h.lowMask, h.highMask, h.maxBucket); let prev = bucketAt(h, b), at = m.getI32(prev);
  while (at !== 0) { if (m.getU32(h.o + at * 8 + 4) === hash && sharedSame(h, at, key)) break; prev = h.o + at * 8; at = m.getI32(prev); }
  if (found) found[0] = at !== 0;
  if (action === FIND) return at === 0 ? null : new Ptr(m, h.o + at * 8 + 8);
  if (action === REMOVE) { if (at === 0) return null; m.setI32(prev, m.getI32(h.o + at * 8)); const own = h.lists > 1 ? hash % LISTS : 0; const f = h.o + HEADER + own * LIST; const lock = new Lock(m, f); if (h.lists > 1) SpinLockAcquire(lock); m.setI32(h.o + at * 8, m.getI32(f + 8)); m.setI32(f + 8, at); if (h.lists > 1) SpinLockRelease(lock); count(h, own, -1); return new Ptr(m, h.o + at * 8 + 8); }
  if (at !== 0) return new Ptr(m, h.o + at * 8 + 8);
  at = takeFree(h, hash); if (at === 0) { if (action === ENTER_NULL) return null; throw ereport(21)!(errcode(8389), errmsg('out of shared memory')); }
  m.setI32(prev, at); m.setI32(h.o + at * 8, 0); m.setU32(h.o + at * 8 + 4, hash); const p = new Ptr(m, h.o + at * 8 + 8); if (h.mode === STRING) strlcpy(p, key, h.keysize); else memcpy(p, keyBytes(key, h.keysize), h.keysize); return p;
}
function sharedRekey(h: HTAB, entry: Ptr, newKey: any): boolean {
  const m = h.m; const me = (entry.$o - 8 - h.o) / 8; const old = m.getU32(entry.$o - 4); let prev = bucketAt(h, bucketOf(old, h.lowMask, h.highMask, h.maxBucket)); while (m.getI32(prev) !== me) { const n = m.getI32(prev); if (n === 0) throw elog(21)!('hash_update_hash_key argument is not in hashtable "%s"', h.tabname); prev = h.o + n * 8; }
  const hash = hashOf(h, newKey); let np = bucketAt(h, bucketOf(hash, h.lowMask, h.highMask, h.maxBucket)), at = m.getI32(np); while (at !== 0) { if (m.getU32(h.o + at * 8 + 4) === hash && sharedSame(h, at, newKey)) return false; np = h.o + at * 8; at = m.getI32(np); }
  const next = m.getI32(entry.$o - 8); if (np === entry.$o - 8) np = prev; m.setI32(prev, next); m.setI32(np, me); m.setI32(entry.$o - 8, 0); m.setU32(entry.$o - 4, hash); memcpy(new Ptr(m, entry.$o), keyBytes(newKey, h.keysize), h.keysize); return true;
}
