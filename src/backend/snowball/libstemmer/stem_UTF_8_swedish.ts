// Generated from swedish.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { eq_s_b, find_among_b, in_grouping_U, in_grouping_b_U, out_grouping_U, out_grouping_b_U, skip_b_utf8, skip_utf8, slice_del, slice_from_s } from './utilities.ts';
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

export const s_0: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */], 2);
export const s_1: Ptr = byteArray([0xc3, 0xb6, 115 /* 's' */], 3);
export const s_2: Ptr = byteArray([102 /* 'f' */, 117 /* 'u' */, 108 /* 'l' */, 108 /* 'l' */], 4);
export const s_0_0: Ptr = byteArray([102 /* 'f' */, 97 /* 'a' */, 98 /* 'b' */], 3);
export const s_0_1: Ptr = byteArray([104 /* 'h' */], 1);
export const s_0_2: Ptr = byteArray([112 /* 'p' */, 97 /* 'a' */, 107 /* 'k' */], 3);
export const s_0_3: Ptr = byteArray([114 /* 'r' */, 97 /* 'a' */, 107 /* 'k' */], 3);
export const s_0_4: Ptr = byteArray([115 /* 's' */, 116 /* 't' */, 97 /* 'a' */, 107 /* 'k' */], 4);
export const s_0_5: Ptr = byteArray([107 /* 'k' */, 111 /* 'o' */, 109 /* 'm' */], 3);
export const s_0_6: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */, 116 /* 't' */], 3);
export const s_0_7: Ptr = byteArray([99 /* 'c' */, 105 /* 'i' */, 116 /* 't' */], 3);
export const s_0_8: Ptr = byteArray([100 /* 'd' */, 105 /* 'i' */, 116 /* 't' */], 3);
export const s_0_9: Ptr = byteArray([97 /* 'a' */, 108 /* 'l' */, 105 /* 'i' */, 116 /* 't' */], 4);
export const s_0_10: Ptr = byteArray([105 /* 'i' */, 108 /* 'l' */, 105 /* 'i' */, 116 /* 't' */], 4);
export const s_0_11: Ptr = byteArray([109 /* 'm' */, 105 /* 'i' */, 116 /* 't' */], 3);
export const s_0_12: Ptr = byteArray([110 /* 'n' */, 105 /* 'i' */, 116 /* 't' */], 3);
export const s_0_13: Ptr = byteArray([112 /* 'p' */, 105 /* 'i' */, 116 /* 't' */], 3);
export const s_0_14: Ptr = byteArray([114 /* 'r' */, 105 /* 'i' */, 116 /* 't' */], 3);
export const s_0_15: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 116 /* 't' */], 3);
export const s_0_16: Ptr = byteArray([116 /* 't' */, 105 /* 'i' */, 116 /* 't' */], 3);
export const s_0_17: Ptr = byteArray([117 /* 'u' */, 105 /* 'i' */, 116 /* 't' */], 3);
export const s_0_18: Ptr = byteArray([105 /* 'i' */, 118 /* 'v' */, 105 /* 'i' */, 116 /* 't' */], 4);
export const s_0_19: Ptr = byteArray([107 /* 'k' */, 118 /* 'v' */, 105 /* 'i' */, 116 /* 't' */], 4);
export const s_0_20: Ptr = byteArray([120 /* 'x' */, 105 /* 'i' */, 116 /* 't' */], 3);
export const a_0: among[] = structArray(among, 21, [{ s_size: 3, s: s_0_0, substring_i: 0, result: -1, function: 0 }, { s_size: 1, s: s_0_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_3, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_0_4, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_5, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_6, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_7, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_8, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_0_9, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_0_10, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_11, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_12, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_13, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_14, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_15, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_16, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_17, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_0_18, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_0_19, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_0_20, substring_i: 0, result: -1, function: 0 }]);
export const s_1_0: Ptr = byteArray([97 /* 'a' */], 1);
export const s_1_1: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 110 /* 'n' */, 97 /* 'a' */], 4);
export const s_1_2: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 110 /* 'n' */, 97 /* 'a' */], 4);
export const s_1_3: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 116 /* 't' */, 101 /* 'e' */, 114 /* 'r' */, 110 /* 'n' */, 97 /* 'a' */], 7);
export const s_1_4: Ptr = byteArray([111 /* 'o' */, 114 /* 'r' */, 110 /* 'n' */, 97 /* 'a' */], 4);
export const s_1_5: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */], 2);
export const s_1_6: Ptr = byteArray([101 /* 'e' */], 1);
export const s_1_7: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 101 /* 'e' */], 3);
export const s_1_8: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 100 /* 'd' */, 101 /* 'e' */], 4);
export const s_1_9: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 110 /* 'n' */, 101 /* 'e' */], 4);
export const s_1_10: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 101 /* 'e' */], 3);
export const s_1_11: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_1_12: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */], 2);
export const s_1_13: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 100 /* 'd' */, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_1_14: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 101 /* 'e' */, 110 /* 'n' */], 4);
export const s_1_15: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 116 /* 't' */, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_1_16: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 110 /* 'n' */], 3);
export const s_1_17: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */], 2);
export const s_1_18: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */], 2);
export const s_1_19: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 116 /* 't' */, 101 /* 'e' */, 114 /* 'r' */], 5);
export const s_1_20: Ptr = byteArray([111 /* 'o' */, 114 /* 'r' */], 2);
export const s_1_21: Ptr = byteArray([115 /* 's' */], 1);
export const s_1_22: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */], 2);
export const s_1_23: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 110 /* 'n' */, 97 /* 'a' */, 115 /* 's' */], 5);
export const s_1_24: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 110 /* 'n' */, 97 /* 'a' */, 115 /* 's' */], 5);
export const s_1_25: Ptr = byteArray([111 /* 'o' */, 114 /* 'r' */, 110 /* 'n' */, 97 /* 'a' */, 115 /* 's' */], 5);
export const s_1_26: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */], 2);
export const s_1_27: Ptr = byteArray([97 /* 'a' */, 100 /* 'd' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_1_28: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 100 /* 'd' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_1_29: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 115 /* 's' */], 3);
export const s_1_30: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */, 101 /* 'e' */, 110 /* 'n' */, 115 /* 's' */], 5);
export const s_1_31: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 116 /* 't' */, 101 /* 'e' */, 110 /* 'n' */, 115 /* 's' */], 6);
export const s_1_32: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 110 /* 'n' */, 115 /* 's' */], 4);
export const s_1_33: Ptr = byteArray([97 /* 'a' */, 116 /* 't' */], 2);
export const s_1_34: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */], 2);
export const s_1_35: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 100 /* 'd' */, 101 /* 'e' */, 116 /* 't' */], 5);
export const s_1_36: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 116 /* 't' */], 3);
export const s_1_37: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 116 /* 't' */], 3);
export const a_1: among[] = structArray(among, 38, [{ s_size: 1, s: s_1_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_1_1, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_2, substring_i: -2, result: 1, function: 0 }, { s_size: 7, s: s_1_3, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_4, substring_i: -4, result: 1, function: 0 }, { s_size: 2, s: s_1_5, substring_i: 0, result: 1, function: 0 }, { s_size: 1, s: s_1_6, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_7, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_8, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_1_9, substring_i: -3, result: 1, function: 0 }, { s_size: 3, s: s_1_10, substring_i: -4, result: 1, function: 0 }, { s_size: 4, s: s_1_11, substring_i: -5, result: 1, function: 0 }, { s_size: 2, s: s_1_12, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_13, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_14, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_1_15, substring_i: -3, result: 1, function: 0 }, { s_size: 3, s: s_1_16, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_17, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_18, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_19, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_1_20, substring_i: 0, result: 1, function: 0 }, { s_size: 1, s: s_1_21, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_1_22, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_23, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_24, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_1_25, substring_i: -3, result: 1, function: 0 }, { s_size: 2, s: s_1_26, substring_i: -5, result: 1, function: 0 }, { s_size: 4, s: s_1_27, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_28, substring_i: -2, result: 1, function: 0 }, { s_size: 3, s: s_1_29, substring_i: -8, result: 1, function: 0 }, { s_size: 5, s: s_1_30, substring_i: -1, result: 1, function: 0 }, { s_size: 6, s: s_1_31, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_1_32, substring_i: -11, result: 1, function: 0 }, { s_size: 2, s: s_1_33, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_34, substring_i: 0, result: 3, function: 0 }, { s_size: 5, s: s_1_35, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_36, substring_i: -2, result: 1, function: 0 }, { s_size: 3, s: s_1_37, substring_i: 0, result: 1, function: 0 }]);
export const s_2_0: Ptr = byteArray([100 /* 'd' */, 100 /* 'd' */], 2);
export const s_2_1: Ptr = byteArray([103 /* 'g' */, 100 /* 'd' */], 2);
export const s_2_2: Ptr = byteArray([110 /* 'n' */, 110 /* 'n' */], 2);
export const s_2_3: Ptr = byteArray([100 /* 'd' */, 116 /* 't' */], 2);
export const s_2_4: Ptr = byteArray([103 /* 'g' */, 116 /* 't' */], 2);
export const s_2_5: Ptr = byteArray([107 /* 'k' */, 116 /* 't' */], 2);
export const s_2_6: Ptr = byteArray([116 /* 't' */, 116 /* 't' */], 2);
export const a_2: among[] = structArray(among, 7, [{ s_size: 2, s: s_2_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_1, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_2, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_3, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_4, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_5, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_6, substring_i: 0, result: -1, function: 0 }]);
export const s_3_0: Ptr = byteArray([105 /* 'i' */, 103 /* 'g' */], 2);
export const s_3_1: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */, 103 /* 'g' */], 3);
export const s_3_2: Ptr = byteArray([101 /* 'e' */, 108 /* 'l' */, 115 /* 's' */], 3);
export const s_3_3: Ptr = byteArray([102 /* 'f' */, 117 /* 'u' */, 108 /* 'l' */, 108 /* 'l' */, 116 /* 't' */], 5);
export const s_3_4: Ptr = byteArray([0xc3, 0xb6, 115 /* 's' */, 116 /* 't' */], 4);
export const a_3: among[] = structArray(among, 5, [{ s_size: 2, s: s_3_0, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_1, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_3_2, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_3_3, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_3_4, substring_i: 0, result: 2, function: 0 }]);
export const g_v: Ptr = byteArray([17, 65, 16, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 24, 0, 32], 19);
export const g_s_ending: Ptr = byteArray([119, 127, 149], 3);
export const g_ost_ending: Ptr = byteArray([173, 58], 2);

export function r_mark_regions(z: SN_env): number {
  let i_x: number = 0;
  lab0: {
    (z as any as SN_local).i_p1 = z.l;
    {
      const v_1: number = z.c;
      {
        const ret: number = skip_utf8(z.p, z.c, z.l, 3);
        if (ret < 0) {
          return 0;
        }
        z.c = ret;
      }
      i_x = z.c;
      z.c = v_1;
    }
    {
      const ret: number = out_grouping_U(z, g_v, 97, 246, 1);
      if (ret < 0) {
        return 0;
      }
      z.c += ret;
    }
    {
      const ret: number = in_grouping_U(z, g_v, 97, 246, 1);
      if (ret < 0) {
        return 0;
      }
      z.c += ret;
    }
    (z as any as SN_local).i_p1 = z.c;
    if ((z as any as SN_local).i_p1 >= i_x) {
      break lab0;
    }
    (z as any as SN_local).i_p1 = i_x;
  }
  return 1;
}

export function r_et_condition(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  {
    lab0: {
      v_1 = z.l - z.c;
      if (out_grouping_b_U(z, g_v, 97, 246, 0)) {
        return 0;
      }
      if (in_grouping_b_U(z, g_v, 97, 246, 0)) {
        return 0;
      }
      if (z.c > z.lb) {
        break lab0;
      }
      return 0;
    }
    z.c = z.l - v_1;
    {
      lab1: {
        v_2 = z.l - z.c;
        if (z.c <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (1059076 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
          break lab1;
        }
        if (find_among_b(z, firstOf(a_0), 21, null) === 0) {
          break lab1;
        }
        return 0;
      }
      z.c = z.l - v_2;
    }
  }
  return 1;
}

export function r_main_suffix(z: SN_env): number {
  let v_2: number = 0;
  let among_var: number = 0;
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    z.ket = z.c;
    if (z.c <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (1851442 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
      z.lb = v_1;
      return 0;
    }
    among_var = find_among_b(z, firstOf(a_1), 38, null);
    if (among_var === 0) {
      z.lb = v_1;
      return 0;
    }
    z.bra = z.c;
    z.lb = v_1;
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
          v_2 = z.l - z.c;
          if (eq_s_b(z, 2, s_0) === 0) {
            break lab0;
          }
          {
            const ret: number = r_et_condition(z);
            if (ret === 0) {
              break lab0;
            }
            if (ret < 0) {
              return ret;
            }
          }
          z.bra = z.c;
          break;
        }
        z.c = z.l - v_2;
        if (in_grouping_b_U(z, g_s_ending, 98, 121, 0)) {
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
    case 3:
      {
        const ret: number = r_et_condition(z);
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

export function r_consonant_pair(z: SN_env): number {
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    {
      const v_2: number = z.l - z.c;
      if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (1064976 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
        z.lb = v_1;
        return 0;
      }
      if (find_among_b(z, firstOf(a_2), 7, null) === 0) {
        z.lb = v_1;
        return 0;
      }
      z.c = z.l - v_2;
      z.ket = z.c;
      {
        const ret: number = skip_b_utf8(z.p, z.c, z.lb, 1);
        if (ret < 0) {
          z.lb = v_1;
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
    }
    z.lb = v_1;
  }
  return 1;
}

export function r_other_suffix(z: SN_env): number {
  let among_var: number = 0;
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    z.ket = z.c;
    if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (1572992 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
      z.lb = v_1;
      return 0;
    }
    among_var = find_among_b(z, firstOf(a_3), 5, null);
    if (among_var === 0) {
      z.lb = v_1;
      return 0;
    }
    z.bra = z.c;
    z.lb = v_1;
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
      if (in_grouping_b_U(z, g_ost_ending, 105, 118, 0)) {
        return 0;
      }
      {
        const ret: number = slice_from_s(z, 3, s_1);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 3:
      {
        const ret: number = slice_from_s(z, 4, s_2);
        if (ret < 0) {
          return ret;
        }
      }
      break;
  }
  return 1;
}

export function swedish_UTF_8_stem(z: SN_env): number {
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
    const v_2: number = z.l - z.c;
    {
      const ret: number = r_main_suffix(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_2;
  }
  {
    const v_3: number = z.l - z.c;
    {
      const ret: number = r_consonant_pair(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_3;
  }
  {
    const v_4: number = z.l - z.c;
    {
      const ret: number = r_other_suffix(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_4;
  }
  z.c = z.lb;
  return 1;
}

export function swedish_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).i_p1 = 0;
  }
  return z;
}

export function swedish_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
