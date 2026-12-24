import { typalign_to_alignby } from '../access/tupmacs.inline.ts';
import { ArrayType } from './array.ts';
import { Arr, Datum, addrOf, alignDown, alignPtr, toBytes } from '../../runtime/c.ts';
import { VARSIZE_ANY, fetch_att, isExpandedHeader } from '../../runtime/datum.ts';
import { strlen } from '../../runtime/libc.ts';
import type { array_iter } from './arrayaccess.ts';

export function array_iter_setup(it: array_iter, a: any, elmlen: number, elmbyval: boolean, elmalign: number): void {
  if (isExpandedHeader(a)) {
    if (a.dvalues) {
      it.datumptr = a.dvalues;
      it.isnullptr = a.dnulls;
      it.dataptr = null;
      it.bitmapptr = null;
    } else {
      it.datumptr = null;
      it.isnullptr = null;
      it.dataptr = a.fvalue.$add(a.fvalue.dataoffset !== 0 ? a.fvalue.dataoffset : alignDown(ArrayType.$size + 8 * a.fvalue.ndim + 7, 8));
      it.bitmapptr = a.fvalue.dataoffset !== 0 ? a.fvalue.$add(ArrayType.$size + (8 * a.fvalue.ndim)) : null;
    }
  } else {
    it.datumptr = null;
    it.isnullptr = null;
    it.dataptr = toBytes(a).$add(ArrayType.of(a).dataoffset !== 0 ? ArrayType.of(a).dataoffset : alignDown(ArrayType.$size + 8 * ArrayType.of(a).ndim + 7, 8));
    it.bitmapptr = ArrayType.of(a).dataoffset !== 0 ? toBytes(a).$add(ArrayType.$size + (8 * ArrayType.of(a).ndim)) : null;
  }
  it.bitmask = 1;
  it.elmlen = elmlen;
  it.elmbyval = elmbyval;
  it.elmalignby = typalign_to_alignby(elmalign);
}

export function array_iter_next(it: array_iter, isnull: Arr<boolean>, i: number): Datum {
  let ret: Datum = 0;
  if (it.datumptr) {
    ret = it.datumptr[i];
    isnull[0] = it.isnullptr ? it.isnullptr[i] : false;
  } else {
    if (it.bitmapptr !== null && (it.bitmapptr.$u8(0) & it.bitmask) === 0) {
      isnull[0] = true;
      ret = 0;
    } else {
      isnull[0] = false;
      ret = fetch_att(it.dataptr, it.elmbyval, it.elmlen);
      it.dataptr = it.elmlen > 0 ? it.dataptr.$add(it.elmlen) : it.elmlen === -1 ? it.dataptr.$add(VARSIZE_ANY(it.dataptr)) : it.dataptr.$add(strlen(it.dataptr) + 1);
      it.dataptr = alignPtr(it.dataptr, it.elmalignby);
    }
    it.bitmask <<= 1;
    if (it.bitmask === 0x100) {
      if (it.bitmapptr) {
        it.bitmapptr = it.bitmapptr.$add(1);
      }
      it.bitmask = 1;
    }
  }
  return ret;
}
