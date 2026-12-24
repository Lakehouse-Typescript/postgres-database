import { slist_node } from '../lib/ilist.ts';
import { Arr, Layout, Struct, elemAt, owned } from '../../runtime/c.ts';
import type { HeapTupleData } from '../access/htup.ts';
import type { TupleDescData } from '../access/tupdesc.ts';
import type { SubTransactionId } from '../c.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { ParamListInfoData, ParserSetupHook } from '../nodes/params.ts';
import type { RawParseMode } from '../parser/parser.ts';
import type { DestReceiver } from '../tcop/dest.ts';
import type { ResourceOwnerData } from '../utils/resowner.ts';

export const SPI_OK_UTILITY = 4;
export const SPI_OK_SELECT = 5;
export const SPI_OK_INSERT = 7;
export const SPI_OK_DELETE = 8;
export const SPI_OK_FINISH = 2;
export const SPI_OPT_NONATOMIC = 1;
export const SPI_OK_CONNECT = 1;
export const SPI_ERROR_ARGUMENT = -6;
export const SPI_ERROR_PARAM = -7;
export const SPI_ERROR_UNCONNECTED = -4;
export const SPI_ERROR_NOATTRIBUTE = -9;
export const SPI_ERROR_TYPUNKNOWN = -11;
export const SPI_ERROR_CONNECT = -1;
export const SPI_ERROR_COPY = -2;
export const SPI_ERROR_OPUNKNOWN = -3;
export const SPI_ERROR_TRANSACTION = -8;
export const SPI_ERROR_NOOUTFUNC = -10;
export const SPI_ERROR_REL_DUPLICATE = -12;
export const SPI_ERROR_REL_NOT_FOUND = -13;
export const SPI_OK_FETCH = 3;
export const SPI_OK_SELINTO = 6;
export const SPI_OK_UPDATE = 9;
export const SPI_OK_CURSOR = 10;
export const SPI_OK_INSERT_RETURNING = 11;
export const SPI_OK_DELETE_RETURNING = 12;
export const SPI_OK_UPDATE_RETURNING = 13;
export const SPI_OK_REWRITTEN = 14;
export const SPI_OK_REL_REGISTER = 15;
export const SPI_OK_REL_UNREGISTER = 16;
export const SPI_OK_TD_REGISTER = 17;
export const SPI_OK_MERGE = 18;
export const SPI_OK_MERGE_RETURNING = 19;

export class SPITupleTable extends Struct {
  /** tuple descriptor */
  tupdesc: TupleDescData = null;
  /** array of tuples */
  vals: Arr<HeapTupleData> = null;
  /** number of valid tuples */
  numvals: bigint = 0n;
  /** allocated length of vals array */
  alloced: bigint = 0n;
  /** memory context of result table */
  tuptabcxt: MemoryContextData = null;
  /** link for internal bookkeeping */
  next: slist_node = owned(new slist_node(), this);
  /** subxact in which tuptable was created */
  subid: SubTransactionId = 0;
  $copy(s: any): void { this.tupdesc = s.tupdesc; this.vals = s.vals; this.numvals = s.numvals; this.alloced = s.alloced; this.tuptabcxt = s.tuptabcxt; this.next.$set(s.next); this.subid = s.subid; }
  $clear(): void { this.tupdesc = null; this.vals = null; this.numvals = 0n; this.alloced = 0n; this.tuptabcxt = null; this.next.$zero(); this.subid = 0; }
  static at(p: SPITupleTable, i: number): SPITupleTable { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["tupdesc", 0, "ptr", 0], ["vals", 8, "ptr", 0], ["numvals", 16, "u64", 0], ["alloced", 24, "u64", 0], ["tuptabcxt", 32, "ptr", 0], ["next", 40, "obj", 0, () => slist_node], ["subid", 48, "u32", 0]];
}

/** Optional arguments for SPI_prepare_extended */
export class SPIPrepareOptions extends Struct {
  parserSetup: ParserSetupHook = null;
  parserSetupArg: any = null;
  parseMode: RawParseMode = 0;
  cursorOptions: number = 0;
  $copy(s: any): void { this.parserSetup = s.parserSetup; this.parserSetupArg = s.parserSetupArg; this.parseMode = s.parseMode; this.cursorOptions = s.cursorOptions; }
  $clear(): void { this.parserSetup = null; this.parserSetupArg = null; this.parseMode = 0; this.cursorOptions = 0; }
  static at(p: SPIPrepareOptions, i: number): SPIPrepareOptions { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["parserSetup", 0, "ptr", 0], ["parserSetupArg", 8, "ptr", 0], ["parseMode", 16, "e32", 0], ["cursorOptions", 20, "i32", 0]];
}

/** Optional arguments for SPI_execute[_plan]_extended */
export class SPIExecuteOptions extends Struct {
  params: ParamListInfoData = null;
  read_only: boolean = false;
  allow_nonatomic: boolean = false;
  must_return_tuples: boolean = false;
  tcount: bigint = 0n;
  dest: DestReceiver = null;
  owner: ResourceOwnerData = null;
  $copy(s: any): void { this.params = s.params; this.read_only = s.read_only; this.allow_nonatomic = s.allow_nonatomic; this.must_return_tuples = s.must_return_tuples; this.tcount = s.tcount; this.dest = s.dest; this.owner = s.owner; }
  $clear(): void { this.params = null; this.read_only = false; this.allow_nonatomic = false; this.must_return_tuples = false; this.tcount = 0n; this.dest = null; this.owner = null; }
  static at(p: SPIExecuteOptions, i: number): SPIExecuteOptions { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["params", 0, "ptr", 0], ["read_only", 8, "bool", 0], ["allow_nonatomic", 9, "bool", 0], ["must_return_tuples", 10, "bool", 0], ["tcount", 16, "u64", 0], ["dest", 24, "ptr", 0], ["owner", 32, "ptr", 0]];
}

/** Optional arguments for SPI_cursor_parse_open */
export class SPIParseOpenOptions extends Struct {
  params: ParamListInfoData = null;
  cursorOptions: number = 0;
  read_only: boolean = false;
  $copy(s: any): void { this.params = s.params; this.cursorOptions = s.cursorOptions; this.read_only = s.read_only; }
  $clear(): void { this.params = null; this.cursorOptions = 0; this.read_only = false; }
  static at(p: SPIParseOpenOptions, i: number): SPIParseOpenOptions { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["params", 0, "ptr", 0], ["cursorOptions", 8, "i32", 0], ["read_only", 12, "bool", 0]];
}
