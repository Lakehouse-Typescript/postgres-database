

/**
 * Defines the direction for scanning a table or an index.  Scans are never
 * invoked using NoMovementScanDirection.  For convenience, we use the values
 * -1 and 1 for backward and forward scans.  This allows us to perform a few
 * mathematical tricks such as what is done in ScanDirectionCombine.
 */

export const BackwardScanDirection: number = -1;
export const NoMovementScanDirection: number = 0;
export const ForwardScanDirection: number = 1;
export type ScanDirection = number;
