import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const win866_to_unicode_tree_table: Arr<number> = packed("u32", 256, "B-DgywGFtBo6lu4BFAiiCoE0fEuBC4BmCZADAqhBQgEe-BuDwHocESW0CKW-BwDSEOEuBCWEgDCmiBuBw_BOgBQ-B-_ku4BFN2hBgiByhBgiByhBgiBihBgiB29Ok9lu4Bm8lu4Bs8lu4BugEm-hu4Bw_zu4B-_zu4B");

export const win866_to_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: null, chars32: win866_to_unicode_tree_table, b1root: 0x80, b1_lower: 0x80, b1_upper: 0xff, b2root: 0x0, b2_1_lower: 0x0, b2_1_upper: 0x0, b2_2_lower: 0x0, b2_2_upper: 0x0, b3root: 0x0, b3_1_lower: 0x0, b3_1_upper: 0x0, b3_2_lower: 0x0, b3_2_upper: 0x0, b3_3_lower: 0x0, b3_3_upper: 0x0, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
