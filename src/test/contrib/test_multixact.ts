// test_multixact.c
//   Support code for multixact testing
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/test/modules/test_slru/test_multixact.c
import { AtEOXact_MultiXact, GetMultiXactIdMembers, MultiXactIdCreate, MultiXactIdSetOldestMember } from '../../backend/access/transam/multixact.ts';
import { GetCurrentTransactionId } from '../../backend/access/transam/xact.ts';
import { MultiXactStatusForShare, MultiXactStatusUpdate } from '../../include/access/multixact.ts';
import { Pg_finfo_record } from '../../include/fmgr.ts';
import { Arr, Datum, struct } from '../../runtime/c.ts';
import { DatumGetTransactionId, TransactionIdGetDatum } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import type { MultiXactMember } from '../../include/access/multixact.ts';
import type { MultiXactId } from '../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';

/** For error reports. */
const $c = 'test_multixact.c';

let pg_finfo_test_create_multixact$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_create_multixact(): Pg_finfo_record {
  return pg_finfo_test_create_multixact$my_finfo;
}

let pg_finfo_test_read_multixact$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_read_multixact(): Pg_finfo_record {
  return pg_finfo_test_read_multixact$my_finfo;
}

/** Produces multixact with 2 current xids */
export function test_create_multixact(fcinfo: FunctionCallInfoBaseData): Datum {
  let id: MultiXactId = 0;
  MultiXactIdSetOldestMember();
  id = MultiXactIdCreate(GetCurrentTransactionId(), MultiXactStatusUpdate, GetCurrentTransactionId(), MultiXactStatusForShare);
  return TransactionIdGetDatum(id);
}

/** Reads given multixact.  Discards local cache to make a real read. */
export function test_read_multixact(fcinfo: FunctionCallInfoBaseData): Datum {
  const id: MultiXactId = DatumGetTransactionId(fcinfo.args[0].value);
  const members = [null] as Arr<MultiXactMember>;
  // discard caches
  AtEOXact_MultiXact();
  if (GetMultiXactIdMembers(id, members, false, false) === -1) {
    throw elog(21, $c, 51, 'test_read_multixact')("MultiXactId not found");
  }
  return 0;
}
