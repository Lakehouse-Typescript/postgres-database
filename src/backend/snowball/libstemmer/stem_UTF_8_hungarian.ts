// Generated from hungarian.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { find_among_b, in_grouping_U, out_grouping_U, skip_b_utf8, slice_del, slice_from_s } from './utilities.ts';
import { SN_env } from '../../../include/snowball/libstemmer/api.ts';
import { among } from '../../../include/snowball/libstemmer/snowball_runtime.ts';
import { Layout, Ptr, bare, byteArray, elemAt, firstOf, sizeof, structArray } from '../../../runtime/c.ts';

export class SN_local extends bare(SN_env) {
  i_p1: number = 0;
  constructor() { super(); this.p$v = null; this.p$p = null; this.c = 0; this.l = 0; this.lb = 0; this.bra = 0; this.ket = 0; this.af = 0; }
  $copy(s: any): void { super.$copy(s); this.i_p1 = s.i_p1; }
  $clear(): void { super.$clear(); this.i_p1 = 0; }
  static at(p: SN_local, i: number): SN_local { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["i_p1", 32, "i32", 0]];
}

export const s_0: Ptr = byteArray([97 /* 'a' */], 1);
export const s_1: Ptr = byteArray([101 /* 'e' */], 1);
export const s_2: Ptr = byteArray([101 /* 'e' */], 1);
export const s_3: Ptr = byteArray([97 /* 'a' */], 1);
export const s_4: Ptr = byteArray([97 /* 'a' */], 1);
export const s_5: Ptr = byteArray([101 /* 'e' */], 1);
export const s_6: Ptr = byteArray([97 /* 'a' */], 1);
export const s_7: Ptr = byteArray([101 /* 'e' */], 1);
export const s_8: Ptr = byteArray([101 /* 'e' */], 1);
export const s_9: Ptr = byteArray([97 /* 'a' */], 1);
export const s_10: Ptr = byteArray([97 /* 'a' */], 1);
export const s_11: Ptr = byteArray([101 /* 'e' */], 1);
export const s_12: Ptr = byteArray([97 /* 'a' */], 1);
export const s_13: Ptr = byteArray([101 /* 'e' */], 1);
export const s_0_0: Ptr = byteArray([0xc3, 0xa1], 2);
export const s_0_1: Ptr = byteArray([0xc3, 0xa9], 2);
export const a_0: among[] = structArray(among, 2, [{ s_size: 2, s: s_0_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_1, substring_i: 0, result: 2, function: 0 }]);
export const s_1_0: Ptr = byteArray([98 /* 'b' */, 98 /* 'b' */], 2);
export const s_1_1: Ptr = byteArray([99 /* 'c' */, 99 /* 'c' */], 2);
export const s_1_2: Ptr = byteArray([100 /* 'd' */, 100 /* 'd' */], 2);
export const s_1_3: Ptr = byteArray([102 /* 'f' */, 102 /* 'f' */], 2);
export const s_1_4: Ptr = byteArray([103 /* 'g' */, 103 /* 'g' */], 2);
export const s_1_5: Ptr = byteArray([106 /* 'j' */, 106 /* 'j' */], 2);
export const s_1_6: Ptr = byteArray([107 /* 'k' */, 107 /* 'k' */], 2);
export const s_1_7: Ptr = byteArray([108 /* 'l' */, 108 /* 'l' */], 2);
export const s_1_8: Ptr = byteArray([109 /* 'm' */, 109 /* 'm' */], 2);
export const s_1_9: Ptr = byteArray([110 /* 'n' */, 110 /* 'n' */], 2);
export const s_1_10: Ptr = byteArray([112 /* 'p' */, 112 /* 'p' */], 2);
export const s_1_11: Ptr = byteArray([114 /* 'r' */, 114 /* 'r' */], 2);
export const s_1_12: Ptr = byteArray([99 /* 'c' */, 99 /* 'c' */, 115 /* 's' */], 3);
export const s_1_13: Ptr = byteArray([115 /* 's' */, 115 /* 's' */], 2);
export const s_1_14: Ptr = byteArray([122 /* 'z' */, 122 /* 'z' */, 115 /* 's' */], 3);
export const s_1_15: Ptr = byteArray([116 /* 't' */, 116 /* 't' */], 2);
export const s_1_16: Ptr = byteArray([118 /* 'v' */, 118 /* 'v' */], 2);
export const s_1_17: Ptr = byteArray([103 /* 'g' */, 103 /* 'g' */, 121 /* 'y' */], 3);
export const s_1_18: Ptr = byteArray([108 /* 'l' */, 108 /* 'l' */, 121 /* 'y' */], 3);
export const s_1_19: Ptr = byteArray([110 /* 'n' */, 110 /* 'n' */, 121 /* 'y' */], 3);
export const s_1_20: Ptr = byteArray([116 /* 't' */, 116 /* 't' */, 121 /* 'y' */], 3);
export const s_1_21: Ptr = byteArray([115 /* 's' */, 115 /* 's' */, 122 /* 'z' */], 3);
export const s_1_22: Ptr = byteArray([122 /* 'z' */, 122 /* 'z' */], 2);
export const a_1: among[] = structArray(among, 23, [{ s_size: 2, s: s_1_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_1, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_2, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_3, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_4, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_5, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_6, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_7, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_8, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_9, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_10, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_11, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_12, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_13, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_14, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_15, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_16, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_17, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_18, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_19, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_20, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_21, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_22, substring_i: 0, result: -1, function: 0 }]);
export const s_2_0: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */], 2);
export const s_2_1: Ptr = byteArray([101 /* 'e' */, 108 /* 'l' */], 2);
export const a_2: among[] = structArray(among, 2, [{ s_size: 2, s: s_2_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_1, substring_i: 0, result: 1, function: 0 }]);
export const s_3_0: Ptr = byteArray([98 /* 'b' */, 97 /* 'a' */], 2);
export const s_3_1: Ptr = byteArray([114 /* 'r' */, 97 /* 'a' */], 2);
export const s_3_2: Ptr = byteArray([98 /* 'b' */, 101 /* 'e' */], 2);
export const s_3_3: Ptr = byteArray([114 /* 'r' */, 101 /* 'e' */], 2);
export const s_3_4: Ptr = byteArray([105 /* 'i' */, 103 /* 'g' */], 2);
export const s_3_5: Ptr = byteArray([110 /* 'n' */, 97 /* 'a' */, 107 /* 'k' */], 3);
export const s_3_6: Ptr = byteArray([110 /* 'n' */, 101 /* 'e' */, 107 /* 'k' */], 3);
export const s_3_7: Ptr = byteArray([118 /* 'v' */, 97 /* 'a' */, 108 /* 'l' */], 3);
export const s_3_8: Ptr = byteArray([118 /* 'v' */, 101 /* 'e' */, 108 /* 'l' */], 3);
export const s_3_9: Ptr = byteArray([117 /* 'u' */, 108 /* 'l' */], 2);
export const s_3_10: Ptr = byteArray([98 /* 'b' */, 0xc5, 0x91, 108 /* 'l' */], 4);
export const s_3_11: Ptr = byteArray([114 /* 'r' */, 0xc5, 0x91, 108 /* 'l' */], 4);
export const s_3_12: Ptr = byteArray([116 /* 't' */, 0xc5, 0x91, 108 /* 'l' */], 4);
export const s_3_13: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa1, 108 /* 'l' */], 4);
export const s_3_14: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa9, 108 /* 'l' */], 4);
export const s_3_15: Ptr = byteArray([98 /* 'b' */, 0xc3, 0xb3, 108 /* 'l' */], 4);
export const s_3_16: Ptr = byteArray([114 /* 'r' */, 0xc3, 0xb3, 108 /* 'l' */], 4);
export const s_3_17: Ptr = byteArray([116 /* 't' */, 0xc3, 0xb3, 108 /* 'l' */], 4);
export const s_3_18: Ptr = byteArray([0xc3, 0xbc, 108 /* 'l' */], 3);
export const s_3_19: Ptr = byteArray([110 /* 'n' */], 1);
export const s_3_20: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */], 2);
export const s_3_21: Ptr = byteArray([98 /* 'b' */, 97 /* 'a' */, 110 /* 'n' */], 3);
export const s_3_22: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */], 2);
export const s_3_23: Ptr = byteArray([98 /* 'b' */, 101 /* 'e' */, 110 /* 'n' */], 3);
export const s_3_24: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa9, 112 /* 'p' */, 112 /* 'p' */, 101 /* 'e' */, 110 /* 'n' */], 7);
export const s_3_25: Ptr = byteArray([111 /* 'o' */, 110 /* 'n' */], 2);
export const s_3_26: Ptr = byteArray([0xc3, 0xb6, 110 /* 'n' */], 3);
export const s_3_27: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa9, 112 /* 'p' */, 112 /* 'p' */], 5);
export const s_3_28: Ptr = byteArray([107 /* 'k' */, 111 /* 'o' */, 114 /* 'r' */], 3);
export const s_3_29: Ptr = byteArray([116 /* 't' */], 1);
export const s_3_30: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */], 2);
export const s_3_31: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */], 2);
export const s_3_32: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa9, 110 /* 'n' */, 116 /* 't' */], 5);
export const s_3_33: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 107 /* 'k' */, 0xc3, 0xa9, 110 /* 'n' */, 116 /* 't' */], 7);
export const s_3_34: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 107 /* 'k' */, 0xc3, 0xa9, 110 /* 'n' */, 116 /* 't' */], 7);
export const s_3_35: Ptr = byteArray([111 /* 'o' */, 110 /* 'n' */, 107 /* 'k' */, 0xc3, 0xa9, 110 /* 'n' */, 116 /* 't' */], 7);
export const s_3_36: Ptr = byteArray([111 /* 'o' */, 116 /* 't' */], 2);
export const s_3_37: Ptr = byteArray([0xc3, 0xa9, 114 /* 'r' */, 116 /* 't' */], 4);
export const s_3_38: Ptr = byteArray([0xc3, 0xb6, 116 /* 't' */], 3);
export const s_3_39: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 122 /* 'z' */], 3);
export const s_3_40: Ptr = byteArray([104 /* 'h' */, 111 /* 'o' */, 122 /* 'z' */], 3);
export const s_3_41: Ptr = byteArray([104 /* 'h' */, 0xc3, 0xb6, 122 /* 'z' */], 4);
export const s_3_42: Ptr = byteArray([118 /* 'v' */, 0xc3, 0xa1], 3);
export const s_3_43: Ptr = byteArray([118 /* 'v' */, 0xc3, 0xa9], 3);
export const a_3: among[] = structArray(among, 44, [{ s_size: 2, s: s_3_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_3_1, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_3_2, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_3_3, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_3_4, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_3_5, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_3_6, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_3_7, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_3_8, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_3_9, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_3_10, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_3_11, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_3_12, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_3_13, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_3_14, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_3_15, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_3_16, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_3_17, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_3_18, substring_i: 0, result: -1, function: 0 }, { s_size: 1, s: s_3_19, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_3_20, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_3_21, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_3_22, substring_i: -3, result: -1, function: 0 }, { s_size: 3, s: s_3_23, substring_i: -1, result: -1, function: 0 }, { s_size: 7, s: s_3_24, substring_i: -2, result: -1, function: 0 }, { s_size: 2, s: s_3_25, substring_i: -6, result: -1, function: 0 }, { s_size: 3, s: s_3_26, substring_i: -7, result: -1, function: 0 }, { s_size: 5, s: s_3_27, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_3_28, substring_i: 0, result: -1, function: 0 }, { s_size: 1, s: s_3_29, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_3_30, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_3_31, substring_i: -2, result: -1, function: 0 }, { s_size: 5, s: s_3_32, substring_i: -3, result: -1, function: 0 }, { s_size: 7, s: s_3_33, substring_i: -1, result: -1, function: 0 }, { s_size: 7, s: s_3_34, substring_i: -2, result: -1, function: 0 }, { s_size: 7, s: s_3_35, substring_i: -3, result: -1, function: 0 }, { s_size: 2, s: s_3_36, substring_i: -7, result: -1, function: 0 }, { s_size: 4, s: s_3_37, substring_i: -8, result: -1, function: 0 }, { s_size: 3, s: s_3_38, substring_i: -9, result: -1, function: 0 }, { s_size: 3, s: s_3_39, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_3_40, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_3_41, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_3_42, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_3_43, substring_i: 0, result: -1, function: 0 }]);
export const s_4_0: Ptr = byteArray([0xc3, 0xa1, 110 /* 'n' */], 3);
export const s_4_1: Ptr = byteArray([0xc3, 0xa9, 110 /* 'n' */], 3);
export const s_4_2: Ptr = byteArray([0xc3, 0xa1, 110 /* 'n' */, 107 /* 'k' */, 0xc3, 0xa9, 110 /* 'n' */, 116 /* 't' */], 8);
export const a_4: among[] = structArray(among, 3, [{ s_size: 3, s: s_4_0, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_4_1, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_4_2, substring_i: 0, result: 2, function: 0 }]);
export const s_5_0: Ptr = byteArray([115 /* 's' */, 116 /* 't' */, 117 /* 'u' */, 108 /* 'l' */], 4);
export const s_5_1: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 116 /* 't' */, 117 /* 'u' */, 108 /* 'l' */], 5);
export const s_5_2: Ptr = byteArray([0xc3, 0xa1, 115 /* 's' */, 116 /* 't' */, 117 /* 'u' */, 108 /* 'l' */], 6);
export const s_5_3: Ptr = byteArray([115 /* 's' */, 116 /* 't' */, 0xc3, 0xbc, 108 /* 'l' */], 5);
export const s_5_4: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 116 /* 't' */, 0xc3, 0xbc, 108 /* 'l' */], 6);
export const s_5_5: Ptr = byteArray([0xc3, 0xa9, 115 /* 's' */, 116 /* 't' */, 0xc3, 0xbc, 108 /* 'l' */], 7);
export const a_5: among[] = structArray(among, 6, [{ s_size: 4, s: s_5_0, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_5_1, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_5_2, substring_i: -2, result: 2, function: 0 }, { s_size: 5, s: s_5_3, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_5_4, substring_i: -1, result: 1, function: 0 }, { s_size: 7, s: s_5_5, substring_i: -2, result: 3, function: 0 }]);
export const s_6_0: Ptr = byteArray([0xc3, 0xa1], 2);
export const s_6_1: Ptr = byteArray([0xc3, 0xa9], 2);
export const a_6: among[] = structArray(among, 2, [{ s_size: 2, s: s_6_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_6_1, substring_i: 0, result: 1, function: 0 }]);
export const s_7_0: Ptr = byteArray([107 /* 'k' */], 1);
export const s_7_1: Ptr = byteArray([97 /* 'a' */, 107 /* 'k' */], 2);
export const s_7_2: Ptr = byteArray([101 /* 'e' */, 107 /* 'k' */], 2);
export const s_7_3: Ptr = byteArray([111 /* 'o' */, 107 /* 'k' */], 2);
export const s_7_4: Ptr = byteArray([0xc3, 0xa1, 107 /* 'k' */], 3);
export const s_7_5: Ptr = byteArray([0xc3, 0xa9, 107 /* 'k' */], 3);
export const s_7_6: Ptr = byteArray([0xc3, 0xb6, 107 /* 'k' */], 3);
export const a_7: among[] = structArray(among, 7, [{ s_size: 1, s: s_7_0, substring_i: 0, result: 3, function: 0 }, { s_size: 2, s: s_7_1, substring_i: -1, result: 3, function: 0 }, { s_size: 2, s: s_7_2, substring_i: -2, result: 3, function: 0 }, { s_size: 2, s: s_7_3, substring_i: -3, result: 3, function: 0 }, { s_size: 3, s: s_7_4, substring_i: -4, result: 1, function: 0 }, { s_size: 3, s: s_7_5, substring_i: -5, result: 2, function: 0 }, { s_size: 3, s: s_7_6, substring_i: -6, result: 3, function: 0 }]);
export const s_8_0: Ptr = byteArray([0xc3, 0xa9, 105 /* 'i' */], 3);
export const s_8_1: Ptr = byteArray([0xc3, 0xa1, 0xc3, 0xa9, 105 /* 'i' */], 5);
export const s_8_2: Ptr = byteArray([0xc3, 0xa9, 0xc3, 0xa9, 105 /* 'i' */], 5);
export const s_8_3: Ptr = byteArray([0xc3, 0xa9], 2);
export const s_8_4: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa9], 3);
export const s_8_5: Ptr = byteArray([97 /* 'a' */, 107 /* 'k' */, 0xc3, 0xa9], 4);
export const s_8_6: Ptr = byteArray([101 /* 'e' */, 107 /* 'k' */, 0xc3, 0xa9], 4);
export const s_8_7: Ptr = byteArray([111 /* 'o' */, 107 /* 'k' */, 0xc3, 0xa9], 4);
export const s_8_8: Ptr = byteArray([0xc3, 0xa1, 107 /* 'k' */, 0xc3, 0xa9], 5);
export const s_8_9: Ptr = byteArray([0xc3, 0xa9, 107 /* 'k' */, 0xc3, 0xa9], 5);
export const s_8_10: Ptr = byteArray([0xc3, 0xb6, 107 /* 'k' */, 0xc3, 0xa9], 5);
export const s_8_11: Ptr = byteArray([0xc3, 0xa9, 0xc3, 0xa9], 4);
export const a_8: among[] = structArray(among, 12, [{ s_size: 3, s: s_8_0, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_8_1, substring_i: -1, result: 3, function: 0 }, { s_size: 5, s: s_8_2, substring_i: -2, result: 2, function: 0 }, { s_size: 2, s: s_8_3, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_8_4, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_8_5, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_8_6, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_8_7, substring_i: -3, result: 1, function: 0 }, { s_size: 5, s: s_8_8, substring_i: -4, result: 3, function: 0 }, { s_size: 5, s: s_8_9, substring_i: -5, result: 2, function: 0 }, { s_size: 5, s: s_8_10, substring_i: -6, result: 1, function: 0 }, { s_size: 4, s: s_8_11, substring_i: -8, result: 2, function: 0 }]);
export const s_9_0: Ptr = byteArray([97 /* 'a' */], 1);
export const s_9_1: Ptr = byteArray([106 /* 'j' */, 97 /* 'a' */], 2);
export const s_9_2: Ptr = byteArray([100 /* 'd' */], 1);
export const s_9_3: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */], 2);
export const s_9_4: Ptr = byteArray([101 /* 'e' */, 100 /* 'd' */], 2);
export const s_9_5: Ptr = byteArray([111 /* 'o' */, 100 /* 'd' */], 2);
export const s_9_6: Ptr = byteArray([0xc3, 0xa1, 100 /* 'd' */], 3);
export const s_9_7: Ptr = byteArray([0xc3, 0xa9, 100 /* 'd' */], 3);
export const s_9_8: Ptr = byteArray([0xc3, 0xb6, 100 /* 'd' */], 3);
export const s_9_9: Ptr = byteArray([101 /* 'e' */], 1);
export const s_9_10: Ptr = byteArray([106 /* 'j' */, 101 /* 'e' */], 2);
export const s_9_11: Ptr = byteArray([110 /* 'n' */, 107 /* 'k' */], 2);
export const s_9_12: Ptr = byteArray([117 /* 'u' */, 110 /* 'n' */, 107 /* 'k' */], 3);
export const s_9_13: Ptr = byteArray([0xc3, 0xa1, 110 /* 'n' */, 107 /* 'k' */], 4);
export const s_9_14: Ptr = byteArray([0xc3, 0xa9, 110 /* 'n' */, 107 /* 'k' */], 4);
export const s_9_15: Ptr = byteArray([0xc3, 0xbc, 110 /* 'n' */, 107 /* 'k' */], 4);
export const s_9_16: Ptr = byteArray([117 /* 'u' */, 107 /* 'k' */], 2);
export const s_9_17: Ptr = byteArray([106 /* 'j' */, 117 /* 'u' */, 107 /* 'k' */], 3);
export const s_9_18: Ptr = byteArray([0xc3, 0xa1, 106 /* 'j' */, 117 /* 'u' */, 107 /* 'k' */], 5);
export const s_9_19: Ptr = byteArray([0xc3, 0xbc, 107 /* 'k' */], 3);
export const s_9_20: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xbc, 107 /* 'k' */], 4);
export const s_9_21: Ptr = byteArray([0xc3, 0xa9, 106 /* 'j' */, 0xc3, 0xbc, 107 /* 'k' */], 6);
export const s_9_22: Ptr = byteArray([109 /* 'm' */], 1);
export const s_9_23: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */], 2);
export const s_9_24: Ptr = byteArray([101 /* 'e' */, 109 /* 'm' */], 2);
export const s_9_25: Ptr = byteArray([111 /* 'o' */, 109 /* 'm' */], 2);
export const s_9_26: Ptr = byteArray([0xc3, 0xa1, 109 /* 'm' */], 3);
export const s_9_27: Ptr = byteArray([0xc3, 0xa9, 109 /* 'm' */], 3);
export const s_9_28: Ptr = byteArray([111 /* 'o' */], 1);
export const s_9_29: Ptr = byteArray([0xc3, 0xa1], 2);
export const s_9_30: Ptr = byteArray([0xc3, 0xa9], 2);
export const a_9: among[] = structArray(among, 31, [{ s_size: 1, s: s_9_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_9_1, substring_i: -1, result: 1, function: 0 }, { s_size: 1, s: s_9_2, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_9_3, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_9_4, substring_i: -2, result: 1, function: 0 }, { s_size: 2, s: s_9_5, substring_i: -3, result: 1, function: 0 }, { s_size: 3, s: s_9_6, substring_i: -4, result: 2, function: 0 }, { s_size: 3, s: s_9_7, substring_i: -5, result: 3, function: 0 }, { s_size: 3, s: s_9_8, substring_i: -6, result: 1, function: 0 }, { s_size: 1, s: s_9_9, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_9_10, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_9_11, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_9_12, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_9_13, substring_i: -2, result: 2, function: 0 }, { s_size: 4, s: s_9_14, substring_i: -3, result: 3, function: 0 }, { s_size: 4, s: s_9_15, substring_i: -4, result: 1, function: 0 }, { s_size: 2, s: s_9_16, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_9_17, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_9_18, substring_i: -1, result: 2, function: 0 }, { s_size: 3, s: s_9_19, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_9_20, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_9_21, substring_i: -1, result: 3, function: 0 }, { s_size: 1, s: s_9_22, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_9_23, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_9_24, substring_i: -2, result: 1, function: 0 }, { s_size: 2, s: s_9_25, substring_i: -3, result: 1, function: 0 }, { s_size: 3, s: s_9_26, substring_i: -4, result: 2, function: 0 }, { s_size: 3, s: s_9_27, substring_i: -5, result: 3, function: 0 }, { s_size: 1, s: s_9_28, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_9_29, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_9_30, substring_i: 0, result: 3, function: 0 }]);
export const s_10_0: Ptr = byteArray([105 /* 'i' */, 100 /* 'd' */], 2);
export const s_10_1: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 100 /* 'd' */], 3);
export const s_10_2: Ptr = byteArray([106 /* 'j' */, 97 /* 'a' */, 105 /* 'i' */, 100 /* 'd' */], 4);
export const s_10_3: Ptr = byteArray([101 /* 'e' */, 105 /* 'i' */, 100 /* 'd' */], 3);
export const s_10_4: Ptr = byteArray([106 /* 'j' */, 101 /* 'e' */, 105 /* 'i' */, 100 /* 'd' */], 4);
export const s_10_5: Ptr = byteArray([0xc3, 0xa1, 105 /* 'i' */, 100 /* 'd' */], 4);
export const s_10_6: Ptr = byteArray([0xc3, 0xa9, 105 /* 'i' */, 100 /* 'd' */], 4);
export const s_10_7: Ptr = byteArray([105 /* 'i' */], 1);
export const s_10_8: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */], 2);
export const s_10_9: Ptr = byteArray([106 /* 'j' */, 97 /* 'a' */, 105 /* 'i' */], 3);
export const s_10_10: Ptr = byteArray([101 /* 'e' */, 105 /* 'i' */], 2);
export const s_10_11: Ptr = byteArray([106 /* 'j' */, 101 /* 'e' */, 105 /* 'i' */], 3);
export const s_10_12: Ptr = byteArray([0xc3, 0xa1, 105 /* 'i' */], 3);
export const s_10_13: Ptr = byteArray([0xc3, 0xa9, 105 /* 'i' */], 3);
export const s_10_14: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */, 107 /* 'k' */], 4);
export const s_10_15: Ptr = byteArray([101 /* 'e' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */, 107 /* 'k' */], 5);
export const s_10_16: Ptr = byteArray([106 /* 'j' */, 101 /* 'e' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */, 107 /* 'k' */], 6);
export const s_10_17: Ptr = byteArray([0xc3, 0xa9, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */, 107 /* 'k' */], 6);
export const s_10_18: Ptr = byteArray([105 /* 'i' */, 107 /* 'k' */], 2);
export const s_10_19: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 107 /* 'k' */], 3);
export const s_10_20: Ptr = byteArray([106 /* 'j' */, 97 /* 'a' */, 105 /* 'i' */, 107 /* 'k' */], 4);
export const s_10_21: Ptr = byteArray([101 /* 'e' */, 105 /* 'i' */, 107 /* 'k' */], 3);
export const s_10_22: Ptr = byteArray([106 /* 'j' */, 101 /* 'e' */, 105 /* 'i' */, 107 /* 'k' */], 4);
export const s_10_23: Ptr = byteArray([0xc3, 0xa1, 105 /* 'i' */, 107 /* 'k' */], 4);
export const s_10_24: Ptr = byteArray([0xc3, 0xa9, 105 /* 'i' */, 107 /* 'k' */], 4);
export const s_10_25: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 107 /* 'k' */], 3);
export const s_10_26: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 110 /* 'n' */, 107 /* 'k' */], 4);
export const s_10_27: Ptr = byteArray([106 /* 'j' */, 97 /* 'a' */, 105 /* 'i' */, 110 /* 'n' */, 107 /* 'k' */], 5);
export const s_10_28: Ptr = byteArray([101 /* 'e' */, 105 /* 'i' */, 110 /* 'n' */, 107 /* 'k' */], 4);
export const s_10_29: Ptr = byteArray([106 /* 'j' */, 101 /* 'e' */, 105 /* 'i' */, 110 /* 'n' */, 107 /* 'k' */], 5);
export const s_10_30: Ptr = byteArray([0xc3, 0xa1, 105 /* 'i' */, 110 /* 'n' */, 107 /* 'k' */], 5);
export const s_10_31: Ptr = byteArray([0xc3, 0xa9, 105 /* 'i' */, 110 /* 'n' */, 107 /* 'k' */], 5);
export const s_10_32: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 116 /* 't' */, 111 /* 'o' */, 107 /* 'k' */], 5);
export const s_10_33: Ptr = byteArray([106 /* 'j' */, 97 /* 'a' */, 105 /* 'i' */, 116 /* 't' */, 111 /* 'o' */, 107 /* 'k' */], 6);
export const s_10_34: Ptr = byteArray([0xc3, 0xa1, 105 /* 'i' */, 116 /* 't' */, 111 /* 'o' */, 107 /* 'k' */], 6);
export const s_10_35: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */], 2);
export const s_10_36: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 109 /* 'm' */], 3);
export const s_10_37: Ptr = byteArray([106 /* 'j' */, 97 /* 'a' */, 105 /* 'i' */, 109 /* 'm' */], 4);
export const s_10_38: Ptr = byteArray([101 /* 'e' */, 105 /* 'i' */, 109 /* 'm' */], 3);
export const s_10_39: Ptr = byteArray([106 /* 'j' */, 101 /* 'e' */, 105 /* 'i' */, 109 /* 'm' */], 4);
export const s_10_40: Ptr = byteArray([0xc3, 0xa1, 105 /* 'i' */, 109 /* 'm' */], 4);
export const s_10_41: Ptr = byteArray([0xc3, 0xa9, 105 /* 'i' */, 109 /* 'm' */], 4);
export const a_10: among[] = structArray(among, 42, [{ s_size: 2, s: s_10_0, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_10_1, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_10_2, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_10_3, substring_i: -3, result: 1, function: 0 }, { s_size: 4, s: s_10_4, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_10_5, substring_i: -5, result: 2, function: 0 }, { s_size: 4, s: s_10_6, substring_i: -6, result: 3, function: 0 }, { s_size: 1, s: s_10_7, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_10_8, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_10_9, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_10_10, substring_i: -3, result: 1, function: 0 }, { s_size: 3, s: s_10_11, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_10_12, substring_i: -5, result: 2, function: 0 }, { s_size: 3, s: s_10_13, substring_i: -6, result: 3, function: 0 }, { s_size: 4, s: s_10_14, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_10_15, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_10_16, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_10_17, substring_i: -3, result: 3, function: 0 }, { s_size: 2, s: s_10_18, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_10_19, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_10_20, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_10_21, substring_i: -3, result: 1, function: 0 }, { s_size: 4, s: s_10_22, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_10_23, substring_i: -5, result: 2, function: 0 }, { s_size: 4, s: s_10_24, substring_i: -6, result: 3, function: 0 }, { s_size: 3, s: s_10_25, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_10_26, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_10_27, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_10_28, substring_i: -3, result: 1, function: 0 }, { s_size: 5, s: s_10_29, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_10_30, substring_i: -5, result: 2, function: 0 }, { s_size: 5, s: s_10_31, substring_i: -6, result: 3, function: 0 }, { s_size: 5, s: s_10_32, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_10_33, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_10_34, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_10_35, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_10_36, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_10_37, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_10_38, substring_i: -3, result: 1, function: 0 }, { s_size: 4, s: s_10_39, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_10_40, substring_i: -5, result: 2, function: 0 }, { s_size: 4, s: s_10_41, substring_i: -6, result: 3, function: 0 }]);
export const g_v: Ptr = byteArray([17, 65, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 17, 36, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1], 35);

export function r_mark_regions(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  (z as any as SN_local).i_p1 = z.l;
  do {
    lab0: {
      v_1 = z.c;
      if (in_grouping_U(z, g_v, 97, 369, 0)) {
        break lab0;
      }
      {
        lab1: {
          v_2 = z.c;
          {
            const ret: number = in_grouping_U(z, g_v, 97, 369, 1);
            if (ret < 0) {
              break lab1;
            }
            z.c += ret;
          }
          (z as any as SN_local).i_p1 = z.c;
        }
        z.c = v_2;
      }
      break;
    }
    z.c = v_1;
    {
      const ret: number = out_grouping_U(z, g_v, 97, 369, 1);
      if (ret < 0) {
        return 0;
      }
      z.c += ret;
    }
    (z as any as SN_local).i_p1 = z.c;
  } while (false);
  return 1;
}

export function r_R1(z: SN_env): number {
  return +((z as any as SN_local).i_p1 <= z.c);
}

export function r_v_ending(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 161 && z.p.$u8(z.c - 1) !== 169) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_0), 2, null);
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
  }
  return 1;
}

export function r_double(z: SN_env): number {
  {
    const v_1: number = z.l - z.c;
    if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (106790108 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
      return 0;
    }
    if (find_among_b(z, firstOf(a_1), 23, null) === 0) {
      return 0;
    }
    z.c = z.l - v_1;
  }
  return 1;
}

export function r_undouble(z: SN_env): number {
  {
    const ret: number = skip_b_utf8(z.p, z.c, z.lb, 1);
    if (ret < 0) {
      return 0;
    }
    z.c = ret;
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

export function r_instrum(z: SN_env): number {
  z.ket = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 108) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_2), 2, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = r_R1(z);
    if (ret <= 0) {
      return ret;
    }
  }
  {
    const ret: number = r_double(z);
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
  return r_undouble(z);
}

export function r_case(z: SN_env): number {
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_3), 44, null) === 0) {
    return 0;
  }
  z.bra = z.c;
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
  return r_v_ending(z);
}

export function r_case_special(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) !== 110 && z.p.$u8(z.c - 1) !== 116) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_4), 3, null);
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
        const ret: number = slice_from_s(z, 1, s_2);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 1, s_3);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_case_other(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 3 <= z.lb || z.p.$u8(z.c - 1) !== 108) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_5), 6, null);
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
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 1, s_4);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      {
        const ret: number = slice_from_s(z, 1, s_5);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_factive(z: SN_env): number {
  z.ket = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 161 && z.p.$u8(z.c - 1) !== 169) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_6), 2, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = r_R1(z);
    if (ret <= 0) {
      return ret;
    }
  }
  {
    const ret: number = r_double(z);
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
  return r_undouble(z);
}

export function r_plural(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 107) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_7), 7, null);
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
        const ret: number = slice_from_s(z, 1, s_6);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 1, s_7);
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
  return 1;
}

export function r_owned(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 105 && z.p.$u8(z.c - 1) !== 169) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_8), 12, null);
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
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 1, s_8);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      {
        const ret: number = slice_from_s(z, 1, s_9);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_sing_owner(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  among_var = find_among_b(z, firstOf(a_9), 31, null);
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
        const ret: number = slice_del(z);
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
        const ret: number = slice_from_s(z, 1, s_11);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_plur_owner(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (10768 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_10), 42, null);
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
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 1, s_12);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      {
        const ret: number = slice_from_s(z, 1, s_13);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function hungarian_UTF_8_stem(z: SN_env): number {
  {
    const v_1: number = z.c;
    {
      const ret: number = r_mark_regions(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_1;
  }
  z.lb = z.c;
  z.c = z.l;
  {
    const v_2: number = z.l - z.c;
    {
      const ret: number = r_instrum(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_2;
  }
  {
    const v_3: number = z.l - z.c;
    {
      const ret: number = r_case(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_3;
  }
  {
    const v_4: number = z.l - z.c;
    {
      const ret: number = r_case_special(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_4;
  }
  {
    const v_5: number = z.l - z.c;
    {
      const ret: number = r_case_other(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_5;
  }
  {
    const v_6: number = z.l - z.c;
    {
      const ret: number = r_factive(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_6;
  }
  {
    const v_7: number = z.l - z.c;
    {
      const ret: number = r_owned(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_7;
  }
  {
    const v_8: number = z.l - z.c;
    {
      const ret: number = r_sing_owner(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_8;
  }
  {
    const v_9: number = z.l - z.c;
    {
      const ret: number = r_plur_owner(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_9;
  }
  {
    const v_10: number = z.l - z.c;
    {
      const ret: number = r_plural(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_10;
  }
  z.c = z.lb;
  return 1;
}

export function hungarian_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).i_p1 = 0;
  }
  return z;
}

export function hungarian_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
