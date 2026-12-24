import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const win866_from_unicode_tree_table: Arr<number> = packed("u16", 571, "B-BgK-JBK8RgI6ZBd8f6fBA0fyfBIgf-eBDofmfBFge-dAoemeAweueBD4e2egQFtBkGFN6dkeieAseqeA0eyeBD8e6eBegiBsCqkBBA8oB6oBBIwwB1HA2_BBTwfufBjBkfIqfBfwYuYsWqWBGobmbBA8X6XBAgY-XBAkbibBAsYqYBEwWuWBEoYmYBEkYiYBE0YyYBN0ZqCsDEyBiCCQkDCqBmBDAoBEU6CEMgDEaQEW4BCiB2ZBN8b6bBAwbubBAsbqbBA0bybBA4b2FFAmWBJ4f2fBZ");

export const win866_from_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: win866_from_unicode_tree_table, chars32: null, b1root: 0x0, b1_lower: 0x0, b1_upper: 0x0, b2root: 0x40, b2_1_lower: 0xc2, b2_1_upper: 0xd1, b2_2_lower: 0x80, b2_2_upper: 0xbf, b3root: 0x10f, b3_1_lower: 0xe2, b3_1_upper: 0xe2, b3_2_lower: 0x84, b3_2_upper: 0x96, b3_3_lower: 0x80, b3_3_upper: 0xbc, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
