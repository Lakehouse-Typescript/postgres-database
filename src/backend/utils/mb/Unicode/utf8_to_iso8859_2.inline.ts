import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const iso8859_2_from_unicode_tree_table: Arr<number> = packed("u16", 386, "B9BkJ5HA8HugBBCsoBqYFe-TBAwUuUA8UE-UBB0VyVAgW-VBAwWuWBAgX-WBDkYEmYwYuYA8Y6YkZiZsZqZ0ZE2ZBBsaEua4aE6aAobmbwbEyb8b6bkcEmcwcucA8c6ckdidsdqd0dE2dBBseEue4eE6eAofmfwfEyfAsYgEmIgC0CgE2cBBgZgEiDgE6DgE-dBDoZgE2DgEudBa0YgEycA0UgCyWsUgC4DgEieAoagEmeBE0agEyeAgYgE-bAgbgEmKgC2WAoVgCiCgC0EgEqKgCqXBFkbgE2DgEqfBEwVgCyBgCiCgC2XBE8W6WBNoU0L6foWmW0XyXBe");

export const iso8859_2_from_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: iso8859_2_from_unicode_tree_table, chars32: null, b1root: 0x0, b1_lower: 0x0, b1_upper: 0x0, b2root: 0x3f, b2_1_lower: 0xc2, b2_1_upper: 0xcb, b2_2_lower: 0x80, b2_2_upper: 0xbe, b3root: 0x0, b3_1_lower: 0x0, b3_1_upper: 0x0, b3_2_lower: 0x0, b3_2_upper: 0x0, b3_3_lower: 0x0, b3_3_upper: 0x0, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
