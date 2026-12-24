import type { PlanState } from './execnodes.ts';
import type { Node } from './nodes.ts';
import type { Oid } from '../postgres_ext.ts';

export const QTW_EXAMINE_SORTGROUP = 128;
export const QTW_IGNORE_CTE_SUBQUERIES = 2;
export const QTW_IGNORE_RANGE_TABLE = 8;
export const QTW_EXAMINE_RTES_BEFORE = 16;
export const QTW_IGNORE_RT_SUBQUERIES = 1;
export const QTW_IGNORE_JOINALIASES = 4;
export const QTW_IGNORE_GROUPEXPRS = 256;
export const QTW_EXAMINE_RTES_AFTER = 32;
export const QTW_DONT_COPY_QUERY = 64;
export type tree_walker_callback = (a0: Node, a1: any) => boolean;
export type check_function_callback = (a0: Oid, a1: any) => boolean;
export type planstate_tree_walker_callback = (a0: PlanState, a1: any) => boolean;
export type tree_mutator_callback = (a0: Node, a1: any) => Node;
