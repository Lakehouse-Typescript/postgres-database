// Generated from dutch_porter.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { eq_s_b, find_among, find_among_b, in_grouping_U, out_grouping_U, out_grouping_b_U, skip_b_utf8, skip_utf8, slice_del, slice_from_s } from './utilities.ts';
import { SN_env } from '../../../include/snowball/libstemmer/api.ts';
import { among } from '../../../include/snowball/libstemmer/snowball_runtime.ts';
import { Layout, Ptr, bare, byteArray, elemAt, firstOf, sizeof, structArray } from '../../../runtime/c.ts';

export class SN_local extends bare(SN_env) {
  i_p2: number = 0;
  i_p1: number = 0;
  b_e_found: number = 0;
  constructor() { super(); this.p$v = null; this.p$p = null; this.c = 0; this.l = 0; this.lb = 0; this.bra = 0; this.ket = 0; this.af = 0; }
  $copy(s: any): void { super.$copy(s); this.i_p2 = s.i_p2; this.i_p1 = s.i_p1; this.b_e_found = s.b_e_found; }
  $clear(): void { super.$clear(); this.i_p2 = 0; this.i_p1 = 0; this.b_e_found = 0; }
  static at(p: SN_local, i: number): SN_local { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["i_p2", 32, "i32", 0], ["i_p1", 36, "i32", 0], ["b_e_found", 40, "u8", 0]];
}

export const s_0: Ptr = byteArray([97 /* 'a' */], 1);
export const s_1: Ptr = byteArray([101 /* 'e' */], 1);
export const s_2: Ptr = byteArray([105 /* 'i' */], 1);
export const s_3: Ptr = byteArray([111 /* 'o' */], 1);
export const s_4: Ptr = byteArray([117 /* 'u' */], 1);
export const s_5: Ptr = byteArray([89 /* 'Y' */], 1);
export const s_6: Ptr = byteArray([73 /* 'I' */], 1);
export const s_7: Ptr = byteArray([89 /* 'Y' */], 1);
export const s_8: Ptr = byteArray([121 /* 'y' */], 1);
export const s_9: Ptr = byteArray([105 /* 'i' */], 1);
export const s_10: Ptr = byteArray([103 /* 'g' */, 101 /* 'e' */, 109 /* 'm' */], 3);
export const s_11: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 105 /* 'i' */, 100 /* 'd' */], 4);
export const s_12: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 105 /* 'i' */, 100 /* 'd' */], 4);
export const s_13: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */], 2);
export const s_14: Ptr = byteArray([105 /* 'i' */, 103 /* 'g' */], 2);
export const s_0_1: Ptr = byteArray([0xc3, 0xa1], 2);
export const s_0_2: Ptr = byteArray([0xc3, 0xa4], 2);
export const s_0_3: Ptr = byteArray([0xc3, 0xa9], 2);
export const s_0_4: Ptr = byteArray([0xc3, 0xab], 2);
export const s_0_5: Ptr = byteArray([0xc3, 0xad], 2);
export const s_0_6: Ptr = byteArray([0xc3, 0xaf], 2);
export const s_0_7: Ptr = byteArray([0xc3, 0xb3], 2);
export const s_0_8: Ptr = byteArray([0xc3, 0xb6], 2);
export const s_0_9: Ptr = byteArray([0xc3, 0xba], 2);
export const s_0_10: Ptr = byteArray([0xc3, 0xbc], 2);
export const a_0: among[] = structArray(among, 11, [{ s_size: 0, s: null, substring_i: 0, result: 6, function: 0 }, { s_size: 2, s: s_0_1, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_0_2, substring_i: -2, result: 1, function: 0 }, { s_size: 2, s: s_0_3, substring_i: -3, result: 2, function: 0 }, { s_size: 2, s: s_0_4, substring_i: -4, result: 2, function: 0 }, { s_size: 2, s: s_0_5, substring_i: -5, result: 3, function: 0 }, { s_size: 2, s: s_0_6, substring_i: -6, result: 3, function: 0 }, { s_size: 2, s: s_0_7, substring_i: -7, result: 4, function: 0 }, { s_size: 2, s: s_0_8, substring_i: -8, result: 4, function: 0 }, { s_size: 2, s: s_0_9, substring_i: -9, result: 5, function: 0 }, { s_size: 2, s: s_0_10, substring_i: -10, result: 5, function: 0 }]);
export const s_1_1: Ptr = byteArray([73 /* 'I' */], 1);
export const s_1_2: Ptr = byteArray([89 /* 'Y' */], 1);
export const a_1: among[] = structArray(among, 3, [{ s_size: 0, s: null, substring_i: 0, result: 3, function: 0 }, { s_size: 1, s: s_1_1, substring_i: -1, result: 2, function: 0 }, { s_size: 1, s: s_1_2, substring_i: -2, result: 1, function: 0 }]);
export const s_2_0: Ptr = byteArray([100 /* 'd' */, 100 /* 'd' */], 2);
export const s_2_1: Ptr = byteArray([107 /* 'k' */, 107 /* 'k' */], 2);
export const s_2_2: Ptr = byteArray([116 /* 't' */, 116 /* 't' */], 2);
export const a_2: among[] = structArray(among, 3, [{ s_size: 2, s: s_2_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_1, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_2_2, substring_i: 0, result: -1, function: 0 }]);
export const s_3_0: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 101 /* 'e' */], 3);
export const s_3_1: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */], 2);
export const s_3_2: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */], 2);
export const s_3_3: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 100 /* 'd' */, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_3_4: Ptr = byteArray([115 /* 's' */], 1);
export const a_3: among[] = structArray(among, 5, [{ s_size: 3, s: s_3_0, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_3_1, substring_i: 0, result: 3, function: 0 }, { s_size: 2, s: s_3_2, substring_i: 0, result: 2, function: 0 }, { s_size: 5, s: s_3_3, substring_i: -1, result: 1, function: 0 }, { s_size: 1, s: s_3_4, substring_i: 0, result: 3, function: 0 }]);
export const s_4_0: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */], 3);
export const s_4_1: Ptr = byteArray([105 /* 'i' */, 103 /* 'g' */], 2);
export const s_4_2: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 103 /* 'g' */], 3);
export const s_4_3: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */, 106 /* 'j' */, 107 /* 'k' */], 4);
export const s_4_4: Ptr = byteArray([98 /* 'b' */, 97 /* 'a' */, 97 /* 'a' */, 114 /* 'r' */], 4);
export const s_4_5: Ptr = byteArray([98 /* 'b' */, 97 /* 'a' */, 114 /* 'r' */], 3);
export const a_4: among[] = structArray(among, 6, [{ s_size: 3, s: s_4_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_1, substring_i: 0, result: 2, function: 0 }, { s_size: 3, s: s_4_2, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_4_3, substring_i: 0, result: 3, function: 0 }, { s_size: 4, s: s_4_4, substring_i: 0, result: 4, function: 0 }, { s_size: 3, s: s_4_5, substring_i: 0, result: 5, function: 0 }]);
export const s_5_0: Ptr = byteArray([97 /* 'a' */, 97 /* 'a' */], 2);
export const s_5_1: Ptr = byteArray([101 /* 'e' */, 101 /* 'e' */], 2);
export const s_5_2: Ptr = byteArray([111 /* 'o' */, 111 /* 'o' */], 2);
export const s_5_3: Ptr = byteArray([117 /* 'u' */, 117 /* 'u' */], 2);
export const a_5: among[] = structArray(among, 4, [{ s_size: 2, s: s_5_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_5_1, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_5_2, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_5_3, substring_i: 0, result: -1, function: 0 }]);
export const g_v: Ptr = byteArray([17, 65, 16, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128], 17);
export const g_v_I: Ptr = byteArray([1, 0, 0, 17, 65, 16, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128], 20);
export const g_v_j: Ptr = byteArray([17, 67, 16, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128], 17);

export function r_prelude(z: SN_env): number {
  let v_2: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  let v_6: number = 0;
  let v_7: number = 0;
  let among_var: number = 0;
  {
    const v_1: number = z.c;
    while (true) {
      lab0: {
        v_2 = z.c;
        z.bra = z.c;
        if (z.c + 1 >= z.l || z.p.$u8(z.c + 1) >> 5 !== 5 || (340306450 >> (z.p.$u8(z.c + 1) & 0x1f) & 1) === 0) {
          among_var = 6;
        } else {
          among_var = find_among(z, firstOf(a_0), 11, null);
        }
        z.ket = z.c;
        switch (among_var) {
          case 1:
            {
              const ret: number = slice_from_s(z, 1, s_0);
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
              const ret: number = slice_from_s(z, 1, s_2);
              if (ret < 0) {
                return ret;
              }
            }
            break;
          case 4:
            {
              const ret: number = slice_from_s(z, 1, s_3);
              if (ret < 0) {
                return ret;
              }
            }
            break;
          case 5:
            {
              const ret: number = slice_from_s(z, 1, s_4);
              if (ret < 0) {
                return ret;
              }
            }
            break;
          case 6:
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
      z.c = v_2;
      break;
    }
    z.c = v_1;
  }
  {
    lab1: {
      v_3 = z.c;
      z.bra = z.c;
      if (z.c === z.l || z.p.$u8(z.c) !== 121 /* 'y' */) {
        z.c = v_3;
        break lab1;
      }
      z.c++;
      z.ket = z.c;
      {
        const ret: number = slice_from_s(z, 1, s_5);
        if (ret < 0) {
          return ret;
        }
      }
    }
  }
  while (true) {
    lab2: {
      v_4 = z.c;
      {
        const ret: number = out_grouping_U(z, g_v, 97, 232, 1);
        if (ret < 0) {
          break lab2;
        }
        z.c += ret;
      }
      {
        lab3: {
          v_5 = z.c;
          z.bra = z.c;
          do {
            lab4: {
              v_6 = z.c;
              if (z.c === z.l || z.p.$u8(z.c) !== 105 /* 'i' */) {
                break lab4;
              }
              z.c++;
              z.ket = z.c;
              {
                lab5: {
                  v_7 = z.c;
                  if (in_grouping_U(z, g_v, 97, 232, 0)) {
                    break lab5;
                  }
                  {
                    const ret: number = slice_from_s(z, 1, s_6);
                    if (ret < 0) {
                      return ret;
                    }
                  }
                }
                z.c = v_7;
              }
              break;
            }
            z.c = v_6;
            if (z.c === z.l || z.p.$u8(z.c) !== 121 /* 'y' */) {
              z.c = v_5;
              break lab3;
            }
            z.c++;
            z.ket = z.c;
            {
              const ret: number = slice_from_s(z, 1, s_7);
              if (ret < 0) {
                return ret;
              }
            }
          } while (false);
        }
      }
      continue;
    }
    z.c = v_4;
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
      const ret: number = out_grouping_U(z, g_v, 97, 232, 1);
      if (ret < 0) {
        return 0;
      }
      z.c += ret;
    }
    {
      const ret: number = in_grouping_U(z, g_v, 97, 232, 1);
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
    const ret: number = out_grouping_U(z, g_v, 97, 232, 1);
    if (ret < 0) {
      return 0;
    }
    z.c += ret;
  }
  {
    const ret: number = in_grouping_U(z, g_v, 97, 232, 1);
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
      if (z.c >= z.l || z.p.$u8(z.c + 0) !== 73 && z.p.$u8(z.c + 0) !== 89) {
        among_var = 3;
      } else {
        among_var = find_among(z, firstOf(a_1), 3, null);
      }
      z.ket = z.c;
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
        case 3:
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

export function r_undouble(z: SN_env): number {
  {
    const v_1: number = z.l - z.c;
    if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (1050640 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
      return 0;
    }
    if (find_among_b(z, firstOf(a_2), 3, null) === 0) {
      return 0;
    }
    z.c = z.l - v_1;
  }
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
  return 1;
}

export function r_e_ending(z: SN_env): number {
  (z as any as SN_local).b_e_found = 0;
  z.ket = z.c;
  if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 101 /* 'e' */) {
    return 0;
  }
  z.c--;
  z.bra = z.c;
  {
    const ret: number = r_R1(z);
    if (ret <= 0) {
      return ret;
    }
  }
  {
    const v_1: number = z.l - z.c;
    if (out_grouping_b_U(z, g_v, 97, 232, 0)) {
      return 0;
    }
    z.c = z.l - v_1;
  }
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_e_found = 1;
  return r_undouble(z);
}

export function r_en_ending(z: SN_env): number {
  let v_2: number = 0;
  {
    const ret: number = r_R1(z);
    if (ret <= 0) {
      return ret;
    }
  }
  {
    const v_1: number = z.l - z.c;
    if (out_grouping_b_U(z, g_v, 97, 232, 0)) {
      return 0;
    }
    z.c = z.l - v_1;
    {
      lab0: {
        v_2 = z.l - z.c;
        if (eq_s_b(z, 3, s_10) === 0) {
          break lab0;
        }
        return 0;
      }
      z.c = z.l - v_2;
    }
  }
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  return r_undouble(z);
}

export function r_standard_suffix(z: SN_env): number {
  let v_1: number = 0;
  let v_3: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  let v_6: number = 0;
  let v_7: number = 0;
  let v_8: number = 0;
  let v_9: number = 0;
  let among_var: number = 0;
  {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      if (z.c <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (540704 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
        break lab0;
      }
      among_var = find_among_b(z, firstOf(a_3), 5, null);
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
            const ret: number = slice_from_s(z, 4, s_11);
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 2:
          {
            const ret: number = r_en_ending(z);
            if (ret === 0) {
              break lab0;
            }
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
          if (out_grouping_b_U(z, g_v_j, 97, 232, 0)) {
            break lab0;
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
    z.c = z.l - v_1;
  }
  {
    const v_2: number = z.l - z.c;
    {
      const ret: number = r_e_ending(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_2;
  }
  {
    lab1: {
      v_3 = z.l - z.c;
      z.ket = z.c;
      if (eq_s_b(z, 4, s_12) === 0) {
        break lab1;
      }
      z.bra = z.c;
      {
        const ret: number = r_R2(z);
        if (ret === 0) {
          break lab1;
        }
        if (ret < 0) {
          return ret;
        }
      }
      {
        lab2: {
          v_4 = z.l - z.c;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 99 /* 'c' */) {
            break lab2;
          }
          z.c--;
          break lab1;
        }
        z.c = z.l - v_4;
      }
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      z.ket = z.c;
      if (eq_s_b(z, 2, s_13) === 0) {
        break lab1;
      }
      z.bra = z.c;
      {
        const ret: number = r_en_ending(z);
        if (ret === 0) {
          break lab1;
        }
        if (ret < 0) {
          return ret;
        }
      }
    }
    z.c = z.l - v_3;
  }
  {
    lab3: {
      v_5 = z.l - z.c;
      z.ket = z.c;
      if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (264336 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
        break lab3;
      }
      among_var = find_among_b(z, firstOf(a_4), 6, null);
      if (among_var === 0) {
        break lab3;
      }
      z.bra = z.c;
      switch (among_var) {
        case 1:
          {
            const ret: number = r_R2(z);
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
          do {
            lab4: {
              v_6 = z.l - z.c;
              z.ket = z.c;
              if (eq_s_b(z, 2, s_14) === 0) {
                break lab4;
              }
              z.bra = z.c;
              {
                const ret: number = r_R2(z);
                if (ret === 0) {
                  break lab4;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              {
                lab5: {
                  v_7 = z.l - z.c;
                  if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 101 /* 'e' */) {
                    break lab5;
                  }
                  z.c--;
                  break lab4;
                }
                z.c = z.l - v_7;
              }
              {
                const ret: number = slice_del(z);
                if (ret < 0) {
                  return ret;
                }
              }
              break;
            }
            z.c = z.l - v_6;
            {
              const ret: number = r_undouble(z);
              if (ret === 0) {
                break lab3;
              }
              if (ret < 0) {
                return ret;
              }
            }
          } while (false);
          break;
        case 2:
          {
            const ret: number = r_R2(z);
            if (ret === 0) {
              break lab3;
            }
            if (ret < 0) {
              return ret;
            }
          }
          {
            lab6: {
              v_8 = z.l - z.c;
              if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 101 /* 'e' */) {
                break lab6;
              }
              z.c--;
              break lab3;
            }
            z.c = z.l - v_8;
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
            const ret: number = r_R2(z);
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
          {
            const ret: number = r_e_ending(z);
            if (ret === 0) {
              break lab3;
            }
            if (ret < 0) {
              return ret;
            }
          }
          break;
        case 4:
          {
            const ret: number = r_R2(z);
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
        case 5:
          {
            const ret: number = r_R2(z);
            if (ret === 0) {
              break lab3;
            }
            if (ret < 0) {
              return ret;
            }
          }
          if ((z as any as SN_local).b_e_found === 0) {
            break lab3;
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
    z.c = z.l - v_5;
  }
  {
    lab7: {
      v_9 = z.l - z.c;
      if (out_grouping_b_U(z, g_v_I, 73, 232, 0)) {
        break lab7;
      }
      {
        const v_10: number = z.l - z.c;
        if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (2129954 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
          break lab7;
        }
        if (find_among_b(z, firstOf(a_5), 4, null) === 0) {
          break lab7;
        }
        if (out_grouping_b_U(z, g_v, 97, 232, 0)) {
          break lab7;
        }
        z.c = z.l - v_10;
      }
      z.ket = z.c;
      {
        const ret: number = skip_b_utf8(z.p, z.c, z.lb, 1);
        if (ret < 0) {
          break lab7;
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
    z.c = z.l - v_9;
  }
  return 1;
}

export function dutch_porter_UTF_8_stem(z: SN_env): number {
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

export function dutch_porter_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).i_p2 = 0;
    (z as any as SN_local).i_p1 = 0;
    (z as any as SN_local).b_e_found = 0;
  }
  return z;
}

export function dutch_porter_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
