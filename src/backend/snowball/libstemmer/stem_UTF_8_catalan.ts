// Generated from catalan.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { find_among, find_among_b, in_grouping_U, out_grouping_U, skip_utf8, slice_del, slice_from_s } from './utilities.ts';
import { SN_env } from '../../../include/snowball/libstemmer/api.ts';
import { among } from '../../../include/snowball/libstemmer/snowball_runtime.ts';
import { Layout, Ptr, bare, byteArray, elemAt, firstOf, sizeof, structArray } from '../../../runtime/c.ts';

export class SN_local extends bare(SN_env) {
  i_p2: number = 0;
  i_p1: number = 0;
  constructor() { super(); this.p$v = null; this.p$p = null; this.c = 0; this.l = 0; this.lb = 0; this.bra = 0; this.ket = 0; this.af = 0; }
  $copy(s: any): void { super.$copy(s); this.i_p2 = s.i_p2; this.i_p1 = s.i_p1; }
  $clear(): void { super.$clear(); this.i_p2 = 0; this.i_p1 = 0; }
  static at(p: SN_local, i: number): SN_local { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["i_p2", 32, "i32", 0], ["i_p1", 36, "i32", 0]];
}

export const s_0: Ptr = byteArray([97 /* 'a' */], 1);
export const s_1: Ptr = byteArray([101 /* 'e' */], 1);
export const s_2: Ptr = byteArray([105 /* 'i' */], 1);
export const s_3: Ptr = byteArray([111 /* 'o' */], 1);
export const s_4: Ptr = byteArray([117 /* 'u' */], 1);
export const s_5: Ptr = byteArray([46 /* '.' */], 1);
export const s_6: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 103 /* 'g' */], 3);
export const s_7: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */], 2);
export const s_8: Ptr = byteArray([99 /* 'c' */], 1);
export const s_9: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */], 2);
export const s_0_1: Ptr = byteArray([0xc2, 0xb7], 2);
export const s_0_2: Ptr = byteArray([0xc3, 0xa0], 2);
export const s_0_3: Ptr = byteArray([0xc3, 0xa1], 2);
export const s_0_4: Ptr = byteArray([0xc3, 0xa8], 2);
export const s_0_5: Ptr = byteArray([0xc3, 0xa9], 2);
export const s_0_6: Ptr = byteArray([0xc3, 0xac], 2);
export const s_0_7: Ptr = byteArray([0xc3, 0xad], 2);
export const s_0_8: Ptr = byteArray([0xc3, 0xaf], 2);
export const s_0_9: Ptr = byteArray([0xc3, 0xb2], 2);
export const s_0_10: Ptr = byteArray([0xc3, 0xb3], 2);
export const s_0_11: Ptr = byteArray([0xc3, 0xba], 2);
export const s_0_12: Ptr = byteArray([0xc3, 0xbc], 2);
export const a_0: among[] = structArray(among, 13, [{ s_size: 0, s: null, substring_i: 0, result: 7, function: 0 }, { s_size: 2, s: s_0_1, substring_i: -1, result: 6, function: 0 }, { s_size: 2, s: s_0_2, substring_i: -2, result: 1, function: 0 }, { s_size: 2, s: s_0_3, substring_i: -3, result: 1, function: 0 }, { s_size: 2, s: s_0_4, substring_i: -4, result: 2, function: 0 }, { s_size: 2, s: s_0_5, substring_i: -5, result: 2, function: 0 }, { s_size: 2, s: s_0_6, substring_i: -6, result: 3, function: 0 }, { s_size: 2, s: s_0_7, substring_i: -7, result: 3, function: 0 }, { s_size: 2, s: s_0_8, substring_i: -8, result: 3, function: 0 }, { s_size: 2, s: s_0_9, substring_i: -9, result: 4, function: 0 }, { s_size: 2, s: s_0_10, substring_i: -10, result: 4, function: 0 }, { s_size: 2, s: s_0_11, substring_i: -11, result: 5, function: 0 }, { s_size: 2, s: s_0_12, substring_i: -12, result: 5, function: 0 }]);
export const s_1_0: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */], 2);
export const s_1_1: Ptr = byteArray([45 /* '-' */, 108 /* 'l' */, 97 /* 'a' */], 3);
export const s_1_2: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 108 /* 'l' */, 97 /* 'a' */], 4);
export const s_1_3: Ptr = byteArray([108 /* 'l' */, 101 /* 'e' */], 2);
export const s_1_4: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */], 2);
export const s_1_5: Ptr = byteArray([45 /* '-' */, 109 /* 'm' */, 101 /* 'e' */], 3);
export const s_1_6: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */], 2);
export const s_1_7: Ptr = byteArray([45 /* '-' */, 116 /* 't' */, 101 /* 'e' */], 3);
export const s_1_8: Ptr = byteArray([104 /* 'h' */, 105 /* 'i' */], 2);
export const s_1_9: Ptr = byteArray([39 /* ''' */, 104 /* 'h' */, 105 /* 'i' */], 3);
export const s_1_10: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */], 2);
export const s_1_11: Ptr = byteArray([45 /* '-' */, 108 /* 'l' */, 105 /* 'i' */], 3);
export const s_1_12: Ptr = byteArray([39 /* ''' */, 108 /* 'l' */], 2);
export const s_1_13: Ptr = byteArray([39 /* ''' */, 109 /* 'm' */], 2);
export const s_1_14: Ptr = byteArray([45 /* '-' */, 109 /* 'm' */], 2);
export const s_1_15: Ptr = byteArray([39 /* ''' */, 110 /* 'n' */], 2);
export const s_1_16: Ptr = byteArray([45 /* '-' */, 110 /* 'n' */], 2);
export const s_1_17: Ptr = byteArray([104 /* 'h' */, 111 /* 'o' */], 2);
export const s_1_18: Ptr = byteArray([39 /* ''' */, 104 /* 'h' */, 111 /* 'o' */], 3);
export const s_1_19: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */], 2);
export const s_1_20: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 108 /* 'l' */, 111 /* 'o' */], 4);
export const s_1_21: Ptr = byteArray([39 /* ''' */, 115 /* 's' */], 2);
export const s_1_22: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 115 /* 's' */], 3);
export const s_1_23: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 108 /* 'l' */, 97 /* 'a' */, 115 /* 's' */], 5);
export const s_1_24: Ptr = byteArray([108 /* 'l' */, 101 /* 'e' */, 115 /* 's' */], 3);
export const s_1_25: Ptr = byteArray([45 /* '-' */, 108 /* 'l' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_1_26: Ptr = byteArray([39 /* ''' */, 108 /* 'l' */, 115 /* 's' */], 3);
export const s_1_27: Ptr = byteArray([45 /* '-' */, 108 /* 'l' */, 115 /* 's' */], 3);
export const s_1_28: Ptr = byteArray([39 /* ''' */, 110 /* 'n' */, 115 /* 's' */], 3);
export const s_1_29: Ptr = byteArray([45 /* '-' */, 110 /* 'n' */, 115 /* 's' */], 3);
export const s_1_30: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 115 /* 's' */], 3);
export const s_1_31: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 115 /* 's' */], 3);
export const s_1_32: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 108 /* 'l' */, 111 /* 'o' */, 115 /* 's' */], 5);
export const s_1_33: Ptr = byteArray([110 /* 'n' */, 111 /* 'o' */, 115 /* 's' */], 3);
export const s_1_34: Ptr = byteArray([45 /* '-' */, 110 /* 'n' */, 111 /* 'o' */, 115 /* 's' */], 4);
export const s_1_35: Ptr = byteArray([118 /* 'v' */, 111 /* 'o' */, 115 /* 's' */], 3);
export const s_1_36: Ptr = byteArray([117 /* 'u' */, 115 /* 's' */], 2);
export const s_1_37: Ptr = byteArray([45 /* '-' */, 117 /* 'u' */, 115 /* 's' */], 3);
export const s_1_38: Ptr = byteArray([39 /* ''' */, 116 /* 't' */], 2);
export const a_1: among[] = structArray(among, 39, [{ s_size: 2, s: s_1_0, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_1, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_2, substring_i: -2, result: 1, function: 0 }, { s_size: 2, s: s_1_3, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_4, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_5, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_1_6, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_7, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_8, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_9, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_1_10, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_11, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_1_12, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_13, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_14, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_15, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_16, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_17, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_18, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_1_19, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_20, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_1_21, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_22, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_23, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_24, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_25, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_26, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_27, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_28, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_29, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_30, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_31, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_32, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_33, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_34, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_35, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_36, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_37, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_1_38, substring_i: 0, result: 1, function: 0 }]);
export const s_2_0: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 97 /* 'a' */], 3);
export const s_2_1: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb3, 103 /* 'g' */, 105 /* 'i' */, 99 /* 'c' */, 97 /* 'a' */], 7);
export const s_2_2: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 99 /* 'c' */, 97 /* 'a' */], 4);
export const s_2_3: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 97 /* 'a' */], 3);
export const s_2_4: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 99 /* 'c' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_2_5: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 99 /* 'c' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_2_6: Ptr = byteArray([0xc3, 0xa8, 110 /* 'n' */, 99 /* 'c' */, 105 /* 'i' */, 97 /* 'a' */], 6);
export const s_2_7: Ptr = byteArray([0xc3, 0xad, 99 /* 'c' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_2_8: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 103 /* 'g' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_2_9: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 105 /* 'i' */, 97 /* 'a' */], 4);
export const s_2_10: Ptr = byteArray([0xc3, 0xad, 105 /* 'i' */, 110 /* 'n' */, 105 /* 'i' */, 97 /* 'a' */], 6);
export const s_2_11: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 105 /* 'i' */, 97 /* 'a' */], 4);
export const s_2_12: Ptr = byteArray([0xc3, 0xa0, 114 /* 'r' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_2_13: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 0xc3, 0xb2, 114 /* 'r' */, 105 /* 'i' */, 97 /* 'a' */], 7);
export const s_2_14: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 108 /* 'l' */, 97 /* 'a' */], 4);
export const s_2_15: Ptr = byteArray([101 /* 'e' */, 108 /* 'l' */, 108 /* 'l' */, 97 /* 'a' */], 4);
export const s_2_16: Ptr = byteArray([0xc3, 0xad, 118 /* 'v' */, 111 /* 'o' */, 108 /* 'l' */, 97 /* 'a' */], 6);
export const s_2_17: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 97 /* 'a' */], 3);
export const s_2_18: Ptr = byteArray([0xc3, 0xad, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 97 /* 'a' */], 7);
export const s_2_19: Ptr = byteArray([113 /* 'q' */, 117 /* 'u' */, 0xc3, 0xad, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 97 /* 'a' */], 9);
export const s_2_20: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 97 /* 'a' */], 3);
export const s_2_21: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 97 /* 'a' */], 3);
export const s_2_22: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */], 3);
export const s_2_23: Ptr = byteArray([115 /* 's' */, 102 /* 'f' */, 101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */], 5);
export const s_2_24: Ptr = byteArray([111 /* 'o' */, 114 /* 'r' */, 97 /* 'a' */], 3);
export const s_2_25: Ptr = byteArray([100 /* 'd' */, 111 /* 'o' */, 114 /* 'r' */, 97 /* 'a' */], 4);
export const s_2_26: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 111 /* 'o' */, 114 /* 'r' */, 97 /* 'a' */], 5);
export const s_2_27: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 117 /* 'u' */, 114 /* 'r' */, 97 /* 'a' */], 5);
export const s_2_28: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 97 /* 'a' */], 3);
export const s_2_29: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */, 97 /* 'a' */], 3);
export const s_2_30: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 115 /* 's' */, 97 /* 'a' */], 4);
export const s_2_31: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 115 /* 's' */, 97 /* 'a' */], 4);
export const s_2_32: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 97 /* 'a' */], 4);
export const s_2_33: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */, 97 /* 'a' */], 3);
export const s_2_34: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 97 /* 'a' */], 3);
export const s_2_35: Ptr = byteArray([111 /* 'o' */, 116 /* 't' */, 97 /* 'a' */], 3);
export const s_2_36: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 97 /* 'a' */], 4);
export const s_2_37: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 108 /* 'l' */, 105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 97 /* 'a' */], 7);
export const s_2_38: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 97 /* 'a' */], 7);
export const s_2_39: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 97 /* 'a' */], 3);
export const s_2_40: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 118 /* 'v' */, 97 /* 'a' */], 5);
export const s_2_41: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa7, 97 /* 'a' */], 4);
export const s_2_42: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 103 /* 'g' */, 0xc3, 0xad, 97 /* 'a' */], 6);
export const s_2_43: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */], 2);
export const s_2_44: Ptr = byteArray([0xc3, 0xad, 115 /* 's' */, 116 /* 't' */, 105 /* 'i' */, 99 /* 'c' */], 6);
export const s_2_45: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 99 /* 'c' */], 3);
export const s_2_46: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 99 /* 'c' */], 3);
export const s_2_47: Ptr = byteArray([117 /* 'u' */, 100 /* 'd' */], 2);
export const s_2_48: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 103 /* 'g' */, 101 /* 'e' */], 4);
export const s_2_49: Ptr = byteArray([98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */], 3);
export const s_2_50: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */], 4);
export const s_2_51: Ptr = byteArray([105 /* 'i' */, 98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */], 4);
export const s_2_52: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 109 /* 'm' */, 101 /* 'e' */], 4);
export const s_2_53: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 108 /* 'l' */, 105 /* 'i' */, 115 /* 's' */, 109 /* 'm' */, 101 /* 'e' */], 7);
export const s_2_54: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 105 /* 'i' */, 115 /* 's' */, 109 /* 'm' */, 101 /* 'e' */], 7);
export const s_2_55: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 105 /* 'i' */, 115 /* 's' */, 109 /* 'm' */, 101 /* 'e' */], 6);
export const s_2_56: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 114 /* 'r' */, 101 /* 'e' */], 4);
export const s_2_57: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_2_58: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_2_59: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 105 /* 'i' */], 3);
export const s_2_60: Ptr = byteArray([0xc3, 0xad, 99 /* 'c' */, 105 /* 'i' */], 4);
export const s_2_61: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 103 /* 'g' */, 105 /* 'i' */], 4);
export const s_2_62: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */], 3);
export const s_2_63: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */, 114 /* 'r' */, 105 /* 'i' */], 4);
export const s_2_64: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */], 2);
export const s_2_65: Ptr = byteArray([105 /* 'i' */, 108 /* 'l' */], 2);
export const s_2_66: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 108 /* 'l' */], 3);
export const s_2_67: Ptr = byteArray([101 /* 'e' */, 108 /* 'l' */, 108 /* 'l' */], 3);
export const s_2_68: Ptr = byteArray([0xc3, 0xad, 118 /* 'v' */, 111 /* 'o' */, 108 /* 'l' */], 5);
export const s_2_69: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 97 /* 'a' */, 109 /* 'm' */], 4);
export const s_2_70: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 109 /* 'm' */], 5);
export const s_2_71: Ptr = byteArray([0xc3, 0xac, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 109 /* 'm' */], 6);
export const s_2_72: Ptr = byteArray([0xc3, 0xad, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 109 /* 'm' */], 6);
export const s_2_73: Ptr = byteArray([0xc3, 0xad, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */], 6);
export const s_2_74: Ptr = byteArray([113 /* 'q' */, 117 /* 'u' */, 0xc3, 0xad, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */], 8);
export const s_2_75: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */], 4);
export const s_2_76: Ptr = byteArray([0xc3, 0xac, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 6);
export const s_2_77: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */], 2);
export const s_2_78: Ptr = byteArray([105 /* 'i' */, 102 /* 'f' */, 105 /* 'i' */, 99 /* 'c' */, 97 /* 'a' */, 114 /* 'r' */], 6);
export const s_2_79: Ptr = byteArray([101 /* 'e' */, 103 /* 'g' */, 97 /* 'a' */, 114 /* 'r' */], 4);
export const s_2_80: Ptr = byteArray([101 /* 'e' */, 106 /* 'j' */, 97 /* 'a' */, 114 /* 'r' */], 4);
export const s_2_81: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 97 /* 'a' */, 114 /* 'r' */], 4);
export const s_2_82: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */, 114 /* 'r' */], 5);
export const s_2_83: Ptr = byteArray([102 /* 'f' */, 101 /* 'e' */, 114 /* 'r' */], 3);
export const s_2_84: Ptr = byteArray([111 /* 'o' */, 114 /* 'r' */], 2);
export const s_2_85: Ptr = byteArray([100 /* 'd' */, 111 /* 'o' */, 114 /* 'r' */], 3);
export const s_2_86: Ptr = byteArray([100 /* 'd' */, 117 /* 'u' */, 114 /* 'r' */], 3);
export const s_2_87: Ptr = byteArray([100 /* 'd' */, 111 /* 'o' */, 114 /* 'r' */, 97 /* 'a' */, 115 /* 's' */], 5);
export const s_2_88: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 115 /* 's' */], 3);
export const s_2_89: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb3, 103 /* 'g' */, 105 /* 'i' */, 99 /* 'c' */, 115 /* 's' */], 7);
export const s_2_90: Ptr = byteArray([117 /* 'u' */, 100 /* 'd' */, 115 /* 's' */], 3);
export const s_2_91: Ptr = byteArray([110 /* 'n' */, 99 /* 'c' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_2_92: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_2_93: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 99 /* 'c' */, 105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */], 6);
export const s_2_94: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 99 /* 'c' */, 105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */], 6);
export const s_2_95: Ptr = byteArray([0xc3, 0xa8, 110 /* 'n' */, 99 /* 'c' */, 105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */], 7);
export const s_2_96: Ptr = byteArray([0xc3, 0xad, 99 /* 'c' */, 105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */], 6);
export const s_2_97: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 103 /* 'g' */, 105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */], 6);
export const s_2_98: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_2_99: Ptr = byteArray([0xc3, 0xad, 110 /* 'n' */, 105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */], 6);
export const s_2_100: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_2_101: Ptr = byteArray([0xc3, 0xa0, 114 /* 'r' */, 105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */], 6);
export const s_2_102: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 0xc3, 0xb2, 114 /* 'r' */, 105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */], 8);
export const s_2_103: Ptr = byteArray([98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_2_104: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_2_105: Ptr = byteArray([105 /* 'i' */, 98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_2_106: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_2_107: Ptr = byteArray([0xc3, 0xad, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */, 115 /* 's' */], 8);
export const s_2_108: Ptr = byteArray([113 /* 'q' */, 117 /* 'u' */, 0xc3, 0xad, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */, 115 /* 's' */], 10);
export const s_2_109: Ptr = byteArray([102 /* 'f' */, 111 /* 'o' */, 114 /* 'r' */, 109 /* 'm' */, 101 /* 'e' */, 115 /* 's' */], 6);
export const s_2_110: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 109 /* 'm' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_2_111: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 108 /* 'l' */, 105 /* 'i' */, 115 /* 's' */, 109 /* 'm' */, 101 /* 'e' */, 115 /* 's' */], 8);
export const s_2_112: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_2_113: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_2_114: Ptr = byteArray([111 /* 'o' */, 114 /* 'r' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_2_115: Ptr = byteArray([100 /* 'd' */, 111 /* 'o' */, 114 /* 'r' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_2_116: Ptr = byteArray([105 /* 'i' */, 100 /* 'd' */, 111 /* 'o' */, 114 /* 'r' */, 101 /* 'e' */, 115 /* 's' */], 6);
export const s_2_117: Ptr = byteArray([100 /* 'd' */, 117 /* 'u' */, 114 /* 'r' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_2_118: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_2_119: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_2_120: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_2_121: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 116 /* 't' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_2_122: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_2_123: Ptr = byteArray([111 /* 'o' */, 116 /* 't' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_2_124: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_2_125: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 108 /* 'l' */, 105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 101 /* 'e' */, 115 /* 's' */], 8);
export const s_2_126: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 101 /* 'e' */, 115 /* 's' */], 8);
export const s_2_127: Ptr = byteArray([105 /* 'i' */, 113 /* 'q' */, 117 /* 'u' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_2_128: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb3, 103 /* 'g' */, 105 /* 'i' */, 113 /* 'q' */, 117 /* 'u' */, 101 /* 'e' */, 115 /* 's' */], 9);
export const s_2_129: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_2_130: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 118 /* 'v' */, 101 /* 'e' */, 115 /* 's' */], 6);
export const s_2_131: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 103 /* 'g' */, 0xc3, 0xad, 101 /* 'e' */, 115 /* 's' */], 7);
export const s_2_132: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 108 /* 'l' */, 101 /* 'e' */, 110 /* 'n' */, 103 /* 'g' */, 0xc3, 0xbc, 101 /* 'e' */, 115 /* 's' */], 10);
export const s_2_133: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 105 /* 'i' */, 115 /* 's' */], 4);
export const s_2_134: Ptr = byteArray([0xc3, 0xad, 99 /* 'c' */, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_2_135: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 103 /* 'g' */, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_2_136: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */, 115 /* 's' */], 4);
export const s_2_137: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */, 114 /* 'r' */, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_2_138: Ptr = byteArray([108 /* 'l' */, 115 /* 's' */], 2);
export const s_2_139: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 115 /* 's' */], 3);
export const s_2_140: Ptr = byteArray([101 /* 'e' */, 108 /* 'l' */, 108 /* 'l' */, 115 /* 's' */], 4);
export const s_2_141: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 115 /* 's' */], 3);
export const s_2_142: Ptr = byteArray([0xc3, 0xad, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 115 /* 's' */], 7);
export const s_2_143: Ptr = byteArray([113 /* 'q' */, 117 /* 'u' */, 0xc3, 0xad, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 115 /* 's' */], 9);
export const s_2_144: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 115 /* 's' */], 4);
export const s_2_145: Ptr = byteArray([99 /* 'c' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 115 /* 's' */], 5);
export const s_2_146: Ptr = byteArray([97 /* 'a' */, 99 /* 'c' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 115 /* 's' */], 6);
export const s_2_147: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 111 /* 'o' */, 115 /* 's' */], 4);
export const s_2_148: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */, 111 /* 'o' */, 115 /* 's' */], 4);
export const s_2_149: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 115 /* 's' */, 111 /* 'o' */, 115 /* 's' */], 5);
export const s_2_150: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 111 /* 'o' */, 115 /* 's' */], 5);
export const s_2_151: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 115 /* 's' */], 3);
export const s_2_152: Ptr = byteArray([111 /* 'o' */, 114 /* 'r' */, 115 /* 's' */], 3);
export const s_2_153: Ptr = byteArray([100 /* 'd' */, 111 /* 'o' */, 114 /* 'r' */, 115 /* 's' */], 4);
export const s_2_154: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 111 /* 'o' */, 114 /* 'r' */, 115 /* 's' */], 5);
export const s_2_155: Ptr = byteArray([105 /* 'i' */, 100 /* 'd' */, 111 /* 'o' */, 114 /* 'r' */, 115 /* 's' */], 5);
export const s_2_156: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 115 /* 's' */], 3);
export const s_2_157: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 97 /* 'a' */, 116 /* 't' */, 115 /* 's' */], 5);
export const s_2_158: Ptr = byteArray([98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */, 105 /* 'i' */, 116 /* 't' */, 97 /* 'a' */, 116 /* 't' */, 115 /* 's' */], 8);
export const s_2_159: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 105 /* 'i' */, 116 /* 't' */, 97 /* 'a' */, 116 /* 't' */, 115 /* 's' */], 7);
export const s_2_160: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 118 /* 'v' */, 105 /* 'i' */, 116 /* 't' */, 97 /* 'a' */, 116 /* 't' */, 115 /* 's' */], 9);
export const s_2_161: Ptr = byteArray([0xc3, 0xaf, 116 /* 't' */, 97 /* 'a' */, 116 /* 't' */, 115 /* 's' */], 6);
export const s_2_162: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */, 115 /* 's' */], 3);
export const s_2_163: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */, 115 /* 's' */], 4);
export const s_2_164: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 115 /* 's' */], 4);
export const s_2_165: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 115 /* 's' */], 5);
export const s_2_166: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 115 /* 's' */], 6);
export const s_2_167: Ptr = byteArray([111 /* 'o' */, 116 /* 't' */, 115 /* 's' */], 3);
export const s_2_168: Ptr = byteArray([117 /* 'u' */, 116 /* 't' */, 115 /* 's' */], 3);
export const s_2_169: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */, 115 /* 's' */], 3);
export const s_2_170: Ptr = byteArray([116 /* 't' */, 114 /* 'r' */, 105 /* 'i' */, 117 /* 'u' */, 115 /* 's' */], 5);
export const s_2_171: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 117 /* 'u' */, 115 /* 's' */], 5);
export const s_2_172: Ptr = byteArray([0xc3, 0xa8, 115 /* 's' */], 3);
export const s_2_173: Ptr = byteArray([0xc3, 0xa9, 115 /* 's' */], 3);
export const s_2_174: Ptr = byteArray([0xc3, 0xad, 115 /* 's' */], 3);
export const s_2_175: Ptr = byteArray([100 /* 'd' */, 0xc3, 0xad, 115 /* 's' */], 4);
export const s_2_176: Ptr = byteArray([0xc3, 0xb3, 115 /* 's' */], 3);
export const s_2_177: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 97 /* 'a' */, 116 /* 't' */], 4);
export const s_2_178: Ptr = byteArray([98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */, 105 /* 'i' */, 116 /* 't' */, 97 /* 'a' */, 116 /* 't' */], 7);
export const s_2_179: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 105 /* 'i' */, 116 /* 't' */, 97 /* 'a' */, 116 /* 't' */], 6);
export const s_2_180: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 118 /* 'v' */, 105 /* 'i' */, 116 /* 't' */, 97 /* 'a' */, 116 /* 't' */], 8);
export const s_2_181: Ptr = byteArray([0xc3, 0xaf, 116 /* 't' */, 97 /* 'a' */, 116 /* 't' */], 5);
export const s_2_182: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */], 2);
export const s_2_183: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */], 3);
export const s_2_184: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 3);
export const s_2_185: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 4);
export const s_2_186: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 4);
export const s_2_187: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 5);
export const s_2_188: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 97 /* 'a' */, 109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 7);
export const s_2_189: Ptr = byteArray([111 /* 'o' */, 116 /* 't' */], 2);
export const s_2_190: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 117 /* 'u' */], 5);
export const s_2_191: Ptr = byteArray([0xc3, 0xac, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 117 /* 'u' */], 6);
export const s_2_192: Ptr = byteArray([0xc3, 0xad, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 117 /* 'u' */], 6);
export const s_2_193: Ptr = byteArray([116 /* 't' */, 114 /* 'r' */, 105 /* 'i' */, 117 /* 'u' */], 4);
export const s_2_194: Ptr = byteArray([0xc3, 0xad, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 117 /* 'u' */], 6);
export const s_2_195: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 117 /* 'u' */], 4);
export const s_2_196: Ptr = byteArray([0xc3, 0xb3], 2);
export const s_2_197: Ptr = byteArray([105 /* 'i' */, 0xc3, 0xb3], 3);
export const s_2_198: Ptr = byteArray([99 /* 'c' */, 105 /* 'i' */, 0xc3, 0xb3], 4);
export const s_2_199: Ptr = byteArray([97 /* 'a' */, 99 /* 'c' */, 105 /* 'i' */, 0xc3, 0xb3], 5);
export const a_2: among[] = structArray(among, 200, [{ s_size: 3, s: s_2_0, substring_i: 0, result: 4, function: 0 }, { s_size: 7, s: s_2_1, substring_i: -1, result: 3, function: 0 }, { s_size: 4, s: s_2_2, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_3, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_2_4, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_5, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_6, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_7, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_8, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_2_9, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_10, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_2_11, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_12, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_2_13, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_14, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_15, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_16, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_17, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_2_18, substring_i: -1, result: 1, function: 0 }, { s_size: 9, s: s_2_19, substring_i: -1, result: 5, function: 0 }, { s_size: 3, s: s_2_20, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_21, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_22, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_23, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_2_24, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_25, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_2_26, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_2_27, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_28, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_29, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_30, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_31, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_32, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_33, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_34, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_35, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_36, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_2_37, substring_i: -1, result: 1, function: 0 }, { s_size: 7, s: s_2_38, substring_i: -2, result: 1, function: 0 }, { s_size: 3, s: s_2_39, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_40, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_2_41, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_42, substring_i: 0, result: 3, function: 0 }, { s_size: 2, s: s_2_43, substring_i: 0, result: 4, function: 0 }, { s_size: 6, s: s_2_44, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_2_45, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_46, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_47, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_48, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_49, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_50, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_2_51, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_2_52, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_2_53, substring_i: -1, result: 1, function: 0 }, { s_size: 7, s: s_2_54, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_2_55, substring_i: -3, result: 1, function: 0 }, { s_size: 4, s: s_2_56, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_57, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_58, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_59, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_60, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_61, substring_i: 0, result: 3, function: 0 }, { s_size: 3, s: s_2_62, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_63, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_64, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_65, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_66, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_67, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_68, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_69, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_70, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_71, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_72, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_73, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_2_74, substring_i: -1, result: 5, function: 0 }, { s_size: 4, s: s_2_75, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_76, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_77, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_78, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_2_79, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_2_80, substring_i: -3, result: 1, function: 0 }, { s_size: 4, s: s_2_81, substring_i: -4, result: 1, function: 0 }, { s_size: 5, s: s_2_82, substring_i: -5, result: 1, function: 0 }, { s_size: 3, s: s_2_83, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_84, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_85, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_2_86, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_87, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_88, substring_i: 0, result: 4, function: 0 }, { s_size: 7, s: s_2_89, substring_i: -1, result: 3, function: 0 }, { s_size: 3, s: s_2_90, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_91, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_92, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_2_93, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_94, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_2_95, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_96, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_97, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_2_98, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_99, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_100, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_101, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_2_102, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_103, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_104, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_2_105, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_2_106, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_2_107, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_2_108, substring_i: -1, result: 5, function: 0 }, { s_size: 6, s: s_2_109, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_110, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_2_111, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_2_112, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_113, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_114, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_115, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_2_116, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_2_117, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_118, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_119, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_120, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_121, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_122, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_123, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_124, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_2_125, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_2_126, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_2_127, substring_i: 0, result: 4, function: 0 }, { s_size: 9, s: s_2_128, substring_i: -1, result: 3, function: 0 }, { s_size: 4, s: s_2_129, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_130, substring_i: -1, result: 1, function: 0 }, { s_size: 7, s: s_2_131, substring_i: 0, result: 3, function: 0 }, { s_size: 10, s: s_2_132, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_133, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_134, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_135, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_2_136, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_137, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_138, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_139, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_2_140, substring_i: -2, result: 1, function: 0 }, { s_size: 3, s: s_2_141, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_2_142, substring_i: -1, result: 1, function: 0 }, { s_size: 9, s: s_2_143, substring_i: -1, result: 5, function: 0 }, { s_size: 4, s: s_2_144, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_145, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_2_146, substring_i: -1, result: 2, function: 0 }, { s_size: 4, s: s_2_147, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_148, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_149, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_150, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_151, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_152, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_153, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_2_154, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_2_155, substring_i: -2, result: 1, function: 0 }, { s_size: 3, s: s_2_156, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_157, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_2_158, substring_i: -1, result: 1, function: 0 }, { s_size: 7, s: s_2_159, substring_i: -2, result: 1, function: 0 }, { s_size: 9, s: s_2_160, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_2_161, substring_i: -5, result: 1, function: 0 }, { s_size: 3, s: s_2_162, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_163, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_164, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_165, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_2_166, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_2_167, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_168, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_169, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_170, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_2_171, substring_i: -2, result: 1, function: 0 }, { s_size: 3, s: s_2_172, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_173, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_174, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_175, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_2_176, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_177, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_2_178, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_2_179, substring_i: -2, result: 1, function: 0 }, { s_size: 8, s: s_2_180, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_2_181, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_182, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_183, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_184, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_185, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_2_186, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_2_187, substring_i: -1, result: 1, function: 0 }, { s_size: 7, s: s_2_188, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_2_189, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_190, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_191, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_192, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_193, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_194, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_195, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_196, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_197, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_2_198, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_2_199, substring_i: -1, result: 1, function: 0 }]);
export const s_3_0: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 97 /* 'a' */], 3);
export const s_3_1: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 99 /* 'c' */, 97 /* 'a' */], 4);
export const s_3_2: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 99 /* 'c' */, 97 /* 'a' */], 4);
export const s_3_3: Ptr = byteArray([0xc3, 0xaf, 115 /* 's' */, 99 /* 'c' */, 97 /* 'a' */], 5);
export const s_3_4: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 97 /* 'a' */], 3);
export const s_3_5: Ptr = byteArray([105 /* 'i' */, 100 /* 'd' */, 97 /* 'a' */], 3);
export const s_3_6: Ptr = byteArray([117 /* 'u' */, 100 /* 'd' */, 97 /* 'a' */], 3);
export const s_3_7: Ptr = byteArray([0xc3, 0xaf, 100 /* 'd' */, 97 /* 'a' */], 4);
export const s_3_8: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */], 2);
export const s_3_9: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */, 97 /* 'a' */], 4);
export const s_3_10: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 105 /* 'i' */, 97 /* 'a' */], 4);
export const s_3_11: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 97 /* 'a' */], 3);
export const s_3_12: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */], 4);
export const s_3_13: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 97 /* 'a' */], 3);
export const s_3_14: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 111 /* 'o' */, 114 /* 'r' */, 97 /* 'a' */], 5);
export const s_3_15: Ptr = byteArray([0xc3, 0xaf, 114 /* 'r' */, 97 /* 'a' */], 4);
export const s_3_16: Ptr = byteArray([97 /* 'a' */, 118 /* 'v' */, 97 /* 'a' */], 3);
export const s_3_17: Ptr = byteArray([105 /* 'i' */, 120 /* 'x' */, 97 /* 'a' */], 3);
export const s_3_18: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */], 4);
export const s_3_19: Ptr = byteArray([0xc3, 0xad, 97 /* 'a' */], 3);
export const s_3_20: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */], 5);
export const s_3_21: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */], 5);
export const s_3_22: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */], 5);
export const s_3_23: Ptr = byteArray([0xc3, 0xaf, 97 /* 'a' */], 3);
export const s_3_24: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 99 /* 'c' */], 3);
export const s_3_25: Ptr = byteArray([0xc3, 0xaf, 115 /* 's' */, 99 /* 'c' */], 4);
export const s_3_26: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */], 2);
export const s_3_27: Ptr = byteArray([101 /* 'e' */, 100 /* 'd' */], 2);
export const s_3_28: Ptr = byteArray([105 /* 'i' */, 100 /* 'd' */], 2);
export const s_3_29: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */], 2);
export const s_3_30: Ptr = byteArray([114 /* 'r' */, 101 /* 'e' */], 2);
export const s_3_31: Ptr = byteArray([100 /* 'd' */, 114 /* 'r' */, 101 /* 'e' */], 3);
export const s_3_32: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 101 /* 'e' */], 3);
export const s_3_33: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */, 101 /* 'e' */], 4);
export const s_3_34: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_3_35: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_3_36: Ptr = byteArray([105 /* 'i' */, 105 /* 'i' */], 2);
export const s_3_37: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 105 /* 'i' */], 3);
export const s_3_38: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 113 /* 'q' */, 117 /* 'u' */, 105 /* 'i' */], 5);
export const s_3_39: Ptr = byteArray([101 /* 'e' */, 105 /* 'i' */, 120 /* 'x' */, 105 /* 'i' */], 4);
export const s_3_40: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 122 /* 'z' */, 105 /* 'i' */], 4);
export const s_3_41: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */], 2);
export const s_3_42: Ptr = byteArray([101 /* 'e' */, 109 /* 'm' */], 2);
export const s_3_43: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 101 /* 'e' */, 109 /* 'm' */], 4);
export const s_3_44: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 101 /* 'e' */, 109 /* 'm' */], 4);
export const s_3_45: Ptr = byteArray([0xc3, 0xa0, 114 /* 'r' */, 101 /* 'e' */, 109 /* 'm' */], 5);
export const s_3_46: Ptr = byteArray([0xc3, 0xad, 114 /* 'r' */, 101 /* 'e' */, 109 /* 'm' */], 5);
export const s_3_47: Ptr = byteArray([0xc3, 0xa0, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 109 /* 'm' */], 6);
export const s_3_48: Ptr = byteArray([0xc3, 0xa9, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 109 /* 'm' */], 6);
export const s_3_49: Ptr = byteArray([105 /* 'i' */, 103 /* 'g' */, 117 /* 'u' */, 101 /* 'e' */, 109 /* 'm' */], 5);
export const s_3_50: Ptr = byteArray([0xc3, 0xaf, 103 /* 'g' */, 117 /* 'u' */, 101 /* 'e' */, 109 /* 'm' */], 6);
export const s_3_51: Ptr = byteArray([97 /* 'a' */, 118 /* 'v' */, 101 /* 'e' */, 109 /* 'm' */], 4);
export const s_3_52: Ptr = byteArray([0xc3, 0xa0, 118 /* 'v' */, 101 /* 'e' */, 109 /* 'm' */], 5);
export const s_3_53: Ptr = byteArray([0xc3, 0xa1, 118 /* 'v' */, 101 /* 'e' */, 109 /* 'm' */], 5);
export const s_3_54: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xac, 101 /* 'e' */, 109 /* 'm' */], 6);
export const s_3_55: Ptr = byteArray([0xc3, 0xad, 101 /* 'e' */, 109 /* 'm' */], 4);
export const s_3_56: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xad, 101 /* 'e' */, 109 /* 'm' */], 6);
export const s_3_57: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xad, 101 /* 'e' */, 109 /* 'm' */], 6);
export const s_3_58: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */], 5);
export const s_3_59: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */], 5);
export const s_3_60: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */], 5);
export const s_3_61: Ptr = byteArray([0xc3, 0xa0, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */], 6);
export const s_3_62: Ptr = byteArray([0xc3, 0xa8, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */], 6);
export const s_3_63: Ptr = byteArray([0xc3, 0xa9, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */], 6);
export const s_3_64: Ptr = byteArray([0xc3, 0xad, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */], 6);
export const s_3_65: Ptr = byteArray([0xc3, 0xaf, 109 /* 'm' */], 3);
export const s_3_66: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */], 2);
export const s_3_67: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 97 /* 'a' */, 110 /* 'n' */], 4);
export const s_3_68: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */, 97 /* 'a' */, 110 /* 'n' */], 5);
export const s_3_69: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 97 /* 'a' */, 110 /* 'n' */], 4);
export const s_3_70: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */, 110 /* 'n' */], 5);
export const s_3_71: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 97 /* 'a' */, 110 /* 'n' */], 4);
export const s_3_72: Ptr = byteArray([0xc3, 0xad, 97 /* 'a' */, 110 /* 'n' */], 4);
export const s_3_73: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 110 /* 'n' */], 6);
export const s_3_74: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 110 /* 'n' */], 6);
export const s_3_75: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 110 /* 'n' */], 6);
export const s_3_76: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */], 2);
export const s_3_77: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 110 /* 'n' */], 3);
export const s_3_78: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_3_79: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 105 /* 'i' */, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_3_80: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 101 /* 'e' */, 110 /* 'n' */], 4);
export const s_3_81: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 110 /* 'n' */], 4);
export const s_3_82: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 101 /* 'e' */, 110 /* 'n' */], 4);
export const s_3_83: Ptr = byteArray([0xc3, 0xa0, 114 /* 'r' */, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_3_84: Ptr = byteArray([0xc3, 0xaf, 114 /* 'r' */, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_3_85: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 101 /* 'e' */, 110 /* 'n' */], 4);
export const s_3_86: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_3_87: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_3_88: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_3_89: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_3_90: Ptr = byteArray([0xc3, 0xa9, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 110 /* 'n' */], 6);
export const s_3_91: Ptr = byteArray([0xc3, 0xaf, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 110 /* 'n' */], 6);
export const s_3_92: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 113 /* 'q' */, 117 /* 'u' */, 101 /* 'e' */, 110 /* 'n' */], 6);
export const s_3_93: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 113 /* 'q' */, 117 /* 'u' */, 101 /* 'e' */, 110 /* 'n' */], 6);
export const s_3_94: Ptr = byteArray([0xc3, 0xaf, 115 /* 's' */, 113 /* 'q' */, 117 /* 'u' */, 101 /* 'e' */, 110 /* 'n' */], 7);
export const s_3_95: Ptr = byteArray([97 /* 'a' */, 118 /* 'v' */, 101 /* 'e' */, 110 /* 'n' */], 4);
export const s_3_96: Ptr = byteArray([105 /* 'i' */, 120 /* 'x' */, 101 /* 'e' */, 110 /* 'n' */], 4);
export const s_3_97: Ptr = byteArray([101 /* 'e' */, 105 /* 'i' */, 120 /* 'x' */, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_3_98: Ptr = byteArray([0xc3, 0xaf, 120 /* 'x' */, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_3_99: Ptr = byteArray([0xc3, 0xaf, 101 /* 'e' */, 110 /* 'n' */], 4);
export const s_3_100: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */], 2);
export const s_3_101: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 105 /* 'i' */, 110 /* 'n' */], 4);
export const s_3_102: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 3);
export const s_3_103: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 4);
export const s_3_104: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 5);
export const s_3_105: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 5);
export const s_3_106: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 5);
export const s_3_107: Ptr = byteArray([0xc3, 0xaf, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 6);
export const s_3_108: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 113 /* 'q' */, 117 /* 'u' */, 105 /* 'i' */, 110 /* 'n' */], 6);
export const s_3_109: Ptr = byteArray([101 /* 'e' */, 105 /* 'i' */, 120 /* 'x' */, 105 /* 'i' */, 110 /* 'n' */], 5);
export const s_3_110: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 111 /* 'o' */, 110 /* 'n' */], 4);
export const s_3_111: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 114 /* 'r' */, 111 /* 'o' */, 110 /* 'n' */], 5);
export const s_3_112: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xa1, 110 /* 'n' */], 5);
export const s_3_113: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xa1, 110 /* 'n' */], 5);
export const s_3_114: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xa1, 110 /* 'n' */], 5);
export const s_3_115: Ptr = byteArray([105 /* 'i' */, 0xc3, 0xaf, 110 /* 'n' */], 4);
export const s_3_116: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 111 /* 'o' */], 3);
export const s_3_117: Ptr = byteArray([105 /* 'i' */, 100 /* 'd' */, 111 /* 'o' */], 3);
export const s_3_118: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 100 /* 'd' */, 111 /* 'o' */], 4);
export const s_3_119: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 111 /* 'o' */], 5);
export const s_3_120: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */], 2);
export const s_3_121: Ptr = byteArray([105 /* 'i' */, 120 /* 'x' */, 111 /* 'o' */], 3);
export const s_3_122: Ptr = byteArray([101 /* 'e' */, 105 /* 'i' */, 120 /* 'x' */, 111 /* 'o' */], 4);
export const s_3_123: Ptr = byteArray([0xc3, 0xaf, 120 /* 'x' */, 111 /* 'o' */], 4);
export const s_3_124: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 122 /* 'z' */, 111 /* 'o' */], 4);
export const s_3_125: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */], 2);
export const s_3_126: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */, 114 /* 'r' */], 4);
export const s_3_127: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */], 2);
export const s_3_128: Ptr = byteArray([101 /* 'e' */, 105 /* 'i' */, 120 /* 'x' */, 101 /* 'e' */, 114 /* 'r' */], 5);
export const s_3_129: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */], 2);
export const s_3_130: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 111 /* 'o' */, 114 /* 'r' */], 4);
export const s_3_131: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */], 2);
export const s_3_132: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 97 /* 'a' */, 115 /* 's' */], 4);
export const s_3_133: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 97 /* 'a' */, 115 /* 's' */], 4);
export const s_3_134: Ptr = byteArray([105 /* 'i' */, 100 /* 'd' */, 97 /* 'a' */, 115 /* 's' */], 4);
export const s_3_135: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 97 /* 'a' */, 115 /* 's' */], 4);
export const s_3_136: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */, 115 /* 's' */], 5);
export const s_3_137: Ptr = byteArray([0xc3, 0xad, 97 /* 'a' */, 115 /* 's' */], 4);
export const s_3_138: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 115 /* 's' */], 6);
export const s_3_139: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 115 /* 's' */], 6);
export const s_3_140: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 115 /* 's' */], 6);
export const s_3_141: Ptr = byteArray([105 /* 'i' */, 100 /* 'd' */, 115 /* 's' */], 3);
export const s_3_142: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */], 2);
export const s_3_143: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_3_144: Ptr = byteArray([105 /* 'i' */, 100 /* 'd' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_3_145: Ptr = byteArray([117 /* 'u' */, 100 /* 'd' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_3_146: Ptr = byteArray([0xc3, 0xaf, 100 /* 'd' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_3_147: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 103 /* 'g' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_3_148: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */], 3);
export const s_3_149: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_3_150: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_3_151: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_3_152: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_3_153: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 111 /* 'o' */, 114 /* 'r' */, 101 /* 'e' */, 115 /* 's' */], 6);
export const s_3_154: Ptr = byteArray([0xc3, 0xaf, 114 /* 'r' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_3_155: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_3_156: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_3_157: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_3_158: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_3_159: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_3_160: Ptr = byteArray([0xc3, 0xaf, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 115 /* 's' */], 6);
export const s_3_161: Ptr = byteArray([113 /* 'q' */, 117 /* 'u' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_3_162: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 113 /* 'q' */, 117 /* 'u' */, 101 /* 'e' */, 115 /* 's' */], 6);
export const s_3_163: Ptr = byteArray([0xc3, 0xaf, 115 /* 's' */, 113 /* 'q' */, 117 /* 'u' */, 101 /* 'e' */, 115 /* 's' */], 7);
export const s_3_164: Ptr = byteArray([97 /* 'a' */, 118 /* 'v' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_3_165: Ptr = byteArray([105 /* 'i' */, 120 /* 'x' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_3_166: Ptr = byteArray([101 /* 'e' */, 105 /* 'i' */, 120 /* 'x' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_3_167: Ptr = byteArray([0xc3, 0xaf, 120 /* 'x' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_3_168: Ptr = byteArray([0xc3, 0xaf, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_3_169: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_3_170: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_3_171: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 6);
export const s_3_172: Ptr = byteArray([0xc3, 0xad, 97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_3_173: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 7);
export const s_3_174: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 7);
export const s_3_175: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 7);
export const s_3_176: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 101 /* 'e' */, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_3_177: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */, 101 /* 'e' */, 105 /* 'i' */, 115 /* 's' */], 6);
export const s_3_178: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 116 /* 't' */, 101 /* 'e' */, 105 /* 'i' */, 115 /* 's' */], 6);
export const s_3_179: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 101 /* 'e' */, 105 /* 'i' */, 115 /* 's' */], 6);
export const s_3_180: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 105 /* 'i' */, 115 /* 's' */], 4);
export const s_3_181: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 115 /* 's' */], 3);
export const s_3_182: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 105 /* 'i' */, 115 /* 's' */], 4);
export const s_3_183: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_3_184: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_3_185: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_3_186: Ptr = byteArray([0xc3, 0xaf, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 115 /* 's' */], 6);
export const s_3_187: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 113 /* 'q' */, 117 /* 'u' */, 105 /* 'i' */, 115 /* 's' */], 6);
export const s_3_188: Ptr = byteArray([101 /* 'e' */, 105 /* 'i' */, 120 /* 'x' */, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_3_189: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 122 /* 'z' */, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_3_190: Ptr = byteArray([0xc3, 0xa1, 105 /* 'i' */, 115 /* 's' */], 4);
export const s_3_191: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xa9, 105 /* 'i' */, 115 /* 's' */], 6);
export const s_3_192: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xa9, 105 /* 'i' */, 115 /* 's' */], 6);
export const s_3_193: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xa9, 105 /* 'i' */, 115 /* 's' */], 6);
export const s_3_194: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 115 /* 's' */], 3);
export const s_3_195: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 111 /* 'o' */, 115 /* 's' */], 4);
export const s_3_196: Ptr = byteArray([105 /* 'i' */, 100 /* 'd' */, 111 /* 'o' */, 115 /* 's' */], 4);
export const s_3_197: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 4);
export const s_3_198: Ptr = byteArray([0xc3, 0xa1, 98 /* 'b' */, 97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 7);
export const s_3_199: Ptr = byteArray([0xc3, 0xa1, 114 /* 'r' */, 97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 7);
export const s_3_200: Ptr = byteArray([105 /* 'i' */, 0xc3, 0xa9, 114 /* 'r' */, 97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 8);
export const s_3_201: Ptr = byteArray([0xc3, 0xad, 97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 6);
export const s_3_202: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 8);
export const s_3_203: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 8);
export const s_3_204: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xad, 97 /* 'a' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 8);
export const s_3_205: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 101 /* 'e' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 6);
export const s_3_206: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 6);
export const s_3_207: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 101 /* 'e' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 6);
export const s_3_208: Ptr = byteArray([0xc3, 0xa1, 115 /* 's' */, 101 /* 'e' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 7);
export const s_3_209: Ptr = byteArray([105 /* 'i' */, 0xc3, 0xa9, 115 /* 's' */, 101 /* 'e' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 8);
export const s_3_210: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 111 /* 'o' */, 115 /* 's' */], 4);
export const s_3_211: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 111 /* 'o' */, 114 /* 'r' */, 115 /* 's' */], 5);
export const s_3_212: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 115 /* 's' */], 3);
export const s_3_213: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */, 115 /* 's' */, 115 /* 's' */], 5);
export const s_3_214: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 115 /* 's' */], 3);
export const s_3_215: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 115 /* 's' */], 3);
export const s_3_216: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 115 /* 's' */], 3);
export const s_3_217: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 115 /* 's' */], 4);
export const s_3_218: Ptr = byteArray([0xc3, 0xa0, 115 /* 's' */], 3);
export const s_3_219: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xa0, 115 /* 's' */], 5);
export const s_3_220: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xa0, 115 /* 's' */], 5);
export const s_3_221: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xa1, 115 /* 's' */], 5);
export const s_3_222: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xa1, 115 /* 's' */], 5);
export const s_3_223: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xa1, 115 /* 's' */], 5);
export const s_3_224: Ptr = byteArray([0xc3, 0xa9, 115 /* 's' */], 3);
export const s_3_225: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xa9, 115 /* 's' */], 5);
export const s_3_226: Ptr = byteArray([0xc3, 0xad, 115 /* 's' */], 3);
export const s_3_227: Ptr = byteArray([105 /* 'i' */, 0xc3, 0xaf, 115 /* 's' */], 4);
export const s_3_228: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */], 2);
export const s_3_229: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */], 2);
export const s_3_230: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */], 3);
export const s_3_231: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 3);
export const s_3_232: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 116 /* 't' */], 3);
export const s_3_233: Ptr = byteArray([117 /* 'u' */, 116 /* 't' */], 2);
export const s_3_234: Ptr = byteArray([0xc3, 0xaf, 116 /* 't' */], 3);
export const s_3_235: Ptr = byteArray([97 /* 'a' */, 117 /* 'u' */], 2);
export const s_3_236: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */, 117 /* 'u' */], 4);
export const s_3_237: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 117 /* 'u' */], 3);
export const s_3_238: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 101 /* 'e' */, 117 /* 'u' */], 4);
export const s_3_239: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 101 /* 'e' */, 117 /* 'u' */], 4);
export const s_3_240: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 101 /* 'e' */, 117 /* 'u' */], 4);
export const s_3_241: Ptr = byteArray([0xc3, 0xa0, 114 /* 'r' */, 101 /* 'e' */, 117 /* 'u' */], 5);
export const s_3_242: Ptr = byteArray([0xc3, 0xad, 114 /* 'r' */, 101 /* 'e' */, 117 /* 'u' */], 5);
export const s_3_243: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 117 /* 'u' */], 5);
export const s_3_244: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 117 /* 'u' */], 5);
export const s_3_245: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 117 /* 'u' */], 7);
export const s_3_246: Ptr = byteArray([0xc3, 0xa0, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 117 /* 'u' */], 6);
export const s_3_247: Ptr = byteArray([0xc3, 0xa9, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 117 /* 'u' */], 6);
export const s_3_248: Ptr = byteArray([105 /* 'i' */, 103 /* 'g' */, 117 /* 'u' */, 101 /* 'e' */, 117 /* 'u' */], 5);
export const s_3_249: Ptr = byteArray([0xc3, 0xaf, 103 /* 'g' */, 117 /* 'u' */, 101 /* 'e' */, 117 /* 'u' */], 6);
export const s_3_250: Ptr = byteArray([0xc3, 0xa0, 118 /* 'v' */, 101 /* 'e' */, 117 /* 'u' */], 5);
export const s_3_251: Ptr = byteArray([0xc3, 0xa1, 118 /* 'v' */, 101 /* 'e' */, 117 /* 'u' */], 5);
export const s_3_252: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 122 /* 'z' */, 101 /* 'e' */, 117 /* 'u' */], 5);
export const s_3_253: Ptr = byteArray([0xc3, 0xac, 101 /* 'e' */, 117 /* 'u' */], 4);
export const s_3_254: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xac, 101 /* 'e' */, 117 /* 'u' */], 6);
export const s_3_255: Ptr = byteArray([0xc3, 0xad, 101 /* 'e' */, 117 /* 'u' */], 4);
export const s_3_256: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xad, 101 /* 'e' */, 117 /* 'u' */], 6);
export const s_3_257: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xad, 101 /* 'e' */, 117 /* 'u' */], 6);
export const s_3_258: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 117 /* 'u' */], 5);
export const s_3_259: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 117 /* 'u' */], 5);
export const s_3_260: Ptr = byteArray([0xc3, 0xa0, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 117 /* 'u' */], 6);
export const s_3_261: Ptr = byteArray([0xc3, 0xa8, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 117 /* 'u' */], 6);
export const s_3_262: Ptr = byteArray([0xc3, 0xa9, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 117 /* 'u' */], 6);
export const s_3_263: Ptr = byteArray([0xc3, 0xad, 115 /* 's' */, 115 /* 's' */, 105 /* 'i' */, 117 /* 'u' */], 6);
export const s_3_264: Ptr = byteArray([0xc3, 0xaf, 117 /* 'u' */], 3);
export const s_3_265: Ptr = byteArray([105 /* 'i' */, 120 /* 'x' */], 2);
export const s_3_266: Ptr = byteArray([101 /* 'e' */, 105 /* 'i' */, 120 /* 'x' */], 3);
export const s_3_267: Ptr = byteArray([0xc3, 0xaf, 120 /* 'x' */], 3);
export const s_3_268: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 122 /* 'z' */], 3);
export const s_3_269: Ptr = byteArray([105 /* 'i' */, 0xc3, 0xa0], 3);
export const s_3_270: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xa0], 4);
export const s_3_271: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xa0], 4);
export const s_3_272: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 122 /* 'z' */, 0xc3, 0xa0], 5);
export const s_3_273: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xa1], 4);
export const s_3_274: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xa1], 4);
export const s_3_275: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xa1], 4);
export const s_3_276: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xa8], 4);
export const s_3_277: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc3, 0xa9], 4);
export const s_3_278: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 0xc3, 0xa9], 4);
export const s_3_279: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xa9], 4);
export const s_3_280: Ptr = byteArray([0xc3, 0xad], 2);
export const s_3_281: Ptr = byteArray([105 /* 'i' */, 0xc3, 0xaf], 3);
export const s_3_282: Ptr = byteArray([105 /* 'i' */, 0xc3, 0xb3], 3);
export const a_3: among[] = structArray(among, 283, [{ s_size: 3, s: s_3_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_1, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_2, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_3, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_4, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_5, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_6, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_7, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_8, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_9, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_3_10, substring_i: -2, result: 1, function: 0 }, { s_size: 3, s: s_3_11, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_12, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_13, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_14, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_15, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_16, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_17, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_18, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_19, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_20, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_3_21, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_3_22, substring_i: -3, result: 1, function: 0 }, { s_size: 3, s: s_3_23, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_24, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_25, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_26, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_27, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_28, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_29, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_30, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_31, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_3_32, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_33, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_34, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_35, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_36, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_37, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_38, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_39, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_40, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_41, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_42, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_43, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_3_44, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_3_45, substring_i: -3, result: 1, function: 0 }, { s_size: 5, s: s_3_46, substring_i: -4, result: 1, function: 0 }, { s_size: 6, s: s_3_47, substring_i: -5, result: 1, function: 0 }, { s_size: 6, s: s_3_48, substring_i: -6, result: 1, function: 0 }, { s_size: 5, s: s_3_49, substring_i: -7, result: 1, function: 0 }, { s_size: 6, s: s_3_50, substring_i: -8, result: 1, function: 0 }, { s_size: 4, s: s_3_51, substring_i: -9, result: 1, function: 0 }, { s_size: 5, s: s_3_52, substring_i: -10, result: 1, function: 0 }, { s_size: 5, s: s_3_53, substring_i: -11, result: 1, function: 0 }, { s_size: 6, s: s_3_54, substring_i: -12, result: 1, function: 0 }, { s_size: 4, s: s_3_55, substring_i: -13, result: 1, function: 0 }, { s_size: 6, s: s_3_56, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_3_57, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_3_58, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_59, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_60, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_61, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_62, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_63, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_64, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_65, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_66, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_67, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_3_68, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_3_69, substring_i: -3, result: 1, function: 0 }, { s_size: 5, s: s_3_70, substring_i: -4, result: 1, function: 0 }, { s_size: 4, s: s_3_71, substring_i: -5, result: 1, function: 0 }, { s_size: 4, s: s_3_72, substring_i: -6, result: 1, function: 0 }, { s_size: 6, s: s_3_73, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_3_74, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_3_75, substring_i: -3, result: 1, function: 0 }, { s_size: 2, s: s_3_76, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_77, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_3_78, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_3_79, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_3_80, substring_i: -4, result: 1, function: 0 }, { s_size: 4, s: s_3_81, substring_i: -5, result: 1, function: 0 }, { s_size: 4, s: s_3_82, substring_i: -6, result: 1, function: 0 }, { s_size: 5, s: s_3_83, substring_i: -7, result: 1, function: 0 }, { s_size: 5, s: s_3_84, substring_i: -8, result: 1, function: 0 }, { s_size: 4, s: s_3_85, substring_i: -9, result: 1, function: 0 }, { s_size: 5, s: s_3_86, substring_i: -10, result: 1, function: 0 }, { s_size: 5, s: s_3_87, substring_i: -11, result: 1, function: 0 }, { s_size: 5, s: s_3_88, substring_i: -12, result: 1, function: 0 }, { s_size: 5, s: s_3_89, substring_i: -13, result: 1, function: 0 }, { s_size: 6, s: s_3_90, substring_i: -14, result: 1, function: 0 }, { s_size: 6, s: s_3_91, substring_i: -15, result: 1, function: 0 }, { s_size: 6, s: s_3_92, substring_i: -16, result: 1, function: 0 }, { s_size: 6, s: s_3_93, substring_i: -17, result: 1, function: 0 }, { s_size: 7, s: s_3_94, substring_i: -18, result: 1, function: 0 }, { s_size: 4, s: s_3_95, substring_i: -19, result: 1, function: 0 }, { s_size: 4, s: s_3_96, substring_i: -20, result: 1, function: 0 }, { s_size: 5, s: s_3_97, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_3_98, substring_i: -22, result: 1, function: 0 }, { s_size: 4, s: s_3_99, substring_i: -23, result: 1, function: 0 }, { s_size: 2, s: s_3_100, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_101, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_3_102, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_3_103, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_3_104, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_3_105, substring_i: -3, result: 1, function: 0 }, { s_size: 5, s: s_3_106, substring_i: -4, result: 1, function: 0 }, { s_size: 6, s: s_3_107, substring_i: -5, result: 1, function: 0 }, { s_size: 6, s: s_3_108, substring_i: -8, result: 1, function: 0 }, { s_size: 5, s: s_3_109, substring_i: -9, result: 1, function: 0 }, { s_size: 4, s: s_3_110, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_111, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_112, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_113, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_114, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_115, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_116, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_117, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_118, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_3_119, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_120, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_121, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_122, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_3_123, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_124, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_125, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_126, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_3_127, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_128, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_3_129, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_130, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_131, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_132, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_3_133, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_3_134, substring_i: -3, result: 1, function: 0 }, { s_size: 4, s: s_3_135, substring_i: -4, result: 1, function: 0 }, { s_size: 5, s: s_3_136, substring_i: -5, result: 1, function: 0 }, { s_size: 4, s: s_3_137, substring_i: -6, result: 1, function: 0 }, { s_size: 6, s: s_3_138, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_3_139, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_3_140, substring_i: -3, result: 1, function: 0 }, { s_size: 3, s: s_3_141, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_142, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_143, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_3_144, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_3_145, substring_i: -3, result: 1, function: 0 }, { s_size: 5, s: s_3_146, substring_i: -4, result: 1, function: 0 }, { s_size: 5, s: s_3_147, substring_i: -5, result: 1, function: 0 }, { s_size: 3, s: s_3_148, substring_i: -6, result: 1, function: 0 }, { s_size: 5, s: s_3_149, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_3_150, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_3_151, substring_i: -9, result: 1, function: 0 }, { s_size: 4, s: s_3_152, substring_i: -10, result: 1, function: 0 }, { s_size: 6, s: s_3_153, substring_i: -11, result: 1, function: 0 }, { s_size: 5, s: s_3_154, substring_i: -12, result: 1, function: 0 }, { s_size: 4, s: s_3_155, substring_i: -13, result: 1, function: 0 }, { s_size: 5, s: s_3_156, substring_i: -14, result: 1, function: 0 }, { s_size: 5, s: s_3_157, substring_i: -15, result: 1, function: 0 }, { s_size: 5, s: s_3_158, substring_i: -16, result: 1, function: 0 }, { s_size: 5, s: s_3_159, substring_i: -17, result: 1, function: 0 }, { s_size: 6, s: s_3_160, substring_i: -18, result: 1, function: 0 }, { s_size: 4, s: s_3_161, substring_i: -19, result: 1, function: 0 }, { s_size: 6, s: s_3_162, substring_i: -1, result: 1, function: 0 }, { s_size: 7, s: s_3_163, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_3_164, substring_i: -22, result: 1, function: 0 }, { s_size: 4, s: s_3_165, substring_i: -23, result: 1, function: 0 }, { s_size: 5, s: s_3_166, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_3_167, substring_i: -25, result: 1, function: 0 }, { s_size: 4, s: s_3_168, substring_i: -26, result: 1, function: 0 }, { s_size: 5, s: s_3_169, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_170, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_171, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_172, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_3_173, substring_i: -1, result: 1, function: 0 }, { s_size: 7, s: s_3_174, substring_i: -2, result: 1, function: 0 }, { s_size: 7, s: s_3_175, substring_i: -3, result: 1, function: 0 }, { s_size: 5, s: s_3_176, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_177, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_178, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_179, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_180, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_181, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_182, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_3_183, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_3_184, substring_i: -3, result: 1, function: 0 }, { s_size: 5, s: s_3_185, substring_i: -4, result: 1, function: 0 }, { s_size: 6, s: s_3_186, substring_i: -5, result: 1, function: 0 }, { s_size: 6, s: s_3_187, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_188, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_189, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_190, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_191, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_192, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_193, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_194, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_195, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_196, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_197, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_3_198, substring_i: -1, result: 1, function: 0 }, { s_size: 7, s: s_3_199, substring_i: -2, result: 1, function: 0 }, { s_size: 8, s: s_3_200, substring_i: -3, result: 1, function: 0 }, { s_size: 6, s: s_3_201, substring_i: -4, result: 1, function: 0 }, { s_size: 8, s: s_3_202, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_3_203, substring_i: -2, result: 1, function: 0 }, { s_size: 8, s: s_3_204, substring_i: -3, result: 1, function: 0 }, { s_size: 6, s: s_3_205, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_206, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_207, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_3_208, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_3_209, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_210, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_211, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_212, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_213, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_3_214, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_215, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_216, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_217, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_218, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_219, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_3_220, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_3_221, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_222, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_223, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_224, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_225, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_3_226, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_227, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_228, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_229, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_230, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_231, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_232, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_233, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_234, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_235, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_236, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_3_237, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_238, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_239, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_240, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_241, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_242, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_243, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_244, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_3_245, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_3_246, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_247, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_248, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_249, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_250, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_251, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_252, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_253, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_254, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_3_255, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_256, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_3_257, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_3_258, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_259, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_260, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_261, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_262, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_263, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_264, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_265, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_266, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_3_267, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_268, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_269, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_270, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_271, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_272, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_273, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_274, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_275, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_276, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_277, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_278, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_279, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_280, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_281, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_282, substring_i: 0, result: 1, function: 0 }]);
export const s_4_0: Ptr = byteArray([97 /* 'a' */], 1);
export const s_4_1: Ptr = byteArray([101 /* 'e' */], 1);
export const s_4_2: Ptr = byteArray([105 /* 'i' */], 1);
export const s_4_3: Ptr = byteArray([0xc3, 0xaf, 110 /* 'n' */], 3);
export const s_4_4: Ptr = byteArray([111 /* 'o' */], 1);
export const s_4_5: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */], 2);
export const s_4_6: Ptr = byteArray([115 /* 's' */], 1);
export const s_4_7: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */], 2);
export const s_4_8: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */], 2);
export const s_4_9: Ptr = byteArray([0xc3, 0xaf, 115 /* 's' */], 3);
export const s_4_10: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */], 2);
export const s_4_11: Ptr = byteArray([101 /* 'e' */, 117 /* 'u' */], 2);
export const s_4_12: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */], 2);
export const s_4_13: Ptr = byteArray([105 /* 'i' */, 113 /* 'q' */, 117 /* 'u' */], 3);
export const s_4_14: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 122 /* 'z' */], 3);
export const s_4_15: Ptr = byteArray([0xc3, 0xa0], 2);
export const s_4_16: Ptr = byteArray([0xc3, 0xa1], 2);
export const s_4_17: Ptr = byteArray([0xc3, 0xa9], 2);
export const s_4_18: Ptr = byteArray([0xc3, 0xac], 2);
export const s_4_19: Ptr = byteArray([0xc3, 0xad], 2);
export const s_4_20: Ptr = byteArray([0xc3, 0xaf], 2);
export const s_4_21: Ptr = byteArray([0xc3, 0xb3], 2);
export const a_4: among[] = structArray(among, 22, [{ s_size: 1, s: s_4_0, substring_i: 0, result: 1, function: 0 }, { s_size: 1, s: s_4_1, substring_i: 0, result: 1, function: 0 }, { s_size: 1, s: s_4_2, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_4_3, substring_i: 0, result: 1, function: 0 }, { s_size: 1, s: s_4_4, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_5, substring_i: 0, result: 1, function: 0 }, { s_size: 1, s: s_4_6, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_7, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_4_8, substring_i: -2, result: 1, function: 0 }, { s_size: 3, s: s_4_9, substring_i: -3, result: 1, function: 0 }, { s_size: 2, s: s_4_10, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_11, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_12, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_4_13, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_4_14, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_15, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_16, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_17, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_18, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_19, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_20, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_21, substring_i: 0, result: 1, function: 0 }]);
export const g_v: Ptr = byteArray([17, 65, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128, 129, 81, 6, 10], 20);

export function r_mark_regions(z: SN_env): number {
  let v_1: number = 0;
  (z as any as SN_local).i_p1 = z.l;
  (z as any as SN_local).i_p2 = z.l;
  {
    lab0: {
      v_1 = z.c;
      {
        const ret: number = out_grouping_U(z, g_v, 97, 252, 1);
        if (ret < 0) {
          break lab0;
        }
        z.c += ret;
      }
      {
        const ret: number = in_grouping_U(z, g_v, 97, 252, 1);
        if (ret < 0) {
          break lab0;
        }
        z.c += ret;
      }
      (z as any as SN_local).i_p1 = z.c;
      {
        const ret: number = out_grouping_U(z, g_v, 97, 252, 1);
        if (ret < 0) {
          break lab0;
        }
        z.c += ret;
      }
      {
        const ret: number = in_grouping_U(z, g_v, 97, 252, 1);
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

export function r_cleaning(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  while (true) {
    lab0: {
      v_1 = z.c;
      z.bra = z.c;
      if (z.c + 1 >= z.l || z.p.$u8(z.c + 1) >> 5 !== 5 || (344765187 >> (z.p.$u8(z.c + 1) & 0x1f) & 1) === 0) {
        among_var = 7;
      } else {
        among_var = find_among(z, firstOf(a_0), 13, null);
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
            const ret: number = slice_from_s(z, 1, s_5);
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

export function r_R1(z: SN_env): number {
  return +((z as any as SN_local).i_p1 <= z.c);
}

export function r_R2(z: SN_env): number {
  return +((z as any as SN_local).i_p2 <= z.c);
}

export function r_attached_pronoun(z: SN_env): number {
  z.ket = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (1634850 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_1), 39, null) === 0) {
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
  return 1;
}

export function r_standard_suffix(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  among_var = find_among_b(z, firstOf(a_2), 200, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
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
      break;
    case 3:
      {
        const ret: number = r_R2(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_from_s(z, 3, s_6);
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
        const ret: number = slice_from_s(z, 2, s_7);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 5:
      {
        const ret: number = r_R1(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_from_s(z, 1, s_8);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_verb_suffix(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  among_var = find_among_b(z, firstOf(a_3), 283, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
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
      break;
  }
  return 1;
}

export function r_residual_suffix(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  among_var = find_among_b(z, firstOf(a_4), 22, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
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
      break;
    case 2:
      {
        const ret: number = r_R1(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_from_s(z, 2, s_9);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function catalan_UTF_8_stem(z: SN_env): number {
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
      const ret: number = r_cleaning(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_5;
  }
  return 1;
}

export function catalan_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).i_p2 = 0;
    (z as any as SN_local).i_p1 = 0;
  }
  return z;
}

export function catalan_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
