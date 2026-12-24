import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const win1258_from_unicode_tree_table: Arr<number> = packed("u16", 618, "B-BsJhIA4FkHmmBBBwtBgIu1BBdgUFgBmYwYFFqZ0ZFA6ZkaiasaEua4aFEubA8bFBmcwcFFqd0dFA6dkeieseEue4eFEufA8f6fAsYgEqcBJgagE-dBrBwRgCuTBhB8T6TBPsQqQBK0agEyeBK0bgEyfBMgR-QBSgT-SBgBwZgEud4b2bBCoamaBWoemeBZ09BUm-BojCmjCooCu1BE6SBAkSE-BmQsSE-BuQ4QE4BySBA0QyQBGkRiRBFsRgCqTBV4f2P-PBakTiTBV");

export const win1258_from_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: win1258_from_unicode_tree_table, chars32: null, b1root: 0x0, b1_lower: 0x0, b1_upper: 0x0, b2root: 0x40, b2_1_lower: 0xc2, b2_1_upper: 0xcc, b2_2_lower: 0x80, b2_2_upper: 0xbf, b3root: 0x1ec, b3_1_lower: 0xe2, b3_1_upper: 0xe2, b3_2_lower: 0x80, b3_2_upper: 0x84, b3_3_lower: 0x93, b3_3_upper: 0xba, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
