// Generated from armenian.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { find_among_b, in_grouping_U, out_grouping_U, slice_del } from './utilities.ts';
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

export const s_0_0: Ptr = byteArray([0xd5, 0xa2, 0xd5, 0xa1, 0xd6, 0x80], 6);
export const s_0_1: Ptr = byteArray([0xd6, 0x80, 0xd5, 0xb8, 0xd6, 0x80, 0xd5, 0xa4], 8);
export const s_0_2: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x80, 0xd5, 0xb8, 0xd6, 0x80, 0xd5, 0xa4], 10);
export const s_0_3: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xac, 0xd5, 0xab], 6);
export const s_0_4: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xaf, 0xd5, 0xab], 6);
export const s_0_5: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x80, 0xd5, 0xa1, 0xd5, 0xaf], 8);
export const s_0_6: Ptr = byteArray([0xd5, 0xa5, 0xd5, 0xb2], 4);
export const s_0_7: Ptr = byteArray([0xd5, 0xbe, 0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xb6], 8);
export const s_0_8: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x80, 0xd5, 0xa1, 0xd5, 0xb6], 8);
export const s_0_9: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xaf, 0xd5, 0xa1, 0xd5, 0xb6], 8);
export const s_0_10: Ptr = byteArray([0xd5, 0xa5, 0xd5, 0xb6], 4);
export const s_0_11: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x80, 0xd5, 0xa5, 0xd5, 0xb6], 8);
export const s_0_12: Ptr = byteArray([0xd5, 0xa5, 0xd5, 0xaf, 0xd5, 0xa5, 0xd5, 0xb6], 8);
export const s_0_13: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x80, 0xd5, 0xa7, 0xd5, 0xb6], 8);
export const s_0_14: Ptr = byteArray([0xd5, 0xab, 0xd5, 0xb6], 4);
export const s_0_15: Ptr = byteArray([0xd5, 0xa3, 0xd5, 0xab, 0xd5, 0xb6], 6);
export const s_0_16: Ptr = byteArray([0xd5, 0xb8, 0xd5, 0xbe, 0xd5, 0xab, 0xd5, 0xb6], 8);
export const s_0_17: Ptr = byteArray([0xd5, 0xac, 0xd5, 0xa1, 0xd5, 0xb5, 0xd5, 0xb6], 8);
export const s_0_18: Ptr = byteArray([0xd5, 0xba, 0xd5, 0xa5, 0xd5, 0xbd], 6);
export const s_0_19: Ptr = byteArray([0xd5, 0xab, 0xd5, 0xbe], 4);
export const s_0_20: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xbf], 4);
export const s_0_21: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xbe, 0xd5, 0xa5, 0xd5, 0xbf], 8);
export const s_0_22: Ptr = byteArray([0xd5, 0xaf, 0xd5, 0xb8, 0xd5, 0xbf], 6);
export const a_0: among[] = structArray(among, 23, [{ s_size: 6, s: s_0_0, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_0_1, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_0_2, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_0_3, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_0_4, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_0_5, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_6, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_0_7, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_0_8, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_0_9, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_10, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_0_11, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_0_12, substring_i: -2, result: 1, function: 0 }, { s_size: 8, s: s_0_13, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_14, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_0_15, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_0_16, substring_i: -2, result: 1, function: 0 }, { s_size: 8, s: s_0_17, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_0_18, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_19, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_20, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_0_21, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_0_22, substring_i: 0, result: 1, function: 0 }]);
export const s_1_0: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x80], 4);
export const s_1_1: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x81, 0xd5, 0xa1, 0xd6, 0x80], 8);
export const s_1_2: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x81, 0xd5, 0xa1, 0xd6, 0x80], 8);
export const s_1_3: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x81, 0xd6, 0x80, 0xd5, 0xab, 0xd6, 0x80], 10);
export const s_1_4: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x81, 0xd5, 0xab, 0xd6, 0x80], 8);
export const s_1_5: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x81, 0xd5, 0xab, 0xd6, 0x80], 8);
export const s_1_6: Ptr = byteArray([0xd5, 0xbe, 0xd5, 0xa5, 0xd6, 0x81, 0xd5, 0xab, 0xd6, 0x80], 10);
export const s_1_7: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xac, 0xd5, 0xb8, 0xd6, 0x82, 0xd6, 0x81], 10);
export const s_1_8: Ptr = byteArray([0xd5, 0xa5, 0xd5, 0xac, 0xd5, 0xb8, 0xd6, 0x82, 0xd6, 0x81], 10);
export const s_1_9: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x81], 4);
export const s_1_10: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x81], 4);
export const s_1_11: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x81, 0xd6, 0x80, 0xd5, 0xa5, 0xd6, 0x81], 10);
export const s_1_12: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xac, 0xd5, 0xb8, 0xd6, 0x82], 8);
export const s_1_13: Ptr = byteArray([0xd5, 0xa5, 0xd5, 0xac, 0xd5, 0xb8, 0xd6, 0x82], 8);
export const s_1_14: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x84], 4);
export const s_1_15: Ptr = byteArray([0xd6, 0x81, 0xd5, 0xa1, 0xd6, 0x84], 6);
export const s_1_16: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x81, 0xd5, 0xa1, 0xd6, 0x84], 8);
export const s_1_17: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x81, 0xd6, 0x80, 0xd5, 0xab, 0xd6, 0x84], 10);
export const s_1_18: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x81, 0xd5, 0xab, 0xd6, 0x84], 8);
export const s_1_19: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x81, 0xd5, 0xab, 0xd6, 0x84], 8);
export const s_1_20: Ptr = byteArray([0xd5, 0xbe, 0xd5, 0xa5, 0xd6, 0x81, 0xd5, 0xab, 0xd6, 0x84], 10);
export const s_1_21: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xb6, 0xd6, 0x84], 6);
export const s_1_22: Ptr = byteArray([0xd6, 0x81, 0xd5, 0xa1, 0xd5, 0xb6, 0xd6, 0x84], 8);
export const s_1_23: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x81, 0xd5, 0xa1, 0xd5, 0xb6, 0xd6, 0x84], 10);
export const s_1_24: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x81, 0xd6, 0x80, 0xd5, 0xab, 0xd5, 0xb6, 0xd6, 0x84], 12);
export const s_1_25: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x81, 0xd5, 0xab, 0xd5, 0xb6, 0xd6, 0x84], 10);
export const s_1_26: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x81, 0xd5, 0xab, 0xd5, 0xb6, 0xd6, 0x84], 10);
export const s_1_27: Ptr = byteArray([0xd5, 0xbe, 0xd5, 0xa5, 0xd6, 0x81, 0xd5, 0xab, 0xd5, 0xb6, 0xd6, 0x84], 12);
export const s_1_28: Ptr = byteArray([0xd5, 0xa1], 2);
export const s_1_29: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x81, 0xd5, 0xa1], 6);
export const s_1_30: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x81, 0xd5, 0xa1], 6);
export const s_1_31: Ptr = byteArray([0xd5, 0xbe, 0xd5, 0xa5], 4);
export const s_1_32: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x81, 0xd6, 0x80, 0xd5, 0xab], 8);
export const s_1_33: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x81, 0xd5, 0xab], 6);
export const s_1_34: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x81, 0xd5, 0xab], 6);
export const s_1_35: Ptr = byteArray([0xd5, 0xbe, 0xd5, 0xa5, 0xd6, 0x81, 0xd5, 0xab], 8);
export const s_1_36: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xac], 4);
export const s_1_37: Ptr = byteArray([0xd5, 0xa8, 0xd5, 0xa1, 0xd5, 0xac], 6);
export const s_1_38: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x81, 0xd5, 0xb6, 0xd5, 0xa1, 0xd5, 0xac], 10);
export const s_1_39: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xb6, 0xd5, 0xa1, 0xd5, 0xac], 8);
export const s_1_40: Ptr = byteArray([0xd5, 0xa5, 0xd5, 0xb6, 0xd5, 0xa1, 0xd5, 0xac], 8);
export const s_1_41: Ptr = byteArray([0xd5, 0xa5, 0xd5, 0xac], 4);
export const s_1_42: Ptr = byteArray([0xd5, 0xa8, 0xd5, 0xa5, 0xd5, 0xac], 6);
export const s_1_43: Ptr = byteArray([0xd5, 0xb6, 0xd5, 0xa5, 0xd5, 0xac], 6);
export const s_1_44: Ptr = byteArray([0xd6, 0x81, 0xd5, 0xb6, 0xd5, 0xa5, 0xd5, 0xac], 8);
export const s_1_45: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x81, 0xd5, 0xb6, 0xd5, 0xa5, 0xd5, 0xac], 10);
export const s_1_46: Ptr = byteArray([0xd5, 0xb9, 0xd5, 0xa5, 0xd5, 0xac], 6);
export const s_1_47: Ptr = byteArray([0xd5, 0xbe, 0xd5, 0xa5, 0xd5, 0xac], 6);
export const s_1_48: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x81, 0xd5, 0xbe, 0xd5, 0xa5, 0xd5, 0xac], 10);
export const s_1_49: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x81, 0xd5, 0xbe, 0xd5, 0xa5, 0xd5, 0xac], 10);
export const s_1_50: Ptr = byteArray([0xd5, 0xbf, 0xd5, 0xa5, 0xd5, 0xac], 6);
export const s_1_51: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xbf, 0xd5, 0xa5, 0xd5, 0xac], 8);
export const s_1_52: Ptr = byteArray([0xd5, 0xb8, 0xd5, 0xbf, 0xd5, 0xa5, 0xd5, 0xac], 8);
export const s_1_53: Ptr = byteArray([0xd5, 0xaf, 0xd5, 0xb8, 0xd5, 0xbf, 0xd5, 0xa5, 0xd5, 0xac], 10);
export const s_1_54: Ptr = byteArray([0xd5, 0xbe, 0xd5, 0xa1, 0xd5, 0xae], 6);
export const s_1_55: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xb4], 6);
export const s_1_56: Ptr = byteArray([0xd5, 0xbe, 0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xb4], 8);
export const s_1_57: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xb6], 4);
export const s_1_58: Ptr = byteArray([0xd6, 0x81, 0xd5, 0xa1, 0xd5, 0xb6], 6);
export const s_1_59: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x81, 0xd5, 0xa1, 0xd5, 0xb6], 8);
export const s_1_60: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x81, 0xd6, 0x80, 0xd5, 0xab, 0xd5, 0xb6], 10);
export const s_1_61: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x81, 0xd5, 0xab, 0xd5, 0xb6], 8);
export const s_1_62: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x81, 0xd5, 0xab, 0xd5, 0xb6], 8);
export const s_1_63: Ptr = byteArray([0xd5, 0xbe, 0xd5, 0xa5, 0xd6, 0x81, 0xd5, 0xab, 0xd5, 0xb6], 10);
export const s_1_64: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xac, 0xd5, 0xab, 0xd5, 0xbd], 8);
export const s_1_65: Ptr = byteArray([0xd5, 0xa5, 0xd5, 0xac, 0xd5, 0xab, 0xd5, 0xbd], 8);
export const s_1_66: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xbe], 4);
export const s_1_67: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x81, 0xd5, 0xa1, 0xd5, 0xbe], 8);
export const s_1_68: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x81, 0xd5, 0xa1, 0xd5, 0xbe], 8);
export const s_1_69: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xac, 0xd5, 0xb8, 0xd5, 0xbe], 8);
export const s_1_70: Ptr = byteArray([0xd5, 0xa5, 0xd5, 0xac, 0xd5, 0xb8, 0xd5, 0xbe], 8);
export const a_1: among[] = structArray(among, 71, [{ s_size: 4, s: s_1_0, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_1, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_1_2, substring_i: -2, result: 1, function: 0 }, { s_size: 10, s: s_1_3, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_4, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_5, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_1_6, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_1_7, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_1_8, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_9, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_10, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_1_11, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_1_12, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_13, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_14, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_15, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_1_16, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_1_17, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_18, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_19, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_1_20, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_1_21, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_22, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_1_23, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_1_24, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_1_25, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_1_26, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_1_27, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_1_28, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_29, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_1_30, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_1_31, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_32, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_33, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_34, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_35, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_36, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_37, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_1_38, substring_i: -2, result: 1, function: 0 }, { s_size: 8, s: s_1_39, substring_i: -3, result: 1, function: 0 }, { s_size: 8, s: s_1_40, substring_i: -4, result: 1, function: 0 }, { s_size: 4, s: s_1_41, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_42, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_1_43, substring_i: -2, result: 1, function: 0 }, { s_size: 8, s: s_1_44, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_1_45, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_1_46, substring_i: -5, result: 1, function: 0 }, { s_size: 6, s: s_1_47, substring_i: -6, result: 1, function: 0 }, { s_size: 10, s: s_1_48, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_1_49, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_1_50, substring_i: -9, result: 1, function: 0 }, { s_size: 8, s: s_1_51, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_1_52, substring_i: -2, result: 1, function: 0 }, { s_size: 10, s: s_1_53, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_1_54, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_55, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_56, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_57, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_58, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_1_59, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_1_60, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_61, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_62, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_1_63, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_1_64, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_65, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_66, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_67, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_1_68, substring_i: -2, result: 1, function: 0 }, { s_size: 8, s: s_1_69, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_70, substring_i: 0, result: 1, function: 0 }]);
export const s_2_0: Ptr = byteArray([0xd5, 0xa3, 0xd5, 0xa1, 0xd6, 0x80], 6);
export const s_2_1: Ptr = byteArray([0xd5, 0xbe, 0xd5, 0xb8, 0xd6, 0x80], 6);
export const s_2_2: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xbe, 0xd5, 0xb8, 0xd6, 0x80], 8);
export const s_2_3: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xb6, 0xd6, 0x85, 0xd6, 0x81], 8);
export const s_2_4: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x81], 4);
export const s_2_5: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x82], 4);
export const s_2_6: Ptr = byteArray([0xd6, 0x84], 2);
export const s_2_7: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x80, 0xd6, 0x84], 6);
export const s_2_8: Ptr = byteArray([0xd5, 0xb9, 0xd5, 0xa5, 0xd6, 0x84], 6);
export const s_2_9: Ptr = byteArray([0xd5, 0xab, 0xd6, 0x84], 4);
export const s_2_10: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xac, 0xd5, 0xab, 0xd6, 0x84], 8);
export const s_2_11: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xb6, 0xd5, 0xab, 0xd6, 0x84], 8);
export const s_2_12: Ptr = byteArray([0xd5, 0xbe, 0xd5, 0xa1, 0xd5, 0xae, 0xd6, 0x84], 8);
export const s_2_13: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xb5, 0xd6, 0x84], 8);
export const s_2_14: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xb6, 0xd6, 0x84], 8);
export const s_2_15: Ptr = byteArray([0xd5, 0xb4, 0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xb6, 0xd6, 0x84], 10);
export const s_2_16: Ptr = byteArray([0xd5, 0xa5, 0xd5, 0xb6, 0xd6, 0x84], 6);
export const s_2_17: Ptr = byteArray([0xd5, 0xb8, 0xd5, 0xb6, 0xd6, 0x84], 6);
export const s_2_18: Ptr = byteArray([0xd5, 0xab, 0xd5, 0xb9, 0xd6, 0x84], 6);
export const s_2_19: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x80, 0xd5, 0xa4], 6);
export const s_2_20: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xb5, 0xd5, 0xa9], 8);
export const s_2_21: Ptr = byteArray([0xd6, 0x81, 0xd5, 0xab], 4);
export const s_2_22: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xb0, 0xd5, 0xab], 8);
export const s_2_23: Ptr = byteArray([0xd5, 0xab, 0xd5, 0xac], 4);
export const s_2_24: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xaf], 6);
export const s_2_25: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xaf], 4);
export const s_2_26: Ptr = byteArray([0xd5, 0xb5, 0xd5, 0xa1, 0xd5, 0xaf], 6);
export const s_2_27: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xb6, 0xd5, 0xa1, 0xd5, 0xaf], 8);
export const s_2_28: Ptr = byteArray([0xd5, 0xab, 0xd5, 0xaf], 4);
export const s_2_29: Ptr = byteArray([0xd5, 0xb5, 0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xb6], 8);
export const s_2_30: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xa9, 0xd5, 0xb5, 0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xb6], 14);
export const s_2_31: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xb6], 4);
export const s_2_32: Ptr = byteArray([0xd5, 0xa1, 0xd6, 0x80, 0xd5, 0xa1, 0xd5, 0xb6], 8);
export const s_2_33: Ptr = byteArray([0xd5, 0xba, 0xd5, 0xa1, 0xd5, 0xb6], 6);
export const s_2_34: Ptr = byteArray([0xd5, 0xbd, 0xd5, 0xbf, 0xd5, 0xa1, 0xd5, 0xb6], 8);
export const s_2_35: Ptr = byteArray([0xd5, 0xa5, 0xd5, 0xb2, 0xd5, 0xa7, 0xd5, 0xb6], 8);
export const s_2_36: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xae, 0xd5, 0xb8], 6);
export const s_2_37: Ptr = byteArray([0xd5, 0xab, 0xd5, 0xb9], 4);
export const s_2_38: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xbd], 6);
export const s_2_39: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xbd, 0xd5, 0xbf], 8);
export const a_2: among[] = structArray(among, 40, [{ s_size: 6, s: s_2_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_1, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_2_2, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_2_3, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_4, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_5, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_6, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_7, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_2_8, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_2_9, substring_i: -3, result: 1, function: 0 }, { s_size: 8, s: s_2_10, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_2_11, substring_i: -2, result: 1, function: 0 }, { s_size: 8, s: s_2_12, substring_i: -6, result: 1, function: 0 }, { s_size: 8, s: s_2_13, substring_i: -7, result: 1, function: 0 }, { s_size: 8, s: s_2_14, substring_i: -8, result: 1, function: 0 }, { s_size: 10, s: s_2_15, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_2_16, substring_i: -10, result: 1, function: 0 }, { s_size: 6, s: s_2_17, substring_i: -11, result: 1, function: 0 }, { s_size: 6, s: s_2_18, substring_i: -12, result: 1, function: 0 }, { s_size: 6, s: s_2_19, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_2_20, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_21, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_2_22, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_23, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_24, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_25, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_26, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_2_27, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_2_28, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_2_29, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_2_30, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_2_31, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_2_32, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_2_33, substring_i: -2, result: 1, function: 0 }, { s_size: 8, s: s_2_34, substring_i: -3, result: 1, function: 0 }, { s_size: 8, s: s_2_35, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_36, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_37, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_38, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_2_39, substring_i: 0, result: 1, function: 0 }]);
export const s_3_0: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x80], 4);
export const s_3_1: Ptr = byteArray([0xd5, 0xb6, 0xd5, 0xa5, 0xd6, 0x80], 6);
export const s_3_2: Ptr = byteArray([0xd6, 0x81], 2);
export const s_3_3: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x82, 0xd6, 0x81], 6);
export const s_3_4: Ptr = byteArray([0xd5, 0xab, 0xd6, 0x81], 4);
export const s_3_5: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x80, 0xd5, 0xab, 0xd6, 0x81], 8);
export const s_3_6: Ptr = byteArray([0xd5, 0xb6, 0xd5, 0xa5, 0xd6, 0x80, 0xd5, 0xab, 0xd6, 0x81], 10);
export const s_3_7: Ptr = byteArray([0xd6, 0x81, 0xd5, 0xab, 0xd6, 0x81], 6);
export const s_3_8: Ptr = byteArray([0xd5, 0xbe, 0xd5, 0xa1, 0xd5, 0xb6, 0xd5, 0xab, 0xd6, 0x81], 10);
export const s_3_9: Ptr = byteArray([0xd5, 0xb8, 0xd5, 0xbb, 0xd5, 0xab, 0xd6, 0x81], 8);
export const s_3_10: Ptr = byteArray([0xd5, 0xbe, 0xd5, 0xab, 0xd6, 0x81], 6);
export const s_3_11: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x81], 4);
export const s_3_12: Ptr = byteArray([0xd5, 0xbd, 0xd5, 0xa1], 4);
export const s_3_13: Ptr = byteArray([0xd5, 0xbe, 0xd5, 0xa1], 4);
export const s_3_14: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xb4, 0xd5, 0xa2], 6);
export const s_3_15: Ptr = byteArray([0xd5, 0xa4], 2);
export const s_3_16: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x80, 0xd5, 0xa4], 6);
export const s_3_17: Ptr = byteArray([0xd5, 0xb6, 0xd5, 0xa5, 0xd6, 0x80, 0xd5, 0xa4], 8);
export const s_3_18: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xa4], 6);
export const s_3_19: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xb6, 0xd5, 0xa4], 6);
export const s_3_20: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xa9, 0xd5, 0xb5, 0xd5, 0xa1, 0xd5, 0xb6, 0xd5, 0xa4], 14);
export const s_3_21: Ptr = byteArray([0xd5, 0xbe, 0xd5, 0xa1, 0xd5, 0xb6, 0xd5, 0xa4], 8);
export const s_3_22: Ptr = byteArray([0xd5, 0xb8, 0xd5, 0xbb, 0xd5, 0xa4], 6);
export const s_3_23: Ptr = byteArray([0xd5, 0xa8], 2);
export const s_3_24: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x80, 0xd5, 0xa8], 6);
export const s_3_25: Ptr = byteArray([0xd5, 0xb6, 0xd5, 0xa5, 0xd6, 0x80, 0xd5, 0xa8], 8);
export const s_3_26: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xb6, 0xd5, 0xa8], 6);
export const s_3_27: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xa9, 0xd5, 0xb5, 0xd5, 0xa1, 0xd5, 0xb6, 0xd5, 0xa8], 14);
export const s_3_28: Ptr = byteArray([0xd5, 0xbe, 0xd5, 0xa1, 0xd5, 0xb6, 0xd5, 0xa8], 8);
export const s_3_29: Ptr = byteArray([0xd5, 0xb8, 0xd5, 0xbb, 0xd5, 0xa8], 6);
export const s_3_30: Ptr = byteArray([0xd5, 0xab], 2);
export const s_3_31: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x80, 0xd5, 0xab], 6);
export const s_3_32: Ptr = byteArray([0xd5, 0xb6, 0xd5, 0xa5, 0xd6, 0x80, 0xd5, 0xab], 8);
export const s_3_33: Ptr = byteArray([0xd5, 0xbe, 0xd5, 0xab], 4);
export const s_3_34: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x80, 0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xb4], 10);
export const s_3_35: Ptr = byteArray([0xd5, 0xb6, 0xd5, 0xa5, 0xd6, 0x80, 0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xb4], 12);
export const s_3_36: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xb6, 0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xb4], 10);
export const s_3_37: Ptr = byteArray([0xd5, 0xb6], 2);
export const s_3_38: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x80, 0xd5, 0xb6], 6);
export const s_3_39: Ptr = byteArray([0xd5, 0xb6, 0xd5, 0xa5, 0xd6, 0x80, 0xd5, 0xb6], 8);
export const s_3_40: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xb6], 6);
export const s_3_41: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xb6], 4);
export const s_3_42: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xa9, 0xd5, 0xb5, 0xd5, 0xa1, 0xd5, 0xb6], 12);
export const s_3_43: Ptr = byteArray([0xd5, 0xbe, 0xd5, 0xa1, 0xd5, 0xb6], 6);
export const s_3_44: Ptr = byteArray([0xd5, 0xab, 0xd5, 0xb6], 4);
export const s_3_45: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x80, 0xd5, 0xab, 0xd5, 0xb6], 8);
export const s_3_46: Ptr = byteArray([0xd5, 0xb6, 0xd5, 0xa5, 0xd6, 0x80, 0xd5, 0xab, 0xd5, 0xb6], 10);
export const s_3_47: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xa9, 0xd5, 0xb5, 0xd5, 0xa1, 0xd5, 0xb6, 0xd5, 0xb6], 14);
export const s_3_48: Ptr = byteArray([0xd5, 0xb8, 0xd5, 0xbb], 4);
export const s_3_49: Ptr = byteArray([0xd5, 0xb8, 0xd6, 0x82, 0xd5, 0xa9, 0xd5, 0xb5, 0xd5, 0xa1, 0xd5, 0xb6, 0xd5, 0xbd], 14);
export const s_3_50: Ptr = byteArray([0xd5, 0xbe, 0xd5, 0xa1, 0xd5, 0xb6, 0xd5, 0xbd], 8);
export const s_3_51: Ptr = byteArray([0xd5, 0xb8, 0xd5, 0xbb, 0xd5, 0xbd], 6);
export const s_3_52: Ptr = byteArray([0xd5, 0xb8, 0xd5, 0xbe], 4);
export const s_3_53: Ptr = byteArray([0xd5, 0xa5, 0xd6, 0x80, 0xd5, 0xb8, 0xd5, 0xbe], 8);
export const s_3_54: Ptr = byteArray([0xd5, 0xb6, 0xd5, 0xa5, 0xd6, 0x80, 0xd5, 0xb8, 0xd5, 0xbe], 10);
export const s_3_55: Ptr = byteArray([0xd5, 0xa1, 0xd5, 0xb6, 0xd5, 0xb8, 0xd5, 0xbe], 8);
export const s_3_56: Ptr = byteArray([0xd5, 0xbe, 0xd5, 0xb8, 0xd5, 0xbe], 6);
export const a_3: among[] = structArray(among, 57, [{ s_size: 4, s: s_3_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_1, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_3_2, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_3, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_3_4, substring_i: -2, result: 1, function: 0 }, { s_size: 8, s: s_3_5, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_3_6, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_3_7, substring_i: -3, result: 1, function: 0 }, { s_size: 10, s: s_3_8, substring_i: -4, result: 1, function: 0 }, { s_size: 8, s: s_3_9, substring_i: -5, result: 1, function: 0 }, { s_size: 6, s: s_3_10, substring_i: -6, result: 1, function: 0 }, { s_size: 4, s: s_3_11, substring_i: -9, result: 1, function: 0 }, { s_size: 4, s: s_3_12, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_13, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_14, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_15, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_16, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_3_17, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_3_18, substring_i: -3, result: 1, function: 0 }, { s_size: 6, s: s_3_19, substring_i: -4, result: 1, function: 0 }, { s_size: 14, s: s_3_20, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_3_21, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_3_22, substring_i: -7, result: 1, function: 0 }, { s_size: 2, s: s_3_23, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_24, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_3_25, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_3_26, substring_i: -3, result: 1, function: 0 }, { s_size: 14, s: s_3_27, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_3_28, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_3_29, substring_i: -6, result: 1, function: 0 }, { s_size: 2, s: s_3_30, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_31, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_3_32, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_3_33, substring_i: -3, result: 1, function: 0 }, { s_size: 10, s: s_3_34, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_3_35, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_3_36, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_37, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_38, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_3_39, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_3_40, substring_i: -3, result: 1, function: 0 }, { s_size: 4, s: s_3_41, substring_i: -4, result: 1, function: 0 }, { s_size: 12, s: s_3_42, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_3_43, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_3_44, substring_i: -7, result: 1, function: 0 }, { s_size: 8, s: s_3_45, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_3_46, substring_i: -1, result: 1, function: 0 }, { s_size: 14, s: s_3_47, substring_i: -10, result: 1, function: 0 }, { s_size: 4, s: s_3_48, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_3_49, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_3_50, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_51, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_52, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_3_53, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_3_54, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_3_55, substring_i: -3, result: 1, function: 0 }, { s_size: 6, s: s_3_56, substring_i: -4, result: 1, function: 0 }]);
export const g_v: Ptr = byteArray([209, 4, 128, 0, 18], 5);

export function r_mark_regions(z: SN_env): number {
  let v_1: number = 0;
  (z as any as SN_local).i_pV = z.l;
  (z as any as SN_local).i_p2 = z.l;
  {
    lab0: {
      v_1 = z.c;
      {
        const ret: number = out_grouping_U(z, g_v, 1377, 1413, 1);
        if (ret < 0) {
          break lab0;
        }
        z.c += ret;
      }
      (z as any as SN_local).i_pV = z.c;
      {
        const ret: number = in_grouping_U(z, g_v, 1377, 1413, 1);
        if (ret < 0) {
          break lab0;
        }
        z.c += ret;
      }
      {
        const ret: number = out_grouping_U(z, g_v, 1377, 1413, 1);
        if (ret < 0) {
          break lab0;
        }
        z.c += ret;
      }
      {
        const ret: number = in_grouping_U(z, g_v, 1377, 1413, 1);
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

export function r_adjective(z: SN_env): number {
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_0), 23, null) === 0) {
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
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_1), 71, null) === 0) {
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

export function r_noun(z: SN_env): number {
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_2), 40, null) === 0) {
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

export function r_ending(z: SN_env): number {
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_3), 57, null) === 0) {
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

export function armenian_UTF_8_stem(z: SN_env): number {
  {
    const ret: number = r_mark_regions(z);
    if (ret < 0) {
      return ret;
    }
  }
  z.lb = z.c;
  z.c = z.l;
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_pV) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_pV;
    {
      const v_2: number = z.l - z.c;
      {
        const ret: number = r_ending(z);
        if (ret < 0) {
          return ret;
        }
      }
      z.c = z.l - v_2;
    }
    {
      const v_3: number = z.l - z.c;
      {
        const ret: number = r_verb(z);
        if (ret < 0) {
          return ret;
        }
      }
      z.c = z.l - v_3;
    }
    {
      const v_4: number = z.l - z.c;
      {
        const ret: number = r_adjective(z);
        if (ret < 0) {
          return ret;
        }
      }
      z.c = z.l - v_4;
    }
    {
      const v_5: number = z.l - z.c;
      {
        const ret: number = r_noun(z);
        if (ret < 0) {
          return ret;
        }
      }
      z.c = z.l - v_5;
    }
    z.lb = v_1;
  }
  z.c = z.lb;
  return 1;
}

export function armenian_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).i_p2 = 0;
    (z as any as SN_local).i_pV = 0;
  }
  return z;
}

export function armenian_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
