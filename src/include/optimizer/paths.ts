import type { Index } from '../c.ts';
import type { JoinType } from '../nodes/nodes.ts';
import type { RangeTblEntry } from '../nodes/parsenodes.ts';
import type { EquivalenceClass, EquivalenceMember, JoinPathExtraData, PlannerInfo, RelOptInfo } from '../nodes/pathnodes.ts';
import type { List } from '../nodes/pg_list.ts';

/**
 * pathkeys.c
 *   utilities for matching and building path keys
 */

export const PATHKEYS_EQUAL: number = 0;
export const PATHKEYS_BETTER1: number = 1;
export const PATHKEYS_BETTER2: number = 2;
export const PATHKEYS_DIFFERENT: number = 3;
export type set_rel_pathlist_hook_type = (a0: PlannerInfo, a1: RelOptInfo, a2: Index, a3: RangeTblEntry) => void;
export type join_search_hook_type = (a0: PlannerInfo, a1: number, a2: List) => RelOptInfo;
export type PathKeysComparison = number;
export type ec_matches_callback_type = (a0: PlannerInfo, a1: RelOptInfo, a2: EquivalenceClass, a3: EquivalenceMember, a4: any) => boolean;
export type set_join_pathlist_hook_type = (a0: PlannerInfo, a1: RelOptInfo, a2: RelOptInfo, a3: RelOptInfo, a4: JoinType, a5: JoinPathExtraData) => void;
export type join_path_setup_hook_type = (a0: PlannerInfo, a1: RelOptInfo, a2: RelOptInfo, a3: RelOptInfo, a4: JoinType, a5: JoinPathExtraData) => void;
