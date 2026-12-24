import { Arr, Layout, Ptr, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import type { ReplOriginId, XLogRecPtr } from '../access/xlogdefs.ts';
import type { TransactionId } from '../c.ts';
import type { TimestampTz } from '../datatype/timestamp.ts';
import type { LogicalDecodingContext } from './logical.ts';
import type { ReorderBufferChange, ReorderBufferTXN } from './reorderbuffer.ts';
import type { RelationData } from '../utils/rel.ts';

export const OUTPUT_PLUGIN_BINARY_OUTPUT: number = 0;
export const OUTPUT_PLUGIN_TEXTUAL_OUTPUT: number = 1;
export type LogicalDecodeStartupCB = (a0: LogicalDecodingContext, a1: OutputPluginOptions, a2: boolean) => void;
export type LogicalDecodeBeginCB = (a0: LogicalDecodingContext, a1: ReorderBufferTXN) => void;
export type LogicalDecodeChangeCB = (a0: LogicalDecodingContext, a1: ReorderBufferTXN, a2: RelationData, a3: ReorderBufferChange) => void;
export type LogicalDecodeTruncateCB = (a0: LogicalDecodingContext, a1: ReorderBufferTXN, a2: number, a3: Arr<RelationData>, a4: ReorderBufferChange) => void;
export type LogicalDecodeCommitCB = (a0: LogicalDecodingContext, a1: ReorderBufferTXN, a2: XLogRecPtr) => void;
export type LogicalDecodeMessageCB = (a0: LogicalDecodingContext, a1: ReorderBufferTXN, a2: XLogRecPtr, a3: boolean, a4: Ptr, a5: number, a6: Ptr) => void;
export type LogicalDecodeFilterByOriginCB = (a0: LogicalDecodingContext, a1: ReplOriginId) => boolean;
export type LogicalDecodeShutdownCB = (a0: LogicalDecodingContext) => void;
export type LogicalDecodeFilterPrepareCB = (a0: LogicalDecodingContext, a1: TransactionId, a2: Ptr) => boolean;
export type LogicalDecodeBeginPrepareCB = (a0: LogicalDecodingContext, a1: ReorderBufferTXN) => void;
export type LogicalDecodePrepareCB = (a0: LogicalDecodingContext, a1: ReorderBufferTXN, a2: XLogRecPtr) => void;
export type LogicalDecodeCommitPreparedCB = (a0: LogicalDecodingContext, a1: ReorderBufferTXN, a2: XLogRecPtr) => void;
export type LogicalDecodeRollbackPreparedCB = (a0: LogicalDecodingContext, a1: ReorderBufferTXN, a2: XLogRecPtr, a3: TimestampTz) => void;
export type LogicalDecodeStreamStartCB = (a0: LogicalDecodingContext, a1: ReorderBufferTXN) => void;
export type LogicalDecodeStreamStopCB = (a0: LogicalDecodingContext, a1: ReorderBufferTXN) => void;
export type LogicalDecodeStreamAbortCB = (a0: LogicalDecodingContext, a1: ReorderBufferTXN, a2: XLogRecPtr) => void;
export type LogicalDecodeStreamPrepareCB = (a0: LogicalDecodingContext, a1: ReorderBufferTXN, a2: XLogRecPtr) => void;
export type LogicalDecodeStreamCommitCB = (a0: LogicalDecodingContext, a1: ReorderBufferTXN, a2: XLogRecPtr) => void;
export type LogicalDecodeStreamChangeCB = (a0: LogicalDecodingContext, a1: ReorderBufferTXN, a2: RelationData, a3: ReorderBufferChange) => void;
export type LogicalDecodeStreamMessageCB = (a0: LogicalDecodingContext, a1: ReorderBufferTXN, a2: XLogRecPtr, a3: boolean, a4: Ptr, a5: number, a6: Ptr) => void;
export type LogicalDecodeStreamTruncateCB = (a0: LogicalDecodingContext, a1: ReorderBufferTXN, a2: number, a3: Arr<RelationData>, a4: ReorderBufferChange) => void;
export type OutputPluginOutputType = number;
export type LogicalOutputPluginInit = (a0: OutputPluginCallbacks) => void;

/** Options set by the output plugin, in the startup callback. */
export class OutputPluginOptions extends Struct {
  output_type: OutputPluginOutputType = 0;
  receive_rewrites$v: boolean = false;
  receive_rewrites$p: Arr<boolean> = null;
  get receive_rewrites(): boolean { const p = this.receive_rewrites$p; return p === null ? this.receive_rewrites$v : p[0]; }
  set receive_rewrites(v: boolean) { const p = this.receive_rewrites$p; if (p === null) this.receive_rewrites$v = v; else p[0] = v; }
  get receive_rewrites$(): Arr<boolean> { return (this.receive_rewrites$p ??= fieldBox(this.receive_rewrites$v, "bool")); }
  $copy(s: any): void { this.output_type = s.output_type; this.receive_rewrites = s.receive_rewrites; }
  $clear(): void { this.output_type = 0; this.receive_rewrites = false; }
  static at(p: OutputPluginOptions, i: number): OutputPluginOptions { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["output_type", 0, "e32", 0], ["receive_rewrites", 4, "bool", 0]];
}

/** Output plugin callbacks */
export class OutputPluginCallbacks extends Struct {
  startup_cb: LogicalDecodeStartupCB = null;
  begin_cb: LogicalDecodeBeginCB = null;
  change_cb: LogicalDecodeChangeCB = null;
  truncate_cb: LogicalDecodeTruncateCB = null;
  commit_cb: LogicalDecodeCommitCB = null;
  message_cb: LogicalDecodeMessageCB = null;
  filter_by_origin_cb: LogicalDecodeFilterByOriginCB = null;
  shutdown_cb: LogicalDecodeShutdownCB = null;
  filter_prepare_cb: LogicalDecodeFilterPrepareCB = null;
  begin_prepare_cb: LogicalDecodeBeginPrepareCB = null;
  prepare_cb: LogicalDecodePrepareCB = null;
  commit_prepared_cb: LogicalDecodeCommitPreparedCB = null;
  rollback_prepared_cb: LogicalDecodeRollbackPreparedCB = null;
  stream_start_cb: LogicalDecodeStreamStartCB = null;
  stream_stop_cb: LogicalDecodeStreamStopCB = null;
  stream_abort_cb: LogicalDecodeStreamAbortCB = null;
  stream_prepare_cb: LogicalDecodeStreamPrepareCB = null;
  stream_commit_cb: LogicalDecodeStreamCommitCB = null;
  stream_change_cb: LogicalDecodeStreamChangeCB = null;
  stream_message_cb: LogicalDecodeStreamMessageCB = null;
  stream_truncate_cb: LogicalDecodeStreamTruncateCB = null;
  $copy(s: any): void { this.startup_cb = s.startup_cb; this.begin_cb = s.begin_cb; this.change_cb = s.change_cb; this.truncate_cb = s.truncate_cb; this.commit_cb = s.commit_cb; this.message_cb = s.message_cb; this.filter_by_origin_cb = s.filter_by_origin_cb; this.shutdown_cb = s.shutdown_cb; this.filter_prepare_cb = s.filter_prepare_cb; this.begin_prepare_cb = s.begin_prepare_cb; this.prepare_cb = s.prepare_cb; this.commit_prepared_cb = s.commit_prepared_cb; this.rollback_prepared_cb = s.rollback_prepared_cb; this.stream_start_cb = s.stream_start_cb; this.stream_stop_cb = s.stream_stop_cb; this.stream_abort_cb = s.stream_abort_cb; this.stream_prepare_cb = s.stream_prepare_cb; this.stream_commit_cb = s.stream_commit_cb; this.stream_change_cb = s.stream_change_cb; this.stream_message_cb = s.stream_message_cb; this.stream_truncate_cb = s.stream_truncate_cb; }
  $clear(): void { this.startup_cb = null; this.begin_cb = null; this.change_cb = null; this.truncate_cb = null; this.commit_cb = null; this.message_cb = null; this.filter_by_origin_cb = null; this.shutdown_cb = null; this.filter_prepare_cb = null; this.begin_prepare_cb = null; this.prepare_cb = null; this.commit_prepared_cb = null; this.rollback_prepared_cb = null; this.stream_start_cb = null; this.stream_stop_cb = null; this.stream_abort_cb = null; this.stream_prepare_cb = null; this.stream_commit_cb = null; this.stream_change_cb = null; this.stream_message_cb = null; this.stream_truncate_cb = null; }
  static at(p: OutputPluginCallbacks, i: number): OutputPluginCallbacks { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 168;
  static $layout: Layout = [["startup_cb", 0, "ptr", 0], ["begin_cb", 8, "ptr", 0], ["change_cb", 16, "ptr", 0], ["truncate_cb", 24, "ptr", 0], ["commit_cb", 32, "ptr", 0], ["message_cb", 40, "ptr", 0], ["filter_by_origin_cb", 48, "ptr", 0], ["shutdown_cb", 56, "ptr", 0], ["filter_prepare_cb", 64, "ptr", 0], ["begin_prepare_cb", 72, "ptr", 0], ["prepare_cb", 80, "ptr", 0], ["commit_prepared_cb", 88, "ptr", 0], ["rollback_prepared_cb", 96, "ptr", 0], ["stream_start_cb", 104, "ptr", 0], ["stream_stop_cb", 112, "ptr", 0], ["stream_abort_cb", 120, "ptr", 0], ["stream_prepare_cb", 128, "ptr", 0], ["stream_commit_cb", 136, "ptr", 0], ["stream_change_cb", 144, "ptr", 0], ["stream_message_cb", 152, "ptr", 0], ["stream_truncate_cb", 160, "ptr", 0]];
}
