import { GinPostingList } from './ginblock.ts';
import { addrOf, alignDown, alignPtr } from '../../runtime/c.ts';
import type { GinTuple } from './gin_tuple.ts';
import type { ItemPointerData } from '../storage/itemptr.ts';

export function GinTupleGetFirst(tup: GinTuple): ItemPointerData {
  let list: GinPostingList = null;
  list = GinPostingList.of(alignPtr(tup.data.$add(tup.keylen), 2));
  return list;
}
