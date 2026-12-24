import { Arr, Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { StringInfoData } from '../lib/stringinfo.ts';
import type { Bitmapset } from '../nodes/bitmapset.ts';
import type { NodeTag } from '../nodes/nodes.ts';
import type { DefElem } from '../nodes/parsenodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { PlannedStmt } from '../nodes/plannodes.ts';
import type { ParseState } from '../parser/parse_node.ts';

export const EXPLAIN_SERIALIZE_NONE: number = 0;
export const EXPLAIN_SERIALIZE_TEXT: number = 1;
export const EXPLAIN_SERIALIZE_BINARY: number = 2;
export const EXPLAIN_FORMAT_TEXT: number = 0;
export const EXPLAIN_FORMAT_XML: number = 1;
export const EXPLAIN_FORMAT_JSON: number = 2;
export const EXPLAIN_FORMAT_YAML: number = 3;
export type ExplainSerializeOption = number;
export type ExplainFormat = number;
export type explain_validate_options_hook_type = (a0: ExplainState, a1: List, a2: ParseState) => void;
export type ExplainOptionHandler = (a0: ExplainState, a1: DefElem, a2: ParseState) => void;
export type ExplainOptionGUCCheckHandler = (a0: Ptr, a1: Ptr, a2: NodeTag) => boolean;

export class ExplainWorkersState extends Struct {
  /** # of worker processes the plan used */
  num_workers: number = 0;
  /** per-worker state-initialized flags */
  worker_inited: Arr<boolean> = null;
  /** per-worker transient output buffers */
  worker_str: StringInfoData = null;
  /** per-worker grouping state save areas */
  worker_state_save: Arr<number> = null;
  /** saved output buffer while redirecting */
  prev_str: StringInfoData = null;
  $copy(s: any): void { this.num_workers = s.num_workers; this.worker_inited = s.worker_inited; this.worker_str = s.worker_str; this.worker_state_save = s.worker_state_save; this.prev_str = s.prev_str; }
  $clear(): void { this.num_workers = 0; this.worker_inited = null; this.worker_str = null; this.worker_state_save = null; this.prev_str = null; }
  static at(p: ExplainWorkersState, i: number): ExplainWorkersState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["num_workers", 0, "i32", 0], ["worker_inited", 8, "ptr", 0], ["worker_str", 16, "ptr", 0], ["worker_state_save", 24, "ptr", 0], ["prev_str", 32, "ptr", 0]];
}

export class ExplainState extends Struct {
  /** output buffer */
  str: StringInfoData = null;
  /** be verbose */
  verbose: boolean = false;
  /** print actual times */
  analyze: boolean = false;
  /** print estimated costs */
  costs: boolean = false;
  /** print buffer usage */
  buffers: boolean = false;
  /** print WAL usage */
  wal: boolean = false;
  /** print detailed node timing */
  timing: boolean = false;
  /** print total planning and execution timing */
  summary: boolean = false;
  /** print planner's memory usage information */
  memory: boolean = false;
  /** print modified settings */
  settings: boolean = false;
  /** print info about IO (prefetch, ...) */
  io: boolean = false;
  /** generate a generic plan */
  generic: boolean = false;
  /** serialize the query's output? */
  serialize: ExplainSerializeOption = 0;
  /** output format */
  format: ExplainFormat = 0;
  /** current indentation level */
  indent: number = 0;
  /** format-specific grouping state */
  grouping_stack: List = null;
  /** top of plan */
  pstmt: PlannedStmt = null;
  /** range table */
  rtable: List = null;
  /** alias names for RTEs */
  rtable_names: List = null;
  /** context list for deparsing expressions */
  deparse_cxt: List = null;
  /** ids of SubPlans we've printed */
  printed_subplans: Bitmapset = null;
  /** set if we find an invisible Gather */
  hide_workers: boolean = false;
  rtable_size: number = 0;
  /** needed if parallel plan */
  workers_state: ExplainWorkersState = null;
  extension_state: Arr<any> = null;
  extension_state_allocated: number = 0;
  $copy(s: any): void { this.str = s.str; this.verbose = s.verbose; this.analyze = s.analyze; this.costs = s.costs; this.buffers = s.buffers; this.wal = s.wal; this.timing = s.timing; this.summary = s.summary; this.memory = s.memory; this.settings = s.settings; this.io = s.io; this.generic = s.generic; this.serialize = s.serialize; this.format = s.format; this.indent = s.indent; this.grouping_stack = s.grouping_stack; this.pstmt = s.pstmt; this.rtable = s.rtable; this.rtable_names = s.rtable_names; this.deparse_cxt = s.deparse_cxt; this.printed_subplans = s.printed_subplans; this.hide_workers = s.hide_workers; this.rtable_size = s.rtable_size; this.workers_state = s.workers_state; this.extension_state = s.extension_state; this.extension_state_allocated = s.extension_state_allocated; }
  $clear(): void { this.str = null; this.verbose = false; this.analyze = false; this.costs = false; this.buffers = false; this.wal = false; this.timing = false; this.summary = false; this.memory = false; this.settings = false; this.io = false; this.generic = false; this.serialize = 0; this.format = 0; this.indent = 0; this.grouping_stack = null; this.pstmt = null; this.rtable = null; this.rtable_names = null; this.deparse_cxt = null; this.printed_subplans = null; this.hide_workers = false; this.rtable_size = 0; this.workers_state = null; this.extension_state = null; this.extension_state_allocated = 0; }
  static at(p: ExplainState, i: number): ExplainState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["str", 0, "ptr", 0], ["verbose", 8, "bool", 0], ["analyze", 9, "bool", 0], ["costs", 10, "bool", 0], ["buffers", 11, "bool", 0], ["wal", 12, "bool", 0], ["timing", 13, "bool", 0], ["summary", 14, "bool", 0], ["memory", 15, "bool", 0], ["settings", 16, "bool", 0], ["io", 17, "bool", 0], ["generic", 18, "bool", 0], ["serialize", 20, "e32", 0], ["format", 24, "e32", 0], ["indent", 28, "i32", 0], ["grouping_stack", 32, "ptr", 0], ["pstmt", 40, "ptr", 0], ["rtable", 48, "ptr", 0], ["rtable_names", 56, "ptr", 0], ["deparse_cxt", 64, "ptr", 0], ["printed_subplans", 72, "ptr", 0], ["hide_workers", 80, "bool", 0], ["rtable_size", 84, "i32", 0], ["workers_state", 88, "ptr", 0], ["extension_state", 96, "ptr", 0], ["extension_state_allocated", 104, "i32", 0]];
}
