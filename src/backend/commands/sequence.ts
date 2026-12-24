// sequence.c
//   PostgreSQL sequences support code.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/sequence.c
import { heap_copytuple, heap_form_tuple, heap_freetuple } from '../access/common/heaptuple.ts';
import { relation_close, relation_openrv, try_relation_open } from '../access/common/relation.ts';
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitEntry } from '../access/common/tupdesc.ts';
import { sequence_close, sequence_open } from '../access/sequence/sequence.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { GetTopTransactionId } from '../access/transam/xact.ts';
import { GetRedoRecPtr, RecoveryInProgress, wal_level } from '../access/transam/xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterBuffer, XLogRegisterData } from '../access/transam/xloginsert.ts';
import { pg_class_aclcheck } from '../catalog/aclchk.ts';
import { CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate } from '../catalog/indexing.ts';
import { RangeVarGetAndCheckCreationNamespace, RangeVarGetRelidExtended, makeRangeVarFromNameList } from '../catalog/namespace.ts';
import { RunObjectPostAlterHook, object_access_hook } from '../catalog/objectaccess.ts';
import { InvalidObjectAddress } from '../catalog/objectaddress.ts';
import { errdetail_relkind_not_supported } from '../catalog/pg_class.ts';
import { checkMembershipInCurrentExtension, deleteDependencyRecordsForClass, recordDependencyOn, sequenceIsOwned } from '../catalog/pg_depend.ts';
import { log_smgrcreate } from '../catalog/storage.ts';
import { defGetInt64, defGetQualifiedName, defGetTypeName, errorConflictingDefElem } from './define.ts';
import { DefineRelation, RangeVarCallbackOwnsRelation } from './tablecmds.ts';
import { BlessTupleDesc } from '../executor/execTuples.ts';
import { lappend, list_copy_head } from '../nodes/list.ts';
import { makeColumnDef, makeDefElem } from '../nodes/makefuncs.ts';
import { makeBoolean, makeFloat } from '../nodes/value.ts';
import { parser_errposition } from '../parser/parse_node.ts';
import { typenameTypeId } from '../parser/parse_type.ts';
import { ExtendBufferedRel, FlushRelationBuffers, MarkBufferDirty, MarkBufferDirtyHint, ReadBuffer, UnlockReleaseBuffer } from '../storage/buffer/bufmgr.ts';
import { LockRelationOid } from '../storage/lmgr/lmgr.ts';
import { MyProc } from '../storage/lmgr/proc.ts';
import { PageAddItemExtended, PageInit } from '../storage/page/bufpage.ts';
import { smgrclose, smgrcreate, smgropen } from '../storage/smgr/smgr.ts';
import { PreventCommandIfParallelMode, PreventCommandIfReadOnly } from '../tcop/utility.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { textToQualifiedNameList } from '../utils/adt/varlena.ts';
import { get_attnum, get_rel_name } from '../utils/cache/lsyscache.ts';
import { RelationSetNewRelfilenumber } from '../utils/cache/relcache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheCopy, SearchSysCacheExists } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { pg_detoast_datum_packed } from '../utils/fmgr/fmgr.ts';
import { get_call_result_type } from '../utils/fmgr/funcapi.ts';
import { CritSectionCount, set_CritSectionCount } from '../utils/init/globals.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { CurrentResourceOwner, TopTransactionResourceOwner, set_CurrentResourceOwner } from '../utils/resowner/resowner.ts';
import { psprintf } from '../../common/psprintf.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { HeapTupleData } from '../../include/access/htup.ts';
import { HEAP2_XACT_MASK, HEAP_XACT_MASK, HEAP_XMAX_COMMITTED, HEAP_XMAX_INVALID, HeapTupleHeaderData } from '../../include/access/htup_details.ts';
import { GETSTRUCT, HeapTupleHeaderGetRawXmax, HeapTupleHeaderSetCmin, HeapTupleHeaderSetXmax, HeapTupleHeaderSetXmin, HeapTupleHeaderSetXminFrozen } from '../../include/access/htup_details.inline.ts';
import { RM_SEQ_ID } from '../../include/access/rmgr.ts';
import { FrozenTransactionId, InvalidTransactionId } from '../../include/access/transam.ts';
import { WAL_LEVEL_REPLICA } from '../../include/access/xlog.ts';
import { REGBUF_WILL_INIT } from '../../include/access/xloginsert.ts';
import { FirstCommandId, PG_INT16_MAX, PG_INT32_MAX, PG_INT32_MIN, PG_INT64_MAX } from '../../include/c.ts';
import { DEPENDENCY_AUTO, DEPENDENCY_INTERNAL } from '../../include/catalog/dependency.ts';
import { RVR_MISSING_OK } from '../../include/catalog/namespace.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { RELKIND_FOREIGN_TABLE, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_SEQUENCE, RELKIND_VIEW, RELPERSISTENCE_UNLOGGED, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { FormData_pg_sequence } from '../../include/catalog/pg_sequence.ts';
import { Anum_pg_sequence_seqcache, Anum_pg_sequence_seqcycle, Anum_pg_sequence_seqincrement, Anum_pg_sequence_seqmax, Anum_pg_sequence_seqmin, Anum_pg_sequence_seqrelid, Anum_pg_sequence_seqstart, Anum_pg_sequence_seqtypid, SequenceRelationId } from '../../include/catalog/pg_sequence_d.ts';
import { BOOLOID, INT2OID, INT4OID, INT8OID, LSNOID } from '../../include/catalog/pg_type_d.ts';
import { RELOID, SEQRELID } from '../../include/catalog/syscache_ids.ts';
import { FormData_pg_sequence_data, SEQ_COL_CALLED, SEQ_COL_FIRSTCOL, SEQ_COL_LASTCOL, SEQ_COL_LASTVAL, SEQ_COL_LOG } from '../../include/commands/sequence.ts';
import { SEQ_MAGIC, XLOG_SEQ_LOG, sequence_magic, xl_seq_rec } from '../../include/commands/sequence_xlog.ts';
import { INIT_FORKNUM, InvalidRelFileNumber, MAIN_FORKNUM } from '../../include/common/relpath.ts';
import { TYPEFUNC_COMPOSITE } from '../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { T_CreateStmt } from '../../include/nodes/nodes.ts';
import { ACL_SELECT, ACL_UPDATE, ACL_USAGE, CreateStmt } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_last_cell, list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { ONCOMMIT_NOOP } from '../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { BUFFER_LOCK_EXCLUSIVE, BufferManagerRelation, EB_LOCK_FIRST, EB_SKIP_EXTENSION_LOCK } from '../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferGetPageSize, LockBuffer } from '../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../include/storage/bufpage.ts';
import { PageGetItem, PageGetItemId, PageGetLSN, PageSetLSN, PageValidateSpecialPointer } from '../../include/storage/bufpage.inline.ts';
import { ItemPointerSet } from '../../include/storage/itemptr.inline.ts';
import { InvalidLocalTransactionId } from '../../include/storage/lock.ts';
import { AccessExclusiveLock, AccessShareLock, NoLock, RowExclusiveLock, ShareRowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { FirstOffsetNumber } from '../../include/storage/off.ts';
import { RelFileLocator } from '../../include/storage/relfilelocator.ts';
import { ACLCHECK_OK } from '../../include/utils/acl.ts';
import { HASHCTL, HASH_BLOBS, HASH_ELEM, HASH_ENTER } from '../../include/utils/hsearch.ts';
import { LSNGetDatum } from '../../include/utils/pg_lsn.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, assignAs, cloneAs, elemAt, fillAs, makeNode, newArray, padArray, scalarBox, setPlain, sizeof, struct, toInt8, typed } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetInt64, DatumGetObjectId, DatumGetPointer, Int64GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { hash_create, hash_destroy, hash_search } from '../../runtime/hash.ts';
import { strcmp } from '../../runtime/libc.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { LocalTransactionId } from '../../include/c.ts';
import type { DependencyType } from '../../include/catalog/dependency.ts';
import type { ForkNumber, RelFileNumber } from '../../include/common/relpath.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { AlterSeqStmt, ColumnDef, CreateSeqStmt, DefElem } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { RangeVar } from '../../include/nodes/primnodes.ts';
import type { Boolean } from '../../include/nodes/value.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { Buffer } from '../../include/storage/buf.ts';
import type { ItemIdData } from '../../include/storage/itemid.ts';
import type { OffsetNumber } from '../../include/storage/off.ts';
import type { SMgrRelationData } from '../../include/storage/smgr.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { ResourceOwnerData } from '../../include/utils/resowner.ts';
import type { HTAB } from '../../runtime/hash.ts';

export const SEQ_LOG_VALS = 32;
export const PG_GET_SEQUENCE_DATA_COLS = 3;

/**
 * We store a SeqTable item for every sequence we have touched in the current
 * session.  This is needed to hold onto nextval/currval state.  (We can't
 * rely on the relcache, since it's only, well, a cache, and may decide to
 * discard entries.)
 */
export class SeqTableData extends Struct {
  /** pg_class OID of this sequence (hash key) */
  relid: Oid = 0;
  /** last seen relfilenumber of this sequence */
  filenumber: RelFileNumber = 0;
  /** xact in which we last did a seq op */
  lxid: LocalTransactionId = 0;
  /** do we have a valid "last" value? */
  last_valid: boolean = false;
  /** value last returned by nextval */
  last: bigint = 0n;
  /** last value already cached for nextval */
  cached: bigint = 0n;
  /** copy of sequence's increment field */
  increment: bigint = 0n;
  $copy(s: any): void { this.relid = s.relid; this.filenumber = s.filenumber; this.lxid = s.lxid; this.last_valid = s.last_valid; this.last = s.last; this.cached = s.cached; this.increment = s.increment; }
  $clear(): void { this.relid = 0; this.filenumber = 0; this.lxid = 0; this.last_valid = false; this.last = 0n; this.cached = 0n; this.increment = 0n; }
  static at(p: SeqTableData, i: number): SeqTableData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["relid", 0, "u32", 0], ["filenumber", 4, "u32", 0], ["lxid", 8, "u32", 0], ["last_valid", 12, "bool", 0], ["last", 16, "i64", 0], ["cached", 24, "i64", 0], ["increment", 32, "i64", 0]];
}

/** For error reports. */
const $c = 'sequence.c';

// We don't want to log each fetching of a value from a sequence,
// so we pre-log a few fetches in advance. In the event of
// crash we can lose (skip over) as many values as we pre-logged.
// We store a SeqTable item for every sequence we have touched in the current
// session.  This is needed to hold onto nextval/currval state.  (We can't
// rely on the relcache, since it's only, well, a cache, and may decide to
// discard entries.)
// pg_class OID of this sequence (hash key)
// last seen relfilenumber of this sequence
// xact in which we last did a seq op
// do we have a valid "last" value?
// value last returned by nextval
// last value already cached for nextval
// if last != cached, we have not used up all the cached values
// copy of sequence's increment field
// note that increment is zero until we first do nextval_internal()
export let seqhashtab: HTAB = null; // hash table for SeqTable items
export function set_seqhashtab(v: HTAB): HTAB { return (seqhashtab = v); }

// last_used_seq is updated by nextval() to point to the last used
// sequence.
export let last_used_seq: SeqTableData = null;
export function set_last_used_seq(v: SeqTableData): SeqTableData { return (last_used_seq = v); }

/**
 * DefineSequence
 *       Creates a new sequence relation
 */
export function DefineSequence(pstate: ParseState, seq: CreateSeqStmt): ObjectAddress {
  const last_value = [0n];
  const reset_state = [false];
  const is_called = [false];
  const need_seq_rewrite = [false];
  const owned_by = [null] as Arr<List>;
  const stmt: CreateStmt = makeNode(CreateStmt, T_CreateStmt);
  const seqoid = [0];
  let rel: RelationData = null;
  let tuple: HeapTupleData = null;
  let tupDesc: TupleDescData = null;
  let i: number = 0;
  let address = new ObjectAddress();
  // If if_not_exists was given and a relation with the same name already
  // exists, bail out. (Note: we needn't check this when not if_not_exists,
  // because DefineRelation will complain anyway.)
  if (seq.if_not_exists) {
    RangeVarGetAndCheckCreationNamespace(seq.sequence, NoLock, seqoid);
    if (seqoid[0] !== 0) {
      // If we are in an extension script, insist that the pre-existing
      // object be a member of the extension, to avoid security risks.
      address.classId = 1259;
      address.objectId = seqoid[0];
      address.objectSubId = 0;
      checkMembershipInCurrentExtension(address);
      // OK to skip
      ereport(18, $c, 150, 'DefineSequence')?.(errcode(117571716), errmsg("relation \"%s\" already exists, skipping", seq.sequence.relname));
      return cloneAs(ObjectAddress, InvalidObjectAddress);
    }
  }
  const seqform = FormData_pg_sequence.alloc();
  // Check and set all option values
  init_params(pstate, seq.options, seq.for_identity, true, seqform, last_value, reset_state, is_called, need_seq_rewrite, owned_by);
  // Create relation (and fill value[] and null[] for the tuple)
  stmt.tableElts = null;
  const null_ = newArray(3, false);
  const value = newArray<Datum>(3, 0);
  for (i = SEQ_COL_FIRSTCOL; i <= SEQ_COL_LASTCOL; i++) {
    let coldef: ColumnDef = null;
    switch (i) {
      case SEQ_COL_LASTVAL:
        coldef = makeColumnDef($("last_value"), INT8OID, -1, InvalidOid);
        value[i - 1] = Int64GetDatum(last_value[0]);
        break;
      case SEQ_COL_LOG:
        coldef = makeColumnDef($("log_cnt"), INT8OID, -1, InvalidOid);
        value[i - 1] = Int64GetDatum(0n);
        break;
      case SEQ_COL_CALLED:
        coldef = makeColumnDef($("is_called"), BOOLOID, -1, InvalidOid);
        value[i - 1] = BoolGetDatum(false);
        break;
    }
    coldef.is_not_null = true;
    null_[i - 1] = false;
    stmt.tableElts = lappend(stmt.tableElts, coldef);
  }
  stmt.relation = seq.sequence;
  stmt.inhRelations = null;
  stmt.constraints = null;
  stmt.options = null;
  stmt.oncommit = ONCOMMIT_NOOP;
  stmt.tablespacename = null;
  stmt.if_not_exists = seq.if_not_exists;
  assignAs(ObjectAddress, address, DefineRelation(stmt, RELKIND_SEQUENCE, seq.ownerId, null, null));
  seqoid[0] = address.objectId;
  rel = sequence_open(seqoid[0], AccessExclusiveLock);
  tupDesc = rel.rd_att;
  // now initialize the sequence's data
  tuple = heap_form_tuple(tupDesc, value, null_);
  fill_seq_with_data(rel, tuple);
  // process OWNED BY if given
  if (owned_by[0]) {
    process_owned_by(rel, owned_by[0], seq.for_identity);
  }
  sequence_close(rel, NoLock);
  // fill in pg_sequence
  rel = table_open(SequenceRelationId, RowExclusiveLock);
  tupDesc = rel.rd_att;
  const pgs_nulls = newArray(8, false);
  fillAs(pgs_nulls, "bool", 0, 8);
  const pgs_values = newArray<Datum>(8, 0);
  pgs_values[Anum_pg_sequence_seqrelid - 1] = ObjectIdGetDatum(seqoid[0]);
  pgs_values[Anum_pg_sequence_seqtypid - 1] = ObjectIdGetDatum(seqform.seqtypid);
  pgs_values[Anum_pg_sequence_seqstart - 1] = Int64GetDatum(seqform.seqstart);
  pgs_values[Anum_pg_sequence_seqincrement - 1] = Int64GetDatum(seqform.seqincrement);
  pgs_values[Anum_pg_sequence_seqmax - 1] = Int64GetDatum(seqform.seqmax);
  pgs_values[Anum_pg_sequence_seqmin - 1] = Int64GetDatum(seqform.seqmin);
  pgs_values[Anum_pg_sequence_seqcache - 1] = Int64GetDatum(seqform.seqcache);
  pgs_values[Anum_pg_sequence_seqcycle - 1] = BoolGetDatum(seqform.seqcycle);
  tuple = heap_form_tuple(tupDesc, pgs_values, pgs_nulls);
  CatalogTupleInsert(rel, tuple);
  heap_freetuple(tuple);
  table_close(rel, RowExclusiveLock);
  return address;
}

/**
 * Reset a sequence to its initial value.
 *
 * The change is made transactionally, so that on failure of the current
 * transaction, the sequence will be restored to its previous state.
 * We do that by creating a whole new relfilenumber for the sequence; so this
 * works much like the rewriting forms of ALTER TABLE.
 *
 * Caller is assumed to have acquired AccessExclusiveLock on the sequence,
 * which must not be released until end of transaction.  Caller is also
 * responsible for permissions checking.
 */
export function ResetSequence(seq_relid: Oid): void {
  const seq_rel = [null] as Arr<RelationData>;
  const elm = [null] as Arr<SeqTableData>;
  let seq: FormData_pg_sequence_data = null;
  const buf = [0];
  let tuple: HeapTupleData = null;
  let pgstuple: HeapTupleData = null;
  let pgsform: FormData_pg_sequence = null;
  let startv: bigint = 0n;
  // Read the old sequence.  This does a bit more work than really
  // necessary, but it's simple, and we do want to double-check that it's
  // indeed a sequence.
  init_sequence(seq_relid, elm, seq_rel);
  const seqdatatuple = new HeapTupleData();
  read_seq_tuple(seq_rel[0], buf, seqdatatuple);
  pgstuple = SearchSysCache1(SEQRELID, ObjectIdGetDatum(seq_relid));
  if (pgstuple === null) {
    throw elog(21, $c, 277, 'ResetSequence')("cache lookup failed for sequence %u", seq_relid);
  }
  pgsform = FormData_pg_sequence.of(GETSTRUCT(pgstuple));
  startv = pgsform.seqstart;
  ReleaseSysCache(pgstuple);
  // Copy the existing sequence tuple.
  tuple = heap_copytuple(seqdatatuple);
  // Now we're done with the old page
  UnlockReleaseBuffer(buf[0]);
  // Modify the copied tuple to execute the restart (compare the RESTART
  // action in AlterSequence)
  seq = FormData_pg_sequence_data.of(GETSTRUCT(tuple));
  seq.last_value = startv;
  seq.is_called = false;
  seq.log_cnt = 0n;
  // Create a new storage file for the sequence.
  RelationSetNewRelfilenumber(seq_rel[0], seq_rel[0].rd_rel.relpersistence);
  // Ensure sequence's relfrozenxid is at 0, since it won't contain any
  // unfrozen XIDs.  Same with relminmxid, since a sequence will never
  // contain multixacts.
  // Insert the modified tuple into the new storage file.
  fill_seq_with_data(seq_rel[0], tuple);
  // Clear local cache so that we don't think we have cached numbers
  // Note that we do not change the currval() state
  elm[0].cached = elm[0].last;
  sequence_close(seq_rel[0], NoLock);
}

/**
 * Initialize a sequence's relation with the specified tuple as content
 *
 * This handles unlogged sequences by writing to both the main and the init
 * fork as necessary.
 */
export function fill_seq_with_data(rel: RelationData, tuple: HeapTupleData): void {
  fill_seq_fork_with_data(rel, tuple, MAIN_FORKNUM);
  if (rel.rd_rel.relpersistence === RELPERSISTENCE_UNLOGGED) {
    let srel: SMgrRelationData = null;
    srel = smgropen(setPlain(RelFileLocator.alloc(), rel.rd_locator, 12), -1);
    smgrcreate(srel, INIT_FORKNUM, false);
    log_smgrcreate(rel.rd_locator, INIT_FORKNUM);
    fill_seq_fork_with_data(rel, tuple, INIT_FORKNUM);
    FlushRelationBuffers(rel);
    smgrclose(srel);
  }
}

/** Initialize a sequence's relation fork with the specified tuple as content */
export function fill_seq_fork_with_data(rel: RelationData, tuple: HeapTupleData, forkNum: ForkNumber): void {
  let buf: Buffer = 0;
  let page: Ptr = null;
  let sm: sequence_magic = null;
  let offnum: OffsetNumber = 0;
  // Initialize first page of relation with special magic number
  buf = ExtendBufferedRel(struct(BufferManagerRelation, { rel: rel }), forkNum, null, EB_LOCK_FIRST | EB_SKIP_EXTENSION_LOCK);
  page = BufferGetPage(buf);
  PageInit(page, BufferGetPageSize(buf), sequence_magic.$size);
  sm = sequence_magic.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  sm.magic = SEQ_MAGIC;
  // Now insert sequence tuple
  // For heap_insert() that'd be done by heap_prepare_insert(), we don't use
  // that here, so have to do it manually (this is necessary, as the
  // heap_form_tuple() in callers will have marked the tuple as a datum
  // tuple, which needs to be unset before inserting).
  tuple.t_data.t_infomask &= ~HEAP_XACT_MASK;
  tuple.t_data.t_infomask2 &= ~HEAP2_XACT_MASK;
  tuple.t_data.t_infomask |= HEAP_XMAX_INVALID;
  // Since VACUUM does not process sequences, we have to force the tuple to
  // have xmin = FrozenTransactionId now.  Otherwise it would become
  // invisible to SELECTs after 2G transactions.  It is okay to do this
  // because if the current transaction aborts, no other xact will ever
  // examine the sequence tuple anyway.
  //
  // Don't need to unset HEAP_IS_DATUM, it's part of HEAP_XACT_MASK, cleared
  // above.
  HeapTupleHeaderSetXmin(tuple.t_data, FrozenTransactionId);
  HeapTupleHeaderSetXminFrozen(tuple.t_data);
  HeapTupleHeaderSetCmin(tuple.t_data, FirstCommandId);
  HeapTupleHeaderSetXmax(tuple.t_data, InvalidTransactionId);
  ItemPointerSet(tuple.t_data.t_ctid, 0, FirstOffsetNumber);
  // check the comment above nextval_internal()'s equivalent call.
  if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
    GetTopTransactionId();
  }
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  MarkBufferDirty(buf);
  offnum = PageAddItemExtended(page, tuple.t_data, tuple.t_len, 0, 0);
  if (offnum !== FirstOffsetNumber) {
    throw elog(21, $c, 409, 'fill_seq_fork_with_data')("failed to add sequence tuple to page");
  }
  // XLOG stuff
  if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0) || (forkNum | 0) === INIT_FORKNUM) {
    let recptr: XLogRecPtr = 0;
    XLogBeginInsert();
    XLogRegisterBuffer(0, buf, REGBUF_WILL_INIT);
    const xlrec = xl_seq_rec.alloc();
    setPlain(xlrec, rel.rd_locator, 12);
    XLogRegisterData(xlrec, sizeof(xl_seq_rec));
    XLogRegisterData(tuple.t_data, tuple.t_len);
    recptr = XLogInsert(RM_SEQ_ID, XLOG_SEQ_LOG);
    PageSetLSN(page, recptr);
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  UnlockReleaseBuffer(buf);
}

/**
 * AlterSequence
 *
 * Modify the definition of a sequence relation
 */
export function AlterSequence(pstate: ParseState, stmt: AlterSeqStmt): ObjectAddress {
  let relid: Oid = 0;
  const elm = [null] as Arr<SeqTableData>;
  const seqrel = [null] as Arr<RelationData>;
  const buf = [0];
  let seqform: FormData_pg_sequence = null;
  let newdataform: FormData_pg_sequence_data = null;
  const need_seq_rewrite = [false];
  const owned_by = [null] as Arr<List>;
  let rel: RelationData = null;
  let seqtuple: HeapTupleData = null;
  const reset_state = [false];
  const is_called = [false];
  const last_value = [0n];
  let newdatatuple: HeapTupleData = null;
  // Open and lock sequence, and check for ownership along the way.
  relid = RangeVarGetRelidExtended(stmt.sequence, ShareRowExclusiveLock, (stmt.missing_ok ? RVR_MISSING_OK : 0) >>> 0, RangeVarCallbackOwnsRelation, null);
  if (relid === InvalidOid) {
    ereport(18, $c, 468, 'AlterSequence')?.(errmsg("relation \"%s\" does not exist, skipping", stmt.sequence.relname));
    return cloneAs(ObjectAddress, InvalidObjectAddress);
  }
  init_sequence(relid, elm, seqrel);
  rel = table_open(SequenceRelationId, RowExclusiveLock);
  seqtuple = SearchSysCacheCopy(SEQRELID, ObjectIdGetDatum(relid), 0, 0, 0);
  if (seqtuple === null) {
    throw elog(21, $c, 480, 'AlterSequence')("cache lookup failed for sequence %u", relid);
  }
  seqform = FormData_pg_sequence.of(GETSTRUCT(seqtuple));
  const datatuple = new HeapTupleData();
  // lock page buffer and read tuple into new sequence structure
  read_seq_tuple(seqrel[0], buf, datatuple);
  // copy the existing sequence data tuple, so it can be modified locally
  newdatatuple = heap_copytuple(datatuple);
  newdataform = FormData_pg_sequence_data.of(GETSTRUCT(newdatatuple));
  last_value[0] = newdataform.last_value;
  is_called[0] = newdataform.is_called;
  UnlockReleaseBuffer(buf[0]);
  // Check and set new values
  init_params(pstate, stmt.options, stmt.for_identity, false, seqform, last_value, reset_state, is_called, need_seq_rewrite, owned_by);
  // If needed, rewrite the sequence relation itself
  if (need_seq_rewrite[0]) {
    // check the comment above nextval_internal()'s equivalent call.
    if (seqrel[0].rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || seqrel[0].rd_createSubid === 0 && seqrel[0].rd_firstRelfilelocatorSubid === 0)) {
      GetTopTransactionId();
    }
    // Create a new storage file for the sequence, making the state
    // changes transactional.
    RelationSetNewRelfilenumber(seqrel[0], seqrel[0].rd_rel.relpersistence);
    // Ensure sequence's relfrozenxid is at 0, since it won't contain any
    // unfrozen XIDs.  Same with relminmxid, since a sequence will never
    // contain multixacts.
    // Insert the modified tuple into the new storage file.
    newdataform.last_value = last_value[0];
    newdataform.is_called = is_called[0];
    if (reset_state[0]) {
      newdataform.log_cnt = 0n;
    }
    fill_seq_with_data(seqrel[0], newdatatuple);
  }
  // Clear local cache so that we don't think we have cached numbers
  // Note that we do not change the currval() state
  elm[0].cached = elm[0].last;
  // process OWNED BY if given
  if (owned_by[0]) {
    process_owned_by(seqrel[0], owned_by[0], stmt.for_identity);
  }
  // update the pg_sequence tuple (we could skip this in some cases...)
  CatalogTupleUpdate(rel, seqtuple.t_self, seqtuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, relid, 0, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = relid;
  address.objectSubId = 0;
  table_close(rel, RowExclusiveLock);
  sequence_close(seqrel[0], NoLock);
  return address;
}

export function SequenceChangePersistence(relid: Oid, newrelpersistence: number): void {
  const elm = [null] as Arr<SeqTableData>;
  const seqrel = [null] as Arr<RelationData>;
  const buf = [0];
  // ALTER SEQUENCE acquires this lock earlier.  If we're processing an
  // owned sequence for ALTER TABLE, lock now.  Without the lock, we'd
  // discard increments from nextval() calls (in other sessions) between
  // this function's buffer unlock and this transaction's commit.
  LockRelationOid(relid, AccessExclusiveLock);
  init_sequence(relid, elm, seqrel);
  // check the comment above nextval_internal()'s equivalent call.
  if (seqrel[0].rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || seqrel[0].rd_createSubid === 0 && seqrel[0].rd_firstRelfilelocatorSubid === 0)) {
    GetTopTransactionId();
  }
  const seqdatatuple = new HeapTupleData();
  read_seq_tuple(seqrel[0], buf, seqdatatuple);
  RelationSetNewRelfilenumber(seqrel[0], newrelpersistence);
  fill_seq_with_data(seqrel[0], seqdatatuple);
  UnlockReleaseBuffer(buf[0]);
  sequence_close(seqrel[0], NoLock);
}

export function DeleteSequenceTuple(relid: Oid): void {
  let rel: RelationData = null;
  let tuple: HeapTupleData = null;
  rel = table_open(SequenceRelationId, RowExclusiveLock);
  tuple = SearchSysCache1(SEQRELID, ObjectIdGetDatum(relid));
  if (tuple === null) {
    throw elog(21, $c, 592, 'DeleteSequenceTuple')("cache lookup failed for sequence %u", relid);
  }
  CatalogTupleDelete(rel, tuple.t_self);
  ReleaseSysCache(tuple);
  table_close(rel, RowExclusiveLock);
}

/**
 * Note: nextval with a text argument is no longer exported as a pg_proc
 * entry, but we keep it around to ease porting of C code that may have
 * called the function directly.
 */
export function nextval(fcinfo: FunctionCallInfoBaseData): Datum {
  const seqin: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  let sequence: RangeVar = null;
  let relid: Oid = 0;
  sequence = makeRangeVarFromNameList(textToQualifiedNameList(seqin));
  // XXX: This is not safe in the presence of concurrent DDL, but acquiring
  // a lock here is more expensive than letting nextval_internal do it,
  // since the latter maintains a cache that keeps us from hitting the lock
  // manager more than once per transaction.  It's not clear whether the
  // performance penalty is material in practice, but for now, we do it this
  // way.
  relid = RangeVarGetRelidExtended(sequence, 0, 0, null, null);
  return Int64GetDatum(nextval_internal(relid, true));
}

export function nextval_oid(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  return Int64GetDatum(nextval_internal(relid, true));
}

export function nextval_internal(relid: Oid, check_permissions: boolean): bigint {
  const elm = [null] as Arr<SeqTableData>;
  const seqrel = [null] as Arr<RelationData>;
  const buf = [0];
  let page: Ptr = null;
  let pgstuple: HeapTupleData = null;
  let pgsform: FormData_pg_sequence = null;
  let seq: FormData_pg_sequence_data = null;
  let incby: bigint = 0n;
  let maxv: bigint = 0n;
  let minv: bigint = 0n;
  let cache: bigint = 0n;
  let log: bigint = 0n;
  let fetch: bigint = 0n;
  let last: bigint = 0n;
  let result: bigint = 0n;
  let next: bigint = 0n;
  let rescnt: bigint = 0n;
  let cycle: boolean = false;
  let logit: boolean = false;
  // open and lock sequence
  init_sequence(relid, elm, seqrel);
  if (check_permissions && pg_class_aclcheck(elm[0].relid, GetUserId(), 260n) !== ACLCHECK_OK) {
    throw ereport(21, $c, 665, 'nextval_internal')(errcode(16797828), errmsg("permission denied for sequence %s", seqrel[0].rd_rel.relname.data));
  }
  // read-only transactions may only modify temp sequences
  if (!seqrel[0].rd_islocaltemp) {
    PreventCommandIfReadOnly($("nextval()"));
  }
  // Forbid this during parallel operation because, to make it work, the
  // cooperating backends would need to share the backend-local cached
  // sequence information.  Currently, we don't support that.
  PreventCommandIfParallelMode($("nextval()"));
  if (elm[0].last !== elm[0].cached) {
    // some numbers were cached
    elm[0].last = BigInt.asIntN(64, elm[0].last + elm[0].increment);
    sequence_close(seqrel[0], NoLock);
    last_used_seq = elm[0];
    return elm[0].last;
  }
  pgstuple = SearchSysCache1(SEQRELID, ObjectIdGetDatum(relid));
  if (pgstuple === null) {
    throw elog(21, $c, 693, 'nextval_internal')("cache lookup failed for sequence %u", relid);
  }
  pgsform = FormData_pg_sequence.of(GETSTRUCT(pgstuple));
  incby = pgsform.seqincrement;
  maxv = pgsform.seqmax;
  minv = pgsform.seqmin;
  cache = pgsform.seqcache;
  cycle = pgsform.seqcycle;
  ReleaseSysCache(pgstuple);
  const seqdatatuple = new HeapTupleData();
  // lock page buffer and read tuple
  seq = read_seq_tuple(seqrel[0], buf, seqdatatuple);
  page = BufferGetPage(buf[0]);
  last = next = result = seq.last_value;
  fetch = cache;
  log = seq.log_cnt;
  if (!seq.is_called) {
    rescnt++; // return last_value if not is_called
    fetch--;
  }
  // Decide whether we should emit a WAL log record.  If so, force up the
  // fetch count to grab SEQ_LOG_VALS more values than we actually need to
  // cache.  (These will then be usable without logging.)
  //
  // If this is the first nextval after a checkpoint, we must force a new
  // WAL record to be written anyway, else replay starting from the
  // checkpoint would fail to advance the sequence past the logged values.
  // In this case we may as well fetch extra values.
  if (log < fetch || !seq.is_called) {
    // forced log to satisfy local demand for values
    fetch = log = BigInt.asIntN(64, fetch + 32n);
    logit = true;
  } else {
    const redoptr: XLogRecPtr = GetRedoRecPtr();
    if (PageGetLSN(page) <= redoptr) {
      // last update of seq was before checkpoint
      fetch = log = BigInt.asIntN(64, fetch + 32n);
      logit = true;
    }
  }
  while (fetch) {
    // try to fetch cache [+ log ] numbers
    // Check MAXVALUE for ascending sequences and MINVALUE for descending
    // sequences
    if (incby > 0n) {
      // ascending sequence
      if (maxv >= 0n && next > BigInt.asIntN(64, maxv - incby) || maxv < 0n && BigInt.asIntN(64, next + incby) > maxv) {
        if (rescnt > 0n) {
          break;
        }
        // stop fetching
        if (!cycle) {
          throw ereport(21, $c, 759, 'nextval_internal')(errcode(402653314), errmsg("nextval: reached maximum value of sequence \"%s\" (%ld)", seqrel[0].rd_rel.relname.data, maxv));
        }
        next = minv;
      } else {
        next = BigInt.asIntN(64, next + incby);
      }
    } else {
      // descending sequence
      if (minv < 0n && next < BigInt.asIntN(64, minv - incby) || minv >= 0n && BigInt.asIntN(64, next + incby) < minv) {
        if (rescnt > 0n) {
          break;
        }
        // stop fetching
        if (!cycle) {
          throw ereport(21, $c, 778, 'nextval_internal')(errcode(402653314), errmsg("nextval: reached minimum value of sequence \"%s\" (%ld)", seqrel[0].rd_rel.relname.data, minv));
        }
        next = maxv;
      } else {
        next = BigInt.asIntN(64, next + incby);
      }
    }
    fetch--;
    if (rescnt < cache) {
      log--;
      rescnt++;
      last = next;
      if (rescnt === 1n) {
        // if it's first result -
        result = next; // it's what to return
      }
    }
  }
  log = BigInt.asIntN(64, log - fetch); // adjust for any unfetched numbers
  // save info in local cache
  elm[0].increment = incby;
  elm[0].last = result; // last returned number
  elm[0].cached = last; // last fetched number
  elm[0].last_valid = true;
  last_used_seq = elm[0];
  // If something needs to be WAL logged, acquire an xid, so this
  // transaction's commit will trigger a WAL flush and wait for syncrep.
  // It's sufficient to ensure the toplevel transaction has an xid, no need
  // to assign xids subxacts, that'll already trigger an appropriate wait.
  // (Have to do that here, so we're outside the critical section)
  if (logit && (seqrel[0].rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || seqrel[0].rd_createSubid === 0 && seqrel[0].rd_firstRelfilelocatorSubid === 0))) {
    GetTopTransactionId();
  }
  // ready to change the on-disk (or really, in-buffer) tuple
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // We must mark the buffer dirty before doing XLogInsert(); see notes in
  // SyncOneBuffer().  However, we don't apply the desired changes just yet.
  // This looks like a violation of the buffer update protocol, but it is in
  // fact safe because we hold exclusive lock on the buffer.  Any other
  // process, including a checkpoint, that tries to examine the buffer
  // contents will block until we release the lock, and then will see the
  // final state that we install below.
  MarkBufferDirty(buf[0]);
  // XLOG stuff
  if (logit && (seqrel[0].rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || seqrel[0].rd_createSubid === 0 && seqrel[0].rd_firstRelfilelocatorSubid === 0))) {
    let recptr: XLogRecPtr = 0;
    // We don't log the current state of the tuple, but rather the state
    // as it would appear after "log" more fetches.  This lets us skip
    // that many future WAL records, at the cost that we lose those
    // sequence values if we crash.
    XLogBeginInsert();
    XLogRegisterBuffer(0, buf[0], REGBUF_WILL_INIT);
    // set values that will be saved in xlog
    seq.last_value = next;
    seq.is_called = true;
    seq.log_cnt = 0n;
    const xlrec = xl_seq_rec.alloc();
    setPlain(xlrec, seqrel[0].rd_locator, 12);
    XLogRegisterData(xlrec, sizeof(xl_seq_rec));
    XLogRegisterData(seqdatatuple.t_data, seqdatatuple.t_len);
    recptr = XLogInsert(RM_SEQ_ID, XLOG_SEQ_LOG);
    PageSetLSN(page, recptr);
  }
  // Now update sequence tuple to the intended final state
  seq.last_value = last; // last fetched number
  seq.is_called = true;
  seq.log_cnt = log; // how much is logged
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  UnlockReleaseBuffer(buf[0]);
  sequence_close(seqrel[0], NoLock);
  return result;
}

export function currval_oid(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let result: bigint = 0n;
  const elm = [null] as Arr<SeqTableData>;
  const seqrel = [null] as Arr<RelationData>;
  // open and lock sequence
  init_sequence(relid, elm, seqrel);
  if (pg_class_aclcheck(elm[0].relid, GetUserId(), 258n) !== ACLCHECK_OK) {
    throw ereport(21, $c, 891, 'currval_oid')(errcode(16797828), errmsg("permission denied for sequence %s", seqrel[0].rd_rel.relname.data));
  }
  if (!elm[0].last_valid) {
    throw ereport(21, $c, 897, 'currval_oid')(errcode(325), errmsg("currval of sequence \"%s\" is not yet defined in this session", seqrel[0].rd_rel.relname.data));
  }
  result = elm[0].last;
  sequence_close(seqrel[0], NoLock);
  return Int64GetDatum(result);
}

export function lastval(fcinfo: FunctionCallInfoBaseData): Datum {
  let seqrel: RelationData = null;
  let result: bigint = 0n;
  if (last_used_seq === null) {
    throw ereport(21, $c, 916, 'lastval')(errcode(325), errmsg("lastval is not yet defined in this session"));
  }
  // Someone may have dropped the sequence since the last nextval()
  if (!SearchSysCacheExists(RELOID, ObjectIdGetDatum(last_used_seq.relid), 0, 0, 0)) {
    throw ereport(21, $c, 922, 'lastval')(errcode(325), errmsg("lastval is not yet defined in this session"));
  }
  seqrel = lock_and_open_sequence(last_used_seq);
  // nextval() must have already been called for this sequence
  if (pg_class_aclcheck(last_used_seq.relid, GetUserId(), 258n) !== ACLCHECK_OK) {
    throw ereport(21, $c, 933, 'lastval')(errcode(16797828), errmsg("permission denied for sequence %s", seqrel.rd_rel.relname.data));
  }
  result = last_used_seq.last;
  sequence_close(seqrel, NoLock);
  return Int64GetDatum(result);
}

/**
 * Main internal procedure that handles 2 & 3 arg forms of SETVAL.
 *
 * Note that the 3 arg version (which sets the is_called flag) is
 * only for use in pg_dump, and setting the is_called flag may not
 * work if multiple users are attached to the database and referencing
 * the sequence (unlikely if pg_dump is restoring it).
 *
 * It is necessary to have the 3 arg version so that pg_dump can
 * restore the state of a sequence exactly during data-only restores -
 * it is the only way to clear the is_called flag in an existing
 * sequence.
 */
export function SetSequence(relid: Oid, next: bigint, iscalled: boolean): void {
  const elm = [null] as Arr<SeqTableData>;
  const seqrel = [null] as Arr<RelationData>;
  const buf = [0];
  let seq: FormData_pg_sequence_data = null;
  let pgstuple: HeapTupleData = null;
  let pgsform: FormData_pg_sequence = null;
  let maxv: bigint = 0n;
  let minv: bigint = 0n;
  // open and lock sequence
  init_sequence(relid, elm, seqrel);
  if (pg_class_aclcheck(elm[0].relid, GetUserId(), 4n) !== ACLCHECK_OK) {
    throw ereport(21, $c, 974, 'SetSequence')(errcode(16797828), errmsg("permission denied for sequence %s", seqrel[0].rd_rel.relname.data));
  }
  pgstuple = SearchSysCache1(SEQRELID, ObjectIdGetDatum(relid));
  if (pgstuple === null) {
    throw elog(21, $c, 981, 'SetSequence')("cache lookup failed for sequence %u", relid);
  }
  pgsform = FormData_pg_sequence.of(GETSTRUCT(pgstuple));
  maxv = pgsform.seqmax;
  minv = pgsform.seqmin;
  ReleaseSysCache(pgstuple);
  // read-only transactions may only modify temp sequences
  if (!seqrel[0].rd_islocaltemp) {
    PreventCommandIfReadOnly($("setval()"));
  }
  // Forbid this during parallel operation because, to make it work, the
  // cooperating backends would need to share the backend-local cached
  // sequence information.  Currently, we don't support that.
  PreventCommandIfParallelMode($("setval()"));
  const seqdatatuple = new HeapTupleData();
  // lock page buffer and read tuple
  seq = read_seq_tuple(seqrel[0], buf, seqdatatuple);
  if (next < minv || next > maxv) {
    throw ereport(21, $c, 1002, 'SetSequence')(errcode(50331778), errmsg("setval: value %ld is out of bounds for sequence \"%s\" (%ld..%ld)", next, seqrel[0].rd_rel.relname.data, minv, maxv));
  }
  // Set the currval() state only if iscalled = true
  if (iscalled) {
    elm[0].last = next; // last returned number
    elm[0].last_valid = true;
  }
  // In any case, forget any future cached numbers
  elm[0].cached = elm[0].last;
  // check the comment above nextval_internal()'s equivalent call.
  if (seqrel[0].rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || seqrel[0].rd_createSubid === 0 && seqrel[0].rd_firstRelfilelocatorSubid === 0)) {
    GetTopTransactionId();
  }
  // ready to change the on-disk (or really, in-buffer) tuple
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  seq.last_value = next; // last fetched number
  seq.is_called = iscalled;
  seq.log_cnt = 0n;
  MarkBufferDirty(buf[0]);
  // XLOG stuff
  if (seqrel[0].rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || seqrel[0].rd_createSubid === 0 && seqrel[0].rd_firstRelfilelocatorSubid === 0)) {
    let recptr: XLogRecPtr = 0;
    const page: Ptr = BufferGetPage(buf[0]);
    XLogBeginInsert();
    XLogRegisterBuffer(0, buf[0], REGBUF_WILL_INIT);
    const xlrec = xl_seq_rec.alloc();
    setPlain(xlrec, seqrel[0].rd_locator, 12);
    XLogRegisterData(xlrec, sizeof(xl_seq_rec));
    XLogRegisterData(seqdatatuple.t_data, seqdatatuple.t_len);
    recptr = XLogInsert(RM_SEQ_ID, XLOG_SEQ_LOG);
    PageSetLSN(page, recptr);
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  UnlockReleaseBuffer(buf[0]);
  sequence_close(seqrel[0], NoLock);
}

/**
 * Implement the 2 arg setval procedure.
 * See SetSequence for discussion.
 */
export function setval_oid(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const next: bigint = DatumGetInt64(fcinfo.args[1].value);
  SetSequence(relid, next, true);
  return Int64GetDatum(next);
}

/**
 * Implement the 3 arg setval procedure.
 * See SetSequence for discussion.
 */
export function setval3_oid(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const next: bigint = DatumGetInt64(fcinfo.args[1].value);
  const iscalled: boolean = DatumGetBool(fcinfo.args[2].value);
  SetSequence(relid, next, iscalled);
  return Int64GetDatum(next);
}

/**
 * Open the sequence and acquire lock if needed
 *
 * If we haven't touched the sequence already in this transaction,
 * we need to acquire a lock.  We arrange for the lock to
 * be owned by the top transaction, so that we don't need to do it
 * more than once per xact.
 */
export function lock_and_open_sequence(seq: SeqTableData): RelationData {
  const thislxid: LocalTransactionId = MyProc.$m.getU32(MyProc.$o + 56 /* vxid.lxid */);
  // Get the lock if not already held in this xact
  if (seq.lxid !== thislxid) {
    let currentOwner: ResourceOwnerData = null;
    currentOwner = CurrentResourceOwner;
    set_CurrentResourceOwner(TopTransactionResourceOwner);
    LockRelationOid(seq.relid, RowExclusiveLock);
    set_CurrentResourceOwner(currentOwner);
    // Flag that we have a lock in the current xact
    seq.lxid = thislxid;
  }
  // We now know we have the lock, and can safely open the rel
  return sequence_open(seq.relid, NoLock);
}

/** Creates the hash table for storing sequence data */
export function create_seq_hashtable(): void {
  const ctl = new HASHCTL();
  ctl.keysize = 4;
  ctl.entrysize = SeqTableData.$size, ctl.$entry = SeqTableData;
  seqhashtab = hash_create($("Sequence values"), 16n, ctl, HASH_ELEM | HASH_BLOBS);
}

/**
 * Given a relation OID, open and lock the sequence.  p_elm and p_rel are
 * output parameters.
 */
export function init_sequence(relid_in: Oid, p_elm: Arr<SeqTableData>, p_rel: Arr<RelationData>): void {
  const relid = scalarBox("u32", relid_in);
  let elm: SeqTableData = null;
  let seqrel: RelationData = null;
  const found = [false];
  // Find or create a hash table entry for this sequence
  if (seqhashtab === null) {
    create_seq_hashtable();
  }
  elm = hash_search(seqhashtab, typed(relid, "u32"), HASH_ENTER, found);
  // Initialize the new hash table entry if it did not exist already.
  //
  // NOTE: seqhashtab entries are stored for the life of a backend (unless
  // explicitly discarded with DISCARD). If the sequence itself is deleted
  // then the entry becomes wasted memory, but it's small enough that this
  // should not matter.
  if (!found[0]) {
    // relid already filled in
    elm.filenumber = InvalidRelFileNumber;
    elm.lxid = InvalidLocalTransactionId;
    elm.last_valid = false;
    elm.last = elm.cached = 0n;
  }
  // Open the sequence relation.
  seqrel = lock_and_open_sequence(elm);
  // If the sequence has been transactionally replaced since we last saw it,
  // discard any cached-but-unissued values.  We do not touch the currval()
  // state, however.
  if (seqrel.rd_rel.relfilenode !== elm.filenumber) {
    elm.filenumber = seqrel.rd_rel.relfilenode;
    elm.cached = elm.last;
  }
  // Return results
  p_elm[0] = elm;
  p_rel[0] = seqrel;
}

/**
 * Given an opened sequence relation, lock the page buffer and find the tuple
 *
 * *buf receives the reference to the pinned-and-ex-locked buffer
 * *seqdatatuple receives the reference to the sequence tuple proper
 *   (this arg should point to a local variable of type HeapTupleData)
 *
 * Function's return value points to the data payload of the tuple
 */
export function read_seq_tuple(rel: RelationData, buf: Arr<Buffer>, seqdatatuple: HeapTupleData): FormData_pg_sequence_data {
  let page: Ptr = null;
  let lp: ItemIdData = null;
  let sm: sequence_magic = null;
  let seq: FormData_pg_sequence_data = null;
  buf[0] = ReadBuffer(rel, 0);
  LockBuffer(buf[0], BUFFER_LOCK_EXCLUSIVE);
  page = BufferGetPage(buf[0]);
  sm = sequence_magic.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  if (sm.magic !== SEQ_MAGIC) {
    throw elog(21, $c, 1217, 'read_seq_tuple')("bad magic number in sequence \"%s\": %08X", rel.rd_rel.relname.data, sm.magic);
  }
  lp = PageGetItemId(page, FirstOffsetNumber);
  // Note we currently only bother to set these two fields of *seqdatatuple
  seqdatatuple.t_data = HeapTupleHeaderData.of(PageGetItem(page, lp));
  seqdatatuple.t_len = lp.lp_len;
  // Previous releases of Postgres neglected to prevent SELECT FOR UPDATE on
  // a sequence, which would leave a non-frozen XID in the sequence tuple's
  // xmax, which eventually leads to clog access failures or worse. If we
  // see this has happened, clean up after it.  We treat this like a hint
  // bit update, ie, don't bother to WAL-log it, since we can certainly do
  // this again if the update gets lost.
  if (HeapTupleHeaderGetRawXmax(seqdatatuple.t_data) !== InvalidTransactionId) {
    HeapTupleHeaderSetXmax(seqdatatuple.t_data, InvalidTransactionId);
    seqdatatuple.t_data.t_infomask &= ~HEAP_XMAX_COMMITTED;
    seqdatatuple.t_data.t_infomask |= HEAP_XMAX_INVALID;
    MarkBufferDirtyHint(buf[0], true);
  }
  seq = FormData_pg_sequence_data.of(GETSTRUCT(seqdatatuple));
  return seq;
}

/**
 * init_params: process the options list of CREATE or ALTER SEQUENCE, and
 * store the values into appropriate fields of seqform, for changes that go
 * into the pg_sequence catalog, and fields for changes to the sequence
 * relation itself (*is_called, *last_value and *reset_state).  Set
 * *need_seq_rewrite to true if we changed any parameters that require
 * rewriting the sequence's relation (interesting for ALTER SEQUENCE).  Also
 * set *owned_by to any OWNED BY option, or to NIL if there is none.  Set
 * *reset_state to true if the internal state of the sequence needs to be
 * reset, affecting future nextval() calls, for example with WAL logging.
 *
 * If isInit is true, fill any unspecified options with default values;
 * otherwise, do not change existing options that aren't explicitly overridden.
 *
 * Note: we force a sequence rewrite whenever we change parameters that affect
 * generation of future sequence values, even if the metadata per se is not
 * changed.  This allows ALTER SEQUENCE to behave transactionally.  Currently,
 * the only option that doesn't cause that is OWNED BY.  It's *necessary* for
 * ALTER SEQUENCE OWNED BY to not rewrite the sequence, because that would
 * break pg_upgrade by causing unwanted changes in the sequence's
 * relfilenumber.
 */
export function init_params(pstate: ParseState, options: List, for_identity: boolean, isInit: boolean, seqform: FormData_pg_sequence, last_value: Arr<bigint>, reset_state: Arr<boolean>, is_called: Arr<boolean>, need_seq_rewrite: Arr<boolean>, owned_by: Arr<List>): void {
  let as_type: DefElem = null;
  let start_value: DefElem = null;
  let restart_value: DefElem = null;
  let increment_by: DefElem = null;
  let max_value: DefElem = null;
  let min_value: DefElem = null;
  let cache_value: DefElem = null;
  let is_cycled: DefElem = null;
  let option: ListCell = null;
  let reset_max_value: boolean = false;
  let reset_min_value: boolean = false;
  need_seq_rewrite[0] = false;
  owned_by[0] = null;
  for (let option__state = { l: options, i: 0 } as ForEachState; option__state.l !== null && option__state.i < option__state.l.length ? (option = ListCell.at(option__state.l.elements, option__state.i), 1) : (option = null, 0); option__state.i++) {
    const defel: DefElem = option.ptr_value;
    if (strcmp(defel.defname, $("as")) === 0) {
      if (as_type) {
        errorConflictingDefElem(defel, pstate);
      }
      as_type = defel;
      need_seq_rewrite[0] = true;
    } else if (strcmp(defel.defname, $("increment")) === 0) {
      if (increment_by) {
        errorConflictingDefElem(defel, pstate);
      }
      increment_by = defel;
      need_seq_rewrite[0] = true;
    } else if (strcmp(defel.defname, $("start")) === 0) {
      if (start_value) {
        errorConflictingDefElem(defel, pstate);
      }
      start_value = defel;
      need_seq_rewrite[0] = true;
    } else if (strcmp(defel.defname, $("restart")) === 0) {
      if (restart_value) {
        errorConflictingDefElem(defel, pstate);
      }
      restart_value = defel;
      need_seq_rewrite[0] = true;
    } else if (strcmp(defel.defname, $("maxvalue")) === 0) {
      if (max_value) {
        errorConflictingDefElem(defel, pstate);
      }
      max_value = defel;
      need_seq_rewrite[0] = true;
    } else if (strcmp(defel.defname, $("minvalue")) === 0) {
      if (min_value) {
        errorConflictingDefElem(defel, pstate);
      }
      min_value = defel;
      need_seq_rewrite[0] = true;
    } else if (strcmp(defel.defname, $("cache")) === 0) {
      if (cache_value) {
        errorConflictingDefElem(defel, pstate);
      }
      cache_value = defel;
      need_seq_rewrite[0] = true;
    } else if (strcmp(defel.defname, $("cycle")) === 0) {
      if (is_cycled) {
        errorConflictingDefElem(defel, pstate);
      }
      is_cycled = defel;
      need_seq_rewrite[0] = true;
    } else if (strcmp(defel.defname, $("owned_by")) === 0) {
      if (owned_by[0]) {
        errorConflictingDefElem(defel, pstate);
      }
      owned_by[0] = defGetQualifiedName(defel);
    } else if (strcmp(defel.defname, $("sequence_name")) === 0) {
      // The parser allows this, but it is only for identity columns, in
      // which case it is filtered out in parse_utilcmd.c.  We only get
      // here if someone puts it into a CREATE SEQUENCE, where it'd be
      // redundant.  (The same is true for the equally-nonstandard
      // LOGGED and UNLOGGED options, but for those, the default error
      // below seems sufficient.)
      throw ereport(21, $c, 1372, 'init_params')(errcode(16801924), errmsg("invalid sequence option SEQUENCE NAME"), parser_errposition(pstate, defel.location));
    } else {
      throw elog(21, $c, 1378, 'init_params')("option \"%s\" not recognized", defel.defname);
    }
  }
  // We must reset the state of the sequence when isInit or when changing
  // any parameters that would affect future nextval allocations.
  if (isInit) {
    reset_state[0] = true;
  }
  // AS type
  if (as_type !== null) {
    const newtypid: Oid = typenameTypeId(pstate, defGetTypeName(as_type));
    if (newtypid !== INT2OID && newtypid !== INT4OID && newtypid !== INT8OID) {
      throw ereport(21, $c, 1397, 'init_params')(errcode(50856066), for_identity ? errmsg("identity column type must be smallint, integer, or bigint") : errmsg("sequence type must be smallint, integer, or bigint"));
    }
    if (!isInit) {
      // When changing type and the old sequence min/max values were the
      // min/max of the old type, adjust sequence min/max values to
      // min/max of new type.  (Otherwise, the user chose explicit
      // min/max values, which we'll leave alone.)
      if (seqform.seqtypid === INT2OID && seqform.seqmax === 32767n || seqform.seqtypid === INT4OID && seqform.seqmax === 2147483647n || seqform.seqtypid === INT8OID && seqform.seqmax === PG_INT64_MAX) {
        reset_max_value = true;
      }
      if (seqform.seqtypid === INT2OID && seqform.seqmin === -32768n || seqform.seqtypid === INT4OID && seqform.seqmin === -2147483648n || seqform.seqtypid === INT8OID && seqform.seqmin === -9223372036854775808n) {
        reset_min_value = true;
      }
    }
    seqform.seqtypid = newtypid;
  } else if (isInit) {
    seqform.seqtypid = INT8OID;
  }
  // INCREMENT BY
  if (increment_by !== null) {
    seqform.seqincrement = defGetInt64(increment_by);
    if (seqform.seqincrement === 0n) {
      throw ereport(21, $c, 1433, 'init_params')(errcode(50856066), errmsg("INCREMENT must not be zero"));
    }
    reset_state[0] = true;
  } else if (isInit) {
    seqform.seqincrement = 1n;
  }
  // CYCLE
  if (is_cycled !== null) {
    seqform.seqcycle = (is_cycled.arg as any as Boolean).boolval;
    reset_state[0] = true;
  } else if (isInit) {
    seqform.seqcycle = false;
  }
  // MAXVALUE (null arg means NO MAXVALUE)
  if (max_value !== null && max_value.arg !== null) {
    seqform.seqmax = defGetInt64(max_value);
    reset_state[0] = true;
  } else if (isInit || max_value !== null || reset_max_value) {
    if (seqform.seqincrement > 0n || reset_max_value) {
      // ascending seq
      if (seqform.seqtypid === INT2OID) {
        seqform.seqmax = 32767n;
      } else if (seqform.seqtypid === INT4OID) {
        seqform.seqmax = 2147483647n;
      } else {
        seqform.seqmax = PG_INT64_MAX;
      }
    } else {
      seqform.seqmax = -1n; // descending seq
    }
    reset_state[0] = true;
  }
  // Validate maximum value.  No need to check INT8 as seqmax is an int64
  if (seqform.seqtypid === INT2OID && (seqform.seqmax < -32768n || seqform.seqmax > 32767n) || seqform.seqtypid === INT4OID && (seqform.seqmax < -2147483648n || seqform.seqmax > 2147483647n)) {
    throw ereport(21, $c, 1481, 'init_params')(errcode(50856066), errmsg("MAXVALUE (%ld) is out of range for sequence data type %s", seqform.seqmax, format_type_be(seqform.seqtypid)));
  }
  // MINVALUE (null arg means NO MINVALUE)
  if (min_value !== null && min_value.arg !== null) {
    seqform.seqmin = defGetInt64(min_value);
    reset_state[0] = true;
  } else if (isInit || min_value !== null || reset_min_value) {
    if (seqform.seqincrement < 0n || reset_min_value) {
      // descending seq
      if (seqform.seqtypid === INT2OID) {
        seqform.seqmin = -32768n;
      } else if (seqform.seqtypid === INT4OID) {
        seqform.seqmin = -2147483648n;
      } else {
        seqform.seqmin = -9223372036854775808n;
      }
    } else {
      seqform.seqmin = 1n; // ascending seq
    }
    reset_state[0] = true;
  }
  // Validate minimum value.  No need to check INT8 as seqmin is an int64
  if (seqform.seqtypid === INT2OID && (seqform.seqmin < -32768n || seqform.seqmin > 32767n) || seqform.seqtypid === INT4OID && (seqform.seqmin < -2147483648n || seqform.seqmin > 2147483647n)) {
    throw ereport(21, $c, 1513, 'init_params')(errcode(50856066), errmsg("MINVALUE (%ld) is out of range for sequence data type %s", seqform.seqmin, format_type_be(seqform.seqtypid)));
  }
  // crosscheck min/max
  if (seqform.seqmin >= seqform.seqmax) {
    throw ereport(21, $c, 1521, 'init_params')(errcode(50856066), errmsg("MINVALUE (%ld) must be less than MAXVALUE (%ld)", seqform.seqmin, seqform.seqmax));
  }
  // START WITH
  if (start_value !== null) {
    seqform.seqstart = defGetInt64(start_value);
  } else if (isInit) {
    if (seqform.seqincrement > 0n) {
      seqform.seqstart = seqform.seqmin; // ascending seq
    } else {
      seqform.seqstart = seqform.seqmax; // descending seq
    }
  }
  // crosscheck START
  if (seqform.seqstart < seqform.seqmin) {
    throw ereport(21, $c, 1542, 'init_params')(errcode(50856066), errmsg("START value (%ld) cannot be less than MINVALUE (%ld)", seqform.seqstart, seqform.seqmin));
  }
  if (seqform.seqstart > seqform.seqmax) {
    throw ereport(21, $c, 1548, 'init_params')(errcode(50856066), errmsg("START value (%ld) cannot be greater than MAXVALUE (%ld)", seqform.seqstart, seqform.seqmax));
  }
  // RESTART [WITH]
  if (restart_value !== null) {
    if (restart_value.arg !== null) {
      last_value[0] = defGetInt64(restart_value);
    } else {
      last_value[0] = seqform.seqstart;
    }
    is_called[0] = false;
    reset_state[0] = true;
  } else if (isInit) {
    last_value[0] = seqform.seqstart;
    is_called[0] = false;
  }
  // crosscheck RESTART (or current value, if changing MIN/MAX)
  if (last_value[0] < seqform.seqmin) {
    throw ereport(21, $c, 1572, 'init_params')(errcode(50856066), errmsg("RESTART value (%ld) cannot be less than MINVALUE (%ld)", last_value[0], seqform.seqmin));
  }
  if (last_value[0] > seqform.seqmax) {
    throw ereport(21, $c, 1578, 'init_params')(errcode(50856066), errmsg("RESTART value (%ld) cannot be greater than MAXVALUE (%ld)", last_value[0], seqform.seqmax));
  }
  // CACHE
  if (cache_value !== null) {
    seqform.seqcache = defGetInt64(cache_value);
    if (seqform.seqcache <= 0n) {
      throw ereport(21, $c, 1589, 'init_params')(errcode(50856066), errmsg("CACHE (%ld) must be greater than zero", seqform.seqcache));
    }
    reset_state[0] = true;
  } else if (isInit) {
    seqform.seqcache = 1n;
  }
}

/**
 * Process an OWNED BY option for CREATE/ALTER SEQUENCE
 *
 * Ownership permissions on the sequence are already checked,
 * but if we are establishing a new owned-by dependency, we must
 * enforce that the referenced table has the same owner and namespace
 * as the sequence.
 */
export function process_owned_by(seqrel: RelationData, owned_by: List, for_identity: boolean): void {
  let deptype: DependencyType = 0;
  let nnames: number = 0;
  let tablerel: RelationData = null;
  let attnum: AttrNumber = 0;
  deptype = (for_identity ? DEPENDENCY_INTERNAL : DEPENDENCY_AUTO) >>> 0;
  nnames = list_length(owned_by);
  if (nnames === 1) {
    // Must be OWNED BY NONE
    if (strcmp(list_nth_cell(owned_by, 0).ptr_value.sval, $("none")) !== 0) {
      throw ereport(21, $c, 1625, 'process_owned_by')(errcode(16801924), errmsg("invalid OWNED BY option"), errhint("Specify OWNED BY table.column or OWNED BY NONE."));
    }
    tablerel = null;
    attnum = 0;
  } else {
    let relname: List = null;
    let attrname: Ptr = null;
    let rel: RangeVar = null;
    // Separate relname and attr name
    relname = list_copy_head(owned_by, nnames - 1);
    attrname = list_last_cell(owned_by).ptr_value.sval;
    // Open and lock rel to ensure it won't go away meanwhile
    rel = makeRangeVarFromNameList(relname);
    tablerel = relation_openrv(rel, AccessShareLock);
    // Must be a regular or foreign table
    if (!(tablerel.rd_rel.relkind === RELKIND_RELATION || tablerel.rd_rel.relkind === RELKIND_FOREIGN_TABLE || tablerel.rd_rel.relkind === RELKIND_VIEW || tablerel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE)) {
      throw ereport(21, $c, 1651, 'process_owned_by')(errcode(151027844), errmsg("sequence cannot be owned by relation \"%s\"", tablerel.rd_rel.relname.data), errdetail_relkind_not_supported(tablerel.rd_rel.relkind));
    }
    // We insist on same owner and schema
    if (seqrel.rd_rel.relowner !== tablerel.rd_rel.relowner) {
      throw ereport(21, $c, 1659, 'process_owned_by')(errcode(325), errmsg("sequence must have same owner as table it is linked to"));
    }
    if (seqrel.rd_rel.relnamespace !== tablerel.rd_rel.relnamespace) {
      throw ereport(21, $c, 1663, 'process_owned_by')(errcode(325), errmsg("sequence must be in same schema as table it is linked to"));
    }
    // Now, fetch the attribute number from the system cache
    attnum = get_attnum(tablerel.rd_id, attrname);
    if (attnum === InvalidAttrNumber) {
      throw ereport(21, $c, 1670, 'process_owned_by')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", attrname, tablerel.rd_rel.relname.data));
    }
  }
  // Catch user explicitly running OWNED BY on identity sequence.
  if (deptype === DEPENDENCY_AUTO) {
    const tableId = [0];
    const colId = [0];
    if (sequenceIsOwned(seqrel.rd_id, DEPENDENCY_INTERNAL, tableId, colId)) {
      throw ereport(21, $c, 1685, 'process_owned_by')(errcode(1088), errmsg("cannot change ownership of identity sequence"), errdetail("Sequence \"%s\" is linked to table \"%s\".", seqrel.rd_rel.relname.data, get_rel_name(tableId[0])));
    }
  }
  // OK, we are ready to update pg_depend.  First remove any existing
  // dependencies for the sequence, then optionally add a new one.
  deleteDependencyRecordsForClass(RelationRelationId, seqrel.rd_id, RelationRelationId, toInt8(deptype));
  if (tablerel) {
    const refobject = new ObjectAddress();
    refobject.classId = RelationRelationId;
    refobject.objectId = tablerel.rd_id;
    refobject.objectSubId = attnum;
    const depobject = new ObjectAddress();
    depobject.classId = RelationRelationId;
    depobject.objectId = seqrel.rd_id;
    depobject.objectSubId = 0;
    recordDependencyOn(depobject, refobject, deptype);
  }
  // Done, but hold lock until commit
  if (tablerel) {
    relation_close(tablerel, NoLock);
  }
}

/** Return sequence parameters in a list of the form created by the parser. */
export function sequence_options(relid: Oid): List {
  let pgstuple: HeapTupleData = null;
  let pgsform: FormData_pg_sequence = null;
  let options: List = null;
  pgstuple = SearchSysCache1(SEQRELID, ObjectIdGetDatum(relid));
  if (pgstuple === null) {
    throw elog(21, $c, 1732, 'sequence_options')("cache lookup failed for sequence %u", relid);
  }
  pgsform = FormData_pg_sequence.of(GETSTRUCT(pgstuple));
  // Use makeFloat() for 64-bit integers, like gram.y does.
  options = lappend(options, makeDefElem($("cache"), makeFloat(psprintf("%ld", pgsform.seqcache)) as any as Node, -1));
  options = lappend(options, makeDefElem($("cycle"), makeBoolean(pgsform.seqcycle) as any as Node, -1));
  options = lappend(options, makeDefElem($("increment"), makeFloat(psprintf("%ld", pgsform.seqincrement)) as any as Node, -1));
  options = lappend(options, makeDefElem($("maxvalue"), makeFloat(psprintf("%ld", pgsform.seqmax)) as any as Node, -1));
  options = lappend(options, makeDefElem($("minvalue"), makeFloat(psprintf("%ld", pgsform.seqmin)) as any as Node, -1));
  options = lappend(options, makeDefElem($("start"), makeFloat(psprintf("%ld", pgsform.seqstart)) as any as Node, -1));
  ReleaseSysCache(pgstuple);
  return options;
}

/** Return sequence parameters (formerly for use by information schema) */
export function pg_sequence_parameters(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const tupdesc = [null] as Arr<TupleDescData>;
  let pgstuple: HeapTupleData = null;
  let pgsform: FormData_pg_sequence = null;
  if (pg_class_aclcheck(relid, GetUserId(), 262n) !== ACLCHECK_OK) {
    throw ereport(21, $c, 1768, 'pg_sequence_parameters')(errcode(16797828), errmsg("permission denied for sequence %s", get_rel_name(relid)));
  }
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 1774, 'pg_sequence_parameters')("return type must be a row type");
  }
  const isnull = newArray(7, false);
  fillAs(isnull, "bool", 0, 7);
  pgstuple = SearchSysCache1(SEQRELID, ObjectIdGetDatum(relid));
  if (pgstuple === null) {
    throw elog(21, $c, 1780, 'pg_sequence_parameters')("cache lookup failed for sequence %u", relid);
  }
  pgsform = FormData_pg_sequence.of(GETSTRUCT(pgstuple));
  const values = newArray<Datum>(7, 0);
  values[0] = Int64GetDatum(pgsform.seqstart);
  values[1] = Int64GetDatum(pgsform.seqmin);
  values[2] = Int64GetDatum(pgsform.seqmax);
  values[3] = Int64GetDatum(pgsform.seqincrement);
  values[4] = BoolGetDatum(pgsform.seqcycle);
  values[5] = Int64GetDatum(pgsform.seqcache);
  values[6] = ObjectIdGetDatum(pgsform.seqtypid);
  ReleaseSysCache(pgstuple);
  return HeapTupleGetDatum(heap_form_tuple(tupdesc[0], values, isnull));
}

/**
 * Return the sequence tuple along with its page LSN.
 *
 * This is primarily used by pg_dump to efficiently collect sequence data
 * without querying each sequence individually, and is also leveraged by
 * logical replication while synchronizing sequences.
 */
export function pg_get_sequence_data(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  let seqrel: RelationData = null;
  let resultTupleDesc: TupleDescData = null;
  let resultHeapTuple: HeapTupleData = null;
  let result: Datum = 0;
  resultTupleDesc = CreateTemplateTupleDesc(PG_GET_SEQUENCE_DATA_COLS);
  TupleDescInitEntry(resultTupleDesc, 1, $("last_value"), INT8OID, -1, 0);
  TupleDescInitEntry(resultTupleDesc, 2, $("is_called"), BOOLOID, -1, 0);
  TupleDescInitEntry(resultTupleDesc, 3, $("page_lsn"), LSNOID, -1, 0);
  TupleDescFinalize(resultTupleDesc);
  resultTupleDesc = BlessTupleDesc(resultTupleDesc);
  seqrel = try_relation_open(relid, AccessShareLock);
  const isnull = padArray(newArray(3, false), [false]);
  const values = padArray(newArray<Datum>(3, 0), [0]);
  // Return all NULLs for missing sequences, sequences for which we lack
  // privileges, other sessions' temporary sequences, and unlogged sequences
  // on standbys.
  if (seqrel !== null && seqrel.rd_rel.relkind === RELKIND_SEQUENCE && pg_class_aclcheck(relid, GetUserId(), 2n) === ACLCHECK_OK && !(seqrel.rd_rel.relpersistence === 116 /* 't' */ && !seqrel.rd_islocaltemp) && (seqrel.rd_rel.relpersistence === 112 /* 'p' */ || !RecoveryInProgress())) {
    const buf = [0];
    let seq: FormData_pg_sequence_data = null;
    let page: Ptr = null;
    const seqtuple = new HeapTupleData();
    seq = read_seq_tuple(seqrel, buf, seqtuple);
    page = BufferGetPage(buf[0]);
    values[0] = Int64GetDatum(seq.last_value);
    values[1] = BoolGetDatum(seq.is_called);
    values[2] = LSNGetDatum(PageGetLSN(page));
    UnlockReleaseBuffer(buf[0]);
  } else {
    fillAs(isnull, "bool", 1, 3);
  }
  if (seqrel) {
    relation_close(seqrel, AccessShareLock);
  }
  resultHeapTuple = heap_form_tuple(resultTupleDesc, values, isnull);
  result = HeapTupleGetDatum(resultHeapTuple);
  return result;
}

/**
 * Return the last value from the sequence
 *
 * Note: This has a completely different meaning than lastval().
 */
export function pg_sequence_last_value(fcinfo: FunctionCallInfoBaseData): Datum {
  const relid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const elm = [null] as Arr<SeqTableData>;
  const seqrel = [null] as Arr<RelationData>;
  let is_called: boolean = false;
  let result: bigint = 0n;
  // open and lock sequence
  init_sequence(relid, elm, seqrel);
  // We return NULL for other sessions' temporary sequences.  The
  // pg_sequences system view already filters those out, but this offers a
  // defense against ERRORs in case someone invokes this function directly.
  //
  // Also, for the benefit of the pg_sequences view, we return NULL for
  // unlogged sequences on standbys and for sequences for which the current
  // user lacks privileges instead of throwing an error.
  if (pg_class_aclcheck(relid, GetUserId(), 258n) === ACLCHECK_OK && !(seqrel[0].rd_rel.relpersistence === 116 /* 't' */ && !seqrel[0].rd_islocaltemp) && (seqrel[0].rd_rel.relpersistence === 112 /* 'p' */ || !RecoveryInProgress())) {
    const buf = [0];
    let seq: FormData_pg_sequence_data = null;
    const seqtuple = new HeapTupleData();
    seq = read_seq_tuple(seqrel[0], buf, seqtuple);
    is_called = seq.is_called;
    result = seq.last_value;
    UnlockReleaseBuffer(buf[0]);
  }
  sequence_close(seqrel[0], NoLock);
  if (is_called) {
    return Int64GetDatum(result);
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

/** Flush cached sequence information. */
export function ResetSequenceCaches(): void {
  if (seqhashtab) {
    hash_destroy(seqhashtab);
    seqhashtab = null;
  }
  last_used_seq = null;
}
