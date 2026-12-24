// Generated from dutch.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { create_s, eq_s, eq_s_b, find_among, find_among_b, in_grouping_U, in_grouping_b_U, insert_s, insert_v, lose_s, out_grouping_U, out_grouping_b_U, skip_b_utf8, skip_utf8, slice_del, slice_from_s, slice_to } from './utilities.ts';
import { SN_env } from '../../../include/snowball/libstemmer/api.ts';
import { among } from '../../../include/snowball/libstemmer/snowball_runtime.ts';
import { Layout, Ptr, bare, byteArray, elemAt, fieldBox, firstOf, sizeof, structArray } from '../../../runtime/c.ts';
import type { Arr } from '../../../runtime/c.ts';

export class SN_local extends bare(SN_env) {
  i_p2: number = 0;
  i_p1: number = 0;
  b_GE_removed: number = 0;
  s_ch$v: Ptr = null;
  s_ch$p: Arr<Ptr> = null;
  get s_ch(): Ptr { const p = this.s_ch$p; return p === null ? this.s_ch$v : p[0]; }
  set s_ch(v: Ptr) { const p = this.s_ch$p; if (p === null) this.s_ch$v = v; else p[0] = v; }
  get s_ch$(): Arr<Ptr> { return (this.s_ch$p ??= fieldBox(this.s_ch$v, "ptr")); }
  constructor() { super(); this.p$v = null; this.p$p = null; this.c = 0; this.l = 0; this.lb = 0; this.bra = 0; this.ket = 0; this.af = 0; }
  $copy(s: any): void { super.$copy(s); this.i_p2 = s.i_p2; this.i_p1 = s.i_p1; this.b_GE_removed = s.b_GE_removed; this.s_ch = s.s_ch; }
  $clear(): void { super.$clear(); this.i_p2 = 0; this.i_p1 = 0; this.b_GE_removed = 0; this.s_ch = null; }
  static at(p: SN_local, i: number): SN_local { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["i_p2", 32, "i32", 0], ["i_p1", 36, "i32", 0], ["b_GE_removed", 40, "u8", 0], ["s_ch", 48, "ptr", 0]];
}

export const s_0: Ptr = byteArray([105 /* 'i' */, 106 /* 'j' */], 2);
export const s_1: Ptr = byteArray([105 /* 'i' */, 106 /* 'j' */], 2);
export const s_2: Ptr = byteArray([105 /* 'i' */, 106 /* 'j' */], 2);
export const s_3: Ptr = byteArray([101 /* 'e' */, 0xc3, 0xab, 101 /* 'e' */], 4);
export const s_4: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 101 /* 'e' */], 3);
export const s_5: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */], 2);
export const s_6: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */], 2);
export const s_7: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */], 2);
export const s_8: Ptr = byteArray([101 /* 'e' */], 1);
export const s_9: Ptr = byteArray([0xc3, 0xa9], 2);
export const s_10: Ptr = byteArray([97 /* 'a' */, 117 /* 'u' */], 2);
export const s_11: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 100 /* 'd' */], 3);
export const s_12: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 105 /* 'i' */, 100 /* 'd' */], 4);
export const s_13: Ptr = byteArray([110 /* 'n' */, 100 /* 'd' */], 2);
export const s_14: Ptr = byteArray([110 /* 'n' */, 100 /* 'd' */], 2);
export const s_15: Ptr = byteArray([39 /* ''' */, 116 /* 't' */], 2);
export const s_16: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */], 2);
export const s_17: Ptr = byteArray([114 /* 'r' */, 110 /* 'n' */, 116 /* 't' */], 3);
export const s_18: Ptr = byteArray([114 /* 'r' */, 110 /* 'n' */], 2);
export const s_19: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 107 /* 'k' */], 3);
export const s_20: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 103 /* 'g' */], 3);
export const s_21: Ptr = byteArray([109 /* 'm' */, 112 /* 'p' */], 2);
export const s_22: Ptr = byteArray([109 /* 'm' */], 1);
export const s_23: Ptr = byteArray([103 /* 'g' */], 1);
export const s_24: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */, 106 /* 'j' */, 107 /* 'k' */], 4);
export const s_25: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 99 /* 'c' */, 104 /* 'h' */], 4);
export const s_26: Ptr = byteArray([116 /* 't' */], 1);
export const s_27: Ptr = byteArray([115 /* 's' */], 1);
export const s_28: Ptr = byteArray([114 /* 'r' */], 1);
export const s_29: Ptr = byteArray([108 /* 'l' */], 1);
export const s_30: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */], 2);
export const s_31: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 102 /* 'f' */], 3);
export const s_32: Ptr = byteArray([101 /* 'e' */, 101 /* 'e' */, 114 /* 'r' */], 3);
export const s_33: Ptr = byteArray([114 /* 'r' */], 1);
export const s_34: Ptr = byteArray([105 /* 'i' */, 108 /* 'l' */, 100 /* 'd' */], 3);
export const s_35: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */], 2);
export const s_36: Ptr = byteArray([97 /* 'a' */, 97 /* 'a' */, 114 /* 'r' */], 3);
export const s_37: Ptr = byteArray([102 /* 'f' */], 1);
export const s_38: Ptr = byteArray([103 /* 'g' */], 1);
export const s_39: Ptr = byteArray([116 /* 't' */], 1);
export const s_40: Ptr = byteArray([100 /* 'd' */], 1);
export const s_41: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */], 2);
export const s_42: Ptr = byteArray([101 /* 'e' */, 101 /* 'e' */, 114 /* 'r' */], 3);
export const s_43: Ptr = byteArray([110 /* 'n' */], 1);
export const s_44: Ptr = byteArray([108 /* 'l' */], 1);
export const s_45: Ptr = byteArray([114 /* 'r' */], 1);
export const s_46: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 101 /* 'e' */, 114 /* 'r' */], 4);
export const s_47: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */, 106 /* 'j' */, 107 /* 'k' */], 4);
export const s_48: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 110 /* 'n' */], 3);
export const s_49: Ptr = byteArray([107 /* 'k' */], 1);
export const s_50: Ptr = byteArray([102 /* 'f' */], 1);
export const s_51: Ptr = byteArray([112 /* 'p' */], 1);
export const s_52: Ptr = byteArray([98 /* 'b' */], 1);
export const s_53: Ptr = byteArray([99 /* 'c' */], 1);
export const s_54: Ptr = byteArray([100 /* 'd' */], 1);
export const s_55: Ptr = byteArray([102 /* 'f' */], 1);
export const s_56: Ptr = byteArray([103 /* 'g' */], 1);
export const s_57: Ptr = byteArray([104 /* 'h' */], 1);
export const s_58: Ptr = byteArray([106 /* 'j' */], 1);
export const s_59: Ptr = byteArray([107 /* 'k' */], 1);
export const s_60: Ptr = byteArray([108 /* 'l' */], 1);
export const s_61: Ptr = byteArray([109 /* 'm' */], 1);
export const s_62: Ptr = byteArray([110 /* 'n' */], 1);
export const s_63: Ptr = byteArray([112 /* 'p' */], 1);
export const s_64: Ptr = byteArray([113 /* 'q' */], 1);
export const s_65: Ptr = byteArray([114 /* 'r' */], 1);
export const s_66: Ptr = byteArray([115 /* 's' */], 1);
export const s_67: Ptr = byteArray([116 /* 't' */], 1);
export const s_68: Ptr = byteArray([118 /* 'v' */], 1);
export const s_69: Ptr = byteArray([119 /* 'w' */], 1);
export const s_70: Ptr = byteArray([120 /* 'x' */], 1);
export const s_71: Ptr = byteArray([122 /* 'z' */], 1);
export const s_72: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */], 2);
export const s_73: Ptr = byteArray([110 /* 'n' */], 1);
export const s_74: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */], 2);
export const s_75: Ptr = byteArray([103 /* 'g' */, 101 /* 'e' */], 2);
export const s_76: Ptr = byteArray([105 /* 'i' */, 106 /* 'j' */], 2);
export const s_77: Ptr = byteArray([105 /* 'i' */, 106 /* 'j' */], 2);
export const s_78: Ptr = byteArray([101 /* 'e' */], 1);
export const s_79: Ptr = byteArray([105 /* 'i' */], 1);
export const s_80: Ptr = byteArray([103 /* 'g' */, 101 /* 'e' */], 2);
export const s_81: Ptr = byteArray([105 /* 'i' */, 106 /* 'j' */], 2);
export const s_82: Ptr = byteArray([105 /* 'i' */, 106 /* 'j' */], 2);
export const s_83: Ptr = byteArray([101 /* 'e' */], 1);
export const s_84: Ptr = byteArray([105 /* 'i' */], 1);
export const s_85: Ptr = byteArray([105 /* 'i' */, 106 /* 'j' */], 2);
export const s_86: Ptr = byteArray([105 /* 'i' */, 106 /* 'j' */], 2);
export const s_0_0: Ptr = byteArray([97 /* 'a' */], 1);
export const s_0_1: Ptr = byteArray([101 /* 'e' */], 1);
export const s_0_2: Ptr = byteArray([111 /* 'o' */], 1);
export const s_0_3: Ptr = byteArray([117 /* 'u' */], 1);
export const s_0_4: Ptr = byteArray([0xc3, 0xa0], 2);
export const s_0_5: Ptr = byteArray([0xc3, 0xa1], 2);
export const s_0_6: Ptr = byteArray([0xc3, 0xa2], 2);
export const s_0_7: Ptr = byteArray([0xc3, 0xa4], 2);
export const s_0_8: Ptr = byteArray([0xc3, 0xa8], 2);
export const s_0_9: Ptr = byteArray([0xc3, 0xa9], 2);
export const s_0_10: Ptr = byteArray([0xc3, 0xaa], 2);
export const s_0_11: Ptr = byteArray([101 /* 'e' */, 0xc3, 0xab], 3);
export const s_0_12: Ptr = byteArray([105 /* 'i' */, 0xc3, 0xab], 3);
export const s_0_13: Ptr = byteArray([0xc3, 0xb2], 2);
export const s_0_14: Ptr = byteArray([0xc3, 0xb3], 2);
export const s_0_15: Ptr = byteArray([0xc3, 0xb4], 2);
export const s_0_16: Ptr = byteArray([0xc3, 0xb6], 2);
export const s_0_17: Ptr = byteArray([0xc3, 0xb9], 2);
export const s_0_18: Ptr = byteArray([0xc3, 0xba], 2);
export const s_0_19: Ptr = byteArray([0xc3, 0xbb], 2);
export const s_0_20: Ptr = byteArray([0xc3, 0xbc], 2);
export const a_0: among[] = structArray(among, 21, [{ s_size: 1, s: s_0_0, substring_i: 0, result: 1, function: 0 }, { s_size: 1, s: s_0_1, substring_i: 0, result: 2, function: 0 }, { s_size: 1, s: s_0_2, substring_i: 0, result: 1, function: 0 }, { s_size: 1, s: s_0_3, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_4, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_5, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_6, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_7, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_8, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_0_9, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_0_10, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_0_11, substring_i: 0, result: 3, function: 0 }, { s_size: 3, s: s_0_12, substring_i: 0, result: 4, function: 0 }, { s_size: 2, s: s_0_13, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_14, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_15, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_16, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_17, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_18, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_19, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_20, substring_i: 0, result: 1, function: 0 }]);
export const s_1_0: Ptr = byteArray([110 /* 'n' */, 100 /* 'd' */, 101 /* 'e' */], 3);
export const s_1_1: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */], 2);
export const s_1_2: Ptr = byteArray([115 /* 's' */], 1);
export const s_1_3: Ptr = byteArray([39 /* ''' */, 115 /* 's' */], 2);
export const s_1_4: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */], 2);
export const s_1_5: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */], 3);
export const s_1_6: Ptr = byteArray([97 /* 'a' */, 117 /* 'u' */, 115 /* 's' */], 3);
export const s_1_7: Ptr = byteArray([0xc3, 0xa9, 115 /* 's' */], 3);
export const a_1: among[] = structArray(among, 8, [{ s_size: 3, s: s_1_0, substring_i: 0, result: 8, function: 0 }, { s_size: 2, s: s_1_1, substring_i: 0, result: 7, function: 0 }, { s_size: 1, s: s_1_2, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_1_3, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_1_4, substring_i: -2, result: 4, function: 0 }, { s_size: 3, s: s_1_5, substring_i: -1, result: 3, function: 0 }, { s_size: 3, s: s_1_6, substring_i: -4, result: 6, function: 0 }, { s_size: 3, s: s_1_7, substring_i: -5, result: 5, function: 0 }]);
export const s_2_0: Ptr = byteArray([100 /* 'd' */, 101 /* 'e' */], 2);
export const s_2_1: Ptr = byteArray([103 /* 'g' */, 101 /* 'e' */], 2);
export const s_2_2: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 99 /* 'c' */, 104 /* 'h' */, 101 /* 'e' */], 5);
export const s_2_3: Ptr = byteArray([106 /* 'j' */, 101 /* 'e' */], 2);
export const s_2_4: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */, 106 /* 'j' */, 107 /* 'k' */, 101 /* 'e' */], 5);
export const s_2_5: Ptr = byteArray([108 /* 'l' */, 101 /* 'e' */], 2);
export const s_2_6: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 101 /* 'e' */], 3);
export const s_2_7: Ptr = byteArray([114 /* 'r' */, 101 /* 'e' */], 2);
export const s_2_8: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */], 2);
export const s_2_9: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */], 2);
export const s_2_10: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 118 /* 'v' */, 101 /* 'e' */], 4);
export const a_2: among[] = structArray(among, 11, [{ s_size: 2, s: s_2_0, substring_i: 0, result: 5, function: 0 }, { s_size: 2, s: s_2_1, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_2_2, substring_i: 0, result: 4, function: 0 }, { s_size: 2, s: s_2_3, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_4, substring_i: 0, result: 3, function: 0 }, { s_size: 2, s: s_2_5, substring_i: 0, result: 9, function: 0 }, { s_size: 3, s: s_2_6, substring_i: 0, result: 10, function: 0 }, { s_size: 2, s: s_2_7, substring_i: 0, result: 8, function: 0 }, { s_size: 2, s: s_2_8, substring_i: 0, result: 7, function: 0 }, { s_size: 2, s: s_2_9, substring_i: 0, result: 6, function: 0 }, { s_size: 4, s: s_2_10, substring_i: 0, result: 11, function: 0 }]);
export const s_3_0: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 105 /* 'i' */, 100 /* 'd' */], 4);
export const s_3_1: Ptr = byteArray([102 /* 'f' */, 105 /* 'i' */, 101 /* 'e' */], 3);
export const s_3_2: Ptr = byteArray([103 /* 'g' */, 105 /* 'i' */, 101 /* 'e' */], 3);
export const s_3_3: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 101 /* 'e' */], 4);
export const s_3_4: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 109 /* 'm' */, 101 /* 'e' */], 4);
export const s_3_5: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 103 /* 'g' */], 3);
export const s_3_6: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 105 /* 'i' */, 106 /* 'j' */], 4);
export const s_3_7: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 105 /* 'i' */, 106 /* 'j' */], 4);
export const s_3_8: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 108 /* 'l' */], 3);
export const s_3_9: Ptr = byteArray([114 /* 'r' */, 100 /* 'd' */, 101 /* 'e' */, 114 /* 'r' */], 4);
export const s_3_10: Ptr = byteArray([115 /* 's' */, 116 /* 't' */, 101 /* 'e' */, 114 /* 'r' */], 4);
export const s_3_11: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 101 /* 'e' */, 105 /* 'i' */, 116 /* 't' */], 5);
export const s_3_12: Ptr = byteArray([100 /* 'd' */, 115 /* 's' */, 116 /* 't' */], 3);
export const s_3_13: Ptr = byteArray([116 /* 't' */, 115 /* 's' */, 116 /* 't' */], 3);
export const a_3: among[] = structArray(among, 14, [{ s_size: 4, s: s_3_0, substring_i: 0, result: 3, function: 0 }, { s_size: 3, s: s_3_1, substring_i: 0, result: 7, function: 0 }, { s_size: 3, s: s_3_2, substring_i: 0, result: 8, function: 0 }, { s_size: 4, s: s_3_3, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_4, substring_i: 0, result: 5, function: 0 }, { s_size: 3, s: s_3_5, substring_i: 0, result: 5, function: 0 }, { s_size: 4, s: s_3_6, substring_i: 0, result: 6, function: 0 }, { s_size: 4, s: s_3_7, substring_i: 0, result: 5, function: 0 }, { s_size: 3, s: s_3_8, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_3_9, substring_i: 0, result: 4, function: 0 }, { s_size: 4, s: s_3_10, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_3_11, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_3_12, substring_i: 0, result: 10, function: 0 }, { s_size: 3, s: s_3_13, substring_i: 0, result: 9, function: 0 }]);
export const s_4_0: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */], 3);
export const s_4_1: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 101 /* 'e' */, 102 /* 'f' */], 5);
export const s_4_2: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 105 /* 'i' */, 103 /* 'g' */], 4);
export const s_4_3: Ptr = byteArray([97 /* 'a' */, 99 /* 'c' */, 104 /* 'h' */, 116 /* 't' */, 105 /* 'i' */, 103 /* 'g' */], 6);
export const s_4_4: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 101 /* 'e' */, 101 /* 'e' */, 108 /* 'l' */], 6);
export const s_4_5: Ptr = byteArray([98 /* 'b' */, 97 /* 'a' */, 97 /* 'a' */, 114 /* 'r' */], 4);
export const s_4_6: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 97 /* 'a' */, 114 /* 'r' */], 4);
export const s_4_7: Ptr = byteArray([110 /* 'n' */, 97 /* 'a' */, 97 /* 'a' */, 114 /* 'r' */], 4);
export const s_4_8: Ptr = byteArray([114 /* 'r' */, 97 /* 'a' */, 97 /* 'a' */, 114 /* 'r' */], 4);
export const s_4_9: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 105 /* 'i' */, 103 /* 'g' */, 101 /* 'e' */, 114 /* 'r' */], 6);
export const s_4_10: Ptr = byteArray([97 /* 'a' */, 99 /* 'c' */, 104 /* 'h' */, 116 /* 't' */, 105 /* 'i' */, 103 /* 'g' */, 101 /* 'e' */, 114 /* 'r' */], 8);
export const s_4_11: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */, 106 /* 'j' */, 107 /* 'k' */, 101 /* 'e' */, 114 /* 'r' */], 6);
export const s_4_12: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */], 4);
export const s_4_13: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 105 /* 'i' */, 103 /* 'g' */, 115 /* 's' */, 116 /* 't' */], 6);
export const s_4_14: Ptr = byteArray([97 /* 'a' */, 99 /* 'c' */, 104 /* 'h' */, 116 /* 't' */, 105 /* 'i' */, 103 /* 'g' */, 115 /* 's' */, 116 /* 't' */], 8);
export const s_4_15: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */, 106 /* 'j' */, 107 /* 'k' */, 115 /* 's' */, 116 /* 't' */], 6);
export const a_4: among[] = structArray(among, 16, [{ s_size: 3, s: s_4_0, substring_i: 0, result: 9, function: 0 }, { s_size: 5, s: s_4_1, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_4_2, substring_i: 0, result: 9, function: 0 }, { s_size: 6, s: s_4_3, substring_i: 0, result: 3, function: 0 }, { s_size: 6, s: s_4_4, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_5, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_4_6, substring_i: 0, result: 5, function: 0 }, { s_size: 4, s: s_4_7, substring_i: 0, result: 4, function: 0 }, { s_size: 4, s: s_4_8, substring_i: 0, result: 6, function: 0 }, { s_size: 6, s: s_4_9, substring_i: 0, result: 9, function: 0 }, { s_size: 8, s: s_4_10, substring_i: 0, result: 3, function: 0 }, { s_size: 6, s: s_4_11, substring_i: 0, result: 8, function: 0 }, { s_size: 4, s: s_4_12, substring_i: 0, result: 7, function: 0 }, { s_size: 6, s: s_4_13, substring_i: 0, result: 9, function: 0 }, { s_size: 8, s: s_4_14, substring_i: 0, result: 3, function: 0 }, { s_size: 6, s: s_4_15, substring_i: 0, result: 8, function: 0 }]);
export const s_5_0: Ptr = byteArray([105 /* 'i' */, 103 /* 'g' */], 2);
export const s_5_1: Ptr = byteArray([105 /* 'i' */, 103 /* 'g' */, 101 /* 'e' */, 114 /* 'r' */], 4);
export const s_5_2: Ptr = byteArray([105 /* 'i' */, 103 /* 'g' */, 115 /* 's' */, 116 /* 't' */], 4);
export const a_5: among[] = structArray(among, 3, [{ s_size: 2, s: s_5_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_1, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_2, substring_i: 0, result: 1, function: 0 }]);
export const s_6_0: Ptr = byteArray([102 /* 'f' */, 116 /* 't' */], 2);
export const s_6_1: Ptr = byteArray([107 /* 'k' */, 116 /* 't' */], 2);
export const s_6_2: Ptr = byteArray([112 /* 'p' */, 116 /* 't' */], 2);
export const a_6: among[] = structArray(among, 3, [{ s_size: 2, s: s_6_0, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_6_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_6_2, substring_i: 0, result: 3, function: 0 }]);
export const s_7_0: Ptr = byteArray([98 /* 'b' */, 98 /* 'b' */], 2);
export const s_7_1: Ptr = byteArray([99 /* 'c' */, 99 /* 'c' */], 2);
export const s_7_2: Ptr = byteArray([100 /* 'd' */, 100 /* 'd' */], 2);
export const s_7_3: Ptr = byteArray([102 /* 'f' */, 102 /* 'f' */], 2);
export const s_7_4: Ptr = byteArray([103 /* 'g' */, 103 /* 'g' */], 2);
export const s_7_5: Ptr = byteArray([104 /* 'h' */, 104 /* 'h' */], 2);
export const s_7_6: Ptr = byteArray([106 /* 'j' */, 106 /* 'j' */], 2);
export const s_7_7: Ptr = byteArray([107 /* 'k' */, 107 /* 'k' */], 2);
export const s_7_8: Ptr = byteArray([108 /* 'l' */, 108 /* 'l' */], 2);
export const s_7_9: Ptr = byteArray([109 /* 'm' */, 109 /* 'm' */], 2);
export const s_7_10: Ptr = byteArray([110 /* 'n' */, 110 /* 'n' */], 2);
export const s_7_11: Ptr = byteArray([112 /* 'p' */, 112 /* 'p' */], 2);
export const s_7_12: Ptr = byteArray([113 /* 'q' */, 113 /* 'q' */], 2);
export const s_7_13: Ptr = byteArray([114 /* 'r' */, 114 /* 'r' */], 2);
export const s_7_14: Ptr = byteArray([115 /* 's' */, 115 /* 's' */], 2);
export const s_7_15: Ptr = byteArray([116 /* 't' */, 116 /* 't' */], 2);
export const s_7_16: Ptr = byteArray([118 /* 'v' */], 1);
export const s_7_17: Ptr = byteArray([118 /* 'v' */, 118 /* 'v' */], 2);
export const s_7_18: Ptr = byteArray([119 /* 'w' */, 119 /* 'w' */], 2);
export const s_7_19: Ptr = byteArray([120 /* 'x' */, 120 /* 'x' */], 2);
export const s_7_20: Ptr = byteArray([122 /* 'z' */], 1);
export const s_7_21: Ptr = byteArray([122 /* 'z' */, 122 /* 'z' */], 2);
export const a_7: among[] = structArray(among, 22, [{ s_size: 2, s: s_7_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_7_1, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_7_2, substring_i: 0, result: 3, function: 0 }, { s_size: 2, s: s_7_3, substring_i: 0, result: 4, function: 0 }, { s_size: 2, s: s_7_4, substring_i: 0, result: 5, function: 0 }, { s_size: 2, s: s_7_5, substring_i: 0, result: 6, function: 0 }, { s_size: 2, s: s_7_6, substring_i: 0, result: 7, function: 0 }, { s_size: 2, s: s_7_7, substring_i: 0, result: 8, function: 0 }, { s_size: 2, s: s_7_8, substring_i: 0, result: 9, function: 0 }, { s_size: 2, s: s_7_9, substring_i: 0, result: 10, function: 0 }, { s_size: 2, s: s_7_10, substring_i: 0, result: 11, function: 0 }, { s_size: 2, s: s_7_11, substring_i: 0, result: 12, function: 0 }, { s_size: 2, s: s_7_12, substring_i: 0, result: 13, function: 0 }, { s_size: 2, s: s_7_13, substring_i: 0, result: 14, function: 0 }, { s_size: 2, s: s_7_14, substring_i: 0, result: 15, function: 0 }, { s_size: 2, s: s_7_15, substring_i: 0, result: 16, function: 0 }, { s_size: 1, s: s_7_16, substring_i: 0, result: 4, function: 0 }, { s_size: 2, s: s_7_17, substring_i: -1, result: 17, function: 0 }, { s_size: 2, s: s_7_18, substring_i: 0, result: 18, function: 0 }, { s_size: 2, s: s_7_19, substring_i: 0, result: 19, function: 0 }, { s_size: 1, s: s_7_20, substring_i: 0, result: 15, function: 0 }, { s_size: 2, s: s_7_21, substring_i: -1, result: 20, function: 0 }]);
export const s_8_0: Ptr = byteArray([100 /* 'd' */], 1);
export const s_8_1: Ptr = byteArray([116 /* 't' */], 1);
export const a_8: among[] = structArray(among, 2, [{ s_size: 1, s: s_8_0, substring_i: 0, result: 1, function: 0 }, { s_size: 1, s: s_8_1, substring_i: 0, result: 2, function: 0 }]);
export const s_9_1: Ptr = byteArray([101 /* 'e' */, 102 /* 'f' */, 116 /* 't' */], 3);
export const s_9_2: Ptr = byteArray([118 /* 'v' */, 97 /* 'a' */, 97 /* 'a' */], 3);
export const s_9_3: Ptr = byteArray([118 /* 'v' */, 97 /* 'a' */, 108 /* 'l' */], 3);
export const s_9_4: Ptr = byteArray([118 /* 'v' */, 97 /* 'a' */, 108 /* 'l' */, 105 /* 'i' */], 4);
export const s_9_5: Ptr = byteArray([118 /* 'v' */, 97 /* 'a' */, 114 /* 'r' */, 101 /* 'e' */], 4);
export const a_9: among[] = structArray(among, 6, [{ s_size: 0, s: null, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_9_1, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_9_2, substring_i: -2, result: 1, function: 0 }, { s_size: 3, s: s_9_3, substring_i: -3, result: 1, function: 0 }, { s_size: 4, s: s_9_4, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_9_5, substring_i: -5, result: 1, function: 0 }]);
export const s_10_0: Ptr = byteArray([0xc3, 0xab], 2);
export const s_10_1: Ptr = byteArray([0xc3, 0xaf], 2);
export const a_10: among[] = structArray(among, 2, [{ s_size: 2, s: s_10_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_10_1, substring_i: 0, result: 2, function: 0 }]);
export const s_11_0: Ptr = byteArray([0xc3, 0xab], 2);
export const s_11_1: Ptr = byteArray([0xc3, 0xaf], 2);
export const a_11: among[] = structArray(among, 2, [{ s_size: 2, s: s_11_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_11_1, substring_i: 0, result: 2, function: 0 }]);
export const g_E: Ptr = byteArray([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 120], 17);
export const g_AIOU: Ptr = byteArray([1, 65, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128, 11, 120, 46, 15], 20);
export const g_AEIOU: Ptr = byteArray([17, 65, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128, 139, 127, 46, 15], 20);
export const g_v: Ptr = byteArray([17, 65, 16, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128, 139, 127, 46, 15], 20);
export const g_v_WX: Ptr = byteArray([17, 65, 208, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128, 139, 127, 46, 15], 20);

export function r_R1(z: SN_env): number {
  return +((z as any as SN_local).i_p1 <= z.c);
}

export function r_R2(z: SN_env): number {
  return +((z as any as SN_local).i_p2 <= z.c);
}

export function r_V(z: SN_env): number {
  let v_2: number = 0;
  {
    const v_1: number = z.l - z.c;
    do {
      lab0: {
        v_2 = z.l - z.c;
        if (in_grouping_b_U(z, g_v, 97, 252, 0)) {
          break lab0;
        }
        break;
      }
      z.c = z.l - v_2;
      if (eq_s_b(z, 2, s_0) === 0) {
        return 0;
      }
    } while (false);
    z.c = z.l - v_1;
  }
  return 1;
}

export function r_VX(z: SN_env): number {
  let v_2: number = 0;
  {
    const v_1: number = z.l - z.c;
    {
      const ret: number = skip_b_utf8(z.p, z.c, z.lb, 1);
      if (ret < 0) {
        return 0;
      }
      z.c = ret;
    }
    do {
      lab0: {
        v_2 = z.l - z.c;
        if (in_grouping_b_U(z, g_v, 97, 252, 0)) {
          break lab0;
        }
        break;
      }
      z.c = z.l - v_2;
      if (eq_s_b(z, 2, s_1) === 0) {
        return 0;
      }
    } while (false);
    z.c = z.l - v_1;
  }
  return 1;
}

export function r_C(z: SN_env): number {
  let v_2: number = 0;
  {
    const v_1: number = z.l - z.c;
    {
      lab0: {
        v_2 = z.l - z.c;
        if (eq_s_b(z, 2, s_2) === 0) {
          break lab0;
        }
        return 0;
      }
      z.c = z.l - v_2;
    }
    if (out_grouping_b_U(z, g_v, 97, 252, 0)) {
      return 0;
    }
    z.c = z.l - v_1;
  }
  return 1;
}

export function r_lengthen_V(z: SN_env): number {
  let v_1: number = 0;
  let v_3: number = 0;
  let v_5: number = 0;
  let v_6: number = 0;
  let v_7: number = 0;
  let v_8: number = 0;
  let among_var: number = 0;
  {
    lab0: {
      v_1 = z.l - z.c;
      if (out_grouping_b_U(z, g_v_WX, 97, 252, 0)) {
        break lab0;
      }
      z.ket = z.c;
      among_var = find_among_b(z, firstOf(a_0), 21, null);
      if (among_var === 0) {
        break lab0;
      }
      z.bra = z.c;
      switch (among_var) {
        case 1:
          {
            const v_2: number = z.l - z.c;
            do {
              lab1: {
                v_3 = z.l - z.c;
                if (out_grouping_b_U(z, g_AEIOU, 97, 252, 0)) {
                  break lab1;
                }
                break;
              }
              z.c = z.l - v_3;
              if (z.c > z.lb) {
                break lab0;
              }
            } while (false);
            z.c = z.l - v_2;
          }
          {
            const ret: number = slice_to(z, (z as any as SN_local).s_ch$);
            if (ret < 0) {
              return ret;
            }
          }
          {
            const saved_c: number = z.c;
            const ret: number = insert_v(z, z.c, z.c, (z as any as SN_local).s_ch);
            z.c = saved_c;
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 2:
          {
            const v_4: number = z.l - z.c;
            do {
              lab2: {
                v_5 = z.l - z.c;
                if (out_grouping_b_U(z, g_AEIOU, 97, 252, 0)) {
                  break lab2;
                }
                break;
              }
              z.c = z.l - v_5;
              if (z.c > z.lb) {
                break lab0;
              }
            } while (false);
            {
              lab3: {
                v_6 = z.l - z.c;
                do {
                  lab4: {
                    v_7 = z.l - z.c;
                    if (in_grouping_b_U(z, g_AIOU, 97, 252, 0)) {
                      break lab4;
                    }
                    break;
                  }
                  z.c = z.l - v_7;
                  if (in_grouping_b_U(z, g_E, 101, 235, 0)) {
                    break lab3;
                  }
                  if (z.c > z.lb) {
                    break lab3;
                  }
                } while (false);
                break lab0;
              }
              z.c = z.l - v_6;
            }
            {
              lab5: {
                v_8 = z.l - z.c;
                {
                  const ret: number = skip_b_utf8(z.p, z.c, z.lb, 1);
                  if (ret < 0) {
                    break lab5;
                  }
                  z.c = ret;
                }
                if (in_grouping_b_U(z, g_AIOU, 97, 252, 0)) {
                  break lab5;
                }
                if (out_grouping_b_U(z, g_AEIOU, 97, 252, 0)) {
                  break lab5;
                }
                break lab0;
              }
              z.c = z.l - v_8;
            }
            z.c = z.l - v_4;
          }
          {
            const ret: number = slice_to(z, (z as any as SN_local).s_ch$);
            if (ret < 0) {
              return ret;
            }
          }
          {
            const saved_c: number = z.c;
            const ret: number = insert_v(z, z.c, z.c, (z as any as SN_local).s_ch);
            z.c = saved_c;
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 3:
          {
            const ret: number = slice_from_s(z, 4, s_3);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 4:
          {
            const ret: number = slice_from_s(z, 3, s_4);
            if (ret < 0) {
              return ret;
            }
          }
          break;
      }
    }
    z.c = z.l - v_1;
  }
  return 1;
}

export function r_Step_1(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let v_5: number = 0;
  let v_6: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (540704 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_1), 8, null);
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
        const ret: number = r_R1(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        lab0: {
          v_1 = z.l - z.c;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 116 /* 't' */) {
            break lab0;
          }
          z.c--;
          {
            const ret: number = r_R1(z);
            if (ret === 0) {
              break lab0;
            }
            if (ret < 0) {
              return ret;
            }
          }
          return 0;
        }
        z.c = z.l - v_1;
      }
      {
        const ret: number = r_C(z);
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
        const ret: number = r_R1(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_from_s(z, 2, s_5);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
      do {
        lab1: {
          v_2 = z.l - z.c;
          {
            const v_3: number = z.l - z.c;
            if (eq_s_b(z, 2, s_6) === 0) {
              break lab1;
            }
            {
              const ret: number = r_R1(z);
              if (ret === 0) {
                break lab1;
              }
              if (ret < 0) {
                return ret;
              }
            }
            {
              const ret: number = r_C(z);
              if (ret === 0) {
                break lab1;
              }
              if (ret < 0) {
                return ret;
              }
            }
            z.c = z.l - v_3;
          }
          {
            const ret: number = slice_del(z);
            if (ret < 0) {
              return ret;
            }
          }
          {
            const ret: number = r_lengthen_V(z);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        lab2: {
          z.c = z.l - v_2;
          {
            const v_4: number = z.l - z.c;
            if (eq_s_b(z, 2, s_7) === 0) {
              break lab2;
            }
            {
              const ret: number = r_R1(z);
              if (ret === 0) {
                break lab2;
              }
              if (ret < 0) {
                return ret;
              }
            }
            {
              const ret: number = r_C(z);
              if (ret === 0) {
                break lab2;
              }
              if (ret < 0) {
                return ret;
              }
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
        }
        z.c = z.l - v_2;
        {
          const ret: number = r_R1(z);
          if (ret <= 0) {
            return ret;
          }
        }
        {
          const ret: number = r_C(z);
          if (ret <= 0) {
            return ret;
          }
        }
        {
          const ret: number = slice_from_s(z, 1, s_8);
          if (ret < 0) {
            return ret;
          }
        }
      } while (false);
      break;
    case 5:
      {
        const ret: number = r_R1(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_from_s(z, 2, s_9);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 6:
      {
        const ret: number = r_R1(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = r_V(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_from_s(z, 2, s_10);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 7:
      do {
        lab3: {
          v_5 = z.l - z.c;
          if (eq_s_b(z, 3, s_11) === 0) {
            break lab3;
          }
          {
            const ret: number = r_R1(z);
            if (ret === 0) {
              break lab3;
            }
            if (ret < 0) {
              return ret;
            }
          }
          z.bra = z.c;
          {
            const ret: number = slice_from_s(z, 4, s_12);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        lab4: {
          z.c = z.l - v_5;
          if (eq_s_b(z, 2, s_13) === 0) {
            break lab4;
          }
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
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 100 /* 'd' */) {
            break lab5;
          }
          z.c--;
          {
            const ret: number = r_R1(z);
            if (ret === 0) {
              break lab5;
            }
            if (ret < 0) {
              return ret;
            }
          }
          {
            const ret: number = r_C(z);
            if (ret === 0) {
              break lab5;
            }
            if (ret < 0) {
              return ret;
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
        lab6: {
          z.c = z.l - v_5;
          do {
            lab7: {
              v_6 = z.l - z.c;
              if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 105 /* 'i' */) {
                break lab7;
              }
              z.c--;
              break;
            }
            z.c = z.l - v_6;
            if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 106 /* 'j' */) {
              break lab6;
            }
            z.c--;
          } while (false);
          {
            const ret: number = r_V(z);
            if (ret === 0) {
              break lab6;
            }
            if (ret < 0) {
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
        z.c = z.l - v_5;
        {
          const ret: number = r_R1(z);
          if (ret <= 0) {
            return ret;
          }
        }
        {
          const ret: number = r_C(z);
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
        {
          const ret: number = r_lengthen_V(z);
          if (ret <= 0) {
            return ret;
          }
        }
      } while (false);
      break;
    case 8:
      {
        const ret: number = slice_from_s(z, 2, s_14);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_Step_2(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 101) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_2), 11, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
      do {
        lab0: {
          v_1 = z.l - z.c;
          if (eq_s_b(z, 2, s_15) === 0) {
            break lab0;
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
        lab1: {
          z.c = z.l - v_1;
          if (eq_s_b(z, 2, s_16) === 0) {
            break lab1;
          }
          z.bra = z.c;
          {
            const ret: number = r_R1(z);
            if (ret === 0) {
              break lab1;
            }
            if (ret < 0) {
              return ret;
            }
          }
          {
            const ret: number = r_C(z);
            if (ret === 0) {
              break lab1;
            }
            if (ret < 0) {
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
        lab2: {
          z.c = z.l - v_1;
          if (eq_s_b(z, 3, s_17) === 0) {
            break lab2;
          }
          z.bra = z.c;
          {
            const ret: number = slice_from_s(z, 2, s_18);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        lab3: {
          z.c = z.l - v_1;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 116 /* 't' */) {
            break lab3;
          }
          z.c--;
          z.bra = z.c;
          {
            const ret: number = r_R1(z);
            if (ret === 0) {
              break lab3;
            }
            if (ret < 0) {
              return ret;
            }
          }
          {
            const ret: number = r_VX(z);
            if (ret === 0) {
              break lab3;
            }
            if (ret < 0) {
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
        lab4: {
          z.c = z.l - v_1;
          if (eq_s_b(z, 3, s_19) === 0) {
            break lab4;
          }
          z.bra = z.c;
          {
            const ret: number = slice_from_s(z, 3, s_20);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        lab5: {
          z.c = z.l - v_1;
          if (eq_s_b(z, 2, s_21) === 0) {
            break lab5;
          }
          z.bra = z.c;
          {
            const ret: number = slice_from_s(z, 1, s_22);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        lab6: {
          z.c = z.l - v_1;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 39 /* ''' */) {
            break lab6;
          }
          z.c--;
          z.bra = z.c;
          {
            const ret: number = r_R1(z);
            if (ret === 0) {
              break lab6;
            }
            if (ret < 0) {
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
        z.c = z.l - v_1;
        z.bra = z.c;
        {
          const ret: number = r_R1(z);
          if (ret <= 0) {
            return ret;
          }
        }
        {
          const ret: number = r_C(z);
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
      } while (false);
      break;
    case 2:
      {
        const ret: number = r_R1(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_from_s(z, 1, s_23);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      {
        const ret: number = r_R1(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_from_s(z, 4, s_24);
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
        const ret: number = slice_from_s(z, 4, s_25);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 5:
      {
        const ret: number = r_R1(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = r_C(z);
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
    case 6:
      {
        const ret: number = r_R1(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_from_s(z, 1, s_26);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 7:
      {
        const ret: number = r_R1(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_from_s(z, 1, s_27);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 8:
      {
        const ret: number = r_R1(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_from_s(z, 1, s_28);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 9:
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
      {
        const ret: number = insert_s(z, z.c, z.c, 1, s_29);
        if (ret < 0) {
          return ret;
        }
      }
      {
        const ret: number = r_lengthen_V(z);
        if (ret <= 0) {
          return ret;
        }
      }
      break;
    case 10:
      {
        const ret: number = r_R1(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = r_C(z);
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
      {
        const ret: number = insert_s(z, z.c, z.c, 2, s_30);
        if (ret < 0) {
          return ret;
        }
      }
      {
        const ret: number = r_lengthen_V(z);
        if (ret <= 0) {
          return ret;
        }
      }
      break;
    case 11:
      {
        const ret: number = r_R1(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = r_C(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_from_s(z, 3, s_31);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_Step_3(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (1316016 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_3), 14, null);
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
        const ret: number = slice_from_s(z, 3, s_32);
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
      {
        const ret: number = r_lengthen_V(z);
        if (ret <= 0) {
          return ret;
        }
      }
      break;
    case 3:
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
    case 4:
      {
        const ret: number = slice_from_s(z, 1, s_33);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 5:
      do {
        lab0: {
          v_1 = z.l - z.c;
          if (eq_s_b(z, 3, s_34) === 0) {
            break lab0;
          }
          {
            const ret: number = slice_from_s(z, 2, s_35);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        z.c = z.l - v_1;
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
        {
          const ret: number = r_lengthen_V(z);
          if (ret <= 0) {
            return ret;
          }
        }
      } while (false);
      break;
    case 6:
      {
        const ret: number = r_R1(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = r_C(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_from_s(z, 3, s_36);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 7:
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
      {
        const ret: number = insert_s(z, z.c, z.c, 1, s_37);
        if (ret < 0) {
          return ret;
        }
      }
      {
        const ret: number = r_lengthen_V(z);
        if (ret <= 0) {
          return ret;
        }
      }
      break;
    case 8:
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
      {
        const ret: number = insert_s(z, z.c, z.c, 1, s_38);
        if (ret < 0) {
          return ret;
        }
      }
      {
        const ret: number = r_lengthen_V(z);
        if (ret <= 0) {
          return ret;
        }
      }
      break;
    case 9:
      {
        const ret: number = r_R1(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = r_C(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_from_s(z, 1, s_39);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 10:
      {
        const ret: number = r_R1(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = r_C(z);
        if (ret <= 0) {
          return ret;
        }
      }
      {
        const ret: number = slice_from_s(z, 1, s_40);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_Step_4(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let among_var: number = 0;
  do {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (1315024 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
        break lab0;
      }
      among_var = find_among_b(z, firstOf(a_4), 16, null);
      if (among_var === 0) {
        break lab0;
      }
      z.bra = z.c;
      switch (among_var) {
        case 1:
          {
            const ret: number = r_R1(z);
            if (ret === 0) {
              break lab0;
            }
            if (ret < 0) {
              return ret;
            }
          }
          {
            const ret: number = slice_from_s(z, 2, s_41);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 2:
          {
            const ret: number = r_R1(z);
            if (ret === 0) {
              break lab0;
            }
            if (ret < 0) {
              return ret;
            }
          }
          {
            const ret: number = slice_from_s(z, 3, s_42);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 3:
          {
            const ret: number = r_R1(z);
            if (ret === 0) {
              break lab0;
            }
            if (ret < 0) {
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
        case 4:
          {
            const ret: number = r_R1(z);
            if (ret === 0) {
              break lab0;
            }
            if (ret < 0) {
              return ret;
            }
          }
          {
            const ret: number = r_V(z);
            if (ret === 0) {
              break lab0;
            }
            if (ret < 0) {
              return ret;
            }
          }
          {
            const ret: number = slice_from_s(z, 1, s_43);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 5:
          {
            const ret: number = r_R1(z);
            if (ret === 0) {
              break lab0;
            }
            if (ret < 0) {
              return ret;
            }
          }
          {
            const ret: number = r_V(z);
            if (ret === 0) {
              break lab0;
            }
            if (ret < 0) {
              return ret;
            }
          }
          {
            const ret: number = slice_from_s(z, 1, s_44);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 6:
          {
            const ret: number = r_R1(z);
            if (ret === 0) {
              break lab0;
            }
            if (ret < 0) {
              return ret;
            }
          }
          {
            const ret: number = r_V(z);
            if (ret === 0) {
              break lab0;
            }
            if (ret < 0) {
              return ret;
            }
          }
          {
            const ret: number = slice_from_s(z, 1, s_45);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 7:
          {
            const ret: number = r_R1(z);
            if (ret === 0) {
              break lab0;
            }
            if (ret < 0) {
              return ret;
            }
          }
          {
            const ret: number = slice_from_s(z, 4, s_46);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 8:
          {
            const ret: number = r_R1(z);
            if (ret === 0) {
              break lab0;
            }
            if (ret < 0) {
              return ret;
            }
          }
          {
            const ret: number = slice_from_s(z, 4, s_47);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 9:
          {
            const ret: number = r_R1(z);
            if (ret === 0) {
              break lab0;
            }
            if (ret < 0) {
              return ret;
            }
          }
          {
            const ret: number = r_C(z);
            if (ret === 0) {
              break lab0;
            }
            if (ret < 0) {
              return ret;
            }
          }
          {
            const ret: number = slice_del(z);
            if (ret < 0) {
              return ret;
            }
          }
          {
            const ret: number = r_lengthen_V(z);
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
    if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (1310848 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
      return 0;
    }
    if (find_among_b(z, firstOf(a_5), 3, null) === 0) {
      return 0;
    }
    z.bra = z.c;
    {
      const ret: number = r_R1(z);
      if (ret <= 0) {
        return ret;
      }
    }
    {
      lab1: {
        v_2 = z.l - z.c;
        if (eq_s_b(z, 3, s_48) === 0) {
          break lab1;
        }
        if (z.c > z.lb) {
          break lab1;
        }
        return 0;
      }
      z.c = z.l - v_2;
    }
    {
      const ret: number = r_C(z);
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
    {
      const ret: number = r_lengthen_V(z);
      if (ret <= 0) {
        return ret;
      }
    }
  } while (false);
  return 1;
}

export function r_Step_7(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 116) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_6), 3, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
      {
        const ret: number = slice_from_s(z, 1, s_49);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 1, s_50);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      {
        const ret: number = slice_from_s(z, 1, s_51);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_Step_6(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (98532828 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_7), 22, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
      {
        const ret: number = slice_from_s(z, 1, s_52);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 1, s_53);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      {
        const ret: number = slice_from_s(z, 1, s_54);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
      {
        const ret: number = slice_from_s(z, 1, s_55);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 5:
      {
        const ret: number = slice_from_s(z, 1, s_56);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 6:
      {
        const ret: number = slice_from_s(z, 1, s_57);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 7:
      {
        const ret: number = slice_from_s(z, 1, s_58);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 8:
      {
        const ret: number = slice_from_s(z, 1, s_59);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 9:
      {
        const ret: number = slice_from_s(z, 1, s_60);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 10:
      {
        const ret: number = slice_from_s(z, 1, s_61);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 11:
      {
        lab0: {
          v_1 = z.l - z.c;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 105 /* 'i' */) {
            break lab0;
          }
          z.c--;
          if (z.c > z.lb) {
            break lab0;
          }
          return 0;
        }
        z.c = z.l - v_1;
      }
      {
        const ret: number = slice_from_s(z, 1, s_62);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 12:
      {
        const ret: number = slice_from_s(z, 1, s_63);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 13:
      {
        const ret: number = slice_from_s(z, 1, s_64);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 14:
      {
        const ret: number = slice_from_s(z, 1, s_65);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 15:
      {
        const ret: number = slice_from_s(z, 1, s_66);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 16:
      {
        const ret: number = slice_from_s(z, 1, s_67);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 17:
      {
        const ret: number = slice_from_s(z, 1, s_68);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 18:
      {
        const ret: number = slice_from_s(z, 1, s_69);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 19:
      {
        const ret: number = slice_from_s(z, 1, s_70);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 20:
      {
        const ret: number = slice_from_s(z, 1, s_71);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_Step_1c(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 100 && z.p.$u8(z.c - 1) !== 116) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_8), 2, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = r_R1(z);
    if (ret <= 0) {
      return ret;
    }
  }
  {
    const ret: number = r_C(z);
    if (ret <= 0) {
      return ret;
    }
  }
  switch (among_var) {
    case 1:
      {
        lab0: {
          v_1 = z.l - z.c;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 110 /* 'n' */) {
            break lab0;
          }
          z.c--;
          {
            const ret: number = r_R1(z);
            if (ret === 0) {
              break lab0;
            }
            if (ret < 0) {
              return ret;
            }
          }
          return 0;
        }
        z.c = z.l - v_1;
      }
      do {
        lab1: {
          v_2 = z.l - z.c;
          if (eq_s_b(z, 2, s_72) === 0) {
            break lab1;
          }
          if (z.c > z.lb) {
            break lab1;
          }
          {
            const ret: number = slice_from_s(z, 1, s_73);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        }
        z.c = z.l - v_2;
        {
          const ret: number = slice_del(z);
          if (ret < 0) {
            return ret;
          }
        }
      } while (false);
      break;
    case 2:
      {
        lab2: {
          v_3 = z.l - z.c;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 104 /* 'h' */) {
            break lab2;
          }
          z.c--;
          {
            const ret: number = r_R1(z);
            if (ret === 0) {
              break lab2;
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
        lab3: {
          v_4 = z.l - z.c;
          if (eq_s_b(z, 2, s_74) === 0) {
            break lab3;
          }
          if (z.c > z.lb) {
            break lab3;
          }
          return 0;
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
  }
  return 1;
}

export function r_Lose_prefix(z: SN_env): number {
  let v_2: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  let v_6: number = 0;
  let v_7: number = 0;
  let among_var: number = 0;
  z.bra = z.c;
  if (eq_s(z, 2, s_75) === 0) {
    return 0;
  }
  z.ket = z.c;
  {
    const v_1: number = z.c;
    {
      const ret: number = skip_utf8(z.p, z.c, z.l, 3);
      if (ret < 0) {
        return 0;
      }
      z.c = ret;
    }
    z.c = v_1;
  }
  {
    lab4: {
      v_2 = z.c;
      while (true) {
        lab0: {
          v_3 = z.c;
          do {
            lab1: {
              v_4 = z.c;
              if (eq_s(z, 2, s_76) === 0) {
                break lab1;
              }
              break;
            }
            z.c = v_4;
            if (in_grouping_U(z, g_v, 97, 252, 0)) {
              break lab0;
            }
          } while (false);
          break;
        }
        z.c = v_3;
        {
          const ret: number = skip_utf8(z.p, z.c, z.l, 1);
          if (ret < 0) {
            return 0;
          }
          z.c = ret;
        }
      }
      while (true) {
        lab2: {
          v_5 = z.c;
          do {
            lab3: {
              v_6 = z.c;
              if (eq_s(z, 2, s_77) === 0) {
                break lab3;
              }
              break;
            }
            z.c = v_6;
            if (in_grouping_U(z, g_v, 97, 252, 0)) {
              break lab2;
            }
          } while (false);
          continue;
        }
        z.c = v_5;
        break;
      }
      if (z.c < z.l) {
        break lab4;
      }
      return 0;
    }
    z.c = v_2;
  }
  if (z.c + 2 >= z.l || z.p.$u8(z.c + 2) >> 5 !== 3 || (1314818 >> (z.p.$u8(z.c + 2) & 0x1f) & 1) === 0) {
    among_var = -1;
  } else {
    among_var = find_among(z, firstOf(a_9), 6, null);
  }
  switch (among_var) {
    case 1:
      return 0;
      break;
  }
  (z as any as SN_local).b_GE_removed = 1;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  {
    lab5: {
      v_7 = z.c;
      z.bra = z.c;
      if (z.c + 1 >= z.l || z.p.$u8(z.c + 1) !== 171 && z.p.$u8(z.c + 1) !== 175) {
        break lab5;
      }
      among_var = find_among(z, firstOf(a_10), 2, null);
      if (among_var === 0) {
        break lab5;
      }
      z.ket = z.c;
      switch (among_var) {
        case 1:
          {
            const ret: number = slice_from_s(z, 1, s_78);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 2:
          {
            const ret: number = slice_from_s(z, 1, s_79);
            if (ret < 0) {
              return ret;
            }
          }
          break;
      }
    }
    z.c = v_7;
  }
  return 1;
}

export function r_Lose_infix(z: SN_env): number {
  let v_2: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  let v_6: number = 0;
  let v_7: number = 0;
  let among_var: number = 0;
  {
    const ret: number = skip_utf8(z.p, z.c, z.l, 1);
    if (ret < 0) {
      return 0;
    }
    z.c = ret;
  }
  while (true) {
    lab0: {
      z.bra = z.c;
      if (eq_s(z, 2, s_80) === 0) {
        break lab0;
      }
      z.ket = z.c;
      break;
    }
    {
      const ret: number = skip_utf8(z.p, z.c, z.l, 1);
      if (ret < 0) {
        return 0;
      }
      z.c = ret;
    }
  }
  {
    const v_1: number = z.c;
    {
      const ret: number = skip_utf8(z.p, z.c, z.l, 3);
      if (ret < 0) {
        return 0;
      }
      z.c = ret;
    }
    z.c = v_1;
  }
  {
    lab5: {
      v_2 = z.c;
      while (true) {
        lab1: {
          v_3 = z.c;
          do {
            lab2: {
              v_4 = z.c;
              if (eq_s(z, 2, s_81) === 0) {
                break lab2;
              }
              break;
            }
            z.c = v_4;
            if (in_grouping_U(z, g_v, 97, 252, 0)) {
              break lab1;
            }
          } while (false);
          break;
        }
        z.c = v_3;
        {
          const ret: number = skip_utf8(z.p, z.c, z.l, 1);
          if (ret < 0) {
            return 0;
          }
          z.c = ret;
        }
      }
      while (true) {
        lab3: {
          v_5 = z.c;
          do {
            lab4: {
              v_6 = z.c;
              if (eq_s(z, 2, s_82) === 0) {
                break lab4;
              }
              break;
            }
            z.c = v_6;
            if (in_grouping_U(z, g_v, 97, 252, 0)) {
              break lab3;
            }
          } while (false);
          continue;
        }
        z.c = v_5;
        break;
      }
      if (z.c < z.l) {
        break lab5;
      }
      return 0;
    }
    z.c = v_2;
  }
  (z as any as SN_local).b_GE_removed = 1;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  {
    lab6: {
      v_7 = z.c;
      z.bra = z.c;
      if (z.c + 1 >= z.l || z.p.$u8(z.c + 1) !== 171 && z.p.$u8(z.c + 1) !== 175) {
        break lab6;
      }
      among_var = find_among(z, firstOf(a_11), 2, null);
      if (among_var === 0) {
        break lab6;
      }
      z.ket = z.c;
      switch (among_var) {
        case 1:
          {
            const ret: number = slice_from_s(z, 1, s_83);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 2:
          {
            const ret: number = slice_from_s(z, 1, s_84);
            if (ret < 0) {
              return ret;
            }
          }
          break;
      }
    }
    z.c = v_7;
  }
  return 1;
}

export function r_measure(z: SN_env): number {
  let v_1: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_6: number = 0;
  let v_7: number = 0;
  (z as any as SN_local).i_p1 = z.l;
  (z as any as SN_local).i_p2 = z.l;
  {
    lab0: {
      v_1 = z.c;
      while (true) {
        lab1: {
          if (out_grouping_U(z, g_v, 97, 252, 0)) {
            break lab1;
          }
          continue;
        }
        break;
      }
      {
        let v_2: number = 1;
        while (true) {
          lab2: {
            v_3 = z.c;
            do {
              lab3: {
                v_4 = z.c;
                if (eq_s(z, 2, s_85) === 0) {
                  break lab3;
                }
                break;
              }
              z.c = v_4;
              if (in_grouping_U(z, g_v, 97, 252, 0)) {
                break lab2;
              }
            } while (false);
            v_2--;
            continue;
          }
          z.c = v_3;
          break;
        }
        if (v_2 > 0) {
          break lab0;
        }
      }
      if (out_grouping_U(z, g_v, 97, 252, 0)) {
        break lab0;
      }
      (z as any as SN_local).i_p1 = z.c;
      while (true) {
        lab4: {
          if (out_grouping_U(z, g_v, 97, 252, 0)) {
            break lab4;
          }
          continue;
        }
        break;
      }
      {
        let v_5: number = 1;
        while (true) {
          lab5: {
            v_6 = z.c;
            do {
              lab6: {
                v_7 = z.c;
                if (eq_s(z, 2, s_86) === 0) {
                  break lab6;
                }
                break;
              }
              z.c = v_7;
              if (in_grouping_U(z, g_v, 97, 252, 0)) {
                break lab5;
              }
            } while (false);
            v_5--;
            continue;
          }
          z.c = v_6;
          break;
        }
        if (v_5 > 0) {
          break lab0;
        }
      }
      if (out_grouping_U(z, g_v, 97, 252, 0)) {
        break lab0;
      }
      (z as any as SN_local).i_p2 = z.c;
    }
    z.c = v_1;
  }
  return 1;
}

export function dutch_UTF_8_stem(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  let v_7: number = 0;
  let v_8: number = 0;
  let v_10: number = 0;
  let v_11: number = 0;
  let v_12: number = 0;
  let b_stemmed: number = 0;
  b_stemmed = 0;
  {
    const ret: number = r_measure(z);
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
        const ret: number = r_Step_1(z);
        if (ret === 0) {
          break lab0;
        }
        if (ret < 0) {
          return ret;
        }
      }
      b_stemmed = 1;
    }
    z.c = z.l - v_1;
  }
  {
    lab1: {
      v_2 = z.l - z.c;
      {
        const ret: number = r_Step_2(z);
        if (ret === 0) {
          break lab1;
        }
        if (ret < 0) {
          return ret;
        }
      }
      b_stemmed = 1;
    }
    z.c = z.l - v_2;
  }
  {
    lab2: {
      v_3 = z.l - z.c;
      {
        const ret: number = r_Step_3(z);
        if (ret === 0) {
          break lab2;
        }
        if (ret < 0) {
          return ret;
        }
      }
      b_stemmed = 1;
    }
    z.c = z.l - v_3;
  }
  {
    lab3: {
      v_4 = z.l - z.c;
      {
        const ret: number = r_Step_4(z);
        if (ret === 0) {
          break lab3;
        }
        if (ret < 0) {
          return ret;
        }
      }
      b_stemmed = 1;
    }
    z.c = z.l - v_4;
  }
  z.c = z.lb;
  (z as any as SN_local).b_GE_removed = 0;
  {
    lab4: {
      v_5 = z.c;
      {
        const v_6: number = z.c;
        {
          const ret: number = r_Lose_prefix(z);
          if (ret === 0) {
            break lab4;
          }
          if (ret < 0) {
            return ret;
          }
        }
        z.c = v_6;
        {
          const ret: number = r_measure(z);
          if (ret < 0) {
            return ret;
          }
        }
      }
    }
    z.c = v_5;
  }
  z.lb = z.c;
  z.c = z.l;
  {
    lab5: {
      v_7 = z.l - z.c;
      if ((z as any as SN_local).b_GE_removed === 0) {
        break lab5;
      }
      b_stemmed = 1;
      {
        const ret: number = r_Step_1c(z);
        if (ret === 0) {
          break lab5;
        }
        if (ret < 0) {
          return ret;
        }
      }
    }
    z.c = z.l - v_7;
  }
  z.c = z.lb;
  (z as any as SN_local).b_GE_removed = 0;
  {
    lab6: {
      v_8 = z.c;
      {
        const v_9: number = z.c;
        {
          const ret: number = r_Lose_infix(z);
          if (ret === 0) {
            break lab6;
          }
          if (ret < 0) {
            return ret;
          }
        }
        z.c = v_9;
        {
          const ret: number = r_measure(z);
          if (ret < 0) {
            return ret;
          }
        }
      }
    }
    z.c = v_8;
  }
  z.lb = z.c;
  z.c = z.l;
  {
    lab7: {
      v_10 = z.l - z.c;
      if ((z as any as SN_local).b_GE_removed === 0) {
        break lab7;
      }
      b_stemmed = 1;
      {
        const ret: number = r_Step_1c(z);
        if (ret === 0) {
          break lab7;
        }
        if (ret < 0) {
          return ret;
        }
      }
    }
    z.c = z.l - v_10;
  }
  z.c = z.lb;
  z.lb = z.c;
  z.c = z.l;
  {
    lab8: {
      v_11 = z.l - z.c;
      {
        const ret: number = r_Step_7(z);
        if (ret === 0) {
          break lab8;
        }
        if (ret < 0) {
          return ret;
        }
      }
      b_stemmed = 1;
    }
    z.c = z.l - v_11;
  }
  {
    lab9: {
      v_12 = z.l - z.c;
      if (b_stemmed === 0) {
        break lab9;
      }
      {
        const ret: number = r_Step_6(z);
        if (ret === 0) {
          break lab9;
        }
        if (ret < 0) {
          return ret;
        }
      }
    }
    z.c = z.l - v_12;
  }
  z.c = z.lb;
  return 1;
}

export function dutch_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).b_GE_removed = 0;
    (z as any as SN_local).i_p2 = 0;
    (z as any as SN_local).i_p1 = 0;
    (z as any as SN_local).s_ch = null;
    if (((z as any as SN_local).s_ch = create_s()) === null) {
      dutch_UTF_8_close_env(z);
      return null;
    }
  }
  return z;
}

export function dutch_UTF_8_close_env(z: SN_env): void {
  if (z) {
    lose_s((z as any as SN_local).s_ch);
  }
  SN_delete_env(z);
}
