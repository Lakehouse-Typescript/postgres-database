import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const koi8r_from_unicode_tree_table: Arr<number> = packed("u16", 678, "B-BgKgH-QBJ8YgI6gBBdoTmTBF8X6XBDwTuT0TyTBB4T2TB0B8T6TBFsWqWBLkcE0C-BKEkCQiCFFIFB6BISsDKJAWCQuDkC-FE0C-BKEkCQiCFFIFB6BISsDKJAWCQuDkCiasUqUBrBgpB8B0GuxBAo2Bm2BBE89B1HAitCBW0SE2SBf8S6SBYgTEiTBdsSgBqTBYgQ-PkQiQBGoQmQBAsQqQBAwQuQBA0QyQBA4Q2QBE8Q6QBEgR-QBEkRiRBEoRmRBNgUFAIFMIFI2XBNsRqRBAwRuRBA0RyRBA4R2RBA8RFBmSBJwSuSBZ");

export const koi8r_from_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: koi8r_from_unicode_tree_table, chars32: null, b1root: 0x0, b1_lower: 0x0, b1_upper: 0x0, b2root: 0x40, b2_1_lower: 0xc2, b2_1_upper: 0xd1, b2_2_lower: 0x80, b2_2_upper: 0xbf, b3root: 0x147, b3_1_lower: 0xe2, b3_1_upper: 0xe2, b3_2_lower: 0x88, b3_2_upper: 0x96, b3_3_lower: 0x80, b3_3_upper: 0xbc, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
