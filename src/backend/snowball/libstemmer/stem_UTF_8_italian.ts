// Generated from italian.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { eq_s, eq_s_b, find_among, find_among_b, in_grouping_U, in_grouping_b_U, out_grouping_U, skip_utf8, slice_del, slice_from_s } from './utilities.ts';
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

export const s_0: Ptr = byteArray([0xc3, 0xa0], 2);
export const s_1: Ptr = byteArray([0xc3, 0xa8], 2);
export const s_2: Ptr = byteArray([0xc3, 0xac], 2);
export const s_3: Ptr = byteArray([0xc3, 0xb2], 2);
export const s_4: Ptr = byteArray([0xc3, 0xb9], 2);
export const s_5: Ptr = byteArray([113 /* 'q' */, 85 /* 'U' */], 2);
export const s_6: Ptr = byteArray([85 /* 'U' */], 1);
export const s_7: Ptr = byteArray([73 /* 'I' */], 1);
export const s_8: Ptr = byteArray([100 /* 'd' */, 105 /* 'i' */, 118 /* 'v' */, 97 /* 'a' */, 110 /* 'n' */], 5);
export const s_9: Ptr = byteArray([105 /* 'i' */], 1);
export const s_10: Ptr = byteArray([117 /* 'u' */], 1);
export const s_11: Ptr = byteArray([101 /* 'e' */], 1);
export const s_12: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */], 2);
export const s_13: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 103 /* 'g' */], 3);
export const s_14: Ptr = byteArray([117 /* 'u' */], 1);
export const s_15: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_16: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */], 2);
export const s_17: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */], 2);
export const s_18: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */], 2);
export const s_0_1: Ptr = byteArray([113 /* 'q' */, 117 /* 'u' */], 2);
export const s_0_2: Ptr = byteArray([0xc3, 0xa1], 2);
export const s_0_3: Ptr = byteArray([0xc3, 0xa9], 2);
export const s_0_4: Ptr = byteArray([0xc3, 0xad], 2);
export const s_0_5: Ptr = byteArray([0xc3, 0xb3], 2);
export const s_0_6: Ptr = byteArray([0xc3, 0xba], 2);
export const a_0: among[] = structArray(among, 7, [{ s_size: 0, s: null, substring_i: 0, result: 7, function: 0 }, { s_size: 2, s: s_0_1, substring_i: -1, result: 6, function: 0 }, { s_size: 2, s: s_0_2, substring_i: -2, result: 1, function: 0 }, { s_size: 2, s: s_0_3, substring_i: -3, result: 2, function: 0 }, { s_size: 2, s: s_0_4, substring_i: -4, result: 3, function: 0 }, { s_size: 2, s: s_0_5, substring_i: -5, result: 4, function: 0 }, { s_size: 2, s: s_0_6, substring_i: -6, result: 5, function: 0 }]);
export const s_1_1: Ptr = byteArray([73 /* 'I' */], 1);
export const s_1_2: Ptr = byteArray([85 /* 'U' */], 1);
export const a_1: among[] = structArray(among, 3, [{ s_size: 0, s: null, substring_i: 0, result: 3, function: 0 }, { s_size: 1, s: s_1_1, substring_i: -1, result: 1, function: 0 }, { s_size: 1, s: s_1_2, substring_i: -2, result: 2, function: 0 }]);
export const s_2_0: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */], 2);
export const s_2_1: Ptr = byteArray([99 /* 'c' */, 101 /* 'e' */, 108 /* 'l' */, 97 /* 'a' */], 4);
export const s_2_2: Ptr = byteArray([103 /* 'g' */, 108 /* 'l' */, 105 /* 'i' */, 101 /* 'e' */, 108 /* 'l' */, 97 /* 'a' */], 6);
export const s_2_3: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 108 /* 'l' */, 97 /* 'a' */], 4);
export const s_2_4: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 108 /* 'l' */, 97 /* 'a' */], 4);
export const s_2_5: Ptr = byteArray([118 /* 'v' */, 101 /* 'e' */, 108 /* 'l' */, 97 /* 'a' */], 4);
export const s_2_6: Ptr = byteArray([108 /* 'l' */, 101 /* 'e' */], 2);
export const s_2_7: Ptr = byteArray([99 /* 'c' */, 101 /* 'e' */, 108 /* 'l' */, 101 /* 'e' */], 4);
export const s_2_8: Ptr = byteArray([103 /* 'g' */, 108 /* 'l' */, 105 /* 'i' */, 101 /* 'e' */, 108 /* 'l' */, 101 /* 'e' */], 6);
export const s_2_9: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 108 /* 'l' */, 101 /* 'e' */], 4);
export const s_2_10: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 108 /* 'l' */, 101 /* 'e' */], 4);
export const s_2_11: Ptr = byteArray([118 /* 'v' */, 101 /* 'e' */, 108 /* 'l' */, 101 /* 'e' */], 4);
export const s_2_12: Ptr = byteArray([110 /* 'n' */, 101 /* 'e' */], 2);
export const s_2_13: Ptr = byteArray([99 /* 'c' */, 101 /* 'e' */, 110 /* 'n' */, 101 /* 'e' */], 4);
export const s_2_14: Ptr = byteArray([103 /* 'g' */, 108 /* 'l' */, 105 /* 'i' */, 101 /* 'e' */, 110 /* 'n' */, 101 /* 'e' */], 6);
export const s_2_15: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 101 /* 'e' */], 4);
export const s_2_16: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 110 /* 'n' */, 101 /* 'e' */], 4);
export const s_2_17: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 110 /* 'n' */, 101 /* 'e' */], 4);
export const s_2_18: Ptr = byteArray([118 /* 'v' */, 101 /* 'e' */, 110 /* 'n' */, 101 /* 'e' */], 4);
export const s_2_19: Ptr = byteArray([99 /* 'c' */, 105 /* 'i' */], 2);
export const s_2_20: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */], 2);
export const s_2_21: Ptr = byteArray([99 /* 'c' */, 101 /* 'e' */, 108 /* 'l' */, 105 /* 'i' */], 4);
export const s_2_22: Ptr = byteArray([103 /* 'g' */, 108 /* 'l' */, 105 /* 'i' */, 101 /* 'e' */, 108 /* 'l' */, 105 /* 'i' */], 6);
export const s_2_23: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 108 /* 'l' */, 105 /* 'i' */], 4);
export const s_2_24: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 108 /* 'l' */, 105 /* 'i' */], 4);
export const s_2_25: Ptr = byteArray([118 /* 'v' */, 101 /* 'e' */, 108 /* 'l' */, 105 /* 'i' */], 4);
export const s_2_26: Ptr = byteArray([103 /* 'g' */, 108 /* 'l' */, 105 /* 'i' */], 3);
export const s_2_27: Ptr = byteArray([109 /* 'm' */, 105 /* 'i' */], 2);
export const s_2_28: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */], 2);
export const s_2_29: Ptr = byteArray([116 /* 't' */, 105 /* 'i' */], 2);
export const s_2_30: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */], 2);
export const s_2_31: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */], 2);
export const s_2_32: Ptr = byteArray([99 /* 'c' */, 101 /* 'e' */, 108 /* 'l' */, 111 /* 'o' */], 4);
export const s_2_33: Ptr = byteArray([103 /* 'g' */, 108 /* 'l' */, 105 /* 'i' */, 101 /* 'e' */, 108 /* 'l' */, 111 /* 'o' */], 6);
export const s_2_34: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 108 /* 'l' */, 111 /* 'o' */], 4);
export const s_2_35: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 108 /* 'l' */, 111 /* 'o' */], 4);
export const s_2_36: Ptr = byteArray([118 /* 'v' */, 101 /* 'e' */, 108 /* 'l' */, 111 /* 'o' */], 4);
export const a_2: among[] = structArray(among, 37, [{ s_size: 2, s: s_2_0, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_2_1, substring_i: -1, result: -1, function: 0 }, { s_size: 6, s: s_2_2, substring_i: -2, result: -1, function: 0 }, { s_size: 4, s: s_2_3, substring_i: -3, result: -1, function: 0 }, { s_size: 4, s: s_2_4, substring_i: -4, result: -1, function: 0 }, { s_size: 4, s: s_2_5, substring_i: -5, result: -1, function: 0 }, { s_size: 2, s: s_2_6, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_2_7, substring_i: -1, result: -1, function: 0 }, { s_size: 6, s: s_2_8, substring_i: -2, result: -1, function: 0 }, { s_size: 4, s: s_2_9, substring_i: -3, result: -1, function: 0 }, { s_size: 4, s: s_2_10, substring_i: -4, result: -1, function: 0 }, { s_size: 4, s: s_2_11, substring_i: -5, result: -1, function: 0 }, { s_size: 2, s: s_2_12, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_2_13, substring_i: -1, result: -1, function: 0 }, { s_size: 6, s: s_2_14, substring_i: -2, result: -1, function: 0 }, { s_size: 4, s: s_2_15, substring_i: -3, result: -1, function: 0 }, { s_size: 4, s: s_2_16, substring_i: -4, result: -1, function: 0 }, { s_size: 4, s: s_2_17, substring_i: -5, result: -1, function: 0 }, { s_size: 4, s: s_2_18, substring_i: -6, result: -1, function: 0 }, { s_size: 2, s: s_2_19, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_20, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_2_21, substring_i: -1, result: -1, function: 0 }, { s_size: 6, s: s_2_22, substring_i: -2, result: -1, function: 0 }, { s_size: 4, s: s_2_23, substring_i: -3, result: -1, function: 0 }, { s_size: 4, s: s_2_24, substring_i: -4, result: -1, function: 0 }, { s_size: 4, s: s_2_25, substring_i: -5, result: -1, function: 0 }, { s_size: 3, s: s_2_26, substring_i: -6, result: -1, function: 0 }, { s_size: 2, s: s_2_27, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_28, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_29, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_30, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_31, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_2_32, substring_i: -1, result: -1, function: 0 }, { s_size: 6, s: s_2_33, substring_i: -2, result: -1, function: 0 }, { s_size: 4, s: s_2_34, substring_i: -3, result: -1, function: 0 }, { s_size: 4, s: s_2_35, substring_i: -4, result: -1, function: 0 }, { s_size: 4, s: s_2_36, substring_i: -5, result: -1, function: 0 }]);
export const s_3_0: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 100 /* 'd' */, 111 /* 'o' */], 4);
export const s_3_1: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 111 /* 'o' */], 4);
export const s_3_2: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */], 2);
export const s_3_3: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */], 2);
export const s_3_4: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */], 2);
export const a_3: among[] = structArray(among, 5, [{ s_size: 4, s: s_3_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_2, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_3_3, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_3_4, substring_i: 0, result: 2, function: 0 }]);
export const s_4_0: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */], 2);
export const s_4_1: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */], 4);
export const s_4_2: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */], 2);
export const s_4_3: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */], 2);
export const a_4: among[] = structArray(among, 4, [{ s_size: 2, s: s_4_0, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_4_1, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_4_2, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_4_3, substring_i: 0, result: 1, function: 0 }]);
export const s_5_0: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */], 2);
export const s_5_1: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */], 4);
export const s_5_2: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */], 2);
export const a_5: among[] = structArray(among, 3, [{ s_size: 2, s: s_5_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_5_2, substring_i: 0, result: 1, function: 0 }]);
export const s_6_0: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 97 /* 'a' */], 3);
export const s_6_1: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 103 /* 'g' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_6_2: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */, 97 /* 'a' */], 3);
export const s_6_3: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 97 /* 'a' */], 4);
export const s_6_4: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 97 /* 'a' */], 3);
export const s_6_5: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 122 /* 'z' */, 97 /* 'a' */], 4);
export const s_6_6: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 122 /* 'z' */, 97 /* 'a' */], 4);
export const s_6_7: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 101 /* 'e' */], 3);
export const s_6_8: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 114 /* 'r' */, 105 /* 'i' */, 99 /* 'c' */, 101 /* 'e' */], 6);
export const s_6_9: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 104 /* 'h' */, 101 /* 'e' */], 4);
export const s_6_10: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 103 /* 'g' */, 105 /* 'i' */, 101 /* 'e' */], 5);
export const s_6_11: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */, 101 /* 'e' */], 5);
export const s_6_12: Ptr = byteArray([105 /* 'i' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */, 101 /* 'e' */], 5);
export const s_6_13: Ptr = byteArray([117 /* 'u' */, 115 /* 's' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 101 /* 'e' */], 6);
export const s_6_14: Ptr = byteArray([97 /* 'a' */, 122 /* 'z' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 101 /* 'e' */], 6);
export const s_6_15: Ptr = byteArray([117 /* 'u' */, 122 /* 'z' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 101 /* 'e' */], 6);
export const s_6_16: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 111 /* 'o' */, 114 /* 'r' */, 101 /* 'e' */], 5);
export const s_6_17: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */, 101 /* 'e' */], 3);
export const s_6_18: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_6_19: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_6_20: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 101 /* 'e' */], 6);
export const s_6_21: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_6_22: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 101 /* 'e' */], 3);
export const s_6_23: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 122 /* 'z' */, 101 /* 'e' */], 4);
export const s_6_24: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 122 /* 'z' */, 101 /* 'e' */], 4);
export const s_6_25: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 105 /* 'i' */], 3);
export const s_6_26: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 114 /* 'r' */, 105 /* 'i' */, 99 /* 'c' */, 105 /* 'i' */], 6);
export const s_6_27: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 104 /* 'h' */, 105 /* 'i' */], 4);
export const s_6_28: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */, 105 /* 'i' */], 5);
export const s_6_29: Ptr = byteArray([105 /* 'i' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */, 105 /* 'i' */], 5);
export const s_6_30: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 109 /* 'm' */, 105 /* 'i' */], 4);
export const s_6_31: Ptr = byteArray([117 /* 'u' */, 115 /* 's' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 105 /* 'i' */], 6);
export const s_6_32: Ptr = byteArray([97 /* 'a' */, 122 /* 'z' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 105 /* 'i' */], 6);
export const s_6_33: Ptr = byteArray([117 /* 'u' */, 122 /* 'z' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 105 /* 'i' */], 6);
export const s_6_34: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 111 /* 'o' */, 114 /* 'r' */, 105 /* 'i' */], 5);
export const s_6_35: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */, 105 /* 'i' */], 3);
export const s_6_36: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */, 105 /* 'i' */], 4);
export const s_6_37: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 105 /* 'i' */], 6);
export const s_6_38: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 105 /* 'i' */], 6);
export const s_6_39: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 105 /* 'i' */], 4);
export const s_6_40: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 105 /* 'i' */], 3);
export const s_6_41: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 111 /* 'o' */], 3);
export const s_6_42: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 109 /* 'm' */, 111 /* 'o' */], 4);
export const s_6_43: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */, 111 /* 'o' */], 3);
export const s_6_44: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 111 /* 'o' */], 6);
export const s_6_45: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 111 /* 'o' */], 6);
export const s_6_46: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 111 /* 'o' */], 3);
export const s_6_47: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 0xc3, 0xa0], 4);
export const s_6_48: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 0xc3, 0xa0], 5);
export const s_6_49: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 0xc3, 0xa8], 5);
export const s_6_50: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 0xc3, 0xac], 5);
export const a_6: among[] = structArray(among, 51, [{ s_size: 3, s: s_6_0, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_6_1, substring_i: 0, result: 3, function: 0 }, { s_size: 3, s: s_6_2, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_3, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_6_4, substring_i: 0, result: 9, function: 0 }, { s_size: 4, s: s_6_5, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_6, substring_i: 0, result: 5, function: 0 }, { s_size: 3, s: s_6_7, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_6_8, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_6_9, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_6_10, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_6_11, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_6_12, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_6_13, substring_i: 0, result: 4, function: 0 }, { s_size: 6, s: s_6_14, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_6_15, substring_i: 0, result: 4, function: 0 }, { s_size: 5, s: s_6_16, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_6_17, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_18, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_6_19, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_6_20, substring_i: -1, result: 7, function: 0 }, { s_size: 4, s: s_6_21, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_6_22, substring_i: 0, result: 9, function: 0 }, { s_size: 4, s: s_6_23, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_24, substring_i: 0, result: 5, function: 0 }, { s_size: 3, s: s_6_25, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_6_26, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_6_27, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_6_28, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_6_29, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_30, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_6_31, substring_i: 0, result: 4, function: 0 }, { s_size: 6, s: s_6_32, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_6_33, substring_i: 0, result: 4, function: 0 }, { s_size: 5, s: s_6_34, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_6_35, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_36, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_6_37, substring_i: 0, result: 6, function: 0 }, { s_size: 6, s: s_6_38, substring_i: 0, result: 6, function: 0 }, { s_size: 4, s: s_6_39, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_6_40, substring_i: 0, result: 9, function: 0 }, { s_size: 3, s: s_6_41, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_42, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_6_43, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_6_44, substring_i: 0, result: 6, function: 0 }, { s_size: 6, s: s_6_45, substring_i: 0, result: 6, function: 0 }, { s_size: 3, s: s_6_46, substring_i: 0, result: 9, function: 0 }, { s_size: 4, s: s_6_47, substring_i: 0, result: 8, function: 0 }, { s_size: 5, s: s_6_48, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_6_49, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_6_50, substring_i: 0, result: 1, function: 0 }]);
export const s_7_0: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 99 /* 'c' */, 97 /* 'a' */], 4);
export const s_7_1: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 97 /* 'a' */], 4);
export const s_7_2: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 97 /* 'a' */], 3);
export const s_7_3: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 97 /* 'a' */], 3);
export const s_7_4: Ptr = byteArray([117 /* 'u' */, 116 /* 't' */, 97 /* 'a' */], 3);
export const s_7_5: Ptr = byteArray([97 /* 'a' */, 118 /* 'v' */, 97 /* 'a' */], 3);
export const s_7_6: Ptr = byteArray([101 /* 'e' */, 118 /* 'v' */, 97 /* 'a' */], 3);
export const s_7_7: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 97 /* 'a' */], 3);
export const s_7_8: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 98 /* 'b' */, 98 /* 'b' */, 101 /* 'e' */], 6);
export const s_7_9: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 101 /* 'e' */, 98 /* 'b' */, 98 /* 'b' */, 101 /* 'e' */], 6);
export const s_7_10: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 99 /* 'c' */, 101 /* 'e' */], 4);
export const s_7_11: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 101 /* 'e' */], 4);
export const s_7_12: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 101 /* 'e' */], 3);
export const s_7_13: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */], 3);
export const s_7_14: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 101 /* 'e' */], 3);
export const s_7_15: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */], 4);
export const s_7_16: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 3);
export const s_7_17: Ptr = byteArray([97 /* 'a' */, 118 /* 'v' */, 97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_7_18: Ptr = byteArray([101 /* 'e' */, 118 /* 'v' */, 97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_7_19: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_7_20: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */, 101 /* 'e' */], 3);
export const s_7_21: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_7_22: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 101 /* 'e' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_7_23: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 3);
export const s_7_24: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 115 /* 's' */, 116 /* 't' */, 101 /* 'e' */], 6);
export const s_7_25: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 101 /* 'e' */, 115 /* 's' */, 116 /* 't' */, 101 /* 'e' */], 6);
export const s_7_26: Ptr = byteArray([117 /* 'u' */, 116 /* 't' */, 101 /* 'e' */], 3);
export const s_7_27: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */, 105 /* 'i' */], 4);
export const s_7_28: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 97 /* 'a' */, 105 /* 'i' */], 4);
export const s_7_29: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 99 /* 'c' */, 105 /* 'i' */], 4);
export const s_7_30: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 105 /* 'i' */], 4);
export const s_7_31: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 105 /* 'i' */], 4);
export const s_7_32: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 101 /* 'e' */, 105 /* 'i' */], 4);
export const s_7_33: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */], 4);
export const s_7_34: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */], 3);
export const s_7_35: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 105 /* 'i' */], 3);
export const s_7_36: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 115 /* 's' */, 116 /* 't' */, 105 /* 'i' */], 6);
export const s_7_37: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 101 /* 'e' */, 115 /* 's' */, 116 /* 't' */, 105 /* 'i' */], 6);
export const s_7_38: Ptr = byteArray([117 /* 'u' */, 116 /* 't' */, 105 /* 'i' */], 3);
export const s_7_39: Ptr = byteArray([97 /* 'a' */, 118 /* 'v' */, 105 /* 'i' */], 3);
export const s_7_40: Ptr = byteArray([101 /* 'e' */, 118 /* 'v' */, 105 /* 'i' */], 3);
export const s_7_41: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 105 /* 'i' */], 3);
export const s_7_42: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 99 /* 'c' */, 111 /* 'o' */], 4);
export const s_7_43: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 100 /* 'd' */, 111 /* 'o' */], 4);
export const s_7_44: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 111 /* 'o' */], 4);
export const s_7_45: Ptr = byteArray([89 /* 'Y' */, 97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */], 4);
export const s_7_46: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */], 4);
export const s_7_47: Ptr = byteArray([97 /* 'a' */, 118 /* 'v' */, 97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */], 5);
export const s_7_48: Ptr = byteArray([101 /* 'e' */, 118 /* 'v' */, 97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */], 5);
export const s_7_49: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */], 5);
export const s_7_50: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 109 /* 'm' */, 111 /* 'o' */], 5);
export const s_7_51: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 101 /* 'e' */, 109 /* 'm' */, 111 /* 'o' */], 5);
export const s_7_52: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 111 /* 'o' */], 6);
export const s_7_53: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 109 /* 'm' */, 111 /* 'o' */], 4);
export const s_7_54: Ptr = byteArray([101 /* 'e' */, 109 /* 'm' */, 109 /* 'm' */, 111 /* 'o' */], 4);
export const s_7_55: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 109 /* 'm' */, 109 /* 'm' */, 111 /* 'o' */], 6);
export const s_7_56: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 101 /* 'e' */, 109 /* 'm' */, 109 /* 'm' */, 111 /* 'o' */], 6);
export const s_7_57: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 109 /* 'm' */, 111 /* 'o' */], 4);
export const s_7_58: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 111 /* 'o' */], 3);
export const s_7_59: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 99 /* 'c' */, 97 /* 'a' */, 110 /* 'n' */, 111 /* 'o' */], 6);
export const s_7_60: Ptr = byteArray([97 /* 'a' */, 118 /* 'v' */, 97 /* 'a' */, 110 /* 'n' */, 111 /* 'o' */], 5);
export const s_7_61: Ptr = byteArray([101 /* 'e' */, 118 /* 'v' */, 97 /* 'a' */, 110 /* 'n' */, 111 /* 'o' */], 5);
export const s_7_62: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 97 /* 'a' */, 110 /* 'n' */, 111 /* 'o' */], 5);
export const s_7_63: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */, 110 /* 'n' */, 110 /* 'n' */, 111 /* 'o' */], 6);
export const s_7_64: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 97 /* 'a' */, 110 /* 'n' */, 110 /* 'n' */, 111 /* 'o' */], 6);
export const s_7_65: Ptr = byteArray([111 /* 'o' */, 110 /* 'n' */, 111 /* 'o' */], 3);
export const s_7_66: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 99 /* 'c' */, 111 /* 'o' */, 110 /* 'n' */, 111 /* 'o' */], 6);
export const s_7_67: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 111 /* 'o' */, 110 /* 'n' */, 111 /* 'o' */], 5);
export const s_7_68: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 111 /* 'o' */, 110 /* 'n' */, 111 /* 'o' */], 5);
export const s_7_69: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 111 /* 'o' */, 110 /* 'n' */, 111 /* 'o' */], 5);
export const s_7_70: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 98 /* 'b' */, 98 /* 'b' */, 101 /* 'e' */, 114 /* 'r' */, 111 /* 'o' */], 8);
export const s_7_71: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 101 /* 'e' */, 98 /* 'b' */, 98 /* 'b' */, 101 /* 'e' */, 114 /* 'r' */, 111 /* 'o' */], 8);
export const s_7_72: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 114 /* 'r' */, 111 /* 'o' */], 6);
export const s_7_73: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 114 /* 'r' */, 111 /* 'o' */], 6);
export const s_7_74: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 114 /* 'r' */, 111 /* 'o' */], 6);
export const s_7_75: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 111 /* 'o' */], 3);
export const s_7_76: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 111 /* 'o' */], 3);
export const s_7_77: Ptr = byteArray([117 /* 'u' */, 116 /* 't' */, 111 /* 'o' */], 3);
export const s_7_78: Ptr = byteArray([97 /* 'a' */, 118 /* 'v' */, 111 /* 'o' */], 3);
export const s_7_79: Ptr = byteArray([101 /* 'e' */, 118 /* 'v' */, 111 /* 'o' */], 3);
export const s_7_80: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 111 /* 'o' */], 3);
export const s_7_81: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */], 2);
export const s_7_82: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */], 2);
export const s_7_83: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xa0], 4);
export const s_7_84: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xa0], 4);
export const s_7_85: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xb2], 4);
export const s_7_86: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xb2], 4);
export const a_7: among[] = structArray(among, 87, [{ s_size: 4, s: s_7_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_1, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_2, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_3, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_4, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_5, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_6, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_7, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_7_8, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_7_9, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_10, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_11, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_12, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_13, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_14, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_15, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_16, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_7_17, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_7_18, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_7_19, substring_i: -3, result: 1, function: 0 }, { s_size: 3, s: s_7_20, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_7_21, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_7_22, substring_i: -2, result: 1, function: 0 }, { s_size: 3, s: s_7_23, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_7_24, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_7_25, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_26, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_27, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_28, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_29, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_30, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_31, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_32, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_33, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_34, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_35, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_7_36, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_7_37, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_38, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_39, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_40, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_41, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_42, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_43, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_44, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_45, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_46, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_7_47, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_7_48, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_7_49, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_7_50, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_7_51, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_7_52, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_53, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_54, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_7_55, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_7_56, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_7_57, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_58, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_7_59, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_7_60, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_7_61, substring_i: -3, result: 1, function: 0 }, { s_size: 5, s: s_7_62, substring_i: -4, result: 1, function: 0 }, { s_size: 6, s: s_7_63, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_7_64, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_65, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_7_66, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_7_67, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_7_68, substring_i: -3, result: 1, function: 0 }, { s_size: 5, s: s_7_69, substring_i: -4, result: 1, function: 0 }, { s_size: 8, s: s_7_70, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_7_71, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_7_72, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_7_73, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_7_74, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_75, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_76, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_77, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_78, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_79, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_80, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_7_81, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_7_82, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_83, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_84, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_85, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_86, substring_i: 0, result: 1, function: 0 }]);
export const g_v: Ptr = byteArray([17, 65, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128, 128, 8, 2, 1], 20);
export const g_AEIO: Ptr = byteArray([17, 65, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128, 128, 8, 2], 19);
export const g_CG: Ptr = byteArray([17], 1);

export function r_prelude(z: SN_env): number {
  let v_2: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  let among_var: number = 0;
  {
    const v_1: number = z.c;
    while (true) {
      lab0: {
        v_2 = z.c;
        z.bra = z.c;
        among_var = find_among(z, firstOf(a_0), 7, null);
        z.ket = z.c;
        switch (among_var) {
          case 1:
            {
              const ret: number = slice_from_s(z, 2, s_0);
              if (ret < 0) {
                return ret;
              }
            }
            break;
          case 2:
            {
              const ret: number = slice_from_s(z, 2, s_1);
              if (ret < 0) {
                return ret;
              }
            }
            break;
          case 3:
            {
              const ret: number = slice_from_s(z, 2, s_2);
              if (ret < 0) {
                return ret;
              }
            }
            break;
          case 4:
            {
              const ret: number = slice_from_s(z, 2, s_3);
              if (ret < 0) {
                return ret;
              }
            }
            break;
          case 5:
            {
              const ret: number = slice_from_s(z, 2, s_4);
              if (ret < 0) {
                return ret;
              }
            }
            break;
          case 6:
            {
              const ret: number = slice_from_s(z, 2, s_5);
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
      z.c = v_2;
      break;
    }
    z.c = v_1;
  }
  while (true) {
    lab1: {
      v_3 = z.c;
      while (true) {
        lab2: {
          v_4 = z.c;
          if (in_grouping_U(z, g_v, 97, 249, 0)) {
            break lab2;
          }
          z.bra = z.c;
          do {
            lab3: {
              v_5 = z.c;
              if (z.c === z.l || z.p.$u8(z.c) !== 117 /* 'u' */) {
                break lab3;
              }
              z.c++;
              z.ket = z.c;
              if (in_grouping_U(z, g_v, 97, 249, 0)) {
                break lab3;
              }
              {
                const ret: number = slice_from_s(z, 1, s_6);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            }
            z.c = v_5;
            if (z.c === z.l || z.p.$u8(z.c) !== 105 /* 'i' */) {
              break lab2;
            }
            z.c++;
            z.ket = z.c;
            if (in_grouping_U(z, g_v, 97, 249, 0)) {
              break lab2;
            }
            {
              const ret: number = slice_from_s(z, 1, s_7);
              if (ret < 0) {
                return ret;
              }
            }
          } while (false);
          z.c = v_4;
          break;
        }
        z.c = v_4;
        {
          const ret: number = skip_utf8(z.p, z.c, z.l, 1);
          if (ret < 0) {
            break lab1;
          }
          z.c = ret;
        }
      }
      continue;
    }
    z.c = v_3;
    break;
  }
  return 1;
}

export function r_mark_regions(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  (z as any as SN_local).i_pV = z.l;
  (z as any as SN_local).i_p1 = z.l;
  (z as any as SN_local).i_p2 = z.l;
  {
    lab0: {
      v_1 = z.c;
      do {
        lab1: {
          v_2 = z.c;
          if (in_grouping_U(z, g_v, 97, 249, 0)) {
            break lab1;
          }
          do {
            lab2: {
              v_3 = z.c;
              if (out_grouping_U(z, g_v, 97, 249, 0)) {
                break lab2;
              }
              {
                const ret: number = out_grouping_U(z, g_v, 97, 249, 1);
                if (ret < 0) {
                  break lab2;
                }
                z.c += ret;
              }
              break;
            }
            z.c = v_3;
            if (in_grouping_U(z, g_v, 97, 249, 0)) {
              break lab1;
            }
            {
              const ret: number = in_grouping_U(z, g_v, 97, 249, 1);
              if (ret < 0) {
                break lab1;
              }
              z.c += ret;
            }
          } while (false);
          break;
        }
        lab3: {
          z.c = v_2;
          if (eq_s(z, 5, s_8) === 0) {
            break lab3;
          }
          break;
        }
        z.c = v_2;
        if (out_grouping_U(z, g_v, 97, 249, 0)) {
          break lab0;
        }
        do {
          lab4: {
            v_4 = z.c;
            if (out_grouping_U(z, g_v, 97, 249, 0)) {
              break lab4;
            }
            {
              const ret: number = out_grouping_U(z, g_v, 97, 249, 1);
              if (ret < 0) {
                break lab4;
              }
              z.c += ret;
            }
            break;
          }
          z.c = v_4;
          if (in_grouping_U(z, g_v, 97, 249, 0)) {
            break lab0;
          }
          {
            const ret: number = skip_utf8(z.p, z.c, z.l, 1);
            if (ret < 0) {
              break lab0;
            }
            z.c = ret;
          }
        } while (false);
      } while (false);
      (z as any as SN_local).i_pV = z.c;
    }
    z.c = v_1;
  }
  {
    lab5: {
      v_5 = z.c;
      {
        const ret: number = out_grouping_U(z, g_v, 97, 249, 1);
        if (ret < 0) {
          break lab5;
        }
        z.c += ret;
      }
      {
        const ret: number = in_grouping_U(z, g_v, 97, 249, 1);
        if (ret < 0) {
          break lab5;
        }
        z.c += ret;
      }
      (z as any as SN_local).i_p1 = z.c;
      {
        const ret: number = out_grouping_U(z, g_v, 97, 249, 1);
        if (ret < 0) {
          break lab5;
        }
        z.c += ret;
      }
      {
        const ret: number = in_grouping_U(z, g_v, 97, 249, 1);
        if (ret < 0) {
          break lab5;
        }
        z.c += ret;
      }
      (z as any as SN_local).i_p2 = z.c;
    }
    z.c = v_5;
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
      if (z.c >= z.l || z.p.$u8(z.c + 0) !== 73 && z.p.$u8(z.c + 0) !== 85) {
        among_var = 3;
      } else {
        among_var = find_among(z, firstOf(a_1), 3, null);
      }
      z.ket = z.c;
      switch (among_var) {
        case 1:
          {
            const ret: number = slice_from_s(z, 1, s_9);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 2:
          {
            const ret: number = slice_from_s(z, 1, s_10);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 3:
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

export function r_attached_pronoun(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (33314 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_2), 37, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 111 && z.p.$u8(z.c - 1) !== 114) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_3), 5, null);
  if (among_var === 0) {
    return 0;
  }
  {
    const ret: number = r_RV(z);
    if (ret <= 0) {
      return ret;
    }
  }
  switch (among_var) {
    case 1:
      {
        const ret: number = slice_del(z);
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
  }
  return 1;
}

export function r_standard_suffix(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  among_var = find_among_b(z, firstOf(a_6), 51, null);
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
          if (eq_s_b(z, 2, s_12) === 0) {
            z.c = z.l - v_1;
            break lab0;
          }
          z.bra = z.c;
          {
            const ret: number = r_R2(z);
            if (ret === 0) {
              z.c = z.l - v_1;
              break lab0;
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
        const ret: number = slice_from_s(z, 3, s_13);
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
        const ret: number = slice_from_s(z, 1, s_14);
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
        const ret: number = slice_from_s(z, 4, s_15);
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
      break;
    case 7:
      {
        const ret: number = r_R1(z);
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
        lab1: {
          v_2 = z.l - z.c;
          z.ket = z.c;
          if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (4722696 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
            z.c = z.l - v_2;
            break lab1;
          }
          among_var = find_among_b(z, firstOf(a_4), 4, null);
          if (among_var === 0) {
            z.c = z.l - v_2;
            break lab1;
          }
          z.bra = z.c;
          {
            const ret: number = r_R2(z);
            if (ret === 0) {
              z.c = z.l - v_2;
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
          switch (among_var) {
            case 1:
              z.ket = z.c;
              if (eq_s_b(z, 2, s_16) === 0) {
                z.c = z.l - v_2;
                break lab1;
              }
              z.bra = z.c;
              {
                const ret: number = r_R2(z);
                if (ret === 0) {
                  z.c = z.l - v_2;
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
        lab2: {
          v_3 = z.l - z.c;
          z.ket = z.c;
          if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (4198408 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
            z.c = z.l - v_3;
            break lab2;
          }
          if (find_among_b(z, firstOf(a_5), 3, null) === 0) {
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
        }
      }
      break;
    case 9:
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
        lab3: {
          v_4 = z.l - z.c;
          z.ket = z.c;
          if (eq_s_b(z, 2, s_17) === 0) {
            z.c = z.l - v_4;
            break lab3;
          }
          z.bra = z.c;
          {
            const ret: number = r_R2(z);
            if (ret === 0) {
              z.c = z.l - v_4;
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
          z.ket = z.c;
          if (eq_s_b(z, 2, s_18) === 0) {
            z.c = z.l - v_4;
            break lab3;
          }
          z.bra = z.c;
          {
            const ret: number = r_R2(z);
            if (ret === 0) {
              z.c = z.l - v_4;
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
        }
      }
      break;
  }
  return 1;
}

export function r_verb_suffix(z: SN_env): number {
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_pV) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_pV;
    z.ket = z.c;
    if (find_among_b(z, firstOf(a_7), 87, null) === 0) {
      z.lb = v_1;
      return 0;
    }
    z.bra = z.c;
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

export function r_vowel_suffix(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      if (in_grouping_b_U(z, g_AEIO, 97, 242, 0)) {
        z.c = z.l - v_1;
        break lab0;
      }
      z.bra = z.c;
      {
        const ret: number = r_RV(z);
        if (ret === 0) {
          z.c = z.l - v_1;
          break lab0;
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
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 105 /* 'i' */) {
        z.c = z.l - v_1;
        break lab0;
      }
      z.c--;
      z.bra = z.c;
      {
        const ret: number = r_RV(z);
        if (ret === 0) {
          z.c = z.l - v_1;
          break lab0;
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
    }
  }
  {
    lab1: {
      v_2 = z.l - z.c;
      z.ket = z.c;
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 104 /* 'h' */) {
        z.c = z.l - v_2;
        break lab1;
      }
      z.c--;
      z.bra = z.c;
      if (in_grouping_b_U(z, g_CG, 99, 103, 0)) {
        z.c = z.l - v_2;
        break lab1;
      }
      {
        const ret: number = r_RV(z);
        if (ret === 0) {
          z.c = z.l - v_2;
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
    }
  }
  return 1;
}

export function italian_UTF_8_stem(z: SN_env): number {
  let v_3: number = 0;
  let v_4: number = 0;
  {
    const v_1: number = z.c;
    {
      const ret: number = r_prelude(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_1;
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
    const v_2: number = z.l - z.c;
    {
      const ret: number = r_attached_pronoun(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_2;
  }
  {
    lab0: {
      v_3 = z.l - z.c;
      do {
        lab1: {
          v_4 = z.l - z.c;
          {
            const ret: number = r_standard_suffix(z);
            if (ret === 0) {
              break lab1;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        z.c = z.l - v_4;
        {
          const ret: number = r_verb_suffix(z);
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
    const v_5: number = z.l - z.c;
    {
      const ret: number = r_vowel_suffix(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_5;
  }
  z.c = z.lb;
  {
    const v_6: number = z.c;
    {
      const ret: number = r_postlude(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_6;
  }
  return 1;
}

export function italian_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).i_p2 = 0;
    (z as any as SN_local).i_p1 = 0;
    (z as any as SN_local).i_pV = 0;
  }
  return z;
}

export function italian_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
