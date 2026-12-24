import { pg_mb_radix_tree } from '../../../../include/mb/pg_wchar.ts';
import { Arr, packed, struct } from '../../../../runtime/c.ts';

export const iso8859_16_from_unicode_tree_table: Arr<number> = packed("u16", 425, "B-B8IhIA8H2gBA0oByYFe-TBD8U6UkViVsVqV0VyVAgWEiWBB4WE6WBAsXqXBBgYFAmYwYuY4YFH6ZAoaFAua4a2aAkbFBubA8bFBmcwcuc4cFH6dAoeFAue4e2eAkfFBufA8f6fAsYgEmIEsEgEycBBoWciXAgagE-dBD0bgEyfBjBsUgC4DgEieBI0agEiHEyXBD8agE6eBB4UI-UBLgbgE-eBD4XmCIEgCqBQ-WBVoVgCwEgE2fBhB4wBMixBkzBuc-ByUBawU");

export const iso8859_16_from_unicode_tree: pg_mb_radix_tree = struct(pg_mb_radix_tree, { chars16: iso8859_16_from_unicode_tree_table, chars32: null, b1root: 0x0, b1_lower: 0x0, b1_upper: 0x0, b2root: 0x40, b2_1_lower: 0xc2, b2_1_upper: 0xc8, b2_2_lower: 0x80, b2_2_upper: 0xbf, b3root: 0x185, b3_1_lower: 0xe2, b3_1_upper: 0xe2, b3_2_lower: 0x80, b3_2_upper: 0x82, b3_3_lower: 0x9d, b3_3_upper: 0xac, b4root: 0x0, b4_1_lower: 0x0, b4_1_upper: 0x0, b4_2_lower: 0x0, b4_2_upper: 0x0, b4_3_lower: 0x0, b4_3_upper: 0x0, b4_4_lower: 0x0, b4_4_upper: 0x0 });
