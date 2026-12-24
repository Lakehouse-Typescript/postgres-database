import { ScanKeywordList } from '../../../include/common/kwlookup.ts';
import { UNRESERVEDPLKEYWORDS_NUM_KEYWORDS } from './pl_unreserved_kwlist_d.ts';
import { Arr, Mem, Ptr, charArray, memOf, offOf, struct, toBytes } from '../../../runtime/c.ts';

export const UnreservedPLKeywords_kw_string: Ptr = charArray("absolute\u0000alias\u0000and\u0000array\u0000assert\u0000backward\u0000call\u0000chain\u0000close\u0000collate\u0000column\u0000column_name\u0000commit\u0000constant\u0000constraint\u0000constraint_name\u0000continue\u0000current\u0000cursor\u0000datatype\u0000debug\u0000default\u0000detail\u0000diagnostics\u0000do\u0000dump\u0000elseif\u0000elsif\u0000errcode\u0000error\u0000exception\u0000execute\u0000exit\u0000fetch\u0000first\u0000forward\u0000get\u0000hint\u0000import\u0000info\u0000insert\u0000is\u0000last\u0000log\u0000merge\u0000message\u0000message_text\u0000move\u0000next\u0000no\u0000notice\u0000open\u0000option\u0000perform\u0000pg_context\u0000pg_datatype_name\u0000pg_exception_context\u0000pg_exception_detail\u0000pg_exception_hint\u0000pg_routine_oid\u0000print_strict_params\u0000prior\u0000query\u0000raise\u0000relative\u0000return\u0000returned_sqlstate\u0000reverse\u0000rollback\u0000row_count\u0000rowtype\u0000schema\u0000schema_name\u0000scroll\u0000slice\u0000sqlstate\u0000stacked\u0000strict\u0000table\u0000table_name\u0000type\u0000use_column\u0000use_variable\u0000variable_conflict\u0000warning", 716);

export const UnreservedPLKeywords_kw_offsets: Arr<number> = new Uint16Array([0, 9, 15, 19, 25, 32, 41, 46, 52, 58, 66, 73, 85, 92, 101, 112, 128, 137, 145, 152, 161, 167, 175, 182, 194, 197, 202, 209, 215, 223, 229, 239, 247, 252, 258, 264, 272, 276, 281, 288, 293, 300, 303, 308, 312, 318, 326, 339, 344, 349, 352, 359, 364, 371, 379, 390, 407, 428, 448, 466, 481, 501, 507, 513, 519, 528, 535, 553, 561, 570, 580, 588, 595, 607, 614, 620, 629, 637, 644, 650, 661, 666, 677, 690, 708]);

export const UnreservedPLKeywords: ScanKeywordList = struct(ScanKeywordList, { kw_string: UnreservedPLKeywords_kw_string, kw_offsets: UnreservedPLKeywords_kw_offsets, hash: UnreservedPLKeywords_hash_func, num_keywords: UNRESERVEDPLKEYWORDS_NUM_KEYWORDS, max_kw_len: 20 });

let UnreservedPLKeywords_hash_func$h: Arr<number> = new Int16Array([83, 27, 32767, 32767, 28, 32767, 32767, 0, 12, 59, -22, 51, 39, 32767, 32767, 0, 20, 14, 7, 23, 76, 32767, 32767, 32767, 43, 32767, 32767, 32767, 28, 32767, 79, -19, 19, -33, 32767, 25, 24, 32767, 0, 32767, 0, 32767, 17, 32767, 34, 0, 32767, 27, 54, 6, 32767, -61, 0, 27, 32767, -18, 12, 55, 0, 32767, 0, 32767, 0, 49, -12, 0, 32767, 32767, 73, 32767, 26, 32767, 0, 12, 32767, 26, 32767, 32767, 46, 32767, 25, -59, 13, 14, -10, 32767, -56, 32767, 68, 32767, 32767, 54, 33, 0, -17, -68, 0, 0, -34, 0, 43, 59, 32767, 61, 0, 0, 78, 1, 44, 32767, 32767, 32767, 63, 32767, 1, 0, 3, 32767, 69, 32767, -9, 28, 32767, 69, 38, 32767, 25, 32767, 32767, 0, 0, 79, 32767, 0, 32767, 32767, 0, 84, 32767, 32767, 2, 70, 83, 48, 14, 32767, 9, 32, -30, 32767, 32767, 72, 32767, 32767, 82, 0, 0, 40, 9, -3, 32767, 24, 0, 0, 0, -7, -10, 32767, 0, 0, 32767]);

export function UnreservedPLKeywords_hash_func(key: any, keylen: number): number {
  let $tmp: Ptr;
  let k$: Mem = memOf($tmp = toBytes(key)), k = offOf($tmp);
  let a: number = 0;
  let b: number = 0;
  while (keylen--) {
    const c: number = (k$.u8[k++] | 0x20) & 0xff;
    a = ((Math.imul(a, 257) >>> 0) + c) >>> 0;
    b = ((Math.imul(b, 31) >>> 0) + c) >>> 0;
  }
  return UnreservedPLKeywords_hash_func$h[a % 171] + UnreservedPLKeywords_hash_func$h[b % 171];
}
