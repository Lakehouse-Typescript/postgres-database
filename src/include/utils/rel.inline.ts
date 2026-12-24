import { smgrclose, smgropen, smgrpin, smgrunpin } from '../../backend/storage/smgr/smgr.ts';
import { RelFileLocator } from '../storage/relfilelocator.ts';
import { setPlain } from '../../runtime/c.ts';
import type { SMgrRelationData } from '../storage/smgr.ts';
import type { RelationData } from './rel.ts';

/**
 * RelationGetSmgr
 *   Returns smgr file handle for a relation, opening it if needed.
 *
 * Very little code is authorized to touch rel->rd_smgr directly.  Instead
 * use this function to fetch its value.
 */
export function RelationGetSmgr(rel: RelationData): SMgrRelationData {
  if (rel.rd_smgr === null) {
    rel.rd_smgr = smgropen(setPlain(RelFileLocator.alloc(), rel.rd_locator, 12), rel.rd_backend);
    smgrpin(rel.rd_smgr);
  }
  return rel.rd_smgr;
}

/**
 * RelationCloseSmgr
 *   Close the relation at the smgr level, if not already done.
 */
export function RelationCloseSmgr(relation: RelationData): void {
  if (relation.rd_smgr !== null) {
    smgrunpin(relation.rd_smgr);
    smgrclose(relation.rd_smgr);
    relation.rd_smgr = null;
  }
}
