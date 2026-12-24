import { Arr, Ptr } from '../../runtime/c.ts';
import type { ExplainState } from '../commands/explain_state.ts';
import type { ParamListInfoData } from '../nodes/params.ts';
import type { Query } from '../nodes/parsenodes.ts';
import type { PlannerGlobal, PlannerInfo, RelOptInfo, UpperRelationKind } from '../nodes/pathnodes.ts';
import type { PlannedStmt } from '../nodes/plannodes.ts';

export type planner_hook_type = (a0: Query, a1: Ptr, a2: number, a3: ParamListInfoData, a4: ExplainState) => PlannedStmt;
export type planner_setup_hook_type = (a0: PlannerGlobal, a1: Query, a2: Ptr, a3: number, a4: Arr<number>, a5: ExplainState) => void;
export type planner_shutdown_hook_type = (a0: PlannerGlobal, a1: Query, a2: Ptr, a3: PlannedStmt) => void;
export type create_upper_paths_hook_type = (a0: PlannerInfo, a1: UpperRelationKind, a2: RelOptInfo, a3: RelOptInfo, a4: any) => void;
