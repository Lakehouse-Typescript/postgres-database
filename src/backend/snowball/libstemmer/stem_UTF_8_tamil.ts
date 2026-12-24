// Generated from tamil.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { eq_s, eq_s_b, find_among, find_among_b, len_utf8, slice_del, slice_from_s } from './utilities.ts';
import { SN_env } from '../../../include/snowball/libstemmer/api.ts';
import { among } from '../../../include/snowball/libstemmer/snowball_runtime.ts';
import { Layout, Ptr, bare, byteArray, elemAt, firstOf, sizeof, structArray } from '../../../runtime/c.ts';

export class SN_local extends bare(SN_env) {
  b_found_vetrumai_urupu: number = 0;
  constructor() { super(); this.p$v = null; this.p$p = null; this.c = 0; this.l = 0; this.lb = 0; this.bra = 0; this.ket = 0; this.af = 0; }
  $copy(s: any): void { super.$copy(s); this.b_found_vetrumai_urupu = s.b_found_vetrumai_urupu; }
  $clear(): void { super.$clear(); this.b_found_vetrumai_urupu = 0; }
  static at(p: SN_local, i: number): SN_local { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["b_found_vetrumai_urupu", 32, "u8", 0]];
}

export const s_0: Ptr = byteArray([0xe0, 0xae, 0x93], 3);
export const s_1: Ptr = byteArray([0xe0, 0xae, 0x92], 3);
export const s_2: Ptr = byteArray([0xe0, 0xae, 0x89], 3);
export const s_3: Ptr = byteArray([0xe0, 0xae, 0x8a], 3);
export const s_4: Ptr = byteArray([0xe0, 0xae, 0x8e], 3);
export const s_5: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_6: Ptr = byteArray([0xe0, 0xae, 0xb3, 0xe0, 0xaf, 0x8d], 6);
export const s_7: Ptr = byteArray([0xe0, 0xae, 0xb2, 0xe0, 0xaf, 0x8d], 6);
export const s_8: Ptr = byteArray([0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x81], 6);
export const s_9: Ptr = byteArray([0xe0, 0xaf, 0x88], 3);
export const s_10: Ptr = byteArray([0xe0, 0xae, 0xae, 0xe0, 0xaf, 0x8d], 6);
export const s_11: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_12: Ptr = byteArray([0xe0, 0xae, 0xae, 0xe0, 0xaf, 0x8d], 6);
export const s_13: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_14: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_15: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_16: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_17: Ptr = byteArray([0xe0, 0xaf, 0x81, 0xe0, 0xae, 0x99, 0xe0, 0xaf, 0x8d], 9);
export const s_18: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_19: Ptr = byteArray([0xe0, 0xae, 0xb2, 0xe0, 0xaf, 0x8d], 6);
export const s_20: Ptr = byteArray([0xe0, 0xae, 0xb3, 0xe0, 0xaf, 0x8d], 6);
export const s_21: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_22: Ptr = byteArray([0xe0, 0xaf, 0x81, 0xe0, 0xae, 0xae, 0xe0, 0xaf, 0x8d], 9);
export const s_23: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_24: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_25: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_26: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_27: Ptr = byteArray([0xe0, 0xae, 0xae], 3);
export const s_28: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_29: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_30: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_31: Ptr = byteArray([0xe0, 0xae, 0xbf], 3);
export const s_32: Ptr = byteArray([0xe0, 0xaf, 0x88], 3);
export const s_33: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_34: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_35: Ptr = byteArray([0xe0, 0xae, 0xbf, 0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x8d], 9);
export const s_36: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_37: Ptr = byteArray([0xe0, 0xae, 0x9a], 3);
export const s_38: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_39: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_40: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_0_0: Ptr = byteArray([0xe0, 0xae, 0xb5, 0xe0, 0xaf, 0x81], 6);
export const s_0_1: Ptr = byteArray([0xe0, 0xae, 0xb5, 0xe0, 0xaf, 0x82], 6);
export const s_0_2: Ptr = byteArray([0xe0, 0xae, 0xb5, 0xe0, 0xaf, 0x8a], 6);
export const s_0_3: Ptr = byteArray([0xe0, 0xae, 0xb5, 0xe0, 0xaf, 0x8b], 6);
export const a_0: among[] = structArray(among, 4, [{ s_size: 6, s: s_0_0, substring_i: 0, result: 3, function: 0 }, { s_size: 6, s: s_0_1, substring_i: 0, result: 4, function: 0 }, { s_size: 6, s: s_0_2, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_0_3, substring_i: 0, result: 1, function: 0 }]);
export const s_1_0: Ptr = byteArray([0xe0, 0xae, 0x95], 3);
export const s_1_1: Ptr = byteArray([0xe0, 0xae, 0x99], 3);
export const s_1_2: Ptr = byteArray([0xe0, 0xae, 0x9a], 3);
export const s_1_3: Ptr = byteArray([0xe0, 0xae, 0x9e], 3);
export const s_1_4: Ptr = byteArray([0xe0, 0xae, 0xa4], 3);
export const s_1_5: Ptr = byteArray([0xe0, 0xae, 0xa8], 3);
export const s_1_6: Ptr = byteArray([0xe0, 0xae, 0xaa], 3);
export const s_1_7: Ptr = byteArray([0xe0, 0xae, 0xae], 3);
export const s_1_8: Ptr = byteArray([0xe0, 0xae, 0xaf], 3);
export const s_1_9: Ptr = byteArray([0xe0, 0xae, 0xb5], 3);
export const a_1: among[] = structArray(among, 10, [{ s_size: 3, s: s_1_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_3, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_4, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_5, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_6, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_7, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_8, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_9, substring_i: 0, result: -1, function: 0 }]);
export const s_2_0: Ptr = byteArray([0xe0, 0xaf, 0x80], 3);
export const s_2_1: Ptr = byteArray([0xe0, 0xaf, 0x88], 3);
export const s_2_2: Ptr = byteArray([0xe0, 0xae, 0xbf], 3);
export const a_2: among[] = structArray(among, 3, [{ s_size: 3, s: s_2_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_2_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_2_2, substring_i: 0, result: -1, function: 0 }]);
export const s_3_0: Ptr = byteArray([0xe0, 0xaf, 0x80], 3);
export const s_3_1: Ptr = byteArray([0xe0, 0xaf, 0x81], 3);
export const s_3_2: Ptr = byteArray([0xe0, 0xaf, 0x82], 3);
export const s_3_3: Ptr = byteArray([0xe0, 0xaf, 0x86], 3);
export const s_3_4: Ptr = byteArray([0xe0, 0xaf, 0x87], 3);
export const s_3_5: Ptr = byteArray([0xe0, 0xaf, 0x88], 3);
export const s_3_6: Ptr = byteArray([0xe0, 0xae, 0xbe], 3);
export const s_3_7: Ptr = byteArray([0xe0, 0xae, 0xbf], 3);
export const a_3: among[] = structArray(among, 8, [{ s_size: 3, s: s_3_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_3_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_3_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_3_3, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_3_4, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_3_5, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_3_6, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_3_7, substring_i: 0, result: -1, function: 0 }]);
export const s_4_1: Ptr = byteArray([0xe0, 0xaf, 0x88], 3);
export const s_4_2: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const a_4: among[] = structArray(among, 3, [{ s_size: 0, s: null, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_4_1, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_4_2, substring_i: -2, result: 1, function: 0 }]);
export const s_5_0: Ptr = byteArray([0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x81], 6);
export const s_5_1: Ptr = byteArray([0xe0, 0xaf, 0x81, 0xe0, 0xae, 0x95, 0xe0, 0xaf, 0x8d], 9);
export const s_5_2: Ptr = byteArray([0xe0, 0xaf, 0x81, 0xe0, 0xae, 0x95, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0x95, 0xe0, 0xaf, 0x8d], 15);
export const s_5_3: Ptr = byteArray([0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0x95, 0xe0, 0xaf, 0x8d], 12);
export const s_5_4: Ptr = byteArray([0xe0, 0xae, 0xb1, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0x95, 0xe0, 0xaf, 0x8d], 12);
export const s_5_5: Ptr = byteArray([0xe0, 0xae, 0x99, 0xe0, 0xaf, 0x8d], 6);
export const s_5_6: Ptr = byteArray([0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x8d], 12);
export const s_5_7: Ptr = byteArray([0xe0, 0xae, 0xa4, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0xa4, 0xe0, 0xaf, 0x8d], 12);
export const s_5_8: Ptr = byteArray([0xe0, 0xae, 0xa8, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0xa4, 0xe0, 0xaf, 0x8d], 12);
export const s_5_9: Ptr = byteArray([0xe0, 0xae, 0xa8, 0xe0, 0xaf, 0x8d], 6);
export const s_5_10: Ptr = byteArray([0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0xaa, 0xe0, 0xaf, 0x8d], 12);
export const s_5_11: Ptr = byteArray([0xe0, 0xae, 0xaf, 0xe0, 0xaf, 0x8d], 6);
export const s_5_12: Ptr = byteArray([0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0xb1, 0xe0, 0xaf, 0x8d], 12);
export const s_5_13: Ptr = byteArray([0xe0, 0xae, 0xb5, 0xe0, 0xaf, 0x8d], 6);
export const s_5_14: Ptr = byteArray([0xe0, 0xae, 0xa8, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0xa4], 9);
export const s_5_15: Ptr = byteArray([0xe0, 0xae, 0xaf], 3);
export const s_5_16: Ptr = byteArray([0xe0, 0xae, 0xb5], 3);
export const a_5: among[] = structArray(among, 17, [{ s_size: 6, s: s_5_0, substring_i: 0, result: 8, function: 0 }, { s_size: 9, s: s_5_1, substring_i: 0, result: 7, function: 0 }, { s_size: 15, s: s_5_2, substring_i: 0, result: 7, function: 0 }, { s_size: 12, s: s_5_3, substring_i: 0, result: 3, function: 0 }, { s_size: 12, s: s_5_4, substring_i: 0, result: 4, function: 0 }, { s_size: 6, s: s_5_5, substring_i: 0, result: 9, function: 0 }, { s_size: 12, s: s_5_6, substring_i: 0, result: 5, function: 0 }, { s_size: 12, s: s_5_7, substring_i: 0, result: 6, function: 0 }, { s_size: 12, s: s_5_8, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_5_9, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_5_10, substring_i: 0, result: 3, function: 0 }, { s_size: 6, s: s_5_11, substring_i: 0, result: 2, function: 0 }, { s_size: 12, s: s_5_12, substring_i: 0, result: 4, function: 0 }, { s_size: 6, s: s_5_13, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_5_14, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_15, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_16, substring_i: 0, result: 1, function: 0 }]);
export const s_6_0: Ptr = byteArray([0xe0, 0xae, 0x95], 3);
export const s_6_1: Ptr = byteArray([0xe0, 0xae, 0x9a], 3);
export const s_6_2: Ptr = byteArray([0xe0, 0xae, 0x9f], 3);
export const s_6_3: Ptr = byteArray([0xe0, 0xae, 0xa4], 3);
export const s_6_4: Ptr = byteArray([0xe0, 0xae, 0xaa], 3);
export const s_6_5: Ptr = byteArray([0xe0, 0xae, 0xb1], 3);
export const a_6: among[] = structArray(among, 6, [{ s_size: 3, s: s_6_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_6_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_6_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_6_3, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_6_4, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_6_5, substring_i: 0, result: -1, function: 0 }]);
export const s_7_0: Ptr = byteArray([0xe0, 0xae, 0x95], 3);
export const s_7_1: Ptr = byteArray([0xe0, 0xae, 0x9a], 3);
export const s_7_2: Ptr = byteArray([0xe0, 0xae, 0x9f], 3);
export const s_7_3: Ptr = byteArray([0xe0, 0xae, 0xa4], 3);
export const s_7_4: Ptr = byteArray([0xe0, 0xae, 0xaa], 3);
export const s_7_5: Ptr = byteArray([0xe0, 0xae, 0xb1], 3);
export const a_7: among[] = structArray(among, 6, [{ s_size: 3, s: s_7_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_7_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_7_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_7_3, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_7_4, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_7_5, substring_i: 0, result: -1, function: 0 }]);
export const s_8_0: Ptr = byteArray([0xe0, 0xae, 0x9e], 3);
export const s_8_1: Ptr = byteArray([0xe0, 0xae, 0xa3], 3);
export const s_8_2: Ptr = byteArray([0xe0, 0xae, 0xa8], 3);
export const s_8_3: Ptr = byteArray([0xe0, 0xae, 0xa9], 3);
export const s_8_4: Ptr = byteArray([0xe0, 0xae, 0xae], 3);
export const s_8_5: Ptr = byteArray([0xe0, 0xae, 0xaf], 3);
export const s_8_6: Ptr = byteArray([0xe0, 0xae, 0xb0], 3);
export const s_8_7: Ptr = byteArray([0xe0, 0xae, 0xb2], 3);
export const s_8_8: Ptr = byteArray([0xe0, 0xae, 0xb3], 3);
export const s_8_9: Ptr = byteArray([0xe0, 0xae, 0xb4], 3);
export const s_8_10: Ptr = byteArray([0xe0, 0xae, 0xb5], 3);
export const a_8: among[] = structArray(among, 11, [{ s_size: 3, s: s_8_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_8_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_8_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_8_3, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_8_4, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_8_5, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_8_6, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_8_7, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_8_8, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_8_9, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_8_10, substring_i: 0, result: -1, function: 0 }]);
export const s_9_0: Ptr = byteArray([0xe0, 0xaf, 0x80], 3);
export const s_9_1: Ptr = byteArray([0xe0, 0xaf, 0x81], 3);
export const s_9_2: Ptr = byteArray([0xe0, 0xaf, 0x82], 3);
export const s_9_3: Ptr = byteArray([0xe0, 0xaf, 0x86], 3);
export const s_9_4: Ptr = byteArray([0xe0, 0xaf, 0x87], 3);
export const s_9_5: Ptr = byteArray([0xe0, 0xaf, 0x88], 3);
export const s_9_6: Ptr = byteArray([0xe0, 0xaf, 0x8d], 3);
export const s_9_7: Ptr = byteArray([0xe0, 0xae, 0xbe], 3);
export const s_9_8: Ptr = byteArray([0xe0, 0xae, 0xbf], 3);
export const a_9: among[] = structArray(among, 9, [{ s_size: 3, s: s_9_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_9_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_9_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_9_3, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_9_4, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_9_5, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_9_6, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_9_7, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_9_8, substring_i: 0, result: -1, function: 0 }]);
export const s_10_0: Ptr = byteArray([0xe0, 0xae, 0x85], 3);
export const s_10_1: Ptr = byteArray([0xe0, 0xae, 0x87], 3);
export const s_10_2: Ptr = byteArray([0xe0, 0xae, 0x89], 3);
export const a_10: among[] = structArray(among, 3, [{ s_size: 3, s: s_10_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_10_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_10_2, substring_i: 0, result: -1, function: 0 }]);
export const s_11_0: Ptr = byteArray([0xe0, 0xae, 0x95], 3);
export const s_11_1: Ptr = byteArray([0xe0, 0xae, 0x99], 3);
export const s_11_2: Ptr = byteArray([0xe0, 0xae, 0x9a], 3);
export const s_11_3: Ptr = byteArray([0xe0, 0xae, 0x9e], 3);
export const s_11_4: Ptr = byteArray([0xe0, 0xae, 0xa4], 3);
export const s_11_5: Ptr = byteArray([0xe0, 0xae, 0xa8], 3);
export const s_11_6: Ptr = byteArray([0xe0, 0xae, 0xaa], 3);
export const s_11_7: Ptr = byteArray([0xe0, 0xae, 0xae], 3);
export const s_11_8: Ptr = byteArray([0xe0, 0xae, 0xaf], 3);
export const s_11_9: Ptr = byteArray([0xe0, 0xae, 0xb5], 3);
export const a_11: among[] = structArray(among, 10, [{ s_size: 3, s: s_11_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_11_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_11_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_11_3, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_11_4, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_11_5, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_11_6, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_11_7, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_11_8, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_11_9, substring_i: 0, result: -1, function: 0 }]);
export const s_12_0: Ptr = byteArray([0xe0, 0xae, 0x95], 3);
export const s_12_1: Ptr = byteArray([0xe0, 0xae, 0x9a], 3);
export const s_12_2: Ptr = byteArray([0xe0, 0xae, 0x9f], 3);
export const s_12_3: Ptr = byteArray([0xe0, 0xae, 0xa4], 3);
export const s_12_4: Ptr = byteArray([0xe0, 0xae, 0xaa], 3);
export const s_12_5: Ptr = byteArray([0xe0, 0xae, 0xb1], 3);
export const a_12: among[] = structArray(among, 6, [{ s_size: 3, s: s_12_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_12_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_12_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_12_3, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_12_4, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_12_5, substring_i: 0, result: -1, function: 0 }]);
export const s_13_0: Ptr = byteArray([0xe0, 0xae, 0x95, 0xe0, 0xae, 0xb3, 0xe0, 0xaf, 0x8d], 9);
export const s_13_1: Ptr = byteArray([0xe0, 0xaf, 0x81, 0xe0, 0xae, 0x99, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0x95, 0xe0, 0xae, 0xb3, 0xe0, 0xaf, 0x8d], 18);
export const s_13_2: Ptr = byteArray([0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0x95, 0xe0, 0xae, 0xb3, 0xe0, 0xaf, 0x8d], 15);
export const s_13_3: Ptr = byteArray([0xe0, 0xae, 0xb1, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0x95, 0xe0, 0xae, 0xb3, 0xe0, 0xaf, 0x8d], 15);
export const a_13: among[] = structArray(among, 4, [{ s_size: 9, s: s_13_0, substring_i: 0, result: 4, function: 0 }, { s_size: 18, s: s_13_1, substring_i: -1, result: 1, function: 0 }, { s_size: 15, s: s_13_2, substring_i: -2, result: 3, function: 0 }, { s_size: 15, s: s_13_3, substring_i: -3, result: 2, function: 0 }]);
export const s_14_0: Ptr = byteArray([0xe0, 0xaf, 0x87], 3);
export const s_14_1: Ptr = byteArray([0xe0, 0xaf, 0x8b], 3);
export const s_14_2: Ptr = byteArray([0xe0, 0xae, 0xbe], 3);
export const a_14: among[] = structArray(among, 3, [{ s_size: 3, s: s_14_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_14_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_14_2, substring_i: 0, result: -1, function: 0 }]);
export const s_15_0: Ptr = byteArray([0xe0, 0xae, 0xaa, 0xe0, 0xae, 0xbf], 6);
export const s_15_1: Ptr = byteArray([0xe0, 0xae, 0xb5, 0xe0, 0xae, 0xbf], 6);
export const a_15: among[] = structArray(among, 2, [{ s_size: 6, s: s_15_0, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_15_1, substring_i: 0, result: -1, function: 0 }]);
export const s_16_0: Ptr = byteArray([0xe0, 0xaf, 0x80], 3);
export const s_16_1: Ptr = byteArray([0xe0, 0xaf, 0x81], 3);
export const s_16_2: Ptr = byteArray([0xe0, 0xaf, 0x82], 3);
export const s_16_3: Ptr = byteArray([0xe0, 0xaf, 0x86], 3);
export const s_16_4: Ptr = byteArray([0xe0, 0xaf, 0x87], 3);
export const s_16_5: Ptr = byteArray([0xe0, 0xaf, 0x88], 3);
export const s_16_6: Ptr = byteArray([0xe0, 0xae, 0xbe], 3);
export const s_16_7: Ptr = byteArray([0xe0, 0xae, 0xbf], 3);
export const a_16: among[] = structArray(among, 8, [{ s_size: 3, s: s_16_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_16_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_16_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_16_3, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_16_4, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_16_5, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_16_6, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_16_7, substring_i: 0, result: -1, function: 0 }]);
export const s_17_0: Ptr = byteArray([0xe0, 0xae, 0xaa, 0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x81], 15);
export const s_17_1: Ptr = byteArray([0xe0, 0xae, 0xb5, 0xe0, 0xae, 0xbf, 0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x81], 18);
export const s_17_2: Ptr = byteArray([0xe0, 0xae, 0xaa, 0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x81], 9);
export const s_17_3: Ptr = byteArray([0xe0, 0xae, 0xb5, 0xe0, 0xae, 0xbf, 0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x81], 12);
export const s_17_4: Ptr = byteArray([0xe0, 0xae, 0xaa, 0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0x9f, 0xe0, 0xae, 0xa4, 0xe0, 0xaf, 0x81], 18);
export const s_17_5: Ptr = byteArray([0xe0, 0xaf, 0x86, 0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0xb1, 0xe0, 0xaf, 0x81], 15);
export const s_17_6: Ptr = byteArray([0xe0, 0xaf, 0x81, 0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x88], 9);
export const s_17_7: Ptr = byteArray([0xe0, 0xae, 0xbf, 0xe0, 0xae, 0xb2, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0xb2, 0xe0, 0xaf, 0x88], 15);
export const s_17_8: Ptr = byteArray([0xe0, 0xaf, 0x81, 0xe0, 0xae, 0x9f, 0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x8d], 12);
export const s_17_9: Ptr = byteArray([0xe0, 0xaf, 0x86, 0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x81, 0xe0, 0xae, 0xae, 0xe0, 0xaf, 0x8d], 15);
export const s_17_10: Ptr = byteArray([0xe0, 0xae, 0xbf, 0xe0, 0xae, 0x9f, 0xe0, 0xae, 0xae, 0xe0, 0xaf, 0x8d], 12);
export const s_17_11: Ptr = byteArray([0xe0, 0xaf, 0x86, 0xe0, 0xae, 0xb2, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0xb2, 0xe0, 0xae, 0xbe, 0xe0, 0xae, 0xae, 0xe0, 0xaf, 0x8d], 21);
export const s_17_12: Ptr = byteArray([0xe0, 0xae, 0xaa, 0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0x9f], 12);
export const s_17_13: Ptr = byteArray([0xe0, 0xae, 0xaa, 0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0x9f, 0xe0, 0xae, 0xa3], 15);
export const s_17_14: Ptr = byteArray([0xe0, 0xaf, 0x86, 0xe0, 0xae, 0xa9], 6);
export const s_17_15: Ptr = byteArray([0xe0, 0xae, 0xa4, 0xe0, 0xae, 0xbe, 0xe0, 0xae, 0xa9], 9);
export const s_17_16: Ptr = byteArray([0xe0, 0xae, 0xaa, 0xe0, 0xae, 0x9f, 0xe0, 0xae, 0xbf, 0xe0, 0xae, 0xa4, 0xe0, 0xae, 0xbe, 0xe0, 0xae, 0xa9], 18);
export const s_17_17: Ptr = byteArray([0xe0, 0xaf, 0x81, 0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x88, 0xe0, 0xae, 0xaf], 12);
export const s_17_18: Ptr = byteArray([0xe0, 0xae, 0xbe, 0xe0, 0xae, 0x95, 0xe0, 0xae, 0xbf, 0xe0, 0xae, 0xaf], 12);
export const s_17_19: Ptr = byteArray([0xe0, 0xae, 0x95, 0xe0, 0xaf, 0x81, 0xe0, 0xae, 0xb0, 0xe0, 0xae, 0xbf, 0xe0, 0xae, 0xaf], 15);
export const s_17_20: Ptr = byteArray([0xe0, 0xae, 0xb2, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0xb2], 9);
export const s_17_21: Ptr = byteArray([0xe0, 0xaf, 0x81, 0xe0, 0xae, 0xb3, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0xb3], 12);
export const s_17_22: Ptr = byteArray([0xe0, 0xae, 0xbe, 0xe0, 0xae, 0x95, 0xe0, 0xae, 0xbf], 9);
export const s_17_23: Ptr = byteArray([0xe0, 0xae, 0xaa, 0xe0, 0xae, 0x9f, 0xe0, 0xae, 0xbf], 9);
export const s_17_24: Ptr = byteArray([0xe0, 0xae, 0xbf, 0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0xb1, 0xe0, 0xae, 0xbf], 15);
export const s_17_25: Ptr = byteArray([0xe0, 0xae, 0xaa, 0xe0, 0xae, 0xb1, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0xb1, 0xe0, 0xae, 0xbf], 15);
export const a_17: among[] = structArray(among, 26, [{ s_size: 15, s: s_17_0, substring_i: 0, result: 3, function: 0 }, { s_size: 18, s: s_17_1, substring_i: 0, result: 3, function: 0 }, { s_size: 9, s: s_17_2, substring_i: 0, result: 3, function: 0 }, { s_size: 12, s: s_17_3, substring_i: 0, result: 3, function: 0 }, { s_size: 18, s: s_17_4, substring_i: 0, result: 3, function: 0 }, { s_size: 15, s: s_17_5, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_17_6, substring_i: 0, result: 1, function: 0 }, { s_size: 15, s: s_17_7, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_17_8, substring_i: 0, result: 1, function: 0 }, { s_size: 15, s: s_17_9, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_17_10, substring_i: 0, result: 1, function: 0 }, { s_size: 21, s: s_17_11, substring_i: 0, result: 3, function: 0 }, { s_size: 12, s: s_17_12, substring_i: 0, result: 3, function: 0 }, { s_size: 15, s: s_17_13, substring_i: 0, result: 3, function: 0 }, { s_size: 6, s: s_17_14, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_17_15, substring_i: 0, result: 3, function: 0 }, { s_size: 18, s: s_17_16, substring_i: -1, result: 3, function: 0 }, { s_size: 12, s: s_17_17, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_17_18, substring_i: 0, result: 1, function: 0 }, { s_size: 15, s: s_17_19, substring_i: 0, result: 3, function: 0 }, { s_size: 9, s: s_17_20, substring_i: 0, result: 2, function: 0 }, { s_size: 12, s: s_17_21, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_17_22, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_17_23, substring_i: 0, result: 3, function: 0 }, { s_size: 15, s: s_17_24, substring_i: 0, result: 1, function: 0 }, { s_size: 15, s: s_17_25, substring_i: 0, result: 3, function: 0 }]);
export const s_18_0: Ptr = byteArray([0xe0, 0xaf, 0x80], 3);
export const s_18_1: Ptr = byteArray([0xe0, 0xaf, 0x81], 3);
export const s_18_2: Ptr = byteArray([0xe0, 0xaf, 0x82], 3);
export const s_18_3: Ptr = byteArray([0xe0, 0xaf, 0x86], 3);
export const s_18_4: Ptr = byteArray([0xe0, 0xaf, 0x87], 3);
export const s_18_5: Ptr = byteArray([0xe0, 0xaf, 0x88], 3);
export const s_18_6: Ptr = byteArray([0xe0, 0xae, 0xbe], 3);
export const s_18_7: Ptr = byteArray([0xe0, 0xae, 0xbf], 3);
export const a_18: among[] = structArray(among, 8, [{ s_size: 3, s: s_18_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_18_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_18_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_18_3, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_18_4, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_18_5, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_18_6, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_18_7, substring_i: 0, result: -1, function: 0 }]);
export const s_19_0: Ptr = byteArray([0xe0, 0xaf, 0x80], 3);
export const s_19_1: Ptr = byteArray([0xe0, 0xaf, 0x81], 3);
export const s_19_2: Ptr = byteArray([0xe0, 0xaf, 0x82], 3);
export const s_19_3: Ptr = byteArray([0xe0, 0xaf, 0x86], 3);
export const s_19_4: Ptr = byteArray([0xe0, 0xaf, 0x87], 3);
export const s_19_5: Ptr = byteArray([0xe0, 0xaf, 0x88], 3);
export const s_19_6: Ptr = byteArray([0xe0, 0xae, 0xbe], 3);
export const s_19_7: Ptr = byteArray([0xe0, 0xae, 0xbf], 3);
export const a_19: among[] = structArray(among, 8, [{ s_size: 3, s: s_19_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_19_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_19_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_19_3, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_19_4, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_19_5, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_19_6, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_19_7, substring_i: 0, result: -1, function: 0 }]);
export const s_20_0: Ptr = byteArray([0xe0, 0xaf, 0x80], 3);
export const s_20_1: Ptr = byteArray([0xe0, 0xaf, 0x8a, 0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x81], 9);
export const s_20_2: Ptr = byteArray([0xe0, 0xaf, 0x8b, 0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x81], 9);
export const s_20_3: Ptr = byteArray([0xe0, 0xae, 0xa4, 0xe0, 0xaf, 0x81], 6);
export const s_20_4: Ptr = byteArray([0xe0, 0xae, 0xbf, 0xe0, 0xae, 0xb0, 0xe0, 0xaf, 0x81, 0xe0, 0xae, 0xa8, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0xa4, 0xe0, 0xaf, 0x81], 21);
export const s_20_5: Ptr = byteArray([0xe0, 0xae, 0xbf, 0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0xb1, 0xe0, 0xaf, 0x81], 15);
export const s_20_6: Ptr = byteArray([0xe0, 0xaf, 0x81, 0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x88], 9);
export const s_20_7: Ptr = byteArray([0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x88], 6);
export const s_20_8: Ptr = byteArray([0xe0, 0xae, 0x95, 0xe0, 0xae, 0xa3, 0xe0, 0xaf, 0x8d], 9);
export const s_20_9: Ptr = byteArray([0xe0, 0xae, 0xae, 0xe0, 0xaf, 0x81, 0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x8d], 12);
export const s_20_10: Ptr = byteArray([0xe0, 0xae, 0xbf, 0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x8d], 9);
export const s_20_11: Ptr = byteArray([0xe0, 0xae, 0xbf, 0xe0, 0xae, 0x9f, 0xe0, 0xae, 0xae, 0xe0, 0xaf, 0x8d], 12);
export const s_20_12: Ptr = byteArray([0xe0, 0xae, 0xae, 0xe0, 0xaf, 0x87, 0xe0, 0xae, 0xb1, 0xe0, 0xaf, 0x8d], 12);
export const s_20_13: Ptr = byteArray([0xe0, 0xae, 0xbf, 0xe0, 0xae, 0xb1, 0xe0, 0xaf, 0x8d], 9);
export const s_20_14: Ptr = byteArray([0xe0, 0xae, 0xb2, 0xe0, 0xaf, 0x8d], 6);
export const s_20_15: Ptr = byteArray([0xe0, 0xae, 0xae, 0xe0, 0xaf, 0x87, 0xe0, 0xae, 0xb2, 0xe0, 0xaf, 0x8d], 12);
export const s_20_16: Ptr = byteArray([0xe0, 0xae, 0xbe, 0xe0, 0xae, 0xae, 0xe0, 0xae, 0xb2, 0xe0, 0xaf, 0x8d], 12);
export const s_20_17: Ptr = byteArray([0xe0, 0xae, 0xbe, 0xe0, 0xae, 0xb2, 0xe0, 0xaf, 0x8d], 9);
export const s_20_18: Ptr = byteArray([0xe0, 0xae, 0xbf, 0xe0, 0xae, 0xb2, 0xe0, 0xaf, 0x8d], 9);
export const s_20_19: Ptr = byteArray([0xe0, 0xaf, 0x81, 0xe0, 0xae, 0xb3, 0xe0, 0xaf, 0x8d], 9);
export const s_20_20: Ptr = byteArray([0xe0, 0xae, 0x95, 0xe0, 0xaf, 0x80, 0xe0, 0xae, 0xb4, 0xe0, 0xaf, 0x8d], 12);
export const s_20_21: Ptr = byteArray([0xe0, 0xae, 0xb5, 0xe0, 0xae, 0xbf, 0xe0, 0xae, 0x9f], 9);
export const a_20: among[] = structArray(among, 22, [{ s_size: 3, s: s_20_0, substring_i: 0, result: 7, function: 0 }, { s_size: 9, s: s_20_1, substring_i: 0, result: 2, function: 0 }, { s_size: 9, s: s_20_2, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_20_3, substring_i: 0, result: 6, function: 0 }, { s_size: 21, s: s_20_4, substring_i: -1, result: 2, function: 0 }, { s_size: 15, s: s_20_5, substring_i: 0, result: 2, function: 0 }, { s_size: 9, s: s_20_6, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_20_7, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_20_8, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_20_9, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_20_10, substring_i: 0, result: 3, function: 0 }, { s_size: 12, s: s_20_11, substring_i: 0, result: 4, function: 0 }, { s_size: 12, s: s_20_12, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_20_13, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_20_14, substring_i: 0, result: 5, function: 0 }, { s_size: 12, s: s_20_15, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_20_16, substring_i: -2, result: 2, function: 0 }, { s_size: 9, s: s_20_17, substring_i: -3, result: 2, function: 0 }, { s_size: 9, s: s_20_18, substring_i: -4, result: 2, function: 0 }, { s_size: 9, s: s_20_19, substring_i: 0, result: 2, function: 0 }, { s_size: 12, s: s_20_20, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_20_21, substring_i: 0, result: 2, function: 0 }]);
export const s_21_0: Ptr = byteArray([0xe0, 0xae, 0x95], 3);
export const s_21_1: Ptr = byteArray([0xe0, 0xae, 0x9a], 3);
export const s_21_2: Ptr = byteArray([0xe0, 0xae, 0x9f], 3);
export const s_21_3: Ptr = byteArray([0xe0, 0xae, 0xa4], 3);
export const s_21_4: Ptr = byteArray([0xe0, 0xae, 0xaa], 3);
export const s_21_5: Ptr = byteArray([0xe0, 0xae, 0xb1], 3);
export const a_21: among[] = structArray(among, 6, [{ s_size: 3, s: s_21_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_21_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_21_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_21_3, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_21_4, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_21_5, substring_i: 0, result: -1, function: 0 }]);
export const s_22_0: Ptr = byteArray([0xe0, 0xae, 0x95], 3);
export const s_22_1: Ptr = byteArray([0xe0, 0xae, 0x9a], 3);
export const s_22_2: Ptr = byteArray([0xe0, 0xae, 0x9f], 3);
export const s_22_3: Ptr = byteArray([0xe0, 0xae, 0xa4], 3);
export const s_22_4: Ptr = byteArray([0xe0, 0xae, 0xaa], 3);
export const s_22_5: Ptr = byteArray([0xe0, 0xae, 0xb1], 3);
export const a_22: among[] = structArray(among, 6, [{ s_size: 3, s: s_22_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_22_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_22_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_22_3, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_22_4, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_22_5, substring_i: 0, result: -1, function: 0 }]);
export const s_23_0: Ptr = byteArray([0xe0, 0xae, 0x85], 3);
export const s_23_1: Ptr = byteArray([0xe0, 0xae, 0x86], 3);
export const s_23_2: Ptr = byteArray([0xe0, 0xae, 0x87], 3);
export const s_23_3: Ptr = byteArray([0xe0, 0xae, 0x88], 3);
export const s_23_4: Ptr = byteArray([0xe0, 0xae, 0x89], 3);
export const s_23_5: Ptr = byteArray([0xe0, 0xae, 0x8a], 3);
export const s_23_6: Ptr = byteArray([0xe0, 0xae, 0x8e], 3);
export const s_23_7: Ptr = byteArray([0xe0, 0xae, 0x8f], 3);
export const s_23_8: Ptr = byteArray([0xe0, 0xae, 0x90], 3);
export const s_23_9: Ptr = byteArray([0xe0, 0xae, 0x92], 3);
export const s_23_10: Ptr = byteArray([0xe0, 0xae, 0x93], 3);
export const s_23_11: Ptr = byteArray([0xe0, 0xae, 0x94], 3);
export const a_23: among[] = structArray(among, 12, [{ s_size: 3, s: s_23_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_23_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_23_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_23_3, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_23_4, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_23_5, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_23_6, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_23_7, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_23_8, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_23_9, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_23_10, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_23_11, substring_i: 0, result: -1, function: 0 }]);
export const s_24_0: Ptr = byteArray([0xe0, 0xaf, 0x80], 3);
export const s_24_1: Ptr = byteArray([0xe0, 0xaf, 0x81], 3);
export const s_24_2: Ptr = byteArray([0xe0, 0xaf, 0x82], 3);
export const s_24_3: Ptr = byteArray([0xe0, 0xaf, 0x86], 3);
export const s_24_4: Ptr = byteArray([0xe0, 0xaf, 0x87], 3);
export const s_24_5: Ptr = byteArray([0xe0, 0xaf, 0x88], 3);
export const s_24_6: Ptr = byteArray([0xe0, 0xae, 0xbe], 3);
export const s_24_7: Ptr = byteArray([0xe0, 0xae, 0xbf], 3);
export const a_24: among[] = structArray(among, 8, [{ s_size: 3, s: s_24_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_24_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_24_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_24_3, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_24_4, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_24_5, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_24_6, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_24_7, substring_i: 0, result: -1, function: 0 }]);
export const s_25_0: Ptr = byteArray([0xe0, 0xae, 0x95, 0xe0, 0xaf, 0x81], 6);
export const s_25_1: Ptr = byteArray([0xe0, 0xae, 0xaa, 0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x81], 9);
export const s_25_2: Ptr = byteArray([0xe0, 0xae, 0xa4, 0xe0, 0xaf, 0x81], 6);
export const s_25_3: Ptr = byteArray([0xe0, 0xae, 0xbf, 0xe0, 0xae, 0xb1, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0xb1, 0xe0, 0xaf, 0x81], 15);
export const s_25_4: Ptr = byteArray([0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x88], 6);
export const s_25_5: Ptr = byteArray([0xe0, 0xae, 0xb5, 0xe0, 0xaf, 0x88], 6);
export const s_25_6: Ptr = byteArray([0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x86, 0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x8d], 12);
export const s_25_7: Ptr = byteArray([0xe0, 0xaf, 0x87, 0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x8d], 9);
export const s_25_8: Ptr = byteArray([0xe0, 0xae, 0xa9, 0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x8d], 9);
export const s_25_9: Ptr = byteArray([0xe0, 0xae, 0xaa, 0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x8d], 9);
export const s_25_10: Ptr = byteArray([0xe0, 0xae, 0xb5, 0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x8d], 9);
export const s_25_11: Ptr = byteArray([0xe0, 0xae, 0xbe, 0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x8d], 9);
export const s_25_12: Ptr = byteArray([0xe0, 0xae, 0xa9, 0xe0, 0xae, 0xbe, 0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x8d], 12);
export const s_25_13: Ptr = byteArray([0xe0, 0xae, 0xae, 0xe0, 0xae, 0xbf, 0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x8d], 12);
export const s_25_14: Ptr = byteArray([0xe0, 0xae, 0x95, 0xe0, 0xaf, 0x81, 0xe0, 0xae, 0xae, 0xe0, 0xaf, 0x8d], 12);
export const s_25_15: Ptr = byteArray([0xe0, 0xae, 0x9f, 0xe0, 0xaf, 0x81, 0xe0, 0xae, 0xae, 0xe0, 0xaf, 0x8d], 12);
export const s_25_16: Ptr = byteArray([0xe0, 0xae, 0xa4, 0xe0, 0xaf, 0x81, 0xe0, 0xae, 0xae, 0xe0, 0xaf, 0x8d], 12);
export const s_25_17: Ptr = byteArray([0xe0, 0xae, 0xb1, 0xe0, 0xaf, 0x81, 0xe0, 0xae, 0xae, 0xe0, 0xaf, 0x8d], 12);
export const s_25_18: Ptr = byteArray([0xe0, 0xaf, 0x86, 0xe0, 0xae, 0xae, 0xe0, 0xaf, 0x8d], 9);
export const s_25_19: Ptr = byteArray([0xe0, 0xaf, 0x87, 0xe0, 0xae, 0xae, 0xe0, 0xaf, 0x8d], 9);
export const s_25_20: Ptr = byteArray([0xe0, 0xaf, 0x8b, 0xe0, 0xae, 0xae, 0xe0, 0xaf, 0x8d], 9);
export const s_25_21: Ptr = byteArray([0xe0, 0xae, 0xa9, 0xe0, 0xae, 0xae, 0xe0, 0xaf, 0x8d], 9);
export const s_25_22: Ptr = byteArray([0xe0, 0xae, 0xaa, 0xe0, 0xae, 0xae, 0xe0, 0xaf, 0x8d], 9);
export const s_25_23: Ptr = byteArray([0xe0, 0xae, 0xbe, 0xe0, 0xae, 0xae, 0xe0, 0xaf, 0x8d], 9);
export const s_25_24: Ptr = byteArray([0xe0, 0xae, 0xbe, 0xe0, 0xae, 0xaf, 0xe0, 0xaf, 0x8d], 9);
export const s_25_25: Ptr = byteArray([0xe0, 0xaf, 0x80, 0xe0, 0xae, 0xb0, 0xe0, 0xaf, 0x8d], 9);
export const s_25_26: Ptr = byteArray([0xe0, 0xae, 0xa9, 0xe0, 0xae, 0xb0, 0xe0, 0xaf, 0x8d], 9);
export const s_25_27: Ptr = byteArray([0xe0, 0xae, 0xaa, 0xe0, 0xae, 0xb0, 0xe0, 0xaf, 0x8d], 9);
export const s_25_28: Ptr = byteArray([0xe0, 0xaf, 0x80, 0xe0, 0xae, 0xaf, 0xe0, 0xae, 0xb0, 0xe0, 0xaf, 0x8d], 12);
export const s_25_29: Ptr = byteArray([0xe0, 0xae, 0xb5, 0xe0, 0xae, 0xb0, 0xe0, 0xaf, 0x8d], 9);
export const s_25_30: Ptr = byteArray([0xe0, 0xae, 0xbe, 0xe0, 0xae, 0xb0, 0xe0, 0xaf, 0x8d], 9);
export const s_25_31: Ptr = byteArray([0xe0, 0xae, 0xa9, 0xe0, 0xae, 0xbe, 0xe0, 0xae, 0xb0, 0xe0, 0xaf, 0x8d], 12);
export const s_25_32: Ptr = byteArray([0xe0, 0xae, 0xae, 0xe0, 0xae, 0xbe, 0xe0, 0xae, 0xb0, 0xe0, 0xaf, 0x8d], 12);
export const s_25_33: Ptr = byteArray([0xe0, 0xae, 0x95, 0xe0, 0xaf, 0x8a, 0xe0, 0xae, 0xa3, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0x9f, 0xe0, 0xae, 0xbf, 0xe0, 0xae, 0xb0, 0xe0, 0xaf, 0x8d], 24);
export const s_25_34: Ptr = byteArray([0xe0, 0xae, 0xa9, 0xe0, 0xae, 0xbf, 0xe0, 0xae, 0xb0, 0xe0, 0xaf, 0x8d], 12);
export const s_25_35: Ptr = byteArray([0xe0, 0xae, 0xa9, 0xe0, 0xae, 0xb3, 0xe0, 0xaf, 0x8d], 9);
export const s_25_36: Ptr = byteArray([0xe0, 0xae, 0xaa, 0xe0, 0xae, 0xb3, 0xe0, 0xaf, 0x8d], 9);
export const s_25_37: Ptr = byteArray([0xe0, 0xae, 0xb5, 0xe0, 0xae, 0xb3, 0xe0, 0xaf, 0x8d], 9);
export const s_25_38: Ptr = byteArray([0xe0, 0xae, 0xbe, 0xe0, 0xae, 0xb3, 0xe0, 0xaf, 0x8d], 9);
export const s_25_39: Ptr = byteArray([0xe0, 0xae, 0xa9, 0xe0, 0xae, 0xbe, 0xe0, 0xae, 0xb3, 0xe0, 0xaf, 0x8d], 12);
export const s_25_40: Ptr = byteArray([0xe0, 0xae, 0x95], 3);
export const s_25_41: Ptr = byteArray([0xe0, 0xae, 0xa4], 3);
export const s_25_42: Ptr = byteArray([0xe0, 0xae, 0xa9], 3);
export const s_25_43: Ptr = byteArray([0xe0, 0xae, 0xaa], 3);
export const s_25_44: Ptr = byteArray([0xe0, 0xae, 0xaf], 3);
export const s_25_45: Ptr = byteArray([0xe0, 0xae, 0xbe], 3);
export const a_25: among[] = structArray(among, 46, [{ s_size: 6, s: s_25_0, substring_i: 0, result: 6, function: 0 }, { s_size: 9, s: s_25_1, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_25_2, substring_i: 0, result: 3, function: 0 }, { s_size: 15, s: s_25_3, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_25_4, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_25_5, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_25_6, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_25_7, substring_i: 0, result: 5, function: 0 }, { s_size: 9, s: s_25_8, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_25_9, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_25_10, substring_i: 0, result: 2, function: 0 }, { s_size: 9, s: s_25_11, substring_i: 0, result: 4, function: 0 }, { s_size: 12, s: s_25_12, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_25_13, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_25_14, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_25_15, substring_i: 0, result: 5, function: 0 }, { s_size: 12, s: s_25_16, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_25_17, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_25_18, substring_i: 0, result: 5, function: 0 }, { s_size: 9, s: s_25_19, substring_i: 0, result: 5, function: 0 }, { s_size: 9, s: s_25_20, substring_i: 0, result: 5, function: 0 }, { s_size: 9, s: s_25_21, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_25_22, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_25_23, substring_i: 0, result: 5, function: 0 }, { s_size: 9, s: s_25_24, substring_i: 0, result: 5, function: 0 }, { s_size: 9, s: s_25_25, substring_i: 0, result: 5, function: 0 }, { s_size: 9, s: s_25_26, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_25_27, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_25_28, substring_i: 0, result: 5, function: 0 }, { s_size: 9, s: s_25_29, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_25_30, substring_i: 0, result: 5, function: 0 }, { s_size: 12, s: s_25_31, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_25_32, substring_i: -2, result: 1, function: 0 }, { s_size: 24, s: s_25_33, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_25_34, substring_i: 0, result: 5, function: 0 }, { s_size: 9, s: s_25_35, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_25_36, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_25_37, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_25_38, substring_i: 0, result: 5, function: 0 }, { s_size: 12, s: s_25_39, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_25_40, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_25_41, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_25_42, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_25_43, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_25_44, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_25_45, substring_i: 0, result: 5, function: 0 }]);
export const s_26_0: Ptr = byteArray([0xe0, 0xae, 0x95, 0xe0, 0xae, 0xbf, 0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0xb1, 0xe0, 0xaf, 0x8d], 18);
export const s_26_1: Ptr = byteArray([0xe0, 0xae, 0xbe, 0xe0, 0xae, 0xa8, 0xe0, 0xae, 0xbf, 0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0xb1, 0xe0, 0xaf, 0x8d], 21);
export const s_26_2: Ptr = byteArray([0xe0, 0xae, 0x95, 0xe0, 0xae, 0xbf, 0xe0, 0xae, 0xb1, 0xe0, 0xaf, 0x8d], 12);
export const s_26_3: Ptr = byteArray([0xe0, 0xae, 0x95, 0xe0, 0xae, 0xbf, 0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0xb1], 15);
export const s_26_4: Ptr = byteArray([0xe0, 0xae, 0xbe, 0xe0, 0xae, 0xa8, 0xe0, 0xae, 0xbf, 0xe0, 0xae, 0xa9, 0xe0, 0xaf, 0x8d, 0xe0, 0xae, 0xb1], 18);
export const s_26_5: Ptr = byteArray([0xe0, 0xae, 0x95, 0xe0, 0xae, 0xbf, 0xe0, 0xae, 0xb1], 9);
export const a_26: among[] = structArray(among, 6, [{ s_size: 18, s: s_26_0, substring_i: 0, result: -1, function: 0 }, { s_size: 21, s: s_26_1, substring_i: 0, result: -1, function: 0 }, { s_size: 12, s: s_26_2, substring_i: 0, result: -1, function: 0 }, { s_size: 15, s: s_26_3, substring_i: 0, result: -1, function: 0 }, { s_size: 18, s: s_26_4, substring_i: 0, result: -1, function: 0 }, { s_size: 9, s: s_26_5, substring_i: 0, result: -1, function: 0 }]);

export function r_has_min_length(z: SN_env): number {
  return +(len_utf8(z.p) > 4);
}

export function r_fix_va_start(z: SN_env): number {
  let among_var: number = 0;
  z.bra = z.c;
  if (z.c + 5 >= z.l || z.p.$u8(z.c + 5) >> 5 !== 4 || (3078 >> (z.p.$u8(z.c + 5) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among(z, firstOf(a_0), 4, null);
  if (among_var === 0) {
    return 0;
  }
  z.ket = z.c;
  switch (among_var) {
    case 1:
      {
        const ret: number = slice_from_s(z, 3, s_0);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 3, s_1);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      {
        const ret: number = slice_from_s(z, 3, s_2);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
      {
        const ret: number = slice_from_s(z, 3, s_3);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_fix_endings(z: SN_env): number {
  let v_2: number = 0;
  {
    const v_1: number = z.c;
    while (true) {
      lab1: {
        v_2 = z.c;
        {
          const ret: number = r_fix_ending(z);
          if (ret === 0) {
            break lab1;
          }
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
  return 1;
}

export function r_remove_question_prefixes(z: SN_env): number {
  z.bra = z.c;
  if (eq_s(z, 3, s_4) === 0) {
    return 0;
  }
  if (find_among(z, firstOf(a_1), 10, null) === 0) {
    return 0;
  }
  if (eq_s(z, 3, s_5) === 0) {
    return 0;
  }
  z.ket = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  {
    const v_1: number = z.c;
    {
      const ret: number = r_fix_va_start(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_1;
  }
  return 1;
}

export function r_fix_ending(z: SN_env): number {
  let v_1: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  let v_6: number = 0;
  let among_var: number = 0;
  if (len_utf8(z.p) <= 3) {
    return 0;
  }
  z.lb = z.c;
  z.c = z.l;
  do {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      among_var = find_among_b(z, firstOf(a_5), 17, null);
      if (among_var === 0) {
        break lab0;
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
          break;
        case 2:
          {
            const v_2: number = z.l - z.c;
            if (find_among_b(z, firstOf(a_2), 3, null) === 0) {
              break lab0;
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
          {
            const ret: number = slice_from_s(z, 6, s_6);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 4:
          {
            const ret: number = slice_from_s(z, 6, s_7);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 5:
          {
            const ret: number = slice_from_s(z, 6, s_8);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 6:
          if ((z as any as SN_local).b_found_vetrumai_urupu === 0) {
            break lab0;
          }
          {
            lab1: {
              v_3 = z.l - z.c;
              if (eq_s_b(z, 3, s_9) === 0) {
                break lab1;
              }
              break lab0;
            }
            z.c = z.l - v_3;
          }
          {
            const ret: number = slice_from_s(z, 6, s_10);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 7:
          {
            const ret: number = slice_from_s(z, 3, s_11);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 8:
          {
            lab2: {
              v_4 = z.l - z.c;
              if (find_among_b(z, firstOf(a_3), 8, null) === 0) {
                break lab2;
              }
              break lab0;
            }
            z.c = z.l - v_4;
          }
          {
            const ret: number = slice_del(z);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 9:
          if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) !== 136 && z.p.$u8(z.c - 1) !== 141) {
            among_var = 2;
          } else {
            among_var = find_among_b(z, firstOf(a_4), 3, null);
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
                const ret: number = slice_from_s(z, 6, s_12);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
          }
          break;
      }
      break;
    }
    z.c = z.l - v_1;
    z.ket = z.c;
    if (eq_s_b(z, 3, s_13) === 0) {
      return 0;
    }
    do {
      lab3: {
        v_5 = z.l - z.c;
        if (find_among_b(z, firstOf(a_6), 6, null) === 0) {
          break lab3;
        }
        {
          lab4: {
            v_6 = z.l - z.c;
            if (eq_s_b(z, 3, s_14) === 0) {
              z.c = z.l - v_6;
              break lab4;
            }
            if (find_among_b(z, firstOf(a_7), 6, null) === 0) {
              z.c = z.l - v_6;
              break lab4;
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
      }
      lab5: {
        z.c = z.l - v_5;
        if (find_among_b(z, firstOf(a_8), 11, null) === 0) {
          break lab5;
        }
        z.bra = z.c;
        if (eq_s_b(z, 3, s_15) === 0) {
          break lab5;
        }
        {
          const ret: number = slice_del(z);
          if (ret < 0) {
            return ret;
          }
        }
        break;
      }
      z.c = z.l - v_5;
      {
        const v_7: number = z.l - z.c;
        if (find_among_b(z, firstOf(a_9), 9, null) === 0) {
          return 0;
        }
        z.c = z.l - v_7;
      }
      z.bra = z.c;
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
    } while (false);
  } while (false);
  z.c = z.lb;
  return 1;
}

export function r_remove_pronoun_prefixes(z: SN_env): number {
  z.bra = z.c;
  if (z.c + 2 >= z.l || z.p.$u8(z.c + 2) >> 5 !== 4 || (672 >> (z.p.$u8(z.c + 2) & 0x1f) & 1) === 0) {
    return 0;
  }
  if (find_among(z, firstOf(a_10), 3, null) === 0) {
    return 0;
  }
  if (find_among(z, firstOf(a_11), 10, null) === 0) {
    return 0;
  }
  if (eq_s(z, 3, s_16) === 0) {
    return 0;
  }
  z.ket = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  {
    const v_1: number = z.c;
    {
      const ret: number = r_fix_va_start(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_1;
  }
  return 1;
}

export function r_remove_plural_suffix(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  z.lb = z.c;
  z.c = z.l;
  z.ket = z.c;
  if (z.c - 8 <= z.lb || z.p.$u8(z.c - 1) !== 141) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_13), 4, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
      do {
        lab0: {
          v_1 = z.l - z.c;
          if (find_among_b(z, firstOf(a_12), 6, null) === 0) {
            break lab0;
          }
          {
            const ret: number = slice_from_s(z, 9, s_17);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        z.c = z.l - v_1;
        {
          const ret: number = slice_from_s(z, 3, s_18);
          if (ret < 0) {
            return ret;
          }
        }
      } while (false);
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 6, s_19);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      {
        const ret: number = slice_from_s(z, 6, s_20);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  z.c = z.lb;
  return 1;
}

export function r_remove_question_suffixes(z: SN_env): number {
  let v_1: number = 0;
  {
    const ret: number = r_has_min_length(z);
    if (ret <= 0) {
      return ret;
    }
  }
  z.lb = z.c;
  z.c = z.l;
  {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      if (find_among_b(z, firstOf(a_14), 3, null) === 0) {
        break lab0;
      }
      z.bra = z.c;
      {
        const ret: number = slice_from_s(z, 3, s_21);
        if (ret < 0) {
          return ret;
        }
      }
    }
    z.c = z.l - v_1;
  }
  z.c = z.lb;
  {
    const ret: number = r_fix_endings(z);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_remove_command_suffixes(z: SN_env): number {
  {
    const ret: number = r_has_min_length(z);
    if (ret <= 0) {
      return ret;
    }
  }
  z.lb = z.c;
  z.c = z.l;
  z.ket = z.c;
  if (z.c - 5 <= z.lb || z.p.$u8(z.c - 1) !== 191) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_15), 2, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  z.c = z.lb;
  return 1;
}

export function r_remove_um(z: SN_env): number {
  {
    const ret: number = r_has_min_length(z);
    if (ret <= 0) {
      return ret;
    }
  }
  z.lb = z.c;
  z.c = z.l;
  z.ket = z.c;
  if (eq_s_b(z, 9, s_22) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_from_s(z, 3, s_23);
    if (ret < 0) {
      return ret;
    }
  }
  z.c = z.lb;
  {
    const v_1: number = z.c;
    {
      const ret: number = r_fix_ending(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_1;
  }
  return 1;
}

export function r_remove_common_word_endings(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  {
    const ret: number = r_has_min_length(z);
    if (ret <= 0) {
      return ret;
    }
  }
  z.lb = z.c;
  z.c = z.l;
  z.ket = z.c;
  among_var = find_among_b(z, firstOf(a_17), 26, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
      {
        const ret: number = slice_from_s(z, 3, s_24);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        lab0: {
          v_1 = z.l - z.c;
          if (find_among_b(z, firstOf(a_16), 8, null) === 0) {
            break lab0;
          }
          return 0;
        }
        z.c = z.l - v_1;
      }
      {
        const ret: number = slice_from_s(z, 3, s_25);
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
  z.c = z.lb;
  {
    const ret: number = r_fix_endings(z);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_remove_vetrumai_urupukal(z: SN_env): number {
  let v_1: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  let v_7: number = 0;
  let v_8: number = 0;
  let v_10: number = 0;
  let among_var: number = 0;
  (z as any as SN_local).b_found_vetrumai_urupu = 0;
  {
    const ret: number = r_has_min_length(z);
    if (ret <= 0) {
      return ret;
    }
  }
  z.lb = z.c;
  z.c = z.l;
  do {
    lab0: {
      v_1 = z.l - z.c;
      {
        const v_2: number = z.l - z.c;
        z.ket = z.c;
        if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 4 || (-2147475197 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
          break lab0;
        }
        among_var = find_among_b(z, firstOf(a_20), 22, null);
        if (among_var === 0) {
          break lab0;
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
            break;
          case 2:
            {
              const ret: number = slice_from_s(z, 3, s_26);
              if (ret < 0) {
                return ret;
              }
            }
            break;
          case 3:
            {
              lab1: {
                v_3 = z.l - z.c;
                if (eq_s_b(z, 3, s_27) === 0) {
                  break lab1;
                }
                break lab0;
              }
              z.c = z.l - v_3;
            }
            {
              const ret: number = slice_from_s(z, 3, s_28);
              if (ret < 0) {
                return ret;
              }
            }
            break;
          case 4:
            if (len_utf8(z.p) < 7) {
              break lab0;
            }
            {
              const ret: number = slice_from_s(z, 3, s_29);
              if (ret < 0) {
                return ret;
              }
            }
            break;
          case 5:
            {
              lab2: {
                v_4 = z.l - z.c;
                if (find_among_b(z, firstOf(a_18), 8, null) === 0) {
                  break lab2;
                }
                break lab0;
              }
              z.c = z.l - v_4;
            }
            {
              const ret: number = slice_from_s(z, 3, s_30);
              if (ret < 0) {
                return ret;
              }
            }
            break;
          case 6:
            {
              lab3: {
                v_5 = z.l - z.c;
                if (find_among_b(z, firstOf(a_19), 8, null) === 0) {
                  break lab3;
                }
                break lab0;
              }
              z.c = z.l - v_5;
            }
            {
              const ret: number = slice_del(z);
              if (ret < 0) {
                return ret;
              }
            }
            break;
          case 7:
            {
              const ret: number = slice_from_s(z, 3, s_31);
              if (ret < 0) {
                return ret;
              }
            }
            break;
        }
        z.c = z.l - v_2;
      }
      break;
    }
    z.c = z.l - v_1;
    {
      const v_6: number = z.l - z.c;
      z.ket = z.c;
      if (eq_s_b(z, 3, s_32) === 0) {
        return 0;
      }
      do {
        lab4: {
          v_7 = z.l - z.c;
          {
            lab5: {
              v_8 = z.l - z.c;
              if (find_among_b(z, firstOf(a_21), 6, null) === 0) {
                break lab5;
              }
              break lab4;
            }
            z.c = z.l - v_8;
          }
          break;
        }
        z.c = z.l - v_7;
        {
          const v_9: number = z.l - z.c;
          if (find_among_b(z, firstOf(a_22), 6, null) === 0) {
            return 0;
          }
          if (eq_s_b(z, 3, s_33) === 0) {
            return 0;
          }
          z.c = z.l - v_9;
        }
      } while (false);
      z.bra = z.c;
      {
        const ret: number = slice_from_s(z, 3, s_34);
        if (ret < 0) {
          return ret;
        }
      }
      z.c = z.l - v_6;
    }
  } while (false);
  (z as any as SN_local).b_found_vetrumai_urupu = 1;
  {
    lab6: {
      v_10 = z.l - z.c;
      z.ket = z.c;
      if (eq_s_b(z, 9, s_35) === 0) {
        break lab6;
      }
      z.bra = z.c;
      {
        const ret: number = slice_from_s(z, 3, s_36);
        if (ret < 0) {
          return ret;
        }
      }
    }
    z.c = z.l - v_10;
  }
  z.c = z.lb;
  {
    const ret: number = r_fix_endings(z);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_remove_tense_suffixes(z: SN_env): number {
  let v_1: number = 0;
  while (true) {
    lab0: {
      v_1 = z.c;
      {
        const ret: number = r_remove_tense_suffix(z);
        if (ret === 0) {
          break lab0;
        }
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

export function r_remove_tense_suffix(z: SN_env): number {
  let v_1: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  let v_7: number = 0;
  let among_var: number = 0;
  let b_found_a_match: number = 0;
  b_found_a_match = 0;
  {
    const ret: number = r_has_min_length(z);
    if (ret <= 0) {
      return ret;
    }
  }
  z.lb = z.c;
  z.c = z.l;
  {
    lab0: {
      v_1 = z.l - z.c;
      {
        const v_2: number = z.l - z.c;
        z.ket = z.c;
        among_var = find_among_b(z, firstOf(a_25), 46, null);
        if (among_var === 0) {
          break lab0;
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
            break;
          case 2:
            {
              lab1: {
                v_3 = z.l - z.c;
                if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 4 || (1951712 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
                  break lab1;
                }
                if (find_among_b(z, firstOf(a_23), 12, null) === 0) {
                  break lab1;
                }
                break lab0;
              }
              z.c = z.l - v_3;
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
              lab2: {
                v_4 = z.l - z.c;
                if (find_among_b(z, firstOf(a_24), 8, null) === 0) {
                  break lab2;
                }
                break lab0;
              }
              z.c = z.l - v_4;
            }
            {
              const ret: number = slice_del(z);
              if (ret < 0) {
                return ret;
              }
            }
            break;
          case 4:
            {
              lab3: {
                v_5 = z.l - z.c;
                if (eq_s_b(z, 3, s_37) === 0) {
                  break lab3;
                }
                break lab0;
              }
              z.c = z.l - v_5;
            }
            {
              const ret: number = slice_from_s(z, 3, s_38);
              if (ret < 0) {
                return ret;
              }
            }
            break;
          case 5:
            {
              const ret: number = slice_from_s(z, 3, s_39);
              if (ret < 0) {
                return ret;
              }
            }
            break;
          case 6:
            {
              const v_6: number = z.l - z.c;
              if (eq_s_b(z, 3, s_40) === 0) {
                break lab0;
              }
              z.c = z.l - v_6;
            }
            {
              const ret: number = slice_del(z);
              if (ret < 0) {
                return ret;
              }
            }
            break;
        }
        b_found_a_match = 1;
        z.c = z.l - v_2;
      }
    }
    z.c = z.l - v_1;
  }
  {
    lab4: {
      v_7 = z.l - z.c;
      z.ket = z.c;
      if (z.c - 8 <= z.lb || z.p.$u8(z.c - 1) !== 141 && z.p.$u8(z.c - 1) !== 177) {
        break lab4;
      }
      if (find_among_b(z, firstOf(a_26), 6, null) === 0) {
        break lab4;
      }
      z.bra = z.c;
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      b_found_a_match = 1;
    }
    z.c = z.l - v_7;
  }
  z.c = z.lb;
  {
    const ret: number = r_fix_endings(z);
    if (ret < 0) {
      return ret;
    }
  }
  return b_found_a_match;
}

export function tamil_UTF_8_stem(z: SN_env): number {
  (z as any as SN_local).b_found_vetrumai_urupu = 0;
  {
    const v_1: number = z.c;
    {
      const ret: number = r_fix_ending(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_1;
  }
  {
    const ret: number = r_has_min_length(z);
    if (ret <= 0) {
      return ret;
    }
  }
  {
    const v_2: number = z.c;
    {
      const ret: number = r_remove_question_prefixes(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_2;
  }
  {
    const v_3: number = z.c;
    {
      const ret: number = r_remove_pronoun_prefixes(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_3;
  }
  {
    const v_4: number = z.c;
    {
      const ret: number = r_remove_question_suffixes(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_4;
  }
  {
    const v_5: number = z.c;
    {
      const ret: number = r_remove_um(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_5;
  }
  {
    const v_6: number = z.c;
    {
      const ret: number = r_remove_common_word_endings(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_6;
  }
  {
    const v_7: number = z.c;
    {
      const ret: number = r_remove_vetrumai_urupukal(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_7;
  }
  {
    const v_8: number = z.c;
    {
      const ret: number = r_remove_plural_suffix(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_8;
  }
  {
    const v_9: number = z.c;
    {
      const ret: number = r_remove_command_suffixes(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_9;
  }
  {
    const v_10: number = z.c;
    {
      const ret: number = r_remove_tense_suffixes(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_10;
  }
  return 1;
}

export function tamil_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).b_found_vetrumai_urupu = 0;
  }
  return z;
}

export function tamil_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
