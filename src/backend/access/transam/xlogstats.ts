// xlogstats.c
//   Functions for WAL Statistics
//
// Copyright (c) 2022-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/access/transam/xlogstats.c
import { RM_XACT_ID } from '../../../include/access/rmgr.ts';
import { Arr } from '../../../runtime/c.ts';
import type { RmgrId } from '../../../include/access/rmgr.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { XLogStats } from '../../../include/access/xlogstats.ts';

/** Calculate the size of a record, split into !FPI and FPI parts. */
export function XLogRecGetLen(record: XLogReaderState, rec_len: Arr<number>, fpi_len: Arr<number>): void {
  let block_id: number = 0;
  // Calculate the amount of FPI data in the record.
  //
  // XXX: We peek into xlogreader's private decoded backup blocks for the
  // bimg_len indicating the length of FPI data.
  fpi_len[0] = 0;
  for (block_id = 0; block_id <= record.record.max_block_id; block_id++) {
    if (!(record.record.max_block_id >= block_id && record.record.blocks[block_id].in_use)) {
      continue;
    }
    if (record.record.blocks[block_id].has_image) {
      fpi_len[0] = (fpi_len[0] + record.record.blocks[block_id].bimg_len) >>> 0;
    }
  }
  // Calculate the length of the record as the total length - the length of
  // all the block images.
  rec_len[0] = (record.record.header.xl_tot_len - fpi_len[0]) >>> 0;
}

/** Store per-rmgr and per-record statistics for a given record. */
export function XLogRecStoreStats(stats: XLogStats, record: XLogReaderState): void {
  let rmid: RmgrId = 0;
  let recid: number = 0;
  const rec_len = [0];
  const fpi_len = [0];
  stats.count++;
  rmid = record.record.header.xl_rmid;
  XLogRecGetLen(record, rec_len, fpi_len);
  // Update per-rmgr statistics
  stats.rmgr_stats[rmid].count++;
  stats.rmgr_stats[rmid].rec_len = BigInt.asUintN(64, stats.rmgr_stats[rmid].rec_len + BigInt(rec_len[0]));
  stats.rmgr_stats[rmid].fpi_len = BigInt.asUintN(64, stats.rmgr_stats[rmid].fpi_len + BigInt(fpi_len[0]));
  // Update per-record statistics, where the record is identified by a
  // combination of the RmgrId and the four bits of the xl_info field that
  // are the rmgr's domain (resulting in sixteen possible entries per
  // RmgrId).
  recid = record.record.header.xl_info >> 4 & 0xff;
  // XACT records need to be handled differently. Those records use the
  // first bit of those four bits for an optional flag variable and the
  // following three bits for the opcode. We filter opcode out of xl_info
  // and use it as the identifier of the record.
  if (rmid === RM_XACT_ID) {
    recid &= 0x7;
  }
  stats.record_stats[rmid][recid].count++;
  stats.record_stats[rmid][recid].rec_len = BigInt.asUintN(64, stats.record_stats[rmid][recid].rec_len + BigInt(rec_len[0]));
  stats.record_stats[rmid][recid].fpi_len = BigInt.asUintN(64, stats.record_stats[rmid][recid].fpi_len + BigInt(fpi_len[0]));
}
