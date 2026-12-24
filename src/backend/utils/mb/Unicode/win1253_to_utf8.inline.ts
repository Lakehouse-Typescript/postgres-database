import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const win1253_to_unicode_tree_table: Arr<number> = packed("u32", 254, "B9Dw1i04Bu1i04Bozg04B-g6t4Bwh6t4BgBWEi0g04Bg2g04B-1g04Bk3g04Bi3g04BBCgzg04BEMEU6BEuyg04Bo0k04Bm0k04Bo3g04Bm3g04BBBg0iG08LEq8LFEi1iGs1iGFB889t4By89t4BFBk6L65LFAk6LFA65Lk6L65Lk6LFRi0uGs0uGFakYFM");

export const win1253_to_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: null, chars32: win1253_to_unicode_tree_table, b1root: 0x7f, b1_lower: 0x80, b1_upper: 0xfe, b2root: 0x0, b2_1_lower: 0x0, b2_1_upper: 0x0, b2_2_lower: 0x0, b2_2_upper: 0x0, b3root: 0x0, b3_1_lower: 0x0, b3_1_upper: 0x0, b3_2_lower: 0x0, b3_2_upper: 0x0, b3_3_lower: 0x0, b3_3_upper: 0x0, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
