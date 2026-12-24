// Generated from polish.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { find_among_b, in_grouping_U, out_grouping_U, skip_utf8, slice_del, slice_from_s } from './utilities.ts';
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

export const s_0: Ptr = byteArray([115 /* 's' */], 1);
export const s_1: Ptr = byteArray([115 /* 's' */], 1);
export const s_2: Ptr = byteArray([0xc5, 0x82], 2);
export const s_3: Ptr = byteArray([115 /* 's' */], 1);
export const s_4: Ptr = byteArray([99 /* 'c' */], 1);
export const s_5: Ptr = byteArray([110 /* 'n' */], 1);
export const s_6: Ptr = byteArray([115 /* 's' */], 1);
export const s_7: Ptr = byteArray([122 /* 'z' */], 1);
export const s_0_0: Ptr = byteArray([98 /* 'b' */, 121 /* 'y' */, 0xc5, 0x9b, 99 /* 'c' */, 105 /* 'i' */, 101 /* 'e' */], 7);
export const s_0_1: Ptr = byteArray([98 /* 'b' */, 121 /* 'y' */, 109 /* 'm' */], 3);
export const s_0_2: Ptr = byteArray([98 /* 'b' */, 121 /* 'y' */], 2);
export const s_0_3: Ptr = byteArray([98 /* 'b' */, 121 /* 'y' */, 0xc5, 0x9b, 109 /* 'm' */, 121 /* 'y' */], 6);
export const s_0_4: Ptr = byteArray([98 /* 'b' */, 121 /* 'y' */, 0xc5, 0x9b], 4);
export const a_0: among[] = structArray(among, 5, [{ s_size: 7, s: s_0_0, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_0_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_2, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_0_3, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_4, substring_i: 0, result: 1, function: 0 }]);
export const s_1_0: Ptr = byteArray([0xc4, 0x85, 99 /* 'c' */], 3);
export const s_1_1: Ptr = byteArray([97 /* 'a' */, 106 /* 'j' */, 0xc4, 0x85, 99 /* 'c' */], 5);
export const s_1_2: Ptr = byteArray([115 /* 's' */, 122 /* 'z' */, 0xc4, 0x85, 99 /* 'c' */], 5);
export const s_1_3: Ptr = byteArray([115 /* 's' */, 122 /* 'z' */], 2);
export const s_1_4: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 106 /* 'j' */, 115 /* 's' */, 122 /* 'z' */], 5);
export const a_1: among[] = structArray(among, 5, [{ s_size: 3, s: s_1_0, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_1, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_2, substring_i: -2, result: 2, function: 0 }, { s_size: 2, s: s_1_3, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_4, substring_i: -1, result: 1, function: 0 }]);
export const s_2_0: Ptr = byteArray([97 /* 'a' */], 1);
export const s_2_1: Ptr = byteArray([0xc4, 0x85, 99 /* 'c' */, 97 /* 'a' */], 4);
export const s_2_2: Ptr = byteArray([97 /* 'a' */, 106 /* 'j' */, 0xc4, 0x85, 99 /* 'c' */, 97 /* 'a' */], 6);
export const s_2_3: Ptr = byteArray([115 /* 's' */, 122 /* 'z' */, 0xc4, 0x85, 99 /* 'c' */, 97 /* 'a' */], 6);
export const s_2_4: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */], 2);
export const s_2_5: Ptr = byteArray([115 /* 's' */, 122 /* 'z' */, 97 /* 'a' */], 3);
export const s_2_6: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 106 /* 'j' */, 115 /* 's' */, 122 /* 'z' */, 97 /* 'a' */], 6);
export const s_2_7: Ptr = byteArray([97 /* 'a' */, 0xc5, 0x82, 97 /* 'a' */], 4);
export const s_2_8: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 0xc5, 0x82, 97 /* 'a' */], 5);
export const s_2_9: Ptr = byteArray([105 /* 'i' */, 0xc5, 0x82, 97 /* 'a' */], 4);
export const s_2_10: Ptr = byteArray([0xc4, 0x85, 99 /* 'c' */], 3);
export const s_2_11: Ptr = byteArray([97 /* 'a' */, 106 /* 'j' */, 0xc4, 0x85, 99 /* 'c' */], 5);
export const s_2_12: Ptr = byteArray([101 /* 'e' */], 1);
export const s_2_13: Ptr = byteArray([0xc4, 0x85, 99 /* 'c' */, 101 /* 'e' */], 4);
export const s_2_14: Ptr = byteArray([97 /* 'a' */, 106 /* 'j' */, 0xc4, 0x85, 99 /* 'c' */, 101 /* 'e' */], 6);
export const s_2_15: Ptr = byteArray([115 /* 's' */, 122 /* 'z' */, 0xc4, 0x85, 99 /* 'c' */, 101 /* 'e' */], 6);
export const s_2_16: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */], 2);
export const s_2_17: Ptr = byteArray([99 /* 'c' */, 105 /* 'i' */, 101 /* 'e' */], 3);
export const s_2_18: Ptr = byteArray([97 /* 'a' */, 99 /* 'c' */, 105 /* 'i' */, 101 /* 'e' */], 4);
export const s_2_19: Ptr = byteArray([101 /* 'e' */, 99 /* 'c' */, 105 /* 'i' */, 101 /* 'e' */], 4);
export const s_2_20: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 105 /* 'i' */, 101 /* 'e' */], 4);
export const s_2_21: Ptr = byteArray([97 /* 'a' */, 106 /* 'j' */, 99 /* 'c' */, 105 /* 'i' */, 101 /* 'e' */], 5);
export const s_2_22: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */, 0xc5, 0x9b, 99 /* 'c' */, 105 /* 'i' */, 101 /* 'e' */], 7);
export const s_2_23: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 105 /* 'i' */, 0xc5, 0x9b, 99 /* 'c' */, 105 /* 'i' */, 101 /* 'e' */], 8);
export const s_2_24: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 108 /* 'l' */, 105 /* 'i' */, 0xc5, 0x9b, 99 /* 'c' */, 105 /* 'i' */, 101 /* 'e' */], 9);
export const s_2_25: Ptr = byteArray([105 /* 'i' */, 108 /* 'l' */, 105 /* 'i' */, 0xc5, 0x9b, 99 /* 'c' */, 105 /* 'i' */, 101 /* 'e' */], 8);
export const s_2_26: Ptr = byteArray([0xc5, 0x82, 121 /* 'y' */, 0xc5, 0x9b, 99 /* 'c' */, 105 /* 'i' */, 101 /* 'e' */], 8);
export const s_2_27: Ptr = byteArray([97 /* 'a' */, 0xc5, 0x82, 121 /* 'y' */, 0xc5, 0x9b, 99 /* 'c' */, 105 /* 'i' */, 101 /* 'e' */], 9);
export const s_2_28: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 0xc5, 0x82, 121 /* 'y' */, 0xc5, 0x9b, 99 /* 'c' */, 105 /* 'i' */, 101 /* 'e' */], 10);
export const s_2_29: Ptr = byteArray([105 /* 'i' */, 0xc5, 0x82, 121 /* 'y' */, 0xc5, 0x9b, 99 /* 'c' */, 105 /* 'i' */, 101 /* 'e' */], 9);
export const s_2_30: Ptr = byteArray([115 /* 's' */, 122 /* 'z' */, 101 /* 'e' */], 3);
export const s_2_31: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 106 /* 'j' */, 115 /* 's' */, 122 /* 'z' */, 101 /* 'e' */], 6);
export const s_2_32: Ptr = byteArray([97 /* 'a' */, 99 /* 'c' */, 104 /* 'h' */], 3);
export const s_2_33: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 99 /* 'c' */, 104 /* 'h' */], 4);
export const s_2_34: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 104 /* 'h' */], 3);
export const s_2_35: Ptr = byteArray([121 /* 'y' */, 99 /* 'c' */, 104 /* 'h' */], 3);
export const s_2_36: Ptr = byteArray([105 /* 'i' */], 1);
export const s_2_37: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 105 /* 'i' */], 3);
export const s_2_38: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 108 /* 'l' */, 105 /* 'i' */], 4);
export const s_2_39: Ptr = byteArray([105 /* 'i' */, 108 /* 'l' */, 105 /* 'i' */], 3);
export const s_2_40: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 105 /* 'i' */], 3);
export const s_2_41: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 109 /* 'm' */, 105 /* 'i' */], 4);
export const s_2_42: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 105 /* 'i' */], 3);
export const s_2_43: Ptr = byteArray([121 /* 'y' */, 109 /* 'm' */, 105 /* 'i' */], 3);
export const s_2_44: Ptr = byteArray([111 /* 'o' */, 119 /* 'w' */, 105 /* 'i' */], 3);
export const s_2_45: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 119 /* 'w' */, 105 /* 'i' */], 4);
export const s_2_46: Ptr = byteArray([97 /* 'a' */, 106 /* 'j' */], 2);
export const s_2_47: Ptr = byteArray([101 /* 'e' */, 106 /* 'j' */], 2);
export const s_2_48: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 106 /* 'j' */], 3);
export const s_2_49: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */], 2);
export const s_2_50: Ptr = byteArray([97 /* 'a' */, 0xc5, 0x82, 97 /* 'a' */, 109 /* 'm' */], 5);
export const s_2_51: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 0xc5, 0x82, 97 /* 'a' */, 109 /* 'm' */], 6);
export const s_2_52: Ptr = byteArray([105 /* 'i' */, 0xc5, 0x82, 97 /* 'a' */, 109 /* 'm' */], 5);
export const s_2_53: Ptr = byteArray([101 /* 'e' */, 109 /* 'm' */], 2);
export const s_2_54: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 109 /* 'm' */], 3);
export const s_2_55: Ptr = byteArray([97 /* 'a' */, 0xc5, 0x82, 101 /* 'e' */, 109 /* 'm' */], 5);
export const s_2_56: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 0xc5, 0x82, 101 /* 'e' */, 109 /* 'm' */], 6);
export const s_2_57: Ptr = byteArray([105 /* 'i' */, 0xc5, 0x82, 101 /* 'e' */, 109 /* 'm' */], 5);
export const s_2_58: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */], 2);
export const s_2_59: Ptr = byteArray([111 /* 'o' */, 109 /* 'm' */], 2);
export const s_2_60: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 109 /* 'm' */], 3);
export const s_2_61: Ptr = byteArray([121 /* 'y' */, 109 /* 'm' */], 2);
export const s_2_62: Ptr = byteArray([111 /* 'o' */], 1);
export const s_2_63: Ptr = byteArray([101 /* 'e' */, 103 /* 'g' */, 111 /* 'o' */], 3);
export const s_2_64: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 103 /* 'g' */, 111 /* 'o' */], 4);
export const s_2_65: Ptr = byteArray([97 /* 'a' */, 0xc5, 0x82, 111 /* 'o' */], 4);
export const s_2_66: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 0xc5, 0x82, 111 /* 'o' */], 5);
export const s_2_67: Ptr = byteArray([105 /* 'i' */, 0xc5, 0x82, 111 /* 'o' */], 4);
export const s_2_68: Ptr = byteArray([117 /* 'u' */], 1);
export const s_2_69: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */], 2);
export const s_2_70: Ptr = byteArray([101 /* 'e' */, 109 /* 'm' */, 117 /* 'u' */], 3);
export const s_2_71: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 109 /* 'm' */, 117 /* 'u' */], 4);
export const s_2_72: Ptr = byteArray([0xc3, 0xb3, 119 /* 'w' */], 3);
export const s_2_73: Ptr = byteArray([121 /* 'y' */], 1);
export const s_2_74: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 121 /* 'y' */], 3);
export const s_2_75: Ptr = byteArray([101 /* 'e' */, 109 /* 'm' */, 121 /* 'y' */], 3);
export const s_2_76: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 121 /* 'y' */], 3);
export const s_2_77: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */, 0xc5, 0x9b, 109 /* 'm' */, 121 /* 'y' */], 6);
export const s_2_78: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 105 /* 'i' */, 0xc5, 0x9b, 109 /* 'm' */, 121 /* 'y' */], 7);
export const s_2_79: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 108 /* 'l' */, 105 /* 'i' */, 0xc5, 0x9b, 109 /* 'm' */, 121 /* 'y' */], 8);
export const s_2_80: Ptr = byteArray([105 /* 'i' */, 108 /* 'l' */, 105 /* 'i' */, 0xc5, 0x9b, 109 /* 'm' */, 121 /* 'y' */], 7);
export const s_2_81: Ptr = byteArray([0xc5, 0x82, 121 /* 'y' */, 0xc5, 0x9b, 109 /* 'm' */, 121 /* 'y' */], 7);
export const s_2_82: Ptr = byteArray([97 /* 'a' */, 0xc5, 0x82, 121 /* 'y' */, 0xc5, 0x9b, 109 /* 'm' */, 121 /* 'y' */], 8);
export const s_2_83: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 0xc5, 0x82, 121 /* 'y' */, 0xc5, 0x9b, 109 /* 'm' */, 121 /* 'y' */], 9);
export const s_2_84: Ptr = byteArray([105 /* 'i' */, 0xc5, 0x82, 121 /* 'y' */, 0xc5, 0x9b, 109 /* 'm' */, 121 /* 'y' */], 8);
export const s_2_85: Ptr = byteArray([97 /* 'a' */, 0xc5, 0x82, 121 /* 'y' */], 4);
export const s_2_86: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 0xc5, 0x82, 121 /* 'y' */], 5);
export const s_2_87: Ptr = byteArray([105 /* 'i' */, 0xc5, 0x82, 121 /* 'y' */], 4);
export const s_2_88: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 122 /* 'z' */], 3);
export const s_2_89: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 122 /* 'z' */], 3);
export const s_2_90: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 122 /* 'z' */], 3);
export const s_2_91: Ptr = byteArray([97 /* 'a' */, 0xc5, 0x82], 3);
export const s_2_92: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 0xc5, 0x82], 4);
export const s_2_93: Ptr = byteArray([105 /* 'i' */, 0xc5, 0x82], 3);
export const s_2_94: Ptr = byteArray([0xc4, 0x85], 2);
export const s_2_95: Ptr = byteArray([0xc4, 0x85, 99 /* 'c' */, 0xc4, 0x85], 5);
export const s_2_96: Ptr = byteArray([97 /* 'a' */, 106 /* 'j' */, 0xc4, 0x85, 99 /* 'c' */, 0xc4, 0x85], 7);
export const s_2_97: Ptr = byteArray([115 /* 's' */, 122 /* 'z' */, 0xc4, 0x85, 99 /* 'c' */, 0xc4, 0x85], 7);
export const s_2_98: Ptr = byteArray([105 /* 'i' */, 0xc4, 0x85], 3);
export const s_2_99: Ptr = byteArray([97 /* 'a' */, 106 /* 'j' */, 0xc4, 0x85], 4);
export const s_2_100: Ptr = byteArray([115 /* 's' */, 122 /* 'z' */, 0xc4, 0x85], 4);
export const s_2_101: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 106 /* 'j' */, 115 /* 's' */, 122 /* 'z' */, 0xc4, 0x85], 7);
export const s_2_102: Ptr = byteArray([97 /* 'a' */, 0xc4, 0x87], 3);
export const s_2_103: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 0xc4, 0x87], 4);
export const s_2_104: Ptr = byteArray([105 /* 'i' */, 0xc4, 0x87], 3);
export const s_2_105: Ptr = byteArray([0xc4, 0x85, 0xc4, 0x87], 4);
export const s_2_106: Ptr = byteArray([97 /* 'a' */, 0xc5, 0x9b, 0xc4, 0x87], 5);
export const s_2_107: Ptr = byteArray([101 /* 'e' */, 0xc5, 0x9b, 0xc4, 0x87], 5);
export const s_2_108: Ptr = byteArray([0xc4, 0x99], 2);
export const s_2_109: Ptr = byteArray([115 /* 's' */, 122 /* 'z' */, 0xc4, 0x99], 4);
export const s_2_110: Ptr = byteArray([0xc5, 0x82, 97 /* 'a' */, 0xc5, 0x9b], 5);
export const s_2_111: Ptr = byteArray([97 /* 'a' */, 0xc5, 0x82, 97 /* 'a' */, 0xc5, 0x9b], 6);
export const s_2_112: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 0xc5, 0x82, 97 /* 'a' */, 0xc5, 0x9b], 7);
export const s_2_113: Ptr = byteArray([105 /* 'i' */, 0xc5, 0x82, 97 /* 'a' */, 0xc5, 0x9b], 6);
export const s_2_114: Ptr = byteArray([0xc5, 0x82, 101 /* 'e' */, 0xc5, 0x9b], 5);
export const s_2_115: Ptr = byteArray([97 /* 'a' */, 0xc5, 0x82, 101 /* 'e' */, 0xc5, 0x9b], 6);
export const s_2_116: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 0xc5, 0x82, 101 /* 'e' */, 0xc5, 0x9b], 7);
export const s_2_117: Ptr = byteArray([105 /* 'i' */, 0xc5, 0x82, 101 /* 'e' */, 0xc5, 0x9b], 6);
export const a_2: among[] = structArray(among, 118, [{ s_size: 1, s: s_2_0, substring_i: 0, result: 1, function: 1 }, { s_size: 4, s: s_2_1, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_2_2, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_2_3, substring_i: -2, result: 2, function: 0 }, { s_size: 2, s: s_2_4, substring_i: -4, result: 1, function: 1 }, { s_size: 3, s: s_2_5, substring_i: -5, result: 1, function: 0 }, { s_size: 6, s: s_2_6, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_2_7, substring_i: -7, result: 1, function: 0 }, { s_size: 5, s: s_2_8, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_2_9, substring_i: -9, result: 1, function: 0 }, { s_size: 3, s: s_2_10, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_11, substring_i: -1, result: 1, function: 0 }, { s_size: 1, s: s_2_12, substring_i: 0, result: 1, function: 1 }, { s_size: 4, s: s_2_13, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_2_14, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_2_15, substring_i: -2, result: 2, function: 0 }, { s_size: 2, s: s_2_16, substring_i: -4, result: 1, function: 1 }, { s_size: 3, s: s_2_17, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_2_18, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_2_19, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_2_20, substring_i: -3, result: 1, function: 0 }, { s_size: 5, s: s_2_21, substring_i: -4, result: 1, function: 0 }, { s_size: 7, s: s_2_22, substring_i: -5, result: 4, function: 0 }, { s_size: 8, s: s_2_23, substring_i: -1, result: 1, function: 0 }, { s_size: 9, s: s_2_24, substring_i: -2, result: 1, function: 0 }, { s_size: 8, s: s_2_25, substring_i: -3, result: 1, function: 0 }, { s_size: 8, s: s_2_26, substring_i: -9, result: 4, function: 0 }, { s_size: 9, s: s_2_27, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_2_28, substring_i: -1, result: 1, function: 0 }, { s_size: 9, s: s_2_29, substring_i: -3, result: 1, function: 0 }, { s_size: 3, s: s_2_30, substring_i: -18, result: 1, function: 0 }, { s_size: 6, s: s_2_31, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_2_32, substring_i: 0, result: 1, function: 1 }, { s_size: 4, s: s_2_33, substring_i: -1, result: 1, function: 1 }, { s_size: 3, s: s_2_34, substring_i: 0, result: 5, function: 0 }, { s_size: 3, s: s_2_35, substring_i: 0, result: 5, function: 0 }, { s_size: 1, s: s_2_36, substring_i: 0, result: 1, function: 1 }, { s_size: 3, s: s_2_37, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_2_38, substring_i: -2, result: 1, function: 0 }, { s_size: 3, s: s_2_39, substring_i: -3, result: 1, function: 0 }, { s_size: 3, s: s_2_40, substring_i: -4, result: 1, function: 1 }, { s_size: 4, s: s_2_41, substring_i: -1, result: 1, function: 1 }, { s_size: 3, s: s_2_42, substring_i: -6, result: 5, function: 0 }, { s_size: 3, s: s_2_43, substring_i: -7, result: 5, function: 0 }, { s_size: 3, s: s_2_44, substring_i: -8, result: 1, function: 1 }, { s_size: 4, s: s_2_45, substring_i: -1, result: 1, function: 1 }, { s_size: 2, s: s_2_46, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_47, substring_i: 0, result: 5, function: 0 }, { s_size: 3, s: s_2_48, substring_i: -1, result: 5, function: 0 }, { s_size: 2, s: s_2_49, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_50, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_2_51, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_2_52, substring_i: -3, result: 1, function: 0 }, { s_size: 2, s: s_2_53, substring_i: 0, result: 1, function: 1 }, { s_size: 3, s: s_2_54, substring_i: -1, result: 1, function: 1 }, { s_size: 5, s: s_2_55, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_2_56, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_2_57, substring_i: -4, result: 1, function: 0 }, { s_size: 2, s: s_2_58, substring_i: 0, result: 5, function: 0 }, { s_size: 2, s: s_2_59, substring_i: 0, result: 1, function: 1 }, { s_size: 3, s: s_2_60, substring_i: -1, result: 1, function: 1 }, { s_size: 2, s: s_2_61, substring_i: 0, result: 5, function: 0 }, { s_size: 1, s: s_2_62, substring_i: 0, result: 1, function: 1 }, { s_size: 3, s: s_2_63, substring_i: -1, result: 5, function: 0 }, { s_size: 4, s: s_2_64, substring_i: -1, result: 5, function: 0 }, { s_size: 4, s: s_2_65, substring_i: -3, result: 1, function: 0 }, { s_size: 5, s: s_2_66, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_2_67, substring_i: -5, result: 1, function: 0 }, { s_size: 1, s: s_2_68, substring_i: 0, result: 1, function: 1 }, { s_size: 2, s: s_2_69, substring_i: -1, result: 1, function: 1 }, { s_size: 3, s: s_2_70, substring_i: -2, result: 5, function: 0 }, { s_size: 4, s: s_2_71, substring_i: -1, result: 5, function: 0 }, { s_size: 3, s: s_2_72, substring_i: 0, result: 1, function: 1 }, { s_size: 1, s: s_2_73, substring_i: 0, result: 5, function: 0 }, { s_size: 3, s: s_2_74, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_2_75, substring_i: -2, result: 1, function: 0 }, { s_size: 3, s: s_2_76, substring_i: -3, result: 1, function: 0 }, { s_size: 6, s: s_2_77, substring_i: -4, result: 4, function: 0 }, { s_size: 7, s: s_2_78, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_2_79, substring_i: -2, result: 1, function: 0 }, { s_size: 7, s: s_2_80, substring_i: -3, result: 1, function: 0 }, { s_size: 7, s: s_2_81, substring_i: -8, result: 4, function: 0 }, { s_size: 8, s: s_2_82, substring_i: -1, result: 1, function: 0 }, { s_size: 9, s: s_2_83, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_2_84, substring_i: -3, result: 1, function: 0 }, { s_size: 4, s: s_2_85, substring_i: -12, result: 1, function: 0 }, { s_size: 5, s: s_2_86, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_2_87, substring_i: -14, result: 1, function: 0 }, { s_size: 3, s: s_2_88, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_89, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_90, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_91, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_92, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_2_93, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_94, substring_i: 0, result: 1, function: 1 }, { s_size: 5, s: s_2_95, substring_i: -1, result: 1, function: 0 }, { s_size: 7, s: s_2_96, substring_i: -1, result: 1, function: 0 }, { s_size: 7, s: s_2_97, substring_i: -2, result: 2, function: 0 }, { s_size: 3, s: s_2_98, substring_i: -4, result: 1, function: 1 }, { s_size: 4, s: s_2_99, substring_i: -5, result: 1, function: 0 }, { s_size: 4, s: s_2_100, substring_i: -6, result: 3, function: 0 }, { s_size: 7, s: s_2_101, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_2_102, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_103, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_104, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_105, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_106, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_107, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_108, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_109, substring_i: -1, result: 2, function: 0 }, { s_size: 5, s: s_2_110, substring_i: 0, result: 4, function: 0 }, { s_size: 6, s: s_2_111, substring_i: -1, result: 1, function: 0 }, { s_size: 7, s: s_2_112, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_2_113, substring_i: -3, result: 1, function: 0 }, { s_size: 5, s: s_2_114, substring_i: 0, result: 4, function: 0 }, { s_size: 6, s: s_2_115, substring_i: -1, result: 1, function: 0 }, { s_size: 7, s: s_2_116, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_2_117, substring_i: -3, result: 1, function: 0 }]);
export const s_3_0: Ptr = byteArray([0xc5, 0x84], 2);
export const s_3_1: Ptr = byteArray([0xc4, 0x87], 2);
export const s_3_2: Ptr = byteArray([0xc5, 0x9b], 2);
export const s_3_3: Ptr = byteArray([0xc5, 0xba], 2);
export const a_3: among[] = structArray(among, 4, [{ s_size: 2, s: s_3_0, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_3_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_2, substring_i: 0, result: 3, function: 0 }, { s_size: 2, s: s_3_3, substring_i: 0, result: 4, function: 0 }]);
export const g_v: Ptr = byteArray([17, 65, 16, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 0, 16, 0, 0, 1], 24);

export function r_mark_regions(z: SN_env): number {
  (z as any as SN_local).i_p1 = z.l;
  {
    const ret: number = out_grouping_U(z, g_v, 97, 281, 1);
    if (ret < 0) {
      return 0;
    }
    z.c += ret;
  }
  {
    const ret: number = in_grouping_U(z, g_v, 97, 281, 1);
    if (ret < 0) {
      return 0;
    }
    z.c += ret;
  }
  (z as any as SN_local).i_p1 = z.c;
  return 1;
}

export function r_R1(z: SN_env): number {
  return +((z as any as SN_local).i_p1 <= z.c);
}

export function r_remove_endings(z: SN_env): number {
  let v_1: number = 0;
  let v_3: number = 0;
  let v_5: number = 0;
  let among_var: number = 0;
  {
    lab0: {
      v_1 = z.l - z.c;
      {
        let v_2: number = 0;
        if (z.c < (z as any as SN_local).i_p1) {
          break lab0;
        }
        v_2 = z.lb;
        z.lb = (z as any as SN_local).i_p1;
        z.ket = z.c;
        if (find_among_b(z, firstOf(a_0), 5, null) === 0) {
          z.lb = v_2;
          break lab0;
        }
        z.bra = z.c;
        z.lb = v_2;
      }
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
    }
    z.c = z.l - v_1;
  }
  z.ket = z.c;
  among_var = find_among_b(z, firstOf(a_2), 118, r_R1);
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
      do {
        lab1: {
          v_3 = z.l - z.c;
          {
            const v_4: number = z.l - z.c;
            {
              const ret: number = r_R1(z);
              if (ret === 0) {
                break lab1;
              }
              if (ret < 0) {
                return ret;
              }
            }
            z.c = z.l - v_4;
            {
              const ret: number = slice_del(z);
              if (ret < 0) {
                return ret;
              }
            }
          }
          break;
        }
        z.c = z.l - v_3;
        {
          const ret: number = slice_from_s(z, 1, s_1);
          if (ret < 0) {
            return ret;
          }
        }
      } while (false);
      break;
    case 4:
      {
        const ret: number = slice_from_s(z, 2, s_2);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 5:
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      {
        lab2: {
          v_5 = z.l - z.c;
          z.ket = z.c;
          if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 99 && z.p.$u8(z.c - 1) !== 122) {
            z.c = z.l - v_5;
            break lab2;
          }
          among_var = find_among_b(z, firstOf(a_1), 5, null);
          if (among_var === 0) {
            z.c = z.l - v_5;
            break lab2;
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
                const ret: number = slice_from_s(z, 1, s_3);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
          }
        }
      }
      break;
  }
  return 1;
}

export function r_normalize_consonant(z: SN_env): number {
  let among_var: number = 0;
  lab0: {
    z.ket = z.c;
    among_var = find_among_b(z, firstOf(a_3), 4, null);
    if (among_var === 0) {
      return 0;
    }
    z.bra = z.c;
    if (z.c > z.lb) {
      break lab0;
    }
    return 0;
  }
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
        const ret: number = slice_from_s(z, 1, s_6);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
      {
        const ret: number = slice_from_s(z, 1, s_7);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function polish_UTF_8_stem(z: SN_env): number {
  let v_2: number = 0;
  {
    const v_1: number = z.c;
    {
      const ret: number = r_mark_regions(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_1;
  }
  do {
    lab0: {
      v_2 = z.c;
      {
        const ret: number = skip_utf8(z.p, z.c, z.l, 2);
        if (ret < 0) {
          break lab0;
        }
        z.c = ret;
      }
      z.lb = z.c;
      z.c = z.l;
      {
        const ret: number = r_remove_endings(z);
        if (ret === 0) {
          break lab0;
        }
        if (ret < 0) {
          return ret;
        }
      }
      z.c = z.lb;
      break;
    }
    z.c = v_2;
    z.lb = z.c;
    z.c = z.l;
    {
      const ret: number = r_normalize_consonant(z);
      if (ret <= 0) {
        return ret;
      }
    }
    z.c = z.lb;
  } while (false);
  return 1;
}

export function polish_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).i_p1 = 0;
  }
  return z;
}

export function polish_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
