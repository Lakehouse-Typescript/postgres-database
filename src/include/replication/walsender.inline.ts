import { WalSndWakeup, max_wal_senders, set_wake_wal_senders, wake_wal_senders } from '../../backend/replication/walsender.ts';

/** wakeup walsenders if there is work to be done */
export function WalSndWakeupProcessRequests(physical: boolean, logical: boolean): void {
  if (wake_wal_senders) {
    set_wake_wal_senders(false);
    if (max_wal_senders > 0) {
      WalSndWakeup(physical, logical);
    }
  }
}
