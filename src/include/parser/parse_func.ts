

/** Result codes for func_get_detail */

export const FUNCDETAIL_NOTFOUND: number = 0;
export const FUNCDETAIL_MULTIPLE: number = 1;
export const FUNCDETAIL_NORMAL: number = 2;
export const FUNCDETAIL_PROCEDURE: number = 3;
export const FUNCDETAIL_AGGREGATE: number = 4;
export const FUNCDETAIL_WINDOWFUNC: number = 5;
export const FUNCDETAIL_COERCION: number = 6;
export type FuncDetailCode = number;
