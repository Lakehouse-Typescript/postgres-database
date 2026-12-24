// resowner.c
//   POSTGRES resource owner management code.
//
// Query-lifespan resources are tracked by associating them with
// ResourceOwner objects.  This provides a simple mechanism for ensuring
// that such resources are freed at the right time.
// See utils/resowner/README for more info on how to use it.
//
// The implementation consists of a small fixed-size array and a hash table.
// New entries are inserted to the fixed-size array, and when the array
// fills up, all the entries are moved to the hash table.  This way, the
// array always contains a few most recently remembered references.  To find
// a particular reference, you need to search both the array and the hash
// table.
//
// The most frequent usage is that a resource is remembered, and forgotten
// shortly thereafter.  For example, pin a buffer, read one tuple from it,
// release the pin.  Linearly scanning the small array handles that case
// efficiently.  However, some resources are held for a longer time, and
// sometimes a lot of resources need to be held simultaneously.  The hash
// table handles those cases.
//
// When it's time to release the resources, we sort them according to the
// release-priority of each resource, and release them in that order.
//
// Local lock references are special, they are not stored in the array or
// the hash table.  Instead, each resource owner has a separate small cache
// of locks it owns.  The lock manager has the same information in its local
// lock hash table, and we fall back on that if the cache overflows, but
// traversing the hash table is slower when there are a lot of locks
// belonging to other resource owners.  This is to speed up bulk releasing
// or reassigning locks from a resource owner to its parent.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/resowner/resowner.c
import { pgaio_io_release_resowner } from '../../storage/aio/aio.ts';
import { on_shmem_exit } from '../../storage/ipc/ipc.ts';
import { LockReassignCurrentOwner, LockReleaseCurrentOwner } from '../../storage/lmgr/lock.ts';
import { ReleasePredicateLocks } from '../../storage/lmgr/predicate.ts';
import { ProcReleaseLocks } from '../../storage/lmgr/proc.ts';
import { TopMemoryContext } from '../mmgr/mcxt.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { hash_combine64, murmurhash64 } from '../../../include/common/hashfn.inline.ts';
import { pg_cmp_u32 } from '../../../include/common/int.inline.ts';
import { dlist_delete_from, dlist_head_node, dlist_init, dlist_is_empty, dlist_push_tail } from '../../../include/lib/ilist.inline.ts';
import { RESOURCE_RELEASE_AFTER_LOCKS, RESOURCE_RELEASE_BEFORE_LOCKS, RESOURCE_RELEASE_LOCKS, ResourceElem, ResourceOwnerData } from '../../../include/utils/resowner.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, addrOf, allocObjs, elemAt, firstOf, samePtr } from '../../../runtime/c.ts';
import { DatumGetPointer } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import type { dlist_node } from '../../../include/lib/ilist.ts';
import type { LOCALLOCK } from '../../../include/storage/lock.ts';
import type { ResourceOwnerDesc, ResourceReleaseCallback, ResourceReleasePhase } from '../../../include/utils/resowner.ts';

export const RESOWNER_ARRAY_SIZE = 32;
export const RESOWNER_HASH_INIT_SIZE = 64;
export const MAX_RESOWNER_LOCKS = 15;

/** List of add-on callbacks for resource releasing */
export class ResourceReleaseCallbackItem extends Struct {
  next: ResourceReleaseCallbackItem = null;
  callback: ResourceReleaseCallback = null;
  arg: any = null;
  $copy(s: any): void { this.next = s.next; this.callback = s.callback; this.arg = s.arg; }
  $clear(): void { this.next = null; this.callback = null; this.arg = null; }
  static at(p: ResourceReleaseCallbackItem, i: number): ResourceReleaseCallbackItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["next", 0, "ptr", 0], ["callback", 8, "ptr", 0], ["arg", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'resowner.c';

// ResourceElem represents a reference associated with a resource owner.
//
// All objects managed by this code are required to fit into a Datum,
// which is fine since they are generally pointers or integers.
// NULL indicates a free hash table slot
// Size of the fixed-size array to hold most-recently remembered resources.
// Initially allocated size of a ResourceOwner's hash table.  Must be power of
// two because we use (capacity - 1) as mask for hashing.
// How many items may be stored in a hash table of given capacity.  When this
// number is reached, we must resize.
//
// The hash table must always have enough free space that we can copy the
// entries from the array to it, in ResourceOwnerSort.  We also insist that
// the initial size is large enough that we don't hit the max size immediately
// when it's created.  Aside from those limitations, 0.75 is a reasonable fill
// factor.
// MAX_RESOWNER_LOCKS is the size of the per-resource owner locks cache. It's
// chosen based on some testing with pg_dump with a large schema. When the
// tests were done (on 9.2), resource owners in a pg_dump run contained up
// to 9 locks, regardless of the schema size, except for the top resource
// owner which contained much more (overflowing the cache). 15 seems like a
// nice round number that's somewhat higher than what pg_dump needs. Note that
// making this number larger is not free - the bigger the cache, the slower
// it is to release locks (in retail), when a resource owner holds many locks.
// ResourceOwner objects look like this
// NULL if no parent (toplevel owner)
// head of linked list of children
// next child of same parent
// name (just for debugging)
// When ResourceOwnerRelease is called, we sort the 'hash' and 'arr' by
// the release priority.  After that, no new resources can be remembered
// or forgotten in retail.  We have separate flags because
// ResourceOwnerReleaseAllOfKind() temporarily sets 'releasing' without
// sorting the arrays.
// are 'hash' and 'arr' sorted by priority?
// Number of items in the locks cache, array, and hash table respectively.
// (These are packed together to avoid padding in the struct.)
// number of owned locks
// how many items are stored in the array
// how many items are stored in the hash
// The fixed-size array for recent resources.
//
// If 'sorted' is set, the contents are sorted by release priority.
// The hash table.  Uses open-addressing.  'nhash' is the number of items
// present; if it would exceed 'grow_at', we enlarge it and re-hash.
// 'grow_at' should be rather less than 'capacity' so that we don't waste
// too much time searching for empty slots.
//
// If 'sorted' is set, the contents are no longer hashed, but sorted by
// release priority.  The first 'nhash' elements are occupied, the rest
// are empty.
// allocated length of hash[]
// grow hash when reach this
// The local locks cache.
// list of owned locks
// AIO handles need be registered in critical sections and therefore
// cannot use the normal ResourceElem mechanism.
// GLOBAL MEMORY                               *
export let CurrentResourceOwner: ResourceOwnerData = null;
export function set_CurrentResourceOwner(v: ResourceOwnerData): ResourceOwnerData { return (CurrentResourceOwner = v); }

export let CurTransactionResourceOwner: ResourceOwnerData = null;
export function set_CurTransactionResourceOwner(v: ResourceOwnerData): ResourceOwnerData { return (CurTransactionResourceOwner = v); }

export let TopTransactionResourceOwner: ResourceOwnerData = null;
export function set_TopTransactionResourceOwner(v: ResourceOwnerData): ResourceOwnerData { return (TopTransactionResourceOwner = v); }

export let AuxProcessResourceOwner: ResourceOwnerData = null;
export function set_AuxProcessResourceOwner(v: ResourceOwnerData): ResourceOwnerData { return (AuxProcessResourceOwner = v); }

// #define RESOWNER_STATS
// List of add-on callbacks for resource releasing
export let ResourceRelease_callbacks: ResourceReleaseCallbackItem = null;
export function set_ResourceRelease_callbacks(v: ResourceReleaseCallbackItem): ResourceReleaseCallbackItem { return (ResourceRelease_callbacks = v); }

// Internal routines

// INTERNAL ROUTINES                             *

/** Hash function for value+kind combination. */
export function hash_resource_elem(value: Datum, kind: ResourceOwnerDesc): number {
  // Most resource kinds store a pointer in 'value', and pointers are unique
  // all on their own.  But some resources store plain integers (Files and
  // Buffers as of this writing), so we want to incorporate the 'kind' in
  // the hash too, otherwise those resources will collide a lot.  But
  // because there are only a few resource kinds like that - and only a few
  // resource kinds to begin with - we don't need to work too hard to mix
  // 'kind' into the hash.  Just add it with hash_combine(), it perturbs the
  // result enough for our purposes.
  return Number(BigInt.asUintN(32, hash_combine64(murmurhash64(BigInt(typeof value === "number" ? value >>> 0 : addrOf(value))), BigInt(addrOf(kind)))));
}

/** Adds 'value' of given 'kind' to the ResourceOwner's hash table */
export function ResourceOwnerAddToHash(owner: ResourceOwnerData, value: Datum, kind: ResourceOwnerDesc): void {
  const mask: number = (owner.capacity - 1) >>> 0;
  let idx: number = 0;
  // Insert into first free slot at or after hash location.
  idx = (hash_resource_elem(value, kind) & mask) >>> 0;
  for (;;) {
    if (ResourceElem.at(owner.hash, idx).kind === null) {
      break;
    }
    // found a free slot
    idx = ((idx + 1) >>> 0 & mask) >>> 0;
  }
  ResourceElem.at(owner.hash, idx).item = value;
  ResourceElem.at(owner.hash, idx).kind = kind;
  owner.nhash = (owner.nhash + 1) >>> 0;
}

/** Comparison function to sort by release phase and priority */
export function resource_priority_cmp(a: any, b: any): number {
  const ra: ResourceElem = a;
  const rb: ResourceElem = b;
  // Note: reverse order
  if (ra.kind.release_phase === rb.kind.release_phase) {
    return pg_cmp_u32(rb.kind.release_priority, ra.kind.release_priority);
  } else if (ra.kind.release_phase > rb.kind.release_phase) {
    return -1;
  } else {
    return 1;
  }
}

/**
 * Sort resources in reverse release priority.
 *
 * If the hash table is in use, all the elements from the fixed-size array are
 * moved to the hash table, and then the hash table is sorted.  If there is no
 * hash table, then the fixed-size array is sorted directly.  In either case,
 * the result is one sorted array that contains all the resources.
 */
export function ResourceOwnerSort(owner: ResourceOwnerData): void {
  let items: ResourceElem = null;
  let nitems: number = 0;
  if (owner.nhash === 0) {
    items = firstOf(owner.arr);
    nitems = owner.narr;
  } else {
    // Compact the hash table, so that all the elements are in the
    // beginning of the 'hash' array, with no empty elements.
    let dst: number = 0;
    for (let idx: number = 0; idx >>> 0 < owner.capacity; idx++) {
      if (ResourceElem.at(owner.hash, idx).kind !== null) {
        if (dst !== idx >>> 0) {
          ResourceElem.at(owner.hash, dst).$set(ResourceElem.at(owner.hash, idx));
        }
        dst = (dst + 1) >>> 0;
      }
    }
    // Move all entries from the fixed-size array to 'hash'.
    //
    // RESOWNER_HASH_MAX_ITEMS is defined so that there is always enough
    // free space to move all the elements from the fixed-size array to
    // the hash.
    for (let idx: number = 0; idx < owner.narr; idx++) {
      ResourceElem.at(owner.hash, dst).$set(owner.arr[idx]);
      dst = (dst + 1) >>> 0;
    }
    owner.narr = 0;
    owner.nhash = dst;
    items = owner.hash;
    nitems = owner.nhash;
  }
  pg_qsort(items, nitems, ResourceElem.$size, resource_priority_cmp);
}

/** Call the ReleaseResource callback on entries with given 'phase'. */
export function ResourceOwnerReleaseAll(owner: ResourceOwnerData, phase: ResourceReleasePhase, printLeakWarnings: boolean): void {
  let items: ResourceElem = null;
  let nitems: number = 0;
  let using_arr: boolean = false;
  // ResourceOwnerSort must've been called already.  All the resources are
  // either in the array or the hash.
  if (owner.nhash === 0) {
    items = firstOf(owner.arr);
    nitems = owner.narr;
    using_arr = true;
  } else {
    items = owner.hash;
    nitems = owner.nhash;
    using_arr = false;
  }
  // The resources are sorted in reverse priority order.  Release them
  // starting from the end, until we hit the end of the phase that we are
  // releasing now.  We will continue from there when called again for the
  // next phase.
  while (nitems > 0) {
    const idx: number = (nitems - 1) >>> 0;
    const value: Datum = ResourceElem.at(items, idx).item;
    const kind: ResourceOwnerDesc = ResourceElem.at(items, idx).kind;
    if (kind.release_phase > phase) {
      break;
    }
    if (printLeakWarnings) {
      let res_str: Ptr = null;
      res_str = kind.DebugPrint ? kind.DebugPrint(value) : psprintf("%s %p", kind.name, DatumGetPointer(value));
      elog(19, $c, 395, 'ResourceOwnerReleaseAll')?.("resource was not closed: %s", res_str);
      pfree(res_str);
    }
    // Update stored count to forget the item before calling its
    // ReleaseResource method.  This avoids double-free crashes in case an
    // error gets thrown within ReleaseResource.
    nitems = (nitems - 1) >>> 0;
    if (using_arr) {
      owner.narr = nitems & 0xff;
    } else {
      owner.nhash = nitems;
    }
    kind.ReleaseResource(value);
  }
}

// EXPORTED ROUTINES                             *

/**
 * ResourceOwnerCreate
 *   Create an empty ResourceOwner.
 *
 * All ResourceOwner objects are kept in TopMemoryContext, since they should
 * only be freed explicitly.
 */
export function ResourceOwnerCreate(parent: ResourceOwnerData, name: Ptr): ResourceOwnerData {
  let owner: ResourceOwnerData = null;
  owner = new ResourceOwnerData();
  owner.name = name;
  if (parent) {
    owner.parent = parent;
    owner.nextchild = parent.firstchild;
    parent.firstchild = owner;
  }
  dlist_init(owner.aio_handles);
  return owner;
}

/**
 * Make sure there is room for at least one more resource in an array.
 *
 * This is separate from actually inserting a resource because if we run out
 * of memory, it's critical to do so *before* acquiring the resource.
 *
 * NB: Make sure there are no unrelated ResourceOwnerRemember() calls between
 * your ResourceOwnerEnlarge() call and the ResourceOwnerRemember() call that
 * you reserved the space for!
 */
export function ResourceOwnerEnlarge(owner: ResourceOwnerData): void {
  // Mustn't try to remember more resources after we have already started
  // releasing
  if (owner.releasing) {
    throw elog(21, $c, 466, 'ResourceOwnerEnlarge')("ResourceOwnerEnlarge called after release started");
  }
  if (owner.narr < RESOWNER_ARRAY_SIZE) {
    return; // no work needed
  }
  // Is there space in the hash? If not, enlarge it.
  if ((owner.narr + owner.nhash) >>> 0 >= owner.grow_at) {
    let i: number = 0;
    let oldcap: number = 0;
    let newcap: number = 0;
    let oldhash: ResourceElem = null;
    let newhash: ResourceElem = null;
    oldhash = owner.hash;
    oldcap = owner.capacity;
    // Double the capacity (it must stay a power of 2!)
    newcap = oldcap > 0 ? Math.imul(oldcap, 2) >>> 0 : RESOWNER_HASH_INIT_SIZE;
    newhash = allocObjs(ResourceElem, newcap);
    // We assume we can't fail below this point, so OK to scribble on the
    // owner
    owner.hash = newhash;
    owner.capacity = newcap;
    owner.grow_at = (newcap - 32) >>> 0 < Math.imul((newcap / 4) >>> 0, 3) >>> 0 ? (newcap - 32) >>> 0 : Math.imul((newcap / 4) >>> 0, 3) >>> 0;
    owner.nhash = 0;
    if (oldhash !== null) {
      // Transfer any pre-existing entries into the new hash table; they
      // don't necessarily go where they were before, so this simple
      // logic is the best way.
      for (i = 0; i < oldcap; i++) {
        if (ResourceElem.at(oldhash, i).kind !== null) {
          ResourceOwnerAddToHash(owner, ResourceElem.at(oldhash, i).item, ResourceElem.at(oldhash, i).kind);
        }
      }
      // And release old hash table.
      pfree(oldhash);
    }
  }
  // Move items from the array to the hash
  for (let i: number = 0; i < owner.narr; i++) {
    ResourceOwnerAddToHash(owner, owner.arr[i].item, owner.arr[i].kind);
  }
  owner.narr = 0;
}

/**
 * Remember that an object is owned by a ResourceOwner
 *
 * Caller must have previously done ResourceOwnerEnlarge()
 */
export function ResourceOwnerRemember(owner: ResourceOwnerData, value: Datum, kind: ResourceOwnerDesc): void {
  let idx: number = 0;
  // sanity check the ResourceOwnerDesc
  // Mustn't try to remember more resources after we have already started
  // releasing.  We already checked this in ResourceOwnerEnlarge.
  if (owner.narr >= RESOWNER_ARRAY_SIZE) {
    // forgot to call ResourceOwnerEnlarge?
    throw elog(21, $c, 549, 'ResourceOwnerRemember')("ResourceOwnerRemember called but array was full");
  }
  // Append to the array.
  idx = owner.narr;
  owner.arr[idx].item = value;
  owner.arr[idx].kind = kind;
  owner.narr = owner.narr + 1;
}

/**
 * Forget that an object is owned by a ResourceOwner
 *
 * Note: If same resource ID is associated with the ResourceOwner more than
 * once, one instance is removed.
 *
 * Note: Forgetting a resource does not guarantee that there is room to
 * remember a new resource.  One exception is when you forget the most
 * recently remembered resource; that does make room for a new remember call.
 * Some code callers rely on that exception.
 */
export function ResourceOwnerForget(owner: ResourceOwnerData, value: Datum, kind: ResourceOwnerDesc): void {
  // Mustn't call this after we have already started releasing resources.
  // (Release callback functions are not allowed to release additional
  // resources.)
  if (owner.releasing) {
    throw elog(21, $c, 579, 'ResourceOwnerForget')("ResourceOwnerForget called for %s after release started", kind.name);
  }
  // Search through all items in the array first.
  for (let i: number = owner.narr - 1; i >= 0; i--) {
    if (owner.arr[i].item === value && owner.arr[i].kind === kind) {
      owner.arr[i].$set(owner.arr[owner.narr - 1]);
      owner.narr = owner.narr - 1;
      return;
    }
  }
  // Search hash
  if (owner.nhash > 0) {
    const mask: number = (owner.capacity - 1) >>> 0;
    let idx: number = 0;
    idx = (hash_resource_elem(value, kind) & mask) >>> 0;
    for (let i: number = 0; i < owner.capacity; i++) {
      if (ResourceElem.at(owner.hash, idx).item === value && ResourceElem.at(owner.hash, idx).kind === kind) {
        ResourceElem.at(owner.hash, idx).item = 0;
        ResourceElem.at(owner.hash, idx).kind = null;
        owner.nhash = (owner.nhash - 1) >>> 0;
        return;
      }
      idx = ((idx + 1) >>> 0 & mask) >>> 0;
    }
  }
  // Use %p to print the reference, since most objects tracked by a resource
  // owner are pointers.  It's a bit misleading if it's not a pointer, but
  // this is a programmer error, anyway.
  throw elog(21, $c, 628, 'ResourceOwnerForget')("%s %p is not owned by resource owner %s", kind.name, DatumGetPointer(value), owner.name);
}

/**
 * ResourceOwnerRelease
 *   Release all resources owned by a ResourceOwner and its descendants,
 *   but don't delete the owner objects themselves.
 *
 * Note that this executes just one phase of release, and so typically
 * must be called three times.  We do it this way because (a) we want to
 * do all the recursion separately for each phase, thereby preserving
 * the needed order of operations; and (b) xact.c may have other operations
 * to do between the phases.
 *
 * phase: release phase to execute
 * isCommit: true for successful completion of a query or transaction,
 *     false for unsuccessful
 * isTopLevel: true if completing a main transaction, else false
 *
 * isCommit is passed because some modules may expect that their resources
 * were all released already if the transaction or portal finished normally.
 * If so it is reasonable to give a warning (NOT an error) should any
 * unreleased resources be present.  When isCommit is false, such warnings
 * are generally inappropriate.
 *
 * isTopLevel is passed when we are releasing TopTransactionResourceOwner
 * at completion of a main transaction.  This generally means that *all*
 * resources will be released, and so we can optimize things a bit.
 *
 * NOTE: After starting the release process, by calling this function, no new
 * resources can be remembered in the resource owner.  You also cannot call
 * ResourceOwnerForget on any previously remembered resources to release
 * resources "in retail" after that, you must let the bulk release take care
 * of them.
 */
export function ResourceOwnerRelease(owner: ResourceOwnerData, phase: ResourceReleasePhase, isCommit: boolean, isTopLevel: boolean): void {
  // There's not currently any setup needed before recursing
  ResourceOwnerReleaseInternal(owner, phase, isCommit, isTopLevel);
}

export function ResourceOwnerReleaseInternal(owner: ResourceOwnerData, phase: ResourceReleasePhase, isCommit: boolean, isTopLevel: boolean): void {
  let child: ResourceOwnerData = null;
  let save: ResourceOwnerData = null;
  let item: ResourceReleaseCallbackItem = null;
  let next: ResourceReleaseCallbackItem = null;
  // Recurse to handle descendants
  for (child = owner.firstchild; child !== null; child = child.nextchild) {
    ResourceOwnerReleaseInternal(child, phase, isCommit, isTopLevel);
  }
  // To release the resources in the right order, sort them by phase and
  // priority.
  //
  // The ReleaseResource callback functions are not allowed to remember or
  // forget any other resources after this. Otherwise we lose track of where
  // we are in processing the hash/array.
  if (!owner.releasing) {
    owner.releasing = true;
  }
  // Phase is normally > RESOURCE_RELEASE_BEFORE_LOCKS, if this is not
  // the first call to ResourceOwnerRelease. But if an error happens
  // between the release phases, we might get called again for the same
  // ResourceOwner from AbortTransaction.
  if (!owner.sorted) {
    ResourceOwnerSort(owner);
    owner.sorted = true;
  }
  // Make CurrentResourceOwner point to me, so that the release callback
  // functions know which resource owner is been released.
  save = CurrentResourceOwner;
  CurrentResourceOwner = owner;
  if (phase === RESOURCE_RELEASE_BEFORE_LOCKS) {
    // Release all resources that need to be released before the locks.
    //
    // During a commit, there shouldn't be any remaining resources ---
    // that would indicate failure to clean up the executor correctly ---
    // so issue warnings.  In the abort case, just clean up quietly.
    ResourceOwnerReleaseAll(owner, phase, isCommit);
    while (!dlist_is_empty(owner.aio_handles)) {
      const node: dlist_node = dlist_head_node(owner.aio_handles);
      pgaio_io_release_resowner(node, !isCommit);
    }
  } else if (phase === RESOURCE_RELEASE_LOCKS) {
    if (isTopLevel) {
      // For a top-level xact we are going to release all locks (or at
      // least all non-session locks), so just do a single lmgr call at
      // the top of the recursion.
      if (owner === TopTransactionResourceOwner) {
        ProcReleaseLocks(isCommit);
        ReleasePredicateLocks(isCommit, false);
      }
    } else {
      // Release locks retail.  Note that if we are committing a
      // subtransaction, we do NOT release its locks yet, but transfer
      // them to the parent.
      let locks: Arr<LOCALLOCK> = null;
      let nlocks: number = 0;
      // Pass the list of locks owned by this resource owner to the lock
      // manager, unless it has overflowed.
      if (owner.nlocks > MAX_RESOWNER_LOCKS) {
        locks = null;
        nlocks = 0;
      } else {
        locks = owner.locks;
        nlocks = owner.nlocks;
      }
      if (isCommit) {
        LockReassignCurrentOwner(locks, nlocks);
      } else {
        LockReleaseCurrentOwner(locks, nlocks);
      }
    }
  } else if (phase === RESOURCE_RELEASE_AFTER_LOCKS) {
    // Release all resources that need to be released after the locks.
    ResourceOwnerReleaseAll(owner, phase, isCommit);
  }
  // Let add-on modules get a chance too
  for (item = ResourceRelease_callbacks; item; item = next) {
    // allow callbacks to unregister themselves when called
    next = item.next;
    item.callback(phase, isCommit, isTopLevel, item.arg);
  }
  CurrentResourceOwner = save;
}

/**
 * ResourceOwnerReleaseAllOfKind
 *   Release all resources of a certain type held by this owner.
 */
export function ResourceOwnerReleaseAllOfKind(owner: ResourceOwnerData, kind: ResourceOwnerDesc): void {
  // Mustn't call this after we have already started releasing resources.
  if (owner.releasing) {
    throw elog(21, $c, 829, 'ResourceOwnerReleaseAllOfKind')("ResourceOwnerForget called for %s after release started", kind.name);
  }
  // Temporarily set 'releasing', to prevent calls to ResourceOwnerRemember
  // while we're scanning the owner.  Enlarging the hash would cause us to
  // lose track of the point we're scanning.
  owner.releasing = true;
  // Array first
  for (let i: number = 0; i < owner.narr; i++) {
    if (owner.arr[i].kind === kind) {
      const value: Datum = owner.arr[i].item;
      owner.arr[i].$set(owner.arr[owner.narr - 1]);
      owner.narr = owner.narr - 1;
      i--;
      kind.ReleaseResource(value);
    }
  }
  // Then hash
  for (let i: number = 0; i >>> 0 < owner.capacity; i++) {
    if (ResourceElem.at(owner.hash, i).kind === kind) {
      const value: Datum = ResourceElem.at(owner.hash, i).item;
      ResourceElem.at(owner.hash, i).item = 0;
      ResourceElem.at(owner.hash, i).kind = null;
      owner.nhash = (owner.nhash - 1) >>> 0;
      kind.ReleaseResource(value);
    }
  }
  owner.releasing = false;
}

/**
 * ResourceOwnerDelete
 *   Delete an owner object and its descendants.
 *
 * The caller must have already released all resources in the object tree.
 */
export function ResourceOwnerDelete(owner: ResourceOwnerData): void {
  // We had better not be deleting CurrentResourceOwner ...
  // And it better not own any resources, either
  // Delete children.  The recursive call will delink the child from me, so
  // just iterate as long as there is a child.
  while (owner.firstchild !== null) {
    ResourceOwnerDelete(owner.firstchild);
  }
  // We delink the owner from its parent before deleting it, so that if
  // there's an error we won't have deleted/busted owners still attached to
  // the owner tree.  Better a leak than a crash.
  ResourceOwnerNewParent(owner, null);
  // And free the object.
  if (owner.hash) {
    pfree(owner.hash);
  }
  pfree(owner);
}

/** Fetch parent of a ResourceOwner (returns NULL if top-level owner) */
export function ResourceOwnerGetParent(owner: ResourceOwnerData): ResourceOwnerData {
  return owner.parent;
}

/** Reassign a ResourceOwner to have a new parent */
export function ResourceOwnerNewParent(owner: ResourceOwnerData, newparent: ResourceOwnerData): void {
  const oldparent: ResourceOwnerData = owner.parent;
  if (oldparent) {
    if (owner === oldparent.firstchild) {
      oldparent.firstchild = owner.nextchild;
    } else {
      let child: ResourceOwnerData = null;
      for (child = oldparent.firstchild; child; child = child.nextchild) {
        if (owner === child.nextchild) {
          child.nextchild = owner.nextchild;
          break;
        }
      }
    }
  }
  if (newparent) {
    owner.parent = newparent;
    owner.nextchild = newparent.firstchild;
    newparent.firstchild = owner;
  } else {
    owner.parent = null;
    owner.nextchild = null;
  }
}

/**
 * Register or deregister callback functions for resource cleanup
 *
 * These functions can be used by dynamically loaded modules.  These used
 * to be the only way for an extension to register custom resource types
 * with a resource owner, but nowadays it is easier to define a new
 * ResourceOwnerDesc with custom callbacks.
 */
export function RegisterResourceReleaseCallback(callback: ResourceReleaseCallback, arg: any): void {
  let item: ResourceReleaseCallbackItem = null;
  item = new ResourceReleaseCallbackItem();
  item.callback = callback;
  item.arg = arg;
  item.next = ResourceRelease_callbacks;
  ResourceRelease_callbacks = item;
}

export function UnregisterResourceReleaseCallback(callback: ResourceReleaseCallback, arg: any): void {
  let item: ResourceReleaseCallbackItem = null;
  let prev: ResourceReleaseCallbackItem = null;
  prev = null;
  for (item = ResourceRelease_callbacks; item; prev = item, item = item.next) {
    if (item.callback === callback && samePtr(item.arg, arg)) {
      if (prev) {
        prev.next = item.next;
      } else {
        ResourceRelease_callbacks = item.next;
      }
      pfree(item);
      break;
    }
  }
}

/** Establish an AuxProcessResourceOwner for the current process. */
export function CreateAuxProcessResourceOwner(): void {
  AuxProcessResourceOwner = ResourceOwnerCreate(null, $("AuxiliaryProcess"));
  CurrentResourceOwner = AuxProcessResourceOwner;
  // Register a shmem-exit callback for cleanup of aux-process resource
  // owner.  (This needs to run after, e.g., ShutdownXLOG.)
  on_shmem_exit(ReleaseAuxProcessResourcesCallback, 0);
}

/**
 * Convenience routine to release all resources tracked in
 * AuxProcessResourceOwner (but that resowner is not destroyed here).
 * Warn about leaked resources if isCommit is true.
 */
export function ReleaseAuxProcessResources(isCommit: boolean): void {
  // At this writing, the only thing that could actually get released is
  // buffer pins; but we may as well do the full release protocol.
  ResourceOwnerRelease(AuxProcessResourceOwner, RESOURCE_RELEASE_BEFORE_LOCKS, isCommit, true);
  ResourceOwnerRelease(AuxProcessResourceOwner, RESOURCE_RELEASE_LOCKS, isCommit, true);
  ResourceOwnerRelease(AuxProcessResourceOwner, RESOURCE_RELEASE_AFTER_LOCKS, isCommit, true);
  // allow it to be reused
  AuxProcessResourceOwner.releasing = false;
  AuxProcessResourceOwner.sorted = false;
}

/**
 * Shmem-exit callback for the same.
 * Warn about leaked resources if process exit code is zero (ie normal).
 */
export function ReleaseAuxProcessResourcesCallback(code: number, arg: Datum): void {
  const isCommit: boolean = code === 0;
  ReleaseAuxProcessResources(isCommit);
}

/**
 * Remember that a Local Lock is owned by a ResourceOwner
 *
 * This is different from the generic ResourceOwnerRemember in that the list of
 * locks is only a lossy cache.  It can hold up to MAX_RESOWNER_LOCKS entries,
 * and when it overflows, we stop tracking locks.  The point of only remembering
 * only up to MAX_RESOWNER_LOCKS entries is that if a lot of locks are held,
 * ResourceOwnerForgetLock doesn't need to scan through a large array to find
 * the entry.
 */
export function ResourceOwnerRememberLock(owner: ResourceOwnerData, locallock: LOCALLOCK): void {
  if (owner.nlocks > MAX_RESOWNER_LOCKS) {
    return; // we have already overflowed
  }
  if (owner.nlocks < MAX_RESOWNER_LOCKS) {
    owner.locks[owner.nlocks] = locallock;
  }
  // overflowed
  owner.nlocks = owner.nlocks + 1;
}

/** Forget that a Local Lock is owned by a ResourceOwner */
export function ResourceOwnerForgetLock(owner: ResourceOwnerData, locallock: LOCALLOCK): void {
  let i: number = 0;
  if (owner.nlocks > MAX_RESOWNER_LOCKS) {
    return; // we have overflowed
  }
  for (i = owner.nlocks - 1; i >= 0; i--) {
    if (locallock === owner.locks[i]) {
      owner.locks[i] = owner.locks[owner.nlocks - 1];
      owner.nlocks = owner.nlocks - 1;
      return;
    }
  }
  throw elog(21, $c, 1106, 'ResourceOwnerForgetLock')("lock reference %p is not owned by resource owner %s", locallock, owner.name);
}

export function ResourceOwnerRememberAioHandle(owner: ResourceOwnerData, ioh_node: dlist_node): void {
  dlist_push_tail(owner.aio_handles, ioh_node);
}

export function ResourceOwnerForgetAioHandle(owner: ResourceOwnerData, ioh_node: dlist_node): void {
  dlist_delete_from(owner.aio_handles, ioh_node);
}
