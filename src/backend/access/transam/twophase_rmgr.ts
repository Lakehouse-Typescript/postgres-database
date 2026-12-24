// twophase_rmgr.c
//   Two-phase-commit resource managers tables
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/transam/twophase_rmgr.c
import { multixact_twophase_postabort, multixact_twophase_postcommit, multixact_twophase_recover } from './multixact.ts';
import { lock_twophase_postabort, lock_twophase_postcommit, lock_twophase_recover, lock_twophase_standby_recover } from '../../storage/lmgr/lock.ts';
import { predicatelock_twophase_recover } from '../../storage/lmgr/predicate.ts';
import { pgstat_twophase_postabort, pgstat_twophase_postcommit } from '../../utils/activity/pgstat_relation.ts';
import { Arr } from '../../../runtime/c.ts';
import type { TwoPhaseCallback } from '../../../include/access/twophase_rmgr.ts';

export const twophase_recover_callbacks: Arr<TwoPhaseCallback> = [null, lock_twophase_recover, null, multixact_twophase_recover, predicatelock_twophase_recover];

// END ID
// Lock
// pgstat
// MultiXact
// PredicateLock
export const twophase_postcommit_callbacks: Arr<TwoPhaseCallback> = [null, lock_twophase_postcommit, pgstat_twophase_postcommit, multixact_twophase_postcommit, null];

// END ID
// Lock
// pgstat
// MultiXact
// PredicateLock
export const twophase_postabort_callbacks: Arr<TwoPhaseCallback> = [null, lock_twophase_postabort, pgstat_twophase_postabort, multixact_twophase_postabort, null];

// END ID
// Lock
// pgstat
// MultiXact
// PredicateLock
export const twophase_standby_recover_callbacks: Arr<TwoPhaseCallback> = [null, lock_twophase_standby_recover, null, null, null];
