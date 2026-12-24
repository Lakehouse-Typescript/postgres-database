import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const iso8859_3_to_unicode_tree_table: Arr<number> = packed("u16", 256, "B-DgwiGFe4gCo-Gy-IEu0iGw0kGy_BEghC4d-f4C6gCy1iGs3lGqhD8-By-BFBg-B29BEk_B4d-f4C--By3iGw3lGunCFAmwjGwwjG4gBGigBFG6xjGkyjGFBwhBmhBE0gBqgBFBgiC-By_BFBm0jGw0jG8cGmcFG61jGk2jGFB0dqdE4cucFBk-B-Bw_F");

export const iso8859_3_to_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: iso8859_3_to_unicode_tree_table, chars32: null, b1root: 0x80, b1_lower: 0x80, b1_upper: 0xff, b2root: 0x0, b2_1_lower: 0x0, b2_1_upper: 0x0, b2_2_lower: 0x0, b2_2_upper: 0x0, b3root: 0x0, b3_1_lower: 0x0, b3_1_upper: 0x0, b3_2_lower: 0x0, b3_2_upper: 0x0, b3_3_lower: 0x0, b3_3_upper: 0x0, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
