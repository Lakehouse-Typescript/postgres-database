import { HeapTupleHeaderGetDatum } from '../backend/executor/execTuples.ts';
import { Datum } from '../runtime/c.ts';
import type { HeapTupleData } from './access/htup.ts';

export function HeapTupleGetDatum(tuple: HeapTupleData): Datum {
  return HeapTupleHeaderGetDatum(tuple.t_data);
}
