

export const PERFORM_DELETION_INTERNAL = 1;
export const PERFORM_DELETION_SKIP_ORIGINAL = 8;
export const PERFORM_DELETION_SKIP_EXTENSIONS = 16;
export const PERFORM_DELETION_QUIETLY = 4;
export const PERFORM_DELETION_CONCURRENTLY = 2;
export const PERFORM_DELETION_CONCURRENT_LOCK = 32;
export const DEPENDENCY_NORMAL: number = 110;
export const DEPENDENCY_AUTO: number = 97;
export const DEPENDENCY_INTERNAL: number = 105;
export const DEPENDENCY_PARTITION_PRI: number = 80;
export const DEPENDENCY_PARTITION_SEC: number = 83;
export const DEPENDENCY_EXTENSION: number = 101;
export const DEPENDENCY_AUTO_EXTENSION: number = 120;

/**
 * There is also a SharedDependencyType enum type that determines the exact
 * semantics of an entry in pg_shdepend.  Just like regular dependency entries,
 * any pg_shdepend entry means that the referenced object cannot be dropped
 * unless the dependent object is dropped at the same time.  There are some
 * additional rules however:
 *
 * (a) a SHARED_DEPENDENCY_OWNER entry means that the referenced object is
 * the role owning the dependent object.  The referenced object must be
 * a pg_authid entry.
 *
 * (b) a SHARED_DEPENDENCY_ACL entry means that the referenced object is
 * a role mentioned in the ACL field of the dependent object.  The referenced
 * object must be a pg_authid entry.  (SHARED_DEPENDENCY_ACL entries are not
 * created for the owner of an object; hence two objects may be linked by
 * one or the other, but not both, of these dependency types.)
 *
 * (c) a SHARED_DEPENDENCY_INITACL entry means that the referenced object is
 * a role mentioned in a pg_init_privs entry for the dependent object.
 * The referenced object must be a pg_authid entry.  (Unlike the case for
 * SHARED_DEPENDENCY_ACL, we make an entry for such a role whether or not
 * it is the object's owner.)
 *
 * (d) a SHARED_DEPENDENCY_POLICY entry means that the referenced object is
 * a role mentioned in a policy object.  The referenced object must be a
 * pg_authid entry.
 *
 * (e) a SHARED_DEPENDENCY_TABLESPACE entry means that the referenced
 * object is a tablespace mentioned in a relation without storage.  The
 * referenced object must be a pg_tablespace entry.  (Relations that have
 * storage don't need this: they are protected by the existence of a physical
 * file in the tablespace.)
 *
 * SHARED_DEPENDENCY_INVALID is a value used as a parameter in internal
 * routines, and is not valid in the catalog itself.
 */

export const SHARED_DEPENDENCY_OWNER: number = 111;
export const SHARED_DEPENDENCY_ACL: number = 97;
export const SHARED_DEPENDENCY_INITACL: number = 105;
export const SHARED_DEPENDENCY_POLICY: number = 114;
export const SHARED_DEPENDENCY_TABLESPACE: number = 116;
export const SHARED_DEPENDENCY_INVALID: number = 0;
export type DependencyType = number;
export type SharedDependencyType = number;
