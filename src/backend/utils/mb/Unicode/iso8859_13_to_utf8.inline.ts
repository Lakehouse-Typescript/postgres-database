import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const iso8859_13_to_unicode_tree_table: Arr<number> = packed("u32", 256, "B-DgwiGFe0_9t4Bq_9t4BFAo_9t4B--9t4BEke6d09Cq9CFBgb2aFBk99t4B689t4BFAkgB6f47Cu7CFBgd4boF2FYmgBEsiBXAqgBgmCqkBwBwCuBkC0cyDIm-Bk_B6-BFAsjCiGkDgC2hC8jCI2jC4coF2FYqcEweXAuckiCqkBwBwCuBkC0cyDIq6Bo7B-6BFAw_BiGkDgC69BggCIs76t4B");

export const iso8859_13_to_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: null, chars32: iso8859_13_to_unicode_tree_table, b1root: 0x80, b1_lower: 0x80, b1_upper: 0xff, b2root: 0x0, b2_1_lower: 0x0, b2_1_upper: 0x0, b2_2_lower: 0x0, b2_2_upper: 0x0, b3root: 0x0, b3_1_lower: 0x0, b3_1_upper: 0x0, b3_2_lower: 0x0, b3_2_upper: 0x0, b3_3_lower: 0x0, b3_3_upper: 0x0, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
