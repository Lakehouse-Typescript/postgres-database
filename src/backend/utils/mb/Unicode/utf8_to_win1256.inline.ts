import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const win1256_from_unicode_tree_table: Arr<number> = packed("u16", 765, "B9BkL8H-S0a0FmgBBBsnBqnBBJ4tB9HBqlCBdgU-ToUFFiVsVFMiXsXFB2XBU8a6aBFgc-bocmcBB8cFCqdA4dE6dBBweueA8e6ekfifsfEufBPwRgCuTBoBsQqQBpBgR-QB1BkUiUBLoXmXBA8X6XkYFTIFBqbBBwbFBJAFBYEMFBIEJAmfBjBoRmRBBkQiQBD0RyR8R6RBFoTmTBD4R2RBNgT-SBCgS-RBH8T6TBAoVmVgY-XBN8f6fBpBstCU-tC8zC6zC45CimCE8LE2fBA4SE6SBAkSE-BmQsSE-BuQ4QE4BySBA0QyQBGkRiRBFsRgCqTBdgQ-PBhBkTiTBV");

export const win1256_from_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: win1256_from_unicode_tree_table, chars32: null, b1root: 0x0, b1_lower: 0x0, b1_upper: 0x0, b2root: 0x3f, b2_1_lower: 0xc2, b2_1_upper: 0xdb, b2_2_lower: 0x80, b2_2_upper: 0xbe, b3root: 0x26a, b3_1_lower: 0xe2, b3_1_upper: 0xe2, b3_2_lower: 0x80, b3_2_upper: 0x84, b3_3_lower: 0x8c, b3_3_upper: 0xba, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
