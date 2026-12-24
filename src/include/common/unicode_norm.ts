

export const UNICODE_NFC: number = 0;
export const UNICODE_NFD: number = 1;
export const UNICODE_NFKC: number = 2;
export const UNICODE_NFKD: number = 3;

/** see UAX #15 */

export const UNICODE_NORM_QC_NO: number = 0;
export const UNICODE_NORM_QC_YES: number = 1;
export const UNICODE_NORM_QC_MAYBE: number = -1;
export type UnicodeNormalizationForm = number;
export type UnicodeNormalizationQC = number;
