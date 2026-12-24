import type { MultiXactId } from '../c.ts';

/**
 * Decide which of two MultiXactIds is earlier.
 *
 * XXX do we need to do something special for InvalidMultiXactId?
 * (Doesn't look like it.)
 */
export function MultiXactIdPrecedes(multi1: MultiXactId, multi2: MultiXactId): boolean {
  const diff: number = (multi1 - multi2) >>> 0 | 0;
  return diff < 0;
}

/**
 * MultiXactIdPrecedesOrEquals -- is multi1 logically <= multi2?
 *
 * XXX do we need to do something special for InvalidMultiXactId?
 * (Doesn't look like it.)
 */
export function MultiXactIdPrecedesOrEquals(multi1: MultiXactId, multi2: MultiXactId): boolean {
  const diff: number = (multi1 - multi2) >>> 0 | 0;
  return diff <= 0;
}
