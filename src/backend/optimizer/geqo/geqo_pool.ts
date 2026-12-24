// geqo_pool.c
//   Genetic Algorithm (GA) pool stuff
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/optimizer/geqo/geqo_pool.c
import { geqo_copy } from './geqo_copy.ts';
import { geqo_eval } from './geqo_eval.ts';
import { init_tour } from './geqo_recombination.ts';
import { Chromosome, Pool } from '../../../include/optimizer/geqo_gene.ts';
import { fitness_compare, fitness_is_valid } from '../../../include/optimizer/geqo_gene.inline.ts';
import { allocObjs, numbers, typed } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import type { PlannerInfo } from '../../../include/nodes/pathnodes.ts';

/** For error reports. */
const $c = 'geqo_pool.c';

// contributed by:
// =*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=
// *  Martin Utesch         * Institute of Automatic Control     *
// =               = University of Mining and Technology =
// *  utesch@aut.tu-freiberg.de  * Freiberg, Germany           *
// =*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=

// -- parts of this are adapted from D. Whitley's Genitor algorithm --

/**
 * alloc_pool
 *   allocates memory for GA pool
 */
export function alloc_pool(root: PlannerInfo, pool_size: number, string_length: number): Pool {
  let new_pool: Pool = null;
  let chromo: Chromosome = null;
  let i: number = 0;
  // pool
  new_pool = new Pool();
  new_pool.size = pool_size;
  new_pool.string_length = string_length;
  // all chromosome
  new_pool.data = allocObjs(Chromosome, pool_size);
  // all gene
  chromo = new_pool.data; // vector of all chromos
  for (i = 0; i < pool_size; i++) {
    Chromosome.at(chromo, i).string = numbers(Int32Array, string_length + 1);
  }
  return new_pool;
}

/**
 * free_pool
 *   deallocates memory for GA pool
 */
export function free_pool(root: PlannerInfo, pool: Pool): void {
  let chromo: Chromosome = null;
  let i: number = 0;
  // all gene
  chromo = pool.data; // vector of all chromos
  for (i = 0; i < pool.size; i++) {
    pfree(Chromosome.at(chromo, i).string);
  }
  // all chromosome
  pfree(pool.data);
  // pool
  pfree(pool);
}

/**
 * random_init_pool
 *   initialize genetic pool
 */
export function random_init_pool(root: PlannerInfo, pool: Pool): void {
  const chromo: Chromosome = pool.data;
  let i: number = 0;
  let bad: number = 0;
  // We immediately discard any invalid individuals (those for which
  // geqo_eval returns an invalid fitness), thereby not wasting pool space
  // on them.
  //
  // If we fail to make any valid individuals after 10000 tries, give up;
  // this probably means something is broken, and we shouldn't just let
  // ourselves get stuck in an infinite loop.
  i = 0;
  while (i < pool.size) {
    init_tour(root, Chromosome.at(chromo, i).string, pool.string_length);
    Chromosome.at(pool.data, i).worth.$set(geqo_eval(root, Chromosome.at(chromo, i).string, pool.string_length));
    if (fitness_is_valid(Chromosome.at(pool.data, i).worth.$clone())) {
      i++;
    } else {
      bad++;
      if (i === 0 && bad >= 10000) {
        throw elog(21, $c, 115, 'random_init_pool')("geqo failed to make a valid plan");
      }
    }
  }
}

/**
 * sort_pool
 *  sorts input pool according to worth, from smallest to largest
 *
 *  maybe you have to change compare() for different ordering ...
 */
export function sort_pool(root: PlannerInfo, pool: Pool): void {
  pg_qsort(pool.data, pool.size, Chromosome.$size, compare);
}

/**
 * compare
 *  qsort comparison function for sort_pool
 */
export function compare(arg1: any, arg2: any): number {
  const chromo1: Chromosome = arg1;
  const chromo2: Chromosome = arg2;
  return fitness_compare(chromo1.worth.$clone(), chromo2.worth.$clone());
}

/**
 * alloc_chromo
 *   allocates a chromosome and string space
 */
export function alloc_chromo(root: PlannerInfo, string_length: number): Chromosome {
  let chromo: Chromosome = null;
  chromo = new Chromosome();
  chromo.string = numbers(Int32Array, string_length + 1);
  return chromo;
}

/**
 * free_chromo
 *   deallocates a chromosome and string space
 */
export function free_chromo(root: PlannerInfo, chromo: Chromosome): void {
  pfree(typed(chromo.string, "i32"));
  pfree(chromo);
}

/**
 * spread_chromo
 *  inserts a new chromosome into the pool, displacing worst gene in pool
 *  assumes best->worst = smallest->largest
 */
export function spread_chromo(root: PlannerInfo, chromo: Chromosome, pool: Pool): void {
  let top: number = 0;
  let mid: number = 0;
  let bot: number = 0;
  let i: number = 0;
  let index: number = 0;
  // new chromo is so bad we can't use it
  if (fitness_compare(chromo.worth.$clone(), Chromosome.at(pool.data, pool.size - 1).worth.$clone()) > 0) {
    return;
  }
  // do a binary search to find the index of the new chromo
  top = 0;
  mid = Math.trunc(pool.size / 2);
  bot = pool.size - 1;
  index = -1;
  while (index === -1) {
    // these 4 cases find a new location
    if (fitness_compare(chromo.worth.$clone(), Chromosome.at(pool.data, top).worth.$clone()) <= 0) {
      index = top;
    } else if (fitness_compare(chromo.worth.$clone(), Chromosome.at(pool.data, mid).worth.$clone()) === 0) {
      index = mid;
    } else if (fitness_compare(chromo.worth.$clone(), Chromosome.at(pool.data, bot).worth.$clone()) === 0) {
      index = bot;
    } else if (bot - top <= 1) {
      index = bot;
    // these 2 cases move the search indices since a new location has not
    // yet been found.
    } else if (fitness_compare(chromo.worth.$clone(), Chromosome.at(pool.data, mid).worth.$clone()) < 0) {
      bot = mid;
      mid = top + Math.trunc((bot - top) / 2);
    } else {
      // chromo is worse than pool->data[mid]
      top = mid;
      mid = top + Math.trunc((bot - top) / 2);
    }
  }
  // ... while
  // now we have index for chromo
  // move every gene from index on down one position to make room for chromo
  // copy new gene into pool storage; always replace worst gene in pool
  geqo_copy(root, Chromosome.at(pool.data, pool.size - 1), chromo, pool.string_length);
  const swap_chromo = new Chromosome();
  swap_chromo.string = Chromosome.at(pool.data, pool.size - 1).string;
  swap_chromo.worth.$set(Chromosome.at(pool.data, pool.size - 1).worth);
  const tmp_chromo = new Chromosome();
  for (i = index; i < pool.size; i++) {
    tmp_chromo.string = Chromosome.at(pool.data, i).string;
    tmp_chromo.worth.$set(Chromosome.at(pool.data, i).worth);
    Chromosome.at(pool.data, i).string = swap_chromo.string;
    Chromosome.at(pool.data, i).worth.$set(swap_chromo.worth);
    swap_chromo.string = tmp_chromo.string;
    swap_chromo.worth.$set(tmp_chromo.worth);
  }
}
