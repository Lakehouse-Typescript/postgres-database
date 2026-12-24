import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const iso8859_16_to_unicode_tree_table: Arr<number> = packed("u32", 256, "B-DgwiGFew8BEwfsl9t4B2hC2_6t4Bi_Co_C--C89Fy9F4hDuhD0hDEqhDEs7B4esHg86t4B689t4BE8gDimBwhE27F86CE0EQunCFAggB2fogB-fFHkgBsei-BFAw_Bm_BwgC4C6iCFBwfogEq_EFBkc6bscicFHocsem6BFA07Bq7B08B4C--BFB0bogEu7E");

export const iso8859_16_to_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: null, chars32: iso8859_16_to_unicode_tree_table, b1root: 0x80, b1_lower: 0x80, b1_upper: 0xff, b2root: 0x0, b2_1_lower: 0x0, b2_1_upper: 0x0, b2_2_lower: 0x0, b2_2_upper: 0x0, b3root: 0x0, b3_1_lower: 0x0, b3_1_upper: 0x0, b3_2_lower: 0x0, b3_2_upper: 0x0, b3_3_lower: 0x0, b3_3_upper: 0x0, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
