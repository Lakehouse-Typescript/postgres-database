// test_copy_callbacks.c
//   Code for testing COPY callbacks.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/test/modules/test_copy_callbacks/test_copy_callbacks.c
import { table_close, table_open } from '../../backend/access/table/table.ts';
import { BeginCopyTo, DoCopyTo, EndCopyTo } from '../../backend/commands/copyto.ts';
import { errmsg } from '../../backend/utils/error/elog.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { AccessShareLock, NoLock } from '../../include/storage/lockdefs.ts';
import { Datum, charArray, struct, toBytes } from '../../runtime/c.ts';
import { DatumGetObjectId } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import type { CopyToStateData } from '../../backend/commands/copyto.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'test_copy_callbacks.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

export function to_cb(data: any, len: number): void {
  ereport(18, $c, 27, 'to_cb')?.(errmsg("COPY TO callback called with data \"%s\" and length %d", toBytes(data), len));
}

let pg_finfo_test_copy_to_callback$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_copy_to_callback(): Pg_finfo_record {
  return pg_finfo_test_copy_to_callback$my_finfo;
}

export function test_copy_to_callback(fcinfo: FunctionCallInfoBaseData): Datum {
  const rel: RelationData = table_open(DatumGetObjectId(fcinfo.args[0].value), AccessShareLock);
  let cstate: CopyToStateData = null;
  let processed: bigint = 0n;
  cstate = BeginCopyTo(null, rel, null, rel.rd_id, null, false, to_cb, null, null);
  processed = BigInt.asIntN(64, DoCopyTo(cstate));
  EndCopyTo(cstate);
  ereport(18, $c, 45, 'test_copy_to_callback')?.(errmsg("COPY TO callback has processed %ld rows", processed));
  table_close(rel, NoLock);
  return 0;
}
