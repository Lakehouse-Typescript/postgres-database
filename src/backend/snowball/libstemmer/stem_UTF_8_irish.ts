// Generated from irish.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { find_among, find_among_b, in_grouping_U, out_grouping_U, slice_del, slice_from_s } from './utilities.ts';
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

export const s_0: Ptr = byteArray([102 /* 'f' */], 1);
export const s_1: Ptr = byteArray([115 /* 's' */], 1);
export const s_2: Ptr = byteArray([98 /* 'b' */], 1);
export const s_3: Ptr = byteArray([99 /* 'c' */], 1);
export const s_4: Ptr = byteArray([100 /* 'd' */], 1);
export const s_5: Ptr = byteArray([103 /* 'g' */], 1);
export const s_6: Ptr = byteArray([112 /* 'p' */], 1);
export const s_7: Ptr = byteArray([116 /* 't' */], 1);
export const s_8: Ptr = byteArray([109 /* 'm' */], 1);
export const s_9: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 99 /* 'c' */], 3);
export const s_10: Ptr = byteArray([103 /* 'g' */, 105 /* 'i' */, 110 /* 'n' */], 3);
export const s_11: Ptr = byteArray([103 /* 'g' */, 114 /* 'r' */, 97 /* 'a' */, 102 /* 'f' */], 4);
export const s_12: Ptr = byteArray([112 /* 'p' */, 97 /* 'a' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_13: Ptr = byteArray([0xc3, 0xb3, 105 /* 'i' */, 100 /* 'd' */], 4);
export const s_0_0: Ptr = byteArray([98 /* 'b' */, 39 /* ''' */], 2);
export const s_0_1: Ptr = byteArray([98 /* 'b' */, 104 /* 'h' */], 2);
export const s_0_2: Ptr = byteArray([98 /* 'b' */, 104 /* 'h' */, 102 /* 'f' */], 3);
export const s_0_3: Ptr = byteArray([98 /* 'b' */, 112 /* 'p' */], 2);
export const s_0_4: Ptr = byteArray([99 /* 'c' */, 104 /* 'h' */], 2);
export const s_0_5: Ptr = byteArray([100 /* 'd' */, 39 /* ''' */], 2);
export const s_0_6: Ptr = byteArray([100 /* 'd' */, 39 /* ''' */, 102 /* 'f' */, 104 /* 'h' */], 4);
export const s_0_7: Ptr = byteArray([100 /* 'd' */, 104 /* 'h' */], 2);
export const s_0_8: Ptr = byteArray([100 /* 'd' */, 116 /* 't' */], 2);
export const s_0_9: Ptr = byteArray([102 /* 'f' */, 104 /* 'h' */], 2);
export const s_0_10: Ptr = byteArray([103 /* 'g' */, 99 /* 'c' */], 2);
export const s_0_11: Ptr = byteArray([103 /* 'g' */, 104 /* 'h' */], 2);
export const s_0_12: Ptr = byteArray([104 /* 'h' */, 45 /* '-' */], 2);
export const s_0_13: Ptr = byteArray([109 /* 'm' */, 39 /* ''' */], 2);
export const s_0_14: Ptr = byteArray([109 /* 'm' */, 98 /* 'b' */], 2);
export const s_0_15: Ptr = byteArray([109 /* 'm' */, 104 /* 'h' */], 2);
export const s_0_16: Ptr = byteArray([110 /* 'n' */, 45 /* '-' */], 2);
export const s_0_17: Ptr = byteArray([110 /* 'n' */, 100 /* 'd' */], 2);
export const s_0_18: Ptr = byteArray([110 /* 'n' */, 103 /* 'g' */], 2);
export const s_0_19: Ptr = byteArray([112 /* 'p' */, 104 /* 'h' */], 2);
export const s_0_20: Ptr = byteArray([115 /* 's' */, 104 /* 'h' */], 2);
export const s_0_21: Ptr = byteArray([116 /* 't' */, 45 /* '-' */], 2);
export const s_0_22: Ptr = byteArray([116 /* 't' */, 104 /* 'h' */], 2);
export const s_0_23: Ptr = byteArray([116 /* 't' */, 115 /* 's' */], 2);
export const a_0: among[] = structArray(among, 24, [{ s_size: 2, s: s_0_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_1, substring_i: 0, result: 4, function: 0 }, { s_size: 3, s: s_0_2, substring_i: -1, result: 2, function: 0 }, { s_size: 2, s: s_0_3, substring_i: 0, result: 8, function: 0 }, { s_size: 2, s: s_0_4, substring_i: 0, result: 5, function: 0 }, { s_size: 2, s: s_0_5, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_6, substring_i: -1, result: 2, function: 0 }, { s_size: 2, s: s_0_7, substring_i: 0, result: 6, function: 0 }, { s_size: 2, s: s_0_8, substring_i: 0, result: 9, function: 0 }, { s_size: 2, s: s_0_9, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_0_10, substring_i: 0, result: 5, function: 0 }, { s_size: 2, s: s_0_11, substring_i: 0, result: 7, function: 0 }, { s_size: 2, s: s_0_12, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_13, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_14, substring_i: 0, result: 4, function: 0 }, { s_size: 2, s: s_0_15, substring_i: 0, result: 10, function: 0 }, { s_size: 2, s: s_0_16, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_17, substring_i: 0, result: 6, function: 0 }, { s_size: 2, s: s_0_18, substring_i: 0, result: 7, function: 0 }, { s_size: 2, s: s_0_19, substring_i: 0, result: 8, function: 0 }, { s_size: 2, s: s_0_20, substring_i: 0, result: 3, function: 0 }, { s_size: 2, s: s_0_21, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_22, substring_i: 0, result: 9, function: 0 }, { s_size: 2, s: s_0_23, substring_i: 0, result: 3, function: 0 }]);
export const s_1_0: Ptr = byteArray([0xc3, 0xad, 111 /* 'o' */, 99 /* 'c' */, 104 /* 'h' */, 116 /* 't' */, 97 /* 'a' */], 7);
export const s_1_1: Ptr = byteArray([97 /* 'a' */, 0xc3, 0xad, 111 /* 'o' */, 99 /* 'c' */, 104 /* 'h' */, 116 /* 't' */, 97 /* 'a' */], 8);
export const s_1_2: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 101 /* 'e' */], 3);
export const s_1_3: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 114 /* 'r' */, 101 /* 'e' */], 4);
export const s_1_4: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 104 /* 'h' */], 3);
export const s_1_5: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */, 98 /* 'b' */, 104 /* 'h' */], 4);
export const s_1_6: Ptr = byteArray([105 /* 'i' */, 98 /* 'b' */, 104 /* 'h' */], 3);
export const s_1_7: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 98 /* 'b' */, 104 /* 'h' */], 4);
export const s_1_8: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 104 /* 'h' */], 3);
export const s_1_9: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */, 109 /* 'm' */, 104 /* 'h' */], 4);
export const s_1_10: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 104 /* 'h' */], 3);
export const s_1_11: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 109 /* 'm' */, 104 /* 'h' */], 4);
export const s_1_12: Ptr = byteArray([0xc3, 0xad, 111 /* 'o' */, 99 /* 'c' */, 104 /* 'h' */, 116 /* 't' */], 6);
export const s_1_13: Ptr = byteArray([97 /* 'a' */, 0xc3, 0xad, 111 /* 'o' */, 99 /* 'c' */, 104 /* 'h' */, 116 /* 't' */], 7);
export const s_1_14: Ptr = byteArray([105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xad], 4);
export const s_1_15: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 114 /* 'r' */, 0xc3, 0xad], 5);
export const a_1: among[] = structArray(among, 16, [{ s_size: 7, s: s_1_0, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_1, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_2, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_1_3, substring_i: -1, result: 2, function: 0 }, { s_size: 3, s: s_1_4, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_5, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_6, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_7, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_8, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_9, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_10, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_11, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_1_12, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_1_13, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_14, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_1_15, substring_i: -1, result: 2, function: 0 }]);
export const s_2_0: Ptr = byteArray([0xc3, 0xb3, 105 /* 'i' */, 100 /* 'd' */, 101 /* 'e' */, 97 /* 'a' */, 99 /* 'c' */, 104 /* 'h' */, 97 /* 'a' */], 9);
export const s_2_1: Ptr = byteArray([112 /* 'p' */, 97 /* 'a' */, 116 /* 't' */, 97 /* 'a' */, 99 /* 'c' */, 104 /* 'h' */, 97 /* 'a' */], 7);
export const s_2_2: Ptr = byteArray([97 /* 'a' */, 99 /* 'c' */, 104 /* 'h' */, 116 /* 't' */, 97 /* 'a' */], 5);
export const s_2_3: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 99 /* 'c' */, 97 /* 'a' */, 99 /* 'c' */, 104 /* 'h' */, 116 /* 't' */, 97 /* 'a' */], 8);
export const s_2_4: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */, 99 /* 'c' */, 104 /* 'h' */, 116 /* 't' */, 97 /* 'a' */], 6);
export const s_2_5: Ptr = byteArray([103 /* 'g' */, 114 /* 'r' */, 97 /* 'a' */, 102 /* 'f' */, 97 /* 'a' */, 0xc3, 0xad, 111 /* 'o' */, 99 /* 'c' */, 104 /* 'h' */, 116 /* 't' */, 97 /* 'a' */], 12);
export const s_2_6: Ptr = byteArray([112 /* 'p' */, 97 /* 'a' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_2_7: Ptr = byteArray([97 /* 'a' */, 99 /* 'c' */, 104 /* 'h' */], 3);
export const s_2_8: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */, 99 /* 'c' */, 104 /* 'h' */], 4);
export const s_2_9: Ptr = byteArray([0xc3, 0xb3, 105 /* 'i' */, 100 /* 'd' */, 101 /* 'e' */, 97 /* 'a' */, 99 /* 'c' */, 104 /* 'h' */], 8);
export const s_2_10: Ptr = byteArray([103 /* 'g' */, 105 /* 'i' */, 110 /* 'n' */, 101 /* 'e' */, 97 /* 'a' */, 99 /* 'c' */, 104 /* 'h' */], 7);
export const s_2_11: Ptr = byteArray([112 /* 'p' */, 97 /* 'a' */, 116 /* 't' */, 97 /* 'a' */, 99 /* 'c' */, 104 /* 'h' */], 6);
export const s_2_12: Ptr = byteArray([103 /* 'g' */, 114 /* 'r' */, 97 /* 'a' */, 102 /* 'f' */, 97 /* 'a' */, 0xc3, 0xad, 111 /* 'o' */, 99 /* 'c' */, 104 /* 'h' */], 10);
export const s_2_13: Ptr = byteArray([112 /* 'p' */, 97 /* 'a' */, 116 /* 't' */, 97 /* 'a' */, 105 /* 'i' */, 103 /* 'g' */, 104 /* 'h' */], 7);
export const s_2_14: Ptr = byteArray([0xc3, 0xb3, 105 /* 'i' */, 100 /* 'd' */, 105 /* 'i' */, 103 /* 'g' */, 104 /* 'h' */], 7);
export const s_2_15: Ptr = byteArray([97 /* 'a' */, 99 /* 'c' */, 104 /* 'h' */, 116 /* 't' */, 0xc3, 0xba, 105 /* 'i' */, 108 /* 'l' */], 8);
export const s_2_16: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */, 99 /* 'c' */, 104 /* 'h' */, 116 /* 't' */, 0xc3, 0xba, 105 /* 'i' */, 108 /* 'l' */], 9);
export const s_2_17: Ptr = byteArray([103 /* 'g' */, 105 /* 'i' */, 110 /* 'n' */, 101 /* 'e' */, 97 /* 'a' */, 115 /* 's' */], 6);
export const s_2_18: Ptr = byteArray([103 /* 'g' */, 105 /* 'i' */, 110 /* 'n' */, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_2_19: Ptr = byteArray([97 /* 'a' */, 99 /* 'c' */, 104 /* 'h' */, 116 /* 't' */], 4);
export const s_2_20: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 99 /* 'c' */, 97 /* 'a' */, 99 /* 'c' */, 104 /* 'h' */, 116 /* 't' */], 7);
export const s_2_21: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */, 99 /* 'c' */, 104 /* 'h' */, 116 /* 't' */], 5);
export const s_2_22: Ptr = byteArray([103 /* 'g' */, 114 /* 'r' */, 97 /* 'a' */, 102 /* 'f' */, 97 /* 'a' */, 0xc3, 0xad, 111 /* 'o' */, 99 /* 'c' */, 104 /* 'h' */, 116 /* 't' */], 11);
export const s_2_23: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 99 /* 'c' */, 97 /* 'a' */, 99 /* 'c' */, 104 /* 'h' */, 116 /* 't' */, 97 /* 'a' */, 0xc3, 0xad], 10);
export const s_2_24: Ptr = byteArray([103 /* 'g' */, 114 /* 'r' */, 97 /* 'a' */, 102 /* 'f' */, 97 /* 'a' */, 0xc3, 0xad, 111 /* 'o' */, 99 /* 'c' */, 104 /* 'h' */, 116 /* 't' */, 97 /* 'a' */, 0xc3, 0xad], 14);
export const a_2: among[] = structArray(among, 25, [{ s_size: 9, s: s_2_0, substring_i: 0, result: 6, function: 0 }, { s_size: 7, s: s_2_1, substring_i: 0, result: 5, function: 0 }, { s_size: 5, s: s_2_2, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_2_3, substring_i: -1, result: 2, function: 0 }, { s_size: 6, s: s_2_4, substring_i: -2, result: 1, function: 0 }, { s_size: 12, s: s_2_5, substring_i: 0, result: 4, function: 0 }, { s_size: 5, s: s_2_6, substring_i: 0, result: 5, function: 0 }, { s_size: 3, s: s_2_7, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_8, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_2_9, substring_i: -1, result: 6, function: 0 }, { s_size: 7, s: s_2_10, substring_i: -2, result: 3, function: 0 }, { s_size: 6, s: s_2_11, substring_i: -4, result: 5, function: 0 }, { s_size: 10, s: s_2_12, substring_i: 0, result: 4, function: 0 }, { s_size: 7, s: s_2_13, substring_i: 0, result: 5, function: 0 }, { s_size: 7, s: s_2_14, substring_i: 0, result: 6, function: 0 }, { s_size: 8, s: s_2_15, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_2_16, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_2_17, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_2_18, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_2_19, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_2_20, substring_i: -1, result: 2, function: 0 }, { s_size: 5, s: s_2_21, substring_i: -2, result: 1, function: 0 }, { s_size: 11, s: s_2_22, substring_i: 0, result: 4, function: 0 }, { s_size: 10, s: s_2_23, substring_i: 0, result: 2, function: 0 }, { s_size: 14, s: s_2_24, substring_i: 0, result: 4, function: 0 }]);
export const s_3_0: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 105 /* 'i' */, 100 /* 'd' */], 4);
export const s_3_1: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 109 /* 'm' */, 105 /* 'i' */, 100 /* 'd' */], 5);
export const s_3_2: Ptr = byteArray([0xc3, 0xad, 109 /* 'm' */, 105 /* 'i' */, 100 /* 'd' */], 5);
export const s_3_3: Ptr = byteArray([97 /* 'a' */, 0xc3, 0xad, 109 /* 'm' */, 105 /* 'i' */, 100 /* 'd' */], 6);
export const s_3_4: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 104 /* 'h' */], 3);
export const s_3_5: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */, 100 /* 'd' */, 104 /* 'h' */], 4);
export const s_3_6: Ptr = byteArray([102 /* 'f' */, 97 /* 'a' */, 105 /* 'i' */, 100 /* 'd' */, 104 /* 'h' */], 5);
export const s_3_7: Ptr = byteArray([102 /* 'f' */, 105 /* 'i' */, 100 /* 'd' */, 104 /* 'h' */], 4);
export const s_3_8: Ptr = byteArray([0xc3, 0xa1, 105 /* 'i' */, 108 /* 'l' */], 4);
export const s_3_9: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 110 /* 'n' */], 3);
export const s_3_10: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 97 /* 'a' */, 114 /* 'r' */], 4);
export const s_3_11: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 114 /* 'r' */], 3);
export const a_3: among[] = structArray(among, 12, [{ s_size: 4, s: s_3_0, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_1, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_3_2, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_3, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_3_4, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_3_5, substring_i: -1, result: 2, function: 0 }, { s_size: 5, s: s_3_6, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_7, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_8, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_3_9, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_3_10, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_3_11, substring_i: 0, result: 2, function: 0 }]);
export const g_v: Ptr = byteArray([17, 65, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 17, 4, 2], 20);

export function r_mark_regions(z: SN_env): number {
  let v_1: number = 0;
  (z as any as SN_local).i_pV = z.l;
  (z as any as SN_local).i_p1 = z.l;
  (z as any as SN_local).i_p2 = z.l;
  {
    lab0: {
      v_1 = z.c;
      {
        const ret: number = out_grouping_U(z, g_v, 97, 250, 1);
        if (ret < 0) {
          break lab0;
        }
        z.c += ret;
      }
      (z as any as SN_local).i_pV = z.c;
      {
        const ret: number = in_grouping_U(z, g_v, 97, 250, 1);
        if (ret < 0) {
          break lab0;
        }
        z.c += ret;
      }
      (z as any as SN_local).i_p1 = z.c;
      {
        const ret: number = out_grouping_U(z, g_v, 97, 250, 1);
        if (ret < 0) {
          break lab0;
        }
        z.c += ret;
      }
      {
        const ret: number = in_grouping_U(z, g_v, 97, 250, 1);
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

export function r_initial_morph(z: SN_env): number {
  let among_var: number = 0;
  z.bra = z.c;
  among_var = find_among(z, firstOf(a_0), 24, null);
  if (among_var === 0) {
    return 0;
  }
  z.ket = z.c;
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
      {
        const ret: number = slice_from_s(z, 1, s_1);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
      {
        const ret: number = slice_from_s(z, 1, s_2);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 5:
      {
        const ret: number = slice_from_s(z, 1, s_3);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 6:
      {
        const ret: number = slice_from_s(z, 1, s_4);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 7:
      {
        const ret: number = slice_from_s(z, 1, s_5);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 8:
      {
        const ret: number = slice_from_s(z, 1, s_6);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 9:
      {
        const ret: number = slice_from_s(z, 1, s_7);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 10:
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

export function r_RV(z: SN_env): number {
  return +((z as any as SN_local).i_pV <= z.c);
}

export function r_R1(z: SN_env): number {
  return +((z as any as SN_local).i_p1 <= z.c);
}

export function r_R2(z: SN_env): number {
  return +((z as any as SN_local).i_p2 <= z.c);
}

export function r_noun_sfx(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  among_var = find_among_b(z, firstOf(a_1), 16, null);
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

export function r_deriv(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  among_var = find_among_b(z, firstOf(a_2), 25, null);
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
        const ret: number = slice_from_s(z, 3, s_9);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      {
        const ret: number = slice_from_s(z, 3, s_10);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
      {
        const ret: number = slice_from_s(z, 4, s_11);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 5:
      {
        const ret: number = slice_from_s(z, 5, s_12);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 6:
      {
        const ret: number = slice_from_s(z, 4, s_13);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_verb_sfx(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (282896 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_3), 12, null);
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
  }
  return 1;
}

export function irish_UTF_8_stem(z: SN_env): number {
  {
    const v_1: number = z.c;
    {
      const ret: number = r_initial_morph(z);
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
      const ret: number = r_noun_sfx(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_2;
  }
  {
    const v_3: number = z.l - z.c;
    {
      const ret: number = r_deriv(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_3;
  }
  {
    const v_4: number = z.l - z.c;
    {
      const ret: number = r_verb_sfx(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_4;
  }
  z.c = z.lb;
  return 1;
}

export function irish_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).i_p2 = 0;
    (z as any as SN_local).i_p1 = 0;
    (z as any as SN_local).i_pV = 0;
  }
  return z;
}

export function irish_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
