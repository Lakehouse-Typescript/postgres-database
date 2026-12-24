import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const win1251_to_unicode_tree_table: Arr<number> = packed("u32", 256, "B-DowwGE8iwt4B6gvt4Bshvt4BgBWEshCu_B6kwt4Bgmwt4B6lwt4BICQsgB4gvt4BEMEU6BEuyg04Bo0k04Bihzt4Bkkvt4B-jvt4BICQ6_O49NgiB2iBu8Nw9Pm9PEo7N-6Ns7Ni7NFBk7N66NE06NgiBsfu7PFAo7O0gzt4Bmgzt4Bi7O07OqiBgiBI6gBFtBkYFN");

export const win1251_to_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: null, chars32: win1251_to_unicode_tree_table, b1root: 0x80, b1_lower: 0x80, b1_upper: 0xff, b2root: 0x0, b2_1_lower: 0x0, b2_1_upper: 0x0, b2_2_lower: 0x0, b2_2_upper: 0x0, b3root: 0x0, b3_1_lower: 0x0, b3_1_upper: 0x0, b3_2_lower: 0x0, b3_2_upper: 0x0, b3_3_lower: 0x0, b3_3_upper: 0x0, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
