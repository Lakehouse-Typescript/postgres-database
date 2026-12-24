// Generated from indonesian.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { eq_s, find_among, find_among_b, in_grouping_U, out_grouping_U, slice_del, slice_from_s } from './utilities.ts';
import { SN_env } from '../../../include/snowball/libstemmer/api.ts';
import { among } from '../../../include/snowball/libstemmer/snowball_runtime.ts';
import { Layout, Ptr, bare, byteArray, elemAt, firstOf, sizeof, structArray } from '../../../runtime/c.ts';

export class SN_local extends bare(SN_env) {
  i_prefix: number = 0;
  i_measure: number = 0;
  constructor() { super(); this.p$v = null; this.p$p = null; this.c = 0; this.l = 0; this.lb = 0; this.bra = 0; this.ket = 0; this.af = 0; }
  $copy(s: any): void { super.$copy(s); this.i_prefix = s.i_prefix; this.i_measure = s.i_measure; }
  $clear(): void { super.$clear(); this.i_prefix = 0; this.i_measure = 0; }
  static at(p: SN_local, i: number): SN_local { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["i_prefix", 32, "i32", 0], ["i_measure", 36, "i32", 0]];
}

export const s_0: Ptr = byteArray([115 /* 's' */], 1);
export const s_1: Ptr = byteArray([115 /* 's' */], 1);
export const s_2: Ptr = byteArray([112 /* 'p' */], 1);
export const s_3: Ptr = byteArray([112 /* 'p' */], 1);
export const s_4: Ptr = byteArray([97 /* 'a' */, 106 /* 'j' */, 97 /* 'a' */, 114 /* 'r' */], 4);
export const s_5: Ptr = byteArray([97 /* 'a' */, 106 /* 'j' */, 97 /* 'a' */, 114 /* 'r' */], 4);
export const s_6: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */], 2);
export const s_0_0: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */, 104 /* 'h' */], 3);
export const s_0_1: Ptr = byteArray([108 /* 'l' */, 97 /* 'a' */, 104 /* 'h' */], 3);
export const s_0_2: Ptr = byteArray([112 /* 'p' */, 117 /* 'u' */, 110 /* 'n' */], 3);
export const a_0: among[] = structArray(among, 3, [{ s_size: 3, s: s_0_0, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_0_1, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_0_2, substring_i: 0, result: 1, function: 0 }]);
export const s_1_0: Ptr = byteArray([110 /* 'n' */, 121 /* 'y' */, 97 /* 'a' */], 3);
export const s_1_1: Ptr = byteArray([107 /* 'k' */, 117 /* 'u' */], 2);
export const s_1_2: Ptr = byteArray([109 /* 'm' */, 117 /* 'u' */], 2);
export const a_1: among[] = structArray(among, 3, [{ s_size: 3, s: s_1_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_1, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_1_2, substring_i: 0, result: 1, function: 0 }]);
export const s_2_0: Ptr = byteArray([105 /* 'i' */], 1);
export const s_2_1: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */], 2);
export const a_2: among[] = structArray(among, 2, [{ s_size: 1, s: s_2_0, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_2_1, substring_i: 0, result: 1, function: 0 }]);
export const s_3_0: Ptr = byteArray([100 /* 'd' */, 105 /* 'i' */], 2);
export const s_3_1: Ptr = byteArray([107 /* 'k' */, 101 /* 'e' */], 2);
export const s_3_2: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */], 2);
export const s_3_3: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 109 /* 'm' */], 3);
export const s_3_4: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */], 3);
export const s_3_5: Ptr = byteArray([109 /* 'm' */, 101 /* 'e' */, 110 /* 'n' */, 103 /* 'g' */], 4);
export const s_3_6: Ptr = byteArray([112 /* 'p' */, 101 /* 'e' */, 109 /* 'm' */], 3);
export const s_3_7: Ptr = byteArray([112 /* 'p' */, 101 /* 'e' */, 110 /* 'n' */], 3);
export const s_3_8: Ptr = byteArray([112 /* 'p' */, 101 /* 'e' */, 110 /* 'n' */, 103 /* 'g' */], 4);
export const s_3_9: Ptr = byteArray([116 /* 't' */, 101 /* 'e' */, 114 /* 'r' */], 3);
export const a_3: among[] = structArray(among, 10, [{ s_size: 2, s: s_3_0, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_3_1, substring_i: 0, result: 3, function: 0 }, { s_size: 2, s: s_3_2, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_3_3, substring_i: -1, result: 5, function: 0 }, { s_size: 3, s: s_3_4, substring_i: -2, result: 2, function: 0 }, { s_size: 4, s: s_3_5, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_3_6, substring_i: 0, result: 6, function: 0 }, { s_size: 3, s: s_3_7, substring_i: 0, result: 4, function: 0 }, { s_size: 4, s: s_3_8, substring_i: -1, result: 3, function: 0 }, { s_size: 3, s: s_3_9, substring_i: 0, result: 1, function: 0 }]);
export const s_4_0: Ptr = byteArray([98 /* 'b' */, 101 /* 'e' */], 2);
export const s_4_1: Ptr = byteArray([112 /* 'p' */, 101 /* 'e' */], 2);
export const a_4: among[] = structArray(among, 2, [{ s_size: 2, s: s_4_0, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_4_1, substring_i: 0, result: 1, function: 0 }]);
export const g_vowel: Ptr = byteArray([17, 65, 16], 3);

export function r_remove_particle(z: SN_env): number {
  z.ket = z.c;
  if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) !== 104 && z.p.$u8(z.c - 1) !== 110) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_0), 3, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).i_measure -= 1;
  return 1;
}

export function r_remove_possessive_pronoun(z: SN_env): number {
  z.ket = z.c;
  if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 97 && z.p.$u8(z.c - 1) !== 117) {
    return 0;
  }
  if (find_among_b(z, firstOf(a_1), 3, null) === 0) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).i_measure -= 1;
  return 1;
}

export function r_remove_suffix(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let among_var: number = 0;
  z.ket = z.c;
  if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 105 && z.p.$u8(z.c - 1) !== 110) {
    return 0;
  }
  among_var = find_among_b(z, firstOf(a_2), 2, null);
  if (among_var === 0) {
    return 0;
  }
  z.bra = z.c;
  switch (among_var) {
    case 1:
      do {
        lab0: {
          v_1 = z.l - z.c;
          if ((z as any as SN_local).i_prefix === 3) {
            break lab0;
          }
          if ((z as any as SN_local).i_prefix === 2) {
            break lab0;
          }
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 107 /* 'k' */) {
            break lab0;
          }
          z.c--;
          z.bra = z.c;
          break;
        }
        z.c = z.l - v_1;
        if ((z as any as SN_local).i_prefix === 1) {
          return 0;
        }
      } while (false);
      break;
    case 2:
      if ((z as any as SN_local).i_prefix > 2) {
        return 0;
      }
      {
        lab1: {
          v_2 = z.l - z.c;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 115 /* 's' */) {
            break lab1;
          }
          z.c--;
          return 0;
        }
        z.c = z.l - v_2;
      }
      break;
  }
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).i_measure -= 1;
  return 1;
}

export function r_remove_first_order_prefix(z: SN_env): number {
  let v_1: number = 0;
  let v_3: number = 0;
  let v_5: number = 0;
  let v_7: number = 0;
  let among_var: number = 0;
  z.bra = z.c;
  if (z.c + 1 >= z.l || z.p.$u8(z.c + 1) !== 105 && z.p.$u8(z.c + 1) !== 101) {
    return 0;
  }
  among_var = find_among(z, firstOf(a_3), 10, null);
  if (among_var === 0) {
    return 0;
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
      (z as any as SN_local).i_prefix = 1;
      (z as any as SN_local).i_measure -= 1;
      break;
    case 2:
      do {
        lab0: {
          v_1 = z.c;
          if (z.c === z.l || z.p.$u8(z.c) !== 121 /* 'y' */) {
            break lab0;
          }
          z.c++;
          {
            const v_2: number = z.c;
            if (in_grouping_U(z, g_vowel, 97, 117, 0)) {
              break lab0;
            }
            z.c = v_2;
          }
          z.ket = z.c;
          {
            const ret: number = slice_from_s(z, 1, s_0);
            if (ret < 0) {
              return ret;
            }
          }
          (z as any as SN_local).i_prefix = 1;
          (z as any as SN_local).i_measure -= 1;
          break;
        }
        z.c = v_1;
        {
          const ret: number = slice_del(z);
          if (ret < 0) {
            return ret;
          }
        }
        (z as any as SN_local).i_prefix = 1;
        (z as any as SN_local).i_measure -= 1;
      } while (false);
      break;
    case 3:
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      (z as any as SN_local).i_prefix = 3;
      (z as any as SN_local).i_measure -= 1;
      break;
    case 4:
      do {
        lab1: {
          v_3 = z.c;
          if (z.c === z.l || z.p.$u8(z.c) !== 121 /* 'y' */) {
            break lab1;
          }
          z.c++;
          {
            const v_4: number = z.c;
            if (in_grouping_U(z, g_vowel, 97, 117, 0)) {
              break lab1;
            }
            z.c = v_4;
          }
          z.ket = z.c;
          {
            const ret: number = slice_from_s(z, 1, s_1);
            if (ret < 0) {
              return ret;
            }
          }
          (z as any as SN_local).i_prefix = 3;
          (z as any as SN_local).i_measure -= 1;
          break;
        }
        z.c = v_3;
        {
          const ret: number = slice_del(z);
          if (ret < 0) {
            return ret;
          }
        }
        (z as any as SN_local).i_prefix = 3;
        (z as any as SN_local).i_measure -= 1;
      } while (false);
      break;
    case 5:
      (z as any as SN_local).i_prefix = 1;
      (z as any as SN_local).i_measure -= 1;
      do {
        lab2: {
          v_5 = z.c;
          {
            const v_6: number = z.c;
            if (in_grouping_U(z, g_vowel, 97, 117, 0)) {
              break lab2;
            }
            z.c = v_6;
            {
              const ret: number = slice_from_s(z, 1, s_2);
              if (ret < 0) {
                return ret;
              }
            }
          }
          break;
        }
        z.c = v_5;
        {
          const ret: number = slice_del(z);
          if (ret < 0) {
            return ret;
          }
        }
      } while (false);
      break;
    case 6:
      (z as any as SN_local).i_prefix = 3;
      (z as any as SN_local).i_measure -= 1;
      do {
        lab3: {
          v_7 = z.c;
          {
            const v_8: number = z.c;
            if (in_grouping_U(z, g_vowel, 97, 117, 0)) {
              break lab3;
            }
            z.c = v_8;
            {
              const ret: number = slice_from_s(z, 1, s_3);
              if (ret < 0) {
                return ret;
              }
            }
          }
          break;
        }
        z.c = v_7;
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

export function r_remove_second_order_prefix(z: SN_env): number {
  let v_1: number = 0;
  let v_2: number = 0;
  let among_var: number = 0;
  z.bra = z.c;
  if (z.c + 1 >= z.l || z.p.$u8(z.c + 1) !== 101) {
    return 0;
  }
  among_var = find_among(z, firstOf(a_4), 2, null);
  if (among_var === 0) {
    return 0;
  }
  switch (among_var) {
    case 1:
      do {
        lab0: {
          v_1 = z.c;
          if (z.c === z.l || z.p.$u8(z.c) !== 114 /* 'r' */) {
            break lab0;
          }
          z.c++;
          z.ket = z.c;
          (z as any as SN_local).i_prefix = 2;
          break;
        }
        lab1: {
          z.c = v_1;
          if (z.c === z.l || z.p.$u8(z.c) !== 108 /* 'l' */) {
            break lab1;
          }
          z.c++;
          z.ket = z.c;
          if (eq_s(z, 4, s_4) === 0) {
            break lab1;
          }
          break;
        }
        z.c = v_1;
        z.ket = z.c;
        (z as any as SN_local).i_prefix = 2;
      } while (false);
      break;
    case 2:
      do {
        lab2: {
          v_2 = z.c;
          if (z.c === z.l || z.p.$u8(z.c) !== 114 /* 'r' */) {
            break lab2;
          }
          z.c++;
          z.ket = z.c;
          break;
        }
        lab3: {
          z.c = v_2;
          if (z.c === z.l || z.p.$u8(z.c) !== 108 /* 'l' */) {
            break lab3;
          }
          z.c++;
          z.ket = z.c;
          if (eq_s(z, 4, s_5) === 0) {
            break lab3;
          }
          break;
        }
        z.c = v_2;
        z.ket = z.c;
        if (out_grouping_U(z, g_vowel, 97, 117, 0)) {
          return 0;
        }
        if (eq_s(z, 2, s_6) === 0) {
          return 0;
        }
      } while (false);
      (z as any as SN_local).i_prefix = 4;
      break;
  }
  (z as any as SN_local).i_measure -= 1;
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function indonesian_UTF_8_stem(z: SN_env): number {
  let v_2: number = 0;
  let v_5: number = 0;
  let v_7: number = 0;
  let v_10: number = 0;
  (z as any as SN_local).i_measure = 0;
  {
    const v_1: number = z.c;
    while (true) {
      lab1: {
        v_2 = z.c;
        {
          const ret: number = out_grouping_U(z, g_vowel, 97, 117, 1);
          if (ret < 0) {
            break lab1;
          }
          z.c += ret;
        }
        (z as any as SN_local).i_measure += 1;
        continue;
      }
      z.c = v_2;
      break;
    }
    z.c = v_1;
  }
  if ((z as any as SN_local).i_measure <= 2) {
    return 0;
  }
  (z as any as SN_local).i_prefix = 0;
  z.lb = z.c;
  z.c = z.l;
  {
    const v_3: number = z.l - z.c;
    {
      const ret: number = r_remove_particle(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_3;
  }
  if ((z as any as SN_local).i_measure <= 2) {
    return 0;
  }
  {
    const v_4: number = z.l - z.c;
    {
      const ret: number = r_remove_possessive_pronoun(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_4;
  }
  z.c = z.lb;
  if ((z as any as SN_local).i_measure <= 2) {
    return 0;
  }
  do {
    lab2: {
      v_5 = z.c;
      {
        const v_6: number = z.c;
        {
          const ret: number = r_remove_first_order_prefix(z);
          if (ret === 0) {
            break lab2;
          }
          if (ret < 0) {
            return ret;
          }
        }
        {
          lab3: {
            v_7 = z.c;
            {
              const v_8: number = z.c;
              if ((z as any as SN_local).i_measure <= 2) {
                break lab3;
              }
              z.lb = z.c;
              z.c = z.l;
              {
                const ret: number = r_remove_suffix(z);
                if (ret === 0) {
                  break lab3;
                }
                if (ret < 0) {
                  return ret;
                }
              }
              z.c = z.lb;
              z.c = v_8;
            }
            if ((z as any as SN_local).i_measure <= 2) {
              break lab3;
            }
            {
              const ret: number = r_remove_second_order_prefix(z);
              if (ret === 0) {
                break lab3;
              }
              if (ret < 0) {
                return ret;
              }
            }
          }
          z.c = v_7;
        }
        z.c = v_6;
      }
      break;
    }
    z.c = v_5;
    {
      const v_9: number = z.c;
      {
        const ret: number = r_remove_second_order_prefix(z);
        if (ret < 0) {
          return ret;
        }
      }
      z.c = v_9;
    }
    {
      lab4: {
        v_10 = z.c;
        if ((z as any as SN_local).i_measure <= 2) {
          break lab4;
        }
        z.lb = z.c;
        z.c = z.l;
        {
          const ret: number = r_remove_suffix(z);
          if (ret === 0) {
            break lab4;
          }
          if (ret < 0) {
            return ret;
          }
        }
        z.c = z.lb;
      }
      z.c = v_10;
    }
  } while (false);
  return 1;
}

export function indonesian_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).i_prefix = 0;
    (z as any as SN_local).i_measure = 0;
  }
  return z;
}

export function indonesian_UTF_8_close_env(z: SN_env): void {
  SN_delete_env(z);
}
