import { smgrreadv, smgrwritev } from '../../backend/storage/smgr/smgr.ts';
import type { ForkNumber } from '../common/relpath.ts';
import type { BlockNumber } from './block.ts';
import type { SMgrRelationData } from './smgr.ts';

export function smgrread(reln: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber, buffer_in: any): void {
  const buffer = [buffer_in];
  smgrreadv(reln, forknum, blocknum, buffer, 1);
}

export function smgrwrite(reln: SMgrRelationData, forknum: ForkNumber, blocknum: BlockNumber, buffer_in: any, skipFsync: boolean): void {
  const buffer = [buffer_in];
  smgrwritev(reln, forknum, blocknum, buffer, 1, skipFsync);
}
