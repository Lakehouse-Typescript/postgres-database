

/** Which set of columns to return by RelationGetIndexAttrBitmap. */

export const INDEX_ATTR_BITMAP_KEY: number = 0;
export const INDEX_ATTR_BITMAP_PRIMARY_KEY: number = 1;
export const INDEX_ATTR_BITMAP_IDENTITY_KEY: number = 2;
export const INDEX_ATTR_BITMAP_HOT_BLOCKING: number = 3;
export const INDEX_ATTR_BITMAP_SUMMARIZED: number = 4;
export type IndexAttrBitmapKind = number;
