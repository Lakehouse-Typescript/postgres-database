// BIG5 support functions (CNS 116643-1992 * plane 1 and plane 2).
// This program is partially copied from lv(Multilingual file viewer)
// and slightly modified. lv is written and copyrighted by NARITA Tomio
// (nrt@web.ad.jp).
//
// 1999/1/15 Tatsuo Ishii
//
// src/backend/utils/mb/conversion_procs/euc_tw_and_big5/big5.c
import { LC_CNS11643_1, LC_CNS11643_2, LC_CNS11643_3, LC_CNS11643_4 } from '../../../../../include/mb/pg_wchar.ts';
import { Arr, Layout, Ptr, Struct, elemAt, firstOf, structArray } from '../../../../../runtime/c.ts';

export class codes_t extends Struct {
  code: number = 0;
  peer: number = 0;
  $copy(s: any): void { this.code = s.code; this.peer = s.peer; }
  $clear(): void { this.code = 0; this.peer = 0; }
  static at(p: codes_t, i: number): codes_t { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["code", 0, "u16", 0], ["peer", 2, "u16", 0]];
}

// can be used in either frontend or backend
// map Big5 Level 1 to CNS 11643-1992 Plane 1
export const big5Level1ToCnsPlane1: codes_t[] = structArray(codes_t, 25, [{ code: 0xa140, peer: 0x2121 }, { code: 0xa1f6, peer: 0x2258 }, { code: 0xa1f7, peer: 0x2257 }, { code: 0xa1f8, peer: 0x2259 }, { code: 0xa2af, peer: 0x2421 }, { code: 0xa3c0, peer: 0x4221 }, { code: 0xa3e1, peer: 0x0 }, { code: 0xa440, peer: 0x4421 }, { code: 0xacfe, peer: 0x5753 }, { code: 0xacff, peer: 0x0 }, { code: 0xad40, peer: 0x5323 }, { code: 0xafd0, peer: 0x5754 }, { code: 0xbbc8, peer: 0x6b51 }, { code: 0xbe52, peer: 0x6b50 }, { code: 0xbe53, peer: 0x6f5c }, { code: 0xc1ab, peer: 0x7536 }, { code: 0xc2cb, peer: 0x7535 }, { code: 0xc2cc, peer: 0x7737 }, { code: 0xc361, peer: 0x782e }, { code: 0xc3b9, peer: 0x7865 }, { code: 0xc3ba, peer: 0x7864 }, { code: 0xc3bb, peer: 0x7866 }, { code: 0xc456, peer: 0x782d }, { code: 0xc457, peer: 0x7962 }, { code: 0xc67f, peer: 0x0 }]); // range

// map CNS 11643-1992 Plane 1 to Big5 Level 1
export const cnsPlane1ToBig5Level1: codes_t[] = structArray(codes_t, 26, [{ code: 0x2121, peer: 0xa140 }, { code: 0x2257, peer: 0xa1f7 }, { code: 0x2258, peer: 0xa1f6 }, { code: 0x2259, peer: 0xa1f8 }, { code: 0x234f, peer: 0x0 }, { code: 0x2421, peer: 0xa2af }, { code: 0x2571, peer: 0x0 }, { code: 0x4221, peer: 0xa3c0 }, { code: 0x4242, peer: 0x0 }, { code: 0x4421, peer: 0xa440 }, { code: 0x5323, peer: 0xad40 }, { code: 0x5753, peer: 0xacfe }, { code: 0x5754, peer: 0xafd0 }, { code: 0x6b50, peer: 0xbe52 }, { code: 0x6b51, peer: 0xbbc8 }, { code: 0x6f5c, peer: 0xbe53 }, { code: 0x7535, peer: 0xc2cb }, { code: 0x7536, peer: 0xc1ab }, { code: 0x7737, peer: 0xc2cc }, { code: 0x782d, peer: 0xc456 }, { code: 0x782e, peer: 0xc361 }, { code: 0x7864, peer: 0xc3ba }, { code: 0x7865, peer: 0xc3b9 }, { code: 0x7866, peer: 0xc3bb }, { code: 0x7962, peer: 0xc457 }, { code: 0x7d4c, peer: 0x0 }]); // range

// map Big5 Level 2 to CNS 11643-1992 Plane 2
export const big5Level2ToCnsPlane2: codes_t[] = structArray(codes_t, 48, [{ code: 0xc940, peer: 0x2121 }, { code: 0xc94a, peer: 0x0 }, { code: 0xc94b, peer: 0x212b }, { code: 0xc96c, peer: 0x214d }, { code: 0xc9be, peer: 0x214c }, { code: 0xc9bf, peer: 0x217d }, { code: 0xc9ed, peer: 0x224e }, { code: 0xcaf7, peer: 0x224d }, { code: 0xcaf8, peer: 0x2439 }, { code: 0xd77a, peer: 0x3f6a }, { code: 0xd77b, peer: 0x387e }, { code: 0xdba7, peer: 0x3f6b }, { code: 0xddfc, peer: 0x4176 }, { code: 0xddfd, peer: 0x4424 }, { code: 0xe8a3, peer: 0x554c }, { code: 0xe976, peer: 0x5723 }, { code: 0xeb5b, peer: 0x5a29 }, { code: 0xebf1, peer: 0x554b }, { code: 0xebf2, peer: 0x5b3f }, { code: 0xecde, peer: 0x5722 }, { code: 0xecdf, peer: 0x5c6a }, { code: 0xedaa, peer: 0x5d75 }, { code: 0xeeeb, peer: 0x642f }, { code: 0xeeec, peer: 0x6039 }, { code: 0xf056, peer: 0x5d74 }, { code: 0xf057, peer: 0x6243 }, { code: 0xf0cb, peer: 0x5a28 }, { code: 0xf0cc, peer: 0x6337 }, { code: 0xf163, peer: 0x6430 }, { code: 0xf16b, peer: 0x6761 }, { code: 0xf16c, peer: 0x6438 }, { code: 0xf268, peer: 0x6934 }, { code: 0xf269, peer: 0x6573 }, { code: 0xf2c3, peer: 0x664e }, { code: 0xf375, peer: 0x6762 }, { code: 0xf466, peer: 0x6935 }, { code: 0xf4b5, peer: 0x664d }, { code: 0xf4b6, peer: 0x6962 }, { code: 0xf4fd, peer: 0x6a4c }, { code: 0xf663, peer: 0x6a4b }, { code: 0xf664, peer: 0x6c52 }, { code: 0xf977, peer: 0x7167 }, { code: 0xf9c4, peer: 0x7166 }, { code: 0xf9c5, peer: 0x7234 }, { code: 0xf9c6, peer: 0x7240 }, { code: 0xf9c7, peer: 0x7235 }, { code: 0xf9d2, peer: 0x7241 }, { code: 0xf9d6, peer: 0x0 }]); // range

// map CNS 11643-1992 Plane 2 to Big5 Level 2
export const cnsPlane2ToBig5Level2: codes_t[] = structArray(codes_t, 49, [{ code: 0x2121, peer: 0xc940 }, { code: 0x212b, peer: 0xc94b }, { code: 0x214c, peer: 0xc9be }, { code: 0x214d, peer: 0xc96c }, { code: 0x217d, peer: 0xc9bf }, { code: 0x224d, peer: 0xcaf7 }, { code: 0x224e, peer: 0xc9ed }, { code: 0x2439, peer: 0xcaf8 }, { code: 0x387e, peer: 0xd77b }, { code: 0x3f6a, peer: 0xd77a }, { code: 0x3f6b, peer: 0xdba7 }, { code: 0x4424, peer: 0x0 }, { code: 0x4176, peer: 0xddfc }, { code: 0x4177, peer: 0x0 }, { code: 0x4424, peer: 0xddfd }, { code: 0x554b, peer: 0xebf1 }, { code: 0x554c, peer: 0xe8a3 }, { code: 0x5722, peer: 0xecde }, { code: 0x5723, peer: 0xe976 }, { code: 0x5a28, peer: 0xf0cb }, { code: 0x5a29, peer: 0xeb5b }, { code: 0x5b3f, peer: 0xebf2 }, { code: 0x5c6a, peer: 0xecdf }, { code: 0x5d74, peer: 0xf056 }, { code: 0x5d75, peer: 0xedaa }, { code: 0x6039, peer: 0xeeec }, { code: 0x6243, peer: 0xf057 }, { code: 0x6337, peer: 0xf0cc }, { code: 0x642f, peer: 0xeeeb }, { code: 0x6430, peer: 0xf163 }, { code: 0x6438, peer: 0xf16c }, { code: 0x6573, peer: 0xf269 }, { code: 0x664d, peer: 0xf4b5 }, { code: 0x664e, peer: 0xf2c3 }, { code: 0x6761, peer: 0xf16b }, { code: 0x6762, peer: 0xf375 }, { code: 0x6934, peer: 0xf268 }, { code: 0x6935, peer: 0xf466 }, { code: 0x6962, peer: 0xf4b6 }, { code: 0x6a4b, peer: 0xf663 }, { code: 0x6a4c, peer: 0xf4fd }, { code: 0x6c52, peer: 0xf664 }, { code: 0x7166, peer: 0xf9c4 }, { code: 0x7167, peer: 0xf977 }, { code: 0x7234, peer: 0xf9c5 }, { code: 0x7235, peer: 0xf9c7 }, { code: 0x7240, peer: 0xf9c6 }, { code: 0x7241, peer: 0xf9d2 }, { code: 0x7245, peer: 0x0 }]); // range

// Big Five Level 1 Correspondence to CNS 11643-1992 Plane 4
export const b1c4: Arr<Arr<number>> = [new Uint16Array([0xc879, 0x2123]), new Uint16Array([0xc87b, 0x2124]), new Uint16Array([0xc87d, 0x212a]), new Uint16Array([0xc8a2, 0x2152])];

// Big Five Level 2 Correspondence to CNS 11643-1992 Plane 3
export const b2c3: Arr<Arr<number>> = [new Uint16Array([0xf9d6, 0x4337]), new Uint16Array([0xf9d7, 0x4f50]), new Uint16Array([0xf9d8, 0x444e]), new Uint16Array([0xf9d9, 0x504a]), new Uint16Array([0xf9da, 0x2c5d]), new Uint16Array([0xf9db, 0x3d7e]), new Uint16Array([0xf9dc, 0x4b5c])];

export function BinarySearchRange(array: codes_t, high: number, code: number): number {
  let low: number = 0;
  let mid: number = 0;
  let distance: number = 0;
  let tmp: number = 0;
  low = 0;
  mid = high >> 1;
  for (; low <= high; mid = low + high >> 1) {
    if (codes_t.at(array, mid).code <= code && codes_t.at(array, mid + 1).code > code) {
      if (0 === codes_t.at(array, mid).peer) {
        return 0;
      }
      if (code >= 0xa140) {
        // big5 to cns
        tmp = (code & 0xff00) - (codes_t.at(array, mid).code & 0xff00) >> 8;
        high = code & 0xff;
        low = codes_t.at(array, mid).code & 0xff;
        // NOTE: big5 high_byte: 0xa1-0xfe, low_byte: 0x40-0x7e,
        // 0xa1-0xfe (radicals: 0x00-0x3e, 0x3f-0x9c) big5 radix is
        // 0x9d.                     [region_low, region_high] We
        // should remember big5 has two different regions (above).
        // There is a bias for the distance between these regions.
        // 0xa1 - 0x7e + bias = 1 (Distance between 0xa1 and 0x7e is
        // 1.) bias = - 0x22.
        distance = tmp * 0x9d + high - low + (high >= 0xa1 ? low >= 0xa1 ? 0 : -34 : low >= 0xa1 ? 0x22 : 0);
        // NOTE: we have to convert the distance into a code point.
        // The code point's low_byte is 0x21 plus mod_0x5e. In the
        // first, we extract the mod_0x5e of the starting code point,
        // subtracting 0x21, and add distance to it. Then we calculate
        // again mod_0x5e of them, and restore the final codepoint,
        // adding 0x21.
        tmp = (codes_t.at(array, mid).peer & 0xff) + distance - 0x21;
        tmp = (codes_t.at(array, mid).peer & 0xff00) + (Math.trunc(tmp / 0x5e) << 8) + 0x21 + tmp % 0x5e;
        return tmp & 0xffff;
      } else {
        // cns to big5
        tmp = (code & 0xff00) - (codes_t.at(array, mid).code & 0xff00) >> 8;
        // NOTE: ISO charsets ranges between 0x21-0xfe (94charset).
        // Its radix is 0x5e. But there is no distance bias like big5.
        distance = tmp * 0x5e + ((code & 0xff) - (codes_t.at(array, mid).code & 0xff));
        // NOTE: Similar to big5 to cns conversion, we extract
        // mod_0x9d and restore mod_0x9d into a code point.
        low = codes_t.at(array, mid).peer & 0xff;
        tmp = low + distance - (low >= 0xa1 ? 0x62 : 0x40);
        low = tmp % 0x9d;
        tmp = (codes_t.at(array, mid).peer & 0xff00) + (Math.trunc(tmp / 0x9d) << 8) + (low > 0x3e ? 0x62 : 0x40) + low;
        return tmp & 0xffff;
      }
    } else if (codes_t.at(array, mid).code > code) {
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }
  return 0;
}

export function BIG5toCNS(big5: number, lc: Ptr): number {
  let cns: number = 0;
  let i: number = 0;
  if (big5 < 0xc940) {
    // level 1
    for (i = 0; i < 4; i++) {
      if (b1c4[i][0] === big5) {
        lc.$m.u8[lc.$o] = LC_CNS11643_4;
        return (b1c4[i][1] | 0x8080) >>> 0 & 0xffff;
      }
    }
    if (0 < (cns = BinarySearchRange(firstOf(big5Level1ToCnsPlane1), 23, big5))) {
      lc.$m.u8[lc.$o] = LC_CNS11643_1;
    }
  } else if (big5 === 0xc94a) {
    // level 2
    lc.$m.u8[lc.$o] = LC_CNS11643_1;
    cns = 0x4442;
  } else {
    // level 2
    for (i = 0; i < 7; i++) {
      if (b2c3[i][0] === big5) {
        lc.$m.u8[lc.$o] = LC_CNS11643_3;
        return (b2c3[i][1] | 0x8080) >>> 0 & 0xffff;
      }
    }
    if (0 < (cns = BinarySearchRange(firstOf(big5Level2ToCnsPlane2), 46, big5))) {
      lc.$m.u8[lc.$o] = LC_CNS11643_2;
    }
  }
  if (0 === cns) {
    // no mapping Big5 to CNS 11643-1992
    lc.$m.u8[lc.$o] = 0;
    return 63 /* '?' */;
  }
  return (cns | 0x8080) & 0xffff;
}

export function CNStoBIG5(cns: number, lc: number): number {
  let i: number = 0;
  let big5: number = 0;
  cns &= 0x7f7f;
  switch (lc) {
    case LC_CNS11643_1:
      big5 = BinarySearchRange(firstOf(cnsPlane1ToBig5Level1), 24, cns);
      break;
    case LC_CNS11643_2:
      big5 = BinarySearchRange(firstOf(cnsPlane2ToBig5Level2), 47, cns);
      break;
    case LC_CNS11643_3:
      for (i = 0; i < 7; i++) {
        if (b2c3[i][1] === cns) {
          return b2c3[i][0];
        }
      }
      break;
    case LC_CNS11643_4:
      for (i = 0; i < 4; i++) {
        if (b1c4[i][1] === cns) {
          return b1c4[i][0];
        }
      }
      break;
    default:
      break;
  }
  return big5 & 0xffff;
}
