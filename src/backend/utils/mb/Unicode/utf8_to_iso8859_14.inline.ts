import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const iso8859_14_from_unicode_tree_table: Arr<number> = packed("u16", 507, "B-BwIhIAoE2MFe-TAsUqUBA8U6UkViVBA0VE2VBE4W2WBGgYFN6ZkaFD2agbFDyb8bFO6dkeFD2egfFDyf8f6fBHwUEyUBRoWEqWBxBgagEmCgE6J6VBE8kBQxGB64BAkUEmUBD4UUqVBPgWEiWBRwWEyWBR8WIiXBFsXQ6XBF8agE6eBFgVgC2BgCME2XB9CwVgC");

export const iso8859_14_from_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: iso8859_14_from_unicode_tree_table, chars32: null, b1root: 0x0, b1_lower: 0x0, b1_upper: 0x0, b2root: 0x40, b2_1_lower: 0xc2, b2_1_upper: 0xc5, b2_2_lower: 0x80, b2_2_upper: 0xbf, b3root: 0x126, b3_1_lower: 0xe1, b3_1_upper: 0xe1, b3_2_lower: 0xb8, b3_2_upper: 0xbb, b3_3_lower: 0x80, b3_3_upper: 0xb3, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
