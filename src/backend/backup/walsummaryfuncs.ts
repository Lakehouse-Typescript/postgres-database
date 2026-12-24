// walsummaryfuncs.c
//   SQL-callable functions for accessing WAL summary data.
//
// Portions Copyright (c) 2010-2026, PostgreSQL Global Development Group
//
// src/backend/backup/walsummaryfuncs.c
import { heap_form_tuple } from '../access/common/heaptuple.ts';
import { GetWalSummaries, OpenWalSummaryFile, ReadWalSummary, ReportWalSummaryError } from './walsummary.ts';
import { GetWalSummarizerState } from '../postmaster/walsummarizer.ts';
import { FileClose, FilePathName } from '../storage/file/fd.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { InitMaterializedSRF, get_call_result_type } from '../utils/fmgr/funcapi.ts';
import { tuplestore_puttuple } from '../utils/sort/tuplestore.ts';
import { BlockRefTableReaderGetBlocks, BlockRefTableReaderNextRelation, CreateBlockRefTableReader, DestroyBlockRefTableReader } from '../../common/blkreftable.ts';
import { InvalidXLogRecPtr } from '../../include/access/xlogdefs.ts';
import { WalSummaryFile, WalSummaryIO } from '../../include/backup/walsummary.ts';
import { PG_INT32_MAX } from '../../include/c.ts';
import { TYPEFUNC_COMPOSITE } from '../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { BlockNumberIsValid } from '../../include/storage/block.inline.ts';
import { RelFileLocator } from '../../include/storage/relfilelocator.ts';
import { DatumGetLSN, LSNGetDatum } from '../../include/utils/pg_lsn.inline.ts';
import { Arr, Datum, fillAs, newArray, numbers, toInt16 } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetInt64, Int16GetDatum, Int32GetDatum, Int64GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { BlockRefTableReader } from '../../common/blkreftable.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { TimeLineID, XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { ForkNumber } from '../../include/common/relpath.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { BlockNumber } from '../../include/storage/block.ts';

export const MAX_BLOCKS_PER_CALL = 256;

/** For error reports. */
const $c = 'walsummaryfuncs.c';

/** List the WAL summary files available in pg_wal/summaries. */
export function pg_available_wal_summaries(fcinfo: FunctionCallInfoBaseData): Datum {
  let rsi: ReturnSetInfo = null;
  let wslist: List = null;
  let lc: ListCell = null;
  InitMaterializedSRF(fcinfo, 0);
  rsi = fcinfo.resultinfo as any as ReturnSetInfo;
  const nulls = newArray(3, false);
  fillAs(nulls, "bool", 0, 3);
  wslist = GetWalSummaries(0, InvalidXLogRecPtr, InvalidXLogRecPtr);
  const values = newArray<Datum>(3, 0);
  for (let lc__state = { l: wslist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const ws: WalSummaryFile = lc.ptr_value;
    let tuple: HeapTupleData = null;
    CHECK_FOR_INTERRUPTS();
    values[0] = Int64GetDatum(BigInt(ws.tli));
    values[1] = LSNGetDatum(ws.start_lsn);
    values[2] = LSNGetDatum(ws.end_lsn);
    tuple = heap_form_tuple(rsi.setDesc, values, nulls);
    tuplestore_puttuple(rsi.setResult, tuple);
  }
  return 0;
}

/**
 * List the contents of a WAL summary file identified by TLI, start LSN,
 * and end LSN.
 */
export function pg_wal_summary_contents(fcinfo: FunctionCallInfoBaseData): Datum {
  let rsi: ReturnSetInfo = null;
  let reader: BlockRefTableReader = null;
  let raw_tli: bigint = 0n;
  const forknum = [0];
  const limit_block = [0];
  InitMaterializedSRF(fcinfo, 0);
  rsi = fcinfo.resultinfo as any as ReturnSetInfo;
  const nulls = newArray(6, false);
  fillAs(nulls, "bool", 0, 6);
  // Since the timeline could at least in theory be more than 2^31, and
  // since we don't have unsigned types at the SQL level, it is passed as a
  // 64-bit integer. Test whether it's out of range.
  raw_tli = DatumGetInt64(fcinfo.args[0].value);
  if (raw_tli < 1n || raw_tli > 2147483647n) {
    throw ereport(21, $c, 95, 'pg_wal_summary_contents')(errcode(50856066), errmsg("invalid timeline %ld", raw_tli));
  }
  const ws = new WalSummaryFile();
  // Prepare to read the specified WAL summary file.
  ws.tli = Number(BigInt.asUintN(32, raw_tli));
  ws.start_lsn = DatumGetLSN(fcinfo.args[1].value);
  ws.end_lsn = DatumGetLSN(fcinfo.args[2].value);
  const io = new WalSummaryIO();
  io.filepos = 0;
  io.file = OpenWalSummaryFile(ws, false);
  reader = CreateBlockRefTableReader(ReadWalSummary, io, FilePathName(io.file), ReportWalSummaryError, null);
  const rlocator = RelFileLocator.alloc();
  const values = newArray<Datum>(6, 0);
  // Loop over relation forks.
  while (BlockRefTableReaderNextRelation(reader, rlocator, forknum, limit_block)) {
    let tuple: HeapTupleData = null;
    CHECK_FOR_INTERRUPTS();
    values[0] = ObjectIdGetDatum(rlocator.relNumber);
    values[1] = ObjectIdGetDatum(rlocator.spcOid);
    values[2] = ObjectIdGetDatum(rlocator.dbOid);
    values[3] = Int16GetDatum(toInt16(forknum[0]));
    // If the limit block is not InvalidBlockNumber, emit an extra row
    // with that block number and limit_block = true.
    //
    // There is no point in doing this when the limit_block is
    // InvalidBlockNumber, because no block with that number or any higher
    // number can ever exist.
    if (BlockNumberIsValid(limit_block[0])) {
      values[4] = Int64GetDatum(BigInt(limit_block[0]));
      values[5] = BoolGetDatum(true);
      tuple = heap_form_tuple(rsi.setDesc, values, nulls);
      tuplestore_puttuple(rsi.setResult, tuple);
    }
    const blocks = numbers(Uint32Array, 256);
    // Loop over blocks within the current relation fork.
    while (true) {
      let nblocks: number = 0;
      let i: number = 0;
      CHECK_FOR_INTERRUPTS();
      nblocks = BlockRefTableReaderGetBlocks(reader, blocks, MAX_BLOCKS_PER_CALL);
      if (nblocks === 0) {
        break;
      }
      // For each block that we specifically know to have been modified,
      // emit a row with that block number and limit_block = false.
      values[5] = BoolGetDatum(false);
      for (i = 0; i < nblocks; ++i) {
        values[4] = Int64GetDatum(BigInt(blocks[i]));
        tuple = heap_form_tuple(rsi.setDesc, values, nulls);
        tuplestore_puttuple(rsi.setResult, tuple);
      }
    }
  }
  // Cleanup
  DestroyBlockRefTableReader(reader);
  FileClose(io.file);
  return 0;
}

/** Returns information about the state of the WAL summarizer process. */
export function pg_get_wal_summarizer_state(fcinfo: FunctionCallInfoBaseData): Datum {
  const summarized_tli = [0];
  const summarized_lsn = [0];
  const pending_lsn = [0];
  const summarizer_pid = [0];
  const tupdesc = [null] as Arr<TupleDescData>;
  let htup: HeapTupleData = null;
  GetWalSummarizerState(summarized_tli, summarized_lsn, pending_lsn, summarizer_pid);
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 194, 'pg_get_wal_summarizer_state')("return type must be a row type");
  }
  const nulls = newArray(4, false);
  fillAs(nulls, "bool", 0, 4);
  const values = newArray<Datum>(4, 0);
  values[0] = Int64GetDatum(BigInt(summarized_tli[0]));
  values[1] = LSNGetDatum(summarized_lsn[0]);
  values[2] = LSNGetDatum(pending_lsn[0]);
  if (summarizer_pid[0] < 0) {
    nulls[3] = true;
  } else {
    values[3] = Int32GetDatum(summarizer_pid[0]);
  }
  htup = heap_form_tuple(tupdesc[0], values, nulls);
  return HeapTupleGetDatum(htup);
}
