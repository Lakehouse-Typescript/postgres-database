import { HEAD, among } from '../../../include/snowball/libstemmer/snowball_runtime.ts';
import { Arr, Ptr, arrAt, memOf, memcmp, memmove, offOf, ptrTo, readI32 } from '../../../runtime/c.ts';
import { palloc, pfree, repalloc } from '../../../runtime/memory.ts';
import type { SN_env, symbol_ } from '../../../include/snowball/libstemmer/api.ts';

export const CREATE_SIZE = 1;

export function create_s(): Ptr {
  let p: Ptr = null;
  const mem: any = palloc(10);
  if (mem === null) {
    return null;
  }
  p = mem.$add(HEAD);
  arrAt(p.$add(-8), "i32")[0] = CREATE_SIZE;
  arrAt(p.$add(-4), "i32")[0] = 0;
  return p;
}

export function lose_s(p: Ptr): void {
  if (p === null) {
    return;
  }
  pfree(p.$add(-8));
}

/**
 * new_p = skip_utf8(p, c, l, n); skips n characters forwards from p + c.
 * new_p is the new position, or -1 on failure.
 *
 * -- used to implement hop and next in the utf8 case.
 */
export function skip_utf8(p: Ptr, c: number, limit: number, n: number): number {
  let b: number = 0;
  if (n < 0) {
    return -1;
  }
  for (; n > 0; n--) {
    if (c >= limit) {
      return -1;
    }
    b = p.$m.u8[p.$o + c++];
    if (b >= 0xc0) {
      // 1100 0000
      while (c < limit) {
        b = p.$m.u8[p.$o + c];
        if (b >= 0xc0 || b < 0x80) {
          break;
        }
        // break unless b is 10------
        c++;
      }
    }
  }
  return c;
}

/**
 * new_p = skip_b_utf8(p, c, lb, n); skips n characters backwards from p + c - 1
 * new_p is the new position, or -1 on failure.
 *
 * -- used to implement hop and next in the utf8 case.
 */
export function skip_b_utf8(p: Ptr, c: number, limit: number, n: number): number {
  let b: number = 0;
  if (n < 0) {
    return -1;
  }
  for (; n > 0; n--) {
    if (c <= limit) {
      return -1;
    }
    b = p.$m.u8[p.$o + --c];
    if (b >= 0x80) {
      // 1000 0000
      while (c > limit) {
        b = p.$m.u8[p.$o + c];
        if (b >= 0xc0) {
          break;
        }
        // 1100 0000
        c--;
      }
    }
  }
  return c;
}

/** Code for character groupings: utf8 cases */
export function get_utf8(p: Ptr, c: number, l: number, slot: Arr<number>): number {
  let b0: number = 0;
  let b1: number = 0;
  let b2: number = 0;
  if (c >= l) {
    return 0;
  }
  b0 = p.$m.u8[p.$o + c++];
  if (b0 < 0xc0 || c === l) {
    // 1100 0000
    slot[0] = b0;
    return 1;
  }
  b1 = p.$m.u8[p.$o + c++] & 0x3f;
  if (b0 < 0xe0 || c === l) {
    // 1110 0000
    slot[0] = (b0 & 0x1f) << 6 | b1;
    return 2;
  }
  b2 = p.$m.u8[p.$o + c++] & 0x3f;
  if (b0 < 0xf0 || c === l) {
    // 1111 0000
    slot[0] = (b0 & 0xf) << 12 | b1 << 6 | b2;
    return 3;
  }
  slot[0] = (b0 & 0x7) << 18 | b1 << 12 | b2 << 6 | p.$m.u8[p.$o + c] & 0x3f;
  return 4;
}

export function get_b_utf8(p: Ptr, c: number, lb: number, slot: Arr<number>): number {
  let a: number = 0;
  let b: number = 0;
  if (c <= lb) {
    return 0;
  }
  b = p.$m.u8[p.$o + --c];
  if (b < 0x80 || c === lb) {
    // 1000 0000
    slot[0] = b;
    return 1;
  }
  a = b & 0x3f;
  b = p.$m.u8[p.$o + --c];
  if (b >= 0xc0 || c === lb) {
    // 1100 0000
    slot[0] = (b & 0x1f) << 6 | a;
    return 2;
  }
  a |= (b & 0x3f) << 6;
  b = p.$m.u8[p.$o + --c];
  if (b >= 0xe0 || c === lb) {
    // 1110 0000
    slot[0] = (b & 0xf) << 12 | a;
    return 3;
  }
  slot[0] = (p.$m.u8[p.$o + --c] & 0x7) << 18 | (b & 0x3f) << 12 | a;
  return 4;
}

export function in_grouping_U(z: SN_env, s: Ptr, min: number, max: number, repeat: number): number {
  do {
    const ch = [0];
    const w: number = get_utf8(z.p, z.c, z.l, ch);
    if (w === 0) {
      return -1;
    }
    if (ch[0] > max || (ch[0] -= min) < 0 || (s.$m.u8[s.$o + (ch[0] >> 3)] & 0x1 << (ch[0] & 0x7)) === 0) {
      return w;
    }
    z.c += w;
  } while (repeat);
  return 0;
}

export function in_grouping_b_U(z: SN_env, s: Ptr, min: number, max: number, repeat: number): number {
  do {
    const ch = [0];
    const w: number = get_b_utf8(z.p, z.c, z.lb, ch);
    if (w === 0) {
      return -1;
    }
    if (ch[0] > max || (ch[0] -= min) < 0 || (s.$m.u8[s.$o + (ch[0] >> 3)] & 0x1 << (ch[0] & 0x7)) === 0) {
      return w;
    }
    z.c -= w;
  } while (repeat);
  return 0;
}

export function out_grouping_U(z: SN_env, s: Ptr, min: number, max: number, repeat: number): number {
  do {
    const ch = [0];
    const w: number = get_utf8(z.p, z.c, z.l, ch);
    if (w === 0) {
      return -1;
    }
    if (!(ch[0] > max || (ch[0] -= min) < 0 || (s.$m.u8[s.$o + (ch[0] >> 3)] & 0x1 << (ch[0] & 0x7)) === 0)) {
      return w;
    }
    z.c += w;
  } while (repeat);
  return 0;
}

export function out_grouping_b_U(z: SN_env, s: Ptr, min: number, max: number, repeat: number): number {
  do {
    const ch = [0];
    const w: number = get_b_utf8(z.p, z.c, z.lb, ch);
    if (w === 0) {
      return -1;
    }
    if (!(ch[0] > max || (ch[0] -= min) < 0 || (s.$m.u8[s.$o + (ch[0] >> 3)] & 0x1 << (ch[0] & 0x7)) === 0)) {
      return w;
    }
    z.c -= w;
  } while (repeat);
  return 0;
}

/** Code for character groupings: non-utf8 cases */
export function in_grouping(z: SN_env, s: Ptr, min: number, max: number, repeat: number): number {
  do {
    let ch: number = 0;
    if (z.c >= z.l) {
      return -1;
    }
    ch = z.p.$u8(z.c);
    if (ch > max || (ch -= min) < 0 || (s.$m.u8[s.$o + (ch >> 3)] & 0x1 << (ch & 0x7)) === 0) {
      return 1;
    }
    z.c++;
  } while (repeat);
  return 0;
}

export function in_grouping_b(z: SN_env, s: Ptr, min: number, max: number, repeat: number): number {
  do {
    let ch: number = 0;
    if (z.c <= z.lb) {
      return -1;
    }
    ch = z.p.$u8(z.c - 1);
    if (ch > max || (ch -= min) < 0 || (s.$m.u8[s.$o + (ch >> 3)] & 0x1 << (ch & 0x7)) === 0) {
      return 1;
    }
    z.c--;
  } while (repeat);
  return 0;
}

export function out_grouping(z: SN_env, s: Ptr, min: number, max: number, repeat: number): number {
  do {
    let ch: number = 0;
    if (z.c >= z.l) {
      return -1;
    }
    ch = z.p.$u8(z.c);
    if (!(ch > max || (ch -= min) < 0 || (s.$m.u8[s.$o + (ch >> 3)] & 0x1 << (ch & 0x7)) === 0)) {
      return 1;
    }
    z.c++;
  } while (repeat);
  return 0;
}

export function out_grouping_b(z: SN_env, s: Ptr, min: number, max: number, repeat: number): number {
  do {
    let ch: number = 0;
    if (z.c <= z.lb) {
      return -1;
    }
    ch = z.p.$u8(z.c - 1);
    if (!(ch > max || (ch -= min) < 0 || (s.$m.u8[s.$o + (ch >> 3)] & 0x1 << (ch & 0x7)) === 0)) {
      return 1;
    }
    z.c--;
  } while (repeat);
  return 0;
}

export function eq_s(z: SN_env, s_size: number, s: Ptr): number {
  if (z.l - z.c < s_size || memcmp(z.p.$add(z.c), s, s_size * 1) !== 0) {
    return 0;
  }
  z.c += s_size;
  return 1;
}

export function eq_s_b(z: SN_env, s_size: number, s: Ptr): number {
  if (z.c - z.lb < s_size || memcmp(z.p.$add(z.c + -s_size), s, s_size * 1) !== 0) {
    return 0;
  }
  z.c -= s_size;
  return 1;
}

export function eq_v(z: SN_env, p: Ptr): number {
  return eq_s(z, readI32(p.$add(-4)), p);
}

export function eq_v_b(z: SN_env, p: Ptr): number {
  return eq_s_b(z, readI32(p.$add(-4)), p);
}

export function find_among(z: SN_env, v: among, v_size: number, call_among_func: (a0: SN_env) => number): number {
  let i: number = 0;
  let j: number = v_size;
  const c: number = z.c;
  const l: number = z.l;
  const q: Ptr = z.p.$add(c);
  let w: among = null;
  let common_i: number = 0;
  let common_j: number = 0;
  let first_key_inspected: number = 0;
  while (true) {
    const k: number = i + (j - i >> 1);
    let diff: number = 0;
    let common: number = common_i < common_j ? common_i : common_j; // smaller
    w = among.at(v, k);
    {
      let i2: number = 0;
      for (i2 = common; i2 < w.s_size; i2++) {
        if (c + common === l) {
          diff = -1;
          break;
        }
        diff = q.$m.u8[q.$o + common] - w.s.$u8(i2);
        if (diff !== 0) {
          break;
        }
        common++;
      }
    }
    if (diff < 0) {
      j = k;
      common_j = common;
    } else {
      i = k;
      common_i = common;
    }
    if (j - i <= 1) {
      if (i > 0) {
        break;
      }
      // v->s has been inspected
      if (j === i) {
        break;
      }
      // only one item in v
      // - but now we need to go round once more to get
      // v->s inspected. This looks messy, but is actually
      // the optimal approach.
      if (first_key_inspected) {
        break;
      }
      first_key_inspected = 1;
    }
  }
  w = among.at(v, i);
  while (true) {
    if (common_i >= w.s_size) {
      z.c = c + w.s_size;
      if (w.function === 0) {
        return w.result;
      }
      z.af = w.function;
      if (call_among_func(z)) {
        z.c = c + w.s_size;
        return w.result;
      }
    }
    if (w.substring_i === 0) {
      return 0;
    }
    w = among.at(w, w.substring_i);
  }
}

/** find_among_b is for backwards processing. Same comments apply */
export function find_among_b(z: SN_env, v: among, v_size: number, call_among_func: (a0: SN_env) => number): number {
  let i: number = 0;
  let j: number = v_size;
  const c: number = z.c;
  const lb: number = z.lb;
  const q: Ptr = z.p.$add(c + -1);
  let w: among = null;
  let common_i: number = 0;
  let common_j: number = 0;
  let first_key_inspected: number = 0;
  while (true) {
    const k: number = i + (j - i >> 1);
    let diff: number = 0;
    let common: number = common_i < common_j ? common_i : common_j;
    w = among.at(v, k);
    {
      let i2: number = 0;
      for (i2 = w.s_size - 1 - common; i2 >= 0; i2--) {
        if (c - common === lb) {
          diff = -1;
          break;
        }
        diff = q.$m.u8[q.$o + -common] - w.s.$u8(i2);
        if (diff !== 0) {
          break;
        }
        common++;
      }
    }
    if (diff < 0) {
      j = k;
      common_j = common;
    } else {
      i = k;
      common_i = common;
    }
    if (j - i <= 1) {
      if (i > 0) {
        break;
      }
      if (j === i) {
        break;
      }
      if (first_key_inspected) {
        break;
      }
      first_key_inspected = 1;
    }
  }
  w = among.at(v, i);
  while (true) {
    if (common_i >= w.s_size) {
      z.c = c - w.s_size;
      if (w.function === 0) {
        return w.result;
      }
      z.af = w.function;
      if (call_among_func(z)) {
        z.c = c - w.s_size;
        return w.result;
      }
    }
    if (w.substring_i === 0) {
      return 0;
    }
    w = among.at(w, w.substring_i);
  }
}

/**
 * Increase the size of the buffer pointed to by p to at least n symbols.
 * On success, returns 0.  If insufficient memory, returns -1.
 */
export function increase_size(p: Arr<Ptr>, n: number): number {
  const new_size: number = n + 20;
  const mem: any = repalloc(p[0].$add(-8), 8 + (new_size + 1) * 1);
  let q: Ptr = null;
  if (mem === null) {
    return -1;
  }
  q = mem.$add(HEAD);
  arrAt(q.$add(-8), "i32")[0] = new_size;
  p[0] = q;
  return 0;
}

/**
 * to replace symbols between c_bra and c_ket in z->p by the
 * s_size symbols at s.
 * Returns 0 on success, -1 on error.
 */
export function replace_s(z: SN_env, c_bra: number, c_ket: number, s_size: number, s: Ptr): number {
  const adjustment: number = s_size - (c_ket - c_bra);
  if (adjustment !== 0) {
    const len: number = readI32(z.p.$add(-4));
    if (adjustment + len > readI32(z.p.$add(-8))) {
      {
        const snowball_err: number = increase_size(z.p$, adjustment + len);
        if (snowball_err < 0) {
          return snowball_err;
        }
      }
    }
    memmove(z.p.$add(c_ket + adjustment), z.p.$add(c_ket), (len - c_ket) * 1);
    arrAt(z.p.$add(-4), "i32")[0] = adjustment + len;
    z.l += adjustment;
    if (z.c >= c_ket) {
      z.c += adjustment;
    } else if (z.c > c_bra) {
      z.c = c_bra;
    }
  }
  if (s_size) {
    memmove(z.p.$add(c_bra), s, s_size * 1);
  }
  return 0;
}

export function slice_check(z: SN_env): number {
  if (z.bra < 0 || z.bra > z.ket || z.ket > z.l || z.l > readI32(z.p.$add(-4))) {
    // this line could be removed
    return -1;
  }
  return 0;
}

export function slice_from_s(z: SN_env, s_size: number, s: Ptr): number {
  {
    const snowball_err: number = slice_check(z);
    if (snowball_err < 0) {
      return snowball_err;
    }
  }
  {
    const snowball_err: number = replace_s(z, z.bra, z.ket, s_size, s);
    if (snowball_err < 0) {
      return snowball_err;
    }
  }
  z.ket = z.bra + s_size;
  return 0;
}

export function slice_from_v(z: SN_env, p: Ptr): number {
  return slice_from_s(z, readI32(p.$add(-4)), p);
}

export function slice_del(z: SN_env): number {
  {
    const snowball_err: number = slice_check(z);
    if (snowball_err < 0) {
      return snowball_err;
    }
  }
  {
    const slice_size: number = z.ket - z.bra;
    if (slice_size !== 0) {
      const len: number = readI32(z.p.$add(-4));
      memmove(z.p.$add(z.bra), z.p.$add(z.ket), (len - z.ket) * 1);
      arrAt(z.p.$add(-4), "i32")[0] = len - slice_size;
      z.l -= slice_size;
      if (z.c >= z.ket) {
        z.c -= slice_size;
      } else if (z.c > z.bra) {
        z.c = z.bra;
      }
    }
  }
  z.ket = z.bra;
  return 0;
}

export function insert_s(z: SN_env, bra: number, ket: number, s_size: number, s: Ptr): number {
  {
    const snowball_err: number = replace_s(z, bra, ket, s_size, s);
    if (snowball_err < 0) {
      return snowball_err;
    }
  }
  if (bra <= z.ket) {
    const adjustment: number = s_size - (ket - bra);
    z.ket += adjustment;
    if (bra <= z.bra) {
      z.bra += adjustment;
    }
  }
  return 0;
}

export function insert_v(z: SN_env, bra: number, ket: number, p: Ptr): number {
  return insert_s(z, bra, ket, readI32(p.$add(-4)), p);
}

export function slice_to(z: SN_env, p: Arr<Ptr>): number {
  {
    const snowball_err: number = slice_check(z);
    if (snowball_err < 0) {
      return snowball_err;
    }
  }
  {
    const len: number = z.ket - z.bra;
    if (readI32(p[0].$add(-8)) < len) {
      {
        const snowball_err: number = increase_size(p, len);
        if (snowball_err < 0) {
          return snowball_err;
        }
      }
    }
    memmove(p[0], z.p.$add(z.bra), len * 1);
    arrAt(p[0].$add(-4), "i32")[0] = len;
  }
  return 0;
}

export function assign_to(z: SN_env, p: Arr<Ptr>): number {
  const len: number = z.l;
  if (readI32(p[0].$add(-8)) < len) {
    {
      const snowball_err: number = increase_size(p, len);
      if (snowball_err < 0) {
        return snowball_err;
      }
    }
  }
  memmove(p[0], z.p, len * 1);
  arrAt(p[0].$add(-4), "i32")[0] = len;
  return 0;
}

export function len_utf8(p_in: Ptr): number {
  let p$ = memOf(p_in), p = offOf(p_in);
  let size: number = readI32(ptrTo(p$, p).$add(-4));
  let len: number = 0;
  while (size--) {
    const b: symbol_ = p$.u8[p++];
    if (b >= 0xc0 || b < 0x80) {
      ++len;
    }
  }
  return len;
}
