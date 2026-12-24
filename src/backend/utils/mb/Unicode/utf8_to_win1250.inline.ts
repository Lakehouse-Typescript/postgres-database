import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const win1250_from_unicode_tree_table: Arr<number> = packed("u16", 507, "B8BgJ4H0H4HigBBC8nB6nBBcgU-TBAwUuU4UFBiVsVFB2VgWEiWAwWFC-WAsXqXBAkYEmYwYuYA8Y6YkZiZsZqZ0ZE2ZBBsaEua4aE6aAobmbwbEyb8b6bkcEmcwcucA8c6ckdidsdqd0dE2dBBseEue4eE6eAofmfwfEyfsYgE2HwC0BgE2cBBgZgEiDgE6DgE-dBDoZgE2DgEudBa0YgEycAwXIqDgC4DgEieAoagEmeBE0agEyeAgYgE-bAgbgEuNgCuTAoVgC-FgCwIgEiOgCyTBFkbgE2DgEqfBE8RhCBiGgC2TBDkUiUBNoU0L6foWmW0XyXBe4vBUqwBs1Bq1Bs6BynBE6SBAkSE-BmQsSE-BuQ4QE4BySBA0QyQBGkRiRBFsRgCqTBWgQ-PBakTiTBV");

export const win1250_from_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: win1250_from_unicode_tree_table, chars32: null, b1root: 0x0, b1_lower: 0x0, b1_upper: 0x0, b2root: 0x3e, b2_1_lower: 0xc2, b2_1_upper: 0xcb, b2_2_lower: 0x81, b2_2_upper: 0xbe, b3root: 0x17d, b3_1_lower: 0xe2, b3_1_upper: 0xe2, b3_2_lower: 0x80, b3_2_upper: 0x84, b3_3_lower: 0x93, b3_3_upper: 0xba, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
