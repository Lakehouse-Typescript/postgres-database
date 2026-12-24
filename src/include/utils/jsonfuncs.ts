import { Ptr } from '../../runtime/c.ts';

/** Type categories returned by json_categorize_type */

export const JSONTYPE_NULL: number = 0;
export const JSONTYPE_BOOL: number = 1;
export const JSONTYPE_NUMERIC: number = 2;
export const JSONTYPE_DATE: number = 3;
export const JSONTYPE_TIMESTAMP: number = 4;
export const JSONTYPE_TIMESTAMPTZ: number = 5;
export const JSONTYPE_JSON: number = 6;
export const JSONTYPE_JSONB: number = 7;
export const JSONTYPE_ARRAY: number = 8;
export const JSONTYPE_COMPOSITE: number = 9;
export const JSONTYPE_CAST: number = 10;
export const JSONTYPE_OTHER: number = 11;

/**
 * Flag types for iterate_json(b)_values to specify what elements from a
 * json(b) document we want to iterate.
 */

export type JsonToIndex = number;
export const jtiKey: number = 1;
export const jtiString: number = 2;
export const jtiNumeric: number = 4;
export const jtiBool: number = 8;
export const jtiAll: number = 15;
export type JsonTypeCategory = number;
export type JsonIterateStringValuesAction = (a0: any, a1: Ptr, a2: number) => void;
export type JsonTransformStringValuesAction = (a0: any, a1: Ptr, a2: number) => Ptr;
