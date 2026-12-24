// Generated from estonian.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { find_among, find_among_b, in_grouping_U, in_grouping_b_U, out_grouping_U, skip_b_utf8, slice_del, slice_from_s } from './utilities.ts';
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
export const s_1: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 115 /* 's' */, 101 /* 'e' */], 4);
export const s_2: Ptr = byteArray([109 /* 'm' */, 105 /* 'i' */, 115 /* 's' */, 101 /* 'e' */], 4);
export const s_3: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */, 115 /* 's' */, 101 /* 'e' */], 4);
export const s_4: Ptr = byteArray([105 /* 'i' */, 107 /* 'k' */, 117 /* 'u' */], 3);
export const s_5: Ptr = byteArray([101 /* 'e' */], 1);
export const s_6: Ptr = byteArray([116 /* 't' */], 1);
export const s_7: Ptr = byteArray([107 /* 'k' */], 1);
export const s_8: Ptr = byteArray([112 /* 'p' */], 1);
export const s_9: Ptr = byteArray([116 /* 't' */], 1);
export const s_10: Ptr = byteArray([106 /* 'j' */, 111 /* 'o' */, 111 /* 'o' */], 3);
export const s_11: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 97 /* 'a' */], 3);
export const s_12: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */, 105 /* 'i' */, 109 /* 'm' */, 97 /* 'a' */], 5);
export const s_13: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 101 /* 'e' */, 115 /* 's' */, 105 /* 'i' */], 5);
export const s_14: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb6, 0xc3, 0xb6], 5);
export const s_15: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb5, 105 /* 'i' */], 4);
export const s_16: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 111 /* 'o' */], 3);
export const s_17: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa4, 105 /* 'i' */, 115 /* 's' */, 105 /* 'i' */], 6);
export const s_18: Ptr = byteArray([115 /* 's' */, 0xc3, 0xb6, 0xc3, 0xb6], 5);
export const s_19: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */, 111 /* 'o' */], 3);
export const s_20: Ptr = byteArray([118 /* 'v' */, 0xc3, 0xb5, 105 /* 'i' */, 115 /* 's' */, 105 /* 'i' */], 6);
export const s_21: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 0xc3, 0xa4, 109 /* 'm' */, 97 /* 'a' */], 7);
export const s_22: Ptr = byteArray([109 /* 'm' */, 0xc3, 0xbc, 0xc3, 0xbc, 115 /* 's' */, 105 /* 'i' */], 7);
export const s_23: Ptr = byteArray([108 /* 'l' */, 117 /* 'u' */, 103 /* 'g' */, 101 /* 'e' */], 4);
export const s_24: Ptr = byteArray([112 /* 'p' */, 0xc3, 0xb5, 100 /* 'd' */, 101 /* 'e' */], 5);
export const s_25: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 100 /* 'd' */, 117 /* 'u' */], 4);
export const s_26: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 103 /* 'g' */, 105 /* 'i' */], 4);
export const s_27: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa4, 103 /* 'g' */, 105 /* 'i' */], 5);
export const s_0_0: Ptr = byteArray([103 /* 'g' */, 105 /* 'i' */], 2);
export const s_0_1: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */], 2);
export const a_0: among[] = structArray(among, 2, [{ s_size: 2, s: s_0_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_1, substring_i: 0, result: 2, function: 0 }]);
export const s_1_0: Ptr = byteArray([100 /* 'd' */, 97 /* 'a' */], 2);
export const s_1_1: Ptr = byteArray([109 /* 'm' */, 97 /* 'a' */, 116 /* 't' */, 97 /* 'a' */], 4);
export const s_1_2: Ptr = byteArray([98 /* 'b' */], 1);
export const s_1_3: Ptr = byteArray([107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 100 /* 'd' */], 4);
export const s_1_4: Ptr = byteArray([110 /* 'n' */, 117 /* 'u' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 100 /* 'd' */], 6);
export const s_1_5: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */], 2);
export const s_1_6: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 4);
export const s_1_7: Ptr = byteArray([107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 5);
export const s_1_8: Ptr = byteArray([110 /* 'n' */, 117 /* 'u' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 7);
export const s_1_9: Ptr = byteArray([97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 101 /* 'e' */], 4);
export const s_1_10: Ptr = byteArray([100 /* 'd' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 101 /* 'e' */], 5);
export const s_1_11: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 101 /* 'e' */], 5);
export const s_1_12: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_1_13: Ptr = byteArray([107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_1_14: Ptr = byteArray([110 /* 'n' */, 117 /* 'u' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 7);
export const s_1_15: Ptr = byteArray([110 /* 'n' */], 1);
export const s_1_16: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 3);
export const s_1_17: Ptr = byteArray([107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 4);
export const s_1_18: Ptr = byteArray([110 /* 'n' */, 117 /* 'u' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 6);
export const s_1_19: Ptr = byteArray([100 /* 'd' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */], 4);
export const s_1_20: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */], 4);
export const a_1: among[] = structArray(among, 21, [{ s_size: 2, s: s_1_0, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_1_1, substring_i: 0, result: 1, function: 0 }, { s_size: 1, s: s_1_2, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_1_3, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_4, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_1_5, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_1_6, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_7, substring_i: -1, result: 1, function: 0 }, { s_size: 7, s: s_1_8, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_9, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_1_10, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_11, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_1_12, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_13, substring_i: -1, result: 1, function: 0 }, { s_size: 7, s: s_1_14, substring_i: -1, result: 1, function: 0 }, { s_size: 1, s: s_1_15, substring_i: 0, result: 3, function: 0 }, { s_size: 3, s: s_1_16, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_17, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_1_18, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_19, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_20, substring_i: 0, result: 1, function: 0 }]);
export const s_2_0: Ptr = byteArray([97 /* 'a' */, 97 /* 'a' */], 2);
export const s_2_1: Ptr = byteArray([101 /* 'e' */, 101 /* 'e' */], 2);
export const s_2_2: Ptr = byteArray([105 /* 'i' */, 105 /* 'i' */], 2);
export const s_2_3: Ptr = byteArray([111 /* 'o' */, 111 /* 'o' */], 2);
export const s_2_4: Ptr = byteArray([117 /* 'u' */, 117 /* 'u' */], 2);
export const s_2_5: Ptr = byteArray([0xc3, 0xa4, 0xc3, 0xa4], 4);
export const s_2_6: Ptr = byteArray([0xc3, 0xb5, 0xc3, 0xb5], 4);
export const s_2_7: Ptr = byteArray([0xc3, 0xb6, 0xc3, 0xb6], 4);
export const s_2_8: Ptr = byteArray([0xc3, 0xbc, 0xc3, 0xbc], 4);
export const a_2: among[] = structArray(among, 9, [{ s_size: 2, s: s_2_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_1, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_2, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_3, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_4, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_2_5, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_2_6, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_2_7, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_2_8, substring_i: 0, result: -1, function: 0 }]);
export const s_3_0: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 110 /* 'n' */, 101 /* 'e' */], 4);
export const s_3_1: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */, 110 /* 'n' */, 101 /* 'e' */], 4);
export const s_3_2: Ptr = byteArray([109 /* 'm' */, 105 /* 'i' */, 110 /* 'n' */, 101 /* 'e' */], 4);
export const s_3_3: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */], 5);
export const s_3_4: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */], 5);
export const s_3_5: Ptr = byteArray([109 /* 'm' */, 105 /* 'i' */, 115 /* 's' */, 115 /* 's' */, 101 /* 'e' */], 5);
export const s_3_6: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 115 /* 's' */, 105 /* 'i' */], 4);
export const s_3_7: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */, 115 /* 's' */, 105 /* 'i' */], 4);
export const s_3_8: Ptr = byteArray([109 /* 'm' */, 105 /* 'i' */, 115 /* 's' */, 105 /* 'i' */], 4);
export const s_3_9: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 115 /* 's' */, 116 /* 't' */], 4);
export const s_3_10: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */, 115 /* 's' */, 116 /* 't' */], 4);
export const s_3_11: Ptr = byteArray([109 /* 'm' */, 105 /* 'i' */, 115 /* 's' */, 116 /* 't' */], 4);
export const a_3: among[] = structArray(among, 12, [{ s_size: 4, s: s_3_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_1, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_3_2, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_3_3, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_4, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_3_5, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_3_6, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_7, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_3_8, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_3_9, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_10, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_3_11, substring_i: 0, result: 2, function: 0 }]);
export const s_4_0: Ptr = byteArray([103 /* 'g' */, 97 /* 'a' */], 2);
export const s_4_1: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */], 2);
export const s_4_2: Ptr = byteArray([108 /* 'l' */, 101 /* 'e' */], 2);
export const s_4_3: Ptr = byteArray([115 /* 's' */, 115 /* 's' */, 101 /* 'e' */], 3);
export const s_4_4: Ptr = byteArray([108 /* 'l' */], 1);
export const s_4_5: Ptr = byteArray([115 /* 's' */], 1);
export const s_4_6: Ptr = byteArray([107 /* 'k' */, 115 /* 's' */], 2);
export const s_4_7: Ptr = byteArray([116 /* 't' */], 1);
export const s_4_8: Ptr = byteArray([108 /* 'l' */, 116 /* 't' */], 2);
export const s_4_9: Ptr = byteArray([115 /* 's' */, 116 /* 't' */], 2);
export const a_4: among[] = structArray(among, 10, [{ s_size: 2, s: s_4_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_2, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_4_3, substring_i: 0, result: 1, function: 0 }, { s_size: 1, s: s_4_4, substring_i: 0, result: 1, function: 0 }, { s_size: 1, s: s_4_5, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_6, substring_i: -1, result: 1, function: 0 }, { s_size: 1, s: s_4_7, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_4_8, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_4_9, substring_i: -2, result: 1, function: 0 }]);
export const s_5_1: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 115 /* 's' */], 3);
export const s_5_2: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */, 115 /* 's' */], 3);
export const s_5_3: Ptr = byteArray([109 /* 'm' */, 105 /* 'i' */, 115 /* 's' */], 3);
export const s_5_4: Ptr = byteArray([116 /* 't' */], 1);
export const a_5: among[] = structArray(among, 5, [{ s_size: 0, s: null, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_5_1, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_5_2, substring_i: -2, result: 1, function: 0 }, { s_size: 3, s: s_5_3, substring_i: -3, result: 1, function: 0 }, { s_size: 1, s: s_5_4, substring_i: -4, result: -1, function: 0 }]);
export const s_6_0: Ptr = byteArray([100 /* 'd' */], 1);
export const s_6_1: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 100 /* 'd' */], 3);
export const s_6_2: Ptr = byteArray([100 /* 'd' */, 101 /* 'e' */], 2);
export const s_6_3: Ptr = byteArray([105 /* 'i' */, 107 /* 'k' */, 107 /* 'k' */, 117 /* 'u' */, 100 /* 'd' */, 101 /* 'e' */], 6);
export const s_6_4: Ptr = byteArray([105 /* 'i' */, 107 /* 'k' */, 101 /* 'e' */], 3);
export const s_6_5: Ptr = byteArray([105 /* 'i' */, 107 /* 'k' */, 107 /* 'k' */, 101 /* 'e' */], 4);
export const s_6_6: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */], 2);
export const a_6: among[] = structArray(among, 7, [{ s_size: 1, s: s_6_0, substring_i: 0, result: 4, function: 0 }, { s_size: 3, s: s_6_1, substring_i: -1, result: 2, function: 0 }, { s_size: 2, s: s_6_2, substring_i: 0, result: 4, function: 0 }, { s_size: 6, s: s_6_3, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_6_4, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_5, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_6_6, substring_i: 0, result: 3, function: 0 }]);
export const s_7_0: Ptr = byteArray([118 /* 'v' */, 97 /* 'a' */], 2);
export const s_7_1: Ptr = byteArray([100 /* 'd' */, 117 /* 'u' */], 2);
export const s_7_2: Ptr = byteArray([110 /* 'n' */, 117 /* 'u' */], 2);
export const s_7_3: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */], 2);
export const a_7: among[] = structArray(among, 4, [{ s_size: 2, s: s_7_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_7_1, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_7_2, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_7_3, substring_i: 0, result: -1, function: 0 }]);
export const s_8_0: Ptr = byteArray([107 /* 'k' */, 107 /* 'k' */], 2);
export const s_8_1: Ptr = byteArray([112 /* 'p' */, 112 /* 'p' */], 2);
export const s_8_2: Ptr = byteArray([116 /* 't' */, 116 /* 't' */], 2);
export const a_8: among[] = structArray(among, 3, [{ s_size: 2, s: s_8_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_8_1, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_8_2, substring_i: 0, result: 3, function: 0 }]);
export const s_9_0: Ptr = byteArray([109 /* 'm' */, 97 /* 'a' */], 2);
export const s_9_1: Ptr = byteArray([109 /* 'm' */, 97 /* 'a' */, 105 /* 'i' */], 3);
export const s_9_2: Ptr = byteArray([109 /* 'm' */], 1);
export const a_9: among[] = structArray(among, 3, [{ s_size: 2, s: s_9_0, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_9_1, substring_i: 0, result: 1, function: 0 }, { s_size: 1, s: s_9_2, substring_i: 0, result: 1, function: 0 }]);
export const s_10_0: Ptr = byteArray([106 /* 'j' */, 111 /* 'o' */, 111 /* 'o' */, 98 /* 'b' */], 4);
export const s_10_1: Ptr = byteArray([106 /* 'j' */, 111 /* 'o' */, 111 /* 'o' */, 100 /* 'd' */], 4);
export const s_10_2: Ptr = byteArray([106 /* 'j' */, 111 /* 'o' */, 111 /* 'o' */, 100 /* 'd' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 101 /* 'e' */], 8);
export const s_10_3: Ptr = byteArray([106 /* 'j' */, 111 /* 'o' */, 111 /* 'o' */, 109 /* 'm' */, 97 /* 'a' */], 5);
export const s_10_4: Ptr = byteArray([106 /* 'j' */, 111 /* 'o' */, 111 /* 'o' */, 109 /* 'm' */, 97 /* 'a' */, 116 /* 't' */, 97 /* 'a' */], 7);
export const s_10_5: Ptr = byteArray([106 /* 'j' */, 111 /* 'o' */, 111 /* 'o' */, 109 /* 'm' */, 101 /* 'e' */], 5);
export const s_10_6: Ptr = byteArray([106 /* 'j' */, 111 /* 'o' */, 111 /* 'o' */, 110 /* 'n' */], 4);
export const s_10_7: Ptr = byteArray([106 /* 'j' */, 111 /* 'o' */, 111 /* 'o' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_10_8: Ptr = byteArray([106 /* 'j' */, 111 /* 'o' */, 111 /* 'o' */, 118 /* 'v' */, 97 /* 'a' */, 100 /* 'd' */], 6);
export const s_10_9: Ptr = byteArray([106 /* 'j' */, 117 /* 'u' */, 117 /* 'u' */, 97 /* 'a' */], 4);
export const s_10_10: Ptr = byteArray([106 /* 'j' */, 117 /* 'u' */, 117 /* 'u' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 101 /* 'e' */], 7);
export const s_10_11: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 105 /* 'i' */], 4);
export const s_10_12: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 105 /* 'i' */, 100 /* 'd' */], 5);
export const s_10_13: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 6);
export const s_10_14: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 105 /* 'i' */, 110 /* 'n' */], 5);
export const s_10_15: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 6);
export const s_10_16: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 0xc3, 0xa4, 98 /* 'b' */], 6);
export const s_10_17: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 0xc3, 0xa4, 100 /* 'd' */], 6);
export const s_10_18: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 0xc3, 0xa4, 100 /* 'd' */, 97 /* 'a' */], 7);
export const s_10_19: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 0xc3, 0xa4, 100 /* 'd' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 101 /* 'e' */], 10);
export const s_10_20: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 0xc3, 0xa4, 100 /* 'd' */, 105 /* 'i' */], 7);
export const s_10_21: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 0xc3, 0xa4, 107 /* 'k' */, 115 /* 's' */], 7);
export const s_10_22: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 0xc3, 0xa4, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 100 /* 'd' */], 9);
export const s_10_23: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 0xc3, 0xa4, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 10);
export const s_10_24: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 0xc3, 0xa4, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 9);
export const s_10_25: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 0xc3, 0xa4, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 10);
export const s_10_26: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 0xc3, 0xa4, 109 /* 'm' */, 97 /* 'a' */], 7);
export const s_10_27: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 0xc3, 0xa4, 109 /* 'm' */, 97 /* 'a' */, 116 /* 't' */, 97 /* 'a' */], 9);
export const s_10_28: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 0xc3, 0xa4, 109 /* 'm' */, 101 /* 'e' */], 7);
export const s_10_29: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 0xc3, 0xa4, 110 /* 'n' */], 6);
export const s_10_30: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 0xc3, 0xa4, 116 /* 't' */, 101 /* 'e' */], 7);
export const s_10_31: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xa4, 0xc3, 0xa4, 118 /* 'v' */, 97 /* 'a' */, 100 /* 'd' */], 8);
export const s_10_32: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xb5, 105 /* 'i' */], 4);
export const s_10_33: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xb5, 105 /* 'i' */, 100 /* 'd' */], 5);
export const s_10_34: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xb5, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 6);
export const s_10_35: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xb5, 105 /* 'i' */, 110 /* 'n' */], 5);
export const s_10_36: Ptr = byteArray([106 /* 'j' */, 0xc3, 0xb5, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 6);
export const s_10_37: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 101 /* 'e' */, 98 /* 'b' */], 4);
export const s_10_38: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 101 /* 'e' */, 100 /* 'd' */], 4);
export const s_10_39: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 101 /* 'e' */, 100 /* 'd' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 101 /* 'e' */], 8);
export const s_10_40: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */], 5);
export const s_10_41: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 100 /* 'd' */], 7);
export const s_10_42: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 8);
export const s_10_43: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 7);
export const s_10_44: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 8);
export const s_10_45: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 101 /* 'e' */, 109 /* 'm' */, 97 /* 'a' */], 5);
export const s_10_46: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 101 /* 'e' */, 109 /* 'm' */, 97 /* 'a' */, 116 /* 't' */, 97 /* 'a' */], 7);
export const s_10_47: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 101 /* 'e' */, 109 /* 'm' */, 101 /* 'e' */], 5);
export const s_10_48: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 101 /* 'e' */, 110 /* 'n' */], 4);
export const s_10_49: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_10_50: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 101 /* 'e' */, 116 /* 't' */, 97 /* 'a' */], 5);
export const s_10_51: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 101 /* 'e' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_10_52: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 101 /* 'e' */, 118 /* 'v' */, 97 /* 'a' */, 100 /* 'd' */], 6);
export const s_10_53: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa4, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_10_54: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa4, 105 /* 'i' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 101 /* 'e' */], 8);
export const s_10_55: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa4, 105 /* 'i' */, 98 /* 'b' */], 5);
export const s_10_56: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa4, 105 /* 'i' */, 100 /* 'd' */], 5);
export const s_10_57: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa4, 105 /* 'i' */, 100 /* 'd' */, 105 /* 'i' */], 6);
export const s_10_58: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa4, 105 /* 'i' */, 107 /* 'k' */, 115 /* 's' */], 6);
export const s_10_59: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa4, 105 /* 'i' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 100 /* 'd' */], 8);
export const s_10_60: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa4, 105 /* 'i' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 9);
export const s_10_61: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa4, 105 /* 'i' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 8);
export const s_10_62: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa4, 105 /* 'i' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 9);
export const s_10_63: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa4, 105 /* 'i' */, 109 /* 'm' */, 97 /* 'a' */], 6);
export const s_10_64: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa4, 105 /* 'i' */, 109 /* 'm' */, 97 /* 'a' */, 116 /* 't' */, 97 /* 'a' */], 8);
export const s_10_65: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa4, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 6);
export const s_10_66: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa4, 105 /* 'i' */, 110 /* 'n' */], 5);
export const s_10_67: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa4, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_10_68: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa4, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 6);
export const s_10_69: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa4, 105 /* 'i' */, 118 /* 'v' */, 97 /* 'a' */, 100 /* 'd' */], 7);
export const s_10_70: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 111 /* 'o' */, 98 /* 'b' */], 4);
export const s_10_71: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 111 /* 'o' */, 100 /* 'd' */], 4);
export const s_10_72: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 111 /* 'o' */, 107 /* 'k' */, 115 /* 's' */], 5);
export const s_10_73: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 111 /* 'o' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 100 /* 'd' */], 7);
export const s_10_74: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 111 /* 'o' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 8);
export const s_10_75: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 111 /* 'o' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 7);
export const s_10_76: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 111 /* 'o' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 8);
export const s_10_77: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 111 /* 'o' */, 109 /* 'm' */, 101 /* 'e' */], 5);
export const s_10_78: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 111 /* 'o' */, 110 /* 'n' */], 4);
export const s_10_79: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 111 /* 'o' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_10_80: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 111 /* 'o' */, 118 /* 'v' */, 97 /* 'a' */, 100 /* 'd' */], 6);
export const s_10_81: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 101 /* 'e' */, 98 /* 'b' */], 4);
export const s_10_82: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 101 /* 'e' */, 100 /* 'd' */], 4);
export const s_10_83: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */], 5);
export const s_10_84: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 100 /* 'd' */], 7);
export const s_10_85: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 8);
export const s_10_86: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 7);
export const s_10_87: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 8);
export const s_10_88: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 101 /* 'e' */, 109 /* 'm' */, 101 /* 'e' */], 5);
export const s_10_89: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 101 /* 'e' */, 110 /* 'n' */], 4);
export const s_10_90: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 101 /* 'e' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_10_91: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 101 /* 'e' */, 118 /* 'v' */, 97 /* 'a' */, 100 /* 'd' */], 6);
export const s_10_92: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 111 /* 'o' */, 98 /* 'b' */], 4);
export const s_10_93: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 111 /* 'o' */, 100 /* 'd' */], 4);
export const s_10_94: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 111 /* 'o' */, 100 /* 'd' */, 105 /* 'i' */], 5);
export const s_10_95: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 111 /* 'o' */, 107 /* 'k' */, 115 /* 's' */], 5);
export const s_10_96: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 111 /* 'o' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 100 /* 'd' */], 7);
export const s_10_97: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 111 /* 'o' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 8);
export const s_10_98: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 111 /* 'o' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 7);
export const s_10_99: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 111 /* 'o' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 8);
export const s_10_100: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 111 /* 'o' */, 109 /* 'm' */, 97 /* 'a' */], 5);
export const s_10_101: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 111 /* 'o' */, 109 /* 'm' */, 97 /* 'a' */, 116 /* 't' */, 97 /* 'a' */], 7);
export const s_10_102: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 111 /* 'o' */, 109 /* 'm' */, 101 /* 'e' */], 5);
export const s_10_103: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 111 /* 'o' */, 110 /* 'n' */], 4);
export const s_10_104: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 111 /* 'o' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_10_105: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 111 /* 'o' */, 118 /* 'v' */, 97 /* 'a' */, 100 /* 'd' */], 6);
export const s_10_106: Ptr = byteArray([108 /* 'l' */, 117 /* 'u' */, 117 /* 'u' */, 97 /* 'a' */], 4);
export const s_10_107: Ptr = byteArray([108 /* 'l' */, 117 /* 'u' */, 117 /* 'u' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 101 /* 'e' */], 7);
export const s_10_108: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb5, 105 /* 'i' */], 4);
export const s_10_109: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb5, 105 /* 'i' */, 100 /* 'd' */], 5);
export const s_10_110: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb5, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 6);
export const s_10_111: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb5, 105 /* 'i' */, 110 /* 'n' */], 5);
export const s_10_112: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb5, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 6);
export const s_10_113: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb6, 0xc3, 0xb6, 98 /* 'b' */], 6);
export const s_10_114: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb6, 0xc3, 0xb6, 100 /* 'd' */], 6);
export const s_10_115: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb6, 0xc3, 0xb6, 100 /* 'd' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 101 /* 'e' */], 10);
export const s_10_116: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb6, 0xc3, 0xb6, 100 /* 'd' */, 105 /* 'i' */], 7);
export const s_10_117: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb6, 0xc3, 0xb6, 107 /* 'k' */, 115 /* 's' */], 7);
export const s_10_118: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb6, 0xc3, 0xb6, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 100 /* 'd' */], 9);
export const s_10_119: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb6, 0xc3, 0xb6, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 10);
export const s_10_120: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb6, 0xc3, 0xb6, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 9);
export const s_10_121: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb6, 0xc3, 0xb6, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 10);
export const s_10_122: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb6, 0xc3, 0xb6, 109 /* 'm' */, 97 /* 'a' */], 7);
export const s_10_123: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb6, 0xc3, 0xb6, 109 /* 'm' */, 97 /* 'a' */, 116 /* 't' */, 97 /* 'a' */], 9);
export const s_10_124: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb6, 0xc3, 0xb6, 109 /* 'm' */, 101 /* 'e' */], 7);
export const s_10_125: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb6, 0xc3, 0xb6, 110 /* 'n' */], 6);
export const s_10_126: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb6, 0xc3, 0xb6, 116 /* 't' */, 101 /* 'e' */], 7);
export const s_10_127: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb6, 0xc3, 0xb6, 118 /* 'v' */, 97 /* 'a' */, 100 /* 'd' */], 8);
export const s_10_128: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xbc, 0xc3, 0xbc, 97 /* 'a' */], 6);
export const s_10_129: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xbc, 0xc3, 0xbc, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 101 /* 'e' */], 9);
export const s_10_130: Ptr = byteArray([109 /* 'm' */, 0xc3, 0xbc, 0xc3, 0xbc, 97 /* 'a' */], 6);
export const s_10_131: Ptr = byteArray([109 /* 'm' */, 0xc3, 0xbc, 0xc3, 0xbc, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 101 /* 'e' */], 9);
export const s_10_132: Ptr = byteArray([109 /* 'm' */, 0xc3, 0xbc, 0xc3, 0xbc, 98 /* 'b' */], 6);
export const s_10_133: Ptr = byteArray([109 /* 'm' */, 0xc3, 0xbc, 0xc3, 0xbc, 100 /* 'd' */], 6);
export const s_10_134: Ptr = byteArray([109 /* 'm' */, 0xc3, 0xbc, 0xc3, 0xbc, 100 /* 'd' */, 105 /* 'i' */], 7);
export const s_10_135: Ptr = byteArray([109 /* 'm' */, 0xc3, 0xbc, 0xc3, 0xbc, 107 /* 'k' */, 115 /* 's' */], 7);
export const s_10_136: Ptr = byteArray([109 /* 'm' */, 0xc3, 0xbc, 0xc3, 0xbc, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 100 /* 'd' */], 9);
export const s_10_137: Ptr = byteArray([109 /* 'm' */, 0xc3, 0xbc, 0xc3, 0xbc, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 10);
export const s_10_138: Ptr = byteArray([109 /* 'm' */, 0xc3, 0xbc, 0xc3, 0xbc, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 9);
export const s_10_139: Ptr = byteArray([109 /* 'm' */, 0xc3, 0xbc, 0xc3, 0xbc, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 10);
export const s_10_140: Ptr = byteArray([109 /* 'm' */, 0xc3, 0xbc, 0xc3, 0xbc, 109 /* 'm' */, 97 /* 'a' */], 7);
export const s_10_141: Ptr = byteArray([109 /* 'm' */, 0xc3, 0xbc, 0xc3, 0xbc, 109 /* 'm' */, 97 /* 'a' */, 116 /* 't' */, 97 /* 'a' */], 9);
export const s_10_142: Ptr = byteArray([109 /* 'm' */, 0xc3, 0xbc, 0xc3, 0xbc, 109 /* 'm' */, 101 /* 'e' */], 7);
export const s_10_143: Ptr = byteArray([109 /* 'm' */, 0xc3, 0xbc, 0xc3, 0xbc, 110 /* 'n' */], 6);
export const s_10_144: Ptr = byteArray([109 /* 'm' */, 0xc3, 0xbc, 0xc3, 0xbc, 115 /* 's' */], 6);
export const s_10_145: Ptr = byteArray([109 /* 'm' */, 0xc3, 0xbc, 0xc3, 0xbc, 116 /* 't' */, 101 /* 'e' */], 7);
export const s_10_146: Ptr = byteArray([109 /* 'm' */, 0xc3, 0xbc, 0xc3, 0xbc, 118 /* 'v' */, 97 /* 'a' */, 100 /* 'd' */], 8);
export const s_10_147: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa4, 101 /* 'e' */, 98 /* 'b' */], 5);
export const s_10_148: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa4, 101 /* 'e' */, 100 /* 'd' */], 5);
export const s_10_149: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa4, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */], 6);
export const s_10_150: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa4, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 100 /* 'd' */], 8);
export const s_10_151: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa4, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 9);
export const s_10_152: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa4, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 8);
export const s_10_153: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa4, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 9);
export const s_10_154: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa4, 101 /* 'e' */, 109 /* 'm' */, 101 /* 'e' */], 6);
export const s_10_155: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa4, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_10_156: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa4, 101 /* 'e' */, 116 /* 't' */, 101 /* 'e' */], 6);
export const s_10_157: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa4, 101 /* 'e' */, 118 /* 'v' */, 97 /* 'a' */, 100 /* 'd' */], 7);
export const s_10_158: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa4, 103 /* 'g' */, 101 /* 'e' */, 109 /* 'm' */, 97 /* 'a' */], 7);
export const s_10_159: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa4, 103 /* 'g' */, 101 /* 'e' */, 109 /* 'm' */, 97 /* 'a' */, 116 /* 't' */, 97 /* 'a' */], 9);
export const s_10_160: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa4, 104 /* 'h' */, 97 /* 'a' */], 5);
export const s_10_161: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa4, 104 /* 'h' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 101 /* 'e' */], 8);
export const s_10_162: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa4, 104 /* 'h' */, 116 /* 't' */, 105 /* 'i' */], 6);
export const s_10_163: Ptr = byteArray([112 /* 'p' */, 0xc3, 0xb5, 101 /* 'e' */, 98 /* 'b' */], 5);
export const s_10_164: Ptr = byteArray([112 /* 'p' */, 0xc3, 0xb5, 101 /* 'e' */, 100 /* 'd' */], 5);
export const s_10_165: Ptr = byteArray([112 /* 'p' */, 0xc3, 0xb5, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */], 6);
export const s_10_166: Ptr = byteArray([112 /* 'p' */, 0xc3, 0xb5, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 100 /* 'd' */], 8);
export const s_10_167: Ptr = byteArray([112 /* 'p' */, 0xc3, 0xb5, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 9);
export const s_10_168: Ptr = byteArray([112 /* 'p' */, 0xc3, 0xb5, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 8);
export const s_10_169: Ptr = byteArray([112 /* 'p' */, 0xc3, 0xb5, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 9);
export const s_10_170: Ptr = byteArray([112 /* 'p' */, 0xc3, 0xb5, 101 /* 'e' */, 109 /* 'm' */, 101 /* 'e' */], 6);
export const s_10_171: Ptr = byteArray([112 /* 'p' */, 0xc3, 0xb5, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_10_172: Ptr = byteArray([112 /* 'p' */, 0xc3, 0xb5, 101 /* 'e' */, 116 /* 't' */, 101 /* 'e' */], 6);
export const s_10_173: Ptr = byteArray([112 /* 'p' */, 0xc3, 0xb5, 101 /* 'e' */, 118 /* 'v' */, 97 /* 'a' */, 100 /* 'd' */], 7);
export const s_10_174: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 97 /* 'a' */, 98 /* 'b' */], 4);
export const s_10_175: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 97 /* 'a' */, 100 /* 'd' */], 4);
export const s_10_176: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 97 /* 'a' */, 100 /* 'd' */, 97 /* 'a' */], 5);
export const s_10_177: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 97 /* 'a' */, 100 /* 'd' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 101 /* 'e' */], 8);
export const s_10_178: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 97 /* 'a' */, 100 /* 'd' */, 105 /* 'i' */], 5);
export const s_10_179: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */], 5);
export const s_10_180: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 100 /* 'd' */], 7);
export const s_10_181: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 8);
export const s_10_182: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 7);
export const s_10_183: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 8);
export const s_10_184: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 97 /* 'a' */, 109 /* 'm' */, 97 /* 'a' */], 5);
export const s_10_185: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 97 /* 'a' */, 109 /* 'm' */, 97 /* 'a' */, 116 /* 't' */, 97 /* 'a' */], 7);
export const s_10_186: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 97 /* 'a' */, 109 /* 'm' */, 101 /* 'e' */], 5);
export const s_10_187: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 97 /* 'a' */, 110 /* 'n' */], 4);
export const s_10_188: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_10_189: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 97 /* 'a' */, 118 /* 'v' */, 97 /* 'a' */, 100 /* 'd' */], 6);
export const s_10_190: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 105 /* 'i' */], 3);
export const s_10_191: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 105 /* 'i' */, 100 /* 'd' */], 4);
export const s_10_192: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 5);
export const s_10_193: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 105 /* 'i' */, 110 /* 'n' */], 4);
export const s_10_194: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_10_195: Ptr = byteArray([115 /* 's' */, 0xc3, 0xb5, 105 /* 'i' */], 4);
export const s_10_196: Ptr = byteArray([115 /* 's' */, 0xc3, 0xb5, 105 /* 'i' */, 100 /* 'd' */], 5);
export const s_10_197: Ptr = byteArray([115 /* 's' */, 0xc3, 0xb5, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 6);
export const s_10_198: Ptr = byteArray([115 /* 's' */, 0xc3, 0xb5, 105 /* 'i' */, 110 /* 'n' */], 5);
export const s_10_199: Ptr = byteArray([115 /* 's' */, 0xc3, 0xb5, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 6);
export const s_10_200: Ptr = byteArray([115 /* 's' */, 0xc3, 0xb6, 0xc3, 0xb6, 98 /* 'b' */], 6);
export const s_10_201: Ptr = byteArray([115 /* 's' */, 0xc3, 0xb6, 0xc3, 0xb6, 100 /* 'd' */], 6);
export const s_10_202: Ptr = byteArray([115 /* 's' */, 0xc3, 0xb6, 0xc3, 0xb6, 100 /* 'd' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 101 /* 'e' */], 10);
export const s_10_203: Ptr = byteArray([115 /* 's' */, 0xc3, 0xb6, 0xc3, 0xb6, 100 /* 'd' */, 105 /* 'i' */], 7);
export const s_10_204: Ptr = byteArray([115 /* 's' */, 0xc3, 0xb6, 0xc3, 0xb6, 107 /* 'k' */, 115 /* 's' */], 7);
export const s_10_205: Ptr = byteArray([115 /* 's' */, 0xc3, 0xb6, 0xc3, 0xb6, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 100 /* 'd' */], 9);
export const s_10_206: Ptr = byteArray([115 /* 's' */, 0xc3, 0xb6, 0xc3, 0xb6, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 10);
export const s_10_207: Ptr = byteArray([115 /* 's' */, 0xc3, 0xb6, 0xc3, 0xb6, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 9);
export const s_10_208: Ptr = byteArray([115 /* 's' */, 0xc3, 0xb6, 0xc3, 0xb6, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 10);
export const s_10_209: Ptr = byteArray([115 /* 's' */, 0xc3, 0xb6, 0xc3, 0xb6, 109 /* 'm' */, 97 /* 'a' */], 7);
export const s_10_210: Ptr = byteArray([115 /* 's' */, 0xc3, 0xb6, 0xc3, 0xb6, 109 /* 'm' */, 97 /* 'a' */, 116 /* 't' */, 97 /* 'a' */], 9);
export const s_10_211: Ptr = byteArray([115 /* 's' */, 0xc3, 0xb6, 0xc3, 0xb6, 109 /* 'm' */, 101 /* 'e' */], 7);
export const s_10_212: Ptr = byteArray([115 /* 's' */, 0xc3, 0xb6, 0xc3, 0xb6, 110 /* 'n' */], 6);
export const s_10_213: Ptr = byteArray([115 /* 's' */, 0xc3, 0xb6, 0xc3, 0xb6, 116 /* 't' */, 101 /* 'e' */], 7);
export const s_10_214: Ptr = byteArray([115 /* 's' */, 0xc3, 0xb6, 0xc3, 0xb6, 118 /* 'v' */, 97 /* 'a' */, 100 /* 'd' */], 8);
export const s_10_215: Ptr = byteArray([115 /* 's' */, 0xc3, 0xbc, 0xc3, 0xbc, 97 /* 'a' */], 6);
export const s_10_216: Ptr = byteArray([115 /* 's' */, 0xc3, 0xbc, 0xc3, 0xbc, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 101 /* 'e' */], 9);
export const s_10_217: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 101 /* 'e' */, 98 /* 'b' */], 4);
export const s_10_218: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 101 /* 'e' */, 100 /* 'd' */], 4);
export const s_10_219: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */], 5);
export const s_10_220: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 100 /* 'd' */], 7);
export const s_10_221: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 8);
export const s_10_222: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 7);
export const s_10_223: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 101 /* 'e' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 8);
export const s_10_224: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 101 /* 'e' */, 109 /* 'm' */, 101 /* 'e' */], 5);
export const s_10_225: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 101 /* 'e' */, 110 /* 'n' */], 4);
export const s_10_226: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 101 /* 'e' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_10_227: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 101 /* 'e' */, 118 /* 'v' */, 97 /* 'a' */, 100 /* 'd' */], 6);
export const s_10_228: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 103 /* 'g' */, 101 /* 'e' */, 109 /* 'm' */, 97 /* 'a' */], 6);
export const s_10_229: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 103 /* 'g' */, 101 /* 'e' */, 109 /* 'm' */, 97 /* 'a' */, 116 /* 't' */, 97 /* 'a' */], 8);
export const s_10_230: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 104 /* 'h' */, 97 /* 'a' */], 4);
export const s_10_231: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 104 /* 'h' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 101 /* 'e' */], 7);
export const s_10_232: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 104 /* 'h' */, 116 /* 't' */, 105 /* 'i' */], 5);
export const s_10_233: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */, 111 /* 'o' */, 98 /* 'b' */], 4);
export const s_10_234: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */, 111 /* 'o' */, 100 /* 'd' */], 4);
export const s_10_235: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */, 111 /* 'o' */, 100 /* 'd' */, 105 /* 'i' */], 5);
export const s_10_236: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */, 111 /* 'o' */, 107 /* 'k' */, 115 /* 's' */], 5);
export const s_10_237: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */, 111 /* 'o' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 100 /* 'd' */], 7);
export const s_10_238: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */, 111 /* 'o' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 8);
export const s_10_239: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */, 111 /* 'o' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 7);
export const s_10_240: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */, 111 /* 'o' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 8);
export const s_10_241: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */, 111 /* 'o' */, 109 /* 'm' */, 97 /* 'a' */], 5);
export const s_10_242: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */, 111 /* 'o' */, 109 /* 'm' */, 97 /* 'a' */, 116 /* 't' */, 97 /* 'a' */], 7);
export const s_10_243: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */, 111 /* 'o' */, 109 /* 'm' */, 101 /* 'e' */], 5);
export const s_10_244: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */, 111 /* 'o' */, 110 /* 'n' */], 4);
export const s_10_245: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */, 111 /* 'o' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_10_246: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */, 111 /* 'o' */, 118 /* 'v' */, 97 /* 'a' */, 100 /* 'd' */], 6);
export const s_10_247: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 117 /* 'u' */, 97 /* 'a' */], 4);
export const s_10_248: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 117 /* 'u' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 101 /* 'e' */], 7);
export const s_10_249: Ptr = byteArray([116 /* 't' */, 0xc3, 0xb5, 105 /* 'i' */], 4);
export const s_10_250: Ptr = byteArray([116 /* 't' */, 0xc3, 0xb5, 105 /* 'i' */, 100 /* 'd' */], 5);
export const s_10_251: Ptr = byteArray([116 /* 't' */, 0xc3, 0xb5, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 6);
export const s_10_252: Ptr = byteArray([116 /* 't' */, 0xc3, 0xb5, 105 /* 'i' */, 110 /* 'n' */], 5);
export const s_10_253: Ptr = byteArray([116 /* 't' */, 0xc3, 0xb5, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 6);
export const s_10_254: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */, 105 /* 'i' */, 97 /* 'a' */], 4);
export const s_10_255: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */, 105 /* 'i' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 101 /* 'e' */], 7);
export const s_10_256: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */, 105 /* 'i' */, 98 /* 'b' */], 4);
export const s_10_257: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */, 105 /* 'i' */, 100 /* 'd' */], 4);
export const s_10_258: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */, 105 /* 'i' */, 100 /* 'd' */, 105 /* 'i' */], 5);
export const s_10_259: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */, 105 /* 'i' */, 107 /* 'k' */, 115 /* 's' */], 5);
export const s_10_260: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */, 105 /* 'i' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 100 /* 'd' */], 7);
export const s_10_261: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */, 105 /* 'i' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 8);
export const s_10_262: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */, 105 /* 'i' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 7);
export const s_10_263: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */, 105 /* 'i' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 8);
export const s_10_264: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */, 105 /* 'i' */, 109 /* 'm' */, 97 /* 'a' */], 5);
export const s_10_265: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */, 105 /* 'i' */, 109 /* 'm' */, 97 /* 'a' */, 116 /* 't' */, 97 /* 'a' */], 7);
export const s_10_266: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 5);
export const s_10_267: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */, 105 /* 'i' */, 110 /* 'n' */], 4);
export const s_10_268: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */, 105 /* 'i' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 7);
export const s_10_269: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */, 105 /* 'i' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 6);
export const s_10_270: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */, 105 /* 'i' */, 115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 7);
export const s_10_271: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_10_272: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */, 105 /* 'i' */, 118 /* 'v' */, 97 /* 'a' */, 100 /* 'd' */], 6);
export const s_10_273: Ptr = byteArray([118 /* 'v' */, 0xc3, 0xb5, 105 /* 'i' */, 98 /* 'b' */], 5);
export const s_10_274: Ptr = byteArray([118 /* 'v' */, 0xc3, 0xb5, 105 /* 'i' */, 100 /* 'd' */], 5);
export const s_10_275: Ptr = byteArray([118 /* 'v' */, 0xc3, 0xb5, 105 /* 'i' */, 100 /* 'd' */, 97 /* 'a' */], 6);
export const s_10_276: Ptr = byteArray([118 /* 'v' */, 0xc3, 0xb5, 105 /* 'i' */, 100 /* 'd' */, 97 /* 'a' */, 107 /* 'k' */, 115 /* 's' */, 101 /* 'e' */], 9);
export const s_10_277: Ptr = byteArray([118 /* 'v' */, 0xc3, 0xb5, 105 /* 'i' */, 100 /* 'd' */, 105 /* 'i' */], 6);
export const s_10_278: Ptr = byteArray([118 /* 'v' */, 0xc3, 0xb5, 105 /* 'i' */, 107 /* 'k' */, 115 /* 's' */], 6);
export const s_10_279: Ptr = byteArray([118 /* 'v' */, 0xc3, 0xb5, 105 /* 'i' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 100 /* 'd' */], 8);
export const s_10_280: Ptr = byteArray([118 /* 'v' */, 0xc3, 0xb5, 105 /* 'i' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 9);
export const s_10_281: Ptr = byteArray([118 /* 'v' */, 0xc3, 0xb5, 105 /* 'i' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 8);
export const s_10_282: Ptr = byteArray([118 /* 'v' */, 0xc3, 0xb5, 105 /* 'i' */, 107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 9);
export const s_10_283: Ptr = byteArray([118 /* 'v' */, 0xc3, 0xb5, 105 /* 'i' */, 109 /* 'm' */, 97 /* 'a' */], 6);
export const s_10_284: Ptr = byteArray([118 /* 'v' */, 0xc3, 0xb5, 105 /* 'i' */, 109 /* 'm' */, 97 /* 'a' */, 116 /* 't' */, 97 /* 'a' */], 8);
export const s_10_285: Ptr = byteArray([118 /* 'v' */, 0xc3, 0xb5, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 6);
export const s_10_286: Ptr = byteArray([118 /* 'v' */, 0xc3, 0xb5, 105 /* 'i' */, 110 /* 'n' */], 5);
export const s_10_287: Ptr = byteArray([118 /* 'v' */, 0xc3, 0xb5, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_10_288: Ptr = byteArray([118 /* 'v' */, 0xc3, 0xb5, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 6);
export const s_10_289: Ptr = byteArray([118 /* 'v' */, 0xc3, 0xb5, 105 /* 'i' */, 118 /* 'v' */, 97 /* 'a' */, 100 /* 'd' */], 7);
export const a_10: among[] = structArray(among, 290, [{ s_size: 4, s: s_10_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_10_1, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_10_2, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_10_3, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_10_4, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_10_5, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_10_6, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_10_7, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_10_8, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_10_9, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_10_10, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_10_11, substring_i: 0, result: 12, function: 0 }, { s_size: 5, s: s_10_12, substring_i: -1, result: 12, function: 0 }, { s_size: 6, s: s_10_13, substring_i: -2, result: 12, function: 0 }, { s_size: 5, s: s_10_14, substring_i: -3, result: 12, function: 0 }, { s_size: 6, s: s_10_15, substring_i: -4, result: 12, function: 0 }, { s_size: 6, s: s_10_16, substring_i: 0, result: 12, function: 0 }, { s_size: 6, s: s_10_17, substring_i: 0, result: 12, function: 0 }, { s_size: 7, s: s_10_18, substring_i: -1, result: 12, function: 0 }, { s_size: 10, s: s_10_19, substring_i: -1, result: 12, function: 0 }, { s_size: 7, s: s_10_20, substring_i: -3, result: 12, function: 0 }, { s_size: 7, s: s_10_21, substring_i: 0, result: 12, function: 0 }, { s_size: 9, s: s_10_22, substring_i: -1, result: 12, function: 0 }, { s_size: 10, s: s_10_23, substring_i: -2, result: 12, function: 0 }, { s_size: 9, s: s_10_24, substring_i: -3, result: 12, function: 0 }, { s_size: 10, s: s_10_25, substring_i: -4, result: 12, function: 0 }, { s_size: 7, s: s_10_26, substring_i: 0, result: 12, function: 0 }, { s_size: 9, s: s_10_27, substring_i: -1, result: 12, function: 0 }, { s_size: 7, s: s_10_28, substring_i: 0, result: 12, function: 0 }, { s_size: 6, s: s_10_29, substring_i: 0, result: 12, function: 0 }, { s_size: 7, s: s_10_30, substring_i: 0, result: 12, function: 0 }, { s_size: 8, s: s_10_31, substring_i: 0, result: 12, function: 0 }, { s_size: 4, s: s_10_32, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_10_33, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_10_34, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_10_35, substring_i: -3, result: 1, function: 0 }, { s_size: 6, s: s_10_36, substring_i: -4, result: 1, function: 0 }, { s_size: 4, s: s_10_37, substring_i: 0, result: 4, function: 0 }, { s_size: 4, s: s_10_38, substring_i: 0, result: 4, function: 0 }, { s_size: 8, s: s_10_39, substring_i: -1, result: 4, function: 0 }, { s_size: 5, s: s_10_40, substring_i: 0, result: 4, function: 0 }, { s_size: 7, s: s_10_41, substring_i: -1, result: 4, function: 0 }, { s_size: 8, s: s_10_42, substring_i: -2, result: 4, function: 0 }, { s_size: 7, s: s_10_43, substring_i: -3, result: 4, function: 0 }, { s_size: 8, s: s_10_44, substring_i: -4, result: 4, function: 0 }, { s_size: 5, s: s_10_45, substring_i: 0, result: 4, function: 0 }, { s_size: 7, s: s_10_46, substring_i: -1, result: 4, function: 0 }, { s_size: 5, s: s_10_47, substring_i: 0, result: 4, function: 0 }, { s_size: 4, s: s_10_48, substring_i: 0, result: 4, function: 0 }, { s_size: 4, s: s_10_49, substring_i: 0, result: 4, function: 0 }, { s_size: 5, s: s_10_50, substring_i: 0, result: 4, function: 0 }, { s_size: 5, s: s_10_51, substring_i: 0, result: 4, function: 0 }, { s_size: 6, s: s_10_52, substring_i: 0, result: 4, function: 0 }, { s_size: 5, s: s_10_53, substring_i: 0, result: 8, function: 0 }, { s_size: 8, s: s_10_54, substring_i: -1, result: 8, function: 0 }, { s_size: 5, s: s_10_55, substring_i: 0, result: 8, function: 0 }, { s_size: 5, s: s_10_56, substring_i: 0, result: 8, function: 0 }, { s_size: 6, s: s_10_57, substring_i: -1, result: 8, function: 0 }, { s_size: 6, s: s_10_58, substring_i: 0, result: 8, function: 0 }, { s_size: 8, s: s_10_59, substring_i: -1, result: 8, function: 0 }, { s_size: 9, s: s_10_60, substring_i: -2, result: 8, function: 0 }, { s_size: 8, s: s_10_61, substring_i: -3, result: 8, function: 0 }, { s_size: 9, s: s_10_62, substring_i: -4, result: 8, function: 0 }, { s_size: 6, s: s_10_63, substring_i: 0, result: 8, function: 0 }, { s_size: 8, s: s_10_64, substring_i: -1, result: 8, function: 0 }, { s_size: 6, s: s_10_65, substring_i: 0, result: 8, function: 0 }, { s_size: 5, s: s_10_66, substring_i: 0, result: 8, function: 0 }, { s_size: 5, s: s_10_67, substring_i: 0, result: 8, function: 0 }, { s_size: 6, s: s_10_68, substring_i: 0, result: 8, function: 0 }, { s_size: 7, s: s_10_69, substring_i: 0, result: 8, function: 0 }, { s_size: 4, s: s_10_70, substring_i: 0, result: 16, function: 0 }, { s_size: 4, s: s_10_71, substring_i: 0, result: 16, function: 0 }, { s_size: 5, s: s_10_72, substring_i: 0, result: 16, function: 0 }, { s_size: 7, s: s_10_73, substring_i: -1, result: 16, function: 0 }, { s_size: 8, s: s_10_74, substring_i: -2, result: 16, function: 0 }, { s_size: 7, s: s_10_75, substring_i: -3, result: 16, function: 0 }, { s_size: 8, s: s_10_76, substring_i: -4, result: 16, function: 0 }, { s_size: 5, s: s_10_77, substring_i: 0, result: 16, function: 0 }, { s_size: 4, s: s_10_78, substring_i: 0, result: 16, function: 0 }, { s_size: 5, s: s_10_79, substring_i: 0, result: 16, function: 0 }, { s_size: 6, s: s_10_80, substring_i: 0, result: 16, function: 0 }, { s_size: 4, s: s_10_81, substring_i: 0, result: 14, function: 0 }, { s_size: 4, s: s_10_82, substring_i: 0, result: 14, function: 0 }, { s_size: 5, s: s_10_83, substring_i: 0, result: 14, function: 0 }, { s_size: 7, s: s_10_84, substring_i: -1, result: 14, function: 0 }, { s_size: 8, s: s_10_85, substring_i: -2, result: 14, function: 0 }, { s_size: 7, s: s_10_86, substring_i: -3, result: 14, function: 0 }, { s_size: 8, s: s_10_87, substring_i: -4, result: 14, function: 0 }, { s_size: 5, s: s_10_88, substring_i: 0, result: 14, function: 0 }, { s_size: 4, s: s_10_89, substring_i: 0, result: 14, function: 0 }, { s_size: 5, s: s_10_90, substring_i: 0, result: 14, function: 0 }, { s_size: 6, s: s_10_91, substring_i: 0, result: 14, function: 0 }, { s_size: 4, s: s_10_92, substring_i: 0, result: 7, function: 0 }, { s_size: 4, s: s_10_93, substring_i: 0, result: 7, function: 0 }, { s_size: 5, s: s_10_94, substring_i: -1, result: 7, function: 0 }, { s_size: 5, s: s_10_95, substring_i: 0, result: 7, function: 0 }, { s_size: 7, s: s_10_96, substring_i: -1, result: 7, function: 0 }, { s_size: 8, s: s_10_97, substring_i: -2, result: 7, function: 0 }, { s_size: 7, s: s_10_98, substring_i: -3, result: 7, function: 0 }, { s_size: 8, s: s_10_99, substring_i: -4, result: 7, function: 0 }, { s_size: 5, s: s_10_100, substring_i: 0, result: 7, function: 0 }, { s_size: 7, s: s_10_101, substring_i: -1, result: 7, function: 0 }, { s_size: 5, s: s_10_102, substring_i: 0, result: 7, function: 0 }, { s_size: 4, s: s_10_103, substring_i: 0, result: 7, function: 0 }, { s_size: 5, s: s_10_104, substring_i: 0, result: 7, function: 0 }, { s_size: 6, s: s_10_105, substring_i: 0, result: 7, function: 0 }, { s_size: 4, s: s_10_106, substring_i: 0, result: 7, function: 0 }, { s_size: 7, s: s_10_107, substring_i: -1, result: 7, function: 0 }, { s_size: 4, s: s_10_108, substring_i: 0, result: 6, function: 0 }, { s_size: 5, s: s_10_109, substring_i: -1, result: 6, function: 0 }, { s_size: 6, s: s_10_110, substring_i: -2, result: 6, function: 0 }, { s_size: 5, s: s_10_111, substring_i: -3, result: 6, function: 0 }, { s_size: 6, s: s_10_112, substring_i: -4, result: 6, function: 0 }, { s_size: 6, s: s_10_113, substring_i: 0, result: 5, function: 0 }, { s_size: 6, s: s_10_114, substring_i: 0, result: 5, function: 0 }, { s_size: 10, s: s_10_115, substring_i: -1, result: 5, function: 0 }, { s_size: 7, s: s_10_116, substring_i: -2, result: 5, function: 0 }, { s_size: 7, s: s_10_117, substring_i: 0, result: 5, function: 0 }, { s_size: 9, s: s_10_118, substring_i: -1, result: 5, function: 0 }, { s_size: 10, s: s_10_119, substring_i: -2, result: 5, function: 0 }, { s_size: 9, s: s_10_120, substring_i: -3, result: 5, function: 0 }, { s_size: 10, s: s_10_121, substring_i: -4, result: 5, function: 0 }, { s_size: 7, s: s_10_122, substring_i: 0, result: 5, function: 0 }, { s_size: 9, s: s_10_123, substring_i: -1, result: 5, function: 0 }, { s_size: 7, s: s_10_124, substring_i: 0, result: 5, function: 0 }, { s_size: 6, s: s_10_125, substring_i: 0, result: 5, function: 0 }, { s_size: 7, s: s_10_126, substring_i: 0, result: 5, function: 0 }, { s_size: 8, s: s_10_127, substring_i: 0, result: 5, function: 0 }, { s_size: 6, s: s_10_128, substring_i: 0, result: 5, function: 0 }, { s_size: 9, s: s_10_129, substring_i: -1, result: 5, function: 0 }, { s_size: 6, s: s_10_130, substring_i: 0, result: 13, function: 0 }, { s_size: 9, s: s_10_131, substring_i: -1, result: 13, function: 0 }, { s_size: 6, s: s_10_132, substring_i: 0, result: 13, function: 0 }, { s_size: 6, s: s_10_133, substring_i: 0, result: 13, function: 0 }, { s_size: 7, s: s_10_134, substring_i: -1, result: 13, function: 0 }, { s_size: 7, s: s_10_135, substring_i: 0, result: 13, function: 0 }, { s_size: 9, s: s_10_136, substring_i: -1, result: 13, function: 0 }, { s_size: 10, s: s_10_137, substring_i: -2, result: 13, function: 0 }, { s_size: 9, s: s_10_138, substring_i: -3, result: 13, function: 0 }, { s_size: 10, s: s_10_139, substring_i: -4, result: 13, function: 0 }, { s_size: 7, s: s_10_140, substring_i: 0, result: 13, function: 0 }, { s_size: 9, s: s_10_141, substring_i: -1, result: 13, function: 0 }, { s_size: 7, s: s_10_142, substring_i: 0, result: 13, function: 0 }, { s_size: 6, s: s_10_143, substring_i: 0, result: 13, function: 0 }, { s_size: 6, s: s_10_144, substring_i: 0, result: 13, function: 0 }, { s_size: 7, s: s_10_145, substring_i: 0, result: 13, function: 0 }, { s_size: 8, s: s_10_146, substring_i: 0, result: 13, function: 0 }, { s_size: 5, s: s_10_147, substring_i: 0, result: 18, function: 0 }, { s_size: 5, s: s_10_148, substring_i: 0, result: 18, function: 0 }, { s_size: 6, s: s_10_149, substring_i: 0, result: 18, function: 0 }, { s_size: 8, s: s_10_150, substring_i: -1, result: 18, function: 0 }, { s_size: 9, s: s_10_151, substring_i: -2, result: 18, function: 0 }, { s_size: 8, s: s_10_152, substring_i: -3, result: 18, function: 0 }, { s_size: 9, s: s_10_153, substring_i: -4, result: 18, function: 0 }, { s_size: 6, s: s_10_154, substring_i: 0, result: 18, function: 0 }, { s_size: 5, s: s_10_155, substring_i: 0, result: 18, function: 0 }, { s_size: 6, s: s_10_156, substring_i: 0, result: 18, function: 0 }, { s_size: 7, s: s_10_157, substring_i: 0, result: 18, function: 0 }, { s_size: 7, s: s_10_158, substring_i: 0, result: 18, function: 0 }, { s_size: 9, s: s_10_159, substring_i: -1, result: 18, function: 0 }, { s_size: 5, s: s_10_160, substring_i: 0, result: 18, function: 0 }, { s_size: 8, s: s_10_161, substring_i: -1, result: 18, function: 0 }, { s_size: 6, s: s_10_162, substring_i: 0, result: 18, function: 0 }, { s_size: 5, s: s_10_163, substring_i: 0, result: 15, function: 0 }, { s_size: 5, s: s_10_164, substring_i: 0, result: 15, function: 0 }, { s_size: 6, s: s_10_165, substring_i: 0, result: 15, function: 0 }, { s_size: 8, s: s_10_166, substring_i: -1, result: 15, function: 0 }, { s_size: 9, s: s_10_167, substring_i: -2, result: 15, function: 0 }, { s_size: 8, s: s_10_168, substring_i: -3, result: 15, function: 0 }, { s_size: 9, s: s_10_169, substring_i: -4, result: 15, function: 0 }, { s_size: 6, s: s_10_170, substring_i: 0, result: 15, function: 0 }, { s_size: 5, s: s_10_171, substring_i: 0, result: 15, function: 0 }, { s_size: 6, s: s_10_172, substring_i: 0, result: 15, function: 0 }, { s_size: 7, s: s_10_173, substring_i: 0, result: 15, function: 0 }, { s_size: 4, s: s_10_174, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_10_175, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_10_176, substring_i: -1, result: 2, function: 0 }, { s_size: 8, s: s_10_177, substring_i: -1, result: 2, function: 0 }, { s_size: 5, s: s_10_178, substring_i: -3, result: 2, function: 0 }, { s_size: 5, s: s_10_179, substring_i: 0, result: 2, function: 0 }, { s_size: 7, s: s_10_180, substring_i: -1, result: 2, function: 0 }, { s_size: 8, s: s_10_181, substring_i: -2, result: 2, function: 0 }, { s_size: 7, s: s_10_182, substring_i: -3, result: 2, function: 0 }, { s_size: 8, s: s_10_183, substring_i: -4, result: 2, function: 0 }, { s_size: 5, s: s_10_184, substring_i: 0, result: 2, function: 0 }, { s_size: 7, s: s_10_185, substring_i: -1, result: 2, function: 0 }, { s_size: 5, s: s_10_186, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_10_187, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_10_188, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_10_189, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_10_190, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_10_191, substring_i: -1, result: 2, function: 0 }, { s_size: 5, s: s_10_192, substring_i: -2, result: 2, function: 0 }, { s_size: 4, s: s_10_193, substring_i: -3, result: 2, function: 0 }, { s_size: 5, s: s_10_194, substring_i: -4, result: 2, function: 0 }, { s_size: 4, s: s_10_195, substring_i: 0, result: 9, function: 0 }, { s_size: 5, s: s_10_196, substring_i: -1, result: 9, function: 0 }, { s_size: 6, s: s_10_197, substring_i: -2, result: 9, function: 0 }, { s_size: 5, s: s_10_198, substring_i: -3, result: 9, function: 0 }, { s_size: 6, s: s_10_199, substring_i: -4, result: 9, function: 0 }, { s_size: 6, s: s_10_200, substring_i: 0, result: 9, function: 0 }, { s_size: 6, s: s_10_201, substring_i: 0, result: 9, function: 0 }, { s_size: 10, s: s_10_202, substring_i: -1, result: 9, function: 0 }, { s_size: 7, s: s_10_203, substring_i: -2, result: 9, function: 0 }, { s_size: 7, s: s_10_204, substring_i: 0, result: 9, function: 0 }, { s_size: 9, s: s_10_205, substring_i: -1, result: 9, function: 0 }, { s_size: 10, s: s_10_206, substring_i: -2, result: 9, function: 0 }, { s_size: 9, s: s_10_207, substring_i: -3, result: 9, function: 0 }, { s_size: 10, s: s_10_208, substring_i: -4, result: 9, function: 0 }, { s_size: 7, s: s_10_209, substring_i: 0, result: 9, function: 0 }, { s_size: 9, s: s_10_210, substring_i: -1, result: 9, function: 0 }, { s_size: 7, s: s_10_211, substring_i: 0, result: 9, function: 0 }, { s_size: 6, s: s_10_212, substring_i: 0, result: 9, function: 0 }, { s_size: 7, s: s_10_213, substring_i: 0, result: 9, function: 0 }, { s_size: 8, s: s_10_214, substring_i: 0, result: 9, function: 0 }, { s_size: 6, s: s_10_215, substring_i: 0, result: 9, function: 0 }, { s_size: 9, s: s_10_216, substring_i: -1, result: 9, function: 0 }, { s_size: 4, s: s_10_217, substring_i: 0, result: 17, function: 0 }, { s_size: 4, s: s_10_218, substring_i: 0, result: 17, function: 0 }, { s_size: 5, s: s_10_219, substring_i: 0, result: 17, function: 0 }, { s_size: 7, s: s_10_220, substring_i: -1, result: 17, function: 0 }, { s_size: 8, s: s_10_221, substring_i: -2, result: 17, function: 0 }, { s_size: 7, s: s_10_222, substring_i: -3, result: 17, function: 0 }, { s_size: 8, s: s_10_223, substring_i: -4, result: 17, function: 0 }, { s_size: 5, s: s_10_224, substring_i: 0, result: 17, function: 0 }, { s_size: 4, s: s_10_225, substring_i: 0, result: 17, function: 0 }, { s_size: 5, s: s_10_226, substring_i: 0, result: 17, function: 0 }, { s_size: 6, s: s_10_227, substring_i: 0, result: 17, function: 0 }, { s_size: 6, s: s_10_228, substring_i: 0, result: 17, function: 0 }, { s_size: 8, s: s_10_229, substring_i: -1, result: 17, function: 0 }, { s_size: 4, s: s_10_230, substring_i: 0, result: 17, function: 0 }, { s_size: 7, s: s_10_231, substring_i: -1, result: 17, function: 0 }, { s_size: 5, s: s_10_232, substring_i: 0, result: 17, function: 0 }, { s_size: 4, s: s_10_233, substring_i: 0, result: 10, function: 0 }, { s_size: 4, s: s_10_234, substring_i: 0, result: 10, function: 0 }, { s_size: 5, s: s_10_235, substring_i: -1, result: 10, function: 0 }, { s_size: 5, s: s_10_236, substring_i: 0, result: 10, function: 0 }, { s_size: 7, s: s_10_237, substring_i: -1, result: 10, function: 0 }, { s_size: 8, s: s_10_238, substring_i: -2, result: 10, function: 0 }, { s_size: 7, s: s_10_239, substring_i: -3, result: 10, function: 0 }, { s_size: 8, s: s_10_240, substring_i: -4, result: 10, function: 0 }, { s_size: 5, s: s_10_241, substring_i: 0, result: 10, function: 0 }, { s_size: 7, s: s_10_242, substring_i: -1, result: 10, function: 0 }, { s_size: 5, s: s_10_243, substring_i: 0, result: 10, function: 0 }, { s_size: 4, s: s_10_244, substring_i: 0, result: 10, function: 0 }, { s_size: 5, s: s_10_245, substring_i: 0, result: 10, function: 0 }, { s_size: 6, s: s_10_246, substring_i: 0, result: 10, function: 0 }, { s_size: 4, s: s_10_247, substring_i: 0, result: 10, function: 0 }, { s_size: 7, s: s_10_248, substring_i: -1, result: 10, function: 0 }, { s_size: 4, s: s_10_249, substring_i: 0, result: 10, function: 0 }, { s_size: 5, s: s_10_250, substring_i: -1, result: 10, function: 0 }, { s_size: 6, s: s_10_251, substring_i: -2, result: 10, function: 0 }, { s_size: 5, s: s_10_252, substring_i: -3, result: 10, function: 0 }, { s_size: 6, s: s_10_253, substring_i: -4, result: 10, function: 0 }, { s_size: 4, s: s_10_254, substring_i: 0, result: 3, function: 0 }, { s_size: 7, s: s_10_255, substring_i: -1, result: 3, function: 0 }, { s_size: 4, s: s_10_256, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_10_257, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_10_258, substring_i: -1, result: 3, function: 0 }, { s_size: 5, s: s_10_259, substring_i: 0, result: 3, function: 0 }, { s_size: 7, s: s_10_260, substring_i: -1, result: 3, function: 0 }, { s_size: 8, s: s_10_261, substring_i: -2, result: 3, function: 0 }, { s_size: 7, s: s_10_262, substring_i: -3, result: 3, function: 0 }, { s_size: 8, s: s_10_263, substring_i: -4, result: 3, function: 0 }, { s_size: 5, s: s_10_264, substring_i: 0, result: 3, function: 0 }, { s_size: 7, s: s_10_265, substring_i: -1, result: 3, function: 0 }, { s_size: 5, s: s_10_266, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_10_267, substring_i: 0, result: 3, function: 0 }, { s_size: 7, s: s_10_268, substring_i: 0, result: 3, function: 0 }, { s_size: 6, s: s_10_269, substring_i: 0, result: 3, function: 0 }, { s_size: 7, s: s_10_270, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_10_271, substring_i: 0, result: 3, function: 0 }, { s_size: 6, s: s_10_272, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_10_273, substring_i: 0, result: 11, function: 0 }, { s_size: 5, s: s_10_274, substring_i: 0, result: 11, function: 0 }, { s_size: 6, s: s_10_275, substring_i: -1, result: 11, function: 0 }, { s_size: 9, s: s_10_276, substring_i: -1, result: 11, function: 0 }, { s_size: 6, s: s_10_277, substring_i: -3, result: 11, function: 0 }, { s_size: 6, s: s_10_278, substring_i: 0, result: 11, function: 0 }, { s_size: 8, s: s_10_279, substring_i: -1, result: 11, function: 0 }, { s_size: 9, s: s_10_280, substring_i: -2, result: 11, function: 0 }, { s_size: 8, s: s_10_281, substring_i: -3, result: 11, function: 0 }, { s_size: 9, s: s_10_282, substring_i: -4, result: 11, function: 0 }, { s_size: 6, s: s_10_283, substring_i: 0, result: 11, function: 0 }, { s_size: 8, s: s_10_284, substring_i: -1, result: 11, function: 0 }, { s_size: 6, s: s_10_285, substring_i: 0, result: 11, function: 0 }, { s_size: 5, s: s_10_286, substring_i: 0, result: 11, function: 0 }, { s_size: 5, s: s_10_287, substring_i: 0, result: 11, function: 0 }, { s_size: 6, s: s_10_288, substring_i: 0, result: 11, function: 0 }, { s_size: 7, s: s_10_289, substring_i: 0, result: 11, function: 0 }]);
export const g_V1: Ptr = byteArray([17, 65, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 8, 0, 48, 8], 20);
export const g_RV: Ptr = byteArray([17, 65, 16], 3);
export const g_KI: Ptr = byteArray([117, 66, 6, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128, 0, 0, 0, 16], 36);
export const g_GI: Ptr = byteArray([21, 123, 243, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 8, 0, 48, 8], 20);

export function r_mark_regions(z: SN_env): number {
  (z as any as SN_local).i_p1 = z.l;
  {
    const ret: number = out_grouping_U(z, g_V1, 97, 252, 1);
    if (ret < 0) {
      return 0;
    }
    z.c += ret;
  }
  {
    const ret: number = in_grouping_U(z, g_V1, 97, 252, 1);
    if (ret < 0) {
      return 0;
    }
    z.c += ret;
  }
  (z as any as SN_local).i_p1 = z.c;
  return 1;
}

export function r_emphasis(z: SN_env): number {
  let v_4: number = 0;
  let among_var: number = 0;
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    z.ket = z.c;
    if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 105) {
      z.lb = v_1;
      return 0;
    }
    among_var = find_among_b(z, firstOf(a_0), 2, null);
    if (among_var === 0) {
      z.lb = v_1;
      return 0;
    }
    z.bra = z.c;
    z.lb = v_1;
  }
  {
    const v_2: number = z.l - z.c;
    {
      const ret: number = skip_b_utf8(z.p, z.c, z.lb, 4);
      if (ret < 0) {
        return 0;
      }
      z.c = ret;
    }
    z.c = z.l - v_2;
  }
  switch (among_var) {
    case 1:
      {
        const v_3: number = z.l - z.c;
        if (in_grouping_b_U(z, g_GI, 97, 252, 0)) {
          return 0;
        }
        z.c = z.l - v_3;
        {
          lab0: {
            v_4 = z.l - z.c;
            {
              const ret: number = r_LONGV(z);
              if (ret === 0) {
                break lab0;
              }
              if (ret < 0) {
                return ret;
              }
            }
            return 0;
          }
          z.c = z.l - v_4;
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
      if (in_grouping_b_U(z, g_KI, 98, 382, 0)) {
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

export function r_verb(z: SN_env): number {
  let among_var: number = 0;
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    z.ket = z.c;
    if (z.c <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (540726 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
      z.lb = v_1;
      return 0;
    }
    among_var = find_among_b(z, firstOf(a_1), 21, null);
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
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 1, s_0);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      if (in_grouping_b_U(z, g_V1, 97, 252, 0)) {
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

export function r_LONGV(z: SN_env): number {
  return +(find_among_b(z, firstOf(a_2), 9, null) !== 0);
}

export function r_i_plural(z: SN_env): number {
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    z.ket = z.c;
    if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 105 /* 'i' */) {
      z.lb = v_1;
      return 0;
    }
    z.c--;
    z.bra = z.c;
    z.lb = v_1;
  }
  if (in_grouping_b_U(z, g_RV, 97, 117, 0)) {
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

export function r_special_noun_endings(z: SN_env): number {
  let among_var: number = 0;
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    z.ket = z.c;
    if (z.c - 3 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (1049120 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
      z.lb = v_1;
      return 0;
    }
    among_var = find_among_b(z, firstOf(a_3), 12, null);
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
        const ret: number = slice_from_s(z, 4, s_1);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 4, s_2);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      {
        const ret: number = slice_from_s(z, 4, s_3);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_case_ending(z: SN_env): number {
  let v_2: number = 0;
  let among_var: number = 0;
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    z.ket = z.c;
    if (z.c <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (1576994 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
      z.lb = v_1;
      return 0;
    }
    among_var = find_among_b(z, firstOf(a_4), 10, null);
    if (among_var === 0) {
      z.lb = v_1;
      return 0;
    }
    z.bra = z.c;
    z.lb = v_1;
  }
  switch (among_var) {
    case 1:
      do {
        lab0: {
          v_2 = z.l - z.c;
          if (in_grouping_b_U(z, g_RV, 97, 117, 0)) {
            break lab0;
          }
          break;
        }
        z.c = z.l - v_2;
        {
          const ret: number = r_LONGV(z);
          if (ret <= 0) {
            return ret;
          }
        }
      } while (false);
      break;
    case 2:
      {
        const v_3: number = z.l - z.c;
        {
          const ret: number = skip_b_utf8(z.p, z.c, z.lb, 4);
          if (ret < 0) {
            return 0;
          }
          z.c = ret;
        }
        z.c = z.l - v_3;
      }
      break;
  }
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_plural_three_first_cases(z: SN_env): number {
  let v_2: number = 0;
  let v_3: number = 0;
  let v_5: number = 0;
  let among_var: number = 0;
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    z.ket = z.c;
    if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 100 && z.p.$u8(z.c - 1) !== 101) {
      z.lb = v_1;
      return 0;
    }
    among_var = find_among_b(z, firstOf(a_6), 7, null);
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
        const ret: number = slice_from_s(z, 3, s_4);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        lab0: {
          v_2 = z.l - z.c;
          {
            const ret: number = r_LONGV(z);
            if (ret === 0) {
              break lab0;
            }
            if (ret < 0) {
              return ret;
            }
          }
          return 0;
        }
        z.c = z.l - v_2;
      }
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      do {
        lab1: {
          v_3 = z.l - z.c;
          {
            const v_4: number = z.l - z.c;
            {
              const ret: number = skip_b_utf8(z.p, z.c, z.lb, 4);
              if (ret < 0) {
                break lab1;
              }
              z.c = ret;
            }
            z.c = z.l - v_4;
          }
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 115 && z.p.$u8(z.c - 1) !== 116) {
            among_var = 2;
          } else {
            among_var = find_among_b(z, firstOf(a_5), 5, null);
          }
          switch (among_var) {
            case 1:
              {
                const ret: number = slice_from_s(z, 1, s_5);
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
          break;
        }
        z.c = z.l - v_3;
        {
          const ret: number = slice_from_s(z, 1, s_6);
          if (ret < 0) {
            return ret;
          }
        }
      } while (false);
      break;
    case 4:
      do {
        lab2: {
          v_5 = z.l - z.c;
          if (in_grouping_b_U(z, g_RV, 97, 117, 0)) {
            break lab2;
          }
          break;
        }
        z.c = z.l - v_5;
        {
          const ret: number = r_LONGV(z);
          if (ret <= 0) {
            return ret;
          }
        }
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

export function r_nu(z: SN_env): number {
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    z.ket = z.c;
    if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 97 && z.p.$u8(z.c - 1) !== 117) {
      z.lb = v_1;
      return 0;
    }
    if (find_among_b(z, firstOf(a_7), 4, null) === 0) {
      z.lb = v_1;
      return 0;
    }
    z.bra = z.c;
    z.lb = v_1;
  }
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_undouble_kpt(z: SN_env): number {
  let among_var: number = 0;
  if (in_grouping_b_U(z, g_V1, 97, 252, 0)) {
    return 0;
  }
  if ((z as any as SN_local).i_p1 > z.c) {
    return 0;
  }
  z.ket = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (1116160 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_8), 3, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
      {
        const ret: number = slice_from_s(z, 1, s_7);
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

export function r_degrees(z: SN_env): number {
  let among_var: number = 0;
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    z.ket = z.c;
    if (z.c <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (8706 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
      z.lb = v_1;
      return 0;
    }
    among_var = find_among_b(z, firstOf(a_9), 3, null);
    if (among_var === 0) {
      z.lb = v_1;
      return 0;
    }
    z.bra = z.c;
    z.lb = v_1;
  }
  switch (among_var) {
    case 1:
      if (in_grouping_b_U(z, g_RV, 97, 117, 0)) {
        return 0;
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
  }
  return 1;
}

export function r_substantive(z: SN_env): number {
  {
    const v_1: number = z.l - z.c;
    {
      const ret: number = r_special_noun_endings(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_1;
  }
  {
    const v_2: number = z.l - z.c;
    {
      const ret: number = r_case_ending(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_2;
  }
  {
    const v_3: number = z.l - z.c;
    {
      const ret: number = r_plural_three_first_cases(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_3;
  }
  {
    const v_4: number = z.l - z.c;
    {
      const ret: number = r_degrees(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_4;
  }
  {
    const v_5: number = z.l - z.c;
    {
      const ret: number = r_i_plural(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_5;
  }
  {
    const v_6: number = z.l - z.c;
    {
      const ret: number = r_nu(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_6;
  }
  return 1;
}

export function r_verb_exceptions(z: SN_env): number {
  let among_var: number = 0;
  z.bra = z.c;
  among_var = find_among(z, firstOf(a_10), 290, null);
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
        const ret: number = slice_from_s(z, 3, s_10);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 3, s_11);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      {
        const ret: number = slice_from_s(z, 5, s_12);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
      {
        const ret: number = slice_from_s(z, 5, s_13);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 5:
      {
        const ret: number = slice_from_s(z, 5, s_14);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 6:
      {
        const ret: number = slice_from_s(z, 4, s_15);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 7:
      {
        const ret: number = slice_from_s(z, 3, s_16);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 8:
      {
        const ret: number = slice_from_s(z, 6, s_17);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 9:
      {
        const ret: number = slice_from_s(z, 5, s_18);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 10:
      {
        const ret: number = slice_from_s(z, 3, s_19);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 11:
      {
        const ret: number = slice_from_s(z, 6, s_20);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 12:
      {
        const ret: number = slice_from_s(z, 7, s_21);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 13:
      {
        const ret: number = slice_from_s(z, 7, s_22);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 14:
      {
        const ret: number = slice_from_s(z, 4, s_23);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 15:
      {
        const ret: number = slice_from_s(z, 5, s_24);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 16:
      {
        const ret: number = slice_from_s(z, 4, s_25);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 17:
      {
        const ret: number = slice_from_s(z, 4, s_26);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 18:
      {
        const ret: number = slice_from_s(z, 5, s_27);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function estonian_UTF_8_stem(z: SN_env): number {
  let v_1: number = 0;
  let v_5: number = 0;
  {
    lab0: {
      v_1 = z.c;
      {
        const ret: number = r_verb_exceptions(z);
        if (ret === 0) {
          break lab0;
        }
        if (ret < 0) {
          return ret;
        }
      }
      return 0;
    }
    z.c = v_1;
  }
  {
    const v_2: number = z.c;
    {
      const ret: number = r_mark_regions(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_2;
  }
  z.lb = z.c;
  z.c = z.l;
  {
    const v_3: number = z.l - z.c;
    {
      const ret: number = r_emphasis(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_3;
  }
  {
    const v_4: number = z.l - z.c;
    do {
      lab2: {
        v_5 = z.l - z.c;
        {
          const ret: number = r_verb(z);
          if (ret === 0) {
            break lab2;
          }
          if (ret < 0) {
            return ret;
          }
        }
        break;
      }
      z.c = z.l - v_5;
      {
        const ret: number = r_substantive(z);
        if (ret < 0) {
          return ret;
        }
      }
    } while (false);
    z.c = z.l - v_4;
  }
  {
    const v_6: number = z.l - z.c;
    {
      const ret: number = r_undouble_kpt(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_6;
  }
  z.c = z.lb;
  return 1;
}

export function estonian_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).i_p1 = 0;
  }
  return z;
}

export function estonian_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
