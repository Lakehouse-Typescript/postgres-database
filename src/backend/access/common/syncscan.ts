// syncscan.c
//   scan synchronization support
//
// When multiple backends run a sequential scan on the same table, we try
// to keep them synchronized to reduce the overall I/O needed.  The goal is
// to read each page into shared buffer cache only once, and let all backends
// that take part in the shared scan process the page before it falls out of
// the cache.
//
// Since the "leader" in a pack of backends doing a seqscan will have to wait
// for I/O, while the "followers" don't, there is a strong self-synchronizing
// effect once we can get the backends examining approximately the same part
// of the table at the same time.  Hence all that is really needed is to get
// a new backend beginning a seqscan to begin it close to where other backends
// are reading.  We can scan the table circularly, from block X up to the
// end and then from block 0 to X-1, to ensure we visit all rows while still
// participating in the common scan.
//
// To accomplish that, we keep track of the scan position of each table, and
// start new scans close to where the previous scan(s) are.  We don't try to
// do any extra synchronization to keep the scans together afterwards; some
// scans might progress much more slowly than others, for example if the
// results need to be transferred to the client over a slow network, and we
// don't want such queries to slow down others.
//
// There can realistically only be a few large sequential scans on different
// tables in progress at any time.  Therefore we just keep the scan positions
// in a small LRU list which we scan every time we need to look up or update a
// scan position.  The whole mechanism is only applied for tables exceeding
// a threshold size (but that is not the concern of this module).
//
// INTERFACE ROUTINES
//   ss_get_location    - return current scan location of a relation
//   ss_report_location  - update current scan location
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/common/syncscan.c
import { ShmemRequestStructWithOpts } from '../../storage/ipc/shmem.ts';
import { LWLockAcquire, LWLockConditionalAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { InvalidRelFileNumber } from '../../../include/common/relpath.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { LWLockPadded, LW_EXCLUSIVE } from '../../../include/storage/lwlock.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { $, Mem, Ptr, View, allocator, asView, bare, getPtr, globalRef, reserve, reserved, samePtr, setArr, setPlain, setPtr, struct, viewRef } from '../../../runtime/c.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export const SYNC_SCAN_NELEM = 20;
export const SYNC_SCAN_REPORT_INTERVAL = 16;

/**
 * The scan locations structure is essentially a doubly-linked LRU with head
 * and tail pointer, but designed to hold a fixed maximum number of elements in
 * fixed-size shared memory.
 */
export class ss_scan_location_t extends bare(RelFileLocator) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** last-reported location in the relation */
  get location(): BlockNumber { return this.$m.getU32(this.$o + 12); }
  set location(v: BlockNumber) { this.$m.setU32(this.$o + 12, v); }
  static of(p: any): ss_scan_location_t { return p === null || p.constructor === ss_scan_location_t ? p : p.$m !== undefined ? new ss_scan_location_t(p.$m, p.$o) : asView(ss_scan_location_t, p); }
  static at(p: Ptr, i: number): ss_scan_location_t { return new ss_scan_location_t(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): ss_scan_location_t { return new ss_scan_location_t(p.$m, p.$o + n); }
  static alloc(n: number = 16): ss_scan_location_t { const o = reserve(n); return new ss_scan_location_t(reserved, o); }
  static palloc(n: number = 16): ss_scan_location_t { const o = allocator.take(allocator.current(), n); return new ss_scan_location_t(reserved, o); }
  static $size = 16;
}

export class ss_lru_item_t extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get prev(): ss_lru_item_t { return getPtr(this.$m, this.$o, ss_lru_item_t) as any; }
  set prev(v: ss_lru_item_t) { setPtr(this.$m, this.$o, v); }
  get next(): ss_lru_item_t { return getPtr(this.$m, this.$o + 8, ss_lru_item_t) as any; }
  set next(v: ss_lru_item_t) { setPtr(this.$m, this.$o + 8, v); }
  get location(): ss_scan_location_t { return new ss_scan_location_t(this.$m, this.$o + 16); }
  set location(v: ss_scan_location_t) { this.location.$set(v); }
  static of(p: any): ss_lru_item_t { return p === null || p.constructor === ss_lru_item_t ? p : p.$m !== undefined ? new ss_lru_item_t(p.$m, p.$o) : asView(ss_lru_item_t, p); }
  static at(p: Ptr, i: number): ss_lru_item_t { return new ss_lru_item_t(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): ss_lru_item_t { return new ss_lru_item_t(p.$m, p.$o + n); }
  static alloc(n: number = 32): ss_lru_item_t { const o = reserve(n); return new ss_lru_item_t(reserved, o); }
  static palloc(n: number = 32): ss_lru_item_t { const o = allocator.take(allocator.current(), n); return new ss_lru_item_t(reserved, o); }
  static $size = 32;
}

export class ss_scan_locations_t extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get head(): ss_lru_item_t { return getPtr(this.$m, this.$o, ss_lru_item_t) as any; }
  set head(v: ss_lru_item_t) { setPtr(this.$m, this.$o, v); }
  get tail(): ss_lru_item_t { return getPtr(this.$m, this.$o + 8, ss_lru_item_t) as any; }
  set tail(v: ss_lru_item_t) { setPtr(this.$m, this.$o + 8, v); }
  /** SYNC_SCAN_NELEM items */
  get items(): ss_lru_item_t { return new ss_lru_item_t(this.$m, this.$o + 16); }
  set items(v: ss_lru_item_t) { setArr(this.items, v, -1); }
  static of(p: any): ss_scan_locations_t { return p === null || p.constructor === ss_scan_locations_t ? p : p.$m !== undefined ? new ss_scan_locations_t(p.$m, p.$o) : asView(ss_scan_locations_t, p); }
  static at(p: Ptr, i: number): ss_scan_locations_t { return new ss_scan_locations_t(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): ss_scan_locations_t { return new ss_scan_locations_t(p.$m, p.$o + n); }
  static alloc(n: number = 16): ss_scan_locations_t { const o = reserve(n); return new ss_scan_locations_t(reserved, o); }
  static palloc(n: number = 16): ss_scan_locations_t { const o = allocator.take(allocator.current(), n); return new ss_scan_locations_t(reserved, o); }
  static $size = 16;
}

// GUC variables
// Size of the LRU list.
//
// Note: the code assumes that SYNC_SCAN_NELEM > 1.
//
// XXX: What's a good value? It should be large enough to hold the
// maximum number of large tables scanned simultaneously.  But a larger value
// means more traversing of the LRU list when starting a new scan.
// Interval between reports of the location of the current scan, in pages.
//
// Note: This should be smaller than the ring size (see buffer/freelist.c)
// we use for bulk reads.  Otherwise a scan joining other scans might start
// from a page that's no longer in the buffer cache.  This is a bit fuzzy;
// there's no guarantee that the new scan will read the page before it leaves
// the buffer cache anyway, and on the other hand the page is most likely
// still in the OS cache.
// The scan locations structure is essentially a doubly-linked LRU with head
// and tail pointer, but designed to hold a fixed maximum number of elements in
// fixed-size shared memory.
// identity of a relation
// last-reported location in the relation
// SYNC_SCAN_NELEM items
export const SyncScanShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: SyncScanShmemRequest, init_fn: SyncScanShmemInit });

// Pointer to struct in shared memory
export let scan_locations: ss_scan_locations_t = null;
export function set_scan_locations(v: ss_scan_locations_t): ss_scan_locations_t { return (scan_locations = v); }

// prototypes for internal functions

/** SyncScanShmemRequest --- register this module's shared memory */
export function SyncScanShmemRequest(arg: any): void {
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Sync Scan Locations List"), size: 656, ptr: viewRef(globalRef(() => scan_locations, (v) => { scan_locations = v; }, "ptr"), ss_scan_locations_t) }));
}

/** SyncScanShmemInit --- initialize this module's shared memory */
export function SyncScanShmemInit(arg: any): void {
  let i: number = 0;
  scan_locations.head = scan_locations.items;
  scan_locations.tail = ss_lru_item_t.at(scan_locations.items, SYNC_SCAN_NELEM - 1);
  for (i = 0; i < SYNC_SCAN_NELEM; i++) {
    const item: ss_lru_item_t = ss_lru_item_t.at(scan_locations.items, i);
    // Initialize all slots with invalid values. As scans are started,
    // these invalid entries will fall off the LRU list and get replaced
    // with real entries.
    item.$m.setU32(item.$o + 16 /* location.relfilelocator.spcOid */, InvalidOid);
    item.$m.setU32(item.$o + 20 /* location.relfilelocator.dbOid */, InvalidOid);
    item.$m.setU32(item.$o + 24 /* location.relfilelocator.relNumber */, InvalidRelFileNumber);
    item.$m.setU32(item.$o + 28 /* location.location */, InvalidBlockNumber);
    item.prev = i > 0 ? ss_lru_item_t.at(scan_locations.items, i - 1) : null;
    item.next = i < SYNC_SCAN_NELEM - 1 ? ss_lru_item_t.at(scan_locations.items, i + 1) : null;
  }
}

/**
 * ss_search --- search the scan_locations structure for an entry with the
 *   given relfilelocator.
 *
 * If "set" is true, the location is updated to the given location.  If no
 * entry for the given relfilelocator is found, it will be created at the head
 * of the list with the given location, even if "set" is false.
 *
 * In any case, the location after possible update is returned.
 *
 * Caller is responsible for having acquired suitable lock on the shared
 * data structure.
 */
export function ss_search(relfilelocator: RelFileLocator, location: BlockNumber, set: boolean): BlockNumber {
  let item: ss_lru_item_t = null;
  item = scan_locations.head;
  for (;;) {
    let match: boolean = false;
    match = item.$m.getU32(item.$o + 24 /* location.relfilelocator.relNumber */) === relfilelocator.relNumber && item.$m.getU32(item.$o + 20 /* location.relfilelocator.dbOid */) === relfilelocator.dbOid && item.$m.getU32(item.$o + 16 /* location.relfilelocator.spcOid */) === relfilelocator.spcOid;
    if (match || item.next === null) {
      // If we reached the end of list and no match was found, take over
      // the last entry
      if (!match) {
        setPlain(item.location, relfilelocator, 12);
        item.$m.setU32(item.$o + 28 /* location.location */, location);
      } else if (set) {
        item.$m.setU32(item.$o + 28 /* location.location */, location);
      }
      // Move the entry to the front of the LRU list
      if (!samePtr(item, scan_locations.head)) {
        // unlink
        if (samePtr(item, scan_locations.tail)) {
          scan_locations.tail = item.prev;
        }
        item.prev.next = item.next;
        if (item.next) {
          item.next.prev = item.prev;
        }
        // link
        item.prev = null;
        item.next = scan_locations.head;
        scan_locations.head.prev = item;
        scan_locations.head = item;
      }
      return item.$m.getU32(item.$o + 28 /* location.location */);
    }
    item = item.next;
  }
  // not reached
}

/**
 * ss_get_location --- get the optimal starting location for scan
 *
 * Returns the last-reported location of a sequential scan on the
 * relation, or 0 if no valid location is found.
 *
 * We expect the caller has just done RelationGetNumberOfBlocks(), and
 * so that number is passed in rather than computing it again.  The result
 * is guaranteed less than relnblocks (assuming that's > 0).
 */
export function ss_get_location(rel: RelationData, relnblocks: BlockNumber): BlockNumber {
  let startloc: BlockNumber = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 24).lock, LW_EXCLUSIVE);
  startloc = ss_search(setPlain(RelFileLocator.alloc(), rel.rd_locator, 12), 0, false);
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 24).lock);
  // If the location is not a valid block number for this scan, start at 0.
  //
  // This can happen if for instance a VACUUM truncated the table since the
  // location was saved.
  if (startloc >= relnblocks) {
    startloc = 0;
  }
  return startloc;
}

/**
 * ss_report_location --- update the current scan location
 *
 * Writes an entry into the shared Sync Scan state of the form
 * (relfilelocator, blocknumber), overwriting any existing entry for the
 * same relfilelocator.
 */
export function ss_report_location(rel: RelationData, location: BlockNumber): void {
  // To reduce lock contention, only report scan progress every N pages. For
  // the same reason, don't block if the lock isn't immediately available.
  // Missing a few updates isn't critical, it just means that a new scan
  // that wants to join the pack will start a little bit behind the head of
  // the scan.  Hopefully the pages are still in OS cache and the scan
  // catches up quickly.
  if (location % SYNC_SCAN_REPORT_INTERVAL === 0) {
    if (LWLockConditionalAcquire(LWLockPadded.at(MainLWLockArray, 24).lock, LW_EXCLUSIVE)) {
      ss_search(setPlain(RelFileLocator.alloc(), rel.rd_locator, 12), location, true);
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 24).lock);
    }
  }
}
