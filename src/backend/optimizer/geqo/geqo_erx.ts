// geqo_erx.c
//  edge recombination crossover [ER]
//
// src/backend/optimizer/geqo/geqo_erx.c
import { geqo_randint } from './geqo_random.ts';
import { Edge } from '../../../include/optimizer/geqo_recombination.ts';
import { Arr, allocObjs } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { abs } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { PlannerInfo } from '../../../include/nodes/pathnodes.ts';
import type { Gene } from '../../../include/optimizer/geqo_gene.ts';

/** For error reports. */
const $c = 'geqo_erx.c';

// contributed by:
// =*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=
// *  Martin Utesch         * Institute of Automatic Control     *
// =               = University of Mining and Technology =
// *  utesch@aut.tu-freiberg.de  * Freiberg, Germany           *
// =*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=*=

// the edge recombination algorithm is adopted from Genitor :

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
 * alloc_edge_table
 *
 *  allocate memory for edge table
 */
export function alloc_edge_table(root: PlannerInfo, num_gene: number): Edge {
  let edge_table: Edge = null;
  // palloc one extra location so that nodes numbered 1..n can be indexed
  // directly; 0 will not be used
  edge_table = allocObjs(Edge, num_gene + 1);
  return edge_table;
}

/**
 * free_edge_table
 *
 *   deallocate memory of edge table
 */
export function free_edge_table(root: PlannerInfo, edge_table: Edge): void {
  pfree(edge_table);
}

/**
 * gimme_edge_table
 *
 *  fills a data structure which represents the set of explicit
 *  edges between points in the (2) input genes
 *
 *  assumes circular tours and bidirectional edges
 *
 *  gimme_edge() will set "shared" edges to negative values
 *
 *  returns average number edges/city in range 2.0 - 4.0
 *  where 2.0=homogeneous; 4.0=diverse
 */
export function gimme_edge_table(root: PlannerInfo, tour1: Arr<Gene>, tour2: Arr<Gene>, num_gene: number, edge_table: Edge): number {
  let i: number = 0;
  let index1: number = 0;
  let index2: number = 0;
  let edge_total: number = 0; // total number of unique edges in two genes
  // at first clear the edge table's old data
  for (i = 1; i <= num_gene; i++) {
    Edge.at(edge_table, i).total_edges = 0;
    Edge.at(edge_table, i).unused_edges = 0;
  }
  // fill edge table with new data
  edge_total = 0;
  for (index1 = 0; index1 < num_gene; index1++) {
    // presume the tour is circular, i.e. 1->2, 2->3, 3->1 this operation
    // maps n back to 1
    index2 = (index1 + 1) % num_gene;
    // edges are bidirectional, i.e. 1->2 is same as 2->1 call gimme_edge
    // twice per edge
    edge_total += gimme_edge(root, tour1[index1], tour1[index2], edge_table);
    gimme_edge(root, tour1[index2], tour1[index1], edge_table);
    edge_total += gimme_edge(root, tour2[index1], tour2[index2], edge_table);
    gimme_edge(root, tour2[index2], tour2[index1], edge_table);
  }
  // return average number of edges per index
  return Math.fround(Math.fround(edge_total * 2) / Math.fround(num_gene));
}

/**
 * gimme_edge
 *
 *   registers edge from city1 to city2 in input edge table
 *
 *   no assumptions about directionality are made;
 *   therefore it is up to the calling routine to
 *   call gimme_edge twice to make a bi-directional edge
 *   between city1 and city2;
 *   uni-directional edges are possible as well (just call gimme_edge
 *   once with the direction from city1 to city2)
 *
 *   returns 1 if edge was not already registered and was just added;
 *       0 if edge was already registered and edge_table is unchanged
 */
export function gimme_edge(root: PlannerInfo, gene1: Gene, gene2: Gene, edge_table: Edge): number {
  let i: number = 0;
  let edges: number = 0;
  const city1: number = gene1;
  const city2: number = gene2;
  // check whether edge city1->city2 already exists
  edges = Edge.at(edge_table, city1).total_edges;
  for (i = 0; i < edges; i++) {
    if (abs(Edge.at(edge_table, city1).edge_list[i]) === city2) {
      // mark shared edges as negative
      Edge.at(edge_table, city1).edge_list[i] = 0 - city2;
      return 0;
    }
  }
  // add city1->city2;
  Edge.at(edge_table, city1).edge_list[edges] = city2;
  // increment the number of edges from city1
  Edge.at(edge_table, city1).total_edges++;
  Edge.at(edge_table, city1).unused_edges++;
  return 1;
}

/**
 * gimme_tour
 *
 *   creates a new tour using edges from the edge table.
 *   priority is given to "shared" edges (i.e. edges which
 *   all parent genes possess and are marked as negative
 *   in the edge table.)
 */
export function gimme_tour(root: PlannerInfo, edge_table: Edge, new_gene: Arr<Gene>, num_gene: number): number {
  let i: number = 0;
  let edge_failures: number = 0;
  // choose int between 1 and num_gene
  new_gene[0] = geqo_randint(root, num_gene, 1);
  for (i = 1; i < num_gene; i++) {
    // as each point is entered into the tour, remove it from the edge
    // table
    remove_gene(root, new_gene[i - 1], Edge.at(edge_table, new_gene[i - 1]).$clone(), edge_table);
    // find destination for the newly entered point
    if (Edge.at(edge_table, new_gene[i - 1]).unused_edges > 0) {
      new_gene[i] = gimme_gene(root, Edge.at(edge_table, new_gene[i - 1]).$clone(), edge_table);
    } else {
      // cope with fault
      edge_failures++;
      new_gene[i] = edge_failure(root, new_gene, i - 1, edge_table, num_gene);
    }
    // mark this node as incorporated
    Edge.at(edge_table, new_gene[i - 1]).unused_edges = -1;
  }
  // for (i=1; i<num_gene; i++)
  return edge_failures;
}

/**
 * remove_gene
 *
 *  removes input gene from edge_table.
 *  input edge is used
 *  to identify deletion locations within edge table.
 */
export function remove_gene(root: PlannerInfo, gene: Gene, edge: Edge, edge_table: Edge): void {
  let i: number = 0;
  let j: number = 0;
  let possess_edge: number = 0;
  let genes_remaining: number = 0;
  // do for every gene known to have an edge to input gene (i.e. in
  // edge_list for input edge)
  for (i = 0; i < edge.unused_edges; i++) {
    possess_edge = abs(edge.edge_list[i]);
    genes_remaining = Edge.at(edge_table, possess_edge).unused_edges;
    // find the input gene in all edge_lists and delete it
    for (j = 0; j < genes_remaining; j++) {
      if (abs(Edge.at(edge_table, possess_edge).edge_list[j]) === gene) {
        Edge.at(edge_table, possess_edge).unused_edges--;
        Edge.at(edge_table, possess_edge).edge_list[j] = Edge.at(edge_table, possess_edge).edge_list[genes_remaining - 1];
        break;
      }
    }
  }
}

/**
 * gimme_gene
 *
 *   priority is given to "shared" edges
 *   (i.e. edges which both genes possess)
 */
export function gimme_gene(root: PlannerInfo, edge: Edge, edge_table: Edge): Gene {
  let i: number = 0;
  let friend: Gene = 0;
  let minimum_edges: number = 0;
  let minimum_count: number = -1;
  let rand_decision: number = 0;
  // no point has edges to more than 4 other points thus, this contrived
  // minimum will be replaced
  minimum_edges = 5;
  // consider candidate destination points in edge list
  for (i = 0; i < edge.unused_edges; i++) {
    friend = edge.edge_list[i];
    // give priority to shared edges that are negative; so return 'em
    // negative values are caught here so we need not worry about
    // converting to absolute values
    if (friend < 0) {
      return abs(friend);
    }
    // give priority to candidates with fewest remaining unused edges;
    // find out what the minimum number of unused edges is
    // (minimum_edges); if there is more than one candidate with the
    // minimum number of unused edges keep count of this number
    // (minimum_count);
    // The test for minimum_count can probably be removed at some point
    // but comments should probably indicate exactly why it is guaranteed
    // that the test will always succeed the first time around.  If it can
    // fail then the code is in error
    if (Edge.at(edge_table, friend).unused_edges < minimum_edges) {
      minimum_edges = Edge.at(edge_table, friend).unused_edges;
      minimum_count = 1;
    } else if (minimum_count === -1) {
      throw elog(21, $c, 345, 'gimme_gene')("minimum_count not set");
    } else if (Edge.at(edge_table, friend).unused_edges === minimum_edges) {
      minimum_count++;
    }
  }
  // for (i=0; i<edge.unused_edges; i++)
  // random decision of the possible candidates to use
  rand_decision = geqo_randint(root, minimum_count - 1, 0);
  for (i = 0; i < edge.unused_edges; i++) {
    friend = edge.edge_list[i];
    // return the chosen candidate point
    if (Edge.at(edge_table, friend).unused_edges === minimum_edges) {
      minimum_count--;
      if (minimum_count === rand_decision) {
        return friend;
      }
    }
  }
  // ... should never be reached
  throw elog(21, $c, 370, 'gimme_gene')("neither shared nor minimum number nor random edge found");
  return 0; // to keep the compiler quiet
}

/**
 * edge_failure
 *
 *   routine for handling edge failure
 */
export function edge_failure(root: PlannerInfo, gene: Arr<Gene>, index: number, edge_table: Edge, num_gene: number): Gene {
  let i: number = 0;
  const fail_gene: Gene = gene[index];
  let remaining_edges: number = 0;
  let four_count: number = 0;
  let rand_decision: number = 0;
  // how many edges remain? how many gene with four total (initial) edges
  // remain?
  for (i = 1; i <= num_gene; i++) {
    if (Edge.at(edge_table, i).unused_edges !== -1 && i !== fail_gene) {
      remaining_edges++;
      if (Edge.at(edge_table, i).total_edges === 4) {
        four_count++;
      }
    }
  }
  // random decision of the gene with remaining edges and whose total_edges
  // == 4
  if (four_count !== 0) {
    rand_decision = geqo_randint(root, four_count - 1, 0);
    for (i = 1; i <= num_gene; i++) {
      if (i !== fail_gene && Edge.at(edge_table, i).unused_edges !== -1 && Edge.at(edge_table, i).total_edges === 4) {
        four_count--;
        if (rand_decision === four_count) {
          return i;
        }
      }
    }
    elog(15, $c, 431, 'edge_failure')?.("no edge found via random decision and total_edges == 4");
  } else if (remaining_edges !== 0) {
    // random decision of the gene with remaining edges
    rand_decision = geqo_randint(root, remaining_edges - 1, 0);
    for (i = 1; i <= num_gene; i++) {
      if (i !== fail_gene && Edge.at(edge_table, i).unused_edges !== -1) {
        remaining_edges--;
        if (rand_decision === remaining_edges) {
          return i;
        }
      }
    }
    elog(15, $c, 452, 'edge_failure')?.("no edge found via random decision with remaining edges");
  } else {
    // edge table seems to be empty; this happens sometimes on the last point
    // due to the fact that the first point is removed from the table even
    // though only one of its edges has been determined
    // occurs only at the last point in the tour;
    // simply look for the point which is not yet
    // used
    for (i = 1; i <= num_gene; i++) {
      if (Edge.at(edge_table, i).unused_edges >= 0) {
        return i;
      }
    }
    elog(15, $c, 470, 'edge_failure')?.("no edge found via looking for the last unused point");
  }
  // ... should never be reached
  throw elog(21, $c, 475, 'edge_failure')("no edge found");
  return 0; // to keep the compiler quiet
}
