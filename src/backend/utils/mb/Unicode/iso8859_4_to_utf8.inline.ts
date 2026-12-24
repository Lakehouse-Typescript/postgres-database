import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const iso8859_4_to_unicode_tree_table: Arr<number> = packed("u16", 256, "B-DgwiGFew8BwG4bm-CwgCsCuiCEg_C2hBgCwgBi_CgiD2hDE06B4iHugGq8C0-BsCs5G65Ik9C2hBgCwgByDwGqGqhB6fFDglBmEqgB8hByhBshBihBEwjBmD0ec2amkBFCojC-iCFAwhCIqhCoc-bFDkhBmEucge2dwdmdE0fmD0ec2aqgBFCs_Bi_BFA09BI49F");

export const iso8859_4_to_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: iso8859_4_to_unicode_tree_table, chars32: null, b1root: 0x80, b1_lower: 0x80, b1_upper: 0xff, b2root: 0x0, b2_1_lower: 0x0, b2_1_upper: 0x0, b2_2_lower: 0x0, b2_2_upper: 0x0, b3root: 0x0, b3_1_lower: 0x0, b3_1_upper: 0x0, b3_2_lower: 0x0, b3_2_upper: 0x0, b3_3_lower: 0x0, b3_3_upper: 0x0, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
