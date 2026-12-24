import { ReadNextFullTransactionId } from '../../backend/access/transam/varsup.ts';
import { FirstNormalTransactionId, FullTransactionId } from './transam.ts';
import { setPlain } from '../../runtime/c.ts';
import type { TransactionId } from '../c.ts';

export function FullTransactionIdFromEpochAndXid(epoch: number, xid: TransactionId): FullTransactionId {
  const result = FullTransactionId.alloc();
  result.value = BigInt.asUintN(64, BigInt(epoch) << 32n) | BigInt(xid);
  return result;
}

export function FullTransactionIdFromU64(value: bigint): FullTransactionId {
  const result = FullTransactionId.alloc();
  result.value = value;
  return result;
}

/**
 * Retreat a FullTransactionId variable, stepping over xids that would appear
 * to be special only when viewed as 32bit XIDs.
 */
export function FullTransactionIdRetreat(dest: FullTransactionId): void {
  dest.value--;
  if (dest.value < FullTransactionIdFromEpochAndXid(0, 3).value) {
    return;
  }
  while (Number(BigInt.asUintN(32, dest.value)) < FirstNormalTransactionId) {
    dest.value--;
  }
}

/**
 * Advance a FullTransactionId variable, stepping over xids that would appear
 * to be special only when viewed as 32bit XIDs.
 */
export function FullTransactionIdAdvance(dest: FullTransactionId): void {
  dest.value++;
  if (dest.value < FullTransactionIdFromEpochAndXid(0, 3).value) {
    return;
  }
  while (Number(BigInt.asUintN(32, dest.value)) < FirstNormalTransactionId) {
    dest.value++;
  }
}

/** TransactionIdPrecedes --- is id1 logically < id2? */
export function TransactionIdPrecedes(id1: TransactionId, id2: TransactionId): boolean {
  let diff: number = 0;
  if (!(id1 >= 3) || !(id2 >= 3)) {
    return id1 < id2;
  }
  diff = (id1 - id2) >>> 0 | 0;
  return diff < 0;
}

/** TransactionIdPrecedesOrEquals --- is id1 logically <= id2? */
export function TransactionIdPrecedesOrEquals(id1: TransactionId, id2: TransactionId): boolean {
  let diff: number = 0;
  if (!(id1 >= 3) || !(id2 >= 3)) {
    return id1 <= id2;
  }
  diff = (id1 - id2) >>> 0 | 0;
  return diff <= 0;
}

/** TransactionIdFollows --- is id1 logically > id2? */
export function TransactionIdFollows(id1: TransactionId, id2: TransactionId): boolean {
  let diff: number = 0;
  if (!(id1 >= 3) || !(id2 >= 3)) {
    return id1 > id2;
  }
  diff = (id1 - id2) >>> 0 | 0;
  return diff > 0;
}

/** TransactionIdFollowsOrEquals --- is id1 logically >= id2? */
export function TransactionIdFollowsOrEquals(id1: TransactionId, id2: TransactionId): boolean {
  let diff: number = 0;
  if (!(id1 >= 3) || !(id2 >= 3)) {
    return id1 >= id2;
  }
  diff = (id1 - id2) >>> 0 | 0;
  return diff >= 0;
}

/** For callers that just need the XID part of the next transaction ID. */
export function ReadNextTransactionId(): TransactionId {
  return Number(BigInt.asUintN(32, ReadNextFullTransactionId().value));
}

/** return the older of the two IDs */
export function TransactionIdOlder(a: TransactionId, b: TransactionId): TransactionId {
  if (a === 0) {
    return b;
  }
  if (b === 0) {
    return a;
  }
  if (TransactionIdPrecedes(a, b)) {
    return a;
  }
  return b;
}

/** return the newer of the two IDs */
export function FullTransactionIdNewer(a: FullTransactionId, b: FullTransactionId): FullTransactionId {
  if (!(Number(BigInt.asUintN(32, a.value)) !== 0)) {
    return setPlain(FullTransactionId.alloc(), b, 8);
  }
  if (!(Number(BigInt.asUintN(32, b.value)) !== 0)) {
    return setPlain(FullTransactionId.alloc(), a, 8);
  }
  if (a.value > b.value) {
    return setPlain(FullTransactionId.alloc(), a, 8);
  }
  return setPlain(FullTransactionId.alloc(), b, 8);
}

/**
 * Compute FullTransactionId for the given TransactionId, assuming xid was
 * between [oldestXid, nextXid] at the time when TransamVariables->nextXid was
 * nextFullXid.  When adding calls, evaluate what prevents xid from preceding
 * oldestXid if SetTransactionIdLimit() runs between the collection of xid and
 * the collection of nextFullXid.
 */
export function FullTransactionIdFromAllowableAt(nextFullXid: FullTransactionId, xid: TransactionId): FullTransactionId {
  let epoch: number = 0;
  if (!(xid >= 3)) {
    return FullTransactionIdFromEpochAndXid(0, xid);
  }
  epoch = Number(BigInt.asUintN(32, nextFullXid.value >> 32n));
  if (xid > Number(BigInt.asUintN(32, nextFullXid.value))) {
    epoch = (epoch - 1) >>> 0;
  }
  return FullTransactionIdFromEpochAndXid(epoch, xid);
}
