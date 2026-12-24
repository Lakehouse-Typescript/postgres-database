

/**
 * CompareType - fundamental semantics of certain operators
 *
 * These enum symbols represent the fundamental semantics of certain operators
 * that the system needs to have some hardcoded knowledge about.  (For
 * example, RowCompareExpr needs to know which operators can be determined to
 * act like =, <>, <, etc.)  Index access methods map (some of) strategy
 * numbers to these values so that the system can know about the meaning of
 * (some of) the operators without needing hardcoded knowledge of index AM's
 * strategy numbering.
 *
 * XXX Currently, this mapping is not fully developed and most values are
 * chosen to match btree strategy numbers, which is not going to work very
 * well for other access methods.
 */

export const COMPARE_INVALID: number = 0;
export const COMPARE_LT: number = 1;
export const COMPARE_LE: number = 2;
export const COMPARE_EQ: number = 3;
export const COMPARE_GE: number = 4;
export const COMPARE_GT: number = 5;
export const COMPARE_NE: number = 6;
export const COMPARE_OVERLAP: number = 7;
export const COMPARE_CONTAINED_BY: number = 8;
export type CompareType = number;
