// pg_enum.c
//   routines to support manipulation of the pg_enum relation
//
// Copyright (c) 2006-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/catalog/pg_enum.c
import { heap_copytuple, heap_form_tuple, heap_freetuple } from '../access/common/heaptuple.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CommandCounterIncrement, GetCurrentTransactionNestLevel } from '../access/transam/xact.ts';
import { GetNewOidWithIndex } from './catalog.ts';
import { CatalogCloseIndexes, CatalogOpenIndexes, CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate, CatalogTuplesMultiInsertWithInfo } from './indexing.ts';
import { ExecDropSingleTupleTableSlot, ExecStoreVirtualTuple, MakeSingleTupleTableSlot, TTSOpsHeapTuple } from '../executor/execTuples.ts';
import { LockDatabaseObject } from '../storage/lmgr/lmgr.ts';
import { namestrcpy } from '../utils/adt/name.ts';
import { oid_cmp } from '../utils/adt/oid.ts';
import { ReleaseCatCacheList } from '../utils/cache/catcache.ts';
import { ReleaseSysCache, SearchSysCache2, SearchSysCacheList } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errmsg } from '../utils/error/elog.ts';
import { IsBinaryUpgrade } from '../utils/init/globals.ts';
import { TopTransactionContext } from '../utils/mmgr/mcxt.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { NameData } from '../../include/c.ts';
import { FormData_pg_enum } from '../../include/catalog/pg_enum.ts';
import { Anum_pg_enum_enumlabel, Anum_pg_enum_enumsortorder, Anum_pg_enum_enumtypid, Anum_pg_enum_oid, EnumOidIndexId, EnumRelationId, EnumTypIdLabelIndexId } from '../../include/catalog/pg_enum_d.ts';
import { TypeRelationId } from '../../include/catalog/pg_type_d.ts';
import { ENUMTYPOIDNAME } from '../../include/catalog/syscache_ids.ts';
import { ExecClearTuple } from '../../include/executor/tuptable.inline.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { NAMEDATALEN } from '../../include/pg_config_manual.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ExclusiveLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_SEQ_STATUS } from '../../include/utils/hsearch.ts';
import { $, Arr, Datum, Ptr, allocArray, asArr, fillAs, firstOf, newArray, numbers, scalarBox, subArr, typed } from '../../runtime/c.ts';
import { CStringGetDatum, Float4GetDatum, NameGetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { hash_create, hash_get_num_entries, hash_search, hash_seq_init, hash_seq_search } from '../../runtime/hash.ts';
import { strcmp, strlen } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { ResultRelInfo } from '../../include/nodes/execnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { CatCList } from '../../include/utils/catcache.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { HTAB } from '../../runtime/hash.ts';

/** For error reports. */
const $c = 'pg_enum.c';

// Potentially set by pg_upgrade_support functions
export let binary_upgrade_next_pg_enum_oid: Oid = InvalidOid;
export function set_binary_upgrade_next_pg_enum_oid(v: Oid): Oid { return (binary_upgrade_next_pg_enum_oid = v); }

// We keep two transaction-lifespan hash tables, one containing the OIDs
// of enum types made in the current transaction, and one containing the
// OIDs of enum values created during the current transaction by
// AddEnumLabel (but only if their enum type is not in the first hash).
//
// We disallow using enum values in the second hash until the transaction is
// committed; otherwise, they might get into indexes where we can't clean
// them up, and then if the transaction rolls back we have a broken index.
// (See comments for check_safe_enum_use() in enum.c.)  Values created by
// EnumValuesCreate are *not* entered into the table; we assume those are
// created during CREATE TYPE, so they can't go away unless the enum type
// itself does.
//
// The motivation for treating enum values as safe if their type OID is
// in the first hash is to allow CREATE TYPE AS ENUM; ALTER TYPE ADD VALUE;
// followed by a use of the value in the same transaction.  This pattern
// is really just as safe as creating the value during CREATE TYPE.
// We need to support this because pg_dump in binary upgrade mode produces
// commands like that.  But currently we only support it when the commands
// are at the outermost transaction level, which is as much as we need for
// pg_dump.  We could track subtransaction nesting of the commands to
// analyze things more precisely, but for now we don't bother.
export let uncommitted_enum_types: HTAB = null;
export function set_uncommitted_enum_types(v: HTAB): HTAB { return (uncommitted_enum_types = v); }

export let uncommitted_enum_values: HTAB = null;
export function set_uncommitted_enum_values(v: HTAB): HTAB { return (uncommitted_enum_values = v); }

/**
 * EnumValuesCreate
 *   Create an entry in pg_enum for each of the supplied enum values.
 *
 * vals is a list of String values.
 *
 * We assume that this is called only by CREATE TYPE AS ENUM, and that it
 * will be called even if the vals list is empty.  So we can enter the
 * enum type's OID into uncommitted_enum_types here, rather than needing
 * another entry point to do it.
 */
export function EnumValuesCreate(enumTypeOid_in: Oid, vals: List): void {
  const enumTypeOid = scalarBox("u32", enumTypeOid_in);
  let pg_enum: RelationData = null;
  let oids: Arr<Oid> = null;
  let elemno: number = 0;
  let num_elems: number = 0;
  let lc: ListCell = null;
  let slotCount: number = 0;
  let nslots: number = 0;
  let indstate: ResultRelInfo = null;
  let slot: Arr<TupleTableSlot> = null;
  // Remember the type OID as being made in the current transaction, but not
  // if we're in a subtransaction.  (We could remember the OID anyway, in
  // case a subsequent ALTER ADD VALUE occurs at outer level.  But that
  // usage pattern seems unlikely enough that we'd probably just be wasting
  // hashtable maintenance effort.)
  if (GetCurrentTransactionNestLevel() === 1) {
    if (uncommitted_enum_types === null) {
      init_uncommitted_enum_types();
    }
    hash_search(uncommitted_enum_types, typed(enumTypeOid, "u32"), HASH_ENTER, null);
  }
  num_elems = list_length(vals);
  pg_enum = table_open(EnumRelationId, RowExclusiveLock);
  // Allocate OIDs for the enum's members.
  //
  // While this method does not absolutely guarantee that we generate no
  // duplicate OIDs (since we haven't entered each oid into the table before
  // allocating the next), trouble could only occur if the OID counter wraps
  // all the way around before we finish. Which seems unlikely.
  oids = numbers(Uint32Array, num_elems);
  for (elemno = 0; elemno < num_elems; elemno++) {
    // We assign even-numbered OIDs to all the new enum labels.  This
    // tells the comparison functions the OIDs are in the correct sort
    // order and can be compared directly.
    let new_oid: Oid = 0;
    do {
      new_oid = GetNewOidWithIndex(pg_enum, EnumOidIndexId, Anum_pg_enum_oid);
    } while (new_oid & 1);
    oids[elemno] = new_oid;
  }
  // sort them, just in case OID counter wrapped from high to low
  pg_qsort(typed(oids, "u32"), num_elems, 4, oid_cmp);
  // and make the entries
  indstate = CatalogOpenIndexes(pg_enum);
  // allocate the slots to use and initialize them
  nslots = (num_elems < 862 ? num_elems : 862) | 0;
  slot = newArray(nslots, null);
  for (let i: number = 0; i < nslots; i++) {
    slot[i] = MakeSingleTupleTableSlot(pg_enum.rd_att, TTSOpsHeapTuple);
  }
  elemno = 0;
  for (let lc__state = { l: vals, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const lab: Ptr = lc.ptr_value.sval;
    const enumlabel: NameData = NameData.palloc(NAMEDATALEN);
    let lc2: ListCell = null;
    // labels are stored in a name field, for easier syscache lookup, so
    // check the length to make sure it's within range.
    if (strlen(lab) > NAMEDATALEN - 1) {
      throw ereport(21, $c, 168, 'EnumValuesCreate')(errcode(33579140), errmsg("invalid enum label \"%s\"", lab), errdetail("Labels must be %d bytes or less.", 63));
    }
    // Check for duplicate labels. The unique index on pg_enum would catch
    // that anyway, but we prefer a friendlier error message.
    for (let lc2__state = { l: vals, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      // Only need to compare lc to earlier entries
      if (lc2 === lc) {
        break;
      }
      if (strcmp(lab, lc2.ptr_value.sval) === 0) {
        throw ereport(21, $c, 185, 'EnumValuesCreate')(errcode(290948), errmsg("enum label \"%s\" used more than once", lab));
      }
    }
    // OK, construct a tuple for this label
    ExecClearTuple(slot[slotCount]);
    fillAs(slot[slotCount].tts_isnull, "bool", 0, slot[slotCount].tts_tupleDescriptor.natts * 1);
    slot[slotCount].tts_values[Anum_pg_enum_oid - 1] = ObjectIdGetDatum(oids[elemno]);
    slot[slotCount].tts_values[Anum_pg_enum_enumtypid - 1] = ObjectIdGetDatum(enumTypeOid[0]);
    slot[slotCount].tts_values[Anum_pg_enum_enumsortorder - 1] = Float4GetDatum(Math.fround(elemno + 1));
    namestrcpy(enumlabel, lab);
    slot[slotCount].tts_values[Anum_pg_enum_enumlabel - 1] = NameGetDatum(enumlabel);
    ExecStoreVirtualTuple(slot[slotCount]);
    slotCount++;
    // if slots are full, insert a batch of tuples
    if (slotCount === nslots) {
      CatalogTuplesMultiInsertWithInfo(pg_enum, slot, slotCount, indstate);
      slotCount = 0;
    }
    elemno++;
  }
  // Insert any tuples left in the buffer
  if (slotCount > 0) {
    CatalogTuplesMultiInsertWithInfo(pg_enum, slot, slotCount, indstate);
  }
  // clean up
  pfree(typed(oids, "u32"));
  for (let i: number = 0; i < nslots; i++) {
    ExecDropSingleTupleTableSlot(slot[i]);
  }
  CatalogCloseIndexes(indstate);
  table_close(pg_enum, RowExclusiveLock);
}

/**
 * EnumValuesDelete
 *   Remove all the pg_enum entries for the specified enum type.
 */
export function EnumValuesDelete(enumTypeOid: Oid): void {
  let pg_enum: RelationData = null;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  pg_enum = table_open(EnumRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 1);
  ScanKeyInit(key[0], Anum_pg_enum_enumtypid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(enumTypeOid));
  scan = systable_beginscan(pg_enum, EnumTypIdLabelIndexId, true, null, 1, firstOf(key));
  while ((tup = systable_getnext(scan)) !== null) {
    CatalogTupleDelete(pg_enum, tup.t_self);
  }
  systable_endscan(scan);
  table_close(pg_enum, RowExclusiveLock);
}

/** Initialize the uncommitted enum types table for this transaction. */
export function init_uncommitted_enum_types(): void {
  const hash_ctl = new HASHCTL();
  hash_ctl.keysize = 4;
  hash_ctl.entrysize = 4;
  hash_ctl.hcxt = TopTransactionContext;
  uncommitted_enum_types = hash_create($("Uncommitted enum types"), 32n, hash_ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
}

/** Initialize the uncommitted enum values table for this transaction. */
export function init_uncommitted_enum_values(): void {
  const hash_ctl = new HASHCTL();
  hash_ctl.keysize = 4;
  hash_ctl.entrysize = 4;
  hash_ctl.hcxt = TopTransactionContext;
  uncommitted_enum_values = hash_create($("Uncommitted enum values"), 32n, hash_ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
}

/**
 * AddEnumLabel
 *   Add a new label to the enum set. By default it goes at
 *   the end, but the user can choose to place it before or
 *   after any existing set member.
 */
export function AddEnumLabel(enumTypeOid: Oid, newVal: Ptr, neighbor: Ptr, newValIsAfter: boolean, skipIfExists: boolean): void {
  let pg_enum: RelationData = null;
  let newOid = scalarBox("u32", 0);
  let values: Arr<Datum>;
  let nulls: Arr<boolean>;
  let enumlabel: NameData;
  let enum_tup: HeapTupleData = null;
  let newelemorder: number = 0;
  let existing: Arr<HeapTupleData> = null;
  let list: CatCList = null;
  let nelems: number = 0;
  let i: number = 0;
  values = newArray<Datum>(4, 0);
  nulls = newArray(4, false);
  enumlabel = NameData.alloc();
  // check length of new label is ok
  if (strlen(newVal) > NAMEDATALEN - 1) {
    throw ereport(21, $c, 325, 'AddEnumLabel')(errcode(33579140), errmsg("invalid enum label \"%s\"", newVal), errdetail("Labels must be %d bytes or less.", 63));
  }
  // Acquire a lock on the enum type, which we won't release until commit.
  // This ensures that two backends aren't concurrently modifying the same
  // enum type.  Without that, we couldn't be sure to get a consistent view
  // of the enum members via the syscache.  Note that this does not block
  // other backends from inspecting the type; see comments for
  // RenumberEnumType.
  LockDatabaseObject(TypeRelationId, enumTypeOid, 0, ExclusiveLock);
  // Check if label is already in use.  The unique index on pg_enum would
  // catch this anyway, but we prefer a friendlier error message, and
  // besides we need a check to support IF NOT EXISTS.
  enum_tup = SearchSysCache2(ENUMTYPOIDNAME, ObjectIdGetDatum(enumTypeOid), CStringGetDatum(newVal));
  if (enum_tup !== null) {
    ReleaseSysCache(enum_tup);
    if (skipIfExists) {
      ereport(18, $c, 354, 'AddEnumLabel')?.(errcode(290948), errmsg("enum label \"%s\" already exists, skipping", newVal));
      return;
    } else {
      throw ereport(21, $c, 361, 'AddEnumLabel')(errcode(290948), errmsg("enum label \"%s\" already exists", newVal));
    }
  }
  pg_enum = table_open(EnumRelationId, RowExclusiveLock);
  restart$again: for (;;) {
    // If we have to renumber the existing members, we restart from here
    // Get the list of existing members of the enum
    list = SearchSysCacheList(ENUMTYPOIDNAME, 1, ObjectIdGetDatum(enumTypeOid), 0, 0);
    nelems = list.n_members;
    // Sort the existing members by enumsortorder
    existing = newArray(nelems, null);
    for (i = 0; i < nelems; i++) {
      existing[i] = list.members[i].tuple;
    }
    pg_qsort(existing, nelems, 8, sort_order_cmp);
    if (neighbor === null) {
      // Put the new label at the end of the list. No change to existing
      // tuples is required.
      if (nelems > 0) {
        const en: FormData_pg_enum = FormData_pg_enum.of(GETSTRUCT(existing[nelems - 1]));
        newelemorder = Math.fround(en.enumsortorder + Math.fround(1));
      } else {
        newelemorder = Math.fround(1);
      }
    } else {
      // BEFORE or AFTER was specified
      let nbr_index: number = 0;
      let other_nbr_index: number = 0;
      let nbr_en: FormData_pg_enum = null;
      let other_nbr_en: FormData_pg_enum = null;
      // Locate the neighbor element
      for (nbr_index = 0; nbr_index < nelems; nbr_index++) {
        const en: FormData_pg_enum = FormData_pg_enum.of(GETSTRUCT(existing[nbr_index]));
        if (strcmp(en.enumlabel.data, neighbor) === 0) {
          break;
        }
      }
      if (nbr_index >= nelems) {
        throw ereport(21, $c, 416, 'AddEnumLabel')(errcode(50856066), errmsg("\"%s\" is not an existing enum label", neighbor));
      }
      nbr_en = FormData_pg_enum.of(GETSTRUCT(existing[nbr_index]));
      // Attempt to assign an appropriate enumsortorder value: one less than
      // the smallest member, one more than the largest member, or halfway
      // between two existing members.
      //
      // In the "halfway" case, because of the finite precision of float4,
      // we might compute a value that's actually equal to one or the other
      // of its neighbors.  In that case we renumber the existing members
      // and try again.
      if (newValIsAfter) {
        other_nbr_index = nbr_index + 1;
      } else {
        other_nbr_index = nbr_index - 1;
      }
      if (other_nbr_index < 0) {
        newelemorder = Math.fround(nbr_en.enumsortorder - Math.fround(1));
      } else if (other_nbr_index >= nelems) {
        newelemorder = Math.fround(nbr_en.enumsortorder + Math.fround(1));
      } else {
        // The midpoint value computed here has to be rounded to float4
        // precision, else our equality comparisons against the adjacent
        // values are meaningless.  The most portable way of forcing that
        // to happen with non-C-standard-compliant compilers is to store
        // it into a volatile variable.
        let midpoint: number = 0;
        other_nbr_en = FormData_pg_enum.of(GETSTRUCT(existing[other_nbr_index]));
        midpoint = Math.fround(Math.fround(nbr_en.enumsortorder + other_nbr_en.enumsortorder) / Math.fround(2));
        if (midpoint === nbr_en.enumsortorder || midpoint === other_nbr_en.enumsortorder) {
          RenumberEnumType(pg_enum, existing, nelems);
          // Clean up and start over
          pfree(existing);
          ReleaseCatCacheList(list);
          continue restart$again;
        }
        newelemorder = midpoint;
      }
    }
    // Get a new OID for the new label
    if (IsBinaryUpgrade) {
      if (binary_upgrade_next_pg_enum_oid === 0) {
        throw ereport(21, $c, 474, 'AddEnumLabel')(errcode(50856066), errmsg("pg_enum OID value not set when in binary upgrade mode"));
      }
      // Use binary-upgrade override for pg_enum.oid, if supplied. During
      // binary upgrade, all pg_enum.oid's are set this way so they are
      // guaranteed to be consistent.
      if (neighbor !== null) {
        throw ereport(21, $c, 484, 'AddEnumLabel')(errcode(50856066), errmsg("ALTER TYPE ADD BEFORE/AFTER is incompatible with binary upgrade"));
      }
      newOid[0] = binary_upgrade_next_pg_enum_oid;
      binary_upgrade_next_pg_enum_oid = InvalidOid;
    } else {
      // Normal case: we need to allocate a new Oid for the value.
      //
      // We want to give the new element an even-numbered Oid if it's safe,
      // which is to say it compares correctly to all pre-existing even
      // numbered Oids in the enum.  Otherwise, we must give it an odd Oid.
      for (;;) {
        let sorts_ok: boolean = false;
        // Get a new OID (different from all existing pg_enum tuples)
        newOid[0] = GetNewOidWithIndex(pg_enum, EnumOidIndexId, Anum_pg_enum_oid);
        // Detect whether it sorts correctly relative to existing
        // even-numbered labels of the enum.  We can ignore existing
        // labels with odd Oids, since a comparison involving one of those
        // will not take the fast path anyway.
        sorts_ok = true;
        for (i = 0; i < nelems; i++) {
          const exists_tup: HeapTupleData = existing[i];
          const exists_en: FormData_pg_enum = FormData_pg_enum.of(GETSTRUCT(exists_tup));
          const exists_oid: Oid = exists_en.oid;
          if (exists_oid & 1) {
            continue;
          }
          // ignore odd Oids
          if (exists_en.enumsortorder < newelemorder) {
            // should sort before
            if (exists_oid >= newOid[0]) {
              sorts_ok = false;
              break;
            }
          } else {
            // should sort after
            if (exists_oid <= newOid[0]) {
              sorts_ok = false;
              break;
            }
          }
        }
        if (sorts_ok) {
          // If it's even and sorts OK, we're done.
          if ((newOid[0] & 1) === 0) {
            break;
          }
          // If it's odd, and sorts OK, loop back to get another OID and
          // try again.  Probably, the next available even OID will sort
          // correctly too, so it's worth trying.
        } else {
          // If it's odd, and does not sort correctly, we're done.
          // (Probably, the next available even OID would sort
          // incorrectly too, so no point in trying again.)
          if (newOid[0] & 1) {
            break;
          }
          // If it's even, and does not sort correctly, loop back to get
          // another OID and try again.  (We *must* reject this case.)
        }
      }
    }
    // Done with info about existing members
    pfree(existing);
    ReleaseCatCacheList(list);
    // Create the new pg_enum entry
    fillAs(nulls, "bool", 0, 4);
    values[Anum_pg_enum_oid - 1] = ObjectIdGetDatum(newOid[0]);
    values[Anum_pg_enum_enumtypid - 1] = ObjectIdGetDatum(enumTypeOid);
    values[Anum_pg_enum_enumsortorder - 1] = Float4GetDatum(newelemorder);
    namestrcpy(enumlabel, newVal);
    values[Anum_pg_enum_enumlabel - 1] = NameGetDatum(enumlabel);
    enum_tup = heap_form_tuple(pg_enum.rd_att, values, nulls);
    CatalogTupleInsert(pg_enum, enum_tup);
    heap_freetuple(enum_tup);
    table_close(pg_enum, RowExclusiveLock);
    // If the enum type itself is uncommitted, we need not enter the new enum
    // value into uncommitted_enum_values, because the type won't survive if
    // the value doesn't.  (This is basically the same reasoning as for values
    // made directly by CREATE TYPE AS ENUM.)  However, apply this rule only
    // when we are not inside a subtransaction; if we're more deeply nested
    // than the CREATE TYPE then the conclusion doesn't hold.  We could expend
    // more effort to track the subtransaction level of CREATE TYPE, but for
    // now we're only concerned about making the world safe for pg_dump in
    // binary upgrade mode, and that won't use subtransactions.
    if (GetCurrentTransactionNestLevel() === 1 && EnumTypeUncommitted(enumTypeOid)) {
      return;
    }
    // Set up the uncommitted values table if not already done in this tx
    if (uncommitted_enum_values === null) {
      init_uncommitted_enum_values();
    }
    // Add the new value to the table
    hash_search(uncommitted_enum_values, typed(newOid, "u32"), HASH_ENTER, null);
    break;
  }
}

/**
 * RenameEnumLabel
 *   Rename a label in an enum set.
 */
export function RenameEnumLabel(enumTypeOid: Oid, oldVal: Ptr, newVal: Ptr): void {
  let pg_enum: RelationData = null;
  let enum_tup: HeapTupleData = null;
  let en: FormData_pg_enum = null;
  let list: CatCList = null;
  let nelems: number = 0;
  let old_tup: HeapTupleData = null;
  let found_new: boolean = false;
  let i: number = 0;
  // check length of new label is ok
  if (strlen(newVal) > NAMEDATALEN - 1) {
    throw ereport(21, $c, 635, 'RenameEnumLabel')(errcode(33579140), errmsg("invalid enum label \"%s\"", newVal), errdetail("Labels must be %d bytes or less.", 63));
  }
  // Acquire a lock on the enum type, which we won't release until commit.
  // This ensures that two backends aren't concurrently modifying the same
  // enum type.  Since we are not changing the type's sort order, this is
  // probably not really necessary, but there seems no reason not to take
  // the lock to be sure.
  LockDatabaseObject(TypeRelationId, enumTypeOid, 0, ExclusiveLock);
  pg_enum = table_open(EnumRelationId, RowExclusiveLock);
  // Get the list of existing members of the enum
  list = SearchSysCacheList(ENUMTYPOIDNAME, 1, ObjectIdGetDatum(enumTypeOid), 0, 0);
  nelems = list.n_members;
  // Locate the element to rename and check if the new label is already in
  // use.  (The unique index on pg_enum would catch that anyway, but we
  // prefer a friendlier error message.)
  old_tup = null;
  found_new = false;
  for (i = 0; i < nelems; i++) {
    enum_tup = list.members[i].tuple;
    en = FormData_pg_enum.of(GETSTRUCT(enum_tup));
    if (strcmp(en.enumlabel.data, oldVal) === 0) {
      old_tup = enum_tup;
    }
    if (strcmp(en.enumlabel.data, newVal) === 0) {
      found_new = true;
    }
  }
  if (old_tup === null) {
    throw ereport(21, $c, 674, 'RenameEnumLabel')(errcode(50856066), errmsg("\"%s\" is not an existing enum label", oldVal));
  }
  if (found_new) {
    throw ereport(21, $c, 679, 'RenameEnumLabel')(errcode(290948), errmsg("enum label \"%s\" already exists", newVal));
  }
  // OK, make a writable copy of old tuple
  enum_tup = heap_copytuple(old_tup);
  en = FormData_pg_enum.of(GETSTRUCT(enum_tup));
  ReleaseCatCacheList(list);
  // Update the pg_enum entry
  namestrcpy(en.enumlabel, newVal);
  CatalogTupleUpdate(pg_enum, enum_tup.t_self, enum_tup);
  heap_freetuple(enum_tup);
  table_close(pg_enum, RowExclusiveLock);
}

/** Test if the given type OID is in the table of uncommitted enum types. */
export function EnumTypeUncommitted(typ_id_in: Oid): boolean {
  const typ_id = scalarBox("u32", typ_id_in);
  const found = [false];
  // If we've made no uncommitted types table, it's not in the table
  if (uncommitted_enum_types === null) {
    return false;
  }
  // Else, is it in the table?
  hash_search(uncommitted_enum_types, typed(typ_id, "u32"), HASH_FIND, found);
  return found[0];
}

/** Test if the given enum value is in the table of uncommitted enum values. */
export function EnumUncommitted(enum_id_in: Oid): boolean {
  const enum_id = scalarBox("u32", enum_id_in);
  const found = [false];
  // If we've made no uncommitted values table, it's not in the table
  if (uncommitted_enum_values === null) {
    return false;
  }
  // Else, is it in the table?
  hash_search(uncommitted_enum_values, typed(enum_id, "u32"), HASH_FIND, found);
  return found[0];
}

/** Clean up enum stuff after end of top-level transaction. */
export function AtEOXact_Enum(): void {
  // Reset the uncommitted tables, as all our tuples are now committed. The
  // memory will go away automatically when TopTransactionContext is freed;
  // it's sufficient to clear our pointers.
  uncommitted_enum_types = null;
  uncommitted_enum_values = null;
}

/**
 * RenumberEnumType
 *   Renumber existing enum elements to have sort positions 1..n.
 *
 * We avoid doing this unless absolutely necessary; in most installations
 * it will never happen.  The reason is that updating existing pg_enum
 * entries creates hazards for other backends that are concurrently reading
 * pg_enum.  Although system catalog scans now use MVCC semantics, the
 * syscache machinery might read different pg_enum entries under different
 * snapshots, so some other backend might get confused about the proper
 * ordering if a concurrent renumbering occurs.
 *
 * We therefore make the following choices:
 *
 * 1. Any code that is interested in the enumsortorder values MUST read
 * all the relevant pg_enum entries with a single MVCC snapshot, or else
 * acquire lock on the enum type to prevent concurrent execution of
 * AddEnumLabel().
 *
 * 2. Code that is not examining enumsortorder can use a syscache
 * (for example, enum_in and enum_out do so).
 */
export function RenumberEnumType(pg_enum: RelationData, existing: Arr<HeapTupleData>, nelems: number): void {
  let i: number = 0;
  // We should only need to increase existing elements' enumsortorders,
  // never decrease them.  Therefore, work from the end backwards, to avoid
  // unwanted uniqueness violations.
  for (i = nelems - 1; i >= 0; i--) {
    let newtup: HeapTupleData = null;
    let en: FormData_pg_enum = null;
    let newsortorder: number = 0;
    newtup = heap_copytuple(existing[i]);
    en = FormData_pg_enum.of(GETSTRUCT(newtup));
    newsortorder = Math.fround(i + 1);
    if (en.enumsortorder !== newsortorder) {
      en.enumsortorder = newsortorder;
      CatalogTupleUpdate(pg_enum, newtup.t_self, newtup);
    }
    heap_freetuple(newtup);
  }
  // Make the updates visible
  CommandCounterIncrement();
}

/** qsort comparison function for tuples by sort order */
export function sort_order_cmp(p1: any, p2: any): number {
  const v1: HeapTupleData = p1[0];
  const v2: HeapTupleData = p2[0];
  const en1: FormData_pg_enum = FormData_pg_enum.of(GETSTRUCT(v1));
  const en2: FormData_pg_enum = FormData_pg_enum.of(GETSTRUCT(v2));
  if (en1.enumsortorder < en2.enumsortorder) {
    return -1;
  } else if (en1.enumsortorder > en2.enumsortorder) {
    return 1;
  } else {
    return 0;
  }
}

export function EstimateUncommittedEnumsSpace(): number {
  let entries: number = 0;
  if (uncommitted_enum_types) {
    entries += Number(hash_get_num_entries(uncommitted_enum_types));
  }
  if (uncommitted_enum_values) {
    entries += Number(hash_get_num_entries(uncommitted_enum_values));
  }
  // Add two for the terminators.
  return 4 * (entries + 2);
}

export function SerializeUncommittedEnums(space: any, size: number): void {
  let serialized$: Arr<Oid> = asArr(space, "u32"), serialized = 0;
  // Make sure the hash tables haven't changed in size since the caller
  // reserved the space.
  // Write out all the OIDs from the types hash table, if there is one.
  if (uncommitted_enum_types) {
    let value: Arr<Oid> = null;
    const status = new HASH_SEQ_STATUS();
    hash_seq_init(status, uncommitted_enum_types);
    while (value = asArr(hash_seq_search(status), "u32")) {
      serialized$[serialized++] = value[0];
    }
  }
  // Write out the terminator.
  serialized$[serialized++] = InvalidOid;
  // Write out all the OIDs from the values hash table, if there is one.
  if (uncommitted_enum_values) {
    let value: Arr<Oid> = null;
    const status = new HASH_SEQ_STATUS();
    hash_seq_init(status, uncommitted_enum_values);
    while (value = asArr(hash_seq_search(status), "u32")) {
      serialized$[serialized++] = value[0];
    }
  }
  // Write out the terminator.
  serialized$[serialized++] = InvalidOid;
  // Make sure the amount of space we actually used matches what was
  // estimated.
}

export function RestoreUncommittedEnums(space: any): void {
  let serialized$: Arr<Oid> = asArr(space, "u32"), serialized = 0;
  // If either list is empty then don't even bother to create that hash
  // table.  This is the common case, since most transactions don't create
  // or alter enums.
  if (serialized$[serialized] !== 0) {
    // Read all the types into a new hash table.
    init_uncommitted_enum_types();
    do {
      hash_search(uncommitted_enum_types, subArr(serialized$, serialized++), HASH_ENTER, null);
    } while (serialized$[serialized] !== 0);
  }
  serialized++;
  if (serialized$[serialized] !== 0) {
    // Read all the values into a new hash table.
    init_uncommitted_enum_values();
    do {
      hash_search(uncommitted_enum_values, subArr(serialized$, serialized++), HASH_ENTER, null);
    } while (serialized$[serialized] !== 0);
  }
}
