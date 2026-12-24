import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const iso8859_14_to_unicode_tree_table: Arr<number> = packed("u32", 256, "B-DgwiGFeo81n4BE-71n4B88BE8_zn4Bq81n4Bk73n4B663n4Bk73n4B6-B8kDyg5n4BEohD48yn4BE6_zn4BE870n4BEq52n4Bg82n4BsdmdwdqcsiC6lBEucik2n4BFN0kCqkCFDwi2n4Bmi2n4BFDkjC6iCFO4gCugCFD0-1n4Bq-1n4BFDo_B--B");

export const iso8859_14_to_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: null, chars32: iso8859_14_to_unicode_tree_table, b1root: 0x80, b1_lower: 0x80, b1_upper: 0xff, b2root: 0x0, b2_1_lower: 0x0, b2_1_upper: 0x0, b2_2_lower: 0x0, b2_2_upper: 0x0, b3root: 0x0, b3_1_lower: 0x0, b3_1_upper: 0x0, b3_2_lower: 0x0, b3_2_upper: 0x0, b3_3_lower: 0x0, b3_3_upper: 0x0, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
