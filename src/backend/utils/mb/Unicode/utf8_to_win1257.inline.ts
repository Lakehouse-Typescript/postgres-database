import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const win1257_from_unicode_tree_table: Arr<number> = packed("u16", 513, "B9BkJ9HA4HygBBCwoBuoBBdgU-ToUFAuU4UEmDwDiVsVFBiCsCFF-EoFiXsXFB2XBBwYE2C6VAkZiZBGsaqa0aFA6F-UBAwbubA8b6bBBwcE2E6XAkdidBGseqe0eFA6H-WBAwfufAoYgEmcAgYgEyDgEqcBBgZgE-cBB8YgE6cAsZgEyEgE2cBFwZgEudBD4ZgE2dAkYgEicBD0ZgEydBA8ZgE6dAkbgE-EgE6DgEmeBCwagEueBFoVgCmXAobgEmfBBgagE-dBFsbgEqfBDgbgE-eBCoZgEyBgE6DgE2fBE4R2RBO8f6f4T2TBgBwwBUixBk2Bi2Bk7BqoBE6SBAkSE-BmQsSE-BuQ4QE4BySBA0QyQBGkRiRBFsRgCqTBWgQ-PBakTiTBV");

export const win1257_from_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: win1257_from_unicode_tree_table, chars32: null, b1root: 0x0, b1_lower: 0x0, b1_upper: 0x0, b2root: 0x3f, b2_1_lower: 0xc2, b2_1_upper: 0xcb, b2_2_lower: 0x80, b2_2_upper: 0xbe, b3root: 0x183, b3_1_lower: 0xe2, b3_1_upper: 0xe2, b3_2_lower: 0x80, b3_2_upper: 0x84, b3_3_lower: 0x93, b3_3_upper: 0xba, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
