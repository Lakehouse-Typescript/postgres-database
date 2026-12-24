// gistbuildbuffers.c
//   node buffer management functions for GiST buffering build algorithm.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/access/gist/gistbuildbuffers.c
import { gistDeCompressAtt, gistgetadjusted, gistpenalty } from './gistutil.ts';
import { lcons } from '../../nodes/list.ts';
import { BufferGetBlockNumber } from '../../storage/buffer/bufmgr.ts';
import { BufFileClose, BufFileCreateTemp, BufFileReadExact, BufFileSeekBlock, BufFileWrite } from '../../storage/file/buffile.ts';
import { CurrentMemoryContext } from '../../utils/mmgr/mcxt.ts';
import { GISTENTRY } from '../../../include/access/gist.ts';
import { BUFFER_PAGE_DATA_OFFSET, GISTBuildBuffers, GISTNodeBuffer, GISTNodeBufferPage } from '../../../include/access/gist_private.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { IndexTupleSize } from '../../../include/access/itup.inline.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length } from '../../../include/nodes/pg_list.inline.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND } from '../../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { $, Arr, Layout, Ptr, Struct, alignDown, allocArray, allocObjs, elemAt, firstOf, memcpy, newArray, numbers, reallocArr, scalarBox, setArr, typed, zeroArr } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { hash_create, hash_search } from '../../../runtime/hash.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { BufFile } from '../../storage/file/buffile.ts';
import type { GISTPageSplitInfo, GISTSTATE } from '../../../include/access/gist_private.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/**
 * Data structure representing information about node buffer for index tuples
 * relocation from split node buffer.
 */
export class RelocationBufferInfo extends Struct {
  entry: GISTENTRY[] = allocArray(GISTENTRY, 32);
  isnull: Arr<boolean> = newArray(32, false);
  splitinfo: GISTPageSplitInfo = null;
  nodeBuffer: GISTNodeBuffer = null;
  $copy(s: any): void { setArr(this.entry, s.entry, 32); setArr(this.isnull, s.isnull, 32); this.splitinfo = s.splitinfo; this.nodeBuffer = s.nodeBuffer; }
  $clear(): void { zeroArr(this.entry, "obj", 32, null); zeroArr(this.isnull, "bool", 32, null); this.splitinfo = null; this.nodeBuffer = null; }
  static at(p: RelocationBufferInfo, i: number): RelocationBufferInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 1072;
  static $layout: Layout = [["entry", 0, "obj[]", 32, () => GISTENTRY], ["isnull", 1024, "bool[]", 32], ["splitinfo", 1056, "ptr", 0], ["nodeBuffer", 1064, "ptr", 0]];
}

/** For error reports. */
const $c = 'gistbuildbuffers.c';

/** Initialize GiST build buffers. */
export function gistInitBuildBuffers(pagesPerBuffer: number, levelStep: number, maxLevel: number): GISTBuildBuffers {
  let gfbb: GISTBuildBuffers = null;
  gfbb = new GISTBuildBuffers();
  gfbb.pagesPerBuffer = pagesPerBuffer;
  gfbb.levelStep = levelStep;
  // Create a temporary file to hold buffer pages that are swapped out of
  // memory.
  gfbb.pfile = BufFileCreateTemp(false);
  gfbb.nFileBlocks = 0;
  // Initialize free page management.
  gfbb.nFreeBlocks = 0;
  gfbb.freeBlocksLen = 32;
  gfbb.freeBlocks = newArray(gfbb.freeBlocksLen, 0);
  // Current memory context will be used for all in-memory data structures
  // of buffers which are persistent during buffering build.
  gfbb.context = CurrentMemoryContext;
  const hashCtl = new HASHCTL();
  // nodeBuffersTab hash is association between index blocks and it's
  // buffers.
  hashCtl.keysize = 4;
  hashCtl.entrysize = GISTNodeBuffer.$size, hashCtl.$entry = GISTNodeBuffer;
  hashCtl.hcxt = CurrentMemoryContext;
  gfbb.nodeBuffersTab = hash_create($("gistbuildbuffers"), 1024n, hashCtl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
  gfbb.bufferEmptyingQueue = null;
  // Per-level node buffers lists for final buffers emptying process. Node
  // buffers are inserted here when they are created.
  gfbb.buffersOnLevelsLen = 1;
  gfbb.buffersOnLevels = newArray(gfbb.buffersOnLevelsLen, null);
  gfbb.buffersOnLevels[0] = null;
  // Block numbers of node buffers which last pages are currently loaded
  // into main memory.
  gfbb.loadedBuffersLen = 32;
  gfbb.loadedBuffers = newArray(gfbb.loadedBuffersLen, null);
  gfbb.loadedBuffersCount = 0;
  gfbb.rootlevel = maxLevel;
  return gfbb;
}

/**
 * Returns a node buffer for given block. The buffer is created if it
 * doesn't exist yet.
 */
export function gistGetNodeBuffer(gfbb: GISTBuildBuffers, giststate: GISTSTATE, nodeBlocknum_in: BlockNumber, level: number): GISTNodeBuffer {
  const nodeBlocknum = scalarBox("u32", nodeBlocknum_in);
  let nodeBuffer: GISTNodeBuffer = null;
  const found = [false];
  // Find node buffer in hash table
  nodeBuffer = hash_search(gfbb.nodeBuffersTab, typed(nodeBlocknum, "u32"), HASH_ENTER, found);
  if (!found[0]) {
    // Node buffer wasn't found. Initialize the new buffer as empty.
    const oldcxt: MemoryContextData = MemoryContextSwitchTo(gfbb.context);
    // nodeBuffer->nodeBlocknum is the hash key and was filled in already
    nodeBuffer.blocksCount = 0;
    nodeBuffer.pageBlocknum = InvalidBlockNumber;
    nodeBuffer.pageBuffer = null;
    nodeBuffer.queuedForEmptying = false;
    nodeBuffer.isTemp = false;
    nodeBuffer.level = level;
    // Add this buffer to the list of buffers on this level. Enlarge
    // buffersOnLevels array if needed.
    if (level >= gfbb.buffersOnLevelsLen) {
      let i: number = 0;
      gfbb.buffersOnLevels = reallocArr(gfbb.buffersOnLevels, "ptr", (level + 1) * 8);
      // initialize the enlarged portion
      for (i = gfbb.buffersOnLevelsLen; i <= level; i++) {
        gfbb.buffersOnLevels[i] = null;
      }
      gfbb.buffersOnLevelsLen = level + 1;
    }
    // Prepend the new buffer to the list of buffers on this level. It's
    // not arbitrary that the new buffer is put to the beginning of the
    // list: in the final emptying phase we loop through all buffers at
    // each level, and flush them. If a page is split during the emptying,
    // it's more efficient to flush the new split pages first, before
    // moving on to pre-existing pages on the level. The buffers just
    // created during the page split are likely still in cache, so
    // flushing them immediately is more efficient than putting them to
    // the end of the queue.
    gfbb.buffersOnLevels[level] = lcons(nodeBuffer, gfbb.buffersOnLevels[level]);
    MemoryContextSwitchTo(oldcxt);
  }
  return nodeBuffer;
}

/** Allocate memory for a buffer page. */
export function gistAllocateNewPageBuffer(gfbb: GISTBuildBuffers): GISTNodeBufferPage {
  let pageBuffer: GISTNodeBufferPage = null;
  pageBuffer = GISTNodeBufferPage.allocIn(gfbb.context, BLCKSZ);
  pageBuffer.prev = InvalidBlockNumber;
  // Set page free space
  pageBuffer.freespace = BLCKSZ - BUFFER_PAGE_DATA_OFFSET;
  return pageBuffer;
}

/** Add specified buffer into loadedBuffers array. */
export function gistAddLoadedBuffer(gfbb: GISTBuildBuffers, nodeBuffer: GISTNodeBuffer): void {
  // Never add a temporary buffer to the array
  if (nodeBuffer.isTemp) {
    return;
  }
  // Enlarge the array if needed
  if (gfbb.loadedBuffersCount >= gfbb.loadedBuffersLen) {
    gfbb.loadedBuffersLen = gfbb.loadedBuffersLen * 2;
    gfbb.loadedBuffers = reallocArr(gfbb.loadedBuffers, "ptr", gfbb.loadedBuffersLen * 8);
  }
  gfbb.loadedBuffers[gfbb.loadedBuffersCount] = nodeBuffer;
  gfbb.loadedBuffersCount++;
}

/** Load last page of node buffer into main memory. */
export function gistLoadNodeBuffer(gfbb: GISTBuildBuffers, nodeBuffer: GISTNodeBuffer): void {
  // Check if we really should load something
  if (nodeBuffer.pageBuffer === null && nodeBuffer.blocksCount > 0) {
    // Allocate memory for page
    nodeBuffer.pageBuffer = gistAllocateNewPageBuffer(gfbb);
    // Read block from temporary file
    ReadTempFileBlock(gfbb.pfile, nodeBuffer.pageBlocknum, nodeBuffer.pageBuffer);
    // Mark file block as free
    gistBuffersReleaseBlock(gfbb, nodeBuffer.pageBlocknum);
    // Mark node buffer as loaded
    gistAddLoadedBuffer(gfbb, nodeBuffer);
    nodeBuffer.pageBlocknum = InvalidBlockNumber;
  }
}

/** Write last page of node buffer to the disk. */
export function gistUnloadNodeBuffer(gfbb: GISTBuildBuffers, nodeBuffer: GISTNodeBuffer): void {
  // Check if we have something to write
  if (nodeBuffer.pageBuffer) {
    let blkno: BlockNumber = 0;
    // Get free file block
    blkno = gistBuffersGetFreeBlock(gfbb) >>> 0;
    // Write block to the temporary file
    WriteTempFileBlock(gfbb.pfile, blkno, nodeBuffer.pageBuffer);
    // Free memory of that page
    pfree(nodeBuffer.pageBuffer);
    nodeBuffer.pageBuffer = null;
    // Save block number
    nodeBuffer.pageBlocknum = blkno;
  }
}

/** Write last pages of all node buffers to the disk. */
export function gistUnloadNodeBuffers(gfbb: GISTBuildBuffers): void {
  let i: number = 0;
  // Unload all the buffers that have a page loaded in memory.
  for (i = 0; i < gfbb.loadedBuffersCount; i++) {
    gistUnloadNodeBuffer(gfbb, gfbb.loadedBuffers[i]);
  }
  // Now there are no node buffers with loaded last page
  gfbb.loadedBuffersCount = 0;
}

/** Add index tuple to buffer page. */
export function gistPlaceItupToPage(pageBuffer: GISTNodeBufferPage, itup: IndexTupleData): void {
  const itupsz: number = IndexTupleSize(itup);
  let ptr: Ptr = null;
  // There should be enough of space.
  // Reduce free space value of page to reserve a spot for the tuple.
  pageBuffer.freespace = pageBuffer.freespace - alignDown(itupsz + 7, 8) >>> 0;
  // Get pointer to the spot we reserved (ie. end of free space).
  ptr = pageBuffer.$add(BUFFER_PAGE_DATA_OFFSET + pageBuffer.freespace);
  // Copy the index tuple there.
  memcpy(ptr, itup, itupsz);
}

/** Get last item from buffer page and remove it from page. */
export function gistGetItupFromPage(pageBuffer: GISTNodeBufferPage, itup: Arr<IndexTupleData>): void {
  let ptr: IndexTupleData = null;
  let itupsz: number = 0; // Page shouldn't be empty
  // Get pointer to last index tuple
  ptr = IndexTupleData.from(pageBuffer, BUFFER_PAGE_DATA_OFFSET + pageBuffer.freespace);
  itupsz = IndexTupleSize(ptr);
  // Make a copy of the tuple
  itup[0] = IndexTupleData.palloc(itupsz);
  memcpy(itup[0], ptr, itupsz);
  // Mark the space used by the tuple as free
  pageBuffer.freespace = pageBuffer.freespace + alignDown(itupsz + 7, 8) >>> 0;
}

/** Push an index tuple to node buffer. */
export function gistPushItupToNodeBuffer(gfbb: GISTBuildBuffers, nodeBuffer: GISTNodeBuffer, itup: IndexTupleData): void {
  // Most part of memory operations will be in buffering build persistent
  // context. So, let's switch to it.
  const oldcxt: MemoryContextData = MemoryContextSwitchTo(gfbb.context);
  // If the buffer is currently empty, create the first page.
  if (nodeBuffer.blocksCount === 0) {
    nodeBuffer.pageBuffer = gistAllocateNewPageBuffer(gfbb);
    nodeBuffer.blocksCount = 1;
    gistAddLoadedBuffer(gfbb, nodeBuffer);
  }
  // Load last page of node buffer if it wasn't in memory already
  if (nodeBuffer.pageBuffer === null) {
    gistLoadNodeBuffer(gfbb, nodeBuffer);
  }
  // Check if there is enough space on the last page for the tuple.
  if (nodeBuffer.pageBuffer.freespace < alignDown(IndexTupleSize(itup) + 7, 8)) {
    // Nope. Swap previous block to disk and allocate a new one.
    let blkno: BlockNumber = 0;
    // Write filled page to the disk
    blkno = gistBuffersGetFreeBlock(gfbb) >>> 0;
    WriteTempFileBlock(gfbb.pfile, blkno, nodeBuffer.pageBuffer);
    // Reset the in-memory page as empty, and link the previous block to
    // the new page by storing its block number in the prev-link.
    nodeBuffer.pageBuffer.freespace = BLCKSZ - 8;
    nodeBuffer.pageBuffer.prev = blkno;
    // We've just added one more page
    nodeBuffer.blocksCount++;
  }
  gistPlaceItupToPage(nodeBuffer.pageBuffer, itup);
  // If the buffer just overflowed, add it to the emptying queue.
  if (nodeBuffer.blocksCount > Math.trunc(gfbb.pagesPerBuffer / 2) && !nodeBuffer.queuedForEmptying) {
    gfbb.bufferEmptyingQueue = lcons(nodeBuffer, gfbb.bufferEmptyingQueue);
    nodeBuffer.queuedForEmptying = true;
  }
  // Restore memory context
  MemoryContextSwitchTo(oldcxt);
}

/**
 * Removes one index tuple from node buffer. Returns true if success and false
 * if node buffer is empty.
 */
export function gistPopItupFromNodeBuffer(gfbb: GISTBuildBuffers, nodeBuffer: GISTNodeBuffer, itup: Arr<IndexTupleData>): boolean {
  // If node buffer is empty then return false.
  if (nodeBuffer.blocksCount <= 0) {
    return false;
  }
  // Load last page of node buffer if needed
  if (nodeBuffer.pageBuffer === null) {
    gistLoadNodeBuffer(gfbb, nodeBuffer);
  }
  // Get index tuple from last non-empty page.
  gistGetItupFromPage(nodeBuffer.pageBuffer, itup);
  // If we just removed the last tuple from the page, fetch previous page on
  // this node buffer (if any).
  if (nodeBuffer.pageBuffer.freespace === 8184) {
    let prevblkno: BlockNumber = 0;
    // blocksCount includes the page in pageBuffer, so decrease it now.
    nodeBuffer.blocksCount--;
    // If there's more pages, fetch previous one.
    prevblkno = nodeBuffer.pageBuffer.prev;
    if (prevblkno !== InvalidBlockNumber) {
      // There is a previous page. Fetch it.
      ReadTempFileBlock(gfbb.pfile, prevblkno, nodeBuffer.pageBuffer);
      // Now that we've read the block in memory, we can release its
      // on-disk block for reuse.
      gistBuffersReleaseBlock(gfbb, prevblkno);
    } else {
      // No more pages. Free memory.
      pfree(nodeBuffer.pageBuffer);
      nodeBuffer.pageBuffer = null;
    }
  }
  return true;
}

/** Select a currently unused block for writing to. */
export function gistBuffersGetFreeBlock(gfbb: GISTBuildBuffers): number {
  // If there are multiple free blocks, we select the one appearing last in
  // freeBlocks[].  If there are none, assign the next block at the end of
  // the file (causing the file to be extended).
  if (gfbb.nFreeBlocks > 0) {
    return gfbb.freeBlocks[--gfbb.nFreeBlocks];
  } else {
    return gfbb.nFileBlocks++;
  }
}

/** Return a block# to the freelist. */
export function gistBuffersReleaseBlock(gfbb: GISTBuildBuffers, blocknum: number): void {
  let ndx: number = 0;
  // Enlarge freeBlocks array if full.
  if (gfbb.nFreeBlocks >= gfbb.freeBlocksLen) {
    gfbb.freeBlocksLen = gfbb.freeBlocksLen * 2;
    gfbb.freeBlocks = reallocArr(gfbb.freeBlocks, "n64", gfbb.freeBlocksLen * 8);
  }
  // Add blocknum to array
  ndx = gfbb.nFreeBlocks++;
  gfbb.freeBlocks[ndx] = blocknum;
}

/** Free buffering build data structure. */
export function gistFreeBuildBuffers(gfbb: GISTBuildBuffers): void {
  // Close buffers file.
  BufFileClose(gfbb.pfile);
  // All other things will be freed on memory context release
}

// Data structure representing information about node buffer for index tuples
// relocation from split node buffer.

/**
 * At page split, distribute tuples from the buffer of the split page to
 * new buffers for the created page halves. This also adjusts the downlinks
 * in 'splitinfo' to include the tuples in the buffers.
 */
export function gistRelocateBuildBuffersOnSplit(gfbb: GISTBuildBuffers, giststate: GISTSTATE, r: RelationData, level: number, buffer: Buffer, splitinfo: List): void {
  let relocationBuffersInfos: RelocationBufferInfo = null;
  const found = [false];
  let nodeBuffer: GISTNodeBuffer = null;
  const blocknum = scalarBox("u32", 0);
  const itup = [null] as Arr<IndexTupleData>;
  let splitPagesCount: number = 0;
  let lc: ListCell = null;
  // If the split page doesn't have buffers, we have nothing to do.
  if (!(level !== 0 && level % gfbb.levelStep === 0 && level !== gfbb.rootlevel)) {
    return;
  }
  // Get the node buffer of the split page.
  blocknum[0] = BufferGetBlockNumber(buffer);
  nodeBuffer = hash_search(gfbb.nodeBuffersTab, typed(blocknum, "u32"), HASH_FIND, found);
  if (!found[0]) {
    // The page has no buffer, so we have nothing to do.
    return;
  }
  // Make a copy of the old buffer, as we're going reuse it as the buffer
  // for the new left page, which is on the same block as the old page.
  // That's not true for the root page, but that's fine because we never
  // have a buffer on the root page anyway. The original algorithm as
  // described by Arge et al did, but it's of no use, as you might as well
  // read the tuples straight from the heap instead of the root buffer.
  const oldBuf = new GISTNodeBuffer();
  oldBuf.$set(nodeBuffer);
  oldBuf.isTemp = true;
  // Reset the old buffer, used for the new left page from now on
  nodeBuffer.blocksCount = 0;
  nodeBuffer.pageBuffer = null;
  nodeBuffer.pageBlocknum = InvalidBlockNumber;
  // Allocate memory for information about relocation buffers.
  splitPagesCount = list_length(splitinfo);
  relocationBuffersInfos = allocObjs(RelocationBufferInfo, splitPagesCount);
  // Fill relocation buffers information for node buffers of pages produced
  // by split.
  for (let lc__state = { l: splitinfo, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const si: GISTPageSplitInfo = lc.ptr_value;
    let newNodeBuffer: GISTNodeBuffer = null;
    const i: number = lc__state.i;
    // Decompress parent index tuple of node buffer page.
    gistDeCompressAtt(giststate, r, si.downlink, null, 0, firstOf(RelocationBufferInfo.at(relocationBuffersInfos, i).entry), RelocationBufferInfo.at(relocationBuffersInfos, i).isnull);
    // Create a node buffer for the page. The leftmost half is on the same
    // block as the old page before split, so for the leftmost half this
    // will return the original buffer. The tuples on the original buffer
    // were relinked to the temporary buffer, so the original one is now
    // empty.
    newNodeBuffer = gistGetNodeBuffer(gfbb, giststate, BufferGetBlockNumber(si.buf), level);
    RelocationBufferInfo.at(relocationBuffersInfos, i).nodeBuffer = newNodeBuffer;
    RelocationBufferInfo.at(relocationBuffersInfos, i).splitinfo = si;
  }
  const isnull = newArray(32, false);
  const entry = allocArray(GISTENTRY, 32);
  // Loop through all index tuples in the buffer of the page being split,
  // moving them to buffers for the new pages.  We try to move each tuple to
  // the page that will result in the lowest penalty for the leading column
  // or, in the case of a tie, the lowest penalty for the earliest column
  // that is not tied.
  //
  // The page searching logic is very similar to gistchoose().
  while (gistPopItupFromNodeBuffer(gfbb, oldBuf, itup)) {
    let i: number = 0;
    let which: number = 0;
    let newtup: IndexTupleData = null;
    let targetBufferInfo: RelocationBufferInfo = null;
    gistDeCompressAtt(giststate, r, itup[0], null, 0, firstOf(entry), isnull);
    // default to using first page (shouldn't matter)
    which = 0;
    const best_penalty = numbers(Float32Array, 32);
    // best_penalty[j] is the best penalty we have seen so far for column
    // j, or -1 when we haven't yet examined column j.  Array entries to
    // the right of the first -1 are undefined.
    best_penalty[0] = Math.fround(-1);
    // Loop over possible target pages, looking for one to move this tuple
    // to.
    for (i = 0; i < splitPagesCount; i++) {
      const splitPageInfo: RelocationBufferInfo = RelocationBufferInfo.at(relocationBuffersInfos, i);
      let zero_penalty: boolean = false;
      let j: number = 0;
      zero_penalty = true;
      // Loop over index attributes.
      for (j = 0; j < r.rd_index.indnkeyatts; j++) {
        let usize: number = 0;
        // Compute penalty for this column.
        usize = gistpenalty(giststate, j, splitPageInfo.entry[j], splitPageInfo.isnull[j], entry[j], isnull[j]);
        if (usize > Math.fround(0)) {
          zero_penalty = false;
        }
        if (best_penalty[j] < Math.fround(0) || usize < best_penalty[j]) {
          // New best penalty for column.  Tentatively select this
          // page as the target, and record the best penalty.  Then
          // reset the next column's penalty to "unknown" (and
          // indirectly, the same for all the ones to its right).
          // This will force us to adopt this page's penalty values
          // as the best for all the remaining columns during
          // subsequent loop iterations.
          which = i;
          best_penalty[j] = usize;
          if (j < r.rd_index.indnkeyatts - 1) {
            best_penalty[j + 1] = Math.fround(-1);
          }
        } else if (best_penalty[j] === usize) {
          // The current page is exactly as good for this column as
          // the best page seen so far.  The next iteration of this
          // loop will compare the next column.
        } else {
          // The current page is worse for this column than the best
          // page seen so far.  Skip the remaining columns and move
          // on to the next page, if any.
          zero_penalty = false; // so outer loop won't exit
          break;
        }
      }
      // If we find a page with zero penalty for all columns, there's no
      // need to examine remaining pages; just break out of the loop and
      // return it.
      if (zero_penalty) {
        break;
      }
    }
    // OK, "which" is the page index to push the tuple to
    targetBufferInfo = RelocationBufferInfo.at(relocationBuffersInfos, which);
    // Push item to selected node buffer
    gistPushItupToNodeBuffer(gfbb, targetBufferInfo.nodeBuffer, itup[0]);
    // Adjust the downlink for this page, if needed.
    newtup = gistgetadjusted(r, targetBufferInfo.splitinfo.downlink, itup[0], giststate);
    if (newtup) {
      gistDeCompressAtt(giststate, r, newtup, null, 0, firstOf(targetBufferInfo.entry), targetBufferInfo.isnull);
      targetBufferInfo.splitinfo.downlink = newtup;
    }
  }
  pfree(relocationBuffersInfos);
}

/**
 * Wrappers around BufFile operations. The main difference is that these
 * wrappers report errors with ereport(), so that the callers don't need
 * to check the return code.
 */
export function ReadTempFileBlock(file: BufFile, blknum: number, ptr: any): void {
  if (BufFileSeekBlock(file, BigInt(blknum)) !== 0) {
    throw elog(21, $c, 749, 'ReadTempFileBlock')("could not seek to block %ld in temporary file", blknum);
  }
  BufFileReadExact(file, ptr, BLCKSZ);
}

export function WriteTempFileBlock(file: BufFile, blknum: number, ptr: any): void {
  if (BufFileSeekBlock(file, BigInt(blknum)) !== 0) {
    throw elog(21, $c, 757, 'WriteTempFileBlock')("could not seek to block %ld in temporary file", blknum);
  }
  BufFileWrite(file, ptr, BLCKSZ);
}
