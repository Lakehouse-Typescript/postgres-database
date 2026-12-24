import { RelFileLocator } from '../storage/relfilelocator.ts';
import { SharedInvalidationMessage } from '../storage/sinval.ts';
import { Arr, Layout, Mem, Ptr, Struct, View, allocator, arrIn, asView, elemAt, getPtr, reserve, reserved, setArr, setPtr } from '../../runtime/c.ts';
import type { XLogRecPtr } from './xlogdefs.ts';
import type { SubTransactionId, TransactionId } from '../c.ts';
import type { TimestampTz } from '../datatype/timestamp.ts';
import type { Oid } from '../postgres_ext.ts';

export const XACT_FLAGS_ACCESSEDTEMPNAMESPACE = 1;
export const MinSizeOfXactCommit = 8;
export const XLOG_XACT_HAS_INFO = 128;
export const XACT_XINFO_HAS_DBINFO = 1;
export const XACT_XINFO_HAS_SUBXACTS = 2;
export const MinSizeOfXactSubxacts = 4;
export const XACT_XINFO_HAS_RELFILELOCATORS = 4;
export const MinSizeOfXactRelfileLocators = 4;
export const XACT_XINFO_HAS_DROPPED_STATS = 256;
export const MinSizeOfXactStatsItems = 4;
export const XACT_XINFO_HAS_INVALS = 8;
export const MinSizeOfXactInvals = 4;
export const XACT_XINFO_HAS_TWOPHASE = 16;
export const XACT_XINFO_HAS_GID = 128;
export const XACT_XINFO_HAS_ORIGIN = 32;
export const MinSizeOfXactAbort = 8;
export const XLOG_XACT_OPMASK = 112;
export const XLOG_XACT_COMMIT = 0;
export const XLOG_XACT_COMMIT_PREPARED = 48;
export const XLOG_XACT_ABORT = 32;
export const XLOG_XACT_ABORT_PREPARED = 64;
export const XLOG_XACT_PREPARE = 16;
export const XLOG_XACT_ASSIGNMENT = 80;
export const XLOG_XACT_INVALIDATIONS = 96;
export const GIDSIZE = 200;
export const XACT_FLAGS_ACQUIREDACCESSEXCLUSIVELOCK = 2;
export const XACT_READ_COMMITTED = 1;
export const SYNCHRONOUS_COMMIT_ON = 3;
export const MinSizeOfXactAssignment = 8;
export const XACT_FLAGS_NEEDIMMEDIATECOMMIT = 4;
export const XACT_COMPLETION_UPDATE_RELCACHE_FILE = 1073741824;
export const XACT_COMPLETION_FORCE_SYNC_COMMIT = 2147483648;
export const XACT_XINFO_HAS_AE_LOCKS = 64;
export const XACT_COMPLETION_APPLY_FEEDBACK = 536870912;
export const XACT_REPEATABLE_READ = 2;
export const XACT_SERIALIZABLE = 3;
export const XACT_FLAGS_PIPELINING = 8;
export const XACT_READ_UNCOMMITTED = 0;

/** start- and end-of-transaction callbacks for dynamically loaded modules */

export const XACT_EVENT_COMMIT: number = 0;
export const XACT_EVENT_PARALLEL_COMMIT: number = 1;
export const XACT_EVENT_ABORT: number = 2;
export const XACT_EVENT_PARALLEL_ABORT: number = 3;
export const XACT_EVENT_PREPARE: number = 4;
export const XACT_EVENT_PRE_COMMIT: number = 5;
export const XACT_EVENT_PARALLEL_PRE_COMMIT: number = 6;
export const XACT_EVENT_PRE_PREPARE: number = 7;
export const SUBXACT_EVENT_START_SUB: number = 0;
export const SUBXACT_EVENT_COMMIT_SUB: number = 1;
export const SUBXACT_EVENT_ABORT_SUB: number = 2;
export const SUBXACT_EVENT_PRE_COMMIT_SUB: number = 3;
export type SyncCommitLevel = number;
export const SYNCHRONOUS_COMMIT_OFF: number = 0;
export const SYNCHRONOUS_COMMIT_LOCAL_FLUSH: number = 1;
export const SYNCHRONOUS_COMMIT_REMOTE_WRITE: number = 2;
export const SYNCHRONOUS_COMMIT_REMOTE_FLUSH: number = 3;
export const SYNCHRONOUS_COMMIT_REMOTE_APPLY: number = 4;
export type XactCallback = (a0: XactEvent, a1: any) => void;
export type XactEvent = number;
export type SubXactCallback = (a0: SubXactEvent, a1: SubTransactionId, a2: SubTransactionId, a3: any) => void;
export type SubXactEvent = number;

/** Data structure for Save/RestoreTransactionCharacteristics */
export class SavedTransactionCharacteristics extends Struct {
  save_XactIsoLevel: number = 0;
  save_XactReadOnly: boolean = false;
  save_XactDeferrable: boolean = false;
  $copy(s: any): void { this.save_XactIsoLevel = s.save_XactIsoLevel; this.save_XactReadOnly = s.save_XactReadOnly; this.save_XactDeferrable = s.save_XactDeferrable; }
  $clear(): void { this.save_XactIsoLevel = 0; this.save_XactReadOnly = false; this.save_XactDeferrable = false; }
  static at(p: SavedTransactionCharacteristics, i: number): SavedTransactionCharacteristics { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["save_XactIsoLevel", 0, "i32", 0], ["save_XactReadOnly", 4, "bool", 0], ["save_XactDeferrable", 5, "bool", 0]];
}

export class xl_xact_assignment extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** assigned XID's top-level XID */
  get xtop(): TransactionId { return this.$m.getU32(this.$o); }
  set xtop(v: TransactionId) { this.$m.setU32(this.$o, v); }
  /** number of subtransaction XIDs */
  get nsubxacts(): number { return this.$m.getI32(this.$o + 4); }
  set nsubxacts(v: number) { this.$m.setI32(this.$o + 4, v); }
  /** assigned subxids */
  xsub$at(i: number): TransactionId { return this.$m.getU32(this.$o + 8 + i * 4); }
  xsub$put(i: number, v: TransactionId): TransactionId { this.$m.setU32(this.$o + 8 + i * 4, v); return v; }
  get xsub(): Arr<TransactionId> { return arrIn(this.$m, this.$o + 8, "u32", -1) as any; }
  set xsub(v: Arr<TransactionId>) { setArr(this.xsub, v, -1); }
  static of(p: any): xl_xact_assignment { return p === null || p.constructor === xl_xact_assignment ? p : p.$m !== undefined ? new xl_xact_assignment(p.$m, p.$o) : asView(xl_xact_assignment, p); }
  static at(p: Ptr, i: number): xl_xact_assignment { return new xl_xact_assignment(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): xl_xact_assignment { return new xl_xact_assignment(p.$m, p.$o + n); }
  static alloc(n: number = 8): xl_xact_assignment { const o = reserve(n); return new xl_xact_assignment(reserved, o); }
  static palloc(n: number = 8): xl_xact_assignment { const o = allocator.take(allocator.current(), n); return new xl_xact_assignment(reserved, o); }
  static $size = 8;
}

export class xl_xact_xinfo extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get xinfo(): number { return this.$m.getU32(this.$o); }
  set xinfo(v: number) { this.$m.setU32(this.$o, v); }
  static of(p: any): xl_xact_xinfo { return p === null || p.constructor === xl_xact_xinfo ? p : p.$m !== undefined ? new xl_xact_xinfo(p.$m, p.$o) : asView(xl_xact_xinfo, p); }
  static at(p: Ptr, i: number): xl_xact_xinfo { return new xl_xact_xinfo(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): xl_xact_xinfo { return new xl_xact_xinfo(p.$m, p.$o + n); }
  static alloc(n: number = 4): xl_xact_xinfo { const o = reserve(n); return new xl_xact_xinfo(reserved, o); }
  static palloc(n: number = 4): xl_xact_xinfo { const o = allocator.take(allocator.current(), n); return new xl_xact_xinfo(reserved, o); }
  static $size = 4;
}

export class xl_xact_dbinfo extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** MyDatabaseId */
  get dbId(): Oid { return this.$m.getU32(this.$o); }
  set dbId(v: Oid) { this.$m.setU32(this.$o, v); }
  /** MyDatabaseTableSpace */
  get tsId(): Oid { return this.$m.getU32(this.$o + 4); }
  set tsId(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  static of(p: any): xl_xact_dbinfo { return p === null || p.constructor === xl_xact_dbinfo ? p : p.$m !== undefined ? new xl_xact_dbinfo(p.$m, p.$o) : asView(xl_xact_dbinfo, p); }
  static at(p: Ptr, i: number): xl_xact_dbinfo { return new xl_xact_dbinfo(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): xl_xact_dbinfo { return new xl_xact_dbinfo(p.$m, p.$o + n); }
  static alloc(n: number = 8): xl_xact_dbinfo { const o = reserve(n); return new xl_xact_dbinfo(reserved, o); }
  static palloc(n: number = 8): xl_xact_dbinfo { const o = allocator.take(allocator.current(), n); return new xl_xact_dbinfo(reserved, o); }
  static $size = 8;
}

export class xl_xact_subxacts extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** number of subtransaction XIDs */
  get nsubxacts(): number { return this.$m.getI32(this.$o); }
  set nsubxacts(v: number) { this.$m.setI32(this.$o, v); }
  subxacts$at(i: number): TransactionId { return this.$m.getU32(this.$o + 4 + i * 4); }
  subxacts$put(i: number, v: TransactionId): TransactionId { this.$m.setU32(this.$o + 4 + i * 4, v); return v; }
  get subxacts(): Arr<TransactionId> { return arrIn(this.$m, this.$o + 4, "u32", -1) as any; }
  set subxacts(v: Arr<TransactionId>) { setArr(this.subxacts, v, -1); }
  static of(p: any): xl_xact_subxacts { return p === null || p.constructor === xl_xact_subxacts ? p : p.$m !== undefined ? new xl_xact_subxacts(p.$m, p.$o) : asView(xl_xact_subxacts, p); }
  static at(p: Ptr, i: number): xl_xact_subxacts { return new xl_xact_subxacts(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): xl_xact_subxacts { return new xl_xact_subxacts(p.$m, p.$o + n); }
  static alloc(n: number = 4): xl_xact_subxacts { const o = reserve(n); return new xl_xact_subxacts(reserved, o); }
  static palloc(n: number = 4): xl_xact_subxacts { const o = allocator.take(allocator.current(), n); return new xl_xact_subxacts(reserved, o); }
  static $size = 4;
}

export class xl_xact_relfilelocators extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** number of relations */
  get nrels(): number { return this.$m.getI32(this.$o); }
  set nrels(v: number) { this.$m.setI32(this.$o, v); }
  get xlocators(): RelFileLocator { return new RelFileLocator(this.$m, this.$o + 4); }
  set xlocators(v: RelFileLocator) { setArr(this.xlocators, v, -1); }
  static of(p: any): xl_xact_relfilelocators { return p === null || p.constructor === xl_xact_relfilelocators ? p : p.$m !== undefined ? new xl_xact_relfilelocators(p.$m, p.$o) : asView(xl_xact_relfilelocators, p); }
  static at(p: Ptr, i: number): xl_xact_relfilelocators { return new xl_xact_relfilelocators(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): xl_xact_relfilelocators { return new xl_xact_relfilelocators(p.$m, p.$o + n); }
  static alloc(n: number = 4): xl_xact_relfilelocators { const o = reserve(n); return new xl_xact_relfilelocators(reserved, o); }
  static palloc(n: number = 4): xl_xact_relfilelocators { const o = allocator.take(allocator.current(), n); return new xl_xact_relfilelocators(reserved, o); }
  static $size = 4;
}

/**
 * A transactionally dropped statistics entry.
 *
 * Declared here rather than pgstat.h because pgstat.h can't be included from
 * frontend code, but the WAL format needs to be readable by frontend
 * programs.
 */
export class xl_xact_stats_item extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get kind(): number { return this.$m.getI32(this.$o); }
  set kind(v: number) { this.$m.setI32(this.$o, v); }
  get dboid(): Oid { return this.$m.getU32(this.$o + 4); }
  set dboid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get objid_lo(): number { return this.$m.getU32(this.$o + 8); }
  set objid_lo(v: number) { this.$m.setU32(this.$o + 8, v); }
  get objid_hi(): number { return this.$m.getU32(this.$o + 12); }
  set objid_hi(v: number) { this.$m.setU32(this.$o + 12, v); }
  static of(p: any): xl_xact_stats_item { return p === null || p.constructor === xl_xact_stats_item ? p : p.$m !== undefined ? new xl_xact_stats_item(p.$m, p.$o) : asView(xl_xact_stats_item, p); }
  static at(p: Ptr, i: number): xl_xact_stats_item { return new xl_xact_stats_item(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): xl_xact_stats_item { return new xl_xact_stats_item(p.$m, p.$o + n); }
  static alloc(n: number = 16): xl_xact_stats_item { const o = reserve(n); return new xl_xact_stats_item(reserved, o); }
  static palloc(n: number = 16): xl_xact_stats_item { const o = allocator.take(allocator.current(), n); return new xl_xact_stats_item(reserved, o); }
  static $size = 16;
}

export class xl_xact_stats_items extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get nitems(): number { return this.$m.getI32(this.$o); }
  set nitems(v: number) { this.$m.setI32(this.$o, v); }
  get items(): xl_xact_stats_item { return new xl_xact_stats_item(this.$m, this.$o + 4); }
  set items(v: xl_xact_stats_item) { setArr(this.items, v, -1); }
  static of(p: any): xl_xact_stats_items { return p === null || p.constructor === xl_xact_stats_items ? p : p.$m !== undefined ? new xl_xact_stats_items(p.$m, p.$o) : asView(xl_xact_stats_items, p); }
  static at(p: Ptr, i: number): xl_xact_stats_items { return new xl_xact_stats_items(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): xl_xact_stats_items { return new xl_xact_stats_items(p.$m, p.$o + n); }
  static alloc(n: number = 4): xl_xact_stats_items { const o = reserve(n); return new xl_xact_stats_items(reserved, o); }
  static palloc(n: number = 4): xl_xact_stats_items { const o = allocator.take(allocator.current(), n); return new xl_xact_stats_items(reserved, o); }
  static $size = 4;
}

export class xl_xact_invals extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** number of shared inval msgs */
  get nmsgs(): number { return this.$m.getI32(this.$o); }
  set nmsgs(v: number) { this.$m.setI32(this.$o, v); }
  get msgs(): SharedInvalidationMessage { return new SharedInvalidationMessage(this.$m, this.$o + 4); }
  set msgs(v: SharedInvalidationMessage) { setArr(this.msgs, v, -1); }
  static of(p: any): xl_xact_invals { return p === null || p.constructor === xl_xact_invals ? p : p.$m !== undefined ? new xl_xact_invals(p.$m, p.$o) : asView(xl_xact_invals, p); }
  static at(p: Ptr, i: number): xl_xact_invals { return new xl_xact_invals(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): xl_xact_invals { return new xl_xact_invals(p.$m, p.$o + n); }
  static alloc(n: number = 4): xl_xact_invals { const o = reserve(n); return new xl_xact_invals(reserved, o); }
  static palloc(n: number = 4): xl_xact_invals { const o = allocator.take(allocator.current(), n); return new xl_xact_invals(reserved, o); }
  static $size = 4;
}

export class xl_xact_twophase extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get xid(): TransactionId { return this.$m.getU32(this.$o); }
  set xid(v: TransactionId) { this.$m.setU32(this.$o, v); }
  static of(p: any): xl_xact_twophase { return p === null || p.constructor === xl_xact_twophase ? p : p.$m !== undefined ? new xl_xact_twophase(p.$m, p.$o) : asView(xl_xact_twophase, p); }
  static at(p: Ptr, i: number): xl_xact_twophase { return new xl_xact_twophase(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): xl_xact_twophase { return new xl_xact_twophase(p.$m, p.$o + n); }
  static alloc(n: number = 4): xl_xact_twophase { const o = reserve(n); return new xl_xact_twophase(reserved, o); }
  static palloc(n: number = 4): xl_xact_twophase { const o = allocator.take(allocator.current(), n); return new xl_xact_twophase(reserved, o); }
  static $size = 4;
}

export class xl_xact_origin extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get origin_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o); }
  set origin_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o, v); }
  get origin_timestamp(): TimestampTz { return this.$m.getI64(this.$o + 8); }
  set origin_timestamp(v: TimestampTz) { this.$m.setI64(this.$o + 8, v); }
  static of(p: any): xl_xact_origin { return p === null || p.constructor === xl_xact_origin ? p : p.$m !== undefined ? new xl_xact_origin(p.$m, p.$o) : asView(xl_xact_origin, p); }
  static at(p: Ptr, i: number): xl_xact_origin { return new xl_xact_origin(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): xl_xact_origin { return new xl_xact_origin(p.$m, p.$o + n); }
  static alloc(n: number = 16): xl_xact_origin { const o = reserve(n); return new xl_xact_origin(reserved, o); }
  static palloc(n: number = 16): xl_xact_origin { const o = allocator.take(allocator.current(), n); return new xl_xact_origin(reserved, o); }
  static $size = 16;
}

export class xl_xact_commit extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** time of commit */
  get xact_time(): TimestampTz { return this.$m.getI64(this.$o); }
  set xact_time(v: TimestampTz) { this.$m.setI64(this.$o, v); }
  static of(p: any): xl_xact_commit { return p === null || p.constructor === xl_xact_commit ? p : p.$m !== undefined ? new xl_xact_commit(p.$m, p.$o) : asView(xl_xact_commit, p); }
  static at(p: Ptr, i: number): xl_xact_commit { return new xl_xact_commit(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): xl_xact_commit { return new xl_xact_commit(p.$m, p.$o + n); }
  static alloc(n: number = 8): xl_xact_commit { const o = reserve(n); return new xl_xact_commit(reserved, o); }
  static palloc(n: number = 8): xl_xact_commit { const o = allocator.take(allocator.current(), n); return new xl_xact_commit(reserved, o); }
  static $size = 8;
}

export class xl_xact_abort extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** time of abort */
  get xact_time(): TimestampTz { return this.$m.getI64(this.$o); }
  set xact_time(v: TimestampTz) { this.$m.setI64(this.$o, v); }
  static of(p: any): xl_xact_abort { return p === null || p.constructor === xl_xact_abort ? p : p.$m !== undefined ? new xl_xact_abort(p.$m, p.$o) : asView(xl_xact_abort, p); }
  static at(p: Ptr, i: number): xl_xact_abort { return new xl_xact_abort(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): xl_xact_abort { return new xl_xact_abort(p.$m, p.$o + n); }
  static alloc(n: number = 8): xl_xact_abort { const o = reserve(n); return new xl_xact_abort(reserved, o); }
  static palloc(n: number = 8): xl_xact_abort { const o = allocator.take(allocator.current(), n); return new xl_xact_abort(reserved, o); }
  static $size = 8;
}

export class xl_xact_prepare extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** format identifier */
  get magic(): number { return this.$m.getU32(this.$o); }
  set magic(v: number) { this.$m.setU32(this.$o, v); }
  /** actual file length */
  get total_len(): number { return this.$m.getU32(this.$o + 4); }
  set total_len(v: number) { this.$m.setU32(this.$o + 4, v); }
  /** original transaction XID */
  get xid(): TransactionId { return this.$m.getU32(this.$o + 8); }
  set xid(v: TransactionId) { this.$m.setU32(this.$o + 8, v); }
  /** OID of database it was in */
  get database(): Oid { return this.$m.getU32(this.$o + 12); }
  set database(v: Oid) { this.$m.setU32(this.$o + 12, v); }
  /** time of preparation */
  get prepared_at(): TimestampTz { return this.$m.getI64(this.$o + 16); }
  set prepared_at(v: TimestampTz) { this.$m.setI64(this.$o + 16, v); }
  /** user running the transaction */
  get owner(): Oid { return this.$m.getU32(this.$o + 24); }
  set owner(v: Oid) { this.$m.setU32(this.$o + 24, v); }
  /** number of following subxact XIDs */
  get nsubxacts(): number { return this.$m.getI32(this.$o + 28); }
  set nsubxacts(v: number) { this.$m.setI32(this.$o + 28, v); }
  /** number of delete-on-commit rels */
  get ncommitrels(): number { return this.$m.getI32(this.$o + 32); }
  set ncommitrels(v: number) { this.$m.setI32(this.$o + 32, v); }
  /** number of delete-on-abort rels */
  get nabortrels(): number { return this.$m.getI32(this.$o + 36); }
  set nabortrels(v: number) { this.$m.setI32(this.$o + 36, v); }
  /** number of stats to drop on commit */
  get ncommitstats(): number { return this.$m.getI32(this.$o + 40); }
  set ncommitstats(v: number) { this.$m.setI32(this.$o + 40, v); }
  /** number of stats to drop on abort */
  get nabortstats(): number { return this.$m.getI32(this.$o + 44); }
  set nabortstats(v: number) { this.$m.setI32(this.$o + 44, v); }
  /** number of cache invalidation messages */
  get ninvalmsgs(): number { return this.$m.getI32(this.$o + 48); }
  set ninvalmsgs(v: number) { this.$m.setI32(this.$o + 48, v); }
  /** does relcache init file need invalidation? */
  get initfileinval(): boolean { return this.$m.getBool(this.$o + 52); }
  set initfileinval(v: boolean) { this.$m.setBool(this.$o + 52, v); }
  /** length of the GID - GID follows the header */
  get gidlen(): number { return this.$m.getU16(this.$o + 54); }
  set gidlen(v: number) { this.$m.setU16(this.$o + 54, v); }
  /** lsn of this record at origin node */
  get origin_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o + 56); }
  set origin_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o + 56, v); }
  /** time of prepare at origin node */
  get origin_timestamp(): TimestampTz { return this.$m.getI64(this.$o + 64); }
  set origin_timestamp(v: TimestampTz) { this.$m.setI64(this.$o + 64, v); }
  static of(p: any): xl_xact_prepare { return p === null || p.constructor === xl_xact_prepare ? p : p.$m !== undefined ? new xl_xact_prepare(p.$m, p.$o) : asView(xl_xact_prepare, p); }
  static at(p: Ptr, i: number): xl_xact_prepare { return new xl_xact_prepare(p.$m, p.$o + i * 72); }
  static from(p: Ptr, n: number): xl_xact_prepare { return new xl_xact_prepare(p.$m, p.$o + n); }
  static alloc(n: number = 72): xl_xact_prepare { const o = reserve(n); return new xl_xact_prepare(reserved, o); }
  static palloc(n: number = 72): xl_xact_prepare { const o = allocator.take(allocator.current(), n); return new xl_xact_prepare(reserved, o); }
  static $size = 72;
}

/**
 * Commit/Abort records in the above form are a bit verbose to parse, so
 * there's a deconstructed versions generated by ParseCommit/AbortRecord() for
 * easier consumption.
 */
export class xl_xact_parsed_commit extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get xact_time(): TimestampTz { return this.$m.getI64(this.$o); }
  set xact_time(v: TimestampTz) { this.$m.setI64(this.$o, v); }
  get xinfo(): number { return this.$m.getU32(this.$o + 8); }
  set xinfo(v: number) { this.$m.setU32(this.$o + 8, v); }
  /** MyDatabaseId */
  get dbId(): Oid { return this.$m.getU32(this.$o + 12); }
  set dbId(v: Oid) { this.$m.setU32(this.$o + 12, v); }
  /** MyDatabaseTableSpace */
  get tsId(): Oid { return this.$m.getU32(this.$o + 16); }
  set tsId(v: Oid) { this.$m.setU32(this.$o + 16, v); }
  get nsubxacts(): number { return this.$m.getI32(this.$o + 20); }
  set nsubxacts(v: number) { this.$m.setI32(this.$o + 20, v); }
  get subxacts(): Arr<TransactionId> { return getPtr(this.$m, this.$o + 24, "u32") as any; }
  set subxacts(v: Arr<TransactionId>) { setPtr(this.$m, this.$o + 24, v); }
  get nrels(): number { return this.$m.getI32(this.$o + 32); }
  set nrels(v: number) { this.$m.setI32(this.$o + 32, v); }
  get xlocators(): RelFileLocator { return getPtr(this.$m, this.$o + 40, RelFileLocator) as any; }
  set xlocators(v: RelFileLocator) { setPtr(this.$m, this.$o + 40, v); }
  get nstats(): number { return this.$m.getI32(this.$o + 48); }
  set nstats(v: number) { this.$m.setI32(this.$o + 48, v); }
  get stats(): xl_xact_stats_item { return getPtr(this.$m, this.$o + 56, xl_xact_stats_item) as any; }
  set stats(v: xl_xact_stats_item) { setPtr(this.$m, this.$o + 56, v); }
  get nmsgs(): number { return this.$m.getI32(this.$o + 64); }
  set nmsgs(v: number) { this.$m.setI32(this.$o + 64, v); }
  get msgs(): SharedInvalidationMessage { return getPtr(this.$m, this.$o + 72, SharedInvalidationMessage) as any; }
  set msgs(v: SharedInvalidationMessage) { setPtr(this.$m, this.$o + 72, v); }
  /** only for 2PC */
  get twophase_xid(): TransactionId { return this.$m.getU32(this.$o + 80); }
  set twophase_xid(v: TransactionId) { this.$m.setU32(this.$o + 80, v); }
  /** only for 2PC */
  twophase_gid$at(i: number): number { return this.$m.getI8(this.$o + 84 + i); }
  twophase_gid$put(i: number, v: number): number { this.$m.setI8(this.$o + 84 + i, v); return v; }
  get twophase_gid(): Ptr { return new Ptr(this.$m, this.$o + 84); }
  set twophase_gid(v: Ptr) { setArr(this.twophase_gid, v, 200); }
  /** only for 2PC */
  get nabortrels(): number { return this.$m.getI32(this.$o + 284); }
  set nabortrels(v: number) { this.$m.setI32(this.$o + 284, v); }
  /** only for 2PC */
  get abortlocators(): RelFileLocator { return getPtr(this.$m, this.$o + 288, RelFileLocator) as any; }
  set abortlocators(v: RelFileLocator) { setPtr(this.$m, this.$o + 288, v); }
  /** only for 2PC */
  get nabortstats(): number { return this.$m.getI32(this.$o + 296); }
  set nabortstats(v: number) { this.$m.setI32(this.$o + 296, v); }
  /** only for 2PC */
  get abortstats(): xl_xact_stats_item { return getPtr(this.$m, this.$o + 304, xl_xact_stats_item) as any; }
  set abortstats(v: xl_xact_stats_item) { setPtr(this.$m, this.$o + 304, v); }
  get origin_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o + 312); }
  set origin_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o + 312, v); }
  get origin_timestamp(): TimestampTz { return this.$m.getI64(this.$o + 320); }
  set origin_timestamp(v: TimestampTz) { this.$m.setI64(this.$o + 320, v); }
  static of(p: any): xl_xact_parsed_commit { return p === null || p.constructor === xl_xact_parsed_commit ? p : p.$m !== undefined ? new xl_xact_parsed_commit(p.$m, p.$o) : asView(xl_xact_parsed_commit, p); }
  static at(p: Ptr, i: number): xl_xact_parsed_commit { return new xl_xact_parsed_commit(p.$m, p.$o + i * 328); }
  static from(p: Ptr, n: number): xl_xact_parsed_commit { return new xl_xact_parsed_commit(p.$m, p.$o + n); }
  static alloc(n: number = 328): xl_xact_parsed_commit { const o = reserve(n); return new xl_xact_parsed_commit(reserved, o); }
  static palloc(n: number = 328): xl_xact_parsed_commit { const o = allocator.take(allocator.current(), n); return new xl_xact_parsed_commit(reserved, o); }
  static $size = 328;
}

export class xl_xact_parsed_abort extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get xact_time(): TimestampTz { return this.$m.getI64(this.$o); }
  set xact_time(v: TimestampTz) { this.$m.setI64(this.$o, v); }
  get xinfo(): number { return this.$m.getU32(this.$o + 8); }
  set xinfo(v: number) { this.$m.setU32(this.$o + 8, v); }
  /** MyDatabaseId */
  get dbId(): Oid { return this.$m.getU32(this.$o + 12); }
  set dbId(v: Oid) { this.$m.setU32(this.$o + 12, v); }
  /** MyDatabaseTableSpace */
  get tsId(): Oid { return this.$m.getU32(this.$o + 16); }
  set tsId(v: Oid) { this.$m.setU32(this.$o + 16, v); }
  get nsubxacts(): number { return this.$m.getI32(this.$o + 20); }
  set nsubxacts(v: number) { this.$m.setI32(this.$o + 20, v); }
  get subxacts(): Arr<TransactionId> { return getPtr(this.$m, this.$o + 24, "u32") as any; }
  set subxacts(v: Arr<TransactionId>) { setPtr(this.$m, this.$o + 24, v); }
  get nrels(): number { return this.$m.getI32(this.$o + 32); }
  set nrels(v: number) { this.$m.setI32(this.$o + 32, v); }
  get xlocators(): RelFileLocator { return getPtr(this.$m, this.$o + 40, RelFileLocator) as any; }
  set xlocators(v: RelFileLocator) { setPtr(this.$m, this.$o + 40, v); }
  get nstats(): number { return this.$m.getI32(this.$o + 48); }
  set nstats(v: number) { this.$m.setI32(this.$o + 48, v); }
  get stats(): xl_xact_stats_item { return getPtr(this.$m, this.$o + 56, xl_xact_stats_item) as any; }
  set stats(v: xl_xact_stats_item) { setPtr(this.$m, this.$o + 56, v); }
  /** only for 2PC */
  get twophase_xid(): TransactionId { return this.$m.getU32(this.$o + 64); }
  set twophase_xid(v: TransactionId) { this.$m.setU32(this.$o + 64, v); }
  /** only for 2PC */
  twophase_gid$at(i: number): number { return this.$m.getI8(this.$o + 68 + i); }
  twophase_gid$put(i: number, v: number): number { this.$m.setI8(this.$o + 68 + i, v); return v; }
  get twophase_gid(): Ptr { return new Ptr(this.$m, this.$o + 68); }
  set twophase_gid(v: Ptr) { setArr(this.twophase_gid, v, 200); }
  get origin_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o + 272); }
  set origin_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o + 272, v); }
  get origin_timestamp(): TimestampTz { return this.$m.getI64(this.$o + 280); }
  set origin_timestamp(v: TimestampTz) { this.$m.setI64(this.$o + 280, v); }
  static of(p: any): xl_xact_parsed_abort { return p === null || p.constructor === xl_xact_parsed_abort ? p : p.$m !== undefined ? new xl_xact_parsed_abort(p.$m, p.$o) : asView(xl_xact_parsed_abort, p); }
  static at(p: Ptr, i: number): xl_xact_parsed_abort { return new xl_xact_parsed_abort(p.$m, p.$o + i * 288); }
  static from(p: Ptr, n: number): xl_xact_parsed_abort { return new xl_xact_parsed_abort(p.$m, p.$o + n); }
  static alloc(n: number = 288): xl_xact_parsed_abort { const o = reserve(n); return new xl_xact_parsed_abort(reserved, o); }
  static palloc(n: number = 288): xl_xact_parsed_abort { const o = allocator.take(allocator.current(), n); return new xl_xact_parsed_abort(reserved, o); }
  static $size = 288;
}
