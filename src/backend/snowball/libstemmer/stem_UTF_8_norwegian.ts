// Generated from norwegian.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { find_among_b, in_grouping_U, in_grouping_b_U, out_grouping_U, out_grouping_b_U, skip_b_utf8, skip_utf8, slice_del, slice_from_s } from './utilities.ts';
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

export const s_0: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */], 2);
export const s_0_1: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 100 /* 'd' */], 3);
export const s_0_2: Ptr = byteArray([107 /* 'k' */, 107 /* 'k' */], 2);
export const s_0_3: Ptr = byteArray([110 /* 'n' */, 107 /* 'k' */], 2);
export const s_0_4: Ptr = byteArray([97 /* 'a' */, 109 /* 'm' */, 109 /* 'm' */], 3);
export const s_0_5: Ptr = byteArray([111 /* 'o' */, 109 /* 'm' */, 109 /* 'm' */], 3);
export const s_0_6: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */, 112 /* 'p' */], 3);
export const s_0_7: Ptr = byteArray([115 /* 's' */, 107 /* 'k' */, 97 /* 'a' */, 112 /* 'p' */], 4);
export const s_0_8: Ptr = byteArray([112 /* 'p' */, 112 /* 'p' */], 2);
export const s_0_9: Ptr = byteArray([108 /* 'l' */, 116 /* 't' */], 2);
export const s_0_10: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 116 /* 't' */], 3);
export const s_0_11: Ptr = byteArray([0xc3, 0xb8, 115 /* 's' */, 116 /* 't' */], 4);
export const s_0_12: Ptr = byteArray([118 /* 'v' */], 1);
export const s_0_13: Ptr = byteArray([104 /* 'h' */, 97 /* 'a' */, 118 /* 'v' */], 3);
export const s_0_14: Ptr = byteArray([103 /* 'g' */, 105 /* 'i' */, 118 /* 'v' */], 3);
export const a_0: among[] = structArray(among, 15, [{ s_size: 0, s: null, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_0_1, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_0_2, substring_i: -2, result: -1, function: 0 }, { s_size: 2, s: s_0_3, substring_i: -3, result: -1, function: 0 }, { s_size: 3, s: s_0_4, substring_i: -4, result: -1, function: 0 }, { s_size: 3, s: s_0_5, substring_i: -5, result: -1, function: 0 }, { s_size: 3, s: s_0_6, substring_i: -6, result: -1, function: 0 }, { s_size: 4, s: s_0_7, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_0_8, substring_i: -8, result: -1, function: 0 }, { s_size: 2, s: s_0_9, substring_i: -9, result: -1, function: 0 }, { s_size: 3, s: s_0_10, substring_i: -10, result: -1, function: 0 }, { s_size: 4, s: s_0_11, substring_i: -11, result: -1, function: 0 }, { s_size: 1, s: s_0_12, substring_i: -12, result: -1, function: 0 }, { s_size: 3, s: s_0_13, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_0_14, substring_i: -2, result: 1, function: 0 }]);
export const s_1_0: Ptr = byteArray([97 /* 'a' */], 1);
export const s_1_1: Ptr = byteArray([101 /* 'e' */], 1);
export const s_1_2: Ptr = byteArray([101 /* 'e' */, 100 /* 'd' */, 101 /* 'e' */], 3);
export const s_1_3: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 100 /* 'd' */, 101 /* 'e' */], 4);
export const s_1_4: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 101 /* 'e' */], 4);
export const s_1_5: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */, 101 /* 'e' */], 3);
export const s_1_6: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 101 /* 'e' */], 3);
export const s_1_7: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 116 /* 't' */, 101 /* 'e' */, 110 /* 'n' */, 101 /* 'e' */], 6);
export const s_1_8: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 116 /* 't' */, 101 /* 'e' */], 4);
export const s_1_9: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */], 2);
export const s_1_10: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 116 /* 't' */, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_1_11: Ptr = byteArray([97 /* 'a' */, 114 /* 'r' */], 2);
export const s_1_12: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */], 2);
export const s_1_13: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 116 /* 't' */, 101 /* 'e' */, 114 /* 'r' */], 5);
export const s_1_14: Ptr = byteArray([115 /* 's' */], 1);
export const s_1_15: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */], 2);
export const s_1_16: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */], 2);
export const s_1_17: Ptr = byteArray([101 /* 'e' */, 100 /* 'd' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_1_18: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_1_19: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_1_20: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 116 /* 't' */, 101 /* 'e' */, 110 /* 'n' */, 101 /* 'e' */, 115 /* 's' */], 7);
export const s_1_21: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 115 /* 's' */], 3);
export const s_1_22: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 116 /* 't' */, 101 /* 'e' */, 110 /* 'n' */, 115 /* 's' */], 6);
export const s_1_23: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 115 /* 's' */], 3);
export const s_1_24: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */, 115 /* 's' */], 3);
export const s_1_25: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */], 2);
export const s_1_26: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 116 /* 't' */], 3);
export const s_1_27: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 116 /* 't' */], 3);
export const s_1_28: Ptr = byteArray([97 /* 'a' */, 115 /* 's' */, 116 /* 't' */], 3);
export const a_1: among[] = structArray(among, 29, [{ s_size: 1, s: s_1_0, substring_i: 0, result: 1, function: 0 }, { s_size: 1, s: s_1_1, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_2, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_3, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_1_4, substring_i: -3, result: 1, function: 0 }, { s_size: 3, s: s_1_5, substring_i: -4, result: 1, function: 0 }, { s_size: 3, s: s_1_6, substring_i: -5, result: 1, function: 0 }, { s_size: 6, s: s_1_7, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_1_8, substring_i: -7, result: 4, function: 0 }, { s_size: 2, s: s_1_9, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_10, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_1_11, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_12, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_1_13, substring_i: -1, result: 1, function: 0 }, { s_size: 1, s: s_1_14, substring_i: 0, result: 3, function: 0 }, { s_size: 2, s: s_1_15, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_1_16, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_1_17, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_1_18, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_1_19, substring_i: -3, result: 1, function: 0 }, { s_size: 7, s: s_1_20, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_21, substring_i: -7, result: 1, function: 0 }, { s_size: 6, s: s_1_22, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_23, substring_i: -9, result: 2, function: 0 }, { s_size: 3, s: s_1_24, substring_i: -10, result: 1, function: 0 }, { s_size: 2, s: s_1_25, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_1_26, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_1_27, substring_i: 0, result: 4, function: 0 }, { s_size: 3, s: s_1_28, substring_i: 0, result: 1, function: 0 }]);
export const s_2_0: Ptr = byteArray([100 /* 'd' */, 116 /* 't' */], 2);
export const s_2_1: Ptr = byteArray([118 /* 'v' */, 116 /* 't' */], 2);
export const a_2: among[] = structArray(among, 2, [{ s_size: 2, s: s_2_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_1, substring_i: 0, result: -1, function: 0 }]);
export const s_3_0: Ptr = byteArray([108 /* 'l' */, 101 /* 'e' */, 103 /* 'g' */], 3);
export const s_3_1: Ptr = byteArray([101 /* 'e' */, 108 /* 'l' */, 101 /* 'e' */, 103 /* 'g' */], 4);
export const s_3_2: Ptr = byteArray([105 /* 'i' */, 103 /* 'g' */], 2);
export const s_3_3: Ptr = byteArray([101 /* 'e' */, 105 /* 'i' */, 103 /* 'g' */], 3);
export const s_3_4: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */, 103 /* 'g' */], 3);
export const s_3_5: Ptr = byteArray([101 /* 'e' */, 108 /* 'l' */, 105 /* 'i' */, 103 /* 'g' */], 4);
export const s_3_6: Ptr = byteArray([101 /* 'e' */, 108 /* 'l' */, 115 /* 's' */], 3);
export const s_3_7: Ptr = byteArray([108 /* 'l' */, 111 /* 'o' */, 118 /* 'v' */], 3);
export const s_3_8: Ptr = byteArray([101 /* 'e' */, 108 /* 'l' */, 111 /* 'o' */, 118 /* 'v' */], 4);
export const s_3_9: Ptr = byteArray([115 /* 's' */, 108 /* 'l' */, 111 /* 'o' */, 118 /* 'v' */], 4);
export const s_3_10: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 116 /* 't' */, 115 /* 's' */, 108 /* 'l' */, 111 /* 'o' */, 118 /* 'v' */], 7);
export const a_3: among[] = structArray(among, 11, [{ s_size: 3, s: s_3_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_1, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_3_2, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_3, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_3_4, substring_i: -2, result: 1, function: 0 }, { s_size: 4, s: s_3_5, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_3_6, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_7, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_3_8, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_3_9, substring_i: -2, result: 1, function: 0 }, { s_size: 7, s: s_3_10, substring_i: -1, result: 1, function: 0 }]);
export const g_v: Ptr = byteArray([17, 65, 16, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 48, 2, 142], 19);
export const g_s_ending: Ptr = byteArray([119, 125, 148, 1], 4);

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
      const ret: number = out_grouping_U(z, g_v, 97, 248, 1);
      if (ret < 0) {
        return 0;
      }
      z.c += ret;
    }
    {
      const ret: number = in_grouping_U(z, g_v, 97, 248, 1);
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

export function r_main_suffix(z: SN_env): number {
  let v_2: number = 0;
  let v_3: number = 0;
  let among_var: number = 0;
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    z.ket = z.c;
    if (z.c <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (1851426 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
      z.lb = v_1;
      return 0;
    }
    among_var = find_among_b(z, firstOf(a_1), 29, null);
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
      if (z.c <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (5318672 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
        among_var = 1;
      } else {
        among_var = find_among_b(z, firstOf(a_0), 15, null);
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
      }
      break;
    case 3:
      do {
        lab0: {
          v_2 = z.l - z.c;
          if (in_grouping_b_U(z, g_s_ending, 98, 122, 0)) {
            break lab0;
          }
          break;
        }
        lab1: {
          z.c = z.l - v_2;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 114 /* 'r' */) {
            break lab1;
          }
          z.c--;
          {
            lab2: {
              v_3 = z.l - z.c;
              if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 101 /* 'e' */) {
                break lab2;
              }
              z.c--;
              break lab1;
            }
            z.c = z.l - v_3;
          }
          break;
        }
        z.c = z.l - v_2;
        if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 107 /* 'k' */) {
          return 0;
        }
        z.c--;
        if (out_grouping_b_U(z, g_v, 97, 248, 0)) {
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
    case 4:
      {
        const ret: number = slice_from_s(z, 2, s_0);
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
    const v_1: number = z.l - z.c;
    {
      let v_2: number = 0;
      if (z.c < (z as any as SN_local).i_p1) {
        return 0;
      }
      v_2 = z.lb;
      z.lb = (z as any as SN_local).i_p1;
      z.ket = z.c;
      if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 116) {
        z.lb = v_2;
        return 0;
      }
      if (find_among_b(z, firstOf(a_2), 2, null) === 0) {
        z.lb = v_2;
        return 0;
      }
      z.bra = z.c;
      z.lb = v_2;
    }
    z.c = z.l - v_1;
  }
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
  return 1;
}

export function r_other_suffix(z: SN_env): number {
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    z.ket = z.c;
    if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (4718720 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
      z.lb = v_1;
      return 0;
    }
    if (find_among_b(z, firstOf(a_3), 11, null) === 0) {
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

export function norwegian_UTF_8_stem(z: SN_env): number {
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

export function norwegian_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).i_p1 = 0;
  }
  return z;
}

export function norwegian_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
