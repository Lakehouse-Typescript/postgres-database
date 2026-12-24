// Generated from lithuanian.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { eq_s_b, find_among_b, in_grouping_U, len_utf8, out_grouping_U, slice_del, slice_from_s } from './utilities.ts';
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

export const s_0: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 116 /* 't' */, 0xc4, 0x97], 5);
export const s_1: Ptr = byteArray([117 /* 'u' */, 111 /* 'o' */, 116 /* 't' */, 0xc4, 0x97], 5);
export const s_2: Ptr = byteArray([0xc4, 0x97, 106 /* 'j' */, 105 /* 'i' */, 109 /* 'm' */, 97 /* 'a' */, 115 /* 's' */], 7);
export const s_3: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 121 /* 'y' */, 115 /* 's' */], 4);
export const s_4: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 121 /* 'y' */, 115 /* 's' */], 4);
export const s_5: Ptr = byteArray([97 /* 'a' */, 118 /* 'v' */, 105 /* 'i' */, 109 /* 'm' */, 97 /* 'a' */, 115 /* 's' */], 6);
export const s_6: Ptr = byteArray([111 /* 'o' */, 106 /* 'j' */, 105 /* 'i' */, 109 /* 'm' */, 97 /* 'a' */, 115 /* 's' */], 6);
export const s_7: Ptr = byteArray([111 /* 'o' */, 107 /* 'k' */, 97 /* 'a' */, 116 /* 't' */, 0xc4, 0x97], 6);
export const s_8: Ptr = byteArray([116 /* 't' */], 1);
export const s_9: Ptr = byteArray([100 /* 'd' */], 1);
export const s_10: Ptr = byteArray([103 /* 'g' */, 100 /* 'd' */], 2);
export const s_11: Ptr = byteArray([103 /* 'g' */], 1);
export const s_0_0: Ptr = byteArray([97 /* 'a' */], 1);
export const s_0_1: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */], 2);
export const s_0_2: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */, 110 /* 'n' */, 97 /* 'a' */], 4);
export const s_0_3: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 115 /* 's' */, 110 /* 'n' */, 97 /* 'a' */], 5);
export const s_0_4: Ptr = byteArray([117 /* 'u' */, 111 /* 'o' */, 115 /* 's' */, 110 /* 'n' */, 97 /* 'a' */], 5);
export const s_0_5: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */, 111 /* 'o' */, 115 /* 's' */, 110 /* 'n' */, 97 /* 'a' */], 6);
export const s_0_6: Ptr = byteArray([121 /* 'y' */, 115 /* 's' */, 110 /* 'n' */, 97 /* 'a' */], 4);
export const s_0_7: Ptr = byteArray([0xc4, 0x97, 115 /* 's' */, 110 /* 'n' */, 97 /* 'a' */], 5);
export const s_0_8: Ptr = byteArray([101 /* 'e' */], 1);
export const s_0_9: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */], 2);
export const s_0_10: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 105 /* 'i' */, 101 /* 'e' */], 4);
export const s_0_11: Ptr = byteArray([111 /* 'o' */, 106 /* 'j' */, 101 /* 'e' */], 3);
export const s_0_12: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 106 /* 'j' */, 101 /* 'e' */], 4);
export const s_0_13: Ptr = byteArray([117 /* 'u' */, 106 /* 'j' */, 101 /* 'e' */], 3);
export const s_0_14: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */, 106 /* 'j' */, 101 /* 'e' */], 4);
export const s_0_15: Ptr = byteArray([121 /* 'y' */, 106 /* 'j' */, 101 /* 'e' */], 3);
export const s_0_16: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 121 /* 'y' */, 106 /* 'j' */, 101 /* 'e' */], 5);
export const s_0_17: Ptr = byteArray([0xc4, 0x97, 106 /* 'j' */, 101 /* 'e' */], 4);
export const s_0_18: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 101 /* 'e' */], 3);
export const s_0_19: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 109 /* 'm' */, 101 /* 'e' */], 4);
export const s_0_20: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 4);
export const s_0_21: Ptr = byteArray([111 /* 'o' */, 109 /* 'm' */, 101 /* 'e' */], 3);
export const s_0_22: Ptr = byteArray([0xc4, 0x97, 109 /* 'm' */, 101 /* 'e' */], 4);
export const s_0_23: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 109 /* 'm' */, 0xc4, 0x97, 109 /* 'm' */, 101 /* 'e' */], 7);
export const s_0_24: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */, 101 /* 'e' */], 3);
export const s_0_25: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 115 /* 's' */, 101 /* 'e' */], 4);
export const s_0_26: Ptr = byteArray([117 /* 'u' */, 111 /* 'o' */, 115 /* 's' */, 101 /* 'e' */], 4);
export const s_0_27: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */, 111 /* 'o' */, 115 /* 's' */, 101 /* 'e' */], 5);
export const s_0_28: Ptr = byteArray([121 /* 'y' */, 115 /* 's' */, 101 /* 'e' */], 3);
export const s_0_29: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 121 /* 'y' */, 115 /* 's' */, 101 /* 'e' */], 5);
export const s_0_30: Ptr = byteArray([0xc4, 0x97, 115 /* 's' */, 101 /* 'e' */], 4);
export const s_0_31: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 3);
export const s_0_32: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_0_33: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 3);
export const s_0_34: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_0_35: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_0_36: Ptr = byteArray([111 /* 'o' */, 116 /* 't' */, 101 /* 'e' */], 3);
export const s_0_37: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_0_38: Ptr = byteArray([0xc4, 0x97, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_0_39: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 109 /* 'm' */, 0xc4, 0x97, 116 /* 't' */, 101 /* 'e' */], 7);
export const s_0_40: Ptr = byteArray([105 /* 'i' */], 1);
export const s_0_41: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */], 2);
export const s_0_42: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 105 /* 'i' */], 3);
export const s_0_43: Ptr = byteArray([101 /* 'e' */, 105 /* 'i' */], 2);
export const s_0_44: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 109 /* 'm' */, 101 /* 'e' */, 105 /* 'i' */], 5);
export const s_0_45: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */], 2);
export const s_0_46: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 105 /* 'i' */], 3);
export const s_0_47: Ptr = byteArray([117 /* 'u' */, 109 /* 'm' */, 105 /* 'i' */], 3);
export const s_0_48: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */, 109 /* 'm' */, 105 /* 'i' */], 4);
export const s_0_49: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */], 2);
export const s_0_50: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 105 /* 'i' */], 3);
export const s_0_51: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 115 /* 's' */, 105 /* 'i' */], 4);
export const s_0_52: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 105 /* 'i' */], 3);
export const s_0_53: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */, 105 /* 'i' */], 4);
export const s_0_54: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */, 105 /* 'i' */], 5);
export const s_0_55: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 105 /* 'i' */], 3);
export const s_0_56: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */, 105 /* 'i' */], 4);
export const s_0_57: Ptr = byteArray([101 /* 'e' */, 105 /* 'i' */, 115 /* 's' */, 105 /* 'i' */], 4);
export const s_0_58: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 109 /* 'm' */, 101 /* 'e' */, 105 /* 'i' */, 115 /* 's' */, 105 /* 'i' */], 7);
export const s_0_59: Ptr = byteArray([117 /* 'u' */, 105 /* 'i' */, 115 /* 's' */, 105 /* 'i' */], 4);
export const s_0_60: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */, 105 /* 'i' */], 3);
export const s_0_61: Ptr = byteArray([0xc4, 0x97, 106 /* 'j' */, 111 /* 'o' */, 115 /* 's' */, 105 /* 'i' */], 6);
export const s_0_62: Ptr = byteArray([117 /* 'u' */, 111 /* 'o' */, 115 /* 's' */, 105 /* 'i' */], 4);
export const s_0_63: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */, 111 /* 'o' */, 115 /* 's' */, 105 /* 'i' */], 5);
export const s_0_64: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 117 /* 'u' */, 111 /* 'o' */, 115 /* 's' */, 105 /* 'i' */], 6);
export const s_0_65: Ptr = byteArray([117 /* 'u' */, 115 /* 's' */, 105 /* 'i' */], 3);
export const s_0_66: Ptr = byteArray([97 /* 'a' */, 117 /* 'u' */, 115 /* 's' */, 105 /* 'i' */], 4);
export const s_0_67: Ptr = byteArray([0xc4, 0x8d, 105 /* 'i' */, 97 /* 'a' */, 117 /* 'u' */, 115 /* 's' */, 105 /* 'i' */], 7);
export const s_0_68: Ptr = byteArray([0xc4, 0x85, 115 /* 's' */, 105 /* 'i' */], 4);
export const s_0_69: Ptr = byteArray([0xc4, 0x97, 115 /* 's' */, 105 /* 'i' */], 4);
export const s_0_70: Ptr = byteArray([0xc5, 0xb3, 115 /* 's' */, 105 /* 'i' */], 4);
export const s_0_71: Ptr = byteArray([116 /* 't' */, 0xc5, 0xb3, 115 /* 's' */, 105 /* 'i' */], 5);
export const s_0_72: Ptr = byteArray([116 /* 't' */, 105 /* 'i' */], 2);
export const s_0_73: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 105 /* 'i' */], 4);
export const s_0_74: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 116 /* 't' */, 105 /* 'i' */], 4);
export const s_0_75: Ptr = byteArray([111 /* 'o' */, 116 /* 't' */, 105 /* 'i' */], 3);
export const s_0_76: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 116 /* 't' */, 105 /* 'i' */], 4);
export const s_0_77: Ptr = byteArray([117 /* 'u' */, 111 /* 'o' */, 116 /* 't' */, 105 /* 'i' */], 4);
export const s_0_78: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */, 111 /* 'o' */, 116 /* 't' */, 105 /* 'i' */], 5);
export const s_0_79: Ptr = byteArray([97 /* 'a' */, 117 /* 'u' */, 116 /* 't' */, 105 /* 'i' */], 4);
export const s_0_80: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 117 /* 'u' */, 116 /* 't' */, 105 /* 'i' */], 5);
export const s_0_81: Ptr = byteArray([121 /* 'y' */, 116 /* 't' */, 105 /* 'i' */], 3);
export const s_0_82: Ptr = byteArray([0xc4, 0x97, 116 /* 't' */, 105 /* 'i' */], 4);
export const s_0_83: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 108 /* 'l' */, 0xc4, 0x97, 116 /* 't' */, 105 /* 'i' */], 7);
export const s_0_84: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 0xc4, 0x97, 116 /* 't' */, 105 /* 'i' */], 6);
export const s_0_85: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 114 /* 'r' */, 0xc4, 0x97, 116 /* 't' */, 105 /* 'i' */], 7);
export const s_0_86: Ptr = byteArray([117 /* 'u' */, 105 /* 'i' */], 2);
export const s_0_87: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */, 105 /* 'i' */], 3);
export const s_0_88: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 105 /* 'i' */, 117 /* 'u' */, 105 /* 'i' */], 5);
export const s_0_89: Ptr = byteArray([111 /* 'o' */, 106 /* 'j' */], 2);
export const s_0_90: Ptr = byteArray([0xc4, 0x97, 106 /* 'j' */], 3);
export const s_0_91: Ptr = byteArray([107 /* 'k' */], 1);
export const s_0_92: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */], 2);
export const s_0_93: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 109 /* 'm' */], 3);
export const s_0_94: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 109 /* 'm' */], 3);
export const s_0_95: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */], 2);
export const s_0_96: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */], 3);
export const s_0_97: Ptr = byteArray([111 /* 'o' */, 109 /* 'm' */], 2);
export const s_0_98: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 109 /* 'm' */], 3);
export const s_0_99: Ptr = byteArray([0xc4, 0x97, 109 /* 'm' */], 3);
export const s_0_100: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 109 /* 'm' */, 0xc4, 0x97, 109 /* 'm' */], 6);
export const s_0_101: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */], 2);
export const s_0_102: Ptr = byteArray([111 /* 'o' */, 110 /* 'n' */], 2);
export const s_0_103: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */], 3);
export const s_0_104: Ptr = byteArray([117 /* 'u' */, 110 /* 'n' */], 2);
export const s_0_105: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */, 110 /* 'n' */], 3);
export const s_0_106: Ptr = byteArray([0xc4, 0x97, 110 /* 'n' */], 3);
export const s_0_107: Ptr = byteArray([111 /* 'o' */], 1);
export const s_0_108: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */], 2);
export const s_0_109: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 105 /* 'i' */, 111 /* 'o' */], 4);
export const s_0_110: Ptr = byteArray([0xc4, 0x97, 106 /* 'j' */, 111 /* 'o' */], 4);
export const s_0_111: Ptr = byteArray([117 /* 'u' */, 111 /* 'o' */], 2);
export const s_0_112: Ptr = byteArray([115 /* 's' */], 1);
export const s_0_113: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */], 2);
export const s_0_114: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 115 /* 's' */], 3);
export const s_0_115: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */], 2);
export const s_0_116: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */], 3);
export const s_0_117: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */], 2);
export const s_0_118: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 3);
export const s_0_119: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 4);
export const s_0_120: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 109 /* 'm' */, 101 /* 'e' */, 105 /* 'i' */, 115 /* 's' */], 6);
export const s_0_121: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 105 /* 'i' */, 115 /* 's' */], 4);
export const s_0_122: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 105 /* 'i' */, 109 /* 'm' */, 105 /* 'i' */, 115 /* 's' */], 6);
export const s_0_123: Ptr = byteArray([111 /* 'o' */, 109 /* 'm' */, 105 /* 'i' */, 115 /* 's' */], 4);
export const s_0_124: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 109 /* 'm' */, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_0_125: Ptr = byteArray([117 /* 'u' */, 109 /* 'm' */, 105 /* 'i' */, 115 /* 's' */], 4);
export const s_0_126: Ptr = byteArray([0xc4, 0x97, 109 /* 'm' */, 105 /* 'i' */, 115 /* 's' */], 5);
export const s_0_127: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 105 /* 'i' */, 115 /* 's' */], 4);
export const s_0_128: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 105 /* 'i' */, 115 /* 's' */], 4);
export const s_0_129: Ptr = byteArray([121 /* 'y' */, 115 /* 's' */, 105 /* 'i' */, 115 /* 's' */], 4);
export const s_0_130: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 115 /* 's' */], 3);
export const s_0_131: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 109 /* 'm' */, 115 /* 's' */], 4);
export const s_0_132: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 109 /* 'm' */, 115 /* 's' */], 4);
export const s_0_133: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 115 /* 's' */], 3);
export const s_0_134: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 105 /* 'i' */, 109 /* 'm' */, 115 /* 's' */], 5);
export const s_0_135: Ptr = byteArray([111 /* 'o' */, 109 /* 'm' */, 115 /* 's' */], 3);
export const s_0_136: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 109 /* 'm' */, 115 /* 's' */], 4);
export const s_0_137: Ptr = byteArray([117 /* 'u' */, 109 /* 'm' */, 115 /* 's' */], 3);
export const s_0_138: Ptr = byteArray([0xc4, 0x97, 109 /* 'm' */, 115 /* 's' */], 4);
export const s_0_139: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 115 /* 's' */], 3);
export const s_0_140: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */], 2);
export const s_0_141: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 115 /* 's' */], 3);
export const s_0_142: Ptr = byteArray([117 /* 'u' */, 111 /* 'o' */, 115 /* 's' */], 3);
export const s_0_143: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */, 111 /* 'o' */, 115 /* 's' */], 4);
export const s_0_144: Ptr = byteArray([117 /* 'u' */, 115 /* 's' */], 2);
export const s_0_145: Ptr = byteArray([97 /* 'a' */, 117 /* 'u' */, 115 /* 's' */], 3);
export const s_0_146: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 117 /* 'u' */, 115 /* 's' */], 4);
export const s_0_147: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */, 115 /* 's' */], 3);
export const s_0_148: Ptr = byteArray([121 /* 'y' */, 115 /* 's' */], 2);
export const s_0_149: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 121 /* 'y' */, 115 /* 's' */], 4);
export const s_0_150: Ptr = byteArray([0xc4, 0x85, 115 /* 's' */], 3);
export const s_0_151: Ptr = byteArray([105 /* 'i' */, 0xc4, 0x85, 115 /* 's' */], 4);
export const s_0_152: Ptr = byteArray([0xc4, 0x97, 115 /* 's' */], 3);
export const s_0_153: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 0xc4, 0x97, 115 /* 's' */], 5);
export const s_0_154: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 109 /* 'm' */, 0xc4, 0x97, 115 /* 's' */], 6);
export const s_0_155: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 0xc4, 0x97, 115 /* 's' */], 5);
export const s_0_156: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */, 109 /* 'm' */, 0xc4, 0x97, 115 /* 's' */], 6);
export const s_0_157: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 109 /* 'm' */, 0xc4, 0x97, 115 /* 's' */], 6);
export const s_0_158: Ptr = byteArray([111 /* 'o' */, 109 /* 'm' */, 0xc4, 0x97, 115 /* 's' */], 5);
export const s_0_159: Ptr = byteArray([0xc4, 0x97, 109 /* 'm' */, 0xc4, 0x97, 115 /* 's' */], 6);
export const s_0_160: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 109 /* 'm' */, 0xc4, 0x97, 109 /* 'm' */, 0xc4, 0x97, 115 /* 's' */], 9);
export const s_0_161: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 0xc4, 0x97, 115 /* 's' */], 5);
export const s_0_162: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 116 /* 't' */, 0xc4, 0x97, 115 /* 's' */], 6);
export const s_0_163: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 116 /* 't' */, 0xc4, 0x97, 115 /* 's' */], 6);
export const s_0_164: Ptr = byteArray([111 /* 'o' */, 116 /* 't' */, 0xc4, 0x97, 115 /* 's' */], 5);
export const s_0_165: Ptr = byteArray([0xc4, 0x97, 116 /* 't' */, 0xc4, 0x97, 115 /* 's' */], 6);
export const s_0_166: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 109 /* 'm' */, 0xc4, 0x97, 116 /* 't' */, 0xc4, 0x97, 115 /* 's' */], 9);
export const s_0_167: Ptr = byteArray([0xc5, 0xab, 115 /* 's' */], 3);
export const s_0_168: Ptr = byteArray([0xc4, 0xaf, 115 /* 's' */], 3);
export const s_0_169: Ptr = byteArray([116 /* 't' */, 0xc5, 0xb3, 115 /* 's' */], 4);
export const s_0_170: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */], 2);
export const s_0_171: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 116 /* 't' */], 3);
export const s_0_172: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */], 2);
export const s_0_173: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 116 /* 't' */], 3);
export const s_0_174: Ptr = byteArray([111 /* 'o' */, 116 /* 't' */], 2);
export const s_0_175: Ptr = byteArray([0xc4, 0x97, 116 /* 't' */], 3);
export const s_0_176: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 109 /* 'm' */, 0xc4, 0x97, 116 /* 't' */], 6);
export const s_0_177: Ptr = byteArray([117 /* 'u' */], 1);
export const s_0_178: Ptr = byteArray([97 /* 'a' */, 117 /* 'u' */], 2);
export const s_0_179: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 117 /* 'u' */], 3);
export const s_0_180: Ptr = byteArray([0xc4, 0x8d, 105 /* 'i' */, 97 /* 'a' */, 117 /* 'u' */], 5);
export const s_0_181: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */], 2);
export const s_0_182: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 105 /* 'i' */, 117 /* 'u' */], 4);
export const s_0_183: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 117 /* 'u' */], 3);
export const s_0_184: Ptr = byteArray([121 /* 'y' */], 1);
export const s_0_185: Ptr = byteArray([0xc4, 0x85], 2);
export const s_0_186: Ptr = byteArray([105 /* 'i' */, 0xc4, 0x85], 3);
export const s_0_187: Ptr = byteArray([0xc4, 0x97], 2);
export const s_0_188: Ptr = byteArray([0xc4, 0x99], 2);
export const s_0_189: Ptr = byteArray([0xc4, 0xaf], 2);
export const s_0_190: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 0xc4, 0xaf], 4);
export const s_0_191: Ptr = byteArray([0xc5, 0xb3], 2);
export const s_0_192: Ptr = byteArray([105 /* 'i' */, 0xc5, 0xb3], 3);
export const a_0: among[] = structArray(among, 193, [{ s_size: 1, s: s_0_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_0_1, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_2, substring_i: -2, result: -1, function: 0 }, { s_size: 5, s: s_0_3, substring_i: -1, result: -1, function: 0 }, { s_size: 5, s: s_0_4, substring_i: -2, result: -1, function: 0 }, { s_size: 6, s: s_0_5, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_6, substring_i: -6, result: -1, function: 0 }, { s_size: 5, s: s_0_7, substring_i: -7, result: -1, function: 0 }, { s_size: 1, s: s_0_8, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_0_9, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_10, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_11, substring_i: -3, result: -1, function: 0 }, { s_size: 4, s: s_0_12, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_13, substring_i: -5, result: -1, function: 0 }, { s_size: 4, s: s_0_14, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_15, substring_i: -7, result: -1, function: 0 }, { s_size: 5, s: s_0_16, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_17, substring_i: -9, result: -1, function: 0 }, { s_size: 3, s: s_0_18, substring_i: -10, result: -1, function: 0 }, { s_size: 4, s: s_0_19, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_20, substring_i: -12, result: -1, function: 0 }, { s_size: 3, s: s_0_21, substring_i: -13, result: -1, function: 0 }, { s_size: 4, s: s_0_22, substring_i: -14, result: -1, function: 0 }, { s_size: 7, s: s_0_23, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_24, substring_i: -16, result: -1, function: 0 }, { s_size: 4, s: s_0_25, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_26, substring_i: -2, result: -1, function: 0 }, { s_size: 5, s: s_0_27, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_28, substring_i: -20, result: -1, function: 0 }, { s_size: 5, s: s_0_29, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_30, substring_i: -22, result: -1, function: 0 }, { s_size: 3, s: s_0_31, substring_i: -23, result: -1, function: 0 }, { s_size: 4, s: s_0_32, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_33, substring_i: -25, result: -1, function: 0 }, { s_size: 4, s: s_0_34, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_35, substring_i: -2, result: -1, function: 0 }, { s_size: 3, s: s_0_36, substring_i: -28, result: -1, function: 0 }, { s_size: 4, s: s_0_37, substring_i: -29, result: -1, function: 0 }, { s_size: 4, s: s_0_38, substring_i: -30, result: -1, function: 0 }, { s_size: 7, s: s_0_39, substring_i: -1, result: -1, function: 0 }, { s_size: 1, s: s_0_40, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_0_41, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_42, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_0_43, substring_i: -3, result: -1, function: 0 }, { s_size: 5, s: s_0_44, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_0_45, substring_i: -5, result: -1, function: 0 }, { s_size: 3, s: s_0_46, substring_i: -6, result: -1, function: 0 }, { s_size: 3, s: s_0_47, substring_i: -7, result: -1, function: 0 }, { s_size: 4, s: s_0_48, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_0_49, substring_i: -9, result: -1, function: 0 }, { s_size: 3, s: s_0_50, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_51, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_52, substring_i: -3, result: -1, function: 0 }, { s_size: 4, s: s_0_53, substring_i: -1, result: -1, function: 0 }, { s_size: 5, s: s_0_54, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_55, substring_i: -6, result: -1, function: 0 }, { s_size: 4, s: s_0_56, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_57, substring_i: -2, result: -1, function: 0 }, { s_size: 7, s: s_0_58, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_59, substring_i: -4, result: -1, function: 0 }, { s_size: 3, s: s_0_60, substring_i: -11, result: -1, function: 0 }, { s_size: 6, s: s_0_61, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_62, substring_i: -2, result: -1, function: 0 }, { s_size: 5, s: s_0_63, substring_i: -1, result: -1, function: 0 }, { s_size: 6, s: s_0_64, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_65, substring_i: -16, result: -1, function: 0 }, { s_size: 4, s: s_0_66, substring_i: -1, result: -1, function: 0 }, { s_size: 7, s: s_0_67, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_68, substring_i: -19, result: -1, function: 0 }, { s_size: 4, s: s_0_69, substring_i: -20, result: -1, function: 0 }, { s_size: 4, s: s_0_70, substring_i: -21, result: -1, function: 0 }, { s_size: 5, s: s_0_71, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_0_72, substring_i: -32, result: -1, function: 0 }, { s_size: 4, s: s_0_73, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_74, substring_i: -2, result: -1, function: 0 }, { s_size: 3, s: s_0_75, substring_i: -3, result: -1, function: 0 }, { s_size: 4, s: s_0_76, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_77, substring_i: -2, result: -1, function: 0 }, { s_size: 5, s: s_0_78, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_79, substring_i: -7, result: -1, function: 0 }, { s_size: 5, s: s_0_80, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_81, substring_i: -9, result: -1, function: 0 }, { s_size: 4, s: s_0_82, substring_i: -10, result: -1, function: 0 }, { s_size: 7, s: s_0_83, substring_i: -1, result: -1, function: 0 }, { s_size: 6, s: s_0_84, substring_i: -2, result: -1, function: 0 }, { s_size: 7, s: s_0_85, substring_i: -3, result: -1, function: 0 }, { s_size: 2, s: s_0_86, substring_i: -46, result: -1, function: 0 }, { s_size: 3, s: s_0_87, substring_i: -1, result: -1, function: 0 }, { s_size: 5, s: s_0_88, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_0_89, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_90, substring_i: 0, result: -1, function: 0 }, { s_size: 1, s: s_0_91, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_0_92, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_93, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_94, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_0_95, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_96, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_0_97, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_98, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_99, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_0_100, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_0_101, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_0_102, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_103, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_0_104, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_105, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_106, substring_i: 0, result: -1, function: 0 }, { s_size: 1, s: s_0_107, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_0_108, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_109, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_110, substring_i: -3, result: -1, function: 0 }, { s_size: 2, s: s_0_111, substring_i: -4, result: -1, function: 0 }, { s_size: 1, s: s_0_112, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_0_113, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_114, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_0_115, substring_i: -3, result: -1, function: 0 }, { s_size: 3, s: s_0_116, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_0_117, substring_i: -5, result: -1, function: 0 }, { s_size: 3, s: s_0_118, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_119, substring_i: -1, result: -1, function: 0 }, { s_size: 6, s: s_0_120, substring_i: -3, result: -1, function: 0 }, { s_size: 4, s: s_0_121, substring_i: -4, result: -1, function: 0 }, { s_size: 6, s: s_0_122, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_123, substring_i: -6, result: -1, function: 0 }, { s_size: 5, s: s_0_124, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_125, substring_i: -8, result: -1, function: 0 }, { s_size: 5, s: s_0_126, substring_i: -9, result: -1, function: 0 }, { s_size: 4, s: s_0_127, substring_i: -10, result: -1, function: 0 }, { s_size: 4, s: s_0_128, substring_i: -11, result: -1, function: 0 }, { s_size: 4, s: s_0_129, substring_i: -12, result: -1, function: 0 }, { s_size: 3, s: s_0_130, substring_i: -18, result: -1, function: 0 }, { s_size: 4, s: s_0_131, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_132, substring_i: -20, result: -1, function: 0 }, { s_size: 3, s: s_0_133, substring_i: -21, result: -1, function: 0 }, { s_size: 5, s: s_0_134, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_135, substring_i: -23, result: -1, function: 0 }, { s_size: 4, s: s_0_136, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_137, substring_i: -25, result: -1, function: 0 }, { s_size: 4, s: s_0_138, substring_i: -26, result: -1, function: 0 }, { s_size: 3, s: s_0_139, substring_i: -27, result: -1, function: 0 }, { s_size: 2, s: s_0_140, substring_i: -28, result: -1, function: 0 }, { s_size: 3, s: s_0_141, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_142, substring_i: -2, result: -1, function: 0 }, { s_size: 4, s: s_0_143, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_0_144, substring_i: -32, result: -1, function: 0 }, { s_size: 3, s: s_0_145, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_146, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_147, substring_i: -3, result: -1, function: 0 }, { s_size: 2, s: s_0_148, substring_i: -36, result: -1, function: 0 }, { s_size: 4, s: s_0_149, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_150, substring_i: -38, result: -1, function: 0 }, { s_size: 4, s: s_0_151, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_152, substring_i: -40, result: -1, function: 0 }, { s_size: 5, s: s_0_153, substring_i: -1, result: -1, function: 0 }, { s_size: 6, s: s_0_154, substring_i: -1, result: -1, function: 0 }, { s_size: 5, s: s_0_155, substring_i: -3, result: -1, function: 0 }, { s_size: 6, s: s_0_156, substring_i: -1, result: -1, function: 0 }, { s_size: 6, s: s_0_157, substring_i: -2, result: -1, function: 0 }, { s_size: 5, s: s_0_158, substring_i: -6, result: -1, function: 0 }, { s_size: 6, s: s_0_159, substring_i: -7, result: -1, function: 0 }, { s_size: 9, s: s_0_160, substring_i: -1, result: -1, function: 0 }, { s_size: 5, s: s_0_161, substring_i: -9, result: -1, function: 0 }, { s_size: 6, s: s_0_162, substring_i: -1, result: -1, function: 0 }, { s_size: 6, s: s_0_163, substring_i: -11, result: -1, function: 0 }, { s_size: 5, s: s_0_164, substring_i: -12, result: -1, function: 0 }, { s_size: 6, s: s_0_165, substring_i: -13, result: -1, function: 0 }, { s_size: 9, s: s_0_166, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_167, substring_i: -55, result: -1, function: 0 }, { s_size: 3, s: s_0_168, substring_i: -56, result: -1, function: 0 }, { s_size: 4, s: s_0_169, substring_i: -57, result: -1, function: 0 }, { s_size: 2, s: s_0_170, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_171, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_0_172, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_173, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_0_174, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_175, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_0_176, substring_i: -1, result: -1, function: 0 }, { s_size: 1, s: s_0_177, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_0_178, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_179, substring_i: -1, result: -1, function: 0 }, { s_size: 5, s: s_0_180, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_0_181, substring_i: -4, result: -1, function: 0 }, { s_size: 4, s: s_0_182, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_0_183, substring_i: -2, result: -1, function: 0 }, { s_size: 1, s: s_0_184, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_0_185, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_186, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_0_187, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_0_188, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_0_189, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_0_190, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_0_191, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_192, substring_i: -1, result: -1, function: 0 }]);
export const s_1_0: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 103 /* 'g' */], 3);
export const s_1_1: Ptr = byteArray([97 /* 'a' */, 106 /* 'j' */], 2);
export const s_1_2: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 106 /* 'j' */], 3);
export const s_1_3: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 106 /* 'j' */], 3);
export const s_1_4: Ptr = byteArray([111 /* 'o' */, 106 /* 'j' */], 2);
export const s_1_5: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 106 /* 'j' */], 3);
export const s_1_6: Ptr = byteArray([117 /* 'u' */, 111 /* 'o' */, 106 /* 'j' */], 3);
export const s_1_7: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */, 111 /* 'o' */, 106 /* 'j' */], 4);
export const s_1_8: Ptr = byteArray([97 /* 'a' */, 117 /* 'u' */, 106 /* 'j' */], 3);
export const s_1_9: Ptr = byteArray([0xc4, 0x85, 106 /* 'j' */], 3);
export const s_1_10: Ptr = byteArray([105 /* 'i' */, 0xc4, 0x85, 106 /* 'j' */], 4);
export const s_1_11: Ptr = byteArray([0xc4, 0x97, 106 /* 'j' */], 3);
export const s_1_12: Ptr = byteArray([0xc5, 0xb3, 106 /* 'j' */], 3);
export const s_1_13: Ptr = byteArray([105 /* 'i' */, 0xc5, 0xb3, 106 /* 'j' */], 4);
export const s_1_14: Ptr = byteArray([111 /* 'o' */, 107 /* 'k' */], 2);
export const s_1_15: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 107 /* 'k' */], 3);
export const s_1_16: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */, 107 /* 'k' */], 3);
export const s_1_17: Ptr = byteArray([117 /* 'u' */, 108 /* 'l' */, 105 /* 'i' */, 117 /* 'u' */, 107 /* 'k' */], 5);
export const s_1_18: Ptr = byteArray([117 /* 'u' */, 0xc4, 0x8d, 105 /* 'i' */, 117 /* 'u' */, 107 /* 'k' */], 6);
export const s_1_19: Ptr = byteArray([105 /* 'i' */, 0xc5, 0xa1, 107 /* 'k' */], 4);
export const s_1_20: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */, 108 /* 'l' */], 3);
export const s_1_21: Ptr = byteArray([121 /* 'y' */, 108 /* 'l' */], 2);
export const s_1_22: Ptr = byteArray([0xc4, 0x97, 108 /* 'l' */], 3);
export const s_1_23: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */], 2);
export const s_1_24: Ptr = byteArray([100 /* 'd' */, 97 /* 'a' */, 109 /* 'm' */], 3);
export const s_1_25: Ptr = byteArray([106 /* 'j' */, 97 /* 'a' */, 109 /* 'm' */], 3);
export const s_1_26: Ptr = byteArray([122 /* 'z' */, 103 /* 'g' */, 97 /* 'a' */, 110 /* 'n' */], 4);
export const s_1_27: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 110 /* 'n' */], 3);
export const s_1_28: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 110 /* 'n' */], 3);
export const s_1_29: Ptr = byteArray([111 /* 'o' */, 112 /* 'p' */], 2);
export const s_1_30: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 112 /* 'p' */], 3);
export const s_1_31: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 115 /* 's' */], 3);
export const s_1_32: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */], 3);
export const s_1_33: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 3);
export const s_1_34: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 105 /* 'i' */, 115 /* 's' */], 4);
export const s_1_35: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */], 2);
export const s_1_36: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 115 /* 's' */], 3);
export const s_1_37: Ptr = byteArray([117 /* 'u' */, 111 /* 'o' */, 115 /* 's' */], 3);
export const s_1_38: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */, 111 /* 'o' */, 115 /* 's' */], 4);
export const s_1_39: Ptr = byteArray([97 /* 'a' */, 117 /* 'u' */, 115 /* 's' */], 3);
export const s_1_40: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 117 /* 'u' */, 115 /* 's' */], 4);
export const s_1_41: Ptr = byteArray([0xc4, 0x85, 115 /* 's' */], 3);
export const s_1_42: Ptr = byteArray([105 /* 'i' */, 0xc4, 0x85, 115 /* 's' */], 4);
export const s_1_43: Ptr = byteArray([0xc4, 0x99, 115 /* 's' */], 3);
export const s_1_44: Ptr = byteArray([117 /* 'u' */, 116 /* 't' */, 0xc4, 0x97, 97 /* 'a' */, 105 /* 'i' */, 116 /* 't' */], 7);
export const s_1_45: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */], 3);
export const s_1_46: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */], 4);
export const s_1_47: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */], 5);
export const s_1_48: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 116 /* 't' */], 3);
export const s_1_49: Ptr = byteArray([111 /* 'o' */, 116 /* 't' */], 2);
export const s_1_50: Ptr = byteArray([117 /* 'u' */, 111 /* 'o' */, 116 /* 't' */], 3);
export const s_1_51: Ptr = byteArray([105 /* 'i' */, 117 /* 'u' */, 111 /* 'o' */, 116 /* 't' */], 4);
export const s_1_52: Ptr = byteArray([121 /* 'y' */, 116 /* 't' */], 2);
export const s_1_53: Ptr = byteArray([0xc4, 0x97, 116 /* 't' */], 3);
export const s_1_54: Ptr = byteArray([121 /* 'y' */, 107 /* 'k' */, 0xc5, 0xa1, 116 /* 't' */], 5);
export const s_1_55: Ptr = byteArray([105 /* 'i' */, 97 /* 'a' */, 117 /* 'u' */], 3);
export const s_1_56: Ptr = byteArray([100 /* 'd' */, 97 /* 'a' */, 118 /* 'v' */], 3);
export const s_1_57: Ptr = byteArray([115 /* 's' */, 118 /* 'v' */], 2);
export const s_1_58: Ptr = byteArray([0xc5, 0xa1, 118 /* 'v' */], 3);
export const s_1_59: Ptr = byteArray([121 /* 'y' */, 107 /* 'k' */, 0xc5, 0xa1, 0xc4, 0x8d], 6);
export const s_1_60: Ptr = byteArray([0xc4, 0x99], 2);
export const s_1_61: Ptr = byteArray([0xc4, 0x97, 106 /* 'j' */, 0xc4, 0x99], 5);
export const a_1: among[] = structArray(among, 62, [{ s_size: 3, s: s_1_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_2, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_1_3, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_4, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_5, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_1_6, substring_i: -2, result: -1, function: 0 }, { s_size: 4, s: s_1_7, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_1_8, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_9, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_1_10, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_1_11, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_12, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_1_13, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_1_14, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_15, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_1_16, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_1_17, substring_i: -1, result: -1, function: 0 }, { s_size: 6, s: s_1_18, substring_i: -2, result: -1, function: 0 }, { s_size: 4, s: s_1_19, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_20, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_21, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_22, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_23, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_24, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_1_25, substring_i: -2, result: -1, function: 0 }, { s_size: 4, s: s_1_26, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_27, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_28, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_29, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_30, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_1_31, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_32, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_33, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_1_34, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_1_35, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_36, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_1_37, substring_i: -2, result: -1, function: 0 }, { s_size: 4, s: s_1_38, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_1_39, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_1_40, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_1_41, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_1_42, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_1_43, substring_i: 0, result: -1, function: 0 }, { s_size: 7, s: s_1_44, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_45, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_1_46, substring_i: -1, result: -1, function: 0 }, { s_size: 5, s: s_1_47, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_1_48, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_49, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_50, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_1_51, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_1_52, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_53, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_1_54, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_55, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_56, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_57, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_58, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_1_59, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_60, substring_i: 0, result: -1, function: 0 }, { s_size: 5, s: s_1_61, substring_i: -1, result: -1, function: 0 }]);
export const s_2_0: Ptr = byteArray([111 /* 'o' */, 106 /* 'j' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 5);
export const s_2_1: Ptr = byteArray([0xc4, 0x97, 106 /* 'j' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 6);
export const s_2_2: Ptr = byteArray([97 /* 'a' */, 118 /* 'v' */, 105 /* 'i' */, 109 /* 'm' */, 101 /* 'e' */], 5);
export const s_2_3: Ptr = byteArray([111 /* 'o' */, 107 /* 'k' */, 97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_2_4: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_2_5: Ptr = byteArray([117 /* 'u' */, 111 /* 'o' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_2_6: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 105 /* 'i' */, 117 /* 'u' */, 115 /* 's' */], 5);
export const s_2_7: Ptr = byteArray([111 /* 'o' */, 107 /* 'k' */, 97 /* 'a' */, 116 /* 't' */, 0xc4, 0x97, 115 /* 's' */], 7);
export const s_2_8: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 116 /* 't' */, 0xc4, 0x97, 115 /* 's' */], 6);
export const s_2_9: Ptr = byteArray([117 /* 'u' */, 111 /* 'o' */, 116 /* 't' */, 0xc4, 0x97, 115 /* 's' */], 6);
export const s_2_10: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 105 /* 'i' */, 117 /* 'u' */], 4);
export const a_2: among[] = structArray(among, 11, [{ s_size: 5, s: s_2_0, substring_i: 0, result: 7, function: 0 }, { s_size: 6, s: s_2_1, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_2_2, substring_i: 0, result: 6, function: 0 }, { s_size: 5, s: s_2_3, substring_i: 0, result: 8, function: 0 }, { s_size: 4, s: s_2_4, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_5, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_2_6, substring_i: 0, result: 5, function: 0 }, { s_size: 7, s: s_2_7, substring_i: 0, result: 8, function: 0 }, { s_size: 6, s: s_2_8, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_9, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_2_10, substring_i: 0, result: 4, function: 0 }]);
export const s_3_0: Ptr = byteArray([0xc4, 0x8d], 2);
export const s_3_1: Ptr = byteArray([100 /* 'd' */, 0xc5, 0xbe], 3);
export const a_3: among[] = structArray(among, 2, [{ s_size: 2, s: s_3_0, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_1, substring_i: 0, result: 2, function: 0 }]);
export const g_v: Ptr = byteArray([17, 65, 16, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 16, 0, 64, 1, 0, 64, 0, 0, 0, 0, 0, 0, 0, 4, 4], 35);

export function r_step1(z: SN_env): number {
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    z.ket = z.c;
    if (find_among_b(z, firstOf(a_0), 193, null) === 0) {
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

export function r_step2(z: SN_env): number {
  let v_1: number = 0;
  while (true) {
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
        if (find_among_b(z, firstOf(a_1), 62, null) === 0) {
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
      continue;
    }
    z.c = z.l - v_1;
    break;
  }
  return 1;
}

export function r_fix_conflicts(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 3 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (2621472 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_2), 11, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
      {
        const ret: number = slice_from_s(z, 5, s_0);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 5, s_1);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      {
        const ret: number = slice_from_s(z, 7, s_2);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
      {
        const ret: number = slice_from_s(z, 4, s_3);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 5:
      {
        const ret: number = slice_from_s(z, 4, s_4);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 6:
      {
        const ret: number = slice_from_s(z, 6, s_5);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 7:
      {
        const ret: number = slice_from_s(z, 6, s_6);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 8:
      {
        const ret: number = slice_from_s(z, 6, s_7);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_fix_chdz(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 141 && z.p.$u8(z.c - 1) !== 190) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_3), 2, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
      {
        const ret: number = slice_from_s(z, 1, s_8);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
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

export function r_fix_gd(z: SN_env): number {
  z.ket = z.c;
  if (eq_s_b(z, 2, s_10) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_from_s(z, 1, s_11);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function lithuanian_UTF_8_stem(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  (z as any as SN_local).i_p1 = z.l;
  {
    lab0: {
      v_1 = z.c;
      {
        lab1: {
          v_2 = z.c;
          if (z.c === z.l || z.p.$u8(z.c) !== 97 /* 'a' */) {
            z.c = v_2;
            break lab1;
          }
          z.c++;
          if (len_utf8(z.p) <= 6) {
            z.c = v_2;
            break lab1;
          }
        }
      }
      {
        const ret: number = out_grouping_U(z, g_v, 97, 371, 1);
        if (ret < 0) {
          break lab0;
        }
        z.c += ret;
      }
      {
        const ret: number = in_grouping_U(z, g_v, 97, 371, 1);
        if (ret < 0) {
          break lab0;
        }
        z.c += ret;
      }
      (z as any as SN_local).i_p1 = z.c;
    }
    z.c = v_1;
  }
  z.lb = z.c;
  z.c = z.l;
  {
    const v_3: number = z.l - z.c;
    {
      const ret: number = r_fix_conflicts(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_3;
  }
  {
    const v_4: number = z.l - z.c;
    {
      const ret: number = r_step1(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_4;
  }
  {
    const v_5: number = z.l - z.c;
    {
      const ret: number = r_fix_chdz(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_5;
  }
  {
    const v_6: number = z.l - z.c;
    {
      const ret: number = r_step2(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_6;
  }
  {
    const v_7: number = z.l - z.c;
    {
      const ret: number = r_fix_chdz(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_7;
  }
  {
    const v_8: number = z.l - z.c;
    {
      const ret: number = r_fix_gd(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_8;
  }
  z.c = z.lb;
  return 1;
}

export function lithuanian_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).i_p1 = 0;
  }
  return z;
}

export function lithuanian_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
