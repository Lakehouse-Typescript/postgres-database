// basebackup_copy.c
//   send basebackup archives using COPY OUT
//
// We send a result set with information about the tablespaces to be included
// in the backup before starting COPY OUT. Then, we start a single COPY OUT
// operation and transmits all the archives and the manifest if present during
// the course of that single COPY OUT. Each CopyData message begins with a
// type byte, allowing us to signal the start of a new archive, or the
// manifest, by some means other than ending the COPY stream. This also allows
// for future protocol extensions, since we can include arbitrary information
// in the message stream as long as we're certain that the client will know
// what to do with it.
//
// An older method that sent each archive using a separate COPY OUT
// operation is no longer supported.
//
// Portions Copyright (c) 2010-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/backup/basebackup_copy.c
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitBuiltinEntry } from '../access/common/tupdesc.ts';
import { TTSOpsVirtual, begin_tup_output_tupdesc, do_tup_output, end_tup_output } from '../executor/execTuples.ts';
import { PqCommMethods } from '../libpq/pqcomm.ts';
import { pq_beginmessage, pq_endmessage, pq_putemptymessage, pq_puttextmessage, pq_sendstring } from '../libpq/pqformat.ts';
import { CreateDestReceiver } from '../tcop/dest.ts';
import { GetCurrentTimestamp, TimestampDifferenceMilliseconds } from '../utils/adt/timestamp.ts';
import { cstring_to_text } from '../utils/adt/varlena.ts';
import { psprintf } from '../../common/psprintf.ts';
import { bbsink, bbsink_ops } from '../../include/backup/basebackup_sink.ts';
import { INT8OID, OIDOID, TEXTOID } from '../../include/catalog/pg_type_d.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { pq_sendbyte, pq_sendint16, pq_sendint64 } from '../../include/libpq/pqformat.inline.ts';
import { PqBackupMsg_Manifest, PqBackupMsg_NewArchive, PqBackupMsg_ProgressReport, PqMsg_CommandComplete, PqMsg_CopyData, PqMsg_CopyDone, PqMsg_CopyOutResponse } from '../../include/libpq/protocol.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_nth } from '../../include/nodes/pg_list.inline.ts';
import { MAXIMUM_ALIGNOF } from '../../include/pg_config.ts';
import { DestRemoteSimple } from '../../include/tcop/dest.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, bare, elemAt, newArray, padArray, shr64, sizeof, struct } from '../../runtime/c.ts';
import { Int64GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { palloc } from '../../runtime/memory.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { TimeLineID, XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { tablespaceinfo } from '../../include/backup/basebackup.ts';
import type { bbsink_state } from '../../include/backup/basebackup_sink.ts';
import type { TimestampTz } from '../../include/datatype/timestamp.ts';
import type { TupOutputState } from '../../include/executor/executor.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { DestReceiver } from '../../include/tcop/dest.ts';

export const PROGRESS_REPORT_BYTE_INTERVAL = 65536;
export const PROGRESS_REPORT_MILLISECOND_THRESHOLD = 1000;

export class bbsink_copystream extends bare(bbsink) {
  send_to_client: boolean = false;
  msgbuffer: Ptr = null;
  last_progress_report_time: TimestampTz = 0n;
  bytes_done_at_last_time_check: bigint = 0n;
  constructor() { super(); this.bbs_ops$v = null; this.bbs_ops$p = null; this.bbs_buffer = null; this.bbs_buffer_length = 0; this.bbs_next = null; this.bbs_state = null; }
  $copy(s: any): void { super.$copy(s); this.send_to_client = s.send_to_client; this.msgbuffer = s.msgbuffer; this.last_progress_report_time = s.last_progress_report_time; this.bytes_done_at_last_time_check = s.bytes_done_at_last_time_check; }
  $clear(): void { super.$clear(); this.send_to_client = false; this.msgbuffer = null; this.last_progress_report_time = 0n; this.bytes_done_at_last_time_check = 0n; }
  static at(p: bbsink_copystream, i: number): bbsink_copystream { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["send_to_client", 40, "bool", 0], ["msgbuffer", 48, "ptr", 0], ["last_progress_report_time", 56, "i64", 0], ["bytes_done_at_last_time_check", 64, "u64", 0]];
}

// Common information for all types of sink.
// Are we sending the archives to the client, or somewhere else?
// Protocol message buffer. We assemble CopyData protocol messages by
// setting the first character of this buffer to 'd' (archive or manifest
// data) and then making base.bbs_buffer point to the second character so
// that the rest of the data gets copied into the message just where we
// want it.
// When did we last report progress to the client, and how much progress
// did we report?
// We don't want to send progress messages to the client excessively
// frequently. Ideally, we'd like to send a message when the time since the
// last message reaches PROGRESS_REPORT_MILLISECOND_THRESHOLD, but checking
// the system time every time we send a tiny bit of data seems too expensive.
// So we only check it after the number of bytes since the last check reaches
// PROGRESS_REPORT_BYTE_INTERVAL.
export const bbsink_copystream_ops: bbsink_ops = struct(bbsink_ops, { begin_backup: bbsink_copystream_begin_backup, begin_archive: bbsink_copystream_begin_archive, archive_contents: bbsink_copystream_archive_contents, end_archive: bbsink_copystream_end_archive, begin_manifest: bbsink_copystream_begin_manifest, manifest_contents: bbsink_copystream_manifest_contents, end_manifest: bbsink_copystream_end_manifest, end_backup: bbsink_copystream_end_backup, cleanup: bbsink_copystream_cleanup });

/** Create a new 'copystream' bbsink. */
export function bbsink_copystream_new(send_to_client: boolean): bbsink {
  const sink: bbsink_copystream = new bbsink_copystream();
  sink.bbs_ops$[0] = bbsink_copystream_ops;
  sink.send_to_client = send_to_client;
  // Set up for periodic progress reporting.
  sink.last_progress_report_time = GetCurrentTimestamp();
  sink.bytes_done_at_last_time_check = 0n;
  return sink;
}

/** Send start-of-backup wire protocol messages. */
export function bbsink_copystream_begin_backup(sink: bbsink): void {
  const mysink: bbsink_copystream = sink as any as bbsink_copystream;
  const state_: bbsink_state = sink.bbs_state;
  let buf: Ptr = null;
  // Initialize buffer. We ultimately want to send the archive and manifest
  // data by means of CopyData messages where the payload portion of each
  // message begins with a type byte. However, basebackup.c expects the
  // buffer to be aligned, so we can't just allocate one extra byte for the
  // type byte. Instead, allocate enough extra bytes that the portion of the
  // buffer we reveal to our callers can be aligned, while leaving room to
  // slip the type byte in just beforehand.  That will allow us to ship the
  // data with a single call to pq_putmessage and without needing any extra
  // copying.
  buf = palloc(mysink.bbs_buffer_length + MAXIMUM_ALIGNOF);
  mysink.msgbuffer = buf.$add(MAXIMUM_ALIGNOF - 1);
  mysink.bbs_buffer = buf.$add(MAXIMUM_ALIGNOF);
  mysink.msgbuffer.$put(0, PqMsg_CopyData); // archive or manifest data
  // Tell client the backup start location.
  SendXlogRecPtrResult(state_.startptr, state_.starttli);
  // Send client a list of tablespaces.
  SendTablespaceList(state_.tablespaces);
  // Send a CommandComplete message
  pq_puttextmessage(PqMsg_CommandComplete, $("SELECT"));
  // Begin COPY stream. This will be used for all archives + manifest.
  SendCopyOutResponse();
}

/** Send a CopyData message announcing the beginning of a new archive. */
export function bbsink_copystream_begin_archive(sink: bbsink, archive_name: Ptr): void {
  const state_: bbsink_state = sink.bbs_state;
  let ti: tablespaceinfo = null;
  ti = list_nth(state_.tablespaces, state_.tablespace_num);
  const buf = new StringInfoData();
  pq_beginmessage(buf, PqMsg_CopyData);
  pq_sendbyte(buf, PqBackupMsg_NewArchive);
  pq_sendstring(buf, archive_name);
  pq_sendstring(buf, ti.path === null ? $("") : ti.path);
  pq_endmessage(buf);
}

/** Send a CopyData message containing a chunk of archive content. */
export function bbsink_copystream_archive_contents(sink: bbsink, len: number): void {
  const mysink: bbsink_copystream = sink as any as bbsink_copystream;
  const state_: bbsink_state = mysink.bbs_state;
  let targetbytes: bigint = 0n;
  // Send the archive content to the client, if appropriate.
  if (mysink.send_to_client) {
    // Add one because we're also sending a leading type byte.
    PqCommMethods.putmessage(100 /* 'd' */, mysink.msgbuffer, len + 1);
  }
  // Consider whether to send a progress report to the client.
  targetbytes = BigInt.asUintN(64, mysink.bytes_done_at_last_time_check + 65536n);
  if (targetbytes <= state_.bytes_done) {
    const now: TimestampTz = GetCurrentTimestamp();
    let ms: number = 0;
    // OK, we've sent a decent number of bytes, so check the system time
    // to see whether we're due to send a progress report.
    mysink.bytes_done_at_last_time_check = state_.bytes_done;
    ms = TimestampDifferenceMilliseconds(mysink.last_progress_report_time, now);
    // Send a progress report if enough time has passed. Also send one if
    // the system clock was set backward, so that such occurrences don't
    // have the effect of suppressing further progress messages.
    if (ms >= PROGRESS_REPORT_MILLISECOND_THRESHOLD || now < mysink.last_progress_report_time) {
      mysink.last_progress_report_time = now;
      const buf = new StringInfoData();
      pq_beginmessage(buf, PqMsg_CopyData);
      pq_sendbyte(buf, PqBackupMsg_ProgressReport);
      pq_sendint64(buf, state_.bytes_done);
      pq_endmessage(buf);
      PqCommMethods.flush_if_writable();
    }
  }
}

/**
 * We don't need to explicitly signal the end of the archive; the client
 * will figure out that we've reached the end when we begin the next one,
 * or begin the manifest, or end the COPY stream. However, this seems like
 * a good time to force out a progress report. One reason for that is that
 * if this is the last archive, and we don't force a progress report now,
 * the client will never be told that we sent all the bytes.
 */
export function bbsink_copystream_end_archive(sink: bbsink): void {
  const mysink: bbsink_copystream = sink as any as bbsink_copystream;
  const state_: bbsink_state = mysink.bbs_state;
  mysink.bytes_done_at_last_time_check = state_.bytes_done;
  mysink.last_progress_report_time = GetCurrentTimestamp();
  const buf = new StringInfoData();
  pq_beginmessage(buf, PqMsg_CopyData);
  pq_sendbyte(buf, PqBackupMsg_ProgressReport);
  pq_sendint64(buf, state_.bytes_done);
  pq_endmessage(buf);
  PqCommMethods.flush_if_writable();
}

/** Send a CopyData message announcing the beginning of the backup manifest. */
export function bbsink_copystream_begin_manifest(sink: bbsink): void {
  const buf = new StringInfoData();
  pq_beginmessage(buf, PqMsg_CopyData);
  pq_sendbyte(buf, PqBackupMsg_Manifest);
  pq_endmessage(buf);
}

/** Each chunk of manifest data is sent using a CopyData message. */
export function bbsink_copystream_manifest_contents(sink: bbsink, len: number): void {
  const mysink: bbsink_copystream = sink as any as bbsink_copystream;
  if (mysink.send_to_client) {
    // Add one because we're also sending a leading type byte.
    PqCommMethods.putmessage(100 /* 'd' */, mysink.msgbuffer, len + 1);
  }
}

/** We don't need an explicit terminator for the backup manifest. */
export function bbsink_copystream_end_manifest(sink: bbsink): void {
  // Do nothing.
}

/** Send end-of-backup wire protocol messages. */
export function bbsink_copystream_end_backup(sink: bbsink, endptr: XLogRecPtr, endtli: TimeLineID): void {
  SendCopyDone();
  SendXlogRecPtrResult(endptr, endtli);
}

/** Cleanup. */
export function bbsink_copystream_cleanup(sink: bbsink): void {
  // Nothing to do.
}

/** Send a CopyOutResponse message. */
export function SendCopyOutResponse(): void {
  const buf = new StringInfoData();
  pq_beginmessage(buf, PqMsg_CopyOutResponse);
  pq_sendbyte(buf, 0); // overall format
  pq_sendint16(buf, 0); // natts
  pq_endmessage(buf);
}

/** Send a CopyDone message. */
export function SendCopyDone(): void {
  pq_putemptymessage(PqMsg_CopyDone);
}

/**
 * Send a single resultset containing just a single
 * XLogRecPtr record (in text format)
 */
export function SendXlogRecPtrResult(ptr: XLogRecPtr, tli: TimeLineID): void {
  let dest: DestReceiver = null;
  let tstate: TupOutputState = null;
  let tupdesc: TupleDescData = null;
  dest = CreateDestReceiver(DestRemoteSimple);
  tupdesc = CreateTemplateTupleDesc(2);
  TupleDescInitBuiltinEntry(tupdesc, 1, $("recptr"), TEXTOID, -1, 0);
  // int8 may seem like a surprising data type for this, but in theory int4
  // would not be wide enough for this, as TimeLineID is unsigned.
  TupleDescInitBuiltinEntry(tupdesc, 2, $("tli"), INT8OID, -1, 0);
  TupleDescFinalize(tupdesc);
  // send RowDescription
  tstate = begin_tup_output_tupdesc(dest, tupdesc, TTSOpsVirtual);
  const values = newArray<Datum>(2, 0);
  // Data row
  values[0] = cstring_to_text(psprintf("%X/%08X", shr64(ptr, 32) >>> 0, ptr >>> 0)) ?? 0;
  values[1] = Int64GetDatum(BigInt(tli));
  const nulls = padArray(newArray(2, false), [false]);
  do_tup_output(tstate, values, nulls);
  end_tup_output(tstate);
  // Send a CommandComplete message
  pq_puttextmessage(PqMsg_CommandComplete, $("SELECT"));
}

/** Send a result set via libpq describing the tablespace list. */
export function SendTablespaceList(tablespaces: List): void {
  let dest: DestReceiver = null;
  let tstate: TupOutputState = null;
  let tupdesc: TupleDescData = null;
  let lc: ListCell = null;
  dest = CreateDestReceiver(DestRemoteSimple);
  tupdesc = CreateTemplateTupleDesc(3);
  TupleDescInitBuiltinEntry(tupdesc, 1, $("spcoid"), OIDOID, -1, 0);
  TupleDescInitBuiltinEntry(tupdesc, 2, $("spclocation"), TEXTOID, -1, 0);
  TupleDescInitBuiltinEntry(tupdesc, 3, $("size"), INT8OID, -1, 0);
  TupleDescFinalize(tupdesc);
  // send RowDescription
  tstate = begin_tup_output_tupdesc(dest, tupdesc, TTSOpsVirtual);
  // Construct and send the directory information
  for (let lc__state = { l: tablespaces, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const ti: tablespaceinfo = lc.ptr_value;
    const nulls = padArray(newArray(3, false), [false]);
    const values = newArray<Datum>(3, 0);
    // Send one datarow message
    if (ti.path === null) {
      nulls[0] = true;
      nulls[1] = true;
    } else {
      values[0] = ObjectIdGetDatum(ti.oid);
      values[1] = cstring_to_text(ti.path) ?? 0;
    }
    if (ti.size >= 0n) {
      values[2] = Int64GetDatum(ti.size / 1024n);
    } else {
      nulls[2] = true;
    }
    do_tup_output(tstate, values, nulls);
  }
  end_tup_output(tstate);
}
