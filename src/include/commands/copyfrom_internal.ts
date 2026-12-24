import { CopyFormatOptions } from './copy.ts';
import { StringInfoData } from '../lib/stringinfo.ts';
import { Arr, Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { AttrNumber } from '../access/attnum.ts';
import type { copy_data_source_cb } from './copy.ts';
import type { CopyFromRoutine } from './copyapi.ts';
import type { TransitionCaptureState } from './trigger.ts';
import type { FmgrInfo } from '../fmgr.ts';
import type { ExprState } from '../nodes/execnodes.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { ErrorSaveContext } from '../nodes/miscnodes.ts';
import type { Node } from '../nodes/nodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { Oid } from '../postgres_ext.ts';
import type { RelationData } from '../utils/rel.ts';
import type { FILE } from '../../runtime/stdio.ts';

export const INPUT_BUF_SIZE = 65536;
export const RAW_BUF_SIZE = 65536;

/** Represents the insert method to be used during COPY FROM. */

export const CIM_SINGLE: number = 0;
export const CIM_MULTI: number = 1;
export const CIM_MULTI_CONDITIONAL: number = 2;

/**
 * Represents the different source cases we need to worry about at
 * the bottom level
 */

export const COPY_FILE: number = 0;
export const COPY_FRONTEND: number = 1;
export const COPY_CALLBACK: number = 2;

/** Represents the end-of-line terminator type of the input */

export const EOL_UNKNOWN: number = 0;
export const EOL_NL: number = 1;
export const EOL_CR: number = 2;
export const EOL_CRNL: number = 3;
export type CopyInsertMethod = number;
export type CopySource = number;
export type EolType = number;

/**
 * This struct contains all the state variables used throughout a COPY FROM
 * operation.
 */
export class CopyFromStateData extends Struct {
  routine: CopyFromRoutine = null;
  /** type of copy source */
  copy_src: CopySource = 0;
  /** used if copy_src == COPY_FILE */
  copy_file: FILE = null;
  /** used if copy_src == COPY_FRONTEND */
  fe_msgbuf: StringInfoData = null;
  /** EOL type of input */
  eol_type: EolType = 0;
  /** file or remote side's character encoding */
  file_encoding: number = 0;
  /** file encoding diff from server? */
  need_transcoding: boolean = false;
  /** encoding conversion function */
  conversion_proc: Oid = 0;
  /** relation to copy from */
  rel: RelationData = null;
  /** integer list of attnums to copy */
  attnumlist: List = null;
  /** filename, or NULL for STDIN */
  filename: Ptr = null;
  /** is 'filename' a program to popen? */
  is_program: boolean = false;
  /** function for reading data */
  data_source_cb: copy_data_source_cb = null;
  opts: CopyFormatOptions = new CopyFormatOptions();
  /** per-column CSV/TEXT CS flags */
  convert_select_flags: Arr<boolean> = null;
  /** WHERE condition (or NULL) */
  whereClause: Node = null;
  /** table name for error messages */
  cur_relname: Ptr = null;
  /** line number for error messages */
  cur_lineno: bigint = 0n;
  /** current att for error messages */
  cur_attname: Ptr = null;
  /** current att value for error messages */
  cur_attval: Ptr = null;
  /** don't output line number, att, etc. */
  relname_only: boolean = false;
  /** per-copy execution context */
  copycontext: MemoryContextData = null;
  num_defaults: AttrNumber = 0;
  /** array of input functions for each attrs */
  in_functions: FmgrInfo = null;
  /** array of element types for in_functions */
  typioparams: Arr<Oid> = null;
  escontext: ErrorSaveContext = null;
  num_errors: bigint = 0n;
  defmap: Arr<number> = null;
  defexprs: Arr<ExprState> = null;
  defaults: Arr<boolean> = null;
  /** use SIMD to scan for special chars? */
  simd_enabled: boolean = false;
  domain_with_constraint: Arr<boolean> = null;
  /** is any of defexprs volatile? */
  volatile_defexprs: boolean = false;
  /** single element list of RangeTblEntry */
  range_table: List = null;
  /** single element list of RTEPermissionInfo */
  rteperminfos: List = null;
  qualexpr: ExprState = null;
  transition_capture: TransitionCaptureState = null;
  attribute_buf: StringInfoData = new StringInfoData();
  max_fields: number = 0;
  raw_fields: Arr<Ptr> = null;
  line_buf: StringInfoData = new StringInfoData();
  /** contains the row being processed? */
  line_buf_valid: boolean = false;
  input_buf: Ptr = null;
  /** next byte to process */
  input_buf_index: number = 0;
  /** total # of bytes stored */
  input_buf_len: number = 0;
  /** true if we reached EOF */
  input_reached_eof: boolean = false;
  /** true if a conversion error happened */
  input_reached_error: boolean = false;
  raw_buf: Ptr = null;
  /** next byte to process */
  raw_buf_index: number = 0;
  /** total # of bytes stored */
  raw_buf_len: number = 0;
  /** true if we reached EOF */
  raw_reached_eof: boolean = false;
  /** number of bytes processed so far */
  bytes_processed: bigint = 0n;
  $copy(s: any): void { this.routine = s.routine; this.copy_src = s.copy_src; this.copy_file = s.copy_file; this.fe_msgbuf = s.fe_msgbuf; this.eol_type = s.eol_type; this.file_encoding = s.file_encoding; this.need_transcoding = s.need_transcoding; this.conversion_proc = s.conversion_proc; this.rel = s.rel; this.attnumlist = s.attnumlist; this.filename = s.filename; this.is_program = s.is_program; this.data_source_cb = s.data_source_cb; this.opts.$set(s.opts); this.convert_select_flags = s.convert_select_flags; this.whereClause = s.whereClause; this.cur_relname = s.cur_relname; this.cur_lineno = s.cur_lineno; this.cur_attname = s.cur_attname; this.cur_attval = s.cur_attval; this.relname_only = s.relname_only; this.copycontext = s.copycontext; this.num_defaults = s.num_defaults; this.in_functions = s.in_functions; this.typioparams = s.typioparams; this.escontext = s.escontext; this.num_errors = s.num_errors; this.defmap = s.defmap; this.defexprs = s.defexprs; this.defaults = s.defaults; this.simd_enabled = s.simd_enabled; this.domain_with_constraint = s.domain_with_constraint; this.volatile_defexprs = s.volatile_defexprs; this.range_table = s.range_table; this.rteperminfos = s.rteperminfos; this.qualexpr = s.qualexpr; this.transition_capture = s.transition_capture; this.attribute_buf.$set(s.attribute_buf); this.max_fields = s.max_fields; this.raw_fields = s.raw_fields; this.line_buf.$set(s.line_buf); this.line_buf_valid = s.line_buf_valid; this.input_buf = s.input_buf; this.input_buf_index = s.input_buf_index; this.input_buf_len = s.input_buf_len; this.input_reached_eof = s.input_reached_eof; this.input_reached_error = s.input_reached_error; this.raw_buf = s.raw_buf; this.raw_buf_index = s.raw_buf_index; this.raw_buf_len = s.raw_buf_len; this.raw_reached_eof = s.raw_reached_eof; this.bytes_processed = s.bytes_processed; }
  $clear(): void { this.routine = null; this.copy_src = 0; this.copy_file = null; this.fe_msgbuf = null; this.eol_type = 0; this.file_encoding = 0; this.need_transcoding = false; this.conversion_proc = 0; this.rel = null; this.attnumlist = null; this.filename = null; this.is_program = false; this.data_source_cb = null; this.opts.$zero(); this.convert_select_flags = null; this.whereClause = null; this.cur_relname = null; this.cur_lineno = 0n; this.cur_attname = null; this.cur_attval = null; this.relname_only = false; this.copycontext = null; this.num_defaults = 0; this.in_functions = null; this.typioparams = null; this.escontext = null; this.num_errors = 0n; this.defmap = null; this.defexprs = null; this.defaults = null; this.simd_enabled = false; this.domain_with_constraint = null; this.volatile_defexprs = false; this.range_table = null; this.rteperminfos = null; this.qualexpr = null; this.transition_capture = null; this.attribute_buf.$zero(); this.max_fields = 0; this.raw_fields = null; this.line_buf.$zero(); this.line_buf_valid = false; this.input_buf = null; this.input_buf_index = 0; this.input_buf_len = 0; this.input_reached_eof = false; this.input_reached_error = false; this.raw_buf = null; this.raw_buf_index = 0; this.raw_buf_len = 0; this.raw_reached_eof = false; this.bytes_processed = 0n; }
  static at(p: CopyFromStateData, i: number): CopyFromStateData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 592;
  static $layout: Layout = [["routine", 0, "ptr", 0], ["copy_src", 8, "e32", 0], ["copy_file", 16, "ptr", 0], ["fe_msgbuf", 24, "ptr", 0], ["eol_type", 32, "e32", 0], ["file_encoding", 36, "i32", 0], ["need_transcoding", 40, "bool", 0], ["conversion_proc", 44, "u32", 0], ["rel", 48, "ptr", 0], ["attnumlist", 56, "ptr", 0], ["filename", 64, "ptr", 0], ["is_program", 72, "bool", 0], ["data_source_cb", 80, "ptr", 0], ["opts", 88, "obj", 0, () => CopyFormatOptions], ["convert_select_flags", 280, "ptr", 0], ["whereClause", 288, "ptr", 0], ["cur_relname", 296, "ptr", 0], ["cur_lineno", 304, "u64", 0], ["cur_attname", 312, "ptr", 0], ["cur_attval", 320, "ptr", 0], ["relname_only", 328, "bool", 0], ["copycontext", 336, "ptr", 0], ["num_defaults", 344, "i16", 0], ["in_functions", 352, "ptr", 0], ["typioparams", 360, "ptr", 0], ["escontext", 368, "ptr", 0], ["num_errors", 376, "u64", 0], ["defmap", 384, "ptr", 0], ["defexprs", 392, "ptr", 0], ["defaults", 400, "ptr", 0], ["simd_enabled", 408, "bool", 0], ["domain_with_constraint", 416, "ptr", 0], ["volatile_defexprs", 424, "bool", 0], ["range_table", 432, "ptr", 0], ["rteperminfos", 440, "ptr", 0], ["qualexpr", 448, "ptr", 0], ["transition_capture", 456, "ptr", 0], ["attribute_buf", 464, "obj", 0, () => StringInfoData], ["max_fields", 488, "i32", 0], ["raw_fields", 496, "ptr", 0], ["line_buf", 504, "obj", 0, () => StringInfoData], ["line_buf_valid", 528, "bool", 0], ["input_buf", 536, "ptr", 0], ["input_buf_index", 544, "i32", 0], ["input_buf_len", 548, "i32", 0], ["input_reached_eof", 552, "bool", 0], ["input_reached_error", 553, "bool", 0], ["raw_buf", 560, "ptr", 0], ["raw_buf_index", 568, "i32", 0], ["raw_buf_len", 572, "i32", 0], ["raw_reached_eof", 576, "bool", 0], ["bytes_processed", 584, "u64", 0]];
}
