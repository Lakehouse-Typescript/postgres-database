// inval.c
//   POSTGRES cache invalidation dispatcher code.
//
// This is subtle stuff, so pay attention:
//
// When a tuple is updated or deleted, our standard visibility rules
// consider that it is *still valid* so long as we are in the same command,
// ie, until the next CommandCounterIncrement() or transaction commit.
// (See access/heap/heapam_visibility.c, and note that system catalogs are
//  generally scanned under the most current snapshot available, rather than
//  the transaction snapshot.)  At the command boundary, the old tuple stops
// being valid and the new version, if any, becomes valid.  Therefore,
// we cannot simply flush a tuple from the system caches during heap_update()
// or heap_delete().  The tuple is still good at that point; what's more,
// even if we did flush it, it might be reloaded into the caches by a later
// request in the same command.  So the correct behavior is to keep a list
// of outdated (updated/deleted) tuples and then do the required cache
// flushes at the next command boundary.  We must also keep track of
// inserted tuples so that we can flush "negative" cache entries that match
// the new tuples; again, that mustn't happen until end of command.
//
// Once we have finished the command, we still need to remember inserted
// tuples (including new versions of updated tuples), so that we can flush
// them from the caches if we abort the transaction.  Similarly, we'd better
// be able to flush "negative" cache entries that may have been loaded in
// place of deleted tuples, so we still need the deleted ones too.
//
// If we successfully complete the transaction, we have to broadcast all
// these invalidation events to other backends (via the SI message queue)
// so that they can flush obsolete entries from their caches.  Note we have
// to record the transaction commit before sending SI messages, otherwise
// the other backends won't see our updated tuples as good.
//
// When a subtransaction aborts, we can process and discard any events
// it has queued.  When a subtransaction commits, we just add its events
// to the pending lists of the parent transaction.
//
// In short, we need to remember until xact end every insert or delete
// of a tuple that might be in the system caches.  Updates are treated as
// two events, delete + insert, for simplicity.  (If the update doesn't
// change the tuple hash value, catcache.c optimizes this into one event.)
//
// We do not need to register EVERY tuple operation in this way, just those
// on tuples in relations that have associated catcaches.  We do, however,
// have to register every operation on every tuple that *could* be in a
// catcache, whether or not it currently is in our cache.  Also, if the
// tuple is in a relation that has multiple catcaches, we need to register
// an invalidation message for each such catcache.  catcache.c's
// PrepareToInvalidateCacheTuple() routine provides the knowledge of which
// catcaches may need invalidation for a given tuple.
//
// Also, whenever we see an operation on a pg_class, pg_attribute, or
// pg_index tuple, we register a relcache flush operation for the relation
// described by that tuple (as specified in CacheInvalidateHeapTuple()).
// Likewise for pg_constraint tuples for foreign keys on relations.
//
// We keep the relcache flush requests in lists separate from the catcache
// tuple flush requests.  This allows us to issue all the pending catcache
// flushes before we issue relcache flushes, which saves us from loading
// a catcache tuple during relcache load only to flush it again right away.
// Also, we avoid queuing multiple relcache flush requests for the same
// relation, since a relcache flush is relatively expensive to do.
// (XXX is it worth testing likewise for duplicate catcache flush entries?
// Probably not.)
//
// Many subsystems own higher-level caches that depend on relcache and/or
// catcache, and they register callbacks here to invalidate their caches.
// While building a higher-level cache entry, a backend may receive a
// callback for the being-built entry or one of its dependencies.  This
// implies the new higher-level entry would be born stale, and it might
// remain stale for the life of the backend.  Many caches do not prevent
// that.  They rely on DDL for can't-miss catalog changes taking
// AccessExclusiveLock on suitable objects.  (For a change made with less
// locking, backends might never read the change.)  The relation cache,
// however, needs to reflect changes from CREATE INDEX CONCURRENTLY no later
// than the beginning of the next transaction.  Hence, when a relevant
// invalidation callback arrives during a build, relcache.c reattempts that
// build.  Caches with similar needs could do likewise.
//
// If a relcache flush is issued for a system relation that we preload
// from the relcache init file, we must also delete the init file so that
// it will be rebuilt during the next backend restart.  The actual work of
// manipulating the init file is in relcache.c, but we keep track of the
// need for it here.
//
// Currently, inval messages are sent without regard for the possibility
// that the object described by the catalog tuple might be a session-local
// object such as a temporary table.  This is because (1) this code has
// no practical way to tell the difference, and (2) it is not certain that
// other backends don't have catalog cache or even relcache entries for
// such tables, anyway; there is nothing that prevents that.  It might be
// worth trying to avoid sending such inval traffic in the future, if those
// problems can be overcome cheaply.
//
// When making a nontransactional change to a cacheable object, we must
// likewise send the invalidation immediately, before ending the change's
// critical section.  This includes inplace heap updates, relmap, and smgr.
//
// When effective_wal_level is 'logical', write invalidations into WAL at
// each command end to support the decoding of the in-progress transactions.
// See CommandEndInvalidationMessages.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/cache/inval.c
import { GetCurrentCommandId, GetCurrentTransactionNestLevel } from '../../access/transam/xact.ts';
import { wal_level } from '../../access/transam/xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterData } from '../../access/transam/xloginsert.ts';
import { IsCatalogRelation, IsSharedRelation, IsToastRelation } from '../../catalog/catalog.ts';
import { XLogLogicalInfo } from '../../replication/logical/logicalctl.ts';
import { ReceiveSharedInvalidMessages, SendSharedInvalidMessages } from '../../storage/ipc/sinval.ts';
import { smgrreleaserellocator } from '../../storage/smgr/smgr.ts';
import { CatalogCacheFlushCatalog, PrepareToInvalidateCacheTuple, ResetCatalogCachesExt } from './catcache.ts';
import { RelationCacheInitFilePostInvalidate, RelationCacheInitFilePreInvalidate, RelationCacheInvalidate, RelationCacheInvalidateEntry, RelationIdIsInInitFile } from './relcache.ts';
import { RelationMapInvalidate } from './relmapper.ts';
import { RelationInvalidatesSnapshotsOnly, ReleaseSysCache, SearchSysCache1, SysCacheInvalidate } from './syscache.ts';
import { DatabasePath, MyDatabaseId, set_DatabasePath } from '../init/globals.ts';
import { Mode } from '../init/miscinit.ts';
import { InjectionPointRun } from '../misc/injection_point.ts';
import { CurTransactionContext, TopTransactionContext } from '../mmgr/mcxt.ts';
import { InvalidateCatalogSnapshot } from '../time/snapmgr.ts';
import { GetDatabasePath } from '../../../common/relpath.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { RM_XACT_ID } from '../../../include/access/rmgr.ts';
import { MinSizeOfXactInvals, XLOG_XACT_INVALIDATIONS, xl_xact_invals } from '../../../include/access/xact.ts';
import { WAL_LEVEL_LOGICAL } from '../../../include/access/xlog.ts';
import { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import { AttributeRelationId } from '../../../include/catalog/pg_attribute_d.ts';
import { FormData_pg_class } from '../../../include/catalog/pg_class.ts';
import { RelationRelationId } from '../../../include/catalog/pg_class_d.ts';
import { FormData_pg_constraint } from '../../../include/catalog/pg_constraint.ts';
import { CONSTRAINT_FOREIGN, ConstraintRelationId } from '../../../include/catalog/pg_constraint_d.ts';
import { FormData_pg_index } from '../../../include/catalog/pg_index.ts';
import { IndexRelationId } from '../../../include/catalog/pg_index_d.ts';
import { RELOID, SysCacheSize } from '../../../include/catalog/syscache_ids.ts';
import { BootstrapProcessing } from '../../../include/miscadmin.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { RelFileLocatorBackend } from '../../../include/storage/relfilelocator.ts';
import { SHAREDINVALCATALOG_ID, SHAREDINVALRELCACHE_ID, SHAREDINVALRELMAP_ID, SHAREDINVALRELSYNC_ID, SHAREDINVALSMGR_ID, SHAREDINVALSNAPSHOT_ID, SharedInvalidationMessage } from '../../../include/storage/sinval.ts';
import { AssertCouldGetRelation } from '../../../include/utils/relcache.inline.ts';
import { $, Arr, Datum, Layout, Struct, allocArray, bare, elemAt, firstOf, memcpy, memset, numbers, reallocOf, setArr, setPlain, sizeof, toInt16, toInt8, zeroArr } from '../../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import { testing } from '../../../runtime/testing.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { SysCacheIdentifier } from '../../../include/catalog/syscache_ids.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { RelSyncCallbackFunction, RelcacheCallbackFunction, SyscacheCallbackFunction } from '../../../include/utils/inval.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export const CatCacheMsgs = 0;
export const RelCacheMsgs = 1;
export const MAX_SYSCACHE_CALLBACKS = 64;
export const MAX_RELCACHE_CALLBACKS = 10;
export const MAX_RELSYNC_CALLBACKS = 10;

/** Pointers to main arrays in TopTransactionContext */
export class InvalMessageArray extends Struct {
  /** palloc'd array (can be expanded) */
  msgs: SharedInvalidationMessage = null;
  /** current allocated size of array */
  maxmsgs: number = 0;
  $copy(s: any): void { this.msgs = s.msgs; this.maxmsgs = s.maxmsgs; }
  $clear(): void { this.msgs = null; this.maxmsgs = 0; }
  static at(p: InvalMessageArray, i: number): InvalMessageArray { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["msgs", 0, "ptr", 0], ["maxmsgs", 8, "i32", 0]];
}

/** Control information for one logical group of messages */
export class InvalidationMsgsGroup extends Struct {
  /** first index in relevant array */
  firstmsg: Arr<number> = new Int32Array(2);
  /** last+1 index */
  nextmsg: Arr<number> = new Int32Array(2);
  $copy(s: any): void { setArr(this.firstmsg, s.firstmsg, 2); setArr(this.nextmsg, s.nextmsg, 2); }
  $clear(): void { zeroArr(this.firstmsg, "i32", 2, null); zeroArr(this.nextmsg, "i32", 2, null); }
  static at(p: InvalidationMsgsGroup, i: number): InvalidationMsgsGroup { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["firstmsg", 0, "i32[]", 2], ["nextmsg", 8, "i32[]", 2]];
}

/** fields common to both transactional and inplace invalidation */
export class InvalidationInfo extends bare(InvalidationMsgsGroup) {
  RelcacheInitFileInval: boolean = false;
  constructor() { super(); this.firstmsg = new Int32Array(2); this.nextmsg = new Int32Array(2); }
  $copy(s: any): void { super.$copy(s); this.RelcacheInitFileInval = s.RelcacheInitFileInval; }
  $clear(): void { super.$clear(); this.RelcacheInitFileInval = false; }
  static at(p: InvalidationInfo, i: number): InvalidationInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 20;
  static $layout: Layout = [["RelcacheInitFileInval", 16, "bool", 0]];
}

/** subclass adding fields specific to transactional invalidation */
export class TransInvalidationInfo extends bare(InvalidationInfo) {
  PriorCmdInvalidMsgs: InvalidationMsgsGroup = new InvalidationMsgsGroup();
  parent: TransInvalidationInfo = null;
  my_level: number = 0;
  constructor() { super(); this.firstmsg = new Int32Array(2); this.nextmsg = new Int32Array(2); this.RelcacheInitFileInval = false; }
  $copy(s: any): void { super.$copy(s); this.PriorCmdInvalidMsgs.$set(s.PriorCmdInvalidMsgs); this.parent = s.parent; this.my_level = s.my_level; }
  $clear(): void { super.$clear(); this.PriorCmdInvalidMsgs.$zero(); this.parent = null; this.my_level = 0; }
  static at(p: TransInvalidationInfo, i: number): TransInvalidationInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["PriorCmdInvalidMsgs", 20, "obj", 0, () => InvalidationMsgsGroup], ["parent", 40, "ptr", 0], ["my_level", 48, "i32", 0]];
}

export class SYSCACHECALLBACK extends Struct {
  /** cache number */
  id: number = 0;
  /** next callback index+1 for same cache */
  link: number = 0;
  function: SyscacheCallbackFunction = null;
  arg: Datum = 0;
  $copy(s: any): void { this.id = s.id; this.link = s.link; this.function = s.function; this.arg = s.arg; }
  $clear(): void { this.id = 0; this.link = 0; this.function = null; this.arg = 0; }
  static at(p: SYSCACHECALLBACK, i: number): SYSCACHECALLBACK { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["id", 0, "i16", 0], ["link", 2, "i16", 0], ["function", 8, "ptr", 0], ["arg", 16, "datum", 0]];
}

export class RELCACHECALLBACK extends Struct {
  function: RelcacheCallbackFunction = null;
  arg: Datum = 0;
  $copy(s: any): void { this.function = s.function; this.arg = s.arg; }
  $clear(): void { this.function = null; this.arg = 0; }
  static at(p: RELCACHECALLBACK, i: number): RELCACHECALLBACK { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["function", 0, "ptr", 0], ["arg", 8, "datum", 0]];
}

export class RELSYNCCALLBACK extends Struct {
  function: RelSyncCallbackFunction = null;
  arg: Datum = 0;
  $copy(s: any): void { this.function = s.function; this.arg = s.arg; }
  $clear(): void { this.function = null; this.arg = 0; }
  static at(p: RELSYNCCALLBACK, i: number): RELSYNCCALLBACK { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["function", 0, "ptr", 0], ["arg", 8, "datum", 0]];
}

/** For error reports. */
const $c = 'inval.c';

// Pending requests are stored as ready-to-send SharedInvalidationMessages.
// We keep the messages themselves in arrays in TopTransactionContext (there
// are separate arrays for catcache and relcache messages).  For transactional
// messages, control information is kept in a chain of TransInvalidationInfo
// structs, also allocated in TopTransactionContext.  (We could keep a
// subtransaction's TransInvalidationInfo in its CurTransactionContext; but
// that's more wasteful not less so, since in very many scenarios it'd be the
// only allocation in the subtransaction's CurTransactionContext.)  For
// inplace update messages, control information appears in an
// InvalidationInfo, allocated in CurrentMemoryContext.
//
// We can store the message arrays densely, and yet avoid moving data around
// within an array, because within any one subtransaction we need only
// distinguish between messages emitted by prior commands and those emitted
// by the current command.  Once a command completes and we've done local
// processing on its messages, we can fold those into the prior-commands
// messages just by changing array indexes in the TransInvalidationInfo
// struct.  Similarly, we need distinguish messages of prior subtransactions
// from those of the current subtransaction only until the subtransaction
// completes, after which we adjust the array indexes in the parent's
// TransInvalidationInfo to include the subtransaction's messages.  Inplace
// invalidations don't need a concept of command or subtransaction boundaries,
// since we send them during the WAL insertion critical section.
//
// The ordering of the individual messages within a command's or
// subtransaction's output is not considered significant, although this
// implementation happens to preserve the order in which they were queued.
// (Previous versions of this code did not preserve it.)
//
// For notational convenience, control information is kept in two-element
// arrays, the first for catcache messages and the second for relcache
// messages.
// Pointers to main arrays in TopTransactionContext
// palloc'd array (can be expanded)
// current allocated size of array
export const InvalMessageArrays: InvalMessageArray[] = allocArray(InvalMessageArray, 2);

// Control information for one logical group of messages
// first index in relevant array
// last+1 index
// Macros to help preserve InvalidationMsgsGroup abstraction
// Transactional invalidation messages are divided into two groups:
// 1) events so far in current command, not yet reflected to caches.
// 2) events in previous commands of current transaction; these have
//    been reflected to local caches, and must be either broadcast to
//    other backends or rolled back from local cache when we commit
//    or abort the transaction.
// Actually, we need such groups for each level of nested transaction,
// so that we can discard events from an aborted subtransaction.  When
// a subtransaction commits, we append its events to the parent's groups.
//
// The relcache-file-invalidated flag can just be a simple boolean,
// since we only act on it at transaction commit; we don't care which
// command of the transaction set it.
// fields common to both transactional and inplace invalidation
// Events emitted by current command
// init file must be invalidated?
// subclass adding fields specific to transactional invalidation
// Base class
// Events emitted by previous commands of this (sub)transaction
// Back link to parent transaction's info
// Subtransaction nesting depth
export let transInvalInfo: TransInvalidationInfo = null;
export function set_transInvalInfo(v: TransInvalidationInfo): TransInvalidationInfo { return (transInvalInfo = v); }

export let inplaceInvalInfo: InvalidationInfo = null;
export function set_inplaceInvalInfo(v: InvalidationInfo): InvalidationInfo { return (inplaceInvalInfo = v); }

// GUC storage
export let debug_discard_caches: number = 0;
export function set_debug_discard_caches(v: number): number { return (debug_discard_caches = v); }

// Dynamically-registered callback functions.  Current implementation
// assumes there won't be enough of these to justify a dynamically resizable
// array; it'd be easy to improve that if needed.
//
// To avoid searching in CallSyscacheCallbacks, all callbacks for a given
// syscache are linked into a list pointed to by syscache_callback_links[id].
// The link values are syscache_callback_list[] index plus 1, or 0 for none.
// cache number
// next callback index+1 for same cache
export const syscache_callback_list: SYSCACHECALLBACK[] = allocArray(SYSCACHECALLBACK, 64);
export const syscache_callback_links: Arr<number> = numbers(Int16Array, 85);

export let syscache_callback_count: number = 0;
export function set_syscache_callback_count(v: number): number { return (syscache_callback_count = v); }

export const relcache_callback_list: RELCACHECALLBACK[] = allocArray(RELCACHECALLBACK, 10);

export let relcache_callback_count: number = 0;
export function set_relcache_callback_count(v: number): number { return (relcache_callback_count = v); }

export const relsync_callback_list: RELSYNCCALLBACK[] = allocArray(RELSYNCCALLBACK, 10);

export let relsync_callback_count: number = 0;
export function set_relsync_callback_count(v: number): number { return (relsync_callback_count = v); }

// Invalidation subgroup support functions

/**
 * AddInvalidationMessage
 *   Add an invalidation message to a (sub)group.
 *
 * The group must be the last active one, since we assume we can add to the
 * end of the relevant InvalMessageArray.
 *
 * subgroup must be CatCacheMsgs or RelCacheMsgs.
 */
export function AddInvalidationMessage(group_: InvalidationMsgsGroup, subgroup: number, msg: SharedInvalidationMessage): void {
  const ima: InvalMessageArray = InvalMessageArrays[subgroup];
  const nextindex: number = group_.nextmsg[subgroup];
  if (nextindex >= ima.maxmsgs) {
    if (ima.msgs === null) {
      // Create new storage array in TopTransactionContext
      const reqsize: number = 32; // arbitrary
      ima.msgs = SharedInvalidationMessage.allocIn(TopTransactionContext, reqsize * SharedInvalidationMessage.$size);
      ima.maxmsgs = reqsize;
    } else {
      // Enlarge storage array
      const reqsize: number = 2 * ima.maxmsgs;
      ima.msgs = reallocOf(ima.msgs, SharedInvalidationMessage, reqsize * SharedInvalidationMessage.$size);
      ima.maxmsgs = reqsize;
    }
  }
  // Okay, add message to current group
  setPlain(SharedInvalidationMessage.at(ima.msgs, nextindex), msg, 16);
  group_.nextmsg[subgroup]++;
}

/**
 * Append one subgroup of invalidation messages to another, resetting
 * the source subgroup to empty.
 */
export function AppendInvalidationMessageSubGroup(dest: InvalidationMsgsGroup, src: InvalidationMsgsGroup, subgroup: number): void {
  // Messages must be adjacent in main array
  // ... which makes this easy:
  dest.nextmsg[subgroup] = src.nextmsg[subgroup];
  // This is handy for some callers and irrelevant for others.  But we do it
  // always, reasoning that it's bad to leave different groups pointing at
  // the same fragment of the message array.
  src.firstmsg[subgroup] = src.nextmsg[subgroup] = dest.nextmsg[subgroup];
}

// Process a subgroup of invalidation messages.
//
// This is a macro that executes the given code fragment for each message in
// a message subgroup.  The fragment should refer to the message as *msg.

// Process a subgroup of invalidation messages as an array.
//
// As above, but the code fragment can handle an array of messages.
// The fragment should refer to the messages as msgs[], with n entries.

//       Invalidation group support functions
//
// These routines understand about the division of a logical invalidation
// group into separate physical arrays for catcache and relcache entries.

/** Add a catcache inval entry */
export function AddCatcacheInvalidationMessage(group_: InvalidationMsgsGroup, id: number, hashValue: number, dbId: Oid): void {
  const msg = SharedInvalidationMessage.alloc();
  msg.$m.setI8(msg.$o /* cc.id */, toInt8(id));
  msg.$m.setU32(msg.$o + 4 /* cc.dbId */, dbId);
  msg.$m.setU32(msg.$o + 8 /* cc.hashValue */, hashValue);
  // Define padding bytes in SharedInvalidationMessage structs to be
  // defined. Otherwise the sinvaladt.c ringbuffer, which is accessed by
  // multiple processes, will cause spurious valgrind warnings about
  // undefined memory being used. That's because valgrind remembers the
  // undefined bytes from the last local process's store, not realizing that
  // another process has written since, filling the previously uninitialized
  // bytes
  AddInvalidationMessage(group_, CatCacheMsgs, msg);
}

/** Add a whole-catalog inval entry */
export function AddCatalogInvalidationMessage(group_: InvalidationMsgsGroup, dbId: Oid, catId: Oid): void {
  const msg = SharedInvalidationMessage.alloc();
  msg.$m.setI8(msg.$o /* cat.id */, SHAREDINVALCATALOG_ID);
  msg.$m.setU32(msg.$o + 4 /* cat.dbId */, dbId);
  msg.$m.setU32(msg.$o + 8 /* cat.catId */, catId);
  // check AddCatcacheInvalidationMessage() for an explanation
  AddInvalidationMessage(group_, CatCacheMsgs, msg);
}

/** Add a relcache inval entry */
export function AddRelcacheInvalidationMessage(group_: InvalidationMsgsGroup, dbId: Oid, relId: Oid): void {
  // Don't add a duplicate item. We assume dbId need not be checked because
  // it will never change. InvalidOid for relId means all relations so we
  // don't need to add individual ones when it is present.
  {
    let _msgindex: number = group_.firstmsg[1];
    const _endmsg: number = group_.nextmsg[1];
    for (; _msgindex < _endmsg; _msgindex++) {
      const msg: SharedInvalidationMessage = SharedInvalidationMessage.at(InvalMessageArrays[1].msgs, _msgindex);
      if (msg.$m.getI8(msg.$o /* rc.id */) === -2 && (msg.$m.getU32(msg.$o + 8 /* rc.relId */) === relId || msg.$m.getU32(msg.$o + 8 /* rc.relId */) === 0)) {
        return;
      }
    }
  }
  const msg = SharedInvalidationMessage.alloc();
  // OK, add the item
  msg.$m.setI8(msg.$o /* rc.id */, SHAREDINVALRELCACHE_ID);
  msg.$m.setU32(msg.$o + 4 /* rc.dbId */, dbId);
  msg.$m.setU32(msg.$o + 8 /* rc.relId */, relId);
  // check AddCatcacheInvalidationMessage() for an explanation
  AddInvalidationMessage(group_, RelCacheMsgs, msg);
}

/**
 * Add a relsync inval entry
 *
 * We put these into the relcache subgroup for simplicity. This message is the
 * same as AddRelcacheInvalidationMessage() except that it is for
 * RelationSyncCache maintained by decoding plugin pgoutput.
 */
export function AddRelsyncInvalidationMessage(group_: InvalidationMsgsGroup, dbId: Oid, relId: Oid): void {
  // Don't add a duplicate item.
  {
    let _msgindex: number = group_.firstmsg[1];
    const _endmsg: number = group_.nextmsg[1];
    for (; _msgindex < _endmsg; _msgindex++) {
      const msg: SharedInvalidationMessage = SharedInvalidationMessage.at(InvalMessageArrays[1].msgs, _msgindex);
      if (msg.$m.getI8(msg.$o /* rs.id */) === -6 && (msg.$m.getU32(msg.$o + 8 /* rs.relid */) === relId || msg.$m.getU32(msg.$o + 8 /* rs.relid */) === 0)) {
        return;
      }
    }
  }
  const msg = SharedInvalidationMessage.alloc();
  // OK, add the item
  msg.$m.setI8(msg.$o /* rs.id */, SHAREDINVALRELSYNC_ID);
  msg.$m.setU32(msg.$o + 4 /* rs.dbId */, dbId);
  msg.$m.setU32(msg.$o + 8 /* rs.relid */, relId);
  // check AddCatcacheInvalidationMessage() for an explanation
  AddInvalidationMessage(group_, RelCacheMsgs, msg);
}

/**
 * Add a snapshot inval entry
 *
 * We put these into the relcache subgroup for simplicity.
 */
export function AddSnapshotInvalidationMessage(group_: InvalidationMsgsGroup, dbId: Oid, relId: Oid): void {
  // Don't add a duplicate item
  // We assume dbId need not be checked because it will never change
  {
    let _msgindex: number = group_.firstmsg[1];
    const _endmsg: number = group_.nextmsg[1];
    for (; _msgindex < _endmsg; _msgindex++) {
      const msg: SharedInvalidationMessage = SharedInvalidationMessage.at(InvalMessageArrays[1].msgs, _msgindex);
      if (msg.$m.getI8(msg.$o /* sn.id */) === -5 && msg.$m.getU32(msg.$o + 8 /* sn.relId */) === relId) {
        return;
      }
    }
  }
  const msg = SharedInvalidationMessage.alloc();
  // OK, add the item
  msg.$m.setI8(msg.$o /* sn.id */, SHAREDINVALSNAPSHOT_ID);
  msg.$m.setU32(msg.$o + 4 /* sn.dbId */, dbId);
  msg.$m.setU32(msg.$o + 8 /* sn.relId */, relId);
  // check AddCatcacheInvalidationMessage() for an explanation
  AddInvalidationMessage(group_, RelCacheMsgs, msg);
}

/**
 * Append one group of invalidation messages to another, resetting
 * the source group to empty.
 */
export function AppendInvalidationMessages(dest: InvalidationMsgsGroup, src: InvalidationMsgsGroup): void {
  AppendInvalidationMessageSubGroup(dest, src, CatCacheMsgs);
  AppendInvalidationMessageSubGroup(dest, src, RelCacheMsgs);
}

/**
 * Execute the given function for all the messages in an invalidation group.
 * The group is not altered.
 *
 * catcache entries are processed first, for reasons mentioned above.
 */
export function ProcessInvalidationMessages(group_: InvalidationMsgsGroup, func: (a0: SharedInvalidationMessage) => void): void {
  {
    let _msgindex: number = group_.firstmsg[0];
    const _endmsg: number = group_.nextmsg[0];
    for (; _msgindex < _endmsg; _msgindex++) {
      const msg: SharedInvalidationMessage = SharedInvalidationMessage.at(InvalMessageArrays[0].msgs, _msgindex);
      func(msg);
    }
  }
  {
    let _msgindex: number = group_.firstmsg[1];
    const _endmsg: number = group_.nextmsg[1];
    for (; _msgindex < _endmsg; _msgindex++) {
      const msg: SharedInvalidationMessage = SharedInvalidationMessage.at(InvalMessageArrays[1].msgs, _msgindex);
      func(msg);
    }
  }
}

/**
 * As above, but the function is able to process an array of messages
 * rather than just one at a time.
 */
export function ProcessInvalidationMessagesMulti(group_: InvalidationMsgsGroup, func: (a0: SharedInvalidationMessage, a1: number) => void): void {
  {
    const n: number = group_.nextmsg[0] - group_.firstmsg[0];
    if (n > 0) {
      const msgs: SharedInvalidationMessage = SharedInvalidationMessage.at(InvalMessageArrays[0].msgs, group_.firstmsg[0]);
      func(msgs, n);
    }
  }
  {
    const n: number = group_.nextmsg[1] - group_.firstmsg[1];
    if (n > 0) {
      const msgs: SharedInvalidationMessage = SharedInvalidationMessage.at(InvalMessageArrays[1].msgs, group_.firstmsg[1]);
      func(msgs, n);
    }
  }
}

// private support functions

/**
 * RegisterCatcacheInvalidation
 *
 * Register an invalidation event for a catcache tuple entry.
 */
export function RegisterCatcacheInvalidation(cacheId: number, hashValue: number, dbId: Oid, context: any): void {
  const info: InvalidationInfo = context;
  AddCatcacheInvalidationMessage(info, cacheId, hashValue, dbId);
}

/**
 * RegisterCatalogInvalidation
 *
 * Register an invalidation event for all catcache entries from a catalog.
 */
export function RegisterCatalogInvalidation(info: InvalidationInfo, dbId: Oid, catId: Oid): void {
  AddCatalogInvalidationMessage(info, dbId, catId);
}

/**
 * RegisterRelcacheInvalidation
 *
 * As above, but register a relcache invalidation event.
 */
export function RegisterRelcacheInvalidation(info: InvalidationInfo, dbId: Oid, relId: Oid): void {
  AddRelcacheInvalidationMessage(info, dbId, relId);
  // Most of the time, relcache invalidation is associated with system
  // catalog updates, but there are a few cases where it isn't.  Quick hack
  // to ensure that the next CommandCounterIncrement() will think that we
  // need to do CommandEndInvalidationMessages().
  GetCurrentCommandId(true);
  // If the relation being invalidated is one of those cached in a relcache
  // init file, mark that we need to zap that file at commit. For simplicity
  // invalidations for a specific database always invalidate the shared file
  // as well.  Also zap when we are invalidating whole relcache.
  if (relId === InvalidOid || RelationIdIsInInitFile(relId)) {
    info.RelcacheInitFileInval = true;
  }
}

/**
 * RegisterRelsyncInvalidation
 *
 * As above, but register a relsynccache invalidation event.
 */
export function RegisterRelsyncInvalidation(info: InvalidationInfo, dbId: Oid, relId: Oid): void {
  AddRelsyncInvalidationMessage(info, dbId, relId);
}

/**
 * RegisterSnapshotInvalidation
 *
 * Register an invalidation event for MVCC scans against a given catalog.
 * Only needed for catalogs that don't have catcaches.
 */
export function RegisterSnapshotInvalidation(info: InvalidationInfo, dbId: Oid, relId: Oid): void {
  AddSnapshotInvalidationMessage(info, dbId, relId);
}

/**
 * PrepareInvalidationState
 *   Initialize inval data for the current (sub)transaction.
 */
export function PrepareInvalidationState(): InvalidationInfo {
  let myInfo: TransInvalidationInfo = null;
  // PrepareToInvalidateCacheTuple() needs relcache
  AssertCouldGetRelation();
  // Can't queue transactional message while collecting inplace messages.
  if (transInvalInfo !== null && transInvalInfo.my_level === GetCurrentTransactionNestLevel()) {
    return transInvalInfo;
  }
  myInfo = new TransInvalidationInfo();
  myInfo.parent = transInvalInfo;
  myInfo.my_level = GetCurrentTransactionNestLevel();
  // Now, do we have a previous stack entry?
  if (transInvalInfo !== null) {
    // Yes; this one should be for a deeper nesting level.
    // The parent (sub)transaction must not have any current (i.e.,
    // not-yet-locally-processed) messages.  If it did, we'd have a
    // semantic problem: the new subtransaction presumably ought not be
    // able to see those events yet, but since the CommandCounter is
    // linear, that can't work once the subtransaction advances the
    // counter.  This is a convenient place to check for that, as well as
    // being important to keep management of the message arrays simple.
    if (transInvalInfo.nextmsg[0] - transInvalInfo.firstmsg[0] + (transInvalInfo.nextmsg[1] - transInvalInfo.firstmsg[1]) !== 0) {
      throw elog(21, $c, 717, 'PrepareInvalidationState')("cannot start a subtransaction when there are unprocessed inval messages");
    }
    // MemoryContextAllocZero set firstmsg = nextmsg = 0 in each group,
    // which is fine for the first (sub)transaction, but otherwise we need
    // to update them to follow whatever is already in the arrays.
    myInfo.PriorCmdInvalidMsgs.firstmsg[0] = myInfo.PriorCmdInvalidMsgs.nextmsg[0] = transInvalInfo.nextmsg[0];
    myInfo.PriorCmdInvalidMsgs.firstmsg[1] = myInfo.PriorCmdInvalidMsgs.nextmsg[1] = transInvalInfo.nextmsg[1];
    myInfo.firstmsg[0] = myInfo.nextmsg[0] = myInfo.PriorCmdInvalidMsgs.nextmsg[0];
    myInfo.firstmsg[1] = myInfo.nextmsg[1] = myInfo.PriorCmdInvalidMsgs.nextmsg[1];
  } else {
    // Here, we need only clear any array pointers left over from a prior
    // transaction.
    InvalMessageArrays[CatCacheMsgs].msgs = null;
    InvalMessageArrays[CatCacheMsgs].maxmsgs = 0;
    InvalMessageArrays[RelCacheMsgs].msgs = null;
    InvalMessageArrays[RelCacheMsgs].maxmsgs = 0;
  }
  transInvalInfo = myInfo;
  return myInfo;
}

/**
 * PrepareInplaceInvalidationState
 *   Initialize inval data for an inplace update.
 *
 * See previous function for more background.
 */
export function PrepareInplaceInvalidationState(): InvalidationInfo {
  let myInfo: InvalidationInfo = null;
  AssertCouldGetRelation();
  // limit of one inplace update under assembly
  // gone after WAL insertion CritSection ends, so use current context
  myInfo = new InvalidationInfo();
  // Stash our messages past end of the transactional messages, if any.
  if (transInvalInfo !== null) {
    myInfo.firstmsg[0] = myInfo.nextmsg[0] = transInvalInfo.nextmsg[0];
    myInfo.firstmsg[1] = myInfo.nextmsg[1] = transInvalInfo.nextmsg[1];
  } else {
    InvalMessageArrays[CatCacheMsgs].msgs = null;
    InvalMessageArrays[CatCacheMsgs].maxmsgs = 0;
    InvalMessageArrays[RelCacheMsgs].msgs = null;
    InvalMessageArrays[RelCacheMsgs].maxmsgs = 0;
  }
  inplaceInvalInfo = myInfo;
  return myInfo;
}

/** public functions */
export function InvalidateSystemCachesExtended(debug_discard: boolean): void {
  let i: number = 0;
  InvalidateCatalogSnapshot();
  ResetCatalogCachesExt(debug_discard);
  RelationCacheInvalidate(debug_discard); // gets smgr and relmap too
  for (i = 0; i < syscache_callback_count; i++) {
    const ccitem: SYSCACHECALLBACK = SYSCACHECALLBACK.at(firstOf(syscache_callback_list), i);
    ccitem.function(ccitem.arg, ccitem.id >>> 0, 0);
  }
  for (i = 0; i < relcache_callback_count; i++) {
    const ccitem: RELCACHECALLBACK = RELCACHECALLBACK.at(firstOf(relcache_callback_list), i);
    ccitem.function(ccitem.arg, InvalidOid);
  }
  for (i = 0; i < relsync_callback_count; i++) {
    const ccitem: RELSYNCCALLBACK = RELSYNCCALLBACK.at(firstOf(relsync_callback_list), i);
    ccitem.function(ccitem.arg, InvalidOid);
  }
}

/**
 * LocalExecuteInvalidationMessage
 *
 * Process a single invalidation message (which could be of any type).
 * Only the local caches are flushed; this does not transmit the message
 * to other backends.
 */
export function LocalExecuteInvalidationMessage(msg: SharedInvalidationMessage): void {
  if (msg.id >= 0) {
    if (msg.$m.getU32(msg.$o + 4 /* cc.dbId */) === MyDatabaseId || msg.$m.getU32(msg.$o + 4 /* cc.dbId */) === InvalidOid) {
      InvalidateCatalogSnapshot();
      SysCacheInvalidate(msg.$m.getI8(msg.$o /* cc.id */) >>> 0, msg.$m.getU32(msg.$o + 8 /* cc.hashValue */));
      CallSyscacheCallbacks(msg.$m.getI8(msg.$o /* cc.id */) >>> 0, msg.$m.getU32(msg.$o + 8 /* cc.hashValue */));
    }
  } else if (msg.id === SHAREDINVALCATALOG_ID) {
    if (msg.$m.getU32(msg.$o + 4 /* cat.dbId */) === MyDatabaseId || msg.$m.getU32(msg.$o + 4 /* cat.dbId */) === InvalidOid) {
      InvalidateCatalogSnapshot();
      CatalogCacheFlushCatalog(msg.$m.getU32(msg.$o + 8 /* cat.catId */));
      // CatalogCacheFlushCatalog calls CallSyscacheCallbacks as needed
    }
  } else if (msg.id === SHAREDINVALRELCACHE_ID) {
    if (msg.$m.getU32(msg.$o + 4 /* rc.dbId */) === MyDatabaseId || msg.$m.getU32(msg.$o + 4 /* rc.dbId */) === InvalidOid) {
      let i: number = 0;
      if (msg.$m.getU32(msg.$o + 8 /* rc.relId */) === InvalidOid) {
        RelationCacheInvalidate(false);
      } else {
        RelationCacheInvalidateEntry(msg.$m.getU32(msg.$o + 8 /* rc.relId */));
      }
      for (i = 0; i < relcache_callback_count; i++) {
        const ccitem: RELCACHECALLBACK = RELCACHECALLBACK.at(firstOf(relcache_callback_list), i);
        ccitem.function(ccitem.arg, msg.$m.getU32(msg.$o + 8 /* rc.relId */));
      }
    }
  } else if (msg.id === SHAREDINVALSMGR_ID) {
    // We could have smgr entries for relations of other databases, so no
    // short-circuit test is possible here.
    const rlocator = RelFileLocatorBackend.alloc();
    setPlain(rlocator, msg.sm.rlocator, 12);
    rlocator.backend = msg.$m.getI8(msg.$o + 1 /* sm.backend_hi */) << 16 | msg.$m.getU16(msg.$o + 2 /* sm.backend_lo */);
    smgrreleaserellocator(setPlain(RelFileLocatorBackend.alloc(), rlocator, 16));
  } else if (msg.id === SHAREDINVALRELMAP_ID) {
    // We only care about our own database and shared catalogs
    if (msg.$m.getU32(msg.$o + 4 /* rm.dbId */) === InvalidOid) {
      RelationMapInvalidate(true);
    } else if (msg.$m.getU32(msg.$o + 4 /* rm.dbId */) === MyDatabaseId) {
      RelationMapInvalidate(false);
    }
  } else if (msg.id === SHAREDINVALSNAPSHOT_ID) {
    // We only care about our own database and shared catalogs
    if (msg.$m.getU32(msg.$o + 4 /* sn.dbId */) === InvalidOid) {
      InvalidateCatalogSnapshot();
    } else if (msg.$m.getU32(msg.$o + 4 /* sn.dbId */) === MyDatabaseId) {
      InvalidateCatalogSnapshot();
    }
  } else if (msg.id === SHAREDINVALRELSYNC_ID) {
    // We only care about our own database
    if (msg.$m.getU32(msg.$o + 4 /* rs.dbId */) === MyDatabaseId) {
      CallRelSyncCallbacks(msg.$m.getU32(msg.$o + 8 /* rs.relid */));
    }
  } else {
    throw elog(22, $c, 901, 'LocalExecuteInvalidationMessage')("unrecognized SI message ID: %d", msg.id);
  }
}

/**
 *   InvalidateSystemCaches
 *
 *   This blows away all tuples in the system catalog caches and
 *   all the cached relation descriptors and smgr cache entries.
 *   Relation descriptors that have positive refcounts are then rebuilt.
 *
 *   We call this when we see a shared-inval-queue overflow signal,
 *   since that tells us we've lost some shared-inval messages and hence
 *   don't know what needs to be invalidated.
 */
export function InvalidateSystemCaches(): void {
  InvalidateSystemCachesExtended(false);
}

/**
 * AcceptInvalidationMessages
 *   Read and process invalidation messages from the shared invalidation
 *   message queue.
 *
 * Note:
 *   This should be called as the first step in processing a transaction.
 */
export function AcceptInvalidationMessages(): void {
  ReceiveSharedInvalidMessages(LocalExecuteInvalidationMessage, InvalidateSystemCaches);
  // Test code to force cache flushes anytime a flush could happen.
  //
  // This helps detect intermittent faults caused by code that reads a cache
  // entry and then performs an action that could invalidate the entry, but
  // rarely actually does so.  This can spot issues that would otherwise
  // only arise with badly timed concurrent DDL, for example.
  //
  // The default debug_discard_caches = 0 does no forced cache flushes.
  //
  // If used with CLOBBER_FREED_MEMORY,
  // debug_discard_caches = 1 (formerly known as CLOBBER_CACHE_ALWAYS)
  // provides a fairly thorough test that the system contains no cache-flush
  // hazards.  However, it also makes the system unbelievably slow --- the
  // regression tests take about 100 times longer than normal.
  //
  // If you're a glutton for punishment, try
  // debug_discard_caches = 3 (formerly known as CLOBBER_CACHE_RECURSIVELY).
  // This slows things by at least a factor of 10000, so I wouldn't suggest
  // trying to run the entire regression tests that way.  It's useful to try
  // a few simple tests, to make sure that cache reload isn't subject to
  // internal cache-flush hazards, but after you've done a few thousand
  // recursive reloads it's unlikely you'll learn more.
}

/**
 * PostPrepare_Inval
 *   Clean up after successful PREPARE.
 *
 * Here, we want to act as though the transaction aborted, so that we will
 * undo any syscache changes it made, thereby bringing us into sync with the
 * outside world, which doesn't believe the transaction committed yet.
 *
 * If the prepared transaction is later aborted, there is nothing more to
 * do; if it commits, we will receive the consequent inval messages just
 * like everyone else.
 */
export function PostPrepare_Inval(): void {
  AtEOXact_Inval(false);
}

/**
 * xactGetCommittedInvalidationMessages() is called by
 * RecordTransactionCommit() to collect invalidation messages to add to the
 * commit record. This applies only to commit message types, never to
 * abort records. Must always run before AtEOXact_Inval(), since that
 * removes the data we need to see.
 *
 * Remember that this runs before we have officially committed, so we
 * must not do anything here to change what might occur *if* we should
 * fail between here and the actual commit.
 *
 * see also xact_redo_commit() and xact_desc_commit()
 */
export function xactGetCommittedInvalidationMessages(msgs: Arr<SharedInvalidationMessage>, RelcacheInitFileInval: Arr<boolean>): number {
  let msgarray: SharedInvalidationMessage = null;
  let nummsgs: number = 0;
  let nmsgs: number = 0;
  // Quick exit if we haven't done anything with invalidation messages.
  if (transInvalInfo === null) {
    RelcacheInitFileInval[0] = false;
    msgs[0] = null;
    return 0;
  }
  // Must be at top of stack
  // Relcache init file invalidation requires processing both before and
  // after we send the SI messages.  However, we need not do anything unless
  // we committed.
  RelcacheInitFileInval[0] = transInvalInfo.RelcacheInitFileInval;
  // Collect all the pending messages into a single contiguous array of
  // invalidation messages, to simplify what needs to happen while building
  // the commit WAL message.  Maintain the order that they would be
  // processed in by AtEOXact_Inval(), to ensure emulated behaviour in redo
  // is as similar as possible to original.  We want the same bugs, if any,
  // not new ones.
  nummsgs = transInvalInfo.PriorCmdInvalidMsgs.nextmsg[0] - transInvalInfo.PriorCmdInvalidMsgs.firstmsg[0] + (transInvalInfo.PriorCmdInvalidMsgs.nextmsg[1] - transInvalInfo.PriorCmdInvalidMsgs.firstmsg[1]) + (transInvalInfo.nextmsg[0] - transInvalInfo.firstmsg[0] + (transInvalInfo.nextmsg[1] - transInvalInfo.firstmsg[1]));
  msgs[0] = msgarray = SharedInvalidationMessage.allocIn(CurTransactionContext, nummsgs * SharedInvalidationMessage.$size);
  nmsgs = 0;
  {
    const n: number = transInvalInfo.PriorCmdInvalidMsgs.nextmsg[0] - transInvalInfo.PriorCmdInvalidMsgs.firstmsg[0];
    if (n > 0) {
      const msgs: SharedInvalidationMessage = SharedInvalidationMessage.at(InvalMessageArrays[0].msgs, transInvalInfo.PriorCmdInvalidMsgs.firstmsg[0]);
      memcpy(SharedInvalidationMessage.at(msgarray, nmsgs), msgs, n * SharedInvalidationMessage.$size), nmsgs += n;
    }
  }
  {
    const n: number = transInvalInfo.nextmsg[0] - transInvalInfo.firstmsg[0];
    if (n > 0) {
      const msgs: SharedInvalidationMessage = SharedInvalidationMessage.at(InvalMessageArrays[0].msgs, transInvalInfo.firstmsg[0]);
      memcpy(SharedInvalidationMessage.at(msgarray, nmsgs), msgs, n * SharedInvalidationMessage.$size), nmsgs += n;
    }
  }
  {
    const n: number = transInvalInfo.PriorCmdInvalidMsgs.nextmsg[1] - transInvalInfo.PriorCmdInvalidMsgs.firstmsg[1];
    if (n > 0) {
      const msgs: SharedInvalidationMessage = SharedInvalidationMessage.at(InvalMessageArrays[1].msgs, transInvalInfo.PriorCmdInvalidMsgs.firstmsg[1]);
      memcpy(SharedInvalidationMessage.at(msgarray, nmsgs), msgs, n * SharedInvalidationMessage.$size), nmsgs += n;
    }
  }
  {
    const n: number = transInvalInfo.nextmsg[1] - transInvalInfo.firstmsg[1];
    if (n > 0) {
      const msgs: SharedInvalidationMessage = SharedInvalidationMessage.at(InvalMessageArrays[1].msgs, transInvalInfo.firstmsg[1]);
      memcpy(SharedInvalidationMessage.at(msgarray, nmsgs), msgs, n * SharedInvalidationMessage.$size), nmsgs += n;
    }
  }
  return nmsgs;
}

/**
 * inplaceGetInvalidationMessages() is called by the inplace update to collect
 * invalidation messages to add to its WAL record.  Like the previous
 * function, we might still fail.
 */
export function inplaceGetInvalidationMessages(msgs: Arr<SharedInvalidationMessage>, RelcacheInitFileInval: Arr<boolean>): number {
  let msgarray: SharedInvalidationMessage = null;
  let nummsgs: number = 0;
  let nmsgs: number = 0;
  // Quick exit if we haven't done anything with invalidation messages.
  if (inplaceInvalInfo === null) {
    RelcacheInitFileInval[0] = false;
    msgs[0] = null;
    return 0;
  }
  RelcacheInitFileInval[0] = inplaceInvalInfo.RelcacheInitFileInval;
  nummsgs = inplaceInvalInfo.nextmsg[0] - inplaceInvalInfo.firstmsg[0] + (inplaceInvalInfo.nextmsg[1] - inplaceInvalInfo.firstmsg[1]);
  msgs[0] = msgarray = SharedInvalidationMessage.palloc(nummsgs * SharedInvalidationMessage.$size);
  nmsgs = 0;
  {
    const n: number = inplaceInvalInfo.nextmsg[0] - inplaceInvalInfo.firstmsg[0];
    if (n > 0) {
      const msgs: SharedInvalidationMessage = SharedInvalidationMessage.at(InvalMessageArrays[0].msgs, inplaceInvalInfo.firstmsg[0]);
      memcpy(SharedInvalidationMessage.at(msgarray, nmsgs), msgs, n * SharedInvalidationMessage.$size), nmsgs += n;
    }
  }
  {
    const n: number = inplaceInvalInfo.nextmsg[1] - inplaceInvalInfo.firstmsg[1];
    if (n > 0) {
      const msgs: SharedInvalidationMessage = SharedInvalidationMessage.at(InvalMessageArrays[1].msgs, inplaceInvalInfo.firstmsg[1]);
      memcpy(SharedInvalidationMessage.at(msgarray, nmsgs), msgs, n * SharedInvalidationMessage.$size), nmsgs += n;
    }
  }
  return nmsgs;
}

/**
 * ProcessCommittedInvalidationMessages is executed by xact_redo_commit() or
 * standby_redo() to process invalidation messages. Currently that happens
 * only at end-of-xact.
 *
 * Relcache init file invalidation requires processing both
 * before and after we send the SI messages. See AtEOXact_Inval()
 */
export function ProcessCommittedInvalidationMessages(msgs: SharedInvalidationMessage, nmsgs: number, RelcacheInitFileInval: boolean, dbid: Oid, tsid: Oid): void {
  if (nmsgs <= 0) {
    return;
  }
  elog(11, $c, 1142, 'ProcessCommittedInvalidationMessages')?.("replaying commit with %d messages%s", nmsgs, RelcacheInitFileInval ? $(" and relcache file invalidation") : $(""));
  if (RelcacheInitFileInval) {
    elog(11, $c, 1147, 'ProcessCommittedInvalidationMessages')?.("removing relcache init files for database %u", dbid);
    // RelationCacheInitFilePreInvalidate, when the invalidation message
    // is for a specific database, requires DatabasePath to be set, but we
    // should not use SetDatabasePath during recovery, since it is
    // intended to be used only once by normal backends.  Hence, a quick
    // hack: set DatabasePath directly then unset after use.
    if (dbid !== 0) {
      set_DatabasePath(GetDatabasePath(dbid, tsid));
    }
    RelationCacheInitFilePreInvalidate();
    if (dbid !== 0) {
      pfree(DatabasePath);
      set_DatabasePath(null);
    }
  }
  SendSharedInvalidMessages(msgs, nmsgs);
  if (RelcacheInitFileInval) {
    RelationCacheInitFilePostInvalidate();
  }
}

/**
 * AtEOXact_Inval
 *   Process queued-up invalidation messages at end of main transaction.
 *
 * If isCommit, we must send out the messages in our PriorCmdInvalidMsgs list
 * to the shared invalidation message queue.  Note that these will be read
 * not only by other backends, but also by our own backend at the next
 * transaction start (via AcceptInvalidationMessages).  This means that
 * we can skip immediate local processing of anything that's still in
 * CurrentCmdInvalidMsgs, and just send that list out too.
 *
 * If not isCommit, we are aborting, and must locally process the messages
 * in PriorCmdInvalidMsgs.  No messages need be sent to other backends,
 * since they'll not have seen our changed tuples anyway.  We can forget
 * about CurrentCmdInvalidMsgs too, since those changes haven't touched
 * the caches yet.
 *
 * In any case, reset our state to empty.  We need not physically
 * free memory here, since TopTransactionContext is about to be emptied
 * anyway.
 */
export function AtEOXact_Inval(isCommit: boolean): void {
  inplaceInvalInfo = null;
  // Quick exit if no transactional messages
  if (transInvalInfo === null) {
    return;
  }
  // Must be at top of stack
  if (testing) {
    InjectionPointRun($("transaction-end-process-inval"), null);
  }
  if (isCommit) {
    // Relcache init file invalidation requires processing both before and
    // after we send the SI messages.  However, we need not do anything
    // unless we committed.
    if (transInvalInfo.RelcacheInitFileInval) {
      RelationCacheInitFilePreInvalidate();
    }
    AppendInvalidationMessages(transInvalInfo.PriorCmdInvalidMsgs, transInvalInfo);
    ProcessInvalidationMessagesMulti(transInvalInfo.PriorCmdInvalidMsgs, SendSharedInvalidMessages);
    if (transInvalInfo.RelcacheInitFileInval) {
      RelationCacheInitFilePostInvalidate();
    }
  } else {
    ProcessInvalidationMessages(transInvalInfo.PriorCmdInvalidMsgs, LocalExecuteInvalidationMessage);
  }
  // Need not free anything explicitly
  transInvalInfo = null;
}

/**
 * PreInplace_Inval
 *   Process queued-up invalidation before inplace update critical section.
 *
 * Tasks belong here if they are safe even if the inplace update does not
 * complete.  Currently, this just unlinks a cache file, which can fail.  The
 * sum of this and AtInplace_Inval() mirrors AtEOXact_Inval(isCommit=true).
 */
export function PreInplace_Inval(): void {
  if (inplaceInvalInfo !== null && inplaceInvalInfo.RelcacheInitFileInval) {
    RelationCacheInitFilePreInvalidate();
  }
}

/**
 * AtInplace_Inval
 *   Process queued-up invalidations after inplace update buffer mutation.
 */
export function AtInplace_Inval(): void {
  if (inplaceInvalInfo === null) {
    return;
  }
  ProcessInvalidationMessagesMulti(inplaceInvalInfo, SendSharedInvalidMessages);
  if (inplaceInvalInfo.RelcacheInitFileInval) {
    RelationCacheInitFilePostInvalidate();
  }
  inplaceInvalInfo = null;
}

/**
 * ForgetInplace_Inval
 *   Alternative to PreInplace_Inval()+AtInplace_Inval(): discard queued-up
 *   invalidations.  This lets inplace update enumerate invalidations
 *   optimistically, before locking the buffer.
 */
export function ForgetInplace_Inval(): void {
  inplaceInvalInfo = null;
}

/**
 * AtEOSubXact_Inval
 *   Process queued-up invalidation messages at end of subtransaction.
 *
 * If isCommit, process CurrentCmdInvalidMsgs if any (there probably aren't),
 * and then attach both CurrentCmdInvalidMsgs and PriorCmdInvalidMsgs to the
 * parent's PriorCmdInvalidMsgs list.
 *
 * If not isCommit, we are aborting, and must locally process the messages
 * in PriorCmdInvalidMsgs.  No messages need be sent to other backends.
 * We can forget about CurrentCmdInvalidMsgs too, since those changes haven't
 * touched the caches yet.
 *
 * In any case, pop the transaction stack.  We need not physically free memory
 * here, since CurTransactionContext is about to be emptied anyway
 * (if aborting).  Beware of the possibility of aborting the same nesting
 * level twice, though.
 */
export function AtEOSubXact_Inval(isCommit: boolean): void {
  let my_level: number = 0;
  let myInfo: TransInvalidationInfo = null;
  // Successful inplace update must clear this, but we clear it on abort.
  // Inplace updates allocate this in CurrentMemoryContext, which has
  // lifespan <= subtransaction lifespan.  Hence, don't free it explicitly.
  if (isCommit) {
  } else {
    inplaceInvalInfo = null;
  }
  // Quick exit if no transactional messages.
  myInfo = transInvalInfo;
  if (myInfo === null) {
    return;
  }
  // Also bail out quickly if messages are not for this level.
  my_level = GetCurrentTransactionNestLevel();
  if (myInfo.my_level !== my_level) {
    return;
  }
  if (isCommit) {
    // If CurrentCmdInvalidMsgs still has anything, fix it
    CommandEndInvalidationMessages();
    // We create invalidation stack entries lazily, so the parent might
    // not have one.  Instead of creating one, moving all the data over,
    // and then freeing our own, we can just adjust the level of our own
    // entry.
    if (myInfo.parent === null || myInfo.parent.my_level < my_level - 1) {
      myInfo.my_level--;
      return;
    }
    // Pass up my inval messages to parent.  Notice that we stick them in
    // PriorCmdInvalidMsgs, not CurrentCmdInvalidMsgs, since they've
    // already been locally processed.  (This would trigger the Assert in
    // AppendInvalidationMessageSubGroup if the parent's
    // CurrentCmdInvalidMsgs isn't empty; but we already checked that in
    // PrepareInvalidationState.)
    AppendInvalidationMessages(myInfo.parent.PriorCmdInvalidMsgs, myInfo.PriorCmdInvalidMsgs);
    // Must readjust parent's CurrentCmdInvalidMsgs indexes now
    myInfo.parent.firstmsg[0] = myInfo.parent.nextmsg[0] = myInfo.parent.PriorCmdInvalidMsgs.nextmsg[0];
    myInfo.parent.firstmsg[1] = myInfo.parent.nextmsg[1] = myInfo.parent.PriorCmdInvalidMsgs.nextmsg[1];
    // Pending relcache inval becomes parent's problem too
    if (myInfo.RelcacheInitFileInval) {
      myInfo.parent.RelcacheInitFileInval = true;
    }
    // Pop the transaction state stack
    transInvalInfo = myInfo.parent;
    // Need not free anything else explicitly
    pfree(myInfo);
  } else {
    ProcessInvalidationMessages(myInfo.PriorCmdInvalidMsgs, LocalExecuteInvalidationMessage);
    // Pop the transaction state stack
    transInvalInfo = myInfo.parent;
    // Need not free anything else explicitly
    pfree(myInfo);
  }
}

/**
 * CommandEndInvalidationMessages
 *   Process queued-up invalidation messages at end of one command
 *   in a transaction.
 *
 * Here, we send no messages to the shared queue, since we don't know yet if
 * we will commit.  We do need to locally process the CurrentCmdInvalidMsgs
 * list, so as to flush our caches of any entries we have outdated in the
 * current command.  We then move the current-cmd list over to become part
 * of the prior-cmds list.
 *
 * Note:
 *   This should be called during CommandCounterIncrement(),
 *   after we have advanced the command ID.
 */
export function CommandEndInvalidationMessages(): void {
  // You might think this shouldn't be called outside any transaction, but
  // bootstrap does it, and also ABORT issued when not in a transaction. So
  // just quietly return if no state to work on.
  if (transInvalInfo === null) {
    return;
  }
  ProcessInvalidationMessages(transInvalInfo, LocalExecuteInvalidationMessage);
  // WAL Log per-command invalidation messages for logical decoding
  if (wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) {
    LogLogicalInvalidations();
  }
  AppendInvalidationMessages(transInvalInfo.PriorCmdInvalidMsgs, transInvalInfo);
}

/**
 * CacheInvalidateHeapTupleCommon
 *   Common logic for end-of-command and inplace variants.
 */
export function CacheInvalidateHeapTupleCommon(relation: RelationData, tuple: HeapTupleData, newtuple: HeapTupleData, prepare_callback: () => InvalidationInfo): void {
  let info: InvalidationInfo = null;
  let tupleRelId: Oid = 0;
  let databaseId: Oid = 0;
  let relationId: Oid = 0;
  // PrepareToInvalidateCacheTuple() needs relcache
  AssertCouldGetRelation();
  // Do nothing during bootstrap
  if (Mode === BootstrapProcessing) {
    return;
  }
  // We only need to worry about invalidation for tuples that are in system
  // catalogs; user-relation tuples are never in catcaches and can't affect
  // the relcache either.
  if (!IsCatalogRelation(relation)) {
    return;
  }
  // IsCatalogRelation() will return true for TOAST tables of system
  // catalogs, but we don't care about those, either.
  if (IsToastRelation(relation)) {
    return;
  }
  // Allocate any required resources.
  info = prepare_callback();
  // First let the catcache do its thing
  tupleRelId = relation.rd_id;
  if (RelationInvalidatesSnapshotsOnly(tupleRelId)) {
    databaseId = IsSharedRelation(tupleRelId) ? InvalidOid : MyDatabaseId;
    RegisterSnapshotInvalidation(info, databaseId, tupleRelId);
  } else {
    PrepareToInvalidateCacheTuple(relation, tuple, newtuple, RegisterCatcacheInvalidation, info);
  }
  // Now, is this tuple one of the primary definers of a relcache entry? See
  // comments in file header for deeper explanation.
  //
  // Note we ignore newtuple here; we assume an update cannot move a tuple
  // from being part of one relcache entry to being part of another.
  if (tupleRelId === RelationRelationId) {
    const classtup: FormData_pg_class = FormData_pg_class.of(GETSTRUCT(tuple));
    relationId = classtup.oid;
    if (classtup.relisshared) {
      databaseId = InvalidOid;
    } else {
      databaseId = MyDatabaseId;
    }
  } else if (tupleRelId === AttributeRelationId) {
    const atttup: FormData_pg_attribute = FormData_pg_attribute.of(GETSTRUCT(tuple));
    relationId = atttup.attrelid;
    // KLUGE ALERT: we always send the relcache event with MyDatabaseId,
    // even if the rel in question is shared (which we can't easily tell).
    // This essentially means that only backends in this same database
    // will react to the relcache flush request.  This is in fact
    // appropriate, since only those backends could see our pg_attribute
    // change anyway.  It looks a bit ugly though.  (In practice, shared
    // relations can't have schema changes after bootstrap, so we should
    // never come here for a shared rel anyway.)
    databaseId = MyDatabaseId;
  } else if (tupleRelId === IndexRelationId) {
    const indextup: FormData_pg_index = FormData_pg_index.of(GETSTRUCT(tuple));
    // When a pg_index row is updated, we should send out a relcache inval
    // for the index relation.  As above, we don't know the shared status
    // of the index, but in practice it doesn't matter since indexes of
    // shared catalogs can't have such updates.
    relationId = indextup.indexrelid;
    databaseId = MyDatabaseId;
  } else if (tupleRelId === ConstraintRelationId) {
    const constrtup: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(tuple));
    // Foreign keys are part of relcache entries, too, so send out an
    // inval for the table that the FK applies to.
    if (constrtup.contype === CONSTRAINT_FOREIGN && constrtup.conrelid !== 0) {
      relationId = constrtup.conrelid;
      databaseId = MyDatabaseId;
    } else {
      return;
    }
  } else {
    return;
  }
  // Yes.  We need to register a relcache invalidation event.
  RegisterRelcacheInvalidation(info, databaseId, relationId);
}

/**
 * CacheInvalidateHeapTuple
 *   Register the given tuple for invalidation at end of command
 *   (ie, current command is creating or outdating this tuple) and end of
 *   transaction.  Also, detect whether a relcache invalidation is implied.
 *
 * For an insert or delete, tuple is the target tuple and newtuple is NULL.
 * For an update, we are called just once, with tuple being the old tuple
 * version and newtuple the new version.  This allows avoidance of duplicate
 * effort during an update.
 */
export function CacheInvalidateHeapTuple(relation: RelationData, tuple: HeapTupleData, newtuple: HeapTupleData): void {
  CacheInvalidateHeapTupleCommon(relation, tuple, newtuple, PrepareInvalidationState);
}

/**
 * CacheInvalidateHeapTupleInplace
 *   Register the given tuple for nontransactional invalidation pertaining
 *   to an inplace update.  Also, detect whether a relcache invalidation is
 *   implied.
 *
 * Like CacheInvalidateHeapTuple(), but for inplace updates.
 *
 * Just before and just after the inplace update, the tuple's cache keys must
 * match those in key_equivalent_tuple.  Cache keys consist of catcache lookup
 * key columns and columns referencing pg_class.oid values,
 * e.g. pg_constraint.conrelid, which would trigger relcache inval.
 */
export function CacheInvalidateHeapTupleInplace(relation: RelationData, key_equivalent_tuple: HeapTupleData): void {
  CacheInvalidateHeapTupleCommon(relation, key_equivalent_tuple, null, PrepareInplaceInvalidationState);
}

/**
 * CacheInvalidateCatalog
 *   Register invalidation of the whole content of a system catalog.
 *
 * This is normally used in VACUUM FULL/CLUSTER, where we haven't so much
 * changed any tuples as moved them around.  Some uses of catcache entries
 * expect their TIDs to be correct, so we have to blow away the entries.
 *
 * Note: we expect caller to verify that the rel actually is a system
 * catalog.  If it isn't, no great harm is done, just a wasted sinval message.
 */
export function CacheInvalidateCatalog(catalogId: Oid): void {
  let databaseId: Oid = 0;
  if (IsSharedRelation(catalogId)) {
    databaseId = InvalidOid;
  } else {
    databaseId = MyDatabaseId;
  }
  RegisterCatalogInvalidation(PrepareInvalidationState(), databaseId, catalogId);
}

/**
 * CacheInvalidateRelcache
 *   Register invalidation of the specified relation's relcache entry
 *   at end of command.
 *
 * This is used in places that need to force relcache rebuild but aren't
 * changing any of the tuples recognized as contributors to the relcache
 * entry by CacheInvalidateHeapTuple.  (An example is dropping an index.)
 */
export function CacheInvalidateRelcache(relation: RelationData): void {
  let databaseId: Oid = 0;
  let relationId: Oid = 0;
  relationId = relation.rd_id;
  if (relation.rd_rel.relisshared) {
    databaseId = InvalidOid;
  } else {
    databaseId = MyDatabaseId;
  }
  RegisterRelcacheInvalidation(PrepareInvalidationState(), databaseId, relationId);
}

/**
 * CacheInvalidateRelcacheAll
 *   Register invalidation of the whole relcache at the end of command.
 *
 * This is used by alter publication as changes in publications may affect
 * large number of tables.
 */
export function CacheInvalidateRelcacheAll(): void {
  RegisterRelcacheInvalidation(PrepareInvalidationState(), InvalidOid, InvalidOid);
}

/**
 * CacheInvalidateRelcacheByTuple
 *   As above, but relation is identified by passing its pg_class tuple.
 */
export function CacheInvalidateRelcacheByTuple(classTuple: HeapTupleData): void {
  const classtup: FormData_pg_class = FormData_pg_class.of(GETSTRUCT(classTuple));
  let databaseId: Oid = 0;
  let relationId: Oid = 0;
  relationId = classtup.oid;
  if (classtup.relisshared) {
    databaseId = InvalidOid;
  } else {
    databaseId = MyDatabaseId;
  }
  RegisterRelcacheInvalidation(PrepareInvalidationState(), databaseId, relationId);
}

/**
 * CacheInvalidateRelcacheByRelid
 *   As above, but relation is identified by passing its OID.
 *   This is the least efficient of the three options; use one of
 *   the above routines if you have a Relation or pg_class tuple.
 */
export function CacheInvalidateRelcacheByRelid(relid: Oid): void {
  let tup: HeapTupleData = null;
  tup = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tup === null) {
    throw elog(21, $c, 1694, 'CacheInvalidateRelcacheByRelid')("cache lookup failed for relation %u", relid);
  }
  CacheInvalidateRelcacheByTuple(tup);
  ReleaseSysCache(tup);
}

/**
 * CacheInvalidateRelSync
 *   Register invalidation of the cache in logical decoding output plugin
 *   for a database.
 *
 * This type of invalidation message is used for the specific purpose of output
 * plugins. Processes which do not decode WALs would do nothing even when it
 * receives the message.
 */
export function CacheInvalidateRelSync(relid: Oid): void {
  RegisterRelsyncInvalidation(PrepareInvalidationState(), MyDatabaseId, relid);
}

/**
 * CacheInvalidateRelSyncAll
 *   Register invalidation of the whole cache in logical decoding output
 *   plugin.
 */
export function CacheInvalidateRelSyncAll(): void {
  CacheInvalidateRelSync(InvalidOid);
}

/**
 * CacheInvalidateSmgr
 *   Register invalidation of smgr references to a physical relation.
 *
 * Sending this type of invalidation msg forces other backends to close open
 * smgr entries for the rel.  This should be done to flush dangling open-file
 * references when the physical rel is being dropped or truncated.  Because
 * these are nontransactional (i.e., not-rollback-able) operations, we just
 * send the inval message immediately without any queuing.
 *
 * Note: in most cases there will have been a relcache flush issued against
 * the rel at the logical level.  We need a separate smgr-level flush because
 * it is possible for backends to have open smgr entries for rels they don't
 * have a relcache entry for, e.g. because the only thing they ever did with
 * the rel is write out dirty shared buffers.
 *
 * Note: because these messages are nontransactional, they won't be captured
 * in commit/abort WAL entries.  Instead, calls to CacheInvalidateSmgr()
 * should happen in low-level smgr.c routines, which are executed while
 * replaying WAL as well as when creating it.
 *
 * Note: In order to avoid bloating SharedInvalidationMessage, we store only
 * three bytes of the ProcNumber using what would otherwise be padding space.
 * Thus, the maximum possible ProcNumber is 2^23-1.
 */
export function CacheInvalidateSmgr(rlocator: RelFileLocatorBackend): void {
  // verify optimization stated above stays valid
  const msg = SharedInvalidationMessage.alloc();
  msg.$m.setI8(msg.$o /* sm.id */, SHAREDINVALSMGR_ID);
  msg.$m.setI8(msg.$o + 1 /* sm.backend_hi */, toInt8(rlocator.backend >> 16));
  msg.$m.setU16(msg.$o + 2 /* sm.backend_lo */, (rlocator.backend & 0xffff) & 0xffff);
  setPlain(msg.sm.rlocator, rlocator, 12);
  // check AddCatcacheInvalidationMessage() for an explanation
  SendSharedInvalidMessages(msg, 1);
}

/**
 * CacheInvalidateRelmap
 *   Register invalidation of the relation mapping for a database,
 *   or for the shared catalogs if databaseId is zero.
 *
 * Sending this type of invalidation msg forces other backends to re-read
 * the indicated relation mapping file.  It is also necessary to send a
 * relcache inval for the specific relations whose mapping has been altered,
 * else the relcache won't get updated with the new filenode data.
 *
 * Note: because these messages are nontransactional, they won't be captured
 * in commit/abort WAL entries.  Instead, calls to CacheInvalidateRelmap()
 * should happen in low-level relmapper.c routines, which are executed while
 * replaying WAL as well as when creating it.
 */
export function CacheInvalidateRelmap(databaseId: Oid): void {
  const msg = SharedInvalidationMessage.alloc();
  msg.$m.setI8(msg.$o /* rm.id */, SHAREDINVALRELMAP_ID);
  msg.$m.setU32(msg.$o + 4 /* rm.dbId */, databaseId);
  // check AddCatcacheInvalidationMessage() for an explanation
  SendSharedInvalidMessages(msg, 1);
}

/**
 * CacheRegisterSyscacheCallback
 *   Register the specified function to be called for all future
 *   invalidation events in the specified cache.  The cache ID and the
 *   hash value of the tuple being invalidated will be passed to the
 *   function.
 *
 * NOTE: Hash value zero will be passed if a cache reset request is received.
 * In this case the called routines should flush all cached state.
 * Yes, there's a possibility of a false match to zero, but it doesn't seem
 * worth troubling over, especially since most of the current callees just
 * flush all cached state anyway.
 */
export function CacheRegisterSyscacheCallback(cacheid: SysCacheIdentifier, func: SyscacheCallbackFunction, arg: Datum): void {
  if ((cacheid | 0) < 0 || (cacheid | 0) >= SysCacheSize) {
    throw elog(22, $c, 1818, 'CacheRegisterSyscacheCallback')("invalid cache ID: %d", cacheid | 0);
  }
  if (syscache_callback_count >= MAX_SYSCACHE_CALLBACKS) {
    throw elog(22, $c, 1820, 'CacheRegisterSyscacheCallback')("out of syscache_callback_list slots");
  }
  if (syscache_callback_links[cacheid] === 0) {
    // first callback for this cache
    syscache_callback_links[cacheid] = toInt16(syscache_callback_count + 1);
  } else {
    // add to end of chain, so that older callbacks are called first
    let i: number = syscache_callback_links[cacheid] - 1;
    while (syscache_callback_list[i].link > 0) {
      i = syscache_callback_list[i].link - 1;
    }
    syscache_callback_list[i].link = toInt16(syscache_callback_count + 1);
  }
  syscache_callback_list[syscache_callback_count].id = toInt16(cacheid);
  syscache_callback_list[syscache_callback_count].link = 0;
  syscache_callback_list[syscache_callback_count].function = func;
  syscache_callback_list[syscache_callback_count].arg = arg;
  ++syscache_callback_count;
}

/**
 * CacheRegisterRelcacheCallback
 *   Register the specified function to be called for all future
 *   relcache invalidation events.  The OID of the relation being
 *   invalidated will be passed to the function.
 *
 * NOTE: InvalidOid will be passed if a cache reset request is received.
 * In this case the called routines should flush all cached state.
 */
export function CacheRegisterRelcacheCallback(func: RelcacheCallbackFunction, arg: Datum): void {
  if (relcache_callback_count >= MAX_RELCACHE_CALLBACKS) {
    throw elog(22, $c, 1859, 'CacheRegisterRelcacheCallback')("out of relcache_callback_list slots");
  }
  relcache_callback_list[relcache_callback_count].function = func;
  relcache_callback_list[relcache_callback_count].arg = arg;
  ++relcache_callback_count;
}

/**
 * CacheRegisterRelSyncCallback
 *   Register the specified function to be called for all future
 *   relsynccache invalidation events.
 *
 * This function is intended to be call from the logical decoding output
 * plugins.
 */
export function CacheRegisterRelSyncCallback(func: RelSyncCallbackFunction, arg: Datum): void {
  if (relsync_callback_count >= MAX_RELSYNC_CALLBACKS) {
    throw elog(22, $c, 1880, 'CacheRegisterRelSyncCallback')("out of relsync_callback_list slots");
  }
  relsync_callback_list[relsync_callback_count].function = func;
  relsync_callback_list[relsync_callback_count].arg = arg;
  ++relsync_callback_count;
}

/**
 * CallSyscacheCallbacks
 *
 * This is exported so that CatalogCacheFlushCatalog can call it, saving
 * this module from knowing which catcache IDs correspond to which catalogs.
 */
export function CallSyscacheCallbacks(cacheid: SysCacheIdentifier, hashvalue: number): void {
  let i: number = 0;
  if ((cacheid | 0) < 0 || (cacheid | 0) >= SysCacheSize) {
    throw elog(21, $c, 1900, 'CallSyscacheCallbacks')("invalid cache ID: %d", cacheid | 0);
  }
  i = syscache_callback_links[cacheid] - 1;
  while (i >= 0) {
    const ccitem: SYSCACHECALLBACK = SYSCACHECALLBACK.at(firstOf(syscache_callback_list), i);
    ccitem.function(ccitem.arg, cacheid, hashvalue);
    i = ccitem.link - 1;
  }
}

/** CallSyscacheCallbacks */
export function CallRelSyncCallbacks(relid: Oid): void {
  for (let i: number = 0; i < relsync_callback_count; i++) {
    const ccitem: RELSYNCCALLBACK = RELSYNCCALLBACK.at(firstOf(relsync_callback_list), i);
    ccitem.function(ccitem.arg, relid);
  }
}

/**
 * LogLogicalInvalidations
 *
 * Emit WAL for invalidations caused by the current command.
 *
 * This is currently only used for logging invalidations at the command end
 * or at commit time if any invalidations are pending.
 */
export function LogLogicalInvalidations(): void {
  let group_: InvalidationMsgsGroup = null;
  let nmsgs: number = 0;
  // Quick exit if we haven't done anything with invalidation messages.
  if (transInvalInfo === null) {
    return;
  }
  group_ = transInvalInfo;
  nmsgs = group_.nextmsg[0] - group_.firstmsg[0] + (group_.nextmsg[1] - group_.firstmsg[1]);
  if (nmsgs > 0) {
    const xlrec = xl_xact_invals.alloc();
    // prepare record
    memset(xlrec, 0, MinSizeOfXactInvals);
    xlrec.nmsgs = nmsgs;
    // perform insertion
    XLogBeginInsert();
    XLogRegisterData(xlrec, MinSizeOfXactInvals);
    {
      const n: number = group_.nextmsg[0] - group_.firstmsg[0];
      if (n > 0) {
        const msgs: SharedInvalidationMessage = SharedInvalidationMessage.at(InvalMessageArrays[0].msgs, group_.firstmsg[0]);
        XLogRegisterData(msgs, n * SharedInvalidationMessage.$size >>> 0);
      }
    }
    {
      const n: number = group_.nextmsg[1] - group_.firstmsg[1];
      if (n > 0) {
        const msgs: SharedInvalidationMessage = SharedInvalidationMessage.at(InvalMessageArrays[1].msgs, group_.firstmsg[1]);
        XLogRegisterData(msgs, n * SharedInvalidationMessage.$size >>> 0);
      }
    }
    XLogInsert(RM_XACT_ID, XLOG_XACT_INVALIDATIONS);
  }
}
