// Generated from finnish.sbl by Snowball 3.0.0 - https://snowballstem.org/
import { SN_delete_env, SN_new_env } from './api.ts';
import { create_s, eq_s_b, eq_v_b, find_among_b, in_grouping_U, in_grouping_b_U, lose_s, out_grouping_U, skip_b_utf8, slice_del, slice_from_s, slice_to } from './utilities.ts';
import { SN_env } from '../../../include/snowball/libstemmer/api.ts';
import { among } from '../../../include/snowball/libstemmer/snowball_runtime.ts';
import { Layout, Ptr, bare, byteArray, elemAt, fieldBox, firstOf, sizeof, structArray } from '../../../runtime/c.ts';
import type { Arr } from '../../../runtime/c.ts';

export class SN_local extends bare(SN_env) {
  i_p2: number = 0;
  i_p1: number = 0;
  b_ending_removed: number = 0;
  s_x$v: Ptr = null;
  s_x$p: Arr<Ptr> = null;
  get s_x(): Ptr { const p = this.s_x$p; return p === null ? this.s_x$v : p[0]; }
  set s_x(v: Ptr) { const p = this.s_x$p; if (p === null) this.s_x$v = v; else p[0] = v; }
  get s_x$(): Arr<Ptr> { return (this.s_x$p ??= fieldBox(this.s_x$v, "ptr")); }
  constructor() { super(); this.p$v = null; this.p$p = null; this.c = 0; this.l = 0; this.lb = 0; this.bra = 0; this.ket = 0; this.af = 0; }
  $copy(s: any): void { super.$copy(s); this.i_p2 = s.i_p2; this.i_p1 = s.i_p1; this.b_ending_removed = s.b_ending_removed; this.s_x = s.s_x; }
  $clear(): void { super.$clear(); this.i_p2 = 0; this.i_p1 = 0; this.b_ending_removed = 0; this.s_x = null; }
  static at(p: SN_local, i: number): SN_local { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["i_p2", 32, "i32", 0], ["i_p1", 36, "i32", 0], ["b_ending_removed", 40, "u8", 0], ["s_x", 48, "ptr", 0]];
}

export const s_0: Ptr = byteArray([107 /* 'k' */, 115 /* 's' */, 101 /* 'e' */], 3);
export const s_1: Ptr = byteArray([107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */], 3);
export const s_2: Ptr = byteArray([0xc3, 0xa4], 2);
export const s_3: Ptr = byteArray([0xc3, 0xb6], 2);
export const s_4: Ptr = byteArray([105 /* 'i' */, 101 /* 'e' */], 2);
export const s_5: Ptr = byteArray([112 /* 'p' */, 111 /* 'o' */], 2);
export const s_6: Ptr = byteArray([112 /* 'p' */, 111 /* 'o' */], 2);
export const s_0_0: Ptr = byteArray([112 /* 'p' */, 97 /* 'a' */], 2);
export const s_0_1: Ptr = byteArray([115 /* 's' */, 116 /* 't' */, 105 /* 'i' */], 3);
export const s_0_2: Ptr = byteArray([107 /* 'k' */, 97 /* 'a' */, 97 /* 'a' */, 110 /* 'n' */], 4);
export const s_0_3: Ptr = byteArray([104 /* 'h' */, 97 /* 'a' */, 110 /* 'n' */], 3);
export const s_0_4: Ptr = byteArray([107 /* 'k' */, 105 /* 'i' */, 110 /* 'n' */], 3);
export const s_0_5: Ptr = byteArray([104 /* 'h' */, 0xc3, 0xa4, 110 /* 'n' */], 4);
export const s_0_6: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xa4, 0xc3, 0xa4, 110 /* 'n' */], 6);
export const s_0_7: Ptr = byteArray([107 /* 'k' */, 111 /* 'o' */], 2);
export const s_0_8: Ptr = byteArray([112 /* 'p' */, 0xc3, 0xa4], 3);
export const s_0_9: Ptr = byteArray([107 /* 'k' */, 0xc3, 0xb6], 3);
export const a_0: among[] = structArray(among, 10, [{ s_size: 2, s: s_0_0, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_0_1, substring_i: 0, result: 2, function: 0 }, { s_size: 4, s: s_0_2, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_0_3, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_0_4, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_0_5, substring_i: 0, result: 1, function: 0 }, { s_size: 6, s: s_0_6, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_0_7, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_0_8, substring_i: 0, result: 1, function: 0 }, { s_size: 3, s: s_0_9, substring_i: 0, result: 1, function: 0 }]);
export const s_1_0: Ptr = byteArray([108 /* 'l' */, 108 /* 'l' */, 97 /* 'a' */], 3);
export const s_1_1: Ptr = byteArray([110 /* 'n' */, 97 /* 'a' */], 2);
export const s_1_2: Ptr = byteArray([115 /* 's' */, 115 /* 's' */, 97 /* 'a' */], 3);
export const s_1_3: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */], 2);
export const s_1_4: Ptr = byteArray([108 /* 'l' */, 116 /* 't' */, 97 /* 'a' */], 3);
export const s_1_5: Ptr = byteArray([115 /* 's' */, 116 /* 't' */, 97 /* 'a' */], 3);
export const a_1: among[] = structArray(among, 6, [{ s_size: 3, s: s_1_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_1, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_2, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_1_3, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_1_4, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_1_5, substring_i: -2, result: -1, function: 0 }]);
export const s_2_0: Ptr = byteArray([108 /* 'l' */, 108 /* 'l' */, 0xc3, 0xa4], 4);
export const s_2_1: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa4], 3);
export const s_2_2: Ptr = byteArray([115 /* 's' */, 115 /* 's' */, 0xc3, 0xa4], 4);
export const s_2_3: Ptr = byteArray([116 /* 't' */, 0xc3, 0xa4], 3);
export const s_2_4: Ptr = byteArray([108 /* 'l' */, 116 /* 't' */, 0xc3, 0xa4], 4);
export const s_2_5: Ptr = byteArray([115 /* 's' */, 116 /* 't' */, 0xc3, 0xa4], 4);
export const a_2: among[] = structArray(among, 6, [{ s_size: 4, s: s_2_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_2_1, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_2_2, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_2_3, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_2_4, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_2_5, substring_i: -2, result: -1, function: 0 }]);
export const s_3_0: Ptr = byteArray([108 /* 'l' */, 108 /* 'l' */, 101 /* 'e' */], 3);
export const s_3_1: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 101 /* 'e' */], 3);
export const a_3: among[] = structArray(among, 2, [{ s_size: 3, s: s_3_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_3_1, substring_i: 0, result: -1, function: 0 }]);
export const s_4_0: Ptr = byteArray([110 /* 'n' */, 115 /* 's' */, 97 /* 'a' */], 3);
export const s_4_1: Ptr = byteArray([109 /* 'm' */, 109 /* 'm' */, 101 /* 'e' */], 3);
export const s_4_2: Ptr = byteArray([110 /* 'n' */, 110 /* 'n' */, 101 /* 'e' */], 3);
export const s_4_3: Ptr = byteArray([110 /* 'n' */, 105 /* 'i' */], 2);
export const s_4_4: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */], 2);
export const s_4_5: Ptr = byteArray([97 /* 'a' */, 110 /* 'n' */], 2);
export const s_4_6: Ptr = byteArray([101 /* 'e' */, 110 /* 'n' */], 2);
export const s_4_7: Ptr = byteArray([0xc3, 0xa4, 110 /* 'n' */], 3);
export const s_4_8: Ptr = byteArray([110 /* 'n' */, 115 /* 's' */, 0xc3, 0xa4], 4);
export const a_4: among[] = structArray(among, 9, [{ s_size: 3, s: s_4_0, substring_i: 0, result: 3, function: 0 }, { s_size: 3, s: s_4_1, substring_i: 0, result: 3, function: 0 }, { s_size: 3, s: s_4_2, substring_i: 0, result: 3, function: 0 }, { s_size: 2, s: s_4_3, substring_i: 0, result: 2, function: 0 }, { s_size: 2, s: s_4_4, substring_i: 0, result: 1, function: 0 }, { s_size: 2, s: s_4_5, substring_i: 0, result: 4, function: 0 }, { s_size: 2, s: s_4_6, substring_i: 0, result: 6, function: 0 }, { s_size: 3, s: s_4_7, substring_i: 0, result: 5, function: 0 }, { s_size: 4, s: s_4_8, substring_i: 0, result: 3, function: 0 }]);
export const s_5_0: Ptr = byteArray([97 /* 'a' */, 97 /* 'a' */], 2);
export const s_5_1: Ptr = byteArray([101 /* 'e' */, 101 /* 'e' */], 2);
export const s_5_2: Ptr = byteArray([105 /* 'i' */, 105 /* 'i' */], 2);
export const s_5_3: Ptr = byteArray([111 /* 'o' */, 111 /* 'o' */], 2);
export const s_5_4: Ptr = byteArray([117 /* 'u' */, 117 /* 'u' */], 2);
export const s_5_5: Ptr = byteArray([0xc3, 0xa4, 0xc3, 0xa4], 4);
export const s_5_6: Ptr = byteArray([0xc3, 0xb6, 0xc3, 0xb6], 4);
export const a_5: among[] = structArray(among, 7, [{ s_size: 2, s: s_5_0, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_5_1, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_5_2, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_5_3, substring_i: 0, result: -1, function: 0 }, { s_size: 2, s: s_5_4, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_5_5, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_5_6, substring_i: 0, result: -1, function: 0 }]);
export const s_6_0: Ptr = byteArray([97 /* 'a' */], 1);
export const s_6_1: Ptr = byteArray([108 /* 'l' */, 108 /* 'l' */, 97 /* 'a' */], 3);
export const s_6_2: Ptr = byteArray([110 /* 'n' */, 97 /* 'a' */], 2);
export const s_6_3: Ptr = byteArray([115 /* 's' */, 115 /* 's' */, 97 /* 'a' */], 3);
export const s_6_4: Ptr = byteArray([116 /* 't' */, 97 /* 'a' */], 2);
export const s_6_5: Ptr = byteArray([108 /* 'l' */, 116 /* 't' */, 97 /* 'a' */], 3);
export const s_6_6: Ptr = byteArray([115 /* 's' */, 116 /* 't' */, 97 /* 'a' */], 3);
export const s_6_7: Ptr = byteArray([116 /* 't' */, 116 /* 't' */, 97 /* 'a' */], 3);
export const s_6_8: Ptr = byteArray([108 /* 'l' */, 108 /* 'l' */, 101 /* 'e' */], 3);
export const s_6_9: Ptr = byteArray([105 /* 'i' */, 110 /* 'n' */, 101 /* 'e' */], 3);
export const s_6_10: Ptr = byteArray([107 /* 'k' */, 115 /* 's' */, 105 /* 'i' */], 3);
export const s_6_11: Ptr = byteArray([110 /* 'n' */], 1);
export const s_6_12: Ptr = byteArray([104 /* 'h' */, 97 /* 'a' */, 110 /* 'n' */], 3);
export const s_6_13: Ptr = byteArray([100 /* 'd' */, 101 /* 'e' */, 110 /* 'n' */], 3);
export const s_6_14: Ptr = byteArray([115 /* 's' */, 101 /* 'e' */, 101 /* 'e' */, 110 /* 'n' */], 4);
export const s_6_15: Ptr = byteArray([104 /* 'h' */, 101 /* 'e' */, 110 /* 'n' */], 3);
export const s_6_16: Ptr = byteArray([116 /* 't' */, 116 /* 't' */, 101 /* 'e' */, 110 /* 'n' */], 4);
export const s_6_17: Ptr = byteArray([104 /* 'h' */, 105 /* 'i' */, 110 /* 'n' */], 3);
export const s_6_18: Ptr = byteArray([115 /* 's' */, 105 /* 'i' */, 105 /* 'i' */, 110 /* 'n' */], 4);
export const s_6_19: Ptr = byteArray([104 /* 'h' */, 111 /* 'o' */, 110 /* 'n' */], 3);
export const s_6_20: Ptr = byteArray([104 /* 'h' */, 0xc3, 0xa4, 110 /* 'n' */], 4);
export const s_6_21: Ptr = byteArray([104 /* 'h' */, 0xc3, 0xb6, 110 /* 'n' */], 4);
export const s_6_22: Ptr = byteArray([0xc3, 0xa4], 2);
export const s_6_23: Ptr = byteArray([108 /* 'l' */, 108 /* 'l' */, 0xc3, 0xa4], 4);
export const s_6_24: Ptr = byteArray([110 /* 'n' */, 0xc3, 0xa4], 3);
export const s_6_25: Ptr = byteArray([115 /* 's' */, 115 /* 's' */, 0xc3, 0xa4], 4);
export const s_6_26: Ptr = byteArray([116 /* 't' */, 0xc3, 0xa4], 3);
export const s_6_27: Ptr = byteArray([108 /* 'l' */, 116 /* 't' */, 0xc3, 0xa4], 4);
export const s_6_28: Ptr = byteArray([115 /* 's' */, 116 /* 't' */, 0xc3, 0xa4], 4);
export const s_6_29: Ptr = byteArray([116 /* 't' */, 116 /* 't' */, 0xc3, 0xa4], 4);
export const a_6: among[] = structArray(among, 30, [{ s_size: 1, s: s_6_0, substring_i: 0, result: 8, function: 0 }, { s_size: 3, s: s_6_1, substring_i: -1, result: -1, function: 0 }, { s_size: 2, s: s_6_2, substring_i: -2, result: -1, function: 0 }, { s_size: 3, s: s_6_3, substring_i: -3, result: -1, function: 0 }, { s_size: 2, s: s_6_4, substring_i: -4, result: -1, function: 0 }, { s_size: 3, s: s_6_5, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_6_6, substring_i: -2, result: -1, function: 0 }, { s_size: 3, s: s_6_7, substring_i: -3, result: 2, function: 0 }, { s_size: 3, s: s_6_8, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_6_9, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_6_10, substring_i: 0, result: -1, function: 0 }, { s_size: 1, s: s_6_11, substring_i: 0, result: 7, function: 0 }, { s_size: 3, s: s_6_12, substring_i: -1, result: 1, function: 0 }, { s_size: 3, s: s_6_13, substring_i: -2, result: -1, function: 1 }, { s_size: 4, s: s_6_14, substring_i: -3, result: -1, function: 2 }, { s_size: 3, s: s_6_15, substring_i: -4, result: 2, function: 0 }, { s_size: 4, s: s_6_16, substring_i: -5, result: -1, function: 1 }, { s_size: 3, s: s_6_17, substring_i: -6, result: 3, function: 0 }, { s_size: 4, s: s_6_18, substring_i: -7, result: -1, function: 1 }, { s_size: 3, s: s_6_19, substring_i: -8, result: 4, function: 0 }, { s_size: 4, s: s_6_20, substring_i: -9, result: 5, function: 0 }, { s_size: 4, s: s_6_21, substring_i: -10, result: 6, function: 0 }, { s_size: 2, s: s_6_22, substring_i: 0, result: 8, function: 0 }, { s_size: 4, s: s_6_23, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_6_24, substring_i: -2, result: -1, function: 0 }, { s_size: 4, s: s_6_25, substring_i: -3, result: -1, function: 0 }, { s_size: 3, s: s_6_26, substring_i: -4, result: -1, function: 0 }, { s_size: 4, s: s_6_27, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_6_28, substring_i: -2, result: -1, function: 0 }, { s_size: 4, s: s_6_29, substring_i: -3, result: 2, function: 0 }]);

export function af_6(z: SN_env): number {
  switch (z.af) {
    case 1:
      return r_VI(z);
    case 2:
      return r_LONG(z);
  }
  return -1;
}

export const s_7_0: Ptr = byteArray([101 /* 'e' */, 106 /* 'j' */, 97 /* 'a' */], 3);
export const s_7_1: Ptr = byteArray([109 /* 'm' */, 109 /* 'm' */, 97 /* 'a' */], 3);
export const s_7_2: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 109 /* 'm' */, 97 /* 'a' */], 4);
export const s_7_3: Ptr = byteArray([109 /* 'm' */, 112 /* 'p' */, 97 /* 'a' */], 3);
export const s_7_4: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 112 /* 'p' */, 97 /* 'a' */], 4);
export const s_7_5: Ptr = byteArray([109 /* 'm' */, 109 /* 'm' */, 105 /* 'i' */], 3);
export const s_7_6: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 109 /* 'm' */, 105 /* 'i' */], 4);
export const s_7_7: Ptr = byteArray([109 /* 'm' */, 112 /* 'p' */, 105 /* 'i' */], 3);
export const s_7_8: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 112 /* 'p' */, 105 /* 'i' */], 4);
export const s_7_9: Ptr = byteArray([101 /* 'e' */, 106 /* 'j' */, 0xc3, 0xa4], 4);
export const s_7_10: Ptr = byteArray([109 /* 'm' */, 109 /* 'm' */, 0xc3, 0xa4], 4);
export const s_7_11: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 109 /* 'm' */, 0xc3, 0xa4], 5);
export const s_7_12: Ptr = byteArray([109 /* 'm' */, 112 /* 'p' */, 0xc3, 0xa4], 4);
export const s_7_13: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 112 /* 'p' */, 0xc3, 0xa4], 5);
export const a_7: among[] = structArray(among, 14, [{ s_size: 3, s: s_7_0, substring_i: 0, result: -1, function: 0 }, { s_size: 3, s: s_7_1, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_2, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_7_3, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_4, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_7_5, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_6, substring_i: -1, result: -1, function: 0 }, { s_size: 3, s: s_7_7, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_7_8, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_7_9, substring_i: 0, result: -1, function: 0 }, { s_size: 4, s: s_7_10, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_7_11, substring_i: -1, result: -1, function: 0 }, { s_size: 4, s: s_7_12, substring_i: 0, result: 1, function: 0 }, { s_size: 5, s: s_7_13, substring_i: -1, result: -1, function: 0 }]);
export const s_9_0: Ptr = byteArray([109 /* 'm' */, 109 /* 'm' */, 97 /* 'a' */], 3);
export const s_9_1: Ptr = byteArray([105 /* 'i' */, 109 /* 'm' */, 109 /* 'm' */, 97 /* 'a' */], 4);
export const a_9: among[] = structArray(among, 2, [{ s_size: 3, s: s_9_0, substring_i: 0, result: 1, function: 0 }, { s_size: 4, s: s_9_1, substring_i: -1, result: -1, function: 0 }]);
export const g_AEI: Ptr = byteArray([17, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 8], 17);
export const g_C: Ptr = byteArray([119, 223, 119, 1], 4);
export const g_V1: Ptr = byteArray([17, 65, 16, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 8, 0, 32], 19);
export const g_V2: Ptr = byteArray([17, 65, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 8, 0, 32], 19);
export const g_particle_end: Ptr = byteArray([17, 97, 24, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 8, 0, 32], 19);

export function r_mark_regions(z: SN_env): number {
  (z as any as SN_local).i_p1 = z.l;
  (z as any as SN_local).i_p2 = z.l;
  {
    const ret: number = out_grouping_U(z, g_V1, 97, 246, 1);
    if (ret < 0) {
      return 0;
    }
    z.c += ret;
  }
  {
    const ret: number = in_grouping_U(z, g_V1, 97, 246, 1);
    if (ret < 0) {
      return 0;
    }
    z.c += ret;
  }
  (z as any as SN_local).i_p1 = z.c;
  {
    const ret: number = out_grouping_U(z, g_V1, 97, 246, 1);
    if (ret < 0) {
      return 0;
    }
    z.c += ret;
  }
  {
    const ret: number = in_grouping_U(z, g_V1, 97, 246, 1);
    if (ret < 0) {
      return 0;
    }
    z.c += ret;
  }
  (z as any as SN_local).i_p2 = z.c;
  return 1;
}

export function r_R2(z: SN_env): number {
  return +((z as any as SN_local).i_p2 <= z.c);
}

export function r_particle_etc(z: SN_env): number {
  let among_var: number = 0;
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    z.ket = z.c;
    among_var = find_among_b(z, firstOf(a_0), 10, null);
    if (among_var === 0) {
      z.lb = v_1;
      return 0;
    }
    z.bra = z.c;
    z.lb = v_1;
  }
  switch (among_var) {
    case 1:
      if (in_grouping_b_U(z, g_particle_end, 97, 246, 0)) {
        return 0;
      }
      break;
    case 2:
      {
        const ret: number = r_R2(z);
        if (ret <= 0) {
          return ret;
        }
      }
      break;
  }
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_possessive(z: SN_env): number {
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
    among_var = find_among_b(z, firstOf(a_4), 9, null);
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
        lab0: {
          v_2 = z.l - z.c;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 107 /* 'k' */) {
            break lab0;
          }
          z.c--;
          return 0;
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
      z.ket = z.c;
      if (eq_s_b(z, 3, s_0) === 0) {
        return 0;
      }
      z.bra = z.c;
      {
        const ret: number = slice_from_s(z, 3, s_1);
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
    case 4:
      if (z.c - 1 <= z.lb || z.p.$u8(z.c - 1) !== 97) {
        return 0;
      }
      if (find_among_b(z, firstOf(a_1), 6, null) === 0) {
        return 0;
      }
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 5:
      if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) !== 164) {
        return 0;
      }
      if (find_among_b(z, firstOf(a_2), 6, null) === 0) {
        return 0;
      }
      {
        const ret: number = slice_del(z);
        if (ret < 0) {
          return ret;
        }
      }
      break;
    case 6:
      if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) !== 101) {
        return 0;
      }
      if (find_among_b(z, firstOf(a_3), 2, null) === 0) {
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

export function r_LONG(z: SN_env): number {
  return +(find_among_b(z, firstOf(a_5), 7, null) !== 0);
}

export function r_VI(z: SN_env): number {
  if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 105 /* 'i' */) {
    return 0;
  }
  z.c--;
  return +(in_grouping_b_U(z, g_V2, 97, 246, 0) === 0);
}

export function r_case_ending(z: SN_env): number {
  let v_2: number = 0;
  let v_4: number = 0;
  let among_var: number = 0;
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    z.ket = z.c;
    among_var = find_among_b(z, firstOf(a_6), 30, af_6);
    if (among_var === 0) {
      z.lb = v_1;
      return 0;
    }
    z.bra = z.c;
    z.lb = v_1;
  }
  switch (among_var) {
    case 1:
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 97 /* 'a' */) {
        return 0;
      }
      z.c--;
      break;
    case 2:
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 101 /* 'e' */) {
        return 0;
      }
      z.c--;
      break;
    case 3:
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 105 /* 'i' */) {
        return 0;
      }
      z.c--;
      break;
    case 4:
      if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 111 /* 'o' */) {
        return 0;
      }
      z.c--;
      break;
    case 5:
      if (eq_s_b(z, 2, s_2) === 0) {
        return 0;
      }
      break;
    case 6:
      if (eq_s_b(z, 2, s_3) === 0) {
        return 0;
      }
      break;
    case 7:
      {
        lab0: {
          v_2 = z.l - z.c;
          {
            const v_3: number = z.l - z.c;
            do {
              lab1: {
                v_4 = z.l - z.c;
                {
                  const ret: number = r_LONG(z);
                  if (ret === 0) {
                    break lab1;
                  }
                  if (ret < 0) {
                    return ret;
                  }
                }
                break;
              }
              z.c = z.l - v_4;
              if (eq_s_b(z, 2, s_4) === 0) {
                z.c = z.l - v_2;
                break lab0;
              }
            } while (false);
            z.c = z.l - v_3;
            {
              const ret: number = skip_b_utf8(z.p, z.c, z.lb, 1);
              if (ret < 0) {
                z.c = z.l - v_2;
                break lab0;
              }
              z.c = ret;
            }
          }
          z.bra = z.c;
        }
      }
      break;
    case 8:
      if (in_grouping_b_U(z, g_V1, 97, 246, 0)) {
        return 0;
      }
      if (in_grouping_b_U(z, g_C, 98, 122, 0)) {
        return 0;
      }
      break;
  }
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  (z as any as SN_local).b_ending_removed = 1;
  return 1;
}

export function r_other_endings(z: SN_env): number {
  let v_2: number = 0;
  let among_var: number = 0;
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p2) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p2;
    z.ket = z.c;
    among_var = find_among_b(z, firstOf(a_7), 14, null);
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
        lab0: {
          v_2 = z.l - z.c;
          if (eq_s_b(z, 2, s_5) === 0) {
            break lab0;
          }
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
  return 1;
}

export function r_i_plural(z: SN_env): number {
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    z.ket = z.c;
    if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 105 && z.p.$u8(z.c - 1) !== 106) {
      z.lb = v_1;
      return 0;
    }
    z.c--;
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

export function r_t_plural(z: SN_env): number {
  let v_4: number = 0;
  let among_var: number = 0;
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    z.ket = z.c;
    if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 116 /* 't' */) {
      z.lb = v_1;
      return 0;
    }
    z.c--;
    z.bra = z.c;
    {
      const v_2: number = z.l - z.c;
      if (in_grouping_b_U(z, g_V1, 97, 246, 0)) {
        z.lb = v_1;
        return 0;
      }
      z.c = z.l - v_2;
    }
    {
      const ret: number = slice_del(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.lb = v_1;
  }
  {
    let v_3: number = 0;
    if (z.c < (z as any as SN_local).i_p2) {
      return 0;
    }
    v_3 = z.lb;
    z.lb = (z as any as SN_local).i_p2;
    z.ket = z.c;
    if (z.c - 2 <= z.lb || z.p.$u8(z.c - 1) !== 97) {
      z.lb = v_3;
      return 0;
    }
    among_var = find_among_b(z, firstOf(a_9), 2, null);
    if (among_var === 0) {
      z.lb = v_3;
      return 0;
    }
    z.bra = z.c;
    z.lb = v_3;
  }
  switch (among_var) {
    case 1:
      {
        lab0: {
          v_4 = z.l - z.c;
          if (eq_s_b(z, 2, s_6) === 0) {
            break lab0;
          }
          return 0;
        }
        z.c = z.l - v_4;
      }
      break;
  }
  {
    const ret: number = slice_del(z);
    if (ret < 0) {
      return ret;
    }
  }
  return 1;
}

export function r_tidy(z: SN_env): number {
  let v_2: number = 0;
  let v_4: number = 0;
  let v_5: number = 0;
  let v_6: number = 0;
  let v_7: number = 0;
  {
    let v_1: number = 0;
    if (z.c < (z as any as SN_local).i_p1) {
      return 0;
    }
    v_1 = z.lb;
    z.lb = (z as any as SN_local).i_p1;
    {
      lab0: {
        v_2 = z.l - z.c;
        {
          const v_3: number = z.l - z.c;
          {
            const ret: number = r_LONG(z);
            if (ret === 0) {
              break lab0;
            }
            if (ret < 0) {
              return ret;
            }
          }
          z.c = z.l - v_3;
          z.ket = z.c;
          {
            const ret: number = skip_b_utf8(z.p, z.c, z.lb, 1);
            if (ret < 0) {
              break lab0;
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
      }
      z.c = z.l - v_2;
    }
    {
      lab1: {
        v_4 = z.l - z.c;
        z.ket = z.c;
        if (in_grouping_b_U(z, g_AEI, 97, 228, 0)) {
          break lab1;
        }
        z.bra = z.c;
        if (in_grouping_b_U(z, g_C, 98, 122, 0)) {
          break lab1;
        }
        {
          const ret: number = slice_del(z);
          if (ret < 0) {
            return ret;
          }
        }
      }
      z.c = z.l - v_4;
    }
    {
      lab2: {
        v_5 = z.l - z.c;
        z.ket = z.c;
        if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 106 /* 'j' */) {
          break lab2;
        }
        z.c--;
        z.bra = z.c;
        do {
          lab3: {
            v_6 = z.l - z.c;
            if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 111 /* 'o' */) {
              break lab3;
            }
            z.c--;
            break;
          }
          z.c = z.l - v_6;
          if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 117 /* 'u' */) {
            break lab2;
          }
          z.c--;
        } while (false);
        {
          const ret: number = slice_del(z);
          if (ret < 0) {
            return ret;
          }
        }
      }
      z.c = z.l - v_5;
    }
    {
      lab4: {
        v_7 = z.l - z.c;
        z.ket = z.c;
        if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 111 /* 'o' */) {
          break lab4;
        }
        z.c--;
        z.bra = z.c;
        if (z.c <= z.lb || z.p.$u8(z.c - 1) !== 106 /* 'j' */) {
          break lab4;
        }
        z.c--;
        {
          const ret: number = slice_del(z);
          if (ret < 0) {
            return ret;
          }
        }
      }
      z.c = z.l - v_7;
    }
    z.lb = v_1;
  }
  if (in_grouping_b_U(z, g_V1, 97, 246, 1) < 0) {
    return 0;
  }
  z.ket = z.c;
  if (in_grouping_b_U(z, g_C, 98, 122, 0)) {
    return 0;
  }
  z.bra = z.c;
  {
    const ret: number = slice_to(z, (z as any as SN_local).s_x$);
    if (ret < 0) {
      return ret;
    }
  }
  if (eq_v_b(z, (z as any as SN_local).s_x) === 0) {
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

export function finnish_UTF_8_stem(z: SN_env): number {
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
  (z as any as SN_local).b_ending_removed = 0;
  z.lb = z.c;
  z.c = z.l;
  {
    const v_2: number = z.l - z.c;
    {
      const ret: number = r_particle_etc(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_2;
  }
  {
    const v_3: number = z.l - z.c;
    {
      const ret: number = r_possessive(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_3;
  }
  {
    const v_4: number = z.l - z.c;
    {
      const ret: number = r_case_ending(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_4;
  }
  {
    const v_5: number = z.l - z.c;
    {
      const ret: number = r_other_endings(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_5;
  }
  do {
    lab0: {
      if ((z as any as SN_local).b_ending_removed === 0) {
        break lab0;
      }
      {
        const v_6: number = z.l - z.c;
        {
          const ret: number = r_i_plural(z);
          if (ret < 0) {
            return ret;
          }
        }
        z.c = z.l - v_6;
      }
      break;
    }
    {
      const v_7: number = z.l - z.c;
      {
        const ret: number = r_t_plural(z);
        if (ret < 0) {
          return ret;
        }
      }
      z.c = z.l - v_7;
    }
  } while (false);
  {
    const v_8: number = z.l - z.c;
    {
      const ret: number = r_tidy(z);
      if (ret < 0) {
        return ret;
      }
    }
    z.c = z.l - v_8;
  }
  z.c = z.lb;
  return 1;
}

export function finnish_UTF_8_create_env(): SN_env {
  const z: SN_env = SN_new_env(sizeof(SN_local));
  if (z) {
    (z as any as SN_local).b_ending_removed = 0;
    (z as any as SN_local).s_x = null;
    (z as any as SN_local).i_p2 = 0;
    (z as any as SN_local).i_p1 = 0;
    if (((z as any as SN_local).s_x = create_s()) === null) {
      finnish_UTF_8_close_env(z);
      return null;
    }
  }
  return z;
}

export function finnish_UTF_8_close_env(z: SN_env): void {
  if (z) {
    lose_s((z as any as SN_local).s_x);
  }
  SN_delete_env(z);
}
