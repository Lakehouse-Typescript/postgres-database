// geqo_selection.c
//   linear selection scheme for the genetic query optimizer
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/optimizer/geqo/geqo_selection.c
import { geqo_copy } from './geqo_copy.ts';
import { geqo_rand } from './geqo_random.ts';
import { Chromosome } from '../../../include/optimizer/geqo_gene.ts';
import { sqrt } from '../../../runtime/libc.ts';
import type { PlannerInfo } from '../../../include/nodes/pathnodes.ts';
import type { Pool } from '../../../include/optimizer/geqo_gene.ts';

// contributed by:
// =*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=
// *  Martin Utesch         * Institute of Automatic Control     *
// =               = University of Mining and Technology =
// *  utesch@aut.tu-freiberg.de  * Freiberg, Germany           *
// =*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=

// this is adopted from D. Whitley's Genitor algorithm

// /

// Copyright (c) 1990

// Darrell L. Whitley

// Computer Science Department

// Colorado State University

// Permission is hereby granted to copy all or any part of

// this program for free distribution.   The author's name

// and this copyright notice must be included in any copy.

// /

/**
 * geqo_selection
 *  according to bias described by input parameters,
 *  first and second genes are selected from the pool
 */
export function geqo_selection(root: PlannerInfo, momma: Chromosome, daddy: Chromosome, pool: Pool, bias: number): void {
  let first: number = 0;
  let second: number = 0;
  first = linear_rand(root, pool.size, bias);
  second = linear_rand(root, pool.size, bias);
  // Ensure we have selected different genes, except if pool size is only
  // one, when we can't.
  if (pool.size > 1) {
    while (first === second) {
      second = linear_rand(root, pool.size, bias);
    }
  }
  geqo_copy(root, momma, Chromosome.at(pool.data, first), pool.string_length);
  geqo_copy(root, daddy, Chromosome.at(pool.data, second), pool.string_length);
}

/**
 * linear_rand
 *   generates random integer between 0 and input max number
 *   using input linear bias
 *
 *   bias is y-intercept of linear distribution
 *
 *   probability distribution function is: f(x) = bias - 2(bias - 1)x
 *      bias = (prob of first rule) / (prob of middle rule)
 */
export function linear_rand(root: PlannerInfo, pool_size: number, bias: number): number {
  let index: number = 0; // index between 0 and pool_size
  const max: number = pool_size;
  // geqo_rand() is not supposed to return 1.0, but if it does then we will
  // get exactly max from this equation, whereas we need 0 <= index < max.
  // Also it seems possible that roundoff error might deliver values
  // slightly outside the range; in particular avoid passing a value
  // slightly less than 0 to sqrt().  If we get a bad value just try again.
  do {
    let sqrtval: number = 0;
    sqrtval = bias * bias - 4 * (bias - 1) * geqo_rand(root);
    if (sqrtval > 0) {
      sqrtval = sqrt(sqrtval);
    }
    index = max * (bias - sqrtval) / 2 / (bias - 1);
  } while (index < 0 || index >= max);
  return Math.trunc(index);
}
