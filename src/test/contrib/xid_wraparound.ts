// xid_wraparound.c
//   Utilities for testing XID wraparound
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/test/modules/xid_wraparound/xid_wraparound.c
import { GetNewTransactionId, ReadNextFullTransactionId, TransamVariables } from '../../backend/access/transam/varsup.ts';
import { GetTopTransactionId } from '../../backend/access/transam/xact.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../backend/storage/lmgr/lwlock.ts';
import { MyProc } from '../../backend/storage/lmgr/proc.ts';
import { FullTransactionId } from '../../include/access/transam.ts';
import { FullTransactionIdFromEpochAndXid } from '../../include/access/transam.inline.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { LWLockPadded, LW_EXCLUSIVE } from '../../include/storage/lwlock.ts';
import { UINT32_MAX } from '../../include/system.ts';
import { DatumGetFullTransactionId, FullTransactionIdGetDatum } from '../../include/utils/xid8.inline.ts';
import { Datum, charArray, setPlain, struct } from '../../runtime/c.ts';
import { DatumGetInt64 } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';

export const REPORT_INTERVAL = 10000000;
export const COMMIT_TS_XACTS_PER_PAGE = 819;
export const SUBTRANS_XACTS_PER_PAGE = 2048;
export const CLOG_XACTS_PER_PAGE = 32768;

/** For error reports. */
const $c = 'xid_wraparound.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

/** Consume the specified number of XIDs. */
let pg_finfo_consume_xids$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_consume_xids(): Pg_finfo_record {
  return pg_finfo_consume_xids$my_finfo;
}

export function consume_xids(fcinfo: FunctionCallInfoBaseData): Datum {
  const nxids: bigint = DatumGetInt64(fcinfo.args[0].value);
  if (nxids < 0n) {
    throw elog(21, $c, 38, 'consume_xids')("invalid nxids argument: %ld", nxids);
  }
  let lastxid = FullTransactionId.alloc();
  if (nxids === 0n) {
    setPlain(lastxid, ReadNextFullTransactionId(), 8);
  } else {
    setPlain(lastxid, consume_xids_common(FullTransactionIdFromEpochAndXid(0, 0), BigInt.asUintN(64, nxids)), 8);
  }
  return FullTransactionIdGetDatum(setPlain(FullTransactionId.alloc(), lastxid, 8));
}

/** Consume XIDs, up to the given XID. */
let pg_finfo_consume_xids_until$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_consume_xids_until(): Pg_finfo_record {
  return pg_finfo_consume_xids_until$my_finfo;
}

export function consume_xids_until(fcinfo: FunctionCallInfoBaseData): Datum {
  const targetxid = DatumGetFullTransactionId(fcinfo.args[0].value);
  if (!(targetxid.value >= FullTransactionIdFromEpochAndXid(0, 3).value)) {
    throw elog(21, $c, 59, 'consume_xids_until')("targetxid %lu is not normal", targetxid.value);
  }
  let lastxid = FullTransactionId.alloc();
  setPlain(lastxid, consume_xids_common(setPlain(FullTransactionId.alloc(), targetxid, 8), 0n), 8);
  return FullTransactionIdGetDatum(setPlain(FullTransactionId.alloc(), lastxid, 8));
}

/** Common functionality between the two public functions. */
export function consume_xids_common(untilxid: FullTransactionId, nxids: bigint): FullTransactionId {
  let last_reported_at: bigint = 0n;
  let consumed: bigint = 0n;
  let lastxid = FullTransactionId.alloc();
  // Print a NOTICE every REPORT_INTERVAL xids
  // initialize 'lastxid' with the system's current next XID
  setPlain(lastxid, ReadNextFullTransactionId(), 8);
  // We consume XIDs by calling GetNewTransactionId(true), which marks the
  // consumed XIDs as subtransactions of the current top-level transaction.
  // For that to work, this transaction must have a top-level XID.
  //
  // GetNewTransactionId registers them in the subxid cache in PGPROC, until
  // the cache overflows, but beyond that, we don't keep track of the
  // consumed XIDs.
  GetTopTransactionId();
  for (;;) {
    let xids_left: bigint = 0n;
    CHECK_FOR_INTERRUPTS();
    // How many XIDs do we have left to consume?
    if (nxids > 0n) {
      if (consumed >= nxids) {
        break;
      }
      xids_left = BigInt.asUintN(64, nxids - consumed);
    } else {
      if (lastxid.value >= untilxid.value) {
        break;
      }
      xids_left = BigInt.asUintN(64, untilxid.value - lastxid.value);
    }
    // If we still have plenty of XIDs to consume, try to take a shortcut
    // and bump up the nextXid counter directly.
    if (xids_left > 2000n && BigInt.asUintN(64, consumed - last_reported_at) < 10000000n && MyProc.$m.getBool(MyProc.$o + 69 /* subxidStatus.overflowed */)) {
      const consumed_by_shortcut: bigint = consume_xids_shortcut();
      if (consumed_by_shortcut > 0n) {
        consumed = BigInt.asUintN(64, consumed + BigInt.asUintN(64, consumed_by_shortcut));
        continue;
      }
    }
    // Slow path: Call GetNewTransactionId to allocate a new XID.
    setPlain(lastxid, GetNewTransactionId(true), 8);
    consumed++;
    // Report progress
    if (BigInt.asUintN(64, consumed - last_reported_at) >= 10000000n) {
      if (nxids > 0n) {
        elog(18, $c, 139, 'consume_xids_common')?.("consumed %lu / %lu XIDs, latest %u:%u", consumed, nxids, Number(BigInt.asUintN(32, lastxid.value >> 32n)), Number(BigInt.asUintN(32, lastxid.value)));
      } else {
        elog(18, $c, 144, 'consume_xids_common')?.("consumed up to %u:%u / %u:%u", Number(BigInt.asUintN(32, lastxid.value >> 32n)), Number(BigInt.asUintN(32, lastxid.value)), Number(BigInt.asUintN(32, untilxid.value >> 32n)), Number(BigInt.asUintN(32, untilxid.value)));
      }
      last_reported_at = consumed;
    }
  }
  return lastxid;
}

// These constants copied from .c files, because they're private.

/**
 * All the interesting action in GetNewTransactionId happens when we extend
 * the SLRUs, or at the uint32 wraparound. If the nextXid counter is not close
 * to any of those interesting values, take a shortcut and bump nextXID
 * directly, close to the next "interesting" value.
 */
export function XidSkip(fullxid: FullTransactionId): number {
  const low: number = Number(BigInt.asUintN(32, fullxid.value));
  let rem: number = 0;
  let distance: number = 0;
  if (low < 5 || low >= (UINT32_MAX - 5) >>> 0) {
    return 0;
  }
  distance = (((UINT32_MAX - 5) >>> 0) - low) >>> 0;
  rem = low % COMMIT_TS_XACTS_PER_PAGE;
  if (rem === 0) {
    return 0;
  }
  distance = distance < (819 - rem) >>> 0 ? distance : (819 - rem) >>> 0;
  rem = low % SUBTRANS_XACTS_PER_PAGE >>> 0;
  if (rem === 0) {
    return 0;
  }
  distance = (distance < 2048 - rem ? distance : 2048 - rem) >>> 0;
  rem = low % CLOG_XACTS_PER_PAGE;
  if (rem === 0) {
    return 0;
  }
  distance = distance < (32768 - rem) >>> 0 ? distance : (32768 - rem) >>> 0;
  return distance;
}

export function consume_xids_shortcut(): bigint {
  let consumed: number = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 3).lock, LW_EXCLUSIVE);
  let nextXid = FullTransactionId.alloc();
  setPlain(nextXid, TransamVariables.nextXid, 8);
  // Go slow near the "interesting values". The interesting zones include 5
  // transactions before and after SLRU page switches.
  consumed = XidSkip(setPlain(FullTransactionId.alloc(), nextXid, 8));
  if (consumed > 0) {
    TransamVariables.$m.setU64(TransamVariables.$o + 8 /* nextXid.value */, BigInt.asUintN(64, TransamVariables.$m.getU64(TransamVariables.$o + 8 /* nextXid.value */) + BigInt(consumed)));
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 3).lock);
  return BigInt(consumed);
}
