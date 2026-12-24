import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const win1256_to_unicode_tree_table: Arr<number> = packed("u32", 256, "B-Dw1i04B29ot4Bw7mt4B-g6t4Bwh6t4BgBWEqj1t4Bol1t4B6-mt4Bggnt4B6k7t4Bw-UoC-B8Ek9lt4BEMEU6BEq9lt4Bk_pt4Biiqt4Bklmt4B6k7t4Bk_6t4BEq6lt4BmjYw9Vm9VFF0iYqiYFMo8V-7VFBk8Vo8C-7CFT6jVgkVFB4YFBq8Vw8Vm8Vs8VFBi8VFC47VEu7VEw7VFBm7Vs7VEi7Vo7V-6Vk7V66VEo68t4BEy_kt4B");

export const win1256_to_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: null, chars32: win1256_to_unicode_tree_table, b1root: 0x80, b1_lower: 0x80, b1_upper: 0xff, b2root: 0x0, b2_1_lower: 0x0, b2_1_upper: 0x0, b2_2_lower: 0x0, b2_2_upper: 0x0, b3root: 0x0, b3_1_lower: 0x0, b3_1_upper: 0x0, b3_2_lower: 0x0, b3_2_upper: 0x0, b3_3_lower: 0x0, b3_3_upper: 0x0, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
