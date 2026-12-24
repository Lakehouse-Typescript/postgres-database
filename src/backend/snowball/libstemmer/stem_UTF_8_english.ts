// Generated from english.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { eq_s_b, find_among, find_among_b, in_grouping_U, in_grouping_b_U, out_grouping_U, out_grouping_b_U, skip_b_utf8, skip_utf8, slice_del, slice_from_s } from './utilities.ts';
import { SN_env } from '../../../include/snowball/libstemmer/api.ts';
import { among } from '../../../include/snowball/libstemmer/snowball_runtime.ts';
import { Layout, Ptr, bare, byteArray, elemAt, firstOf, sizeof, structArray } from '../../../runtime/c.ts';

export class SN_local extends bare(SN_env) {
  i_p2: number = 0;
  i_p1: number = 0;
  b_Y_found: number = 0;
  constructor() { super(); this.p$v = null; this.p$p = null; this.c = 0; this.l = 0; this.lb = 0; this.bra = 0; this.ket = 0; this.af = 0; }
  $copy(s: any): void { super.$copy(s); this.i_p2 = s.i_p2; this.i_p1 = s.i_p1; this.b_Y_found = s.b_Y_found; }
  $clear(): void { super.$clear(); this.i_p2 = 0; this.i_p1 = 0; this.b_Y_found = 0; }
  static at(p: SN_local, i: number): SN_local { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["i_p2", 32, "i32", 0], ["i_p1", 36, "i32", 0], ["b_Y_found", 40, "u8", 0]];
}

export const s_0: Ptr = byteArray([89 /* 'Y' */], 1);
export const s_1: Ptr = byteArray([89 /* 'Y' */], 1);
export const s_2: Ptr = byteArray([112 /* 'p' */, 97 /* 'a' */, 115 /* 's' */, 116 /* 't' */], 4);
export const s_3: Ptr = byteArray([115 /* 's' */, 115 /* 's' */], 2);
export const s_4: Ptr = byteArray([105 /* 'i' */], 1);
export const s_5: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */], 2);
export const s_6: Ptr = byteArray([101 /* 'e' */, 101 /* 'e' */], 2);
export const s_7: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */], 2);
export const s_8: Ptr = byteArray([101 /* 'e' */], 1);
export const s_9: Ptr = byteArray([101 /* 'e' */], 1);
export const s_10: Ptr = byteArray([105 /* 'i' */], 1);
export const s_11: Ptr = byteArray([116 /* 't' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */], 4);
export const s_12: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 99 /* 'c' */, 101 /* 'e' */], 4);
export const s_13: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 99 /* 'c' */, 101 /* 'e' */], 4);
export const s_14: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */], 4);
export const s_15: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 3);
export const s_16: Ptr = byteArray([105 /* 'i' */, 122 /* 'z' */, 101 /* 'e' */], 3);
export const s_17: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 3);
export const s_18: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */], 2);
export const s_19: Ptr = byteArray([102 /* 'f' */, 117 /* 'u' */, 108 /* 'l' */], 3);
export const s_20: Ptr = byteArray([111 /* 'o' */, 117 /* 'u' */, 115 /* 's' */], 3);
export const s_21: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 101 /* 'e' */], 3);
export const s_22: Ptr = byteArray([98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */], 3);
export const s_23: Ptr = byteArray([111 /* 'o' */, 103 /* 'g' */], 2);
export const s_24: Ptr = byteArray([111 /* 'o' */, 103 /* 'g' */], 2);
export const s_25: Ptr = byteArray([108 /* 'l' */, 101 /* 'e' */, 115 /* 's' */, 115 /* 's' */], 4);
export const s_26: Ptr = byteArray([116 /* 't' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */], 4);
export const s_27: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 3);
export const s_28: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */], 2);
export const s_29: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */], 2);
export const s_30: Ptr = byteArray([115 /* 's' */, 107 /* 'k' */, 105 /* 'i' */], 3);
export const s_31: Ptr = byteArray([115 /* 's' */, 107 /* 'k' */, 121 /* 'y' */], 3);
export const s_32: Ptr = byteArray([105 /* 'i' */, 100 /* 'd' */, 108 /* 'l' */], 3);
export const s_33: Ptr = byteArray([103 /* 'g' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 108 /* 'l' */], 5);
export const s_34: Ptr = byteArray([117 /* 'u' */, 103 /* 'g' */, 108 /* 'l' */, 105 /* 'i' */], 4);
export const s_35: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */, 114 /* 'r' */, 108 /* 'l' */, 105 /* 'i' */], 5);
export const s_36: Ptr = byteArray([111 /* 'o' */, 110 /* 'n' */, 108 /* 'l' */, 105 /* 'i' */], 4);
export const s_37: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */, 103 /* 'g' */, 108 /* 'l' */], 5);
export const s_38: Ptr = byteArray([121 /* 'y' */], 1);
export const s_0_0: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 115 /* 's' */, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_0_1: Ptr = byteArray([99 /* 'c' */, 111 /* 'o' */, 109 /* 'm' */, 109 /* 'm' */, 117 /* 'u' */, 110 /* 'n' */], 6);
export const s_0_2: Ptr = byteArray([101 /* 'e' */, 109 /* 'm' */, 101 /* 'e' */, 114 /* 'r' */, 103 /* 'g' */], 5);
export const s_0_3: Ptr = byteArray([103 /* 'g' */, 101 /* 'e' */, 110 /* 'n' */, 101 /* 'e' */, 114 /* 'r' */], 5);
export const s_0_4: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 116 /* 't' */, 101 /* 'e' */, 114 /* 'r' */], 5);
export const s_0_5: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */, 114 /* 'r' */], 5);
export const s_0_6: Ptr = byteArray([111 /* 'o' */, 114 /* 'r' */, 103 /* 'g' */, 97 /* 'a' */, 110 /* 'n' */], 5);
export const s_0_7: Ptr = byteArray([112 /* 'p' */, 97 /* 'a' */, 115 /* 's' */, 116 /* 't' */], 4);
export const s_0_8: Ptr = byteArray([117 /* 'u' */, 110 /* 'n' */, 105 /* 'i' */, 118 /* 'v' */, 101 /* 'e' */, 114 /* 'r' */, 115 /* 's' */], 7);
export const a_0: among[] = structArray(among, 9, [{ s_size: 5, s: s_0_0, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_0_1, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_0_2, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_0_3, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_0_4, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_0_5, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_0_6, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_0_7, substring_i: 0, result: -1, function: 0 }, { s_size: 7, s: s_0_8, substring_i: 0, result: -1, function: 0 }]);
export const s_1_0: Ptr = byteArray([39 /* ''' */], 1);
export const s_1_1: Ptr = byteArray([39 /* ''' */, 115 /* 's' */, 39 /* ''' */], 3);
export const s_1_2: Ptr = byteArray([39 /* ''' */, 115 /* 's' */], 2);
export const a_1: among[] = structArray(among, 3, [{ s_size: 1, s: s_1_0, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_1, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_1_2, substring_i: 0, result: 1, function: 0 }]);
export const s_2_0: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 100 /* 'd' */], 3);
export const s_2_1: Ptr = byteArray([115 /* 's' */], 1);
export const s_2_2: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */], 3);
export const s_2_3: Ptr = byteArray([115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_2_4: Ptr = byteArray([115 /* 's' */, 115 /* 's' */], 2);
export const s_2_5: Ptr = byteArray([117 /* 'u' */, 115 /* 's' */], 2);
export const a_2: among[] = structArray(among, 6, [{ s_size: 3, s: s_2_0, substring_i: 0, result: 2, function: 0 }, { s_size: 1, s: s_2_1, substring_i: 0, result: 3, function: 0 }, { s_size: 3, s: s_2_2, substring_i: -1, result: 2, function: 0 }, { s_size: 4, s: s_2_3, substring_i: -2, result: 1, function: 0 }, { s_size: 2, s: s_2_4, substring_i: -3, result: -1, function: 0 }, { s_size: 2, s: s_2_5, substring_i: -4, result: -1, function: 0 }]);
export const s_3_0: Ptr = byteArray([115 /* 's' */, 117 /* 'u' */, 99 /* 'c' */, 99 /* 'c' */], 4);
export const s_3_1: Ptr = byteArray([112 /* 'p' */, 114 /* 'r' */, 111 /* 'o' */, 99 /* 'c' */], 4);
export const s_3_2: Ptr = byteArray([101 /* 'e' */, 120 /* 'x' */, 99 /* 'c' */], 3);
export const a_3: among[] = structArray(among, 3, [{ s_size: 4, s: s_3_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_1, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_2, substring_i: 0, result: 1, function: 0 }]);
export const s_4_0: Ptr = byteArray([101 /* 'e' */, 118 /* 'v' */, 101 /* 'e' */, 110 /* 'n' */], 4);
export const s_4_1: Ptr = byteArray([99 /* 'c' */, 97 /* 'a' */, 110 /* 'n' */, 110 /* 'n' */], 4);
export const s_4_2: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 110 /* 'n' */], 3);
export const s_4_3: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */, 114 /* 'r' */, 114 /* 'r' */], 4);
export const s_4_4: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 114 /* 'r' */, 114 /* 'r' */], 4);
export const s_4_5: Ptr = byteArray([111 /* 'o' */, 117 /* 'u' */, 116 /* 't' */], 3);
export const s_4_6: Ptr = byteArray([121 /* 'y' */], 1);
export const a_4: among[] = structArray(among, 7, [{ s_size: 4, s: s_4_0, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_4_1, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_4_2, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_4_3, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_4_4, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_4_5, substring_i: 0, result: 2, function: 0 }, { s_size: 1, s: s_4_6, substring_i: 0, result: 1, function: 0 }]);
export const s_5_1: Ptr = byteArray([101 /* 'e' */, 100 /* 'd' */], 2);
export const s_5_2: Ptr = byteArray([101 /* 'e' */, 101 /* 'e' */, 100 /* 'd' */], 3);
export const s_5_3: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 103 /* 'g' */], 3);
export const s_5_4: Ptr = byteArray([101 /* 'e' */, 100 /* 'd' */, 108 /* 'l' */, 121 /* 'y' */], 4);
export const s_5_5: Ptr = byteArray([101 /* 'e' */, 101 /* 'e' */, 100 /* 'd' */, 108 /* 'l' */, 121 /* 'y' */], 5);
export const s_5_6: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 103 /* 'g' */, 108 /* 'l' */, 121 /* 'y' */], 5);
export const a_5: among[] = structArray(among, 7, [{ s_size: 0, s: null, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_5_1, substring_i: -1, result: 2, function: 0 }, { s_size: 3, s: s_5_2, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_5_3, substring_i: -3, result: 3, function: 0 }, { s_size: 4, s: s_5_4, substring_i: -4, result: 2, function: 0 }, { s_size: 5, s: s_5_5, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_5_6, substring_i: -6, result: 2, function: 0 }]);
export const s_6_1: Ptr = byteArray([98 /* 'b' */, 98 /* 'b' */], 2);
export const s_6_2: Ptr = byteArray([100 /* 'd' */, 100 /* 'd' */], 2);
export const s_6_3: Ptr = byteArray([102 /* 'f' */, 102 /* 'f' */], 2);
export const s_6_4: Ptr = byteArray([103 /* 'g' */, 103 /* 'g' */], 2);
export const s_6_5: Ptr = byteArray([98 /* 'b' */, 108 /* 'l' */], 2);
export const s_6_6: Ptr = byteArray([109 /* 'm' */, 109 /* 'm' */], 2);
export const s_6_7: Ptr = byteArray([110 /* 'n' */, 110 /* 'n' */], 2);
export const s_6_8: Ptr = byteArray([112 /* 'p' */, 112 /* 'p' */], 2);
export const s_6_9: Ptr = byteArray([114 /* 'r' */, 114 /* 'r' */], 2);
export const s_6_10: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */], 2);
export const s_6_11: Ptr = byteArray([116 /* 't' */, 116 /* 't' */], 2);
export const s_6_12: Ptr = byteArray([105 /* 'i' */, 122 /* 'z' */], 2);
export const a_6: among[] = structArray(among, 13, [{ s_size: 0, s: null, substring_i: 0, result: 3, function: 0 }, { s_size: 2, s: s_6_1, substring_i: -1, result: 2, function: 0 }, { s_size: 2, s: s_6_2, substring_i: -2, result: 2, function: 0 }, { s_size: 2, s: s_6_3, substring_i: -3, result: 2, function: 0 }, { s_size: 2, s: s_6_4, substring_i: -4, result: 2, function: 0 }, { s_size: 2, s: s_6_5, substring_i: -5, result: 1, function: 0 }, { s_size: 2, s: s_6_6, substring_i: -6, result: 2, function: 0 }, { s_size: 2, s: s_6_7, substring_i: -7, result: 2, function: 0 }, { s_size: 2, s: s_6_8, substring_i: -8, result: 2, function: 0 }, { s_size: 2, s: s_6_9, substring_i: -9, result: 2, function: 0 }, { s_size: 2, s: s_6_10, substring_i: -10, result: 1, function: 0 }, { s_size: 2, s: s_6_11, substring_i: -11, result: 2, function: 0 }, { s_size: 2, s: s_6_12, substring_i: -12, result: 1, function: 0 }]);
export const s_7_0: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 99 /* 'c' */, 105 /* 'i' */], 4);
export const s_7_1: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 99 /* 'c' */, 105 /* 'i' */], 4);
export const s_7_2: Ptr = byteArray([111 /* 'o' */, 103 /* 'g' */, 105 /* 'i' */], 3);
export const s_7_3: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */], 2);
export const s_7_4: Ptr = byteArray([98 /* 'b' */, 108 /* 'l' */, 105 /* 'i' */], 3);
export const s_7_5: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 108 /* 'l' */, 105 /* 'i' */], 4);
export const s_7_6: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 108 /* 'l' */, 105 /* 'i' */], 4);
export const s_7_7: Ptr = byteArray([102 /* 'f' */, 117 /* 'u' */, 108 /* 'l' */, 108 /* 'l' */, 105 /* 'i' */], 5);
export const s_7_8: Ptr = byteArray([108 /* 'l' */, 101 /* 'e' */, 115 /* 's' */, 115 /* 's' */, 108 /* 'l' */, 105 /* 'i' */], 6);
export const s_7_9: Ptr = byteArray([111 /* 'o' */, 117 /* 'u' */, 115 /* 's' */, 108 /* 'l' */, 105 /* 'i' */], 5);
export const s_7_10: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 108 /* 'l' */, 105 /* 'i' */], 5);
export const s_7_11: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 105 /* 'i' */, 116 /* 't' */, 105 /* 'i' */], 5);
export const s_7_12: Ptr = byteArray([98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */, 105 /* 'i' */, 116 /* 't' */, 105 /* 'i' */], 6);
export const s_7_13: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 105 /* 'i' */, 116 /* 't' */, 105 /* 'i' */], 5);
export const s_7_14: Ptr = byteArray([116 /* 't' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 97 /* 'a' */, 108 /* 'l' */], 6);
export const s_7_15: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 97 /* 'a' */, 108 /* 'l' */], 7);
export const s_7_16: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 105 /* 'i' */, 115 /* 's' */, 109 /* 'm' */], 5);
export const s_7_17: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */], 5);
export const s_7_18: Ptr = byteArray([105 /* 'i' */, 122 /* 'z' */, 97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */], 7);
export const s_7_19: Ptr = byteArray([105 /* 'i' */, 122 /* 'z' */, 101 /* 'e' */, 114 /* 'r' */], 4);
export const s_7_20: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 111 /* 'o' */, 114 /* 'r' */], 4);
export const s_7_21: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 101 /* 'e' */, 110 /* 'n' */, 101 /* 'e' */, 115 /* 's' */, 115 /* 's' */], 7);
export const s_7_22: Ptr = byteArray([102 /* 'f' */, 117 /* 'u' */, 108 /* 'l' */, 110 /* 'n' */, 101 /* 'e' */, 115 /* 's' */, 115 /* 's' */], 7);
export const s_7_23: Ptr = byteArray([111 /* 'o' */, 117 /* 'u' */, 115 /* 's' */, 110 /* 'n' */, 101 /* 'e' */, 115 /* 's' */, 115 /* 's' */], 7);
export const s_7_24: Ptr = byteArray([111 /* 'o' */, 103 /* 'g' */, 105 /* 'i' */, 115 /* 's' */, 116 /* 't' */], 5);
export const a_7: among[] = structArray(among, 25, [{ s_size: 4, s: s_7_0, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_7_1, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_7_2, substring_i: 0, result: 14, function: 0 }, { s_size: 2, s: s_7_3, substring_i: 0, result: 16, function: 0 }, { s_size: 3, s: s_7_4, substring_i: -1, result: 12, function: 0 }, { s_size: 4, s: s_7_5, substring_i: -1, result: 4, function: 0 }, { s_size: 4, s: s_7_6, substring_i: -3, result: 8, function: 0 }, { s_size: 5, s: s_7_7, substring_i: -4, result: 9, function: 0 }, { s_size: 6, s: s_7_8, substring_i: -5, result: 15, function: 0 }, { s_size: 5, s: s_7_9, substring_i: -6, result: 10, function: 0 }, { s_size: 5, s: s_7_10, substring_i: -7, result: 5, function: 0 }, { s_size: 5, s: s_7_11, substring_i: 0, result: 8, function: 0 }, { s_size: 6, s: s_7_12, substring_i: 0, result: 12, function: 0 }, { s_size: 5, s: s_7_13, substring_i: 0, result: 11, function: 0 }, { s_size: 6, s: s_7_14, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_7_15, substring_i: -1, result: 7, function: 0 }, { s_size: 5, s: s_7_16, substring_i: 0, result: 8, function: 0 }, { s_size: 5, s: s_7_17, substring_i: 0, result: 7, function: 0 }, { s_size: 7, s: s_7_18, substring_i: -1, result: 6, function: 0 }, { s_size: 4, s: s_7_19, substring_i: 0, result: 6, function: 0 }, { s_size: 4, s: s_7_20, substring_i: 0, result: 7, function: 0 }, { s_size: 7, s: s_7_21, substring_i: 0, result: 11, function: 0 }, { s_size: 7, s: s_7_22, substring_i: 0, result: 9, function: 0 }, { s_size: 7, s: s_7_23, substring_i: 0, result: 10, function: 0 }, { s_size: 5, s: s_7_24, substring_i: 0, result: 13, function: 0 }]);
export const s_8_0: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_8_1: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 118 /* 'v' */, 101 /* 'e' */], 5);
export const s_8_2: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 105 /* 'i' */, 122 /* 'z' */, 101 /* 'e' */], 5);
export const s_8_3: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 105 /* 'i' */, 116 /* 't' */, 105 /* 'i' */], 5);
export const s_8_4: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 97 /* 'a' */, 108 /* 'l' */], 4);
export const s_8_5: Ptr = byteArray([116 /* 't' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 97 /* 'a' */, 108 /* 'l' */], 6);
export const s_8_6: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 97 /* 'a' */, 108 /* 'l' */], 7);
export const s_8_7: Ptr = byteArray([102 /* 'f' */, 117 /* 'u' */, 108 /* 'l' */], 3);
export const s_8_8: Ptr = byteArray([110 /* 'n' */, 101 /* 'e' */, 115 /* 's' */, 115 /* 's' */], 4);
export const a_8: among[] = structArray(among, 9, [{ s_size: 5, s: s_8_0, substring_i: 0, result: 4, function: 0 }, { s_size: 5, s: s_8_1, substring_i: 0, result: 6, function: 0 }, { s_size: 5, s: s_8_2, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_8_3, substring_i: 0, result: 4, function: 0 }, { s_size: 4, s: s_8_4, substring_i: 0, result: 4, function: 0 }, { s_size: 6, s: s_8_5, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_8_6, substring_i: -1, result: 2, function: 0 }, { s_size: 3, s: s_8_7, substring_i: 0, result: 5, function: 0 }, { s_size: 4, s: s_8_8, substring_i: 0, result: 5, function: 0 }]);
export const s_9_0: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */], 2);
export const s_9_1: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 99 /* 'c' */, 101 /* 'e' */], 4);
export const s_9_2: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 99 /* 'c' */, 101 /* 'e' */], 4);
export const s_9_3: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */], 4);
export const s_9_4: Ptr = byteArray([105 /* 'i' */, 98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */], 4);
export const s_9_5: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 3);
export const s_9_6: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 101 /* 'e' */], 3);
export const s_9_7: Ptr = byteArray([105 /* 'i' */, 122 /* 'z' */, 101 /* 'e' */], 3);
export const s_9_8: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 105 /* 'i' */], 3);
export const s_9_9: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */], 2);
export const s_9_10: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 109 /* 'm' */], 3);
export const s_9_11: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */], 3);
export const s_9_12: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */], 2);
export const s_9_13: Ptr = byteArray([111 /* 'o' */, 117 /* 'u' */, 115 /* 's' */], 3);
export const s_9_14: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */], 3);
export const s_9_15: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 3);
export const s_9_16: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 4);
export const s_9_17: Ptr = byteArray([101 /* 'e' */, 109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 5);
export const a_9: among[] = structArray(among, 18, [{ s_size: 2, s: s_9_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_9_1, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_9_2, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_9_3, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_9_4, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_9_5, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_9_6, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_9_7, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_9_8, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_9_9, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_9_10, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_9_11, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_9_12, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_9_13, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_9_14, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_9_15, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_9_16, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_9_17, substring_i: -1, result: 1, function: 0 }]);
export const s_10_0: Ptr = byteArray([101 /* 'e' */], 1);
export const s_10_1: Ptr = byteArray([108 /* 'l' */], 1);
export const a_10: among[] = structArray(among, 2, [{ s_size: 1, s: s_10_0, substring_i: 0, result: 1, function: 0 }, { s_size: 1, s: s_10_1, substring_i: 0, result: 2, function: 0 }]);
export const s_11_0: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 100 /* 'd' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_11_1: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 108 /* 'l' */, 97 /* 'a' */, 115 /* 's' */], 5);
export const s_11_2: Ptr = byteArray([98 /* 'b' */, 105 /* 'i' */, 97 /* 'a' */, 115 /* 's' */], 4);
export const s_11_3: Ptr = byteArray([99 /* 'c' */, 111 /* 'o' */, 115 /* 's' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 6);
export const s_11_4: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */, 114 /* 'r' */, 108 /* 'l' */, 121 /* 'y' */], 5);
export const s_11_5: Ptr = byteArray([103 /* 'g' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 108 /* 'l' */, 121 /* 'y' */], 6);
export const s_11_6: Ptr = byteArray([104 /* 'h' */, 111 /* 'o' */, 119 /* 'w' */, 101 /* 'e' */], 4);
export const s_11_7: Ptr = byteArray([105 /* 'i' */, 100 /* 'd' */, 108 /* 'l' */, 121 /* 'y' */], 4);
export const s_11_8: Ptr = byteArray([110 /* 'n' */, 101 /* 'e' */, 119 /* 'w' */, 115 /* 's' */], 4);
export const s_11_9: Ptr = byteArray([111 /* 'o' */, 110 /* 'n' */, 108 /* 'l' */, 121 /* 'y' */], 4);
export const s_11_10: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */, 103 /* 'g' */, 108 /* 'l' */, 121 /* 'y' */], 6);
export const s_11_11: Ptr = byteArray([115 /* 's' */, 107 /* 'k' */, 105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_11_12: Ptr = byteArray([115 /* 's' */, 107 /* 'k' */, 105 /* 'i' */, 115 /* 's' */], 4);
export const s_11_13: Ptr = byteArray([115 /* 's' */, 107 /* 'k' */, 121 /* 'y' */], 3);
export const s_11_14: Ptr = byteArray([117 /* 'u' */, 103 /* 'g' */, 108 /* 'l' */, 121 /* 'y' */], 4);
export const a_11: among[] = structArray(among, 15, [{ s_size: 5, s: s_11_0, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_11_1, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_11_2, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_11_3, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_11_4, substring_i: 0, result: 6, function: 0 }, { s_size: 6, s: s_11_5, substring_i: 0, result: 4, function: 0 }, { s_size: 4, s: s_11_6, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_11_7, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_11_8, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_11_9, substring_i: 0, result: 7, function: 0 }, { s_size: 6, s: s_11_10, substring_i: 0, result: 8, function: 0 }, { s_size: 5, s: s_11_11, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_11_12, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_11_13, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_11_14, substring_i: 0, result: 5, function: 0 }]);
export const g_aeo: Ptr = byteArray([17, 64], 2);
export const g_v: Ptr = byteArray([17, 65, 16, 1], 4);
export const g_v_WXY: Ptr = byteArray([1, 17, 65, 208, 1], 5);
export const g_valid_LI: Ptr = byteArray([55, 141, 2], 3);

export function r_prelude(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  (z as any as SN_local).b_Y_found = 0;
  {
    lab0: {
      v_1 = z.c;
      z.bra = z.c;
      if (z.c === z.l || z.p.$u8(z.c) !== 39 /* ''' */) {
        break lab0;
      }
      z.c++;
      z.ket = z.c;
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
    }
    z.c = v_1;
  }
  {
    lab1: {
      v_2 = z.c;
      z.bra = z.c;
      if (z.c === z.l || z.p.$u8(z.c) !== 121 /* 'y' */) {
        break lab1;
      }
      z.c++;
      z.ket = z.c;
      {
        const ret: number = slice_from_s(z, 1, s_0);
        if (ret < 0) {
          return ret;
        }
      }
      (z as any as SN_local).b_Y_found = 1;
    }
    z.c = v_2;
  }
  {
    const v_3: number = z.c;
    while (true) {
      lab3: {
        v_4 = z.c;
        while (true) {
          lab4: {
            v_5 = z.c;
            if (in_grouping_U(z, g_v, 97, 121, 0)) {
              break lab4;
            }
            z.bra = z.c;
            if (z.c === z.l || z.p.$u8(z.c) !== 121 /* 'y' */) {
              break lab4;
            }
            z.c++;
            z.ket = z.c;
            z.c = v_5;
            break;
          }
          z.c = v_5;
          {
            const ret: number = skip_utf8(z.p, z.c, z.l, 1);
            if (ret < 0) {
              break lab3;
            }
            z.c = ret;
          }
        }
        {
          const ret: number = slice_from_s(z, 1, s_1);
          if (ret < 0) {
            return ret;
          }
        }
        (z as any as SN_local).b_Y_found = 1;
        continue;
      }
      z.c = v_4;
      break;
    }
    z.c = v_3;
  }
  return 1;
}

export function r_mark_regions(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  (z as any as SN_local).i_p1 = z.l;
  (z as any as SN_local).i_p2 = z.l;
  {
    lab0: {
      v_1 = z.c;
      do {
        lab1: {
          v_2 = z.c;
          if (z.c + 3 >= z.l || z.p.$u8(z.c + 3) >> 5 !== 3 || (5513250 >> (z.p.$u8(z.c + 3) & 0x1f) & 1) === 0) {
            break lab1;
          }
          if (find_among(z, firstOf(a_0), 9, null) === 0) {
            break lab1;
          }
          break;
        }
        z.c = v_2;
        {
          const ret: number = out_grouping_U(z, g_v, 97, 121, 1);
          if (ret < 0) {
            break lab0;
          }
          z.c += ret;
        }
        {
          const ret: number = in_grouping_U(z, g_v, 97, 121, 1);
          if (ret < 0) {
            break lab0;
          }
          z.c += ret;
        }
      } while (false);
      (z as any as SN_local).i_p1 = z.c;
      {
        const ret: number = out_grouping_U(z, g_v, 97, 121, 1);
        if (ret < 0) {
          break lab0;
        }
        z.c += ret;
      }
      {
        const ret: number = in_grouping_U(z, g_v, 97, 121, 1);
        if (ret < 0) {
          break lab0;
        }
        z.c += ret;
      }
      (z as any as SN_local).i_p2 = z.c;
    }
    z.c = v_1;
  }
  return 1;
}

export function r_shortv(z: SN_env): number {
  let v_1: number = 0;
  do {
    lab0: {
      v_1 = z.l - z.c;
      if (out_grouping_b_U(z, g_v_WXY, 89, 121, 0)) {
        break lab0;
      }
      if (in_grouping_b_U(z, g_v, 97, 121, 0)) {
        break lab0;
      }
      if (out_grouping_b_U(z, g_v, 97, 121, 0)) {
        break lab0;
      }
      break;
    }
    lab1: {
      z.c = z.l - v_1;
      if (out_grouping_b_U(z, g_v, 97, 121, 0)) {
        break lab1;
      }
      if (in_grouping_b_U(z, g_v, 97, 121, 0)) {
        break lab1;
      }
      if (z.c > z.lb) {
        break lab1;
      }
      break;
    }
    z.c = z.l - v_1;
    if (eq_s_b(z, 4, s_2) === 0) {
      return 0;
    }
  } while (false);
  return 1;
}

export function r_R1(z: SN_env): number {
  return +((z as any as SN_local).i_p1 <= z.c);
}

export function r_R2(z: SN_env): number {
  return +((z as any as SN_local).i_p2 <= z.c);
}

export function r_Step_1a(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let among_var: number = 0;
  {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 39 && z.p.$u8(z.c - 1) !== 115) {
        z.c = z.l - v_1;
        break lab0;
      }
      if (find_among_b(z, firstOf(a_1), 3, null) === 0) {
        z.c = z.l - v_1;
        break lab0;
      }
      z.bra = z.c;
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
    }
  }
  z.ket = z.c;
  if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 100 && z.p.$u8(z.c - 1) !== 115) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_2), 6, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
      {
        const ret: number = slice_from_s(z, 2, s_3);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      do {
        lab1: {
          v_2 = z.l - z.c;
          {
            const ret: number = skip_b_utf8(z.p, z.c, z.lb, 2);
            if (ret < 0) {
              break lab1;
            }
            z.c = ret;
          }
          {
            const ret: number = slice_from_s(z, 1, s_4);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        z.c = z.l - v_2;
        {
          const ret: number = slice_from_s(z, 2, s_5);
          if (ret < 0) {
            return ret;
          }
        }
      } while (false);
      break;
    case 3:
      {
        const ret: number = skip_b_utf8(z.p, z.c, z.lb, 1);
        if (ret < 0) {
          return 0;
        }
        z.c = ret;
      }
      {
        const ret: number = out_grouping_b_U(z, g_v, 97, 121, 1);
        if (ret < 0) {
          return 0;
        }
        z.c -= ret;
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

export function r_Step_1b(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let v_3: number = 0;
  let v_7: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (33554576 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    among_var = -1;
  } else {
    among_var = find_among_b(z, firstOf(a_5), 7, null);
  }
  z.bra = z.c;
  do {
    lab0: {
      v_1 = z.l - z.c;
      switch (among_var) {
        case 1:
          {
            lab1: {
              v_2 = z.l - z.c;
              {
                const ret: number = r_R1(z);
                if (ret === 0) {
                  break lab1;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              do {
                lab2: {
                  v_3 = z.l - z.c;
                  if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) !== 99) {
                    break lab2;
                  }
                  if (find_among_b(z, firstOf(a_3), 3, null) === 0) {
                    break lab2;
                  }
                  if (z.c > z.lb) {
                    break lab2;
                  }
                  break;
                }
                z.c = z.l - v_3;
                {
                  const ret: number = slice_from_s(z, 2, s_6);
                  if (ret < 0) {
                    return ret;
                  }
                }
              } while (false);
            }
            z.c = z.l - v_2;
          }
          break;
        case 2:
          break lab0;
          break;
        case 3:
          if (z.c <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (34881536 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
            break lab0;
          }
          among_var = find_among_b(z, firstOf(a_4), 7, null);
          if (among_var === 0) {
            break lab0;
          }
          switch (among_var) {
            case 1:
              {
                const v_4: number = z.l - z.c;
                if (out_grouping_b_U(z, g_v, 97, 121, 0)) {
                  break lab0;
                }
                if (z.c > z.lb) {
                  break lab0;
                }
                z.c = z.l - v_4;
              }
              z.bra = z.c;
              {
                const ret: number = slice_from_s(z, 2, s_7);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            case 2:
              if (z.c > z.lb) {
                break lab0;
              }
              break;
          }
          break;
      }
      break;
    }
    z.c = z.l - v_1;
    {
      const v_5: number = z.l - z.c;
      {
        const ret: number = out_grouping_b_U(z, g_v, 97, 121, 1);
        if (ret < 0) {
          return 0;
        }
        z.c -= ret;
      }
      z.c = z.l - v_5;
    }
    {
      const ret: number = slice_del(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.ket = z.c;
    z.bra = z.c;
    {
      const v_6: number = z.l - z.c;
      if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (68514004 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
        among_var = 3;
      } else {
        among_var = find_among_b(z, firstOf(a_6), 13, null);
      }
      switch (among_var) {
        case 1:
          {
            const ret: number = slice_from_s(z, 1, s_8);
            if (ret < 0) {
              return ret;
            }
          }
          return 0;
          break;
        case 2:
          {
            lab3: {
              v_7 = z.l - z.c;
              if (in_grouping_b_U(z, g_aeo, 97, 111, 0)) {
                break lab3;
              }
              if (z.c > z.lb) {
                break lab3;
              }
              return 0;
            }
            z.c = z.l - v_7;
          }
          break;
        case 3:
          if (z.c !== (z as any as SN_local).i_p1) {
            return 0;
          }
          {
            const v_8: number = z.l - z.c;
            {
              const ret: number = r_shortv(z);
              if (ret <= 0) {
                return ret;
              }
            }
            z.c = z.l - v_8;
          }
          {
            const ret: number = slice_from_s(z, 1, s_9);
            if (ret < 0) {
              return ret;
            }
          }
          return 0;
          break;
      }
      z.c = z.l - v_6;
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
  } while (false);
  return 1;
}

export function r_Step_1c(z: SN_env): number {
  let v_1: number = 0;
  lab1: {
    z.ket = z.c;
    do {
      lab0: {
        v_1 = z.l - z.c;
        if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 121 /* 'y' */) {
          break lab0;
        }
        z.c--;
        break;
      }
      z.c = z.l - v_1;
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 89 /* 'Y' */) {
        return 0;
      }
      z.c--;
    } while (false);
    z.bra = z.c;
    if (out_grouping_b_U(z, g_v, 97, 121, 0)) {
      return 0;
    }
    if (z.c > z.lb) {
      break lab1;
    }
    return 0;
  }
  {
    const ret: number = slice_from_s(z, 1, s_10);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_Step_2(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (1864192 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_7), 25, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = r_R1(z);
    if (ret <= 0) {
      return ret;
    }
  }
  switch (among_var) {
    case 1:
      {
        const ret: number = slice_from_s(z, 4, s_11);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 4, s_12);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      {
        const ret: number = slice_from_s(z, 4, s_13);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
      {
        const ret: number = slice_from_s(z, 4, s_14);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 5:
      {
        const ret: number = slice_from_s(z, 3, s_15);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 6:
      {
        const ret: number = slice_from_s(z, 3, s_16);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 7:
      {
        const ret: number = slice_from_s(z, 3, s_17);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 8:
      {
        const ret: number = slice_from_s(z, 2, s_18);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 9:
      {
        const ret: number = slice_from_s(z, 3, s_19);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 10:
      {
        const ret: number = slice_from_s(z, 3, s_20);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 11:
      {
        const ret: number = slice_from_s(z, 3, s_21);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 12:
      {
        const ret: number = slice_from_s(z, 3, s_22);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 13:
      {
        const ret: number = slice_from_s(z, 2, s_23);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 14:
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 108 /* 'l' */) {
        return 0;
      }
      z.c--;
      {
        const ret: number = slice_from_s(z, 2, s_24);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 15:
      {
        const ret: number = slice_from_s(z, 4, s_25);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 16:
      if (in_grouping_b_U(z, g_valid_LI, 99, 116, 0)) {
        return 0;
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

export function r_Step_3(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (528928 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_8), 9, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = r_R1(z);
    if (ret <= 0) {
      return ret;
    }
  }
  switch (among_var) {
    case 1:
      {
        const ret: number = slice_from_s(z, 4, s_26);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 3, s_27);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      {
        const ret: number = slice_from_s(z, 2, s_28);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
      {
        const ret: number = slice_from_s(z, 2, s_29);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 5:
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 6:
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
  }
  return 1;
}

export function r_Step_4(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (1864232 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_9), 18, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = r_R2(z);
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
      do {
        lab0: {
          v_1 = z.l - z.c;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 115 /* 's' */) {
            break lab0;
          }
          z.c--;
          break;
        }
        z.c = z.l - v_1;
        if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 116 /* 't' */) {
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
  }
  return 1;
}

export function r_Step_5(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 101 && z.p.$u8(z.c - 1) !== 108) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_10), 2, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
      do {
        lab0: {
          {
            const ret: number = r_R2(z);
            if (ret === 0) {
              break lab0;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        {
          const ret: number = r_R1(z);
          if (ret <= 0) {
            return ret;
          }
        }
        {
          lab1: {
            v_1 = z.l - z.c;
            {
              const ret: number = r_shortv(z);
              if (ret === 0) {
                break lab1;
              }
              if (ret < 0) {
                return ret;
              }
            }
            return 0;
          }
          z.c = z.l - v_1;
        }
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
        const ret: number = r_R2(z);
        if (ret <= 0) {
          return ret;
        }
      }
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 108 /* 'l' */) {
        return 0;
      }
      z.c--;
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

export function r_exception1(z: SN_env): number {
  let among_var: number = 0;
  z.bra = z.c;
  if (z.c + 2 >= z.l || z.p.$u8(z.c + 2) >> 5 !== 3 || (42750482 >> (z.p.$u8(z.c + 2) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among(z, firstOf(a_11), 15, null);
  if (among_var === 0) {
    return 0;
  }
  z.ket = z.c;
  if (z.c < z.l) {
    return 0;
  }
  switch (among_var) {
    case 1:
      {
        const ret: number = slice_from_s(z, 3, s_30);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 3, s_31);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      {
        const ret: number = slice_from_s(z, 3, s_32);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
      {
        const ret: number = slice_from_s(z, 5, s_33);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 5:
      {
        const ret: number = slice_from_s(z, 4, s_34);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 6:
      {
        const ret: number = slice_from_s(z, 5, s_35);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 7:
      {
        const ret: number = slice_from_s(z, 4, s_36);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 8:
      {
        const ret: number = slice_from_s(z, 5, s_37);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_postlude(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  if ((z as any as SN_local).b_Y_found === 0) {
    return 0;
  }
  while (true) {
    lab0: {
      v_1 = z.c;
      while (true) {
        lab1: {
          v_2 = z.c;
          z.bra = z.c;
          if (z.c === z.l || z.p.$u8(z.c) !== 89 /* 'Y' */) {
            break lab1;
          }
          z.c++;
          z.ket = z.c;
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
      {
        const ret: number = slice_from_s(z, 1, s_38);
        if (ret < 0) {
          return ret;
        }
      }
      continue;
    }
    z.c = v_1;
    break;
  }
  return 1;
}

export function english_UTF_8_stem(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  do {
    lab0: {
      v_1 = z.c;
      {
        const ret: number = r_exception1(z);
        if (ret === 0) {
          break lab0;
        }
        if (ret < 0) {
          return ret;
        }
      }
      break;
    }
    lab1: {
      z.c = v_1;
      {
        lab2: {
          v_2 = z.c;
          {
            const ret: number = skip_utf8(z.p, z.c, z.l, 3);
            if (ret < 0) {
              break lab2;
            }
            z.c = ret;
          }
          break lab1;
        }
        z.c = v_2;
      }
      break;
    }
    z.c = v_1;
    {
      const ret: number = r_prelude(z);
      if (ret < 0) {
        return ret;
      }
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
      const v_3: number = z.l - z.c;
      {
        const ret: number = r_Step_1a(z);
        if (ret < 0) {
          return ret;
        }
      }
      z.c = z.l - v_3;
    }
    {
      const v_4: number = z.l - z.c;
      {
        const ret: number = r_Step_1b(z);
        if (ret < 0) {
          return ret;
        }
      }
      z.c = z.l - v_4;
    }
    {
      const v_5: number = z.l - z.c;
      {
        const ret: number = r_Step_1c(z);
        if (ret < 0) {
          return ret;
        }
      }
      z.c = z.l - v_5;
    }
    {
      const v_6: number = z.l - z.c;
      {
        const ret: number = r_Step_2(z);
        if (ret < 0) {
          return ret;
        }
      }
      z.c = z.l - v_6;
    }
    {
      const v_7: number = z.l - z.c;
      {
        const ret: number = r_Step_3(z);
        if (ret < 0) {
          return ret;
        }
      }
      z.c = z.l - v_7;
    }
    {
      const v_8: number = z.l - z.c;
      {
        const ret: number = r_Step_4(z);
        if (ret < 0) {
          return ret;
        }
      }
      z.c = z.l - v_8;
    }
    {
      const v_9: number = z.l - z.c;
      {
        const ret: number = r_Step_5(z);
        if (ret < 0) {
          return ret;
        }
      }
      z.c = z.l - v_9;
    }
    z.c = z.lb;
    {
      const v_10: number = z.c;
      {
        const ret: number = r_postlude(z);
        if (ret < 0) {
          return ret;
        }
      }
      z.c = v_10;
    }
  } while (false);
  return 1;
}

export function english_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).b_Y_found = 0;
    (z as any as SN_local).i_p2 = 0;
    (z as any as SN_local).i_p1 = 0;
  }
  return z;
}

export function english_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
