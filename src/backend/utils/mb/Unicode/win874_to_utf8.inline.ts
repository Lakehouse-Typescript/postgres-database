import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const win874_to_unicode_tree_table: Arr<number> = packed("u32", 248, "B6Dw1i04Bu1i04BBB40g04B20g04BBIgzg04BEMEU6BEuyg04BBFg0iGk81_3BF3Bm34l4BBB834l4BkYFZ");

export const win874_to_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: null, chars32: win874_to_unicode_tree_table, b1root: 0x7c, b1_lower: 0x80, b1_upper: 0xfb, b2root: 0x0, b2_1_lower: 0x0, b2_1_upper: 0x0, b2_2_lower: 0x0, b2_2_upper: 0x0, b3root: 0x0, b3_1_lower: 0x0, b3_1_upper: 0x0, b3_2_lower: 0x0, b3_2_upper: 0x0, b3_3_lower: 0x0, b3_3_upper: 0x0, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
