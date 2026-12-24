// Generated from spanish.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { eq_s_b, find_among, find_among_b, in_grouping_U, out_grouping_U, skip_utf8, slice_del, slice_from_s } from './utilities.ts';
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

export const s_0: Ptr = byteArray([97 /* 'a' */], 1);
export const s_1: Ptr = byteArray([101 /* 'e' */], 1);
export const s_2: Ptr = byteArray([105 /* 'i' */], 1);
export const s_3: Ptr = byteArray([111 /* 'o' */], 1);
export const s_4: Ptr = byteArray([117 /* 'u' */], 1);
export const s_5: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 111 /* 'o' */], 5);
export const s_6: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 100 /* 'd' */, 111 /* 'o' */], 4);
export const s_7: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */], 2);
export const s_8: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */], 2);
export const s_9: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */], 2);
export const s_10: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */], 2);
export const s_11: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 103 /* 'g' */], 3);
export const s_12: Ptr = byteArray([117 /* 'u' */], 1);
export const s_13: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_14: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */], 2);
export const s_15: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */], 2);
export const s_0_1: Ptr = byteArray([0xc3, 0xa1], 2);
export const s_0_2: Ptr = byteArray([0xc3, 0xa9], 2);
export const s_0_3: Ptr = byteArray([0xc3, 0xad], 2);
export const s_0_4: Ptr = byteArray([0xc3, 0xb3], 2);
export const s_0_5: Ptr = byteArray([0xc3, 0xba], 2);
export const a_0: among[] = structArray(among, 6, [{ s_size: 0, s: null, substring_i: 0, result: 6, function: 0 }, { s_size: 2, s: s_0_1, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_0_2, substring_i: -2, result: 2, function: 0 }, { s_size: 2, s: s_0_3, substring_i: -3, result: 3, function: 0 }, { s_size: 2, s: s_0_4, substring_i: -4, result: 4, function: 0 }, { s_size: 2, s: s_0_5, substring_i: -5, result: 5, function: 0 }]);
export const s_1_0: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */], 2);
export const s_1_1: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 108 /* 'l' */, 97 /* 'a' */], 4);
export const s_1_2: Ptr = byteArray([108 /* 'l' */, 101 /* 'e' */], 2);
export const s_1_3: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */], 2);
export const s_1_4: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */], 2);
export const s_1_5: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */], 2);
export const s_1_6: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 108 /* 'l' */, 111 /* 'o' */], 4);
export const s_1_7: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 115 /* 's' */], 3);
export const s_1_8: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 108 /* 'l' */, 97 /* 'a' */, 115 /* 's' */], 5);
export const s_1_9: Ptr = byteArray([108 /* 'l' */, 101 /* 'e' */, 115 /* 's' */], 3);
export const s_1_10: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 115 /* 's' */], 3);
export const s_1_11: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 108 /* 'l' */, 111 /* 'o' */, 115 /* 's' */], 5);
export const s_1_12: Ptr = byteArray([110 /* 'n' */, 111 /* 'o' */, 115 /* 's' */], 3);
export const a_1: among[] = structArray(among, 13, [{ s_size: 2, s: s_1_0, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_1_1, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_1_2, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_3, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_4, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_5, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_1_6, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_1_7, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_1_8, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_1_9, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_10, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_1_11, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_1_12, substring_i: 0, result: -1, function: 0 }]);
export const s_2_0: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 100 /* 'd' */, 111 /* 'o' */], 4);
export const s_2_1: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 111 /* 'o' */], 5);
export const s_2_2: Ptr = byteArray([121 /* 'y' */, 101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 111 /* 'o' */], 5);
export const s_2_3: Ptr = byteArray([0xc3, 0xa1, 110 /* 'n' */, 100 /* 'd' */, 111 /* 'o' */], 5);
export const s_2_4: Ptr = byteArray([105 /* 'i' */, 0xc3, 0xa9, 110 /* 'n' */, 100 /* 'd' */, 111 /* 'o' */], 6);
export const s_2_5: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */], 2);
export const s_2_6: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */], 2);
export const s_2_7: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */], 2);
export const s_2_8: Ptr = byteArray([0xc3, 0xa1, 114 /* 'r' */], 3);
export const s_2_9: Ptr = byteArray([0xc3, 0xa9, 114 /* 'r' */], 3);
export const s_2_10: Ptr = byteArray([0xc3, 0xad, 114 /* 'r' */], 3);
export const a_2: among[] = structArray(among, 11, [{ s_size: 4, s: s_2_0, substring_i: 0, result: 6, function: 0 }, { s_size: 5, s: s_2_1, substring_i: 0, result: 6, function: 0 }, { s_size: 5, s: s_2_2, substring_i: 0, result: 7, function: 0 }, { s_size: 5, s: s_2_3, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_2_4, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_5, substring_i: 0, result: 6, function: 0 }, { s_size: 2, s: s_2_6, substring_i: 0, result: 6, function: 0 }, { s_size: 2, s: s_2_7, substring_i: 0, result: 6, function: 0 }, { s_size: 3, s: s_2_8, substring_i: 0, result: 3, function: 0 }, { s_size: 3, s: s_2_9, substring_i: 0, result: 4, function: 0 }, { s_size: 3, s: s_2_10, substring_i: 0, result: 5, function: 0 }]);
export const s_3_0: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */], 2);
export const s_3_1: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */], 2);
export const s_3_2: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */], 2);
export const s_3_3: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */], 2);
export const a_3: among[] = structArray(among, 4, [{ s_size: 2, s: s_3_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_3_1, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_3_2, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_3_3, substring_i: 0, result: 1, function: 0 }]);
export const s_4_0: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */], 4);
export const s_4_1: Ptr = byteArray([105 /* 'i' */, 98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */], 4);
export const s_4_2: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const a_4: among[] = structArray(among, 3, [{ s_size: 4, s: s_4_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_1, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_2, substring_i: 0, result: 1, function: 0 }]);
export const s_5_0: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */], 2);
export const s_5_1: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */], 4);
export const s_5_2: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */], 2);
export const a_5: among[] = structArray(among, 3, [{ s_size: 2, s: s_5_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_5_2, substring_i: 0, result: 1, function: 0 }]);
export const s_6_0: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 97 /* 'a' */], 3);
export const s_6_1: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 99 /* 'c' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_6_2: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 99 /* 'c' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_6_3: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 111 /* 'o' */, 114 /* 'r' */, 97 /* 'a' */], 5);
export const s_6_4: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */, 97 /* 'a' */], 3);
export const s_6_5: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 97 /* 'a' */], 4);
export const s_6_6: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 97 /* 'a' */], 3);
export const s_6_7: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 122 /* 'z' */, 97 /* 'a' */], 4);
export const s_6_8: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 103 /* 'g' */, 0xc3, 0xad, 97 /* 'a' */], 6);
export const s_6_9: Ptr = byteArray([105 /* 'i' */, 100 /* 'd' */, 97 /* 'a' */, 100 /* 'd' */], 4);
export const s_6_10: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */], 4);
export const s_6_11: Ptr = byteArray([105 /* 'i' */, 98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */], 4);
export const s_6_12: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_6_13: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_6_14: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 101 /* 'e' */], 6);
export const s_6_15: Ptr = byteArray([97 /* 'a' */, 99 /* 'c' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */], 5);
export const s_6_16: Ptr = byteArray([117 /* 'u' */, 99 /* 'c' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */], 5);
export const s_6_17: Ptr = byteArray([97 /* 'a' */, 99 /* 'c' */, 105 /* 'i' */, 0xc3, 0xb3, 110 /* 'n' */], 6);
export const s_6_18: Ptr = byteArray([117 /* 'u' */, 99 /* 'c' */, 105 /* 'i' */, 0xc3, 0xb3, 110 /* 'n' */], 6);
export const s_6_19: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 111 /* 'o' */], 3);
export const s_6_20: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 109 /* 'm' */, 111 /* 'o' */], 4);
export const s_6_21: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */, 111 /* 'o' */], 3);
export const s_6_22: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 105 /* 'i' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 111 /* 'o' */], 7);
export const s_6_23: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 105 /* 'i' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 111 /* 'o' */], 7);
export const s_6_24: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 111 /* 'o' */], 3);
export const s_6_25: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 111 /* 'o' */, 114 /* 'r' */], 4);
export const s_6_26: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 97 /* 'a' */, 115 /* 's' */], 4);
export const s_6_27: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 99 /* 'c' */, 105 /* 'i' */, 97 /* 'a' */, 115 /* 's' */], 6);
export const s_6_28: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 99 /* 'c' */, 105 /* 'i' */, 97 /* 'a' */, 115 /* 's' */], 6);
export const s_6_29: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 111 /* 'o' */, 114 /* 'r' */, 97 /* 'a' */, 115 /* 's' */], 6);
export const s_6_30: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */, 97 /* 'a' */, 115 /* 's' */], 4);
export const s_6_31: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 97 /* 'a' */, 115 /* 's' */], 5);
export const s_6_32: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 97 /* 'a' */, 115 /* 's' */], 4);
export const s_6_33: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 122 /* 'z' */, 97 /* 'a' */, 115 /* 's' */], 5);
export const s_6_34: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 103 /* 'g' */, 0xc3, 0xad, 97 /* 'a' */, 115 /* 's' */], 7);
export const s_6_35: Ptr = byteArray([105 /* 'i' */, 100 /* 'd' */, 97 /* 'a' */, 100 /* 'd' */, 101 /* 'e' */, 115 /* 's' */], 6);
export const s_6_36: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_6_37: Ptr = byteArray([105 /* 'i' */, 98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_6_38: Ptr = byteArray([97 /* 'a' */, 99 /* 'c' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 101 /* 'e' */, 115 /* 's' */], 7);
export const s_6_39: Ptr = byteArray([117 /* 'u' */, 99 /* 'c' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 101 /* 'e' */, 115 /* 's' */], 7);
export const s_6_40: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 111 /* 'o' */, 114 /* 'r' */, 101 /* 'e' */, 115 /* 's' */], 6);
export const s_6_41: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_6_42: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 111 /* 'o' */, 115 /* 's' */], 4);
export const s_6_43: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 5);
export const s_6_44: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */, 111 /* 'o' */, 115 /* 's' */], 4);
export const s_6_45: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 105 /* 'i' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 111 /* 'o' */, 115 /* 's' */], 8);
export const s_6_46: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 105 /* 'i' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 111 /* 'o' */, 115 /* 's' */], 8);
export const s_6_47: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 111 /* 'o' */, 115 /* 's' */], 4);
export const a_6: among[] = structArray(among, 48, [{ s_size: 3, s: s_6_0, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_6_1, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_6_2, substring_i: 0, result: 5, function: 0 }, { s_size: 5, s: s_6_3, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_6_4, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_5, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_6_6, substring_i: 0, result: 9, function: 0 }, { s_size: 4, s: s_6_7, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_6_8, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_6_9, substring_i: 0, result: 8, function: 0 }, { s_size: 4, s: s_6_10, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_11, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_12, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_6_13, substring_i: 0, result: 7, function: 0 }, { s_size: 6, s: s_6_14, substring_i: -1, result: 6, function: 0 }, { s_size: 5, s: s_6_15, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_6_16, substring_i: 0, result: 4, function: 0 }, { s_size: 6, s: s_6_17, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_6_18, substring_i: 0, result: 4, function: 0 }, { s_size: 3, s: s_6_19, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_20, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_6_21, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_6_22, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_6_23, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_6_24, substring_i: 0, result: 9, function: 0 }, { s_size: 4, s: s_6_25, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_6_26, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_6_27, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_6_28, substring_i: 0, result: 5, function: 0 }, { s_size: 6, s: s_6_29, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_6_30, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_6_31, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_32, substring_i: 0, result: 9, function: 0 }, { s_size: 5, s: s_6_33, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_6_34, substring_i: 0, result: 3, function: 0 }, { s_size: 6, s: s_6_35, substring_i: 0, result: 8, function: 0 }, { s_size: 5, s: s_6_36, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_6_37, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_6_38, substring_i: 0, result: 2, function: 0 }, { s_size: 7, s: s_6_39, substring_i: 0, result: 4, function: 0 }, { s_size: 6, s: s_6_40, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_6_41, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_6_42, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_6_43, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_44, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_6_45, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_6_46, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_47, substring_i: 0, result: 9, function: 0 }]);
export const s_7_0: Ptr = byteArray([121 /* 'y' */, 97 /* 'a' */], 2);
export const s_7_1: Ptr = byteArray([121 /* 'y' */, 101 /* 'e' */], 2);
export const s_7_2: Ptr = byteArray([121 /* 'y' */, 97 /* 'a' */, 110 /* 'n' */], 3);
export const s_7_3: Ptr = byteArray([121 /* 'y' */, 101 /* 'e' */, 110 /* 'n' */], 3);
export const s_7_4: Ptr = byteArray([121 /* 'y' */, 101 /* 'e' */, 114 /* 'r' */, 111 /* 'o' */, 110 /* 'n' */], 5);
export const s_7_5: Ptr = byteArray([121 /* 'y' */, 101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 111 /* 'o' */], 5);
export const s_7_6: Ptr = byteArray([121 /* 'y' */, 111 /* 'o' */], 2);
export const s_7_7: Ptr = byteArray([121 /* 'y' */, 97 /* 'a' */, 115 /* 's' */], 3);
export const s_7_8: Ptr = byteArray([121 /* 'y' */, 101 /* 'e' */, 115 /* 's' */], 3);
export const s_7_9: Ptr = byteArray([121 /* 'y' */, 97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 4);
export const s_7_10: Ptr = byteArray([121 /* 'y' */, 97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 5);
export const s_7_11: Ptr = byteArray([121 /* 'y' */, 0xc3, 0xb3], 3);
export const a_7: among[] = structArray(among, 12, [{ s_size: 2, s: s_7_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_7_1, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_2, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_3, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_7_4, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_7_5, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_7_6, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_7, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_8, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_9, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_7_10, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_7_11, substring_i: 0, result: 1, function: 0 }]);
export const s_8_0: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 97 /* 'a' */], 3);
export const s_8_1: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 97 /* 'a' */], 3);
export const s_8_2: Ptr = byteArray([105 /* 'i' */, 100 /* 'd' */, 97 /* 'a' */], 3);
export const s_8_3: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 97 /* 'a' */], 3);
export const s_8_4: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */], 4);
export const s_8_5: Ptr = byteArray([0xc3, 0xad, 97 /* 'a' */], 3);
export const s_8_6: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */], 5);
export const s_8_7: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */], 5);
export const s_8_8: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */], 5);
export const s_8_9: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */], 2);
export const s_8_10: Ptr = byteArray([101 /* 'e' */, 100 /* 'd' */], 2);
export const s_8_11: Ptr = byteArray([105 /* 'i' */, 100 /* 'd' */], 2);
export const s_8_12: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 101 /* 'e' */], 3);
export const s_8_13: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */, 101 /* 'e' */], 4);
export const s_8_14: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_8_15: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_8_16: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */], 2);
export const s_8_17: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 97 /* 'a' */, 110 /* 'n' */], 4);
export const s_8_18: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 97 /* 'a' */, 110 /* 'n' */], 4);
export const s_8_19: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */, 110 /* 'n' */], 5);
export const s_8_20: Ptr = byteArray([0xc3, 0xad, 97 /* 'a' */, 110 /* 'n' */], 4);
export const s_8_21: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 110 /* 'n' */], 6);
export const s_8_22: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 110 /* 'n' */], 6);
export const s_8_23: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 110 /* 'n' */], 6);
export const s_8_24: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */], 2);
export const s_8_25: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 101 /* 'e' */, 110 /* 'n' */], 4);
export const s_8_26: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_8_27: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 111 /* 'o' */, 110 /* 'n' */], 4);
export const s_8_28: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 114 /* 'r' */, 111 /* 'o' */, 110 /* 'n' */], 5);
export const s_8_29: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xa1, 110 /* 'n' */], 5);
export const s_8_30: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xa1, 110 /* 'n' */], 5);
export const s_8_31: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xa1, 110 /* 'n' */], 5);
export const s_8_32: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 111 /* 'o' */], 3);
export const s_8_33: Ptr = byteArray([105 /* 'i' */, 100 /* 'd' */, 111 /* 'o' */], 3);
export const s_8_34: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 100 /* 'd' */, 111 /* 'o' */], 4);
export const s_8_35: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 111 /* 'o' */], 5);
export const s_8_36: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */], 2);
export const s_8_37: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */], 2);
export const s_8_38: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */], 2);
export const s_8_39: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */], 2);
export const s_8_40: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 97 /* 'a' */, 115 /* 's' */], 4);
export const s_8_41: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 97 /* 'a' */, 115 /* 's' */], 4);
export const s_8_42: Ptr = byteArray([105 /* 'i' */, 100 /* 'd' */, 97 /* 'a' */, 115 /* 's' */], 4);
export const s_8_43: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 97 /* 'a' */, 115 /* 's' */], 4);
export const s_8_44: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */, 115 /* 's' */], 5);
export const s_8_45: Ptr = byteArray([0xc3, 0xad, 97 /* 'a' */, 115 /* 's' */], 4);
export const s_8_46: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 115 /* 's' */], 6);
export const s_8_47: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 115 /* 's' */], 6);
export const s_8_48: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 115 /* 's' */], 6);
export const s_8_49: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */], 2);
export const s_8_50: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_8_51: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_8_52: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_8_53: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_8_54: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 6);
export const s_8_55: Ptr = byteArray([0xc3, 0xad, 97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_8_56: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 7);
export const s_8_57: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 7);
export const s_8_58: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 7);
export const s_8_59: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 101 /* 'e' */, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_8_60: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */, 101 /* 'e' */, 105 /* 'i' */, 115 /* 's' */], 6);
export const s_8_61: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 116 /* 't' */, 101 /* 'e' */, 105 /* 'i' */, 115 /* 's' */], 6);
export const s_8_62: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 101 /* 'e' */, 105 /* 'i' */, 115 /* 's' */], 6);
export const s_8_63: Ptr = byteArray([0xc3, 0xa1, 105 /* 'i' */, 115 /* 's' */], 4);
export const s_8_64: Ptr = byteArray([0xc3, 0xa9, 105 /* 'i' */, 115 /* 's' */], 4);
export const s_8_65: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xa9, 105 /* 'i' */, 115 /* 's' */], 6);
export const s_8_66: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xa9, 105 /* 'i' */, 115 /* 's' */], 6);
export const s_8_67: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xa9, 105 /* 'i' */, 115 /* 's' */], 6);
export const s_8_68: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 111 /* 'o' */, 115 /* 's' */], 4);
export const s_8_69: Ptr = byteArray([105 /* 'i' */, 100 /* 'd' */, 111 /* 'o' */, 115 /* 's' */], 4);
export const s_8_70: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 4);
export const s_8_71: Ptr = byteArray([0xc3, 0xa1, 98 /* 'b' */, 97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 7);
export const s_8_72: Ptr = byteArray([0xc3, 0xa1, 114 /* 'r' */, 97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 7);
export const s_8_73: Ptr = byteArray([105 /* 'i' */, 0xc3, 0xa9, 114 /* 'r' */, 97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 8);
export const s_8_74: Ptr = byteArray([0xc3, 0xad, 97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 6);
export const s_8_75: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 8);
export const s_8_76: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 8);
export const s_8_77: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 8);
export const s_8_78: Ptr = byteArray([101 /* 'e' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 4);
export const s_8_79: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 101 /* 'e' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 6);
export const s_8_80: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 6);
export const s_8_81: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 101 /* 'e' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 6);
export const s_8_82: Ptr = byteArray([0xc3, 0xa1, 115 /* 's' */, 101 /* 'e' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 7);
export const s_8_83: Ptr = byteArray([105 /* 'i' */, 0xc3, 0xa9, 115 /* 's' */, 101 /* 'e' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 8);
export const s_8_84: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 4);
export const s_8_85: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xa1, 115 /* 's' */], 5);
export const s_8_86: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xa1, 115 /* 's' */], 5);
export const s_8_87: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xa1, 115 /* 's' */], 5);
export const s_8_88: Ptr = byteArray([0xc3, 0xad, 115 /* 's' */], 3);
export const s_8_89: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xa1], 4);
export const s_8_90: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xa1], 4);
export const s_8_91: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xa1], 4);
export const s_8_92: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xa9], 4);
export const s_8_93: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xa9], 4);
export const s_8_94: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xa9], 4);
export const s_8_95: Ptr = byteArray([105 /* 'i' */, 0xc3, 0xb3], 3);
export const a_8: among[] = structArray(among, 96, [{ s_size: 3, s: s_8_0, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_8_1, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_8_2, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_8_3, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_8_4, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_8_5, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_8_6, substring_i: -1, result: 2, function: 0 }, { s_size: 5, s: s_8_7, substring_i: -2, result: 2, function: 0 }, { s_size: 5, s: s_8_8, substring_i: -3, result: 2, function: 0 }, { s_size: 2, s: s_8_9, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_8_10, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_8_11, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_8_12, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_8_13, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_8_14, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_8_15, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_8_16, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_8_17, substring_i: -1, result: 2, function: 0 }, { s_size: 4, s: s_8_18, substring_i: -2, result: 2, function: 0 }, { s_size: 5, s: s_8_19, substring_i: -3, result: 2, function: 0 }, { s_size: 4, s: s_8_20, substring_i: -4, result: 2, function: 0 }, { s_size: 6, s: s_8_21, substring_i: -1, result: 2, function: 0 }, { s_size: 6, s: s_8_22, substring_i: -2, result: 2, function: 0 }, { s_size: 6, s: s_8_23, substring_i: -3, result: 2, function: 0 }, { s_size: 2, s: s_8_24, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_8_25, substring_i: -1, result: 2, function: 0 }, { s_size: 5, s: s_8_26, substring_i: -2, result: 2, function: 0 }, { s_size: 4, s: s_8_27, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_8_28, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_8_29, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_8_30, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_8_31, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_8_32, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_8_33, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_8_34, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_8_35, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_8_36, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_8_37, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_8_38, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_8_39, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_8_40, substring_i: -1, result: 2, function: 0 }, { s_size: 4, s: s_8_41, substring_i: -2, result: 2, function: 0 }, { s_size: 4, s: s_8_42, substring_i: -3, result: 2, function: 0 }, { s_size: 4, s: s_8_43, substring_i: -4, result: 2, function: 0 }, { s_size: 5, s: s_8_44, substring_i: -5, result: 2, function: 0 }, { s_size: 4, s: s_8_45, substring_i: -6, result: 2, function: 0 }, { s_size: 6, s: s_8_46, substring_i: -1, result: 2, function: 0 }, { s_size: 6, s: s_8_47, substring_i: -2, result: 2, function: 0 }, { s_size: 6, s: s_8_48, substring_i: -3, result: 2, function: 0 }, { s_size: 2, s: s_8_49, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_8_50, substring_i: -1, result: 2, function: 0 }, { s_size: 5, s: s_8_51, substring_i: -2, result: 2, function: 0 }, { s_size: 5, s: s_8_52, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_8_53, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_8_54, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_8_55, substring_i: 0, result: 2, function: 0 }, { s_size: 7, s: s_8_56, substring_i: -1, result: 2, function: 0 }, { s_size: 7, s: s_8_57, substring_i: -2, result: 2, function: 0 }, { s_size: 7, s: s_8_58, substring_i: -3, result: 2, function: 0 }, { s_size: 5, s: s_8_59, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_8_60, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_8_61, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_8_62, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_8_63, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_8_64, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_8_65, substring_i: -1, result: 2, function: 0 }, { s_size: 6, s: s_8_66, substring_i: -2, result: 2, function: 0 }, { s_size: 6, s: s_8_67, substring_i: -3, result: 2, function: 0 }, { s_size: 4, s: s_8_68, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_8_69, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_8_70, substring_i: 0, result: 2, function: 0 }, { s_size: 7, s: s_8_71, substring_i: -1, result: 2, function: 0 }, { s_size: 7, s: s_8_72, substring_i: -2, result: 2, function: 0 }, { s_size: 8, s: s_8_73, substring_i: -3, result: 2, function: 0 }, { s_size: 6, s: s_8_74, substring_i: -4, result: 2, function: 0 }, { s_size: 8, s: s_8_75, substring_i: -1, result: 2, function: 0 }, { s_size: 8, s: s_8_76, substring_i: -2, result: 2, function: 0 }, { s_size: 8, s: s_8_77, substring_i: -3, result: 2, function: 0 }, { s_size: 4, s: s_8_78, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_8_79, substring_i: -1, result: 2, function: 0 }, { s_size: 6, s: s_8_80, substring_i: -2, result: 2, function: 0 }, { s_size: 6, s: s_8_81, substring_i: -3, result: 2, function: 0 }, { s_size: 7, s: s_8_82, substring_i: -4, result: 2, function: 0 }, { s_size: 8, s: s_8_83, substring_i: -5, result: 2, function: 0 }, { s_size: 4, s: s_8_84, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_8_85, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_8_86, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_8_87, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_8_88, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_8_89, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_8_90, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_8_91, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_8_92, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_8_93, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_8_94, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_8_95, substring_i: 0, result: 2, function: 0 }]);
export const s_9_0: Ptr = byteArray([97 /* 'a' */], 1);
export const s_9_1: Ptr = byteArray([101 /* 'e' */], 1);
export const s_9_2: Ptr = byteArray([111 /* 'o' */], 1);
export const s_9_3: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */], 2);
export const s_9_4: Ptr = byteArray([0xc3, 0xa1], 2);
export const s_9_5: Ptr = byteArray([0xc3, 0xa9], 2);
export const s_9_6: Ptr = byteArray([0xc3, 0xad], 2);
export const s_9_7: Ptr = byteArray([0xc3, 0xb3], 2);
export const a_9: among[] = structArray(among, 8, [{ s_size: 1, s: s_9_0, substring_i: 0, result: 1, function: 0 }, { s_size: 1, s: s_9_1, substring_i: 0, result: 2, function: 0 }, { s_size: 1, s: s_9_2, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_9_3, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_9_4, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_9_5, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_9_6, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_9_7, substring_i: 0, result: 1, function: 0 }]);
export const g_v: Ptr = byteArray([17, 65, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 17, 4, 10], 20);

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
          if (in_grouping_U(z, g_v, 97, 252, 0)) {
            break lab1;
          }
          do {
            lab2: {
              v_3 = z.c;
              if (out_grouping_U(z, g_v, 97, 252, 0)) {
                break lab2;
              }
              {
                const ret: number = out_grouping_U(z, g_v, 97, 252, 1);
                if (ret < 0) {
                  break lab2;
                }
                z.c += ret;
              }
              break;
            }
            z.c = v_3;
            if (in_grouping_U(z, g_v, 97, 252, 0)) {
              break lab1;
            }
            {
              const ret: number = in_grouping_U(z, g_v, 97, 252, 1);
              if (ret < 0) {
                break lab1;
              }
              z.c += ret;
            }
          } while (false);
          break;
        }
        z.c = v_2;
        if (out_grouping_U(z, g_v, 97, 252, 0)) {
          break lab0;
        }
        do {
          lab3: {
            v_4 = z.c;
            if (out_grouping_U(z, g_v, 97, 252, 0)) {
              break lab3;
            }
            {
              const ret: number = out_grouping_U(z, g_v, 97, 252, 1);
              if (ret < 0) {
                break lab3;
              }
              z.c += ret;
            }
            break;
          }
          z.c = v_4;
          if (in_grouping_U(z, g_v, 97, 252, 0)) {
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
    lab4: {
      v_5 = z.c;
      {
        const ret: number = out_grouping_U(z, g_v, 97, 252, 1);
        if (ret < 0) {
          break lab4;
        }
        z.c += ret;
      }
      {
        const ret: number = in_grouping_U(z, g_v, 97, 252, 1);
        if (ret < 0) {
          break lab4;
        }
        z.c += ret;
      }
      (z as any as SN_local).i_p1 = z.c;
      {
        const ret: number = out_grouping_U(z, g_v, 97, 252, 1);
        if (ret < 0) {
          break lab4;
        }
        z.c += ret;
      }
      {
        const ret: number = in_grouping_U(z, g_v, 97, 252, 1);
        if (ret < 0) {
          break lab4;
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
      if (z.c + 1 >= z.l || z.p.$u8(z.c + 1) >> 5 !== 5 || (67641858 >> (z.p.$u8(z.c + 1) & 0x1f) & 1) === 0) {
        among_var = 6;
      } else {
        among_var = find_among(z, firstOf(a_0), 6, null);
      }
      z.ket = z.c;
      switch (among_var) {
        case 1:
          {
            const ret: number = slice_from_s(z, 1, s_0);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 2:
          {
            const ret: number = slice_from_s(z, 1, s_1);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 3:
          {
            const ret: number = slice_from_s(z, 1, s_2);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 4:
          {
            const ret: number = slice_from_s(z, 1, s_3);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 5:
          {
            const ret: number = slice_from_s(z, 1, s_4);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 6:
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
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (557090 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_1), 13, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 111 && z.p.$u8(z.c - 1) !== 114) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_2), 11, null);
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
      z.bra = z.c;
      {
        const ret: number = slice_from_s(z, 5, s_5);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      z.bra = z.c;
      {
        const ret: number = slice_from_s(z, 4, s_6);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      z.bra = z.c;
      {
        const ret: number = slice_from_s(z, 2, s_7);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
      z.bra = z.c;
      {
        const ret: number = slice_from_s(z, 2, s_8);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 5:
      z.bra = z.c;
      {
        const ret: number = slice_from_s(z, 2, s_9);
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
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 117 /* 'u' */) {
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

export function r_standard_suffix(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (835634 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_6), 48, null);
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
          if (eq_s_b(z, 2, s_10) === 0) {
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
        const ret: number = slice_from_s(z, 3, s_11);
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
        const ret: number = slice_from_s(z, 1, s_12);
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
        const ret: number = slice_from_s(z, 4, s_13);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 6:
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
          if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (4718616 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
            z.c = z.l - v_2;
            break lab1;
          }
          among_var = find_among_b(z, firstOf(a_3), 4, null);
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
              if (eq_s_b(z, 2, s_14) === 0) {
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
        lab2: {
          v_3 = z.l - z.c;
          z.ket = z.c;
          if (z.c - 3 <= z.lb || z.p.$u8(z.c - 1) !== 101) {
            z.c = z.l - v_3;
            break lab2;
          }
          if (find_among_b(z, firstOf(a_4), 3, null) === 0) {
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
        lab3: {
          v_4 = z.l - z.c;
          z.ket = z.c;
          if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (4198408 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
            z.c = z.l - v_4;
            break lab3;
          }
          if (find_among_b(z, firstOf(a_5), 3, null) === 0) {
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
        lab4: {
          v_5 = z.l - z.c;
          z.ket = z.c;
          if (eq_s_b(z, 2, s_15) === 0) {
            z.c = z.l - v_5;
            break lab4;
          }
          z.bra = z.c;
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
        }
      }
      break;
  }
  return 1;
}

export function r_y_verb_suffix(z: SN_env): number {
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_pV) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_pV;
    z.ket = z.c;
    if (find_among_b(z, firstOf(a_7), 12, null) === 0) {
      z.lb = v_1;
      return 0;
    }
    z.bra = z.c;
    z.lb = v_1;
  }
  if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 117 /* 'u' */) {
    return 0;
  }
  z.c--;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_verb_suffix(z: SN_env): number {
  let v_2: number = 0;
  let among_var: number = 0;
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_pV) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_pV;
    z.ket = z.c;
    among_var = find_among_b(z, firstOf(a_8), 96, null);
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
        lab0: {
          v_2 = z.l - z.c;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 117 /* 'u' */) {
            z.c = z.l - v_2;
            break lab0;
          }
          z.c--;
          {
            const v_3: number = z.l - z.c;
            if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 103 /* 'g' */) {
              z.c = z.l - v_2;
              break lab0;
            }
            z.c--;
            z.c = z.l - v_3;
          }
        }
      }
      z.bra = z.c;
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
  }
  return 1;
}

export function r_residual_suffix(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  among_var = find_among_b(z, firstOf(a_9), 8, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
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
    case 2:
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
        lab0: {
          v_1 = z.l - z.c;
          z.ket = z.c;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 117 /* 'u' */) {
            z.c = z.l - v_1;
            break lab0;
          }
          z.c--;
          z.bra = z.c;
          {
            const v_2: number = z.l - z.c;
            if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 103 /* 'g' */) {
              z.c = z.l - v_1;
              break lab0;
            }
            z.c--;
            z.c = z.l - v_2;
          }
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
      break;
  }
  return 1;
}

export function spanish_UTF_8_stem(z: SN_env): number {
  let v_2: number = 0;
  let v_3: number = 0;
  {
    const ret: number = r_mark_regions(z);
    if (ret < 0) {
      return ret;
    }
  }
  z.lb = z.c;
  z.c = z.l;
  {
    const v_1: number = z.l - z.c;
    {
      const ret: number = r_attached_pronoun(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_1;
  }
  {
    lab0: {
      v_2 = z.l - z.c;
      do {
        lab1: {
          v_3 = z.l - z.c;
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
        lab2: {
          z.c = z.l - v_3;
          {
            const ret: number = r_y_verb_suffix(z);
            if (ret === 0) {
              break lab2;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        z.c = z.l - v_3;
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
    z.c = z.l - v_2;
  }
  {
    const v_4: number = z.l - z.c;
    {
      const ret: number = r_residual_suffix(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_4;
  }
  z.c = z.lb;
  {
    const v_5: number = z.c;
    {
      const ret: number = r_postlude(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_5;
  }
  return 1;
}

export function spanish_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).i_p2 = 0;
    (z as any as SN_local).i_p1 = 0;
    (z as any as SN_local).i_pV = 0;
  }
  return z;
}

export function spanish_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
