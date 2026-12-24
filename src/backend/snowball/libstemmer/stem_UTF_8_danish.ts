// Generated from danish.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { create_s, eq_s_b, eq_v_b, find_among_b, in_grouping_U, in_grouping_b_U, lose_s, out_grouping_U, skip_b_utf8, skip_utf8, slice_del, slice_from_s, slice_to } from './utilities.ts';
import { SN_env } from '../../../include/snowball/libstemmer/api.ts';
import { among } from '../../../include/snowball/libstemmer/snowball_runtime.ts';
import { Layout, Ptr, bare, byteArray, elemAt, fieldBox, firstOf, sizeof, structArray } from '../../../runtime/c.ts';
import type { Arr } from '../../../runtime/c.ts';

export class SN_local extends bare(SN_env) {
  i_p1: number = 0;
  s_ch$v: Ptr = null;
  s_ch$p: Arr<Ptr> = null;
  get s_ch(): Ptr { const p = this.s_ch$p; return p === null ? this.s_ch$v : p[0]; }
  set s_ch(v: Ptr) { const p = this.s_ch$p; if (p === null) this.s_ch$v = v; else p[0] = v; }
  get s_ch$(): Arr<Ptr> { return (this.s_ch$p ??= fieldBox(this.s_ch$v, "ptr")); }
  constructor() { super(); this.p$v = null; this.p$p = null; this.c = 0; this.l = 0; this.lb = 0; this.bra = 0; this.ket = 0; this.af = 0; }
  $copy(s: any): void { super.$copy(s); this.i_p1 = s.i_p1; this.s_ch = s.s_ch; }
  $clear(): void { super.$clear(); this.i_p1 = 0; this.s_ch = null; }
  static at(p: SN_local, i: number): SN_local { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["i_p1", 32, "i32", 0], ["s_ch", 40, "ptr", 0]];
}

export const s_0: Ptr = byteArray([115 /* 's' */, 116 /* 't' */], 2);
export const s_1: Ptr = byteArray([105 /* 'i' */, 103 /* 'g' */], 2);
export const s_2: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb8, 115 /* 's' */], 4);
export const s_0_0: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 100 /* 'd' */], 3);
export const s_0_1: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */, 104 /* 'h' */, 101 /* 'e' */, 100 /* 'd' */], 5);
export const s_0_2: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 100 /* 'd' */], 4);
export const s_0_3: Ptr = byteArray([101 /* 'e' */], 1);
export const s_0_4: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 100 /* 'd' */, 101 /* 'e' */], 5);
export const s_0_5: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 101 /* 'e' */], 4);
export const s_0_6: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 101 /* 'e' */], 6);
export const s_0_7: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 101 /* 'e' */], 3);
export const s_0_8: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 110 /* 'n' */, 101 /* 'e' */], 4);
export const s_0_9: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */], 3);
export const s_0_10: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */], 2);
export const s_0_11: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 100 /* 'd' */, 101 /* 'e' */, 110 /* 'n' */], 5);
export const s_0_12: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 110 /* 'n' */], 4);
export const s_0_13: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */], 2);
export const s_0_14: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 100 /* 'd' */, 101 /* 'e' */, 114 /* 'r' */], 5);
export const s_0_15: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 114 /* 'r' */], 4);
export const s_0_16: Ptr = byteArray([115 /* 's' */], 1);
export const s_0_17: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 100 /* 'd' */, 115 /* 's' */], 4);
export const s_0_18: Ptr = byteArray([101 /* 'e' */, 115 /* 's' */], 2);
export const s_0_19: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_0_20: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 110 /* 'n' */, 100 /* 'd' */, 101 /* 'e' */, 115 /* 's' */], 7);
export const s_0_21: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_0_22: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 110 /* 'n' */, 101 /* 'e' */, 115 /* 's' */], 5);
export const s_0_23: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 115 /* 's' */], 4);
export const s_0_24: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */, 115 /* 's' */], 3);
export const s_0_25: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 100 /* 'd' */, 101 /* 'e' */, 110 /* 'n' */, 115 /* 's' */], 6);
export const s_0_26: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 110 /* 'n' */, 115 /* 's' */], 5);
export const s_0_27: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 115 /* 's' */], 3);
export const s_0_28: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */, 115 /* 's' */], 3);
export const s_0_29: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 116 /* 't' */, 115 /* 's' */], 5);
export const s_0_30: Ptr = byteArray([101 /* 'e' */, 116 /* 't' */], 2);
export const s_0_31: Ptr = byteArray([101 /* 'e' */, 114 /* 'r' */, 101 /* 'e' */, 116 /* 't' */], 4);
export const a_0: among[] = structArray(among, 32, [{ s_size: 3, s: s_0_0, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_1, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_0_2, substring_i: 0, result: 1, function: 0 }, { s_size: 1, s: s_0_3, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_4, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_0_5, substring_i: -2, result: 1, function: 0 }, { s_size: 6, s: s_0_6, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_0_7, substring_i: -4, result: 1, function: 0 }, { s_size: 4, s: s_0_8, substring_i: -5, result: 1, function: 0 }, { s_size: 3, s: s_0_9, substring_i: -6, result: 1, function: 0 }, { s_size: 2, s: s_0_10, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_11, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_0_12, substring_i: -2, result: 1, function: 0 }, { s_size: 2, s: s_0_13, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_0_14, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_0_15, substring_i: -2, result: 1, function: 0 }, { s_size: 1, s: s_0_16, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_0_17, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_0_18, substring_i: -2, result: 1, function: 0 }, { s_size: 5, s: s_0_19, substring_i: -1, result: 1, function: 0 }, { s_size: 7, s: s_0_20, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_0_21, substring_i: -3, result: 1, function: 0 }, { s_size: 5, s: s_0_22, substring_i: -4, result: 1, function: 0 }, { s_size: 4, s: s_0_23, substring_i: -5, result: 1, function: 0 }, { s_size: 3, s: s_0_24, substring_i: -8, result: 1, function: 0 }, { s_size: 6, s: s_0_25, substring_i: -1, result: 1, function: 0 }, { s_size: 5, s: s_0_26, substring_i: -2, result: 1, function: 0 }, { s_size: 3, s: s_0_27, substring_i: -11, result: 1, function: 0 }, { s_size: 3, s: s_0_28, substring_i: -12, result: 1, function: 0 }, { s_size: 5, s: s_0_29, substring_i: -1, result: 1, function: 0 }, { s_size: 2, s: s_0_30, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_31, substring_i: -1, result: 1, function: 0 }]);
export const s_1_0: Ptr = byteArray([103 /* 'g' */, 100 /* 'd' */], 2);
export const s_1_1: Ptr = byteArray([100 /* 'd' */, 116 /* 't' */], 2);
export const s_1_2: Ptr = byteArray([103 /* 'g' */, 116 /* 't' */], 2);
export const s_1_3: Ptr = byteArray([107 /* 'k' */, 116 /* 't' */], 2);
export const a_1: among[] = structArray(among, 4, [{ s_size: 2, s: s_1_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_1, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_2, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_3, substring_i: 0, result: -1, function: 0 }]);
export const s_2_0: Ptr = byteArray([105 /* 'i' */, 103 /* 'g' */], 2);
export const s_2_1: Ptr = byteArray([108 /* 'l' */, 105 /* 'i' */, 103 /* 'g' */], 3);
export const s_2_2: Ptr = byteArray([101 /* 'e' */, 108 /* 'l' */, 105 /* 'i' */, 103 /* 'g' */], 4);
export const s_2_3: Ptr = byteArray([101 /* 'e' */, 108 /* 'l' */, 115 /* 's' */], 3);
export const s_2_4: Ptr = byteArray([108 /* 'l' */, 0xc3, 0xb8, 115 /* 's' */, 116 /* 't' */], 5);
export const a_2: among[] = structArray(among, 5, [{ s_size: 2, s: s_2_0, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_2_1, substring_i: -1, result: 1, function: 0 }, { s_size: 4, s: s_2_2, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_2_3, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_2_4, substring_i: 0, result: 2, function: 0 }]);
export const g_c: Ptr = byteArray([119, 223, 119, 1], 4);
export const g_v: Ptr = byteArray([17, 65, 16, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 48, 0, 128], 19);
export const g_s_ending: Ptr = byteArray([239, 254, 42, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 16], 17);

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
  let among_var: number = 0;
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    z.ket = z.c;
    if (z.c <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (1851440 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
      z.lb = v_1;
      return 0;
    }
    among_var = find_among_b(z, firstOf(a_0), 32, null);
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
      if (in_grouping_b_U(z, g_s_ending, 97, 229, 0)) {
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
      if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 100 && z.p.$u8(z.c - 1) !== 116) {
        z.lb = v_2;
        return 0;
      }
      if (find_among_b(z, firstOf(a_1), 4, null) === 0) {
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
  let v_1: number = 0;
  let among_var: number = 0;
  {
    lab0: {
      v_1 = z.l - z.c;
      z.ket = z.c;
      if (eq_s_b(z, 2, s_0) === 0) {
        break lab0;
      }
      z.bra = z.c;
      if (eq_s_b(z, 2, s_1) === 0) {
        break lab0;
      }
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
    }
    z.c = z.l - v_1;
  }
  {
    let v_2: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_2 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    z.ket = z.c;
    if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) >> 5 !== 3 || (1572992 >> (z.p.$u8(z.c - 1) & 0x1f) & 1) === 0) {
      z.lb = v_2;
      return 0;
    }
    among_var = find_among_b(z, firstOf(a_2), 5, null);
    if (among_var === 0) {
      z.lb = v_2;
      return 0;
    }
    z.bra = z.c;
    z.lb = v_2;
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
        const v_3: number = z.l - z.c;
        {
          const ret: number = r_consonant_pair(z);
          if (ret < 0) {
            return ret;
          }
        }
        z.c = z.l - v_3;
      }
      break;
    case 2:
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

export function r_undouble(z: SN_env): number {
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    z.ket = z.c;
    if (in_grouping_b_U(z, g_c, 98, 122, 0)) {
      z.lb = v_1;
      return 0;
    }
    z.bra = z.c;
    {
      const ret: number = slice_to(z, (z as any as SN_local).s_ch$);
      if (ret < 0) {
        return ret;
      }
    }
    z.lb = v_1;
  }
  if (eq_v_b(z, (z as any as SN_local).s_ch) === 0) {
    return 0;
  }
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function danish_UTF_8_stem(z: SN_env): number {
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
  {
    const v_5: number = z.l - z.c;
    {
      const ret: number = r_undouble(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_5;
  }
  z.c = z.lb;
  return 1;
}

export function danish_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).i_p1 = 0;
    (z as any as SN_local).s_ch = null;
    if (((z as any as SN_local).s_ch = create_s()) === null) {
      danish_UTF_8_close_env(z);
      return null;
    }
  }
  return z;
}

export function danish_UTF_8_close_env(z: SN_env): void {
  if (z) {
    lose_s((z as any as SN_local).s_ch);
  }
  SN_delete_env(z);
}
