import { ScanKeywordList } from '../../../include/common/kwlookup.ts';
import { RESERVEDPLKEYWORDS_NUM_KEYWORDS } from './pl_reserved_kwlist_d.ts';
import { Arr, Mem, Ptr, byteArray, charArray, memOf, offOf, struct, toBytes } from '../../../runtime/c.ts';

export const ReservedPLKeywords_kw_string: Ptr = charArray("all\u0000begin\u0000by\u0000case\u0000declare\u0000else\u0000end\u0000for\u0000foreach\u0000from\u0000if\u0000in\u0000into\u0000loop\u0000not\u0000null\u0000or\u0000then\u0000to\u0000using\u0000when\u0000while", 105);

export const ReservedPLKeywords_kw_offsets: Arr<number> = new Uint16Array([0, 4, 10, 13, 18, 26, 31, 35, 39, 47, 52, 55, 58, 63, 68, 72, 77, 80, 85, 88, 94, 99]);

export const ReservedPLKeywords: ScanKeywordList = struct(ScanKeywordList, { kw_string: ReservedPLKeywords_kw_string, kw_offsets: ReservedPLKeywords_kw_offsets, hash: ReservedPLKeywords_hash_func, num_keywords: RESERVEDPLKEYWORDS_NUM_KEYWORDS, max_kw_len: 7 });

let ReservedPLKeywords_hash_func$h: Ptr = byteArray([-7, 127, -19, 127, 127, 11, 127, -1, 127, 2, 127, 127, 7, -14, 127, 127, 127, 0, 127, 127, 127, 23, 14, 127, 0, 15, -6, 0, 15, 27, 127, -6, 127, 13, 2, 0, 127, -1, 16, 4, 127, 4, 10, 18, 127], 45);

export function ReservedPLKeywords_hash_func(key: any, keylen: number): number {
  let $tmp: Ptr;
  let k$: Mem = memOf($tmp = toBytes(key)), k = offOf($tmp);
  let a: number = 0;
  let b: number = 0;
  while (keylen--) {
    const c: number = (k$.u8[k++] | 0x20) & 0xff;
    a = ((Math.imul(a, 257) >>> 0) + c) >>> 0;
    b = ((Math.imul(b, 31) >>> 0) + c) >>> 0;
  }
  return ReservedPLKeywords_hash_func$h.$m.i8[ReservedPLKeywords_hash_func$h.$o + a % 45] + ReservedPLKeywords_hash_func$h.$m.i8[ReservedPLKeywords_hash_func$h.$o + b % 45];
}
