// Generated from porter.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { find_among_b, in_grouping_U, in_grouping_b_U, insert_s, out_grouping_U, out_grouping_b_U, skip_b_utf8, skip_utf8, slice_del, slice_from_s } from './utilities.ts';
import { SN_env } from '../../../include/snowball/libstemmer/api.ts';
import { among } from '../../../include/snowball/libstemmer/snowball_runtime.ts';
import { Layout, Ptr, bare, byteArray, elemAt, firstOf, sizeof, structArray } from '../../../runtime/c.ts';

export class SN_local extends bare(SN_env) {
  i_p2: number = 0;
  i_p1: number = 0;
  constructor() { super(); this.p$v = null; this.p$p = null; this.c = 0; this.l = 0; this.lb = 0; this.bra = 0; this.ket = 0; this.af = 0; }
  $copy(s: any): void { super.$copy(s); this.i_p2 = s.i_p2; this.i_p1 = s.i_p1; }
  $clear(): void { super.$clear(); this.i_p2 = 0; this.i_p1 = 0; }
  static at(p: SN_local, i: number): SN_local { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["i_p2", 32, "i32", 0], ["i_p1", 36, "i32", 0]];
}

export const s_0: Ptr = byteArray([115 /* 's' */, 115 /* 's' */], 2);
export const s_1: Ptr = byteArray([105 /* 'i' */], 1);
export const s_2: Ptr = byteArray([101 /* 'e' */, 101 /* 'e' */], 2);
export const s_3: Ptr = byteArray([101 /* 'e' */], 1);
export const s_4: Ptr = byteArray([101 /* 'e' */], 1);
export const s_5: Ptr = byteArray([105 /* 'i' */], 1);
export const s_6: Ptr = byteArray([116 /* 't' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */], 4);
export const s_7: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 99 /* 'c' */, 101 /* 'e' */], 4);
export const s_8: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 99 /* 'c' */, 101 /* 'e' */], 4);
export const s_9: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */], 4);
export const s_10: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 3);
export const s_11: Ptr = byteArray([101 /* 'e' */], 1);
export const s_12: Ptr = byteArray([105 /* 'i' */, 122 /* 'z' */, 101 /* 'e' */], 3);
export const s_13: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 3);
export const s_14: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */], 2);
export const s_15: Ptr = byteArray([102 /* 'f' */, 117 /* 'u' */, 108 /* 'l' */], 3);
export const s_16: Ptr = byteArray([111 /* 'o' */, 117 /* 'u' */, 115 /* 's' */], 3);
export const s_17: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 101 /* 'e' */], 3);
export const s_18: Ptr = byteArray([98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */], 3);
export const s_19: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */], 2);
export const s_20: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */], 2);
export const s_21: Ptr = byteArray([89 /* 'Y' */], 1);
export const s_22: Ptr = byteArray([89 /* 'Y' */], 1);
export const s_23: Ptr = byteArray([121 /* 'y' */], 1);
export const s_0_0: Ptr = byteArray([115 /* 's' */], 1);
export const s_0_1: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 115 /* 's' */], 3);
export const s_0_2: Ptr = byteArray([115 /* 's' */, 115 /* 's' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_0_3: Ptr = byteArray([115 /* 's' */, 115 /* 's' */], 2);
export const a_0: among[] = structArray(among, 4, [{ s_size: 1, s: s_0_0, substring_i: 0, result: 3, function: 0 }, { s_size: 3, s: s_0_1, substring_i: -1, result: 2, function: 0 }, { s_size: 4, s: s_0_2, substring_i: -2, result: 1, function: 0 }, { s_size: 2, s: s_0_3, substring_i: -3, result: -1, function: 0 }]);
export const s_1_1: Ptr = byteArray([98 /* 'b' */, 98 /* 'b' */], 2);
export const s_1_2: Ptr = byteArray([100 /* 'd' */, 100 /* 'd' */], 2);
export const s_1_3: Ptr = byteArray([102 /* 'f' */, 102 /* 'f' */], 2);
export const s_1_4: Ptr = byteArray([103 /* 'g' */, 103 /* 'g' */], 2);
export const s_1_5: Ptr = byteArray([98 /* 'b' */, 108 /* 'l' */], 2);
export const s_1_6: Ptr = byteArray([109 /* 'm' */, 109 /* 'm' */], 2);
export const s_1_7: Ptr = byteArray([110 /* 'n' */, 110 /* 'n' */], 2);
export const s_1_8: Ptr = byteArray([112 /* 'p' */, 112 /* 'p' */], 2);
export const s_1_9: Ptr = byteArray([114 /* 'r' */, 114 /* 'r' */], 2);
export const s_1_10: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */], 2);
export const s_1_11: Ptr = byteArray([116 /* 't' */, 116 /* 't' */], 2);
export const s_1_12: Ptr = byteArray([105 /* 'i' */, 122 /* 'z' */], 2);
export const a_1: among[] = structArray(among, 13, [{ s_size: 0, s: null, substring_i: 0, result: 3, function: 0 }, { s_size: 2, s: s_1_1, substring_i: -1, result: 2, function: 0 }, { s_size: 2, s: s_1_2, substring_i: -2, result: 2, function: 0 }, { s_size: 2, s: s_1_3, substring_i: -3, result: 2, function: 0 }, { s_size: 2, s: s_1_4, substring_i: -4, result: 2, function: 0 }, { s_size: 2, s: s_1_5, substring_i: -5, result: 1, function: 0 }, { s_size: 2, s: s_1_6, substring_i: -6, result: 2, function: 0 }, { s_size: 2, s: s_1_7, substring_i: -7, result: 2, function: 0 }, { s_size: 2, s: s_1_8, substring_i: -8, result: 2, function: 0 }, { s_size: 2, s: s_1_9, substring_i: -9, result: 2, function: 0 }, { s_size: 2, s: s_1_10, substring_i: -10, result: 1, function: 0 }, { s_size: 2, s: s_1_11, substring_i: -11, result: 2, function: 0 }, { s_size: 2, s: s_1_12, substring_i: -12, result: 1, function: 0 }]);
export const s_2_0: Ptr = byteArray([101 /* 'e' */, 100 /* 'd' */], 2);
export const s_2_1: Ptr = byteArray([101 /* 'e' */, 101 /* 'e' */, 100 /* 'd' */], 3);
export const s_2_2: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 103 /* 'g' */], 3);
export const a_2: among[] = structArray(among, 3, [{ s_size: 2, s: s_2_0, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_2_1, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_2_2, substring_i: 0, result: 2, function: 0 }]);
export const s_3_0: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 99 /* 'c' */, 105 /* 'i' */], 4);
export const s_3_1: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 99 /* 'c' */, 105 /* 'i' */], 4);
export const s_3_2: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 108 /* 'l' */, 105 /* 'i' */], 4);
export const s_3_3: Ptr = byteArray([101 /* 'e' */, 108 /* 'l' */, 105 /* 'i' */], 3);
export const s_3_4: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 108 /* 'l' */, 105 /* 'i' */], 4);
export const s_3_5: Ptr = byteArray([111 /* 'o' */, 117 /* 'u' */, 115 /* 's' */, 108 /* 'l' */, 105 /* 'i' */], 5);
export const s_3_6: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */, 108 /* 'l' */, 105 /* 'i' */], 5);
export const s_3_7: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 105 /* 'i' */, 116 /* 't' */, 105 /* 'i' */], 5);
export const s_3_8: Ptr = byteArray([98 /* 'b' */, 105 /* 'i' */, 108 /* 'l' */, 105 /* 'i' */, 116 /* 't' */, 105 /* 'i' */], 6);
export const s_3_9: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 105 /* 'i' */, 116 /* 't' */, 105 /* 'i' */], 5);
export const s_3_10: Ptr = byteArray([116 /* 't' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 97 /* 'a' */, 108 /* 'l' */], 6);
export const s_3_11: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */, 97 /* 'a' */, 108 /* 'l' */], 7);
export const s_3_12: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 105 /* 'i' */, 115 /* 's' */, 109 /* 'm' */], 5);
export const s_3_13: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */], 5);
export const s_3_14: Ptr = byteArray([105 /* 'i' */, 122 /* 'z' */, 97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */], 7);
export const s_3_15: Ptr = byteArray([105 /* 'i' */, 122 /* 'z' */, 101 /* 'e' */, 114 /* 'r' */], 4);
export const s_3_16: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 111 /* 'o' */, 114 /* 'r' */], 4);
export const s_3_17: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 101 /* 'e' */, 110 /* 'n' */, 101 /* 'e' */, 115 /* 's' */, 115 /* 's' */], 7);
export const s_3_18: Ptr = byteArray([102 /* 'f' */, 117 /* 'u' */, 108 /* 'l' */, 110 /* 'n' */, 101 /* 'e' */, 115 /* 's' */, 115 /* 's' */], 7);
export const s_3_19: Ptr = byteArray([111 /* 'o' */, 117 /* 'u' */, 115 /* 's' */, 110 /* 'n' */, 101 /* 'e' */, 115 /* 's' */, 115 /* 's' */], 7);
export const a_3: among[] = structArray(among, 20, [{ s_size: 4, s: s_3_0, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_3_1, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_3_2, substring_i: 0, result: 4, function: 0 }, { s_size: 3, s: s_3_3, substring_i: 0, result: 6, function: 0 }, { s_size: 4, s: s_3_4, substring_i: 0, result: 9, function: 0 }, { s_size: 5, s: s_3_5, substring_i: 0, result: 11, function: 0 }, { s_size: 5, s: s_3_6, substring_i: 0, result: 5, function: 0 }, { s_size: 5, s: s_3_7, substring_i: 0, result: 9, function: 0 }, { s_size: 6, s: s_3_8, substring_i: 0, result: 13, function: 0 }, { s_size: 5, s: s_3_9, substring_i: 0, result: 12, function: 0 }, { s_size: 6, s: s_3_10, substring_i: 0, result: 1, function: 0 }, { s_size: 7, s: s_3_11, substring_i: -1, result: 8, function: 0 }, { s_size: 5, s: s_3_12, substring_i: 0, result: 9, function: 0 }, { s_size: 5, s: s_3_13, substring_i: 0, result: 8, function: 0 }, { s_size: 7, s: s_3_14, substring_i: -1, result: 7, function: 0 }, { s_size: 4, s: s_3_15, substring_i: 0, result: 7, function: 0 }, { s_size: 4, s: s_3_16, substring_i: 0, result: 8, function: 0 }, { s_size: 7, s: s_3_17, substring_i: 0, result: 12, function: 0 }, { s_size: 7, s: s_3_18, substring_i: 0, result: 10, function: 0 }, { s_size: 7, s: s_3_19, substring_i: 0, result: 11, function: 0 }]);
export const s_4_0: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 5);
export const s_4_1: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 105 /* 'i' */, 118 /* 'v' */, 101 /* 'e' */], 5);
export const s_4_2: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 105 /* 'i' */, 122 /* 'z' */, 101 /* 'e' */], 5);
export const s_4_3: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 105 /* 'i' */, 116 /* 't' */, 105 /* 'i' */], 5);
export const s_4_4: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */, 97 /* 'a' */, 108 /* 'l' */], 4);
export const s_4_5: Ptr = byteArray([102 /* 'f' */, 117 /* 'u' */, 108 /* 'l' */], 3);
export const s_4_6: Ptr = byteArray([110 /* 'n' */, 101 /* 'e' */, 115 /* 's' */, 115 /* 's' */], 4);
export const a_4: among[] = structArray(among, 7, [{ s_size: 5, s: s_4_0, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_4_1, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_4_2, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_4_3, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_4_4, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_4_5, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_4_6, substring_i: 0, result: 3, function: 0 }]);
export const s_5_0: Ptr = byteArray([105 /* 'i' */, 99 /* 'c' */], 2);
export const s_5_1: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 99 /* 'c' */, 101 /* 'e' */], 4);
export const s_5_2: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 99 /* 'c' */, 101 /* 'e' */], 4);
export const s_5_3: Ptr = byteArray([97 /* 'a' */, 98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */], 4);
export const s_5_4: Ptr = byteArray([105 /* 'i' */, 98 /* 'b' */, 108 /* 'l' */, 101 /* 'e' */], 4);
export const s_5_5: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */, 101 /* 'e' */], 3);
export const s_5_6: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 101 /* 'e' */], 3);
export const s_5_7: Ptr = byteArray([105 /* 'i' */, 122 /* 'z' */, 101 /* 'e' */], 3);
export const s_5_8: Ptr = byteArray([105 /* 'i' */, 116 /* 't' */, 105 /* 'i' */], 3);
export const s_5_9: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */], 2);
export const s_5_10: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 109 /* 'm' */], 3);
export const s_5_11: Ptr = byteArray([105 /* 'i' */, 111 /* 'o' */, 110 /* 'n' */], 3);
export const s_5_12: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */], 2);
export const s_5_13: Ptr = byteArray([111 /* 'o' */, 117 /* 'u' */, 115 /* 's' */], 3);
export const s_5_14: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 116 /* 't' */], 3);
export const s_5_15: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 3);
export const s_5_16: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 4);
export const s_5_17: Ptr = byteArray([101 /* 'e' */, 109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 116 /* 't' */], 5);
export const s_5_18: Ptr = byteArray([111 /* 'o' */, 117 /* 'u' */], 2);
export const a_5: among[] = structArray(among, 19, [{ s_size: 2, s: s_5_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_1, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_2, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_3, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_4, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_5, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_6, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_7, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_8, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_5_9, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_10, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_11, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_5_12, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_13, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_14, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_5_15, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_16, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_5_17, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_5_18, substring_i: 0, result: 1, function: 0 }]);
export const g_v: Ptr = byteArray([17, 65, 16, 1], 4);
export const g_v_WXY: Ptr = byteArray([1, 17, 65, 208, 1], 5);

export function r_shortv(z: SN_env): number {
  if (out_grouping_b_U(z, g_v_WXY, 89, 121, 0)) {
    return 0;
  }
  if (in_grouping_b_U(z, g_v, 97, 121, 0)) {
    return 0;
  }
  return +(out_grouping_b_U(z, g_v, 97, 121, 0) === 0);
}

export function r_R1(z: SN_env): number {
  return +((z as any as SN_local).i_p1 <= z.c);
}

export function r_R2(z: SN_env): number {
  return +((z as any as SN_local).i_p2 <= z.c);
}

export function r_Step_1a(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 115) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_0), 4, null);
  if (among_var === 0) {
    return 0;
  }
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
        const ret: number = slice_from_s(z, 1, s_1);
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
  return 1;
}

export function r_Step_1b(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 100 && z.p.$u8(z.c - 1) !== 103) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_2), 3, null);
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
        const ret: number = slice_from_s(z, 2, s_2);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const v_1: number = z.l - z.c;
        {
          const ret: number = out_grouping_b_U(z, g_v, 97, 121, 1);
          if (ret < 0) {
            return 0;
          }
          z.c -= ret;
        }
        z.c = z.l - v_1;
      }
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      {
        const v_2: number = z.l - z.c;
        if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (68514004 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
          among_var = 3;
        } else {
          among_var = find_among_b(z, firstOf(a_1), 13, null);
        }
        z.c = z.l - v_2;
      }
      switch (among_var) {
        case 1:
          {
            const saved_c: number = z.c;
            const ret: number = insert_s(z, z.c, z.c, 1, s_3);
            z.c = saved_c;
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 2:
          z.ket = z.c;
          {
            const ret: number = skip_b_utf8(z.p, z.c, z.lb, 1);
            if (ret < 0) {
              return 0;
            }
            z.c = ret;
          }
          z.bra = z.c;
          {
            const ret: number = slice_del(z);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 3:
          if (z.c !== (z as any as SN_local).i_p1) {
            return 0;
          }
          {
            const v_3: number = z.l - z.c;
            {
              const ret: number = r_shortv(z);
              if (ret <= 0) {
                return ret;
              }
            }
            z.c = z.l - v_3;
          }
          {
            const saved_c: number = z.c;
            const ret: number = insert_s(z, z.c, z.c, 1, s_4);
            z.c = saved_c;
            if (ret < 0) {
              return ret;
            }
          }
          break;
      }
      break;
  }
  return 1;
}

export function r_Step_1c(z: SN_env): number {
  let v_1: number = 0;
  z.ket = z.c;
  do {
    lab0: {
      v_1 = z.l - z.c;
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 121 /* 'y' */) {
        break lab0;
      }
      z.c--;
      break;
    }
    z.c = z.l - v_1;
    if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 89 /* 'Y' */) {
      return 0;
    }
    z.c--;
  } while (false);
  z.bra = z.c;
  {
    const ret: number = out_grouping_b_U(z, g_v, 97, 121, 1);
    if (ret < 0) {
      return 0;
    }
    z.c -= ret;
  }
  {
    const ret: number = slice_from_s(z, 1, s_5);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_Step_2(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (815616 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_3), 20, null);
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
  switch (among_var) {
    case 1:
      {
        const ret: number = slice_from_s(z, 4, s_6);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 4, s_7);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      {
        const ret: number = slice_from_s(z, 4, s_8);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 4:
      {
        const ret: number = slice_from_s(z, 4, s_9);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 5:
      {
        const ret: number = slice_from_s(z, 3, s_10);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 6:
      {
        const ret: number = slice_from_s(z, 1, s_11);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 7:
      {
        const ret: number = slice_from_s(z, 3, s_12);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 8:
      {
        const ret: number = slice_from_s(z, 3, s_13);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 9:
      {
        const ret: number = slice_from_s(z, 2, s_14);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 10:
      {
        const ret: number = slice_from_s(z, 3, s_15);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 11:
      {
        const ret: number = slice_from_s(z, 3, s_16);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 12:
      {
        const ret: number = slice_from_s(z, 3, s_17);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 13:
      {
        const ret: number = slice_from_s(z, 3, s_18);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function r_Step_3(z: SN_env): number {
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (528928 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_4), 7, null);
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
  switch (among_var) {
    case 1:
      {
        const ret: number = slice_from_s(z, 2, s_19);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 2:
      {
        const ret: number = slice_from_s(z, 2, s_20);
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
  return 1;
}

export function r_Step_4(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (3961384 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_5), 19, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = r_R2(z);
    if (ret <= 0) {
      return ret;
    }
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
      do {
        lab0: {
          v_1 = z.l - z.c;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 115 /* 's' */) {
            break lab0;
          }
          z.c--;
          break;
        }
        z.c = z.l - v_1;
        if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 116 /* 't' */) {
          return 0;
        }
        z.c--;
      } while (false);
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

export function r_Step_5a(z: SN_env): number {
  let v_1: number = 0;
  z.ket = z.c;
  if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 101 /* 'e' */) {
    return 0;
  }
  z.c--;
  z.bra = z.c;
  do {
    lab0: {
      {
        const ret: number = r_R2(z);
        if (ret === 0) {
          break lab0;
        }
        if (ret < 0) {
          return ret;
        }
      }
      break;
    }
    {
      const ret: number = r_R1(z);
      if (ret <= 0) {
        return ret;
      }
    }
    {
      lab1: {
        v_1 = z.l - z.c;
        {
          const ret: number = r_shortv(z);
          if (ret === 0) {
            break lab1;
          }
          if (ret < 0) {
            return ret;
          }
        }
        return 0;
      }
      z.c = z.l - v_1;
    }
  } while (false);
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_Step_5b(z: SN_env): number {
  z.ket = z.c;
  if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 108 /* 'l' */) {
    return 0;
  }
  z.c--;
  z.bra = z.c;
  {
    const ret: number = r_R2(z);
    if (ret <= 0) {
      return ret;
    }
  }
  if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 108 /* 'l' */) {
    return 0;
  }
  z.c--;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function porter_UTF_8_stem(z: SN_env): number {
  let v_1: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  let v_14: number = 0;
  let v_15: number = 0;
  let v_16: number = 0;
  let b_Y_found: number = 0;
  b_Y_found = 0;
  {
    lab0: {
      v_1 = z.c;
      z.bra = z.c;
      if (z.c === z.l || z.p.$u8(z.c) !== 121 /* 'y' */) {
        break lab0;
      }
      z.c++;
      z.ket = z.c;
      {
        const ret: number = slice_from_s(z, 1, s_21);
        if (ret < 0) {
          return ret;
        }
      }
      b_Y_found = 1;
    }
    z.c = v_1;
  }
  {
    const v_2: number = z.c;
    while (true) {
      lab2: {
        v_3 = z.c;
        while (true) {
          lab3: {
            v_4 = z.c;
            if (in_grouping_U(z, g_v, 97, 121, 0)) {
              break lab3;
            }
            z.bra = z.c;
            if (z.c === z.l || z.p.$u8(z.c) !== 121 /* 'y' */) {
              break lab3;
            }
            z.c++;
            z.ket = z.c;
            z.c = v_4;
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
        }
        {
          const ret: number = slice_from_s(z, 1, s_22);
          if (ret < 0) {
            return ret;
          }
        }
        b_Y_found = 1;
        continue;
      }
      z.c = v_3;
      break;
    }
    z.c = v_2;
  }
  (z as any as SN_local).i_p1 = z.l;
  (z as any as SN_local).i_p2 = z.l;
  {
    lab4: {
      v_5 = z.c;
      {
        const ret: number = out_grouping_U(z, g_v, 97, 121, 1);
        if (ret < 0) {
          break lab4;
        }
        z.c += ret;
      }
      {
        const ret: number = in_grouping_U(z, g_v, 97, 121, 1);
        if (ret < 0) {
          break lab4;
        }
        z.c += ret;
      }
      (z as any as SN_local).i_p1 = z.c;
      {
        const ret: number = out_grouping_U(z, g_v, 97, 121, 1);
        if (ret < 0) {
          break lab4;
        }
        z.c += ret;
      }
      {
        const ret: number = in_grouping_U(z, g_v, 97, 121, 1);
        if (ret < 0) {
          break lab4;
        }
        z.c += ret;
      }
      (z as any as SN_local).i_p2 = z.c;
    }
    z.c = v_5;
  }
  z.lb = z.c;
  z.c = z.l;
  {
    const v_6: number = z.l - z.c;
    {
      const ret: number = r_Step_1a(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_6;
  }
  {
    const v_7: number = z.l - z.c;
    {
      const ret: number = r_Step_1b(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_7;
  }
  {
    const v_8: number = z.l - z.c;
    {
      const ret: number = r_Step_1c(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_8;
  }
  {
    const v_9: number = z.l - z.c;
    {
      const ret: number = r_Step_2(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_9;
  }
  {
    const v_10: number = z.l - z.c;
    {
      const ret: number = r_Step_3(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_10;
  }
  {
    const v_11: number = z.l - z.c;
    {
      const ret: number = r_Step_4(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_11;
  }
  {
    const v_12: number = z.l - z.c;
    {
      const ret: number = r_Step_5a(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_12;
  }
  {
    const v_13: number = z.l - z.c;
    {
      const ret: number = r_Step_5b(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_13;
  }
  z.c = z.lb;
  {
    lab5: {
      v_14 = z.c;
      if (b_Y_found === 0) {
        break lab5;
      }
      while (true) {
        lab6: {
          v_15 = z.c;
          while (true) {
            lab7: {
              v_16 = z.c;
              z.bra = z.c;
              if (z.c === z.l || z.p.$u8(z.c) !== 89 /* 'Y' */) {
                break lab7;
              }
              z.c++;
              z.ket = z.c;
              z.c = v_16;
              break;
            }
            z.c = v_16;
            {
              const ret: number = skip_utf8(z.p, z.c, z.l, 1);
              if (ret < 0) {
                break lab6;
              }
              z.c = ret;
            }
          }
          {
            const ret: number = slice_from_s(z, 1, s_23);
            if (ret < 0) {
              return ret;
            }
          }
          continue;
        }
        z.c = v_15;
        break;
      }
    }
    z.c = v_14;
  }
  return 1;
}

export function porter_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).i_p2 = 0;
    (z as any as SN_local).i_p1 = 0;
  }
  return z;
}

export function porter_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
