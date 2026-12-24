import { TYPALIGN_CHAR, TYPALIGN_DOUBLE, TYPALIGN_INT, TYPALIGN_SHORT } from '../catalog/pg_type_d.ts';
import { pg_add_size_overflow } from '../common/int.inline.ts';
import { ALIGNOF_DOUBLE, ALIGNOF_INT, ALIGNOF_SHORT } from '../pg_config.ts';
import { Arr, toBytes } from '../../runtime/c.ts';
import { VARSIZE_ANY } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { strlen } from '../../runtime/libc.ts';

/**
 * typalign_to_alignby: map a TYPALIGN_xxx value to the numeric alignment
 * value it represents.  (We store TYPALIGN_xxx codes not the real alignment
 * values mainly so that initial catalog contents can be machine-independent.)
 */
export function typalign_to_alignby(typalign: number): number {
  let alignby: number = 0;
  switch (typalign) {
    case TYPALIGN_CHAR:
      alignby = 1;
      break;
    case TYPALIGN_SHORT:
      alignby = ALIGNOF_SHORT;
      break;
    case TYPALIGN_INT:
      alignby = ALIGNOF_INT;
      break;
    case TYPALIGN_DOUBLE:
      alignby = ALIGNOF_DOUBLE;
      break;
    default:
      throw elog(21, 'tupmacs.h', 323, 'typalign_to_alignby')("invalid typalign value: %c", typalign);
      alignby = 0;
      break;
  }
  return alignby;
}

/**
 * att_addlength_pointer_overflow: as att_addlength_pointer, but set *overflow
 * true if that occurs (false if not).  Not a full att_addlength_pointer
 * replacement, because it only allows Size as its first param, not a pointer.
 */
export function att_addlength_pointer_overflow(cur_offset_in: number, attlen: number, attptr: any, overflow: Arr<boolean>): number {
  const cur_offset = [cur_offset_in];
  let add: number = 0;
  if (attlen > 0) {
    add = attlen;
  } else if (attlen === -1) {
    add = VARSIZE_ANY(attptr);
  } else if (attlen === -2) {
    add = strlen(toBytes(attptr)) + 1;
  } else {
    throw elog(21, 'tupmacs.h', 472, 'att_addlength_pointer_overflow')("invalid attlen %d", attlen);
  }
  overflow[0] = pg_add_size_overflow(cur_offset[0], add, cur_offset);
  return cur_offset[0];
}
