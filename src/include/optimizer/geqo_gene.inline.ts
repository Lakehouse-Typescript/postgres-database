import { DBL_MAX, INT_MAX } from '../system.ts';
import type { Fitness } from './geqo_gene.ts';

/** Is this a valid tour? */
export function fitness_is_valid(fitness: Fitness): boolean {
  return fitness.disabled_nodes < INT_MAX || fitness.cost < DBL_MAX;
}

/** Which fitness is better? */
export function fitness_compare(fitness1: Fitness, fitness2: Fitness): number {
  if (fitness1.disabled_nodes !== fitness2.disabled_nodes) {
    return fitness1.disabled_nodes < fitness2.disabled_nodes ? -1 : 1;
  }
  if (fitness1.cost !== fitness2.cost) {
    return fitness1.cost < fitness2.cost ? -1 : 1;
  }
  return 0;
}
