// Generated from french.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { eq_s, eq_s_b, find_among, find_among_b, in_grouping_U, in_grouping_b_U, out_grouping_U, out_grouping_b_U, skip_b_utf8, skip_utf8, slice_del, slice_from_s } from './utilities.ts';
import { SN_env } from '../../../include/snowball/libstemmer/api.ts';
import { among } from '../../../include/snowball/libstemmer/snowball_runtime.ts';
import { Layout, Ptr, bare, byteArray, elemAt, firstOf, sizeof, structArray } from '../../../runtime/c.ts';

export class SN_local extends bare(SN_env) {
  i_p2: number = 0;
  i_p1: number = 0;
  i_pV: number = 0;
  constructor() { super(); this.p$v = null; this.p$p = null; this.c = 0; this.l = 0; this.lb = 0; this.bra = 0; this.ket = 0; this.af = 0; }
  $copy(s: any): void { super.$copy(s); this.i_p2 = s.i_p2; this.i_p1 = s.i_p1; this.i_pV = s.i_pV; }
  $clear(): void { super.$clear(); this.i_p2 = 0; this.i_p1 = 0; this.i_pV = 0; }
  static at(p: SN_local, i: number): SN_local { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["i_p2", 32, "i32", 0], ["i_p1", 36, "i32", 0], ["i_pV", 40, "i32", 0]];
}

export const s_0: Ptr = byteArray([113 /* 'q' */, 117 /* 'u' */], 2);
export const s_1: Ptr = byteArray([85 /* 'U' */], 1);
export const s_2: Ptr = byteArray([73 /* 'I' */], 1);
export const s_3: Ptr = byteArray([89 /* 'Y' */], 1);
export const s_4: Ptr = byteArray([0xc3, 0xab], 2);
export const s_5: Ptr = byteArray([72 /* 'H' */, 101 /* 'e' */], 2);
export const s_6: Ptr = byteArray([0xc3, 0xaf], 2);
export const s_7: Ptr = byteArray([72 /* 'H' */, 105 /* 'i' */], 2);
export const s_8: Ptr = byteArray([89 /* 'Y' */], 1);
export const s_9: Ptr = byteArray([85 /* 'U' */], 1);
export const s_10: Ptr = byteArray([105 /* 'i' */], 1);
export const s_11: Ptr = byteArray([117 /* 'u' */], 1);
export const s_12: Ptr = byteArray([121 /* 'y' */], 1);
export const s_13: Ptr = byteArray([0xc3, 0xab], 2);
export const s_14: Ptr = byteArray([0xc3, 0xaf], 2);
export const s_15: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */], 2);
export const s_16: Ptr = byteArray([105 /* 'i' */, 113 /* 'q' */, 85 /* 'U' */], 3);
export const s_17: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 103 /* 'g' */], 3);
export const s_18: Ptr = byteArray([117 /* 'u' */], 1);
export const s_19: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 3);
export const s_20: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */], 2);
export const s_21: Ptr = byteArray([101 /* 'e' */, 117 /* 'u' */, 120 /* 'x' */], 3);
export const s_22: Ptr = byteArray([105 /* 'i' */], 1);
export const s_23: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 108 /* 'l' */], 3);
export const s_24: Ptr = byteArray([105 /* 'i' */, 113 /* 'q' */, 85 /* 'U' */], 3);
export const s_25: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */], 2);
export const s_26: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */], 2);
export const s_27: Ptr = byteArray([105 /* 'i' */, 113 /* 'q' */, 85 /* 'U' */], 3);
export const s_28: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */, 117 /* 'u' */], 3);
export const s_29: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */], 2);
export const s_30: Ptr = byteArray([111 /* 'o' */, 117 /* 'u' */], 2);
export const s_31: Ptr = byteArray([101 /* 'e' */, 117 /* 'u' */, 120 /* 'x' */], 3);
export const s_32: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */], 3);
export const s_33: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 3);
export const s_34: Ptr = byteArray([72 /* 'H' */, 105 /* 'i' */], 2);
export const s_35: Ptr = byteArray([105 /* 'i' */], 1);
export const s_36: Ptr = byteArray([0xc3, 0xa9], 2);
export const s_37: Ptr = byteArray([0xc3, 0xa8], 2);
export const s_38: Ptr = byteArray([101 /* 'e' */], 1);
export const s_39: Ptr = byteArray([105 /* 'i' */], 1);
export const s_40: Ptr = byteArray([0xc3, 0xa7], 2);
export const s_41: Ptr = byteArray([99 /* 'c' */], 1);
export const s_0_0: Ptr = byteArray([99 /* 'c' */, 111 /* 'o' */, 108 /* 'l' */], 3);
export const s_0_1: Ptr = byteArray([110 /* 'n' */, 105 /* 'i' */], 2);
export const s_0_2: Ptr = byteArray([112 /* 'p' */, 97 /* 'a' */, 114 /* 'r' */], 3);
export const s_0_3: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 112 /* 'p' */], 3);
export const a_0: among[] = structArray(among, 4, [{ s_size: 3, s: s_0_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_0_1, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_0_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_3, substring_i: 0, result: -1, function: 0 }]);
export const s_1_1: Ptr = byteArray([72 /* 'H' */], 1);
export const s_1_2: Ptr = byteArray([72 /* 'H' */, 101 /* 'e' */], 2);
export const s_1_3: Ptr = byteArray([72 /* 'H' */, 105 /* 'i' */], 2);
export const s_1_4: Ptr = byteArray([73 /* 'I' */], 1);
export const s_1_5: Ptr = byteArray([85 /* 'U' */], 1);
export const s_1_6: Ptr = byteArray([89 /* 'Y' */], 1);
export const a_1: among[] = structArray(among, 7, [{ s_size: 0, s: null, substring_i: 0, result: 7, function: 0 }, { s_size: 1, s: s_1_1, substring_i: -1, result: 6, function: 0 }, { s_size: 2, s: s_1_2, substring_i: -1, result: 4, function: 0 }, { s_size: 2, s: s_1_3, substring_i: -2, result: 5, function: 0 }, { s_size: 1, s: s_1_4, substring_i: -4, result: 1, function: 0 }, { s_size: 1, s: s_1_5, substring_i: -5, result: 2, function: 0 }, { s_size: 1, s: s_1_6, substring_i: -6, result: 3, function: 0 }]);
export const s_2_0: Ptr = byteArray([105 /* 'i' */, 113 /* 'q' */, 85 /* 'U' */], 3);
export const s_2_1: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 108 /* 'l' */], 3);
export const s_2_2: Ptr = byteArray([73 /* 'I' */, 0xc3, 0xa8, 114 /* 'r' */], 4);
export const s_2_3: Ptr = byteArray([105 /* 'i' */, 0xc3, 0xa8, 114 /* 'r' */], 4);
export const s_2_4: Ptr = byteArray([101 /* 'e' */, 117 /* 'u' */, 115 /* 's' */], 3);
export const s_2_5: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */], 2);
export const a_2: among[] = structArray(among, 6, [{ s_size: 3, s: s_2_0, substring_i: 0, result: 3, function: 0 }, { s_size: 3, s: s_2_1, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_2_2, substring_i: 0, result: 4, function: 0 }, { s_size: 4, s: s_2_3, substring_i: 0, result: 4, function: 0 }, { s_size: 3, s: s_2_4, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_2_5, substring_i: 0, result: 1, function: 0 }]);
export const s_3_0: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */], 2);
export const s_3_1: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */], 4);
export const s_3_2: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */], 2);
export const a_3: among[] = structArray(among, 3, [{ s_size: 2, s: s_3_0, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_3_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_2, substring_i: 0, result: 3, function: 0 }]);
export const s_4_0: Ptr = byteArray([105 /* 'i' */, 113 /* 'q' */, 85 /* 'U' */, 101 /* 'e' */], 4);
export const s_4_1: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 114 /* 'r' */, 105 /* 'i' */, 99 /* 'c' */, 101 /* 'e' */], 6);
export const s_4_2: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 99 /* 'c' */, 101 /* 'e' */], 4);
export const s_4_3: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 99 /* 'c' */, 101 /* 'e' */], 4);
export const s_4_4: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 103 /* 'g' */, 105 /* 'i' */, 101 /* 'e' */], 5);
export const s_4_5: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */], 4);
export const s_4_6: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 109 /* 'm' */, 101 /* 'e' */], 4);
export const s_4_7: Ptr = byteArray([101 /* 'e' */, 117 /* 'u' */, 115 /* 's' */, 101 /* 'e' */], 4);
export const s_4_8: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_4_9: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 101 /* 'e' */], 3);
export const s_4_10: Ptr = byteArray([105 /* 'i' */, 102 /* 'f' */], 2);
export const s_4_11: Ptr = byteArray([117 /* 'u' */, 115 /* 's' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */], 5);
export const s_4_12: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */], 5);
export const s_4_13: Ptr = byteArray([117 /* 'u' */, 116 /* 't' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */], 5);
export const s_4_14: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */, 117 /* 'u' */, 114 /* 'r' */], 5);
export const s_4_15: Ptr = byteArray([105 /* 'i' */, 113 /* 'q' */, 85 /* 'U' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_4_16: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 114 /* 'r' */, 105 /* 'i' */, 99 /* 'c' */, 101 /* 'e' */, 115 /* 's' */], 7);
export const s_4_17: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 99 /* 'c' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_4_18: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 99 /* 'c' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_4_19: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 103 /* 'g' */, 105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */], 6);
export const s_4_20: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_4_21: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 109 /* 'm' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_4_22: Ptr = byteArray([101 /* 'e' */, 117 /* 'u' */, 115 /* 's' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_4_23: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_4_24: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_4_25: Ptr = byteArray([105 /* 'i' */, 102 /* 'f' */, 115 /* 's' */], 3);
export const s_4_26: Ptr = byteArray([117 /* 'u' */, 115 /* 's' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 115 /* 's' */], 6);
export const s_4_27: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 115 /* 's' */], 6);
export const s_4_28: Ptr = byteArray([117 /* 'u' */, 116 /* 't' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 115 /* 's' */], 6);
export const s_4_29: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */, 117 /* 'u' */, 114 /* 'r' */, 115 /* 's' */], 6);
export const s_4_30: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 115 /* 's' */], 5);
export const s_4_31: Ptr = byteArray([101 /* 'e' */, 109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 115 /* 's' */], 6);
export const s_4_32: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 115 /* 's' */], 9);
export const s_4_33: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 0xc3, 0xa9, 115 /* 's' */], 5);
export const s_4_34: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 4);
export const s_4_35: Ptr = byteArray([101 /* 'e' */, 109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 5);
export const s_4_36: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 8);
export const s_4_37: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 6);
export const s_4_38: Ptr = byteArray([101 /* 'e' */, 109 /* 'm' */, 109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 6);
export const s_4_39: Ptr = byteArray([97 /* 'a' */, 117 /* 'u' */, 120 /* 'x' */], 3);
export const s_4_40: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */, 117 /* 'u' */, 120 /* 'x' */], 4);
export const s_4_41: Ptr = byteArray([101 /* 'e' */, 117 /* 'u' */, 120 /* 'x' */], 3);
export const s_4_42: Ptr = byteArray([111 /* 'o' */, 117 /* 'u' */, 120 /* 'x' */], 3);
export const s_4_43: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 0xc3, 0xa9], 4);
export const a_4: among[] = structArray(among, 44, [{ s_size: 4, s: s_4_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_4_1, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_4_2, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_3, substring_i: 0, result: 5, function: 0 }, { s_size: 5, s: s_4_4, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_4_5, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_6, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_7, substring_i: 0, result: 12, function: 0 }, { s_size: 4, s: s_4_8, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_4_9, substring_i: 0, result: 8, function: 0 }, { s_size: 2, s: s_4_10, substring_i: 0, result: 8, function: 0 }, { s_size: 5, s: s_4_11, substring_i: 0, result: 4, function: 0 }, { s_size: 5, s: s_4_12, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_4_13, substring_i: 0, result: 4, function: 0 }, { s_size: 5, s: s_4_14, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_4_15, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_4_16, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_4_17, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_4_18, substring_i: 0, result: 5, function: 0 }, { s_size: 6, s: s_4_19, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_4_20, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_4_21, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_4_22, substring_i: 0, result: 12, function: 0 }, { s_size: 5, s: s_4_23, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_24, substring_i: 0, result: 8, function: 0 }, { s_size: 3, s: s_4_25, substring_i: 0, result: 8, function: 0 }, { s_size: 6, s: s_4_26, substring_i: 0, result: 4, function: 0 }, { s_size: 6, s: s_4_27, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_4_28, substring_i: 0, result: 4, function: 0 }, { s_size: 6, s: s_4_29, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_4_30, substring_i: 0, result: 16, function: 0 }, { s_size: 6, s: s_4_31, substring_i: -1, result: 6, function: 0 }, { s_size: 9, s: s_4_32, substring_i: -1, result: 13, function: 0 }, { s_size: 5, s: s_4_33, substring_i: 0, result: 7, function: 0 }, { s_size: 4, s: s_4_34, substring_i: 0, result: 16, function: 0 }, { s_size: 5, s: s_4_35, substring_i: -1, result: 6, function: 0 }, { s_size: 8, s: s_4_36, substring_i: -1, result: 13, function: 0 }, { s_size: 6, s: s_4_37, substring_i: -3, result: 14, function: 0 }, { s_size: 6, s: s_4_38, substring_i: -4, result: 15, function: 0 }, { s_size: 3, s: s_4_39, substring_i: 0, result: 10, function: 0 }, { s_size: 4, s: s_4_40, substring_i: -1, result: 9, function: 0 }, { s_size: 3, s: s_4_41, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_4_42, substring_i: 0, result: 11, function: 0 }, { s_size: 4, s: s_4_43, substring_i: 0, result: 7, function: 0 }]);
export const s_5_0: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 97 /* 'a' */], 3);
export const s_5_1: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */], 2);
export const s_5_2: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */], 4);
export const s_5_3: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */, 101 /* 'e' */], 7);
export const s_5_4: Ptr = byteArray([105 /* 'i' */], 1);
export const s_5_5: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 97 /* 'a' */, 105 /* 'i' */], 4);
export const s_5_6: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */], 2);
export const s_5_7: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 97 /* 'a' */, 115 /* 's' */], 4);
export const s_5_8: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */], 3);
export const s_5_9: Ptr = byteArray([0xc3, 0xae, 109 /* 'm' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_5_10: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_5_11: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */, 101 /* 'e' */, 115 /* 's' */], 8);
export const s_5_12: Ptr = byteArray([0xc3, 0xae, 116 /* 't' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_5_13: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */], 2);
export const s_5_14: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_5_15: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 6);
export const s_5_16: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 115 /* 's' */], 6);
export const s_5_17: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 115 /* 's' */], 7);
export const s_5_18: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 111 /* 'o' */, 110 /* 'n' */, 115 /* 's' */], 5);
export const s_5_19: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 111 /* 'o' */, 110 /* 'n' */, 115 /* 's' */], 6);
export const s_5_20: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */, 115 /* 's' */], 7);
export const s_5_21: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */], 2);
export const s_5_22: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 97 /* 'a' */, 105 /* 'i' */, 116 /* 't' */], 5);
export const s_5_23: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 97 /* 'a' */, 105 /* 'i' */, 116 /* 't' */], 6);
export const s_5_24: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */], 6);
export const s_5_25: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 97 /* 'a' */, 73 /* 'I' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 7);
export const s_5_26: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 97 /* 'a' */, 73 /* 'I' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 8);
export const s_5_27: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 5);
export const s_5_28: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 6);
export const s_5_29: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 111 /* 'o' */, 110 /* 'n' */, 116 /* 't' */], 5);
export const s_5_30: Ptr = byteArray([0xc3, 0xae, 116 /* 't' */], 3);
export const s_5_31: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 105 /* 'i' */, 101 /* 'e' */, 122 /* 'z' */], 5);
export const s_5_32: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 101 /* 'e' */, 122 /* 'z' */], 6);
export const s_5_33: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 101 /* 'e' */, 122 /* 'z' */], 4);
export const s_5_34: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 122 /* 'z' */], 5);
export const a_5: among[] = structArray(among, 35, [{ s_size: 3, s: s_5_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_5_1, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_2, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_5_3, substring_i: 0, result: 1, function: 0 }, { s_size: 1, s: s_5_4, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_5, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_5_6, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_7, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_8, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_5_9, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_5_10, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_5_11, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_5_12, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_5_13, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_5_14, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_5_15, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_5_16, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_5_17, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_5_18, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_5_19, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_5_20, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_5_21, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_5_22, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_5_23, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_5_24, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_5_25, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_5_26, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_5_27, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_5_28, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_5_29, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_30, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_5_31, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_5_32, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_33, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_5_34, substring_i: 0, result: 1, function: 0 }]);
export const s_6_0: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */], 2);
export const s_6_1: Ptr = byteArray([0xc3, 0xa9, 112 /* 'p' */, 108 /* 'l' */], 4);
export const s_6_2: Ptr = byteArray([97 /* 'a' */, 117 /* 'u' */, 118 /* 'v' */], 3);
export const a_6: among[] = structArray(among, 3, [{ s_size: 2, s: s_6_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_6_2, substring_i: 0, result: -1, function: 0 }]);
export const s_7_0: Ptr = byteArray([97 /* 'a' */], 1);
export const s_7_1: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */], 3);
export const s_7_2: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */, 101 /* 'e' */], 4);
export const s_7_3: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */], 4);
export const s_7_4: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_7_5: Ptr = byteArray([0xc3, 0xa9, 101 /* 'e' */], 3);
export const s_7_6: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */], 2);
export const s_7_7: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */, 105 /* 'i' */], 4);
export const s_7_8: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */], 2);
export const s_7_9: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */], 2);
export const s_7_10: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */, 115 /* 's' */], 4);
export const s_7_11: Ptr = byteArray([0xc3, 0xa2, 109 /* 'm' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_7_12: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_7_13: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_7_14: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_7_15: Ptr = byteArray([0xc3, 0xa2, 116 /* 't' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_7_16: Ptr = byteArray([0xc3, 0xa9, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_7_17: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 3);
export const s_7_18: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 4);
export const s_7_19: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_7_20: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 115 /* 's' */], 4);
export const s_7_21: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 115 /* 's' */], 6);
export const s_7_22: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 115 /* 's' */], 7);
export const s_7_23: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 111 /* 'o' */, 110 /* 'n' */, 115 /* 's' */], 5);
export const s_7_24: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */, 115 /* 's' */], 4);
export const s_7_25: Ptr = byteArray([0xc3, 0xa9, 115 /* 's' */], 3);
export const s_7_26: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 116 /* 't' */], 3);
export const s_7_27: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */, 105 /* 'i' */, 116 /* 't' */], 5);
export const s_7_28: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */], 3);
export const s_7_29: Ptr = byteArray([97 /* 'a' */, 73 /* 'I' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 5);
export const s_7_30: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */, 73 /* 'I' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 7);
export const s_7_31: Ptr = byteArray([0xc3, 0xa8, 114 /* 'r' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 6);
export const s_7_32: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 6);
export const s_7_33: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 111 /* 'o' */, 110 /* 'n' */, 116 /* 't' */], 5);
export const s_7_34: Ptr = byteArray([0xc3, 0xa2, 116 /* 't' */], 3);
export const s_7_35: Ptr = byteArray([101 /* 'e' */, 122 /* 'z' */], 2);
export const s_7_36: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 122 /* 'z' */], 3);
export const s_7_37: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 105 /* 'i' */, 101 /* 'e' */, 122 /* 'z' */], 5);
export const s_7_38: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 101 /* 'e' */, 122 /* 'z' */], 6);
export const s_7_39: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 122 /* 'z' */], 4);
export const s_7_40: Ptr = byteArray([0xc3, 0xa9], 2);
export const a_7: among[] = structArray(among, 41, [{ s_size: 1, s: s_7_0, substring_i: 0, result: 3, function: 0 }, { s_size: 3, s: s_7_1, substring_i: -1, result: 2, function: 0 }, { s_size: 4, s: s_7_2, substring_i: 0, result: 4, function: 0 }, { s_size: 4, s: s_7_3, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_7_4, substring_i: 0, result: 3, function: 0 }, { s_size: 3, s: s_7_5, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_7_6, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_7_7, substring_i: -1, result: 2, function: 0 }, { s_size: 2, s: s_7_8, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_7_9, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_7_10, substring_i: -1, result: 2, function: 0 }, { s_size: 5, s: s_7_11, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_7_12, substring_i: 0, result: 4, function: 0 }, { s_size: 5, s: s_7_13, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_7_14, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_7_15, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_7_16, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_7_17, substring_i: 0, result: 4, function: 0 }, { s_size: 4, s: s_7_18, substring_i: -1, result: 2, function: 0 }, { s_size: 5, s: s_7_19, substring_i: -2, result: 2, function: 0 }, { s_size: 4, s: s_7_20, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_7_21, substring_i: -1, result: 2, function: 0 }, { s_size: 7, s: s_7_22, substring_i: -2, result: 3, function: 0 }, { s_size: 5, s: s_7_23, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_7_24, substring_i: 0, result: 3, function: 0 }, { s_size: 3, s: s_7_25, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_7_26, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_7_27, substring_i: -1, result: 2, function: 0 }, { s_size: 3, s: s_7_28, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_7_29, substring_i: 0, result: 3, function: 0 }, { s_size: 7, s: s_7_30, substring_i: -1, result: 2, function: 0 }, { s_size: 6, s: s_7_31, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_7_32, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_7_33, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_7_34, substring_i: 0, result: 3, function: 0 }, { s_size: 2, s: s_7_35, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_7_36, substring_i: -1, result: 2, function: 0 }, { s_size: 5, s: s_7_37, substring_i: -1, result: 2, function: 0 }, { s_size: 6, s: s_7_38, substring_i: -2, result: 3, function: 0 }, { s_size: 4, s: s_7_39, substring_i: -4, result: 2, function: 0 }, { s_size: 2, s: s_7_40, substring_i: 0, result: 2, function: 0 }]);
export const s_8_0: Ptr = byteArray([101 /* 'e' */], 1);
export const s_8_1: Ptr = byteArray([73 /* 'I' */, 0xc3, 0xa8, 114 /* 'r' */, 101 /* 'e' */], 5);
export const s_8_2: Ptr = byteArray([105 /* 'i' */, 0xc3, 0xa8, 114 /* 'r' */, 101 /* 'e' */], 5);
export const s_8_3: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */], 3);
export const s_8_4: Ptr = byteArray([73 /* 'I' */, 101 /* 'e' */, 114 /* 'r' */], 3);
export const s_8_5: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 114 /* 'r' */], 3);
export const a_8: among[] = structArray(among, 6, [{ s_size: 1, s: s_8_0, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_8_1, substring_i: -1, result: 2, function: 0 }, { s_size: 5, s: s_8_2, substring_i: -2, result: 2, function: 0 }, { s_size: 3, s: s_8_3, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_8_4, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_8_5, substring_i: 0, result: 2, function: 0 }]);
export const s_9_0: Ptr = byteArray([101 /* 'e' */, 108 /* 'l' */, 108 /* 'l' */], 3);
export const s_9_1: Ptr = byteArray([101 /* 'e' */, 105 /* 'i' */, 108 /* 'l' */, 108 /* 'l' */], 4);
export const s_9_2: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 110 /* 'n' */], 3);
export const s_9_3: Ptr = byteArray([111 /* 'o' */, 110 /* 'n' */, 110 /* 'n' */], 3);
export const s_9_4: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */, 116 /* 't' */], 3);
export const a_9: among[] = structArray(among, 5, [{ s_size: 3, s: s_9_0, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_9_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_9_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_9_3, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_9_4, substring_i: 0, result: -1, function: 0 }]);
export const g_v: Ptr = byteArray([17, 65, 16, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128, 130, 103, 8, 5], 20);
export const g_oux_ending: Ptr = byteArray([65, 85], 2);
export const g_elision_char: Ptr = byteArray([131, 14, 3], 3);
export const g_keep_with_s: Ptr = byteArray([1, 65, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128], 17);

export function r_elisions(z: SN_env): number {
  let v_1: number = 0;
  lab1: {
    z.bra = z.c;
    do {
      lab0: {
        v_1 = z.c;
        if (in_grouping_U(z, g_elision_char, 99, 116, 0)) {
          break lab0;
        }
        break;
      }
      z.c = v_1;
      if (eq_s(z, 2, s_0) === 0) {
        return 0;
      }
    } while (false);
    if (z.c === z.l || z.p.$u8(z.c) !== 39 /* ''' */) {
      return 0;
    }
    z.c++;
    z.ket = z.c;
    if (z.c < z.l) {
      break lab1;
    }
    return 0;
  }
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_prelude(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  while (true) {
    lab0: {
      v_1 = z.c;
      while (true) {
        lab1: {
          v_2 = z.c;
          do {
            lab2: {
              v_3 = z.c;
              if (in_grouping_U(z, g_v, 97, 251, 0)) {
                break lab2;
              }
              z.bra = z.c;
              do {
                lab3: {
                  v_4 = z.c;
                  if (z.c === z.l || z.p.$u8(z.c) !== 117 /* 'u' */) {
                    break lab3;
                  }
                  z.c++;
                  z.ket = z.c;
                  if (in_grouping_U(z, g_v, 97, 251, 0)) {
                    break lab3;
                  }
                  {
                    const ret: number = slice_from_s(z, 1, s_1);
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  break;
                }
                lab4: {
                  z.c = v_4;
                  if (z.c === z.l || z.p.$u8(z.c) !== 105 /* 'i' */) {
                    break lab4;
                  }
                  z.c++;
                  z.ket = z.c;
                  if (in_grouping_U(z, g_v, 97, 251, 0)) {
                    break lab4;
                  }
                  {
                    const ret: number = slice_from_s(z, 1, s_2);
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  break;
                }
                z.c = v_4;
                if (z.c === z.l || z.p.$u8(z.c) !== 121 /* 'y' */) {
                  break lab2;
                }
                z.c++;
                z.ket = z.c;
                {
                  const ret: number = slice_from_s(z, 1, s_3);
                  if (ret < 0) {
                    return ret;
                  }
                }
              } while (false);
              break;
            }
            lab5: {
              z.c = v_3;
              z.bra = z.c;
              if (eq_s(z, 2, s_4) === 0) {
                break lab5;
              }
              z.ket = z.c;
              {
                const ret: number = slice_from_s(z, 2, s_5);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            }
            lab6: {
              z.c = v_3;
              z.bra = z.c;
              if (eq_s(z, 2, s_6) === 0) {
                break lab6;
              }
              z.ket = z.c;
              {
                const ret: number = slice_from_s(z, 2, s_7);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            }
            lab7: {
              z.c = v_3;
              z.bra = z.c;
              if (z.c === z.l || z.p.$u8(z.c) !== 121 /* 'y' */) {
                break lab7;
              }
              z.c++;
              z.ket = z.c;
              if (in_grouping_U(z, g_v, 97, 251, 0)) {
                break lab7;
              }
              {
                const ret: number = slice_from_s(z, 1, s_8);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            }
            z.c = v_3;
            if (z.c === z.l || z.p.$u8(z.c) !== 113 /* 'q' */) {
              break lab1;
            }
            z.c++;
            z.bra = z.c;
            if (z.c === z.l || z.p.$u8(z.c) !== 117 /* 'u' */) {
              break lab1;
            }
            z.c++;
            z.ket = z.c;
            {
              const ret: number = slice_from_s(z, 1, s_9);
              if (ret < 0) {
                return ret;
              }
            }
          } while (false);
          z.c = v_2;
          break;
        }
        z.c = v_2;
        {
          const ret: number = skip_utf8(z.p, z.c, z.l, 1);
          if (ret < 0) {
            break lab0;
          }
          z.c = ret;
        }
      }
      continue;
    }
    z.c = v_1;
    break;
  }
  return 1;
}

export function r_mark_regions(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let v_3: number = 0;
  let among_var: number = 0;
  (z as any as SN_local).i_pV = z.l;
  (z as any as SN_local).i_p1 = z.l;
  (z as any as SN_local).i_p2 = z.l;
  {
    lab0: {
      v_1 = z.c;
      do {
        lab1: {
          v_2 = z.c;
          if (in_grouping_U(z, g_v, 97, 251, 0)) {
            break lab1;
          }
          if (in_grouping_U(z, g_v, 97, 251, 0)) {
            break lab1;
          }
          {
            const ret: number = skip_utf8(z.p, z.c, z.l, 1);
            if (ret < 0) {
              break lab1;
            }
            z.c = ret;
          }
          break;
        }
        lab2: {
          z.c = v_2;
          if (z.c + 1 >= z.l || z.p.$u8(z.c + 1) >> 5 !== 3 || (33282 >> (z.p.$u8(z.c + 1) & 0x1f) & 1) === 0) {
            break lab2;
          }
          among_var = find_among(z, firstOf(a_0), 4, null);
          if (among_var === 0) {
            break lab2;
          }
          switch (among_var) {
            case 1:
              if (in_grouping_U(z, g_v, 97, 251, 0)) {
                break lab2;
              }
              break;
          }
          break;
        }
        z.c = v_2;
        {
          const ret: number = skip_utf8(z.p, z.c, z.l, 1);
          if (ret < 0) {
            break lab0;
          }
          z.c = ret;
        }
        {
          const ret: number = out_grouping_U(z, g_v, 97, 251, 1);
          if (ret < 0) {
            break lab0;
          }
          z.c += ret;
        }
      } while (false);
      (z as any as SN_local).i_pV = z.c;
    }
    z.c = v_1;
  }
  {
    lab3: {
      v_3 = z.c;
      {
        const ret: number = out_grouping_U(z, g_v, 97, 251, 1);
        if (ret < 0) {
          break lab3;
        }
        z.c += ret;
      }
      {
        const ret: number = in_grouping_U(z, g_v, 97, 251, 1);
        if (ret < 0) {
          break lab3;
        }
        z.c += ret;
      }
      (z as any as SN_local).i_p1 = z.c;
      {
        const ret: number = out_grouping_U(z, g_v, 97, 251, 1);
        if (ret < 0) {
          break lab3;
        }
        z.c += ret;
      }
      {
        const ret: number = in_grouping_U(z, g_v, 97, 251, 1);
        if (ret < 0) {
          break lab3;
        }
        z.c += ret;
      }
      (z as any as SN_local).i_p2 = z.c;
    }
    z.c = v_3;
  }
  return 1;
}

export function r_postlude(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  while (true) {
    lab0: {
      v_1 = z.c;
      z.bra = z.c;
      if (z.c >= z.l || z.p.$u8(z.c + 0) >> 5 !== 2 || (35652352 >> (z.p.$u8(z.c + 0) & 0x1f) & 1) === 0) {
        among_var = 7;
      } else {
        among_var = find_among(z, firstOf(a_1), 7, null);
      }
      z.ket = z.c;
      switch (among_var) {
        case 1:
          {
            const ret: number = slice_from_s(z, 1, s_10);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 2:
          {
            const ret: number = slice_from_s(z, 1, s_11);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 3:
          {
            const ret: number = slice_from_s(z, 1, s_12);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 4:
          {
            const ret: number = slice_from_s(z, 2, s_13);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 5:
          {
            const ret: number = slice_from_s(z, 2, s_14);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 6:
          {
            const ret: number = slice_del(z);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 7:
          {
            const ret: number = skip_utf8(z.p, z.c, z.l, 1);
            if (ret < 0) {
              break lab0;
            }
            z.c = ret;
          }
          break;
      }
      continue;
    }
    z.c = v_1;
    break;
  }
  return 1;
}

export function r_RV(z: SN_env): number {
  return +((z as any as SN_local).i_pV <= z.c);
}

export function r_R1(z: SN_env): number {
  return +((z as any as SN_local).i_p1 <= z.c);
}

export function r_R2(z: SN_env): number {
  return +((z as any as SN_local).i_p2 <= z.c);
}

export function r_standard_suffix(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  let v_6: number = 0;
  let v_7: number = 0;
  let v_8: number = 0;
  let v_9: number = 0;
  let v_10: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  among_var = find_among_b(z, firstOf(a_4), 44, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
      {
        const ret: number = r_R2(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = r_R2(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      {
        lab0: {
          v_1 = z.l - z.c;
          z.ket = z.c;
          if (eq_s_b(z, 2, s_15) === 0) {
            z.c = z.l - v_1;
            break lab0;
          }
          z.bra = z.c;
          do {
            lab1: {
              v_2 = z.l - z.c;
              {
                const ret: number = r_R2(z);
                if (ret === 0) {
                  break lab1;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              {
                const ret: number = slice_del(z);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            }
            z.c = z.l - v_2;
            {
              const ret: number = slice_from_s(z, 3, s_16);
              if (ret < 0) {
                return ret;
              }
            }
          } while (false);
        }
      }
      break;
    case 3:
      {
        const ret: number = r_R2(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_from_s(z, 3, s_17);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
      {
        const ret: number = r_R2(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_from_s(z, 1, s_18);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 5:
      {
        const ret: number = r_R2(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_from_s(z, 3, s_19);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 6:
      {
        const ret: number = r_RV(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      {
        lab2: {
          v_3 = z.l - z.c;
          z.ket = z.c;
          among_var = find_among_b(z, firstOf(a_2), 6, null);
          if (among_var === 0) {
            z.c = z.l - v_3;
            break lab2;
          }
          z.bra = z.c;
          switch (among_var) {
            case 1:
              {
                const ret: number = r_R2(z);
                if (ret === 0) {
                  z.c = z.l - v_3;
                  break lab2;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              {
                const ret: number = slice_del(z);
                if (ret < 0) {
                  return ret;
                }
              }
              z.ket = z.c;
              if (eq_s_b(z, 2, s_20) === 0) {
                z.c = z.l - v_3;
                break lab2;
              }
              z.bra = z.c;
              {
                const ret: number = r_R2(z);
                if (ret === 0) {
                  z.c = z.l - v_3;
                  break lab2;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              {
                const ret: number = slice_del(z);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            case 2:
              do {
                lab3: {
                  v_4 = z.l - z.c;
                  {
                    const ret: number = r_R2(z);
                    if (ret === 0) {
                      break lab3;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  {
                    const ret: number = slice_del(z);
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  break;
                }
                z.c = z.l - v_4;
                {
                  const ret: number = r_R1(z);
                  if (ret === 0) {
                    z.c = z.l - v_3;
                    break lab2;
                  }
                  if (ret < 0) {
                    return ret;
                  }
                }
                {
                  const ret: number = slice_from_s(z, 3, s_21);
                  if (ret < 0) {
                    return ret;
                  }
                }
              } while (false);
              break;
            case 3:
              {
                const ret: number = r_R2(z);
                if (ret === 0) {
                  z.c = z.l - v_3;
                  break lab2;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              {
                const ret: number = slice_del(z);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            case 4:
              {
                const ret: number = r_RV(z);
                if (ret === 0) {
                  z.c = z.l - v_3;
                  break lab2;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              {
                const ret: number = slice_from_s(z, 1, s_22);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
          }
        }
      }
      break;
    case 7:
      {
        const ret: number = r_R2(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      {
        lab4: {
          v_5 = z.l - z.c;
          z.ket = z.c;
          if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (4198408 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
            z.c = z.l - v_5;
            break lab4;
          }
          among_var = find_among_b(z, firstOf(a_3), 3, null);
          if (among_var === 0) {
            z.c = z.l - v_5;
            break lab4;
          }
          z.bra = z.c;
          switch (among_var) {
            case 1:
              do {
                lab5: {
                  v_6 = z.l - z.c;
                  {
                    const ret: number = r_R2(z);
                    if (ret === 0) {
                      break lab5;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  {
                    const ret: number = slice_del(z);
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  break;
                }
                z.c = z.l - v_6;
                {
                  const ret: number = slice_from_s(z, 3, s_23);
                  if (ret < 0) {
                    return ret;
                  }
                }
              } while (false);
              break;
            case 2:
              do {
                lab6: {
                  v_7 = z.l - z.c;
                  {
                    const ret: number = r_R2(z);
                    if (ret === 0) {
                      break lab6;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  {
                    const ret: number = slice_del(z);
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  break;
                }
                z.c = z.l - v_7;
                {
                  const ret: number = slice_from_s(z, 3, s_24);
                  if (ret < 0) {
                    return ret;
                  }
                }
              } while (false);
              break;
            case 3:
              {
                const ret: number = r_R2(z);
                if (ret === 0) {
                  z.c = z.l - v_5;
                  break lab4;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              {
                const ret: number = slice_del(z);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
          }
        }
      }
      break;
    case 8:
      {
        const ret: number = r_R2(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      {
        lab7: {
          v_8 = z.l - z.c;
          z.ket = z.c;
          if (eq_s_b(z, 2, s_25) === 0) {
            z.c = z.l - v_8;
            break lab7;
          }
          z.bra = z.c;
          {
            const ret: number = r_R2(z);
            if (ret === 0) {
              z.c = z.l - v_8;
              break lab7;
            }
            if (ret < 0) {
              return ret;
            }
          }
          {
            const ret: number = slice_del(z);
            if (ret < 0) {
              return ret;
            }
          }
          z.ket = z.c;
          if (eq_s_b(z, 2, s_26) === 0) {
            z.c = z.l - v_8;
            break lab7;
          }
          z.bra = z.c;
          do {
            lab8: {
              v_9 = z.l - z.c;
              {
                const ret: number = r_R2(z);
                if (ret === 0) {
                  break lab8;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              {
                const ret: number = slice_del(z);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            }
            z.c = z.l - v_9;
            {
              const ret: number = slice_from_s(z, 3, s_27);
              if (ret < 0) {
                return ret;
              }
            }
          } while (false);
        }
      }
      break;
    case 9:
      {
        const ret: number = slice_from_s(z, 3, s_28);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 10:
      {
        const ret: number = r_R1(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_from_s(z, 2, s_29);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 11:
      if (in_grouping_b_U(z, g_oux_ending, 98, 112, 0)) {
        return 0;
      }
      {
        const ret: number = slice_from_s(z, 2, s_30);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 12:
      do {
        lab9: {
          v_10 = z.l - z.c;
          {
            const ret: number = r_R2(z);
            if (ret === 0) {
              break lab9;
            }
            if (ret < 0) {
              return ret;
            }
          }
          {
            const ret: number = slice_del(z);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        z.c = z.l - v_10;
        {
          const ret: number = r_R1(z);
          if (ret <= 0) {
            return ret;
          }
        }
        {
          const ret: number = slice_from_s(z, 3, s_31);
          if (ret < 0) {
            return ret;
          }
        }
      } while (false);
      break;
    case 13:
      {
        const ret: number = r_R1(z);
        if (ret <= 0) {
          return ret;
        }
      }
      if (out_grouping_b_U(z, g_v, 97, 251, 0)) {
        return 0;
      }
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 14:
      {
        const ret: number = r_RV(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_from_s(z, 3, s_32);
        if (ret < 0) {
          return ret;
        }
      }
      return 0;
      break;
    case 15:
      {
        const ret: number = r_RV(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_from_s(z, 3, s_33);
        if (ret < 0) {
          return ret;
        }
      }
      return 0;
      break;
    case 16:
      {
        const v_11: number = z.l - z.c;
        if (in_grouping_b_U(z, g_v, 97, 251, 0)) {
          return 0;
        }
        {
          const ret: number = r_RV(z);
          if (ret <= 0) {
            return ret;
          }
        }
        z.c = z.l - v_11;
      }
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      return 0;
      break;
  }
  return 1;
}

export function r_i_verb_suffix(z: SN_env): number {
  let v_2: number = 0;
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_pV) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_pV;
    z.ket = z.c;
    if (z.c <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (68944418 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
      z.lb = v_1;
      return 0;
    }
    if (find_among_b(z, firstOf(a_5), 35, null) === 0) {
      z.lb = v_1;
      return 0;
    }
    z.bra = z.c;
    {
      lab0: {
        v_2 = z.l - z.c;
        if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 72 /* 'H' */) {
          break lab0;
        }
        z.c--;
        {
          z.lb = v_1;
          return 0;
        }
      }
      z.c = z.l - v_2;
    }
    if (out_grouping_b_U(z, g_v, 97, 251, 0)) {
      z.lb = v_1;
      return 0;
    }
    {
      const ret: number = slice_del(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.lb = v_1;
  }
  return 1;
}

export function r_verb_suffix(z: SN_env): number {
  let v_2: number = 0;
  let v_3: number = 0;
  let among_var: number = 0;
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_pV) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_pV;
    z.ket = z.c;
    among_var = find_among_b(z, firstOf(a_7), 41, null);
    if (among_var === 0) {
      z.lb = v_1;
      return 0;
    }
    z.bra = z.c;
    z.lb = v_1;
  }
  switch (among_var) {
    case 1:
      {
        const ret: number = r_R2(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      {
        lab0: {
          v_2 = z.l - z.c;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 101 /* 'e' */) {
            z.c = z.l - v_2;
            break lab0;
          }
          z.c--;
          {
            const ret: number = r_RV(z);
            if (ret === 0) {
              z.c = z.l - v_2;
              break lab0;
            }
            if (ret < 0) {
              return ret;
            }
          }
          z.bra = z.c;
        }
      }
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
      {
        lab1: {
          v_3 = z.l - z.c;
          if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 108 && z.p.$u8(z.c - 1) !== 118) {
            break lab1;
          }
          among_var = find_among_b(z, firstOf(a_6), 3, null);
          if (among_var === 0) {
            break lab1;
          }
          switch (among_var) {
            case 1:
              {
                const ret: number = skip_b_utf8(z.p, z.c, z.lb, 1);
                if (ret < 0) {
                  break lab1;
                }
                z.c = ret;
              }
              if (z.c > z.lb) {
                break lab1;
              }
              break;
          }
          return 0;
        }
        z.c = z.l - v_3;
      }
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_residual_suffix(z: SN_env): number {
  let v_1: number = 0;
  let v_3: number = 0;
  let v_5: number = 0;
  let among_var: number = 0;
  {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 115 /* 's' */) {
        z.c = z.l - v_1;
        break lab0;
      }
      z.c--;
      z.bra = z.c;
      {
        const v_2: number = z.l - z.c;
        do {
          lab1: {
            v_3 = z.l - z.c;
            if (eq_s_b(z, 2, s_34) === 0) {
              break lab1;
            }
            break;
          }
          z.c = z.l - v_3;
          if (out_grouping_b_U(z, g_keep_with_s, 97, 232, 0)) {
            z.c = z.l - v_1;
            break lab0;
          }
        } while (false);
        z.c = z.l - v_2;
      }
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
    }
  }
  {
    let v_4: number = 0;
    if (z.c < (z as any as SN_local).i_pV) {
      return 0;
    }
    v_4 = z.lb;
    z.lb = (z as any as SN_local).i_pV;
    z.ket = z.c;
    if (z.c <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (278560 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
      z.lb = v_4;
      return 0;
    }
    among_var = find_among_b(z, firstOf(a_8), 6, null);
    if (among_var === 0) {
      z.lb = v_4;
      return 0;
    }
    z.bra = z.c;
    switch (among_var) {
      case 1:
        {
          const ret: number = r_R2(z);
          if (ret === 0) {
            z.lb = v_4;
            return 0;
          }
          if (ret < 0) {
            return ret;
          }
        }
        do {
          lab2: {
            v_5 = z.l - z.c;
            if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 115 /* 's' */) {
              break lab2;
            }
            z.c--;
            break;
          }
          z.c = z.l - v_5;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 116 /* 't' */) {
            z.lb = v_4;
            return 0;
          }
          z.c--;
        } while (false);
        {
          const ret: number = slice_del(z);
          if (ret < 0) {
            return ret;
          }
        }
        break;
      case 2:
        {
          const ret: number = slice_from_s(z, 1, s_35);
          if (ret < 0) {
            return ret;
          }
        }
        break;
      case 3:
        {
          const ret: number = slice_del(z);
          if (ret < 0) {
            return ret;
          }
        }
        break;
    }
    z.lb = v_4;
  }
  return 1;
}

export function r_un_double(z: SN_env): number {
  {
    const v_1: number = z.l - z.c;
    if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (1069056 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
      return 0;
    }
    if (find_among_b(z, firstOf(a_9), 5, null) === 0) {
      return 0;
    }
    z.c = z.l - v_1;
  }
  z.ket = z.c;
  {
    const ret: number = skip_b_utf8(z.p, z.c, z.lb, 1);
    if (ret < 0) {
      return 0;
    }
    z.c = ret;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_un_accent(z: SN_env): number {
  let v_2: number = 0;
  {
    let v_1: number = 1;
    while (true) {
      lab0: {
        if (out_grouping_b_U(z, g_v, 97, 251, 0)) {
          break lab0;
        }
        v_1--;
        continue;
      }
      break;
    }
    if (v_1 > 0) {
      return 0;
    }
  }
  z.ket = z.c;
  do {
    lab1: {
      v_2 = z.l - z.c;
      if (eq_s_b(z, 2, s_36) === 0) {
        break lab1;
      }
      break;
    }
    z.c = z.l - v_2;
    if (eq_s_b(z, 2, s_37) === 0) {
      return 0;
    }
  } while (false);
  z.bra = z.c;
  {
    const ret: number = slice_from_s(z, 1, s_38);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function french_UTF_8_stem(z: SN_env): number {
  let v_3: number = 0;
  let v_4: number = 0;
  let v_6: number = 0;
  let v_7: number = 0;
  let v_8: number = 0;
  {
    const v_1: number = z.c;
    {
      const ret: number = r_elisions(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_1;
  }
  {
    const v_2: number = z.c;
    {
      const ret: number = r_prelude(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_2;
  }
  {
    const ret: number = r_mark_regions(z);
    if (ret < 0) {
      return ret;
    }
  }
  z.lb = z.c;
  z.c = z.l;
  {
    lab0: {
      v_3 = z.l - z.c;
      do {
        lab1: {
          v_4 = z.l - z.c;
          {
            const v_5: number = z.l - z.c;
            do {
              lab2: {
                v_6 = z.l - z.c;
                {
                  const ret: number = r_standard_suffix(z);
                  if (ret === 0) {
                    break lab2;
                  }
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              }
              lab3: {
                z.c = z.l - v_6;
                {
                  const ret: number = r_i_verb_suffix(z);
                  if (ret === 0) {
                    break lab3;
                  }
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              }
              z.c = z.l - v_6;
              {
                const ret: number = r_verb_suffix(z);
                if (ret === 0) {
                  break lab1;
                }
                if (ret < 0) {
                  return ret;
                }
              }
            } while (false);
            z.c = z.l - v_5;
            {
              lab4: {
                v_7 = z.l - z.c;
                z.ket = z.c;
                do {
                  lab5: {
                    v_8 = z.l - z.c;
                    if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 89 /* 'Y' */) {
                      break lab5;
                    }
                    z.c--;
                    z.bra = z.c;
                    {
                      const ret: number = slice_from_s(z, 1, s_39);
                      if (ret < 0) {
                        return ret;
                      }
                    }
                    break;
                  }
                  z.c = z.l - v_8;
                  if (eq_s_b(z, 2, s_40) === 0) {
                    z.c = z.l - v_7;
                    break lab4;
                  }
                  z.bra = z.c;
                  {
                    const ret: number = slice_from_s(z, 1, s_41);
                    if (ret < 0) {
                      return ret;
                    }
                  }
                } while (false);
              }
            }
          }
          break;
        }
        z.c = z.l - v_4;
        {
          const ret: number = r_residual_suffix(z);
          if (ret === 0) {
            break lab0;
          }
          if (ret < 0) {
            return ret;
          }
        }
      } while (false);
    }
    z.c = z.l - v_3;
  }
  {
    const v_9: number = z.l - z.c;
    {
      const ret: number = r_un_double(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_9;
  }
  {
    const v_10: number = z.l - z.c;
    {
      const ret: number = r_un_accent(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_10;
  }
  z.c = z.lb;
  {
    const v_11: number = z.c;
    {
      const ret: number = r_postlude(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_11;
  }
  return 1;
}

export function french_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).i_p2 = 0;
    (z as any as SN_local).i_p1 = 0;
    (z as any as SN_local).i_pV = 0;
  }
  return z;
}

export function french_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
