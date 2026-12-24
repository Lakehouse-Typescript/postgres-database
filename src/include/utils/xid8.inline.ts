import { FullTransactionIdFromU64 } from '../access/transam.inline.ts';
import { Datum } from '../../runtime/c.ts';
import { DatumGetUInt64, UInt64GetDatum } from '../../runtime/datum.ts';
import type { FullTransactionId } from '../access/transam.ts';

export function DatumGetFullTransactionId(X: Datum): FullTransactionId {
  return FullTransactionIdFromU64(DatumGetUInt64(X));
}

export function FullTransactionIdGetDatum(X: FullTransactionId): Datum {
  return UInt64GetDatum(X.value);
}
