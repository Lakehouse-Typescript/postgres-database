import { dlist_head, dlist_head$V, dlist_node, dlist_node$V } from '../lib/ilist.ts';
import { VirtualTransactionId } from './lock.ts';
import { LWLock } from './lwlock.ts';
import { Layout, Mem, Ptr, Struct, View, allocator, asView, bare, elemAt, getPtr, memset, reserve, reserved, setPtr } from '../../runtime/c.ts';
import type { TransactionId } from '../c.ts';

export const SXACT_FLAG_RO_UNSAFE = 256;
export const FirstNormalSerCommitSeqNo = 2;
export const PredXactListDataSize = 88;
export const SXACT_FLAG_COMMITTED = 1;
export const RWConflictPoolHeaderDataSize = 24;
export const InvalidSerCommitSeqNo = 18446744073709551615n;
export const SXACT_FLAG_DEFERRABLE_WAITING = 64;
export const SXACT_FLAG_READ_ONLY = 32;
export const SXACT_FLAG_PARTIALLY_RELEASED = 2048;
export const SXACT_FLAG_DOOMED = 8;
export const SXACT_FLAG_ROLLED_BACK = 4;
export const SXACT_FLAG_PREPARED = 2;
export const SXACT_FLAG_CONFLICT_OUT = 16;
export const SXACT_FLAG_RO_SAFE = 128;
export const SXACT_FLAG_SUMMARY_CONFLICT_IN = 512;
export const SXACT_FLAG_SUMMARY_CONFLICT_OUT = 1024;
export const RecoverySerCommitSeqNo = 1;

/** The types of predicate locks which can be acquired. */

export const PREDLOCKTAG_RELATION: number = 0;
export const PREDLOCKTAG_PAGE: number = 1;
export const PREDLOCKTAG_TUPLE: number = 2;

/**
 * Two-phase commit statefile records. There are two types: for each
 * transaction, we generate one per-transaction record and a variable
 * number of per-predicate-lock records.
 */

export const TWOPHASEPREDICATERECORD_XACT: number = 0;
export const TWOPHASEPREDICATERECORD_LOCK: number = 1;
export type SerCommitSeqNo = bigint;
export type TwoPhasePredicateRecordType = number;
export type PredicateLockTargetType = number;

/**
 * The SERIALIZABLEXACT struct contains information needed for each
 * serializable database transaction to support SSI techniques.
 *
 * A home-grown list is maintained in shared memory to manage these.
 * An entry is used when the serializable transaction acquires a snapshot.
 * Unless the transaction is rolled back, this entry must generally remain
 * until all concurrent transactions have completed.  (There are special
 * optimizations for READ ONLY transactions which often allow them to be
 * cleaned up earlier.)  A transaction which is rolled back is cleaned up
 * as soon as possible.
 *
 * Eligibility for cleanup of committed transactions is generally determined
 * by comparing the transaction's finishedBefore field to
 * SxactGlobalXmin.
 */
export class SERIALIZABLEXACT extends bare(VirtualTransactionId) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get prepareSeqNo(): SerCommitSeqNo { return this.$m.getU64(this.$o + 8); }
  set prepareSeqNo(v: SerCommitSeqNo) { this.$m.setU64(this.$o + 8, v); }
  get commitSeqNo(): SerCommitSeqNo { return this.$m.getU64(this.$o + 16); }
  set commitSeqNo(v: SerCommitSeqNo) { this.$m.setU64(this.$o + 16, v); }
  get SeqNo(): SERIALIZABLEXACT_SeqNo { return new SERIALIZABLEXACT_SeqNo(this.$m, this.$o + 24); }
  set SeqNo(v: SERIALIZABLEXACT_SeqNo) { this.SeqNo.$set(v); }
  get outConflicts(): dlist_head { return new dlist_head$V(this.$m, this.$o + 32) as any as dlist_head; }
  set outConflicts(v: dlist_head) { this.outConflicts.$set(v); }
  get inConflicts(): dlist_head { return new dlist_head$V(this.$m, this.$o + 48) as any as dlist_head; }
  set inConflicts(v: dlist_head) { this.inConflicts.$set(v); }
  /** list of associated PREDICATELOCK objects */
  get predicateLocks(): dlist_head { return new dlist_head$V(this.$m, this.$o + 64) as any as dlist_head; }
  set predicateLocks(v: dlist_head) { this.predicateLocks.$set(v); }
  get finishedLink(): dlist_node { return new dlist_node$V(this.$m, this.$o + 80) as any as dlist_node; }
  set finishedLink(v: dlist_node) { this.finishedLink.$set(v); }
  /** PredXact->activeList/availableList */
  get xactLink(): dlist_node { return new dlist_node$V(this.$m, this.$o + 96) as any as dlist_node; }
  set xactLink(v: dlist_node) { this.xactLink.$set(v); }
  get perXactPredicateListLock(): LWLock { return new LWLock(this.$m, this.$o + 112); }
  set perXactPredicateListLock(v: LWLock) { this.perXactPredicateListLock.$set(v); }
  get possibleUnsafeConflicts(): dlist_head { return new dlist_head$V(this.$m, this.$o + 128) as any as dlist_head; }
  set possibleUnsafeConflicts(v: dlist_head) { this.possibleUnsafeConflicts.$set(v); }
  get topXid(): TransactionId { return this.$m.getU32(this.$o + 144); }
  set topXid(v: TransactionId) { this.$m.setU32(this.$o + 144, v); }
  get finishedBefore(): TransactionId { return this.$m.getU32(this.$o + 148); }
  set finishedBefore(v: TransactionId) { this.$m.setU32(this.$o + 148, v); }
  /** the transaction's snapshot xmin */
  get xmin(): TransactionId { return this.$m.getU32(this.$o + 152); }
  set xmin(v: TransactionId) { this.$m.setU32(this.$o + 152, v); }
  /** OR'd combination of values defined below */
  get flags(): number { return this.$m.getU32(this.$o + 156); }
  set flags(v: number) { this.$m.setU32(this.$o + 156, v); }
  /** pid of associated process */
  get pid(): number { return this.$m.getI32(this.$o + 160); }
  set pid(v: number) { this.$m.setI32(this.$o + 160, v); }
  /** pgprocno of associated process */
  get pgprocno(): number { return this.$m.getI32(this.$o + 164); }
  set pgprocno(v: number) { this.$m.setI32(this.$o + 164, v); }
  static of(p: any): SERIALIZABLEXACT { return p === null || p.constructor === SERIALIZABLEXACT ? p : p.$m !== undefined ? new SERIALIZABLEXACT(p.$m, p.$o) : asView(SERIALIZABLEXACT, p); }
  static at(p: Ptr, i: number): SERIALIZABLEXACT { return new SERIALIZABLEXACT(p.$m, p.$o + i * 168); }
  static from(p: Ptr, n: number): SERIALIZABLEXACT { return new SERIALIZABLEXACT(p.$m, p.$o + n); }
  static alloc(n: number = 168): SERIALIZABLEXACT { const o = reserve(n); return new SERIALIZABLEXACT(reserved, o); }
  static palloc(n: number = 168): SERIALIZABLEXACT { const o = allocator.take(allocator.current(), n); return new SERIALIZABLEXACT(reserved, o); }
  static $size = 168;
}

/** these values are not both interesting at the same time */
export class SERIALIZABLEXACT_SeqNo extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get earliestOutConflictCommit(): SerCommitSeqNo { return this.$m.getU64(this.$o); }
  set earliestOutConflictCommit(v: SerCommitSeqNo) { this.$m.setU64(this.$o, v); }
  get lastCommitBeforeSnapshot(): SerCommitSeqNo { return this.$m.getU64(this.$o); }
  set lastCommitBeforeSnapshot(v: SerCommitSeqNo) { this.$m.setU64(this.$o, v); }
  static of(p: any): SERIALIZABLEXACT_SeqNo { return p === null || p.constructor === SERIALIZABLEXACT_SeqNo ? p : p.$m !== undefined ? new SERIALIZABLEXACT_SeqNo(p.$m, p.$o) : asView(SERIALIZABLEXACT_SeqNo, p); }
  static at(p: Ptr, i: number): SERIALIZABLEXACT_SeqNo { return new SERIALIZABLEXACT_SeqNo(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): SERIALIZABLEXACT_SeqNo { return new SERIALIZABLEXACT_SeqNo(p.$m, p.$o + n); }
  static alloc(n: number = 8): SERIALIZABLEXACT_SeqNo { const o = reserve(n); return new SERIALIZABLEXACT_SeqNo(reserved, o); }
  static palloc(n: number = 8): SERIALIZABLEXACT_SeqNo { const o = allocator.take(allocator.current(), n); return new SERIALIZABLEXACT_SeqNo(reserved, o); }
  static $size = 8;
}

export class PredXactListData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get availableList(): dlist_head { return new dlist_head$V(this.$m, this.$o) as any as dlist_head; }
  set availableList(v: dlist_head) { this.availableList.$set(v); }
  get activeList(): dlist_head { return new dlist_head$V(this.$m, this.$o + 16) as any as dlist_head; }
  set activeList(v: dlist_head) { this.activeList.$set(v); }
  get SxactGlobalXmin(): TransactionId { return this.$m.getU32(this.$o + 32); }
  set SxactGlobalXmin(v: TransactionId) { this.$m.setU32(this.$o + 32, v); }
  get SxactGlobalXminCount(): number { return this.$m.getI32(this.$o + 36); }
  set SxactGlobalXminCount(v: number) { this.$m.setI32(this.$o + 36, v); }
  get WritableSxactCount(): number { return this.$m.getI32(this.$o + 40); }
  set WritableSxactCount(v: number) { this.$m.setI32(this.$o + 40, v); }
  get LastSxactCommitSeqNo(): SerCommitSeqNo { return this.$m.getU64(this.$o + 48); }
  set LastSxactCommitSeqNo(v: SerCommitSeqNo) { this.$m.setU64(this.$o + 48, v); }
  get CanPartialClearThrough(): SerCommitSeqNo { return this.$m.getU64(this.$o + 56); }
  set CanPartialClearThrough(v: SerCommitSeqNo) { this.$m.setU64(this.$o + 56, v); }
  get HavePartialClearedThrough(): SerCommitSeqNo { return this.$m.getU64(this.$o + 64); }
  set HavePartialClearedThrough(v: SerCommitSeqNo) { this.$m.setU64(this.$o + 64, v); }
  /** shared copy of dummy sxact */
  get OldCommittedSxact(): SERIALIZABLEXACT { return getPtr(this.$m, this.$o + 72, SERIALIZABLEXACT) as any; }
  set OldCommittedSxact(v: SERIALIZABLEXACT) { setPtr(this.$m, this.$o + 72, v); }
  get element(): SERIALIZABLEXACT { return getPtr(this.$m, this.$o + 80, SERIALIZABLEXACT) as any; }
  set element(v: SERIALIZABLEXACT) { setPtr(this.$m, this.$o + 80, v); }
  static of(p: any): PredXactListData { return p === null || p.constructor === PredXactListData ? p : p.$m !== undefined ? new PredXactListData(p.$m, p.$o) : asView(PredXactListData, p); }
  static at(p: Ptr, i: number): PredXactListData { return new PredXactListData(p.$m, p.$o + i * 88); }
  static from(p: Ptr, n: number): PredXactListData { return new PredXactListData(p.$m, p.$o + n); }
  static alloc(n: number = 88): PredXactListData { const o = reserve(n); return new PredXactListData(reserved, o); }
  static palloc(n: number = 88): PredXactListData { const o = allocator.take(allocator.current(), n); return new PredXactListData(reserved, o); }
  static $size = 88;
}

/**
 * The following types are used to provide lists of rw-conflicts between
 * pairs of transactions.  Since exactly the same information is needed,
 * they are also used to record possible unsafe transaction relationships
 * for purposes of identifying safe snapshots for read-only transactions.
 *
 * When a RWConflictData is not in use to record either type of relationship
 * between a pair of transactions, it is kept on an "available" list.  The
 * outLink field is used for maintaining that list.
 */
export class RWConflictData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** link for list of conflicts out from a sxact */
  get outLink(): dlist_node { return new dlist_node$V(this.$m, this.$o) as any as dlist_node; }
  set outLink(v: dlist_node) { this.outLink.$set(v); }
  /** link for list of conflicts in to a sxact */
  get inLink(): dlist_node { return new dlist_node$V(this.$m, this.$o + 16) as any as dlist_node; }
  set inLink(v: dlist_node) { this.inLink.$set(v); }
  get sxactOut(): SERIALIZABLEXACT { return getPtr(this.$m, this.$o + 32, SERIALIZABLEXACT) as any; }
  set sxactOut(v: SERIALIZABLEXACT) { setPtr(this.$m, this.$o + 32, v); }
  get sxactIn(): SERIALIZABLEXACT { return getPtr(this.$m, this.$o + 40, SERIALIZABLEXACT) as any; }
  set sxactIn(v: SERIALIZABLEXACT) { setPtr(this.$m, this.$o + 40, v); }
  static of(p: any): RWConflictData { return p === null || p.constructor === RWConflictData ? p : p.$m !== undefined ? new RWConflictData(p.$m, p.$o) : asView(RWConflictData, p); }
  static at(p: Ptr, i: number): RWConflictData { return new RWConflictData(p.$m, p.$o + i * 48); }
  static from(p: Ptr, n: number): RWConflictData { return new RWConflictData(p.$m, p.$o + n); }
  static alloc(n: number = 48): RWConflictData { const o = reserve(n); return new RWConflictData(reserved, o); }
  static palloc(n: number = 48): RWConflictData { const o = allocator.take(allocator.current(), n); return new RWConflictData(reserved, o); }
  static $size = 48;
}

export class RWConflictPoolHeaderData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get availableList(): dlist_head { return new dlist_head$V(this.$m, this.$o) as any as dlist_head; }
  set availableList(v: dlist_head) { this.availableList.$set(v); }
  get element(): RWConflictData { return getPtr(this.$m, this.$o + 16, RWConflictData) as any; }
  set element(v: RWConflictData) { setPtr(this.$m, this.$o + 16, v); }
  static of(p: any): RWConflictPoolHeaderData { return p === null || p.constructor === RWConflictPoolHeaderData ? p : p.$m !== undefined ? new RWConflictPoolHeaderData(p.$m, p.$o) : asView(RWConflictPoolHeaderData, p); }
  static at(p: Ptr, i: number): RWConflictPoolHeaderData { return new RWConflictPoolHeaderData(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): RWConflictPoolHeaderData { return new RWConflictPoolHeaderData(p.$m, p.$o + n); }
  static alloc(n: number = 24): RWConflictPoolHeaderData { const o = reserve(n); return new RWConflictPoolHeaderData(reserved, o); }
  static palloc(n: number = 24): RWConflictPoolHeaderData { const o = allocator.take(allocator.current(), n); return new RWConflictPoolHeaderData(reserved, o); }
  static $size = 24;
}

/**
 * The SERIALIZABLEXIDTAG struct identifies an xid assigned to a serializable
 * transaction or any of its subtransactions.
 */
export class SERIALIZABLEXIDTAG extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get xid(): TransactionId { return this.$m.getU32(this.$o); }
  set xid(v: TransactionId) { this.$m.setU32(this.$o, v); }
  static of(p: any): SERIALIZABLEXIDTAG { return p === null || p.constructor === SERIALIZABLEXIDTAG ? p : p.$m !== undefined ? new SERIALIZABLEXIDTAG(p.$m, p.$o) : asView(SERIALIZABLEXIDTAG, p); }
  static at(p: Ptr, i: number): SERIALIZABLEXIDTAG { return new SERIALIZABLEXIDTAG(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): SERIALIZABLEXIDTAG { return new SERIALIZABLEXIDTAG(p.$m, p.$o + n); }
  static alloc(n: number = 4): SERIALIZABLEXIDTAG { const o = reserve(n); return new SERIALIZABLEXIDTAG(reserved, o); }
  static palloc(n: number = 4): SERIALIZABLEXIDTAG { const o = allocator.take(allocator.current(), n); return new SERIALIZABLEXIDTAG(reserved, o); }
  static $size = 4;
}

/**
 * The SERIALIZABLEXID struct provides a link from a TransactionId for a
 * serializable transaction to the related SERIALIZABLEXACT record, even if
 * the transaction has completed and its connection has been closed.
 *
 * These are created as new top level transaction IDs are first assigned to
 * transactions which are participating in predicate locking.  This may
 * never happen for a particular transaction if it doesn't write anything.
 * They are removed with their related serializable transaction objects.
 *
 * The SubTransGetTopmostTransaction method is used where necessary to get
 * from an XID which might be from a subtransaction to the top level XID.
 */
export class SERIALIZABLEXID extends bare(SERIALIZABLEXIDTAG) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** pointer to the top level transaction data */
  get myXact(): SERIALIZABLEXACT { return getPtr(this.$m, this.$o + 8, SERIALIZABLEXACT) as any; }
  set myXact(v: SERIALIZABLEXACT) { setPtr(this.$m, this.$o + 8, v); }
  static of(p: any): SERIALIZABLEXID { return p === null || p.constructor === SERIALIZABLEXID ? p : p.$m !== undefined ? new SERIALIZABLEXID(p.$m, p.$o) : asView(SERIALIZABLEXID, p); }
  static at(p: Ptr, i: number): SERIALIZABLEXID { return new SERIALIZABLEXID(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): SERIALIZABLEXID { return new SERIALIZABLEXID(p.$m, p.$o + n); }
  static alloc(n: number = 16): SERIALIZABLEXID { const o = reserve(n); return new SERIALIZABLEXID(reserved, o); }
  static palloc(n: number = 16): SERIALIZABLEXID { const o = allocator.take(allocator.current(), n); return new SERIALIZABLEXID(reserved, o); }
  static $size = 16;
}

/**
 * The PREDICATELOCKTARGETTAG struct identifies a database object which can
 * be the target of predicate locks.
 *
 * Note that the hash function being used doesn't properly respect tag
 * length -- if the length of the structure isn't a multiple of four bytes it
 * will go to a four byte boundary past the end of the tag.  If you change
 * this struct, make sure any slack space is initialized, so that any random
 * bytes in the middle or at the end are not included in the hash.
 *
 * TODO SSI: If we always use the same fields for the same type of value, we
 * should rename these.  Holding off until it's clear there are no exceptions.
 * Since indexes are relations with blocks and tuples, it's looking likely that
 * the rename will be possible.  If not, we may need to divide the last field
 * and use part of it for a target type, so that we know how to interpret the
 * data..
 */
export class PREDICATELOCKTARGETTAG extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** a 32-bit ID field */
  get locktag_field1(): number { return this.$m.getU32(this.$o); }
  set locktag_field1(v: number) { this.$m.setU32(this.$o, v); }
  /** a 32-bit ID field */
  get locktag_field2(): number { return this.$m.getU32(this.$o + 4); }
  set locktag_field2(v: number) { this.$m.setU32(this.$o + 4, v); }
  /** a 32-bit ID field */
  get locktag_field3(): number { return this.$m.getU32(this.$o + 8); }
  set locktag_field3(v: number) { this.$m.setU32(this.$o + 8, v); }
  /** a 32-bit ID field */
  get locktag_field4(): number { return this.$m.getU32(this.$o + 12); }
  set locktag_field4(v: number) { this.$m.setU32(this.$o + 12, v); }
  static of(p: any): PREDICATELOCKTARGETTAG { return p === null || p.constructor === PREDICATELOCKTARGETTAG ? p : p.$m !== undefined ? new PREDICATELOCKTARGETTAG(p.$m, p.$o) : asView(PREDICATELOCKTARGETTAG, p); }
  static at(p: Ptr, i: number): PREDICATELOCKTARGETTAG { return new PREDICATELOCKTARGETTAG(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): PREDICATELOCKTARGETTAG { return new PREDICATELOCKTARGETTAG(p.$m, p.$o + n); }
  static alloc(n: number = 16): PREDICATELOCKTARGETTAG { const o = reserve(n); return new PREDICATELOCKTARGETTAG(reserved, o); }
  static palloc(n: number = 16): PREDICATELOCKTARGETTAG { const o = allocator.take(allocator.current(), n); return new PREDICATELOCKTARGETTAG(reserved, o); }
  static $size = 16;
}

/**
 * The PREDICATELOCKTARGET struct represents a database object on which there
 * are predicate locks.
 *
 * A hash list of these objects is maintained in shared memory.  An entry is
 * added when a predicate lock is requested on an object which doesn't
 * already have one.  An entry is removed when the last lock is removed from
 * its list.
 */
export class PREDICATELOCKTARGET extends bare(PREDICATELOCKTARGETTAG) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get predicateLocks(): dlist_head { return new dlist_head$V(this.$m, this.$o + 16) as any as dlist_head; }
  set predicateLocks(v: dlist_head) { this.predicateLocks.$set(v); }
  static of(p: any): PREDICATELOCKTARGET { return p === null || p.constructor === PREDICATELOCKTARGET ? p : p.$m !== undefined ? new PREDICATELOCKTARGET(p.$m, p.$o) : asView(PREDICATELOCKTARGET, p); }
  static at(p: Ptr, i: number): PREDICATELOCKTARGET { return new PREDICATELOCKTARGET(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): PREDICATELOCKTARGET { return new PREDICATELOCKTARGET(p.$m, p.$o + n); }
  static alloc(n: number = 32): PREDICATELOCKTARGET { const o = reserve(n); return new PREDICATELOCKTARGET(reserved, o); }
  static palloc(n: number = 32): PREDICATELOCKTARGET { const o = allocator.take(allocator.current(), n); return new PREDICATELOCKTARGET(reserved, o); }
  static $size = 32;
}

/**
 * The PREDICATELOCKTAG struct identifies an individual predicate lock.
 *
 * It is the combination of predicate lock target (which is a lockable
 * object) and a serializable transaction which has acquired a lock on that
 * target.
 */
export class PREDICATELOCKTAG extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get myTarget(): PREDICATELOCKTARGET { return getPtr(this.$m, this.$o, PREDICATELOCKTARGET) as any; }
  set myTarget(v: PREDICATELOCKTARGET) { setPtr(this.$m, this.$o, v); }
  get myXact(): SERIALIZABLEXACT { return getPtr(this.$m, this.$o + 8, SERIALIZABLEXACT) as any; }
  set myXact(v: SERIALIZABLEXACT) { setPtr(this.$m, this.$o + 8, v); }
  static of(p: any): PREDICATELOCKTAG { return p === null || p.constructor === PREDICATELOCKTAG ? p : p.$m !== undefined ? new PREDICATELOCKTAG(p.$m, p.$o) : asView(PREDICATELOCKTAG, p); }
  static at(p: Ptr, i: number): PREDICATELOCKTAG { return new PREDICATELOCKTAG(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): PREDICATELOCKTAG { return new PREDICATELOCKTAG(p.$m, p.$o + n); }
  static alloc(n: number = 16): PREDICATELOCKTAG { const o = reserve(n); return new PREDICATELOCKTAG(reserved, o); }
  static palloc(n: number = 16): PREDICATELOCKTAG { const o = allocator.take(allocator.current(), n); return new PREDICATELOCKTAG(reserved, o); }
  static $size = 16;
}

/**
 * The PREDICATELOCK struct represents an individual lock.
 *
 * An entry can be created here when the related database object is read, or
 * by promotion of multiple finer-grained targets.  All entries related to a
 * serializable transaction are removed when that serializable transaction is
 * cleaned up.  Entries can also be removed when they are combined into a
 * single coarser-grained lock entry.
 */
export class PREDICATELOCK extends bare(PREDICATELOCKTAG) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get targetLink(): dlist_node { return new dlist_node$V(this.$m, this.$o + 16) as any as dlist_node; }
  set targetLink(v: dlist_node) { this.targetLink.$set(v); }
  get xactLink(): dlist_node { return new dlist_node$V(this.$m, this.$o + 32) as any as dlist_node; }
  set xactLink(v: dlist_node) { this.xactLink.$set(v); }
  /** only used for summarized predicate locks */
  get commitSeqNo(): SerCommitSeqNo { return this.$m.getU64(this.$o + 48); }
  set commitSeqNo(v: SerCommitSeqNo) { this.$m.setU64(this.$o + 48, v); }
  static of(p: any): PREDICATELOCK { return p === null || p.constructor === PREDICATELOCK ? p : p.$m !== undefined ? new PREDICATELOCK(p.$m, p.$o) : asView(PREDICATELOCK, p); }
  static at(p: Ptr, i: number): PREDICATELOCK { return new PREDICATELOCK(p.$m, p.$o + i * 56); }
  static from(p: Ptr, n: number): PREDICATELOCK { return new PREDICATELOCK(p.$m, p.$o + n); }
  static alloc(n: number = 56): PREDICATELOCK { const o = reserve(n); return new PREDICATELOCK(reserved, o); }
  static palloc(n: number = 56): PREDICATELOCK { const o = allocator.take(allocator.current(), n); return new PREDICATELOCK(reserved, o); }
  static $size = 56;
}

/**
 * The LOCALPREDICATELOCK struct represents a local copy of data which is
 * also present in the PREDICATELOCK table, organized for fast access without
 * needing to acquire a LWLock.  It is strictly for optimization.
 *
 * Each serializable transaction creates its own local hash table to hold a
 * collection of these.  This information is used to determine when a number
 * of fine-grained locks should be promoted to a single coarser-grained lock.
 * The information is maintained more-or-less in parallel to the
 * PREDICATELOCK data, but because this data is not protected by locks and is
 * only used in an optimization heuristic, it is allowed to drift in a few
 * corner cases where maintaining exact data would be expensive.
 *
 * The hash table is created when the serializable transaction acquires its
 * snapshot, and its memory is released upon completion of the transaction.
 */
export class LOCALPREDICATELOCK extends Struct {
  /** unique identifier of lockable object */
  tag: PREDICATELOCKTARGETTAG = PREDICATELOCKTARGETTAG.alloc();
  /** is lock held, or just its children? */
  held: boolean = false;
  /** number of child locks currently held */
  childLocks: number = 0;
  $copy(s: any): void { this.tag.$set(s.tag); this.held = s.held; this.childLocks = s.childLocks; }
  $clear(): void { memset(this.tag, 0, PREDICATELOCKTARGETTAG.$size); this.held = false; this.childLocks = 0; }
  static at(p: LOCALPREDICATELOCK, i: number): LOCALPREDICATELOCK { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["tag", 0, "mem", 0, () => PREDICATELOCKTARGETTAG], ["held", 16, "bool", 0], ["childLocks", 20, "i32", 0]];
}

/**
 * This structure is used to quickly capture a copy of all predicate
 * locks.  This is currently used only by the pg_lock_status function,
 * which in turn is used by the pg_locks view.
 */
export class PredicateLockData extends Struct {
  nelements: number = 0;
  locktags: PREDICATELOCKTARGETTAG = null;
  xacts: SERIALIZABLEXACT = null;
  $copy(s: any): void { this.nelements = s.nelements; this.locktags = s.locktags; this.xacts = s.xacts; }
  $clear(): void { this.nelements = 0; this.locktags = null; this.xacts = null; }
  static at(p: PredicateLockData, i: number): PredicateLockData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["nelements", 0, "i32", 0], ["locktags", 8, "ptr", 0], ["xacts", 16, "ptr", 0]];
}

/**
 * Per-transaction information to reconstruct a SERIALIZABLEXACT. Not
 * much is needed because most of it not meaningful for a recovered
 * prepared transaction.
 *
 * In particular, we do not record the in and out conflict lists for a
 * prepared transaction because the associated SERIALIZABLEXACTs will
 * not be available after recovery. Instead, we simply record the
 * existence of each type of conflict by setting the transaction's
 * summary conflict in/out flag.
 */
export class TwoPhasePredicateXactRecord extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get xmin(): TransactionId { return this.$m.getU32(this.$o); }
  set xmin(v: TransactionId) { this.$m.setU32(this.$o, v); }
  get flags(): number { return this.$m.getU32(this.$o + 4); }
  set flags(v: number) { this.$m.setU32(this.$o + 4, v); }
  static of(p: any): TwoPhasePredicateXactRecord { return p === null || p.constructor === TwoPhasePredicateXactRecord ? p : p.$m !== undefined ? new TwoPhasePredicateXactRecord(p.$m, p.$o) : asView(TwoPhasePredicateXactRecord, p); }
  static at(p: Ptr, i: number): TwoPhasePredicateXactRecord { return new TwoPhasePredicateXactRecord(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): TwoPhasePredicateXactRecord { return new TwoPhasePredicateXactRecord(p.$m, p.$o + n); }
  static alloc(n: number = 8): TwoPhasePredicateXactRecord { const o = reserve(n); return new TwoPhasePredicateXactRecord(reserved, o); }
  static palloc(n: number = 8): TwoPhasePredicateXactRecord { const o = allocator.take(allocator.current(), n); return new TwoPhasePredicateXactRecord(reserved, o); }
  static $size = 8;
}

/** Per-lock state */
export class TwoPhasePredicateLockRecord extends bare(PREDICATELOCKTARGETTAG) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** to avoid length change in back-patched fix */
  get filler(): number { return this.$m.getU32(this.$o + 16); }
  set filler(v: number) { this.$m.setU32(this.$o + 16, v); }
  static of(p: any): TwoPhasePredicateLockRecord { return p === null || p.constructor === TwoPhasePredicateLockRecord ? p : p.$m !== undefined ? new TwoPhasePredicateLockRecord(p.$m, p.$o) : asView(TwoPhasePredicateLockRecord, p); }
  static at(p: Ptr, i: number): TwoPhasePredicateLockRecord { return new TwoPhasePredicateLockRecord(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): TwoPhasePredicateLockRecord { return new TwoPhasePredicateLockRecord(p.$m, p.$o + n); }
  static alloc(n: number = 20): TwoPhasePredicateLockRecord { const o = reserve(n); return new TwoPhasePredicateLockRecord(reserved, o); }
  static palloc(n: number = 20): TwoPhasePredicateLockRecord { const o = allocator.take(allocator.current(), n); return new TwoPhasePredicateLockRecord(reserved, o); }
  static $size = 20;
}

export class TwoPhasePredicateRecord extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get type(): TwoPhasePredicateRecordType { return this.$m.getI32(this.$o); }
  set type(v: TwoPhasePredicateRecordType) { this.$m.setI32(this.$o, v); }
  get data(): TwoPhasePredicateRecord_data { return new TwoPhasePredicateRecord_data(this.$m, this.$o + 4); }
  set data(v: TwoPhasePredicateRecord_data) { this.data.$set(v); }
  static of(p: any): TwoPhasePredicateRecord { return p === null || p.constructor === TwoPhasePredicateRecord ? p : p.$m !== undefined ? new TwoPhasePredicateRecord(p.$m, p.$o) : asView(TwoPhasePredicateRecord, p); }
  static at(p: Ptr, i: number): TwoPhasePredicateRecord { return new TwoPhasePredicateRecord(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): TwoPhasePredicateRecord { return new TwoPhasePredicateRecord(p.$m, p.$o + n); }
  static alloc(n: number = 24): TwoPhasePredicateRecord { const o = reserve(n); return new TwoPhasePredicateRecord(reserved, o); }
  static palloc(n: number = 24): TwoPhasePredicateRecord { const o = allocator.take(allocator.current(), n); return new TwoPhasePredicateRecord(reserved, o); }
  static $size = 24;
}

export class TwoPhasePredicateRecord_data extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get xactRecord(): TwoPhasePredicateXactRecord { return new TwoPhasePredicateXactRecord(this.$m, this.$o); }
  set xactRecord(v: TwoPhasePredicateXactRecord) { this.xactRecord.$set(v); }
  get lockRecord(): TwoPhasePredicateLockRecord { return new TwoPhasePredicateLockRecord(this.$m, this.$o); }
  set lockRecord(v: TwoPhasePredicateLockRecord) { this.lockRecord.$set(v); }
  static of(p: any): TwoPhasePredicateRecord_data { return p === null || p.constructor === TwoPhasePredicateRecord_data ? p : p.$m !== undefined ? new TwoPhasePredicateRecord_data(p.$m, p.$o) : asView(TwoPhasePredicateRecord_data, p); }
  static at(p: Ptr, i: number): TwoPhasePredicateRecord_data { return new TwoPhasePredicateRecord_data(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): TwoPhasePredicateRecord_data { return new TwoPhasePredicateRecord_data(p.$m, p.$o + n); }
  static alloc(n: number = 20): TwoPhasePredicateRecord_data { const o = reserve(n); return new TwoPhasePredicateRecord_data(reserved, o); }
  static palloc(n: number = 20): TwoPhasePredicateRecord_data { const o = allocator.take(allocator.current(), n); return new TwoPhasePredicateRecord_data(reserved, o); }
  static $size = 20;
}
