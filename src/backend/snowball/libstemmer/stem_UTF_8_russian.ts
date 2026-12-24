// Generated from russian.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { eq_s, eq_s_b, find_among_b, in_grouping_U, out_grouping_U, skip_utf8, slice_del, slice_from_s } from './utilities.ts';
import { SN_env } from '../../../include/snowball/libstemmer/api.ts';
import { among } from '../../../include/snowball/libstemmer/snowball_runtime.ts';
import { Layout, Ptr, bare, byteArray, elemAt, firstOf, sizeof, structArray } from '../../../runtime/c.ts';

export class SN_local extends bare(SN_env) {
  i_p2: number = 0;
  i_pV: number = 0;
  constructor() { super(); this.p$v = null; this.p$p = null; this.c = 0; this.l = 0; this.lb = 0; this.bra = 0; this.ket = 0; this.af = 0; }
  $copy(s: any): void { super.$copy(s); this.i_p2 = s.i_p2; this.i_pV = s.i_pV; }
  $clear(): void { super.$clear(); this.i_p2 = 0; this.i_pV = 0; }
  static at(p: SN_local, i: number): SN_local { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["i_p2", 32, "i32", 0], ["i_pV", 36, "i32", 0]];
}

export const s_0: Ptr = byteArray([0xd0, 0xb0], 2);
export const s_1: Ptr = byteArray([0xd1, 0x8f], 2);
export const s_2: Ptr = byteArray([0xd0, 0xb0], 2);
export const s_3: Ptr = byteArray([0xd1, 0x8f], 2);
export const s_4: Ptr = byteArray([0xd0, 0xb0], 2);
export const s_5: Ptr = byteArray([0xd1, 0x8f], 2);
export const s_6: Ptr = byteArray([0xd0, 0xbd], 2);
export const s_7: Ptr = byteArray([0xd0, 0xbd], 2);
export const s_8: Ptr = byteArray([0xd0, 0xbd], 2);
export const s_9: Ptr = byteArray([0xd1, 0x91], 2);
export const s_10: Ptr = byteArray([0xd0, 0xb5], 2);
export const s_11: Ptr = byteArray([0xd0, 0xb8], 2);
export const s_0_0: Ptr = byteArray([0xd0, 0xb2, 0xd1, 0x88, 0xd0, 0xb8, 0xd1, 0x81, 0xd1, 0x8c], 10);
export const s_0_1: Ptr = byteArray([0xd1, 0x8b, 0xd0, 0xb2, 0xd1, 0x88, 0xd0, 0xb8, 0xd1, 0x81, 0xd1, 0x8c], 12);
export const s_0_2: Ptr = byteArray([0xd0, 0xb8, 0xd0, 0xb2, 0xd1, 0x88, 0xd0, 0xb8, 0xd1, 0x81, 0xd1, 0x8c], 12);
export const s_0_3: Ptr = byteArray([0xd0, 0xb2], 2);
export const s_0_4: Ptr = byteArray([0xd1, 0x8b, 0xd0, 0xb2], 4);
export const s_0_5: Ptr = byteArray([0xd0, 0xb8, 0xd0, 0xb2], 4);
export const s_0_6: Ptr = byteArray([0xd0, 0xb2, 0xd1, 0x88, 0xd0, 0xb8], 6);
export const s_0_7: Ptr = byteArray([0xd1, 0x8b, 0xd0, 0xb2, 0xd1, 0x88, 0xd0, 0xb8], 8);
export const s_0_8: Ptr = byteArray([0xd0, 0xb8, 0xd0, 0xb2, 0xd1, 0x88, 0xd0, 0xb8], 8);
export const a_0: among[] = structArray(among, 9, [{ s_size: 10, s: s_0_0, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_0_1, substring_i: -1, result: 2, function: 0 }, { s_size: 12, s: s_0_2, substring_i: -2, result: 2, function: 0 }, { s_size: 2, s: s_0_3, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_4, substring_i: -1, result: 2, function: 0 }, { s_size: 4, s: s_0_5, substring_i: -2, result: 2, function: 0 }, { s_size: 6, s: s_0_6, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_0_7, substring_i: -1, result: 2, function: 0 }, { s_size: 8, s: s_0_8, substring_i: -2, result: 2, function: 0 }]);
export const s_1_0: Ptr = byteArray([0xd0, 0xb5, 0xd0, 0xbc, 0xd1, 0x83], 6);
export const s_1_1: Ptr = byteArray([0xd0, 0xbe, 0xd0, 0xbc, 0xd1, 0x83], 6);
export const s_1_2: Ptr = byteArray([0xd1, 0x8b, 0xd1, 0x85], 4);
export const s_1_3: Ptr = byteArray([0xd0, 0xb8, 0xd1, 0x85], 4);
export const s_1_4: Ptr = byteArray([0xd1, 0x83, 0xd1, 0x8e], 4);
export const s_1_5: Ptr = byteArray([0xd1, 0x8e, 0xd1, 0x8e], 4);
export const s_1_6: Ptr = byteArray([0xd0, 0xb5, 0xd1, 0x8e], 4);
export const s_1_7: Ptr = byteArray([0xd0, 0xbe, 0xd1, 0x8e], 4);
export const s_1_8: Ptr = byteArray([0xd1, 0x8f, 0xd1, 0x8f], 4);
export const s_1_9: Ptr = byteArray([0xd0, 0xb0, 0xd1, 0x8f], 4);
export const s_1_10: Ptr = byteArray([0xd1, 0x8b, 0xd0, 0xb5], 4);
export const s_1_11: Ptr = byteArray([0xd0, 0xb5, 0xd0, 0xb5], 4);
export const s_1_12: Ptr = byteArray([0xd0, 0xb8, 0xd0, 0xb5], 4);
export const s_1_13: Ptr = byteArray([0xd0, 0xbe, 0xd0, 0xb5], 4);
export const s_1_14: Ptr = byteArray([0xd1, 0x8b, 0xd0, 0xbc, 0xd0, 0xb8], 6);
export const s_1_15: Ptr = byteArray([0xd0, 0xb8, 0xd0, 0xbc, 0xd0, 0xb8], 6);
export const s_1_16: Ptr = byteArray([0xd1, 0x8b, 0xd0, 0xb9], 4);
export const s_1_17: Ptr = byteArray([0xd0, 0xb5, 0xd0, 0xb9], 4);
export const s_1_18: Ptr = byteArray([0xd0, 0xb8, 0xd0, 0xb9], 4);
export const s_1_19: Ptr = byteArray([0xd0, 0xbe, 0xd0, 0xb9], 4);
export const s_1_20: Ptr = byteArray([0xd1, 0x8b, 0xd0, 0xbc], 4);
export const s_1_21: Ptr = byteArray([0xd0, 0xb5, 0xd0, 0xbc], 4);
export const s_1_22: Ptr = byteArray([0xd0, 0xb8, 0xd0, 0xbc], 4);
export const s_1_23: Ptr = byteArray([0xd0, 0xbe, 0xd0, 0xbc], 4);
export const s_1_24: Ptr = byteArray([0xd0, 0xb5, 0xd0, 0xb3, 0xd0, 0xbe], 6);
export const s_1_25: Ptr = byteArray([0xd0, 0xbe, 0xd0, 0xb3, 0xd0, 0xbe], 6);
export const a_1: among[] = structArray(among, 26, [{ s_size: 6, s: s_1_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_1, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_2, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_3, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_4, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_5, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_6, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_7, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_8, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_9, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_10, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_11, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_12, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_13, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_14, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_15, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_16, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_17, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_18, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_19, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_20, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_21, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_22, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_23, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_24, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_25, substring_i: 0, result: 1, function: 0 }]);
export const s_2_0: Ptr = byteArray([0xd0, 0xb2, 0xd1, 0x88], 4);
export const s_2_1: Ptr = byteArray([0xd1, 0x8b, 0xd0, 0xb2, 0xd1, 0x88], 6);
export const s_2_2: Ptr = byteArray([0xd0, 0xb8, 0xd0, 0xb2, 0xd1, 0x88], 6);
export const s_2_3: Ptr = byteArray([0xd1, 0x89], 2);
export const s_2_4: Ptr = byteArray([0xd1, 0x8e, 0xd1, 0x89], 4);
export const s_2_5: Ptr = byteArray([0xd1, 0x83, 0xd1, 0x8e, 0xd1, 0x89], 6);
export const s_2_6: Ptr = byteArray([0xd0, 0xb5, 0xd0, 0xbc], 4);
export const s_2_7: Ptr = byteArray([0xd0, 0xbd, 0xd0, 0xbd], 4);
export const a_2: among[] = structArray(among, 8, [{ s_size: 4, s: s_2_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_1, substring_i: -1, result: 2, function: 0 }, { s_size: 6, s: s_2_2, substring_i: -2, result: 2, function: 0 }, { s_size: 2, s: s_2_3, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_4, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_2_5, substring_i: -1, result: 2, function: 0 }, { s_size: 4, s: s_2_6, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_7, substring_i: 0, result: 1, function: 0 }]);
export const s_3_0: Ptr = byteArray([0xd1, 0x81, 0xd1, 0x8c], 4);
export const s_3_1: Ptr = byteArray([0xd1, 0x81, 0xd1, 0x8f], 4);
export const a_3: among[] = structArray(among, 2, [{ s_size: 4, s: s_3_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_1, substring_i: 0, result: 1, function: 0 }]);
export const s_4_0: Ptr = byteArray([0xd1, 0x8b, 0xd1, 0x82], 4);
export const s_4_1: Ptr = byteArray([0xd1, 0x8e, 0xd1, 0x82], 4);
export const s_4_2: Ptr = byteArray([0xd1, 0x83, 0xd1, 0x8e, 0xd1, 0x82], 6);
export const s_4_3: Ptr = byteArray([0xd1, 0x8f, 0xd1, 0x82], 4);
export const s_4_4: Ptr = byteArray([0xd0, 0xb5, 0xd1, 0x82], 4);
export const s_4_5: Ptr = byteArray([0xd1, 0x83, 0xd0, 0xb5, 0xd1, 0x82], 6);
export const s_4_6: Ptr = byteArray([0xd0, 0xb8, 0xd1, 0x82], 4);
export const s_4_7: Ptr = byteArray([0xd0, 0xbd, 0xd1, 0x8b], 4);
export const s_4_8: Ptr = byteArray([0xd0, 0xb5, 0xd0, 0xbd, 0xd1, 0x8b], 6);
export const s_4_9: Ptr = byteArray([0xd1, 0x82, 0xd1, 0x8c], 4);
export const s_4_10: Ptr = byteArray([0xd1, 0x8b, 0xd1, 0x82, 0xd1, 0x8c], 6);
export const s_4_11: Ptr = byteArray([0xd0, 0xb8, 0xd1, 0x82, 0xd1, 0x8c], 6);
export const s_4_12: Ptr = byteArray([0xd0, 0xb5, 0xd1, 0x88, 0xd1, 0x8c], 6);
export const s_4_13: Ptr = byteArray([0xd0, 0xb8, 0xd1, 0x88, 0xd1, 0x8c], 6);
export const s_4_14: Ptr = byteArray([0xd1, 0x8e], 2);
export const s_4_15: Ptr = byteArray([0xd1, 0x83, 0xd1, 0x8e], 4);
export const s_4_16: Ptr = byteArray([0xd0, 0xbb, 0xd0, 0xb0], 4);
export const s_4_17: Ptr = byteArray([0xd1, 0x8b, 0xd0, 0xbb, 0xd0, 0xb0], 6);
export const s_4_18: Ptr = byteArray([0xd0, 0xb8, 0xd0, 0xbb, 0xd0, 0xb0], 6);
export const s_4_19: Ptr = byteArray([0xd0, 0xbd, 0xd0, 0xb0], 4);
export const s_4_20: Ptr = byteArray([0xd0, 0xb5, 0xd0, 0xbd, 0xd0, 0xb0], 6);
export const s_4_21: Ptr = byteArray([0xd0, 0xb5, 0xd1, 0x82, 0xd0, 0xb5], 6);
export const s_4_22: Ptr = byteArray([0xd0, 0xb8, 0xd1, 0x82, 0xd0, 0xb5], 6);
export const s_4_23: Ptr = byteArray([0xd0, 0xb9, 0xd1, 0x82, 0xd0, 0xb5], 6);
export const s_4_24: Ptr = byteArray([0xd1, 0x83, 0xd0, 0xb9, 0xd1, 0x82, 0xd0, 0xb5], 8);
export const s_4_25: Ptr = byteArray([0xd0, 0xb5, 0xd0, 0xb9, 0xd1, 0x82, 0xd0, 0xb5], 8);
export const s_4_26: Ptr = byteArray([0xd0, 0xbb, 0xd0, 0xb8], 4);
export const s_4_27: Ptr = byteArray([0xd1, 0x8b, 0xd0, 0xbb, 0xd0, 0xb8], 6);
export const s_4_28: Ptr = byteArray([0xd0, 0xb8, 0xd0, 0xbb, 0xd0, 0xb8], 6);
export const s_4_29: Ptr = byteArray([0xd0, 0xb9], 2);
export const s_4_30: Ptr = byteArray([0xd1, 0x83, 0xd0, 0xb9], 4);
export const s_4_31: Ptr = byteArray([0xd0, 0xb5, 0xd0, 0xb9], 4);
export const s_4_32: Ptr = byteArray([0xd0, 0xbb], 2);
export const s_4_33: Ptr = byteArray([0xd1, 0x8b, 0xd0, 0xbb], 4);
export const s_4_34: Ptr = byteArray([0xd0, 0xb8, 0xd0, 0xbb], 4);
export const s_4_35: Ptr = byteArray([0xd1, 0x8b, 0xd0, 0xbc], 4);
export const s_4_36: Ptr = byteArray([0xd0, 0xb5, 0xd0, 0xbc], 4);
export const s_4_37: Ptr = byteArray([0xd0, 0xb8, 0xd0, 0xbc], 4);
export const s_4_38: Ptr = byteArray([0xd0, 0xbd], 2);
export const s_4_39: Ptr = byteArray([0xd0, 0xb5, 0xd0, 0xbd], 4);
export const s_4_40: Ptr = byteArray([0xd0, 0xbb, 0xd0, 0xbe], 4);
export const s_4_41: Ptr = byteArray([0xd1, 0x8b, 0xd0, 0xbb, 0xd0, 0xbe], 6);
export const s_4_42: Ptr = byteArray([0xd0, 0xb8, 0xd0, 0xbb, 0xd0, 0xbe], 6);
export const s_4_43: Ptr = byteArray([0xd0, 0xbd, 0xd0, 0xbe], 4);
export const s_4_44: Ptr = byteArray([0xd0, 0xb5, 0xd0, 0xbd, 0xd0, 0xbe], 6);
export const s_4_45: Ptr = byteArray([0xd0, 0xbd, 0xd0, 0xbd, 0xd0, 0xbe], 6);
export const a_4: among[] = structArray(among, 46, [{ s_size: 4, s: s_4_0, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_4_1, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_4_2, substring_i: -1, result: 2, function: 0 }, { s_size: 4, s: s_4_3, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_4_4, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_4_5, substring_i: -1, result: 2, function: 0 }, { s_size: 4, s: s_4_6, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_4_7, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_4_8, substring_i: -1, result: 2, function: 0 }, { s_size: 4, s: s_4_9, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_4_10, substring_i: -1, result: 2, function: 0 }, { s_size: 6, s: s_4_11, substring_i: -2, result: 2, function: 0 }, { s_size: 6, s: s_4_12, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_4_13, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_4_14, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_4_15, substring_i: -1, result: 2, function: 0 }, { s_size: 4, s: s_4_16, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_4_17, substring_i: -1, result: 2, function: 0 }, { s_size: 6, s: s_4_18, substring_i: -2, result: 2, function: 0 }, { s_size: 4, s: s_4_19, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_4_20, substring_i: -1, result: 2, function: 0 }, { s_size: 6, s: s_4_21, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_4_22, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_4_23, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_4_24, substring_i: -1, result: 2, function: 0 }, { s_size: 8, s: s_4_25, substring_i: -2, result: 2, function: 0 }, { s_size: 4, s: s_4_26, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_4_27, substring_i: -1, result: 2, function: 0 }, { s_size: 6, s: s_4_28, substring_i: -2, result: 2, function: 0 }, { s_size: 2, s: s_4_29, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_30, substring_i: -1, result: 2, function: 0 }, { s_size: 4, s: s_4_31, substring_i: -2, result: 2, function: 0 }, { s_size: 2, s: s_4_32, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_33, substring_i: -1, result: 2, function: 0 }, { s_size: 4, s: s_4_34, substring_i: -2, result: 2, function: 0 }, { s_size: 4, s: s_4_35, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_4_36, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_37, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_4_38, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_39, substring_i: -1, result: 2, function: 0 }, { s_size: 4, s: s_4_40, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_4_41, substring_i: -1, result: 2, function: 0 }, { s_size: 6, s: s_4_42, substring_i: -2, result: 2, function: 0 }, { s_size: 4, s: s_4_43, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_4_44, substring_i: -1, result: 2, function: 0 }, { s_size: 6, s: s_4_45, substring_i: -2, result: 1, function: 0 }]);
export const s_5_0: Ptr = byteArray([0xd1, 0x83], 2);
export const s_5_1: Ptr = byteArray([0xd1, 0x8f, 0xd1, 0x85], 4);
export const s_5_2: Ptr = byteArray([0xd0, 0xb8, 0xd1, 0x8f, 0xd1, 0x85], 6);
export const s_5_3: Ptr = byteArray([0xd0, 0xb0, 0xd1, 0x85], 4);
export const s_5_4: Ptr = byteArray([0xd1, 0x8b], 2);
export const s_5_5: Ptr = byteArray([0xd1, 0x8c], 2);
export const s_5_6: Ptr = byteArray([0xd1, 0x8e], 2);
export const s_5_7: Ptr = byteArray([0xd1, 0x8c, 0xd1, 0x8e], 4);
export const s_5_8: Ptr = byteArray([0xd0, 0xb8, 0xd1, 0x8e], 4);
export const s_5_9: Ptr = byteArray([0xd1, 0x8f], 2);
export const s_5_10: Ptr = byteArray([0xd1, 0x8c, 0xd1, 0x8f], 4);
export const s_5_11: Ptr = byteArray([0xd0, 0xb8, 0xd1, 0x8f], 4);
export const s_5_12: Ptr = byteArray([0xd0, 0xb0], 2);
export const s_5_13: Ptr = byteArray([0xd0, 0xb5, 0xd0, 0xb2], 4);
export const s_5_14: Ptr = byteArray([0xd0, 0xbe, 0xd0, 0xb2], 4);
export const s_5_15: Ptr = byteArray([0xd0, 0xb5], 2);
export const s_5_16: Ptr = byteArray([0xd1, 0x8c, 0xd0, 0xb5], 4);
export const s_5_17: Ptr = byteArray([0xd0, 0xb8, 0xd0, 0xb5], 4);
export const s_5_18: Ptr = byteArray([0xd0, 0xb8], 2);
export const s_5_19: Ptr = byteArray([0xd0, 0xb5, 0xd0, 0xb8], 4);
export const s_5_20: Ptr = byteArray([0xd0, 0xb8, 0xd0, 0xb8], 4);
export const s_5_21: Ptr = byteArray([0xd1, 0x8f, 0xd0, 0xbc, 0xd0, 0xb8], 6);
export const s_5_22: Ptr = byteArray([0xd0, 0xb8, 0xd1, 0x8f, 0xd0, 0xbc, 0xd0, 0xb8], 8);
export const s_5_23: Ptr = byteArray([0xd0, 0xb0, 0xd0, 0xbc, 0xd0, 0xb8], 6);
export const s_5_24: Ptr = byteArray([0xd0, 0xb9], 2);
export const s_5_25: Ptr = byteArray([0xd0, 0xb5, 0xd0, 0xb9], 4);
export const s_5_26: Ptr = byteArray([0xd0, 0xb8, 0xd0, 0xb5, 0xd0, 0xb9], 6);
export const s_5_27: Ptr = byteArray([0xd0, 0xb8, 0xd0, 0xb9], 4);
export const s_5_28: Ptr = byteArray([0xd0, 0xbe, 0xd0, 0xb9], 4);
export const s_5_29: Ptr = byteArray([0xd1, 0x8f, 0xd0, 0xbc], 4);
export const s_5_30: Ptr = byteArray([0xd0, 0xb8, 0xd1, 0x8f, 0xd0, 0xbc], 6);
export const s_5_31: Ptr = byteArray([0xd0, 0xb0, 0xd0, 0xbc], 4);
export const s_5_32: Ptr = byteArray([0xd0, 0xb5, 0xd0, 0xbc], 4);
export const s_5_33: Ptr = byteArray([0xd0, 0xb8, 0xd0, 0xb5, 0xd0, 0xbc], 6);
export const s_5_34: Ptr = byteArray([0xd0, 0xbe, 0xd0, 0xbc], 4);
export const s_5_35: Ptr = byteArray([0xd0, 0xbe], 2);
export const a_5: among[] = structArray(among, 36, [{ s_size: 2, s: s_5_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_1, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_5_2, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_5_3, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_5_4, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_5_5, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_5_6, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_7, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_5_8, substring_i: -2, result: 1, function: 0 }, { s_size: 2, s: s_5_9, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_10, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_5_11, substring_i: -2, result: 1, function: 0 }, { s_size: 2, s: s_5_12, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_13, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_14, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_5_15, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_16, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_5_17, substring_i: -2, result: 1, function: 0 }, { s_size: 2, s: s_5_18, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_19, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_5_20, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_5_21, substring_i: -3, result: 1, function: 0 }, { s_size: 8, s: s_5_22, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_5_23, substring_i: -5, result: 1, function: 0 }, { s_size: 2, s: s_5_24, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_25, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_5_26, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_5_27, substring_i: -3, result: 1, function: 0 }, { s_size: 4, s: s_5_28, substring_i: -4, result: 1, function: 0 }, { s_size: 4, s: s_5_29, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_5_30, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_5_31, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_32, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_5_33, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_5_34, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_5_35, substring_i: 0, result: 1, function: 0 }]);
export const s_6_0: Ptr = byteArray([0xd0, 0xbe, 0xd1, 0x81, 0xd1, 0x82], 6);
export const s_6_1: Ptr = byteArray([0xd0, 0xbe, 0xd1, 0x81, 0xd1, 0x82, 0xd1, 0x8c], 8);
export const a_6: among[] = structArray(among, 2, [{ s_size: 6, s: s_6_0, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_6_1, substring_i: 0, result: 1, function: 0 }]);
export const s_7_0: Ptr = byteArray([0xd0, 0xb5, 0xd0, 0xb9, 0xd1, 0x88], 6);
export const s_7_1: Ptr = byteArray([0xd1, 0x8c], 2);
export const s_7_2: Ptr = byteArray([0xd0, 0xb5, 0xd0, 0xb9, 0xd1, 0x88, 0xd0, 0xb5], 8);
export const s_7_3: Ptr = byteArray([0xd0, 0xbd], 2);
export const a_7: among[] = structArray(among, 4, [{ s_size: 6, s: s_7_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_7_1, substring_i: 0, result: 3, function: 0 }, { s_size: 8, s: s_7_2, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_7_3, substring_i: 0, result: 2, function: 0 }]);
export const g_v: Ptr = byteArray([33, 65, 8, 232], 4);

export function r_mark_regions(z: SN_env): number {
  let v_1: number = 0;
  (z as any as SN_local).i_pV = z.l;
  (z as any as SN_local).i_p2 = z.l;
  {
    lab0: {
      v_1 = z.c;
      {
        const ret: number = out_grouping_U(z, g_v, 1072, 1103, 1);
        if (ret < 0) {
          break lab0;
        }
        z.c += ret;
      }
      (z as any as SN_local).i_pV = z.c;
      {
        const ret: number = in_grouping_U(z, g_v, 1072, 1103, 1);
        if (ret < 0) {
          break lab0;
        }
        z.c += ret;
      }
      {
        const ret: number = out_grouping_U(z, g_v, 1072, 1103, 1);
        if (ret < 0) {
          break lab0;
        }
        z.c += ret;
      }
      {
        const ret: number = in_grouping_U(z, g_v, 1072, 1103, 1);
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

export function r_R2(z: SN_env): number {
  return +((z as any as SN_local).i_p2 <= z.c);
}

export function r_perfective_gerund(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  among_var = find_among_b(z, firstOf(a_0), 9, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
      do {
        lab0: {
          v_1 = z.l - z.c;
          if (eq_s_b(z, 2, s_0) === 0) {
            break lab0;
          }
          break;
        }
        z.c = z.l - v_1;
        if (eq_s_b(z, 2, s_1) === 0) {
          return 0;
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
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_adjective(z: SN_env): number {
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_1), 26, null) === 0) {
    return 0;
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

export function r_adjectival(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let among_var: number = 0;
  {
    const ret: number = r_adjective(z);
    if (ret <= 0) {
      return ret;
    }
  }
  {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      among_var = find_among_b(z, firstOf(a_2), 8, null);
      if (among_var === 0) {
        z.c = z.l - v_1;
        break lab0;
      }
      z.bra = z.c;
      switch (among_var) {
        case 1:
          do {
            lab1: {
              v_2 = z.l - z.c;
              if (eq_s_b(z, 2, s_2) === 0) {
                break lab1;
              }
              break;
            }
            z.c = z.l - v_2;
            if (eq_s_b(z, 2, s_3) === 0) {
              z.c = z.l - v_1;
              break lab0;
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
            const ret: number = slice_del(z);
            if (ret < 0) {
              return ret;
            }
          }
          break;
      }
    }
  }
  return 1;
}

export function r_reflexive(z: SN_env): number {
  z.ket = z.c;
  if (z.c - 3 <= z.lb || z.p.$u8(z.c - 1) !== 140 && z.p.$u8(z.c - 1) !== 143) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_3), 2, null) === 0) {
    return 0;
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

export function r_verb(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  among_var = find_among_b(z, firstOf(a_4), 46, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
      do {
        lab0: {
          v_1 = z.l - z.c;
          if (eq_s_b(z, 2, s_4) === 0) {
            break lab0;
          }
          break;
        }
        z.c = z.l - v_1;
        if (eq_s_b(z, 2, s_5) === 0) {
          return 0;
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
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_noun(z: SN_env): number {
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_5), 36, null) === 0) {
    return 0;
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

export function r_derivational(z: SN_env): number {
  z.ket = z.c;
  if (z.c - 5 <= z.lb || z.p.$u8(z.c - 1) !== 130 && z.p.$u8(z.c - 1) !== 140) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_6), 2, null) === 0) {
    return 0;
  }
  z.bra = z.c;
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
  return 1;
}

export function r_tidy_up(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  among_var = find_among_b(z, firstOf(a_7), 4, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      z.ket = z.c;
      if (eq_s_b(z, 2, s_6) === 0) {
        return 0;
      }
      z.bra = z.c;
      if (eq_s_b(z, 2, s_7) === 0) {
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
      if (eq_s_b(z, 2, s_8) === 0) {
        return 0;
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
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function russian_UTF_8_stem(z: SN_env): number {
  let v_2: number = 0;
  let v_3: number = 0;
  let v_5: number = 0;
  let v_6: number = 0;
  let v_7: number = 0;
  let v_8: number = 0;
  let v_9: number = 0;
  {
    const v_1: number = z.c;
    while (true) {
      lab1: {
        v_2 = z.c;
        while (true) {
          lab2: {
            v_3 = z.c;
            z.bra = z.c;
            if (eq_s(z, 2, s_9) === 0) {
              break lab2;
            }
            z.ket = z.c;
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
        {
          const ret: number = slice_from_s(z, 2, s_10);
          if (ret < 0) {
            return ret;
          }
        }
        continue;
      }
      z.c = v_2;
      break;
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
    let v_4: number = 0;
    if (z.c < (z as any as SN_local).i_pV) {
      return 0;
    }
    v_4 = z.lb;
    z.lb = (z as any as SN_local).i_pV;
    {
      lab3: {
        v_5 = z.l - z.c;
        do {
          lab4: {
            v_6 = z.l - z.c;
            {
              const ret: number = r_perfective_gerund(z);
              if (ret === 0) {
                break lab4;
              }
              if (ret < 0) {
                return ret;
              }
            }
            break;
          }
          z.c = z.l - v_6;
          {
            lab5: {
              v_7 = z.l - z.c;
              {
                const ret: number = r_reflexive(z);
                if (ret === 0) {
                  z.c = z.l - v_7;
                  break lab5;
                }
                if (ret < 0) {
                  return ret;
                }
              }
            }
          }
          do {
            lab6: {
              v_8 = z.l - z.c;
              {
                const ret: number = r_adjectival(z);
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
              z.c = z.l - v_8;
              {
                const ret: number = r_verb(z);
                if (ret === 0) {
                  break lab7;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            }
            z.c = z.l - v_8;
            {
              const ret: number = r_noun(z);
              if (ret === 0) {
                break lab3;
              }
              if (ret < 0) {
                return ret;
              }
            }
          } while (false);
        } while (false);
      }
      z.c = z.l - v_5;
    }
    {
      lab8: {
        v_9 = z.l - z.c;
        z.ket = z.c;
        if (eq_s_b(z, 2, s_11) === 0) {
          z.c = z.l - v_9;
          break lab8;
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
    {
      const v_10: number = z.l - z.c;
      {
        const ret: number = r_derivational(z);
        if (ret < 0) {
          return ret;
        }
      }
      z.c = z.l - v_10;
    }
    {
      const v_11: number = z.l - z.c;
      {
        const ret: number = r_tidy_up(z);
        if (ret < 0) {
          return ret;
        }
      }
      z.c = z.l - v_11;
    }
    z.lb = v_4;
  }
  z.c = z.lb;
  return 1;
}

export function russian_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).i_p2 = 0;
    (z as any as SN_local).i_pV = 0;
  }
  return z;
}

export function russian_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
