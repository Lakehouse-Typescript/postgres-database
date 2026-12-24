// indexfsm.c
//   POSTGRES free space map for quickly finding free pages in relations
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/storage/freespace/indexfsm.c
//
//
// NOTES:
//
// This is similar to the FSM used for heap, in freespace.c, but instead
// of tracking the amount of free space on pages, we only track whether
// pages are completely free or in-use. We use the same FSM implementation
// as for heaps, using 0 to denote used pages, and (BLCKSZ - 1) for unused.
import { FreeSpaceMapVacuum, GetPageWithFreeSpace, RecordPageWithFreeSpace } from './freespace.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

// Exported routines

/**
 * GetFreeIndexPage - return a free page from the FSM
 *
 * As a side effect, the page is marked as used in the FSM.
 */
export function GetFreeIndexPage(rel: RelationData): BlockNumber {
  const blkno: BlockNumber = GetPageWithFreeSpace(rel, Math.trunc(BLCKSZ / 2));
  if (blkno !== InvalidBlockNumber) {
    RecordUsedIndexPage(rel, blkno);
  }
  return blkno;
}

/** RecordFreeIndexPage - mark a page as free in the FSM */
export function RecordFreeIndexPage(rel: RelationData, freeBlock: BlockNumber): void {
  RecordPageWithFreeSpace(rel, freeBlock, BLCKSZ - 1);
}

/** RecordUsedIndexPage - mark a page as used in the FSM */
export function RecordUsedIndexPage(rel: RelationData, usedBlock: BlockNumber): void {
  RecordPageWithFreeSpace(rel, usedBlock, 0);
}

/** IndexFreeSpaceMapVacuum - scan and fix any inconsistencies in the FSM */
export function IndexFreeSpaceMapVacuum(rel: RelationData): void {
  FreeSpaceMapVacuum(rel);
}
