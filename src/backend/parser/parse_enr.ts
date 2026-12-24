// parse_enr.c
//   parser support routines dealing with ephemeral named relations
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/parser/parse_enr.c
import { get_visible_ENR_metadata } from '../utils/misc/queryenvironment.ts';
import { Ptr } from '../../runtime/c.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { EphemeralNamedRelationMetadataData } from '../../include/utils/queryenvironment.ts';

export function name_matches_visible_ENR(pstate: ParseState, refname: Ptr): boolean {
  return get_visible_ENR_metadata(pstate.p_queryEnv, refname) !== null;
}

export function get_visible_ENR(pstate: ParseState, refname: Ptr): EphemeralNamedRelationMetadataData {
  return get_visible_ENR_metadata(pstate.p_queryEnv, refname);
}
