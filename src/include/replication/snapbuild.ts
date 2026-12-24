

/**
 * Please keep get_snapbuild_state_desc() (located in the pg_logicalinspect
 * module) updated if a change needs to be made to SnapBuildState.
 */

export const SNAPBUILD_START: number = -1;
export const SNAPBUILD_BUILDING_SNAPSHOT: number = 0;
export const SNAPBUILD_FULL_SNAPSHOT: number = 1;
export const SNAPBUILD_CONSISTENT: number = 2;
export type SnapBuildState = number;
