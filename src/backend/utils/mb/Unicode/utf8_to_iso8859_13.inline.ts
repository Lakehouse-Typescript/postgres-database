import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const iso8859_13_from_unicode_tree_table: Arr<number> = packed("u16", 326, "B9BsI9HA4H6PFe-ToUFAuU4UE6UkViVsVFB2VgWFBqW0WFA6WkXiXsXFB2XBBwYE2C6VAkZiZBGsaqa0aFA6F-UBAwbubA8b6bBBwcE2E6XAkdidBGseqe0eFA6H-WBAwfufAoYgEmcAgYgEyDgEqcBBgZgE-cBB8YgE6cAsZgEyEgE2cBFwZgEudBD4ZgE2dAkYgEicBD0ZgEydBA8ZgE6dAkbgE-EgE6DgEmeBCwagEueBFoVgCmXAobgEmfBBgagE-dBFsbgEqfBDgbgE-eBCoZgEyBgE6DgEkIEiI6fAwWqCQ");

export const iso8859_13_from_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: iso8859_13_from_unicode_tree_table, chars32: null, b1root: 0x0, b1_lower: 0x0, b1_upper: 0x0, b2root: 0x3f, b2_1_lower: 0xc2, b2_1_upper: 0xc5, b2_2_lower: 0x80, b2_2_upper: 0xbe, b3root: 0x13e, b3_1_lower: 0xe2, b3_1_upper: 0xe2, b3_2_lower: 0x80, b3_2_upper: 0x80, b3_3_lower: 0x99, b3_3_upper: 0x9e, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
