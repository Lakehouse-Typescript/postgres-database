// copyfrom.c
//   COPY <table> FROM file/program/client
//
// This file contains routines needed to efficiently load tuples into a
// table.  That includes looking up the correct partition, firing triggers,
// calling the table AM function to insert the data, and updating indexes.
// Reading data from the input file or client and parsing it into Datums
// is handled in copyfromparse.c.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/copyfrom.c
import { execute_attr_map_slot } from '../access/common/tupconvert.ts';
import { FreeBulkInsertState, GetBulkInsertState, ReleaseBulkInsertStatePin } from '../access/heap/heapam.ts';
import { table_slot_create } from '../access/table/tableam.ts';
import { GetCurrentCommandId, GetCurrentSubTransactionId } from '../access/transam/xact.ts';
import { FindDefaultConversionProc } from '../catalog/namespace.ts';
import { CopyGetAttnums, ProcessCopyOptions } from './copy.ts';
import { CopyFromBinaryOneRow, CopyFromCSVOneRow, CopyFromTextOneRow, NextCopyFrom, ReceiveCopyBegin, ReceiveCopyBinaryHeader } from './copyfromparse.ts';
import { AfterTriggerBeginQuery, AfterTriggerEndQuery, ExecARInsertTriggers, ExecASInsertTriggers, ExecBRInsertTriggers, ExecBSInsertTriggers, ExecIRInsertTriggers, MakeTransitionCaptureState } from './trigger.ts';
import { ExecInitExpr, ExecInitQual } from '../executor/execExpr.ts';
import { ExecInsertIndexTuples, ExecOpenIndices } from '../executor/execIndexing.ts';
import { CheckValidResultRel, ExecCloseRangeTableRelations, ExecCloseResultRelations, ExecConstraints, ExecPartitionCheck } from '../executor/execMain.ts';
import { ExecCleanupTupleRouting, ExecFindPartition, ExecSetupPartitionTupleRouting } from '../executor/execPartition.ts';
import { ExecDropSingleTupleTableSlot, ExecResetTupleTable, ExecStoreVirtualTuple } from '../executor/execTuples.ts';
import { CreateExecutorState, ExecGetRootToChildMap, ExecInitRangeTable, ExecInitResultRelation, FreeExecutorState, MakePerTupleExprContext } from '../executor/execUtils.ts';
import { ExecComputeStoredGenerated } from '../executor/nodeModifyTable.ts';
import { bms_make_singleton } from '../nodes/bitmapset.ts';
import { lappend, list_delete_first, list_free, list_member_int } from '../nodes/list.ts';
import { expression_planner } from '../optimizer/plan/planner.ts';
import { contain_volatile_functions, contain_volatile_functions_not_nextval } from '../optimizer/util/clauses.ts';
import { build_column_default } from '../rewrite/rewriteHandler.ts';
import { AllocateFile, ClosePipeStream, FreeFile, OpenPipeStream } from '../storage/file/fd.ts';
import { whereToSendOutput } from '../tcop/postgres.ts';
import { pgstat_progress_end_command, pgstat_progress_start_command, pgstat_progress_update_multi_param, pgstat_progress_update_param } from '../utils/activity/backend_progress.ts';
import { getTypeBinaryInputInfo, getTypeInputInfo } from '../utils/cache/lsyscache.ts';
import { DomainHasConstraints } from '../utils/cache/typcache.ts';
import { errcode, errcode_for_file_access, errcontext_msg, errdetail_internal, errhint, errmsg, errmsg_internal, errmsg_plural, error_context_stack, set_error_context_stack } from '../utils/error/elog.ts';
import { fmgr_info } from '../utils/fmgr/fmgr.ts';
import { GetDatabaseEncoding, pg_get_client_encoding, pg_mbcliplen } from '../utils/mb/mbutils.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset, pstrdup } from '../utils/mmgr/mcxt.ts';
import { ThereAreNoReadyPortals } from '../utils/mmgr/portalmem.ts';
import { InvalidateCatalogSnapshot, ThereAreNoPriorRegisteredSnapshots } from '../utils/time/snapmgr.ts';
import { pg_encoding_to_char_private } from '../../common/encnames.ts';
import { initStringInfo } from '../../common/stringinfo.ts';
import { wait_result_is_signal, wait_result_to_str } from '../../common/wait_error.ts';
import { TABLE_INSERT_FROZEN, TABLE_INSERT_SKIP_FSM } from '../../include/access/tableam.ts';
import { table_finish_bulk_insert, table_multi_insert, table_tuple_insert } from '../../include/access/tableam.inline.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { InvalidSubTransactionId } from '../../include/c.ts';
import { RELKIND_FOREIGN_TABLE, RELKIND_MATVIEW, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_SEQUENCE, RELKIND_VIEW } from '../../include/catalog/pg_class_d.ts';
import { COPY_FORMAT_BINARY, COPY_FORMAT_CSV, COPY_LOG_VERBOSITY_DEFAULT, COPY_ON_ERROR_IGNORE, COPY_ON_ERROR_SET_NULL, COPY_ON_ERROR_STOP } from '../../include/commands/copy.ts';
import { CopyFromRoutine } from '../../include/commands/copyapi.ts';
import { CIM_MULTI, CIM_MULTI_CONDITIONAL, CIM_SINGLE, COPY_CALLBACK, COPY_FILE, CopyFromStateData, EOL_UNKNOWN, INPUT_BUF_SIZE, RAW_BUF_SIZE } from '../../include/commands/copyfrom_internal.ts';
import { PROGRESS_COPY_BYTES_TOTAL, PROGRESS_COPY_COMMAND, PROGRESS_COPY_COMMAND_FROM, PROGRESS_COPY_TUPLES_EXCLUDED, PROGRESS_COPY_TUPLES_PROCESSED, PROGRESS_COPY_TUPLES_SKIPPED, PROGRESS_COPY_TYPE, PROGRESS_COPY_TYPE_CALLBACK, PROGRESS_COPY_TYPE_FILE, PROGRESS_COPY_TYPE_PIPE, PROGRESS_COPY_TYPE_PROGRAM } from '../../include/commands/progress.ts';
import { ExecQual } from '../../include/executor/executor.inline.ts';
import { ExecClearTuple, ExecCopySlot, ExecMaterializeSlot } from '../../include/executor/tuptable.inline.ts';
import { FmgrInfo } from '../../include/fmgr.ts';
import { PG_SQL_ASCII } from '../../include/mb/pg_wchar.ts';
import { ModifyTableState, ResultRelInfo } from '../../include/nodes/execnodes.ts';
import { ErrorSaveContext } from '../../include/nodes/miscnodes.ts';
import { CMD_INSERT, ONCONFLICT_NONE, T_ErrorSaveContext, T_ModifyTableState, T_ResultRelInfo } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { SIGPIPE, stat_ } from '../../include/system.ts';
import { DestRemote } from '../../include/tcop/dest.ts';
import { PROGRESS_COMMAND_COPY } from '../../include/utils/backend_progress.ts';
import { ErrorContextCallback } from '../../include/utils/elog.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Layout, Ptr, Struct, allocObjs, elemAt, fillAs, makeNode, memcpy, newArray, numbers, setArr, struct, subArr, toInt16, zeroArr } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import { fstat } from '../../runtime/io.ts';
import { errno, strcpy, strlen } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, palloc, pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import { fileno, stdin } from '../../runtime/stdio.ts';
import type { PartitionTupleRouting } from '../executor/execPartition.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { BulkInsertStateData } from '../../include/access/hio.ts';
import type { TupleConversionMap } from '../../include/access/tupconvert.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { CommandId } from '../../include/c.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { CopyFormatOptions, copy_data_source_cb } from '../../include/commands/copy.ts';
import type { CopyInsertMethod } from '../../include/commands/copyfrom_internal.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, ExprContext, ExprState } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Expr } from '../../include/nodes/primnodes.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export const MAX_COPY_DATA_DISPLAY = 100;
export const MAX_BUFFERED_TUPLES = 1000;
export const MAX_BUFFERED_BYTES = 65535;
export const MAX_PARTITION_BUFFERS = 32;

/** Stores multi-insert data related to a single relation in CopyFrom. */
export class CopyMultiInsertBuffer extends Struct {
  /** Array to store tuples */
  slots: Arr<TupleTableSlot> = newArray(1000, null);
  /** ResultRelInfo for 'relid' */
  resultRelInfo: ResultRelInfo = null;
  bistate: BulkInsertStateData = null;
  /** number of 'slots' containing tuples */
  nused: number = 0;
  linenos: Arr<bigint> = numbers(BigUint64Array, 1000);
  $copy(s: any): void { setArr(this.slots, s.slots, 1000); this.resultRelInfo = s.resultRelInfo; this.bistate = s.bistate; this.nused = s.nused; setArr(this.linenos, s.linenos, 1000); }
  $clear(): void { zeroArr(this.slots, "ptr", 1000, null); this.resultRelInfo = null; this.bistate = null; this.nused = 0; zeroArr(this.linenos, "u64", 1000, null); }
  static at(p: CopyMultiInsertBuffer, i: number): CopyMultiInsertBuffer { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16024;
  static $layout: Layout = [["slots", 0, "ptr[]", 1000], ["resultRelInfo", 8000, "ptr", 0], ["bistate", 8008, "ptr", 0], ["nused", 8016, "i32", 0], ["linenos", 8024, "u64[]", 1000]];
}

/**
 * Stores one or many CopyMultiInsertBuffers and details about the size and
 * number of tuples which are stored in them.  This allows multiple buffers to
 * exist at once when COPYing into a partitioned table.
 */
export class CopyMultiInsertInfo extends Struct {
  /** List of tracked CopyMultiInsertBuffers */
  multiInsertBuffers: List = null;
  /** number of tuples buffered over all buffers */
  bufferedTuples: number = 0;
  /** number of bytes from all buffered tuples */
  bufferedBytes: number = 0;
  /** Copy state for this CopyMultiInsertInfo */
  cstate: CopyFromStateData = null;
  /** Executor state used for COPY */
  estate: EState = null;
  /** Command Id used for COPY */
  mycid: CommandId = 0;
  /** table insert options */
  ti_options: number = 0;
  $copy(s: any): void { this.multiInsertBuffers = s.multiInsertBuffers; this.bufferedTuples = s.bufferedTuples; this.bufferedBytes = s.bufferedBytes; this.cstate = s.cstate; this.estate = s.estate; this.mycid = s.mycid; this.ti_options = s.ti_options; }
  $clear(): void { this.multiInsertBuffers = null; this.bufferedTuples = 0; this.bufferedBytes = 0; this.cstate = null; this.estate = null; this.mycid = 0; this.ti_options = 0; }
  static at(p: CopyMultiInsertInfo, i: number): CopyMultiInsertInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["multiInsertBuffers", 0, "ptr", 0], ["bufferedTuples", 8, "i32", 0], ["bufferedBytes", 12, "i32", 0], ["cstate", 16, "ptr", 0], ["estate", 24, "ptr", 0], ["mycid", 32, "u32", 0], ["ti_options", 36, "u32", 0]];
}

/** For error reports. */
const $c = 'copyfrom.c';

// No more than this many tuples per CopyMultiInsertBuffer
//
// Caution: Don't make this too big, as we could end up with this many
// CopyMultiInsertBuffer items stored in CopyMultiInsertInfo's
// multiInsertBuffers list.  Increasing this can cause quadratic growth in
// memory requirements during copies into partitioned tables with a large
// number of partitions.
// Flush buffers if there are >= this many bytes, as counted by the input
// size, of tuples stored.
// Trim the list of buffers back down to this number after flushing.  This
// must be >= 2.
// Stores multi-insert data related to a single relation in CopyFrom.
// Array to store tuples
// ResultRelInfo for 'relid'
// BulkInsertState for this rel if plain
// table; NULL if foreign table
// number of 'slots' containing tuples
// Line # of tuple in copy
// stream
// Stores one or many CopyMultiInsertBuffers and details about the size and
// number of tuples which are stored in them.  This allows multiple buffers to
// exist at once when COPYing into a partitioned table.
// List of tracked CopyMultiInsertBuffers
// number of tuples buffered over all buffers
// number of bytes from all buffered tuples
// Copy state for this CopyMultiInsertInfo
// Executor state used for COPY
// Command Id used for COPY
// table insert options
// non-export function prototypes
// Built-in format-specific routines. One-row callbacks are defined in
// copyfromparse.c.
// COPY FROM routines for built-in formats.
//
// CSV and text formats share the same TextLike routines except for the
// one-row callback.
// text format
export const CopyFromRoutineText: CopyFromRoutine = struct(CopyFromRoutine, { CopyFromInFunc: CopyFromTextLikeInFunc, CopyFromStart: CopyFromTextLikeStart, CopyFromOneRow: CopyFromTextOneRow, CopyFromEnd: CopyFromTextLikeEnd });

// CSV format
export const CopyFromRoutineCSV: CopyFromRoutine = struct(CopyFromRoutine, { CopyFromInFunc: CopyFromTextLikeInFunc, CopyFromStart: CopyFromTextLikeStart, CopyFromOneRow: CopyFromCSVOneRow, CopyFromEnd: CopyFromTextLikeEnd });

// binary format
export const CopyFromRoutineBinary: CopyFromRoutine = struct(CopyFromRoutine, { CopyFromInFunc: CopyFromBinaryInFunc, CopyFromStart: CopyFromBinaryStart, CopyFromOneRow: CopyFromBinaryOneRow, CopyFromEnd: CopyFromBinaryEnd });

/** Return a COPY FROM routine for the given options */
export function CopyFromGetRoutine(opts: CopyFormatOptions): CopyFromRoutine {
  if (opts.format === COPY_FORMAT_CSV) {
    return CopyFromRoutineCSV;
  } else if (opts.format === COPY_FORMAT_BINARY) {
    return CopyFromRoutineBinary;
  }
  // default is text
  return CopyFromRoutineText;
}

/** Implementation of the start callback for text and CSV formats */
export function CopyFromTextLikeStart(cstate: CopyFromStateData, tupDesc: TupleDescData): void {
  let attr_count: AttrNumber = 0;
  // If encoding conversion is needed, we need another buffer to hold the
  // converted input data.  Otherwise, we can just point input_buf to the
  // same buffer as raw_buf.
  if (cstate.need_transcoding) {
    cstate.input_buf = palloc(INPUT_BUF_SIZE + 1);
    cstate.input_buf_index = cstate.input_buf_len = 0;
  } else {
    cstate.input_buf = cstate.raw_buf;
  }
  cstate.input_reached_eof = false;
  initStringInfo(cstate.line_buf);
  // Create workspace for CopyReadAttributes results; used by CSV and text
  // format.
  attr_count = toInt16(list_length(cstate.attnumlist));
  cstate.max_fields = attr_count;
  cstate.raw_fields = newArray(attr_count, null);
}

/**
 * Implementation of the infunc callback for text and CSV formats. Assign
 * the input function data to the given *finfo.
 */
export function CopyFromTextLikeInFunc(cstate: CopyFromStateData, atttypid: Oid, finfo: FmgrInfo, typioparam: Arr<Oid>): void {
  const func_oid = [0];
  getTypeInputInfo(atttypid, func_oid, typioparam);
  fmgr_info(func_oid[0], finfo);
}

/** Implementation of the end callback for text and CSV formats */
export function CopyFromTextLikeEnd(cstate: CopyFromStateData): void {
  // nothing to do
}

/** Implementation of the start callback for binary format */
export function CopyFromBinaryStart(cstate: CopyFromStateData, tupDesc: TupleDescData): void {
  // Read and verify binary header
  ReceiveCopyBinaryHeader(cstate);
}

/**
 * Implementation of the infunc callback for binary format. Assign
 * the binary input function to the given *finfo.
 */
export function CopyFromBinaryInFunc(cstate: CopyFromStateData, atttypid: Oid, finfo: FmgrInfo, typioparam: Arr<Oid>): void {
  const func_oid = [0];
  getTypeBinaryInputInfo(atttypid, func_oid, typioparam);
  fmgr_info(func_oid[0], finfo);
}

/** Implementation of the end callback for binary format */
export function CopyFromBinaryEnd(cstate: CopyFromStateData): void {
  // nothing to do
}

/**
 * error context callback for COPY FROM
 *
 * The argument for the error context must be CopyFromState.
 */
export function CopyFromErrorCallback(arg: any): void {
  const cstate: CopyFromStateData = arg;
  if (cstate.relname_only) {
    errcontext_msg("COPY %s", cstate.cur_relname);
    return;
  }
  if (cstate.opts.format === COPY_FORMAT_BINARY) {
    // can't usefully display the data
    if (cstate.cur_attname) {
      errcontext_msg("COPY %s, line %lu, column %s", cstate.cur_relname, cstate.cur_lineno, cstate.cur_attname);
    } else {
      errcontext_msg("COPY %s, line %lu", cstate.cur_relname, cstate.cur_lineno);
    }
  } else {
    if (cstate.cur_attname !== null && cstate.cur_attval !== null) {
      // error is relevant to a particular column
      let attval: Ptr = null;
      attval = CopyLimitPrintoutLength(cstate.cur_attval);
      errcontext_msg("COPY %s, line %lu, column %s: \"%s\"", cstate.cur_relname, cstate.cur_lineno, cstate.cur_attname, attval);
      pfree(attval);
    } else if (cstate.cur_attname) {
      // error is relevant to a particular column, value is NULL
      errcontext_msg("COPY %s, line %lu, column %s: null input", cstate.cur_relname, cstate.cur_lineno, cstate.cur_attname);
    } else {
      // Error is relevant to a particular line.
      //
      // If line_buf still contains the correct line, print it.
      if (cstate.line_buf_valid) {
        let lineval: Ptr = null;
        lineval = CopyLimitPrintoutLength(cstate.line_buf.data);
        errcontext_msg("COPY %s, line %lu: \"%s\"", cstate.cur_relname, cstate.cur_lineno, lineval);
        pfree(lineval);
      } else {
        errcontext_msg("COPY %s, line %lu", cstate.cur_relname, cstate.cur_lineno);
      }
    }
  }
}

/**
 * Make sure we don't print an unreasonable amount of COPY data in a message.
 *
 * Returns a pstrdup'd copy of the input.
 */
export function CopyLimitPrintoutLength(str: Ptr): Ptr {
  const slen: number = strlen(str) | 0;
  let len: number = 0;
  let res: Ptr = null;
  // Fast path if definitely okay
  if (slen <= MAX_COPY_DATA_DISPLAY) {
    return pstrdup(str);
  }
  // Apply encoding-dependent truncation
  len = pg_mbcliplen(str, slen, MAX_COPY_DATA_DISPLAY);
  // Truncate, and add "..." to show we truncated the input.
  res = palloc(len + 4);
  memcpy(res, str, len);
  strcpy(res.$add(len), $("..."));
  return res;
}

/**
 * Allocate memory and initialize a new CopyMultiInsertBuffer for this
 * ResultRelInfo.
 */
export function CopyMultiInsertBufferInit(rri: ResultRelInfo): CopyMultiInsertBuffer {
  let buffer: CopyMultiInsertBuffer = null;
  buffer = new CopyMultiInsertBuffer();
  fillAs(buffer.slots, "ptr", 0, 8 * MAX_BUFFERED_TUPLES);
  buffer.resultRelInfo = rri;
  buffer.bistate = rri.ri_FdwRoutine === null ? GetBulkInsertState() : null;
  buffer.nused = 0;
  return buffer;
}

/** Make a new buffer for this ResultRelInfo. */
export function CopyMultiInsertInfoSetupBuffer(miinfo: CopyMultiInsertInfo, rri: ResultRelInfo): void {
  let buffer: CopyMultiInsertBuffer = null;
  buffer = CopyMultiInsertBufferInit(rri);
  // Setup back-link so we can easily find this buffer again
  rri.ri_CopyMultiInsertBuffer = buffer;
  // Record that we're tracking this buffer
  miinfo.multiInsertBuffers = lappend(miinfo.multiInsertBuffers, buffer);
}

/**
 * Initialize an already allocated CopyMultiInsertInfo.
 *
 * If rri is a non-partitioned table then a CopyMultiInsertBuffer is set up
 * for that table.
 */
export function CopyMultiInsertInfoInit(miinfo: CopyMultiInsertInfo, rri: ResultRelInfo, cstate: CopyFromStateData, estate: EState, mycid: CommandId, ti_options: number): void {
  miinfo.multiInsertBuffers = null;
  miinfo.bufferedTuples = 0;
  miinfo.bufferedBytes = 0;
  miinfo.cstate = cstate;
  miinfo.estate = estate;
  miinfo.mycid = mycid;
  miinfo.ti_options = ti_options;
  // Only setup the buffer when not dealing with a partitioned table.
  // Buffers for partitioned tables will just be setup when we need to send
  // tuples their way for the first time.
  if (rri.ri_RelationDesc.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE) {
    CopyMultiInsertInfoSetupBuffer(miinfo, rri);
  }
}

/** Returns true if the buffers are full */
export function CopyMultiInsertInfoIsFull(miinfo: CopyMultiInsertInfo): boolean {
  if (miinfo.bufferedTuples >= MAX_BUFFERED_TUPLES || miinfo.bufferedBytes >= MAX_BUFFERED_BYTES) {
    return true;
  }
  return false;
}

/** Returns true if we have no buffered tuples */
export function CopyMultiInsertInfoIsEmpty(miinfo: CopyMultiInsertInfo): boolean {
  return miinfo.bufferedTuples === 0;
}

/** Write the tuples stored in 'buffer' out to the table. */
export function CopyMultiInsertBufferFlush(miinfo: CopyMultiInsertInfo, buffer: CopyMultiInsertBuffer, processed: Arr<bigint>): void {
  const cstate: CopyFromStateData = miinfo.cstate;
  const estate: EState = miinfo.estate;
  const nused: number = buffer.nused;
  const resultRelInfo: ResultRelInfo = buffer.resultRelInfo;
  const slots: Arr<TupleTableSlot> = buffer.slots;
  let i: number = 0;
  if (resultRelInfo.ri_FdwRoutine) {
    const batch_size: number = resultRelInfo.ri_BatchSize;
    let sent: number = 0;
    // Ensure that the FDW supports batching and it's enabled
    // We suppress error context information other than the relation name,
    // if one of the operations below fails.
    cstate.relname_only = true;
    while (sent < nused) {
      const size: number = batch_size < nused - sent ? batch_size : nused - sent;
      const inserted = [size];
      let rslots: Arr<TupleTableSlot> = null;
      // insert into foreign table: let the FDW do it
      rslots = resultRelInfo.ri_FdwRoutine.ExecForeignBatchInsert(estate, resultRelInfo, subArr(slots, sent), null, inserted);
      // XXX See the comment in ExecBatchInsert()
      inserted[0] = inserted[0] < size ? inserted[0] : size;
      sent += size;
      // No need to do anything if there are no inserted rows
      if (inserted[0] <= 0) {
        continue;
      }
      // Triggers on foreign tables should not have transition tables
      // Run AFTER ROW INSERT triggers
      if (resultRelInfo.ri_TrigDesc !== null && resultRelInfo.ri_TrigDesc.trig_insert_after_row) {
        const relid: Oid = resultRelInfo.ri_RelationDesc.rd_id;
        for (i = 0; i < inserted[0]; i++) {
          const slot: TupleTableSlot = rslots[i];
          // AFTER ROW Triggers might reference the tableoid column,
          // so (re-)initialize tts_tableOid before evaluating them.
          slot.tts_tableOid = relid;
          ExecARInsertTriggers(estate, resultRelInfo, slot, null, cstate.transition_capture);
        }
      }
      // Update the row counter and progress of the COPY command
      processed[0] = BigInt.asIntN(64, processed[0] + BigInt(inserted[0]));
      pgstat_progress_update_param(PROGRESS_COPY_TUPLES_PROCESSED, processed[0]);
    }
    for (i = 0; i < nused; i++) {
      ExecClearTuple(slots[i]);
    }
    // reset relname_only
    cstate.relname_only = false;
  } else {
    const mycid: CommandId = miinfo.mycid;
    const ti_options: number = miinfo.ti_options;
    const line_buf_valid: boolean = cstate.line_buf_valid;
    const save_cur_lineno: bigint = cstate.cur_lineno;
    let oldcontext: MemoryContextData = null;
    // Print error context information correctly, if one of the operations
    // below fails.
    cstate.line_buf_valid = false;
    // table_multi_insert may leak memory, so switch to short-lived memory
    // context before calling it.
    oldcontext = MemoryContextSwitchTo((estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
    table_multi_insert(resultRelInfo.ri_RelationDesc, slots, nused, mycid, ti_options, buffer.bistate);
    MemoryContextSwitchTo(oldcontext);
    for (i = 0; i < nused; i++) {
      // If there are any indexes, update them for all the inserted
      // tuples, and run AFTER ROW INSERT triggers.
      if (resultRelInfo.ri_NumIndices > 0) {
        let recheckIndexes: List = null;
        cstate.cur_lineno = buffer.linenos[i];
        recheckIndexes = ExecInsertIndexTuples(resultRelInfo, estate, 0, buffer.slots[i], null, null);
        ExecARInsertTriggers(estate, resultRelInfo, slots[i], recheckIndexes, cstate.transition_capture);
        list_free(recheckIndexes);
      // There's no indexes, but see if we need to run AFTER ROW INSERT
      // triggers anyway.
      } else if (resultRelInfo.ri_TrigDesc !== null && (resultRelInfo.ri_TrigDesc.trig_insert_after_row || resultRelInfo.ri_TrigDesc.trig_insert_new_table)) {
        cstate.cur_lineno = buffer.linenos[i];
        ExecARInsertTriggers(estate, resultRelInfo, slots[i], null, cstate.transition_capture);
      }
      ExecClearTuple(slots[i]);
    }
    // Update the row counter and progress of the COPY command
    processed[0] = BigInt.asIntN(64, processed[0] + BigInt(nused));
    pgstat_progress_update_param(PROGRESS_COPY_TUPLES_PROCESSED, processed[0]);
    // reset cur_lineno and line_buf_valid to what they were
    cstate.line_buf_valid = line_buf_valid;
    cstate.cur_lineno = save_cur_lineno;
  }
  // Mark that all slots are free
  buffer.nused = 0;
}

/**
 * Drop used slots and free member for this buffer.
 *
 * The buffer must be flushed before cleanup.
 */
export function CopyMultiInsertBufferCleanup(miinfo: CopyMultiInsertInfo, buffer: CopyMultiInsertBuffer): void {
  const resultRelInfo: ResultRelInfo = buffer.resultRelInfo;
  let i: number = 0;
  // Ensure buffer was flushed
  // Remove back-link to ourself
  resultRelInfo.ri_CopyMultiInsertBuffer = null;
  if (resultRelInfo.ri_FdwRoutine === null) {
    FreeBulkInsertState(buffer.bistate);
  } else {
  }
  // Since we only create slots on demand, just drop the non-null ones.
  for (i = 0; i < MAX_BUFFERED_TUPLES && buffer.slots[i] !== null; i++) {
    ExecDropSingleTupleTableSlot(buffer.slots[i]);
  }
  if (resultRelInfo.ri_FdwRoutine === null) {
    table_finish_bulk_insert(resultRelInfo.ri_RelationDesc, miinfo.ti_options);
  }
  pfree(buffer);
}

/**
 * Write out all stored tuples in all buffers out to the tables.
 *
 * Once flushed we also trim the tracked buffers list down to size by removing
 * the buffers created earliest first.
 *
 * Callers should pass 'curr_rri' as the ResultRelInfo that's currently being
 * used.  When cleaning up old buffers we'll never remove the one for
 * 'curr_rri'.
 */
export function CopyMultiInsertInfoFlush(miinfo: CopyMultiInsertInfo, curr_rri: ResultRelInfo, processed: Arr<bigint>): void {
  let lc: ListCell = null;
  for (let lc__state = { l: miinfo.multiInsertBuffers, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const buffer: CopyMultiInsertBuffer = lc.ptr_value;
    CopyMultiInsertBufferFlush(miinfo, buffer, processed);
  }
  miinfo.bufferedTuples = 0;
  miinfo.bufferedBytes = 0;
  // Trim the list of tracked buffers down if it exceeds the limit.  Here we
  // remove buffers starting with the ones we created first.  It seems less
  // likely that these older ones will be needed than the ones that were
  // just created.
  while (list_length(miinfo.multiInsertBuffers) > MAX_PARTITION_BUFFERS) {
    let buffer: CopyMultiInsertBuffer = null;
    buffer = list_nth_cell(miinfo.multiInsertBuffers, 0).ptr_value;
    // We never want to remove the buffer that's currently being used, so
    // if we happen to find that then move it to the end of the list.
    if (buffer.resultRelInfo === curr_rri) {
      // The code below would misbehave if we were trying to reduce the
      // list to less than two items.
      miinfo.multiInsertBuffers = list_delete_first(miinfo.multiInsertBuffers);
      miinfo.multiInsertBuffers = lappend(miinfo.multiInsertBuffers, buffer);
      buffer = list_nth_cell(miinfo.multiInsertBuffers, 0).ptr_value;
    }
    CopyMultiInsertBufferCleanup(miinfo, buffer);
    miinfo.multiInsertBuffers = list_delete_first(miinfo.multiInsertBuffers);
  }
}

/** Cleanup allocated buffers and free memory */
export function CopyMultiInsertInfoCleanup(miinfo: CopyMultiInsertInfo): void {
  let lc: ListCell = null;
  for (let lc__state = { l: miinfo.multiInsertBuffers, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    CopyMultiInsertBufferCleanup(miinfo, lc.ptr_value);
  }
  list_free(miinfo.multiInsertBuffers);
}

/**
 * Get the next TupleTableSlot that the next tuple should be stored in.
 *
 * Callers must ensure that the buffer is not full.
 *
 * Note: 'miinfo' is unused but has been included for consistency with the
 * other functions in this area.
 */
export function CopyMultiInsertInfoNextFreeSlot(miinfo: CopyMultiInsertInfo, rri: ResultRelInfo): TupleTableSlot {
  const buffer: CopyMultiInsertBuffer = rri.ri_CopyMultiInsertBuffer;
  let nused: number = 0;
  nused = buffer.nused;
  if (buffer.slots[nused] === null) {
    buffer.slots[nused] = table_slot_create(rri.ri_RelationDesc, null);
  }
  return buffer.slots[nused];
}

/**
 * Record the previously reserved TupleTableSlot that was reserved by
 * CopyMultiInsertInfoNextFreeSlot as being consumed.
 */
export function CopyMultiInsertInfoStore(miinfo: CopyMultiInsertInfo, rri: ResultRelInfo, slot: TupleTableSlot, tuplen: number, lineno: bigint): void {
  const buffer: CopyMultiInsertBuffer = rri.ri_CopyMultiInsertBuffer;
  // Store the line number so we can properly report any errors later
  buffer.linenos[buffer.nused] = lineno;
  // Record this slot as being used
  buffer.nused++;
  // Update how many tuples are stored and their size
  miinfo.bufferedTuples++;
  miinfo.bufferedBytes += tuplen;
}

/** Copy FROM file to relation. */
export function CopyFrom(cstate: CopyFromStateData): bigint {
  let resultRelInfo: ResultRelInfo = null;
  let target_resultRelInfo: ResultRelInfo = null;
  let prevResultRelInfo: ResultRelInfo = null;
  const estate: EState = CreateExecutorState(); // for ExecConstraints()
  let mtstate: ModifyTableState = null;
  let econtext: ExprContext = null;
  let singleslot: TupleTableSlot = null;
  const oldcontext: MemoryContextData = CurrentMemoryContext;
  let proute: PartitionTupleRouting = null;
  const mycid: CommandId = GetCurrentCommandId(true);
  let ti_options: number = 0; // start with default options for insert
  let bistate: BulkInsertStateData = null;
  let insertMethod: CopyInsertMethod = 0;
  // pacify compiler
  const processed = [0n];
  let excluded: bigint = 0n;
  let has_before_insert_row_trig: boolean = false;
  let has_instead_insert_row_trig: boolean = false;
  let leafpart_use_multi_insert: boolean = false;
  if (cstate.opts.on_error !== COPY_ON_ERROR_STOP) {
  }
  // The target must be a plain, foreign, or partitioned relation, or have
  // an INSTEAD OF INSERT row trigger.  (Currently, such triggers are only
  // allowed on views, so we only hint about them in the view case.)
  if (cstate.rel.rd_rel.relkind !== RELKIND_RELATION && cstate.rel.rd_rel.relkind !== RELKIND_FOREIGN_TABLE && cstate.rel.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE && !(cstate.rel.trigdesc !== null && cstate.rel.trigdesc.trig_insert_instead_row)) {
    if (cstate.rel.rd_rel.relkind === RELKIND_VIEW) {
      throw ereport(21, $c, 826, 'CopyFrom')(errcode(151027844), errmsg("cannot copy to view \"%s\"", cstate.rel.rd_rel.relname.data), errhint("To enable copying to a view, provide an INSTEAD OF INSERT trigger."));
    } else if (cstate.rel.rd_rel.relkind === RELKIND_MATVIEW) {
      throw ereport(21, $c, 832, 'CopyFrom')(errcode(151027844), errmsg("cannot copy to materialized view \"%s\"", cstate.rel.rd_rel.relname.data));
    } else if (cstate.rel.rd_rel.relkind === RELKIND_SEQUENCE) {
      throw ereport(21, $c, 837, 'CopyFrom')(errcode(151027844), errmsg("cannot copy to sequence \"%s\"", cstate.rel.rd_rel.relname.data));
    } else {
      throw ereport(21, $c, 842, 'CopyFrom')(errcode(151027844), errmsg("cannot copy to non-table relation \"%s\"", cstate.rel.rd_rel.relname.data));
    }
  }
  // If the target file is new-in-transaction, we assume that checking FSM
  // for free space is a waste of time.  This could possibly be wrong, but
  // it's unlikely.
  if ((cstate.rel.rd_rel.relkind === 114 /* 'r' */ || cstate.rel.rd_rel.relkind === 105 /* 'i' */ || cstate.rel.rd_rel.relkind === 83 /* 'S' */ || cstate.rel.rd_rel.relkind === 116 /* 't' */ || cstate.rel.rd_rel.relkind === 109 /* 'm' */) && (cstate.rel.rd_createSubid !== InvalidSubTransactionId || cstate.rel.rd_firstRelfilelocatorSubid !== InvalidSubTransactionId)) {
    ti_options = (ti_options | TABLE_INSERT_SKIP_FSM) >>> 0;
  }
  // Optimize if new relation storage was created in this subxact or one of
  // its committed children and we won't see those rows later as part of an
  // earlier scan or command. The subxact test ensures that if this subxact
  // aborts then the frozen rows won't be visible after xact cleanup.  Note
  // that the stronger test of exactly which subtransaction created it is
  // crucial for correctness of this optimization. The test for an earlier
  // scan or command tolerates false negatives. FREEZE causes other sessions
  // to see rows they would not see under MVCC, and a false negative merely
  // spreads that anomaly to the current session.
  if (cstate.opts.freeze) {
    // We currently disallow COPY FREEZE on partitioned tables.  The
    // reason for this is that we've simply not yet opened the partitions
    // to determine if the optimization can be applied to them.  We could
    // go and open them all here, but doing so may be quite a costly
    // overhead for small copies.  In any case, we may just end up routing
    // tuples to a small number of partitions.  It seems better just to
    // raise an ERROR for partitioned tables.
    if (cstate.rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
      throw ereport(21, $c, 882, 'CopyFrom')(errcode(1088), errmsg("cannot perform COPY FREEZE on a partitioned table"));
    }
    // There's currently no support for COPY FREEZE on foreign tables.
    if (cstate.rel.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
      throw ereport(21, $c, 889, 'CopyFrom')(errcode(1088), errmsg("cannot perform COPY FREEZE on a foreign table"));
    }
    // Tolerate one registration for the benefit of FirstXactSnapshot.
    // Scan-bearing queries generally create at least two registrations,
    // though relying on that is fragile, as is ignoring ActiveSnapshot.
    // Clear CatalogSnapshot to avoid counting its registration.  We'll
    // still detect ongoing catalog scans, each of which separately
    // registers the snapshot it uses.
    InvalidateCatalogSnapshot();
    if (!ThereAreNoPriorRegisteredSnapshots() || !ThereAreNoReadyPortals()) {
      throw ereport(21, $c, 903, 'CopyFrom')(errcode(322), errmsg("cannot perform COPY FREEZE because of prior transaction activity"));
    }
    if (cstate.rel.rd_createSubid !== GetCurrentSubTransactionId() && cstate.rel.rd_newRelfilelocatorSubid !== GetCurrentSubTransactionId()) {
      throw ereport(21, $c, 909, 'CopyFrom')(errcode(325), errmsg("cannot perform COPY FREEZE because the table was not created or truncated in the current subtransaction"));
    }
    ti_options = (ti_options | TABLE_INSERT_FROZEN) >>> 0;
  }
  // We need a ResultRelInfo so we can use the regular executor's
  // index-entry-making machinery.  (There used to be a huge amount of code
  // here that basically duplicated execUtils.c ...)
  ExecInitRangeTable(estate, cstate.range_table, cstate.rteperminfos, bms_make_singleton(1));
  resultRelInfo = target_resultRelInfo = makeNode(ResultRelInfo, T_ResultRelInfo);
  ExecInitResultRelation(estate, resultRelInfo, 1);
  // Verify the named relation is a valid target for INSERT
  CheckValidResultRel(resultRelInfo, CMD_INSERT, ONCONFLICT_NONE, null);
  ExecOpenIndices(resultRelInfo, false);
  // Set up a ModifyTableState so we can let FDW(s) init themselves for
  // foreign-table result relation(s).
  mtstate = makeNode(ModifyTableState, T_ModifyTableState);
  mtstate.plan = null;
  mtstate.state = estate;
  mtstate.operation = CMD_INSERT;
  mtstate.mt_nrels = 1;
  mtstate.resultRelInfo = resultRelInfo;
  mtstate.rootResultRelInfo = resultRelInfo;
  if (resultRelInfo.ri_FdwRoutine !== null && resultRelInfo.ri_FdwRoutine.BeginForeignInsert !== null) {
    resultRelInfo.ri_FdwRoutine.BeginForeignInsert(mtstate, resultRelInfo);
  }
  // Also, if the named relation is a foreign table, determine if the FDW
  // supports batch insert and determine the batch size (a FDW may support
  // batching, but it may be disabled for the server/table).
  //
  // If the FDW does not support batching, we set the batch size to 1.
  if (resultRelInfo.ri_FdwRoutine !== null && resultRelInfo.ri_FdwRoutine.GetForeignModifyBatchSize !== null && resultRelInfo.ri_FdwRoutine.ExecForeignBatchInsert !== null) {
    resultRelInfo.ri_BatchSize = resultRelInfo.ri_FdwRoutine.GetForeignModifyBatchSize(resultRelInfo);
  } else {
    resultRelInfo.ri_BatchSize = 1;
  }
  // Prepare to catch AFTER triggers.
  AfterTriggerBeginQuery();
  // If there are any triggers with transition tables on the named relation,
  // we need to be prepared to capture transition tuples.
  //
  // Because partition tuple routing would like to know about whether
  // transition capture is active, we also set it in mtstate, which is
  // passed to ExecFindPartition() below.
  cstate.transition_capture = mtstate.mt_transition_capture = MakeTransitionCaptureState(cstate.rel.trigdesc, cstate.rel.rd_id, CMD_INSERT);
  // If the named relation is a partitioned table, initialize state for
  // CopyFrom tuple routing.
  if (cstate.rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    proute = ExecSetupPartitionTupleRouting(estate, cstate.rel);
  }
  if (cstate.whereClause) {
    cstate.qualexpr = ExecInitQual(cstate.whereClause as any as List, mtstate);
  }
  const multiInsertInfo = new CopyMultiInsertInfo();
  // It's generally more efficient to prepare a bunch of tuples for
  // insertion, and insert them in one
  // table_multi_insert()/ExecForeignBatchInsert() call, than call
  // table_tuple_insert()/ExecForeignInsert() separately for every tuple.
  // However, there are a number of reasons why we might not be able to do
  // this.  These are explained below.
  if (resultRelInfo.ri_TrigDesc !== null && (resultRelInfo.ri_TrigDesc.trig_insert_before_row || resultRelInfo.ri_TrigDesc.trig_insert_instead_row)) {
    // Can't support multi-inserts when there are any BEFORE/INSTEAD OF
    // triggers on the table. Such triggers might query the table we're
    // inserting into and act differently if the tuples that have already
    // been processed and prepared for insertion are not there.
    insertMethod = CIM_SINGLE;
  } else if (resultRelInfo.ri_FdwRoutine !== null && resultRelInfo.ri_BatchSize === 1) {
    // Can't support multi-inserts to a foreign table if the FDW does not
    // support batching, or it's disabled for the server or foreign table.
    insertMethod = CIM_SINGLE;
  } else if (proute !== null && resultRelInfo.ri_TrigDesc !== null && resultRelInfo.ri_TrigDesc.trig_insert_new_table) {
    // For partitioned tables we can't support multi-inserts when there
    // are any statement level insert triggers. It might be possible to
    // allow partitioned tables with such triggers in the future, but for
    // now, CopyMultiInsertInfoFlush expects that any after row insert and
    // statement level insert triggers are on the same relation.
    insertMethod = CIM_SINGLE;
  } else if (cstate.volatile_defexprs) {
    // Can't support multi-inserts if there are any volatile default
    // expressions in the table.  Similarly to the trigger case above,
    // such expressions may query the table we're inserting into.
    //
    // Note: It does not matter if any partitions have any volatile
    // default expressions as we use the defaults from the target of the
    // COPY command.
    insertMethod = CIM_SINGLE;
  } else if (contain_volatile_functions(cstate.whereClause)) {
    // Can't support multi-inserts if there are any volatile function
    // expressions in WHERE clause.  Similarly to the trigger case above,
    // such expressions may query the table we're inserting into.
    //
    // Note: the whereClause was already preprocessed in DoCopy(), so it's
    // okay to use contain_volatile_functions() directly.
    insertMethod = CIM_SINGLE;
  } else {
    // For partitioned tables, we may still be able to perform bulk
    // inserts.  However, the possibility of this depends on which types
    // of triggers exist on the partition.  We must disable bulk inserts
    // if the partition is a foreign table that can't use batching or it
    // has any before row insert or insert instead triggers (same as we
    // checked above for the parent table).  Since the partition's
    // resultRelInfos are initialized only when we actually need to insert
    // the first tuple into them, we must have the intermediate insert
    // method of CIM_MULTI_CONDITIONAL to flag that we must later
    // determine if we can use bulk-inserts for the partition being
    // inserted into.
    if (proute) {
      insertMethod = CIM_MULTI_CONDITIONAL;
    } else {
      insertMethod = CIM_MULTI;
    }
    CopyMultiInsertInfoInit(multiInsertInfo, resultRelInfo, cstate, estate, mycid, ti_options);
  }
  // If not using batch mode (which allocates slots as needed) set up a
  // tuple slot too. When inserting into a partitioned table, we also need
  // one, even if we might batch insert, to read the tuple in the root
  // partition's form.
  if (insertMethod === CIM_SINGLE || insertMethod === CIM_MULTI_CONDITIONAL) {
    singleslot = table_slot_create(resultRelInfo.ri_RelationDesc, estate.es_tupleTable$);
    bistate = GetBulkInsertState();
  }
  has_before_insert_row_trig = resultRelInfo.ri_TrigDesc !== null && resultRelInfo.ri_TrigDesc.trig_insert_before_row;
  has_instead_insert_row_trig = resultRelInfo.ri_TrigDesc !== null && resultRelInfo.ri_TrigDesc.trig_insert_instead_row;
  // Check BEFORE STATEMENT insertion triggers. It's debatable whether we
  // should do this for COPY, since it's not really an "INSERT" statement as
  // such. However, executing these triggers maintains consistency with the
  // EACH ROW triggers that we already fire on COPY.
  ExecBSInsertTriggers(estate, resultRelInfo);
  econtext = estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate);
  const errcallback = new ErrorContextCallback();
  // Set up callback to identify error line number
  errcallback.callback = CopyFromErrorCallback;
  errcallback.arg = cstate;
  errcallback.previous = error_context_stack;
  set_error_context_stack(errcallback);
  for (;;) {
    let myslot: TupleTableSlot = null;
    let skip_tuple: boolean = false;
    CHECK_FOR_INTERRUPTS();
    // Reset the per-tuple exprcontext. We do this after every tuple, to
    // clean-up after expression evaluations etc.
    if (estate.es_per_tuple_exprcontext) {
      MemoryContextReset(estate.es_per_tuple_exprcontext.ecxt_per_tuple_memory);
    }
    // select slot to (initially) load row into
    if (insertMethod === CIM_SINGLE || proute !== null) {
      myslot = singleslot;
    } else {
      myslot = CopyMultiInsertInfoNextFreeSlot(multiInsertInfo, resultRelInfo);
    }
    // Switch to per-tuple context before calling NextCopyFrom, which does
    // evaluate default expressions etc. and requires per-tuple context.
    MemoryContextSwitchTo((estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
    ExecClearTuple(myslot);
    // Directly store the values/nulls array in the slot
    if (!NextCopyFrom(cstate, econtext, myslot.tts_values, myslot.tts_isnull)) {
      break;
    }
    if (cstate.opts.on_error === COPY_ON_ERROR_IGNORE && cstate.escontext.error_occurred) {
      // Soft error occurred, skip this tuple and just make
      // ErrorSaveContext ready for the next NextCopyFrom. Since we
      // don't set details_wanted and error_data is not to be filled,
      // just resetting error_occurred is enough.
      cstate.escontext.error_occurred = false;
      // Report that this tuple was skipped by the ON_ERROR clause
      pgstat_progress_update_param(PROGRESS_COPY_TUPLES_SKIPPED, BigInt.asIntN(64, cstate.num_errors));
      if (cstate.opts.reject_limit > 0n && cstate.num_errors > BigInt.asUintN(64, cstate.opts.reject_limit)) {
        throw ereport(21, $c, 1174, 'CopyFrom')(errcode(33685634), errmsg("skipped more than REJECT_LIMIT (%ld) rows due to data type incompatibility", cstate.opts.reject_limit));
      }
      // Repeat NextCopyFrom() until no soft error occurs
      continue;
    }
    ExecStoreVirtualTuple(myslot);
    // Constraints and where clause might reference the tableoid column,
    // so (re-)initialize tts_tableOid before evaluating them.
    myslot.tts_tableOid = target_resultRelInfo.ri_RelationDesc.rd_id;
    // Triggers and stuff need to be invoked in query context.
    MemoryContextSwitchTo(oldcontext);
    if (cstate.whereClause) {
      econtext.ecxt_scantuple = myslot;
      // Skip items that don't match COPY's WHERE clause
      if (!ExecQual(cstate.qualexpr, econtext)) {
        // Report that this tuple was filtered out by the WHERE
        // clause.
        pgstat_progress_update_param(PROGRESS_COPY_TUPLES_EXCLUDED, ++excluded);
        continue;
      }
    }
    // Determine the partition to insert the tuple into
    if (proute) {
      let map: TupleConversionMap = null;
      // Attempt to find a partition suitable for this tuple.
      // ExecFindPartition() will raise an error if none can be found or
      // if the found partition is not suitable for INSERTs.
      resultRelInfo = ExecFindPartition(mtstate, target_resultRelInfo, proute, myslot, estate);
      if (prevResultRelInfo !== resultRelInfo) {
        // Determine which triggers exist on this partition
        has_before_insert_row_trig = resultRelInfo.ri_TrigDesc !== null && resultRelInfo.ri_TrigDesc.trig_insert_before_row;
        has_instead_insert_row_trig = resultRelInfo.ri_TrigDesc !== null && resultRelInfo.ri_TrigDesc.trig_insert_instead_row;
        // Disable multi-inserts when the partition has BEFORE/INSTEAD
        // OF triggers, or if the partition is a foreign table that
        // can't use batching.
        leafpart_use_multi_insert = insertMethod === CIM_MULTI_CONDITIONAL && !has_before_insert_row_trig && !has_instead_insert_row_trig && (resultRelInfo.ri_FdwRoutine === null || resultRelInfo.ri_BatchSize > 1);
        // Set the multi-insert buffer to use for this partition.
        if (leafpart_use_multi_insert) {
          if (resultRelInfo.ri_CopyMultiInsertBuffer === null) {
            CopyMultiInsertInfoSetupBuffer(multiInsertInfo, resultRelInfo);
          }
        } else if (insertMethod === CIM_MULTI_CONDITIONAL && !CopyMultiInsertInfoIsEmpty(multiInsertInfo)) {
          // Flush pending inserts if this partition can't use
          // batching, so rows are visible to triggers etc.
          CopyMultiInsertInfoFlush(multiInsertInfo, resultRelInfo, processed);
        }
        if (bistate !== null) {
          ReleaseBulkInsertStatePin(bistate);
        }
        prevResultRelInfo = resultRelInfo;
      }
      // If we're capturing transition tuples, we might need to convert
      // from the partition rowtype to root rowtype. But if there are no
      // BEFORE triggers on the partition that could change the tuple,
      // we can just remember the original unconverted tuple to avoid a
      // needless round trip conversion.
      if (cstate.transition_capture !== null) {
        cstate.transition_capture.tcs_original_insert_tuple = !has_before_insert_row_trig ? myslot : null;
      }
      // We might need to convert from the root rowtype to the partition
      // rowtype.
      map = ExecGetRootToChildMap(resultRelInfo, estate);
      if (insertMethod === CIM_SINGLE || !leafpart_use_multi_insert) {
        // non batch insert
        if (map !== null) {
          let new_slot: TupleTableSlot = null;
          new_slot = resultRelInfo.ri_PartitionTupleSlot;
          myslot = execute_attr_map_slot(map.attrMap, myslot, new_slot);
        }
      } else {
        // Prepare to queue up tuple for later batch insert into
        // current partition.
        let batchslot: TupleTableSlot = null;
        // no other path available for partitioned table
        batchslot = CopyMultiInsertInfoNextFreeSlot(multiInsertInfo, resultRelInfo);
        if (map !== null) {
          myslot = execute_attr_map_slot(map.attrMap, myslot, batchslot);
        } else {
          // This looks more expensive than it is (Believe me, I
          // optimized it away. Twice.). The input is in virtual
          // form, and we'll materialize the slot below - for most
          // slot types the copy performs the work materialization
          // would later require anyway.
          ExecCopySlot(batchslot, myslot);
          myslot = batchslot;
        }
      }
      // ensure that triggers etc see the right relation
      myslot.tts_tableOid = resultRelInfo.ri_RelationDesc.rd_id;
    }
    skip_tuple = false;
    // BEFORE ROW INSERT Triggers
    if (has_before_insert_row_trig) {
      if (!ExecBRInsertTriggers(estate, resultRelInfo, myslot)) {
        skip_tuple = true; // "do nothing"
      }
    }
    if (!skip_tuple) {
      // If there is an INSTEAD OF INSERT ROW trigger, let it handle the
      // tuple.  Otherwise, proceed with inserting the tuple into the
      // table or foreign table.
      if (has_instead_insert_row_trig) {
        ExecIRInsertTriggers(estate, resultRelInfo, myslot);
      } else {
        // Compute stored generated columns
        if (resultRelInfo.ri_RelationDesc.rd_att.constr !== null && resultRelInfo.ri_RelationDesc.rd_att.constr.has_generated_stored) {
          ExecComputeStoredGenerated(resultRelInfo, estate, myslot, CMD_INSERT);
        }
        // If the target is a plain table, check the constraints of
        // the tuple.
        if (resultRelInfo.ri_FdwRoutine === null && resultRelInfo.ri_RelationDesc.rd_att.constr !== null) {
          ExecConstraints(resultRelInfo, myslot, estate);
        }
        // Also check the tuple against the partition constraint, if
        // there is one; except that if we got here via tuple-routing,
        // we don't need to if there's no BR trigger defined on the
        // partition.
        if (resultRelInfo.ri_RelationDesc.rd_rel.relispartition && (proute === null || has_before_insert_row_trig)) {
          ExecPartitionCheck(resultRelInfo, myslot, estate, true);
        }
        // Store the slot in the multi-insert buffer, when enabled.
        if (insertMethod === CIM_MULTI || leafpart_use_multi_insert) {
          // The slot previously might point into the per-tuple
          // context. For batching it needs to be longer lived.
          ExecMaterializeSlot(myslot);
          // Add this tuple to the tuple buffer
          CopyMultiInsertInfoStore(multiInsertInfo, resultRelInfo, myslot, cstate.line_buf.len, cstate.cur_lineno);
          // If enough inserts have queued up, then flush all
          // buffers out to their tables.
          if (CopyMultiInsertInfoIsFull(multiInsertInfo)) {
            CopyMultiInsertInfoFlush(multiInsertInfo, resultRelInfo, processed);
          }
          // We delay updating the row counter and progress of the
          // COPY command until after writing the tuples stored in
          // the buffer out to the table, as in single insert mode.
          // See CopyMultiInsertBufferFlush().
          continue;
          // next tuple please
        } else {
          let recheckIndexes: List = null;
          // OK, store the tuple
          if (resultRelInfo.ri_FdwRoutine !== null) {
            myslot = resultRelInfo.ri_FdwRoutine.ExecForeignInsert(estate, resultRelInfo, myslot, null);
            if (myslot === null) {
              // "do nothing"
              continue;
            }
            // next tuple please
            // AFTER ROW Triggers might reference the tableoid
            // column, so (re-)initialize tts_tableOid before
            // evaluating them.
            myslot.tts_tableOid = resultRelInfo.ri_RelationDesc.rd_id;
          } else {
            // OK, store the tuple and create index entries for it
            table_tuple_insert(resultRelInfo.ri_RelationDesc, myslot, mycid, ti_options, bistate);
            if (resultRelInfo.ri_NumIndices > 0) {
              recheckIndexes = ExecInsertIndexTuples(resultRelInfo, estate, 0, myslot, null, null);
            }
          }
          // AFTER ROW INSERT Triggers
          ExecARInsertTriggers(estate, resultRelInfo, myslot, recheckIndexes, cstate.transition_capture);
          list_free(recheckIndexes);
        }
      }
      // We count only tuples not suppressed by a BEFORE INSERT trigger
      // or FDW; this is the same definition used by nodeModifyTable.c
      // for counting tuples inserted by an INSERT command.  Update
      // progress of the COPY command as well.
      pgstat_progress_update_param(PROGRESS_COPY_TUPLES_PROCESSED, ++processed[0]);
    }
  }
  // Flush any remaining buffered tuples
  if (insertMethod !== CIM_SINGLE) {
    if (!CopyMultiInsertInfoIsEmpty(multiInsertInfo)) {
      CopyMultiInsertInfoFlush(multiInsertInfo, null, processed);
    }
  }
  // Done, clean up
  set_error_context_stack(errcallback.previous);
  if (cstate.num_errors > 0n && (cstate.opts.log_verbosity | 0) >= COPY_LOG_VERBOSITY_DEFAULT) {
    if (cstate.opts.on_error === COPY_ON_ERROR_IGNORE) {
      ereport(18, $c, 1475, 'CopyFrom')?.(errmsg_plural($("%lu row was skipped due to data type incompatibility"), $("%lu rows were skipped due to data type incompatibility"), Number(cstate.num_errors), cstate.num_errors));
    } else if (cstate.opts.on_error === COPY_ON_ERROR_SET_NULL) {
      ereport(18, $c, 1481, 'CopyFrom')?.(errmsg_plural($("in %lu row, columns were set to null due to data type incompatibility"), $("in %lu rows, columns were set to null due to data type incompatibility"), Number(cstate.num_errors), cstate.num_errors));
    }
  }
  if (bistate !== null) {
    FreeBulkInsertState(bistate);
  }
  MemoryContextSwitchTo(oldcontext);
  // Execute AFTER STATEMENT insertion triggers
  ExecASInsertTriggers(estate, target_resultRelInfo, cstate.transition_capture);
  // Handle queued AFTER triggers
  AfterTriggerEndQuery(estate);
  ExecResetTupleTable(estate.es_tupleTable, false);
  // Allow the FDW to shut down
  if (target_resultRelInfo.ri_FdwRoutine !== null && target_resultRelInfo.ri_FdwRoutine.EndForeignInsert !== null) {
    target_resultRelInfo.ri_FdwRoutine.EndForeignInsert(estate, target_resultRelInfo);
  }
  // Tear down the multi-insert buffer data
  if (insertMethod !== CIM_SINGLE) {
    CopyMultiInsertInfoCleanup(multiInsertInfo);
  }
  // Close all the partitioned tables, leaf partitions, and their indices
  if (proute) {
    ExecCleanupTupleRouting(mtstate, proute);
  }
  // Close the result relations, including any trigger target relations
  ExecCloseResultRelations(estate);
  ExecCloseRangeTableRelations(estate);
  FreeExecutorState(estate);
  return BigInt.asUintN(64, processed[0]);
}

/**
 * Setup to read tuples from a file for COPY FROM.
 *
 * 'rel': Used as a template for the tuples
 * 'whereClause': WHERE clause from the COPY FROM command
 * 'filename': Name of server-local file to read, NULL for STDIN
 * 'is_program': true if 'filename' is program to execute
 * 'data_source_cb': callback that provides the input data
 * 'attnamelist': List of char *, columns to include. NIL selects all cols.
 * 'options': List of DefElem. See copy_opt_item in gram.y for selections.
 *
 * Returns a CopyFromState, to be passed to NextCopyFrom and related functions.
 */
export function BeginCopyFrom(pstate: ParseState, rel: RelationData, whereClause: Node, filename: Ptr, is_program: boolean, data_source_cb: copy_data_source_cb, attnamelist: List, options: List): CopyFromStateData {
  let cstate: CopyFromStateData = null;
  const pipe: boolean = filename === null;
  let tupDesc: TupleDescData = null;
  let num_phys_attrs: AttrNumber = 0;
  let num_defaults: AttrNumber = 0;
  let in_functions: FmgrInfo = null;
  let typioparams: Arr<Oid> = null;
  let defmap: Arr<number> = null;
  let defexprs: Arr<ExprState> = null;
  let oldcontext: MemoryContextData = null;
  let volatile_defexprs: boolean = false;
  // Allocate workspace and zero all fields
  cstate = new CopyFromStateData();
  // We allocate everything used by a cstate in a new memory context. This
  // avoids memory leaks during repeated use of COPY in a query.
  cstate.copycontext = AllocSetContextCreateInternal(CurrentMemoryContext, $("COPY"), 0, 8192, 8388608);
  oldcontext = MemoryContextSwitchTo(cstate.copycontext);
  // Extract options from the statement node tree
  ProcessCopyOptions(pstate, cstate.opts, true, options); // is_from
  // Set the format routine
  cstate.routine = CopyFromGetRoutine(cstate.opts);
  // Process the target relation
  cstate.rel = rel;
  tupDesc = cstate.rel.rd_att;
  // process common options or initialization
  // Generate or convert list of attributes to process
  cstate.attnumlist = CopyGetAttnums(tupDesc, cstate.rel, attnamelist);
  num_phys_attrs = toInt16(tupDesc.natts);
  // Convert FORCE_NOT_NULL name list to per-column flags, check validity
  cstate.opts.force_notnull_flags = newArray(num_phys_attrs, false);
  if (cstate.opts.force_notnull_all) {
    fillAs(cstate.opts.force_notnull_flags, "bool", 1, num_phys_attrs * 1);
  } else if (cstate.opts.force_notnull) {
    let attnums: List = null;
    let cur: ListCell = null;
    attnums = CopyGetAttnums(tupDesc, cstate.rel, cstate.opts.force_notnull);
    for (let cur__state = { l: attnums, i: 0 } as ForEachState; cur__state.l !== null && cur__state.i < cur__state.l.length ? (cur = ListCell.at(cur__state.l.elements, cur__state.i), 1) : (cur = null, 0); cur__state.i++) {
      const attnum: number = cur.int_value;
      const attr: FormData_pg_attribute = TupleDescAttr(tupDesc, attnum - 1);
      if (!list_member_int(cstate.attnumlist, attnum)) {
        throw ereport(21, $c, 1617, 'BeginCopyFrom')(errcode(393348), errmsg("%s column \"%s\" not referenced by COPY", "FORCE_NOT_NULL", attr.attname.data));
      }
      // - translator: first %s is the name of a COPY option, e.g. FORCE_NOT_NULL
      cstate.opts.force_notnull_flags[attnum - 1] = true;
    }
  }
  // Set up soft error handler for ON_ERROR
  if (cstate.opts.on_error !== COPY_ON_ERROR_STOP) {
    cstate.escontext = makeNode(ErrorSaveContext, T_ErrorSaveContext);
    cstate.escontext.type = T_ErrorSaveContext;
    cstate.escontext.error_occurred = false;
    if (cstate.opts.on_error === COPY_ON_ERROR_IGNORE || cstate.opts.on_error === COPY_ON_ERROR_SET_NULL) {
      cstate.escontext.details_wanted = false;
    }
  } else {
    cstate.escontext = null;
  }
  if (cstate.opts.on_error === COPY_ON_ERROR_SET_NULL) {
    // When data type conversion fails and ON_ERROR is SET_NULL, we need
    // ensure that the input column allow null values.  ExecConstraints()
    // will cover most of the cases, but it does not verify domain
    // constraints.  Therefore, for constrained domains, the null value
    // check must be performed during the initial string-to-datum
    // conversion (see CopyFromTextLikeOneRow()).
    cstate.domain_with_constraint = newArray(num_phys_attrs, false);
    {
      let attno: number = 0;
      let attno__outerloop: number = 1;
      for (; attno__outerloop; attno__outerloop = 0) {
        for (let attno__state = { l: cstate.attnumlist, i: 0 } as ForEachState; attno__state.l !== null && attno__state.i < attno__state.l.length && (attno = ListCell.at(attno__state.l.elements, attno__state.i).int_value, true); attno__state.i++) {
          const att: FormData_pg_attribute = TupleDescAttr(tupDesc, attno - 1);
          cstate.domain_with_constraint[attno - 1] = DomainHasConstraints(att.atttypid, null);
        }
      }
    }
  }
  // Convert FORCE_NULL name list to per-column flags, check validity
  cstate.opts.force_null_flags = newArray(num_phys_attrs, false);
  if (cstate.opts.force_null_all) {
    fillAs(cstate.opts.force_null_flags, "bool", 1, num_phys_attrs * 1);
  } else if (cstate.opts.force_null) {
    let attnums: List = null;
    let cur: ListCell = null;
    attnums = CopyGetAttnums(tupDesc, cstate.rel, cstate.opts.force_null);
    for (let cur__state = { l: attnums, i: 0 } as ForEachState; cur__state.l !== null && cur__state.i < cur__state.l.length ? (cur = ListCell.at(cur__state.l.elements, cur__state.i), 1) : (cur = null, 0); cur__state.i++) {
      const attnum: number = cur.int_value;
      const attr: FormData_pg_attribute = TupleDescAttr(tupDesc, attnum - 1);
      if (!list_member_int(cstate.attnumlist, attnum)) {
        throw ereport(21, $c, 1677, 'BeginCopyFrom')(errcode(393348), errmsg("%s column \"%s\" not referenced by COPY", "FORCE_NULL", attr.attname.data));
      }
      // - translator: first %s is the name of a COPY option, e.g. FORCE_NOT_NULL
      cstate.opts.force_null_flags[attnum - 1] = true;
    }
  }
  // Convert convert_selectively name list to per-column flags
  if (cstate.opts.convert_selectively) {
    let attnums: List = null;
    let cur: ListCell = null;
    cstate.convert_select_flags = newArray(num_phys_attrs, false);
    attnums = CopyGetAttnums(tupDesc, cstate.rel, cstate.opts.convert_select);
    for (let cur__state = { l: attnums, i: 0 } as ForEachState; cur__state.l !== null && cur__state.i < cur__state.l.length ? (cur = ListCell.at(cur__state.l.elements, cur__state.i), 1) : (cur = null, 0); cur__state.i++) {
      const attnum: number = cur.int_value;
      const attr: FormData_pg_attribute = TupleDescAttr(tupDesc, attnum - 1);
      if (!list_member_int(cstate.attnumlist, attnum)) {
        throw ereport(21, $c, 1702, 'BeginCopyFrom')(errcode(393348), errmsg_internal("selected column \"%s\" not referenced by COPY", attr.attname.data));
      }
      cstate.convert_select_flags[attnum - 1] = true;
    }
  }
  // Use client encoding when ENCODING option is not specified.
  if (cstate.opts.file_encoding < 0) {
    cstate.file_encoding = pg_get_client_encoding();
  } else {
    cstate.file_encoding = cstate.opts.file_encoding;
  }
  // Look up encoding conversion function.
  if (cstate.file_encoding === GetDatabaseEncoding() || cstate.file_encoding === PG_SQL_ASCII || GetDatabaseEncoding() === PG_SQL_ASCII) {
    cstate.need_transcoding = false;
  } else {
    cstate.need_transcoding = true;
    cstate.conversion_proc = FindDefaultConversionProc(cstate.file_encoding, GetDatabaseEncoding());
    if (cstate.conversion_proc === 0) {
      throw ereport(21, $c, 1731, 'BeginCopyFrom')(errcode(52461700), errmsg("default conversion function for encoding \"%s\" to \"%s\" does not exist", pg_encoding_to_char_private(cstate.file_encoding), pg_encoding_to_char_private(GetDatabaseEncoding())));
    }
  }
  cstate.copy_src = COPY_FILE; // default
  cstate.whereClause = whereClause;
  // Initialize state variables
  cstate.eol_type = EOL_UNKNOWN;
  cstate.cur_relname = cstate.rel.rd_rel.relname.data;
  cstate.cur_lineno = 0n;
  cstate.cur_attname = null;
  cstate.cur_attval = null;
  cstate.relname_only = false;
  cstate.simd_enabled = true;
  // Allocate buffers for the input pipeline.
  //
  // attribute_buf and raw_buf are used in both text and binary modes, but
  // input_buf and line_buf only in text mode.
  cstate.raw_buf = palloc(RAW_BUF_SIZE + 1);
  cstate.raw_buf_index = cstate.raw_buf_len = 0;
  cstate.raw_reached_eof = false;
  initStringInfo(cstate.attribute_buf);
  // Assign range table and rteperminfos, we'll need them in CopyFrom.
  if (pstate) {
    cstate.range_table = pstate.p_rtable;
    cstate.rteperminfos = pstate.p_rteperminfos;
  }
  num_defaults = 0;
  volatile_defexprs = false;
  // Pick up the required catalog information for each attribute in the
  // relation, including the input function, the element type (to pass to
  // the input function), and info about defaults and constraints. (Which
  // input function we use depends on text/binary format choice.)
  in_functions = allocObjs(FmgrInfo, num_phys_attrs);
  typioparams = numbers(Uint32Array, num_phys_attrs);
  defmap = numbers(Int32Array, num_phys_attrs);
  defexprs = newArray(num_phys_attrs, null);
  for (let attnum: number = 1; attnum <= num_phys_attrs; attnum++) {
    const att: FormData_pg_attribute = TupleDescAttr(tupDesc, attnum - 1);
    // We don't need info for dropped attributes
    if (att.attisdropped) {
      continue;
    }
    // Fetch the input function and typioparam info
    cstate.routine.CopyFromInFunc(cstate, att.atttypid, FmgrInfo.at(in_functions, attnum - 1), subArr(typioparams, attnum - 1));
    // Get default info if available
    defexprs[attnum - 1] = null;
    // We only need the default values for columns that do not appear in
    // the column list, unless the DEFAULT option was given. We never need
    // default values for generated columns.
    if ((cstate.opts.default_print !== null || !list_member_int(cstate.attnumlist, attnum)) && att.attgenerated === 0) {
      let defexpr: Expr = build_column_default(cstate.rel, attnum) as any as Expr;
      if (defexpr !== null) {
        // Run the expression through planner
        defexpr = expression_planner(defexpr);
        // Initialize executable expression in copycontext
        defexprs[attnum - 1] = ExecInitExpr(defexpr, null);
        // if NOT copied from input
        // use default value if one exists
        if (!list_member_int(cstate.attnumlist, attnum)) {
          defmap[num_defaults] = attnum - 1;
          num_defaults++;
        }
        // If a default expression looks at the table being loaded,
        // then it could give the wrong answer when using
        // multi-insert. Since database access can be dynamic this is
        // hard to test for exactly, so we use the much wider test of
        // whether the default expression is volatile. We allow for
        // the special case of when the default expression is the
        // nextval() of a sequence which in this specific case is
        // known to be safe for use with the multi-insert
        // optimization. Hence we use this special case function
        // checker rather than the standard check for
        // contain_volatile_functions().  Note also that we already
        // ran the expression through expression_planner().
        if (!volatile_defexprs) {
          volatile_defexprs = contain_volatile_functions_not_nextval(defexpr as any as Node);
        }
      }
    }
  }
  cstate.defaults = newArray(tupDesc.natts, false);
  // initialize progress
  pgstat_progress_start_command(PROGRESS_COMMAND_COPY, cstate.rel ? cstate.rel.rd_id : InvalidOid);
  cstate.bytes_processed = 0n;
  // We keep those variables in cstate.
  cstate.in_functions = in_functions;
  cstate.typioparams = typioparams;
  cstate.defmap = defmap;
  cstate.defexprs = defexprs;
  cstate.volatile_defexprs = volatile_defexprs;
  cstate.num_defaults = num_defaults;
  cstate.is_program = is_program;
  const progress_vals = new BigInt64Array([1n, 0n, 0n]);
  if (data_source_cb) {
    progress_vals[1] = 4n;
    cstate.copy_src = COPY_CALLBACK;
    cstate.data_source_cb = data_source_cb;
  } else if (pipe) {
    progress_vals[1] = 3n; // the grammar does not allow this
    if (whereToSendOutput === DestRemote) {
      ReceiveCopyBegin(cstate);
    } else {
      cstate.copy_file = stdin;
    }
  } else {
    cstate.filename = pstrdup(filename);
    if (cstate.is_program) {
      progress_vals[1] = 2n;
      cstate.copy_file = OpenPipeStream(cstate.filename, $("r"));
      if (cstate.copy_file === null) {
        throw ereport(21, $c, 1888, 'BeginCopyFrom')(errcode_for_file_access(), errmsg("could not execute command \"%s\": %m", cstate.filename));
      }
    } else {
      progress_vals[1] = 1n;
      cstate.copy_file = AllocateFile(cstate.filename, $("r"));
      if (cstate.copy_file === null) {
        // copy errno because ereport subfunctions might change it
        const save_errno: number = errno;
        throw ereport(21, $c, 1904, 'BeginCopyFrom')(errcode_for_file_access(), errmsg("could not open file \"%s\" for reading: %m", cstate.filename), save_errno === 2 || save_errno === 13 ? errhint("COPY FROM instructs the PostgreSQL server process to read a file. You may want a client-side facility such as psql's \\copy.") : 0);
      }
      const st = new stat_();
      if (fstat(fileno(cstate.copy_file), st)) {
        throw ereport(21, $c, 1914, 'BeginCopyFrom')(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", cstate.filename));
      }
      if ((st.st_mode & 61440) === 16384) {
        throw ereport(21, $c, 1920, 'BeginCopyFrom')(errcode(151027844), errmsg("\"%s\" is a directory", cstate.filename));
      }
      progress_vals[2] = BigInt(st.st_size);
    }
  }
  const progress_cols = new Int32Array([PROGRESS_COPY_COMMAND, PROGRESS_COPY_TYPE, PROGRESS_COPY_BYTES_TOTAL]);
  pgstat_progress_update_multi_param(3, progress_cols, progress_vals);
  cstate.routine.CopyFromStart(cstate, tupDesc);
  MemoryContextSwitchTo(oldcontext);
  return cstate;
}

/** Clean up storage and release resources for COPY FROM. */
export function EndCopyFrom(cstate: CopyFromStateData): void {
  // Invoke the end callback
  cstate.routine.CopyFromEnd(cstate);
  // No COPY FROM related resources except memory.
  if (cstate.is_program) {
    ClosePipeFromProgram(cstate);
  } else {
    if (cstate.filename !== null && FreeFile(cstate.copy_file) !== 0) {
      throw ereport(21, $c, 1954, 'EndCopyFrom')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", cstate.filename));
    }
  }
  pgstat_progress_end_command();
  MemoryContextDelete(cstate.copycontext);
  pfree(cstate);
}

/** Closes the pipe from an external program, checking the pclose() return code. */
export function ClosePipeFromProgram(cstate: CopyFromStateData): void {
  let pclose_rc: number = 0;
  pclose_rc = ClosePipeStream(cstate.copy_file);
  if (pclose_rc === -1) {
    throw ereport(21, $c, 1978, 'ClosePipeFromProgram')(errcode_for_file_access(), errmsg("could not close pipe to external command: %m"));
  } else if (pclose_rc !== 0) {
    // If we ended a COPY FROM PROGRAM before reaching EOF, then it's
    // expectable for the called program to fail with SIGPIPE, and we
    // should not report that as an error.  Otherwise, SIGPIPE indicates a
    // problem.
    if (!cstate.raw_reached_eof && wait_result_is_signal(pclose_rc, SIGPIPE)) {
      return;
    }
    throw ereport(21, $c, 1993, 'ClosePipeFromProgram')(errcode(515), errmsg("program \"%s\" failed", cstate.filename), errdetail_internal("%s", wait_result_to_str(pclose_rc)));
  }
}
