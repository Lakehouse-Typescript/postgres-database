import { Mem, Ptr, View, allocator, asView, bare, reserve, reserved } from '../../runtime/c.ts';
import type { RelFileNumber } from '../common/relpath.ts';
import type { Oid } from '../postgres_ext.ts';
import type { ProcNumber } from './procnumber.ts';

/**
 * RelFileLocator must provide all that we need to know to physically access
 * a relation, with the exception of the backend's proc number, which can be
 * provided separately.  Note, however, that a "physical" relation is
 * comprised of multiple files on the filesystem, as each fork is stored as
 * a separate file, and each fork can be divided into multiple segments. See
 * md.c.
 *
 * spcOid identifies the tablespace of the relation.  It corresponds to
 * pg_tablespace.oid.
 *
 * dbOid identifies the database of the relation.  It is zero for
 * "shared" relations (those common to all databases of a cluster).
 * Nonzero dbOid values correspond to pg_database.oid.
 *
 * relNumber identifies the specific relation.  relNumber corresponds to
 * pg_class.relfilenode (NOT pg_class.oid, because we need to be able
 * to assign new physical files to relations in some situations).
 * Notice that relNumber is only unique within a database in a particular
 * tablespace.
 *
 * Note: spcOid must be GLOBALTABLESPACE_OID if and only if dbOid is
 * zero.  We support shared relations only in the "global" tablespace.
 *
 * Note: in pg_class we allow reltablespace == 0 to denote that the
 * relation is stored in its database's "default" tablespace (as
 * identified by pg_database.dattablespace).  However this shorthand
 * is NOT allowed in RelFileLocator structs --- the real tablespace ID
 * must be supplied when setting spcOid.
 *
 * Note: in pg_class, relfilenode can be zero to denote that the relation
 * is a "mapped" relation, whose current true filenode number is available
 * from relmapper.c.  Again, this case is NOT allowed in RelFileLocators.
 *
 * Note: various places use RelFileLocator in hashtable keys.  Therefore,
 * there *must not* be any unused padding bytes in this struct.  That
 * should be safe as long as all the fields are of type Oid.
 */
export class RelFileLocator extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** tablespace */
  get spcOid(): Oid { return this.$m.getU32(this.$o); }
  set spcOid(v: Oid) { this.$m.setU32(this.$o, v); }
  /** database */
  get dbOid(): Oid { return this.$m.getU32(this.$o + 4); }
  set dbOid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** relation */
  get relNumber(): RelFileNumber { return this.$m.getU32(this.$o + 8); }
  set relNumber(v: RelFileNumber) { this.$m.setU32(this.$o + 8, v); }
  static of(p: any): RelFileLocator { return p === null || p.constructor === RelFileLocator ? p : p.$m !== undefined ? new RelFileLocator(p.$m, p.$o) : asView(RelFileLocator, p); }
  static at(p: Ptr, i: number): RelFileLocator { return new RelFileLocator(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): RelFileLocator { return new RelFileLocator(p.$m, p.$o + n); }
  static alloc(n: number = 12): RelFileLocator { const o = reserve(n); return new RelFileLocator(reserved, o); }
  static palloc(n: number = 12): RelFileLocator { const o = allocator.take(allocator.current(), n); return new RelFileLocator(reserved, o); }
  static $size = 12;
}

/**
 * Augmenting a relfilelocator with the backend's proc number provides all the
 * information we need to locate the physical storage.  'backend' is
 * INVALID_PROC_NUMBER for regular relations (those accessible to more than
 * one backend), or the owning backend's proc number for backend-local
 * relations.  Backend-local relations are always transient and removed in
 * case of a database crash; they are never WAL-logged or fsync'd.
 */
export class RelFileLocatorBackend extends bare(RelFileLocator) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get backend(): ProcNumber { return this.$m.getI32(this.$o + 12); }
  set backend(v: ProcNumber) { this.$m.setI32(this.$o + 12, v); }
  static of(p: any): RelFileLocatorBackend { return p === null || p.constructor === RelFileLocatorBackend ? p : p.$m !== undefined ? new RelFileLocatorBackend(p.$m, p.$o) : asView(RelFileLocatorBackend, p); }
  static at(p: Ptr, i: number): RelFileLocatorBackend { return new RelFileLocatorBackend(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): RelFileLocatorBackend { return new RelFileLocatorBackend(p.$m, p.$o + n); }
  static alloc(n: number = 16): RelFileLocatorBackend { const o = reserve(n); return new RelFileLocatorBackend(reserved, o); }
  static palloc(n: number = 16): RelFileLocatorBackend { const o = allocator.take(allocator.current(), n); return new RelFileLocatorBackend(reserved, o); }
  static $size = 16;
}
