

/** Return codes for pg_saslprep() function. */

export const SASLPREP_SUCCESS: number = 0;
export const SASLPREP_OOM: number = -1;
export const SASLPREP_INVALID_UTF8: number = -2;
export const SASLPREP_PROHIBITED: number = -3;
export type pg_saslprep_rc = number;
