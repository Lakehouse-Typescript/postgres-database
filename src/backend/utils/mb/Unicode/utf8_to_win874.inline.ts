import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const win874_from_unicode_tree_table: Arr<number> = packed("u16", 421, "B-BkI8LqLyI8P6PB1BgXgI0FykB0sBysBB0BkUF3BmbBB8bFaqfBhB4SE6SBAkSEmSAsSEuSBB0SySBA0QyQBiCgQ-PBQ");

export const win874_from_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: win874_from_unicode_tree_table, chars32: null, b1root: 0x0, b1_lower: 0x0, b1_upper: 0x0, b2root: 0x40, b2_1_lower: 0xc2, b2_1_upper: 0xc2, b2_2_lower: 0xa0, b2_2_upper: 0xa0, b3root: 0x42, b3_1_lower: 0xe0, b3_1_upper: 0xe2, b3_2_lower: 0x80, b3_2_upper: 0xb9, b3_3_lower: 0x80, b3_3_upper: 0xbf, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
