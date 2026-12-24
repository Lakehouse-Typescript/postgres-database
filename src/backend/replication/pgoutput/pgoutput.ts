// pgoutput.c
//   Logical Replication output plugin
//
// Copyright (c) 2012-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//     src/backend/replication/pgoutput/pgoutput.c
import { build_attrmap_by_name_if_req, free_attrmap } from '../../access/common/attmap.ts';
import { execute_attr_map_slot } from '../../access/common/tupconvert.ts';
import { CreateTupleDescCopyConstr, FreeTupleDesc } from '../../access/common/tupdesc.ts';
import { GetCurrentCommandId } from '../../access/transam/xact.ts';
import { get_partition_ancestors } from '../../catalog/partition.ts';
import { GetPublicationByName, GetRelationExcludedPublications, GetRelationIncludedPublications, GetSchemaPublications, GetTopMostAncestorInPublication, check_and_fetch_column_list, is_publishable_relation, pub_form_cols_map } from '../../catalog/pg_publication.ts';
import { defGetBoolean, defGetString } from '../../commands/define.ts';
import { defGetStreamingMode } from '../../commands/subscriptioncmds.ts';
import { ExecPrepareExpr } from '../../executor/execExpr.ts';
import { ExecDropSingleTupleTableSlot, ExecStoreHeapTuple, ExecStoreVirtualTuple, MakeSingleTupleTableSlot, MakeTupleTableSlot, TTSOpsHeapTuple, TTSOpsVirtual } from '../../executor/execTuples.ts';
import { CreateExecutorState, ExecInitRangeTable, MakePerTupleExprContext } from '../../executor/execUtils.ts';
import { bms_equal, bms_free, bms_make_singleton } from '../../nodes/bitmapset.ts';
import { lappend, lappend_xid, list_delete_nth_cell, list_free, list_free_deep, list_make1_impl, list_member_oid, list_member_xid } from '../../nodes/list.ts';
import { make_orclause } from '../../nodes/makefuncs.ts';
import { stringToNode } from '../../nodes/read.ts';
import { addRTEPermissionInfo } from '../../parser/parse_relation.ts';
import { OutputPluginPrepareWrite, OutputPluginUpdateProgress, OutputPluginWrite } from '../logical/logical.ts';
import { replorigin_by_oid } from '../logical/origin.ts';
import { logicalrep_should_publish_column, logicalrep_write_begin, logicalrep_write_begin_prepare, logicalrep_write_commit, logicalrep_write_commit_prepared, logicalrep_write_delete, logicalrep_write_insert, logicalrep_write_message, logicalrep_write_origin, logicalrep_write_prepare, logicalrep_write_rel, logicalrep_write_rollback_prepared, logicalrep_write_stream_abort, logicalrep_write_stream_commit, logicalrep_write_stream_prepare, logicalrep_write_stream_start, logicalrep_write_stream_stop, logicalrep_write_truncate, logicalrep_write_typ, logicalrep_write_update } from '../logical/proto.ts';
import { expand_generated_columns_in_expr } from '../../rewrite/rewriteHandler.ts';
import { SplitIdentifierString, text_to_cstring } from '../../utils/adt/varlena.ts';
import { CacheRegisterRelSyncCallback, CacheRegisterRelcacheCallback, CacheRegisterSyscacheCallback } from '../../utils/cache/inval.ts';
import { get_namespace_name, get_rel_namespace, get_rel_relispartition, get_rel_relkind } from '../../utils/cache/lsyscache.ts';
import { RelationClose, RelationIdGetRelation } from '../../utils/cache/relcache.ts';
import { ReleaseSysCache, SearchSysCache2, SearchSysCacheExists, SysCacheGetAttr } from '../../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../../utils/error/elog.ts';
import { CacheMemoryContext, MemoryContextDelete, MemoryContextRegisterResetCallback, MemoryContextReset, MemoryContextSetIdentifier, MemoryContextStrdup, pstrdup } from '../../utils/mmgr/mcxt.ts';
import { FirstGenbkiObjectId, InvalidTransactionId } from '../../../include/access/transam.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { PG_UINT32_MAX } from '../../../include/c.ts';
import { RELKIND_PARTITIONED_TABLE } from '../../../include/catalog/pg_class_d.ts';
import { PublicationActions } from '../../../include/catalog/pg_publication.ts';
import { PUBLISH_GENCOLS_NONE } from '../../../include/catalog/pg_publication_d.ts';
import { Anum_pg_publication_rel_prqual } from '../../../include/catalog/pg_publication_rel_d.ts';
import { LOGICALREP_STREAM_OFF, LOGICALREP_STREAM_ON, LOGICALREP_STREAM_PARALLEL } from '../../../include/catalog/pg_subscription_d.ts';
import { NAMESPACEOID, PUBLICATIONNAMESPACEMAP, PUBLICATIONOID, PUBLICATIONRELMAP } from '../../../include/catalog/syscache_ids.ts';
import { ExecEvalExprSwitchContext } from '../../../include/executor/executor.inline.ts';
import { ExecClearTuple, slot_getallattrs } from '../../../include/executor/tuptable.inline.ts';
import { Pg_magic_struct } from '../../../include/fmgr.ts';
import { T_List, T_RangeTblEntry } from '../../../include/nodes/nodes.ts';
import { RTE_RELATION, RangeTblEntry } from '../../../include/nodes/parsenodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_last_cell, list_length, list_make_ptr_cell } from '../../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { LOGICALREP_PROTO_MAX_VERSION_NUM, LOGICALREP_PROTO_MIN_VERSION_NUM, LOGICALREP_PROTO_STREAM_PARALLEL_VERSION_NUM, LOGICALREP_PROTO_STREAM_VERSION_NUM, LOGICALREP_PROTO_TWOPHASE_VERSION_NUM } from '../../../include/replication/logicalproto.ts';
import { InvalidReplOriginId } from '../../../include/replication/origin.ts';
import { OUTPUT_PLUGIN_BINARY_OUTPUT } from '../../../include/replication/output_plugin.ts';
import { PGOutputData } from '../../../include/replication/pgoutput.ts';
import { REORDER_BUFFER_CHANGE_DELETE, REORDER_BUFFER_CHANGE_INSERT, REORDER_BUFFER_CHANGE_UPDATE } from '../../../include/replication/reorderbuffer.ts';
import { AccessShareLock } from '../../../include/storage/lockdefs.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_SEQ_STATUS } from '../../../include/utils/hsearch.ts';
import { MemoryContextCallback } from '../../../include/utils/palloc.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { pg_strcasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, charArray, copyAs, elemAt, fillAs, intPtr, makeNode, newArray, numbers, samePtr, scalarBox, setArr, struct, typed, zeroArr } from '../../../runtime/c.ts';
import { DatumGetBool, DatumGetPointer, ObjectIdGetDatum, VARATT_IS_EXTERNAL_ONDISK } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { hash_create, hash_destroy, hash_search, hash_seq_init, hash_seq_search } from '../../../runtime/hash.ts';
import { errno, set_errno, strcmp, strtoul } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import type { AttrMap } from '../../../include/access/attmap.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { CompactAttribute, TupleDescData } from '../../../include/access/tupdesc.ts';
import type { ReplOriginId, XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { Publication } from '../../../include/catalog/pg_publication.ts';
import type { PublishGencolsType } from '../../../include/catalog/pg_publication_d.ts';
import type { SysCacheIdentifier } from '../../../include/catalog/syscache_ids.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { TupleTableSlot } from '../../../include/executor/tuptable.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { EState, ExprContext, ExprState } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { DefElem } from '../../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Expr } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { LogicalDecodingContext } from '../../../include/replication/logical.ts';
import type { OutputPluginCallbacks, OutputPluginOptions } from '../../../include/replication/output_plugin.ts';
import type { ReorderBufferChange, ReorderBufferChangeType, ReorderBufferTXN } from '../../../include/replication/reorderbuffer.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const NUM_ROWFILTER_PUBACTIONS = 3;

/**
 * Only 3 publication actions are used for row filtering ("insert", "update",
 * "delete"). See RelationSyncEntry.exprstate[].
 */

export type RowFilterPubAction = number;
export const PUBACTION_INSERT: number = 0;
export const PUBACTION_UPDATE: number = 1;
export const PUBACTION_DELETE: number = 2;

/**
 * Entry in the map used to remember which relation schemas we sent.
 *
 * The schema_sent flag determines if the current schema record for the
 * relation (and for its ancestor if publish_as_relid is set) was already
 * sent to the subscriber (in which case we don't need to send it again).
 *
 * The schema cache on downstream is however updated only at commit time,
 * and with streamed transactions the commit order may be different from
 * the order the transactions are sent in. Also, the (sub) transactions
 * might get aborted so we need to send the schema for each (sub) transaction
 * so that we don't lose the schema information on abort. For handling this,
 * we maintain the list of xids (streamed_txns) for those we have already sent
 * the schema.
 *
 * For partitions, 'pubactions' considers not only the table's own
 * publications, but also those of all of its ancestors.
 */
export class RelationSyncEntry extends Struct {
  /** relation oid */
  relid: Oid = 0;
  /** overall validity flag for entry */
  replicate_valid: boolean = false;
  schema_sent: boolean = false;
  include_gencols_type: PublishGencolsType = 0;
  streamed_txns: List = null;
  pubactions: PublicationActions = new PublicationActions();
  exprstate: Arr<ExprState> = newArray(3, null);
  /** executor state used for row filter */
  estate: EState = null;
  /** slot for storing new tuple */
  new_slot: TupleTableSlot = null;
  /** slot for storing old tuple */
  old_slot: TupleTableSlot = null;
  publish_as_relid: Oid = 0;
  attrmap: AttrMap = null;
  columns: Bitmapset = null;
  entry_cxt: MemoryContextData = null;
  $copy(s: any): void { this.relid = s.relid; this.replicate_valid = s.replicate_valid; this.schema_sent = s.schema_sent; this.include_gencols_type = s.include_gencols_type; this.streamed_txns = s.streamed_txns; this.pubactions.$set(s.pubactions); setArr(this.exprstate, s.exprstate, 3); this.estate = s.estate; this.new_slot = s.new_slot; this.old_slot = s.old_slot; this.publish_as_relid = s.publish_as_relid; this.attrmap = s.attrmap; this.columns = s.columns; this.entry_cxt = s.entry_cxt; }
  $clear(): void { this.relid = 0; this.replicate_valid = false; this.schema_sent = false; this.include_gencols_type = 0; this.streamed_txns = null; this.pubactions.$zero(); zeroArr(this.exprstate, "ptr", 3, null); this.estate = null; this.new_slot = null; this.old_slot = null; this.publish_as_relid = 0; this.attrmap = null; this.columns = null; this.entry_cxt = null; }
  static at(p: RelationSyncEntry, i: number): RelationSyncEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["relid", 0, "u32", 0], ["replicate_valid", 4, "bool", 0], ["schema_sent", 5, "bool", 0], ["include_gencols_type", 8, "e32", 0], ["streamed_txns", 16, "ptr", 0], ["pubactions", 24, "obj", 0, () => PublicationActions], ["exprstate", 32, "ptr[]", 3], ["estate", 56, "ptr", 0], ["new_slot", 64, "ptr", 0], ["old_slot", 72, "ptr", 0], ["publish_as_relid", 80, "u32", 0], ["attrmap", 88, "ptr", 0], ["columns", 96, "ptr", 0], ["entry_cxt", 104, "ptr", 0]];
}

/**
 * Maintain a per-transaction level variable to track whether the transaction
 * has sent BEGIN. BEGIN is only sent when the first change in a transaction
 * is processed. This makes it possible to skip sending a pair of BEGIN/COMMIT
 * messages for empty transactions which saves network bandwidth.
 *
 * This optimization is not used for prepared transactions because if the
 * WALSender restarts after prepare of a transaction and before commit prepared
 * of the same transaction then we won't be able to figure out if we have
 * skipped sending BEGIN/PREPARE of a transaction as it was empty. This is
 * because we would have lost the in-memory txndata information that was
 * present prior to the restart. This will result in sending a spurious
 * COMMIT PREPARED without a corresponding prepared transaction at the
 * downstream which would lead to an error when it tries to process it.
 *
 * XXX We could achieve this optimization by changing protocol to send
 * additional information so that downstream can detect that the corresponding
 * prepare has not been sent. However, adding such a check for every
 * transaction in the downstream could be costly so we might want to do it
 * optionally.
 *
 * We also don't have this optimization for streamed transactions because
 * they can contain prepared transactions.
 */
export class PGOutputTxnData extends Struct {
  /** flag indicating whether BEGIN has been sent */
  sent_begin_txn: boolean = false;
  $copy(s: any): void { this.sent_begin_txn = s.sent_begin_txn; }
  $clear(): void { this.sent_begin_txn = false; }
  static at(p: PGOutputTxnData, i: number): PGOutputTxnData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1;
  static $layout: Layout = [["sent_begin_txn", 0, "bool", 0]];
}

/** For error reports. */
const $c = 'pgoutput.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("pgoutput"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

export let publications_valid: boolean = false;
export function set_publications_valid(v: boolean): boolean { return (publications_valid = v); }

// Only 3 publication actions are used for row filtering ("insert", "update",
// "delete"). See RelationSyncEntry.exprstate[].
// Entry in the map used to remember which relation schemas we sent.
//
// The schema_sent flag determines if the current schema record for the
// relation (and for its ancestor if publish_as_relid is set) was already
// sent to the subscriber (in which case we don't need to send it again).
//
// The schema cache on downstream is however updated only at commit time,
// and with streamed transactions the commit order may be different from
// the order the transactions are sent in. Also, the (sub) transactions
// might get aborted so we need to send the schema for each (sub) transaction
// so that we don't lose the schema information on abort. For handling this,
// we maintain the list of xids (streamed_txns) for those we have already sent
// the schema.
//
// For partitions, 'pubactions' considers not only the table's own
// publications, but also those of all of its ancestors.
// relation oid
// overall validity flag for entry
// This will be PUBLISH_GENCOLS_STORED if the relation contains generated
// columns and the 'publish_generated_columns' parameter is set to
// PUBLISH_GENCOLS_STORED. Otherwise, it will be PUBLISH_GENCOLS_NONE,
// indicating that no generated columns should be published, unless
// explicitly specified in the column list.
// streamed toplevel transactions with this
// schema
// are we publishing this rel?
// ExprState array for row filter. Different publication actions don't
// allow multiple expressions to always be combined into one, because
// updates or deletes restrict the column in expression to be part of the
// replica identity index whereas inserts do not have this restriction, so
// there is one ExprState per publication action.
// executor state used for row filter
// slot for storing new tuple
// slot for storing old tuple
// OID of the relation to publish changes as.  For a partition, this may
// be set to one of its ancestors whose schema will be used when
// replicating changes, if publish_via_partition_root is set for the
// publication.
// Map used when replicating using an ancestor's schema to convert tuples
// from partition's type to the ancestor's; NULL if publish_as_relid is
// same as 'relid' or if unnecessary due to partition and the ancestor
// having identical TupleDesc.
// Columns included in the publication, or NULL if all columns are
// included implicitly.  Note that the attnums in this bitmap are not
// shifted by FirstLowInvalidHeapAttributeNumber.
// Private context to store additional data for this entry - state for the
// row filter expressions, column list, etc.
// Maintain a per-transaction level variable to track whether the transaction
// has sent BEGIN. BEGIN is only sent when the first change in a transaction
// is processed. This makes it possible to skip sending a pair of BEGIN/COMMIT
// messages for empty transactions which saves network bandwidth.
//
// This optimization is not used for prepared transactions because if the
// WALSender restarts after prepare of a transaction and before commit prepared
// of the same transaction then we won't be able to figure out if we have
// skipped sending BEGIN/PREPARE of a transaction as it was empty. This is
// because we would have lost the in-memory txndata information that was
// present prior to the restart. This will result in sending a spurious
// COMMIT PREPARED without a corresponding prepared transaction at the
// downstream which would lead to an error when it tries to process it.
//
// XXX We could achieve this optimization by changing protocol to send
// additional information so that downstream can detect that the corresponding
// prepare has not been sent. However, adding such a check for every
// transaction in the downstream could be costly so we might want to do it
// optionally.
//
// We also don't have this optimization for streamed transactions because
// they can contain prepared transactions.
// flag indicating whether BEGIN has been sent
// Map used to remember which relation schemas we sent.
export let RelationSyncCache: HTAB = null;
export function set_RelationSyncCache(v: HTAB): HTAB { return (RelationSyncCache = v); }

// row filter routines

// column list routines

/** Specify output plugin callbacks */
export function _PG_output_plugin_init(cb: OutputPluginCallbacks): void {
  cb.startup_cb = pgoutput_startup;
  cb.begin_cb = pgoutput_begin_txn;
  cb.change_cb = pgoutput_change;
  cb.truncate_cb = pgoutput_truncate;
  cb.message_cb = pgoutput_message;
  cb.commit_cb = pgoutput_commit_txn;
  cb.begin_prepare_cb = pgoutput_begin_prepare_txn;
  cb.prepare_cb = pgoutput_prepare_txn;
  cb.commit_prepared_cb = pgoutput_commit_prepared_txn;
  cb.rollback_prepared_cb = pgoutput_rollback_prepared_txn;
  cb.filter_by_origin_cb = pgoutput_origin_filter;
  cb.shutdown_cb = pgoutput_shutdown;
  // transaction streaming
  cb.stream_start_cb = pgoutput_stream_start;
  cb.stream_stop_cb = pgoutput_stream_stop;
  cb.stream_abort_cb = pgoutput_stream_abort;
  cb.stream_commit_cb = pgoutput_stream_commit;
  cb.stream_change_cb = pgoutput_change;
  cb.stream_message_cb = pgoutput_message;
  cb.stream_truncate_cb = pgoutput_truncate;
  // transaction streaming - two-phase commit
  cb.stream_prepare_cb = pgoutput_stream_prepare_txn;
}

export function parse_output_parameters(options: List, data: PGOutputData): void {
  let lc: ListCell = null;
  let protocol_version_given: boolean = false;
  let publication_names_given: boolean = false;
  let binary_option_given: boolean = false;
  let messages_option_given: boolean = false;
  let streaming_given: boolean = false;
  let two_phase_option_given: boolean = false;
  let origin_option_given: boolean = false;
  // Initialize optional parameters to defaults
  data.binary = false;
  data.streaming = LOGICALREP_STREAM_OFF;
  data.messages = false;
  data.two_phase = false;
  data.publish_no_origin = false;
  for (let lc__state = { l: options, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const defel: DefElem = lc.ptr_value;
    // Check each param, whether or not we recognize it
    if (strcmp(defel.defname, $("proto_version")) === 0) {
      let parsed: number = 0;
      const endptr = [null] as Arr<Ptr>;
      const val: Ptr = defGetString(defel);
      if (protocol_version_given) {
        throw ereport(21, $c, 322, 'parse_output_parameters')(errcode(16801924), errmsg("conflicting or redundant options"));
      }
      protocol_version_given = true;
      set_errno(0);
      parsed = strtoul(val, endptr, 10);
      if (samePtr(endptr[0], val) || errno !== 0 || endptr[0].$i8(0) !== 0 /* \x0 */) {
        throw ereport(21, $c, 330, 'parse_output_parameters')(errcode(50856066), errmsg("invalid proto_version"));
      }
      if (parsed > PG_UINT32_MAX) {
        throw ereport(21, $c, 335, 'parse_output_parameters')(errcode(50856066), errmsg("proto_version \"%s\" out of range", val));
      }
      data.protocol_version = parsed >>> 0;
    } else if (strcmp(defel.defname, $("publication_names")) === 0) {
      if (publication_names_given) {
        throw ereport(21, $c, 344, 'parse_output_parameters')(errcode(16801924), errmsg("conflicting or redundant options"));
      }
      publication_names_given = true;
      // Pass a copy of the DefElem->arg since SplitIdentifierString
      // modifies its input.
      if (!SplitIdentifierString(pstrdup(defGetString(defel)), 44 /* ',' */, data.publication_names$)) {
        throw ereport(21, $c, 355, 'parse_output_parameters')(errcode(33579140), errmsg("invalid publication_names syntax"));
      }
    } else if (strcmp(defel.defname, $("binary")) === 0) {
      if (binary_option_given) {
        throw ereport(21, $c, 362, 'parse_output_parameters')(errcode(16801924), errmsg("conflicting or redundant options"));
      }
      binary_option_given = true;
      data.binary = defGetBoolean(defel);
    } else if (strcmp(defel.defname, $("messages")) === 0) {
      if (messages_option_given) {
        throw ereport(21, $c, 372, 'parse_output_parameters')(errcode(16801924), errmsg("conflicting or redundant options"));
      }
      messages_option_given = true;
      data.messages = defGetBoolean(defel);
    } else if (strcmp(defel.defname, $("streaming")) === 0) {
      if (streaming_given) {
        throw ereport(21, $c, 382, 'parse_output_parameters')(errcode(16801924), errmsg("conflicting or redundant options"));
      }
      streaming_given = true;
      data.streaming = defGetStreamingMode(defel);
    } else if (strcmp(defel.defname, $("two_phase")) === 0) {
      if (two_phase_option_given) {
        throw ereport(21, $c, 392, 'parse_output_parameters')(errcode(16801924), errmsg("conflicting or redundant options"));
      }
      two_phase_option_given = true;
      data.two_phase = defGetBoolean(defel);
    } else if (strcmp(defel.defname, $("origin")) === 0) {
      let origin: Ptr = null;
      if (origin_option_given) {
        throw ereport(21, $c, 404, 'parse_output_parameters')(errcode(16801924), errmsg("conflicting or redundant options"));
      }
      origin_option_given = true;
      origin = defGetString(defel);
      if (pg_strcasecmp(origin, $("none")) === 0) {
        data.publish_no_origin = true;
      } else if (pg_strcasecmp(origin, $("any")) === 0) {
        data.publish_no_origin = false;
      } else {
        throw ereport(21, $c, 415, 'parse_output_parameters')(errcode(50856066), errmsg("unrecognized origin value: \"%s\"", origin));
      }
    } else {
      throw elog(21, $c, 420, 'parse_output_parameters')("unrecognized pgoutput option: %s", defel.defname);
    }
  }
  // Check required options
  if (!protocol_version_given) {
    throw ereport(21, $c, 425, 'parse_output_parameters')(errcode(50856066), errmsg("option \"%s\" missing", "proto_version"));
  }
  if (!publication_names_given) {
    throw ereport(21, $c, 429, 'parse_output_parameters')(errcode(50856066), errmsg("option \"%s\" missing", "publication_names"));
  }
}

/** Memory context reset callback of PGOutputData->context. */
export function pgoutput_memory_context_reset(arg: any): void {
  if (RelationSyncCache) {
    hash_destroy(RelationSyncCache);
    RelationSyncCache = null;
  }
}

/** Initialize this plugin */
let pgoutput_startup$publication_callback_registered: boolean = false;

export function pgoutput_startup(ctx: LogicalDecodingContext, opt: OutputPluginOptions, is_init: boolean): void {
  const data: PGOutputData = new PGOutputData();
  let mcallback: MemoryContextCallback = null;
  // Create our memory context for private allocations.
  data.context = AllocSetContextCreateInternal(ctx.context, $("logical replication output context"), 0, 8192, 8388608);
  data.cachectx = AllocSetContextCreateInternal(ctx.context, $("logical replication cache context"), 0, 8192, 8388608);
  data.pubctx = AllocSetContextCreateInternal(ctx.context, $("logical replication publication list context"), 0, 1024, 8192);
  // Ensure to cleanup RelationSyncCache even when logical decoding invoked
  // via SQL interface ends up with an error.
  mcallback = new MemoryContextCallback();
  mcallback.func = pgoutput_memory_context_reset;
  MemoryContextRegisterResetCallback(ctx.context, mcallback);
  ctx.output_plugin_private = data;
  // This plugin uses binary protocol.
  opt.output_type = OUTPUT_PLUGIN_BINARY_OUTPUT;
  // This is replication start and not slot initialization.
  //
  // Parse and validate options passed by the client.
  if (!is_init) {
    // Parse the params and ERROR if we see any we don't recognize
    parse_output_parameters(ctx.output_plugin_options, data);
    // Check if we support requested protocol
    if (data.protocol_version > LOGICALREP_PROTO_MAX_VERSION_NUM) {
      throw ereport(21, $c, 496, 'pgoutput_startup')(errcode(1088), errmsg("client sent proto_version=%d but server only supports protocol %d or lower", data.protocol_version, 4));
    }
    if (data.protocol_version < LOGICALREP_PROTO_MIN_VERSION_NUM) {
      throw ereport(21, $c, 502, 'pgoutput_startup')(errcode(1088), errmsg("client sent proto_version=%d but server only supports protocol %d or higher", data.protocol_version, 1));
    }
    // Decide whether to enable streaming. It is disabled by default, in
    // which case we just update the flag in decoding context. Otherwise
    // we only allow it with sufficient version of the protocol, and when
    // the output plugin supports it.
    if (data.streaming === LOGICALREP_STREAM_OFF) {
      ctx.streaming = false;
    } else if (data.streaming === LOGICALREP_STREAM_ON && data.protocol_version < LOGICALREP_PROTO_STREAM_VERSION_NUM) {
      throw ereport(21, $c, 517, 'pgoutput_startup')(errcode(50856066), errmsg("requested proto_version=%d does not support streaming, need %d or higher", data.protocol_version, 2));
    } else if (data.streaming === LOGICALREP_STREAM_PARALLEL && data.protocol_version < LOGICALREP_PROTO_STREAM_PARALLEL_VERSION_NUM) {
      throw ereport(21, $c, 523, 'pgoutput_startup')(errcode(50856066), errmsg("requested proto_version=%d does not support parallel streaming, need %d or higher", data.protocol_version, 4));
    } else if (!ctx.streaming) {
      throw ereport(21, $c, 528, 'pgoutput_startup')(errcode(50856066), errmsg("streaming requested, but not supported by output plugin"));
    }
    // Here, we just check whether the two-phase option is passed by
    // plugin and decide whether to enable it at later point of time. It
    // remains enabled if the previous start-up has done so. But we only
    // allow the option to be passed in with sufficient version of the
    // protocol, and when the output plugin supports it.
    if (!data.two_phase) {
      ctx.twophase_opt_given = false;
    } else if (data.protocol_version < LOGICALREP_PROTO_TWOPHASE_VERSION_NUM) {
      throw ereport(21, $c, 542, 'pgoutput_startup')(errcode(50856066), errmsg("requested proto_version=%d does not support two-phase commit, need %d or higher", data.protocol_version, 3));
    } else if (!ctx.twophase) {
      throw ereport(21, $c, 547, 'pgoutput_startup')(errcode(50856066), errmsg("two-phase commit requested, but not supported by output plugin"));
    } else {
      ctx.twophase_opt_given = true;
    }
    // Init publication state.
    data.publications = null;
    publications_valid = false;
    // Register callback for pg_publication if we didn't already do that
    // during some previous call in this process.
    if (!pgoutput_startup$publication_callback_registered) {
      CacheRegisterSyscacheCallback(PUBLICATIONOID, publication_invalidation_cb, 0);
      CacheRegisterRelSyncCallback(rel_sync_cache_relation_cb, 0);
      pgoutput_startup$publication_callback_registered = true;
    }
    // Initialize relation schema cache.
    init_rel_sync_cache(CacheMemoryContext);
  } else {
    // Disable the streaming and prepared transactions during the slot
    // initialization mode.
    ctx.streaming = false;
    ctx.twophase = false;
  }
}

/**
 * BEGIN callback.
 *
 * Don't send the BEGIN message here instead postpone it until the first
 * change. In logical replication, a common scenario is to replicate a set of
 * tables (instead of all tables) and transactions whose changes were on
 * the table(s) that are not published will produce empty transactions. These
 * empty transactions will send BEGIN and COMMIT messages to subscribers,
 * using bandwidth on something with little/no use for logical replication.
 */
export function pgoutput_begin_txn(ctx: LogicalDecodingContext, txn: ReorderBufferTXN): void {
  const txndata: PGOutputTxnData = new PGOutputTxnData();
  txn.output_plugin_private = txndata;
}

/**
 * Send BEGIN.
 *
 * This is called while processing the first change of the transaction.
 */
export function pgoutput_send_begin(ctx: LogicalDecodingContext, txn: ReorderBufferTXN): void {
  const send_replication_origin: boolean = txn.origin_id !== InvalidReplOriginId;
  const txndata: PGOutputTxnData = txn.output_plugin_private;
  OutputPluginPrepareWrite(ctx, !send_replication_origin);
  logicalrep_write_begin(ctx.out, txn);
  txndata.sent_begin_txn = true;
  send_repl_origin(ctx, txn.origin_id, txn.origin_lsn, send_replication_origin);
  OutputPluginWrite(ctx, true);
}

/** COMMIT callback */
export function pgoutput_commit_txn(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, commit_lsn: XLogRecPtr): void {
  const txndata: PGOutputTxnData = txn.output_plugin_private;
  let sent_begin_txn: boolean = false;
  // We don't need to send the commit message unless some relevant change
  // from this transaction has been sent to the downstream.
  sent_begin_txn = txndata.sent_begin_txn;
  OutputPluginUpdateProgress(ctx, !sent_begin_txn);
  pfree(txndata);
  txn.output_plugin_private = null;
  if (!sent_begin_txn) {
    elog(14, $c, 651, 'pgoutput_commit_txn')?.("skipped replication of an empty transaction with XID: %u", txn.xid);
    return;
  }
  OutputPluginPrepareWrite(ctx, true);
  logicalrep_write_commit(ctx.out, txn, commit_lsn);
  OutputPluginWrite(ctx, true);
}

/** BEGIN PREPARE callback */
export function pgoutput_begin_prepare_txn(ctx: LogicalDecodingContext, txn: ReorderBufferTXN): void {
  const send_replication_origin: boolean = txn.origin_id !== InvalidReplOriginId;
  OutputPluginPrepareWrite(ctx, !send_replication_origin);
  logicalrep_write_begin_prepare(ctx.out, txn);
  send_repl_origin(ctx, txn.origin_id, txn.origin_lsn, send_replication_origin);
  OutputPluginWrite(ctx, true);
}

/** PREPARE callback */
export function pgoutput_prepare_txn(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, prepare_lsn: XLogRecPtr): void {
  OutputPluginUpdateProgress(ctx, false);
  OutputPluginPrepareWrite(ctx, true);
  logicalrep_write_prepare(ctx.out, txn, prepare_lsn);
  OutputPluginWrite(ctx, true);
}

/** COMMIT PREPARED callback */
export function pgoutput_commit_prepared_txn(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, commit_lsn: XLogRecPtr): void {
  OutputPluginUpdateProgress(ctx, false);
  OutputPluginPrepareWrite(ctx, true);
  logicalrep_write_commit_prepared(ctx.out, txn, commit_lsn);
  OutputPluginWrite(ctx, true);
}

/** ROLLBACK PREPARED callback */
export function pgoutput_rollback_prepared_txn(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, prepare_end_lsn: XLogRecPtr, prepare_time: TimestampTz): void {
  OutputPluginUpdateProgress(ctx, false);
  OutputPluginPrepareWrite(ctx, true);
  logicalrep_write_rollback_prepared(ctx.out, txn, prepare_end_lsn, prepare_time);
  OutputPluginWrite(ctx, true);
}

/**
 * Write the current schema of the relation and its ancestor (if any) if not
 * done yet.
 */
export function maybe_send_schema(ctx: LogicalDecodingContext, change: ReorderBufferChange, relation: RelationData, relentry: RelationSyncEntry): void {
  const data: PGOutputData = ctx.output_plugin_private;
  let schema_sent: boolean = false;
  let xid: TransactionId = InvalidTransactionId;
  let topxid: TransactionId = InvalidTransactionId;
  // Remember XID of the (sub)transaction for the change. We don't care if
  // it's top-level transaction or not (we have already sent that XID in
  // start of the current streaming block).
  //
  // If we're not in a streaming block, just use InvalidTransactionId and
  // the write methods will not include it.
  if (data.in_streaming) {
    xid = change.txn.xid;
  }
  if (change.txn.toptxn !== null) {
    topxid = (change.txn.toptxn !== null ? change.txn.toptxn : change.txn).xid;
  } else {
    topxid = xid;
  }
  // Do we need to send the schema? We do track streamed transactions
  // separately, because those may be applied later (and the regular
  // transactions won't see their effects until then) and in an order that
  // we don't know at this point.
  //
  // XXX There is a scope of optimization here. Currently, we always send
  // the schema first time in a streaming transaction but we can probably
  // avoid that by checking 'relentry->schema_sent' flag. However, before
  // doing that we need to study its impact on the case where we have a mix
  // of streaming and non-streaming transactions.
  if (data.in_streaming) {
    schema_sent = get_schema_sent_in_streamed_txn(relentry, topxid);
  } else {
    schema_sent = relentry.schema_sent;
  }
  // Nothing to do if we already sent the schema.
  if (schema_sent) {
    return;
  }
  // Send the schema.  If the changes will be published using an ancestor's
  // schema, not the relation's own, send that ancestor's schema before
  // sending relation's own (XXX - maybe sending only the former suffices?).
  if (relentry.publish_as_relid !== relation.rd_id) {
    const ancestor: RelationData = RelationIdGetRelation(relentry.publish_as_relid);
    send_relation_and_attrs(ancestor, xid, ctx, relentry);
    RelationClose(ancestor);
  }
  send_relation_and_attrs(relation, xid, ctx, relentry);
  if (data.in_streaming) {
    set_schema_sent_in_streamed_txn(relentry, topxid);
  } else {
    relentry.schema_sent = true;
  }
}

/** Sends a relation */
export function send_relation_and_attrs(relation: RelationData, xid: TransactionId, ctx: LogicalDecodingContext, relentry: RelationSyncEntry): void {
  const desc: TupleDescData = relation.rd_att;
  const columns: Bitmapset = relentry.columns;
  const include_gencols_type: PublishGencolsType = relentry.include_gencols_type;
  let i: number = 0;
  // Write out type info if needed.  We do that only for user-created types.
  // We use FirstGenbkiObjectId as the cutoff, so that we only consider
  // objects with hand-assigned OIDs to be "built in", not for instance any
  // function or type defined in the information_schema. This is important
  // because only hand-assigned OIDs can be expected to remain stable across
  // major versions.
  for (i = 0; i < desc.natts; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(desc, i);
    if (!logicalrep_should_publish_column(att, columns, include_gencols_type)) {
      continue;
    }
    if (att.atttypid < FirstGenbkiObjectId) {
      continue;
    }
    OutputPluginPrepareWrite(ctx, false);
    logicalrep_write_typ(ctx.out, xid, att.atttypid);
    OutputPluginWrite(ctx, false);
  }
  OutputPluginPrepareWrite(ctx, false);
  logicalrep_write_rel(ctx.out, xid, relation, columns, include_gencols_type);
  OutputPluginWrite(ctx, false);
}

/**
 * Executor state preparation for evaluation of row filter expressions for the
 * specified relation.
 */
export function create_estate_for_relation(rel: RelationData): EState {
  let estate: EState = null;
  let rte: RangeTblEntry = null;
  const perminfos = [null] as Arr<List>;
  estate = CreateExecutorState();
  rte = makeNode(RangeTblEntry, T_RangeTblEntry);
  rte.rtekind = RTE_RELATION;
  rte.relid = rel.rd_id;
  rte.relkind = rel.rd_rel.relkind;
  rte.rellockmode = AccessShareLock;
  addRTEPermissionInfo(perminfos, rte);
  ExecInitRangeTable(estate, list_make1_impl(T_List, list_make_ptr_cell(rte)), perminfos[0], bms_make_singleton(1));
  estate.es_output_cid = GetCurrentCommandId(false);
  return estate;
}

/**
 * Evaluates row filter.
 *
 * If the row filter evaluates to NULL, it is taken as false i.e. the change
 * isn't replicated.
 */
export function pgoutput_row_filter_exec_expr(state_: ExprState, econtext: ExprContext): boolean {
  let ret: Datum = 0;
  const isnull = [false];
  ret = ExecEvalExprSwitchContext(state_, econtext, isnull);
  elog(12, $c, 882, 'pgoutput_row_filter_exec_expr')?.("row filter evaluates to %s (isnull: %s)", isnull[0] ? $("false") : DatumGetBool(ret) ? $("true") : $("false"), isnull[0] ? $("true") : $("false"));
  if (isnull[0]) {
    return false;
  }
  return DatumGetBool(ret);
}

/** Make sure the per-entry memory context exists. */
export function pgoutput_ensure_entry_cxt(data: PGOutputData, entry: RelationSyncEntry): void {
  let relation: RelationData = null;
  // The context may already exist, in which case bail out.
  if (entry.entry_cxt) {
    return;
  }
  relation = RelationIdGetRelation(entry.publish_as_relid);
  entry.entry_cxt = AllocSetContextCreateInternal(data.cachectx, $("entry private context"), 0, 1024, 8192);
  MemoryContextSetIdentifier(entry.entry_cxt, MemoryContextStrdup(entry.entry_cxt, relation.rd_rel.relname.data));
}

/** Initialize the row filter. */
export function pgoutput_row_filter_init(data: PGOutputData, publications: List, entry: RelationSyncEntry): void {
  let lc: ListCell = null;
  // One per pubaction
  // One per pubaction
  let oldctx: MemoryContextData = null;
  let idx: number = 0;
  let has_filter: boolean = true;
  const schemaid: Oid = get_rel_namespace(entry.publish_as_relid);
  const no_filter = [false, false, false];
  const rfnodes: Arr<List> = [null, null, null];
  // Find if there are any row filters for this relation. If there are, then
  // prepare the necessary ExprState and cache it in entry->exprstate. To
  // build an expression state, we need to ensure the following:
  //
  // All the given publication-table mappings must be checked.
  //
  // Multiple publications might have multiple row filters for this
  // relation. Since row filter usage depends on the DML operation, there
  // are multiple lists (one for each operation) to which row filters will
  // be appended.
  //
  // FOR ALL TABLES and FOR TABLES IN SCHEMA implies "don't use row filter
  // expression" so it takes precedence.
  for (let lc__state = { l: publications, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const pub: Publication = lc.ptr_value;
    let rftuple: HeapTupleData = null;
    let rfdatum: Datum = 0;
    const pub_no_filter = [true];
    // If the publication is FOR ALL TABLES, or the publication includes a
    // FOR TABLES IN SCHEMA where the table belongs to the referred
    // schema, then it is treated the same as if there are no row filters
    // (even if other publications have a row filter).
    if (!pub.alltables && !SearchSysCacheExists(PUBLICATIONNAMESPACEMAP, ObjectIdGetDatum(schemaid), ObjectIdGetDatum(pub.oid), 0, 0)) {
      // Check for the presence of a row filter in this publication.
      rftuple = SearchSysCache2(PUBLICATIONRELMAP, ObjectIdGetDatum(entry.publish_as_relid), ObjectIdGetDatum(pub.oid));
      if (rftuple !== null) {
        // Null indicates no filter.
        rfdatum = SysCacheGetAttr(PUBLICATIONRELMAP, rftuple, Anum_pg_publication_rel_prqual, pub_no_filter);
      }
    }
    if (pub_no_filter[0]) {
      if (rftuple) {
        ReleaseSysCache(rftuple);
      }
      no_filter[PUBACTION_INSERT] = (+no_filter[PUBACTION_INSERT] | +pub.pubactions.pubinsert) !== 0;
      no_filter[PUBACTION_UPDATE] = (+no_filter[PUBACTION_UPDATE] | +pub.pubactions.pubupdate) !== 0;
      no_filter[PUBACTION_DELETE] = (+no_filter[PUBACTION_DELETE] | +pub.pubactions.pubdelete) !== 0;
      // Quick exit if all the DML actions are publicized via this
      // publication.
      if (no_filter[PUBACTION_INSERT] && no_filter[PUBACTION_UPDATE] && no_filter[PUBACTION_DELETE]) {
        has_filter = false;
        break;
      }
      // No additional work for this publication. Next one.
      continue;
    }
    // Form the per pubaction row filter lists.
    if (pub.pubactions.pubinsert && !no_filter[PUBACTION_INSERT]) {
      rfnodes[PUBACTION_INSERT] = lappend(rfnodes[PUBACTION_INSERT], text_to_cstring(DatumGetPointer(rfdatum)));
    }
    if (pub.pubactions.pubupdate && !no_filter[PUBACTION_UPDATE]) {
      rfnodes[PUBACTION_UPDATE] = lappend(rfnodes[PUBACTION_UPDATE], text_to_cstring(DatumGetPointer(rfdatum)));
    }
    if (pub.pubactions.pubdelete && !no_filter[PUBACTION_DELETE]) {
      rfnodes[PUBACTION_DELETE] = lappend(rfnodes[PUBACTION_DELETE], text_to_cstring(DatumGetPointer(rfdatum)));
    }
    ReleaseSysCache(rftuple);
  }
  // loop all subscribed publications
  // Clean the row filter
  for (idx = 0; idx < NUM_ROWFILTER_PUBACTIONS; idx++) {
    if (no_filter[idx]) {
      list_free_deep(rfnodes[idx]);
      rfnodes[idx] = null;
    }
  }
  if (has_filter) {
    const relation: RelationData = RelationIdGetRelation(entry.publish_as_relid);
    pgoutput_ensure_entry_cxt(data, entry);
    // Now all the filters for all pubactions are known. Combine them when
    // their pubactions are the same.
    oldctx = MemoryContextSwitchTo(entry.entry_cxt);
    entry.estate = create_estate_for_relation(relation);
    for (idx = 0; idx < NUM_ROWFILTER_PUBACTIONS; idx++) {
      let filters: List = null;
      let rfnode: Expr = null;
      if (rfnodes[idx] === null) {
        continue;
      }
      for (let lc__state = { l: rfnodes[idx], i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        filters = lappend(filters, expand_generated_columns_in_expr(stringToNode(lc.ptr_value), relation, 1));
      }
      // combine the row filter and cache the ExprState
      rfnode = make_orclause(filters);
      entry.exprstate[idx] = ExecPrepareExpr(rfnode, entry.estate);
    }
    // for each pubaction
    MemoryContextSwitchTo(oldctx);
    RelationClose(relation);
  }
}

/**
 * If the table contains a generated column, check for any conflicting
 * values of 'publish_generated_columns' parameter in the publications.
 */
export function check_and_init_gencol(data: PGOutputData, publications: List, entry: RelationSyncEntry): void {
  const relation: RelationData = RelationIdGetRelation(entry.publish_as_relid);
  const desc: TupleDescData = relation.rd_att;
  let gencolpresent: boolean = false;
  let first: boolean = true;
  // Check if there is any generated column present.
  for (let i: number = 0; i < desc.natts; i++) {
    const att: CompactAttribute = TupleDescCompactAttr(desc, i);
    if (att.attgenerated) {
      gencolpresent = true;
      break;
    }
  }
  // There are no generated columns to be published.
  if (!gencolpresent) {
    entry.include_gencols_type = PUBLISH_GENCOLS_NONE;
    return;
  }
  // There may be a conflicting value for 'publish_generated_columns'
  // parameter in the publications.
  {
    let pub: Publication = null;
    let pub__outerloop: Publication = intPtr(1);
    for (; pub__outerloop; pub__outerloop = null) {
      for (let pub__state = { l: publications, i: 0 } as ForEachState; pub__state.l !== null && pub__state.i < pub__state.l.length && (pub = ListCell.at(pub__state.l.elements, pub__state.i).ptr_value, true); pub__state.i++) {
        // The column list takes precedence over the
        // 'publish_generated_columns' parameter. Those will be checked later,
        // see pgoutput_column_list_init.
        if (check_and_fetch_column_list(pub, entry.publish_as_relid, null, null)) {
          continue;
        }
        if (first) {
          entry.include_gencols_type = pub.pubgencols_type;
          first = false;
        } else if (entry.include_gencols_type !== pub.pubgencols_type) {
          throw ereport(21, $c, 1112, 'check_and_init_gencol')(errcode(1088), errmsg("cannot use different values of publish_generated_columns for table \"%s.%s\" in different publications", get_namespace_name(relation.rd_rel.relnamespace), relation.rd_rel.relname.data));
        }
      }
    }
  }
}

/** Initialize the column list. */
export function pgoutput_column_list_init(data: PGOutputData, publications: List, entry: RelationSyncEntry): void {
  let lc: ListCell = null;
  let first: boolean = true;
  const relation: RelationData = RelationIdGetRelation(entry.publish_as_relid);
  let found_pub_collist: boolean = false;
  let relcols: Bitmapset = null;
  pgoutput_ensure_entry_cxt(data, entry);
  // Find if there are any column lists for this relation. If there are,
  // build a bitmap using the column lists.
  //
  // Multiple publications might have multiple column lists for this
  // relation.
  //
  // Note that we don't support the case where the column list is different
  // for the same table when combining publications. See comments atop
  // fetch_relation_list. But one can later change the publication so we
  // still need to check all the given publication-table mappings and report
  // an error if any publications have a different column list.
  for (let lc__state = { l: publications, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const pub: Publication = lc.ptr_value;
    const cols = [null] as Arr<Bitmapset>;
    // Retrieve the bitmap of columns for a column list publication.
    found_pub_collist = (+found_pub_collist | +check_and_fetch_column_list(pub, entry.publish_as_relid, entry.entry_cxt, cols)) !== 0;
    // For non-column list publications — e.g. TABLE (without a column
    // list), ALL TABLES, or ALL TABLES IN SCHEMA, we consider all columns
    // of the table (including generated columns when
    // 'publish_generated_columns' parameter is true).
    if (cols[0] === null) {
      // Cache the table columns for the first publication with no
      // specified column list to detect publication with a different
      // column list.
      if (relcols === null && list_length(publications) > 1) {
        const oldcxt: MemoryContextData = MemoryContextSwitchTo(entry.entry_cxt);
        relcols = pub_form_cols_map(relation, entry.include_gencols_type);
        MemoryContextSwitchTo(oldcxt);
      }
      cols[0] = relcols;
    }
    if (first) {
      entry.columns = cols[0];
      first = false;
    } else if (!bms_equal(entry.columns, cols[0])) {
      throw ereport(21, $c, 1189, 'pgoutput_column_list_init')(errcode(1088), errmsg("cannot use different column lists for table \"%s.%s\" in different publications", get_namespace_name(relation.rd_rel.relnamespace), relation.rd_rel.relname.data));
    }
  }
  // loop all subscribed publications
  // If no column list publications exist, columns to be published will be
  // computed later according to the 'publish_generated_columns' parameter.
  if (!found_pub_collist) {
    entry.columns = null;
  }
  RelationClose(relation);
}

/**
 * Initialize the slot for storing new and old tuples, and build the map that
 * will be used to convert the relation's tuples into the ancestor's format.
 */
export function init_tuple_slot(data: PGOutputData, relation: RelationData, entry: RelationSyncEntry): void {
  let oldctx: MemoryContextData = null;
  let oldtupdesc: TupleDescData = null;
  let newtupdesc: TupleDescData = null;
  oldctx = MemoryContextSwitchTo(data.cachectx);
  // Create tuple table slots. Create a copy of the TupleDesc as it needs to
  // live as long as the cache remains.
  oldtupdesc = CreateTupleDescCopyConstr(relation.rd_att);
  newtupdesc = CreateTupleDescCopyConstr(relation.rd_att);
  entry.old_slot = MakeSingleTupleTableSlot(oldtupdesc, TTSOpsHeapTuple);
  entry.new_slot = MakeSingleTupleTableSlot(newtupdesc, TTSOpsHeapTuple);
  MemoryContextSwitchTo(oldctx);
  // Cache the map that will be used to convert the relation's tuples into
  // the ancestor's format, if needed.
  if (entry.publish_as_relid !== relation.rd_id) {
    const ancestor: RelationData = RelationIdGetRelation(entry.publish_as_relid);
    const indesc: TupleDescData = relation.rd_att;
    const outdesc: TupleDescData = ancestor.rd_att;
    // Map must live as long as the logical decoding context.
    oldctx = MemoryContextSwitchTo(data.cachectx);
    entry.attrmap = build_attrmap_by_name_if_req(indesc, outdesc, false);
    MemoryContextSwitchTo(oldctx);
    RelationClose(ancestor);
  }
}

/**
 * Change is checked against the row filter if any.
 *
 * Returns true if the change is to be replicated, else false.
 *
 * For inserts, evaluate the row filter for new tuple.
 * For deletes, evaluate the row filter for old tuple.
 * For updates, evaluate the row filter for old and new tuple.
 *
 * For updates, if both evaluations are true, we allow sending the UPDATE and
 * if both the evaluations are false, it doesn't replicate the UPDATE. Now, if
 * only one of the tuples matches the row filter expression, we transform
 * UPDATE to DELETE or INSERT to avoid any data inconsistency based on the
 * following rules:
 *
 * Case 1: old-row (no match)    new-row (no match)  -> (drop change)
 * Case 2: old-row (no match)    new row (match)     -> INSERT
 * Case 3: old-row (match)       new-row (no match)  -> DELETE
 * Case 4: old-row (match)       new row (match)     -> UPDATE
 *
 * The new action is updated in the action parameter.
 *
 * The new slot could be updated when transforming the UPDATE into INSERT,
 * because the original new tuple might not have column values from the replica
 * identity.
 *
 * Examples:
 * Let's say the old tuple satisfies the row filter but the new tuple doesn't.
 * Since the old tuple satisfies, the initial table synchronization copied this
 * row (or another method was used to guarantee that there is data
 * consistency).  However, after the UPDATE the new tuple doesn't satisfy the
 * row filter, so from a data consistency perspective, that row should be
 * removed on the subscriber. The UPDATE should be transformed into a DELETE
 * statement and be sent to the subscriber. Keeping this row on the subscriber
 * is undesirable because it doesn't reflect what was defined in the row filter
 * expression on the publisher. This row on the subscriber would likely not be
 * modified by replication again. If someone inserted a new row with the same
 * old identifier, replication could stop due to a constraint violation.
 *
 * Let's say the old tuple doesn't match the row filter but the new tuple does.
 * Since the old tuple doesn't satisfy, the initial table synchronization
 * probably didn't copy this row. However, after the UPDATE the new tuple does
 * satisfy the row filter, so from a data consistency perspective, that row
 * should be inserted on the subscriber. Otherwise, subsequent UPDATE or DELETE
 * statements have no effect (it matches no row -- see
 * apply_handle_update_internal()). So, the UPDATE should be transformed into a
 * INSERT statement and be sent to the subscriber. However, this might surprise
 * someone who expects the data set to satisfy the row filter expression on the
 * provider.
 */
let pgoutput_row_filter$map_changetype_pubaction: Arr<number> = new Int32Array([PUBACTION_INSERT, PUBACTION_UPDATE, PUBACTION_DELETE]);

export function pgoutput_row_filter(relation: RelationData, old_slot: TupleTableSlot, new_slot_ptr: Arr<TupleTableSlot>, entry: RelationSyncEntry, action: Arr<ReorderBufferChangeType>): boolean {
  let desc: TupleDescData = null;
  let i: number = 0;
  let old_matched: boolean = false;
  let new_matched: boolean = false;
  let result: boolean = false;
  let tmp_new_slot: TupleTableSlot = null;
  const new_slot: TupleTableSlot = new_slot_ptr[0];
  let ecxt: ExprContext = null;
  let filter_exprstate: ExprState = null;
  // We need this map to avoid relying on ReorderBufferChangeType enums
  // having specific values.
  // Get the corresponding row filter
  filter_exprstate = entry.exprstate[pgoutput_row_filter$map_changetype_pubaction[action[0]]];
  // Bail out if there is no row filter
  if (filter_exprstate === null) {
    return true;
  }
  elog(12, $c, 1340, 'pgoutput_row_filter')?.("table \"%s.%s\" has row filter", get_namespace_name(relation.rd_rel.relnamespace), relation.rd_rel.relname.data);
  if (entry.estate.es_per_tuple_exprcontext) {
    MemoryContextReset(entry.estate.es_per_tuple_exprcontext.ecxt_per_tuple_memory);
  }
  ecxt = entry.estate.es_per_tuple_exprcontext ? entry.estate.es_per_tuple_exprcontext : MakePerTupleExprContext(entry.estate);
  // For the following occasions where there is only one tuple, we can
  // evaluate the row filter for that tuple and return.
  //
  // For inserts, we only have the new tuple.
  //
  // For updates, we can have only a new tuple when none of the replica
  // identity columns changed and none of those columns have external data
  // but we still need to evaluate the row filter for the new tuple as the
  // existing values of those columns might not match the filter. Also,
  // users can use constant expressions in the row filter, so we anyway need
  // to evaluate it for the new tuple.
  //
  // For deletes, we only have the old tuple.
  if (new_slot === null || old_slot === null) {
    ecxt.ecxt_scantuple = new_slot ? new_slot : old_slot;
    result = pgoutput_row_filter_exec_expr(filter_exprstate, ecxt);
    return result;
  }
  // Both the old and new tuples must be valid only for updates and need to
  // be checked against the row filter.
  slot_getallattrs(new_slot);
  slot_getallattrs(old_slot);
  tmp_new_slot = null;
  desc = relation.rd_att;
  // The new tuple might not have all the replica identity columns, in which
  // case it needs to be copied over from the old tuple.
  for (i = 0; i < desc.natts; i++) {
    const att: CompactAttribute = TupleDescCompactAttr(desc, i);
    // if the column in the new tuple or old tuple is null, nothing to do
    if (new_slot.tts_isnull[i] || old_slot.tts_isnull[i]) {
      continue;
    }
    // Unchanged toasted replica identity columns are only logged in the
    // old tuple. Copy this over to the new tuple. The changed (or WAL
    // Logged) toast values are always assembled in memory and set as
    // VARTAG_INDIRECT. See ReorderBufferToastReplace.
    if (att.attlen === -1 && VARATT_IS_EXTERNAL_ONDISK(DatumGetPointer(new_slot.tts_values[i])) && !VARATT_IS_EXTERNAL_ONDISK(DatumGetPointer(old_slot.tts_values[i]))) {
      if (tmp_new_slot === null) {
        tmp_new_slot = MakeSingleTupleTableSlot(desc, TTSOpsVirtual);
        ExecClearTuple(tmp_new_slot);
        copyAs(tmp_new_slot.tts_values, "datum", new_slot.tts_values, "datum", desc.natts * 8);
        copyAs(tmp_new_slot.tts_isnull, "bool", new_slot.tts_isnull, "bool", desc.natts * 1);
      }
      tmp_new_slot.tts_values[i] = old_slot.tts_values[i];
      tmp_new_slot.tts_isnull[i] = old_slot.tts_isnull[i];
    }
  }
  ecxt.ecxt_scantuple = old_slot;
  old_matched = pgoutput_row_filter_exec_expr(filter_exprstate, ecxt);
  if (tmp_new_slot) {
    ExecStoreVirtualTuple(tmp_new_slot);
    ecxt.ecxt_scantuple = tmp_new_slot;
  } else {
    ecxt.ecxt_scantuple = new_slot;
  }
  new_matched = pgoutput_row_filter_exec_expr(filter_exprstate, ecxt);
  // Case 1: if both tuples don't match the row filter, bailout. Send
  // nothing.
  if (!old_matched && !new_matched) {
    return false;
  }
  // Case 2: if the old tuple doesn't satisfy the row filter but the new
  // tuple does, transform the UPDATE into INSERT.
  //
  // Use the newly transformed tuple that must contain the column values for
  // all the replica identity columns. This is required to ensure that the
  // while inserting the tuple in the downstream node, we have all the
  // required column values.
  if (!old_matched && new_matched) {
    action[0] = REORDER_BUFFER_CHANGE_INSERT;
    if (tmp_new_slot) {
      new_slot_ptr[0] = tmp_new_slot;
    }
  // Case 3: if the old tuple satisfies the row filter but the new tuple
  // doesn't, transform the UPDATE into DELETE.
  //
  // This transformation does not require another tuple. The Old tuple will
  // be used for DELETE.
  } else if (old_matched && !new_matched) {
    action[0] = REORDER_BUFFER_CHANGE_DELETE;
  }
  // Case 4: if both tuples match the row filter, transformation isn't
  // required. (*action is default UPDATE).
  return true;
}

/**
 * Sends the decoded DML over wire.
 *
 * This is called both in streaming and non-streaming modes.
 */
export function pgoutput_change(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, relation: RelationData, change: ReorderBufferChange): void {
  let data: PGOutputData = null;
  let txndata: PGOutputTxnData = null;
  let old: MemoryContextData = null;
  let relentry: RelationSyncEntry = null;
  let xid: TransactionId = 0;
  let ancestor: RelationData = null;
  let targetrel: RelationData = null;
  let action = [0];
  let old_slot: TupleTableSlot = null;
  let new_slot = [null] as Arr<TupleTableSlot>;
  cleanup: {
    data = ctx.output_plugin_private;
    txndata = txn.output_plugin_private;
    xid = InvalidTransactionId;
    ancestor = null;
    targetrel = relation;
    action[0] = change.action;
    old_slot = null;
    new_slot[0] = null;
    if (!is_publishable_relation(relation)) {
      return;
    }
    // Remember the xid for the change in streaming mode. We need to send xid
    // with each change in the streaming mode so that subscriber can make
    // their association and on aborts, it can discard the corresponding
    // changes.
    if (data.in_streaming) {
      xid = change.txn.xid;
    }
    relentry = get_rel_sync_entry(data, relation);
    // First check the table filter
    switch (action[0]) {
      case REORDER_BUFFER_CHANGE_INSERT:
        if (!relentry.pubactions.pubinsert) {
          return;
        }
        break;
      case REORDER_BUFFER_CHANGE_UPDATE:
        if (!relentry.pubactions.pubupdate) {
          return;
        }
        break;
      case REORDER_BUFFER_CHANGE_DELETE:
        if (!relentry.pubactions.pubdelete) {
          return;
        }
        // This is only possible if deletes are allowed even when replica
        // identity is not defined for a table. Since the DELETE action
        // can't be published, we simply return.
        if (change.data.tp.oldtuple === null) {
          elog(14, $c, 1534, 'pgoutput_change')?.("didn't send DELETE change because of missing oldtuple");
          return;
        }
        break;
      default:
    }
    // Avoid leaking memory by using and resetting our own context
    old = MemoryContextSwitchTo(data.context);
    // Switch relation if publishing via root.
    if (relentry.publish_as_relid !== relation.rd_id) {
      ancestor = RelationIdGetRelation(relentry.publish_as_relid);
      targetrel = ancestor;
    }
    if (change.data.tp.oldtuple) {
      old_slot = relentry.old_slot;
      ExecStoreHeapTuple(change.data.tp.oldtuple, old_slot, false);
      // Convert tuple if needed.
      if (relentry.attrmap) {
        const slot: TupleTableSlot = MakeTupleTableSlot(targetrel.rd_att, TTSOpsVirtual, 0);
        old_slot = execute_attr_map_slot(relentry.attrmap, old_slot, slot);
      }
    }
    if (change.data.tp.newtuple) {
      new_slot[0] = relentry.new_slot;
      ExecStoreHeapTuple(change.data.tp.newtuple, new_slot[0], false);
      // Convert tuple if needed.
      if (relentry.attrmap) {
        const slot: TupleTableSlot = MakeTupleTableSlot(targetrel.rd_att, TTSOpsVirtual, 0);
        new_slot[0] = execute_attr_map_slot(relentry.attrmap, new_slot[0], slot);
      }
    }
    // Check row filter.
    //
    // Updates could be transformed to inserts or deletes based on the results
    // of the row filter for old and new tuple.
    if (!pgoutput_row_filter(targetrel, old_slot, new_slot, relentry, action)) {
      break cleanup;
    }
    // Send BEGIN if we haven't yet.
    //
    // We send the BEGIN message after ensuring that we will actually send the
    // change. This avoids sending a pair of BEGIN/COMMIT messages for empty
    // transactions.
    if (txndata !== null && !txndata.sent_begin_txn) {
      pgoutput_send_begin(ctx, txn);
    }
    // Schema should be sent using the original relation because it also sends
    // the ancestor's relation.
    maybe_send_schema(ctx, change, relation, relentry);
    OutputPluginPrepareWrite(ctx, true);
    // Send the data
    switch (action[0]) {
      case REORDER_BUFFER_CHANGE_INSERT:
        logicalrep_write_insert(ctx.out, xid, targetrel, new_slot[0], data.binary, relentry.columns, relentry.include_gencols_type);
        break;
      case REORDER_BUFFER_CHANGE_UPDATE:
        logicalrep_write_update(ctx.out, xid, targetrel, old_slot, new_slot[0], data.binary, relentry.columns, relentry.include_gencols_type);
        break;
      case REORDER_BUFFER_CHANGE_DELETE:
        logicalrep_write_delete(ctx.out, xid, targetrel, old_slot, data.binary, relentry.columns, relentry.include_gencols_type);
        break;
      default:
    }
    OutputPluginWrite(ctx, true);
  }
  if (ancestor !== null) {
    RelationClose(ancestor);
    ancestor = null;
  }
  // Drop the new slots that were used to store the converted tuples.
  if (relentry.attrmap) {
    if (old_slot) {
      ExecDropSingleTupleTableSlot(old_slot);
    }
    if (new_slot[0]) {
      ExecDropSingleTupleTableSlot(new_slot[0]);
    }
  }
  MemoryContextSwitchTo(old);
  MemoryContextReset(data.context);
}

export function pgoutput_truncate(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, nrelations: number, relations: Arr<RelationData>, change: ReorderBufferChange): void {
  const data: PGOutputData = ctx.output_plugin_private;
  const txndata: PGOutputTxnData = txn.output_plugin_private;
  let old: MemoryContextData = null;
  let relentry: RelationSyncEntry = null;
  let i: number = 0;
  let nrelids: number = 0;
  let relids: Arr<Oid> = null;
  let xid: TransactionId = InvalidTransactionId;
  // Remember the xid for the change in streaming mode. See pgoutput_change.
  if (data.in_streaming) {
    xid = change.txn.xid;
  }
  old = MemoryContextSwitchTo(data.context);
  relids = numbers(Uint32Array, nrelations);
  nrelids = 0;
  for (i = 0; i < nrelations; i++) {
    const relation: RelationData = relations[i];
    const relid: Oid = relation.rd_id;
    if (!is_publishable_relation(relation)) {
      continue;
    }
    relentry = get_rel_sync_entry(data, relation);
    if (!relentry.pubactions.pubtruncate) {
      continue;
    }
    // Don't send partitions if the publication wants to send only the
    // root tables through it.
    if (relation.rd_rel.relispartition && relentry.publish_as_relid !== relid) {
      continue;
    }
    relids[nrelids++] = relid;
    // Send BEGIN if we haven't yet
    if (txndata !== null && !txndata.sent_begin_txn) {
      pgoutput_send_begin(ctx, txn);
    }
    maybe_send_schema(ctx, change, relation, relentry);
  }
  if (nrelids > 0) {
    OutputPluginPrepareWrite(ctx, true);
    logicalrep_write_truncate(ctx.out, xid, nrelids, relids, change.data.truncate.cascade, change.data.truncate.restart_seqs);
    OutputPluginWrite(ctx, true);
  }
  MemoryContextSwitchTo(old);
  MemoryContextReset(data.context);
}

export function pgoutput_message(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, message_lsn: XLogRecPtr, transactional: boolean, prefix: Ptr, sz: number, message: Ptr): void {
  const data: PGOutputData = ctx.output_plugin_private;
  let xid: TransactionId = InvalidTransactionId;
  if (!data.messages) {
    return;
  }
  // Remember the xid for the message in streaming mode. See
  // pgoutput_change.
  if (data.in_streaming) {
    xid = txn.xid;
  }
  // Output BEGIN if we haven't yet. Avoid for non-transactional messages.
  if (transactional) {
    const txndata: PGOutputTxnData = txn.output_plugin_private;
    // Send BEGIN if we haven't yet
    if (txndata !== null && !txndata.sent_begin_txn) {
      pgoutput_send_begin(ctx, txn);
    }
  }
  OutputPluginPrepareWrite(ctx, true);
  logicalrep_write_message(ctx.out, xid, message_lsn, transactional, prefix, sz, message);
  OutputPluginWrite(ctx, true);
}

/**
 * Return true if the data is associated with an origin and the user has
 * requested the changes that don't have an origin, false otherwise.
 */
export function pgoutput_origin_filter(ctx: LogicalDecodingContext, origin_id: ReplOriginId): boolean {
  const data: PGOutputData = ctx.output_plugin_private;
  if (data.publish_no_origin && origin_id !== InvalidReplOriginId) {
    return true;
  }
  return false;
}

/**
 * Shutdown the output plugin.
 *
 * Note, we don't need to clean the data->context, data->cachectx, and
 * data->pubctx as they are child contexts of the ctx->context so they
 * will be cleaned up by logical decoding machinery.
 */
export function pgoutput_shutdown(ctx: LogicalDecodingContext): void {
  pgoutput_memory_context_reset(null);
}

/**
 * Load publications from the list of publication names.
 *
 * Here, we skip the publications that don't exist yet. This will allow us
 * to silently continue the replication in the absence of a missing publication.
 * This is required because we allow the users to create publications after they
 * have specified the required publications at the time of replication start.
 */
export function LoadPublications(pubnames: List): List {
  let result: List = null;
  let lc: ListCell = null;
  for (let lc__state = { l: pubnames, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const pubname: Ptr = lc.ptr_value;
    const pub: Publication = GetPublicationByName(pubname, true);
    if (pub) {
      result = lappend(result, pub);
    } else {
      ereport(19, $c, 1815, 'LoadPublications')?.(errcode(325), errmsg("skipped loading publication \"%s\"", pubname), errdetail("The publication does not exist at this point in the WAL."), errhint("Create the publication if it does not exist."));
    }
  }
  return result;
}

/**
 * Publication syscache invalidation callback.
 *
 * Called for invalidations on pg_publication.
 */
export function publication_invalidation_cb(arg: Datum, cacheid: SysCacheIdentifier, hashvalue: number): void {
  publications_valid = false;
}

/** START STREAM callback */
export function pgoutput_stream_start(ctx: LogicalDecodingContext, txn: ReorderBufferTXN): void {
  const data: PGOutputData = ctx.output_plugin_private;
  let send_replication_origin: boolean = txn.origin_id !== InvalidReplOriginId;
  // we can't nest streaming of transactions
  // If we already sent the first stream for this transaction then don't
  // send the origin id in the subsequent streams.
  if ((txn.txn_flags & 0x10) !== 0) {
    send_replication_origin = false;
  }
  OutputPluginPrepareWrite(ctx, !send_replication_origin);
  logicalrep_write_stream_start(ctx.out, txn.xid, !((txn.txn_flags & 0x10) !== 0));
  send_repl_origin(ctx, txn.origin_id, InvalidXLogRecPtr, send_replication_origin);
  OutputPluginWrite(ctx, true);
  // we're streaming a chunk of transaction now
  data.in_streaming = true;
}

/** STOP STREAM callback */
export function pgoutput_stream_stop(ctx: LogicalDecodingContext, txn: ReorderBufferTXN): void {
  const data: PGOutputData = ctx.output_plugin_private;
  // we should be streaming a transaction
  OutputPluginPrepareWrite(ctx, true);
  logicalrep_write_stream_stop(ctx.out);
  OutputPluginWrite(ctx, true);
  // we've stopped streaming a transaction
  data.in_streaming = false;
}

/**
 * Notify downstream to discard the streamed transaction (along with all
 * its subtransactions, if it's a toplevel transaction).
 */
export function pgoutput_stream_abort(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, abort_lsn: XLogRecPtr): void {
  let toptxn: ReorderBufferTXN = null;
  const data: PGOutputData = ctx.output_plugin_private;
  const write_abort_info: boolean = data.streaming === LOGICALREP_STREAM_PARALLEL;
  // The abort should happen outside streaming block, even for streamed
  // transactions. The transaction has to be marked as streamed, though.
  // determine the toplevel transaction
  toptxn = txn.toptxn !== null ? txn.toptxn : txn;
  OutputPluginPrepareWrite(ctx, true);
  logicalrep_write_stream_abort(ctx.out, toptxn.xid, txn.xid, abort_lsn, txn.abort_time, write_abort_info);
  OutputPluginWrite(ctx, true);
  cleanup_rel_sync_cache(toptxn.xid, false);
}

/**
 * Notify downstream to apply the streamed transaction (along with all
 * its subtransactions).
 */
export function pgoutput_stream_commit(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, commit_lsn: XLogRecPtr): void {
  const data: PGOutputData = ctx.output_plugin_private;
  // The commit should happen outside streaming block, even for streamed
  // transactions. The transaction has to be marked as streamed, though.
  OutputPluginUpdateProgress(ctx, false);
  OutputPluginPrepareWrite(ctx, true);
  logicalrep_write_stream_commit(ctx.out, txn, commit_lsn);
  OutputPluginWrite(ctx, true);
  cleanup_rel_sync_cache(txn.xid, true);
}

/**
 * PREPARE callback (for streaming two-phase commit).
 *
 * Notify the downstream to prepare the transaction.
 */
export function pgoutput_stream_prepare_txn(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, prepare_lsn: XLogRecPtr): void {
  OutputPluginUpdateProgress(ctx, false);
  OutputPluginPrepareWrite(ctx, true);
  logicalrep_write_stream_prepare(ctx.out, txn, prepare_lsn);
  OutputPluginWrite(ctx, true);
  // Schema cache updates at PREPARE survive ROLLBACK PREPARED.
  cleanup_rel_sync_cache(txn.xid, true);
}

/**
 * Initialize the relation schema sync cache for a decoding session.
 *
 * The hash table is destroyed at the end of a decoding session. While
 * relcache invalidations still exist and will still be invoked, they
 * will just see the null hash table global and take no action.
 */
let init_rel_sync_cache$relation_callbacks_registered: boolean = false;

export function init_rel_sync_cache(cachectx: MemoryContextData): void {
  // Nothing to do if hash table already exists
  if (RelationSyncCache !== null) {
    return;
  }
  const ctl = new HASHCTL();
  // Make a new hash table for the cache
  ctl.keysize = 4;
  ctl.entrysize = RelationSyncEntry.$size, ctl.$entry = RelationSyncEntry;
  ctl.hcxt = cachectx;
  RelationSyncCache = hash_create($("logical replication output relation cache"), 128n, ctl, HASH_ELEM | HASH_CONTEXT | HASH_BLOBS);
  // No more to do if we already registered callbacks
  if (init_rel_sync_cache$relation_callbacks_registered) {
    return;
  }
  // We must update the cache entry for a relation after a relcache flush
  CacheRegisterRelcacheCallback(rel_sync_cache_relation_cb, 0);
  // Flush all cache entries after a pg_namespace change, in case it was a
  // schema rename affecting a relation being replicated.
  //
  // XXX: It is not a good idea to invalidate all the relation entries in
  // RelationSyncCache on schema rename. We can optimize it to invalidate
  // only the required relations by either having a specific invalidation
  // message containing impacted relations or by having schema information
  // in each RelationSyncCache entry and using hashvalue of pg_namespace.oid
  // passed to the callback.
  CacheRegisterSyscacheCallback(NAMESPACEOID, rel_sync_cache_publication_cb, 0);
  init_rel_sync_cache$relation_callbacks_registered = true;
}

/** We expect relatively small number of streamed transactions. */
export function get_schema_sent_in_streamed_txn(entry: RelationSyncEntry, xid: TransactionId): boolean {
  return list_member_xid(entry.streamed_txns, xid);
}

/**
 * Add the xid in the rel sync entry for which we have already sent the schema
 * of the relation.
 */
export function set_schema_sent_in_streamed_txn(entry: RelationSyncEntry, xid: TransactionId): void {
  let oldctx: MemoryContextData = null;
  oldctx = MemoryContextSwitchTo(CacheMemoryContext);
  entry.streamed_txns = lappend_xid(entry.streamed_txns, xid);
  MemoryContextSwitchTo(oldctx);
}

/**
 * Find or create entry in the relation schema cache.
 *
 * This looks up publications that the given relation is directly or
 * indirectly part of (the latter if it's really the relation's ancestor that
 * is part of a publication) and fills up the found entry with the information
 * about which operations to publish and whether to use an ancestor's schema
 * when publishing.
 */
export function get_rel_sync_entry(data: PGOutputData, relation: RelationData): RelationSyncEntry {
  let entry: RelationSyncEntry = null;
  const found = [false];
  let oldctx: MemoryContextData = null;
  const relid = scalarBox("u32", relation.rd_id);
  // Find cached relation info, creating if not found
  entry = hash_search(RelationSyncCache, typed(relid, "u32"), HASH_ENTER, found);
  // initialize entry, if it's new
  if (!found[0]) {
    entry.replicate_valid = false;
    entry.schema_sent = false;
    entry.include_gencols_type = PUBLISH_GENCOLS_NONE;
    entry.streamed_txns = null;
    entry.pubactions.pubinsert = entry.pubactions.pubupdate = entry.pubactions.pubdelete = entry.pubactions.pubtruncate = false;
    entry.new_slot = null;
    entry.old_slot = null;
    fillAs(entry.exprstate, "ptr", 0, 24);
    entry.entry_cxt = null;
    entry.publish_as_relid = InvalidOid;
    entry.columns = null;
    entry.attrmap = null;
  }
  // Validate the entry
  if (!entry.replicate_valid) {
    const schemaId: Oid = get_rel_namespace(relid[0]);
    const pubids: List = GetRelationIncludedPublications(relid[0]);
    // We don't acquire a lock on the namespace system table as we build
    // the cache entry using a historic snapshot and all the later changes
    // are absorbed while decoding WAL.
    const schemaPubids: List = GetSchemaPublications(schemaId);
    let lc: ListCell = null;
    let publish_as_relid: Oid = relid[0];
    let publish_ancestor_level: number = 0;
    const relkind: number = get_rel_relkind(relid[0]);
    let rel_publications: List = null;
    let ancestors: List = null;
    // A partition whose concurrent detach has been committed but not
    // finalized reports no ancestors, even though relispartition is still
    // set. Treat it as a standalone table. Its changes are no longer
    // published via its former ancestors, but can still be published via
    // its own publications.
    if (get_rel_relispartition(relid[0])) {
      ancestors = get_partition_ancestors(relid[0]);
    }
    // Reload publications if needed before use.
    if (!publications_valid) {
      MemoryContextReset(data.pubctx);
      oldctx = MemoryContextSwitchTo(data.pubctx);
      data.publications = LoadPublications(data.publication_names);
      MemoryContextSwitchTo(oldctx);
      publications_valid = true;
    }
    // Reset schema_sent status as the relation definition may have
    // changed.  Also reset pubactions to empty in case rel was dropped
    // from a publication.  Also free any objects that depended on the
    // earlier definition.
    entry.schema_sent = false;
    entry.include_gencols_type = PUBLISH_GENCOLS_NONE;
    list_free(entry.streamed_txns);
    entry.streamed_txns = null;
    bms_free(entry.columns);
    entry.columns = null;
    entry.pubactions.pubinsert = false;
    entry.pubactions.pubupdate = false;
    entry.pubactions.pubdelete = false;
    entry.pubactions.pubtruncate = false;
    // Tuple slots cleanups. (Will be rebuilt later if needed).
    if (entry.old_slot) {
      const desc: TupleDescData = entry.old_slot.tts_tupleDescriptor;
      ExecDropSingleTupleTableSlot(entry.old_slot);
      // ExecDropSingleTupleTableSlot() would not free the TupleDesc, so
      // do it now to avoid any leaks.
      FreeTupleDesc(desc);
    }
    if (entry.new_slot) {
      const desc: TupleDescData = entry.new_slot.tts_tupleDescriptor;
      ExecDropSingleTupleTableSlot(entry.new_slot);
      // ExecDropSingleTupleTableSlot() would not free the TupleDesc, so
      // do it now to avoid any leaks.
      FreeTupleDesc(desc);
    }
    entry.old_slot = null;
    entry.new_slot = null;
    if (entry.attrmap) {
      free_attrmap(entry.attrmap);
    }
    entry.attrmap = null;
    // Row filter cache cleanups.
    if (entry.entry_cxt) {
      MemoryContextDelete(entry.entry_cxt);
    }
    entry.entry_cxt = null;
    entry.estate = null;
    fillAs(entry.exprstate, "ptr", 0, 24);
    // Build publication cache. We can't use one provided by relcache as
    // relcache considers all publications that the given relation is in,
    // but here we only need to consider ones that the subscriber
    // requested.
    for (let lc__state = { l: data.publications, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const pub: Publication = lc.ptr_value;
      let publish: boolean = false;
      // Under what relid should we publish changes in this publication?
      // We'll use the top-most relid across all publications. Also
      // track the ancestor level for this publication.
      let pub_relid: Oid = relid[0];
      let ancestor_level: number = 0;
      // If this is a FOR ALL TABLES publication, pick the partition
      // root and set the ancestor level accordingly.
      if (pub.alltables) {
        let exceptpubids: List = null;
        if (ancestors) {
          const last_ancestor_relid: Oid = list_last_cell(ancestors).oid_value;
          // For a partition, changes are published via top-most
          // ancestor when pubviaroot is true, so populate pub_relid
          // accordingly.
          if (pub.pubviaroot) {
            pub_relid = last_ancestor_relid;
            ancestor_level = list_length(ancestors);
          }
          // Only the top-most ancestor can appear in the EXCEPT
          // clause. Therefore, for a partition, exclusion must be
          // evaluated at the top-most ancestor.
          exceptpubids = GetRelationExcludedPublications(last_ancestor_relid);
        } else {
          // For a regular table or a root partitioned table, check
          // exclusion on table itself.
          exceptpubids = GetRelationExcludedPublications(pub_relid);
        }
        if (!list_member_oid(exceptpubids, pub.oid)) {
          publish = true;
        }
        list_free(exceptpubids);
        if (!publish) {
          continue;
        }
      }
      if (!publish) {
        let ancestor_published: boolean = false;
        // For a partition, check if any of the ancestors are
        // published.  If so, note down the topmost ancestor that is
        // published via this publication, which will be used as the
        // relation via which to publish the partition's changes.
        if (ancestors) {
          let ancestor: Oid = 0;
          const level = [0];
          ancestor = GetTopMostAncestorInPublication(pub.oid, ancestors, level);
          if (ancestor !== InvalidOid) {
            ancestor_published = true;
            if (pub.pubviaroot) {
              pub_relid = ancestor;
              ancestor_level = level[0];
            }
          }
        }
        if (list_member_oid(pubids, pub.oid) || list_member_oid(schemaPubids, pub.oid) || ancestor_published) {
          publish = true;
        }
      }
      // If the relation is to be published, determine actions to
      // publish, and list of columns, if appropriate.
      //
      // Don't publish changes for partitioned tables, because
      // publishing those of its partitions suffices, unless partition
      // changes won't be published due to pubviaroot being set.
      if (publish && (relkind !== RELKIND_PARTITIONED_TABLE || pub.pubviaroot)) {
        entry.pubactions.pubinsert = (+entry.pubactions.pubinsert | +pub.pubactions.pubinsert) !== 0;
        entry.pubactions.pubupdate = (+entry.pubactions.pubupdate | +pub.pubactions.pubupdate) !== 0;
        entry.pubactions.pubdelete = (+entry.pubactions.pubdelete | +pub.pubactions.pubdelete) !== 0;
        entry.pubactions.pubtruncate = (+entry.pubactions.pubtruncate | +pub.pubactions.pubtruncate) !== 0;
        // We want to publish the changes as the top-most ancestor
        // across all publications. So we need to check if the already
        // calculated level is higher than the new one. If yes, we can
        // ignore the new value (as it's a child). Otherwise the new
        // value is an ancestor, so we keep it.
        if (publish_ancestor_level > ancestor_level) {
          continue;
        }
        // If we found an ancestor higher up in the tree, discard the
        // list of publications through which we replicate it, and use
        // the new ancestor.
        if (publish_ancestor_level < ancestor_level) {
          publish_as_relid = pub_relid;
          publish_ancestor_level = ancestor_level;
          // reset the publication list for this relation
          rel_publications = null;
        } else {
          // Same ancestor level, has to be the same OID.
        }
        // Track publications for this ancestor.
        rel_publications = lappend(rel_publications, pub);
      }
    }
    entry.publish_as_relid = publish_as_relid;
    // Initialize the tuple slot, map, and row filter. These are only used
    // when publishing inserts, updates, or deletes.
    if (entry.pubactions.pubinsert || entry.pubactions.pubupdate || entry.pubactions.pubdelete) {
      // Initialize the tuple slot and map
      init_tuple_slot(data, relation, entry);
      // Initialize the row filter
      pgoutput_row_filter_init(data, rel_publications, entry);
      // Check whether to publish generated columns.
      check_and_init_gencol(data, rel_publications, entry);
      // Initialize the column list
      pgoutput_column_list_init(data, rel_publications, entry);
    }
    list_free(pubids);
    list_free(schemaPubids);
    list_free(rel_publications);
    list_free(ancestors);
    entry.replicate_valid = true;
  }
  return entry;
}

/**
 * Cleanup list of streamed transactions and update the schema_sent flag.
 *
 * When a streamed transaction commits, aborts or prepares, we need to remove
 * the toplevel XID from the schema cache. If the transaction aborted, the
 * subscriber will simply throw away the schema records we streamed, so we
 * don't need to do anything else.
 *
 * If the transaction is committed or prepared, the subscriber will update
 * the relation cache - so tweak the schema_sent flag accordingly.
 */
export function cleanup_rel_sync_cache(xid: TransactionId, mark_schema_sent: boolean): void {
  let entry: RelationSyncEntry = null;
  const hash_seq = new HASH_SEQ_STATUS();
  hash_seq_init(hash_seq, RelationSyncCache);
  while ((entry = hash_seq_search(hash_seq)) !== null) {
    // We can set the schema_sent flag for an entry that has a committed
    // or prepared xid in the list as that ensures that the subscriber
    // would have the corresponding schema and we don't need to send it
    // unless there is any invalidation for that relation.
    {
      let streamed_txn: TransactionId = 0;
      let streamed_txn__outerloop: TransactionId = 1;
      for (; streamed_txn__outerloop; streamed_txn__outerloop = 0) {
        for (let streamed_txn__state = { l: entry.streamed_txns, i: 0 } as ForEachState; streamed_txn__state.l !== null && streamed_txn__state.i < streamed_txn__state.l.length && (streamed_txn = ListCell.at(streamed_txn__state.l.elements, streamed_txn__state.i).xid_value, true); streamed_txn__state.i++) {
          if (xid === streamed_txn) {
            if (mark_schema_sent) {
              entry.schema_sent = true;
            }
            entry.streamed_txns = streamed_txn__state.l = list_delete_nth_cell(entry.streamed_txns, streamed_txn__state.i--);
            break;
          }
        }
      }
    }
  }
}

/** Relcache invalidation callback */
export function rel_sync_cache_relation_cb(arg: Datum, relid_in: Oid): void {
  const relid = scalarBox("u32", relid_in);
  let entry: RelationSyncEntry = null;
  // We can get here if the plugin was used in SQL interface as the
  // RelationSyncCache is destroyed when the decoding finishes, but there is
  // no way to unregister the relcache invalidation callback.
  if (RelationSyncCache === null) {
    return;
  }
  // Nobody keeps pointers to entries in this hash table around outside
  // logical decoding callback calls - but invalidation events can come in
  // *during* a callback if we do any syscache access in the callback.
  // Because of that we must mark the cache entry as invalid but not damage
  // any of its substructure here.  The next get_rel_sync_entry() call will
  // rebuild it all.
  if (relid[0] !== 0) {
    // Getting invalidations for relations that aren't in the table is
    // entirely normal.  So we don't care if it's found or not.
    entry = hash_search(RelationSyncCache, typed(relid, "u32"), HASH_FIND, null);
    if (entry !== null) {
      entry.replicate_valid = false;
    }
  } else {
    // Whole cache must be flushed.
    const status = new HASH_SEQ_STATUS();
    hash_seq_init(status, RelationSyncCache);
    while ((entry = hash_seq_search(status)) !== null) {
      entry.replicate_valid = false;
    }
  }
}

/**
 * Publication relation/schema map syscache invalidation callback
 *
 * Called for invalidations on pg_namespace.
 */
export function rel_sync_cache_publication_cb(arg: Datum, cacheid: SysCacheIdentifier, hashvalue: number): void {
  let entry: RelationSyncEntry = null;
  // We can get here if the plugin was used in SQL interface as the
  // RelationSyncCache is destroyed when the decoding finishes, but there is
  // no way to unregister the invalidation callbacks.
  if (RelationSyncCache === null) {
    return;
  }
  const status = new HASH_SEQ_STATUS();
  // We have no easy way to identify which cache entries this invalidation
  // event might have affected, so just mark them all invalid.
  hash_seq_init(status, RelationSyncCache);
  while ((entry = hash_seq_search(status)) !== null) {
    entry.replicate_valid = false;
  }
}

/** Send Replication origin */
export function send_repl_origin(ctx: LogicalDecodingContext, origin_id: ReplOriginId, origin_lsn: XLogRecPtr, send_origin: boolean): void {
  if (send_origin) {
    const origin = [null] as Arr<Ptr>;
    // XXX: which behaviour do we want here?
    //
    // Alternatives:
    //  - don't send origin message if origin name not found
    //    (that's what we do now)
    //  - throw error - that will break replication, not good
    //  - send some special "unknown" origin
    if (replorigin_by_oid(origin_id, true, origin)) {
      // Message boundary
      OutputPluginWrite(ctx, false);
      OutputPluginPrepareWrite(ctx, true);
      logicalrep_write_origin(ctx.out, origin[0], origin_lsn);
    }
  }
}
