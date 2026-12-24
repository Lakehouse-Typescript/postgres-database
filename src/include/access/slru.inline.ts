import { LWLockPadded } from '../storage/lwlock.ts';
import type { SlruDesc } from './slru.ts';
import type { LWLock } from '../storage/lwlock.ts';

/**
 * Get the SLRU bank lock for the given pageno.
 *
 * This lock needs to be acquired to access the slru buffer slots in the
 * respective bank.
 */
export function SimpleLruGetBankLock(ctl: SlruDesc, pageno: bigint): LWLock {
  let bankno: number = 0;
  bankno = Number(BigInt.asIntN(32, pageno % BigInt(ctl.nbanks)));
  return LWLockPadded.at(ctl.shared.bank_locks, bankno).lock;
}
