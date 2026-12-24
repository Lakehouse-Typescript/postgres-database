// reorderbuffer.c
//   PostgreSQL logical replay/reorder buffer management
//
//
// Copyright (c) 2012-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/replication/logical/reorderbuffer.c
//
// NOTES
//   This module gets handed individual pieces of transactions in the order
//   they are written to the WAL and is responsible to reassemble them into
//   toplevel transaction sized pieces. When a transaction is completely
//   reassembled - signaled by reading the transaction commit record - it
//   will then call the output plugin (cf. ReorderBufferCommit()) with the
//   individual changes. The output plugins rely on snapshots built by
//   snapbuild.c which hands them to us.
//
//   Transactions and subtransactions/savepoints in postgres are not
//   immediately linked to each other from outside the performing
//   backend. Only at commit/abort (or special xact_assignment records) they
//   are linked together. Which means that we will have to splice together a
//   toplevel transaction from its subtransactions. To do that efficiently we
//   build a binary heap indexed by the smallest current lsn of the individual
//   subtransactions' changestreams. As the individual streams are inherently
//   ordered by LSN - since that is where we build them from - the transaction
//   can easily be reassembled by always using the subtransaction with the
//   smallest current LSN from the heap.
//
//   In order to cope with large transactions - which can be several times as
//   big as the available memory - this module supports spooling the contents
//   of large transactions to disk. When the transaction is replayed the
//   contents of individual (sub-)transactions will be read from disk in
//   chunks.
//
//   This module also has to deal with reassembling toast records from the
//   individual chunks stored in WAL. When a new (or initial) version of a
//   tuple is stored in WAL it will always be preceded by the toast chunks
//   emitted for the columns stored out of line. Within a single toplevel
//   transaction there will be no other data carrying records between a row's
//   toast chunks and the row data itself. See ReorderBufferToast* for
//   details.
//
//   ReorderBuffer uses two special memory context types - SlabContext for
//   allocations of fixed-length structures (changes and transactions), and
//   GenerationContext for the variable-length transaction data (allocated
//   and freed in groups with similar lifespans).
//
//   To limit the amount of memory used by decoded changes, we track memory
//   used at the reorder buffer level (i.e. total amount of memory), and for
//   each transaction. When the total amount of used memory exceeds the
//   limit, the transaction consuming the most memory is then serialized to
//   disk.
//
//   Only decoded changes are evicted from memory (spilled to disk), not the
//   transaction records. The number of toplevel transactions is limited,
//   but a transaction with many subtransactions may still consume significant
//   amounts of memory. However, the transaction records are fairly small and
//   are not included in the memory limit.
//
//   The current eviction algorithm is very simple - the transaction is
//   picked merely by size, while it might be useful to also consider age
//   (LSN) of the changes for example. With the new Generational memory
//   allocator, evicting the oldest changes would make it more likely the
//   memory gets actually freed.
//
//   We use a max-heap with transaction size as the key to efficiently find
//   the largest transaction. We update the max-heap whenever the memory
//   counter is updated; however transactions with size 0 are not stored in
//   the heap, because they have no changes to evict.
//
//   We still rely on max_changes_in_memory when loading serialized changes
//   back into memory. At that point we can't use the memory limit directly
//   as we load the subxacts independently. One option to deal with this
//   would be to count the subxacts, and allow each to allocate 1/N of the
//   memory limit. That however does not seem very appealing, because with
//   many subtransactions it may easily cause thrashing (short cycles of
//   deserializing and applying very few changes). We probably should give
//   a bit more memory to the oldest subtransactions, because it's likely
//   they are the source for the next sequence of changes.
import { heap_deform_tuple, heap_form_tuple } from '../../access/common/heaptuple.ts';
import { TransactionIdDidCommit } from '../../access/transam/transam.ts';
import { AbortCurrentTransaction, BeginInternalSubTransaction, CheckXidAlive, GetCurrentTransactionId, GetCurrentTransactionIdIfAny, IsTransactionOrTransactionBlock, RollbackAndReleaseCurrentSubTransaction, StartTransactionCommand, set_CheckXidAlive } from '../../access/transam/xact.ts';
import { wal_level, wal_segment_size } from '../../access/transam/xlog.ts';
import { IsCatalogRelation, IsSharedRelation, IsToastRelation } from '../../catalog/catalog.ts';
import { pairingheap_add, pairingheap_allocate, pairingheap_first, pairingheap_remove } from '../../lib/pairingheap.ts';
import { lappend, list_sort } from '../../nodes/list.ts';
import { UpdateDecodingStats } from './logical.ts';
import { XLogLogicalInfo } from './logicalctl.ts';
import { SnapBuildCurrentState, SnapBuildSnapDecRefcount, SnapBuildXactNeedsSkip } from './snapbuild.ts';
import { MyReplicationSlot, ReplicationSlotValidateName } from '../slot.ts';
import { BufferGetTag } from '../../storage/buffer/bufmgr.ts';
import { AllocateDir, CloseTransientFile, FileClose, FreeDir, OpenTransientFile, PathNameOpenFile, ReadDir, ReadDirExtended } from '../../storage/file/fd.ts';
import { TransactionIdIsInProgress } from '../../storage/ipc/procarray.ts';
import { xidComparator, xidLogicalComparator } from '../../utils/adt/xid.ts';
import { InvalidateSystemCaches, LocalExecuteInvalidationMessage } from '../../utils/cache/inval.ts';
import { RelationClose, RelationIdGetRelation } from '../../utils/cache/relcache.ts';
import { RelidByRelfilenumber } from '../../utils/cache/relfilenumbermap.ts';
import { CopyErrorData, FlushErrorState, FreeErrorData, errcode_for_file_access, errmsg } from '../../utils/error/elog.ts';
import { MyDatabaseId } from '../../utils/init/globals.ts';
import { CurrentMemoryContext, MemoryContextDelete, pstrdup } from '../../utils/mmgr/mcxt.ts';
import { CurrentResourceOwner, set_CurrentResourceOwner } from '../../utils/resowner/resowner.ts';
import { SetupHistoricSnapshot, TeardownHistoricSnapshot } from '../../utils/time/snapmgr.ts';
import { binaryheap_add_unordered, binaryheap_allocate, binaryheap_build, binaryheap_first, binaryheap_free, binaryheap_remove_first, binaryheap_replace_first } from '../../../common/binaryheap.ts';
import { GetRelationPath } from '../../../common/relpath.ts';
import { INDIRECT_POINTER_SIZE } from '../../../include/access/detoast.ts';
import { HEAPTUPLESIZE, HeapTupleData } from '../../../include/access/htup.ts';
import { HeapTupleHeaderData, SizeofHeapTupleHeader } from '../../../include/access/htup_details.ts';
import { fastgetattr } from '../../../include/access/htup_details.inline.ts';
import { LogicalRewriteMappingData } from '../../../include/access/rewriteheap.ts';
import { InvalidTransactionId } from '../../../include/access/transam.ts';
import { TransactionIdPrecedes } from '../../../include/access/transam.inline.ts';
import { TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { WAL_LEVEL_LOGICAL, WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { FirstCommandId, InvalidCommandId, PG_BINARY, VARHDRSZ } from '../../../include/c.ts';
import { RELKIND_SEQUENCE } from '../../../include/catalog/pg_class_d.ts';
import { pg_cmp_u64 } from '../../../include/common/int.inline.ts';
import { MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { dlist_head, dlist_iter, dlist_mutable_iter } from '../../../include/lib/ilist.ts';
import { dclist_count, dclist_delete_from, dclist_init, dclist_push_tail, dlist_delete, dlist_has_next, dlist_head_node, dlist_init, dlist_insert_before, dlist_is_empty, dlist_next_node, dlist_pop_head_node, dlist_push_tail } from '../../../include/lib/ilist.inline.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { MAXPGPATH } from '../../../include/pg_config_manual.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { DEBUG_LOGICAL_REP_STREAMING_BUFFERED, DEBUG_LOGICAL_REP_STREAMING_IMMEDIATE, RBTXN_DISTR_INVAL_OVERFLOWED, RBTXN_HAS_CATALOG_CHANGES, RBTXN_HAS_PARTIAL_CHANGE, RBTXN_HAS_STREAMABLE_CHANGE, RBTXN_IS_ABORTED, RBTXN_IS_COMMITTED, RBTXN_IS_PREPARED, RBTXN_IS_SERIALIZED, RBTXN_IS_SERIALIZED_CLEAR, RBTXN_IS_STREAMED, RBTXN_IS_SUBXACT, RBTXN_SENT_PREPARE, RBTXN_SKIPPED_PREPARE, REORDER_BUFFER_CHANGE_DELETE, REORDER_BUFFER_CHANGE_INSERT, REORDER_BUFFER_CHANGE_INTERNAL_COMMAND_ID, REORDER_BUFFER_CHANGE_INTERNAL_SNAPSHOT, REORDER_BUFFER_CHANGE_INTERNAL_SPEC_ABORT, REORDER_BUFFER_CHANGE_INTERNAL_SPEC_CONFIRM, REORDER_BUFFER_CHANGE_INTERNAL_SPEC_INSERT, REORDER_BUFFER_CHANGE_INTERNAL_TUPLECID, REORDER_BUFFER_CHANGE_INVALIDATION, REORDER_BUFFER_CHANGE_MESSAGE, REORDER_BUFFER_CHANGE_TRUNCATE, REORDER_BUFFER_CHANGE_UPDATE, ReorderBuffer, ReorderBufferChange, ReorderBufferTXN } from '../../../include/replication/reorderbuffer.ts';
import { SNAPBUILD_CONSISTENT } from '../../../include/replication/snapbuild.ts';
import { FileRead } from '../../../include/storage/fd.inline.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerCopy } from '../../../include/storage/itemptr.inline.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { SharedInvalidationMessage } from '../../../include/storage/sinval.ts';
import { ENOENT, ENOSPC, O_APPEND, O_CREAT, O_RDONLY, O_WRONLY, stat_ } from '../../../include/system.ts';
import { DEBUG2, INFO } from '../../../include/utils/elog.ts';
import { ERRCODE_TRANSACTION_ROLLBACK } from '../../../include/utils/errcodes.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_REMOVE, HASH_SEQ_STATUS } from '../../../include/utils/hsearch.ts';
import { SLAB_DEFAULT_BLOCK_SIZE } from '../../../include/utils/memutils.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { SnapshotData } from '../../../include/utils/snapshot.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_REORDER_BUFFER_READ, WAIT_EVENT_REORDER_BUFFER_WRITE, WAIT_EVENT_REORDER_LOGICAL_MAPPING_READ } from '../../../include/utils/wait_event_types.ts';
import { VARHDRSZ_SHORT, VARTAG_INDIRECT, varatt_external, varatt_indirect } from '../../../include/varatt.ts';
import { VARATT_EXTERNAL_IS_COMPRESSED } from '../../../include/varatt.inline.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, allocArr, allocOf, allocSome, arrAt, bare, containerOf, copyAs, copyNumbers, elemAt, fieldBox, memOf, memcpy, memset, newArray, newBytes, numbers, offOf, peek, poke, ptrTo, rawAt, rawOf, reallocOf, refAt, samePtr, scalarBox, setArr, setPlain, shr64, sizeof, subArr, typed, zeroArr } from '../../../runtime/c.ts';
import { DatumGetInt32, DatumGetObjectId, DatumGetPointer, Int32GetDatum, SET_VARSIZE, SET_VARSIZE_COMPRESSED, SET_VARTAG_EXTERNAL, VARATT_IS_EXTENDED, VARATT_IS_EXTERNAL, VARATT_IS_SHORT, VARDATA, VARDATA_EXTERNAL, VARSIZE, VARSIZE_SHORT } from '../../../runtime/datum.ts';
import { catchError, elog, ereport, rethrow, tryEnd, tryStart } from '../../../runtime/error.ts';
import { hash_create, hash_destroy, hash_search, hash_seq_init, hash_seq_search } from '../../../runtime/hash.ts';
import { lstat, read, unlink, write } from '../../../runtime/io.ts';
import { bsearch, errno, set_errno, strcmp, strcpy, strlen, strncmp } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, GenerationContextCreate, MemoryContextAlloc, SlabContextCreate, palloc, palloc0, pfree, repalloc } from '../../../runtime/memory.ts';
import { pg_snprintf, pg_sprintf, sscanf } from '../../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import { spilled_change_has_new, spilled_change_has_old, spilled_change_load, spilled_change_save, spilled_change_size } from '../../../runtime/spill.ts';
import type { CompactAttribute, TupleDescData } from '../../../include/access/tupdesc.ts';
import type { ReplOriginId, XLogRecPtr, XLogSegNo } from '../../../include/access/xlogdefs.ts';
import type { CommandId, TransactionId } from '../../../include/c.ts';
import type { ForkNumber } from '../../../include/common/relpath.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { binaryheap } from '../../../include/lib/binaryheap.ts';
import type { dlist_node } from '../../../include/lib/ilist.ts';
import type { pairingheap_node } from '../../../include/lib/pairingheap.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { LogicalDecodingContext } from '../../../include/replication/logical.ts';
import type { ReplicationSlot } from '../../../include/replication/slot.ts';
import type { SnapBuild } from '../../../include/replication/snapbuild_internal.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { File } from '../../../include/storage/fd.ts';
import type { DIR, dirent } from '../../../include/system.ts';
import type { ErrorData } from '../../../include/utils/elog.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const CHANGES_THRESHOLD = 100;
export const MAX_DISTR_INVAL_MSG_PER_TXN = 524288;

/** entry for a hash table we use to map from xid to our transaction state */
export class ReorderBufferTXNByIdEnt extends Struct {
  xid: TransactionId = 0;
  txn: ReorderBufferTXN = null;
  $copy(s: any): void { this.xid = s.xid; this.txn = s.txn; }
  $clear(): void { this.xid = 0; this.txn = null; }
  static at(p: ReorderBufferTXNByIdEnt, i: number): ReorderBufferTXNByIdEnt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["xid", 0, "u32", 0], ["txn", 8, "ptr", 0]];
}

/** data structures for (relfilelocator, ctid) => (cmin, cmax) mapping */
export class ReorderBufferTupleCidKey extends Struct {
  rlocator: RelFileLocator = RelFileLocator.alloc();
  tid: ItemPointerData = ItemPointerData.alloc();
  $copy(s: any): void { this.rlocator.$set(s.rlocator); this.tid.$set(s.tid); }
  $clear(): void { memset(this.rlocator, 0, RelFileLocator.$size); memset(this.tid, 0, ItemPointerData.$size); }
  static at(p: ReorderBufferTupleCidKey, i: number): ReorderBufferTupleCidKey { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 20;
  static $layout: Layout = [["rlocator", 0, "mem", 0, () => RelFileLocator], ["tid", 12, "mem", 0, () => ItemPointerData]];
}

export class ReorderBufferTupleCidEnt extends bare(ReorderBufferTupleCidKey) {
  cmin: CommandId = 0;
  cmax: CommandId = 0;
  /** just for debugging */
  combocid: CommandId = 0;
  constructor() { super(); this.rlocator = RelFileLocator.alloc(); this.tid = ItemPointerData.alloc(); }
  $copy(s: any): void { super.$copy(s); this.cmin = s.cmin; this.cmax = s.cmax; this.combocid = s.combocid; }
  $clear(): void { super.$clear(); this.cmin = 0; this.cmax = 0; this.combocid = 0; }
  static at(p: ReorderBufferTupleCidEnt, i: number): ReorderBufferTupleCidEnt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["cmin", 20, "u32", 0], ["cmax", 24, "u32", 0], ["combocid", 28, "u32", 0]];
}

/** Virtual file descriptor with file offset tracking */
export class TXNEntryFile extends Struct {
  /** -1 when the file is closed */
  vfd$v: File = 0;
  vfd$p: Arr<File> = null;
  get vfd(): File { const p = this.vfd$p; return p === null ? this.vfd$v : p[0]; }
  set vfd(v: File) { const p = this.vfd$p; if (p === null) this.vfd$v = v; else p[0] = v; }
  get vfd$(): Arr<File> { return (this.vfd$p ??= fieldBox(this.vfd$v, "i32")); }
  curOffset: number = 0;
  $copy(s: any): void { this.vfd = s.vfd; this.curOffset = s.curOffset; }
  $clear(): void { this.vfd = 0; this.curOffset = 0; }
  static at(p: TXNEntryFile, i: number): TXNEntryFile { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["vfd", 0, "i32", 0], ["curOffset", 8, "n64", 0]];
}

/** k-way in-order change iteration support structures */
export class ReorderBufferIterTXNEntry extends Struct {
  lsn: XLogRecPtr = 0;
  change: ReorderBufferChange = null;
  txn: ReorderBufferTXN = null;
  file: TXNEntryFile = new TXNEntryFile();
  segno$v: XLogSegNo = 0;
  segno$p: Arr<XLogSegNo> = null;
  get segno(): XLogSegNo { const p = this.segno$p; return p === null ? this.segno$v : p[0]; }
  set segno(v: XLogSegNo) { const p = this.segno$p; if (p === null) this.segno$v = v; else p[0] = v; }
  get segno$(): Arr<XLogSegNo> { return (this.segno$p ??= fieldBox(this.segno$v, "un64")); }
  $copy(s: any): void { this.lsn = s.lsn; this.change = s.change; this.txn = s.txn; this.file.$set(s.file); this.segno = s.segno; }
  $clear(): void { this.lsn = 0; this.change = null; this.txn = null; this.file.$zero(); this.segno = 0; }
  static at(p: ReorderBufferIterTXNEntry, i: number): ReorderBufferIterTXNEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["lsn", 0, "un64", 0], ["change", 8, "ptr", 0], ["txn", 16, "ptr", 0], ["file", 24, "obj", 0, () => TXNEntryFile], ["segno", 40, "un64", 0]];
}

export class ReorderBufferIterTXNState extends Struct {
  heap: binaryheap = null;
  nr_txns: number = 0;
  old_change: dlist_head = new dlist_head();
  entries: ReorderBufferIterTXNEntry[] = null;
  $copy(s: any): void { this.heap = s.heap; this.nr_txns = s.nr_txns; this.old_change.$set(s.old_change); }
  $clear(): void { this.heap = null; this.nr_txns = 0; this.old_change.$zero(); }
  static at(p: ReorderBufferIterTXNState, i: number): ReorderBufferIterTXNState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["heap", 0, "ptr", 0], ["nr_txns", 8, "un64", 0], ["old_change", 16, "obj", 0, () => dlist_head], ["entries", 32, "obj[]", -1, () => ReorderBufferIterTXNEntry]];
}

/** toast datastructures */
export class ReorderBufferToastEnt extends Struct {
  /** toast_table.chunk_id */
  chunk_id: Oid = 0;
  last_chunk_seq: number = 0;
  /** number of chunks we've already seen */
  num_chunks: number = 0;
  /** combined size of chunks seen */
  size: number = 0;
  /** linked list of chunks */
  chunks: dlist_head = new dlist_head();
  reconstructed: Ptr = null;
  $copy(s: any): void { this.chunk_id = s.chunk_id; this.last_chunk_seq = s.last_chunk_seq; this.num_chunks = s.num_chunks; this.size = s.size; this.chunks.$set(s.chunks); this.reconstructed = s.reconstructed; }
  $clear(): void { this.chunk_id = 0; this.last_chunk_seq = 0; this.num_chunks = 0; this.size = 0; this.chunks.$zero(); this.reconstructed = null; }
  static at(p: ReorderBufferToastEnt, i: number): ReorderBufferToastEnt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["chunk_id", 0, "u32", 0], ["last_chunk_seq", 4, "i32", 0], ["num_chunks", 8, "un64", 0], ["size", 16, "un64", 0], ["chunks", 24, "obj", 0, () => dlist_head], ["reconstructed", 40, "ptr", 0]];
}

/** Disk serialization support datastructures */
export class ReorderBufferDiskChange extends Struct {
  size: number = 0;
  change: ReorderBufferChange = new ReorderBufferChange();
  $copy(s: any): void { this.size = s.size; this.change.$set(s.change); }
  $clear(): void { this.size = 0; this.change.$zero(); }
  static at(p: ReorderBufferDiskChange, i: number): ReorderBufferDiskChange { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["size", 0, "un64", 0], ["change", 8, "obj", 0, () => ReorderBufferChange]];
}

/** struct for sorting mapping files by LSN efficiently */
export class RewriteMappingFile extends Struct {
  lsn: XLogRecPtr = 0;
  fname: Ptr = newBytes(1024);
  $copy(s: any): void { this.lsn = s.lsn; setArr(this.fname, s.fname, 1024); }
  $clear(): void { this.lsn = 0; zeroArr(this.fname, "mem", 1024, null); }
  static at(p: RewriteMappingFile, i: number): RewriteMappingFile { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1032;
  static $layout: Layout = [["lsn", 0, "un64", 0], ["fname", 8, "mem[]", 1024]];
}

/** For error reports. */
const $c = 'reorderbuffer.c';

// just for SnapBuildSnapDecRefcount
// Each transaction has an 8MB limit for invalidation messages distributed from
// other transactions. This limit is set considering scenarios with many
// concurrent logical decoding operations. When the distributed invalidation
// messages reach this threshold, the transaction is marked as
// RBTXN_DISTR_INVAL_OVERFLOWED to invalidate the complete cache as we have lost
// some inval messages and hence don't know what needs to be invalidated.
// entry for a hash table we use to map from xid to our transaction state
// data structures for (relfilelocator, ctid) => (cmin, cmax) mapping
// just for debugging
// Virtual file descriptor with file offset tracking
// -1 when the file is closed
// offset for next write or read. Reset to 0
// when vfd is opened.
// k-way in-order change iteration support structures
// toast datastructures
// toast_table.chunk_id
// toast_table.chunk_seq of the last chunk we
// have seen
// number of chunks we've already seen
// combined size of chunks seen
// linked list of chunks
// reconstructed varlena now pointed to in
// main tup
// Disk serialization support datastructures
// data follows
// Maximum number of changes kept in memory, per transaction. After that,
// changes are spooled to disk.
//
// The current value should be sufficient to decode the entire transaction
// without hitting disk in OLTP workloads, while starting to spool to disk in
// other workloads reasonably fast.
//
// At some point in the future it probably makes sense to have a more elaborate
// resource management here, but it's not entirely clear what that would look
// like.
export let logical_decoding_work_mem: number = 0;
export function set_logical_decoding_work_mem(v: number): number { return (logical_decoding_work_mem = v); }

export let max_changes_in_memory: number = 4096; // XXX for restore only
export function set_max_changes_in_memory(v: number): number { return (max_changes_in_memory = v); }

// GUC variable
export let debug_logical_replication_streaming: number = DEBUG_LOGICAL_REP_STREAMING_BUFFERED;
export function set_debug_logical_replication_streaming(v: number): number { return (debug_logical_replication_streaming = v); }

// primary reorderbuffer support routines

// support functions for lsn-order iterating over the ->changes of a
// transaction and its subtransactions
//
// used for iteration over the k-way heap merge of a transaction and its
// subtransactions

// Disk serialization support functions

// Streaming support functions

// toast reassembly support

// memory accounting

/**
 * Allocate a new ReorderBuffer and clean out any old serialized state from
 * prior ReorderBuffer instances for the same slot.
 */
export function ReorderBufferAllocate(): ReorderBuffer {
  let buffer: ReorderBuffer = null;
  let new_ctx: MemoryContextData = null;
  // allocate memory in own context, to have better accountability
  new_ctx = AllocSetContextCreateInternal(CurrentMemoryContext, $("ReorderBuffer"), 0, 8192, 8388608);
  buffer = new ReorderBuffer();
  const hash_ctl = new HASHCTL();
  buffer.context = new_ctx;
  buffer.change_context = SlabContextCreate(new_ctx, $("Change"), SLAB_DEFAULT_BLOCK_SIZE, ReorderBufferChange.$size);
  buffer.txn_context = SlabContextCreate(new_ctx, $("TXN"), SLAB_DEFAULT_BLOCK_SIZE, ReorderBufferTXN.$size);
  // To minimize memory fragmentation caused by long-running transactions
  // with changes spanning multiple memory blocks, we use a single
  // fixed-size memory block for decoded tuple storage. The performance
  // testing showed that the default memory block size maintains logical
  // decoding performance without causing fragmentation due to concurrent
  // transactions. One might think that we can use the max size as
  // SLAB_LARGE_BLOCK_SIZE but the test also showed it doesn't help resolve
  // the memory fragmentation.
  buffer.tup_context = GenerationContextCreate(new_ctx, $("Tuples"), SLAB_DEFAULT_BLOCK_SIZE, SLAB_DEFAULT_BLOCK_SIZE, SLAB_DEFAULT_BLOCK_SIZE);
  hash_ctl.keysize = 4;
  hash_ctl.entrysize = ReorderBufferTXNByIdEnt.$size, hash_ctl.$entry = ReorderBufferTXNByIdEnt;
  hash_ctl.hcxt = buffer.context;
  buffer.by_txn = hash_create($("ReorderBufferByXid"), 1000n, hash_ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
  buffer.by_txn_last_xid = InvalidTransactionId;
  buffer.by_txn_last_txn = null;
  buffer.outbuf = null;
  buffer.outbufsize = 0;
  buffer.size = 0;
  // txn_heap is ordered by transaction size
  buffer.txn_heap = pairingheap_allocate(ReorderBufferTXNSizeCompare, null);
  buffer.spillTxns = 0n;
  buffer.spillCount = 0n;
  buffer.spillBytes = 0n;
  buffer.streamTxns = 0n;
  buffer.streamCount = 0n;
  buffer.streamBytes = 0n;
  buffer.memExceededCount = 0n;
  buffer.totalTxns = 0n;
  buffer.totalBytes = 0n;
  buffer.current_restart_decoding_lsn = InvalidXLogRecPtr;
  dlist_init(buffer.toplevel_by_lsn);
  dlist_init(buffer.txns_by_base_snapshot_lsn);
  dclist_init(buffer.catchange_txns);
  // Ensure there's no stale data from prior uses of this slot, in case some
  // prior exit avoided calling ReorderBufferFree. Failure to do this can
  // produce duplicated txns, and it's very cheap if there's nothing there.
  ReorderBufferCleanupSerializedTXNs(MyReplicationSlot.data.data);
  return buffer;
}

/** Free a ReorderBuffer */
export function ReorderBufferFree(rb: ReorderBuffer): void {
  const context: MemoryContextData = rb.context;
  // We free separately allocated data by entirely scrapping reorderbuffer's
  // memory context.
  MemoryContextDelete(context);
  // Free disk space used by unconsumed reorder buffers
  ReorderBufferCleanupSerializedTXNs(MyReplicationSlot.data.data);
}

/** Allocate a new ReorderBufferTXN. */
export function ReorderBufferAllocTXN(rb: ReorderBuffer): ReorderBufferTXN {
  let txn: ReorderBufferTXN = null;
  txn = new ReorderBufferTXN();
  dlist_init(txn.changes);
  dlist_init(txn.tuplecids);
  dlist_init(txn.subtxns);
  // InvalidCommandId is not zero, so set it explicitly
  txn.command_id = InvalidCommandId;
  txn.output_plugin_private = null;
  return txn;
}

/** Free a ReorderBufferTXN. */
export function ReorderBufferFreeTXN(rb: ReorderBuffer, txn: ReorderBufferTXN): void {
  // clean the lookup cache if we were cached (quite likely)
  if (rb.by_txn_last_xid === txn.xid) {
    rb.by_txn_last_xid = InvalidTransactionId;
    rb.by_txn_last_txn = null;
  }
  // free data that's contained
  if (txn.gid !== null) {
    pfree(txn.gid);
    txn.gid = null;
  }
  if (txn.tuplecid_hash !== null) {
    hash_destroy(txn.tuplecid_hash);
    txn.tuplecid_hash = null;
  }
  if (txn.invalidations) {
    pfree(txn.invalidations);
    txn.invalidations = null;
  }
  if (txn.invalidations_distributed) {
    pfree(txn.invalidations_distributed);
    txn.invalidations_distributed = null;
  }
  // Reset the toast hash
  ReorderBufferToastReset(rb, txn);
  // All changes must be deallocated
  pfree(txn);
}

/** Allocate a ReorderBufferChange. */
export function ReorderBufferAllocChange(rb: ReorderBuffer): ReorderBufferChange {
  let change: ReorderBufferChange = null;
  change = new ReorderBufferChange();
  return change;
}

/** Free a ReorderBufferChange and update memory accounting, if requested. */
export function ReorderBufferFreeChange(rb: ReorderBuffer, change: ReorderBufferChange, upd_mem: boolean): void {
  // update memory accounting info
  if (upd_mem) {
    ReorderBufferChangeMemoryUpdate(rb, change, null, false, ReorderBufferChangeSize(change));
  }
  // free contained data
  switch (change.action) {
    case REORDER_BUFFER_CHANGE_INSERT:
    case REORDER_BUFFER_CHANGE_UPDATE:
    case REORDER_BUFFER_CHANGE_DELETE:
    case REORDER_BUFFER_CHANGE_INTERNAL_SPEC_INSERT:
      if (change.data.tp.newtuple) {
        ReorderBufferFreeTupleBuf(change.data.tp.newtuple);
        change.data.tp.newtuple = null;
      }
      if (change.data.tp.oldtuple) {
        ReorderBufferFreeTupleBuf(change.data.tp.oldtuple);
        change.data.tp.oldtuple = null;
      }
      break;
    case REORDER_BUFFER_CHANGE_MESSAGE:
      if (change.data.msg.prefix !== null) {
        pfree(change.data.msg.prefix);
      }
      change.data.msg.prefix = null;
      if (change.data.msg.message !== null) {
        pfree(change.data.msg.message);
      }
      change.data.msg.message = null;
      break;
    case REORDER_BUFFER_CHANGE_INVALIDATION:
      if (change.data.inval.invalidations) {
        pfree(change.data.inval.invalidations);
      }
      change.data.inval.invalidations = null;
      break;
    case REORDER_BUFFER_CHANGE_INTERNAL_SNAPSHOT:
      if (change.data.snapshot) {
        ReorderBufferFreeSnap(rb, change.data.snapshot);
        change.data.snapshot = null;
      }
      break;
    // no data in addition to the struct itself
    case REORDER_BUFFER_CHANGE_TRUNCATE:
      if (change.data.truncate.relids !== null) {
        ReorderBufferFreeRelids(rb, change.data.truncate.relids);
        change.data.truncate.relids = null;
      }
      break;
    case REORDER_BUFFER_CHANGE_INTERNAL_SPEC_CONFIRM:
    case REORDER_BUFFER_CHANGE_INTERNAL_SPEC_ABORT:
    case REORDER_BUFFER_CHANGE_INTERNAL_COMMAND_ID:
    case REORDER_BUFFER_CHANGE_INTERNAL_TUPLECID:
      break;
  }
  pfree(change);
}

/**
 * Allocate a HeapTuple fitting a tuple of size tuple_len (excluding header
 * overhead).
 */
export function ReorderBufferAllocTupleBuf(rb: ReorderBuffer, tuple_len: number): HeapTupleData {
  let tuple: HeapTupleData = null;
  let alloc_len: number = 0;
  alloc_len = tuple_len + SizeofHeapTupleHeader;
  tuple = new HeapTupleData();
  tuple.t_data = HeapTupleHeaderData.palloc(alloc_len);
  return tuple;
}

/** Free a HeapTuple returned by ReorderBufferAllocTupleBuf(). */
export function ReorderBufferFreeTupleBuf(tuple: HeapTupleData): void {
  pfree(tuple);
}

/**
 * Allocate an array for relids of truncated relations.
 *
 * We use the global memory context (for the whole reorder buffer), because
 * none of the existing ones seems like a good match (some are SLAB, so we
 * can't use those, and tup_context is meant for tuple data, not relids). We
 * could add yet another context, but it seems like an overkill - TRUNCATE is
 * not particularly common operation, so it does not seem worth it.
 */
export function ReorderBufferAllocRelids(rb: ReorderBuffer, nrelids: number): Arr<Oid> {
  let relids: Arr<Oid> = null;
  let alloc_len: number = 0;
  alloc_len = 4 * nrelids;
  relids = allocArr("u32", alloc_len);
  return relids;
}

/** Free an array of relids. */
export function ReorderBufferFreeRelids(rb: ReorderBuffer, relids: Arr<Oid>): void {
  pfree(typed(relids, "u32"));
}

/**
 * Return the ReorderBufferTXN from the given buffer, specified by Xid.
 * If create is true, and a transaction doesn't already exist, create it
 * (with the given LSN, and as top transaction if that's specified);
 * when this happens, is_new is set to true.
 */
export function ReorderBufferTXNByXid(rb: ReorderBuffer, xid_in: TransactionId, create: boolean, is_new: Arr<boolean>, lsn: XLogRecPtr, create_as_top: boolean): ReorderBufferTXN {
  const xid = scalarBox("u32", xid_in);
  let txn: ReorderBufferTXN = null;
  let ent: ReorderBufferTXNByIdEnt = null;
  const found = [false];
  // Check the one-entry lookup cache first
  if (rb.by_txn_last_xid !== 0 && rb.by_txn_last_xid === xid[0]) {
    txn = rb.by_txn_last_txn;
    if (txn !== null) {
      // found it, and it's valid
      if (is_new) {
        is_new[0] = false;
      }
      return txn;
    }
    // cached as non-existent, and asked not to create? Then nothing else
    // to do.
    if (!create) {
      return null;
    }
    // otherwise fall through to create it
  }
  // If the cache wasn't hit or it yielded a "does-not-exist" and we want to
  // create an entry.
  // search the lookup table
  ent = hash_search(rb.by_txn, typed(xid, "u32"), (create ? HASH_ENTER : HASH_FIND) >>> 0, found);
  if (found[0]) {
    txn = ent.txn;
  } else if (create) {
    // initialize the new entry, if creation was requested
    ent.txn = ReorderBufferAllocTXN(rb);
    ent.txn.xid = xid[0];
    txn = ent.txn;
    txn.first_lsn = lsn;
    txn.restart_decoding_lsn = rb.current_restart_decoding_lsn;
    if (create_as_top) {
      dlist_push_tail(rb.toplevel_by_lsn, txn.node);
      AssertTXNLsnOrder(rb);
    }
  } else {
    txn = null; // not found and not asked to create
  }
  // update cache
  rb.by_txn_last_xid = xid[0];
  rb.by_txn_last_txn = txn;
  if (is_new) {
    is_new[0] = !found[0];
  }
  return txn;
}

/**
 * Record the partial change for the streaming of in-progress transactions.  We
 * can stream only complete changes so if we have a partial change like toast
 * table insert or speculative insert then we mark such a 'txn' so that it
 * can't be streamed.  We also ensure that if the changes in such a 'txn' can
 * be streamed and are above logical_decoding_work_mem threshold then we stream
 * them as soon as we have a complete change.
 */
export function ReorderBufferProcessPartialChange(rb: ReorderBuffer, txn: ReorderBufferTXN, change: ReorderBufferChange, toast_insert: boolean): void {
  let toptxn: ReorderBufferTXN = null;
  // The partial changes need to be processed only while streaming
  // in-progress transactions.
  if (!ReorderBufferCanStream(rb)) {
    return;
  }
  // Get the top transaction.
  toptxn = txn.toptxn !== null ? txn.toptxn : txn;
  // Indicate a partial change for toast inserts.  The change will be
  // considered as complete once we get the insert or update on the main
  // table and we are sure that the pending toast chunks are not required
  // anymore.
  //
  // If we allow streaming when there are pending toast chunks then such
  // chunks won't be released till the insert (multi_insert) is complete and
  // we expect the txn to have streamed all changes after streaming.  This
  // restriction is mainly to ensure the correctness of streamed
  // transactions and it doesn't seem worth uplifting such a restriction
  // just to allow this case because anyway we will stream the transaction
  // once such an insert is complete.
  if (toast_insert) {
    toptxn.txn_flags = (toptxn.txn_flags | RBTXN_HAS_PARTIAL_CHANGE) >>> 0;
  } else if ((toptxn.txn_flags & 0x20) !== 0 && (change.action === REORDER_BUFFER_CHANGE_INSERT || change.action === REORDER_BUFFER_CHANGE_UPDATE || change.action === REORDER_BUFFER_CHANGE_INTERNAL_SPEC_INSERT) && change.data.tp.clear_toast_afterwards) {
    toptxn.txn_flags = (toptxn.txn_flags & 4294967263) >>> 0;
  }
  // Indicate a partial change for speculative inserts.  The change will be
  // considered as complete once we get the speculative confirm or abort
  // token.
  if (change.action === REORDER_BUFFER_CHANGE_INTERNAL_SPEC_INSERT) {
    toptxn.txn_flags = (toptxn.txn_flags | RBTXN_HAS_PARTIAL_CHANGE) >>> 0;
  } else if ((toptxn.txn_flags & 0x20) !== 0 && (change.action === REORDER_BUFFER_CHANGE_INTERNAL_SPEC_CONFIRM || change.action === REORDER_BUFFER_CHANGE_INTERNAL_SPEC_ABORT)) {
    toptxn.txn_flags = (toptxn.txn_flags & 4294967263) >>> 0;
  }
  // Stream the transaction if it is serialized before and the changes are
  // now complete in the top-level transaction.
  //
  // The reason for doing the streaming of such a transaction as soon as we
  // get the complete change for it is that previously it would have reached
  // the memory threshold and wouldn't get streamed because of incomplete
  // changes.  Delaying such transactions would increase apply lag for them.
  if (ReorderBufferCanStartStreaming(rb) && !((toptxn.txn_flags & 0x20) !== 0) && (txn.txn_flags & 0x4) !== 0 && (toptxn.txn_flags & 0x100) !== 0) {
    ReorderBufferStreamTXN(rb, toptxn);
  }
}

/**
 * Queue a change into a transaction so it can be replayed upon commit or will be
 * streamed when we reach logical_decoding_work_mem threshold.
 */
export function ReorderBufferQueueChange(rb: ReorderBuffer, xid: TransactionId, lsn: XLogRecPtr, change: ReorderBufferChange, toast_insert: boolean): void {
  let txn: ReorderBufferTXN = null;
  txn = ReorderBufferTXNByXid(rb, xid, true, null, lsn, true);
  // If we have detected that the transaction is aborted while streaming the
  // previous changes or by checking its CLOG, there is no point in
  // collecting further changes for it.
  if ((txn.txn_flags & 0x800) !== 0) {
    // We don't need to update memory accounting for this change as we
    // have not added it to the queue yet.
    ReorderBufferFreeChange(rb, change, false);
    return;
  }
  // The changes that are sent downstream are considered streamable.  We
  // remember such transactions so that only those will later be considered
  // for streaming.
  if (change.action === REORDER_BUFFER_CHANGE_INSERT || change.action === REORDER_BUFFER_CHANGE_UPDATE || change.action === REORDER_BUFFER_CHANGE_DELETE || change.action === REORDER_BUFFER_CHANGE_INTERNAL_SPEC_INSERT || change.action === REORDER_BUFFER_CHANGE_TRUNCATE || change.action === REORDER_BUFFER_CHANGE_MESSAGE) {
    const toptxn: ReorderBufferTXN = txn.toptxn !== null ? txn.toptxn : txn;
    toptxn.txn_flags = (toptxn.txn_flags | RBTXN_HAS_STREAMABLE_CHANGE) >>> 0;
  }
  change.lsn = lsn;
  change.txn = txn;
  dlist_push_tail(txn.changes, change.node);
  txn.nentries++;
  txn.nentries_mem++;
  // update memory accounting information
  ReorderBufferChangeMemoryUpdate(rb, change, null, true, ReorderBufferChangeSize(change));
  // process partial change
  ReorderBufferProcessPartialChange(rb, txn, change, toast_insert);
  // check the memory limits and evict something if needed
  ReorderBufferCheckMemoryLimit(rb);
}

/**
 * A transactional message is queued to be processed upon commit and a
 * non-transactional message gets processed immediately.
 */
export function ReorderBufferQueueMessage(rb: ReorderBuffer, xid: TransactionId, snap: SnapshotData, lsn: XLogRecPtr, transactional: boolean, prefix: Ptr, message_size: number, message: Ptr): void {
  if (transactional) {
    let oldcontext: MemoryContextData = null;
    let change: ReorderBufferChange = null;
    // We don't expect snapshots for transactional changes - we'll use the
    // snapshot derived later during apply (unless the change gets
    // skipped).
    oldcontext = MemoryContextSwitchTo(rb.context);
    change = ReorderBufferAllocChange(rb);
    change.action = REORDER_BUFFER_CHANGE_MESSAGE;
    change.data.msg.prefix = pstrdup(prefix);
    change.data.msg.message_size = message_size;
    change.data.msg.message = palloc(message_size);
    memcpy(change.data.msg.message, message, message_size);
    ReorderBufferQueueChange(rb, xid, lsn, change, false);
    MemoryContextSwitchTo(oldcontext);
  } else {
    let txn: ReorderBufferTXN = null;
    const snapshot_now: SnapshotData = snap;
    // Non-transactional changes require a valid snapshot.
    if (xid !== InvalidTransactionId) {
      txn = ReorderBufferTXNByXid(rb, xid, true, null, lsn, true);
    }
    // setup snapshot to allow catalog access
    SetupHistoricSnapshot(snapshot_now, null);
    const $ctx1 = tryStart();
    try {
      {
        rb.message(rb, txn, lsn, false, prefix, message_size, message);
        TeardownHistoricSnapshot(false);
      }
    } catch ($e) {
      catchError($e, $ctx1);
      {
        TeardownHistoricSnapshot(true);
        throw rethrow();
      }
    }
    tryEnd($ctx1);
  }
}

/**
 * AssertTXNLsnOrder
 *   Verify LSN ordering of transaction lists in the reorderbuffer
 *
 * Other LSN-related invariants are checked too.
 *
 * No-op if assertions are not in use.
 */
export function AssertTXNLsnOrder(rb: ReorderBuffer): void {

}

/**
 * AssertChangeLsnOrder
 *
 * Check ordering of changes in the (sub)transaction.
 */
export function AssertChangeLsnOrder(txn: ReorderBufferTXN): void {

}

/**
 * ReorderBufferGetOldestTXN
 *   Return oldest transaction in reorderbuffer
 */
export function ReorderBufferGetOldestTXN(rb: ReorderBuffer): ReorderBufferTXN {
  let txn: ReorderBufferTXN = null;
  AssertTXNLsnOrder(rb);
  if (dlist_is_empty(rb.toplevel_by_lsn)) {
    return null;
  }
  txn = containerOf(dlist_head_node(rb.toplevel_by_lsn), ReorderBufferTXN, 256);
  return txn;
}

/**
 * ReorderBufferGetOldestXmin
 *   Return oldest Xmin in reorderbuffer
 *
 * Returns oldest possibly running Xid from the point of view of snapshots
 * used in the transactions kept by reorderbuffer, or InvalidTransactionId if
 * there are none.
 *
 * Since snapshots are assigned monotonically, this equals the Xmin of the
 * base snapshot with minimal base_snapshot_lsn.
 */
export function ReorderBufferGetOldestXmin(rb: ReorderBuffer): TransactionId {
  let txn: ReorderBufferTXN = null;
  AssertTXNLsnOrder(rb);
  if (dlist_is_empty(rb.txns_by_base_snapshot_lsn)) {
    return InvalidTransactionId;
  }
  txn = containerOf(dlist_head_node(rb.txns_by_base_snapshot_lsn), ReorderBufferTXN, 104);
  return txn.base_snapshot.xmin;
}

export function ReorderBufferSetRestartPoint(rb: ReorderBuffer, ptr: XLogRecPtr): void {
  rb.current_restart_decoding_lsn = ptr;
}

/**
 * ReorderBufferAssignChild
 *
 * Make note that we know that subxid is a subtransaction of xid, seen as of
 * the given lsn.
 */
export function ReorderBufferAssignChild(rb: ReorderBuffer, xid: TransactionId, subxid: TransactionId, lsn: XLogRecPtr): void {
  let txn: ReorderBufferTXN = null;
  let subtxn: ReorderBufferTXN = null;
  const new_top = [false];
  const new_sub = [false];
  txn = ReorderBufferTXNByXid(rb, xid, true, new_top, lsn, true);
  subtxn = ReorderBufferTXNByXid(rb, subxid, true, new_sub, lsn, false);
  if (!new_sub[0]) {
    if ((subtxn.txn_flags & 0x2) !== 0) {
      // already associated, nothing to do
      return;
    } else {
      // We already saw this transaction, but initially added it to the
      // list of top-level txns.  Now that we know it's not top-level,
      // remove it from there.
      dlist_delete(subtxn.node);
    }
  }
  subtxn.txn_flags = (subtxn.txn_flags | RBTXN_IS_SUBXACT) >>> 0;
  subtxn.toplevel_xid = xid;
  // set the reference to top-level transaction
  subtxn.toptxn = txn;
  // add to subtransaction list
  dlist_push_tail(txn.subtxns, subtxn.node);
  txn.nsubtxns = (txn.nsubtxns + 1) >>> 0;
  // Possibly transfer the subtxn's snapshot to its top-level txn.
  ReorderBufferTransferSnapToParent(txn, subtxn);
  // Verify LSN-ordering invariant
  AssertTXNLsnOrder(rb);
}

/**
 * ReorderBufferTransferSnapToParent
 *   Transfer base snapshot from subtxn to top-level txn, if needed
 *
 * This is done if the top-level txn doesn't have a base snapshot, or if the
 * subtxn's base snapshot has an earlier LSN than the top-level txn's base
 * snapshot's LSN.  This can happen if there are no changes in the toplevel
 * txn but there are some in the subtxn, or the first change in subtxn has
 * earlier LSN than first change in the top-level txn and we learned about
 * their kinship only now.
 *
 * The subtransaction's snapshot is cleared regardless of the transfer
 * happening, since it's not needed anymore in either case.
 *
 * We do this as soon as we become aware of their kinship, to avoid queueing
 * extra snapshots to txns known-as-subtxns -- only top-level txns will
 * receive further snapshots.
 */
export function ReorderBufferTransferSnapToParent(txn: ReorderBufferTXN, subtxn: ReorderBufferTXN): void {
  if (subtxn.base_snapshot !== null) {
    if (txn.base_snapshot === null || subtxn.base_snapshot_lsn < txn.base_snapshot_lsn) {
      // If the toplevel transaction already has a base snapshot but
      // it's newer than the subxact's, purge it.
      if (txn.base_snapshot !== null) {
        SnapBuildSnapDecRefcount(txn.base_snapshot);
        dlist_delete(txn.base_snapshot_node);
      }
      // The snapshot is now the top transaction's; transfer it, and
      // adjust the list position of the top transaction in the list by
      // moving it to where the subtransaction is.
      txn.base_snapshot = subtxn.base_snapshot;
      txn.base_snapshot_lsn = subtxn.base_snapshot_lsn;
      dlist_insert_before(subtxn.base_snapshot_node, txn.base_snapshot_node);
      // The subtransaction doesn't have a snapshot anymore (so it
      // mustn't be in the list.)
      subtxn.base_snapshot = null;
      subtxn.base_snapshot_lsn = InvalidXLogRecPtr;
      dlist_delete(subtxn.base_snapshot_node);
    } else {
      // Base snap of toplevel is fine, so subxact's is not needed
      SnapBuildSnapDecRefcount(subtxn.base_snapshot);
      dlist_delete(subtxn.base_snapshot_node);
      subtxn.base_snapshot = null;
      subtxn.base_snapshot_lsn = InvalidXLogRecPtr;
    }
  }
}

/**
 * Associate a subtransaction with its toplevel transaction at commit
 * time. There may be no further changes added after this.
 */
export function ReorderBufferCommitChild(rb: ReorderBuffer, xid: TransactionId, subxid: TransactionId, commit_lsn: XLogRecPtr, end_lsn: XLogRecPtr): void {
  let subtxn: ReorderBufferTXN = null;
  subtxn = ReorderBufferTXNByXid(rb, subxid, false, null, InvalidXLogRecPtr, false);
  // No need to do anything if that subtxn didn't contain any changes
  if (subtxn === null) {
    return;
  }
  subtxn.final_lsn = commit_lsn;
  subtxn.end_lsn = end_lsn;
  // Assign this subxact as a child of the toplevel xact (no-op if already
  // done.)
  ReorderBufferAssignChild(rb, xid, subxid, InvalidXLogRecPtr);
}

// Support for efficiently iterating over a transaction's and its
// subtransactions' changes.
//
// We do by doing a k-way merge between transactions/subtransactions. For that
// we model the current heads of the different transactions as a binary heap
// so we easily know which (sub-)transaction has the change with the smallest
// lsn next.
//
// We assume the changes in individual transactions are already sorted by LSN.

/** Binary heap comparison function. */
export function ReorderBufferIterCompare(a: Datum, b: Datum, arg: any): number {
  const state_: ReorderBufferIterTXNState = arg;
  const pos_a: XLogRecPtr = state_.entries[DatumGetInt32(a)].lsn;
  const pos_b: XLogRecPtr = state_.entries[DatumGetInt32(b)].lsn;
  if (pos_a < pos_b) {
    return 1;
  } else if (pos_a === pos_b) {
    return 0;
  }
  return -1;
}

/**
 * Allocate & initialize an iterator which iterates in lsn order over a
 * transaction and all its subtransactions.
 *
 * Note: The iterator state is returned through iter_state parameter rather
 * than the function's return value.  This is because the state gets cleaned up
 * in a PG_CATCH block in the caller, so we want to make sure the caller gets
 * back the state even if this function throws an exception.
 */
export function ReorderBufferIterTXNInit(rb: ReorderBuffer, txn: ReorderBufferTXN, iter_state: Arr<ReorderBufferIterTXNState>): void {
  let nr_txns: number = 0;
  let state_: ReorderBufferIterTXNState = null;
  let off: number = 0;
  iter_state[0] = null;
  // Check ordering of changes in the toplevel transaction.
  AssertChangeLsnOrder(txn);
  // Calculate the size of our heap: one element for every transaction that
  // contains changes.  (Besides the transactions already in the reorder
  // buffer, we count the one we were directly passed.)
  if (txn.nentries > 0n) {
    nr_txns++;
  }
  const cur_txn_i = new dlist_iter();
  for (cur_txn_i.end = txn.subtxns, cur_txn_i.cur = cur_txn_i.end.next ? cur_txn_i.end.next : cur_txn_i.end; !samePtr(cur_txn_i.cur, cur_txn_i.end); cur_txn_i.cur = cur_txn_i.cur.next) {
    let cur_txn: ReorderBufferTXN = null;
    cur_txn = containerOf(cur_txn_i.cur, ReorderBufferTXN, 256);
    // Check ordering of changes in this subtransaction.
    AssertChangeLsnOrder(cur_txn);
    if (cur_txn.nentries > 0n) {
      nr_txns++;
    }
  }
  // allocate iteration state
  state_ = allocOf(ReorderBufferIterTXNState, ReorderBufferIterTXNState.$size + ReorderBufferIterTXNEntry.$size * nr_txns);
  state_.nr_txns = nr_txns;
  dlist_init(state_.old_change);
  for (off = 0; off < state_.nr_txns; off++) {
    state_.entries[off].file.vfd = -1;
    state_.entries[off].segno = 0;
  }
  // allocate heap
  state_.heap = binaryheap_allocate(state_.nr_txns | 0, ReorderBufferIterCompare, state_);
  // Now that the state fields are initialized, it is safe to return it.
  iter_state[0] = state_;
  // Now insert items into the binary heap, in an unordered fashion.  (We
  // will run a heap assembly step at the end; this is more efficient.)
  off = 0;
  // add toplevel transaction if it contains changes
  if (txn.nentries > 0n) {
    let cur_change: ReorderBufferChange = null;
    if ((txn.txn_flags & 0x4) !== 0) {
      // serialize remaining changes
      ReorderBufferSerializeTXN(rb, txn);
      ReorderBufferRestoreChanges(rb, txn, state_.entries[off].file, state_.entries[off].segno$);
    }
    cur_change = containerOf(dlist_head_node(txn.changes), ReorderBufferChange, 72);
    state_.entries[off].lsn = cur_change.lsn;
    state_.entries[off].change = cur_change;
    state_.entries[off].txn = txn;
    binaryheap_add_unordered(state_.heap, Int32GetDatum(off++));
  }
  // add subtransactions if they contain changes
  for (cur_txn_i.end = txn.subtxns, cur_txn_i.cur = cur_txn_i.end.next ? cur_txn_i.end.next : cur_txn_i.end; !samePtr(cur_txn_i.cur, cur_txn_i.end); cur_txn_i.cur = cur_txn_i.cur.next) {
    let cur_txn: ReorderBufferTXN = null;
    cur_txn = containerOf(cur_txn_i.cur, ReorderBufferTXN, 256);
    if (cur_txn.nentries > 0n) {
      let cur_change: ReorderBufferChange = null;
      if ((cur_txn.txn_flags & 0x4) !== 0) {
        // serialize remaining changes
        ReorderBufferSerializeTXN(rb, cur_txn);
        ReorderBufferRestoreChanges(rb, cur_txn, state_.entries[off].file, state_.entries[off].segno$);
      }
      cur_change = containerOf(dlist_head_node(cur_txn.changes), ReorderBufferChange, 72);
      state_.entries[off].lsn = cur_change.lsn;
      state_.entries[off].change = cur_change;
      state_.entries[off].txn = cur_txn;
      binaryheap_add_unordered(state_.heap, Int32GetDatum(off++));
    }
  }
  // assemble a valid binary heap
  binaryheap_build(state_.heap);
}

/**
 * Return the next change when iterating over a transaction and its
 * subtransactions.
 *
 * Returns NULL when no further changes exist.
 */
export function ReorderBufferIterTXNNext(rb: ReorderBuffer, state_: ReorderBufferIterTXNState): ReorderBufferChange {
  let change: ReorderBufferChange = null;
  let entry: ReorderBufferIterTXNEntry = null;
  let off: number = 0;
  // nothing there anymore
  if (state_.heap.bh_size === 0) {
    return null;
  }
  off = DatumGetInt32(binaryheap_first(state_.heap));
  entry = state_.entries[off];
  // free memory we might have "leaked" in the previous *Next call
  if (!dlist_is_empty(state_.old_change)) {
    change = containerOf(dlist_pop_head_node(state_.old_change), ReorderBufferChange, 72);
    ReorderBufferFreeChange(rb, change, true);
  }
  change = entry.change;
  // update heap with information about which transaction has the next
  // relevant change in LSN order
  // there are in-memory changes
  if (dlist_has_next(entry.txn.changes, entry.change.node)) {
    const next: dlist_node = dlist_next_node(entry.txn.changes, change.node);
    const next_change: ReorderBufferChange = containerOf(next, ReorderBufferChange, 72);
    // txn stays the same
    state_.entries[off].lsn = next_change.lsn;
    state_.entries[off].change = next_change;
    binaryheap_replace_first(state_.heap, Int32GetDatum(off));
    return change;
  }
  // try to load changes from disk
  if (entry.txn.nentries !== entry.txn.nentries_mem) {
    // Ugly: restoring changes will reuse *Change records, thus delete the
    // current one from the per-tx list and only free in the next call.
    dlist_delete(change.node);
    dlist_push_tail(state_.old_change, change.node);
    // Update the total bytes processed by the txn for which we are
    // releasing the current set of changes and restoring the new set of
    // changes.
    rb.totalBytes = BigInt.asIntN(64, BigInt.asUintN(64, rb.totalBytes + BigInt(entry.txn.size)));
    if (ReorderBufferRestoreChanges(rb, entry.txn, entry.file, state_.entries[off].segno$)) {
      // successfully restored changes from disk
      const next_change: ReorderBufferChange = containerOf(dlist_head_node(entry.txn.changes), ReorderBufferChange, 72);
      elog(13, $c, 1483, 'ReorderBufferIterTXNNext')?.("restored %u/%u changes from disk", Number(BigInt.asUintN(32, entry.txn.nentries_mem)), Number(BigInt.asUintN(32, entry.txn.nentries)));
      // txn stays the same
      state_.entries[off].lsn = next_change.lsn;
      state_.entries[off].change = next_change;
      binaryheap_replace_first(state_.heap, Int32GetDatum(off));
      return change;
    }
  }
  // ok, no changes there anymore, remove
  binaryheap_remove_first(state_.heap);
  return change;
}

/** Deallocate the iterator */
export function ReorderBufferIterTXNFinish(rb: ReorderBuffer, state_: ReorderBufferIterTXNState): void {
  let off: number = 0;
  for (off = 0; off < state_.nr_txns; off++) {
    if (state_.entries[off].file.vfd !== -1) {
      FileClose(state_.entries[off].file.vfd);
    }
  }
  // free memory we might have "leaked" in the last *Next call
  if (!dlist_is_empty(state_.old_change)) {
    let change: ReorderBufferChange = null;
    change = containerOf(dlist_pop_head_node(state_.old_change), ReorderBufferChange, 72);
    ReorderBufferFreeChange(rb, change, true);
  }
  binaryheap_free(state_.heap);
  pfree(state_);
}

/**
 * Cleanup the contents of a transaction, usually after the transaction
 * committed or aborted.
 */
export function ReorderBufferCleanupTXN(rb: ReorderBuffer, txn: ReorderBufferTXN): void {
  const found = [false];
  let mem_freed: number = 0;
  const iter = new dlist_mutable_iter();
  // cleanup subtransactions & their changes
  for (iter.end = txn.subtxns, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    let subtxn: ReorderBufferTXN = null;
    subtxn = containerOf(iter.cur, ReorderBufferTXN, 256);
    // Subtransactions are always associated to the toplevel TXN, even if
    // they originally were happening inside another subtxn, so we won't
    // ever recurse more than one level deep here.
    ReorderBufferCleanupTXN(rb, subtxn);
  }
  // cleanup changes in the txn
  for (iter.end = txn.changes, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    let change: ReorderBufferChange = null;
    change = containerOf(iter.cur, ReorderBufferChange, 72);
    // Check we're not mixing changes from different transactions.
    // Instead of updating the memory counter for individual changes, we
    // sum up the size of memory to free so we can update the memory
    // counter all together below. This saves costs of maintaining the
    // max-heap.
    mem_freed += ReorderBufferChangeSize(change);
    ReorderBufferFreeChange(rb, change, false);
  }
  // Update the memory counter
  ReorderBufferChangeMemoryUpdate(rb, null, txn, false, mem_freed);
  // Cleanup the tuplecids we stored for decoding catalog snapshot access.
  // They are always stored in the toplevel transaction.
  for (iter.end = txn.tuplecids, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    let change: ReorderBufferChange = null;
    change = containerOf(iter.cur, ReorderBufferChange, 72);
    // Check we're not mixing changes from different transactions.
    ReorderBufferFreeChange(rb, change, true);
  }
  // Cleanup the base snapshot, if set.
  if (txn.base_snapshot !== null) {
    SnapBuildSnapDecRefcount(txn.base_snapshot);
    dlist_delete(txn.base_snapshot_node);
  }
  // Cleanup the snapshot for the last streamed run.
  if (txn.snapshot_now !== null) {
    ReorderBufferFreeSnap(rb, txn.snapshot_now);
  }
  // Remove TXN from its containing lists.
  //
  // Note: if txn is known as subxact, we are deleting the TXN from its
  // parent's list of known subxacts; this leaves the parent's nsubxacts
  // count too high, but we don't care.  Otherwise, we are deleting the TXN
  // from the LSN-ordered list of toplevel TXNs. We remove the TXN from the
  // list of catalog modifying transactions as well.
  dlist_delete(txn.node);
  if ((txn.txn_flags & 0x1) !== 0) {
    dclist_delete_from(rb.catchange_txns, txn.catchange_node);
  }
  // now remove reference from buffer
  hash_search(rb.by_txn, typed(txn.xid$, "u32"), HASH_REMOVE, found);
  // remove entries spilled to disk
  if ((txn.txn_flags & 0x4) !== 0) {
    ReorderBufferRestoreCleanup(rb, txn);
  }
  // deallocate
  ReorderBufferFreeTXN(rb, txn);
}

/**
 * Discard changes from a transaction (and subtransactions), either after
 * streaming, decoding them at PREPARE, or detecting the transaction abort.
 * Keep the remaining info - transactions, tuplecids, invalidations and
 * snapshots.
 *
 * We additionally remove tuplecids after decoding the transaction at prepare
 * time as we only need to perform invalidation at rollback or commit prepared.
 *
 * 'txn_prepared' indicates that we have decoded the transaction at prepare
 * time.
 */
export function ReorderBufferTruncateTXN(rb: ReorderBuffer, txn: ReorderBufferTXN, txn_prepared: boolean): void {
  let mem_freed: number = 0;
  const iter = new dlist_mutable_iter();
  // cleanup subtransactions & their changes
  for (iter.end = txn.subtxns, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    let subtxn: ReorderBufferTXN = null;
    subtxn = containerOf(iter.cur, ReorderBufferTXN, 256);
    // Subtransactions are always associated to the toplevel TXN, even if
    // they originally were happening inside another subtxn, so we won't
    // ever recurse more than one level deep here.
    ReorderBufferMaybeMarkTXNStreamed(rb, subtxn);
    ReorderBufferTruncateTXN(rb, subtxn, txn_prepared);
  }
  // cleanup changes in the txn
  for (iter.end = txn.changes, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    let change: ReorderBufferChange = null;
    change = containerOf(iter.cur, ReorderBufferChange, 72);
    // Check we're not mixing changes from different transactions.
    // remove the change from its containing list
    dlist_delete(change.node);
    // Instead of updating the memory counter for individual changes, we
    // sum up the size of memory to free so we can update the memory
    // counter all together below. This saves costs of maintaining the
    // max-heap.
    mem_freed += ReorderBufferChangeSize(change);
    ReorderBufferFreeChange(rb, change, false);
  }
  // Update the memory counter
  ReorderBufferChangeMemoryUpdate(rb, null, txn, false, mem_freed);
  if (txn_prepared) {
    // If this is a prepared txn, cleanup the tuplecids we stored for
    // decoding catalog snapshot access. They are always stored in the
    // toplevel transaction.
    for (iter.end = txn.tuplecids, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
      let change: ReorderBufferChange = null;
      change = containerOf(iter.cur, ReorderBufferChange, 72);
      // Check we're not mixing changes from different transactions.
      // Remove the change from its containing list.
      dlist_delete(change.node);
      ReorderBufferFreeChange(rb, change, true);
    }
  }
  // Destroy the (relfilelocator, ctid) hashtable, so that we don't leak any
  // memory. We could also keep the hash table and update it with new ctid
  // values, but this seems simpler and good enough for now.
  if (txn.tuplecid_hash !== null) {
    hash_destroy(txn.tuplecid_hash);
    txn.tuplecid_hash = null;
  }
  // If this txn is serialized then clean the disk space.
  if ((txn.txn_flags & 0x4) !== 0) {
    ReorderBufferRestoreCleanup(rb, txn);
    txn.txn_flags = (txn.txn_flags & 4294967291) >>> 0;
    // We set this flag to indicate if the transaction is ever serialized.
    // We need this to accurately update the stats as otherwise the same
    // transaction can be counted as serialized multiple times.
    txn.txn_flags = (txn.txn_flags | RBTXN_IS_SERIALIZED_CLEAR) >>> 0;
  }
  // also reset the number of entries in the transaction
  txn.nentries_mem = 0n;
  txn.nentries = 0n;
}

/**
 * Check the transaction status by CLOG lookup and discard all changes if
 * the transaction is aborted. The transaction status is cached in
 * txn->txn_flags so we can skip future changes and avoid CLOG lookups on the
 * next call.
 *
 * Return true if the transaction is aborted, otherwise return false.
 *
 * When the 'debug_logical_replication_streaming' is set to "immediate", we
 * don't check the transaction status, meaning the caller will always process
 * this transaction.
 */
export function ReorderBufferCheckAndTruncateAbortedTXN(rb: ReorderBuffer, txn: ReorderBufferTXN): boolean {
  // Quick return for regression tests
  if (debug_logical_replication_streaming === DEBUG_LOGICAL_REP_STREAMING_IMMEDIATE) {
    return false;
  }
  // Quick return if the transaction status is already known.
  if ((txn.txn_flags & 0x400) !== 0) {
    return false;
  }
  if ((txn.txn_flags & 0x800) !== 0) {
    // Already-aborted transactions should not have any changes
    return true;
  }
  // Otherwise, check the transaction status using CLOG lookup
  if (TransactionIdIsInProgress(txn.xid)) {
    return false;
  }
  if (TransactionIdDidCommit(txn.xid)) {
    // Remember the transaction is committed so that we can skip CLOG
    // check next time, avoiding the pressure on CLOG lookup.
    txn.txn_flags = (txn.txn_flags | RBTXN_IS_COMMITTED) >>> 0;
    return false;
  }
  // The transaction aborted. We discard both the changes collected so far
  // and the toast reconstruction data. The full cleanup will happen as part
  // of decoding ABORT record of this transaction.
  ReorderBufferTruncateTXN(rb, txn, (txn.txn_flags & 0x40) !== 0);
  ReorderBufferToastReset(rb, txn);
  // All changes should be discarded
  // Mark the transaction as aborted so we can ignore future changes of this
  // transaction.
  txn.txn_flags = (txn.txn_flags | RBTXN_IS_ABORTED) >>> 0;
  return true;
}

/**
 * Build a hash with a (relfilelocator, ctid) -> (cmin, cmax) mapping for use by
 * HeapTupleSatisfiesHistoricMVCC.
 */
export function ReorderBufferBuildTupleCidHash(rb: ReorderBuffer, txn: ReorderBufferTXN): void {
  if (!((txn.txn_flags & 0x1) !== 0) || dlist_is_empty(txn.tuplecids)) {
    return;
  }
  const hash_ctl = new HASHCTL();
  hash_ctl.keysize = ReorderBufferTupleCidKey.$size;
  hash_ctl.entrysize = sizeof(ReorderBufferTupleCidEnt), hash_ctl.$entry = ReorderBufferTupleCidEnt;
  hash_ctl.hcxt = rb.context;
  // create the hash with the exact number of to-be-stored tuplecids from
  // the start
  txn.tuplecid_hash = hash_create($("ReorderBufferTupleCid"), BigInt.asIntN(64, txn.ntuplecids), hash_ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
  const iter = new dlist_iter();
  for (iter.end = txn.tuplecids, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    let ent: ReorderBufferTupleCidEnt = null;
    const found = [false];
    let change: ReorderBufferChange = null;
    change = containerOf(iter.cur, ReorderBufferChange, 72);
    const key = new ReorderBufferTupleCidKey();
    // be careful about padding
    setPlain(key.rlocator, change.data.tuplecid.locator, 12);
    ItemPointerCopy(change.data.tuplecid.tid, key.tid);
    ent = hash_search(txn.tuplecid_hash, key, HASH_ENTER, found);
    if (!found[0]) {
      ent.cmin = change.data.tuplecid.cmin;
      ent.cmax = change.data.tuplecid.cmax;
      ent.combocid = change.data.tuplecid.combocid;
    } else {
      // Maybe we already saw this tuple before in this transaction, but
      // if so it must have the same cmin.
      // cmax may be initially invalid, but once set it can only grow,
      // and never become invalid again.
      ent.cmax = change.data.tuplecid.cmax;
    }
  }
}

/**
 * Copy a provided snapshot so we can modify it privately. This is needed so
 * that catalog modifying transactions can look into intermediate catalog
 * states.
 */
export function ReorderBufferCopySnap(rb: ReorderBuffer, orig_snap: SnapshotData, txn: ReorderBufferTXN, cid: CommandId): SnapshotData {
  let snap: SnapshotData = null;
  let i: number = 0;
  let size: number = 0;
  size = SnapshotData.$size + 4 * orig_snap.xcnt + 4 * ((txn.nsubtxns + 1) >>> 0);
  snap = allocSome(SnapshotData, size);
  snap.$set(orig_snap);
  snap.copied = true;
  snap.active_count = 1; // mark as active so nobody frees it
  snap.regd_count = 0;
  snap.xip = arrAt(rawAt(snap, 1), "u32");
  copyNumbers(snap.xip, 0, orig_snap.xip, 0, "u32", 4 * snap.xcnt);
  // snap->subxip contains all txids that belong to our transaction which we
  // need to check via cmin/cmax. That's why we store the toplevel
  // transaction in there as well.
  snap.subxip = subArr(snap.xip, snap.xcnt);
  snap.subxip[i++] = txn.xid;
  // txn->nsubtxns isn't decreased when subtransactions abort, so count
  // manually. Since it's an upper boundary it is safe to use it for the
  // allocation above.
  snap.subxcnt = 1;
  const iter = new dlist_iter();
  for (iter.end = txn.subtxns, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    let sub_txn: ReorderBufferTXN = null;
    sub_txn = containerOf(iter.cur, ReorderBufferTXN, 256);
    snap.subxip[i++] = sub_txn.xid;
    snap.subxcnt++;
  }
  // sort so we can bsearch() later
  pg_qsort(typed(snap.subxip, "u32"), snap.subxcnt, 4, xidComparator);
  // store the specified current CommandId
  snap.curcid = cid;
  return snap;
}

/** Free a previously ReorderBufferCopySnap'ed snapshot */
export function ReorderBufferFreeSnap(rb: ReorderBuffer, snap: SnapshotData): void {
  if (snap.copied) {
    pfree(snap);
  } else {
    SnapBuildSnapDecRefcount(snap);
  }
}

/**
 * If the transaction was (partially) streamed, we need to prepare or commit
 * it in a 'streamed' way.  That is, we first stream the remaining part of the
 * transaction, and then invoke stream_prepare or stream_commit message as per
 * the case.
 */
export function ReorderBufferStreamCommit(rb: ReorderBuffer, txn: ReorderBufferTXN): void {
  // we should only call this for previously streamed transactions
  ReorderBufferStreamTXN(rb, txn);
  if ((txn.txn_flags & 0x40) !== 0) {
    // Note, we send stream prepare even if a concurrent abort is
    // detected. See DecodePrepare for more information.
    rb.stream_prepare(rb, txn, txn.final_lsn);
    txn.txn_flags = (txn.txn_flags | RBTXN_SENT_PREPARE) >>> 0;
    // This is a PREPARED transaction, part of a two-phase commit. The
    // full cleanup will happen as part of the COMMIT PREPAREDs, so now
    // just truncate txn by removing changes and tuplecids.
    ReorderBufferTruncateTXN(rb, txn, true);
    // Reset the CheckXidAlive
    set_CheckXidAlive(InvalidTransactionId);
  } else {
    rb.stream_commit(rb, txn, txn.final_lsn);
    ReorderBufferCleanupTXN(rb, txn);
  }
}

/**
 * Set xid to detect concurrent aborts.
 *
 * While streaming an in-progress transaction or decoding a prepared
 * transaction there is a possibility that the (sub)transaction might get
 * aborted concurrently.  In such case if the (sub)transaction has catalog
 * update then we might decode the tuple using wrong catalog version.  For
 * example, suppose there is one catalog tuple with (xmin: 500, xmax: 0).  Now,
 * the transaction 501 updates the catalog tuple and after that we will have
 * two tuples (xmin: 500, xmax: 501) and (xmin: 501, xmax: 0).  Now, if 501 is
 * aborted and some other transaction say 502 updates the same catalog tuple
 * then the first tuple will be changed to (xmin: 500, xmax: 502).  So, the
 * problem is that when we try to decode the tuple inserted/updated in 501
 * after the catalog update, we will see the catalog tuple with (xmin: 500,
 * xmax: 502) as visible because it will consider that the tuple is deleted by
 * xid 502 which is not visible to our snapshot.  And when we will try to
 * decode with that catalog tuple, it can lead to a wrong result or a crash.
 * So, it is necessary to detect concurrent aborts to allow streaming of
 * in-progress transactions or decoding of prepared transactions.
 *
 * For detecting the concurrent abort we set CheckXidAlive to the current
 * (sub)transaction's xid for which this change belongs to.  And, during
 * catalog scan we can check the status of the xid and if it is aborted we will
 * report a specific error so that we can stop streaming current transaction
 * and discard the already streamed changes on such an error.  We might have
 * already streamed some of the changes for the aborted (sub)transaction, but
 * that is fine because when we decode the abort we will stream abort message
 * to truncate the changes in the subscriber. Similarly, for prepared
 * transactions, we stop decoding if concurrent abort is detected and then
 * rollback the changes when rollback prepared is encountered. See
 * DecodePrepare.
 */
export function SetupCheckXidLive(xid: TransactionId): void {
  // If the input transaction id is already set as a CheckXidAlive then
  // nothing to do.
  if (CheckXidAlive === xid) {
    return;
  }
  // setup CheckXidAlive if it's not committed yet.  We don't check if the
  // xid is aborted.  That will happen during catalog access.
  if (!TransactionIdDidCommit(xid)) {
    set_CheckXidAlive(xid);
  } else {
    set_CheckXidAlive(InvalidTransactionId);
  }
}

/** Helper function for ReorderBufferProcessTXN for applying change. */
export function ReorderBufferApplyChange(rb: ReorderBuffer, txn: ReorderBufferTXN, relation: RelationData, change: ReorderBufferChange, streaming: boolean): void {
  if (streaming) {
    rb.stream_change(rb, txn, relation, change);
  } else {
    rb.apply_change(rb, txn, relation, change);
  }
}

/** Helper function for ReorderBufferProcessTXN for applying the truncate. */
export function ReorderBufferApplyTruncate(rb: ReorderBuffer, txn: ReorderBufferTXN, nrelations: number, relations: Arr<RelationData>, change: ReorderBufferChange, streaming: boolean): void {
  if (streaming) {
    rb.stream_truncate(rb, txn, nrelations, relations, change);
  } else {
    rb.apply_truncate(rb, txn, nrelations, relations, change);
  }
}

/** Helper function for ReorderBufferProcessTXN for applying the message. */
export function ReorderBufferApplyMessage(rb: ReorderBuffer, txn: ReorderBufferTXN, change: ReorderBufferChange, streaming: boolean): void {
  if (streaming) {
    rb.stream_message(rb, txn, change.lsn, true, change.data.msg.prefix, change.data.msg.message_size, change.data.msg.message);
  } else {
    rb.message(rb, txn, change.lsn, true, change.data.msg.prefix, change.data.msg.message_size, change.data.msg.message);
  }
}

/**
 * Function to store the command id and snapshot at the end of the current
 * stream so that we can reuse the same while sending the next stream.
 */
export function ReorderBufferSaveTXNSnapshot(rb: ReorderBuffer, txn: ReorderBufferTXN, snapshot_now: SnapshotData, command_id: CommandId): void {
  txn.command_id = command_id;
  // Avoid copying if it's already copied.
  if (snapshot_now.copied) {
    txn.snapshot_now = snapshot_now;
  } else {
    txn.snapshot_now = ReorderBufferCopySnap(rb, snapshot_now, txn, command_id);
  }
}

/**
 * Mark the given transaction as streamed, if appropriate.
 *
 * A top-level transaction is always marked.  A subtransaction is marked
 * only when it has changes and its top-level transaction is already
 * marked as streamed.
 */
export function ReorderBufferMaybeMarkTXNStreamed(rb: ReorderBuffer, txn: ReorderBufferTXN): void {
  // The top-level transaction is marked as streamed always, even if it does
  // not contain any changes (that is, when all the changes are in
  // subtransactions).  The downstream always knows about it, since we send
  // its XID in every message.
  if (txn.toptxn === null) {
    // We only reach here when streaming is supported.
    txn.txn_flags = (txn.txn_flags | RBTXN_IS_STREAMED) >>> 0;
    return;
  }
  // A subtransaction is marked only when it has changes, and only when its
  // top-level transaction has already been marked as streamed.  We never
  // stream XIDs of empty subxacts, and we must not send an abort for an XID
  // the downstream has never heard of.
  if (txn.nentries_mem !== 0n && ((txn.toptxn !== null ? txn.toptxn : txn).txn_flags & 0x10) !== 0) {
    txn.txn_flags = (txn.txn_flags | RBTXN_IS_STREAMED) >>> 0;
  }
}

/**
 * Helper function for ReorderBufferProcessTXN to handle the concurrent
 * abort of the streaming transaction.  This resets the TXN such that it
 * can be used to stream the remaining data of transaction being processed.
 * This can happen when the subtransaction is aborted and we still want to
 * continue processing the main or other subtransactions data.
 */
export function ReorderBufferResetTXN(rb: ReorderBuffer, txn: ReorderBufferTXN, snapshot_now: SnapshotData, command_id: CommandId, last_lsn: XLogRecPtr): void {
  // Discard the changes that we just streamed
  ReorderBufferTruncateTXN(rb, txn, (txn.txn_flags & 0x40) !== 0);
  // Free all resources allocated for toast reconstruction
  ReorderBufferToastReset(rb, txn);
  // For the streaming case, stop the stream and remember the command ID and
  // snapshot for the streaming run.
  if ((txn.txn_flags & 0x10) !== 0) {
    rb.stream_stop(rb, txn, last_lsn);
    ReorderBufferSaveTXNSnapshot(rb, txn, snapshot_now, command_id);
  }
  // All changes must be deallocated
}

/**
 * Helper function for ReorderBufferReplay and ReorderBufferStreamTXN.
 *
 * Send data of a transaction (and its subtransactions) to the
 * output plugin. We iterate over the top and subtransactions (using a k-way
 * merge) and replay the changes in lsn order.
 *
 * If streaming is true then data will be sent using stream API.
 *
 * Note: "volatile" markers on some parameters are to avoid trouble with
 * PG_TRY inside the function.
 */
export function ReorderBufferProcessTXN(rb: ReorderBuffer, txn: ReorderBufferTXN, commit_lsn: XLogRecPtr, snapshot_now: SnapshotData, command_id: CommandId, streaming: boolean): void {
  let using_subtxn: boolean = false;
  const ccxt: MemoryContextData = CurrentMemoryContext;
  const cowner: ResourceOwnerData = CurrentResourceOwner;
  const iterstate = [null] as Arr<ReorderBufferIterTXNState>;
  let prev_lsn: XLogRecPtr = InvalidXLogRecPtr;
  let specinsert: ReorderBufferChange = null;
  let stream_started: boolean = false;
  let curtxn: ReorderBufferTXN = null;
  // build data to be able to lookup the CommandIds of catalog tuples
  ReorderBufferBuildTupleCidHash(rb, txn);
  // setup the initial snapshot
  SetupHistoricSnapshot(snapshot_now, txn.tuplecid_hash);
  // Decoding needs access to syscaches et al., which in turn use
  // heavyweight locks and such. Thus we need to have enough state around to
  // keep track of those.  The easiest way is to simply use a transaction
  // internally.  That also allows us to easily enforce that nothing writes
  // to the database by checking for xid assignments.
  //
  // When we're called via the SQL SRF there's already a transaction
  // started, so start an explicit subtransaction there.
  using_subtxn = IsTransactionOrTransactionBlock();
  const $ctx1 = tryStart();
  try {
    {
      let change: ReorderBufferChange = null;
      let changes_count: number = 0;
      // used to accumulate the number of
      // changes
      if (using_subtxn) {
        BeginInternalSubTransaction(streaming ? $("stream") : $("replay"));
      } else {
        StartTransactionCommand();
      }
      // We only need to send begin/begin-prepare for non-streamed
      // transactions.
      if (!streaming) {
        if ((txn.txn_flags & 0x40) !== 0) {
          rb.begin_prepare(rb, txn);
        } else {
          rb.begin(rb, txn);
        }
      }
      ReorderBufferIterTXNInit(rb, txn, iterstate);
      while ((change = ReorderBufferIterTXNNext(rb, iterstate[0])) !== null) {
        let relation: RelationData = null;
        let reloid: Oid = 0;
        CHECK_FOR_INTERRUPTS();
        // We can't call start stream callback before processing first
        // change.
        if (prev_lsn === 0) {
          if (streaming) {
            txn.origin_id = change.origin_id;
            rb.stream_start(rb, txn, change.lsn);
            stream_started = true;
          }
        }
        // Enforce correct ordering of changes, merged from multiple
        // subtransactions. The changes may have the same LSN due to
        // MULTI_INSERT xlog records.
        prev_lsn = change.lsn;
        // Set the current xid to detect concurrent aborts. This is
        // required for the cases when we decode the changes before the
        // COMMIT record is processed.
        if (streaming || (change.txn.txn_flags & 0x40) !== 0) {
          curtxn = change.txn;
          SetupCheckXidLive(curtxn.xid);
        }
        let $sw15: number | string = change.action;
        again: for (;;) {
          switch ($sw15) {
            case REORDER_BUFFER_CHANGE_INTERNAL_SPEC_CONFIRM:
              // Confirmation for speculative insertion arrived. Simply
              // use as a normal record. It'll be cleaned up at the end
              // of INSERT processing.
              if (specinsert === null) {
                throw elog(21, $c, 2324, 'ReorderBufferProcessTXN')("invalid ordering of speculative insertion changes");
              }
              change = specinsert;
              change.action = REORDER_BUFFER_CHANGE_INSERT;
              // intentionally fall through
            case REORDER_BUFFER_CHANGE_INSERT:
            case REORDER_BUFFER_CHANGE_UPDATE:
            case REORDER_BUFFER_CHANGE_DELETE:
              reloid = RelidByRelfilenumber(change.data.tp.rlocator.spcOid, change.data.tp.rlocator.relNumber);
              // Mapped catalog tuple without data, emitted while
              // catalog table was in the process of being rewritten. We
              // can fail to look up the relfilenumber, because the
              // relmapper has no "historic" view, in contrast to the
              // normal catalog during decoding. Thus repeated rewrites
              // can cause a lookup failure. That's OK because we do not
              // decode catalog changes anyway. Normally such tuples
              // would be skipped over below, but we can't identify
              // whether the table should be logically logged without
              // mapping the relfilenumber to the oid.
              if (reloid === InvalidOid && change.data.tp.newtuple === null && change.data.tp.oldtuple === null) {
                { $sw15 = "change_done"; continue again; }
              } else if (reloid === InvalidOid) {
                throw elog(21, $c, 2356, 'ReorderBufferProcessTXN')("could not map filenumber \"%s\" to relation OID", GetRelationPath(change.data.tp.rlocator.dbOid, change.data.tp.rlocator.spcOid, change.data.tp.rlocator.relNumber, -1, MAIN_FORKNUM).str);
              }
              relation = RelationIdGetRelation(reloid);
              if (relation === null) {
                throw elog(21, $c, 2363, 'ReorderBufferProcessTXN')("could not open relation with OID %u (for filenumber \"%s\")", reloid, GetRelationPath(change.data.tp.rlocator.dbOid, change.data.tp.rlocator.spcOid, change.data.tp.rlocator.relNumber, -1, MAIN_FORKNUM).str);
              }
              if (!((wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || relation.rd_createSubid === 0 && relation.rd_firstRelfilelocatorSubid === 0)) && relation.rd_rel.relkind !== 102 /* 'f' */ && !IsCatalogRelation(relation))) {
                { $sw15 = "change_done"; continue again; }
              }
              // Ignore temporary heaps created during DDL unless the
              // plugin has asked for them.
              if (relation.rd_rel.relrewrite !== 0 && !rb.output_rewrites) {
                { $sw15 = "change_done"; continue again; }
              }
              // For now ignore sequence changes entirely. Most of the
              // time they don't log changes using records we
              // understand, so it doesn't make sense to handle the few
              // cases we do.
              if (relation.rd_rel.relkind === RELKIND_SEQUENCE) {
                { $sw15 = "change_done"; continue again; }
              }
              // user-triggered change
              if (!IsToastRelation(relation)) {
                ReorderBufferToastReplace(rb, txn, relation, change);
                ReorderBufferApplyChange(rb, txn, relation, change, streaming);
                // Only clear reassembled toast chunks if we're sure
                // they're not required anymore. The creator of the
                // tuple tells us.
                if (change.data.tp.clear_toast_afterwards) {
                  ReorderBufferToastReset(rb, txn);
                }
              // we're not interested in toast deletions
              } else if (change.action === REORDER_BUFFER_CHANGE_INSERT) {
                // Need to reassemble the full toasted Datum in
                // memory, to ensure the chunks don't get reused till
                // we're done remove it from the list of this
                // transaction's changes. Otherwise it will get
                // freed/reused while restoring spooled data from
                // disk.
                dlist_delete(change.node);
                ReorderBufferToastAppendChunk(rb, txn, relation, change);
              }
            case "change_done":
              // If speculative insertion was confirmed, the record
              // isn't needed anymore.
              if (specinsert !== null) {
                ReorderBufferFreeChange(rb, specinsert, true);
                specinsert = null;
              }
              if (relation !== null) {
                RelationClose(relation);
                relation = null;
              }
              break;
            case REORDER_BUFFER_CHANGE_INTERNAL_SPEC_INSERT:
              // Speculative insertions are dealt with by delaying the
              // processing of the insert until the confirmation record
              // arrives. For that we simply unlink the record from the
              // chain, so it does not get freed/reused while restoring
              // spooled data from disk.
              //
              // This is safe in the face of concurrent catalog changes
              // because the relevant relation can't be changed between
              // speculative insertion and confirmation due to
              // CheckTableNotInUse() and locking.
              // Previous speculative insertion must be aborted
              // and memorize the pending insertion
              dlist_delete(change.node);
              specinsert = change;
              break;
            case REORDER_BUFFER_CHANGE_INTERNAL_SPEC_ABORT:
              // Abort for speculative insertion arrived. So cleanup the
              // specinsert tuple and toast hash.
              //
              // Note that we get the spec abort change for each toast
              // entry but we need to perform the cleanup only the first
              // time we get it for the main table.
              if (specinsert !== null) {
                // We must clean the toast hash before processing a
                // completely new tuple to avoid confusion about the
                // previous tuple's toast chunks.
                ReorderBufferToastReset(rb, txn);
                // We don't need this record anymore.
                ReorderBufferFreeChange(rb, specinsert, true);
                specinsert = null;
              }
              break;
            case REORDER_BUFFER_CHANGE_TRUNCATE:
              {
                let i: number = 0;
                const nrelids: number = change.data.truncate.nrelids | 0;
                let nrelations: number = 0;
                let relations: Arr<RelationData> = null;
                relations = newArray(nrelids, null);
                for (i = 0; i < nrelids; i++) {
                  const relid: Oid = change.data.truncate.relids[i];
                  let rel: RelationData = null;
                  rel = RelationIdGetRelation(relid);
                  if (rel === null) {
                    throw elog(21, $c, 2504, 'ReorderBufferProcessTXN')("could not open relation with OID %u", relid);
                  }
                  if (!((wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) && rel.rd_rel.relkind !== 102 /* 'f' */ && !IsCatalogRelation(rel))) {
                    RelationClose(rel);
                    continue;
                  }
                  relations[nrelations++] = rel;
                }
                // Apply the truncate.
                ReorderBufferApplyTruncate(rb, txn, nrelations, relations, change, streaming);
                for (i = 0; i < nrelations; i++) {
                  RelationClose(relations[i]);
                }
                break;
              }
            case REORDER_BUFFER_CHANGE_MESSAGE:
              ReorderBufferApplyMessage(rb, txn, change, streaming);
              break;
            case REORDER_BUFFER_CHANGE_INVALIDATION:
              // Execute the invalidation messages locally
              ReorderBufferExecuteInvalidations(change.data.inval.ninvalidations, change.data.inval.invalidations);
              break;
            case REORDER_BUFFER_CHANGE_INTERNAL_SNAPSHOT:
              // get rid of the old
              TeardownHistoricSnapshot(false);
              if (snapshot_now.copied) {
                ReorderBufferFreeSnap(rb, snapshot_now);
                snapshot_now = ReorderBufferCopySnap(rb, change.data.snapshot, txn, command_id);
              // Restored from disk, need to be careful not to double
              // free. We could introduce refcounting for that, but for
              // now this seems infrequent enough not to care.
              } else if (change.data.snapshot.copied) {
                snapshot_now = ReorderBufferCopySnap(rb, change.data.snapshot, txn, command_id);
              } else {
                snapshot_now = change.data.snapshot;
              }
              // and continue with the new one
              SetupHistoricSnapshot(snapshot_now, txn.tuplecid_hash);
              break;
            case REORDER_BUFFER_CHANGE_INTERNAL_COMMAND_ID:
              if (command_id < change.data.command_id) {
                command_id = change.data.command_id;
                if (!snapshot_now.copied) {
                  // we don't use the global one anymore
                  snapshot_now = ReorderBufferCopySnap(rb, snapshot_now, txn, command_id);
                }
                snapshot_now.curcid = command_id;
                TeardownHistoricSnapshot(false);
                SetupHistoricSnapshot(snapshot_now, txn.tuplecid_hash);
              }
              break;
            case REORDER_BUFFER_CHANGE_INTERNAL_TUPLECID:
              throw elog(21, $c, 2591, 'ReorderBufferProcessTXN')("tuplecid value in changequeue");
              break;
          }
          break;
        }
        // It is possible that the data is not sent to downstream for a
        // long time either because the output plugin filtered it or there
        // is a DDL that generates a lot of data that is not processed by
        // the plugin. So, in such cases, the downstream can timeout. To
        // avoid that we try to send a keepalive message if required.
        // Trying to send a keepalive message after every change has some
        // overhead, but testing showed there is no noticeable overhead if
        // we do it after every ~100 changes.
        if (++changes_count >= CHANGES_THRESHOLD) {
          rb.update_progress_txn(rb, txn, prev_lsn);
          changes_count = 0;
        }
      }
      // speculative insertion record must be freed by now
      // clean up the iterator
      ReorderBufferIterTXNFinish(rb, iterstate[0]);
      iterstate[0] = null;
      // Update total transaction count and total bytes processed by the
      // transaction and its subtransactions. Ensure to not count the
      // streamed transaction multiple times.
      //
      // Note that the statistics computation has to be done after
      // ReorderBufferIterTXNFinish as it releases the serialized change
      // which we have already accounted in ReorderBufferIterTXNNext.
      if (!((txn.txn_flags & 0x10) !== 0)) {
        rb.totalTxns++;
      }
      rb.totalBytes = BigInt.asIntN(64, BigInt.asUintN(64, rb.totalBytes + BigInt(txn.total_size)));
      // Done with current changes, send the last message for this set of
      // changes depending upon streaming mode.
      if (streaming) {
        if (stream_started) {
          rb.stream_stop(rb, txn, prev_lsn);
          stream_started = false;
        }
      } else {
        // Call either PREPARE (for two-phase transactions) or COMMIT (for
        // regular ones).
        if ((txn.txn_flags & 0x40) !== 0) {
          rb.prepare(rb, txn, commit_lsn);
          txn.txn_flags = (txn.txn_flags | RBTXN_SENT_PREPARE) >>> 0;
        } else {
          rb.commit(rb, txn, commit_lsn);
        }
      }
      // this is just a sanity check against bad output plugin behaviour
      if (GetCurrentTransactionIdIfAny() !== InvalidTransactionId) {
        throw elog(21, $c, 2665, 'ReorderBufferProcessTXN')("output plugin used XID %u", GetCurrentTransactionId());
      }
      // Remember the command ID and snapshot for the next set of changes in
      // streaming mode.
      if (streaming) {
        ReorderBufferSaveTXNSnapshot(rb, txn, snapshot_now, command_id);
      } else if (snapshot_now.copied) {
        ReorderBufferFreeSnap(rb, snapshot_now);
      }
      // cleanup
      TeardownHistoricSnapshot(false);
      // Aborting the current (sub-)transaction as a whole has the right
      // semantics. We want all locks acquired in here to be released, not
      // reassigned to the parent and we do not want any database access
      // have persistent effects.
      AbortCurrentTransaction();
      // make sure there's no cache pollution
      if ((txn.txn_flags & 0x1000) !== 0) {
        InvalidateSystemCaches();
      } else {
        ReorderBufferExecuteInvalidations(txn.ninvalidations, txn.invalidations);
        ReorderBufferExecuteInvalidations(txn.ninvalidations_distributed, txn.invalidations_distributed);
      }
      if (using_subtxn) {
        RollbackAndReleaseCurrentSubTransaction();
        MemoryContextSwitchTo(ccxt);
        set_CurrentResourceOwner(cowner);
      }
      // We are here due to one of the four reasons: 1. Decoding an
      // in-progress txn. 2. Decoding a prepared txn. 3. Decoding of a
      // prepared txn that was (partially) streamed. 4. Decoding a committed
      // txn.
      //
      // For 1, we allow truncation of txn data by removing the changes
      // already streamed but still keeping other things like invalidations,
      // snapshot, and tuplecids. For 2 and 3, we indicate
      // ReorderBufferTruncateTXN to do more elaborate truncation of txn
      // data as the entire transaction has been decoded except for commit.
      // For 4, as the entire txn has been decoded, we can fully clean up
      // the TXN reorder buffer.
      if (streaming || (txn.txn_flags & 0x40) !== 0) {
        if (streaming) {
          ReorderBufferMaybeMarkTXNStreamed(rb, txn);
        }
        ReorderBufferTruncateTXN(rb, txn, (txn.txn_flags & 0x40) !== 0);
        // Reset the CheckXidAlive
        set_CheckXidAlive(InvalidTransactionId);
      } else {
        ReorderBufferCleanupTXN(rb, txn);
      }
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      const ecxt: MemoryContextData = MemoryContextSwitchTo(ccxt);
      let errdata: ErrorData = CopyErrorData();
      // TODO: Encapsulate cleanup from the PG_TRY and PG_CATCH blocks
      if (iterstate[0]) {
        ReorderBufferIterTXNFinish(rb, iterstate[0]);
      }
      TeardownHistoricSnapshot(true);
      // Force cache invalidation to happen outside of a valid transaction
      // to prevent catalog access as we just caught an error.
      AbortCurrentTransaction();
      // make sure there's no cache pollution
      if ((txn.txn_flags & 0x1000) !== 0) {
        InvalidateSystemCaches();
      } else {
        ReorderBufferExecuteInvalidations(txn.ninvalidations, txn.invalidations);
        ReorderBufferExecuteInvalidations(txn.ninvalidations_distributed, txn.invalidations_distributed);
      }
      if (using_subtxn) {
        RollbackAndReleaseCurrentSubTransaction();
        MemoryContextSwitchTo(ccxt);
        set_CurrentResourceOwner(cowner);
      }
      // Free the specinsert change before freeing the ReorderBufferTXN
      if (specinsert !== null) {
        ReorderBufferFreeChange(rb, specinsert, true);
        specinsert = null;
      }
      // The error code ERRCODE_TRANSACTION_ROLLBACK indicates a concurrent
      // abort of the (sub)transaction we are streaming or preparing. We
      // need to do the cleanup and return gracefully on this error, see
      // SetupCheckXidLive.
      //
      // This error code can be thrown by one of the callbacks we call
      // during decoding so we need to ensure that we return gracefully only
      // when we are sending the data in streaming mode and the streaming is
      // not finished yet or when we are sending the data out on a PREPARE
      // during a two-phase commit.
      if (errdata.sqlerrcode === ERRCODE_TRANSACTION_ROLLBACK && (stream_started || (txn.txn_flags & 0x40) !== 0)) {
        // curtxn must be set for streaming or prepared transactions
        // Cleanup the temporary error state.
        FlushErrorState();
        FreeErrorData(errdata);
        errdata = null;
        // Remember the transaction is aborted.
        curtxn.txn_flags = (curtxn.txn_flags | RBTXN_IS_ABORTED) >>> 0;
        // Mark the transaction is streamed if appropriate
        if (stream_started) {
          ReorderBufferMaybeMarkTXNStreamed(rb, txn);
        }
        // Reset the TXN so that it is allowed to stream remaining data.
        ReorderBufferResetTXN(rb, txn, snapshot_now, command_id, prev_lsn);
      } else {
        ReorderBufferCleanupTXN(rb, txn);
        MemoryContextSwitchTo(ecxt);
        throw rethrow();
      }
    }
  }
  tryEnd($ctx1);
}

/**
 * Perform the replay of a transaction and its non-aborted subtransactions.
 *
 * Subtransactions previously have to be processed by
 * ReorderBufferCommitChild(), even if previously assigned to the toplevel
 * transaction with ReorderBufferAssignChild.
 *
 * This interface is called once a prepare or toplevel commit is read for both
 * streamed as well as non-streamed transactions.
 */
export function ReorderBufferReplay(txn: ReorderBufferTXN, rb: ReorderBuffer, xid: TransactionId, commit_lsn: XLogRecPtr, end_lsn: XLogRecPtr, commit_time: TimestampTz, origin_id: ReplOriginId, origin_lsn: XLogRecPtr): void {
  let snapshot_now: SnapshotData = null;
  const command_id: CommandId = FirstCommandId;
  txn.final_lsn = commit_lsn;
  txn.end_lsn = end_lsn;
  txn.commit_time = commit_time;
  txn.origin_id = origin_id;
  txn.origin_lsn = origin_lsn;
  // If the transaction was (partially) streamed, we need to commit it in a
  // 'streamed' way. That is, we first stream the remaining part of the
  // transaction, and then invoke stream_commit message.
  //
  // Called after everything (origin ID, LSN, ...) is stored in the
  // transaction to avoid passing that information directly.
  if ((txn.txn_flags & 0x10) !== 0) {
    ReorderBufferStreamCommit(rb, txn);
    return;
  }
  // If this transaction has no snapshot, it didn't make any changes to the
  // database, so there's nothing to decode.  Note that
  // ReorderBufferCommitChild will have transferred any snapshots from
  // subtransactions if there were any.
  if (txn.base_snapshot === null) {
    // Removing this txn before a commit might result in the computation
    // of an incorrect restart_lsn. See SnapBuildProcessRunningXacts.
    if (!((txn.txn_flags & 0x40) !== 0)) {
      ReorderBufferCleanupTXN(rb, txn);
    }
    return;
  }
  snapshot_now = txn.base_snapshot;
  // Process and send the changes to output plugin.
  ReorderBufferProcessTXN(rb, txn, commit_lsn, snapshot_now, command_id, false);
}

/**
 * Commit a transaction.
 *
 * See comments for ReorderBufferReplay().
 */
export function ReorderBufferCommit(rb: ReorderBuffer, xid: TransactionId, commit_lsn: XLogRecPtr, end_lsn: XLogRecPtr, commit_time: TimestampTz, origin_id: ReplOriginId, origin_lsn: XLogRecPtr): void {
  let txn: ReorderBufferTXN = null;
  txn = ReorderBufferTXNByXid(rb, xid, false, null, InvalidXLogRecPtr, false);
  // unknown transaction, nothing to replay
  if (txn === null) {
    return;
  }
  ReorderBufferReplay(txn, rb, xid, commit_lsn, end_lsn, commit_time, origin_id, origin_lsn);
}

/**
 * Record the prepare information for a transaction. Also, mark the transaction
 * as a prepared transaction.
 */
export function ReorderBufferRememberPrepareInfo(rb: ReorderBuffer, xid: TransactionId, prepare_lsn: XLogRecPtr, end_lsn: XLogRecPtr, prepare_time: TimestampTz, origin_id: ReplOriginId, origin_lsn: XLogRecPtr): boolean {
  let txn: ReorderBufferTXN = null;
  txn = ReorderBufferTXNByXid(rb, xid, false, null, InvalidXLogRecPtr, false);
  // unknown transaction, nothing to do
  if (txn === null) {
    return false;
  }
  // Remember the prepare information to be later used by commit prepared in
  // case we skip doing prepare.
  txn.final_lsn = prepare_lsn;
  txn.end_lsn = end_lsn;
  txn.prepare_time = prepare_time;
  txn.origin_id = origin_id;
  txn.origin_lsn = origin_lsn;
  // Mark this transaction as a prepared transaction
  txn.txn_flags = (txn.txn_flags | RBTXN_IS_PREPARED) >>> 0;
  return true;
}

/** Remember that we have skipped prepare */
export function ReorderBufferSkipPrepare(rb: ReorderBuffer, xid: TransactionId): void {
  let txn: ReorderBufferTXN = null;
  txn = ReorderBufferTXNByXid(rb, xid, false, null, InvalidXLogRecPtr, false);
  // unknown transaction, nothing to do
  if (txn === null) {
    return;
  }
  // txn must have been marked as a prepared transaction
  txn.txn_flags = (txn.txn_flags | RBTXN_SKIPPED_PREPARE) >>> 0;
}

/**
 * Prepare a two-phase transaction.
 *
 * See comments for ReorderBufferReplay().
 */
export function ReorderBufferPrepare(rb: ReorderBuffer, xid: TransactionId, gid: Ptr): void {
  let txn: ReorderBufferTXN = null;
  txn = ReorderBufferTXNByXid(rb, xid, false, null, InvalidXLogRecPtr, false);
  // unknown transaction, nothing to replay
  if (txn === null) {
    return;
  }
  // txn must have been marked as a prepared transaction and must have
  // neither been skipped nor sent a prepare. Also, the prepare info must
  // have been updated in it by now.
  txn.gid = pstrdup(gid);
  ReorderBufferReplay(txn, rb, xid, txn.final_lsn, txn.end_lsn, txn.prepare_time, txn.origin_id, txn.origin_lsn);
  // Send a prepare if not already done so. The "not already sent" case can
  // occur if we have detected a concurrent abort while replaying the
  // non-streaming transaction; we still send the prepare so that later when
  // rollback prepared is decoded and sent, the downstream should be able to
  // rollback such a xact. See comments atop DecodePrepare.
  //
  // Skip this for a transaction that made no changes to the database (i.e.
  // has no base snapshot), as we haven't sent any changes for it. Such a
  // transaction is cleaned up without invoking the commit/rollback prepared
  // callbacks in ReorderBufferFinishPrepared().
  if (!((txn.txn_flags & 0x200) !== 0) && txn.base_snapshot !== null) {
    rb.prepare(rb, txn, txn.final_lsn);
    txn.txn_flags = (txn.txn_flags | RBTXN_SENT_PREPARE) >>> 0;
  }
}

/** This is used to handle COMMIT/ROLLBACK PREPARED. */
export function ReorderBufferFinishPrepared(rb: ReorderBuffer, xid: TransactionId, commit_lsn: XLogRecPtr, end_lsn: XLogRecPtr, two_phase_at: XLogRecPtr, commit_time: TimestampTz, origin_id: ReplOriginId, origin_lsn: XLogRecPtr, gid: Ptr, is_commit: boolean): void {
  let txn: ReorderBufferTXN = null;
  let prepare_end_lsn: XLogRecPtr = 0;
  let prepare_time: TimestampTz = 0n;
  txn = ReorderBufferTXNByXid(rb, xid, false, null, commit_lsn, false);
  // unknown transaction, nothing to do
  if (txn === null) {
    return;
  }
  // By this time the txn has the prepare record information, remember it to
  // be later used for rollback.
  prepare_end_lsn = txn.end_lsn;
  prepare_time = txn.prepare_time;
  // add the gid in the txn
  txn.gid = pstrdup(gid);
  // It is possible that this transaction is not decoded at prepare time
  // either because by that time we didn't have a consistent snapshot, or
  // two_phase was not enabled, or it was decoded earlier but we have
  // restarted. We only need to send the prepare if it was not decoded
  // earlier. We don't need to decode the xact for aborts if it is not done
  // already.
  if (txn.final_lsn < two_phase_at && is_commit) {
    // txn must have been marked as a prepared transaction and skipped but
    // not sent a prepare. Also, the prepare info must have been updated
    // in txn even if we skip prepare.
    // By this time the txn has the prepare record information and it is
    // important to use that so that downstream gets the accurate
    // information. If instead, we have passed commit information here
    // then downstream can behave as it has already replayed commit
    // prepared after the restart.
    ReorderBufferReplay(txn, rb, xid, txn.final_lsn, txn.end_lsn, txn.prepare_time, txn.origin_id, txn.origin_lsn);
  }
  // If this transaction has no snapshot, it didn't make any changes to the
  // database, so there's nothing to decode.  Note that
  // ReorderBufferCommitChild will have transferred any snapshots from
  // subtransactions if there were any.
  if (txn.base_snapshot === null) {
    // Removing this txn before a commit might result in the computation
    // of an incorrect restart_lsn. See SnapBuildProcessRunningXacts.
    ReorderBufferCleanupTXN(rb, txn);
    return;
  }
  txn.final_lsn = commit_lsn;
  txn.end_lsn = end_lsn;
  txn.commit_time = commit_time;
  txn.origin_id = origin_id;
  txn.origin_lsn = origin_lsn;
  if (is_commit) {
    rb.commit_prepared(rb, txn, commit_lsn);
  } else {
    rb.rollback_prepared(rb, txn, prepare_end_lsn, prepare_time);
  }
  // cleanup: make sure there's no cache pollution
  ReorderBufferExecuteInvalidations(txn.ninvalidations, txn.invalidations);
  ReorderBufferCleanupTXN(rb, txn);
}

/**
 * Abort a transaction that possibly has previous changes. Needs to be first
 * called for subtransactions and then for the toplevel xid.
 *
 * NB: Transactions handled here have to have actively aborted (i.e. have
 * produced an abort record). Implicitly aborted transactions are handled via
 * ReorderBufferAbortOld(); transactions we're just not interested in, but
 * which have committed are handled in ReorderBufferForget().
 *
 * This function purges this transaction and its contents from memory and
 * disk.
 */
export function ReorderBufferAbort(rb: ReorderBuffer, xid: TransactionId, lsn: XLogRecPtr, abort_time: TimestampTz): void {
  let txn: ReorderBufferTXN = null;
  txn = ReorderBufferTXNByXid(rb, xid, false, null, InvalidXLogRecPtr, false);
  // unknown, nothing to remove
  if (txn === null) {
    return;
  }
  txn.abort_time = abort_time;
  // For streamed transactions notify the remote node about the abort.
  if ((txn.txn_flags & 0x10) !== 0) {
    rb.stream_abort(rb, txn, lsn);
    // We might have decoded changes for this transaction that could load
    // the cache as per the current transaction's view (consider DDL's
    // happened in this transaction). We don't want the decoding of future
    // transactions to use those cache entries so execute only the inval
    // messages in this transaction.
    if (txn.ninvalidations > 0) {
      ReorderBufferImmediateInvalidation(rb, txn.ninvalidations, txn.invalidations);
    }
  }
  // cosmetic...
  txn.final_lsn = lsn;
  // remove potential on-disk data, and deallocate
  ReorderBufferCleanupTXN(rb, txn);
}

/**
 * Abort all transactions that aren't actually running anymore because the
 * server restarted.
 *
 * NB: These really have to be transactions that have aborted due to a server
 * crash/immediate restart, as we don't deal with invalidations here.
 */
export function ReorderBufferAbortOld(rb: ReorderBuffer, oldestRunningXid: TransactionId): void {
  const it = new dlist_mutable_iter();
  // Iterate through all (potential) toplevel TXNs and abort all that are
  // older than what possibly can be running. Once we've found the first
  // that is alive we stop, there might be some that acquired an xid earlier
  // but started writing later, but it's unlikely and they will be cleaned
  // up in a later call to this function.
  for (it.end = rb.toplevel_by_lsn, it.cur = it.end.next ? it.end.next : it.end, it.next = it.cur.next; !samePtr(it.cur, it.end); it.cur = it.next, it.next = it.cur.next) {
    let txn: ReorderBufferTXN = null;
    txn = containerOf(it.cur, ReorderBufferTXN, 256);
    if (TransactionIdPrecedes(txn.xid, oldestRunningXid)) {
      elog(13, $c, 3189, 'ReorderBufferAbortOld')?.("aborting old transaction %u", txn.xid);
      // Notify the remote node about the crash/immediate restart.
      if ((txn.txn_flags & 0x10) !== 0) {
        rb.stream_abort(rb, txn, InvalidXLogRecPtr);
      }
      // remove potential on-disk data, and deallocate this tx
      ReorderBufferCleanupTXN(rb, txn);
    } else {
      return;
    }
  }
}

/**
 * Forget the contents of a transaction if we aren't interested in its
 * contents. Needs to be first called for subtransactions and then for the
 * toplevel xid.
 *
 * This is significantly different to ReorderBufferAbort() because
 * transactions that have committed need to be treated differently from aborted
 * ones since they may have modified the catalog.
 *
 * Note that this is only allowed to be called in the moment a transaction
 * commit has just been read, not earlier; otherwise later records referring
 * to this xid might re-create the transaction incompletely.
 */
export function ReorderBufferForget(rb: ReorderBuffer, xid: TransactionId, lsn: XLogRecPtr): void {
  let txn: ReorderBufferTXN = null;
  txn = ReorderBufferTXNByXid(rb, xid, false, null, InvalidXLogRecPtr, false);
  // unknown, nothing to forget
  if (txn === null) {
    return;
  }
  // this transaction mustn't be streamed
  // cosmetic...
  txn.final_lsn = lsn;
  // Process only cache invalidation messages in this transaction if there
  // are any. Even if we're not interested in the transaction's contents, it
  // could have manipulated the catalog and we need to update the caches
  // according to that.
  if (txn.base_snapshot !== null && txn.ninvalidations > 0) {
    ReorderBufferImmediateInvalidation(rb, txn.ninvalidations, txn.invalidations);
  } else {
  }
  // remove potential on-disk data, and deallocate
  ReorderBufferCleanupTXN(rb, txn);
}

/**
 * Remove TUPLECID changes from a top-level transaction's tuplecid list.
 *
 * 'xid' is a subtransaction being aborted, and 'subxacts' is the list of
 * its children -- which are, obviously, also being aborted.
 *
 * Unlike other types of changes, tuplecid ones are always queued on the
 * toplevel transaction (see ReorderBufferAddNewTupleCids), so we must search
 * for these changes by subxid.  Because TIDs used by a catalog tuple written
 * by a subtransaction that aborts can be reused later by a future command
 * of the same transaction, we must remove these TUPLECIDs from the array,
 * otherwise the tuplecid hash of the historical snapshot would be corrupt.
 *
 * We return without cleanup if the aborting transaction is not known to this
 * reorderbuffer to be a subxact.  It may still have queued TUPLECIDs onto the
 * toplevel xact, if this snapbuild missed the WAL record(s) carrying the
 * association between the two, but that should not be a problem because in
 * that case we would "skip" the transaction at DecodeCommit.
 *
 * (This cleanup is pointless when xid is a top-level transaction.  That case
 * is handled instead by ReorderBufferCleanupTXN() clearing the whole list.)
 */
export function ReorderBufferCleanupAbortedTupleCids(rb: ReorderBuffer, xid: TransactionId, nsubxacts: number, subxacts: Arr<TransactionId>): void {
  let txn: ReorderBufferTXN = null;
  let toptxn: ReorderBufferTXN = null;
  // Search the passed-in xids for the first known subtransaction, and use
  // it to find the toplevel transaction.
  txn = ReorderBufferTXNByXid(rb, xid, false, null, InvalidXLogRecPtr, false);
  for (let i: number = 0; txn === null && i < nsubxacts; i++) {
    txn = ReorderBufferTXNByXid(rb, subxacts[i], false, null, InvalidXLogRecPtr, false);
  }
  // Skip when nothing usable was found.  No entry at all means no NEW_CID
  // record from these xids was decoded by this snapbuild, so nothing was
  // queued.  In the latter case, we won't find the TUPLECIDs, but we don't
  // care.  If this is a top-level xact, this cleanup is not necessary.
  if (txn === null || !((txn.txn_flags & 0x2) !== 0)) {
    return;
  }
  // Get the top-level transaction whose tuplecid list we're to clean
  toptxn = txn.toptxn !== null ? txn.toptxn : txn;
  const it = new dlist_mutable_iter();
  for (it.end = toptxn.tuplecids, it.cur = it.end.next ? it.end.next : it.end, it.next = it.cur.next; !samePtr(it.cur, it.end); it.cur = it.next, it.next = it.cur.next) {
    let change: ReorderBufferChange = null;
    change = containerOf(it.cur, ReorderBufferChange, 72);
    // Remove the entry if it was recorded on behalf of the aborting
    // subtransaction or one of its subcommitted children.  The subxact
    // array is known sorted in logical order because it comes directly
    // from the xl_xact_abort WAL record, which has them sorted that way
    // by construction (Xid assign order.)
    if (change.data.tuplecid.subxid === xid || TransactionIdInSubxactArray(change.data.tuplecid.subxid, subxacts, nsubxacts)) {
      dlist_delete(change.node);
      ReorderBufferFreeChange(rb, change, false);
      toptxn.ntuplecids--;
    }
  }
}

/**
 * Check whether the given xid exists in the subxacts array, which must be
 * sorted in logical order.
 */
export function TransactionIdInSubxactArray(xid_in: TransactionId, subxacts: Arr<TransactionId>, nsubxacts: number): boolean {
  const xid = scalarBox("u32", xid_in);
  // if there are no subxacts, it's not there
  if (nsubxacts === 0) {
    return false;
  }
  // otherwise bsearch the (logically ordered) given subxact array
  return bsearch(typed(xid, "u32"), typed(subxacts, "u32"), nsubxacts, 4, xidLogicalComparator) !== null;
}

/**
 * Invalidate cache for those transactions that need to be skipped just in case
 * catalogs were manipulated as part of the transaction.
 *
 * Note that this is a special-purpose function for prepared transactions where
 * we don't want to clean up the TXN even when we decide to skip it. See
 * DecodePrepare.
 */
export function ReorderBufferInvalidate(rb: ReorderBuffer, xid: TransactionId, lsn: XLogRecPtr): void {
  let txn: ReorderBufferTXN = null;
  txn = ReorderBufferTXNByXid(rb, xid, false, null, InvalidXLogRecPtr, false);
  // unknown, nothing to do
  if (txn === null) {
    return;
  }
  // Process cache invalidation messages if there are any. Even if we're not
  // interested in the transaction's contents, it could have manipulated the
  // catalog and we need to update the caches according to that.
  if (txn.base_snapshot !== null && txn.ninvalidations > 0) {
    ReorderBufferImmediateInvalidation(rb, txn.ninvalidations, txn.invalidations);
  } else {
  }
}

/**
 * Execute invalidations happening outside the context of a decoded
 * transaction. That currently happens either for xid-less commits
 * (cf. RecordTransactionCommit()) or for invalidations in uninteresting
 * transactions (via ReorderBufferForget()).
 */
export function ReorderBufferImmediateInvalidation(rb: ReorderBuffer, ninvalidations: number, invalidations: SharedInvalidationMessage): void {
  const use_subtxn: boolean = IsTransactionOrTransactionBlock();
  const ccxt: MemoryContextData = CurrentMemoryContext;
  const cowner: ResourceOwnerData = CurrentResourceOwner;
  let i: number = 0;
  if (use_subtxn) {
    BeginInternalSubTransaction($("replay"));
  }
  // Force invalidations to happen outside of a valid transaction - that way
  // entries will just be marked as invalid without accessing the catalog.
  // That's advantageous because we don't need to setup the full state
  // necessary for catalog access.
  if (use_subtxn) {
    AbortCurrentTransaction();
  }
  for (i = 0; i >>> 0 < ninvalidations; i++) {
    LocalExecuteInvalidationMessage(SharedInvalidationMessage.at(invalidations, i));
  }
  if (use_subtxn) {
    RollbackAndReleaseCurrentSubTransaction();
    MemoryContextSwitchTo(ccxt);
    set_CurrentResourceOwner(cowner);
  }
}

/**
 * Tell reorderbuffer about an xid seen in the WAL stream. Has to be called at
 * least once for every xid in XLogRecord->xl_xid (other places in records
 * may, but do not have to be passed through here).
 *
 * Reorderbuffer keeps some data structures about transactions in LSN order,
 * for efficiency. To do that it has to know about when transactions are seen
 * first in the WAL. As many types of records are not actually interesting for
 * logical decoding, they do not necessarily pass through here.
 */
export function ReorderBufferProcessXid(rb: ReorderBuffer, xid: TransactionId, lsn: XLogRecPtr): void {
  // many records won't have an xid assigned, centralize check here
  if (xid !== InvalidTransactionId) {
    ReorderBufferTXNByXid(rb, xid, true, null, lsn, true);
  }
}

/**
 * Add a new snapshot to this transaction that may only used after lsn 'lsn'
 * because the previous snapshot doesn't describe the catalog correctly for
 * following rows.
 */
export function ReorderBufferAddSnapshot(rb: ReorderBuffer, xid: TransactionId, lsn: XLogRecPtr, snap: SnapshotData): void {
  const change: ReorderBufferChange = ReorderBufferAllocChange(rb);
  change.data.snapshot = snap;
  change.action = REORDER_BUFFER_CHANGE_INTERNAL_SNAPSHOT;
  ReorderBufferQueueChange(rb, xid, lsn, change, false);
}

/**
 * Set up the transaction's base snapshot.
 *
 * If we know that xid is a subtransaction, set the base snapshot on the
 * top-level transaction instead.
 */
export function ReorderBufferSetBaseSnapshot(rb: ReorderBuffer, xid: TransactionId, lsn: XLogRecPtr, snap: SnapshotData): void {
  let txn: ReorderBufferTXN = null;
  const is_new = [false];
  // Fetch the transaction to operate on.  If we know it's a subtransaction,
  // operate on its top-level transaction instead.
  txn = ReorderBufferTXNByXid(rb, xid, true, is_new, lsn, true);
  if ((txn.txn_flags & 0x2) !== 0) {
    txn = ReorderBufferTXNByXid(rb, txn.toplevel_xid, false, null, InvalidXLogRecPtr, false);
  }
  txn.base_snapshot = snap;
  txn.base_snapshot_lsn = lsn;
  dlist_push_tail(rb.txns_by_base_snapshot_lsn, txn.base_snapshot_node);
  AssertTXNLsnOrder(rb);
}

/**
 * Access the catalog with this CommandId at this point in the changestream.
 *
 * May only be called for command ids > 1
 */
export function ReorderBufferAddNewCommandId(rb: ReorderBuffer, xid: TransactionId, lsn: XLogRecPtr, cid: CommandId): void {
  const change: ReorderBufferChange = ReorderBufferAllocChange(rb);
  change.data.command_id = cid;
  change.action = REORDER_BUFFER_CHANGE_INTERNAL_COMMAND_ID;
  ReorderBufferQueueChange(rb, xid, lsn, change, false);
}

/**
 * Update memory counters to account for the new or removed change.
 *
 * We update two counters - in the reorder buffer, and in the transaction
 * containing the change. The reorder buffer counter allows us to quickly
 * decide if we reached the memory limit, the transaction counter allows
 * us to quickly pick the largest transaction for eviction.
 *
 * Either txn or change must be non-NULL at least. We update the memory
 * counter of txn if it's non-NULL, otherwise change->txn.
 *
 * When streaming is enabled, we need to update the toplevel transaction
 * counters instead - we don't really care about subtransactions as we
 * can't stream them individually anyway, and we only pick toplevel
 * transactions for eviction. So only toplevel transactions matter.
 */
export function ReorderBufferChangeMemoryUpdate(rb: ReorderBuffer, change: ReorderBufferChange, txn: ReorderBufferTXN, addition: boolean, sz: number): void {
  let toptxn: ReorderBufferTXN = null;
  // Ignore tuple CID changes, because those are not evicted when reaching
  // memory limit. So we just don't count them, because it might easily
  // trigger a pointless attempt to spill.
  if (change !== null && change.action === REORDER_BUFFER_CHANGE_INTERNAL_TUPLECID) {
    return;
  }
  if (sz === 0) {
    return;
  }
  if (txn === null) {
    txn = change.txn;
  }
  // Update the total size in top level as well. This is later used to
  // compute the decoding stats.
  toptxn = txn.toptxn !== null ? txn.toptxn : txn;
  if (addition) {
    const oldsize: number = txn.size;
    txn.size += sz;
    rb.size += sz;
    // Update the total size in the top transaction.
    toptxn.total_size += sz;
    // Update the max-heap
    if (oldsize !== 0) {
      pairingheap_remove(rb.txn_heap, txn.txn_node);
    }
    pairingheap_add(rb.txn_heap, txn.txn_node);
  } else {
    txn.size -= sz;
    rb.size -= sz;
    // Update the total size in the top transaction.
    toptxn.total_size -= sz;
    // Update the max-heap
    pairingheap_remove(rb.txn_heap, txn.txn_node);
    if (txn.size !== 0) {
      pairingheap_add(rb.txn_heap, txn.txn_node);
    }
  }
}

/**
 * Add new (relfilelocator, tid) -> (cmin, cmax) mappings.
 *
 * The xid is always the top-level xid, for easy hash construction in
 * ReorderBufferBuildTupleCidHash.  We need the subxid separately for
 * cleanup during subxact aborts; see ReorderBufferCleanupAbortedTupleCids.
 *
 * We do not include this change type in memory accounting, because we
 * keep CIDs in a separate list and do not evict them when reaching
 * the memory limit.
 */
export function ReorderBufferAddNewTupleCids(rb: ReorderBuffer, xid: TransactionId, subxid: TransactionId, lsn: XLogRecPtr, locator: RelFileLocator, tid: ItemPointerData, cmin: CommandId, cmax: CommandId, combocid: CommandId): void {
  const change: ReorderBufferChange = ReorderBufferAllocChange(rb);
  let txn: ReorderBufferTXN = null;
  txn = ReorderBufferTXNByXid(rb, xid, true, null, lsn, true);
  setPlain(change.data.tuplecid.locator, locator, 12);
  setPlain(change.data.tuplecid.tid, tid, 6);
  change.data.tuplecid.cmin = cmin;
  change.data.tuplecid.cmax = cmax;
  change.data.tuplecid.combocid = combocid;
  change.data.tuplecid.subxid = subxid;
  change.lsn = lsn;
  change.txn = txn;
  change.action = REORDER_BUFFER_CHANGE_INTERNAL_TUPLECID;
  dlist_push_tail(txn.tuplecids, change.node);
  txn.ntuplecids++;
}

/** Add new invalidation messages to the reorder buffer queue. */
export function ReorderBufferQueueInvalidations(rb: ReorderBuffer, xid: TransactionId, lsn: XLogRecPtr, nmsgs: number, msgs: SharedInvalidationMessage): void {
  let change: ReorderBufferChange = null;
  change = ReorderBufferAllocChange(rb);
  change.action = REORDER_BUFFER_CHANGE_INVALIDATION;
  change.data.inval.ninvalidations = nmsgs >>> 0;
  change.data.inval.invalidations = SharedInvalidationMessage.palloc(SharedInvalidationMessage.$size * nmsgs);
  memcpy(change.data.inval.invalidations, msgs, SharedInvalidationMessage.$size * nmsgs);
  ReorderBufferQueueChange(rb, xid, lsn, change, false);
}

/**
 * A helper function for ReorderBufferAddInvalidations() and
 * ReorderBufferAddDistributedInvalidations() to accumulate the invalidation
 * messages to the **invals_out.
 */
export function ReorderBufferAccumulateInvalidations(invals_out: Arr<SharedInvalidationMessage>, ninvals_out: Arr<number>, msgs_new: SharedInvalidationMessage, nmsgs_new: number): void {
  if (ninvals_out[0] === 0) {
    ninvals_out[0] = nmsgs_new >>> 0;
    invals_out[0] = SharedInvalidationMessage.palloc(SharedInvalidationMessage.$size * nmsgs_new);
    memcpy(invals_out[0], msgs_new, SharedInvalidationMessage.$size * nmsgs_new);
  } else {
    // Enlarge the array of inval messages
    invals_out[0] = reallocOf(invals_out[0], SharedInvalidationMessage, SharedInvalidationMessage.$size * (ninvals_out[0] + nmsgs_new));
    memcpy(SharedInvalidationMessage.at(invals_out[0], ninvals_out[0]), msgs_new, nmsgs_new * SharedInvalidationMessage.$size);
    ninvals_out[0] = ninvals_out[0] + nmsgs_new >>> 0;
  }
}

/**
 * Accumulate the invalidations for executing them later.
 *
 * This needs to be called for each XLOG_XACT_INVALIDATIONS message and
 * accumulates all the invalidation messages in the toplevel transaction, if
 * available, otherwise in the current transaction, as well as in the form of
 * change in reorder buffer.  We require to record it in form of the change
 * so that we can execute only the required invalidations instead of executing
 * all the invalidations on each CommandId increment.  We also need to
 * accumulate these in the txn buffer because in some cases where we skip
 * processing the transaction (see ReorderBufferForget), we need to execute
 * all the invalidations together.
 */
export function ReorderBufferAddInvalidations(rb: ReorderBuffer, xid: TransactionId, lsn: XLogRecPtr, nmsgs: number, msgs: SharedInvalidationMessage): void {
  let txn: ReorderBufferTXN = null;
  let oldcontext: MemoryContextData = null;
  txn = ReorderBufferTXNByXid(rb, xid, true, null, lsn, true);
  oldcontext = MemoryContextSwitchTo(rb.context);
  // Collect all the invalidations under the top transaction, if available,
  // so that we can execute them all together.  See comments atop this
  // function.
  txn = txn.toptxn !== null ? txn.toptxn : txn;
  ReorderBufferAccumulateInvalidations(txn.invalidations$, txn.ninvalidations$, msgs, nmsgs);
  ReorderBufferQueueInvalidations(rb, xid, lsn, nmsgs, msgs);
  MemoryContextSwitchTo(oldcontext);
}

/**
 * Accumulate the invalidations distributed by other committed transactions
 * for executing them later.
 *
 * This function is similar to ReorderBufferAddInvalidations() but stores
 * the given inval messages to the txn->invalidations_distributed with the
 * overflow check.
 *
 * This needs to be called by committed transactions to distribute their
 * inval messages to in-progress transactions.
 */
export function ReorderBufferAddDistributedInvalidations(rb: ReorderBuffer, xid: TransactionId, lsn: XLogRecPtr, nmsgs: number, msgs: SharedInvalidationMessage): void {
  let txn: ReorderBufferTXN = null;
  let oldcontext: MemoryContextData = null;
  txn = ReorderBufferTXNByXid(rb, xid, true, null, lsn, true);
  oldcontext = MemoryContextSwitchTo(rb.context);
  // Collect all the invalidations under the top transaction, if available,
  // so that we can execute them all together.  See comments
  // ReorderBufferAddInvalidations.
  txn = txn.toptxn !== null ? txn.toptxn : txn;
  if (!((txn.txn_flags & 0x1000) !== 0)) {
    // Check the transaction has enough space for storing distributed
    // invalidation messages.
    if (txn.ninvalidations_distributed + nmsgs >= MAX_DISTR_INVAL_MSG_PER_TXN) {
      // Mark the invalidation message as overflowed and free up the
      // messages accumulated so far.
      txn.txn_flags = (txn.txn_flags | RBTXN_DISTR_INVAL_OVERFLOWED) >>> 0;
      if (txn.invalidations_distributed) {
        pfree(txn.invalidations_distributed);
        txn.invalidations_distributed = null;
        txn.ninvalidations_distributed = 0;
      }
    } else {
      ReorderBufferAccumulateInvalidations(txn.invalidations_distributed$, txn.ninvalidations_distributed$, msgs, nmsgs);
    }
  }
  // Queue the invalidation messages into the transaction
  ReorderBufferQueueInvalidations(rb, xid, lsn, nmsgs, msgs);
  MemoryContextSwitchTo(oldcontext);
}

/**
 * Apply all invalidations we know. Possibly we only need parts at this point
 * in the changestream but we don't know which those are.
 */
export function ReorderBufferExecuteInvalidations(nmsgs: number, msgs: SharedInvalidationMessage): void {
  let i: number = 0;
  for (i = 0; i >>> 0 < nmsgs; i++) {
    LocalExecuteInvalidationMessage(SharedInvalidationMessage.at(msgs, i));
  }
}

/** Mark a transaction as containing catalog changes */
export function ReorderBufferXidSetCatalogChanges(rb: ReorderBuffer, xid: TransactionId, lsn: XLogRecPtr): void {
  let txn: ReorderBufferTXN = null;
  txn = ReorderBufferTXNByXid(rb, xid, true, null, lsn, true);
  if (!((txn.txn_flags & 0x1) !== 0)) {
    txn.txn_flags = (txn.txn_flags | RBTXN_HAS_CATALOG_CHANGES) >>> 0;
    dclist_push_tail(rb.catchange_txns, txn.catchange_node);
  }
  // Mark top-level transaction as having catalog changes too if one of its
  // children has so that the ReorderBufferBuildTupleCidHash can
  // conveniently check just top-level transaction and decide whether to
  // build the hash table or not.
  if (txn.toptxn !== null) {
    const toptxn: ReorderBufferTXN = txn.toptxn !== null ? txn.toptxn : txn;
    if (!((toptxn.txn_flags & 0x1) !== 0)) {
      toptxn.txn_flags = (toptxn.txn_flags | RBTXN_HAS_CATALOG_CHANGES) >>> 0;
      dclist_push_tail(rb.catchange_txns, toptxn.catchange_node);
    }
  }
}

/**
 * Return palloc'ed array of the transactions that have changed catalogs.
 * The returned array is sorted in xidComparator order.
 *
 * The caller must free the returned array when done with it.
 */
export function ReorderBufferGetCatalogChangesXacts(rb: ReorderBuffer): Arr<TransactionId> {
  let xids: Arr<TransactionId> = null;
  let xcnt: number = 0;
  // Quick return if the list is empty
  if (dclist_count(rb.catchange_txns) === 0) {
    return null;
  }
  // Initialize XID array
  xids = numbers(Uint32Array, dclist_count(rb.catchange_txns));
  const iter = new dlist_iter();
  for (iter.end = rb.catchange_txns, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const txn: ReorderBufferTXN = containerOf(iter.cur, ReorderBufferTXN, 272);
    xids[xcnt++] = txn.xid;
  }
  pg_qsort(typed(xids, "u32"), xcnt, 4, xidComparator);
  return xids;
}

/**
 * Query whether a transaction is already *known* to contain catalog
 * changes. This can be wrong until directly before the commit!
 */
export function ReorderBufferXidHasCatalogChanges(rb: ReorderBuffer, xid: TransactionId): boolean {
  let txn: ReorderBufferTXN = null;
  txn = ReorderBufferTXNByXid(rb, xid, false, null, InvalidXLogRecPtr, false);
  if (txn === null) {
    return false;
  }
  return (txn.txn_flags & 0x1) !== 0;
}

/**
 * ReorderBufferXidHasBaseSnapshot
 *   Have we already set the base snapshot for the given txn/subtxn?
 */
export function ReorderBufferXidHasBaseSnapshot(rb: ReorderBuffer, xid: TransactionId): boolean {
  let txn: ReorderBufferTXN = null;
  txn = ReorderBufferTXNByXid(rb, xid, false, null, InvalidXLogRecPtr, false);
  // transaction isn't known yet, ergo no snapshot
  if (txn === null) {
    return false;
  }
  // a known subtxn? operate on top-level txn instead
  if ((txn.txn_flags & 0x2) !== 0) {
    txn = ReorderBufferTXNByXid(rb, txn.toplevel_xid, false, null, InvalidXLogRecPtr, false);
  }
  return txn.base_snapshot !== null;
}

// Disk serialization support

/** Ensure the IO buffer is >= sz. */
export function ReorderBufferSerializeReserve(rb: ReorderBuffer, sz: number): void {
  if (rb.outbufsize === 0) {
    rb.outbuf = MemoryContextAlloc(rb.context, sz);
    rb.outbufsize = sz;
  } else if (rb.outbufsize < sz) {
    rb.outbuf = repalloc(rb.outbuf, sz);
    rb.outbufsize = sz;
  }
}

/** Compare two transactions by size */
export function ReorderBufferTXNSizeCompare(a: pairingheap_node, b: pairingheap_node, arg: any): number {
  const ta: ReorderBufferTXN = containerOf(a, ReorderBufferTXN, 288);
  const tb: ReorderBufferTXN = containerOf(b, ReorderBufferTXN, 288);
  if (ta.size < tb.size) {
    return -1;
  }
  if (ta.size > tb.size) {
    return 1;
  }
  return 0;
}

/** Find the largest transaction (toplevel or subxact) to evict (spill to disk). */
export function ReorderBufferLargestTXN(rb: ReorderBuffer): ReorderBufferTXN {
  let largest: ReorderBufferTXN = null;
  // Get the largest transaction from the max-heap
  largest = containerOf(pairingheap_first(rb.txn_heap), ReorderBufferTXN, 288);
  return largest;
}

/**
 * Find the largest streamable (and non-aborted) toplevel transaction to evict
 * (by streaming).
 *
 * This can be seen as an optimized version of ReorderBufferLargestTXN, which
 * should give us the same transaction (because we don't update memory account
 * for subtransaction with streaming, so it's always 0). But we can simply
 * iterate over the limited number of toplevel transactions that have a base
 * snapshot. There is no use of selecting a transaction that doesn't have base
 * snapshot because we don't decode such transactions.  Also, we do not select
 * the transaction which doesn't have any streamable change.
 *
 * Note that, we skip transactions that contain incomplete changes. There
 * is a scope of optimization here such that we can select the largest
 * transaction which has incomplete changes.  But that will make the code and
 * design quite complex and that might not be worth the benefit.  If we plan to
 * stream the transactions that contain incomplete changes then we need to
 * find a way to partially stream/truncate the transaction changes in-memory
 * and build a mechanism to partially truncate the spilled files.
 * Additionally, whenever we partially stream the transaction we need to
 * maintain the last streamed lsn and next time we need to restore from that
 * segment and the offset in WAL.  As we stream the changes from the top
 * transaction and restore them subtransaction wise, we need to even remember
 * the subxact from where we streamed the last change.
 */
export function ReorderBufferLargestStreamableTopTXN(rb: ReorderBuffer): ReorderBufferTXN {
  let largest_size: number = 0;
  let largest: ReorderBufferTXN = null;
  const iter = new dlist_iter();
  // Find the largest top-level transaction having a base snapshot.
  for (iter.end = rb.txns_by_base_snapshot_lsn, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    let txn: ReorderBufferTXN = null;
    txn = containerOf(iter.cur, ReorderBufferTXN, 104);
    // must not be a subtxn
    // base_snapshot must be set
    // Don't consider these kinds of transactions for eviction.
    if ((txn.txn_flags & 0x20) !== 0 || !((txn.txn_flags & 0x100) !== 0) || (txn.txn_flags & 0x800) !== 0) {
      continue;
    }
    // Find the largest of the eviction candidates.
    if ((largest === null || txn.total_size > largest_size) && txn.total_size > 0) {
      largest = txn;
      largest_size = txn.total_size;
    }
  }
  return largest;
}

/**
 * Check whether the logical_decoding_work_mem limit was reached, and if yes
 * pick the largest (sub)transaction at-a-time to evict and spill its changes to
 * disk or send to the output plugin until we reach under the memory limit.
 *
 * If debug_logical_replication_streaming is set to "immediate", stream or
 * serialize the changes immediately.
 *
 * XXX At this point we select the transactions until we reach under the memory
 * limit, but we might also adapt a more elaborate eviction strategy - for example
 * evicting enough transactions to free certain fraction (e.g. 50%) of the memory
 * limit.
 */
export function ReorderBufferCheckMemoryLimit(rb: ReorderBuffer): void {
  let txn: ReorderBufferTXN = null;
  let update_stats: boolean = true;
  if (rb.size >= logical_decoding_work_mem * 1024) {
    // Update the statistics as the memory usage has reached the limit. We
    // report the statistics update later in this function since we can
    // update the slot statistics altogether while streaming or
    // serializing transactions in most cases.
    rb.memExceededCount = BigInt.asIntN(64, rb.memExceededCount + 1n);
  } else if (debug_logical_replication_streaming === DEBUG_LOGICAL_REP_STREAMING_BUFFERED) {
    // Bail out if debug_logical_replication_streaming is buffered and we
    // haven't exceeded the memory limit.
    return;
  }
  // If debug_logical_replication_streaming is immediate, loop until there's
  // no change. Otherwise, loop until we reach under the memory limit. One
  // might think that just by evicting the largest (sub)transaction we will
  // come under the memory limit based on assumption that the selected
  // transaction is at least as large as the most recent change (which
  // caused us to go over the memory limit). However, that is not true
  // because a user can reduce the logical_decoding_work_mem to a smaller
  // value before the most recent change.
  while (rb.size >= logical_decoding_work_mem * 1024 || debug_logical_replication_streaming === DEBUG_LOGICAL_REP_STREAMING_IMMEDIATE && rb.size > 0) {
    // Pick the largest non-aborted transaction and evict it from memory
    // by streaming, if possible.  Otherwise, spill to disk.
    if (ReorderBufferCanStartStreaming(rb) && (txn = ReorderBufferLargestStreamableTopTXN(rb)) !== null) {
      // we know there has to be one, because the size is not zero
      // skip the transaction if aborted
      if (ReorderBufferCheckAndTruncateAbortedTXN(rb, txn)) {
        continue;
      }
      ReorderBufferStreamTXN(rb, txn);
    } else {
      // Pick the largest transaction (or subtransaction) and evict it
      // from memory by serializing it to disk.
      txn = ReorderBufferLargestTXN(rb);
      // we know there has to be one, because the size is not zero
      // skip the transaction if aborted
      if (ReorderBufferCheckAndTruncateAbortedTXN(rb, txn)) {
        continue;
      }
      ReorderBufferSerializeTXN(rb, txn);
    }
    // After eviction, the transaction should have no entries in memory,
    // and should use 0 bytes for changes.
    // We've reported the memExceededCount update while streaming or
    // serializing the transaction.
    update_stats = false;
  }
  if (update_stats) {
    UpdateDecodingStats(rb.private_data);
  }
  // We must be under the memory limit now.
}

/** Spill data of a large transaction (and its subtransactions) to disk. */
export function ReorderBufferSerializeTXN(rb: ReorderBuffer, txn: ReorderBufferTXN): void {
  let fd: number = -1;
  let curOpenSegNo: XLogSegNo = 0;
  let spilled: number = 0;
  const size: number = txn.size;
  elog(13, $c, 4146, 'ReorderBufferSerializeTXN')?.("spill %u changes in XID %u to disk", Number(BigInt.asUintN(32, txn.nentries_mem)), txn.xid);
  const subtxn_i = new dlist_iter();
  // do the same to all child TXs
  for (subtxn_i.end = txn.subtxns, subtxn_i.cur = subtxn_i.end.next ? subtxn_i.end.next : subtxn_i.end; !samePtr(subtxn_i.cur, subtxn_i.end); subtxn_i.cur = subtxn_i.cur.next) {
    let subtxn: ReorderBufferTXN = null;
    subtxn = containerOf(subtxn_i.cur, ReorderBufferTXN, 256);
    ReorderBufferSerializeTXN(rb, subtxn);
  }
  const change_i = new dlist_mutable_iter();
  // serialize changestream
  for (change_i.end = txn.changes, change_i.cur = change_i.end.next ? change_i.end.next : change_i.end, change_i.next = change_i.cur.next; !samePtr(change_i.cur, change_i.end); change_i.cur = change_i.next, change_i.next = change_i.cur.next) {
    let change: ReorderBufferChange = null;
    change = containerOf(change_i.cur, ReorderBufferChange, 72);
    // store in segment in which it belongs by start lsn, don't split over
    // multiple segments tho
    if (fd === -1 || Math.trunc(change.lsn / wal_segment_size) !== curOpenSegNo) {
      if (fd !== -1) {
        CloseTransientFile(fd);
      }
      curOpenSegNo = Math.trunc(change.lsn / wal_segment_size);
      const path = newBytes(1024);
      // No need to care about TLIs here, only used during a single run,
      // so each LSN only maps to a specific WAL record.
      ReorderBufferSerializedPath(path, MyReplicationSlot, txn.xid, curOpenSegNo);
      // open segment, create it if necessary
      fd = OpenTransientFile(path, O_CREAT | O_WRONLY | O_APPEND | PG_BINARY);
      if (fd < 0) {
        throw ereport(21, $c, 4191, 'ReorderBufferSerializeTXN')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path));
      }
    }
    ReorderBufferSerializeChange(rb, txn, fd, change);
    dlist_delete(change.node);
    ReorderBufferFreeChange(rb, change, false);
    spilled++;
  }
  // Update the memory counter
  ReorderBufferChangeMemoryUpdate(rb, null, txn, false, size);
  // update the statistics iff we have spilled anything
  if (spilled) {
    rb.spillCount = BigInt.asIntN(64, rb.spillCount + 1n);
    rb.spillBytes = BigInt.asIntN(64, BigInt.asUintN(64, rb.spillBytes + BigInt(size)));
    // don't consider already serialized transactions
    rb.spillTxns = BigInt.asIntN(64, rb.spillTxns + BigInt((txn.txn_flags & 0x4) !== 0 || (txn.txn_flags & 0x8) !== 0 ? 0 : 1));
    // update the decoding stats
    UpdateDecodingStats(rb.private_data);
  }
  txn.nentries_mem = 0n;
  txn.txn_flags = (txn.txn_flags | RBTXN_IS_SERIALIZED) >>> 0;
  if (fd !== -1) {
    CloseTransientFile(fd);
  }
}

/** Serialize individual change to disk. */
export function ReorderBufferSerializeChange(rb: ReorderBuffer, txn: ReorderBufferTXN, fd: number, change: ReorderBufferChange): void {
  let $tmp: Ptr;
  let sz: number = ReorderBufferDiskChange.$size;
  ReorderBufferSerializeReserve(rb, sz);
  switch (change.action) {
    // fall through these, they're all similar enough
    case REORDER_BUFFER_CHANGE_INSERT:
    case REORDER_BUFFER_CHANGE_UPDATE:
    case REORDER_BUFFER_CHANGE_DELETE:
    case REORDER_BUFFER_CHANGE_INTERNAL_SPEC_INSERT:
      {
        let data$: Mem = null, data = 0;
        let oldtup: HeapTupleData = null;
        let newtup: HeapTupleData = null;
        let oldlen: number = 0;
        let newlen: number = 0;
        oldtup = change.data.tp.oldtuple;
        newtup = change.data.tp.newtuple;
        if (oldtup) {
          sz += 24;
          oldlen = oldtup.t_len;
          sz += oldlen;
        }
        if (newtup) {
          sz += 24;
          newlen = newtup.t_len;
          sz += newlen;
        }
        // make sure we have enough space
        ReorderBufferSerializeReserve(rb, sz);
        data$ = memOf($tmp = rb.outbuf.$add(ReorderBufferDiskChange.$size)), data = offOf($tmp);
        // might have been reallocated above
        if (oldlen) {
          copyAs(ptrTo(data$, data), "mem", oldtup, "obj", HeapTupleData.$size);
          data += HeapTupleData.$size;
          memcpy(ptrTo(data$, data), oldtup.t_data, oldlen);
          data += oldlen;
        }
        if (newlen) {
          copyAs(ptrTo(data$, data), "mem", newtup, "obj", HeapTupleData.$size);
          data += HeapTupleData.$size;
          memcpy(ptrTo(data$, data), newtup.t_data, newlen);
          data += newlen;
        }
        break;
      }
    case REORDER_BUFFER_CHANGE_MESSAGE:
      {
        let data$: Mem = null, data = 0;
        const prefix_size = [strlen(change.data.msg.prefix) + 1];
        sz += prefix_size[0] + change.data.msg.message_size + 8 + 8;
        ReorderBufferSerializeReserve(rb, sz);
        data$ = memOf($tmp = rb.outbuf.$add(ReorderBufferDiskChange.$size)), data = offOf($tmp);
        // might have been reallocated above
        // write the prefix including the size
        poke(ptrTo(data$, data), "un64", prefix_size[0]);
        data += 8;
        memcpy(ptrTo(data$, data), change.data.msg.prefix, prefix_size[0]);
        data += prefix_size[0];
        // write the message including the size
        poke(ptrTo(data$, data), "un64", change.data.msg.message_size);
        data += 8;
        memcpy(ptrTo(data$, data), change.data.msg.message, change.data.msg.message_size);
        data += change.data.msg.message_size;
        break;
      }
    case REORDER_BUFFER_CHANGE_INVALIDATION:
      {
        let data$: Mem = null, data = 0;
        const inval_size: number = SharedInvalidationMessage.$size * change.data.inval.ninvalidations;
        sz += inval_size;
        ReorderBufferSerializeReserve(rb, sz);
        data$ = memOf($tmp = rb.outbuf.$add(ReorderBufferDiskChange.$size)), data = offOf($tmp);
        // might have been reallocated above
        memcpy(ptrTo(data$, data), change.data.inval.invalidations, inval_size);
        data += inval_size;
        break;
      }
    case REORDER_BUFFER_CHANGE_INTERNAL_SNAPSHOT:
      {
        let snap: SnapshotData = null;
        let data$: Mem = null, data = 0;
        snap = change.data.snapshot;
        sz += SnapshotData.$size + 4 * snap.xcnt + 4 * snap.subxcnt;
        // make sure we have enough space
        ReorderBufferSerializeReserve(rb, sz);
        data$ = memOf($tmp = rb.outbuf.$add(ReorderBufferDiskChange.$size)), data = offOf($tmp);
        // might have been reallocated above
        copyAs(ptrTo(data$, data), "mem", snap, "obj", SnapshotData.$size);
        data += SnapshotData.$size;
        if (snap.xcnt) {
          copyAs(ptrTo(data$, data), "mem", snap.xip, "u32", 4 * snap.xcnt);
          data += 4 * snap.xcnt;
        }
        if (snap.subxcnt) {
          copyAs(ptrTo(data$, data), "mem", snap.subxip, "u32", 4 * snap.subxcnt);
          data += 4 * snap.subxcnt;
        }
        break;
      }
    case REORDER_BUFFER_CHANGE_TRUNCATE:
      {
        let size: number = 0;
        let data$: Mem = null, data = 0;
        // account for the OIDs of truncated relations
        size = 4 * change.data.truncate.nrelids;
        sz += size;
        // make sure we have enough space
        ReorderBufferSerializeReserve(rb, sz);
        data$ = memOf($tmp = rb.outbuf.$add(ReorderBufferDiskChange.$size)), data = offOf($tmp);
        // might have been reallocated above
        copyAs(ptrTo(data$, data), "mem", change.data.truncate.relids, "u32", size);
        data += size;
        break;
      }
    case REORDER_BUFFER_CHANGE_INTERNAL_SPEC_CONFIRM:
    case REORDER_BUFFER_CHANGE_INTERNAL_SPEC_ABORT:
    case REORDER_BUFFER_CHANGE_INTERNAL_COMMAND_ID:
    case REORDER_BUFFER_CHANGE_INTERNAL_TUPLECID:
      // ReorderBufferChange contains everything important
      break;
  }
  spilled_change_save(rb.outbuf, sz, change);
  set_errno(0);
  pgstat_report_wait_start(WAIT_EVENT_REORDER_BUFFER_WRITE);
  if (write(fd, rb.outbuf, sz) !== sz) {
    const save_errno: number = errno;
    CloseTransientFile(fd);
    // if write didn't set errno, assume problem is no disk space
    set_errno(save_errno ? save_errno : ENOSPC);
    throw ereport(21, $c, 4424, 'ReorderBufferSerializeChange')(errcode_for_file_access(), errmsg("could not write to data file for XID %u: %m", txn.xid));
  }
  pgstat_report_wait_end();
  // Keep the transaction's final_lsn up to date with each change we send to
  // disk, so that ReorderBufferRestoreCleanup works correctly.  (We used to
  // only do this on commit and abort records, but that doesn't work if a
  // system crash leaves a transaction without its abort record).
  //
  // Make sure not to move it backwards.
  if (txn.final_lsn < change.lsn) {
    txn.final_lsn = change.lsn;
  }
}

/** Returns true, if the output plugin supports streaming, false, otherwise. */
export function ReorderBufferCanStream(rb: ReorderBuffer): boolean {
  const ctx: LogicalDecodingContext = rb.private_data;
  return ctx.streaming;
}

/** Returns true, if the streaming can be started now, false, otherwise. */
export function ReorderBufferCanStartStreaming(rb: ReorderBuffer): boolean {
  const ctx: LogicalDecodingContext = rb.private_data;
  const builder: SnapBuild = ctx.snapshot_builder;
  // We can't start streaming unless a consistent state is reached.
  if ((SnapBuildCurrentState(builder) | 0) < SNAPBUILD_CONSISTENT) {
    return false;
  }
  // We can't start streaming immediately even if the streaming is enabled
  // because we previously decoded this transaction and now just are
  // restarting.
  if (ReorderBufferCanStream(rb) && !SnapBuildXactNeedsSkip(builder, ctx.reader.ReadRecPtr)) {
    return true;
  }
  return false;
}

/**
 * Send data of a large transaction (and its subtransactions) to the
 * output plugin, but using the stream API.
 */
export function ReorderBufferStreamTXN(rb: ReorderBuffer, txn: ReorderBufferTXN): void {
  let snapshot_now: SnapshotData = null;
  let command_id: CommandId = 0;
  let stream_bytes: number = 0;
  let txn_is_streamed: boolean = false;
  // We can never reach here for a subtransaction.
  // We can't make any assumptions about base snapshot here, similar to what
  // ReorderBufferCommit() does. That relies on base_snapshot getting
  // transferred from subxact in ReorderBufferCommitChild(), but that was
  // not yet called as the transaction is in-progress.
  //
  // So just walk the subxacts and use the same logic here. But we only need
  // to do that once, when the transaction is streamed for the first time.
  // After that we need to reuse the snapshot from the previous run.
  //
  // Unlike DecodeCommit which adds xids of all the subtransactions in
  // snapshot's xip array via SnapBuildCommitTxn, we can't do that here but
  // we do add them to subxip array instead via ReorderBufferCopySnap. This
  // allows the catalog changes made in subtransactions decoded till now to
  // be visible.
  if (txn.snapshot_now === null) {
    // make sure this transaction is streamed for the first time
    // at the beginning we should have invalid command ID
    const subxact_i = new dlist_iter();
    for (subxact_i.end = txn.subtxns, subxact_i.cur = subxact_i.end.next ? subxact_i.end.next : subxact_i.end; !samePtr(subxact_i.cur, subxact_i.end); subxact_i.cur = subxact_i.cur.next) {
      let subtxn: ReorderBufferTXN = null;
      subtxn = containerOf(subxact_i.cur, ReorderBufferTXN, 256);
      ReorderBufferTransferSnapToParent(txn, subtxn);
    }
    // If this transaction has no snapshot, it didn't make any changes to
    // the database till now, so there's nothing to decode.
    if (txn.base_snapshot === null) {
      return;
    }
    command_id = FirstCommandId;
    snapshot_now = ReorderBufferCopySnap(rb, txn.base_snapshot, txn, command_id);
  } else {
    // the transaction must have been already streamed
    // Nah, we already have snapshot from the previous streaming run. We
    // assume new subxacts can't move the LSN backwards, and so can't beat
    // the LSN condition in the previous branch (so no need to walk
    // through subxacts again). In fact, we must not do that as we may be
    // using snapshot half-way through the subxact.
    command_id = txn.command_id;
    // We can't use txn->snapshot_now directly because after the last
    // streaming run, we might have got some new sub-transactions. So we
    // need to add them to the snapshot.
    snapshot_now = ReorderBufferCopySnap(rb, txn.snapshot_now, txn, command_id);
    // Free the previously copied snapshot.
    ReorderBufferFreeSnap(rb, txn.snapshot_now);
    txn.snapshot_now = null;
  }
  // Remember this information to be used later to update stats. We can't
  // update the stats here as an error while processing the changes would
  // lead to the accumulation of stats even though we haven't streamed all
  // the changes.
  txn_is_streamed = (txn.txn_flags & 0x10) !== 0;
  stream_bytes = txn.total_size;
  // Process and send the changes to output plugin.
  ReorderBufferProcessTXN(rb, txn, InvalidXLogRecPtr, snapshot_now, command_id, true);
  rb.streamCount = BigInt.asIntN(64, rb.streamCount + 1n);
  rb.streamBytes = BigInt.asIntN(64, BigInt.asUintN(64, rb.streamBytes + BigInt(stream_bytes)));
  // Don't consider already streamed transaction.
  rb.streamTxns = BigInt.asIntN(64, rb.streamTxns + BigInt(txn_is_streamed ? 0 : 1));
  // update the decoding stats
  UpdateDecodingStats(rb.private_data);
}

/** Size of a change in memory. */
export function ReorderBufferChangeSize(change: ReorderBufferChange): number {
  let sz: number = ReorderBufferChange.$size;
  switch (change.action) {
    // fall through these, they're all similar enough
    case REORDER_BUFFER_CHANGE_INSERT:
    case REORDER_BUFFER_CHANGE_UPDATE:
    case REORDER_BUFFER_CHANGE_DELETE:
    case REORDER_BUFFER_CHANGE_INTERNAL_SPEC_INSERT:
      {
        let oldtup: HeapTupleData = null;
        let newtup: HeapTupleData = null;
        let oldlen: number = 0;
        let newlen: number = 0;
        oldtup = change.data.tp.oldtuple;
        newtup = change.data.tp.newtuple;
        if (oldtup) {
          sz += 24;
          oldlen = oldtup.t_len;
          sz += oldlen;
        }
        if (newtup) {
          sz += 24;
          newlen = newtup.t_len;
          sz += newlen;
        }
        break;
      }
    case REORDER_BUFFER_CHANGE_MESSAGE:
      {
        const prefix_size: number = strlen(change.data.msg.prefix) + 1;
        sz += prefix_size + change.data.msg.message_size + 8 + 8;
        break;
      }
    case REORDER_BUFFER_CHANGE_INVALIDATION:
      {
        sz += SharedInvalidationMessage.$size * change.data.inval.ninvalidations;
        break;
      }
    case REORDER_BUFFER_CHANGE_INTERNAL_SNAPSHOT:
      {
        let snap: SnapshotData = null;
        snap = change.data.snapshot;
        sz += SnapshotData.$size + 4 * snap.xcnt + 4 * snap.subxcnt;
        break;
      }
    case REORDER_BUFFER_CHANGE_TRUNCATE:
      {
        sz += 4 * change.data.truncate.nrelids;
        break;
      }
    case REORDER_BUFFER_CHANGE_INTERNAL_SPEC_CONFIRM:
    case REORDER_BUFFER_CHANGE_INTERNAL_SPEC_ABORT:
    case REORDER_BUFFER_CHANGE_INTERNAL_COMMAND_ID:
    case REORDER_BUFFER_CHANGE_INTERNAL_TUPLECID:
      // ReorderBufferChange contains everything important
      break;
  }
  return sz;
}

/** Restore a number of changes spilled to disk back into memory. */
export function ReorderBufferRestoreChanges(rb: ReorderBuffer, txn: ReorderBufferTXN, file: TXNEntryFile, segno: Arr<XLogSegNo>): number {
  let restored: number = 0;
  let last_segno: XLogSegNo = 0;
  const fd: Arr<File> = file.vfd$;
  const cleanup_iter = new dlist_mutable_iter();
  // free current entries, so we have memory for more
  for (cleanup_iter.end = txn.changes, cleanup_iter.cur = cleanup_iter.end.next ? cleanup_iter.end.next : cleanup_iter.end, cleanup_iter.next = cleanup_iter.cur.next; !samePtr(cleanup_iter.cur, cleanup_iter.end); cleanup_iter.cur = cleanup_iter.next, cleanup_iter.next = cleanup_iter.cur.next) {
    const cleanup: ReorderBufferChange = containerOf(cleanup_iter.cur, ReorderBufferChange, 72);
    dlist_delete(cleanup.node);
    ReorderBufferFreeChange(rb, cleanup, true);
  }
  txn.nentries_mem = 0n;
  last_segno = Math.trunc(txn.final_lsn / wal_segment_size);
  while (restored < max_changes_in_memory && segno[0] <= last_segno) {
    let readBytes: number = 0;
    let size: number = 0;
    CHECK_FOR_INTERRUPTS();
    if (fd[0] === -1) {
      // first time in
      if (segno[0] === 0) {
        segno[0] = Math.trunc(txn.first_lsn / wal_segment_size);
      }
      const path = newBytes(1024);
      // No need to care about TLIs here, only used during a single run,
      // so each LSN only maps to a specific WAL record.
      ReorderBufferSerializedPath(path, MyReplicationSlot, txn.xid, segno[0]);
      fd[0] = PathNameOpenFile(path, O_RDONLY | PG_BINARY);
      // No harm in resetting the offset even in case of failure
      file.curOffset = 0;
      if (fd[0] < 0 && errno === ENOENT) {
        fd[0] = -1;
        segno[0]++;
        continue;
      } else if (fd[0] < 0) {
        throw ereport(21, $c, 4745, 'ReorderBufferRestoreChanges')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path));
      }
    }
    // Read the statically sized part of a change which has information
    // about the total size. If we couldn't read a record, we're at the
    // end of this file.
    ReorderBufferSerializeReserve(rb, ReorderBufferDiskChange.$size);
    readBytes = FileRead(file.vfd, rb.outbuf, ReorderBufferDiskChange.$size, file.curOffset, WAIT_EVENT_REORDER_BUFFER_READ) | 0;
    // eof
    if (readBytes === 0) {
      FileClose(fd[0]);
      fd[0] = -1;
      segno[0]++;
      continue;
    } else if (readBytes < 0) {
      throw ereport(21, $c, 4770, 'ReorderBufferRestoreChanges')(errcode_for_file_access(), errmsg("could not read from reorderbuffer spill file: %m"));
    } else if (readBytes !== ReorderBufferDiskChange.$size) {
      throw ereport(21, $c, 4774, 'ReorderBufferRestoreChanges')(errcode_for_file_access(), errmsg("could not read from reorderbuffer spill file: read %d instead of %u bytes", readBytes, ReorderBufferDiskChange.$size));
    }
    file.curOffset += readBytes;
    size = spilled_change_size(rb.outbuf);
    ReorderBufferSerializeReserve(rb, ReorderBufferDiskChange.$size + size);
    readBytes = FileRead(file.vfd, rb.outbuf.$add(ReorderBufferDiskChange.$size), size - ReorderBufferDiskChange.$size, file.curOffset, WAIT_EVENT_REORDER_BUFFER_READ) | 0;
    if (readBytes < 0) {
      throw ereport(21, $c, 4795, 'ReorderBufferRestoreChanges')(errcode_for_file_access(), errmsg("could not read from reorderbuffer spill file: %m"));
    } else if (readBytes !== size - ReorderBufferDiskChange.$size) {
      throw ereport(21, $c, 4799, 'ReorderBufferRestoreChanges')(errcode_for_file_access(), errmsg("could not read from reorderbuffer spill file: read %d instead of %u bytes", readBytes, size - ReorderBufferDiskChange.$size >>> 0));
    }
    file.curOffset += readBytes;
    // ok, read a full change from disk, now restore it into proper
    // in-memory format
    ReorderBufferRestoreChange(rb, txn, rb.outbuf);
    restored++;
  }
  return restored;
}

/**
 * Convert change from its on-disk format to in-memory format and queue it onto
 * the TXN's ->changes list.
 *
 * Note: although "data" is declared char*, at entry it points to a
 * maxalign'd buffer, making it safe in most of this function to assume
 * that the pointed-to data is suitably aligned for direct access.
 */
export function ReorderBufferRestoreChange(rb: ReorderBuffer, txn: ReorderBufferTXN, data_in: Ptr): void {
  let data$ = memOf(data_in), data = offOf(data_in);
  let has_old: boolean = false;
  let has_new: boolean = false;
  let change: ReorderBufferChange = null;
  change = ReorderBufferAllocChange(rb);
  // copy static part
  spilled_change_load(change, ptrTo(data$, data));
  change.txn = txn;
  has_old = spilled_change_has_old(ptrTo(data$, data));
  has_new = spilled_change_has_new(ptrTo(data$, data));
  data += ReorderBufferDiskChange.$size;
  // restore individual stuff
  switch (change.action) {
    // fall through these, they're all similar enough
    case REORDER_BUFFER_CHANGE_INSERT:
    case REORDER_BUFFER_CHANGE_UPDATE:
    case REORDER_BUFFER_CHANGE_DELETE:
    case REORDER_BUFFER_CHANGE_INTERNAL_SPEC_INSERT:
      if (has_old) {
        const tuplelen = scalarBox("u32", 0);
        tuplelen[0] = peek(ptrTo(data$, data), "u32");
        change.data.tp.oldtuple = ReorderBufferAllocTupleBuf(rb, tuplelen[0] - SizeofHeapTupleHeader);
        // restore ->tuple
        const body: HeapTupleHeaderData = change.data.tp.oldtuple.t_data;
        copyAs(change.data.tp.oldtuple, "obj", ptrTo(data$, data), "mem", HeapTupleData.$size);
        data += HeapTupleData.$size;
        // reset t_data pointer into the new tuplebuf
        change.data.tp.oldtuple.t_data = body;
        // restore tuple data itself
        memcpy(change.data.tp.oldtuple.t_data, ptrTo(data$, data), tuplelen[0]);
        data += tuplelen[0];
      }
      if (has_new) {
        // here, data might not be suitably aligned!
        const tuplelen = scalarBox("u32", 0);
        tuplelen[0] = peek(ptrTo(data$, data), "u32");
        change.data.tp.newtuple = ReorderBufferAllocTupleBuf(rb, tuplelen[0] - SizeofHeapTupleHeader);
        // restore ->tuple
        const body: HeapTupleHeaderData = change.data.tp.newtuple.t_data;
        copyAs(change.data.tp.newtuple, "obj", ptrTo(data$, data), "mem", HeapTupleData.$size);
        data += HeapTupleData.$size;
        // reset t_data pointer into the new tuplebuf
        change.data.tp.newtuple.t_data = body;
        // restore tuple data itself
        memcpy(change.data.tp.newtuple.t_data, ptrTo(data$, data), tuplelen[0]);
        data += tuplelen[0];
      }
      break;
    case REORDER_BUFFER_CHANGE_MESSAGE:
      {
        const prefix_size = [0];
        // read prefix
        prefix_size[0] = peek(ptrTo(data$, data), "un64");
        data += 8;
        change.data.msg.prefix = MemoryContextAlloc(rb.context, prefix_size[0]);
        memcpy(change.data.msg.prefix, ptrTo(data$, data), prefix_size[0]);
        data += prefix_size[0];
        // read the message
        change.data.msg.message_size = peek(ptrTo(data$, data), "un64");
        data += 8;
        change.data.msg.message = MemoryContextAlloc(rb.context, change.data.msg.message_size);
        memcpy(change.data.msg.message, ptrTo(data$, data), change.data.msg.message_size);
        data += change.data.msg.message_size;
        break;
      }
    case REORDER_BUFFER_CHANGE_INVALIDATION:
      {
        const inval_size: number = SharedInvalidationMessage.$size * change.data.inval.ninvalidations;
        change.data.inval.invalidations = SharedInvalidationMessage.allocIn(rb.context, inval_size);
        // read the message
        memcpy(change.data.inval.invalidations, ptrTo(data$, data), inval_size);
        break;
      }
    case REORDER_BUFFER_CHANGE_INTERNAL_SNAPSHOT:
      {
        let newsnap: SnapshotData = null;
        let size: number = 0;
        const oldsnap = new SnapshotData();
        copyAs(oldsnap, "obj", ptrTo(data$, data), "mem", SnapshotData.$size);
        size = SnapshotData.$size + 4 * oldsnap.xcnt + 4 * (oldsnap.subxcnt + 0);
        change.data.snapshot = allocSome(SnapshotData, size);
        newsnap = change.data.snapshot;
        copyAs(newsnap, "obj", ptrTo(data$, data), "mem", SnapshotData.$size);
        newsnap.xip = arrAt(rawOf(newsnap).$add(SnapshotData.$size), "u32");
        newsnap.subxip = subArr(newsnap.xip, newsnap.xcnt);
        copyAs(newsnap.xip, "u32", ptrTo(data$, data + SnapshotData.$size), "mem", size - SnapshotData.$size);
        newsnap.copied = true;
        break;
      }
    // the base struct contains all the data, easy peasy
    case REORDER_BUFFER_CHANGE_TRUNCATE:
      {
        let relids: Arr<Oid> = null;
        relids = ReorderBufferAllocRelids(rb, change.data.truncate.nrelids | 0);
        copyAs(relids, "u32", ptrTo(data$, data), "mem", change.data.truncate.nrelids * 4);
        change.data.truncate.relids = relids;
        break;
      }
    case REORDER_BUFFER_CHANGE_INTERNAL_SPEC_CONFIRM:
    case REORDER_BUFFER_CHANGE_INTERNAL_SPEC_ABORT:
    case REORDER_BUFFER_CHANGE_INTERNAL_COMMAND_ID:
    case REORDER_BUFFER_CHANGE_INTERNAL_TUPLECID:
      break;
  }
  dlist_push_tail(txn.changes, change.node);
  txn.nentries_mem++;
  // Update memory accounting for the restored change.  We need to do this
  // although we don't check the memory limit when restoring the changes in
  // this branch (we only do that when initially queueing the changes after
  // decoding), because we will release the changes later, and that will
  // update the accounting too (subtracting the size from the counters). And
  // we don't want to underflow there.
  ReorderBufferChangeMemoryUpdate(rb, change, null, true, ReorderBufferChangeSize(change));
}

/** Remove all on-disk stored for the passed in transaction. */
export function ReorderBufferRestoreCleanup(rb: ReorderBuffer, txn: ReorderBufferTXN): void {
  let first: XLogSegNo = 0;
  let cur: XLogSegNo = 0;
  let last: XLogSegNo = 0;
  first = Math.trunc(txn.first_lsn / wal_segment_size);
  last = Math.trunc(txn.final_lsn / wal_segment_size);
  // iterate over all possible filenames, and delete them
  for (cur = first; cur <= last; cur++) {
    const path = newBytes(1024);
    ReorderBufferSerializedPath(path, MyReplicationSlot, txn.xid, cur);
    if (unlink(path) !== 0 && errno !== ENOENT) {
      throw ereport(21, $c, 5013, 'ReorderBufferRestoreCleanup')(errcode_for_file_access(), errmsg("could not remove file \"%s\": %m", path));
    }
  }
}

/**
 * Remove any leftover serialized reorder buffers from a slot directory after a
 * prior crash or decoding session exit.
 */
export function ReorderBufferCleanupSerializedTXNs(slotname: Ptr): void {
  let spill_dir: DIR = null;
  let spill_de: dirent = null;
  const path = newBytes(2060);
  pg_sprintf(path, "%s/%s", "pg_replslot", slotname);
  const statbuf = new stat_();
  // we're only handling directories here, skip if it's not ours
  if (lstat(path, statbuf) === 0 && !((statbuf.st_mode & 61440) === 16384)) {
    return;
  }
  spill_dir = AllocateDir(path);
  while ((spill_de = ReadDirExtended(spill_dir, path, INFO)) !== null) {
    // only look at names that can be ours
    if (strncmp(spill_de.d_name, $("xid"), 3) === 0) {
      pg_snprintf(path, 2060, "%s/%s/%s", "pg_replslot", slotname, spill_de.d_name);
      if (unlink(path) !== 0) {
        throw ereport(21, $c, 5048, 'ReorderBufferCleanupSerializedTXNs')(errcode_for_file_access(), errmsg("could not remove file \"%s\" during removal of %s/%s/xid*: %m", path, "pg_replslot", slotname));
      }
    }
  }
  FreeDir(spill_dir);
}

/**
 * Given a replication slot, transaction ID and segment number, fill in the
 * corresponding spill file into 'path', which is a caller-owned buffer of size
 * at least MAXPGPATH.
 */
export function ReorderBufferSerializedPath(path: Ptr, slot: ReplicationSlot, xid: TransactionId, segno: XLogSegNo): void {
  let recptr: XLogRecPtr = 0;
  recptr = segno * wal_segment_size + 0;
  pg_snprintf(path, MAXPGPATH, "%s/%s/xid-%u-lsn-%X-%X.spill", "pg_replslot", MyReplicationSlot.data.data, xid, shr64(recptr, 32) >>> 0, recptr >>> 0);
}

/**
 * Delete all data spilled to disk after we've restarted/crashed. It will be
 * recreated when the respective slots are reused.
 */
export function StartupReorderBuffer(): void {
  let logical_dir: DIR = null;
  let logical_de: dirent = null;
  logical_dir = AllocateDir($("pg_replslot"));
  while ((logical_de = ReadDir(logical_dir, $("pg_replslot"))) !== null) {
    if (strcmp(logical_de.d_name, $(".")) === 0 || strcmp(logical_de.d_name, $("..")) === 0) {
      continue;
    }
    // if it cannot be a slot, skip the directory
    if (!ReplicationSlotValidateName(logical_de.d_name, true, DEBUG2)) {
      continue;
    }
    // ok, has to be a surviving logical slot, iterate and delete
    // everything starting with xid-*
    ReorderBufferCleanupSerializedTXNs(logical_de.d_name);
  }
  FreeDir(logical_dir);
}

// toast reassembly support

/** Initialize per tuple toast reconstruction support. */
export function ReorderBufferToastInitHash(rb: ReorderBuffer, txn: ReorderBufferTXN): void {
  const hash_ctl = new HASHCTL();
  hash_ctl.keysize = 4;
  hash_ctl.entrysize = ReorderBufferToastEnt.$size, hash_ctl.$entry = ReorderBufferToastEnt;
  hash_ctl.hcxt = rb.context;
  txn.toast_hash = hash_create($("ReorderBufferToastHash"), 5n, hash_ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
}

/**
 * Per toast-chunk handling for toast reconstruction
 *
 * Appends a toast chunk so we can reconstruct it when the tuple "owning" the
 * toasted Datum comes along.
 */
export function ReorderBufferToastAppendChunk(rb: ReorderBuffer, txn: ReorderBufferTXN, relation: RelationData, change: ReorderBufferChange): void {
  let ent: ReorderBufferToastEnt = null;
  let newtup: HeapTupleData = null;
  const found = [false];
  let chunksize: number = 0;
  const isnull = [false];
  let chunk: any = null;
  const desc: TupleDescData = relation.rd_att;
  const chunk_id = scalarBox("u32", 0);
  let chunk_seq: number = 0;
  if (txn.toast_hash === null) {
    ReorderBufferToastInitHash(rb, txn);
  }
  newtup = change.data.tp.newtuple;
  chunk_id[0] = DatumGetObjectId(fastgetattr(newtup, 1, desc, isnull));
  chunk_seq = DatumGetInt32(fastgetattr(newtup, 2, desc, isnull));
  ent = hash_search(txn.toast_hash, typed(chunk_id, "u32"), HASH_ENTER, found);
  if (!found[0]) {
    ent.num_chunks = 0;
    ent.last_chunk_seq = 0;
    ent.size = 0;
    ent.reconstructed = null;
    dlist_init(ent.chunks);
    if (chunk_seq !== 0) {
      throw elog(21, $c, 5172, 'ReorderBufferToastAppendChunk')("got sequence entry %d for toast chunk %u instead of seq 0", chunk_seq, chunk_id[0]);
    }
  } else if (found[0] && chunk_seq !== ent.last_chunk_seq + 1) {
    throw elog(21, $c, 5176, 'ReorderBufferToastAppendChunk')("got sequence entry %d for toast chunk %u instead of seq %d", chunk_seq, chunk_id[0], ent.last_chunk_seq + 1);
  }
  chunk = DatumGetPointer(fastgetattr(newtup, 3, desc, isnull));
  // calculate size so we can allocate the right size at once later
  if (!VARATT_IS_EXTENDED(chunk)) {
    chunksize = VARSIZE(chunk) - VARHDRSZ | 0;
  } else if (VARATT_IS_SHORT(chunk)) {
    // could happen due to heap_form_tuple doing its thing
    chunksize = VARSIZE_SHORT(chunk) - VARHDRSZ_SHORT | 0;
  } else {
    throw elog(21, $c, 5189, 'ReorderBufferToastAppendChunk')("unexpected type of toast chunk");
  }
  ent.size += chunksize;
  ent.last_chunk_seq = chunk_seq;
  ent.num_chunks++;
  dlist_push_tail(ent.chunks, change.node);
}

/**
 * Rejigger change->newtuple to point to in-memory toast tuples instead of
 * on-disk toast tuples that may no longer exist (think DROP TABLE or VACUUM).
 *
 * We cannot replace unchanged toast tuples though, so those will still point
 * to on-disk toast data.
 *
 * While updating the existing change with detoasted tuple data, we need to
 * update the memory accounting info, because the change size will differ.
 * Otherwise the accounting may get out of sync, triggering serialization
 * at unexpected times.
 *
 * We simply subtract size of the change before rejiggering the tuple, and
 * then add the new size. This makes it look like the change was removed
 * and then added back, except it only tweaks the accounting info.
 *
 * In particular it can't trigger serialization, which would be pointless
 * anyway as it happens during commit processing right before handing
 * the change to the output plugin.
 */
export function ReorderBufferToastReplace(rb: ReorderBuffer, txn: ReorderBufferTXN, relation: RelationData, change: ReorderBufferChange): void {
  let desc: TupleDescData = null;
  let natt: number = 0;
  let attrs: Arr<Datum> = null;
  let isnull: Arr<boolean> = null;
  let free: Arr<boolean> = null;
  let tmphtup: HeapTupleData = null;
  let toast_rel: RelationData = null;
  let toast_desc: TupleDescData = null;
  let oldcontext: MemoryContextData = null;
  let newtup: HeapTupleData = null;
  let old_size: number = 0;
  // no toast tuples changed
  if (txn.toast_hash === null) {
    return;
  }
  // We're going to modify the size of the change. So, to make sure the
  // accounting is correct we record the current change size and then after
  // re-computing the change we'll subtract the recorded size and then
  // re-add the new change size at the end. We don't immediately subtract
  // the old size because if there is any error before we add the new size,
  // we will release the changes and that will update the accounting info
  // (subtracting the size from the counters). And we don't want to
  // underflow there.
  old_size = ReorderBufferChangeSize(change);
  oldcontext = MemoryContextSwitchTo(rb.context);
  // we should only have toast tuples in an INSERT or UPDATE
  desc = relation.rd_att;
  toast_rel = RelationIdGetRelation(relation.rd_rel.reltoastrelid);
  if (toast_rel === null) {
    throw elog(21, $c, 5258, 'ReorderBufferToastReplace')("could not open toast relation with OID %u (base relation \"%s\")", relation.rd_rel.reltoastrelid, relation.rd_rel.relname.data);
  }
  toast_desc = toast_rel.rd_att;
  // should we allocate from stack instead?
  attrs = newArray<Datum>(desc.natts, 0);
  isnull = newArray(desc.natts, false);
  free = newArray(desc.natts, false);
  newtup = change.data.tp.newtuple;
  heap_deform_tuple(newtup, desc, attrs, isnull);
  for (natt = 0; natt < desc.natts; natt++) {
    const attr: CompactAttribute = TupleDescCompactAttr(desc, natt);
    let ent: ReorderBufferToastEnt = null;
    let varlena_pointer: Ptr = null;
    // va_rawsize is the size of the original datum -- including header
    let new_datum: Ptr = null;
    let reconstructed: Ptr = null;
    let data_done: number = 0;
    if (attr.attisdropped) {
      continue;
    }
    // not a varlena datatype
    if (attr.attlen !== -1) {
      continue;
    }
    // no data
    if (isnull[natt]) {
      continue;
    }
    // ok, we know we have a toast datum
    varlena_pointer = DatumGetPointer(attrs[natt]);
    // no need to do anything if the tuple isn't external
    if (!VARATT_IS_EXTERNAL(varlena_pointer)) {
      continue;
    }
    const toast_pointer = varatt_external.alloc();
    {
      const attre: Ptr = varlena_pointer;
      memcpy(toast_pointer, VARDATA_EXTERNAL(attre), varatt_external.$size);
    }
    // Check whether the toast tuple changed, replace if so.
    ent = hash_search(txn.toast_hash, refAt(toast_pointer, 8, "u32"), HASH_FIND, null);
    if (ent === null) {
      continue;
    }
    new_datum = palloc0(INDIRECT_POINTER_SIZE);
    free[natt] = true;
    reconstructed = palloc0(toast_pointer.va_rawsize);
    ent.reconstructed = reconstructed;
    const it = new dlist_iter();
    // stitch toast tuple back together from its parts
    for (it.end = ent.chunks, it.cur = it.end.next ? it.end.next : it.end; !samePtr(it.cur, it.end); it.cur = it.cur.next) {
      const cisnull = [false];
      let cchange: ReorderBufferChange = null;
      let ctup: HeapTupleData = null;
      let chunk: any = null;
      cchange = containerOf(it.cur, ReorderBufferChange, 72);
      ctup = cchange.data.tp.newtuple;
      chunk = DatumGetPointer(fastgetattr(ctup, 3, toast_desc, cisnull));
      memcpy(VARDATA(reconstructed).$add(data_done), VARDATA(chunk), VARSIZE(chunk) - VARHDRSZ);
      data_done += VARSIZE(chunk) - VARHDRSZ;
    }
    // make sure its marked as compressed or not
    if (VARATT_EXTERNAL_IS_COMPRESSED(setPlain(varatt_external.alloc(), toast_pointer, 16))) {
      SET_VARSIZE_COMPRESSED(reconstructed, data_done + VARHDRSZ);
    } else {
      SET_VARSIZE(reconstructed, data_done + VARHDRSZ);
    }
    const redirect_pointer = varatt_indirect.alloc();
    memset(redirect_pointer, 0, varatt_indirect.$size);
    redirect_pointer.pointer = reconstructed;
    SET_VARTAG_EXTERNAL(new_datum, VARTAG_INDIRECT);
    memcpy(VARDATA_EXTERNAL(new_datum), redirect_pointer, varatt_indirect.$size);
    attrs[natt] = new_datum ?? 0;
  }
  // Build tuple in separate memory & copy tuple back into the tuplebuf
  // passed to the output plugin. We can't directly heap_fill_tuple() into
  // the tuplebuf because attrs[] will point back into the current content.
  tmphtup = heap_form_tuple(desc, attrs, isnull);
  memcpy(newtup.t_data, tmphtup.t_data, tmphtup.t_len);
  newtup.t_len = tmphtup.t_len;
  // free resources we won't further need, more persistent stuff will be
  // free'd in ReorderBufferToastReset().
  RelationClose(toast_rel);
  pfree(tmphtup);
  for (natt = 0; natt < desc.natts; natt++) {
    if (free[natt]) {
      pfree(DatumGetPointer(attrs[natt]));
    }
  }
  pfree(attrs);
  pfree(typed(free, "bool"));
  pfree(typed(isnull, "bool"));
  MemoryContextSwitchTo(oldcontext);
  // subtract the old change size
  ReorderBufferChangeMemoryUpdate(rb, change, null, false, old_size);
  // now add the change back, with the correct size
  ReorderBufferChangeMemoryUpdate(rb, change, null, true, ReorderBufferChangeSize(change));
}

/** Free all resources allocated for toast reconstruction. */
export function ReorderBufferToastReset(rb: ReorderBuffer, txn: ReorderBufferTXN): void {
  let ent: ReorderBufferToastEnt = null;
  if (txn.toast_hash === null) {
    return;
  }
  const hstat = new HASH_SEQ_STATUS();
  // sequentially walk over the hash and free everything
  hash_seq_init(hstat, txn.toast_hash);
  while ((ent = hash_seq_search(hstat)) !== null) {
    if (ent.reconstructed !== null) {
      pfree(ent.reconstructed);
    }
    const it = new dlist_mutable_iter();
    for (it.end = ent.chunks, it.cur = it.end.next ? it.end.next : it.end, it.next = it.cur.next; !samePtr(it.cur, it.end); it.cur = it.next, it.next = it.cur.next) {
      const change: ReorderBufferChange = containerOf(it.cur, ReorderBufferChange, 72);
      dlist_delete(change.node);
      ReorderBufferFreeChange(rb, change, true);
    }
  }
  hash_destroy(txn.toast_hash);
  txn.toast_hash = null;
}

// Visibility support for logical decoding
//
//
// Lookup actual cmin/cmax values when using decoding snapshot. We can't
// always rely on stored cmin/cmax values because of two scenarios:
//
// * A tuple got changed multiple times during a single transaction and thus
//  has got a combo CID. Combo CIDs are only valid for the duration of a
//  single transaction.
// * A tuple with a cmin but no cmax (and thus no combo CID) got
//  deleted/updated in another transaction than the one which created it
//  which we are looking at right now. As only one of cmin, cmax or combo CID
//  is actually stored in the heap we don't have access to the value we
//  need anymore.
//
// To resolve those problems we have a per-transaction hash of (cmin,
// cmax) tuples keyed by (relfilelocator, ctid) which contains the actual
// (cmin, cmax) values. That also takes care of combo CIDs by simply
// not caring about them at all. As we have the real cmin/cmax values
// combo CIDs aren't interesting.
//
// As we only care about catalog tuples here the overhead of this
// hashtable should be acceptable.
//
// Heap rewrites complicate this a bit, check rewriteheap.c for
// details.

// struct for sorting mapping files by LSN efficiently

/**
 * Apply a single mapping file to tuplecid_data.
 *
 * The mapping file has to have been verified to be a) committed b) for our
 * transaction c) applied in LSN order.
 */
export function ApplyLogicalMappingFile(tuplecid_data: HTAB, fname: Ptr): void {
  let fd: number = 0;
  let readBytes: number = 0;
  const path = newBytes(1024);
  pg_sprintf(path, "%s/%s", "pg_logical/mappings", fname);
  fd = OpenTransientFile(path, O_RDONLY | PG_BINARY);
  if (fd < 0) {
    throw ereport(21, $c, 5514, 'ApplyLogicalMappingFile')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path));
  }
  const map = LogicalRewriteMappingData.alloc();
  while (true) {
    let ent: ReorderBufferTupleCidEnt = null;
    let new_ent: ReorderBufferTupleCidEnt = null;
    const found = [false];
    const key = new ReorderBufferTupleCidKey();
    // be careful about padding
    // read all mappings till the end of the file
    pgstat_report_wait_start(WAIT_EVENT_REORDER_LOGICAL_MAPPING_READ);
    readBytes = read(fd, map, sizeof(LogicalRewriteMappingData)) | 0;
    pgstat_report_wait_end();
    if (readBytes < 0) {
      throw ereport(21, $c, 5534, 'ApplyLogicalMappingFile')(errcode_for_file_access(), errmsg("could not read file \"%s\": %m", path));
    } else if (readBytes === 0) {
      // EOF
      break;
    } else if (readBytes !== sizeof(LogicalRewriteMappingData)) {
      throw ereport(21, $c, 5541, 'ApplyLogicalMappingFile')(errcode_for_file_access(), errmsg("could not read from file \"%s\": read %d instead of %d bytes", path, readBytes, sizeof(LogicalRewriteMappingData)));
    }
    setPlain(key.rlocator, map, 12);
    ItemPointerCopy(map.old_tid, key.tid);
    ent = hash_search(tuplecid_data, key, HASH_FIND, null);
    // no existing mapping, no need to update
    if (ent === null) {
      continue;
    }
    setPlain(key.rlocator, map.new_locator, 12);
    ItemPointerCopy(map.new_tid, key.tid);
    new_ent = hash_search(tuplecid_data, key, HASH_ENTER, found);
    if (found[0]) {
      // Make sure the existing mapping makes sense. We sometime update
      // old records that did not yet have a cmax (e.g. pg_class' own
      // entry while rewriting it) during rewrites, so allow that.
    } else {
      // update mapping
      new_ent.cmin = ent.cmin;
      new_ent.cmax = ent.cmax;
      new_ent.combocid = ent.combocid;
    }
  }
  if (CloseTransientFile(fd) !== 0) {
    throw ereport(21, $c, 5586, 'ApplyLogicalMappingFile')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", path));
  }
}

/** Check whether the TransactionId 'xid' is in the pre-sorted array 'xip'. */
export function TransactionIdInArray(xid_in: TransactionId, xip: Arr<TransactionId>, num: number): boolean {
  const xid = scalarBox("u32", xid_in);
  return bsearch(typed(xid, "u32"), typed(xip, "u32"), num, 4, xidComparator) !== null;
}

/** list_sort() comparator for sorting RewriteMappingFiles in LSN order. */
export function file_sort_by_lsn(a_p: ListCell, b_p: ListCell): number {
  const a: RewriteMappingFile = a_p.ptr_value;
  const b: RewriteMappingFile = b_p.ptr_value;
  return pg_cmp_u64(BigInt(a.lsn), BigInt(b.lsn));
}

/**
 * Apply any existing logical remapping files if there are any targeted at our
 * transaction for relid.
 */
export function UpdateLogicalMappings(tuplecid_data: HTAB, relid: Oid, snapshot: SnapshotData): void {
  let mapping_dir: DIR = null;
  let mapping_de: dirent = null;
  let files: List = null;
  let file: ListCell = null;
  const dboid: Oid = IsSharedRelation(relid) ? InvalidOid : MyDatabaseId;
  mapping_dir = AllocateDir($("pg_logical/mappings"));
  while ((mapping_de = ReadDir(mapping_dir, $("pg_logical/mappings"))) !== null) {
    const f_dboid = [0];
    const f_relid = [0];
    const f_mapped_xid = [0];
    const f_create_xid = [0];
    let f_lsn: XLogRecPtr = 0;
    const f_hi = [0];
    const f_lo = [0];
    let f: RewriteMappingFile = null;
    if (strcmp(mapping_de.d_name, $(".")) === 0 || strcmp(mapping_de.d_name, $("..")) === 0) {
      continue;
    }
    // Ignore files that aren't ours
    if (strncmp(mapping_de.d_name, $("map-"), 4) !== 0) {
      continue;
    }
    if (sscanf(mapping_de.d_name, "map-%x-%x-%X_%X-%x-%x", f_dboid, f_relid, f_hi, f_lo, f_mapped_xid, f_create_xid) !== 6) {
      throw elog(21, $c, 5650, 'UpdateLogicalMappings')("could not parse filename \"%s\"", mapping_de.d_name);
    }
    f_lsn = Number(BigInt.asUintN(64, BigInt(f_hi[0]) << 32n) | BigInt(f_lo[0]));
    // mapping for another database
    if (f_dboid[0] !== dboid) {
      continue;
    }
    // mapping for another relation
    if (f_relid[0] !== relid) {
      continue;
    }
    // did the creating transaction abort?
    if (!TransactionIdDidCommit(f_create_xid[0])) {
      continue;
    }
    // not for our transaction
    if (!TransactionIdInArray(f_mapped_xid[0], snapshot.subxip, snapshot.subxcnt)) {
      continue;
    }
    // ok, relevant, queue for apply
    f = new RewriteMappingFile();
    f.lsn = f_lsn;
    strcpy(f.fname, mapping_de.d_name);
    files = lappend(files, f);
  }
  FreeDir(mapping_dir);
  // sort files so we apply them in LSN order
  list_sort(files, file_sort_by_lsn);
  for (let file__state = { l: files, i: 0 } as ForEachState; file__state.l !== null && file__state.i < file__state.l.length ? (file = ListCell.at(file__state.l.elements, file__state.i), 1) : (file = null, 0); file__state.i++) {
    const f: RewriteMappingFile = file.ptr_value;
    elog(14, $c, 5685, 'UpdateLogicalMappings')?.("applying mapping: \"%s\" in %u", f.fname, snapshot.subxip[0]);
    ApplyLogicalMappingFile(tuplecid_data, f.fname);
    pfree(f);
  }
}

/**
 * Lookup cmin/cmax of a tuple, during logical decoding where we can't rely on
 * combo CIDs.
 */
export function ResolveCminCmaxDuringDecoding(tuplecid_data: HTAB, snapshot: SnapshotData, htup: HeapTupleData, buffer: Buffer, cmin: Arr<CommandId>, cmax: Arr<CommandId>): boolean {
  let key: ReorderBufferTupleCidKey;
  let ent: ReorderBufferTupleCidEnt = null;
  let forkno = [0];
  let blockno = [0];
  let updated_mapping: boolean = false;
  key = new ReorderBufferTupleCidKey();
  updated_mapping = false;
  // Return unresolved if tuplecid_data is not valid.  That's because when
  // streaming in-progress transactions we may run into tuples with the CID
  // before actually decoding them.  Think e.g. about INSERT followed by
  // TRUNCATE, where the TRUNCATE may not be decoded yet when applying the
  // INSERT.  So in such cases, we assume the CID is from the future
  // command.
  if (tuplecid_data === null) {
    return false;
  }
  // be careful about padding
  key.$zero();
  // get relfilelocator from the buffer, no convenient way to access it
  // other than that.
  BufferGetTag(buffer, key.rlocator, forkno, blockno);
  // tuples can only be in the main fork
  ItemPointerCopy(htup.t_self, key.tid);
  restart$again: for (;;) {
    ent = hash_search(tuplecid_data, key, HASH_FIND, null);
    // failed to find a mapping, check whether the table was rewritten and
    // apply mapping if so, but only do that once - there can be no new
    // mappings while we are in here since we have to hold a lock on the
    // relation.
    if (ent === null && !updated_mapping) {
      UpdateLogicalMappings(tuplecid_data, htup.t_tableOid, snapshot);
      // now check but don't update for a mapping again
      updated_mapping = true;
      continue restart$again;
    } else if (ent === null) {
      return false;
    }
    if (cmin) {
      cmin[0] = ent.cmin;
    }
    if (cmax) {
      cmax[0] = ent.cmax;
    }
    return true;
  }
}

/**
 * Count invalidation messages of specified transaction.
 *
 * Returns number of messages, and msgs is set to the pointer of the linked
 * list for the messages.
 */
export function ReorderBufferGetInvalidations(rb: ReorderBuffer, xid: TransactionId, msgs: Arr<SharedInvalidationMessage>): number {
  let txn: ReorderBufferTXN = null;
  txn = ReorderBufferTXNByXid(rb, xid, false, null, InvalidXLogRecPtr, false);
  if (txn === null) {
    return 0;
  }
  msgs[0] = txn.invalidations;
  return txn.ninvalidations;
}
