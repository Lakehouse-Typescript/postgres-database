import { dlist_head } from '../lib/ilist.ts';
import { Arr, Datum, Layout, Ptr, Struct, allocArray, elemAt, newArray, setArr, zeroArr } from '../../runtime/c.ts';
import type { LOCALLOCK } from '../storage/lock.ts';

export const RELEASE_PRIO_TUPDESC_REFS = 400;
export const RELEASE_PRIO_BUFFER_IOS = 100;
export const RELEASE_PRIO_BUFFER_PINS = 200;
export const RELEASE_PRIO_FILES = 600;
export const RELEASE_PRIO_DSMS = 400;
export const RELEASE_PRIO_WAITEVENTSETS = 700;
export const RELEASE_PRIO_CATCACHE_REFS = 100;
export const RELEASE_PRIO_CATCACHE_LIST_REFS = 200;
export const RELEASE_PRIO_PLANCACHE_REFS = 300;
export const RELEASE_PRIO_RELCACHE_REFS = 300;
export const RELEASE_PRIO_SNAPSHOT_REFS = 500;
export const RELEASE_PRIO_FIRST = 1;

/**
 * Resource releasing is done in three phases: pre-locks, locks, and
 * post-locks.  The pre-lock phase must release any resources that are visible
 * to other backends (such as pinned buffers); this ensures that when we
 * release a lock that another backend may be waiting on, it will see us as
 * being fully out of our transaction.  The post-lock phase should be used for
 * backend-internal cleanup.
 *
 * Within each phase, resources are released in priority order.  Priority is
 * just an integer specified in ResourceOwnerDesc.  The priorities of built-in
 * resource types are given below, extensions may use any priority relative to
 * those or RELEASE_PRIO_FIRST/LAST.  RELEASE_PRIO_FIRST is a fine choice if
 * your resource doesn't depend on any other resources.
 */

export const RESOURCE_RELEASE_BEFORE_LOCKS: number = 1;
export const RESOURCE_RELEASE_LOCKS: number = 2;
export const RESOURCE_RELEASE_AFTER_LOCKS: number = 3;
export type ResourceReleasePhase = number;
export type ResourceReleasePriority = number;
export type ResourceReleaseCallback = (a0: ResourceReleasePhase, a1: boolean, a2: boolean, a3: any) => void;

/**
 * ResourceElem represents a reference associated with a resource owner.
 *
 * All objects managed by this code are required to fit into a Datum,
 * which is fine since they are generally pointers or integers.
 */
export class ResourceElem extends Struct {
  item: Datum = 0;
  /** NULL indicates a free hash table slot */
  kind: ResourceOwnerDesc = null;
  $copy(s: any): void { this.item = s.item; this.kind = s.kind; }
  $clear(): void { this.item = 0; this.kind = null; }
  static at(p: ResourceElem, i: number): ResourceElem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["item", 0, "datum", 0], ["kind", 8, "ptr", 0]];
}

/**
 * In order to track an object, resowner.c needs a few callbacks for it.
 * The callbacks for resources of a specific kind are encapsulated in
 * ResourceOwnerDesc.
 *
 * Note that the callbacks occur post-commit or post-abort, so the callback
 * functions can only do noncritical cleanup and must not fail.
 */
export class ResourceOwnerDesc extends Struct {
  /** name for the object kind, for debugging */
  name: Ptr = null;
  release_phase: ResourceReleasePhase = 0;
  release_priority: ResourceReleasePriority = 0;
  ReleaseResource: (a0: Datum) => void = null;
  DebugPrint: (a0: Datum) => Ptr = null;
  $copy(s: any): void { this.name = s.name; this.release_phase = s.release_phase; this.release_priority = s.release_priority; this.ReleaseResource = s.ReleaseResource; this.DebugPrint = s.DebugPrint; }
  $clear(): void { this.name = null; this.release_phase = 0; this.release_priority = 0; this.ReleaseResource = null; this.DebugPrint = null; }
  static at(p: ResourceOwnerDesc, i: number): ResourceOwnerDesc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["name", 0, "ptr", 0], ["release_phase", 8, "e32", 0], ["release_priority", 12, "u32", 0], ["ReleaseResource", 16, "ptr", 0], ["DebugPrint", 24, "ptr", 0]];
}

/** ResourceOwner objects look like this */
export class ResourceOwnerData extends Struct {
  /** NULL if no parent (toplevel owner) */
  parent: ResourceOwnerData = null;
  /** head of linked list of children */
  firstchild: ResourceOwnerData = null;
  /** next child of same parent */
  nextchild: ResourceOwnerData = null;
  /** name (just for debugging) */
  name: Ptr = null;
  releasing: boolean = false;
  /** are 'hash' and 'arr' sorted by priority? */
  sorted: boolean = false;
  /** number of owned locks */
  nlocks: number = 0;
  /** how many items are stored in the array */
  narr: number = 0;
  /** how many items are stored in the hash */
  nhash: number = 0;
  arr: ResourceElem[] = allocArray(ResourceElem, 32);
  hash: ResourceElem = null;
  /** allocated length of hash[] */
  capacity: number = 0;
  /** grow hash when reach this */
  grow_at: number = 0;
  /** list of owned locks */
  locks: Arr<LOCALLOCK> = newArray(15, null);
  aio_handles: dlist_head = new dlist_head();
  $copy(s: any): void { this.parent = s.parent; this.firstchild = s.firstchild; this.nextchild = s.nextchild; this.name = s.name; this.releasing = s.releasing; this.sorted = s.sorted; this.nlocks = s.nlocks; this.narr = s.narr; this.nhash = s.nhash; setArr(this.arr, s.arr, 32); this.hash = s.hash; this.capacity = s.capacity; this.grow_at = s.grow_at; setArr(this.locks, s.locks, 15); this.aio_handles.$set(s.aio_handles); }
  $clear(): void { this.parent = null; this.firstchild = null; this.nextchild = null; this.name = null; this.releasing = false; this.sorted = false; this.nlocks = 0; this.narr = 0; this.nhash = 0; zeroArr(this.arr, "obj", 32, null); this.hash = null; this.capacity = 0; this.grow_at = 0; zeroArr(this.locks, "ptr", 15, null); this.aio_handles.$zero(); }
  static at(p: ResourceOwnerData, i: number): ResourceOwnerData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 704;
  static $layout: Layout = [["parent", 0, "ptr", 0], ["firstchild", 8, "ptr", 0], ["nextchild", 16, "ptr", 0], ["name", 24, "ptr", 0], ["releasing", 32, "bool", 0], ["sorted", 33, "bool", 0], ["nlocks", 34, "u8", 0], ["narr", 35, "u8", 0], ["nhash", 36, "u32", 0], ["arr", 40, "obj[]", 32, () => ResourceElem], ["hash", 552, "ptr", 0], ["capacity", 560, "u32", 0], ["grow_at", 564, "u32", 0], ["locks", 568, "ptr[]", 15], ["aio_handles", 688, "obj", 0, () => dlist_head]];
}
