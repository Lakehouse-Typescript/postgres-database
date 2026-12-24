// geqo_recombination.c
//  misc recombination procedures
//
// src/backend/optimizer/geqo/geqo_recombination.c
import { geqo_randint } from './geqo_random.ts';
import { Arr } from '../../../runtime/c.ts';
import type { PlannerInfo } from '../../../include/nodes/pathnodes.ts';
import type { Gene } from '../../../include/optimizer/geqo_gene.ts';

// contributed by:
// =*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=
// *  Martin Utesch         * Institute of Automatic Control     *
// =               = University of Mining and Technology =
// *  utesch@aut.tu-freiberg.de  * Freiberg, Germany           *
// =*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=

// -- parts of this are adapted from D. Whitley's Genitor algorithm --

/**
 * init_tour
 *
 *  Randomly generates a legal "traveling salesman" tour
 *  (i.e. where each point is visited only once.)
 */
export function init_tour(root: PlannerInfo, tour: Arr<Gene>, num_gene: number): void {
  let i: number = 0;
  let j: number = 0;
  // We must fill the tour[] array with a random permutation of the numbers
  // 1 .. num_gene.  We can do that in one pass using the "inside-out"
  // variant of the Fisher-Yates shuffle algorithm.  Notionally, we append
  // each new value to the array and then swap it with a randomly-chosen
  // array element (possibly including itself, else we fail to generate
  // permutations with the last city last).  The swap step can be optimized
  // by combining it with the insertion.
  if (num_gene > 0) {
    tour[0] = 1;
  }
  for (i = 1; i < num_gene; i++) {
    j = geqo_randint(root, i, 0);
    // i != j check avoids fetching uninitialized array element
    if (i !== j) {
      tour[i] = tour[j];
    }
    tour[j] = i + 1;
  }
}
