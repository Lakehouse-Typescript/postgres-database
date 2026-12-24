// regress_injection.c
//   Functions supporting test-specific subject matter.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/test/modules/injection_points/regress_injection.c
import { table_close, table_open } from '../../backend/access/table/table.ts';
import { ReadNextFullTransactionId } from '../../backend/access/transam/varsup.ts';
import { autovacuum_start_daemon } from '../../backend/postmaster/autovacuum.ts';
import { GetOldestNonRemovableTransactionId } from '../../backend/storage/ipc/procarray.ts';
import { pstrdup } from '../../backend/utils/mmgr/mcxt.ts';
import { FullTransactionId } from '../../include/access/transam.ts';
import { FullTransactionIdFromAllowableAt } from '../../include/access/transam.inline.ts';
import { Pg_finfo_record } from '../../include/fmgr.ts';
import { AccessShareLock } from '../../include/storage/lockdefs.ts';
import { FullTransactionIdGetDatum } from '../../include/utils/xid8.inline.ts';
import { Datum, Ptr, setPlain, struct, toBytes } from '../../runtime/c.ts';
import { DatumGetObjectId } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { strchr } from '../../runtime/libc.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { TransactionId } from '../../include/c.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { LogicalRepRelation } from '../../include/replication/logicalproto.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'regress_injection.c';

/**
 * Pretend that the publisher asked for a different target relation than it
 * really did, so that relations which must never be replication targets can
 * be reached.  The private data is the new qualified name, as
 * "nspname.relname".
 */
export function logicalrep_relation_redirect(name: Ptr, private_data: any, arg: any): void {
  const rel: LogicalRepRelation = arg;
  const target: Ptr = pstrdup(toBytes(private_data));
  const sep: Ptr = strchr(target, 46 /* '.' */);
  if (sep === null) {
    throw elog(21, $c, 45, 'logicalrep_relation_redirect')("malformed target relation \"%s\"", target);
  }
  sep.$m.i8[sep.$o] = 0 /* \x0 */;
  rel.nspname = target;
  rel.relname = sep.$add(1);
}

/**
 * removable_cutoff - for syscache-update-pruned.spec
 *
 * Wrapper around GetOldestNonRemovableTransactionId().  In general, this can
 * move backward.  runningcheck=false isolation tests can reasonably prevent
 * that.  For the causes of backward movement, see
 * postgr.es/m/CAEze2Wj%2BV0kTx86xB_YbyaqTr5hnE_igdWAwuhSyjXBYscf5-Q%40mail.gmail.com
 * and the header comment for ComputeXidHorizons().  One can assume this
 * doesn't move backward if one (a) passes a shared catalog as the argument
 * and (b) arranges for concurrent activity not to reach AbortTransaction().
 * Non-runningcheck tests can control most concurrent activity, except
 * autovacuum and the isolationtester control connection.  AbortTransaction()
 * in those would justify test failure.  Seeing autoanalyze can allocate an
 * XID in any database, (a) ensures we'll consistently not ignore those XIDs.
 */
let pg_finfo_removable_cutoff$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_removable_cutoff(): Pg_finfo_record {
  return pg_finfo_removable_cutoff$my_finfo;
}

export function removable_cutoff(fcinfo: FunctionCallInfoBaseData): Datum {
  let rel: RelationData = null;
  let xid: TransactionId = 0;
  // could take other relkinds callee takes, but we've not yet needed it
  if (!fcinfo.args[0].isnull) {
    rel = table_open(DatumGetObjectId(fcinfo.args[0].value), AccessShareLock);
  }
  if (rel !== null && !rel.rd_rel.relisshared && autovacuum_start_daemon) {
    elog(19, $c, 81, 'removable_cutoff')?.("removable_cutoff(non-shared-rel) can move backward under autovacuum=on");
  }
  let next_fxid = FullTransactionId.alloc();
  // No lock or snapshot necessarily prevents oldestXid from advancing past
  // "xid" while this function runs.  That concerns us only in that we must
  // not ascribe "xid" to the wrong epoch.  (That may never arise in
  // isolation testing, but let's set a good example.)  As a crude solution,
  // retry until nextXid doesn't change.
  setPlain(next_fxid, ReadNextFullTransactionId(), 8);
  let next_fxid_before = FullTransactionId.alloc();
  do {
    CHECK_FOR_INTERRUPTS();
    setPlain(next_fxid_before, next_fxid, 8);
    xid = GetOldestNonRemovableTransactionId(rel);
    setPlain(next_fxid, ReadNextFullTransactionId(), 8);
  } while (next_fxid.value !== next_fxid_before.value);
  if (rel) {
    table_close(rel, AccessShareLock);
  }
  return FullTransactionIdGetDatum(FullTransactionIdFromAllowableAt(setPlain(FullTransactionId.alloc(), next_fxid, 8), xid));
}
