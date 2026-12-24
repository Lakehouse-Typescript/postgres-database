// evtcache.c
//   Special-purpose cache for event trigger data.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/cache/evtcache.c
import { relation_close, relation_open } from '../../access/common/relation.ts';
import { systable_beginscan_ordered, systable_endscan_ordered, systable_getnext_ordered } from '../../access/index/genam.ts';
import { index_close, index_open } from '../../access/index/indexam.ts';
import { bms_add_member } from '../../nodes/bitmapset.ts';
import { lappend, list_make1_impl } from '../../nodes/list.ts';
import { GetCommandTagEnum } from '../../tcop/cmdtag.ts';
import { deconstruct_array_builtin } from '../adt/arrayfuncs.ts';
import { text_to_cstring } from '../adt/varlena.ts';
import { CreateCacheMemoryContext } from './catcache.ts';
import { CacheRegisterSyscacheCallback } from './inval.ts';
import { pg_detoast_datum } from '../fmgr/fmgr.ts';
import { CacheMemoryContext, MemoryContextReset } from '../mmgr/mcxt.ts';
import { GETSTRUCT, heap_getattr } from '../../../include/access/htup_details.inline.ts';
import { ForwardScanDirection } from '../../../include/access/sdir.ts';
import { FormData_pg_event_trigger } from '../../../include/catalog/pg_event_trigger.ts';
import { Anum_pg_event_trigger_evttags, EventTriggerNameIndexId, EventTriggerRelationId } from '../../../include/catalog/pg_event_trigger_d.ts';
import { TEXTOID } from '../../../include/catalog/pg_type_d.ts';
import { EVENTTRIGGEROID } from '../../../include/catalog/syscache_ids.ts';
import { TRIGGER_DISABLED } from '../../../include/commands/trigger.ts';
import { T_List } from '../../../include/nodes/nodes.ts';
import { list_make_ptr_cell } from '../../../include/nodes/pg_list.inline.ts';
import { AccessShareLock } from '../../../include/storage/lockdefs.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { EVT_DDLCommandEnd, EVT_DDLCommandStart, EVT_Login, EVT_SQLDrop, EVT_TableRewrite, EventTriggerCacheItem } from '../../../include/utils/evtcache.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND } from '../../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, elemAt, samePtr, scalarBox, typed } from '../../../runtime/c.ts';
import { DatumGetPointer } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { hash_create, hash_search } from '../../../runtime/hash.ts';
import { strcmp } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { SysScanDescData } from '../../../include/access/relscan.ts';
import type { SysCacheIdentifier } from '../../../include/catalog/syscache_ids.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { EventTriggerEvent } from '../../../include/utils/evtcache.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const ETCS_NEEDS_REBUILD: number = 0;
export const ETCS_REBUILD_STARTED: number = 1;
export const ETCS_VALID: number = 2;

export type EventTriggerCacheStateType = number;

export class EventTriggerCacheEntry extends Struct {
  event: EventTriggerEvent = 0;
  triggerlist: List = null;
  $copy(s: any): void { this.event = s.event; this.triggerlist = s.triggerlist; }
  $clear(): void { this.event = 0; this.triggerlist = null; }
  static at(p: EventTriggerCacheEntry, i: number): EventTriggerCacheEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["event", 0, "e32", 0], ["triggerlist", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'evtcache.c';

export let EventTriggerCache: HTAB = null;
export function set_EventTriggerCache(v: HTAB): HTAB { return (EventTriggerCache = v); }

export let EventTriggerCacheContext: MemoryContextData = null;
export function set_EventTriggerCacheContext(v: MemoryContextData): MemoryContextData { return (EventTriggerCacheContext = v); }

export let EventTriggerCacheState: number = ETCS_NEEDS_REBUILD;
export function set_EventTriggerCacheState(v: number): number { return (EventTriggerCacheState = v); }

/**
 * Search the event cache by trigger event.
 *
 * Note that the caller had better copy any data it wants to keep around
 * across any operation that might touch a system catalog into some other
 * memory context, since a cache reset could blow the return value away.
 */
export function EventCacheLookup(event_in: EventTriggerEvent): List {
  const event = scalarBox("e32", event_in);
  let entry: EventTriggerCacheEntry = null;
  if (EventTriggerCacheState !== ETCS_VALID) {
    BuildEventTriggerCache();
  }
  entry = hash_search(EventTriggerCache, typed(event, "e32"), HASH_FIND, null);
  return entry !== null ? entry.triggerlist : null;
}

/** Rebuild the event trigger cache. */
export function BuildEventTriggerCache(): void {
  let cache: HTAB = null;
  let rel: RelationData = null;
  let irel: RelationData = null;
  let scan: SysScanDescData = null;
  if (EventTriggerCacheContext !== null) {
    // Free up any memory already allocated in EventTriggerCacheContext.
    // This can happen either because a previous rebuild failed, or
    // because an invalidation happened before the rebuild was complete.
    MemoryContextReset(EventTriggerCacheContext);
  } else {
    // This is our first time attempting to build the cache, so we need to
    // set up the memory context and register a syscache callback to
    // capture future invalidation events.
    if (CacheMemoryContext === null) {
      CreateCacheMemoryContext();
    }
    EventTriggerCacheContext = AllocSetContextCreateInternal(CacheMemoryContext, $("EventTriggerCache"), 0, 8192, 8388608);
    CacheRegisterSyscacheCallback(EVENTTRIGGEROID, InvalidateEventCacheCallback, 0);
  }
  // Prevent the memory context from being nuked while we're rebuilding.
  EventTriggerCacheState = ETCS_REBUILD_STARTED;
  const ctl = new HASHCTL();
  // Create new hash table.
  ctl.keysize = 4;
  ctl.entrysize = EventTriggerCacheEntry.$size, ctl.$entry = EventTriggerCacheEntry;
  ctl.hcxt = EventTriggerCacheContext;
  cache = hash_create($("EventTriggerCacheHash"), 32n, ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
  // Prepare to scan pg_event_trigger in name order.
  rel = relation_open(EventTriggerRelationId, AccessShareLock);
  irel = index_open(EventTriggerNameIndexId, AccessShareLock);
  scan = systable_beginscan_ordered(rel, irel, null, 0, null);
  // Build a cache item for each pg_event_trigger tuple, and append each one
  // to the appropriate cache entry.
  for (;;) {
    let tup: HeapTupleData = null;
    let form: FormData_pg_event_trigger = null;
    let evtevent: Ptr = null;
    const event = scalarBox("e32", 0);
    let item: EventTriggerCacheItem = null;
    let evttags: Datum = 0;
    const evttags_isnull = [false];
    let entry: EventTriggerCacheEntry = null;
    const found = [false];
    let oldcontext: MemoryContextData = null;
    // Get next tuple.
    tup = systable_getnext_ordered(scan, ForwardScanDirection);
    if (tup === null) {
      break;
    }
    // Skip trigger if disabled.
    form = FormData_pg_event_trigger.of(GETSTRUCT(tup));
    if (form.evtenabled === TRIGGER_DISABLED) {
      continue;
    }
    // Decode event name.
    evtevent = form.evtevent.data;
    if (strcmp(evtevent, $("ddl_command_start")) === 0) {
      event[0] = EVT_DDLCommandStart;
    } else if (strcmp(evtevent, $("ddl_command_end")) === 0) {
      event[0] = EVT_DDLCommandEnd;
    } else if (strcmp(evtevent, $("sql_drop")) === 0) {
      event[0] = EVT_SQLDrop;
    } else if (strcmp(evtevent, $("table_rewrite")) === 0) {
      event[0] = EVT_TableRewrite;
    } else if (strcmp(evtevent, $("login")) === 0) {
      event[0] = EVT_Login;
    } else {
      continue;
    }
    // Switch to correct memory context.
    oldcontext = MemoryContextSwitchTo(EventTriggerCacheContext);
    // Allocate new cache item.
    item = new EventTriggerCacheItem();
    item.fnoid = form.evtfoid;
    item.enabled = form.evtenabled;
    // Decode and sort tags array.
    evttags = heap_getattr(tup, Anum_pg_event_trigger_evttags, rel.rd_att, evttags_isnull);
    if (!evttags_isnull[0]) {
      item.tagset = DecodeTextArrayToBitmapset(evttags);
    }
    // Add to cache entry.
    entry = hash_search(cache, typed(event, "e32"), HASH_ENTER, found);
    if (found[0]) {
      entry.triggerlist = lappend(entry.triggerlist, item);
    } else {
      entry.triggerlist = list_make1_impl(T_List, list_make_ptr_cell(item));
    }
    // Restore previous memory context.
    MemoryContextSwitchTo(oldcontext);
  }
  // Done with pg_event_trigger scan.
  systable_endscan_ordered(scan);
  index_close(irel, AccessShareLock);
  relation_close(rel, AccessShareLock);
  // Install new cache.
  EventTriggerCache = cache;
  // If the cache has been invalidated since we entered this routine, we
  // still use and return the cache we just finished constructing, to avoid
  // infinite loops, but we leave the cache marked stale so that we'll
  // rebuild it again on next access.  Otherwise, we mark the cache valid.
  if (EventTriggerCacheState === ETCS_REBUILD_STARTED) {
    EventTriggerCacheState = ETCS_VALID;
  }
}

/**
 * Decode text[] to a Bitmapset of CommandTags.
 *
 * We could avoid a bit of overhead here if we were willing to duplicate some
 * of the logic from deconstruct_array, but it doesn't seem worth the code
 * complexity.
 */
export function DecodeTextArrayToBitmapset(array: Datum): Bitmapset {
  const arr: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(array)));
  const elems = [null] as Arr<Arr<Datum>>;
  let bms: Bitmapset = null;
  let i: number = 0;
  const nelems = [0];
  if (arr.ndim !== 1 || arr.dataoffset !== 0 || arr.elemtype !== TEXTOID) {
    throw elog(21, $c, 232, 'DecodeTextArrayToBitmapset')("expected 1-D text array");
  }
  deconstruct_array_builtin(arr, TEXTOID, elems, null, nelems);
  for (bms = null, i = 0; i < nelems[0]; ++i) {
    const str: Ptr = text_to_cstring(DatumGetPointer(elems[0][i]));
    bms = bms_add_member(bms, GetCommandTagEnum(str) | 0);
    pfree(str);
  }
  pfree(elems[0]);
  if (!samePtr(arr, ArrayType.of(DatumGetPointer(array)))) {
    pfree(arr);
  }
  return bms;
}

/**
 * Flush all cache entries when pg_event_trigger is updated.
 *
 * This should be rare enough that we don't need to be very granular about
 * it, so we just blow away everything, which also avoids the possibility of
 * memory leaks.
 */
export function InvalidateEventCacheCallback(arg: Datum, cacheid: SysCacheIdentifier, hashvalue: number): void {
  // If the cache isn't valid, then there might be a rebuild in progress, so
  // we can't immediately blow it away.  But it's advantageous to do this
  // when possible, so as to immediately free memory.
  if (EventTriggerCacheState === ETCS_VALID) {
    MemoryContextReset(EventTriggerCacheContext);
    EventTriggerCache = null;
  }
  // Mark cache for rebuild.
  EventTriggerCacheState = ETCS_NEEDS_REBUILD;
}
