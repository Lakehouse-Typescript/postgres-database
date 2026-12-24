

/**
 * Unicode General Category Values
 *
 * See: https://www.unicode.org/reports/tr44/#General_Category_Values
 *
 * The Unicode stability policy guarantees: "The enumeration of
 * General_Category property values is fixed. No new values will be
 * added". See: https://www.unicode.org/policies/stability_policy.html
 *
 * Numeric values chosen to match corresponding ICU UCharCategory.
 */

export const PG_U_UNASSIGNED: number = 0;
export const PG_U_UPPERCASE_LETTER: number = 1;
export const PG_U_LOWERCASE_LETTER: number = 2;
export const PG_U_TITLECASE_LETTER: number = 3;
export const PG_U_MODIFIER_LETTER: number = 4;
export const PG_U_OTHER_LETTER: number = 5;
export const PG_U_NONSPACING_MARK: number = 6;
export const PG_U_ENCLOSING_MARK: number = 7;
export const PG_U_SPACING_MARK: number = 8;
export const PG_U_DECIMAL_NUMBER: number = 9;
export const PG_U_LETTER_NUMBER: number = 10;
export const PG_U_OTHER_NUMBER: number = 11;
export const PG_U_SPACE_SEPARATOR: number = 12;
export const PG_U_LINE_SEPARATOR: number = 13;
export const PG_U_PARAGRAPH_SEPARATOR: number = 14;
export const PG_U_CONTROL: number = 15;
export const PG_U_FORMAT: number = 16;
export const PG_U_PRIVATE_USE: number = 17;
export const PG_U_SURROGATE: number = 18;
export const PG_U_DASH_PUNCTUATION: number = 19;
export const PG_U_OPEN_PUNCTUATION: number = 20;
export const PG_U_CLOSE_PUNCTUATION: number = 21;
export const PG_U_CONNECTOR_PUNCTUATION: number = 22;
export const PG_U_OTHER_PUNCTUATION: number = 23;
export const PG_U_MATH_SYMBOL: number = 24;
export const PG_U_CURRENCY_SYMBOL: number = 25;
export const PG_U_MODIFIER_SYMBOL: number = 26;
export const PG_U_OTHER_SYMBOL: number = 27;
export const PG_U_INITIAL_PUNCTUATION: number = 28;
export const PG_U_FINAL_PUNCTUATION: number = 29;
export type pg_unicode_category = number;
