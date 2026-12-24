

/**
 * Checksum state 0 is used for when data checksums are disabled (OFF), and
 * PG_DATA_CHECKSUM_VERSION defines that data checksums are enabled. New
 * states must be added at the end.
 */

export type ChecksumStateType = number;
export const PG_DATA_CHECKSUM_OFF: number = 0;
export const PG_DATA_CHECKSUM_VERSION: number = 1;
