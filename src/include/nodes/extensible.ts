import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { shm_toc } from '../../backend/storage/ipc/shm_toc.ts';
import type { ParallelContext } from '../access/parallel.ts';
import type { ExplainState } from '../commands/explain_state.ts';
import type { TupleTableSlot } from '../executor/tuptable.ts';
import type { StringInfoData } from '../lib/stringinfo.ts';
import type { CustomScanState, EState } from './execnodes.ts';
import type { Node, NodeTag } from './nodes.ts';
import type { CustomPath, PlannerInfo, RelOptInfo } from './pathnodes.ts';
import type { List } from './pg_list.ts';
import type { CustomScan, Plan } from './plannodes.ts';

export const CUSTOMPATH_SUPPORT_MARK_RESTORE = 2;
export const CUSTOMPATH_SUPPORT_BACKWARD_SCAN = 1;
export const EXTNODENAME_MAX_LEN = 64;
export const CUSTOMPATH_SUPPORT_PROJECTION = 4;

/**
 * An extensible node is a new type of node defined by an extension.  The
 * type is always T_ExtensibleNode, while the extnodename identifies the
 * specific type of node.  extnodename can be looked up to find the
 * ExtensibleNodeMethods for this node type.
 */
export class ExtensibleNode extends Struct {
  type: NodeTag = 0;
  /** identifier of ExtensibleNodeMethods */
  extnodename: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.extnodename = s.extnodename; }
  $clear(): void { this.type = 0; this.extnodename = null; }
  static at(p: ExtensibleNode, i: number): ExtensibleNode { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["extnodename", 8, "ptr", 0]];
}

/**
 * node_size is the size of an extensible node of this type in bytes.
 *
 * nodeCopy is a function which performs a deep copy from oldnode to newnode.
 * It does not need to copy type or extnodename, which are copied by the
 * core system.
 *
 * nodeEqual is a function which performs a deep equality comparison between
 * a and b and returns true or false accordingly.  It does not need to compare
 * type or extnodename, which are compared by the core system.
 *
 * nodeOut is a serialization function for the node type.  It should use the
 * output conventions typical for outfuncs.c.  It does not need to output
 * type or extnodename; the core system handles those.
 *
 * nodeRead is a deserialization function for the node type.  It does not need
 * to read type or extnodename; the core system handles those.  It should fetch
 * the next token using pg_strtok() from the current input stream, and then
 * reconstruct the private fields according to the manner in readfuncs.c.
 *
 * All callbacks are mandatory.
 */
export class ExtensibleNodeMethods extends Struct {
  extnodename: Ptr = null;
  node_size: number = 0;
  nodeCopy: (a0: ExtensibleNode, a1: ExtensibleNode) => void = null;
  nodeEqual: (a0: ExtensibleNode, a1: ExtensibleNode) => boolean = null;
  nodeOut: (a0: StringInfoData, a1: ExtensibleNode) => void = null;
  nodeRead: (a0: ExtensibleNode) => void = null;
  $copy(s: any): void { this.extnodename = s.extnodename; this.node_size = s.node_size; this.nodeCopy = s.nodeCopy; this.nodeEqual = s.nodeEqual; this.nodeOut = s.nodeOut; this.nodeRead = s.nodeRead; }
  $clear(): void { this.extnodename = null; this.node_size = 0; this.nodeCopy = null; this.nodeEqual = null; this.nodeOut = null; this.nodeRead = null; }
  static at(p: ExtensibleNodeMethods, i: number): ExtensibleNodeMethods { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["extnodename", 0, "ptr", 0], ["node_size", 8, "un64", 0], ["nodeCopy", 16, "ptr", 0], ["nodeEqual", 24, "ptr", 0], ["nodeOut", 32, "ptr", 0], ["nodeRead", 40, "ptr", 0]];
}

/**
 * Custom path methods.  Mostly, we just need to know how to convert a
 * CustomPath to a plan.
 */
export class CustomPathMethods extends Struct {
  CustomName: Ptr = null;
  PlanCustomPath: (a0: PlannerInfo, a1: RelOptInfo, a2: CustomPath, a3: List, a4: List, a5: List) => Plan = null;
  ReparameterizeCustomPathByChild: (a0: PlannerInfo, a1: List, a2: RelOptInfo) => List = null;
  $copy(s: any): void { this.CustomName = s.CustomName; this.PlanCustomPath = s.PlanCustomPath; this.ReparameterizeCustomPathByChild = s.ReparameterizeCustomPathByChild; }
  $clear(): void { this.CustomName = null; this.PlanCustomPath = null; this.ReparameterizeCustomPathByChild = null; }
  static at(p: CustomPathMethods, i: number): CustomPathMethods { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["CustomName", 0, "ptr", 0], ["PlanCustomPath", 8, "ptr", 0], ["ReparameterizeCustomPathByChild", 16, "ptr", 0]];
}

/**
 * Custom scan.  Here again, there's not much to do: we need to be able to
 * generate a ScanState corresponding to the scan.
 */
export class CustomScanMethods extends Struct {
  CustomName: Ptr = null;
  CreateCustomScanState: (a0: CustomScan) => Node = null;
  $copy(s: any): void { this.CustomName = s.CustomName; this.CreateCustomScanState = s.CreateCustomScanState; }
  $clear(): void { this.CustomName = null; this.CreateCustomScanState = null; }
  static at(p: CustomScanMethods, i: number): CustomScanMethods { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["CustomName", 0, "ptr", 0], ["CreateCustomScanState", 8, "ptr", 0]];
}

/**
 * Execution-time methods for a CustomScanState.  This is more complex than
 * what we need for a custom path or scan.
 */
export class CustomExecMethods extends Struct {
  CustomName: Ptr = null;
  BeginCustomScan: (a0: CustomScanState, a1: EState, a2: number) => void = null;
  ExecCustomScan: (a0: CustomScanState) => TupleTableSlot = null;
  EndCustomScan: (a0: CustomScanState) => void = null;
  ReScanCustomScan: (a0: CustomScanState) => void = null;
  MarkPosCustomScan: (a0: CustomScanState) => void = null;
  RestrPosCustomScan: (a0: CustomScanState) => void = null;
  EstimateDSMCustomScan: (a0: CustomScanState, a1: ParallelContext) => number = null;
  InitializeDSMCustomScan: (a0: CustomScanState, a1: ParallelContext, a2: any) => void = null;
  ReInitializeDSMCustomScan: (a0: CustomScanState, a1: ParallelContext, a2: any) => void = null;
  InitializeWorkerCustomScan: (a0: CustomScanState, a1: shm_toc, a2: any) => void = null;
  ShutdownCustomScan: (a0: CustomScanState) => void = null;
  ExplainCustomScan: (a0: CustomScanState, a1: List, a2: ExplainState) => void = null;
  $copy(s: any): void { this.CustomName = s.CustomName; this.BeginCustomScan = s.BeginCustomScan; this.ExecCustomScan = s.ExecCustomScan; this.EndCustomScan = s.EndCustomScan; this.ReScanCustomScan = s.ReScanCustomScan; this.MarkPosCustomScan = s.MarkPosCustomScan; this.RestrPosCustomScan = s.RestrPosCustomScan; this.EstimateDSMCustomScan = s.EstimateDSMCustomScan; this.InitializeDSMCustomScan = s.InitializeDSMCustomScan; this.ReInitializeDSMCustomScan = s.ReInitializeDSMCustomScan; this.InitializeWorkerCustomScan = s.InitializeWorkerCustomScan; this.ShutdownCustomScan = s.ShutdownCustomScan; this.ExplainCustomScan = s.ExplainCustomScan; }
  $clear(): void { this.CustomName = null; this.BeginCustomScan = null; this.ExecCustomScan = null; this.EndCustomScan = null; this.ReScanCustomScan = null; this.MarkPosCustomScan = null; this.RestrPosCustomScan = null; this.EstimateDSMCustomScan = null; this.InitializeDSMCustomScan = null; this.ReInitializeDSMCustomScan = null; this.InitializeWorkerCustomScan = null; this.ShutdownCustomScan = null; this.ExplainCustomScan = null; }
  static at(p: CustomExecMethods, i: number): CustomExecMethods { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["CustomName", 0, "ptr", 0], ["BeginCustomScan", 8, "ptr", 0], ["ExecCustomScan", 16, "ptr", 0], ["EndCustomScan", 24, "ptr", 0], ["ReScanCustomScan", 32, "ptr", 0], ["MarkPosCustomScan", 40, "ptr", 0], ["RestrPosCustomScan", 48, "ptr", 0], ["EstimateDSMCustomScan", 56, "ptr", 0], ["InitializeDSMCustomScan", 64, "ptr", 0], ["ReInitializeDSMCustomScan", 72, "ptr", 0], ["InitializeWorkerCustomScan", 80, "ptr", 0], ["ShutdownCustomScan", 88, "ptr", 0], ["ExplainCustomScan", 96, "ptr", 0]];
}
