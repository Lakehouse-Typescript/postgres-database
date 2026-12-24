import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const iso8859_8_to_unicode_tree_table: Arr<number> = packed("u32", 254, "B9DgwiGFe-ziGo0iGFF4dudFM4fufFB23iGBd8yg04B6gpt4BFYm13GA4xg04BE");

export const iso8859_8_to_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: null, chars32: iso8859_8_to_unicode_tree_table, b1root: 0x7f, b1_lower: 0x80, b1_upper: 0xfe, b2root: 0x0, b2_1_lower: 0x0, b2_1_upper: 0x0, b2_2_lower: 0x0, b2_2_upper: 0x0, b3root: 0x0, b3_1_lower: 0x0, b3_1_upper: 0x0, b3_2_lower: 0x0, b3_2_upper: 0x0, b3_3_lower: 0x0, b3_3_upper: 0x0, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
