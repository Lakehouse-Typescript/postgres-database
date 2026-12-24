// sequence.c
//   Generic routines for sequence-related code.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/sequence/sequence.c
//
//
// NOTES
//   This file contains sequence_ routines that implement access to sequences
//   (in contrast to other relation types like indexes).
import { relation_close, relation_open } from '../common/relation.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { RELKIND_SEQUENCE } from '../../../include/catalog/pg_class_d.ts';
import { ereport } from '../../../runtime/error.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { LOCKMODE } from '../../../include/storage/lockdefs.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'sequence.c';

/**
 *   sequence_open - open a sequence relation by relation OID
 *
 *   This is essentially relation_open plus check that the relation
 *   is a sequence.
 */
export function sequence_open(relationId: Oid, lockmode: LOCKMODE): RelationData {
  let r: RelationData = null;
  r = relation_open(relationId, lockmode);
  validate_relation_as_sequence(r);
  return r;
}

/**
 *   sequence_close - close a sequence
 *
 *   If lockmode is not "NoLock", we then release the specified lock.
 *
 *   Note that it is often sensible to hold a lock beyond relation_close;
 *   in that case, the lock is released automatically at xact end.
 */
export function sequence_close(relation: RelationData, lockmode: LOCKMODE): void {
  relation_close(relation, lockmode);
}

/**
 *   validate_relation_as_sequence
 *
 *   Make sure relkind is a sequence.
 */
export function validate_relation_as_sequence(r: RelationData): void {
  if (r.rd_rel.relkind !== RELKIND_SEQUENCE) {
    throw ereport(21, $c, 73, 'validate_relation_as_sequence')(errcode(151027844), errmsg("\"%s\" is not a sequence", r.rd_rel.relname.data));
  }
}
