// wait.c
//   Implements WAIT, which allows waiting for events such as
//   time passing or LSN having been replayed, flushed, or written.
//
// Portions Copyright (c) 2025-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/commands/wait.c
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitBuiltinEntry } from '../access/common/tupdesc.ts';
import { XactIsoLevel } from '../access/transam/xact.ts';
import { RecoveryInProgress } from '../access/transam/xlog.ts';
import { PromoteIsTriggered } from '../access/transam/xlogrecovery.ts';
import { GetCurrentLSNForWaitType, WaitForLSN } from '../access/transam/xlogwait.ts';
import { defGetBoolean, defGetString, errorConflictingDefElem } from './define.ts';
import { TTSOpsVirtual, begin_tup_output_tupdesc, do_tup_output, end_tup_output } from '../executor/execTuples.ts';
import { parser_errposition } from '../parser/parse_node.ts';
import { DescribeLockTag } from '../storage/lmgr/lmgr.ts';
import { GetAnyGrantedHeavyweightLock } from '../storage/lmgr/lock.ts';
import { pg_lsn_in } from '../utils/adt/pg_lsn.ts';
import { cstring_to_text } from '../utils/adt/varlena.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { DirectFunctionCall1Coll } from '../utils/fmgr/fmgr.ts';
import { parse_int } from '../utils/misc/guc.ts';
import { ActiveSnapshotSet, HaveRegisteredOrActiveSnapshot, InvalidateCatalogSnapshot, PopActiveSnapshot } from '../utils/time/snapmgr.ts';
import { initStringInfo } from '../../common/stringinfo.ts';
import { WAIT_LSN_RESULT_NOT_IN_RECOVERY, WAIT_LSN_RESULT_SUCCESS, WAIT_LSN_RESULT_TIMEOUT, WAIT_LSN_TYPE_PRIMARY_FLUSH, WAIT_LSN_TYPE_STANDBY_FLUSH, WAIT_LSN_TYPE_STANDBY_REPLAY, WAIT_LSN_TYPE_STANDBY_WRITE } from '../../include/access/xlogwait.ts';
import { TEXTOID } from '../../include/catalog/pg_type_d.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { LOCKTAG } from '../../include/storage/locktag.ts';
import { GUC_UNIT_MS } from '../../include/utils/guc.ts';
import { DatumGetLSN } from '../../include/utils/pg_lsn.inline.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, elemAt, intPtr, newArray, shr64 } from '../../runtime/c.ts';
import { CStringGetDatum, DatumGetPointer } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { WaitLSNResult, WaitLSNType } from '../../include/access/xlogwait.ts';
import type { TupOutputState } from '../../include/executor/executor.ts';
import type { DefElem, WaitStmt } from '../../include/nodes/parsenodes.ts';
import type { ForEachState } from '../../include/nodes/pg_list.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { DestReceiver } from '../../include/tcop/dest.ts';

/** For error reports. */
const $c = 'wait.c';

export function ExecWaitStmt(pstate: ParseState, stmt: WaitStmt, isTopLevel: boolean, dest: DestReceiver): void {
  let lsn: XLogRecPtr = 0;
  const timeout = [0];
  let waitLSNResult: WaitLSNResult = 0;
  let lsnType: WaitLSNType = WAIT_LSN_TYPE_STANDBY_REPLAY; // default
  let throw_: boolean = true;
  let tupdesc: TupleDescData = null;
  let tstate: TupOutputState = null;
  let result: Ptr = $("<unset>");
  let timeout_specified: boolean = false;
  let no_throw_specified: boolean = false;
  let mode_specified: boolean = false;
  // WAIT must not be run as a non-top-level statement (e.g., inside a
  // function, procedure, or DO block). Forbid this case upfront.
  if (!isTopLevel) {
    throw ereport(21, $c, 55, 'ExecWaitStmt')(errcode(1088), errmsg("%s can only be executed as a top-level statement", "WAIT"), errdetail("WAIT cannot be used within a function, procedure, or DO block."));
  }
  // Parse and validate the mandatory LSN
  lsn = DatumGetLSN(DirectFunctionCall1Coll(pg_lsn_in, 0, CStringGetDatum(stmt.lsn_literal)));
  {
    let defel: DefElem = null;
    let defel__outerloop: DefElem = intPtr(1);
    for (; defel__outerloop; defel__outerloop = null) {
      for (let defel__state = { l: stmt.options, i: 0 } as ForEachState; defel__state.l !== null && defel__state.i < defel__state.l.length && (defel = ListCell.at(defel__state.l.elements, defel__state.i).ptr_value, true); defel__state.i++) {
        if (strcmp(defel.defname, $("mode")) === 0) {
          let mode_str: Ptr = null;
          if (mode_specified) {
            errorConflictingDefElem(defel, pstate);
          }
          mode_specified = true;
          mode_str = defGetString(defel);
          if (pg_strcasecmp(mode_str, $("standby_replay")) === 0) {
            lsnType = WAIT_LSN_TYPE_STANDBY_REPLAY;
          } else if (pg_strcasecmp(mode_str, $("standby_write")) === 0) {
            lsnType = WAIT_LSN_TYPE_STANDBY_WRITE;
          } else if (pg_strcasecmp(mode_str, $("standby_flush")) === 0) {
            lsnType = WAIT_LSN_TYPE_STANDBY_FLUSH;
          } else if (pg_strcasecmp(mode_str, $("primary_flush")) === 0) {
            lsnType = WAIT_LSN_TYPE_PRIMARY_FLUSH;
          } else {
            throw ereport(21, $c, 86, 'ExecWaitStmt')(errcode(50856066), errmsg("unrecognized value for %s option \"%s\": \"%s\"", "WAIT", defel.defname, mode_str), parser_errposition(pstate, defel.location));
          }
        } else if (strcmp(defel.defname, $("timeout")) === 0) {
          let timeout_str: Ptr = null;
          const hintmsg = [null] as Arr<Ptr>;
          if (timeout_specified) {
            errorConflictingDefElem(defel, pstate);
          }
          timeout_specified = true;
          timeout_str = defGetString(defel);
          if (!parse_int(timeout_str, timeout, GUC_UNIT_MS, hintmsg)) {
            throw ereport(21, $c, 104, 'ExecWaitStmt')(errcode(50856066), errmsg("invalid timeout value: \"%s\"", timeout_str), hintmsg[0] ? errhint("%s", hintmsg[0]) : 0, parser_errposition(pstate, defel.location));
          }
          if (timeout[0] < 0) {
            throw ereport(21, $c, 111, 'ExecWaitStmt')(errcode(50856066), errmsg("timeout cannot be negative"), parser_errposition(pstate, defel.location));
          }
        } else if (strcmp(defel.defname, $("no_throw")) === 0) {
          if (no_throw_specified) {
            errorConflictingDefElem(defel, pstate);
          }
          no_throw_specified = true;
          throw_ = !defGetBoolean(defel);
        } else {
          throw ereport(21, $c, 127, 'ExecWaitStmt')(errcode(16801924), errmsg("option \"%s\" not recognized", defel.defname), parser_errposition(pstate, defel.location));
        }
      }
    }
  }
  // We are going to wait for the LSN.  We should first care that we don't
  // hold a snapshot and correspondingly our MyProc->xmin is invalid.
  // Otherwise, our snapshot could prevent the replay of WAL records
  // implying a kind of self-deadlock.  This is the reason why WAIT is a
  // command, not a procedure or function.
  //
  // Non-top-level contexts are rejected above, but be defensive and pop any
  // active snapshot if one is present.  PortalRunUtility() can tolerate
  // utility commands that remove the active snapshot.
  if (ActiveSnapshotSet()) {
    PopActiveSnapshot();
  }
  // At second, invalidate a catalog snapshot if any.  And we should be done
  // with the preparation.
  InvalidateCatalogSnapshot();
  // Give up if there is still an active or registered snapshot.
  if (HaveRegisteredOrActiveSnapshot()) {
    throw ereport(21, $c, 157, 'ExecWaitStmt')(errcode(325), errmsg("WAIT cannot be executed while the current transaction holds a snapshot"), XactIsoLevel >= 2 ? errdetail("This transaction runs at an isolation level higher than READ COMMITTED, so it holds a snapshot from its first query until it ends.") : 0);
  }
  // As the result we should hold no snapshot, and correspondingly our xmin
  // should be unset.
  // Validate that the requested mode matches the current server state.
  // Primary modes can only be used on a primary.
  if (lsnType === WAIT_LSN_TYPE_PRIMARY_FLUSH) {
    if (RecoveryInProgress()) {
      throw ereport(21, $c, 176, 'ExecWaitStmt')(errcode(325), errmsg("recovery is in progress"), errhint("Waiting for primary_flush can only be done on a primary server. Use standby_flush mode on a standby server."));
    }
  }
  // Conservatively reject an unsatisfied standby LSN wait while this
  // backend holds a granted heavyweight lock.  Recovery may need one of
  // those locks, directly or through another backend, before replay can
  // advance far enough to satisfy our wait.  This can create a cycle: we
  // wait for recovery, while recovery waits for us to release the lock.
  //
  // However, we do not register our dependency on WAL progress as a lock
  // wait, so the deadlock detector cannot see the complete cycle. With
  // unlimited recovery-conflict delays and no other timeout or
  // cancellation, the cycle can persist indefinitely.
  //
  // Write and flush waits can also depend on startup.  Without an active
  // receiver, their replay floor can be their only source of progress, so
  // holding a lock needed by replay can create the same cycle.
  //
  // Streaming can initially provide independent progress, but reception can
  // stop before the target is reached.  Restarting reception requires
  // startup, and stalled replay prevents further advancement of
  // restartpoints used to recycle old WAL, so continued reception can
  // exhaust available space.  An active receiver at the start of the wait
  // therefore does not guarantee that the wait can finish while replay
  // remains blocked.
  //
  // Apply the restriction to all standby modes, including some write and
  // flush waits that an active receiver could satisfy while locks remain
  // held.  Requests whose target is observed as already reached are exempt
  // from this restriction.
  if ((lsnType === WAIT_LSN_TYPE_STANDBY_REPLAY || lsnType === WAIT_LSN_TYPE_STANDBY_WRITE || lsnType === WAIT_LSN_TYPE_STANDBY_FLUSH) && RecoveryInProgress() && lsn > GetCurrentLSNForWaitType(lsnType)) {
    const locktag = LOCKTAG.alloc();
    if (GetAnyGrantedHeavyweightLock(locktag)) {
      const locktagbuf = new StringInfoData();
      initStringInfo(locktagbuf);
      DescribeLockTag(locktagbuf, locktag);
      throw ereport(21, $c, 227, 'ExecWaitStmt')(errcode(325), errmsg("cannot wait for a standby LSN while holding locks"), errdetail("This session holds a lock on %s, which could make recovery wait for this session while this session waits for recovery.", locktagbuf.data), errhint("Release the locks, or execute WAIT before acquiring them."));
    }
  }
  // Now wait for the LSN
  waitLSNResult = WaitForLSN(lsnType, lsn, timeout[0]);
  // Process the result of WaitForLSN().  Throw appropriate error if needed.
  switch (waitLSNResult) {
    case WAIT_LSN_RESULT_SUCCESS:
      // Nothing to do on success
      result = $("success");
      break;
    case WAIT_LSN_RESULT_TIMEOUT:
      if (throw_) {
        const currentLSN: XLogRecPtr = GetCurrentLSNForWaitType(lsnType);
        switch (lsnType) {
          case WAIT_LSN_TYPE_STANDBY_REPLAY:
            throw ereport(21, $c, 257, 'ExecWaitStmt')(errcode(67371461), errmsg("timed out while waiting for target LSN %X/%08X to be replayed; current standby_replay LSN %X/%08X", shr64(lsn, 32) >>> 0, lsn >>> 0, shr64(currentLSN, 32) >>> 0, currentLSN >>> 0));
            break;
          case WAIT_LSN_TYPE_STANDBY_WRITE:
            throw ereport(21, $c, 265, 'ExecWaitStmt')(errcode(67371461), errmsg("timed out while waiting for target LSN %X/%08X to be written; current standby_write LSN %X/%08X", shr64(lsn, 32) >>> 0, lsn >>> 0, shr64(currentLSN, 32) >>> 0, currentLSN >>> 0));
            break;
          case WAIT_LSN_TYPE_STANDBY_FLUSH:
            throw ereport(21, $c, 273, 'ExecWaitStmt')(errcode(67371461), errmsg("timed out while waiting for target LSN %X/%08X to be flushed; current standby_flush LSN %X/%08X", shr64(lsn, 32) >>> 0, lsn >>> 0, shr64(currentLSN, 32) >>> 0, currentLSN >>> 0));
            break;
          case WAIT_LSN_TYPE_PRIMARY_FLUSH:
            throw ereport(21, $c, 281, 'ExecWaitStmt')(errcode(67371461), errmsg("timed out while waiting for target LSN %X/%08X to be flushed; current primary_flush LSN %X/%08X", shr64(lsn, 32) >>> 0, lsn >>> 0, shr64(currentLSN, 32) >>> 0, currentLSN >>> 0));
            break;
          default:
            throw elog(21, $c, 289, 'ExecWaitStmt')("unexpected wait LSN type %d", lsnType);
        }
      } else {
        result = $("timeout");
      }
      break;
    case WAIT_LSN_RESULT_NOT_IN_RECOVERY:
      if (throw_) {
        if (PromoteIsTriggered()) {
          const currentLSN: XLogRecPtr = GetCurrentLSNForWaitType(lsnType);
          switch (lsnType) {
            case WAIT_LSN_TYPE_STANDBY_REPLAY:
              throw ereport(21, $c, 306, 'ExecWaitStmt')(errcode(325), errmsg("recovery is not in progress"), errdetail("Recovery ended before target LSN %X/%08X was replayed; last standby_replay LSN %X/%08X.", shr64(lsn, 32) >>> 0, lsn >>> 0, shr64(currentLSN, 32) >>> 0, currentLSN >>> 0));
              break;
            case WAIT_LSN_TYPE_STANDBY_WRITE:
              throw ereport(21, $c, 315, 'ExecWaitStmt')(errcode(325), errmsg("recovery is not in progress"), errdetail("Recovery ended before target LSN %X/%08X was written; last standby_write LSN %X/%08X.", shr64(lsn, 32) >>> 0, lsn >>> 0, shr64(currentLSN, 32) >>> 0, currentLSN >>> 0));
              break;
            case WAIT_LSN_TYPE_STANDBY_FLUSH:
              throw ereport(21, $c, 324, 'ExecWaitStmt')(errcode(325), errmsg("recovery is not in progress"), errdetail("Recovery ended before target LSN %X/%08X was flushed; last standby_flush LSN %X/%08X.", shr64(lsn, 32) >>> 0, lsn >>> 0, shr64(currentLSN, 32) >>> 0, currentLSN >>> 0));
              break;
            default:
              throw elog(21, $c, 333, 'ExecWaitStmt')("unexpected wait LSN type %d", lsnType);
          }
        } else {
          switch (lsnType) {
            case WAIT_LSN_TYPE_STANDBY_REPLAY:
              throw ereport(21, $c, 341, 'ExecWaitStmt')(errcode(325), errmsg("recovery is not in progress"), errhint("Waiting for the %s LSN can only be executed during recovery.", "standby_replay"));
              break;
            case WAIT_LSN_TYPE_STANDBY_WRITE:
              throw ereport(21, $c, 348, 'ExecWaitStmt')(errcode(325), errmsg("recovery is not in progress"), errhint("Waiting for the %s LSN can only be executed during recovery.", "standby_write"));
              break;
            case WAIT_LSN_TYPE_STANDBY_FLUSH:
              throw ereport(21, $c, 355, 'ExecWaitStmt')(errcode(325), errmsg("recovery is not in progress"), errhint("Waiting for the %s LSN can only be executed during recovery.", "standby_flush"));
              break;
            default:
              throw elog(21, $c, 362, 'ExecWaitStmt')("unexpected wait LSN type %d", lsnType);
          }
        }
      } else {
        result = $("not in recovery");
      }
      break;
  }
  // need a tuple descriptor representing a single TEXT column
  tupdesc = WaitStmtResultDesc(stmt);
  // prepare for projection of tuples
  tstate = begin_tup_output_tupdesc(dest, tupdesc, TTSOpsVirtual);
  // Send it
  {
    const values_ = newArray<Datum>(1, 0);
    values_[0] = cstring_to_text(result) ?? 0;
    const isnull_ = newArray(1, false);
    isnull_[0] = false;
    do_tup_output(tstate, values_, isnull_);
    pfree(DatumGetPointer(values_[0]));
  }
  end_tup_output(tstate);
}

export function WaitStmtResultDesc(stmt: WaitStmt): TupleDescData {
  let tupdesc: TupleDescData = null;
  // Need a tuple descriptor representing a single TEXT column.
  //
  // We use TupleDescInitBuiltinEntry instead of TupleDescInitEntry to avoid
  // syscache access. This is important because WaitStmtResultDesc may be
  // called after snapshots have been released, and we must not re-establish
  // a catalog snapshot which could cause recovery conflicts on a standby.
  tupdesc = CreateTemplateTupleDesc(1);
  TupleDescInitBuiltinEntry(tupdesc, 1, $("status"), TEXTOID, -1, 0);
  TupleDescFinalize(tupdesc);
  return tupdesc;
}
