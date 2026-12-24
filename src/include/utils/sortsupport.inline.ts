import { Datum } from '../../runtime/c.ts';
import type { SortSupportData } from './sortsupport.ts';

/**
 * Apply a sort comparator function and return a 3-way comparison result.
 * This takes care of handling reverse-sort and NULLs-ordering properly.
 */
export function ApplySortComparator(datum1: Datum, isNull1: boolean, datum2: Datum, isNull2: boolean, ssup: SortSupportData): number {
  let compare: number = 0;
  if (isNull1) {
    if (isNull2) {
      compare = 0;
    } else if (ssup.ssup_nulls_first) {
      compare = -1;
    } else {
      compare = 1;
    }
  } else if (isNull2) {
    if (ssup.ssup_nulls_first) {
      compare = 1;
    } else {
      compare = -1;
    }
  } else {
    compare = ssup.comparator(datum1, datum2, ssup);
    if (ssup.ssup_reverse) {
      compare = compare < 0 ? 1 : -compare;
    }
  }
  return compare;
}

/**
 * Apply a sort comparator function and return a 3-way comparison using full,
 * authoritative comparator.  This takes care of handling reverse-sort and
 * NULLs-ordering properly.
 */
export function ApplySortAbbrevFullComparator(datum1: Datum, isNull1: boolean, datum2: Datum, isNull2: boolean, ssup: SortSupportData): number {
  let compare: number = 0;
  if (isNull1) {
    if (isNull2) {
      compare = 0;
    } else if (ssup.ssup_nulls_first) {
      compare = -1;
    } else {
      compare = 1;
    }
  } else if (isNull2) {
    if (ssup.ssup_nulls_first) {
      compare = 1;
    } else {
      compare = -1;
    }
  } else {
    compare = ssup.abbrev_full_comparator(datum1, datum2, ssup);
    if (ssup.ssup_reverse) {
      compare = compare < 0 ? 1 : -compare;
    }
  }
  return compare;
}
