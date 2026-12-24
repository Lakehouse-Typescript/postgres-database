import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const win1258_to_unicode_tree_table: Arr<number> = packed("u32", 256, "B-Dw1i04Bu1i04Bozg04B-g6t4Bwh6t4BgBWEqj1t4Bol1t4B-1g04Bk3g04B6k7t4BmylGBBgzg04BEMEU6BE--0t4B4g5t4Bm0k04Bo3g04B6k7t4BqylGAg3lG-iDFdkYFAggB2fFF0-Iq-IFAkgB6fg_I2-IEwhDmhDFEsiDw6Fu8IFBkc6bFF46Iu6IFAoc-bo-I-9IE09Cq9CFEw-Cs_7t4Bu9-t4B");

export const win1258_to_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: null, chars32: win1258_to_unicode_tree_table, b1root: 0x80, b1_lower: 0x80, b1_upper: 0xff, b2root: 0x0, b2_1_lower: 0x0, b2_1_upper: 0x0, b2_2_lower: 0x0, b2_2_upper: 0x0, b3root: 0x0, b3_1_lower: 0x0, b3_1_upper: 0x0, b3_2_lower: 0x0, b3_2_upper: 0x0, b3_3_lower: 0x0, b3_3_upper: 0x0, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
