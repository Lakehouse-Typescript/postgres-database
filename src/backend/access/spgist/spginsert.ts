// spginsert.c
//   Externally visible index creation/insertion routines
//
// All the actual insertion logic is in spgdoinsert.c.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/spgist/spginsert.c
import { spgdoinsert } from './spgdoinsert.ts';
import { SpGistInitBuffer, SpGistInitMetapage, SpGistInitPage, SpGistNewBuffer, SpGistUpdateMetaPage, initSpGistState } from './spgutils.ts';
import { wal_level } from '../transam/xlog.ts';
import { log_newpage_range } from '../transam/xloginsert.ts';
import { MarkBufferDirty, RelationGetNumberOfBlocksInFork, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { smgr_bulk_finish, smgr_bulk_get_buf, smgr_bulk_start_rel, smgr_bulk_write } from '../../storage/smgr/bulk_write.ts';
import { CritSectionCount, set_CritSectionCount } from '../../utils/init/globals.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset } from '../../utils/mmgr/mcxt.ts';
import { IndexBuildResult } from '../../../include/access/genam.ts';
import { spgConfigOut } from '../../../include/access/spgist.ts';
import { SPGIST_LEAF, SPGIST_METAPAGE_BLKNO, SPGIST_NULLS, SPGIST_NULL_BLKNO, SPGIST_ROOT_BLKNO, SpGistState, SpGistTypeDesc } from '../../../include/access/spgist_private.ts';
import { table_index_build_scan } from '../../../include/access/tableam.inline.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { INIT_FORKNUM, MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { BufferGetPage } from '../../../include/storage/bufmgr.inline.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, bare, elemAt } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { AllocSetContextCreateInternal } from '../../../runtime/memory.ts';
import type { BulkWriteState } from '../../storage/smgr/bulk_write.ts';
import type { IndexUniqueCheck } from '../../../include/access/genam.ts';
import type { PGIOAlignedBlock } from '../../../include/c.ts';
import type { IndexInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { ItemPointerData } from '../../../include/storage/itemptr.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export class SpGistBuildState extends bare(SpGistState) {
  /** total number of tuples indexed */
  indtuples: bigint = 0n;
  /** per-tuple temporary context */
  tmpCtx: MemoryContextData = null;
  constructor() { super(); this.index = null; this.config = new spgConfigOut(); this.attType = new SpGistTypeDesc(); this.attLeafType = new SpGistTypeDesc(); this.attPrefixType = new SpGistTypeDesc(); this.attLabelType = new SpGistTypeDesc(); this.leafTupDesc = null; this.deadTupleStorage = null; this.redirectXid = 0; this.isBuild = false; }
  $copy(s: any): void { super.$copy(s); this.indtuples = s.indtuples; this.tmpCtx = s.tmpCtx; }
  $clear(): void { super.$clear(); this.indtuples = 0n; this.tmpCtx = null; }
  static at(p: SpGistBuildState, i: number): SpGistBuildState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["indtuples", 96, "i64", 0], ["tmpCtx", 104, "ptr", 0]];
}

/** For error reports. */
const $c = 'spginsert.c';

// SPGiST's working state

// total number of tuples indexed

// per-tuple temporary context

/** Callback to process one heap tuple during table_index_build_scan */
export function spgistBuildCallback(index: RelationData, tid: ItemPointerData, values: Arr<Datum>, isnull: Arr<boolean>, tupleIsAlive: boolean, state_: any): void {
  const buildstate: SpGistBuildState = state_;
  let oldCtx: MemoryContextData = null;
  // Work in temp context, and reset it after each tuple
  oldCtx = MemoryContextSwitchTo(buildstate.tmpCtx);
  // Even though no concurrent insertions can be happening, we still might
  // get a buffer-locking failure due to bgwriter or checkpointer taking a
  // lock on some buffer.  So we need to be willing to retry.  We can flush
  // any temp data when retrying.
  while (!spgdoinsert(index, buildstate, tid, values, isnull)) {
    MemoryContextReset(buildstate.tmpCtx);
  }
  // Update total tuple count
  buildstate.indtuples = BigInt.asIntN(64, buildstate.indtuples + 1n);
  MemoryContextSwitchTo(oldCtx);
  MemoryContextReset(buildstate.tmpCtx);
}

/** Build an SP-GiST index. */
export function spgbuild(heap: RelationData, index: RelationData, indexInfo: IndexInfo): IndexBuildResult {
  let result: IndexBuildResult = null;
  let reltuples: number = 0;
  let metabuffer: Buffer = 0;
  let rootbuffer: Buffer = 0;
  let nullbuffer: Buffer = 0;
  if (RelationGetNumberOfBlocksInFork(index, MAIN_FORKNUM) !== 0) {
    throw elog(21, $c, 83, 'spgbuild')("index \"%s\" already contains data", index.rd_rel.relname.data);
  }
  // Initialize the meta page and root pages
  metabuffer = SpGistNewBuffer(index);
  rootbuffer = SpGistNewBuffer(index);
  nullbuffer = SpGistNewBuffer(index);
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  SpGistInitMetapage(BufferGetPage(metabuffer));
  MarkBufferDirty(metabuffer);
  SpGistInitBuffer(rootbuffer, SPGIST_LEAF);
  MarkBufferDirty(rootbuffer);
  SpGistInitBuffer(nullbuffer, SPGIST_LEAF | SPGIST_NULLS);
  MarkBufferDirty(nullbuffer);
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  UnlockReleaseBuffer(metabuffer);
  UnlockReleaseBuffer(rootbuffer);
  UnlockReleaseBuffer(nullbuffer);
  const buildstate = new SpGistBuildState();
  // Now insert all the heap data into the index
  initSpGistState(buildstate, index);
  buildstate.isBuild = true;
  buildstate.indtuples = 0n;
  buildstate.tmpCtx = AllocSetContextCreateInternal(CurrentMemoryContext, $("SP-GiST build temporary context"), 0, 8192, 8388608);
  reltuples = table_index_build_scan(heap, index, indexInfo, true, true, spgistBuildCallback, buildstate, null);
  MemoryContextDelete(buildstate.tmpCtx);
  SpGistUpdateMetaPage(index);
  // We didn't write WAL records as we built the index, so if WAL-logging is
  // required, write all pages to the WAL now.
  if (index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || index.rd_createSubid === 0 && index.rd_firstRelfilelocatorSubid === 0)) {
    log_newpage_range(index, MAIN_FORKNUM, 0, RelationGetNumberOfBlocksInFork(index, MAIN_FORKNUM), true);
  }
  result = new IndexBuildResult();
  result.heap_tuples = reltuples;
  result.index_tuples = Number(buildstate.indtuples);
  return result;
}

/** Build an empty SPGiST index in the initialization fork */
export function spgbuildempty(index: RelationData): void {
  let bulkstate: BulkWriteState = null;
  let buf: PGIOAlignedBlock = null;
  bulkstate = smgr_bulk_start_rel(index, INIT_FORKNUM);
  // Construct metapage.
  buf = smgr_bulk_get_buf(bulkstate);
  SpGistInitMetapage(buf);
  smgr_bulk_write(bulkstate, SPGIST_METAPAGE_BLKNO, buf, true);
  // Likewise for the root page.
  buf = smgr_bulk_get_buf(bulkstate);
  SpGistInitPage(buf, SPGIST_LEAF);
  smgr_bulk_write(bulkstate, SPGIST_ROOT_BLKNO, buf, true);
  // Likewise for the null-tuples root page.
  buf = smgr_bulk_get_buf(bulkstate);
  SpGistInitPage(buf, SPGIST_LEAF | SPGIST_NULLS);
  smgr_bulk_write(bulkstate, SPGIST_NULL_BLKNO, buf, true);
  smgr_bulk_finish(bulkstate);
}

/** Insert one new tuple into an SPGiST index. */
export function spginsert(index: RelationData, values: Arr<Datum>, isnull: Arr<boolean>, ht_ctid: ItemPointerData, heapRel: RelationData, checkUnique: IndexUniqueCheck, indexUnchanged: boolean, indexInfo: IndexInfo): boolean {
  let oldCtx: MemoryContextData = null;
  let insertCtx: MemoryContextData = null;
  insertCtx = AllocSetContextCreateInternal(CurrentMemoryContext, $("SP-GiST insert temporary context"), 0, 8192, 8388608);
  oldCtx = MemoryContextSwitchTo(insertCtx);
  const spgstate = new SpGistState();
  initSpGistState(spgstate, index);
  // We might have to repeat spgdoinsert() multiple times, if conflicts
  // occur with concurrent insertions.  If so, reset the insertCtx each time
  // to avoid cumulative memory consumption.  That means we also have to
  // redo initSpGistState(), but it's cheap enough not to matter.
  while (!spgdoinsert(index, spgstate, ht_ctid, values, isnull)) {
    MemoryContextReset(insertCtx);
    initSpGistState(spgstate, index);
  }
  SpGistUpdateMetaPage(index);
  MemoryContextSwitchTo(oldCtx);
  MemoryContextDelete(insertCtx);
  // return false since we've not done any unique check
  return false;
}
