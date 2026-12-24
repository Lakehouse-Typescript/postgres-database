import type { PlannerInfo } from '../nodes/pathnodes.ts';

/** Get extension-specific state from a PlannerInfo. */
export function GetPlannerInfoExtensionState(root: PlannerInfo, extension_id: number): any {
  if (extension_id >= root.extension_state_allocated) {
    return null;
  }
  return root.extension_state[extension_id];
}
