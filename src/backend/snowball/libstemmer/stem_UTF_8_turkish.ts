// Generated from turkish.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { eq_s_b, find_among_b, in_grouping_b_U, out_grouping_U, out_grouping_b_U, skip_b_utf8, skip_utf8, slice_del, slice_from_s } from './utilities.ts';
import { SN_env } from '../../../include/snowball/libstemmer/api.ts';
import { among } from '../../../include/snowball/libstemmer/snowball_runtime.ts';
import { Layout, Ptr, bare, byteArray, elemAt, firstOf, sizeof, structArray } from '../../../runtime/c.ts';

export class SN_local extends bare(SN_env) {
  b_continue_stemming_noun_suffixes: number = 0;
  constructor() { super(); this.p$v = null; this.p$p = null; this.c = 0; this.l = 0; this.lb = 0; this.bra = 0; this.ket = 0; this.af = 0; }
  $copy(s: any): void { super.$copy(s); this.b_continue_stemming_noun_suffixes = s.b_continue_stemming_noun_suffixes; }
  $clear(): void { super.$clear(); this.b_continue_stemming_noun_suffixes = 0; }
  static at(p: SN_local, i: number): SN_local { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["b_continue_stemming_noun_suffixes", 32, "u8", 0]];
}

export const s_0: Ptr = byteArray([0xc4, 0xb1], 2);
export const s_1: Ptr = byteArray([0xc3, 0xb6], 2);
export const s_2: Ptr = byteArray([0xc3, 0xbc], 2);
export const s_3: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */], 2);
export const s_4: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 110 /* 'n' */], 3);
export const s_5: Ptr = byteArray([112 /* 'p' */], 1);
export const s_6: Ptr = byteArray([0xc3, 0xa7], 2);
export const s_7: Ptr = byteArray([116 /* 't' */], 1);
export const s_8: Ptr = byteArray([107 /* 'k' */], 1);
export const s_9: Ptr = byteArray([0xc4, 0xb1], 2);
export const s_10: Ptr = byteArray([0xc4, 0xb1], 2);
export const s_11: Ptr = byteArray([105 /* 'i' */], 1);
export const s_12: Ptr = byteArray([117 /* 'u' */], 1);
export const s_13: Ptr = byteArray([0xc3, 0xb6], 2);
export const s_14: Ptr = byteArray([0xc3, 0xbc], 2);
export const s_15: Ptr = byteArray([0xc3, 0xbc], 2);
export const s_16: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */], 2);
export const s_17: Ptr = byteArray([115 /* 's' */, 111 /* 'o' */, 121 /* 'y' */], 3);
export const s_0_0: Ptr = byteArray([109 /* 'm' */], 1);
export const s_0_1: Ptr = byteArray([110 /* 'n' */], 1);
export const s_0_2: Ptr = byteArray([109 /* 'm' */, 105 /* 'i' */, 122 /* 'z' */], 3);
export const s_0_3: Ptr = byteArray([110 /* 'n' */, 105 /* 'i' */, 122 /* 'z' */], 3);
export const s_0_4: Ptr = byteArray([109 /* 'm' */, 117 /* 'u' */, 122 /* 'z' */], 3);
export const s_0_5: Ptr = byteArray([110 /* 'n' */, 117 /* 'u' */, 122 /* 'z' */], 3);
export const s_0_6: Ptr = byteArray([109 /* 'm' */, 0xc4, 0xb1, 122 /* 'z' */], 4);
export const s_0_7: Ptr = byteArray([110 /* 'n' */, 0xc4, 0xb1, 122 /* 'z' */], 4);
export const s_0_8: Ptr = byteArray([109 /* 'm' */, 0xc3, 0xbc, 122 /* 'z' */], 4);
export const s_0_9: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xbc, 122 /* 'z' */], 4);
export const a_0: among[] = structArray(among, 10, [{ s_size: 1, s: s_0_0, substring_i: 0, result: -1, function: 0 }, { s_size: 1, s: s_0_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_3, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_4, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_5, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_0_6, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_0_7, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_0_8, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_0_9, substring_i: 0, result: -1, function: 0 }]);
export const s_1_0: Ptr = byteArray([108 /* 'l' */, 101 /* 'e' */, 114 /* 'r' */, 105 /* 'i' */], 4);
export const s_1_1: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 114 /* 'r' */, 0xc4, 0xb1], 5);
export const a_1: among[] = structArray(among, 2, [{ s_size: 4, s: s_1_0, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_1_1, substring_i: 0, result: -1, function: 0 }]);
export const s_2_0: Ptr = byteArray([110 /* 'n' */, 105 /* 'i' */], 2);
export const s_2_1: Ptr = byteArray([110 /* 'n' */, 117 /* 'u' */], 2);
export const s_2_2: Ptr = byteArray([110 /* 'n' */, 0xc4, 0xb1], 3);
export const s_2_3: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xbc], 3);
export const a_2: among[] = structArray(among, 4, [{ s_size: 2, s: s_2_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_2_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_2_3, substring_i: 0, result: -1, function: 0 }]);
export const s_3_0: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */], 2);
export const s_3_1: Ptr = byteArray([117 /* 'u' */, 110 /* 'n' */], 2);
export const s_3_2: Ptr = byteArray([0xc4, 0xb1, 110 /* 'n' */], 3);
export const s_3_3: Ptr = byteArray([0xc3, 0xbc, 110 /* 'n' */], 3);
export const a_3: among[] = structArray(among, 4, [{ s_size: 2, s: s_3_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_3_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_3_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_3_3, substring_i: 0, result: -1, function: 0 }]);
export const s_5_0: Ptr = byteArray([110 /* 'n' */, 97 /* 'a' */], 2);
export const s_5_1: Ptr = byteArray([110 /* 'n' */, 101 /* 'e' */], 2);
export const a_5: among[] = structArray(among, 2, [{ s_size: 2, s: s_5_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_5_1, substring_i: 0, result: -1, function: 0 }]);
export const s_6_0: Ptr = byteArray([100 /* 'd' */, 97 /* 'a' */], 2);
export const s_6_1: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */], 2);
export const s_6_2: Ptr = byteArray([100 /* 'd' */, 101 /* 'e' */], 2);
export const s_6_3: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */], 2);
export const a_6: among[] = structArray(among, 4, [{ s_size: 2, s: s_6_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_6_1, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_6_2, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_6_3, substring_i: 0, result: -1, function: 0 }]);
export const s_7_0: Ptr = byteArray([110 /* 'n' */, 100 /* 'd' */, 97 /* 'a' */], 3);
export const s_7_1: Ptr = byteArray([110 /* 'n' */, 100 /* 'd' */, 101 /* 'e' */], 3);
export const a_7: among[] = structArray(among, 2, [{ s_size: 3, s: s_7_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_7_1, substring_i: 0, result: -1, function: 0 }]);
export const s_8_0: Ptr = byteArray([100 /* 'd' */, 97 /* 'a' */, 110 /* 'n' */], 3);
export const s_8_1: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 110 /* 'n' */], 3);
export const s_8_2: Ptr = byteArray([100 /* 'd' */, 101 /* 'e' */, 110 /* 'n' */], 3);
export const s_8_3: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 110 /* 'n' */], 3);
export const a_8: among[] = structArray(among, 4, [{ s_size: 3, s: s_8_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_8_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_8_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_8_3, substring_i: 0, result: -1, function: 0 }]);
export const s_9_0: Ptr = byteArray([110 /* 'n' */, 100 /* 'd' */, 97 /* 'a' */, 110 /* 'n' */], 4);
export const s_9_1: Ptr = byteArray([110 /* 'n' */, 100 /* 'd' */, 101 /* 'e' */, 110 /* 'n' */], 4);
export const a_9: among[] = structArray(among, 2, [{ s_size: 4, s: s_9_0, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_9_1, substring_i: 0, result: -1, function: 0 }]);
export const s_10_0: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */], 2);
export const s_10_1: Ptr = byteArray([108 /* 'l' */, 101 /* 'e' */], 2);
export const a_10: among[] = structArray(among, 2, [{ s_size: 2, s: s_10_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_10_1, substring_i: 0, result: -1, function: 0 }]);
export const s_11_0: Ptr = byteArray([99 /* 'c' */, 97 /* 'a' */], 2);
export const s_11_1: Ptr = byteArray([99 /* 'c' */, 101 /* 'e' */], 2);
export const a_11: among[] = structArray(among, 2, [{ s_size: 2, s: s_11_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_11_1, substring_i: 0, result: -1, function: 0 }]);
export const s_12_0: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */], 2);
export const s_12_1: Ptr = byteArray([117 /* 'u' */, 109 /* 'm' */], 2);
export const s_12_2: Ptr = byteArray([0xc4, 0xb1, 109 /* 'm' */], 3);
export const s_12_3: Ptr = byteArray([0xc3, 0xbc, 109 /* 'm' */], 3);
export const a_12: among[] = structArray(among, 4, [{ s_size: 2, s: s_12_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_12_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_12_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_12_3, substring_i: 0, result: -1, function: 0 }]);
export const s_13_0: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */], 3);
export const s_13_1: Ptr = byteArray([115 /* 's' */, 117 /* 'u' */, 110 /* 'n' */], 3);
export const s_13_2: Ptr = byteArray([115 /* 's' */, 0xc4, 0xb1, 110 /* 'n' */], 4);
export const s_13_3: Ptr = byteArray([115 /* 's' */, 0xc3, 0xbc, 110 /* 'n' */], 4);
export const a_13: among[] = structArray(among, 4, [{ s_size: 3, s: s_13_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_13_1, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_13_2, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_13_3, substring_i: 0, result: -1, function: 0 }]);
export const s_14_0: Ptr = byteArray([105 /* 'i' */, 122 /* 'z' */], 2);
export const s_14_1: Ptr = byteArray([117 /* 'u' */, 122 /* 'z' */], 2);
export const s_14_2: Ptr = byteArray([0xc4, 0xb1, 122 /* 'z' */], 3);
export const s_14_3: Ptr = byteArray([0xc3, 0xbc, 122 /* 'z' */], 3);
export const a_14: among[] = structArray(among, 4, [{ s_size: 2, s: s_14_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_14_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_14_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_14_3, substring_i: 0, result: -1, function: 0 }]);
export const s_15_0: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */, 105 /* 'i' */, 122 /* 'z' */], 5);
export const s_15_1: Ptr = byteArray([115 /* 's' */, 117 /* 'u' */, 110 /* 'n' */, 117 /* 'u' */, 122 /* 'z' */], 5);
export const s_15_2: Ptr = byteArray([115 /* 's' */, 0xc4, 0xb1, 110 /* 'n' */, 0xc4, 0xb1, 122 /* 'z' */], 7);
export const s_15_3: Ptr = byteArray([115 /* 's' */, 0xc3, 0xbc, 110 /* 'n' */, 0xc3, 0xbc, 122 /* 'z' */], 7);
export const a_15: among[] = structArray(among, 4, [{ s_size: 5, s: s_15_0, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_15_1, substring_i: 0, result: -1, function: 0 }, { s_size: 7, s: s_15_2, substring_i: 0, result: -1, function: 0 }, { s_size: 7, s: s_15_3, substring_i: 0, result: -1, function: 0 }]);
export const s_16_0: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 114 /* 'r' */], 3);
export const s_16_1: Ptr = byteArray([108 /* 'l' */, 101 /* 'e' */, 114 /* 'r' */], 3);
export const a_16: among[] = structArray(among, 2, [{ s_size: 3, s: s_16_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_16_1, substring_i: 0, result: -1, function: 0 }]);
export const s_17_0: Ptr = byteArray([110 /* 'n' */, 105 /* 'i' */, 122 /* 'z' */], 3);
export const s_17_1: Ptr = byteArray([110 /* 'n' */, 117 /* 'u' */, 122 /* 'z' */], 3);
export const s_17_2: Ptr = byteArray([110 /* 'n' */, 0xc4, 0xb1, 122 /* 'z' */], 4);
export const s_17_3: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xbc, 122 /* 'z' */], 4);
export const a_17: among[] = structArray(among, 4, [{ s_size: 3, s: s_17_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_17_1, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_17_2, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_17_3, substring_i: 0, result: -1, function: 0 }]);
export const s_18_0: Ptr = byteArray([100 /* 'd' */, 105 /* 'i' */, 114 /* 'r' */], 3);
export const s_18_1: Ptr = byteArray([116 /* 't' */, 105 /* 'i' */, 114 /* 'r' */], 3);
export const s_18_2: Ptr = byteArray([100 /* 'd' */, 117 /* 'u' */, 114 /* 'r' */], 3);
export const s_18_3: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 114 /* 'r' */], 3);
export const s_18_4: Ptr = byteArray([100 /* 'd' */, 0xc4, 0xb1, 114 /* 'r' */], 4);
export const s_18_5: Ptr = byteArray([116 /* 't' */, 0xc4, 0xb1, 114 /* 'r' */], 4);
export const s_18_6: Ptr = byteArray([100 /* 'd' */, 0xc3, 0xbc, 114 /* 'r' */], 4);
export const s_18_7: Ptr = byteArray([116 /* 't' */, 0xc3, 0xbc, 114 /* 'r' */], 4);
export const a_18: among[] = structArray(among, 8, [{ s_size: 3, s: s_18_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_18_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_18_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_18_3, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_18_4, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_18_5, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_18_6, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_18_7, substring_i: 0, result: -1, function: 0 }]);
export const s_19_0: Ptr = byteArray([99 /* 'c' */, 97 /* 'a' */, 115 /* 's' */, 0xc4, 0xb1, 110 /* 'n' */, 97 /* 'a' */], 7);
export const s_19_1: Ptr = byteArray([99 /* 'c' */, 101 /* 'e' */, 115 /* 's' */, 105 /* 'i' */, 110 /* 'n' */, 101 /* 'e' */], 6);
export const a_19: among[] = structArray(among, 2, [{ s_size: 7, s: s_19_0, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_19_1, substring_i: 0, result: -1, function: 0 }]);
export const s_20_0: Ptr = byteArray([100 /* 'd' */, 105 /* 'i' */], 2);
export const s_20_1: Ptr = byteArray([116 /* 't' */, 105 /* 'i' */], 2);
export const s_20_2: Ptr = byteArray([100 /* 'd' */, 105 /* 'i' */, 107 /* 'k' */], 3);
export const s_20_3: Ptr = byteArray([116 /* 't' */, 105 /* 'i' */, 107 /* 'k' */], 3);
export const s_20_4: Ptr = byteArray([100 /* 'd' */, 117 /* 'u' */, 107 /* 'k' */], 3);
export const s_20_5: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 107 /* 'k' */], 3);
export const s_20_6: Ptr = byteArray([100 /* 'd' */, 0xc4, 0xb1, 107 /* 'k' */], 4);
export const s_20_7: Ptr = byteArray([116 /* 't' */, 0xc4, 0xb1, 107 /* 'k' */], 4);
export const s_20_8: Ptr = byteArray([100 /* 'd' */, 0xc3, 0xbc, 107 /* 'k' */], 4);
export const s_20_9: Ptr = byteArray([116 /* 't' */, 0xc3, 0xbc, 107 /* 'k' */], 4);
export const s_20_10: Ptr = byteArray([100 /* 'd' */, 105 /* 'i' */, 109 /* 'm' */], 3);
export const s_20_11: Ptr = byteArray([116 /* 't' */, 105 /* 'i' */, 109 /* 'm' */], 3);
export const s_20_12: Ptr = byteArray([100 /* 'd' */, 117 /* 'u' */, 109 /* 'm' */], 3);
export const s_20_13: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 109 /* 'm' */], 3);
export const s_20_14: Ptr = byteArray([100 /* 'd' */, 0xc4, 0xb1, 109 /* 'm' */], 4);
export const s_20_15: Ptr = byteArray([116 /* 't' */, 0xc4, 0xb1, 109 /* 'm' */], 4);
export const s_20_16: Ptr = byteArray([100 /* 'd' */, 0xc3, 0xbc, 109 /* 'm' */], 4);
export const s_20_17: Ptr = byteArray([116 /* 't' */, 0xc3, 0xbc, 109 /* 'm' */], 4);
export const s_20_18: Ptr = byteArray([100 /* 'd' */, 105 /* 'i' */, 110 /* 'n' */], 3);
export const s_20_19: Ptr = byteArray([116 /* 't' */, 105 /* 'i' */, 110 /* 'n' */], 3);
export const s_20_20: Ptr = byteArray([100 /* 'd' */, 117 /* 'u' */, 110 /* 'n' */], 3);
export const s_20_21: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 110 /* 'n' */], 3);
export const s_20_22: Ptr = byteArray([100 /* 'd' */, 0xc4, 0xb1, 110 /* 'n' */], 4);
export const s_20_23: Ptr = byteArray([116 /* 't' */, 0xc4, 0xb1, 110 /* 'n' */], 4);
export const s_20_24: Ptr = byteArray([100 /* 'd' */, 0xc3, 0xbc, 110 /* 'n' */], 4);
export const s_20_25: Ptr = byteArray([116 /* 't' */, 0xc3, 0xbc, 110 /* 'n' */], 4);
export const s_20_26: Ptr = byteArray([100 /* 'd' */, 117 /* 'u' */], 2);
export const s_20_27: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */], 2);
export const s_20_28: Ptr = byteArray([100 /* 'd' */, 0xc4, 0xb1], 3);
export const s_20_29: Ptr = byteArray([116 /* 't' */, 0xc4, 0xb1], 3);
export const s_20_30: Ptr = byteArray([100 /* 'd' */, 0xc3, 0xbc], 3);
export const s_20_31: Ptr = byteArray([116 /* 't' */, 0xc3, 0xbc], 3);
export const a_20: among[] = structArray(among, 32, [{ s_size: 2, s: s_20_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_20_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_20_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_20_3, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_20_4, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_20_5, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_20_6, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_20_7, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_20_8, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_20_9, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_20_10, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_20_11, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_20_12, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_20_13, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_20_14, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_20_15, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_20_16, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_20_17, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_20_18, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_20_19, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_20_20, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_20_21, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_20_22, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_20_23, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_20_24, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_20_25, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_20_26, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_20_27, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_20_28, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_20_29, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_20_30, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_20_31, substring_i: 0, result: -1, function: 0 }]);
export const s_21_0: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */], 2);
export const s_21_1: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */], 2);
export const s_21_2: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 107 /* 'k' */], 3);
export const s_21_3: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 107 /* 'k' */], 3);
export const s_21_4: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 109 /* 'm' */], 3);
export const s_21_5: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 109 /* 'm' */], 3);
export const s_21_6: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 110 /* 'n' */], 3);
export const s_21_7: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 110 /* 'n' */], 3);
export const a_21: among[] = structArray(among, 8, [{ s_size: 2, s: s_21_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_21_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_21_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_21_3, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_21_4, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_21_5, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_21_6, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_21_7, substring_i: 0, result: -1, function: 0 }]);
export const s_22_0: Ptr = byteArray([109 /* 'm' */, 105 /* 'i' */, 0xc5, 0x9f], 4);
export const s_22_1: Ptr = byteArray([109 /* 'm' */, 117 /* 'u' */, 0xc5, 0x9f], 4);
export const s_22_2: Ptr = byteArray([109 /* 'm' */, 0xc4, 0xb1, 0xc5, 0x9f], 5);
export const s_22_3: Ptr = byteArray([109 /* 'm' */, 0xc3, 0xbc, 0xc5, 0x9f], 5);
export const a_22: among[] = structArray(among, 4, [{ s_size: 4, s: s_22_0, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_22_1, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_22_2, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_22_3, substring_i: 0, result: -1, function: 0 }]);
export const s_23_0: Ptr = byteArray([98 /* 'b' */], 1);
export const s_23_1: Ptr = byteArray([99 /* 'c' */], 1);
export const s_23_2: Ptr = byteArray([100 /* 'd' */], 1);
export const s_23_3: Ptr = byteArray([0xc4, 0x9f], 2);
export const a_23: among[] = structArray(among, 4, [{ s_size: 1, s: s_23_0, substring_i: 0, result: 1, function: 0 }, { s_size: 1, s: s_23_1, substring_i: 0, result: 2, function: 0 }, { s_size: 1, s: s_23_2, substring_i: 0, result: 3, function: 0 }, { s_size: 2, s: s_23_3, substring_i: 0, result: 4, function: 0 }]);
export const g_vowel: Ptr = byteArray([17, 65, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 32, 8, 0, 0, 0, 0, 0, 0, 1], 27);
export const g_U: Ptr = byteArray([1, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 8, 0, 0, 0, 0, 0, 0, 1], 26);
export const g_vowel1: Ptr = byteArray([1, 64, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], 27);
export const g_vowel2: Ptr = byteArray([17, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 130], 19);
export const g_vowel3: Ptr = byteArray([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], 27);
export const g_vowel4: Ptr = byteArray([17], 1);
export const g_vowel5: Ptr = byteArray([65], 1);
export const g_vowel6: Ptr = byteArray([65], 1);

export function r_check_vowel_harmony(z: SN_env): number {
  let v_2: number = 0;
  {
    const v_1: number = z.l - z.c;
    if (out_grouping_b_U(z, g_vowel, 97, 305, 1) < 0) {
      return 0;
    }
    do {
      lab0: {
        v_2 = z.l - z.c;
        if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 97 /* 'a' */) {
          break lab0;
        }
        z.c--;
        if (out_grouping_b_U(z, g_vowel1, 97, 305, 1) < 0) {
          break lab0;
        }
        break;
      }
      lab1: {
        z.c = z.l - v_2;
        if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 101 /* 'e' */) {
          break lab1;
        }
        z.c--;
        if (out_grouping_b_U(z, g_vowel2, 101, 252, 1) < 0) {
          break lab1;
        }
        break;
      }
      lab2: {
        z.c = z.l - v_2;
        if (eq_s_b(z, 2, s_0) === 0) {
          break lab2;
        }
        if (out_grouping_b_U(z, g_vowel3, 97, 305, 1) < 0) {
          break lab2;
        }
        break;
      }
      lab3: {
        z.c = z.l - v_2;
        if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 105 /* 'i' */) {
          break lab3;
        }
        z.c--;
        if (out_grouping_b_U(z, g_vowel4, 101, 105, 1) < 0) {
          break lab3;
        }
        break;
      }
      lab4: {
        z.c = z.l - v_2;
        if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 111 /* 'o' */) {
          break lab4;
        }
        z.c--;
        if (out_grouping_b_U(z, g_vowel5, 111, 117, 1) < 0) {
          break lab4;
        }
        break;
      }
      lab5: {
        z.c = z.l - v_2;
        if (eq_s_b(z, 2, s_1) === 0) {
          break lab5;
        }
        if (out_grouping_b_U(z, g_vowel6, 246, 252, 1) < 0) {
          break lab5;
        }
        break;
      }
      lab6: {
        z.c = z.l - v_2;
        if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 117 /* 'u' */) {
          break lab6;
        }
        z.c--;
        if (out_grouping_b_U(z, g_vowel5, 111, 117, 1) < 0) {
          break lab6;
        }
        break;
      }
      z.c = z.l - v_2;
      if (eq_s_b(z, 2, s_2) === 0) {
        return 0;
      }
      if (out_grouping_b_U(z, g_vowel6, 246, 252, 1) < 0) {
        return 0;
      }
    } while (false);
    z.c = z.l - v_1;
  }
  return 1;
}

export function r_mark_suffix_with_optional_n_consonant(z: SN_env): number {
  let v_1: number = 0;
  let v_3: number = 0;
  do {
    lab0: {
      v_1 = z.l - z.c;
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 110 /* 'n' */) {
        break lab0;
      }
      z.c--;
      {
        const v_2: number = z.l - z.c;
        if (in_grouping_b_U(z, g_vowel, 97, 305, 0)) {
          break lab0;
        }
        z.c = z.l - v_2;
      }
      break;
    }
    z.c = z.l - v_1;
    {
      lab1: {
        v_3 = z.l - z.c;
        if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 110 /* 'n' */) {
          break lab1;
        }
        z.c--;
        return 0;
      }
      z.c = z.l - v_3;
    }
    {
      const v_4: number = z.l - z.c;
      {
        const ret: number = skip_b_utf8(z.p, z.c, z.lb, 1);
        if (ret < 0) {
          return 0;
        }
        z.c = ret;
      }
      if (in_grouping_b_U(z, g_vowel, 97, 305, 0)) {
        return 0;
      }
      z.c = z.l - v_4;
    }
  } while (false);
  return 1;
}

export function r_mark_suffix_with_optional_s_consonant(z: SN_env): number {
  let v_1: number = 0;
  let v_3: number = 0;
  do {
    lab0: {
      v_1 = z.l - z.c;
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 115 /* 's' */) {
        break lab0;
      }
      z.c--;
      {
        const v_2: number = z.l - z.c;
        if (in_grouping_b_U(z, g_vowel, 97, 305, 0)) {
          break lab0;
        }
        z.c = z.l - v_2;
      }
      break;
    }
    z.c = z.l - v_1;
    {
      lab1: {
        v_3 = z.l - z.c;
        if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 115 /* 's' */) {
          break lab1;
        }
        z.c--;
        return 0;
      }
      z.c = z.l - v_3;
    }
    {
      const v_4: number = z.l - z.c;
      {
        const ret: number = skip_b_utf8(z.p, z.c, z.lb, 1);
        if (ret < 0) {
          return 0;
        }
        z.c = ret;
      }
      if (in_grouping_b_U(z, g_vowel, 97, 305, 0)) {
        return 0;
      }
      z.c = z.l - v_4;
    }
  } while (false);
  return 1;
}

export function r_mark_suffix_with_optional_y_consonant(z: SN_env): number {
  let v_1: number = 0;
  let v_3: number = 0;
  do {
    lab0: {
      v_1 = z.l - z.c;
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 121 /* 'y' */) {
        break lab0;
      }
      z.c--;
      {
        const v_2: number = z.l - z.c;
        if (in_grouping_b_U(z, g_vowel, 97, 305, 0)) {
          break lab0;
        }
        z.c = z.l - v_2;
      }
      break;
    }
    z.c = z.l - v_1;
    {
      lab1: {
        v_3 = z.l - z.c;
        if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 121 /* 'y' */) {
          break lab1;
        }
        z.c--;
        return 0;
      }
      z.c = z.l - v_3;
    }
    {
      const v_4: number = z.l - z.c;
      {
        const ret: number = skip_b_utf8(z.p, z.c, z.lb, 1);
        if (ret < 0) {
          return 0;
        }
        z.c = ret;
      }
      if (in_grouping_b_U(z, g_vowel, 97, 305, 0)) {
        return 0;
      }
      z.c = z.l - v_4;
    }
  } while (false);
  return 1;
}

export function r_mark_suffix_with_optional_U_vowel(z: SN_env): number {
  let v_1: number = 0;
  let v_3: number = 0;
  do {
    lab0: {
      v_1 = z.l - z.c;
      if (in_grouping_b_U(z, g_U, 105, 305, 0)) {
        break lab0;
      }
      {
        const v_2: number = z.l - z.c;
        if (out_grouping_b_U(z, g_vowel, 97, 305, 0)) {
          break lab0;
        }
        z.c = z.l - v_2;
      }
      break;
    }
    z.c = z.l - v_1;
    {
      lab1: {
        v_3 = z.l - z.c;
        if (in_grouping_b_U(z, g_U, 105, 305, 0)) {
          break lab1;
        }
        return 0;
      }
      z.c = z.l - v_3;
    }
    {
      const v_4: number = z.l - z.c;
      {
        const ret: number = skip_b_utf8(z.p, z.c, z.lb, 1);
        if (ret < 0) {
          return 0;
        }
        z.c = ret;
      }
      if (out_grouping_b_U(z, g_vowel, 97, 305, 0)) {
        return 0;
      }
      z.c = z.l - v_4;
    }
  } while (false);
  return 1;
}

export function r_mark_possessives(z: SN_env): number {
  if (z.c <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (67133440 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_0), 10, null) === 0) {
    return 0;
  }
  return r_mark_suffix_with_optional_U_vowel(z);
}

export function r_mark_sU(z: SN_env): number {
  {
    const ret: number = r_check_vowel_harmony(z);
    if (ret <= 0) {
      return ret;
    }
  }
  if (in_grouping_b_U(z, g_U, 105, 305, 0)) {
    return 0;
  }
  return r_mark_suffix_with_optional_s_consonant(z);
}

export function r_mark_lArI(z: SN_env): number {
  if (z.c - 3 <= z.lb || z.p.$u8(z.c - 1) !== 105 && z.p.$u8(z.c - 1) !== 177) {
    return 0;
  }
  return +(find_among_b(z, firstOf(a_1), 2, null) !== 0);
}

export function r_mark_yU(z: SN_env): number {
  {
    const ret: number = r_check_vowel_harmony(z);
    if (ret <= 0) {
      return ret;
    }
  }
  if (in_grouping_b_U(z, g_U, 105, 305, 0)) {
    return 0;
  }
  return r_mark_suffix_with_optional_y_consonant(z);
}

export function r_mark_nU(z: SN_env): number {
  {
    const ret: number = r_check_vowel_harmony(z);
    if (ret <= 0) {
      return ret;
    }
  }
  return +(find_among_b(z, firstOf(a_2), 4, null) !== 0);
}

export function r_mark_nUn(z: SN_env): number {
  {
    const ret: number = r_check_vowel_harmony(z);
    if (ret <= 0) {
      return ret;
    }
  }
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 110) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_3), 4, null) === 0) {
    return 0;
  }
  return r_mark_suffix_with_optional_n_consonant(z);
}

export function r_mark_yA(z: SN_env): number {
  {
    const ret: number = r_check_vowel_harmony(z);
    if (ret <= 0) {
      return ret;
    }
  }
  if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 97 && z.p.$u8(z.c - 1) !== 101) {
    return 0;
  }
  z.c--;
  return r_mark_suffix_with_optional_y_consonant(z);
}

export function r_mark_nA(z: SN_env): number {
  {
    const ret: number = r_check_vowel_harmony(z);
    if (ret <= 0) {
      return ret;
    }
  }
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 97 && z.p.$u8(z.c - 1) !== 101) {
    return 0;
  }
  return +(find_among_b(z, firstOf(a_5), 2, null) !== 0);
}

export function r_mark_DA(z: SN_env): number {
  {
    const ret: number = r_check_vowel_harmony(z);
    if (ret <= 0) {
      return ret;
    }
  }
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 97 && z.p.$u8(z.c - 1) !== 101) {
    return 0;
  }
  return +(find_among_b(z, firstOf(a_6), 4, null) !== 0);
}

export function r_mark_ndA(z: SN_env): number {
  {
    const ret: number = r_check_vowel_harmony(z);
    if (ret <= 0) {
      return ret;
    }
  }
  if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) !== 97 && z.p.$u8(z.c - 1) !== 101) {
    return 0;
  }
  return +(find_among_b(z, firstOf(a_7), 2, null) !== 0);
}

export function r_mark_DAn(z: SN_env): number {
  {
    const ret: number = r_check_vowel_harmony(z);
    if (ret <= 0) {
      return ret;
    }
  }
  if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) !== 110) {
    return 0;
  }
  return +(find_among_b(z, firstOf(a_8), 4, null) !== 0);
}

export function r_mark_ndAn(z: SN_env): number {
  {
    const ret: number = r_check_vowel_harmony(z);
    if (ret <= 0) {
      return ret;
    }
  }
  if (z.c - 3 <= z.lb || z.p.$u8(z.c - 1) !== 110) {
    return 0;
  }
  return +(find_among_b(z, firstOf(a_9), 2, null) !== 0);
}

export function r_mark_ylA(z: SN_env): number {
  {
    const ret: number = r_check_vowel_harmony(z);
    if (ret <= 0) {
      return ret;
    }
  }
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 97 && z.p.$u8(z.c - 1) !== 101) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_10), 2, null) === 0) {
    return 0;
  }
  return r_mark_suffix_with_optional_y_consonant(z);
}

export function r_mark_ki(z: SN_env): number {
  return eq_s_b(z, 2, s_3);
}

export function r_mark_ncA(z: SN_env): number {
  {
    const ret: number = r_check_vowel_harmony(z);
    if (ret <= 0) {
      return ret;
    }
  }
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 97 && z.p.$u8(z.c - 1) !== 101) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_11), 2, null) === 0) {
    return 0;
  }
  return r_mark_suffix_with_optional_n_consonant(z);
}

export function r_mark_yUm(z: SN_env): number {
  {
    const ret: number = r_check_vowel_harmony(z);
    if (ret <= 0) {
      return ret;
    }
  }
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 109) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_12), 4, null) === 0) {
    return 0;
  }
  return r_mark_suffix_with_optional_y_consonant(z);
}

export function r_mark_sUn(z: SN_env): number {
  {
    const ret: number = r_check_vowel_harmony(z);
    if (ret <= 0) {
      return ret;
    }
  }
  if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) !== 110) {
    return 0;
  }
  return +(find_among_b(z, firstOf(a_13), 4, null) !== 0);
}

export function r_mark_yUz(z: SN_env): number {
  {
    const ret: number = r_check_vowel_harmony(z);
    if (ret <= 0) {
      return ret;
    }
  }
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 122) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_14), 4, null) === 0) {
    return 0;
  }
  return r_mark_suffix_with_optional_y_consonant(z);
}

export function r_mark_sUnUz(z: SN_env): number {
  if (z.c - 4 <= z.lb || z.p.$u8(z.c - 1) !== 122) {
    return 0;
  }
  return +(find_among_b(z, firstOf(a_15), 4, null) !== 0);
}

export function r_mark_lAr(z: SN_env): number {
  {
    const ret: number = r_check_vowel_harmony(z);
    if (ret <= 0) {
      return ret;
    }
  }
  if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) !== 114) {
    return 0;
  }
  return +(find_among_b(z, firstOf(a_16), 2, null) !== 0);
}

export function r_mark_nUz(z: SN_env): number {
  {
    const ret: number = r_check_vowel_harmony(z);
    if (ret <= 0) {
      return ret;
    }
  }
  if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) !== 122) {
    return 0;
  }
  return +(find_among_b(z, firstOf(a_17), 4, null) !== 0);
}

export function r_mark_DUr(z: SN_env): number {
  {
    const ret: number = r_check_vowel_harmony(z);
    if (ret <= 0) {
      return ret;
    }
  }
  if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) !== 114) {
    return 0;
  }
  return +(find_among_b(z, firstOf(a_18), 8, null) !== 0);
}

export function r_mark_cAsInA(z: SN_env): number {
  if (z.c - 5 <= z.lb || z.p.$u8(z.c - 1) !== 97 && z.p.$u8(z.c - 1) !== 101) {
    return 0;
  }
  return +(find_among_b(z, firstOf(a_19), 2, null) !== 0);
}

export function r_mark_yDU(z: SN_env): number {
  {
    const ret: number = r_check_vowel_harmony(z);
    if (ret <= 0) {
      return ret;
    }
  }
  if (find_among_b(z, firstOf(a_20), 32, null) === 0) {
    return 0;
  }
  return r_mark_suffix_with_optional_y_consonant(z);
}

export function r_mark_ysA(z: SN_env): number {
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (26658 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_21), 8, null) === 0) {
    return 0;
  }
  return r_mark_suffix_with_optional_y_consonant(z);
}

export function r_mark_ymUs_(z: SN_env): number {
  {
    const ret: number = r_check_vowel_harmony(z);
    if (ret <= 0) {
      return ret;
    }
  }
  if (z.c - 3 <= z.lb || z.p.$u8(z.c - 1) !== 159) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_22), 4, null) === 0) {
    return 0;
  }
  return r_mark_suffix_with_optional_y_consonant(z);
}

export function r_mark_yken(z: SN_env): number {
  if (eq_s_b(z, 3, s_4) === 0) {
    return 0;
  }
  return r_mark_suffix_with_optional_y_consonant(z);
}

export function r_stem_nominal_verb_suffixes(z: SN_env): number {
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
  z.ket = z.c;
  (z as any as SN_local).b_continue_stemming_noun_suffixes = 1;
  do {
    lab0: {
      v_1 = z.l - z.c;
      do {
        lab1: {
          v_2 = z.l - z.c;
          {
            const ret: number = r_mark_ymUs_(z);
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
          z.c = z.l - v_2;
          {
            const ret: number = r_mark_yDU(z);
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
          z.c = z.l - v_2;
          {
            const ret: number = r_mark_ysA(z);
            if (ret === 0) {
              break lab3;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        z.c = z.l - v_2;
        {
          const ret: number = r_mark_yken(z);
          if (ret === 0) {
            break lab0;
          }
          if (ret < 0) {
            return ret;
          }
        }
      } while (false);
      break;
    }
    lab4: {
      z.c = z.l - v_1;
      {
        const ret: number = r_mark_cAsInA(z);
        if (ret === 0) {
          break lab4;
        }
        if (ret < 0) {
          return ret;
        }
      }
      do {
        lab5: {
          v_3 = z.l - z.c;
          {
            const ret: number = r_mark_sUnUz(z);
            if (ret === 0) {
              break lab5;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        lab6: {
          z.c = z.l - v_3;
          {
            const ret: number = r_mark_lAr(z);
            if (ret === 0) {
              break lab6;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        lab7: {
          z.c = z.l - v_3;
          {
            const ret: number = r_mark_yUm(z);
            if (ret === 0) {
              break lab7;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        lab8: {
          z.c = z.l - v_3;
          {
            const ret: number = r_mark_sUn(z);
            if (ret === 0) {
              break lab8;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        lab9: {
          z.c = z.l - v_3;
          {
            const ret: number = r_mark_yUz(z);
            if (ret === 0) {
              break lab9;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        z.c = z.l - v_3;
      } while (false);
      {
        const ret: number = r_mark_ymUs_(z);
        if (ret === 0) {
          break lab4;
        }
        if (ret < 0) {
          return ret;
        }
      }
      break;
    }
    lab10: {
      z.c = z.l - v_1;
      {
        const ret: number = r_mark_lAr(z);
        if (ret === 0) {
          break lab10;
        }
        if (ret < 0) {
          return ret;
        }
      }
      z.bra = z.c;
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      {
        lab11: {
          v_4 = z.l - z.c;
          z.ket = z.c;
          do {
            lab12: {
              v_5 = z.l - z.c;
              {
                const ret: number = r_mark_DUr(z);
                if (ret === 0) {
                  break lab12;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            }
            lab13: {
              z.c = z.l - v_5;
              {
                const ret: number = r_mark_yDU(z);
                if (ret === 0) {
                  break lab13;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            }
            lab14: {
              z.c = z.l - v_5;
              {
                const ret: number = r_mark_ysA(z);
                if (ret === 0) {
                  break lab14;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            }
            z.c = z.l - v_5;
            {
              const ret: number = r_mark_ymUs_(z);
              if (ret === 0) {
                z.c = z.l - v_4;
                break lab11;
              }
              if (ret < 0) {
                return ret;
              }
            }
          } while (false);
        }
      }
      (z as any as SN_local).b_continue_stemming_noun_suffixes = 0;
      break;
    }
    lab15: {
      z.c = z.l - v_1;
      {
        const ret: number = r_mark_nUz(z);
        if (ret === 0) {
          break lab15;
        }
        if (ret < 0) {
          return ret;
        }
      }
      do {
        lab16: {
          v_6 = z.l - z.c;
          {
            const ret: number = r_mark_yDU(z);
            if (ret === 0) {
              break lab16;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        z.c = z.l - v_6;
        {
          const ret: number = r_mark_ysA(z);
          if (ret === 0) {
            break lab15;
          }
          if (ret < 0) {
            return ret;
          }
        }
      } while (false);
      break;
    }
    lab17: {
      z.c = z.l - v_1;
      do {
        lab18: {
          v_7 = z.l - z.c;
          {
            const ret: number = r_mark_sUnUz(z);
            if (ret === 0) {
              break lab18;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        lab19: {
          z.c = z.l - v_7;
          {
            const ret: number = r_mark_yUz(z);
            if (ret === 0) {
              break lab19;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        lab20: {
          z.c = z.l - v_7;
          {
            const ret: number = r_mark_sUn(z);
            if (ret === 0) {
              break lab20;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        z.c = z.l - v_7;
        {
          const ret: number = r_mark_yUm(z);
          if (ret === 0) {
            break lab17;
          }
          if (ret < 0) {
            return ret;
          }
        }
      } while (false);
      z.bra = z.c;
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      {
        lab21: {
          v_8 = z.l - z.c;
          z.ket = z.c;
          {
            const ret: number = r_mark_ymUs_(z);
            if (ret === 0) {
              z.c = z.l - v_8;
              break lab21;
            }
            if (ret < 0) {
              return ret;
            }
          }
        }
      }
      break;
    }
    z.c = z.l - v_1;
    {
      const ret: number = r_mark_DUr(z);
      if (ret <= 0) {
        return ret;
      }
    }
    z.bra = z.c;
    {
      const ret: number = slice_del(z);
      if (ret < 0) {
        return ret;
      }
    }
    {
      lab22: {
        v_9 = z.l - z.c;
        z.ket = z.c;
        do {
          lab23: {
            v_10 = z.l - z.c;
            {
              const ret: number = r_mark_sUnUz(z);
              if (ret === 0) {
                break lab23;
              }
              if (ret < 0) {
                return ret;
              }
            }
            break;
          }
          lab24: {
            z.c = z.l - v_10;
            {
              const ret: number = r_mark_lAr(z);
              if (ret === 0) {
                break lab24;
              }
              if (ret < 0) {
                return ret;
              }
            }
            break;
          }
          lab25: {
            z.c = z.l - v_10;
            {
              const ret: number = r_mark_yUm(z);
              if (ret === 0) {
                break lab25;
              }
              if (ret < 0) {
                return ret;
              }
            }
            break;
          }
          lab26: {
            z.c = z.l - v_10;
            {
              const ret: number = r_mark_sUn(z);
              if (ret === 0) {
                break lab26;
              }
              if (ret < 0) {
                return ret;
              }
            }
            break;
          }
          lab27: {
            z.c = z.l - v_10;
            {
              const ret: number = r_mark_yUz(z);
              if (ret === 0) {
                break lab27;
              }
              if (ret < 0) {
                return ret;
              }
            }
            break;
          }
          z.c = z.l - v_10;
        } while (false);
        {
          const ret: number = r_mark_ymUs_(z);
          if (ret === 0) {
            z.c = z.l - v_9;
            break lab22;
          }
          if (ret < 0) {
            return ret;
          }
        }
      }
    }
  } while (false);
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_stem_suffix_chain_before_ki(z: SN_env): number {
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
  let v_11: number = 0;
  z.ket = z.c;
  {
    const ret: number = r_mark_ki(z);
    if (ret <= 0) {
      return ret;
    }
  }
  do {
    lab0: {
      v_1 = z.l - z.c;
      {
        const ret: number = r_mark_DA(z);
        if (ret === 0) {
          break lab0;
        }
        if (ret < 0) {
          return ret;
        }
      }
      z.bra = z.c;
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
          do {
            lab2: {
              v_3 = z.l - z.c;
              {
                const ret: number = r_mark_lAr(z);
                if (ret === 0) {
                  break lab2;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              z.bra = z.c;
              {
                const ret: number = slice_del(z);
                if (ret < 0) {
                  return ret;
                }
              }
              {
                lab3: {
                  v_4 = z.l - z.c;
                  {
                    const ret: number = r_stem_suffix_chain_before_ki(z);
                    if (ret === 0) {
                      z.c = z.l - v_4;
                      break lab3;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                }
              }
              break;
            }
            z.c = z.l - v_3;
            {
              const ret: number = r_mark_possessives(z);
              if (ret === 0) {
                z.c = z.l - v_2;
                break lab1;
              }
              if (ret < 0) {
                return ret;
              }
            }
            z.bra = z.c;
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
                {
                  const ret: number = r_mark_lAr(z);
                  if (ret === 0) {
                    z.c = z.l - v_5;
                    break lab4;
                  }
                  if (ret < 0) {
                    return ret;
                  }
                }
                z.bra = z.c;
                {
                  const ret: number = slice_del(z);
                  if (ret < 0) {
                    return ret;
                  }
                }
                {
                  const ret: number = r_stem_suffix_chain_before_ki(z);
                  if (ret === 0) {
                    z.c = z.l - v_5;
                    break lab4;
                  }
                  if (ret < 0) {
                    return ret;
                  }
                }
              }
            }
          } while (false);
        }
      }
      break;
    }
    lab5: {
      z.c = z.l - v_1;
      {
        const ret: number = r_mark_nUn(z);
        if (ret === 0) {
          break lab5;
        }
        if (ret < 0) {
          return ret;
        }
      }
      z.bra = z.c;
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      {
        lab6: {
          v_6 = z.l - z.c;
          z.ket = z.c;
          do {
            lab7: {
              v_7 = z.l - z.c;
              {
                const ret: number = r_mark_lArI(z);
                if (ret === 0) {
                  break lab7;
                }
                if (ret < 0) {
                  return ret;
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
            }
            lab8: {
              z.c = z.l - v_7;
              z.ket = z.c;
              do {
                lab9: {
                  v_8 = z.l - z.c;
                  {
                    const ret: number = r_mark_possessives(z);
                    if (ret === 0) {
                      break lab9;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  break;
                }
                z.c = z.l - v_8;
                {
                  const ret: number = r_mark_sU(z);
                  if (ret === 0) {
                    break lab8;
                  }
                  if (ret < 0) {
                    return ret;
                  }
                }
              } while (false);
              z.bra = z.c;
              {
                const ret: number = slice_del(z);
                if (ret < 0) {
                  return ret;
                }
              }
              {
                lab10: {
                  v_9 = z.l - z.c;
                  z.ket = z.c;
                  {
                    const ret: number = r_mark_lAr(z);
                    if (ret === 0) {
                      z.c = z.l - v_9;
                      break lab10;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  z.bra = z.c;
                  {
                    const ret: number = slice_del(z);
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  {
                    const ret: number = r_stem_suffix_chain_before_ki(z);
                    if (ret === 0) {
                      z.c = z.l - v_9;
                      break lab10;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                }
              }
              break;
            }
            z.c = z.l - v_7;
            {
              const ret: number = r_stem_suffix_chain_before_ki(z);
              if (ret === 0) {
                z.c = z.l - v_6;
                break lab6;
              }
              if (ret < 0) {
                return ret;
              }
            }
          } while (false);
        }
      }
      break;
    }
    z.c = z.l - v_1;
    {
      const ret: number = r_mark_ndA(z);
      if (ret <= 0) {
        return ret;
      }
    }
    do {
      lab11: {
        v_10 = z.l - z.c;
        {
          const ret: number = r_mark_lArI(z);
          if (ret === 0) {
            break lab11;
          }
          if (ret < 0) {
            return ret;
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
      }
      lab12: {
        z.c = z.l - v_10;
        {
          const ret: number = r_mark_sU(z);
          if (ret === 0) {
            break lab12;
          }
          if (ret < 0) {
            return ret;
          }
        }
        z.bra = z.c;
        {
          const ret: number = slice_del(z);
          if (ret < 0) {
            return ret;
          }
        }
        {
          lab13: {
            v_11 = z.l - z.c;
            z.ket = z.c;
            {
              const ret: number = r_mark_lAr(z);
              if (ret === 0) {
                z.c = z.l - v_11;
                break lab13;
              }
              if (ret < 0) {
                return ret;
              }
            }
            z.bra = z.c;
            {
              const ret: number = slice_del(z);
              if (ret < 0) {
                return ret;
              }
            }
            {
              const ret: number = r_stem_suffix_chain_before_ki(z);
              if (ret === 0) {
                z.c = z.l - v_11;
                break lab13;
              }
              if (ret < 0) {
                return ret;
              }
            }
          }
        }
        break;
      }
      z.c = z.l - v_10;
      {
        const ret: number = r_stem_suffix_chain_before_ki(z);
        if (ret <= 0) {
          return ret;
        }
      }
    } while (false);
  } while (false);
  return 1;
}

export function r_stem_noun_suffixes(z: SN_env): number {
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
  let v_11: number = 0;
  let v_12: number = 0;
  let v_13: number = 0;
  let v_14: number = 0;
  let v_15: number = 0;
  let v_16: number = 0;
  let v_17: number = 0;
  let v_18: number = 0;
  let v_19: number = 0;
  let v_20: number = 0;
  let v_21: number = 0;
  let v_22: number = 0;
  let v_23: number = 0;
  let v_24: number = 0;
  let v_25: number = 0;
  let v_26: number = 0;
  let v_27: number = 0;
  do {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      {
        const ret: number = r_mark_lAr(z);
        if (ret === 0) {
          break lab0;
        }
        if (ret < 0) {
          return ret;
        }
      }
      z.bra = z.c;
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      {
        lab1: {
          v_2 = z.l - z.c;
          {
            const ret: number = r_stem_suffix_chain_before_ki(z);
            if (ret === 0) {
              z.c = z.l - v_2;
              break lab1;
            }
            if (ret < 0) {
              return ret;
            }
          }
        }
      }
      break;
    }
    lab2: {
      z.c = z.l - v_1;
      z.ket = z.c;
      {
        const ret: number = r_mark_ncA(z);
        if (ret === 0) {
          break lab2;
        }
        if (ret < 0) {
          return ret;
        }
      }
      z.bra = z.c;
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      {
        lab3: {
          v_3 = z.l - z.c;
          do {
            lab4: {
              v_4 = z.l - z.c;
              z.ket = z.c;
              {
                const ret: number = r_mark_lArI(z);
                if (ret === 0) {
                  break lab4;
                }
                if (ret < 0) {
                  return ret;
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
            }
            lab5: {
              z.c = z.l - v_4;
              z.ket = z.c;
              do {
                lab6: {
                  v_5 = z.l - z.c;
                  {
                    const ret: number = r_mark_possessives(z);
                    if (ret === 0) {
                      break lab6;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  break;
                }
                z.c = z.l - v_5;
                {
                  const ret: number = r_mark_sU(z);
                  if (ret === 0) {
                    break lab5;
                  }
                  if (ret < 0) {
                    return ret;
                  }
                }
              } while (false);
              z.bra = z.c;
              {
                const ret: number = slice_del(z);
                if (ret < 0) {
                  return ret;
                }
              }
              {
                lab7: {
                  v_6 = z.l - z.c;
                  z.ket = z.c;
                  {
                    const ret: number = r_mark_lAr(z);
                    if (ret === 0) {
                      z.c = z.l - v_6;
                      break lab7;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  z.bra = z.c;
                  {
                    const ret: number = slice_del(z);
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  {
                    const ret: number = r_stem_suffix_chain_before_ki(z);
                    if (ret === 0) {
                      z.c = z.l - v_6;
                      break lab7;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                }
              }
              break;
            }
            z.c = z.l - v_4;
            z.ket = z.c;
            {
              const ret: number = r_mark_lAr(z);
              if (ret === 0) {
                z.c = z.l - v_3;
                break lab3;
              }
              if (ret < 0) {
                return ret;
              }
            }
            z.bra = z.c;
            {
              const ret: number = slice_del(z);
              if (ret < 0) {
                return ret;
              }
            }
            {
              const ret: number = r_stem_suffix_chain_before_ki(z);
              if (ret === 0) {
                z.c = z.l - v_3;
                break lab3;
              }
              if (ret < 0) {
                return ret;
              }
            }
          } while (false);
        }
      }
      break;
    }
    lab8: {
      z.c = z.l - v_1;
      z.ket = z.c;
      do {
        lab9: {
          v_7 = z.l - z.c;
          {
            const ret: number = r_mark_ndA(z);
            if (ret === 0) {
              break lab9;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        z.c = z.l - v_7;
        {
          const ret: number = r_mark_nA(z);
          if (ret === 0) {
            break lab8;
          }
          if (ret < 0) {
            return ret;
          }
        }
      } while (false);
      do {
        lab10: {
          v_8 = z.l - z.c;
          {
            const ret: number = r_mark_lArI(z);
            if (ret === 0) {
              break lab10;
            }
            if (ret < 0) {
              return ret;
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
        }
        lab11: {
          z.c = z.l - v_8;
          {
            const ret: number = r_mark_sU(z);
            if (ret === 0) {
              break lab11;
            }
            if (ret < 0) {
              return ret;
            }
          }
          z.bra = z.c;
          {
            const ret: number = slice_del(z);
            if (ret < 0) {
              return ret;
            }
          }
          {
            lab12: {
              v_9 = z.l - z.c;
              z.ket = z.c;
              {
                const ret: number = r_mark_lAr(z);
                if (ret === 0) {
                  z.c = z.l - v_9;
                  break lab12;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              z.bra = z.c;
              {
                const ret: number = slice_del(z);
                if (ret < 0) {
                  return ret;
                }
              }
              {
                const ret: number = r_stem_suffix_chain_before_ki(z);
                if (ret === 0) {
                  z.c = z.l - v_9;
                  break lab12;
                }
                if (ret < 0) {
                  return ret;
                }
              }
            }
          }
          break;
        }
        z.c = z.l - v_8;
        {
          const ret: number = r_stem_suffix_chain_before_ki(z);
          if (ret === 0) {
            break lab8;
          }
          if (ret < 0) {
            return ret;
          }
        }
      } while (false);
      break;
    }
    lab13: {
      z.c = z.l - v_1;
      z.ket = z.c;
      do {
        lab14: {
          v_10 = z.l - z.c;
          {
            const ret: number = r_mark_ndAn(z);
            if (ret === 0) {
              break lab14;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        z.c = z.l - v_10;
        {
          const ret: number = r_mark_nU(z);
          if (ret === 0) {
            break lab13;
          }
          if (ret < 0) {
            return ret;
          }
        }
      } while (false);
      do {
        lab15: {
          v_11 = z.l - z.c;
          {
            const ret: number = r_mark_sU(z);
            if (ret === 0) {
              break lab15;
            }
            if (ret < 0) {
              return ret;
            }
          }
          z.bra = z.c;
          {
            const ret: number = slice_del(z);
            if (ret < 0) {
              return ret;
            }
          }
          {
            lab16: {
              v_12 = z.l - z.c;
              z.ket = z.c;
              {
                const ret: number = r_mark_lAr(z);
                if (ret === 0) {
                  z.c = z.l - v_12;
                  break lab16;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              z.bra = z.c;
              {
                const ret: number = slice_del(z);
                if (ret < 0) {
                  return ret;
                }
              }
              {
                const ret: number = r_stem_suffix_chain_before_ki(z);
                if (ret === 0) {
                  z.c = z.l - v_12;
                  break lab16;
                }
                if (ret < 0) {
                  return ret;
                }
              }
            }
          }
          break;
        }
        z.c = z.l - v_11;
        {
          const ret: number = r_mark_lArI(z);
          if (ret === 0) {
            break lab13;
          }
          if (ret < 0) {
            return ret;
          }
        }
      } while (false);
      break;
    }
    lab17: {
      z.c = z.l - v_1;
      z.ket = z.c;
      {
        const ret: number = r_mark_DAn(z);
        if (ret === 0) {
          break lab17;
        }
        if (ret < 0) {
          return ret;
        }
      }
      z.bra = z.c;
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      {
        lab18: {
          v_13 = z.l - z.c;
          z.ket = z.c;
          do {
            lab19: {
              v_14 = z.l - z.c;
              {
                const ret: number = r_mark_possessives(z);
                if (ret === 0) {
                  break lab19;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              z.bra = z.c;
              {
                const ret: number = slice_del(z);
                if (ret < 0) {
                  return ret;
                }
              }
              {
                lab20: {
                  v_15 = z.l - z.c;
                  z.ket = z.c;
                  {
                    const ret: number = r_mark_lAr(z);
                    if (ret === 0) {
                      z.c = z.l - v_15;
                      break lab20;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  z.bra = z.c;
                  {
                    const ret: number = slice_del(z);
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  {
                    const ret: number = r_stem_suffix_chain_before_ki(z);
                    if (ret === 0) {
                      z.c = z.l - v_15;
                      break lab20;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                }
              }
              break;
            }
            lab21: {
              z.c = z.l - v_14;
              {
                const ret: number = r_mark_lAr(z);
                if (ret === 0) {
                  break lab21;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              z.bra = z.c;
              {
                const ret: number = slice_del(z);
                if (ret < 0) {
                  return ret;
                }
              }
              {
                lab22: {
                  v_16 = z.l - z.c;
                  {
                    const ret: number = r_stem_suffix_chain_before_ki(z);
                    if (ret === 0) {
                      z.c = z.l - v_16;
                      break lab22;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                }
              }
              break;
            }
            z.c = z.l - v_14;
            {
              const ret: number = r_stem_suffix_chain_before_ki(z);
              if (ret === 0) {
                z.c = z.l - v_13;
                break lab18;
              }
              if (ret < 0) {
                return ret;
              }
            }
          } while (false);
        }
      }
      break;
    }
    lab23: {
      z.c = z.l - v_1;
      z.ket = z.c;
      do {
        lab24: {
          v_17 = z.l - z.c;
          {
            const ret: number = r_mark_nUn(z);
            if (ret === 0) {
              break lab24;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        z.c = z.l - v_17;
        {
          const ret: number = r_mark_ylA(z);
          if (ret === 0) {
            break lab23;
          }
          if (ret < 0) {
            return ret;
          }
        }
      } while (false);
      z.bra = z.c;
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      {
        lab25: {
          v_18 = z.l - z.c;
          do {
            lab26: {
              v_19 = z.l - z.c;
              z.ket = z.c;
              {
                const ret: number = r_mark_lAr(z);
                if (ret === 0) {
                  break lab26;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              z.bra = z.c;
              {
                const ret: number = slice_del(z);
                if (ret < 0) {
                  return ret;
                }
              }
              {
                const ret: number = r_stem_suffix_chain_before_ki(z);
                if (ret === 0) {
                  break lab26;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            }
            lab27: {
              z.c = z.l - v_19;
              z.ket = z.c;
              do {
                lab28: {
                  v_20 = z.l - z.c;
                  {
                    const ret: number = r_mark_possessives(z);
                    if (ret === 0) {
                      break lab28;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  break;
                }
                z.c = z.l - v_20;
                {
                  const ret: number = r_mark_sU(z);
                  if (ret === 0) {
                    break lab27;
                  }
                  if (ret < 0) {
                    return ret;
                  }
                }
              } while (false);
              z.bra = z.c;
              {
                const ret: number = slice_del(z);
                if (ret < 0) {
                  return ret;
                }
              }
              {
                lab29: {
                  v_21 = z.l - z.c;
                  z.ket = z.c;
                  {
                    const ret: number = r_mark_lAr(z);
                    if (ret === 0) {
                      z.c = z.l - v_21;
                      break lab29;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  z.bra = z.c;
                  {
                    const ret: number = slice_del(z);
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  {
                    const ret: number = r_stem_suffix_chain_before_ki(z);
                    if (ret === 0) {
                      z.c = z.l - v_21;
                      break lab29;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                }
              }
              break;
            }
            z.c = z.l - v_19;
            {
              const ret: number = r_stem_suffix_chain_before_ki(z);
              if (ret === 0) {
                z.c = z.l - v_18;
                break lab25;
              }
              if (ret < 0) {
                return ret;
              }
            }
          } while (false);
        }
      }
      break;
    }
    lab30: {
      z.c = z.l - v_1;
      z.ket = z.c;
      {
        const ret: number = r_mark_lArI(z);
        if (ret === 0) {
          break lab30;
        }
        if (ret < 0) {
          return ret;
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
    }
    lab31: {
      z.c = z.l - v_1;
      {
        const ret: number = r_stem_suffix_chain_before_ki(z);
        if (ret === 0) {
          break lab31;
        }
        if (ret < 0) {
          return ret;
        }
      }
      break;
    }
    lab32: {
      z.c = z.l - v_1;
      z.ket = z.c;
      do {
        lab33: {
          v_22 = z.l - z.c;
          {
            const ret: number = r_mark_DA(z);
            if (ret === 0) {
              break lab33;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        lab34: {
          z.c = z.l - v_22;
          {
            const ret: number = r_mark_yU(z);
            if (ret === 0) {
              break lab34;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        z.c = z.l - v_22;
        {
          const ret: number = r_mark_yA(z);
          if (ret === 0) {
            break lab32;
          }
          if (ret < 0) {
            return ret;
          }
        }
      } while (false);
      z.bra = z.c;
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      {
        lab35: {
          v_23 = z.l - z.c;
          z.ket = z.c;
          do {
            lab36: {
              v_24 = z.l - z.c;
              {
                const ret: number = r_mark_possessives(z);
                if (ret === 0) {
                  break lab36;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              z.bra = z.c;
              {
                const ret: number = slice_del(z);
                if (ret < 0) {
                  return ret;
                }
              }
              {
                lab37: {
                  v_25 = z.l - z.c;
                  z.ket = z.c;
                  {
                    const ret: number = r_mark_lAr(z);
                    if (ret === 0) {
                      z.c = z.l - v_25;
                      break lab37;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                }
              }
              break;
            }
            z.c = z.l - v_24;
            {
              const ret: number = r_mark_lAr(z);
              if (ret === 0) {
                z.c = z.l - v_23;
                break lab35;
              }
              if (ret < 0) {
                return ret;
              }
            }
          } while (false);
          z.bra = z.c;
          {
            const ret: number = slice_del(z);
            if (ret < 0) {
              return ret;
            }
          }
          z.ket = z.c;
          {
            const ret: number = r_stem_suffix_chain_before_ki(z);
            if (ret === 0) {
              z.c = z.l - v_23;
              break lab35;
            }
            if (ret < 0) {
              return ret;
            }
          }
        }
      }
      break;
    }
    z.c = z.l - v_1;
    z.ket = z.c;
    do {
      lab38: {
        v_26 = z.l - z.c;
        {
          const ret: number = r_mark_possessives(z);
          if (ret === 0) {
            break lab38;
          }
          if (ret < 0) {
            return ret;
          }
        }
        break;
      }
      z.c = z.l - v_26;
      {
        const ret: number = r_mark_sU(z);
        if (ret <= 0) {
          return ret;
        }
      }
    } while (false);
    z.bra = z.c;
    {
      const ret: number = slice_del(z);
      if (ret < 0) {
        return ret;
      }
    }
    {
      lab39: {
        v_27 = z.l - z.c;
        z.ket = z.c;
        {
          const ret: number = r_mark_lAr(z);
          if (ret === 0) {
            z.c = z.l - v_27;
            break lab39;
          }
          if (ret < 0) {
            return ret;
          }
        }
        z.bra = z.c;
        {
          const ret: number = slice_del(z);
          if (ret < 0) {
            return ret;
          }
        }
        {
          const ret: number = r_stem_suffix_chain_before_ki(z);
          if (ret === 0) {
            z.c = z.l - v_27;
            break lab39;
          }
          if (ret < 0) {
            return ret;
          }
        }
      }
    }
  } while (false);
  return 1;
}

export function r_post_process_last_consonants(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  among_var = find_among_b(z, firstOf(a_23), 4, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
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
        const ret: number = slice_from_s(z, 2, s_6);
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
  }
  return 1;
}

export function r_append_U_to_stems_ending_with_d_or_g(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  let v_6: number = 0;
  z.ket = z.c;
  z.bra = z.c;
  do {
    lab0: {
      v_1 = z.l - z.c;
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 100 /* 'd' */) {
        break lab0;
      }
      z.c--;
      break;
    }
    z.c = z.l - v_1;
    if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 103 /* 'g' */) {
      return 0;
    }
    z.c--;
  } while (false);
  if (out_grouping_b_U(z, g_vowel, 97, 305, 1) < 0) {
    return 0;
  }
  do {
    lab1: {
      v_2 = z.l - z.c;
      do {
        lab2: {
          v_3 = z.l - z.c;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 97 /* 'a' */) {
            break lab2;
          }
          z.c--;
          break;
        }
        z.c = z.l - v_3;
        if (eq_s_b(z, 2, s_9) === 0) {
          break lab1;
        }
      } while (false);
      {
        const ret: number = slice_from_s(z, 2, s_10);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    }
    lab3: {
      z.c = z.l - v_2;
      do {
        lab4: {
          v_4 = z.l - z.c;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 101 /* 'e' */) {
            break lab4;
          }
          z.c--;
          break;
        }
        z.c = z.l - v_4;
        if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 105 /* 'i' */) {
          break lab3;
        }
        z.c--;
      } while (false);
      {
        const ret: number = slice_from_s(z, 1, s_11);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    }
    lab5: {
      z.c = z.l - v_2;
      do {
        lab6: {
          v_5 = z.l - z.c;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 111 /* 'o' */) {
            break lab6;
          }
          z.c--;
          break;
        }
        z.c = z.l - v_5;
        if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 117 /* 'u' */) {
          break lab5;
        }
        z.c--;
      } while (false);
      {
        const ret: number = slice_from_s(z, 1, s_12);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    }
    z.c = z.l - v_2;
    do {
      lab7: {
        v_6 = z.l - z.c;
        if (eq_s_b(z, 2, s_13) === 0) {
          break lab7;
        }
        break;
      }
      z.c = z.l - v_6;
      if (eq_s_b(z, 2, s_14) === 0) {
        return 0;
      }
    } while (false);
    {
      const ret: number = slice_from_s(z, 2, s_15);
      if (ret < 0) {
        return ret;
      }
    }
  } while (false);
  return 1;
}

export function r_is_reserved_word(z: SN_env): number {
  let v_1: number = 0;
  if (eq_s_b(z, 2, s_16) === 0) {
    return 0;
  }
  {
    lab0: {
      v_1 = z.l - z.c;
      if (eq_s_b(z, 3, s_17) === 0) {
        z.c = z.l - v_1;
        break lab0;
      }
    }
  }
  if (z.c > z.lb) {
    return 0;
  }
  return 1;
}

export function r_remove_proper_noun_suffix(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  {
    lab0: {
      v_1 = z.c;
      z.bra = z.c;
      while (true) {
        lab1: {
          v_2 = z.c;
          {
            lab2: {
              v_3 = z.c;
              if (z.c === z.l || z.p.$u8(z.c) !== 39 /* ''' */) {
                break lab2;
              }
              z.c++;
              break lab1;
            }
            z.c = v_3;
          }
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
    lab3: {
      v_4 = z.c;
      {
        const ret: number = skip_utf8(z.p, z.c, z.l, 2);
        if (ret < 0) {
          break lab3;
        }
        z.c = ret;
      }
      while (true) {
        lab4: {
          v_5 = z.c;
          if (z.c === z.l || z.p.$u8(z.c) !== 39 /* ''' */) {
            break lab4;
          }
          z.c++;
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
      z.bra = z.c;
      z.c = z.l;
      z.ket = z.c;
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
    }
    z.c = v_4;
  }
  return 1;
}

export function r_more_than_one_syllable_word(z: SN_env): number {
  {
    const v_1: number = z.c;
    {
      let i: number = 0;
      for (i = 2; i > 0; i--) {
        {
          const ret: number = out_grouping_U(z, g_vowel, 97, 305, 1);
          if (ret < 0) {
            return 0;
          }
          z.c += ret;
        }
      }
    }
    z.c = v_1;
  }
  return 1;
}

export function r_postlude(z: SN_env): number {
  let v_1: number = 0;
  z.lb = z.c;
  z.c = z.l;
  {
    lab0: {
      v_1 = z.l - z.c;
      {
        const ret: number = r_is_reserved_word(z);
        if (ret === 0) {
          break lab0;
        }
        if (ret < 0) {
          return ret;
        }
      }
      return 0;
    }
    z.c = z.l - v_1;
  }
  {
    const v_2: number = z.l - z.c;
    {
      const ret: number = r_append_U_to_stems_ending_with_d_or_g(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_2;
  }
  {
    const v_3: number = z.l - z.c;
    {
      const ret: number = r_post_process_last_consonants(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_3;
  }
  z.c = z.lb;
  return 1;
}

export function turkish_UTF_8_stem(z: SN_env): number {
  {
    const ret: number = r_remove_proper_noun_suffix(z);
    if (ret < 0) {
      return ret;
    }
  }
  {
    const ret: number = r_more_than_one_syllable_word(z);
    if (ret <= 0) {
      return ret;
    }
  }
  z.lb = z.c;
  z.c = z.l;
  {
    const v_1: number = z.l - z.c;
    {
      const ret: number = r_stem_nominal_verb_suffixes(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_1;
  }
  if ((z as any as SN_local).b_continue_stemming_noun_suffixes === 0) {
    return 0;
  }
  {
    const v_2: number = z.l - z.c;
    {
      const ret: number = r_stem_noun_suffixes(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_2;
  }
  z.c = z.lb;
  return r_postlude(z);
}

export function turkish_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).b_continue_stemming_noun_suffixes = 0;
  }
  return z;
}

export function turkish_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
