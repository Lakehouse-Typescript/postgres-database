// value.c
//   implementation of value nodes
//
//
// Copyright (c) 2003-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/nodes/value.c
import { T_BitString, T_Boolean, T_Float, T_Integer, T_String } from '../../include/nodes/nodes.ts';
import { BitString, Boolean, Float, Integer, String } from '../../include/nodes/value.ts';
import { Ptr, makeNode } from '../../runtime/c.ts';

/** makeInteger */
export function makeInteger(i: number): Integer {
  const v: Integer = makeNode(Integer, T_Integer);
  v.ival = i;
  return v;
}

/**
 * makeFloat
 *
 * Caller is responsible for passing a palloc'd string.
 */
export function makeFloat(numericStr: Ptr): Float {
  const v: Float = makeNode(Float, T_Float);
  v.fval = numericStr;
  return v;
}

/** makeBoolean */
export function makeBoolean(val: boolean): Boolean {
  const v: Boolean = makeNode(Boolean, T_Boolean);
  v.boolval = val;
  return v;
}

/**
 * makeString
 *
 * Caller is responsible for passing a palloc'd string.
 */
export function makeString(str: Ptr): String {
  const v: String = makeNode(String, T_String);
  v.sval = str;
  return v;
}

/**
 * makeBitString
 *
 * Caller is responsible for passing a palloc'd string.
 */
export function makeBitString(str: Ptr): BitString {
  const v: BitString = makeNode(BitString, T_BitString);
  v.bsval = str;
  return v;
}
