import { FreeTupleDesc } from '../../backend/access/common/tupdesc.ts';
import { tuplestore_end } from '../../backend/utils/sort/tuplestore.ts';
import { pfree } from '../../runtime/memory.ts';
import type { WalRcvExecResult } from './walreceiver.ts';

export function walrcv_clear_result(walres: WalRcvExecResult): void {
  if (walres === null) {
    return;
  }
  if (walres.err) {
    pfree(walres.err);
  }
  if (walres.tuplestore) {
    tuplestore_end(walres.tuplestore);
  }
  if (walres.tupledesc) {
    FreeTupleDesc(walres.tupledesc);
  }
  pfree(walres);
}
