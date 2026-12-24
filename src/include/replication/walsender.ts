

/** What to do with a snapshot in create replication slot command. */

export const CRS_EXPORT_SNAPSHOT: number = 0;
export const CRS_NOEXPORT_SNAPSHOT: number = 1;
export const CRS_USE_SNAPSHOT: number = 2;
export type CRSSnapshotAction = number;
