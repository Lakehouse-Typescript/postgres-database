// test_decoding.c
//     example logical decoding output plugin
//
// Copyright (c) 2012-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//     contrib/test_decoding/test_decoding.c
import { OutputPluginPrepareWrite, OutputPluginWrite } from '../../backend/replication/logical/logical.ts';
import { parse_bool } from '../../backend/utils/adt/bool.ts';
import { format_type_be } from '../../backend/utils/adt/format_type.ts';
import { quote_literal_cstr } from '../../backend/utils/adt/quote.ts';
import { quote_identifier, quote_qualified_identifier } from '../../backend/utils/adt/ruleutils.ts';
import { timestamptz_to_str } from '../../backend/utils/adt/timestamp.ts';
import { getTypeOutputInfo, get_namespace_name, get_rel_name, get_rel_namespace } from '../../backend/utils/cache/lsyscache.ts';
import { errcode, errmsg } from '../../backend/utils/error/elog.ts';
import { OidOutputFunctionCall, pg_detoast_datum } from '../../backend/utils/fmgr/fmgr.ts';
import { MemoryContextDelete, MemoryContextReset } from '../../backend/utils/mmgr/mcxt.ts';
import { appendBinaryStringInfo, appendStringInfo, appendStringInfoChar, appendStringInfoString } from '../../common/stringinfo.ts';
import { heap_getattr } from '../../include/access/htup_details.inline.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { BITOID, BOOLOID, FLOAT4OID, FLOAT8OID, INT2OID, INT4OID, INT8OID, NUMERICOID, OIDOID, VARBITOID } from '../../include/catalog/pg_type_d.ts';
import { Pg_magic_struct } from '../../include/fmgr.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { InvalidReplOriginId } from '../../include/replication/origin.ts';
import { OUTPUT_PLUGIN_BINARY_OUTPUT, OUTPUT_PLUGIN_TEXTUAL_OUTPUT } from '../../include/replication/output_plugin.ts';
import { REORDER_BUFFER_CHANGE_DELETE, REORDER_BUFFER_CHANGE_INSERT, REORDER_BUFFER_CHANGE_UPDATE } from '../../include/replication/reorderbuffer.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, charArray, elemAt, fieldBox, memOf, offOf, ptrTo, struct } from '../../runtime/c.ts';
import { DatumGetPointer, VARATT_IS_EXTERNAL_ONDISK } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { strcmp, strstr } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../runtime/memory.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { ReplOriginId, XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { TransactionId } from '../../include/c.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import type { TimestampTz } from '../../include/datatype/timestamp.ts';
import type { StringInfoData } from '../../include/lib/stringinfo.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { DefElem } from '../../include/nodes/parsenodes.ts';
import type { ForEachState } from '../../include/nodes/pg_list.ts';
import type { String } from '../../include/nodes/value.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { LogicalDecodingContext } from '../../include/replication/logical.ts';
import type { OutputPluginCallbacks, OutputPluginOptions } from '../../include/replication/output_plugin.ts';
import type { ReorderBufferChange, ReorderBufferTXN } from '../../include/replication/reorderbuffer.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export class TestDecodingData extends Struct {
  context: MemoryContextData = null;
  include_xids$v: boolean = false;
  include_xids$p: Arr<boolean> = null;
  get include_xids(): boolean { const p = this.include_xids$p; return p === null ? this.include_xids$v : p[0]; }
  set include_xids(v: boolean) { const p = this.include_xids$p; if (p === null) this.include_xids$v = v; else p[0] = v; }
  get include_xids$(): Arr<boolean> { return (this.include_xids$p ??= fieldBox(this.include_xids$v, "bool")); }
  include_timestamp$v: boolean = false;
  include_timestamp$p: Arr<boolean> = null;
  get include_timestamp(): boolean { const p = this.include_timestamp$p; return p === null ? this.include_timestamp$v : p[0]; }
  set include_timestamp(v: boolean) { const p = this.include_timestamp$p; if (p === null) this.include_timestamp$v = v; else p[0] = v; }
  get include_timestamp$(): Arr<boolean> { return (this.include_timestamp$p ??= fieldBox(this.include_timestamp$v, "bool")); }
  skip_empty_xacts$v: boolean = false;
  skip_empty_xacts$p: Arr<boolean> = null;
  get skip_empty_xacts(): boolean { const p = this.skip_empty_xacts$p; return p === null ? this.skip_empty_xacts$v : p[0]; }
  set skip_empty_xacts(v: boolean) { const p = this.skip_empty_xacts$p; if (p === null) this.skip_empty_xacts$v = v; else p[0] = v; }
  get skip_empty_xacts$(): Arr<boolean> { return (this.skip_empty_xacts$p ??= fieldBox(this.skip_empty_xacts$v, "bool")); }
  only_local$v: boolean = false;
  only_local$p: Arr<boolean> = null;
  get only_local(): boolean { const p = this.only_local$p; return p === null ? this.only_local$v : p[0]; }
  set only_local(v: boolean) { const p = this.only_local$p; if (p === null) this.only_local$v = v; else p[0] = v; }
  get only_local$(): Arr<boolean> { return (this.only_local$p ??= fieldBox(this.only_local$v, "bool")); }
  $copy(s: any): void { this.context = s.context; this.include_xids = s.include_xids; this.include_timestamp = s.include_timestamp; this.skip_empty_xacts = s.skip_empty_xacts; this.only_local = s.only_local; }
  $clear(): void { this.context = null; this.include_xids = false; this.include_timestamp = false; this.skip_empty_xacts = false; this.only_local = false; }
  static at(p: TestDecodingData, i: number): TestDecodingData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["context", 0, "ptr", 0], ["include_xids", 8, "bool", 0], ["include_timestamp", 9, "bool", 0], ["skip_empty_xacts", 10, "bool", 0], ["only_local", 11, "bool", 0]];
}

/**
 * Maintain the per-transaction level variables to track whether the
 * transaction and or streams have written any changes. In streaming mode the
 * transaction can be decoded in streams so along with maintaining whether the
 * transaction has written any changes, we also need to track whether the
 * current stream has written any changes. This is required so that if user
 * has requested to skip the empty transactions we can skip the empty streams
 * even though the transaction has written some changes.
 */
export class TestDecodingTxnData extends Struct {
  xact_wrote_changes: boolean = false;
  stream_wrote_changes: boolean = false;
  $copy(s: any): void { this.xact_wrote_changes = s.xact_wrote_changes; this.stream_wrote_changes = s.stream_wrote_changes; }
  $clear(): void { this.xact_wrote_changes = false; this.stream_wrote_changes = false; }
  static at(p: TestDecodingTxnData, i: number): TestDecodingTxnData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 2;
  static $layout: Layout = [["xact_wrote_changes", 0, "bool", 0], ["stream_wrote_changes", 1, "bool", 0]];
}

/** For error reports. */
const $c = 'test_decoding.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("test_decoding"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

/**
 * Maintain the per-transaction level variables to track whether the
 * transaction and or streams have written any changes. In streaming mode the
 * transaction can be decoded in streams so along with maintaining whether the
 * transaction has written any changes, we also need to track whether the
 * current stream has written any changes. This is required so that if user
 * has requested to skip the empty transactions we can skip the empty streams
 * even though the transaction has written some changes.
 */
export function _PG_init(): void {
  // other plugins can perform things here
}

/** specify output plugin callbacks */
export function _PG_output_plugin_init(cb: OutputPluginCallbacks): void {
  cb.startup_cb = pg_decode_startup;
  cb.begin_cb = pg_decode_begin_txn;
  cb.change_cb = pg_decode_change;
  cb.truncate_cb = pg_decode_truncate;
  cb.commit_cb = pg_decode_commit_txn;
  cb.filter_by_origin_cb = pg_decode_filter;
  cb.shutdown_cb = pg_decode_shutdown;
  cb.message_cb = pg_decode_message;
  cb.filter_prepare_cb = pg_decode_filter_prepare;
  cb.begin_prepare_cb = pg_decode_begin_prepare_txn;
  cb.prepare_cb = pg_decode_prepare_txn;
  cb.commit_prepared_cb = pg_decode_commit_prepared_txn;
  cb.rollback_prepared_cb = pg_decode_rollback_prepared_txn;
  cb.stream_start_cb = pg_decode_stream_start;
  cb.stream_stop_cb = pg_decode_stream_stop;
  cb.stream_abort_cb = pg_decode_stream_abort;
  cb.stream_prepare_cb = pg_decode_stream_prepare;
  cb.stream_commit_cb = pg_decode_stream_commit;
  cb.stream_change_cb = pg_decode_stream_change;
  cb.stream_message_cb = pg_decode_stream_message;
  cb.stream_truncate_cb = pg_decode_stream_truncate;
}

/** initialize this plugin */
export function pg_decode_startup(ctx: LogicalDecodingContext, opt: OutputPluginOptions, is_init: boolean): void {
  let option: ListCell = null;
  let data: TestDecodingData = null;
  const enable_streaming = [false];
  data = new TestDecodingData();
  data.context = AllocSetContextCreateInternal(ctx.context, $("text conversion context"), 0, 8192, 8388608);
  data.include_xids = true;
  data.include_timestamp = false;
  data.skip_empty_xacts = false;
  data.only_local = false;
  ctx.output_plugin_private = data;
  opt.output_type = OUTPUT_PLUGIN_TEXTUAL_OUTPUT;
  opt.receive_rewrites = false;
  for (let option__state = { l: ctx.output_plugin_options, i: 0 } as ForEachState; option__state.l !== null && option__state.i < option__state.l.length ? (option = ListCell.at(option__state.l.elements, option__state.i), 1) : (option = null, 0); option__state.i++) {
    const elem: DefElem = option.ptr_value;
    if (strcmp(elem.defname, $("include-xids")) === 0) {
      // if option does not provide a value, it means its value is true
      if (elem.arg === null) {
        data.include_xids = true;
      } else if (!parse_bool((elem.arg as any as String).sval, data.include_xids$)) {
        throw ereport(21, $c, 192, 'pg_decode_startup')(errcode(50856066), errmsg("could not parse value \"%s\" for parameter \"%s\"", (elem.arg as any as String).sval, elem.defname));
      }
    } else if (strcmp(elem.defname, $("include-timestamp")) === 0) {
      if (elem.arg === null) {
        data.include_timestamp = true;
      } else if (!parse_bool((elem.arg as any as String).sval, data.include_timestamp$)) {
        throw ereport(21, $c, 202, 'pg_decode_startup')(errcode(50856066), errmsg("could not parse value \"%s\" for parameter \"%s\"", (elem.arg as any as String).sval, elem.defname));
      }
    } else if (strcmp(elem.defname, $("force-binary")) === 0) {
      const force_binary = [false];
      if (elem.arg === null) {
        continue;
      } else if (!parse_bool((elem.arg as any as String).sval, force_binary)) {
        throw ereport(21, $c, 214, 'pg_decode_startup')(errcode(50856066), errmsg("could not parse value \"%s\" for parameter \"%s\"", (elem.arg as any as String).sval, elem.defname));
      }
      if (force_binary[0]) {
        opt.output_type = OUTPUT_PLUGIN_BINARY_OUTPUT;
      }
    } else if (strcmp(elem.defname, $("skip-empty-xacts")) === 0) {
      if (elem.arg === null) {
        data.skip_empty_xacts = true;
      } else if (!parse_bool((elem.arg as any as String).sval, data.skip_empty_xacts$)) {
        throw ereport(21, $c, 228, 'pg_decode_startup')(errcode(50856066), errmsg("could not parse value \"%s\" for parameter \"%s\"", (elem.arg as any as String).sval, elem.defname));
      }
    } else if (strcmp(elem.defname, $("only-local")) === 0) {
      if (elem.arg === null) {
        data.only_local = true;
      } else if (!parse_bool((elem.arg as any as String).sval, data.only_local$)) {
        throw ereport(21, $c, 239, 'pg_decode_startup')(errcode(50856066), errmsg("could not parse value \"%s\" for parameter \"%s\"", (elem.arg as any as String).sval, elem.defname));
      }
    } else if (strcmp(elem.defname, $("include-rewrites")) === 0) {
      if (elem.arg === null) {
        continue;
      } else if (!parse_bool((elem.arg as any as String).sval, opt.receive_rewrites$)) {
        throw ereport(21, $c, 250, 'pg_decode_startup')(errcode(50856066), errmsg("could not parse value \"%s\" for parameter \"%s\"", (elem.arg as any as String).sval, elem.defname));
      }
    } else if (strcmp(elem.defname, $("stream-changes")) === 0) {
      if (elem.arg === null) {
        continue;
      } else if (!parse_bool((elem.arg as any as String).sval, enable_streaming)) {
        throw ereport(21, $c, 260, 'pg_decode_startup')(errcode(50856066), errmsg("could not parse value \"%s\" for parameter \"%s\"", (elem.arg as any as String).sval, elem.defname));
      }
    } else {
      throw ereport(21, $c, 267, 'pg_decode_startup')(errcode(50856066), errmsg("option \"%s\" = \"%s\" is unknown", elem.defname, elem.arg ? (elem.arg as any as String).sval : $("(null)")));
    }
  }
  ctx.streaming = (+ctx.streaming & +enable_streaming[0]) !== 0;
}

/** cleanup this plugin's resources */
export function pg_decode_shutdown(ctx: LogicalDecodingContext): void {
  const data: TestDecodingData = ctx.output_plugin_private;
  // cleanup our own resources via memory context reset
  MemoryContextDelete(data.context);
}

/** BEGIN callback */
export function pg_decode_begin_txn(ctx: LogicalDecodingContext, txn: ReorderBufferTXN): void {
  const data: TestDecodingData = ctx.output_plugin_private;
  const txndata: TestDecodingTxnData = new TestDecodingTxnData();
  txndata.xact_wrote_changes = false;
  txn.output_plugin_private = txndata;
  // If asked to skip empty transactions, we'll emit BEGIN at the point
  // where the first operation is received for this transaction.
  if (data.skip_empty_xacts) {
    return;
  }
  pg_output_begin(ctx, data, txn, true);
}

export function pg_output_begin(ctx: LogicalDecodingContext, data: TestDecodingData, txn: ReorderBufferTXN, last_write: boolean): void {
  OutputPluginPrepareWrite(ctx, last_write);
  if (data.include_xids) {
    appendStringInfo(ctx.out, "BEGIN %u", txn.xid);
  } else {
    appendStringInfoString(ctx.out, $("BEGIN"));
  }
  OutputPluginWrite(ctx, last_write);
}

/** COMMIT callback */
export function pg_decode_commit_txn(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, commit_lsn: XLogRecPtr): void {
  const data: TestDecodingData = ctx.output_plugin_private;
  const txndata: TestDecodingTxnData = txn.output_plugin_private;
  const xact_wrote_changes: boolean = txndata.xact_wrote_changes;
  pfree(txndata);
  txn.output_plugin_private = null;
  if (data.skip_empty_xacts && !xact_wrote_changes) {
    return;
  }
  OutputPluginPrepareWrite(ctx, true);
  if (data.include_xids) {
    appendStringInfo(ctx.out, "COMMIT %u", txn.xid);
  } else {
    appendStringInfoString(ctx.out, $("COMMIT"));
  }
  if (data.include_timestamp) {
    appendStringInfo(ctx.out, " (at %s)", timestamptz_to_str(txn.commit_time));
  }
  OutputPluginWrite(ctx, true);
}

/** BEGIN PREPARE callback */
export function pg_decode_begin_prepare_txn(ctx: LogicalDecodingContext, txn: ReorderBufferTXN): void {
  const data: TestDecodingData = ctx.output_plugin_private;
  const txndata: TestDecodingTxnData = new TestDecodingTxnData();
  txndata.xact_wrote_changes = false;
  txn.output_plugin_private = txndata;
  // If asked to skip empty transactions, we'll emit BEGIN at the point
  // where the first operation is received for this transaction.
  if (data.skip_empty_xacts) {
    return;
  }
  pg_output_begin(ctx, data, txn, true);
}

/** PREPARE callback */
export function pg_decode_prepare_txn(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, prepare_lsn: XLogRecPtr): void {
  const data: TestDecodingData = ctx.output_plugin_private;
  const txndata: TestDecodingTxnData = txn.output_plugin_private;
  // If asked to skip empty transactions, we'll emit PREPARE at the point
  // where the first operation is received for this transaction.
  if (data.skip_empty_xacts && !txndata.xact_wrote_changes) {
    return;
  }
  OutputPluginPrepareWrite(ctx, true);
  appendStringInfo(ctx.out, "PREPARE TRANSACTION %s", quote_literal_cstr(txn.gid));
  if (data.include_xids) {
    appendStringInfo(ctx.out, ", txid %u", txn.xid);
  }
  if (data.include_timestamp) {
    appendStringInfo(ctx.out, " (at %s)", timestamptz_to_str(txn.prepare_time));
  }
  OutputPluginWrite(ctx, true);
}

/** COMMIT PREPARED callback */
export function pg_decode_commit_prepared_txn(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, commit_lsn: XLogRecPtr): void {
  const data: TestDecodingData = ctx.output_plugin_private;
  OutputPluginPrepareWrite(ctx, true);
  appendStringInfo(ctx.out, "COMMIT PREPARED %s", quote_literal_cstr(txn.gid));
  if (data.include_xids) {
    appendStringInfo(ctx.out, ", txid %u", txn.xid);
  }
  if (data.include_timestamp) {
    appendStringInfo(ctx.out, " (at %s)", timestamptz_to_str(txn.commit_time));
  }
  OutputPluginWrite(ctx, true);
}

/** ROLLBACK PREPARED callback */
export function pg_decode_rollback_prepared_txn(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, prepare_end_lsn: XLogRecPtr, prepare_time: TimestampTz): void {
  const data: TestDecodingData = ctx.output_plugin_private;
  OutputPluginPrepareWrite(ctx, true);
  appendStringInfo(ctx.out, "ROLLBACK PREPARED %s", quote_literal_cstr(txn.gid));
  if (data.include_xids) {
    appendStringInfo(ctx.out, ", txid %u", txn.xid);
  }
  if (data.include_timestamp) {
    appendStringInfo(ctx.out, " (at %s)", timestamptz_to_str(txn.commit_time));
  }
  OutputPluginWrite(ctx, true);
}

/**
 * Filter out two-phase transactions.
 *
 * Each plugin can implement its own filtering logic. Here we demonstrate a
 * simple logic by checking the GID. If the GID contains the "_nodecode"
 * substring, then we filter it out.
 */
export function pg_decode_filter_prepare(ctx: LogicalDecodingContext, xid: TransactionId, gid: Ptr): boolean {
  if (strstr(gid, $("_nodecode")) !== null) {
    return true;
  }
  return false;
}

export function pg_decode_filter(ctx: LogicalDecodingContext, origin_id: ReplOriginId): boolean {
  const data: TestDecodingData = ctx.output_plugin_private;
  if (data.only_local && origin_id !== InvalidReplOriginId) {
    return true;
  }
  return false;
}

/**
 * Print literal `outputstr' already represented as string of type `typid'
 * into stringbuf `s'.
 *
 * Some builtin types aren't quoted, the rest is quoted. Escaping is done
 * per standard SQL rules.
 */
export function print_literal(s: StringInfoData, typid: Oid, outputstr: Ptr): void {
  let valptr$: Mem = null, valptr = 0;
  switch (typid) {
    case INT2OID:
    case INT4OID:
    case INT8OID:
    case OIDOID:
    case FLOAT4OID:
    case FLOAT8OID:
    case NUMERICOID:
      // NB: We don't care about Inf, NaN et al.
      appendStringInfoString(s, outputstr);
      break;
    case BITOID:
    case VARBITOID:
      appendStringInfo(s, "B'%s'", outputstr);
      break;
    case BOOLOID:
      if (strcmp(outputstr, $("t")) === 0) {
        appendStringInfoString(s, $("true"));
      } else {
        appendStringInfoString(s, $("false"));
      }
      break;
    default:
      appendStringInfoChar(s, 39 /* ''' */);
      for (valptr$ = memOf(outputstr), valptr = offOf(outputstr); valptr$.i8[valptr]; ptrTo(valptr$, valptr++)) {
        const ch: number = valptr$.i8[valptr];
        if (ch === 39 /* ''' */ || ch === 92 /* '\' */ && false) {
          appendStringInfoChar(s, ch);
        }
        appendStringInfoChar(s, ch);
      }
      appendStringInfoChar(s, 39 /* ''' */);
      break;
  }
}

/** print the tuple 'tuple' into the StringInfo s */
export function tuple_to_stringinfo(s: StringInfoData, tupdesc: TupleDescData, tuple: HeapTupleData, skip_nulls: boolean): void {
  let natt: number = 0;
  // print all columns individually
  for (natt = 0; natt < tupdesc.natts; natt++) {
    let attr: FormData_pg_attribute = null; // the attribute itself
    let typid: Oid = 0; // type of current attribute
    const typoutput = [0]; // output function
    const typisvarlena = [false];
    let origval: Datum = 0; // possibly toasted Datum
    const isnull = [false]; // column is null?
    attr = TupleDescAttr(tupdesc, natt);
    // don't print dropped columns, we can't be sure everything is
    // available for them
    if (attr.attisdropped) {
      continue;
    }
    // Don't print system columns, oid will already have been printed if
    // present.
    if (attr.attnum < 0) {
      continue;
    }
    typid = attr.atttypid;
    // get Datum from tuple
    origval = heap_getattr(tuple, natt + 1, tupdesc, isnull);
    if (isnull[0] && skip_nulls) {
      continue;
    }
    // print attribute name
    appendStringInfoChar(s, 32 /* ' ' */);
    appendStringInfoString(s, quote_identifier(attr.attname.data));
    // print attribute type
    appendStringInfoChar(s, 91 /* '[' */);
    appendStringInfoString(s, format_type_be(typid));
    appendStringInfoChar(s, 93 /* ']' */);
    // query output function
    getTypeOutputInfo(typid, typoutput, typisvarlena);
    // print separator
    appendStringInfoChar(s, 58 /* ':' */);
    // print data
    if (isnull[0]) {
      appendStringInfoString(s, $("null"));
    } else if (typisvarlena[0] && VARATT_IS_EXTERNAL_ONDISK(DatumGetPointer(origval))) {
      appendStringInfoString(s, $("unchanged-toast-datum"));
    } else if (!typisvarlena[0]) {
      print_literal(s, typid, OidOutputFunctionCall(typoutput[0], origval));
    } else {
      let val: Datum = 0; // definitely detoasted Datum
      val = pg_detoast_datum(DatumGetPointer(origval)) ?? 0;
      print_literal(s, typid, OidOutputFunctionCall(typoutput[0], val));
    }
  }
}

/** callback for individual changed tuples */
export function pg_decode_change(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, relation: RelationData, change: ReorderBufferChange): void {
  let data: TestDecodingData = null;
  let txndata: TestDecodingTxnData = null;
  let class_form: FormData_pg_class = null;
  let tupdesc: TupleDescData = null;
  let old: MemoryContextData = null;
  data = ctx.output_plugin_private;
  txndata = txn.output_plugin_private;
  // output BEGIN if we haven't yet
  if (data.skip_empty_xacts && !txndata.xact_wrote_changes) {
    pg_output_begin(ctx, data, txn, false);
  }
  txndata.xact_wrote_changes = true;
  class_form = relation.rd_rel;
  tupdesc = relation.rd_att;
  // Avoid leaking memory by using and resetting our own context
  old = MemoryContextSwitchTo(data.context);
  OutputPluginPrepareWrite(ctx, true);
  appendStringInfoString(ctx.out, $("table "));
  appendStringInfoString(ctx.out, quote_qualified_identifier(get_namespace_name(get_rel_namespace(relation.rd_id)), class_form.relrewrite ? get_rel_name(class_form.relrewrite) : class_form.relname.data));
  appendStringInfoChar(ctx.out, 58 /* ':' */);
  switch (change.action) {
    case REORDER_BUFFER_CHANGE_INSERT:
      appendStringInfoString(ctx.out, $(" INSERT:"));
      if (change.data.tp.newtuple === null) {
        appendStringInfoString(ctx.out, $(" (no-tuple-data)"));
      } else {
        tuple_to_stringinfo(ctx.out, tupdesc, change.data.tp.newtuple, false);
      }
      break;
    case REORDER_BUFFER_CHANGE_UPDATE:
      appendStringInfoString(ctx.out, $(" UPDATE:"));
      if (change.data.tp.oldtuple !== null) {
        appendStringInfoString(ctx.out, $(" old-key:"));
        tuple_to_stringinfo(ctx.out, tupdesc, change.data.tp.oldtuple, true);
        appendStringInfoString(ctx.out, $(" new-tuple:"));
      }
      if (change.data.tp.newtuple === null) {
        appendStringInfoString(ctx.out, $(" (no-tuple-data)"));
      } else {
        tuple_to_stringinfo(ctx.out, tupdesc, change.data.tp.newtuple, false);
      }
      break;
    case REORDER_BUFFER_CHANGE_DELETE:
      appendStringInfoString(ctx.out, $(" DELETE:"));
      // if there was no PK, we only know that a delete happened
      if (change.data.tp.oldtuple === null) {
        appendStringInfoString(ctx.out, $(" (no-tuple-data)"));
      } else {
        // In DELETE, only the replica identity is present; display that
        tuple_to_stringinfo(ctx.out, tupdesc, change.data.tp.oldtuple, true);
      }
      break;
    default:
  }
  MemoryContextSwitchTo(old);
  MemoryContextReset(data.context);
  OutputPluginWrite(ctx, true);
}

export function pg_decode_truncate(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, nrelations: number, relations: Arr<RelationData>, change: ReorderBufferChange): void {
  let data: TestDecodingData = null;
  let txndata: TestDecodingTxnData = null;
  let old: MemoryContextData = null;
  let i: number = 0;
  data = ctx.output_plugin_private;
  txndata = txn.output_plugin_private;
  // output BEGIN if we haven't yet
  if (data.skip_empty_xacts && !txndata.xact_wrote_changes) {
    pg_output_begin(ctx, data, txn, false);
  }
  txndata.xact_wrote_changes = true;
  // Avoid leaking memory by using and resetting our own context
  old = MemoryContextSwitchTo(data.context);
  OutputPluginPrepareWrite(ctx, true);
  appendStringInfoString(ctx.out, $("table "));
  for (i = 0; i < nrelations; i++) {
    if (i > 0) {
      appendStringInfoString(ctx.out, $(", "));
    }
    appendStringInfoString(ctx.out, quote_qualified_identifier(get_namespace_name(relations[i].rd_rel.relnamespace), relations[i].rd_rel.relname.data));
  }
  appendStringInfoString(ctx.out, $(": TRUNCATE:"));
  if (change.data.truncate.restart_seqs || change.data.truncate.cascade) {
    if (change.data.truncate.restart_seqs) {
      appendStringInfoString(ctx.out, $(" restart_seqs"));
    }
    if (change.data.truncate.cascade) {
      appendStringInfoString(ctx.out, $(" cascade"));
    }
  } else {
    appendStringInfoString(ctx.out, $(" (no-flags)"));
  }
  MemoryContextSwitchTo(old);
  MemoryContextReset(data.context);
  OutputPluginWrite(ctx, true);
}

export function pg_decode_message(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, lsn: XLogRecPtr, transactional: boolean, prefix: Ptr, sz: number, message: Ptr): void {
  const data: TestDecodingData = ctx.output_plugin_private;
  let txndata: TestDecodingTxnData = null;
  txndata = transactional ? txn.output_plugin_private : null;
  // output BEGIN if we haven't yet for transactional messages
  if (transactional && data.skip_empty_xacts && !txndata.xact_wrote_changes) {
    pg_output_begin(ctx, data, txn, false);
  }
  if (transactional) {
    txndata.xact_wrote_changes = true;
  }
  OutputPluginPrepareWrite(ctx, true);
  appendStringInfo(ctx.out, "message: transactional: %d prefix: %s, sz: %zu content:", transactional, prefix, sz);
  appendBinaryStringInfo(ctx.out, message, sz | 0);
  OutputPluginWrite(ctx, true);
}

export function pg_decode_stream_start(ctx: LogicalDecodingContext, txn: ReorderBufferTXN): void {
  const data: TestDecodingData = ctx.output_plugin_private;
  let txndata: TestDecodingTxnData = txn.output_plugin_private;
  // Allocate the txn plugin data for the first stream in the transaction.
  if (txndata === null) {
    txndata = new TestDecodingTxnData();
    txndata.xact_wrote_changes = false;
    txn.output_plugin_private = txndata;
  }
  txndata.stream_wrote_changes = false;
  if (data.skip_empty_xacts) {
    return;
  }
  pg_output_stream_start(ctx, data, txn, true);
}

export function pg_output_stream_start(ctx: LogicalDecodingContext, data: TestDecodingData, txn: ReorderBufferTXN, last_write: boolean): void {
  OutputPluginPrepareWrite(ctx, last_write);
  if (data.include_xids) {
    appendStringInfo(ctx.out, "opening a streamed block for transaction TXN %u", txn.xid);
  } else {
    appendStringInfoString(ctx.out, $("opening a streamed block for transaction"));
  }
  OutputPluginWrite(ctx, last_write);
}

export function pg_decode_stream_stop(ctx: LogicalDecodingContext, txn: ReorderBufferTXN): void {
  const data: TestDecodingData = ctx.output_plugin_private;
  const txndata: TestDecodingTxnData = txn.output_plugin_private;
  if (data.skip_empty_xacts && !txndata.stream_wrote_changes) {
    return;
  }
  OutputPluginPrepareWrite(ctx, true);
  if (data.include_xids) {
    appendStringInfo(ctx.out, "closing a streamed block for transaction TXN %u", txn.xid);
  } else {
    appendStringInfoString(ctx.out, $("closing a streamed block for transaction"));
  }
  OutputPluginWrite(ctx, true);
}

export function pg_decode_stream_abort(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, abort_lsn: XLogRecPtr): void {
  const data: TestDecodingData = ctx.output_plugin_private;
  // stream abort can be sent for an individual subtransaction but we
  // maintain the output_plugin_private only under the toptxn so if this is
  // not the toptxn then fetch the toptxn.
  const toptxn: ReorderBufferTXN = txn.toptxn !== null ? txn.toptxn : txn;
  const txndata: TestDecodingTxnData = toptxn.output_plugin_private;
  const xact_wrote_changes: boolean = txndata.xact_wrote_changes;
  if (txn.toptxn === null) {
    pfree(txndata);
    txn.output_plugin_private = null;
  }
  if (data.skip_empty_xacts && !xact_wrote_changes) {
    return;
  }
  OutputPluginPrepareWrite(ctx, true);
  if (data.include_xids) {
    appendStringInfo(ctx.out, "aborting streamed (sub)transaction TXN %u", txn.xid);
  } else {
    appendStringInfoString(ctx.out, $("aborting streamed (sub)transaction"));
  }
  OutputPluginWrite(ctx, true);
}

export function pg_decode_stream_prepare(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, prepare_lsn: XLogRecPtr): void {
  const data: TestDecodingData = ctx.output_plugin_private;
  const txndata: TestDecodingTxnData = txn.output_plugin_private;
  if (data.skip_empty_xacts && !txndata.xact_wrote_changes) {
    return;
  }
  OutputPluginPrepareWrite(ctx, true);
  if (data.include_xids) {
    appendStringInfo(ctx.out, "preparing streamed transaction TXN %s, txid %u", quote_literal_cstr(txn.gid), txn.xid);
  } else {
    appendStringInfo(ctx.out, "preparing streamed transaction %s", quote_literal_cstr(txn.gid));
  }
  if (data.include_timestamp) {
    appendStringInfo(ctx.out, " (at %s)", timestamptz_to_str(txn.prepare_time));
  }
  OutputPluginWrite(ctx, true);
}

export function pg_decode_stream_commit(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, commit_lsn: XLogRecPtr): void {
  const data: TestDecodingData = ctx.output_plugin_private;
  const txndata: TestDecodingTxnData = txn.output_plugin_private;
  const xact_wrote_changes: boolean = txndata.xact_wrote_changes;
  pfree(txndata);
  txn.output_plugin_private = null;
  if (data.skip_empty_xacts && !xact_wrote_changes) {
    return;
  }
  OutputPluginPrepareWrite(ctx, true);
  if (data.include_xids) {
    appendStringInfo(ctx.out, "committing streamed transaction TXN %u", txn.xid);
  } else {
    appendStringInfoString(ctx.out, $("committing streamed transaction"));
  }
  if (data.include_timestamp) {
    appendStringInfo(ctx.out, " (at %s)", timestamptz_to_str(txn.commit_time));
  }
  OutputPluginWrite(ctx, true);
}

/**
 * In streaming mode, we don't display the changes as the transaction can abort
 * at a later point in time.  We don't want users to see the changes until the
 * transaction is committed.
 */
export function pg_decode_stream_change(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, relation: RelationData, change: ReorderBufferChange): void {
  const data: TestDecodingData = ctx.output_plugin_private;
  const txndata: TestDecodingTxnData = txn.output_plugin_private;
  // output stream start if we haven't yet
  if (data.skip_empty_xacts && !txndata.stream_wrote_changes) {
    pg_output_stream_start(ctx, data, txn, false);
  }
  txndata.xact_wrote_changes = txndata.stream_wrote_changes = true;
  OutputPluginPrepareWrite(ctx, true);
  if (data.include_xids) {
    appendStringInfo(ctx.out, "streaming change for TXN %u", txn.xid);
  } else {
    appendStringInfoString(ctx.out, $("streaming change for transaction"));
  }
  OutputPluginWrite(ctx, true);
}

/**
 * In streaming mode, we don't display the contents for transactional messages
 * as the transaction can abort at a later point in time.  We don't want users to
 * see the message contents until the transaction is committed.
 */
export function pg_decode_stream_message(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, lsn: XLogRecPtr, transactional: boolean, prefix: Ptr, sz: number, message: Ptr): void {
  // Output stream start if we haven't yet for transactional messages.
  if (transactional) {
    const data: TestDecodingData = ctx.output_plugin_private;
    const txndata: TestDecodingTxnData = txn.output_plugin_private;
    if (data.skip_empty_xacts && !txndata.stream_wrote_changes) {
      pg_output_stream_start(ctx, data, txn, false);
    }
    txndata.xact_wrote_changes = txndata.stream_wrote_changes = true;
  }
  OutputPluginPrepareWrite(ctx, true);
  if (transactional) {
    appendStringInfo(ctx.out, "streaming message: transactional: %d prefix: %s, sz: %zu", transactional, prefix, sz);
  } else {
    appendStringInfo(ctx.out, "streaming message: transactional: %d prefix: %s, sz: %zu content:", transactional, prefix, sz);
    appendBinaryStringInfo(ctx.out, message, sz | 0);
  }
  OutputPluginWrite(ctx, true);
}

/**
 * In streaming mode, we don't display the detailed information of Truncate.
 * See pg_decode_stream_change.
 */
export function pg_decode_stream_truncate(ctx: LogicalDecodingContext, txn: ReorderBufferTXN, nrelations: number, relations: Arr<RelationData>, change: ReorderBufferChange): void {
  const data: TestDecodingData = ctx.output_plugin_private;
  const txndata: TestDecodingTxnData = txn.output_plugin_private;
  if (data.skip_empty_xacts && !txndata.stream_wrote_changes) {
    pg_output_stream_start(ctx, data, txn, false);
  }
  txndata.xact_wrote_changes = txndata.stream_wrote_changes = true;
  OutputPluginPrepareWrite(ctx, true);
  if (data.include_xids) {
    appendStringInfo(ctx.out, "streaming truncate for TXN %u", txn.xid);
  } else {
    appendStringInfoString(ctx.out, $("streaming truncate for transaction"));
  }
  OutputPluginWrite(ctx, true);
}
