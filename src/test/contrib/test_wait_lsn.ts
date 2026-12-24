// test_wait_lsn.c
//   Test support for WAIT FOR LSN.
//
// Copyright (c) 2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_wait_lsn/test_wait_lsn.c
import { WaitLSNWakeup, waitLSNState } from '../../backend/access/transam/xlogwait.ts';
import { BackendPidGetProcWithLock } from '../../backend/storage/ipc/procarray.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../backend/storage/lmgr/lwlock.ts';
import { ProcGlobal } from '../../backend/storage/lmgr/proc.ts';
import { text_to_cstring } from '../../backend/utils/adt/varlena.ts';
import { errcode, errmsg } from '../../backend/utils/error/elog.ts';
import { pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { WAIT_LSN_TYPE_PRIMARY_FLUSH, WAIT_LSN_TYPE_STANDBY_FLUSH, WAIT_LSN_TYPE_STANDBY_REPLAY, WAIT_LSN_TYPE_STANDBY_WRITE, WaitLSNProcInfo } from '../../include/access/xlogwait.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { LWLockPadded, LW_SHARED } from '../../include/storage/lwlock.ts';
import { DatumGetLSN } from '../../include/utils/pg_lsn.inline.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Datum, Ptr, charArray, struct } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetInt32, DatumGetPointer } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import type { XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { WaitLSNType } from '../../include/access/xlogwait.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { PGPROC } from '../../include/storage/proc.ts';
import type { ProcNumber } from '../../include/storage/procnumber.ts';

/** For error reports. */
const $c = 'test_wait_lsn.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_test_wait_lsn_wakeup$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_wait_lsn_wakeup(): Pg_finfo_record {
  return pg_finfo_test_wait_lsn_wakeup$my_finfo;
}

let pg_finfo_test_wait_lsn_waiter_is_registered$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_wait_lsn_waiter_is_registered(): Pg_finfo_record {
  return pg_finfo_test_wait_lsn_waiter_is_registered$my_finfo;
}

export function parse_wait_lsn_type(mode_text: Ptr): WaitLSNType {
  const mode: Ptr = text_to_cstring(mode_text);
  let lsn_type: WaitLSNType = 0;
  if (pg_strcasecmp(mode, $("standby_replay")) === 0) {
    lsn_type = WAIT_LSN_TYPE_STANDBY_REPLAY;
  } else if (pg_strcasecmp(mode, $("standby_write")) === 0) {
    lsn_type = WAIT_LSN_TYPE_STANDBY_WRITE;
  } else if (pg_strcasecmp(mode, $("standby_flush")) === 0) {
    lsn_type = WAIT_LSN_TYPE_STANDBY_FLUSH;
  } else if (pg_strcasecmp(mode, $("primary_flush")) === 0) {
    lsn_type = WAIT_LSN_TYPE_PRIMARY_FLUSH;
  } else {
    throw ereport(21, $c, 43, 'parse_wait_lsn_type')(errcode(50856066), errmsg("unrecognized WAIT FOR LSN mode \"%s\"", mode));
  }
  pfree(mode);
  return lsn_type;
}

/**
 * Wake all waiters of the supplied type through the supplied LSN without
 * advancing the underlying WAL position.
 */
export function test_wait_lsn_wakeup(fcinfo: FunctionCallInfoBaseData): Datum {
  const lsn_type: WaitLSNType = parse_wait_lsn_type(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const upto_lsn: XLogRecPtr = DatumGetLSN(fcinfo.args[1].value);
  WaitLSNWakeup(lsn_type, upto_lsn);
  return 0;
}

/**
 * Check whether the backend with the supplied PID is registered for the
 * supplied mode and target.  ProcArrayLock stabilizes the PID mapping, while
 * WaitLSNLock protects the registration state.
 */
export function test_wait_lsn_waiter_is_registered(fcinfo: FunctionCallInfoBaseData): Datum {
  const pid: number = DatumGetInt32(fcinfo.args[0].value);
  const lsn_type: WaitLSNType = parse_wait_lsn_type(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value)));
  const target_lsn: XLogRecPtr = DatumGetLSN(fcinfo.args[2].value);
  let registered: boolean = false;
  let proc: PGPROC = null;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 4).lock, LW_SHARED);
  proc = BackendPidGetProcWithLock(pid);
  if (proc !== null) {
    const procno: ProcNumber = (proc.$o - ProcGlobal.allProcs.$o) / 896 | 0;
    const proc_info: WaitLSNProcInfo = WaitLSNProcInfo.at(waitLSNState.procInfos, procno);
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 54).lock, LW_SHARED);
    registered = proc_info.inHeap && proc_info.procno === procno && proc_info.lsnType === lsn_type && proc_info.waitLSN === target_lsn;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 54).lock);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 4).lock);
  return BoolGetDatum(registered);
}
