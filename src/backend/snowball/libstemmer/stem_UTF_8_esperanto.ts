// Generated from esperanto.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { eq_s, eq_s_b, find_among, find_among_b, in_grouping_b_U, out_grouping_b_U, skip_b_utf8, skip_utf8, slice_del, slice_from_s } from './utilities.ts';
import { SN_env } from '../../../include/snowball/libstemmer/api.ts';
import { among } from '../../../include/snowball/libstemmer/snowball_runtime.ts';
import { Ptr, byteArray, firstOf, structArray } from '../../../runtime/c.ts';

export const s_0: Ptr = byteArray([0xc4, 0x89], 2);
export const s_1: Ptr = byteArray([0xc4, 0x9d], 2);
export const s_2: Ptr = byteArray([0xc4, 0xa5], 2);
export const s_3: Ptr = byteArray([0xc4, 0xb5], 2);
export const s_4: Ptr = byteArray([0xc5, 0x9d], 2);
export const s_5: Ptr = byteArray([0xc5, 0xad], 2);
export const s_6: Ptr = byteArray([97 /* 'a' */], 1);
export const s_7: Ptr = byteArray([101 /* 'e' */], 1);
export const s_8: Ptr = byteArray([105 /* 'i' */], 1);
export const s_9: Ptr = byteArray([111 /* 'o' */], 1);
export const s_10: Ptr = byteArray([117 /* 'u' */], 1);
export const s_11: Ptr = byteArray([115 /* 's' */, 116 /* 't' */], 2);
export const s_12: Ptr = byteArray([101 /* 'e' */], 1);
export const s_13: Ptr = byteArray([97 /* 'a' */], 1);
export const s_14: Ptr = byteArray([117 /* 'u' */, 110 /* 'n' */], 2);
export const s_15: Ptr = byteArray([117 /* 'u' */], 1);
export const s_16: Ptr = byteArray([97 /* 'a' */, 0xc5, 0xad], 3);
export const s_17: Ptr = byteArray([111 /* 'o' */], 1);
export const s_0_1: Ptr = byteArray([45 /* '-' */], 1);
export const s_0_2: Ptr = byteArray([99 /* 'c' */, 120 /* 'x' */], 2);
export const s_0_3: Ptr = byteArray([103 /* 'g' */, 120 /* 'x' */], 2);
export const s_0_4: Ptr = byteArray([104 /* 'h' */, 120 /* 'x' */], 2);
export const s_0_5: Ptr = byteArray([106 /* 'j' */, 120 /* 'x' */], 2);
export const s_0_6: Ptr = byteArray([113 /* 'q' */], 1);
export const s_0_7: Ptr = byteArray([115 /* 's' */, 120 /* 'x' */], 2);
export const s_0_8: Ptr = byteArray([117 /* 'u' */, 120 /* 'x' */], 2);
export const s_0_9: Ptr = byteArray([119 /* 'w' */], 1);
export const s_0_10: Ptr = byteArray([120 /* 'x' */], 1);
export const s_0_11: Ptr = byteArray([121 /* 'y' */], 1);
export const s_0_12: Ptr = byteArray([0xc3, 0xa1], 2);
export const s_0_13: Ptr = byteArray([0xc3, 0xa9], 2);
export const s_0_14: Ptr = byteArray([0xc3, 0xad], 2);
export const s_0_15: Ptr = byteArray([0xc3, 0xb3], 2);
export const s_0_16: Ptr = byteArray([0xc3, 0xba], 2);
export const a_0: among[] = structArray(among, 17, [{ s_size: 0, s: null, substring_i: 0, result: 14, function: 0 }, { s_size: 1, s: s_0_1, substring_i: -1, result: 13, function: 0 }, { s_size: 2, s: s_0_2, substring_i: -2, result: 1, function: 0 }, { s_size: 2, s: s_0_3, substring_i: -3, result: 2, function: 0 }, { s_size: 2, s: s_0_4, substring_i: -4, result: 3, function: 0 }, { s_size: 2, s: s_0_5, substring_i: -5, result: 4, function: 0 }, { s_size: 1, s: s_0_6, substring_i: -6, result: 12, function: 0 }, { s_size: 2, s: s_0_7, substring_i: -7, result: 5, function: 0 }, { s_size: 2, s: s_0_8, substring_i: -8, result: 6, function: 0 }, { s_size: 1, s: s_0_9, substring_i: -9, result: 12, function: 0 }, { s_size: 1, s: s_0_10, substring_i: -10, result: 12, function: 0 }, { s_size: 1, s: s_0_11, substring_i: -11, result: 12, function: 0 }, { s_size: 2, s: s_0_12, substring_i: -12, result: 7, function: 0 }, { s_size: 2, s: s_0_13, substring_i: -13, result: 8, function: 0 }, { s_size: 2, s: s_0_14, substring_i: -14, result: 9, function: 0 }, { s_size: 2, s: s_0_15, substring_i: -15, result: 10, function: 0 }, { s_size: 2, s: s_0_16, substring_i: -16, result: 11, function: 0 }]);
export const s_1_0: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */], 2);
export const s_1_1: Ptr = byteArray([105 /* 'i' */], 1);
export const s_1_2: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */], 2);
export const s_1_3: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */], 2);
export const s_1_4: Ptr = byteArray([117 /* 'u' */], 1);
export const s_1_5: Ptr = byteArray([117 /* 'u' */, 115 /* 's' */], 2);
export const a_1: among[] = structArray(among, 6, [{ s_size: 2, s: s_1_0, substring_i: 0, result: -1, function: 0 }, { s_size: 1, s: s_1_1, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_2, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_1_3, substring_i: 0, result: -1, function: 0 }, { s_size: 1, s: s_1_4, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_5, substring_i: -1, result: -1, function: 0 }]);
export const s_2_0: Ptr = byteArray([99 /* 'c' */, 105 /* 'i' */], 2);
export const s_2_1: Ptr = byteArray([103 /* 'g' */, 105 /* 'i' */], 2);
export const s_2_2: Ptr = byteArray([104 /* 'h' */, 105 /* 'i' */], 2);
export const s_2_3: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */], 2);
export const s_2_4: Ptr = byteArray([105 /* 'i' */, 108 /* 'l' */, 105 /* 'i' */], 3);
export const s_2_5: Ptr = byteArray([0xc5, 0x9d, 108 /* 'l' */, 105 /* 'i' */], 4);
export const s_2_6: Ptr = byteArray([109 /* 'm' */, 105 /* 'i' */], 2);
export const s_2_7: Ptr = byteArray([110 /* 'n' */, 105 /* 'i' */], 2);
export const s_2_8: Ptr = byteArray([111 /* 'o' */, 110 /* 'n' */, 105 /* 'i' */], 3);
export const s_2_9: Ptr = byteArray([114 /* 'r' */, 105 /* 'i' */], 2);
export const s_2_10: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */], 2);
export const s_2_11: Ptr = byteArray([118 /* 'v' */, 105 /* 'i' */], 2);
export const s_2_12: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 105 /* 'i' */], 3);
export const s_2_13: Ptr = byteArray([0xc4, 0x9d, 105 /* 'i' */], 3);
export const s_2_14: Ptr = byteArray([0xc5, 0x9d, 105 /* 'i' */], 3);
export const s_2_15: Ptr = byteArray([105 /* 'i' */, 0xc5, 0x9d, 105 /* 'i' */], 4);
export const s_2_16: Ptr = byteArray([109 /* 'm' */, 97 /* 'a' */, 108 /* 'l' */, 0xc5, 0x9d, 105 /* 'i' */], 6);
export const a_2: among[] = structArray(among, 17, [{ s_size: 2, s: s_2_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_1, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_2, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_3, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_2_4, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_2_5, substring_i: -2, result: -1, function: 0 }, { s_size: 2, s: s_2_6, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_7, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_2_8, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_2_9, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_10, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_11, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_2_12, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_2_13, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_2_14, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_2_15, substring_i: -1, result: -1, function: 0 }, { s_size: 6, s: s_2_16, substring_i: -2, result: -1, function: 0 }]);
export const s_3_0: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 98 /* 'b' */], 3);
export const s_3_1: Ptr = byteArray([98 /* 'b' */, 97 /* 'a' */, 108 /* 'l' */, 100 /* 'd' */], 4);
export const s_3_2: Ptr = byteArray([109 /* 'm' */, 97 /* 'a' */, 108 /* 'l' */, 98 /* 'b' */, 97 /* 'a' */, 108 /* 'l' */, 100 /* 'd' */], 7);
export const s_3_3: Ptr = byteArray([109 /* 'm' */, 111 /* 'o' */, 114 /* 'r' */, 103 /* 'g' */], 4);
export const s_3_4: Ptr = byteArray([112 /* 'p' */, 111 /* 'o' */, 115 /* 's' */, 116 /* 't' */, 109 /* 'm' */, 111 /* 'o' */, 114 /* 'r' */, 103 /* 'g' */], 8);
export const s_3_5: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 105 /* 'i' */], 3);
export const s_3_6: Ptr = byteArray([104 /* 'h' */, 111 /* 'o' */, 100 /* 'd' */, 105 /* 'i' */], 4);
export const s_3_7: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 107 /* 'k' */], 3);
export const s_3_8: Ptr = byteArray([0xc4, 0x89, 105 /* 'i' */, 114 /* 'r' */, 107 /* 'k' */], 5);
export const s_3_9: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 116 /* 't' */, 0xc4, 0x89, 105 /* 'i' */, 114 /* 'r' */, 107 /* 'k' */], 8);
export const s_3_10: Ptr = byteArray([112 /* 'p' */, 114 /* 'r' */, 101 /* 'e' */, 115 /* 's' */, 107 /* 'k' */], 5);
export const s_3_11: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_3_12: Ptr = byteArray([97 /* 'a' */, 112 /* 'p' */, 101 /* 'e' */, 110 /* 'n' */], 4);
export const s_3_13: Ptr = byteArray([104 /* 'h' */, 105 /* 'i' */, 101 /* 'e' */, 114 /* 'r' */], 4);
export const s_3_14: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */, 97 /* 'a' */, 0xc5, 0xad, 104 /* 'h' */, 105 /* 'i' */, 101 /* 'e' */, 114 /* 'r' */], 10);
export const s_3_15: Ptr = byteArray([109 /* 'm' */, 97 /* 'a' */, 108 /* 'l' */, 103 /* 'g' */, 114 /* 'r' */], 5);
export const s_3_16: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 107 /* 'k' */, 111 /* 'o' */, 114 /* 'r' */], 5);
export const s_3_17: Ptr = byteArray([107 /* 'k' */, 111 /* 'o' */, 110 /* 'n' */, 116 /* 't' */, 114 /* 'r' */], 5);
export const s_3_18: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 115 /* 's' */, 116 /* 't' */, 97 /* 'a' */, 116 /* 't' */], 6);
export const s_3_19: Ptr = byteArray([107 /* 'k' */, 118 /* 'v' */, 97 /* 'a' */, 122 /* 'z' */], 4);
export const a_3: among[] = structArray(among, 20, [{ s_size: 3, s: s_3_0, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_3_1, substring_i: 0, result: -1, function: 0 }, { s_size: 7, s: s_3_2, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_3_3, substring_i: 0, result: -1, function: 0 }, { s_size: 8, s: s_3_4, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_3_5, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_3_6, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_3_7, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_3_8, substring_i: 0, result: -1, function: 0 }, { s_size: 8, s: s_3_9, substring_i: -1, result: -1, function: 0 }, { s_size: 5, s: s_3_10, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_3_11, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_3_12, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_3_13, substring_i: 0, result: -1, function: 0 }, { s_size: 10, s: s_3_14, substring_i: -1, result: -1, function: 0 }, { s_size: 5, s: s_3_15, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_3_16, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_3_17, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_3_18, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_3_19, substring_i: 0, result: -1, function: 0 }]);
export const s_4_0: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 105 /* 'i' */, 117 /* 'u' */], 4);
export const s_4_1: Ptr = byteArray([117 /* 'u' */, 110 /* 'n' */, 117 /* 'u' */], 3);
export const a_4: among[] = structArray(among, 2, [{ s_size: 4, s: s_4_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_4_1, substring_i: 0, result: -1, function: 0 }]);
export const s_5_0: Ptr = byteArray([97 /* 'a' */, 104 /* 'h' */, 97 /* 'a' */], 3);
export const s_5_1: Ptr = byteArray([104 /* 'h' */, 97 /* 'a' */, 104 /* 'h' */, 97 /* 'a' */], 4);
export const s_5_2: Ptr = byteArray([104 /* 'h' */, 97 /* 'a' */, 108 /* 'l' */, 101 /* 'e' */, 108 /* 'l' */, 117 /* 'u' */, 106 /* 'j' */, 97 /* 'a' */], 8);
export const s_5_3: Ptr = byteArray([104 /* 'h' */, 111 /* 'o' */, 108 /* 'l' */, 97 /* 'a' */], 4);
export const s_5_4: Ptr = byteArray([104 /* 'h' */, 111 /* 'o' */, 115 /* 's' */, 97 /* 'a' */, 110 /* 'n' */, 97 /* 'a' */], 6);
export const s_5_5: Ptr = byteArray([109 /* 'm' */, 97 /* 'a' */, 108 /* 'l' */, 116 /* 't' */, 114 /* 'r' */, 97 /* 'a' */], 6);
export const s_5_6: Ptr = byteArray([104 /* 'h' */, 117 /* 'u' */, 114 /* 'r' */, 97 /* 'a' */], 4);
export const s_5_7: Ptr = byteArray([0xc4, 0xa5, 97 /* 'a' */, 0xc4, 0xa5, 97 /* 'a' */], 6);
export const s_5_8: Ptr = byteArray([101 /* 'e' */, 107 /* 'k' */, 100 /* 'd' */, 101 /* 'e' */], 4);
export const s_5_9: Ptr = byteArray([101 /* 'e' */, 108 /* 'l' */, 100 /* 'd' */, 101 /* 'e' */], 4);
export const s_5_10: Ptr = byteArray([100 /* 'd' */, 105 /* 'i' */, 115 /* 's' */, 100 /* 'd' */, 101 /* 'e' */], 5);
export const s_5_11: Ptr = byteArray([101 /* 'e' */, 104 /* 'h' */, 101 /* 'e' */], 3);
export const s_5_12: Ptr = byteArray([109 /* 'm' */, 97 /* 'a' */, 108 /* 'l' */, 116 /* 't' */, 114 /* 'r' */, 101 /* 'e' */], 6);
export const s_5_13: Ptr = byteArray([100 /* 'd' */, 105 /* 'i' */, 114 /* 'r' */, 108 /* 'l' */, 105 /* 'i' */, 100 /* 'd' */, 105 /* 'i' */, 100 /* 'd' */, 105 /* 'i' */], 9);
export const s_5_14: Ptr = byteArray([109 /* 'm' */, 97 /* 'a' */, 108 /* 'l' */, 112 /* 'p' */, 108 /* 'l' */, 105 /* 'i' */], 6);
export const s_5_15: Ptr = byteArray([109 /* 'm' */, 97 /* 'a' */, 108 /* 'l' */, 0xc4, 0x89, 105 /* 'i' */], 6);
export const s_5_16: Ptr = byteArray([109 /* 'm' */, 97 /* 'a' */, 108 /* 'l' */, 107 /* 'k' */, 97 /* 'a' */, 106 /* 'j' */], 6);
export const s_5_17: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */], 4);
export const s_5_18: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_5_19: Ptr = byteArray([111 /* 'o' */, 104 /* 'h' */, 111 /* 'o' */], 3);
export const s_5_20: Ptr = byteArray([109 /* 'm' */, 97 /* 'a' */, 108 /* 'l' */, 116 /* 't' */, 114 /* 'r' */, 111 /* 'o' */], 6);
export const s_5_21: Ptr = byteArray([109 /* 'm' */, 105 /* 'i' */, 110 /* 'n' */, 117 /* 'u' */, 115 /* 's' */], 5);
export const s_5_22: Ptr = byteArray([117 /* 'u' */, 104 /* 'h' */, 117 /* 'u' */], 3);
export const s_5_23: Ptr = byteArray([109 /* 'm' */, 117 /* 'u' */, 117 /* 'u' */], 3);
export const a_5: among[] = structArray(among, 24, [{ s_size: 3, s: s_5_0, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_5_1, substring_i: -1, result: -1, function: 0 }, { s_size: 8, s: s_5_2, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_5_3, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_5_4, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_5_5, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_5_6, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_5_7, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_5_8, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_5_9, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_5_10, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_5_11, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_5_12, substring_i: 0, result: -1, function: 0 }, { s_size: 9, s: s_5_13, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_5_14, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_5_15, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_5_16, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_5_17, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_5_18, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_5_19, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_5_20, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_5_21, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_5_22, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_5_23, substring_i: 0, result: -1, function: 0 }]);
export const s_6_0: Ptr = byteArray([116 /* 't' */, 114 /* 'r' */, 105 /* 'i' */], 3);
export const s_6_1: Ptr = byteArray([100 /* 'd' */, 117 /* 'u' */], 2);
export const s_6_2: Ptr = byteArray([117 /* 'u' */, 110 /* 'n' */, 117 /* 'u' */], 3);
export const a_6: among[] = structArray(among, 3, [{ s_size: 3, s: s_6_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_6_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_6_2, substring_i: 0, result: -1, function: 0 }]);
export const s_7_0: Ptr = byteArray([100 /* 'd' */, 101 /* 'e' */, 107 /* 'k' */], 3);
export const s_7_1: Ptr = byteArray([99 /* 'c' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 4);
export const a_7: among[] = structArray(among, 2, [{ s_size: 3, s: s_7_0, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_7_1, substring_i: 0, result: -1, function: 0 }]);
export const s_8_0: Ptr = byteArray([107 /* 'k' */], 1);
export const s_8_1: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 108 /* 'l' */, 107 /* 'k' */], 4);
export const s_8_2: Ptr = byteArray([110 /* 'n' */, 101 /* 'e' */, 110 /* 'n' */], 3);
export const s_8_3: Ptr = byteArray([116 /* 't' */], 1);
export const s_8_4: Ptr = byteArray([109 /* 'm' */, 117 /* 'u' */, 108 /* 'l' */, 116 /* 't' */], 4);
export const s_8_5: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */, 109 /* 'm' */, 116 /* 't' */], 4);
export const s_8_6: Ptr = byteArray([0xc4, 0x89], 2);
export const a_8: among[] = structArray(among, 7, [{ s_size: 1, s: s_8_0, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_8_1, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_8_2, substring_i: 0, result: -1, function: 0 }, { s_size: 1, s: s_8_3, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_8_4, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_8_5, substring_i: -2, result: -1, function: 0 }, { s_size: 2, s: s_8_6, substring_i: 0, result: -1, function: 0 }]);
export const s_9_0: Ptr = byteArray([97 /* 'a' */], 1);
export const s_9_1: Ptr = byteArray([101 /* 'e' */], 1);
export const s_9_2: Ptr = byteArray([105 /* 'i' */], 1);
export const s_9_3: Ptr = byteArray([106 /* 'j' */], 1);
export const s_9_4: Ptr = byteArray([97 /* 'a' */, 106 /* 'j' */], 2);
export const s_9_5: Ptr = byteArray([111 /* 'o' */, 106 /* 'j' */], 2);
export const s_9_6: Ptr = byteArray([110 /* 'n' */], 1);
export const s_9_7: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */], 2);
export const s_9_8: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */], 2);
export const s_9_9: Ptr = byteArray([106 /* 'j' */, 110 /* 'n' */], 2);
export const s_9_10: Ptr = byteArray([97 /* 'a' */, 106 /* 'j' */, 110 /* 'n' */], 3);
export const s_9_11: Ptr = byteArray([111 /* 'o' */, 106 /* 'j' */, 110 /* 'n' */], 3);
export const s_9_12: Ptr = byteArray([111 /* 'o' */, 110 /* 'n' */], 2);
export const s_9_13: Ptr = byteArray([111 /* 'o' */], 1);
export const s_9_14: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */], 2);
export const s_9_15: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */], 2);
export const s_9_16: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */], 2);
export const s_9_17: Ptr = byteArray([117 /* 'u' */, 115 /* 's' */], 2);
export const s_9_18: Ptr = byteArray([117 /* 'u' */], 1);
export const a_9: among[] = structArray(among, 19, [{ s_size: 1, s: s_9_0, substring_i: 0, result: -1, function: 0 }, { s_size: 1, s: s_9_1, substring_i: 0, result: -1, function: 0 }, { s_size: 1, s: s_9_2, substring_i: 0, result: -1, function: 0 }, { s_size: 1, s: s_9_3, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_9_4, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_9_5, substring_i: -2, result: -1, function: 0 }, { s_size: 1, s: s_9_6, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_9_7, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_9_8, substring_i: -2, result: -1, function: 0 }, { s_size: 2, s: s_9_9, substring_i: -3, result: 1, function: 0 }, { s_size: 3, s: s_9_10, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_9_11, substring_i: -2, result: -1, function: 0 }, { s_size: 2, s: s_9_12, substring_i: -6, result: -1, function: 0 }, { s_size: 1, s: s_9_13, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_9_14, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_9_15, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_9_16, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_9_17, substring_i: 0, result: -1, function: 0 }, { s_size: 1, s: s_9_18, substring_i: 0, result: -1, function: 0 }]);
export const g_vowel: Ptr = byteArray([17, 65, 16], 3);
export const g_aou: Ptr = byteArray([1, 64, 16], 3);
export const g_digit: Ptr = byteArray([255, 3], 2);

export function r_canonical_form(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  let b_foreign: number = 0;
  b_foreign = 0;
  while (true) {
    lab0: {
      v_1 = z.c;
      z.bra = z.c;
      among_var = find_among(z, firstOf(a_0), 17, null);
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
            const ret: number = slice_from_s(z, 1, s_6);
            if (ret < 0) {
              return ret;
            }
          }
          b_foreign = 1;
          break;
        case 8:
          {
            const ret: number = slice_from_s(z, 1, s_7);
            if (ret < 0) {
              return ret;
            }
          }
          b_foreign = 1;
          break;
        case 9:
          {
            const ret: number = slice_from_s(z, 1, s_8);
            if (ret < 0) {
              return ret;
            }
          }
          b_foreign = 1;
          break;
        case 10:
          {
            const ret: number = slice_from_s(z, 1, s_9);
            if (ret < 0) {
              return ret;
            }
          }
          b_foreign = 1;
          break;
        case 11:
          {
            const ret: number = slice_from_s(z, 1, s_10);
            if (ret < 0) {
              return ret;
            }
          }
          b_foreign = 1;
          break;
        case 12:
          b_foreign = 1;
          break;
        case 13:
          b_foreign = 0;
          break;
        case 14:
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
  return +(b_foreign === 0);
}

export function r_initial_apostrophe(z: SN_env): number {
  z.bra = z.c;
  if (z.c === z.l || z.p.$u8(z.c) !== 39 /* ''' */) {
    return 0;
  }
  z.c++;
  z.ket = z.c;
  if (eq_s(z, 2, s_11) === 0) {
    return 0;
  }
  if (z.c >= z.l || z.p.$u8(z.c + 0) >> 5 !== 3 || (2130434 >> (z.p.$u8(z.c + 0) & 0x1f) & 1) === 0) {
    return 0;
  }
  if (find_among(z, firstOf(a_1), 6, null) === 0) {
    return 0;
  }
  if (z.c < z.l) {
    return 0;
  }
  {
    const ret: number = slice_from_s(z, 1, s_12);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_pronoun(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  z.ket = z.c;
  {
    lab0: {
      v_1 = z.l - z.c;
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 110 /* 'n' */) {
        z.c = z.l - v_1;
        break lab0;
      }
      z.c--;
    }
  }
  z.bra = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 105) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_2), 17, null) === 0) {
    return 0;
  }
  do {
    lab1: {
      v_2 = z.l - z.c;
      if (z.c > z.lb) {
        break lab1;
      }
      break;
    }
    z.c = z.l - v_2;
    if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 45 /* '-' */) {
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
  return 1;
}

export function r_final_apostrophe(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  z.ket = z.c;
  if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 39 /* ''' */) {
    return 0;
  }
  z.c--;
  z.bra = z.c;
  do {
    lab0: {
      v_1 = z.l - z.c;
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 108 /* 'l' */) {
        break lab0;
      }
      z.c--;
      if (z.c > z.lb) {
        break lab0;
      }
      {
        const ret: number = slice_from_s(z, 1, s_13);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    }
    lab1: {
      z.c = z.l - v_1;
      if (eq_s_b(z, 2, s_14) === 0) {
        break lab1;
      }
      if (z.c > z.lb) {
        break lab1;
      }
      {
        const ret: number = slice_from_s(z, 1, s_15);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    }
    lab2: {
      z.c = z.l - v_1;
      if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (68438676 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
        break lab2;
      }
      if (find_among_b(z, firstOf(a_3), 20, null) === 0) {
        break lab2;
      }
      do {
        lab3: {
          v_2 = z.l - z.c;
          if (z.c > z.lb) {
            break lab3;
          }
          break;
        }
        z.c = z.l - v_2;
        if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 45 /* '-' */) {
          break lab2;
        }
        z.c--;
      } while (false);
      {
        const ret: number = slice_from_s(z, 3, s_16);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    }
    z.c = z.l - v_1;
    {
      const ret: number = slice_from_s(z, 1, s_17);
      if (ret < 0) {
        return ret;
      }
    }
  } while (false);
  return 1;
}

export function r_ujn_suffix(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let v_3: number = 0;
  z.ket = z.c;
  {
    lab0: {
      v_1 = z.l - z.c;
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 110 /* 'n' */) {
        z.c = z.l - v_1;
        break lab0;
      }
      z.c--;
    }
  }
  {
    lab1: {
      v_2 = z.l - z.c;
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 106 /* 'j' */) {
        z.c = z.l - v_2;
        break lab1;
      }
      z.c--;
    }
  }
  z.bra = z.c;
  if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) !== 117) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_4), 2, null) === 0) {
    return 0;
  }
  do {
    lab2: {
      v_3 = z.l - z.c;
      if (z.c > z.lb) {
        break lab2;
      }
      break;
    }
    z.c = z.l - v_3;
    if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 45 /* '-' */) {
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
  return 1;
}

export function r_uninflected(z: SN_env): number {
  let v_1: number = 0;
  if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (2672162 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_5), 24, null) === 0) {
    return 0;
  }
  do {
    lab0: {
      v_1 = z.l - z.c;
      if (z.c > z.lb) {
        break lab0;
      }
      break;
    }
    z.c = z.l - v_1;
    if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 45 /* '-' */) {
      return 0;
    }
    z.c--;
  } while (false);
  return 1;
}

export function r_merged_numeral(z: SN_env): number {
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 105 && z.p.$u8(z.c - 1) !== 117) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_6), 3, null) === 0) {
    return 0;
  }
  if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) !== 107 && z.p.$u8(z.c - 1) !== 116) {
    return 0;
  }
  return +(find_among_b(z, firstOf(a_7), 2, null) !== 0);
}

export function r_correlative(z: SN_env): number {
  let v_2: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  let v_6: number = 0;
  let v_7: number = 0;
  z.ket = z.c;
  z.bra = z.c;
  {
    const v_1: number = z.l - z.c;
    do {
      lab0: {
        v_2 = z.l - z.c;
        {
          lab1: {
            v_3 = z.l - z.c;
            if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 110 /* 'n' */) {
              z.c = z.l - v_3;
              break lab1;
            }
            z.c--;
          }
        }
        z.bra = z.c;
        if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 101 /* 'e' */) {
          break lab0;
        }
        z.c--;
        break;
      }
      z.c = z.l - v_2;
      {
        lab2: {
          v_4 = z.l - z.c;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 110 /* 'n' */) {
            z.c = z.l - v_4;
            break lab2;
          }
          z.c--;
        }
      }
      {
        lab3: {
          v_5 = z.l - z.c;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 106 /* 'j' */) {
            z.c = z.l - v_5;
            break lab3;
          }
          z.c--;
        }
      }
      z.bra = z.c;
      if (in_grouping_b_U(z, g_aou, 97, 117, 0)) {
        return 0;
      }
    } while (false);
    if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 105 /* 'i' */) {
      return 0;
    }
    z.c--;
    {
      lab4: {
        v_6 = z.l - z.c;
        if (find_among_b(z, firstOf(a_8), 7, null) === 0) {
          z.c = z.l - v_6;
          break lab4;
        }
      }
    }
    do {
      lab5: {
        v_7 = z.l - z.c;
        if (z.c > z.lb) {
          break lab5;
        }
        break;
      }
      z.c = z.l - v_7;
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 45 /* '-' */) {
        return 0;
      }
      z.c--;
    } while (false);
    z.c = z.l - v_1;
  }
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_long_word(z: SN_env): number {
  let v_1: number = 0;
  do {
    lab0: {
      v_1 = z.l - z.c;
      {
        let i: number = 0;
        for (i = 2; i > 0; i--) {
          {
            const ret: number = out_grouping_b_U(z, g_vowel, 97, 117, 1);
            if (ret < 0) {
              break lab0;
            }
            z.c -= ret;
          }
        }
      }
      break;
    }
    lab1: {
      z.c = z.l - v_1;
      while (true) {
        lab2: {
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 45 /* '-' */) {
            break lab2;
          }
          z.c--;
          break;
        }
        {
          const ret: number = skip_b_utf8(z.p, z.c, z.lb, 1);
          if (ret < 0) {
            break lab1;
          }
          z.c = ret;
        }
      }
      {
        const ret: number = skip_b_utf8(z.p, z.c, z.lb, 1);
        if (ret < 0) {
          break lab1;
        }
        z.c = ret;
      }
      break;
    }
    z.c = z.l - v_1;
    {
      const ret: number = out_grouping_b_U(z, g_digit, 48, 57, 1);
      if (ret < 0) {
        return 0;
      }
      z.c -= ret;
    }
  } while (false);
  return 1;
}

export function r_standard_suffix(z: SN_env): number {
  let v_2: number = 0;
  let v_3: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (2672162 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_9), 19, null);
  if (among_var === 0) {
    return 0;
  }
  switch (among_var) {
    case 1:
      {
        const v_1: number = z.l - z.c;
        do {
          lab0: {
            v_2 = z.l - z.c;
            if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 45 /* '-' */) {
              break lab0;
            }
            z.c--;
            break;
          }
          z.c = z.l - v_2;
          if (in_grouping_b_U(z, g_digit, 48, 57, 0)) {
            return 0;
          }
        } while (false);
        z.c = z.l - v_1;
      }
      break;
  }
  {
    lab1: {
      v_3 = z.l - z.c;
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 45 /* '-' */) {
        z.c = z.l - v_3;
        break lab1;
      }
      z.c--;
    }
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

export function esperanto_UTF_8_stem(z: SN_env): number {
  let v_3: number = 0;
  let v_5: number = 0;
  let v_6: number = 0;
  let v_7: number = 0;
  let v_8: number = 0;
  {
    const v_1: number = z.c;
    {
      const ret: number = r_canonical_form(z);
      if (ret <= 0) {
        return ret;
      }
    }
    z.c = v_1;
  }
  {
    const v_2: number = z.c;
    {
      const ret: number = r_initial_apostrophe(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_2;
  }
  z.lb = z.c;
  z.c = z.l;
  {
    lab0: {
      v_3 = z.l - z.c;
      {
        const ret: number = r_pronoun(z);
        if (ret === 0) {
          break lab0;
        }
        if (ret < 0) {
          return ret;
        }
      }
      return 0;
    }
    z.c = z.l - v_3;
  }
  {
    const v_4: number = z.l - z.c;
    {
      const ret: number = r_final_apostrophe(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_4;
  }
  {
    lab1: {
      v_5 = z.l - z.c;
      {
        const ret: number = r_correlative(z);
        if (ret === 0) {
          break lab1;
        }
        if (ret < 0) {
          return ret;
        }
      }
      return 0;
    }
    z.c = z.l - v_5;
  }
  {
    lab2: {
      v_6 = z.l - z.c;
      {
        const ret: number = r_uninflected(z);
        if (ret === 0) {
          break lab2;
        }
        if (ret < 0) {
          return ret;
        }
      }
      return 0;
    }
    z.c = z.l - v_6;
  }
  {
    lab3: {
      v_7 = z.l - z.c;
      {
        const ret: number = r_merged_numeral(z);
        if (ret === 0) {
          break lab3;
        }
        if (ret < 0) {
          return ret;
        }
      }
      return 0;
    }
    z.c = z.l - v_7;
  }
  {
    lab4: {
      v_8 = z.l - z.c;
      {
        const ret: number = r_ujn_suffix(z);
        if (ret === 0) {
          break lab4;
        }
        if (ret < 0) {
          return ret;
        }
      }
      return 0;
    }
    z.c = z.l - v_8;
  }
  {
    const v_9: number = z.l - z.c;
    {
      const ret: number = r_long_word(z);
      if (ret <= 0) {
        return ret;
      }
    }
    z.c = z.l - v_9;
  }
  {
    const ret: number = r_standard_suffix(z);
    if (ret <= 0) {
      return ret;
    }
  }
  z.c = z.lb;
  return 1;
}

export function esperanto_UTF_8_create_env(): SN_env {
  return SN_new_env(SN_env.$size);
}

export function esperanto_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
