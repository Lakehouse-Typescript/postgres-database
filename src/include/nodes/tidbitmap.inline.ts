import type { TBMIterator } from './tidbitmap.ts';

export function tbm_exhausted(iterator: TBMIterator): boolean {
  return iterator.i.private_iterator === null;
}
