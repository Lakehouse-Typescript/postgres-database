import { QueryCompletion } from '../tcop/cmdtag.ts';
import { Arr, Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { QueryEnvironment } from '../../backend/utils/misc/queryenvironment.ts';
import type { Tuplestorestate } from '../../backend/utils/sort/tuplestore.ts';
import type { TupleDescData } from '../access/tupdesc.ts';
import type { SubTransactionId } from '../c.ts';
import type { TimestampTz } from '../datatype/timestamp.ts';
import type { QueryDesc } from '../executor/execdesc.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { ParamListInfoData } from '../nodes/params.ts';
import type { List } from '../nodes/pg_list.ts';
import type { CommandTag } from '../tcop/cmdtag.ts';
import type { CachedPlan } from './plancache.ts';
import type { ResourceOwnerData } from './resowner.ts';
import type { SnapshotData } from './snapshot.ts';

/**
 * We have several execution strategies for Portals, depending on what
 * query or queries are to be executed.  (Note: in all cases, a Portal
 * executes just a single source-SQL query, and thus produces just a
 * single result from the user's viewpoint.  However, the rule rewriter
 * may expand the single source query to zero or many actual queries.)
 *
 * PORTAL_ONE_SELECT: the portal contains one single SELECT query.  We run
 * the Executor incrementally as results are demanded.  This strategy also
 * supports holdable cursors (the Executor results can be dumped into a
 * tuplestore for access after transaction completion).
 *
 * PORTAL_ONE_RETURNING: the portal contains a single INSERT/UPDATE/DELETE/
 * MERGE query with a RETURNING clause (plus possibly auxiliary queries added
 * by rule rewriting).  On first execution, we run the portal to completion
 * and dump the primary query's results into the portal tuplestore; the
 * results are then returned to the client as demanded.  (We can't support
 * suspension of the query partway through, because the AFTER TRIGGER code
 * can't cope, and also because we don't want to risk failing to execute
 * all the auxiliary queries.)
 *
 * PORTAL_ONE_MOD_WITH: the portal contains one single SELECT query, but
 * it has data-modifying CTEs.  This is currently treated the same as the
 * PORTAL_ONE_RETURNING case because of the possibility of needing to fire
 * triggers.  It may act more like PORTAL_ONE_SELECT in future.
 *
 * PORTAL_UTIL_SELECT: the portal contains a utility statement that returns
 * a SELECT-like result (for example, EXPLAIN or SHOW).  On first execution,
 * we run the statement and dump its results into the portal tuplestore;
 * the results are then returned to the client as demanded.
 *
 * PORTAL_MULTI_QUERY: all other cases.  Here, we do not support partial
 * execution: the portal's queries will be run to completion on first call.
 */

export const PORTAL_ONE_SELECT: number = 0;
export const PORTAL_ONE_RETURNING: number = 1;
export const PORTAL_ONE_MOD_WITH: number = 2;
export const PORTAL_UTIL_SELECT: number = 3;
export const PORTAL_MULTI_QUERY: number = 4;

/**
 * A portal is always in one of these states.  It is possible to transit
 * from ACTIVE back to READY if the query is not run to completion;
 * otherwise we never back up in status.
 */

export const PORTAL_NEW: number = 0;
export const PORTAL_DEFINED: number = 1;
export const PORTAL_READY: number = 2;
export const PORTAL_ACTIVE: number = 3;
export const PORTAL_DONE: number = 4;
export const PORTAL_FAILED: number = 5;
export type PortalStrategy = number;
export type PortalStatus = number;

export class PortalData extends Struct {
  /** portal's name */
  name: Ptr = null;
  /** source prepared statement (NULL if none) */
  prepStmtName: Ptr = null;
  /** subsidiary memory for portal */
  portalContext: MemoryContextData = null;
  /** resources owned by portal */
  resowner: ResourceOwnerData = null;
  /** cleanup hook */
  cleanup: (a0: PortalData) => void = null;
  /** the creating subxact */
  createSubid: SubTransactionId = 0;
  /** the last subxact with activity */
  activeSubid: SubTransactionId = 0;
  /** creating subxact's nesting level */
  createLevel: number = 0;
  /** text of query (as of 8.4, never NULL) */
  sourceText: Ptr = null;
  /** command tag for original query */
  commandTag: CommandTag = 0;
  /** command completion data for executed query */
  qc: QueryCompletion = new QueryCompletion();
  /** list of PlannedStmts */
  stmts: List = null;
  /** CachedPlan, if stmts are from one */
  cplan: CachedPlan = null;
  /** params to pass to query */
  portalParams: ParamListInfoData = null;
  /** environment for query */
  queryEnv: QueryEnvironment = null;
  /** see above */
  strategy: PortalStrategy = 0;
  /** DECLARE CURSOR option bits */
  cursorOptions: number = 0;
  /** see above */
  status: PortalStatus = 0;
  /** a pinned portal can't be dropped */
  portalPinned: boolean = false;
  autoHeld: boolean = false;
  /** info needed for executor invocation */
  queryDesc: QueryDesc = null;
  /** descriptor for result tuples */
  tupDesc: TupleDescData = null;
  /** a format code for each column */
  formats: Arr<number> = null;
  /** active snapshot, or NULL if none */
  portalSnapshot: SnapshotData = null;
  /** store for holdable cursors */
  holdStore: Tuplestorestate = null;
  /** memory containing holdStore */
  holdContext: MemoryContextData = null;
  /** registered snapshot, or NULL if none */
  holdSnapshot: SnapshotData = null;
  atStart: boolean = false;
  atEnd: boolean = false;
  portalPos: bigint = 0n;
  /** time at which this portal was defined */
  creation_time: TimestampTz = 0n;
  /** include this portal in pg_cursors? */
  visible: boolean = false;
  $copy(s: any): void { this.name = s.name; this.prepStmtName = s.prepStmtName; this.portalContext = s.portalContext; this.resowner = s.resowner; this.cleanup = s.cleanup; this.createSubid = s.createSubid; this.activeSubid = s.activeSubid; this.createLevel = s.createLevel; this.sourceText = s.sourceText; this.commandTag = s.commandTag; this.qc.$set(s.qc); this.stmts = s.stmts; this.cplan = s.cplan; this.portalParams = s.portalParams; this.queryEnv = s.queryEnv; this.strategy = s.strategy; this.cursorOptions = s.cursorOptions; this.status = s.status; this.portalPinned = s.portalPinned; this.autoHeld = s.autoHeld; this.queryDesc = s.queryDesc; this.tupDesc = s.tupDesc; this.formats = s.formats; this.portalSnapshot = s.portalSnapshot; this.holdStore = s.holdStore; this.holdContext = s.holdContext; this.holdSnapshot = s.holdSnapshot; this.atStart = s.atStart; this.atEnd = s.atEnd; this.portalPos = s.portalPos; this.creation_time = s.creation_time; this.visible = s.visible; }
  $clear(): void { this.name = null; this.prepStmtName = null; this.portalContext = null; this.resowner = null; this.cleanup = null; this.createSubid = 0; this.activeSubid = 0; this.createLevel = 0; this.sourceText = null; this.commandTag = 0; this.qc.$zero(); this.stmts = null; this.cplan = null; this.portalParams = null; this.queryEnv = null; this.strategy = 0; this.cursorOptions = 0; this.status = 0; this.portalPinned = false; this.autoHeld = false; this.queryDesc = null; this.tupDesc = null; this.formats = null; this.portalSnapshot = null; this.holdStore = null; this.holdContext = null; this.holdSnapshot = null; this.atStart = false; this.atEnd = false; this.portalPos = 0n; this.creation_time = 0n; this.visible = false; }
  static at(p: PortalData, i: number): PortalData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 224;
  static $layout: Layout = [["name", 0, "ptr", 0], ["prepStmtName", 8, "ptr", 0], ["portalContext", 16, "ptr", 0], ["resowner", 24, "ptr", 0], ["cleanup", 32, "ptr", 0], ["createSubid", 40, "u32", 0], ["activeSubid", 44, "u32", 0], ["createLevel", 48, "i32", 0], ["sourceText", 56, "ptr", 0], ["commandTag", 64, "e32", 0], ["qc", 72, "obj", 0, () => QueryCompletion], ["stmts", 88, "ptr", 0], ["cplan", 96, "ptr", 0], ["portalParams", 104, "ptr", 0], ["queryEnv", 112, "ptr", 0], ["strategy", 120, "e32", 0], ["cursorOptions", 124, "i32", 0], ["status", 128, "e32", 0], ["portalPinned", 132, "bool", 0], ["autoHeld", 133, "bool", 0], ["queryDesc", 136, "ptr", 0], ["tupDesc", 144, "ptr", 0], ["formats", 152, "ptr", 0], ["portalSnapshot", 160, "ptr", 0], ["holdStore", 168, "ptr", 0], ["holdContext", 176, "ptr", 0], ["holdSnapshot", 184, "ptr", 0], ["atStart", 192, "bool", 0], ["atEnd", 193, "bool", 0], ["portalPos", 200, "u64", 0], ["creation_time", 208, "i64", 0], ["visible", 216, "bool", 0]];
}
