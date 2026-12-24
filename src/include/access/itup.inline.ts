import { nocache_index_getattr } from '../../backend/access/common/indextuple.ts';
import { INDEX_NULL_MASK, INDEX_SIZE_MASK, INDEX_VAR_MASK, IndexAttributeBitMapData, IndexTupleData } from './itup.ts';
import { TupleDescCompactAttr } from './tupdesc.inline.ts';
import { Arr, Datum, sizeof } from '../../runtime/c.ts';
import { att_isnull, fetch_att } from '../../runtime/datum.ts';
import type { CompactAttribute, TupleDescData } from './tupdesc.ts';

export function IndexTupleSize(itup: IndexTupleData): number {
  return itup.t_info & INDEX_SIZE_MASK;
}

export function IndexTupleHasNulls(itup: IndexTupleData): boolean {
  return (itup.t_info & INDEX_NULL_MASK) !== 0;
}

export function IndexTupleHasVarwidths(itup: IndexTupleData): boolean {
  return (itup.t_info & INDEX_VAR_MASK) !== 0;
}

/**
 * Takes an infomask as argument (primarily because this needs to be usable
 * at index_form_tuple time so enough space is allocated).
 */
export function IndexInfoFindDataOffset(t_info: number): number {
  if ((t_info & INDEX_NULL_MASK) === 0) {
    return 8;
  } else {
    return 16;
  }
}

/**
 *   index_getattr
 *
 *   This gets called many times, so we macro the cacheable and NULL
 *   lookups, and call nocache_index_getattr() for the rest.
 */
export function index_getattr(tup: IndexTupleData, attnum: number, tupleDesc: TupleDescData, isnull: Arr<boolean>): Datum {
  isnull[0] = false;
  if (!IndexTupleHasNulls(tup)) {
    const attr: CompactAttribute = TupleDescCompactAttr(tupleDesc, attnum - 1);
    if (attr.attcacheoff >= 0) {
      return fetch_att(tup.$add(IndexInfoFindDataOffset(tup.t_info) + attr.attcacheoff), attr.attbyval, attr.attlen);
    } else {
      return nocache_index_getattr(tup, attnum, tupleDesc);
    }
  } else {
    if (att_isnull(attnum - 1, tup.$add(sizeof(IndexTupleData)))) {
      isnull[0] = true;
      return 0;
    } else {
      return nocache_index_getattr(tup, attnum, tupleDesc);
    }
  }
}
