// Generated from german.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { eq_s_b, find_among, find_among_b, in_grouping_U, in_grouping_b_U, out_grouping_U, skip_b_utf8, skip_utf8, slice_del, slice_from_s } from './utilities.ts';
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

export const s_0: Ptr = byteArray([85 /* 'U' */], 1);
export const s_1: Ptr = byteArray([89 /* 'Y' */], 1);
export const s_2: Ptr = byteArray([115 /* 's' */, 115 /* 's' */], 2);
export const s_3: Ptr = byteArray([0xc3, 0xa4], 2);
export const s_4: Ptr = byteArray([0xc3, 0xb6], 2);
export const s_5: Ptr = byteArray([0xc3, 0xbc], 2);
export const s_6: Ptr = byteArray([121 /* 'y' */], 1);
export const s_7: Ptr = byteArray([117 /* 'u' */], 1);
export const s_8: Ptr = byteArray([97 /* 'a' */], 1);
export const s_9: Ptr = byteArray([111 /* 'o' */], 1);
export const s_10: Ptr = byteArray([115 /* 's' */, 121 /* 'y' */, 115 /* 's' */, 116 /* 't' */], 4);
export const s_11: Ptr = byteArray([110 /* 'n' */, 105 /* 'i' */, 115 /* 's' */], 3);
export const s_12: Ptr = byteArray([108 /* 'l' */], 1);
export const s_13: Ptr = byteArray([105 /* 'i' */, 103 /* 'g' */], 2);
export const s_14: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */], 2);
export const s_15: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */], 2);
export const s_0_1: Ptr = byteArray([97 /* 'a' */, 101 /* 'e' */], 2);
export const s_0_2: Ptr = byteArray([111 /* 'o' */, 101 /* 'e' */], 2);
export const s_0_3: Ptr = byteArray([113 /* 'q' */, 117 /* 'u' */], 2);
export const s_0_4: Ptr = byteArray([117 /* 'u' */, 101 /* 'e' */], 2);
export const s_0_5: Ptr = byteArray([0xc3, 0x9f], 2);
export const a_0: among[] = structArray(among, 6, [{ s_size: 0, s: null, substring_i: 0, result: 5, function: 0 }, { s_size: 2, s: s_0_1, substring_i: -1, result: 2, function: 0 }, { s_size: 2, s: s_0_2, substring_i: -2, result: 3, function: 0 }, { s_size: 2, s: s_0_3, substring_i: -3, result: -1, function: 0 }, { s_size: 2, s: s_0_4, substring_i: -4, result: 4, function: 0 }, { s_size: 2, s: s_0_5, substring_i: -5, result: 1, function: 0 }]);
export const s_1_1: Ptr = byteArray([85 /* 'U' */], 1);
export const s_1_2: Ptr = byteArray([89 /* 'Y' */], 1);
export const s_1_3: Ptr = byteArray([0xc3, 0xa4], 2);
export const s_1_4: Ptr = byteArray([0xc3, 0xb6], 2);
export const s_1_5: Ptr = byteArray([0xc3, 0xbc], 2);
export const a_1: among[] = structArray(among, 6, [{ s_size: 0, s: null, substring_i: 0, result: 5, function: 0 }, { s_size: 1, s: s_1_1, substring_i: -1, result: 2, function: 0 }, { s_size: 1, s: s_1_2, substring_i: -2, result: 1, function: 0 }, { s_size: 2, s: s_1_3, substring_i: -3, result: 3, function: 0 }, { s_size: 2, s: s_1_4, substring_i: -4, result: 4, function: 0 }, { s_size: 2, s: s_1_5, substring_i: -5, result: 2, function: 0 }]);
export const s_2_0: Ptr = byteArray([101 /* 'e' */], 1);
export const s_2_1: Ptr = byteArray([101 /* 'e' */, 109 /* 'm' */], 2);
export const s_2_2: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */], 2);
export const s_2_3: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 105 /* 'i' */, 110 /* 'n' */, 110 /* 'n' */, 101 /* 'e' */, 110 /* 'n' */], 7);
export const s_2_4: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 105 /* 'i' */, 110 /* 'n' */], 4);
export const s_2_5: Ptr = byteArray([108 /* 'l' */, 110 /* 'n' */], 2);
export const s_2_6: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 110 /* 'n' */], 3);
export const s_2_7: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */], 2);
export const s_2_8: Ptr = byteArray([115 /* 's' */], 1);
export const s_2_9: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */], 2);
export const s_2_10: Ptr = byteArray([108 /* 'l' */, 110 /* 'n' */, 115 /* 's' */], 3);
export const a_2: among[] = structArray(among, 11, [{ s_size: 1, s: s_2_0, substring_i: 0, result: 3, function: 0 }, { s_size: 2, s: s_2_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_2_2, substring_i: 0, result: 3, function: 0 }, { s_size: 7, s: s_2_3, substring_i: -1, result: 2, function: 0 }, { s_size: 4, s: s_2_4, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_2_5, substring_i: 0, result: 5, function: 0 }, { s_size: 3, s: s_2_6, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_2_7, substring_i: 0, result: 2, function: 0 }, { s_size: 1, s: s_2_8, substring_i: 0, result: 4, function: 0 }, { s_size: 2, s: s_2_9, substring_i: -1, result: 3, function: 0 }, { s_size: 3, s: s_2_10, substring_i: -2, result: 5, function: 0 }]);
export const s_3_0: Ptr = byteArray([116 /* 't' */, 105 /* 'i' */, 99 /* 'c' */, 107 /* 'k' */], 4);
export const s_3_1: Ptr = byteArray([112 /* 'p' */, 108 /* 'l' */, 97 /* 'a' */, 110 /* 'n' */], 4);
export const s_3_2: Ptr = byteArray([103 /* 'g' */, 101 /* 'e' */, 111 /* 'o' */, 114 /* 'r' */, 100 /* 'd' */, 110 /* 'n' */], 6);
export const s_3_3: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 116 /* 't' */, 101 /* 'e' */, 114 /* 'r' */, 110 /* 'n' */], 6);
export const s_3_4: Ptr = byteArray([116 /* 't' */, 114 /* 'r' */], 2);
export const a_3: among[] = structArray(among, 5, [{ s_size: 4, s: s_3_0, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_3_1, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_3_2, substring_i: 0, result: -1, function: 0 }, { s_size: 6, s: s_3_3, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_3_4, substring_i: 0, result: -1, function: 0 }]);
export const s_4_0: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */], 2);
export const s_4_1: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */], 2);
export const s_4_2: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */], 2);
export const s_4_3: Ptr = byteArray([115 /* 's' */, 116 /* 't' */], 2);
export const s_4_4: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */, 116 /* 't' */], 3);
export const a_4: among[] = structArray(among, 5, [{ s_size: 2, s: s_4_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_2, substring_i: 0, result: 3, function: 0 }, { s_size: 2, s: s_4_3, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_4_4, substring_i: -1, result: 1, function: 0 }]);
export const s_5_0: Ptr = byteArray([105 /* 'i' */, 103 /* 'g' */], 2);
export const s_5_1: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */, 99 /* 'c' */, 104 /* 'h' */], 4);
export const a_5: among[] = structArray(among, 2, [{ s_size: 2, s: s_5_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_5_1, substring_i: 0, result: 1, function: 0 }]);
export const s_6_0: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */], 3);
export const s_6_1: Ptr = byteArray([105 /* 'i' */, 103 /* 'g' */], 2);
export const s_6_2: Ptr = byteArray([117 /* 'u' */, 110 /* 'n' */, 103 /* 'g' */], 3);
export const s_6_3: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */, 99 /* 'c' */, 104 /* 'h' */], 4);
export const s_6_4: Ptr = byteArray([105 /* 'i' */, 115 /* 's' */, 99 /* 'c' */, 104 /* 'h' */], 4);
export const s_6_5: Ptr = byteArray([105 /* 'i' */, 107 /* 'k' */], 2);
export const s_6_6: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 105 /* 'i' */, 116 /* 't' */], 4);
export const s_6_7: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */, 105 /* 'i' */, 116 /* 't' */], 4);
export const a_6: among[] = structArray(among, 8, [{ s_size: 3, s: s_6_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_6_1, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_6_2, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_6_3, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_6_4, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_6_5, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_6_6, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_6_7, substring_i: 0, result: 4, function: 0 }]);
export const g_v: Ptr = byteArray([17, 65, 16, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 8, 0, 32, 8], 20);
export const g_et_ending: Ptr = byteArray([1, 128, 198, 227, 32, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128], 18);
export const g_s_ending: Ptr = byteArray([117, 30, 5], 3);
export const g_st_ending: Ptr = byteArray([117, 30, 4], 3);

export function r_prelude(z: SN_env): number {
  let v_2: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  let among_var: number = 0;
  {
    const v_1: number = z.c;
    while (true) {
      lab0: {
        v_2 = z.c;
        while (true) {
          lab1: {
            v_3 = z.c;
            if (in_grouping_U(z, g_v, 97, 252, 0)) {
              break lab1;
            }
            z.bra = z.c;
            do {
              lab2: {
                v_4 = z.c;
                if (z.c === z.l || z.p.$u8(z.c) !== 117 /* 'u' */) {
                  break lab2;
                }
                z.c++;
                z.ket = z.c;
                if (in_grouping_U(z, g_v, 97, 252, 0)) {
                  break lab2;
                }
                {
                  const ret: number = slice_from_s(z, 1, s_0);
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              }
              z.c = v_4;
              if (z.c === z.l || z.p.$u8(z.c) !== 121 /* 'y' */) {
                break lab1;
              }
              z.c++;
              z.ket = z.c;
              if (in_grouping_U(z, g_v, 97, 252, 0)) {
                break lab1;
              }
              {
                const ret: number = slice_from_s(z, 1, s_1);
                if (ret < 0) {
                  return ret;
                }
              }
            } while (false);
            z.c = v_3;
            break;
          }
          z.c = v_3;
          {
            const ret: number = skip_utf8(z.p, z.c, z.l, 1);
            if (ret < 0) {
              break lab0;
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
  while (true) {
    lab3: {
      v_5 = z.c;
      z.bra = z.c;
      among_var = find_among(z, firstOf(a_0), 6, null);
      z.ket = z.c;
      switch (among_var) {
        case 1:
          {
            const ret: number = slice_from_s(z, 2, s_2);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 2:
          {
            const ret: number = slice_from_s(z, 2, s_3);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 3:
          {
            const ret: number = slice_from_s(z, 2, s_4);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 4:
          {
            const ret: number = slice_from_s(z, 2, s_5);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 5:
          {
            const ret: number = skip_utf8(z.p, z.c, z.l, 1);
            if (ret < 0) {
              break lab3;
            }
            z.c = ret;
          }
          break;
      }
      continue;
    }
    z.c = v_5;
    break;
  }
  return 1;
}

export function r_mark_regions(z: SN_env): number {
  let i_x: number = 0;
  lab0: {
    (z as any as SN_local).i_p1 = z.l;
    (z as any as SN_local).i_p2 = z.l;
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
      const ret: number = out_grouping_U(z, g_v, 97, 252, 1);
      if (ret < 0) {
        return 0;
      }
      z.c += ret;
    }
    {
      const ret: number = in_grouping_U(z, g_v, 97, 252, 1);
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
  {
    const ret: number = out_grouping_U(z, g_v, 97, 252, 1);
    if (ret < 0) {
      return 0;
    }
    z.c += ret;
  }
  {
    const ret: number = in_grouping_U(z, g_v, 97, 252, 1);
    if (ret < 0) {
      return 0;
    }
    z.c += ret;
  }
  (z as any as SN_local).i_p2 = z.c;
  return 1;
}

export function r_postlude(z: SN_env): number {
  let v_1: number = 0;
  let among_var: number = 0;
  while (true) {
    lab0: {
      v_1 = z.c;
      z.bra = z.c;
      among_var = find_among(z, firstOf(a_1), 6, null);
      z.ket = z.c;
      switch (among_var) {
        case 1:
          {
            const ret: number = slice_from_s(z, 1, s_6);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 2:
          {
            const ret: number = slice_from_s(z, 1, s_7);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 3:
          {
            const ret: number = slice_from_s(z, 1, s_8);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 4:
          {
            const ret: number = slice_from_s(z, 1, s_9);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 5:
          {
            const ret: number = skip_utf8(z.p, z.c, z.l, 1);
            if (ret < 0) {
              break lab0;
            }
            z.c = ret;
          }
          break;
      }
      continue;
    }
    z.c = v_1;
    break;
  }
  return 1;
}

export function r_R1(z: SN_env): number {
  return +((z as any as SN_local).i_p1 <= z.c);
}

export function r_R2(z: SN_env): number {
  return +((z as any as SN_local).i_p2 <= z.c);
}

export function r_standard_suffix(z: SN_env): number {
  let v_1: number = 0;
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
  let among_var: number = 0;
  {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      if (z.c <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (811040 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
        break lab0;
      }
      among_var = find_among_b(z, firstOf(a_2), 11, null);
      if (among_var === 0) {
        break lab0;
      }
      z.bra = z.c;
      {
        const ret: number = r_R1(z);
        if (ret === 0) {
          break lab0;
        }
        if (ret < 0) {
          return ret;
        }
      }
      switch (among_var) {
        case 1:
          {
            lab1: {
              v_2 = z.l - z.c;
              if (eq_s_b(z, 4, s_10) === 0) {
                break lab1;
              }
              break lab0;
            }
            z.c = z.l - v_2;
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
            const ret: number = slice_del(z);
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
          {
            lab2: {
              v_3 = z.l - z.c;
              z.ket = z.c;
              if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 115 /* 's' */) {
                z.c = z.l - v_3;
                break lab2;
              }
              z.c--;
              z.bra = z.c;
              if (eq_s_b(z, 3, s_11) === 0) {
                z.c = z.l - v_3;
                break lab2;
              }
              {
                const ret: number = slice_del(z);
                if (ret < 0) {
                  return ret;
                }
              }
            }
          }
          break;
        case 4:
          if (in_grouping_b_U(z, g_s_ending, 98, 116, 0)) {
            break lab0;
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
            const ret: number = slice_from_s(z, 1, s_12);
            if (ret < 0) {
              return ret;
            }
          }
          break;
      }
    }
    z.c = z.l - v_1;
  }
  {
    lab3: {
      v_4 = z.l - z.c;
      z.ket = z.c;
      if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (1327104 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
        break lab3;
      }
      among_var = find_among_b(z, firstOf(a_4), 5, null);
      if (among_var === 0) {
        break lab3;
      }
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
          if (in_grouping_b_U(z, g_st_ending, 98, 116, 0)) {
            break lab3;
          }
          {
            const ret: number = skip_b_utf8(z.p, z.c, z.lb, 3);
            if (ret < 0) {
              break lab3;
            }
            z.c = ret;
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
            const v_5: number = z.l - z.c;
            if (in_grouping_b_U(z, g_et_ending, 85, 228, 0)) {
              break lab3;
            }
            z.c = z.l - v_5;
          }
          {
            lab4: {
              v_6 = z.l - z.c;
              if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (280576 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
                break lab4;
              }
              if (find_among_b(z, firstOf(a_3), 5, null) === 0) {
                break lab4;
              }
              break lab3;
            }
            z.c = z.l - v_6;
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
    z.c = z.l - v_4;
  }
  {
    lab5: {
      v_7 = z.l - z.c;
      z.ket = z.c;
      if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (1051024 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
        break lab5;
      }
      among_var = find_among_b(z, firstOf(a_6), 8, null);
      if (among_var === 0) {
        break lab5;
      }
      z.bra = z.c;
      {
        const ret: number = r_R2(z);
        if (ret === 0) {
          break lab5;
        }
        if (ret < 0) {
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
          {
            lab6: {
              v_8 = z.l - z.c;
              z.ket = z.c;
              if (eq_s_b(z, 2, s_13) === 0) {
                z.c = z.l - v_8;
                break lab6;
              }
              z.bra = z.c;
              {
                lab7: {
                  v_9 = z.l - z.c;
                  if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 101 /* 'e' */) {
                    break lab7;
                  }
                  z.c--;
                  {
                    z.c = z.l - v_8;
                    break lab6;
                  }
                }
                z.c = z.l - v_9;
              }
              {
                const ret: number = r_R2(z);
                if (ret === 0) {
                  z.c = z.l - v_8;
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
            }
          }
          break;
        case 2:
          {
            lab8: {
              v_10 = z.l - z.c;
              if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 101 /* 'e' */) {
                break lab8;
              }
              z.c--;
              break lab5;
            }
            z.c = z.l - v_10;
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
            const ret: number = slice_del(z);
            if (ret < 0) {
              return ret;
            }
          }
          {
            lab9: {
              v_11 = z.l - z.c;
              z.ket = z.c;
              do {
                lab10: {
                  v_12 = z.l - z.c;
                  if (eq_s_b(z, 2, s_14) === 0) {
                    break lab10;
                  }
                  break;
                }
                z.c = z.l - v_12;
                if (eq_s_b(z, 2, s_15) === 0) {
                  z.c = z.l - v_11;
                  break lab9;
                }
              } while (false);
              z.bra = z.c;
              {
                const ret: number = r_R1(z);
                if (ret === 0) {
                  z.c = z.l - v_11;
                  break lab9;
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
            }
          }
          break;
        case 4:
          {
            const ret: number = slice_del(z);
            if (ret < 0) {
              return ret;
            }
          }
          {
            lab11: {
              v_13 = z.l - z.c;
              z.ket = z.c;
              if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 103 && z.p.$u8(z.c - 1) !== 104) {
                z.c = z.l - v_13;
                break lab11;
              }
              if (find_among_b(z, firstOf(a_5), 2, null) === 0) {
                z.c = z.l - v_13;
                break lab11;
              }
              z.bra = z.c;
              {
                const ret: number = r_R2(z);
                if (ret === 0) {
                  z.c = z.l - v_13;
                  break lab11;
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
            }
          }
          break;
      }
    }
    z.c = z.l - v_7;
  }
  return 1;
}

export function german_UTF_8_stem(z: SN_env): number {
  {
    const v_1: number = z.c;
    {
      const ret: number = r_prelude(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_1;
  }
  {
    const v_2: number = z.c;
    {
      const ret: number = r_mark_regions(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_2;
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
  {
    const v_3: number = z.c;
    {
      const ret: number = r_postlude(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = v_3;
  }
  return 1;
}

export function german_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).i_p2 = 0;
    (z as any as SN_local).i_p1 = 0;
  }
  return z;
}

export function german_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
