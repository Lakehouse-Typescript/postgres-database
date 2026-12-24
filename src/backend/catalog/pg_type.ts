// pg_type.c
//   routines to support manipulation of the pg_type relation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/pg_type.c
import { heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { aclcheck_error, get_user_default_acl, recordDependencyOnNewAcl } from './aclchk.ts';
import { GetNewOidWithIndex } from './catalog.ts';
import { add_exact_object_address, free_object_addresses, new_object_addresses, recordDependencyOnExpr, record_object_address_dependencies } from './dependency.ts';
import { CatalogTupleInsert, CatalogTupleUpdate } from './indexing.ts';
import { RunObjectPostAlterHook, RunObjectPostCreateHook, object_access_hook } from './objectaccess.ts';
import { deleteDependencyRecordsFor, recordDependencyOn, recordDependencyOnCurrentExtension } from './pg_depend.ts';
import { deleteSharedDependencyRecordsFor, recordDependencyOnOwner } from './pg_shdepend.ts';
import { makeObjectName } from '../commands/indexcmds.ts';
import { stringToNode } from '../nodes/read.ts';
import { namestrcpy } from '../utils/adt/name.ts';
import { cstring_to_text, text_to_cstring } from '../utils/adt/varlena.ts';
import { get_array_type, get_element_type, get_typisdefined } from '../utils/cache/lsyscache.ts';
import { GetSysCacheOid, SearchSysCacheCopy, SearchSysCacheExists } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { pg_detoast_datum_copy } from '../utils/fmgr/fmgr.ts';
import { IsBinaryUpgrade } from '../utils/init/globals.ts';
import { Mode } from '../utils/init/miscinit.ts';
import { pg_mbcliplen } from '../utils/mb/mbutils.ts';
import { pnstrdup, pstrdup } from '../utils/mmgr/mcxt.ts';
import { psprintf } from '../../common/psprintf.ts';
import { GETSTRUCT, heap_getattr } from '../../include/access/htup_details.inline.ts';
import { NameData } from '../../include/c.ts';
import { DEPENDENCY_INTERNAL, DEPENDENCY_NORMAL } from '../../include/catalog/dependency.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { RELKIND_COMPOSITE_TYPE } from '../../include/catalog/pg_class_d.ts';
import { DEFAULT_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { FormData_pg_type } from '../../include/catalog/pg_type.ts';
import { Anum_pg_type_oid, Anum_pg_type_typacl, Anum_pg_type_typalign, Anum_pg_type_typanalyze, Anum_pg_type_typarray, Anum_pg_type_typbasetype, Anum_pg_type_typbyval, Anum_pg_type_typcategory, Anum_pg_type_typcollation, Anum_pg_type_typdefault, Anum_pg_type_typdefaultbin, Anum_pg_type_typdelim, Anum_pg_type_typelem, Anum_pg_type_typinput, Anum_pg_type_typisdefined, Anum_pg_type_typispreferred, Anum_pg_type_typlen, Anum_pg_type_typmodin, Anum_pg_type_typmodout, Anum_pg_type_typname, Anum_pg_type_typnamespace, Anum_pg_type_typndims, Anum_pg_type_typnotnull, Anum_pg_type_typoutput, Anum_pg_type_typowner, Anum_pg_type_typreceive, Anum_pg_type_typrelid, Anum_pg_type_typsend, Anum_pg_type_typstorage, Anum_pg_type_typsubscript, Anum_pg_type_typtype, Anum_pg_type_typtypmod, Natts_pg_type, TYPALIGN_CHAR, TYPALIGN_DOUBLE, TYPALIGN_INT, TYPALIGN_SHORT, TYPCATEGORY_PSEUDOTYPE, TYPSTORAGE_PLAIN, TYPTYPE_MULTIRANGE, TYPTYPE_PSEUDO, TypeOidIndexId, TypeRelationId } from '../../include/catalog/pg_type_d.ts';
import { TYPENAMENSP, TYPEOID } from '../../include/catalog/syscache_ids.ts';
import { DEFAULT_TYPDELIM } from '../../include/commands/typecmds.ts';
import { BootstrapProcessing } from '../../include/miscadmin.ts';
import { OBJECT_TYPE } from '../../include/nodes/parsenodes.ts';
import { NAMEDATALEN } from '../../include/pg_config_manual.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_NOT_OWNER } from '../../include/utils/acl.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { F_SHELL_IN, F_SHELL_OUT } from '../../include/utils/fmgroids.ts';
import { $, Arr, Datum, Ptr, newArray, newBytes } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, CharGetDatum, DatumGetPointer, Int16GetDatum, Int32GetDatum, NameGetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strlen, strstr } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import type { ObjectAddresses } from './dependency.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'pg_type.c';

// Potentially set by pg_upgrade_support functions
export let binary_upgrade_next_pg_type_oid: Oid = InvalidOid;
export function set_binary_upgrade_next_pg_type_oid(v: Oid): Oid { return (binary_upgrade_next_pg_type_oid = v); }

/**
 *   TypeShellMake
 *
 *   This procedure inserts a "shell" tuple into the pg_type relation.
 *   The type tuple inserted has valid but dummy values, and its
 *   "typisdefined" field is false indicating it's not really defined.
 *
 *   This is used so that a tuple exists in the catalogs.  The I/O
 *   functions for the type will link to this tuple.  When the full
 *   CREATE TYPE command is issued, the bogus values will be replaced
 *   with correct ones, and "typisdefined" will be set to true.
 */
export function TypeShellMake(typeName: Ptr, typeNamespace: Oid, ownerId: Oid): ObjectAddress {
  let pg_type_desc: RelationData = null;
  let tupDesc: TupleDescData = null;
  let i: number = 0;
  let tup: HeapTupleData = null;
  let typoid: Oid = 0;
  // open pg_type
  pg_type_desc = table_open(TypeRelationId, RowExclusiveLock);
  tupDesc = pg_type_desc.rd_att;
  const nulls = newArray(32, false);
  const values = newArray<Datum>(32, 0);
  // initialize our *nulls and *values arrays
  for (i = 0; i < Natts_pg_type; ++i) {
    nulls[i] = false;
    values[i] = 0; // redundant, but safe
  }
  const name = NameData.alloc();
  // initialize *values with the type name and dummy values
  //
  // The representational details are the same as int4 ... it doesn't really
  // matter what they are so long as they are consistent.  Also note that we
  // give it typtype = TYPTYPE_PSEUDO as extra insurance that it won't be
  // mistaken for a usable type.
  namestrcpy(name, typeName);
  values[Anum_pg_type_typname - 1] = NameGetDatum(name);
  values[Anum_pg_type_typnamespace - 1] = ObjectIdGetDatum(typeNamespace);
  values[Anum_pg_type_typowner - 1] = ObjectIdGetDatum(ownerId);
  values[Anum_pg_type_typlen - 1] = Int16GetDatum(4);
  values[Anum_pg_type_typbyval - 1] = BoolGetDatum(true);
  values[Anum_pg_type_typtype - 1] = CharGetDatum(TYPTYPE_PSEUDO);
  values[Anum_pg_type_typcategory - 1] = CharGetDatum(TYPCATEGORY_PSEUDOTYPE);
  values[Anum_pg_type_typispreferred - 1] = BoolGetDatum(false);
  values[Anum_pg_type_typisdefined - 1] = BoolGetDatum(false);
  values[Anum_pg_type_typdelim - 1] = CharGetDatum(DEFAULT_TYPDELIM);
  values[Anum_pg_type_typrelid - 1] = ObjectIdGetDatum(InvalidOid);
  values[Anum_pg_type_typsubscript - 1] = ObjectIdGetDatum(InvalidOid);
  values[Anum_pg_type_typelem - 1] = ObjectIdGetDatum(InvalidOid);
  values[Anum_pg_type_typarray - 1] = ObjectIdGetDatum(InvalidOid);
  values[Anum_pg_type_typinput - 1] = ObjectIdGetDatum(F_SHELL_IN);
  values[Anum_pg_type_typoutput - 1] = ObjectIdGetDatum(F_SHELL_OUT);
  values[Anum_pg_type_typreceive - 1] = ObjectIdGetDatum(InvalidOid);
  values[Anum_pg_type_typsend - 1] = ObjectIdGetDatum(InvalidOid);
  values[Anum_pg_type_typmodin - 1] = ObjectIdGetDatum(InvalidOid);
  values[Anum_pg_type_typmodout - 1] = ObjectIdGetDatum(InvalidOid);
  values[Anum_pg_type_typanalyze - 1] = ObjectIdGetDatum(InvalidOid);
  values[Anum_pg_type_typalign - 1] = CharGetDatum(TYPALIGN_INT);
  values[Anum_pg_type_typstorage - 1] = CharGetDatum(TYPSTORAGE_PLAIN);
  values[Anum_pg_type_typnotnull - 1] = BoolGetDatum(false);
  values[Anum_pg_type_typbasetype - 1] = ObjectIdGetDatum(InvalidOid);
  values[Anum_pg_type_typtypmod - 1] = Int32GetDatum(-1);
  values[Anum_pg_type_typndims - 1] = Int32GetDatum(0);
  values[Anum_pg_type_typcollation - 1] = ObjectIdGetDatum(InvalidOid);
  nulls[Anum_pg_type_typdefaultbin - 1] = true;
  nulls[Anum_pg_type_typdefault - 1] = true;
  nulls[Anum_pg_type_typacl - 1] = true;
  // Use binary-upgrade override for pg_type.oid?
  if (IsBinaryUpgrade) {
    if (binary_upgrade_next_pg_type_oid === 0) {
      throw ereport(21, $c, 131, 'TypeShellMake')(errcode(50856066), errmsg("pg_type OID value not set when in binary upgrade mode"));
    }
    typoid = binary_upgrade_next_pg_type_oid;
    binary_upgrade_next_pg_type_oid = InvalidOid;
  } else {
    typoid = GetNewOidWithIndex(pg_type_desc, TypeOidIndexId, Anum_pg_type_oid);
  }
  values[Anum_pg_type_oid - 1] = ObjectIdGetDatum(typoid);
  // create a new type tuple
  tup = heap_form_tuple(tupDesc, values, nulls);
  // insert the tuple in the relation and get the tuple's oid.
  CatalogTupleInsert(pg_type_desc, tup);
  // Create dependencies.  We can/must skip this in bootstrap mode.
  if (Mode !== BootstrapProcessing) {
    GenerateTypeDependencies(tup, pg_type_desc, null, null, 0, false, false, true, false);
  }
  // make extension dependency
  // Post creation hook for new shell type
  if (object_access_hook) {
    RunObjectPostCreateHook(1247, typoid, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 1247;
  address.objectId = typoid;
  address.objectSubId = 0;
  // clean up and return the type-oid
  heap_freetuple(tup);
  table_close(pg_type_desc, RowExclusiveLock);
  return address;
}

/**
 *   TypeCreate
 *
 *   This does all the necessary work needed to define a new type.
 *
 *   Returns the ObjectAddress assigned to the new type.
 *   If newTypeOid is zero (the normal case), a new OID is created;
 *   otherwise we use exactly that OID.
 *
 *   NB: Caller is responsible for ensuring the user has USAGE
 *   on all types defaultTypeBin depends on.
 */
export function TypeCreate(newTypeOid: Oid, typeName: Ptr, typeNamespace: Oid, relationOid: Oid, relationKind: number, ownerId: Oid, internalSize: number, typeType: number, typeCategory: number, typePreferred: boolean, typDelim: number, inputProcedure: Oid, outputProcedure: Oid, receiveProcedure: Oid, sendProcedure: Oid, typmodinProcedure: Oid, typmodoutProcedure: Oid, analyzeProcedure: Oid, subscriptProcedure: Oid, elementType: Oid, isImplicitArray: boolean, arrayType: Oid, baseType: Oid, defaultTypeValue: Ptr, defaultTypeBin: Ptr, passedByValue: boolean, alignment: number, storage: number, typeMod: number, typNDims: number, typeNotNull: boolean, typeCollation: Oid): ObjectAddress {
  let pg_type_desc: RelationData = null;
  let typeObjectId: Oid = 0;
  let isDependentType: boolean = false;
  let rebuildDeps: boolean = false;
  let typacl: ArrayType = null;
  let tup: HeapTupleData = null;
  let i: number = 0;
  // We assume that the caller validated the arguments individually, but did
  // not check for bad combinations.
  //
  // Validate size specifications: either positive (fixed-length) or -1
  // (varlena) or -2 (cstring).
  if (!(internalSize > 0 || internalSize === -1 || internalSize === -2)) {
    throw ereport(21, $c, 254, 'TypeCreate')(errcode(117833860), errmsg("invalid type internal size %d", internalSize));
  }
  if (passedByValue) {
    // Pass-by-value types must have a fixed length that is one of the
    // values supported by fetch_att() and store_att_byval(); and the
    // alignment had better agree, too.  All this code must match
    // access/tupmacs.h!
    if (internalSize === 1) {
      if (alignment !== TYPALIGN_CHAR) {
        throw ereport(21, $c, 270, 'TypeCreate')(errcode(117833860), errmsg("alignment \"%c\" is invalid for passed-by-value type of size %d", alignment, internalSize));
      }
    } else if (internalSize === 2) {
      if (alignment !== TYPALIGN_SHORT) {
        throw ereport(21, $c, 278, 'TypeCreate')(errcode(117833860), errmsg("alignment \"%c\" is invalid for passed-by-value type of size %d", alignment, internalSize));
      }
    } else if (internalSize === 4) {
      if (alignment !== TYPALIGN_INT) {
        throw ereport(21, $c, 286, 'TypeCreate')(errcode(117833860), errmsg("alignment \"%c\" is invalid for passed-by-value type of size %d", alignment, internalSize));
      }
    } else if (internalSize === 8) {
      if (alignment !== TYPALIGN_DOUBLE) {
        throw ereport(21, $c, 294, 'TypeCreate')(errcode(117833860), errmsg("alignment \"%c\" is invalid for passed-by-value type of size %d", alignment, internalSize));
      }
    } else {
      throw ereport(21, $c, 300, 'TypeCreate')(errcode(117833860), errmsg("internal size %d is invalid for passed-by-value type", internalSize));
    }
  } else {
    // varlena types must have int align or better
    if (internalSize === -1 && !(alignment === TYPALIGN_INT || alignment === TYPALIGN_DOUBLE)) {
      throw ereport(21, $c, 310, 'TypeCreate')(errcode(117833860), errmsg("alignment \"%c\" is invalid for variable-length type", alignment));
    }
    // cstring must have char alignment
    if (internalSize === -2 && alignment !== TYPALIGN_CHAR) {
      throw ereport(21, $c, 316, 'TypeCreate')(errcode(117833860), errmsg("alignment \"%c\" is invalid for variable-length type", alignment));
    }
  }
  // Only varlena types can be toasted
  if (storage !== TYPSTORAGE_PLAIN && internalSize !== -1) {
    throw ereport(21, $c, 324, 'TypeCreate')(errcode(117833860), errmsg("fixed-size types must have storage PLAIN"));
  }
  // This is a dependent type if it's an implicitly-created array type or
  // multirange type, or if it's a relation rowtype that's not a composite
  // type.  For such types we'll leave the ACL empty, and we'll skip
  // creating some dependency records because there will be a dependency
  // already through the depended-on type or relation.  (Caution: this is
  // closely intertwined with some behavior in GenerateTypeDependencies.)
  isDependentType = isImplicitArray || typeType === TYPTYPE_MULTIRANGE || relationOid !== 0 && relationKind !== RELKIND_COMPOSITE_TYPE;
  const values = newArray<Datum>(32, 0);
  const replaces = newArray(32, false);
  const nulls = newArray(32, false);
  // initialize arrays needed for heap_form_tuple or heap_modify_tuple
  for (i = 0; i < Natts_pg_type; ++i) {
    nulls[i] = false;
    replaces[i] = true;
    values[i] = 0;
  }
  const name = NameData.alloc();
  // insert data values
  namestrcpy(name, typeName);
  values[Anum_pg_type_typname - 1] = NameGetDatum(name);
  values[Anum_pg_type_typnamespace - 1] = ObjectIdGetDatum(typeNamespace);
  values[Anum_pg_type_typowner - 1] = ObjectIdGetDatum(ownerId);
  values[Anum_pg_type_typlen - 1] = Int16GetDatum(internalSize);
  values[Anum_pg_type_typbyval - 1] = BoolGetDatum(passedByValue);
  values[Anum_pg_type_typtype - 1] = CharGetDatum(typeType);
  values[Anum_pg_type_typcategory - 1] = CharGetDatum(typeCategory);
  values[Anum_pg_type_typispreferred - 1] = BoolGetDatum(typePreferred);
  values[Anum_pg_type_typisdefined - 1] = BoolGetDatum(true);
  values[Anum_pg_type_typdelim - 1] = CharGetDatum(typDelim);
  values[Anum_pg_type_typrelid - 1] = ObjectIdGetDatum(relationOid);
  values[Anum_pg_type_typsubscript - 1] = ObjectIdGetDatum(subscriptProcedure);
  values[Anum_pg_type_typelem - 1] = ObjectIdGetDatum(elementType);
  values[Anum_pg_type_typarray - 1] = ObjectIdGetDatum(arrayType);
  values[Anum_pg_type_typinput - 1] = ObjectIdGetDatum(inputProcedure);
  values[Anum_pg_type_typoutput - 1] = ObjectIdGetDatum(outputProcedure);
  values[Anum_pg_type_typreceive - 1] = ObjectIdGetDatum(receiveProcedure);
  values[Anum_pg_type_typsend - 1] = ObjectIdGetDatum(sendProcedure);
  values[Anum_pg_type_typmodin - 1] = ObjectIdGetDatum(typmodinProcedure);
  values[Anum_pg_type_typmodout - 1] = ObjectIdGetDatum(typmodoutProcedure);
  values[Anum_pg_type_typanalyze - 1] = ObjectIdGetDatum(analyzeProcedure);
  values[Anum_pg_type_typalign - 1] = CharGetDatum(alignment);
  values[Anum_pg_type_typstorage - 1] = CharGetDatum(storage);
  values[Anum_pg_type_typnotnull - 1] = BoolGetDatum(typeNotNull);
  values[Anum_pg_type_typbasetype - 1] = ObjectIdGetDatum(baseType);
  values[Anum_pg_type_typtypmod - 1] = Int32GetDatum(typeMod);
  values[Anum_pg_type_typndims - 1] = Int32GetDatum(typNDims);
  values[Anum_pg_type_typcollation - 1] = ObjectIdGetDatum(typeCollation);
  // initialize the default binary value for this type.  Check for nulls of
  // course.
  if (defaultTypeBin) {
    values[Anum_pg_type_typdefaultbin - 1] = cstring_to_text(defaultTypeBin) ?? 0;
  } else {
    nulls[Anum_pg_type_typdefaultbin - 1] = true;
  }
  // initialize the default value for this type.
  if (defaultTypeValue) {
    values[Anum_pg_type_typdefault - 1] = cstring_to_text(defaultTypeValue) ?? 0;
  } else {
    nulls[Anum_pg_type_typdefault - 1] = true;
  }
  // Initialize the type's ACL, too.  But dependent types don't get one.
  if (isDependentType) {
    typacl = null;
  } else {
    typacl = get_user_default_acl(OBJECT_TYPE, ownerId, typeNamespace);
  }
  if (typacl !== null) {
    values[Anum_pg_type_typacl - 1] = typacl ?? 0;
  } else {
    nulls[Anum_pg_type_typacl - 1] = true;
  }
  // open pg_type and prepare to insert or update a row.
  //
  // NOTE: updating will not work correctly in bootstrap mode; but we don't
  // expect to be overwriting any shell types in bootstrap mode.
  pg_type_desc = table_open(TypeRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(TYPENAMENSP, CStringGetDatum(typeName), ObjectIdGetDatum(typeNamespace), 0, 0);
  if (tup !== null) {
    const typform: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(tup));
    // check that the type is not already defined.  It may exist as a
    // shell type, however.
    if (typform.typisdefined) {
      throw ereport(21, $c, 433, 'TypeCreate')(errcode(290948), errmsg("type \"%s\" already exists", typeName));
    }
    // shell type must have been created by same owner
    if (typform.typowner !== ownerId) {
      aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_TYPE, typeName);
    }
    // trouble if caller wanted to force the OID
    if (newTypeOid !== 0) {
      throw elog(21, $c, 445, 'TypeCreate')("cannot assign new OID to existing shell type");
    }
    replaces[Anum_pg_type_oid - 1] = false;
    // Okay to update existing shell type tuple
    tup = heap_modify_tuple(tup, pg_type_desc.rd_att, values, nulls, replaces);
    CatalogTupleUpdate(pg_type_desc, tup.t_self, tup);
    typeObjectId = typform.oid;
    rebuildDeps = true; // get rid of shell type's dependencies
  } else {
    // Force the OID if requested by caller
    if (newTypeOid !== 0) {
      typeObjectId = newTypeOid;
    // Use binary-upgrade override for pg_type.oid, if supplied.
    } else if (IsBinaryUpgrade) {
      if (binary_upgrade_next_pg_type_oid === 0) {
        throw ereport(21, $c, 473, 'TypeCreate')(errcode(50856066), errmsg("pg_type OID value not set when in binary upgrade mode"));
      }
      typeObjectId = binary_upgrade_next_pg_type_oid;
      binary_upgrade_next_pg_type_oid = InvalidOid;
    } else {
      typeObjectId = GetNewOidWithIndex(pg_type_desc, TypeOidIndexId, Anum_pg_type_oid);
    }
    values[Anum_pg_type_oid - 1] = ObjectIdGetDatum(typeObjectId);
    tup = heap_form_tuple(pg_type_desc.rd_att, values, nulls);
    CatalogTupleInsert(pg_type_desc, tup);
  }
  // Create dependencies.  We can/must skip this in bootstrap mode.
  if (Mode !== BootstrapProcessing) {
    GenerateTypeDependencies(tup, pg_type_desc, defaultTypeBin ? stringToNode(defaultTypeBin) : null, typacl, relationKind, isImplicitArray, isDependentType, true, rebuildDeps);
  }
  // make extension dependency
  // Post creation hook for new type
  if (object_access_hook) {
    RunObjectPostCreateHook(1247, typeObjectId, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 1247;
  address.objectId = typeObjectId;
  address.objectSubId = 0;
  // finish up
  table_close(pg_type_desc, RowExclusiveLock);
  return address;
}

/**
 * GenerateTypeDependencies: build the dependencies needed for a type
 *
 * Most of what this function needs to know about the type is passed as the
 * new pg_type row, typeTuple.  We make callers pass the pg_type Relation
 * as well, so that we have easy access to a tuple descriptor for the row.
 *
 * While this is able to extract the defaultExpr and typacl from the tuple,
 * doing so is relatively expensive, and callers may have those values at
 * hand already.  Pass those if handy, otherwise pass NULL.  (typacl is really
 * "Acl *", but we declare it "void *" to avoid including acl.h in pg_type.h.)
 *
 * relationKind and isImplicitArray are likewise somewhat expensive to deduce
 * from the tuple, so we make callers pass those (they're not optional).
 *
 * isDependentType is true if this is an implicit array, multirange, or
 * relation rowtype; that means it doesn't need its own dependencies on owner
 * etc.
 *
 * We make an extension-membership dependency if we're in an extension
 * script and makeExtensionDep is true.
 * makeExtensionDep should be true when creating a new type or replacing a
 * shell type, but not for ALTER TYPE on an existing type.  Passing false
 * causes the type's extension membership to be left alone.
 *
 * rebuild should be true if this is a pre-existing type.  We will remove
 * existing dependencies and rebuild them from scratch.  This is needed for
 * ALTER TYPE, and also when replacing a shell type.  We don't remove any
 * existing extension dependency, though; hence, if makeExtensionDep is also
 * true and we're in an extension script, an error will occur unless the
 * type already belongs to the current extension.  That's the behavior we
 * want when replacing a shell type, which is the only case where both flags
 * are true.
 *
 * NB: Caller is responsible for ensuring the user has USAGE on all types
 * defaultExpr depends on.
 */
export function GenerateTypeDependencies(typeTuple: HeapTupleData, typeCatalog: RelationData, defaultExpr: Node, typacl: any, relationKind: number, isImplicitArray: boolean, isDependentType: boolean, makeExtensionDep: boolean, rebuild: boolean): void {
  const typeForm: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(typeTuple));
  const typeObjectId: Oid = typeForm.oid;
  let datum: Datum = 0;
  const isNull = [false];
  let addrs_normal: ObjectAddresses = null;
  // Extract defaultExpr if caller didn't pass it
  if (defaultExpr === null) {
    datum = heap_getattr(typeTuple, Anum_pg_type_typdefaultbin, typeCatalog.rd_att, isNull);
    if (!isNull[0]) {
      defaultExpr = stringToNode(text_to_cstring(DatumGetPointer(datum)));
    }
  }
  // Extract typacl if caller didn't pass it
  if (typacl === null) {
    datum = heap_getattr(typeTuple, Anum_pg_type_typacl, typeCatalog.rd_att, isNull);
    if (!isNull[0]) {
      typacl = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(datum)));
    }
  }
  // If rebuild, first flush old dependencies, except extension deps
  if (rebuild) {
    deleteDependencyRecordsFor(TypeRelationId, typeObjectId, true);
    deleteSharedDependencyRecordsFor(TypeRelationId, typeObjectId, 0);
  }
  const myself = new ObjectAddress();
  myself.classId = 1247;
  myself.objectId = typeObjectId;
  myself.objectSubId = 0;
  // Make dependencies on namespace, owner, ACL.
  //
  // Skip these for a dependent type, since it will have such dependencies
  // indirectly through its depended-on type or relation.  An exception is
  // that multiranges need their own namespace dependency, since we don't
  // force them to be in the same schema as their range type.
  // collects normal dependencies for bulk recording
  addrs_normal = new_object_addresses();
  const referenced = new ObjectAddress();
  if (!isDependentType || typeForm.typtype === TYPTYPE_MULTIRANGE) {
    referenced.classId = 2615;
    referenced.objectId = typeForm.typnamespace;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs_normal);
  }
  if (!isDependentType) {
    recordDependencyOnOwner(TypeRelationId, typeObjectId, typeForm.typowner);
    recordDependencyOnNewAcl(TypeRelationId, typeObjectId, 0, typeForm.typowner, ArrayType.of(typacl));
  }
  // Make extension dependency if requested.
  //
  // We used to skip this for dependent types, but it seems better to record
  // their extension membership explicitly; otherwise code such as
  // postgres_fdw's shippability test will be fooled.
  if (makeExtensionDep) {
    recordDependencyOnCurrentExtension(myself, rebuild);
  }
  // Normal dependencies on the I/O and support functions
  if (typeForm.typinput !== 0) {
    referenced.classId = 1255;
    referenced.objectId = typeForm.typinput;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs_normal);
  }
  if (typeForm.typoutput !== 0) {
    referenced.classId = 1255;
    referenced.objectId = typeForm.typoutput;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs_normal);
  }
  if (typeForm.typreceive !== 0) {
    referenced.classId = 1255;
    referenced.objectId = typeForm.typreceive;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs_normal);
  }
  if (typeForm.typsend !== 0) {
    referenced.classId = 1255;
    referenced.objectId = typeForm.typsend;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs_normal);
  }
  if (typeForm.typmodin !== 0) {
    referenced.classId = 1255;
    referenced.objectId = typeForm.typmodin;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs_normal);
  }
  if (typeForm.typmodout !== 0) {
    referenced.classId = 1255;
    referenced.objectId = typeForm.typmodout;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs_normal);
  }
  if (typeForm.typanalyze !== 0) {
    referenced.classId = 1255;
    referenced.objectId = typeForm.typanalyze;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs_normal);
  }
  if (typeForm.typsubscript !== 0) {
    referenced.classId = 1255;
    referenced.objectId = typeForm.typsubscript;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs_normal);
  }
  // Normal dependency from a domain to its base type.
  if (typeForm.typbasetype !== 0) {
    referenced.classId = 1247;
    referenced.objectId = typeForm.typbasetype;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs_normal);
  }
  // Normal dependency from a domain to its collation.  We know the default
  // collation is pinned, so don't bother recording it.
  if (typeForm.typcollation !== 0 && typeForm.typcollation !== DEFAULT_COLLATION_OID) {
    referenced.classId = 3456;
    referenced.objectId = typeForm.typcollation;
    referenced.objectSubId = 0;
    add_exact_object_address(referenced, addrs_normal);
  }
  record_object_address_dependencies(myself, addrs_normal, DEPENDENCY_NORMAL);
  free_object_addresses(addrs_normal);
  // Normal dependency on the default expression.
  if (defaultExpr) {
    recordDependencyOnExpr(myself, defaultExpr, null, DEPENDENCY_NORMAL);
  }
  // If the type is a rowtype for a relation, mark it as internally
  // dependent on the relation, *unless* it is a stand-alone composite type
  // relation. For the latter case, we have to reverse the dependency.
  //
  // In the former case, this allows the type to be auto-dropped when the
  // relation is, and not otherwise. And in the latter, of course we get the
  // opposite effect.
  if (typeForm.typrelid !== 0) {
    referenced.classId = 1259;
    referenced.objectId = typeForm.typrelid;
    referenced.objectSubId = 0;
    if (relationKind !== RELKIND_COMPOSITE_TYPE) {
      recordDependencyOn(myself, referenced, DEPENDENCY_INTERNAL);
    } else {
      recordDependencyOn(referenced, myself, DEPENDENCY_INTERNAL);
    }
  }
  // If the type is an implicitly-created array type, mark it as internally
  // dependent on the element type.  Otherwise, if it has an element type,
  // the dependency is a normal one.
  if (typeForm.typelem !== 0) {
    referenced.classId = 1247;
    referenced.objectId = typeForm.typelem;
    referenced.objectSubId = 0;
    recordDependencyOn(myself, referenced, (isImplicitArray ? DEPENDENCY_INTERNAL : DEPENDENCY_NORMAL) >>> 0);
  }
  // Note: you might expect that we should record an internal dependency of
  // a multirange on its range type here, by analogy with the cases above.
  // But instead, that is done by RangeCreate(), which also handles
  // recording of other range-type-specific dependencies.  That's pretty
  // bogus.  It's okay for now, because there are no cases where we need to
  // regenerate the dependencies of a range or multirange type.  But someday
  // we might need to move that logic here to allow such regeneration.
}

/**
 * RenameTypeInternal
 *   This renames a type, as well as any associated array type.
 *
 * Caller must have already checked privileges.
 *
 * Currently this is used for renaming table rowtypes and for
 * ALTER TYPE RENAME TO command.
 */
export function RenameTypeInternal(typeOid: Oid, newTypeName: Ptr, typeNamespace: Oid): void {
  let pg_type_desc: RelationData = null;
  let tuple: HeapTupleData = null;
  let typ: FormData_pg_type = null;
  let arrayOid: Oid = 0;
  let oldTypeOid: Oid = 0;
  pg_type_desc = table_open(TypeRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopy(TYPEOID, ObjectIdGetDatum(typeOid), 0, 0, 0);
  if (tuple === null) {
    throw elog(21, $c, 781, 'RenameTypeInternal')("cache lookup failed for type %u", typeOid);
  }
  typ = FormData_pg_type.of(GETSTRUCT(tuple));
  // We are not supposed to be changing schemas here
  arrayOid = typ.typarray;
  // Check for a conflicting type name.
  oldTypeOid = GetSysCacheOid(TYPENAMENSP, 1, CStringGetDatum(newTypeName), ObjectIdGetDatum(typeNamespace), 0, 0);
  // If there is one, see if it's an autogenerated array type, and if so
  // rename it out of the way.  (But we must skip that for a shell type
  // because moveArrayTypeName will do the wrong thing in that case.)
  // Otherwise, we can at least give a more friendly error than unique-index
  // violation.
  if (oldTypeOid !== 0) {
    if (get_typisdefined(oldTypeOid) && moveArrayTypeName(oldTypeOid, newTypeName, typeNamespace)) {
    } else {
      // successfully dodged the problem
      throw ereport(21, $c, 807, 'RenameTypeInternal')(errcode(290948), errmsg("type \"%s\" already exists", newTypeName));
    }
  }
  // OK, do the rename --- tuple is a copy, so OK to scribble on it
  namestrcpy(typ.typname, newTypeName);
  CatalogTupleUpdate(pg_type_desc, tuple.t_self, tuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(1247, typeOid, 0, 0, false);
  }
  heap_freetuple(tuple);
  table_close(pg_type_desc, RowExclusiveLock);
  // If the type has an array type, recurse to handle that.  But we don't
  // need to do anything more if we already renamed that array type above
  // (which would happen when, eg, renaming "foo" to "_foo").
  if (arrayOid !== 0 && arrayOid !== oldTypeOid) {
    const arrname: Ptr = makeArrayTypeName(newTypeName, typeNamespace);
    RenameTypeInternal(arrayOid, arrname, typeNamespace);
    pfree(arrname);
  }
}

/**
 * makeArrayTypeName
 *   - given a base type name, make an array type name for it
 *
 * the caller is responsible for pfreeing the result
 */
export function makeArrayTypeName(typeName: Ptr, typeNamespace: Oid): Ptr {
  let arr_name: Ptr = null;
  let pass: number = 0;
  // Per ancient Postgres tradition, array type names are made by prepending
  // an underscore to the base type name.  Much client code knows that
  // convention, so don't muck with it.  However, the tradition is less
  // clear about what to do in the corner cases where the resulting name is
  // too long or conflicts with an existing name.  Our current rules are (1)
  // truncate the base name on the right as needed, and (2) if there is a
  // conflict, append another underscore and some digits chosen to make it
  // unique.  This is similar to what ChooseRelationName() does.
  //
  // The actual name generation can be farmed out to makeObjectName() by
  // giving it an empty first name component.
  // First, try with no numeric suffix
  arr_name = makeObjectName($(""), typeName, null);
  const suffix = newBytes(64);
  for (;;) {
    if (!SearchSysCacheExists(TYPENAMENSP, CStringGetDatum(arr_name), ObjectIdGetDatum(typeNamespace), 0, 0)) {
      break;
    }
    // That attempt conflicted.  Prepare a new name with some digits.
    pfree(arr_name);
    pg_snprintf(suffix, 64, "%d", ++pass);
    arr_name = makeObjectName($(""), typeName, suffix);
  }
  return arr_name;
}

/**
 * moveArrayTypeName
 *   - try to reassign an array type name that the user wants to use.
 *
 * The given type name has been discovered to already exist (with the given
 * OID).  If it is an autogenerated array type, change the array type's name
 * to not conflict.  This allows the user to create type "foo" followed by
 * type "_foo" without problems.  (Of course, there are race conditions if
 * two backends try to create similarly-named types concurrently, but the
 * worst that can happen is an unnecessary failure --- anything we do here
 * will be rolled back if the type creation fails due to conflicting names.)
 *
 * Note that this must be called *before* calling makeArrayTypeName to
 * determine the new type's own array type name; else the latter will
 * certainly pick the same name.
 *
 * Returns true if successfully moved the type, false if not.
 *
 * We also return true if the given type is a shell type.  In this case
 * the type has not been renamed out of the way, but nonetheless it can
 * be expected that TypeCreate will succeed.  This behavior is convenient
 * for most callers --- those that need to distinguish the shell-type case
 * must do their own typisdefined test.
 */
export function moveArrayTypeName(typeOid: Oid, typeName: Ptr, typeNamespace: Oid): boolean {
  let elemOid: Oid = 0;
  let newname: Ptr = null;
  // We need do nothing if it's a shell type.
  if (!get_typisdefined(typeOid)) {
    return true;
  }
  // Can't change it if it's not an autogenerated array type.
  elemOid = get_element_type(typeOid);
  if (elemOid === 0 || get_array_type(elemOid) !== typeOid) {
    return false;
  }
  // OK, use makeArrayTypeName to pick an unused modification of the name.
  // Note that since makeArrayTypeName is an iterative process, this will
  // produce a name that it might have produced the first time, had the
  // conflicting type we are about to create already existed.
  newname = makeArrayTypeName(typeName, typeNamespace);
  // Apply the rename
  RenameTypeInternal(typeOid, newname, typeNamespace);
  // We must bump the command counter so that any subsequent use of
  // makeArrayTypeName sees what we just did and doesn't pick the same name.
  CommandCounterIncrement();
  pfree(newname);
  return true;
}

/**
 * makeMultirangeTypeName
 *   - given a range type name, make a multirange type name for it
 *
 * caller is responsible for pfreeing the result
 */
export function makeMultirangeTypeName(rangeTypeName: Ptr, typeNamespace: Oid): Ptr {
  let buf: Ptr = null;
  let rangestr: Ptr = null;
  // If the range type name contains "range" then change that to
  // "multirange". Otherwise add "_multirange" to the end.
  rangestr = strstr(rangeTypeName, $("range"));
  if (rangestr) {
    const prefix: Ptr = pnstrdup(rangeTypeName, rangestr.$o - rangeTypeName.$o);
    buf = psprintf("%s%s%s", prefix, "multi", rangestr);
  } else {
    buf = psprintf("%s_multirange", pnstrdup(rangeTypeName, NAMEDATALEN - 12));
  }
  // clip it at NAMEDATALEN-1 bytes
  buf.$m.i8[buf.$o + pg_mbcliplen(buf, strlen(buf) | 0, NAMEDATALEN - 1)] = 0 /* \x0 */;
  if (SearchSysCacheExists(TYPENAMENSP, CStringGetDatum(buf), ObjectIdGetDatum(typeNamespace), 0, 0)) {
    throw ereport(21, $c, 979, 'makeMultirangeTypeName')(errcode(290948), errmsg("type \"%s\" already exists", buf), errdetail("Failed while creating a multirange type for type \"%s\".", rangeTypeName), errhint("You can manually specify a multirange type name using the \"multirange_type_name\" attribute."));
  }
  return pstrdup(buf);
}
