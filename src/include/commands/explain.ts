import { Ptr } from '../../runtime/c.ts';
import type { QueryEnvironment } from '../../backend/utils/misc/queryenvironment.ts';
import type { ExplainState } from './explain_state.ts';
import type { PlanState } from '../nodes/execnodes.ts';
import type { ParamListInfoData } from '../nodes/params.ts';
import type { Query } from '../nodes/parsenodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { PlannedStmt } from '../nodes/plannodes.ts';
import type { IntoClause } from '../nodes/primnodes.ts';
import type { Oid } from '../postgres_ext.ts';

export type ExplainOneQuery_hook_type = (a0: Query, a1: number, a2: IntoClause, a3: ExplainState, a4: Ptr, a5: ParamListInfoData, a6: QueryEnvironment) => void;
export type explain_get_index_name_hook_type = (a0: Oid) => Ptr;
export type explain_per_plan_hook_type = (a0: PlannedStmt, a1: IntoClause, a2: ExplainState, a3: Ptr, a4: ParamListInfoData, a5: QueryEnvironment) => void;
export type explain_per_node_hook_type = (a0: PlanState, a1: List, a2: Ptr, a3: Ptr, a4: ExplainState) => void;
