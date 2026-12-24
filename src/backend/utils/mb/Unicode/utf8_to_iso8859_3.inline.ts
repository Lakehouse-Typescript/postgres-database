import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const iso8859_3_from_unicode_tree_table: Arr<number> = packed("u16", 373, "B8BgJ4H0H4GifBC8mB6WFe-TAsUEuUA8UE-UBB0VyVAgW-VoWFByW8WE-WBB0XMFAmYwYuYA8YFG6ZkaFBua4aE6akbFBubA8bFBmcwcucA8cFG6dkeFBue4eE6ekfFBufBF4YgEiEgEycBNgbgEyJgCoDgEyeA4UgCyCgCiWBFkVgCiXAwVgCuXBZ4bgEuKgCmXBJ0bgEyfBK8VgC6XBWoU0L6fBhB");

export const iso8859_3_from_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: iso8859_3_from_unicode_tree_table, chars32: null, b1root: 0x0, b1_lower: 0x0, b1_upper: 0x0, b2root: 0x3e, b2_1_lower: 0xc2, b2_1_upper: 0xcb, b2_2_lower: 0x80, b2_2_upper: 0xbd, b3root: 0x0, b3_1_lower: 0x0, b3_1_upper: 0x0, b3_2_lower: 0x0, b3_2_upper: 0x0, b3_3_lower: 0x0, b3_3_upper: 0x0, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
