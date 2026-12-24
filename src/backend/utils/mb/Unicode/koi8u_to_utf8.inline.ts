import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const koi8u_to_unicode_tree_table: Arr<number> = packed("u32", 256, "B-Dgw004BIoBRChBCw4BRCFBq-JggK6gOE4dwDEygnu4Bkgqu4Bi-pu4BIUggBk7xu4BFAigku4BMggku4B2_ju4BEggku4BFCmhju4Bwhju4BFC-jlu4BM8jlu4Byjlu4BE8jlu4BFCmjju4Bwjju4Bqgzu4B08O2bE0amaE8ZiaoayZFFga6BFByZOobCuakaUOGMub2DE0CmCE8BiCoCyBFFgC6BFByBOoDCuCkCUOGM");

export const koi8u_to_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: null, chars32: koi8u_to_unicode_tree_table, b1root: 0x80, b1_lower: 0x80, b1_upper: 0xff, b2root: 0x0, b2_1_lower: 0x0, b2_1_upper: 0x0, b2_2_lower: 0x0, b2_2_upper: 0x0, b3root: 0x0, b3_1_lower: 0x0, b3_1_upper: 0x0, b3_2_lower: 0x0, b3_2_upper: 0x0, b3_3_lower: 0x0, b3_3_upper: 0x0, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
