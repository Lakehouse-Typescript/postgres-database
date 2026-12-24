// standbydesc.c
//   rmgr descriptor routines for storage/ipc/standby.c
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/rmgrdesc/standbydesc.c
import { appendStringInfo, appendStringInfoString } from '../../../common/stringinfo.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { xl_standby_lock } from '../../../include/storage/lockdefs.ts';
import { SHAREDINVALCATALOG_ID, SHAREDINVALRELCACHE_ID, SHAREDINVALRELMAP_ID, SHAREDINVALRELSYNC_ID, SHAREDINVALSMGR_ID, SHAREDINVALSNAPSHOT_ID, SharedInvalidationMessage } from '../../../include/storage/sinval.ts';
import { XLOG_INVALIDATIONS, XLOG_RUNNING_XACTS, XLOG_STANDBY_LOCK, xl_invalidations, xl_running_xacts, xl_standby_locks } from '../../../include/storage/standbydefs.ts';
import { $, Ptr } from '../../../runtime/c.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { StringInfoData } from '../../../include/lib/stringinfo.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

export function standby_desc_running_xacts(buf: StringInfoData, xlrec: xl_running_xacts): void {
  let i: number = 0;
  appendStringInfo(buf, "nextXid %u latestCompletedXid %u oldestRunningXid %u", xlrec.nextXid, xlrec.latestCompletedXid, xlrec.oldestRunningXid);
  if (xlrec.xcnt > 0) {
    appendStringInfo(buf, "; %d xacts:", xlrec.xcnt);
    for (i = 0; i < xlrec.xcnt; i++) {
      appendStringInfo(buf, " %u", xlrec.xids$at(i));
    }
  }
  if (xlrec.subxid_overflow) {
    appendStringInfoString(buf, $("; subxid overflowed"));
  }
  if (xlrec.subxcnt > 0) {
    appendStringInfo(buf, "; %d subxacts:", xlrec.subxcnt);
    for (i = 0; i < xlrec.subxcnt; i++) {
      appendStringInfo(buf, " %u", xlrec.xids$at(xlrec.xcnt + i));
    }
  }
}

export function standby_desc(buf: StringInfoData, record: XLogReaderState): void {
  const rec: Ptr = record.record.main_data;
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  if (info === XLOG_STANDBY_LOCK) {
    const xlrec: xl_standby_locks = xl_standby_locks.of(rec);
    let i: number = 0;
    for (i = 0; i < xlrec.nlocks; i++) {
      appendStringInfo(buf, "xid %u db %u rel %u ", xl_standby_lock.at(xlrec.locks, i).xid, xl_standby_lock.at(xlrec.locks, i).dbOid, xl_standby_lock.at(xlrec.locks, i).relOid);
    }
  } else if (info === XLOG_RUNNING_XACTS) {
    const xlrec: xl_running_xacts = xl_running_xacts.of(rec);
    standby_desc_running_xacts(buf, xlrec);
  } else if (info === XLOG_INVALIDATIONS) {
    const xlrec: xl_invalidations = xl_invalidations.of(rec);
    standby_desc_invalidations(buf, xlrec.nmsgs, xlrec.msgs, xlrec.dbId, xlrec.tsId, xlrec.relcacheInitFileInval);
  }
}

export function standby_identify(info: number): Ptr {
  let id: Ptr = null;
  switch (info & ~XLR_INFO_MASK) {
    case XLOG_STANDBY_LOCK:
      id = $("LOCK");
      break;
    case XLOG_RUNNING_XACTS:
      id = $("RUNNING_XACTS");
      break;
    case XLOG_INVALIDATIONS:
      id = $("INVALIDATIONS");
      break;
  }
  return id;
}

/** also used by non-standby records having analogous invalidation fields */
export function standby_desc_invalidations(buf: StringInfoData, nmsgs: number, msgs: SharedInvalidationMessage, dbId: Oid, tsId: Oid, relcacheInitFileInval: boolean): void {
  let i: number = 0;
  // Do nothing if there are no invalidation messages
  if (nmsgs <= 0) {
    return;
  }
  if (relcacheInitFileInval) {
    appendStringInfo(buf, "; relcache init file inval dbid %u tsid %u", dbId, tsId);
  }
  appendStringInfoString(buf, $("; inval msgs:"));
  for (i = 0; i < nmsgs; i++) {
    const msg: SharedInvalidationMessage = SharedInvalidationMessage.at(msgs, i);
    if (msg.id >= 0) {
      appendStringInfo(buf, " catcache %d", msg.id);
    } else if (msg.id === SHAREDINVALCATALOG_ID) {
      appendStringInfo(buf, " catalog %u", msg.$m.getU32(msg.$o + 8 /* cat.catId */));
    } else if (msg.id === SHAREDINVALRELCACHE_ID) {
      appendStringInfo(buf, " relcache %u", msg.$m.getU32(msg.$o + 8 /* rc.relId */));
    // not expected, but print something anyway
    } else if (msg.id === SHAREDINVALSMGR_ID) {
      appendStringInfoString(buf, $(" smgr"));
    // not expected, but print something anyway
    } else if (msg.id === SHAREDINVALRELMAP_ID) {
      appendStringInfo(buf, " relmap db %u", msg.$m.getU32(msg.$o + 4 /* rm.dbId */));
    } else if (msg.id === SHAREDINVALSNAPSHOT_ID) {
      appendStringInfo(buf, " snapshot %u", msg.$m.getU32(msg.$o + 8 /* sn.relId */));
    } else if (msg.id === SHAREDINVALRELSYNC_ID) {
      appendStringInfo(buf, " relsync %u", msg.$m.getU32(msg.$o + 8 /* rs.relid */));
    } else {
      appendStringInfo(buf, " unrecognized id %d", msg.id);
    }
  }
}
