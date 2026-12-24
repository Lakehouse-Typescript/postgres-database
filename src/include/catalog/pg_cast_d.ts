

export const CastRelationId = 2605;
export const CastOidIndexId = 2660;
export const Anum_pg_cast_oid = 1;
export const Anum_pg_cast_castsource = 2;
export const Anum_pg_cast_casttarget = 3;
export const Anum_pg_cast_castfunc = 4;
export const Anum_pg_cast_castcontext = 5;
export const Anum_pg_cast_castmethod = 6;
export const CastSourceTargetIndexId = 2661;

/**
 * The allowable values for pg_cast.castmethod are specified by this enum.
 * Since castmethod is stored as a "char", we use ASCII codes for human
 * convenience in reading the table.
 */

export type CoercionMethod = number;
export const COERCION_METHOD_FUNCTION: number = 102;
export const COERCION_METHOD_BINARY: number = 98;
export const COERCION_METHOD_INOUT: number = 105;
export type CoercionCodes = number;
export const COERCION_CODE_IMPLICIT: number = 105;
export const COERCION_CODE_ASSIGNMENT: number = 97;
export const COERCION_CODE_EXPLICIT: number = 101;
