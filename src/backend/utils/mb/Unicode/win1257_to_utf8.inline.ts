import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const win1257_to_unicode_tree_table: Arr<number> = packed("u32", 256, "B-Dw1i04Bu1i04Bozg04Bmzg04B4zg04BgBWEi0g04Bg2g04B-1g04Bk3g04Bi3g04Bg1iG87I65I-2iGgzg04BEMEU6BEuyg04Bo0k04Bm0k04Bo3g04Bm3g04B81iGw9IqzrGg0iG-ziGo0iGFAu0iG40iGEke6d09Cq9CFBgb2aFFkgB6f47Cu7CFBgd4boF2FYmgBEsiBXAqgBgmCqkBwBwCuBkC0cyDIm-Bk_B6-BFAsjCiGkDgC2hC8jCI2jC4coF2FYqcEweXAuckiCqkBwBwCuBkC0cyDIq6Bo7B-6BFAw_BiGkDgC69BggCIs7F");

export const win1257_to_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: null, chars32: win1257_to_unicode_tree_table, b1root: 0x80, b1_lower: 0x80, b1_upper: 0xff, b2root: 0x0, b2_1_lower: 0x0, b2_1_upper: 0x0, b2_2_lower: 0x0, b2_2_upper: 0x0, b3root: 0x0, b3_1_lower: 0x0, b3_1_upper: 0x0, b3_2_lower: 0x0, b3_2_upper: 0x0, b3_3_lower: 0x0, b3_3_upper: 0x0, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
