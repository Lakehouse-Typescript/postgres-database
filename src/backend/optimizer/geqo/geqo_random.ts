// geqo_random.c
//    random number generator
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/optimizer/geqo/geqo_random.c
import { pg_prng_double, pg_prng_fseed, pg_prng_uint64_range } from '../../../common/pg_prng.ts';
import { GetGeqoPrivateData } from '../../../include/optimizer/geqo.inline.ts';
import type { PlannerInfo } from '../../../include/nodes/pathnodes.ts';
import type { GeqoPrivateData } from '../../../include/optimizer/geqo.ts';

export function geqo_set_seed(root: PlannerInfo, seed: number): void {
  const private_: GeqoPrivateData = GetGeqoPrivateData(root);
  pg_prng_fseed(private_.random_state, seed);
}

export function geqo_rand(root: PlannerInfo): number {
  const private_: GeqoPrivateData = GetGeqoPrivateData(root);
  return pg_prng_double(private_.random_state);
}

export function geqo_randint(root: PlannerInfo, upper: number, lower: number): number {
  const private_: GeqoPrivateData = GetGeqoPrivateData(root);
  // In current usage, "lower" is never negative so we can just use
  // pg_prng_uint64_range directly.
  return Number(BigInt.asIntN(32, pg_prng_uint64_range(private_.random_state, BigInt.asUintN(64, BigInt(lower)), BigInt.asUintN(64, BigInt(upper)))));
}
