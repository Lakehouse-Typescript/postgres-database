import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const iso8859_2_to_unicode_tree_table: Arr<number> = packed("u16", 256, "B-DgwiGFew8BwiH6iGy7CkjC0bq-CEg_CGY0CuhDgiDGqhD06B4iHijG25CohC0bw9F65Ik9CGY0Cs8F67FG-EqiCEggB2f0mBqG6f0gBqgB8hByhB8hByhBEggBIseQu-BEw_Bm_BEkgC4CuiC4iCuiCE0gCqgC4-Bu-BEkc6b4iBqG-b4cucge2dge2dEkcIseQy6BE07Bq7BEo8B4Cy-B8-By-BE48B4-F");

export const iso8859_2_to_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: iso8859_2_to_unicode_tree_table, chars32: null, b1root: 0x80, b1_lower: 0x80, b1_upper: 0xff, b2root: 0x0, b2_1_lower: 0x0, b2_1_upper: 0x0, b2_2_lower: 0x0, b2_2_upper: 0x0, b3root: 0x0, b3_1_lower: 0x0, b3_1_upper: 0x0, b3_2_lower: 0x0, b3_2_upper: 0x0, b3_3_lower: 0x0, b3_3_upper: 0x0, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
