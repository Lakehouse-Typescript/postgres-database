// xactdesc.c
//   rmgr descriptor routines for access/transam/xact.c
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/rmgrdesc/xactdesc.c
import { standby_desc_invalidations } from './standbydesc.ts';
import { timestamptz_to_str } from '../../utils/adt/timestamp.ts';
import { GetRelationPath } from '../../../common/relpath.ts';
import { appendStringInfo, appendStringInfoString } from '../../../common/stringinfo.ts';
import { MinSizeOfXactAbort, MinSizeOfXactCommit, MinSizeOfXactInvals, MinSizeOfXactRelfileLocators, MinSizeOfXactStatsItems, MinSizeOfXactSubxacts, XACT_XINFO_HAS_DBINFO, XACT_XINFO_HAS_DROPPED_STATS, XACT_XINFO_HAS_GID, XACT_XINFO_HAS_INVALS, XACT_XINFO_HAS_ORIGIN, XACT_XINFO_HAS_RELFILELOCATORS, XACT_XINFO_HAS_SUBXACTS, XACT_XINFO_HAS_TWOPHASE, XLOG_XACT_ABORT, XLOG_XACT_ABORT_PREPARED, XLOG_XACT_ASSIGNMENT, XLOG_XACT_COMMIT, XLOG_XACT_COMMIT_PREPARED, XLOG_XACT_HAS_INFO, XLOG_XACT_INVALIDATIONS, XLOG_XACT_OPMASK, XLOG_XACT_PREPARE, xl_xact_abort, xl_xact_assignment, xl_xact_commit, xl_xact_dbinfo, xl_xact_invals, xl_xact_origin, xl_xact_parsed_abort, xl_xact_parsed_commit, xl_xact_prepare, xl_xact_relfilelocators, xl_xact_stats_item, xl_xact_stats_items, xl_xact_subxacts, xl_xact_twophase, xl_xact_xinfo } from '../../../include/access/xact.ts';
import { MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { InvalidReplOriginId } from '../../../include/replication/origin.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { SharedInvalidationMessage } from '../../../include/storage/sinval.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, alignDown, arrAt, elemAt, memOf, memcpy, memset, offOf, ptrTo, shr64 } from '../../../runtime/c.ts';
import { strlcpy, strlen, strncpy } from '../../../runtime/libc.ts';
import type { ReplOriginId } from '../../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';

/**
 * Parse the WAL format of an xact commit and abort records into an easier to
 * understand format.
 *
 * These routines are in xactdesc.c because they're accessed in backend (when
 * replaying WAL) and frontend (pg_waldump) code. This file is the only xact
 * specific one shared between both. They're complicated enough that
 * duplication would be bothersome.
 */
export function ParseCommitRecord(info: number, xlrec: xl_xact_commit, parsed: xl_xact_parsed_commit): void {
  let $tmp: Ptr;
  let data$: Mem = memOf($tmp = xlrec.$add(MinSizeOfXactCommit)), data = offOf($tmp);
  memset(parsed, 0, xl_xact_parsed_commit.$size);
  parsed.xinfo = 0;
  // default, if no XLOG_XACT_HAS_INFO is
  // present
  parsed.xact_time = xlrec.xact_time;
  if (info & XLOG_XACT_HAS_INFO) {
    const xl_xinfo: xl_xact_xinfo = xl_xact_xinfo.of(ptrTo(data$, data));
    parsed.xinfo = xl_xinfo.xinfo;
    data += xl_xact_xinfo.$size;
  }
  if (parsed.xinfo & XACT_XINFO_HAS_DBINFO) {
    const xl_dbinfo: xl_xact_dbinfo = xl_xact_dbinfo.of(ptrTo(data$, data));
    parsed.dbId = xl_dbinfo.dbId;
    parsed.tsId = xl_dbinfo.tsId;
    data += xl_xact_dbinfo.$size;
  }
  if (parsed.xinfo & XACT_XINFO_HAS_SUBXACTS) {
    const xl_subxacts: xl_xact_subxacts = xl_xact_subxacts.of(ptrTo(data$, data));
    parsed.nsubxacts = xl_subxacts.nsubxacts;
    parsed.subxacts = xl_subxacts.subxacts;
    data += MinSizeOfXactSubxacts;
    data += parsed.nsubxacts * 4;
  }
  if (parsed.xinfo & XACT_XINFO_HAS_RELFILELOCATORS) {
    const xl_rellocators: xl_xact_relfilelocators = xl_xact_relfilelocators.of(ptrTo(data$, data));
    parsed.nrels = xl_rellocators.nrels;
    parsed.xlocators = xl_rellocators.xlocators;
    data += MinSizeOfXactRelfileLocators;
    data += xl_rellocators.nrels * RelFileLocator.$size;
  }
  if (parsed.xinfo & XACT_XINFO_HAS_DROPPED_STATS) {
    const xl_drops: xl_xact_stats_items = xl_xact_stats_items.of(ptrTo(data$, data));
    parsed.nstats = xl_drops.nitems;
    parsed.stats = xl_drops.items;
    data += MinSizeOfXactStatsItems;
    data += xl_drops.nitems * xl_xact_stats_item.$size;
  }
  if (parsed.xinfo & XACT_XINFO_HAS_INVALS) {
    const xl_invals: xl_xact_invals = xl_xact_invals.of(ptrTo(data$, data));
    parsed.nmsgs = xl_invals.nmsgs;
    parsed.msgs = xl_invals.msgs;
    data += MinSizeOfXactInvals;
    data += xl_invals.nmsgs * SharedInvalidationMessage.$size;
  }
  if (parsed.xinfo & XACT_XINFO_HAS_TWOPHASE) {
    const xl_twophase: xl_xact_twophase = xl_xact_twophase.of(ptrTo(data$, data));
    parsed.twophase_xid = xl_twophase.xid;
    data += xl_xact_twophase.$size;
    if (parsed.xinfo & XACT_XINFO_HAS_GID) {
      strlcpy(parsed.twophase_gid, ptrTo(data$, data), 200);
      data += strlen(ptrTo(data$, data)) + 1;
    }
  }
  // Note: no alignment is guaranteed after this point
  if (parsed.xinfo & XACT_XINFO_HAS_ORIGIN) {
    const xl_origin = xl_xact_origin.alloc();
    // no alignment is guaranteed, so copy onto stack
    memcpy(xl_origin, ptrTo(data$, data), xl_xact_origin.$size);
    parsed.origin_lsn = xl_origin.origin_lsn;
    parsed.origin_timestamp = xl_origin.origin_timestamp;
    data += xl_xact_origin.$size;
  }
}

export function ParseAbortRecord(info: number, xlrec: xl_xact_abort, parsed: xl_xact_parsed_abort): void {
  let $tmp: Ptr;
  let data$: Mem = memOf($tmp = xlrec.$add(MinSizeOfXactAbort)), data = offOf($tmp);
  memset(parsed, 0, xl_xact_parsed_abort.$size);
  parsed.xinfo = 0;
  // default, if no XLOG_XACT_HAS_INFO is
  // present
  parsed.xact_time = xlrec.xact_time;
  if (info & XLOG_XACT_HAS_INFO) {
    const xl_xinfo: xl_xact_xinfo = xl_xact_xinfo.of(ptrTo(data$, data));
    parsed.xinfo = xl_xinfo.xinfo;
    data += xl_xact_xinfo.$size;
  }
  if (parsed.xinfo & XACT_XINFO_HAS_DBINFO) {
    const xl_dbinfo: xl_xact_dbinfo = xl_xact_dbinfo.of(ptrTo(data$, data));
    parsed.dbId = xl_dbinfo.dbId;
    parsed.tsId = xl_dbinfo.tsId;
    data += xl_xact_dbinfo.$size;
  }
  if (parsed.xinfo & XACT_XINFO_HAS_SUBXACTS) {
    const xl_subxacts: xl_xact_subxacts = xl_xact_subxacts.of(ptrTo(data$, data));
    parsed.nsubxacts = xl_subxacts.nsubxacts;
    parsed.subxacts = xl_subxacts.subxacts;
    data += MinSizeOfXactSubxacts;
    data += parsed.nsubxacts * 4;
  }
  if (parsed.xinfo & XACT_XINFO_HAS_RELFILELOCATORS) {
    const xl_rellocator: xl_xact_relfilelocators = xl_xact_relfilelocators.of(ptrTo(data$, data));
    parsed.nrels = xl_rellocator.nrels;
    parsed.xlocators = xl_rellocator.xlocators;
    data += MinSizeOfXactRelfileLocators;
    data += xl_rellocator.nrels * RelFileLocator.$size;
  }
  if (parsed.xinfo & XACT_XINFO_HAS_DROPPED_STATS) {
    const xl_drops: xl_xact_stats_items = xl_xact_stats_items.of(ptrTo(data$, data));
    parsed.nstats = xl_drops.nitems;
    parsed.stats = xl_drops.items;
    data += MinSizeOfXactStatsItems;
    data += xl_drops.nitems * xl_xact_stats_item.$size;
  }
  if (parsed.xinfo & XACT_XINFO_HAS_TWOPHASE) {
    const xl_twophase: xl_xact_twophase = xl_xact_twophase.of(ptrTo(data$, data));
    parsed.twophase_xid = xl_twophase.xid;
    data += xl_xact_twophase.$size;
    if (parsed.xinfo & XACT_XINFO_HAS_GID) {
      strlcpy(parsed.twophase_gid, ptrTo(data$, data), 200);
      data += strlen(ptrTo(data$, data)) + 1;
    }
  }
  // Note: no alignment is guaranteed after this point
  if (parsed.xinfo & XACT_XINFO_HAS_ORIGIN) {
    const xl_origin = xl_xact_origin.alloc();
    // no alignment is guaranteed, so copy onto stack
    memcpy(xl_origin, ptrTo(data$, data), xl_xact_origin.$size);
    parsed.origin_lsn = xl_origin.origin_lsn;
    parsed.origin_timestamp = xl_origin.origin_timestamp;
    data += xl_xact_origin.$size;
  }
}

/** ParsePrepareRecord */
export function ParsePrepareRecord(info: number, xlrec: xl_xact_prepare, parsed: xl_xact_parsed_commit): void {
  let $tmp: Ptr;
  let bufptr$: Mem = null, bufptr = 0;
  bufptr$ = memOf($tmp = xlrec.$add(72)), bufptr = offOf($tmp);
  memset(parsed, 0, xl_xact_parsed_commit.$size);
  parsed.xact_time = xlrec.prepared_at;
  parsed.origin_lsn = xlrec.origin_lsn;
  parsed.origin_timestamp = xlrec.origin_timestamp;
  parsed.twophase_xid = xlrec.xid;
  parsed.dbId = xlrec.database;
  parsed.nsubxacts = xlrec.nsubxacts;
  parsed.nrels = xlrec.ncommitrels;
  parsed.nabortrels = xlrec.nabortrels;
  parsed.nstats = xlrec.ncommitstats;
  parsed.nabortstats = xlrec.nabortstats;
  parsed.nmsgs = xlrec.ninvalmsgs;
  strncpy(parsed.twophase_gid, ptrTo(bufptr$, bufptr), xlrec.gidlen);
  bufptr += alignDown(xlrec.gidlen + 7, 8);
  parsed.subxacts = arrAt(ptrTo(bufptr$, bufptr), "u32");
  bufptr += alignDown(xlrec.nsubxacts * 4 + 7, 8);
  parsed.xlocators = RelFileLocator.of(ptrTo(bufptr$, bufptr));
  bufptr += alignDown(xlrec.ncommitrels * RelFileLocator.$size + 7, 8);
  parsed.abortlocators = RelFileLocator.of(ptrTo(bufptr$, bufptr));
  bufptr += alignDown(xlrec.nabortrels * RelFileLocator.$size + 7, 8);
  parsed.stats = xl_xact_stats_item.of(ptrTo(bufptr$, bufptr));
  bufptr += alignDown(xlrec.ncommitstats * xl_xact_stats_item.$size + 7, 8);
  parsed.abortstats = xl_xact_stats_item.of(ptrTo(bufptr$, bufptr));
  bufptr += alignDown(xlrec.nabortstats * xl_xact_stats_item.$size + 7, 8);
  parsed.msgs = SharedInvalidationMessage.of(ptrTo(bufptr$, bufptr));
  bufptr += alignDown(xlrec.ninvalmsgs * SharedInvalidationMessage.$size + 7, 8);
}

export function xact_desc_relations(buf: StringInfoData, label: Ptr, nrels: number, xlocators: RelFileLocator): void {
  let i: number = 0;
  if (nrels > 0) {
    appendStringInfo(buf, "; %s:", label);
    for (i = 0; i < nrels; i++) {
      appendStringInfo(buf, " %s", GetRelationPath(RelFileLocator.at(xlocators, i).dbOid, RelFileLocator.at(xlocators, i).spcOid, RelFileLocator.at(xlocators, i).relNumber, -1, MAIN_FORKNUM).str);
    }
  }
}

export function xact_desc_subxacts(buf: StringInfoData, nsubxacts: number, subxacts: Arr<TransactionId>): void {
  let i: number = 0;
  if (nsubxacts > 0) {
    appendStringInfoString(buf, $("; subxacts:"));
    for (i = 0; i < nsubxacts; i++) {
      appendStringInfo(buf, " %u", subxacts[i]);
    }
  }
}

export function xact_desc_stats(buf: StringInfoData, label: Ptr, ndropped: number, dropped_stats: xl_xact_stats_item): void {
  let i: number = 0;
  if (ndropped > 0) {
    appendStringInfo(buf, "; %sdropped stats:", label);
    for (i = 0; i < ndropped; i++) {
      const objid: bigint = BigInt.asUintN(64, BigInt(xl_xact_stats_item.at(dropped_stats, i).objid_hi) << 32n) | BigInt(xl_xact_stats_item.at(dropped_stats, i).objid_lo);
      appendStringInfo(buf, " %d/%u/%lu", xl_xact_stats_item.at(dropped_stats, i).kind, xl_xact_stats_item.at(dropped_stats, i).dboid, objid);
    }
  }
}

export function xact_desc_commit(buf: StringInfoData, info: number, xlrec: xl_xact_commit, origin_id: ReplOriginId): void {
  const parsed = xl_xact_parsed_commit.alloc();
  ParseCommitRecord(info, xlrec, parsed);
  // If this is a prepared xact, show the xid of the original xact
  if (parsed.twophase_xid !== 0) {
    appendStringInfo(buf, "%u: ", parsed.twophase_xid);
  }
  appendStringInfoString(buf, timestamptz_to_str(xlrec.xact_time));
  xact_desc_relations(buf, $("rels"), parsed.nrels, parsed.xlocators);
  xact_desc_subxacts(buf, parsed.nsubxacts, parsed.subxacts);
  xact_desc_stats(buf, $(""), parsed.nstats, parsed.stats);
  standby_desc_invalidations(buf, parsed.nmsgs, parsed.msgs, parsed.dbId, parsed.tsId, (parsed.xinfo & 1073741824) !== 0);
  if ((parsed.xinfo & 536870912) !== 0) {
    appendStringInfoString(buf, $("; apply_feedback"));
  }
  if ((parsed.xinfo & 2147483648) >>> 0 !== 0) {
    appendStringInfoString(buf, $("; sync"));
  }
  if (parsed.xinfo & XACT_XINFO_HAS_ORIGIN) {
    appendStringInfo(buf, "; origin: node %u, lsn %X/%08X, at %s", origin_id, shr64(parsed.origin_lsn, 32) >>> 0, parsed.origin_lsn >>> 0, timestamptz_to_str(parsed.origin_timestamp));
  }
}

export function xact_desc_abort(buf: StringInfoData, info: number, xlrec: xl_xact_abort, origin_id: ReplOriginId): void {
  const parsed = xl_xact_parsed_abort.alloc();
  ParseAbortRecord(info, xlrec, parsed);
  // If this is a prepared xact, show the xid of the original xact
  if (parsed.twophase_xid !== 0) {
    appendStringInfo(buf, "%u: ", parsed.twophase_xid);
  }
  appendStringInfoString(buf, timestamptz_to_str(xlrec.xact_time));
  xact_desc_relations(buf, $("rels"), parsed.nrels, parsed.xlocators);
  xact_desc_subxacts(buf, parsed.nsubxacts, parsed.subxacts);
  if (parsed.xinfo & XACT_XINFO_HAS_ORIGIN) {
    appendStringInfo(buf, "; origin: node %u, lsn %X/%08X, at %s", origin_id, shr64(parsed.origin_lsn, 32) >>> 0, parsed.origin_lsn >>> 0, timestamptz_to_str(parsed.origin_timestamp));
  }
  xact_desc_stats(buf, $(""), parsed.nstats, parsed.stats);
}

export function xact_desc_prepare(buf: StringInfoData, info: number, xlrec: xl_xact_prepare, origin_id: ReplOriginId): void {
  const parsed = xl_xact_parsed_commit.alloc();
  ParsePrepareRecord(info, xlrec, parsed);
  appendStringInfo(buf, "gid %s: ", parsed.twophase_gid);
  appendStringInfoString(buf, timestamptz_to_str(parsed.xact_time));
  xact_desc_relations(buf, $("rels(commit)"), parsed.nrels, parsed.xlocators);
  xact_desc_relations(buf, $("rels(abort)"), parsed.nabortrels, parsed.abortlocators);
  xact_desc_stats(buf, $("commit "), parsed.nstats, parsed.stats);
  xact_desc_stats(buf, $("abort "), parsed.nabortstats, parsed.abortstats);
  xact_desc_subxacts(buf, parsed.nsubxacts, parsed.subxacts);
  standby_desc_invalidations(buf, parsed.nmsgs, parsed.msgs, parsed.dbId, parsed.tsId, xlrec.initfileinval);
  // Check if the replication origin has been set in this record in the same
  // way as PrepareRedoAdd().
  if (origin_id !== InvalidReplOriginId) {
    appendStringInfo(buf, "; origin: node %u, lsn %X/%08X, at %s", origin_id, shr64(parsed.origin_lsn, 32) >>> 0, parsed.origin_lsn >>> 0, timestamptz_to_str(parsed.origin_timestamp));
  }
}

export function xact_desc_assignment(buf: StringInfoData, xlrec: xl_xact_assignment): void {
  let i: number = 0;
  appendStringInfoString(buf, $("subxacts:"));
  for (i = 0; i < xlrec.nsubxacts; i++) {
    appendStringInfo(buf, " %u", xlrec.xsub$at(i));
  }
}

export function xact_desc(buf: StringInfoData, record: XLogReaderState): void {
  const rec: Ptr = record.record.main_data;
  const info: number = (record.record.header.xl_info & XLOG_XACT_OPMASK) & 0xff;
  if (info === XLOG_XACT_COMMIT || info === XLOG_XACT_COMMIT_PREPARED) {
    const xlrec: xl_xact_commit = xl_xact_commit.of(rec);
    xact_desc_commit(buf, record.record.header.xl_info, xlrec, record.record.record_origin);
  } else if (info === XLOG_XACT_ABORT || info === XLOG_XACT_ABORT_PREPARED) {
    const xlrec: xl_xact_abort = xl_xact_abort.of(rec);
    xact_desc_abort(buf, record.record.header.xl_info, xlrec, record.record.record_origin);
  } else if (info === XLOG_XACT_PREPARE) {
    const xlrec: xl_xact_prepare = xl_xact_prepare.of(rec);
    xact_desc_prepare(buf, record.record.header.xl_info, xlrec, record.record.record_origin);
  } else if (info === XLOG_XACT_ASSIGNMENT) {
    const xlrec: xl_xact_assignment = xl_xact_assignment.of(rec);
    // Note that we ignore the WAL record's xid, since we're more
    // interested in the top-level xid that issued the record and which
    // xids are being reported here.
    appendStringInfo(buf, "xtop %u: ", xlrec.xtop);
    xact_desc_assignment(buf, xlrec);
  } else if (info === XLOG_XACT_INVALIDATIONS) {
    const xlrec: xl_xact_invals = xl_xact_invals.of(rec);
    standby_desc_invalidations(buf, xlrec.nmsgs, xlrec.msgs, InvalidOid, InvalidOid, false);
  }
}

export function xact_identify(info: number): Ptr {
  let id: Ptr = null;
  switch (info & XLOG_XACT_OPMASK) {
    case XLOG_XACT_COMMIT:
      id = $("COMMIT");
      break;
    case XLOG_XACT_PREPARE:
      id = $("PREPARE");
      break;
    case XLOG_XACT_ABORT:
      id = $("ABORT");
      break;
    case XLOG_XACT_COMMIT_PREPARED:
      id = $("COMMIT_PREPARED");
      break;
    case XLOG_XACT_ABORT_PREPARED:
      id = $("ABORT_PREPARED");
      break;
    case XLOG_XACT_ASSIGNMENT:
      id = $("ASSIGNMENT");
      break;
    case XLOG_XACT_INVALIDATIONS:
      id = $("INVALIDATION");
      break;
  }
  return id;
}
