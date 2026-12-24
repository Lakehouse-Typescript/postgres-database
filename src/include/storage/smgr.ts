import { dlist_node } from '../lib/ilist.ts';
import { RelFileLocatorBackend } from './relfilelocator.ts';
import { Arr, Layout, Struct, elemAt, memset, newArray, owned, setArr, zeroArr } from '../../runtime/c.ts';
import type { MdfdVec } from '../../backend/storage/smgr/md.ts';
import type { BlockNumber } from './block.ts';

/**
 * smgr.c maintains a table of SMgrRelation objects, which are essentially
 * cached file handles.  An SMgrRelation is created (if not already present)
 * by smgropen(), and destroyed by smgrdestroy().  Note that neither of these
 * operations imply I/O, they just create or destroy a hashtable entry.  (But
 * smgrdestroy() may release associated resources, such as OS-level file
 * descriptors.)
 *
 * An SMgrRelation may be "pinned", to prevent it from being destroyed while
 * it's in use.  We use this to prevent pointers in relcache to smgr from being
 * invalidated.  SMgrRelations that are not pinned are deleted at end of
 * transaction.
 */
export class SMgrRelationData extends Struct {
  /** relation physical identifier */
  smgr_rlocator: RelFileLocatorBackend = RelFileLocatorBackend.alloc();
  /** current insertion target block */
  smgr_targblock: BlockNumber = 0;
  /** last known size */
  smgr_cached_nblocks: Arr<BlockNumber> = new Uint32Array(4);
  /** storage manager selector */
  smgr_which: number = 0;
  md_num_open_segs: Arr<number> = new Int32Array(4);
  md_seg_fds: Arr<MdfdVec> = newArray(4, null);
  pincount: number = 0;
  node: dlist_node = owned(new dlist_node(), this);
  $copy(s: any): void { this.smgr_rlocator.$set(s.smgr_rlocator); this.smgr_targblock = s.smgr_targblock; setArr(this.smgr_cached_nblocks, s.smgr_cached_nblocks, 4); this.smgr_which = s.smgr_which; setArr(this.md_num_open_segs, s.md_num_open_segs, 4); setArr(this.md_seg_fds, s.md_seg_fds, 4); this.pincount = s.pincount; this.node.$set(s.node); }
  $clear(): void { memset(this.smgr_rlocator, 0, RelFileLocatorBackend.$size); this.smgr_targblock = 0; zeroArr(this.smgr_cached_nblocks, "u32", 4, null); this.smgr_which = 0; zeroArr(this.md_num_open_segs, "i32", 4, null); zeroArr(this.md_seg_fds, "ptr", 4, null); this.pincount = 0; this.node.$zero(); }
  static at(p: SMgrRelationData, i: number): SMgrRelationData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["smgr_rlocator", 0, "mem", 0, () => RelFileLocatorBackend], ["smgr_targblock", 16, "u32", 0], ["smgr_cached_nblocks", 20, "u32[]", 4], ["smgr_which", 36, "i32", 0], ["md_num_open_segs", 40, "i32[]", 4], ["md_seg_fds", 56, "ptr[]", 4], ["pincount", 88, "i32", 0], ["node", 96, "obj", 0, () => dlist_node]];
}
