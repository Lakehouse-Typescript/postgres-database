

/**
 * RawParseMode determines the form of the string that raw_parser() accepts:
 *
 * RAW_PARSE_DEFAULT: parse a semicolon-separated list of SQL commands,
 * and return a List of RawStmt nodes.
 *
 * RAW_PARSE_TYPE_NAME: parse a type name, and return a one-element List
 * containing a TypeName node.
 *
 * RAW_PARSE_PLPGSQL_EXPR: parse a PL/pgSQL expression, and return
 * a one-element List containing a RawStmt node.
 *
 * RAW_PARSE_PLPGSQL_ASSIGNn: parse a PL/pgSQL assignment statement,
 * and return a one-element List containing a RawStmt node.  "n"
 * gives the number of dotted names comprising the target ColumnRef.
 */

export const RAW_PARSE_DEFAULT: number = 0;
export const RAW_PARSE_TYPE_NAME: number = 1;
export const RAW_PARSE_PLPGSQL_EXPR: number = 2;
export const RAW_PARSE_PLPGSQL_ASSIGN1: number = 3;
export const RAW_PARSE_PLPGSQL_ASSIGN2: number = 4;
export const RAW_PARSE_PLPGSQL_ASSIGN3: number = 5;

/** Values for the backslash_quote GUC */

export type BackslashQuoteType = number;
export const BACKSLASH_QUOTE_OFF: number = 0;
export const BACKSLASH_QUOTE_ON: number = 1;
export const BACKSLASH_QUOTE_SAFE_ENCODING: number = 2;
export type RawParseMode = number;
