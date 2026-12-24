// geqo_copy.c
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/optimizer/geqo/geqo_copy.c
import type { PlannerInfo } from '../../../include/nodes/pathnodes.ts';
import type { Chromosome } from '../../../include/optimizer/geqo_gene.ts';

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
 * geqo_copy
 *
 *  copies one gene to another
 */
export function geqo_copy(root: PlannerInfo, chromo1: Chromosome, chromo2: Chromosome, string_length: number): void {
  let i: number = 0;
  for (i = 0; i < string_length; i++) {
    chromo1.string[i] = chromo2.string[i];
  }
  chromo1.worth.$set(chromo2.worth);
}
