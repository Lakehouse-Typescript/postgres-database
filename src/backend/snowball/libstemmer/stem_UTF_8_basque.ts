// Generated from basque.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { find_among_b, in_grouping_U, out_grouping_U, skip_utf8, slice_del, slice_from_s } from './utilities.ts';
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

export const s_0: Ptr = byteArray([106 /* 'j' */, 111 /* 'o' */, 107 /* 'k' */], 3);
export const s_1: Ptr = byteArray([116 /* 't' */, 114 /* 'r' */, 97 /* 'a' */], 3);
export const s_2: Ptr = byteArray([109 /* 'm' */, 105 /* 'i' */, 110 /* 'n' */, 117 /* 'u' */, 116 /* 't' */, 117 /* 'u' */], 6);
export const s_3: Ptr = byteArray([122 /* 'z' */], 1);
export const s_0_0: Ptr = byteArray([105 /* 'i' */, 100 /* 'd' */, 101 /* 'e' */, 97 /* 'a' */], 4);
export const s_0_1: Ptr = byteArray([98 /* 'b' */, 105 /* 'i' */, 100 /* 'd' */, 101 /* 'e' */, 97 /* 'a' */], 5);
export const s_0_2: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */, 100 /* 'd' */, 101 /* 'e' */, 97 /* 'a' */], 5);
export const s_0_3: Ptr = byteArray([112 /* 'p' */, 105 /* 'i' */, 100 /* 'd' */, 101 /* 'e' */, 97 /* 'a' */], 5);
export const s_0_4: Ptr = byteArray([107 /* 'k' */, 117 /* 'u' */, 110 /* 'n' */, 100 /* 'd' */, 101 /* 'e' */, 97 /* 'a' */], 6);
export const s_0_5: Ptr = byteArray([103 /* 'g' */, 97 /* 'a' */, 108 /* 'l' */, 101 /* 'e' */, 97 /* 'a' */], 5);
export const s_0_6: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 105 /* 'i' */, 108 /* 'l' */, 101 /* 'e' */, 97 /* 'a' */], 6);
export const s_0_7: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */, 105 /* 'i' */, 108 /* 'l' */, 101 /* 'e' */, 97 /* 'a' */], 7);
export const s_0_8: Ptr = byteArray([103 /* 'g' */, 117 /* 'u' */, 110 /* 'n' */, 101 /* 'e' */, 97 /* 'a' */], 5);
export const s_0_9: Ptr = byteArray([107 /* 'k' */, 117 /* 'u' */, 110 /* 'n' */, 101 /* 'e' */, 97 /* 'a' */], 5);
export const s_0_10: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */, 103 /* 'g' */, 97 /* 'a' */], 5);
export const s_0_11: Ptr = byteArray([103 /* 'g' */, 97 /* 'a' */, 105 /* 'i' */, 97 /* 'a' */], 4);
export const s_0_12: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 100 /* 'd' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_0_13: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 108 /* 'l' */, 100 /* 'd' */, 105 /* 'i' */, 97 /* 'a' */], 6);
export const s_0_14: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_0_15: Ptr = byteArray([103 /* 'g' */, 97 /* 'a' */, 114 /* 'r' */, 114 /* 'r' */, 105 /* 'i' */, 97 /* 'a' */], 6);
export const s_0_16: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */, 114 /* 'r' */, 114 /* 'r' */, 105 /* 'i' */, 97 /* 'a' */], 6);
export const s_0_17: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */], 2);
export const s_0_18: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */, 107 /* 'k' */, 97 /* 'a' */], 5);
export const s_0_19: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */], 2);
export const s_0_20: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 97 /* 'a' */], 4);
export const s_0_21: Ptr = byteArray([112 /* 'p' */, 101 /* 'e' */, 110 /* 'n' */, 97 /* 'a' */], 4);
export const s_0_22: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */, 110 /* 'n' */, 97 /* 'a' */], 4);
export const s_0_23: Ptr = byteArray([101 /* 'e' */, 122 /* 'z' */, 105 /* 'i' */, 110 /* 'n' */, 97 /* 'a' */], 5);
export const s_0_24: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 122 /* 'z' */, 105 /* 'i' */, 110 /* 'n' */, 97 /* 'a' */], 6);
export const s_0_25: Ptr = byteArray([107 /* 'k' */, 117 /* 'u' */, 110 /* 'n' */, 97 /* 'a' */], 4);
export const s_0_26: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 110 /* 'n' */, 97 /* 'a' */], 4);
export const s_0_27: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */, 122 /* 'z' */, 117 /* 'u' */, 110 /* 'n' */, 97 /* 'a' */], 6);
export const s_0_28: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */], 3);
export const s_0_29: Ptr = byteArray([98 /* 'b' */, 101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */], 4);
export const s_0_30: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 97 /* 'a' */, 98 /* 'b' */, 101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */], 7);
export const s_0_31: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */], 4);
export const s_0_32: Ptr = byteArray([112 /* 'p' */, 101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */], 4);
export const s_0_33: Ptr = byteArray([111 /* 'o' */, 114 /* 'r' */, 114 /* 'r' */, 97 /* 'a' */], 4);
export const s_0_34: Ptr = byteArray([107 /* 'k' */, 111 /* 'o' */, 114 /* 'r' */, 114 /* 'r' */, 97 /* 'a' */], 5);
export const s_0_35: Ptr = byteArray([100 /* 'd' */, 117 /* 'u' */, 114 /* 'r' */, 97 /* 'a' */], 4);
export const s_0_36: Ptr = byteArray([103 /* 'g' */, 117 /* 'u' */, 114 /* 'r' */, 97 /* 'a' */], 4);
export const s_0_37: Ptr = byteArray([107 /* 'k' */, 117 /* 'u' */, 114 /* 'r' */, 97 /* 'a' */], 4);
export const s_0_38: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 114 /* 'r' */, 97 /* 'a' */], 4);
export const s_0_39: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */, 97 /* 'a' */], 3);
export const s_0_40: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 116 /* 't' */, 97 /* 'a' */], 4);
export const s_0_41: Ptr = byteArray([103 /* 'g' */, 97 /* 'a' */, 105 /* 'i' */, 108 /* 'l' */, 117 /* 'u' */, 97 /* 'a' */], 6);
export const s_0_42: Ptr = byteArray([101 /* 'e' */, 122 /* 'z' */, 97 /* 'a' */], 3);
export const s_0_43: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 114 /* 'r' */, 101 /* 'e' */, 122 /* 'z' */, 97 /* 'a' */], 6);
export const s_0_44: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */], 3);
export const s_0_45: Ptr = byteArray([103 /* 'g' */, 97 /* 'a' */, 105 /* 'i' */, 116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */], 6);
export const s_0_46: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */, 105 /* 'i' */, 116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */], 6);
export const s_0_47: Ptr = byteArray([107 /* 'k' */, 117 /* 'u' */, 110 /* 'n' */, 116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */], 6);
export const s_0_48: Ptr = byteArray([105 /* 'i' */, 100 /* 'd' */, 101 /* 'e' */], 3);
export const s_0_49: Ptr = byteArray([98 /* 'b' */, 105 /* 'i' */, 100 /* 'd' */, 101 /* 'e' */], 4);
export const s_0_50: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */, 100 /* 'd' */, 101 /* 'e' */], 4);
export const s_0_51: Ptr = byteArray([112 /* 'p' */, 105 /* 'i' */, 100 /* 'd' */, 101 /* 'e' */], 4);
export const s_0_52: Ptr = byteArray([107 /* 'k' */, 117 /* 'u' */, 110 /* 'n' */, 100 /* 'd' */, 101 /* 'e' */], 5);
export const s_0_53: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */, 107 /* 'k' */, 101 /* 'e' */], 5);
export const s_0_54: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 101 /* 'e' */, 107 /* 'k' */, 101 /* 'e' */], 5);
export const s_0_55: Ptr = byteArray([108 /* 'l' */, 101 /* 'e' */], 2);
export const s_0_56: Ptr = byteArray([103 /* 'g' */, 97 /* 'a' */, 108 /* 'l' */, 101 /* 'e' */], 4);
export const s_0_57: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 105 /* 'i' */, 108 /* 'l' */, 101 /* 'e' */], 5);
export const s_0_58: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */, 105 /* 'i' */, 108 /* 'l' */, 101 /* 'e' */], 6);
export const s_0_59: Ptr = byteArray([103 /* 'g' */, 117 /* 'u' */, 110 /* 'n' */, 101 /* 'e' */], 4);
export const s_0_60: Ptr = byteArray([107 /* 'k' */, 117 /* 'u' */, 110 /* 'n' */, 101 /* 'e' */], 4);
export const s_0_61: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 101 /* 'e' */], 3);
export const s_0_62: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 122 /* 'z' */, 101 /* 'e' */], 4);
export const s_0_63: Ptr = byteArray([103 /* 'g' */, 97 /* 'a' */, 105 /* 'i' */], 3);
export const s_0_64: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 100 /* 'd' */, 105 /* 'i' */], 4);
export const s_0_65: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 108 /* 'l' */, 100 /* 'd' */, 105 /* 'i' */], 5);
export const s_0_66: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */], 2);
export const s_0_67: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */], 3);
export const s_0_68: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */], 4);
export const s_0_69: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */], 4);
export const s_0_70: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */], 4);
export const s_0_71: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */, 97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */], 5);
export const s_0_72: Ptr = byteArray([103 /* 'g' */, 97 /* 'a' */, 114 /* 'r' */, 114 /* 'r' */, 105 /* 'i' */], 5);
export const s_0_73: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */, 114 /* 'r' */, 114 /* 'r' */, 105 /* 'i' */], 5);
export const s_0_74: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 97 /* 'a' */, 122 /* 'z' */, 105 /* 'i' */], 5);
export const s_0_75: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 114 /* 'r' */, 97 /* 'a' */, 122 /* 'z' */, 105 /* 'i' */], 6);
export const s_0_76: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */], 2);
export const s_0_77: Ptr = byteArray([101 /* 'e' */, 97 /* 'a' */, 110 /* 'n' */], 3);
export const s_0_78: Ptr = byteArray([114 /* 'r' */, 101 /* 'e' */, 97 /* 'a' */, 110 /* 'n' */], 4);
export const s_0_79: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */, 110 /* 'n' */], 3);
export const s_0_80: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */, 97 /* 'a' */, 110 /* 'n' */], 4);
export const s_0_81: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 115 /* 's' */, 101 /* 'e' */, 100 /* 'd' */, 101 /* 'e' */, 110 /* 'n' */], 7);
export const s_0_82: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */], 3);
export const s_0_83: Ptr = byteArray([112 /* 'p' */, 101 /* 'e' */, 110 /* 'n' */], 3);
export const s_0_84: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */, 110 /* 'n' */], 3);
export const s_0_85: Ptr = byteArray([114 /* 'r' */, 101 /* 'e' */, 107 /* 'k' */, 105 /* 'i' */, 110 /* 'n' */], 5);
export const s_0_86: Ptr = byteArray([101 /* 'e' */, 122 /* 'z' */, 105 /* 'i' */, 110 /* 'n' */], 4);
export const s_0_87: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 122 /* 'z' */, 105 /* 'i' */, 110 /* 'n' */], 5);
export const s_0_88: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 110 /* 'n' */], 3);
export const s_0_89: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */, 122 /* 'z' */, 117 /* 'u' */, 110 /* 'n' */], 5);
export const s_0_90: Ptr = byteArray([103 /* 'g' */, 111 /* 'o' */], 2);
export const s_0_91: Ptr = byteArray([97 /* 'a' */, 103 /* 'g' */, 111 /* 'o' */], 3);
export const s_0_92: Ptr = byteArray([116 /* 't' */, 105 /* 'i' */, 111 /* 'o' */], 3);
export const s_0_93: Ptr = byteArray([100 /* 'd' */, 97 /* 'a' */, 107 /* 'k' */, 111 /* 'o' */], 4);
export const s_0_94: Ptr = byteArray([111 /* 'o' */, 114 /* 'r' */], 2);
export const s_0_95: Ptr = byteArray([107 /* 'k' */, 111 /* 'o' */, 114 /* 'r' */], 3);
export const s_0_96: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */, 116 /* 't' */], 4);
export const s_0_97: Ptr = byteArray([100 /* 'd' */, 117 /* 'u' */], 2);
export const s_0_98: Ptr = byteArray([103 /* 'g' */, 97 /* 'a' */, 105 /* 'i' */, 108 /* 'l' */, 117 /* 'u' */], 5);
export const s_0_99: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */], 2);
export const s_0_100: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 117 /* 'u' */], 3);
export const s_0_101: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 100 /* 'd' */, 97 /* 'a' */, 116 /* 't' */, 117 /* 'u' */], 6);
export const s_0_102: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 116 /* 't' */, 117 /* 'u' */], 4);
export const s_0_103: Ptr = byteArray([98 /* 'b' */, 97 /* 'a' */, 100 /* 'd' */, 105 /* 'i' */, 116 /* 't' */, 117 /* 'u' */], 6);
export const s_0_104: Ptr = byteArray([101 /* 'e' */, 122 /* 'z' */], 2);
export const s_0_105: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 114 /* 'r' */, 101 /* 'e' */, 122 /* 'z' */], 5);
export const s_0_106: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 101 /* 'e' */, 122 /* 'z' */], 4);
export const s_0_107: Ptr = byteArray([103 /* 'g' */, 97 /* 'a' */, 105 /* 'i' */, 116 /* 't' */, 122 /* 'z' */], 5);
export const s_0_108: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */, 105 /* 'i' */, 116 /* 't' */, 122 /* 'z' */], 5);
export const a_0: among[] = structArray(among, 109, [{ s_size: 4, s: s_0_0, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_1, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_0_2, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_0_3, substring_i: -3, result: 1, function: 0 }, { s_size: 6, s: s_0_4, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_5, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_0_6, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_0_7, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_8, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_9, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_10, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_11, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_12, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_0_13, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_0_14, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_0_15, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_0_16, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_17, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_18, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_0_19, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_20, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_21, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_22, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_23, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_0_24, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_0_25, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_26, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_0_27, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_0_28, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_29, substring_i: -1, result: 1, function: 0 }, { s_size: 7, s: s_0_30, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_0_31, substring_i: -3, result: 1, function: 0 }, { s_size: 4, s: s_0_32, substring_i: -4, result: 1, function: 0 }, { s_size: 4, s: s_0_33, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_34, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_0_35, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_36, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_37, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_38, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_0_39, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_40, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_0_41, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_0_42, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_0_43, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_0_44, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_0_45, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_0_46, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_0_47, substring_i: -3, result: 1, function: 0 }, { s_size: 3, s: s_0_48, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_49, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_0_50, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_0_51, substring_i: -3, result: 1, function: 0 }, { s_size: 5, s: s_0_52, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_53, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_54, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_55, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_56, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_0_57, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_0_58, substring_i: -3, result: 1, function: 0 }, { s_size: 4, s: s_0_59, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_60, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_0_61, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_62, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_0_63, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_64, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_65, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_0_66, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_0_67, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_68, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_0_69, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_0_70, substring_i: -3, result: 1, function: 0 }, { s_size: 5, s: s_0_71, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_0_72, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_0_73, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_74, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_0_75, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_0_76, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_0_77, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_0_78, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_0_79, substring_i: -3, result: 1, function: 0 }, { s_size: 4, s: s_0_80, substring_i: -4, result: 1, function: 0 }, { s_size: 7, s: s_0_81, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_82, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_0_83, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_0_84, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_85, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_0_86, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_87, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_0_88, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_89, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_90, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_0_91, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_0_92, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_93, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_94, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_0_95, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_0_96, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_97, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_98, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_99, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_0_100, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_0_101, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_0_102, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_0_103, substring_i: -4, result: -1, function: 0 }, { s_size: 2, s: s_0_104, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_105, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_0_106, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_0_107, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_108, substring_i: 0, result: 1, function: 0 }]);
export const s_1_0: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 97 /* 'a' */], 3);
export const s_1_1: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */, 100 /* 'd' */, 97 /* 'a' */], 4);
export const s_1_2: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 100 /* 'd' */, 97 /* 'a' */], 4);
export const s_1_3: Ptr = byteArray([100 /* 'd' */, 101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 97 /* 'a' */], 5);
export const s_1_4: Ptr = byteArray([103 /* 'g' */, 97 /* 'a' */, 98 /* 'b' */, 101 /* 'e' */, 97 /* 'a' */], 5);
export const s_1_5: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */, 98 /* 'b' */, 101 /* 'e' */, 97 /* 'a' */], 5);
export const s_1_6: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 100 /* 'd' */, 101 /* 'e' */, 97 /* 'a' */], 5);
export const s_1_7: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */, 108 /* 'l' */, 100 /* 'd' */, 101 /* 'e' */, 97 /* 'a' */], 6);
export const s_1_8: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 108 /* 'l' */, 100 /* 'd' */, 101 /* 'e' */, 97 /* 'a' */], 6);
export const s_1_9: Ptr = byteArray([111 /* 'o' */, 114 /* 'r' */, 100 /* 'd' */, 101 /* 'e' */, 97 /* 'a' */], 5);
export const s_1_10: Ptr = byteArray([122 /* 'z' */, 97 /* 'a' */, 108 /* 'l' */, 101 /* 'e' */, 97 /* 'a' */], 5);
export const s_1_11: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */, 108 /* 'l' */, 101 /* 'e' */, 97 /* 'a' */], 6);
export const s_1_12: Ptr = byteArray([103 /* 'g' */, 105 /* 'i' */, 108 /* 'l' */, 101 /* 'e' */, 97 /* 'a' */], 5);
export const s_1_13: Ptr = byteArray([101 /* 'e' */, 109 /* 'm' */, 101 /* 'e' */, 97 /* 'a' */], 4);
export const s_1_14: Ptr = byteArray([107 /* 'k' */, 117 /* 'u' */, 109 /* 'm' */, 101 /* 'e' */, 97 /* 'a' */], 5);
export const s_1_15: Ptr = byteArray([110 /* 'n' */, 101 /* 'e' */, 97 /* 'a' */], 3);
export const s_1_16: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 101 /* 'e' */, 97 /* 'a' */], 4);
export const s_1_17: Ptr = byteArray([122 /* 'z' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 101 /* 'e' */, 97 /* 'a' */], 6);
export const s_1_18: Ptr = byteArray([117 /* 'u' */, 110 /* 'n' */, 101 /* 'e' */, 97 /* 'a' */], 4);
export const s_1_19: Ptr = byteArray([103 /* 'g' */, 117 /* 'u' */, 110 /* 'n' */, 101 /* 'e' */, 97 /* 'a' */], 5);
export const s_1_20: Ptr = byteArray([112 /* 'p' */, 101 /* 'e' */, 97 /* 'a' */], 3);
export const s_1_21: Ptr = byteArray([97 /* 'a' */, 117 /* 'u' */, 114 /* 'r' */, 114 /* 'r' */, 101 /* 'e' */, 97 /* 'a' */], 6);
export const s_1_22: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 97 /* 'a' */], 3);
export const s_1_23: Ptr = byteArray([107 /* 'k' */, 111 /* 'o' */, 116 /* 't' */, 101 /* 'e' */, 97 /* 'a' */], 5);
export const s_1_24: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 116 /* 't' */, 101 /* 'e' */, 97 /* 'a' */], 5);
export const s_1_25: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */, 116 /* 't' */, 101 /* 'e' */, 97 /* 'a' */], 5);
export const s_1_26: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */, 120 /* 'x' */, 101 /* 'e' */, 97 /* 'a' */], 5);
export const s_1_27: Ptr = byteArray([103 /* 'g' */, 97 /* 'a' */], 2);
export const s_1_28: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 103 /* 'g' */, 97 /* 'a' */], 4);
export const s_1_29: Ptr = byteArray([103 /* 'g' */, 97 /* 'a' */, 105 /* 'i' */, 97 /* 'a' */], 4);
export const s_1_30: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 100 /* 'd' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_1_31: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 108 /* 'l' */, 100 /* 'd' */, 105 /* 'i' */, 97 /* 'a' */], 6);
export const s_1_32: Ptr = byteArray([104 /* 'h' */, 97 /* 'a' */, 110 /* 'n' */, 100 /* 'd' */, 105 /* 'i' */, 97 /* 'a' */], 6);
export const s_1_33: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 105 /* 'i' */, 97 /* 'a' */], 6);
export const s_1_34: Ptr = byteArray([103 /* 'g' */, 101 /* 'e' */, 105 /* 'i' */, 97 /* 'a' */], 4);
export const s_1_35: Ptr = byteArray([101 /* 'e' */, 103 /* 'g' */, 105 /* 'i' */, 97 /* 'a' */], 4);
export const s_1_36: Ptr = byteArray([100 /* 'd' */, 101 /* 'e' */, 103 /* 'g' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_1_37: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 103 /* 'g' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_1_38: Ptr = byteArray([110 /* 'n' */, 97 /* 'a' */, 104 /* 'h' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_1_39: Ptr = byteArray([111 /* 'o' */, 104 /* 'h' */, 105 /* 'i' */, 97 /* 'a' */], 4);
export const s_1_40: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */, 97 /* 'a' */], 3);
export const s_1_41: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */, 107 /* 'k' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_1_42: Ptr = byteArray([111 /* 'o' */, 105 /* 'i' */, 97 /* 'a' */], 3);
export const s_1_43: Ptr = byteArray([107 /* 'k' */, 111 /* 'o' */, 105 /* 'i' */, 97 /* 'a' */], 4);
export const s_1_44: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */, 97 /* 'a' */], 4);
export const s_1_45: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_1_46: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_1_47: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_1_48: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 105 /* 'i' */, 97 /* 'a' */], 4);
export const s_1_49: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 114 /* 'r' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_1_50: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 114 /* 'r' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_1_51: Ptr = byteArray([103 /* 'g' */, 97 /* 'a' */, 114 /* 'r' */, 114 /* 'r' */, 105 /* 'i' */, 97 /* 'a' */], 6);
export const s_1_52: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 114 /* 'r' */, 114 /* 'r' */, 105 /* 'i' */, 97 /* 'a' */], 6);
export const s_1_53: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */, 114 /* 'r' */, 114 /* 'r' */, 105 /* 'i' */, 97 /* 'a' */], 6);
export const s_1_54: Ptr = byteArray([100 /* 'd' */, 117 /* 'u' */, 114 /* 'r' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_1_55: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 105 /* 'i' */, 97 /* 'a' */], 4);
export const s_1_56: Ptr = byteArray([116 /* 't' */, 105 /* 'i' */, 97 /* 'a' */], 3);
export const s_1_57: Ptr = byteArray([101 /* 'e' */, 122 /* 'z' */, 105 /* 'i' */, 97 /* 'a' */], 4);
export const s_1_58: Ptr = byteArray([98 /* 'b' */, 105 /* 'i' */, 122 /* 'z' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_1_59: Ptr = byteArray([111 /* 'o' */, 110 /* 'n' */, 116 /* 't' */, 122 /* 'z' */, 105 /* 'i' */, 97 /* 'a' */], 6);
export const s_1_60: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */], 2);
export const s_1_61: Ptr = byteArray([106 /* 'j' */, 111 /* 'o' */, 107 /* 'k' */, 97 /* 'a' */], 4);
export const s_1_62: Ptr = byteArray([97 /* 'a' */, 117 /* 'u' */, 114 /* 'r' */, 107 /* 'k' */, 97 /* 'a' */], 5);
export const s_1_63: Ptr = byteArray([115 /* 's' */, 107 /* 'k' */, 97 /* 'a' */], 3);
export const s_1_64: Ptr = byteArray([120 /* 'x' */, 107 /* 'k' */, 97 /* 'a' */], 3);
export const s_1_65: Ptr = byteArray([122 /* 'z' */, 107 /* 'k' */, 97 /* 'a' */], 3);
export const s_1_66: Ptr = byteArray([103 /* 'g' */, 105 /* 'i' */, 98 /* 'b' */, 101 /* 'e' */, 108 /* 'l' */, 97 /* 'a' */], 6);
export const s_1_67: Ptr = byteArray([103 /* 'g' */, 101 /* 'e' */, 108 /* 'l' */, 97 /* 'a' */], 4);
export const s_1_68: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */, 105 /* 'i' */, 108 /* 'l' */, 97 /* 'a' */], 5);
export const s_1_69: Ptr = byteArray([115 /* 's' */, 107 /* 'k' */, 105 /* 'i' */, 108 /* 'l' */, 97 /* 'a' */], 5);
export const s_1_70: Ptr = byteArray([116 /* 't' */, 105 /* 'i' */, 108 /* 'l' */, 97 /* 'a' */], 4);
export const s_1_71: Ptr = byteArray([111 /* 'o' */, 108 /* 'l' */, 97 /* 'a' */], 3);
export const s_1_72: Ptr = byteArray([110 /* 'n' */, 97 /* 'a' */], 2);
export const s_1_73: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */, 110 /* 'n' */, 97 /* 'a' */], 4);
export const s_1_74: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 97 /* 'a' */], 3);
export const s_1_75: Ptr = byteArray([103 /* 'g' */, 97 /* 'a' */, 114 /* 'r' */, 114 /* 'r' */, 101 /* 'e' */, 110 /* 'n' */, 97 /* 'a' */], 7);
export const s_1_76: Ptr = byteArray([103 /* 'g' */, 101 /* 'e' */, 114 /* 'r' */, 114 /* 'r' */, 101 /* 'e' */, 110 /* 'n' */, 97 /* 'a' */], 7);
export const s_1_77: Ptr = byteArray([117 /* 'u' */, 114 /* 'r' */, 114 /* 'r' */, 101 /* 'e' */, 110 /* 'n' */, 97 /* 'a' */], 6);
export const s_1_78: Ptr = byteArray([122 /* 'z' */, 97 /* 'a' */, 105 /* 'i' */, 110 /* 'n' */, 97 /* 'a' */], 5);
export const s_1_79: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */, 105 /* 'i' */, 110 /* 'n' */, 97 /* 'a' */], 6);
export const s_1_80: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */, 110 /* 'n' */, 97 /* 'a' */], 4);
export const s_1_81: Ptr = byteArray([109 /* 'm' */, 105 /* 'i' */, 110 /* 'n' */, 97 /* 'a' */], 4);
export const s_1_82: Ptr = byteArray([103 /* 'g' */, 97 /* 'a' */, 114 /* 'r' */, 110 /* 'n' */, 97 /* 'a' */], 5);
export const s_1_83: Ptr = byteArray([117 /* 'u' */, 110 /* 'n' */, 97 /* 'a' */], 3);
export const s_1_84: Ptr = byteArray([100 /* 'd' */, 117 /* 'u' */, 110 /* 'n' */, 97 /* 'a' */], 4);
export const s_1_85: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 117 /* 'u' */, 110 /* 'n' */, 97 /* 'a' */], 5);
export const s_1_86: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 115 /* 's' */, 117 /* 'u' */, 110 /* 'n' */, 97 /* 'a' */], 6);
export const s_1_87: Ptr = byteArray([111 /* 'o' */, 110 /* 'n' */, 100 /* 'd' */, 111 /* 'o' */, 97 /* 'a' */], 5);
export const s_1_88: Ptr = byteArray([107 /* 'k' */, 111 /* 'o' */, 110 /* 'n' */, 100 /* 'd' */, 111 /* 'o' */, 97 /* 'a' */], 6);
export const s_1_89: Ptr = byteArray([110 /* 'n' */, 103 /* 'g' */, 111 /* 'o' */, 97 /* 'a' */], 4);
export const s_1_90: Ptr = byteArray([122 /* 'z' */, 105 /* 'i' */, 111 /* 'o' */, 97 /* 'a' */], 4);
export const s_1_91: Ptr = byteArray([107 /* 'k' */, 111 /* 'o' */, 97 /* 'a' */], 3);
export const s_1_92: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 107 /* 'k' */, 111 /* 'o' */, 97 /* 'a' */], 5);
export const s_1_93: Ptr = byteArray([122 /* 'z' */, 107 /* 'k' */, 111 /* 'o' */, 97 /* 'a' */], 4);
export const s_1_94: Ptr = byteArray([110 /* 'n' */, 111 /* 'o' */, 97 /* 'a' */], 3);
export const s_1_95: Ptr = byteArray([122 /* 'z' */, 105 /* 'i' */, 110 /* 'n' */, 111 /* 'o' */, 97 /* 'a' */], 5);
export const s_1_96: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 111 /* 'o' */, 97 /* 'a' */], 4);
export const s_1_97: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 114 /* 'r' */, 111 /* 'o' */, 97 /* 'a' */], 5);
export const s_1_98: Ptr = byteArray([122 /* 'z' */, 97 /* 'a' */, 114 /* 'r' */, 111 /* 'o' */, 97 /* 'a' */], 5);
export const s_1_99: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 111 /* 'o' */, 97 /* 'a' */], 4);
export const s_1_100: Ptr = byteArray([111 /* 'o' */, 114 /* 'r' */, 111 /* 'o' */, 97 /* 'a' */], 4);
export const s_1_101: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */, 111 /* 'o' */, 97 /* 'a' */], 4);
export const s_1_102: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */, 97 /* 'a' */], 3);
export const s_1_103: Ptr = byteArray([116 /* 't' */, 116 /* 't' */, 111 /* 'o' */, 97 /* 'a' */], 4);
export const s_1_104: Ptr = byteArray([122 /* 'z' */, 116 /* 't' */, 111 /* 'o' */, 97 /* 'a' */], 4);
export const s_1_105: Ptr = byteArray([116 /* 't' */, 120 /* 'x' */, 111 /* 'o' */, 97 /* 'a' */], 4);
export const s_1_106: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 111 /* 'o' */, 97 /* 'a' */], 4);
export const s_1_107: Ptr = byteArray([0xc3, 0xb1, 111 /* 'o' */, 97 /* 'a' */], 4);
export const s_1_108: Ptr = byteArray([114 /* 'r' */, 97 /* 'a' */], 2);
export const s_1_109: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 97 /* 'a' */], 3);
export const s_1_110: Ptr = byteArray([100 /* 'd' */, 97 /* 'a' */, 114 /* 'r' */, 97 /* 'a' */], 4);
export const s_1_111: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */, 97 /* 'a' */, 114 /* 'r' */, 97 /* 'a' */], 5);
export const s_1_112: Ptr = byteArray([116 /* 't' */, 105 /* 'i' */, 97 /* 'a' */, 114 /* 'r' */, 97 /* 'a' */], 5);
export const s_1_113: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 114 /* 'r' */, 97 /* 'a' */], 4);
export const s_1_114: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */, 97 /* 'a' */, 114 /* 'r' */, 97 /* 'a' */], 5);
export const s_1_115: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */, 114 /* 'r' */, 97 /* 'a' */], 5);
export const s_1_116: Ptr = byteArray([98 /* 'b' */, 101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */], 4);
export const s_1_117: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */], 4);
export const s_1_118: Ptr = byteArray([112 /* 'p' */, 101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */], 4);
export const s_1_119: Ptr = byteArray([111 /* 'o' */, 114 /* 'r' */, 97 /* 'a' */], 3);
export const s_1_120: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */, 114 /* 'r' */, 114 /* 'r' */, 97 /* 'a' */], 6);
export const s_1_121: Ptr = byteArray([107 /* 'k' */, 111 /* 'o' */, 114 /* 'r' */, 114 /* 'r' */, 97 /* 'a' */], 5);
export const s_1_122: Ptr = byteArray([116 /* 't' */, 114 /* 'r' */, 97 /* 'a' */], 3);
export const s_1_123: Ptr = byteArray([115 /* 's' */, 97 /* 'a' */], 2);
export const s_1_124: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */, 97 /* 'a' */], 3);
export const s_1_125: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */], 2);
export const s_1_126: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */, 97 /* 'a' */], 3);
export const s_1_127: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 116 /* 't' */, 97 /* 'a' */], 4);
export const s_1_128: Ptr = byteArray([115 /* 's' */, 116 /* 't' */, 97 /* 'a' */], 3);
export const s_1_129: Ptr = byteArray([100 /* 'd' */, 117 /* 'u' */, 97 /* 'a' */], 3);
export const s_1_130: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 117 /* 'u' */, 97 /* 'a' */], 6);
export const s_1_131: Ptr = byteArray([111 /* 'o' */, 114 /* 'r' */, 100 /* 'd' */, 117 /* 'u' */, 97 /* 'a' */], 5);
export const s_1_132: Ptr = byteArray([108 /* 'l' */, 101 /* 'e' */, 107 /* 'k' */, 117 /* 'u' */, 97 /* 'a' */], 5);
export const s_1_133: Ptr = byteArray([98 /* 'b' */, 117 /* 'u' */, 114 /* 'r' */, 117 /* 'u' */, 97 /* 'a' */], 5);
export const s_1_134: Ptr = byteArray([100 /* 'd' */, 117 /* 'u' */, 114 /* 'r' */, 117 /* 'u' */, 97 /* 'a' */], 5);
export const s_1_135: Ptr = byteArray([116 /* 't' */, 115 /* 's' */, 117 /* 'u' */, 97 /* 'a' */], 4);
export const s_1_136: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 97 /* 'a' */], 3);
export const s_1_137: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 117 /* 'u' */, 97 /* 'a' */], 6);
export const s_1_138: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 116 /* 't' */, 117 /* 'u' */, 97 /* 'a' */], 5);
export const s_1_139: Ptr = byteArray([116 /* 't' */, 120 /* 'x' */, 117 /* 'u' */, 97 /* 'a' */], 4);
export const s_1_140: Ptr = byteArray([122 /* 'z' */, 117 /* 'u' */, 97 /* 'a' */], 3);
export const s_1_141: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 117 /* 'u' */, 97 /* 'a' */], 4);
export const s_1_142: Ptr = byteArray([122 /* 'z' */, 97 /* 'a' */], 2);
export const s_1_143: Ptr = byteArray([101 /* 'e' */, 122 /* 'z' */, 97 /* 'a' */], 3);
export const s_1_144: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 111 /* 'o' */, 122 /* 'z' */, 97 /* 'a' */], 5);
export const s_1_145: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */], 3);
export const s_1_146: Ptr = byteArray([107 /* 'k' */, 111 /* 'o' */, 105 /* 'i' */, 116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */], 6);
export const s_1_147: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */], 5);
export const s_1_148: Ptr = byteArray([103 /* 'g' */, 105 /* 'i' */, 110 /* 'n' */, 116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */], 6);
export const s_1_149: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */, 110 /* 'n' */, 116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */], 6);
export const s_1_150: Ptr = byteArray([107 /* 'k' */, 117 /* 'u' */, 110 /* 'n' */, 116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */], 6);
export const s_1_151: Ptr = byteArray([103 /* 'g' */, 97 /* 'a' */, 98 /* 'b' */, 101 /* 'e' */], 4);
export const s_1_152: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */, 98 /* 'b' */, 101 /* 'e' */], 4);
export const s_1_153: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */, 100 /* 'd' */, 101 /* 'e' */], 4);
export const s_1_154: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 100 /* 'd' */, 101 /* 'e' */], 4);
export const s_1_155: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */, 108 /* 'l' */, 100 /* 'd' */, 101 /* 'e' */], 5);
export const s_1_156: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 108 /* 'l' */, 100 /* 'd' */, 101 /* 'e' */], 5);
export const s_1_157: Ptr = byteArray([111 /* 'o' */, 114 /* 'r' */, 100 /* 'd' */, 101 /* 'e' */], 4);
export const s_1_158: Ptr = byteArray([103 /* 'g' */, 101 /* 'e' */], 2);
export const s_1_159: Ptr = byteArray([122 /* 'z' */, 97 /* 'a' */, 108 /* 'l' */, 101 /* 'e' */], 4);
export const s_1_160: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */, 108 /* 'l' */, 101 /* 'e' */], 5);
export const s_1_161: Ptr = byteArray([103 /* 'g' */, 105 /* 'i' */, 108 /* 'l' */, 101 /* 'e' */], 4);
export const s_1_162: Ptr = byteArray([101 /* 'e' */, 109 /* 'm' */, 101 /* 'e' */], 3);
export const s_1_163: Ptr = byteArray([107 /* 'k' */, 117 /* 'u' */, 109 /* 'm' */, 101 /* 'e' */], 4);
export const s_1_164: Ptr = byteArray([110 /* 'n' */, 101 /* 'e' */], 2);
export const s_1_165: Ptr = byteArray([122 /* 'z' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 101 /* 'e' */], 5);
export const s_1_166: Ptr = byteArray([117 /* 'u' */, 110 /* 'n' */, 101 /* 'e' */], 3);
export const s_1_167: Ptr = byteArray([103 /* 'g' */, 117 /* 'u' */, 110 /* 'n' */, 101 /* 'e' */], 4);
export const s_1_168: Ptr = byteArray([112 /* 'p' */, 101 /* 'e' */], 2);
export const s_1_169: Ptr = byteArray([97 /* 'a' */, 117 /* 'u' */, 114 /* 'r' */, 114 /* 'r' */, 101 /* 'e' */], 5);
export const s_1_170: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */], 2);
export const s_1_171: Ptr = byteArray([107 /* 'k' */, 111 /* 'o' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_1_172: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_1_173: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_1_174: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */, 120 /* 'x' */, 101 /* 'e' */], 4);
export const s_1_175: Ptr = byteArray([103 /* 'g' */, 97 /* 'a' */, 105 /* 'i' */], 3);
export const s_1_176: Ptr = byteArray([100 /* 'd' */, 105 /* 'i' */], 2);
export const s_1_177: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 100 /* 'd' */, 105 /* 'i' */], 4);
export const s_1_178: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 108 /* 'l' */, 100 /* 'd' */, 105 /* 'i' */], 5);
export const s_1_179: Ptr = byteArray([103 /* 'g' */, 101 /* 'e' */, 108 /* 'l' */, 100 /* 'd' */, 105 /* 'i' */], 5);
export const s_1_180: Ptr = byteArray([104 /* 'h' */, 97 /* 'a' */, 110 /* 'n' */, 100 /* 'd' */, 105 /* 'i' */], 5);
export const s_1_181: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 105 /* 'i' */], 5);
export const s_1_182: Ptr = byteArray([103 /* 'g' */, 101 /* 'e' */, 105 /* 'i' */], 3);
export const s_1_183: Ptr = byteArray([101 /* 'e' */, 103 /* 'g' */, 105 /* 'i' */], 3);
export const s_1_184: Ptr = byteArray([100 /* 'd' */, 101 /* 'e' */, 103 /* 'g' */, 105 /* 'i' */], 4);
export const s_1_185: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 103 /* 'g' */, 105 /* 'i' */], 4);
export const s_1_186: Ptr = byteArray([110 /* 'n' */, 97 /* 'a' */, 104 /* 'h' */, 105 /* 'i' */], 4);
export const s_1_187: Ptr = byteArray([111 /* 'o' */, 104 /* 'h' */, 105 /* 'i' */], 3);
export const s_1_188: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */], 2);
export const s_1_189: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */, 107 /* 'k' */, 105 /* 'i' */], 4);
export const s_1_190: Ptr = byteArray([111 /* 'o' */, 105 /* 'i' */], 2);
export const s_1_191: Ptr = byteArray([103 /* 'g' */, 111 /* 'o' */, 105 /* 'i' */], 3);
export const s_1_192: Ptr = byteArray([107 /* 'k' */, 111 /* 'o' */, 105 /* 'i' */], 3);
export const s_1_193: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */], 3);
export const s_1_194: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */], 4);
export const s_1_195: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */], 4);
export const s_1_196: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */], 4);
export const s_1_197: Ptr = byteArray([103 /* 'g' */, 97 /* 'a' */, 114 /* 'r' */, 114 /* 'r' */, 105 /* 'i' */], 5);
export const s_1_198: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 114 /* 'r' */, 114 /* 'r' */, 105 /* 'i' */], 5);
export const s_1_199: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */, 114 /* 'r' */, 114 /* 'r' */, 105 /* 'i' */], 5);
export const s_1_200: Ptr = byteArray([100 /* 'd' */, 117 /* 'u' */, 114 /* 'r' */, 105 /* 'i' */], 4);
export const s_1_201: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 105 /* 'i' */], 3);
export const s_1_202: Ptr = byteArray([116 /* 't' */, 105 /* 'i' */], 2);
export const s_1_203: Ptr = byteArray([111 /* 'o' */, 110 /* 'n' */, 116 /* 't' */, 122 /* 'z' */, 105 /* 'i' */], 5);
export const s_1_204: Ptr = byteArray([0xc3, 0xb1, 105 /* 'i' */], 3);
export const s_1_205: Ptr = byteArray([97 /* 'a' */, 107 /* 'k' */], 2);
export const s_1_206: Ptr = byteArray([101 /* 'e' */, 107 /* 'k' */], 2);
export const s_1_207: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */, 107 /* 'k' */], 5);
export const s_1_208: Ptr = byteArray([103 /* 'g' */, 105 /* 'i' */, 98 /* 'b' */, 101 /* 'e' */, 108 /* 'l' */], 5);
export const s_1_209: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 108 /* 'l' */], 3);
export const s_1_210: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */, 105 /* 'i' */, 108 /* 'l' */], 4);
export const s_1_211: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */, 110 /* 'n' */], 3);
export const s_1_212: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 110 /* 'n' */], 3);
export const s_1_213: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */, 97 /* 'a' */, 110 /* 'n' */], 4);
export const s_1_214: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */], 2);
export const s_1_215: Ptr = byteArray([114 /* 'r' */, 101 /* 'e' */, 110 /* 'n' */], 3);
export const s_1_216: Ptr = byteArray([103 /* 'g' */, 97 /* 'a' */, 114 /* 'r' */, 114 /* 'r' */, 101 /* 'e' */, 110 /* 'n' */], 6);
export const s_1_217: Ptr = byteArray([103 /* 'g' */, 101 /* 'e' */, 114 /* 'r' */, 114 /* 'r' */, 101 /* 'e' */, 110 /* 'n' */], 6);
export const s_1_218: Ptr = byteArray([117 /* 'u' */, 114 /* 'r' */, 114 /* 'r' */, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_1_219: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 110 /* 'n' */], 3);
export const s_1_220: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 101 /* 'e' */, 110 /* 'n' */], 4);
export const s_1_221: Ptr = byteArray([122 /* 'z' */, 97 /* 'a' */, 105 /* 'i' */, 110 /* 'n' */], 4);
export const s_1_222: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */, 105 /* 'i' */, 110 /* 'n' */], 5);
export const s_1_223: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */, 110 /* 'n' */], 3);
export const s_1_224: Ptr = byteArray([109 /* 'm' */, 105 /* 'i' */, 110 /* 'n' */], 3);
export const s_1_225: Ptr = byteArray([100 /* 'd' */, 117 /* 'u' */, 110 /* 'n' */], 3);
export const s_1_226: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 117 /* 'u' */, 110 /* 'n' */], 4);
export const s_1_227: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 115 /* 's' */, 117 /* 'u' */, 110 /* 'n' */], 5);
export const s_1_228: Ptr = byteArray([97 /* 'a' */, 105 /* 'i' */, 122 /* 'z' */, 117 /* 'u' */, 110 /* 'n' */], 5);
export const s_1_229: Ptr = byteArray([111 /* 'o' */, 110 /* 'n' */, 100 /* 'd' */, 111 /* 'o' */], 4);
export const s_1_230: Ptr = byteArray([107 /* 'k' */, 111 /* 'o' */, 110 /* 'n' */, 100 /* 'd' */, 111 /* 'o' */], 5);
export const s_1_231: Ptr = byteArray([103 /* 'g' */, 111 /* 'o' */], 2);
export const s_1_232: Ptr = byteArray([110 /* 'n' */, 103 /* 'g' */, 111 /* 'o' */], 3);
export const s_1_233: Ptr = byteArray([122 /* 'z' */, 105 /* 'i' */, 111 /* 'o' */], 3);
export const s_1_234: Ptr = byteArray([107 /* 'k' */, 111 /* 'o' */], 2);
export const s_1_235: Ptr = byteArray([116 /* 't' */, 114 /* 'r' */, 97 /* 'a' */, 107 /* 'k' */, 111 /* 'o' */], 5);
export const s_1_236: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 107 /* 'k' */, 111 /* 'o' */], 4);
export const s_1_237: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */, 97 /* 'a' */, 107 /* 'k' */, 111 /* 'o' */], 5);
export const s_1_238: Ptr = byteArray([101 /* 'e' */, 107 /* 'k' */, 111 /* 'o' */], 3);
export const s_1_239: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */, 107 /* 'k' */, 111 /* 'o' */], 6);
export const s_1_240: Ptr = byteArray([115 /* 's' */, 107 /* 'k' */, 111 /* 'o' */], 3);
export const s_1_241: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */, 107 /* 'k' */, 111 /* 'o' */], 4);
export const s_1_242: Ptr = byteArray([109 /* 'm' */, 105 /* 'i' */, 110 /* 'n' */, 117 /* 'u' */, 116 /* 't' */, 117 /* 'u' */, 107 /* 'k' */, 111 /* 'o' */], 8);
export const s_1_243: Ptr = byteArray([122 /* 'z' */, 107 /* 'k' */, 111 /* 'o' */], 3);
export const s_1_244: Ptr = byteArray([110 /* 'n' */, 111 /* 'o' */], 2);
export const s_1_245: Ptr = byteArray([122 /* 'z' */, 105 /* 'i' */, 110 /* 'n' */, 111 /* 'o' */], 4);
export const s_1_246: Ptr = byteArray([114 /* 'r' */, 111 /* 'o' */], 2);
export const s_1_247: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 111 /* 'o' */], 3);
export const s_1_248: Ptr = byteArray([105 /* 'i' */, 103 /* 'g' */, 97 /* 'a' */, 114 /* 'r' */, 111 /* 'o' */], 5);
export const s_1_249: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 114 /* 'r' */, 111 /* 'o' */], 4);
export const s_1_250: Ptr = byteArray([122 /* 'z' */, 97 /* 'a' */, 114 /* 'r' */, 111 /* 'o' */], 4);
export const s_1_251: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 111 /* 'o' */], 3);
export const s_1_252: Ptr = byteArray([103 /* 'g' */, 105 /* 'i' */, 114 /* 'r' */, 111 /* 'o' */], 4);
export const s_1_253: Ptr = byteArray([111 /* 'o' */, 114 /* 'r' */, 111 /* 'o' */], 3);
export const s_1_254: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */, 111 /* 'o' */], 3);
export const s_1_255: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */], 2);
export const s_1_256: Ptr = byteArray([116 /* 't' */, 116 /* 't' */, 111 /* 'o' */], 3);
export const s_1_257: Ptr = byteArray([122 /* 'z' */, 116 /* 't' */, 111 /* 'o' */], 3);
export const s_1_258: Ptr = byteArray([116 /* 't' */, 120 /* 'x' */, 111 /* 'o' */], 3);
export const s_1_259: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 111 /* 'o' */], 3);
export const s_1_260: Ptr = byteArray([103 /* 'g' */, 105 /* 'i' */, 110 /* 'n' */, 116 /* 't' */, 122 /* 'z' */, 111 /* 'o' */], 6);
export const s_1_261: Ptr = byteArray([0xc3, 0xb1, 111 /* 'o' */], 3);
export const s_1_262: Ptr = byteArray([122 /* 'z' */, 112 /* 'p' */], 2);
export const s_1_263: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */], 2);
export const s_1_264: Ptr = byteArray([100 /* 'd' */, 97 /* 'a' */, 114 /* 'r' */], 3);
export const s_1_265: Ptr = byteArray([98 /* 'b' */, 101 /* 'e' */, 104 /* 'h' */, 97 /* 'a' */, 114 /* 'r' */], 5);
export const s_1_266: Ptr = byteArray([122 /* 'z' */, 101 /* 'e' */, 104 /* 'h' */, 97 /* 'a' */, 114 /* 'r' */], 5);
export const s_1_267: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */, 97 /* 'a' */, 114 /* 'r' */], 4);
export const s_1_268: Ptr = byteArray([116 /* 't' */, 105 /* 'i' */, 97 /* 'a' */, 114 /* 'r' */], 4);
export const s_1_269: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 114 /* 'r' */], 3);
export const s_1_270: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 97 /* 'a' */, 114 /* 'r' */], 4);
export const s_1_271: Ptr = byteArray([111 /* 'o' */, 114 /* 'r' */], 2);
export const s_1_272: Ptr = byteArray([107 /* 'k' */, 111 /* 'o' */, 114 /* 'r' */], 3);
export const s_1_273: Ptr = byteArray([111 /* 'o' */, 115 /* 's' */], 2);
export const s_1_274: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 116 /* 't' */], 3);
export const s_1_275: Ptr = byteArray([100 /* 'd' */, 117 /* 'u' */], 2);
export const s_1_276: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 117 /* 'u' */], 5);
export const s_1_277: Ptr = byteArray([111 /* 'o' */, 114 /* 'r' */, 100 /* 'd' */, 117 /* 'u' */], 4);
export const s_1_278: Ptr = byteArray([108 /* 'l' */, 101 /* 'e' */, 107 /* 'k' */, 117 /* 'u' */], 4);
export const s_1_279: Ptr = byteArray([98 /* 'b' */, 117 /* 'u' */, 114 /* 'r' */, 117 /* 'u' */], 4);
export const s_1_280: Ptr = byteArray([100 /* 'd' */, 117 /* 'u' */, 114 /* 'r' */, 117 /* 'u' */], 4);
export const s_1_281: Ptr = byteArray([116 /* 't' */, 115 /* 's' */, 117 /* 'u' */], 3);
export const s_1_282: Ptr = byteArray([116 /* 't' */, 117 /* 'u' */], 2);
export const s_1_283: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 116 /* 't' */, 117 /* 'u' */], 4);
export const s_1_284: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 117 /* 'u' */], 5);
export const s_1_285: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 116 /* 't' */, 117 /* 'u' */], 4);
export const s_1_286: Ptr = byteArray([116 /* 't' */, 120 /* 'x' */, 117 /* 'u' */], 3);
export const s_1_287: Ptr = byteArray([122 /* 'z' */, 117 /* 'u' */], 2);
export const s_1_288: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */, 117 /* 'u' */], 3);
export const s_1_289: Ptr = byteArray([103 /* 'g' */, 105 /* 'i' */, 110 /* 'n' */, 116 /* 't' */, 122 /* 'z' */, 117 /* 'u' */], 6);
export const s_1_290: Ptr = byteArray([122 /* 'z' */], 1);
export const s_1_291: Ptr = byteArray([101 /* 'e' */, 122 /* 'z' */], 2);
export const s_1_292: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 111 /* 'o' */, 122 /* 'z' */], 4);
export const s_1_293: Ptr = byteArray([116 /* 't' */, 122 /* 'z' */], 2);
export const s_1_294: Ptr = byteArray([107 /* 'k' */, 111 /* 'o' */, 105 /* 'i' */, 116 /* 't' */, 122 /* 'z' */], 5);
export const a_1: among[] = structArray(among, 295, [{ s_size: 3, s: s_1_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_1, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_2, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_3, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_4, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_5, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_6, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_7, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_1_8, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_1_9, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_10, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_11, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_12, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_13, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_14, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_15, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_16, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_1_17, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_1_18, substring_i: -3, result: 1, function: 0 }, { s_size: 5, s: s_1_19, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_20, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_21, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_22, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_23, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_24, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_1_25, substring_i: -3, result: 1, function: 0 }, { s_size: 5, s: s_1_26, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_27, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_28, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_29, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_30, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_31, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_1_32, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_33, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_34, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_35, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_36, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_37, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_1_38, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_39, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_40, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_41, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_42, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_43, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_44, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_45, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_46, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_1_47, substring_i: -3, result: 1, function: 0 }, { s_size: 4, s: s_1_48, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_49, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_50, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_1_51, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_1_52, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_53, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_54, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_55, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_56, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_57, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_58, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_59, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_60, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_61, substring_i: -1, result: 3, function: 0 }, { s_size: 5, s: s_1_62, substring_i: -2, result: -1, function: 0 }, { s_size: 3, s: s_1_63, substring_i: -3, result: 1, function: 0 }, { s_size: 3, s: s_1_64, substring_i: -4, result: 1, function: 0 }, { s_size: 3, s: s_1_65, substring_i: -5, result: 1, function: 0 }, { s_size: 6, s: s_1_66, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_67, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_68, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_69, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_70, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_71, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_72, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_73, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_74, substring_i: -2, result: 1, function: 0 }, { s_size: 7, s: s_1_75, substring_i: -1, result: 1, function: 0 }, { s_size: 7, s: s_1_76, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_1_77, substring_i: -3, result: 1, function: 0 }, { s_size: 5, s: s_1_78, substring_i: -6, result: 1, function: 0 }, { s_size: 6, s: s_1_79, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_80, substring_i: -8, result: 1, function: 0 }, { s_size: 4, s: s_1_81, substring_i: -9, result: 1, function: 0 }, { s_size: 5, s: s_1_82, substring_i: -10, result: 1, function: 0 }, { s_size: 3, s: s_1_83, substring_i: -11, result: 1, function: 0 }, { s_size: 4, s: s_1_84, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_85, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_1_86, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_87, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_88, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_89, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_90, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_91, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_92, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_93, substring_i: -2, result: 1, function: 0 }, { s_size: 3, s: s_1_94, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_95, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_96, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_97, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_98, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_1_99, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_100, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_101, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_102, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_103, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_104, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_1_105, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_106, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_107, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_108, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_109, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_110, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_111, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_1_112, substring_i: -3, result: 1, function: 0 }, { s_size: 4, s: s_1_113, substring_i: -4, result: 1, function: 0 }, { s_size: 5, s: s_1_114, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_115, substring_i: -6, result: 1, function: 0 }, { s_size: 4, s: s_1_116, substring_i: -8, result: 1, function: 0 }, { s_size: 4, s: s_1_117, substring_i: -9, result: 1, function: 0 }, { s_size: 4, s: s_1_118, substring_i: -10, result: 1, function: 0 }, { s_size: 3, s: s_1_119, substring_i: -11, result: 2, function: 0 }, { s_size: 6, s: s_1_120, substring_i: -12, result: 1, function: 0 }, { s_size: 5, s: s_1_121, substring_i: -13, result: 1, function: 0 }, { s_size: 3, s: s_1_122, substring_i: -14, result: 1, function: 0 }, { s_size: 2, s: s_1_123, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_124, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_1_125, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_126, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_127, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_128, substring_i: -3, result: 1, function: 0 }, { s_size: 3, s: s_1_129, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_130, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_131, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_1_132, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_133, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_134, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_135, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_136, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_137, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_138, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_1_139, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_140, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_141, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_1_142, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_143, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_144, substring_i: -2, result: 1, function: 0 }, { s_size: 3, s: s_1_145, substring_i: -3, result: 2, function: 0 }, { s_size: 6, s: s_1_146, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_147, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_1_148, substring_i: -3, result: 1, function: 0 }, { s_size: 6, s: s_1_149, substring_i: -4, result: 1, function: 0 }, { s_size: 6, s: s_1_150, substring_i: -5, result: 1, function: 0 }, { s_size: 4, s: s_1_151, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_152, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_153, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_154, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_155, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_156, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_1_157, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_158, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_159, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_160, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_161, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_162, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_163, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_164, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_165, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_166, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_1_167, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_1_168, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_169, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_170, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_171, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_172, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_1_173, substring_i: -3, result: 1, function: 0 }, { s_size: 4, s: s_1_174, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_175, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_176, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_177, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_178, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_179, substring_i: -3, result: -1, function: 0 }, { s_size: 5, s: s_1_180, substring_i: -4, result: 1, function: 0 }, { s_size: 5, s: s_1_181, substring_i: -5, result: 1, function: 0 }, { s_size: 3, s: s_1_182, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_183, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_184, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_185, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_1_186, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_187, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_188, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_189, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_1_190, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_191, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_192, substring_i: -2, result: 1, function: 0 }, { s_size: 3, s: s_1_193, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_194, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_195, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_1_196, substring_i: -3, result: 1, function: 0 }, { s_size: 5, s: s_1_197, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_1_198, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_199, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_200, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_201, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_202, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_203, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_204, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_205, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_206, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_207, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_208, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_209, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_210, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_211, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_212, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_213, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_1_214, substring_i: 0, result: 4, function: 0 }, { s_size: 3, s: s_1_215, substring_i: -1, result: 2, function: 0 }, { s_size: 6, s: s_1_216, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_1_217, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_1_218, substring_i: -3, result: 1, function: 0 }, { s_size: 3, s: s_1_219, substring_i: -5, result: 4, function: 0 }, { s_size: 4, s: s_1_220, substring_i: -6, result: 4, function: 0 }, { s_size: 4, s: s_1_221, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_222, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_223, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_224, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_225, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_226, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_227, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_228, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_229, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_230, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_1_231, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_232, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_233, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_234, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_235, substring_i: -1, result: 5, function: 0 }, { s_size: 4, s: s_1_236, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_1_237, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_238, substring_i: -4, result: 1, function: 0 }, { s_size: 6, s: s_1_239, substring_i: -5, result: 1, function: 0 }, { s_size: 3, s: s_1_240, substring_i: -6, result: 1, function: 0 }, { s_size: 4, s: s_1_241, substring_i: -7, result: 1, function: 0 }, { s_size: 8, s: s_1_242, substring_i: -1, result: 6, function: 0 }, { s_size: 3, s: s_1_243, substring_i: -9, result: 1, function: 0 }, { s_size: 2, s: s_1_244, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_245, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_1_246, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_247, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_248, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_1_249, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_1_250, substring_i: -3, result: 1, function: 0 }, { s_size: 3, s: s_1_251, substring_i: -5, result: 1, function: 0 }, { s_size: 4, s: s_1_252, substring_i: -6, result: 1, function: 0 }, { s_size: 3, s: s_1_253, substring_i: -7, result: 1, function: 0 }, { s_size: 3, s: s_1_254, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_255, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_256, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_257, substring_i: -2, result: 1, function: 0 }, { s_size: 3, s: s_1_258, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_259, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_260, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_261, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_262, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_263, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_264, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_265, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_1_266, substring_i: -3, result: -1, function: 0 }, { s_size: 4, s: s_1_267, substring_i: -4, result: 1, function: 0 }, { s_size: 4, s: s_1_268, substring_i: -5, result: 1, function: 0 }, { s_size: 3, s: s_1_269, substring_i: -6, result: 1, function: 0 }, { s_size: 4, s: s_1_270, substring_i: -7, result: 1, function: 0 }, { s_size: 2, s: s_1_271, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_1_272, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_1_273, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_274, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_275, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_276, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_277, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_1_278, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_279, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_1_280, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_281, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_282, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_283, substring_i: -1, result: 4, function: 0 }, { s_size: 5, s: s_1_284, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_1_285, substring_i: -3, result: 1, function: 0 }, { s_size: 3, s: s_1_286, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_287, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_288, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_1_289, substring_i: -1, result: 1, function: 0 }, { s_size: 1, s: s_1_290, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_291, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_292, substring_i: -2, result: 1, function: 0 }, { s_size: 2, s: s_1_293, substring_i: -3, result: 1, function: 0 }, { s_size: 5, s: s_1_294, substring_i: -1, result: 1, function: 0 }]);
export const s_2_0: Ptr = byteArray([122 /* 'z' */, 108 /* 'l' */, 101 /* 'e' */, 97 /* 'a' */], 4);
export const s_2_1: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 114 /* 'r' */, 105 /* 'i' */, 97 /* 'a' */], 5);
export const s_2_2: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */], 2);
export const s_2_3: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 97 /* 'a' */], 3);
export const s_2_4: Ptr = byteArray([100 /* 'd' */, 97 /* 'a' */, 100 /* 'd' */, 101 /* 'e' */], 4);
export const s_2_5: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 100 /* 'd' */, 101 /* 'e' */], 4);
export const s_2_6: Ptr = byteArray([100 /* 'd' */, 97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_2_7: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_2_8: Ptr = byteArray([103 /* 'g' */, 105 /* 'i' */], 2);
export const s_2_9: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */], 2);
export const s_2_10: Ptr = byteArray([105 /* 'i' */, 107 /* 'k' */], 2);
export const s_2_11: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 110 /* 'n' */, 105 /* 'i' */, 107 /* 'k' */], 5);
export const s_2_12: Ptr = byteArray([114 /* 'r' */, 105 /* 'i' */, 107 /* 'k' */], 3);
export const s_2_13: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */, 107 /* 'k' */], 5);
export const s_2_14: Ptr = byteArray([122 /* 'z' */, 116 /* 't' */, 105 /* 'i' */, 107 /* 'k' */], 4);
export const s_2_15: Ptr = byteArray([103 /* 'g' */, 111 /* 'o' */], 2);
export const s_2_16: Ptr = byteArray([114 /* 'r' */, 111 /* 'o' */], 2);
export const s_2_17: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 111 /* 'o' */], 3);
export const s_2_18: Ptr = byteArray([116 /* 't' */, 111 /* 'o' */], 2);
export const a_2: among[] = structArray(among, 19, [{ s_size: 4, s: s_2_0, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_2_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_2, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_3, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_4, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_5, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_6, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_2_7, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_8, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_9, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_10, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_11, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_2_12, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_2_13, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_2_14, substring_i: -4, result: 1, function: 0 }, { s_size: 2, s: s_2_15, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_16, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_17, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_2_18, substring_i: 0, result: 1, function: 0 }]);
export const g_v: Ptr = byteArray([17, 65, 16], 3);

export function r_mark_regions(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  (z as any as SN_local).i_pV = z.l;
  (z as any as SN_local).i_p1 = z.l;
  (z as any as SN_local).i_p2 = z.l;
  {
    lab0: {
      v_1 = z.c;
      do {
        lab1: {
          v_2 = z.c;
          if (in_grouping_U(z, g_v, 97, 117, 0)) {
            break lab1;
          }
          do {
            lab2: {
              v_3 = z.c;
              if (out_grouping_U(z, g_v, 97, 117, 0)) {
                break lab2;
              }
              {
                const ret: number = out_grouping_U(z, g_v, 97, 117, 1);
                if (ret < 0) {
                  break lab2;
                }
                z.c += ret;
              }
              break;
            }
            z.c = v_3;
            if (in_grouping_U(z, g_v, 97, 117, 0)) {
              break lab1;
            }
            {
              const ret: number = in_grouping_U(z, g_v, 97, 117, 1);
              if (ret < 0) {
                break lab1;
              }
              z.c += ret;
            }
          } while (false);
          break;
        }
        z.c = v_2;
        if (out_grouping_U(z, g_v, 97, 117, 0)) {
          break lab0;
        }
        do {
          lab3: {
            v_4 = z.c;
            if (out_grouping_U(z, g_v, 97, 117, 0)) {
              break lab3;
            }
            {
              const ret: number = out_grouping_U(z, g_v, 97, 117, 1);
              if (ret < 0) {
                break lab3;
              }
              z.c += ret;
            }
            break;
          }
          z.c = v_4;
          if (in_grouping_U(z, g_v, 97, 117, 0)) {
            break lab0;
          }
          {
            const ret: number = skip_utf8(z.p, z.c, z.l, 1);
            if (ret < 0) {
              break lab0;
            }
            z.c = ret;
          }
        } while (false);
      } while (false);
      (z as any as SN_local).i_pV = z.c;
    }
    z.c = v_1;
  }
  {
    lab4: {
      v_5 = z.c;
      {
        const ret: number = out_grouping_U(z, g_v, 97, 117, 1);
        if (ret < 0) {
          break lab4;
        }
        z.c += ret;
      }
      {
        const ret: number = in_grouping_U(z, g_v, 97, 117, 1);
        if (ret < 0) {
          break lab4;
        }
        z.c += ret;
      }
      (z as any as SN_local).i_p1 = z.c;
      {
        const ret: number = out_grouping_U(z, g_v, 97, 117, 1);
        if (ret < 0) {
          break lab4;
        }
        z.c += ret;
      }
      {
        const ret: number = in_grouping_U(z, g_v, 97, 117, 1);
        if (ret < 0) {
          break lab4;
        }
        z.c += ret;
      }
      (z as any as SN_local).i_p2 = z.c;
    }
    z.c = v_5;
  }
  return 1;
}

export function r_RV(z: SN_env): number {
  return +((z as any as SN_local).i_pV <= z.c);
}

export function r_R2(z: SN_env): number {
  return +((z as any as SN_local).i_p2 <= z.c);
}

export function r_R1(z: SN_env): number {
  return +((z as any as SN_local).i_p1 <= z.c);
}

export function r_aditzak(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (70566434 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_0), 109, null);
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

export function r_izenak(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (71162402 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_1), 295, null);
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
    case 3:
      {
        const ret: number = slice_from_s(z, 3, s_0);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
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
    case 5:
      {
        const ret: number = slice_from_s(z, 3, s_1);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 6:
      {
        const ret: number = slice_from_s(z, 6, s_2);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_adjetiboak(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (35362 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_2), 19, null);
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
        const ret: number = slice_from_s(z, 1, s_3);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function basque_UTF_8_stem(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  {
    const ret: number = r_mark_regions(z);
    if (ret < 0) {
      return ret;
    }
  }
  z.lb = z.c;
  z.c = z.l;
  while (true) {
    lab0: {
      v_1 = z.l - z.c;
      {
        const ret: number = r_aditzak(z);
        if (ret === 0) {
          break lab0;
        }
        if (ret < 0) {
          return ret;
        }
      }
      continue;
    }
    z.c = z.l - v_1;
    break;
  }
  while (true) {
    lab1: {
      v_2 = z.l - z.c;
      {
        const ret: number = r_izenak(z);
        if (ret === 0) {
          break lab1;
        }
        if (ret < 0) {
          return ret;
        }
      }
      continue;
    }
    z.c = z.l - v_2;
    break;
  }
  {
    const v_3: number = z.l - z.c;
    {
      const ret: number = r_adjetiboak(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_3;
  }
  z.c = z.lb;
  return 1;
}

export function basque_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).i_p2 = 0;
    (z as any as SN_local).i_p1 = 0;
    (z as any as SN_local).i_pV = 0;
  }
  return z;
}

export function basque_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
