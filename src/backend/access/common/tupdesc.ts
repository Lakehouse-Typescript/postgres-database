// tupdesc.c
//   POSTGRES tuple descriptor support code
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/common/tupdesc.c
//
// NOTES
//   some of the executor utility code such as "ExecTypeFromTL" should be
//   moved here.
import { IsCatalogRelationOid } from '../../catalog/catalog.ts';
import { stringToNode } from '../../nodes/read.ts';
import { datumCopy, datumIsEqual } from '../../utils/adt/datum.ts';
import { namestrcpy } from '../../utils/adt/name.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../../utils/cache/syscache.ts';
import { errhint_internal, errmsg_internal } from '../../utils/error/elog.ts';
import { pstrdup } from '../../utils/mmgr/mcxt.ts';
import { CurrentResourceOwner, ResourceOwnerEnlarge, ResourceOwnerForget, ResourceOwnerRemember } from '../../utils/resowner/resowner.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { InvalidCompressionMethod } from '../../../include/access/toast_compression.ts';
import { ATTNULLABLE_UNKNOWN, ATTNULLABLE_UNRESTRICTED, ATTNULLABLE_VALID, AttrDefault, CompactAttribute, ConstrCheck, TupleConstr, TupleDescData } from '../../../include/access/tupdesc.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { AttrMissing } from '../../../include/access/tupdesc_details.ts';
import { typalign_to_alignby } from '../../../include/access/tupmacs.inline.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { PG_INT16_MAX } from '../../../include/c.ts';
import { ATTRIBUTE_FIXED_PART_SIZE, FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import { ATTRIBUTE_GENERATED_VIRTUAL } from '../../../include/catalog/pg_attribute_d.ts';
import { DEFAULT_COLLATION_OID } from '../../../include/catalog/pg_collation_d.ts';
import { FormData_pg_type } from '../../../include/catalog/pg_type.ts';
import { BOOLOID, INT4OID, INT8OID, OIDOID, RECORDOID, TEXTARRAYOID, TEXTOID, TYPALIGN_CHAR, TYPALIGN_DOUBLE, TYPALIGN_INT, TYPSTORAGE_EXTENDED, TYPSTORAGE_PLAIN } from '../../../include/catalog/pg_type_d.ts';
import { TYPEOID } from '../../../include/catalog/syscache_ids.ts';
import { hash_combine } from '../../../include/common/hashfn.inline.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length } from '../../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { RELEASE_PRIO_TUPDESC_REFS, RESOURCE_RELEASE_AFTER_LOCKS, ResourceOwnerDesc } from '../../../include/utils/resowner.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, alignDown, allocObjs, allocOf, allocSome, asObj, copyAs, elemAt, fillAs, memcpy, memset, newArray, rawOf, samePtr, struct, toInt16, toInt8 } from '../../../runtime/c.ts';
import { DatumGetPointer, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { strcmp } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { hash_bytes_uint32 } from '../../../runtime/sums.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { ForFourState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';

export const TUPLEDESC_VERSION_MAGIC = 16022681574277504604n;

/**
 * Attribute versions, stored after the attribute arrays in the back branches.
 * versions[0] is the aggregate version, versions[1..natts] are the
 * per-attribute versions.  See "Version storage in tuple descriptors" in
 * src/backend/catalog/README.attver.md.
 */
export class TupleDescVersionData extends Struct {
  /** TUPLEDESC_VERSION_MAGIC */
  magic: bigint = 0n;
  versions: Arr<XLogRecPtr> = null;
  $copy(s: any): void { this.magic = s.magic; }
  $clear(): void { this.magic = 0n; }
  static at(p: TupleDescVersionData, i: number): TupleDescVersionData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["magic", 0, "u64", 0], ["versions", 8, "un64[]", -1]];
}

/** For error reports. */
const $c = 'tupdesc.c';

// ResourceOwner callbacks to hold tupledesc references
export const tupdesc_resowner_desc: ResourceOwnerDesc = struct(ResourceOwnerDesc, { name: $("tupdesc reference"), release_phase: RESOURCE_RELEASE_AFTER_LOCKS, release_priority: RELEASE_PRIO_TUPDESC_REFS, ReleaseResource: ResOwnerReleaseTupleDesc, DebugPrint: ResOwnerPrintTupleDesc });

/** Convenience wrappers over ResourceOwnerRemember/Forget */
export function ResourceOwnerRememberTupleDesc(owner: ResourceOwnerData, tupdesc: TupleDescData): void {
  ResourceOwnerRemember(owner, tupdesc ?? 0, tupdesc_resowner_desc);
}

export function ResourceOwnerForgetTupleDesc(owner: ResourceOwnerData, tupdesc: TupleDescData): void {
  ResourceOwnerForget(owner, tupdesc ?? 0, tupdesc_resowner_desc);
}

/**
 * populate_compact_attribute_internal
 *   Helper function for populate_compact_attribute()
 */
export function populate_compact_attribute_internal(src: FormData_pg_attribute, dst: CompactAttribute): void {
  dst.$zero();
  dst.attcacheoff = -1;
  dst.attlen = src.attlen;
  dst.attbyval = src.attbyval;
  dst.attispackable = src.attstorage !== TYPSTORAGE_PLAIN;
  dst.atthasmissing = src.atthasmissing;
  dst.attisdropped = src.attisdropped;
  dst.attgenerated = src.attgenerated !== 0 /* \x0 */;
  // Assign nullability status for this column.  Assuming that a constraint
  // exists, at this point we don't know if a not-null constraint is valid,
  // so we assign UNKNOWN unless the table is a catalog, in which case we
  // know it's valid.
  dst.attnullability = toInt8(!src.attnotnull ? ATTNULLABLE_UNRESTRICTED : IsCatalogRelationOid(src.attrelid) ? ATTNULLABLE_VALID : ATTNULLABLE_UNKNOWN);
  // Compute numeric alignment requirement, too
  dst.attalignby = typalign_to_alignby(src.attalign);
}

/**
 * populate_compact_attribute
 *   Fill in the corresponding CompactAttribute element from the
 *   Form_pg_attribute for the given attribute number.  This must be called
 *   whenever a change is made to a Form_pg_attribute in the TupleDesc.
 */
export function populate_compact_attribute(tupdesc: TupleDescData, attnum: number): void {
  const src: FormData_pg_attribute = TupleDescAttr(tupdesc, attnum);
  let dst: CompactAttribute = null;
  // Don't use TupleDescCompactAttr to prevent infinite recursion in assert
  // builds.
  dst = tupdesc.compact_attrs[attnum];
  populate_compact_attribute_internal(src, dst);
  tupdesc.forms = 0;
  tupdesc.writer$ = null;
}

/**
 * verify_compact_attribute
 *   In Assert enabled builds, we verify that the CompactAttribute is
 *   populated correctly.  This helps find bugs in places such as ALTER
 *   TABLE where code makes changes to the FormData_pg_attribute but
 *   forgets to call populate_compact_attribute().
 *
 * This is used in TupleDescCompactAttr(), but declared here to allow access
 * to populate_compact_attribute_internal().
 */
export function verify_compact_attribute(tupdesc: TupleDescData, attnum: number): void {

}

// Attribute versions, stored after the attribute arrays in the back branches.
// versions[0] is the aggregate version, versions[1..natts] are the
// per-attribute versions.  See "Version storage in tuple descriptors" in
// src/backend/catalog/README.attver.md.

// TUPLEDESC_VERSION_MAGIC

/** size of the version storage for a descriptor with natts attributes */
export function TupleDescVersionDataSize(natts: number): number {
  return 8 /* versions */ + 8 * (natts + 1);
}

export function TupleDescGetVersionData(tupdesc: TupleDescData): TupleDescVersionData {
  const have: TupleDescVersionData = (tupdesc as any).$versions;
  if (have) {
    return have;
  }
  const vdata = new TupleDescVersionData();
  vdata.versions = newArray(tupdesc.natts + 1, 0);
  (tupdesc as any).$versions = vdata;
  return vdata;
}

/**
 * Address of the attribute version array.  A descriptor not allocated by
 * CreateTemplateTupleDesc() doesn't have one, which the magic number
 * detects.
 */
export function TupleDescVersionArray(tupdesc: TupleDescData): Arr<XLogRecPtr> {
  const vdata: TupleDescVersionData = TupleDescGetVersionData(tupdesc);
  if (vdata.magic !== 0xde5c00000001de5cn) {
    throw elog(21, $c, 200, 'TupleDescVersionArray')("tuple descriptor for type %u lacks attribute versions", tupdesc.tdtypeid);
  }
  return vdata.versions;
}

/**
 * CreateTemplateTupleDesc
 *   This function allocates an empty tuple descriptor structure.
 *
 * Tuple type ID information is initially set for an anonymous record type;
 * caller can overwrite this if needed.
 */
export function CreateTemplateTupleDesc(natts: number): TupleDescData {
  let desc: TupleDescData = null;
  let vdata: TupleDescVersionData = null;
  let sz: number = 0;
  // sanity checks
  // Allocate enough memory for the tuple descriptor, the CompactAttribute
  // array and also an array of FormData_pg_attribute.
  //
  // Note: the FormData_pg_attribute array stride is
  // sizeof(FormData_pg_attribute), since we declare the array elements as
  // FormData_pg_attribute for notational convenience.  However, we only
  // guarantee that the first ATTRIBUTE_FIXED_PART_SIZE bytes of each entry
  // are valid; most code that copies tupdesc entries around copies just
  // that much.  In principle that could be less due to trailing padding,
  // although with the current definition of pg_attribute there probably
  // isn't any padding.
  sz = 32 /* compact_attrs */ + natts * CompactAttribute.$size + natts * FormData_pg_attribute.$size;
  // Storage for TupleDescVersionData
  sz = alignDown(sz + 7, 8) + TupleDescVersionDataSize(natts);
  desc = allocOf(TupleDescData, 32 /* compact_attrs */ + natts * CompactAttribute.$size);
  desc.$rawSize = sz;
  // Initialize other fields of the tupdesc.
  desc.natts = natts;
  desc.constr = null;
  desc.tdtypeid = RECORDOID;
  desc.tdtypmod = -1;
  desc.tdrefcount = -1; // assume not reference-counted
  // Zero-initialize the per-attribute and aggregate versions. RECORD
  // descriptors aren't versioned, and we don't know if this is going to be
  // used for something else, so we have to zero it here.
  vdata = TupleDescGetVersionData(desc);
  fillAs(vdata, "obj", 0, TupleDescVersionDataSize(natts));
  vdata.magic = TUPLEDESC_VERSION_MAGIC;
  // This will be set to the correct value by TupleDescFinalize()
  desc.firstNonCachedOffsetAttr = -1;
  desc.firstNonGuaranteedAttr = -1;
  return desc;
}

/**
 * CreateTupleDesc
 *   This function allocates a new TupleDesc by copying a given
 *   Form_pg_attribute array.
 *
 * Tuple type ID information is initially set for an anonymous record type;
 * caller can overwrite this if needed.
 */
export function CreateTupleDesc(natts: number, attrs: Arr<FormData_pg_attribute>): TupleDescData {
  let desc: TupleDescData = null;
  let i: number = 0;
  desc = CreateTemplateTupleDesc(natts);
  for (i = 0; i < natts; ++i) {
    memcpy(TupleDescAttr(desc, i), attrs[i], ATTRIBUTE_FIXED_PART_SIZE);
    populate_compact_attribute(desc, i);
  }
  TupleDescFinalize(desc);
  return desc;
}

/**
 * CopyTupleDescVersions
 *   Copy the attribute versions from src into dst.
 *
 * dst may have fewer attributes than src (a truncated copy), in which case
 * the aggregate version becomes that of dst's last attribute, preserving the
 * invariant that the aggregate is the last attribute's version.
 */
export function CopyTupleDescVersions(dst: TupleDescData, src: TupleDescData): void {
  if (dst.natts === 0) {
    TupleDescSetVersion(dst, InvalidXLogRecPtr);
    return;
  }
  for (let i: number = 1; i <= dst.natts; i++) {
    TupleDescSetAttrVersion(dst, toInt16(i), TupleDescGetAttrVersion(src, toInt16(i)));
  }
  TupleDescSetVersion(dst, TupleDescGetAttrVersion(src, toInt16(dst.natts)));
}

/**
 * CreateTupleDescCopy
 *   This function creates a new TupleDesc by copying from an existing
 *   TupleDesc.
 *
 * !!! Constraints and defaults are not copied !!!
 */
export function CreateTupleDescCopy(tupdesc: TupleDescData): TupleDescData {
  let desc: TupleDescData = null;
  let i: number = 0;
  desc = CreateTemplateTupleDesc(tupdesc.natts);
  // Flat-copy the attribute array (unless there are no attributes)
  if (desc.natts > 0) {
    memcpy(TupleDescAttr(desc, 0), TupleDescAttr(tupdesc, 0), desc.natts * FormData_pg_attribute.$size);
  }
  // Since we're not copying constraints and defaults, clear fields
  // associated with them.
  for (i = 0; i < desc.natts; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(desc, i);
    att.attnotnull = false;
    att.atthasdef = false;
    att.atthasmissing = false;
    att.attidentity = 0 /* \x0 */;
    att.attgenerated = 0 /* \x0 */;
    populate_compact_attribute(desc, i);
  }
  // We can copy the tuple type identification, too
  desc.tdtypeid = tupdesc.tdtypeid;
  desc.tdtypmod = tupdesc.tdtypmod;
  if (tupdesc.tdtypeid !== RECORDOID) {
    CopyTupleDescVersions(desc, tupdesc);
  }
  TupleDescFinalize(desc);
  return desc;
}

/**
 * CreateTupleDescTruncatedCopy
 *   This function creates a new TupleDesc with only the first 'natts'
 *   attributes from an existing TupleDesc
 *
 * !!! Constraints and defaults are not copied !!!
 */
export function CreateTupleDescTruncatedCopy(tupdesc: TupleDescData, natts: number): TupleDescData {
  let desc: TupleDescData = null;
  let i: number = 0;
  desc = CreateTemplateTupleDesc(natts);
  // Flat-copy the attribute array (unless there are no attributes)
  if (desc.natts > 0) {
    memcpy(TupleDescAttr(desc, 0), TupleDescAttr(tupdesc, 0), desc.natts * FormData_pg_attribute.$size);
  }
  // Since we're not copying constraints and defaults, clear fields
  // associated with them.
  for (i = 0; i < desc.natts; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(desc, i);
    att.attnotnull = false;
    att.atthasdef = false;
    att.atthasmissing = false;
    att.attidentity = 0 /* \x0 */;
    att.attgenerated = 0 /* \x0 */;
    populate_compact_attribute(desc, i);
  }
  // We can copy the tuple type identification, too
  desc.tdtypeid = tupdesc.tdtypeid;
  desc.tdtypmod = tupdesc.tdtypmod;
  if (tupdesc.tdtypeid !== RECORDOID) {
    CopyTupleDescVersions(desc, tupdesc);
  }
  TupleDescFinalize(desc);
  return desc;
}

/**
 * CreateTupleDescCopyConstr
 *   This function creates a new TupleDesc by copying from an existing
 *   TupleDesc (including its constraints and defaults).
 */
export function CreateTupleDescCopyConstr(tupdesc: TupleDescData): TupleDescData {
  let desc: TupleDescData = null;
  const constr: TupleConstr = tupdesc.constr;
  let i: number = 0;
  desc = CreateTemplateTupleDesc(tupdesc.natts);
  // Flat-copy the attribute array (unless there are no attributes)
  if (desc.natts > 0) {
    memcpy(TupleDescAttr(desc, 0), TupleDescAttr(tupdesc, 0), desc.natts * FormData_pg_attribute.$size);
  }
  for (i = 0; i < desc.natts; i++) {
    populate_compact_attribute(desc, i);
    TupleDescCompactAttr(desc, i).attnullability = TupleDescCompactAttr(tupdesc, i).attnullability;
  }
  // Copy the TupleConstr data structure, if any
  if (constr) {
    const cpy: TupleConstr = new TupleConstr();
    cpy.has_not_null = constr.has_not_null;
    cpy.has_generated_stored = constr.has_generated_stored;
    cpy.has_generated_virtual = constr.has_generated_virtual;
    if ((cpy.num_defval = constr.num_defval) > 0) {
      cpy.defval = allocObjs(AttrDefault, cpy.num_defval);
      copyAs(cpy.defval, "obj", constr.defval, "obj", cpy.num_defval * AttrDefault.$size);
      for (i = cpy.num_defval - 1; i >= 0; i--) {
        AttrDefault.at(cpy.defval, i).adbin = pstrdup(AttrDefault.at(constr.defval, i).adbin);
      }
    }
    if (constr.missing) {
      cpy.missing = allocObjs(AttrMissing, tupdesc.natts);
      copyAs(cpy.missing, "obj", constr.missing, "obj", tupdesc.natts * AttrMissing.$size);
      for (i = tupdesc.natts - 1; i >= 0; i--) {
        if (AttrMissing.at(constr.missing, i).am_present) {
          const attr: CompactAttribute = TupleDescCompactAttr(tupdesc, i);
          AttrMissing.at(cpy.missing, i).am_value = datumCopy(AttrMissing.at(constr.missing, i).am_value, attr.attbyval, attr.attlen);
        }
      }
    }
    if ((cpy.num_check = constr.num_check) > 0) {
      cpy.check = allocObjs(ConstrCheck, cpy.num_check);
      copyAs(cpy.check, "obj", constr.check, "obj", cpy.num_check * ConstrCheck.$size);
      for (i = cpy.num_check - 1; i >= 0; i--) {
        ConstrCheck.at(cpy.check, i).ccname = pstrdup(ConstrCheck.at(constr.check, i).ccname);
        ConstrCheck.at(cpy.check, i).ccbin = pstrdup(ConstrCheck.at(constr.check, i).ccbin);
        ConstrCheck.at(cpy.check, i).ccenforced = ConstrCheck.at(constr.check, i).ccenforced;
        ConstrCheck.at(cpy.check, i).ccvalid = ConstrCheck.at(constr.check, i).ccvalid;
        ConstrCheck.at(cpy.check, i).ccnoinherit = ConstrCheck.at(constr.check, i).ccnoinherit;
      }
    }
    desc.constr = cpy;
  }
  // We can copy the tuple type identification, too
  desc.tdtypeid = tupdesc.tdtypeid;
  desc.tdtypmod = tupdesc.tdtypmod;
  if (tupdesc.tdtypeid !== RECORDOID) {
    CopyTupleDescVersions(desc, tupdesc);
  }
  TupleDescFinalize(desc);
  return desc;
}

/**
 * TupleDescCopySize
 *   Return the number of bytes TupleDescCopySized() needs to copy src.
 *
 * In the back branches this includes the attribute version storage, so that
 * the copy is laid out like a descriptor allocated by
 * CreateTemplateTupleDesc().
 */
export function TupleDescCopySize(src: TupleDescData): number {
  return alignDown(32 /* compact_attrs */ + src.natts * CompactAttribute.$size + src.natts * FormData_pg_attribute.$size + 7, 8) + TupleDescVersionDataSize(src.natts);
}

/**
 * Implementation of TupleDescCopy() and TupleDescCopySized(): flat-copy the
 * header and attribute arrays of src into dst.
 */
export function TupleDescCopyInternal(dst: TupleDescData, src: TupleDescData): void {
  copyAs(dst, "obj", src, "obj", 32 /* compact_attrs */ + src.natts * CompactAttribute.$size + src.natts * FormData_pg_attribute.$size);
  // Since we're not copying constraints and defaults, clear fields
  // associated with them.
  for (let i: number = 0; i < dst.natts; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(dst, i);
    att.attnotnull = false;
    att.atthasdef = false;
    att.atthasmissing = false;
    att.attidentity = 0 /* \x0 */;
    att.attgenerated = 0 /* \x0 */;
    populate_compact_attribute(dst, i);
  }
  dst.constr = null;
  // Also, assume the destination is not to be ref-counted.  (Copying the
  // source's refcount would be wrong in any case.)
  dst.tdrefcount = -1;
  TupleDescFinalize(dst);
}

/**
 * TupleDescCopySized
 *   Copy a tuple descriptor into caller-supplied memory of dstsize bytes.
 *   The memory may be shared memory mapped at any address, and must
 *   be sufficient to hold TupleDescCopySize(src) bytes.
 *
 * !!! Constraints and defaults are not copied !!!
 */
export function TupleDescCopySized(dst: TupleDescData, dstsize: number, src: TupleDescData): void {
  const sz: number = TupleDescCopySize(src);
  let tvdata: TupleDescVersionData = null;
  if (dstsize < sz) {
    throw elog(21, $c, 582, 'TupleDescCopySized')("insufficient space to copy tuple descriptor: %zu bytes, need %zu", dstsize, sz);
  }
  // Flat-copy the header and attribute arrays
  TupleDescCopyInternal(dst, src);
  // Fill in the version storage.  A !RECORDOID source has to have version
  // storage, copy it.  RECORDOID descriptors aren't versioned, and the
  // source could theoretically be a copy made with TupleDescCopy(), lacking
  // the version storage; don't read it and initialize it as
  // CreateTemplateTupleDesc() does.
  tvdata = TupleDescGetVersionData(dst);
  if (src.tdtypeid !== RECORDOID) {
    // verifies that the source has a valid array
    TupleDescVersionArray(src);
    copyAs(tvdata, "obj", TupleDescGetVersionData(src), "obj", TupleDescVersionDataSize(src.natts));
  } else {
    fillAs(tvdata, "obj", 0, TupleDescVersionDataSize(src.natts));
    tvdata.magic = TUPLEDESC_VERSION_MAGIC;
  }
}

/**
 * TupleDescCopy
 *   Copy a tuple descriptor into caller-supplied memory.
 *   The memory may be shared memory mapped at any address, and must
 *   be sufficient to hold TupleDescSize(src) bytes.
 *
 *   Only supports RECORDOID tupledescs, see TupleDescCopySized() for a
 *   version without that restriction.
 *
 * !!! Constraints and defaults are not copied !!!
 */
export function TupleDescCopy(dst: TupleDescData, src: TupleDescData): void {
  // See "Version storage in tuple descriptors" in
  // src/backend/catalog/README.attver.md
  if (src.tdtypeid !== RECORDOID) {
    throw ereport(21, $c, 629, 'TupleDescCopy')(errmsg_internal("TupleDescCopy() only supports RECORDOID tupledescs"), errhint_internal("Use TupleDescCopySized() instead."));
  }
  // Flat-copy the header and attribute arrays
  TupleDescCopyInternal(dst, src);
}

/**
 * TupleDescCopyEntry
 *   This function copies a single attribute structure from one tuple
 *   descriptor to another.
 *
 * !!! Constraints and defaults are not copied !!!
 *
 * The caller must take care of calling TupleDescFinalize() on 'dst' once all
 * TupleDesc changes have been made.
 */
export function TupleDescCopyEntry(dst: TupleDescData, dstAttno: AttrNumber, src: TupleDescData, srcAttno: AttrNumber): void {
  const dstAtt: FormData_pg_attribute = TupleDescAttr(dst, dstAttno - 1);
  const srcAtt: FormData_pg_attribute = TupleDescAttr(src, srcAttno - 1);
  // sanity checks
  memcpy(dstAtt, srcAtt, ATTRIBUTE_FIXED_PART_SIZE);
  dstAtt.attnum = dstAttno;
  // since we're not copying constraints or defaults, clear these
  dstAtt.attnotnull = false;
  dstAtt.atthasdef = false;
  dstAtt.atthasmissing = false;
  dstAtt.attidentity = 0 /* \x0 */;
  dstAtt.attgenerated = 0 /* \x0 */;
  populate_compact_attribute(dst, dstAttno - 1);
}

/**
 * TupleDescFinalize
 *   Finalize the given TupleDesc.  This must be called after the
 *   attributes arrays have been populated or adjusted by any code.
 *
 * Must be called after populate_compact_attribute() and before
 * BlessTupleDesc().
 */
export function TupleDescFinalize(tupdesc: TupleDescData): void {
  let firstNonCachedOffsetAttr: number = 0;
  let firstNonGuaranteedAttr: number = tupdesc.natts;
  let off: number = 0;
  for (let i: number = 0; i < tupdesc.natts; i++) {
    const cattr: CompactAttribute = TupleDescCompactAttr(tupdesc, i);
    const attr: FormData_pg_attribute = TupleDescAttr(tupdesc, i);
    // Find the highest attnum which is guaranteed to exist in all tuples
    // in the table.  We currently only pay attention to byval attributes
    // to allow additional optimizations during tuple deformation.
    if (firstNonGuaranteedAttr === tupdesc.natts && (cattr.attnullability !== ATTNULLABLE_VALID || !cattr.attbyval || cattr.atthasmissing || cattr.attisdropped || cattr.attlen <= 0 || attr.attgenerated === ATTRIBUTE_GENERATED_VIRTUAL)) {
      firstNonGuaranteedAttr = i;
    }
    // Don't cache offsets beyond fixed-width attributes.  Virtual
    // generated attributes are stored as NULLs in the tuple, so we don't
    // cache offsets beyond these.
    if (cattr.attlen <= 0 || attr.attgenerated === ATTRIBUTE_GENERATED_VIRTUAL) {
      break;
    }
    off = alignDown(off + (cattr.attalignby - 1), cattr.attalignby) | 0;
    // attcacheoff is an int16, so don't try to cache any offsets larger
    // than will fit in that type.  Any attributes which are offset more
    // than 2^15 are likely due to variable-length attributes.  Since we
    // don't cache offsets for or beyond variable-length attributes, using
    // an int16 rather than an int32 here is unlikely to cost us anything.
    if (off > PG_INT16_MAX) {
      break;
    }
    cattr.attcacheoff = toInt16(off);
    off += cattr.attlen;
    firstNonCachedOffsetAttr = i + 1;
  }
  tupdesc.firstNonCachedOffsetAttr = firstNonCachedOffsetAttr;
  tupdesc.firstNonGuaranteedAttr = firstNonGuaranteedAttr;
}

/** Free a TupleDesc including all substructure */
export function FreeTupleDesc(tupdesc: TupleDescData): void {
  let i: number = 0;
  // Possibly this should assert tdrefcount == 0, to disallow explicit
  // freeing of un-refcounted tupdescs?
  if (tupdesc.constr) {
    if (tupdesc.constr.num_defval > 0) {
      const attrdef: AttrDefault = tupdesc.constr.defval;
      for (i = tupdesc.constr.num_defval - 1; i >= 0; i--) {
        pfree(AttrDefault.at(attrdef, i).adbin);
      }
      pfree(attrdef);
    }
    if (tupdesc.constr.missing) {
      const attrmiss: AttrMissing = tupdesc.constr.missing;
      for (i = tupdesc.natts - 1; i >= 0; i--) {
        if (AttrMissing.at(attrmiss, i).am_present && !TupleDescAttr(tupdesc, i).attbyval) {
          pfree(DatumGetPointer(AttrMissing.at(attrmiss, i).am_value));
        }
      }
      pfree(attrmiss);
    }
    if (tupdesc.constr.num_check > 0) {
      const check: ConstrCheck = tupdesc.constr.check;
      for (i = tupdesc.constr.num_check - 1; i >= 0; i--) {
        pfree(ConstrCheck.at(check, i).ccname);
        pfree(ConstrCheck.at(check, i).ccbin);
      }
      pfree(check);
    }
    pfree(tupdesc.constr);
  }
  pfree(tupdesc);
}

/**
 * Increment the reference count of a tupdesc, and log the reference in
 * CurrentResourceOwner.
 *
 * Do not apply this to tupdescs that are not being refcounted.  (Use the
 * macro PinTupleDesc for tupdescs of uncertain status.)
 */
export function IncrTupleDescRefCount(tupdesc: TupleDescData): void {
  ResourceOwnerEnlarge(CurrentResourceOwner);
  tupdesc.tdrefcount++;
  ResourceOwnerRememberTupleDesc(CurrentResourceOwner, tupdesc);
}

/**
 * Decrement the reference count of a tupdesc, remove the corresponding
 * reference from CurrentResourceOwner, and free the tupdesc if no more
 * references remain.
 *
 * Do not apply this to tupdescs that are not being refcounted.  (Use the
 * macro ReleaseTupleDesc for tupdescs of uncertain status.)
 */
export function DecrTupleDescRefCount(tupdesc: TupleDescData): void {
  ResourceOwnerForgetTupleDesc(CurrentResourceOwner, tupdesc);
  if (--tupdesc.tdrefcount === 0) {
    FreeTupleDesc(tupdesc);
  }
}

export function TupleDescGetVersion(tupdesc: TupleDescData): XLogRecPtr {
  // RECORDOID descriptors are often created by copying the descriptor of a
  // named composite type and relabeling the copy. The versions of the named
  // type remain in the copy, but don't apply to it.
  //
  // Also, RECORDOID descriptors might have been allocated via
  // TupleDescSize() + TupleDescCopy(). We don't have the extra allocated
  // memory in that case, so we'd better not access it.
  if (tupdesc.tdtypeid === RECORDOID) {
    return InvalidXLogRecPtr;
  }
  return TupleDescVersionArray(tupdesc)[0];
}

export function TupleDescSetVersion(tupdesc: TupleDescData, version: XLogRecPtr): void {
  TupleDescVersionArray(tupdesc)[0] = version;
}

export function TupleDescGetAttrVersion(tupdesc: TupleDescData, attnum: AttrNumber): XLogRecPtr {
  // see TupleDescGetVersion()
  if (tupdesc.tdtypeid === RECORDOID) {
    return InvalidXLogRecPtr;
  }
  return TupleDescVersionArray(tupdesc)[attnum];
}

export function TupleDescSetAttrVersion(tupdesc: TupleDescData, attnum: AttrNumber, version: XLogRecPtr): void {
  TupleDescVersionArray(tupdesc)[attnum] = version;
}

/** Compare two TupleDesc structures for logical equality */
export function equalTupleDescs(tupdesc1: TupleDescData, tupdesc2: TupleDescData): boolean {
  let i: number = 0;
  let n: number = 0;
  if (tupdesc1.natts !== tupdesc2.natts) {
    return false;
  }
  if (tupdesc1.tdtypeid !== tupdesc2.tdtypeid) {
    return false;
  }
  // Need to take the version into account, otherwise
  // RelationRebuildRelation() will consider two tupledescs that differ just
  // by version equal and not swap them.
  if (TupleDescGetVersion(tupdesc1) !== TupleDescGetVersion(tupdesc2)) {
    return false;
  }
  // tdtypmod and tdrefcount are not checked
  for (i = 0; i < tupdesc1.natts; i++) {
    const attr1: FormData_pg_attribute = TupleDescAttr(tupdesc1, i);
    const attr2: FormData_pg_attribute = TupleDescAttr(tupdesc2, i);
    // We do not need to check every single field here: we can disregard
    // attrelid and attnum (which were used to place the row in the attrs
    // array in the first place).  It might look like we could dispense
    // with checking attlen/attbyval/attalign, since these are derived
    // from atttypid; but in the case of dropped columns we must check
    // them (since atttypid will be zero for all dropped columns) and in
    // general it seems safer to check them always.
    //
    // We intentionally ignore atthasmissing, since that's not very
    // relevant in tupdescs, which lack the attmissingval field.
    if (strcmp(attr1.attname.data, attr2.attname.data) !== 0) {
      return false;
    }
    if (attr1.atttypid !== attr2.atttypid) {
      return false;
    }
    if (attr1.attlen !== attr2.attlen) {
      return false;
    }
    if (attr1.attndims !== attr2.attndims) {
      return false;
    }
    if (attr1.atttypmod !== attr2.atttypmod) {
      return false;
    }
    if (attr1.attbyval !== attr2.attbyval) {
      return false;
    }
    if (attr1.attalign !== attr2.attalign) {
      return false;
    }
    if (attr1.attstorage !== attr2.attstorage) {
      return false;
    }
    if (attr1.attcompression !== attr2.attcompression) {
      return false;
    }
    if (attr1.attnotnull !== attr2.attnotnull) {
      return false;
    }
    // When the column has a not-null constraint, we also need to consider
    // its validity aspect, which only manifests in CompactAttribute->
    // attnullability, so verify that.
    if (attr1.attnotnull) {
      const cattr1: CompactAttribute = TupleDescCompactAttr(tupdesc1, i);
      const cattr2: CompactAttribute = TupleDescCompactAttr(tupdesc2, i);
      if (cattr1.attnullability !== cattr2.attnullability) {
        return false;
      }
    }
    if (attr1.atthasdef !== attr2.atthasdef) {
      return false;
    }
    if (attr1.attidentity !== attr2.attidentity) {
      return false;
    }
    if (attr1.attgenerated !== attr2.attgenerated) {
      return false;
    }
    if (attr1.attisdropped !== attr2.attisdropped) {
      return false;
    }
    if (attr1.attislocal !== attr2.attislocal) {
      return false;
    }
    if (attr1.attinhcount !== attr2.attinhcount) {
      return false;
    }
    if (attr1.attcollation !== attr2.attcollation) {
      return false;
    }
    // variable-length fields are not even present...
  }
  if (tupdesc1.constr !== null) {
    const constr1: TupleConstr = tupdesc1.constr;
    const constr2: TupleConstr = tupdesc2.constr;
    if (constr2 === null) {
      return false;
    }
    if (constr1.has_not_null !== constr2.has_not_null) {
      return false;
    }
    if (constr1.has_generated_stored !== constr2.has_generated_stored) {
      return false;
    }
    if (constr1.has_generated_virtual !== constr2.has_generated_virtual) {
      return false;
    }
    n = constr1.num_defval;
    if (n !== constr2.num_defval) {
      return false;
    }
    // We assume here that both AttrDefault arrays are in adnum order
    for (i = 0; i < n; i++) {
      const defval1: AttrDefault = AttrDefault.at(constr1.defval, i);
      const defval2: AttrDefault = AttrDefault.at(constr2.defval, i);
      if (defval1.adnum !== defval2.adnum) {
        return false;
      }
      if (strcmp(defval1.adbin, defval2.adbin) !== 0) {
        return false;
      }
    }
    if (constr1.missing) {
      if (constr2.missing === null) {
        return false;
      }
      for (i = 0; i < tupdesc1.natts; i++) {
        const missval1: AttrMissing = AttrMissing.at(constr1.missing, i);
        const missval2: AttrMissing = AttrMissing.at(constr2.missing, i);
        if (missval1.am_present !== missval2.am_present) {
          return false;
        }
        if (missval1.am_present) {
          const missatt1: CompactAttribute = TupleDescCompactAttr(tupdesc1, i);
          if (!datumIsEqual(missval1.am_value, missval2.am_value, missatt1.attbyval, missatt1.attlen)) {
            return false;
          }
        }
      }
    } else if (constr2.missing) {
      return false;
    }
    n = constr1.num_check;
    if (n !== constr2.num_check) {
      return false;
    }
    // Similarly, we rely here on the ConstrCheck entries being sorted by
    // name.  If there are duplicate names, the outcome of the comparison
    // is uncertain, but that should not happen.
    for (i = 0; i < n; i++) {
      const check1: ConstrCheck = ConstrCheck.at(constr1.check, i);
      const check2: ConstrCheck = ConstrCheck.at(constr2.check, i);
      if (!(strcmp(check1.ccname, check2.ccname) === 0 && strcmp(check1.ccbin, check2.ccbin) === 0 && check1.ccenforced === check2.ccenforced && check1.ccvalid === check2.ccvalid && check1.ccnoinherit === check2.ccnoinherit)) {
        return false;
      }
    }
  } else if (tupdesc2.constr !== null) {
    return false;
  }
  return true;
}

/**
 * equalRowTypes
 *
 * This determines whether two tuple descriptors have equal row types.  This
 * only checks those fields in pg_attribute that are applicable for row types,
 * while ignoring those fields that define the physical row storage or those
 * that define table column metadata.
 *
 * Specifically, this checks:
 *
 * - same number of attributes
 * - same composite type ID (but could both be zero)
 * - corresponding attributes (in order) have same the name, type, typmod,
 *   collation
 * - corresponding dropped attributes have the same width and alignment
 *   (needed because no other test reliably detects pairs of dropped
 *   attributes whose types would otherwise make tuple deformation unsafe)
 * - the versions of the descriptors
 *
 * This is used to check whether two record types are compatible, whether
 * function return row types are the same, and other similar situations.
 *
 * (XXX There was some discussion whether attndims should be checked here, but
 * for now it has been decided not to.)
 *
 * Note: We deliberately do not check the tdtypmod field.  This allows
 * typcache.c to use this routine to see if a cached record type matches a
 * requested type.
 */
export function equalRowTypes(tupdesc1: TupleDescData, tupdesc2: TupleDescData): boolean {
  if (tupdesc1.natts !== tupdesc2.natts) {
    return false;
  }
  if (tupdesc1.tdtypeid !== tupdesc2.tdtypeid) {
    return false;
  }
  // For !RECORDOID style descriptors, check that the versions match. That's
  // important, as several callers assume that they can continue to use the
  // old descriptor if this function returns true - which in turn can
  // trigger errors about version mismatches. Note that this does not make
  // this function much more aggressive, even without this check we'd return
  // false for descriptors of two tables with equivalent schemas, due to the
  // tdtypeid check above.
  //
  // We explicitly do *not* perform this check in the RECORDOID case (see
  // also function comment): For one, the version is not normally set for
  // RECORDOID descriptors, for another, these are transient types, so it's
  // normal to transfer data between semantically equivalent, but separately
  // instantiated descriptors.
  if (tupdesc1.tdtypeid !== RECORDOID && TupleDescGetVersion(tupdesc1) !== TupleDescGetVersion(tupdesc2)) {
    return false;
  }
  for (let i: number = 0; i < tupdesc1.natts; i++) {
    const attr1: FormData_pg_attribute = TupleDescAttr(tupdesc1, i);
    const attr2: FormData_pg_attribute = TupleDescAttr(tupdesc2, i);
    if (strcmp(attr1.attname.data, attr2.attname.data) !== 0) {
      return false;
    }
    if (attr1.atttypid !== attr2.atttypid) {
      return false;
    }
    if (attr1.atttypmod !== attr2.atttypmod) {
      return false;
    }
    if (attr1.attcollation !== attr2.attcollation) {
      return false;
    }
    // Record types derived from tables could have dropped fields.
    if (attr1.attisdropped !== attr2.attisdropped) {
      return false;
    }
    // Dropped fields could have incompatible lengths/alignments (can't
    // rely on atttypid for this)
    if (attr1.attisdropped) {
      if (attr1.attlen !== attr2.attlen) {
        return false;
      }
      if (attr1.attalign !== attr2.attalign) {
        return false;
      }
    }
  }
  return true;
}

/**
 * hashRowType
 *
 * If two tuple descriptors would be considered equal by equalRowTypes()
 * then their hash value will be equal according to this function.
 */
export function hashRowType(desc: TupleDescData): number {
  let s: number = 0;
  let i: number = 0;
  s = hash_combine(0, hash_bytes_uint32(desc.natts >>> 0));
  s = hash_combine(s, hash_bytes_uint32(desc.tdtypeid));
  for (i = 0; i < desc.natts; ++i) {
    s = hash_combine(s, hash_bytes_uint32(TupleDescAttr(desc, i).atttypid));
  }
  return s;
}

/**
 * TupleDescInitEntry
 *   This function initializes a single attribute structure in
 *   a previously allocated tuple descriptor.
 *
 * If attributeName is NULL, the attname field is set to an empty string
 * (this is for cases where we don't know or need a name for the field).
 * Also, some callers use this function to change the datatype-related fields
 * in an existing tupdesc; they pass attributeName = NameStr(att->attname)
 * to indicate that the attname field shouldn't be modified.
 *
 * Note that attcollation is set to the default for the specified datatype.
 * If a nondefault collation is needed, insert it afterwards using
 * TupleDescInitEntryCollation.
 */
export function TupleDescInitEntry(desc: TupleDescData, attributeNumber: AttrNumber, attributeName: Ptr, oidtypeid: Oid, typmod: number, attdim: number): void {
  let tuple: HeapTupleData = null;
  let typeForm: FormData_pg_type = null;
  let att: FormData_pg_attribute = null;
  // sanity checks
  // initialize the attribute fields
  att = TupleDescAttr(desc, attributeNumber - 1);
  att.attrelid = 0; // dummy value
  // Note: attributeName can be NULL, because the planner doesn't always
  // fill in valid resname values in targetlists, particularly for resjunk
  // attributes. Also, do nothing if caller wants to re-use the old attname.
  if (attributeName === null) {
    memset(att.attname.data, 0, 64);
  } else if (!samePtr(attributeName, att.attname.data)) {
    namestrcpy(att.attname, attributeName);
  }
  att.atttypmod = typmod;
  att.attnum = attributeNumber;
  att.attndims = toInt16(attdim);
  att.attnotnull = false;
  att.atthasdef = false;
  att.atthasmissing = false;
  att.attidentity = 0 /* \x0 */;
  att.attgenerated = 0 /* \x0 */;
  att.attisdropped = false;
  att.attislocal = true;
  att.attinhcount = 0;
  // variable-length fields are not present in tupledescs
  tuple = SearchSysCache1(TYPEOID, ObjectIdGetDatum(oidtypeid));
  if (tuple === null) {
    throw elog(21, $c, 1225, 'TupleDescInitEntry')("cache lookup failed for type %u", oidtypeid);
  }
  typeForm = FormData_pg_type.of(GETSTRUCT(tuple));
  att.atttypid = oidtypeid;
  att.attlen = typeForm.typlen;
  att.attbyval = typeForm.typbyval;
  att.attalign = typeForm.typalign;
  att.attstorage = typeForm.typstorage;
  att.attcompression = InvalidCompressionMethod;
  att.attcollation = typeForm.typcollation;
  populate_compact_attribute(desc, attributeNumber - 1);
  ReleaseSysCache(tuple);
}

/**
 * TupleDescInitBuiltinEntry
 *   Initialize a tuple descriptor without catalog access.  Only
 *   a limited range of builtin types are supported.
 */
export function TupleDescInitBuiltinEntry(desc: TupleDescData, attributeNumber: AttrNumber, attributeName: Ptr, oidtypeid: Oid, typmod: number, attdim: number): void {
  let att: FormData_pg_attribute = null;
  // sanity checks
  // initialize the attribute fields
  att = TupleDescAttr(desc, attributeNumber - 1);
  att.attrelid = 0; // dummy value
  // unlike TupleDescInitEntry, we require an attribute name
  namestrcpy(att.attname, attributeName);
  att.atttypmod = typmod;
  att.attnum = attributeNumber;
  att.attndims = toInt16(attdim);
  att.attnotnull = false;
  att.atthasdef = false;
  att.atthasmissing = false;
  att.attidentity = 0 /* \x0 */;
  att.attgenerated = 0 /* \x0 */;
  att.attisdropped = false;
  att.attislocal = true;
  att.attinhcount = 0;
  // variable-length fields are not present in tupledescs
  att.atttypid = oidtypeid;
  // Our goal here is to support just enough types to let basic builtin
  // commands work without catalog access - e.g. so that we can do certain
  // things even in processes that are not connected to a database.
  switch (oidtypeid) {
    case TEXTOID:
    case TEXTARRAYOID:
      att.attlen = -1;
      att.attbyval = false;
      att.attalign = TYPALIGN_INT;
      att.attstorage = TYPSTORAGE_EXTENDED;
      att.attcompression = InvalidCompressionMethod;
      att.attcollation = DEFAULT_COLLATION_OID;
      break;
    case BOOLOID:
      att.attlen = 1;
      att.attbyval = true;
      att.attalign = TYPALIGN_CHAR;
      att.attstorage = TYPSTORAGE_PLAIN;
      att.attcompression = InvalidCompressionMethod;
      att.attcollation = InvalidOid;
      break;
    case INT4OID:
      att.attlen = 4;
      att.attbyval = true;
      att.attalign = TYPALIGN_INT;
      att.attstorage = TYPSTORAGE_PLAIN;
      att.attcompression = InvalidCompressionMethod;
      att.attcollation = InvalidOid;
      break;
    case INT8OID:
      att.attlen = 8;
      att.attbyval = true;
      att.attalign = TYPALIGN_DOUBLE;
      att.attstorage = TYPSTORAGE_PLAIN;
      att.attcompression = InvalidCompressionMethod;
      att.attcollation = InvalidOid;
      break;
    case OIDOID:
      att.attlen = 4;
      att.attbyval = true;
      att.attalign = TYPALIGN_INT;
      att.attstorage = TYPSTORAGE_PLAIN;
      att.attcompression = InvalidCompressionMethod;
      att.attcollation = InvalidOid;
      break;
    default:
      throw elog(21, $c, 1342, 'TupleDescInitBuiltinEntry')("unsupported type %u", oidtypeid);
  }
  populate_compact_attribute(desc, attributeNumber - 1);
}

/**
 * TupleDescInitEntryCollation
 *
 * Assign a nondefault collation to a previously initialized tuple descriptor
 * entry.
 */
export function TupleDescInitEntryCollation(desc: TupleDescData, attributeNumber: AttrNumber, collationid: Oid): void {
  // sanity checks
  TupleDescAttr(desc, attributeNumber - 1).attcollation = collationid;
}

/**
 * BuildDescFromLists
 *
 * Build a TupleDesc given lists of column names (as String nodes),
 * column type OIDs, typmods, and collation OIDs.
 *
 * No constraints are generated.
 *
 * This is for use with functions returning RECORD.
 */
export function BuildDescFromLists(names: List, types: List, typmods: List, collations: List): TupleDescData {
  let natts: number = 0;
  let attnum: AttrNumber = 0;
  let l1: ListCell = null;
  let l2: ListCell = null;
  let l3: ListCell = null;
  let l4: ListCell = null;
  let desc: TupleDescData = null;
  natts = list_length(names);
  // allocate a new tuple descriptor
  desc = CreateTemplateTupleDesc(natts);
  attnum = 0;
  for (let l1__state = { l1: names, l2: types, l3: typmods, l4: collations, i: 0 } as ForFourState; (l1 = l1__state.l1 !== null && l1__state.i < l1__state.l1.length ? ListCell.at(l1__state.l1.elements, l1__state.i) : null, l2 = l1__state.l2 !== null && l1__state.i < l1__state.l2.length ? ListCell.at(l1__state.l2.elements, l1__state.i) : null, l3 = l1__state.l3 !== null && l1__state.i < l1__state.l3.length ? ListCell.at(l1__state.l3.elements, l1__state.i) : null, l4 = l1__state.l4 !== null && l1__state.i < l1__state.l4.length ? ListCell.at(l1__state.l4.elements, l1__state.i) : null, l1 !== null && l2 !== null && l3 !== null && l4 !== null); l1__state.i++) {
    const attname: Ptr = l1.ptr_value.sval;
    const atttypid: Oid = l2.oid_value;
    const atttypmod: number = l3.int_value;
    const attcollation: Oid = l4.oid_value;
    attnum++;
    TupleDescInitEntry(desc, attnum, attname, atttypid, atttypmod, 0);
    TupleDescInitEntryCollation(desc, attnum, attcollation);
  }
  TupleDescFinalize(desc);
  return desc;
}

/** Get default expression (or NULL if none) for the given attribute number. */
export function TupleDescGetDefault(tupdesc: TupleDescData, attnum: AttrNumber): Node {
  let result: Node = null;
  if (tupdesc.constr) {
    const attrdef: AttrDefault = tupdesc.constr.defval;
    for (let i: number = 0; i < tupdesc.constr.num_defval; i++) {
      if (AttrDefault.at(attrdef, i).adnum === attnum) {
        result = stringToNode(AttrDefault.at(attrdef, i).adbin);
        break;
      }
    }
  }
  return result;
}

/** ResourceOwner callbacks */
export function ResOwnerReleaseTupleDesc(res: Datum): void {
  const tupdesc: TupleDescData = DatumGetPointer(res);
  // Like DecrTupleDescRefCount, but don't call ResourceOwnerForget()
  if (--tupdesc.tdrefcount === 0) {
    FreeTupleDesc(tupdesc);
  }
}

export function ResOwnerPrintTupleDesc(res: Datum): Ptr {
  const tupdesc: TupleDescData = DatumGetPointer(res);
  return psprintf("TupleDesc %p (%u,%d)", tupdesc, tupdesc.tdtypeid, tupdesc.tdtypmod);
}
