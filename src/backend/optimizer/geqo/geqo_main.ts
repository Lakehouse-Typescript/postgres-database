// geqo_main.c
//   solution to the query optimization problem
//   by means of a Genetic Algorithm (GA)
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/optimizer/geqo/geqo_main.c
import { alloc_edge_table, free_edge_table, gimme_edge_table, gimme_tour } from './geqo_erx.ts';
import { geqo_eval, gimme_tree } from './geqo_eval.ts';
import { alloc_chromo, alloc_pool, free_chromo, free_pool, random_init_pool, sort_pool, spread_chromo } from './geqo_pool.ts';
import { geqo_set_seed } from './geqo_random.ts';
import { geqo_selection } from './geqo_selection.ts';
import { GetPlannerExtensionId, SetPlannerInfoExtensionState } from '../util/extendplan.ts';
import { GeqoPrivateData } from '../../../include/optimizer/geqo.ts';
import { $, Arr } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { ceil, pow } from '../../../runtime/libc.ts';
import type { PlannerInfo, RelOptInfo } from '../../../include/nodes/pathnodes.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { Chromosome, Gene, Pool } from '../../../include/optimizer/geqo_gene.ts';
import type { Edge } from '../../../include/optimizer/geqo_recombination.ts';

/** For error reports. */
const $c = 'geqo_main.c';

// contributed by:
// =*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=
// *  Martin Utesch         * Institute of Automatic Control     *
// =               = University of Mining and Technology =
// *  utesch@aut.tu-freiberg.de  * Freiberg, Germany           *
// =*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=
// -- parts of this are adapted from D. Whitley's Genitor algorithm --
// Configuration options
export let Geqo_effort: number = 0;
export function set_Geqo_effort(v: number): number { return (Geqo_effort = v); }

export let Geqo_pool_size: number = 0;
export function set_Geqo_pool_size(v: number): number { return (Geqo_pool_size = v); }

export let Geqo_generations: number = 0;
export function set_Geqo_generations(v: number): number { return (Geqo_generations = v); }

export let Geqo_selection_bias: number = 0;
export function set_Geqo_selection_bias(v: number): number { return (Geqo_selection_bias = v); }

export let Geqo_seed: number = 0;
export function set_Geqo_seed(v: number): number { return (Geqo_seed = v); }

// GEQO is treated as an in-core planner extension
export let Geqo_planner_extension_id: number = -1;
export function set_Geqo_planner_extension_id(v: number): number { return (Geqo_planner_extension_id = v); }

// complain if no recombination mechanism is #define'd

/**
 * geqo
 *   solution of the query optimization problem
 *   similar to a constrained Traveling Salesman Problem (TSP)
 */
export function geqo(root: PlannerInfo, number_of_rels: number, initial_rels: List): RelOptInfo {
  let generation: number = 0;
  let momma: Chromosome = null;
  let daddy: Chromosome = null;
  let kid: Chromosome = null;
  let pool: Pool = null;
  let pool_size: number = 0;
  let number_generations: number = 0;
  let best_tour: Arr<Gene> = null;
  let best_rel: RelOptInfo = null;
  let edge_table: Edge = null; // list of edges
  let edge_failures: number = 0;
  if (Geqo_planner_extension_id < 0) {
    Geqo_planner_extension_id = GetPlannerExtensionId($("geqo"));
  }
  const private_ = new GeqoPrivateData();
  // set up private information
  SetPlannerInfoExtensionState(root, Geqo_planner_extension_id, private_);
  private_.initial_rels = initial_rels;
  // inform core planner that we may replan
  root.assumeReplanning = true;
  // initialize private number generator
  geqo_set_seed(root, Geqo_seed);
  // set GA parameters
  pool_size = gimme_pool_size(number_of_rels);
  number_generations = gimme_number_generations(pool_size);
  // allocate genetic pool memory
  pool = alloc_pool(root, pool_size, number_of_rels);
  // random initialization of the pool
  random_init_pool(root, pool);
  // sort the pool according to cheapest path as fitness
  sort_pool(root, pool);
  // we have to do it only one time, since all
  // kids replace the worst individuals in
  // future (-> geqo_pool.c:spread_chromo )
  // allocate chromosome momma and daddy memory
  momma = alloc_chromo(root, pool.string_length);
  daddy = alloc_chromo(root, pool.string_length);
  // allocate edge table memory
  edge_table = alloc_edge_table(root, pool.string_length);
  // my pain main part:
  // iterative optimization
  for (generation = 0; generation < number_generations; generation++) {
    // SELECTION: using linear bias function
    geqo_selection(root, momma, daddy, pool, Geqo_selection_bias);
    // EDGE RECOMBINATION CROSSOVER
    gimme_edge_table(root, momma.string, daddy.string, pool.string_length, edge_table);
    kid = momma;
    // are there any edge failures ?
    edge_failures += gimme_tour(root, edge_table, kid.string, pool.string_length);
    // EVALUATE FITNESS
    kid.worth.$set(geqo_eval(root, kid.string, pool.string_length));
    // push the kid into the wilderness of life according to its worth
    spread_chromo(root, kid, pool);
  }
  // suppress variable-set-but-not-used warnings from some compilers
  // got the cheapest query tree processed by geqo; first element of the
  // population indicates the best query tree
  best_tour = pool.data.string;
  best_rel = gimme_tree(root, best_tour, pool.string_length);
  if (best_rel === null) {
    throw elog(21, $c, 287, 'geqo')("geqo failed to make a valid plan");
  }
  // DBG: show the query plan
  // ... free memory stuff
  free_chromo(root, momma);
  free_chromo(root, daddy);
  free_edge_table(root, edge_table);
  free_pool(root, pool);
  // ... clear root pointer to our private storage
  SetPlannerInfoExtensionState(root, Geqo_planner_extension_id, null);
  return best_rel;
}

/**
 * Return either configured pool size or a good default
 *
 * The default is based on query size (no. of relations) = 2^(QS+1),
 * but constrained to a range based on the effort value.
 */
export function gimme_pool_size(nr_rel: number): number {
  let size: number = 0;
  let minsize: number = 0;
  let maxsize: number = 0;
  // Legal pool size *must* be at least 2, so ignore attempt to select 1
  if (Geqo_pool_size >= 2) {
    return Geqo_pool_size;
  }
  size = pow(2, nr_rel + 1);
  maxsize = 50 * Geqo_effort; // 50 to 500 individuals
  if (size > maxsize) {
    return maxsize;
  }
  minsize = 10 * Geqo_effort; // 10 to 100 individuals
  if (size < minsize) {
    return minsize;
  }
  return Math.trunc(ceil(size));
}

/**
 * Return either configured number of generations or a good default
 *
 * The default is the same as the pool size, which allows us to be
 * sure that less-fit individuals get pushed out of the breeding
 * population before the run finishes.
 */
export function gimme_number_generations(pool_size: number): number {
  if (Geqo_generations > 0) {
    return Geqo_generations;
  }
  return pool_size;
}
