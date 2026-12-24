// Generated from nepali.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { eq_s_b, find_among_b, slice_del } from './utilities.ts';
import { SN_env } from '../../../include/snowball/libstemmer/api.ts';
import { among } from '../../../include/snowball/libstemmer/snowball_runtime.ts';
import { Ptr, byteArray, firstOf, structArray } from '../../../runtime/c.ts';

export const s_0: Ptr = byteArray([0xe0, 0xa4, 0x8f], 3);
export const s_1: Ptr = byteArray([0xe0, 0xa5, 0x87], 3);
export const s_2: Ptr = byteArray([0xe0, 0xa4, 0xaf, 0xe0, 0xa5, 0x8c], 6);
export const s_3: Ptr = byteArray([0xe0, 0xa4, 0x9b, 0xe0, 0xa5, 0x8c], 6);
export const s_4: Ptr = byteArray([0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x8c], 6);
export const s_5: Ptr = byteArray([0xe0, 0xa4, 0xa5, 0xe0, 0xa5, 0x87], 6);
export const s_6: Ptr = byteArray([0xe0, 0xa4, 0xa4, 0xe0, 0xa5, 0x8d, 0xe0, 0xa4, 0xb0], 9);
export const s_0_0: Ptr = byteArray([0xe0, 0xa4, 0x95, 0xe0, 0xa5, 0x80], 6);
export const s_0_1: Ptr = byteArray([0xe0, 0xa4, 0xb2, 0xe0, 0xa4, 0xbe, 0xe0, 0xa4, 0x87], 9);
export const s_0_2: Ptr = byteArray([0xe0, 0xa4, 0xb2, 0xe0, 0xa5, 0x87], 6);
export const s_0_3: Ptr = byteArray([0xe0, 0xa4, 0xb2, 0xe0, 0xa4, 0xbe, 0xe0, 0xa4, 0x88], 9);
export const s_0_4: Ptr = byteArray([0xe0, 0xa4, 0x95, 0xe0, 0xa5, 0x88], 6);
export const s_0_5: Ptr = byteArray([0xe0, 0xa4, 0xb8, 0xe0, 0xa4, 0x81, 0xe0, 0xa4, 0x97, 0xe0, 0xa5, 0x88], 12);
export const s_0_6: Ptr = byteArray([0xe0, 0xa4, 0xae, 0xe0, 0xa5, 0x88], 6);
export const s_0_7: Ptr = byteArray([0xe0, 0xa4, 0x95, 0xe0, 0xa5, 0x8b], 6);
export const s_0_8: Ptr = byteArray([0xe0, 0xa4, 0xb8, 0xe0, 0xa4, 0x81, 0xe0, 0xa4, 0x97], 9);
export const s_0_9: Ptr = byteArray([0xe0, 0xa4, 0xb8, 0xe0, 0xa4, 0x82, 0xe0, 0xa4, 0x97], 9);
export const s_0_10: Ptr = byteArray([0xe0, 0xa4, 0xae, 0xe0, 0xa4, 0xbe, 0xe0, 0xa4, 0xb0, 0xe0, 0xa5, 0x8d, 0xe0, 0xa4, 0xab, 0xe0, 0xa4, 0xa4], 18);
export const s_0_11: Ptr = byteArray([0xe0, 0xa4, 0xb0, 0xe0, 0xa4, 0xa4], 6);
export const s_0_12: Ptr = byteArray([0xe0, 0xa4, 0x95, 0xe0, 0xa4, 0xbe], 6);
export const s_0_13: Ptr = byteArray([0xe0, 0xa4, 0xae, 0xe0, 0xa4, 0xbe], 6);
export const s_0_14: Ptr = byteArray([0xe0, 0xa4, 0xa6, 0xe0, 0xa5, 0x8d, 0xe0, 0xa4, 0xb5, 0xe0, 0xa4, 0xbe, 0xe0, 0xa4, 0xb0, 0xe0, 0xa4, 0xbe], 18);
export const s_0_15: Ptr = byteArray([0xe0, 0xa4, 0x95, 0xe0, 0xa4, 0xbf], 6);
export const s_0_16: Ptr = byteArray([0xe0, 0xa4, 0xaa, 0xe0, 0xa4, 0x9b, 0xe0, 0xa4, 0xbf], 9);
export const a_0: among[] = structArray(among, 17, [{ s_size: 6, s: s_0_0, substring_i: 0, result: 2, function: 0 }, { s_size: 9, s: s_0_1, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_0_2, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_0_3, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_0_4, substring_i: 0, result: 2, function: 0 }, { s_size: 12, s: s_0_5, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_0_6, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_0_7, substring_i: 0, result: 2, function: 0 }, { s_size: 9, s: s_0_8, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_0_9, substring_i: 0, result: 1, function: 0 }, { s_size: 18, s: s_0_10, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_0_11, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_0_12, substring_i: 0, result: 2, function: 0 }, { s_size: 6, s: s_0_13, substring_i: 0, result: 1, function: 0 }, { s_size: 18, s: s_0_14, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_0_15, substring_i: 0, result: 2, function: 0 }, { s_size: 9, s: s_0_16, substring_i: 0, result: 1, function: 0 }]);
export const s_1_0: Ptr = byteArray([0xe0, 0xa4, 0x81], 3);
export const s_1_1: Ptr = byteArray([0xe0, 0xa4, 0x82], 3);
export const s_1_2: Ptr = byteArray([0xe0, 0xa5, 0x88], 3);
export const a_1: among[] = structArray(among, 3, [{ s_size: 3, s: s_1_0, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_1, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_2, substring_i: 0, result: 2, function: 0 }]);
export const s_2_0: Ptr = byteArray([0xe0, 0xa5, 0x87, 0xe0, 0xa4, 0x95, 0xe0, 0xa5, 0x80], 9);
export const s_2_1: Ptr = byteArray([0xe0, 0xa4, 0x8f, 0xe0, 0xa4, 0x95, 0xe0, 0xa5, 0x80], 9);
export const s_2_2: Ptr = byteArray([0xe0, 0xa4, 0x87, 0xe0, 0xa4, 0x8f, 0xe0, 0xa4, 0x95, 0xe0, 0xa5, 0x80], 12);
export const s_2_3: Ptr = byteArray([0xe0, 0xa4, 0xbf, 0xe0, 0xa4, 0x8f, 0xe0, 0xa4, 0x95, 0xe0, 0xa5, 0x80], 12);
export const s_2_4: Ptr = byteArray([0xe0, 0xa4, 0xa6, 0xe0, 0xa5, 0x87, 0xe0, 0xa4, 0x96, 0xe0, 0xa5, 0x80], 12);
export const s_2_5: Ptr = byteArray([0xe0, 0xa4, 0xa5, 0xe0, 0xa5, 0x80], 6);
export const s_2_6: Ptr = byteArray([0xe0, 0xa4, 0xa6, 0xe0, 0xa5, 0x80], 6);
export const s_2_7: Ptr = byteArray([0xe0, 0xa4, 0x9b, 0xe0, 0xa5, 0x81], 6);
export const s_2_8: Ptr = byteArray([0xe0, 0xa5, 0x87, 0xe0, 0xa4, 0x9b, 0xe0, 0xa5, 0x81], 9);
export const s_2_9: Ptr = byteArray([0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x87, 0xe0, 0xa4, 0x9b, 0xe0, 0xa5, 0x81], 12);
export const s_2_10: Ptr = byteArray([0xe0, 0xa4, 0x8f, 0xe0, 0xa4, 0x9b, 0xe0, 0xa5, 0x81], 9);
export const s_2_11: Ptr = byteArray([0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x81], 6);
export const s_2_12: Ptr = byteArray([0xe0, 0xa4, 0xb9, 0xe0, 0xa4, 0xb0, 0xe0, 0xa5, 0x81], 9);
export const s_2_13: Ptr = byteArray([0xe0, 0xa4, 0xb9, 0xe0, 0xa4, 0xb0, 0xe0, 0xa5, 0x82], 9);
export const s_2_14: Ptr = byteArray([0xe0, 0xa4, 0x9b, 0xe0, 0xa5, 0x87], 6);
export const s_2_15: Ptr = byteArray([0xe0, 0xa4, 0xa5, 0xe0, 0xa5, 0x87], 6);
export const s_2_16: Ptr = byteArray([0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x87], 6);
export const s_2_17: Ptr = byteArray([0xe0, 0xa5, 0x87, 0xe0, 0xa4, 0x95, 0xe0, 0xa5, 0x88], 9);
export const s_2_18: Ptr = byteArray([0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x87, 0xe0, 0xa4, 0x95, 0xe0, 0xa5, 0x88], 12);
export const s_2_19: Ptr = byteArray([0xe0, 0xa4, 0x8f, 0xe0, 0xa4, 0x95, 0xe0, 0xa5, 0x88], 9);
export const s_2_20: Ptr = byteArray([0xe0, 0xa4, 0xa6, 0xe0, 0xa5, 0x88], 6);
export const s_2_21: Ptr = byteArray([0xe0, 0xa4, 0x87, 0xe0, 0xa4, 0xa6, 0xe0, 0xa5, 0x88], 9);
export const s_2_22: Ptr = byteArray([0xe0, 0xa4, 0xbf, 0xe0, 0xa4, 0xa6, 0xe0, 0xa5, 0x88], 9);
export const s_2_23: Ptr = byteArray([0xe0, 0xa5, 0x87, 0xe0, 0xa4, 0x95, 0xe0, 0xa5, 0x8b], 9);
export const s_2_24: Ptr = byteArray([0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x87, 0xe0, 0xa4, 0x95, 0xe0, 0xa5, 0x8b], 12);
export const s_2_25: Ptr = byteArray([0xe0, 0xa4, 0x8f, 0xe0, 0xa4, 0x95, 0xe0, 0xa5, 0x8b], 9);
export const s_2_26: Ptr = byteArray([0xe0, 0xa4, 0x87, 0xe0, 0xa4, 0x8f, 0xe0, 0xa4, 0x95, 0xe0, 0xa5, 0x8b], 12);
export const s_2_27: Ptr = byteArray([0xe0, 0xa4, 0xbf, 0xe0, 0xa4, 0x8f, 0xe0, 0xa4, 0x95, 0xe0, 0xa5, 0x8b], 12);
export const s_2_28: Ptr = byteArray([0xe0, 0xa4, 0xa6, 0xe0, 0xa5, 0x8b], 6);
export const s_2_29: Ptr = byteArray([0xe0, 0xa4, 0x87, 0xe0, 0xa4, 0xa6, 0xe0, 0xa5, 0x8b], 9);
export const s_2_30: Ptr = byteArray([0xe0, 0xa4, 0xbf, 0xe0, 0xa4, 0xa6, 0xe0, 0xa5, 0x8b], 9);
export const s_2_31: Ptr = byteArray([0xe0, 0xa4, 0xaf, 0xe0, 0xa5, 0x8b], 6);
export const s_2_32: Ptr = byteArray([0xe0, 0xa4, 0x87, 0xe0, 0xa4, 0xaf, 0xe0, 0xa5, 0x8b], 9);
export const s_2_33: Ptr = byteArray([0xe0, 0xa4, 0xa5, 0xe0, 0xa5, 0x8d, 0xe0, 0xa4, 0xaf, 0xe0, 0xa5, 0x8b], 12);
export const s_2_34: Ptr = byteArray([0xe0, 0xa4, 0xad, 0xe0, 0xa4, 0xaf, 0xe0, 0xa5, 0x8b], 9);
export const s_2_35: Ptr = byteArray([0xe0, 0xa4, 0xbf, 0xe0, 0xa4, 0xaf, 0xe0, 0xa5, 0x8b], 9);
export const s_2_36: Ptr = byteArray([0xe0, 0xa4, 0xa5, 0xe0, 0xa4, 0xbf, 0xe0, 0xa4, 0xaf, 0xe0, 0xa5, 0x8b], 12);
export const s_2_37: Ptr = byteArray([0xe0, 0xa4, 0xa6, 0xe0, 0xa4, 0xbf, 0xe0, 0xa4, 0xaf, 0xe0, 0xa5, 0x8b], 12);
export const s_2_38: Ptr = byteArray([0xe0, 0xa4, 0x9b, 0xe0, 0xa5, 0x8c], 6);
export const s_2_39: Ptr = byteArray([0xe0, 0xa4, 0x87, 0xe0, 0xa4, 0x9b, 0xe0, 0xa5, 0x8c], 9);
export const s_2_40: Ptr = byteArray([0xe0, 0xa5, 0x87, 0xe0, 0xa4, 0x9b, 0xe0, 0xa5, 0x8c], 9);
export const s_2_41: Ptr = byteArray([0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x87, 0xe0, 0xa4, 0x9b, 0xe0, 0xa5, 0x8c], 12);
export const s_2_42: Ptr = byteArray([0xe0, 0xa4, 0x8f, 0xe0, 0xa4, 0x9b, 0xe0, 0xa5, 0x8c], 9);
export const s_2_43: Ptr = byteArray([0xe0, 0xa4, 0xbf, 0xe0, 0xa4, 0x9b, 0xe0, 0xa5, 0x8c], 9);
export const s_2_44: Ptr = byteArray([0xe0, 0xa4, 0xaf, 0xe0, 0xa5, 0x8c], 6);
export const s_2_45: Ptr = byteArray([0xe0, 0xa4, 0x9b, 0xe0, 0xa5, 0x8d, 0xe0, 0xa4, 0xaf, 0xe0, 0xa5, 0x8c], 12);
export const s_2_46: Ptr = byteArray([0xe0, 0xa4, 0xa5, 0xe0, 0xa5, 0x8d, 0xe0, 0xa4, 0xaf, 0xe0, 0xa5, 0x8c], 12);
export const s_2_47: Ptr = byteArray([0xe0, 0xa4, 0xa5, 0xe0, 0xa4, 0xbf, 0xe0, 0xa4, 0xaf, 0xe0, 0xa5, 0x8c], 12);
export const s_2_48: Ptr = byteArray([0xe0, 0xa4, 0x9b, 0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x8d], 9);
export const s_2_49: Ptr = byteArray([0xe0, 0xa4, 0x87, 0xe0, 0xa4, 0x9b, 0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x8d], 12);
export const s_2_50: Ptr = byteArray([0xe0, 0xa5, 0x87, 0xe0, 0xa4, 0x9b, 0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x8d], 12);
export const s_2_51: Ptr = byteArray([0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x87, 0xe0, 0xa4, 0x9b, 0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x8d], 15);
export const s_2_52: Ptr = byteArray([0xe0, 0xa4, 0x8f, 0xe0, 0xa4, 0x9b, 0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x8d], 12);
export const s_2_53: Ptr = byteArray([0xe0, 0xa4, 0xbf, 0xe0, 0xa4, 0x9b, 0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x8d], 12);
export const s_2_54: Ptr = byteArray([0xe0, 0xa4, 0xb2, 0xe0, 0xa4, 0xbe, 0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x8d], 12);
export const s_2_55: Ptr = byteArray([0xe0, 0xa4, 0x9b, 0xe0, 0xa4, 0xbf, 0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x8d], 12);
export const s_2_56: Ptr = byteArray([0xe0, 0xa4, 0xa5, 0xe0, 0xa4, 0xbf, 0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x8d], 12);
export const s_2_57: Ptr = byteArray([0xe0, 0xa4, 0xaa, 0xe0, 0xa4, 0xb0, 0xe0, 0xa5, 0x8d], 9);
export const s_2_58: Ptr = byteArray([0xe0, 0xa4, 0x87, 0xe0, 0xa4, 0xb8, 0xe0, 0xa5, 0x8d], 9);
export const s_2_59: Ptr = byteArray([0xe0, 0xa4, 0xa5, 0xe0, 0xa4, 0xbf, 0xe0, 0xa4, 0x87, 0xe0, 0xa4, 0xb8, 0xe0, 0xa5, 0x8d], 15);
export const s_2_60: Ptr = byteArray([0xe0, 0xa4, 0x9b, 0xe0, 0xa5, 0x87, 0xe0, 0xa4, 0xb8, 0xe0, 0xa5, 0x8d], 12);
export const s_2_61: Ptr = byteArray([0xe0, 0xa4, 0xb9, 0xe0, 0xa5, 0x8b, 0xe0, 0xa4, 0xb8, 0xe0, 0xa5, 0x8d], 12);
export const s_2_62: Ptr = byteArray([0xe0, 0xa4, 0x9b, 0xe0, 0xa4, 0xb8, 0xe0, 0xa5, 0x8d], 9);
export const s_2_63: Ptr = byteArray([0xe0, 0xa4, 0x87, 0xe0, 0xa4, 0x9b, 0xe0, 0xa4, 0xb8, 0xe0, 0xa5, 0x8d], 12);
export const s_2_64: Ptr = byteArray([0xe0, 0xa5, 0x87, 0xe0, 0xa4, 0x9b, 0xe0, 0xa4, 0xb8, 0xe0, 0xa5, 0x8d], 12);
export const s_2_65: Ptr = byteArray([0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x87, 0xe0, 0xa4, 0x9b, 0xe0, 0xa4, 0xb8, 0xe0, 0xa5, 0x8d], 15);
export const s_2_66: Ptr = byteArray([0xe0, 0xa4, 0x8f, 0xe0, 0xa4, 0x9b, 0xe0, 0xa4, 0xb8, 0xe0, 0xa5, 0x8d], 12);
export const s_2_67: Ptr = byteArray([0xe0, 0xa4, 0xbf, 0xe0, 0xa4, 0x9b, 0xe0, 0xa4, 0xb8, 0xe0, 0xa5, 0x8d], 12);
export const s_2_68: Ptr = byteArray([0xe0, 0xa4, 0xbf, 0xe0, 0xa4, 0xb8, 0xe0, 0xa5, 0x8d], 9);
export const s_2_69: Ptr = byteArray([0xe0, 0xa4, 0xa5, 0xe0, 0xa4, 0xbf, 0xe0, 0xa4, 0xb8, 0xe0, 0xa5, 0x8d], 12);
export const s_2_70: Ptr = byteArray([0xe0, 0xa4, 0xa5, 0xe0, 0xa4, 0xbf, 0xe0, 0xa4, 0x8f], 9);
export const s_2_71: Ptr = byteArray([0xe0, 0xa4, 0x9b], 3);
export const s_2_72: Ptr = byteArray([0xe0, 0xa4, 0x87, 0xe0, 0xa4, 0x9b], 6);
export const s_2_73: Ptr = byteArray([0xe0, 0xa5, 0x87, 0xe0, 0xa4, 0x9b], 6);
export const s_2_74: Ptr = byteArray([0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x87, 0xe0, 0xa4, 0x9b], 9);
export const s_2_75: Ptr = byteArray([0xe0, 0xa4, 0xb9, 0xe0, 0xa5, 0x81, 0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x87, 0xe0, 0xa4, 0x9b], 15);
export const s_2_76: Ptr = byteArray([0xe0, 0xa4, 0xb9, 0xe0, 0xa5, 0x81, 0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x8d, 0xe0, 0xa4, 0x9b], 15);
export const s_2_77: Ptr = byteArray([0xe0, 0xa4, 0x87, 0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x8d, 0xe0, 0xa4, 0x9b], 12);
export const s_2_78: Ptr = byteArray([0xe0, 0xa4, 0xbf, 0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x8d, 0xe0, 0xa4, 0x9b], 12);
export const s_2_79: Ptr = byteArray([0xe0, 0xa4, 0x8f, 0xe0, 0xa4, 0x9b], 6);
export const s_2_80: Ptr = byteArray([0xe0, 0xa4, 0xbf, 0xe0, 0xa4, 0x9b], 6);
export const s_2_81: Ptr = byteArray([0xe0, 0xa5, 0x87, 0xe0, 0xa4, 0x95, 0xe0, 0xa4, 0xbe], 9);
export const s_2_82: Ptr = byteArray([0xe0, 0xa4, 0xa8, 0xe0, 0xa5, 0x87, 0xe0, 0xa4, 0x95, 0xe0, 0xa4, 0xbe], 12);
export const s_2_83: Ptr = byteArray([0xe0, 0xa4, 0x8f, 0xe0, 0xa4, 0x95, 0xe0, 0xa4, 0xbe], 9);
export const s_2_84: Ptr = byteArray([0xe0, 0xa4, 0x87, 0xe0, 0xa4, 0x8f, 0xe0, 0xa4, 0x95, 0xe0, 0xa4, 0xbe], 12);
export const s_2_85: Ptr = byteArray([0xe0, 0xa4, 0xbf, 0xe0, 0xa4, 0x8f, 0xe0, 0xa4, 0x95, 0xe0, 0xa4, 0xbe], 12);
export const s_2_86: Ptr = byteArray([0xe0, 0xa4, 0xa6, 0xe0, 0xa4, 0xbe], 6);
export const s_2_87: Ptr = byteArray([0xe0, 0xa4, 0x87, 0xe0, 0xa4, 0xa6, 0xe0, 0xa4, 0xbe], 9);
export const s_2_88: Ptr = byteArray([0xe0, 0xa4, 0xbf, 0xe0, 0xa4, 0xa6, 0xe0, 0xa4, 0xbe], 9);
export const s_2_89: Ptr = byteArray([0xe0, 0xa4, 0xa6, 0xe0, 0xa5, 0x87, 0xe0, 0xa4, 0x96, 0xe0, 0xa4, 0xbf], 12);
export const s_2_90: Ptr = byteArray([0xe0, 0xa4, 0xae, 0xe0, 0xa4, 0xbe, 0xe0, 0xa4, 0xa5, 0xe0, 0xa4, 0xbf], 12);
export const a_2: among[] = structArray(among, 91, [{ s_size: 9, s: s_2_0, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_2_1, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_2_2, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_2_3, substring_i: -2, result: 1, function: 0 }, { s_size: 12, s: s_2_4, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_5, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_6, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_7, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_2_8, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_2_9, substring_i: -1, result: 1, function: 0 }, { s_size: 9, s: s_2_10, substring_i: -3, result: 1, function: 0 }, { s_size: 6, s: s_2_11, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_2_12, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_2_13, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_14, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_15, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_16, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_2_17, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_2_18, substring_i: -1, result: 1, function: 0 }, { s_size: 9, s: s_2_19, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_20, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_2_21, substring_i: -1, result: 1, function: 0 }, { s_size: 9, s: s_2_22, substring_i: -2, result: 1, function: 0 }, { s_size: 9, s: s_2_23, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_2_24, substring_i: -1, result: 1, function: 0 }, { s_size: 9, s: s_2_25, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_2_26, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_2_27, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_2_28, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_2_29, substring_i: -1, result: 1, function: 0 }, { s_size: 9, s: s_2_30, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_2_31, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_2_32, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_2_33, substring_i: -2, result: 1, function: 0 }, { s_size: 9, s: s_2_34, substring_i: -3, result: 1, function: 0 }, { s_size: 9, s: s_2_35, substring_i: -4, result: 1, function: 0 }, { s_size: 12, s: s_2_36, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_2_37, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_2_38, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_2_39, substring_i: -1, result: 1, function: 0 }, { s_size: 9, s: s_2_40, substring_i: -2, result: 1, function: 0 }, { s_size: 12, s: s_2_41, substring_i: -1, result: 1, function: 0 }, { s_size: 9, s: s_2_42, substring_i: -4, result: 1, function: 0 }, { s_size: 9, s: s_2_43, substring_i: -5, result: 1, function: 0 }, { s_size: 6, s: s_2_44, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_2_45, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_2_46, substring_i: -2, result: 1, function: 0 }, { s_size: 12, s: s_2_47, substring_i: -3, result: 1, function: 0 }, { s_size: 9, s: s_2_48, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_2_49, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_2_50, substring_i: -2, result: 1, function: 0 }, { s_size: 15, s: s_2_51, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_2_52, substring_i: -4, result: 1, function: 0 }, { s_size: 12, s: s_2_53, substring_i: -5, result: 1, function: 0 }, { s_size: 12, s: s_2_54, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_2_55, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_2_56, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_2_57, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_2_58, substring_i: 0, result: 1, function: 0 }, { s_size: 15, s: s_2_59, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_2_60, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_2_61, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_2_62, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_2_63, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_2_64, substring_i: -2, result: 1, function: 0 }, { s_size: 15, s: s_2_65, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_2_66, substring_i: -4, result: 1, function: 0 }, { s_size: 12, s: s_2_67, substring_i: -5, result: 1, function: 0 }, { s_size: 9, s: s_2_68, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_2_69, substring_i: -1, result: 1, function: 0 }, { s_size: 9, s: s_2_70, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_71, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_2_72, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_2_73, substring_i: -2, result: 1, function: 0 }, { s_size: 9, s: s_2_74, substring_i: -1, result: 1, function: 0 }, { s_size: 15, s: s_2_75, substring_i: -1, result: 1, function: 0 }, { s_size: 15, s: s_2_76, substring_i: -5, result: 1, function: 0 }, { s_size: 12, s: s_2_77, substring_i: -6, result: 1, function: 0 }, { s_size: 12, s: s_2_78, substring_i: -7, result: 1, function: 0 }, { s_size: 6, s: s_2_79, substring_i: -8, result: 1, function: 0 }, { s_size: 6, s: s_2_80, substring_i: -9, result: 1, function: 0 }, { s_size: 9, s: s_2_81, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_2_82, substring_i: -1, result: 1, function: 0 }, { s_size: 9, s: s_2_83, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_2_84, substring_i: -1, result: 1, function: 0 }, { s_size: 12, s: s_2_85, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_2_86, substring_i: 0, result: 1, function: 0 }, { s_size: 9, s: s_2_87, substring_i: -1, result: 1, function: 0 }, { s_size: 9, s: s_2_88, substring_i: -2, result: 1, function: 0 }, { s_size: 12, s: s_2_89, substring_i: 0, result: 1, function: 0 }, { s_size: 12, s: s_2_90, substring_i: 0, result: 1, function: 0 }]);

export function r_remove_category_1(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  among_var = find_among_b(z, firstOf(a_0), 17, null);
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
      do {
        lab0: {
          v_1 = z.l - z.c;
          if (eq_s_b(z, 3, s_0) === 0) {
            break lab0;
          }
          break;
        }
        lab1: {
          z.c = z.l - v_1;
          if (eq_s_b(z, 3, s_1) === 0) {
            break lab1;
          }
          break;
        }
        z.c = z.l - v_1;
        {
          const ret: number = slice_del(z);
          if (ret < 0) {
            return ret;
          }
        }
      } while (false);
      break;
  }
  return 1;
}

export function r_remove_category_2(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 4 || (262 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_1), 3, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
      do {
        lab0: {
          v_1 = z.l - z.c;
          if (eq_s_b(z, 6, s_2) === 0) {
            break lab0;
          }
          break;
        }
        lab1: {
          z.c = z.l - v_1;
          if (eq_s_b(z, 6, s_3) === 0) {
            break lab1;
          }
          break;
        }
        lab2: {
          z.c = z.l - v_1;
          if (eq_s_b(z, 6, s_4) === 0) {
            break lab2;
          }
          break;
        }
        z.c = z.l - v_1;
        if (eq_s_b(z, 6, s_5) === 0) {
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
      if (eq_s_b(z, 9, s_6) === 0) {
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

export function r_remove_category_3(z: SN_env): number {
  z.ket = z.c;
  if (find_among_b(z, firstOf(a_2), 91, null) === 0) {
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

export function nepali_UTF_8_stem(z: SN_env): number {
  let v_2: number = 0;
  z.lb = z.c;
  z.c = z.l;
  {
    const v_1: number = z.l - z.c;
    {
      const ret: number = r_remove_category_1(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_1;
  }
  while (true) {
    lab0: {
      v_2 = z.l - z.c;
      {
        const v_3: number = z.l - z.c;
        {
          const ret: number = r_remove_category_2(z);
          if (ret < 0) {
            return ret;
          }
        }
        z.c = z.l - v_3;
      }
      {
        const ret: number = r_remove_category_3(z);
        if (ret === 0) {
          break lab0;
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
  z.c = z.lb;
  return 1;
}

export function nepali_UTF_8_create_env(): SN_env {
  return SN_new_env(SN_env.$size);
}

export function nepali_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
