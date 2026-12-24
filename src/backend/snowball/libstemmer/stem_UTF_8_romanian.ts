// Generated from romanian.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { eq_s_b, find_among, find_among_b, in_grouping_U, out_grouping_U, out_grouping_b_U, skip_utf8, slice_del, slice_from_s } from './utilities.ts';
import { SN_env } from '../../../include/snowball/libstemmer/api.ts';
import { among } from '../../../include/snowball/libstemmer/snowball_runtime.ts';
import { Layout, Ptr, bare, byteArray, elemAt, firstOf, sizeof, structArray } from '../../../runtime/c.ts';

export class SN_local extends bare(SN_env) {
  i_p2: number = 0;
  i_p1: number = 0;
  i_pV: number = 0;
  b_standard_suffix_removed: number = 0;
  constructor() { super(); this.p$v = null; this.p$p = null; this.c = 0; this.l = 0; this.lb = 0; this.bra = 0; this.ket = 0; this.af = 0; }
  $copy(s: any): void { super.$copy(s); this.i_p2 = s.i_p2; this.i_p1 = s.i_p1; this.i_pV = s.i_pV; this.b_standard_suffix_removed = s.b_standard_suffix_removed; }
  $clear(): void { super.$clear(); this.i_p2 = 0; this.i_p1 = 0; this.i_pV = 0; this.b_standard_suffix_removed = 0; }
  static at(p: SN_local, i: number): SN_local { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["i_p2", 32, "i32", 0], ["i_p1", 36, "i32", 0], ["i_pV", 40, "i32", 0], ["b_standard_suffix_removed", 44, "u8", 0]];
}

export const s_0: Ptr = byteArray([0xc8, 0x99], 2);
export const s_1: Ptr = byteArray([0xc8, 0x9b], 2);
export const s_2: Ptr = byteArray([85 /* 'U' */], 1);
export const s_3: Ptr = byteArray([73 /* 'I' */], 1);
export const s_4: Ptr = byteArray([105 /* 'i' */], 1);
export const s_5: Ptr = byteArray([117 /* 'u' */], 1);
export const s_6: Ptr = byteArray([97 /* 'a' */], 1);
export const s_7: Ptr = byteArray([101 /* 'e' */], 1);
export const s_8: Ptr = byteArray([105 /* 'i' */], 1);
export const s_9: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */], 2);
export const s_10: Ptr = byteArray([105 /* 'i' */], 1);
export const s_11: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */], 2);
export const s_12: Ptr = byteArray([97 /* 'a' */, 0xc8, 0x9b, 105 /* 'i' */], 4);
export const s_13: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */], 4);
export const s_14: Ptr = byteArray([105 /* 'i' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */], 4);
export const s_15: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */], 2);
export const s_16: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */], 2);
export const s_17: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */], 2);
export const s_18: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */], 2);
export const s_19: Ptr = byteArray([0xc8, 0x9b], 2);
export const s_20: Ptr = byteArray([116 /* 't' */], 1);
export const s_21: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */], 3);
export const s_0_0: Ptr = byteArray([0xc5, 0x9f], 2);
export const s_0_1: Ptr = byteArray([0xc5, 0xa3], 2);
export const a_0: among[] = structArray(among, 2, [{ s_size: 2, s: s_0_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_1, substring_i: 0, result: 2, function: 0 }]);
export const s_1_1: Ptr = byteArray([73 /* 'I' */], 1);
export const s_1_2: Ptr = byteArray([85 /* 'U' */], 1);
export const a_1: among[] = structArray(among, 3, [{ s_size: 0, s: null, substring_i: 0, result: 3, function: 0 }, { s_size: 1, s: s_1_1, substring_i: -1, result: 1, function: 0 }, { s_size: 1, s: s_1_2, substring_i: -2, result: 2, function: 0 }]);
export const s_2_0: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */], 2);
export const s_2_1: Ptr = byteArray([97 /* 'a' */, 0xc8, 0x9b, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_2_2: Ptr = byteArray([97 /* 'a' */, 117 /* 'u' */, 97 /* 'a' */], 3);
export const s_2_3: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */, 97 /* 'a' */], 3);
export const s_2_4: Ptr = byteArray([97 /* 'a' */, 0xc8, 0x9b, 105 /* 'i' */, 101 /* 'e' */], 5);
export const s_2_5: Ptr = byteArray([101 /* 'e' */, 108 /* 'l' */, 101 /* 'e' */], 3);
export const s_2_6: Ptr = byteArray([105 /* 'i' */, 108 /* 'l' */, 101 /* 'e' */], 3);
export const s_2_7: Ptr = byteArray([105 /* 'i' */, 105 /* 'i' */, 108 /* 'l' */, 101 /* 'e' */], 4);
export const s_2_8: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 105 /* 'i' */], 3);
export const s_2_9: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */, 105 /* 'i' */], 4);
export const s_2_10: Ptr = byteArray([105 /* 'i' */, 105 /* 'i' */], 2);
export const s_2_11: Ptr = byteArray([117 /* 'u' */, 108 /* 'l' */, 117 /* 'u' */, 105 /* 'i' */], 4);
export const s_2_12: Ptr = byteArray([117 /* 'u' */, 108 /* 'l' */], 2);
export const s_2_13: Ptr = byteArray([101 /* 'e' */, 108 /* 'l' */, 111 /* 'o' */, 114 /* 'r' */], 4);
export const s_2_14: Ptr = byteArray([105 /* 'i' */, 108 /* 'l' */, 111 /* 'o' */, 114 /* 'r' */], 4);
export const s_2_15: Ptr = byteArray([105 /* 'i' */, 105 /* 'i' */, 108 /* 'l' */, 111 /* 'o' */, 114 /* 'r' */], 5);
export const a_2: among[] = structArray(among, 16, [{ s_size: 2, s: s_2_0, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_2_1, substring_i: 0, result: 7, function: 0 }, { s_size: 3, s: s_2_2, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_2_3, substring_i: 0, result: 4, function: 0 }, { s_size: 5, s: s_2_4, substring_i: 0, result: 7, function: 0 }, { s_size: 3, s: s_2_5, substring_i: 0, result: 3, function: 0 }, { s_size: 3, s: s_2_6, substring_i: 0, result: 5, function: 0 }, { s_size: 4, s: s_2_7, substring_i: -1, result: 4, function: 0 }, { s_size: 3, s: s_2_8, substring_i: 0, result: 4, function: 0 }, { s_size: 4, s: s_2_9, substring_i: 0, result: 6, function: 0 }, { s_size: 2, s: s_2_10, substring_i: 0, result: 4, function: 0 }, { s_size: 4, s: s_2_11, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_12, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_13, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_2_14, substring_i: 0, result: 4, function: 0 }, { s_size: 5, s: s_2_15, substring_i: -1, result: 4, function: 0 }]);
export const s_3_0: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 97 /* 'a' */, 108 /* 'l' */, 97 /* 'a' */], 5);
export const s_3_1: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 105 /* 'i' */, 118 /* 'v' */, 97 /* 'a' */], 5);
export const s_3_2: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 118 /* 'v' */, 97 /* 'a' */], 5);
export const s_3_3: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 105 /* 'i' */, 118 /* 'v' */, 97 /* 'a' */], 5);
export const s_3_4: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 97 /* 'a' */, 108 /* 'l' */, 101 /* 'e' */], 5);
export const s_3_5: Ptr = byteArray([97 /* 'a' */, 0xc8, 0x9b, 105 /* 'i' */, 117 /* 'u' */, 110 /* 'n' */, 101 /* 'e' */], 7);
export const s_3_6: Ptr = byteArray([105 /* 'i' */, 0xc8, 0x9b, 105 /* 'i' */, 117 /* 'u' */, 110 /* 'n' */, 101 /* 'e' */], 7);
export const s_3_7: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 111 /* 'o' */, 97 /* 'a' */, 114 /* 'r' */, 101 /* 'e' */], 6);
export const s_3_8: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 111 /* 'o' */, 97 /* 'a' */, 114 /* 'r' */, 101 /* 'e' */], 6);
export const s_3_9: Ptr = byteArray([0xc4, 0x83, 116 /* 't' */, 111 /* 'o' */, 97 /* 'a' */, 114 /* 'r' */, 101 /* 'e' */], 7);
export const s_3_10: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 105 /* 'i' */, 116 /* 't' */, 97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 7);
export const s_3_11: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */, 105 /* 'i' */, 116 /* 't' */, 97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 9);
export const s_3_12: Ptr = byteArray([105 /* 'i' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */, 105 /* 'i' */, 116 /* 't' */, 97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 9);
export const s_3_13: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 105 /* 'i' */, 116 /* 't' */, 97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 7);
export const s_3_14: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 105 /* 'i' */, 118 /* 'v' */, 101 /* 'e' */], 5);
export const s_3_15: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 118 /* 'v' */, 101 /* 'e' */], 5);
export const s_3_16: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 105 /* 'i' */, 118 /* 'v' */, 101 /* 'e' */], 5);
export const s_3_17: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 97 /* 'a' */, 108 /* 'l' */, 105 /* 'i' */], 5);
export const s_3_18: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 111 /* 'o' */, 114 /* 'r' */, 105 /* 'i' */], 5);
export const s_3_19: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 97 /* 'a' */, 116 /* 't' */, 111 /* 'o' */, 114 /* 'r' */, 105 /* 'i' */], 7);
export const s_3_20: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 111 /* 'o' */, 114 /* 'r' */, 105 /* 'i' */], 5);
export const s_3_21: Ptr = byteArray([0xc4, 0x83, 116 /* 't' */, 111 /* 'o' */, 114 /* 'r' */, 105 /* 'i' */], 6);
export const s_3_22: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 105 /* 'i' */, 116 /* 't' */, 97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */], 7);
export const s_3_23: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */, 105 /* 'i' */, 116 /* 't' */, 97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */], 9);
export const s_3_24: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 105 /* 'i' */, 116 /* 't' */, 97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */], 7);
export const s_3_25: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 105 /* 'i' */, 118 /* 'v' */, 105 /* 'i' */], 5);
export const s_3_26: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 118 /* 'v' */, 105 /* 'i' */], 5);
export const s_3_27: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 105 /* 'i' */, 118 /* 'v' */, 105 /* 'i' */], 5);
export const s_3_28: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 105 /* 'i' */, 116 /* 't' */, 0xc4, 0x83, 105 /* 'i' */], 7);
export const s_3_29: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */, 105 /* 'i' */, 116 /* 't' */, 0xc4, 0x83, 105 /* 'i' */], 9);
export const s_3_30: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 105 /* 'i' */, 116 /* 't' */, 0xc4, 0x83, 105 /* 'i' */], 7);
export const s_3_31: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 105 /* 'i' */, 116 /* 't' */, 0xc4, 0x83, 0xc8, 0x9b, 105 /* 'i' */], 9);
export const s_3_32: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */, 105 /* 'i' */, 116 /* 't' */, 0xc4, 0x83, 0xc8, 0x9b, 105 /* 'i' */], 11);
export const s_3_33: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 105 /* 'i' */, 116 /* 't' */, 0xc4, 0x83, 0xc8, 0x9b, 105 /* 'i' */], 9);
export const s_3_34: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 97 /* 'a' */, 108 /* 'l' */], 4);
export const s_3_35: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 111 /* 'o' */, 114 /* 'r' */], 4);
export const s_3_36: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 97 /* 'a' */, 116 /* 't' */, 111 /* 'o' */, 114 /* 'r' */], 6);
export const s_3_37: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 111 /* 'o' */, 114 /* 'r' */], 4);
export const s_3_38: Ptr = byteArray([0xc4, 0x83, 116 /* 't' */, 111 /* 'o' */, 114 /* 'r' */], 5);
export const s_3_39: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 105 /* 'i' */, 118 /* 'v' */], 4);
export const s_3_40: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 118 /* 'v' */], 4);
export const s_3_41: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 105 /* 'i' */, 118 /* 'v' */], 4);
export const s_3_42: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 97 /* 'a' */, 108 /* 'l' */, 0xc4, 0x83], 6);
export const s_3_43: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 105 /* 'i' */, 118 /* 'v' */, 0xc4, 0x83], 6);
export const s_3_44: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 118 /* 'v' */, 0xc4, 0x83], 6);
export const s_3_45: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 105 /* 'i' */, 118 /* 'v' */, 0xc4, 0x83], 6);
export const a_3: among[] = structArray(among, 46, [{ s_size: 5, s: s_3_0, substring_i: 0, result: 4, function: 0 }, { s_size: 5, s: s_3_1, substring_i: 0, result: 4, function: 0 }, { s_size: 5, s: s_3_2, substring_i: 0, result: 5, function: 0 }, { s_size: 5, s: s_3_3, substring_i: 0, result: 6, function: 0 }, { s_size: 5, s: s_3_4, substring_i: 0, result: 4, function: 0 }, { s_size: 7, s: s_3_5, substring_i: 0, result: 5, function: 0 }, { s_size: 7, s: s_3_6, substring_i: 0, result: 6, function: 0 }, { s_size: 6, s: s_3_7, substring_i: 0, result: 5, function: 0 }, { s_size: 6, s: s_3_8, substring_i: 0, result: 6, function: 0 }, { s_size: 7, s: s_3_9, substring_i: 0, result: 5, function: 0 }, { s_size: 7, s: s_3_10, substring_i: 0, result: 4, function: 0 }, { s_size: 9, s: s_3_11, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_3_12, substring_i: 0, result: 2, function: 0 }, { s_size: 7, s: s_3_13, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_3_14, substring_i: 0, result: 4, function: 0 }, { s_size: 5, s: s_3_15, substring_i: 0, result: 5, function: 0 }, { s_size: 5, s: s_3_16, substring_i: 0, result: 6, function: 0 }, { s_size: 5, s: s_3_17, substring_i: 0, result: 4, function: 0 }, { s_size: 5, s: s_3_18, substring_i: 0, result: 5, function: 0 }, { s_size: 7, s: s_3_19, substring_i: -1, result: 4, function: 0 }, { s_size: 5, s: s_3_20, substring_i: 0, result: 6, function: 0 }, { s_size: 6, s: s_3_21, substring_i: 0, result: 5, function: 0 }, { s_size: 7, s: s_3_22, substring_i: 0, result: 4, function: 0 }, { s_size: 9, s: s_3_23, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_3_24, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_3_25, substring_i: 0, result: 4, function: 0 }, { s_size: 5, s: s_3_26, substring_i: 0, result: 5, function: 0 }, { s_size: 5, s: s_3_27, substring_i: 0, result: 6, function: 0 }, { s_size: 7, s: s_3_28, substring_i: 0, result: 4, function: 0 }, { s_size: 9, s: s_3_29, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_3_30, substring_i: 0, result: 3, function: 0 }, { s_size: 9, s: s_3_31, substring_i: 0, result: 4, function: 0 }, { s_size: 11, s: s_3_32, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_3_33, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_3_34, substring_i: 0, result: 4, function: 0 }, { s_size: 4, s: s_3_35, substring_i: 0, result: 5, function: 0 }, { s_size: 6, s: s_3_36, substring_i: -1, result: 4, function: 0 }, { s_size: 4, s: s_3_37, substring_i: 0, result: 6, function: 0 }, { s_size: 5, s: s_3_38, substring_i: 0, result: 5, function: 0 }, { s_size: 4, s: s_3_39, substring_i: 0, result: 4, function: 0 }, { s_size: 4, s: s_3_40, substring_i: 0, result: 5, function: 0 }, { s_size: 4, s: s_3_41, substring_i: 0, result: 6, function: 0 }, { s_size: 6, s: s_3_42, substring_i: 0, result: 4, function: 0 }, { s_size: 6, s: s_3_43, substring_i: 0, result: 4, function: 0 }, { s_size: 6, s: s_3_44, substring_i: 0, result: 5, function: 0 }, { s_size: 6, s: s_3_45, substring_i: 0, result: 6, function: 0 }]);
export const s_4_0: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 97 /* 'a' */], 3);
export const s_4_1: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */, 97 /* 'a' */], 5);
export const s_4_2: Ptr = byteArray([105 /* 'i' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */, 97 /* 'a' */], 5);
export const s_4_3: Ptr = byteArray([111 /* 'o' */, 97 /* 'a' */, 115 /* 's' */, 97 /* 'a' */], 4);
export const s_4_4: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 97 /* 'a' */], 3);
export const s_4_5: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 97 /* 'a' */], 3);
export const s_4_6: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */, 97 /* 'a' */], 4);
export const s_4_7: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 97 /* 'a' */], 4);
export const s_4_8: Ptr = byteArray([117 /* 'u' */, 116 /* 't' */, 97 /* 'a' */], 3);
export const s_4_9: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 97 /* 'a' */], 3);
export const s_4_10: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */], 2);
export const s_4_11: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 101 /* 'e' */], 3);
export const s_4_12: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */, 101 /* 'e' */], 5);
export const s_4_13: Ptr = byteArray([105 /* 'i' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */, 101 /* 'e' */], 5);
export const s_4_14: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 109 /* 'm' */, 101 /* 'e' */], 4);
export const s_4_15: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */, 110 /* 'n' */, 101 /* 'e' */], 4);
export const s_4_16: Ptr = byteArray([111 /* 'o' */, 97 /* 'a' */, 115 /* 's' */, 101 /* 'e' */], 4);
export const s_4_17: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 3);
export const s_4_18: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_4_19: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 3);
export const s_4_20: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_4_21: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_4_22: Ptr = byteArray([117 /* 'u' */, 116 /* 't' */, 101 /* 'e' */], 3);
export const s_4_23: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 101 /* 'e' */], 3);
export const s_4_24: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 105 /* 'i' */], 3);
export const s_4_25: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */, 105 /* 'i' */], 5);
export const s_4_26: Ptr = byteArray([105 /* 'i' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */, 105 /* 'i' */], 5);
export const s_4_27: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */, 110 /* 'n' */, 105 /* 'i' */], 4);
export const s_4_28: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 111 /* 'o' */, 114 /* 'r' */, 105 /* 'i' */], 5);
export const s_4_29: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */, 105 /* 'i' */], 3);
export const s_4_30: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */], 3);
export const s_4_31: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */], 5);
export const s_4_32: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 105 /* 'i' */], 3);
export const s_4_33: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */, 105 /* 'i' */], 4);
export const s_4_34: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 105 /* 'i' */], 4);
export const s_4_35: Ptr = byteArray([117 /* 'u' */, 116 /* 't' */, 105 /* 'i' */], 3);
export const s_4_36: Ptr = byteArray([105 /* 'i' */, 0xc8, 0x99, 116 /* 't' */, 105 /* 'i' */], 5);
export const s_4_37: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 105 /* 'i' */], 3);
export const s_4_38: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 0xc4, 0x83, 105 /* 'i' */], 5);
export const s_4_39: Ptr = byteArray([111 /* 'o' */, 0xc8, 0x99, 105 /* 'i' */], 4);
export const s_4_40: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 0xc4, 0x83, 0xc8, 0x9b, 105 /* 'i' */], 7);
export const s_4_41: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */], 4);
export const s_4_42: Ptr = byteArray([105 /* 'i' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */], 4);
export const s_4_43: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 109 /* 'm' */], 3);
export const s_4_44: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 111 /* 'o' */, 114 /* 'r' */], 4);
export const s_4_45: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */], 2);
export const s_4_46: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */], 2);
export const s_4_47: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */], 2);
export const s_4_48: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */], 3);
export const s_4_49: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */], 3);
export const s_4_50: Ptr = byteArray([117 /* 'u' */, 116 /* 't' */], 2);
export const s_4_51: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */], 2);
export const s_4_52: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 0xc4, 0x83], 4);
export const s_4_53: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */, 0xc4, 0x83], 6);
export const s_4_54: Ptr = byteArray([105 /* 'i' */, 98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */, 0xc4, 0x83], 6);
export const s_4_55: Ptr = byteArray([111 /* 'o' */, 97 /* 'a' */, 115 /* 's' */, 0xc4, 0x83], 5);
export const s_4_56: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 0xc4, 0x83], 4);
export const s_4_57: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 0xc4, 0x83], 4);
export const s_4_58: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */, 0xc4, 0x83], 5);
export const s_4_59: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 116 /* 't' */, 0xc4, 0x83], 5);
export const s_4_60: Ptr = byteArray([117 /* 'u' */, 116 /* 't' */, 0xc4, 0x83], 4);
export const s_4_61: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 0xc4, 0x83], 4);
export const a_4: among[] = structArray(among, 62, [{ s_size: 3, s: s_4_0, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_4_1, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_4_2, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_3, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_4_4, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_4_5, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_6, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_7, substring_i: 0, result: 3, function: 0 }, { s_size: 3, s: s_4_8, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_4_9, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_10, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_4_11, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_4_12, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_4_13, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_14, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_4_15, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_4_16, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_4_17, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_4_18, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_4_19, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_20, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_21, substring_i: 0, result: 3, function: 0 }, { s_size: 3, s: s_4_22, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_4_23, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_4_24, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_4_25, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_4_26, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_27, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_4_28, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_4_29, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_4_30, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_4_31, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_4_32, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_33, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_34, substring_i: 0, result: 3, function: 0 }, { s_size: 3, s: s_4_35, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_4_36, substring_i: 0, result: 3, function: 0 }, { s_size: 3, s: s_4_37, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_4_38, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_39, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_4_40, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_41, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_42, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_4_43, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_4_44, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_45, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_46, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_47, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_4_48, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_4_49, substring_i: 0, result: 3, function: 0 }, { s_size: 2, s: s_4_50, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_51, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_52, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_4_53, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_4_54, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_4_55, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_56, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_57, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_4_58, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_4_59, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_4_60, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_61, substring_i: 0, result: 1, function: 0 }]);
export const s_5_0: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */], 2);
export const s_5_1: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */], 2);
export const s_5_2: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 99 /* 'c' */], 3);
export const s_5_3: Ptr = byteArray([0xc4, 0x83, 115 /* 's' */, 99 /* 'c' */], 4);
export const s_5_4: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 100 /* 'd' */], 3);
export const s_5_5: Ptr = byteArray([0xc3, 0xa2, 110 /* 'n' */, 100 /* 'd' */], 4);
export const s_5_6: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 101 /* 'e' */], 3);
export const s_5_7: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */], 3);
export const s_5_8: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 101 /* 'e' */], 3);
export const s_5_9: Ptr = byteArray([0xc3, 0xa2, 114 /* 'r' */, 101 /* 'e' */], 4);
export const s_5_10: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */], 2);
export const s_5_11: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 101 /* 'e' */], 3);
export const s_5_12: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 115 /* 's' */, 101 /* 'e' */], 4);
export const s_5_13: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 101 /* 'e' */], 3);
export const s_5_14: Ptr = byteArray([117 /* 'u' */, 115 /* 's' */, 101 /* 'e' */], 3);
export const s_5_15: Ptr = byteArray([0xc3, 0xa2, 115 /* 's' */, 101 /* 'e' */], 4);
export const s_5_16: Ptr = byteArray([101 /* 'e' */, 0xc8, 0x99, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_5_17: Ptr = byteArray([0xc4, 0x83, 0xc8, 0x99, 116 /* 't' */, 101 /* 'e' */], 6);
export const s_5_18: Ptr = byteArray([101 /* 'e' */, 122 /* 'z' */, 101 /* 'e' */], 3);
export const s_5_19: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */], 2);
export const s_5_20: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */, 105 /* 'i' */], 3);
export const s_5_21: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 105 /* 'i' */], 3);
export const s_5_22: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 105 /* 'i' */], 3);
export const s_5_23: Ptr = byteArray([101 /* 'e' */, 0xc8, 0x99, 116 /* 't' */, 105 /* 'i' */], 5);
export const s_5_24: Ptr = byteArray([0xc4, 0x83, 0xc8, 0x99, 116 /* 't' */, 105 /* 'i' */], 6);
export const s_5_25: Ptr = byteArray([117 /* 'u' */, 105 /* 'i' */], 2);
export const s_5_26: Ptr = byteArray([101 /* 'e' */, 122 /* 'z' */, 105 /* 'i' */], 3);
export const s_5_27: Ptr = byteArray([97 /* 'a' */, 0xc8, 0x99, 105 /* 'i' */], 4);
export const s_5_28: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 0xc8, 0x99, 105 /* 'i' */], 5);
export const s_5_29: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 101 /* 'e' */, 0xc8, 0x99, 105 /* 'i' */], 6);
export const s_5_30: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 115 /* 's' */, 101 /* 'e' */, 0xc8, 0x99, 105 /* 'i' */], 7);
export const s_5_31: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 101 /* 'e' */, 0xc8, 0x99, 105 /* 'i' */], 6);
export const s_5_32: Ptr = byteArray([117 /* 'u' */, 115 /* 's' */, 101 /* 'e' */, 0xc8, 0x99, 105 /* 'i' */], 6);
export const s_5_33: Ptr = byteArray([0xc3, 0xa2, 115 /* 's' */, 101 /* 'e' */, 0xc8, 0x99, 105 /* 'i' */], 7);
export const s_5_34: Ptr = byteArray([105 /* 'i' */, 0xc8, 0x99, 105 /* 'i' */], 4);
export const s_5_35: Ptr = byteArray([117 /* 'u' */, 0xc8, 0x99, 105 /* 'i' */], 4);
export const s_5_36: Ptr = byteArray([0xc3, 0xa2, 0xc8, 0x99, 105 /* 'i' */], 5);
export const s_5_37: Ptr = byteArray([97 /* 'a' */, 0xc8, 0x9b, 105 /* 'i' */], 4);
export const s_5_38: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */, 0xc8, 0x9b, 105 /* 'i' */], 5);
export const s_5_39: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 0xc8, 0x9b, 105 /* 'i' */], 5);
export const s_5_40: Ptr = byteArray([101 /* 'e' */, 0xc8, 0x9b, 105 /* 'i' */], 4);
export const s_5_41: Ptr = byteArray([105 /* 'i' */, 0xc8, 0x9b, 105 /* 'i' */], 4);
export const s_5_42: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc4, 0x83, 0xc8, 0x9b, 105 /* 'i' */], 7);
export const s_5_43: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 114 /* 'r' */, 0xc4, 0x83, 0xc8, 0x9b, 105 /* 'i' */], 8);
export const s_5_44: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 101 /* 'e' */, 114 /* 'r' */, 0xc4, 0x83, 0xc8, 0x9b, 105 /* 'i' */], 9);
export const s_5_45: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 115 /* 's' */, 101 /* 'e' */, 114 /* 'r' */, 0xc4, 0x83, 0xc8, 0x9b, 105 /* 'i' */], 10);
export const s_5_46: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 101 /* 'e' */, 114 /* 'r' */, 0xc4, 0x83, 0xc8, 0x9b, 105 /* 'i' */], 9);
export const s_5_47: Ptr = byteArray([117 /* 'u' */, 115 /* 's' */, 101 /* 'e' */, 114 /* 'r' */, 0xc4, 0x83, 0xc8, 0x9b, 105 /* 'i' */], 9);
export const s_5_48: Ptr = byteArray([0xc3, 0xa2, 115 /* 's' */, 101 /* 'e' */, 114 /* 'r' */, 0xc4, 0x83, 0xc8, 0x9b, 105 /* 'i' */], 10);
export const s_5_49: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc4, 0x83, 0xc8, 0x9b, 105 /* 'i' */], 7);
export const s_5_50: Ptr = byteArray([117 /* 'u' */, 114 /* 'r' */, 0xc4, 0x83, 0xc8, 0x9b, 105 /* 'i' */], 7);
export const s_5_51: Ptr = byteArray([0xc3, 0xa2, 114 /* 'r' */, 0xc4, 0x83, 0xc8, 0x9b, 105 /* 'i' */], 8);
export const s_5_52: Ptr = byteArray([0xc3, 0xa2, 0xc8, 0x9b, 105 /* 'i' */], 5);
export const s_5_53: Ptr = byteArray([0xc3, 0xa2, 105 /* 'i' */], 3);
export const s_5_54: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */], 2);
export const s_5_55: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */, 109 /* 'm' */], 3);
export const s_5_56: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 109 /* 'm' */], 3);
export const s_5_57: Ptr = byteArray([101 /* 'e' */, 109 /* 'm' */], 2);
export const s_5_58: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 101 /* 'e' */, 109 /* 'm' */], 4);
export const s_5_59: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 115 /* 's' */, 101 /* 'e' */, 109 /* 'm' */], 5);
export const s_5_60: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 101 /* 'e' */, 109 /* 'm' */], 4);
export const s_5_61: Ptr = byteArray([117 /* 'u' */, 115 /* 's' */, 101 /* 'e' */, 109 /* 'm' */], 4);
export const s_5_62: Ptr = byteArray([0xc3, 0xa2, 115 /* 's' */, 101 /* 'e' */, 109 /* 'm' */], 5);
export const s_5_63: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */], 2);
export const s_5_64: Ptr = byteArray([0xc4, 0x83, 109 /* 'm' */], 3);
export const s_5_65: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc4, 0x83, 109 /* 'm' */], 5);
export const s_5_66: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 114 /* 'r' */, 0xc4, 0x83, 109 /* 'm' */], 6);
export const s_5_67: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 101 /* 'e' */, 114 /* 'r' */, 0xc4, 0x83, 109 /* 'm' */], 7);
export const s_5_68: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 115 /* 's' */, 101 /* 'e' */, 114 /* 'r' */, 0xc4, 0x83, 109 /* 'm' */], 8);
export const s_5_69: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 101 /* 'e' */, 114 /* 'r' */, 0xc4, 0x83, 109 /* 'm' */], 7);
export const s_5_70: Ptr = byteArray([117 /* 'u' */, 115 /* 's' */, 101 /* 'e' */, 114 /* 'r' */, 0xc4, 0x83, 109 /* 'm' */], 7);
export const s_5_71: Ptr = byteArray([0xc3, 0xa2, 115 /* 's' */, 101 /* 'e' */, 114 /* 'r' */, 0xc4, 0x83, 109 /* 'm' */], 8);
export const s_5_72: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc4, 0x83, 109 /* 'm' */], 5);
export const s_5_73: Ptr = byteArray([117 /* 'u' */, 114 /* 'r' */, 0xc4, 0x83, 109 /* 'm' */], 5);
export const s_5_74: Ptr = byteArray([0xc3, 0xa2, 114 /* 'r' */, 0xc4, 0x83, 109 /* 'm' */], 6);
export const s_5_75: Ptr = byteArray([0xc3, 0xa2, 109 /* 'm' */], 3);
export const s_5_76: Ptr = byteArray([97 /* 'a' */, 117 /* 'u' */], 2);
export const s_5_77: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */, 117 /* 'u' */], 3);
export const s_5_78: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 117 /* 'u' */], 3);
export const s_5_79: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 100 /* 'd' */, 117 /* 'u' */], 4);
export const s_5_80: Ptr = byteArray([0xc3, 0xa2, 110 /* 'n' */, 100 /* 'd' */, 117 /* 'u' */], 5);
export const s_5_81: Ptr = byteArray([101 /* 'e' */, 122 /* 'z' */], 2);
export const s_5_82: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */, 115 /* 's' */, 99 /* 'c' */, 0xc4, 0x83], 6);
export const s_5_83: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 0xc4, 0x83], 4);
export const s_5_84: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 114 /* 'r' */, 0xc4, 0x83], 5);
export const s_5_85: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 101 /* 'e' */, 114 /* 'r' */, 0xc4, 0x83], 6);
export const s_5_86: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 115 /* 's' */, 101 /* 'e' */, 114 /* 'r' */, 0xc4, 0x83], 7);
export const s_5_87: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 101 /* 'e' */, 114 /* 'r' */, 0xc4, 0x83], 6);
export const s_5_88: Ptr = byteArray([117 /* 'u' */, 115 /* 's' */, 101 /* 'e' */, 114 /* 'r' */, 0xc4, 0x83], 6);
export const s_5_89: Ptr = byteArray([0xc3, 0xa2, 115 /* 's' */, 101 /* 'e' */, 114 /* 'r' */, 0xc4, 0x83], 7);
export const s_5_90: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc4, 0x83], 4);
export const s_5_91: Ptr = byteArray([117 /* 'u' */, 114 /* 'r' */, 0xc4, 0x83], 4);
export const s_5_92: Ptr = byteArray([0xc3, 0xa2, 114 /* 'r' */, 0xc4, 0x83], 5);
export const s_5_93: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */, 122 /* 'z' */, 0xc4, 0x83], 5);
export const a_5: among[] = structArray(among, 94, [{ s_size: 2, s: s_5_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_5_1, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_2, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_3, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_4, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_5, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_6, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_7, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_8, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_9, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_5_10, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_5_11, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_5_12, substring_i: -2, result: 2, function: 0 }, { s_size: 3, s: s_5_13, substring_i: -3, result: 1, function: 0 }, { s_size: 3, s: s_5_14, substring_i: -4, result: 1, function: 0 }, { s_size: 4, s: s_5_15, substring_i: -5, result: 1, function: 0 }, { s_size: 5, s: s_5_16, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_5_17, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_18, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_5_19, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_20, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_5_21, substring_i: -2, result: 1, function: 0 }, { s_size: 3, s: s_5_22, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_5_23, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_5_24, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_5_25, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_26, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_27, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_5_28, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_5_29, substring_i: -1, result: 1, function: 0 }, { s_size: 7, s: s_5_30, substring_i: -2, result: 2, function: 0 }, { s_size: 6, s: s_5_31, substring_i: -3, result: 1, function: 0 }, { s_size: 6, s: s_5_32, substring_i: -4, result: 1, function: 0 }, { s_size: 7, s: s_5_33, substring_i: -5, result: 1, function: 0 }, { s_size: 4, s: s_5_34, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_35, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_5_36, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_37, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_5_38, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_5_39, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_5_40, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_5_41, substring_i: 0, result: 2, function: 0 }, { s_size: 7, s: s_5_42, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_5_43, substring_i: 0, result: 2, function: 0 }, { s_size: 9, s: s_5_44, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_5_45, substring_i: -2, result: 2, function: 0 }, { s_size: 9, s: s_5_46, substring_i: -3, result: 1, function: 0 }, { s_size: 9, s: s_5_47, substring_i: -4, result: 1, function: 0 }, { s_size: 10, s: s_5_48, substring_i: -5, result: 1, function: 0 }, { s_size: 7, s: s_5_49, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_5_50, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_5_51, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_5_52, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_5_53, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_5_54, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_55, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_5_56, substring_i: -2, result: 1, function: 0 }, { s_size: 2, s: s_5_57, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_5_58, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_5_59, substring_i: -2, result: 2, function: 0 }, { s_size: 4, s: s_5_60, substring_i: -3, result: 1, function: 0 }, { s_size: 4, s: s_5_61, substring_i: -4, result: 1, function: 0 }, { s_size: 5, s: s_5_62, substring_i: -5, result: 1, function: 0 }, { s_size: 2, s: s_5_63, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_5_64, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_5_65, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_5_66, substring_i: -2, result: 2, function: 0 }, { s_size: 7, s: s_5_67, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_5_68, substring_i: -2, result: 2, function: 0 }, { s_size: 7, s: s_5_69, substring_i: -3, result: 1, function: 0 }, { s_size: 7, s: s_5_70, substring_i: -4, result: 1, function: 0 }, { s_size: 8, s: s_5_71, substring_i: -5, result: 1, function: 0 }, { s_size: 5, s: s_5_72, substring_i: -8, result: 1, function: 0 }, { s_size: 5, s: s_5_73, substring_i: -9, result: 1, function: 0 }, { s_size: 6, s: s_5_74, substring_i: -10, result: 1, function: 0 }, { s_size: 3, s: s_5_75, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_5_76, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_77, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_5_78, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_5_79, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_5_80, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_5_81, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_5_82, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_83, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_5_84, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_5_85, substring_i: -1, result: 1, function: 0 }, { s_size: 7, s: s_5_86, substring_i: -2, result: 2, function: 0 }, { s_size: 6, s: s_5_87, substring_i: -3, result: 1, function: 0 }, { s_size: 6, s: s_5_88, substring_i: -4, result: 1, function: 0 }, { s_size: 7, s: s_5_89, substring_i: -5, result: 1, function: 0 }, { s_size: 4, s: s_5_90, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_91, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_5_92, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_5_93, substring_i: 0, result: 1, function: 0 }]);
export const s_6_0: Ptr = byteArray([97 /* 'a' */], 1);
export const s_6_1: Ptr = byteArray([101 /* 'e' */], 1);
export const s_6_2: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */], 2);
export const s_6_3: Ptr = byteArray([105 /* 'i' */], 1);
export const s_6_4: Ptr = byteArray([0xc4, 0x83], 2);
export const a_6: among[] = structArray(among, 5, [{ s_size: 1, s: s_6_0, substring_i: 0, result: 1, function: 0 }, { s_size: 1, s: s_6_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_6_2, substring_i: -1, result: 1, function: 0 }, { s_size: 1, s: s_6_3, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_6_4, substring_i: 0, result: 1, function: 0 }]);
export const g_v: Ptr = byteArray([17, 65, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 32, 0, 0, 4], 21);

export function r_norm(z: SN_env): number {
  let v_2: number = 0;
  let v_3: number = 0;
  let among_var: number = 0;
  {
    const v_1: number = z.c;
    while (true) {
      lab1: {
        v_2 = z.c;
        while (true) {
          lab2: {
            v_3 = z.c;
            z.bra = z.c;
            if (z.c + 1 >= z.l || z.p.$u8(z.c + 1) !== 159 && z.p.$u8(z.c + 1) !== 163) {
              break lab2;
            }
            among_var = find_among(z, firstOf(a_0), 2, null);
            if (among_var === 0) {
              break lab2;
            }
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
            }
            z.c = v_3;
            break;
          }
          z.c = v_3;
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
      z.c = v_2;
      break;
    }
    z.c = v_1;
  }
  return 1;
}

export function r_prelude(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let v_3: number = 0;
  while (true) {
    lab0: {
      v_1 = z.c;
      while (true) {
        lab1: {
          v_2 = z.c;
          if (in_grouping_U(z, g_v, 97, 259, 0)) {
            break lab1;
          }
          z.bra = z.c;
          do {
            lab2: {
              v_3 = z.c;
              if (z.c === z.l || z.p.$u8(z.c) !== 117 /* 'u' */) {
                break lab2;
              }
              z.c++;
              z.ket = z.c;
              if (in_grouping_U(z, g_v, 97, 259, 0)) {
                break lab2;
              }
              {
                const ret: number = slice_from_s(z, 1, s_2);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            }
            z.c = v_3;
            if (z.c === z.l || z.p.$u8(z.c) !== 105 /* 'i' */) {
              break lab1;
            }
            z.c++;
            z.ket = z.c;
            if (in_grouping_U(z, g_v, 97, 259, 0)) {
              break lab1;
            }
            {
              const ret: number = slice_from_s(z, 1, s_3);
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
          if (in_grouping_U(z, g_v, 97, 259, 0)) {
            break lab1;
          }
          do {
            lab2: {
              v_3 = z.c;
              if (out_grouping_U(z, g_v, 97, 259, 0)) {
                break lab2;
              }
              {
                const ret: number = out_grouping_U(z, g_v, 97, 259, 1);
                if (ret < 0) {
                  break lab2;
                }
                z.c += ret;
              }
              break;
            }
            z.c = v_3;
            if (in_grouping_U(z, g_v, 97, 259, 0)) {
              break lab1;
            }
            {
              const ret: number = in_grouping_U(z, g_v, 97, 259, 1);
              if (ret < 0) {
                break lab1;
              }
              z.c += ret;
            }
          } while (false);
          break;
        }
        z.c = v_2;
        if (out_grouping_U(z, g_v, 97, 259, 0)) {
          break lab0;
        }
        do {
          lab3: {
            v_4 = z.c;
            if (out_grouping_U(z, g_v, 97, 259, 0)) {
              break lab3;
            }
            {
              const ret: number = out_grouping_U(z, g_v, 97, 259, 1);
              if (ret < 0) {
                break lab3;
              }
              z.c += ret;
            }
            break;
          }
          z.c = v_4;
          if (in_grouping_U(z, g_v, 97, 259, 0)) {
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
        const ret: number = out_grouping_U(z, g_v, 97, 259, 1);
        if (ret < 0) {
          break lab4;
        }
        z.c += ret;
      }
      {
        const ret: number = in_grouping_U(z, g_v, 97, 259, 1);
        if (ret < 0) {
          break lab4;
        }
        z.c += ret;
      }
      (z as any as SN_local).i_p1 = z.c;
      {
        const ret: number = out_grouping_U(z, g_v, 97, 259, 1);
        if (ret < 0) {
          break lab4;
        }
        z.c += ret;
      }
      {
        const ret: number = in_grouping_U(z, g_v, 97, 259, 1);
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
      if (z.c >= z.l || z.p.$u8(z.c + 0) !== 73 && z.p.$u8(z.c + 0) !== 85) {
        among_var = 3;
      } else {
        among_var = find_among(z, firstOf(a_1), 3, null);
      }
      z.ket = z.c;
      switch (among_var) {
        case 1:
          {
            const ret: number = slice_from_s(z, 1, s_4);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 2:
          {
            const ret: number = slice_from_s(z, 1, s_5);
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

export function r_step_0(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (266786 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_2), 16, null);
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
        const ret: number = slice_from_s(z, 1, s_6);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      {
        const ret: number = slice_from_s(z, 1, s_7);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
      {
        const ret: number = slice_from_s(z, 1, s_8);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 5:
      {
        lab0: {
          v_1 = z.l - z.c;
          if (eq_s_b(z, 2, s_9) === 0) {
            break lab0;
          }
          return 0;
        }
        z.c = z.l - v_1;
      }
      {
        const ret: number = slice_from_s(z, 1, s_10);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 6:
      {
        const ret: number = slice_from_s(z, 2, s_11);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 7:
      {
        const ret: number = slice_from_s(z, 4, s_12);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_combo_suffix(z: SN_env): number {
  let among_var: number = 0;
  {
    const v_1: number = z.l - z.c;
    z.ket = z.c;
    among_var = find_among_b(z, firstOf(a_3), 46, null);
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
          const ret: number = slice_from_s(z, 4, s_13);
          if (ret < 0) {
            return ret;
          }
        }
        break;
      case 2:
        {
          const ret: number = slice_from_s(z, 4, s_14);
          if (ret < 0) {
            return ret;
          }
        }
        break;
      case 3:
        {
          const ret: number = slice_from_s(z, 2, s_15);
          if (ret < 0) {
            return ret;
          }
        }
        break;
      case 4:
        {
          const ret: number = slice_from_s(z, 2, s_16);
          if (ret < 0) {
            return ret;
          }
        }
        break;
      case 5:
        {
          const ret: number = slice_from_s(z, 2, s_17);
          if (ret < 0) {
            return ret;
          }
        }
        break;
      case 6:
        {
          const ret: number = slice_from_s(z, 2, s_18);
          if (ret < 0) {
            return ret;
          }
        }
        break;
    }
    (z as any as SN_local).b_standard_suffix_removed = 1;
    z.c = z.l - v_1;
  }
  return 1;
}

export function r_standard_suffix(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  (z as any as SN_local).b_standard_suffix_removed = 0;
  while (true) {
    lab0: {
      v_1 = z.l - z.c;
      {
        const ret: number = r_combo_suffix(z);
        if (ret === 0) {
          break lab0;
        }
        if (ret < 0) {
          return ret;
        }
      }
      continue;
    }
    z.c = z.l - v_1;
    break;
  }
  z.ket = z.c;
  among_var = find_among_b(z, firstOf(a_4), 62, null);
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
      if (eq_s_b(z, 2, s_19) === 0) {
        return 0;
      }
      z.bra = z.c;
      {
        const ret: number = slice_from_s(z, 1, s_20);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      {
        const ret: number = slice_from_s(z, 3, s_21);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  (z as any as SN_local).b_standard_suffix_removed = 1;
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
    among_var = find_among_b(z, firstOf(a_5), 94, null);
    if (among_var === 0) {
      z.lb = v_1;
      return 0;
    }
    z.bra = z.c;
    switch (among_var) {
      case 1:
        do {
          lab0: {
            v_2 = z.l - z.c;
            if (out_grouping_b_U(z, g_v, 97, 259, 0)) {
              break lab0;
            }
            break;
          }
          z.c = z.l - v_2;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 117 /* 'u' */) {
            z.lb = v_1;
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
          const ret: number = slice_del(z);
          if (ret < 0) {
            return ret;
          }
        }
        break;
    }
    z.lb = v_1;
  }
  return 1;
}

export function r_vowel_suffix(z: SN_env): number {
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_6), 5, null) === 0) {
    return 0;
  }
  z.bra = z.c;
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
  return 1;
}

export function romanian_UTF_8_stem(z: SN_env): number {
  let v_4: number = 0;
  let v_5: number = 0;
  {
    const ret: number = r_norm(z);
    if (ret < 0) {
      return ret;
    }
  }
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
      const ret: number = r_step_0(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_2;
  }
  {
    const v_3: number = z.l - z.c;
    {
      const ret: number = r_standard_suffix(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_3;
  }
  {
    lab0: {
      v_4 = z.l - z.c;
      do {
        lab1: {
          v_5 = z.l - z.c;
          if ((z as any as SN_local).b_standard_suffix_removed === 0) {
            break lab1;
          }
          break;
        }
        z.c = z.l - v_5;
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
    z.c = z.l - v_4;
  }
  {
    const v_6: number = z.l - z.c;
    {
      const ret: number = r_vowel_suffix(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_6;
  }
  z.c = z.lb;
  {
    const v_7: number = z.c;
    {
      const ret: number = r_postlude(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_7;
  }
  return 1;
}

export function romanian_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).b_standard_suffix_removed = 0;
    (z as any as SN_local).i_p2 = 0;
    (z as any as SN_local).i_p1 = 0;
    (z as any as SN_local).i_pV = 0;
  }
  return z;
}

export function romanian_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
