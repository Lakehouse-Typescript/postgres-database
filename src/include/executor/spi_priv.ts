import { slist_head } from '../lib/ilist.ts';
import { Arr, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { QueryEnvironment } from '../../backend/utils/misc/queryenvironment.ts';
import type { SubTransactionId } from '../c.ts';
import type { SPITupleTable } from './spi.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { ParserSetupHook } from '../nodes/params.ts';
import type { List } from '../nodes/pg_list.ts';
import type { RawParseMode } from '../parser/parser.ts';
import type { Oid } from '../postgres_ext.ts';

export const _SPI_PLAN_MAGIC = 569278163;

export class _SPI_connection extends Struct {
  /** by Executor */
  processed: bigint = 0n;
  /** tuptable currently being built */
  tuptable: SPITupleTable = null;
  execSubid: SubTransactionId = 0;
  /** list of all live SPITupleTables */
  tuptables: slist_head = new slist_head();
  /** procedure context */
  procCxt: MemoryContextData = null;
  /** executor context */
  execCxt: MemoryContextData = null;
  /** context of SPI_connect's caller */
  savedcxt: MemoryContextData = null;
  /** ID of connecting subtransaction */
  connectSubid: SubTransactionId = 0;
  /** query environment setup for SPI level */
  queryEnv: QueryEnvironment = null;
  atomic: boolean = false;
  internal_xact: boolean = false;
  outer_processed: bigint = 0n;
  outer_tuptable: SPITupleTable = null;
  outer_result: number = 0;
  $copy(s: any): void { this.processed = s.processed; this.tuptable = s.tuptable; this.execSubid = s.execSubid; this.tuptables.$set(s.tuptables); this.procCxt = s.procCxt; this.execCxt = s.execCxt; this.savedcxt = s.savedcxt; this.connectSubid = s.connectSubid; this.queryEnv = s.queryEnv; this.atomic = s.atomic; this.internal_xact = s.internal_xact; this.outer_processed = s.outer_processed; this.outer_tuptable = s.outer_tuptable; this.outer_result = s.outer_result; }
  $clear(): void { this.processed = 0n; this.tuptable = null; this.execSubid = 0; this.tuptables.$zero(); this.procCxt = null; this.execCxt = null; this.savedcxt = null; this.connectSubid = 0; this.queryEnv = null; this.atomic = false; this.internal_xact = false; this.outer_processed = 0n; this.outer_tuptable = null; this.outer_result = 0; }
  static at(p: _SPI_connection, i: number): _SPI_connection { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["processed", 0, "u64", 0], ["tuptable", 8, "ptr", 0], ["execSubid", 16, "u32", 0], ["tuptables", 24, "obj", 0, () => slist_head], ["procCxt", 32, "ptr", 0], ["execCxt", 40, "ptr", 0], ["savedcxt", 48, "ptr", 0], ["connectSubid", 56, "u32", 0], ["queryEnv", 64, "ptr", 0], ["atomic", 72, "bool", 0], ["internal_xact", 73, "bool", 0], ["outer_processed", 80, "u64", 0], ["outer_tuptable", 88, "ptr", 0], ["outer_result", 96, "i32", 0]];
}

/**
 * SPI plans have three states: saved, unsaved, or temporary.
 *
 * Ordinarily, the _SPI_plan struct itself as well as the argtypes array
 * are in a dedicated memory context identified by plancxt (which can be
 * really small).  All the other subsidiary state is in plancache entries
 * identified by plancache_list (note: the list cells themselves are in
 * plancxt).
 *
 * In an unsaved plan, the plancxt as well as the plancache entries' contexts
 * are children of the SPI procedure context, so they'll all disappear at
 * function exit.  plancache.c also knows that the plancache entries are
 * "unsaved", so it doesn't link them into its global list; hence they do
 * not respond to inval events.  This is OK since we are presumably holding
 * adequate locks to prevent other backends from messing with the tables.
 *
 * For a saved plan, the plancxt is made a child of CacheMemoryContext
 * since it should persist until explicitly destroyed.  Likewise, the
 * plancache entries will be under CacheMemoryContext since we tell
 * plancache.c to save them.  We rely on plancache.c to keep the cache
 * entries up-to-date as needed in the face of invalidation events.
 *
 * There are also "temporary" SPI plans, in which the _SPI_plan struct is
 * not even palloc'd but just exists in some function's local variable.
 * The plancache entries are unsaved and exist under the SPI executor context,
 * while additional data such as argtypes and list cells is loose in the SPI
 * executor context.  Such plans can be identified by having plancxt == NULL.
 *
 * We can also have "one-shot" SPI plans (which are typically temporary,
 * as described above).  These are meant to be executed once and discarded,
 * and various optimizations are made on the assumption of single use.
 * Note in particular that the CachedPlanSources within such an SPI plan
 * are not "complete" until execution.
 *
 * Note: if the original query string contained only whitespace and comments,
 * the plancache_list will be NIL and so there is no place to store the
 * query string.  We don't care about that, but we do care about the
 * argument type array, which is why it's seemingly-redundantly stored.
 */
export class _SPI_plan extends Struct {
  /** should equal _SPI_PLAN_MAGIC */
  magic: number = 0;
  /** saved or unsaved plan? */
  saved: boolean = false;
  /** one-shot plan? */
  oneshot: boolean = false;
  /** one CachedPlanSource per parsetree */
  plancache_list: List = null;
  /** Context containing _SPI_plan and data */
  plancxt: MemoryContextData = null;
  /** raw_parser() mode */
  parse_mode: RawParseMode = 0;
  /** Cursor options used for planning */
  cursor_options: number = 0;
  /** number of plan arguments */
  nargs: number = 0;
  /** Argument types (NULL if nargs is 0) */
  argtypes: Arr<Oid> = null;
  /** alternative parameter spec method */
  parserSetup: ParserSetupHook = null;
  parserSetupArg: any = null;
  $copy(s: any): void { this.magic = s.magic; this.saved = s.saved; this.oneshot = s.oneshot; this.plancache_list = s.plancache_list; this.plancxt = s.plancxt; this.parse_mode = s.parse_mode; this.cursor_options = s.cursor_options; this.nargs = s.nargs; this.argtypes = s.argtypes; this.parserSetup = s.parserSetup; this.parserSetupArg = s.parserSetupArg; }
  $clear(): void { this.magic = 0; this.saved = false; this.oneshot = false; this.plancache_list = null; this.plancxt = null; this.parse_mode = 0; this.cursor_options = 0; this.nargs = 0; this.argtypes = null; this.parserSetup = null; this.parserSetupArg = null; }
  static at(p: _SPI_plan, i: number): _SPI_plan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["magic", 0, "i32", 0], ["saved", 4, "bool", 0], ["oneshot", 5, "bool", 0], ["plancache_list", 8, "ptr", 0], ["plancxt", 16, "ptr", 0], ["parse_mode", 24, "e32", 0], ["cursor_options", 28, "i32", 0], ["nargs", 32, "i32", 0], ["argtypes", 40, "ptr", 0], ["parserSetup", 48, "ptr", 0], ["parserSetupArg", 56, "ptr", 0]];
}
