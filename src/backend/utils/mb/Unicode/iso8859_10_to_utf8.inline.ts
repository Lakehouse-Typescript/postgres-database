import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const iso8859_10_to_unicode_tree_table: Arr<number> = packed("u32", 256, "B-DgwiGFew8B4BgCgBG4B6hCwiCqFgiBY8C-hD0_C-Dm7C06B4BgCgBG4B-_B0gCqFgiBY8C866t4Bm96t4B-DqhB6fFDglBmEqgB8hByhBshBihBFB0-Bci_BFBoiC-hCojC-iCFDoc-bFDkhBmEucge2dwdmdFB46Bcm7BFBs-Bi-Bs_Bi_BFCof");

export const iso8859_10_to_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: null, chars32: iso8859_10_to_unicode_tree_table, b1root: 0x80, b1_lower: 0x80, b1_upper: 0xff, b2root: 0x0, b2_1_lower: 0x0, b2_1_upper: 0x0, b2_2_lower: 0x0, b2_2_upper: 0x0, b3root: 0x0, b3_1_lower: 0x0, b3_1_upper: 0x0, b3_2_lower: 0x0, b3_2_upper: 0x0, b3_3_lower: 0x0, b3_3_upper: 0x0, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
