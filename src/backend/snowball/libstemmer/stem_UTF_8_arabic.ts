// Generated from arabic.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { eq_s, eq_s_b, find_among, find_among_b, len_utf8, skip_b_utf8, skip_utf8, slice_del, slice_from_s } from './utilities.ts';
import { SN_env } from '../../../include/snowball/libstemmer/api.ts';
import { among } from '../../../include/snowball/libstemmer/snowball_runtime.ts';
import { Layout, Ptr, bare, byteArray, elemAt, firstOf, sizeof, structArray } from '../../../runtime/c.ts';

export class SN_local extends bare(SN_env) {
  b_is_defined: number = 0;
  b_is_verb: number = 0;
  b_is_noun: number = 0;
  constructor() { super(); this.p$v = null; this.p$p = null; this.c = 0; this.l = 0; this.lb = 0; this.bra = 0; this.ket = 0; this.af = 0; }
  $copy(s: any): void { super.$copy(s); this.b_is_defined = s.b_is_defined; this.b_is_verb = s.b_is_verb; this.b_is_noun = s.b_is_noun; }
  $clear(): void { super.$clear(); this.b_is_defined = 0; this.b_is_verb = 0; this.b_is_noun = 0; }
  static at(p: SN_local, i: number): SN_local { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["b_is_defined", 32, "u8", 0], ["b_is_verb", 33, "u8", 0], ["b_is_noun", 34, "u8", 0]];
}

export const s_0: Ptr = byteArray([48 /* '0' */], 1);
export const s_1: Ptr = byteArray([49 /* '1' */], 1);
export const s_2: Ptr = byteArray([50 /* '2' */], 1);
export const s_3: Ptr = byteArray([51 /* '3' */], 1);
export const s_4: Ptr = byteArray([52 /* '4' */], 1);
export const s_5: Ptr = byteArray([53 /* '5' */], 1);
export const s_6: Ptr = byteArray([54 /* '6' */], 1);
export const s_7: Ptr = byteArray([55 /* '7' */], 1);
export const s_8: Ptr = byteArray([56 /* '8' */], 1);
export const s_9: Ptr = byteArray([57 /* '9' */], 1);
export const s_10: Ptr = byteArray([0xd8, 0xa1], 2);
export const s_11: Ptr = byteArray([0xd8, 0xa3], 2);
export const s_12: Ptr = byteArray([0xd8, 0xa5], 2);
export const s_13: Ptr = byteArray([0xd8, 0xa6], 2);
export const s_14: Ptr = byteArray([0xd8, 0xa2], 2);
export const s_15: Ptr = byteArray([0xd8, 0xa4], 2);
export const s_16: Ptr = byteArray([0xd8, 0xa7], 2);
export const s_17: Ptr = byteArray([0xd8, 0xa8], 2);
export const s_18: Ptr = byteArray([0xd8, 0xa9], 2);
export const s_19: Ptr = byteArray([0xd8, 0xaa], 2);
export const s_20: Ptr = byteArray([0xd8, 0xab], 2);
export const s_21: Ptr = byteArray([0xd8, 0xac], 2);
export const s_22: Ptr = byteArray([0xd8, 0xad], 2);
export const s_23: Ptr = byteArray([0xd8, 0xae], 2);
export const s_24: Ptr = byteArray([0xd8, 0xaf], 2);
export const s_25: Ptr = byteArray([0xd8, 0xb0], 2);
export const s_26: Ptr = byteArray([0xd8, 0xb1], 2);
export const s_27: Ptr = byteArray([0xd8, 0xb2], 2);
export const s_28: Ptr = byteArray([0xd8, 0xb3], 2);
export const s_29: Ptr = byteArray([0xd8, 0xb4], 2);
export const s_30: Ptr = byteArray([0xd8, 0xb5], 2);
export const s_31: Ptr = byteArray([0xd8, 0xb6], 2);
export const s_32: Ptr = byteArray([0xd8, 0xb7], 2);
export const s_33: Ptr = byteArray([0xd8, 0xb8], 2);
export const s_34: Ptr = byteArray([0xd8, 0xb9], 2);
export const s_35: Ptr = byteArray([0xd8, 0xba], 2);
export const s_36: Ptr = byteArray([0xd9, 0x81], 2);
export const s_37: Ptr = byteArray([0xd9, 0x82], 2);
export const s_38: Ptr = byteArray([0xd9, 0x83], 2);
export const s_39: Ptr = byteArray([0xd9, 0x84], 2);
export const s_40: Ptr = byteArray([0xd9, 0x85], 2);
export const s_41: Ptr = byteArray([0xd9, 0x86], 2);
export const s_42: Ptr = byteArray([0xd9, 0x87], 2);
export const s_43: Ptr = byteArray([0xd9, 0x88], 2);
export const s_44: Ptr = byteArray([0xd9, 0x89], 2);
export const s_45: Ptr = byteArray([0xd9, 0x8a], 2);
export const s_46: Ptr = byteArray([0xd9, 0x84, 0xd8, 0xa7], 4);
export const s_47: Ptr = byteArray([0xd9, 0x84, 0xd8, 0xa3], 4);
export const s_48: Ptr = byteArray([0xd9, 0x84, 0xd8, 0xa5], 4);
export const s_49: Ptr = byteArray([0xd9, 0x84, 0xd8, 0xa2], 4);
export const s_50: Ptr = byteArray([0xd8, 0xa1], 2);
export const s_51: Ptr = byteArray([0xd8, 0xa7], 2);
export const s_52: Ptr = byteArray([0xd9, 0x88], 2);
export const s_53: Ptr = byteArray([0xd9, 0x8a], 2);
export const s_54: Ptr = byteArray([0xd8, 0xa3], 2);
export const s_55: Ptr = byteArray([0xd8, 0xa2], 2);
export const s_56: Ptr = byteArray([0xd8, 0xa7], 2);
export const s_57: Ptr = byteArray([0xd8, 0xa5], 2);
export const s_58: Ptr = byteArray([0xd8, 0xa7], 2);
export const s_59: Ptr = byteArray([0xd8, 0xa8], 2);
export const s_60: Ptr = byteArray([0xd9, 0x83], 2);
export const s_61: Ptr = byteArray([0xd9, 0x8a], 2);
export const s_62: Ptr = byteArray([0xd8, 0xaa], 2);
export const s_63: Ptr = byteArray([0xd9, 0x86], 2);
export const s_64: Ptr = byteArray([0xd8, 0xa3], 2);
export const s_65: Ptr = byteArray([0xd8, 0xa7, 0xd8, 0xb3, 0xd8, 0xaa], 6);
export const s_66: Ptr = byteArray([0xd9, 0x86], 2);
export const s_67: Ptr = byteArray([0xd8, 0xa7, 0xd8, 0xaa], 4);
export const s_68: Ptr = byteArray([0xd8, 0xaa], 2);
export const s_69: Ptr = byteArray([0xd8, 0xa9], 2);
export const s_70: Ptr = byteArray([0xd9, 0x8a], 2);
export const s_71: Ptr = byteArray([0xd9, 0x89], 2);
export const s_72: Ptr = byteArray([0xd9, 0x8a], 2);
export const s_0_0: Ptr = byteArray([0xd9, 0x80], 2);
export const s_0_1: Ptr = byteArray([0xd9, 0x8b], 2);
export const s_0_2: Ptr = byteArray([0xd9, 0x8c], 2);
export const s_0_3: Ptr = byteArray([0xd9, 0x8d], 2);
export const s_0_4: Ptr = byteArray([0xd9, 0x8e], 2);
export const s_0_5: Ptr = byteArray([0xd9, 0x8f], 2);
export const s_0_6: Ptr = byteArray([0xd9, 0x90], 2);
export const s_0_7: Ptr = byteArray([0xd9, 0x91], 2);
export const s_0_8: Ptr = byteArray([0xd9, 0x92], 2);
export const s_0_9: Ptr = byteArray([0xd9, 0xa0], 2);
export const s_0_10: Ptr = byteArray([0xd9, 0xa1], 2);
export const s_0_11: Ptr = byteArray([0xd9, 0xa2], 2);
export const s_0_12: Ptr = byteArray([0xd9, 0xa3], 2);
export const s_0_13: Ptr = byteArray([0xd9, 0xa4], 2);
export const s_0_14: Ptr = byteArray([0xd9, 0xa5], 2);
export const s_0_15: Ptr = byteArray([0xd9, 0xa6], 2);
export const s_0_16: Ptr = byteArray([0xd9, 0xa7], 2);
export const s_0_17: Ptr = byteArray([0xd9, 0xa8], 2);
export const s_0_18: Ptr = byteArray([0xd9, 0xa9], 2);
export const s_0_19: Ptr = byteArray([0xef, 0xba, 0x80], 3);
export const s_0_20: Ptr = byteArray([0xef, 0xba, 0x81], 3);
export const s_0_21: Ptr = byteArray([0xef, 0xba, 0x82], 3);
export const s_0_22: Ptr = byteArray([0xef, 0xba, 0x83], 3);
export const s_0_23: Ptr = byteArray([0xef, 0xba, 0x84], 3);
export const s_0_24: Ptr = byteArray([0xef, 0xba, 0x85], 3);
export const s_0_25: Ptr = byteArray([0xef, 0xba, 0x86], 3);
export const s_0_26: Ptr = byteArray([0xef, 0xba, 0x87], 3);
export const s_0_27: Ptr = byteArray([0xef, 0xba, 0x88], 3);
export const s_0_28: Ptr = byteArray([0xef, 0xba, 0x89], 3);
export const s_0_29: Ptr = byteArray([0xef, 0xba, 0x8a], 3);
export const s_0_30: Ptr = byteArray([0xef, 0xba, 0x8b], 3);
export const s_0_31: Ptr = byteArray([0xef, 0xba, 0x8c], 3);
export const s_0_32: Ptr = byteArray([0xef, 0xba, 0x8d], 3);
export const s_0_33: Ptr = byteArray([0xef, 0xba, 0x8e], 3);
export const s_0_34: Ptr = byteArray([0xef, 0xba, 0x8f], 3);
export const s_0_35: Ptr = byteArray([0xef, 0xba, 0x90], 3);
export const s_0_36: Ptr = byteArray([0xef, 0xba, 0x91], 3);
export const s_0_37: Ptr = byteArray([0xef, 0xba, 0x92], 3);
export const s_0_38: Ptr = byteArray([0xef, 0xba, 0x93], 3);
export const s_0_39: Ptr = byteArray([0xef, 0xba, 0x94], 3);
export const s_0_40: Ptr = byteArray([0xef, 0xba, 0x95], 3);
export const s_0_41: Ptr = byteArray([0xef, 0xba, 0x96], 3);
export const s_0_42: Ptr = byteArray([0xef, 0xba, 0x97], 3);
export const s_0_43: Ptr = byteArray([0xef, 0xba, 0x98], 3);
export const s_0_44: Ptr = byteArray([0xef, 0xba, 0x99], 3);
export const s_0_45: Ptr = byteArray([0xef, 0xba, 0x9a], 3);
export const s_0_46: Ptr = byteArray([0xef, 0xba, 0x9b], 3);
export const s_0_47: Ptr = byteArray([0xef, 0xba, 0x9c], 3);
export const s_0_48: Ptr = byteArray([0xef, 0xba, 0x9d], 3);
export const s_0_49: Ptr = byteArray([0xef, 0xba, 0x9e], 3);
export const s_0_50: Ptr = byteArray([0xef, 0xba, 0x9f], 3);
export const s_0_51: Ptr = byteArray([0xef, 0xba, 0xa0], 3);
export const s_0_52: Ptr = byteArray([0xef, 0xba, 0xa1], 3);
export const s_0_53: Ptr = byteArray([0xef, 0xba, 0xa2], 3);
export const s_0_54: Ptr = byteArray([0xef, 0xba, 0xa3], 3);
export const s_0_55: Ptr = byteArray([0xef, 0xba, 0xa4], 3);
export const s_0_56: Ptr = byteArray([0xef, 0xba, 0xa5], 3);
export const s_0_57: Ptr = byteArray([0xef, 0xba, 0xa6], 3);
export const s_0_58: Ptr = byteArray([0xef, 0xba, 0xa7], 3);
export const s_0_59: Ptr = byteArray([0xef, 0xba, 0xa8], 3);
export const s_0_60: Ptr = byteArray([0xef, 0xba, 0xa9], 3);
export const s_0_61: Ptr = byteArray([0xef, 0xba, 0xaa], 3);
export const s_0_62: Ptr = byteArray([0xef, 0xba, 0xab], 3);
export const s_0_63: Ptr = byteArray([0xef, 0xba, 0xac], 3);
export const s_0_64: Ptr = byteArray([0xef, 0xba, 0xad], 3);
export const s_0_65: Ptr = byteArray([0xef, 0xba, 0xae], 3);
export const s_0_66: Ptr = byteArray([0xef, 0xba, 0xaf], 3);
export const s_0_67: Ptr = byteArray([0xef, 0xba, 0xb0], 3);
export const s_0_68: Ptr = byteArray([0xef, 0xba, 0xb1], 3);
export const s_0_69: Ptr = byteArray([0xef, 0xba, 0xb2], 3);
export const s_0_70: Ptr = byteArray([0xef, 0xba, 0xb3], 3);
export const s_0_71: Ptr = byteArray([0xef, 0xba, 0xb4], 3);
export const s_0_72: Ptr = byteArray([0xef, 0xba, 0xb5], 3);
export const s_0_73: Ptr = byteArray([0xef, 0xba, 0xb6], 3);
export const s_0_74: Ptr = byteArray([0xef, 0xba, 0xb7], 3);
export const s_0_75: Ptr = byteArray([0xef, 0xba, 0xb8], 3);
export const s_0_76: Ptr = byteArray([0xef, 0xba, 0xb9], 3);
export const s_0_77: Ptr = byteArray([0xef, 0xba, 0xba], 3);
export const s_0_78: Ptr = byteArray([0xef, 0xba, 0xbb], 3);
export const s_0_79: Ptr = byteArray([0xef, 0xba, 0xbc], 3);
export const s_0_80: Ptr = byteArray([0xef, 0xba, 0xbd], 3);
export const s_0_81: Ptr = byteArray([0xef, 0xba, 0xbe], 3);
export const s_0_82: Ptr = byteArray([0xef, 0xba, 0xbf], 3);
export const s_0_83: Ptr = byteArray([0xef, 0xbb, 0x80], 3);
export const s_0_84: Ptr = byteArray([0xef, 0xbb, 0x81], 3);
export const s_0_85: Ptr = byteArray([0xef, 0xbb, 0x82], 3);
export const s_0_86: Ptr = byteArray([0xef, 0xbb, 0x83], 3);
export const s_0_87: Ptr = byteArray([0xef, 0xbb, 0x84], 3);
export const s_0_88: Ptr = byteArray([0xef, 0xbb, 0x85], 3);
export const s_0_89: Ptr = byteArray([0xef, 0xbb, 0x86], 3);
export const s_0_90: Ptr = byteArray([0xef, 0xbb, 0x87], 3);
export const s_0_91: Ptr = byteArray([0xef, 0xbb, 0x88], 3);
export const s_0_92: Ptr = byteArray([0xef, 0xbb, 0x89], 3);
export const s_0_93: Ptr = byteArray([0xef, 0xbb, 0x8a], 3);
export const s_0_94: Ptr = byteArray([0xef, 0xbb, 0x8b], 3);
export const s_0_95: Ptr = byteArray([0xef, 0xbb, 0x8c], 3);
export const s_0_96: Ptr = byteArray([0xef, 0xbb, 0x8d], 3);
export const s_0_97: Ptr = byteArray([0xef, 0xbb, 0x8e], 3);
export const s_0_98: Ptr = byteArray([0xef, 0xbb, 0x8f], 3);
export const s_0_99: Ptr = byteArray([0xef, 0xbb, 0x90], 3);
export const s_0_100: Ptr = byteArray([0xef, 0xbb, 0x91], 3);
export const s_0_101: Ptr = byteArray([0xef, 0xbb, 0x92], 3);
export const s_0_102: Ptr = byteArray([0xef, 0xbb, 0x93], 3);
export const s_0_103: Ptr = byteArray([0xef, 0xbb, 0x94], 3);
export const s_0_104: Ptr = byteArray([0xef, 0xbb, 0x95], 3);
export const s_0_105: Ptr = byteArray([0xef, 0xbb, 0x96], 3);
export const s_0_106: Ptr = byteArray([0xef, 0xbb, 0x97], 3);
export const s_0_107: Ptr = byteArray([0xef, 0xbb, 0x98], 3);
export const s_0_108: Ptr = byteArray([0xef, 0xbb, 0x99], 3);
export const s_0_109: Ptr = byteArray([0xef, 0xbb, 0x9a], 3);
export const s_0_110: Ptr = byteArray([0xef, 0xbb, 0x9b], 3);
export const s_0_111: Ptr = byteArray([0xef, 0xbb, 0x9c], 3);
export const s_0_112: Ptr = byteArray([0xef, 0xbb, 0x9d], 3);
export const s_0_113: Ptr = byteArray([0xef, 0xbb, 0x9e], 3);
export const s_0_114: Ptr = byteArray([0xef, 0xbb, 0x9f], 3);
export const s_0_115: Ptr = byteArray([0xef, 0xbb, 0xa0], 3);
export const s_0_116: Ptr = byteArray([0xef, 0xbb, 0xa1], 3);
export const s_0_117: Ptr = byteArray([0xef, 0xbb, 0xa2], 3);
export const s_0_118: Ptr = byteArray([0xef, 0xbb, 0xa3], 3);
export const s_0_119: Ptr = byteArray([0xef, 0xbb, 0xa4], 3);
export const s_0_120: Ptr = byteArray([0xef, 0xbb, 0xa5], 3);
export const s_0_121: Ptr = byteArray([0xef, 0xbb, 0xa6], 3);
export const s_0_122: Ptr = byteArray([0xef, 0xbb, 0xa7], 3);
export const s_0_123: Ptr = byteArray([0xef, 0xbb, 0xa8], 3);
export const s_0_124: Ptr = byteArray([0xef, 0xbb, 0xa9], 3);
export const s_0_125: Ptr = byteArray([0xef, 0xbb, 0xaa], 3);
export const s_0_126: Ptr = byteArray([0xef, 0xbb, 0xab], 3);
export const s_0_127: Ptr = byteArray([0xef, 0xbb, 0xac], 3);
export const s_0_128: Ptr = byteArray([0xef, 0xbb, 0xad], 3);
export const s_0_129: Ptr = byteArray([0xef, 0xbb, 0xae], 3);
export const s_0_130: Ptr = byteArray([0xef, 0xbb, 0xaf], 3);
export const s_0_131: Ptr = byteArray([0xef, 0xbb, 0xb0], 3);
export const s_0_132: Ptr = byteArray([0xef, 0xbb, 0xb1], 3);
export const s_0_133: Ptr = byteArray([0xef, 0xbb, 0xb2], 3);
export const s_0_134: Ptr = byteArray([0xef, 0xbb, 0xb3], 3);
export const s_0_135: Ptr = byteArray([0xef, 0xbb, 0xb4], 3);
export const s_0_136: Ptr = byteArray([0xef, 0xbb, 0xb5], 3);
export const s_0_137: Ptr = byteArray([0xef, 0xbb, 0xb6], 3);
export const s_0_138: Ptr = byteArray([0xef, 0xbb, 0xb7], 3);
export const s_0_139: Ptr = byteArray([0xef, 0xbb, 0xb8], 3);
export const s_0_140: Ptr = byteArray([0xef, 0xbb, 0xb9], 3);
export const s_0_141: Ptr = byteArray([0xef, 0xbb, 0xba], 3);
export const s_0_142: Ptr = byteArray([0xef, 0xbb, 0xbb], 3);
export const s_0_143: Ptr = byteArray([0xef, 0xbb, 0xbc], 3);
export const a_0: among[] = structArray(among, 144, [{ s_size: 2, s: s_0_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_2, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_3, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_4, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_5, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_6, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_7, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_8, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_9, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_0_10, substring_i: 0, result: 3, function: 0 }, { s_size: 2, s: s_0_11, substring_i: 0, result: 4, function: 0 }, { s_size: 2, s: s_0_12, substring_i: 0, result: 5, function: 0 }, { s_size: 2, s: s_0_13, substring_i: 0, result: 6, function: 0 }, { s_size: 2, s: s_0_14, substring_i: 0, result: 7, function: 0 }, { s_size: 2, s: s_0_15, substring_i: 0, result: 8, function: 0 }, { s_size: 2, s: s_0_16, substring_i: 0, result: 9, function: 0 }, { s_size: 2, s: s_0_17, substring_i: 0, result: 10, function: 0 }, { s_size: 2, s: s_0_18, substring_i: 0, result: 11, function: 0 }, { s_size: 3, s: s_0_19, substring_i: 0, result: 12, function: 0 }, { s_size: 3, s: s_0_20, substring_i: 0, result: 16, function: 0 }, { s_size: 3, s: s_0_21, substring_i: 0, result: 16, function: 0 }, { s_size: 3, s: s_0_22, substring_i: 0, result: 13, function: 0 }, { s_size: 3, s: s_0_23, substring_i: 0, result: 13, function: 0 }, { s_size: 3, s: s_0_24, substring_i: 0, result: 17, function: 0 }, { s_size: 3, s: s_0_25, substring_i: 0, result: 17, function: 0 }, { s_size: 3, s: s_0_26, substring_i: 0, result: 14, function: 0 }, { s_size: 3, s: s_0_27, substring_i: 0, result: 14, function: 0 }, { s_size: 3, s: s_0_28, substring_i: 0, result: 15, function: 0 }, { s_size: 3, s: s_0_29, substring_i: 0, result: 15, function: 0 }, { s_size: 3, s: s_0_30, substring_i: 0, result: 15, function: 0 }, { s_size: 3, s: s_0_31, substring_i: 0, result: 15, function: 0 }, { s_size: 3, s: s_0_32, substring_i: 0, result: 18, function: 0 }, { s_size: 3, s: s_0_33, substring_i: 0, result: 18, function: 0 }, { s_size: 3, s: s_0_34, substring_i: 0, result: 19, function: 0 }, { s_size: 3, s: s_0_35, substring_i: 0, result: 19, function: 0 }, { s_size: 3, s: s_0_36, substring_i: 0, result: 19, function: 0 }, { s_size: 3, s: s_0_37, substring_i: 0, result: 19, function: 0 }, { s_size: 3, s: s_0_38, substring_i: 0, result: 20, function: 0 }, { s_size: 3, s: s_0_39, substring_i: 0, result: 20, function: 0 }, { s_size: 3, s: s_0_40, substring_i: 0, result: 21, function: 0 }, { s_size: 3, s: s_0_41, substring_i: 0, result: 21, function: 0 }, { s_size: 3, s: s_0_42, substring_i: 0, result: 21, function: 0 }, { s_size: 3, s: s_0_43, substring_i: 0, result: 21, function: 0 }, { s_size: 3, s: s_0_44, substring_i: 0, result: 22, function: 0 }, { s_size: 3, s: s_0_45, substring_i: 0, result: 22, function: 0 }, { s_size: 3, s: s_0_46, substring_i: 0, result: 22, function: 0 }, { s_size: 3, s: s_0_47, substring_i: 0, result: 22, function: 0 }, { s_size: 3, s: s_0_48, substring_i: 0, result: 23, function: 0 }, { s_size: 3, s: s_0_49, substring_i: 0, result: 23, function: 0 }, { s_size: 3, s: s_0_50, substring_i: 0, result: 23, function: 0 }, { s_size: 3, s: s_0_51, substring_i: 0, result: 23, function: 0 }, { s_size: 3, s: s_0_52, substring_i: 0, result: 24, function: 0 }, { s_size: 3, s: s_0_53, substring_i: 0, result: 24, function: 0 }, { s_size: 3, s: s_0_54, substring_i: 0, result: 24, function: 0 }, { s_size: 3, s: s_0_55, substring_i: 0, result: 24, function: 0 }, { s_size: 3, s: s_0_56, substring_i: 0, result: 25, function: 0 }, { s_size: 3, s: s_0_57, substring_i: 0, result: 25, function: 0 }, { s_size: 3, s: s_0_58, substring_i: 0, result: 25, function: 0 }, { s_size: 3, s: s_0_59, substring_i: 0, result: 25, function: 0 }, { s_size: 3, s: s_0_60, substring_i: 0, result: 26, function: 0 }, { s_size: 3, s: s_0_61, substring_i: 0, result: 26, function: 0 }, { s_size: 3, s: s_0_62, substring_i: 0, result: 27, function: 0 }, { s_size: 3, s: s_0_63, substring_i: 0, result: 27, function: 0 }, { s_size: 3, s: s_0_64, substring_i: 0, result: 28, function: 0 }, { s_size: 3, s: s_0_65, substring_i: 0, result: 28, function: 0 }, { s_size: 3, s: s_0_66, substring_i: 0, result: 29, function: 0 }, { s_size: 3, s: s_0_67, substring_i: 0, result: 29, function: 0 }, { s_size: 3, s: s_0_68, substring_i: 0, result: 30, function: 0 }, { s_size: 3, s: s_0_69, substring_i: 0, result: 30, function: 0 }, { s_size: 3, s: s_0_70, substring_i: 0, result: 30, function: 0 }, { s_size: 3, s: s_0_71, substring_i: 0, result: 30, function: 0 }, { s_size: 3, s: s_0_72, substring_i: 0, result: 31, function: 0 }, { s_size: 3, s: s_0_73, substring_i: 0, result: 31, function: 0 }, { s_size: 3, s: s_0_74, substring_i: 0, result: 31, function: 0 }, { s_size: 3, s: s_0_75, substring_i: 0, result: 31, function: 0 }, { s_size: 3, s: s_0_76, substring_i: 0, result: 32, function: 0 }, { s_size: 3, s: s_0_77, substring_i: 0, result: 32, function: 0 }, { s_size: 3, s: s_0_78, substring_i: 0, result: 32, function: 0 }, { s_size: 3, s: s_0_79, substring_i: 0, result: 32, function: 0 }, { s_size: 3, s: s_0_80, substring_i: 0, result: 33, function: 0 }, { s_size: 3, s: s_0_81, substring_i: 0, result: 33, function: 0 }, { s_size: 3, s: s_0_82, substring_i: 0, result: 33, function: 0 }, { s_size: 3, s: s_0_83, substring_i: 0, result: 33, function: 0 }, { s_size: 3, s: s_0_84, substring_i: 0, result: 34, function: 0 }, { s_size: 3, s: s_0_85, substring_i: 0, result: 34, function: 0 }, { s_size: 3, s: s_0_86, substring_i: 0, result: 34, function: 0 }, { s_size: 3, s: s_0_87, substring_i: 0, result: 34, function: 0 }, { s_size: 3, s: s_0_88, substring_i: 0, result: 35, function: 0 }, { s_size: 3, s: s_0_89, substring_i: 0, result: 35, function: 0 }, { s_size: 3, s: s_0_90, substring_i: 0, result: 35, function: 0 }, { s_size: 3, s: s_0_91, substring_i: 0, result: 35, function: 0 }, { s_size: 3, s: s_0_92, substring_i: 0, result: 36, function: 0 }, { s_size: 3, s: s_0_93, substring_i: 0, result: 36, function: 0 }, { s_size: 3, s: s_0_94, substring_i: 0, result: 36, function: 0 }, { s_size: 3, s: s_0_95, substring_i: 0, result: 36, function: 0 }, { s_size: 3, s: s_0_96, substring_i: 0, result: 37, function: 0 }, { s_size: 3, s: s_0_97, substring_i: 0, result: 37, function: 0 }, { s_size: 3, s: s_0_98, substring_i: 0, result: 37, function: 0 }, { s_size: 3, s: s_0_99, substring_i: 0, result: 37, function: 0 }, { s_size: 3, s: s_0_100, substring_i: 0, result: 38, function: 0 }, { s_size: 3, s: s_0_101, substring_i: 0, result: 38, function: 0 }, { s_size: 3, s: s_0_102, substring_i: 0, result: 38, function: 0 }, { s_size: 3, s: s_0_103, substring_i: 0, result: 38, function: 0 }, { s_size: 3, s: s_0_104, substring_i: 0, result: 39, function: 0 }, { s_size: 3, s: s_0_105, substring_i: 0, result: 39, function: 0 }, { s_size: 3, s: s_0_106, substring_i: 0, result: 39, function: 0 }, { s_size: 3, s: s_0_107, substring_i: 0, result: 39, function: 0 }, { s_size: 3, s: s_0_108, substring_i: 0, result: 40, function: 0 }, { s_size: 3, s: s_0_109, substring_i: 0, result: 40, function: 0 }, { s_size: 3, s: s_0_110, substring_i: 0, result: 40, function: 0 }, { s_size: 3, s: s_0_111, substring_i: 0, result: 40, function: 0 }, { s_size: 3, s: s_0_112, substring_i: 0, result: 41, function: 0 }, { s_size: 3, s: s_0_113, substring_i: 0, result: 41, function: 0 }, { s_size: 3, s: s_0_114, substring_i: 0, result: 41, function: 0 }, { s_size: 3, s: s_0_115, substring_i: 0, result: 41, function: 0 }, { s_size: 3, s: s_0_116, substring_i: 0, result: 42, function: 0 }, { s_size: 3, s: s_0_117, substring_i: 0, result: 42, function: 0 }, { s_size: 3, s: s_0_118, substring_i: 0, result: 42, function: 0 }, { s_size: 3, s: s_0_119, substring_i: 0, result: 42, function: 0 }, { s_size: 3, s: s_0_120, substring_i: 0, result: 43, function: 0 }, { s_size: 3, s: s_0_121, substring_i: 0, result: 43, function: 0 }, { s_size: 3, s: s_0_122, substring_i: 0, result: 43, function: 0 }, { s_size: 3, s: s_0_123, substring_i: 0, result: 43, function: 0 }, { s_size: 3, s: s_0_124, substring_i: 0, result: 44, function: 0 }, { s_size: 3, s: s_0_125, substring_i: 0, result: 44, function: 0 }, { s_size: 3, s: s_0_126, substring_i: 0, result: 44, function: 0 }, { s_size: 3, s: s_0_127, substring_i: 0, result: 44, function: 0 }, { s_size: 3, s: s_0_128, substring_i: 0, result: 45, function: 0 }, { s_size: 3, s: s_0_129, substring_i: 0, result: 45, function: 0 }, { s_size: 3, s: s_0_130, substring_i: 0, result: 46, function: 0 }, { s_size: 3, s: s_0_131, substring_i: 0, result: 46, function: 0 }, { s_size: 3, s: s_0_132, substring_i: 0, result: 47, function: 0 }, { s_size: 3, s: s_0_133, substring_i: 0, result: 47, function: 0 }, { s_size: 3, s: s_0_134, substring_i: 0, result: 47, function: 0 }, { s_size: 3, s: s_0_135, substring_i: 0, result: 47, function: 0 }, { s_size: 3, s: s_0_136, substring_i: 0, result: 51, function: 0 }, { s_size: 3, s: s_0_137, substring_i: 0, result: 51, function: 0 }, { s_size: 3, s: s_0_138, substring_i: 0, result: 49, function: 0 }, { s_size: 3, s: s_0_139, substring_i: 0, result: 49, function: 0 }, { s_size: 3, s: s_0_140, substring_i: 0, result: 50, function: 0 }, { s_size: 3, s: s_0_141, substring_i: 0, result: 50, function: 0 }, { s_size: 3, s: s_0_142, substring_i: 0, result: 48, function: 0 }, { s_size: 3, s: s_0_143, substring_i: 0, result: 48, function: 0 }]);
export const s_1_0: Ptr = byteArray([0xd8, 0xa2], 2);
export const s_1_1: Ptr = byteArray([0xd8, 0xa3], 2);
export const s_1_2: Ptr = byteArray([0xd8, 0xa4], 2);
export const s_1_3: Ptr = byteArray([0xd8, 0xa5], 2);
export const s_1_4: Ptr = byteArray([0xd8, 0xa6], 2);
export const a_1: among[] = structArray(among, 5, [{ s_size: 2, s: s_1_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_2, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_3, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_4, substring_i: 0, result: 1, function: 0 }]);
export const s_2_0: Ptr = byteArray([0xd8, 0xa2], 2);
export const s_2_1: Ptr = byteArray([0xd8, 0xa3], 2);
export const s_2_2: Ptr = byteArray([0xd8, 0xa4], 2);
export const s_2_3: Ptr = byteArray([0xd8, 0xa5], 2);
export const s_2_4: Ptr = byteArray([0xd8, 0xa6], 2);
export const a_2: among[] = structArray(among, 5, [{ s_size: 2, s: s_2_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_2, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_2_3, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_4, substring_i: 0, result: 3, function: 0 }]);
export const s_3_0: Ptr = byteArray([0xd8, 0xa7, 0xd9, 0x84], 4);
export const s_3_1: Ptr = byteArray([0xd8, 0xa8, 0xd8, 0xa7, 0xd9, 0x84], 6);
export const s_3_2: Ptr = byteArray([0xd9, 0x83, 0xd8, 0xa7, 0xd9, 0x84], 6);
export const s_3_3: Ptr = byteArray([0xd9, 0x84, 0xd9, 0x84], 4);
export const a_3: among[] = structArray(among, 4, [{ s_size: 4, s: s_3_0, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_3_1, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_3_2, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_3, substring_i: 0, result: 2, function: 0 }]);
export const s_4_0: Ptr = byteArray([0xd8, 0xa3, 0xd8, 0xa2], 4);
export const s_4_1: Ptr = byteArray([0xd8, 0xa3, 0xd8, 0xa3], 4);
export const s_4_2: Ptr = byteArray([0xd8, 0xa3, 0xd8, 0xa4], 4);
export const s_4_3: Ptr = byteArray([0xd8, 0xa3, 0xd8, 0xa5], 4);
export const s_4_4: Ptr = byteArray([0xd8, 0xa3, 0xd8, 0xa7], 4);
export const a_4: among[] = structArray(among, 5, [{ s_size: 4, s: s_4_0, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_4_1, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_2, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_3, substring_i: 0, result: 4, function: 0 }, { s_size: 4, s: s_4_4, substring_i: 0, result: 3, function: 0 }]);
export const s_5_0: Ptr = byteArray([0xd9, 0x81], 2);
export const s_5_1: Ptr = byteArray([0xd9, 0x88], 2);
export const a_5: among[] = structArray(among, 2, [{ s_size: 2, s: s_5_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_5_1, substring_i: 0, result: 1, function: 0 }]);
export const s_6_0: Ptr = byteArray([0xd8, 0xa7, 0xd9, 0x84], 4);
export const s_6_1: Ptr = byteArray([0xd8, 0xa8, 0xd8, 0xa7, 0xd9, 0x84], 6);
export const s_6_2: Ptr = byteArray([0xd9, 0x83, 0xd8, 0xa7, 0xd9, 0x84], 6);
export const s_6_3: Ptr = byteArray([0xd9, 0x84, 0xd9, 0x84], 4);
export const a_6: among[] = structArray(among, 4, [{ s_size: 4, s: s_6_0, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_6_1, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_6_2, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_3, substring_i: 0, result: 2, function: 0 }]);
export const s_7_0: Ptr = byteArray([0xd8, 0xa8], 2);
export const s_7_1: Ptr = byteArray([0xd8, 0xa8, 0xd8, 0xa7], 4);
export const s_7_2: Ptr = byteArray([0xd8, 0xa8, 0xd8, 0xa8], 4);
export const s_7_3: Ptr = byteArray([0xd9, 0x83, 0xd9, 0x83], 4);
export const a_7: among[] = structArray(among, 4, [{ s_size: 2, s: s_7_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_1, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_7_2, substring_i: -2, result: 2, function: 0 }, { s_size: 4, s: s_7_3, substring_i: 0, result: 3, function: 0 }]);
export const s_8_0: Ptr = byteArray([0xd8, 0xb3, 0xd8, 0xa3], 4);
export const s_8_1: Ptr = byteArray([0xd8, 0xb3, 0xd8, 0xaa], 4);
export const s_8_2: Ptr = byteArray([0xd8, 0xb3, 0xd9, 0x86], 4);
export const s_8_3: Ptr = byteArray([0xd8, 0xb3, 0xd9, 0x8a], 4);
export const a_8: among[] = structArray(among, 4, [{ s_size: 4, s: s_8_0, substring_i: 0, result: 4, function: 0 }, { s_size: 4, s: s_8_1, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_8_2, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_8_3, substring_i: 0, result: 1, function: 0 }]);
export const s_9_0: Ptr = byteArray([0xd8, 0xaa, 0xd8, 0xb3, 0xd8, 0xaa], 6);
export const s_9_1: Ptr = byteArray([0xd9, 0x86, 0xd8, 0xb3, 0xd8, 0xaa], 6);
export const s_9_2: Ptr = byteArray([0xd9, 0x8a, 0xd8, 0xb3, 0xd8, 0xaa], 6);
export const a_9: among[] = structArray(among, 3, [{ s_size: 6, s: s_9_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_9_1, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_9_2, substring_i: 0, result: 1, function: 0 }]);
export const s_10_0: Ptr = byteArray([0xd9, 0x83], 2);
export const s_10_1: Ptr = byteArray([0xd9, 0x83, 0xd9, 0x85], 4);
export const s_10_2: Ptr = byteArray([0xd9, 0x87, 0xd9, 0x85], 4);
export const s_10_3: Ptr = byteArray([0xd9, 0x87, 0xd9, 0x86], 4);
export const s_10_4: Ptr = byteArray([0xd9, 0x87], 2);
export const s_10_5: Ptr = byteArray([0xd9, 0x8a], 2);
export const s_10_6: Ptr = byteArray([0xd9, 0x83, 0xd9, 0x85, 0xd8, 0xa7], 6);
export const s_10_7: Ptr = byteArray([0xd9, 0x87, 0xd9, 0x85, 0xd8, 0xa7], 6);
export const s_10_8: Ptr = byteArray([0xd9, 0x86, 0xd8, 0xa7], 4);
export const s_10_9: Ptr = byteArray([0xd9, 0x87, 0xd8, 0xa7], 4);
export const a_10: among[] = structArray(among, 10, [{ s_size: 2, s: s_10_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_10_1, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_10_2, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_10_3, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_10_4, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_10_5, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_10_6, substring_i: 0, result: 3, function: 0 }, { s_size: 6, s: s_10_7, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_10_8, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_10_9, substring_i: 0, result: 2, function: 0 }]);
export const s_11_0: Ptr = byteArray([0xd9, 0x88], 2);
export const s_11_1: Ptr = byteArray([0xd9, 0x8a], 2);
export const s_11_2: Ptr = byteArray([0xd8, 0xa7], 2);
export const a_11: among[] = structArray(among, 3, [{ s_size: 2, s: s_11_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_11_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_11_2, substring_i: 0, result: 1, function: 0 }]);
export const s_12_0: Ptr = byteArray([0xd9, 0x83], 2);
export const s_12_1: Ptr = byteArray([0xd9, 0x83, 0xd9, 0x85], 4);
export const s_12_2: Ptr = byteArray([0xd9, 0x87, 0xd9, 0x85], 4);
export const s_12_3: Ptr = byteArray([0xd9, 0x83, 0xd9, 0x86], 4);
export const s_12_4: Ptr = byteArray([0xd9, 0x87, 0xd9, 0x86], 4);
export const s_12_5: Ptr = byteArray([0xd9, 0x87], 2);
export const s_12_6: Ptr = byteArray([0xd9, 0x83, 0xd9, 0x85, 0xd9, 0x88], 6);
export const s_12_7: Ptr = byteArray([0xd9, 0x86, 0xd9, 0x8a], 4);
export const s_12_8: Ptr = byteArray([0xd9, 0x83, 0xd9, 0x85, 0xd8, 0xa7], 6);
export const s_12_9: Ptr = byteArray([0xd9, 0x87, 0xd9, 0x85, 0xd8, 0xa7], 6);
export const s_12_10: Ptr = byteArray([0xd9, 0x86, 0xd8, 0xa7], 4);
export const s_12_11: Ptr = byteArray([0xd9, 0x87, 0xd8, 0xa7], 4);
export const a_12: among[] = structArray(among, 12, [{ s_size: 2, s: s_12_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_12_1, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_12_2, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_12_3, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_12_4, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_12_5, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_12_6, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_12_7, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_12_8, substring_i: 0, result: 3, function: 0 }, { s_size: 6, s: s_12_9, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_12_10, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_12_11, substring_i: 0, result: 2, function: 0 }]);
export const s_13_0: Ptr = byteArray([0xd9, 0x86], 2);
export const s_13_1: Ptr = byteArray([0xd9, 0x88, 0xd9, 0x86], 4);
export const s_13_2: Ptr = byteArray([0xd9, 0x8a, 0xd9, 0x86], 4);
export const s_13_3: Ptr = byteArray([0xd8, 0xa7, 0xd9, 0x86], 4);
export const s_13_4: Ptr = byteArray([0xd8, 0xaa, 0xd9, 0x86], 4);
export const s_13_5: Ptr = byteArray([0xd9, 0x8a], 2);
export const s_13_6: Ptr = byteArray([0xd8, 0xa7], 2);
export const s_13_7: Ptr = byteArray([0xd8, 0xaa, 0xd9, 0x85, 0xd8, 0xa7], 6);
export const s_13_8: Ptr = byteArray([0xd9, 0x86, 0xd8, 0xa7], 4);
export const s_13_9: Ptr = byteArray([0xd8, 0xaa, 0xd8, 0xa7], 4);
export const s_13_10: Ptr = byteArray([0xd8, 0xaa], 2);
export const a_13: among[] = structArray(among, 11, [{ s_size: 2, s: s_13_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_13_1, substring_i: -1, result: 3, function: 0 }, { s_size: 4, s: s_13_2, substring_i: -2, result: 3, function: 0 }, { s_size: 4, s: s_13_3, substring_i: -3, result: 3, function: 0 }, { s_size: 4, s: s_13_4, substring_i: -4, result: 2, function: 0 }, { s_size: 2, s: s_13_5, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_13_6, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_13_7, substring_i: -1, result: 4, function: 0 }, { s_size: 4, s: s_13_8, substring_i: -2, result: 2, function: 0 }, { s_size: 4, s: s_13_9, substring_i: -3, result: 2, function: 0 }, { s_size: 2, s: s_13_10, substring_i: 0, result: 1, function: 0 }]);
export const s_14_0: Ptr = byteArray([0xd8, 0xaa, 0xd9, 0x85], 4);
export const s_14_1: Ptr = byteArray([0xd9, 0x88, 0xd8, 0xa7], 4);
export const a_14: among[] = structArray(among, 2, [{ s_size: 4, s: s_14_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_14_1, substring_i: 0, result: 1, function: 0 }]);
export const s_15_0: Ptr = byteArray([0xd9, 0x88], 2);
export const s_15_1: Ptr = byteArray([0xd8, 0xaa, 0xd9, 0x85, 0xd9, 0x88], 6);
export const a_15: among[] = structArray(among, 2, [{ s_size: 2, s: s_15_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_15_1, substring_i: -1, result: 2, function: 0 }]);

export function r_Normalize_pre(z: SN_env): number {
  let v_2: number = 0;
  let v_3: number = 0;
  let among_var: number = 0;
  {
    const v_1: number = z.c;
    while (true) {
      lab1: {
        v_2 = z.c;
        do {
          lab2: {
            v_3 = z.c;
            z.bra = z.c;
            among_var = find_among(z, firstOf(a_0), 144, null);
            if (among_var === 0) {
              break lab2;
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
              case 11:
                {
                  const ret: number = slice_from_s(z, 1, s_9);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 12:
                {
                  const ret: number = slice_from_s(z, 2, s_10);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 13:
                {
                  const ret: number = slice_from_s(z, 2, s_11);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 14:
                {
                  const ret: number = slice_from_s(z, 2, s_12);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 15:
                {
                  const ret: number = slice_from_s(z, 2, s_13);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 16:
                {
                  const ret: number = slice_from_s(z, 2, s_14);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 17:
                {
                  const ret: number = slice_from_s(z, 2, s_15);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 18:
                {
                  const ret: number = slice_from_s(z, 2, s_16);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 19:
                {
                  const ret: number = slice_from_s(z, 2, s_17);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 20:
                {
                  const ret: number = slice_from_s(z, 2, s_18);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 21:
                {
                  const ret: number = slice_from_s(z, 2, s_19);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 22:
                {
                  const ret: number = slice_from_s(z, 2, s_20);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 23:
                {
                  const ret: number = slice_from_s(z, 2, s_21);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 24:
                {
                  const ret: number = slice_from_s(z, 2, s_22);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 25:
                {
                  const ret: number = slice_from_s(z, 2, s_23);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 26:
                {
                  const ret: number = slice_from_s(z, 2, s_24);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 27:
                {
                  const ret: number = slice_from_s(z, 2, s_25);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 28:
                {
                  const ret: number = slice_from_s(z, 2, s_26);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 29:
                {
                  const ret: number = slice_from_s(z, 2, s_27);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 30:
                {
                  const ret: number = slice_from_s(z, 2, s_28);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 31:
                {
                  const ret: number = slice_from_s(z, 2, s_29);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 32:
                {
                  const ret: number = slice_from_s(z, 2, s_30);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 33:
                {
                  const ret: number = slice_from_s(z, 2, s_31);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 34:
                {
                  const ret: number = slice_from_s(z, 2, s_32);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 35:
                {
                  const ret: number = slice_from_s(z, 2, s_33);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 36:
                {
                  const ret: number = slice_from_s(z, 2, s_34);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 37:
                {
                  const ret: number = slice_from_s(z, 2, s_35);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 38:
                {
                  const ret: number = slice_from_s(z, 2, s_36);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 39:
                {
                  const ret: number = slice_from_s(z, 2, s_37);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 40:
                {
                  const ret: number = slice_from_s(z, 2, s_38);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 41:
                {
                  const ret: number = slice_from_s(z, 2, s_39);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 42:
                {
                  const ret: number = slice_from_s(z, 2, s_40);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 43:
                {
                  const ret: number = slice_from_s(z, 2, s_41);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 44:
                {
                  const ret: number = slice_from_s(z, 2, s_42);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 45:
                {
                  const ret: number = slice_from_s(z, 2, s_43);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 46:
                {
                  const ret: number = slice_from_s(z, 2, s_44);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 47:
                {
                  const ret: number = slice_from_s(z, 2, s_45);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 48:
                {
                  const ret: number = slice_from_s(z, 4, s_46);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 49:
                {
                  const ret: number = slice_from_s(z, 4, s_47);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 50:
                {
                  const ret: number = slice_from_s(z, 4, s_48);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 51:
                {
                  const ret: number = slice_from_s(z, 4, s_49);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
            }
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
        } while (false);
        continue;
      }
      z.c = v_2;
      break;
    }
    z.c = v_1;
  }
  return 1;
}

export function r_Normalize_post(z: SN_env): number {
  let v_1: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let among_var: number = 0;
  {
    lab0: {
      v_1 = z.c;
      z.lb = z.c;
      z.c = z.l;
      z.ket = z.c;
      if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 5 || (124 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
        break lab0;
      }
      if (find_among_b(z, firstOf(a_1), 5, null) === 0) {
        break lab0;
      }
      z.bra = z.c;
      {
        const ret: number = slice_from_s(z, 2, s_50);
        if (ret < 0) {
          return ret;
        }
      }
      z.c = z.lb;
    }
    z.c = v_1;
  }
  {
    const v_2: number = z.c;
    while (true) {
      lab2: {
        v_3 = z.c;
        do {
          lab3: {
            v_4 = z.c;
            z.bra = z.c;
            if (z.c + 1 >= z.l || z.p.$u8(z.c + 1) >> 5 !== 5 || (124 >> (z.p.$u8(z.c + 1) & 0x1f) & 1) === 0) {
              break lab3;
            }
            among_var = find_among(z, firstOf(a_2), 5, null);
            if (among_var === 0) {
              break lab3;
            }
            z.ket = z.c;
            switch (among_var) {
              case 1:
                {
                  const ret: number = slice_from_s(z, 2, s_51);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 2:
                {
                  const ret: number = slice_from_s(z, 2, s_52);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 3:
                {
                  const ret: number = slice_from_s(z, 2, s_53);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
            }
            break;
          }
          z.c = v_4;
          {
            const ret: number = skip_utf8(z.p, z.c, z.l, 1);
            if (ret < 0) {
              break lab2;
            }
            z.c = ret;
          }
        } while (false);
        continue;
      }
      z.c = v_3;
      break;
    }
    z.c = v_2;
  }
  return 1;
}

export function r_Checks1(z: SN_env): number {
  let among_var: number = 0;
  z.bra = z.c;
  if (z.c + 3 >= z.l || z.p.$u8(z.c + 3) !== 132 && z.p.$u8(z.c + 3) !== 167) {
    return 0;
  }
  among_var = find_among(z, firstOf(a_3), 4, null);
  if (among_var === 0) {
    return 0;
  }
  z.ket = z.c;
  switch (among_var) {
    case 1:
      if (len_utf8(z.p) <= 4) {
        return 0;
      }
      (z as any as SN_local).b_is_noun = 1;
      (z as any as SN_local).b_is_verb = 0;
      (z as any as SN_local).b_is_defined = 1;
      break;
    case 2:
      if (len_utf8(z.p) <= 3) {
        return 0;
      }
      (z as any as SN_local).b_is_noun = 1;
      (z as any as SN_local).b_is_verb = 0;
      (z as any as SN_local).b_is_defined = 1;
      break;
  }
  return 1;
}

export function r_Prefix_Step1(z: SN_env): number {
  let among_var: number = 0;
  z.bra = z.c;
  if (z.c + 3 >= z.l || z.p.$u8(z.c + 3) >> 5 !== 5 || (188 >> (z.p.$u8(z.c + 3) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among(z, firstOf(a_4), 5, null);
  if (among_var === 0) {
    return 0;
  }
  z.ket = z.c;
  switch (among_var) {
    case 1:
      if (len_utf8(z.p) <= 3) {
        return 0;
      }
      {
        const ret: number = slice_from_s(z, 2, s_54);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      if (len_utf8(z.p) <= 3) {
        return 0;
      }
      {
        const ret: number = slice_from_s(z, 2, s_55);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      if (len_utf8(z.p) <= 3) {
        return 0;
      }
      {
        const ret: number = slice_from_s(z, 2, s_56);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
      if (len_utf8(z.p) <= 3) {
        return 0;
      }
      {
        const ret: number = slice_from_s(z, 2, s_57);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_Prefix_Step2(z: SN_env): number {
  let v_1: number = 0;
  z.bra = z.c;
  if (z.c + 1 >= z.l || z.p.$u8(z.c + 1) !== 129 && z.p.$u8(z.c + 1) !== 136) {
    return 0;
  }
  if (find_among(z, firstOf(a_5), 2, null) === 0) {
    return 0;
  }
  z.ket = z.c;
  if (len_utf8(z.p) <= 3) {
    return 0;
  }
  {
    lab0: {
      v_1 = z.c;
      if (eq_s(z, 2, s_58) === 0) {
        break lab0;
      }
      return 0;
    }
    z.c = v_1;
  }
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_Prefix_Step3a_Noun(z: SN_env): number {
  let among_var: number = 0;
  z.bra = z.c;
  if (z.c + 3 >= z.l || z.p.$u8(z.c + 3) !== 132 && z.p.$u8(z.c + 3) !== 167) {
    return 0;
  }
  among_var = find_among(z, firstOf(a_6), 4, null);
  if (among_var === 0) {
    return 0;
  }
  z.ket = z.c;
  switch (among_var) {
    case 1:
      if (len_utf8(z.p) <= 5) {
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
      if (len_utf8(z.p) <= 4) {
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

export function r_Prefix_Step3b_Noun(z: SN_env): number {
  let among_var: number = 0;
  z.bra = z.c;
  if (z.c + 1 >= z.l || z.p.$u8(z.c + 1) !== 168 && z.p.$u8(z.c + 1) !== 131) {
    return 0;
  }
  among_var = find_among(z, firstOf(a_7), 4, null);
  if (among_var === 0) {
    return 0;
  }
  z.ket = z.c;
  switch (among_var) {
    case 1:
      if (len_utf8(z.p) <= 3) {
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
      if (len_utf8(z.p) <= 3) {
        return 0;
      }
      {
        const ret: number = slice_from_s(z, 2, s_59);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      if (len_utf8(z.p) <= 3) {
        return 0;
      }
      {
        const ret: number = slice_from_s(z, 2, s_60);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_Prefix_Step3_Verb(z: SN_env): number {
  let among_var: number = 0;
  z.bra = z.c;
  among_var = find_among(z, firstOf(a_8), 4, null);
  if (among_var === 0) {
    return 0;
  }
  z.ket = z.c;
  switch (among_var) {
    case 1:
      if (len_utf8(z.p) <= 4) {
        return 0;
      }
      {
        const ret: number = slice_from_s(z, 2, s_61);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      if (len_utf8(z.p) <= 4) {
        return 0;
      }
      {
        const ret: number = slice_from_s(z, 2, s_62);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      if (len_utf8(z.p) <= 4) {
        return 0;
      }
      {
        const ret: number = slice_from_s(z, 2, s_63);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
      if (len_utf8(z.p) <= 4) {
        return 0;
      }
      {
        const ret: number = slice_from_s(z, 2, s_64);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_Prefix_Step4_Verb(z: SN_env): number {
  z.bra = z.c;
  if (z.c + 5 >= z.l || z.p.$u8(z.c + 5) !== 170) {
    return 0;
  }
  if (find_among(z, firstOf(a_9), 3, null) === 0) {
    return 0;
  }
  z.ket = z.c;
  if (len_utf8(z.p) <= 4) {
    return 0;
  }
  (z as any as SN_local).b_is_verb = 1;
  (z as any as SN_local).b_is_noun = 0;
  {
    const ret: number = slice_from_s(z, 6, s_65);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_Suffix_Noun_Step1a(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  among_var = find_among_b(z, firstOf(a_10), 10, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
      if (len_utf8(z.p) < 4) {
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
      if (len_utf8(z.p) < 5) {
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
      if (len_utf8(z.p) < 6) {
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

export function r_Suffix_Noun_Step1b(z: SN_env): number {
  z.ket = z.c;
  if (eq_s_b(z, 2, s_66) === 0) {
    return 0;
  }
  z.bra = z.c;
  if (len_utf8(z.p) <= 5) {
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

export function r_Suffix_Noun_Step2a(z: SN_env): number {
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_11), 3, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  if (len_utf8(z.p) <= 4) {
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

export function r_Suffix_Noun_Step2b(z: SN_env): number {
  z.ket = z.c;
  if (eq_s_b(z, 4, s_67) === 0) {
    return 0;
  }
  z.bra = z.c;
  if (len_utf8(z.p) < 5) {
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

export function r_Suffix_Noun_Step2c1(z: SN_env): number {
  z.ket = z.c;
  if (eq_s_b(z, 2, s_68) === 0) {
    return 0;
  }
  z.bra = z.c;
  if (len_utf8(z.p) < 4) {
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

export function r_Suffix_Noun_Step2c2(z: SN_env): number {
  z.ket = z.c;
  if (eq_s_b(z, 2, s_69) === 0) {
    return 0;
  }
  z.bra = z.c;
  if (len_utf8(z.p) < 4) {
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

export function r_Suffix_Noun_Step3(z: SN_env): number {
  z.ket = z.c;
  if (eq_s_b(z, 2, s_70) === 0) {
    return 0;
  }
  z.bra = z.c;
  if (len_utf8(z.p) < 3) {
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

export function r_Suffix_Verb_Step1(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  among_var = find_among_b(z, firstOf(a_12), 12, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
      if (len_utf8(z.p) < 4) {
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
      if (len_utf8(z.p) < 5) {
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
      if (len_utf8(z.p) < 6) {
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

export function r_Suffix_Verb_Step2a(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  among_var = find_among_b(z, firstOf(a_13), 11, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
      if (len_utf8(z.p) < 4) {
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
      if (len_utf8(z.p) < 5) {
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
      if (len_utf8(z.p) <= 5) {
        return 0;
      }
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
      if (len_utf8(z.p) < 6) {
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

export function r_Suffix_Verb_Step2b(z: SN_env): number {
  z.ket = z.c;
  if (z.c - 3 <= z.lb || z.p.$u8(z.c - 1) !== 133 && z.p.$u8(z.c - 1) !== 167) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_14), 2, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  if (len_utf8(z.p) < 5) {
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

export function r_Suffix_Verb_Step2c(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 136) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_15), 2, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
      if (len_utf8(z.p) < 4) {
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
      if (len_utf8(z.p) < 6) {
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

export function r_Suffix_All_alef_maqsura(z: SN_env): number {
  z.ket = z.c;
  if (eq_s_b(z, 2, s_71) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_from_s(z, 2, s_72);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function arabic_UTF_8_stem(z: SN_env): number {
  let v_2: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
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
  (z as any as SN_local).b_is_noun = 1;
  (z as any as SN_local).b_is_verb = 1;
  (z as any as SN_local).b_is_defined = 0;
  {
    const v_1: number = z.c;
    {
      const ret: number = r_Checks1(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_1;
  }
  {
    const ret: number = r_Normalize_pre(z);
    if (ret < 0) {
      return ret;
    }
  }
  z.lb = z.c;
  z.c = z.l;
  {
    lab0: {
      v_2 = z.l - z.c;
      do {
        lab1: {
          v_3 = z.l - z.c;
          if ((z as any as SN_local).b_is_verb === 0) {
            break lab1;
          }
          do {
            lab2: {
              v_4 = z.l - z.c;
              {
                let v_5: number = 1;
                while (true) {
                  lab3: {
                    v_6 = z.l - z.c;
                    {
                      const ret: number = r_Suffix_Verb_Step1(z);
                      if (ret === 0) {
                        break lab3;
                      }
                      if (ret < 0) {
                        return ret;
                      }
                    }
                    v_5--;
                    continue;
                  }
                  z.c = z.l - v_6;
                  break;
                }
                if (v_5 > 0) {
                  break lab2;
                }
              }
              do {
                lab4: {
                  v_7 = z.l - z.c;
                  {
                    const ret: number = r_Suffix_Verb_Step2a(z);
                    if (ret === 0) {
                      break lab4;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  break;
                }
                lab5: {
                  z.c = z.l - v_7;
                  {
                    const ret: number = r_Suffix_Verb_Step2c(z);
                    if (ret === 0) {
                      break lab5;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  break;
                }
                z.c = z.l - v_7;
                {
                  const ret: number = skip_b_utf8(z.p, z.c, z.lb, 1);
                  if (ret < 0) {
                    break lab2;
                  }
                  z.c = ret;
                }
              } while (false);
              break;
            }
            lab6: {
              z.c = z.l - v_4;
              {
                const ret: number = r_Suffix_Verb_Step2b(z);
                if (ret === 0) {
                  break lab6;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            }
            z.c = z.l - v_4;
            {
              const ret: number = r_Suffix_Verb_Step2a(z);
              if (ret === 0) {
                break lab1;
              }
              if (ret < 0) {
                return ret;
              }
            }
          } while (false);
          break;
        }
        lab7: {
          z.c = z.l - v_3;
          if ((z as any as SN_local).b_is_noun === 0) {
            break lab7;
          }
          {
            lab8: {
              v_8 = z.l - z.c;
              do {
                lab9: {
                  v_9 = z.l - z.c;
                  {
                    const ret: number = r_Suffix_Noun_Step2c2(z);
                    if (ret === 0) {
                      break lab9;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  break;
                }
                lab10: {
                  z.c = z.l - v_9;
                  if ((z as any as SN_local).b_is_defined) {
                    break lab10;
                  }
                  {
                    const ret: number = r_Suffix_Noun_Step1a(z);
                    if (ret === 0) {
                      break lab10;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  do {
                    lab11: {
                      v_10 = z.l - z.c;
                      {
                        const ret: number = r_Suffix_Noun_Step2a(z);
                        if (ret === 0) {
                          break lab11;
                        }
                        if (ret < 0) {
                          return ret;
                        }
                      }
                      break;
                    }
                    lab12: {
                      z.c = z.l - v_10;
                      {
                        const ret: number = r_Suffix_Noun_Step2b(z);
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
                      z.c = z.l - v_10;
                      {
                        const ret: number = r_Suffix_Noun_Step2c1(z);
                        if (ret === 0) {
                          break lab13;
                        }
                        if (ret < 0) {
                          return ret;
                        }
                      }
                      break;
                    }
                    z.c = z.l - v_10;
                    {
                      const ret: number = skip_b_utf8(z.p, z.c, z.lb, 1);
                      if (ret < 0) {
                        break lab10;
                      }
                      z.c = ret;
                    }
                  } while (false);
                  break;
                }
                lab14: {
                  z.c = z.l - v_9;
                  {
                    const ret: number = r_Suffix_Noun_Step1b(z);
                    if (ret === 0) {
                      break lab14;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  do {
                    lab15: {
                      v_11 = z.l - z.c;
                      {
                        const ret: number = r_Suffix_Noun_Step2a(z);
                        if (ret === 0) {
                          break lab15;
                        }
                        if (ret < 0) {
                          return ret;
                        }
                      }
                      break;
                    }
                    lab16: {
                      z.c = z.l - v_11;
                      {
                        const ret: number = r_Suffix_Noun_Step2b(z);
                        if (ret === 0) {
                          break lab16;
                        }
                        if (ret < 0) {
                          return ret;
                        }
                      }
                      break;
                    }
                    z.c = z.l - v_11;
                    {
                      const ret: number = r_Suffix_Noun_Step2c1(z);
                      if (ret === 0) {
                        break lab14;
                      }
                      if (ret < 0) {
                        return ret;
                      }
                    }
                  } while (false);
                  break;
                }
                lab17: {
                  z.c = z.l - v_9;
                  if ((z as any as SN_local).b_is_defined) {
                    break lab17;
                  }
                  {
                    const ret: number = r_Suffix_Noun_Step2a(z);
                    if (ret === 0) {
                      break lab17;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  break;
                }
                z.c = z.l - v_9;
                {
                  const ret: number = r_Suffix_Noun_Step2b(z);
                  if (ret === 0) {
                    z.c = z.l - v_8;
                    break lab8;
                  }
                  if (ret < 0) {
                    return ret;
                  }
                }
              } while (false);
            }
          }
          {
            const ret: number = r_Suffix_Noun_Step3(z);
            if (ret === 0) {
              break lab7;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        z.c = z.l - v_3;
        {
          const ret: number = r_Suffix_All_alef_maqsura(z);
          if (ret === 0) {
            break lab0;
          }
          if (ret < 0) {
            return ret;
          }
        }
      } while (false);
    }
    z.c = z.l - v_2;
  }
  z.c = z.lb;
  {
    lab18: {
      v_12 = z.c;
      {
        lab19: {
          v_13 = z.c;
          {
            const ret: number = r_Prefix_Step1(z);
            if (ret === 0) {
              z.c = v_13;
              break lab19;
            }
            if (ret < 0) {
              return ret;
            }
          }
        }
      }
      {
        lab20: {
          v_14 = z.c;
          {
            const ret: number = r_Prefix_Step2(z);
            if (ret === 0) {
              z.c = v_14;
              break lab20;
            }
            if (ret < 0) {
              return ret;
            }
          }
        }
      }
      do {
        lab21: {
          v_15 = z.c;
          {
            const ret: number = r_Prefix_Step3a_Noun(z);
            if (ret === 0) {
              break lab21;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        lab22: {
          z.c = v_15;
          if ((z as any as SN_local).b_is_noun === 0) {
            break lab22;
          }
          {
            const ret: number = r_Prefix_Step3b_Noun(z);
            if (ret === 0) {
              break lab22;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        z.c = v_15;
        if ((z as any as SN_local).b_is_verb === 0) {
          break lab18;
        }
        {
          lab23: {
            v_16 = z.c;
            {
              const ret: number = r_Prefix_Step3_Verb(z);
              if (ret === 0) {
                z.c = v_16;
                break lab23;
              }
              if (ret < 0) {
                return ret;
              }
            }
          }
        }
        {
          const ret: number = r_Prefix_Step4_Verb(z);
          if (ret === 0) {
            break lab18;
          }
          if (ret < 0) {
            return ret;
          }
        }
      } while (false);
    }
    z.c = v_12;
  }
  {
    const ret: number = r_Normalize_post(z);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function arabic_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).b_is_defined = 0;
    (z as any as SN_local).b_is_verb = 0;
    (z as any as SN_local).b_is_noun = 0;
  }
  return z;
}

export function arabic_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
