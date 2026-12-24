import { OutputPluginCallbacks, OutputPluginOptions } from './output_plugin.ts';
import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { XLogRecPtr } from '../access/xlogdefs.ts';
import type { XLogReaderState } from '../access/xlogreader.ts';
import type { TransactionId } from '../c.ts';
import type { StringInfoData } from '../lib/stringinfo.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { ReorderBuffer } from './reorderbuffer.ts';
import type { ReplicationSlot } from './slot.ts';
import type { SnapBuild } from './snapbuild_internal.ts';

export type LogicalOutputPluginWriterPrepareWrite = (a0: LogicalDecodingContext, a1: XLogRecPtr, a2: TransactionId, a3: boolean) => void;
export type LogicalOutputPluginWriterWrite = (a0: LogicalDecodingContext, a1: XLogRecPtr, a2: TransactionId, a3: boolean) => void;
export type LogicalOutputPluginWriterUpdateProgress = (a0: LogicalDecodingContext, a1: XLogRecPtr, a2: TransactionId, a3: boolean) => void;

export class LogicalDecodingContext extends Struct {
  context: MemoryContextData = null;
  slot: ReplicationSlot = null;
  reader: XLogReaderState = null;
  reorder: ReorderBuffer = null;
  snapshot_builder: SnapBuild = null;
  fast_forward: boolean = false;
  callbacks: OutputPluginCallbacks = new OutputPluginCallbacks();
  options: OutputPluginOptions = new OutputPluginOptions();
  output_plugin_options: List = null;
  prepare_write: LogicalOutputPluginWriterPrepareWrite = null;
  write: LogicalOutputPluginWriterWrite = null;
  update_progress: LogicalOutputPluginWriterUpdateProgress = null;
  out: StringInfoData = null;
  output_plugin_private: any = null;
  output_writer_private: any = null;
  streaming: boolean = false;
  twophase: boolean = false;
  twophase_opt_given: boolean = false;
  accept_writes: boolean = false;
  prepared_write: boolean = false;
  write_location: XLogRecPtr = 0;
  write_xid: TransactionId = 0;
  end_xact: boolean = false;
  processing_required: boolean = false;
  $copy(s: any): void { this.context = s.context; this.slot = s.slot; this.reader = s.reader; this.reorder = s.reorder; this.snapshot_builder = s.snapshot_builder; this.fast_forward = s.fast_forward; this.callbacks.$set(s.callbacks); this.options.$set(s.options); this.output_plugin_options = s.output_plugin_options; this.prepare_write = s.prepare_write; this.write = s.write; this.update_progress = s.update_progress; this.out = s.out; this.output_plugin_private = s.output_plugin_private; this.output_writer_private = s.output_writer_private; this.streaming = s.streaming; this.twophase = s.twophase; this.twophase_opt_given = s.twophase_opt_given; this.accept_writes = s.accept_writes; this.prepared_write = s.prepared_write; this.write_location = s.write_location; this.write_xid = s.write_xid; this.end_xact = s.end_xact; this.processing_required = s.processing_required; }
  $clear(): void { this.context = null; this.slot = null; this.reader = null; this.reorder = null; this.snapshot_builder = null; this.fast_forward = false; this.callbacks.$zero(); this.options.$zero(); this.output_plugin_options = null; this.prepare_write = null; this.write = null; this.update_progress = null; this.out = null; this.output_plugin_private = null; this.output_writer_private = null; this.streaming = false; this.twophase = false; this.twophase_opt_given = false; this.accept_writes = false; this.prepared_write = false; this.write_location = 0; this.write_xid = 0; this.end_xact = false; this.processing_required = false; }
  static at(p: LogicalDecodingContext, i: number): LogicalDecodingContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 304;
  static $layout: Layout = [["context", 0, "ptr", 0], ["slot", 8, "ptr", 0], ["reader", 16, "ptr", 0], ["reorder", 24, "ptr", 0], ["snapshot_builder", 32, "ptr", 0], ["fast_forward", 40, "bool", 0], ["callbacks", 48, "obj", 0, () => OutputPluginCallbacks], ["options", 216, "obj", 0, () => OutputPluginOptions], ["output_plugin_options", 224, "ptr", 0], ["prepare_write", 232, "ptr", 0], ["write", 240, "ptr", 0], ["update_progress", 248, "ptr", 0], ["out", 256, "ptr", 0], ["output_plugin_private", 264, "ptr", 0], ["output_writer_private", 272, "ptr", 0], ["streaming", 280, "bool", 0], ["twophase", 281, "bool", 0], ["twophase_opt_given", 282, "bool", 0], ["accept_writes", 283, "bool", 0], ["prepared_write", 284, "bool", 0], ["write_location", 288, "un64", 0], ["write_xid", 296, "u32", 0], ["end_xact", 300, "bool", 0], ["processing_required", 301, "bool", 0]];
}
