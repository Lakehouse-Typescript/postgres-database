import { Geqo_planner_extension_id } from '../../backend/optimizer/geqo/geqo_main.ts';
import { GetPlannerInfoExtensionState } from './extendplan.inline.ts';
import type { PlannerInfo } from '../nodes/pathnodes.ts';
import type { GeqoPrivateData } from './geqo.ts';

export function GetGeqoPrivateData(root: PlannerInfo): GeqoPrivateData {
  return GetPlannerInfoExtensionState(root, Geqo_planner_extension_id);
}
