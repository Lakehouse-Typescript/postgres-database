// Generated from yiddish.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { eq_s, eq_s_b, find_among, find_among_b, in_grouping_U, in_grouping_b_U, out_grouping_U, skip_b_utf8, skip_utf8, slice_del, slice_from_s } from './utilities.ts';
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

export const s_0: Ptr = byteArray([0xd6, 0xbc], 2);
export const s_1: Ptr = byteArray([0xd7, 0xb0], 2);
export const s_2: Ptr = byteArray([0xd6, 0xb4], 2);
export const s_3: Ptr = byteArray([0xd7, 0xb1], 2);
export const s_4: Ptr = byteArray([0xd6, 0xb4], 2);
export const s_5: Ptr = byteArray([0xd7, 0xb2], 2);
export const s_6: Ptr = byteArray([0xd7, 0x9b], 2);
export const s_7: Ptr = byteArray([0xd7, 0x9e], 2);
export const s_8: Ptr = byteArray([0xd7, 0xa0], 2);
export const s_9: Ptr = byteArray([0xd7, 0xa4], 2);
export const s_10: Ptr = byteArray([0xd7, 0xa6], 2);
export const s_11: Ptr = byteArray([0xd7, 0x92, 0xd7, 0xa2], 4);
export const s_12: Ptr = byteArray([0xd7, 0x9c, 0xd7, 0x98], 4);
export const s_13: Ptr = byteArray([0xd7, 0x91, 0xd7, 0xa0], 4);
export const s_14: Ptr = byteArray([71 /* 'G' */, 69 /* 'E' */], 2);
export const s_15: Ptr = byteArray([0xd7, 0xa6, 0xd7, 0x95, 0xd7, 0x92, 0xd7, 0xa0], 8);
export const s_16: Ptr = byteArray([0xd7, 0xa6, 0xd7, 0x95, 0xd7, 0xa7, 0xd7, 0x98], 8);
export const s_17: Ptr = byteArray([0xd7, 0xa6, 0xd7, 0x95, 0xd7, 0xa7, 0xd7, 0xa0], 8);
export const s_18: Ptr = byteArray([0xd7, 0x92, 0xd7, 0xa2, 0xd7, 0x91, 0xd7, 0xa0], 8);
export const s_19: Ptr = byteArray([0xd7, 0x92, 0xd7, 0xa2], 4);
export const s_20: Ptr = byteArray([71 /* 'G' */, 69 /* 'E' */], 2);
export const s_21: Ptr = byteArray([0xd7, 0xa6, 0xd7, 0x95], 4);
export const s_22: Ptr = byteArray([84 /* 'T' */, 83 /* 'S' */, 85 /* 'U' */], 3);
export const s_23: Ptr = byteArray([0xd7, 0x99, 0xd7, 0xa2], 4);
export const s_24: Ptr = byteArray([0xd7, 0x92, 0xd7, 0xb2], 4);
export const s_25: Ptr = byteArray([0xd7, 0xa0, 0xd7, 0xa2, 0xd7, 0x9e], 6);
export const s_26: Ptr = byteArray([0xd7, 0x9e, 0xd7, 0xb2, 0xd7, 0x93], 6);
export const s_27: Ptr = byteArray([0xd7, 0x91, 0xd7, 0xb2, 0xd7, 0x98], 6);
export const s_28: Ptr = byteArray([0xd7, 0x91, 0xd7, 0xb2, 0xd7, 0xa1], 6);
export const s_29: Ptr = byteArray([0xd7, 0xb0, 0xd7, 0xb2, 0xd7, 0x96], 6);
export const s_30: Ptr = byteArray([0xd7, 0x98, 0xd7, 0xa8, 0xd7, 0xb2, 0xd7, 0x91], 8);
export const s_31: Ptr = byteArray([0xd7, 0x9c, 0xd7, 0xb2, 0xd7, 0x98], 6);
export const s_32: Ptr = byteArray([0xd7, 0xa7, 0xd7, 0x9c, 0xd7, 0xb2, 0xd7, 0x91], 8);
export const s_33: Ptr = byteArray([0xd7, 0xa8, 0xd7, 0xb2, 0xd7, 0x91], 6);
export const s_34: Ptr = byteArray([0xd7, 0xa8, 0xd7, 0xb2, 0xd7, 0xa1], 6);
export const s_35: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0xb0, 0xd7, 0xb2, 0xd7, 0x92], 8);
export const s_36: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0x9e, 0xd7, 0xb2, 0xd7, 0xa1], 8);
export const s_37: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0xa0, 0xd7, 0xb2, 0xd7, 0x93], 8);
export const s_38: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0xa8, 0xd7, 0xb2, 0xd7, 0x91], 8);
export const s_39: Ptr = byteArray([0xd7, 0x91, 0xd7, 0x99, 0xd7, 0xa0, 0xd7, 0x93], 8);
export const s_40: Ptr = byteArray([0xd7, 0xb0, 0xd7, 0x99, 0xd7, 0x98, 0xd7, 0xa9], 8);
export const s_41: Ptr = byteArray([0xd7, 0x96, 0xd7, 0x99, 0xd7, 0xa0, 0xd7, 0x92], 8);
export const s_42: Ptr = byteArray([0xd7, 0x98, 0xd7, 0xa8, 0xd7, 0x99, 0xd7, 0xa0, 0xd7, 0xa7], 10);
export const s_43: Ptr = byteArray([0xd7, 0xa6, 0xd7, 0xb0, 0xd7, 0x99, 0xd7, 0xa0, 0xd7, 0x92], 10);
export const s_44: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0x9c, 0xd7, 0x99, 0xd7, 0xa0, 0xd7, 0x92], 10);
export const s_45: Ptr = byteArray([0xd7, 0x91, 0xd7, 0xb2, 0xd7, 0x92], 6);
export const s_46: Ptr = byteArray([0xd7, 0x94, 0xd7, 0xb2, 0xd7, 0x91], 6);
export const s_47: Ptr = byteArray([0xd7, 0xa4, 0xd7, 0x90, 0xd7, 0xa8, 0xd7, 0x9c, 0xd7, 0x99, 0xd7, 0xa8], 12);
export const s_48: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0x98, 0xd7, 0xb2], 6);
export const s_49: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0xb0, 0xd7, 0xa2, 0xd7, 0xa8], 8);
export const s_50: Ptr = byteArray([0xd7, 0x98], 2);
export const s_51: Ptr = byteArray([0xd7, 0x91, 0xd7, 0xa8, 0xd7, 0x90, 0xd7, 0x9b], 8);
export const s_52: Ptr = byteArray([0xd7, 0x92, 0xd7, 0xa2], 4);
export const s_53: Ptr = byteArray([0xd7, 0x91, 0xd7, 0xa8, 0xd7, 0xa2, 0xd7, 0xa0, 0xd7, 0x92], 10);
export const s_54: Ptr = byteArray([0xd7, 0x92, 0xd7, 0xb2], 4);
export const s_55: Ptr = byteArray([0xd7, 0xa0, 0xd7, 0xa2, 0xd7, 0x9e], 6);
export const s_56: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0xa8, 0xd7, 0xb2, 0xd7, 0x91], 8);
export const s_57: Ptr = byteArray([0xd7, 0x9e, 0xd7, 0xb2, 0xd7, 0x93], 6);
export const s_58: Ptr = byteArray([0xd7, 0x91, 0xd7, 0xb2, 0xd7, 0x98], 6);
export const s_59: Ptr = byteArray([0xd7, 0x91, 0xd7, 0xb2, 0xd7, 0xa1], 6);
export const s_60: Ptr = byteArray([0xd7, 0xb0, 0xd7, 0xb2, 0xd7, 0x96], 6);
export const s_61: Ptr = byteArray([0xd7, 0x98, 0xd7, 0xa8, 0xd7, 0xb2, 0xd7, 0x91], 8);
export const s_62: Ptr = byteArray([0xd7, 0x9c, 0xd7, 0xb2, 0xd7, 0x98], 6);
export const s_63: Ptr = byteArray([0xd7, 0xa7, 0xd7, 0x9c, 0xd7, 0xb2, 0xd7, 0x91], 8);
export const s_64: Ptr = byteArray([0xd7, 0xa8, 0xd7, 0xb2, 0xd7, 0x91], 6);
export const s_65: Ptr = byteArray([0xd7, 0xa8, 0xd7, 0xb2, 0xd7, 0xa1], 6);
export const s_66: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0xb0, 0xd7, 0xb2, 0xd7, 0x92], 8);
export const s_67: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0x9e, 0xd7, 0xb2, 0xd7, 0xa1], 8);
export const s_68: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0xa0, 0xd7, 0xb2, 0xd7, 0x93], 8);
export const s_69: Ptr = byteArray([0xd7, 0x91, 0xd7, 0x99, 0xd7, 0xa0, 0xd7, 0x93], 8);
export const s_70: Ptr = byteArray([0xd7, 0xb0, 0xd7, 0x99, 0xd7, 0x98, 0xd7, 0xa9], 8);
export const s_71: Ptr = byteArray([0xd7, 0x96, 0xd7, 0x99, 0xd7, 0xa0, 0xd7, 0x92], 8);
export const s_72: Ptr = byteArray([0xd7, 0x98, 0xd7, 0xa8, 0xd7, 0x99, 0xd7, 0xa0, 0xd7, 0xa7], 10);
export const s_73: Ptr = byteArray([0xd7, 0xa6, 0xd7, 0xb0, 0xd7, 0x99, 0xd7, 0xa0, 0xd7, 0x92], 10);
export const s_74: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0x9c, 0xd7, 0x99, 0xd7, 0xa0, 0xd7, 0x92], 10);
export const s_75: Ptr = byteArray([0xd7, 0x91, 0xd7, 0xb2, 0xd7, 0x92], 6);
export const s_76: Ptr = byteArray([0xd7, 0x94, 0xd7, 0xb2, 0xd7, 0x91], 6);
export const s_77: Ptr = byteArray([0xd7, 0xa4, 0xd7, 0x90, 0xd7, 0xa8, 0xd7, 0x9c, 0xd7, 0x99, 0xd7, 0xa8], 12);
export const s_78: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0x98, 0xd7, 0xb2], 6);
export const s_79: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0xb0, 0xd7, 0xa2, 0xd7, 0xa8], 8);
export const s_80: Ptr = byteArray([0xd7, 0x91, 0xd7, 0xa8, 0xd7, 0xa2, 0xd7, 0xa0, 0xd7, 0x92], 10);
export const s_81: Ptr = byteArray([0xd7, 0x94], 2);
export const s_82: Ptr = byteArray([0xd7, 0x92], 2);
export const s_83: Ptr = byteArray([0xd7, 0xa9], 2);
export const s_84: Ptr = byteArray([0xd7, 0x99, 0xd7, 0xa1], 4);
export const s_85: Ptr = byteArray([71 /* 'G' */, 69 /* 'E' */], 2);
export const s_86: Ptr = byteArray([84 /* 'T' */, 83 /* 'S' */, 85 /* 'U' */], 3);
export const s_0_0: Ptr = byteArray([0xd7, 0x95, 0xd7, 0x95], 4);
export const s_0_1: Ptr = byteArray([0xd7, 0x95, 0xd7, 0x99], 4);
export const s_0_2: Ptr = byteArray([0xd7, 0x99, 0xd7, 0x99], 4);
export const s_0_3: Ptr = byteArray([0xd7, 0x9a], 2);
export const s_0_4: Ptr = byteArray([0xd7, 0x9d], 2);
export const s_0_5: Ptr = byteArray([0xd7, 0x9f], 2);
export const s_0_6: Ptr = byteArray([0xd7, 0xa3], 2);
export const s_0_7: Ptr = byteArray([0xd7, 0xa5], 2);
export const a_0: among[] = structArray(among, 8, [{ s_size: 4, s: s_0_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_1, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_0_2, substring_i: 0, result: 3, function: 0 }, { s_size: 2, s: s_0_3, substring_i: 0, result: 4, function: 0 }, { s_size: 2, s: s_0_4, substring_i: 0, result: 5, function: 0 }, { s_size: 2, s: s_0_5, substring_i: 0, result: 6, function: 0 }, { s_size: 2, s: s_0_6, substring_i: 0, result: 7, function: 0 }, { s_size: 2, s: s_0_7, substring_i: 0, result: 8, function: 0 }]);
export const s_1_0: Ptr = byteArray([0xd7, 0x90, 0xd7, 0x93, 0xd7, 0x95, 0xd7, 0xa8, 0xd7, 0x9b], 10);
export const s_1_1: Ptr = byteArray([0xd7, 0x90, 0xd7, 0x94, 0xd7, 0x99, 0xd7, 0xa0], 8);
export const s_1_2: Ptr = byteArray([0xd7, 0x90, 0xd7, 0x94, 0xd7, 0xa2, 0xd7, 0xa8], 8);
export const s_1_3: Ptr = byteArray([0xd7, 0x90, 0xd7, 0x94, 0xd7, 0xb2, 0xd7, 0x9e], 8);
export const s_1_4: Ptr = byteArray([0xd7, 0x90, 0xd7, 0x95, 0xd7, 0x9e], 6);
export const s_1_5: Ptr = byteArray([0xd7, 0x90, 0xd7, 0x95, 0xd7, 0xa0, 0xd7, 0x98, 0xd7, 0xa2, 0xd7, 0xa8], 12);
export const s_1_6: Ptr = byteArray([0xd7, 0x90, 0xd7, 0x99, 0xd7, 0x91, 0xd7, 0xa2, 0xd7, 0xa8], 10);
export const s_1_7: Ptr = byteArray([0xd7, 0x90, 0xd7, 0xa0], 4);
export const s_1_8: Ptr = byteArray([0xd7, 0x90, 0xd7, 0xa0, 0xd7, 0x98], 6);
export const s_1_9: Ptr = byteArray([0xd7, 0x90, 0xd7, 0xa0, 0xd7, 0x98, 0xd7, 0xa7, 0xd7, 0xa2, 0xd7, 0x92, 0xd7, 0xa0], 14);
export const s_1_10: Ptr = byteArray([0xd7, 0x90, 0xd7, 0xa0, 0xd7, 0x99, 0xd7, 0x93, 0xd7, 0xa2, 0xd7, 0xa8], 12);
export const s_1_11: Ptr = byteArray([0xd7, 0x90, 0xd7, 0xa4], 4);
export const s_1_12: Ptr = byteArray([0xd7, 0x90, 0xd7, 0xa4, 0xd7, 0x99, 0xd7, 0xa8], 8);
export const s_1_13: Ptr = byteArray([0xd7, 0x90, 0xd7, 0xa7, 0xd7, 0xa2, 0xd7, 0x92, 0xd7, 0xa0], 10);
export const s_1_14: Ptr = byteArray([0xd7, 0x90, 0xd7, 0xa8, 0xd7, 0x90, 0xd7, 0xa4], 8);
export const s_1_15: Ptr = byteArray([0xd7, 0x90, 0xd7, 0xa8, 0xd7, 0x95, 0xd7, 0x9e], 8);
export const s_1_16: Ptr = byteArray([0xd7, 0x90, 0xd7, 0xa8, 0xd7, 0x95, 0xd7, 0xa0, 0xd7, 0x98, 0xd7, 0xa2, 0xd7, 0xa8], 14);
export const s_1_17: Ptr = byteArray([0xd7, 0x90, 0xd7, 0xa8, 0xd7, 0x99, 0xd7, 0x91, 0xd7, 0xa2, 0xd7, 0xa8], 12);
export const s_1_18: Ptr = byteArray([0xd7, 0x90, 0xd7, 0xa8, 0xd7, 0xb1, 0xd7, 0xa1], 8);
export const s_1_19: Ptr = byteArray([0xd7, 0x90, 0xd7, 0xa8, 0xd7, 0xb1, 0xd7, 0xa4], 8);
export const s_1_20: Ptr = byteArray([0xd7, 0x90, 0xd7, 0xa8, 0xd7, 0xb2, 0xd7, 0xa0], 8);
export const s_1_21: Ptr = byteArray([0xd7, 0x90, 0xd7, 0xb0, 0xd7, 0xa2, 0xd7, 0xa7], 8);
export const s_1_22: Ptr = byteArray([0xd7, 0x90, 0xd7, 0xb1, 0xd7, 0xa1], 6);
export const s_1_23: Ptr = byteArray([0xd7, 0x90, 0xd7, 0xb1, 0xd7, 0xa4], 6);
export const s_1_24: Ptr = byteArray([0xd7, 0x90, 0xd7, 0xb2, 0xd7, 0xa0], 6);
export const s_1_25: Ptr = byteArray([0xd7, 0x91, 0xd7, 0x90], 4);
export const s_1_26: Ptr = byteArray([0xd7, 0x91, 0xd7, 0xb2], 4);
export const s_1_27: Ptr = byteArray([0xd7, 0x93, 0xd7, 0x95, 0xd7, 0xa8, 0xd7, 0x9b], 8);
export const s_1_28: Ptr = byteArray([0xd7, 0x93, 0xd7, 0xa2, 0xd7, 0xa8], 6);
export const s_1_29: Ptr = byteArray([0xd7, 0x9e, 0xd7, 0x99, 0xd7, 0x98], 6);
export const s_1_30: Ptr = byteArray([0xd7, 0xa0, 0xd7, 0x90, 0xd7, 0x9b], 6);
export const s_1_31: Ptr = byteArray([0xd7, 0xa4, 0xd7, 0x90, 0xd7, 0xa8], 6);
export const s_1_32: Ptr = byteArray([0xd7, 0xa4, 0xd7, 0x90, 0xd7, 0xa8, 0xd7, 0x91, 0xd7, 0xb2], 10);
export const s_1_33: Ptr = byteArray([0xd7, 0xa4, 0xd7, 0x90, 0xd7, 0xa8, 0xd7, 0xb1, 0xd7, 0xa1], 10);
export const s_1_34: Ptr = byteArray([0xd7, 0xa4, 0xd7, 0x95, 0xd7, 0xa0, 0xd7, 0x90, 0xd7, 0xa0, 0xd7, 0x93, 0xd7, 0xa2, 0xd7, 0xa8], 16);
export const s_1_35: Ptr = byteArray([0xd7, 0xa6, 0xd7, 0x95], 4);
export const s_1_36: Ptr = byteArray([0xd7, 0xa6, 0xd7, 0x95, 0xd7, 0x96, 0xd7, 0x90, 0xd7, 0x9e, 0xd7, 0xa2, 0xd7, 0xa0], 14);
export const s_1_37: Ptr = byteArray([0xd7, 0xa6, 0xd7, 0x95, 0xd7, 0xa0, 0xd7, 0xb1, 0xd7, 0xa4], 10);
export const s_1_38: Ptr = byteArray([0xd7, 0xa6, 0xd7, 0x95, 0xd7, 0xa8, 0xd7, 0x99, 0xd7, 0xa7], 10);
export const s_1_39: Ptr = byteArray([0xd7, 0xa6, 0xd7, 0xa2], 4);
export const a_1: among[] = structArray(among, 40, [{ s_size: 10, s: s_1_0, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_1, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_2, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_3, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_4, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_1_5, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_1_6, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_7, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_8, substring_i: -1, result: 1, function: 0 }, { s_size: 14, s: s_1_9, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_1_10, substring_i: -3, result: 1, function: 0 }, { s_size: 4, s: s_1_11, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_12, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_1_13, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_14, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_15, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_1_16, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_1_17, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_18, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_19, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_20, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_21, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_22, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_23, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_24, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_25, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_26, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_1_27, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_28, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_29, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_30, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_1_31, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_1_32, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_1_33, substring_i: -2, result: 1, function: 0 }, { s_size: 16, s: s_1_34, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_35, substring_i: 0, result: 1, function: 0 }, { s_size: 14, s: s_1_36, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_1_37, substring_i: -2, result: 1, function: 0 }, { s_size: 10, s: s_1_38, substring_i: -3, result: 1, function: 0 }, { s_size: 4, s: s_1_39, substring_i: 0, result: 1, function: 0 }]);
export const s_2_0: Ptr = byteArray([0xd7, 0x93, 0xd7, 0x96, 0xd7, 0xa9], 6);
export const s_2_1: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0x98, 0xd7, 0xa8], 6);
export const s_2_2: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0x98, 0xd7, 0xa9], 6);
export const s_2_3: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0xa4, 0xd7, 0xa8], 6);
export const a_2: among[] = structArray(among, 4, [{ s_size: 6, s: s_2_0, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_2_1, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_2_2, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_2_3, substring_i: 0, result: -1, function: 0 }]);
export const s_3_0: Ptr = byteArray([0xd7, 0xa7, 0xd7, 0x9c, 0xd7, 0x99, 0xd7, 0x91], 8);
export const s_3_1: Ptr = byteArray([0xd7, 0xa8, 0xd7, 0x99, 0xd7, 0x91], 6);
export const s_3_2: Ptr = byteArray([0xd7, 0x98, 0xd7, 0xa8, 0xd7, 0x99, 0xd7, 0x91], 8);
export const s_3_3: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0xa8, 0xd7, 0x99, 0xd7, 0x91], 8);
export const s_3_4: Ptr = byteArray([0xd7, 0x94, 0xd7, 0xb1, 0xd7, 0x91], 6);
export const s_3_5: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0xb0, 0xd7, 0x99, 0xd7, 0x92], 8);
export const s_3_6: Ptr = byteArray([0xd7, 0x92, 0xd7, 0x90, 0xd7, 0xa0, 0xd7, 0x92], 8);
export const s_3_7: Ptr = byteArray([0xd7, 0x96, 0xd7, 0x95, 0xd7, 0xa0, 0xd7, 0x92], 8);
export const s_3_8: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0x9c, 0xd7, 0x95, 0xd7, 0xa0, 0xd7, 0x92], 10);
export const s_3_9: Ptr = byteArray([0xd7, 0xa6, 0xd7, 0xb0, 0xd7, 0x95, 0xd7, 0xa0, 0xd7, 0x92], 10);
export const s_3_10: Ptr = byteArray([0xd7, 0x91, 0xd7, 0xb1, 0xd7, 0x92], 6);
export const s_3_11: Ptr = byteArray([0xd7, 0x91, 0xd7, 0x95, 0xd7, 0xa0, 0xd7, 0x93], 8);
export const s_3_12: Ptr = byteArray([0xd7, 0xb0, 0xd7, 0x99, 0xd7, 0x96], 6);
export const s_3_13: Ptr = byteArray([0xd7, 0x91, 0xd7, 0x99, 0xd7, 0x98], 6);
export const s_3_14: Ptr = byteArray([0xd7, 0x9c, 0xd7, 0x99, 0xd7, 0x98], 6);
export const s_3_15: Ptr = byteArray([0xd7, 0x9e, 0xd7, 0x99, 0xd7, 0x98], 6);
export const s_3_16: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0xa0, 0xd7, 0x99, 0xd7, 0x98], 8);
export const s_3_17: Ptr = byteArray([0xd7, 0xa0, 0xd7, 0x95, 0xd7, 0x9e], 6);
export const s_3_18: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0x98, 0xd7, 0x90, 0xd7, 0xa0], 8);
export const s_3_19: Ptr = byteArray([0xd7, 0x91, 0xd7, 0x99, 0xd7, 0xa1], 6);
export const s_3_20: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0x9e, 0xd7, 0x99, 0xd7, 0xa1], 8);
export const s_3_21: Ptr = byteArray([0xd7, 0xa8, 0xd7, 0x99, 0xd7, 0xa1], 6);
export const s_3_22: Ptr = byteArray([0xd7, 0x98, 0xd7, 0xa8, 0xd7, 0x95, 0xd7, 0xa0, 0xd7, 0xa7], 10);
export const s_3_23: Ptr = byteArray([0xd7, 0xa4, 0xd7, 0x90, 0xd7, 0xa8, 0xd7, 0x9c, 0xd7, 0xb1, 0xd7, 0xa8], 12);
export const s_3_24: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0xb0, 0xd7, 0xb1, 0xd7, 0xa8], 8);
export const s_3_25: Ptr = byteArray([0xd7, 0xb0, 0xd7, 0x95, 0xd7, 0x98, 0xd7, 0xa9], 8);
export const a_3: among[] = structArray(among, 26, [{ s_size: 8, s: s_3_0, substring_i: 0, result: 9, function: 0 }, { s_size: 6, s: s_3_1, substring_i: 0, result: 10, function: 0 }, { s_size: 8, s: s_3_2, substring_i: -1, result: 7, function: 0 }, { s_size: 8, s: s_3_3, substring_i: -2, result: 15, function: 0 }, { s_size: 6, s: s_3_4, substring_i: 0, result: 23, function: 0 }, { s_size: 8, s: s_3_5, substring_i: 0, result: 12, function: 0 }, { s_size: 8, s: s_3_6, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_3_7, substring_i: 0, result: 18, function: 0 }, { s_size: 10, s: s_3_8, substring_i: 0, result: 21, function: 0 }, { s_size: 10, s: s_3_9, substring_i: 0, result: 20, function: 0 }, { s_size: 6, s: s_3_10, substring_i: 0, result: 22, function: 0 }, { s_size: 8, s: s_3_11, substring_i: 0, result: 16, function: 0 }, { s_size: 6, s: s_3_12, substring_i: 0, result: 6, function: 0 }, { s_size: 6, s: s_3_13, substring_i: 0, result: 4, function: 0 }, { s_size: 6, s: s_3_14, substring_i: 0, result: 8, function: 0 }, { s_size: 6, s: s_3_15, substring_i: 0, result: 3, function: 0 }, { s_size: 8, s: s_3_16, substring_i: 0, result: 14, function: 0 }, { s_size: 6, s: s_3_17, substring_i: 0, result: 2, function: 0 }, { s_size: 8, s: s_3_18, substring_i: 0, result: 25, function: 0 }, { s_size: 6, s: s_3_19, substring_i: 0, result: 5, function: 0 }, { s_size: 8, s: s_3_20, substring_i: 0, result: 13, function: 0 }, { s_size: 6, s: s_3_21, substring_i: 0, result: 11, function: 0 }, { s_size: 10, s: s_3_22, substring_i: 0, result: 19, function: 0 }, { s_size: 12, s: s_3_23, substring_i: 0, result: 24, function: 0 }, { s_size: 8, s: s_3_24, substring_i: 0, result: 26, function: 0 }, { s_size: 8, s: s_3_25, substring_i: 0, result: 17, function: 0 }]);
export const s_4_0: Ptr = byteArray([0xd7, 0x95, 0xd7, 0xa0, 0xd7, 0x92], 6);
export const s_4_1: Ptr = byteArray([0xd7, 0xa1, 0xd7, 0x98, 0xd7, 0x95], 6);
export const s_4_2: Ptr = byteArray([0xd7, 0x98], 2);
export const s_4_3: Ptr = byteArray([0xd7, 0x91, 0xd7, 0xa8, 0xd7, 0x90, 0xd7, 0x9b, 0xd7, 0x98], 10);
export const s_4_4: Ptr = byteArray([0xd7, 0xa1, 0xd7, 0x98], 4);
export const s_4_5: Ptr = byteArray([0xd7, 0x99, 0xd7, 0xa1, 0xd7, 0x98], 6);
export const s_4_6: Ptr = byteArray([0xd7, 0xa2, 0xd7, 0x98], 4);
export const s_4_7: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0x90, 0xd7, 0xa4, 0xd7, 0x98], 8);
export const s_4_8: Ptr = byteArray([0xd7, 0x94, 0xd7, 0xb2, 0xd7, 0x98], 6);
export const s_4_9: Ptr = byteArray([0xd7, 0xa7, 0xd7, 0xb2, 0xd7, 0x98], 6);
export const s_4_10: Ptr = byteArray([0xd7, 0x99, 0xd7, 0xa7, 0xd7, 0xb2, 0xd7, 0x98], 8);
export const s_4_11: Ptr = byteArray([0xd7, 0x9c, 0xd7, 0xa2, 0xd7, 0x9b], 6);
export const s_4_12: Ptr = byteArray([0xd7, 0xa2, 0xd7, 0x9c, 0xd7, 0xa2, 0xd7, 0x9b], 8);
export const s_4_13: Ptr = byteArray([0xd7, 0x99, 0xd7, 0x96, 0xd7, 0x9e], 6);
export const s_4_14: Ptr = byteArray([0xd7, 0x99, 0xd7, 0x9e], 4);
export const s_4_15: Ptr = byteArray([0xd7, 0xa2, 0xd7, 0x9e], 4);
export const s_4_16: Ptr = byteArray([0xd7, 0xa2, 0xd7, 0xa0, 0xd7, 0xa2, 0xd7, 0x9e], 8);
export const s_4_17: Ptr = byteArray([0xd7, 0x98, 0xd7, 0xa2, 0xd7, 0xa0, 0xd7, 0xa2, 0xd7, 0x9e], 10);
export const s_4_18: Ptr = byteArray([0xd7, 0xa0], 2);
export const s_4_19: Ptr = byteArray([0xd7, 0xa7, 0xd7, 0x9c, 0xd7, 0x99, 0xd7, 0x91, 0xd7, 0xa0], 10);
export const s_4_20: Ptr = byteArray([0xd7, 0xa8, 0xd7, 0x99, 0xd7, 0x91, 0xd7, 0xa0], 8);
export const s_4_21: Ptr = byteArray([0xd7, 0x98, 0xd7, 0xa8, 0xd7, 0x99, 0xd7, 0x91, 0xd7, 0xa0], 10);
export const s_4_22: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0xa8, 0xd7, 0x99, 0xd7, 0x91, 0xd7, 0xa0], 10);
export const s_4_23: Ptr = byteArray([0xd7, 0x94, 0xd7, 0xb1, 0xd7, 0x91, 0xd7, 0xa0], 8);
export const s_4_24: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0xb0, 0xd7, 0x99, 0xd7, 0x92, 0xd7, 0xa0], 10);
export const s_4_25: Ptr = byteArray([0xd7, 0x96, 0xd7, 0x95, 0xd7, 0xa0, 0xd7, 0x92, 0xd7, 0xa0], 10);
export const s_4_26: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0x9c, 0xd7, 0x95, 0xd7, 0xa0, 0xd7, 0x92, 0xd7, 0xa0], 12);
export const s_4_27: Ptr = byteArray([0xd7, 0xa6, 0xd7, 0xb0, 0xd7, 0x95, 0xd7, 0xa0, 0xd7, 0x92, 0xd7, 0xa0], 12);
export const s_4_28: Ptr = byteArray([0xd7, 0x91, 0xd7, 0xb1, 0xd7, 0x92, 0xd7, 0xa0], 8);
export const s_4_29: Ptr = byteArray([0xd7, 0x91, 0xd7, 0x95, 0xd7, 0xa0, 0xd7, 0x93, 0xd7, 0xa0], 10);
export const s_4_30: Ptr = byteArray([0xd7, 0xb0, 0xd7, 0x99, 0xd7, 0x96, 0xd7, 0xa0], 8);
export const s_4_31: Ptr = byteArray([0xd7, 0x98, 0xd7, 0xa0], 4);
export const s_4_32: Ptr = byteArray([71 /* 'G' */, 69 /* 'E' */, 0xd7, 0x91, 0xd7, 0x99, 0xd7, 0x98, 0xd7, 0xa0], 10);
export const s_4_33: Ptr = byteArray([71 /* 'G' */, 69 /* 'E' */, 0xd7, 0x9c, 0xd7, 0x99, 0xd7, 0x98, 0xd7, 0xa0], 10);
export const s_4_34: Ptr = byteArray([71 /* 'G' */, 69 /* 'E' */, 0xd7, 0x9e, 0xd7, 0x99, 0xd7, 0x98, 0xd7, 0xa0], 10);
export const s_4_35: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0xa0, 0xd7, 0x99, 0xd7, 0x98, 0xd7, 0xa0], 10);
export const s_4_36: Ptr = byteArray([0xd7, 0xa1, 0xd7, 0x98, 0xd7, 0xa0], 6);
export const s_4_37: Ptr = byteArray([0xd7, 0x99, 0xd7, 0xa1, 0xd7, 0x98, 0xd7, 0xa0], 8);
export const s_4_38: Ptr = byteArray([0xd7, 0xa2, 0xd7, 0x98, 0xd7, 0xa0], 6);
export const s_4_39: Ptr = byteArray([71 /* 'G' */, 69 /* 'E' */, 0xd7, 0x91, 0xd7, 0x99, 0xd7, 0xa1, 0xd7, 0xa0], 10);
export const s_4_40: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0x9e, 0xd7, 0x99, 0xd7, 0xa1, 0xd7, 0xa0], 10);
export const s_4_41: Ptr = byteArray([71 /* 'G' */, 69 /* 'E' */, 0xd7, 0xa8, 0xd7, 0x99, 0xd7, 0xa1, 0xd7, 0xa0], 10);
export const s_4_42: Ptr = byteArray([0xd7, 0xa2, 0xd7, 0xa0], 4);
export const s_4_43: Ptr = byteArray([0xd7, 0x92, 0xd7, 0x90, 0xd7, 0xa0, 0xd7, 0x92, 0xd7, 0xa2, 0xd7, 0xa0], 12);
export const s_4_44: Ptr = byteArray([0xd7, 0xa2, 0xd7, 0x9c, 0xd7, 0xa2, 0xd7, 0xa0], 8);
export const s_4_45: Ptr = byteArray([0xd7, 0xa0, 0xd7, 0x95, 0xd7, 0x9e, 0xd7, 0xa2, 0xd7, 0xa0], 10);
export const s_4_46: Ptr = byteArray([0xd7, 0x99, 0xd7, 0x96, 0xd7, 0x9e, 0xd7, 0xa2, 0xd7, 0xa0], 10);
export const s_4_47: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0x98, 0xd7, 0x90, 0xd7, 0xa0, 0xd7, 0xa2, 0xd7, 0xa0], 12);
export const s_4_48: Ptr = byteArray([0xd7, 0x98, 0xd7, 0xa8, 0xd7, 0x95, 0xd7, 0xa0, 0xd7, 0xa7, 0xd7, 0xa0], 12);
export const s_4_49: Ptr = byteArray([0xd7, 0xa4, 0xd7, 0x90, 0xd7, 0xa8, 0xd7, 0x9c, 0xd7, 0xb1, 0xd7, 0xa8, 0xd7, 0xa0], 14);
export const s_4_50: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0xb0, 0xd7, 0xb1, 0xd7, 0xa8, 0xd7, 0xa0], 10);
export const s_4_51: Ptr = byteArray([0xd7, 0xb0, 0xd7, 0x95, 0xd7, 0x98, 0xd7, 0xa9, 0xd7, 0xa0], 10);
export const s_4_52: Ptr = byteArray([0xd7, 0x92, 0xd7, 0xb2, 0xd7, 0xa0], 6);
export const s_4_53: Ptr = byteArray([0xd7, 0xa1], 2);
export const s_4_54: Ptr = byteArray([0xd7, 0x98, 0xd7, 0xa1], 4);
export const s_4_55: Ptr = byteArray([0xd7, 0xa2, 0xd7, 0x98, 0xd7, 0xa1], 6);
export const s_4_56: Ptr = byteArray([0xd7, 0xa0, 0xd7, 0xa1], 4);
export const s_4_57: Ptr = byteArray([0xd7, 0x98, 0xd7, 0xa0, 0xd7, 0xa1], 6);
export const s_4_58: Ptr = byteArray([0xd7, 0xa2, 0xd7, 0xa0, 0xd7, 0xa1], 6);
export const s_4_59: Ptr = byteArray([0xd7, 0xa2, 0xd7, 0xa1], 4);
export const s_4_60: Ptr = byteArray([0xd7, 0x99, 0xd7, 0xa2, 0xd7, 0xa1], 6);
export const s_4_61: Ptr = byteArray([0xd7, 0xa2, 0xd7, 0x9c, 0xd7, 0xa2, 0xd7, 0xa1], 8);
export const s_4_62: Ptr = byteArray([0xd7, 0xa2, 0xd7, 0xa8, 0xd7, 0xa1], 6);
export const s_4_63: Ptr = byteArray([0xd7, 0xa2, 0xd7, 0xa0, 0xd7, 0xa2, 0xd7, 0xa8, 0xd7, 0xa1], 10);
export const s_4_64: Ptr = byteArray([0xd7, 0xa2], 2);
export const s_4_65: Ptr = byteArray([0xd7, 0x98, 0xd7, 0xa2], 4);
export const s_4_66: Ptr = byteArray([0xd7, 0xa1, 0xd7, 0x98, 0xd7, 0xa2], 6);
export const s_4_67: Ptr = byteArray([0xd7, 0xa2, 0xd7, 0x98, 0xd7, 0xa2], 6);
export const s_4_68: Ptr = byteArray([0xd7, 0x99, 0xd7, 0xa2], 4);
export const s_4_69: Ptr = byteArray([0xd7, 0xa2, 0xd7, 0x9c, 0xd7, 0xa2], 6);
export const s_4_70: Ptr = byteArray([0xd7, 0xa2, 0xd7, 0xa0, 0xd7, 0xa2], 6);
export const s_4_71: Ptr = byteArray([0xd7, 0x98, 0xd7, 0xa2, 0xd7, 0xa0, 0xd7, 0xa2], 8);
export const s_4_72: Ptr = byteArray([0xd7, 0xa2, 0xd7, 0xa8], 4);
export const s_4_73: Ptr = byteArray([0xd7, 0x98, 0xd7, 0xa2, 0xd7, 0xa8], 6);
export const s_4_74: Ptr = byteArray([0xd7, 0xa1, 0xd7, 0x98, 0xd7, 0xa2, 0xd7, 0xa8], 8);
export const s_4_75: Ptr = byteArray([0xd7, 0xa2, 0xd7, 0x98, 0xd7, 0xa2, 0xd7, 0xa8], 8);
export const s_4_76: Ptr = byteArray([0xd7, 0xa2, 0xd7, 0xa0, 0xd7, 0xa2, 0xd7, 0xa8], 8);
export const s_4_77: Ptr = byteArray([0xd7, 0x98, 0xd7, 0xa2, 0xd7, 0xa0, 0xd7, 0xa2, 0xd7, 0xa8], 10);
export const s_4_78: Ptr = byteArray([0xd7, 0x95, 0xd7, 0xaa], 4);
export const a_4: among[] = structArray(among, 79, [{ s_size: 6, s: s_4_0, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_4_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_2, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_4_3, substring_i: -1, result: 31, function: 0 }, { s_size: 4, s: s_4_4, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_4_5, substring_i: -1, result: 33, function: 0 }, { s_size: 4, s: s_4_6, substring_i: -4, result: 1, function: 0 }, { s_size: 8, s: s_4_7, substring_i: -5, result: 1, function: 0 }, { s_size: 6, s: s_4_8, substring_i: -6, result: 1, function: 0 }, { s_size: 6, s: s_4_9, substring_i: -7, result: 1, function: 0 }, { s_size: 8, s: s_4_10, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_4_11, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_4_12, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_4_13, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_14, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_15, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_4_16, substring_i: -1, result: 3, function: 0 }, { s_size: 10, s: s_4_17, substring_i: -1, result: 4, function: 0 }, { s_size: 2, s: s_4_18, substring_i: 0, result: 1, function: 0 }, { s_size: 10, s: s_4_19, substring_i: -1, result: 14, function: 0 }, { s_size: 8, s: s_4_20, substring_i: -2, result: 15, function: 0 }, { s_size: 10, s: s_4_21, substring_i: -1, result: 12, function: 0 }, { s_size: 10, s: s_4_22, substring_i: -2, result: 7, function: 0 }, { s_size: 8, s: s_4_23, substring_i: -5, result: 27, function: 0 }, { s_size: 10, s: s_4_24, substring_i: -6, result: 17, function: 0 }, { s_size: 10, s: s_4_25, substring_i: -7, result: 22, function: 0 }, { s_size: 12, s: s_4_26, substring_i: -8, result: 25, function: 0 }, { s_size: 12, s: s_4_27, substring_i: -9, result: 24, function: 0 }, { s_size: 8, s: s_4_28, substring_i: -10, result: 26, function: 0 }, { s_size: 10, s: s_4_29, substring_i: -11, result: 20, function: 0 }, { s_size: 8, s: s_4_30, substring_i: -12, result: 11, function: 0 }, { s_size: 4, s: s_4_31, substring_i: -13, result: 4, function: 0 }, { s_size: 10, s: s_4_32, substring_i: -1, result: 9, function: 0 }, { s_size: 10, s: s_4_33, substring_i: -2, result: 13, function: 0 }, { s_size: 10, s: s_4_34, substring_i: -3, result: 8, function: 0 }, { s_size: 10, s: s_4_35, substring_i: -4, result: 19, function: 0 }, { s_size: 6, s: s_4_36, substring_i: -5, result: 1, function: 0 }, { s_size: 8, s: s_4_37, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_4_38, substring_i: -7, result: 1, function: 0 }, { s_size: 10, s: s_4_39, substring_i: -21, result: 10, function: 0 }, { s_size: 10, s: s_4_40, substring_i: -22, result: 18, function: 0 }, { s_size: 10, s: s_4_41, substring_i: -23, result: 16, function: 0 }, { s_size: 4, s: s_4_42, substring_i: -24, result: 1, function: 0 }, { s_size: 12, s: s_4_43, substring_i: -1, result: 5, function: 0 }, { s_size: 8, s: s_4_44, substring_i: -2, result: 1, function: 0 }, { s_size: 10, s: s_4_45, substring_i: -3, result: 6, function: 0 }, { s_size: 10, s: s_4_46, substring_i: -4, result: 1, function: 0 }, { s_size: 12, s: s_4_47, substring_i: -5, result: 29, function: 0 }, { s_size: 12, s: s_4_48, substring_i: -30, result: 23, function: 0 }, { s_size: 14, s: s_4_49, substring_i: -31, result: 28, function: 0 }, { s_size: 10, s: s_4_50, substring_i: -32, result: 30, function: 0 }, { s_size: 10, s: s_4_51, substring_i: -33, result: 21, function: 0 }, { s_size: 6, s: s_4_52, substring_i: -34, result: 5, function: 0 }, { s_size: 2, s: s_4_53, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_54, substring_i: -1, result: 4, function: 0 }, { s_size: 6, s: s_4_55, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_4_56, substring_i: -3, result: 1, function: 0 }, { s_size: 6, s: s_4_57, substring_i: -1, result: 4, function: 0 }, { s_size: 6, s: s_4_58, substring_i: -2, result: 3, function: 0 }, { s_size: 4, s: s_4_59, substring_i: -6, result: 1, function: 0 }, { s_size: 6, s: s_4_60, substring_i: -1, result: 2, function: 0 }, { s_size: 8, s: s_4_61, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_4_62, substring_i: -9, result: 1, function: 0 }, { s_size: 10, s: s_4_63, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_4_64, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_65, substring_i: -1, result: 4, function: 0 }, { s_size: 6, s: s_4_66, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_4_67, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_4_68, substring_i: -4, result: -1, function: 0 }, { s_size: 6, s: s_4_69, substring_i: -5, result: 1, function: 0 }, { s_size: 6, s: s_4_70, substring_i: -6, result: 3, function: 0 }, { s_size: 8, s: s_4_71, substring_i: -1, result: 4, function: 0 }, { s_size: 4, s: s_4_72, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_4_73, substring_i: -1, result: 4, function: 0 }, { s_size: 8, s: s_4_74, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_4_75, substring_i: -2, result: 1, function: 0 }, { s_size: 8, s: s_4_76, substring_i: -4, result: 3, function: 0 }, { s_size: 10, s: s_4_77, substring_i: -1, result: 4, function: 0 }, { s_size: 4, s: s_4_78, substring_i: 0, result: 32, function: 0 }]);
export const s_5_0: Ptr = byteArray([0xd7, 0x95, 0xd7, 0xa0, 0xd7, 0x92], 6);
export const s_5_1: Ptr = byteArray([0xd7, 0xa9, 0xd7, 0x90, 0xd7, 0xa4, 0xd7, 0x98], 8);
export const s_5_2: Ptr = byteArray([0xd7, 0x94, 0xd7, 0xb2, 0xd7, 0x98], 6);
export const s_5_3: Ptr = byteArray([0xd7, 0xa7, 0xd7, 0xb2, 0xd7, 0x98], 6);
export const s_5_4: Ptr = byteArray([0xd7, 0x99, 0xd7, 0xa7, 0xd7, 0xb2, 0xd7, 0x98], 8);
export const s_5_5: Ptr = byteArray([0xd7, 0x9c], 2);
export const a_5: among[] = structArray(among, 6, [{ s_size: 6, s: s_5_0, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_5_1, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_5_2, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_5_3, substring_i: 0, result: 1, function: 0 }, { s_size: 8, s: s_5_4, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_5_5, substring_i: 0, result: 2, function: 0 }]);
export const s_6_0: Ptr = byteArray([0xd7, 0x99, 0xd7, 0x92], 4);
export const s_6_1: Ptr = byteArray([0xd7, 0x99, 0xd7, 0xa7], 4);
export const s_6_2: Ptr = byteArray([0xd7, 0x93, 0xd7, 0x99, 0xd7, 0xa7], 6);
export const s_6_3: Ptr = byteArray([0xd7, 0xa0, 0xd7, 0x93, 0xd7, 0x99, 0xd7, 0xa7], 8);
export const s_6_4: Ptr = byteArray([0xd7, 0xa2, 0xd7, 0xa0, 0xd7, 0x93, 0xd7, 0x99, 0xd7, 0xa7], 10);
export const s_6_5: Ptr = byteArray([0xd7, 0x91, 0xd7, 0x9c, 0xd7, 0x99, 0xd7, 0xa7], 8);
export const s_6_6: Ptr = byteArray([0xd7, 0x92, 0xd7, 0x9c, 0xd7, 0x99, 0xd7, 0xa7], 8);
export const s_6_7: Ptr = byteArray([0xd7, 0xa0, 0xd7, 0x99, 0xd7, 0xa7], 6);
export const s_6_8: Ptr = byteArray([0xd7, 0x99, 0xd7, 0xa9], 4);
export const a_6: among[] = structArray(among, 9, [{ s_size: 4, s: s_6_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_1, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_6_2, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_6_3, substring_i: -1, result: 1, function: 0 }, { s_size: 10, s: s_6_4, substring_i: -1, result: 1, function: 0 }, { s_size: 8, s: s_6_5, substring_i: -4, result: -1, function: 0 }, { s_size: 8, s: s_6_6, substring_i: -5, result: -1, function: 0 }, { s_size: 6, s: s_6_7, substring_i: -6, result: 1, function: 0 }, { s_size: 4, s: s_6_8, substring_i: 0, result: 1, function: 0 }]);
export const g_niked: Ptr = byteArray([255, 155, 6], 3);
export const g_vowel: Ptr = byteArray([33, 2, 4, 0, 6], 5);
export const g_consonant: Ptr = byteArray([239, 254, 253, 131], 4);

export function r_prelude(z: SN_env): number {
  let v_2: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  let v_6: number = 0;
  let v_8: number = 0;
  let v_9: number = 0;
  let among_var: number = 0;
  {
    const v_1: number = z.c;
    while (true) {
      lab1: {
        v_2 = z.c;
        while (true) {
          lab2: {
            v_3 = z.c;
            z.bra = z.c;
            among_var = find_among(z, firstOf(a_0), 8, null);
            if (among_var === 0) {
              break lab2;
            }
            z.ket = z.c;
            switch (among_var) {
              case 1:
                {
                  lab3: {
                    v_4 = z.c;
                    if (eq_s(z, 2, s_0) === 0) {
                      break lab3;
                    }
                    break lab2;
                  }
                  z.c = v_4;
                }
                {
                  const ret: number = slice_from_s(z, 2, s_1);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 2:
                {
                  lab4: {
                    v_5 = z.c;
                    if (eq_s(z, 2, s_2) === 0) {
                      break lab4;
                    }
                    break lab2;
                  }
                  z.c = v_5;
                }
                {
                  const ret: number = slice_from_s(z, 2, s_3);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 3:
                {
                  lab5: {
                    v_6 = z.c;
                    if (eq_s(z, 2, s_4) === 0) {
                      break lab5;
                    }
                    break lab2;
                  }
                  z.c = v_6;
                }
                {
                  const ret: number = slice_from_s(z, 2, s_5);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 4:
                {
                  const ret: number = slice_from_s(z, 2, s_6);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 5:
                {
                  const ret: number = slice_from_s(z, 2, s_7);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 6:
                {
                  const ret: number = slice_from_s(z, 2, s_8);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 7:
                {
                  const ret: number = slice_from_s(z, 2, s_9);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              case 8:
                {
                  const ret: number = slice_from_s(z, 2, s_10);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
            }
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
        continue;
      }
      z.c = v_2;
      break;
    }
    z.c = v_1;
  }
  {
    const v_7: number = z.c;
    while (true) {
      lab7: {
        v_8 = z.c;
        while (true) {
          lab8: {
            v_9 = z.c;
            z.bra = z.c;
            if (in_grouping_U(z, g_niked, 1456, 1474, 0)) {
              break lab8;
            }
            z.ket = z.c;
            {
              const ret: number = slice_del(z);
              if (ret < 0) {
                return ret;
              }
            }
            z.c = v_9;
            break;
          }
          z.c = v_9;
          {
            const ret: number = skip_utf8(z.p, z.c, z.l, 1);
            if (ret < 0) {
              break lab7;
            }
            z.c = ret;
          }
        }
        continue;
      }
      z.c = v_8;
      break;
    }
    z.c = v_7;
  }
  return 1;
}

export function r_mark_regions(z: SN_env): number {
  let i_x: number = 0;
  let v_1: number = 0;
  let v_2: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  let v_7: number = 0;
  let v_10: number = 0;
  let v_11: number = 0;
  lab12: {
    (z as any as SN_local).i_p1 = z.l;
    {
      lab0: {
        v_1 = z.c;
        z.bra = z.c;
        if (eq_s(z, 4, s_11) === 0) {
          z.c = v_1;
          break lab0;
        }
        z.ket = z.c;
        {
          lab1: {
            v_2 = z.c;
            do {
              lab2: {
                v_3 = z.c;
                if (eq_s(z, 4, s_12) === 0) {
                  break lab2;
                }
                break;
              }
              lab3: {
                z.c = v_3;
                if (eq_s(z, 4, s_13) === 0) {
                  break lab3;
                }
                break;
              }
              z.c = v_3;
              if (z.c < z.l) {
                break lab1;
              }
            } while (false);
            {
              z.c = v_1;
              break lab0;
            }
          }
          z.c = v_2;
        }
        {
          const ret: number = slice_from_s(z, 2, s_14);
          if (ret < 0) {
            return ret;
          }
        }
      }
    }
    {
      lab4: {
        v_4 = z.c;
        if (find_among(z, firstOf(a_1), 40, null) === 0) {
          z.c = v_4;
          break lab4;
        }
        do {
          lab5: {
            v_5 = z.c;
            {
              const v_6: number = z.c;
              do {
                lab6: {
                  v_7 = z.c;
                  if (eq_s(z, 8, s_15) === 0) {
                    break lab6;
                  }
                  break;
                }
                lab7: {
                  z.c = v_7;
                  if (eq_s(z, 8, s_16) === 0) {
                    break lab7;
                  }
                  break;
                }
                z.c = v_7;
                if (eq_s(z, 8, s_17) === 0) {
                  break lab5;
                }
              } while (false);
              if (z.c < z.l) {
                break lab5;
              }
              z.c = v_6;
            }
            break;
          }
          lab8: {
            z.c = v_5;
            {
              const v_8: number = z.c;
              if (eq_s(z, 8, s_18) === 0) {
                break lab8;
              }
              z.c = v_8;
            }
            break;
          }
          lab9: {
            z.c = v_5;
            z.bra = z.c;
            if (eq_s(z, 4, s_19) === 0) {
              break lab9;
            }
            z.ket = z.c;
            {
              const ret: number = slice_from_s(z, 2, s_20);
              if (ret < 0) {
                return ret;
              }
            }
            break;
          }
          z.c = v_5;
          z.bra = z.c;
          if (eq_s(z, 4, s_21) === 0) {
            z.c = v_4;
            break lab4;
          }
          z.ket = z.c;
          {
            const ret: number = slice_from_s(z, 3, s_22);
            if (ret < 0) {
              return ret;
            }
          }
        } while (false);
      }
    }
    {
      const v_9: number = z.c;
      {
        const ret: number = skip_utf8(z.p, z.c, z.l, 3);
        if (ret < 0) {
          return 0;
        }
        z.c = ret;
      }
      i_x = z.c;
      z.c = v_9;
    }
    {
      lab10: {
        v_10 = z.c;
        if (z.c + 5 >= z.l || z.p.$u8(z.c + 5) !== 169 && z.p.$u8(z.c + 5) !== 168) {
          z.c = v_10;
          break lab10;
        }
        if (find_among(z, firstOf(a_2), 4, null) === 0) {
          z.c = v_10;
          break lab10;
        }
      }
    }
    {
      lab11: {
        v_11 = z.c;
        if (in_grouping_U(z, g_consonant, 1489, 1520, 0)) {
          break lab11;
        }
        if (in_grouping_U(z, g_consonant, 1489, 1520, 0)) {
          break lab11;
        }
        if (in_grouping_U(z, g_consonant, 1489, 1520, 0)) {
          break lab11;
        }
        (z as any as SN_local).i_p1 = z.c;
        return 0;
      }
      z.c = v_11;
    }
    {
      const ret: number = out_grouping_U(z, g_vowel, 1488, 1522, 1);
      if (ret < 0) {
        return 0;
      }
      z.c += ret;
    }
    if (in_grouping_U(z, g_vowel, 1488, 1522, 1) < 0) {
      return 0;
    }
    (z as any as SN_local).i_p1 = z.c;
    if ((z as any as SN_local).i_p1 >= i_x) {
      break lab12;
    }
    (z as any as SN_local).i_p1 = i_x;
  }
  return 1;
}

export function r_R1(z: SN_env): number {
  return +((z as any as SN_local).i_p1 <= z.c);
}

export function r_R1plus3(z: SN_env): number {
  return +((z as any as SN_local).i_p1 <= z.c + 6);
}

export function r_standard_suffix(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  let v_6: number = 0;
  let v_7: number = 0;
  let v_8: number = 0;
  let v_10: number = 0;
  let v_11: number = 0;
  let v_12: number = 0;
  let among_var: number = 0;
  {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      among_var = find_among_b(z, firstOf(a_4), 79, null);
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
            const ret: number = slice_del(z);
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
            const ret: number = slice_from_s(z, 4, s_23);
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
          z.ket = z.c;
          among_var = find_among_b(z, firstOf(a_3), 26, null);
          if (among_var === 0) {
            break lab0;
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
                const ret: number = slice_from_s(z, 6, s_27);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            case 5:
              {
                const ret: number = slice_from_s(z, 6, s_28);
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
                const ret: number = slice_from_s(z, 8, s_30);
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
                const ret: number = slice_from_s(z, 8, s_32);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            case 10:
              {
                const ret: number = slice_from_s(z, 6, s_33);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            case 11:
              {
                const ret: number = slice_from_s(z, 6, s_34);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            case 12:
              {
                const ret: number = slice_from_s(z, 8, s_35);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            case 13:
              {
                const ret: number = slice_from_s(z, 8, s_36);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            case 14:
              {
                const ret: number = slice_from_s(z, 8, s_37);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            case 15:
              {
                const ret: number = slice_from_s(z, 8, s_38);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            case 16:
              {
                const ret: number = slice_from_s(z, 8, s_39);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            case 17:
              {
                const ret: number = slice_from_s(z, 8, s_40);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            case 18:
              {
                const ret: number = slice_from_s(z, 8, s_41);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            case 19:
              {
                const ret: number = slice_from_s(z, 10, s_42);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            case 20:
              {
                const ret: number = slice_from_s(z, 10, s_43);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            case 21:
              {
                const ret: number = slice_from_s(z, 10, s_44);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            case 22:
              {
                const ret: number = slice_from_s(z, 6, s_45);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            case 23:
              {
                const ret: number = slice_from_s(z, 6, s_46);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            case 24:
              {
                const ret: number = slice_from_s(z, 12, s_47);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            case 25:
              {
                const ret: number = slice_from_s(z, 6, s_48);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            case 26:
              {
                const ret: number = slice_from_s(z, 8, s_49);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
          }
          break;
        case 4:
          do {
            lab1: {
              v_2 = z.l - z.c;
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
                const ret: number = slice_del(z);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            }
            z.c = z.l - v_2;
            {
              const ret: number = slice_from_s(z, 2, s_50);
              if (ret < 0) {
                return ret;
              }
            }
          } while (false);
          z.ket = z.c;
          if (eq_s_b(z, 8, s_51) === 0) {
            break lab0;
          }
          {
            lab2: {
              v_3 = z.l - z.c;
              if (eq_s_b(z, 4, s_52) === 0) {
                z.c = z.l - v_3;
                break lab2;
              }
            }
          }
          z.bra = z.c;
          {
            const ret: number = slice_from_s(z, 10, s_53);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 5:
          {
            const ret: number = slice_from_s(z, 4, s_54);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 6:
          {
            const ret: number = slice_from_s(z, 6, s_55);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 7:
          {
            const ret: number = slice_from_s(z, 8, s_56);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 8:
          {
            const ret: number = slice_from_s(z, 6, s_57);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 9:
          {
            const ret: number = slice_from_s(z, 6, s_58);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 10:
          {
            const ret: number = slice_from_s(z, 6, s_59);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 11:
          {
            const ret: number = slice_from_s(z, 6, s_60);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 12:
          {
            const ret: number = slice_from_s(z, 8, s_61);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 13:
          {
            const ret: number = slice_from_s(z, 6, s_62);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 14:
          {
            const ret: number = slice_from_s(z, 8, s_63);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 15:
          {
            const ret: number = slice_from_s(z, 6, s_64);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 16:
          {
            const ret: number = slice_from_s(z, 6, s_65);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 17:
          {
            const ret: number = slice_from_s(z, 8, s_66);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 18:
          {
            const ret: number = slice_from_s(z, 8, s_67);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 19:
          {
            const ret: number = slice_from_s(z, 8, s_68);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 20:
          {
            const ret: number = slice_from_s(z, 8, s_69);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 21:
          {
            const ret: number = slice_from_s(z, 8, s_70);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 22:
          {
            const ret: number = slice_from_s(z, 8, s_71);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 23:
          {
            const ret: number = slice_from_s(z, 10, s_72);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 24:
          {
            const ret: number = slice_from_s(z, 10, s_73);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 25:
          {
            const ret: number = slice_from_s(z, 10, s_74);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 26:
          {
            const ret: number = slice_from_s(z, 6, s_75);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 27:
          {
            const ret: number = slice_from_s(z, 6, s_76);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 28:
          {
            const ret: number = slice_from_s(z, 12, s_77);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 29:
          {
            const ret: number = slice_from_s(z, 6, s_78);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 30:
          {
            const ret: number = slice_from_s(z, 8, s_79);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 31:
          {
            const ret: number = slice_from_s(z, 10, s_80);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 32:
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
            const ret: number = slice_from_s(z, 2, s_81);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 33:
          do {
            lab3: {
              v_4 = z.l - z.c;
              do {
                lab4: {
                  v_5 = z.l - z.c;
                  if (eq_s_b(z, 2, s_82) === 0) {
                    break lab4;
                  }
                  break;
                }
                z.c = z.l - v_5;
                if (eq_s_b(z, 2, s_83) === 0) {
                  break lab3;
                }
              } while (false);
              {
                lab5: {
                  v_6 = z.l - z.c;
                  {
                    const ret: number = r_R1plus3(z);
                    if (ret === 0) {
                      z.c = z.l - v_6;
                      break lab5;
                    }
                    if (ret < 0) {
                      return ret;
                    }
                  }
                  {
                    const ret: number = slice_from_s(z, 4, s_84);
                    if (ret < 0) {
                      return ret;
                    }
                  }
                }
              }
              break;
            }
            z.c = z.l - v_4;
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
          } while (false);
          break;
      }
    }
    z.c = z.l - v_1;
  }
  {
    lab6: {
      v_7 = z.l - z.c;
      z.ket = z.c;
      if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 4 || (285474816 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
        break lab6;
      }
      among_var = find_among_b(z, firstOf(a_5), 6, null);
      if (among_var === 0) {
        break lab6;
      }
      z.bra = z.c;
      switch (among_var) {
        case 1:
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
        case 2:
          {
            const ret: number = r_R1(z);
            if (ret === 0) {
              break lab6;
            }
            if (ret < 0) {
              return ret;
            }
          }
          if (in_grouping_b_U(z, g_consonant, 1489, 1520, 0)) {
            break lab6;
          }
          {
            const ret: number = slice_del(z);
            if (ret < 0) {
              return ret;
            }
          }
          break;
      }
    }
    z.c = z.l - v_7;
  }
  {
    lab7: {
      v_8 = z.l - z.c;
      z.ket = z.c;
      among_var = find_among_b(z, firstOf(a_6), 9, null);
      if (among_var === 0) {
        break lab7;
      }
      z.bra = z.c;
      switch (among_var) {
        case 1:
          {
            const ret: number = r_R1(z);
            if (ret === 0) {
              break lab7;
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
    }
    z.c = z.l - v_8;
  }
  {
    const v_9: number = z.l - z.c;
    while (true) {
      lab9: {
        v_10 = z.l - z.c;
        while (true) {
          lab10: {
            v_11 = z.l - z.c;
            z.ket = z.c;
            do {
              lab11: {
                v_12 = z.l - z.c;
                if (eq_s_b(z, 2, s_85) === 0) {
                  break lab11;
                }
                break;
              }
              z.c = z.l - v_12;
              if (eq_s_b(z, 3, s_86) === 0) {
                break lab10;
              }
            } while (false);
            z.bra = z.c;
            {
              const ret: number = slice_del(z);
              if (ret < 0) {
                return ret;
              }
            }
            z.c = z.l - v_11;
            break;
          }
          z.c = z.l - v_11;
          {
            const ret: number = skip_b_utf8(z.p, z.c, z.lb, 1);
            if (ret < 0) {
              break lab9;
            }
            z.c = ret;
          }
        }
        continue;
      }
      z.c = z.l - v_10;
      break;
    }
    z.c = z.l - v_9;
  }
  return 1;
}

export function yiddish_UTF_8_stem(z: SN_env): number {
  {
    const ret: number = r_prelude(z);
    if (ret < 0) {
      return ret;
    }
  }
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
  z.lb = z.c;
  z.c = z.l;
  {
    const ret: number = r_standard_suffix(z);
    if (ret < 0) {
      return ret;
    }
  }
  z.c = z.lb;
  return 1;
}

export function yiddish_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).i_p1 = 0;
  }
  return z;
}

export function yiddish_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
