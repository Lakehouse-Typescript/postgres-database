// xlogdesc.c
//   rmgr descriptor routines for access/transam/xlog.c
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/rmgrdesc/xlogdesc.c
import { XLogRecGetBlockTagExtended } from '../transam/xlogreader.ts';
import { timestamptz_to_str } from '../../utils/adt/timestamp.ts';
import { forkNames } from '../../../common/relpath.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString } from '../../../common/stringinfo.ts';
import { WAL_LEVEL_LOGICAL, WAL_LEVEL_MINIMAL, WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { xl_checkpoint_redo, xl_end_of_recovery, xl_overwrite_contrecord, xl_parameter_change, xl_restore_point } from '../../../include/access/xlog_internal.ts';
import { BKPIMAGE_COMPRESS_LZ4, BKPIMAGE_COMPRESS_PGLZ, BKPIMAGE_COMPRESS_ZSTD, XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { CheckPoint, XLOG_ASSIGN_LSN, XLOG_BACKUP_END, XLOG_CHECKPOINT_ONLINE, XLOG_CHECKPOINT_REDO, XLOG_CHECKPOINT_SHUTDOWN, XLOG_END_OF_RECOVERY, XLOG_FPI, XLOG_FPI_FOR_HINT, XLOG_FPW_CHANGE, XLOG_LOGICAL_DECODING_STATUS_CHANGE, XLOG_NEXTOID, XLOG_NOOP, XLOG_OVERWRITE_CONTRECORD, XLOG_PARAMETER_CHANGE, XLOG_RESTORE_POINT, XLOG_SWITCH } from '../../../include/catalog/pg_control.ts';
import { MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { config_enum_entry } from '../../../include/utils/guc.ts';
import { $, Arr, Layout, Ptr, Struct, copyAs, elemAt, firstOf, memcpy, peek, scalarBox, shr64, structArray } from '../../../runtime/c.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { ForkNumber } from '../../../include/common/relpath.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';

// GUC support
export const wal_level_options: config_enum_entry[] = structArray(config_enum_entry, 6, [{ name: $("minimal"), val: WAL_LEVEL_MINIMAL, hidden: false }, { name: $("replica"), val: WAL_LEVEL_REPLICA, hidden: false }, { name: $("archive"), val: WAL_LEVEL_REPLICA, hidden: true }, { name: $("hot_standby"), val: WAL_LEVEL_REPLICA, hidden: true }, { name: $("logical"), val: WAL_LEVEL_LOGICAL, hidden: false }, { name: null, val: 0, hidden: false }]);

// deprecated

// deprecated

/** Find a string representation for wal_level */
export function get_wal_level_string(wal_level: number): Ptr {
  let entry: config_enum_entry = null;
  let wal_level_str: Ptr = $("?");
  for (entry = firstOf(wal_level_options); entry.name; entry = config_enum_entry.at(entry, 1)) {
    if (entry.val === wal_level) {
      wal_level_str = entry.name;
      break;
    }
  }
  return wal_level_str;
}

export function xlog_desc(buf: StringInfoData, record: XLogReaderState): void {
  const rec: Ptr = record.record.main_data;
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  if (info === XLOG_CHECKPOINT_SHUTDOWN || info === XLOG_CHECKPOINT_ONLINE) {
    const checkpoint: CheckPoint = CheckPoint.of(rec);
    appendStringInfo(buf, "redo %X/%08X; tli %u; prev tli %u; fpw %s; wal_level %s; logical decoding %s; xid %u:%u; oid %u; multi %u; offset %lu; oldest xid %u in DB %u; oldest multi %u in DB %u; oldest/newest commit timestamp xid: %u/%u; oldest running xid %u; %s", shr64(checkpoint.redo, 32) >>> 0, checkpoint.redo >>> 0, checkpoint.ThisTimeLineID, checkpoint.PrevTimeLineID, checkpoint.fullPageWrites ? $("true") : $("false"), get_wal_level_string(checkpoint.wal_level), checkpoint.logicalDecodingEnabled ? $("true") : $("false"), Number(BigInt.asUintN(32, checkpoint.$m.getU64(checkpoint.$o + 32 /* nextXid.value */) >> 32n)), Number(BigInt.asUintN(32, checkpoint.$m.getU64(checkpoint.$o + 32 /* nextXid.value */))), checkpoint.nextOid, checkpoint.nextMulti, checkpoint.nextMultiOffset, checkpoint.oldestXid, checkpoint.oldestXidDB, checkpoint.oldestMulti, checkpoint.oldestMultiDB, checkpoint.oldestCommitTsXid, checkpoint.newestCommitTsXid, checkpoint.oldestActiveXid, info === XLOG_CHECKPOINT_SHUTDOWN ? $("shutdown") : $("online"));
  } else if (info === XLOG_NEXTOID) {
    const nextOid = scalarBox("u32", 0);
    nextOid[0] = peek(rec, "u32");
    appendStringInfo(buf, "%u", nextOid[0]);
  } else if (info === XLOG_RESTORE_POINT) {
    const xlrec: xl_restore_point = xl_restore_point.of(rec);
    appendStringInfoString(buf, xlrec.rp_name);
  } else if (info === XLOG_FPI || info === XLOG_FPI_FOR_HINT) {
    // no further information to print
  } else if (info === XLOG_BACKUP_END) {
    const startpoint = [0];
    startpoint[0] = peek(rec, "un64");
    appendStringInfo(buf, "%X/%08X", shr64(startpoint[0], 32) >>> 0, startpoint[0] >>> 0);
  } else if (info === XLOG_PARAMETER_CHANGE) {
    let wal_level_str: Ptr = null;
    const xlrec = xl_parameter_change.alloc();
    memcpy(xlrec, rec, xl_parameter_change.$size);
    wal_level_str = get_wal_level_string(xlrec.wal_level);
    appendStringInfo(buf, "max_connections=%d max_worker_processes=%d max_wal_senders=%d max_prepared_xacts=%d max_locks_per_xact=%d wal_level=%s wal_log_hints=%s track_commit_timestamp=%s", xlrec.MaxConnections, xlrec.max_worker_processes, xlrec.max_wal_senders, xlrec.max_prepared_xacts, xlrec.max_locks_per_xact, wal_level_str, xlrec.wal_log_hints ? $("on") : $("off"), xlrec.track_commit_timestamp ? $("on") : $("off"));
  } else if (info === XLOG_FPW_CHANGE) {
    const fpw = [false];
    copyAs(fpw, "bool", rec, "mem", 1);
    appendStringInfoString(buf, fpw[0] ? $("true") : $("false"));
  } else if (info === XLOG_END_OF_RECOVERY) {
    const xlrec = xl_end_of_recovery.alloc();
    memcpy(xlrec, rec, xl_end_of_recovery.$size);
    appendStringInfo(buf, "tli %u; prev tli %u; time %s; wal_level %s", xlrec.ThisTimeLineID, xlrec.PrevTimeLineID, timestamptz_to_str(xlrec.end_time), get_wal_level_string(xlrec.wal_level));
  } else if (info === XLOG_OVERWRITE_CONTRECORD) {
    const xlrec = xl_overwrite_contrecord.alloc();
    memcpy(xlrec, rec, xl_overwrite_contrecord.$size);
    appendStringInfo(buf, "lsn %X/%08X; time %s", shr64(xlrec.overwritten_lsn, 32) >>> 0, xlrec.overwritten_lsn >>> 0, timestamptz_to_str(xlrec.overwrite_time));
  } else if (info === XLOG_CHECKPOINT_REDO) {
    const xlrec = xl_checkpoint_redo.alloc();
    memcpy(xlrec, rec, xl_checkpoint_redo.$size);
    appendStringInfo(buf, "wal_level %s", get_wal_level_string(xlrec.wal_level));
  } else if (info === XLOG_LOGICAL_DECODING_STATUS_CHANGE) {
    const enabled = [false];
    copyAs(enabled, "bool", rec, "mem", 1);
    appendStringInfoString(buf, enabled[0] ? $("true") : $("false"));
  } else if (info === XLOG_ASSIGN_LSN) {
    // no further information to print
  }
}

export function xlog_identify(info: number): Ptr {
  let id: Ptr = null;
  switch (info & ~XLR_INFO_MASK) {
    case XLOG_CHECKPOINT_SHUTDOWN:
      id = $("CHECKPOINT_SHUTDOWN");
      break;
    case XLOG_CHECKPOINT_ONLINE:
      id = $("CHECKPOINT_ONLINE");
      break;
    case XLOG_NOOP:
      id = $("NOOP");
      break;
    case XLOG_NEXTOID:
      id = $("NEXTOID");
      break;
    case XLOG_SWITCH:
      id = $("SWITCH");
      break;
    case XLOG_BACKUP_END:
      id = $("BACKUP_END");
      break;
    case XLOG_PARAMETER_CHANGE:
      id = $("PARAMETER_CHANGE");
      break;
    case XLOG_RESTORE_POINT:
      id = $("RESTORE_POINT");
      break;
    case XLOG_FPW_CHANGE:
      id = $("FPW_CHANGE");
      break;
    case XLOG_END_OF_RECOVERY:
      id = $("END_OF_RECOVERY");
      break;
    case XLOG_OVERWRITE_CONTRECORD:
      id = $("OVERWRITE_CONTRECORD");
      break;
    case XLOG_FPI:
      id = $("FPI");
      break;
    case XLOG_FPI_FOR_HINT:
      id = $("FPI_FOR_HINT");
      break;
    case XLOG_CHECKPOINT_REDO:
      id = $("CHECKPOINT_REDO");
      break;
    case XLOG_LOGICAL_DECODING_STATUS_CHANGE:
      id = $("LOGICAL_DECODING_STATUS_CHANGE");
      break;
    case XLOG_ASSIGN_LSN:
      id = $("ASSIGN_LSN");
      break;
  }
  return id;
}

/**
 * Returns a string giving information about all the blocks in an
 * XLogRecord.
 */
export function XLogRecGetBlockRefInfo(record: XLogReaderState, pretty: boolean, detailed_format: boolean, buf: StringInfoData, fpi_len: Arr<number>): void {
  let block_id: number = 0;
  if (detailed_format && pretty) {
    appendStringInfoChar(buf, 10 /* \xa */);
  }
  for (block_id = 0; block_id <= record.record.max_block_id; block_id++) {
    const forknum = [0];
    const blk = [0];
    const rlocator = RelFileLocator.alloc();
    if (!XLogRecGetBlockTagExtended(record, block_id & 0xff, rlocator, forknum, blk, null)) {
      continue;
    }
    if (detailed_format) {
      // Get block references in detailed format.
      if (pretty) {
        appendStringInfoChar(buf, 9 /* \x9 */);
      } else if (block_id > 0) {
        appendStringInfoChar(buf, 32 /* ' ' */);
      }
      appendStringInfo(buf, "blkref #%d: rel %u/%u/%u fork %s blk %u", block_id, rlocator.spcOid, rlocator.dbOid, rlocator.relNumber, forkNames[forknum[0]], blk[0]);
      if (record.record.blocks[block_id].has_image) {
        const bimg_info: number = record.record.blocks[block_id].bimg_info;
        // Calculate the amount of FPI data in the record.
        if (fpi_len) {
          fpi_len[0] = (fpi_len[0] + record.record.blocks[block_id].bimg_len) >>> 0;
        }
        if ((bimg_info & 28) !== 0) {
          let method: Ptr = null;
          if ((bimg_info & BKPIMAGE_COMPRESS_PGLZ) !== 0) {
            method = $("pglz");
          } else if ((bimg_info & BKPIMAGE_COMPRESS_LZ4) !== 0) {
            method = $("lz4");
          } else if ((bimg_info & BKPIMAGE_COMPRESS_ZSTD) !== 0) {
            method = $("zstd");
          } else {
            method = $("unknown");
          }
          appendStringInfo(buf, " (FPW%s); hole: offset: %u, length: %u, compression saved: %u, method: %s", record.record.blocks[block_id].apply_image ? $("") : $(" for WAL verification"), record.record.blocks[block_id].hole_offset, record.record.blocks[block_id].hole_length, BLCKSZ - record.record.blocks[block_id].hole_length - record.record.blocks[block_id].bimg_len, method);
        } else {
          appendStringInfo(buf, " (FPW%s); hole: offset: %u, length: %u", record.record.blocks[block_id].apply_image ? $("") : $(" for WAL verification"), record.record.blocks[block_id].hole_offset, record.record.blocks[block_id].hole_length);
        }
      }
      if (pretty) {
        appendStringInfoChar(buf, 10 /* \xa */);
      }
    } else {
      // Get block references in short format.
      if ((forknum[0] | 0) !== MAIN_FORKNUM) {
        appendStringInfo(buf, ", blkref #%d: rel %u/%u/%u fork %s blk %u", block_id, rlocator.spcOid, rlocator.dbOid, rlocator.relNumber, forkNames[forknum[0]], blk[0]);
      } else {
        appendStringInfo(buf, ", blkref #%d: rel %u/%u/%u blk %u", block_id, rlocator.spcOid, rlocator.dbOid, rlocator.relNumber, blk[0]);
      }
      if (record.record.blocks[block_id].has_image) {
        // Calculate the amount of FPI data in the record.
        if (fpi_len) {
          fpi_len[0] = (fpi_len[0] + record.record.blocks[block_id].bimg_len) >>> 0;
        }
        if (record.record.blocks[block_id].apply_image) {
          appendStringInfoString(buf, $(" FPW"));
        } else {
          appendStringInfoString(buf, $(" FPW for WAL verification"));
        }
      }
    }
  }
  if (!detailed_format && pretty) {
    appendStringInfoChar(buf, 10 /* \xa */);
  }
}
