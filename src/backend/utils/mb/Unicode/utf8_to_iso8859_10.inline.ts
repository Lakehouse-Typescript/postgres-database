import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const iso8859_10_from_unicode_tree_table: Arr<number> = packed("u16", 319, "B9BsI4H8H0HyPFe-TBD8U6UBC0VyVAgW-VBD8W6WBEkYFD2YAkZiZsZqZ0ZFB-ZAsaFB2agb-aobFD6bkcFD2cAkdidsdqd0dFB-dAseFB2egf-eofFC2HgE-bAkUgCiWBDgZgE-cAkVgC6CgCmWAwZgEmEgEmdBFsUgCqWBB0UgCiCgCuWA8YgE6cBD4UgCkJ6fAgVgC-WBCkagEieBA8VgCsCgEmeBPoVgCmXBBsVgCwDgEiJgC2XBDkbgEifBGwVgCkQEiQ");

export const iso8859_10_from_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: iso8859_10_from_unicode_tree_table, chars32: null, b1root: 0x0, b1_lower: 0x0, b1_upper: 0x0, b2root: 0x3f, b2_1_lower: 0xc2, b2_1_upper: 0xc5, b2_2_lower: 0x80, b2_2_upper: 0xbe, b3root: 0x13c, b3_1_lower: 0xe2, b3_1_upper: 0xe2, b3_2_lower: 0x80, b3_2_upper: 0x80, b3_3_lower: 0x95, b3_3_upper: 0x95, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
