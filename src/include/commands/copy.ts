import { Arr, Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { List } from '../nodes/pg_list.ts';

export const COPY_HEADER_FALSE = 0;
export const COPY_HEADER_TRUE = 1;
export const COPY_HEADER_MATCH = -1;

/**
 * Represents where to save input processing errors.  More values to be added
 * in the future.
 */

export const COPY_ON_ERROR_STOP: number = 0;
export const COPY_ON_ERROR_IGNORE: number = 1;
export const COPY_ON_ERROR_SET_NULL: number = 2;

/** Represents verbosity of logged messages by COPY command. */

export const COPY_LOG_VERBOSITY_SILENT: number = -1;
export const COPY_LOG_VERBOSITY_DEFAULT: number = 0;
export const COPY_LOG_VERBOSITY_VERBOSE: number = 1;

/** Represents the format of the COPY operation. */

export const COPY_FORMAT_TEXT: number = 0;
export const COPY_FORMAT_BINARY: number = 1;
export const COPY_FORMAT_CSV: number = 2;
export const COPY_FORMAT_JSON: number = 3;
export type copy_data_source_cb = (a0: any, a1: number, a2: number) => number;
export type copy_data_dest_cb = (a0: any, a1: number) => void;
export type CopyOnErrorChoice = number;
export type CopyLogVerbosityChoice = number;
export type CopyFormat = number;

/**
 * A struct to hold COPY options, in a parsed form. All of these are related
 * to formatting, except for 'freeze', which doesn't really belong here, but
 * it's expedient to parse it along with all the other options.
 */
export class CopyFormatOptions extends Struct {
  file_encoding: number = 0;
  /** format of the COPY operation */
  format: CopyFormat = 0;
  /** freeze rows on loading? */
  freeze: boolean = false;
  header_line: number = 0;
  /** NULL marker string (server encoding!) */
  null_print: Ptr = null;
  /** length of same */
  null_print_len: number = 0;
  /** same converted to file encoding */
  null_print_client: Ptr = null;
  /** DEFAULT marker string */
  default_print: Ptr = null;
  /** length of same */
  default_print_len: number = 0;
  /** column delimiter (must be 1 byte) */
  delim: Ptr = null;
  /** CSV quote char (must be 1 byte) */
  quote: Ptr = null;
  /** CSV escape char (must be 1 byte) */
  escape: Ptr = null;
  /** list of column names */
  force_quote: List = null;
  /** FORCE_QUOTE *? */
  force_quote_all: boolean = false;
  /** per-column CSV FQ flags */
  force_quote_flags: Arr<boolean> = null;
  /** list of column names */
  force_notnull: List = null;
  /** FORCE_NOT_NULL *? */
  force_notnull_all: boolean = false;
  /** per-column CSV FNN flags */
  force_notnull_flags: Arr<boolean> = null;
  /** add JSON array decorations */
  force_array: boolean = false;
  /** list of column names */
  force_null: List = null;
  /** FORCE_NULL *? */
  force_null_all: boolean = false;
  /** per-column CSV FN flags */
  force_null_flags: Arr<boolean> = null;
  /** do selective binary conversion? */
  convert_selectively: boolean = false;
  /** what to do when error happened */
  on_error: CopyOnErrorChoice = 0;
  /** verbosity of logged messages */
  log_verbosity: CopyLogVerbosityChoice = 0;
  /** maximum tolerable number of errors */
  reject_limit: bigint = 0n;
  /** list of column names (can be NIL) */
  convert_select: List = null;
  $copy(s: any): void { this.file_encoding = s.file_encoding; this.format = s.format; this.freeze = s.freeze; this.header_line = s.header_line; this.null_print = s.null_print; this.null_print_len = s.null_print_len; this.null_print_client = s.null_print_client; this.default_print = s.default_print; this.default_print_len = s.default_print_len; this.delim = s.delim; this.quote = s.quote; this.escape = s.escape; this.force_quote = s.force_quote; this.force_quote_all = s.force_quote_all; this.force_quote_flags = s.force_quote_flags; this.force_notnull = s.force_notnull; this.force_notnull_all = s.force_notnull_all; this.force_notnull_flags = s.force_notnull_flags; this.force_array = s.force_array; this.force_null = s.force_null; this.force_null_all = s.force_null_all; this.force_null_flags = s.force_null_flags; this.convert_selectively = s.convert_selectively; this.on_error = s.on_error; this.log_verbosity = s.log_verbosity; this.reject_limit = s.reject_limit; this.convert_select = s.convert_select; }
  $clear(): void { this.file_encoding = 0; this.format = 0; this.freeze = false; this.header_line = 0; this.null_print = null; this.null_print_len = 0; this.null_print_client = null; this.default_print = null; this.default_print_len = 0; this.delim = null; this.quote = null; this.escape = null; this.force_quote = null; this.force_quote_all = false; this.force_quote_flags = null; this.force_notnull = null; this.force_notnull_all = false; this.force_notnull_flags = null; this.force_array = false; this.force_null = null; this.force_null_all = false; this.force_null_flags = null; this.convert_selectively = false; this.on_error = 0; this.log_verbosity = 0; this.reject_limit = 0n; this.convert_select = null; }
  static at(p: CopyFormatOptions, i: number): CopyFormatOptions { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 192;
  static $layout: Layout = [["file_encoding", 0, "i32", 0], ["format", 4, "e32", 0], ["freeze", 8, "bool", 0], ["header_line", 12, "i32", 0], ["null_print", 16, "ptr", 0], ["null_print_len", 24, "i32", 0], ["null_print_client", 32, "ptr", 0], ["default_print", 40, "ptr", 0], ["default_print_len", 48, "i32", 0], ["delim", 56, "ptr", 0], ["quote", 64, "ptr", 0], ["escape", 72, "ptr", 0], ["force_quote", 80, "ptr", 0], ["force_quote_all", 88, "bool", 0], ["force_quote_flags", 96, "ptr", 0], ["force_notnull", 104, "ptr", 0], ["force_notnull_all", 112, "bool", 0], ["force_notnull_flags", 120, "ptr", 0], ["force_array", 128, "bool", 0], ["force_null", 136, "ptr", 0], ["force_null_all", 144, "bool", 0], ["force_null_flags", 152, "ptr", 0], ["convert_selectively", 160, "bool", 0], ["on_error", 164, "e32", 0], ["log_verbosity", 168, "e32", 0], ["reject_limit", 176, "i64", 0], ["convert_select", 184, "ptr", 0]];
}
