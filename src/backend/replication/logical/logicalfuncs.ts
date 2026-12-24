// logicalfuncs.c
//
//    Support functions for using logical decoding and management of
//    logical replication slots via SQL.
//
//
// Copyright (c) 2012-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/replication/logical/logicalfuncs.c
import { GetFlushRecPtr, RecoveryInProgress } from '../../access/transam/xlog.ts';
import { XLogBeginRead, XLogReadRecord } from '../../access/transam/xlogreader.ts';
import { GetXLogReplayRecPtr } from '../../access/transam/xlogrecovery.ts';
import { read_local_xlog_page, wal_segment_close, wal_segment_open } from '../../access/transam/xlogutils.ts';
import { lappend } from '../../nodes/list.ts';
import { makeDefElem } from '../../nodes/makefuncs.ts';
import { makeString } from '../../nodes/value.ts';
import { LogicalDecodingProcessRecord } from './decode.ts';
import { CheckLogicalDecodingRequirements, CreateDecodingContext, FreeDecodingContext, LogicalConfirmReceivedLocation } from './logical.ts';
import { LogLogicalMessage } from './message.ts';
import { CheckSlotPermissions, MyReplicationSlot, ReplicationSlotAcquire, ReplicationSlotMarkDirty, ReplicationSlotRelease, WaitForStandbyConfirmation } from '../slot.ts';
import { array_contains_nulls, deconstruct_array_builtin } from '../../utils/adt/arrayfuncs.ts';
import { format_procedure } from '../../utils/adt/regproc.ts';
import { cstring_to_text_with_len, text_to_cstring } from '../../utils/adt/varlena.ts';
import { InvalidateSystemCaches } from '../../utils/cache/inval.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { pg_detoast_datum, pg_detoast_datum_packed } from '../../utils/fmgr/fmgr.ts';
import { InitMaterializedSRF } from '../../utils/fmgr/funcapi.ts';
import { CurrentResourceOwner } from '../../utils/resowner/resowner.ts';
import { tuplestore_putvalues } from '../../utils/sort/tuplestore.ts';
import { resetStringInfo } from '../../../common/stringinfo.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { XLogReaderRoutine } from '../../../include/access/xlogreader.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { TEXTOID } from '../../../include/catalog/pg_type_d.ts';
import { OUTPUT_PLUGIN_TEXTUAL_OUTPUT } from '../../../include/replication/output_plugin.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { MaxAllocSize } from '../../../include/utils/memutils.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { DatumGetLSN, LSNGetDatum } from '../../../include/utils/pg_lsn.inline.ts';
import { Arr, Datum, Layout, Ptr, Struct, elemAt, fillAs, newArray, struct } from '../../../runtime/c.ts';
import { DatumGetBool, DatumGetInt32, DatumGetName, DatumGetPointer, TransactionIdGetDatum, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { catchError, elog, ereport, rethrow, tryEnd, tryStart } from '../../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import type { Tuplestorestate } from '../../utils/sort/tuplestore.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { XLogRecord } from '../../../include/access/xlogrecord.ts';
import type { NameData, TransactionId } from '../../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { LogicalDecodingContext } from '../../../include/replication/logical.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';

/** Private data for writing out data */
export class DecodingOutputState extends Struct {
  tupstore: Tuplestorestate = null;
  tupdesc: TupleDescData = null;
  binary_output: boolean = false;
  returned_rows: bigint = 0n;
  $copy(s: any): void { this.tupstore = s.tupstore; this.tupdesc = s.tupdesc; this.binary_output = s.binary_output; this.returned_rows = s.returned_rows; }
  $clear(): void { this.tupstore = null; this.tupdesc = null; this.binary_output = false; this.returned_rows = 0n; }
  static at(p: DecodingOutputState, i: number): DecodingOutputState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["tupstore", 0, "ptr", 0], ["tupdesc", 8, "ptr", 0], ["binary_output", 16, "bool", 0], ["returned_rows", 24, "i64", 0]];
}

/** For error reports. */
const $c = 'logicalfuncs.c';

// Private data for writing out data

/** Prepare for an output plugin write. */
export function LogicalOutputPrepareWrite(ctx: LogicalDecodingContext, lsn: XLogRecPtr, xid: TransactionId, last_write: boolean): void {
  resetStringInfo(ctx.out);
}

/** Perform output plugin write into tuplestore. */
export function LogicalOutputWrite(ctx: LogicalDecodingContext, lsn: XLogRecPtr, xid: TransactionId, last_write: boolean): void {
  let p: DecodingOutputState = null;
  // SQL Datums can only be of a limited length...
  if (ctx.out.len > MaxAllocSize - VARHDRSZ) {
    throw elog(21, $c, 71, 'LogicalOutputWrite')("too much output for sql interface");
  }
  p = ctx.output_writer_private;
  const nulls = newArray(3, false);
  fillAs(nulls, "bool", 0, 3);
  const values = newArray<Datum>(3, 0);
  values[0] = LSNGetDatum(lsn);
  values[1] = TransactionIdGetDatum(xid);
  // Assert ctx->out is in database encoding when we're writing textual
  // output.
  if (!p.binary_output) {
  }
  // ick, but cstring_to_text_with_len works for bytea perfectly fine
  values[2] = cstring_to_text_with_len(ctx.out.data, ctx.out.len) ?? 0;
  tuplestore_putvalues(p.tupstore, p.tupdesc, values, nulls);
  p.returned_rows++;
}

/** Helper function for the various SQL callable logical decoding functions. */
export function pg_logical_slot_get_changes_guts(fcinfo: FunctionCallInfoBaseData, confirm: boolean, binary: boolean): Datum {
  let name: NameData = null;
  let upto_lsn: XLogRecPtr = 0;
  let upto_nchanges: number = 0;
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  let per_query_ctx: MemoryContextData = null;
  let oldcontext: MemoryContextData = null;
  let end_of_wal: XLogRecPtr = 0;
  let wait_for_wal_lsn: XLogRecPtr = 0;
  let ctx: LogicalDecodingContext = null;
  const old_resowner: ResourceOwnerData = CurrentResourceOwner;
  let arr: ArrayType = null;
  let ndim: number = 0;
  let options: List = null;
  let p: DecodingOutputState = null;
  CheckSlotPermissions();
  CheckLogicalDecodingRequirements(false);
  if (fcinfo.args[0].isnull) {
    throw ereport(21, $c, 121, 'pg_logical_slot_get_changes_guts')(errcode(67108994), errmsg("slot name must not be null"));
  }
  name = DatumGetName(fcinfo.args[0].value);
  if (fcinfo.args[1].isnull) {
    upto_lsn = InvalidXLogRecPtr;
  } else {
    upto_lsn = DatumGetLSN(fcinfo.args[1].value);
  }
  if (fcinfo.args[2].isnull) {
    upto_nchanges = 0;
  } else {
    upto_nchanges = DatumGetInt32(fcinfo.args[2].value);
  }
  if (fcinfo.args[3].isnull) {
    throw ereport(21, $c, 137, 'pg_logical_slot_get_changes_guts')(errcode(67108994), errmsg("options array must not be null"));
  }
  arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[3].value)));
  // state to write output to
  p = new DecodingOutputState();
  p.binary_output = binary;
  per_query_ctx = rsinfo.econtext.ecxt_per_query_memory;
  oldcontext = MemoryContextSwitchTo(per_query_ctx);
  // Deconstruct options array
  ndim = arr.ndim;
  if (ndim > 1) {
    throw ereport(21, $c, 154, 'pg_logical_slot_get_changes_guts')(errcode(1088), errmsg("array must be one-dimensional"));
  } else if (array_contains_nulls(arr)) {
    throw ereport(21, $c, 160, 'pg_logical_slot_get_changes_guts')(errcode(1088), errmsg("array must not contain nulls"));
  } else if (ndim === 1) {
    const nelems = [0];
    const datum_opts = [null] as Arr<Arr<Datum>>;
    let i: number = 0;
    deconstruct_array_builtin(arr, TEXTOID, datum_opts, null, nelems);
    if (nelems[0] % 2 !== 0) {
      throw ereport(21, $c, 175, 'pg_logical_slot_get_changes_guts')(errcode(1088), errmsg("array must have even number of elements"));
    }
    for (i = 0; i < nelems[0]; i += 2) {
      const optname: Ptr = text_to_cstring(DatumGetPointer(datum_opts[0][i]));
      const opt: Ptr = text_to_cstring(DatumGetPointer(datum_opts[0][i + 1]));
      options = lappend(options, makeDefElem(optname, makeString(opt) as any as Node, -1));
    }
  }
  InitMaterializedSRF(fcinfo, 0);
  p.tupstore = rsinfo.setResult;
  p.tupdesc = rsinfo.setDesc;
  // Compute the current end-of-wal.
  if (!RecoveryInProgress()) {
    end_of_wal = GetFlushRecPtr(null);
  } else {
    end_of_wal = GetXLogReplayRecPtr(null);
  }
  ReplicationSlotAcquire(name.data, true, true);
  const $ctx1 = tryStart();
  try {
    {
      // restart at slot's confirmed_flush
      ctx = CreateDecodingContext(InvalidXLogRecPtr, options, false, struct(XLogReaderRoutine, { page_read: read_local_xlog_page, segment_open: wal_segment_open, segment_close: wal_segment_close }), LogicalOutputPrepareWrite, LogicalOutputWrite, null);
      MemoryContextSwitchTo(oldcontext);
      // Check whether the output plugin writes textual output if that's
      // what we need.
      if (!binary && ctx.options.output_type !== OUTPUT_PLUGIN_TEXTUAL_OUTPUT) {
        throw ereport(21, $c, 222, 'pg_logical_slot_get_changes_guts')(errcode(1088), errmsg("logical decoding output plugin \"%s\" produces binary output, but function \"%s\" expects textual data", MyReplicationSlot.data.plugin.data, format_procedure(fcinfo.flinfo.fn_oid)));
      }
      // Wait for specified streaming replication standby servers (if any)
      // to confirm receipt of WAL up to wait_for_wal_lsn.
      if (upto_lsn === 0) {
        wait_for_wal_lsn = end_of_wal;
      } else {
        wait_for_wal_lsn = upto_lsn < end_of_wal ? upto_lsn : end_of_wal;
      }
      WaitForStandbyConfirmation(wait_for_wal_lsn);
      ctx.output_writer_private = p;
      // Decoding of WAL must start at restart_lsn so that the entirety of
      // xacts that committed after the slot's confirmed_flush can be
      // accumulated into reorder buffers.
      XLogBeginRead(ctx.reader, MyReplicationSlot.$m.getUn64(MyReplicationSlot.$o + 104 /* data.restart_lsn */));
      // invalidate non-timetravel entries
      InvalidateSystemCaches();
      // Decode until we run out of records
      while (ctx.reader.EndRecPtr < end_of_wal) {
        let record: XLogRecord = null;
        const errm = [null] as Arr<Ptr>;
        record = XLogReadRecord(ctx.reader, errm);
        if (errm[0]) {
          throw elog(21, $c, 259, 'pg_logical_slot_get_changes_guts')("could not find record for logical decoding: %s", errm[0]);
        }
        // The {begin_txn,change,commit_txn}_wrapper callbacks above will
        // store the description into our tuplestore.
        if (record !== null) {
          LogicalDecodingProcessRecord(ctx, ctx.reader);
          // We used to have bugs where logical decoding would fail to
          // preserve the resource owner.  Verify that that doesn't
          // happen anymore.  XXX this could be removed once it's been
          // battle-tested.
        }
        // check limits
        if (upto_lsn !== 0 && upto_lsn <= ctx.reader.EndRecPtr) {
          break;
        }
        if (upto_nchanges !== 0 && BigInt(upto_nchanges) <= p.returned_rows) {
          break;
        }
        CHECK_FOR_INTERRUPTS();
      }
      // Next time, start where we left off. (Hunting things, the family
      // business..)
      if (ctx.reader.EndRecPtr !== 0 && confirm) {
        LogicalConfirmReceivedLocation(ctx.reader.EndRecPtr);
        // If only the confirmed_flush_lsn has changed the slot won't get
        // marked as dirty by the above. Callers on the walsender
        // interface are expected to keep track of their own progress and
        // don't need it written out. But SQL-interface users cannot
        // specify their own start positions and it's harder for them to
        // keep track of their progress, so we should make more of an
        // effort to save it for them.
        //
        // Dirty the slot so it's written out at the next checkpoint.
        // We'll still lose its position on crash, as documented, but it's
        // better than always losing the position even on clean restart.
        ReplicationSlotMarkDirty();
      }
      // free context, call shutdown callback
      FreeDecodingContext(ctx);
      ReplicationSlotRelease();
      InvalidateSystemCaches();
    }
  } catch ($e) {
    catchError($e, $ctx1);
    {
      // clear all timetravel entries
      InvalidateSystemCaches();
      throw rethrow();
    }
  }
  tryEnd($ctx1);
  return 0;
}

/** SQL function returning the changestream as text, consuming the data. */
export function pg_logical_slot_get_changes(fcinfo: FunctionCallInfoBaseData): Datum {
  return pg_logical_slot_get_changes_guts(fcinfo, true, false);
}

/** SQL function returning the changestream as text, only peeking ahead. */
export function pg_logical_slot_peek_changes(fcinfo: FunctionCallInfoBaseData): Datum {
  return pg_logical_slot_get_changes_guts(fcinfo, false, false);
}

/** SQL function returning the changestream in binary, consuming the data. */
export function pg_logical_slot_get_binary_changes(fcinfo: FunctionCallInfoBaseData): Datum {
  return pg_logical_slot_get_changes_guts(fcinfo, true, true);
}

/** SQL function returning the changestream in binary, only peeking ahead. */
export function pg_logical_slot_peek_binary_changes(fcinfo: FunctionCallInfoBaseData): Datum {
  return pg_logical_slot_get_changes_guts(fcinfo, false, true);
}

/** SQL function for writing logical decoding message into WAL. */
export function pg_logical_emit_message_bytea(fcinfo: FunctionCallInfoBaseData): Datum {
  const transactional: boolean = DatumGetBool(fcinfo.args[0].value);
  const prefix: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value)));
  const data: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  const flush: boolean = DatumGetBool(fcinfo.args[3].value);
  let lsn: XLogRecPtr = 0;
  lsn = LogLogicalMessage(prefix, VARDATA_ANY(data), VARSIZE_ANY_EXHDR(data), transactional, flush);
  return LSNGetDatum(lsn);
}

export function pg_logical_emit_message_text(fcinfo: FunctionCallInfoBaseData): Datum {
  // bytea and text are compatible
  return pg_logical_emit_message_bytea(fcinfo);
}
