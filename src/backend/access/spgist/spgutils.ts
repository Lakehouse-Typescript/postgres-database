// spgutils.c
//   various support functions for SP-GiST
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/spgist/spgutils.c
import { heap_compute_data_size } from '../common/heaptuple.ts';
import { index_deform_tuple_internal } from '../common/indextuple.ts';
import { build_reloptions } from '../common/reloptions.ts';
import { CreateTupleDescCopy, TupleDescFinalize, populate_compact_attribute } from '../common/tupdesc.ts';
import { opfamily_can_sort_type } from '../index/amvalidate.ts';
import { index_getprocid, index_getprocinfo } from '../index/indexam.ts';
import { spgbuild, spgbuildempty, spginsert } from './spginsert.ts';
import { spgbeginscan, spgcanreturn, spgendscan, spggetbitmap, spggettuple, spgrescan } from './spgscan.ts';
import { spgbulkdelete, spgvacuumcleanup } from './spgvacuum.ts';
import { spgadjustmembers, spgvalidate } from './spgvalidate.ts';
import { GetTopTransactionIdIfAny } from '../transam/xact.ts';
import { exprType } from '../../nodes/nodeFuncs.ts';
import { IsBinaryCoercible } from '../../parser/parse_coerce.ts';
import { BufferGetBlockNumber, ConditionalLockBuffer, ExtendBufferedRel, MarkBufferDirty, ReadBuffer, ReleaseBuffer, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { GetFreeIndexPage } from '../../storage/freespace/indexfsm.ts';
import { PageAddItemExtended, PageGetExactFreeSpace, PageIndexTupleDelete, PageInit } from '../../storage/page/bufpage.ts';
import { spgcostestimate } from '../../utils/adt/selfuncs.ts';
import { ReleaseCatCacheList } from '../../utils/cache/catcache.ts';
import { getBaseType, get_atttype, get_index_column_opclass, get_op_rettype, get_opclass_opfamily_and_input_type } from '../../utils/cache/lsyscache.ts';
import { RelationGetIndexExpressions } from '../../utils/cache/relcache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheList } from '../../utils/cache/syscache.ts';
import { errcode, errhint, errmsg } from '../../utils/error/elog.ts';
import { FunctionCall2Coll } from '../../utils/fmgr/fmgr.ts';
import { AMPROP_DISTANCE_ORDERABLE, IndexAmRoutine } from '../../../include/access/amapi.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { INDEX_NULL_MASK, INDEX_SIZE_MASK, IndexAttributeBitMapData, IndexTupleData } from '../../../include/access/itup.ts';
import { IndexTupleHasNulls, IndexTupleSize } from '../../../include/access/itup.inline.ts';
import { RELOPT_KIND_SPGIST, RELOPT_TYPE_INT, relopt_parse_elt } from '../../../include/access/reloptions.ts';
import { SPGISTNProc, SPGIST_CONFIG_PROC, SPGIST_OPTIONS_PROC, spgConfigIn, spgConfigOut } from '../../../include/access/spgist.ts';
import { GBUF_LEAF, GBUF_NULLS, GBUF_PARITY_MASK, SGDTSIZE, SGITHDRSZ, SGITMAXNNODES, SGITMAXPREFIXSIZE, SGITMAXSIZE, SGNTHDRSZ, SPGIST_CACHED_PAGES, SPGIST_LEAF, SPGIST_MAGIC_NUMBER, SPGIST_META, SPGIST_METAPAGE_BLKNO, SPGIST_NULLS, SPGIST_PAGE_CAPACITY, SPGIST_PAGE_ID, SPGIST_PLACEHOLDER, SPGIST_REDIRECT, SpGistCache, SpGistDeadTupleData, SpGistInnerTupleData, SpGistLastUsedPage, SpGistLeafTupleData, SpGistMetaPageData, SpGistOptions, SpGistPageOpaqueData, spgKeyColumn } from '../../../include/access/spgist_private.ts';
import { InvalidCompressionMethod } from '../../../include/access/toast_compression.ts';
import { InvalidTransactionId } from '../../../include/access/transam.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { FormData_pg_amop } from '../../../include/catalog/pg_amop.ts';
import { AMOP_ORDER } from '../../../include/catalog/pg_amop_d.ts';
import { RELKIND_PARTITIONED_INDEX } from '../../../include/catalog/pg_class_d.ts';
import { FormData_pg_type } from '../../../include/catalog/pg_type.ts';
import { AMOPSTRATEGY, TYPEOID } from '../../../include/catalog/syscache_ids.ts';
import { VACUUM_OPTION_PARALLEL_BULKDEL, VACUUM_OPTION_PARALLEL_COND_CLEANUP } from '../../../include/commands/vacuum.ts';
import { MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { T_IndexAmRoutine } from '../../../include/nodes/nodes.ts';
import { list_head, lnext } from '../../../include/nodes/pg_list.inline.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { BUFFER_LOCK_SHARE, BUFFER_LOCK_UNLOCK, BufferManagerRelation, EB_LOCK_FIRST } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetContents, PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageIsEmpty, PageIsNew, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerSet, ItemPointerSetInvalid } from '../../../include/storage/itemptr.inline.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { $, Arr, Datum, Mem, Ptr, alignDown, arrAt, assignAs, copyAs, firstOf, memOf, memcpy, memset, newArray, offOf, ptrTo, setPlain, sizeof, struct, structArray } from '../../../runtime/c.ts';
import { DatumGetPointer, ObjectIdGetDatum, VARSIZE_ANY, getDatum8, putDatum8 } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { palloc0 } from '../../../runtime/memory.ts';
import { heap_fill_tuple } from '../../../runtime/tuple.ts';
import type { IndexAMProperty } from '../../../include/access/amapi.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { SpGistState, SpGistTypeDesc } from '../../../include/access/spgist_private.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { FmgrInfo, FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { List, ListCell } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { ItemPointerData } from '../../../include/storage/itemptr.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { CatCList } from '../../../include/utils/catcache.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'spgutils.c';

/**
 * SP-GiST handler function: return IndexAmRoutine with access method parameters
 * and callbacks.
 */
let spghandler$amroutine: IndexAmRoutine = struct(IndexAmRoutine, { type: T_IndexAmRoutine, amstrategies: 0, amsupport: SPGISTNProc, amoptsprocnum: SPGIST_OPTIONS_PROC, amcanorder: false, amcanorderbyop: true, amcanhash: false, amconsistentequality: false, amconsistentordering: false, amcanbackward: false, amcanunique: false, amcanmulticol: false, amoptionalkey: true, amsearcharray: false, amsearchnulls: true, amstorage: true, amclusterable: false, ampredlocks: false, amcanparallel: false, amcanbuildparallel: false, amcaninclude: true, amusemaintenanceworkmem: false, amsummarizing: false, amparallelvacuumoptions: VACUUM_OPTION_PARALLEL_BULKDEL | VACUUM_OPTION_PARALLEL_COND_CLEANUP, amkeytype: InvalidOid, ambuild: spgbuild, ambuildempty: spgbuildempty, aminsert: spginsert, aminsertcleanup: null, ambulkdelete: spgbulkdelete, amvacuumcleanup: spgvacuumcleanup, amcanreturn: spgcanreturn, amcostestimate: spgcostestimate, amgettreeheight: null, amoptions: spgoptions, amproperty: spgproperty, ambuildphasename: null, amvalidate: spgvalidate, amadjustmembers: spgadjustmembers, ambeginscan: spgbeginscan, amrescan: spgrescan, amgettuple: spggettuple, amgetbitmap: spggetbitmap, amendscan: spgendscan, ammarkpos: null, amrestrpos: null, amestimateparallelscan: null, aminitparallelscan: null, amparallelrescan: null, amtranslatestrategy: null, amtranslatecmptype: null });

export function spghandler(fcinfo: FunctionCallInfoBaseData): Datum {
  return spghandler$amroutine ?? 0;
}

/**
 * GetIndexInputType
 *   Determine the nominal input data type for an index column
 *
 * We define the "nominal" input type as the associated opclass's opcintype,
 * or if that is a polymorphic type, the base type of the heap column or
 * expression that is the index's input.  The reason for preferring the
 * opcintype is that non-polymorphic opclasses probably don't want to hear
 * about binary-compatible input types.  For instance, if a text opclass
 * is being used with a varchar heap column, we want to report "text" not
 * "varchar".  Likewise, opclasses don't want to hear about domain types,
 * so if we do consult the actual input type, we make sure to flatten domains.
 *
 * At some point maybe this should go somewhere else, but it's not clear
 * if any other index AMs have a use for it.
 */
export function GetIndexInputType(index: RelationData, indexcol: AttrNumber): Oid {
  let opcintype: Oid = 0;
  let heapcol: AttrNumber = 0;
  let indexprs: List = null;
  let indexpr_item: ListCell = null;
  opcintype = index.rd_opcintype[indexcol - 1];
  if (!(opcintype === 2283 || opcintype === 2277 || opcintype === 2776 || opcintype === 3500 || opcintype === 3831 || opcintype === 4537 || (opcintype === 5077 || opcintype === 5078 || opcintype === 5079 || opcintype === 5080 || opcintype === 4538))) {
    return opcintype;
  }
  heapcol = index.rd_index.indkey.values$at(indexcol - 1);
  if (heapcol !== 0) {
    // Simple index column?
    return getBaseType(get_atttype(index.rd_index.indrelid, heapcol));
  }
  // If the index expressions are already cached, skip calling
  // RelationGetIndexExpressions, as it will make a copy which is overkill.
  // We're not going to modify the trees, and we're not going to do anything
  // that would invalidate the relcache entry before we're done.
  if (index.rd_indexprs) {
    indexprs = index.rd_indexprs;
  } else {
    indexprs = RelationGetIndexExpressions(index);
  }
  indexpr_item = list_head(indexprs);
  for (let i: number = 1; i <= index.rd_index.indnkeyatts; i++) {
    if (index.rd_index.indkey.values$at(i - 1) === 0) {
      // expression column
      if (indexpr_item === null) {
        throw elog(21, $c, 155, 'GetIndexInputType')("wrong number of index expressions");
      }
      if (i === indexcol) {
        return getBaseType(exprType(indexpr_item.ptr_value));
      }
      indexpr_item = lnext(indexprs, indexpr_item);
    }
  }
  throw elog(21, $c, 161, 'GetIndexInputType')("wrong number of index expressions");
  return InvalidOid; // keep compiler quiet
}

/** Fill in a SpGistTypeDesc struct with info about the specified data type */
export function fillTypeDesc(desc: SpGistTypeDesc, type: Oid): void {
  let tp: HeapTupleData = null;
  let typtup: FormData_pg_type = null;
  desc.type = type;
  tp = SearchSysCache1(TYPEOID, ObjectIdGetDatum(type));
  if (tp === null) {
    throw elog(21, $c, 175, 'fillTypeDesc')("cache lookup failed for type %u", type);
  }
  typtup = FormData_pg_type.of(GETSTRUCT(tp));
  desc.attlen = typtup.typlen;
  desc.attbyval = typtup.typbyval;
  desc.attalign = typtup.typalign;
  desc.attstorage = typtup.typstorage;
  ReleaseSysCache(tp);
}

/**
 * Fetch local cache of AM-specific info about the index, initializing it
 * if necessary
 */
export function spgGetCache(index: RelationData): SpGistCache {
  let cache: SpGistCache = null;
  if (index.rd_amcache === null) {
    let atttype: Oid = 0;
    let procinfo: FmgrInfo = null;
    cache = new SpGistCache();
    // SPGiST must have one key column and can also have INCLUDE columns
    // Get the actual (well, nominal) data type of the key column.  We
    // pass this to the opclass config function so that polymorphic
    // opclasses are possible.
    atttype = GetIndexInputType(index, spgKeyColumn + 1);
    const in_ = new spgConfigIn();
    // Call the config function to get config info for the opclass
    in_.attType = atttype;
    procinfo = index_getprocinfo(index, 1, SPGIST_CONFIG_PROC);
    FunctionCall2Coll(procinfo, index.rd_indcollation[spgKeyColumn], in_ ?? 0, cache ?? 0);
    // If leafType isn't specified, use the declared index column type,
    // which index.c will have derived from the opclass's opcintype.
    // (Although we now make spgvalidate.c warn if these aren't the same,
    // old user-defined opclasses may not set the STORAGE parameter
    // correctly, so believe leafType if it's given.)
    if (cache.leafType === 0) {
      cache.leafType = TupleDescAttr(index.rd_att, spgKeyColumn).atttypid;
      // If index column type is binary-coercible to atttype (for
      // example, it's a domain over atttype), treat it as plain atttype
      // to avoid thinking we need to compress.
      if (cache.leafType !== atttype && IsBinaryCoercible(cache.leafType, atttype)) {
        cache.leafType = atttype;
      }
    }
    // Get the information we need about each relevant datatype
    fillTypeDesc(cache.attType, atttype);
    if (cache.leafType !== atttype) {
      if (!(index_getprocid(index, 1, 6) !== 0)) {
        throw ereport(21, $c, 250, 'spgGetCache')(errcode(50856066), errmsg("compress method must be defined when leaf type is different from input type"));
      }
      fillTypeDesc(cache.attLeafType, cache.leafType);
    } else {
      // Save lookups in this common case
      cache.attLeafType.$set(cache.attType);
    }
    fillTypeDesc(cache.attPrefixType, cache.prefixType);
    fillTypeDesc(cache.attLabelType, cache.labelType);
    // Finally, if it's a real index (not a partitioned one), get the
    // lastUsedPages data from the metapage
    if (index.rd_rel.relkind !== RELKIND_PARTITIONED_INDEX) {
      let metabuffer: Buffer = 0;
      let metadata: SpGistMetaPageData = null;
      metabuffer = ReadBuffer(index, SPGIST_METAPAGE_BLKNO);
      LockBuffer(metabuffer, BUFFER_LOCK_SHARE);
      metadata = SpGistMetaPageData.of(PageGetContents(BufferGetPage(metabuffer)));
      if (metadata.magicNumber !== SPGIST_MAGIC_NUMBER) {
        throw elog(21, $c, 280, 'spgGetCache')("index \"%s\" is not an SP-GiST index", index.rd_rel.relname.data);
      }
      setPlain(cache.lastUsedPages, metadata.lastUsedPages, 64);
      UnlockReleaseBuffer(metabuffer);
    }
    index.rd_amcache = cache;
  } else {
    // assume it's up to date
    cache = index.rd_amcache;
  }
  return cache;
}

/**
 * Compute a tuple descriptor for leaf tuples or index-only-scan result tuples.
 *
 * We can use the relcache's tupdesc as-is in many cases, and it's always
 * OK so far as any INCLUDE columns are concerned.  However, the entry for
 * the key column has to match leafType in the first case or attType in the
 * second case.  While the relcache's tupdesc *should* show leafType, this
 * might not hold for legacy user-defined opclasses, since before v14 they
 * were not allowed to declare their true storage type in CREATE OPCLASS.
 * Also, attType can be different from what is in the relcache.
 *
 * This function gives back either a pointer to the relcache's tupdesc
 * if that is suitable, or a palloc'd copy that's been adjusted to match
 * the specified key column type.  We can avoid doing any catalog lookups
 * here by insisting that the caller pass an SpGistTypeDesc not just an OID.
 */
export function getSpGistTupleDesc(index: RelationData, keyType: SpGistTypeDesc): TupleDescData {
  let outTupDesc: TupleDescData = null;
  let att: FormData_pg_attribute = null;
  if (keyType.type === TupleDescAttr(index.rd_att, spgKeyColumn).atttypid) {
    outTupDesc = index.rd_att;
  } else {
    outTupDesc = CreateTupleDescCopy(index.rd_att);
    att = TupleDescAttr(outTupDesc, spgKeyColumn);
    // It's sufficient to update the type-dependent fields of the column
    att.atttypid = keyType.type;
    att.atttypmod = -1;
    att.attlen = keyType.attlen;
    att.attbyval = keyType.attbyval;
    att.attalign = keyType.attalign;
    att.attstorage = keyType.attstorage;
    // We shouldn't need to bother with making these valid:
    att.attcompression = InvalidCompressionMethod;
    att.attcollation = InvalidOid;
    populate_compact_attribute(outTupDesc, spgKeyColumn);
    TupleDescFinalize(outTupDesc);
  }
  return outTupDesc;
}

/** Initialize SpGistState for working with the given index */
export function initSpGistState(state_: SpGistState, index: RelationData): void {
  let cache: SpGistCache = null;
  state_.index = index;
  // Get cached static information about index
  cache = spgGetCache(index);
  assignAs(spgConfigOut, state_.config, cache);
  state_.attType.$set(cache.attType);
  state_.attLeafType.$set(cache.attLeafType);
  state_.attPrefixType.$set(cache.attPrefixType);
  state_.attLabelType.$set(cache.attLabelType);
  // Ensure we have a valid descriptor for leaf tuples
  state_.leafTupDesc = getSpGistTupleDesc(state_.index, state_.attLeafType);
  // Make workspace for constructing dead tuples
  state_.deadTupleStorage = palloc0(SGDTSIZE);
  // Set horizon XID to use in redirection tuples.  Use our own XID if we
  // have one, else use InvalidTransactionId.  The latter case can happen in
  // VACUUM or REINDEX CONCURRENTLY, and in neither case would it be okay to
  // force an XID to be assigned.  VACUUM won't create any redirection
  // tuples anyway, but REINDEX CONCURRENTLY can.  Fortunately, REINDEX
  // CONCURRENTLY doesn't mark the index valid until the end, so there could
  // never be any concurrent scans "in flight" to a redirection tuple it has
  // inserted.  And it locks out VACUUM until the end, too.  So it's okay
  // for VACUUM to immediately expire a redirection tuple that contains an
  // invalid xid.
  state_.redirectXid = GetTopTransactionIdIfAny();
  // Assume we're not in an index build (spgbuild will override)
  state_.isBuild = false;
}

/**
 * Allocate a new page (either by recycling, or by extending the index file).
 *
 * The returned buffer is already pinned and exclusive-locked.
 * Caller is responsible for initializing the page by calling SpGistInitBuffer.
 */
export function SpGistNewBuffer(index: RelationData): Buffer {
  let buffer: Buffer = 0;
  // First, try to get a page from FSM
  for (;;) {
    const blkno: BlockNumber = GetFreeIndexPage(index);
    if (blkno === InvalidBlockNumber) {
      break;
    }
    // nothing known to FSM
    // The fixed pages shouldn't ever be listed in FSM, but just in case
    // one is, ignore it.
    if (blkno <= 2) {
      continue;
    }
    buffer = ReadBuffer(index, blkno);
    // We have to guard against the possibility that someone else already
    // recycled this page; the buffer may be locked if so.
    if (ConditionalLockBuffer(buffer)) {
      const page: Ptr = BufferGetPage(buffer);
      if (PageIsNew(page)) {
        return buffer; // OK to use, if never initialized
      }
      if ((SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0 || PageIsEmpty(page)) {
        return buffer; // OK to use
      }
      LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
    }
    // Can't use it, so release buffer and try again
    ReleaseBuffer(buffer);
  }
  buffer = ExtendBufferedRel(struct(BufferManagerRelation, { rel: index }), MAIN_FORKNUM, null, EB_LOCK_FIRST);
  return buffer;
}

/**
 * Update index metapage's lastUsedPages info from local cache, if possible
 *
 * Updating meta page isn't critical for index working, so
 * 1 use ConditionalLockBuffer to improve concurrency
 * 2 don't WAL-log metabuffer changes to decrease WAL traffic
 */
export function SpGistUpdateMetaPage(index: RelationData): void {
  const cache: SpGistCache = index.rd_amcache;
  if (cache !== null) {
    let metabuffer: Buffer = 0;
    metabuffer = ReadBuffer(index, SPGIST_METAPAGE_BLKNO);
    if (ConditionalLockBuffer(metabuffer)) {
      const metapage: Ptr = BufferGetPage(metabuffer);
      const metadata: SpGistMetaPageData = SpGistMetaPageData.of(PageGetContents(metapage));
      setPlain(metadata.lastUsedPages, cache.lastUsedPages, 64);
      // Set pd_lower just past the end of the metadata.  This is
      // essential, because without doing so, metadata will be lost if
      // xlog.c compresses the page.  (We must do this here because
      // pre-v11 versions of PG did not set the metapage's pd_lower
      // correctly, so a pg_upgraded index might contain the wrong
      // value.)
      PageHeaderData.of(metapage).pd_lower = metadata.$add(SpGistMetaPageData.$size).$o - metapage.$o & 0xffff;
      MarkBufferDirty(metabuffer);
      UnlockReleaseBuffer(metabuffer);
    } else {
      ReleaseBuffer(metabuffer);
    }
  }
}

// Macro to select proper element of lastUsedPages cache depending on flags

// Masking flags with SPGIST_CACHED_PAGES is just for paranoia's sake

/**
 * Allocate and initialize a new buffer of the type and parity specified by
 * flags.  The returned buffer is already pinned and exclusive-locked.
 *
 * When requesting an inner page, if we get one with the wrong parity,
 * we just release the buffer and try again.  We will get a different page
 * because GetFreeIndexPage will have marked the page used in FSM.  The page
 * is entered in our local lastUsedPages cache, so there's some hope of
 * making use of it later in this session, but otherwise we rely on VACUUM
 * to eventually re-enter the page in FSM, making it available for recycling.
 * Note that such a page does not get marked dirty here, so unless it's used
 * fairly soon, the buffer will just get discarded and the page will remain
 * as it was on disk.
 *
 * When we return a buffer to the caller, the page is *not* entered into
 * the lastUsedPages cache; we expect the caller will do so after it's taken
 * whatever space it will use.  This is because after the caller has used up
 * some space, the page might have less space than whatever was cached already
 * so we'd rather not trash the old cache entry.
 */
export function allocNewBuffer(index: RelationData, flags: number): Buffer {
  const cache: SpGistCache = spgGetCache(index);
  let pageflags: number = 0;
  if ((flags & 0x3) === 0x3) {
    pageflags |= SPGIST_LEAF;
  }
  if (flags & 0x4) {
    pageflags |= SPGIST_NULLS;
  }
  for (;;) {
    let buffer: Buffer = 0;
    buffer = SpGistNewBuffer(index);
    SpGistInitBuffer(buffer, pageflags);
    if (pageflags & SPGIST_LEAF) {
      // Leaf pages have no parity concerns, so just use it
      return buffer;
    } else {
      const blkno: BlockNumber = BufferGetBlockNumber(buffer);
      let blkFlags: number = blkno % 3 | 0;
      if ((flags & GBUF_PARITY_MASK) === blkFlags) {
        // Page has right parity, use it
        return buffer;
      } else {
        // Page has wrong parity, record it in cache and try again
        if (pageflags & SPGIST_NULLS) {
          blkFlags |= GBUF_NULLS;
        }
        SpGistLastUsedPage.at(cache.lastUsedPages.cachedPage, blkFlags).blkno = blkno;
        SpGistLastUsedPage.at(cache.lastUsedPages.cachedPage, blkFlags).freeSpace = PageGetExactFreeSpace(BufferGetPage(buffer)) | 0;
        UnlockReleaseBuffer(buffer);
      }
    }
  }
}

/**
 * Get a buffer of the type and parity specified by flags, having at least
 * as much free space as indicated by needSpace.  We use the lastUsedPages
 * cache to assign the same buffer previously requested when possible.
 * The returned buffer is already pinned and exclusive-locked.
 *
 * *isNew is set true if the page was initialized here, false if it was
 * already valid.
 */
export function SpGistGetBuffer(index: RelationData, flags: number, needSpace: number, isNew: Arr<boolean>): Buffer {
  const cache: SpGistCache = spgGetCache(index);
  let lup: SpGistLastUsedPage = null;
  // Bail out if even an empty page wouldn't meet the demand
  if (needSpace > SPGIST_PAGE_CAPACITY) {
    throw elog(21, $c, 575, 'SpGistGetBuffer')("desired SPGiST tuple size is too big");
  }
  // If possible, increase the space request to include relation's
  // fillfactor.  This ensures that when we add unrelated tuples to a page,
  // we try to keep 100-fillfactor% available for adding tuples that are
  // related to the ones already on it.  But fillfactor mustn't cause an
  // error for requests that would otherwise be legal.
  needSpace += Math.trunc(8192 * (100 - (index.rd_options ? SpGistOptions.of(index.rd_options).fillfactor : 80)) / 100);
  needSpace = (needSpace < 8160 ? needSpace : 8160) | 0;
  // Get the cache entry for this flags setting
  lup = SpGistLastUsedPage.at(cache.lastUsedPages.cachedPage, (flags >>> 0) % 8);
  // If we have nothing cached, just turn it over to allocNewBuffer
  if (lup.blkno === InvalidBlockNumber) {
    isNew[0] = true;
    return allocNewBuffer(index, flags);
  }
  // fixed pages should never be in cache
  // If cached freeSpace isn't enough, don't bother looking at the page
  if (lup.freeSpace >= needSpace) {
    let buffer: Buffer = 0;
    let page: Ptr = null;
    buffer = ReadBuffer(index, lup.blkno);
    if (!ConditionalLockBuffer(buffer)) {
      // buffer is locked by another process, so return a new buffer
      ReleaseBuffer(buffer);
      isNew[0] = true;
      return allocNewBuffer(index, flags);
    }
    page = BufferGetPage(buffer);
    if (PageIsNew(page) || (SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0 || PageIsEmpty(page)) {
      // OK to initialize the page
      let pageflags: number = 0;
      if ((flags & 0x3) === 0x3) {
        pageflags |= SPGIST_LEAF;
      }
      if (flags & 0x4) {
        pageflags |= SPGIST_NULLS;
      }
      SpGistInitBuffer(buffer, pageflags);
      lup.freeSpace = PageGetExactFreeSpace(page) - needSpace | 0;
      isNew[0] = true;
      return buffer;
    }
    // Check that page is of right type and has enough space.  We must
    // recheck this since our cache isn't necessarily up to date.
    if (((flags & 0x3) === 0x3 ? SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 4 : +((SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 4) === 0)) !== 0 && (flags & 0x4 ? SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 8 : +((SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 8) === 0)) !== 0) {
      const freeSpace: number = PageGetExactFreeSpace(page) | 0;
      if (freeSpace >= needSpace) {
        // Success, update freespace info and return the buffer
        lup.freeSpace = freeSpace - needSpace;
        isNew[0] = false;
        return buffer;
      }
    }
    // fallback to allocation of new buffer
    UnlockReleaseBuffer(buffer);
  }
  // No success with cache, so return a new buffer
  isNew[0] = true;
  return allocNewBuffer(index, flags);
}

/**
 * Update lastUsedPages cache when done modifying a page.
 *
 * We update the appropriate cache entry if it already contained this page
 * (its freeSpace is likely obsolete), or if this page has more space than
 * whatever we had cached.
 */
export function SpGistSetLastUsedPage(index: RelationData, buffer: Buffer): void {
  const cache: SpGistCache = spgGetCache(index);
  let lup: SpGistLastUsedPage = null;
  let freeSpace: number = 0;
  const page: Ptr = BufferGetPage(buffer);
  const blkno: BlockNumber = BufferGetBlockNumber(buffer);
  let flags: number = 0;
  // Never enter fixed pages (root pages) in cache, though
  if (blkno <= 2) {
    return;
  }
  if (SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 4) {
    flags = GBUF_LEAF;
  } else {
    flags = blkno % 3 | 0;
  }
  if (SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 8) {
    flags |= GBUF_NULLS;
  }
  lup = SpGistLastUsedPage.at(cache.lastUsedPages.cachedPage, (flags >>> 0) % 8);
  freeSpace = PageGetExactFreeSpace(page) | 0;
  if (lup.blkno === InvalidBlockNumber || lup.blkno === blkno || lup.freeSpace < freeSpace) {
    lup.blkno = blkno;
    lup.freeSpace = freeSpace;
  }
}

/** Initialize an SPGiST page to empty, with specified flags */
export function SpGistInitPage(page: Ptr, f: number): void {
  let opaque: SpGistPageOpaqueData = null;
  PageInit(page, BLCKSZ, SpGistPageOpaqueData.$size);
  opaque = SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  opaque.flags = f;
  opaque.spgist_page_id = SPGIST_PAGE_ID;
}

/** Initialize a buffer's page to empty, with specified flags */
export function SpGistInitBuffer(b: Buffer, f: number): void {
  SpGistInitPage(BufferGetPage(b), f);
}

/** Initialize metadata page */
export function SpGistInitMetapage(page: Ptr): void {
  let metadata: SpGistMetaPageData = null;
  let i: number = 0;
  SpGistInitPage(page, SPGIST_META);
  metadata = SpGistMetaPageData.of(PageGetContents(page));
  memset(metadata, 0, SpGistMetaPageData.$size);
  metadata.magicNumber = SPGIST_MAGIC_NUMBER;
  // initialize last-used-page cache to empty
  for (i = 0; i < SPGIST_CACHED_PAGES; i++) {
    SpGistLastUsedPage.at(metadata.lastUsedPages.cachedPage, i).blkno = InvalidBlockNumber;
  }
  // Set pd_lower just past the end of the metadata.  This is essential,
  // because without doing so, metadata will be lost if xlog.c compresses
  // the page.
  PageHeaderData.of(page).pd_lower = metadata.$add(SpGistMetaPageData.$size).$o - page.$o & 0xffff;
}

/** reloptions processing for SPGiST */
let spgoptions$tab: relopt_parse_elt[] = structArray(relopt_parse_elt, 1, [{ optname: $("fillfactor"), opttype: RELOPT_TYPE_INT, offset: 4 /* fillfactor */ }]);

export function spgoptions(reloptions: Datum, validate: boolean): Ptr {
  return build_reloptions(reloptions, validate, RELOPT_KIND_SPGIST, SpGistOptions.$size, firstOf(spgoptions$tab), 1);
}

/**
 * Get the space needed to store a non-null datum of the indicated type
 * in an inner tuple (that is, as a prefix or node label).
 * Note the result is already rounded up to a MAXALIGN boundary.
 * Here we follow the convention that pass-by-val types are just stored
 * in their Datum representation (compare memcpyInnerDatum).
 */
export function SpGistGetInnerTypeSize(att: SpGistTypeDesc, datum: Datum): number {
  let size: number = 0;
  if (att.attbyval) {
    size = 8;
  } else if (att.attlen > 0) {
    size = att.attlen >>> 0;
  } else {
    size = VARSIZE_ANY(DatumGetPointer(datum)) >>> 0;
  }
  return alignDown(size + 7, 8) >>> 0;
}

/** Copy the given non-null datum to *target, in the inner-tuple case */
export function memcpyInnerDatum(target: any, att: SpGistTypeDesc, datum_in: Datum): void {
  const datum = [datum_in];
  let size: number = 0;
  if (att.attbyval) {
    putDatum8(target, datum[0], att.attlen);
  } else {
    size = (att.attlen > 0 ? att.attlen : VARSIZE_ANY(DatumGetPointer(datum[0]))) >>> 0;
    copyAs(target, "any", DatumGetPointer(datum[0]), "any", size);
  }
}

/**
 * Compute space required for a leaf tuple holding the given data.
 *
 * This must match the size-calculation portion of spgFormLeafTuple.
 */
export function SpGistGetLeafTupleSize(tupleDescriptor: TupleDescData, datums: Arr<Datum>, isnulls: Arr<boolean>): number {
  let size: number = 0;
  let data_size: number = 0;
  let needs_null_mask: boolean = false;
  const natts: number = tupleDescriptor.natts;
  // Decide whether we need a nulls bitmask.
  //
  // If there is only a key attribute (natts == 1), never use a bitmask, for
  // compatibility with the pre-v14 layout of leaf tuples.  Otherwise, we
  // need one if any attribute is null.
  if (natts > 1) {
    for (let i: number = 0; i < natts; i++) {
      if (isnulls[i]) {
        needs_null_mask = true;
        break;
      }
    }
  }
  // Calculate size of the data part; same as for heap tuples.
  data_size = heap_compute_data_size(tupleDescriptor, datums, isnulls);
  // Compute total size.
  size = needs_null_mask ? 16 : 16;
  size += data_size;
  size = alignDown(size + 7, 8);
  // Ensure that we can replace the tuple with a dead tuple later. This test
  // is unnecessary when there are any non-null attributes, but be safe.
  if (size < SGDTSIZE) {
    size = SGDTSIZE;
  }
  return size;
}

/** Construct a leaf tuple containing the given heap TID and datum values */
export function spgFormLeafTuple(state_: SpGistState, heapPtr: ItemPointerData, datums: Arr<Datum>, isnulls: Arr<boolean>): SpGistLeafTupleData {
  let tup: SpGistLeafTupleData = null;
  const tupleDescriptor: TupleDescData = state_.leafTupDesc;
  let size: number = 0;
  let hoff: number = 0;
  let data_size: number = 0;
  let needs_null_mask: boolean = false;
  const natts: number = tupleDescriptor.natts;
  let tp: Ptr = null; // ptr to tuple data
  const tupmask = [0]; // unused heap_fill_tuple output
  // Decide whether we need a nulls bitmask.
  //
  // If there is only a key attribute (natts == 1), never use a bitmask, for
  // compatibility with the pre-v14 layout of leaf tuples.  Otherwise, we
  // need one if any attribute is null.
  if (natts > 1) {
    for (let i: number = 0; i < natts; i++) {
      if (isnulls[i]) {
        needs_null_mask = true;
        break;
      }
    }
  }
  // Calculate size of the data part; same as for heap tuples.
  data_size = heap_compute_data_size(tupleDescriptor, datums, isnulls);
  // Compute total size.
  hoff = needs_null_mask ? 16 : 16;
  size = hoff + data_size;
  size = alignDown(size + 7, 8);
  // Ensure that we can replace the tuple with a dead tuple later. This test
  // is unnecessary when there are any non-null attributes, but be safe.
  if (size < SGDTSIZE) {
    size = SGDTSIZE;
  }
  // OK, form the tuple
  tup = SpGistLeafTupleData.palloc(size);
  tup.size = size >>> 0;
  tup.t_info = (tup.t_info & 0xc000 | 0) & 0xffff;
  setPlain(tup.heapPtr, heapPtr, 6);
  tp = tup.$add(hoff);
  if (needs_null_mask) {
    let bp: Ptr = null; // ptr to null bitmap in tuple
    // Set nullmask presence bit in SpGistLeafTuple header
    tup.t_info = (tup.t_info & 0x7fff | 0x8000) & 0xffff;
    // Fill the data area and null mask
    bp = tup.$add(SpGistLeafTupleData.$size);
    heap_fill_tuple(tupleDescriptor, datums, isnulls, tp, data_size, tupmask, bp);
  } else if (natts > 1 || !isnulls[spgKeyColumn]) {
    // Fill data area only
    heap_fill_tuple(tupleDescriptor, datums, isnulls, tp, data_size, tupmask, null);
  }
  // otherwise we have no data, nor a bitmap, to fill
  return tup;
}

/**
 * Construct a node (to go into an inner tuple) containing the given label
 *
 * Note that the node's downlink is just set invalid here.  Caller will fill
 * it in later.
 */
export function spgFormNodeTuple(state_: SpGistState, label: Datum, isnull: boolean): IndexTupleData {
  let tup: IndexTupleData = null;
  let size: number = 0;
  let infomask: number = 0;
  // compute space needed (note result is already maxaligned)
  size = SGNTHDRSZ;
  if (!isnull) {
    size = (size + SpGistGetInnerTypeSize(state_.attLabelType, label)) >>> 0;
  }
  // Here we make sure that the size will fit in the field reserved for it
  // in t_info.
  if ((size & INDEX_SIZE_MASK) !== size) {
    throw ereport(21, $c, 975, 'spgFormNodeTuple')(errcode(261), errmsg("index row requires %zu bytes, maximum size is %zu", size, 0x1fff));
  }
  tup = IndexTupleData.palloc(size);
  if (isnull) {
    infomask |= INDEX_NULL_MASK;
  }
  // we don't bother setting the INDEX_VAR_MASK bit
  infomask |= size;
  tup.t_info = infomask;
  // The TID field will be filled in later
  ItemPointerSetInvalid(tup);
  if (!isnull) {
    memcpyInnerDatum(tup.$add(8), state_.attLabelType, label);
  }
  return tup;
}

/** Construct an inner tuple containing the given prefix and node array */
export function spgFormInnerTuple(state_: SpGistState, hasPrefix: boolean, prefix: Datum, nNodes: number, nodes: Arr<IndexTupleData>): SpGistInnerTupleData {
  let $tmp: Ptr;
  let tup: SpGistInnerTupleData = null;
  let size: number = 0;
  let prefixSize: number = 0;
  let i: number = 0;
  let ptr$: Mem = null, ptr = 0;
  // Compute size needed
  if (hasPrefix) {
    prefixSize = SpGistGetInnerTypeSize(state_.attPrefixType, prefix);
  } else {
    prefixSize = 0;
  }
  size = SGITHDRSZ + prefixSize >>> 0;
  // Note: we rely on node tuple sizes to be maxaligned already
  for (i = 0; i < nNodes; i++) {
    size = size + IndexTupleSize(nodes[i]) >>> 0;
  }
  // Ensure that we can replace the tuple with a dead tuple later.  This
  // test is unnecessary given current tuple layouts, but let's be safe.
  if (size < SGDTSIZE) {
    size = SGDTSIZE;
  }
  // Inner tuple should be small enough to fit on a page
  if (size > SPGIST_PAGE_CAPACITY - ItemIdData.$size) {
    throw ereport(21, $c, 1033, 'spgFormInnerTuple')(errcode(261), errmsg("SP-GiST inner tuple size %zu exceeds maximum %zu", size, 8156), errhint("Values larger than a buffer page cannot be indexed."));
  }
  // Check for overflow of header fields --- probably can't fail if the
  // above succeeded, but let's be paranoid
  if (size > SGITMAXSIZE || prefixSize > SGITMAXPREFIXSIZE || nNodes > SGITMAXNNODES) {
    throw elog(21, $c, 1047, 'spgFormInnerTuple')("SPGiST inner tuple header field is too small");
  }
  // OK, form the tuple
  tup = SpGistInnerTupleData.palloc(size);
  tup.nNodes = nNodes >>> 0;
  tup.prefixSize = prefixSize;
  tup.size = size & 0xffff;
  if (hasPrefix) {
    memcpyInnerDatum(tup.prefixSize | 0 ? tup.$add(8) : null, state_.attPrefixType, prefix);
  }
  ptr$ = memOf($tmp = IndexTupleData.from(tup, 8 + (tup.prefixSize | 0))), ptr = offOf($tmp);
  for (i = 0; i < nNodes; i++) {
    const node: IndexTupleData = nodes[i];
    memcpy(ptrTo(ptr$, ptr), node, IndexTupleSize(node));
    ptr += IndexTupleSize(node);
  }
  return tup;
}

/**
 * Construct a "dead" tuple to replace a tuple being deleted.
 *
 * The state can be SPGIST_REDIRECT, SPGIST_DEAD, or SPGIST_PLACEHOLDER.
 * For a REDIRECT tuple, a pointer (blkno+offset) must be supplied, and
 * the xid field is filled in automatically.
 *
 * This is called in critical sections, so we don't use palloc; the tuple
 * is built in preallocated storage.  It should be copied before another
 * call with different parameters can occur.
 */
export function spgFormDeadTuple(state_: SpGistState, tupstate: number, blkno: BlockNumber, offnum: OffsetNumber): SpGistDeadTupleData {
  const tuple: SpGistDeadTupleData = SpGistDeadTupleData.of(state_.deadTupleStorage);
  tuple.tupstate = tupstate >>> 0;
  tuple.size = SGDTSIZE;
  tuple.t_info = (tuple.t_info & 0xc000 | 0) & 0xffff;
  if (tupstate === SPGIST_REDIRECT) {
    ItemPointerSet(tuple.pointer, blkno, offnum);
    tuple.xid = state_.redirectXid;
  } else {
    ItemPointerSetInvalid(tuple.pointer);
    tuple.xid = InvalidTransactionId;
  }
  return tuple;
}

/**
 * Convert an SPGiST leaf tuple into Datum/isnull arrays.
 *
 * The caller must allocate sufficient storage for the output arrays.
 * (INDEX_MAX_KEYS entries should be enough.)
 */
export function spgDeformLeafTuple(tup: SpGistLeafTupleData, tupleDescriptor: TupleDescData, datums: Arr<Datum>, isnulls: Arr<boolean>, keyColumnIsNull: boolean): void {
  const hasNullsMask: boolean = (tup.t_info & 0x8000 ? 1 : 0) !== 0;
  let tp: Ptr = null; // ptr to tuple data
  let bp: Ptr = null; // ptr to null bitmap in tuple
  if (keyColumnIsNull && tupleDescriptor.natts === 1) {
    // Trivial case: there is only the key attribute and we're in a nulls
    // tree.  The hasNullsMask bit in the tuple header should not be set
    // (and thus we can't use index_deform_tuple_internal), but
    // nonetheless the result is NULL.
    //
    // Note: currently this is dead code, because noplace calls this when
    // there is only the key attribute.  But we should cover the case.
    datums[spgKeyColumn] = 0;
    isnulls[spgKeyColumn] = true;
    return;
  }
  tp = tup.$add(hasNullsMask ? 16 : 16);
  bp = tup.$add(SpGistLeafTupleData.$size);
  index_deform_tuple_internal(tupleDescriptor, datums, isnulls, tp, bp, +hasNullsMask);
  // Key column isnull value from the tuple should be consistent with
  // keyColumnIsNull flag from the caller.
}

/**
 * Extract the label datums of the nodes within innerTuple
 *
 * Returns NULL if label datums are NULLs
 */
export function spgExtractNodeLabels(state_: SpGistState, innerTuple: SpGistInnerTupleData): Arr<Datum> {
  let nodeLabels: Arr<Datum> = null;
  let i: number = 0;
  let node: IndexTupleData = null;
  // Either all the labels must be NULL, or none.
  node = IndexTupleData.from(innerTuple, 8 + (innerTuple.prefixSize | 0));
  if (IndexTupleHasNulls(node)) {
    for (i = 0, node = IndexTupleData.from(innerTuple, 8 + (innerTuple.prefixSize | 0)); i < (innerTuple.nNodes | 0); i++, node = IndexTupleData.from(node, IndexTupleSize(node))) {
      if (!IndexTupleHasNulls(node)) {
        throw elog(21, $c, 1172, 'spgExtractNodeLabels')("some but not all node labels are null in SPGiST inner tuple");
      }
    }
    // They're all null, so just return NULL
    return null;
  } else {
    nodeLabels = newArray<Datum>(innerTuple.nNodes, 0);
    for (i = 0, node = IndexTupleData.from(innerTuple, 8 + (innerTuple.prefixSize | 0)); i < (innerTuple.nNodes | 0); i++, node = IndexTupleData.from(node, IndexTupleSize(node))) {
      if (IndexTupleHasNulls(node)) {
        throw elog(21, $c, 1183, 'spgExtractNodeLabels')("some but not all node labels are null in SPGiST inner tuple");
      }
      nodeLabels[i] = state_.attLabelType.attbyval ? getDatum8(node.$add(8), state_.attLabelType.attlen) : node.$add(8);
    }
    return nodeLabels;
  }
}

/**
 * Add a new item to the page, replacing a PLACEHOLDER item if possible.
 * Return the location it's inserted at, or InvalidOffsetNumber on failure.
 *
 * If startOffset isn't NULL, we start searching for placeholders at
 * *startOffset, and update that to the next place to search.  This is just
 * an optimization for repeated insertions.
 *
 * If errorOK is false, we throw error when there's not enough room,
 * rather than returning InvalidOffsetNumber.
 */
export function SpGistPageAddNewItem(state_: SpGistState, page: Ptr, item: any, size: number, startOffset: Arr<OffsetNumber>, errorOK: boolean): OffsetNumber {
  const opaque: SpGistPageOpaqueData = SpGistPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  let i: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let offnum: OffsetNumber = 0;
  if (opaque.nPlaceholder > 0 && PageGetExactFreeSpace(page) + SGDTSIZE >= alignDown(size + 7, 8)) {
    // Try to replace a placeholder
    maxoff = PageGetMaxOffsetNumber(page);
    offnum = InvalidOffsetNumber;
    for (;;) {
      if (startOffset !== null && startOffset[0] !== InvalidOffsetNumber) {
        i = startOffset[0];
      } else {
        i = FirstOffsetNumber;
      }
      for (; i <= maxoff; i++) {
        const it: SpGistDeadTupleData = SpGistDeadTupleData.of(PageGetItem(page, PageGetItemId(page, i)));
        if ((it.tupstate | 0) === SPGIST_PLACEHOLDER) {
          offnum = i;
          break;
        }
      }
      // Done if we found a placeholder
      if (offnum !== InvalidOffsetNumber) {
        break;
      }
      if (startOffset !== null && startOffset[0] !== InvalidOffsetNumber) {
        // Hint was no good, re-search from beginning
        startOffset[0] = InvalidOffsetNumber;
        continue;
      }
      // Hmm, no placeholder found?
      opaque.nPlaceholder = 0;
      break;
    }
    if (offnum !== InvalidOffsetNumber) {
      // Replace the placeholder tuple
      PageIndexTupleDelete(page, offnum);
      offnum = PageAddItemExtended(page, item, size, offnum, 0);
      // We should not have failed given the size check at the top of
      // the function, but test anyway.  If we did fail, we must PANIC
      // because we've already deleted the placeholder tuple, and
      // there's no other way to keep the damage from getting to disk.
      if (offnum !== InvalidOffsetNumber) {
        opaque.nPlaceholder = opaque.nPlaceholder - 1;
        if (startOffset) {
          startOffset[0] = offnum + 1 & 0xffff;
        }
      } else {
        throw elog(24, $c, 1272, 'SpGistPageAddNewItem')("failed to add item of size %zu to SPGiST index page", size);
      }
      return offnum;
    }
  }
  // No luck in replacing a placeholder, so just add it to the page
  offnum = PageAddItemExtended(page, item, size, 0, 0);
  if (offnum === InvalidOffsetNumber && !errorOK) {
    throw elog(21, $c, 1284, 'SpGistPageAddNewItem')("failed to add item of size %zu to SPGiST index page", size);
  }
  return offnum;
}

/**
 * spgproperty() -- Check boolean properties of indexes.
 *
 * This is optional for most AMs, but is required for SP-GiST because the core
 * property code doesn't support AMPROP_DISTANCE_ORDERABLE.
 */
export function spgproperty(index_oid: Oid, attno: number, prop: IndexAMProperty, propname: Ptr, res: Arr<boolean>, isnull: Arr<boolean>): boolean {
  let opclass: Oid = 0;
  const opfamily = [0];
  const opcintype = [0];
  let catlist: CatCList = null;
  let i: number = 0;
  // Only answer column-level inquiries
  if (attno === 0) {
    return false;
  }
  switch (prop) {
    case AMPROP_DISTANCE_ORDERABLE:
      break;
    default:
      return false;
  }
  // Currently, SP-GiST distance-ordered scans require that there be a
  // distance operator in the opclass with the default types. So we assume
  // that if such an operator exists, then there's a reason for it.
  // First we need to know the column's opclass.
  opclass = get_index_column_opclass(index_oid, attno);
  if (opclass === 0) {
    isnull[0] = true;
    return true;
  }
  // Now look up the opclass family and input datatype.
  if (!get_opclass_opfamily_and_input_type(opclass, opfamily, opcintype)) {
    isnull[0] = true;
    return true;
  }
  // And now we can check whether the operator is provided.
  catlist = SearchSysCacheList(AMOPSTRATEGY, 1, ObjectIdGetDatum(opfamily[0]), 0, 0);
  res[0] = false;
  for (i = 0; i < catlist.n_members; i++) {
    const amoptup: HeapTupleData = catlist.members[i].tuple;
    const amopform: FormData_pg_amop = FormData_pg_amop.of(GETSTRUCT(amoptup));
    if (amopform.amoppurpose === AMOP_ORDER && (amopform.amoplefttype === opcintype[0] || amopform.amoprighttype === opcintype[0]) && opfamily_can_sort_type(amopform.amopsortfamily, get_op_rettype(amopform.amopopr))) {
      res[0] = true;
      break;
    }
  }
  ReleaseCatCacheList(catlist);
  isnull[0] = false;
  return true;
}
