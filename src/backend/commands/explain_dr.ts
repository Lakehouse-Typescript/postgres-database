// explain_dr.c
//   Explain DestReceiver to measure serialization overhead
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994-5, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/commands/explain_dr.c
import { BufferUsageAccumDiff, pgBufferUsage } from '../executor/instrument.ts';
import { pq_beginmessage_reuse, pq_sendbytes, pq_sendcountedtext } from '../libpq/pqformat.ts';
import { getTypeBinaryOutputInfo, getTypeOutputInfo } from '../utils/cache/lsyscache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { OutputFunctionCall, SendFunctionCall, fmgr_info } from '../utils/fmgr/fmgr.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset } from '../utils/mmgr/mcxt.ts';
import { initStringInfo } from '../../common/stringinfo.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { VARHDRSZ } from '../../include/c.ts';
import { SerializeMetrics } from '../../include/commands/explain_dr.ts';
import { EXPLAIN_SERIALIZE_BINARY, EXPLAIN_SERIALIZE_NONE, EXPLAIN_SERIALIZE_TEXT } from '../../include/commands/explain_state.ts';
import { BufferUsage } from '../../include/executor/instrument.ts';
import { slot_getallattrs } from '../../include/executor/tuptable.inline.ts';
import { FmgrInfo } from '../../include/fmgr.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { pq_sendint16, pq_sendint32 } from '../../include/libpq/pqformat.inline.ts';
import { PqMsg_DataRow } from '../../include/libpq/protocol.ts';
import { instr_time } from '../../include/portability/instr_time.ts';
import { DestExplainSerialize, DestReceiver } from '../../include/tcop/dest.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Datum, Layout, Ptr, allocObjs, bare, elemAt, sizeof } from '../../runtime/c.ts';
import { VARDATA, VARSIZE } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../runtime/memory.ts';
import { pg_get_ticks } from '../../runtime/sys.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { ExplainState } from '../../include/commands/explain_state.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';

/**
 * DestReceiver functions for SERIALIZE option
 *
 * A DestReceiver for query tuples, that serializes passed rows into RowData
 * messages while measuring the resources expended and total serialized size,
 * while never sending the data to the client.  This allows measuring the
 * overhead of deTOASTing and datatype out/sendfuncs, which are not otherwise
 * exercisable without actually hitting the network.
 */
export class SerializeDestReceiver extends bare(DestReceiver) {
  /** this EXPLAIN statement's ExplainState */
  es: ExplainState = null;
  /** text or binary, like pq wire protocol */
  format: number = 0;
  /** the output tuple desc */
  attrinfo: TupleDescData = null;
  /** current number of columns */
  nattrs: number = 0;
  /** precomputed call info for output fns */
  finfos: FmgrInfo = null;
  /** per-row temporary memory context */
  tmpcontext: MemoryContextData = null;
  /** buffer to hold the constructed message */
  buf: StringInfoData = new StringInfoData();
  /** collected metrics */
  metrics: SerializeMetrics = new SerializeMetrics();
  constructor() { super(); this.receiveSlot = null; this.rStartup = null; this.rShutdown = null; this.rDestroy = null; this.mydest = 0; }
  $copy(s: any): void { super.$copy(s); this.es = s.es; this.format = s.format; this.attrinfo = s.attrinfo; this.nattrs = s.nattrs; this.finfos = s.finfos; this.tmpcontext = s.tmpcontext; this.buf.$set(s.buf); this.metrics.$set(s.metrics); }
  $clear(): void { super.$clear(); this.es = null; this.format = 0; this.attrinfo = null; this.nattrs = 0; this.finfos = null; this.tmpcontext = null; this.buf.$zero(); this.metrics.$zero(); }
  static at(p: SerializeDestReceiver, i: number): SerializeDestReceiver { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 256;
  static $layout: Layout = [["es", 40, "ptr", 0], ["format", 48, "i8", 0], ["attrinfo", 56, "ptr", 0], ["nattrs", 64, "i32", 0], ["finfos", 72, "ptr", 0], ["tmpcontext", 80, "ptr", 0], ["buf", 88, "obj", 0, () => StringInfoData], ["metrics", 112, "obj", 0, () => SerializeMetrics]];
}

/** For error reports. */
const $c = 'explain_dr.c';

// DestReceiver functions for SERIALIZE option
//
// A DestReceiver for query tuples, that serializes passed rows into RowData
// messages while measuring the resources expended and total serialized size,
// while never sending the data to the client.  This allows measuring the
// overhead of deTOASTing and datatype out/sendfuncs, which are not otherwise
// exercisable without actually hitting the network.

// this EXPLAIN statement's ExplainState

// text or binary, like pq wire protocol

// the output tuple desc

// current number of columns

// precomputed call info for output fns

// per-row temporary memory context

// buffer to hold the constructed message

// collected metrics

/**
 * Get the function lookup info that we'll need for output.
 *
 * This is a subset of what printtup_prepare_info() does.  We don't need to
 * cope with format choices varying across columns, so it's slightly simpler.
 */
export function serialize_prepare_info(receiver: SerializeDestReceiver, typeinfo: TupleDescData, nattrs: number): void {
  // get rid of any old data
  if (receiver.finfos) {
    pfree(receiver.finfos);
  }
  receiver.finfos = null;
  receiver.attrinfo = typeinfo;
  receiver.nattrs = nattrs;
  if (nattrs <= 0) {
    return;
  }
  receiver.finfos = allocObjs(FmgrInfo, nattrs);
  for (let i: number = 0; i < nattrs; i++) {
    const finfo: FmgrInfo = FmgrInfo.at(receiver.finfos, i);
    const attr: FormData_pg_attribute = TupleDescAttr(typeinfo, i);
    const typoutput = [0];
    const typsend = [0];
    const typisvarlena = [false];
    if (receiver.format === 0) {
      // wire protocol format text
      getTypeOutputInfo(attr.atttypid, typoutput, typisvarlena);
      fmgr_info(typoutput[0], finfo);
    } else if (receiver.format === 1) {
      // wire protocol format binary
      getTypeBinaryOutputInfo(attr.atttypid, typsend, typisvarlena);
      fmgr_info(typsend[0], finfo);
    } else {
      throw ereport(21, $c, 93, 'serialize_prepare_info')(errcode(50856066), errmsg("unsupported format code: %d", receiver.format));
    }
  }
}

/**
 * serializeAnalyzeReceive - collect tuples for EXPLAIN (SERIALIZE)
 *
 * This should match printtup() in printtup.c as closely as possible,
 * except for the addition of measurement code.
 */
export function serializeAnalyzeReceive(slot: TupleTableSlot, self: DestReceiver): boolean {
  const typeinfo: TupleDescData = slot.tts_tupleDescriptor;
  const myState: SerializeDestReceiver = self as any as SerializeDestReceiver;
  let oldcontext: MemoryContextData = null;
  const buf: StringInfoData = myState.buf;
  const natts: number = typeinfo.natts;
  let start = new instr_time();
  // only measure time, buffers if requested
  if (myState.es.timing) {
    start.$set(pg_get_ticks());
  }
  let instr_start = BufferUsage.alloc();
  if (myState.es.buffers) {
    instr_start.$set(pgBufferUsage);
  }
  // Set or update my derived attribute info, if needed
  if (myState.attrinfo !== typeinfo || myState.nattrs !== natts) {
    serialize_prepare_info(myState, typeinfo, natts);
  }
  // Make sure the tuple is fully deconstructed
  slot_getallattrs(slot);
  // Switch into per-row context so we can recover memory below
  oldcontext = MemoryContextSwitchTo(myState.tmpcontext);
  // Prepare a DataRow message (note buffer is in per-query context)
  //
  // Note that we fill a StringInfo buffer the same as printtup() does, so
  // as to capture the costs of manipulating the strings accurately.
  pq_beginmessage_reuse(buf, PqMsg_DataRow);
  pq_sendint16(buf, natts & 0xffff);
  // send the attributes of this tuple
  for (let i: number = 0; i < natts; i++) {
    const finfo: FmgrInfo = FmgrInfo.at(myState.finfos, i);
    const attr: Datum = slot.tts_values[i];
    if (slot.tts_isnull[i]) {
      pq_sendint32(buf, 4294967295);
      continue;
    }
    if (myState.format === 0) {
      // Text output
      let outputstr: Ptr = null;
      outputstr = OutputFunctionCall(finfo, attr);
      pq_sendcountedtext(buf, outputstr, strlen(outputstr) | 0);
    } else {
      // Binary output
      let outputbytes: Ptr = null;
      outputbytes = SendFunctionCall(finfo, attr);
      pq_sendint32(buf, VARSIZE(outputbytes) - VARHDRSZ >>> 0);
      pq_sendbytes(buf, VARDATA(outputbytes), VARSIZE(outputbytes) - VARHDRSZ | 0);
    }
  }
  // We mustn't call pq_endmessage_reuse(), since that would actually send
  // the data to the client.  Just count the data, instead.  We can leave
  // the buffer alone; it'll be reset on the next iteration (as would also
  // happen in printtup()).
  myState.metrics.bytesSent = BigInt.asUintN(64, myState.metrics.bytesSent + BigInt.asUintN(64, BigInt(buf.len)));
  // Return to caller's context, and flush row's temporary memory
  MemoryContextSwitchTo(oldcontext);
  MemoryContextReset(myState.tmpcontext);
  // Update timing data
  if (myState.es.timing) {
    let end = new instr_time();
    end.$set(pg_get_ticks());
    myState.metrics.timeSpent.ticks = BigInt.asIntN(64, myState.metrics.timeSpent.ticks + BigInt.asIntN(64, end.ticks - start.ticks));
  }
  // Update buffer metrics
  if (myState.es.buffers) {
    BufferUsageAccumDiff(myState.metrics.bufferUsage, pgBufferUsage, instr_start);
  }
  return true;
}

/** serializeAnalyzeStartup - start up the serializeAnalyze receiver */
export function serializeAnalyzeStartup(self: DestReceiver, operation: number, typeinfo: TupleDescData): void {
  const receiver: SerializeDestReceiver = self as any as SerializeDestReceiver;
  switch (receiver.es.serialize) {
    case EXPLAIN_SERIALIZE_NONE:
      break;
    case EXPLAIN_SERIALIZE_TEXT:
      receiver.format = 0; // wire protocol format text
      break;
    case EXPLAIN_SERIALIZE_BINARY:
      receiver.format = 1; // wire protocol format binary
      break;
  }
  // Create per-row temporary memory context
  receiver.tmpcontext = AllocSetContextCreateInternal(CurrentMemoryContext, $("SerializeTupleReceive"), 0, 8192, 8388608);
  // The output buffer is re-used across rows, as in printtup.c
  initStringInfo(receiver.buf);
  // Initialize results counters
  receiver.metrics.$zero();
  receiver.metrics.timeSpent.ticks = 0n;
}

/** serializeAnalyzeShutdown - shut down the serializeAnalyze receiver */
export function serializeAnalyzeShutdown(self: DestReceiver): void {
  const receiver: SerializeDestReceiver = self as any as SerializeDestReceiver;
  if (receiver.finfos) {
    pfree(receiver.finfos);
  }
  receiver.finfos = null;
  if (receiver.buf.data) {
    pfree(receiver.buf.data);
  }
  receiver.buf.data = null;
  if (receiver.tmpcontext) {
    MemoryContextDelete(receiver.tmpcontext);
  }
  receiver.tmpcontext = null;
}

/** serializeAnalyzeDestroy - destroy the serializeAnalyze receiver */
export function serializeAnalyzeDestroy(self: DestReceiver): void {
  pfree(self);
}

/** Build a DestReceiver for EXPLAIN (SERIALIZE) instrumentation. */
export function CreateExplainSerializeDestReceiver(es: ExplainState): DestReceiver {
  let self: SerializeDestReceiver = null;
  self = new SerializeDestReceiver();
  self.receiveSlot = serializeAnalyzeReceive;
  self.rStartup = serializeAnalyzeStartup;
  self.rShutdown = serializeAnalyzeShutdown;
  self.rDestroy = serializeAnalyzeDestroy;
  self.mydest = DestExplainSerialize;
  self.es = es;
  return self;
}

/**
 * GetSerializationMetrics - collect metrics
 *
 * We have to be careful here since the receiver could be an IntoRel
 * receiver if the subject statement is CREATE TABLE AS.  In that
 * case, return all-zeroes stats.
 */
export function GetSerializationMetrics(dest: DestReceiver): SerializeMetrics {
  if (dest.mydest === DestExplainSerialize) {
    return (dest as any as SerializeDestReceiver).metrics.$clone();
  }
  const empty = new SerializeMetrics();
  empty.timeSpent.ticks = 0n;
  return empty;
}
