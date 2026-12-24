// copyto.c
//   COPY <table> TO file/program/client
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/copyto.c
import { build_attrmap_by_name_if_req, free_attrmap } from '../access/common/attmap.ts';
import { heap_copy_tuple_as_datum, heap_form_tuple, heap_freetuple } from '../access/common/heaptuple.ts';
import { execute_attr_map_slot } from '../access/common/tupconvert.ts';
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitEntry } from '../access/common/tupdesc.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { table_slot_create } from '../access/table/tableam.ts';
import { RecoveryInProgress } from '../access/transam/xlog.ts';
import { find_all_inheritors } from '../catalog/pg_inherits.ts';
import { CopyGetAttnums, ProcessCopyOptions } from './copy.ts';
import { ExecutorEnd, ExecutorFinish, ExecutorRun, ExecutorStart } from '../executor/execMain.ts';
import { BlessTupleDesc, ExecDropSingleTupleTableSlot, ExecFetchSlotHeapTuple, ExecFetchSlotHeapTupleDatum, TTSOpsVirtual } from '../executor/execTuples.ts';
import { PqCommMethods } from '../libpq/pqcomm.ts';
import { pq_beginmessage, pq_endmessage, pq_putemptymessage } from '../libpq/pqformat.ts';
import { list_delete_nth_cell, list_free, list_member_int, list_member_oid } from '../nodes/list.ts';
import { AllocateFile, ClosePipeStream, FreeFile, OpenPipeStream } from '../storage/file/fd.ts';
import { CreateDestReceiver } from '../tcop/dest.ts';
import { pg_analyze_and_rewrite_fixedparams, pg_plan_query, whereToSendOutput } from '../tcop/postgres.ts';
import { CreateQueryDesc, FreeQueryDesc } from '../tcop/pquery.ts';
import { pgstat_progress_end_command, pgstat_progress_start_command, pgstat_progress_update_multi_param, pgstat_progress_update_param } from '../utils/activity/backend_progress.ts';
import { composite_to_json } from '../utils/adt/json.ts';
import { getTypeBinaryOutputInfo, getTypeOutputInfo, get_rel_name, get_rel_persistence, get_rel_relkind } from '../utils/cache/lsyscache.ts';
import { errcode, errcode_for_file_access, errdetail, errdetail_internal, errhint, errmsg } from '../utils/error/elog.ts';
import { OutputFunctionCall, SendFunctionCall, fmgr_info } from '../utils/fmgr/fmgr.ts';
import { GetDatabaseEncoding, pg_get_client_encoding, pg_server_to_any } from '../utils/mb/mbutils.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset, pstrdup } from '../utils/mmgr/mcxt.ts';
import { GetActiveSnapshot, PopActiveSnapshot, PushCopiedSnapshot, UpdateActiveSnapshotCommandId } from '../utils/time/snapmgr.ts';
import { appendBinaryStringInfo, appendStringInfoChar, makeStringInfo, resetStringInfo } from '../../common/stringinfo.ts';
import { wait_result_to_str } from '../../common/wait_error.ts';
import { pg_encoding_mblen } from '../../common/wchar.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { SO_NONE } from '../../include/access/tableam.ts';
import { table_beginscan, table_endscan, table_scan_getnextslot } from '../../include/access/tableam.inline.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { VARHDRSZ } from '../../include/c.ts';
import { RELKIND_FOREIGN_TABLE, RELKIND_MATVIEW, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_SEQUENCE, RELKIND_VIEW, RELPERSISTENCE_UNLOGGED } from '../../include/catalog/pg_class_d.ts';
import { COPY_FORMAT_BINARY, COPY_FORMAT_CSV, COPY_FORMAT_JSON, COPY_HEADER_TRUE, CopyFormatOptions } from '../../include/commands/copy.ts';
import { CopyToRoutine } from '../../include/commands/copyapi.ts';
import { PROGRESS_COPY_BYTES_PROCESSED, PROGRESS_COPY_COMMAND, PROGRESS_COPY_COMMAND_TO, PROGRESS_COPY_TUPLES_PROCESSED, PROGRESS_COPY_TYPE, PROGRESS_COPY_TYPE_CALLBACK, PROGRESS_COPY_TYPE_FILE, PROGRESS_COPY_TYPE_PIPE, PROGRESS_COPY_TYPE_PROGRAM } from '../../include/commands/progress.ts';
import { slot_getallattrs } from '../../include/executor/tuptable.inline.ts';
import { FmgrInfo } from '../../include/fmgr.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { pq_sendbyte, pq_sendint16 } from '../../include/libpq/pqformat.inline.ts';
import { PqMsg_CopyDone, PqMsg_CopyOutResponse } from '../../include/libpq/protocol.ts';
import { PG_KOI8U, PG_SQL_ASCII, _PG_LAST_ENCODING_ } from '../../include/mb/pg_wchar.ts';
import { CMD_SELECT, T_CreateTableAsStmt } from '../../include/nodes/nodes.ts';
import { CURSOR_OPT_PARALLEL_OK, QSRC_NON_INSTEAD_RULE, QSRC_QUAL_INSTEAD_RULE } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { pg_bswap16, pg_bswap32 } from '../../include/port/pg_bswap.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessShareLock, NoLock } from '../../include/storage/lockdefs.ts';
import { EPIPE, S_IWGRP, S_IWOTH, stat_ } from '../../include/system.ts';
import { DestCopyOut, DestReceiver, DestRemote } from '../../include/tcop/dest.ts';
import { PROGRESS_COMMAND_COPY } from '../../include/utils/backend_progress.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_COPY_TO_WRITE } from '../../include/utils/wait_event_types.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, allocObjs, bare, charArray, elemAt, fillAs, memOf, newArray, offOf, ptrTo, samePtr, scalarBox, sizeof, struct, toInt16, typed } from '../../runtime/c.ts';
import { VARDATA, VARSIZE } from '../../runtime/datum.ts';
import { ereport, finallyError, tryStart } from '../../runtime/error.ts';
import { fstat, umask } from '../../runtime/io.ts';
import { errno, set_errno, strcmp, strlen } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import { ferror, fileno, fwrite, stdout } from '../../runtime/stdio.ts';
import type { AttrMap } from '../../include/access/attmap.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TableScanDescData } from '../../include/access/relscan.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { copy_data_dest_cb } from '../../include/commands/copy.ts';
import type { QueryDesc } from '../../include/executor/execdesc.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { Query, RawStmt } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { PlannedStmt } from '../../include/nodes/plannodes.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { FILE } from '../../runtime/stdio.ts';

/**
 * Represents the different dest cases we need to worry about at
 * the bottom level
 */

export const COPY_FILE: number = 0;
export const COPY_FRONTEND: number = 1;
export const COPY_CALLBACK: number = 2;

export type CopyDest = number;

/**
 * This struct contains all the state variables used throughout a COPY TO
 * operation.
 *
 * Multi-byte encodings: all supported client-side encodings encode multi-byte
 * characters by having the first byte's high bit set. Subsequent bytes of the
 * character can have the high bit not set. When scanning data in such an
 * encoding to look for a match to a single-byte (ie ASCII) character, we must
 * use the full pg_encoding_mblen() machinery to skip over multibyte
 * characters, else we might find a false match to a trailing byte. In
 * supported server encodings, there is no possibility of a false match, and
 * it's faster to make useless comparisons to trailing bytes than it is to
 * invoke pg_encoding_mblen() to skip over them. encoding_embeds_ascii is true
 * when we have to do it the hard way.
 */
export class CopyToStateData extends Struct {
  routine: CopyToRoutine = null;
  /** type of copy source/destination */
  copy_dest: number = 0;
  /** used if copy_dest == COPY_FILE */
  copy_file: FILE = null;
  /** used for all dests during COPY TO */
  fe_msgbuf: StringInfoData = null;
  /** file or remote side's character encoding */
  file_encoding: number = 0;
  /** file encoding diff from server? */
  need_transcoding: boolean = false;
  /** ASCII can be non-first byte? */
  encoding_embeds_ascii: boolean = false;
  /** relation to copy to */
  rel: RelationData = null;
  /** executable query to copy from */
  queryDesc: QueryDesc = null;
  /** integer list of attnums to copy */
  attnumlist: List = null;
  /** filename, or NULL for STDOUT */
  filename: Ptr = null;
  /** is 'filename' a program to popen? */
  is_program: boolean = false;
  /** need delimiter before next row */
  json_row_delim_needed: boolean = false;
  json_buf: StringInfoData = null;
  tupDesc: TupleDescData = null;
  json_projvalues: Arr<Datum> = null;
  /** pre-allocated projection nulls, or NULL */
  json_projnulls: Arr<boolean> = null;
  /** function for writing data */
  data_dest_cb: copy_data_dest_cb = null;
  opts: CopyFormatOptions = new CopyFormatOptions();
  /** WHERE condition (or NULL) */
  whereClause: Node = null;
  /** OID list of partitions to copy data from */
  partitions: List = null;
  /** per-copy execution context */
  copycontext: MemoryContextData = null;
  /** lookup info for output functions */
  out_functions: FmgrInfo = null;
  /** per-row evaluation context */
  rowcontext: MemoryContextData = null;
  /** number of bytes processed so far */
  bytes_processed: bigint = 0n;
  $copy(s: any): void { this.routine = s.routine; this.copy_dest = s.copy_dest; this.copy_file = s.copy_file; this.fe_msgbuf = s.fe_msgbuf; this.file_encoding = s.file_encoding; this.need_transcoding = s.need_transcoding; this.encoding_embeds_ascii = s.encoding_embeds_ascii; this.rel = s.rel; this.queryDesc = s.queryDesc; this.attnumlist = s.attnumlist; this.filename = s.filename; this.is_program = s.is_program; this.json_row_delim_needed = s.json_row_delim_needed; this.json_buf = s.json_buf; this.tupDesc = s.tupDesc; this.json_projvalues = s.json_projvalues; this.json_projnulls = s.json_projnulls; this.data_dest_cb = s.data_dest_cb; this.opts.$set(s.opts); this.whereClause = s.whereClause; this.partitions = s.partitions; this.copycontext = s.copycontext; this.out_functions = s.out_functions; this.rowcontext = s.rowcontext; this.bytes_processed = s.bytes_processed; }
  $clear(): void { this.routine = null; this.copy_dest = 0; this.copy_file = null; this.fe_msgbuf = null; this.file_encoding = 0; this.need_transcoding = false; this.encoding_embeds_ascii = false; this.rel = null; this.queryDesc = null; this.attnumlist = null; this.filename = null; this.is_program = false; this.json_row_delim_needed = false; this.json_buf = null; this.tupDesc = null; this.json_projvalues = null; this.json_projnulls = null; this.data_dest_cb = null; this.opts.$zero(); this.whereClause = null; this.partitions = null; this.copycontext = null; this.out_functions = null; this.rowcontext = null; this.bytes_processed = 0n; }
  static at(p: CopyToStateData, i: number): CopyToStateData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 360;
  static $layout: Layout = [["routine", 0, "ptr", 0], ["copy_dest", 8, "e32", 0], ["copy_file", 16, "ptr", 0], ["fe_msgbuf", 24, "ptr", 0], ["file_encoding", 32, "i32", 0], ["need_transcoding", 36, "bool", 0], ["encoding_embeds_ascii", 37, "bool", 0], ["rel", 40, "ptr", 0], ["queryDesc", 48, "ptr", 0], ["attnumlist", 56, "ptr", 0], ["filename", 64, "ptr", 0], ["is_program", 72, "bool", 0], ["json_row_delim_needed", 73, "bool", 0], ["json_buf", 80, "ptr", 0], ["tupDesc", 88, "ptr", 0], ["json_projvalues", 96, "ptr", 0], ["json_projnulls", 104, "ptr", 0], ["data_dest_cb", 112, "ptr", 0], ["opts", 120, "obj", 0, () => CopyFormatOptions], ["whereClause", 312, "ptr", 0], ["partitions", 320, "ptr", 0], ["copycontext", 328, "ptr", 0], ["out_functions", 336, "ptr", 0], ["rowcontext", 344, "ptr", 0], ["bytes_processed", 352, "u64", 0]];
}

/** DestReceiver for COPY (query) TO */
export class DR_copy extends bare(DestReceiver) {
  /** CopyToStateData for the command */
  cstate: CopyToStateData = null;
  /** # of tuples processed */
  processed: bigint = 0n;
  constructor() { super(); this.receiveSlot = null; this.rStartup = null; this.rShutdown = null; this.rDestroy = null; this.mydest = 0; }
  $copy(s: any): void { super.$copy(s); this.cstate = s.cstate; this.processed = s.processed; }
  $clear(): void { super.$clear(); this.cstate = null; this.processed = 0n; }
  static at(p: DR_copy, i: number): DR_copy { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["cstate", 40, "ptr", 0], ["processed", 48, "u64", 0]];
}

/** For error reports. */
const $c = 'copyto.c';

// Represents the different dest cases we need to worry about at
// the bottom level
// to file (or a piped program)
// to frontend
// to callback function
// This struct contains all the state variables used throughout a COPY TO
// operation.
//
// Multi-byte encodings: all supported client-side encodings encode multi-byte
// characters by having the first byte's high bit set. Subsequent bytes of the
// character can have the high bit not set. When scanning data in such an
// encoding to look for a match to a single-byte (ie ASCII) character, we must
// use the full pg_encoding_mblen() machinery to skip over multibyte
// characters, else we might find a false match to a trailing byte. In
// supported server encodings, there is no possibility of a false match, and
// it's faster to make useless comparisons to trailing bytes than it is to
// invoke pg_encoding_mblen() to skip over them. encoding_embeds_ascii is true
// when we have to do it the hard way.
// format-specific routines
// low-level state data
// type of copy source/destination
// used if copy_dest == COPY_FILE
// used for all dests during COPY TO
// file or remote side's character encoding
// file encoding diff from server?
// ASCII can be non-first byte?
// parameters from the COPY command
// relation to copy to
// executable query to copy from
// integer list of attnums to copy
// filename, or NULL for STDOUT
// is 'filename' a program to popen?
// need delimiter before next row
// reusable buffer for JSON output,
// initialized in BeginCopyTo
// Descriptor for JSON output; for a column
// list this is a projected descriptor
// pre-allocated projection values, or
// NULL
// pre-allocated projection nulls, or NULL
// function for writing data
// WHERE condition (or NULL)
// OID list of partitions to copy data from
// Working state
// per-copy execution context
// lookup info for output functions
// per-row evaluation context
// number of bytes processed so far
// DestReceiver for COPY (query) TO
// publicly-known function pointers
// CopyToStateData for the command
// # of tuples processed
// NOTE: there's a copy of this in copyfromparse.c
export const BinarySignature: Ptr = charArray("PGCOPY\nÿ\r\n\u0000", 11);

// non-export function prototypes
// built-in format-specific routines
// Low-level communications functions
// COPY TO routines for built-in formats.
// text format
export const CopyToRoutineText: CopyToRoutine = struct(CopyToRoutine, { CopyToOutFunc: CopyToTextLikeOutFunc, CopyToStart: CopyToTextLikeStart, CopyToOneRow: CopyToTextOneRow, CopyToEnd: CopyToTextLikeEnd });

// CSV format
export const CopyToRoutineCSV: CopyToRoutine = struct(CopyToRoutine, { CopyToOutFunc: CopyToTextLikeOutFunc, CopyToStart: CopyToTextLikeStart, CopyToOneRow: CopyToCSVOneRow, CopyToEnd: CopyToTextLikeEnd });

// json format
export const CopyToRoutineJson: CopyToRoutine = struct(CopyToRoutine, { CopyToOutFunc: CopyToTextLikeOutFunc, CopyToStart: CopyToTextLikeStart, CopyToOneRow: CopyToJsonOneRow, CopyToEnd: CopyToJsonEnd });

// binary format
export const CopyToRoutineBinary: CopyToRoutine = struct(CopyToRoutine, { CopyToOutFunc: CopyToBinaryOutFunc, CopyToStart: CopyToBinaryStart, CopyToOneRow: CopyToBinaryOneRow, CopyToEnd: CopyToBinaryEnd });

/** Return a COPY TO routine for the given options */
export function CopyToGetRoutine(opts: CopyFormatOptions): CopyToRoutine {
  if (opts.format === COPY_FORMAT_CSV) {
    return CopyToRoutineCSV;
  } else if (opts.format === COPY_FORMAT_BINARY) {
    return CopyToRoutineBinary;
  } else if (opts.format === COPY_FORMAT_JSON) {
    return CopyToRoutineJson;
  }
  // default is text
  return CopyToRoutineText;
}

/** Implementation of the start callback for text, CSV, and json formats */
export function CopyToTextLikeStart(cstate: CopyToStateData, tupDesc: TupleDescData): void {
  // For non-binary copy, we need to convert null_print to file encoding,
  // because it will be sent directly with CopySendString.
  if (cstate.need_transcoding) {
    cstate.opts.null_print_client = pg_server_to_any(cstate.opts.null_print, cstate.opts.null_print_len, cstate.file_encoding);
  }
  // if a header has been requested send the line
  if (cstate.opts.header_line === COPY_HEADER_TRUE) {
    let cur: ListCell = null;
    let hdr_delim: boolean = false;
    for (let cur__state = { l: cstate.attnumlist, i: 0 } as ForEachState; cur__state.l !== null && cur__state.i < cur__state.l.length ? (cur = ListCell.at(cur__state.l.elements, cur__state.i), 1) : (cur = null, 0); cur__state.i++) {
      const attnum: number = cur.int_value;
      let colname: Ptr = null;
      if (hdr_delim) {
        CopySendChar(cstate, cstate.opts.delim.$i8(0));
      }
      hdr_delim = true;
      colname = TupleDescAttr(tupDesc, attnum - 1).attname.data;
      if (cstate.opts.format === COPY_FORMAT_CSV) {
        CopyAttributeOutCSV(cstate, colname, false);
      } else {
        CopyAttributeOutText(cstate, colname);
      }
    }
    CopySendTextLikeEndOfRow(cstate);
  }
  // If FORCE_ARRAY has been specified, send the opening bracket.
  if (cstate.opts.format === COPY_FORMAT_JSON && cstate.opts.force_array) {
    CopySendChar(cstate, 91 /* '[' */);
    CopySendTextLikeEndOfRow(cstate);
  }
}

/**
 * Implementation of the outfunc callback for text, CSV, and json formats. Assign
 * the output function data to the given *finfo.
 */
export function CopyToTextLikeOutFunc(cstate: CopyToStateData, atttypid: Oid, finfo: FmgrInfo): void {
  const func_oid = [0];
  const is_varlena = [false];
  // Set output function for an attribute
  getTypeOutputInfo(atttypid, func_oid, is_varlena);
  fmgr_info(func_oid[0], finfo);
}

/** Implementation of the per-row callback for text format */
export function CopyToTextOneRow(cstate: CopyToStateData, slot: TupleTableSlot): void {
  CopyToTextLikeOneRow(cstate, slot, false);
}

/** Implementation of the per-row callback for CSV format */
export function CopyToCSVOneRow(cstate: CopyToStateData, slot: TupleTableSlot): void {
  CopyToTextLikeOneRow(cstate, slot, true);
}

/**
 * Workhorse for CopyToTextOneRow() and CopyToCSVOneRow().
 *
 * We use pg_always_inline to reduce function call overhead
 * and to help compilers to optimize away the 'is_csv' condition.
 */
export function CopyToTextLikeOneRow(cstate: CopyToStateData, slot: TupleTableSlot, is_csv: boolean): void {
  let need_delim: boolean = false;
  const out_functions: FmgrInfo = cstate.out_functions;
  {
    let attnum: number = 0;
    let attnum__outerloop: number = 1;
    for (; attnum__outerloop; attnum__outerloop = 0) {
      for (let attnum__state = { l: cstate.attnumlist, i: 0 } as ForEachState; attnum__state.l !== null && attnum__state.i < attnum__state.l.length && (attnum = ListCell.at(attnum__state.l.elements, attnum__state.i).int_value, true); attnum__state.i++) {
        const value: Datum = slot.tts_values[attnum - 1];
        const isnull: boolean = slot.tts_isnull[attnum - 1];
        if (need_delim) {
          CopySendChar(cstate, cstate.opts.delim.$i8(0));
        }
        need_delim = true;
        if (isnull) {
          CopySendString(cstate, cstate.opts.null_print_client);
        } else {
          let string: Ptr = null;
          string = OutputFunctionCall(FmgrInfo.at(out_functions, attnum - 1), value);
          if (is_csv) {
            CopyAttributeOutCSV(cstate, string, cstate.opts.force_quote_flags[attnum - 1]);
          } else {
            CopyAttributeOutText(cstate, string);
          }
        }
      }
    }
  }
  CopySendTextLikeEndOfRow(cstate);
}

/** Implementation of the end callback for text and CSV formats */
export function CopyToTextLikeEnd(cstate: CopyToStateData): void {
  // Nothing to do here
}

/** Implementation of the end callback for json format */
export function CopyToJsonEnd(cstate: CopyToStateData): void {
  if (cstate.opts.force_array) {
    CopySendChar(cstate, 93 /* ']' */);
    CopySendTextLikeEndOfRow(cstate);
  }
}

/** Implementation of per-row callback for json format */
export function CopyToJsonOneRow(cstate: CopyToStateData, slot: TupleTableSlot): void {
  let rowdata: Datum = 0;
  resetStringInfo(cstate.json_buf);
  if (cstate.json_projvalues !== null) {
    // Column list case: project selected column values into sequential
    // positions matching the custom TupleDesc, then form a new tuple.
    let tup: HeapTupleData = null;
    let i: number = 0;
    {
      let attnum: number = 0;
      let attnum__outerloop: number = 1;
      for (; attnum__outerloop; attnum__outerloop = 0) {
        for (let attnum__state = { l: cstate.attnumlist, i: 0 } as ForEachState; attnum__state.l !== null && attnum__state.i < attnum__state.l.length && (attnum = ListCell.at(attnum__state.l.elements, attnum__state.i).int_value, true); attnum__state.i++) {
          cstate.json_projvalues[i] = slot.tts_values[attnum - 1];
          cstate.json_projnulls[i] = slot.tts_isnull[attnum - 1];
          i++;
        }
      }
    }
    tup = heap_form_tuple(cstate.tupDesc, cstate.json_projvalues, cstate.json_projnulls);
    // heap_form_tuple already stamps the datum-length, type-id, and
    // type-mod fields on t_data, so we can use it directly as a composite
    // Datum without the extra pallocmemcpy that heap_copy_tuple_as_datum
    // would do.  Any TOAST pointers in the projected values will be
    // detoasted by the per-column output functions called from
    // composite_to_json.
    rowdata = HeapTupleGetDatum(tup);
  } else {
    // Full table or query without column list.  For a query, the slot's
    // descriptor is either an unregistered RECORD type, which
    // composite_to_json's lookup_rowtype_tupdesc() cannot look up, or,
    // when the top plan node does not project, the row type of a scanned
    // table, whose column names need not match the query's.  Either way,
    // the datum must be stamped with the query's blessed descriptor.
    //
    // A virtual slot has no physical tuple, so form one directly.
    // Otherwise copy the slot's tuple and stamp the copy with the query's
    // descriptor.  That is safe because the tuple's physical layout
    // matches the query's result descriptor: a scan returns its scan
    // tuple unprojected only if tlist_matches_tupdesc() holds, which
    // rules out dropped columns and columns with missing values.
    if (cstate.rel) {
      rowdata = ExecFetchSlotHeapTupleDatum(slot);
    } else if (slot.tts_ops === TTSOpsVirtual) {
      rowdata = HeapTupleGetDatum(heap_form_tuple(cstate.tupDesc, slot.tts_values, slot.tts_isnull));
    } else {
      let tup: HeapTupleData = null;
      const shouldFree = [false];
      tup = ExecFetchSlotHeapTuple(slot, false, shouldFree);
      rowdata = heap_copy_tuple_as_datum(tup, cstate.tupDesc);
      if (shouldFree[0]) {
        heap_freetuple(tup);
      }
    }
  }
  composite_to_json(rowdata, cstate.json_buf, false);
  if (cstate.opts.force_array) {
    if (cstate.json_row_delim_needed) {
      CopySendChar(cstate, 44 /* ',' */);
    } else {
      // first row needs no delimiter
      CopySendChar(cstate, 32 /* ' ' */);
      cstate.json_row_delim_needed = true;
    }
  }
  // Convert the JSON output to the target encoding if needed.  Unlike the
  // text and CSV paths which convert per-attribute via CopyAttributeOut*,
  // composite_to_json() emits the whole row as one buffer, so we transcode
  // it here in a single call before sending.
  if (cstate.need_transcoding) {
    let converted: Ptr = null;
    converted = pg_server_to_any(cstate.json_buf.data, cstate.json_buf.len, cstate.file_encoding);
    CopySendData(cstate, converted, strlen(converted) | 0);
    if (!samePtr(converted, cstate.json_buf.data)) {
      pfree(converted);
    }
  } else {
    CopySendData(cstate, cstate.json_buf.data, cstate.json_buf.len);
  }
  CopySendTextLikeEndOfRow(cstate);
}

/**
 * Implementation of the start callback for binary format. Send a header
 * for a binary copy.
 */
export function CopyToBinaryStart(cstate: CopyToStateData, tupDesc: TupleDescData): void {
  let tmp: number = 0;
  // Signature
  CopySendData(cstate, BinarySignature, 11);
  // Flags field
  tmp = 0;
  CopySendInt32(cstate, tmp);
  // No header extension
  tmp = 0;
  CopySendInt32(cstate, tmp);
}

/**
 * Implementation of the outfunc callback for binary format. Assign
 * the binary output function to the given *finfo.
 */
export function CopyToBinaryOutFunc(cstate: CopyToStateData, atttypid: Oid, finfo: FmgrInfo): void {
  const func_oid = [0];
  const is_varlena = [false];
  // Set output function for an attribute
  getTypeBinaryOutputInfo(atttypid, func_oid, is_varlena);
  fmgr_info(func_oid[0], finfo);
}

/** Implementation of the per-row callback for binary format */
export function CopyToBinaryOneRow(cstate: CopyToStateData, slot: TupleTableSlot): void {
  const out_functions: FmgrInfo = cstate.out_functions;
  // Binary per-tuple header
  CopySendInt16(cstate, toInt16(list_length(cstate.attnumlist)));
  {
    let attnum: number = 0;
    let attnum__outerloop: number = 1;
    for (; attnum__outerloop; attnum__outerloop = 0) {
      for (let attnum__state = { l: cstate.attnumlist, i: 0 } as ForEachState; attnum__state.l !== null && attnum__state.i < attnum__state.l.length && (attnum = ListCell.at(attnum__state.l.elements, attnum__state.i).int_value, true); attnum__state.i++) {
        const value: Datum = slot.tts_values[attnum - 1];
        const isnull: boolean = slot.tts_isnull[attnum - 1];
        if (isnull) {
          CopySendInt32(cstate, -1);
        } else {
          let outputbytes: Ptr = null;
          outputbytes = SendFunctionCall(FmgrInfo.at(out_functions, attnum - 1), value);
          CopySendInt32(cstate, VARSIZE(outputbytes) - VARHDRSZ | 0);
          CopySendData(cstate, VARDATA(outputbytes), VARSIZE(outputbytes) - VARHDRSZ | 0);
        }
      }
    }
  }
  CopySendEndOfRow(cstate);
}

/** Implementation of the end callback for binary format */
export function CopyToBinaryEnd(cstate: CopyToStateData): void {
  // Generate trailer for a binary copy
  CopySendInt16(cstate, -1);
  // Need to flush out the trailer
  CopySendEndOfRow(cstate);
}

/**
 * Send copy start/stop messages for frontend copies.  These have changed
 * in past protocol redesigns.
 */
export function SendCopyBegin(cstate: CopyToStateData): void {
  const natts: number = list_length(cstate.attnumlist);
  const format: number = toInt16(cstate.opts.format === COPY_FORMAT_BINARY ? 1 : 0);
  let i: number = 0;
  const buf = new StringInfoData();
  pq_beginmessage(buf, PqMsg_CopyOutResponse);
  pq_sendbyte(buf, format & 0xff); // overall format
  if (cstate.opts.format !== COPY_FORMAT_JSON) {
    pq_sendint16(buf, natts & 0xffff);
    for (i = 0; i < natts; i++) {
      pq_sendint16(buf, format & 0xffff); // per-column formats
    }
  } else {
    // For JSON format, report one text-format column.  Each CopyData
    // message contains one complete JSON object, not individual column
    // values, so the per-column count is always 1.
    pq_sendint16(buf, 1);
    pq_sendint16(buf, 0);
  }
  pq_endmessage(buf);
  cstate.copy_dest = COPY_FRONTEND;
}

export function SendCopyEnd(cstate: CopyToStateData): void {
  // Shouldn't have any unsent data
  // Send Copy Done message
  pq_putemptymessage(PqMsg_CopyDone);
}

/**
 * CopySendData sends output data to the destination (file or frontend)
 * CopySendString does the same for null-terminated strings
 * CopySendChar does the same for single characters
 * CopySendEndOfRow does the appropriate thing at end of each data row
 * (data is not actually flushed except by CopySendEndOfRow)
 *
 * NB: no data conversion is applied by these functions
 */
export function CopySendData(cstate: CopyToStateData, databuf: any, datasize: number): void {
  appendBinaryStringInfo(cstate.fe_msgbuf, databuf, datasize);
}

export function CopySendString(cstate: CopyToStateData, str: Ptr): void {
  appendBinaryStringInfo(cstate.fe_msgbuf, str, strlen(str) | 0);
}

export function CopySendChar(cstate: CopyToStateData, c: number): void {
  cstate.fe_msgbuf.len + 1 >= cstate.fe_msgbuf.maxlen ? appendStringInfoChar(cstate.fe_msgbuf, c) : (cstate.fe_msgbuf.data.$put(cstate.fe_msgbuf.len, c), cstate.fe_msgbuf.data.$put(++cstate.fe_msgbuf.len, 0 /* \x0 */));
}

export function CopySendEndOfRow(cstate: CopyToStateData): void {
  const fe_msgbuf: StringInfoData = cstate.fe_msgbuf;
  switch (cstate.copy_dest) {
    case COPY_FILE:
      pgstat_report_wait_start(WAIT_EVENT_COPY_TO_WRITE);
      if (fwrite(fe_msgbuf.data, fe_msgbuf.len, 1, cstate.copy_file) !== 1 || ferror(cstate.copy_file) !== 0) {
        if (cstate.is_program) {
          if (errno === EPIPE) {
            // The pipe will be closed automatically on error at
            // the end of transaction, but we might get a better
            // error message from the subprocess' exit code than
            // just "Broken Pipe"
            ClosePipeToProgram(cstate);
            // If ClosePipeToProgram() didn't throw an error, the
            // program terminated normally, but closed the pipe
            // first. Restore errno, and throw an error.
            set_errno(EPIPE);
          }
          throw ereport(21, $c, 651, 'CopySendEndOfRow')(errcode_for_file_access(), errmsg("could not write to COPY program: %m"));
        } else {
          throw ereport(21, $c, 656, 'CopySendEndOfRow')(errcode_for_file_access(), errmsg("could not write to COPY file: %m"));
        }
      }
      pgstat_report_wait_end();
      break;
    case COPY_FRONTEND:
      // Dump the accumulated row as one CopyData message
      PqCommMethods.putmessage(100 /* 'd' */, fe_msgbuf.data, fe_msgbuf.len);
      break;
    case COPY_CALLBACK:
      cstate.data_dest_cb(fe_msgbuf.data, fe_msgbuf.len);
      break;
  }
  // Update the progress
  cstate.bytes_processed = BigInt.asUintN(64, cstate.bytes_processed + BigInt.asUintN(64, BigInt(fe_msgbuf.len)));
  pgstat_progress_update_param(PROGRESS_COPY_BYTES_PROCESSED, BigInt.asIntN(64, cstate.bytes_processed));
  resetStringInfo(fe_msgbuf);
}

/**
 * Wrapper function of CopySendEndOfRow for text, CSV, and json formats. Sends the
 * line termination and do common appropriate things for the end of row.
 */
export function CopySendTextLikeEndOfRow(cstate: CopyToStateData): void {
  switch (cstate.copy_dest) {
    case COPY_FILE:
      // Default line termination depends on platform
      CopySendChar(cstate, 10 /* \xa */);
      break;
    case COPY_FRONTEND:
      // The FE/BE protocol uses \n as newline for all platforms
      CopySendChar(cstate, 10 /* \xa */);
      break;
    default:
      break;
  }
  // Now take the actions related to the end of a row
  CopySendEndOfRow(cstate);
}

// These functions do apply some data conversion

/** CopySendInt32 sends an int32 in network byte order */
export function CopySendInt32(cstate: CopyToStateData, val: number): void {
  const buf = scalarBox("u32", 0);
  buf[0] = pg_bswap32(val >>> 0);
  CopySendData(cstate, typed(buf, "u32"), 4);
}

/** CopySendInt16 sends an int16 in network byte order */
export function CopySendInt16(cstate: CopyToStateData, val: number): void {
  const buf = scalarBox("u16", 0);
  buf[0] = pg_bswap16(val & 0xffff);
  CopySendData(cstate, typed(buf, "u16"), 2);
}

/** Closes the pipe to an external program, checking the pclose() return code. */
export function ClosePipeToProgram(cstate: CopyToStateData): void {
  let pclose_rc: number = 0;
  pclose_rc = ClosePipeStream(cstate.copy_file);
  if (pclose_rc === -1) {
    throw ereport(21, $c, 747, 'ClosePipeToProgram')(errcode_for_file_access(), errmsg("could not close pipe to external command: %m"));
  } else if (pclose_rc !== 0) {
    throw ereport(21, $c, 752, 'ClosePipeToProgram')(errcode(515), errmsg("program \"%s\" failed", cstate.filename), errdetail_internal("%s", wait_result_to_str(pclose_rc)));
  }
}

/** Release resources allocated in a cstate for COPY TO. */
export function EndCopy(cstate: CopyToStateData): void {
  if (cstate.is_program) {
    ClosePipeToProgram(cstate);
  } else {
    if (cstate.filename !== null && FreeFile(cstate.copy_file) !== 0) {
      throw ereport(21, $c, 773, 'EndCopy')(errcode_for_file_access(), errmsg("could not close file \"%s\": %m", cstate.filename));
    }
  }
  pgstat_progress_end_command();
  MemoryContextDelete(cstate.copycontext);
  if (cstate.partitions) {
    list_free(cstate.partitions);
  }
  pfree(cstate);
}

/**
 * Setup CopyToState to read tuples from a table or a query for COPY TO.
 *
 * 'rel': Relation to be copied
 * 'raw_query': Query whose results are to be copied
 * 'queryRelId': OID of base relation to convert to a query (for RLS)
 * 'filename': Name of server-local file to write, NULL for STDOUT
 * 'is_program': true if 'filename' is program to execute
 * 'data_dest_cb': Callback that processes the output data
 * 'attnamelist': List of char *, columns to include. NIL selects all cols.
 * 'options': List of DefElem. See copy_opt_item in gram.y for selections.
 *
 * Returns a CopyToState, to be passed to DoCopyTo() and related functions.
 */
export function BeginCopyTo(pstate: ParseState, rel: RelationData, raw_query: RawStmt, queryRelId: Oid, filename: Ptr, is_program: boolean, data_dest_cb: copy_data_dest_cb, attnamelist: List, options: List): CopyToStateData {
  let cstate: CopyToStateData = null;
  const pipe: boolean = filename === null && data_dest_cb === null;
  let tupDesc: TupleDescData = null;
  let num_phys_attrs: number = 0;
  let oldcontext: MemoryContextData = null;
  let children: List = null;
  if (rel !== null && rel.rd_rel.relkind !== RELKIND_RELATION) {
    if (rel.rd_rel.relkind === RELKIND_VIEW) {
      throw ereport(21, $c, 832, 'BeginCopyTo')(errcode(151027844), errmsg("cannot copy from view \"%s\"", rel.rd_rel.relname.data), errhint("Try the COPY (SELECT ...) TO variant."));
    } else if (rel.rd_rel.relkind === RELKIND_MATVIEW) {
      if (!rel.rd_rel.relispopulated) {
        throw ereport(21, $c, 840, 'BeginCopyTo')(errcode(1088), errmsg("cannot copy from unpopulated materialized view \"%s\"", rel.rd_rel.relname.data), errhint("Use the REFRESH MATERIALIZED VIEW command."));
      }
    } else if (rel.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
      throw ereport(21, $c, 847, 'BeginCopyTo')(errcode(151027844), errmsg("cannot copy from foreign table \"%s\"", rel.rd_rel.relname.data), errhint("Try the COPY (SELECT ...) TO variant."));
    } else if (rel.rd_rel.relkind === RELKIND_SEQUENCE) {
      throw ereport(21, $c, 853, 'BeginCopyTo')(errcode(151027844), errmsg("cannot copy from sequence \"%s\"", rel.rd_rel.relname.data));
    } else if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
      // Collect OIDs of relation containing data, so that later
      // DoCopyTo can copy the data from them.
      children = find_all_inheritors(rel.rd_id, AccessShareLock, null);
      {
        let child: Oid = 0;
        let child__outerloop: Oid = 1;
        for (; child__outerloop; child__outerloop = 0) {
          for (let child__state = { l: children, i: 0 } as ForEachState; child__state.l !== null && child__state.i < child__state.l.length && (child = ListCell.at(child__state.l.elements, child__state.i).oid_value, true); child__state.i++) {
            const relkind: number = get_rel_relkind(child);
            if (relkind === RELKIND_FOREIGN_TABLE) {
              const relation_name: Ptr = get_rel_name(child);
              throw ereport(21, $c, 873, 'BeginCopyTo')(errcode(151027844), errmsg("cannot copy from foreign table \"%s\"", relation_name), errdetail("Partition \"%s\" is a foreign table in partitioned table \"%s\".", relation_name, rel.rd_rel.relname.data), errhint("Try the COPY (SELECT ...) TO variant."));
            }
            // Unlogged partitions are inaccessible during recovery.
            if (RecoveryInProgress() && get_rel_persistence(child) === RELPERSISTENCE_UNLOGGED) {
              const relation_name: Ptr = get_rel_name(child);
              throw ereport(21, $c, 887, 'BeginCopyTo')(errcode(1088), errmsg("cannot access temporary or unlogged relations during recovery"), errdetail("Partition \"%s\" is an unlogged table in partitioned table \"%s\".", relation_name, rel.rd_rel.relname.data));
            }
            // Exclude tables with no data
            if (relkind === 112 /* 'p' */ || relkind === 73 /* 'I' */) {
              children = child__state.l = list_delete_nth_cell(children, child__state.i--);
            }
          }
        }
      }
    } else {
      throw ereport(21, $c, 900, 'BeginCopyTo')(errcode(151027844), errmsg("cannot copy from non-table relation \"%s\"", rel.rd_rel.relname.data));
    }
  }
  // Temporary and unlogged relations are inaccessible during recovery.
  if (rel !== null && rel.rd_rel.relpersistence !== 112 /* 'p' */ && RecoveryInProgress()) {
    throw ereport(21, $c, 908, 'BeginCopyTo')(errcode(1088), errmsg("cannot access temporary or unlogged relations during recovery"));
  }
  // Allocate workspace and zero all fields
  cstate = new CopyToStateData();
  // We allocate everything used by a cstate in a new memory context. This
  // avoids memory leaks during repeated use of COPY in a query.
  cstate.copycontext = AllocSetContextCreateInternal(CurrentMemoryContext, $("COPY"), 0, 8192, 8388608);
  oldcontext = MemoryContextSwitchTo(cstate.copycontext);
  // Extract options from the statement node tree
  ProcessCopyOptions(pstate, cstate.opts, false, options); // is_from
  // Set format routine
  cstate.routine = CopyToGetRoutine(cstate.opts);
  // Process the source/target relation or query
  if (rel) {
    cstate.rel = rel;
    tupDesc = cstate.rel.rd_att;
    cstate.partitions = children;
    cstate.tupDesc = tupDesc;
  } else {
    let rewritten: List = null;
    let query: Query = null;
    let plan: PlannedStmt = null;
    let dest: DestReceiver = null;
    cstate.rel = null;
    cstate.partitions = null;
    // Run parse analysis and rewrite.  Note this also acquires sufficient
    // locks on the source table(s).
    rewritten = pg_analyze_and_rewrite_fixedparams(raw_query, pstate.p_sourcetext, null, 0, null);
    // check that we got back something we can work with
    if (rewritten === null) {
      throw ereport(21, $c, 963, 'BeginCopyTo')(errcode(1088), errmsg("DO INSTEAD NOTHING rules are not supported for COPY"));
    } else if (list_length(rewritten) > 1) {
      let lc: ListCell = null;
      // examine queries to determine which error message to issue
      for (let lc__state = { l: rewritten, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const q: Query = lc.ptr_value;
        if (q.querySource === QSRC_QUAL_INSTEAD_RULE) {
          throw ereport(21, $c, 977, 'BeginCopyTo')(errcode(1088), errmsg("conditional DO INSTEAD rules are not supported for COPY"));
        }
        if (q.querySource === QSRC_NON_INSTEAD_RULE) {
          throw ereport(21, $c, 981, 'BeginCopyTo')(errcode(1088), errmsg("DO ALSO rules are not supported for COPY"));
        }
      }
      throw ereport(21, $c, 986, 'BeginCopyTo')(errcode(1088), errmsg("multi-statement DO INSTEAD rules are not supported for COPY"));
    }
    query = list_nth_cell(rewritten, 0).ptr_value;
    // The grammar allows SELECT INTO, but we don't support that
    if (query.utilityStmt !== null && query.utilityStmt.type === T_CreateTableAsStmt) {
      throw ereport(21, $c, 996, 'BeginCopyTo')(errcode(1088), errmsg("COPY (SELECT INTO) is not supported"));
    }
    // The only other utility command we could see is NOTIFY
    if (query.utilityStmt !== null) {
      throw ereport(21, $c, 1002, 'BeginCopyTo')(errcode(1088), errmsg("COPY query must not be a utility command"));
    }
    // Similarly the grammar doesn't enforce the presence of a RETURNING
    // clause, but this is required here.
    if (query.commandType !== CMD_SELECT && query.returningList === null) {
      throw ereport(21, $c, 1018, 'BeginCopyTo')(errcode(1088), errmsg("COPY query must have a RETURNING clause"));
    }
    // plan the query
    plan = pg_plan_query(query, pstate.p_sourcetext, CURSOR_OPT_PARALLEL_OK, null, null);
    // With row-level security and a user using "COPY relation TO", we
    // have to convert the "COPY relation TO" to a query-based COPY (eg:
    // "COPY (SELECT * FROM ONLY relation) TO"), to allow the rewriter to
    // add in any RLS clauses.
    //
    // When this happens, we are passed in the relid of the originally
    // found relation (which we have locked).  As the planner will look up
    // the relation again, we double-check here to make sure it found the
    // same one that we have locked.
    if (queryRelId !== InvalidOid) {
      // Note that with RLS involved there may be multiple relations,
      // and while the one we need is almost certainly first, we don't
      // make any guarantees of that in the planner, so check the whole
      // list and make sure we find the original relation.
      if (!list_member_oid(plan.relationOids, queryRelId)) {
        throw ereport(21, $c, 1047, 'BeginCopyTo')(errcode(325), errmsg("relation referenced by COPY statement has changed"));
      }
    }
    // Use a snapshot with an updated command ID to ensure this query sees
    // results of any previously executed queries.
    PushCopiedSnapshot(GetActiveSnapshot());
    UpdateActiveSnapshotCommandId();
    // Create dest receiver for COPY OUT
    dest = CreateDestReceiver(DestCopyOut);
    (dest as any as DR_copy).cstate = cstate;
    // Create a QueryDesc requesting no output
    cstate.queryDesc = CreateQueryDesc(plan, pstate.p_sourcetext, GetActiveSnapshot(), null, dest, null, null, 0);
    // Call ExecutorStart to prepare the plan for execution.
    //
    // ExecutorStart computes a result tupdesc for us
    ExecutorStart(cstate.queryDesc, 0);
    tupDesc = cstate.queryDesc.tupDesc;
    tupDesc = BlessTupleDesc(tupDesc);
    cstate.tupDesc = tupDesc;
  }
  // Generate or convert list of attributes to process
  cstate.attnumlist = CopyGetAttnums(tupDesc, cstate.rel, attnamelist);
  // Set up JSON-specific state
  if (cstate.opts.format === COPY_FORMAT_JSON) {
    cstate.json_buf = makeStringInfo();
    // Build a projected TupleDesc describing only the selected columns so
    // that composite_to_json() emits the right column names and types;
    // needed when an explicit column list was given (possibly with a
    // different column order) or when generated columns are excluded from
    // the output.
    if (rel !== null && (attnamelist !== null || list_length(cstate.attnumlist) < tupDesc.natts)) {
      const natts: number = list_length(cstate.attnumlist);
      let resultDesc: TupleDescData = null;
      resultDesc = CreateTemplateTupleDesc(natts);
      {
        let attnum: number = 0;
        let attnum__outerloop: number = 1;
        for (; attnum__outerloop; attnum__outerloop = 0) {
          for (let attnum__state = { l: cstate.attnumlist, i: 0 } as ForEachState; attnum__state.l !== null && attnum__state.i < attnum__state.l.length && (attnum = ListCell.at(attnum__state.l.elements, attnum__state.i).int_value, true); attnum__state.i++) {
            const attr: FormData_pg_attribute = TupleDescAttr(tupDesc, attnum - 1);
            TupleDescInitEntry(resultDesc, toInt16(attnum__state.i + 1), attr.attname.data, attr.atttypid, attr.atttypmod, attr.attndims);
          }
        }
      }
      TupleDescFinalize(resultDesc);
      cstate.tupDesc = BlessTupleDesc(resultDesc);
      // Pre-allocate arrays for projecting selected column values into
      // sequential positions matching the custom TupleDesc.
      cstate.json_projvalues = newArray<Datum>(natts, 0);
      cstate.json_projnulls = newArray(natts, false);
    }
  }
  num_phys_attrs = tupDesc.natts;
  // Convert FORCE_QUOTE name list to per-column flags, check validity
  cstate.opts.force_quote_flags = newArray(num_phys_attrs, false);
  if (cstate.opts.force_quote_all) {
    fillAs(cstate.opts.force_quote_flags, "bool", 1, num_phys_attrs * 1);
  } else if (cstate.opts.force_quote) {
    let attnums: List = null;
    let cur: ListCell = null;
    attnums = CopyGetAttnums(tupDesc, cstate.rel, cstate.opts.force_quote);
    for (let cur__state = { l: attnums, i: 0 } as ForEachState; cur__state.l !== null && cur__state.i < cur__state.l.length ? (cur = ListCell.at(cur__state.l.elements, cur__state.i), 1) : (cur = null, 0); cur__state.i++) {
      const attnum: number = cur.int_value;
      const attr: FormData_pg_attribute = TupleDescAttr(tupDesc, attnum - 1);
      if (!list_member_int(cstate.attnumlist, attnum)) {
        throw ereport(21, $c, 1149, 'BeginCopyTo')(errcode(393348), errmsg("%s column \"%s\" not referenced by COPY", "FORCE_QUOTE", attr.attname.data));
      }
      // - translator: %s is the name of a COPY option, e.g. FORCE_NOT_NULL
      cstate.opts.force_quote_flags[attnum - 1] = true;
    }
  }
  // Use client encoding when ENCODING option is not specified.
  if (cstate.opts.file_encoding < 0) {
    cstate.file_encoding = pg_get_client_encoding();
  } else {
    cstate.file_encoding = cstate.opts.file_encoding;
  }
  // Set up encoding conversion info if the file and server encodings differ
  // (see also pg_server_to_any).
  if (cstate.file_encoding === GetDatabaseEncoding() || cstate.file_encoding === PG_SQL_ASCII) {
    cstate.need_transcoding = false;
  } else {
    cstate.need_transcoding = true;
  }
  // See Multibyte encoding comment above
  cstate.encoding_embeds_ascii = cstate.file_encoding > PG_KOI8U && cstate.file_encoding < _PG_LAST_ENCODING_;
  cstate.copy_dest = COPY_FILE; // default
  const progress_vals = new BigInt64Array([2n, 0n]);
  if (data_dest_cb) {
    progress_vals[1] = 4n;
    cstate.copy_dest = COPY_CALLBACK;
    cstate.data_dest_cb = data_dest_cb;
  } else if (pipe) {
    progress_vals[1] = 3n; // the grammar does not allow this
    if (whereToSendOutput !== DestRemote) {
      cstate.copy_file = stdout;
    }
  } else {
    cstate.filename = pstrdup(filename);
    cstate.is_program = is_program;
    if (is_program) {
      progress_vals[1] = 2n;
      cstate.copy_file = OpenPipeStream(cstate.filename, $("w"));
      if (cstate.copy_file === null) {
        throw ereport(21, $c, 1203, 'BeginCopyTo')(errcode_for_file_access(), errmsg("could not execute command \"%s\": %m", cstate.filename));
      }
    } else {
      let oumask: number = 0; // Pre-existing umask value
      progress_vals[1] = 1n;
      // Prevent write to relative path ... too easy to shoot oneself in
      // the foot by overwriting a database file ...
      if (filename.$m.i8[filename.$o] !== 47 /* \x2f */) {
        throw ereport(21, $c, 1220, 'BeginCopyTo')(errcode(33579140), errmsg("relative path not allowed for COPY to file"));
      }
      oumask = umask(S_IWGRP | S_IWOTH);
      const $ctx1 = tryStart();
      try {
        {
          cstate.copy_file = AllocateFile(cstate.filename, $("w"));
        }
      } finally {
        finallyError($ctx1);
        {
          umask(oumask);
        }
      }
      if (cstate.copy_file === null) {
        // copy errno because ereport subfunctions might change it
        const save_errno: number = errno;
        throw ereport(21, $c, 1239, 'BeginCopyTo')(errcode_for_file_access(), errmsg("could not open file \"%s\" for writing: %m", cstate.filename), save_errno === 2 || save_errno === 13 ? errhint("COPY TO instructs the PostgreSQL server process to write a file. You may want a client-side facility such as psql's \\copy.") : 0);
      }
      const st = new stat_();
      if (fstat(fileno(cstate.copy_file), st)) {
        throw ereport(21, $c, 1249, 'BeginCopyTo')(errcode_for_file_access(), errmsg("could not stat file \"%s\": %m", cstate.filename));
      }
      if ((st.st_mode & 61440) === 16384) {
        throw ereport(21, $c, 1255, 'BeginCopyTo')(errcode(151027844), errmsg("\"%s\" is a directory", cstate.filename));
      }
    }
  }
  // initialize progress
  pgstat_progress_start_command(PROGRESS_COMMAND_COPY, cstate.rel ? cstate.rel.rd_id : InvalidOid);
  const progress_cols = new Int32Array([PROGRESS_COPY_COMMAND, PROGRESS_COPY_TYPE]);
  pgstat_progress_update_multi_param(2, progress_cols, progress_vals);
  cstate.bytes_processed = 0n;
  MemoryContextSwitchTo(oldcontext);
  return cstate;
}

/** Clean up storage and release resources for COPY TO. */
export function EndCopyTo(cstate: CopyToStateData): void {
  if (cstate.queryDesc !== null) {
    // Close down the query and free resources.
    ExecutorFinish(cstate.queryDesc);
    ExecutorEnd(cstate.queryDesc);
    FreeQueryDesc(cstate.queryDesc);
    PopActiveSnapshot();
  }
  // Clean up storage
  EndCopy(cstate);
}

/**
 * Copy from relation or query TO file.
 *
 * Returns the number of rows processed.
 */
export function DoCopyTo(cstate: CopyToStateData): bigint {
  const pipe: boolean = cstate.filename === null && cstate.data_dest_cb === null;
  const fe_copy: boolean = pipe && whereToSendOutput === DestRemote;
  let tupDesc: TupleDescData = null;
  let num_phys_attrs: number = 0;
  let cur: ListCell = null;
  const processed = [0n];
  if (fe_copy) {
    SendCopyBegin(cstate);
  }
  if (cstate.rel) {
    tupDesc = cstate.rel.rd_att;
  } else {
    tupDesc = cstate.queryDesc.tupDesc;
  }
  num_phys_attrs = tupDesc.natts;
  cstate.opts.null_print_client = cstate.opts.null_print; // default
  // We use fe_msgbuf as a per-row buffer regardless of copy_dest
  cstate.fe_msgbuf = makeStringInfo();
  // Get info about the columns we need to process.
  cstate.out_functions = allocObjs(FmgrInfo, num_phys_attrs);
  for (let cur__state = { l: cstate.attnumlist, i: 0 } as ForEachState; cur__state.l !== null && cur__state.i < cur__state.l.length ? (cur = ListCell.at(cur__state.l.elements, cur__state.i), 1) : (cur = null, 0); cur__state.i++) {
    const attnum: number = cur.int_value;
    const attr: FormData_pg_attribute = TupleDescAttr(tupDesc, attnum - 1);
    cstate.routine.CopyToOutFunc(cstate, attr.atttypid, FmgrInfo.at(cstate.out_functions, attnum - 1));
  }
  // Create a temporary memory context that we can reset once per row to
  // recover palloc'd memory.  This avoids any problems with leaks inside
  // datatype output routines, and should be faster than retail pfree's
  // anyway.  (We don't need a whole econtext as CopyFrom does.)
  cstate.rowcontext = AllocSetContextCreateInternal(CurrentMemoryContext, $("COPY TO"), 0, 8192, 8388608);
  cstate.routine.CopyToStart(cstate, tupDesc);
  if (cstate.rel) {
    // If COPY TO source table is a partitioned table, then open each
    // partition and process each individual partition.
    if (cstate.rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
      {
        let child: Oid = 0;
        let child__outerloop: Oid = 1;
        for (; child__outerloop; child__outerloop = 0) {
          for (let child__state = { l: cstate.partitions, i: 0 } as ForEachState; child__state.l !== null && child__state.i < child__state.l.length && (child = ListCell.at(child__state.l.elements, child__state.i).oid_value, true); child__state.i++) {
            let scan_rel: RelationData = null;
            // We already got the lock in BeginCopyTo
            scan_rel = table_open(child, NoLock);
            CopyRelationTo(cstate, scan_rel, cstate.rel, processed);
            table_close(scan_rel, NoLock);
          }
        }
      }
    } else {
      CopyRelationTo(cstate, cstate.rel, null, processed);
    }
  } else {
    // run the plan --- the dest receiver will send tuples
    ExecutorRun(cstate.queryDesc, ForwardScanDirection, 0n);
    processed[0] = (cstate.queryDesc.dest as any as DR_copy).processed;
  }
  cstate.routine.CopyToEnd(cstate);
  MemoryContextDelete(cstate.rowcontext);
  if (fe_copy) {
    SendCopyEnd(cstate);
  }
  return processed[0];
}

/**
 * Scans a single table and exports its rows to the COPY destination.
 *
 * root_rel can be set to the root table of rel if rel is a partition
 * table so that we can send tuples in root_rel's rowtype, which might
 * differ from individual partitions.
 */
export function CopyRelationTo(cstate: CopyToStateData, rel: RelationData, root_rel: RelationData, processed: Arr<bigint>): void {
  let slot: TupleTableSlot = null;
  let scandesc: TableScanDescData = null;
  let map: AttrMap = null;
  let root_slot: TupleTableSlot = null;
  scandesc = table_beginscan(rel, GetActiveSnapshot(), 0, null, SO_NONE);
  slot = table_slot_create(rel, null);
  // If we are exporting partition data here, we check if converting tuples
  // to the root table's rowtype, because a partition might have column
  // order different than its root table.
  if (root_rel !== null) {
    root_slot = table_slot_create(root_rel, null);
    map = build_attrmap_by_name_if_req(rel.rd_att, root_rel.rd_att, false);
  }
  while (table_scan_getnextslot(scandesc, ForwardScanDirection, slot)) {
    let copyslot: TupleTableSlot = null;
    CHECK_FOR_INTERRUPTS();
    if (map !== null) {
      copyslot = execute_attr_map_slot(map, slot, root_slot);
    } else {
      // Deconstruct the tuple
      slot_getallattrs(slot);
      copyslot = slot;
    }
    // Format and send the data
    CopyOneRowTo(cstate, copyslot);
    // Increment the number of processed tuples, and report the progress.
    pgstat_progress_update_param(PROGRESS_COPY_TUPLES_PROCESSED, BigInt.asIntN(64, ++processed[0]));
  }
  ExecDropSingleTupleTableSlot(slot);
  if (root_slot !== null) {
    ExecDropSingleTupleTableSlot(root_slot);
  }
  if (map !== null) {
    free_attrmap(map);
  }
  table_endscan(scandesc);
}

/** Emit one row during DoCopyTo(). */
export function CopyOneRowTo(cstate: CopyToStateData, slot: TupleTableSlot): void {
  let oldcontext: MemoryContextData = null;
  MemoryContextReset(cstate.rowcontext);
  oldcontext = MemoryContextSwitchTo(cstate.rowcontext);
  // Make sure the tuple is fully deconstructed
  slot_getallattrs(slot);
  cstate.routine.CopyToOneRow(cstate, slot);
  MemoryContextSwitchTo(oldcontext);
}

/** Send text representation of one attribute, with conversion and escaping */
export function CopyAttributeOutText(cstate: CopyToStateData, string: Ptr): void {
  let $tmp: Ptr;
  let ptr$: Mem = null, ptr = 0;
  let start: Ptr = null;
  let c: number = 0;
  const delimc: number = cstate.opts.delim.$i8(0);
  if (cstate.need_transcoding) {
    ptr$ = memOf($tmp = pg_server_to_any(string, strlen(string) | 0, cstate.file_encoding)), ptr = offOf($tmp);
  } else {
    ptr$ = memOf(string), ptr = offOf(string);
  }
  // We have to grovel through the string searching for control characters
  // and instances of the delimiter character.  In most cases, though, these
  // are infrequent.  To avoid overhead from calling CopySendData once per
  // character, we dump out all characters between escaped characters in a
  // single call.  The loop invariant is that the data from "start" to "ptr"
  // can be sent literally, but hasn't yet been.
  //
  // We can skip pg_encoding_mblen() overhead when encoding is safe, because
  // in valid backend encodings, extra bytes of a multibyte character never
  // look like ASCII.  This loop is sufficiently performance-critical that
  // it's worth making two copies of it to get the IS_HIGHBIT_SET() test out
  // of the normal safe-encoding path.
  if (cstate.encoding_embeds_ascii) {
    start = ptrTo(ptr$, ptr);
    while ((c = ptr$.i8[ptr]) !== 0 /* \x0 */) {
      if ((c & 0xff) < 0x20) {
        // \r and \n must be escaped, the others are traditional. We
        // prefer to dump these using the C-like notation, rather than
        // a backslash and the literal character, because it makes the
        // dump file a bit more proof against Microsoftish data
        // mangling.
        switch (c) {
          case 8 /* \x8 */:
            c = 98 /* 'b' */;
            break;
          case 12 /* \xc */:
            c = 102 /* 'f' */;
            break;
          case 10 /* \xa */:
            c = 110 /* 'n' */;
            break;
          case 13 /* \xd */:
            c = 114 /* 'r' */;
            break;
          case 9 /* \x9 */:
            c = 116 /* 't' */;
            break;
          case 11 /* \xb */:
            c = 118 /* 'v' */;
            break;
          default:
            // If it's the delimiter, must backslash it
            if (c === delimc) {
              break;
            }
            // All ASCII control chars are length 1
            ptr++;
            continue;
        }
        // fall to end of loop
        // if we get here, we need to convert the control char
        if (ptr > start.$o) {
          CopySendData(cstate, start, ptr - start.$o | 0);
        }
        CopySendChar(cstate, 92 /* '\' */);
        CopySendChar(cstate, c);
        start = ptrTo(ptr$, ++ptr); // do not include char in next run
      } else if (c === 92 /* '\' */ || c === delimc) {
        if (ptr > start.$o) {
          CopySendData(cstate, start, ptr - start.$o | 0);
        }
        CopySendChar(cstate, 92 /* '\' */);
        start = ptrTo(ptr$, ptr++); // we include char in next run
      } else if (c & 0xff & 0x80) {
        ptr += pg_encoding_mblen(cstate.file_encoding, ptrTo(ptr$, ptr));
      } else {
        ptr++;
      }
    }
  } else {
    start = ptrTo(ptr$, ptr);
    while ((c = ptr$.i8[ptr]) !== 0 /* \x0 */) {
      if ((c & 0xff) < 0x20) {
        // \r and \n must be escaped, the others are traditional. We
        // prefer to dump these using the C-like notation, rather than
        // a backslash and the literal character, because it makes the
        // dump file a bit more proof against Microsoftish data
        // mangling.
        switch (c) {
          case 8 /* \x8 */:
            c = 98 /* 'b' */;
            break;
          case 12 /* \xc */:
            c = 102 /* 'f' */;
            break;
          case 10 /* \xa */:
            c = 110 /* 'n' */;
            break;
          case 13 /* \xd */:
            c = 114 /* 'r' */;
            break;
          case 9 /* \x9 */:
            c = 116 /* 't' */;
            break;
          case 11 /* \xb */:
            c = 118 /* 'v' */;
            break;
          default:
            // If it's the delimiter, must backslash it
            if (c === delimc) {
              break;
            }
            // All ASCII control chars are length 1
            ptr++;
            continue;
        }
        // fall to end of loop
        // if we get here, we need to convert the control char
        if (ptr > start.$o) {
          CopySendData(cstate, start, ptr - start.$o | 0);
        }
        CopySendChar(cstate, 92 /* '\' */);
        CopySendChar(cstate, c);
        start = ptrTo(ptr$, ++ptr); // do not include char in next run
      } else if (c === 92 /* '\' */ || c === delimc) {
        if (ptr > start.$o) {
          CopySendData(cstate, start, ptr - start.$o | 0);
        }
        CopySendChar(cstate, 92 /* '\' */);
        start = ptrTo(ptr$, ptr++); // we include char in next run
      } else {
        ptr++;
      }
    }
  }
  if (ptr > start.$o) {
    CopySendData(cstate, start, ptr - start.$o | 0);
  }
}

/**
 * Send text representation of one attribute, with conversion and
 * CSV-style escaping
 */
export function CopyAttributeOutCSV(cstate: CopyToStateData, string: Ptr, use_quote: boolean): void {
  let $tmp: Ptr;
  let ptr$: Mem = null, ptr = 0;
  let start: Ptr = null;
  let c: number = 0;
  const delimc: number = cstate.opts.delim.$i8(0);
  const quotec: number = cstate.opts.quote.$i8(0);
  const escapec: number = cstate.opts.escape.$i8(0);
  const single_attr: boolean = list_length(cstate.attnumlist) === 1;
  // force quoting if it matches null_print (before conversion!)
  if (!use_quote && strcmp(string, cstate.opts.null_print) === 0) {
    use_quote = true;
  }
  if (cstate.need_transcoding) {
    ptr$ = memOf($tmp = pg_server_to_any(string, strlen(string) | 0, cstate.file_encoding)), ptr = offOf($tmp);
  } else {
    ptr$ = memOf(string), ptr = offOf(string);
  }
  // Make a preliminary pass to discover if it needs quoting
  if (!use_quote) {
    // Quote '\.' if it appears alone on a line, so that it will not be
    // interpreted as an end-of-data marker.  (PG 18 and up will not
    // interpret '\.' in CSV that way, except in embedded-in-SQL data; but
    // we want the data to be loadable by older versions too.  Also, this
    // avoids breaking clients that are still using PQgetline().)
    if (single_attr && strcmp(ptrTo(ptr$, ptr), $("\\.")) === 0) {
      use_quote = true;
    } else {
      let tptr$: Mem = ptr$, tptr = ptr;
      while ((c = tptr$.i8[tptr]) !== 0 /* \x0 */) {
        if (c === delimc || c === quotec || c === 10 /* \xa */ || c === 13 /* \xd */) {
          use_quote = true;
          break;
        }
        if ((c & 0xff & 0x80) !== 0 && cstate.encoding_embeds_ascii) {
          tptr += pg_encoding_mblen(cstate.file_encoding, ptrTo(tptr$, tptr));
        } else {
          tptr++;
        }
      }
    }
  }
  if (use_quote) {
    CopySendChar(cstate, quotec);
    // We adopt the same optimization strategy as in CopyAttributeOutText
    start = ptrTo(ptr$, ptr);
    while ((c = ptr$.i8[ptr]) !== 0 /* \x0 */) {
      if (c === quotec || c === escapec) {
        if (ptr > start.$o) {
          CopySendData(cstate, start, ptr - start.$o | 0);
        }
        CopySendChar(cstate, escapec);
        start = ptrTo(ptr$, ptr); // we include char in next run
      }
      if ((c & 0xff & 0x80) !== 0 && cstate.encoding_embeds_ascii) {
        ptr += pg_encoding_mblen(cstate.file_encoding, ptrTo(ptr$, ptr));
      } else {
        ptr++;
      }
    }
    if (ptr > start.$o) {
      CopySendData(cstate, start, ptr - start.$o | 0);
    }
    CopySendChar(cstate, quotec);
  } else {
    // If it doesn't need quoting, we can just dump it as-is
    CopySendString(cstate, ptrTo(ptr$, ptr));
  }
}

/** copy_dest_startup --- executor startup */
export function copy_dest_startup(self: DestReceiver, operation: number, typeinfo: TupleDescData): void {
  // no-op
}

/** copy_dest_receive --- receive one tuple */
export function copy_dest_receive(slot: TupleTableSlot, self: DestReceiver): boolean {
  const myState: DR_copy = self as any as DR_copy;
  const cstate: CopyToStateData = myState.cstate;
  // Send the data
  CopyOneRowTo(cstate, slot);
  // Increment the number of processed tuples, and report the progress
  pgstat_progress_update_param(PROGRESS_COPY_TUPLES_PROCESSED, BigInt.asIntN(64, ++myState.processed));
  return true;
}

/** copy_dest_shutdown --- executor end */
export function copy_dest_shutdown(self: DestReceiver): void {
  // no-op
}

/** copy_dest_destroy --- release DestReceiver object */
export function copy_dest_destroy(self: DestReceiver): void {
  pfree(self);
}

/** CreateCopyDestReceiver -- create a suitable DestReceiver object */
export function CreateCopyDestReceiver(): DestReceiver {
  const self: DR_copy = new DR_copy();
  self.receiveSlot = copy_dest_receive;
  self.rStartup = copy_dest_startup;
  self.rShutdown = copy_dest_shutdown;
  self.rDestroy = copy_dest_destroy;
  self.mydest = DestCopyOut;
  self.cstate = null; // will be set later
  self.processed = 0n;
  return self;
}
