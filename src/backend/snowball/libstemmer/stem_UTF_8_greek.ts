// Generated from greek.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { eq_s_b, find_among_b, in_grouping_b_U, insert_s, len_utf8, skip_b_utf8, slice_del, slice_from_s } from './utilities.ts';
import { SN_env } from '../../../include/snowball/libstemmer/api.ts';
import { among } from '../../../include/snowball/libstemmer/snowball_runtime.ts';
import { Layout, Ptr, bare, byteArray, elemAt, firstOf, sizeof, structArray } from '../../../runtime/c.ts';

export class SN_local extends bare(SN_env) {
  b_test1: number = 0;
  constructor() { super(); this.p$v = null; this.p$p = null; this.c = 0; this.l = 0; this.lb = 0; this.bra = 0; this.ket = 0; this.af = 0; }
  $copy(s: any): void { super.$copy(s); this.b_test1 = s.b_test1; }
  $clear(): void { super.$clear(); this.b_test1 = 0; }
  static at(p: SN_local, i: number): SN_local { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["b_test1", 32, "u8", 0]];
}

export const s_0: Ptr = byteArray([0xce, 0xb1], 2);
export const s_1: Ptr = byteArray([0xce, 0xb2], 2);
export const s_2: Ptr = byteArray([0xce, 0xb3], 2);
export const s_3: Ptr = byteArray([0xce, 0xb4], 2);
export const s_4: Ptr = byteArray([0xce, 0xb5], 2);
export const s_5: Ptr = byteArray([0xce, 0xb6], 2);
export const s_6: Ptr = byteArray([0xce, 0xb7], 2);
export const s_7: Ptr = byteArray([0xce, 0xb8], 2);
export const s_8: Ptr = byteArray([0xce, 0xb9], 2);
export const s_9: Ptr = byteArray([0xce, 0xba], 2);
export const s_10: Ptr = byteArray([0xce, 0xbb], 2);
export const s_11: Ptr = byteArray([0xce, 0xbc], 2);
export const s_12: Ptr = byteArray([0xce, 0xbd], 2);
export const s_13: Ptr = byteArray([0xce, 0xbe], 2);
export const s_14: Ptr = byteArray([0xce, 0xbf], 2);
export const s_15: Ptr = byteArray([0xcf, 0x80], 2);
export const s_16: Ptr = byteArray([0xcf, 0x81], 2);
export const s_17: Ptr = byteArray([0xcf, 0x83], 2);
export const s_18: Ptr = byteArray([0xcf, 0x84], 2);
export const s_19: Ptr = byteArray([0xcf, 0x85], 2);
export const s_20: Ptr = byteArray([0xcf, 0x86], 2);
export const s_21: Ptr = byteArray([0xcf, 0x87], 2);
export const s_22: Ptr = byteArray([0xcf, 0x88], 2);
export const s_23: Ptr = byteArray([0xcf, 0x89], 2);
export const s_24: Ptr = byteArray([0xcf, 0x86, 0xce, 0xb1], 4);
export const s_25: Ptr = byteArray([0xcf, 0x83, 0xce, 0xba, 0xce, 0xb1], 6);
export const s_26: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbb, 0xce, 0xbf], 6);
export const s_27: Ptr = byteArray([0xcf, 0x83, 0xce, 0xbf], 4);
export const s_28: Ptr = byteArray([0xcf, 0x84, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xbf], 8);
export const s_29: Ptr = byteArray([0xce, 0xba, 0xcf, 0x81, 0xce, 0xb5], 6);
export const s_30: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb5, 0xcf, 0x81], 6);
export const s_31: Ptr = byteArray([0xcf, 0x84, 0xce, 0xb5, 0xcf, 0x81], 6);
export const s_32: Ptr = byteArray([0xcf, 0x86, 0xcf, 0x89], 4);
export const s_33: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xce, 0xb8, 0xce, 0xb5, 0xcf, 0x83, 0xcf, 0x84], 12);
export const s_34: Ptr = byteArray([0xce, 0xb3, 0xce, 0xb5, 0xce, 0xb3, 0xce, 0xbf, 0xce, 0xbd], 10);
export const s_35: Ptr = byteArray([0xce, 0xb9], 2);
export const s_36: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb6], 4);
export const s_37: Ptr = byteArray([0xcf, 0x89, 0xce, 0xbd], 4);
export const s_38: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xb1], 6);
export const s_39: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83], 4);
export const s_40: Ptr = byteArray([0xce, 0xb9], 2);
export const s_41: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83], 4);
export const s_42: Ptr = byteArray([0xce, 0xb9], 2);
export const s_43: Ptr = byteArray([0xce, 0xb9], 2);
export const s_44: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xcf, 0x84], 6);
export const s_45: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xbc], 6);
export const s_46: Ptr = byteArray([0xce, 0xb9], 2);
export const s_47: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb3, 0xce, 0xbd, 0xcf, 0x89, 0xcf, 0x83, 0xcf, 0x84], 12);
export const s_48: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x84, 0xce, 0xbf, 0xce, 0xbc], 8);
export const s_49: Ptr = byteArray([0xce, 0xb3, 0xce, 0xbd, 0xcf, 0x89, 0xcf, 0x83, 0xcf, 0x84], 10);
export const s_50: Ptr = byteArray([0xce, 0xb5, 0xce, 0xb8, 0xce, 0xbd], 6);
export const s_51: Ptr = byteArray([0xce, 0xb5, 0xce, 0xba, 0xce, 0xbb, 0xce, 0xb5, 0xce, 0xba, 0xcf, 0x84], 12);
export const s_52: Ptr = byteArray([0xcf, 0x83, 0xce, 0xba, 0xce, 0xb5, 0xcf, 0x80, 0xcf, 0x84], 10);
export const s_53: Ptr = byteArray([0xcf, 0x84, 0xce, 0xbf, 0xcf, 0x80], 6);
export const s_54: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbb, 0xce, 0xb5, 0xce, 0xbe, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb4, 0xcf, 0x81], 16);
export const s_55: Ptr = byteArray([0xce, 0xb2, 0xcf, 0x85, 0xce, 0xb6, 0xce, 0xb1, 0xce, 0xbd, 0xcf, 0x84], 12);
export const s_56: Ptr = byteArray([0xce, 0xb8, 0xce, 0xb5, 0xce, 0xb1, 0xcf, 0x84, 0xcf, 0x81], 10);
export const s_57: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x81, 0xce, 0xb1, 0xce, 0xba], 8);
export const s_58: Ptr = byteArray([0xce, 0xb1, 0xce, 0xba], 4);
export const s_59: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x84, 0xcf, 0x83], 6);
export const s_60: Ptr = byteArray([0xce, 0xba, 0xce, 0xbf, 0xcf, 0x81], 6);
export const s_61: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x84, 0xcf, 0x83], 6);
export const s_62: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb4], 4);
export const s_63: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb4], 4);
export const s_64: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xba], 6);
export const s_65: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb4], 4);
export const s_66: Ptr = byteArray([0xce, 0xb5, 0xce, 0xb4], 4);
export const s_67: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xce, 0xb4], 6);
export const s_68: Ptr = byteArray([0xce, 0xb5], 2);
export const s_69: Ptr = byteArray([0xce, 0xb9], 2);
export const s_70: Ptr = byteArray([0xce, 0xb9, 0xce, 0xba], 4);
export const s_71: Ptr = byteArray([0xce, 0xb9, 0xce, 0xba], 4);
export const s_72: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb3, 0xce, 0xb1, 0xce, 0xbc, 0xce, 0xb5], 10);
export const s_73: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb3, 0xce, 0xb1, 0xce, 0xbc], 8);
export const s_74: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbc, 0xce, 0xb5], 6);
export const s_75: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbc], 4);
export const s_76: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb3, 0xce, 0xb1, 0xce, 0xbd], 8);
export const s_77: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb5], 6);
export const s_78: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbd], 4);
export const s_79: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbd], 4);
export const s_80: Ptr = byteArray([0xce, 0xb7, 0xcf, 0x83, 0xce, 0xb5, 0xcf, 0x84, 0xce, 0xb5], 10);
export const s_81: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x84, 0xce, 0xb5], 6);
export const s_82: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x84], 4);
export const s_83: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x84], 4);
export const s_84: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x84], 4);
export const s_85: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x81, 0xcf, 0x87], 6);
export const s_86: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbd, 0xcf, 0x84], 6);
export const s_87: Ptr = byteArray([0xce, 0xba, 0xcf, 0x81, 0xce, 0xb5], 6);
export const s_88: Ptr = byteArray([0xcf, 0x89, 0xce, 0xbd, 0xcf, 0x84], 6);
export const s_89: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbd], 4);
export const s_90: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbc, 0xce, 0xb1, 0xcf, 0x83, 0xcf, 0x84], 10);
export const s_91: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb5, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb5], 10);
export const s_92: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb5, 0xcf, 0x83, 0xcf, 0x84], 8);
export const s_93: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb5], 8);
export const s_94: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb5, 0xcf, 0x83, 0xcf, 0x84], 8);
export const s_95: Ptr = byteArray([0xce, 0xb7, 0xce, 0xba], 4);
export const s_96: Ptr = byteArray([0xce, 0xb7, 0xce, 0xba], 4);
export const s_97: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x83], 6);
export const s_98: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x83], 6);
export const s_99: Ptr = byteArray([0xce, 0xba, 0xce, 0xbf, 0xce, 0xbb, 0xce, 0xbb], 8);
export const s_100: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb3], 4);
export const s_101: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb3], 4);
export const s_102: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb3], 4);
export const s_103: Ptr = byteArray([0xce, 0xb7, 0xcf, 0x83], 4);
export const s_104: Ptr = byteArray([0xce, 0xb7, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb5], 8);
export const s_105: Ptr = byteArray([0xce, 0xb7, 0xcf, 0x83, 0xcf, 0x84], 6);
export const s_106: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd], 6);
export const s_107: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbc], 6);
export const s_108: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb1], 4);
export const s_0_1: Ptr = byteArray([0xcf, 0x82], 2);
export const s_0_2: Ptr = byteArray([0xce, 0x86], 2);
export const s_0_3: Ptr = byteArray([0xce, 0x88], 2);
export const s_0_4: Ptr = byteArray([0xce, 0x89], 2);
export const s_0_5: Ptr = byteArray([0xce, 0x8a], 2);
export const s_0_6: Ptr = byteArray([0xcf, 0x8a], 2);
export const s_0_7: Ptr = byteArray([0xcf, 0x8b], 2);
export const s_0_8: Ptr = byteArray([0xce, 0x8c], 2);
export const s_0_9: Ptr = byteArray([0xcf, 0x8c], 2);
export const s_0_10: Ptr = byteArray([0xcf, 0x8d], 2);
export const s_0_11: Ptr = byteArray([0xce, 0x8e], 2);
export const s_0_12: Ptr = byteArray([0xcf, 0x8e], 2);
export const s_0_13: Ptr = byteArray([0xce, 0x8f], 2);
export const s_0_14: Ptr = byteArray([0xce, 0x90], 2);
export const s_0_15: Ptr = byteArray([0xce, 0x91], 2);
export const s_0_16: Ptr = byteArray([0xce, 0x92], 2);
export const s_0_17: Ptr = byteArray([0xce, 0x93], 2);
export const s_0_18: Ptr = byteArray([0xce, 0x94], 2);
export const s_0_19: Ptr = byteArray([0xce, 0x95], 2);
export const s_0_20: Ptr = byteArray([0xce, 0x96], 2);
export const s_0_21: Ptr = byteArray([0xce, 0x97], 2);
export const s_0_22: Ptr = byteArray([0xce, 0x98], 2);
export const s_0_23: Ptr = byteArray([0xce, 0x99], 2);
export const s_0_24: Ptr = byteArray([0xce, 0x9a], 2);
export const s_0_25: Ptr = byteArray([0xce, 0x9b], 2);
export const s_0_26: Ptr = byteArray([0xce, 0x9c], 2);
export const s_0_27: Ptr = byteArray([0xce, 0x9d], 2);
export const s_0_28: Ptr = byteArray([0xce, 0x9e], 2);
export const s_0_29: Ptr = byteArray([0xce, 0x9f], 2);
export const s_0_30: Ptr = byteArray([0xce, 0xa0], 2);
export const s_0_31: Ptr = byteArray([0xce, 0xa1], 2);
export const s_0_32: Ptr = byteArray([0xce, 0xa3], 2);
export const s_0_33: Ptr = byteArray([0xce, 0xa4], 2);
export const s_0_34: Ptr = byteArray([0xce, 0xa5], 2);
export const s_0_35: Ptr = byteArray([0xce, 0xa6], 2);
export const s_0_36: Ptr = byteArray([0xce, 0xa7], 2);
export const s_0_37: Ptr = byteArray([0xce, 0xa8], 2);
export const s_0_38: Ptr = byteArray([0xce, 0xa9], 2);
export const s_0_39: Ptr = byteArray([0xce, 0xaa], 2);
export const s_0_40: Ptr = byteArray([0xce, 0xab], 2);
export const s_0_41: Ptr = byteArray([0xce, 0xac], 2);
export const s_0_42: Ptr = byteArray([0xce, 0xad], 2);
export const s_0_43: Ptr = byteArray([0xce, 0xae], 2);
export const s_0_44: Ptr = byteArray([0xce, 0xaf], 2);
export const s_0_45: Ptr = byteArray([0xce, 0xb0], 2);
export const a_0: among[] = structArray(among, 46, [{ s_size: 0, s: null, substring_i: 0, result: 25, function: 0 }, { s_size: 2, s: s_0_1, substring_i: -1, result: 18, function: 0 }, { s_size: 2, s: s_0_2, substring_i: -2, result: 1, function: 0 }, { s_size: 2, s: s_0_3, substring_i: -3, result: 5, function: 0 }, { s_size: 2, s: s_0_4, substring_i: -4, result: 7, function: 0 }, { s_size: 2, s: s_0_5, substring_i: -5, result: 9, function: 0 }, { s_size: 2, s: s_0_6, substring_i: -6, result: 7, function: 0 }, { s_size: 2, s: s_0_7, substring_i: -7, result: 20, function: 0 }, { s_size: 2, s: s_0_8, substring_i: -8, result: 15, function: 0 }, { s_size: 2, s: s_0_9, substring_i: -9, result: 15, function: 0 }, { s_size: 2, s: s_0_10, substring_i: -10, result: 20, function: 0 }, { s_size: 2, s: s_0_11, substring_i: -11, result: 20, function: 0 }, { s_size: 2, s: s_0_12, substring_i: -12, result: 24, function: 0 }, { s_size: 2, s: s_0_13, substring_i: -13, result: 24, function: 0 }, { s_size: 2, s: s_0_14, substring_i: -14, result: 7, function: 0 }, { s_size: 2, s: s_0_15, substring_i: -15, result: 1, function: 0 }, { s_size: 2, s: s_0_16, substring_i: -16, result: 2, function: 0 }, { s_size: 2, s: s_0_17, substring_i: -17, result: 3, function: 0 }, { s_size: 2, s: s_0_18, substring_i: -18, result: 4, function: 0 }, { s_size: 2, s: s_0_19, substring_i: -19, result: 5, function: 0 }, { s_size: 2, s: s_0_20, substring_i: -20, result: 6, function: 0 }, { s_size: 2, s: s_0_21, substring_i: -21, result: 7, function: 0 }, { s_size: 2, s: s_0_22, substring_i: -22, result: 8, function: 0 }, { s_size: 2, s: s_0_23, substring_i: -23, result: 9, function: 0 }, { s_size: 2, s: s_0_24, substring_i: -24, result: 10, function: 0 }, { s_size: 2, s: s_0_25, substring_i: -25, result: 11, function: 0 }, { s_size: 2, s: s_0_26, substring_i: -26, result: 12, function: 0 }, { s_size: 2, s: s_0_27, substring_i: -27, result: 13, function: 0 }, { s_size: 2, s: s_0_28, substring_i: -28, result: 14, function: 0 }, { s_size: 2, s: s_0_29, substring_i: -29, result: 15, function: 0 }, { s_size: 2, s: s_0_30, substring_i: -30, result: 16, function: 0 }, { s_size: 2, s: s_0_31, substring_i: -31, result: 17, function: 0 }, { s_size: 2, s: s_0_32, substring_i: -32, result: 18, function: 0 }, { s_size: 2, s: s_0_33, substring_i: -33, result: 19, function: 0 }, { s_size: 2, s: s_0_34, substring_i: -34, result: 20, function: 0 }, { s_size: 2, s: s_0_35, substring_i: -35, result: 21, function: 0 }, { s_size: 2, s: s_0_36, substring_i: -36, result: 22, function: 0 }, { s_size: 2, s: s_0_37, substring_i: -37, result: 23, function: 0 }, { s_size: 2, s: s_0_38, substring_i: -38, result: 24, function: 0 }, { s_size: 2, s: s_0_39, substring_i: -39, result: 9, function: 0 }, { s_size: 2, s: s_0_40, substring_i: -40, result: 20, function: 0 }, { s_size: 2, s: s_0_41, substring_i: -41, result: 1, function: 0 }, { s_size: 2, s: s_0_42, substring_i: -42, result: 5, function: 0 }, { s_size: 2, s: s_0_43, substring_i: -43, result: 7, function: 0 }, { s_size: 2, s: s_0_44, substring_i: -44, result: 9, function: 0 }, { s_size: 2, s: s_0_45, substring_i: -45, result: 20, function: 0 }]);
export const s_1_0: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xce, 0xb8, 0xce, 0xb5, 0xcf, 0x83, 0xcf, 0x84, 0xcf, 0x89, 0xcf, 0x83], 16);
export const s_1_1: Ptr = byteArray([0xcf, 0x86, 0xcf, 0x89, 0xcf, 0x83], 6);
export const s_1_2: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb5, 0xcf, 0x81, 0xce, 0xb1, 0xcf, 0x83], 10);
export const s_1_3: Ptr = byteArray([0xcf, 0x84, 0xce, 0xb5, 0xcf, 0x81, 0xce, 0xb1, 0xcf, 0x83], 10);
export const s_1_4: Ptr = byteArray([0xce, 0xba, 0xcf, 0x81, 0xce, 0xb5, 0xce, 0xb1, 0xcf, 0x83], 10);
export const s_1_5: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xce, 0xb8, 0xce, 0xb5, 0xcf, 0x83, 0xcf, 0x84, 0xcf, 0x89, 0xcf, 0x84, 0xce, 0xbf, 0xcf, 0x83], 20);
export const s_1_6: Ptr = byteArray([0xcf, 0x86, 0xcf, 0x89, 0xcf, 0x84, 0xce, 0xbf, 0xcf, 0x83], 10);
export const s_1_7: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb5, 0xcf, 0x81, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xbf, 0xcf, 0x83], 14);
export const s_1_8: Ptr = byteArray([0xcf, 0x84, 0xce, 0xb5, 0xcf, 0x81, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xbf, 0xcf, 0x83], 14);
export const s_1_9: Ptr = byteArray([0xce, 0xba, 0xcf, 0x81, 0xce, 0xb5, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xbf, 0xcf, 0x83], 14);
export const s_1_10: Ptr = byteArray([0xce, 0xb3, 0xce, 0xb5, 0xce, 0xb3, 0xce, 0xbf, 0xce, 0xbd, 0xce, 0xbf, 0xcf, 0x84, 0xce, 0xbf, 0xcf, 0x83], 18);
export const s_1_11: Ptr = byteArray([0xce, 0xb3, 0xce, 0xb5, 0xce, 0xb3, 0xce, 0xbf, 0xce, 0xbd, 0xce, 0xbf, 0xcf, 0x83], 14);
export const s_1_12: Ptr = byteArray([0xcf, 0x86, 0xce, 0xb1, 0xce, 0xb3, 0xce, 0xb9, 0xce, 0xbf, 0xcf, 0x85], 12);
export const s_1_13: Ptr = byteArray([0xcf, 0x83, 0xce, 0xba, 0xce, 0xb1, 0xce, 0xb3, 0xce, 0xb9, 0xce, 0xbf, 0xcf, 0x85], 14);
export const s_1_14: Ptr = byteArray([0xcf, 0x83, 0xce, 0xbf, 0xce, 0xb3, 0xce, 0xb9, 0xce, 0xbf, 0xcf, 0x85], 12);
export const s_1_15: Ptr = byteArray([0xcf, 0x84, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xbf, 0xce, 0xb3, 0xce, 0xb9, 0xce, 0xbf, 0xcf, 0x85], 16);
export const s_1_16: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbb, 0xce, 0xbf, 0xce, 0xb3, 0xce, 0xb9, 0xce, 0xbf, 0xcf, 0x85], 14);
export const s_1_17: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xce, 0xb8, 0xce, 0xb5, 0xcf, 0x83, 0xcf, 0x84, 0xcf, 0x89, 0xcf, 0x84, 0xce, 0xb1], 18);
export const s_1_18: Ptr = byteArray([0xcf, 0x86, 0xcf, 0x89, 0xcf, 0x84, 0xce, 0xb1], 8);
export const s_1_19: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb5, 0xcf, 0x81, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xb1], 12);
export const s_1_20: Ptr = byteArray([0xcf, 0x84, 0xce, 0xb5, 0xcf, 0x81, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xb1], 12);
export const s_1_21: Ptr = byteArray([0xce, 0xba, 0xcf, 0x81, 0xce, 0xb5, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xb1], 12);
export const s_1_22: Ptr = byteArray([0xce, 0xb3, 0xce, 0xb5, 0xce, 0xb3, 0xce, 0xbf, 0xce, 0xbd, 0xce, 0xbf, 0xcf, 0x84, 0xce, 0xb1], 16);
export const s_1_23: Ptr = byteArray([0xcf, 0x86, 0xce, 0xb1, 0xce, 0xb3, 0xce, 0xb9, 0xce, 0xb1], 10);
export const s_1_24: Ptr = byteArray([0xcf, 0x83, 0xce, 0xba, 0xce, 0xb1, 0xce, 0xb3, 0xce, 0xb9, 0xce, 0xb1], 12);
export const s_1_25: Ptr = byteArray([0xcf, 0x83, 0xce, 0xbf, 0xce, 0xb3, 0xce, 0xb9, 0xce, 0xb1], 10);
export const s_1_26: Ptr = byteArray([0xcf, 0x84, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xbf, 0xce, 0xb3, 0xce, 0xb9, 0xce, 0xb1], 14);
export const s_1_27: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbb, 0xce, 0xbf, 0xce, 0xb3, 0xce, 0xb9, 0xce, 0xb1], 12);
export const s_1_28: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb5, 0xcf, 0x81, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xb7], 12);
export const s_1_29: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xce, 0xb8, 0xce, 0xb5, 0xcf, 0x83, 0xcf, 0x84, 0xcf, 0x89, 0xcf, 0x84, 0xcf, 0x89, 0xce, 0xbd], 20);
export const s_1_30: Ptr = byteArray([0xcf, 0x86, 0xcf, 0x89, 0xcf, 0x84, 0xcf, 0x89, 0xce, 0xbd], 10);
export const s_1_31: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb5, 0xcf, 0x81, 0xce, 0xb1, 0xcf, 0x84, 0xcf, 0x89, 0xce, 0xbd], 14);
export const s_1_32: Ptr = byteArray([0xcf, 0x84, 0xce, 0xb5, 0xcf, 0x81, 0xce, 0xb1, 0xcf, 0x84, 0xcf, 0x89, 0xce, 0xbd], 14);
export const s_1_33: Ptr = byteArray([0xce, 0xba, 0xcf, 0x81, 0xce, 0xb5, 0xce, 0xb1, 0xcf, 0x84, 0xcf, 0x89, 0xce, 0xbd], 14);
export const s_1_34: Ptr = byteArray([0xce, 0xb3, 0xce, 0xb5, 0xce, 0xb3, 0xce, 0xbf, 0xce, 0xbd, 0xce, 0xbf, 0xcf, 0x84, 0xcf, 0x89, 0xce, 0xbd], 18);
export const s_1_35: Ptr = byteArray([0xcf, 0x86, 0xce, 0xb1, 0xce, 0xb3, 0xce, 0xb9, 0xcf, 0x89, 0xce, 0xbd], 12);
export const s_1_36: Ptr = byteArray([0xcf, 0x83, 0xce, 0xba, 0xce, 0xb1, 0xce, 0xb3, 0xce, 0xb9, 0xcf, 0x89, 0xce, 0xbd], 14);
export const s_1_37: Ptr = byteArray([0xcf, 0x83, 0xce, 0xbf, 0xce, 0xb3, 0xce, 0xb9, 0xcf, 0x89, 0xce, 0xbd], 12);
export const s_1_38: Ptr = byteArray([0xcf, 0x84, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xbf, 0xce, 0xb3, 0xce, 0xb9, 0xcf, 0x89, 0xce, 0xbd], 16);
export const s_1_39: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbb, 0xce, 0xbf, 0xce, 0xb3, 0xce, 0xb9, 0xcf, 0x89, 0xce, 0xbd], 14);
export const a_1: among[] = structArray(among, 40, [{ s_size: 16, s: s_1_0, substring_i: 0, result: 10, function: 0 }, { s_size: 6, s: s_1_1, substring_i: 0, result: 9, function: 0 }, { s_size: 10, s: s_1_2, substring_i: 0, result: 7, function: 0 }, { s_size: 10, s: s_1_3, substring_i: 0, result: 8, function: 0 }, { s_size: 10, s: s_1_4, substring_i: 0, result: 6, function: 0 }, { s_size: 20, s: s_1_5, substring_i: 0, result: 10, function: 0 }, { s_size: 10, s: s_1_6, substring_i: 0, result: 9, function: 0 }, { s_size: 14, s: s_1_7, substring_i: 0, result: 7, function: 0 }, { s_size: 14, s: s_1_8, substring_i: 0, result: 8, function: 0 }, { s_size: 14, s: s_1_9, substring_i: 0, result: 6, function: 0 }, { s_size: 18, s: s_1_10, substring_i: 0, result: 11, function: 0 }, { s_size: 14, s: s_1_11, substring_i: 0, result: 11, function: 0 }, { s_size: 12, s: s_1_12, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_1_13, substring_i: 0, result: 2, function: 0 }, { s_size: 12, s: s_1_14, substring_i: 0, result: 4, function: 0 }, { s_size: 16, s: s_1_15, substring_i: 0, result: 5, function: 0 }, { s_size: 14, s: s_1_16, substring_i: 0, result: 3, function: 0 }, { s_size: 18, s: s_1_17, substring_i: 0, result: 10, function: 0 }, { s_size: 8, s: s_1_18, substring_i: 0, result: 9, function: 0 }, { s_size: 12, s: s_1_19, substring_i: 0, result: 7, function: 0 }, { s_size: 12, s: s_1_20, substring_i: 0, result: 8, function: 0 }, { s_size: 12, s: s_1_21, substring_i: 0, result: 6, function: 0 }, { s_size: 16, s: s_1_22, substring_i: 0, result: 11, function: 0 }, { s_size: 10, s: s_1_23, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_1_24, substring_i: 0, result: 2, function: 0 }, { s_size: 10, s: s_1_25, substring_i: 0, result: 4, function: 0 }, { s_size: 14, s: s_1_26, substring_i: 0, result: 5, function: 0 }, { s_size: 12, s: s_1_27, substring_i: 0, result: 3, function: 0 }, { s_size: 12, s: s_1_28, substring_i: 0, result: 7, function: 0 }, { s_size: 20, s: s_1_29, substring_i: 0, result: 10, function: 0 }, { s_size: 10, s: s_1_30, substring_i: 0, result: 9, function: 0 }, { s_size: 14, s: s_1_31, substring_i: 0, result: 7, function: 0 }, { s_size: 14, s: s_1_32, substring_i: 0, result: 8, function: 0 }, { s_size: 14, s: s_1_33, substring_i: 0, result: 6, function: 0 }, { s_size: 18, s: s_1_34, substring_i: 0, result: 11, function: 0 }, { s_size: 12, s: s_1_35, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_1_36, substring_i: 0, result: 2, function: 0 }, { s_size: 12, s: s_1_37, substring_i: 0, result: 4, function: 0 }, { s_size: 16, s: s_1_38, substring_i: 0, result: 5, function: 0 }, { s_size: 14, s: s_1_39, substring_i: 0, result: 3, function: 0 }]);
export const s_2_0: Ptr = byteArray([0xcf, 0x80], 2);
export const s_2_1: Ptr = byteArray([0xce, 0xb9, 0xce, 0xbc, 0xcf, 0x80], 6);
export const s_2_2: Ptr = byteArray([0xcf, 0x81], 2);
export const s_2_3: Ptr = byteArray([0xcf, 0x80, 0xcf, 0x81], 4);
export const s_2_4: Ptr = byteArray([0xce, 0xbc, 0xcf, 0x80, 0xcf, 0x81], 6);
export const s_2_5: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x81, 0xcf, 0x81], 6);
export const s_2_6: Ptr = byteArray([0xce, 0xb3, 0xce, 0xbb, 0xcf, 0x85, 0xce, 0xba, 0xcf, 0x85, 0xcf, 0x81], 12);
export const s_2_7: Ptr = byteArray([0xcf, 0x80, 0xce, 0xbf, 0xce, 0xbb, 0xcf, 0x85, 0xcf, 0x81], 10);
export const s_2_8: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbc, 0xcf, 0x80, 0xce, 0xb1, 0xcf, 0x81], 10);
export const s_2_9: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb1, 0xcf, 0x81], 6);
export const s_2_10: Ptr = byteArray([0xce, 0xb3, 0xce, 0xba, 0xcf, 0x81], 6);
export const s_2_11: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb9, 0xcf, 0x80, 0xce, 0xb5, 0xcf, 0x81, 0xce, 0xbf, 0xcf, 0x81], 14);
export const s_2_12: Ptr = byteArray([0xce, 0xb2, 0xce, 0xbf, 0xce, 0xbb, 0xce, 0xb2, 0xce, 0xbf, 0xcf, 0x81], 12);
export const s_2_13: Ptr = byteArray([0xce, 0xb3, 0xce, 0xbb, 0xcf, 0x85, 0xce, 0xba, 0xce, 0xbf, 0xcf, 0x81], 12);
export const s_2_14: Ptr = byteArray([0xce, 0xbb, 0xce, 0xbf, 0xcf, 0x85], 6);
export const s_2_15: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb1], 4);
export const s_2_16: Ptr = byteArray([0xce, 0xbe, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb1, 0xcf, 0x80, 0xce, 0xb1], 12);
export const s_2_17: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x80, 0xce, 0xb1], 6);
export const s_2_18: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb5, 0xcf, 0x81, 0xce, 0xb9, 0xcf, 0x80, 0xce, 0xb1], 12);
export const s_2_19: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb1, 0xce, 0xbc, 0xcf, 0x80, 0xce, 0xb1], 12);
export const s_2_20: Ptr = byteArray([0xce, 0xb5, 0xce, 0xbc, 0xcf, 0x80, 0xce, 0xb1], 8);
export const s_2_21: Ptr = byteArray([0xce, 0xb2], 2);
export const s_2_22: Ptr = byteArray([0xce, 0xb4, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb5], 8);
export const s_2_23: Ptr = byteArray([0xce, 0xb2, 0xce, 0xb1, 0xce, 0xb8, 0xcf, 0x85, 0xcf, 0x81, 0xce, 0xb9], 12);
export const s_2_24: Ptr = byteArray([0xce, 0xb2, 0xce, 0xb1, 0xcf, 0x81, 0xce, 0xba], 8);
export const s_2_25: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb1, 0xcf, 0x81, 0xce, 0xba], 8);
export const s_2_26: Ptr = byteArray([0xce, 0xbb], 2);
export const s_2_27: Ptr = byteArray([0xce, 0xbc], 2);
export const s_2_28: Ptr = byteArray([0xce, 0xba, 0xce, 0xbf, 0xcf, 0x81, 0xce, 0xbd], 8);
export const s_2_29: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb8, 0xcf, 0x81, 0xce, 0xbf], 8);
export const s_2_30: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x85, 0xce, 0xbd, 0xce, 0xb1, 0xce, 0xb8, 0xcf, 0x81, 0xce, 0xbf], 14);
export const a_2: among[] = structArray(among, 31, [{ s_size: 2, s: s_2_0, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_2_1, substring_i: -1, result: 2, function: 0 }, { s_size: 2, s: s_2_2, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_2_3, substring_i: -1, result: 2, function: 0 }, { s_size: 6, s: s_2_4, substring_i: -1, result: 2, function: 0 }, { s_size: 6, s: s_2_5, substring_i: -3, result: 2, function: 0 }, { s_size: 12, s: s_2_6, substring_i: -4, result: 2, function: 0 }, { s_size: 10, s: s_2_7, substring_i: -5, result: 2, function: 0 }, { s_size: 10, s: s_2_8, substring_i: -6, result: 2, function: 0 }, { s_size: 6, s: s_2_9, substring_i: -7, result: 2, function: 0 }, { s_size: 6, s: s_2_10, substring_i: -8, result: 2, function: 0 }, { s_size: 14, s: s_2_11, substring_i: -9, result: 2, function: 0 }, { s_size: 12, s: s_2_12, substring_i: -10, result: 2, function: 0 }, { s_size: 12, s: s_2_13, substring_i: -11, result: 2, function: 0 }, { s_size: 6, s: s_2_14, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_2_15, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_2_16, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_2_17, substring_i: -2, result: 1, function: 0 }, { s_size: 12, s: s_2_18, substring_i: -3, result: 1, function: 0 }, { s_size: 12, s: s_2_19, substring_i: -4, result: 1, function: 0 }, { s_size: 8, s: s_2_20, substring_i: -5, result: 1, function: 0 }, { s_size: 2, s: s_2_21, substring_i: 0, result: 2, function: 0 }, { s_size: 8, s: s_2_22, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_2_23, substring_i: 0, result: 2, function: 0 }, { s_size: 8, s: s_2_24, substring_i: 0, result: 2, function: 0 }, { s_size: 8, s: s_2_25, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_2_26, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_2_27, substring_i: 0, result: 2, function: 0 }, { s_size: 8, s: s_2_28, substring_i: 0, result: 2, function: 0 }, { s_size: 8, s: s_2_29, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_2_30, substring_i: -1, result: 1, function: 0 }]);
export const s_3_0: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb6, 0xce, 0xb5, 0xcf, 0x83], 8);
export const s_3_1: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb6, 0xce, 0xb5, 0xce, 0xb9, 0xcf, 0x83], 10);
export const s_3_2: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb6, 0xcf, 0x89], 6);
export const s_3_3: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb6, 0xce, 0xb1], 6);
export const s_3_4: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb6, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xb5], 10);
export const s_3_5: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb6, 0xce, 0xb5, 0xcf, 0x84, 0xce, 0xb5], 10);
export const s_3_6: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb6, 0xce, 0xb5], 6);
export const s_3_7: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb6, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbc, 0xce, 0xb5], 12);
export const s_3_8: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb6, 0xce, 0xb1, 0xce, 0xbc, 0xce, 0xb5], 10);
export const s_3_9: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb6, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd, 0xce, 0xb5], 12);
export const s_3_10: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb6, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb5], 10);
export const s_3_11: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb6, 0xce, 0xb5, 0xce, 0xb9], 8);
export const s_3_12: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb6, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd], 10);
export const s_3_13: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb6, 0xce, 0xb1, 0xce, 0xbd], 8);
export const a_3: among[] = structArray(among, 14, [{ s_size: 8, s: s_3_0, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_3_1, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_2, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_3, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_3_4, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_3_5, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_6, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_3_7, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_3_8, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_3_9, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_3_10, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_3_11, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_3_12, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_3_13, substring_i: 0, result: 1, function: 0 }]);
export const s_4_0: Ptr = byteArray([0xcf, 0x83], 2);
export const s_4_1: Ptr = byteArray([0xcf, 0x87], 2);
export const s_4_2: Ptr = byteArray([0xcf, 0x85, 0xcf, 0x88], 4);
export const s_4_3: Ptr = byteArray([0xce, 0xb6, 0xcf, 0x89], 4);
export const s_4_4: Ptr = byteArray([0xce, 0xb2, 0xce, 0xb9], 4);
export const s_4_5: Ptr = byteArray([0xce, 0xbb, 0xce, 0xb9], 4);
export const s_4_6: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbb], 4);
export const s_4_7: Ptr = byteArray([0xce, 0xb5, 0xce, 0xbd], 4);
export const a_4: among[] = structArray(among, 8, [{ s_size: 2, s: s_4_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_1, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_2, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_3, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_4, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_5, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_6, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_7, substring_i: 0, result: 1, function: 0 }]);
export const s_5_0: Ptr = byteArray([0xcf, 0x89, 0xce, 0xb8, 0xce, 0xb7, 0xce, 0xba, 0xce, 0xb5, 0xcf, 0x83], 12);
export const s_5_1: Ptr = byteArray([0xcf, 0x89, 0xce, 0xb8, 0xce, 0xb7, 0xce, 0xba, 0xce, 0xb1], 10);
export const s_5_2: Ptr = byteArray([0xcf, 0x89, 0xce, 0xb8, 0xce, 0xb7, 0xce, 0xba, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xb5], 14);
export const s_5_3: Ptr = byteArray([0xcf, 0x89, 0xce, 0xb8, 0xce, 0xb7, 0xce, 0xba, 0xce, 0xb5], 10);
export const s_5_4: Ptr = byteArray([0xcf, 0x89, 0xce, 0xb8, 0xce, 0xb7, 0xce, 0xba, 0xce, 0xb1, 0xce, 0xbc, 0xce, 0xb5], 14);
export const s_5_5: Ptr = byteArray([0xcf, 0x89, 0xce, 0xb8, 0xce, 0xb7, 0xce, 0xba, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb5], 14);
export const s_5_6: Ptr = byteArray([0xcf, 0x89, 0xce, 0xb8, 0xce, 0xb7, 0xce, 0xba, 0xce, 0xb1, 0xce, 0xbd], 12);
export const a_5: among[] = structArray(among, 7, [{ s_size: 12, s: s_5_0, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_5_1, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_5_2, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_5_3, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_5_4, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_5_5, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_5_6, substring_i: 0, result: 1, function: 0 }]);
export const s_6_0: Ptr = byteArray([0xcf, 0x80], 2);
export const s_6_1: Ptr = byteArray([0xce, 0xbb, 0xce, 0xb1, 0xcf, 0x81], 6);
export const s_6_2: Ptr = byteArray([0xce, 0xb4, 0xce, 0xb7, 0xce, 0xbc, 0xce, 0xbf, 0xce, 0xba, 0xcf, 0x81, 0xce, 0xb1, 0xcf, 0x84], 16);
export const s_6_3: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x86], 4);
export const s_6_4: Ptr = byteArray([0xce, 0xb3, 0xce, 0xb9, 0xce, 0xb3, 0xce, 0xb1, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xbf, 0xce, 0xb1, 0xcf, 0x86], 18);
export const s_6_5: Ptr = byteArray([0xce, 0xbe, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb1, 0xcf, 0x80, 0xce, 0xb1], 12);
export const s_6_6: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x80, 0xce, 0xb1], 6);
export const s_6_7: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb5, 0xcf, 0x81, 0xce, 0xb9, 0xcf, 0x80, 0xce, 0xb1], 12);
export const s_6_8: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb1, 0xce, 0xbc, 0xcf, 0x80, 0xce, 0xb1], 12);
export const s_6_9: Ptr = byteArray([0xce, 0xb5, 0xce, 0xbc, 0xcf, 0x80, 0xce, 0xb1], 8);
export const s_6_10: Ptr = byteArray([0xcf, 0x87, 0xce, 0xb1, 0xcf, 0x81, 0xcf, 0x84, 0xce, 0xbf, 0xcf, 0x80, 0xce, 0xb1], 14);
export const s_6_11: Ptr = byteArray([0xce, 0xb5, 0xce, 0xbe, 0xce, 0xb1, 0xcf, 0x81, 0xcf, 0x87, 0xce, 0xb1], 12);
export const s_6_12: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb5], 4);
export const s_6_13: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x80, 0xce, 0xb5], 6);
export const s_6_14: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb5, 0xcf, 0x84, 0xce, 0xb5, 0xcf, 0x80, 0xce, 0xb5], 12);
export const s_6_15: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x83, 0xce, 0xb5], 6);
export const s_6_16: Ptr = byteArray([0xce, 0xb3, 0xce, 0xb5], 4);
export const s_6_17: Ptr = byteArray([0xce, 0xb3, 0xce, 0xba, 0xce, 0xb5], 6);
export const s_6_18: Ptr = byteArray([0xce, 0xba, 0xce, 0xbb, 0xce, 0xb5], 6);
export const s_6_19: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x83, 0xcf, 0x89, 0xce, 0xba, 0xce, 0xbb, 0xce, 0xb5], 12);
export const s_6_20: Ptr = byteArray([0xce, 0xb5, 0xce, 0xba, 0xce, 0xbb, 0xce, 0xb5], 8);
export const s_6_21: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x80, 0xce, 0xb5, 0xce, 0xba, 0xce, 0xbb, 0xce, 0xb5], 12);
export const s_6_22: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x80, 0xce, 0xbf, 0xce, 0xba, 0xce, 0xbb, 0xce, 0xb5], 12);
export const s_6_23: Ptr = byteArray([0xce, 0xb4, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb5], 8);
export const s_6_24: Ptr = byteArray([0xce, 0xb3, 0xce, 0xba], 4);
export const s_6_25: Ptr = byteArray([0xce, 0xbc], 2);
export const s_6_26: Ptr = byteArray([0xcf, 0x80, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xba, 0xce, 0xb1, 0xce, 0xbc], 12);
export const s_6_27: Ptr = byteArray([0xce, 0xba, 0xce, 0xbf, 0xce, 0xbc], 6);
export const s_6_28: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbd], 4);
export const s_6_29: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb8, 0xcf, 0x81, 0xce, 0xbf], 8);
export const s_6_30: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x85, 0xce, 0xbd, 0xce, 0xb1, 0xce, 0xb8, 0xcf, 0x81, 0xce, 0xbf], 14);
export const s_6_31: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbb, 0xce, 0xbf], 6);
export const a_6: among[] = structArray(among, 32, [{ s_size: 2, s: s_6_0, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_6_1, substring_i: 0, result: 2, function: 0 }, { s_size: 16, s: s_6_2, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_6_3, substring_i: 0, result: 2, function: 0 }, { s_size: 18, s: s_6_4, substring_i: -1, result: 2, function: 0 }, { s_size: 12, s: s_6_5, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_6_6, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_6_7, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_6_8, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_6_9, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_6_10, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_6_11, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_12, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_6_13, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_6_14, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_6_15, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_16, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_6_17, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_6_18, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_6_19, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_6_20, substring_i: -2, result: 1, function: 0 }, { s_size: 12, s: s_6_21, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_6_22, substring_i: -4, result: 1, function: 0 }, { s_size: 8, s: s_6_23, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_24, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_6_25, substring_i: 0, result: 2, function: 0 }, { s_size: 12, s: s_6_26, substring_i: -1, result: 2, function: 0 }, { s_size: 6, s: s_6_27, substring_i: -2, result: 2, function: 0 }, { s_size: 4, s: s_6_28, substring_i: 0, result: 2, function: 0 }, { s_size: 8, s: s_6_29, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_6_30, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_6_31, substring_i: 0, result: 2, function: 0 }]);
export const s_7_0: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xb5, 0xcf, 0x83], 8);
export const s_7_1: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xb1], 6);
export const s_7_2: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xb5], 6);
export const s_7_3: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xb5], 10);
export const s_7_4: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xb1, 0xce, 0xbc, 0xce, 0xb5], 10);
export const s_7_5: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb5], 10);
export const s_7_6: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xb1, 0xce, 0xbd], 8);
export const a_7: among[] = structArray(among, 7, [{ s_size: 8, s: s_7_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_7_1, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_7_2, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_7_3, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_7_4, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_7_5, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_7_6, substring_i: 0, result: 1, function: 0 }]);
export const s_8_0: Ptr = byteArray([0xce, 0xbe, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb1, 0xcf, 0x80, 0xce, 0xb1], 12);
export const s_8_1: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x80, 0xce, 0xb1], 6);
export const s_8_2: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb5, 0xcf, 0x81, 0xce, 0xb9, 0xcf, 0x80, 0xce, 0xb1], 12);
export const s_8_3: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb1, 0xce, 0xbc, 0xcf, 0x80, 0xce, 0xb1], 12);
export const s_8_4: Ptr = byteArray([0xce, 0xb5, 0xce, 0xbc, 0xcf, 0x80, 0xce, 0xb1], 8);
export const s_8_5: Ptr = byteArray([0xcf, 0x87, 0xce, 0xb1, 0xcf, 0x81, 0xcf, 0x84, 0xce, 0xbf, 0xcf, 0x80, 0xce, 0xb1], 14);
export const s_8_6: Ptr = byteArray([0xce, 0xb5, 0xce, 0xbe, 0xce, 0xb1, 0xcf, 0x81, 0xcf, 0x87, 0xce, 0xb1], 12);
export const s_8_7: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb5], 4);
export const s_8_8: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x80, 0xce, 0xb5], 6);
export const s_8_9: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb5, 0xcf, 0x84, 0xce, 0xb5, 0xcf, 0x80, 0xce, 0xb5], 12);
export const s_8_10: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x83, 0xce, 0xb5], 6);
export const s_8_11: Ptr = byteArray([0xce, 0xba, 0xce, 0xbb, 0xce, 0xb5], 6);
export const s_8_12: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x83, 0xcf, 0x89, 0xce, 0xba, 0xce, 0xbb, 0xce, 0xb5], 12);
export const s_8_13: Ptr = byteArray([0xce, 0xb5, 0xce, 0xba, 0xce, 0xbb, 0xce, 0xb5], 8);
export const s_8_14: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x80, 0xce, 0xb5, 0xce, 0xba, 0xce, 0xbb, 0xce, 0xb5], 12);
export const s_8_15: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x80, 0xce, 0xbf, 0xce, 0xba, 0xce, 0xbb, 0xce, 0xb5], 12);
export const s_8_16: Ptr = byteArray([0xce, 0xb4, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb5], 8);
export const s_8_17: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb8, 0xcf, 0x81, 0xce, 0xbf], 8);
export const s_8_18: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x85, 0xce, 0xbd, 0xce, 0xb1, 0xce, 0xb8, 0xcf, 0x81, 0xce, 0xbf], 14);
export const a_8: among[] = structArray(among, 19, [{ s_size: 12, s: s_8_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_8_1, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_8_2, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_8_3, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_8_4, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_8_5, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_8_6, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_8_7, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_8_8, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_8_9, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_8_10, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_8_11, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_8_12, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_8_13, substring_i: -2, result: 1, function: 0 }, { s_size: 12, s: s_8_14, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_8_15, substring_i: -4, result: 1, function: 0 }, { s_size: 8, s: s_8_16, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_8_17, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_8_18, substring_i: -1, result: 1, function: 0 }]);
export const s_9_0: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xb5, 0xce, 0xb9, 0xcf, 0x83], 10);
export const s_9_1: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xcf, 0x89], 6);
export const s_9_2: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xb5, 0xcf, 0x84, 0xce, 0xb5], 10);
export const s_9_3: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbc, 0xce, 0xb5], 12);
export const s_9_4: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd, 0xce, 0xb5], 12);
export const s_9_5: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xb5, 0xce, 0xb9], 8);
export const s_9_6: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd], 10);
export const a_9: among[] = structArray(among, 7, [{ s_size: 10, s: s_9_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_9_1, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_9_2, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_9_3, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_9_4, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_9_5, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_9_6, substring_i: 0, result: 1, function: 0 }]);
export const s_10_0: Ptr = byteArray([0xcf, 0x80], 2);
export const s_10_1: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x85, 0xcf, 0x80], 6);
export const s_10_2: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x80], 4);
export const s_10_3: Ptr = byteArray([0xce, 0xb5, 0xce, 0xbc, 0xcf, 0x80], 6);
export const s_10_4: Ptr = byteArray([0xce, 0xb3, 0xcf, 0x85, 0xcf, 0x81], 6);
export const s_10_5: Ptr = byteArray([0xcf, 0x87, 0xcf, 0x81], 4);
export const s_10_6: Ptr = byteArray([0xcf, 0x87, 0xcf, 0x89, 0xcf, 0x81], 6);
export const s_10_7: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x81], 4);
export const s_10_8: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbf, 0xcf, 0x81], 6);
export const s_10_9: Ptr = byteArray([0xcf, 0x87, 0xcf, 0x84], 4);
export const s_10_10: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x87, 0xcf, 0x84], 6);
export const s_10_11: Ptr = byteArray([0xce, 0xba, 0xcf, 0x84], 4);
export const s_10_12: Ptr = byteArray([0xce, 0xb1, 0xce, 0xba, 0xcf, 0x84], 6);
export const s_10_13: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x87], 4);
export const s_10_14: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x83, 0xcf, 0x87], 6);
export const s_10_15: Ptr = byteArray([0xcf, 0x84, 0xce, 0xb1, 0xcf, 0x87], 6);
export const s_10_16: Ptr = byteArray([0xcf, 0x85, 0xcf, 0x88], 4);
export const s_10_17: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x84, 0xce, 0xb1], 6);
export const s_10_18: Ptr = byteArray([0xcf, 0x86, 0xce, 0xb1], 4);
export const s_10_19: Ptr = byteArray([0xce, 0xb7, 0xcf, 0x86, 0xce, 0xb1], 6);
export const s_10_20: Ptr = byteArray([0xce, 0xbb, 0xcf, 0x85, 0xce, 0xb3], 6);
export const s_10_21: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb5, 0xce, 0xb3], 6);
export const s_10_22: Ptr = byteArray([0xce, 0xb7, 0xce, 0xb4], 4);
export const s_10_23: Ptr = byteArray([0xcf, 0x83, 0xce, 0xb5], 4);
export const s_10_24: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x83, 0xce, 0xb5], 6);
export const s_10_25: Ptr = byteArray([0xcf, 0x80, 0xce, 0xbb, 0xce, 0xb5], 6);
export const s_10_26: Ptr = byteArray([0xce, 0xba, 0xce, 0xbb, 0xce, 0xb5], 6);
export const s_10_27: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x83, 0xcf, 0x89, 0xce, 0xba, 0xce, 0xbb, 0xce, 0xb5], 12);
export const s_10_28: Ptr = byteArray([0xce, 0xb4, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb5], 8);
export const s_10_29: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x87, 0xce, 0xb8], 6);
export const s_10_30: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xce, 0xb8], 6);
export const s_10_31: Ptr = byteArray([0xcf, 0x83, 0xce, 0xba], 4);
export const s_10_32: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xce, 0xba], 6);
export const s_10_33: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb1, 0xce, 0xba], 6);
export const s_10_34: Ptr = byteArray([0xce, 0xba, 0xcf, 0x85, 0xce, 0xbb], 6);
export const s_10_35: Ptr = byteArray([0xcf, 0x86, 0xce, 0xb9, 0xce, 0xbb], 6);
export const s_10_36: Ptr = byteArray([0xce, 0xbc], 2);
export const s_10_37: Ptr = byteArray([0xce, 0xb3, 0xce, 0xb5, 0xce, 0xbc], 6);
export const s_10_38: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x87, 0xce, 0xbd], 6);
export const s_10_39: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x85, 0xce, 0xbd, 0xce, 0xb1, 0xce, 0xb8, 0xcf, 0x81, 0xce, 0xbf], 14);
export const a_10: among[] = structArray(among, 40, [{ s_size: 2, s: s_10_0, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_10_1, substring_i: -1, result: 2, function: 0 }, { s_size: 4, s: s_10_2, substring_i: -2, result: 2, function: 0 }, { s_size: 6, s: s_10_3, substring_i: -3, result: 2, function: 0 }, { s_size: 6, s: s_10_4, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_10_5, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_10_6, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_10_7, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_10_8, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_10_9, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_10_10, substring_i: -1, result: 2, function: 0 }, { s_size: 4, s: s_10_11, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_10_12, substring_i: -1, result: 2, function: 0 }, { s_size: 4, s: s_10_13, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_10_14, substring_i: -1, result: 2, function: 0 }, { s_size: 6, s: s_10_15, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_10_16, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_10_17, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_10_18, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_10_19, substring_i: -1, result: 2, function: 0 }, { s_size: 6, s: s_10_20, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_10_21, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_10_22, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_10_23, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_10_24, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_10_25, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_10_26, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_10_27, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_10_28, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_10_29, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_10_30, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_10_31, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_10_32, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_10_33, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_10_34, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_10_35, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_10_36, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_10_37, substring_i: -1, result: 2, function: 0 }, { s_size: 6, s: s_10_38, substring_i: 0, result: 2, function: 0 }, { s_size: 14, s: s_10_39, substring_i: 0, result: 1, function: 0 }]);
export const s_11_0: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x83], 12);
export const s_11_1: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb5, 0xcf, 0x83], 10);
export const s_11_2: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb7, 0xcf, 0x83], 10);
export const s_11_3: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xbf, 0xcf, 0x83], 10);
export const s_11_4: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xbf, 0xcf, 0x85], 10);
export const s_11_5: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb1], 8);
export const s_11_6: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb5], 8);
export const s_11_7: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb7], 8);
export const s_11_8: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xbf, 0xce, 0xb9], 10);
export const s_11_9: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xcf, 0x84, 0xcf, 0x89, 0xce, 0xbd], 10);
export const s_11_10: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xbf], 8);
export const a_11: among[] = structArray(among, 11, [{ s_size: 12, s: s_11_0, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_11_1, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_11_2, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_11_3, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_11_4, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_11_5, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_11_6, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_11_7, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_11_8, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_11_9, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_11_10, substring_i: 0, result: 1, function: 0 }]);
export const s_12_0: Ptr = byteArray([0xcf, 0x83, 0xce, 0xb5], 4);
export const s_12_1: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb5, 0xcf, 0x84, 0xce, 0xb1, 0xcf, 0x83, 0xce, 0xb5], 12);
export const s_12_2: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb9, 0xce, 0xba, 0xcf, 0x81, 0xce, 0xbf, 0xcf, 0x83, 0xce, 0xb5], 14);
export const s_12_3: Ptr = byteArray([0xce, 0xb5, 0xce, 0xb3, 0xce, 0xba, 0xce, 0xbb, 0xce, 0xb5], 10);
export const s_12_4: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x80, 0xce, 0xbf, 0xce, 0xba, 0xce, 0xbb, 0xce, 0xb5], 12);
export const s_12_5: Ptr = byteArray([0xce, 0xb4, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb5], 8);
export const s_12_6: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xb9, 0xce, 0xb4, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb5], 16);
export const a_12: among[] = structArray(among, 7, [{ s_size: 4, s: s_12_0, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_12_1, substring_i: -1, result: 1, function: 0 }, { s_size: 14, s: s_12_2, substring_i: -2, result: 1, function: 0 }, { s_size: 10, s: s_12_3, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_12_4, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_12_5, substring_i: 0, result: 2, function: 0 }, { s_size: 16, s: s_12_6, substring_i: -1, result: 2, function: 0 }]);
export const s_13_0: Ptr = byteArray([0xcf, 0x84, 0xce, 0xbf, 0xcf, 0x80, 0xce, 0xb9, 0xce, 0xba], 10);
export const s_13_1: Ptr = byteArray([0xcf, 0x83, 0xce, 0xba, 0xce, 0xb5, 0xcf, 0x80, 0xcf, 0x84, 0xce, 0xb9, 0xce, 0xba], 14);
export const s_13_2: Ptr = byteArray([0xce, 0xb3, 0xce, 0xbd, 0xcf, 0x89, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb9, 0xce, 0xba], 14);
export const s_13_3: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb3, 0xce, 0xbd, 0xcf, 0x89, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb9, 0xce, 0xba], 16);
export const s_13_4: Ptr = byteArray([0xce, 0xb5, 0xce, 0xba, 0xce, 0xbb, 0xce, 0xb5, 0xce, 0xba, 0xcf, 0x84, 0xce, 0xb9, 0xce, 0xba], 16);
export const s_13_5: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x84, 0xce, 0xbf, 0xce, 0xbc, 0xce, 0xb9, 0xce, 0xba], 12);
export const s_13_6: Ptr = byteArray([0xce, 0xb5, 0xce, 0xb8, 0xce, 0xbd, 0xce, 0xb9, 0xce, 0xba], 10);
export const s_13_7: Ptr = byteArray([0xce, 0xb8, 0xce, 0xb5, 0xce, 0xb1, 0xcf, 0x84, 0xcf, 0x81, 0xce, 0xb9, 0xce, 0xbd], 14);
export const s_13_8: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbb, 0xce, 0xb5, 0xce, 0xbe, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb4, 0xcf, 0x81, 0xce, 0xb9, 0xce, 0xbd], 20);
export const s_13_9: Ptr = byteArray([0xce, 0xb2, 0xcf, 0x85, 0xce, 0xb6, 0xce, 0xb1, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xb9, 0xce, 0xbd], 16);
export const a_13: among[] = structArray(among, 10, [{ s_size: 10, s: s_13_0, substring_i: 0, result: 7, function: 0 }, { s_size: 14, s: s_13_1, substring_i: 0, result: 6, function: 0 }, { s_size: 14, s: s_13_2, substring_i: 0, result: 3, function: 0 }, { s_size: 16, s: s_13_3, substring_i: -1, result: 1, function: 0 }, { s_size: 16, s: s_13_4, substring_i: 0, result: 5, function: 0 }, { s_size: 12, s: s_13_5, substring_i: 0, result: 2, function: 0 }, { s_size: 10, s: s_13_6, substring_i: 0, result: 4, function: 0 }, { s_size: 14, s: s_13_7, substring_i: 0, result: 10, function: 0 }, { s_size: 20, s: s_13_8, substring_i: 0, result: 8, function: 0 }, { s_size: 16, s: s_13_9, substring_i: 0, result: 9, function: 0 }]);
export const s_14_0: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xbc, 0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x83], 12);
export const s_14_1: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xbc, 0xce, 0xbf, 0xcf, 0x83], 10);
export const s_14_2: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xbc, 0xce, 0xbf, 0xcf, 0x85], 10);
export const s_14_3: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xbc, 0xce, 0xbf, 0xce, 0xb9], 10);
export const s_14_4: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xbc, 0xcf, 0x89, 0xce, 0xbd], 10);
export const s_14_5: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xbc, 0xce, 0xbf], 8);
export const a_14: among[] = structArray(among, 6, [{ s_size: 12, s: s_14_0, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_14_1, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_14_2, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_14_3, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_14_4, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_14_5, substring_i: 0, result: 1, function: 0 }]);
export const s_15_0: Ptr = byteArray([0xcf, 0x83], 2);
export const s_15_1: Ptr = byteArray([0xcf, 0x87], 2);
export const a_15: among[] = structArray(among, 2, [{ s_size: 2, s: s_15_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_15_1, substring_i: 0, result: 1, function: 0 }]);
export const s_16_0: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x81, 0xce, 0xb1, 0xce, 0xba, 0xce, 0xb9, 0xce, 0xb1], 12);
export const s_16_1: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xce, 0xb4, 0xce, 0xb1, 0xce, 0xba, 0xce, 0xb9, 0xce, 0xb1], 14);
export const s_16_2: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x81, 0xce, 0xb1, 0xce, 0xba, 0xce, 0xb9], 10);
export const s_16_3: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xce, 0xb4, 0xce, 0xb1, 0xce, 0xba, 0xce, 0xb9], 12);
export const a_16: among[] = structArray(among, 4, [{ s_size: 12, s: s_16_0, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_16_1, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_16_2, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_16_3, substring_i: 0, result: 1, function: 0 }]);
export const s_17_0: Ptr = byteArray([0xcf, 0x80], 2);
export const s_17_1: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xcf, 0x84, 0xcf, 0x81, 0xce, 0xb1, 0xcf, 0x80], 12);
export const s_17_2: Ptr = byteArray([0xcf, 0x81], 2);
export const s_17_3: Ptr = byteArray([0xce, 0xb2, 0xcf, 0x81], 4);
export const s_17_4: Ptr = byteArray([0xce, 0xbb, 0xce, 0xb1, 0xce, 0xb2, 0xcf, 0x81], 8);
export const s_17_5: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbc, 0xce, 0xb2, 0xcf, 0x81], 8);
export const s_17_6: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xb5, 0xcf, 0x81], 10);
export const s_17_7: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb5, 0xcf, 0x81], 6);
export const s_17_8: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb8, 0xcf, 0x81], 8);
export const s_17_9: Ptr = byteArray([0xce, 0xba, 0xce, 0xbf, 0xcf, 0x81], 6);
export const s_17_10: Ptr = byteArray([0xcf, 0x83], 2);
export const s_17_11: Ptr = byteArray([0xce, 0xbd, 0xce, 0xb1, 0xce, 0xb3, 0xce, 0xba, 0xce, 0xb1, 0xcf, 0x83], 12);
export const s_17_12: Ptr = byteArray([0xcf, 0x84, 0xce, 0xbf, 0xcf, 0x83], 6);
export const s_17_13: Ptr = byteArray([0xce, 0xbc, 0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x83, 0xcf, 0x84], 10);
export const s_17_14: Ptr = byteArray([0xcf, 0x81, 0xcf, 0x85], 4);
export const s_17_15: Ptr = byteArray([0xcf, 0x86], 2);
export const s_17_16: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x86], 4);
export const s_17_17: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbb, 0xce, 0xb9, 0xcf, 0x83, 0xcf, 0x86], 10);
export const s_17_18: Ptr = byteArray([0xce, 0xbd, 0xcf, 0x85, 0xcf, 0x86], 6);
export const s_17_19: Ptr = byteArray([0xcf, 0x87], 2);
export const s_17_20: Ptr = byteArray([0xce, 0xb2], 2);
export const s_17_21: Ptr = byteArray([0xce, 0xb2, 0xce, 0xb1, 0xce, 0xbc, 0xce, 0xb2], 8);
export const s_17_22: Ptr = byteArray([0xcf, 0x83, 0xce, 0xbb, 0xce, 0xbf, 0xce, 0xb2], 8);
export const s_17_23: Ptr = byteArray([0xcf, 0x84, 0xcf, 0x83, 0xce, 0xb5, 0xcf, 0x87, 0xce, 0xbf, 0xcf, 0x83, 0xce, 0xbb, 0xce, 0xbf, 0xce, 0xb2], 18);
export const s_17_24: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xcf, 0x81, 0xce, 0xb4], 8);
export const s_17_25: Ptr = byteArray([0xce, 0xb6], 2);
export const s_17_26: Ptr = byteArray([0xcf, 0x84, 0xce, 0xb6], 4);
export const s_17_27: Ptr = byteArray([0xce, 0xba], 2);
export const s_17_28: Ptr = byteArray([0xcf, 0x83, 0xce, 0xba], 4);
export const s_17_29: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xcf, 0x80, 0xce, 0xb1, 0xce, 0xba], 10);
export const s_17_30: Ptr = byteArray([0xcf, 0x83, 0xce, 0xbf, 0xce, 0xba], 6);
export const s_17_31: Ptr = byteArray([0xcf, 0x80, 0xce, 0xbb], 4);
export const s_17_32: Ptr = byteArray([0xcf, 0x86, 0xcf, 0x85, 0xce, 0xbb], 6);
export const s_17_33: Ptr = byteArray([0xce, 0xbb, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbb], 8);
export const s_17_34: Ptr = byteArray([0xce, 0xb2, 0xce, 0xb1, 0xce, 0xbb], 6);
export const s_17_35: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb1, 0xce, 0xbb], 6);
export const s_17_36: Ptr = byteArray([0xce, 0xb3, 0xce, 0xbb], 4);
export const s_17_37: Ptr = byteArray([0xcf, 0x84, 0xcf, 0x81, 0xce, 0xb9, 0xcf, 0x80, 0xce, 0xbf, 0xce, 0xbb], 12);
export const s_17_38: Ptr = byteArray([0xcf, 0x86, 0xce, 0xb1, 0xcf, 0x81, 0xce, 0xbc], 8);
export const s_17_39: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xce, 0xb9, 0xce, 0xbc], 8);
export const s_17_40: Ptr = byteArray([0xce, 0xba, 0xce, 0xbb, 0xce, 0xb9, 0xce, 0xbc], 8);
export const s_17_41: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb1, 0xce, 0xba, 0xcf, 0x81, 0xcf, 0x85, 0xce, 0xbd], 12);
export const s_17_42: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x80, 0xce, 0xb1, 0xce, 0xbd], 8);
export const s_17_43: Ptr = byteArray([0xce, 0xb3, 0xce, 0xb9, 0xce, 0xb1, 0xce, 0xbd], 8);
export const s_17_44: Ptr = byteArray([0xce, 0xb7, 0xce, 0xb3, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbc, 0xce, 0xb5, 0xce, 0xbd], 14);
export const s_17_45: Ptr = byteArray([0xce, 0xba, 0xce, 0xbf, 0xce, 0xbd], 6);
export const a_17: among[] = structArray(among, 46, [{ s_size: 2, s: s_17_0, substring_i: 0, result: 2, function: 0 }, { s_size: 12, s: s_17_1, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_17_2, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_17_3, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_17_4, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_17_5, substring_i: -2, result: 1, function: 0 }, { s_size: 10, s: s_17_6, substring_i: -4, result: 2, function: 0 }, { s_size: 6, s: s_17_7, substring_i: -5, result: 1, function: 0 }, { s_size: 8, s: s_17_8, substring_i: -6, result: 1, function: 0 }, { s_size: 6, s: s_17_9, substring_i: -7, result: 1, function: 0 }, { s_size: 2, s: s_17_10, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_17_11, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_17_12, substring_i: -2, result: 2, function: 0 }, { s_size: 10, s: s_17_13, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_17_14, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_17_15, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_17_16, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_17_17, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_17_18, substring_i: -3, result: 2, function: 0 }, { s_size: 2, s: s_17_19, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_17_20, substring_i: 0, result: 2, function: 0 }, { s_size: 8, s: s_17_21, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_17_22, substring_i: -2, result: 1, function: 0 }, { s_size: 18, s: s_17_23, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_17_24, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_17_25, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_17_26, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_17_27, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_17_28, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_17_29, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_17_30, substring_i: -3, result: 1, function: 0 }, { s_size: 4, s: s_17_31, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_17_32, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_17_33, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_17_34, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_17_35, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_17_36, substring_i: 0, result: 2, function: 0 }, { s_size: 12, s: s_17_37, substring_i: 0, result: 2, function: 0 }, { s_size: 8, s: s_17_38, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_17_39, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_17_40, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_17_41, substring_i: 0, result: 2, function: 0 }, { s_size: 8, s: s_17_42, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_17_43, substring_i: 0, result: 2, function: 0 }, { s_size: 14, s: s_17_44, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_17_45, substring_i: 0, result: 1, function: 0 }]);
export const s_18_0: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x84, 0xcf, 0x83, 0xce, 0xb1, 0xcf, 0x83], 10);
export const s_18_1: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x84, 0xcf, 0x83, 0xce, 0xb5, 0xcf, 0x83], 10);
export const s_18_2: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x84, 0xcf, 0x83, 0xce, 0xb1], 8);
export const s_18_3: Ptr = byteArray([0xce, 0xb1, 0xce, 0xba, 0xce, 0xb9, 0xce, 0xb1], 8);
export const s_18_4: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x81, 0xce, 0xb1, 0xce, 0xba, 0xce, 0xb9, 0xce, 0xb1], 12);
export const s_18_5: Ptr = byteArray([0xce, 0xb1, 0xce, 0xba, 0xce, 0xb9], 6);
export const s_18_6: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x81, 0xce, 0xb1, 0xce, 0xba, 0xce, 0xb9], 10);
export const s_18_7: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x84, 0xcf, 0x83, 0xcf, 0x89, 0xce, 0xbd], 10);
export const a_18: among[] = structArray(among, 8, [{ s_size: 10, s: s_18_0, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_18_1, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_18_2, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_18_3, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_18_4, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_18_5, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_18_6, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_18_7, substring_i: 0, result: 1, function: 0 }]);
export const s_19_0: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x81], 4);
export const s_19_1: Ptr = byteArray([0xcf, 0x88, 0xce, 0xb1, 0xce, 0xbb], 6);
export const s_19_2: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb9, 0xcf, 0x86, 0xce, 0xbd], 8);
export const s_19_3: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbb, 0xce, 0xbf], 6);
export const a_19: among[] = structArray(among, 4, [{ s_size: 4, s: s_19_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_19_1, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_19_2, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_19_3, substring_i: 0, result: 1, function: 0 }]);
export const s_20_0: Ptr = byteArray([0xce, 0xb5], 2);
export const s_20_1: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb1, 0xce, 0xb9, 0xcf, 0x87, 0xce, 0xbd], 10);
export const a_20: among[] = structArray(among, 2, [{ s_size: 2, s: s_20_0, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_20_1, substring_i: 0, result: 1, function: 0 }]);
export const s_21_0: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb4, 0xce, 0xb9, 0xce, 0xb1], 8);
export const s_21_1: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb4, 0xce, 0xb9, 0xcf, 0x89, 0xce, 0xbd], 10);
export const s_21_2: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb4, 0xce, 0xb9, 0xce, 0xbf], 8);
export const a_21: among[] = structArray(among, 3, [{ s_size: 8, s: s_21_0, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_21_1, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_21_2, substring_i: 0, result: 1, function: 0 }]);
export const s_22_0: Ptr = byteArray([0xcf, 0x81], 2);
export const s_22_1: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb2], 4);
export const s_22_2: Ptr = byteArray([0xce, 0xb4], 2);
export const s_22_3: Ptr = byteArray([0xce, 0xbb, 0xcf, 0x85, 0xce, 0xba], 6);
export const s_22_4: Ptr = byteArray([0xcf, 0x86, 0xcf, 0x81, 0xce, 0xb1, 0xce, 0xb3, 0xce, 0xba], 10);
export const s_22_5: Ptr = byteArray([0xce, 0xbf, 0xce, 0xb2, 0xce, 0xb5, 0xce, 0xbb], 8);
export const s_22_6: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb7, 0xce, 0xbd], 6);
export const a_22: among[] = structArray(among, 7, [{ s_size: 2, s: s_22_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_22_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_22_2, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_22_3, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_22_4, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_22_5, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_22_6, substring_i: 0, result: 1, function: 0 }]);
export const s_23_0: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xba, 0xce, 0xbf, 0xcf, 0x83], 10);
export const s_23_1: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xba, 0xce, 0xbf, 0xcf, 0x85], 10);
export const s_23_2: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xba, 0xce, 0xb5], 8);
export const s_23_3: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x83, 0xce, 0xba, 0xce, 0xbf], 8);
export const a_23: among[] = structArray(among, 4, [{ s_size: 10, s: s_23_0, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_23_1, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_23_2, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_23_3, substring_i: 0, result: 1, function: 0 }]);
export const s_24_0: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb4, 0xce, 0xb5, 0xcf, 0x83], 8);
export const s_24_1: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb4, 0xcf, 0x89, 0xce, 0xbd], 8);
export const a_24: among[] = structArray(among, 2, [{ s_size: 8, s: s_24_0, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_24_1, substring_i: 0, result: 1, function: 0 }]);
export const s_25_0: Ptr = byteArray([0xce, 0xbc, 0xcf, 0x80, 0xce, 0xb1, 0xce, 0xbc, 0xcf, 0x80], 10);
export const s_25_1: Ptr = byteArray([0xce, 0xba, 0xcf, 0x85, 0xcf, 0x81], 6);
export const s_25_2: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xb5, 0xcf, 0x81], 10);
export const s_25_3: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb5, 0xce, 0xb8, 0xce, 0xb5, 0xcf, 0x81], 10);
export const s_25_4: Ptr = byteArray([0xce, 0xbd, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xbd, 0xcf, 0x84], 10);
export const s_25_5: Ptr = byteArray([0xce, 0xb3, 0xce, 0xb9, 0xce, 0xb1, 0xce, 0xb3, 0xce, 0xb9], 10);
export const s_25_6: Ptr = byteArray([0xce, 0xb8, 0xce, 0xb5, 0xce, 0xb9], 6);
export const s_25_7: Ptr = byteArray([0xce, 0xbf, 0xce, 0xba], 4);
export const s_25_8: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb1, 0xce, 0xbc], 6);
export const s_25_9: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb1, 0xce, 0xbd], 6);
export const a_25: among[] = structArray(among, 10, [{ s_size: 10, s: s_25_0, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_25_1, substring_i: 0, result: -1, function: 0 }, { s_size: 10, s: s_25_2, substring_i: 0, result: -1, function: 0 }, { s_size: 10, s: s_25_3, substring_i: 0, result: -1, function: 0 }, { s_size: 10, s: s_25_4, substring_i: 0, result: -1, function: 0 }, { s_size: 10, s: s_25_5, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_25_6, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_25_7, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_25_8, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_25_9, substring_i: 0, result: -1, function: 0 }]);
export const s_26_0: Ptr = byteArray([0xce, 0xb5, 0xce, 0xb4, 0xce, 0xb5, 0xcf, 0x83], 8);
export const s_26_1: Ptr = byteArray([0xce, 0xb5, 0xce, 0xb4, 0xcf, 0x89, 0xce, 0xbd], 8);
export const a_26: among[] = structArray(among, 2, [{ s_size: 8, s: s_26_0, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_26_1, substring_i: 0, result: 1, function: 0 }]);
export const s_27_0: Ptr = byteArray([0xce, 0xba, 0xcf, 0x81, 0xce, 0xb1, 0xcf, 0x83, 0xcf, 0x80], 10);
export const s_27_1: Ptr = byteArray([0xcf, 0x85, 0xcf, 0x80], 4);
export const s_27_2: Ptr = byteArray([0xce, 0xb4, 0xce, 0xb1, 0xcf, 0x80], 6);
export const s_27_3: Ptr = byteArray([0xce, 0xb3, 0xce, 0xb7, 0xcf, 0x80], 6);
export const s_27_4: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x80], 4);
export const s_27_5: Ptr = byteArray([0xce, 0xb5, 0xce, 0xbc, 0xcf, 0x80], 6);
export const s_27_6: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x80], 4);
export const s_27_7: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb9, 0xce, 0xbb], 6);
export const a_27: among[] = structArray(among, 8, [{ s_size: 10, s: s_27_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_27_1, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_27_2, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_27_3, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_27_4, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_27_5, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_27_6, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_27_7, substring_i: 0, result: 1, function: 0 }]);
export const s_28_0: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xce, 0xb4, 0xce, 0xb5, 0xcf, 0x83], 10);
export const s_28_1: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xce, 0xb4, 0xcf, 0x89, 0xce, 0xbd], 10);
export const a_28: among[] = structArray(among, 2, [{ s_size: 10, s: s_28_0, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_28_1, substring_i: 0, result: 1, function: 0 }]);
export const s_29_0: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x80], 4);
export const s_29_1: Ptr = byteArray([0xcf, 0x86, 0xcf, 0x81], 4);
export const s_29_2: Ptr = byteArray([0xcf, 0x83], 2);
export const s_29_3: Ptr = byteArray([0xce, 0xbb, 0xce, 0xb9, 0xcf, 0x87], 6);
export const s_29_4: Ptr = byteArray([0xcf, 0x84, 0xcf, 0x81, 0xce, 0xb1, 0xce, 0xb3], 8);
export const s_29_5: Ptr = byteArray([0xcf, 0x86, 0xce, 0xb5], 4);
export const s_29_6: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x81, 0xce, 0xba], 6);
export const s_29_7: Ptr = byteArray([0xcf, 0x83, 0xce, 0xba], 4);
export const s_29_8: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xce, 0xbb, 0xce, 0xb9, 0xce, 0xb1, 0xce, 0xba], 12);
export const s_29_9: Ptr = byteArray([0xce, 0xbb, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbb], 8);
export const s_29_10: Ptr = byteArray([0xcf, 0x86, 0xce, 0xbb], 4);
export const s_29_11: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb5, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xbb], 10);
export const s_29_12: Ptr = byteArray([0xce, 0xb2, 0xce, 0xb5, 0xce, 0xbb], 6);
export const s_29_13: Ptr = byteArray([0xcf, 0x87, 0xce, 0xbd], 4);
export const s_29_14: Ptr = byteArray([0xcf, 0x80, 0xce, 0xbb, 0xce, 0xb5, 0xce, 0xbe], 8);
export const a_29: among[] = structArray(among, 15, [{ s_size: 4, s: s_29_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_29_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_29_2, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_29_3, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_29_4, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_29_5, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_29_6, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_29_7, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_29_8, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_29_9, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_29_10, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_29_11, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_29_12, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_29_13, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_29_14, substring_i: 0, result: 1, function: 0 }]);
export const s_30_0: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x89, 0xcf, 0x83], 6);
export const s_30_1: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x89, 0xce, 0xbd], 6);
export const a_30: among[] = structArray(among, 2, [{ s_size: 6, s: s_30_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_30_1, substring_i: 0, result: 1, function: 0 }]);
export const s_31_0: Ptr = byteArray([0xcf, 0x80], 2);
export const s_31_1: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb1, 0xcf, 0x81], 6);
export const s_31_2: Ptr = byteArray([0xce, 0xb4], 2);
export const s_31_3: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb4], 4);
export const s_31_4: Ptr = byteArray([0xce, 0xb8], 2);
export const s_31_5: Ptr = byteArray([0xce, 0xb3, 0xce, 0xb1, 0xce, 0xbb], 6);
export const s_31_6: Ptr = byteArray([0xce, 0xb5, 0xce, 0xbb], 4);
export const s_31_7: Ptr = byteArray([0xce, 0xbd], 2);
export const a_31: among[] = structArray(among, 8, [{ s_size: 2, s: s_31_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_31_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_31_2, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_31_3, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_31_4, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_31_5, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_31_6, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_31_7, substring_i: 0, result: 1, function: 0 }]);
export const s_32_0: Ptr = byteArray([0xce, 0xb9, 0xce, 0xbf, 0xcf, 0x85], 6);
export const s_32_1: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb1], 4);
export const s_32_2: Ptr = byteArray([0xce, 0xb9, 0xcf, 0x89, 0xce, 0xbd], 6);
export const a_32: among[] = structArray(among, 3, [{ s_size: 6, s: s_32_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_32_1, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_32_2, substring_i: 0, result: 1, function: 0 }]);
export const s_33_0: Ptr = byteArray([0xce, 0xb9, 0xce, 0xba, 0xce, 0xbf, 0xcf, 0x85], 8);
export const s_33_1: Ptr = byteArray([0xce, 0xb9, 0xce, 0xba, 0xce, 0xb1], 6);
export const s_33_2: Ptr = byteArray([0xce, 0xb9, 0xce, 0xba, 0xcf, 0x89, 0xce, 0xbd], 8);
export const s_33_3: Ptr = byteArray([0xce, 0xb9, 0xce, 0xba, 0xce, 0xbf], 6);
export const a_33: among[] = structArray(among, 4, [{ s_size: 8, s: s_33_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_33_1, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_33_2, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_33_3, substring_i: 0, result: 1, function: 0 }]);
export const s_34_0: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xce, 0xbb, 0xcf, 0x80], 8);
export const s_34_1: Ptr = byteArray([0xce, 0xb3, 0xce, 0xb5, 0xcf, 0x81], 6);
export const s_34_2: Ptr = byteArray([0xcf, 0x80, 0xce, 0xbb, 0xce, 0xb9, 0xce, 0xb1, 0xcf, 0x84, 0xcf, 0x83], 12);
export const s_34_3: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb5, 0xcf, 0x84, 0xcf, 0x83], 8);
export const s_34_4: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb9, 0xcf, 0x84, 0xcf, 0x83], 8);
export const s_34_5: Ptr = byteArray([0xcf, 0x86, 0xcf, 0x85, 0xcf, 0x83], 6);
export const s_34_6: Ptr = byteArray([0xcf, 0x87, 0xce, 0xb1, 0xcf, 0x83], 6);
export const s_34_7: Ptr = byteArray([0xce, 0xbc, 0xcf, 0x80, 0xce, 0xbf, 0xcf, 0x83], 8);
export const s_34_8: Ptr = byteArray([0xcf, 0x83, 0xce, 0xb5, 0xcf, 0x81, 0xcf, 0x84], 8);
export const s_34_9: Ptr = byteArray([0xce, 0xbc, 0xcf, 0x80, 0xce, 0xb1, 0xce, 0xb3, 0xce, 0xb9, 0xce, 0xb1, 0xcf, 0x84], 14);
export const s_34_10: Ptr = byteArray([0xce, 0xbd, 0xce, 0xb9, 0xcf, 0x84], 6);
export const s_34_11: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb9, 0xce, 0xba, 0xce, 0xb1, 0xce, 0xbd, 0xcf, 0x84], 12);
export const s_34_12: Ptr = byteArray([0xce, 0xb5, 0xce, 0xbe, 0xcf, 0x89, 0xce, 0xb4], 8);
export const s_34_13: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb4], 4);
export const s_34_14: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xb4], 10);
export const s_34_15: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x85, 0xce, 0xbd, 0xce, 0xb1, 0xce, 0xb4], 10);
export const s_34_16: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xb9, 0xce, 0xb4], 10);
export const s_34_17: Ptr = byteArray([0xce, 0xb5, 0xce, 0xbd, 0xce, 0xb4], 6);
export const s_34_18: Ptr = byteArray([0xcf, 0x85, 0xcf, 0x80, 0xce, 0xbf, 0xce, 0xb4], 8);
export const s_34_19: Ptr = byteArray([0xcf, 0x80, 0xcf, 0x81, 0xcf, 0x89, 0xcf, 0x84, 0xce, 0xbf, 0xce, 0xb4], 12);
export const s_34_20: Ptr = byteArray([0xcf, 0x86, 0xcf, 0x85, 0xce, 0xbb, 0xce, 0xbf, 0xce, 0xb4], 10);
export const s_34_21: Ptr = byteArray([0xce, 0xb7, 0xce, 0xb8], 4);
export const s_34_22: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb7, 0xce, 0xb8], 8);
export const s_34_23: Ptr = byteArray([0xce, 0xbe, 0xce, 0xb9, 0xce, 0xba], 6);
export const s_34_24: Ptr = byteArray([0xce, 0xbc, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbb], 8);
export const s_34_25: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbb], 4);
export const s_34_26: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbc, 0xce, 0xbc, 0xce, 0xbf, 0xcf, 0x87, 0xce, 0xb1, 0xce, 0xbb], 14);
export const s_34_27: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x85, 0xce, 0xbd, 0xce, 0xbf, 0xce, 0xbc, 0xce, 0xb7, 0xce, 0xbb], 14);
export const s_34_28: Ptr = byteArray([0xce, 0xbc, 0xcf, 0x80, 0xce, 0xbf, 0xce, 0xbb], 8);
export const s_34_29: Ptr = byteArray([0xce, 0xb2, 0xcf, 0x81, 0xcf, 0x89, 0xce, 0xbc], 8);
export const s_34_30: Ptr = byteArray([0xcf, 0x84, 0xcf, 0x83, 0xce, 0xb1, 0xce, 0xbc], 8);
export const s_34_31: Ptr = byteArray([0xce, 0xbc, 0xcf, 0x80, 0xce, 0xb1, 0xce, 0xbd], 8);
export const s_34_32: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbc, 0xce, 0xb1, 0xce, 0xbd], 8);
export const s_34_33: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xce, 0xbb, 0xce, 0xbb, 0xce, 0xb9, 0xce, 0xbd], 12);
export const s_34_34: Ptr = byteArray([0xcf, 0x80, 0xce, 0xbf, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb5, 0xce, 0xbb, 0xce, 0xbd], 14);
export const s_34_35: Ptr = byteArray([0xcf, 0x86, 0xce, 0xb9, 0xce, 0xbb, 0xce, 0xbf, 0xce, 0xbd], 10);
export const a_34: among[] = structArray(among, 36, [{ s_size: 8, s: s_34_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_34_1, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_34_2, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_34_3, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_34_4, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_34_5, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_34_6, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_34_7, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_34_8, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_34_9, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_34_10, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_34_11, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_34_12, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_34_13, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_34_14, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_34_15, substring_i: -2, result: 1, function: 0 }, { s_size: 10, s: s_34_16, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_34_17, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_34_18, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_34_19, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_34_20, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_34_21, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_34_22, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_34_23, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_34_24, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_34_25, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_34_26, substring_i: -1, result: 1, function: 0 }, { s_size: 14, s: s_34_27, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_34_28, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_34_29, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_34_30, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_34_31, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_34_32, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_34_33, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_34_34, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_34_35, substring_i: 0, result: 1, function: 0 }]);
export const s_35_0: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x83, 0xce, 0xb1, 0xce, 0xbc, 0xce, 0xb5], 12);
export const s_35_1: Ptr = byteArray([0xce, 0xb7, 0xcf, 0x83, 0xce, 0xb1, 0xce, 0xbc, 0xce, 0xb5], 10);
export const s_35_2: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb3, 0xce, 0xb1, 0xce, 0xbc, 0xce, 0xb5], 10);
export const s_35_3: Ptr = byteArray([0xce, 0xb7, 0xce, 0xba, 0xce, 0xb1, 0xce, 0xbc, 0xce, 0xb5], 10);
export const s_35_4: Ptr = byteArray([0xce, 0xb7, 0xce, 0xb8, 0xce, 0xb7, 0xce, 0xba, 0xce, 0xb1, 0xce, 0xbc, 0xce, 0xb5], 14);
export const a_35: among[] = structArray(among, 5, [{ s_size: 12, s: s_35_0, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_35_1, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_35_2, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_35_3, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_35_4, substring_i: -1, result: 1, function: 0 }]);
export const s_36_0: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb1, 0xcf, 0x80], 8);
export const s_36_1: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb9, 0xce, 0xba, 0xcf, 0x81], 8);
export const s_36_2: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x80, 0xce, 0xbf, 0xcf, 0x83, 0xcf, 0x84], 10);
export const s_36_3: Ptr = byteArray([0xcf, 0x80, 0xce, 0xbf, 0xcf, 0x84], 6);
export const s_36_4: Ptr = byteArray([0xcf, 0x87], 2);
export const s_36_5: Ptr = byteArray([0xcf, 0x83, 0xce, 0xb9, 0xcf, 0x87], 6);
export const s_36_6: Ptr = byteArray([0xce, 0xb2, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xb2], 8);
export const s_36_7: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb5, 0xce, 0xb8], 6);
export const s_36_8: Ptr = byteArray([0xce, 0xbe, 0xce, 0xb5, 0xce, 0xb8], 6);
export const s_36_9: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x80, 0xce, 0xbf, 0xce, 0xb8], 8);
export const s_36_10: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x80, 0xce, 0xbf, 0xce, 0xba], 8);
export const s_36_11: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbb], 6);
export const a_36: among[] = structArray(among, 12, [{ s_size: 8, s: s_36_0, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_36_1, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_36_2, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_36_3, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_36_4, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_36_5, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_36_6, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_36_7, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_36_8, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_36_9, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_36_10, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_36_11, substring_i: 0, result: 1, function: 0 }]);
export const s_37_0: Ptr = byteArray([0xcf, 0x84, 0xcf, 0x81], 4);
export const s_37_1: Ptr = byteArray([0xcf, 0x84, 0xcf, 0x83], 4);
export const a_37: among[] = structArray(among, 2, [{ s_size: 4, s: s_37_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_37_1, substring_i: 0, result: 1, function: 0 }]);
export const s_38_0: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x83, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb5], 12);
export const s_38_1: Ptr = byteArray([0xce, 0xb7, 0xcf, 0x83, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb5], 10);
export const s_38_2: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb5], 14);
export const s_38_3: Ptr = byteArray([0xce, 0xb9, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb5], 16);
export const s_38_4: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb5], 12);
export const s_38_5: Ptr = byteArray([0xce, 0xb9, 0xce, 0xbf, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb5], 14);
export const s_38_6: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb5], 10);
export const s_38_7: Ptr = byteArray([0xce, 0xb9, 0xce, 0xbf, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb5], 12);
export const s_38_8: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb3, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb5], 10);
export const s_38_9: Ptr = byteArray([0xce, 0xb7, 0xce, 0xba, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb5], 10);
export const s_38_10: Ptr = byteArray([0xce, 0xb7, 0xce, 0xb8, 0xce, 0xb7, 0xce, 0xba, 0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb5], 14);
export const a_38: among[] = structArray(among, 11, [{ s_size: 12, s: s_38_0, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_38_1, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_38_2, substring_i: 0, result: 1, function: 0 }, { s_size: 16, s: s_38_3, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_38_4, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_38_5, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_38_6, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_38_7, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_38_8, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_38_9, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_38_10, substring_i: -1, result: 1, function: 0 }]);
export const s_39_0: Ptr = byteArray([0xcf, 0x80], 2);
export const s_39_1: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x80], 4);
export const s_39_2: Ptr = byteArray([0xcf, 0x80, 0xce, 0xbf, 0xce, 0xbb, 0xcf, 0x85, 0xce, 0xb4, 0xce, 0xb1, 0xcf, 0x80], 14);
export const s_39_3: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb4, 0xce, 0xb1, 0xcf, 0x80], 8);
export const s_39_4: Ptr = byteArray([0xcf, 0x87, 0xce, 0xb1, 0xce, 0xbc, 0xce, 0xb7, 0xce, 0xbb, 0xce, 0xbf, 0xce, 0xb4, 0xce, 0xb1, 0xcf, 0x80], 18);
export const s_39_5: Ptr = byteArray([0xcf, 0x84, 0xcf, 0x83, 0xce, 0xbf, 0xcf, 0x80], 8);
export const s_39_6: Ptr = byteArray([0xce, 0xba, 0xce, 0xbf, 0xcf, 0x80], 6);
export const s_39_7: Ptr = byteArray([0xcf, 0x85, 0xcf, 0x80, 0xce, 0xbf, 0xce, 0xba, 0xce, 0xbf, 0xcf, 0x80], 12);
export const s_39_8: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb5, 0xcf, 0x81, 0xce, 0xb9, 0xcf, 0x84, 0xcf, 0x81], 12);
export const s_39_9: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x81], 6);
export const s_39_10: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x81], 4);
export const s_39_11: Ptr = byteArray([0xce, 0xb2, 0xce, 0xb5, 0xcf, 0x84, 0xce, 0xb5, 0xcf, 0x81], 10);
export const s_39_12: Ptr = byteArray([0xce, 0xb3, 0xce, 0xb5, 0xcf, 0x81], 6);
export const s_39_13: Ptr = byteArray([0xce, 0xbb, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xb8, 0xce, 0xb7, 0xcf, 0x81], 12);
export const s_39_14: Ptr = byteArray([0xce, 0xba, 0xce, 0xbf, 0xcf, 0x81, 0xce, 0xbc, 0xce, 0xbf, 0xcf, 0x81], 12);
export const s_39_15: Ptr = byteArray([0xcf, 0x83], 2);
export const s_39_16: Ptr = byteArray([0xcf, 0x83, 0xce, 0xb1, 0xcf, 0x81, 0xce, 0xb1, 0xce, 0xba, 0xce, 0xb1, 0xcf, 0x84, 0xcf, 0x83], 16);
export const s_39_17: Ptr = byteArray([0xce, 0xb8, 0xcf, 0x85, 0xcf, 0x83], 6);
export const s_39_18: Ptr = byteArray([0xce, 0xb2, 0xce, 0xb1, 0xcf, 0x83], 6);
export const s_39_19: Ptr = byteArray([0xcf, 0x80, 0xce, 0xbf, 0xce, 0xbb, 0xce, 0xb9, 0xcf, 0x83], 10);
export const s_39_20: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xcf, 0x83, 0xcf, 0x84], 8);
export const s_39_21: Ptr = byteArray([0xce, 0xb4, 0xce, 0xb9, 0xce, 0xb1, 0xcf, 0x84], 8);
export const s_39_22: Ptr = byteArray([0xcf, 0x80, 0xce, 0xbb, 0xce, 0xb1, 0xcf, 0x84], 8);
export const s_39_23: Ptr = byteArray([0xcf, 0x84, 0xcf, 0x83, 0xce, 0xb1, 0xcf, 0x81, 0xce, 0xbb, 0xce, 0xb1, 0xcf, 0x84], 14);
export const s_39_24: Ptr = byteArray([0xcf, 0x84, 0xce, 0xb5, 0xcf, 0x84], 6);
export const s_39_25: Ptr = byteArray([0xcf, 0x80, 0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x81, 0xce, 0xb9, 0xcf, 0x84], 12);
export const s_39_26: Ptr = byteArray([0xcf, 0x83, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbb, 0xcf, 0x84], 10);
export const s_39_27: Ptr = byteArray([0xce, 0xb6, 0xcf, 0x89, 0xce, 0xbd, 0xcf, 0x84], 8);
export const s_39_28: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb1, 0xce, 0xb9, 0xce, 0xbd, 0xcf, 0x84], 10);
export const s_39_29: Ptr = byteArray([0xcf, 0x86], 2);
export const s_39_30: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb5, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xb1, 0xcf, 0x81, 0xcf, 0x86], 14);
export const s_39_31: Ptr = byteArray([0xce, 0xba, 0xce, 0xbf, 0xce, 0xb9, 0xce, 0xbb, 0xce, 0xb1, 0xcf, 0x81, 0xcf, 0x86], 14);
export const s_39_32: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x81, 0xcf, 0x86], 6);
export const s_39_33: Ptr = byteArray([0xce, 0xb4, 0xce, 0xb9, 0xce, 0xb1, 0xcf, 0x86], 8);
export const s_39_34: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb5, 0xcf, 0x86], 8);
export const s_39_35: Ptr = byteArray([0xcf, 0x86, 0xcf, 0x89, 0xcf, 0x84, 0xce, 0xbf, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb5, 0xcf, 0x86], 16);
export const s_39_36: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb5, 0xcf, 0x81, 0xce, 0xb7, 0xcf, 0x86], 10);
export const s_39_37: Ptr = byteArray([0xcf, 0x85, 0xcf, 0x80, 0xce, 0xb5, 0xcf, 0x81, 0xce, 0xb7, 0xcf, 0x86], 12);
export const s_39_38: Ptr = byteArray([0xcf, 0x87], 2);
export const s_39_39: Ptr = byteArray([0xcf, 0x80, 0xce, 0xbf, 0xce, 0xbb, 0xcf, 0x85, 0xce, 0xbc, 0xce, 0xb7, 0xcf, 0x87], 14);
export const s_39_40: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbc, 0xce, 0xb7, 0xcf, 0x87], 8);
export const s_39_41: Ptr = byteArray([0xce, 0xb2, 0xce, 0xb9, 0xce, 0xbf, 0xce, 0xbc, 0xce, 0xb7, 0xcf, 0x87], 12);
export const s_39_42: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb9, 0xce, 0xba, 0xcf, 0x81, 0xce, 0xbf, 0xce, 0xb2, 0xce, 0xb9, 0xce, 0xbf, 0xce, 0xbc, 0xce, 0xb7, 0xcf, 0x87], 22);
export const s_39_43: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb5, 0xce, 0xb3, 0xce, 0xbb, 0xce, 0xbf, 0xce, 0xb2, 0xce, 0xb9, 0xce, 0xbf, 0xce, 0xbc, 0xce, 0xb7, 0xcf, 0x87], 22);
export const s_39_44: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xcf, 0x80, 0xce, 0xbd, 0xce, 0xbf, 0xce, 0xb2, 0xce, 0xb9, 0xce, 0xbf, 0xce, 0xbc, 0xce, 0xb7, 0xcf, 0x87], 22);
export const s_39_45: Ptr = byteArray([0xce, 0xbb, 0xce, 0xb9, 0xcf, 0x87], 6);
export const s_39_46: Ptr = byteArray([0xcf, 0x84, 0xce, 0xb1, 0xce, 0xb2], 6);
export const s_39_47: Ptr = byteArray([0xce, 0xbd, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xb2], 8);
export const s_39_48: Ptr = byteArray([0xcf, 0x88, 0xce, 0xb7, 0xce, 0xbb, 0xce, 0xbf, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xb2], 14);
export const s_39_49: Ptr = byteArray([0xce, 0xbb, 0xce, 0xb9, 0xce, 0xb2], 6);
export const s_39_50: Ptr = byteArray([0xce, 0xba, 0xce, 0xbb, 0xce, 0xb9, 0xce, 0xb2], 8);
export const s_39_51: Ptr = byteArray([0xce, 0xbe, 0xce, 0xb7, 0xcf, 0x81, 0xce, 0xbf, 0xce, 0xba, 0xce, 0xbb, 0xce, 0xb9, 0xce, 0xb2], 16);
export const s_39_52: Ptr = byteArray([0xce, 0xb3], 2);
export const s_39_53: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbd, 0xce, 0xbf, 0xcf, 0x81, 0xce, 0xb3], 10);
export const s_39_54: Ptr = byteArray([0xce, 0xb5, 0xce, 0xbd, 0xce, 0xbf, 0xcf, 0x81, 0xce, 0xb3], 10);
export const s_39_55: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb3], 4);
export const s_39_56: Ptr = byteArray([0xcf, 0x84, 0xcf, 0x81, 0xce, 0xb1, 0xce, 0xb3], 8);
export const s_39_57: Ptr = byteArray([0xcf, 0x84, 0xcf, 0x83, 0xce, 0xb1, 0xce, 0xb3], 8);
export const s_39_58: Ptr = byteArray([0xcf, 0x84, 0xcf, 0x83, 0xce, 0xb9, 0xce, 0xb3, 0xce, 0xb3], 10);
export const s_39_59: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x84, 0xcf, 0x83, 0xce, 0xb9, 0xce, 0xb3, 0xce, 0xb3], 12);
export const s_39_60: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb8, 0xce, 0xb9, 0xce, 0xb3, 0xce, 0xb3], 10);
export const s_39_61: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb5, 0xce, 0xb3], 8);
export const s_39_62: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x80, 0xce, 0xb7, 0xce, 0xb3], 8);
export const s_39_63: Ptr = byteArray([0xcf, 0x83, 0xce, 0xb9, 0xce, 0xb3], 6);
export const s_39_64: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xce, 0xbb, 0xcf, 0x80, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xb6], 14);
export const s_39_65: Ptr = byteArray([0xce, 0xb8], 2);
export const s_39_66: Ptr = byteArray([0xce, 0xbc, 0xcf, 0x89, 0xce, 0xb1, 0xce, 0xbc, 0xce, 0xb5, 0xce, 0xb8], 12);
export const s_39_67: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb9, 0xce, 0xb8], 6);
export const s_39_68: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x80, 0xce, 0xb9, 0xce, 0xb8], 8);
export const s_39_69: Ptr = byteArray([0xce, 0xb2, 0xce, 0xb1, 0xcf, 0x83, 0xce, 0xba], 8);
export const s_39_70: Ptr = byteArray([0xce, 0xb2, 0xcf, 0x81, 0xce, 0xb1, 0xcf, 0x87, 0xcf, 0x85, 0xce, 0xba], 12);
export const s_39_71: Ptr = byteArray([0xce, 0xb4, 0xce, 0xb5, 0xce, 0xba], 6);
export const s_39_72: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb5, 0xce, 0xbb, 0xce, 0xb5, 0xce, 0xba], 10);
export const s_39_73: Ptr = byteArray([0xce, 0xb9, 0xce, 0xba], 4);
export const s_39_74: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb9, 0xce, 0xba], 8);
export const s_39_75: Ptr = byteArray([0xce, 0xb2, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbb, 0xce, 0xba], 10);
export const s_39_76: Ptr = byteArray([0xcf, 0x80, 0xce, 0xbb], 4);
export const s_39_77: Ptr = byteArray([0xce, 0xb4, 0xce, 0xb9, 0xcf, 0x80, 0xce, 0xbb], 8);
export const s_39_78: Ptr = byteArray([0xcf, 0x88, 0xcf, 0x85, 0xcf, 0x87, 0xce, 0xbf, 0xcf, 0x80, 0xce, 0xbb], 12);
export const s_39_79: Ptr = byteArray([0xce, 0xbb, 0xce, 0xb1, 0xce, 0xbf, 0xcf, 0x80, 0xce, 0xbb], 10);
export const s_39_80: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbb], 6);
export const s_39_81: Ptr = byteArray([0xce, 0xb3, 0xce, 0xb1, 0xce, 0xbb], 6);
export const s_39_82: Ptr = byteArray([0xce, 0xb2, 0xce, 0xb1, 0xce, 0xb8, 0xcf, 0x85, 0xce, 0xb3, 0xce, 0xb1, 0xce, 0xbb], 14);
export const s_39_83: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xb3, 0xce, 0xb1, 0xce, 0xbb], 14);
export const s_39_84: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbb, 0xce, 0xbf, 0xce, 0xb3, 0xce, 0xb1, 0xce, 0xbb], 12);
export const s_39_85: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb5, 0xce, 0xbb], 12);
export const s_39_86: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb5, 0xce, 0xbb], 6);
export const s_39_87: Ptr = byteArray([0xcf, 0x80, 0xce, 0xbf, 0xcf, 0x81, 0xcf, 0x84, 0xce, 0xbf, 0xce, 0xbb], 12);
export const s_39_88: Ptr = byteArray([0xce, 0xbc], 2);
export const s_39_89: Ptr = byteArray([0xce, 0xb4, 0xcf, 0x81, 0xce, 0xb1, 0xce, 0xb4, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbc], 14);
export const s_39_90: Ptr = byteArray([0xce, 0xb2, 0xcf, 0x81, 0xce, 0xb1, 0xcf, 0x87, 0xce, 0xbc], 10);
export const s_39_91: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbb, 0xce, 0xb9, 0xce, 0xb3, 0xce, 0xbf, 0xce, 0xb4, 0xce, 0xb1, 0xce, 0xbc], 16);
export const s_39_92: Ptr = byteArray([0xce, 0xbc, 0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x83, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbb, 0xce, 0xbc], 16);
export const s_39_93: Ptr = byteArray([0xce, 0xbd], 2);
export const s_39_94: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbc, 0xce, 0xb5, 0xcf, 0x81, 0xce, 0xb9, 0xce, 0xba, 0xce, 0xb1, 0xce, 0xbd], 16);
export const a_39: among[] = structArray(among, 95, [{ s_size: 2, s: s_39_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_39_1, substring_i: -1, result: 1, function: 0 }, { s_size: 14, s: s_39_2, substring_i: -2, result: 1, function: 0 }, { s_size: 8, s: s_39_3, substring_i: -3, result: 1, function: 0 }, { s_size: 18, s: s_39_4, substring_i: -4, result: 1, function: 0 }, { s_size: 8, s: s_39_5, substring_i: -5, result: 1, function: 0 }, { s_size: 6, s: s_39_6, substring_i: -6, result: 1, function: 0 }, { s_size: 12, s: s_39_7, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_39_8, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_39_9, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_39_10, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_39_11, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_39_12, substring_i: -2, result: 1, function: 0 }, { s_size: 12, s: s_39_13, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_39_14, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_39_15, substring_i: 0, result: 1, function: 0 }, { s_size: 16, s: s_39_16, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_39_17, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_39_18, substring_i: -3, result: 1, function: 0 }, { s_size: 10, s: s_39_19, substring_i: -4, result: 1, function: 0 }, { s_size: 8, s: s_39_20, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_39_21, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_39_22, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_39_23, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_39_24, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_39_25, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_39_26, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_39_27, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_39_28, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_39_29, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_39_30, substring_i: -1, result: 1, function: 0 }, { s_size: 14, s: s_39_31, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_39_32, substring_i: -3, result: 1, function: 0 }, { s_size: 8, s: s_39_33, substring_i: -4, result: 1, function: 0 }, { s_size: 8, s: s_39_34, substring_i: -5, result: 1, function: 0 }, { s_size: 16, s: s_39_35, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_39_36, substring_i: -7, result: 1, function: 0 }, { s_size: 12, s: s_39_37, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_39_38, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_39_39, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_39_40, substring_i: -2, result: 1, function: 0 }, { s_size: 12, s: s_39_41, substring_i: -3, result: 1, function: 0 }, { s_size: 22, s: s_39_42, substring_i: -1, result: 1, function: 0 }, { s_size: 22, s: s_39_43, substring_i: -2, result: 1, function: 0 }, { s_size: 22, s: s_39_44, substring_i: -3, result: 1, function: 0 }, { s_size: 6, s: s_39_45, substring_i: -7, result: 1, function: 0 }, { s_size: 6, s: s_39_46, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_39_47, substring_i: -1, result: 1, function: 0 }, { s_size: 14, s: s_39_48, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_39_49, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_39_50, substring_i: -1, result: 1, function: 0 }, { s_size: 16, s: s_39_51, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_39_52, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_39_53, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_39_54, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_39_55, substring_i: -3, result: 1, function: 0 }, { s_size: 8, s: s_39_56, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_39_57, substring_i: -2, result: 1, function: 0 }, { s_size: 10, s: s_39_58, substring_i: -6, result: 1, function: 0 }, { s_size: 12, s: s_39_59, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_39_60, substring_i: -8, result: 1, function: 0 }, { s_size: 8, s: s_39_61, substring_i: -9, result: 1, function: 0 }, { s_size: 8, s: s_39_62, substring_i: -10, result: 1, function: 0 }, { s_size: 6, s: s_39_63, substring_i: -11, result: 1, function: 0 }, { s_size: 14, s: s_39_64, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_39_65, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_39_66, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_39_67, substring_i: -2, result: 1, function: 0 }, { s_size: 8, s: s_39_68, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_39_69, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_39_70, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_39_71, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_39_72, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_39_73, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_39_74, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_39_75, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_39_76, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_39_77, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_39_78, substring_i: -2, result: 1, function: 0 }, { s_size: 10, s: s_39_79, substring_i: -3, result: 1, function: 0 }, { s_size: 6, s: s_39_80, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_39_81, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_39_82, substring_i: -1, result: 1, function: 0 }, { s_size: 14, s: s_39_83, substring_i: -2, result: 1, function: 0 }, { s_size: 12, s: s_39_84, substring_i: -3, result: 1, function: 0 }, { s_size: 12, s: s_39_85, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_39_86, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_39_87, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_39_88, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_39_89, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_39_90, substring_i: -2, result: 1, function: 0 }, { s_size: 16, s: s_39_91, substring_i: -3, result: 1, function: 0 }, { s_size: 16, s: s_39_92, substring_i: -4, result: 1, function: 0 }, { s_size: 2, s: s_39_93, substring_i: 0, result: 1, function: 0 }, { s_size: 16, s: s_39_94, substring_i: -1, result: 1, function: 0 }]);
export const s_40_0: Ptr = byteArray([0xcf, 0x80, 0xcf, 0x85, 0xcf, 0x81], 6);
export const s_40_1: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x85, 0xcf, 0x81], 6);
export const s_40_2: Ptr = byteArray([0xcf, 0x87, 0xcf, 0x89, 0xcf, 0x81], 6);
export const s_40_3: Ptr = byteArray([0xce, 0xb2, 0xce, 0xb1, 0xcf, 0x81], 6);
export const s_40_4: Ptr = byteArray([0xce, 0xb2, 0xcf, 0x81], 4);
export const s_40_5: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb9, 0xcf, 0x81], 6);
export const s_40_6: Ptr = byteArray([0xcf, 0x86, 0xce, 0xbf, 0xcf, 0x81], 6);
export const s_40_7: Ptr = byteArray([0xce, 0xbd, 0xce, 0xb5, 0xcf, 0x84], 6);
export const s_40_8: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x87], 4);
export const s_40_9: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x85, 0xce, 0xbd, 0xce, 0xb4], 8);
export const s_40_10: Ptr = byteArray([0xce, 0xb5, 0xce, 0xbd, 0xce, 0xb4], 6);
export const s_40_11: Ptr = byteArray([0xce, 0xbf, 0xce, 0xb4], 4);
export const s_40_12: Ptr = byteArray([0xcf, 0x85, 0xcf, 0x80, 0xce, 0xb5, 0xcf, 0x81, 0xce, 0xb8], 10);
export const s_40_13: Ptr = byteArray([0xcf, 0x83, 0xce, 0xb8], 4);
export const s_40_14: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x85, 0xce, 0xb8], 6);
export const s_40_15: Ptr = byteArray([0xcf, 0x81, 0xce, 0xb1, 0xce, 0xb8], 6);
export const s_40_16: Ptr = byteArray([0xcf, 0x84, 0xce, 0xb1, 0xce, 0xb8], 6);
export const s_40_17: Ptr = byteArray([0xce, 0xb4, 0xce, 0xb9, 0xce, 0xb1, 0xce, 0xb8], 8);
export const s_40_18: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xce, 0xb8], 6);
export const s_40_19: Ptr = byteArray([0xcf, 0x84, 0xce, 0xb9, 0xce, 0xb8], 6);
export const s_40_20: Ptr = byteArray([0xce, 0xb5, 0xce, 0xba, 0xce, 0xb8], 6);
export const s_40_21: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x85, 0xce, 0xbd, 0xce, 0xb8], 8);
export const s_40_22: Ptr = byteArray([0xce, 0xb5, 0xce, 0xbd, 0xce, 0xb8], 6);
export const s_40_23: Ptr = byteArray([0xcf, 0x81, 0xce, 0xbf, 0xce, 0xb8], 6);
export const s_40_24: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x81, 0xce, 0xba], 6);
export const s_40_25: Ptr = byteArray([0xcf, 0x89, 0xcf, 0x86, 0xce, 0xb5, 0xce, 0xbb], 8);
export const s_40_26: Ptr = byteArray([0xce, 0xb2, 0xce, 0xbf, 0xce, 0xbb], 6);
export const s_40_27: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x85, 0xce, 0xbd], 6);
export const s_40_28: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb9, 0xce, 0xbd], 6);
export const s_40_29: Ptr = byteArray([0xcf, 0x80, 0xce, 0xbf, 0xce, 0xbd], 6);
export const s_40_30: Ptr = byteArray([0xcf, 0x81, 0xce, 0xbf, 0xce, 0xbd], 6);
export const a_40: among[] = structArray(among, 31, [{ s_size: 6, s: s_40_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_40_1, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_40_2, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_40_3, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_40_4, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_40_5, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_40_6, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_40_7, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_40_8, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_40_9, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_40_10, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_40_11, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_40_12, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_40_13, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_40_14, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_40_15, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_40_16, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_40_17, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_40_18, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_40_19, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_40_20, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_40_21, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_40_22, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_40_23, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_40_24, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_40_25, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_40_26, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_40_27, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_40_28, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_40_29, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_40_30, substring_i: 0, result: 1, function: 0 }]);
export const s_41_0: Ptr = byteArray([0xcf, 0x83, 0xce, 0xb5, 0xcf, 0x81, 0xcf, 0x80], 8);
export const s_41_1: Ptr = byteArray([0xce, 0xba, 0xce, 0xbf, 0xcf, 0x80], 6);
export const s_41_2: Ptr = byteArray([0xce, 0xb8, 0xce, 0xb1, 0xcf, 0x81, 0xcf, 0x81], 8);
export const s_41_3: Ptr = byteArray([0xce, 0xbd, 0xcf, 0x84, 0xcf, 0x81], 6);
export const s_41_4: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb2, 0xce, 0xb1, 0xcf, 0x81], 8);
export const s_41_5: Ptr = byteArray([0xce, 0xb5, 0xce, 0xbd, 0xce, 0xb1, 0xcf, 0x81], 8);
export const s_41_6: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb2, 0xcf, 0x81], 6);
export const s_41_7: Ptr = byteArray([0xce, 0xbc, 0xcf, 0x80, 0xce, 0xbf, 0xcf, 0x81], 8);
export const s_41_8: Ptr = byteArray([0xcf, 0x85], 2);
export const s_41_9: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x85, 0xcf, 0x81, 0xcf, 0x86], 8);
export const s_41_10: Ptr = byteArray([0xce, 0xbd, 0xce, 0xb9, 0xcf, 0x86], 6);
export const s_41_11: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb1, 0xce, 0xb3], 6);
export const s_41_12: Ptr = byteArray([0xce, 0xb4], 2);
export const s_41_13: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb4], 4);
export const s_41_14: Ptr = byteArray([0xce, 0xb8], 2);
export const s_41_15: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb8], 4);
export const s_41_16: Ptr = byteArray([0xcf, 0x83, 0xce, 0xba], 4);
export const s_41_17: Ptr = byteArray([0xcf, 0x84, 0xce, 0xbf, 0xce, 0xba], 6);
export const s_41_18: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x80, 0xce, 0xbb], 6);
export const s_41_19: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb1, 0xcf, 0x81, 0xce, 0xb1, 0xce, 0xba, 0xce, 0xb1, 0xce, 0xbb], 14);
export const s_41_20: Ptr = byteArray([0xcf, 0x83, 0xce, 0xba, 0xce, 0xb5, 0xce, 0xbb], 8);
export const s_41_21: Ptr = byteArray([0xce, 0xb5, 0xce, 0xbc], 4);
export const s_41_22: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbd], 4);
export const s_41_23: Ptr = byteArray([0xce, 0xb2, 0xce, 0xb5, 0xce, 0xbd], 6);
export const s_41_24: Ptr = byteArray([0xce, 0xb2, 0xce, 0xb1, 0xcf, 0x81, 0xce, 0xbf, 0xce, 0xbd], 10);
export const a_41: among[] = structArray(among, 25, [{ s_size: 8, s: s_41_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_41_1, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_41_2, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_41_3, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_41_4, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_41_5, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_41_6, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_41_7, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_41_8, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_41_9, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_41_10, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_41_11, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_41_12, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_41_13, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_41_14, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_41_15, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_41_16, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_41_17, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_41_18, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_41_19, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_41_20, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_41_21, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_41_22, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_41_23, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_41_24, substring_i: 0, result: 1, function: 0 }]);
export const s_42_0: Ptr = byteArray([0xcf, 0x89, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xb1, 0xcf, 0x83], 10);
export const s_42_1: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xb1, 0xcf, 0x83], 10);
export const a_42: among[] = structArray(among, 2, [{ s_size: 10, s: s_42_0, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_42_1, substring_i: 0, result: 1, function: 0 }]);
export const s_43_0: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbc, 0xce, 0xb1, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb5], 12);
export const s_43_1: Ptr = byteArray([0xce, 0xb9, 0xce, 0xbf, 0xce, 0xbc, 0xce, 0xb1, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb5], 14);
export const a_43: among[] = structArray(among, 2, [{ s_size: 12, s: s_43_0, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_43_1, substring_i: -1, result: 1, function: 0 }]);
export const s_44_0: Ptr = byteArray([0xcf, 0x80], 2);
export const s_44_1: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x80], 4);
export const s_44_2: Ptr = byteArray([0xce, 0xb1, 0xce, 0xba, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xb1, 0xcf, 0x80], 12);
export const s_44_3: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x85, 0xce, 0xbc, 0xcf, 0x80], 8);
export const s_44_4: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x83, 0xcf, 0x85, 0xce, 0xbc, 0xcf, 0x80], 10);
export const s_44_5: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbc, 0xce, 0xb5, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xbc, 0xcf, 0x86], 14);
export const a_44: among[] = structArray(among, 6, [{ s_size: 2, s: s_44_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_44_1, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_44_2, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_44_3, substring_i: -3, result: 1, function: 0 }, { s_size: 10, s: s_44_4, substring_i: -1, result: 1, function: 0 }, { s_size: 14, s: s_44_5, substring_i: 0, result: 1, function: 0 }]);
export const s_45_0: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x81], 4);
export const s_45_1: Ptr = byteArray([0xce, 0xbd, 0xce, 0xb9, 0xcf, 0x83], 6);
export const s_45_2: Ptr = byteArray([0xce, 0xb6], 2);
export const s_45_3: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbb], 4);
export const s_45_4: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb1, 0xcf, 0x81, 0xce, 0xb1, 0xce, 0xba, 0xce, 0xb1, 0xce, 0xbb], 14);
export const s_45_5: Ptr = byteArray([0xce, 0xb5, 0xce, 0xba, 0xcf, 0x84, 0xce, 0xb5, 0xce, 0xbb], 10);
export const s_45_6: Ptr = byteArray([0xce, 0xbc], 2);
export const s_45_7: Ptr = byteArray([0xce, 0xbe], 2);
export const s_45_8: Ptr = byteArray([0xcf, 0x80, 0xcf, 0x81, 0xce, 0xbf], 6);
export const a_45: among[] = structArray(among, 9, [{ s_size: 4, s: s_45_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_45_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_45_2, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_45_3, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_45_4, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_45_5, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_45_6, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_45_7, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_45_8, substring_i: 0, result: 1, function: 0 }]);
export const s_46_0: Ptr = byteArray([0xce, 0xb7, 0xce, 0xb8, 0xce, 0xb7, 0xce, 0xba, 0xce, 0xb5, 0xcf, 0x83], 12);
export const s_46_1: Ptr = byteArray([0xce, 0xb7, 0xce, 0xb8, 0xce, 0xb7, 0xce, 0xba, 0xce, 0xb1], 10);
export const s_46_2: Ptr = byteArray([0xce, 0xb7, 0xce, 0xb8, 0xce, 0xb7, 0xce, 0xba, 0xce, 0xb5], 10);
export const a_46: among[] = structArray(among, 3, [{ s_size: 12, s: s_46_0, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_46_1, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_46_2, substring_i: 0, result: 1, function: 0 }]);
export const s_47_0: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x86], 4);
export const s_47_1: Ptr = byteArray([0xce, 0xbd, 0xce, 0xb1, 0xcf, 0x81, 0xce, 0xb8], 8);
export const s_47_2: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb9, 0xce, 0xb8], 6);
export const s_47_3: Ptr = byteArray([0xce, 0xbf, 0xce, 0xb8], 4);
export const s_47_4: Ptr = byteArray([0xcf, 0x83, 0xce, 0xba, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbb], 10);
export const s_47_5: Ptr = byteArray([0xcf, 0x83, 0xce, 0xba, 0xcf, 0x89, 0xce, 0xbb], 8);
export const a_47: among[] = structArray(among, 6, [{ s_size: 4, s: s_47_0, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_47_1, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_47_2, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_47_3, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_47_4, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_47_5, substring_i: 0, result: 1, function: 0 }]);
export const s_48_0: Ptr = byteArray([0xce, 0xb8], 2);
export const s_48_1: Ptr = byteArray([0xcf, 0x80, 0xcf, 0x81, 0xce, 0xbf, 0xcf, 0x83, 0xce, 0xb8], 10);
export const s_48_2: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb1, 0xcf, 0x81, 0xce, 0xb1, 0xce, 0xba, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xb8], 18);
export const s_48_3: Ptr = byteArray([0xce, 0xb4, 0xce, 0xb9, 0xce, 0xb1, 0xce, 0xb8], 8);
export const s_48_4: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x85, 0xce, 0xbd, 0xce, 0xb8], 8);
export const a_48: among[] = structArray(among, 5, [{ s_size: 2, s: s_48_0, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_48_1, substring_i: -1, result: 1, function: 0 }, { s_size: 18, s: s_48_2, substring_i: -2, result: 1, function: 0 }, { s_size: 8, s: s_48_3, substring_i: -3, result: 1, function: 0 }, { s_size: 8, s: s_48_4, substring_i: -4, result: 1, function: 0 }]);
export const s_49_0: Ptr = byteArray([0xce, 0xb7, 0xce, 0xba, 0xce, 0xb5, 0xcf, 0x83], 8);
export const s_49_1: Ptr = byteArray([0xce, 0xb7, 0xce, 0xba, 0xce, 0xb1], 6);
export const s_49_2: Ptr = byteArray([0xce, 0xb7, 0xce, 0xba, 0xce, 0xb5], 6);
export const a_49: among[] = structArray(among, 3, [{ s_size: 8, s: s_49_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_49_1, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_49_2, substring_i: 0, result: 1, function: 0 }]);
export const s_50_0: Ptr = byteArray([0xce, 0xb2, 0xce, 0xbb, 0xce, 0xb5, 0xcf, 0x80], 8);
export const s_50_1: Ptr = byteArray([0xcf, 0x80, 0xce, 0xbf, 0xce, 0xb4, 0xce, 0xb1, 0xcf, 0x81], 10);
export const s_50_2: Ptr = byteArray([0xcf, 0x80, 0xcf, 0x81, 0xcf, 0x89, 0xcf, 0x84], 8);
export const s_50_3: Ptr = byteArray([0xce, 0xba, 0xcf, 0x85, 0xce, 0xbc, 0xce, 0xb1, 0xcf, 0x84], 10);
export const s_50_4: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb1, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xb1, 0xcf, 0x87], 12);
export const s_50_5: Ptr = byteArray([0xce, 0xbb, 0xce, 0xb1, 0xcf, 0x87], 6);
export const s_50_6: Ptr = byteArray([0xcf, 0x86, 0xce, 0xb1, 0xce, 0xb3], 6);
export const s_50_7: Ptr = byteArray([0xce, 0xbb, 0xce, 0xb7, 0xce, 0xb3], 6);
export const s_50_8: Ptr = byteArray([0xcf, 0x86, 0xcf, 0x81, 0xcf, 0x85, 0xce, 0xb4], 8);
export const s_50_9: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb1, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xb9, 0xce, 0xbb], 12);
export const s_50_10: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb1, 0xce, 0xbb, 0xce, 0xbb], 8);
export const s_50_11: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbc], 4);
export const a_50: among[] = structArray(among, 12, [{ s_size: 8, s: s_50_0, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_50_1, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_50_2, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_50_3, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_50_4, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_50_5, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_50_6, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_50_7, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_50_8, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_50_9, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_50_10, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_50_11, substring_i: 0, result: 1, function: 0 }]);
export const s_51_0: Ptr = byteArray([0xce, 0xb5, 0xce, 0xba, 0xce, 0xbb, 0xce, 0xb9, 0xcf, 0x80], 10);
export const s_51_1: Ptr = byteArray([0xcf, 0x81], 2);
export const s_51_2: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb1, 0xcf, 0x81, 0xcf, 0x81], 10);
export const s_51_3: Ptr = byteArray([0xce, 0xb5, 0xce, 0xbd, 0xce, 0xb4, 0xce, 0xb9, 0xce, 0xb1, 0xcf, 0x86, 0xce, 0xb5, 0xcf, 0x81], 16);
export const s_51_4: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb1, 0xcf, 0x84], 6);
export const s_51_5: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xce, 0xb8, 0xce, 0xb1, 0xcf, 0x81, 0xce, 0xb5, 0xcf, 0x85], 14);
export const s_51_6: Ptr = byteArray([0xce, 0xb4, 0xce, 0xb5, 0xcf, 0x85, 0xcf, 0x84, 0xce, 0xb5, 0xcf, 0x81, 0xce, 0xb5, 0xcf, 0x85], 16);
export const s_51_7: Ptr = byteArray([0xce, 0xbb, 0xce, 0xb5, 0xcf, 0x87], 6);
export const s_51_8: Ptr = byteArray([0xcf, 0x84, 0xcf, 0x83, 0xce, 0xb1], 6);
export const s_51_9: Ptr = byteArray([0xcf, 0x87, 0xce, 0xb1, 0xce, 0xb4], 6);
export const s_51_10: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb5, 0xce, 0xb4], 6);
export const s_51_11: Ptr = byteArray([0xce, 0xbb, 0xce, 0xb1, 0xce, 0xbc, 0xcf, 0x80, 0xce, 0xb9, 0xce, 0xb4], 12);
export const s_51_12: Ptr = byteArray([0xce, 0xb4, 0xce, 0xb5], 4);
export const s_51_13: Ptr = byteArray([0xcf, 0x80, 0xce, 0xbb, 0xce, 0xb5], 6);
export const s_51_14: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb5, 0xcf, 0x83, 0xce, 0xb1, 0xce, 0xb6], 10);
export const s_51_15: Ptr = byteArray([0xce, 0xb4, 0xce, 0xb5, 0xcf, 0x83, 0xcf, 0x80, 0xce, 0xbf, 0xce, 0xb6], 12);
export const s_51_16: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb9, 0xce, 0xb8], 6);
export const s_51_17: Ptr = byteArray([0xcf, 0x86, 0xce, 0xb1, 0xcf, 0x81, 0xce, 0xbc, 0xce, 0xb1, 0xce, 0xba], 12);
export const s_51_18: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb3, 0xce, 0xba], 6);
export const s_51_19: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbd, 0xce, 0xb7, 0xce, 0xba], 8);
export const s_51_20: Ptr = byteArray([0xce, 0xbb], 2);
export const s_51_21: Ptr = byteArray([0xce, 0xbc], 2);
export const s_51_22: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbc], 4);
export const s_51_23: Ptr = byteArray([0xce, 0xb2, 0xcf, 0x81, 0xce, 0xbf, 0xce, 0xbc], 8);
export const s_51_24: Ptr = byteArray([0xcf, 0x85, 0xcf, 0x80, 0xce, 0xbf, 0xcf, 0x84, 0xce, 0xb5, 0xce, 0xb9, 0xce, 0xbd], 14);
export const a_51: among[] = structArray(among, 25, [{ s_size: 10, s: s_51_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_51_1, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_51_2, substring_i: -1, result: 1, function: 0 }, { s_size: 16, s: s_51_3, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_51_4, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_51_5, substring_i: 0, result: 1, function: 0 }, { s_size: 16, s: s_51_6, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_51_7, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_51_8, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_51_9, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_51_10, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_51_11, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_51_12, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_51_13, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_51_14, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_51_15, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_51_16, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_51_17, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_51_18, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_51_19, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_51_20, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_51_21, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_51_22, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_51_23, substring_i: -2, result: 1, function: 0 }, { s_size: 14, s: s_51_24, substring_i: 0, result: 1, function: 0 }]);
export const s_52_0: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x83, 0xce, 0xb5, 0xcf, 0x83], 10);
export const s_52_1: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x83, 0xce, 0xb1], 8);
export const s_52_2: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x83, 0xce, 0xb5], 8);
export const a_52: among[] = structArray(among, 3, [{ s_size: 10, s: s_52_0, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_52_1, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_52_2, substring_i: 0, result: 1, function: 0 }]);
export const s_53_0: Ptr = byteArray([0xcf, 0x81, 0xcf, 0x80], 4);
export const s_53_1: Ptr = byteArray([0xcf, 0x80, 0xcf, 0x81], 4);
export const s_53_2: Ptr = byteArray([0xcf, 0x86, 0xcf, 0x81], 4);
export const s_53_3: Ptr = byteArray([0xcf, 0x87, 0xce, 0xbf, 0xcf, 0x81, 0xcf, 0x84], 8);
export const s_53_4: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x86], 4);
export const s_53_5: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x86], 4);
export const s_53_6: Ptr = byteArray([0xcf, 0x88, 0xce, 0xbf, 0xcf, 0x86], 6);
export const s_53_7: Ptr = byteArray([0xce, 0xbb, 0xce, 0xbf, 0xcf, 0x87], 6);
export const s_53_8: Ptr = byteArray([0xce, 0xbd, 0xce, 0xb1, 0xcf, 0x85, 0xce, 0xbb, 0xce, 0xbf, 0xcf, 0x87], 12);
export const s_53_9: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb5, 0xce, 0xbb], 6);
export const s_53_10: Ptr = byteArray([0xce, 0xbb, 0xce, 0xbb], 4);
export const s_53_11: Ptr = byteArray([0xcf, 0x83, 0xce, 0xbc, 0xce, 0xb7, 0xce, 0xbd], 8);
export const a_53: among[] = structArray(among, 12, [{ s_size: 4, s: s_53_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_53_1, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_53_2, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_53_3, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_53_4, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_53_5, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_53_6, substring_i: -1, result: -1, function: 0 }, { s_size: 6, s: s_53_7, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_53_8, substring_i: -1, result: -1, function: 0 }, { s_size: 6, s: s_53_9, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_53_10, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_53_11, substring_i: 0, result: 1, function: 0 }]);
export const s_54_0: Ptr = byteArray([0xcf, 0x80], 2);
export const s_54_1: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x83, 0xcf, 0x80], 6);
export const s_54_2: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbd, 0xcf, 0x85, 0xcf, 0x80], 8);
export const s_54_3: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x81, 0xcf, 0x84, 0xce, 0xb9, 0xcf, 0x80], 10);
export const s_54_4: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb5, 0xce, 0xb9, 0xcf, 0x80], 8);
export const s_54_5: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x85, 0xce, 0xbc, 0xcf, 0x80], 8);
export const s_54_6: Ptr = byteArray([0xcf, 0x80, 0xcf, 0x81, 0xce, 0xbf, 0xcf, 0x83, 0xcf, 0x89, 0xcf, 0x80, 0xce, 0xbf, 0xcf, 0x80], 16);
export const s_54_7: Ptr = byteArray([0xcf, 0x83, 0xce, 0xb9, 0xce, 0xb4, 0xce, 0xb7, 0xcf, 0x81, 0xce, 0xbf, 0xcf, 0x80], 14);
export const s_54_8: Ptr = byteArray([0xce, 0xb4, 0xcf, 0x81, 0xce, 0xbf, 0xcf, 0x83, 0xce, 0xbf, 0xcf, 0x80], 12);
export const s_54_9: Ptr = byteArray([0xce, 0xbd, 0xce, 0xb5, 0xce, 0xbf, 0xcf, 0x80], 8);
export const s_54_10: Ptr = byteArray([0xce, 0xba, 0xcf, 0x81, 0xce, 0xbf, 0xce, 0xba, 0xce, 0xb1, 0xce, 0xbb, 0xce, 0xbf, 0xcf, 0x80], 16);
export const s_54_11: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbb, 0xce, 0xbf, 0xcf, 0x80], 8);
export const s_54_12: Ptr = byteArray([0xcf, 0x81], 2);
export const s_54_13: Ptr = byteArray([0xcf, 0x84, 0xcf, 0x81], 4);
export const s_54_14: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x81], 6);
export const s_54_15: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x83, 0xcf, 0x80, 0xce, 0xb1, 0xcf, 0x81], 10);
export const s_54_16: Ptr = byteArray([0xcf, 0x87, 0xce, 0xb1, 0xcf, 0x81], 6);
export const s_54_17: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x87, 0xce, 0xb1, 0xcf, 0x81], 8);
export const s_54_18: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x80, 0xce, 0xb5, 0xcf, 0x81], 8);
export const s_54_19: Ptr = byteArray([0xcf, 0x84], 2);
export const s_54_20: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbd, 0xcf, 0x85, 0xcf, 0x83, 0xcf, 0x84], 10);
export const s_54_21: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb2, 0xce, 0xb1, 0xcf, 0x83, 0xcf, 0x84], 10);
export const s_54_22: Ptr = byteArray([0xcf, 0x80, 0xcf, 0x81, 0xce, 0xbf, 0xcf, 0x83, 0xcf, 0x84], 10);
export const s_54_23: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb9, 0xce, 0xbc, 0xce, 0xbf, 0xcf, 0x83, 0xcf, 0x84], 12);
export const s_54_24: Ptr = byteArray([0xce, 0xb4, 0xce, 0xb9, 0xce, 0xb1, 0xcf, 0x84], 8);
export const s_54_25: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x80, 0xce, 0xb9, 0xcf, 0x84], 8);
export const s_54_26: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x85, 0xce, 0xbd, 0xcf, 0x84], 8);
export const s_54_27: Ptr = byteArray([0xcf, 0x85, 0xcf, 0x80, 0xce, 0xbf, 0xcf, 0x84], 8);
export const s_54_28: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x80, 0xce, 0xbf, 0xcf, 0x84], 8);
export const s_54_29: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbc, 0xce, 0xbf, 0xcf, 0x84], 8);
export const s_54_30: Ptr = byteArray([0xce, 0xbd, 0xce, 0xbf, 0xce, 0xbc, 0xce, 0xbf, 0xcf, 0x84], 10);
export const s_54_31: Ptr = byteArray([0xce, 0xbd, 0xce, 0xb1, 0xcf, 0x85], 6);
export const s_54_32: Ptr = byteArray([0xcf, 0x80, 0xce, 0xbf, 0xce, 0xbb, 0xcf, 0x85, 0xcf, 0x86], 10);
export const s_54_33: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x86], 4);
export const s_54_34: Ptr = byteArray([0xce, 0xbe, 0xce, 0xb5, 0xcf, 0x86], 6);
export const s_54_35: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb4, 0xce, 0xb7, 0xcf, 0x86], 8);
export const s_54_36: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb1, 0xce, 0xbc, 0xcf, 0x86], 8);
export const s_54_37: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbc, 0xce, 0xb1, 0xce, 0xbb, 0xce, 0xbb, 0xce, 0xb9], 12);
export const s_54_38: Ptr = byteArray([0xce, 0xbb], 2);
export const s_54_39: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbc, 0xce, 0xb1, 0xce, 0xbb], 8);
export const s_54_40: Ptr = byteArray([0xce, 0xbc], 2);
export const s_54_41: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbb, 0xce, 0xb1, 0xce, 0xbc], 10);
export const s_54_42: Ptr = byteArray([0xce, 0xb5, 0xce, 0xbd], 4);
export const s_54_43: Ptr = byteArray([0xce, 0xb4, 0xce, 0xb5, 0xcf, 0x81, 0xce, 0xb2, 0xce, 0xb5, 0xce, 0xbd], 12);
export const a_54: among[] = structArray(among, 44, [{ s_size: 2, s: s_54_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_54_1, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_54_2, substring_i: -2, result: 1, function: 0 }, { s_size: 10, s: s_54_3, substring_i: -3, result: 1, function: 0 }, { s_size: 8, s: s_54_4, substring_i: -4, result: 1, function: 0 }, { s_size: 8, s: s_54_5, substring_i: -5, result: 1, function: 0 }, { s_size: 16, s: s_54_6, substring_i: -6, result: 1, function: 0 }, { s_size: 14, s: s_54_7, substring_i: -7, result: 1, function: 0 }, { s_size: 12, s: s_54_8, substring_i: -8, result: 1, function: 0 }, { s_size: 8, s: s_54_9, substring_i: -9, result: 1, function: 0 }, { s_size: 16, s: s_54_10, substring_i: -10, result: 1, function: 0 }, { s_size: 8, s: s_54_11, substring_i: -11, result: 1, function: 0 }, { s_size: 2, s: s_54_12, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_54_13, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_54_14, substring_i: -2, result: 1, function: 0 }, { s_size: 10, s: s_54_15, substring_i: -3, result: 1, function: 0 }, { s_size: 6, s: s_54_16, substring_i: -4, result: 1, function: 0 }, { s_size: 8, s: s_54_17, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_54_18, substring_i: -6, result: 1, function: 0 }, { s_size: 2, s: s_54_19, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_54_20, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_54_21, substring_i: -2, result: 1, function: 0 }, { s_size: 10, s: s_54_22, substring_i: -3, result: 1, function: 0 }, { s_size: 12, s: s_54_23, substring_i: -4, result: 1, function: 0 }, { s_size: 8, s: s_54_24, substring_i: -5, result: 1, function: 0 }, { s_size: 8, s: s_54_25, substring_i: -6, result: 1, function: 0 }, { s_size: 8, s: s_54_26, substring_i: -7, result: 1, function: 0 }, { s_size: 8, s: s_54_27, substring_i: -8, result: 1, function: 0 }, { s_size: 8, s: s_54_28, substring_i: -9, result: 1, function: 0 }, { s_size: 8, s: s_54_29, substring_i: -10, result: 1, function: 0 }, { s_size: 10, s: s_54_30, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_54_31, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_54_32, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_54_33, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_54_34, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_54_35, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_54_36, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_54_37, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_54_38, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_54_39, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_54_40, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_54_41, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_54_42, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_54_43, substring_i: -1, result: 1, function: 0 }]);
export const s_55_0: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb3, 0xce, 0xb5, 0xcf, 0x83], 8);
export const s_55_1: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb3, 0xce, 0xb1], 6);
export const s_55_2: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb3, 0xce, 0xb5], 6);
export const a_55: among[] = structArray(among, 3, [{ s_size: 8, s: s_55_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_55_1, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_55_2, substring_i: 0, result: 1, function: 0 }]);
export const s_56_0: Ptr = byteArray([0xce, 0xb7, 0xcf, 0x83, 0xce, 0xbf, 0xcf, 0x85], 8);
export const s_56_1: Ptr = byteArray([0xce, 0xb7, 0xcf, 0x83, 0xce, 0xb1], 6);
export const s_56_2: Ptr = byteArray([0xce, 0xb7, 0xcf, 0x83, 0xce, 0xb5], 6);
export const a_56: among[] = structArray(among, 3, [{ s_size: 8, s: s_56_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_56_1, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_56_2, substring_i: 0, result: 1, function: 0 }]);
export const s_57_0: Ptr = byteArray([0xce, 0xbd], 2);
export const s_57_1: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x80, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xbd], 10);
export const s_57_2: Ptr = byteArray([0xce, 0xb4, 0xcf, 0x89, 0xce, 0xb4, 0xce, 0xb5, 0xce, 0xba, 0xce, 0xb1, 0xce, 0xbd], 14);
export const s_57_3: Ptr = byteArray([0xcf, 0x87, 0xce, 0xb5, 0xcf, 0x81, 0xcf, 0x83, 0xce, 0xbf, 0xce, 0xbd], 12);
export const s_57_4: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb5, 0xce, 0xb3, 0xce, 0xb1, 0xce, 0xbb, 0xce, 0xbf, 0xce, 0xbd], 14);
export const s_57_5: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x81, 0xce, 0xb7, 0xce, 0xbc, 0xce, 0xbf, 0xce, 0xbd], 12);
export const a_57: among[] = structArray(among, 6, [{ s_size: 2, s: s_57_0, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_57_1, substring_i: -1, result: 1, function: 0 }, { s_size: 14, s: s_57_2, substring_i: -2, result: 1, function: 0 }, { s_size: 12, s: s_57_3, substring_i: -3, result: 1, function: 0 }, { s_size: 14, s: s_57_4, substring_i: -4, result: 1, function: 0 }, { s_size: 12, s: s_57_5, substring_i: -5, result: 1, function: 0 }]);
export const s_58_0: Ptr = byteArray([0xcf, 0x87, 0xcf, 0x81], 4);
export const s_58_1: Ptr = byteArray([0xce, 0xb4, 0xcf, 0x85, 0xcf, 0x83, 0xcf, 0x87, 0xcf, 0x81], 10);
export const s_58_2: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x85, 0xcf, 0x87, 0xcf, 0x81], 8);
export const s_58_3: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x87, 0xcf, 0x81], 6);
export const s_58_4: Ptr = byteArray([0xce, 0xba, 0xce, 0xbf, 0xce, 0xb9, 0xce, 0xbd, 0xce, 0xbf, 0xcf, 0x87, 0xcf, 0x81], 14);
export const s_58_5: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb1, 0xce, 0xbb, 0xce, 0xb9, 0xce, 0xbc, 0xcf, 0x88], 12);
export const s_58_6: Ptr = byteArray([0xcf, 0x83, 0xce, 0xb2], 4);
export const s_58_7: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x83, 0xce, 0xb2], 6);
export const s_58_8: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x80, 0xce, 0xbb], 6);
export const s_58_9: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb5, 0xce, 0xb9, 0xce, 0xbc, 0xce, 0xbd], 10);
export const a_58: among[] = structArray(among, 10, [{ s_size: 4, s: s_58_0, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_58_1, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_58_2, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_58_3, substring_i: -3, result: 1, function: 0 }, { s_size: 14, s: s_58_4, substring_i: -4, result: 1, function: 0 }, { s_size: 12, s: s_58_5, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_58_6, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_58_7, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_58_8, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_58_9, substring_i: 0, result: 1, function: 0 }]);
export const s_59_0: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd, 0xce, 0xb5], 8);
export const s_59_1: Ptr = byteArray([0xce, 0xb7, 0xcf, 0x83, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd, 0xce, 0xb5], 12);
export const s_59_2: Ptr = byteArray([0xce, 0xb7, 0xce, 0xb8, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd, 0xce, 0xb5], 12);
export const a_59: among[] = structArray(among, 3, [{ s_size: 8, s: s_59_0, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_59_1, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_59_2, substring_i: -2, result: 1, function: 0 }]);
export const s_60_0: Ptr = byteArray([0xcf, 0x81], 2);
export const s_60_1: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x84, 0xcf, 0x81, 0xce, 0xb1, 0xce, 0xb2, 0xce, 0xbf, 0xce, 0xbc, 0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x84, 0xcf, 0x83], 22);
export const s_60_2: Ptr = byteArray([0xce, 0xba, 0xce, 0xb1, 0xce, 0xba, 0xce, 0xbf, 0xce, 0xbc, 0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x84, 0xcf, 0x83], 18);
export const s_60_3: Ptr = byteArray([0xcf, 0x83, 0xcf, 0x80, 0xce, 0xb9], 6);
export const s_60_4: Ptr = byteArray([0xce, 0xbd], 2);
export const s_60_5: Ptr = byteArray([0xce, 0xb5, 0xce, 0xbe, 0xcf, 0x89, 0xce, 0xbd], 8);
export const a_60: among[] = structArray(among, 6, [{ s_size: 2, s: s_60_0, substring_i: 0, result: 1, function: 0 }, { s_size: 22, s: s_60_1, substring_i: 0, result: 1, function: 0 }, { s_size: 18, s: s_60_2, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_60_3, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_60_4, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_60_5, substring_i: -1, result: 1, function: 0 }]);
export const s_61_0: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbc, 0xce, 0xb5], 8);
export const s_61_1: Ptr = byteArray([0xce, 0xb7, 0xcf, 0x83, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbc, 0xce, 0xb5], 12);
export const s_61_2: Ptr = byteArray([0xce, 0xb7, 0xce, 0xb8, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbc, 0xce, 0xb5], 12);
export const a_61: among[] = structArray(among, 3, [{ s_size: 8, s: s_61_0, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_61_1, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_61_2, substring_i: -2, result: 1, function: 0 }]);
export const s_62_0: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x83, 0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x83], 10);
export const s_62_1: Ptr = byteArray([0xcf, 0x80, 0xce, 0xb1, 0xcf, 0x81, 0xce, 0xb1, 0xcf, 0x83, 0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x83], 16);
export const s_62_2: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbb, 0xce, 0xbb, 0xce, 0xbf, 0xcf, 0x83, 0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x83], 16);
export const s_62_3: Ptr = byteArray([0xcf, 0x86], 2);
export const s_62_4: Ptr = byteArray([0xcf, 0x87], 2);
export const s_62_5: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb6], 4);
export const s_62_6: Ptr = byteArray([0xcf, 0x89, 0xcf, 0x81, 0xce, 0xb9, 0xce, 0xbf, 0xcf, 0x80, 0xce, 0xbb], 12);
export const a_62: among[] = structArray(among, 7, [{ s_size: 10, s: s_62_0, substring_i: 0, result: 1, function: 0 }, { s_size: 16, s: s_62_1, substring_i: -1, result: 1, function: 0 }, { s_size: 16, s: s_62_2, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_62_3, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_62_4, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_62_5, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_62_6, substring_i: 0, result: 1, function: 0 }]);
export const s_63_0: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xbf, 0xcf, 0x83], 10);
export const s_63_1: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xb1], 8);
export const s_63_2: Ptr = byteArray([0xce, 0xbc, 0xce, 0xb1, 0xcf, 0x84, 0xcf, 0x89, 0xce, 0xbd], 10);
export const a_63: among[] = structArray(among, 3, [{ s_size: 10, s: s_63_0, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_63_1, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_63_2, substring_i: 0, result: 1, function: 0 }]);
export const s_64_0: Ptr = byteArray([0xcf, 0x85, 0xcf, 0x83], 4);
export const s_64_1: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x83], 6);
export const s_64_2: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x83], 4);
export const s_64_3: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x83], 4);
export const s_64_4: Ptr = byteArray([0xce, 0xb7, 0xcf, 0x83, 0xce, 0xb5, 0xcf, 0x83], 8);
export const s_64_5: Ptr = byteArray([0xce, 0xb7, 0xce, 0xb4, 0xce, 0xb5, 0xcf, 0x83], 8);
export const s_64_6: Ptr = byteArray([0xce, 0xb7, 0xcf, 0x83], 4);
export const s_64_7: Ptr = byteArray([0xce, 0xb5, 0xce, 0xb9, 0xcf, 0x83], 6);
export const s_64_8: Ptr = byteArray([0xce, 0xb7, 0xce, 0xb8, 0xce, 0xb5, 0xce, 0xb9, 0xcf, 0x83], 10);
export const s_64_9: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x83], 4);
export const s_64_10: Ptr = byteArray([0xcf, 0x85], 2);
export const s_64_11: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85], 4);
export const s_64_12: Ptr = byteArray([0xcf, 0x89], 2);
export const s_64_13: Ptr = byteArray([0xce, 0xb7, 0xcf, 0x83, 0xcf, 0x89], 6);
export const s_64_14: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x89], 4);
export const s_64_15: Ptr = byteArray([0xce, 0xb7, 0xce, 0xb8, 0xcf, 0x89], 6);
export const s_64_16: Ptr = byteArray([0xce, 0xb1], 2);
export const s_64_17: Ptr = byteArray([0xce, 0xb9, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbc, 0xce, 0xb1], 10);
export const s_64_18: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x83, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd, 0xce, 0xb1], 12);
export const s_64_19: Ptr = byteArray([0xce, 0xb9, 0xce, 0xbf, 0xcf, 0x83, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd, 0xce, 0xb1], 14);
export const s_64_20: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbc, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd, 0xce, 0xb1], 12);
export const s_64_21: Ptr = byteArray([0xce, 0xb9, 0xce, 0xbf, 0xce, 0xbc, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd, 0xce, 0xb1], 14);
export const s_64_22: Ptr = byteArray([0xce, 0xb5], 2);
export const s_64_23: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb5, 0xcf, 0x83, 0xce, 0xb1, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb5], 14);
export const s_64_24: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x83, 0xce, 0xb1, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb5], 12);
export const s_64_25: Ptr = byteArray([0xce, 0xb9, 0xce, 0xbf, 0xcf, 0x83, 0xce, 0xb1, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb5], 14);
export const s_64_26: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbc, 0xce, 0xb1, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb5], 14);
export const s_64_27: Ptr = byteArray([0xce, 0xb9, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbc, 0xce, 0xb1, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb5], 16);
export const s_64_28: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb5, 0xce, 0xbc, 0xce, 0xb1, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb5], 14);
export const s_64_29: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x83, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xb5], 12);
export const s_64_30: Ptr = byteArray([0xce, 0xb7, 0xcf, 0x83, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xb5], 10);
export const s_64_31: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb3, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xb5], 10);
export const s_64_32: Ptr = byteArray([0xce, 0xb7, 0xce, 0xba, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xb5], 10);
export const s_64_33: Ptr = byteArray([0xce, 0xb7, 0xce, 0xb8, 0xce, 0xb7, 0xce, 0xba, 0xce, 0xb1, 0xcf, 0x84, 0xce, 0xb5], 14);
export const s_64_34: Ptr = byteArray([0xce, 0xb5, 0xce, 0xb9, 0xcf, 0x84, 0xce, 0xb5], 8);
export const s_64_35: Ptr = byteArray([0xce, 0xb7, 0xce, 0xb8, 0xce, 0xb5, 0xce, 0xb9, 0xcf, 0x84, 0xce, 0xb5], 12);
export const s_64_36: Ptr = byteArray([0xce, 0xb7], 2);
export const s_64_37: Ptr = byteArray([0xce, 0xb9], 2);
export const s_64_38: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x83, 0xce, 0xb1, 0xce, 0xb9], 8);
export const s_64_39: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x83, 0xce, 0xb1, 0xce, 0xb9], 8);
export const s_64_40: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb5, 0xcf, 0x83, 0xce, 0xb1, 0xce, 0xb9], 10);
export const s_64_41: Ptr = byteArray([0xce, 0xb1, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xb9], 8);
export const s_64_42: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xb9], 8);
export const s_64_43: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb5, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xb9], 10);
export const s_64_44: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xb9], 12);
export const s_64_45: Ptr = byteArray([0xce, 0xb9, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xb9], 14);
export const s_64_46: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xb9], 10);
export const s_64_47: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbc, 0xce, 0xb1, 0xce, 0xb9], 10);
export const s_64_48: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbc, 0xce, 0xb1, 0xce, 0xb9], 8);
export const s_64_49: Ptr = byteArray([0xce, 0xb9, 0xce, 0xb5, 0xce, 0xbc, 0xce, 0xb1, 0xce, 0xb9], 10);
export const s_64_50: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbc, 0xce, 0xb1, 0xce, 0xb9], 8);
export const s_64_51: Ptr = byteArray([0xce, 0xb5, 0xce, 0xb9], 4);
export const s_64_52: Ptr = byteArray([0xce, 0xb7, 0xcf, 0x83, 0xce, 0xb5, 0xce, 0xb9], 8);
export const s_64_53: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb5, 0xce, 0xb9], 6);
export const s_64_54: Ptr = byteArray([0xce, 0xb7, 0xce, 0xb8, 0xce, 0xb5, 0xce, 0xb9], 8);
export const s_64_55: Ptr = byteArray([0xce, 0xbf, 0xce, 0xb9], 4);
export const s_64_56: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd], 6);
export const s_64_57: Ptr = byteArray([0xce, 0xb7, 0xcf, 0x83, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd], 10);
export const s_64_58: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x83, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd], 10);
export const s_64_59: Ptr = byteArray([0xce, 0xb9, 0xce, 0xbf, 0xcf, 0x83, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd], 12);
export const s_64_60: Ptr = byteArray([0xce, 0xb7, 0xce, 0xb8, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd], 10);
export const s_64_61: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbc, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd], 10);
export const s_64_62: Ptr = byteArray([0xce, 0xb9, 0xce, 0xbf, 0xce, 0xbc, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd], 12);
export const s_64_63: Ptr = byteArray([0xcf, 0x89, 0xce, 0xbd], 4);
export const s_64_64: Ptr = byteArray([0xce, 0xb7, 0xce, 0xb4, 0xcf, 0x89, 0xce, 0xbd], 8);
export const s_64_65: Ptr = byteArray([0xce, 0xb1, 0xce, 0xbd], 4);
export const s_64_66: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x83, 0xce, 0xb1, 0xce, 0xbd], 10);
export const s_64_67: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x83, 0xce, 0xb1, 0xce, 0xbd], 16);
export const s_64_68: Ptr = byteArray([0xce, 0xb9, 0xce, 0xbf, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xbf, 0xcf, 0x85, 0xcf, 0x83, 0xce, 0xb1, 0xce, 0xbd], 18);
export const s_64_69: Ptr = byteArray([0xce, 0xb7, 0xcf, 0x83, 0xce, 0xb1, 0xce, 0xbd], 8);
export const s_64_70: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x83, 0xce, 0xb1, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xbd], 14);
export const s_64_71: Ptr = byteArray([0xce, 0xb9, 0xce, 0xbf, 0xcf, 0x83, 0xce, 0xb1, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xbd], 16);
export const s_64_72: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbc, 0xce, 0xb1, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xbd], 14);
export const s_64_73: Ptr = byteArray([0xce, 0xb9, 0xce, 0xbf, 0xce, 0xbc, 0xce, 0xb1, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xbd], 16);
export const s_64_74: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xbd], 12);
export const s_64_75: Ptr = byteArray([0xce, 0xb9, 0xce, 0xbf, 0xcf, 0x85, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xbd], 14);
export const s_64_76: Ptr = byteArray([0xce, 0xbf, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xbd], 10);
export const s_64_77: Ptr = byteArray([0xce, 0xb9, 0xce, 0xbf, 0xce, 0xbd, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xbd], 12);
export const s_64_78: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xbd], 8);
export const s_64_79: Ptr = byteArray([0xce, 0xb9, 0xce, 0xbf, 0xcf, 0x84, 0xce, 0xb1, 0xce, 0xbd], 10);
export const s_64_80: Ptr = byteArray([0xce, 0xb1, 0xce, 0xb3, 0xce, 0xb1, 0xce, 0xbd], 8);
export const s_64_81: Ptr = byteArray([0xce, 0xb7, 0xce, 0xba, 0xce, 0xb1, 0xce, 0xbd], 8);
export const s_64_82: Ptr = byteArray([0xce, 0xb7, 0xce, 0xb8, 0xce, 0xb7, 0xce, 0xba, 0xce, 0xb1, 0xce, 0xbd], 12);
export const s_64_83: Ptr = byteArray([0xce, 0xbf], 2);
export const a_64: among[] = structArray(among, 84, [{ s_size: 4, s: s_64_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_64_1, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_64_2, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_64_3, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_64_4, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_64_5, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_64_6, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_64_7, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_64_8, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_64_9, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_64_10, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_64_11, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_64_12, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_64_13, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_64_14, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_64_15, substring_i: -3, result: 1, function: 0 }, { s_size: 2, s: s_64_16, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_64_17, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_64_18, substring_i: -2, result: 1, function: 0 }, { s_size: 14, s: s_64_19, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_64_20, substring_i: -4, result: 1, function: 0 }, { s_size: 14, s: s_64_21, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_64_22, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_64_23, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_64_24, substring_i: -2, result: 1, function: 0 }, { s_size: 14, s: s_64_25, substring_i: -1, result: 1, function: 0 }, { s_size: 14, s: s_64_26, substring_i: -4, result: 1, function: 0 }, { s_size: 16, s: s_64_27, substring_i: -1, result: 1, function: 0 }, { s_size: 14, s: s_64_28, substring_i: -6, result: 1, function: 0 }, { s_size: 12, s: s_64_29, substring_i: -7, result: 1, function: 0 }, { s_size: 10, s: s_64_30, substring_i: -8, result: 1, function: 0 }, { s_size: 10, s: s_64_31, substring_i: -9, result: 1, function: 0 }, { s_size: 10, s: s_64_32, substring_i: -10, result: 1, function: 0 }, { s_size: 14, s: s_64_33, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_64_34, substring_i: -12, result: 1, function: 0 }, { s_size: 12, s: s_64_35, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_64_36, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_64_37, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_64_38, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_64_39, substring_i: -2, result: 1, function: 0 }, { s_size: 10, s: s_64_40, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_64_41, substring_i: -4, result: 1, function: 0 }, { s_size: 8, s: s_64_42, substring_i: -5, result: 1, function: 0 }, { s_size: 10, s: s_64_43, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_64_44, substring_i: -7, result: 1, function: 0 }, { s_size: 14, s: s_64_45, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_64_46, substring_i: -9, result: 1, function: 0 }, { s_size: 10, s: s_64_47, substring_i: -10, result: 1, function: 0 }, { s_size: 8, s: s_64_48, substring_i: -11, result: 1, function: 0 }, { s_size: 10, s: s_64_49, substring_i: -12, result: 1, function: 0 }, { s_size: 8, s: s_64_50, substring_i: -13, result: 1, function: 0 }, { s_size: 4, s: s_64_51, substring_i: -14, result: 1, function: 0 }, { s_size: 8, s: s_64_52, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_64_53, substring_i: -2, result: 1, function: 0 }, { s_size: 8, s: s_64_54, substring_i: -3, result: 1, function: 0 }, { s_size: 4, s: s_64_55, substring_i: -18, result: 1, function: 0 }, { s_size: 6, s: s_64_56, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_64_57, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_64_58, substring_i: -2, result: 1, function: 0 }, { s_size: 12, s: s_64_59, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_64_60, substring_i: -4, result: 1, function: 0 }, { s_size: 10, s: s_64_61, substring_i: -5, result: 1, function: 0 }, { s_size: 12, s: s_64_62, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_64_63, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_64_64, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_64_65, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_64_66, substring_i: -1, result: 1, function: 0 }, { s_size: 16, s: s_64_67, substring_i: -1, result: 1, function: 0 }, { s_size: 18, s: s_64_68, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_64_69, substring_i: -4, result: 1, function: 0 }, { s_size: 14, s: s_64_70, substring_i: -5, result: 1, function: 0 }, { s_size: 16, s: s_64_71, substring_i: -1, result: 1, function: 0 }, { s_size: 14, s: s_64_72, substring_i: -7, result: 1, function: 0 }, { s_size: 16, s: s_64_73, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_64_74, substring_i: -9, result: 1, function: 0 }, { s_size: 14, s: s_64_75, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_64_76, substring_i: -11, result: 1, function: 0 }, { s_size: 12, s: s_64_77, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_64_78, substring_i: -13, result: 1, function: 0 }, { s_size: 10, s: s_64_79, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_64_80, substring_i: -15, result: 1, function: 0 }, { s_size: 8, s: s_64_81, substring_i: -16, result: 1, function: 0 }, { s_size: 12, s: s_64_82, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_64_83, substring_i: 0, result: 1, function: 0 }]);
export const s_65_0: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb5, 0xcf, 0x81], 10);
export const s_65_1: Ptr = byteArray([0xcf, 0x85, 0xcf, 0x84, 0xce, 0xb5, 0xcf, 0x81], 8);
export const s_65_2: Ptr = byteArray([0xcf, 0x89, 0xcf, 0x84, 0xce, 0xb5, 0xcf, 0x81], 8);
export const s_65_3: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x84, 0xce, 0xb5, 0xcf, 0x81], 8);
export const s_65_4: Ptr = byteArray([0xce, 0xb5, 0xcf, 0x83, 0xcf, 0x84, 0xce, 0xb1, 0xcf, 0x84], 10);
export const s_65_5: Ptr = byteArray([0xcf, 0x85, 0xcf, 0x84, 0xce, 0xb1, 0xcf, 0x84], 8);
export const s_65_6: Ptr = byteArray([0xcf, 0x89, 0xcf, 0x84, 0xce, 0xb1, 0xcf, 0x84], 8);
export const s_65_7: Ptr = byteArray([0xce, 0xbf, 0xcf, 0x84, 0xce, 0xb1, 0xcf, 0x84], 8);
export const a_65: among[] = structArray(among, 8, [{ s_size: 10, s: s_65_0, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_65_1, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_65_2, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_65_3, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_65_4, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_65_5, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_65_6, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_65_7, substring_i: 0, result: 1, function: 0 }]);
export const g_v: Ptr = byteArray([81, 65, 16, 1], 4);
export const g_v2: Ptr = byteArray([81, 65, 0, 1], 4);

export function r_has_min_length(z: SN_env): number {
  return +(len_utf8(z.p) >= 3);
}

export function r_tolower(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  while (true) {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      among_var = find_among_b(z, firstOf(a_0), 46, null);
      z.bra = z.c;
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
            const ret: number = slice_from_s(z, 2, s_6);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 8:
          {
            const ret: number = slice_from_s(z, 2, s_7);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 9:
          {
            const ret: number = slice_from_s(z, 2, s_8);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 10:
          {
            const ret: number = slice_from_s(z, 2, s_9);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 11:
          {
            const ret: number = slice_from_s(z, 2, s_10);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 12:
          {
            const ret: number = slice_from_s(z, 2, s_11);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 13:
          {
            const ret: number = slice_from_s(z, 2, s_12);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 14:
          {
            const ret: number = slice_from_s(z, 2, s_13);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 15:
          {
            const ret: number = slice_from_s(z, 2, s_14);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 16:
          {
            const ret: number = slice_from_s(z, 2, s_15);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 17:
          {
            const ret: number = slice_from_s(z, 2, s_16);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 18:
          {
            const ret: number = slice_from_s(z, 2, s_17);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 19:
          {
            const ret: number = slice_from_s(z, 2, s_18);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 20:
          {
            const ret: number = slice_from_s(z, 2, s_19);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 21:
          {
            const ret: number = slice_from_s(z, 2, s_20);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 22:
          {
            const ret: number = slice_from_s(z, 2, s_21);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 23:
          {
            const ret: number = slice_from_s(z, 2, s_22);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 24:
          {
            const ret: number = slice_from_s(z, 2, s_23);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 25:
          {
            const ret: number = skip_b_utf8(z.p, z.c, z.lb, 1);
            if (ret < 0) {
              break lab0;
            }
            z.c = ret;
          }
          break;
      }
      continue;
    }
    z.c = z.l - v_1;
    break;
  }
  return 1;
}

export function r_step_1(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  among_var = find_among_b(z, firstOf(a_1), 40, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
      {
        const ret: number = slice_from_s(z, 4, s_24);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 6, s_25);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      {
        const ret: number = slice_from_s(z, 6, s_26);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
      {
        const ret: number = slice_from_s(z, 4, s_27);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 5:
      {
        const ret: number = slice_from_s(z, 8, s_28);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 6:
      {
        const ret: number = slice_from_s(z, 6, s_29);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 7:
      {
        const ret: number = slice_from_s(z, 6, s_30);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 8:
      {
        const ret: number = slice_from_s(z, 6, s_31);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 9:
      {
        const ret: number = slice_from_s(z, 4, s_32);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 10:
      {
        const ret: number = slice_from_s(z, 12, s_33);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 11:
      {
        const ret: number = slice_from_s(z, 10, s_34);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  (z as any as SN_local).b_test1 = 0;
  return 1;
}

export function r_step_s1(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_3), 14, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  z.ket = z.c;
  z.bra = z.c;
  among_var = find_among_b(z, firstOf(a_2), 31, null);
  if (among_var === 0) {
    return 0;
  }
  if (z.c > z.lb) {
    return 0;
  }
  switch (among_var) {
    case 1:
      {
        const ret: number = slice_from_s(z, 2, s_35);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 4, s_36);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_step_s2(z: SN_env): number {
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_5), 7, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  z.ket = z.c;
  z.bra = z.c;
  if (find_among_b(z, firstOf(a_4), 8, null) === 0) {
    return 0;
  }
  if (z.c > z.lb) {
    return 0;
  }
  {
    const ret: number = slice_from_s(z, 4, s_37);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_step_s3(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  do {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      if (eq_s_b(z, 6, s_38) === 0) {
        break lab0;
      }
      z.bra = z.c;
      if (z.c > z.lb) {
        break lab0;
      }
      {
        const ret: number = slice_from_s(z, 4, s_39);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    }
    z.c = z.l - v_1;
    z.ket = z.c;
  } while (false);
  if (find_among_b(z, firstOf(a_7), 7, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  z.ket = z.c;
  z.bra = z.c;
  among_var = find_among_b(z, firstOf(a_6), 32, null);
  if (among_var === 0) {
    return 0;
  }
  if (z.c > z.lb) {
    return 0;
  }
  switch (among_var) {
    case 1:
      {
        const ret: number = slice_from_s(z, 2, s_40);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 4, s_41);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_step_s4(z: SN_env): number {
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_9), 7, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  z.ket = z.c;
  z.bra = z.c;
  if (z.c - 3 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 5 || (-2145255424 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_8), 19, null) === 0) {
    return 0;
  }
  if (z.c > z.lb) {
    return 0;
  }
  {
    const ret: number = slice_from_s(z, 2, s_42);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_step_s5(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_11), 11, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  z.ket = z.c;
  z.bra = z.c;
  among_var = find_among_b(z, firstOf(a_10), 40, null);
  if (among_var === 0) {
    return 0;
  }
  if (z.c > z.lb) {
    return 0;
  }
  switch (among_var) {
    case 1:
      {
        const ret: number = slice_from_s(z, 2, s_43);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 6, s_44);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_step_s6(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_14), 6, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  do {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      z.bra = z.c;
      if (z.c - 3 <= z.lb || z.p.$u8(z.c - 1) !== 181) {
        break lab0;
      }
      among_var = find_among_b(z, firstOf(a_12), 7, null);
      if (among_var === 0) {
        break lab0;
      }
      if (z.c > z.lb) {
        break lab0;
      }
      switch (among_var) {
        case 1:
          {
            const ret: number = slice_from_s(z, 6, s_45);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 2:
          {
            const ret: number = slice_from_s(z, 2, s_46);
            if (ret < 0) {
              return ret;
            }
          }
          break;
      }
      break;
    }
    z.c = z.l - v_1;
    z.ket = z.c;
    if (z.c - 9 <= z.lb || z.p.$u8(z.c - 1) !== 186 && z.p.$u8(z.c - 1) !== 189) {
      return 0;
    }
    among_var = find_among_b(z, firstOf(a_13), 10, null);
    if (among_var === 0) {
      return 0;
    }
    z.bra = z.c;
    switch (among_var) {
      case 1:
        {
          const ret: number = slice_from_s(z, 12, s_47);
          if (ret < 0) {
            return ret;
          }
        }
        break;
      case 2:
        {
          const ret: number = slice_from_s(z, 8, s_48);
          if (ret < 0) {
            return ret;
          }
        }
        break;
      case 3:
        {
          const ret: number = slice_from_s(z, 10, s_49);
          if (ret < 0) {
            return ret;
          }
        }
        break;
      case 4:
        {
          const ret: number = slice_from_s(z, 6, s_50);
          if (ret < 0) {
            return ret;
          }
        }
        break;
      case 5:
        {
          const ret: number = slice_from_s(z, 12, s_51);
          if (ret < 0) {
            return ret;
          }
        }
        break;
      case 6:
        {
          const ret: number = slice_from_s(z, 10, s_52);
          if (ret < 0) {
            return ret;
          }
        }
        break;
      case 7:
        {
          const ret: number = slice_from_s(z, 6, s_53);
          if (ret < 0) {
            return ret;
          }
        }
        break;
      case 8:
        {
          const ret: number = slice_from_s(z, 16, s_54);
          if (ret < 0) {
            return ret;
          }
        }
        break;
      case 9:
        {
          const ret: number = slice_from_s(z, 12, s_55);
          if (ret < 0) {
            return ret;
          }
        }
        break;
      case 10:
        {
          const ret: number = slice_from_s(z, 10, s_56);
          if (ret < 0) {
            return ret;
          }
        }
        break;
    }
  } while (false);
  return 1;
}

export function r_step_s7(z: SN_env): number {
  z.ket = z.c;
  if (z.c - 9 <= z.lb || z.p.$u8(z.c - 1) !== 177 && z.p.$u8(z.c - 1) !== 185) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_16), 4, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  z.ket = z.c;
  z.bra = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 131 && z.p.$u8(z.c - 1) !== 135) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_15), 2, null) === 0) {
    return 0;
  }
  if (z.c > z.lb) {
    return 0;
  }
  {
    const ret: number = slice_from_s(z, 8, s_57);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_step_s8(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_18), 8, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  do {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      z.bra = z.c;
      among_var = find_among_b(z, firstOf(a_17), 46, null);
      if (among_var === 0) {
        break lab0;
      }
      if (z.c > z.lb) {
        break lab0;
      }
      switch (among_var) {
        case 1:
          {
            const ret: number = slice_from_s(z, 4, s_58);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 2:
          {
            const ret: number = slice_from_s(z, 6, s_59);
            if (ret < 0) {
              return ret;
            }
          }
          break;
      }
      break;
    }
    z.c = z.l - v_1;
    z.ket = z.c;
    z.bra = z.c;
    if (eq_s_b(z, 6, s_60) === 0) {
      return 0;
    }
    {
      const ret: number = slice_from_s(z, 6, s_61);
      if (ret < 0) {
        return ret;
      }
    }
  } while (false);
  return 1;
}

export function r_step_s9(z: SN_env): number {
  let v_1: number = 0;
  z.ket = z.c;
  if (z.c - 7 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 5 || (-1610481664 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_21), 3, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  do {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      z.bra = z.c;
      if (find_among_b(z, firstOf(a_19), 4, null) === 0) {
        break lab0;
      }
      if (z.c > z.lb) {
        break lab0;
      }
      {
        const ret: number = slice_from_s(z, 4, s_62);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    }
    z.c = z.l - v_1;
    z.ket = z.c;
    z.bra = z.c;
    if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 181 && z.p.$u8(z.c - 1) !== 189) {
      return 0;
    }
    if (find_among_b(z, firstOf(a_20), 2, null) === 0) {
      return 0;
    }
    {
      const ret: number = slice_from_s(z, 4, s_63);
      if (ret < 0) {
        return ret;
      }
    }
  } while (false);
  return 1;
}

export function r_step_s10(z: SN_env): number {
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_23), 4, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  z.ket = z.c;
  z.bra = z.c;
  if (find_among_b(z, firstOf(a_22), 7, null) === 0) {
    return 0;
  }
  if (z.c > z.lb) {
    return 0;
  }
  {
    const ret: number = slice_from_s(z, 6, s_64);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_step_2a(z: SN_env): number {
  let v_1: number = 0;
  z.ket = z.c;
  if (z.c - 7 <= z.lb || z.p.$u8(z.c - 1) !== 131 && z.p.$u8(z.c - 1) !== 189) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_24), 2, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  {
    lab0: {
      v_1 = z.l - z.c;
      if (find_among_b(z, firstOf(a_25), 10, null) === 0) {
        break lab0;
      }
      return 0;
    }
    z.c = z.l - v_1;
  }
  {
    const saved_c: number = z.c;
    const ret: number = insert_s(z, z.c, z.c, 4, s_65);
    z.c = saved_c;
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_step_2b(z: SN_env): number {
  z.ket = z.c;
  if (z.c - 7 <= z.lb || z.p.$u8(z.c - 1) !== 131 && z.p.$u8(z.c - 1) !== 189) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_26), 2, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  z.ket = z.c;
  z.bra = z.c;
  if (z.c - 3 <= z.lb || z.p.$u8(z.c - 1) !== 128 && z.p.$u8(z.c - 1) !== 187) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_27), 8, null) === 0) {
    return 0;
  }
  {
    const ret: number = slice_from_s(z, 4, s_66);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_step_2c(z: SN_env): number {
  z.ket = z.c;
  if (z.c - 9 <= z.lb || z.p.$u8(z.c - 1) !== 131 && z.p.$u8(z.c - 1) !== 189) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_28), 2, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  z.ket = z.c;
  z.bra = z.c;
  if (find_among_b(z, firstOf(a_29), 15, null) === 0) {
    return 0;
  }
  {
    const ret: number = slice_from_s(z, 6, s_67);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_step_2d(z: SN_env): number {
  z.ket = z.c;
  if (z.c - 5 <= z.lb || z.p.$u8(z.c - 1) !== 131 && z.p.$u8(z.c - 1) !== 189) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_30), 2, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  z.ket = z.c;
  z.bra = z.c;
  if (find_among_b(z, firstOf(a_31), 8, null) === 0) {
    return 0;
  }
  if (z.c > z.lb) {
    return 0;
  }
  {
    const ret: number = slice_from_s(z, 2, s_68);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_step_3(z: SN_env): number {
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_32), 3, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  z.ket = z.c;
  z.bra = z.c;
  if (in_grouping_b_U(z, g_v, 945, 969, 0)) {
    return 0;
  }
  {
    const ret: number = slice_from_s(z, 2, s_69);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_step_4(z: SN_env): number {
  let v_1: number = 0;
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_33), 4, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  do {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      z.bra = z.c;
      if (in_grouping_b_U(z, g_v, 945, 969, 0)) {
        break lab0;
      }
      {
        const ret: number = slice_from_s(z, 4, s_70);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    }
    z.c = z.l - v_1;
    z.ket = z.c;
  } while (false);
  z.bra = z.c;
  if (find_among_b(z, firstOf(a_34), 36, null) === 0) {
    return 0;
  }
  if (z.c > z.lb) {
    return 0;
  }
  {
    const ret: number = slice_from_s(z, 4, s_71);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_step_5a(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      if (eq_s_b(z, 10, s_72) === 0) {
        break lab0;
      }
      z.bra = z.c;
      if (z.c > z.lb) {
        break lab0;
      }
      {
        const ret: number = slice_from_s(z, 8, s_73);
        if (ret < 0) {
          return ret;
        }
      }
    }
    z.c = z.l - v_1;
  }
  {
    lab1: {
      v_2 = z.l - z.c;
      z.ket = z.c;
      if (z.c - 9 <= z.lb || z.p.$u8(z.c - 1) !== 181) {
        break lab1;
      }
      if (find_among_b(z, firstOf(a_35), 5, null) === 0) {
        break lab1;
      }
      z.bra = z.c;
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      (z as any as SN_local).b_test1 = 0;
    }
    z.c = z.l - v_2;
  }
  z.ket = z.c;
  if (eq_s_b(z, 6, s_74) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  z.ket = z.c;
  z.bra = z.c;
  if (find_among_b(z, firstOf(a_36), 12, null) === 0) {
    return 0;
  }
  if (z.c > z.lb) {
    return 0;
  }
  {
    const ret: number = slice_from_s(z, 4, s_75);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_step_5b(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      if (z.c - 9 <= z.lb || z.p.$u8(z.c - 1) !== 181) {
        break lab0;
      }
      if (find_among_b(z, firstOf(a_38), 11, null) === 0) {
        break lab0;
      }
      z.bra = z.c;
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      (z as any as SN_local).b_test1 = 0;
      z.ket = z.c;
      z.bra = z.c;
      if (z.c - 3 <= z.lb || z.p.$u8(z.c - 1) !== 129 && z.p.$u8(z.c - 1) !== 131) {
        break lab0;
      }
      if (find_among_b(z, firstOf(a_37), 2, null) === 0) {
        break lab0;
      }
      if (z.c > z.lb) {
        break lab0;
      }
      {
        const ret: number = slice_from_s(z, 8, s_76);
        if (ret < 0) {
          return ret;
        }
      }
    }
    z.c = z.l - v_1;
  }
  z.ket = z.c;
  if (eq_s_b(z, 6, s_77) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  do {
    lab1: {
      v_2 = z.l - z.c;
      z.ket = z.c;
      z.bra = z.c;
      if (in_grouping_b_U(z, g_v2, 945, 969, 0)) {
        break lab1;
      }
      {
        const ret: number = slice_from_s(z, 4, s_78);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    }
    z.c = z.l - v_2;
    z.ket = z.c;
  } while (false);
  z.bra = z.c;
  if (find_among_b(z, firstOf(a_39), 95, null) === 0) {
    return 0;
  }
  if (z.c > z.lb) {
    return 0;
  }
  {
    const ret: number = slice_from_s(z, 4, s_79);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_step_5c(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      if (eq_s_b(z, 10, s_80) === 0) {
        break lab0;
      }
      z.bra = z.c;
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      (z as any as SN_local).b_test1 = 0;
    }
    z.c = z.l - v_1;
  }
  z.ket = z.c;
  if (eq_s_b(z, 6, s_81) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  do {
    lab1: {
      v_2 = z.l - z.c;
      z.ket = z.c;
      z.bra = z.c;
      if (in_grouping_b_U(z, g_v2, 945, 969, 0)) {
        break lab1;
      }
      {
        const ret: number = slice_from_s(z, 4, s_82);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    }
    lab2: {
      z.c = z.l - v_2;
      z.ket = z.c;
      z.bra = z.c;
      if (find_among_b(z, firstOf(a_40), 31, null) === 0) {
        break lab2;
      }
      {
        const ret: number = slice_from_s(z, 4, s_83);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    }
    z.c = z.l - v_2;
    z.ket = z.c;
  } while (false);
  z.bra = z.c;
  if (find_among_b(z, firstOf(a_41), 25, null) === 0) {
    return 0;
  }
  if (z.c > z.lb) {
    return 0;
  }
  {
    const ret: number = slice_from_s(z, 4, s_84);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_step_5d(z: SN_env): number {
  let v_1: number = 0;
  z.ket = z.c;
  if (z.c - 9 <= z.lb || z.p.$u8(z.c - 1) !== 131) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_42), 2, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  do {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      z.bra = z.c;
      if (eq_s_b(z, 6, s_85) === 0) {
        break lab0;
      }
      if (z.c > z.lb) {
        break lab0;
      }
      {
        const ret: number = slice_from_s(z, 6, s_86);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    }
    z.c = z.l - v_1;
    z.ket = z.c;
    z.bra = z.c;
    if (eq_s_b(z, 6, s_87) === 0) {
      return 0;
    }
    {
      const ret: number = slice_from_s(z, 6, s_88);
      if (ret < 0) {
        return ret;
      }
    }
  } while (false);
  return 1;
}

export function r_step_5e(z: SN_env): number {
  z.ket = z.c;
  if (z.c - 11 <= z.lb || z.p.$u8(z.c - 1) !== 181) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_43), 2, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  z.ket = z.c;
  z.bra = z.c;
  if (eq_s_b(z, 4, s_89) === 0) {
    return 0;
  }
  if (z.c > z.lb) {
    return 0;
  }
  {
    const ret: number = slice_from_s(z, 10, s_90);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_step_5f(z: SN_env): number {
  let v_1: number = 0;
  {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      if (eq_s_b(z, 10, s_91) === 0) {
        break lab0;
      }
      z.bra = z.c;
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      (z as any as SN_local).b_test1 = 0;
      z.ket = z.c;
      z.bra = z.c;
      if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 128 && z.p.$u8(z.c - 1) !== 134) {
        break lab0;
      }
      if (find_among_b(z, firstOf(a_44), 6, null) === 0) {
        break lab0;
      }
      if (z.c > z.lb) {
        break lab0;
      }
      {
        const ret: number = slice_from_s(z, 8, s_92);
        if (ret < 0) {
          return ret;
        }
      }
    }
    z.c = z.l - v_1;
  }
  z.ket = z.c;
  if (eq_s_b(z, 8, s_93) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  z.ket = z.c;
  z.bra = z.c;
  if (find_among_b(z, firstOf(a_45), 9, null) === 0) {
    return 0;
  }
  if (z.c > z.lb) {
    return 0;
  }
  {
    const ret: number = slice_from_s(z, 8, s_94);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_step_5g(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      if (find_among_b(z, firstOf(a_46), 3, null) === 0) {
        break lab0;
      }
      z.bra = z.c;
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      (z as any as SN_local).b_test1 = 0;
    }
    z.c = z.l - v_1;
  }
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_49), 3, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  do {
    lab1: {
      v_2 = z.l - z.c;
      z.ket = z.c;
      z.bra = z.c;
      if (find_among_b(z, firstOf(a_47), 6, null) === 0) {
        break lab1;
      }
      {
        const ret: number = slice_from_s(z, 4, s_95);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    }
    z.c = z.l - v_2;
    z.ket = z.c;
    z.bra = z.c;
    if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 184) {
      return 0;
    }
    if (find_among_b(z, firstOf(a_48), 5, null) === 0) {
      return 0;
    }
    if (z.c > z.lb) {
      return 0;
    }
    {
      const ret: number = slice_from_s(z, 4, s_96);
      if (ret < 0) {
        return ret;
      }
    }
  } while (false);
  return 1;
}

export function r_step_5h(z: SN_env): number {
  let v_1: number = 0;
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_52), 3, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  do {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      z.bra = z.c;
      if (find_among_b(z, firstOf(a_50), 12, null) === 0) {
        break lab0;
      }
      {
        const ret: number = slice_from_s(z, 6, s_97);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    }
    z.c = z.l - v_1;
    z.ket = z.c;
    z.bra = z.c;
    if (find_among_b(z, firstOf(a_51), 25, null) === 0) {
      return 0;
    }
    if (z.c > z.lb) {
      return 0;
    }
    {
      const ret: number = slice_from_s(z, 6, s_98);
      if (ret < 0) {
        return ret;
      }
    }
  } while (false);
  return 1;
}

export function r_step_5i(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_55), 3, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  do {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      z.bra = z.c;
      if (eq_s_b(z, 8, s_99) === 0) {
        break lab0;
      }
      {
        const ret: number = slice_from_s(z, 4, s_100);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    }
    z.c = z.l - v_1;
    do {
      lab1: {
        v_2 = z.l - z.c;
        z.ket = z.c;
        z.bra = z.c;
        among_var = find_among_b(z, firstOf(a_53), 12, null);
        if (among_var === 0) {
          break lab1;
        }
        switch (among_var) {
          case 1:
            {
              const ret: number = slice_from_s(z, 4, s_101);
              if (ret < 0) {
                return ret;
              }
            }
            break;
        }
        break;
      }
      z.c = z.l - v_2;
      z.ket = z.c;
      z.bra = z.c;
      if (find_among_b(z, firstOf(a_54), 44, null) === 0) {
        return 0;
      }
      if (z.c > z.lb) {
        return 0;
      }
      {
        const ret: number = slice_from_s(z, 4, s_102);
        if (ret < 0) {
          return ret;
        }
      }
    } while (false);
  } while (false);
  return 1;
}

export function r_step_5j(z: SN_env): number {
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_56), 3, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  z.ket = z.c;
  z.bra = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 189) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_57), 6, null) === 0) {
    return 0;
  }
  if (z.c > z.lb) {
    return 0;
  }
  {
    const ret: number = slice_from_s(z, 4, s_103);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_step_5k(z: SN_env): number {
  z.ket = z.c;
  if (eq_s_b(z, 8, s_104) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  z.ket = z.c;
  z.bra = z.c;
  if (find_among_b(z, firstOf(a_58), 10, null) === 0) {
    return 0;
  }
  if (z.c > z.lb) {
    return 0;
  }
  {
    const ret: number = slice_from_s(z, 6, s_105);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_step_5l(z: SN_env): number {
  z.ket = z.c;
  if (z.c - 7 <= z.lb || z.p.$u8(z.c - 1) !== 181) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_59), 3, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  z.ket = z.c;
  z.bra = z.c;
  if (find_among_b(z, firstOf(a_60), 6, null) === 0) {
    return 0;
  }
  if (z.c > z.lb) {
    return 0;
  }
  {
    const ret: number = slice_from_s(z, 6, s_106);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_step_5m(z: SN_env): number {
  z.ket = z.c;
  if (z.c - 7 <= z.lb || z.p.$u8(z.c - 1) !== 181) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_61), 3, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 0;
  z.ket = z.c;
  z.bra = z.c;
  if (find_among_b(z, firstOf(a_62), 7, null) === 0) {
    return 0;
  }
  if (z.c > z.lb) {
    return 0;
  }
  {
    const ret: number = slice_from_s(z, 6, s_107);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_step_6(z: SN_env): number {
  let v_1: number = 0;
  {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      if (find_among_b(z, firstOf(a_63), 3, null) === 0) {
        break lab0;
      }
      z.bra = z.c;
      {
        const ret: number = slice_from_s(z, 4, s_108);
        if (ret < 0) {
          return ret;
        }
      }
    }
    z.c = z.l - v_1;
  }
  if ((z as any as SN_local).b_test1 === 0) {
    return 0;
  }
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_64), 84, null) === 0) {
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

export function r_step_7(z: SN_env): number {
  z.ket = z.c;
  if (z.c - 7 <= z.lb || z.p.$u8(z.c - 1) !== 129 && z.p.$u8(z.c - 1) !== 132) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_65), 8, null) === 0) {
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

export function greek_UTF_8_stem(z: SN_env): number {
  z.lb = z.c;
  z.c = z.l;
  {
    const v_1: number = z.l - z.c;
    {
      const ret: number = r_tolower(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_1;
  }
  {
    const ret: number = r_has_min_length(z);
    if (ret <= 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_test1 = 1;
  {
    const v_2: number = z.l - z.c;
    {
      const ret: number = r_step_1(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_2;
  }
  {
    const v_3: number = z.l - z.c;
    {
      const ret: number = r_step_s1(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_3;
  }
  {
    const v_4: number = z.l - z.c;
    {
      const ret: number = r_step_s2(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_4;
  }
  {
    const v_5: number = z.l - z.c;
    {
      const ret: number = r_step_s3(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_5;
  }
  {
    const v_6: number = z.l - z.c;
    {
      const ret: number = r_step_s4(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_6;
  }
  {
    const v_7: number = z.l - z.c;
    {
      const ret: number = r_step_s5(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_7;
  }
  {
    const v_8: number = z.l - z.c;
    {
      const ret: number = r_step_s6(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_8;
  }
  {
    const v_9: number = z.l - z.c;
    {
      const ret: number = r_step_s7(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_9;
  }
  {
    const v_10: number = z.l - z.c;
    {
      const ret: number = r_step_s8(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_10;
  }
  {
    const v_11: number = z.l - z.c;
    {
      const ret: number = r_step_s9(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_11;
  }
  {
    const v_12: number = z.l - z.c;
    {
      const ret: number = r_step_s10(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_12;
  }
  {
    const v_13: number = z.l - z.c;
    {
      const ret: number = r_step_2a(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_13;
  }
  {
    const v_14: number = z.l - z.c;
    {
      const ret: number = r_step_2b(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_14;
  }
  {
    const v_15: number = z.l - z.c;
    {
      const ret: number = r_step_2c(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_15;
  }
  {
    const v_16: number = z.l - z.c;
    {
      const ret: number = r_step_2d(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_16;
  }
  {
    const v_17: number = z.l - z.c;
    {
      const ret: number = r_step_3(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_17;
  }
  {
    const v_18: number = z.l - z.c;
    {
      const ret: number = r_step_4(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_18;
  }
  {
    const v_19: number = z.l - z.c;
    {
      const ret: number = r_step_5a(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_19;
  }
  {
    const v_20: number = z.l - z.c;
    {
      const ret: number = r_step_5b(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_20;
  }
  {
    const v_21: number = z.l - z.c;
    {
      const ret: number = r_step_5c(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_21;
  }
  {
    const v_22: number = z.l - z.c;
    {
      const ret: number = r_step_5d(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_22;
  }
  {
    const v_23: number = z.l - z.c;
    {
      const ret: number = r_step_5e(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_23;
  }
  {
    const v_24: number = z.l - z.c;
    {
      const ret: number = r_step_5f(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_24;
  }
  {
    const v_25: number = z.l - z.c;
    {
      const ret: number = r_step_5g(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_25;
  }
  {
    const v_26: number = z.l - z.c;
    {
      const ret: number = r_step_5h(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_26;
  }
  {
    const v_27: number = z.l - z.c;
    {
      const ret: number = r_step_5j(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_27;
  }
  {
    const v_28: number = z.l - z.c;
    {
      const ret: number = r_step_5i(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_28;
  }
  {
    const v_29: number = z.l - z.c;
    {
      const ret: number = r_step_5k(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_29;
  }
  {
    const v_30: number = z.l - z.c;
    {
      const ret: number = r_step_5l(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_30;
  }
  {
    const v_31: number = z.l - z.c;
    {
      const ret: number = r_step_5m(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_31;
  }
  {
    const v_32: number = z.l - z.c;
    {
      const ret: number = r_step_6(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_32;
  }
  {
    const v_33: number = z.l - z.c;
    {
      const ret: number = r_step_7(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_33;
  }
  z.c = z.lb;
  return 1;
}

export function greek_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).b_test1 = 0;
  }
  return z;
}

export function greek_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
